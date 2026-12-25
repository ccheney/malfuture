import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { matchMap } from '../src/game/matchMap.js';
import { computeSimCheckpointHash, type ReplaySimLike } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

type GameMap = ReturnType<typeof generateMap>;

const contents = (map: GameMap) => Object.fromEntries(Object.entries(map).filter(([, v]) => typeof v !== 'function'));
/** The two hold the same, functions aside. A plain answer, because a diff of two maps takes minutes to print. */
const same = (a: GameMap, b: GameMap) => isDeepStrictEqual(contents(a), contents(b));
const functions = (map: GameMap) =>
  Object.entries(map)
    .filter(([, v]) => typeof v === 'function')
    .map(([k]) => k)
    .sort();

/** Dig into every part of a map that a match changes. */
function spoil(map: GameMap): void {
  map.sculptCrater(120, 120, 6, 2);
  map.biomes.fill(3);
  map.initialCrystals.length = 0;
  map.spawns[0].tx += 9;
  if (map.props[0]) map.props[0].type = 'gone';
}

test('a map asked for twice is copied from the untouched original', () => {
  const requests: Parameters<typeof matchMap>[] = [
    ['rustbasin'],
    ['pentad_ringline', 77],
    ['resonator_spire', undefined, { players: 3 }],
    ['monolith_citadel', 5, { players: 3, siegeSplit: '1v2' }],
    ['procedural', 41, { players: 4, seed: 9 }],
  ];
  for (const request of requests) {
    const expected = generateMap(...request);
    const first = matchMap(...request);
    assert.ok(same(first, expected), `${request[0]} first`);
    spoil(first);
    const second = matchMap(...request);
    assert.notEqual(second, first);
    assert.ok(same(second, expected), `${request[0]} copied`);
    assert.deepEqual(functions(second), functions(expected));
    spoil(second);
    assert.ok(same(matchMap(...request), expected), 'the copy that is kept stays untouched');
  }
});

test('a copied map answers from its own ground', () => {
  matchMap('rustbasin', 3);
  const [one, two] = [matchMap('rustbasin', 3), matchMap('rustbasin', 3)];
  const before = two.getHeightAtWorld(120, 120);
  one.sculptCrater(120, 120, 6, 2);
  assert.ok(one.getHeightAtWorld(120, 120) < before - 0.1);
  assert.equal(two.getHeightAtWorld(120, 120), before);
  one.biomes.fill(3);
  assert.equal(one.getBiomeAtWorld(120, 120), 3);
  assert.equal(two.getBiomeAtWorld(120, 120), generateMap('rustbasin', 3).getBiomeAtWorld(120, 120));
});

test('only the same request is copied', () => {
  // In a copy the functions come after everything else, which tells the two apart.
  const copied = (map: GameMap) => typeof Object.values(map).at(-1) === 'function';
  const ask = (...request: Parameters<typeof matchMap>) => copied(matchMap(...request));
  assert.equal(copied(generateMap('rustbasin')), false);

  // The opening screen leaves the seed out. Deploying the same map spells out the one it resolves to.
  assert.equal(ask('rustbasin', undefined, null), false);
  assert.equal(ask('rustbasin', resolveMapSeed('rustbasin'), undefined), true);
  assert.equal(ask('rustbasin', 5), false);
  assert.equal(ask('resonator_spire', 5), false);
  assert.equal(ask('resonator_spire', 5, { players: 3 }), false);
  assert.equal(ask('resonator_spire', 5, { players: 2 }), false);
  assert.equal(ask('resonator_spire', 5, { players: 2 }), true);
  assert.equal(ask('procedural', 1, { players: 2 }), false);
  assert.equal(ask('procedural', 2, { players: 2 }), false);
  // The first seed wins over the one among the options.
  assert.equal(ask('procedural', 2, { players: 2, seed: 1 }), true);
  assert.equal(ask('procedural', undefined, { players: 2, seed: 1 }), true);
  assert.equal(ask('procedural', undefined, { players: 2, seed: 3 }), false);
});

test('a match plays out the same on a copied map', () => {
  const play = (map: GameMap) => {
    const sim = new Simulation(map, { mapId: 'rustbasin', seed: 11, enableAI: true, weatherEnabled: true });
    const hashes: unknown[] = [];
    for (let tick = 1; tick <= 450; tick++) {
      sim.step();
      if (tick % 150 === 0) hashes.push(computeSimCheckpointHash(sim as unknown as ReplaySimLike));
    }
    const save = createHash('sha256').update(JSON.stringify(sim.serializeState())).digest('hex');
    return { hashes, save };
  };
  const expected = play(generateMap('rustbasin', 11));
  assert.deepEqual(play(matchMap('rustbasin', 11)), expected);
  assert.deepEqual(play(matchMap('rustbasin', 11)), expected);
});
