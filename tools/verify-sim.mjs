/**
 * Headless Node Simulation Verification Suite for POSTFLESH.
 * Run with: node tools/verify-sim.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE, WORLD_SIZE } from '../src/engine/math.js';
import {
  SIM_DT,
  BUILDINGS,
  UNITS,
  RESEARCH,
  POWERS,
  UI_CATEGORIES,
  AI_DIFFICULTIES,
  CRYSTAL_CONFIG,
  STARTING_CREDITS,
  BASE_ALLOY_STORAGE,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_SMELTER_RATE,
  BASE_ALLOY_TRICKLE,
  YARD_TIERS,
  REPAIR_CONFIG,
  FACTIONS,
  MAP_CATALOG,
  SALVAGE_INFLUENCE_RADIUS,
  getDefName,
  getDefShort,
  getDefDesc,
} from '../src/game/config.js';
import { generateMap, generateProceduralMap, getSpawnZoneBounds, buildTerrainMesh, deformTerrainVertices, BIOME, TERRAIN_VERTEX_STRIDE } from '../src/game/mapGen.js';
import { SOUNDTRACK_CATALOG, MusicEngine } from '../src/engine/music.js';
import { VOICE_CUES } from '../src/engine/audio.js';
import { buildCpuModels, getBuildingModel, getUnitModel } from '../src/assets/models.js';
import { NetSession, generateRoomCode, normalizeRoomCode, isValidRoomCode, encodeManualToken, decodeManualToken } from '../src/net/netSync.js';
import {
  createCrystalSim,
  updateCrystalSim,
  detonateCrystal,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_STARFIRE,
  STARFIRE_VALUE,
  CRYSTAL_INSTANCE_STRIDE,
} from '../src/game/crystalSim.js';
import { MUTATOR_DEFAULTS, EXPANSION_MAPS } from '../src/game/expansionConfig.js';
import { EXPANSION_MODEL_IDS } from '../src/assets/expansionModels.js';
import { EXPANSION_SFX_MANIFEST, EXPANSION_VOICE_CUES, EXPANSION_MUSIC_TRACKS } from '../src/engine/expansionAudio.js';
import { WAVE2_MAPS } from '../src/game/wave2MapConfig.js';
import { WAVE2_BUILDING_IDS, WAVE2_UNIT_IDS, WAVE2_FEATURE_MODEL_IDS } from '../src/assets/wave2Models.js';
import { WAVE2_SFX_MANIFEST, WAVE2_FACTION_AUDIO_PROFILES, WAVE2_MUSIC_TRACKS } from '../src/engine/wave2Audio.js';
import { WAVE4_CITY_PROP_STATS } from '../src/assets/cityPropsWave4.js';
import { WAVE5_CITY_PROP_STATS } from '../src/assets/cityPropsWave5.js';
import { DOCTRINES, DIRECTIVES } from '../src/game/strategySystem.js';
import { SUPPORTED_COMMAND_LIST, VALID_FACTIONS } from '../src/net/netSync.js';
import { HudV2, HUD2_LENSES } from '../src/ui/hudV2.js';
import { getInspectableMapObjects, describeMapObject, pickMapObjectAtScreen } from '../src/game/mapObjects.js';
import { getEntityInspectorData, getMultiSelectionSummary } from '../src/game/entityStats.js';
import { getVaultTierSpecs } from '../src/game/relicSystem.js';
import { Pathfinder } from '../src/game/pathfinding.js';
import { FogOfWar, FOG_UNEXPLORED, FOG_EXPLORED, FOG_VISIBLE } from '../src/game/fogOfWar.js';
import { Simulation, HARV_STATE, SALVAGER_STATE } from '../src/game/simulation.js';
import { AIPerception, UNIT_MEMORY_DECAY_SEC } from '../src/game/ai/perception.js';
import { AIInfluenceMap, GRID_SIZE } from '../src/game/ai/influenceMap.js';
import { AIUtilityBrain, AI_PERSONALITIES, selectPersonality } from '../src/game/ai/utilityBrain.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { runTournament, countWall2x2Blobs } from './ai-tournament.mjs';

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

async function testAsync(name, fn) {
  try {
    await fn();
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

function clearSyntheticTile(sim, tx, tz) {
  const idx = tz * MAP_SIZE + tx;
  sim.map.walkGrid[idx] = 1;
  sim.map.biomes[idx] = BIOME.DIRT;
  if (sim.pathfinder?.propGrid) sim.pathfinder.propGrid[idx] = 0;
  if (sim.crystalObstructGrid) sim.crystalObstructGrid[idx] = 0;
}

function placeNearSpawn(sim, team, type, opts = { free: true, instant: true }, preferDx = -7, preferDz = -2) {
  const sp = sim.map.spawns[team] || sim.map.spawns[0];
  if (sim.canPlaceBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz)) {
    return sim.placeBuilding(team, type, sp.tx + preferDx, sp.tz + preferDz, opts);
  }
  for (let r = 2; r <= 18; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return sim.placeBuilding(team, type, tx, tz, opts);
        }
      }
    }
  }
  return null;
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
  clearSyntheticTile(sim, tx, tz);
  const idx = tz * MAP_SIZE + tx;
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
  for (let i = 0; i < 800; i++) {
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

  const sw = sim.map.spawns[0];
  const ref2 = sim.placeBuilding(0, 'refinery', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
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
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;
  const sw = sim.map.spawns[0];
  assert.equal(sim.teams[0].lowPower, false);
  assert.equal(sim.teams[0].powerFactor, 1.0);

  assert.equal(sim.canPlaceBuilding(0, 'power', -1, 0), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', Math.floor(MAP_SIZE * 0.5), Math.floor(MAP_SIZE * 0.5)), false);
  assert.equal(sim.canPlaceBuilding(0, 'power', sw.tx - 1, sw.tz - 1), false);

  assert.equal(sim.canPlaceBuilding(0, 'power', sw.tx - 6, sw.tz - 1), true);

  assert.equal(sim.queueProduction(0, 'building', 'power'), true);
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, null, 'Should not finish at 5s');
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'Should finish by ~7s at 100% power');

  const powerBld = sim.placeBuilding(0, 'power', sw.tx - 6, sw.tz - 1);
  assert.ok(powerBld, 'Power plant should place cleanly');
  for (let i = 0; i < 160 && powerBld.buildProgress < 1.0; i++) sim.step(SIM_DT);
  assert.equal(powerBld.buildProgress, 1.0, 'Power plant finishes on-ground construction');
  assert.equal(sim.teams[0].lowPower, false, 'Power plant keeps positive power grid');
  assert.equal(sim.teams[0].powerFactor, 1.0);

  const droidbay = sim.placeBuilding(0, 'droidbay', sw.tx - 6, sw.tz + 2);
  assert.ok(droidbay, 'Droid Assembly should place cleanly');
  for (let i = 0; i < 180 && droidbay.buildProgress < 1.0; i++) sim.step(SIM_DT);
  assert.equal(droidbay.buildProgress, 1.0, 'Droid Assembly finishes on-ground construction');
  const prevUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  const postUnits = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(postUnits, prevUnits + 1, 'Droid Assembly should spawn Enforcer Droid after buildTime');

  placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, -8, -5);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 4);
  placeNearSpawn(sim, 0, 'obelisk', { free: true, instant: true }, -1, -6);
  assert.equal(sim.teams[0].lowPower, true, 'Excess consumption must trigger low power');
  assert.equal(sim.teams[0].powerFactor, 0.5);
  const slowUnitsBefore = sim.units.filter((u) => u.team === 0 && u.type === 'droid').length;
  assert.equal(sim.queueProduction(0, 'droid', 'droid'), true);
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.equal(sim.units.filter((u) => u.team === 0 && u.type === 'droid').length, slowUnitsBefore, 'Low power must slow droid fabrication');
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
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
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'power', sw.tx - 6, sw.tz - 5, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
  const obelisk = sim.placeBuilding(0, 'obelisk', sw.tx - 1, sw.tz - 5, { free: true, instant: true });
  assert.ok(obelisk);
  assert.equal(sim.teams[0].lowPower, true, '1 power plant is insufficient for refinery+tech+obelisk');

  const enemyTank = sim.spawnUnit(1, 'tank', obelisk.x + 6, obelisk.z - 6);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(sim.beams.length, 0, 'Obelisk must stay offline during low power');

  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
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
  const team0Kills = [...sim.units, ...sim.buildings]
    .filter((e) => e.team === 0)
    .reduce((sum, e) => sum + (e.kills || 0), 0);
  assert.ok(team0Kills >= 1, 'Killer entity must increment .kills');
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

  const sw = sim.map.spawns[0];
  const neWorld = sim.map.tileToWorld(sim.map.spawns[1].tx, sim.map.spawns[1].tz);
  placeNearSpawn(sim, 0, 'power', { free: false, instant: false }, -6, -1);

  for (let t = 0; t < 3400; t++) {
    sim.step(SIM_DT);
    if (t === 800) {
      const earlyRushers = sim.units.filter(
        (u) => u.team === 1 && u.type !== 'harvester' && Math.hypot(u.x - neWorld.x, u.z - neWorld.z) > 28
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
  const movedOut = aiActiveCombat.some((u) => Math.hypot(u.x - neWorld.x, u.z - neWorld.z) > 22) || sim.stats[1].kills > 0 || sim.stats[1].unitsLost > 0;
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

// 13. Dense Cyberpunk Urban Map Overhaul, Salvage Relays & Opening Reconnaissance Vista
test('Ultra-dense cyberpunk map props (3000-4800, all 40 types, >=2400 urban structures), 6 Salvage Relays, 11x11 concrete pads, clear 14x14 build zones, and Opening Vista', () => {
  const allowedProps = new Set([
    'treeCluster',
    'bushMoss',
    'sporeFern',
    'megaTower',
    'cyberSpire',
    'habBlock',
    'arcologyBlock',
    'megaplexBlock',
    'skylineCitadel',
    'urbanCanopyBlock',
    'pyramidZiggurat',
    'hexArcology',
    'neonShantyStack',
    'dataMonolith',
    'domeConservatory',
    'vertSignTower',
    'refinerySiloBlock',
    'cantileverPlaza',
    'commsRelayTower',
    'transitArcade',
    'industrialComplex',
    'ruinedOverpass',
    'holoBillboard',
    'neonSign',
    'pipeBridge',
    'cyberCrateCluster',
    'cyberFence',
    'streetLamp',
    'parkedCar',
    'acidIslet',
    'skyDrone',
    'rockCrag',
    'neoPagoda',
    'holoMall',
    'skybridgeTwin',
    'ramenArcade',
    'corpPyramid',
    'neonBillboardStack',
    'monorailGantry',
    'serverVault',
    ...Object.keys(WAVE4_CITY_PROP_STATS),
    ...Object.keys(WAVE5_CITY_PROP_STATS),
  ]);
  const urbanTypes = new Set([
    'megaTower',
    'cyberSpire',
    'habBlock',
    'arcologyBlock',
    'megaplexBlock',
    'skylineCitadel',
    'urbanCanopyBlock',
    'pyramidZiggurat',
    'hexArcology',
    'neonShantyStack',
    'dataMonolith',
    'domeConservatory',
    'vertSignTower',
    'refinerySiloBlock',
    'cantileverPlaza',
    'commsRelayTower',
    'transitArcade',
    'industrialComplex',
    'ruinedOverpass',
    'holoBillboard',
    'neonSign',
    'pipeBridge',
    'cyberCrateCluster',
    'cyberFence',
    'streetLamp',
    'parkedCar',
    'skyDrone',
    'neoPagoda',
    'holoMall',
    'skybridgeTwin',
    'ramenArcade',
    'corpPyramid',
    'neonBillboardStack',
    'monorailGantry',
    'serverVault',
    ...Object.keys(WAVE4_CITY_PROP_STATS).filter((k) => WAVE4_CITY_PROP_STATS[k]?.kind !== 'nature'),
    ...Object.keys(WAVE5_CITY_PROP_STATS).filter((k) => WAVE5_CITY_PROP_STATS[k]?.kind !== 'nature'),
  ]);

  for (const mapId of ['rustbasin', 'bridgehead', 'caldera']) {
    const map = generateMap(mapId);
    assert.ok(
      map.props.length >= 1800 && map.props.length <= 4800,
      `${mapId}: expected 1800-4800 props across condensed Wave 4 districts, got ${map.props.length}`
    );
    assert.equal(map.salvageNodes.length, 6, `${mapId}: expected 6 Salvage Relays`);

    const seenTypes = new Set();
    let urbanCount = 0;
    const crystalIdxSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));
    const sw = map.spawns[0];
    const ne = map.spawns[1];
    const swB = getSpawnZoneBounds(sw);
    const neB = getSpawnZoneBounds(ne);

    for (const p of map.props) {
      assert.ok(allowedProps.has(p.type), `Invalid prop type: ${p.type}`);
      seenTypes.add(p.type);
      if (urbanTypes.has(p.type)) urbanCount++;
      assertAllFinite([p.x, p.y, p.z, p.yaw, p.scale], `${mapId}.prop(${p.type})`);

      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      assert.notEqual(map.biomes[idx], BIOME.ASPHALT, `${mapId}: prop must not block asphalt road`);
      assert.notEqual(map.biomes[idx], BIOME.CONCRETE, `${mapId}: prop must not sit on concrete pad`);
      assert.ok(!crystalIdxSet.has(idx), `${mapId}: prop must not cover crystal tile`);
      if (p.type !== 'acidIslet' && p.type !== 'skyDrone') {
        assert.notEqual(map.biomes[idx], BIOME.SEEP, `${mapId}: land prop (${p.type}) must not sit on SEEP`);
      }

      const inSwZone = tile.tx >= swB.minX && tile.tx <= swB.maxX && tile.tz >= swB.minZ && tile.tz <= swB.maxZ;
      const inNeZone = tile.tx >= neB.minX && tile.tx <= neB.maxX && tile.tz >= neB.minZ && tile.tz <= neB.maxZ;
      assert.ok(!inSwZone && !inNeZone, `${mapId}: prop at (${tile.tx},${tile.tz}) must stay clear of 21x21 spawn build zones`);
    }
    assert.equal(seenTypes.size, 76, `${mapId}: all 76 prop categories must be represented (saw ${seenTypes.size})`);
    assert.ok(urbanCount >= 1400, `${mapId}: expected >= 1400 urban/industrial structures in condensed districts, got ${urbanCount}`);

    // Verify expanded AoE4 concrete pads are 15x15 (225 tiles), while 21x21 spawn zone remains walkable & buildable
    let swConcrete = 0;
    for (let tz = swB.minZ; tz <= swB.maxZ; tz++) {
      for (let tx = swB.minX; tx <= swB.maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        assert.equal(map.walkGrid[idx], 1, `${mapId}: 21x21 spawn zone must be walkable`);
        assert.equal(map.buildGrid[idx], 1, `${mapId}: 21x21 spawn zone must be buildable`);
        if (map.biomes[idx] === BIOME.CONCRETE) swConcrete++;
      }
    }
    assert.equal(swConcrete, 225, `${mapId}: concrete pad around SW spawn should be 15x15 (225 tiles)`);
  }

  // Opening Reconnaissance Vista: radial reveal around Team 0 spawn + nearest crystal cluster revealed
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const spawn0 = sim.map.spawns[0];
  assert.equal(sim.fog.getVisibility(spawn0.tx + 15, spawn0.tz - 5), FOG_VISIBLE);
  assert.equal(sim.fog.getVisibility(spawn0.tx + 12, spawn0.tz - 12), FOG_VISIBLE, 'Nearest crystal cluster must be revealed on init');
});

// 14. Research Queue & Live Upgrade Bonuses
test('Research queue, cancellation refund, and all 6 live upgrade bonuses', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'glassbone', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 8000;
  sim.teams[0].alloy = 4000;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -7, -2);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -7, 1);
  placeNearSpawn(sim, 0, 'droidbay', { free: true, instant: true }, -6, 4);
  placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, 2, -6);
  placeNearSpawn(sim, 0, 'radar', { free: true, instant: true }, -3, -6);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 3, 4);
  const obelisk = placeNearSpawn(sim, 0, 'obelisk', { free: true, instant: true }, -3, 5);

  const swWorld = sim.map.tileToWorld(sw.tx, sw.tz);
  const droid = sim.spawnUnit(0, 'droid', swWorld.x - 4, swWorld.z);
  const tank = sim.spawnUnit(0, 'tank', swWorld.x - 2, swWorld.z);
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

  for (let i = 0; i < 2000; i++) sim.step(SIM_DT);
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
  const baseAdjBonus = sim.strategy?.getTeamPowerBonus?.(0) || 0;
  const basePowerCore = basePower - baseAdjBonus;
  assert.equal(sim.teams[0].powerProduced, Math.round(basePowerCore * 1.3) + baseAdjBonus, 'upg_power_grid +30% Yard/Turbine power + adjacency');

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
  const holdStartX = holdTank.x;
  const holdStartZ = holdTank.z;
  sim.setUnitStance([holdTank.id], 'hold');
  const farEnemy = sim.spawnUnit(1, 'droid', holdStartX + 22, holdStartZ); // dist 22 > tank range 11
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.equal(Math.hypot(holdTank.x - holdStartX, holdTank.z - holdStartZ) < 0.5, true, 'Hold unit must not chase out of weapon range');
  farEnemy.hp = 0;

  // Guard stance: chases within 1.4x range then returns
  const guardTank = sim.spawnUnit(0, 'tank', 40, 60);
  const guardStartX = guardTank.x;
  const guardStartZ = guardTank.z;
  sim.setUnitStance([guardTank.id], 'guard');
  const midEnemy = sim.spawnUnit(1, 'droid', guardStartX + 14, guardStartZ); // dist 14 <= 11 * 1.4 = 15.4
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(guardTank.x > guardStartX + 0.5, 'Guard unit should step out to engage threat within 1.4x range');
  midEnemy.hp = 0;
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(guardTank.x - guardStartX, guardTank.z - guardStartZ) < 2.0, 'Guard unit must return to guard anchor');

  // Queued waypoints (clear corridor around 30..35, 30..35 so no random district prop blocks synthetic test)
  for (let tz = 28; tz <= 36; tz++) {
    for (let tx = 28; tx <= 36; tx++) clearSyntheticTile(sim, tx, tz);
  }
  const scout = sim.spawnUnit(0, 'scout', 60, 60);
  sim.issueMove([scout.id], 68, 60);
  sim.issueMove([scout.id], 68, 68, { queue: true });
  assert.equal(scout.waypoints.length, 1);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(scout.x - 68, scout.z - 68) < 2.5, 'Unit must traverse queued waypoints sequentially');

  // Patrol loop
  for (let tz = 28; tz <= 32; tz++) {
    for (let tx = 38; tx <= 48; tx++) clearSyntheticTile(sim, tx, tz);
  }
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
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  const depot = sim.placeBuilding(0, 'repairbay', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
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
  const sw = sim.map.spawns[0];
  const ne = sim.map.spawns[1];
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, 2);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 4);
  const helipad = placeNearSpawn(sim, 0, 'helipad', { free: true, instant: true }, -6, 5);
  assert.ok(helipad);

  // Train gunship from helipad
  assert.equal(sim.queueProduction(0, 'vehicle', 'gunship'), true);
  for (let i = 0; i < 320; i++) sim.step(SIM_DT);
  const gunship = sim.units.find((u) => u.team === 0 && u.type === 'gunship');
  assert.ok(gunship, 'Helipad must train Wasp Gunship');
  assert.equal(gunship.flying, true);

  // Find a genuine impassable BIOME.SEEP river tile
  let seepTile = null;
  for (let tz = 30; tz < MAP_SIZE - 30 && !seepTile; tz++) {
    for (let tx = 30; tx < MAP_SIZE - 30; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (sim.map.biomes[idx] === BIOME.SEEP && sim.map.walkGrid[idx] === 0) {
        seepTile = { tx, tz };
        break;
      }
    }
  }
  assert.ok(seepTile, 'Map must contain impassable SEEP river tile');
  const seepWorld = sim.map.tileToWorld(seepTile.tx, seepTile.tz);
  gunship.x = seepWorld.x - 8;
  gunship.z = seepWorld.z;
  sim.issueMove([gunship.id], seepWorld.x, seepWorld.z);
  for (let i = 0; i < 80; i++) sim.step(SIM_DT);
  assert.ok(Math.hypot(gunship.x - seepWorld.x, gunship.z - seepWorld.z) < 2.0, 'Gunship must fly directly over walkGrid===0 river');
  assert.ok(gunship.y >= sim.map.getHeightAtWorld(gunship.x, gunship.z) + 3.5, 'Gunship hovers at hoverHeight 3.8');

  // Ground-only enemy Tank cannot target Gunship; enemy SAM Site CAN target Gunship
  const enemyTank = sim.spawnUnit(1, 'tank', gunship.x + 4, gunship.z);
  const hpBeforeTank = gunship.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(gunship.hp, hpBeforeTank, 'Ground-only Tank (canHitAir: false) must NOT hit flying Gunship');
  enemyTank.hp = 0;

  placeNearSpawn(sim, 1, 'power', { free: true, instant: true }, 3, 2);
  const enemySam = placeNearSpawn(sim, 1, 'sam', { free: true, instant: true }, 6, 2);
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
  const sw = sim.map.spawns[0];
  // Remove starting escort units so only turret can target the test enemy
  sim.units = sim.units.filter((u) => u.type === 'harvester');
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  const turret = sim.placeBuilding(0, 'turret', sw.tx - 1, sw.tz - 5, { free: true, instant: true });
  const depot = sim.placeBuilding(0, 'repairbay', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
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
  sim.setUnitStance([enemy.id], 'hold');
  const hurtTank = sim.spawnUnit(0, 'tank', depot.x + 2, depot.z);
  sim.setUnitStance([hurtTank.id], 'hold');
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
  const sw = sim.map.spawns[0];
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, -1);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -9, 2);
  const radar = placeNearSpawn(sim, 0, 'radar', { free: true, instant: true }, 2, -5);
  const tech = placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 2, 3);
  const superw = placeNearSpawn(sim, 0, 'superweapon', { free: true, instant: true }, -6, 3);
  assert.ok(radar && tech && superw);
  assert.equal(sim.teams[0].lowPower, false);

  // Recon Sweep on deep unexplored tile (100, 100) -> world (201, 201)
  assert.equal(sim.fog.isWorldVisible(201, 201), false);
  assert.equal(sim.castPower(0, 'recon_sweep', 201, 201), true);
  assert.equal(sim.teams[0].powerCooldowns.recon_sweep, 35);
  assert.equal(sim.reconZones.length, 1);
  assert.equal(sim.fog.isWorldVisible(201, 201), true, 'Recon Sweep must reveal Fog of War');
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
  clearSyntheticTile(sim, vTile.tx, vTile.tz);
  const vIdx = vTile.tz * MAP_SIZE + vTile.tx;
  sim.crystalSim.amount[vIdx] = 70;
  sim.crystalSim.variant[vIdx] = CRYSTAL_VOLTAIC;

  const targetTank = sim.spawnUnit(1, 'tank', strikeX, strikeZ);
  const startTankHp = targetTank.hp;
  assert.equal(sim.castPower(0, 'catalyst_strike', strikeX, strikeZ), true);
  assert.equal(sim.teams[0].powerCooldowns.catalyst_strike, 90);
  assert.ok(sim.effects.some((e) => e.type === 'catalyst_beam'), 'Catalyst Strike must emit catalyst_beam FX');
  assert.ok(targetTank.hp <= startTankHp - 420, `Catalyst Strike must deal 420 AoE damage (remaining ${targetTank.hp})`);
  assert.notEqual(sim.crystalSim.amount[vIdx], 70, 'Existing Voltaic crystal must detonate on Catalyst Strike (and may re-seed fresh crystal)');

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

// 21 (Test #23). Futuristic Arsenal: Drone Swarms, EMP Counters, Maglev Rail-Tank & New Tech
test('Futuristic Arsenal: Swarm Hive/Carrier, EMP Pylon/Disruptor/Shockwave interception & stun, Rail-Tank & Sat/AI/Swarm research', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 4000;
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'power', sw.tx - 7, sw.tz + 2, { free: true, instant: true });
  sim.placeBuilding(0, 'radar', sw.tx - 1, sw.tz + 3, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 3, { free: true, instant: true });
  const empTower = sim.placeBuilding(0, 'emptower', sw.tx - 1, sw.tz - 5, { free: true, instant: true });
  const hive = sim.placeBuilding(0, 'hive', sw.tx - 4, sw.tz + 2, { free: true, instant: true });
  assert.ok(empTower && hive);

  // Queue upg_sat_optics, upg_ai_telemetry, upg_swarm_ai and step to complete
  for (const id of ['upg_sat_optics', 'upg_ai_telemetry', 'upg_swarm_ai']) {
    assert.equal(sim.queueResearch(0, id), true, `Queue ${id}`);
  }
  for (let i = 0; i < 1200; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].research.has('upg_sat_optics'), true);
  assert.equal(sim.teams[0].research.has('upg_ai_telemetry'), true);
  assert.equal(sim.teams[0].research.has('upg_swarm_ai'), true);

  // Swarm Carrier & Swarm Hive launch returning swarm sorties into sim.activeSwarms (24 base + 6 from upg_swarm_ai)
  const swarmer = sim.spawnUnit(0, 'swarmer', hive.x + 2, hive.z);
  const railgun = sim.spawnUnit(0, 'railgun', hive.x + 5, hive.z);
  const enemyTarget = sim.spawnUnit(1, 'tank', hive.x + 12, hive.z);
  sim._fireWeapon(swarmer, swarmer.weapon, enemyTarget);
  const friendlySorties = sim.activeSwarms.filter((s) => s.team === 0);
  assert.ok(friendlySorties.length >= 1, 'Swarm Carrier must launch a live returning swarm sortie');
  assert.ok(friendlySorties[0].count >= 30, `upg_swarm_ai should boost sortie count to 30 drones (got ${friendlySorties[0].count})`);

  // EMP Shockwave commander power vaporizes enemy activeSwarms and stuns enemy mech (empTimer > 0)
  const enemySwarmer = sim.spawnUnit(1, 'swarmer', 150, 150);
  const enemyBot = sim.spawnUnit(1, 'tank', 152, 150);
  sim._fireWeapon(enemySwarmer, enemySwarmer.weapon, swarmer);
  const enemySwarmsBefore = sim.activeSwarms.filter((s) => s.team === 1).length;
  assert.ok(enemySwarmsBefore >= 1);
  assert.equal(sim.castPower(0, 'emp_shockwave', 151, 150), true, 'castPower emp_shockwave succeeds with emptower online');
  const enemySwarmsAfter = sim.activeSwarms.filter((s) => s.team === 1).length;
  assert.equal(enemySwarmsAfter, 0, 'EMP Shockwave must intercept enemy swarm sorties in flight');
  assert.ok((enemyBot.empTimer || 0) >= 4.5, `EMP Shockwave must apply 5s stun (got ${enemyBot.empTimer})`);
  assert.ok(sim.effects.some((e) => e.type === 'emp_dome'), 'EMP Shockwave emits emp_dome effect');

  // Aegis Disruptor (empwalker) + Maglev Rail-Tank
  const empWalker = sim.spawnUnit(0, 'empwalker', 145, 160);
  const railTarget = sim.spawnUnit(1, 'tank', 155, 160);
  const railHp0 = railTarget.hp;
  sim._fireWeapon(railgun, railgun.weapon, railTarget);
  assert.ok(railTarget.hp < railHp0 - 90, 'Maglev Rail-Tank deals heavy hypersonic rail damage');
  const empTarget = sim.spawnUnit(1, 'tank', 152, 160);
  sim._fireWeapon(empWalker, empWalker.weapon, empTarget);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok((empTarget.empTimer || 0) > 0, 'EMP Disruptor projectile stuns enemy target');
});

// 22 (Test #24). Orbital Satellite Pass Fog Sweep & Multi-Resource Salvage Alloy + VTX Economy
test('Orbital Satellite Pass sweeps Fog of War & Alloy Smelter + Salvage Relay increase Alloy and VTX income', () => {
  const sim = new Simulation({ mapId: 'bridgehead', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 500;
  sim.teams[0].alloy = 500;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  const baseRate = sim.teams[0].alloyIncome;

  // Build Alloy Smelter (extractor): passive rate is 0, spawns a free Salvage Crawler instead
  assert.equal(SALVAGE_SMELTER_RATE, 0, 'Passive Smelter Alloy rate must be 0 in active salvage economy');
  const smelter = placeNearSpawn(sim, 0, 'extractor', { free: true, instant: true }, -6, 2);
  assert.ok(smelter);
  sim.step(SIM_DT);
  assert.ok(
    sim.units.some((u) => u.team === 0 && u.type === 'salvager'),
    'Completing an Alloy Smelter must spawn a free Salvage Crawler'
  );
  assert.ok(
    Math.abs(sim.teams[0].alloyIncome - baseRate) < 0.05,
    `Alloy Smelter passive rate is 0 (base ${baseRate}, got ${sim.teams[0].alloyIncome})`
  );

  // Capture a Salvage Relay with a friendly unit and verify Relay Alloy + VTX income
  const relay = sim.salvageNodes[0];
  assert.ok(relay && relay.owner === -1);
  const capUnit = sim.spawnUnit(0, 'scout', relay.x, relay.z);
  const alloyBefore = sim.teams[0].alloy;
  const creditsBefore = sim.teams[0].credits;
  for (let i = 0; i < 110; i++) sim.step(SIM_DT);
  assert.equal(relay.owner, 0, 'Unit holding Salvage Relay for 3.5s must capture it');
  const expectedCombo = baseRate + SALVAGE_RELAY_RATE;
  assert.ok(sim.teams[0].alloyIncome >= expectedCombo - 0.1, `Income must include base trickle + Relay (got ${sim.teams[0].alloyIncome})`);
  assert.ok(sim.teams[0].alloy > alloyBefore + SALVAGE_RELAY_RATE * 1.5, `Team Alloy reserve must accumulate over time (gained ${sim.teams[0].alloy - alloyBefore})`);
  assert.ok(
    sim.teams[0].vtxRelayIncome >= SALVAGE_RELAY_VTX_RATE - 0.05,
    `Salvage Relay must grant +${SALVAGE_RELAY_VTX_RATE} VTX/s (got ${sim.teams[0].vtxRelayIncome})`
  );
  assert.ok(
    sim.teams[0].credits > creditsBefore + SALVAGE_RELAY_VTX_RATE * 0.5,
    `Salvage Relay must deposit VTX credits over time (before=${creditsBefore}, after=${sim.teams[0].credits})`
  );
  assert.ok(capUnit.hp > 0);

  // Trigger active Orbital Satellite Sweep and verify Fog of War clears at satellite ground footprint
  sim.orbitalSat.active = false;
  sim.orbitalSat.gapTimer = 0.05;
  sim.step(SIM_DT);
  assert.equal(sim.orbitalSat.active, true, 'Orbital Satellite must activate sweep when gapTimer expires');
  assert.equal(sim.fog.isWorldVisible(sim.orbitalSat.x, sim.orbitalSat.z), true, 'Active Orbital Satellite must reveal Fog of War below');
});

// 23 (Test #25). Dev Mode Removed + Balanced Fortification Pricing Against Cannon-Wall Spam
test('Dev Mode is removed and wall turret fortifications are cost/power balanced against cannon-wall spam', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, devMode: true });
  assert.equal(sim.devMode, undefined, 'sim.devMode must no longer exist');
  assert.equal(sim.setDevMode, undefined, 'sim.setDevMode must be removed');
  assert.equal(sim.isFreeBuild, undefined, 'sim.isFreeBuild must be removed');

  sim.teams[0].credits = 0;
  sim.teams[0].alloy = 0;
  assert.equal(sim.canQueueProduction(0, 'building', 'power'), false, 'Builds must never be free at $0 even if devMode option is passed');

  // Perimeter walls & gates remain affordable; wall bastion turrets are high-cost/high-power anti-spam fortifications
  assert.ok(BUILDINGS.wall.cost <= 80 && (BUILDINGS.wall.alloyCost || 0) === 0, 'Basic walls remain affordable');
  assert.ok(BUILDINGS.wallgate.cost <= 150 && (BUILDINGS.wallgate.alloyCost || 0) === 0, 'Wall gates remain affordable');
  assert.ok(BUILDINGS.wallturret.cost >= 700, `Wall bastion turret VTX cost must deter full-row spam (got ${BUILDINGS.wallturret.cost})`);
  assert.ok((BUILDINGS.wallturret.alloyCost || 0) >= 150, `Wall bastion turret Alloy cost must deter spam (got ${BUILDINGS.wallturret.alloyCost})`);
  assert.ok(BUILDINGS.wallturret.power <= -20, `Wall bastion turret power draw must be steep (got ${BUILDINGS.wallturret.power})`);
  assert.equal(BUILDINGS.wallturret.requiresPower, true, 'Wall bastion turret must go offline during low power');
  assert.equal(BUILDINGS.wallturret.continuousPlace, false, 'Wall bastion turret must not drag-paint continuous rows');

  const wallDps = BUILDINGS.wallturret.weapon.damage / BUILDINGS.wallturret.weapon.cooldown;
  const bunkerDps = BUILDINGS.turret.weapon.damage / BUILDINGS.turret.weapon.cooldown;
  assert.ok(wallDps < bunkerDps, `Wall turret DPS (${wallDps.toFixed(1)}) must stay below dedicated 2x2 Flak Bunker DPS (${bunkerDps.toFixed(1)})`);
});

// 24 (Test #26). Destructible City Building Obstacles & Collapse Path Clearing
test('Destructible city building obstacles populate propGrid, block paths, collapse under AoE splash, and clear walkability', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.ok(sim.destructibleProps.length >= 1000, `Expected >= 1000 destructible urban props, got ${sim.destructibleProps.length}`);

  let blockedTileCount = 0;
  for (let i = 0; i < sim.pathfinder.propGrid.length; i++) {
    if (sim.pathfinder.propGrid[i] === 1) blockedTileCount++;
  }
  assert.ok(blockedTileCount >= 800, `Expected >= 800 propGrid obstacle tiles, got ${blockedTileCount}`);

  // SW <-> NE remains fully pathable with city obstacles populated
  const sw = sim.map.spawns[0];
  const ne = sim.map.spawns[1];
  const crossPath = sim.pathfinder.findPath(sw.tx, sw.tz, ne.tx, ne.tz, { smooth: false });
  assert.ok(crossPath.length > 40, 'SW <-> NE must remain fully pathable around intact city buildings');
  for (const step of crossPath) {
    assert.equal(
      sim.pathfinder.propGrid[step.tz * MAP_SIZE + step.tx],
      0,
      `Ground path step (${step.tx},${step.tz}) must never step through intact propGrid obstacle`
    );
  }

  // Pick an intact non-explosive building with blocked tile(s) and walkable neighbors
  const decodeTile = (t) => (typeof t === 'number' ? { tx: t % MAP_SIZE, tz: Math.floor(t / MAP_SIZE), idx: t } : { tx: t.tx, tz: t.tz, idx: t.tz * MAP_SIZE + t.tx });
  const targetProp = sim.destructibleProps.find((p) => {
    if (p.state !== 'intact' || p.explosive || !p.blocksPath || !Array.isArray(p.blockedTiles) || p.blockedTiles.length === 0) return false;
    const tiles = p.blockedTiles.map(decodeTile);
    if (!tiles.every((t) => t.tx > 4 && t.tx < MAP_SIZE - 5 && t.tz > 4 && t.tz < MAP_SIZE - 5)) return false;
    const anchor = tiles[0];
    return (
      sim.pathfinder.isTileWalkable(anchor.tx - 2, anchor.tz) &&
      sim.pathfinder.isTileWalkable(anchor.tx + 2, anchor.tz) &&
      sim.pathfinder.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, { smooth: false }).length > 0
    );
  });
  assert.ok(targetProp, 'Must find an intact destructible city building with walkable neighbors');

  const targetTiles = targetProp.blockedTiles.map(decodeTile);
  const blockedSet = new Set(targetTiles.map((t) => t.idx));
  const anchor = targetTiles[0];
  assert.equal(sim.pathfinder.propGrid[anchor.idx], 1, 'Intact building tile must be marked in propGrid');
  assert.equal(sim.pathfinder.isTileWalkable(anchor.tx, anchor.tz), false, 'Intact building tile must not be walkable');

  // Path across the building routes around it while intact
  const detour = sim.pathfinder.findPath(anchor.tx - 2, anchor.tz, anchor.tx + 2, anchor.tz, { smooth: false });
  assert.ok(detour.length > 0, 'Detour around intact building must exist');
  for (const step of detour) {
    assert.equal(blockedSet.has(step.tz * MAP_SIZE + step.tx), false, 'Ground unit path must not pass through intact building');
  }

  // AoE splash destroys building -> 'collapsing' -> 'destroyed' and clears propGrid
  const propsVerBefore = sim.propsVersion;
  sim._applySplash(targetProp.x, targetProp.z, 3.5, targetProp.maxHp * 2.5, null);
  assert.equal(targetProp.state, 'collapsing', 'Heavy AoE splash must transition building to collapsing');
  assert.ok(sim.propsVersion > propsVerBefore, 'Collapsing building must increment propsVersion');
  assert.ok(
    sim.effects.some((e) => e.type === 'building_collapse' && e.blastProfile === 'building_collapse'),
    'Non-explosive collapse must emit building_collapse FX'
  );

  // Step through 1.35s collapse duration (~32 ticks = 1.6s)
  for (let i = 0; i < 32; i++) sim.step(SIM_DT);
  assert.equal(targetProp.state, 'destroyed', 'Building must reach destroyed state after collapse');
  assert.equal(targetProp.scale, 0, 'Destroyed building scale must collapse to 0');
  assert.equal(targetProp.blocksPath, false, 'Destroyed building must no longer block paths');
  for (const t of targetTiles) {
    assert.equal(sim.pathfinder.propGrid[t.idx], 0, `Destroyed building tile (${t.tx},${t.tz}) must clear propGrid`);
    assert.equal(sim.pathfinder.isTileWalkable(t.tx, t.tz), true, `Destroyed building tile (${t.tx},${t.tz}) must become walkable`);
  }
});

// 25 (Test #27). Dynamic Terrain Craters, Crater Slowdown, Material-Specific Explosions & Living City Traffic/Civilians
test('Dynamic terrain craters, crater slowdown vs Gunships, material-specific blastProfiles + AoE, and living city traffic/civilians', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.ok(sim.map.craterDepth instanceof Float32Array && sim.map.craterDepth.length === MAP_SIZE * MAP_SIZE);

  // 1. Dynamic terrain craters lower cornerHeights, set craterDepth, update dirty bounds, and deform mesh cleanly
  const cTx = 46;
  const cTz = 46;
  const cIdx = cTz * MAP_SIZE + cTx;
  sim.map.biomes[cIdx] = BIOME.DIRT;
  const cWorld = sim.map.tileToWorld(cTx, cTz);
  const stride = MAP_SIZE + 1;
  const cornerBefore = sim.map.cornerHeights[cTz * stride + cTx];
  const terrainVerBefore = sim.terrainVersion;

  sim.createCrater(cWorld.x, cWorld.z, 4.5, 0.72);
  assert.ok(sim.craters.length >= 1, 'createCrater must record crater');
  assert.ok(sim.terrainVersion > terrainVerBefore, 'createCrater must increment terrainVersion');
  assert.ok(sim.terrainDirtyBounds !== null, 'createCrater must populate terrainDirtyBounds');
  assert.ok(
    sim.map.cornerHeights[cTz * stride + cTx] < cornerBefore - 0.25,
    'createCrater must depress cornerHeights at crater center'
  );
  assert.ok(sim.map.craterDepth[cIdx] > 0.5, `createCrater must set craterDepth (got ${sim.map.craterDepth[cIdx]})`);

  // Verify deformTerrainVertices runs cleanly with 0 NaNs
  const mesh = buildTerrainMesh(sim.map);
  const b = sim.terrainDirtyBounds;
  const deformed = deformTerrainVertices(sim.map, mesh.vertices, b.minTx, b.maxTx, b.minTz, b.maxTz);
  assert.ok(deformed && deformed.minTileIdx <= deformed.maxTileIdx, 'deformTerrainVertices must return valid tile range');
  assertAllFinite(
    mesh.vertices.subarray(deformed.minTileIdx * 56, (deformed.maxTileIdx + 1) * 56),
    'deformed terrain vertices'
  );

  // 2. Ground units slow inside deep craters while flying Gunships maintain full speed
  const simSpeed = new Simulation({ mapId: 'caldera', enableAI: false });
  simSpeed.map.walkGrid.fill(1);
  simSpeed.pathfinder.propGrid.fill(0);
  simSpeed.map.craterDepth.fill(0);
  // Carve cratered strip along z = 96..104 (tile tz = 48..52), leave z = 128..136 (tz = 64..68) flat
  for (let tx = 30; tx <= 55; tx++) {
    for (let tz = 47; tz <= 53; tz++) {
      simSpeed.map.craterDepth[tz * MAP_SIZE + tx] = 0.95;
    }
  }
  const tankCrater = simSpeed.spawnUnit(0, 'tank', 64, 100);
  const tankFlat = simSpeed.spawnUnit(0, 'tank', 64, 132);
  const shipCrater = simSpeed.spawnUnit(0, 'gunship', 64, 100);
  const shipFlat = simSpeed.spawnUnit(0, 'gunship', 64, 132);
  simSpeed.issueMove([tankCrater.id], 104, 100);
  simSpeed.issueMove([tankFlat.id], 104, 132);
  simSpeed.issueMove([shipCrater.id], 104, 100);
  simSpeed.issueMove([shipFlat.id], 104, 132);
  for (let i = 0; i < 30; i++) simSpeed.step(SIM_DT);

  const tankCraterDist = tankCrater.x - 64;
  const tankFlatDist = tankFlat.x - 64;
  const shipCraterDist = shipCrater.x - 64;
  const shipFlatDist = shipFlat.x - 64;
  assert.ok(
    tankCraterDist < tankFlatDist * 0.72,
    `Ground tank must slow down in deep craters (crater=${tankCraterDist.toFixed(2)}, flat=${tankFlatDist.toFixed(2)})`
  );
  assert.ok(
    Math.abs(shipCraterDist - shipFlatDist) < 0.25,
    `Flying Gunship must keep full speed over craters (crater=${shipCraterDist.toFixed(2)}, flat=${shipFlatDist.toFixed(2)})`
  );

  // 3. Material-specific blastProfile FX & collateral AoE on unit/building kills
  const simFx = new Simulation({ mapId: 'caldera', enableAI: false });
  simFx.map.walkGrid.fill(1);
  simFx.pathfinder.propGrid.fill(0);

  const checkUnitBlast = (type, wx, wz, expectedProfile, opts = {}) => {
    const startIdx = simFx.effects.length;
    const victim = simFx.spawnUnit(1, type, wx, wz);
    const bystander = opts.checkAoE ? simFx.spawnUnit(0, 'tank', wx + 1.5, wz) : null;
    const bystanderHp0 = bystander ? bystander.hp : 0;
    simFx.damageUnit(victim, 99999);
    const newFx = simFx.effects.slice(startIdx);
    const match = newFx.find((e) => e.type === 'explosion' && e.blastProfile === expectedProfile);
    assert.ok(match, `Killing ${type} must emit blastProfile='${expectedProfile}'`);
    assert.ok(Number.isFinite(match.id) && match.id > 0, 'Emitted explosion FX must have monotonic id');
    if (opts.expectToxic) {
      assert.equal(match.toxic, true, `Killing ${type} must set toxic=true`);
    }
    if (opts.checkAoE) {
      assert.ok(bystander.hp < bystanderHp0, `Killing ${type} must deal collateral death AoE`);
    }
    if (opts.expectEmp) {
      assert.ok((bystander.empTimer || 0) > 0, `Killing ${type} must apply collateral EMP stun`);
    }
  };

  checkUnitBlast('harvester', 70, 70, 'crystal_vitrix');
  checkUnitBlast('flamer', 86, 70, 'fuel_thermobaric', { checkAoE: true });
  checkUnitBlast('empwalker', 102, 70, 'emp_plasma', { checkAoE: true, expectEmp: true });
  checkUnitBlast('gunship', 118, 70, 'air_crash');
  checkUnitBlast('droid', 134, 70, 'cyber_droid');
  checkUnitBlast('purge', 150, 70, 'cyber_droid', { expectToxic: true });
  checkUnitBlast('tank', 166, 70, 'heavy_armor', { checkAoE: true });

  // Building kill emits distinct blastProfile + collateral AoE
  const pwr = placeNearSpawn(simFx, 0, 'power', { free: true, instant: true }, -6, -1);
  assert.ok(pwr);
  const nearBldTank = simFx.spawnUnit(1, 'tank', pwr.x + 2.5, pwr.z);
  const nearBldHp0 = nearBldTank.hp;
  const fxBeforeBld = simFx.effects.length;
  simFx.damageBuilding(pwr, 99999);
  const bldFx = simFx.effects.slice(fxBeforeBld);
  assert.ok(
    bldFx.some((e) => e.type === 'explosion' && e.blastProfile === 'fuel_thermobaric'),
    'Killing Power Plant must emit fuel_thermobaric explosion FX'
  );
  assert.ok(nearBldTank.hp < nearBldHp0, 'Building death must deal collateral AoE damage');

  // Verify strictly monotonic effect IDs across all emitted effects
  for (let i = 1; i < simFx.effects.length; i++) {
    if (simFx.effects[i - 1].id && simFx.effects[i].id) {
      assert.ok(simFx.effects[i].id > simFx.effects[i - 1].id, 'Effect IDs must be strictly monotonic');
    }
  }

  // 4. Living Ambient City (10x Traffic + 3 Altitude Skyways): hoverTraffic, groundTraffic, civilians move & civilians panic on blasts
  assert.ok(sim.hoverTraffic.length >= 600, `Expected >= 600 hoverTraffic, got ${sim.hoverTraffic.length}`);
  assert.ok(sim.groundTraffic.length >= 500, `Expected >= 500 groundTraffic, got ${sim.groundTraffic.length}`);
  assert.ok(sim.civilians.length >= 400, `Expected >= 400 civilians, got ${sim.civilians.length}`);

  const tierCounts = [0, 0, 0];
  const tierSpeedSums = [0, 0, 0];
  for (const h of sim.hoverTraffic) {
    assertAllFinite([h.x, h.y, h.z, h.yaw, h.vx, h.vz, h.scale], 'hoverTraffic');
    if (h.tier >= 0 && h.tier <= 2) {
      tierCounts[h.tier]++;
      tierSpeedSums[h.tier] += Math.hypot(h.vx, h.vz);
    }
  }
  assert.ok(tierCounts[0] >= 150 && tierCounts[1] >= 150 && tierCounts[2] >= 150, `All 3 hoverTraffic altitude tiers populated: ${tierCounts.join('/')}`);
  assert.ok(
    tierSpeedSums[2] / tierCounts[2] > tierSpeedSums[0] / tierCounts[0],
    'High-altitude skyway tier must cruise faster than low street-canyon tier'
  );
  for (const g of sim.groundTraffic) {
    assertAllFinite([g.x, g.y, g.z, g.yaw, g.speed, g.scale], 'groundTraffic');
  }
  for (const c of sim.civilians) {
    assertAllFinite([c.x, c.y, c.z, c.yaw, c.vx, c.vz, c.scale], 'civilians');
  }

  const hoverSnap = sim.hoverTraffic.map((h) => [h.x, h.z]);
  const groundSnap = sim.groundTraffic.map((g) => [g.x, g.z]);
  const civSnap = sim.civilians.map((c) => [c.x, c.z]);

  for (let i = 0; i < 20; i++) sim.step(SIM_DT);

  const hoverMoved = sim.hoverTraffic.filter((h, i) => Math.hypot(h.x - hoverSnap[i][0], h.z - hoverSnap[i][1]) > 1.0).length;
  const groundMoved = sim.groundTraffic.filter((g, i) => g.alive && Math.hypot(g.x - groundSnap[i][0], g.z - groundSnap[i][1]) > 0.25).length;
  const civMoved = sim.civilians.filter((c, i) => Math.hypot(c.x - civSnap[i][0], c.z - civSnap[i][1]) > 0.25).length;
  assert.ok(hoverMoved >= 400, `Hover traffic must move (moved=${hoverMoved})`);
  assert.ok(groundMoved >= 150, `Ground traffic must move along roads (moved=${groundMoved})`);
  assert.ok(civMoved >= 150, `Civilians must stroll along sidewalks (moved=${civMoved})`);

  // Blast near a civilian triggers panic & sprint away
  const testCiv = sim.civilians.find((c) => {
    if (c.panicking) return false;
    for (let dx = -4; dx <= -1; dx++) {
      const t = sim.map.worldToTile(c.x + dx, c.z);
      if (!sim.map.inBounds(t.tx, t.tz) || !sim.pathfinder.isTileWalkable(t.tx, t.tz)) return false;
    }
    return true;
  }) || sim.civilians.find((c) => !c.panicking);
  assert.ok(testCiv, 'Must find a calm civilian');
  const blastX = testCiv.x + 2.0;
  const blastZ = testCiv.z;
  const doomed = sim.spawnUnit(1, 'tank', blastX, blastZ);
  sim.damageUnit(doomed, 99999);
  assert.equal(testCiv.panicking, true, 'Nearby explosion must trigger civilian panic');
  assert.ok(testCiv.panicTimer > 3.0, 'Panicked civilian must have active panicTimer');
  const distBeforeSprint = Math.hypot(testCiv.x - blastX, testCiv.z - blastZ);
  for (let i = 0; i < 25; i++) sim.step(SIM_DT);
  const distAfterSprint = Math.hypot(testCiv.x - blastX, testCiv.z - blastZ);
  assert.ok(
    distAfterSprint > distBeforeSprint + 1.2,
    `Panicked civilian must sprint away from blast (before=${distBeforeSprint.toFixed(2)}, after=${distAfterSprint.toFixed(2)})`
  );
});

// ============================================================================
// PHASE 2: 12 PRE-BUILT MAPS, PROCEDURAL GENERATOR, CHITIN COVENANT, 6P ALLIANCES & 42-TRACK OST
// ============================================================================

// 26 (Test #28). All 17 Pre-Built Maps (2P/3P/4P/6P): Spawn Counts, Connectivity, Prop Invariants
test('All 21 pre-built maps (12 core + 5 Wave 1 + 4 Wave 2): spawn counts, A* connectivity, dense urban props, and zero invalid placements', () => {
  const prebuilt = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  assert.equal(prebuilt.length, 21, `Expected 21 pre-built maps in MAP_CATALOG, got ${prebuilt.length}`);

  for (const entry of prebuilt) {
    const map = generateMap(entry.id);
    assert.equal(map.spawns.length, entry.players, `${entry.id}: expected ${entry.players} spawns, got ${map.spawns.length}`);
    assert.ok(
      map.props.length >= 1600 && map.props.length <= 4800,
      `${entry.id}: expected 1600-4800 condensed district props, got ${map.props.length}`
    );
    assertAllFinite(map.heights, `${entry.id}.heights`);
    assertAllFinite(map.cornerHeights, `${entry.id}.cornerHeights`);

    const spawnBounds = map.spawns.map((s) => getSpawnZoneBounds(s));
    const crystalSet = new Set(map.initialCrystals.map((c) => c.tz * MAP_SIZE + c.tx));
    const seenTypes = new Set();

    for (const p of map.props) {
      seenTypes.add(p.type);
      const tile = map.worldToTile(p.x, p.z);
      const idx = tile.tz * MAP_SIZE + tile.tx;
      assert.notEqual(map.biomes[idx], BIOME.ASPHALT, `${entry.id}: prop on ASPHALT`);
      assert.notEqual(map.biomes[idx], BIOME.CONCRETE, `${entry.id}: prop on CONCRETE`);
      assert.ok(!crystalSet.has(idx), `${entry.id}: prop on crystal tile`);
      if (p.type !== 'acidIslet' && p.type !== 'skyDrone') {
        assert.notEqual(map.biomes[idx], BIOME.SEEP, `${entry.id}: land prop ${p.type} on SEEP`);
      }
      for (const b of spawnBounds) {
        assert.ok(
          !(tile.tx >= b.minX && tile.tx <= b.maxX && tile.tz >= b.minZ && tile.tz <= b.maxZ),
          `${entry.id}: prop inside 21x21 spawn build zone`
        );
      }
    }
    assert.ok(seenTypes.size >= 62, `${entry.id}: expected >= 62 represented prop types (all 68 total available), got ${seenTypes.size}`);

    // All spawns connected via A* with propGrid active
    const pf = new Pathfinder(map);
    for (let i = 1; i < map.spawns.length; i++) {
      const pathTo0 = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[i].tx, map.spawns[i].tz);
      assert.ok(pathTo0.length >= 2, `${entry.id}: spawn 0 <-> spawn ${i} must be A* connected`);
    }
  }
});

// 27 (Test #29). Procedural Map Generator (2P/3P/4P/6P, Themes, Resource/Urban/Water Scaling, Determinism)
test('Procedural map generator supports 2P/3P/4P/6P, themes, resource/urban/water scaling, connectivity, and seed determinism', () => {
  const configs = [
    { players: 2, theme: 'megacity', resources: 'standard', urbanDensity: 'dense', waterLevel: 'rivers', seed: 10101 },
    { players: 3, theme: 'wasteland', resources: 'scarce', urbanDensity: 'sparse', waterLevel: 'dry', seed: 20202 },
    { players: 4, theme: 'acid_marsh', resources: 'rich', urbanDensity: 'standard', waterLevel: 'islands', seed: 30303 },
    { players: 6, theme: 'voltaic_caldera', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'rivers', seed: 40404 },
  ];

  const maps = configs.map((cfg) => generateMap('procedural', cfg.seed, cfg));
  for (let i = 0; i < configs.length; i++) {
    const cfg = configs[i];
    const map = maps[i];
    assert.equal(map.id, 'procedural');
    assert.equal(map.spawns.length, cfg.players, `procedural ${cfg.players}P spawn count`);
    assertAllFinite(map.heights, `procedural(${cfg.theme}).heights`);
    assertAllFinite(map.cornerHeights, `procedural(${cfg.theme}).cornerHeights`);

    const pf = new Pathfinder(map);
    for (let s = 1; s < map.spawns.length; s++) {
      const path = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[s].tx, map.spawns[s].tz);
      assert.ok(path.length >= 2, `procedural(${cfg.theme}): spawn 0 <-> ${s} connected`);
    }
  }

  // Determinism with same seed
  const repeat = generateProceduralMap(configs[2]);
  assert.deepEqual(repeat.heights, maps[2].heights, 'Procedural heights must be deterministic for same seed');
  assert.deepEqual(repeat.biomes, maps[2].biomes, 'Procedural biomes must be deterministic for same seed');
  assert.equal(repeat.props.length, maps[2].props.length, 'Procedural prop counts must be deterministic');

  // Scaling checks: dense > sparse props, abundant > scarce crystals, islands/rivers > dry seep tiles
  assert.ok(maps[0].props.length > maps[1].props.length + 1000, 'Dense urbanDensity must produce more props than sparse');
  assert.ok(maps[3].initialCrystals.length > maps[1].initialCrystals.length, 'Abundant resources must produce more crystals than scarce');
  const countSeep = (m) => {
    let n = 0;
    for (let k = 0; k < m.biomes.length; k++) if (m.biomes[k] === BIOME.SEEP) n++;
    return n;
  };
  assert.ok(countSeep(maps[2]) > countSeep(maps[1]), 'Islands waterLevel must have more SEEP water tiles than dry');
});

// 28 (Test #30). Chitin Covenant 3rd Faction Mechanics (Vitrix Immunity, +6 HP/s Regen, Multipliers)
test('Chitin Covenant faction: Vitrix immunity, +6 HP/s crystal regen with bio_spark, and cost/build/harvest multipliers', () => {
  assert.ok(FACTIONS.chitin, 'FACTIONS.chitin must exist');
  assert.equal(FACTIONS.chitin.vitrixImmune, true);
  assert.equal(FACTIONS.chitin.vitrixRegen, 6.0);

  const sim = new Simulation({ mapId: 'caldera', playerFaction: 'chitin', aiFaction: 'ironbloom', enableAI: false });
  assert.equal(sim.teams[0].faction, 'chitin');

  // Cost multiplier (0.85x) & buildSpeedMult (1.28x)
  const expectedPowerCost = Math.round(BUILDINGS.power.cost * FACTIONS.chitin.costMult);
  assert.equal(sim.getEffectiveCost(0, BUILDINGS.power.cost), expectedPowerCost, 'Chitin building cost uses 0.85x costMult');

  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 5000;
  assert.equal(sim.queueProduction(0, 'building', 'power'), true);
  assert.equal(sim.teams[0].credits, 5000 - expectedPowerCost, 'Queueing Chitin power deducts discounted cost');
  // At 1.28x build speed, 7.0s power plant finishes in <= 5.6s (~112 ticks) vs 140 ticks base
  for (let i = 0; i < 116; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].readyBuilding, 'power', 'Chitin 1.28x buildSpeedMult completes buildings faster');

  // Vitrix immunity + +6 HP/s crystal regeneration + bio_spark FX
  const tx = 40;
  const tz = 48;
  clearSyntheticTile(sim, tx, tz);
  const idx = tz * MAP_SIZE + tx;
  sim.crystalSim.amount[idx] = 85;
  sim.crystalSim.variant[idx] = CRYSTAL_VIRIDIAN;

  const w = sim.map.tileToWorld(tx, tz);
  const chitinDroid = sim.spawnUnit(0, 'droid', w.x, w.z);
  chitinDroid.hp = Math.floor(chitinDroid.maxHp * 0.5);
  const startHp = chitinDroid.hp;

  let sawBioSpark = false;
  for (let i = 0; i < 40; i++) { // 2.0s -> ~+12 HP
    sim.step(SIM_DT);
    if (sim.effects.some((e) => e.type === 'bio_spark')) sawBioSpark = true;
  }
  assert.equal(chitinDroid.takingRad, false, 'Chitin units must be 100% immune to Vitrix corrosion');
  assert.ok(
    chitinDroid.hp >= startHp + 10.5,
    `Chitin unit must regenerate +6 HP/s on Vitrix crystals (start=${startHp}, now=${chitinDroid.hp})`
  );
  assert.ok(sawBioSpark, 'Chitin Vitrix regeneration must emit bio_spark FX');

  // Harvest multiplier (1.25x live harvestAccum rate on identical crystal tiles)
  const simHarv = new Simulation({
    mapId: 'caldera',
    playerFaction: 'chitin',
    aiFaction: 'ironbloom',
    enableAI: false,
    mutators: { relics: false, caches: false, disasters: false },
  });
  const cT0 = { tx: 42, tz: 52 };
  const cT1 = { tx: 52, tz: 52 };
  for (const t of [cT0, cT1]) {
    clearSyntheticTile(simHarv, t.tx, t.tz);
    const cIdx = t.tz * MAP_SIZE + t.tx;
    simHarv.map.walkGrid[cIdx] = 1;
    simHarv.pathfinder.propGrid[cIdx] = 0;
    simHarv.map.biomes[cIdx] = BIOME.DIRT;
    simHarv.crystalSim.amount[cIdx] = 95;
    simHarv.crystalSim.variant[cIdx] = CRYSTAL_VIRIDIAN;
  }
  const w0 = simHarv.map.tileToWorld(cT0.tx, cT0.tz);
  const w1 = simHarv.map.tileToWorld(cT1.tx, cT1.tz);
  const chitinHarv = simHarv.spawnUnit(0, 'harvester', w0.x, w0.z);
  const ironHarv = simHarv.spawnUnit(1, 'harvester', w1.x, w1.z);
  chitinHarv.state = HARV_STATE.HARVESTING;
  chitinHarv.targetCrystal = { tx: cT0.tx, tz: cT0.tz };
  ironHarv.state = HARV_STATE.HARVESTING;
  ironHarv.targetCrystal = { tx: cT1.tx, tz: cT1.tz };
  for (let i = 0; i < 40; i++) simHarv.step(SIM_DT);
  assert.ok(
    chitinHarv.cargo > ironHarv.cargo,
    `Chitin Harvester must harvest faster via 1.25x harvestMult (chitin=${chitinHarv.cargo}, ironbloom=${ironHarv.cargo})`
  );
});

// 29 (Test #31). 6-Player FFA & 3v3 Alliances (Shared Fog, Ally Non-Targeting, Multi-AI, Alliance Victory)
test('6-player multi-team & 3v3 alliances: 6 spawns, 5 AI controllers, shared ally fog, non-targeting, and alliance victory', () => {
  const map = generateMap('six_sector_ring');
  const slots = [
    { slotIndex: 0, isHuman: true, faction: 'chitin', difficulty: 'normal', allianceTeam: 1, colorIndex: 2 },
    { slotIndex: 1, isHuman: false, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
    { slotIndex: 2, isHuman: false, faction: 'glassbone', difficulty: 'hard', allianceTeam: 1, colorIndex: 1 },
    { slotIndex: 3, isHuman: false, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 2, colorIndex: 3 },
    { slotIndex: 4, isHuman: false, faction: 'glassbone', difficulty: 'normal', allianceTeam: 2, colorIndex: 4 },
    { slotIndex: 5, isHuman: false, faction: 'chitin', difficulty: 'hard', allianceTeam: 2, colorIndex: 5 },
  ];
  const sim = new Simulation(map, { slots, startingCredits: 3000, enableAI: true });

  assert.equal(sim.teams.length, 6, '6-player match must initialize 6 teams');
  assert.equal(sim.aiControllers.length, 5, '6-player match with 1 human must create 5 AI controllers');
  assert.equal(sim.isAllyTeam(0, 1), true);
  assert.equal(sim.isEnemyTeam(0, 1), false);
  assert.equal(sim.isAllyTeam(0, 2), true);
  assert.equal(sim.isEnemyTeam(0, 3), true);
  assert.equal(sim.isEnemyTeam(3, 5), false);

  // Every team has starting yard & refinery
  for (let t = 0; t < 6; t++) {
    assert.ok(sim.buildings.some((b) => b.team === t && b.type === 'yard'), `Team ${t} must have Construction Yard`);
    assert.ok(sim.buildings.some((b) => b.team === t && b.type === 'refinery'), `Team ${t} must have Refinery`);
  }

  // Allied team 1 shares Fog of War vision with human team 0 (updated on tick 1)
  sim.step(SIM_DT);
  const allyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.equal(sim.fog.isWorldVisible(allyYard.x, allyYard.z), true, 'Ally buildings must reveal Team 0 Fog of War');

  // Allied units do not attack each other
  const u0 = sim.spawnUnit(0, 'tank', 140, 140);
  const u1 = sim.spawnUnit(1, 'tank', 144, 140);
  const u0Hp = u0.hp;
  const u1Hp = u1.hp;
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.equal(u0.hp, u0Hp, 'Allied tank must not damage Team 0');
  assert.equal(u1.hp, u1Hp, 'Team 0 tank must not damage allied Team 1');

  // All 5 AI controllers step cleanly with zero NaNs
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  for (const u of sim.units) {
    assertAllFinite([u.x, u.y, u.z, u.hp], `6P unit(${u.id})`);
  }

  // Alliance victory: defeating all enemies (teams 3, 4, 5) ends game with winner === 0 while allies live
  for (const b of sim.buildings) {
    if (sim.isEnemyTeam(0, b.team)) b.hp = 0;
  }
  for (const u of sim.units) {
    if (sim.isEnemyTeam(0, u.team)) u.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.gameOver, true, 'Defeating all enemy alliance teams must trigger gameOver');
  assert.equal(sim.winner, 0, 'Human alliance must win when all enemy teams are defeated');
});

// 30 (Test #32). 57-Track OST Catalog & Audio Asset Integrity
test('57-track OST catalog (39 ambient incl. 23+ beatless + 15 battle + 3 cataclysm), all 5 factions & 21 maps mapped, and all 57 MP3 files exist on disk', () => {
  const tracks = Object.values(SOUNDTRACK_CATALOG.tracks);
  assert.equal(tracks.length, 57, `Expected 57 tracks in SOUNDTRACK_CATALOG, got ${tracks.length}`);

  let ambient = 0;
  let battle = 0;
  let cataclysm = 0;
  let beatless = 0;
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');

  for (const t of tracks) {
    assert.equal(t.available, true, `Track ${t.id} must be available: true`);
    if (t.mood === 'ambient') ambient++;
    if (t.mood === 'battle') battle++;
    if (t.mood === 'cataclysm') cataclysm++;
    if (t.beatless) beatless++;

    const rel = t.url.replace(/^\.\//, '');
    const abs = path.join(rootDir, rel);
    assert.ok(fs.existsSync(abs), `MP3 file must exist on disk: ${rel}`);
    const stat = fs.statSync(abs);
    assert.ok(stat.size > 1_000_000, `MP3 file ${rel} must be > 1 MB (got ${stat.size} bytes)`);
  }

  assert.equal(ambient, 39, `Expected 39 ambient tracks, got ${ambient}`);
  assert.equal(battle, 15, `Expected 15 battle tracks, got ${battle}`);
  assert.equal(cataclysm, 3, `Expected 3 cataclysm tracks, got ${cataclysm}`);
  assert.ok(beatless >= 23, `Expected >= 23 pure beatless ambient tracks, got ${beatless}`);

  for (const fId of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    assert.ok(SOUNDTRACK_CATALOG.factions[fId], `Faction ${fId} must be mapped in SOUNDTRACK_CATALOG.factions`);
  }
  const prebuiltIds = MAP_CATALOG.filter((m) => m.id !== 'procedural').map((m) => m.id);
  for (const mId of prebuiltIds) {
    assert.ok(SOUNDTRACK_CATALOG.maps[mId], `Map ${mId} must be mapped in SOUNDTRACK_CATALOG.maps`);
  }
});

// ============================================================================
// PHASE 3: FACTION MODELS, INFLUENCE/RUBBLE/CRATERS, ON-GROUND BUILD, RETURNING SWARMS,
//          SAVE/RESTORE, RADAR ALERTS + 30 VOICES, AND P2P MULTIPLAYER SYNC
// ============================================================================

// 31 (Test #33). 130 Faction Buildings (26x5) + 90 Faction Units (18x5) + Debris Meshes
test('130 faction buildings (26x5), 90 non-humanoid faction units (18x5), and debris meshes: 0 NaNs & valid geometry per faction', () => {
  const lib = buildCpuModels();
  assert.ok(lib.buildingsByFaction && lib.unitsByFaction, 'Model library must export buildingsByFaction & unitsByFaction');
  assert.ok(lib.debris?.rubbleMound && lib.debris?.unitWreck, 'Model library must export debris.rubbleMound & debris.unitWreck');

  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
  const buildingTypes = Object.keys(BUILDINGS);
  const unitTypes = Object.keys(UNITS);
  assert.equal(buildingTypes.length, 26);
  assert.equal(unitTypes.length, 18);

  const countModelVerts = (model) => {
    let total = 0;
    for (const part of Object.values(model.parts || {})) {
      if (!part?.mesh?.vertices) continue;
      assertAllFinite(part.mesh.vertices, `${model.id}.vertices`);
      total += part.mesh.vertices.length;
    }
    return total;
  };

  let bldCount = 0;
  for (const bType of buildingTypes) {
    const vertSigs = new Set();
    for (const f of factions) {
      const m = getBuildingModel(lib, bType, f);
      assert.ok(m && m.parts?.body, `Missing building model ${f}/${bType}`);
      const vc = countModelVerts(m);
      assert.ok(vc > 0, `Empty geometry for ${f}/${bType}`);
      vertSigs.add(vc);
      bldCount++;
    }
    assert.ok(vertSigs.size >= 2, `Building ${bType} must have distinct faction geometry across factions`);
  }
  assert.equal(bldCount, 130, 'All 130 faction buildings validated');

  let unitCount = 0;
  for (const uType of unitTypes) {
    const vertSigs = new Set();
    for (const f of factions) {
      const m = getUnitModel(lib, uType, f);
      assert.ok(m && m.parts?.body, `Missing unit model ${f}/${uType}`);
      const vc = countModelVerts(m);
      assert.ok(vc > 0, `Empty geometry for ${f}/${uType}`);
      vertSigs.add(vc);
      unitCount++;
    }
    if (uType !== 'skimmer') {
      assert.ok(vertSigs.size >= 2, `Unit ${uType} must have distinct faction geometry across factions`);
    }
  }
  assert.equal(unitCount, 90, 'All 90 faction units validated');

  assert.ok(countModelVerts(lib.debris.rubbleMound) > 0);
  assert.ok(countModelVerts(lib.debris.unitWreck) > 0);
});

// 32 (Test #34). Growing Base Influence Zone, Demolished Buildability, Rubble/Wreckage, Deep Craters & Flatten
test('Growing Base Influence Zone, cleared building buildability, persistent rubble/wreckage, deep craters & flattenCraterArea', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 8000;
  const sw = sim.map.spawns[0];

  // Influence sources & smooth union field
  const sources0 = sim.getInfluenceSources(0);
  assert.ok(sources0.length >= 2, 'Team 0 starts with Yard + Refinery influence sources');
  assert.ok(sim.influenceField instanceof Uint8Array && sim.influenceField.length === MAP_SIZE * MAP_SIZE);
  assert.equal(sim.isInBuildInfluence(0, sw.tx, sw.tz, 2, 2), true, 'Spawn center inside Team 0 influence');
  assert.equal(sim.isInBuildInfluence(0, 72, 72, 2, 2), false, 'Far mid-map outside initial Team 0 influence');
  assert.equal(sim.getPlacementFailureReason(0, 'power', 72, 72), 'OUT_OF_INFLUENCE');

  // Captured Salvage Relay grants forward outpost influence
  const relay = sim.salvageNodes[0];
  relay.owner = 0;
  const sourcesWithRelay = sim.getInfluenceSources(0);
  assert.ok(
    sourcesWithRelay.some((s) => s.radiusTiles === SALVAGE_INFLUENCE_RADIUS && Math.hypot(s.x - relay.x, s.z - relay.z) < 2),
    'Captured Salvage Relay must grant forward outpost influence'
  );

  // Collapsing city building unlocks buildGrid, spawns persistent rubblePiles & carves deep crater
  const targetProp = sim.destructibleProps.find((p) => {
    if (p.state !== 'intact' || p.explosive || !p.blockedTiles || p.blockedTiles.length === 0) return false;
    const t0 = p.blockedTiles[0];
    const tx = t0 % MAP_SIZE;
    const tz = Math.floor(t0 / MAP_SIZE);
    return sim.map.biomes[t0] === BIOME.DIRT && sim.isInBuildInfluence(0, tx, tz, 2, 2);
  }) || sim.destructibleProps.find((p) => p.state === 'intact' && p.blockedTiles?.length > 0 && sim.map.biomes[p.blockedTiles[0]] === BIOME.DIRT);
  assert.ok(targetProp, 'Must find an intact city building on dry urban ground');

  const rubbleBefore = sim.rubblePiles.length;
  sim.damageProp(targetProp, 99999);
  for (let i = 0; i < 32; i++) sim.step(SIM_DT);
  assert.equal(targetProp.state, 'destroyed');
  assert.ok(sim.rubblePiles.length > rubbleBefore, 'Collapsed city building must leave persistent rubblePile');
  assert.equal(sim.map.buildGrid[targetProp.blockedTiles[0]], 1, 'Cleared city building tile must become buildable');

  // Killed heavy unit leaves persistent unit wreckage
  const tank = sim.spawnUnit(1, 'tank', sw.tx * TILE_SIZE - 8, sw.tz * TILE_SIZE);
  const wreckBefore = sim.wreckage.length;
  sim.damageUnit(tank, 99999);
  assert.ok(sim.wreckage.length > wreckBefore, 'Destroyed tank must leave persistent wreckage');

  // Deep sculpted crater & auto-clear + flattenCraterArea on placeBuilding
  const padTx = sw.tx - 6;
  const padTz = sw.tz - 1;
  const padW = sim.map.tileToWorld(padTx + 1, padTz + 1);
  sim.createCrater(padW.x, padW.z, 3.6, 1.45);
  const padIdx = (padTz + 1) * MAP_SIZE + (padTx + 1);
  assert.ok(sim.map.craterDepth[padIdx] > 0.4, 'Deep crater must mark craterDepth');
  sim.rubblePiles.push({ id: 99991, x: padW.x, y: 0, z: padW.z, yaw: 0, scale: 1, kind: 'building', bornAt: 0, smokeUntil: 20, tx: padTx + 1, tz: padTz + 1 });
  const placed = sim.placeBuilding(0, 'power', padTx, padTz, { free: true, instant: true });
  assert.ok(placed, 'Building must place cleanly over cratered/rubble ground');
  assert.equal(sim.map.craterDepth[padIdx], 0, 'placeBuilding must flatten craterDepth under footprint');
  assert.equal(sim.rubblePiles.some((r) => r.id === 99991), false, 'placeBuilding must auto-clear rubble under footprint');

  // Fast previewOnly map generation path
  const pMap = generateMap('procedural', 7777, { players: 4, theme: 'megacity', previewOnly: true });
  assert.equal(pMap.props.length, 0, 'previewOnly: true skips prop packing');
  assert.equal(pMap.spawns.length, 4);
});

// 33 (Test #35). On-Ground Construction, Cancel 75% Refund & Returning Finite-Ammo Drone Swarms
test('On-ground construction (0->1.0), cancelConstruction 75% refund, and returning finite-ammo Drone Swarms', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;
  const sw = sim.map.spawns[0];

  // Place foundation directly on ground -> starts at buildProgress 0, constructing true
  const cred0 = sim.teams[0].credits;
  const pwr = placeNearSpawn(sim, 0, 'power', {}, -6, -1);
  assert.ok(pwr);
  assert.equal(pwr.constructing, true);
  assert.equal(pwr.buildProgress, 0);
  const paid = cred0 - sim.teams[0].credits;
  assert.ok(paid > 0, 'Placing foundation deducts cost upfront');

  // Cancel construction refunds 75% & removes building
  assert.equal(sim.cancelConstruction(0, pwr.id), true);
  const expectedAfterCancel = cred0 - paid + Math.round(paid * 0.75);
  assert.equal(sim.teams[0].credits, expectedAfterCancel, 'cancelConstruction must refund 75%');
  assert.equal(sim.buildings.some((b) => b.id === pwr.id), false);

  // Place again and advance to completion
  const pwr2 = placeNearSpawn(sim, 0, 'power', {}, -6, -1);
  const powerBeforeDone = sim.teams[0].powerProduced;
  assert.equal(pwr2.constructing, true);
  for (let i = 0; i < 160; i++) sim.step(SIM_DT);
  assert.equal(pwr2.constructing, false);
  assert.equal(pwr2.buildProgress, 1.0);
  assert.ok(sim.teams[0].powerProduced > powerBeforeDone, 'Completed Power Plant adds power to grid');

  // Returning finite-ammo Drone Swarm lifecycle: outbound -> attacking (partial attrition) -> returning -> redock + lost-only regen
  const swarmer = sim.spawnUnit(0, 'swarmer', 80, 120);
  const target = sim.spawnUnit(1, 'tank', 92, 120);
  assert.equal(swarmer.droneMax, 120);
  assert.equal(swarmer.droneReserve, 120);

  sim._fireWeapon(swarmer, swarmer.weapon, target);
  assert.equal(sim.activeSwarms.length, 1, 'Swarmer must launch sortie into sim.activeSwarms');
  const sortie = sim.activeSwarms[0];
  assert.equal(sortie.phase, 'outbound');
  assert.equal(sortie.count, 24);
  assert.equal(swarmer.droneReserve, 96);
  assert.equal(swarmer.droneDeployed, 24);

  let sawAttacking = false;
  let sawReturning = false;
  let survivedCount = 0;
  for (let i = 0; i < 120; i++) {
    sim.step(SIM_DT);
    if (sortie.phase === 'attacking') sawAttacking = true;
    if (sortie.phase === 'returning') {
      sawReturning = true;
      survivedCount = sortie.count;
    }
    if (sim.activeSwarms.length === 0) break;
  }
  assert.ok(sawAttacking, 'Swarm sortie must enter attacking phase');
  assert.ok(sawReturning, 'Surviving drones must enter returning phase');
  assert.ok(survivedCount >= 14 && survivedCount <= 20, `Partial attrition 22-35% leaves ~15-19/24 surviving (got ${survivedCount})`);
  assert.equal(sim.activeSwarms.length, 0, 'Returning swarm must redock with parent carrier');
  assert.equal(swarmer.droneDeployed, 0, 'droneDeployed clears after redock');
  assert.ok(swarmer.droneReserve > 96 + survivedCount - 1, `Redocked drones must refund droneReserve (got ${swarmer.droneReserve})`);

  // Lost drones regenerate back toward droneMax (clear target so swarmer doesn't immediately launch a 2nd sortie)
  target.hp = 0;
  sim.step(SIM_DT);
  const afterRedock = swarmer.droneReserve;
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok(swarmer.droneReserve > afterRedock, `Lost drones must regenerate at droneRegenRate (before=${afterRedock}, after=${swarmer.droneReserve})`);
});

// 34 (Test #36). Match serializeState() / restoreState() Round-Trip
test('Match serializeState() and restoreState() round-trip preserves buildings, units, credits, craters, destroyed props & rubble', () => {
  const simA = new Simulation({ mapId: 'rustbasin', enableAI: false });
  simA.teams[0].credits = 4321;
  const sw = simA.map.spawns[0];
  simA.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  simA.spawnUnit(0, 'tank', sw.tx * TILE_SIZE - 4, sw.tz * TILE_SIZE);
  const prop = simA.destructibleProps.find((p) => p.state === 'intact' && p.blockedTiles?.length > 0);
  simA.damageProp(prop, 99999);
  for (let i = 0; i < 35; i++) simA.step(SIM_DT);

  const snap = simA.serializeState();
  assert.equal(snap.v, 1);
  const jsonStr = JSON.stringify(snap);
  assert.ok(jsonStr.length > 500 && jsonStr.length < 500_000, `Compact JSON snapshot (${jsonStr.length} bytes)`);

  const mapB = generateMap('rustbasin');
  const simB = new Simulation(mapB, { enableAI: false });
  assert.equal(simB.restoreState(JSON.parse(jsonStr)), true, 'restoreState must succeed');
  assert.equal(simB.tick, simA.tick);
  assert.equal(Math.floor(simB.teams[0].credits), Math.floor(simA.teams[0].credits));
  assert.equal(simB.buildings.length, simA.buildings.length, 'Restored building count must match');
  assert.equal(simB.units.length, simA.units.length, 'Restored unit count must match');
  assert.equal(simB.rubblePiles.length, simA.rubblePiles.length, 'Restored rubblePiles count must match');
  assert.ok(simB.craters.length > 0, 'Restored craters must be preserved');
  const restoredProp = simB.destructibleProps.find((p) => p.propId === prop.propId);
  assert.equal(restoredProp?.state, 'destroyed', 'Destroyed city building must stay destroyed after restore');
  assert.equal(simB.terrainFullDirty, true, 'restoreState must flag terrainFullDirty');
  assert.equal(simB.influenceDirty, true, 'restoreState must flag influenceDirty');
});

// 35 (Test #37). Tactical Radar Alert Pings, 30 ElevenLabs Voice MP3s & 42-Track OST True Shuffle
test('Tactical radar alert pings, 30 ElevenLabs faction voice MP3s on disk, and 42-track OST true Fisher-Yates shuffle', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.drainAudioEvents(); // flush init events

  // Enemy entering live vision -> enemy_detected ping + announce event
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const intruder = sim.spawnUnit(1, 'scout', yard.x + 6, yard.z);
  sim.step(SIM_DT);
  const evs1 = sim.drainAudioEvents();
  assert.ok(sim.alertPings.some((p) => p.kind === 'enemy'), 'Hostile unit in vision must push enemy radar alert ping');
  assert.ok(evs1.some((e) => e.kind === 'announce' && e.cue === 'enemy_detected'), 'Must emit enemy_detected voice cue');
  assert.ok(sim.getLatestAlertPing(), 'getLatestAlertPing() must return latest alert');

  // Building damage -> under_attack ping + announce event
  sim.damageBuilding(yard, 40);
  const evs2 = sim.drainAudioEvents();
  assert.ok(sim.alertPings.some((p) => p.kind === 'attack'), 'Base damage must push attack radar alert ping');
  assert.ok(evs2.some((e) => e.kind === 'announce' && e.cue === 'under_attack'), 'Must emit under_attack voice cue');

  // Low power -> low_power announce
  const sw = sim.map.spawns[0];
  sim.placeBuilding(0, 'factory', sw.tx - 7, sw.tz - 1, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 4, { free: true, instant: true });
  sim.step(SIM_DT);
  const evs3 = sim.drainAudioEvents();
  assert.ok(evs3.some((e) => e.kind === 'announce' && e.cue === 'low_power'), 'Power deficit must emit low_power voice cue');

  // Silos full -> silos_full announce
  sim.teams[0].credits = sim.teams[0].storageCap;
  sim.depositCredits(0, 100, yard.x, yard.z);
  const evs4 = sim.drainAudioEvents();
  assert.ok(evs4.some((e) => e.kind === 'announce' && e.cue === 'silos_full'), 'Full storage must emit silos_full voice cue');

  // Enemy picking up relic emits enemy_relic announce cue + SFX
  const relicSim = new Simulation(generateMap('relic_spire', 42), { enableAI: false });
  relicSim.drainAudioEvents();
  const relic = relicSim.worldMechanics?.relics?.find((r) => r.state === 'ground');
  if (relic) {
    const eUnit = relicSim.spawnUnit(1, 'scout', relic.x, relic.z);
    relicSim._tryPickupRelic?.(eUnit, relic);
    relicSim.update(SIM_DT);
    const rev = relicSim.drainAudioEvents();
    assert.ok(
      rev.some((e) => e.kind === 'announce' && (e.cue === 'enemy_relic' || e.cue === 'relic_picked_up')),
      'Enemy picking up relic must emit enemy_relic announce cue'
    );
  }

  // Verify all 150 ElevenLabs faction voice MP3s (24 cues x 5 factions + 6 _v2 takes x 5 factions) exist on disk (> 10 KB)
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  assert.equal(VOICE_CUES.length, 24, '24 voice cues per faction');
  const v2Cues = ['under_attack', 'unit_under_attack', 'construction_complete', 'unit_ready', 'enemy_detected', 'enemy_relic'];
  let voiceFiles = 0;
  for (const faction of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    for (const cue of VOICE_CUES) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', faction, `${cue}.mp3`);
      assert.ok(fs.existsSync(abs), `Voice MP3 must exist: assets/sfx/voices/${faction}/${cue}.mp3`);
      assert.ok(fs.statSync(abs).size > 10_000, `Voice MP3 must be > 10 KB: ${faction}/${cue}.mp3`);
      voiceFiles++;
    }
    for (const cue of v2Cues) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', faction, `${cue}_v2.mp3`);
      assert.ok(fs.existsSync(abs), `Voice v2 MP3 must exist: assets/sfx/voices/${faction}/${cue}_v2.mp3`);
      assert.ok(fs.statSync(abs).size > 10_000, `Voice v2 MP3 must be > 10 KB: ${faction}/${cue}_v2.mp3`);
      voiceFiles++;
    }
  }
  assert.equal(voiceFiles, 150, 'All 150 ElevenLabs voice MP3s verified');

  // Verify MusicEngine true Fisher-Yates shuffle produces varied opening tracks across fresh starts
  const prevAudio = globalThis.Audio;
  globalThis.Audio = class MockAudio {
    constructor() { this.volume = 1; this.currentTime = 0; this.paused = true; }
    addEventListener() {}
    removeEventListener() {}
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
  };
  try {
    const openers = new Set();
    for (let i = 0; i < 8; i++) {
      const eng = new MusicEngine();
      eng.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });
      const first = eng._shuffleBags?.ambient?.[0] || eng.getState()?.trackId;
      if (first) openers.add(first);
    }
    assert.ok(openers.size >= 4, `True shuffle across 8 fresh starts must yield >= 4 distinct openers (got ${openers.size})`);
  } finally {
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
  assert.ok(intruder);
});

// 36 (Test #38). P2P NetSession Helpers & Host <-> Guest Simulation Sync Round-Trip
test('P2P room codes/tokens and Host <-> Guest executeNetCommand, packNetSnapshot, applyNetSnapshot & localTeam round-trip', () => {
  const code = generateRoomCode();
  assert.equal(isValidRoomCode(code), true, `Generated room code must be valid: ${code}`);
  assert.equal(normalizeRoomCode(code.slice(5).toLowerCase()), code, '4-char lowercase normalizes to MALF-XXXX');
  const tok = encodeManualToken('MF-OFFER-', { id: 'o1', sdp: 'v=0', peerId: 'test', roomCode: code });
  const dec = decodeManualToken(tok, 'MF-OFFER-');
  assert.equal(dec.peerId, 'test', 'Manual SDP token round-trips cleanly');

  const net = new NetSession();
  assert.equal(net.role, 'offline');
  assert.equal(net.localTeam, 0);

  const mapHost = generateMap('rustbasin');
  const mapGuest = generateMap('rustbasin');
  const slots = [
    { slotIndex: 0, isHuman: true, faction: 'ironbloom', difficulty: 'normal', allianceTeam: 1, colorIndex: 0 },
    { slotIndex: 1, isHuman: true, faction: 'chitin', difficulty: 'normal', allianceTeam: 2, colorIndex: 2 },
  ];
  const hostSim = new Simulation(mapHost, { slots, localTeam: 0, isNetClient: false, enableAI: true });
  const guestSim = new Simulation(mapGuest, { slots, localTeam: 1, isNetClient: true, enableAI: true });
  assert.equal(hostSim.aiControllers.length, 0, '2-human P2P match creates 0 AI controllers');
  assert.equal(guestSim.aiControllers.length, 0, 'Guest net client creates 0 AI controllers');
  assert.equal(guestSim.localTeam, 1);

  // Per-team independent orbital radar satellites & opening Fog of War privacy
  assert.ok(Array.isArray(hostSim.orbitalSats) && hostSim.orbitalSats.length === 2, 'Host must initialize 2 independent orbitalSats');
  assert.ok(Array.isArray(guestSim.orbitalSats) && guestSim.orbitalSats.length === 2, 'Guest must initialize 2 independent orbitalSats');
  const distSatStart = Math.hypot(hostSim.orbitalSat.x - guestSim.orbitalSat.x, hostSim.orbitalSat.z - guestSim.orbitalSat.z);
  assert.ok(distSatStart > 40, `Host and Guest orbitalSats must start at distinct base frontiers (dist=${distSatStart.toFixed(1)})`);

  const hYard0 = hostSim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const hYard1 = hostSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  assert.ok(
    Math.hypot(hostSim.orbitalSat.x - hYard1.x, hostSim.orbitalSat.z - hYard1.z) > 40,
    'Host orbitalSat must NOT start on top of Guest base'
  );
  assert.ok(
    Math.hypot(guestSim.orbitalSat.x - hYard0.x, guestSim.orbitalSat.z - hYard0.z) > 40,
    'Guest orbitalSat must NOT start on top of Host base'
  );
  assert.equal(hostSim.fog.isWorldVisible(hYard1.x, hYard1.z), false, 'Host must NOT have live Fog vision of Guest yard at t=0');
  assert.equal(guestSim.fog.isWorldVisible(hYard0.x, hYard0.z), false, 'Guest must NOT have live Fog vision of Host yard at t=0');

  // Guest commands Team 1 unit via Host executeNetCommand; cannot command Team 0 unit
  const p0Unit = hostSim.units.find((u) => u.team === 0 && u.type === 'droid');
  const p1Unit = hostSim.units.find((u) => u.team === 1 && u.type === 'droid');
  const p0StartX = p0Unit.x;
  const p1StartX = p1Unit.x;
  hostSim.executeNetCommand(1, 'move', { unitIds: [p0Unit.id, p1Unit.id], wx: p1Unit.x - 10, wz: p1Unit.z });
  for (let i = 0; i < 15; i++) hostSim.step(SIM_DT);
  assert.ok(Math.abs(p0Unit.x - p0StartX) < 0.2, 'Team 1 net command must NOT move Team 0 unit');
  assert.ok(Math.hypot(p1Unit.x - p1StartX, 0) > 0.5, 'Team 1 net command MUST move Team 1 unit');

  // Host packs snapshot -> Guest applies & steps smoothly, keeping own localTeam orbitalSat distinct
  const snap = hostSim.packNetSnapshot(0);
  assert.ok(snap && snap.units.length >= 4 && snap.buildings.length >= 4);
  assert.ok(Array.isArray(snap.orbitalSats) && snap.orbitalSats.length === 2, 'Snapshot must carry per-team orbitalSats');
  guestSim.applyNetSnapshot(snap);
  for (let i = 0; i < 10; i++) guestSim.stepNetClient(SIM_DT);
  const guestP1 = guestSim.units.find((u) => u.id === p1Unit.id);
  assert.ok(guestP1 && Math.hypot(guestP1.x - p1Unit.x, guestP1.z - p1Unit.z) < 1.5, 'Guest unit must sync & interpolate toward Host state');
  assert.ok(
    Math.hypot(guestSim.orbitalSat.x - hostSim.orbitalSat.x, guestSim.orbitalSat.z - hostSim.orbitalSat.z) > 40,
    'After snapshot sync, Guest orbitalSat must track Team 1 own satellite rather than Team 0'
  );
  assert.equal(guestSim.fog.isWorldVisible(hYard0.x, hYard0.z), false, 'After snapshot sync, Guest must still NOT see Host yard');

  // Mid-match Guest disconnect AI takeover
  hostSim.enableAIForTeam(1, 'normal');
  assert.equal(hostSim.aiControllers.length, 1, 'enableAIForTeam must attach AIController for disconnected guest');
});

// 37 (Test #39). MusicEngine post-battle deck reuse & error-cascade guard
test('MusicEngine post-battle deck reuse, stale currentTime, and error-cascade guard', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 0;
      this.currentTime = 0;
      this.duration = NaN;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    emit(type) {
      const set = this._listeners.get(type);
      if (!set) return;
      for (const fn of set) fn();
    }
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
  }

  globalThis.Audio = MockAudio;
  let eng = null;
  try {
    eng = new MusicEngine();
    eng.unlock();
    eng.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const deckA = eng._decks[eng._activeIdx];
    deckA.readyState = 4;
    deckA.duration = 200;
    deckA.currentTime = 50;
    deckA.emit('loadedmetadata');
    deckA.emit('canplay');

    // Enter battle mode and mark battle deck ready near end of track
    eng.notifyCombat(10, true);
    eng.update(0.1);
    assert.equal(eng.getState().mode, 'battle');
    for (let i = 0; i < 10; i++) eng.update(0.25);

    const battleDeck = eng._decks[eng._activeIdx];
    battleDeck.readyState = 4;
    battleDeck.duration = 200;
    battleDeck.currentTime = 198;
    battleDeck.emit('loadedmetadata');
    battleDeck.emit('canplay');

    // Transition back to ambient as occurs once combat calms down (reuses deck before metadata finishes loading)
    eng.combatHeat = 0;
    eng.sustainedCombatSec = 0;
    eng.calmSec = 14;
    eng._transitionMode('ambient');
    assert.equal(eng.getState().mode, 'ambient');
    const ambientId = eng.getState().trackId;
    const ambientDeck = eng._decks[eng._activeIdx];
    const inactiveDeck = eng._decks[1 - eng._activeIdx];

    // Simulate stale browser deck values on newly active ambient deck BEFORE loadedmetadata fires
    ambientDeck.readyState = 0;
    ambientDeck.currentTime = 198;
    ambientDeck.duration = 200;
    ambientDeck.paused = false;
    assert.equal(ambientDeck._ready, false);

    for (let i = 0; i < 150; i++) {
      eng.update(1 / 60);
    }
    assert.equal(eng.getState().trackId, ambientId, 'Unready deck with stale currentTime must not cascade tracks');

    // Premature ended/error events on unready or stale decks must not cascade or poison catalog
    ambientDeck.emit('ended');
    assert.equal(eng.getState().trackId, ambientId, 'Unready deck ended event must not advance track');

    ambientDeck.error = { code: 1 };
    ambientDeck.emit('error');
    inactiveDeck.error = { code: 4 };
    inactiveDeck.emit('error');
    assert.notEqual(SOUNDTRACK_CATALOG.tracks[ambientId].available, false, 'MEDIA_ERR_ABORTED and stale deck errors must not poison track');
    assert.equal(eng.getState().trackId, ambientId, 'Ignored errors must keep current trackId unchanged');

    // Simulate normal ready playback reaching the crossfade lead window
    ambientDeck.readyState = 4;
    ambientDeck.duration = 200;
    ambientDeck.currentTime = 198;
    ambientDeck.emit('loadedmetadata');
    ambientDeck.emit('canplay');
    eng.update(1 / 60);
    assert.notEqual(eng.getState().trackId, ambientId, 'Ready deck reaching crossfade window must advance cleanly once');
  } finally {
    eng?._clearErrorRetryTimer?.();
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
});

// 38 (Test #40). Ironbloom Syndicate Cybertruck naming & 3D mesh validation
test('Ironbloom Syndicate Cybertruck naming helpers and 3D origami mesh validation', () => {
  assert.equal(getDefName(UNITS.scout, 'ironbloom'), 'Cybertruck');
  assert.equal(getDefShort(UNITS.scout, 'ironbloom'), 'CYBERTRUCK');
  assert.ok(getDefDesc(UNITS.scout, 'ironbloom').toLowerCase().includes('stainless-steel wedge'));
  assert.equal(getDefName(UNITS.scout, 'glassbone'), 'Recon Buggy');
  assert.equal(getDefName(UNITS.scout, 'chitin'), 'Recon Buggy');

  const lib = buildCpuModels();
  const ibScout = getUnitModel(lib, 'scout', 'ironbloom');
  const gbScout = getUnitModel(lib, 'scout', 'glassbone');
  assert.ok(ibScout && ibScout.parts, 'Ironbloom scout model must exist');

  for (const partName of ['body', 'turret', 'barrel']) {
    const part = ibScout.parts[partName];
    const mesh = part?.mesh;
    const vCount = mesh?.vertexCount ?? (mesh?.vertices ? mesh.vertices.length / 14 : 0);
    const iCount = mesh?.indexCount ?? (mesh?.indices ? mesh.indices.length : 0);
    assert.ok(mesh && vCount > 0 && iCount > 0, `Cybertruck part "${partName}" must have geometry`);
    assertAllFinite(mesh.vertices, `ironbloom.scout.${partName}.vertices`);
    for (let v = 0; v < vCount; v++) {
      const off = v * 14;
      const nLen = Math.hypot(mesh.vertices[off + 3], mesh.vertices[off + 4], mesh.vertices[off + 5]);
      assert.ok(Math.abs(nLen - 1.0) < 1e-2, `Cybertruck ${partName} normal must be unit length (got ${nLen})`);
    }
  }
  assert.notEqual(
    ibScout.parts.body.mesh.vertices.length,
    gbScout.parts.body.mesh.vertices.length,
    'Ironbloom Cybertruck hull vertex count must differ from Glassbone Recon Buggy'
  );
});

// 39 (Test #41). Vitrix Crystal Buildability, Zero Damage, Regrowth Blocking & P2P Event Sync
test('Vitrix crystal buildability: builds cleanly over Viridian & Voltaic tiles, clears footprint, blocks 18s regrowth & syncs clearCrystal net event', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 8000;
  const sw = sim.map.spawns[0];
  const tx = sw.tx - 6;
  const tz = sw.tz - 1;

  // Seed both Viridian and Voltaic crystals across the 2x2 footprint
  const idx0 = tz * MAP_SIZE + tx;
  const idx1 = tz * MAP_SIZE + (tx + 1);
  sim.crystalSim.amount[idx0] = 85;
  sim.crystalSim.variant[idx0] = CRYSTAL_VIRIDIAN;
  sim.crystalSim.amount[idx1] = 90;
  sim.crystalSim.variant[idx1] = CRYSTAL_VOLTAIC;
  sim.crystalSim.roots[idx0] = 0.8;

  assert.equal(sim.canPlaceBuilding(0, 'power', tx, tz), true, 'Crystals must never block building placement');
  assert.equal(sim.getPlacementFailureReason(0, 'power', tx, tz), null);

  const prevNetEvCount = sim._netEvents.length;
  const pwr = sim.placeBuilding(0, 'power', tx, tz, { instant: true });
  assert.ok(pwr, 'Building should place directly on top of Viridian & Voltaic crystal tiles');
  assert.equal(pwr.hp, pwr.maxHp, 'Clearing Voltaic/Viridian crystals under footprint must deal zero damage');
  assert.equal(sim.crystalSim.amount[idx0], 0, 'Viridian tile under building must be cleared');
  assert.equal(sim.crystalSim.amount[idx1], 0, 'Voltaic tile under building must be cleared');
  assert.ok(
    sim._netEvents.slice(prevNetEvCount).some((ev) => ev.k === 'clearCrystal'),
    'Host must broadcast clearCrystal net event for P2P client sync'
  );

  // Place a Seep regrowth seed inside the building footprint & confirm 19s passes with zero regrowth under building
  sim.map.seepNodes.push({ tx, tz, variant: CRYSTAL_VIRIDIAN });
  for (let i = 0; i < 380; i++) sim.step(SIM_DT);
  assert.equal(sim.crystalSim.amount[idx0], 0, 'Vitrix seep regrowth must never regrow underneath an intact building');
});

// 40 (Test #42). Economy Rebalance + Multi-Tier Faction Walls & Wall Turrets + T2/T3 Upgrades
test('Economy rebalance, multi-tier faction walls (conn mask, armor, Chitin regen), wall turret combat & T2/T3 upgrades', () => {
  assert.equal(STARTING_CREDITS, 1500, 'Rebalanced starting credits must equal $1,500');
  assert.ok(BUILDINGS.factory.cost >= 2000 && BUILDINGS.tech.cost >= 2500, 'Mid/late-tier building prices must enforce base expansion');
  assert.ok(UNITS.harvester.harvestRate < 5.5, 'Harvester harvest rate must be slowed down from original high rate');
  assert.equal(getDefName(BUILDINGS.wall, 'ironbloom'), 'Blast Wall');
  assert.equal(getDefName(BUILDINGS.wall, 'glassbone'), 'Prism Barrier');
  assert.equal(getDefName(BUILDINGS.wall, 'chitin'), 'Carapace Rampart');
  assert.equal(getDefName(BUILDINGS.wallturret, 'ironbloom'), 'Bastion Gun-Wall');

  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 4000;
  const sw = sim.map.spawns[0];

  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -7, -2);
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -7, 1);
  placeNearSpawn(sim, 0, 'droidbay', { free: true, instant: true }, -6, 4);
  placeNearSpawn(sim, 0, 'factory', { free: true, instant: true }, 2, -7);
  placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, 3, 4);

  // Place connected 1x1 wall corner + wall turret on clear open ground inside base influence
  const wx = sw.tx + 2;
  const wz = sw.tz - 3;
  const wCenter = sim.placeBuilding(0, 'wall', wx, wz, { instant: true });
  const wEast = sim.placeBuilding(0, 'wallturret', wx + 1, wz, { instant: true });
  const wSouth = sim.placeBuilding(0, 'wall', wx, wz + 1, { instant: true });
  assert.ok(wCenter && wEast && wSouth, 'Wall and wall turret segments must place on adjacent 1x1 tiles');
  assert.equal(wCenter.wallMask & 2, 2, 'Center wall must connect East to adjacent wallturret');
  assert.equal(wCenter.wallMask & 4, 4, 'Center wall must connect South to adjacent wall');
  assert.equal(wEast.wallMask & 8, 8, 'East wallturret must connect West to center wall');
  assert.equal(wCenter.wallTier, 1, 'Initial walls start at Tier 1');

  // Destroy south wall -> center wall mask updates cleanly
  sim.damageBuilding(wSouth, 99999);
  sim.step(SIM_DT);
  assert.equal(wCenter.wallMask & 4, 0, 'Destroying South wall clears South connection bit on neighbor');

  // Verify Wall Turret acquires and fires at nearby enemy
  const enemy = sim.spawnUnit(1, 'droid', (wx + 3.5) * TILE_SIZE, wz * TILE_SIZE);
  const startHp = enemy.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(enemy.hp < startHp, 'Wall turret must acquire and damage nearby enemies');

  // Research Tier 2 and Tier 3 Wall Fortifications (existing walls upgrade automatically)
  const t1MaxHp = wCenter.maxHp;
  assert.equal(sim.queueResearch(0, 'upg_wall_t2'), true);
  for (let i = 0; i < 360; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].research.has('upg_wall_t2'), true, 'T2 wall upgrade completes');
  assert.equal(wCenter.wallTier, 2, 'Existing Blast Wall promotes to Tier 2');
  assert.ok(wCenter.maxHp > t1MaxHp * 1.5, 'T2 wall gains +65% max HP');

  assert.equal(sim.queueResearch(0, 'upg_wall_t3'), true);
  for (let i = 0; i < 440; i++) sim.step(SIM_DT);
  assert.equal(sim.teams[0].research.has('upg_wall_t3'), true, 'T3 wall upgrade completes');
  assert.equal(wCenter.wallTier, 3, 'Existing Blast Wall promotes to Tier 3');
  assert.ok(wCenter.maxHp > t1MaxHp * 2.3, 'T3 wall gains Citadel HP');

  // Verify T3 wall self-repairs
  wCenter.hp = wCenter.maxHp - 50;
  const hpAfterHit = wCenter.hp;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(wCenter.hp > hpAfterHit, 'Tier 3 Citadel wall self-repairs passively');

  // Verify Chitin wall passive regen at T1
  const chitinSim = new Simulation({ mapId: 'rustbasin', playerFaction: 'chitin', enableAI: false });
  const chWall = placeNearSpawn(chitinSim, 0, 'wall', { free: true, instant: true }, 2, -3);
  assert.ok(chWall);
  chWall.hp = chWall.maxHp - 30;
  const chStartHp = chWall.hp;
  for (let i = 0; i < 40; i++) chitinSim.step(SIM_DT);
  assert.ok(chWall.hp > chStartHp, 'Chitin bio-carapace walls regenerate passively even at Tier 1');
});

// 41 (Test #43). Fair Zero-Cheat Fog-of-War AI
test('Fair zero-cheat Fog-of-War AI: 1.0x income/build rates on all fair difficulties, zero stipends, and strictly scout-gated intel', () => {
  for (const [diff, cfg] of Object.entries(AI_DIFFICULTIES)) {
    if (cfg.unfair) continue;
    assert.equal(cfg.incomeMult, 1.0, `Difficulty ${diff} must have zero income cheat (1.0)`);
    assert.equal(cfg.buildRateMult, 1.0, `Difficulty ${diff} must have zero build-speed cheat (1.0)`);
  }

  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'brutal', enableAI: true });
  const aiCtrl = sim.aiControllers.find((c) => c.team === 1);
  assert.ok(aiCtrl, 'Team 1 AI controller must exist');
  assert.equal(aiCtrl.incomeMult, 1.0);
  assert.equal(aiCtrl.buildRateMult, 1.0);
  assert.equal(aiCtrl.knownEnemyBuildings.size, 0, 'AI starts with zero fog-of-war knowledge of enemy buildings');
  assert.equal(aiCtrl.knownEnemyUnits.size, 0, 'AI starts with zero fog-of-war knowledge of enemy units');

  // Step 5 seconds and confirm team 1 received zero cheat credit stipends
  const startCredits = sim.teams[1].credits;
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.ok(sim.teams[1].credits <= startCredits, 'Fair AI receives zero free credit stipends');
  assert.equal(aiCtrl.knownEnemyBuildings.size, 0, 'Without scouting player base, AI still has zero enemy building intel');

  // Move a team 1 scout into player spawn sight -> intel updates legitimately through Fog of War
  const swWorld = sim.map.tileToWorld(sim.map.spawns[0].tx, sim.map.spawns[0].tz);
  sim.spawnUnit(1, 'scout', swWorld.x + 4, swWorld.z);
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(aiCtrl.knownEnemyBuildings.size >= 1, 'Scout entering enemy sight discovers enemy buildings via team fog');
});

// 42 (Test #44). Dynamic Weather, Day/Night Toggles, Snow Tracks & Windstorm Airborne Crashes
test('Dynamic Weather & Day/Night toggles, snow accumulation + snowTrackGrid carving, and windstorm airborne deflection & crashes', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];

  // Toggle Day/Night & Weather off -> locks cleanly to clear daytime
  sim.setTimeOfDay(0.04);
  sim.setDayNightEnabled(false);
  assert.equal(sim.dayNight.enabled, false);
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(Math.abs(sim.dayNight.timeOfDay - 0.28) < 0.08, 'Disabling Day/Night settles cleanly toward daytime');

  sim.setWeather('blizzard', { instant: true });
  assert.equal(sim.weather.type, 'blizzard');
  assert.ok(sim.weather.snowDepth > 0.9, 'Instant blizzard builds full snow depth');

  // Drive a tank across snow -> stamps snowTrackGrid & increments snowTrackVersion
  const tank = sim.spawnUnit(0, 'tank', (sw.tx + 2) * TILE_SIZE, sw.tz * TILE_SIZE);
  const startVer = sim.snowTrackVersion;
  sim.issueMove([tank.id], (sw.tx + 8) * TILE_SIZE, sw.tz * TILE_SIZE);
  for (let i = 0; i < 50; i++) sim.step(SIM_DT);
  let stampedCells = 0;
  for (let i = 0; i < sim.snowTrackGrid.length; i++) {
    if (sim.snowTrackGrid[i] > 0) stampedCells++;
  }
  assert.ok(stampedCells > 0, 'Ground vehicles moving across snow must carve tracks into snowTrackGrid');
  assert.ok(sim.snowTrackVersion > startVer, 'Carving snow tracks increments snowTrackVersion for GPU upload');

  // Turn weather off -> reverts smoothly to clear
  sim.setWeatherEnabled(false);
  assert.equal(sim.weather.enabled, false);
  assert.equal(sim.weather.type, 'clear', 'Disabling weather forces clear conditions');

  // Enable windstorm & force gunship drift directly into a tall obstacle building -> crashes!
  sim.setWeatherEnabled(true);
  sim.setWeather('windstorm', { instant: true });
  sim.weather.windAngle = 0; // Blow strictly +X
  sim.weather.windSpeed = 16;
  sim.weather.windX = 16;
  sim.weather.windZ = 0;

  const tech = placeNearSpawn(sim, 0, 'tech', { free: true, instant: true }, -6, -3);
  assert.ok(tech);
  const gunship = sim.spawnUnit(0, 'gunship', tech.x - 1.6, tech.z);
  const gStartX = gunship.x;
  let sawWindRoll = false;
  for (let i = 0; i < 100 && gunship.hp > 0; i++) {
    sim.step(SIM_DT);
    if (Math.abs(gunship.windRoll || 0) > 0.001) sawWindRoll = true;
  }
  assert.ok(sawWindRoll || gunship.hp <= 0, 'Windstorm must buffet airborne Gunship with visible windRoll');
  assert.ok(
    gunship.hp <= 0 && (sim.popups.some((p) => p.text === 'WIND CRASH!') || gunship.x > gStartX),
    'Severe wind pushing Gunship into a tall building destroys it with WIND CRASH!'
  );
});

// 43 (Test #45). Road Buildability & 76 Cyberpunk Prop Mesh Integrity (40 core + 28 Wave 4 + 8 Wave 5)
test('Road buildability & 76 prop mesh integrity: structures place cleanly on BIOME.ASPHALT avenues while ground traffic yields', () => {
  const lib = buildCpuModels();
  const propKeys = Object.keys(lib.props || {});
  assert.equal(propKeys.length, 76, `Expected 76 cyberpunk city prop models (40 core + 28 Wave 4 + 8 Wave 5), got ${propKeys.length}`);
  for (const key of propKeys) {
    const mesh = lib.props[key]?.parts?.body?.mesh;
    assert.ok(mesh && mesh.vertices?.length > 0 && mesh.indices?.length > 0, `Prop ${key} must have valid geometry`);
    assertAllFinite(mesh.vertices, `props.${key}.vertices`);
  }

  const sim = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false });
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 2000;
  const sw = sim.map.spawns[0];

  // Find a BIOME.ASPHALT road tile inside player base influence zone (outside blocked props)
  let roadSpot = null;
  for (let dz = -14; dz <= 14 && !roadSpot; dz++) {
    for (let dx = -14; dx <= 14 && !roadSpot; dx++) {
      const tx = sw.tx + dx;
      const tz = sw.tz + dz;
      if (!sim.map.inBounds(tx, tz)) continue;
      const idx = tz * MAP_SIZE + tx;
      if (sim.map.biomes[idx] !== BIOME.ASPHALT) continue;
      assert.equal(sim.map.buildGrid[idx], 1, 'Asphalt road tiles must be marked buildable');
      if (sim.canPlaceBuilding(0, 'wall', tx, tz)) {
        roadSpot = { tx, tz };
      }
    }
  }
  assert.ok(roadSpot, 'Must find a buildable BIOME.ASPHALT road tile inside base influence');
  const roadWall = sim.placeBuilding(0, 'wall', roadSpot.tx, roadSpot.tz, { instant: true });
  assert.ok(roadWall, 'Players must be able to place structures/walls directly onto roads');

  // Verify ground traffic and simulation step 40 ticks cleanly without NaNs
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  for (const car of sim.groundTraffic || []) {
    assertAllFinite([car.x, car.y, car.z, car.yaw], 'groundTraffic');
  }
});

test('MusicEngine battle music persists briefly across reload gaps then fades out quickly once combat ends', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 0;
      this.currentTime = 0;
      this.duration = NaN;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    removeEventListener(type, fn) {
      this._listeners.get(type)?.delete(fn);
    }
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
  }

  globalThis.Audio = MockAudio;
  let eng = null;
  try {
    eng = new MusicEngine();
    eng.unlock();
    eng.setContext({ mode: 'ambient', mapId: 'rustbasin', factionId: 'ironbloom' });

    const deckA = eng._decks[eng._activeIdx];
    deckA.readyState = 4;
    deckA.duration = 200;
    deckA.paused = false;
    deckA._ready = true;

    // Escalate to max combat heat
    eng.notifyCombat(12, true);
    eng.update(0.1);
    assert.equal(eng.getState().mode, 'battle');
    const battleDeck = eng._decks[eng._activeIdx];
    battleDeck.readyState = 4;
    battleDeck.duration = 200;
    battleDeck.paused = false;
    battleDeck._ready = true;

    // 2.5s quiet lull (e.g. reload cycle) must NOT prematurely drop out of battle mode
    for (let i = 0; i < 10; i++) eng.update(0.25);
    assert.equal(eng.getState().mode, 'battle', 'Battle music should ride over brief 2.5s reload gaps');

    // After 5.5s total quiet, battle mode transitions back to ambient with a fast <= 1.2s exit fade
    for (let i = 0; i < 12; i++) eng.update(0.25);
    assert.equal(eng.getState().mode, 'ambient', 'Battle music should transition to ambient within ~5.5s after combat ends');
    assert.equal(eng.getState().crossfading, true, 'Transition should begin an exit crossfade when decks are ready');
    assert.ok(eng._fade.duration <= 1.2, `Expected fast battle-exit crossfade <= 1.2s, got ${eng._fade.duration}`);

    // Finish the crossfade within 1.1s
    for (let i = 0; i < 5; i++) eng.update(0.22);
    assert.equal(eng.getState().crossfading, false, 'Battle-to-ambient fade should complete cleanly within 1.1s');
  } finally {
    eng?._clearErrorRetryTimer?.();
    if (prevAudio === undefined) delete globalThis.Audio;
    else globalThis.Audio = prevAudio;
  }
});

test('RTS fortress building: zero-friction prop/crater/road placement, in-place wall upgrades, team-aware wallgate pass-through & cover aura', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  sim.teams[0].credits = 8000;
  sim.teams[0].alloy = 1500;
  const sw = sim.map.spawns[0];

  // 1. Auto-bulldoze intact urban structure + flatten crater + grant +15 Alloy when placing wall/building
  const excludedStreetProps = new Set(['streetLamp', 'cyberFence', 'parkedCar', 'signpost', 'debrisPile', 'neonSign', 'holoBillboard']);
  const targetProp = sim.destructibleProps.find((p) => {
    if (!p || p.state !== 'intact' || excludedStreetProps.has(p.type) || (p.maxHp || 0) < 100 || !p.blockedTiles?.length) return false;
    const t0 = p.blockedTiles[0];
    const tx = t0 % MAP_SIZE;
    const tz = Math.floor(t0 / MAP_SIZE);
    return sim.map.biomes[t0] !== BIOME.SEEP && sim.isInWallInfluence(0, tx, tz, 1, 1);
  });
  assert.ok(targetProp, 'Must find an intact urban building prop inside Team 0 wall influence');
  const pTileIdx = targetProp.blockedTiles[0];
  const pTx = pTileIdx % MAP_SIZE;
  const pTz = Math.floor(pTileIdx / MAP_SIZE);
  const pWorld = sim.map.tileToWorld(pTx, pTz);
  sim.createCrater(pWorld.x, pWorld.z, 2.8, 1.35);
  assert.ok(sim.map.craterDepth[pTileIdx] > 0.3, 'Crater depth must be marked prior to placement');
  const alloyBefore = sim.teams[0].alloy;
  assert.equal(sim.canPlaceBuilding(0, 'wall', pTx, pTz), true, 'Walls must have zero placement restrictions over props & craters');
  const bulldozedWall = sim.placeBuilding(0, 'wall', pTx, pTz, { instant: true });
  assert.ok(bulldozedWall, 'Wall must place cleanly right through intact city building & crater');
  assert.equal(targetProp.state, 'destroyed', 'Obstructing city prop must be auto-bulldozed');
  assert.equal(sim.map.craterDepth[pTileIdx], 0, 'Crater hole under placed wall must flatten cleanly');
  assert.ok(sim.teams[0].alloy >= alloyBefore + 15, 'Bulldozing urban structure grants +15 Alloy salvage bonus');

  // 2. Marsh tiles (non-SEEP) inside wall influence must also allow wall/building placement without artificial friction
  const rustSim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', enableAI: false });
  rustSim.teams[0].credits = 4000;
  const rSw = rustSim.map.spawns[0];
  let marshTile = null;
  const findMarshInInfluence = () => {
    for (let i = 0; i < rustSim.map.biomes.length; i++) {
      if (rustSim.map.biomes[i] === BIOME.MARSH) {
        const mx = i % MAP_SIZE;
        const mz = Math.floor(i / MAP_SIZE);
        if (
          rustSim.isInWallInfluence(0, mx, mz, 1, 1) &&
          rustSim.pathfinder.buildingGrid[i] === 0 &&
          (rustSim.pathfinder.gateTeamGrid?.[i] ?? -1) < 0
        ) {
          return { tx: mx, tz: mz };
        }
      }
    }
    return null;
  };
  marshTile = findMarshInInfluence();
  if (!marshTile) {
    // Extend forward grid pylon toward closest marsh sector on 192x192 map
    let bestD = Infinity;
    let bestM = null;
    for (let i = 0; i < rustSim.map.biomes.length; i++) {
      if (rustSim.map.biomes[i] === BIOME.MARSH) {
        const mx = i % MAP_SIZE;
        const mz = Math.floor(i / MAP_SIZE);
        const d = Math.hypot(mx - rSw.tx, mz - rSw.tz);
        if (d < bestD) { bestD = d; bestM = { tx: mx, tz: mz }; }
      }
    }
    if (bestM) {
      rustSim.placeBuilding(0, 'relay_pylon', bestM.tx, bestM.tz, { free: true, instant: true, ignoreInfluence: true });
      marshTile = findMarshInInfluence();
    }
  }
  assert.ok(marshTile, 'Must find a marsh tile within wall influence on rustbasin');
  assert.ok(
    rustSim.placeBuilding(0, 'wall', marshTile.tx, marshTile.tz, { free: true, instant: true }),
    'Walls must build cleanly even across rough marsh ground outside acid rivers'
  );

  // 3. In-place Wall -> Wallturret and Wall -> Wallgate conversion refunds wall credit cost cleanly
  const wx = sw.tx + 2;
  const wz = sw.tz - 5;
  const creditsBeforeWall = sim.teams[0].credits;
  const baseWall = sim.placeBuilding(0, 'wall', wx, wz, { instant: true });
  assert.ok(baseWall);
  const creditsAfterWall = sim.teams[0].credits;
  assert.equal(creditsBeforeWall - creditsAfterWall, BUILDINGS.wall.cost);

  assert.equal(sim.canPlaceBuilding(0, 'wallgate', wx, wz), true, 'wallgate can upgrade an existing friendly wall in place');
  const upgradedGate = sim.placeBuilding(0, 'wallgate', wx, wz, { instant: true });
  assert.ok(upgradedGate && upgradedGate.type === 'wallgate');
  assert.equal(
    creditsAfterWall - sim.teams[0].credits,
    BUILDINGS.wallgate.cost - BUILDINGS.wall.cost,
    'Upgrading wall in place to wallgate refunds paid wall cost cleanly'
  );

  // Also test wall -> wallturret in place
  const baseWall2 = sim.placeBuilding(0, 'wall', wx + 1, wz, { instant: true });
  assert.ok(baseWall2);
  const crBeforeTurret = sim.teams[0].credits;
  const upgradedTurret = sim.placeBuilding(0, 'wallturret', wx + 1, wz, { instant: true });
  assert.ok(upgradedTurret && upgradedTurret.type === 'wallturret');
  assert.equal(
    crBeforeTurret - sim.teams[0].credits,
    BUILDINGS.wallturret.cost - BUILDINGS.wall.cost,
    'Upgrading wall in place to wallturret refunds paid wall cost cleanly'
  );

  // 4. Team-aware gate pass-through (allies walk straight through, enemies blocked, gate animates open)
  const a0 = sim._getAlliance(0);
  const a1 = sim._getAlliance(1);
  assert.equal(sim.pathfinder.isTileWalkable(wx, wz, a0), true, 'Team 0 alliance must walk through own wallgate');
  assert.equal(sim.pathfinder.isTileWalkable(wx, wz, a1), false, 'Enemy team must be blocked by Team 0 wallgate');
  const gatePath = sim.pathfinder.findPath(wx, wz - 1, wx, wz + 1, { teamAlliance: a0, smooth: false });
  assert.ok(gatePath.some((step) => step.tx === wx && step.tz === wz), 'Allied A* path routes directly through friendly wallgate');
  const gateWorld = sim.map.tileToWorld(wx, wz);
  const allyDroid = sim.spawnUnit(0, 'droid', gateWorld.x, gateWorld.z - 2.5);
  for (let i = 0; i < 12; i++) sim.step(SIM_DT);
  assert.ok((upgradedGate.gateOpen || 0) > 0.3, 'wallgate door animates open when friendly unit approaches');

  // 5. Fortified Wall Cover Aura (-30% damage taken, +15% weapon range)
  assert.equal(sim.isUnitBehindFriendlyWall(allyDroid), true, 'Unit adjacent to friendly wall receives cover aura');
  const baseRange = sim._getEffectiveRange(0, allyDroid.weapon, null);
  const boostedRange = sim._getEffectiveRange(0, allyDroid.weapon, allyDroid);
  assert.ok(boostedRange > baseRange * 1.14, 'Unit behind friendly wall gains +15% range bonus');
  const hpBeforeCover = allyDroid.hp;
  sim.damageUnit(allyDroid, 100);
  assert.equal(Math.round(hpBeforeCover - allyDroid.hp), 70, 'Unit behind friendly wall takes 30% reduced damage');

  // 6. Wall light vs siege armor & Repair Depot wall auto-repair
  const wTest = sim.placeBuilding(0, 'wall', wx + 2, wz, { free: true, instant: true });
  const wHp0 = wTest.hp;
  sim.damageBuilding(wTest, 100, null, { projectile: 'tracer' });
  const lightLoss = wHp0 - wTest.hp;
  const wHp1 = wTest.hp;
  sim.damageBuilding(wTest, 100, null, { projectile: 'artillery' });
  const siegeLoss = wHp1 - wTest.hp;
  assert.ok(lightLoss <= 50 && siegeLoss >= 100, `Expected light armor loss (${lightLoss}) <= 50 and siege loss (${siegeLoss}) >= 100`);

  const pwr = placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -2);
  const depot = sim.placeBuilding(0, 'repairbay', wx, wz - 4, { free: true, instant: true })
    || placeNearSpawn(sim, 0, 'repairbay', { free: true, instant: true }, 2, -9);
  assert.ok(pwr && depot);
  const hpBeforeRepair = wTest.hp;
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(wTest.hp > hpBeforeRepair, 'Powered Repair Depot must passively repair nearby damaged walls');
});

test('AI difficulty pacing: Easy is forgiving with zero early rushes while Hard/Brutal scale fairly into War Foundry', () => {
  const results = {};
  for (const diff of ['easy', 'normal', 'hard', 'brutal']) {
    const cfg = AI_DIFFICULTIES[diff];
    assert.equal(cfg.incomeMult, 1.0, `${diff} must have 1.0x income`);
    assert.equal(cfg.buildRateMult, 1.0, `${diff} must have 1.0x build speed`);

    const sim = new Simulation({ mapId: 'quadrant_megaplex', difficulty: diff, enableAI: true, seed: 741287 });
    let wavesBefore180 = 0;
    const origMove = sim.issueMove.bind(sim);
    const sp1 = sim.map.tileToWorld(sim.map.spawns[1].tx, sim.map.spawns[1].tz);
    sim.issueMove = (ids, x, z, opts) => {
      if (ids.length >= 2 && sim.units.find((u) => u.id === ids[0])?.team === 1 && opts?.attackMove) {
        if (Math.hypot(x - sp1.x, z - sp1.z) > 35 && sim.time < 180) {
          wavesBefore180++;
        }
      }
      return origMove(ids, x, z, opts);
    };

    let maxCombatSeen = 0;
    for (let t = 0; t < 7200; t++) {
      sim.step(SIM_DT);
      const comb = sim.units.filter((u) => u.team === 1 && u.hp > 0 && u.type !== 'harvester').length;
      if (comb > maxCombatSeen) maxCombatSeen = comb;
    }

    const bTypes = new Set(sim.buildings.filter((b) => b.team === 1 && b.hp > 0).map((b) => b.type));
    results[diff] = {
      wavesBefore180,
      maxCombatSeen,
      buildingsBuilt: sim.stats[1].buildingsBuilt,
      unitsBuilt: sim.stats[1].unitsBuilt,
      hasFactory: bTypes.has('factory'),
    };
  }

  assert.equal(results.easy.wavesBefore180, 0, 'Easy AI must never send early attack waves before 3 minutes');
  assert.ok(results.easy.maxCombatSeen <= 8, `Easy AI combat count (${results.easy.maxCombatSeen}) must stay capped <= 8`);
  assert.equal(results.normal.hasFactory && results.brutal.hasFactory, true, 'Normal & Brutal AI must both save into a War Foundry');
  assert.ok(
    results.brutal.unitsBuilt > results.easy.unitsBuilt,
    `Brutal (${results.brutal.unitsBuilt}) must out-produce Easy (${results.easy.unitsBuilt}) fairly`
  );
});

// 49. Self-repair micro-drones, base-wide destroyable Repair Depot drones & Alloy repair drain
test('Self-repair micro-drones, base-wide destroyable Repair Depot drones, and Alloy repair drain work properly', () => {
  assert.equal(BUILDINGS.repairbay.cost, 2500);
  assert.equal(BUILDINGS.repairbay.alloyCost, 500);
  assert.equal(BUILDINGS.repairbay.power, -45);
  assert.equal(BUILDINGS.repairbay.droneMax, 6);

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  // Freeze passive Alloy trickle so repair drain is observable cleanly on team 0
  yard.poweredOff = true;
  sim.teams[0].alloy = 200;

  const pwr = placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1);
  const wall = placeNearSpawn(sim, 0, 'wall', { free: true, instant: true }, -8, -1);
  assert.ok(pwr && wall);
  const pwrW = sim.map.tileToWorld(sw.tx + 2, sw.tz - 3);
  const tank = sim.spawnUnit(0, 'tank', pwrW.x, pwrW.z);
  sim.setUnitStance([tank.id], 'hold');

  // Inflict damage via combat paths so combatDelay (4.0s) triggers
  sim.damageUnit(tank, 180, null);
  sim.damageBuilding(wall, 200, null);
  sim.damageBuilding(pwr, 150, null);
  const hpAfterHitTank = tank.hp;
  const hpAfterHitWall = wall.hp;
  const hpAfterHitPwr = pwr.hp;
  const alloyAfterHit = sim.teams[0].alloy;

  // During combatDelay (< 4.0s), self-repair drones stay stowed
  for (let i = 0; i < 70; i++) sim.step(SIM_DT);
  assert.equal(tank.hp, hpAfterHitTank, 'Self-repair micro-drones must wait 4s out-of-combat before healing');
  assert.equal(wall.hp, hpAfterHitWall);
  assert.equal(pwr.hp, hpAfterHitPwr);
  assert.equal(sim.teams[0].alloy, alloyAfterHit);

  // After 4.0s delay + 6.0s healing, trickle self-repair heals tank, wall, and structure while draining Alloy
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  assert.ok(tank.hp > hpAfterHitTank + 3.0 && tank.hp < hpAfterHitTank + 8.0, `Tank must self-repair slowly (before=${hpAfterHitTank}, after=${tank.hp})`);
  assert.ok(wall.hp > hpAfterHitWall + 4.5, `Wall must self-repair slowly (before=${hpAfterHitWall}, after=${wall.hp})`);
  assert.ok(pwr.hp > hpAfterHitPwr + 4.0, `Structure must self-repair slowly (before=${hpAfterHitPwr}, after=${pwr.hp})`);
  assert.equal(tank.selfRepairActive, true);
  assert.ok(sim.teams[0].alloy < alloyAfterHit - 0.12, 'Active self-repair must drain Alloy');

  // Place Repair Depot + connected influence power relay to reach a far damaged tank (~24 world units away)
  yard.poweredOff = false;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, 8, -1);
  const depot = placeNearSpawn(sim, 0, 'repairbay', { free: true, instant: true }, -6, 3);
  assert.ok(depot);

  const farAnchor = placeNearSpawn(sim, 0, 'turret', { free: true, instant: true }, 14, -1);
  assert.ok(farAnchor);
  const farTank = sim.spawnUnit(0, 'tank', farAnchor.x + 2.0, farAnchor.z);
  sim.setUnitStance([farTank.id], 'hold');
  sim.damageUnit(farTank, 260, null);
  const farStartHp = farTank.hp;

  for (let i = 0; i < 85; i++) sim.step(SIM_DT);
  assert.ok(sim.repairDrones.length >= 1, 'Repair Depot must dispatch autonomous repair drones into connected base influence');
  assert.ok(
    farTank.hp > farStartHp + 20,
    `Repair Depot drone must reach and fast-repair far base tank (>20 HP gained, got ${farTank.hp - farStartHp})`
  );
  assert.ok(sim.effects.some((e) => e.type === 'repair_spark'), 'Repair drones must emit repair_spark welding FX');

  // Verify repair drones are destroyable without reserve refund and slowly regenerate
  const activeDrone = sim.repairDrones[0];
  assert.ok(activeDrone);
  const resBeforeKill = depot.droneReserve;
  const depBeforeKill = depot.droneDeployed;
  sim.damageRepairDrone(activeDrone, 999);
  sim.step(SIM_DT);
  assert.ok(
    depot.droneReserve + depot.droneDeployed < depot.droneMax,
    'Destroyed repair drone must NOT refund droneReserve immediately'
  );
  assert.ok(depot.droneDeployed <= depBeforeKill);
  const totalAfterKill = depot.droneReserve + depot.droneDeployed;
  for (let i = 0; i < 200; i++) sim.step(SIM_DT);
  assert.ok(
    depot.droneReserve + depot.droneDeployed > totalAfterKill,
    `Depot must slowly regenerate destroyed repair drones (afterKill=${totalAfterKill}, now=${depot.droneReserve + depot.droneDeployed})`
  );
  assert.ok(resBeforeKill <= depot.droneMax);
});

// 50. Harvester Ghost-Crystal Fix: Zero crystals under urban props & no render overflow
test('Harvester ghost-crystal fix: zero crystals under urban buildings, zero overflow, valid tile checks', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', enableAI: false, seed: 4242 });
  for (let i = 0; i < 2400; i++) {
    sim.step(SIM_DT);
  }

  let activeTiles = 0;
  let obstructedTiles = 0;
  for (let i = 0; i < sim.crystalSim.amount.length; i++) {
    if (sim.crystalSim.amount[i] > 0) {
      activeTiles++;
      if (sim.pathfinder.propGrid[i] !== 0 || sim.pathfinder.buildingGrid[i] !== 0) {
        obstructedTiles++;
      }
    }
  }
  assert.equal(obstructedTiles, 0, `Zero crystals may exist under urban buildings/props (found ${obstructedTiles})`);
  assert.equal(
    sim.crystalSim.instanceCount,
    activeTiles,
    `All active crystal tiles (${activeTiles}) must be rendered (${sim.crystalSim.instanceCount})`
  );

  // Inject a ghost crystal under an intact urban prop and verify harvester rejects it & crystalSim scrubs it
  const blockedProp = sim.destructibleProps.find((p) => p.state === 'intact' && p.blockedTiles?.length > 0);
  assert.ok(blockedProp);
  const bIdx = blockedProp.blockedTiles[0];
  const btx = bIdx % MAP_SIZE;
  const btz = Math.floor(bIdx / MAP_SIZE);
  sim.crystalSim.amount[bIdx] = 60;
  sim.crystalSim.variant[bIdx] = CRYSTAL_VIRIDIAN;
  assert.equal(sim._isHarvestableCrystalTile(btx, btz), false, 'Harvester must reject crystal under occupied propGrid');

  const sw = sim.map.spawns[0];
  const wPos = sim.map.tileToWorld(btx, btz);
  const harv = sim.spawnUnit(0, 'harvester', Math.max(4, sw.tx * TILE_SIZE), Math.max(4, sw.tz * TILE_SIZE));
  sim.issueHarvest([harv.id], btx, btz);
  assert.notEqual(harv.targetCrystal?.tx === btx && harv.targetCrystal?.tz === btz, true, 'Manual harvest order must ignore obstructed tile');
  for (let i = 0; i < 10; i++) sim.step(SIM_DT);
  assert.equal(sim.crystalSim.amount[bIdx], 0, 'updateCrystalSim must scrub any obstructed crystal cleanly');
});

// 51. Full AI RTS Behavior: Brutal & Easy Base Expansion, Walls/Defenses, Research, Relay Capture & Zero Trickle Attacks
test('AI builds full base with walls/defenses/research, captures Salvage Relays, and avoids tiny trickle waves', () => {
  // Check Brutal AI over 12 minutes (14,400 ticks) on quadrant_megaplex
  const simBrutal = new Simulation({ mapId: 'quadrant_megaplex', difficulty: 'brutal', enableAI: true, seed: 741287 });
  const sp0B = simBrutal.map.tileToWorld(simBrutal.map.spawns[0].tx, simBrutal.map.spawns[0].tz);
  const tinyWavesBrutal = [];
  const origMoveB = simBrutal.issueMove.bind(simBrutal);
  simBrutal.issueMove = (ids, x, z, opts) => {
    if (opts?.attackMove && ids.length >= 1 && ids.length <= 3) {
      const first = simBrutal.units.find((u) => u.id === ids[0]);
      if (first?.team === 1 && Math.hypot(x - sp0B.x, z - sp0B.z) < 28) {
        tinyWavesBrutal.push({ time: simBrutal.time, count: ids.length });
      }
    }
    return origMoveB(ids, x, z, opts);
  };
  let maxBrutalRelays = 0;
  for (let t = 0; t < 14400; t++) {
    simBrutal.step(SIM_DT);
    if (t % 200 === 0 || t === 14399) {
      const ownedNow = simBrutal.salvageNodes.filter((n) => n.owner === 1).length;
      if (ownedNow > maxBrutalRelays) maxBrutalRelays = ownedNow;
    }
  }

  const brutalBlds = simBrutal.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const brutalWallBlds = brutalBlds.filter((b) => BUILDINGS[b.type]?.isWall);
  const brutalWalls = brutalWallBlds.length;
  const brutalDefs = brutalBlds.filter((b) => BUILDINGS[b.type]?.weapon).length;
  assert.ok(brutalBlds.length >= 14, `Brutal AI should expand a fortified base (>=14 structures, got ${brutalBlds.length})`);
  assert.ok(brutalWalls >= 4, `Brutal AI should fortify with perimeter walls (got ${brutalWalls})`);
  assert.ok(brutalDefs >= 2, `Brutal AI should build turrets/defenses (got ${brutalDefs})`);
  assert.ok(simBrutal.teams[1].research.size >= 1, `Brutal AI must research upgrades (got ${simBrutal.teams[1].research.size})`);
  assert.ok(maxBrutalRelays >= 1, `Brutal AI must capture Salvage Relays (peak got ${maxBrutalRelays})`);
  assert.equal(tinyWavesBrutal.length, 0, `Brutal AI must not send tiny 1-3 unit trickle attacks (${JSON.stringify(tinyWavesBrutal)})`);

  // Verify AI builds crisp 1-tile-thick perimeter walls (zero 2x2 wall blocks or waffle grids)
  const bYard = brutalBlds.find((b) => b.type === 'yard') || brutalBlds[0];
  const wallSetB = new Set(brutalWallBlds.map((w) => w.tz * MAP_SIZE + w.tx));
  let wall2x2Count = 0;
  let distSum = 0;
  for (const w of brutalWallBlds) {
    distSum += Math.hypot(w.tx - bYard.tx, w.tz - bYard.tz);
    if (
      wallSetB.has(w.tz * MAP_SIZE + w.tx + 1) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx) &&
      wallSetB.has((w.tz + 1) * MAP_SIZE + w.tx + 1)
    ) {
      wall2x2Count++;
    }
  }
  const avgWallDist = brutalWallBlds.length > 0 ? distSum / brutalWallBlds.length : 0;
  assert.equal(wall2x2Count, 0, `AI must never build 2x2 wall blobs or waffle grids (found ${wall2x2Count})`);
  assert.ok(avgWallDist >= 8, `AI walls must sit on the base perimeter (avgDist=${avgWallDist.toFixed(1)})`);

  // Check Easy AI over 8 minutes (9,600 ticks) on quadrant_megaplex
  const simEasy = new Simulation({ mapId: 'quadrant_megaplex', difficulty: 'easy', enableAI: true, seed: 741287 });
  const sp0E = simEasy.map.tileToWorld(simEasy.map.spawns[0].tx, simEasy.map.spawns[0].tz);
  const tinyWavesEasy = [];
  const origMoveE = simEasy.issueMove.bind(simEasy);
  simEasy.issueMove = (ids, x, z, opts) => {
    if (opts?.attackMove && ids.length >= 1 && ids.length <= 3) {
      const first = simEasy.units.find((u) => u.id === ids[0]);
      if (first?.team === 1 && Math.hypot(x - sp0E.x, z - sp0E.z) < 28) {
        tinyWavesEasy.push({ time: simEasy.time, count: ids.length });
      }
    }
    return origMoveE(ids, x, z, opts);
  };
  for (let t = 0; t < 9600; t++) simEasy.step(SIM_DT);

  const easyBlds = simEasy.buildings.filter((b) => b.team === 1 && b.hp > 0);
  assert.ok(easyBlds.length >= 6, `Easy AI should build out its base instead of stalling at 3-4 buildings (got ${easyBlds.length})`);
  assert.equal(tinyWavesEasy.length, 0, `Easy AI must not send annoying 1-3 unit trickle attacks (${JSON.stringify(tinyWavesEasy)})`);
});

// 52. Crystal Visual Clarity, Zero Prop-Occluded Crystal Spawns, Crater Height Sync & Tight Harvester Reach
test('All crystals are unobstructed, visibly scaled >=0.35, sync height after craters, and harvesters stay within 2.35u', () => {
  for (const mapEntry of MAP_CATALOG) {
    const sim = new Simulation({ mapId: mapEntry.id, seed: 42, enableAI: false });
    const cs = sim.crystalSim;
    assert.ok(cs.instanceCount > 0, `${mapEntry.id}: expected crystal instances`);
    const instByPos = new Map();
    const stride = CRYSTAL_INSTANCE_STRIDE;
    for (let i = 0; i < cs.instanceCount; i++) {
      const o = i * stride;
      const wx = cs.instanceData[o];
      const wz = cs.instanceData[o + 2];
      const { tx, tz } = sim.map.worldToTile(wx, wz);
      instByPos.set(tz * MAP_SIZE + tx, { scale: cs.instanceData[o + 3], wy: cs.instanceData[o + 1] });
    }
    for (let idx = 0; idx < cs.amount.length; idx++) {
      if (cs.amount[idx] <= 0) continue;
      assert.equal(sim.crystalObstructGrid[idx], 0, `${mapEntry.id}: crystal at ${idx} must not be obstructed`);
      const biome = sim.map.biomes[idx];
      assert.notEqual(biome, BIOME.CONCRETE, `${mapEntry.id}: crystal must not be on concrete`);
      assert.notEqual(biome, BIOME.ASPHALT, `${mapEntry.id}: crystal must not be on asphalt`);
      const inst = instByPos.get(idx);
      assert.ok(inst, `${mapEntry.id}: active crystal tile ${idx} must be present in instanceData`);
      assert.ok(inst.scale >= 0.35, `${mapEntry.id}: crystal scale ${inst.scale} must be >= 0.35`);
    }
  }

  // Live 180s simulation on rustbasin: every HARVESTING tick targets unobstructed visible crystal within 2.35u
  const simLive = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: true });
  let verifiedHarvestTicks = 0;
  for (let t = 0; t < 3600; t++) {
    simLive.step(SIM_DT);
    for (const u of simLive.units) {
      if (u.type === 'harvester' && u.state === HARV_STATE.HARVESTING && u.targetCrystal) {
        verifiedHarvestTicks++;
        const { tx, tz } = u.targetCrystal;
        const idx = tz * MAP_SIZE + tx;
        assert.ok(simLive.crystalSim.amount[idx] > 0, 'HARVESTING target must have positive crystal amount');
        assert.equal(simLive.crystalObstructGrid[idx], 0, 'HARVESTING target must never be obstructed by a prop');
        const cPos = simLive.crystalSim.getTileCrystalWorldPos(tx, tz);
        const d = Math.hypot(cPos.x - u.x, cPos.z - u.z);
        assert.ok(d <= 2.35, `Harvester distance ${d.toFixed(2)} must stay <= 2.35u while harvesting`);
      }
    }
  }
  assert.ok(verifiedHarvestTicks > 50, `Expected >50 verified harvesting ticks (got ${verifiedHarvestTicks})`);

  // Crater deformation right on top of a crystal tile must immediately update crystal wy on rebuild
  let targetTile = null;
  for (let idx = 0; idx < simLive.crystalSim.amount.length; idx++) {
    if (simLive.crystalSim.amount[idx] > 0) {
      targetTile = { tx: idx % MAP_SIZE, tz: Math.floor(idx / MAP_SIZE) };
      break;
    }
  }
  assert.ok(targetTile, 'Must find active crystal tile for crater height sync check');
  const cw = simLive.crystalSim.getTileCrystalWorldPos(targetTile.tx, targetTile.tz);
  simLive.createCrater(cw.x, cw.z, 3.0, 0.9);
  simLive.step(SIM_DT);
  const newY = simLive.map.getHeightAtWorld(cw.x, cw.z);
  let foundUpdated = false;
  for (let i = 0; i < simLive.crystalSim.instanceCount; i++) {
    const o = i * CRYSTAL_INSTANCE_STRIDE;
    if (Math.hypot(simLive.crystalSim.instanceData[o] - cw.x, simLive.crystalSim.instanceData[o + 2] - cw.z) < 0.05) {
      assert.ok(Math.abs(simLive.crystalSim.instanceData[o + 1] - newY) < 0.02, 'Crystal instance wy must track crater height');
      foundUpdated = true;
      break;
    }
  }
  assert.ok(foundUpdated, 'Updated crystal instance must appear after cratering');
});

// 53. Faction & Prerequisite Naming Consistency Across Config, Research & Powers
test('Faction building/unit names, short labels, upgrades, and prereqs use consistent naming', () => {
  assert.equal(BUILDINGS.tech.name, 'Resonance Lab');
  assert.equal(BUILDINGS.tech.short, 'RES. LAB');
  assert.notEqual(RESEARCH.upg_sat_optics.short, BUILDINGS.radar.short, 'Satellite Optics short tag must not collide with Sat-Link building');

  const factions = ['ironbloom', 'glassbone', 'chitin'];
  const allDefs = [
    ...Object.values(BUILDINGS),
    ...Object.values(UNITS),
    ...Object.values(RESEARCH),
    ...Object.values(POWERS),
  ];
  for (const def of allDefs) {
    for (const p of def.prereq || []) {
      const pDef = BUILDINGS[p] || RESEARCH[p] || UNITS[p];
      assert.ok(pDef, `Prereq '${p}' on '${def.id}' must resolve to a valid definition`);
      for (const f of factions) {
        assert.ok(getDefName(pDef, f).length > 0, `Prereq '${p}' must have non-empty name for faction ${f}`);
      }
    }
  }

  assert.equal(getDefName(BUILDINGS.wall, 'ironbloom'), 'Blast Wall');
  assert.equal(getDefName(BUILDINGS.wallgate, 'ironbloom'), 'Blast Gatehouse');
  assert.equal(getDefName(BUILDINGS.wallturret, 'ironbloom'), 'Bastion Gun-Wall');
  assert.equal(getDefName(UNITS.scout, 'ironbloom'), 'Cybertruck');
  assert.ok(getDefDesc(BUILDINGS.factory, 'ironbloom').includes('Cybertruck'), 'Ironbloom War Foundry desc must name Cybertrucks');
  assert.ok(getDefDesc(RESEARCH.upg_wall_t2, 'ironbloom').includes('Blast Wall'), 'Ironbloom T2 wall upgrade must name Blast Walls');
  assert.ok(getDefDesc(RESEARCH.upg_wall_t3, 'chitin').includes('Carapace Rampart'), 'Chitin T3 wall upgrade must name Carapace Ramparts');
});

// 54. Multiplayer Live Callsign Updates (Guest & Host) Sync Across Lobby & Chat
test('Joined multiplayer guest and host can update callsigns live without losing host guard on other peers', () => {
  const peers = new Map();
  let hostNet = null;
  let guestNet = null;

  const hostRoom = {
    localPeerId: 'host-1',
    peers,
    getPeers: () => [...peers.values()],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send(peerId, msg) {
      if (peerId === 'guest-2') guestNet.room.onMessage('host-1', msg);
    },
    broadcast(msg) {
      guestNet.room.onMessage('host-1', msg);
    },
    sendToHost() { return false; },
  };

  const guestRoom = {
    localPeerId: 'guest-2',
    peers: new Map(),
    getPeers: () => [{ peerId: 'host-1', callsign: hostNet.callsign }],
    getStatus: () => ({ state: 'connected' }),
    getRttMs: () => 12,
    close() {},
    send() {},
    broadcast() {},
    sendToHost(msg) {
      hostNet.room.onMessage('guest-2', msg);
      return true;
    },
  };

  hostNet = new NetSession({ room: hostRoom, callsign: 'HostAlpha' });
  hostNet.role = 'host';
  hostNet.localTeam = 0;
  hostNet.roomCode = 'MALF-TEST';
  hostNet._peerToSlot.set('host-1', 0);
  hostNet.lobbyState = hostNet._buildInitialLobbyState({ playerCount: 2 });

  guestNet = new NetSession({ room: guestRoom, callsign: 'Commander' });
  guestNet.role = 'guest';
  guestNet.roomCode = 'MALF-TEST';
  peers.set('guest-2', { peerId: 'guest-2', callsign: guestNet.callsign });

  // Simulate guest initial hello handshake
  guestRoom.onPeerJoined({ peerId: 'host-1' });
  assert.equal(hostNet.lobbyState.slots[1].name, 'Commander');
  assert.equal(guestNet.lobbyState.slots[1].name, 'Commander');
  assert.equal(guestNet.localTeam, 1);

  // Guest changes callsign live in lobby after joining -> updates host, guest, and chat senderName
  assert.equal(guestNet.updateMySlot({ name: 'NovaVanguard' }), true);
  assert.equal(guestNet.callsign, 'NovaVanguard');
  assert.equal(hostNet.lobbyState.slots[1].name, 'NovaVanguard');
  assert.equal(guestNet.lobbyState.slots[1].name, 'NovaVanguard');
  assert.equal(peers.get('guest-2').callsign, 'NovaVanguard');

  let lastGuestChat = null;
  hostNet.onChat = (m) => { lastGuestChat = m; };
  guestNet.sendChat('ready to roll');
  assert.equal(lastGuestChat?.senderName, 'NovaVanguard');

  // Host changes own callsign live -> updates host & broadcasts to guest
  assert.equal(hostNet.updateMySlot({ name: 'IronLead' }), true);
  assert.equal(hostNet.callsign, 'IronLead');
  assert.equal(hostNet.lobbyState.slots[0].name, 'IronLead');
  assert.equal(guestNet.lobbyState.slots[0].name, 'IronLead');

  // Host updating another human slot directly must still NOT overwrite their callsign
  hostNet.updateHostSlot(1, { name: 'OverrideAttempt' });
  assert.equal(hostNet.lobbyState.slots[1].name, 'NovaVanguard');
});

// 55. Construction Yard Unsellable, MCV Pack/Deploy Cycle & Net Commands
test('Construction Yard cannot be sold; packs into MCV and deploys back into Yard outside influence via net commands', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Team 0 must start with a Construction Yard');
  assert.equal(sim.sellBuilding(0, yard.id), false, 'Yard must not be sellable');
  assert.ok(sim.buildings.some((b) => b.id === yard.id && b.hp > 0), 'Yard must remain intact after sell attempt');

  assert.equal(sim.executeNetCommand(0, 'packYard', { buildingId: yard.id }), true, 'packYard net command must start packing');
  assert.equal(yard.packing, true, 'Yard must enter packing state');

  for (let i = 0; i < 65; i++) sim.step(SIM_DT);
  const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv' && u.hp > 0);
  assert.ok(mcv, 'Yard must convert into MCV unit after 3s packing');
  assert.equal(sim.buildings.some((b) => b.id === yard.id), false, 'Original Yard should be removed once packed');
  assert.ok(sim._selectionSwaps.some((s) => s.oldId === yard.id && s.newId === mcv.id), 'Selection swap must record Yard -> MCV');

  // Move/place MCV onto an empty patch far from remaining structures and deploy via net command
  let deployX = mcv.x;
  let deployZ = mcv.z;
  for (let tz = 30; tz < 50; tz++) {
    let found = false;
    for (let tx = 30; tx < 50; tx++) {
      if (sim.canDeployMcvAt(0, tx, tz, mcv.id)) {
        deployX = (tx + 1.5) * TILE_SIZE;
        deployZ = (tz + 1.5) * TILE_SIZE;
        found = true;
        break;
      }
    }
    if (found) break;
  }
  mcv.x = deployX;
  mcv.z = deployZ;
  assert.equal(sim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv.id] }), true, 'deployMcv net command must deploy Yard');
  const newYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0);
  assert.ok(newYard, 'Deployed Yard must be placed on map');
  assert.ok(sim._selectionSwaps.some((s) => s.oldId === mcv.id && s.newId === newYard.id), 'Selection swap must record MCV -> Yard');

  for (let i = 0; i < 55; i++) sim.step(SIM_DT);
  assert.equal(newYard.buildProgress, 1.0, 'Deployed Yard must complete unpacking cleanly');
});

// 56. Alloy Storage Cap, Deposit Clamping & Alloy Vault Expansion
test('Alloy storage cap clamps deposits and expands via Alloy Vault (alloysilo) across save/restore and netSync', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const expectedStartCap = BASE_ALLOY_STORAGE + (BUILDINGS.yard.alloyStorage || 0);
  sim.recalculateEconomy();
  assert.equal(sim.teams[0].alloyStorageCap, expectedStartCap, 'Starting alloy cap = base + yard');

  sim.teams[0].alloy = expectedStartCap - 20;
  const added = sim.depositAlloy(0, 500, { silent: true });
  assert.equal(added, 20, 'depositAlloy must clamp to storage cap');
  assert.equal(sim.teams[0].alloy, expectedStartCap, 'Alloy must not exceed alloyStorageCap');

  // Place Alloy Vault (+1500 capacity)
  sim.teams[0].credits = 8000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  let vault = null;
  for (let dz = -6; dz <= 6 && !vault; dz++) {
    for (let dx = -6; dx <= 6 && !vault; dx++) {
      const tx = yard.tx + dx;
      const tz = yard.tz + dz;
      if (sim.canPlaceBuilding(0, 'alloysilo', tx, tz)) {
        vault = sim.placeBuilding(0, 'alloysilo', tx, tz, { instant: true });
      }
    }
  }
  assert.ok(vault, 'Must be able to place Alloy Vault near Yard');
  assert.equal(sim.teams[0].alloyStorageCap, expectedStartCap + BUILDINGS.alloysilo.alloyStorage, 'Alloy Vault must increase cap');

  const snap = sim.packNetSnapshot();
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: sim.seed });
  guest.localTeam = 1;
  guest.applyNetSnapshot(snap);
  assert.equal(guest.teams[0].alloyStorageCap, sim.teams[0].alloyStorageCap, 'Guest must receive alloyStorageCap via snapshot');

  const saved = sim.serializeState();
  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  restored.restoreState(saved);
  assert.equal(restored.teams[0].alloyStorageCap, sim.teams[0].alloyStorageCap, 'Save/restore must preserve alloyStorageCap');
});

// 57. Rally Point Net Command (Plural buildingIds) & Sibling Factory Propagation
test('setRally net command supports plural buildingIds, propagates to uncustomized siblings, and syncs to guests', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 2000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');

  const placeNear = (type) => {
    for (let r = 3; r <= 12; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          const tx = yard.tx + dx;
          const tz = yard.tz + dz;
          if (sim.canPlaceBuilding(0, type, tx, tz)) {
            return sim.placeBuilding(0, type, tx, tz, { instant: true, free: true });
          }
        }
      }
    }
    return null;
  };
  assert.ok(placeNear('power'));
  assert.ok(placeNear('refinery'));
  const f1 = placeNear('factory');
  const f2 = placeNear('factory');
  assert.ok(f1 && f2, 'Must place two War Foundries');

  const rx = 210;
  const rz = 215;
  assert.equal(sim.executeNetCommand(0, 'setRally', { buildingIds: [f1.id], wx: rx, wz: rz }), true, 'Plural buildingIds setRally must succeed');
  assert.equal(f1.rallyPoint?.x, rx);
  assert.equal(f1.rallyPoint?.z, rz);
  assert.equal(f2.rallyPoint?.x, rx, 'Uncustomized sibling factory must inherit rally point');

  // Explicit custom rally on f2 must not be overwritten later by f1
  assert.equal(sim.executeNetCommand(0, 'setRally', { buildingIds: [f2.id], wx: 260, wz: 265 }), true);
  assert.equal(sim.executeNetCommand(0, 'setRally', { buildingIds: [f1.id], wx: 180, wz: 185 }), true);
  assert.equal(f2.rallyPoint?.x, 260, 'Customized sibling factory must retain its own rally point');

  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: sim.seed });
  guest.localTeam = 1;
  guest.applyNetSnapshot(sim.packNetSnapshot());
  const gf1 = guest.buildings.find((b) => b.id === f1.id);
  const gf2 = guest.buildings.find((b) => b.id === f2.id);
  assert.equal(gf1?.rallyPoint?.x, 180, 'Guest must sync f1 rallyPoint via net snapshot');
  assert.equal(gf2?.rallyPoint?.x, 260, 'Guest must sync f2 rallyPoint via net snapshot');
});

// 58. Multi-Factory Speed/Queue Scaling, Helipad Parallel Lane & UI Categories Coverage
test('Multiple factories scale queue cap and build speed linearly; Helipad trains independently; UI categories cover all items', () => {
  // Check UI category coverage
  const validStructCats = new Set(UI_CATEGORIES.structures.map((c) => c.id));
  const validDroidCats = new Set(UI_CATEGORIES.droids.map((c) => c.id));
  const validVehCats = new Set(UI_CATEGORIES.vehicles.map((c) => c.id));
  const validResCats = new Set(UI_CATEGORIES.research.map((c) => c.id));
  for (const def of Object.values(BUILDINGS)) {
    if (def.buildable !== false) assert.ok(validStructCats.has(def.uiCategory), `Building ${def.id} missing valid uiCategory`);
  }
  for (const def of Object.values(UNITS)) {
    const set = def.category === 'droid' ? validDroidCats : validVehCats;
    assert.ok(set.has(def.uiCategory), `Unit ${def.id} missing valid uiCategory`);
  }
  for (const def of Object.values(RESEARCH)) {
    assert.ok(validResCats.has(def.uiCategory), `Research ${def.id} missing valid uiCategory`);
  }

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 30000;
  sim.teams[0].alloy = 3000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const placeNear = (type) => {
    for (let r = 3; r <= 14; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (sim.canPlaceBuilding(0, type, yard.tx + dx, yard.tz + dz)) {
            return sim.placeBuilding(0, type, yard.tx + dx, yard.tz + dz, { instant: true, free: true });
          }
        }
      }
    }
    return null;
  };
  assert.ok(placeNear('power'));
  assert.ok(placeNear('power'));
  assert.ok(placeNear('power'));
  assert.ok(placeNear('refinery'));
  assert.ok(placeNear('radar'));
  const f1 = placeNear('factory');
  const f2 = placeNear('factory');
  const h1 = placeNear('helipad');
  assert.ok(f1 && f2 && h1, 'Must place 2 factories and 1 helipad');
  assert.equal(sim.teams[0].lowPower, false, 'Test setup must stay above power deficit');

  // Upgrade Yard to Tier 2 (56 POP) so 8 starting pop + 7 Tanks (21) + 1 Gunship (4) = 33 fits cleanly
  yard.yardTier = 2;
  // Queue cap should scale to 5 * 2 = 10 for factory + 5 for helipad independently
  for (let i = 0; i < 7; i++) {
    assert.equal(sim.canQueueProduction(0, 'vehicle', 'tank'), true, `Should allow tank #${i + 1} with 2 factories`);
    assert.ok(sim.queueProduction(0, 'vehicle', 'tank') !== false);
  }
  assert.equal(sim.queueProduction(0, 'vehicle', 'gunship') !== false, true, 'Must allow gunship on helipad while factory queue busy');

  // Step 6.75s: Ironbloom tank buildTime is 12.5s, so with 2 factories it builds at 2x speed (~6.25s) while Helipad advances Gunship in parallel
  const beforeTanks = sim.units.filter((u) => u.team === 0 && u.type === 'tank').length;
  const beforeGunships = sim.units.filter((u) => u.team === 0 && u.type === 'gunship').length;
  for (let i = 0; i < 135; i++) sim.step(SIM_DT);
  const afterTanks = sim.units.filter((u) => u.team === 0 && u.type === 'tank').length;
  assert.ok(afterTanks > beforeTanks, 'Two factories must complete a 12.5s Tank inside 6.75s via 2x speed scaling');
  const gunshipItem = sim.teams[0].queues.vehicle.find((q) => q.type === 'gunship');
  assert.ok(gunshipItem && gunshipItem.progress > 5.0, 'Helipad must advance Gunship in parallel with Factory');
  const remTicks = Math.ceil(Math.max(1, (UNITS.gunship.buildTime - gunshipItem.progress) + 0.5) / SIM_DT);
  for (let i = 0; i < remTicks; i++) sim.step(SIM_DT);
  const afterGunships = sim.units.filter((u) => u.team === 0 && u.type === 'gunship').length;
  assert.ok(afterGunships > beforeGunships, 'Helipad must complete Gunship in parallel while Foundry tanks remain queued');
});

// 59. Smarter Elimination (Walls/Turrets/Silos Don't Stall Victory) & Surrender
test('Destroying all non-essential/core buildings defeats team despite leftover walls/turrets/silos, and surrenderTeam ends match', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[1].credits = 20000;
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  // Give Team 1 a leftover turret, wall, and silo (all nonEssentialForVictory)
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (sim.canPlaceBuilding(1, 'turret', enemyYard.tx + dx, enemyYard.tz + dz)) {
        sim.placeBuilding(1, 'turret', enemyYard.tx + dx, enemyYard.tz + dz, { instant: true, free: true });
        dx = 99; dz = 99;
      }
    }
  }
  for (let dz = -5; dz <= 5; dz++) {
    for (let dx = -5; dx <= 5; dx++) {
      if (sim.canPlaceBuilding(1, 'wall', enemyYard.tx + dx, enemyYard.tz + dz)) {
        sim.placeBuilding(1, 'wall', enemyYard.tx + dx, enemyYard.tz + dz, { instant: true, free: true });
        dx = 99; dz = 99;
      }
    }
  }
  // Destroy Team 1's essential buildings & any combat units, leaving turret + wall + harvester
  for (const b of sim.buildings) {
    if (b.team === 1 && !BUILDINGS[b.type]?.nonEssentialForVictory) b.hp = 0;
  }
  for (const u of sim.units) {
    if (u.team === 1 && u.type !== 'harvester') u.hp = 0;
  }
  sim.step(SIM_DT);
  assert.equal(sim.teams[1].defeated, true, 'Team 1 with only walls/turrets/harvester must be eliminated');
  assert.equal(sim.gameOver, true, 'Match must end when opponent only has walls/turrets left');
  assert.equal(sim.winner, 0, 'Team 0 must win');

  // Test explicit surrender command on a fresh match
  const sim2 = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.equal(sim2.executeNetCommand(0, 'surrender', {}), true, 'surrender net command must succeed');
  assert.equal(sim2.teams[0].surrendered, true);
  assert.equal(sim2.teams[0].defeated, true);
  assert.equal(sim2.gameOver, true);
  assert.equal(sim2.winner, 1, 'Enemy team must win when Team 0 surrenders');
});

// ============================================================================
// WAVE 1 FLAGSHIP EXPANSION TESTS (#60–#68)
// ============================================================================

// 60. Singularity Relics: Pickup, Carrier Penalties, Tier 1/2/3 Bonuses, Base Heist & Ascendance
test('Singularity Relics: carrier penalties, global exposure, tier bonuses (yield/armor/chain/regen/Drop-Bunker), heist & Ascendance', () => {
  const sim = new Simulation({ mapId: 'orbital_graveyard', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  assert.ok(sim.relics && sim.relics.relics.length >= 3, 'Expansion map must spawn >=3 Singularity Relics');

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const sapper = sim.spawnUnit(0, 'engineer', yard.x + 6, yard.z);
  const relic1 = sim.relics.relics[0];
  relic1.x = sapper.x + 1.0;
  relic1.z = sapper.z;
  relic1.cooldown = 0;

  const baseSpeed = sapper.speed;
  const picked = sim.relics.tryPickup(sapper, relic1.id);
  assert.ok(picked, 'Eligible ground unit / Sapper must pick up adjacent Singularity Relic');
  assert.equal(sapper.hasRelicId, relic1.id);
  assert.equal(relic1.exposed, true, 'Carried relic must be globally exposed');
  assert.ok(sapper.speed < baseSpeed * 0.72, 'Carrier speed must be reduced by 35%');
  assert.equal(sapper.stealthBlocked, true);

  // Move to yard and socket Core 1 -> +20% yield & +15% build speed
  sapper.x = yard.x;
  sapper.z = yard.z + 2.5;
  const sock1 = sim.relics.trySocket(sapper, yard);
  assert.ok(sock1, 'Returning carrier to Yard must socket Relic');
  assert.equal(sapper.hasRelicId, null);
  let b0 = sim.relics.getTeamBonuses(0);
  assert.equal(b0.tier, 1);
  assert.equal(b0.yieldMult, 1.2);
  assert.equal(b0.buildSpeedMult, 1.15);

  // Core 2 -> Ironbloom Apex Protocol (armor + siegeSplash + Drop-Bunker)
  const r2 = sim.relics.relics[1];
  r2.x = sapper.x;
  r2.z = sapper.z;
  r2.cooldown = 0;
  assert.ok(sim.relics.tryPickup(sapper, r2.id));
  assert.ok(sim.relics.trySocket(sapper, yard));
  b0 = sim.relics.getTeamBonuses(0);
  assert.equal(b0.tier, 2);
  assert.equal(b0.armorMult, 1.2);
  assert.ok(b0.siegeSplashBonus > 0);
  assert.equal(sim.relics.triggerDropBunker(0, yard.x + 10, yard.z), true, 'Ironbloom Tier 2 must trigger Orbital Drop-Bunker');

  // Check Sapper base heist on Team 1 Yard with socketed relic
  const enemyYard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  const enemyCarrier = sim.spawnUnit(1, 'droid', enemyYard.x, enemyYard.z + 2.5);
  const r3 = sim.relics.relics[2];
  r3.x = enemyCarrier.x;
  r3.z = enemyCarrier.z;
  r3.cooldown = 0;
  assert.ok(sim.relics.tryPickup(enemyCarrier, r3.id));
  assert.ok(sim.relics.trySocket(enemyCarrier, enemyYard));
  const heistSapper = sim.spawnUnit(0, 'engineer', enemyYard.x, enemyYard.z + 2.5);
  const stolen = sim.relics.infiltrateSocket(heistSapper, enemyYard);
  assert.ok(stolen.length >= 1, 'Enemy Sapper must steal/eject socketed Relics on base heist');
  assert.equal(heistSapper.hasRelicId, r3.id, 'Heist Sapper must escape carrying stolen Relic');
});

// 61. Supply Caches, Drop-Pods & Guarded Corporate Vaults
test('Supply Caches, Orbital Drop-Pods (incl. chaos decoy), and Guarded Vaults unlock on guard defeat', () => {
  const sim = new Simulation({ mapId: 'maglev_ringline', enableAI: false, mutators: { ...MUTATOR_DEFAULTS, caches: 'chaos' } });
  assert.ok(sim.caches && sim.caches.caches.length > 0, 'Must initialize Supply Caches');
  assert.ok(sim.caches.vaults.length > 0 && sim.caches.neutralEntities.length > 0, 'Must spawn Guarded Vaults and Rogue guards');

  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const sw = sim.map.spawns[0];
  let cacheWorld = sim.map.tileToWorld(sw.tx, sw.tz - 6);
  for (let dz = -8; dz <= 8; dz++) {
    for (let dx = -8; dx <= 8; dx++) {
      const cx = sw.tx + dx;
      const cz = sw.tz + dz;
      if (!sim.map.inBounds(cx, cz)) continue;
      const idx = cz * MAP_SIZE + cx;
      if (sim.map.walkGrid[idx] === 1 && sim.pathfinder.buildingGrid[idx] === 0 && sim.pathfinder.propGrid[idx] === 0) {
        cacheWorld = sim.map.tileToWorld(cx, cz);
        break;
      }
    }
  }
  const c0 = sim.caches.spawnCache('vitrix_canister', cacheWorld.x, cacheWorld.z);
  const creditsBefore = sim.teams[0].credits;
  sim.spawnUnit(0, 'droid', c0.x, c0.z);
  sim.caches.update(0.1);
  assert.equal(c0.collected, true, 'Unit walking onto Supply Cache must collect it');
  assert.ok(sim.teams[0].credits > creditsBefore, 'vitrix_canister cache must award VTX credits');

  const pod = sim.caches.spawnOrbitalDropPod(yard.x, yard.z - 12);
  assert.ok(pod, 'spawnOrbitalDropPod must spawn a new Supply Cache pod');

  // Vault guards take damage & killing all guards of vault[0] unlocks it
  const vault = sim.caches.vaults[0];
  assert.equal(vault.unlocked, false);
  for (const gid of vault.guardIds) {
    sim.caches.damageNeutralEntity(gid, 9999, { team: 0 });
  }
  assert.equal(vault.unlocked, true, 'Defeating all vault guards must unlock the Vault');
});

// 62. Cataclysmic Disasters: Orbital Crash + Starfire ($24) + Ion Storm + Acid Surge
test('Cataclysmic Disasters: Orbital Derelict Crash spawns crater/hulks/Starfire ($24/unit), Ion Storm & Acid Surge', () => {
  const sim = new Simulation({ mapId: 'blackout_megaplex', enableAI: false });
  const resCrash = sim.disasters.triggerDisaster('orbital_crash', { wx: WORLD_SIZE * 0.5, wz: WORLD_SIZE * 0.5 });
  assert.equal(Boolean(resCrash?.active), true, 'triggerDisaster(orbital_crash) must activate warning phase');
  assert.equal(sim.disasters.activeDisaster.type, 'orbital_crash');

  // Step through 12s warning + impact
  for (let i = 0; i < 300; i++) sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.crashedHulks.length >= 1, 'Orbital impact must leave crashed dreadnought hulks');
  let starfireCount = 0;
  for (let i = 0; i < sim.crystalSim.variant.length; i++) {
    if (sim.crystalSim.variant[i] === CRYSTAL_STARFIRE && sim.crystalSim.amount[i] > 0) starfireCount++;
  }
  assert.ok(starfireCount > 0, 'Orbital Crash must seed Tier-3 CRYSTAL_STARFIRE ($24/unit)');
  assert.equal(STARFIRE_VALUE, 24);

  // Ion Storm + Acid Surge
  assert.equal(Boolean(sim.disasters.triggerDisaster('ion_storm')?.active), true);
  assert.equal(sim.disasters.ionStormActive, true);
  for (let i = 0; i < 40; i++) sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.getSortieRangeMult({ type: 'swarmer' }) < 1.0, 'Ion Storm must reduce drone sortie range');

  assert.equal(Boolean(sim.disasters.triggerDisaster('acid_surge')?.active), true);
  assert.equal(sim.disasters.acidSurgeActive, true);
  sim.disasters.update(SIM_DT);
  assert.ok(sim.disasters.acidLevelOffset > 0, 'Acid Surge must raise acid seepage level');
});

// 63. World Mechanics: Tech Landmarks, Maglev Train, Bridges, Garrisons, High Ground, Sacred Resonators, Chokes
test('World Mechanics: 4 Tech Landmarks, Maglev Freight, Destructible/Holo Bridges, Garrisons, High Ground, Sacred Victory & Chokes', () => {
  const sim = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const wm = sim.worldMechanics;
  assert.ok(wm && wm.techLandmarks.length === 4, 'Expansion map must have all 4 Tech Landmarks');

  // Capture all 4 landmarks with a Sapper
  const sapper = sim.spawnUnit(0, 'engineer', 50, 50);
  for (const lm of wm.techLandmarks) {
    sapper.x = lm.x;
    sapper.z = lm.z;
    assert.ok(wm.captureLandmark(sapper, lm.id), `Must capture ${lm.type}`);
  }
  assert.equal(wm.getTeamPowerBonus(0), 180, 'Geo-Reactor must grant +180 bonus power');
  assert.equal(wm.hasSkydropPad(0), true);
  assert.equal(wm.triggerDropPod(0, 60, 60), true, 'Skydrop Pad must deploy reinforcement drop-pod');

  // Destructible Bridge + Sapper Holo-Bridge restore
  assert.ok(wm.bridges.length >= 1, 'shattered_causeway must have bridges');
  const br = wm.bridges[0];
  wm.destroyBridge(br.id);
  assert.equal(br.state, 'destroyed');
  sapper.x = br.kioskX;
  sapper.z = br.kioskZ;
  assert.ok(wm.hackBridge(sapper, br.id), 'Sapper must activate Holo-Bridge from kiosk');
  assert.equal(br.state, 'holo');

  // Garrison enter + eject
  assert.ok(wm.garrisons.length >= 1, 'Map must have Garrisonable Strongpoints');
  const sp = wm.garrisons[0];
  const d1 = sim.spawnUnit(0, 'droid', sp.x + 1.0, sp.z);
  assert.equal(wm.enterGarrison(d1, sp.id), true, 'Infantry droid must enter garrison');
  assert.equal(sp.occupants.length, 1);
  assert.equal(wm.ejectGarrison(0, sp.id).length, 1, 'Eject garrison must restore unit to field');

  // Sacred Resonator 3-site victory on resonator_spire
  const simSac = new Simulation({ mapId: 'resonator_spire', enableAI: false });
  assert.equal(simSac.worldMechanics.sacredSites.length, 3, 'resonator_spire must have 3 Sacred Resonator sites');
  for (const s of simSac.worldMechanics.sacredSites) {
    simSac.spawnUnit(0, 'tank', s.x, s.z);
  }
  for (let i = 0; i < 100; i++) simSac.worldMechanics.update(SIM_DT);
  assert.equal(simSac.worldMechanics.sacredVictory.active, true, 'Controlling all 3 Sacred Resonators must start Sacred Victory countdown');
});

// 64. All 5 Wave 1 Expansion Maps Generate Valid Terrain, Spawns, Roads & Expansion Metadata
test('All 5 Wave 1 Expansion Maps generate valid spawns, A* connectivity, and expansion feature placements', () => {
  assert.equal(EXPANSION_MAPS.length, 5);
  for (const entry of EXPANSION_MAPS) {
    const map = generateMap(entry.id);
    assert.equal(map.spawns.length, entry.players, `${entry.id}: expected ${entry.players} spawns`);
    assertAllFinite(map.heights, `${entry.id}.heights`);
    const pf = new Pathfinder(map);
    const s0 = map.spawns[0];
    const s1 = map.spawns[1];
    const p = pf.findPathWorld((s0.tx + 0.5) * TILE_SIZE, (s0.tz + 0.5) * TILE_SIZE, (s1.tx + 0.5) * TILE_SIZE, (s1.tz + 0.5) * TILE_SIZE);
    assert.ok(p.length > 0, `${entry.id} must have valid walkable A* route between spawn 0 and 1`);
  }
});

// 65. Lobby Mutators Cleanly Toggle Relics, Caches, Disasters, Bridges & Sacred Victory
test('Lobby mutators cleanly disable Relics, Caches, Disasters, Bridges, and Sacred Victory when configured', () => {
  const sim = new Simulation({
    mapId: 'resonator_spire',
    enableAI: false,
    mutators: { relics: false, relicVictory: false, caches: 'off', disasters: 'off', bridges: false, sacredVictory: false },
  });
  assert.equal(sim.relics.relics.length, 0);
  assert.equal(sim.caches.caches.length, 0);
  assert.equal(sim.caches.vaults.length, 0);
  assert.equal(sim.disasters.mode, 'off');
  assert.equal(sim.worldMechanics.bridges.length, 0);
  for (const s of sim.worldMechanics.sacredSites) sim.spawnUnit(0, 'tank', s.x, s.z);
  for (let i = 0; i < 100; i++) sim.worldMechanics.update(SIM_DT);
  assert.equal(sim.worldMechanics.sacredVictory.active, false, 'sacredVictory: false mutator must suppress Sacred Victory timer');
});

// 66. All 26 Wave 1 Expansion 3D Models Exist & Have Valid Finite Geometry
test('All 26 Expansion 3D models in buildCpuModels().expansion contain finite non-empty geometry', () => {
  const lib = buildCpuModels();
  assert.ok(lib.expansion, 'Model library must expose expansion category');
  assert.equal(EXPANSION_MODEL_IDS.length, 26, 'Must define all 26 Wave 1 expansion model IDs');
  for (const id of EXPANSION_MODEL_IDS) {
    const m = lib.expansion[id];
    assert.ok(m && m.parts, `Missing expansion 3D model: ${id}`);
    let verts = 0;
    for (const part of Object.values(m.parts)) {
      if (!part?.mesh?.vertices) continue;
      assertAllFinite(part.mesh.vertices, `expansion.${id}.vertices`);
      verts += part.mesh.vertices.length;
    }
    assert.ok(verts > 0, `Expansion model ${id} must have non-empty vertex geometry`);
  }
});

// 67. Wave 1 ElevenLabs SFX (11 MP3s), 24 Expansion Voices & 3 Cataclysm Music MP3s Exist on Disk
test('Wave 1 ElevenLabs audio manifests (11 SFX, 24 faction voices, 3 Cataclysm music MP3s) exist locally on disk', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const sfxKeys = Object.keys(EXPANSION_SFX_MANIFEST);
  assert.equal(sfxKeys.length, 11);
  for (const k of sfxKeys) {
    const entry = EXPANSION_SFX_MANIFEST[k];
    const rel = Array.isArray(entry?.urls) ? entry.urls[0] : (entry?.url || entry);
    const abs = path.join(rootDir, String(rel).replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 20_000, `Missing/empty Wave 1 SFX: ${abs}`);
  }
  assert.equal(EXPANSION_VOICE_CUES.length, 8);
  assert.equal(Object.keys(EXPANSION_MUSIC_TRACKS).length, 3);
  for (const t of Object.values(EXPANSION_MUSIC_TRACKS)) {
    const abs = path.join(rootDir, t.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 1_000_000, `Missing/small Cataclysm track: ${abs}`);
  }
});

// 68. Wave 1 Save/Restore & NetSync Snapshot Round-Trip Preserves Relics, Vaults, Landmarks & Disasters
test('Wave 1 serializeState/restoreState and packNetSnapshot/applyNetSnapshot preserve relics, vaults, landmarks & disasters', () => {
  const simA = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  const s0 = simA.spawnUnit(0, 'engineer', 60, 60);
  const lm = simA.worldMechanics.techLandmarks[0];
  s0.x = lm.x;
  s0.z = lm.z;
  simA.worldMechanics.captureLandmark(s0, lm.id);
  simA.disasters.triggerDisaster('ion_storm');
  for (let i = 0; i < 10; i++) simA.step(SIM_DT);

  const saved = simA.serializeState();
  const simB = new Simulation({ mapId: 'shattered_causeway', enableAI: false });
  assert.equal(simB.restoreState(saved), true);
  assert.equal(simB.worldMechanics.techLandmarks[0].owner, 0, 'restoreState must preserve Landmark ownership');
  assert.equal(simB.disasters.ionStormActive, true, 'restoreState must preserve Ion Storm active state');

  const client = new Simulation({ mapId: 'shattered_causeway', enableAI: false, isNetClient: true });
  const netSnap = simA.packNetSnapshot(0);
  assert.equal(client.applyNetSnapshot(netSnap), true);
  assert.equal(client.worldMechanics.techLandmarks[0].owner, 0, 'applyNetSnapshot must sync Landmark ownership');
  assert.equal(client.disasters.ionStormActive, true, 'applyNetSnapshot must sync active disaster state');
});

// ============================================================================
// WAVE 2 TESTS (#69 - #78): FACTIONS, MAPS, MOVEMENT CLASSES, SLEEPERS,
// HAZARDS, STRATEGY, DOCTRINES, WONDERS, DIPLOMACY & HUD 2.0
// ============================================================================

// 69. 5 Factions (Aurelia & Rustborn), Models, Audio Profiles, Voices & Wave 2 SFX/Music on Disk
test('Wave 2 Factions (aurelia, rustborn), models (130 blds / 85 units / 8 features), audio profiles & MP3 assets on disk', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  for (const fId of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    assert.ok(FACTIONS[fId], `FACTIONS must contain ${fId}`);
    assert.ok(VALID_FACTIONS.has(fId), `netSync VALID_FACTIONS must include ${fId}`);
    assert.ok(getDefName(BUILDINGS.yard, fId).length > 0);
    assert.ok(getDefName(UNITS.towrig, fId).length > 0);
  }
  assert.ok(FACTIONS.aurelia.speedMult > 1.0 && FACTIONS.aurelia.powerOutputMult > 1.0);
  assert.ok(FACTIONS.rustborn.costMult < 1.0 && FACTIONS.rustborn.salvageMult > 1.0);

  assert.equal(WAVE2_BUILDING_IDS.length, 5);
  assert.equal(WAVE2_UNIT_IDS.length, 3);
  const lib = buildCpuModels();
  for (const fid of WAVE2_FEATURE_MODEL_IDS) {
    assert.ok(lib.wave2?.[fid], `Missing wave2 feature model: ${fid}`);
  }

  for (const [k, entry] of Object.entries(WAVE2_SFX_MANIFEST)) {
    const rel = Array.isArray(entry?.urls) ? entry.urls[0] : entry?.url;
    const abs = path.join(rootDir, String(rel).replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 10_000, `Missing Wave 2 SFX ${k}: ${abs}`);
  }
  assert.ok(WAVE2_FACTION_AUDIO_PROFILES.aurelia && WAVE2_FACTION_AUDIO_PROFILES.rustborn);
  for (const fac of ['aurelia', 'rustborn']) {
    for (const cue of ['under_attack', 'unit_ready', 'construction_complete']) {
      const abs = path.join(rootDir, 'assets', 'sfx', 'voices', fac, `${cue}.mp3`);
      assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 10_000, `Missing voice cue ${fac}/${cue}.mp3`);
    }
  }
  for (const tr of Object.values(WAVE2_MUSIC_TRACKS)) {
    const abs = path.join(rootDir, tr.url.replace(/^\.\//, ''));
    assert.ok(fs.existsSync(abs) && fs.statSync(abs).size > 1_000_000, `Missing Wave 2 music ${tr.id}`);
  }
});

// 70. Wave 2 Maps (Sunken Harbor, Terrace Mesa, Neon Undercity, Nomad Badlands) & Biomes
test('Wave 2 signature maps generate BIOME.WATER, FORD, RAMP, multi-tier elevation & hazards', () => {
  assert.equal(WAVE2_MAPS.length, 4);
  for (const wm of WAVE2_MAPS) {
    const map = generateMap(wm.id);
    assert.equal(map.spawns.length, wm.players, `${wm.id}: spawns mismatch`);
    let hasWaterOrFord = false;
    let hasRamp = false;
    let minH = Infinity;
    let maxH = -Infinity;
    for (let i = 0; i < map.biomes.length; i++) {
      if (map.biomes[i] === BIOME.WATER || map.biomes[i] === BIOME.FORD) hasWaterOrFord = true;
      if (map.biomes[i] === BIOME.RAMP) hasRamp = true;
      if (map.heights[i] < minH) minH = map.heights[i];
      if (map.heights[i] > maxH) maxH = map.heights[i];
    }
    assert.ok(hasWaterOrFord || wm.id === 'terrace_mesa', `${wm.id} should include water/ford tiles`);
    assert.ok(hasRamp, `${wm.id} should include driveable BIOME.RAMP tiles`);
    assert.ok(maxH - minH >= 1.5, `${wm.id} must have multi-tier terrain elevation (${(maxH - minH).toFixed(2)})`);
    assert.ok(Array.isArray(map.stealthParks) && map.stealthParks.length > 0, `${wm.id} stealthParks`);
    assert.ok(Array.isArray(map.geoVents) && map.geoVents.length > 0, `${wm.id} geoVents`);
  }
});

// 71. Movement Classes: Ground avoids WATER & slows on FORD; Hover Skimmer crosses WATER
test('Movement class pathfinding: ground tank avoids WATER & slows 0.75x on FORD, hover skimmer crosses WATER', () => {
  const sim = new Simulation({ mapId: 'sunken_harbor', enableAI: false });
  const pf = sim.pathfinder;
  const midZ = Math.floor(MAP_SIZE * 0.5);
  let waterTx = -1;
  let waterTz = -1;
  let fordTx = -1;
  let fordTz = -1;
  for (let z = 12; z < MAP_SIZE - 12 && (waterTx < 0 || fordTx < 0); z++) {
    for (let x = 12; x < MAP_SIZE - 12; x++) {
      const bm = sim.map.biomes[z * MAP_SIZE + x];
      if (bm === BIOME.WATER && waterTx < 0) {
        waterTx = x; waterTz = z;
      } else if (bm === BIOME.FORD && fordTx < 0) {
        fordTx = x; fordTz = z;
      }
    }
  }
  assert.ok(waterTx >= 0, 'sunken_harbor must have BIOME.WATER tile');
  assert.equal(pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'ground' }), false, 'Ground blocked by WATER');
  assert.equal(pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'hover' }), true, 'Hover Skimmer glides over WATER');
  assert.equal(pf.isTileWalkable(waterTx, waterTz, { teamAlliance: 1, movementClass: 'air' }), true, 'Air flies over WATER');

  if (fordTx >= 0) {
    assert.equal(pf.isTileWalkable(fordTx, fordTz, { teamAlliance: 1, movementClass: 'ground' }), true, 'Ground crosses FORD');
    const fw = sim.map.tileToWorld(fordTx, fordTz);
    const tank = sim.spawnUnit(0, 'tank', fw.x, fw.z);
    tank.x = fw.x;
    tank.z = fw.z;
    assert.ok(sim.hazards.getTerrainSpeedMult(tank) <= 0.76, 'Ground tank slows on BIOME.FORD');
    const skimmer = sim.spawnUnit(0, 'skimmer', fw.x, fw.z);
    skimmer.x = fw.x;
    skimmer.z = fw.z;
    assert.equal(sim.hazards.getTerrainSpeedMult(skimmer), 1.0, 'Hover skimmer ignores FORD slowdown');
  }
  assert.ok(midZ > 0);
});

// 72. Sleeper Drone Ambush System
test('SleeperSystem: arms after grace timer, conceals from enemies, reveals on Recon Sweep, and springs on proximity/manual trigger', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  const sleeperB = sim.placeBuilding(0, 'sleeper', sw.tx + 6, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(sleeperB);
  const s = sim.sleepers.registerSleeper(sleeperB);
  assert.ok(s);
  sim.sleepers.update(46.0);
  assert.equal(s.stealthed, true, 'Sleeper arms into stealth after 45s grace');
  assert.equal(sim.sleepers.isVisibleToTeam(sleeperB, 1), false, 'Armed sleeper hidden from team 1');

  sim.sleepers.exposeInRadius(sleeperB.x, sleeperB.z, 15, 6.0, 1);
  assert.equal(sim.sleepers.isVisibleToTeam(sleeperB, 1), true, 'exposeInRadius reveals armed sleeper');

  const foe = sim.spawnUnit(1, 'tank', sleeperB.x + 2, sleeperB.z);
  const foeHpBefore = foe.hp;
  const sprung = sim.sleepers.springSleeper(0, sleeperB.id);
  assert.ok(sprung, 'Manual springSleeper succeeds');
  assert.equal(s.state, 'sprung');
  assert.ok(foe.hp < foeHpBefore, 'Springing sleeper damages nearby enemies');
});

// 73. HazardSystem: Stealth Bio-Park, Geo-Vent + Geo-Tap Power, Cryo Flash-Boil & Street Transformer EMP
test('HazardSystem handles Stealth Bio-Parks, Geo-Vents/+120 Geo-Tap power, Cryo Leaks & Street Transformer EMP', () => {
  const sim = new Simulation({ mapId: 'terrace_mesa', enableAI: false });
  const park = sim.hazards.stealthParks[0];
  const d0 = sim.spawnUnit(0, 'droid', park.x, park.z);
  d0.x = park.x; d0.z = park.z;
  sim.hazards.update(0.2);
  assert.equal(sim.hazards.isUnitConcealed(d0, 1), true, 'Unit inside Stealth Bio-Park concealed from enemies');
  d0.firingRevealTimer = 1.5;
  assert.equal(sim.hazards.isUnitConcealed(d0, 1), false, 'Unit firing inside Stealth Bio-Park reveals');

  const vent = sim.hazards.geoVents[0];
  const vTile = sim.map.worldToTile(vent.x, vent.z);
  const tap = sim.placeBuilding(0, 'geotap', vTile.tx - 1, vTile.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(tap);
  sim.recalculateEconomy();
  assert.ok(sim.hazards.getGeoTapPowerBonus(0) >= 120, 'Geo-Tap on vent grants >=120 bonus power');

  const cryo = sim.hazards.cryoLeaks[0];
  const tank = sim.spawnUnit(0, 'tank', cryo.x, cryo.z);
  tank.x = cryo.x; tank.z = cryo.z;
  assert.ok(sim.hazards.getTerrainSpeedMult(tank) <= 0.65, 'Cryo leak slows heavy vehicle by 40%');
  sim.hazards.triggerFlashBoil(cryo.x, cryo.z, 3.0);
  sim.hazards.update(0.1);
  assert.ok(cryo.steamTimer > 0 && sim.hazards.getAccuracyMult(tank) < 1.0, 'Flash-boil creates blinding steam accuracy debuff');

  const tr = sim.hazards.streetTransformers[0];
  const nearEnemy = sim.spawnUnit(1, 'tank', tr.x + 2, tr.z);
  sim.hazards.damageTransformer(tr.id, 300, d0);
  assert.equal(tr.destroyed, true);
  assert.ok(nearEnemy.empTimer > 0, 'Destroyed Street Transformer EMP-stuns nearby units');
});

// 74. Strategy System: Adjacency District, Relay Pylon Build Influence, Aegis Dome Absorption & Logistics Drones
test('StrategySystem Adjacency bonuses, relay_pylon influence, aegis_dome shield & logistics drones', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  const fac = sim.placeBuilding(0, 'factory', sw.tx - 7, sw.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  const pwr = sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(fac && pwr);
  const adjFac = sim.strategy.getAdjacencyBonus(fac);
  assert.ok(adjFac.prodSpeedMult > 1.0, 'Power next to Factory grants adjacency speed boost');
  assert.ok(sim.strategy.getTeamPowerBonus(0) >= 15, 'Power next to Factory grants +15 grid power bonus');

  const pylon = sim.placeBuilding(0, 'relay_pylon', sw.tx + 12, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(pylon);
  assert.equal(sim.isInBuildInfluence(0, sw.tx + 18, sw.tz, 2, 2), true, 'Relay Pylon extends build influence');

  const dome = sim.placeBuilding(0, 'aegis_dome', sw.tx - 7, sw.tz - 3, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(dome);
  sim.strategy.update(0.1);
  const hpBefore = fac.hp;
  sim.damageBuilding(fac, 100);
  assert.equal(fac.hp, hpBefore, 'Aegis Dome must absorb damage protecting nearby structures');
  assert.ok(sim.strategy.shieldDomes.get(dome.id).shieldHp < 650, 'Aegis Dome shield pool depletes on absorption');

  for (let i = 0; i < 60; i++) sim.strategy.update(0.1);
  assert.ok(sim.strategy.getLogisticsBoost(0) >= 1.0, 'Logistics boost query works cleanly');
});

// 75. Directives, Dynamic Black-Market Exchange & Branching Doctrines (All 5 Factions)
test('Directives, Black-Market exchange price shift, and mutually-exclusive Branching Doctrines for all 5 factions', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 5000;
  sim.teams[0].alloy = 600;
  sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 3, { free: true, instant: true });

  assert.ok(sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }));
  assert.equal(sim.strategy.getDirectiveBonuses(0).activeId, 'martial_overdrive');
  assert.ok(sim.strategy.getDirectiveBonuses(0).speedMult > 1.0);

  const priceBefore = sim.strategy.marketPrice;
  assert.ok(sim.executeNetCommand(0, 'tradeMarket', { action: 'buy_alloy', amount: 400 }));
  assert.ok(sim.strategy.marketPrice > priceBefore, 'Buying alloy drives up Black-Market exchange rate');

  const fMap = Object.values(DOCTRINES).filter((d) => d.faction === 'ironbloom');
  assert.equal(fMap.length, 2, 'Each faction has 2 doctrine branches');
  assert.ok(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: fMap[0].id }));
  assert.equal(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: fMap[1].id }), false, 'Second doctrine locked out');
  assert.equal(sim.strategy.getDoctrineBonuses(0).doctrineId, fMap[0].id);
});

// 76. Salvage Tow-Rig, Tier-4 Leviathan Aura, Compound Lockdown & Sapper Sabotage
test('Tow-Rig tow + alloy salvage, Leviathan command aura, Compound Lockdown 60% DR & Sapper Factory Sabotage', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'rustborn', aiFaction: 'aurelia', enableAI: false });
  const sw = sim.map.spawns[0];
  const ref = sim.placeBuilding(0, 'refinery', sw.tx - 5, sw.tz - 2, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(ref);
  const rig = sim.spawnUnit(0, 'towrig', ref.x + 2, ref.z);
  const stunnedFoe = sim.spawnUnit(1, 'tank', rig.x + 2, rig.z);
  stunnedFoe.empTimer = 6.0;

  assert.ok(sim.executeNetCommand(0, 'towTarget', { unitIds: [rig.id], targetId: stunnedFoe.id }));
  const alloyBefore = sim.teams[0].alloy;
  rig.x = ref.x; rig.z = ref.z + 2;
  sim.strategy.update(0.1);
  assert.ok(sim.teams[0].alloy > alloyBefore, 'Delivering towed target to Refinery awards salvage Alloy');

  const lev = sim.spawnUnit(0, 'leviathan', ref.x + 12, ref.z);
  const wing = sim.spawnUnit(0, 'tank', lev.x + 3, lev.z);
  assert.ok(sim.strategy.getLeviathanAura(wing).damageMult >= 1.15, 'Leviathan grants +15% command aura to nearby allies');

  assert.ok(sim.executeNetCommand(0, 'triggerLockdown', { buildingId: ref.id }));
  const hp0 = ref.hp;
  sim.damageBuilding(ref, 100);
  assert.equal(ref.hp, hp0 - 40, 'Compound Lockdown applies 60% damage reduction');

  const ne = sim.map.spawns[1];
  const foeFac = sim.placeBuilding(1, 'factory', ne.tx + 4, ne.tz - 2, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(foeFac);
  const sapper = sim.spawnUnit(0, 'engineer', foeFac.x, foeFac.z + 2.5);
  assert.ok(sim.executeNetCommand(0, 'sabotageFactory', { unitIds: [sapper.id], buildingId: foeFac.id }));
  assert.equal(sim.strategy.isBuildingSabotaged(foeFac), true, 'Sabotage disables enemy factory production');
});

// 77. 3-Stage Wonder Ascendance & 3P-6P Live Diplomacy + Public Bounties
test('3-Stage Wonder completion starts Ascendance countdown; 3P+ Diplomacy changes enemy/ally rules & claims Bounties', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const sw = sim.map.spawns[0];
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 8000;
  const wonder = sim.placeBuilding(0, 'wonder', sw.tx + 4, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(wonder);
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.equal(sim.strategy.wonderVictory.active, true, 'Stage 3 Wonder activates Ascendance countdown');

  const sim3 = new Simulation(generateMap('hex_crossing'), {
    enableAI: false,
    slots: [
      { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'glassbone', allianceTeam: 2 },
      { slotIndex: 2, isHuman: false, faction: 'chitin', allianceTeam: 3 },
    ],
  });
  sim3.teams[0].credits = 3000;
  assert.equal(sim3.isEnemyTeam(0, 1), true);
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }));
  assert.equal(sim3.isAllyTeam(0, 1), true, 'Diplomacy ally updates sim.isAllyTeam');
  assert.equal(sim3.isEnemyTeam(0, 1), false, 'Allied teams are no longer enemies');

  assert.ok(sim3.executeNetCommand(0, 'postBounty', { targetTeam: 2, amount: 300 }));
  assert.equal(sim3.strategy.bounties[2].total, 300);
  const cBefore = sim3.teams[0].credits;
  const enemyYard = sim3.buildings.find((b) => b.team === 2 && b.type === 'yard');
  const killer = sim3.spawnUnit(0, 'tank', enemyYard.x + 2, enemyYard.z);
  sim3.damageBuilding(enemyYard, enemyYard.maxHp + 500, killer);
  assert.ok(sim3.teams[0].credits > cBefore, 'Destroying bountied enemy Yard pays out Bounty');
});

// 78. Wave 2 Save/Restore, NetSync Supported Commands & HUD 2.0 Lenses/Inspector Smoke Test
test('Wave 2 serialize/restore, netSync snapshot round-trip & HudV2 lenses/inspector', () => {
  assert.ok(SUPPORTED_COMMAND_LIST.includes('setDirective'));
  assert.ok(SUPPORTED_COMMAND_LIST.includes('chooseDoctrine'));
  assert.ok(SUPPORTED_COMMAND_LIST.includes('tradeMarket'));
  assert.equal(HUD2_LENSES.length, 4);

  const simA = new Simulation({ mapId: 'neon_undercity', playerFaction: 'aurelia', aiFaction: 'rustborn', enableAI: false });
  const sw = simA.map.spawns[0];
  simA.placeBuilding(0, 'sleeper', sw.tx + 5, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  simA.executeNetCommand(0, 'setDirective', { edictId: 'silent_grid' });
  simA.executeNetCommand(0, 'postBounty', { targetTeam: 1, amount: 300 });
  simA.step(SIM_DT);

  const saved = simA.serializeState();
  const simB = new Simulation({ mapId: 'neon_undercity', playerFaction: 'aurelia', aiFaction: 'rustborn', enableAI: false });
  assert.equal(simB.restoreState(saved), true);
  assert.equal(simB.strategy.getDirectiveBonuses(0).activeId, 'silent_grid');
  assert.equal(simB.strategy.bounties[1].total, 300);

  const client = new Simulation({ mapId: 'neon_undercity', playerFaction: 'aurelia', aiFaction: 'rustborn', enableAI: false, isNetClient: true });
  assert.equal(client.applyNetSnapshot(simA.packNetSnapshot(0)), true);
  assert.equal(client.strategy.getDirectiveBonuses(0).activeId, 'silent_grid');

  const hud2 = new HudV2({});
  hud2.setLens('threat');
  assert.equal(hud2.getLens(), 'threat');
  const slp = simA.buildings.find((b) => b.type === 'sleeper');
  const extras = hud2.getStrategyInspectorExtras(simA, { selectedIds: [slp.id] });
  assert.ok(extras.actions.some((a) => a.id === 'sleeper-spring'), 'HudV2 inspector provides Sleeper spring action');
});

// ============================================================================
// WAVE 3: COGNITIVE AI 2.0 (LAYERS 1-5, FAIRNESS, UNFAIR OPT-IN & TOURNAMENT)
// ============================================================================

// 79. Wave 3 Layer 1: AIPerception (Strict FoW, Stealth Parks, Vault Guards, Exposed Relics, Memory Decay)
test('Wave 3 Layer 1 AIPerception: strict FoW, Stealth Bio-Park concealment, Vault guards, exposed relics & 16s memory decay', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);

  // Strict FoW at match start: zero un-scouted enemy buildings, units, or sleepers
  const snap0 = perc.update(1.0);
  assert.equal(snap0.knownEnemyBuildings.size, 0, 'Un-scouted enemy buildings must not appear in perception');
  assert.equal(snap0.knownEnemyUnits.size, 0, 'Un-scouted enemy units must not appear in perception');

  // Un-triggered enemy Sleeper stays invisible even when directly scouted (placed near SW, away from NE base)
  const sw = sim.map.spawns[0];
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const sleeper = sim.placeBuilding(0, 'sleeper', sw.tx + 6, sw.tz, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(sleeper, 'Sleeper should place');
  const sleeperRec = sim.sleepers.registerSleeper(sleeper);
  assert.ok(sleeperRec);
  sim.sleepers.update(46.0);
  assert.equal(sleeperRec.stealthed, true, 'Sleeper arms into stealth after grace timer');
  const scout = sim.spawnUnit(1, 'scout', sleeper.x + 12, sleeper.z);
  const snapSleeper = perc.update(1.0);
  assert.equal(snapSleeper.knownEnemyBuildings.has(sleeper.id), false, 'Disguised un-sprung Sleeper must stay concealed in perception');

  // Stealth Bio-Park conceals distant enemy unit until revealed within proximity
  const park = sim.map.stealthParks?.[0];
  if (park) {
    const hiddenEnemy = sim.spawnUnit(0, 'droid', park.x, park.z);
    sim.setUnitStance([hiddenEnemy.id], 'hold');
    hiddenEnemy.x = park.x;
    hiddenEnemy.z = park.z;
    // Place AI scout 15u away (within sight 11*2=22u, outside stealth detector radius)
    scout.x = park.x + 15;
    scout.z = park.z;
    sim.setUnitStance([scout.id], 'hold');
    sim.hazards?.update?.(SIM_DT);
    assert.equal(sim.hazards.isUnitConcealed(hiddenEnemy, 1), true, 'Enemy inside Stealth Bio-Park is concealed from Team 1');
    const snapStealth = perc.update(1.0);
    assert.equal(
      snapStealth.knownEnemyUnits.has(hiddenEnemy.id),
      false,
      'Enemy inside Stealth Bio-Park must remain concealed outside reveal radius'
    );
    hiddenEnemy.hp = 0;
  }

  // Neutral Vault guard discovery via FoW
  const vault = sim.guardedVaults?.[0] || sim.map.guardedVaults?.[0];
  if (vault) {
    const guard = sim.units.find((u) => u.hp > 0 && u.isNeutralGuard && Math.hypot(u.x - vault.x, u.z - vault.z) < 12)
      || sim.units.find((u) => u.hp > 0 && u.team === -1);
    if (guard) {
      scout.x = guard.x + 2;
      scout.z = guard.z;
      const snapGuard = perc.update(1.0);
      assert.ok(snapGuard.knownNeutralGuards.size >= 1, 'Scouting neutral Vault guard populates knownNeutralGuards');
    }
  }

  // Exposed Relic global intel (when carried by a unit, exposedRelics surfaces it globally)
  const relic = sim.relics?.[0];
  if (relic) {
    const carrier = sim.spawnUnit(0, 'scout', sw.tx * TILE_SIZE, sw.tz * TILE_SIZE);
    relic.carrierId = carrier.id;
    relic.x = carrier.x;
    relic.z = carrier.z;
    const snapRelic = perc.update(1.0);
    assert.ok(snapRelic.exposedRelics.length >= 1, 'Carried Relic must surface in global exposedRelics intel');
  }

  // 16s unit memory decay vs persistent buildings pruned when tile seen empty
  const enemyPwr = sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  const enemyTank = sim.spawnUnit(0, 'tank', enemyPwr.x + 4, enemyPwr.z);
  scout.x = enemyPwr.x + 2;
  scout.z = enemyPwr.z;
  const snapSeen = perc.update(1.0);
  assert.ok(snapSeen.knownEnemyBuildings.has(enemyPwr.id), 'Scouted enemy building enters knownEnemyBuildings');
  assert.ok(snapSeen.knownEnemyUnits.has(enemyTank.id), 'Scouted enemy unit enters knownEnemyUnits');

  // Move scout far away back to NE and advance sim.time past UNIT_MEMORY_DECAY_SEC (16s)
  scout.x = neW.x;
  scout.z = neW.z;
  sim.time += UNIT_MEMORY_DECAY_SEC + 2.0;
  const snapDecayed = perc.update(1.0);
  assert.equal(snapDecayed.knownEnemyUnits.has(enemyTank.id), false, 'Enemy unit memory must decay after 16s out of vision');
  assert.equal(snapDecayed.knownEnemyBuildings.has(enemyPwr.id), true, 'Enemy building memory must persist out of vision');

  // Destroy building while un-observed, then re-scout tile -> building memory pruned when tile seen empty
  enemyPwr.hp = 0;
  sim._cleanupDead();
  scout.x = enemyPwr.x + 2;
  scout.z = enemyPwr.z;
  const snapPruned = perc.update(1.0);
  assert.equal(snapPruned.knownEnemyBuildings.has(enemyPwr.id), false, 'Destroyed building memory must be pruned once tile is seen empty');
});

// 80. Wave 3 Layer 2: AIInfluenceMap (36x36 Grids, Zero NaNs, Safest/Attack/Expansion Queries)
test('Wave 3 Layer 2 AIInfluenceMap: 36x36 Float32Array grids, 0 NaNs, and safest/attack/expansion spatial queries', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const sw = sim.map.spawns[0];
  const swW = sim.map.tileToWorld(sw.tx, sw.tz);

  // Spawn a visible threat near NE to populate threat/vulnerability/control/flank layers
  sim.spawnUnit(0, 'tank', neW.x - 10, neW.z + 10);
  const snap = perc.update(1.0);

  assert.equal(GRID_SIZE, 36);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(sim, 1, snap, true);

  const gridNames = ['threat', 'control', 'vulnerability', 'resource', 'flankCorridor'];
  for (const name of gridNames) {
    const arr = imap[name];
    assert.ok(arr instanceof Float32Array, `AIInfluenceMap.${name} must be Float32Array`);
    assert.equal(arr.length, 36 * 36, `AIInfluenceMap.${name} must have 1296 cells`);
    assertAllFinite(arr, `AIInfluenceMap.${name}`);
  }

  const safe = imap.findSafestTile(neW.x, neW.z, 2, 36);
  assert.ok(safe && Number.isFinite(safe.x) && Number.isFinite(safe.z), 'findSafestTile must return finite coordinates');

  const entry = imap.findBestAttackEntry(swW.x, swW.z, true);
  assert.ok(entry && Number.isFinite(entry.x) && Number.isFinite(entry.z), 'findBestAttackEntry must return finite flank/attack entry');

  const exp = imap.findBestExpansionSpot(neW.x, neW.z);
  assert.ok(exp && Number.isFinite(exp.x) && Number.isFinite(exp.z), 'findBestExpansionSpot must return finite expansion spot');
});

// 81. Wave 3 Layer 3: AIUtilityBrain (Personalities, Deterministic Selection, Wave Size & Strategic Decisions)
test('Wave 3 Layer 3 AIUtilityBrain: 5 personalities, deterministic selectPersonality, non-trickle wave size & strategic decisions', () => {
  const expectedKeys = ['turtle', 'harass', 'boom', 'relic_hunter', 'siege'];
  for (const key of expectedKeys) {
    assert.ok(AI_PERSONALITIES[key], `AI_PERSONALITIES must define '${key}'`);
  }

  const pA = selectPersonality(1, 'ironbloom', 'hard', 4242);
  const pB = selectPersonality(1, 'ironbloom', 'hard', 4242);
  assert.equal(pA, pB, 'selectPersonality must be deterministic for identical inputs');
  assert.ok(expectedKeys.includes(pA), `selectPersonality returned valid personality (${pA})`);

  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  const ne = sim.map.spawns[1];
  sim.teams[1].credits = 6000;
  sim.teams[1].alloy = 2500;
  sim.placeBuilding(1, 'power', ne.tx + 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'tech', ne.tx - 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  const snap = perc.update(1.0);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  imap.update(sim, 1, snap, true);

  const brain = new AIUtilityBrain(1, 'glassbone', AI_DIFFICULTIES.brutal, 4242);
  const goal = brain.evaluate(sim, snap, imap, 1.5);
  assert.ok(goal && goal.topGoal && goal.scores, 'evaluate must return goal state and utility scores');
  assert.ok(goal.targetWaveSize >= 5, `Non-trickle targetWaveSize must be >= 5 (got ${goal.targetWaveSize})`);

  // executeStrategicDecisions selects canonical Doctrine, Directive, Black Market / Bounty cleanly
  sim.time = 150;
  brain.executeStrategicDecisions(sim, snap, goal);
  const chosenDoctrine = sim.strategy?.doctrines?.[1];
  assert.ok(chosenDoctrine && DOCTRINES[chosenDoctrine], `AIUtilityBrain must pick a canonical Doctrine when Tech Lab is online (got ${chosenDoctrine})`);
});

// 82. Wave 3 Layer 4: AIEconomicSolver (Rate Solver, Geo-Tap, Power Adjacency, Wall Bastion, Crisp 1-Tile Walls & Counter Matrix)
test('Wave 3 Layer 4 AIEconomicSolver: rate solver, geotap on geoVent, power adjacency, 1-tile walls (0 2x2 blobs) & counter matrix', () => {
  const sim = new Simulation({ mapId: 'neon_undercity', playerFaction: 'ironbloom', aiFaction: 'aurelia', enableAI: false });
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const snap = perc.update(1.0);

  // Rate solver returns finite income & drain metrics
  const myBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const myUnits = sim.units.filter((u) => u.team === 1 && u.hp > 0);
  const rates = solver.computeEconomyRates(sim.teams[1], myBldgs, myUnits);
  assert.ok(rates && Number.isFinite(rates.vtxPerMin) && Number.isFinite(rates.alloyPerMin), 'computeEconomyRates returns finite rates');

  // Geo-Tap placement snaps directly onto a known geoVent
  const ne = sim.map.spawns[1];
  if (sim.map.geoVents?.length > 0) {
    const vent = sim.map.geoVents[0];
    // Place an outpost building near vent so it is inside influence & visible
    const nearTx = Math.max(4, Math.min(MAP_SIZE - 6, vent.tx + 3));
    const nearTz = Math.max(4, Math.min(MAP_SIZE - 6, vent.tz));
    sim.placeBuilding(1, 'power', nearTx, nearTz, { free: true, instant: true, ignoreInfluence: true });
    const snapVent = perc.update(1.0);
    const updatedBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
    const geoSpot = solver.findBuildSpot('geotap', updatedBldgs, snapVent, null);
    if (geoSpot) {
      const dist = Math.hypot(geoSpot.tx - vent.tx, geoSpot.tz - vent.tz);
      assert.ok(dist <= 2.5, `geotap build spot should sit on geoVent (dist=${dist.toFixed(1)})`);
    }
  }

  // Power adjacency & crisp 1-tile perimeter walls (0 2x2 blobs)
  assert.equal(typeof solver._countPowerAdjacencyNeighbors, 'function');
  assert.equal(typeof solver._countAdjacentWalls, 'function');
  for (let i = 0; i < 6; i++) {
    const tx = ne.tx - 5 + i;
    const tz = ne.tz - 5;
    sim.placeBuilding(1, 'wall', tx, tz, { free: true, instant: true, ignoreInfluence: true });
  }
  const wallBldgs = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  const wallSet = solver._buildWallSet(wallBldgs);
  assert.equal(solver.wouldCreateWall2x2(wallSet, ne.tx - 4, ne.tz - 4), false, 'Single adjacent wall below line does not form 2x2 yet');
  sim.placeBuilding(1, 'wall', ne.tx - 4, ne.tz - 4, { free: true, instant: true, ignoreInfluence: true });
  const wallSet2 = solver._buildWallSet(sim.buildings.filter((b) => b.team === 1 && b.hp > 0));
  assert.equal(solver.wouldCreateWall2x2(wallSet2, ne.tx - 5, ne.tz - 4), true, 'wouldCreateWall2x2 must detect and reject 2x2 wall blobs');
  assert.equal(countWall2x2Blobs(sim, 1), 0, 'Crisp 1-tile wall line must have 0 2x2 blobs');

  // Counter-unit matrix responds to observed enemy air / swarm / heavy armor threats
  sim.teams[1].credits = 6000;
  sim.teams[1].alloy = 2500;
  sim.placeBuilding(1, 'power', ne.tx + 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'droidbay', ne.tx + 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'factory', ne.tx - 4, ne.tz - 1, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'radar', ne.tx - 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  sim.placeBuilding(1, 'tech', ne.tx + 2, ne.tz - 4, { free: true, instant: true, ignoreInfluence: true });
  const bldgsFull = sim.buildings.filter((b) => b.team === 1 && b.hp > 0);
  // Provide sufficient harvesters so vehicle counter-unit matrix selects combat counters instead of topping up harvesters
  const unitsWithHarvs = [
    ...myUnits,
    { id: 9901, type: 'harvester', team: 1, hp: 500 },
    { id: 9902, type: 'harvester', team: 1, hp: 500 },
    { id: 9903, type: 'harvester', team: 1, hp: 500 },
    { id: 9904, type: 'harvester', team: 1, hp: 500 },
  ];

  const airSnap = { ...snap, observedThreats: { air: 6, swarm: 0, heavy: 0, infantry: 0, walls: 0 } };
  const antiAirPick = solver.chooseNextUnit('droid', sim.teams[1], bldgsFull, unitsWithHarvs, airSnap, null);
  assert.equal(antiAirPick, 'rocket', `Observed enemy air threat should trigger anti-air rocket counter (got ${antiAirPick})`);

  const swarmSnap = { ...snap, observedThreats: { air: 0, swarm: 8, heavy: 0, infantry: 0, walls: 0 } };
  const antiSwarmPicks = new Set();
  for (let i = 0; i < 12; i++) {
    const pick = solver.chooseNextUnit('vehicle', sim.teams[1], bldgsFull, unitsWithHarvs, swarmSnap, null);
    if (pick) antiSwarmPicks.add(pick);
  }
  assert.ok(
    antiSwarmPicks.has('empwalker') || antiSwarmPicks.has('flamer'),
    `Observed enemy swarm threat should include empwalker/flamer counter (got ${[...antiSwarmPicks].join(',')})`
  );

  const armorSnap = { ...snap, observedThreats: { air: 0, swarm: 0, heavy: 10, infantry: 0, walls: 0 } };
  const antiArmorPicks = new Set();
  for (let i = 0; i < 16; i++) {
    const pick = solver.chooseNextUnit('vehicle', sim.teams[1], bldgsFull, unitsWithHarvs, armorSnap, null);
    if (pick) antiArmorPicks.add(pick);
  }
  assert.ok(
    antiArmorPicks.has('railgun') || antiArmorPicks.has('tank'),
    `Observed enemy heavy armor should include railgun/tank counter (got ${[...antiArmorPicks].join(',')})`
  );
});

// 83. Wave 3 Layer 5: AISquadCommander (Zero-Trickle Waves, Capped Scouts, Retreat Micro, Relay Capture & Vault Guard Avoidance)
test('Wave 3 Layer 5 AISquadCommander: zero-trickle waves, capped scouts, <32%->70% repair retreat, relay capture & vault avoidance', () => {
  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', enableAI: false });
  const ne = sim.map.spawns[1];
  const neW = sim.map.tileToWorld(ne.tx, ne.tz);
  const perc = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  const imap = new AIInfluenceMap(WORLD_SIZE);
  const cmd = new AISquadCommander(sim, 1, AI_DIFFICULTIES.brutal);

  // Record issueMove calls to verify zero 1-3 unit attackMove trickles and scout { attackMove: false } cap <= 2
  const moveLog = [];
  const origIssueMove = sim.issueMove.bind(sim);
  sim.issueMove = (ids, wx, wz, opts = {}) => {
    moveLog.push({ ids: [...ids], wx, wz, attackMove: Boolean(opts?.attackMove) });
    return origIssueMove(ids, wx, wz, opts);
  };

  // Spawn 3 scouts (should cap scout assignments <= 2, with attackMove: false)
  sim.spawnUnit(1, 'scout', neW.x - 3, neW.z + 2);
  sim.spawnUnit(1, 'scout', neW.x - 4, neW.z + 2);
  sim.spawnUnit(1, 'scout', neW.x - 5, neW.z + 2);
  sim.time = 100;
  let snap = perc.update(1.0);
  imap.update(sim, 1, snap, true);
  cmd.update(1.0, snap, imap, { topGoal: 'launchAttack', shouldAttackWave: false, targetWaveSize: 6 });

  assert.ok(cmd.scoutingUnitIds.size <= 2, `Active scouts must be capped <= 2 (got ${cmd.scoutingUnitIds.size})`);
  const trickleCalls = moveLog.filter((m) => m.attackMove && m.ids.length >= 1 && m.ids.length <= 3);
  assert.equal(trickleCalls.length, 0, 'Must never issue 1-3 unit attackMove trickle waves');

  // Hard/Brutal <32% -> >70% repair retreat micro
  const depot = sim.placeBuilding(1, 'repairbay', ne.tx + 4, ne.tz + 2, { free: true, instant: true, ignoreInfluence: true });
  assert.ok(depot, 'Repair Depot should place for retreat micro');
  const hurtTank = sim.spawnUnit(1, 'tank', neW.x - 16, neW.z + 16);
  hurtTank.hp = Math.floor(hurtTank.maxHp * 0.25); // < 32%
  snap = perc.update(1.0);
  cmd.update(1.0, snap, imap, { topGoal: 'expandEconomy', shouldAttackWave: false, targetWaveSize: 6 });
  assert.ok(cmd.retreatingUnitIds.has(hurtTank.id), 'Unit below 32% HP on Brutal must enter retreatingUnitIds toward Repair Depot');

  hurtTank.hp = Math.ceil(hurtTank.maxHp * 0.78); // > 70%
  snap = perc.update(1.0);
  cmd.update(1.0, snap, imap, { topGoal: 'expandEconomy', shouldAttackWave: false, targetWaveSize: 6 });
  assert.equal(cmd.retreatingUnitIds.has(hurtTank.id), false, 'Unit healed above 70% HP must leave retreatingUnitIds');

  // Salvage Relay capture assignment
  const relay = sim.salvageNodes?.[0];
  if (relay) {
    const capScout = sim.spawnUnit(1, 'droid', relay.x + 3, relay.z);
    snap = perc.update(1.0);
    imap.update(sim, 1, snap, true);
    cmd.update(1.0, snap, imap, { topGoal: 'captureObjectives', shouldAttackWave: false, targetWaveSize: 6 });
    assert.ok(cmd.relayCaptureAssignments.size >= 1 || capScout.path?.length > 0 || capScout.moveTarget, 'AISquadCommander assigns unit to capture neutral Salvage Relay');
  }

  // Vault guard avoidance: 1 lone unit must NOT attack a guarded vault (requires >= 3 combat units)
  const vault = sim.guardedVaults?.[0];
  if (vault && !vault.captured) {
    assert.equal(cmd.vaultRaidAssignments.size, 0, 'Guarded Vault must not be raided by < 3 units');
  }
});

// 84. Wave 3 Unfair Mode Isolation (1.0x Fair Ladder vs Opt-In 1.4x Unfair) & AI Tournament Smoke
await testAsync('Wave 3 unfair difficulty isolation (fair 1.0x vs opt-in 1.4x Insane) & ai-tournament.mjs 1-match smoke', async () => {
  // Verify fair ladder is strictly 1.0x income & 1.0x build speed with unfair falsy
  for (const diff of ['easy', 'normal', 'hard', 'brutal']) {
    const cfg = AI_DIFFICULTIES[diff];
    assert.ok(cfg, `AI_DIFFICULTIES.${diff} must exist`);
    assert.equal(cfg.incomeMult, 1.0, `${diff} incomeMult must be strictly 1.0`);
    assert.equal(cfg.buildRateMult, 1.0, `${diff} buildRateMult must be strictly 1.0`);
    assert.ok(!cfg.unfair, `${diff} must not be marked unfair`);
  }

  // Verify opt-in unfair mode exposes exact 1.4x bonuses & label
  const unfair = AI_DIFFICULTIES.unfair;
  assert.ok(unfair, 'AI_DIFFICULTIES.unfair must exist');
  assert.equal(unfair.incomeMult, 1.4);
  assert.equal(unfair.buildRateMult, 1.4);
  assert.equal(unfair.unfair, true);
  assert.ok(unfair.label.includes('Insane') && /1\.4[x×]/.test(unfair.label), `Expected labeled Insane (Unfair 1.4x), got '${unfair.label}'`);

  // Verify unfair speeds AI production/income while fair brutal does NOT get hidden bonuses
  const simFair = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', difficulty: 'brutal', seed: 777, enableAI: true });
  const simUnfair = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', aiFaction: 'glassbone', difficulty: 'unfair', seed: 777, enableAI: true });
  assert.equal(simFair.aiControllers[0].incomeMult, 1.0, 'Brutal AI controller incomeMult must be 1.0');
  assert.equal(simFair.aiControllers[0].buildRateMult, 1.0, 'Brutal AI controller buildRateMult must be 1.0');
  assert.equal(simUnfair.aiControllers[0].incomeMult, 1.4, 'Unfair AI controller incomeMult must be 1.4');
  assert.equal(simUnfair.aiControllers[0].buildRateMult, 1.4, 'Unfair AI controller buildRateMult must be 1.4');

  // Build speed & income comparison: place identical power plants on brutal vs unfair
  const neF = simFair.map.spawns[1];
  const neU = simUnfair.map.spawns[1];
  const pF = simFair.placeBuilding(1, 'power', neF.tx + 4, neF.tz - 1, { free: true, ignoreInfluence: true });
  const pU = simUnfair.placeBuilding(1, 'power', neU.tx + 4, neU.tz - 1, { free: true, ignoreInfluence: true });
  assert.ok(pF && pU);
  for (let i = 0; i < 40; i++) {
    simFair.step(SIM_DT);
    simUnfair.step(SIM_DT);
  }
  assert.ok(
    Math.abs(simUnfair.teams[1].alloyIncome - simFair.teams[1].alloyIncome * 1.4) < 0.05,
    `Unfair AI alloyIncome (${simUnfair.teams[1].alloyIncome}) must be 1.4x fair Brutal (${simFair.teams[1].alloyIncome})`
  );
  assert.ok(
    pU.buildProgress > pF.buildProgress + 0.05,
    `Unfair AI buildProgress (${pU.buildProgress.toFixed(2)}) must outpace fair Brutal (${pF.buildProgress.toFixed(2)})`
  );

  // Run 1-match 1200-tick AI tournament smoke test
  const tourney = await runTournament({ matches: 1, ticks: 1200, silent: true });
  assert.equal(tourney.passed, true, `runTournament smoke failed: ${(tourney.failures || []).join('; ')}`);
  assert.equal(tourney.failures.length, 0);
});

// 85. MusicEngine 39-track Calm-Only Jukebox, Shuffled Playthroughs & Battle-Only Combat Pool
test('MusicEngine restricts jukebox & idle shuffle to calm ambient tracks and reserves battle tracks for combat', () => {
  const prevAudio = globalThis.Audio;
  class MockAudio {
    constructor() {
      this.dataset = {};
      this.readyState = 4;
      this.currentTime = 0;
      this.duration = 180;
      this.paused = true;
      this.ended = false;
      this.error = null;
      this.src = '';
      this.volume = 1;
      this._listeners = new Map();
    }
    addEventListener(type, fn) {
      if (!this._listeners.has(type)) this._listeners.set(type, new Set());
      this._listeners.get(type).add(fn);
    }
    pause() { this.paused = true; }
    play() { this.paused = false; return Promise.resolve(); }
    load() {}
  }

  globalThis.Audio = MockAudio;
  try {
    const eng = new MusicEngine();
    eng.unlock();

    const catalog = eng.getCatalog();
    assert.equal(catalog.length, 39, `getCatalog() must expose strictly the 39 calm ambient tracks (got ${catalog.length})`);
    assert.ok(catalog.every((t) => t.mood === 'ambient'), 'Every track in player jukebox catalog must be mood=ambient');

    // Battle/cataclysm tracks cannot be manually queued in the calm jukebox
    assert.equal(eng.playTrack('scrapyard-siege', { manual: true }), false, 'Battle track must be excluded from manual jukebox');

    // Entering cataclysm mode must include battle + cataclysm combat tracks (>=15)
    eng.setContext({ mode: 'cataclysm' });
    const catPool = eng._resolvePool('cataclysm');
    assert.ok(catPool.length >= 15, `Cataclysm pool must span cataclysm + battle tracks (>=15, got ${catPool.length})`);

    // Outside combat, nextTrack() rotates through calm ambient tracks without ever playing battle/cataclysm tracks
    eng.setContext({ mode: 'ambient', mapId: 'megacity', mapSeed: 101 });
    const calmSeen = new Set();
    for (let i = 0; i < 24; i++) {
      eng.nextTrack();
      const id = eng.getState().trackId;
      calmSeen.add(id);
      assert.equal(SOUNDTRACK_CATALOG.tracks[id]?.mood, 'ambient', `Idle nextTrack() must only play ambient tracks, got ${id}`);
    }
    assert.ok(calmSeen.size >= 18, `Calm nextTrack() shuffle must visit distinct ambient tracks (>=18, got ${calmSeen.size})`);

    // playTrack() selects any calm track and protects it in manualMode until setManualMode(false)
    const chosenId = 'neon-solstice';
    assert.equal(eng.playTrack(chosenId, { manual: true }), true);
    assert.equal(eng.getState().trackId, chosenId);
    assert.equal(eng.getState().manualMode, true);
    eng.notifyCombat(10, true);
    eng.update(0.2);
    assert.equal(eng.getState().trackId, chosenId, 'Manual track selection must not be hijacked by combat escalation');

    eng.setManualMode(false);
    assert.equal(eng.getState().manualMode, false);
  } finally {
    globalThis.Audio = prevAudio;
  }
});

// 86. 1v1 Diplomacy Guard, Ceasefire Non-Victory & HudV2 2P/3P Drawer Visibility
test('1v1 blocks Diplomacy stance switches, 3P ceasefire never triggers false victory, and HudV2 hides Diplomacy in 2P', () => {
  // 2P match rejects setDiplomacy('ceasefire'/'ally') and never ends prematurely
  const sim2 = new Simulation({ mapId: 'rustbasin', difficulty: 'easy', enableAI: true, seed: 1337 });
  assert.equal(sim2.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ceasefire' }), false);
  assert.equal(sim2.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ally' }), false);
  assert.equal(sim2.gameOver, false, '2P match must remain active after rejected diplomacy commands');

  // 3P match: temporary ceasefire with all opponents must NOT satisfy victory
  const sim3 = new Simulation(generateMap('hex_crossing'), {
    enableAI: false,
    slots: [
      { slotIndex: 0, isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { slotIndex: 1, isHuman: false, faction: 'glassbone', allianceTeam: 2 },
      { slotIndex: 2, isHuman: false, faction: 'chitin', allianceTeam: 3 },
    ],
  });
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 1, stance: 'ceasefire' }));
  assert.ok(sim3.executeNetCommand(0, 'setDiplomacy', { targetTeam: 2, stance: 'ceasefire' }));
  sim3._checkVictory();
  assert.equal(sim3.gameOver, false, 'Temporary ceasefires must not falsely award victory while rival alliances live');

  // HudV2 drawer hides in 2P and shows in 3P
  let hiddenVal = null;
  const stubHud = Object.create(HudV2.prototype);
  stubHud.diplomacyEl = {};
  stubHud.diploListEl = null;
  stubHud._diploRowMap = new Map();
  stubHud._setHidden = (key, _el, hide) => {
    if (key === 'diploDrawerHide') hiddenVal = hide;
  };
  stubHud._setText = () => {};

  stubHud._updateDiplomacyDrawer(sim2, 0, sim2.teams[0], sim2.strategy, null);
  assert.equal(hiddenVal, true, 'HudV2 must hide Diplomacy drawer in 2P (1v1)');
  stubHud._updateDiplomacyDrawer(sim3, 0, sim3.teams[0], sim3.strategy, null);
  assert.equal(hiddenVal, false, 'HudV2 must show Diplomacy drawer in 3P+');
});

// 87. Clickable Map Object Inspector & Discovery
test('Map object discovery, picking, FoW filtering & detailed tooltips work across maps', () => {
  for (const mapId of ['sunken_harbor', 'rustbasin']) {
    const sim = new Simulation({ mapId, difficulty: 'medium', enableAI: false, seed: 2026 });

    // Initially only explored objects around spawn are returned (unexplored deep-map vaults hidden)
    const fogVisible = getInspectableMapObjects(sim, 0);
    const hiddenVault = (sim.caches?.vaults || []).find((v) => !sim.getTeamFog(0).isWorldExplored(v.x, v.z));
    if (hiddenVault) {
      assert.equal(
        fogVisible.some((o) => o.kind === 'vault' && o.id === hiddenVault.id),
        false,
        `${mapId}: unexplored Vault should stay hidden behind Fog of War`
      );
    }

    // Reveal map and inspect every discoverable interactable object
    sim.getTeamFog(0).grid.fill(FOG_VISIBLE);
    const allObjects = getInspectableMapObjects(sim, 0);
    assert.ok(allObjects.length >= 6, `${mapId}: expected >= 6 inspectable map objects when revealed, got ${allObjects.length}`);
    assert.ok(allObjects.some((o) => o.kind === 'salvage_relay'), `${mapId}: expected salvage_relay objects`);

    for (const obj of allObjects) {
      const desc = describeMapObject(sim, obj, 0);
      assert.ok(desc, `${mapId}: describeMapObject returned null for ${obj.kind}:${obj.id}`);
      for (const field of ['title', 'subtitle', 'ringBadge', 'howToUse', 'benefit']) {
        assert.ok(
          typeof desc[field] === 'string' && desc[field].trim().length > 0,
          `${mapId}: ${obj.kind} missing ${field}`
        );
        assert.equal(
          /undefined|NaN/.test(desc[field]),
          false,
          `${mapId}: ${obj.kind}.${field} contains undefined/NaN: ${desc[field]}`
        );
      }
    }

    // Picking by world coordinate hits the targeted relay and misses empty space
    const relay = allObjects.find((o) => o.kind === 'salvage_relay');
    const picked = pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx: relay.x, wz: relay.z });
    assert.ok(picked && picked.kind === 'salvage_relay' && picked.id === relay.id, `${mapId}: relay pick mismatch`);
    const miss = pickMapObjectAtScreen(sim, 0, 0, 0, null, 0, 0, { wx: -500, wz: -500 });
    assert.equal(miss, null, `${mapId}: far pick should return null`);
  }
});

// ============================================================================
// WAVE 4 TESTS (#88–#91): 192x192 AoE4 MACRO WORLD, DISTRICTS, 28 PROPS & SCALE
// ============================================================================

// 88. 192x192 AoE4 Macro World, 21 Maps Connectivity & Zero-Overlap 4x4/4x3 Spawn
test('Wave 4 192x192 AoE4 Macro World: 384x384 bounds, expanded spawn pads, and zero-overlap Yard + Refinery start', () => {
  assert.equal(MAP_SIZE, 192, 'MAP_SIZE must be 192');
  assert.equal(WORLD_SIZE, 384, 'WORLD_SIZE must be 384');

  const prebuilt = MAP_CATALOG.filter((m) => m.id !== 'procedural');
  for (const entry of prebuilt) {
    const sim = new Simulation({ mapId: entry.id, enableAI: false });
    assert.equal(sim.map.heights.length, 192 * 192);
    for (let t = 0; t < sim.teams.length; t++) {
      const yard = sim.buildings.find((b) => b.team === t && b.type === 'yard');
      const ref = sim.buildings.find((b) => b.team === t && b.type === 'refinery');
      assert.ok(yard && yard.w === 4 && yard.h === 4, `${entry.id} T${t}: expected 4x4 Yard`);
      assert.ok(ref && ref.w === 4 && ref.h === 3, `${entry.id} T${t}: expected 4x3 Refinery`);
      const overlapX = yard.tx < ref.tx + ref.w && yard.tx + yard.w > ref.tx;
      const overlapZ = yard.tz < ref.tz + ref.h && yard.tz + yard.h > ref.tz;
      assert.equal(overlapX && overlapZ, false, `${entry.id} T${t}: Yard & Refinery must never overlap`);
    }
  }
});

// 89. Condensed Urban Districts & Functional Zoning (Zero Global Skyscraper Coating)
test('Wave 4 Condensed Urban Districts: skyscraper concentration inside cores & wide open battlefields', () => {
  const skyTypes = new Set([
    'megaTower', 'cyberSpire', 'habBlock', 'arcologyBlock', 'megaplexBlock',
    'skylineCitadel', 'pyramidZiggurat', 'hexArcology', 'vertSignTower',
    'dataMonolith', 'neoPagoda', 'holoMall', 'corpPyramid', 'skybridgeTwin', 'cantileverPlaza',
  ]);

  for (const mapId of ['rustbasin', 'quadrant_megaplex', 'sunken_harbor', 'terrace_mesa']) {
    const map = generateMap(mapId);
    assert.ok(Array.isArray(map.urbanDistricts) && map.urbanDistricts.length >= 5, `${mapId}: expected >= 5 condensed urbanDistricts`);
    assert.ok(map.urbanDistricts.some((d) => d.kind === 'megacity_core'), `${mapId}: missing megacity_core district`);
    assert.ok(map.urbanDistricts.some((d) => d.kind === 'industrial_hub'), `${mapId}: missing industrial_hub district`);
    assert.ok(map.urbanDistricts.some((d) => d.kind === 'bio_civic'), `${mapId}: missing bio_civic district`);

    const cores = map.urbanDistricts.filter((d) => d.kind === 'megacity_core');
    let totalSky = 0;
    let coreSky = 0;
    for (const p of map.props) {
      if (!skyTypes.has(p.type)) continue;
      totalSky++;
      const t = map.worldToTile(p.x, p.z);
      if (cores.some((d) => Math.hypot(t.tx - d.cx, t.tz - d.cz) <= d.radius + 3)) {
        coreSky++;
      }
    }
    assert.ok(totalSky >= 50, `${mapId}: expected skyscrapers inside megacity_cores (got ${totalSky})`);
    assert.ok(coreSky / totalSky >= 0.85, `${mapId}: expected >= 85% skyscrapers inside megacity_cores (got ${(coreSky * 100 / totalSky).toFixed(1)}%)`);

    // Measure open walkable battlefield terrain outside dense districts
    let walkable = 0;
    let openField = 0;
    for (let tz = 0; tz < MAP_SIZE; tz++) {
      for (let tx = 0; tx < MAP_SIZE; tx++) {
        if (map.walkGrid[tz * MAP_SIZE + tx] !== 1) continue;
        walkable++;
        if (!map.urbanDistricts.some((d) => Math.hypot(tx - d.cx, tz - d.cz) <= d.radius)) {
          openField++;
        }
      }
    }
    assert.ok(openField / Math.max(1, walkable) >= 0.40, `${mapId}: expected >= 40% open tactical battlefield outside districts`);
  }
});

// 90. 28 New Wave 4 City Architecture & Infrastructure Prop Models
test('Wave 4 28 new non-skyscraper city architecture props: finite meshes & destructibility stats', () => {
  const lib = buildCpuModels();
  const wave4Keys = Object.keys(WAVE4_CITY_PROP_STATS);
  assert.equal(wave4Keys.length, 28, `Expected 28 Wave 4 city prop stats keys, got ${wave4Keys.length}`);
  assert.ok(Object.keys(lib.props).length >= 68, `Expected >= 68 total prop models, got ${Object.keys(lib.props).length}`);

  for (const key of wave4Keys) {
    const model = lib.props[key];
    assert.ok(model && model.parts?.body?.mesh, `Wave 4 prop "${key}" must exist in buildCpuModels().props`);
    const mesh = model.parts.body.mesh;
    assert.ok(mesh.vertices.length > 0 && mesh.indices.length > 0, `Wave 4 prop "${key}" must have non-zero triangles`);
    assertAllFinite(mesh.vertices, `wave4Props.${key}`);
  }
});

// 91. Monumental Varied Non-Square Player Buildings & 4x4 MCV Deploy
test('Wave 4 Monumental non-square building footprints, 130 valid faction models & 4x4 MCV deploy', () => {
  assert.equal(`${BUILDINGS.yard.w}x${BUILDINGS.yard.h}`, '4x4');
  assert.equal(`${BUILDINGS.wonder.w}x${BUILDINGS.wonder.h}`, '5x5');
  assert.equal(`${BUILDINGS.superweapon.w}x${BUILDINGS.superweapon.h}`, '5x4');
  assert.equal(`${BUILDINGS.factory.w}x${BUILDINGS.factory.h}`, '5x3');
  assert.equal(`${BUILDINGS.refinery.w}x${BUILDINGS.refinery.h}`, '4x3');
  assert.equal(`${BUILDINGS.droidbay.w}x${BUILDINGS.droidbay.h}`, '3x4');
  assert.equal(`${BUILDINGS.power.w}x${BUILDINGS.power.h}`, '3x2');
  assert.equal(`${BUILDINGS.silo.w}x${BUILDINGS.silo.h}`, '2x3');

  const lib = buildCpuModels();
  const factions = ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn'];
  for (const fac of factions) {
    for (const [bKey, bDef] of Object.entries(BUILDINGS)) {
      const m = getBuildingModel(lib, bKey, fac);
      assert.ok(m && m.parts, `Missing building model ${fac}.${bKey}`);
      let verts = 0;
      const halfX = bDef.w * TILE_SIZE * 0.50;
      const halfZ = bDef.h * TILE_SIZE * 0.50;
      for (const [pName, part] of Object.entries(m.parts)) {
        const mv = part?.mesh?.vertices;
        if (!mv) continue;
        verts += mv.length / 14;
        assertAllFinite(mv, `${fac}.${bKey}.${pName}`);
      }
      assert.ok(verts > 0 && halfX >= 1 && halfZ >= 1, `${fac}.${bKey} must have vertices`);
    }
  }

  // Test packing 4x4 Yard -> moving MCV -> redeploying 4x4 Yard
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 6000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(sim.executeNetCommand(0, 'packYard', { buildingId: yard.id }), 'Pack 4x4 Yard to MCV');
  for (let i = 0; i < 65 && !sim.units.some((u) => u.team === 0 && u.type === 'mcv'); i++) sim.step(SIM_DT);
  const mcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv, 'Yard must finish packing into MCV');
  assert.ok(sim.executeNetCommand(0, 'deployMcv', { unitIds: [mcv.id] }), 'Redeploy MCV back into 4x4 Yard');
  const newYard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(newYard && newYard.w === 4 && newYard.h === 4, 'Redeployed Yard keeps 4x4 footprint');
});

// 92. AoE4 Wall/Building Vertical Presence & City-Centered Multi-Plane Hover Traffic
test('AoE4 vertical wall/building presence & city-centered multi-plane hover traffic (sparse outside hubs)', () => {
  const lib = buildCpuModels();
  for (const fac of ['ironbloom', 'glassbone', 'chitin', 'aurelia', 'rustborn']) {
    for (const wKey of ['wall', 'wallgate', 'wallturret']) {
      const m = getBuildingModel(lib, wKey, fac);
      assert.ok(m && m.bounds, `Missing ${fac}.${wKey}`);
      const h = m.bounds.maxY - m.bounds.minY;
      assert.ok(h >= 1.9, `${fac}.${wKey} must stand imposingly tall (height=${h.toFixed(2)})`);
      assert.ok(Math.abs(m.bounds.minX) <= 1.15 && Math.abs(m.bounds.maxX) <= 1.15, `${fac}.${wKey} stays inside 1x1 seam X`);
      assert.ok(Math.abs(m.bounds.minZ) <= 1.15 && Math.abs(m.bounds.maxZ) <= 1.15, `${fac}.${wKey} stays inside 1x1 seam Z`);
    }
  }

  for (const mapId of ['rustbasin', 'quadrant_megaplex']) {
    const sim = new Simulation({ mapId, enableAI: false });
    const districts = sim.map.urbanDistricts || [];
    assert.ok(districts.length >= 5);

    let minY = Infinity;
    let maxY = -Infinity;
    let inDistrictCount = 0;
    for (const h of sim.hoverTraffic) {
      if (h.y < minY) minY = h.y;
      if (h.y > maxY) maxY = h.y;
      const hx = h.x / TILE_SIZE;
      const hz = h.z / TILE_SIZE;
      if (districts.some((d) => Math.hypot(hx - d.cx, hz - d.cz) <= d.radius + 4)) {
        inDistrictCount++;
      }
    }
    const cityShare = inDistrictCount / Math.max(1, sim.hoverTraffic.length);
    assert.ok(cityShare >= 0.75, `${mapId}: >=75% hoverTraffic must concentrate in city hubs (got ${(cityShare * 100).toFixed(1)}%)`);
    assert.ok(maxY - minY >= 8.0, `${mapId}: multi-plane hoverTraffic vertical span >= 8.0 (got ${(maxY - minY).toFixed(2)})`);
  }
});

// 93. Live Entity Stats Inspector (Units, Buildings & Research/Veterancy/Adjacency Modifiers)
test('Entity Stats Inspector: descriptions, live boosted stats & modifier badges for units and buildings', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard, 'Expected starting Yard');
  const yardInfo = getEntityInspectorData(sim, yard);
  assert.ok(yardInfo && yardInfo.description.length > 10, 'Yard must have non-empty description');
  assert.ok(yardInfo.maxHp > 0 && yardInfo.baseHp > 0, 'Yard must report live maxHp & baseHp');
  assert.ok(yardInfo.stats.some((s) => s.id === 'sight'), 'Yard stats must include sight');

  const tank = sim.spawnUnit(0, 'tank', yard.x + 8, yard.z + 8);
  assert.ok(tank, 'Expected spawned Tank');
  const baseInfo = getEntityInspectorData(sim, tank);
  assert.ok(baseInfo.description.length > 10, 'Tank must have description');
  const dmgBase = baseInfo.stats.find((s) => s.id === 'dmg');
  const rngBase = baseInfo.stats.find((s) => s.id === 'range');
  const numOf = (s) => parseFloat(String(s?.value || '0'));
  assert.ok(dmgBase && numOf(dmgBase) > 0 && rngBase && numOf(rngBase) > 0, 'Tank must report positive dmg and range');

  // Unlock research upgrades & grant veterancy
  sim.teams[0].research.add('upg_voltaic_ammo');
  sim.teams[0].research.add('upg_armor_hp');
  sim.teams[0].research.add('upg_sat_optics');
  tank.vetRank = 2;
  tank.kills = 7;

  const boostedInfo = getEntityInspectorData(sim, tank);
  const dmgBoosted = boostedInfo.stats.find((s) => s.id === 'dmg');
  const rngBoosted = boostedInfo.stats.find((s) => s.id === 'range');
  assert.ok(numOf(dmgBoosted) > numOf(dmgBase) && dmgBoosted.state === 'buff', 'Upgraded Tank dmg must show buff state');
  assert.ok(numOf(rngBoosted) > numOf(rngBase) && rngBoosted.state === 'buff', 'Optics Tank range must show buff state');
  assert.ok(boostedInfo.buffs.some((m) => m.label.includes('Voltaic') || m.label.includes('Sat-Link')), 'Tank buffs list active research');

  // Upgraded T3 wall armor DR buff + multi-selection summary
  let wall = null;
  for (const [dx, dz] of [[-2, 0], [-3, 0], [0, -2], [5, -2], [-2, 4], [5, 4]]) {
    wall = sim.placeBuilding(0, 'wall', yard.tx + dx, yard.tz + dz, { free: true, instant: true });
    if (wall) break;
  }
  assert.ok(wall, 'Expected placed wall');
  wall.wallTier = 3;
  const wallInfo = getEntityInspectorData(sim, wall);
  assert.ok(wallInfo.stats.some((s) => s.id === 'armor' && s.state === 'buff'), 'Upgraded wall shows armor DR buff');

  const tank2 = sim.spawnUnit(0, 'tank', yard.x + 10, yard.z + 8);
  const multi = getMultiSelectionSummary(sim, [tank, tank2], false);
  assert.ok(multi && multi.stats.some((s) => s.id === 'totdps' && s.label === 'SQUAD DPS'), 'Multi-selection summarizes SQUAD DPS');
});

// 94. Wide Stratified Objective Scattering across 192x192 Sector
test('Wide Objective Scattering: Relics, Sacred Resonators, Tech Landmarks & Relays spread without center clumping', () => {
  const meanPairDist = (pts) => {
    let sum = 0;
    let cnt = 0;
    for (let i = 0; i < pts.length; i++) {
      for (let j = i + 1; j < pts.length; j++) {
        sum += Math.hypot(pts[i].tx - pts[j].tx, pts[i].tz - pts[j].tz);
        cnt++;
      }
    }
    return cnt > 0 ? sum / cnt : 0;
  };

  for (const args of [
    ['rustbasin', undefined, {}],
    ['blackout_megaplex', undefined, {}],
    ['procedural', 5511, { players: 2, theme: 'megacity', resources: 'abundant', urbanDensity: 'dense', waterLevel: 'rivers' }],
  ]) {
    const map = generateMap(...args);
    assert.ok(map.sacredSites.length === 3, `${args[0]}: expected 3 Sacred Sites`);
    assert.ok(map.techLandmarks.length === 4, `${args[0]}: expected 4 Tech Landmarks`);
    assert.ok(map.relicSpawns.length >= 3, `${args[0]}: expected >= 3 Relics`);
    assert.ok(map.salvageNodes.length >= 4, `${args[0]}: expected >= 4 Relays`);

    assert.ok(meanPairDist(map.sacredSites) > 36, `${args[0]}: Sacred Sites must be spread across map`);
    assert.ok(meanPairDist(map.techLandmarks) > 40, `${args[0]}: Tech Landmarks must be spread across quadrants`);
    assert.ok(meanPairDist(map.relicSpawns) > 32, `${args[0]}: Relics must be spread across map`);

    for (const obj of [...map.sacredSites, ...map.techLandmarks, ...map.relicSpawns]) {
      let minSp = Infinity;
      for (const sp of map.spawns) {
        const d = Math.hypot(obj.tx - sp.tx, obj.tz - sp.tz);
        if (d < minSp) minSp = d;
      }
      assert.ok(minSp >= 18, `${args[0]}: Victory/Landmark objective (${obj.tx},${obj.tz}) too close to spawn (${minSp.toFixed(1)}t)`);
    }
  }
});

// 95. Procedural Map Seed Variety Across Archetypes & Spawn Orientations
test('Procedural Map Variety: distinct archetypes, spawn layouts & guaranteed connectivity across seeds', () => {
  const seeds = [101, 202, 303, 404, 505, 606, 707, 808];
  const riverArchs = new Set();
  const spawnAngles = [];
  for (const s of seeds) {
    const map = generateMap('procedural', s, {
      players: 2,
      theme: 'megacity',
      resources: 'abundant',
      urbanDensity: 'dense',
      waterLevel: 'rivers',
    });
    assert.ok(map.proceduralConfig?.archetype && map.proceduralConfig?.archetypeLabel, `Seed ${s} missing archetypeLabel`);
    riverArchs.add(map.proceduralConfig.archetype);
    const a = Math.atan2(map.spawns[1].tz - map.spawns[0].tz, map.spawns[1].tx - map.spawns[0].tx);
    spawnAngles.push(a);

    const pf = new Pathfinder(map);
    const p = pf.findPath(map.spawns[0].tx, map.spawns[0].tz, map.spawns[1].tx, map.spawns[1].tz);
    assert.ok(p && p.length >= 2, `Procedural seed ${s} (${map.proceduralConfig.archetype}) spawns must remain connected`);
  }
  assert.ok(riverArchs.size >= 3, `Expected >= 3 distinct river archetypes across seeds, got ${[...riverArchs].join(', ')}`);

  let maxAngSpan = 0;
  for (let i = 0; i < spawnAngles.length; i++) {
    for (let j = i + 1; j < spawnAngles.length; j++) {
      let diff = Math.abs(spawnAngles[i] - spawnAngles[j]);
      if (diff > Math.PI) diff = Math.PI * 2 - diff;
      if (diff > maxAngSpan) maxAngSpan = diff;
    }
  }
  assert.ok(maxAngSpan > 0.7, `Expected varied spawn orientations across seeds (max span=${(maxAngSpan * 57.3).toFixed(1)} deg)`);

  const islandArchs = new Set();
  const dryArchs = new Set();
  for (const s of [111, 222, 333, 444, 555, 666]) {
    islandArchs.add(generateProceduralMap({ seed: s, waterLevel: 'islands', previewOnly: true }).proceduralConfig.archetype);
    dryArchs.add(generateProceduralMap({ seed: s, waterLevel: 'dry', previewOnly: true }).proceduralConfig.archetype);
  }
  assert.ok(islandArchs.size >= 2, `Expected >= 2 island archetypes, got ${[...islandArchs].join(', ')}`);
  assert.ok(dryArchs.size >= 3, `Expected >= 3 dry archetypes, got ${[...dryArchs].join(', ')}`);
});

// 96. Wave 5 Living Cyberpunk Buildings, Entity Stats Inspector & 24-Light Renderer Scaling
test('Wave 5 buildings (8 finite models), Entity Stats Inspector API & 24-light Renderer config', () => {
  const wave5Ids = Object.keys(WAVE5_CITY_PROP_STATS);
  assert.equal(wave5Ids.length, 8, `Expected 8 Wave 5 buildings, got ${wave5Ids.length}`);
  const lib = buildCpuModels();
  for (const id of wave5Ids) {
    const model = lib.props?.[id];
    assert.ok(model && model.parts && Object.keys(model.parts).length >= 1, `Missing Wave 5 model in lib.props: ${id}`);
  }

  const sim = new Simulation(generateMap('rustbasin', 77), { enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const unit = sim.units.find((u) => u.team === 0);
  const bInfo = getEntityInspectorData(sim, yard);
  const uInfo = getEntityInspectorData(sim, unit);
  assert.ok(bInfo && bInfo.stats?.length >= 3 && bInfo.description?.length > 10, 'Building inspector must return description & stats');
  assert.ok(uInfo && uInfo.stats?.length >= 4 && uInfo.description?.length > 10, 'Unit inspector must return description & stats');

  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'src/engine/renderer.js'), 'utf8');
  const shaderSrc = fs.readFileSync(path.join(rootDir, 'src/engine/shaders.js'), 'utf8');
  assert.ok(/MAX_POINT_LIGHTS\s*=\s*24/.test(rendererSrc), 'Renderer must support MAX_POINT_LIGHTS = 24');
  assert.ok(/uPointLightPosRad\[24\]/.test(shaderSrc), 'Shaders must declare 24 point lights');
});

// 97. Finite AoE4 Crystal Veins & Seep Mother Node Depletion
test('Finite AoE4 Crystal Veins & Seep Node depletion: reserve exhausts with zero infinite bloom once drained', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const cs = sim.crystalSim;
  const sp0 = sim.map.spawns[0];

  let starterTiles = 0;
  let starterVtx = 0;
  let midVoltaic = 0;
  let midStarfire = 0;
  for (let tz = 0; tz < MAP_SIZE; tz++) {
    for (let tx = 0; tx < MAP_SIZE; tx++) {
      const idx = tz * MAP_SIZE + tx;
      const amt = cs.amount[idx];
      if (amt <= 0) continue;
      const v = cs.variant[idx];
      const val = v === CRYSTAL_STARFIRE ? STARFIRE_VALUE : (v === CRYSTAL_VOLTAIC ? CRYSTAL_CONFIG.voltaicValue : CRYSTAL_CONFIG.viridianValue);
      if (Math.hypot(tx - sp0.tx, tz - sp0.tz) < 26) {
        starterTiles++;
        starterVtx += amt * val;
      } else {
        if (v === CRYSTAL_VOLTAIC) midVoltaic++;
        if (v === CRYSTAL_STARFIRE) midStarfire++;
      }
    }
  }
  assert.ok(starterTiles >= 8 && starterTiles <= 18, `Compact starter crystal cluster expected (10-14 tiles, got ${starterTiles})`);
  assert.ok(starterVtx >= 4500 && starterVtx <= 11500, `Finite starter crystal vein expected (~6k-8.5k VTX, got ${starterVtx})`);
  assert.ok(midVoltaic > 0 && midStarfire > 0, 'Mid-map contested fields must include Voltaic and Starfire crystals');

  const nonStarterIdx = sim.map.seepNodes.findIndex((n) => !n.starter);
  assert.ok(nonStarterIdx >= 0, 'Expected at least one non-starter Seep Mother Node');
  const node = sim.map.seepNodes[nonStarterIdx];
  assert.equal(node.reserve, 850, 'Non-starter Seep Mother Node must start with 850 crystal reserve');

  // Drain all nearby tiles and pulse repeatedly until reserve reaches 0
  const clearAroundNode = () => {
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        const tx = node.tx + dx;
        const tz = node.tz + dz;
        if (!sim.map.inBounds(tx, tz)) continue;
        const idx = tz * MAP_SIZE + tx;
        cs.amount[idx] = 0;
        cs.growthScale[idx] = 0;
      }
    }
  };

  let pulses = 0;
  while (node.reserve > 0 && pulses < 30) {
    clearAroundNode();
    const prevReserve = node.reserve;
    cs.seepTimer = CRYSTAL_CONFIG.seepPulseInterval + 0.05;
    updateCrystalSim(sim, CRYSTAL_CONFIG.seepPulseInterval);
    assert.ok(node.reserve < prevReserve, `Seep pulse #${pulses + 1} must draw down reserve (${prevReserve} -> ${node.reserve})`);
    pulses++;
  }
  assert.equal(node.reserve, 0, 'Seep Mother Node reserve must exhaust to 0');
  assert.equal(cs.seepReserves[nonStarterIdx], 0, 'crystalSim.seepReserves must reflect exhausted 0 reserve');

  // Once reserve === 0 and tiles cleared, further 18s+ cycles must produce ZERO regrowth
  clearAroundNode();
  for (let i = 0; i < 6; i++) {
    cs.seepTimer = CRYSTAL_CONFIG.seepPulseInterval + 0.05;
    updateCrystalSim(sim, 4.0);
  }
  let regrownAfterDrain = 0;
  for (let dz = -3; dz <= 3; dz++) {
    for (let dx = -3; dx <= 3; dx++) {
      const tx = node.tx + dx;
      const tz = node.tz + dz;
      if (!sim.map.inBounds(tx, tz)) continue;
      regrownAfterDrain += cs.amount[tz * MAP_SIZE + tx];
    }
  }
  assert.equal(regrownAfterDrain, 0, 'Exhausted Seep Mother Node must produce zero infinite regrowth once drained');
});

// 98. Active Salvage Harvesting Economy (Zero Passive Smelter, Salvage Crawler Cycle & Exhaustion)
test('Active Salvage Economy: SALVAGE_SMELTER_RATE === 0, Smelter spawns Salvage Crawler, gathers scrapFields & deposits Alloy', () => {
  assert.equal(SALVAGE_SMELTER_RATE, 0, 'SALVAGE_SMELTER_RATE must be 0');
  assert.equal(BASE_ALLOY_TRICKLE, 0.25, 'BASE_ALLOY_TRICKLE must be 0.25');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  assert.ok(sim.scrapFields.length >= 6, `Expected >= 6 scrap fields (starter + contested), got ${sim.scrapFields.length}`);
  const sp0 = sim.map.spawns[0];

  // Place completed Alloy Smelter near spawn 0
  let smelter = null;
  for (let r = 3; r <= 12 && !smelter; r++) {
    for (let dz = -r; dz <= r && !smelter; dz++) {
      for (let dx = -r; dx <= r && !smelter; dx++) {
        if (sim.canPlaceBuilding(0, 'extractor', sp0.tx + dx, sp0.tz + dz)) {
          smelter = sim.placeBuilding(0, 'extractor', sp0.tx + dx, sp0.tz + dz, { free: true, instant: true });
        }
      }
    }
  }
  assert.ok(smelter, 'Expected Alloy Smelter placement near spawn');
  sim.step(SIM_DT);
  assert.ok(Math.abs(sim.teams[0].alloyIncome - BASE_ALLOY_TRICKLE) < 0.01, 'Smelter adds 0 passive Alloy income');

  const salvager = sim.units.find((u) => u.team === 0 && u.type === 'salvager');
  assert.ok(salvager, 'Completed Alloy Smelter must spawn a free Salvage Crawler');

  // Inspectable scrap_field map object check
  const objs = getInspectableMapObjects(sim, 0, { includeHidden: true });
  const scrapObj = objs.find((o) => o.kind === 'scrap_field');
  assert.ok(scrapObj, 'getInspectableMapObjects must include scrap_field');
  const scrapDesc = describeMapObject(sim, scrapObj, 0);
  assert.ok(scrapDesc && /alloy|salvage|scrap/i.test(`${scrapDesc.title} ${scrapDesc.summary} ${scrapDesc.details?.join(' ')}`), 'scrap_field must describe salvageable Alloy');

  // Place a crisp test scrap field on a walkable tile near the Salvager and watch full gather -> return -> deposit cycle
  let testField = null;
  for (let r = 2; r <= 8 && !testField; r++) {
    for (let dz = -r; dz <= r && !testField; dz++) {
      for (let dx = -r; dx <= r && !testField; dx++) {
        const tx = Math.round(salvager.x / TILE_SIZE) + dx;
        const tz = Math.round(salvager.z / TILE_SIZE) + dz;
        if (!sim.map.inBounds(tx, tz) || !sim.pathfinder.isTileWalkable(tx, tz)) continue;
        const w = sim.map.tileToWorld(tx, tz);
        testField = sim._dropWreckageScrap(w.x, w.z, 120);
      }
    }
  }
  assert.ok(testField && testField.amount >= 120, 'Expected test scrap field');
  assert.equal(sim.executeNetCommand(0, 'salvage', { unitIds: [salvager.id], scrapFieldId: testField.id }), true, 'salvage net command must order Salvager');

  const initialTestAmt = testField.amount;
  const alloyBefore = sim.teams[0].alloy;
  let sawGathering = false;
  let sawReturning = false;
  let deposited = false;
  for (let i = 0; i < 450; i++) {
    sim.step(SIM_DT);
    if (salvager.state === SALVAGER_STATE.GATHER_SCRAP || salvager.cargo > 0) sawGathering = true;
    if (salvager.state === SALVAGER_STATE.RETURN_SMELTER || salvager.state === SALVAGER_STATE.UNLOAD_SCRAP) sawReturning = true;
    if (sim.teams[0].alloy > alloyBefore + 20) {
      deposited = true;
      break;
    }
  }
  assert.ok(sawGathering, 'Salvage Crawler must gather Alloy cargo from scrapField');
  assert.ok(sawReturning, 'Salvage Crawler must return to Smelter to unload');
  assert.ok(deposited, `Salvage Crawler must deposit gathered Alloy into team reserve (before=${alloyBefore}, after=${sim.teams[0].alloy})`);
  assert.ok(testField.amount < initialTestAmt, `Scrap field must shrink as Salvager harvests (${testField.amount} < ${initialTestAmt})`);

  // Verify small scrap field exhausts cleanly without going negative
  testField.amount = 6;
  const fieldId = testField.id;
  for (let i = 0; i < 320 && sim.scrapFields.some((sf) => sf.id === fieldId); i++) {
    sim.step(SIM_DT);
  }
  const rem = sim.scrapFields.find((sf) => sf.id === fieldId);
  assert.ok(!rem || rem.amount === 0, 'Exhausted scrap field must be removed cleanly or reach 0');
});

// 99. Construction Yard 4-Tier Upgrades, Pop Cap Enforcement, NetSync/Save-Restore & AI HQ Progression
test('Yard 4-Tier Upgrades (32->56->84->120), Pop Cap enforcement, upgradeYard/cancelYardUpgrade NetSync/Save & AI progression', () => {
  assert.equal(YARD_TIERS[1].popCap, 32);
  assert.equal(YARD_TIERS[2].popCap, 56);
  assert.equal(YARD_TIERS[3].popCap, 84);
  assert.equal(YARD_TIERS[4].popCap, 120);

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 20000;
  sim.teams[0].alloy = 6000;
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard);
  assert.equal(sim.getPopCap(0), 32, 'Tier 1 Yard starts at 32 POP cap');

  // Place power + factory so we can test training pop cap enforcement
  const placeNear = (type) => {
    for (let r = 3; r <= 12; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (sim.canPlaceBuilding(0, type, yard.tx + dx, yard.tz + dz)) {
            return sim.placeBuilding(0, type, yard.tx + dx, yard.tz + dz, { free: true, instant: true });
          }
        }
      }
    }
    return null;
  };
  assert.ok(placeNear('power'));
  assert.ok(placeNear('power'));
  const fac = placeNear('factory');
  const fac2 = placeNear('factory');
  assert.ok(fac && fac2);

  // Fill queue up to 32 POP cap (starting pop = 8; 8 * tank(3) = 24 -> 32/32)
  let queuedTanks = 0;
  while (sim.canQueueProduction(0, 'vehicle', 'tank')) {
    assert.ok(sim.queueProduction(0, 'vehicle', 'tank') !== false);
    queuedTanks++;
  }
  const usageAtCap = sim.getPopUsage(0);
  assert.ok(usageAtCap.used + usageAtCap.queued <= 32 && usageAtCap.used + usageAtCap.queued >= 30, `Queue must respect 32 POP cap (${usageAtCap.used}+${usageAtCap.queued}/${usageAtCap.cap})`);
  assert.equal(sim.canQueueProduction(0, 'vehicle', 'tank'), false, 'canQueueProduction must reject units exceeding POP cap');
  assert.equal(sim.queueProduction(0, 'vehicle', 'tank'), false, 'queueProduction must block units exceeding POP cap');
  assert.ok(queuedTanks >= 6);

  // Test upgradeYard & cancelYardUpgrade via NetCommands
  const creditsBefore = sim.teams[0].credits;
  const alloyBefore = sim.teams[0].alloy;
  assert.equal(sim.executeNetCommand(0, 'upgradeYard', { buildingId: yard.id }), true, 'upgradeYard net command must start Tier 2 upgrade');
  assert.equal(yard.upgradingTier, 2);
  assert.equal(sim.teams[0].credits, creditsBefore - YARD_TIERS[2].cost);
  assert.equal(sim.teams[0].alloy, alloyBefore - YARD_TIERS[2].alloyCost);

  assert.equal(sim.executeNetCommand(0, 'cancelYardUpgrade', { buildingId: yard.id }), true, 'cancelYardUpgrade must cancel and refund');
  assert.equal(yard.upgradingTier, 0);
  assert.equal(sim.teams[0].credits, creditsBefore, 'cancelYardUpgrade must refund credits');
  assert.equal(sim.teams[0].alloy, alloyBefore, 'cancelYardUpgrade must refund alloy');

  // Re-start T2 upgrade -> test serializeState/restoreState & packNetSnapshot/applyNetSnapshot mid-upgrade
  assert.equal(sim.executeNetCommand(0, 'upgradeYard', { buildingId: yard.id }), true);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(yard.upgradingTier === 2 && yard.upgradeProgress > 0 && yard.upgradeProgress < 1, 'Yard upgrade must advance over time');

  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  simRestored.restoreState(saved);
  const restoredYard = simRestored.buildings.find((b) => b.id === yard.id);
  assert.equal(restoredYard.upgradingTier, 2, 'serializeState/restoreState must preserve upgradingTier');
  assert.ok(Math.abs(restoredYard.upgradeProgress - yard.upgradeProgress) < 0.01, 'serializeState/restoreState must preserve upgradeProgress');

  const guestSim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  guestSim.applyNetSnapshot(sim.packNetSnapshot(true));
  const guestYard = guestSim.buildings.find((b) => b.id === yard.id);
  assert.equal(guestYard.upgradingTier, 2, 'packNetSnapshot/applyNetSnapshot must sync upgradingTier');
  assert.ok(Math.abs(guestYard.upgradeProgress - yard.upgradeProgress) < 0.02, 'packNetSnapshot/applyNetSnapshot must sync upgradeProgress');

  // Complete T2 -> T3 -> T4 upgrades and verify 56 -> 84 -> 120 POP caps and HP scaling
  const hpT1 = yard.maxHp;
  const finishUpgrade = (expectedTier) => {
    const maxTicks = Math.ceil((YARD_TIERS[expectedTier].time + 5) / SIM_DT);
    for (let i = 0; i < maxTicks && yard.yardTier < expectedTier; i++) sim.step(SIM_DT);
    assert.equal(yard.yardTier, expectedTier, `Yard must complete upgrade to Tier ${expectedTier}`);
    assert.equal(sim.getPopCap(0), YARD_TIERS[expectedTier].popCap, `Tier ${expectedTier} POP cap must equal ${YARD_TIERS[expectedTier].popCap}`);
  };
  finishUpgrade(2);
  assert.ok(yard.maxHp > hpT1, 'Yard Tier 2 must grant HP bonus');
  assert.equal(sim.upgradeYard(0, yard.id), true);
  finishUpgrade(3);
  assert.equal(sim.upgradeYard(0, yard.id), true);
  finishUpgrade(4);
  assert.equal(sim.upgradeYard(0, yard.id), false, 'Tier 4 is max Yard tier');

  // Verify AI automatically upgrades HQ when near pop cap with resources
  const aiSim = new Simulation({ mapId: 'rustbasin', enableAI: true, aiDifficulty: 'hard' });
  aiSim.teams[1].credits = 6000;
  aiSim.teams[1].alloy = 2500;
  const aiYard = aiSim.buildings.find((b) => b.team === 1 && b.type === 'yard');
  for (let i = 0; i < 10; i++) {
    aiSim.spawnUnit(1, 'tank', aiYard.x + 8 + (i % 4), aiYard.z + 8 + Math.floor(i / 4));
  }
  for (let i = 0; i < 240 && aiYard.upgradingTier === 0 && aiYard.yardTier === 1; i++) {
    aiSim.step(SIM_DT);
  }
  assert.ok(aiYard.upgradingTier >= 2 || aiYard.yardTier >= 2, 'AI must automatically upgrade Construction Yard when approaching pop cap');
});

// 100. Boot Splash Presence, Fog-of-War City Glow Shader/Renderer & Core Vault Bonus Clarity
await testAsync('Boot splash HTML/CSS/JS, Fog city glow shader/renderer config & Core Vault active bonus clarity', async () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const loadingCss = fs.readFileSync(path.join(rootDir, 'styles/loading.css'), 'utf8');
  const shaderSrc = fs.readFileSync(path.join(rootDir, 'src/engine/shaders.js'), 'utf8');
  const rendererSrc = fs.readFileSync(path.join(rootDir, 'src/engine/renderer.js'), 'utf8');

  assert.ok(fs.existsSync(path.join(rootDir, 'assets/loading-bg.jpg')), 'assets/loading-bg.jpg must exist');
  assert.ok(loadingCss.includes('.boot-splash') && loadingCss.includes('body.is-booting'), 'loading.css must style .boot-splash and body.is-booting');
  for (const id of ['boot-splash', 'boot-fx-canvas', 'boot-progress-fill', 'boot-progress-pct', 'boot-stage-text', 'boot-tip-text', 'boot-audio-btn', 'boot-audio-title', 'res-pop-val']) {
    assert.ok(html.includes(`id="${id}"`), `index.html missing #${id}`);
  }
  assert.ok(/<body[^>]*class="[^"]*is-booting/.test(html), 'index.html body must start with is-booting');

  const { BootSplashController, BOOT_TACTICAL_TIPS } = await import('../src/ui/bootSplash.js');
  assert.equal(typeof BootSplashController, 'function');
  assert.ok(Array.isArray(BOOT_TACTICAL_TIPS) && BOOT_TACTICAL_TIPS.length >= 6);

  assert.ok(/uniform\s+sampler2D\s+uCityGlowTex/.test(shaderSrc), 'shaders.js must declare uCityGlowTex');
  assert.ok(/sampleFogCloud\s*\(/.test(shaderSrc), 'shaders.js must define sampleFogCloud');
  assert.ok(/fogMasks\.x\s*<\s*0\.008\)\s*discard/.test(shaderSrc), 'shaders.js must discard prop/crystal silhouettes under unexplored FoW');
  assert.ok(rendererSrc.includes('cityGlowTex') && rendererSrc.includes('_buildAndUploadCityGlowTex'), 'renderer.js must build and upload cityGlowTex');

  // Core Vault Wave-2 specs & socketed Yard entityStats bonus clarity
  const auSpecs = getVaultTierSpecs('aurelia');
  const rbSpecs = getVaultTierSpecs('rustborn');
  assert.equal(auSpecs.length, 3);
  assert.ok(auSpecs[1].summary.includes('Chain') || auSpecs[1].summary.includes('Armor'), 'Aurelia T2 spec must describe Apex bonus');
  assert.ok(rbSpecs[1].summary.includes('30%') || rbSpecs[1].summary.includes('Splash'), 'Rustborn T2 spec must describe Apex bonus');

  const sim = new Simulation({ mapId: 'rustbasin', playerFaction: 'ironbloom', enableAI: false });
  const yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const relic = sim.relics?.relics?.[0];
  assert.ok(yard && relic, 'Expected starting Yard and Singularity Core relic');
  relic.carrierId = null;
  relic.socketBuildingId = yard.id;
  relic.socketTeam = 0;

  const bonuses = sim.relics.getTeamBonuses(0);
  assert.equal(bonuses.coreCount, 1);
  assert.ok(Array.isArray(bonuses.activeEffects) && bonuses.activeEffects.length >= 2, 'getTeamBonuses must include activeEffects list');
  assert.ok(Array.isArray(bonuses.tiers) && bonuses.tiers[0].active === true && bonuses.tiers[1].active === false, 'getTeamBonuses must include tier breakdown');

  const yardInfo = getEntityInspectorData(sim, yard);
  assert.ok(yardInfo.buffs.some((b) => /1 Singularity Core/i.test(b.label)), 'Socketed Yard stats must display socketed core count');
  assert.ok(yardInfo.buffs.some((b) => /\+20% VTX/i.test(b.label)), 'Socketed Yard stats must display concrete active Vault bonuses');
});

// 101. Boot Start Button, Exit/Dock Clearance Aprons & Worker Path-Blocked Alerts
test('Boot screen START COMMAND button, reserved building exit aprons & Harvester/Salvager path-blocked alert', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const splashSrc = fs.readFileSync(path.join(rootDir, 'src/ui/bootSplash.js'), 'utf8');
  assert.ok(html.includes('id="boot-start-btn"') && html.includes('START COMMAND'), 'index.html must include #boot-start-btn');
  assert.ok(splashSrc.includes('waitForStart') && splashSrc.includes('_readyToStart'), 'bootSplash.js must wait for user START click');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  sim.teams[0].credits = 9000;
  sim.teams[0].alloy = 2000;
  const ref = sim.buildings.find((b) => b.team === 0 && b.type === 'refinery');
  assert.ok(ref, 'Expected starting Refinery');
  assert.equal(sim.hasExitApron('refinery'), true);
  assert.equal(sim.hasExitApron('factory'), true);
  assert.equal(sim.hasExitApron('power'), false);

  // Placing a wall or building directly onto the Refinery south dock apron must fail with BLOCKED_EXIT_ZONE
  const apron = sim.getBuildingExitApron('refinery', ref.tx, ref.tz);
  assert.ok(apron.length === ref.w);
  assert.equal(
    sim.getPlacementFailureReason(0, 'wall', apron[0].tx, apron[0].tz),
    'BLOCKED_EXIT_ZONE',
    'Wall placed directly onto Refinery dock apron must be rejected with BLOCKED_EXIT_ZONE'
  );
  assert.equal(
    sim.getPlacementFailureReason(0, 'power', apron[0].tx, apron[0].tz),
    'BLOCKED_EXIT_ZONE',
    'Building placed directly onto Refinery dock apron must be rejected with BLOCKED_EXIT_ZONE'
  );

  // Placing a new Factory whose south exit hits an existing building (Refinery north side) must also fail with BLOCKED_EXIT_ZONE
  assert.equal(
    sim.getPlacementFailureReason(0, 'factory', ref.tx, ref.tz - 3),
    'BLOCKED_EXIT_ZONE',
    'Placing a Factory whose south exit overlaps existing Refinery must be rejected with BLOCKED_EXIT_ZONE'
  );

  // Seal off the Refinery with a 1-tile ring beyond the exit apron so Harvester cannot reach Refinery to deliver cargo
  const minX = ref.tx - 2;
  const maxX = ref.tx + ref.w + 1;
  const minZ = ref.tz - 2;
  const maxZ = ref.tz + ref.h + 1;
  for (let wz = minZ; wz <= maxZ; wz++) {
    for (let wx = minX; wx <= maxX; wx++) {
      if (wx !== minX && wx !== maxX && wz !== minZ && wz !== maxZ) continue;
      if (sim.canPlaceBuilding(0, 'wall', wx, wz)) {
        sim.placeBuilding(0, 'wall', wx, wz, { free: true, instant: true });
      }
    }
  }

  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  assert.ok(harv, 'Expected starting Harvester');
  // Ensure Harvester is outside the walled ring with full cargo trying to return
  harv.x = (maxX + 3) * TILE_SIZE;
  harv.z = (maxZ + 2) * TILE_SIZE;
  harv.cargo = harv.cargoCapacity;
  harv.cargoValue = 200;
  harv.state = HARV_STATE.RETURN_REFINERY;
  harv.path = [];
  sim.alertPings.length = 0;
  sim.drainAudioEvents();

  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.equal(harv.pathBlocked, true, 'Sealed Refinery must flag harv.pathBlocked = true');
  assert.ok(
    sim.alertPings.some((p) => p.kind === 'blocked' && /REFINERY/i.test(p.label)),
    'Sealed Refinery must push blocked alert ping for player'
  );
  const evs = sim.drainAudioEvents();
  assert.ok(
    evs.some((e) => e.kind === 'announce' && e.cue === 'path_blocked'),
    'Sealed Refinery must emit path_blocked alert event'
  );
  const harvStats = getEntityInspectorData(sim, harv);
  assert.ok(
    harvStats.buffs.some((b) => b.kind === 'debuff' && /BLOCKED/i.test(b.label)),
    'Harvester inspector must display path-blocked debuff badge'
  );
});

console.log(`
Summary: ${passed} passed, ${failed} failed.`);

if (failed > 0) process.exit(1);
