import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'vite-plus/test';
import { generateMap } from '../src/game/mapGen.js';
import { WORK_STARTED } from '../src/engine/workAhead.js';
import { mapKey, matchMap, OPENING_MAP, type MapData, type MapRequest } from '../src/game/matchMap.js';
import { MapMaker, type MadeMap } from '../src/ui/mapMaker.js';
import { makeOpeningMapAhead } from '../src/ui/openingMap.js';

function fakeWorker() {
  const sent: string[] = [];
  const worker = { sent, terminated: 0, postMessage: ([mapId]: MapRequest) => void sent.push(mapId!) };
  return Object.assign(worker, { terminate: () => void worker.terminated++ }) as unknown as Worker & typeof worker;
}

test('map maker: one map at a time, and only the newest of the rest', () => {
  const worker = fakeWorker();
  const done: unknown[] = [];
  const maker = new MapMaker(
    (made) => done.push(made?.key),
    () => worker
  );
  const reply = (mapId: string) => worker.onmessage?.({ data: { key: mapKey(mapId) } } as MessageEvent);

  for (const mapId of ['a', 'b', 'c']) assert.equal(maker.ask([mapId]), true);
  assert.deepEqual(worker.sent, ['a']);
  reply('a');
  assert.deepEqual([done, worker.sent], [[mapKey('a')], ['a', 'c']]);

  // Back to the one already being made: whatever was waiting is no longer wanted.
  maker.ask(['d']);
  maker.ask(['c']);
  reply('c');
  assert.deepEqual(
    [done, worker.sent],
    [
      [mapKey('a'), mapKey('c')],
      ['a', 'c'],
    ]
  );
  maker.ask(['e']);
  assert.deepEqual(worker.sent, ['a', 'c', 'e']);
});

test('map maker: without a working worker the lobby is told to make its own', () => {
  let starts = 0;
  const blocked = new MapMaker(
    () => assert.fail(),
    () => {
      starts++;
      throw new Error('blocked');
    }
  );
  assert.equal(blocked.ask(['a']), false);
  assert.equal(blocked.ask(['a']), false);
  assert.equal(starts, 1);

  const worker = fakeWorker();
  const done: unknown[] = [];
  const maker = new MapMaker(
    (made) => done.push(made),
    () => worker
  );
  maker.ask(['a']);
  maker.ask(['b']);
  worker.onerror?.({} as ErrorEvent);
  assert.deepEqual(done, [null]);
  assert.equal(worker.terminated, 1);
  assert.equal(maker.ask(['b']), false);
  assert.deepEqual(worker.sent, ['a']);
});

test('map worker: its maps are the ones the page would have made', async () => {
  const replies: MadeMap[] = [];
  const scope = { onmessage: null as ((event: unknown) => void) | null, postMessage: (r: MadeMap) => replies.push(r) };
  const before = (globalThis as { self?: unknown }).self;
  (globalThis as { self?: unknown }).self = scope;
  try {
    await import('../src/ui/mapWorker.js');
    const requests: MapRequest[] = [
      ['caldera'],
      ['resonator_spire', 9, { players: 3 }],
      ['procedural', 12, { players: 2, theme: 'acid_marsh' }],
    ];
    for (const request of requests) {
      // A worker's messages are copied on the way in and on the way out.
      scope.onmessage?.({ data: structuredClone(request) });
      const { key, data } = structuredClone(replies.at(-1)!);
      assert.equal(key, mapKey(...request));
      const expected = Object.entries(generateMap(...request)).filter(([, value]) => typeof value !== 'function');
      assert.ok(isDeepStrictEqual(data, Object.fromEntries(expected)), key);
      assert.ok(data.props.length > 100, 'a whole map, props included');
    }
  } finally {
    (globalThis as { self?: unknown }).self = before;
  }
});

test('opening map: the page plays the one the worker made while it loaded', async () => {
  const said: unknown[] = [];
  const page = globalThis as { self?: unknown; Worker: unknown };
  const before = { self: page.self, Worker: page.Worker };
  const worker = { terminate() {} } as unknown as Worker;
  try {
    page.self = { postMessage: (message: unknown) => said.push(structuredClone(message)) };
    await import('../src/ui/openingMapWorker.js');
    assert.equal(said[0], WORK_STARTED);
    const map = said[1] as MapData;
    const whole = Object.entries(generateMap(OPENING_MAP)).filter(([, value]) => typeof value !== 'function');
    assert.ok(isDeepStrictEqual(map, Object.fromEntries(whole)));

    page.Worker = function () {
      return worker;
    };
    const made = makeOpeningMapAhead();
    worker.onmessage?.({ data: WORK_STARTED } as MessageEvent);
    worker.onmessage?.({ data: { ...map, props: [] } } as MessageEvent);
    await made();
    // What the page asks for as it opens.
    const main = readFileSync(resolve(import.meta.dirname, '../src/app/mount.ts'), 'utf8');
    assert.match(main, /mapId: OPENING_MAP,\n[^}]*procedural: \{\n\s*enabled: false,\n\s*players: 2,/);
    const asked = matchMap(OPENING_MAP, undefined, { players: 2, theme: 'megacity', seed: 77 });
    assert.equal(asked.props.length, 0, 'a copy of what the worker sent');
  } finally {
    Object.assign(page, before);
  }
});
