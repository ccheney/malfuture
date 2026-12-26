import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE } from '../src/engine/math.js';
import { Simulation } from '../src/game/simulation.js';
import { MAX_PATH_NODES, MAX_PATH_REQUESTS, MAX_REVERSE_FIELDS } from '../src/game/sim/pathRequests.js';
import { computeCheckpointHash, must, pathfinderOf } from './simBatchHelpers.js';

const duel = { mapId: 'rustbasin', seed: 1337, enableAI: false };
function order(sim: Simulation) {
  const [yard, enemy] = [0, 1].map((team) => must(sim.buildings.find((b) => b.team === team && b.type === 'yard')));
  const ids = Array.from(
    { length: 150 },
    (_, i) =>
      must(sim.spawnUnit(0, i % 2 ? 'droid' : 'tank', yard.x + (i % 15) - 7, yard.z + 7 + Math.floor(i / 15))).id
  );
  sim.issueMove(ids, enemy.x, enemy.z);
  return ids;
}

test('a 150-unit move survives JSON mid-queue, cancellation and wall edits within deterministic budgets', () => {
  const a = new Simulation(duel),
    b = new Simulation(duel);
  const ids = order(a);
  assert.ok(a.pathRequests.pending.size >= ids.length - MAX_PATH_REQUESTS);
  const cancelled = ids[ids.length - 1];
  a.issueStop(cancelled);
  assert.ok(!a.pathRequests.pending.has(cancelled));
  assert.ok(b.restoreState(JSON.parse(JSON.stringify(a.serializeState()))));
  for (let i = 0; i < 12; i++) {
    assert.deepEqual(a.pathRequests.pending, b.pathRequests.pending, 'queue at tick ' + a.tick);
    assert.equal(computeCheckpointHash(a), computeCheckpointHash(b), 'world at tick ' + a.tick);
    for (const world of [a, b]) {
      const { count, nodes, fields } = world.pathRequests;
      assert.ok(count <= MAX_PATH_REQUESTS);
      assert.ok(nodes <= MAX_PATH_NODES);
      assert.ok(fields.length <= MAX_REVERSE_FIELDS);
      pathfinderOf(world).setBuildingFootprint(184, 180, 1, 1, i % 2);
      world.step();
    }
  }
  assert.equal(a.pathRequests.pending.size, 0);
  assert.ok(must(a.unitById.get(cancelled)).path.length === 0);
  assert.ok(ids.slice(0, -1).every((id) => must(a.unitById.get(id)).path.length > 0));
});

test('a disconnected order searches once and reports a blocked partial path', () => {
  const sim = new Simulation(duel);
  const pf = pathfinderOf(sim);
  pf.setBuildingFootprint(96, 0, 1, MAP_SIZE);
  const u = must(sim.spawnUnit(0, 'droid', 60, 320));
  let searches = 0;
  const find = pf.findPath.bind(pf);
  pf.findPath = (...args) => {
    searches++;
    return find(...args);
  };
  const route = sim._computePathForUnit(u, 304, 68);
  assert.equal(searches, 1);
  assert.equal(u.pathBlocked, true);
  assert.ok(route.length > 0 && route.every((p) => p.x < 192));
});

test('a stationary ally yields before the projected collision, leaving a receding ally alone', () => {
  const sim = new Simulation(duel);
  const idle = must(sim.spawnUnit(0, 'droid', 190, 190));
  const moving = must(sim.spawnUnit(0, 'droid', 190, 192.5));
  Object.assign(idle, { x: 190, z: 190, vx: 0, vz: 0, state: 'IDLE' });
  Object.assign(moving, { x: 190, z: 192.5, vx: 0 });
  moving.state = 'MOVING';
  moving.vz = -5;
  sim._rebuildUnitSpatialGrid();
  sim._computeSeparationFast(idle, false);
  assert.ok(Math.abs(sim._sepX) > 0.1);
  moving.vz = 5;
  sim._computeSeparationFast(idle, false);
  assert.equal(sim._sepX, 0);
});
