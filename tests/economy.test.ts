import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import {
  SIM_DT,
  BUILDINGS,
  UNITS,
  RESEARCH,
  UI_CATEGORIES,
  CRYSTAL_CONFIG,
  STARTING_CREDITS,
  SALVAGE_RELAY_RATE,
  SALVAGE_RELAY_VTX_RATE,
  SALVAGE_SMELTER_RATE,
  BASE_ALLOY_TRICKLE,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_PER_ALLOY,
  SMELTER_VTX_RESERVE_FRAC,
  SILO_TIER2_UPGRADE,
  YARD_TIERS,
  MAP_CATALOG,
  SALVAGE_INFLUENCE_RADIUS,
  getDefName,
  getUnitSelfRepairDroneCount,
} from '../src/game/config.js';
import { generateMap, BIOME } from '../src/game/mapGen.js';
import {
  createCrystalSim,
  updateCrystalSim,
  CRYSTAL_VIRIDIAN,
  CRYSTAL_VOLTAIC,
  CRYSTAL_STARFIRE,
  STARFIRE_VALUE,
  CRYSTAL_INSTANCE_STRIDE,
  type CrystalMapLike,
  type CrystalSimLike,
} from '../src/game/crystalSim.js';
import { AEGIS_SHIELD_MAX_HP, DOCTRINES } from '../src/game/strategySystem.js';
import { getInspectableMapObjects, pickMapObjectAtScreen, describeMapObject } from '../src/game/mapObjects.js';
import { getEntityInspectorData } from '../src/game/entityStats.js';
import { Simulation, HARV_STATE, SALVAGER_STATE } from '../src/game/simulation.js';
import { assertAllFinite, placeNearSpawn } from './helpers.js';
import {
  asSimLike,
  crystals,
  fogOf,
  must,
  pathfinderOf,
  placeNearAnchor,
  strat,
  worldMech,
} from './simBatchHelpers.js';

function createRustbasinBaseSim(credits = 8000, alloy?: number) {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  sim.teams[0].credits = credits;
  if (alloy !== undefined) sim.teams[0].alloy = alloy;
  return { sim, sw: sim.map.spawns[0] };
}

// 2. Crystal Spread, 2.2x Moisture Boost (Voltaic) & Zero Viridian Regrowth
test('crystal publication grows to a full board and retains a valid active view after shrinking', () => {
  const map = generateMap('caldera');
  map.initialCrystals.length = 0;
  map.seepNodes.length = 0;
  map.biomes.fill(BIOME.DIRT);
  const cs = createCrystalSim(map as unknown as CrystalMapLike);
  const capacity = cs.activeCrystalTiles.length;
  const n = MAP_SIZE * MAP_SIZE;
  assert.ok(capacity > 0 && capacity < n);
  cs.amount.fill(4);
  cs.variant.fill(CRYSTAL_VOLTAIC);
  cs.rebuildRenderData();
  const full = cs.instanceData;
  assert.equal(cs.instanceCount, n);
  assert.equal(cs.activeCrystalCount, n);
  assert.equal(full.length, n * CRYSTAL_INSTANCE_STRIDE);
  for (const index of [0, capacity - 1, capacity, n - 1]) {
    assert.equal(cs.activeCrystalTiles[index], index);
    const pos = cs.getTileCrystalWorldPos(index % MAP_SIZE, Math.floor(index / MAP_SIZE));
    const off = index * CRYSTAL_INSTANCE_STRIDE;
    assert.deepEqual([...full.subarray(off, off + 3)], [pos.x, pos.y, pos.z]);
  }
  cs.amount.fill(0, 3);
  cs.rebuildRenderData();
  assert.equal(cs.activeCrystalCount, 3);
  assert.equal(cs.instanceData.length, 3 * CRYSTAL_INSTANCE_STRIDE);
  assert.equal(cs.instanceData.buffer, full.buffer);
  assert.equal(cs.getTotalCrystalAmount(), 12);
});

test('saturated empty roots can sprout and occupied neighbors still absorb growth below saturation', () => {
  const map = generateMap('caldera');
  map.biomes.fill(BIOME.DIRT);
  map.walkGrid.fill(1);
  map.initialCrystals.length = 0;
  map.seepNodes.length = 0;
  for (const tx of [31, 63]) {
    map.initialCrystals.push({ tx, tz: 9, amount: 80, variant: CRYSTAL_VOLTAIC });
    map.initialCrystals.push({ tx: tx - 1, tz: 9, amount: 50, variant: CRYSTAL_VIRIDIAN });
  }
  const cs = createCrystalSim(map as unknown as CrystalMapLike);
  const source = 9 * MAP_SIZE + 31;
  cs.roots[source - 1] = 1;
  cs.roots[source + 1] = 1;
  cs.roots[source + 31] = 0.5;
  cs.roots[source + 33] = 1;
  map.walkGrid[source + 33] = 0;
  updateCrystalSim({ map, crystalSim: cs, units: [] } as unknown as CrystalSimLike, 0.25);
  assert.equal(cs.roots[source - 1], 1);
  assert.equal(cs.amount[source - 1], 50);
  assert.equal(cs.amount[source + 1], 8);
  assert.equal(cs.variant[source + 1], CRYSTAL_VOLTAIC);
  assert.ok(cs.roots[source + 31] > 0.5);
  assert.equal(cs.amount[source + 33], 0);
});

test('Crystal root spread, sprouting, 2.2x moisture acceleration (Voltaic), and zero Viridian regrowth', () => {
  const map = generateMap('caldera');
  map.moisture.fill(0.0);
  map.biomes.fill(BIOME.DIRT);
  map.walkGrid.fill(1);
  map.initialCrystals.length = 0;
  map.seepNodes.length = 0;

  map.initialCrystals.push({ tx: 20, tz: 20, amount: 80, variant: CRYSTAL_VOLTAIC });
  map.initialCrystals.push({ tx: 55, tz: 55, amount: 80, variant: CRYSTAL_VOLTAIC });
  map.initialCrystals.push({ tx: 35, tz: 35, amount: 50, variant: CRYSTAL_VIRIDIAN });

  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      map.moisture[(55 + dz) * MAP_SIZE + (55 + dx)] = 0.85;
      map.moisture[(35 + dz) * MAP_SIZE + (35 + dx)] = 0.85;
    }
  }
  map.moisture[35 * MAP_SIZE + 35] = 0.85;

  const cs = createCrystalSim(map as unknown as CrystalMapLike);
  const simMock = {
    map,
    crystalSim: cs,
    units: [],
    buildings: [],
    effects: [],
    lights: [],
  } as unknown as CrystalSimLike;

  for (let i = 0; i < 20; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }

  const dryRoot = cs.roots[20 * MAP_SIZE + 21];
  const moistRoot = cs.roots[55 * MAP_SIZE + 56];
  const ratio = moistRoot / (dryRoot || 1e-6);
  assert.ok(ratio > 2.05 && ratio < 2.35, `Expected ~2.2x moisture ratio, got ${ratio.toFixed(2)}`);

  for (let i = 0; i < 90; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[55 * MAP_SIZE + 56] > 0, 'Moist Voltaic neighbor should have sprouted');
  assert.equal(cs.amount[20 * MAP_SIZE + 21], 0, 'Dry Voltaic neighbor should not have sprouted yet at 5.5s');

  for (let i = 0; i < 140; i++) {
    updateCrystalSim(simMock, SIM_DT);
  }
  assert.ok(cs.amount[20 * MAP_SIZE + 21] > 0, 'Dry Voltaic neighbor should sprout after roots > 0.45');

  // Viridian (green) must have strictly 0 regrowth: no maturation, no root spread, no sprouting even on wet ground
  assert.equal(cs.amount[35 * MAP_SIZE + 35], 50, 'Viridian tile must never passively regrow/maturate');
  assert.equal(cs.amount[35 * MAP_SIZE + 36], 0, 'Viridian tile must never sprout neighboring tiles');
  assert.equal(cs.roots[35 * MAP_SIZE + 36], 0, 'Viridian tile must never spread roots to neighbors');

  assert.ok(cs.version > 1, 'CrystalSim.version must increment on rebuildRenderData');
  assert.equal(cs.rootTexData.length, MAP_SIZE * MAP_SIZE * 4);
  assert.equal(cs.instanceData.length, cs.instanceCount * CRYSTAL_INSTANCE_STRIDE);
  assertAllFinite(cs.instanceData, 'crystal.instanceData');

  const virOff = (35 * MAP_SIZE + 35) * 4;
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
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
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

// 6. Harvester Autonomous Loop & Credit Generation
test('Harvester autonomously seeks, harvests, returns, unloads, and deposits credits', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  sim.teams[0].credits = 500;
  const harv = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  assert.ok(harv, 'Team 0 must start with a Bulk Harvester');

  const statesSeen = new Set();
  let dockedClose = false;
  for (let i = 0; i < 1000; i++) {
    statesSeen.add(harv.state);
    sim.step(SIM_DT);
    if (harv.state === HARV_STATE.UNLOADING) {
      const ref = must(sim.buildings.find((b) => b.id === harv.targetRefineryId));
      const dockX = ref.x + 1.38;
      const dockZ = ref.z + ref.h * TILE_SIZE * 0.5 + 1.0;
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
  assert.ok(
    sim.audioEvents.some((e) => e.type === 'harvest_spark'),
    'Should push harvest_spark audioEvent'
  );
  assert.ok(
    sim.audioEvents.some((e) => e.type === 'unload'),
    'Should push unload audioEvent'
  );

  const sw = sim.map.spawns[0];
  const ref2 = sim.placeBuilding(0, 'refinery', sw.tx - 7, sw.tz - 1, {
    free: true,
    instant: true,
  });
  assert.ok(ref2);
  sim.issueReturnCargo([harv.id], ref2.id);
  assert.equal(harv.targetRefineryId, ref2.id, 'issueReturnCargo must honor explicit refineryId');

  sim.teams[0].faction = 'rustborn';
  sim.teams[0].credits = sim.teams[0].storageCap - 25;
  const added = sim.depositCredits(0, 100, ref2.x, ref2.z);
  assert.equal(added, 25);
  // The storage alert names the team's own silo (#125).
  assert.ok(
    sim.alerts.some(
      (a) => a.type === 'storage' && a.message === 'You need a Bolted Hopper Tank to store more credits.'
    ),
    'Partial storage overflow must name the Rustborn silo'
  );
  sim.time = 25;
  sim.alerts.length = 0;
  sim.teams[0].faction = 'chitin';
  sim.depositCredits(0, 100, ref2.x, ref2.z);
  assert.ok(
    sim.alerts.some(
      (a) => a.type === 'storage' && a.message === 'You need a Nutrient Cyst-Cluster to store more credits.'
    ),
    'Partial storage overflow must name the Chitin silo'
  );
});

// 7. Building Placement, Low-Power Slowdown, Production, Sell/Repair
test('Building placement validation, production queues, low-power slowdown, sell/repair', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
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
  assert.equal(
    sim.units.filter((u) => u.team === 0 && u.type === 'droid').length,
    slowUnitsBefore,
    'Low power must slow droid fabrication'
  );
  for (let i = 0; i < 100; i++) sim.step(SIM_DT);
  assert.equal(
    sim.units.filter((u) => u.team === 0 && u.type === 'droid').length,
    slowUnitsBefore + 1,
    'Droid finishes after 2x buildTime under low power'
  );

  powerBld.hp -= 100;
  sim.repairBuilding(0, powerBld.id);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(powerBld.hp > 550, 'Repair should heal damaged building');

  const creditsBeforeSell = sim.teams[0].credits;
  assert.equal(sim.sellBuilding(0, droidbay.id), true);
  assert.ok(sim.teams[0].credits > creditsBeforeSell, 'Selling building must refund credits');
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
  const obelisk = must(placeNearSpawn(sim, 0, 'obelisk', { free: true, instant: true }, -3, 5));

  const swWorld = sim.map.tileToWorld(sw.tx, sw.tz);
  const droid = must(sim.spawnUnit(0, 'droid', swWorld.x - 4, swWorld.z));
  const tank = must(sim.spawnUnit(0, 'tank', swWorld.x - 2, swWorld.z));
  const harv = must(sim.units.find((u) => u.team === 0 && u.type === 'harvester'));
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
  const allUpgrades = [
    'upg_rad_shield',
    'upg_harv_boost',
    'upg_armor_hp',
    'upg_voltaic_ammo',
    'upg_sensors',
    'upg_power_grid',
  ];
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
  const baseAdjBonus = strat(sim).getTeamPowerBonus(0) || 0;
  const basePowerCore = basePower - baseAdjBonus;
  assert.equal(
    sim.teams[0].powerProduced,
    Math.round(basePowerCore * 1.3) + baseAdjBonus,
    'upg_power_grid +30% Yard/Turbine power + adjacency'
  );

  // Verify upg_voltaic_ammo (+25% dmg) & upg_power_grid (+20% Obelisk fire rate)
  const dummy = must(sim.spawnUnit(1, 'siege', obelisk.x + 5, obelisk.z));
  const dummyStartHp = dummy.hp;
  sim._fireWeapon(tank, must(tank.weapon), dummy);
  assert.ok(
    dummyStartHp - dummy.hp >= must(tank.weapon).damage * 1.25 - 0.5,
    'Glassbone Obsidian Wraith applies +25% upg_voltaic_ammo prism damage'
  );
  const afterTankHp = dummy.hp;
  sim._fireWeapon(obelisk, must(obelisk.weapon), dummy);
  assert.ok(
    Math.abs(obelisk.cooldown - must(BUILDINGS.obelisk.weapon).cooldown / 1.2) < 1e-4,
    'Obelisk fires 20% faster'
  );
  assert.ok(dummy.hp < afterTankHp);
});

// 19. Building Power Toggle
test('Building power toggle cuts power consumption to 0 and disables firing & healing', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  const sw = sim.map.spawns[0];
  // Remove starting escort units so only turret can target the test enemy
  sim.units = sim.units.filter((u) => u.type === 'harvester');
  sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz - 1, { free: true, instant: true });
  const turret = must(
    sim.placeBuilding(0, 'turret', sw.tx - 1, sw.tz - 5, {
      free: true,
      instant: true,
    })
  );
  const depot = must(
    sim.placeBuilding(0, 'repairbay', sw.tx - 4, sw.tz + 2, {
      free: true,
      instant: true,
    })
  );
  const consumedOnline = sim.teams[0].powerConsumed;

  // Power off turret & depot
  assert.equal(sim.toggleBuildingPower(0, turret.id), true);
  assert.equal(sim.toggleBuildingPower(0, depot.id), true);
  assert.equal(
    sim.teams[0].powerConsumed,
    consumedOnline - Math.abs(BUILDINGS.turret.power) - Math.abs(BUILDINGS.repairbay.power),
    'Powered-off buildings must consume 0 power'
  );

  const enemy = must(sim.spawnUnit(1, 'droid', turret.x + 5, turret.z));
  sim.setUnitStance([enemy.id], 'hold');
  const hurtTank = must(sim.spawnUnit(0, 'tank', depot.x + 2, depot.z));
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

// 22 (Test #24). Orbital Satellite Pass Fog Sweep & Multi-Resource Salvage Alloy + VTX Economy
test('Orbital Satellite Pass sweeps Fog of War & Alloy Smelter + Salvage Relay increase Alloy and VTX income', () => {
  const sim = new Simulation({ mapId: 'bridgehead', enableAI: false });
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
  const expectedSmelt = sim.teams[0].faction === 'ironbloom' && (smelter.furnaceStacks ?? 0) >= 1 ? 0.6 : 0;
  assert.ok(
    Math.abs(sim.teams[0].alloyIncome - (baseRate + expectedSmelt)) < 0.05,
    `Alloy Smelter passive rate matches faction rule (base ${baseRate}, expected +${expectedSmelt}, got ${sim.teams[0].alloyIncome})`
  );

  // Capture a Salvage Relay with a friendly unit and verify Relay Alloy + VTX income
  const relay = sim.salvageNodes[0];
  assert.ok(relay && relay.owner === -1);
  const capUnit = must(sim.spawnUnit(0, 'scout', relay.x, relay.z));
  const alloyBefore = sim.teams[0].alloy;
  const creditsBefore = sim.teams[0].credits;
  for (let i = 0; i < 110; i++) sim.step(SIM_DT);
  assert.equal(relay.owner, 0, 'Unit holding Salvage Relay for 3.5s must capture it');
  const expectedCombo = baseRate + SALVAGE_RELAY_RATE;
  assert.ok(
    sim.teams[0].alloyIncome >= expectedCombo - 0.1,
    `Income must include base trickle + Relay (got ${sim.teams[0].alloyIncome})`
  );
  assert.ok(
    sim.teams[0].alloy > alloyBefore + SALVAGE_RELAY_RATE * 1.5,
    `Team Alloy reserve must accumulate over time (gained ${sim.teams[0].alloy - alloyBefore})`
  );
  assert.ok(
    sim.teams[0].vtxRelayIncome >= SALVAGE_RELAY_VTX_RATE - 0.05,
    `Salvage Relay must grant +${SALVAGE_RELAY_VTX_RATE} VTX/s (got ${sim.teams[0].vtxRelayIncome})`
  );
  assert.ok(
    sim.teams[0].credits > creditsBefore + SALVAGE_RELAY_VTX_RATE * 0.5,
    `Salvage Relay must deposit VTX credits over time (before=${creditsBefore}, after=${sim.teams[0].credits})`
  );
  assert.ok(capUnit.hp > 0);

  // Orbital Satellite starts dormant until launched from a Launchpad; when passes are armed, FoW reveals below
  const orbitalSat = must(sim.orbitalSat);
  assert.equal(orbitalSat.active, false, 'Orbital Satellite must start dormant before Launchpad launch');
  assert.equal(orbitalSat.passesRemaining, 0, 'Orbital Satellite must start with 0 passes');
  orbitalSat.passesRemaining = 1;
  orbitalSat.gapTimer = 0.05;
  sim.step(SIM_DT);
  assert.equal(
    orbitalSat.active,
    true,
    'Orbital Satellite must activate sweep when passesRemaining > 0 and gapTimer expires'
  );
  assert.equal(
    fogOf(sim).isWorldVisible(orbitalSat.x, orbitalSat.z),
    true,
    'Active Orbital Satellite must reveal Fog of War below'
  );
});

// 23 (Test #25). Dev Mode Removed + Balanced Fortification Pricing Against Cannon-Wall Spam
test('Dev Mode is removed and wall turret fortifications are cost/power balanced against cannon-wall spam', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, devMode: true });
  const simRecord = sim as unknown as Record<string, unknown>;
  assert.equal(simRecord.devMode, undefined, 'sim.devMode must no longer exist');
  assert.equal(simRecord.setDevMode, undefined, 'sim.setDevMode must be removed');
  assert.equal(simRecord.isFreeBuild, undefined, 'sim.isFreeBuild must be removed');

  sim.teams[0].credits = 0;
  sim.teams[0].alloy = 0;
  assert.equal(
    sim.canQueueProduction(0, 'building', 'power'),
    false,
    'Builds must never be free at $0 even if devMode option is passed'
  );

  // Perimeter walls & gates remain affordable; wall bastion turrets are high-cost/high-power anti-spam fortifications
  assert.ok(BUILDINGS.wall.cost <= 80 && (BUILDINGS.wall.alloyCost || 0) === 0, 'Basic walls remain affordable');
  assert.ok(
    BUILDINGS.wallgate.cost <= 150 && (BUILDINGS.wallgate.alloyCost || 0) === 0,
    'Wall gates remain affordable'
  );
  assert.ok(
    BUILDINGS.wallturret.cost >= 700,
    `Wall bastion turret VTX cost must deter full-row spam (got ${BUILDINGS.wallturret.cost})`
  );
  assert.ok(
    (BUILDINGS.wallturret.alloyCost || 0) >= 150,
    `Wall bastion turret Alloy cost must deter spam (got ${BUILDINGS.wallturret.alloyCost})`
  );
  assert.ok(
    BUILDINGS.wallturret.power <= -20,
    `Wall bastion turret power draw must be steep (got ${BUILDINGS.wallturret.power})`
  );
  assert.equal(BUILDINGS.wallturret.requiresPower, true, 'Wall bastion turret must go offline during low power');
  assert.equal(BUILDINGS.wallturret.continuousPlace, false, 'Wall bastion turret must not drag-paint continuous rows');

  const wallDps = must(BUILDINGS.wallturret.weapon).damage / must(BUILDINGS.wallturret.weapon).cooldown;
  const bunkerDps = must(BUILDINGS.turret.weapon).damage / must(BUILDINGS.turret.weapon).cooldown;
  assert.ok(
    wallDps < bunkerDps,
    `Wall turret DPS (${wallDps.toFixed(1)}) must stay below dedicated 2x2 Flak Bunker DPS (${bunkerDps.toFixed(1)})`
  );
});

// 32 (Test #34). Growing Base Influence Zone, Demolished Buildability, Rubble/Wreckage, Deep Craters & Flatten
test('Growing Base Influence Zone, cleared building buildability, persistent rubble/wreckage, deep craters & flattenCraterArea', () => {
  const { sim, sw } = createRustbasinBaseSim(8000);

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
    sourcesWithRelay.some(
      (s) => s.radiusTiles === SALVAGE_INFLUENCE_RADIUS && Math.hypot(s.x - relay.x, s.z - relay.z) < 2
    ),
    'Captured Salvage Relay must grant forward outpost influence'
  );

  // Collapsing city building unlocks buildGrid, spawns persistent rubblePiles & carves deep crater
  const targetProp =
    sim.destructibleProps.find((p) => {
      if (p.state !== 'intact' || p.explosive || !p.blockedTiles || p.blockedTiles.length === 0) return false;
      const t0 = p.blockedTiles[0];
      const tx = t0 % MAP_SIZE;
      const tz = Math.floor(t0 / MAP_SIZE);
      return sim.map.biomes[t0] === BIOME.DIRT && sim.isInBuildInfluence(0, tx, tz, 2, 2);
    }) ||
    sim.destructibleProps.find(
      (p) => p.state === 'intact' && p.blockedTiles?.length > 0 && sim.map.biomes[p.blockedTiles[0]] === BIOME.DIRT
    );
  assert.ok(targetProp, 'Must find an intact city building on dry urban ground');

  const rubbleBefore = sim.rubblePiles.length;
  sim.damageProp(targetProp, 99999);
  for (let i = 0; i < 32; i++) sim.step(SIM_DT);
  assert.equal(targetProp.state, 'destroyed');
  assert.ok(sim.rubblePiles.length > rubbleBefore, 'Collapsed city building must leave persistent rubblePile');
  assert.equal(sim.map.buildGrid[targetProp.blockedTiles[0]], 1, 'Cleared city building tile must become buildable');

  // Killed heavy unit leaves persistent unit wreckage
  const tank = must(sim.spawnUnit(1, 'tank', sw.tx * TILE_SIZE - 8, sw.tz * TILE_SIZE));
  const wreckBefore = sim.wreckage.length;
  sim.damageUnit(tank, 99999);
  assert.ok(sim.wreckage.length > wreckBefore, 'Destroyed tank must leave persistent wreckage');

  // Deep sculpted crater & auto-clear + flattenCraterArea on placeBuilding
  const padTx = sw.tx - 6;
  const padTz = sw.tz - 1;
  const padW = sim.map.tileToWorld(padTx + 1, padTz + 1);
  sim.createCrater(padW.x, padW.z, 3.6, 1.45);
  const padIdx = (padTz + 1) * MAP_SIZE + (padTx + 1);
  assert.ok(must(sim.map.craterDepth)[padIdx] > 0.4, 'Deep crater must mark craterDepth');
  sim.rubblePiles.push({
    id: 99991,
    x: padW.x,
    y: 0,
    z: padW.z,
    yaw: 0,
    scale: 1,
    kind: 'building',
    bornAt: 0,
    smokeUntil: 20,
    tx: padTx + 1,
    tz: padTz + 1,
  });
  const placed = sim.placeBuilding(0, 'power', padTx, padTz, { free: true, instant: true });
  assert.ok(placed, 'Building must place cleanly over cratered/rubble ground');
  assert.equal(must(sim.map.craterDepth)[padIdx], 0, 'placeBuilding must flatten craterDepth under footprint');
  assert.equal(
    sim.rubblePiles.some((r) => r.id === 99991),
    false,
    'placeBuilding must auto-clear rubble under footprint'
  );

  // Fast previewOnly map generation path
  const pMap = generateMap('procedural', 7777, {
    players: 4,
    theme: 'megacity',
    previewOnly: true,
  });
  assert.equal(pMap.props.length, 0, 'previewOnly: true skips prop packing');
  assert.equal(pMap.spawns.length, 4);
});

// 33 (Test #35). On-Ground Construction, Cancel 75% Refund & Returning Finite-Ammo Drone Swarms
test('On-ground construction (0->1.0), cancelConstruction 75% refund, and returning finite-ammo Drone Swarms', () => {
  const sim = new Simulation({ mapId: 'caldera', enableAI: false });
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;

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
  assert.equal(
    sim.buildings.some((b) => b.id === pwr.id),
    false
  );

  // Place again and advance to completion
  const pwr2 = must(placeNearSpawn(sim, 0, 'power', {}, -6, -1));
  const powerBeforeDone = sim.teams[0].powerProduced;
  assert.equal(pwr2.constructing, true);
  for (let i = 0; i < 160; i++) sim.step(SIM_DT);
  assert.equal(pwr2.constructing, false);
  assert.equal(pwr2.buildProgress, 1.0);
  assert.ok(sim.teams[0].powerProduced > powerBeforeDone, 'Completed Power Plant adds power to grid');

  // Returning finite-ammo Drone Swarm lifecycle: outbound -> attacking (partial attrition) -> returning -> redock + lost-only regen
  const swarmer = must(sim.spawnUnit(0, 'swarmer', 80, 120));
  const target = must(sim.spawnUnit(1, 'tank', 92, 120));
  assert.equal(swarmer.droneMax, 120);
  assert.equal(swarmer.droneReserve, 120);

  sim._fireWeapon(swarmer, must(swarmer.weapon), target);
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
    const phase: string = sortie.phase;
    if (phase === 'attacking') sawAttacking = true;
    if (phase === 'returning') {
      sawReturning = true;
      survivedCount = sortie.count;
    }
    if (sim.activeSwarms.length < 1) break;
  }
  assert.ok(sawAttacking, 'Swarm sortie must enter attacking phase');
  assert.ok(sawReturning, 'Surviving drones must enter returning phase');
  assert.ok(
    survivedCount >= 14 && survivedCount <= 20,
    `Partial attrition 22-35% leaves ~15-19/24 surviving (got ${survivedCount})`
  );
  assert.equal(sim.activeSwarms.length, 0, 'Returning swarm must redock with parent carrier');
  assert.equal(swarmer.droneDeployed, 0, 'droneDeployed clears after redock');
  assert.ok(
    swarmer.droneReserve > 96 + survivedCount - 1,
    `Redocked drones must refund droneReserve (got ${swarmer.droneReserve})`
  );

  // Lost drones regenerate back toward droneMax (clear target so swarmer doesn't immediately launch a 2nd sortie)
  target.hp = 0;
  sim.step(SIM_DT);
  const afterRedock = swarmer.droneReserve;
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.ok(
    swarmer.droneReserve > afterRedock,
    `Lost drones must regenerate at droneRegenRate (before=${afterRedock}, after=${swarmer.droneReserve})`
  );
});

// 39 (Test #41). Vitrix Crystal Buildability, Zero Damage, Regrowth Blocking & P2P Event Sync
test('Vitrix crystal buildability: builds cleanly over Viridian & Voltaic tiles, clears footprint, blocks 18s regrowth & syncs clearCrystal net event', () => {
  const { sim, sw } = createRustbasinBaseSim(8000);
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
  sim.map.seepNodes.push({ tx, tz, variant: CRYSTAL_VOLTAIC });
  for (let i = 0; i < 380; i++) sim.step(SIM_DT);
  assert.equal(sim.crystalSim.amount[idx0], 0, 'Vitrix seep regrowth must never regrow underneath an intact building');
});

// 40 (Test #42). Economy Rebalance + Multi-Tier Faction Walls & Wall Turrets + T2/T3 Upgrades
test('Economy rebalance, multi-tier faction walls (conn mask, armor, Chitin regen), wall turret combat & T2/T3 upgrades', () => {
  assert.equal(STARTING_CREDITS, 1500, 'Rebalanced starting credits must equal $1,500');
  assert.ok(
    BUILDINGS.factory.cost >= 2000 && BUILDINGS.tech.cost >= 2500,
    'Mid/late-tier building prices must enforce base expansion'
  );
  assert.ok(
    must(UNITS.harvester.harvestRate) < 5.5,
    'Harvester harvest rate must be slowed down from original high rate'
  );
  assert.equal(getDefName(BUILDINGS.wall, 'ironbloom'), 'Blast Wall');
  assert.equal(getDefName(BUILDINGS.wall, 'glassbone'), 'Prism Barrier');
  assert.equal(getDefName(BUILDINGS.wall, 'chitin'), 'Carapace Rampart');
  assert.equal(getDefName(BUILDINGS.wallturret, 'ironbloom'), 'Bastion Gun-Wall');

  const sim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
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
  const enemy = must(sim.spawnUnit(1, 'droid', (wx + 3.5) * TILE_SIZE, wz * TILE_SIZE));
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
  const chitinSim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'chitin',
    enableAI: false,
  });
  const chWall = placeNearSpawn(chitinSim, 0, 'wall', { free: true, instant: true }, 2, -3);
  assert.ok(chWall);
  chWall.hp = chWall.maxHp - 30;
  const chStartHp = chWall.hp;
  for (let i = 0; i < 40; i++) chitinSim.step(SIM_DT);
  assert.ok(chWall.hp > chStartHp, 'Chitin bio-carapace walls regenerate passively even at Tier 1');
});

test('RTS fortress building: zero-friction prop/crater/road placement, in-place wall upgrades, team-aware wallgate pass-through & cover aura', () => {
  const sim = new Simulation({
    mapId: 'quadrant_megaplex',
    playerFaction: 'ironbloom',
    aiFaction: 'glassbone',
    enableAI: false,
  });
  sim.teams[0].credits = 8000;
  sim.teams[0].alloy = 1500;
  const sw = sim.map.spawns[0];

  // 1. Auto-bulldoze intact urban structure + flatten crater + grant +15 Alloy when placing wall/building
  const excludedStreetProps = new Set([
    'streetLamp',
    'cyberFence',
    'parkedCar',
    'signpost',
    'debrisPile',
    'neonSign',
    'holoBillboard',
  ]);
  const targetProp = sim.destructibleProps.find((p) => {
    if (
      !p ||
      p.state !== 'intact' ||
      excludedStreetProps.has(p.type) ||
      (p.maxHp || 0) < 100 ||
      !p.blockedTiles?.length
    )
      return false;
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
  assert.ok(must(sim.map.craterDepth)[pTileIdx] > 0.3, 'Crater depth must be marked prior to placement');
  const rawScrapBefore = sim.teams[0].rawScrap;
  assert.equal(
    sim.canPlaceBuilding(0, 'wall', pTx, pTz),
    true,
    'Walls must have zero placement restrictions over props & craters'
  );
  const bulldozedWall = sim.placeBuilding(0, 'wall', pTx, pTz, { instant: true });
  assert.ok(bulldozedWall, 'Wall must place cleanly right through intact city building & crater');
  assert.equal(targetProp.state, 'destroyed', 'Obstructing city prop must be auto-bulldozed');
  assert.equal(must(sim.map.craterDepth)[pTileIdx], 0, 'Crater hole under placed wall must flatten cleanly');
  assert.ok(
    sim.teams[0].rawScrap >= rawScrapBefore + 15,
    'Bulldozing urban structure deposits Raw Scrap salvage bonus'
  );

  // 2. Marsh tiles (non-SEEP) inside wall influence must also allow wall/building placement without artificial friction
  const rustSim = new Simulation({
    mapId: 'rustbasin',
    playerFaction: 'ironbloom',
    enableAI: false,
  });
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
        if (d < bestD) {
          bestD = d;
          bestM = { tx: mx, tz: mz };
        }
      }
    }
    if (bestM) {
      rustSim.placeBuilding(0, 'relay_pylon', bestM.tx, bestM.tz, {
        free: true,
        instant: true,
        ignoreInfluence: true,
      });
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

  assert.equal(
    sim.canPlaceBuilding(0, 'wallgate', wx, wz),
    true,
    'wallgate can upgrade an existing friendly wall in place'
  );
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
  assert.equal(pathfinderOf(sim).isTileWalkable(wx, wz, a0), true, 'Team 0 alliance must walk through own wallgate');
  assert.equal(pathfinderOf(sim).isTileWalkable(wx, wz, a1), false, 'Enemy team must be blocked by Team 0 wallgate');
  const gatePath = pathfinderOf(sim).findPath(wx, wz - 1, wx, wz + 1, {
    teamAlliance: a0,
    smooth: false,
  });
  assert.ok(
    gatePath.some((step) => step.tx === wx && step.tz === wz),
    'Allied A* path routes directly through friendly wallgate'
  );
  const gateWorld = sim.map.tileToWorld(wx, wz);
  const allyDroid = must(sim.spawnUnit(0, 'droid', gateWorld.x, gateWorld.z - 2.5));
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
  const wTest = must(sim.placeBuilding(0, 'wall', wx + 2, wz, { free: true, instant: true }));
  const wHp0 = wTest.hp;
  sim.damageBuilding(wTest, 100, null, { projectile: 'tracer' });
  const lightLoss = wHp0 - wTest.hp;
  const wHp1 = wTest.hp;
  sim.damageBuilding(wTest, 100, null, { projectile: 'artillery' });
  const siegeLoss = wHp1 - wTest.hp;
  assert.ok(
    lightLoss <= 50 && siegeLoss >= 100,
    `Expected light armor loss (${lightLoss}) <= 50 and siege loss (${siegeLoss}) >= 100`
  );

  const pwr = placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -2);
  const depot =
    sim.placeBuilding(0, 'repairbay', wx, wz - 4, { free: true, instant: true }) ||
    placeNearSpawn(sim, 0, 'repairbay', { free: true, instant: true }, 2, -9);
  assert.ok(pwr && depot);
  const hpBeforeRepair = wTest.hp;
  for (let i = 0; i < 30; i++) sim.step(SIM_DT);
  assert.ok(wTest.hp > hpBeforeRepair, 'Powered Repair Depot must passively repair nearby damaged walls');
});

// 49. Self-repair micro-drones, base-wide destroyable Repair Depot drones & Alloy repair drain
test('Self-repair micro-drones, base-wide destroyable Repair Depot drones, and Alloy repair drain work properly', () => {
  assert.equal(BUILDINGS.repairbay.cost, 2500);
  assert.equal(BUILDINGS.repairbay.alloyCost, 500);
  assert.equal(BUILDINGS.repairbay.power, -45);
  assert.equal(BUILDINGS.repairbay.droneMax, 6);

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const sw = sim.map.spawns[0];
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  // Freeze passive Alloy trickle so repair drain is observable cleanly on team 0
  yard.poweredOff = true;
  sim.teams[0].alloy = 200;

  const pwr = must(placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -6, -1));
  const wall = must(placeNearSpawn(sim, 0, 'wall', { free: true, instant: true }, -8, -1));
  const pwrW = sim.map.tileToWorld(sw.tx + 2, sw.tz - 3);
  const tank = must(sim.spawnUnit(0, 'tank', pwrW.x, pwrW.z));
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
  assert.ok(
    tank.hp > hpAfterHitTank + 5.0 && tank.hp < hpAfterHitTank + 12.0,
    `Tank must self-repair slowly (before=${hpAfterHitTank}, after=${tank.hp})`
  );
  assert.ok(
    wall.hp > hpAfterHitWall + 6.0,
    `Wall must self-repair slowly (before=${hpAfterHitWall}, after=${wall.hp})`
  );
  assert.ok(
    pwr.hp > hpAfterHitPwr + 5.0,
    `Structure must self-repair slowly (before=${hpAfterHitPwr}, after=${pwr.hp})`
  );
  assert.equal(tank.selfRepairActive, true);
  assert.ok(sim.teams[0].alloy < alloyAfterHit - 0.08, 'Active self-repair must drain Alloy');

  // Place Repair Depot + connected influence power relay to reach a far damaged tank (~24 world units away)
  yard.poweredOff = false;
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, 8, -1);
  const depot = must(placeNearSpawn(sim, 0, 'repairbay', { free: true, instant: true }, -6, 3));

  const farAnchor = must(placeNearSpawn(sim, 0, 'turret', { free: true, instant: true }, 14, -1));
  const farTank = must(sim.spawnUnit(0, 'tank', farAnchor.x + 2.0, farAnchor.z));
  sim.setUnitStance([farTank.id], 'hold');
  sim.damageUnit(farTank, 260, null);
  const farStartHp = farTank.hp;

  for (let i = 0; i < 85; i++) sim.step(SIM_DT);
  assert.ok(
    sim.repairDrones.length >= 1,
    'Repair Depot must dispatch autonomous repair drones into connected base influence'
  );
  assert.ok(
    farTank.hp > farStartHp + 20,
    `Repair Depot drone must reach and fast-repair far base tank (>20 HP gained, got ${farTank.hp - farStartHp})`
  );
  assert.ok(
    sim.effects.some((e) => e.type === 'repair_spark'),
    'Repair drones must emit repair_spark welding FX'
  );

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

// 49b. Unit Self-Repair Micro-Drones: Size-Scaled Complement, Vulnerability, Retraction & Permanent Loss
test('Unit self-repair micro-drones scale with unit size, deploy in multiples, take damage in battle, and disable repair if all destroyed', () => {
  assert.equal(getUnitSelfRepairDroneCount(UNITS.droid), 0, 'Droids have 0 vehicle micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.scout), 2, 'Light scout gets 2 micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.tank), 4, 'Heavy tank gets 4 micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.harvester), 4, 'Heavy harvester gets 4 micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.siege), 4, 'Siege walker gets 4 micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.mcv), 5, 'MCV gets 5 micro-drones');
  assert.equal(getUnitSelfRepairDroneCount(UNITS.leviathan), 6, 'Super-heavy Leviathan gets 6 micro-drones');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 777 });
  sim.teams[0].alloy = 200;
  const sp = sim.map.spawns[0];
  const scoutPos = sim.map.tileToWorld(sp.tx + 4, sp.tz - 2);
  const tankPos = sim.map.tileToWorld(sp.tx + 7, sp.tz - 2);
  const scout = must(sim.spawnUnit(0, 'scout', scoutPos.x, scoutPos.z));
  const tank = must(sim.spawnUnit(0, 'tank', tankPos.x, tankPos.z));
  sim.setUnitStance([scout.id, tank.id], 'hold');

  sim.damageUnit(scout, 90, null);
  sim.damageUnit(tank, 160, null);
  assert.equal(scout.selfRepairDrones, 2);
  assert.equal(tank.selfRepairDrones, 4);

  // Wait out 4s combat delay + 1.5s deploy window
  for (let i = 0; i < 110; i++) sim.step(SIM_DT);

  const scoutDrones = sim.unitRepairDrones.filter((d) => d.ownerUnitId === scout.id && d.hp > 0);
  const tankDrones = sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id && d.hp > 0);
  assert.equal(scoutDrones.length, 2, 'Scout deploys 2 micro-drones');
  assert.equal(tankDrones.length, 4, 'Tank deploys 4 micro-drones');
  assert.equal(scout.selfRepairActive, true);
  assert.equal(tank.selfRepairActive, true);

  // Bringing a unit into battle (enemy fire while drones are out) exposes drones to crossfire & triggers non-instant return
  const hpBeforeShot = tank.hp;
  sim.damageUnit(tank, 30, { team: 1, kind: 'unit' });
  const liveTankDrones = sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id && d.hp > 0);
  assert.ok(
    liveTankDrones.every((d) => d.phase === 'returning'),
    'Remaining drones physically fly back to retract rather than vanishing instantly'
  );
  // 30 * 0.45 = 13.5 damage vs 22 HP micro-drone -> let's finish off 1 drone via splash/weapon
  sim._applyWeaponDamage(
    liveTankDrones[0],
    30,
    { damage: 30, range: 1, cooldown: 1, projectile: 'tracer', speed: 1, splash: 0, canHitAir: true, bonusVsAir: 1.0 },
    { team: 1, kind: 'unit' }
  );
  assert.equal(tank.selfRepairDrones, 3, 'Destroying 1 micro-drone permanently reduces unit complement');

  // Step out of combat: only 3 drones deploy & repair at 3/4 speed
  for (let i = 0; i < 120; i++) sim.step(SIM_DT);
  const survivingDroneList = sim.unitRepairDrones.filter((d) => d.ownerUnitId === tank.id && d.hp > 0);
  assert.equal(survivingDroneList.length, 3, 'Damaged unit deploys only its 3 surviving drones');
  assert.ok(tank.hp > hpBeforeShot - 30, 'Surviving 3 drones still slowly repair tank');

  // Destroy ALL remaining micro-drones on scout -> self-repair permanently stops even out of combat
  const allScoutDrones = sim.unitRepairDrones.filter((d) => d.ownerUnitId === scout.id);
  for (const dr of allScoutDrones) {
    sim.damageUnitRepairDrone(dr, 999, { team: 1, kind: 'unit' });
  }
  assert.equal(scout.selfRepairDrones, 0);
  assert.equal(scout.selfRepairActive, false);
  const scoutFrozenHp = scout.hp;
  for (let i = 0; i < 140; i++) sim.step(SIM_DT);
  assert.equal(scout.hp, scoutFrozenHp, 'Unit with 0 remaining repair drones cannot self-repair anymore');
  assert.equal(scout.selfRepairActive, false);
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
  const harv = must(sim.spawnUnit(0, 'harvester', Math.max(4, sw.tx * TILE_SIZE), Math.max(4, sw.tz * TILE_SIZE)));
  sim.issueHarvest([harv.id], btx, btz);
  assert.notEqual(
    harv.targetCrystal?.tx === btx && harv.targetCrystal?.tz === btz,
    true,
    'Manual harvest order must ignore obstructed tile'
  );
  for (let i = 0; i < 10; i++) sim.step(SIM_DT);
  assert.equal(sim.crystalSim.amount[bIdx], 0, 'updateCrystalSim must scrub any obstructed crystal cleanly');
});

// 52. Crystal Visual Clarity, Zero Prop-Occluded Crystal Spawns, Crater Height Sync & Tight Harvester Reach
test('All crystals are unobstructed, visibly scaled >=0.35, sync height after craters, and harvesters stay within 2.35u', () => {
  for (const mapEntry of MAP_CATALOG) {
    const sim = new Simulation({ mapId: mapEntry.id, seed: 42, enableAI: false });
    const cs = crystals(sim);
    assert.ok(cs.instanceCount > 0, `${mapEntry.id}: expected crystal instances`);
    const instByPos = new Map<number, { scale: number; wy: number }>();
    const stride = CRYSTAL_INSTANCE_STRIDE;
    for (let i = 0; i < cs.instanceCount; i++) {
      const o = i * stride;
      const wx = cs.instanceData[o];
      const wz = cs.instanceData[o + 2];
      const { tx, tz } = sim.map.worldToTile(wx, wz);
      instByPos.set(tz * MAP_SIZE + tx, {
        scale: cs.instanceData[o + 3],
        wy: cs.instanceData[o + 1],
      });
    }
    const obstructGrid = must(sim.crystalObstructGrid);
    for (let idx = 0; idx < cs.amount.length; idx++) {
      if (cs.amount[idx] <= 0) continue;
      assert.equal(obstructGrid[idx], 0, `${mapEntry.id}: crystal at ${idx} must not be obstructed`);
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
  const csLive = crystals(simLive);
  const liveObstruct = must(simLive.crystalObstructGrid);
  let verifiedHarvestTicks = 0;
  for (let t = 0; t < 3600; t++) {
    simLive.step(SIM_DT);
    for (const u of simLive.units) {
      if (u.type === 'harvester' && u.state === HARV_STATE.HARVESTING && u.targetCrystal) {
        verifiedHarvestTicks++;
        const { tx, tz } = u.targetCrystal;
        const idx = tz * MAP_SIZE + tx;
        assert.ok(csLive.amount[idx] > 0, 'HARVESTING target must have positive crystal amount');
        assert.equal(liveObstruct[idx], 0, 'HARVESTING target must never be obstructed by a prop');
        const cPos = csLive.getTileCrystalWorldPos(tx, tz);
        const d = Math.hypot(cPos.x - u.x, cPos.z - u.z);
        const maxHarvestDist = simLive.teams[u.team]?.faction === 'glassbone' ? 3.65 : 2.35;
        assert.ok(
          d <= maxHarvestDist,
          `Harvester distance ${d.toFixed(2)} must stay <= ${maxHarvestDist}u while harvesting`
        );
      }
    }
  }
  assert.ok(verifiedHarvestTicks > 50, `Expected >50 verified harvesting ticks (got ${verifiedHarvestTicks})`);

  // Crater deformation right on top of a crystal tile must immediately update crystal wy on rebuild
  let targetTile: { tx: number; tz: number } | null = null;
  for (let idx = 0; idx < csLive.amount.length; idx++) {
    if (csLive.amount[idx] > 0) {
      targetTile = { tx: idx % MAP_SIZE, tz: Math.floor(idx / MAP_SIZE) };
      break;
    }
  }
  assert.ok(targetTile, 'Must find active crystal tile for crater height sync check');
  const cw = csLive.getTileCrystalWorldPos(targetTile.tx, targetTile.tz);
  simLive.createCrater(cw.x, cw.z, 3.0, 0.9);
  simLive.step(SIM_DT);
  const newY = simLive.map.getHeightAtWorld(cw.x, cw.z);
  let foundUpdated = false;
  for (let i = 0; i < csLive.instanceCount; i++) {
    const o = i * CRYSTAL_INSTANCE_STRIDE;
    if (Math.hypot(csLive.instanceData[o] - cw.x, csLive.instanceData[o + 2] - cw.z) < 0.05) {
      assert.ok(Math.abs(csLive.instanceData[o + 1] - newY) < 0.02, 'Crystal instance wy must track crater height');
      foundUpdated = true;
      break;
    }
  }
  assert.ok(foundUpdated, 'Updated crystal instance must appear after cratering');
});

// 58. Multi-Factory Speed/Queue Scaling, Helipad Parallel Lane & UI Categories Coverage
test('Multiple factories scale queue cap and build speed linearly; Helipad trains independently; UI categories cover all items', () => {
  // Check UI category coverage
  const validStructCats = new Set(UI_CATEGORIES.structures.map((c) => c.id));
  const validDroidCats = new Set(UI_CATEGORIES.droids.map((c) => c.id));
  const validVehCats = new Set(UI_CATEGORIES.vehicles.map((c) => c.id));
  const validResCats = new Set(UI_CATEGORIES.research.map((c) => c.id));
  for (const def of Object.values(BUILDINGS)) {
    if (def.buildable !== false)
      assert.ok(validStructCats.has(def.uiCategory), `Building ${def.id} missing valid uiCategory`);
  }
  for (const def of Object.values(UNITS)) {
    const set = def.category === 'droid' ? validDroidCats : validVehCats;
    assert.ok(set.has(def.uiCategory), `Unit ${def.id} missing valid uiCategory`);
  }
  for (const def of Object.values(RESEARCH)) {
    assert.ok(validResCats.has(def.uiCategory), `Research ${def.id} missing valid uiCategory`);
  }

  const { sim } = createRustbasinBaseSim(30000, 3000);
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const placeNear = (type: Parameters<Simulation['placeBuilding']>[1]) =>
    placeNearAnchor(sim, 0, type, yard, { instant: true, free: true }, 3, 14);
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
  assert.equal(
    sim.queueProduction(0, 'vehicle', 'gunship') !== false,
    true,
    'Must allow gunship on helipad while factory queue busy'
  );

  // Step 6.75s: Ironbloom tank buildTime is 12.5s, so with 2 factories it builds at 2x speed (~6.25s) while Helipad advances Gunship in parallel
  const beforeTanks = sim.units.filter((u) => u.team === 0 && u.type === 'tank').length;
  const beforeGunships = sim.units.filter((u) => u.team === 0 && u.type === 'gunship').length;
  for (let i = 0; i < 135; i++) sim.step(SIM_DT);
  const afterTanks = sim.units.filter((u) => u.team === 0 && u.type === 'tank').length;
  assert.ok(afterTanks > beforeTanks, 'Two factories must complete a 12.5s Tank inside 6.75s via 2x speed scaling');
  const gunshipItem = sim.teams[0].queues.vehicle.find((q) => q.type === 'gunship');
  assert.ok(gunshipItem && gunshipItem.progress > 5.0, 'Helipad must advance Gunship in parallel with Factory');
  const remTicks = Math.ceil(Math.max(1, UNITS.gunship.buildTime - gunshipItem.progress + 0.5) / SIM_DT);
  for (let i = 0; i < remTicks; i++) sim.step(SIM_DT);
  const afterGunships = sim.units.filter((u) => u.team === 0 && u.type === 'gunship').length;
  assert.ok(
    afterGunships > beforeGunships,
    'Helipad must complete Gunship in parallel while Foundry tanks remain queued'
  );
});

// 74. Strategy System: Adjacency District, Relay Pylon Build Influence, Aegis Dome Absorption & Logistics Drones
test('StrategySystem Adjacency bonuses, relay_pylon influence, aegis_dome shield & logistics drones', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const sw = sim.map.spawns[0];
  const fac = sim.placeBuilding(0, 'factory', sw.tx - 7, sw.tz + 2, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  const pwr = sim.placeBuilding(0, 'power', sw.tx - 4, sw.tz + 2, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(fac && pwr);
  const s = strat(sim);
  const adjFac = s.getAdjacencyBonus(fac);
  assert.ok(adjFac.prodSpeedMult > 1.0, 'Power next to Factory grants adjacency speed boost');
  assert.ok(s.getTeamPowerBonus(0) >= 15, 'Power next to Factory grants +15 grid power bonus');

  const pylon = sim.placeBuilding(0, 'relay_pylon', sw.tx + 12, sw.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(pylon);
  assert.equal(sim.isInBuildInfluence(0, sw.tx + 18, sw.tz, 2, 2), true, 'Relay Pylon extends build influence');

  const dome = sim.placeBuilding(0, 'aegis_dome', sw.tx - 7, sw.tz - 3, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(dome);
  s.update(0.1);
  const hpBefore = fac.hp;
  sim.damageBuilding(fac, 100);
  assert.equal(fac.hp, hpBefore, 'Aegis Dome must absorb damage protecting nearby structures');
  assert.ok(
    must(s.shieldDomes.get(dome.id)).shieldHp < AEGIS_SHIELD_MAX_HP,
    'Aegis Dome shield pool depletes on absorption'
  );

  for (let i = 0; i < 60; i++) s.update(0.1);
  assert.ok(s.getLogisticsBoost(0) >= 1.0, 'Logistics boost query works cleanly');
});

// 75. Directives (Research-Gated), Silent Grid Discount, Black-Market Exchange & Branching Doctrines (All 5 Factions)
test('Directives require research unlock, track active/cooldown timers, apply Silent Grid discount, and Doctrines lock mutually exclusive', () => {
  const { sim, sw } = createRustbasinBaseSim(5000, 600);
  const s = strat(sim);
  sim.placeBuilding(0, 'radar', sw.tx + 2, sw.tz - 3, { free: true, instant: true });
  sim.placeBuilding(0, 'tech', sw.tx + 2, sw.tz + 3, { free: true, instant: true });

  assert.equal(s.isDirectiveUnlocked(0, 'martial_overdrive'), false);
  assert.deepEqual(s.getUnlockedDirectives(0), []);
  assert.equal(
    sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }),
    false,
    'Directive must be rejected until its research upgrade completes'
  );

  // Unlock & activate Martial Overdrive
  sim.teams[0].research.add('upg_edict_overdrive');
  assert.equal(s.isDirectiveUnlocked(0, 'martial_overdrive'), true);
  assert.deepEqual(s.getUnlockedDirectives(0), ['martial_overdrive']);

  assert.ok(sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }));
  const activeBonus = s.getDirectiveBonuses(0);
  assert.equal(activeBonus.activeId, 'martial_overdrive');
  assert.equal(activeBonus.activeTimer, 45);
  assert.equal(activeBonus.cooldownTimer, 90);
  assert.ok(activeBonus.speedMult > 1.0);

  // Advance past active duration (45s) -> enters post-active cooldown (45s left) and blocks re-trigger
  for (let i = 0; i < 460; i++) s.update(0.1);
  const cdBonus = s.getDirectiveBonuses(0);
  assert.equal(cdBonus.activeId, null);
  assert.equal(cdBonus.activeTimer, 0);
  assert.ok(cdBonus.cooldownTimer > 0 && cdBonus.cooldownTimer < 45);
  assert.equal(
    sim.executeNetCommand(0, 'setDirective', { edictId: 'martial_overdrive' }),
    false,
    'Directive remains locked during cooldown'
  );

  // Advance past remaining cooldown -> Silent Grid unlocked & discounted research VTX cost works
  for (let i = 0; i < 450; i++) s.update(0.1);
  assert.equal(s.getDirectiveBonuses(0).cooldownTimer, 0);

  sim.teams[0].research.add('upg_edict_silent_grid');
  assert.ok(sim.executeNetCommand(0, 'setDirective', { edictId: 'silent_grid' }));
  const creditsBeforeDiscount = sim.teams[0].credits;
  const expectedDiscountedCost = Math.round(RESEARCH.upg_voltaic_ammo.cost * 0.75);
  assert.ok(sim.queueResearch(0, 'upg_voltaic_ammo'));
  assert.equal(creditsBeforeDiscount - sim.teams[0].credits, expectedDiscountedCost);

  const priceBefore = s.marketPrice;
  assert.ok(sim.executeNetCommand(0, 'tradeMarket', { action: 'buy_alloy', amount: 400 }));
  assert.ok(s.marketPrice > priceBefore, 'Buying alloy drives up Black-Market exchange rate');

  const fMap = Object.values(DOCTRINES).filter((d) => d.faction === 'ironbloom');
  assert.equal(fMap.length, 2, 'Each faction has 2 doctrine branches');
  assert.ok(sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: fMap[0].id }));
  assert.equal(
    sim.executeNetCommand(0, 'chooseDoctrine', { doctrineId: fMap[1].id }),
    false,
    'Second doctrine locked out'
  );
  assert.equal(s.getDoctrineBonuses(0).doctrineId, fMap[0].id);
});

// 97. Finite AoE4 Crystal Veins & Seep Mother Node Depletion
test('Finite AoE4 Crystal Veins & Seep Node depletion: reserve exhausts with zero infinite bloom once drained', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const cs = crystals(sim);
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
      const val =
        v === CRYSTAL_STARFIRE
          ? STARFIRE_VALUE
          : v === CRYSTAL_VOLTAIC
            ? CRYSTAL_CONFIG.voltaicValue
            : CRYSTAL_CONFIG.viridianValue;
      if (Math.hypot(tx - sp0.tx, tz - sp0.tz) < 26) {
        starterTiles++;
        starterVtx += amt * val;
      } else {
        if (v === CRYSTAL_VOLTAIC) midVoltaic++;
        if (v === CRYSTAL_STARFIRE) midStarfire++;
      }
    }
  }
  assert.ok(
    starterTiles >= 8 && starterTiles <= 18,
    `Compact starter crystal cluster expected (10-14 tiles, got ${starterTiles})`
  );
  assert.ok(
    starterVtx >= 40000 && starterVtx <= 55000,
    `Finite starter crystal vein expected (~40k-50k VTX, got ${starterVtx})`
  );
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
  while ((node.reserve ?? 0) > 0 && pulses < 30) {
    clearAroundNode();
    const prevReserve: number = node.reserve ?? 0;
    cs.seepTimer = CRYSTAL_CONFIG.seepPulseInterval + 0.05;
    updateCrystalSim(sim as unknown as CrystalSimLike, CRYSTAL_CONFIG.seepPulseInterval);
    assert.ok(
      (node.reserve ?? 0) < prevReserve,
      `Seep pulse #${pulses + 1} must draw down reserve (${prevReserve} -> ${node.reserve})`
    );
    pulses++;
  }
  assert.equal(node.reserve, 0, 'Seep Mother Node reserve must exhaust to 0');
  assert.equal(cs.seepReserves[nonStarterIdx], 0, 'crystalSim.seepReserves must reflect exhausted 0 reserve');

  // Once reserve === 0 and tiles cleared, further 18s+ cycles must produce ZERO regrowth
  clearAroundNode();
  for (let i = 0; i < 6; i++) {
    cs.seepTimer = CRYSTAL_CONFIG.seepPulseInterval + 0.05;
    updateCrystalSim(sim as unknown as CrystalSimLike, 4.0);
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
  assert.equal(BASE_ALLOY_TRICKLE, 0.5, 'BASE_ALLOY_TRICKLE must be 0.5');

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  assert.ok(
    sim.scrapFields.length >= 6,
    `Expected >= 6 scrap fields (starter + contested), got ${sim.scrapFields.length}`
  );
  const sp0 = sim.map.spawns[0];

  // Place completed Alloy Smelter near spawn 0
  const smelter = placeNearAnchor(sim, 0, 'extractor', sp0);
  assert.ok(smelter, 'Expected Alloy Smelter placement near spawn');
  sim.step(SIM_DT);
  assert.ok(
    Math.abs(sim.teams[0].alloyIncome - BASE_ALLOY_TRICKLE) < 0.01,
    'Smelter adds no Alloy income while VTX storage has room'
  );

  const salvager = sim.units.find((u) => u.team === 0 && u.type === 'salvager');
  assert.ok(salvager, 'Completed Alloy Smelter must spawn a free Salvage Crawler');

  // Inspectable scrap_field map object check
  const objs = getInspectableMapObjects(asSimLike(sim), 0);
  const scrapObj = objs.find((o) => o.kind === 'scrap_field');
  assert.ok(scrapObj, 'getInspectableMapObjects must include scrap_field');
  const scrapDesc = describeMapObject(asSimLike(sim), scrapObj, 0);
  assert.ok(
    scrapDesc &&
      /alloy|salvage|scrap/i.test(
        `${scrapDesc.title} ${scrapDesc.subtitle} ${scrapDesc.howToUse} ${scrapDesc.benefit}`
      ),
    'scrap_field must describe salvageable Alloy'
  );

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
  assert.equal(
    sim.executeNetCommand(0, 'salvage', { unitIds: [salvager.id], scrapFieldId: testField.id }),
    true,
    'salvage net command must order Salvager'
  );

  const initialTestAmt = testField.amount;
  const alloyBefore = sim.teams[0].alloy;
  let sawGathering = false;
  let sawReturning = false;
  let deposited = false;
  for (let i = 0; i < 450; i++) {
    sim.step(SIM_DT);
    if (salvager.state === SALVAGER_STATE.GATHER_SCRAP || salvager.cargo > 0) sawGathering = true;
    if (salvager.state === SALVAGER_STATE.RETURN_SMELTER || salvager.state === SALVAGER_STATE.UNLOAD_SCRAP)
      sawReturning = true;
    // Discount the yard trickle so only a Salvager deposit counts.
    if (sim.teams[0].alloy - BASE_ALLOY_TRICKLE * (i + 1) * SIM_DT > alloyBefore + 20) {
      deposited = true;
      break;
    }
  }
  assert.ok(sawGathering, 'Salvage Crawler must gather Alloy cargo from scrapField');
  assert.ok(sawReturning, 'Salvage Crawler must return to Smelter to unload');
  assert.ok(
    deposited,
    `Salvage Crawler must deposit gathered Alloy into team reserve (before=${alloyBefore}, after=${sim.teams[0].alloy})`
  );
  assert.ok(
    testField.amount < initialTestAmt,
    `Scrap field must shrink as Salvager harvests (${testField.amount} < ${initialTestAmt})`
  );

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
test('Yard 4-Tier Upgrades (75->130->200->280), Pop Cap enforcement, upgradeYard/cancelYardUpgrade NetSync/Save & AI progression', () => {
  assert.equal(YARD_TIERS[1].popCap, 75);
  assert.equal(YARD_TIERS[2].popCap, 130);
  assert.equal(YARD_TIERS[3].popCap, 200);
  assert.equal(YARD_TIERS[4].popCap, 280);

  const { sim } = createRustbasinBaseSim(40000, 12000);
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  assert.equal(sim.getPopCap(0), 75, 'Tier 1 Yard starts at 75 POP cap');

  // Place power + factories so we can test training pop cap enforcement
  assert.ok(placeNearAnchor(sim, 0, 'power', yard));
  assert.ok(placeNearAnchor(sim, 0, 'power', yard));
  const fac = placeNearAnchor(sim, 0, 'factory', yard);
  const fac2 = placeNearAnchor(sim, 0, 'factory', yard);
  assert.ok(fac && fac2);

  // Fill the army to 50 population in tanks, then use both Factory queues.
  for (let i = 0; i < 50 / UNITS.tank.popCost; i++) {
    sim.spawnUnit(0, 'tank', yard.x + 8 + (i % 4), yard.z + 8 + Math.floor(i / 4));
  }
  let queuedTanks = 0;
  while (sim.canQueueProduction(0, 'vehicle', 'tank')) {
    assert.ok(sim.queueProduction(0, 'vehicle', 'tank') !== false);
    queuedTanks++;
  }
  const usageAtCap = sim.getPopUsage(0);
  assert.ok(
    usageAtCap.used + usageAtCap.queued <= 75 && usageAtCap.used + usageAtCap.queued >= 73,
    `Queue must respect 75 POP cap (${usageAtCap.used}+${usageAtCap.queued}/${usageAtCap.cap})`
  );
  assert.equal(
    sim.canQueueProduction(0, 'vehicle', 'tank'),
    false,
    'canQueueProduction must reject units exceeding POP cap'
  );
  assert.equal(sim.queueProduction(0, 'vehicle', 'tank'), false, 'queueProduction must block units exceeding POP cap');
  assert.ok(queuedTanks >= 6);

  // Test upgradeYard & cancelYardUpgrade via NetCommands
  const creditsBefore = sim.teams[0].credits;
  const alloyBefore = sim.teams[0].alloy;
  assert.equal(
    sim.executeNetCommand(0, 'upgradeYard', { buildingId: yard.id }),
    true,
    'upgradeYard net command must start Tier 2 upgrade'
  );
  assert.equal(yard.upgradingTier, 2);
  assert.equal(sim.teams[0].credits, creditsBefore - YARD_TIERS[2].cost);
  assert.equal(sim.teams[0].alloy, alloyBefore - YARD_TIERS[2].alloyCost);

  assert.equal(
    sim.executeNetCommand(0, 'cancelYardUpgrade', { buildingId: yard.id }),
    true,
    'cancelYardUpgrade must cancel and refund'
  );
  assert.equal(yard.upgradingTier, 0);
  assert.equal(sim.teams[0].credits, creditsBefore, 'cancelYardUpgrade must refund credits');
  assert.equal(sim.teams[0].alloy, alloyBefore, 'cancelYardUpgrade must refund alloy');

  // Re-start T2 upgrade -> test serializeState/restoreState & packNetSnapshot/applyNetSnapshot mid-upgrade
  assert.equal(sim.executeNetCommand(0, 'upgradeYard', { buildingId: yard.id }), true);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(
    yard.upgradingTier === 2 && yard.upgradeProgress > 0 && yard.upgradeProgress < 1,
    'Yard upgrade must advance over time'
  );

  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'rustbasin', enableAI: false });
  simRestored.restoreState(saved);
  const restoredYard = must(simRestored.buildings.find((b) => b.id === yard.id));
  assert.equal(restoredYard.upgradingTier, 2, 'serializeState/restoreState must preserve upgradingTier');
  assert.ok(
    Math.abs(restoredYard.upgradeProgress - yard.upgradeProgress) < 0.01,
    'serializeState/restoreState must preserve upgradeProgress'
  );

  const guestSim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  guestSim.applyNetSnapshot(sim.packNetSnapshot(true));
  const guestYard = must(guestSim.buildings.find((b) => b.id === yard.id));
  assert.equal(guestYard.upgradingTier, 2, 'packNetSnapshot/applyNetSnapshot must sync upgradingTier');
  assert.ok(
    Math.abs(guestYard.upgradeProgress - yard.upgradeProgress) < 0.02,
    'packNetSnapshot/applyNetSnapshot must sync upgradeProgress'
  );

  // Complete T2 -> T3 -> T4 upgrades and verify 56 -> 84 -> 120 POP caps and HP scaling
  const hpT1 = yard.maxHp;
  const finishUpgrade = (expectedTier: keyof typeof YARD_TIERS) => {
    const maxTicks = Math.ceil((YARD_TIERS[expectedTier].time + 5) / SIM_DT);
    for (let i = 0; i < maxTicks && yard.yardTier < expectedTier; i++) sim.step(SIM_DT);
    assert.equal(yard.yardTier, expectedTier, `Yard must complete upgrade to Tier ${expectedTier}`);
    assert.equal(
      sim.getPopCap(0),
      YARD_TIERS[expectedTier].popCap,
      `Tier ${expectedTier} POP cap must equal ${YARD_TIERS[expectedTier].popCap}`
    );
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
  const aiYard = must(aiSim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  for (let i = 0; i < 60 / UNITS.tank.popCost; i++) {
    aiSim.spawnUnit(1, 'tank', aiYard.x + 8 + (i % 5), aiYard.z + 8 + Math.floor(i / 5));
  }
  for (let i = 0; i < 240 && aiYard.upgradingTier === 0 && aiYard.yardTier === 1; i++) {
    aiSim.step(SIM_DT);
  }
  assert.ok(
    aiYard.upgradingTier >= 2 || aiYard.yardTier >= 2,
    'AI must automatically upgrade Construction Yard when approaching pop cap'
  );
});

// 99b. Losing the last Construction Yard drops the pop cap to 0; one MCV from a War Foundry must still train
test('No yard + War Foundry at 0 POP cap: one MCV trains past the cap, every other unit stays held', () => {
  const { sim } = createRustbasinBaseSim(20000, 6000);
  const ts = sim.teams[0];
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  assert.ok(placeNearAnchor(sim, 0, 'power', yard));
  assert.ok(placeNearAnchor(sim, 0, 'power', yard));
  assert.ok(placeNearAnchor(sim, 0, 'factory', yard));

  // A tank queued while the yard stood sits at the head of the foundry lane.
  assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'tank', category: 'vehicle' }), true);
  assert.equal(sim.isMcvPopCapExempt(0, 'mcv'), false, 'no exemption while a yard stands');

  sim.damageBuilding(yard, yard.maxHp + 5000);
  sim.step(SIM_DT);
  assert.ok(!sim.buildings.some((b) => b.team === 0 && b.type === 'yard' && b.hp > 0), 'yard destroyed');
  assert.equal(sim.teams[0].defeated, false, 'the foundry keeps the team in the match');
  assert.equal(sim.getPopCap(0), 0, 'no yard means a 0 POP cap');

  const train = (type: string) => sim.getNetCommandFailureReason(0, 'trainUnit', { type, category: 'vehicle' });
  assert.equal(train('tank')?.code, 'POP_CAP', 'other units stay held by the cap');
  assert.equal(train('scout')?.code, 'POP_CAP', 'other units stay held by the cap');
  assert.equal(sim.isMcvPopCapExempt(0, 'tank'), false, 'only the MCV is exempt');
  assert.equal(sim.isMcvPopCapExempt(0, 'mcv'), true);
  assert.equal(train('mcv'), null, 'the MCV is trainable at 0 POP cap');
  assert.equal(sim.executeNetCommand(0, 'trainUnit', { type: 'mcv', category: 'vehicle' }), true);
  assert.equal(train('mcv')?.code, 'POP_CAP', 'at most one MCV queued or in flight');
  assert.equal(sim.queueProduction(0, 'vehicle', 'mcv'), false);
  assert.deepEqual(
    ts.queues.vehicle.map((q) => q.type),
    ['tank', 'mcv'],
    'queue order is left alone'
  );

  const mcvAlive = () => sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === 'mcv');
  const maxTicks = Math.ceil((UNITS.mcv.buildTime * 4) / SIM_DT);
  for (let i = 0; i < maxTicks && mcvAlive().length === 0; i++) sim.step(SIM_DT);
  assert.equal(mcvAlive().length, 1, 'the MCV builds past the held tank and spawns at 0 POP cap');
  assert.deepEqual(
    ts.queues.vehicle.map((q) => q.type),
    ['tank'],
    'the tank stays queued, held by the cap'
  );

  const tankItem = ts.queues.vehicle[0];
  const tankTicks = Math.ceil((tankItem.buildTime * 4) / SIM_DT);
  for (let i = 0; i < tankTicks && tankItem.progress < tankItem.buildTime; i++) sim.step(SIM_DT);
  for (let i = 0; i < 20; i++) sim.step(SIM_DT);
  assert.equal(sim.units.filter((u) => u.team === 0 && u.hp > 0 && u.type === 'tank').length, 0, 'tank still held');
  assert.equal(ts.queues.vehicle[0].progress, ts.queues.vehicle[0].buildTime, 'held tank waits at full progress');
  assert.equal(sim.isMcvPopCapExempt(0, 'mcv'), false, 'a live MCV ends the exemption');
  assert.equal(train('mcv')?.code, 'POP_CAP', 'no second MCV while one is alive');
  assert.equal(train('tank')?.code, 'POP_CAP');
});

test('yard placement and MCV deployment share salvage margins and obstruction priorities', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const { w, h } = BUILDINGS.yard;
  const tx = 70;
  const tz = 72;
  const apron = sim._ensureExitApronGrid();
  for (let z = tz; z < tz + h; z++) {
    for (let x = tx; x < tx + w; x++) {
      const i = z * MAP_SIZE + x;
      sim.map.biomes[i] = BIOME.DIRT;
      sim.pathfinder.buildingGrid[i] = 0;
      apron[i] = 0;
    }
  }
  const reason = () => sim.getPlacementFailureReason(0, 'yard', tx, tz, { free: true, ignoreInfluence: true });
  const node = { tx: tx + w + 1, tz: tz + h };
  sim.map.salvageNodes = [node];
  assert.equal(reason(), null);
  assert.equal(sim.canDeployMcvAt(0, tx, tz), true);
  node.tx--;
  assert.equal(reason(), 'BLOCKED_ENTITY');
  assert.equal(sim.canDeployMcvAt(0, tx, tz), false);
  node.tx = tx - 1;
  node.tz = tz - 1;
  assert.equal(reason(), 'BLOCKED_ENTITY');
  node.tz--;
  sim.map.biomes[tz * MAP_SIZE + tx] = BIOME.WATER;
  assert.equal(reason(), 'BLOCKED_TERRAIN');
  apron[tz * MAP_SIZE + tx + 1] = 1;
  assert.equal(reason(), 'BLOCKED_EXIT_ZONE');
  sim.pathfinder.buildingGrid[(tz + h - 1) * MAP_SIZE + tx + w - 1] = 1;
  assert.equal(reason(), 'BLOCKED_ENTITY');
});

// 101. Boot Start Button, Exit/Dock Clearance Aprons & Worker Path-Blocked Alerts
test('Boot screen START COMMAND button, reserved building exit aprons & Harvester/Salvager path-blocked alert', () => {
  const rootDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
  const html = fs.readFileSync(path.join(rootDir, 'index.html'), 'utf8');
  const splashSrc = fs.readFileSync(path.join(rootDir, 'src/ui/bootSplash.ts'), 'utf8');
  assert.ok(
    html.includes('id="boot-start-btn"') && html.includes('START COMMAND'),
    'index.html must include #boot-start-btn'
  );
  assert.ok(
    splashSrc.includes('waitForStart') && splashSrc.includes('_readyToStart'),
    'bootSplash.js must wait for user START click'
  );

  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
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
  const harvStats = getEntityInspectorData(asSimLike(sim), harv);
  assert.ok(
    harvStats.buffs.some((b) => b.kind === 'debuff' && /BLOCKED/i.test(b.label)),
    'Harvester inspector must display path-blocked debuff badge'
  );
});

// The Orbital Launchpad / Starshield flight tests live in tests/orbitalLaunchpad.test.js.
test('Maglev 3-car train docks at route stations on maglev_ringline', () => {
  // Verify Maglev 3-car train & station docking on maglev_ringline
  const magSim = new Simulation(generateMap('maglev_ringline'), { enableAI: false, seed: 4242 });
  const maglev = worldMech(magSim).maglev;
  assert.ok(maglev && maglev.train, 'maglev_ringline must initialize maglev train');
  assert.equal(must(maglev.train.cars).length, 2, 'Maglev train must have 2 trailing passenger cars');
  assert.ok(maglev.waystations.length >= 2, 'Maglev route must have stations');
  let sawDocked = maglev.train.state === 'docked';
  for (let i = 0; i < 600 && !sawDocked; i++) {
    magSim.step(SIM_DT);
    if (maglev.train.state === 'docked') sawDocked = true;
  }
  assert.equal(sawDocked, true, 'Maglev train must stop and dock at route stations');
});

// Phase 2b (#56): Substation (+60 power, 6s capture) with unique IDs
test('Phase 2b (#56): Substations capture independently by unique ID and grant +60 power each', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 4242 });
  const wm = worldMech(sim);
  const subs = wm.techLandmarks.filter((l) => l.type === 'substation');
  assert.ok(subs.length >= 2, 'Expected at least 2 substation landmarks');
  const ids = new Set(subs.map((l) => l.id));
  assert.equal(ids.size, subs.length, 'Each substation must have a unique ID');

  const powerBefore0 = sim.teams[0].powerProduced;
  const eng0 = must(sim.spawnUnit(0, 'engineer', subs[0].x, subs[0].z));
  const eng1 = must(sim.spawnUnit(1, 'engineer', subs[1].x, subs[1].z));
  assert.ok(wm.captureLandmark(eng0, subs[0].id));
  assert.ok(wm.captureLandmark(eng1, subs[1].id));

  assert.equal(subs[0].owner, 0);
  assert.equal(subs[1].owner, 1, 'Capturing substation_0 must not overwrite substation_1');
  assert.equal(wm.getTeamPowerBonus(0), 60, 'Single substation grants +60 power');
  assert.equal(wm.getTeamPowerBonus(1), 60, 'Second substation grants +60 power to opponent');
  assert.equal(sim.teams[0].powerProduced, powerBefore0 + 60, 'Recalculated economy applies +60 substation power');
});

test('Alloy Smelter smelts overflow VTX into Alloy, never below the reserve line and never past Alloy storage', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const sp0 = sim.map.spawns[0];
  assert.ok(placeNearAnchor(sim, 0, 'power', sp0), 'Expected power plant placement near spawn');
  const smelter = placeNearAnchor(sim, 0, 'extractor', sp0);
  assert.ok(smelter, 'Expected Alloy Smelter placement near spawn');
  for (const u of sim.units) if (u.team === 0 && (u.type === 'salvager' || u.type === 'harvester')) u.hp = 0;
  sim.step(SIM_DT);
  const ts = sim.teams[0];
  const reserve = ts.storageCap * SMELTER_VTX_RESERVE_FRAC;

  // Below the line: nothing is smelted.
  ts.credits = reserve - 50;
  ts.alloy = 0;
  sim.step(SIM_DT);
  assert.equal(ts.credits, reserve - 50, 'VTX below the reserve line is never smelted');
  assert.equal(ts.lowPower, false, 'The test base has power');
  // The yard trickle, after this faction's yield multiplier.
  const trickle = ts.alloyIncome;
  assert.ok(
    trickle >= BASE_ALLOY_TRICKLE - 0.01 && trickle < BASE_ALLOY_TRICKLE * 1.5,
    `Only the yard trickle (${trickle})`
  );

  // Full VTX storage: one smelter makes SMELTER_ALLOY_PER_SEC on top of the trickle, at 4 VTX per Alloy.
  ts.credits = ts.storageCap;
  ts.alloy = 0;
  const steps = Math.round(5 / SIM_DT);
  for (let i = 0; i < steps; i++) sim.step(SIM_DT);
  const smelted = ts.alloy - trickle * steps * SIM_DT;
  assert.ok(Math.abs(smelted - SMELTER_ALLOY_PER_SEC * 5) < 0.05, `5 s of smelting yields ~5 Alloy (got ${smelted})`);
  assert.ok(
    Math.abs(ts.storageCap - ts.credits - (5 * ts.upkeepPerMinute) / 60 - smelted * SMELTER_VTX_PER_ALLOY) < 0.5,
    'Smelting costs SMELTER_VTX_PER_ALLOY VTX per Alloy'
  );
  assert.ok(Math.abs(ts.alloyIncome - trickle - SMELTER_ALLOY_PER_SEC) < 0.01, 'Alloy income shows the smelting');

  // Just above the line: smelting stops at the line.
  ts.credits = reserve + 2;
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  // Only upkeep may spend the reserve once the smelter stops.
  const afterUpkeep = reserve - (2 * ts.upkeepPerMinute) / 60;
  assert.ok(
    Math.abs(ts.credits - afterUpkeep) < 1e-6,
    `Smelting stops at the reserve line (${ts.credits} vs ${afterUpkeep})`
  );

  // Full Alloy storage: VTX is kept.
  ts.credits = ts.storageCap;
  ts.alloy = ts.alloyStorageCap;
  sim.step(SIM_DT);
  assert.equal(ts.credits, ts.storageCap, 'No VTX is smelted into full Alloy storage');

  // An unpowered smelter does nothing.
  smelter.poweredOff = true;
  ts.alloy = 0;
  sim.step(SIM_DT);
  assert.equal(ts.credits, ts.storageCap, 'A powered-off smelter does not smelt');
});

test('Alloy and VTX storage-full alerts are local-team only and target own base structures, never (0, 0)', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const sp0 = sim.map.spawns[0];
  const smelter = placeNearAnchor(sim, 0, 'extractor', sp0);
  const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  const ref0 = sim.buildings.find((b) => b.team === 0 && b.type === 'refinery');
  assert.ok(smelter && yard0 && ref0, 'Expected local team yard, refinery, and smelter');

  sim.time = 25;
  sim.alerts.length = 0;
  // Enemy (team 1) alloy & credit overflow must never emit a notification for localTeam 0.
  sim.teams[1].alloy = sim.teams[1].alloyStorageCap;
  sim.teams[1].credits = sim.teams[1].storageCap;
  sim.depositAlloy(1, 50);
  sim.depositCredits(1, 200);
  assert.equal(
    sim.alerts.filter((a) => a.type === 'alloy_storage' || a.type === 'storage').length,
    0,
    'Enemy storage overflow must never emit a storage alert to the local player'
  );

  // Local team alloy overflow with no explicit world coords must anchor at own smelter/yard, never (0, 0).
  sim.teams[0].alloy = sim.teams[0].alloyStorageCap;
  sim.depositAlloy(0, 50);
  const alloyAlert = sim.alerts.find((a) => a.type === 'alloy_storage');
  assert.ok(alloyAlert, 'Expected local alloy_storage alert when Alloy storage is full');
  assert.equal(alloyAlert.team, 0);
  assert.ok(alloyAlert.x !== 0 || alloyAlert.z !== 0, 'alloy_storage alert must not use (0, 0)');
  assert.equal(alloyAlert.x, smelter.x, 'alloy_storage alert anchors at own smelter X');
  assert.equal(alloyAlert.z, smelter.z, 'alloy_storage alert anchors at own smelter Z');

  // Local team VTX overflow with no explicit world coords must anchor at own refinery/yard, never (0, 0).
  sim.teams[0].credits = sim.teams[0].storageCap;
  sim.depositCredits(0, 200);
  const vtxAlert = sim.alerts.find((a) => a.type === 'storage');
  assert.ok(vtxAlert, 'Expected local storage alert when VTX storage is full');
  assert.equal(vtxAlert.team, 0);
  assert.ok(vtxAlert.x !== 0 || vtxAlert.z !== 0, 'storage alert must not use (0, 0)');
  assert.equal(vtxAlert.x, ref0.x, 'storage alert anchors at own refinery X');
  assert.equal(vtxAlert.z, ref0.z, 'storage alert anchors at own refinery Z');
});

test('Harvesters spread across crystal tiles and nearby refineries, and unload faster at power-adjacent refineries', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  const ref0 = sim.buildings.find((b) => b.team === 0 && b.type === 'refinery');
  const harv0 = sim.units.find((u) => u.team === 0 && u.type === 'harvester');
  assert.ok(ref0 && harv0, 'Expected starting refinery and harvester');

  // Crystal spreading: a second harvester at the same spot picks a distinct tile when harv0 claims one.
  const firstTile = sim._findBestCrystalForHarvester(harv0);
  assert.ok(firstTile, 'Expected at least one harvestable crystal tile');
  harv0.targetCrystal = firstTile;
  harv0.state = 'HARVESTING';
  const harv1 = sim.spawnUnit(0, 'harvester', harv0.x, harv0.z, 0);
  assert.ok(harv1, 'Expected second harvester');
  const secondTile = sim._findBestCrystalForHarvester(harv1);
  assert.ok(secondTile, 'Expected crystal tile for second harvester');
  assert.ok(
    secondTile.tx !== firstTile.tx || secondTile.tz !== firstTile.tz,
    'Second harvester should spread to an unclaimed crystal tile instead of stacking on the same tile'
  );

  // Power-adjacent refinery speeds up unloading via powered_hub prodSpeedMult.
  const powerNextToRef = placeNearAnchor(sim, 0, 'power', { tx: ref0.tx, tz: ref0.tz });
  assert.ok(powerNextToRef, 'Expected power plant adjacent to refinery');
  sim._influenceVersion = (sim._influenceVersion || 0) + 1;
  const adj = sim.strategy?.getAdjacencyBonus?.(ref0);
  assert.ok((adj?.prodSpeedMult ?? 1) > 1.0, 'Expected powered_hub bonus on refinery next to power plant');
  harv0.targetRefineryId = ref0.id;
  harv0.state = 'UNLOADING';
  harv0.unloadTimer = 0;
  sim._updateHarvester(harv0, SIM_DT);
  assert.ok(
    harv0.unloadTimer > SIM_DT * 1.05,
    `Power-adjacent refinery should advance unloadTimer faster than 1x dt (got ${harv0.unloadTimer})`
  );
});

test('Enemy sleeper detonation in unexplored fog between non-viewer teams does not emit a local alert ping', () => {
  const sim = new Simulation({ mapId: 'quadrant_megaplex', players: 4, enableAI: false, weatherEnabled: false });
  sim.localTeam = 0;
  sim.alertPings.length = 0;
  const sp2 = sim.map.spawns[2];
  const w2 = sim.map.tileToWorld(sp2.tx, sp2.tz);
  // Ensure tile is unexplored/not visible to team 0.
  const fog0 = sim.getTeamFog(0) as { isWorldVisible?: (x: number, z: number) => boolean } | null;
  assert.ok(
    fog0?.isWorldVisible && !fog0.isWorldVisible(w2.x, w2.z),
    'Team 2 spawn should be outside team 0 live vision'
  );
  const sleepers = sim.sleepers as unknown as {
    registerSleeper: (input: { team: number; x: number; z: number }) => { id: number } | null;
    springSleeper: (team: number, id: number) => { ok: boolean } | null;
  };
  const sleeper = sleepers.registerSleeper({ team: 2, x: w2.x, z: w2.z });
  assert.ok(sleeper, 'Expected sleeper registration');
  // Detonate against a team 3 enemy unit far inside fog.
  sim.spawnUnit(3, 'droid', w2.x + 0.5, w2.z + 0.5, 0);
  const res = sleepers.springSleeper(2, sleeper.id);
  assert.equal(res?.ok, true);
  assert.equal(
    sim.alertPings.filter((p) => p.kind === 'ambush').length,
    0,
    'Hidden enemy-vs-enemy sleeper detonation must not push an ambush alert ping to localTeam 0'
  );
});

test('Harvesters remember their manually assigned crystal field across dropoffs, saves, and net snapshots, and fall back once depleted', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  const cs = crystals(sim);
  const ref0 = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const harv = must(sim.units.find((u) => u.team === 0 && u.type === 'harvester'));

  // Find a distant walkable non-concrete tile >= 24 tiles from the refinery to seed a Starfire field
  const refTx = ref0.tx;
  const refTz = ref0.tz;
  let starA: { tx: number; tz: number } | null = null;
  let starB: { tx: number; tz: number } | null = null;
  for (let tz = 10; tz < MAP_SIZE - 10 && !starA; tz++) {
    for (let tx = 10; tx < MAP_SIZE - 10 && !starA; tx++) {
      const d = Math.hypot(tx - refTx, tz - refTz);
      if (d < 26 || d > 44) continue;
      if (!cs.canTileGrowCrystal(tx, tz, sim.pathfinder.buildingGrid, sim.crystalObstructGrid, true)) continue;
      if (!cs.canTileGrowCrystal(tx + 1, tz, sim.pathfinder.buildingGrid, sim.crystalObstructGrid, true)) continue;
      const w = sim.map.tileToWorld(tx, tz);
      const path = sim.pathfinder.findPathWorld(ref0.x, ref0.z, w.x, w.z, {
        teamAlliance: sim._getAlliance(0),
        teamId: 0,
        allowPartial: false,
      });
      if (path.length > 0) {
        starA = { tx, tz };
        starB = { tx: tx + 1, tz };
      }
    }
  }
  assert.ok(starA && starB, 'Expected reachable distant tiles for Starfire field');

  const idxA = starA.tz * MAP_SIZE + starA.tx;
  const idxB = starB.tz * MAP_SIZE + starB.tx;
  cs.fieldMask[idxA] = 1;
  cs.fieldMask[idxB] = 1;
  cs.amount[idxA] = 80;
  cs.variant[idxA] = CRYSTAL_STARFIRE;
  cs.growthScale[idxA] = 1;
  cs.amount[idxB] = 75;
  cs.variant[idxB] = CRYSTAL_STARFIRE;
  cs.growthScale[idxB] = 1;
  cs.rebuildRenderData();

  // Without a manual assignment, harvester standing right at refinery prefers its nearby starter Viridian field
  harv.x = ref0.x;
  harv.z = ref0.z + ref0.h * TILE_SIZE * 0.5 + 1.0;
  harv.harvestAnchor = null;
  const autoPick = must(sim._findBestCrystalForHarvester(harv));
  assert.ok(
    Math.hypot(autoPick.tx - starA.tx, autoPick.tz - starA.tz) > 10,
    'Unassigned harvester at refinery should naturally pick closer base crystal field'
  );

  // Assign harvester to the distant Starfire field
  sim.issueHarvest([harv.id], starA.tx, starA.tz);
  assert.deepEqual(harv.harvestAnchor, starA, 'issueHarvest must record harvestAnchor');

  // Force early return to refinery: harvestAnchor must persist
  sim.issueReturnCargo([harv.id], ref0.id);
  assert.deepEqual(harv.harvestAnchor, starA, 'issueReturnCargo must preserve harvestAnchor');

  // Complete unloading right at refinery and verify next seek goes back to assigned Starfire field
  harv.x = ref0.x;
  harv.z = ref0.z + ref0.h * TILE_SIZE * 0.5 + 1.0;
  harv.cargo = harv.cargoCapacity;
  harv.cargoValue = harv.cargoCapacity * STARFIRE_VALUE;
  harv.state = HARV_STATE.UNLOADING;
  harv.unloadTimer = harv.unloadTime;
  sim._updateHarvester(harv, SIM_DT);
  assert.equal(harv.state, HARV_STATE.SEEK_CRYSTAL);
  const assignedPick = must(sim._findBestCrystalForHarvester(harv));
  assert.deepEqual(assignedPick, starA, 'After unloading at refinery, harvester must return to assigned crystal field');

  // Save/restore parity
  const saved = sim.serializeState();
  const simRestored = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  assert.equal(simRestored.restoreState(saved), true);
  const restoredHarv = must(simRestored.units.find((u) => u.id === harv.id));
  assert.deepEqual(restoredHarv.harvestAnchor, starA, 'serializeState/restoreState must round-trip harvestAnchor');

  // Multiplayer snapshot parity
  const guest = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  assert.equal(guest.applyNetSnapshot(JSON.parse(JSON.stringify(sim.packNetSnapshot(0)))), true);
  const guestHarv = must(guest.units.find((u) => u.id === harv.id));
  assert.deepEqual(guestHarv.harvestAnchor, starA, 'packNetSnapshot/applyNetSnapshot must round-trip harvestAnchor');

  // When the exact clicked tile depletes, harvester shifts to neighboring tile in the same assigned field
  cs.amount[idxA] = 0;
  cs.variant[idxA] = 0;
  cs.rebuildRenderData();
  const neighborPick = must(sim._findBestCrystalForHarvester(harv));
  assert.deepEqual(neighborPick, starB, 'Depleted anchor tile must shift to neighboring tile in assigned field');

  // Once the entire assigned field depletes, harvestAnchor clears and harvester falls back to remaining fields
  cs.amount[idxB] = 0;
  cs.variant[idxB] = 0;
  cs.rebuildRenderData();
  const fallbackPick = must(sim._findBestCrystalForHarvester(harv));
  assert.equal(harv.harvestAnchor, null, 'Fully depleted assigned field must release harvestAnchor');
  assert.ok(
    Math.hypot(fallbackPick.tx - starA.tx, fallbackPick.tz - starA.tz) > 10,
    'After assigned field depletes, harvester should fall back to nearby remaining crystals'
  );

  // issueStop and issueMove clear harvestAnchor
  cs.amount[idxA] = 50;
  cs.variant[idxA] = CRYSTAL_STARFIRE;
  cs.rebuildRenderData();
  sim.issueHarvest([harv.id], starA.tx, starA.tz);
  assert.deepEqual(harv.harvestAnchor, starA);
  sim.issueStop([harv.id]);
  assert.equal(harv.harvestAnchor, null, 'issueStop must clear harvestAnchor');

  sim.issueHarvest([harv.id], starA.tx, starA.tz);
  assert.deepEqual(harv.harvestAnchor, starA);
  sim.issueMove([harv.id], ref0.x, ref0.z);
  assert.equal(harv.harvestAnchor, null, 'Manual issueMove must clear harvestAnchor');
});

test('Vitrix crystals support hover/click picking and inspection with remaining amount, VTX value, and strict FoW gating', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  const cs = crystals(sim);
  const fog0 = fogOf(sim);
  const simLike = asSimLike(sim);

  // Pick an active starter Viridian crystal tile
  let virIdx = -1;
  for (let i = 0; i < cs.amount.length; i++) {
    if (cs.amount[i] > 0 && cs.variant[i] === CRYSTAL_VIRIDIAN) {
      virIdx = i;
      break;
    }
  }
  assert.ok(virIdx >= 0, 'Expected at least one starter Viridian crystal');
  const virTx = virIdx % MAP_SIZE;
  const virTz = (virIdx - virTx) / MAP_SIZE;
  const virPos = cs.getTileCrystalWorldPos(virTx, virTz);

  // Visible Viridian crystal: pickable and shows exact remaining units & VTX
  fog0.grid[virIdx] = 2;
  const picked = pickMapObjectAtScreen(simLike, 0, 0, 0, null, 0, 0, { wx: virPos.x, wz: virPos.z });
  assert.ok(picked, 'Hovering over visible Viridian crystal must pick it');
  assert.equal(picked.kind, 'vitrix_crystal');
  assert.equal(picked.id, virIdx);

  const virAmt = cs.amount[virIdx];
  assert.ok(virAmt > 255, `Expected high-capacity starter Viridian tile > 255 units (got ${virAmt})`);
  const virDesc = must(describeMapObject(simLike, picked, 0));
  assert.equal(virDesc.title, 'VIRIDIAN VITRIX');
  assert.ok(
    virDesc.hoverLabel?.includes(`${virAmt}/${CRYSTAL_CONFIG.viridianMaxAmount}`),
    `Expected hoverLabel to show remaining units (got "${virDesc.hoverLabel}")`
  );
  assert.ok(
    virDesc.hoverLabel?.includes(`${(virAmt * CRYSTAL_CONFIG.viridianValue).toLocaleString()} VTX`),
    `Expected hoverLabel to show VTX value (got "${virDesc.hoverLabel}")`
  );
  assert.equal(virDesc.barRatio, virAmt / CRYSTAL_CONFIG.viridianMaxAmount);

  // Harvesting reduces reported remaining units & VTX live
  cs.harvestTile(virTx, virTz, 20);
  const afterHarvestDesc = must(describeMapObject(simLike, picked, 0));
  assert.ok(afterHarvestDesc.hoverLabel?.includes(`${virAmt - 20}/${CRYSTAL_CONFIG.viridianMaxAmount}`));

  // High-capacity (>255) Viridian tiles round-trip cleanly through save/restore and net snapshots
  const savedVir = sim.serializeState();
  const restoredVir = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  assert.equal(restoredVir.restoreState(savedVir), true);
  assert.equal(restoredVir.crystalSim.amount[virIdx], virAmt - 20);
  const guestVir = new Simulation({ mapId: 'rustbasin', seed: 42, enableAI: false, weatherEnabled: false });
  assert.equal(guestVir.applyNetSnapshot(JSON.parse(JSON.stringify(sim.packNetSnapshot(0)))), true);
  assert.equal(guestVir.crystalSim.amount[virIdx], virAmt - 20);

  // Seed Voltaic & Starfire tiles to verify tier values & FoW gating
  const testTx = Math.min(MAP_SIZE - 5, virTx + 4);
  const testTz = Math.min(MAP_SIZE - 5, virTz + 4);
  const testIdx = testTz * MAP_SIZE + testTx;
  cs.amount[testIdx] = 60;
  cs.variant[testIdx] = CRYSTAL_STARFIRE;
  cs.rebuildRenderData();
  const starPos = cs.getTileCrystalWorldPos(testTx, testTz);

  // Unexplored (0): must NEVER pick or describe for player team 0
  fog0.grid[testIdx] = 0;
  assert.equal(
    pickMapObjectAtScreen(simLike, 0, 0, 0, null, 0, 0, { wx: starPos.x, wz: starPos.z })?.id === testIdx,
    false,
    'Unexplored crystal must not be pickable'
  );
  assert.equal(
    describeMapObject(simLike, { kind: 'vitrix_crystal', id: testIdx }, 0),
    null,
    'Unexplored crystal must not be describable'
  );

  // Explored under Fog (1): pickable as known deposit, but must NOT leak live remaining amount
  fog0.grid[testIdx] = 1;
  const fogDesc = must(describeMapObject(simLike, { kind: 'vitrix_crystal', id: testIdx }, 0));
  assert.equal(fogDesc.title, 'STARFIRE VITRIX');
  assert.equal(fogDesc.barRatio, null, 'Explored fog crystal must not leak live barRatio');
  assert.equal(fogDesc.barText, 'OUT OF SIGHT');
  assert.equal(fogDesc.hoverLabel?.includes('60/100'), false, 'Explored fog crystal must not leak live amount');

  // Observer (-1) or live visible (2): sees exact Starfire & Voltaic amounts and values
  const obsStarDesc = must(describeMapObject(simLike, { kind: 'vitrix_crystal', id: testIdx }, -1));
  assert.ok(obsStarDesc.hoverLabel?.includes('60/100'));
  assert.ok(obsStarDesc.hoverLabel?.includes(`${(60 * STARFIRE_VALUE).toLocaleString()} VTX`));

  cs.variant[testIdx] = CRYSTAL_VOLTAIC;
  cs.amount[testIdx] = 50;
  fog0.grid[testIdx] = 2;
  const volDesc = must(describeMapObject(simLike, { kind: 'vitrix_crystal', id: testIdx }, 0));
  assert.equal(volDesc.title, 'VOLTAIC VITRIX');
  assert.ok(volDesc.hoverLabel?.includes('50/100'));
  assert.ok(volDesc.hoverLabel?.includes(`${(50 * CRYSTAL_CONFIG.voltaicValue).toLocaleString()} VTX`));

  // Fully depleted crystal returns null
  cs.amount[testIdx] = 0;
  cs.variant[testIdx] = 0;
  assert.equal(describeMapObject(simLike, { kind: 'vitrix_crystal', id: testIdx }, 0), null);
});

test('Vat Silo & Ingot Bunker add +5k base storage and upgrade to Tier 2 (+10k) with cancel, net, and save parity', () => {
  const { sim } = createRustbasinBaseSim(20000, 5000);
  const baseVtxCap = sim.teams[0].storageCap;
  const baseAlloyCap = sim.teams[0].alloyStorageCap;

  placeNearSpawn(sim, 0, 'power', { free: true, instant: true }, -4, -3);
  const silo = must(placeNearSpawn(sim, 0, 'silo', { free: true, instant: true }, -4, 3));
  const bunker = must(placeNearSpawn(sim, 0, 'alloysilo', { free: true, instant: true }, 4, 3));
  assert.equal(BUILDINGS.silo.storage, 5000);
  assert.equal(BUILDINGS.alloysilo.alloyStorage, 5000);
  assert.equal(sim.teams[0].storageCap, baseVtxCap + 5000, 'Tier 1 Vat Silo must grant +5,000 VTX cap');
  assert.equal(sim.teams[0].alloyStorageCap, baseAlloyCap + 5000, 'Tier 1 Ingot Bunker must grant +5,000 Alloy cap');

  // Start & cancel upgrade refunds exact resources
  const crBefore = sim.teams[0].credits;
  const alBefore = sim.teams[0].alloy;
  assert.equal(sim.executeNetCommand(0, 'upgradeSilo', { buildingId: silo.id }), true);
  assert.equal(silo.upgradingTier, 2);
  assert.equal(sim.teams[0].credits, crBefore - SILO_TIER2_UPGRADE.silo.cost);
  assert.equal(sim.teams[0].alloy, alBefore - SILO_TIER2_UPGRADE.silo.alloyCost);
  assert.equal(sim.executeNetCommand(0, 'cancelSiloUpgrade', { buildingId: silo.id }), true);
  assert.equal(silo.upgradingTier, 0);
  assert.equal(sim.teams[0].credits, crBefore);
  assert.equal(sim.teams[0].alloy, alBefore);

  // Upgrade both silos to Tier 2 and verify mid-upgrade save/net parity + final +10k cap & HP boost
  const siloBaseMaxHp = silo.maxHp;
  const bunkerBaseMaxHp = bunker.maxHp;
  assert.equal(sim.upgradeSilo(0, silo.id), true);
  assert.equal(sim.executeNetCommand(0, 'upgradeSilo', { buildingId: bunker.id }), true);
  for (let i = 0; i < 40; i++) sim.step(SIM_DT);
  assert.ok(silo.upgradeProgress > 0 && silo.upgradeProgress < 1);

  const savedMid = sim.serializeState();
  const restoredMid = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  assert.equal(restoredMid.restoreState(savedMid), true);
  const restoredSiloMid = must(restoredMid.buildings.find((b) => b.id === silo.id));
  assert.equal(restoredSiloMid.upgradingTier, 2);
  assert.ok(restoredSiloMid.upgradeProgress > 0);

  for (let i = 0; i < 300; i++) sim.step(SIM_DT);
  assert.equal(silo.yardTier, 2);
  assert.equal(bunker.yardTier, 2);
  assert.equal(silo.upgradingTier, 0);
  assert.equal(bunker.upgradingTier, 0);
  assert.ok(silo.maxHp > siloBaseMaxHp, 'Tier 2 Vat Silo must gain HP bonus');
  assert.ok(bunker.maxHp > bunkerBaseMaxHp, 'Tier 2 Ingot Bunker must gain HP bonus');
  assert.equal(sim.teams[0].storageCap, baseVtxCap + 10000, 'Tier 2 Vat Silo must grant +10,000 VTX cap');
  assert.equal(sim.teams[0].alloyStorageCap, baseAlloyCap + 10000, 'Tier 2 Ingot Bunker must grant +10,000 Alloy cap');
  assert.equal(sim.upgradeSilo(0, silo.id), false, 'Cannot upgrade past Tier 2');

  // Entity inspector stats report Tier 2 +10000 cap
  const siloStats = must(getEntityInspectorData(asSimLike(sim), silo));
  assert.ok(siloStats.stats.some((st) => st.id === 'storage' && st.value === '+$10000' && st.state === 'buff'));
  const bunkerStats = must(getEntityInspectorData(asSimLike(sim), bunker));
  assert.ok(bunkerStats.stats.some((st) => st.id === 'alloycap' && st.value === '+10000' && st.state === 'buff'));

  // Save/restore & net snapshot preserve Tier 2 state and +10k cap
  const savedT2 = sim.serializeState();
  const restoredT2 = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  assert.equal(restoredT2.restoreState(savedT2), true);
  assert.equal(restoredT2.teams[0].storageCap, baseVtxCap + 10000);
  assert.equal(restoredT2.teams[0].alloyStorageCap, baseAlloyCap + 10000);

  const guestT2 = new Simulation({ mapId: 'rustbasin', enableAI: false, weatherEnabled: false });
  assert.equal(guestT2.applyNetSnapshot(JSON.parse(JSON.stringify(sim.packNetSnapshot(0)))), true);
  assert.equal(must(guestT2.buildings.find((b) => b.id === silo.id)).yardTier, 2);
  assert.equal(must(guestT2.buildings.find((b) => b.id === bunker.id)).yardTier, 2);
});
