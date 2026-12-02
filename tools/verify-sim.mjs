/**
 * Headless Node Simulation Verification Suite for POSTFLESH.
 * Run with: node tools/verify-sim.mjs
 */

import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import { SIM_DT, BUILDINGS, UNITS, CRYSTAL_CONFIG, STARTING_CREDITS } from '../src/game/config.js';
import { generateMap, buildTerrainMesh, BIOME, TERRAIN_VERTEX_STRIDE } from '../src/game/mapGen.js';
import {
  createCrystalSim,
  updateCrystalSim,
  detonateCrystal,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_INSTANCE_STRIDE,
} from '../src/game/crystalSim.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { FogOfWar, FOG_UNEXPLORED, FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation, HARV_STATE } from '../src/game/simulation.js';

let passed = 0;
let failed = 0;

function test(name, fn) {
  try {
    fn();
    console.log(`  [PASS] ${name}`);
    passed++;
  } catch (err) {
    console.error(`  [FAIL] ${name}`);
    console.error(err);
    failed++;
  }
}

function assertAllFinite(arr, label) {
  for (let i = 0; i < arr.length; i++) {
    if (!Number.isFinite(arr[i])) {
      throw new Error(`Non-finite value in ${label} at index ${i}: ${arr[i]}`);
    }
  }
}

console.log('=== POSTFLESH Headless Simulation Verification ===\n');

// 1. Map Generation & Terrain Mesh
for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
  test(`Map generation & 14-float mesh (${mapId})`, () => {
    const mapA = generateMap(mapId);
    const mapB = generateMap(mapId);
    assert.equal(mapA.heights.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.biomes.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.moisture.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.walkGrid.length, MAP_SIZE * MAP_SIZE);
    assert.equal(mapA.buildGrid.length, MAP_SIZE * MAP_SIZE);
    assert.deepEqual(mapA.heights, mapB.heights, 'Map heights must be deterministic');
    assert.deepEqual(mapA.biomes, mapB.biomes, 'Map biomes must be deterministic');
    assertAllFinite(mapA.heights, `${mapId}.heights`);
    assertAllFinite(mapA.moisture, `${mapId}.moisture`);

    assert.equal(mapA.spawns.length, 2);
    for (const s of mapA.spawns) {
      const idx = s.tz * MAP_SIZE + s.tx;
      assert.equal(mapA.walkGrid[idx], 1, 'Spawn must be walkable');
      assert.equal(mapA.buildGrid[idx], 1, 'Spawn must be buildable');
    }
    assert.ok(mapA.seepNodes.length >= 4, 'Map must have seep nodes');
    assert.ok(mapA.initialCrystals.length >= 20, 'Map must have initial crystals');

    // Verify spawns are connected via A* (both smoothed & unsmoothed)
    const pf = new Pathfinder(mapA);
    const rawPath = pf.findPath(mapA.spawns[0].tx, mapA.spawns[0].tz, mapA.spawns[1].tx, mapA.spawns[1].tz, { smooth: false });
    assert.ok(rawPath.length > 40, `${mapId} spawns must be connected by walkable path`);
    const smoothPath = pf.findPath(mapA.spawns[0].tx, mapA.spawns[0].tz, mapA.spawns[1].tx, mapA.spawns[1].tz);
    assert.ok(smoothPath.length >= 2);
    assert.equal(smoothPath[smoothPath.length - 1].tx, mapA.spawns[1].tx);
    assert.equal(smoothPath[smoothPath.length - 1].tz, mapA.spawns[1].tz);

    // Verify terrain mesh 14-float format & zero NaNs
    const mesh = buildTerrainMesh(mapA);
    assert.equal(mesh.vertices.length, MAP_SIZE * MAP_SIZE * 4 * TERRAIN_VERTEX_STRIDE);
    assert.equal(mesh.indices.length, MAP_SIZE * MAP_SIZE * 6);
    assertAllFinite(mesh.vertices, `${mapId}.mesh.vertices`);

    // Check normal lengths & UV bounds
    for (let v = 0; v < 200; v++) {
      const off = v * 17 * TERRAIN_VERTEX_STRIDE;
      if (off + 13 >= mesh.vertices.length) break;
      const nLen = Math.hypot(mesh.vertices[off + 3], mesh.vertices[off + 4], mesh.vertices[off + 5]);
      assert.ok(Math.abs(nLen - 1.0) < 1e-3, 'Normal must be unit length');
      assert.ok(mesh.vertices[off + 12] >= 0 && mesh.vertices[off + 12] <= 1, 'U in [0,1]');
      assert.ok(mesh.vertices[off + 13] >= 0 && mesh.vertices[off + 13] <= 1, 'V in [0,1]');
    }

    // Verify helper methods
    const h = mapA.getHeightAtWorld(25, 135);
    assert.ok(Number.isFinite(h));
    const hOob = mapA.getHeightAtWorld(-50, 999);
    assert.ok(Number.isFinite(hOob));
    const tile = mapA.worldToTile(25, 135);
    assert.ok(mapA.inBounds(tile.tx, tile.tz));
    const world = mapA.tileToWorld(tile.tx, tile.tz);
    assert.ok(world.x >= 0 && world.x <= WORLD_SIZE);
  });
}

// 2. Crystal Spread & 2.2x Moisture Boost
test('Crystal root spread, sprouting, and 2.2x moisture acceleration', () => {
  const map = generateMap('caldera');
  map.moisture.fill(0.0);
  map.biomes.fill(BIOME.DIRT);
  map.walkGrid.fill(1);
  map.initialCrystals.length = 0;
  map.seepNodes.length = 0;

  map.initialCrystals.push({ tx: 20, tz: 20, amount: 80, variant: CRYSTAL_VIRIDIAN });
  map.initialCrystals.push({ tx: 55, tz: 55, amount: 80, variant: CRYSTAL_VIRIDIAN });

  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      map.moisture[(55 + dz) * MAP_SIZE + (55 + dx)] = 0.85;
    }
  }

  const cs = createCrystalSim(map);
  const simMock = { map, crystalSim: cs, units: [], buildings: [], effects: [], lights: [] };

  for (let i = 0; i < 20; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }

  const dryRoot = cs.roots[20 * MAP_SIZE + 21];
  const moistRoot = cs.roots[55 * MAP_SIZE + 56];
  const ratio = moistRoot / (dryRoot || 1e-6);
  assert.ok(ratio > 2.05 && ratio < 2.35, `Expected ~2.2x moisture ratio, got ${ratio.toFixed(2)}`);

  for (let i = 0; i < 40; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[55 * MAP_SIZE + 56] > 0, 'Moist neighbor should have sprouted');
  assert.equal(cs.amount[20 * MAP_SIZE + 21], 0, 'Dry neighbor should not have sprouted yet at 3.0s');

  for (let i = 0; i < 100; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[20 * MAP_SIZE + 21] > 0, 'Dry neighbor should sprout after roots > 0.45');

  assert.ok(cs.version > 1, 'CrystalSim.version must increment on rebuildRenderData');
  assert.equal(cs.rootTexData.length, MAP_SIZE * MAP_SIZE * 4);
  assert.equal(cs.instanceData.length, cs.instanceCount * CRYSTAL_INSTANCE_STRIDE);
  assertAllFinite(cs.instanceData, 'crystal.instanceData');

  const virOff = (55 * MAP_SIZE + 56) * 4;
  assert.ok(cs.rootTexData[virOff] > 0, 'Viridian root must pack into R channel');
  assert.equal(cs.rootTexData[virOff + 1], 0, 'Viridian tile must have G === 0');
  assert.equal(cs.rootTexData[virOff + 2], Math.round(0.85 * 255), 'Moisture must pack into B channel');
  assert.equal(cs.rootTexData[virOff + 3], 255, 'rootTexData A channel must be 255');

  map.biomes[25 * MAP_SIZE + 25] = BIOME.CONCRETE;
  map.biomes[25 * MAP_SIZE + 26] = BIOME.ASPHALT;
  cs.roots[25 * MAP_SIZE + 25] = 0.9;
  cs.roots[25 * MAP_SIZE + 26] = 0.9;
  cs.roots[26 * MAP_SIZE + 26] = 0.8;
  cs.rootVariant[26 * MAP_SIZE + 26] = CRYSTAL_VOLTAIC;
  const prevVer = cs.version;
  cs.rebuildRenderData();
  assert.equal(cs.version, prevVer + 1, 'rebuildRenderData must increment version');
  assert.equal(cs.roots[25 * MAP_SIZE + 25], 0, 'Roots must clamp to 0 on BIOME.CONCRETE');
  assert.equal(cs.roots[25 * MAP_SIZE + 26], 0, 'Roots must clamp to 0 on BIOME.ASPHALT');
  assert.equal(cs.rootTexData[(25 * MAP_SIZE + 25) * 4], 0);
  const volOff = (26 * MAP_SIZE + 26) * 4;
  assert.equal(cs.rootTexData[volOff], 0, 'Voltaic root must have R === 0');
  assert.ok(cs.rootTexData[volOff + 1] > 180, 'Voltaic root must pack into G channel');
  assert.equal(cs.rootTexData[volOff + 3], 255);
});

// 3. Seep Node Regrowth & Harvest Values
test('Harvest tile payout & 18s Seep Node regrowth after depletion', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const node = sim.map.seepNodes[0];
  const idx = node.tz * MAP_SIZE + node.tx;

  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  sim.crystalSim.amount[idx] = 40;
  sim.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;

  const hRes = sim.crystalSim.harvestTile(node.tx, node.tz, 40);
  assert.equal(hRes.harvested, 40);
  assert.equal(hRes.variant, CRYSTAL_VOLTAIC);
  assert.equal(hRes.value, 40 * CRYSTAL_CONFIG.voltaicValue);
  assert.equal(sim.crystalSim.amount[idx], 0);

  for (let i = 0; i < 370; i++) {
    sim.step(SIM_DT);
  }
  assert.ok(sim.crystalSim.amount[idx] > 0, 'Cleared tile near seepNode must regrow after 18s pulse');
});

// 4. Vitrix Corrosion Hazard
test('Vitrix corrosion damages unshielded Enforcer Droids while Purge Droids & Harvesters remain immune', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const tx = 35, tz = 45;
  const idx = tz * MAP_SIZE + tx;
  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  sim.crystalSim.amount[idx] = 80;
  sim.crystalSim.variant[idx] = CRYSTAL_VIRIDIAN;

  const w = sim.map.tileToWorld(tx, tz);
  const enforcer = sim.spawnUnit(0, 'droid', w.x, w.z);
  const purge = sim.spawnUnit(0, 'purge', w.x + 0.2, w.z);
  const startEnforcerHp = enforcer.hp;
  const startPurgeHp = purge.hp;

  let sawCorrosionPopup = false;
  for (let i = 0; i < 40; i++) {
    sim.step(SIM_DT);
    if (sim.popups.some((p) => p.text === 'CORROSION!')) sawCorrosionPopup = true;
  }

  assert.ok(enforcer.hp < startEnforcerHp, 'Unshielded Enforcer Droid must take Vitrix corrosion DPS on dense crystals');
  assert.equal(enforcer.takingRad, true);
  assert.equal(purge.hp, startPurgeHp, 'Purge Droid must be 100% immune to Vitrix corrosion');
  assert.equal(purge.takingRad, false);
  assert.ok(sawCorrosionPopup, 'Friendly unit corrosion must emit CORROSION! popup');
  assert.equal(
    sim.alerts.filter((a) => a.type === 'corrosion').length,
    1,
    'Corrosion alert must be throttled per 4s'
  );
});

// 5. Voltaic Chain Detonation
test('Voltaic chain-reaction detonation damages units, chains neighbors, and spawns FX', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const coords = [
    [30, 30],
    [31, 30],
    [32, 30],
    [32, 31],
  ];
  for (const [tx, tz] of coords) {
    const idx = tz * MAP_SIZE + tx;
    sim.map.walkGrid[idx] = 1;
    sim.map.biomes[idx] = BIOME.DIRT;
    sim.crystalSim.amount[idx] = 75;
    sim.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;
  }

  const targetPos = sim.map.tileToWorld(32, 31);
  const tank = sim.spawnUnit(1, 'tank', targetPos.x, targetPos.z);
  const startHp = tank.hp;
  const prevFxCount = sim.effects.length;

  const detonated = detonateCrystal(30, 30, 1.0, sim);
  assert.equal(detonated, 4, 'All 4 linked Voltaic crystals must chain-detonate');
  assert.ok(tank.hp < startHp, 'Nearby unit must suffer Voltaic blast damage');
  assert.ok(sim.effects.length > prevFxCount, 'Detonation must emit burst/spore FX');
  assert.ok(sim.lights.length > 0, 'Detonation must emit point-light flash');
});

// 6. Harvester Autonomous Loop & Credit Generation
test('Harvester autonomously seeks, harvests, returns, unloads, and deposits credits', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 500;
  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  assert.ok(harv, 'Team 0 must start with a Bulk Harvester');

  const statesSeen = new Set();
  let dockedClose = false;
  for (let i = 0; i < 600; i++) {
    statesSeen.add(harv.state);
    sim.step(SIM_DT);
    if (harv.state === HARV_STATE.UNLOADING) {
      const ref = sim.buildings.find((b) => b.id === harv.targetRefineryId);
      const dockX = ref.x + 1.38;
      const dockZ = ref.z + (ref.h * TILE_SIZE) * 0.5 + 1.0;
      if (Math.hypot(harv.x - dockX, harv.z - dockZ) <= 1.3) dockedClose = true;
    }
    if (sim.teams[0].credits > 500) break;
  }

  assert.ok(statesSeen.has(HARV_STATE.MOVE_TO_CRYSTAL), 'Harvester should move to crystal');
  assert.ok(statesSeen.has(HARV_STATE.HARVESTING), 'Harvester should harvest');
  assert.ok(dockedClose, 'Harvester must dock at Refinery right-front ramp within 1.25');
  assert.ok(harv.scoopPhase > 0, 'Harvester scoopPhase should animate');
  assert.ok(sim.stats[0].harvested > 0, 'Team 0 harvested stats should increase');
  assert.ok(sim.teams[0].credits > 500, `Expected credits > 500 after unload, got ${sim.teams[0].credits}`);
  assert.ok(sim.audioEvents.some((e) => e.type === 'harvest_spark'), 'Should push harvest_spark audioEvent');
  assert.ok(sim.audioEvents.some((e) => e.type === 'unload'), 'Should push unload audioEvent');

  const ref2 = sim.placeBuilding(0, 'refinery', 5, 66, { free: true, instant: true });
  assert.ok(ref2);
  sim.issueReturnCargo([harv.id], ref2.id);
  assert.equal(harv.targetRefineryId, ref2.id, 'issueReturnCargo must honor explicit refineryId');

  sim.teams[0].credits = sim.teams[0].storageCap - 25;
  const added = sim.depositCredits(0, 100, ref2.x, ref2.z);
  assert.equal(added, 25);
  assert.ok(
    sim.alerts.some((a) => a.type === 'storage' && a.message.includes('Silos needed!')),
    'Partial storage overflow must trigger Silos needed! alert'
  );
});

// 7. Building Placement, Low-Power Slowdown, Production, Sell/Repair
test('Building placement validation, production queues, low-power slowdown, sell/repair', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim.teams[0].lowPower, false);
  assert.equal(sim.teams[0].powerFactor, 1.0);

  assert.equal(sim.canPlaceBuilding(0, 'power', -1, 0), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', 40, 40), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', 11, 66), false);

  assert.equal(sim.canPlaceBuilding(0, 'power', 8, 66), true);

  assert.equal(sim.queueProduction(0, 'building', 'power'), true);
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, null, 'Should not finish at 5s');
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'Should finish by 6.5s at 100% power');

  const powerBld = sim.placeBuilding(0, 'power', 8, 66);
  assert.ok(powerBld, 'Power plant should place cleanly');
  assert.equal(sim.teams[0].lowPower, false, 'Power plant keeps positive power grid');
  assert.equal(sim.teams[0].powerFactor, 1.0);

  const droidbay = sim.placeBuilding(0, 'droidbay', 8, 69);
  assert.ok(droidbay, 'Droid Assembly should place cleanly');
  const prevUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 75; i++) sim.step(SIM_DT);
  const postUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(postUnits, prevUnits + 1, 'Droid Assembly should spawn Enforcer Droid after buildTime');

  sim.placeBuilding(0, 'factory', 5, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 14, 71, { free: true, instant: true });
  sim.placeBuilding(0, 'obelisk', 10, 62, { free: true, instant: true });
  assert.equal(sim.teams[0].lowPower, true, 'Excess consumption must trigger low power');
  assert.equal(sim.teams[0].powerFactor, 0.5);
  const slowUnitsBefore = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.equal(sim.units.filter((u) => u.team === 0 && u.type === 'droid').length, slowUnitsBefore, 'Low power must slow droid fabrication');
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.equal(sim.units.filter((u) => u.team === 0 && u.type === 'droid').length, slowUnitsBefore + 1, 'Droid finishes after 2x buildTime under low power');

  powerBld.hp -= 100;
  sim.repairBuilding(0, powerBld.id);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(powerBld.hp > 550, 'Repair should heal damaged building');

  const creditsBeforeSell = sim.teams[0].credits;
  assert.equal(sim.sellBuilding(0, droidbay.id), true);
  assert.ok(sim.teams[0].credits > creditsBeforeSell, 'Selling building must refund credits');
});

// 8. A* Pathfinding Corner-Cut Prevention & Fallback
test('A* pathfinding prevents diagonal corner cutting and falls back to nearest walkable', () => {
  const map = generateMap('caldera');
  map.walkGrid.fill(1);
  map.walkGrid[20 * MAP_SIZE + 20] = 0;
  map.walkGrid[21 * MAP_SIZE + 21] = 0;

  const pf = new Pathfinder(map);
  const path = pf.findPath(20, 21, 21, 20, { smooth: false });
  assert.ok(path.length >= 4, 'Path must route around diagonal wall instead of cutting corner');
  for (let i = 1; i < path.length; i++) {
    const dx = path[i].tx - path[i - 1].tx;
    const dz = path[i].tz - path[i - 1].tz;
    if (dx !== 0 && dz !== 0) {
      assert.ok(pf.isTileWalkable(path[i - 1].tx + dx, path[i - 1].tz), 'No diagonal corner cut X');
      assert.ok(pf.isTileWalkable(path[i - 1].tx, path[i - 1].tz + dz), 'No diagonal corner cut Z');
    }
  }

  map.walkGrid[30 * MAP_SIZE + 30] = 0;
  const fallback = pf.findPath(25, 30, 30, 30);
  assert.ok(fallback.length > 0, 'Blocked goal should fall back to nearest walkable tile');
  const last = fallback[fallback.length - 1];
  assert.ok(pf.isTileWalkable(last.tx, last.tz));
});

// 9. Fog of War Transitions
test('Fog of War transitions between 0=unexplored, 1=explored, 2=visible', () => {
  const fog = new FogOfWar(MAP_SIZE);
  const v0 = fog.version;
  const u = { id: 1, team: 0, type: 'scout', x: 20 * TILE_SIZE, z: 20 * TILE_SIZE, hp: 100, sight: 6 };
  fog.update([u], [], 0);
  assert.equal(fog.version, v0 + 1, 'FogOfWar.version must increment on update');
  assert.equal(fog.getVisibility(20, 20), FOG_VISIBLE);
  assert.equal(fog.isWorldVisible(20 * TILE_SIZE + 0.5, 20 * TILE_SIZE + 0.5), true);
  assert.equal(fog.isWorldVisible(70 * TILE_SIZE, 70 * TILE_SIZE), false);
  assert.equal(fog.getVisibility(70, 70), FOG_UNEXPLORED);
  assert.equal(fog.isFootprintExplored(19, 19, 3, 3), true);
  assert.equal(fog.isFootprintExplored(68, 68, 3, 3), false);

  u.x = 60 * TILE_SIZE;
  u.z = 60 * TILE_SIZE;
  fog.update([u], [], 0);
  assert.equal(fog.version, v0 + 2);
  assert.equal(fog.getVisibility(20, 20), FOG_EXPLORED);
  assert.equal(fog.isFootprintExplored(19, 19, 2, 2), true);
  assert.equal(fog.getVisibility(60, 60), FOG_VISIBLE);
  assert.equal(fog.texData[(20 * MAP_SIZE + 20) * 4], 115);
  assert.equal(fog.texData[(60 * MAP_SIZE + 60) * 4], 255);
  assert.equal(fog.texData[(5 * MAP_SIZE + 5) * 4], 0);

  fog.reset();
  assert.equal(fog.version, v0 + 3, 'FogOfWar.version must increment on reset');
  assert.equal(fog.isFootprintExplored(19, 19, 2, 2), false);
});

// 10. Combat, Prism Beams, Kills & Victory
test('Combat targeting, projectiles, Prism Obelisk beams, and victory detection', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 8, 69, { free: true, instant: true });
  const obelisk = sim.placeBuilding(0, 'obelisk', 15, 63, { free: true, instant: true });
  assert.ok(obelisk);
  assert.equal(sim.teams[0].lowPower, true, '1 power plant is insufficient for refinery+tech+obelisk');

  const enemyTank = sim.spawnUnit(1, 'tank', obelisk.x + 6, obelisk.z - 6);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(sim.beams.length, 0, 'Obelisk must stay offline during low power');

  sim.placeBuilding(0, 'power', 5, 66, { free: true, instant: true });
  assert.equal(sim.teams[0].lowPower, false, '2 power plants bring grid online');

  const friendlyTank = sim.spawnUnit(0, 'tank', obelisk.x + 2, obelisk.z - 2);
  sim.issueAttack([friendlyTank.id], enemyTank.id);

  let sawBeam = false;
  let sawProj = false;
  let sawHitFlash = false;
  for (let i = 0; i < 120; i++) {
    sim.step(SIM_DT);
    if (sim.beams.length > 0) sawBeam = true;
    if (sim.projectiles.length > 0) {
      sawProj = true;
      assert.ok(Number.isFinite(sim.projectiles[0].prevX), 'Projectile prevX must be snapshotted');
    }
    if (enemyTank.hitFlash > 0) sawHitFlash = true;
    if (enemyTank.hp <= 0) break;
  }
  assert.ok(sawBeam, 'Prism Obelisk must fire instant beam');
  assert.ok(sawProj, 'Tank must fire shell projectile');
  assert.ok(sawHitFlash, 'Damaged unit must trigger hitFlash');
  assert.ok(enemyTank.hp <= 0, 'Enemy tank must be destroyed by combined fire');
  assert.ok((friendlyTank.kills || 0) + (obelisk.kills || 0) >= 1, 'Killer entity must increment .kills');
  assert.ok(Number.isFinite(friendlyTank.prevX) && Number.isFinite(obelisk.buildProgress), 'prevX & buildProgress populated');

  sim.damageUnit(friendlyTank, 10);
  assert.equal(friendlyTank.hitFlash, 1.0);
  assert.ok(sim.alerts.some((a) => a.type === 'attack' && a.message === 'UNDER ATTACK!'));
  assert.ok(sim.audioEvents.length <= 64 && sim.audioEvents.some((e) => e.type === 'prism'));
  for (let i = 1; i < sim.audioEvents.length; i++) {
    assert.ok(sim.audioEvents[i].seq > sim.audioEvents[i - 1].seq, 'audioEvents seq must be strictly monotonic');
  }

  const vTile = { tx: 36, tz: 36 };
  const vIdx = vTile.tz * MAP_SIZE + vTile.tx;
  sim.map.walkGrid[vIdx] = 1;
  sim.map.biomes[vIdx] = BIOME.DIRT;
  sim.crystalSim.amount[vIdx] = 60;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;
  const vWorld = sim.map.tileToWorld(vTile.tx, vTile.tz);
  sim._detonateProjectile({
    type: 'chem',
    team: 0,
    attackerId: friendlyTank.id,
    targetId: null,
    tx: vWorld.x,
    ty: 0,
    tz: vWorld.z,
    damage: 24,
    splash: 1.6,
  });
  assert.equal(sim.crystalSim.amount[vIdx], 60, 'Purge chem splash must NOT detonate Voltaic crystal');
  sim._detonateProjectile({
    type: 'shell',
    team: 0,
    attackerId: friendlyTank.id,
    targetId: null,
    tx: vWorld.x,
    ty: 0,
    tz: vWorld.z,
    damage: 90,
    splash: 1.6,
  });
  assert.equal(sim.crystalSim.amount[vIdx], 0, 'Tank shell splash MUST detonate Voltaic crystal');

  for (const b of sim.buildings) {
    if (b.team === 1) b.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true);
  assert.equal(sim.winner, 0);
});

// 11. 2400-Tick AI & Economy Skirmish Stress Test (Zero NaNs)
test('2400-tick AI skirmish: economy, expansion, waves, and zero NaNs', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    difficulty: 'brutal',
    seed: 2026,
    enableAI: true,
  });

  sim.placeBuilding(0, 'power', 8, 66);

  for (let t = 0; t < 2400; t++) {
    sim.step(SIM_DT);
    if (t === 800) {
      const earlyRushers = sim.units.filter(
        (u) => u.team === 1 && u.type !== 'harvester' && Math.hypot(u.x - 134, u.z - 24) > 25
      );
      assert.equal(earlyRushers.length, 0, 'AI must respect opening grace period before rushing');
    }
    if (sim.gameOver) break;
  }

  for (const u of sim.units) {
    assertAllFinite([u.x, u.y, u.z, u.yaw, u.turretYaw, u.hp, u.roll, u.scoopPhase], `unit(${u.id})`);
  }
  for (const b of sim.buildings) {
    assertAllFinite([b.x, b.y, b.z, b.hp, b.turretYaw, b.charge], `building(${b.id})`);
  }
  for (const p of sim.projectiles) {
    assertAllFinite([p.x, p.y, p.z, p.progress], 'projectile');
  }
  assertAllFinite(sim.crystalSim.roots, 'crystalSim.roots');
  assertAllFinite(sim.crystalSim.instanceData, 'crystalSim.instanceData');

  assert.ok(sim.stats[1].buildingsBuilt >= 4, `AI should build structures (got ${sim.stats[1].buildingsBuilt})`);
  assert.ok(sim.stats[1].unitsBuilt >= 6, `AI should produce units (got ${sim.stats[1].unitsBuilt})`);
  assert.ok(sim.stats[1].harvested > 30, `AI should harvest crystals (got ${sim.stats[1].harvested})`);
  assert.ok(sim.stats[0].harvested > 30, `Player harvester should harvest crystals (got ${sim.stats[0].harvested})`);

  const aiActiveCombat = sim.units.filter((u) => u.team === 1 && u.type !== 'harvester');
  const movedOut = aiActiveCombat.some((u) => Math.hypot(u.x - 134, u.z - 24) > 20) || sim.stats[1].kills > 0 || sim.stats[1].unitsLost > 0;
  assert.ok(movedOut, 'AI should launch attack waves / engage across map');
});

// 12. Determinism & Loaded Harvester Destruction across Maps
test('Deterministic 20Hz simulation & loaded Harvester explosion', () => {
  const simA = new Simulation({ mapId: 'bridgehead', seed: 999, difficulty: 'normal' });
  const simB = new Simulation({ mapId: 'bridgehead', seed: 999, difficulty: 'normal' });
  for (let i = 0; i < 400; i++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
  }
  assert.equal(simA.teams[0].credits, simB.teams[0].credits);
  assert.equal(simA.teams[1].credits, simB.teams[1].credits);
  assert.equal(simA.units.length, simB.units.length);
  for (let i = 0; i < simA.units.length; i++) {
    assert.equal(simA.units[i].x, simB.units[i].x);
    assert.equal(simA.units[i].z, simB.units[i].z);
    assert.equal(simA.units[i].hp, simB.units[i].hp);
  }

  const harv = simA.units.find((u) => u.team === 0 && u.type === 'harvester');
  harv.cargo = 30;
  harv.cargoVariant = CRYSTAL_VOLTAIC;
  const raider = simA.spawnUnit(1, 'scout', harv.x + 1.5, harv.z);
  const raiderHp = raider.hp;
  simA.damageUnit(harv, 9999);
  simA.step(SIM_DT);
  assert.ok(raider.hp < raiderHp, 'Loaded harvester death must blast nearby units');
});

// ============================================================================
// ROUND 3 DEEP RTS SYSTEMS & MAP OVERHAUL VERIFICATION
// ============================================================================

// 13. Lush Overgrown Map Overhaul & Opening Reconnaissance Vista
test('Lush overgrown map props (360-440), 11x11 concrete pads, clear 14x14 build zones, and Opening Vista', () => {
  const allowedProps = new Set(['treeCluster', 'bushMoss', 'megaTower', 'neonSign', 'pipeBridge', 'rockCrag']);

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    assert.ok(
      map.props.length >= 360 && map.props.length <= 440,
      `${mapId}: expected 360-440 props, got ${map.props.length}`
    );

    const seenTypes = new Set();
    const crystalIdxSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));

    for (const p of map.props) {
      assert.ok(allowedProps.has(p.type), `Invalid prop type: ${p.type}`);
      seenTypes.add(p.type);
      assertAllFinite([p.x, p.y, p.z, p.yaw, p.scale], `${mapId}.prop(${p.type})`);

      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      assert.notEqual(map.biomes[idx], BIOME.ASPHALT, `${mapId}: prop must not block asphalt road`);
      assert.notEqual(map.biomes[idx], BIOME.CONCRETE, `${mapId}: prop must not sit on concrete pad`);
      assert.ok(!crystalIdxSet.has(idx), `${mapId}: prop must not cover crystal tile`);

      const inSwZone = tile.tx >= 5 && tile.tx <= 18 && tile.tz >= 60 && tile.tz <= 73;
      const inNeZone = tile.tx >= 61 && tile.tx <= 74 && tile.tz >= 6 && tile.tz <= 19;
      assert.ok(!inSwZone && !inNeZone, `${mapId}: prop at (${tile.tx},${tile.tz}) must stay clear of 14x14 spawn build zones`);
    }
    assert.equal(seenTypes.size, 6, `${mapId}: all 6 prop categories must be represented`);

    // Verify concrete pads are 11x11 (not 23x23), while 14x14 spawn zone remains walkable & buildable
    let swConcrete = 0;
    for (let tz = 60; tz <= 73; tz++) {
      for (let tx = 5; tx <= 18; tx++) {
        const idx = tz * MAP_SIZE + tx;
        assert.equal(map.walkGrid[idx], 1, `${mapId}: 14x14 spawn zone must be walkable`);
        assert.equal(map.buildGrid[idx], 1, `${mapId}: 14x14 spawn zone must be buildable`);
        if (map.biomes[idx] === BIOME.CONCRETE) swConcrete++;
      }
    }
    assert.equal(swConcrete, 121, `${mapId}: concrete pad around SW spawn should be 11x11 (121 tiles)`);
  }

  // Opening Reconnaissance Vista: 18-tile radius around Team 0 spawn + nearest crystal field revealed
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const spawn0 = sim.map.spawns[0];
  assert.equal(sim.fog.getVisibility(spawn0.tx + 15, spawn0.tz - 5), FOG_VISIBLE);
  assert.equal(sim.fog.getVisibility(24, 58), FOG_VISIBLE, 'Nearest riverbank crystal field must be revealed on init');
});

// 14. Research Queue & Live Upgrade Bonuses
test('Research queue, cancellation refund, and all 6 live upgrade bonuses', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'glassbone', enableAI: false });
  sim.teams[0].credits = 8000;
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'power', 5, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'droidbay', 8, 69, { free: true, instant: true });
  sim.placeBuilding(0, 'factory', 5, 69, { free: true, instant: true });
  sim.placeBuilding(0, 'radar', 14, 69, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 14, 71, { free: true, instant: true });
  const obelisk = sim.placeBuilding(0, 'obelisk', 10, 62, { free: true, instant: true });

  const droid = sim.spawnUnit(0, 'droid', 24, 130);
  const tank = sim.spawnUnit(0, 'tank', 26, 130);
  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  const basePower = sim.teams[0].powerProduced;
  const baseTankMaxHp = tank.maxHp;
  const baseHarvRate = harv.harvestRate;
  const baseHarvCap = harv.cargoCapacity;
  const baseSight = tank.sight;

  // Queue and cancel research refunds credits
  const credBefore = sim.teams[0].credits;
  assert.equal(sim.queueResearch(0, 'upg_rad_shield'), true);
  assert.equal(sim.canQueueResearch(0, 'upg_rad_shield'), false, 'Cannot duplicate queued research');
  assert.equal(sim.cancelResearch(0, 0), true);
  assert.equal(sim.teams[0].credits, credBefore, 'Cancel research must refund full cost');

  // Queue all 6 upgrades
  const allUpgrades = ['upg_rad_shield', 'upg_harv_boost', 'upg_armor_hp', 'upg_voltaic_ammo', 'upg_sensors', 'upg_power_grid'];
  for (const id of allUpgrades) {
    assert.equal(sim.queueResearch(0, id), true, `Should queue ${id}`);
  }

  for (let i = 0; i < 1800; i++) sim.step(SIM_DT);
  for (const id of allUpgrades) {
    assert.equal(sim.teams[0].research.has(id), true, `${id} should be researched`);
  }

  // Verify live bonuses
  assert.equal(droid.radResist, 0.75, 'upg_rad_shield grants +0.75 radResist on droids');
  assert.ok(Math.abs(harv.harvestRate - baseHarvRate * 1.35) < 0.01, 'upg_harv_boost +35% harvestRate');
  assert.equal(harv.cargoCapacity, baseHarvCap + 15, 'upg_harv_boost +15 cargoCapacity');
  assert.equal(tank.maxHp, Math.round(baseTankMaxHp * 1.2), 'upg_armor_hp +20% maxHp on combat units');
  assert.equal(tank.sight, baseSight + 3, 'upg_sensors +3 sight range');
  assert.equal(obelisk.sight, BUILDINGS.obelisk.sight + 3, 'upg_sensors +3 sight on buildings');
  assert.equal(sim.teams[0].powerProduced, Math.round(basePower * 1.3), 'upg_power_grid +30% Yard/Turbine power');

  // Verify upg_voltaic_ammo (+25% dmg) & upg_power_grid (+20% Obelisk fire rate)
  const dummy = sim.spawnUnit(1, 'siege', obelisk.x + 5, obelisk.z);
  const dummyStartHp = dummy.hp;
  sim._fireWeapon(tank, tank.weapon, dummy);
  assert.equal(sim.projectiles[sim.projectiles.length - 1].damage, UNITS.tank.weapon.damage * 1.25);
  sim._fireWeapon(obelisk, obelisk.weapon, dummy);
  assert.ok(Math.abs(obelisk.cooldown - BUILDINGS.obelisk.weapon.cooldown / 1.2) < 1e-4, 'Obelisk fires 20% faster');
  assert.ok(dummy.hp < dummyStartHp);
});

// 15. Veterancy Promotion (2 kills -> Rank 1, 5 kills -> Rank 2 + 3 HP/s regen)
test('Veterancy promotion at 2 and 5 kills, PROMOTED ★! popup, promote audioEvent, and Elite regen', () => {
  const sim = new Simulation({ mapId: 'caldera', playerFaction: 'glassbone', enableAI: false });
  const tank = sim.spawnUnit(0, 'tank', 20, 140);
  const baseMaxHp = tank.maxHp;

  for (let k = 1; k <= 5; k++) {
    const victim = sim.spawnUnit(1, 'droid', 22 + k, 140);
    sim.damageUnit(victim, 9999, tank);
    if (k === 2) {
      assert.equal(tank.vetRank, 1, 'Rank 1 at 2 kills');
      assert.equal(tank.maxHp, Math.round(baseMaxHp * 1.15), '+15% HP at Rank 1');
    }
  }

  assert.equal(tank.kills, 5);
  assert.equal(tank.vetRank, 2, 'Rank 2 at 5 kills');
  assert.equal(tank.maxHp, Math.round(baseMaxHp * 1.30), '+30% HP at Rank 2');
  assert.ok(sim.popups.some((p) => p.text === 'PROMOTED ★!' && p.color === '#f5c438'), 'Gold PROMOTED ★! popup emitted');
  assert.ok(sim.audioEvents.some((e) => e.type === 'promote'), 'promote audioEvent emitted');

  // Verify Elite 3 HP/s regen
  tank.hp -= 30;
  const damagedHp = tank.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT); // 2 seconds -> +6 HP
  assert.ok(tank.hp >= damagedHp + 5.8, `Elite must regen at 3 HP/s (went from ${damagedHp} to ${tank.hp})`);
});

// 16. Combat Stances (hold/guard/aggressive), Queued Waypoints & Patrol
test('Combat stances (hold, guard, aggressive), queued waypoints, and patrol loop', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  // Hold stance: never chases out of weapon range
  const holdTank = sim.spawnUnit(0, 'tank', 40, 40);
  sim.setUnitStance([holdTank.id], 'hold');
  const farEnemy = sim.spawnUnit(1, 'droid', 62, 40); // dist 22 > tank range 11
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(Math.hypot(holdTank.x - 40, holdTank.z - 40) < 0.5, true, 'Hold unit must not chase out of weapon range');
  farEnemy.hp = 0;

  // Guard stance: chases within 1.4x range then returns
  const guardTank = sim.spawnUnit(0, 'tank', 40, 60);
  sim.setUnitStance([guardTank.id], 'guard');
  const midEnemy = sim.spawnUnit(1, 'droid', 54, 60); // dist 14 <= 11 * 1.4 = 15.4
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(guardTank.x > 40.5, 'Guard unit should step out to engage threat within 1.4x range');
  midEnemy.hp = 0;
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(guardTank.x - 40, guardTank.z - 60) < 2.0, 'Guard unit must return to guard anchor');

  // Queued waypoints
  const scout = sim.spawnUnit(0, 'scout', 60, 60);
  sim.issueMove([scout.id], 68, 60);
  sim.issueMove([scout.id], 68, 68, { queue: true });
  assert.equal(scout.waypoints.length, 1);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(scout.x - 68, scout.z - 68) < 2.5, 'Unit must traverse queued waypoints sequentially');

  // Patrol loop
  const patrolDroid = sim.spawnUnit(0, 'droid', 80, 60);
  sim.issuePatrol([patrolDroid.id], 80, 60, 92, 60);
  assert.equal(patrolDroid.patrolPoints.length, 2);
  let reachedB = false;
  let returnedA = false;
  for (let i = 0; i < 200; i++) {
    sim.step(SIM_DT);
    if (patrolDroid.x > 90) reachedB = true;
    if (reachedB && patrolDroid.x < 82) {
      returnedA = true;
      break;
    }
  }
  assert.ok(reachedB && returnedA, 'Patrol unit must shuttle between A and B');
});

// 17. Sapper Engineer Capture/Repair & Repair Depot Auto-Heal
test('Repair Depot heals nearby units (repair_spark) & Sapper Droid repairs and captures enemy buildings', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'power', 5, 66, { free: true, instant: true });
  const depot = sim.placeBuilding(0, 'repairbay', 8, 69, { free: true, instant: true });
  assert.ok(depot);

  const hurtTank = sim.spawnUnit(0, 'tank', depot.x + 2.5, depot.z);
  hurtTank.hp = 200;
  for (let i = 0; i < 25; i++) sim.step(SIM_DT);
  assert.ok(hurtTank.hp >= 228, `Repair Depot should heal at 24 HP/s (got ${hurtTank.hp})`);
  assert.ok(sim.effects.some((e) => e.type === 'repair_spark'), 'Repair Depot must emit repair_spark FX');

  // Engineer repairs friendly building
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  yard.hp = yard.maxHp - 100;
  const engRepair = sim.spawnUnit(0, 'engineer', yard.x - 4, yard.z);
  sim.issueEngineerAction([engRepair.id], yard.id);
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.ok(yard.hp > yard.maxHp - 100, 'Sapper Droid must repair friendly building');

  // Engineer captures enemy building
  const enemyRef = sim.buildings.find((b) => b.team === 1 && b.type === 'refinery');
  const engCapture = sim.spawnUnit(0, 'engineer', enemyRef.x - 5, enemyRef.z);
  sim.issueEngineerAction([engCapture.id], enemyRef.id);
  for (let i = 0; i < 80; i++) {
    sim.step(SIM_DT);
    if (enemyRef.team === 0) break;
  }
  assert.equal(enemyRef.team, 0, 'Sapper Droid must capture enemy building on contact (range 2.4)');
  assert.ok(engCapture.hp <= 0, 'Sapper Droid is consumed on capture');
  assert.ok(sim.alerts.some((a) => a.type === 'capture' && a.message === 'STRUCTURE CAPTURED!'));
});

// 18. Flying Gunship over River/Cliff, SAM Anti-Air, Flamer & Purge Crystal Suppression
test('Flying Gunship traverses rivers/cliffs, SAM/Rocket anti-air vs Tank ground-only, and Purge chem reduction', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'power', 5, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 14, 71, { free: true, instant: true });
  const helipad = sim.placeBuilding(0, 'helipad', 8, 69, { free: true, instant: true });
  assert.ok(helipad);

  // Train gunship from helipad
  assert.equal(sim.queueProduction(0, 'vehicle', 'gunship'), true);
  for (let i = 0; i < 220; i++) sim.step(SIM_DT);
  const gunship = sim.units.find((u) => u.team === 0 && u.type === 'gunship');
  assert.ok(gunship, 'Helipad must train Wasp Gunship');
  assert.equal(gunship.flying, true);

  // Move gunship directly across impassable BIOME.SEEP river at (40, 40) -> (78, 78)
  const seepTile = { tx: 26, tz: 52 }; // On rustbasin tributary seep (walkGrid === 0)
  assert.equal(sim.map.walkGrid[seepTile.tz * MAP_SIZE + seepTile.tx], 0);
  const seepWorld = sim.map.tileToWorld(seepTile.tx, seepTile.tz);
  sim.issueMove([gunship.id], seepWorld.x, seepWorld.z);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(gunship.x - seepWorld.x, gunship.z - seepWorld.z) < 2.0, 'Gunship must fly directly over walkGrid===0 river');
  assert.ok(gunship.y >= sim.map.getHeightAtWorld(gunship.x, gunship.z) + 3.5, 'Gunship hovers at hoverHeight 3.8');

  // Ground-only enemy Tank cannot target Gunship; enemy SAM Site CAN target Gunship
  const enemyTank = sim.spawnUnit(1, 'tank', gunship.x + 4, gunship.z);
  const hpBeforeTank = gunship.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(gunship.hp, hpBeforeTank, 'Ground-only Tank (canHitAir: false) must NOT hit flying Gunship');
  enemyTank.hp = 0;

  sim.placeBuilding(1, 'power', 62, 15, { free: true, instant: true });
  const enemySam = sim.placeBuilding(1, 'sam', 64, 15, { free: true, instant: true });
  assert.ok(enemySam, 'Enemy SAM Site must place');
  assert.equal(sim.teams[1].lowPower, false, 'Team 1 power must be online for SAM Site');
  const gunshipNearSam = sim.spawnUnit(0, 'gunship', enemySam.x + 5, enemySam.z);
  const hpBeforeSam = gunshipNearSam.hp;
  let sawMissile = false;
  for (let i = 0; i < 50; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.type === 'missile')) sawMissile = true;
  }
  assert.ok(sawMissile, 'SAM Site must fire missile projectiles');
  assert.ok(gunshipNearSam.hp < hpBeforeSam, 'SAM Site (canHitAir: true) must hit flying Gunship with missiles');

  // Arc-Rocket Droid fires missiles with bonusVsAir & Flamer fires flame with bonusVsDroid
  const rocketDroid = sim.spawnUnit(0, 'rocket', 40, 120);
  const enemyGunship = sim.spawnUnit(1, 'gunship', 45, 120);
  const gunHpBefore = enemyGunship.hp;
  sim.issueAttack([rocketDroid.id], enemyGunship.id);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(enemyGunship.hp < gunHpBefore, 'Arc-Rocket Droid must hit flying Gunship');

  const flamer = sim.spawnUnit(0, 'flamer', 40, 100);
  const enemyInf = sim.spawnUnit(1, 'droid', 44, 100);
  sim.issueAttack([flamer.id], enemyInf.id);
  let sawFlame = false;
  for (let i = 0; i < 20; i++) {
    sim.step(SIM_DT);
    if (sim.projectiles.some((p) => p.type === 'flame')) sawFlame = true;
  }
  assert.ok(sawFlame, 'Thermite Crawler must fire flame projectiles');

  // Purge Droid chem splash reduces crystal density by 4
  const cTile = { tx: 36, tz: 36 };
  const cIdx = cTile.tz * MAP_SIZE + cTile.tx;
  sim.map.walkGrid[cIdx] = 1;
  sim.map.biomes[cIdx] = BIOME.DIRT;
  sim.crystalSim.amount[cIdx] = 50;
  sim.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  const cWorld = sim.map.tileToWorld(cTile.tx, cTile.tz);
  const purge = sim.spawnUnit(0, 'purge', cWorld.x - 3, cWorld.z);
  const targetEnemy = sim.spawnUnit(1, 'droid', cWorld.x, cWorld.z);
  sim.issueAttack([purge.id], targetEnemy.id);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(sim.crystalSim.amount[cIdx] <= 46, `Purge chem splash should reduce crystal density (got ${sim.crystalSim.amount[cIdx]})`);
});

// 19. Building Power Toggle
test('Building power toggle cuts power consumption to 0 and disables firing & healing', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  // Remove starting escort units so only turret can target the test enemy
  sim.units = sim.units.filter((u) => u.type === 'harvester');
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  const turret = sim.placeBuilding(0, 'turret', 15, 63, { free: true, instant: true });
  const depot = sim.placeBuilding(0, 'repairbay', 8, 69, { free: true, instant: true });
  const consumedOnline = sim.teams[0].powerConsumed;

  // Power off turret & depot
  assert.equal(sim.toggleBuildingPower(0, turret.id), true);
  assert.equal(sim.toggleBuildingPower(0, depot.id), true);
  assert.equal(
    sim.teams[0].powerConsumed,
    consumedOnline - Math.abs(BUILDINGS.turret.power) - Math.abs(BUILDINGS.repairbay.power),
    'Powered-off buildings must consume 0 power'
  );

  const enemy = sim.spawnUnit(1, 'droid', turret.x + 5, turret.z);
  const hurtTank = sim.spawnUnit(0, 'tank', depot.x + 2, depot.z);
  hurtTank.hp = 200;
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(enemy.hp, enemy.maxHp, 'Powered-off turret must not fire');
  assert.equal(hurtTank.hp, 200, 'Powered-off repair depot must not heal');

  // Toggle back on
  assert.equal(sim.toggleBuildingPower(0, turret.id), false);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(enemy.hp < enemy.maxHp, 'Re-powered turret resumes firing');
});

// 20. Commander Powers: Recon Sweep & Catalyst Strike
test('Commander Powers: Recon Sweep fog reveal/cooldown & Catalyst Strike beam/damage/Voltaic seeding', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'power', 5, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'power', 5, 69, { free: true, instant: true });
  const radar = sim.placeBuilding(0, 'radar', 14, 69, { free: true, instant: true });
  const tech = sim.placeBuilding(0, 'tech', 14, 71, { free: true, instant: true });
  const superw = sim.placeBuilding(0, 'superweapon', 8, 69, { free: true, instant: true });
  assert.ok(radar && tech && superw);
  assert.equal(sim.teams[0].lowPower, false);

  // Recon Sweep on deep unexplored tile (60, 60) -> world (121, 121)
  assert.equal(sim.fog.isWorldVisible(121, 121), false);
  assert.equal(sim.castPower(0, 'recon_sweep', 121, 121), true);
  assert.equal(sim.teams[0].powerCooldowns.recon_sweep, 35);
  assert.equal(sim.reconZones.length, 1);
  assert.equal(sim.fog.isWorldVisible(121, 121), true, 'Recon Sweep must reveal Fog of War');
  assert.ok(sim.effects.some((e) => e.type === 'recon_ring'), 'Recon Sweep must emit recon_ring FX');
  assert.equal(sim.castPower(0, 'recon_sweep', 121, 121), false, 'Cannot cast while on cooldown');

  // Verify upg_sensors reduces Recon Sweep cooldown to 22s
  sim.teams[0].powerCooldowns.recon_sweep = 0;
  sim.teams[0].research.add('upg_sensors');
  assert.equal(sim.castPower(0, 'recon_sweep', 100, 100), true);
  assert.equal(sim.teams[0].powerCooldowns.recon_sweep, 22, 'upg_sensors reduces Recon cooldown to 22s');

  // Catalyst Strike on cluster of enemies & Voltaic crystals
  const strikeX = 80, strikeZ = 120;
  const vTile = sim.map.worldToTile(strikeX, strikeZ);
  const vIdx = vTile.tz * MAP_SIZE + vTile.tx;
  sim.map.walkGrid[vIdx] = 1;
  sim.map.biomes[vIdx] = BIOME.DIRT;
  sim.crystalSim.amount[vIdx] = 70;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;

  const targetTank = sim.spawnUnit(1, 'tank', strikeX, strikeZ);
  const startTankHp = targetTank.hp;
  assert.equal(sim.castPower(0, 'catalyst_strike', strikeX, strikeZ), true);
  assert.equal(sim.teams[0].powerCooldowns.catalyst_strike, 90);
  assert.ok(sim.effects.some((e) => e.type === 'catalyst_beam'), 'Catalyst Strike must emit catalyst_beam FX');
  assert.ok(targetTank.hp <= startTankHp - 420, `Catalyst Strike must deal 420 AoE damage (remaining ${targetTank.hp})`);
  assert.equal(sim.crystalSim.amount[vIdx], 0, 'Existing Voltaic crystal must detonate on Catalyst Strike');

  // Verify fresh volatile Voltaic crystals were seeded nearby
  let seededVoltaic = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      const idx = (vTile.tz + dz) * MAP_SIZE + (vTile.tx + dx);
      if (sim.crystalSim.variant[idx] === CRYSTAL_VOLTAIC && sim.crystalSim.amount[idx] > 0) {
        seededVoltaic++;
      }
    }
  }
  assert.ok(seededVoltaic >= 1, 'Catalyst Strike must seed volatile Voltaic crystals');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
