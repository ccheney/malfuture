import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { SIM_DT } from '../src/game/config.js';
import { BIOME } from '../src/game/mapGen.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { Simulation } from '../src/game/simulation.js';
import { checkEveryRoute, forgetfulFinder } from './routeCheckHelpers.js';
import { computeCheckpointHash, must, pathfinderOf, worldMech } from './simBatchHelpers.js';

const at = (tile: number) => (tile + 0.5) * TILE_SIZE;

/** Open ground cut by a wall with one opening at x 20, z 10. */
function dividedField() {
  const size = MAP_SIZE * MAP_SIZE;
  const map = {
    walkGrid: new Uint8Array(size).fill(1),
    biomes: new Uint8Array(size).fill(BIOME.DIRT),
    heights: new Float32Array(size),
    worldToTile: (x: number, z: number) => ({ tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) }),
    tileToWorld: (tx: number, tz: number) => ({ x: at(tx), z: at(tz) }),
  };
  const pf = new Pathfinder(map);
  pf.allyMatrix = new Uint8Array(64);
  for (let z = 0; z < 40; z++) if (z !== 10) pf.propGrid[z * MAP_SIZE + 20] = 1;
  return { map, pf, gap: 10 * MAP_SIZE + 20 };
}

test('every kind of grid edit drops the remembered routes and steps', () => {
  const { map, pf, gap } = dividedField();
  const fresh = forgetfulFinder(pf);
  const queries = [
    { teamId: 0, teamAlliance: 1 },
    { teamId: 1, teamAlliance: 2 },
    { teamId: 0, teamAlliance: 1, movementClass: 'hover' },
    { teamId: 0, teamAlliance: 1, allowPartial: true },
    { teamId: 0, teamAlliance: 1, smooth: false },
  ];
  const routes = (finder: Pathfinder) => queries.map((o) => finder.findPathWorld(at(12), at(14), at(28), at(14), o));
  const gate = { id: 1, type: 'wallgate', team: 0, hp: 1, tx: 20, tz: 10, w: 1, h: 1 };
  const obstacles = pf.updateBuildingObstacles.bind(pf) as unknown as (buildings: unknown[], teams: unknown[]) => void;
  const teams = [{ allianceTeam: 1 }, { allianceTeam: 2 }];
  const terrain = (edit: () => void) => () => {
    edit();
    pf.invalidateReachabilityCache();
  };
  const span = (state: string) => ({
    bridges: [
      { id: 'b', x: at(20), z: at(10), dx: 1, dz: 0, length: 5, width: 3, wx: at(20), wz: at(10), state },
    ] as never,
  });
  const edits: Array<[string, () => void]> = [
    ['a building fills the gap', () => pf.setBuildingFootprint(20, 10, 1, 1)],
    ['the building is sold', () => pf.setBuildingFootprint(20, 10, 1, 1, false)],
    ['a gate is built', () => obstacles([gate], teams)],
    ['the gate owner makes an alliance', terrain(() => (pf.allyMatrix![(1 << 3) | 0] = 1))],
    ['the alliance ends', terrain(() => (pf.allyMatrix![(1 << 3) | 0] = 0))],
    ['the gate changes hands', () => obstacles([{ ...gate, team: 1 }], teams)],
    ['the gate is destroyed', () => obstacles([], teams)],
    ['a prop blocks the gap', () => pf.updatePropObstacles([{ blocksPath: true, blockedTiles: [gap] }])],
    ['the props are cleared', () => pf.clearPropTiles([gap])],
    ['a city block falls', () => pf.updatePropObstacles([])],
    ['ground closes', terrain(() => map.walkGrid.fill(0, 5 * MAP_SIZE + 15, 5 * MAP_SIZE + 26))],
    ['a channel floods', terrain(() => paint(BIOME.WATER))],
    ['the flood leaves a ford', terrain(() => paint(BIOME.FORD))],
    ['acid seeps in', terrain(() => paint(BIOME.SEEP))],
    ['the channel dries', terrain(() => paint(BIOME.DIRT))],
    ['the ground lifts', terrain(() => lift(4))],
    ['a ramp is cut', terrain(() => (map.biomes[14 * MAP_SIZE + 20] = BIOME.RAMP))],
    ['a crater levels it', terrain(() => lift(0))],
    ['a bridge falls', () => pf.invalidateReachabilityCache(span('destroyed'))],
    ['the bridge is repaired', () => pf.invalidateReachabilityCache(span('intact'))],
  ];
  function paint(code: number) {
    for (let z = 0; z < 60; z++) map.biomes[z * MAP_SIZE + 20] = code;
  }
  function lift(height: number) {
    for (let z = 0; z < 60; z++) map.heights[z * MAP_SIZE + 20] = height;
  }
  let last = routes(pf);
  let changed = 0;
  for (const [name, edit] of edits) {
    edit();
    const now = routes(pf);
    assert.deepEqual(now, routes(fresh), name);
    assert.deepEqual(routes(pf), now, `${name}, asked again`);
    if (JSON.stringify(now) !== JSON.stringify(last)) changed++;
    last = now;
  }
  assert.ok(changed >= 14, `only ${changed} edits changed a route`);
});

test('an army on one order reuses routes, failures and partial routes without sharing waypoints', () => {
  const { pf } = dividedField();
  const go = (options: object, gx = 28) => pf.findPathWorld(at(12), at(14), at(gx), at(14), options);
  const mine = { teamId: 0, teamAlliance: 1 };
  const route = go(mine);
  assert.ok(route.length > 1);
  const copy = structuredClone(route);
  pf.setBuildingFootprint(20, 0, 1, MAP_SIZE);
  assert.deepEqual(go(mine), []);
  const partial = go({ ...mine, allowPartial: true });
  assert.ok(partial.length > 0);
  // A second team's failure replaces the one exhausted search the finder keeps.
  assert.deepEqual(go({ teamId: 1, teamAlliance: 2 }), []);
  const stamp = pf._stamp;
  for (let i = 0; i < 100; i++) {
    assert.deepEqual(go(mine), []);
    const again = go({ ...mine, allowPartial: true });
    assert.deepEqual(again, partial);
    again.length = 0;
  }
  assert.equal(pf._stamp, stamp, 'repeats must not search again');
  pf.setBuildingFootprint(20, 0, 1, MAP_SIZE, false);
  assert.deepEqual(go(mine), copy);
});

test('remembered routes are bounded, and a seek drops them without counting as a grid edit', () => {
  const { pf, gap } = dividedField();
  const mine = { teamId: 0, teamAlliance: 1 };
  const go = (options: object = mine) => pf.findPathWorld(at(12), at(14), at(28), at(14), options);
  const searches = (run: () => void) => {
    const stamp = pf._stamp;
    run();
    return (pf._stamp - stamp) / 2;
  };
  assert.equal(searches(go), 1);
  assert.equal(searches(go), 0);
  for (let i = 0; i < 9000; i++)
    pf.findPathWorld(at(40 + (i % 100)), at(50 + Math.floor(i / 100)), at(41), at(50), mine);
  assert.equal(searches(go), 1, 'old routes make room');
  // More teams than any match holds must not mix up whose routes are whose.
  pf.gateOwnerGrid[gap] = 0;
  pf.invalidateReachabilityCache();
  const allowed = go();
  for (let team = 1; team < 80; team++) assert.notDeepEqual(go({ teamId: team, teamAlliance: 1 }), allowed);
  assert.deepEqual(go(), allowed);

  const version = pf._gridVersion;
  pf.propGrid[gap] = 1;
  pf.forgetSearches();
  assert.equal(pf._gridVersion, version);
  assert.deepEqual(go(), forgetfulFinder(pf).findPathWorld(at(12), at(14), at(28), at(14), mine));
  assert.notDeepEqual(go(), allowed);
});

function battle(mapId: string, players: number, options: object = {}) {
  return new Simulation({
    mapId,
    seed: 77,
    procedural: { players },
    slots: Array.from({ length: players }, (_, i) => ({
      faction: (['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'] as const)[i % 5],
      allianceTeam: i + 1,
      isHuman: false,
      difficulty: 'brutal' as const,
    })),
    ...options,
  });
}

/** An army shares its routes and seldom looks for new ones. A small group asks again every half second. */
function sendArmy(sim: Simulation, team: number) {
  const home = must(sim.buildings.find((b) => b.team === team) ?? sim.units.find((u) => u.team === team));
  const targets = [...sim.buildings, ...sim.units].filter((e) => e.team !== team);
  const types = ['tank', 'droid', 'rocket', 'railgun', 'scout'];
  const spawn = (length: number) =>
    Array.from(
      { length },
      (_, i) => must(sim.spawnUnit(team, types[i % types.length], home.x + (i % 6) * 2 - 5, home.z + 10 + (i >> 2))).id
    );
  sim.issueAttack(spawn(24), targets[0].id);
  sim.issueAttack(spawn(12), targets[1].id);
}

test(
  'routes stay fresh through battles, falling bridges, craters, loads, seeks and guest updates',
  { timeout: 120000 },
  () => {
    for (const [mapId, players] of [
      ['bridgehead', 2],
      ['fourway_overpass', 4],
    ] as const) {
      const sim = battle(mapId, players);
      const wm = worldMech(sim);
      const { stats, watch } = checkEveryRoute(sim);
      const step = (n: number) => {
        for (let i = 0; i < n; i++) sim.step(SIM_DT);
      };
      step(200);
      sendArmy(sim, 0);
      step(120);
      const frame = sim.captureKeyframe();
      for (const br of wm.bridges.slice(0, 2)) wm.destroyBridge(br.id);
      for (let i = 0; i < 6; i++) sim.createCrater(at(60 + i * 3), at(70), 4, 1.3);
      step(120);
      const hash = computeCheckpointHash(sim);

      // A seek rewinds the live match. Replaying the same orders must land on the same state.
      assert.ok(sim.restoreKeyframe(frame));
      watch();
      for (const br of wm.bridges.length ? worldMech(sim).bridges.slice(0, 2) : []) worldMech(sim).destroyBridge(br.id);
      for (let i = 0; i < 6; i++) sim.createCrater(at(60 + i * 3), at(70), 4, 1.3);
      step(120);
      assert.equal(computeCheckpointHash(sim), hash);

      // Load a save over the running match.
      const save = sim.serializeState();
      step(60);
      assert.ok(sim.restoreState(structuredClone(save)));
      step(120);

      // A guest predicts nothing but shares the finder with orders and route previews.
      const guest = battle(mapId, players, { isNetClient: true });
      const guestCheck = checkEveryRoute(guest);
      for (let i = 0; i < 5; i++) {
        assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(i)));
        const goal = must(sim.units.find((u) => u.team === 1));
        for (const u of guest.units.slice(0, 40)) guest._computePathForUnit(u, goal.x, goal.z);
        if (i === 2) for (const br of worldMech(sim).bridges) worldMech(sim).destroyBridge(br.id);
        step(10);
      }
      assert.ok(stats.repeats > 100, `${mapId}: ${JSON.stringify(stats)}`);
      assert.ok(stats.edits > 3);
      assert.ok(guestCheck.stats.searches > 50);
    }
  }
);

test('remembered routes leave no trace in saves or on the finder', () => {
  const sim = battle('rustbasin', 2, { enableAI: false });
  const pf = pathfinderOf(sim);
  const save = JSON.stringify(sim.serializeState());
  const keys = Object.keys(pf);
  const [a, b] = [must(sim.units.find((u) => u.team === 0)), must(sim.units.find((u) => u.team === 1))];
  assert.ok(pf.findPathWorld(a.x, a.z, b.x, b.z, { teamId: 0, teamAlliance: 1 }).length);
  assert.equal(JSON.stringify(sim.serializeState()), save);
  assert.deepEqual(Object.keys(pf), keys);
});

test('choosing a building site does not walk the whole base for every tile', () => {
  const yard = { id: 1, team: 1, type: 'yard', tx: 60, tz: 60, w: 4, h: 4, hp: 1, maxHp: 1, x: 124, z: 124 };
  for (const type of ['power', 'factory', 'turret', 'extractor']) {
    let reads = 0;
    const silos = Array.from({ length: 50 }, (_, i) => {
      const silo = { ...yard, id: i + 2, type: 'silo', tx: 40 + i, tz: 80, w: 1, h: 1 };
      return Object.defineProperty(silo, 'hp', { get: () => (reads++, 1) });
    });
    let sites = 0;
    const solver = new AIEconomicSolver({ canPlaceBuilding: () => (sites++, true) }, 1);
    solver._getFactionId = () => 'ironbloom';
    assert.ok(solver.findBuildSpot(type, [yard, ...silos]), type);
    assert.ok(sites > 5);
    assert.ok(reads < silos.length * 40, `${type}: ${reads} reads of ${silos.length} silos`);
  }
});

test('a distant wall keeps warmed route, mover and goal field while local edits repair them', () => {
  const { pf } = dividedField();
  const options = { teamAlliance: 1, teamId: 0, movementClass: 'ground' as const, moveCode: 0 };
  const go = () => pf.findPathWorld(at(12), at(14), at(28), at(14), options);
  const route = go();
  const mover = pf['moverFor'](options);
  const shared = pf['sharedRoutes'](options);
  const field = shared['field'](14 * MAP_SIZE + 28);
  field.distance(14 * MAP_SIZE + 12);
  const stamp = pf._stamp;
  const before = mover.moves.slice();
  pf.setBuildingFootprint(166, 169, 1, 1);
  assert.equal(mover.moves[169 * MAP_SIZE + 166] & 255, 0);
  for (let i = 0; i < before.length; i++)
    if (before[i] !== mover.moves[i]) {
      assert.ok(Math.abs((i % MAP_SIZE) - 166) <= 1);
      assert.ok(Math.abs(Math.floor(i / MAP_SIZE) - 169) <= 1);
    }
  assert.deepEqual(go(), route);
  assert.equal(pf._stamp, stamp);
  assert.equal(pf['sharedRoutes'](options), shared);
  assert.equal(shared['field'](14 * MAP_SIZE + 28), field);
  pf.setBuildingFootprint(166, 169, 1, 1, false);
  assert.deepEqual(mover.moves, before);
  assert.deepEqual(go(), route);
  assert.equal(pf._stamp, stamp);
  pf.setBuildingFootprint(20, 10, 1, 1);
  assert.notDeepEqual(go(), route);
  assert.notEqual(shared['field'](14 * MAP_SIZE + 28), field);
});

test('clearance-aware smoothing routes a heavy hull around an infantry aperture', () => {
  const { pf } = dividedField();
  const route = (clearance: 1 | 2 | 3) => pf.findPathWorld(at(12), at(10), at(28), at(10), { clearance });
  assert.equal(route(1).length, 1);
  assert.ok(route(3).some((point) => point.z >= at(40)));
  pf.clearPropTiles([9 * MAP_SIZE + 20]);
  assert.equal(route(3).length, 1);
});
