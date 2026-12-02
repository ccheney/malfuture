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
  // Clear moisture & crystals for clean controlled comparison
  map.moisture.fill(0.0);
  map.biomes.fill(BIOME.DIRT);
  map.walkGrid.fill(1);
  map.initialCrystals.length = 0;
  map.seepNodes.length = 0;

  // Dry patch at (20, 20), Moist patch at (55, 55)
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

  // Step 1.0 second (before either sprouts) -> moist root density must be ~2.2x dry root density
  for (let i = 0; i < 20; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }

  const dryRoot = cs.roots[20 * MAP_SIZE + 21];
  const moistRoot = cs.roots[55 * MAP_SIZE + 56];
  const ratio = moistRoot / (dryRoot || 1e-6);
  assert.ok(ratio > 2.05 && ratio < 2.35, `Expected ~2.2x moisture ratio, got ${ratio.toFixed(2)}`);

  // Step 2.0 more seconds -> moist neighbor crosses 0.45 and sprouts first
  for (let i = 0; i < 40; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[55 * MAP_SIZE + 56] > 0, 'Moist neighbor should have sprouted');
  assert.equal(cs.amount[20 * MAP_SIZE + 21], 0, 'Dry neighbor should not have sprouted yet at 3.0s');

  // Step 5 more seconds -> dry neighbor also crosses 0.45 and sprouts
  for (let i = 0; i < 100; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[20 * MAP_SIZE + 21] > 0, 'Dry neighbor should sprout after roots > 0.45');

  // Verify buffers, version, semantic rootTexData channels, and concrete/asphalt root suppression
  assert.ok(cs.version > 1, 'CrystalSim.version must increment on rebuildRenderData');
  assert.equal(cs.rootTexData.length, MAP_SIZE * MAP_SIZE * 4);
  assert.equal(cs.instanceData.length, cs.instanceCount * CRYSTAL_INSTANCE_STRIDE);
  assertAllFinite(cs.instanceData, 'crystal.instanceData');

  const virOff = (55 * MAP_SIZE + 56) * 4;
  assert.ok(cs.rootTexData[virOff] > 0, 'Viridian root must pack into R channel');
  assert.equal(cs.rootTexData[virOff + 1], 0, 'Viridian tile must have G === 0');
  assert.equal(cs.rootTexData[virOff + 2], Math.round(0.85 * 255), 'Moisture must pack into B channel');
  assert.equal(cs.rootTexData[virOff + 3], 255, 'rootTexData A channel must be 255');

  // Verify Voltaic packs into G channel and concrete/asphalt stays 0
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

  // Force node tile walkable dirt so it can regrow directly
  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  sim.crystalSim.amount[idx] = 40;
  sim.crystalSim.variant[idx] = CRYSTAL_VOLTAIC;

  const hRes = sim.crystalSim.harvestTile(node.tx, node.tz, 40);
  assert.equal(hRes.harvested, 40);
  assert.equal(hRes.variant, CRYSTAL_VOLTAIC);
  assert.equal(hRes.value, 40 * CRYSTAL_CONFIG.voltaicValue);
  assert.equal(sim.crystalSim.amount[idx], 0);

  // Advance 18.5 seconds (370 ticks) to trigger seep pulse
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

  // Verify explicit refineryId in issueReturnCargo and partial overflow Silos alert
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
  // Team 0 starts with healthy positive power (yard +40, refinery -35 -> +5)
  assert.equal(sim.teams[0].lowPower, false);
  assert.equal(sim.teams[0].powerFactor, 1.0);

  // Invalid placements: out of bounds, out of build radius, overlap existing yard
  assert.equal(sim.canPlaceBuilding(0, 'power', -1, 0), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', 40, 40), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', 11, 66), false);

  // Valid placement on SW concrete near yard (yard is 11..13, 66..68)
  assert.equal(sim.canPlaceBuilding(0, 'power', 8, 66), true);

  // Queue & complete Power Plant at 100% power (6s = 120 ticks)
  assert.equal(sim.queueProduction(0, 'building', 'power'), true);
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, null, 'Should not finish at 5s');
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'Should finish by 6.5s at 100% power');

  const powerBld = sim.placeBuilding(0, 'power', 8, 66);
  assert.ok(powerBld, 'Power plant should place cleanly');
  assert.equal(sim.teams[0].lowPower, false, 'Power plant keeps positive power grid');
  assert.equal(sim.teams[0].powerFactor, 1.0);

  // Place Droid Assembly (requires power) & fabricate Enforcer Droid at 100% power
  const droidbay = sim.placeBuilding(0, 'droidbay', 8, 69);
  assert.ok(droidbay, 'Droid Assembly should place cleanly');
  const prevUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 75; i++) sim.step(SIM_DT); // 3.75s > 3.5s
  const postUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(postUnits, prevUnits + 1, 'Droid Assembly should spawn Enforcer Droid after buildTime');

  // Trigger low power (powerProduced 140 vs consumed 35+20+40+50+60=205) and verify 50% slowdown
  sim.placeBuilding(0, 'factory', 5, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 14, 71, { free: true, instant: true });
  sim.placeBuilding(0, 'obelisk', 10, 62, { free: true, instant: true });
  assert.equal(sim.teams[0].lowPower, true, 'Excess consumption must trigger low power');
  assert.equal(sim.teams[0].powerFactor, 0.5);
  const slowUnitsBefore = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT); // 4.0s (< 7.0s needed under low power)
  assert.equal(sim.units.filter((u) => u.team === 0 && u.type === 'droid').length, slowUnitsBefore, 'Low power must slow droid fabrication');
  for (let i = 0; i < 80; i++) sim.step(SIM_DT); // 8.0s (> 7.0s)
  assert.equal(sim.units.filter((u) => u.team === 0 && u.type === 'droid').length, slowUnitsBefore + 1, 'Droid finishes after 2x buildTime under low power');

  // Test repair & sell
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
  // Create a diagonal barrier at (20,20) and (21,21) -> must NOT cut diagonally from (20,21) to (21,20)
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

  // Nearest walkable fallback when goal is blocked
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

  // Move scout far away -> old tile becomes explored (1), new tile becomes visible (2)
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
  // Place 1 power plant first (insufficient for refinery+tech+obelisk -> tests low-power obelisk offline)
  sim.placeBuilding(0, 'power', 8, 66, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', 8, 69, { free: true, instant: true });
  const obelisk = sim.placeBuilding(0, 'obelisk', 15, 63, { free: true, instant: true });
  assert.ok(obelisk);
  assert.equal(sim.teams[0].lowPower, true, '1 power plant is insufficient for refinery+tech+obelisk');

  const enemyTank = sim.spawnUnit(1, 'tank', obelisk.x + 6, obelisk.z - 6);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(sim.beams.length, 0, 'Obelisk must stay offline during low power');

  // Add second power plant to bring grid online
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

  // Verify attack alert type='attack' and monotonic audioEvents
  sim.damageUnit(friendlyTank, 10);
  assert.equal(friendlyTank.hitFlash, 1.0);
  assert.ok(sim.alerts.some((a) => a.type === 'attack' && a.message === 'UNDER ATTACK!'));
  assert.ok(sim.audioEvents.length <= 64 && sim.audioEvents.some((e) => e.type === 'prism'));
  for (let i = 1; i < sim.audioEvents.length; i++) {
    assert.ok(sim.audioEvents[i].seq > sim.audioEvents[i - 1].seq, 'audioEvents seq must be strictly monotonic');
  }

  // Verify Purge Droid chem does NOT detonate Voltaic crystals, while Tank shell DOES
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

  // Destroy all team 1 buildings -> team 0 wins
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

  // Also give player a power plant so player base stays active during 2400 ticks
  sim.placeBuilding(0, 'power', 8, 66);

  for (let t = 0; t < 2400; t++) {
    sim.step(SIM_DT);
    if (t === 800) {
      // At 40s (inside 50s brutal grace period), AI must not have launched an early solo rush
      const earlyRushers = sim.units.filter(
        (u) => u.team === 1 && u.type !== 'harvester' && Math.hypot(u.x - 134, u.z - 24) > 25
      );
      assert.equal(earlyRushers.length, 0, 'AI must respect opening grace period before rushing');
    }
    if (sim.gameOver) break;
  }

  // Check zero NaNs across all entities and buffers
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

  // Verify AI expanded base, trained units, and harvested credits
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

  // Loaded harvester explosion scatters crystals and damages nearby enemy
  const harv = simA.units.find((u) => u.team === 0 && u.type === 'harvester');
  harv.cargo = 30;
  harv.cargoVariant = CRYSTAL_VOLTAIC;
  const raider = simA.spawnUnit(1, 'scout', harv.x + 1.5, harv.z);
  const raiderHp = raider.hp;
  simA.damageUnit(harv, 9999);
  simA.step(SIM_DT);
  assert.ok(raider.hp < raiderHp, 'Loaded harvester death must blast nearby units');
});

console.log(`\nSummary: ${passed} passed, ${failed} failed.`);
if (failed > 0) process.exit(1);
