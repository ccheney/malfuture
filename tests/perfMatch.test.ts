import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { must } from './simBatchHelpers.js';

test('crystal patches retain historical rows and remove depleted roots without changing the terrain channels', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const base = sim.packNetSnapshot();
  const tiles = must(base.crystals).tiles;
  const before = JSON.stringify(tiles);
  const [idx, amount] = must(tiles.find((row) => row[1] > 1));
  cs.harvestTile(idx % MAP_SIZE, Math.floor(idx / MAP_SIZE), 1);
  cs.rebuildRenderData();
  const delta = sim.packNetSnapshot(0, base);
  const rebuilt = reconstructFullNetSnapshot(base, delta);
  assert.deepEqual(rebuilt.crystals, sim.packNetSnapshot().crystals);
  assert.equal(JSON.stringify(tiles), before);
  assert.equal(cs.amount[idx], amount - 1);

  const tex = cs.rootTexData as Uint8Array;
  const terrain = tex.slice(idx * 4 + 2, idx * 4 + 4);
  cs.amount[idx] = 0;
  cs.roots[idx] = 0;
  cs.rebuildRenderData();
  const removed = reconstructFullNetSnapshot(rebuilt, sim.packNetSnapshot(0, rebuilt));
  assert.deepEqual(removed.crystals, sim.packNetSnapshot().crystals);
  assert.deepEqual(tex.slice(idx * 4, idx * 4 + 4), Uint8Array.of(0, 0, ...terrain));
  assert.equal(JSON.stringify(tiles), before);
});

test('entity deltas handle a stable prefix, reordered survivors, removals and spawns', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const base = sim.packNetSnapshot();
  const [removed] = sim.units.splice(1, 1);
  const last = must(sim.units.pop());
  last.hp--;
  sim.units.splice(1, 0, last);
  const added = must(sim.spawnUnit(0, 'droid', 51, 65));
  const rebuilt = reconstructFullNetSnapshot(base, sim.packNetSnapshot(0, base));
  const expected = new Map(sim.packNetSnapshot().units?.map((row) => [row[0], row]));
  assert.equal(expected.has(removed.id), false);
  assert.equal(expected.has(added.id), true);
  assert.deepEqual(
    must(rebuilt.units).map((row) => row[0]),
    [
      ...must(base.units)
        .map((row) => row[0])
        .filter((id) => id !== removed.id),
      added.id,
    ]
  );
  for (const row of must(rebuilt.units)) assert.deepEqual(row, expected.get(row[0]));
});
