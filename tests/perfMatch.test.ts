import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { Pathfinder } from '../src/game/pathfinding.js';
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

test('exhausted searches preserve partial path choice and invalidate when an obstacle opens', () => {
  const grid = new Uint8Array(MAP_SIZE * MAP_SIZE);
  for (let z = 1; z < 32; z++) grid.fill(1, z * MAP_SIZE + 1, z * MAP_SIZE + 40);
  const makeFinder = () => {
    const pf = new Pathfinder({
      walkGrid: grid,
      worldToTile: (tx, tz) => ({ tx, tz }),
      tileToWorld: (x, z) => ({ x, z }),
    });
    pf.setBuildingFootprint(20, 1, 1, 31);
    pf.setBuildingFootprint(13, 5, 1, 15);
    return pf;
  };
  const pf = makeFinder();
  const opts = { teamId: 0, teamAlliance: 2 };
  assert.deepEqual(pf.findPath(3, 6, 27, 12, opts), []);
  const stamp = pf._stamp;
  assert.deepEqual(pf.findPath(9, 4, 30, 16, opts), []);
  assert.equal(pf._stamp, stamp);
  for (const [sx, sz, gx, gz] of [
    [3, 6, 27, 12],
    [5, 8, 29, 13],
    [12, 12, 33, 16],
    [4, 12, 27, 12],
  ]) {
    for (const smooth of [false, true]) {
      const partial = { ...opts, allowPartial: true, smooth };
      assert.deepEqual(pf.findPath(sx, sz, gx, gz, partial), makeFinder().findPath(sx, sz, gx, gz, partial));
    }
  }
  pf.setBuildingFootprint(20, 10, 1, 1, false);
  pf.gateTeamGrid[10 * MAP_SIZE + 20] = 1;
  assert.deepEqual(pf.findPath(3, 6, 27, 12, opts), []);
  assert.ok(pf.findPath(3, 6, 27, 12, { ...opts, teamAlliance: 1 }).length);
  pf.gateTeamGrid[10 * MAP_SIZE + 20] = -1;
  pf.invalidateReachabilityCache();
  assert.ok(pf.findPath(3, 6, 27, 12, opts).length);
});
