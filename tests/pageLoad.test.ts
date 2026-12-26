import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { test, vi } from 'vite-plus/test';
import { buildCpuModels } from '../src/assets/models.js';
import { buildModelsAhead, uploadModelLibrary } from '../src/assets/modelUpload.js';
import { bakedPixels, bakePixelsAhead, carveReliefAhead, reliefPixels } from '../src/engine/bakedPixels.js';
import { pixelPainters } from '../src/engine/pixelPainters.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { earlyWorker, earlyWorkerScript, WORK_STARTED, workAhead } from '../src/engine/workAhead.js';
import { StorageManager } from '../src/game/storageManager.js';
import { localizeHtmlDocument } from '../src/i18n/buildHtml.js';
import type { UserConfig } from 'vite-plus';
import { BootSplashController } from '../src/ui/bootSplash.js';
import { CAMPAIGN_ENABLED } from '../src/ui/campaignAvailability.js';
import { createFakeElement } from './testDom.js';
import viteConfig, { skirmishBundle, shareCodeWithWorkers, startWorkersEarly, writeOutTables } from '../vite.config.js';

type Reply = (data: unknown) => void;

const src = resolve(import.meta.dirname, '../src');
/** A path to a picture, song, sound or voice in one of the campaign's folders. */
const CAMPAIGN_MEDIA = /['"`](?:\.\/)?assets\/(?:[^'"`\s]*\/)?campaign\//;
const sources = import.meta.glob<string>('../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });

/** A worker that behaves as `run` says, once the page has had time to listen. */
function fakeWorker(run: (reply: Reply, worker: Worker) => void) {
  const worker = { terminated: 0, terminate: () => void worker.terminated++ } as unknown as Worker & {
    terminated: number;
  };
  queueMicrotask(() => run((data) => worker.onmessage?.({ data } as MessageEvent), worker));
  return worker;
}
const turn = () => new Promise((resolve) => setTimeout(resolve));
/** The answer if there is one already, so a test never passes by sitting out a time limit. */
const atOnce = (answer: Promise<unknown>) => Promise.race([answer, turn().then(() => 'still waiting')]);

test('work ahead: the result is handed over whether it came early or late, and the worker is stopped', async () => {
  const early = fakeWorker((reply) => {
    reply(WORK_STARTED);
    reply(7);
  });
  const takeEarly = workAhead<number>(() => early);
  await turn();
  assert.equal(await takeEarly(), 7);
  assert.equal(early.terminated, 1);

  let send: Reply = () => {};
  const takeLate = workAhead<number>(() =>
    fakeWorker((reply) => {
      reply(WORK_STARTED);
      send = reply;
    })
  );
  await turn();
  const late = takeLate();
  send(8);
  assert.equal(await late, 8);
});

test('work ahead: a worker that is missing, broken, slow or not loaded yet gives nothing', async () => {
  const blocked = workAhead(() => {
    throw new Error('blocked');
  });
  assert.equal(await blocked(), null);

  const broken = workAhead(
    () =>
      fakeWorker((reply, worker) => {
        reply(WORK_STARTED);
        worker.onerror?.(new Event('error') as ErrorEvent);
      }),
    60_000
  );
  await turn();
  assert.equal(await atOnce(broken()), null);

  const slow = fakeWorker((reply) => reply(WORK_STARTED));
  const takeSlow = workAhead(() => slow, 1);
  await turn();
  assert.equal(await takeSlow(), null);
  assert.equal(slow.terminated, 1);

  const loading = fakeWorker(() => {});
  const takeLoading = workAhead(() => loading, 60_000);
  await turn();
  assert.equal(await atOnce(takeLoading()), null, 'no waiting for a script that is still downloading');
  assert.equal(loading.terminated, 1);
});

test('models: their worker is waited for while its script downloads, and given up once that fails', async () => {
  const before = globalThis.Worker;
  const ask = async (then: (worker: Worker) => void) => {
    const worker = fakeWorker(() => {});
    globalThis.Worker = function () {
      return worker;
    } as unknown as typeof Worker;
    const models = buildModelsAhead()();
    globalThis.Worker = before;
    assert.equal(await atOnce(models), 'still waiting');
    then(worker);
    return atOnce(models);
  };
  const library = { props: {} };
  const arrives = await ask((worker) => {
    worker.onmessage?.({ data: WORK_STARTED } as MessageEvent);
    worker.onmessage?.({ data: library } as MessageEvent);
  });
  assert.equal(arrives, library);
  assert.equal(await ask((worker) => worker.onerror?.(new Event('error') as ErrorEvent)), null);
});

/** Run the page's own script with `worker` as the one it starts, or none that can start. */
function runPageScript(worker?: Worker): string[] {
  const started: string[] = [];
  new Function('window', 'Worker', earlyWorkerScript({ w: './assets/w.js' }))(globalThis, function (address: string) {
    if (!worker) throw new Error('blocked');
    started.push(address);
    return worker;
  });
  return started;
}

test('early worker: what it said before the page listened still counts, and only one asker gets it', async () => {
  const done = fakeWorker(() => {});
  assert.deepEqual(runPageScript(done), ['./assets/w.js']);
  done.onmessage?.({ type: 'message', data: WORK_STARTED } as MessageEvent);
  done.onmessage?.({ type: 'message', data: 7 } as MessageEvent);
  const takeDone = workAhead<number>(() => earlyWorker('w')!);
  assert.equal(earlyWorker('w'), undefined);
  assert.equal(await takeDone(), 7);
  assert.equal(done.terminated, 1);

  const half = fakeWorker(() => {});
  runPageScript(half);
  half.onmessage?.({ type: 'message', data: WORK_STARTED } as MessageEvent);
  const takeHalf = workAhead<number>(() => earlyWorker('w')!)();
  half.onmessage?.({ type: 'message', data: 8 } as MessageEvent);
  assert.equal(await takeHalf, 8, 'the rest arrives as usual');
});

test('early worker: one that broke is not waited for, and a page that cannot start one has none', async () => {
  const broken = fakeWorker(() => {});
  runPageScript(broken);
  broken.onmessage?.({ type: 'message', data: WORK_STARTED } as MessageEvent);
  broken.onerror?.({ type: 'error' } as ErrorEvent);
  assert.equal(await atOnce(workAhead(() => earlyWorker('w')!, 60_000)()), null);

  runPageScript();
  assert.equal(earlyWorker('w'), undefined);
});

test('early worker: the built page starts its workers after its stylesheets, in every language', () => {
  const { handler } = startWorkersEarly().transformIndexHtml;
  const names = ['modelWorker', 'openingMapWorker', 'bakeWorker'];
  const files = names.flatMap((name) => [`assets/${name}-b2.js.map`, `assets/${name}-b2.js`]);
  const bundle = Object.fromEntries(['assets/index-a1.js', ...files].map((file) => [file, {}]));
  const [tag] = handler('', { bundle });
  const addresses = names.map((name) => [name, `./assets/${name}-b2.js`]);
  const script = earlyWorkerScript(Object.fromEntries(addresses));
  assert.equal(tag.children, `phoneCard.wanted.then(()=>{${script}})`, 'a phone that gets the card starts none');
  assert.equal(tag.injectTo, 'head');
  for (const name of names) {
    const taker = new RegExp(`earlyWorker\\('${name}'\\) \\?\\?\\s+new Worker\\(new URL\\('\\./${name}\\.ts'`);
    assert.ok(
      Object.values(sources).some((source) => taker.test(source)),
      `the page takes over ${name}`
    );
  }
  assert.match(
    localizeHtmlDocument(`<script>${tag.children}</script>`, 'de', {}, { rootRelativeAssets: true }),
    /"modelWorker":"\/assets\/modelWorker-b2\.js"/
  );
  assert.deepEqual(handler('', {}), [], 'the dev server has no built worker');
  delete bundle['assets/openingMapWorker-b2.js'];
  assert.throws(() => handler('', { bundle }), /no openingMapWorker/);
});

test("map workers: a build has them share the page's own map code instead of carrying a copy", () => {
  const emitted: string[] = [];
  const { transform } = shareCodeWithWorkers();
  const run = (file: string) =>
    transform.call({ emitFile: ({ id }) => `ref${emitted.push(id)}` }, sources[`../src/${file}`], resolve(src, file));
  for (const [file, worker] of [
    ['ui/mapMaker.ts', 'ui/mapWorker.ts'],
    ['ui/openingMap.ts', 'ui/openingMapWorker.ts'],
  ]) {
    const { code } = run(file)!;
    assert.equal(emitted.at(-1), resolve(src, worker));
    assert.ok(existsSync(emitted.at(-1)!));
    assert.match(code, new RegExp(`new Worker\\(import\\.meta\\.ROLLDOWN_FILE_URL_ref${emitted.length}, \\{`));
    assert.doesNotMatch(code, /new URL\(/);
  }
  assert.equal(run('engine/bakedPixels.ts'), null);
  assert.equal(emitted.length, 2);
});

test('baked textures: what the worker drew is used as it is, and nothing is replaced once in use', async () => {
  const smoke = new Uint8Array([1, 2, 3]);
  const panel = bakedPixels('panelInk');
  assert.deepEqual(panel, pixelPainters.panelInk());
  const before = globalThis.Worker;
  globalThis.Worker = function () {
    return fakeWorker((reply) => {
      reply(WORK_STARTED);
      reply([
        ['smokeNoise', smoke],
        ['panelInk', new Uint8Array(1)],
      ]);
    });
  } as unknown as typeof Worker;
  const ready = bakePixelsAhead();
  globalThis.Worker = before;
  await turn();
  await ready();
  assert.equal(bakedPixels('smokeNoise'), smoke);
  assert.equal(bakedPixels('panelInk'), panel);
});

test('surface relief: a renderer built while the worker carves is given the pixels later, and the next one at once', async () => {
  const carved = new Uint8Array([4, 5, 6]);
  const before = globalThis.Worker;
  const asked: unknown[] = [];
  let done = (): void => {};
  globalThis.Worker = function () {
    const worker = fakeWorker((reply) => {
      done = () => reply(carved);
    });
    worker.postMessage = (ink: unknown) => asked.push(ink);
    return worker;
  } as unknown as typeof Worker;
  carveReliefAhead();
  carveReliefAhead();
  globalThis.Worker = before;
  assert.deepEqual(asked, [bakedPixels('terrainInk')]);
  const late: Uint8Array[] = [];
  assert.equal(
    reliefPixels((pixels) => late.push(pixels)),
    null
  );
  await turn();
  assert.deepEqual(late, []);
  done();
  await turn();
  assert.deepEqual(late, [carved]);
  assert.equal(
    reliefPixels(() => assert.fail('It was there already')),
    carved
  );
});

/** A digest that sees typed arrays, sets, maps and shared objects. */
function digest(root: unknown): string {
  let hash = 0;
  const seen = new Map<object, number>();
  const mix = (text: string | number) => {
    for (const char of String(text)) hash = (Math.imul(hash, 31) + char.charCodeAt(0)) | 0;
  };
  const walk = (value: unknown): void => {
    if (!value || typeof value !== 'object') return mix(typeof value === 'function' ? 'function' : `${value};`);
    const known = seen.get(value);
    if (known !== undefined) return mix(`#${known}`);
    seen.set(value, seen.size);
    if (ArrayBuffer.isView(value)) {
      const bytes = new Uint8Array(value.buffer, value.byteOffset, value.byteLength);
      mix(value.constructor.name);
      for (let i = 0; i < bytes.length; i++) hash = (Math.imul(hash, 31) + bytes[i]) | 0;
    } else if (value instanceof Map || value instanceof Set) for (const item of value) walk(item);
    else
      for (const [key, item] of Object.entries(value)) {
        mix(key);
        walk(item);
      }
  };
  walk(root);
  return `${seen.size}:${hash}`;
}

test('models built in a worker: nothing is lost on the way, and the page misses nothing by not building them', () => {
  const modules = import.meta.glob(['../src/assets/**/*.ts', '!**/modelWorker.ts'], { eager: true });
  const pageState = () =>
    Object.entries(modules).map(([file, exports]) => [file, digest({ ...(exports as Record<string, unknown>) })]);
  const before = pageState();
  const models = buildCpuModels({ campaign: false });
  assert.ok(before.length > 200);
  assert.deepEqual(pageState(), before, 'a base model that records something for the page needs it sent over too');

  // The same copy a worker's message makes. It throws if a model carries a function.
  const sent = structuredClone(models);
  assert.equal(digest(sent), digest(models));

  const upload = (_gl: unknown, mesh: { indices: ArrayLike<number> }) => ({ count: mesh.indices.length });
  const library = (built: typeof models) => digest(uploadModelLibrary({}, upload, built));
  assert.equal(library(sent), library(models));
  assert.notEqual(library({ ...sent, props: {} }), library(models), 'the models handed over are the ones used');
});

test('page script: it carries neither the model builders nor the agent interface, and misses no setup of theirs', async () => {
  const tables = `${src}/assets/environment/tables.ts`;
  const reached = new Set<string>();
  const follow = (file: string): void => {
    if (reached.has(file) || !existsSync(file)) return;
    reached.add(file);
    if (file === tables) return; // plain data in a build
    const imports = /^(?:import|export)\s+(?!type\b)(?:[^'";]*?\sfrom\s+)?'(\.[^']+)\.js'/gm;
    for (const [, path] of readFileSync(file, 'utf8').matchAll(imports)) follow(resolve(dirname(file), `${path}.ts`));
  };
  follow(`${src}/main.ts`);
  assert.ok(reached.has(`${src}/assets/modelUpload.ts`) && reached.has(`${src}/game/simulation.ts`));
  assert.ok(reached.size > 300, `${reached.size} files`);
  assert.ok(reached.has(tables));
  for (const file of ['assets/models', 'assets/environment/catalog', 'assets/environment/street', 'net/webmcp']) {
    assert.ok(existsSync(`${src}/${file}.ts`), file);
    assert.equal(reached.has(`${src}/${file}.ts`), false, file);
  }

  // Some scenery files add their live signs to a shared list. The page must not rely on a builder's file for that.
  const files = import.meta.glob<object>('../src/assets/**/*.ts');
  const onPage = Object.entries(files).filter(([file]) => reached.has(resolve(import.meta.dirname, file)));
  vi.resetModules();
  const loaded = await Promise.all(onPage.map(async ([file, load]) => [file, await load()] as const));
  const state = () => loaded.map(([file, exports]) => [file, digest({ ...exports })]);
  const before = state();
  assert.ok(before.some(([file]) => file.endsWith('environment/tables.ts')));
  await files['../src/assets/models.ts']();
  assert.deepEqual(state(), before);
});

test('scenery tables: a build writes out exactly what the live tables hold', async () => {
  const { load } = writeOutTables();
  assert.equal(await load('/any/src/assets/environment/catalog.ts'), null);
  const code = await load('C:\\any\\src\\assets\\environment\\tables.ts');
  const written = (await import(`data:text/javascript,${encodeURIComponent(code!)}`)) as object;
  const live = await import('../src/assets/environment/tables.js');
  assert.deepEqual({ ...written }, { ...live });
  assert.ok(live.softScenery.size > 100 && Object.keys(live.cityScreens).length > 50);
});

test('campaign: builds leave it out until players can open it, and nothing else loses its setup', () => {
  const config = (command: 'serve' | 'build') => viteConfig({ command, mode: 'test' }) as UserConfig;
  const flag = 'globalThis.__MALFUTURE_NO_CAMPAIGN__';
  assert.equal(config('serve').define?.[flag], false);
  assert.equal(config('build').define?.[flag], !CAMPAIGN_ENABLED);

  const built = config('build');
  const rules = [built.build?.rolldownOptions?.treeshake, built.worker?.rolldownOptions?.treeshake];
  for (const rule of rules) {
    if (CAMPAIGN_ENABLED) {
      assert.equal(rule, true);
      continue;
    }
    const { moduleSideEffects } = rule as { moduleSideEffects: (id: string) => boolean | undefined };
    const verdict = (file: string) => {
      assert.ok(existsSync(resolve(import.meta.dirname, '../src', file)), file);
      return moduleSideEffects(`/any/src/${file}`);
    };
    for (const file of ['game/campaign/content/index.ts', 'game/map/campaign/index.ts', 'ui/campaignSession.ts'])
      assert.equal(verdict(file), false, file);
    for (const file of ['assets/campaign/liveSigns.ts', 'engine/render/campaignCutaways.ts', 'game/simulation.ts'])
      assert.equal(verdict(file), undefined, `${file} also serves skirmish maps`);
    // Builds also leave out the campaign's media, so only code they leave out may ask for it.
    const asking = Object.keys(sources).filter((file) => CAMPAIGN_MEDIA.test(sources[file]));
    assert.ok(asking.length > 5);
    for (const file of asking) assert.equal(verdict(file.replace('../src/', '')), false, file);
  }
});

test('shaders started early are the ones the renderer uses', async () => {
  const started = { terrainCel: {} };
  const inits: unknown[] = [];
  const part = { init: (programs: unknown) => inits.push(programs) };
  const ctx = { gl: {}, programs: {}, expansionRenderer: part, wave2Renderer: part };
  const { compileShadersAsync } = ComicRenderer.prototype;
  await compileShadersAsync.call(ctx as unknown as ComicRenderer, {}, Promise.resolve(started) as never);
  assert.equal(ctx.programs, started);
  assert.deepEqual(inits, [started, started]);
});

test('storage: opening it for the first time makes no error for a worker that never ran', () => {
  const storage = new StorageManager();
  storage._rejectPending = () => assert.fail('the browser reads all of `main` for its line numbers');
  storage._terminateWorker();
});

/** A splash on a page that shows it since `paintedAt`, with only the parts that decide when it goes. */
function openSplash(paintedAt: number | null, withButton = true) {
  const page = globalThis as { document?: unknown };
  const before = page.document;
  const parts: Record<string, unknown> = { 'boot-splash': createFakeElement('section') };
  const wrap = createFakeElement('div');
  wrap.hidden = true;
  if (withButton) Object.assign(parts, { 'boot-start-wrap': wrap, 'boot-start-btn': createFakeElement('button') });
  page.document = { getElementById: (id: string) => parts[id] ?? null, createElement: createFakeElement };
  const paints = vi
    .spyOn(performance, 'getEntriesByName')
    .mockReturnValue((paintedAt === null ? [] : [{ startTime: paintedAt }]) as PerformanceEntryList);
  try {
    const splash = new BootSplashController({ fadeDurationMs: 1 });
    return Object.assign(splash, { offeredYet: () => !wrap.hidden });
  } finally {
    paints.mockRestore();
    page.document = before;
  }
}

test('splash: the start button counts the time the page has shown it, and does not wait for hidden work', async () => {
  assert.equal(openSplash(performance.now() - 751).waitMs, 0);
  const wait = openSplash(performance.now() - 300).waitMs;
  assert.ok(wait > 400 && wait <= 450, `${wait} ms of 750 left`);
  assert.ok(openSplash(null).waitMs > 700, 'not painted yet: the time starts now');

  const splash = openSplash(performance.now() - 751);
  let finish = () => {};
  let gone = false;
  const until = new Promise<void>((resolve) => (finish = resolve));
  const complete = splash.complete({ until }).then(() => (gone = true));
  assert.ok(splash.offeredYet());
  assert.notEqual(await atOnce(splash.offered), 'still waiting');
  splash._triggerStart();
  await turn();
  assert.equal(splash.root?.classList.contains('is-dismissing'), false, 'pressed, but what it hides is not done');
  assert.equal(gone, false);
  finish();
  await turn();
  await complete;
  assert.ok(gone);
});

test('splash: hidden work never waits for a start button that will not come', async () => {
  const missing = openSplash(performance.now() - 751, false);
  void missing.complete({ until: new Promise(() => {}) });
  assert.notEqual(await atOnce(missing.offered), 'still waiting');

  const early = openSplash(performance.now());
  void early.complete();
  assert.equal(await atOnce(early.offered), 'still waiting');
  early.skipImmediate();
  assert.notEqual(await atOnce(early.offered), 'still waiting');

  // A room link opens the lobby without the button, but only over the finished lobby picture.
  let finish = () => {};
  const joining = openSplash(performance.now());
  const complete = joining.complete({ instant: true, until: new Promise<void>((resolve) => (finish = resolve)) });
  assert.equal(await atOnce(complete), 'still waiting');
  finish();
  assert.notEqual(await atOnce(complete), 'still waiting');
});

test('agent interface: a request that comes before it has loaded waits for it', () => {
  const main = sources['../src/app/mount.ts'];
  const bridge = main.slice(main.search(/addEventListener\(\s*'message'/));
  const waits = bridge.indexOf('await requestAgent(true)');
  assert.ok(waits > 0 && waits < bridge.indexOf("'malfuture:agent:list'"));
  assert.match(
    main,
    /loadingAgent \?\?= bootSplash\.offered\s*\.then\(async \(\) => \{[\s\S]{0,260}import\('\.\.\/net\/webmcp\.js'\)/
  );
});

test('uploaded texture pixels are released and regenerate on the next request', async () => {
  const { retainedPixelBytes, releaseBakedPixels, bakedPixels } = await import('../src/engine/bakedPixels.js');
  const before = bakedPixels('panelInk');
  assert.ok(retainedPixelBytes() >= before.byteLength);
  releaseBakedPixels();
  assert.equal(retainedPixelBytes(), 0);
  const again = bakedPixels('panelInk');
  assert.notEqual(before, again);
  assert.deepEqual(again, before);
  releaseBakedPixels();
});

test('disabled campaign rejects authored logic, translated missions and styles at build time', () => {
  const plugin = skirmishBundle();
  for (const id of [
    '/src/game/campaign/catalog.ts',
    '/src/i18n/locales/en/campaign.json',
    '/src/game/sim/operations/index.ts',
  ]) {
    assert.throws(
      () => plugin.generateBundle({}, { game: { type: 'chunk', modules: { [id]: { renderedLength: 1 } } } }),
      /Unexpected campaign module/
    );
  }
  assert.throws(
    () => plugin.generateBundle({}, { style: { type: 'asset', source: '.campaign-hud-root .job-trail {}' } }),
    /Campaign stylesheet/
  );
  assert.doesNotMatch(plugin.load(resolve(import.meta.dirname, '../styles/hud.css'))!, /hud\/campaign/);
  assert.match(
    plugin.transform(sources['../src/i18n/index.ts'], '/src/i18n/index.ts')!,
    /!\.\/locales\/\*\/campaign\.json/
  );
  plugin.generateBundle(
    {},
    { game: { type: 'chunk', modules: { '/src/game/skirmishRoster.ts': { renderedLength: 1337 } } } }
  );
});
