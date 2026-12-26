import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import { BIOME, generateMap } from '../src/game/mapGen.js';
import { bridgeDecksOverlap, resolveBridgeGeometry } from '../src/game/map/bridgeGeometry.js';
import { Pathfinder, type WorldCoord } from '../src/game/pathfinding.js';
import { Simulation } from '../src/game/simulation.js';
import { displaceGroundUnit } from '../src/game/sim/groundMotion.js';
import { must, pathfinderOf, strat, worldMech } from './simBatchHelpers.js';

function terrain() {
  const count = MAP_SIZE * MAP_SIZE;
  return {
    walkGrid: new Uint8Array(count).fill(1),
    heights: new Float32Array(count),
    biomes: new Uint8Array(count).fill(BIOME.DIRT),
    tileToWorld: (tx: number, tz: number) => ({ x: (tx + 0.5) * TILE_SIZE, z: (tz + 0.5) * TILE_SIZE }),
    worldToTile: (x: number, z: number) => ({ tx: Math.floor(x / TILE_SIZE), tz: Math.floor(z / TILE_SIZE) }),
  };
}

function checkSegments(pf: Pathfinder, start: WorldCoord, path: WorldCoord[]) {
  let prev = start;
  for (const wp of path) {
    assert.ok(pf.canMoveWorldFast(prev.x, prev.z, wp.x, wp.z, -1, 0));
    const steps = Math.ceil(Math.hypot(wp.x - prev.x, wp.z - prev.z) * 10);
    for (let i = 1; i <= steps; i++) {
      const x = prev.x + ((wp.x - prev.x) * i) / steps;
      const z = prev.z + ((wp.z - prev.z) * i) / steps;
      assert.ok(pf.isWorldWalkable(x, z), 'the whole route must stay navigable');
    }
    prev = wp;
  }
}

test('ground sweeps respect wet tiles, closed corners and steep steps even when the endpoints are legal', () => {
  const map = terrain();
  const pf = new Pathfinder(map);
  const center = 6 * MAP_SIZE + 6;
  for (const hazard of [BIOME.WATER, BIOME.SEEP]) {
    // A paved-looking walk bit cannot override an actual water or acid tile.
    map.biomes[center] = hazard;
    assert.equal(pf.canMoveWorldFast(11, 13, 15, 13, -1, 0), false);
    assert.equal(pf.canMoveWorldFast(11, 13, 15, 13, -1, 1), true);
    assert.equal(pf.canMoveWorldFast(11, 13, 15, 13, -1, 2), true);
    assert.equal(pf.canMoveWorldFast(11.9, 12.1, 12.1, 11.9, -1, 0), false);
    // The centre-to-centre segment clears the corner. The actual order clips it.
    const start = { x: 5.9, z: 7.9 };
    const end = { x: 16.1, z: 13.9 };
    assert.equal(pf.canMoveWorldFast(start.x, start.z, end.x, end.z, -1, 0), false);
    for (const [a, b] of [
      [start, end],
      [end, start],
    ]) {
      const route = pf.findPathWorld(a.x, a.z, b.x, b.z);
      assert.ok(route.length > 1);
      assert.deepEqual(route.at(-1), b);
      checkSegments(pf, a, route);
    }
  }
  map.biomes[center] = BIOME.FORD;
  assert.ok(pf.canMoveWorldFast(11, 13, 15, 13, -1, 0));
  map.heights[center] = 2;
  assert.equal(pf.canMoveWorldFast(11.9, 13, 12.1, 13, -1, 0), false);
  map.biomes[center] = BIOME.RAMP;
  assert.ok(pf.canMoveWorldFast(11.9, 13, 12.1, 13, -1, 0));
  map.biomes[center] = BIOME.CLIFF;
  assert.equal(pf.canMoveWorldFast(11, 13, 15, 13, -1, 1), false);
  assert.ok(pf.canMoveWorldFast(11, 13, 15, 13, -1, 2));
});

test('the full decorative paving cannot become a side entrance, a parallel bridge or a shortcut around the rail tip', () => {
  const map = terrain();
  const bridge = { x: 121, z: 121, axis: 'x', length: 12, state: 'intact', tiles: [] as { tx: number; tz: number }[] };
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 56; tx <= 64; tx++) {
      const i = tz * MAP_SIZE + tx;
      if (tz >= 58 && tz <= 62) {
        bridge.tiles.push({ tx, tz });
        map.biomes[i] = BIOME.ASPHALT;
      } else if (tz !== 56 || tx < 58 || tx > 62) {
        map.biomes[i] = BIOME.SEEP;
        map.walkGrid[i] = 0;
      }
    }
  }
  // A continuous dry bank with a trail leading up to the side of the span.
  for (let tx = 55; tx <= 60; tx++) {
    map.biomes[56 * MAP_SIZE + tx] = BIOME.DIRT;
    map.walkGrid[56 * MAP_SIZE + tx] = 1;
  }
  const pf = new Pathfinder({ ...map, bridges: [bridge] });
  assert.equal(pf.isTileWalkable(60, 58), false);
  assert.deepEqual(pf.findNearestWalkable(60, 59), { tx: 60, tz: 60 });
  assert.deepEqual(
    pf.findPathWorld(107, 121, 121, 119).at(-1),
    { x: 121, z: 121 },
    'orders on a rail snap to the lane'
  );
  assert.equal(pf.hasLineOfSight(60, 56, 60, 60), false);
  assert.equal(pf.canMoveWorldFast(121, 113, 121, 121, -1, 0), false);
  assert.equal(pf.canMoveWorldFast(121, 113, 121, 121, -1, 1), true);
  assert.equal(pf.canMoveWorldFast(107, 125, 113, 121, -1, 0), false);
  const route = pf.findPathWorld(121, 113, 121, 121);
  assert.ok(
    route.some((p) => p.x < 109),
    'take the dry approach and turn onto the deck at its end'
  );
  checkSegments(pf, { x: 121, z: 113 }, route);
  assert.ok(pf.canMoveWorldFast(107, 121, 135, 121, -1, 0));
  const center = 60 * MAP_SIZE + 60;
  map.heights[center] = -2;
  assert.ok(pf.canMoveWorldFast(107, 121, 135, 121, -1, 0), 'an underwater crater does not break the deck');
  bridge.state = 'destroyed';
  pf.invalidateReachabilityCache({ bridges: [bridge] });
  assert.deepEqual(pf.findPathWorld(107, 121, 135, 121), []);
  assert.ok(pf.canMoveWorldFast(107, 121, 135, 121, -1, 1));
  const choke = { state: 'collapsed', tiles: [{ idx: center }] };
  pf.invalidateReachabilityCache({ bridges: [bridge], collapsibleChokes: [choke] });
  assert.equal(pf.isTileWalkable(60, 60, 'hover'), false, 'collapsed debris still obstructs the gap');
  bridge.state = 'holo';
  pf.invalidateReachabilityCache({ bridges: [bridge], collapsibleChokes: [choke] });
  assert.equal(pf.isTileWalkable(60, 60), false, 'a repair cannot clear a collapsed tunnel');
  pf.invalidateReachabilityCache({ bridges: [bridge] });
  assert.deepEqual(pf.findPathWorld(107, 121, 135, 121), [{ x: 135, z: 121 }]);
});

test('an unreachable order, stale waypoint, crowd shove or forced pull cannot put an ordinary tank through a water barrier', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'aurelia', enableAI: false });
  const pf = pathfinderOf(sim);
  sim.units.length = 0;
  sim.unitById.clear();
  const flat = terrain();
  sim.map.biomes.set(flat.biomes);
  sim.map.heights.fill(0);
  sim.map.walkGrid.fill(1);
  pf.propGrid.fill(0);
  pf.buildingGrid.fill(0);
  for (let z = 0; z < MAP_SIZE; z++) sim.map.biomes[z * MAP_SIZE + 51] = BIOME.WATER;
  pf.invalidateReachabilityCache({ bridges: [] });
  const tank = must(sim.spawnUnit(0, 'tank', 101.9, 101));
  sim.issueMove(tank.id, 109, 101);
  assert.ok(tank.pathBlocked);
  assert.ok(tank.path.every((wp) => wp.x < 102));
  tank.path = [{ x: 109, z: 101 }];
  tank.speed = 80;
  sim._followPath(tank, 0.05);
  assert.ok(tank.x < 102, 'a stale route cannot skip the water in one long step');
  assert.equal(displaceGroundUnit(sim, tank, 105, 101), false);
  const rig = must(sim.spawnUnit(1, 'towrig', 105, 101));
  tank.empTimer = 1;
  assert.ok(strat(sim).towTarget(rig, { id: tank.id, kind: 'unit' }));
  strat(sim)._updateTows(0.05);
  assert.equal(rig.towingTargetId, null);
  assert.ok(tank.x < 102, 'a tether cannot drag the vehicle through a barrier');
  tank.empTimer = 0;
  rig.hp = 0;
  sim.issueStop(tank.id);
  for (let i = 0; i < 30; i++) must(sim.spawnUnit(0, 'tank', 101.8, 101)).anchored = true;
  sim._updateUnits(0.05);
  assert.ok(tank.x < 102, 'separation cannot push through to clear terrain on the far side');
  for (const [team, type] of [
    [0, 'skimmer'],
    [0, 'railgun'],
    [1, 'tank'],
    [0, 'gunship'],
  ] as const) {
    const unit = must(sim.spawnUnit(team, type, 101, 107));
    sim.issueMove(unit.id, 105, 107);
    assert.deepEqual(unit.path, [{ x: 105, z: 107 }], type);
    unit.speed = 40;
    sim._followPath(unit, 0.05);
    assert.equal(pf.getBiomeAtWorld(unit.x, unit.z), BIOME.WATER, type);
  }
  for (let tz = 70; tz < 96; tz++) sim.map.biomes.fill(BIOME.SEEP, tz * MAP_SIZE + 70, tz * MAP_SIZE + 96);
  const dropped = must(sim.spawnUnit(0, 'tank', 165, 165));
  assert.ok(pf.isWorldWalkable(dropped.x, dropped.z));
});

test('twenty ground vehicles cross the diagonal Rustbasin bridge under formation and separation pressure', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', enableAI: false });
  const pf = pathfinderOf(sim);
  const span = resolveBridgeGeometry(must(worldMech(sim).bridges[0]));
  const half = span.lenWorld / 2;
  const point = (along: number, side = 0) => ({
    x: span.wx + span.dx * along + span.px * side,
    z: span.wz + span.dz * along + span.pz * side,
  });
  const group = Array.from({ length: 20 }, (_, i) => {
    const p = point(-half - 4 - (i % 5) * 2.2, (Math.floor(i / 5) - 1.5) * 2.1);
    return must(sim.spawnUnit(0, ['tank', 'siege', 'swarmer'][i % 3], p.x, p.z));
  });
  const target = point(half + 11);
  sim.issueMove(
    group.map((u) => u.id),
    target.x,
    target.z
  );
  const crossed = new Set<number>();
  for (let tick = 0; tick < 900 && group.some((u) => u.path.length); tick++) {
    sim.tick++;
    sim._updateUnits(0.05);
    for (const u of group) {
      const along = (u.x - span.wx) * span.dx + (u.z - span.wz) * span.dz;
      const side = Math.abs((u.x - span.wx) * span.px + (u.z - span.wz) * span.pz);
      if (Math.abs(along) < half && side < 3.5) {
        assert.ok(side < 1.5, 'keep the hull inside the parapet');
        if (Math.abs(along) < 1) crossed.add(u.id);
      } else {
        const biome = pf.getBiomeAtWorld(u.x, u.z);
        assert.ok(biome !== BIOME.SEEP && biome !== BIOME.WATER);
      }
    }
  }
  assert.equal(crossed.size, group.length);
  for (const u of group) {
    assert.ok((u.x - span.wx) * span.dx + (u.z - span.wz) * span.dz > half);
  }
});

test('bridge closure and repair rebuild the same ground and hover routes after save, keyframe and guest sync', () => {
  const opts = { mapId: 'bridgehead', enableAI: false };
  const sim = new Simulation(opts);
  const wm = worldMech(sim);
  const br = must(wm.bridges[0]);
  const frame = sim.captureKeyframe();
  const tank = must(sim.spawnUnit(0, 'tank', br.x, br.z));
  const hover = must(sim.spawnUnit(0, 'railgun', br.x, br.z));
  const check = (subject: Simulation, open: boolean) => {
    const pf = pathfinderOf(subject);
    assert.equal(pf.isWorldWalkable(br.x, br.z), open);
    assert.equal(pf.isWorldWalkable(br.x, br.z, 'hover'), true);
  };
  check(sim, true);
  assert.ok(wm.destroyBridge(br.id));
  assert.ok(tank.hp <= 0);
  assert.ok(hover.hp > 0);
  const guest = new Simulation({ ...opts, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(0)));
  const saved = new Simulation(opts);
  assert.ok(saved.restoreState(sim.serializeState()));
  for (const subject of [sim, guest, saved]) check(subject, false);
  const engineer = must(sim.spawnUnit(0, 'engineer', br.kioskX, br.kioskZ));
  assert.ok(wm.hackBridge(engineer, br.id));
  assert.ok(guest.applyNetSnapshot(sim.packNetSnapshot(0)));
  check(sim, true);
  check(guest, true);
  wm._updateBridges(45.1);
  check(sim, false);
  assert.ok(sim.restoreKeyframe(frame));
  check(sim, true);
});

test('procedural road branches do not place a second span across a bridge ramp', () => {
  const map = generateMap('procedural', 2005, {
    players: 3,
    theme: 'megacity',
    resources: 'abundant',
    urbanDensity: 'dense',
    waterLevel: 'islands',
  });
  const bridges = [...(map.bridges ?? []), ...(map.viaducts ?? [])];
  assert.ok(bridges.length > 1);
  for (const [i, span] of bridges.entries()) {
    for (const other of bridges.slice(i + 1)) assert.equal(bridgeDecksOverlap(span, other), false);
  }
});

test('an island bridge keeps its repair kiosk on the inhabited bank after collapse', () => {
  const map = generateMap('procedural', 1003, {
    players: 2,
    theme: 'acid_marsh',
    resources: 'rich',
    urbanDensity: 'standard',
    waterLevel: 'islands',
  });
  const sim = new Simulation(map, { mapId: 'procedural', seed: 1003, enableAI: false });
  const wm = worldMech(sim);
  const bridge = must(wm.bridges.find((b) => b.id === 'bridge_7'));
  assert.ok(wm.destroyBridge(bridge.id));
  const pf = pathfinderOf(sim);
  const { kioskX: x, kioskZ: z } = bridge;
  for (const [team, spawn] of map.spawns.entries()) {
    const origin = map.tileToWorld(spawn.tx, spawn.tz);
    const route = pf.findPathWorld(origin.x, origin.z, x, z, { teamId: team, teamAlliance: sim._getAlliance(team) });
    assert.deepEqual(route.at(-1), { x, z }, 'a sapper from each base can reach the real kiosk');
  }
  const home = map.tileToWorld(map.spawns[0].tx, map.spawns[0].tz);
  const sapper = must(sim.spawnUnit(0, 'engineer', home.x, home.z));
  assert.ok(sim.executeNetCommand(0, 'hackBridge', { unitIds: [sapper.id], bridgeId: bridge.id }));
  for (let i = 0; i < 1800 && bridge.state === 'destroyed' && sapper.path.length; i++) {
    sim.tick++;
    sim._followPath(sapper, 0.05);
    wm._updateBridges(0.05);
  }
  assert.equal(bridge.state, 'holo');
  assert.ok(Math.hypot(sapper.x - x, sapper.z - z) <= 2.8);
});

test('a Chitin tank that morphs in place gains rail-tank movement on the host, an existing guest and reload', () => {
  const opts = { mapId: 'rustbasin', playerFaction: 'chitin', enableAI: false };
  const host = new Simulation(opts);
  const guest = new Simulation({ ...opts, isNetClient: true });
  const tank = must(host.spawnUnit(0, 'tank', 105, 105));
  host.teams[0].credits = 10000;
  host.teams[0].alloy = 10000;
  assert.ok(guest.applyNetSnapshot(host.packNetSnapshot(0)));
  const originalGuest = must(guest.unitById.get(tank.id));
  assert.equal(originalGuest.movementClass, 'ground');
  assert.ok(host.executeNetCommand(0, 'morphUnit', { unitIds: [tank.id], morphType: 'railgun' }));
  for (let i = 0; i < 92; i++) host.step(0.05);
  assert.equal(tank.type, 'railgun');
  assert.ok(tank.maglev);
  assert.equal(tank.movementClass, 'hover');
  assert.ok(guest.applyNetSnapshot(host.packNetSnapshot(0)));
  assert.equal(guest.unitById.get(tank.id), originalGuest);
  const reload = new Simulation(opts);
  assert.ok(reload.restoreState(host.serializeState()));
  for (const sim of [host, guest, reload]) {
    const unit = must(sim.unitById.get(tank.id));
    for (const key of ['type', 'maglev', 'movementClass', 'canCrossWater', 'hoverOffset', 'speed', 'radius'] as const) {
      assert.equal(unit[key], tank[key], key);
    }
    assert.equal(unit.weapon?.projectile, 'rail');
  }
});

test('formation steps round motion before the next separation pass (#481)', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const gunship = must(sim.spawnUnit(0, 'gunship', 61, 73));
  gunship.path = [{ x: 87, z: 102 }];
  const { x, z } = gunship;
  for (let i = 0; i < 3; i++) {
    sim._followPath(gunship, 0.05);
    for (const value of [gunship.x, gunship.z]) assert.equal(value, Math.round(value * 1e8) / 1e8);
  }
  assert.ok(gunship.x > x && gunship.z > z);
});
