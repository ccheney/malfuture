import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { test } from 'vite-plus/test';
import { resolveSkirmishSeed } from '../src/game/map/constants.js';
import { generateMapData, keepMap, keptMap, mapKey, matchMap, type MapRequest } from '../src/game/matchMap.js';
import { buildNewSeedRematchOptions } from '../src/ui/dialogs.js';
import { NewSeedRematch } from '../src/ui/newSeedRematch.js';

const FOUR = [
  { slotIndex: 0, isHuman: true, faction: 'chitin' },
  { slotIndex: 1, faction: 'rustborn' },
  { slotIndex: 2, faction: 'aurelia' },
  { slotIndex: 3, faction: 'glassbone' },
];
const SETUP = { mapId: 'rustbasin', seed: 1337, playerFaction: 'chitin', slots: FOUR.slice(0, 2) };

function workers() {
  const all: (Worker & { asked: MapRequest[]; stopped: number; reply: () => void })[] = [];
  const start = () => {
    const worker = {
      asked: [] as MapRequest[],
      stopped: 0,
      postMessage: (request: MapRequest) => void worker.asked.push(structuredClone(request)),
      terminate: () => void worker.stopped++,
      onmessage: null as ((event: unknown) => void) | null,
      reply: () => {
        const request = worker.asked.at(-1)!;
        worker.onmessage?.({ data: structuredClone({ key: mapKey(...request), data: generateMapData(...request) }) });
      },
    };
    all.push(worker as never);
    return worker as never;
  };
  return { all, start };
}

/** The map the match asks for, the way `startSkirmish` works it out. */
const matchRequest = (opts: ReturnType<typeof buildNewSeedRematchOptions>): MapRequest => {
  const procedural = { ...opts.procedural };
  return [opts.mapId, resolveSkirmishSeed(opts.mapId, opts, procedural), procedural];
};
/** A map that was copied gets its functions after everything else. */
const copied = (map: object) => typeof Object.values(map).at(-1) === 'function';

test('new seed: the match plays the map made while the end screen was up', () => {
  const { all, start } = workers();
  const rematch = new NewSeedRematch(start);
  for (const setup of [
    SETUP,
    {
      ...SETUP,
      slots: FOUR,
      procedural: { players: 4, theme: 'acid_marsh', resources: 'rich', waterLevel: 'islands' },
    },
    { ...SETUP, gameMode: 'siege_protocol', siegePlayers: 3 },
  ]) {
    rematch.prepare(setup);
    const worker = all.at(-1)!;
    assert.equal(worker.asked.length, 1);
    worker.reply();
    assert.equal(worker.stopped, 1, 'the worker goes as soon as it is done');
    const request = matchRequest(rematch.take(setup));
    assert.equal(mapKey(...worker.asked[0]), mapKey(...request));
    const map = matchMap(...request);
    assert.ok(copied(map), 'nothing was generated on the way into the match');
    const plain = Object.fromEntries(Object.entries(map).filter(([, value]) => typeof value !== 'function'));
    assert.ok(isDeepStrictEqual(plain, generateMapData(...request)), 'the same map as ever');
    assert.equal(map.seed, request[1], 'the seed that saves and replays record');
  }
});

test('new seed: too early, or without workers, the match makes the map itself', () => {
  const { all, start } = workers();
  const early = new NewSeedRematch(start);
  early.prepare(SETUP);
  const opts = early.take(SETUP);
  assert.equal(opts.seed, all[0].asked[0][1], 'still the seed that was picked');
  assert.equal(all[0].stopped, 1, 'the worker does not go on beside the match');
  assert.equal(copied(matchMap(...matchRequest(opts))), false);

  const blocked = new NewSeedRematch(() => {
    throw new Error('blocked');
  });
  blocked.prepare(SETUP);
  assert.equal(copied(matchMap(...matchRequest(blocked.take(SETUP)))), false);

  // A setup that changed in the meantime gets its own map, not the one made for the old setup.
  early.prepare(SETUP);
  all[1].reply();
  const more = early.take({ ...SETUP, slots: FOUR });
  assert.equal(more.procedural.players, 4);
  assert.equal(keptMap(mapKey(...all[1].asked[0])), undefined);
  assert.equal(copied(matchMap(...matchRequest(more))), false);
});

test('new seed: every end screen rolls once, from the same range as before', () => {
  const { all, start } = workers();
  const rematch = new NewSeedRematch(start);
  const { random } = Math;
  let rolls = 0;
  try {
    for (const roll of [0, 0.42, 0.999999]) {
      Math.random = () => (rolls++, roll);
      const expected = buildNewSeedRematchOptions(SETUP, () => roll);
      rolls = 0;
      rematch.prepare(SETUP);
      assert.deepEqual(rematch.take(SETUP), expected);
      assert.equal(rolls, 1);
      // Asked again without an end screen in between, it rolls again.
      rematch.take(SETUP);
      assert.equal(rolls, 2);
    }
  } finally {
    Math.random = random;
  }
  rematch.prepare(SETUP);
  rematch.prepare(SETUP);
  assert.notEqual(all.at(-1)!.asked[0][1], all.at(-2)!.asked[0][1]);
  assert.equal(all.at(-2)!.stopped, 1);
});

test('new seed: a map nobody plays is not kept, and pushes out none that is', () => {
  const { all, start } = workers();
  const rematch = new NewSeedRematch(start);
  const ids = ['one', 'two', 'three', 'four'];
  for (const id of ids) keepMap(id, {} as never);
  rematch.prepare(SETUP);
  all[0].reply();
  rematch.drop();
  const [request] = all[0].asked;
  assert.equal(keptMap(mapKey(...request)), undefined);
  assert.ok(ids.every((id) => keptMap(id)));
  assert.notEqual(rematch.take(SETUP).seed, request[1]);
  assert.ok(ids.every((id) => keptMap(id)));

  const main = readFileSync(resolve(import.meta.dirname, '../src/main.ts'), 'utf8');
  assert.match(main, /resetPerMatchRuntimeState = \(\) => \{\n\s*newSeedRematch\.drop\(\);/);
  assert.match(main, /if \(choice !== 'new-seed'\) newSeedRematch\.drop\(\);/);
  assert.match(main, /hidden === false && !currentFront\(\)\) \{\n\s*newSeedRematch\.prepare\(/);
});
