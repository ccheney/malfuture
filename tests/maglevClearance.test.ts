import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { isCityBuildingProp } from '../src/assets/propClassification.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { maglevBlocksTile, maglevClearance } from '../src/game/map/maglevClearance.js';
import { generateMap, resolveMapSeed } from '../src/game/mapGen.js';
import { Simulation } from '../src/game/simulation.js';
import { buildFilletedMaglevPath, projectMaglevPath, sampleClosedPath } from '../src/game/worldMechanics.js';
import { worldMech } from './simBatchHelpers.js';

test('Maglev clearance includes long spans, the closing seam, the nose at a bend and partially covered tiles', () => {
  const route = [
    { x: 21, z: 21 },
    { x: 101, z: 21 },
    { x: 101, z: 101 },
    { x: 21, z: 101 },
  ];
  assert.equal(maglevClearance(undefined, 21, 21), Infinity);
  assert.equal(maglevClearance(route, 63, 21), 0);
  assert.equal(maglevClearance(route, 21, 63), 0);
  assert.ok(maglevClearance(route, 61, 61) > 30);
  const bend = buildFilletedMaglevPath(route).points[12];
  const noseX = bend.x + 3.25 * Math.sin(bend.yaw),
    noseZ = bend.z + 3.25 * Math.cos(bend.yaw);
  assert.equal(maglevClearance(route, noseX, noseZ), 0);
  assert.ok(maglevClearance(route, 63, 23) > 0);
  assert.ok(maglevBlocksTile(route, 11 * MAP_SIZE + 31));
  assert.equal(maglevBlocksTile(route, 12 * MAP_SIZE + 31), false);
  const detour = [route[0], { x: 55, z: 21 }, { x: 49, z: 21 }, ...route.slice(1)];
  const path = buildFilletedMaglevPath(detour);
  assert.ok(Math.abs(path.totalLen - buildFilletedMaglevPath(route).totalLen) < 1e-6);
});

test('Maglev stops straddle the line, and district lots and fixed objective structures remain clear', () => {
  for (const id of ['rustbasin', 'neon_undercity', 'sunken_harbor', 'pentad_ringline']) {
    const map = generateMap(id, resolveMapSeed(id));
    const route = map.maglevRoute;
    assert.ok(route?.length);
    const spline = buildFilletedMaglevPath(route);
    assert.ok((map.waystations?.length ?? 0) >= 2);
    for (const station of map.waystations ?? []) {
      const hit = projectMaglevPath(spline, station.x, station.z);
      assert.ok(Math.hypot(hit.x - station.x, hit.z - station.z) < 0.001, id);
      for (const offset of [-5, 5]) assert.equal(sampleClosedPath(spline, hit.arcDist + offset).yaw, hit.yaw);
    }
    for (const site of [
      ...(map.garrisons ?? []),
      ...(map.techLandmarks ?? []),
      ...map.salvageNodes.map((n) => map.tileToWorld(n.tx, n.tz)),
    ]) {
      assert.ok(maglevClearance(route, site.x, site.z) > 2.4, id);
    }
    for (const prop of map.props) {
      if (!prop.stage?.startsWith('district_') || !isCityBuildingProp(prop.type)) continue;
      assert.ok(maglevClearance(route, prop.x, prop.z) >= 1.75 * prop.scale, id + ' ' + prop.type);
    }
  }
});

test('Maglev stops player construction and MCV deployment while guests reconstruct both coaches through curves', () => {
  const sim = new Simulation({ mapId: 'maglev_ringline', enableAI: false });
  const world = worldMech(sim),
    spline = world.maglev.spline;
  assert.ok(spline);
  const train = world.maglev.train;
  const sample = sampleClosedPath(spline, spline.points[7].cumDist + 0.12);
  Object.assign(train, sample);
  const packet = world.packNet();
  world.applyNet(packet);
  const cars = train.cars;
  assert.equal(cars?.length, 2);
  for (const [i, car] of (cars ?? []).entries()) {
    const expected = sampleClosedPath(spline, spline.points[7].cumDist + 0.12 - (i + 1) * 4.8);
    assert.ok(Math.hypot(car.x - expected.x, car.z - expected.z) < 0.11);
  }
  const stop = world.waystations[0];
  const { tx, tz } = sim.map.worldToTile(stop.x, stop.z);
  const idx = tz * MAP_SIZE + tx;
  assert.equal(sim.map.walkGrid[idx], 1);
  assert.equal(
    sim.getPlacementFailureReason(0, 'power', tx, tz, { free: true, ignoreInfluence: true }),
    'BLOCKED_TERRAIN'
  );
  assert.equal(sim.canDeployMcvAt(0, tx, tz), false);
});
