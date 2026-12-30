import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, beforeEach, test, vi } from 'vite-plus/test';
import { keepTrying, pageLoaderScript } from '../src/engine/pageLoader.js';
import { earlyWorkerScript } from '../src/engine/workAhead.js';
import { localizeHtmlDocument } from '../src/i18n/buildHtml.js';
import { StorageManager } from '../src/game/storageManager.js';
import { SUPPORTED_LOCALES, type MessageCatalog } from '../src/i18n/types.js';
import { phoneCardScript } from '../src/ui/phoneCard.js';
import { loadPagePatiently } from '../vite.config.js';

const DEP = './assets/map-a1.js';
const MAIN = './assets/index-b2.js';
const STYLE = './assets/index-c3.css';
const FILES = { scripts: [DEP, MAIN], style: STYLE, buildId: 'old' };

interface Tag {
  tag: string;
  src?: string;
  rel?: string;
  href?: string;
  textContent?: string;
  onload?: () => void;
  onerror?: () => void;
  remove: () => void;
  cloneNode: () => Tag;
}

/** A page that runs the loader's own script. `fails` says how often each address still fails to arrive. */
function openPage(
  fails: Record<string, number> = {},
  state: unknown = null,
  silent = false,
  gamePromise = Promise.resolve()
) {
  const heard: Record<string, ((event: unknown) => void)[]> = {};
  const parts = {
    'boot-reconnect': { hidden: true },
    'boot-stage-text': { hidden: false },
    'boot-start-wrap': { hidden: true },
  };
  const page = {
    asked: [] as string[],
    head: [] as Tag[],
    reloads: 0,
    release: 'old',
    online: true,
    blocked: false,
    whole: true,
    bodyless: false,
    readyState: 'loading',
    versions: 0,
    answerMs: 0,
    history: {
      state,
      replaceState(next: unknown) {
        this.state = next;
      },
    },
    message: () => !parts['boot-reconnect'].hidden && parts['boot-stage-text'].hidden,
    say: (type: string, target?: unknown) => (heard[type] ?? []).slice().forEach((hear) => hear({ type, target })),
    parsed() {
      page.readyState = 'interactive';
      page.say('DOMContentLoaded');
    },
    window: { phoneCard: { wanted: gamePromise } } as {
      phoneCard: unknown;
      pageLoader?: { started: boolean; lineBack: () => Promise<boolean> };
    },
  };
  const element = (tag: string): Tag => ({
    tag,
    remove() {
      page.head = page.head.filter((other) => other !== this);
    },
    cloneNode() {
      return { ...this };
    },
  });
  const arrive = (address: string, then: (ok: boolean) => void) => {
    page.asked.push(address);
    if (silent) return;
    setTimeout(() => then(page.online && !(fails[address]-- > 0)), 5);
  };
  const document = {
    get readyState() {
      return page.readyState;
    },
    body: { classList: { contains: (name: string) => name === 'is-booting' } },
    getElementById: (id: keyof typeof parts) => (page.bodyless ? null : parts[id]),
    getElementsByTagName: () => page.head,
    createElement: element,
    querySelector: (selector: string) =>
      selector.includes('noscript')
        ? page.whole || null
        : (page.head.find(({ tag, rel }) => tag === 'link' && !rel) ?? null),
    addEventListener: (type: string, hear: (event: unknown) => void) => (heard[type] ??= []).push(hear),
    head: {
      append(tag: Tag) {
        page.head.push(tag);
        if (tag.tag === 'script') arrive(tag.src!, (ok) => (ok ? tag.onload : tag.onerror)?.());
        if (tag.tag === 'link' && tag.rel !== 'modulepreload')
          arrive(STYLE, (ok) => page.say(ok ? 'load' : 'error', tag));
      },
    },
  };
  const scope = {
    globalThis: page.window,
    document,
    history: page.history,
    location: { href: 'https://malfuture.com/?lang=de', reload: () => page.reloads++ },
    addEventListener: document.addEventListener,
    AbortSignal: {
      timeout(ms: number) {
        const limit = new AbortController();
        setTimeout(() => limit.abort(), ms);
        return limit.signal;
      },
    },
    fetch: async (url: URL, { signal }: { signal: AbortSignal }) => {
      assert.equal(url.href, 'https://malfuture.com/version.json');
      page.versions++;
      if (!page.online || page.blocked) throw new TypeError('Failed to fetch');
      if (page.answerMs) {
        await new Promise((resolve, reject) => {
          setTimeout(resolve, page.answerMs);
          signal.addEventListener('abort', reject);
        });
      }
      return { json: async () => ({ buildId: page.release }) };
    },
  };
  new Function(...Object.keys(scope), pageLoaderScript(FILES))(...Object.values(scope));
  document.head.append(element('link'));
  return page;
}
const count = (page: { asked: string[] }, address: string) => page.asked.filter((asked) => asked === address).length;

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  delete (globalThis as { pageLoader?: unknown }).pageLoader;
});

test('page loader: on a good line each file is asked for once, and the main script waits for all it needs', async () => {
  const page = openPage();
  await vi.advanceTimersByTimeAsync(100);
  assert.deepEqual(page.asked, [STYLE, DEP], 'the page is not read to its end yet');
  page.parsed();
  await vi.advanceTimersByTimeAsync(100);
  assert.deepEqual(page.asked, [STYLE, DEP, MAIN]);
  assert.equal(page.window.pageLoader?.started, true);
  assert.equal(page.versions, 0);
  assert.equal(page.message(), false);
});

test('page loader: a visitor who gets the phone card downloads nothing of the game until they want it', async () => {
  let want = () => {};
  const page = openPage({}, null, false, new Promise<void>((resolve) => (want = resolve)));
  page.parsed();
  await vi.advanceTimersByTimeAsync(60_000);
  assert.deepEqual(page.asked, [STYLE]);
  assert.equal(page.versions, 0);
  assert.ok(!page.head.some(({ rel }) => rel === 'modulepreload'));
  want();
  await vi.advanceTimersByTimeAsync(100);
  assert.deepEqual(page.asked, [STYLE, DEP, MAIN]);
  assert.deepEqual(
    page.head.filter(({ rel }) => rel === 'modulepreload').map(({ href }) => href),
    [DEP, MAIN]
  );
});

test('page loader: after a lost connection it says so, asks again at the same addresses, and starts the game once', async () => {
  const page = openPage();
  page.parsed();
  page.online = false;
  await vi.advanceTimersByTimeAsync(0);
  page.asked.length = 0;
  await vi.advanceTimersByTimeAsync(60_000);
  assert.ok(page.message());
  assert.ok(page.versions >= 6 && page.versions <= 14, `${page.versions} questions in a minute`);
  assert.deepEqual(
    page.asked.filter((address) => address === MAIN),
    [],
    'nothing is downloaded while nobody answers'
  );
  page.online = true;
  page.say('online');
  await vi.advanceTimersByTimeAsync(100);
  assert.equal(count(page, MAIN), 1);
  assert.ok(page.asked.every((address) => [DEP, MAIN, STYLE].includes(address)));
  await vi.advanceTimersByTimeAsync(2000);
  assert.equal(page.message(), false);
  assert.equal(page.reloads, 0);
});

test('page loader: it still says so when the line was lost before the page got to its message', async () => {
  const page = openPage();
  page.online = false;
  page.bodyless = true;
  await vi.advanceTimersByTimeAsync(100);
  page.bodyless = false;
  await vi.advanceTimersByTimeAsync(1000);
  assert.ok(page.message());
});

test('page loader: a main script or an import that fails is asked for until it arrives', async () => {
  const page = openPage({ [DEP]: 3, [MAIN]: 2 });
  page.parsed();
  const begun: boolean[] = [];
  await vi.advanceTimersByTimeAsync(1000);
  assert.equal(count(page, MAIN), 0, 'Safari never forgives a script whose import failed');
  while (count(page, MAIN) < 3) {
    await vi.advanceTimersByTimeAsync(1);
    begun.push(page.window.pageLoader!.started);
  }
  assert.ok(!begun.includes(true), 'a worker lost together with the main script has to be started again');
  await vi.advanceTimersByTimeAsync(60_000);
  assert.equal(page.window.pageLoader!.started, true);
  assert.deepEqual(page.asked, [STYLE, DEP, DEP, DEP, DEP, MAIN, MAIN, MAIN]);
  assert.equal(page.head.filter(({ src }) => src === MAIN).length, 1);
});

test('page loader: without its styles the page shows the message alone, and the game does not start', async () => {
  const page = openPage({ [STYLE]: 2 });
  page.parsed();
  await vi.advanceTimersByTimeAsync(1000);
  assert.match(page.head.find(({ tag }) => tag === 'style')?.textContent ?? '', /body\{visibility:hidden/);
  assert.match(page.head.find(({ tag }) => tag === 'style')?.textContent ?? '', /#mobile-gate\{display:none\}/);
  assert.ok(page.message());
  assert.equal(count(page, MAIN), 0);
  await vi.advanceTimersByTimeAsync(5000);
  assert.deepEqual([count(page, STYLE), count(page, MAIN)], [3, 1]);
  assert.equal(
    page.head.some(({ tag }) => tag === 'style'),
    false
  );
  assert.equal(page.message(), false);
});

test('page loader: a release that removes the files gets a new page once, never in a loop', async () => {
  const first = openPage({ [MAIN]: Infinity });
  first.release = 'new';
  first.parsed();
  await vi.advanceTimersByTimeAsync(60_000);
  assert.equal(first.reloads, 1);

  const second = openPage({ [MAIN]: Infinity }, first.history.state);
  second.release = 'new';
  second.parsed();
  await vi.advanceTimersByTimeAsync(60_000);
  assert.equal(second.reloads, 0);
  assert.ok(count(second, MAIN) > 4, 'it goes on asking');
});

test('page loader: two servers that disagree about the newest release get three new pages, not one after another', async () => {
  let state: unknown = null;
  let reloads = 0;
  for (let visit = 0; visit < 12; visit++) {
    const page = openPage({ [MAIN]: Infinity }, state);
    page.release = `release ${visit}`;
    page.parsed();
    await vi.advanceTimersByTimeAsync(5000);
    reloads += page.reloads;
    state = page.history.state;
  }
  assert.equal(reloads, 3);
});

test('page loader: the game starts although the question for the version is blocked', async () => {
  const page = openPage({ [DEP]: 1, [MAIN]: 2 });
  page.blocked = true;
  page.parsed();
  await vi.advanceTimersByTimeAsync(90_000);
  assert.equal(page.window.pageLoader!.started, true);
});

test('page loader: the game starts without the styles when only they never arrive', async () => {
  const page = openPage({ [STYLE]: Infinity });
  page.parsed();
  await vi.advanceTimersByTimeAsync(60_000);
  assert.equal(count(page, MAIN), 1);
  assert.ok(!page.head.some(({ tag }) => tag === 'style'));
  assert.equal(page.message(), false);

  const offline = openPage({ [STYLE]: Infinity });
  offline.online = false;
  offline.parsed();
  await vi.advanceTimersByTimeAsync(600_000);
  assert.equal(count(offline, MAIN), 0, 'a line that is down is no reason to give up the styles');
  assert.ok(offline.message());
  assert.ok(offline.head.some(({ tag }) => tag === 'style'));
});

test('page loader: one failed try, or a slow line, does not say that the connection is lost', async () => {
  const page = openPage({ [MAIN]: 1 });
  page.parsed();
  const told: boolean[] = [];
  for (let ms = 0; ms < 5000; ms += 50) {
    await vi.advanceTimersByTimeAsync(50);
    told.push(page.message());
  }
  assert.equal(page.window.pageLoader!.started, true);
  assert.ok(!told.includes(true));

  const slow = openPage({}, null, true);
  slow.answerMs = 20_000;
  slow.parsed();
  await vi.advanceTimersByTimeAsync(120_000);
  assert.equal(slow.message(), false);
});

test('page loader: a page that was itself cut off is fetched again', async () => {
  const ended = openPage();
  ended.whole = false;
  ended.parsed();
  await vi.advanceTimersByTimeAsync(5000);
  assert.equal(ended.reloads, 1);
  assert.equal(count(ended, MAIN), 0, 'the game does not start on a page that is about to go');

  const extension = openPage({}, ended.history.state);
  extension.whole = false;
  extension.parsed();
  await vi.advanceTimersByTimeAsync(5000);
  assert.equal(extension.reloads, 0);
  assert.equal(count(extension, MAIN), 1, 'some browser extensions remove the last element');

  const waiting = openPage();
  await vi.advanceTimersByTimeAsync(25_000);
  assert.equal(waiting.reloads, 1, 'Chrome and Safari never say that the page has ended');
});

test('page loader: it notices a line that went silent without closing', async () => {
  const page = openPage({}, null, true);
  page.parsed();
  await vi.advanceTimersByTimeAsync(9000);
  assert.equal(page.message(), false);
  page.online = false;
  await vi.advanceTimersByTimeAsync(2500);
  assert.ok(page.versions > 0);
  assert.ok(page.message());
});

test('early worker: one that did not arrive is started again, unless the game starts its own by then', async () => {
  const run = async (started: boolean, failures = 1) => {
    const workers: { onerror?: (event: unknown) => void }[] = [];
    let back = () => {};
    const pageLoader = { started: false, lineBack: () => new Promise<void>((done) => (back = done)) };
    const window: { earlyWorkers: Record<string, unknown>; pageLoader: unknown } = { earlyWorkers: {}, pageLoader };
    const script = earlyWorkerScript({ w: './w.js' }).replaceAll('earlyWorkers[', 'window.earlyWorkers[');
    new Function('window', 'Worker', script)(window, function () {
      const worker = {};
      workers.push(worker);
      return worker;
    });
    workers[0].onerror?.({ type: 'error' });
    assert.equal(window.earlyWorkers.w, undefined, 'nobody takes the broken one');
    pageLoader.started = started;
    back();
    await vi.advanceTimersByTimeAsync(1);
    for (let failed = 1; failed < failures; failed++) {
      workers.at(-1)!.onerror?.({ type: 'error' });
      back();
      await vi.advanceTimersByTimeAsync(1);
    }
    return workers.length;
  };
  assert.equal(await run(false), 2);
  assert.equal(await run(true), 1);
  assert.equal(await run(false, 9), 4, 'something blocks workers here');
});

test('later parts: they are asked for again when the line is back, and given up when that does not help', async () => {
  let calls = 0;
  const load = (failures: number) => async () => {
    if (++calls <= failures) throw new TypeError('Failed to fetch dynamically imported module');
    return 'part';
  };
  await assert.rejects(keepTrying(load(1)), /Failed to fetch/, 'the dev server has no loader');
  let waits = 0;
  let answers = true;
  (globalThis as { pageLoader?: unknown }).pageLoader = { lineBack: async () => (waits++, answers) };
  calls = 0;
  assert.equal(await keepTrying(load(3)), 'part');
  assert.equal(waits, 3);
  calls = 0;
  await assert.rejects(keepTrying(load(Infinity), 4), /Failed to fetch/);
  assert.equal(calls, 4);
  calls = 0;
  answers = false;
  await assert.rejects(keepTrying(load(Infinity), 2), /Failed to fetch/);
  assert.equal(calls, 5, 'nobody waits for ever where the question is blocked');
});

test('saved games: a worker that is only slow, or not allowed, is not tried a second time', async () => {
  let made = 0;
  let behave = (_worker: EventTarget) => {};
  class FakeWorker extends EventTarget {
    constructor() {
      super();
      made++;
      behave(this);
    }
    postMessage() {}
    terminate() {}
  }
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('navigator', { storage: { getDirectory: async () => ({}) } });
  (globalThis as { pageLoader?: unknown }).pageLoader = { lineBack: async () => true };
  const start = async (how: typeof behave) => {
    made = 0;
    behave = how;
    const storage = new StorageManager({ indexedDB: null, localStorage: null });
    const ready = storage.init();
    await vi.advanceTimersByTimeAsync(9000);
    return [made, (await ready).backend];
  };
  try {
    assert.deepEqual(await start(() => {}), [1, 'memory']);
    const forbid = () => {
      throw new Error('denied');
    };
    assert.deepEqual(await start(forbid), [1, 'memory']);
    const lose = (worker: EventTarget) => void setTimeout(() => worker.dispatchEvent(new Event('error')), 5);
    assert.deepEqual(await start(lose), [2, 'memory'], 'its script did not arrive');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('later parts: every script and language file the game loads later is asked for again', () => {
  const sources = import.meta.glob<string>('../src/**/*.ts', { eager: true, query: '?raw', import: 'default' });
  let found = 0;
  for (const [file, source] of Object.entries(sources)) {
    for (const { index, 0: line } of source.matchAll(/^(?!\s*(?:\/\/|\*)).*[^\w.]import\('\.[^']+'\)(?![.;,\w])/gm)) {
      if (/typeof import|: import\(|as import/.test(line)) continue;
      found++;
      assert.match(source.slice(index, index + line.length), /keepTrying\(\(\) => import\(/, `${file}: ${line}`);
    }
  }
  assert.equal(found, 6);
  const languages = sources['../src/i18n/index.ts'];
  assert.match(sources['../src/i18n/campaignArchive.ts'], /keepTrying\(loader\)/);
  assert.match(languages, /keepTrying\(localeJsonLoaders\[k\]\)/);
  assert.match(sources['../src/game/storageManager.ts'], /keepTrying\(\(\) => this\._startWorker\(\), 2\)/);
});

test('built page: the loader comes before the files it looks after, and lists each after what it imports', () => {
  const { handler } = loadPagePatiently('b7').transformIndexHtml;
  const html =
    '<link rel="modulepreload" crossorigin href="./assets/map-a1.js">' +
    '<script type="module" crossorigin src="./assets/index-b2.js"></script>\n' +
    '<link rel="stylesheet" crossorigin href="./assets/index-c3.css">';
  const bundle = {
    'assets/index-b2.js': { imports: ['assets/map-a1.js', 'assets/base-d4.js'] },
    'assets/map-a1.js': { imports: ['assets/base-d4.js'] },
    'assets/base-d4.js': {},
  };
  const built = handler(html, { bundle });
  assert.ok(built.indexOf('<script>') < built.indexOf('<link'));
  assert.doesNotMatch(built, /<script type="module"/);
  assert.doesNotMatch(built, /modulepreload" cross/, 'a phone would download it');
  const files = { scripts: ['./assets/base-d4.js', DEP, MAIN], style: STYLE, buildId: 'b7' };
  assert.ok(built.includes(`try{${phoneCardScript()};${pageLoaderScript(files)}}catch`));
  const head: { src: string }[] = [];
  const document = { createElement: () => ({}), head: { append: (tag: { src: string }) => head.push(tag) } };
  const script = /<script>(.*?)<\/script>/s.exec(built)![1];
  new Function('document', 'matchMedia', 'console', script)(document, undefined, { error() {} });
  assert.deepEqual(head, [{ type: 'module', crossOrigin: '', src: MAIN }], 'a broken loader leaves a plain page');
  assert.match(localizeHtmlDocument(built, 'de', {}, { rootRelativeAssets: true }), /"\/assets\/index-b2\.js"\]/);
  assert.equal(handler(html, {}), html, 'the dev server serves the main script itself');
  assert.throws(() => handler('', { bundle }), /no main script/);
});

test('built page: each language has the message in the page itself, before any script has arrived', () => {
  const root = resolve(import.meta.dirname, '..');
  const html = readFileSync(resolve(root, 'index.html'), 'utf8');
  const seen = new Set<string>();
  for (const locale of SUPPORTED_LOCALES) {
    const file = resolve(root, `src/i18n/locales/${locale}/ui.json`);
    const catalog = JSON.parse(readFileSync(file, 'utf8')) as MessageCatalog;
    const text = String(catalog['html.splash.reconnecting']);
    seen.add(text);
    const page = localizeHtmlDocument(html, locale, catalog);
    assert.ok(/id="boot-reconnect"[^>]* hidden>([^<]*)</.exec(page)?.[1] === text, locale);
  }
  assert.equal(seen.size, SUPPORTED_LOCALES.length);
});
