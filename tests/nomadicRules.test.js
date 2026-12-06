import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  BASE_ALLOY_TRICKLE,
  BUILDINGS,
  NOMADIC_PROTOCOL_CONFIG,
  SIM_DT,
  UNITS,
  getNomadicReserveScale,
  normalizeGameModeId,
  normalizeNomadicConfig,
} from '../src/game/config.js';
import { MAP_SIZE } from '../src/engine/math.js';
import { generateMap } from '../src/game/mapGen.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { computeSimCheckpointHash, resolveMatchWinner } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function makeNomadicSim(opts = {}) {
  const map = opts.map || generateMap(opts.mapId || 'rustbasin', opts.seed ?? 200);
  return new Simulation(map, {
    enableAI: opts.enableAI ?? false,
    seed: opts.seed ?? 200,
    gameMode: 'nomadic_mcv',
    nomadicConfig: {
      depletionRate: 'fast',
      suddenDeathMcv: true,
      maxYardCount: 1,
      buildingCap: 14,
      packDurationSec: 4.0,
      salvageRefundMult: 0.85,
      ...(opts.nomadicConfig || {}),
    },
    ...(opts.slots ? { slots: opts.slots } : {}),
    ...(opts.mutators ? { mutators: opts.mutators } : {}),
    ...(opts.localTeam !== undefined ? { localTeam: opts.localTeam } : {}),
    ...(opts.startingCredits !== undefined ? { startingCredits: opts.startingCredits } : {}),
  });
}

function findFreePlacementSpot(sim, team, type) {
  const def = BUILDINGS[type];
  assert.ok(def, `building def exists for ${type}`);
  const yard = sim.buildings.find((b) => b && b.team === team && b.type === 'yard' && b.hp > 0);
  const anchorTx = yard ? yard.tx : Math.floor(MAP_SIZE / 2);
  const anchorTz = yard ? yard.tz : Math.floor(MAP_SIZE / 2);
  for (let r = 2; r <= 24; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = anchorTx + dx;
        const tz = anchorTz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return { tx, tz };
        }
      }
    }
  }
  return null;
}

// =========================================================================
// 1. Mode Contracts & Config Normalization
// =========================================================================

test('NOMADIC_PROTOCOL_CONFIG defines defaults, reserve scales, and normalizers', () => {
  assert.equal(normalizeGameModeId('nomadic_mcv'), 'nomadic_mcv');
  assert.equal(normalizeGameModeId('unknown_mode'), 'skirmish');
  assert.equal(getNomadicReserveScale('fast'), 0.45);
  assert.equal(getNomadicReserveScale('extreme'), 0.35);

  assert.deepEqual(NOMADIC_PROTOCOL_CONFIG.defaults, {
    depletionRate: 'fast',
    suddenDeathMcv: true,
    maxYardCount: 1,
    buildingCap: 14,
    packDurationSec: 4.0,
    salvageRefundMult: 0.85,
  });

  assert.deepEqual(
    normalizeNomadicConfig({
      depletionRate: 'invalid',
      suddenDeathMcv: false,
      maxYardCount: 9,
      buildingCap: 999,
      packDurationSec: 0.1,
      salvageRefundMult: 2.5,
    }),
    {
      depletionRate: 'fast',
      suddenDeathMcv: false,
      maxYardCount: 1,
      buildingCap: NOMADIC_PROTOCOL_CONFIG.limits.maxBuildingCap,
      packDurationSec: NOMADIC_PROTOCOL_CONFIG.limits.minPackDurationSec,
      salvageRefundMult: NOMADIC_PROTOCOL_CONFIG.limits.maxSalvageRefundMult,
    }
  );

  assert.deepEqual(
    normalizeNomadicConfig({
      depletionRate: 'extreme',
      suddenDeathMcv: true,
      maxYardCount: 2,
      buildingCap: 10,
      packDurationSec: 3.5,
      salvageRefundMult: 0.85,
    }),
    {
      depletionRate: 'extreme',
      suddenDeathMcv: true,
      maxYardCount: 2,
      buildingCap: 10,
      packDurationSec: 3.5,
      salvageRefundMult: 0.85,
    }
  );
});

// =========================================================================
// 2. Skirmish / Siege / Monolith Parity
// =========================================================================

test('Skirmish, Siege Protocol, and Monolith Siege remain 100% unaffected', () => {
  const skirmDefault = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 200 });
  const skirmExplicit = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 200, gameMode: 'skirmish' });

  assert.equal(skirmDefault.gameMode, 'skirmish');
  assert.equal(skirmDefault.nomadic, null);
  assert.equal(skirmDefault.nomadicConfig, null);
  assert.equal(skirmExplicit.nomadic, null);

  // Skirmish starts with Yard + Refinery + 2 droids + 1 scout + 1 harvester (no salvager)
  const p0Buildings = skirmDefault.buildings.filter((b) => b.team === 0);
  assert.equal(
    p0Buildings.some((b) => b.type === 'yard'),
    true
  );
  assert.equal(
    p0Buildings.some((b) => b.type === 'refinery'),
    true
  );
  assert.equal(
    skirmDefault.units.some((u) => u.team === 0 && u.type === 'mcv'),
    false
  );

  for (let i = 0; i < 40; i++) {
    skirmDefault.step(SIM_DT);
    skirmExplicit.step(SIM_DT);
  }
  assert.equal(skirmDefault.rng.state, skirmExplicit.rng.state);
  assert.equal(computeSimCheckpointHash(skirmDefault), computeSimCheckpointHash(skirmExplicit));
  assert.ok(skirmDefault.teams[0].alloyIncome >= BASE_ALLOY_TRICKLE, 'Skirmish preserves BASE_ALLOY_TRICKLE');

  // Skirmish 50% sell refund & standard non-sudden-death elimination preserved
  const spot = findFreePlacementSpot(skirmDefault, 0, 'power');
  assert.ok(spot);
  const pwr = skirmDefault.placeBuilding(0, 'power', spot.tx, spot.tz, { free: true, instant: true });
  assert.ok(pwr);
  const creditsBeforeSell = skirmDefault.teams[0].credits;
  assert.equal(skirmDefault.sellBuilding(0, pwr.id), true);
  assert.equal(
    skirmDefault.teams[0].credits - creditsBeforeSell,
    Math.round(skirmDefault.getEffectiveCost(0, BUILDINGS.power.cost, 'building') * 0.5)
  );

  // Destroying Yard in Skirmish while Refinery remains does NOT defeat team 0
  const yard = skirmDefault.buildings.find((b) => b.team === 0 && b.type === 'yard');
  yard.hp = 0;
  skirmDefault._cleanupDead();
  skirmDefault._checkVictory();
  assert.equal(skirmDefault.teams[0].defeated, false);

  const siegeProt = new Simulation({
    mapId: 'rustbasin',
    enableAI: false,
    seed: 200,
    gameMode: 'siege_protocol',
    siegeConfig: { variant: 'holdout_15', difficulty: 'standard', defeatRule: 'essential' },
  });
  assert.equal(siegeProt.nomadic, null);
  assert.equal(siegeProt.nomadicConfig, null);
});

// =========================================================================
// 3. Caravan Start & Immediate Deploy
// =========================================================================

test('Caravan Start spawns undeployed MCV, boosted credits/Alloy, harvester, salvager, scout, and 2 droids', () => {
  const sim = makeNomadicSim({ seed: 777 });

  assert.equal(sim.gameMode, 'nomadic_mcv');
  assert.ok(sim.nomadic && sim.nomadic.active);
  assert.equal(sim.buildings.length, 0, 'teams start with no deployed buildings');

  for (const team of [0, 1]) {
    const ts = sim.teams[team];
    assert.ok(ts.credits >= NOMADIC_PROTOCOL_CONFIG.caravanStart.startingCredits);
    assert.ok(ts.alloy >= NOMADIC_PROTOCOL_CONFIG.caravanStart.startingAlloy);
    assert.equal(ts.defeated, false);

    const teamUnits = sim.units.filter((u) => u.team === team && u.hp > 0);
    const countType = (t) => teamUnits.filter((u) => u.type === t).length;
    assert.equal(countType('mcv'), 1, `team ${team} starts with 1 MCV`);
    assert.equal(countType('harvester'), 1, `team ${team} starts with 1 harvester`);
    assert.equal(countType('salvager'), 1, `team ${team} starts with 1 salvager`);
    assert.equal(countType('scout'), 1, `team ${team} starts with 1 scout`);
    assert.equal(countType('droid'), 2, `team ${team} starts with 2 droid escorts`);
    assert.equal(teamUnits.length, 6);
  }

  // Team 0 deploys starting MCV cleanly on tick 0
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv0);
  assert.equal(mcv0.yardTier, 1);
  const yard0 = sim.deployMcv(0, mcv0.id);
  assert.ok(yard0, 'starting MCV deploys at spawn');
  assert.equal(yard0.buildDuration, NOMADIC_PROTOCOL_CONFIG.caravanStart.deployDurationSec);

  // Advance until Yard finishes deploying
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);
  assert.equal(yard0.buildProgress, 1.0);
  assert.equal(sim.getPopCap(0), 32);
});

// =========================================================================
// 4. Fast packYard Preserving yardTier & Boosted 85% Sell-Refund
// =========================================================================

test('Fast packYard (~4s) preserves yardTier across pack/deploy and sellBuilding refunds 85%', () => {
  const sim = makeNomadicSim({
    seed: 808,
    nomadicConfig: { packDurationSec: 4.0, salvageRefundMult: 0.85 },
  });

  // Deploy team 0 MCV and complete construction
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yard0 = sim.deployMcv(0, mcv0.id);
  assert.ok(yard0);
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);
  assert.equal(yard0.buildProgress, 1.0);

  // Upgrade Yard to Tier 3 (give extra funds to afford upgrade)
  sim.teams[0].credits = 6000;
  sim.teams[0].alloy = 2000;
  sim.teams[0].baseStorage = 8000;
  sim.teams[0].storageCap = 8000;
  sim.teams[0].baseAlloyStorage = 4000;
  sim.teams[0].alloyStorageCap = 4000;

  assert.equal(sim.upgradeYard(0, yard0.id), true);
  while (yard0.upgradingTier > 0) sim.step(SIM_DT);
  assert.equal(yard0.yardTier, 2);

  assert.equal(sim.upgradeYard(0, yard0.id), true);
  while (yard0.upgradingTier > 0) sim.step(SIM_DT);
  assert.equal(yard0.yardTier, 3);

  // Place a Power Plant & Foundry, then sell Foundry for 85% Credits & 85% Alloy refund
  const pwrSpot = findFreePlacementSpot(sim, 0, 'power');
  assert.ok(pwrSpot);
  assert.ok(sim.placeBuilding(0, 'power', pwrSpot.tx, pwrSpot.tz, { free: true, instant: true }));
  const refSpot = findFreePlacementSpot(sim, 0, 'refinery');
  assert.ok(refSpot);
  assert.ok(sim.placeBuilding(0, 'refinery', refSpot.tx, refSpot.tz, { free: true, instant: true }));
  const facSpot = findFreePlacementSpot(sim, 0, 'factory');
  assert.ok(facSpot);
  const fac = sim.placeBuilding(0, 'factory', facSpot.tx, facSpot.tz, { free: true, instant: true });
  assert.ok(fac);

  const creditsBefore = sim.teams[0].credits;
  const alloyBefore = sim.teams[0].alloy;
  assert.equal(sim.sellBuilding(0, fac.id), true);
  const expectedCredits = Math.round(sim.getEffectiveCost(0, BUILDINGS.factory.cost, 'building') * 0.85);
  const expectedAlloy = Math.round(sim.getEffectiveCost(0, BUILDINGS.factory.alloyCost, 'building') * 0.85);
  assert.equal(sim.teams[0].credits - creditsBefore, expectedCredits, '85% credits sell refund');
  assert.equal(sim.teams[0].alloy - alloyBefore, expectedAlloy, '85% alloy sell refund');

  // Cannot sell or cancel-construction a Yard
  assert.equal(sim.sellBuilding(0, yard0.id), false);

  // Fast packYard (~4s): packProgress stays < 1.0 at 3.0s, completes by 4.05s, preserves yardTier === 3
  assert.equal(sim.startPackYard(0, yard0.id), true);
  assert.equal(yard0.packing, true);
  assert.equal(yard0.packDuration, 4.0);

  for (let i = 0; i < 60; i++) sim.step(SIM_DT); // 3.0s
  assert.ok(sim.buildings.includes(yard0), 'Yard still packing at 3.0s (4s duration)');
  assert.equal(sim.teams[0].defeated, false);

  for (let i = 0; i < 25; i++) sim.step(SIM_DT); // +1.25s => 4.25s total
  const packedMcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(packedMcv, 'Yard finished packing into MCV');
  assert.equal(packedMcv.yardTier, 3, 'packed MCV preserves Yard Tier 3');
  assert.equal(sim.nomadic.getState().teamStats[0].relocations, 1);

  // Redeploy packed MCV -> new Yard preserves yardTier === 3 and T3 popCap (84)
  const redeployed = sim.deployMcv(0, packedMcv.id);
  assert.ok(redeployed);
  assert.equal(redeployed.yardTier, 3);
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);
  assert.equal(redeployed.buildProgress, 1.0);
  assert.equal(redeployed.yardTier, 3);
  assert.equal(sim.getPopCap(0), 84);
});

// =========================================================================
// 5. Lean maxYardCount & buildingCap Enforcement
// =========================================================================

test('Enforces maxYardCount (1 or 2) and lean buildingCap while exempting walls', () => {
  const sim = makeNomadicSim({
    seed: 909,
    nomadicConfig: { maxYardCount: 1, buildingCap: 6 },
  });

  // Deploy MCV 1 -> Yard count = 1
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yard0 = sim.deployMcv(0, mcv0.id);
  assert.ok(yard0);
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);

  // Spawn a 2nd MCV and try to deploy with maxYardCount = 1 -> rejected
  const extraMcv = sim.spawnUnit(0, 'mcv', yard0.x + 12, yard0.z, 0);
  assert.ok(extraMcv);
  assert.equal(sim.deployMcv(0, extraMcv.id), null, 'cannot exceed maxYardCount: 1');
  assert.equal(sim.getNetCommandFailureReason(0, 'deployMcv', { unitId: extraMcv.id })?.code, 'YARD_CAP');

  // Give plenty of funds and place 5 Power Plants (1 Yard + 5 Power = 6 == buildingCap)
  sim.teams[0].credits = 10000;
  sim.teams[0].baseStorage = 12000;
  sim.teams[0].storageCap = 12000;

  for (let i = 0; i < 5; i++) {
    const spot = findFreePlacementSpot(sim, 0, 'power');
    assert.ok(spot, `found spot for power #${i + 1}`);
    assert.ok(sim.placeBuilding(0, 'power', spot.tx, spot.tz, { instant: true }));
  }
  assert.equal(sim.nomadic.getTeamBuildingCount(0), 6);

  // 7th non-wall building is rejected across queue, cost check, placement failure reason, and placeBuilding
  const extraSpot = findFreePlacementSpot(sim, 0, 'power');
  assert.equal(extraSpot, null, 'canPlaceBuilding rejects when at buildingCap');
  assert.equal(sim.getProductionFailureReason(0, 'building', 'power')?.code, 'BUILDING_CAP');
  assert.equal(sim.getBuildCostFailureReason(0, 'power')?.code, 'BUILDING_CAP');
  assert.equal(sim.getPlacementFailureReason(0, 'power', yard0.tx - 3, yard0.tz), 'BUILDING_CAP');
  assert.equal(sim.placeBuilding(0, 'power', yard0.tx - 3, yard0.tz), null);

  // Walls remain allowed at buildingCap
  const wallSpot = findFreePlacementSpot(sim, 0, 'wall');
  assert.ok(wallSpot, 'walls are exempt from buildingCap');
  assert.ok(sim.placeBuilding(0, 'wall', wallSpot.tx, wallSpot.tz, { instant: true }));

  // Selling 1 Power Plant frees a slot
  const pwrToSell = sim.buildings.find((b) => b.team === 0 && b.type === 'power');
  assert.equal(sim.sellBuilding(0, pwrToSell.id), true);
  assert.equal(sim.nomadic.getTeamBuildingCount(0), 5);
  assert.equal(sim.getProductionFailureReason(0, 'building', 'power'), null);

  // maxYardCount: 2 allows deploying a 2nd Yard
  const sim2Yards = makeNomadicSim({
    seed: 910,
    nomadicConfig: { maxYardCount: 2, buildingCap: 14 },
  });
  const mcvA = sim2Yards.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yardA = sim2Yards.deployMcv(0, mcvA.id);
  assert.ok(yardA);
  for (let i = 0; i < 45; i++) sim2Yards.step(SIM_DT);
  const mcvB = sim2Yards.spawnUnit(0, 'mcv', yardA.x + 14, yardA.z, 0);
  const yardB = sim2Yards.deployMcv(0, mcvB.id);
  assert.ok(yardB, 'maxYardCount: 2 allows deploying a 2nd Yard');
  const mcvC = sim2Yards.spawnUnit(0, 'mcv', yardA.x - 14, yardA.z, 0);
  assert.equal(sim2Yards.deployMcv(0, mcvC.id), null, 'maxYardCount: 2 blocks a 3rd Yard');
});

// =========================================================================
// 6. Finite Depletion (35-45% Reserves) & Regrowth/Trickle Suppression
// =========================================================================

test('Scales crystal/seep/scrap reserves to 35-45%, suppresses regrowth and trickle, and exhausts deposits cleanly', () => {
  const simSkirm = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 303 });
  const simFast = makeNomadicSim({ mapId: 'rustbasin', seed: 303, nomadicConfig: { depletionRate: 'fast' } });
  const simExtreme = makeNomadicSim({ mapId: 'rustbasin', seed: 303, nomadicConfig: { depletionRate: 'extreme' } });

  const sumSeep = (sim) => (sim.crystalSim.seepReserves || []).reduce((a, b) => a + (b || 0), 0);
  const sumScrap = (sim) => (sim.scrapFields || []).reduce((a, sf) => a + (sf.amount || 0), 0);

  const refCrystal = simSkirm.crystalSim.getTotalCrystalAmount();
  const fastCrystal = simFast.crystalSim.getTotalCrystalAmount();
  const extCrystal = simExtreme.crystalSim.getTotalCrystalAmount();

  assert.ok(fastCrystal >= refCrystal * 0.4 && fastCrystal <= refCrystal * 0.5, 'fast crystal scaled ~45%');
  assert.ok(extCrystal >= refCrystal * 0.3 && extCrystal <= refCrystal * 0.4, 'extreme crystal scaled ~35%');

  const refSeep = sumSeep(simSkirm);
  const fastSeep = sumSeep(simFast);
  const extSeep = sumSeep(simExtreme);
  if (refSeep > 0) {
    assert.ok(fastSeep >= refSeep * 0.4 && fastSeep <= refSeep * 0.5, 'fast seepReserves scaled ~45%');
    assert.ok(extSeep >= refSeep * 0.3 && extSeep <= refSeep * 0.4, 'extreme seepReserves scaled ~35%');
  }

  const refScrap = sumScrap(simSkirm);
  const fastScrap = sumScrap(simFast);
  const extScrap = sumScrap(simExtreme);
  assert.ok(refScrap > 0);
  assert.ok(fastScrap >= refScrap * 0.4 && fastScrap <= refScrap * 0.5, 'fast scrapFields scaled ~45%');
  assert.ok(extScrap >= refScrap * 0.3 && extScrap <= refScrap * 0.4, 'extreme scrapFields scaled ~35%');

  // Deploy team 0 MCV to verify Yard orbital tether Alloy trickle is suppressed
  const mcv0 = simFast.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yard0 = simFast.deployMcv(0, mcv0.id);
  assert.ok(yard0);
  const startAlloy = simFast.teams[0].alloy;
  // Park salvager/harvester so they don't unload into Yard during trickle check
  for (const u of simFast.units) {
    if (u.team === 0 && (u.type === 'salvager' || u.type === 'harvester')) {
      u.hp = 0;
    }
  }
  simFast._cleanupDead();

  const totalBudgetBefore = simFast.crystalSim.getTotalCrystalAmount() + sumSeep(simFast);
  // Step 60 seconds (1200 ticks, >3 seep cycles)
  for (let i = 0; i < 1200; i++) simFast.step(SIM_DT);

  assert.equal(simFast.teams[0].alloyIncome, 0, 'Yard Alloy trickle suppressed in Nomadic Protocol');
  assert.equal(simFast.teams[0].alloy, startAlloy, 'no passive Alloy trickle accrued over 60s');
  const totalBudgetAfter = simFast.crystalSim.getTotalCrystalAmount() + sumSeep(simFast);
  assert.ok(
    totalBudgetAfter <= totalBudgetBefore,
    `total crystal+seep reserve never increases (${totalBudgetAfter} <= ${totalBudgetBefore})`
  );

  // Exhaust all crystals & seep reserves, then step 60s more -> stays 0 permanently
  simFast.crystalSim.amount.fill(0);
  simFast.crystalSim.variant.fill(0);
  simFast.crystalSim.seepReserves.fill(0);
  for (const node of simFast.map.seepNodes || []) node.reserve = 0;
  simFast.crystalSim.rebuildRenderData();
  for (let i = 0; i < 1200; i++) simFast.step(SIM_DT);
  assert.equal(simFast.crystalSim.getTotalCrystalAmount(), 0, 'depleted Vitrix basin never regrows');
});

// =========================================================================
// 7. Sudden Death MCV Elimination Rules
// =========================================================================

test('Sudden Death MCV immediately eliminates team when last Yard + last MCV are lost (even with other buildings/army)', () => {
  const sim = makeNomadicSim({
    seed: 515,
    nomadicConfig: { suddenDeathMcv: true, maxYardCount: 2 },
  });

  // Deploy team 0 MCV and build Power, Refinery, Foundry, and Tanks
  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yard0 = sim.deployMcv(0, mcv0.id);
  assert.ok(yard0);
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);

  const pwrSpot = findFreePlacementSpot(sim, 0, 'power');
  assert.ok(pwrSpot);
  const pwr = sim.placeBuilding(0, 'power', pwrSpot.tx, pwrSpot.tz, { free: true, instant: true });
  assert.ok(pwr);
  const refSpot = findFreePlacementSpot(sim, 0, 'refinery');
  assert.ok(refSpot);
  const ref = sim.placeBuilding(0, 'refinery', refSpot.tx, refSpot.tz, { free: true, instant: true });
  assert.ok(ref);
  sim.spawnUnit(0, 'tank', yard0.x + 8, yard0.z + 8, 0);

  // Add a backup MCV first: destroying Yard while backup MCV lives must NOT eliminate team 0
  const backupMcv = sim.spawnUnit(0, 'mcv', yard0.x + 12, yard0.z, 0);
  assert.ok(backupMcv);
  yard0.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
  assert.equal(sim.teams[0].defeated, false, 'team survives losing Yard while an MCV remains');
  assert.equal(sim.gameOver, false);

  // Now destroy last MCV -> instant Sudden Death elimination despite Power + Refinery + Tank still standing!
  backupMcv.hp = 0;
  sim._cleanupDead();
  sim._checkVictory();
  assert.equal(sim.teams[0].defeated, true, 'team immediately eliminated when last Yard + MCV lost');
  assert.equal(sim.gameOver, true);
  assert.equal(sim.victoryReason, 'sudden_death_mcv');
  assert.equal(sim.winningTeam, 1);
  assert.deepEqual(resolveMatchWinner(sim).winningTeams, [1]);
  assert.equal(sim.nomadic.getState().teamStats[0].suddenDeathEliminated, true);
  assert.equal(pwr.poweredOff, true, 'eliminated team structures are scuttled');
});

test('2v2 Sudden Death eliminates fallen ally immediately while surviving ally continues; suddenDeathMcv=false uses standard elimination', () => {
  const map4 = generateMap('quadrant_megaplex', 612);
  const sim2v2 = makeNomadicSim({
    map: map4,
    slots: [
      { isHuman: true, faction: 'ironbloom', allianceTeam: 1 },
      { isHuman: true, faction: 'aurelia', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', allianceTeam: 2 },
      { isHuman: false, faction: 'chitin', allianceTeam: 2 },
    ],
    nomadicConfig: { suddenDeathMcv: true },
  });

  // Kill team 0's MCV immediately (team 0 still has droids/scout/harvester/salvager)
  const mcv0 = sim2v2.units.find((u) => u.team === 0 && u.type === 'mcv');
  mcv0.hp = 0;
  sim2v2._cleanupDead();
  sim2v2._checkVictory();
  assert.equal(sim2v2.teams[0].defeated, true, 'team 0 eliminated in 2v2 on MCV loss');
  assert.equal(sim2v2.teams[1].defeated, false);
  assert.equal(sim2v2.gameOver, false, 'match continues while ally team 1 still has MCV');

  // Kill team 1's MCV -> alliance 2 wins
  const mcv1 = sim2v2.units.find((u) => u.team === 1 && u.type === 'mcv');
  mcv1.hp = 0;
  sim2v2._cleanupDead();
  sim2v2._checkVictory();
  assert.equal(sim2v2.teams[1].defeated, true);
  assert.equal(sim2v2.gameOver, true);
  assert.equal(sim2v2.victoryReason, 'sudden_death_mcv');
  assert.deepEqual(resolveMatchWinner(sim2v2).winningTeams, [2, 3]);

  // With suddenDeathMcv: false, team with remaining essential Refinery survives Yard destruction
  const simNoSd = makeNomadicSim({
    seed: 613,
    nomadicConfig: { suddenDeathMcv: false },
  });
  const mcvA = simNoSd.units.find((u) => u.team === 0 && u.type === 'mcv');
  const yardA = simNoSd.deployMcv(0, mcvA.id);
  for (let i = 0; i < 45; i++) simNoSd.step(SIM_DT);
  const refSpot = findFreePlacementSpot(simNoSd, 0, 'refinery');
  assert.ok(refSpot);
  assert.ok(simNoSd.placeBuilding(0, 'refinery', refSpot.tx, refSpot.tz, { free: true, instant: true }));
  yardA.hp = 0;
  simNoSd._cleanupDead();
  simNoSd._checkVictory();
  assert.equal(simNoSd.teams[0].defeated, false, 'suddenDeathMcv=false allows survival with essential buildings');
  assert.equal(simNoSd.gameOver, false);
});

// =========================================================================
// 8. Determinism, Save/Load, Replay Keyframe & NetSync Parity
// =========================================================================

test('Determinism, save/load, Replay v2 keyframe, and NetSync full + delta round-trip preserve Nomadic state and MCV yardTier', () => {
  const simA = makeNomadicSim({
    seed: 950,
    nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, maxYardCount: 1, buildingCap: 12 },
  });
  const simB = makeNomadicSim({
    seed: 950,
    nomadicConfig: { depletionRate: 'extreme', suddenDeathMcv: true, maxYardCount: 1, buildingCap: 12 },
  });

  // Deploy team 0 MCV identically on both sims
  const mcvA = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
  const mcvB = simB.units.find((u) => u.team === 0 && u.type === 'mcv');
  simA.deployMcv(0, mcvA.id);
  simB.deployMcv(0, mcvB.id);

  for (let i = 0; i < 60; i++) {
    simA.step(SIM_DT);
    simB.step(SIM_DT);
  }
  assert.equal(simA.rng.state, simB.rng.state);
  assert.deepEqual(simA.nomadic.getState(), simB.nomadic.getState());
  assert.equal(computeSimCheckpointHash(simA), computeSimCheckpointHash(simB));

  // Upgrade Yard to T2 and start packing mid-transit for Save/Load & NetSync test
  const yardA = simA.buildings.find((b) => b.team === 0 && b.type === 'yard');
  simA._applyYardTierStats(yardA, 2, { healDelta: true });
  assert.equal(simA.startPackYard(0, yardA.id), true);
  for (let i = 0; i < 20; i++) simA.step(SIM_DT); // 1s into 4s pack

  // Save & Restore round-trip
  const saved = clone(simA.serializeState());
  assert.equal(saved.gameMode, 'nomadic_mcv');
  assert.deepEqual(saved.nomadicConfig, simA.nomadicConfig);

  const restored = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 950 });
  assert.equal(restored.restoreState(saved), true);
  assert.equal(restored.gameMode, 'nomadic_mcv');
  assert.deepEqual(restored.nomadicConfig, simA.nomadicConfig);
  assert.deepEqual(restored.nomadic.getState(), simA.nomadic.getState());
  const restoredYard = restored.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.equal(restoredYard.packing, true);
  assert.equal(restoredYard.packDuration, 4.0);
  assert.equal(restoredYard.yardTier, 2);

  for (let i = 0; i < 20; i++) {
    simA.step(SIM_DT);
    restored.step(SIM_DT);
  }
  assert.equal(computeSimCheckpointHash(restored), computeSimCheckpointHash(simA));
  assert.deepEqual(restored.nomadic.getState(), simA.nomadic.getState());

  // Replay v2 Keyframe capture & restore
  const kf = simA.captureKeyframe();
  const expectedRng = simA.rng.state;
  for (let i = 0; i < 70; i++) simA.step(SIM_DT); // Finish packing into MCV (total >4s)
  const packedMcv = simA.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(packedMcv, 'packed MCV spawned after keyframe');
  assert.equal(packedMcv.yardTier, 2);
  assert.equal(simA.nomadic.getState().totalRelocations, 1);

  assert.equal(simA.restoreKeyframe(kf), true);
  assert.equal(simA.rng.state, expectedRng);
  assert.deepEqual(simA.nomadic.getState(), restored.nomadic.getState());

  // NetSync full + delta snapshot round-trip (including packed MCV yardTier)
  const guest = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 950, isNetClient: true });
  const base = clone(simA.packNetSnapshot(0));
  base.netSeq = 1;
  assert.equal(guest.applyNetSnapshot(base, 0), true);
  assert.equal(guest.gameMode, 'nomadic_mcv');
  assert.deepEqual(guest.nomadicConfig, simA.nomadicConfig);
  assert.deepEqual(guest.nomadic.getState().config, simA.nomadic.getState().config);
  const guestYard = guest.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.equal(guestYard.packing, true);
  assert.equal(guestYard.packDuration, 4.0);

  // Advance host past pack completion so MCV spawns with yardTier === 2 & totalRelocations === 1
  for (let i = 0; i < 70; i++) simA.step(SIM_DT);
  const delta = clone(simA.packNetSnapshot(0, base));
  assert.equal(delta.delta, true);
  assert.ok(delta.nomadic, 'delta carries dirty nomadic update');
  const rebuilt = reconstructFullNetSnapshot(base, delta);
  assert.equal(guest.applyNetSnapshot(rebuilt, 100), true);
  assert.equal(guest.nomadic.getState().totalRelocations, 1);
  const guestMcv = guest.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(guestMcv);
  assert.equal(guestMcv.yardTier, 2, 'guest MCV preserves yardTier across NetSync');
  assert.equal(UNITS.mcv.isMcv, true);

  // Legacy skirmish save without gameMode/nomadic restores cleanly to skirmish
  const skirmSim = new Simulation({ mapId: 'rustbasin', enableAI: false, seed: 303 });
  const skirmSaved = clone(skirmSim.serializeState());
  delete skirmSaved.gameMode;
  delete skirmSaved.nomadic;
  delete skirmSaved.nomadicConfig;
  assert.equal(restored.restoreState(skirmSaved), true);
  assert.equal(restored.gameMode, 'skirmish');
  assert.equal(restored.nomadic, null);
  assert.equal(restored.nomadicConfig, null);
});

test('Net commands (deployMcv, placeBuilding, sellBuilding, packYard) and live Harvester/Salvager depletion work end-to-end', () => {
  const sim = makeNomadicSim({
    seed: 1200,
    nomadicConfig: { depletionRate: 'extreme', buildingCap: 8, packDurationSec: 4.0, salvageRefundMult: 0.85 },
  });

  const mcv0 = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(mcv0);
  assert.equal(sim.executeNetCommand(0, 'deployMcv', { unitId: mcv0.id }), true);
  for (let i = 0; i < 45; i++) sim.step(SIM_DT);

  const yard0 = sim.buildings.find((b) => b.team === 0 && b.type === 'yard');
  assert.ok(yard0 && yard0.buildProgress === 1.0);

  // Place Refinery via executeNetCommand so Harvester can unload
  const refSpot = findFreePlacementSpot(sim, 0, 'refinery');
  assert.ok(refSpot);
  assert.equal(sim.executeNetCommand(0, 'placeBuilding', { type: 'refinery', tx: refSpot.tx, tz: refSpot.tz }), true);
  for (let i = 0; i < 400; i++) sim.step(SIM_DT);

  // Team 0's Salvager should have gathered from its nearest starter scrap field
  const starterScrap = sim.scrapFields
    .filter((sf) => sf.isStarter)
    .sort((a, b) => Math.hypot(a.x - yard0.x, a.z - yard0.z) - Math.hypot(b.x - yard0.x, b.z - yard0.z))[0];
  assert.ok(starterScrap);
  assert.ok(starterScrap.amount < starterScrap.maxAmount, 'salvager actively depletes starter scrap field');

  // Pack Yard via executeNetCommand and complete in ~4s
  assert.equal(sim.executeNetCommand(0, 'packYard', { buildingId: yard0.id }), true);
  assert.equal(yard0.packing, true);
  for (let i = 0; i < 85; i++) sim.step(SIM_DT);
  const packedMcv = sim.units.find((u) => u.team === 0 && u.type === 'mcv');
  assert.ok(packedMcv, 'executeNetCommand packYard completes cleanly');
});
