import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { buildCpuModels, createModelLibrary } from '../src/assets/models.js';
import { bakedPixels, bakePixelsAhead } from '../src/engine/bakedPixels.js';
import { pixelPainters } from '../src/engine/pixelPainters.js';
import { ComicRenderer } from '../src/engine/renderer.js';
import { WORK_STARTED, workAhead } from '../src/engine/workAhead.js';

type Reply = (data: unknown) => void;

/** A worker that behaves as `run` says, once the page has had time to listen. */
function fakeWorker(run: (reply: Reply, worker: Worker) => void) {
  const worker = { terminated: 0, terminate: () => void worker.terminated++ } as unknown as Worker & {
    terminated: number;
  };
  queueMicrotask(() => run((data) => worker.onmessage?.({ data } as MessageEvent), worker));
  return worker;
}
const turn = () => new Promise((resolve) => setTimeout(resolve));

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
  assert.equal(await broken(), null);

  const slow = fakeWorker((reply) => reply(WORK_STARTED));
  const takeSlow = workAhead(() => slow, 1);
  await turn();
  assert.equal(await takeSlow(), null);
  assert.equal(slow.terminated, 1);

  const loading = fakeWorker(() => {});
  const takeLoading = workAhead(() => loading, 60_000);
  await turn();
  assert.equal(await takeLoading(), null, 'no waiting for a script that is still downloading');
  assert.equal(loading.terminated, 1);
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
  const library = (built: typeof models) => digest(createModelLibrary({}, upload, { campaign: false, built }));
  assert.equal(library(sent), library(models));
  assert.notEqual(library({ ...sent, props: {} }), library(models), 'the models handed over are the ones used');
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
