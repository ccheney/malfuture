import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { MAP_SIZE, TILE_SIZE } from '../src/engine/math.js';
import {
  AI_DIFFICULTIES,
  BASE_ALLOY_TRICKLE,
  BASE_RAW_SCRAP_BUFFER,
  BUILDINGS,
  FACILITY_DR_FLOOR,
  FACILITY_DR_WEIGHTS,
  FACILITY_LOGISTICS_DR_BONUS,
  FACILITY_TIERS,
  SIM_DT,
  SMELTER_ALLOY_PER_SEC,
  SMELTER_VTX_RESERVE_FRAC,
  UNITS,
  getFacilityPowerDelta,
} from '../src/game/config.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { computeTeamFacilityCaps, getFacilitySlotInfo } from '../src/game/sim/economy.js';
import { Simulation, type SimBuildingState } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';

function makeSim(playerFaction = 'chitin', aiFaction = 'ironbloom'): Simulation {
  return new Simulation({
    mapId: 'rustbasin',
    playerFaction,
    aiFaction,
    enableAI: false,
    weatherEnabled: false,
    seed: 90125,
  });
}

function approx(actual: number, expected: number, tol = 0.05, msg?: string): void {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg ? `${msg}: ` : ''}expected ${expected} ± ${tol}, got ${actual}`);
}

/** Places a building cleanly spaced >= `minGap` tiles from other own buildings to avoid accidental adjacency bonuses. */
function placeSpacedBuilding(
  sim: Simulation,
  team: number,
  type: Parameters<Simulation['placeBuilding']>[1],
  minGap = 4
): SimBuildingState {
  const def = BUILDINGS[type];
  const sp = sim.map.spawns[team] || sim.map.spawns[0];
  for (let r = 6; r < 64; r += 2) {
    for (let dz = -r; dz <= r; dz += 2) {
      for (let dx = -r; dx <= r; dx += 2) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = sp.tx + dx;
        const tz = sp.tz + dz;
        if (tx < 4 || tz < 4 || tx + def.w >= MAP_SIZE - 4 || tz + def.h >= MAP_SIZE - 4) continue;
        const tooClose = sim.buildings.some((b) => {
          if (!b || b.team !== team || b.hp <= 0) return false;
          const gx = Math.max(0, Math.max(tx - (b.tx + b.w), b.tx - (tx + def.w)));
          const gz = Math.max(0, Math.max(tz - (b.tz + b.h), b.tz - (tz + def.h)));
          return Math.hypot(gx, gz) < minGap;
        });
        if (tooClose) continue;
        if (sim.canPlaceBuilding(team, type, tx, tz, { free: true, ignoreInfluence: true })) {
          const b = sim.placeBuilding(team, type, tx, tz, { free: true, instant: true, ignoreInfluence: true });
          if (b) return b;
        }
      }
    }
  }
  throw new Error(`Could not place spaced ${type} for team ${team}`);
}

/** Adds isolated Power Plants so team stays comfortably above 0 power margin without adjacency bonuses. */
function ensurePowerHeadroom(sim: Simulation, team: number, plants = 3): void {
  for (let i = 0; i < plants; i++) {
    placeSpacedBuilding(sim, team, 'power', 5);
  }
  sim.recalculateEconomy();
}

function setupPoweredSmelterSim(faction = 'chitin'): { sim: Simulation; smelter: SimBuildingState } {
  const sim = makeSim(faction);
  ensurePowerHeadroom(sim, 0, 2);
  const smelter = placeSpacedBuilding(sim, 0, 'extractor', 5);
  sim.recalculateEconomy();
  return { sim, smelter };
}

function getTeamWorkers(sim: Simulation, team = 0) {
  const harv = must(sim.units.find((u) => u.team === team && u.type === 'harvester'));
  const salvager = must(sim.units.find((u) => u.team === team && u.isSalvager));
  return { harv, salvager };
}

function stepEconomySeconds(sim: Simulation, seconds: number): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim._updateSalvageAndAlloy(SIM_DT);
  }
}

function stepSimSeconds(sim: Simulation, seconds: number): void {
  const ticks = Math.round(seconds / SIM_DT);
  for (let i = 0; i < ticks; i++) {
    sim.step(SIM_DT);
  }
}

// ---------------------------------------------------------------------------
// 1. Two-stage Vitrix & Scrap pipelines (no instant lump-sum drop-off)
// ---------------------------------------------------------------------------

test('two-stage Vitrix pipeline: Harvester delivers Raw Vitrix and Refinery streams Credits at 20 VTX/s', () => {
  const sim = makeSim('chitin');
  ensurePowerHeadroom(sim, 0, 2);
  const ts = sim.teams[0];
  ts.credits = 0;
  ts.rawVtx = 0;
  ts.storageCap = 10000;

  const ref = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const harv = must(sim.units.find((u) => u.team === 0 && u.type === 'harvester'));

  harv.targetRefineryId = ref.id;
  harv.cargo = 26;
  harv.cargoValue = 180;
  harv.state = 'UNLOADING';
  harv.unloadTimer = harv.unloadTime;
  sim._updateHarvester(harv, SIM_DT);

  assert.equal(ts.rawVtx, 180, 'Harvester deposits full payload into rawVtx buffer');
  assert.equal(ts.credits, 0, 'Credits do not spike as an instant lump sum on unload');
  approx(ts.vtxProcessCap, 20, 0.01, 'Single T1 Refinery caps at 20 VTX/s');

  // After 1 second, exactly 20 Raw Vitrix convert into 20 Credits.
  stepEconomySeconds(sim, 1);
  approx(ts.credits, 20, 0.25, 'Credits stream at 20 VTX/s');
  approx(ts.rawVtx, 160, 0.25, 'Raw Vitrix drains by 20 after 1s');
  approx(ts.vtxProcessRate, 20, 0.25, 'Live vtxProcessRate reports 20 VTX/s');
  assert.equal(ref.processingActive, true, 'Refinery marks processingActive while refining');

  // After another 9 seconds (10s total > 180 / 20 = 9s), full batch is refined cleanly.
  stepEconomySeconds(sim, 9);
  approx(ts.rawVtx, 0, 0.01, 'Raw Vitrix finishes draining');
  approx(ts.credits, 180, 0.25, 'All 180 Credits delivered smoothly');
  assert.equal(ref.processingActive, false, 'Refinery clears processingActive when idle');
});

test('two-stage Scrap pipeline: Salvager delivers Raw Scrap and Scrap Smelter streams Alloy at 5.0 Alloy/s', () => {
  const { sim, smelter } = setupPoweredSmelterSim('chitin');
  const ts = sim.teams[0];
  ts.alloy = 0;
  ts.rawScrap = 0;
  ts.alloyStorageCap = 5000;

  const { salvager } = getTeamWorkers(sim, 0);
  salvager.targetSmelterId = smelter.id;
  salvager.cargo = 32;
  salvager.state = 'UNLOAD_SCRAP';
  salvager.unloadTimer = salvager.unloadTime;
  sim._updateSalvager(salvager, SIM_DT);

  assert.equal(ts.rawScrap, 32, 'Salvager deposits full cargo into rawScrap buffer');
  assert.equal(ts.alloy, 0, 'Alloy does not spike immediately on unload');
  approx(ts.scrapProcessCap, 5.0, 0.01, 'Single T1 Scrap Smelter caps at 5.0 Alloy/s');

  // After 2 seconds: 10.0 Raw Scrap smelts into 10.0 Alloy (+ 2s * BASE_ALLOY_TRICKLE = 1.0).
  stepEconomySeconds(sim, 2);
  approx(ts.rawScrap, 22, 0.2, 'Raw Scrap drains at 5.0/s');
  approx(ts.scrapProcessRate, 5.0, 0.1, 'Live scrapProcessRate reports 5.0 Alloy/s');
  approx(ts.alloy, 10 + BASE_ALLOY_TRICKLE * 2, 0.2, 'Alloy streams at 5.0/s plus Yard tether');
  assert.equal(smelter.processingActive, true, 'Scrap Smelter marks processingActive while smelting');

  // After 6 more seconds, all 32 Scrap finishes smelting.
  stepEconomySeconds(sim, 6);
  approx(ts.rawScrap, 0, 0.01, 'Raw Scrap finishes draining');
  approx(ts.alloy, 32 + BASE_ALLOY_TRICKLE * 8, 0.25, 'All 32 Alloy delivered smoothly');
  assert.equal(smelter.processingActive, false, 'Scrap Smelter clears processingActive once empty');
});

// ---------------------------------------------------------------------------
// 2. Diminishing returns highest-tier-first ranking & Upgrading beats spamming
// ---------------------------------------------------------------------------

test('diminishing returns applies exact weights (1.00..0.15) highest-tier-first so T1 forward never penalizes T3', () => {
  const sim = makeSim('chitin');
  ensurePowerHeadroom(sim, 0, 8);

  // Add 5 more isolated T1 Refineries (total 6) and 6 isolated T1 Scrap Smelters.
  const refs: SimBuildingState[] = [must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'))];
  for (let i = 0; i < 5; i++) refs.push(placeSpacedBuilding(sim, 0, 'refinery', 4));

  const smelters: SimBuildingState[] = [];
  for (let i = 0; i < 6; i++) smelters.push(placeSpacedBuilding(sim, 0, 'extractor', 4));

  sim.recalculateEconomy();

  const expectedWeights = [...FACILITY_DR_WEIGHTS, FACILITY_DR_FLOOR];
  assert.deepEqual(expectedWeights, [1.0, 0.85, 0.65, 0.45, 0.25, 0.15]);

  const vtxCaps = computeTeamFacilityCaps(sim, 0, 'refinery');
  const scrapCaps = computeTeamFacilityCaps(sim, 0, 'extractor');
  assert.equal(vtxCaps.slots.length, 6);
  assert.equal(scrapCaps.slots.length, 6);
  for (let i = 0; i < 6; i++) {
    approx(vtxCaps.slots[i].slotWeight, expectedWeights[i], 1e-6, `refinery slot ${i} weight`);
    approx(scrapCaps.slots[i].slotWeight, expectedWeights[i], 1e-6, `extractor slot ${i} weight`);
  }
  const sumW = expectedWeights.reduce((a, b) => a + b, 0);
  approx(vtxCaps.processCap, 20 * sumW, 0.05, '6x T1 Refinery total VTX/s');
  approx(scrapCaps.processCap, 5.0 * sumW, 0.05, '6x T1 Smelter total Alloy/s');

  // Highest-tier-first invariance: promote the LAST refinery to T3 and add another fresh T1 forward refinery.
  const t3Ref = refs[5];
  t3Ref.yardTier = 3;
  const forwardT1 = placeSpacedBuilding(sim, 0, 'refinery', 4);
  sim.recalculateEconomy();

  const t3Info = must(getFacilitySlotInfo(sim, t3Ref));
  const fwdInfo = must(getFacilitySlotInfo(sim, forwardT1));
  assert.equal(t3Info.rank, 0, 'T3 Refinery takes rank 0 regardless of build order');
  approx(t3Info.slotWeight, 1.0, 1e-6, 'T3 Refinery keeps 100% slot efficiency');
  approx(t3Info.effectiveRate, 52.0, 0.01, 'T3 Refinery outputs full 52 VTX/s');
  assert.ok(fwdInfo.rank >= 1, 'Forward T1 Refinery is ranked below T3');
  assert.ok(fwdInfo.slotWeight < 1.0, 'Forward T1 takes the diminished slot, never displacing T3');
});

test('single-facility inspection agrees with the full ranking for small and large rosters', () => {
  const sim = makeSim();
  const ref = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const refs = [ref];
  for (let i = 1; i <= 16; i++) {
    const next = { ...ref, id: 5000 - i, yardTier: (i % 3) + 1 };
    sim.buildings.push(next);
    refs.push(next);
    if (i !== 6 && i !== 16) continue;
    const order = [...refs].sort((a, b) => (b.yardTier || 1) - (a.yardTier || 1) || a.id - b.id);
    const { slots } = computeTeamFacilityCaps(sim, 0, 'refinery');
    assert.deepEqual(
      slots.map((s) => s.buildingId),
      order.map((b) => b.id)
    );
    for (const [rank, b] of order.entries()) {
      assert.deepEqual(getFacilitySlotInfo(sim, b), slots[rank]);
    }
  }
  ref.poweredOff = true;
  assert.equal(getFacilitySlotInfo(sim, ref)?.online, false);
});

test('tick capacities retain powered-off storage and purity while respecting packing and construction', () => {
  const sim = makeSim('glassbone');
  const ts = sim.teams[0];
  const yard = must(sim.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const refinery = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const smelter = placeSpacedBuilding(sim, 0, 'extractor');
  yard.poweredOff = true;
  yard.harmonicTier = 0;
  refinery.poweredOff = true;
  refinery.harmonicTier = 2;
  smelter.buildProgress = 0.9;
  const check = () => {
    sim._updateSalvageAndAlloy(SIM_DT);
    const vtx = computeTeamFacilityCaps(sim, 0, 'refinery');
    const scrap = computeTeamFacilityCaps(sim, 0, 'extractor');
    assert.deepEqual(
      [ts.rawVtxCap, ts.vtxProcessCap, ts.vtxPurityMult, ts.rawScrapCap, ts.scrapProcessCap, ts.scrapPurityMult],
      [vtx.rawCap, vtx.processCap, vtx.purityMult, scrap.rawCap, scrap.processCap, scrap.purityMult]
    );
  };
  check();
  approx(ts.vtxPurityMult!, 1.3, 1e-6);
  assert.equal(ts.vtxProcessCap, 0);
  assert.equal(ts.rawScrapCap, BASE_RAW_SCRAP_BUFFER);
  yard.packing = true;
  refinery.packing = true;
  check();
  approx(ts.vtxPurityMult!, 1.2, 1e-6);
  assert.equal(ts.rawScrapCap, 0);
  smelter.buildProgress = 1;
  check();
  assert.ok(ts.scrapProcessCap! > 0);
});

test('upgrading beats spamming: 2x T3 researched facilities outperform 5x T1 facilities for both VTX/s and Alloy/s', () => {
  // Sim A: 5x T1 Refineries + 5x T1 Scrap Smelters (no research)
  const simSpam = makeSim('chitin');
  ensurePowerHeadroom(simSpam, 0, 8);
  for (let i = 0; i < 4; i++) placeSpacedBuilding(simSpam, 0, 'refinery', 4);
  for (let i = 0; i < 5; i++) placeSpacedBuilding(simSpam, 0, 'extractor', 4);
  simSpam.recalculateEconomy();

  // Sim B: 2x T3 Refineries + 2x T3 Scrap Smelters with Catalytic Cracking + Induction Smelting
  const simUpgraded = makeSim('chitin');
  ensurePowerHeadroom(simUpgraded, 0, 6);
  const r1 = must(simUpgraded.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const r2 = placeSpacedBuilding(simUpgraded, 0, 'refinery', 4);
  const e1 = placeSpacedBuilding(simUpgraded, 0, 'extractor', 4);
  const e2 = placeSpacedBuilding(simUpgraded, 0, 'extractor', 4);
  r1.yardTier = 3;
  r2.yardTier = 3;
  e1.yardTier = 3;
  e2.yardTier = 3;
  simUpgraded.teams[0].research.add('upg_crystal_cracking');
  simUpgraded.teams[0].research.add('upg_scrap_smelting');
  simUpgraded.recalculateEconomy();

  // 5x T1 = 3.20x base => 64.0 VTX/s & 16.0 Alloy/s
  // 2x T3 researched = 1.85x * 1.25x => 120.25 VTX/s & 33.53 Alloy/s
  approx(simSpam.teams[0].vtxProcessCap, 64.0, 0.05, '5x T1 Refinery cap');
  approx(simSpam.teams[0].scrapProcessCap, 16.0, 0.05, '5x T1 Smelter cap');
  approx(simUpgraded.teams[0].vtxProcessCap, 52 * 1.25 * 1.85, 0.1, '2x T3 researched Refinery cap');
  approx(simUpgraded.teams[0].scrapProcessCap, 14.5 * 1.25 * 1.85, 0.1, '2x T3 researched Smelter cap');

  assert.ok(
    simUpgraded.teams[0].vtxProcessCap > simSpam.teams[0].vtxProcessCap * 1.8,
    '2x T3 researched Refineries decisively beat 5x T1 Refineries'
  );
  assert.ok(
    simUpgraded.teams[0].scrapProcessCap > simSpam.teams[0].scrapProcessCap * 2.0,
    '2x T3 researched Smelters decisively beat 5x T1 Smelters'
  );
});

// ---------------------------------------------------------------------------
// 3. Facility T1 -> T2 -> T3 upgrades (prereqs, cost, refund, HP, power, unload, perimeter dock)
// ---------------------------------------------------------------------------

test('facility T1 -> T2 -> T3 upgrades enforce prereqs, costs, cancel refunds, HP, power draw, unload speed, and T2+ perimeter docking', () => {
  const sim = makeSim('chitin');
  ensurePowerHeadroom(sim, 0, 5);
  const ts = sim.teams[0];
  ts.credits = 10000;
  ts.alloy = 5000;
  ts.storageCap = 20000;
  ts.alloyStorageCap = 10000;

  const ref = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const baseMaxHp = ref.maxHp;
  const powerBefore = ts.powerConsumed;

  // Prereq gate: T2 requires War Foundry ('factory').
  assert.equal(sim.upgradeFacility(0, ref.id), false, 'Cannot upgrade Refinery to T2 without Factory');

  placeSpacedBuilding(sim, 0, 'droidbay', 4);
  placeSpacedBuilding(sim, 0, 'factory', 4);
  sim.recalculateEconomy();
  const powerWithFactory = ts.powerConsumed;

  // Start T2 upgrade: verifies cost deduction & full refund on cancel.
  const t2Spec = FACILITY_TIERS.refinery[2];
  const credBefore = ts.credits;
  const alloyBefore = ts.alloy;
  assert.equal(sim.upgradeFacility(0, ref.id), true, 'Starts T1 -> T2 upgrade once Factory is online');
  assert.equal(ref.upgradingTier, 2);
  assert.equal(ts.credits, credBefore - t2Spec.cost);
  assert.equal(ts.alloy, alloyBefore - t2Spec.alloyCost);

  assert.equal(sim.cancelFacilityUpgrade(0, ref.id), true, 'Cancel facility upgrade succeeds');
  assert.equal(ref.upgradingTier, 0);
  assert.equal(ref.upgradeProgress, 0);
  assert.equal(ts.credits, credBefore, 'Cancel refunds 100% of Credits');
  assert.equal(ts.alloy, alloyBefore, 'Cancel refunds 100% of Alloy');

  // Re-start T2 upgrade and step to completion.
  const logMultBeforeT2 = sim.strategy?.getLogisticsBoost?.(0) ?? 1.0;
  const vtxCapT1 = ts.vtxProcessCap / logMultBeforeT2;
  approx(vtxCapT1, 20, 0.05, 'T1 base Refinery cap is 20 VTX/s');
  assert.equal(sim.upgradeFacility(0, ref.id), true);
  stepSimSeconds(sim, t2Spec.time + 2);
  assert.equal(ref.yardTier, 2, 'Refinery completes T2 upgrade');
  assert.equal(ref.upgradingTier, 0);
  assert.equal(ref.maxHp, Math.round(baseMaxHp * (1 + t2Spec.hpBonus)), 'T2 applies +20% HP bonus');
  assert.equal(
    ts.powerConsumed - powerWithFactory,
    Math.abs(getFacilityPowerDelta('refinery', 2)),
    'T2 adds -15 power draw'
  );
  const t2Slot = must(getFacilitySlotInfo(sim, ref));
  const logMultAtT2 = sim.strategy?.getLogisticsBoost?.(0) ?? 1.0;
  assert.equal(t2Slot.baseRate, t2Spec.processRate, 'T2 baseRate is 34 VTX/s');
  approx(ts.vtxProcessCap / logMultAtT2, t2Spec.processRate, 0.05, 'T2 raises Refinery cap to 34 VTX/s');
  assert.equal(ts.rawVtxCap, t2Spec.rawCap, 'T2 raises Refinery hopper cap to 1600');
  approx(t2Slot.unloadTime, t2Spec.unloadTime, 0.01, 'T2 cuts unload time to 2.1s');

  // T2+ perimeter docking: Harvester arriving at the NORTH side of a T2 refinery transitions straight to UNLOADING.
  const harv = must(sim.units.find((u) => u.team === 0 && u.type === 'harvester'));
  harv.targetRefineryId = ref.id;
  harv.cargo = 20;
  harv.cargoValue = 140;
  harv.x = ref.x;
  harv.z = ref.z - ref.h * TILE_SIZE * 0.5 - 1.2; // North edge, far from south dock!
  harv.state = 'RETURN_REFINERY';
  harv.path = [];
  sim._updateHarvester(harv, SIM_DT);
  assert.equal(harv.state, 'UNLOADING', 'T2+ Refinery supports perimeter docking on north edge');

  // Prereq gate: T3 requires Tech Lab ('tech').
  assert.equal(sim.upgradeFacility(0, ref.id), false, 'Cannot upgrade Refinery to T3 without Tech Lab');
  placeSpacedBuilding(sim, 0, 'radar', 4);
  placeSpacedBuilding(sim, 0, 'tech', 4);
  sim.recalculateEconomy();
  const powerWithTech = ts.powerConsumed;

  const t3Spec = FACILITY_TIERS.refinery[3];
  assert.equal(sim.upgradeFacility(0, ref.id), true, 'Starts T2 -> T3 upgrade once Tech Lab is online');
  stepSimSeconds(sim, t3Spec.time + 2);
  assert.equal(ref.yardTier, 3, 'Refinery completes T3 upgrade');
  assert.equal(ref.maxHp, Math.round(baseMaxHp * (1 + t3Spec.hpBonus)), 'T3 applies +45% HP bonus');
  assert.equal(
    ts.powerConsumed - powerWithTech,
    Math.abs(t3Spec.powerDelta),
    'T3 adds extra -20 power draw (-35 cumulative)'
  );
  assert.ok(powerWithTech > powerBefore);
  const t3Slot = must(getFacilitySlotInfo(sim, ref));
  const logMultAtT3 = sim.strategy?.getLogisticsBoost?.(0) ?? 1.0;
  assert.equal(t3Slot.baseRate, t3Spec.processRate, 'T3 baseRate is 52 VTX/s');
  approx(ts.vtxProcessCap / logMultAtT3, t3Spec.processRate, 0.05, 'T3 raises Refinery cap to 52 VTX/s');
  assert.equal(ts.rawVtxCap, t3Spec.rawCap, 'T3 raises Refinery hopper cap to 2800');
  approx(t3Slot.unloadTime, t3Spec.unloadTime, 0.01, 'T3 cuts unload time to 1.4s');
  assert.equal(sim.upgradeFacility(0, ref.id), false, 'Cannot upgrade beyond T3');
});

// ---------------------------------------------------------------------------
// 4. Full refined storage & full raw buffer safety
// ---------------------------------------------------------------------------

test('full refined storage pauses processing without burning raw material; full raw buffer pauses worker without wasting cargo', () => {
  const { sim, smelter } = setupPoweredSmelterSim('chitin');
  const ts = sim.teams[0];
  const ref = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const { harv, salvager } = getTeamWorkers(sim, 0);

  // Part A: Full refined storage pauses conversion without burning raw buffers.
  ts.credits = ts.storageCap;
  ts.alloy = ts.alloyStorageCap;
  ts.rawVtx = 300;
  ts.rawScrap = 120;

  stepEconomySeconds(sim, 3);
  assert.equal(ts.rawVtx, 300, 'Full Credits storage pauses refining without burning Raw Vitrix');
  assert.equal(ts.rawScrap, 120, 'Full Alloy storage pauses smelting without burning Raw Scrap');
  assert.equal(ts.vtxProcessRate, 0);
  assert.equal(ts.scrapProcessRate, 0);
  assert.equal(ref.processingActive, false);
  assert.equal(smelter.processingActive, false);

  // Part B: Full raw buffer pauses workers at dock without losing cargo.
  ts.credits = 0;
  ts.alloy = 0;
  ts.rawVtx = ts.rawVtxCap;
  ts.rawScrap = ts.rawScrapCap;

  harv.targetRefineryId = ref.id;
  harv.cargo = 26;
  harv.cargoValue = 182;
  harv.state = 'UNLOADING';
  harv.unloadTimer = harv.unloadTime;
  sim._updateHarvester(harv, SIM_DT);
  assert.equal(harv.state, 'UNLOADING', 'Harvester pauses at dock when rawVtx buffer is full');
  assert.equal(harv.cargo, 26, 'Harvester retains all crystals while paused');
  assert.equal(harv.cargoValue, 182, 'Harvester retains full cargoValue while paused');

  salvager.targetSmelterId = smelter.id;
  salvager.cargo = 32;
  salvager.state = 'UNLOAD_SCRAP';
  salvager.unloadTimer = salvager.unloadTime;
  sim._updateSalvager(salvager, SIM_DT);
  assert.equal(salvager.state, 'UNLOAD_SCRAP', 'Salvager pauses at dock when rawScrap buffer is full');
  assert.equal(salvager.cargo, 32, 'Salvager retains all scrap while paused');

  // Once raw buffers drain, both workers finish delivering cleanly with zero resource loss.
  ts.rawVtx = 0;
  ts.rawScrap = 0;
  sim._updateHarvester(harv, SIM_DT);
  sim._updateSalvager(salvager, SIM_DT);
  assert.equal(harv.cargo, 0, 'Harvester finishes unloading once room opens');
  assert.equal(ts.rawVtx, 182, 'Full Harvester cargo arrives in rawVtx');
  assert.equal(salvager.cargo, 0, 'Salvager finishes unloading once room opens');
  assert.equal(ts.rawScrap, 32, 'Full Salvager cargo arrives in rawScrap');
});

// ---------------------------------------------------------------------------
// 5. Low power throttling (0.5x standard, 0.8x Rustborn)
// ---------------------------------------------------------------------------

test('low power throttles facility processing by powerFactor (0.5x standard, 0.8x Rustborn)', () => {
  for (const [faction, expectedFactor, baseScrap] of [
    ['chitin', 0.5, 5.0],
    ['rustborn', 0.8, 5.75],
  ] as const) {
    const sim = makeSim(faction);
    // Yard gives +40 power; Refinery (-35) + Smelter (-20) = -55 -> Low Power!
    placeSpacedBuilding(sim, 0, 'extractor', 5);
    sim.recalculateEconomy();

    const ts = sim.teams[0];
    assert.equal(ts.lowPower, true, `${faction} enters low power`);
    approx(ts.powerFactor, expectedFactor, 1e-6, `${faction} powerFactor`);
    approx(ts.vtxProcessCap, 20 * expectedFactor, 0.05, `${faction} throttled VTX/s cap`);
    approx(ts.scrapProcessCap, baseScrap * expectedFactor, 0.05, `${faction} throttled Alloy/s cap`);
  }
});

// ---------------------------------------------------------------------------
// 6. All 4 Economy Research techs
// ---------------------------------------------------------------------------

test('all 4 economy research techs apply exact worker, processing cap, purity, hopper, unload, and DR bonuses', () => {
  const sim = makeSim('chitin');
  ensurePowerHeadroom(sim, 0, 8);
  const ts = sim.teams[0];
  ts.credits = 20000;
  ts.alloy = 10000;
  ts.storageCap = 50000;
  ts.alloyStorageCap = 20000;

  // Build 4 isolated Refineries and 2 isolated Scrap Smelters + tech prereqs.
  for (let i = 0; i < 3; i++) placeSpacedBuilding(sim, 0, 'refinery', 4);
  for (let i = 0; i < 2; i++) placeSpacedBuilding(sim, 0, 'extractor', 4);
  placeSpacedBuilding(sim, 0, 'droidbay', 4);
  placeSpacedBuilding(sim, 0, 'factory', 4);
  placeSpacedBuilding(sim, 0, 'radar', 4);
  placeSpacedBuilding(sim, 0, 'tech', 4);
  sim.recalculateEconomy();

  const { harv, salvager } = getTeamWorkers(sim, 0);
  const baseHarvCap = harv.cargoCapacity;
  const baseHarvRate = harv.harvestRate;
  const baseSalvCap = salvager.cargoCap ?? salvager.cargoCapacity;
  const baseSalvRate = salvager.gatherRate ?? 4.0;

  // 1) upg_harv_boost: boosts BOTH Harvesters and Salvagers (+35% rate, +15 cargo) via research completion.
  assert.equal(sim.queueResearch(0, 'upg_harv_boost'), true);
  stepSimSeconds(sim, 18);
  assert.equal(ts.research.has('upg_harv_boost'), true);
  assert.equal(harv.cargoCapacity, baseHarvCap + 15, 'upg_harv_boost adds +15 cargo to Harvesters');
  approx(harv.harvestRate, baseHarvRate * 1.35, 0.05, 'upg_harv_boost adds +35% gather rate to Harvesters');
  assert.equal(
    salvager.cargoCap ?? salvager.cargoCapacity,
    baseSalvCap + 15,
    'upg_harv_boost adds +15 cargo to Salvagers'
  );
  approx(salvager.gatherRate ?? 0, baseSalvRate * 1.35, 0.05, 'upg_harv_boost adds +35% gather rate to Salvagers');

  // Newly spawned Salvager also inherits upg_harv_boost.
  const spawnedSalv = must(sim.spawnUnit(0, 'salvager', salvager.x + 2, salvager.z));
  assert.equal(spawnedSalv.cargoCap ?? spawnedSalv.cargoCapacity, (UNITS.salvager.cargoCap ?? 32) + 15);
  approx(spawnedSalv.gatherRate ?? 0, (UNITS.salvager.gatherRate ?? 4.0) * 1.35, 0.05);

  // 2) upg_crystal_cracking: +25% Refinery cap & +15% Crystal Purity.
  const vtxCapBeforeCrack = ts.vtxProcessCap;
  assert.equal(sim.queueResearch(0, 'upg_crystal_cracking'), true);
  stepSimSeconds(sim, 17);
  assert.equal(ts.research.has('upg_crystal_cracking'), true);
  approx(ts.vtxProcessCap, vtxCapBeforeCrack * 1.25, 0.1, 'upg_crystal_cracking raises Refinery cap by +25%');
  approx(ts.vtxPurityMult, 1.15, 1e-6, 'upg_crystal_cracking raises vtxPurityMult to 1.15');

  // Verify 100 Raw Vitrix refines into 115 Credits!
  ts.credits = 0;
  ts.rawVtx = 100;
  stepEconomySeconds(sim, 5);
  approx(ts.rawVtx, 0, 0.01);
  approx(ts.credits, 115, 0.25, 'Crystal Purity converts 100 Raw Vitrix -> 115 Credits');
  ts.credits = 20000;
  ts.alloy = 10000;

  // 3) upg_scrap_smelting: +25% Smelter cap & +15% Scrap Reclamation.
  const scrapCapBeforeSmelt = ts.scrapProcessCap;
  assert.equal(sim.queueResearch(0, 'upg_scrap_smelting'), true);
  stepSimSeconds(sim, 17);
  assert.equal(ts.research.has('upg_scrap_smelting'), true);
  approx(ts.scrapProcessCap, scrapCapBeforeSmelt * 1.25, 0.1, 'upg_scrap_smelting raises Smelter cap by +25%');
  approx(ts.scrapPurityMult, 1.15, 1e-6, 'upg_scrap_smelting raises scrapPurityMult to 1.15');

  // Verify 100 Raw Scrap smelts into 115 Alloy (plus Yard tether), keeping credits below overflow threshold!
  const logBoostForScrap = sim.strategy?.getLogisticsBoost?.(0) ?? 1.0;
  ts.credits = 1000;
  ts.alloy = 0;
  ts.rawScrap = 100;
  stepEconomySeconds(sim, 15);
  approx(ts.rawScrap, 0, 0.01);
  approx(
    ts.alloy,
    115 + BASE_ALLOY_TRICKLE * logBoostForScrap * 15,
    0.3,
    'Scrap Reclamation converts 100 Raw Scrap -> 115 Alloy'
  );
  ts.credits = 20000;
  ts.alloy = 10000;

  // 4) upg_logistics_net: -35% unload time, +50% raw hopper cap, +10% DR on slots 2-4 (ranks 1..3).
  assert.equal(sim.queueResearch(0, 'upg_logistics_net'), true);
  stepSimSeconds(sim, 20);
  assert.equal(ts.research.has('upg_logistics_net'), true);

  const vtxCaps = computeTeamFacilityCaps(sim, 0, 'refinery');
  const scrapCaps = computeTeamFacilityCaps(sim, 0, 'extractor');
  approx(vtxCaps.slots[0].slotWeight, 1.0, 1e-6, 'Slot 1 stays 100%');
  approx(vtxCaps.slots[1].slotWeight, 0.85 + FACILITY_LOGISTICS_DR_BONUS, 1e-6, 'Slot 2 rises to 95%');
  approx(vtxCaps.slots[2].slotWeight, 0.65 + FACILITY_LOGISTICS_DR_BONUS, 1e-6, 'Slot 3 rises to 75%');
  approx(vtxCaps.slots[3].slotWeight, 0.45 + FACILITY_LOGISTICS_DR_BONUS, 1e-6, 'Slot 4 rises to 55%');
  approx(vtxCaps.slots[0].unloadTime, Math.round(3.0 * 0.65 * 100) / 100, 0.01, '-35% Refinery unload time');
  approx(scrapCaps.slots[0].unloadTime, Math.round(2.6 * 0.65 * 100) / 100, 0.01, '-35% Smelter unload time');
  assert.equal(ts.rawVtxCap, 4 * Math.round(FACILITY_TIERS.refinery[1].rawCap * 1.5), '+50% Refinery raw hopper cap');
  assert.equal(
    ts.rawScrapCap,
    BASE_RAW_SCRAP_BUFFER + 2 * Math.round(FACILITY_TIERS.extractor[1].rawCap * 1.5),
    '+50% Smelter raw hopper cap'
  );
});

test('Smelter tiers provide deep raw hoppers and partial-unload drip-feed never stalls Salvagers', () => {
  const { sim, smelter: s1 } = setupPoweredSmelterSim('ironbloom');
  const s2 = placeSpacedBuilding(sim, 0, 'extractor', 4);
  s1.yardTier = 2;
  s2.yardTier = 2;
  sim.recalculateEconomy();

  const ts = sim.teams[0];
  assert.equal(FACILITY_TIERS.extractor[1].rawCap, 1000, 'T1 Scrap Smelter holds 1000 raw scrap');
  assert.equal(FACILITY_TIERS.extractor[2].rawCap, 2500, 'T2 Arc Kiln holds 2500 raw scrap');
  assert.equal(FACILITY_TIERS.extractor[3].rawCap, 5000, 'T3 Foundry Kiln holds 5000 raw scrap');
  assert.equal(
    ts.rawScrapCap,
    BASE_RAW_SCRAP_BUFFER + 2 * FACILITY_TIERS.extractor[2].rawCap,
    'Two T2 Arc Kilns + Yard hold 5100 raw scrap'
  );

  // Near-full actively smelting hopper: must NOT drip-feed "+1 SCRAP" crumbs or round cargo back to 32.
  ts.alloy = 0;
  ts.alloyStorageCap = 10000;
  ts.rawScrap = ts.rawScrapCap - 0.5;
  ts.scrapProcessRate = 10; // Actively draining

  const { salvager } = getTeamWorkers(sim, 0);
  salvager.targetSmelterId = s1.id;
  salvager.cargo = 32;
  salvager.state = 'UNLOAD_SCRAP';
  salvager.unloadTimer = salvager.unloadTime;
  const popupsBefore = sim.popups.length;
  sim._updateSalvager(salvager, SIM_DT);
  assert.equal(salvager.cargo, 32, 'Waits cleanly when only sub-batch room exists while actively smelting');
  assert.equal(sim.popups.length, popupsBefore, 'Does not spam +1 SCRAP popups while waiting for batch room');
  assert.ok(salvager.unloadTimer >= 1.0, 'Keeps unloadTimer primed instead of resetting to 0');

  // Once enough room opens for a partial batch (10 scrap), cargo strictly drops and never stalls to 0.
  ts.rawScrap = ts.rawScrapCap - 10;
  sim._updateSalvager(salvager, SIM_DT);
  assert.ok(
    salvager.cargo < 32 && salvager.cargo > 0,
    `Partial unload strictly decrements cargo (got ${salvager.cargo})`
  );
  assert.ok(salvager.unloadTimer > 0, 'Partial unload keeps partial timer progress for fast follow-up');

  // Once ample room opens, remaining cargo drains cleanly to 0 and salvager departs to SEEK_SCRAP.
  ts.rawScrap = ts.rawScrapCap - 100;
  salvager.unloadTimer = salvager.unloadTime;
  sim._updateSalvager(salvager, SIM_DT);
  assert.equal(salvager.cargo, 0, 'Salvager finishes unloading remaining cargo cleanly');
  assert.equal(salvager.state, 'SEEK_SCRAP', 'Salvager departs smelter once cargo empties');

  // Sibling load balancing: two salvagers near s1 spread across s1 and s2 instead of piling onto one smelter.
  const salv2 = must(sim.spawnUnit(0, 'salvager', s1.x + 2, s1.z + 2));
  const salv3 = must(sim.spawnUnit(0, 'salvager', s1.x + 2.5, s1.z + 2));
  salv2.targetSmelterId = s1.id;
  salv2.state = 'UNLOAD_SCRAP';
  salv3.targetSmelterId = s1.id;
  salv3.state = 'UNLOAD_SCRAP';
  // Place s2 reasonably close to salvager so load penalty steers the 3rd salvager to s2.
  salvager.x = (s1.x + s2.x) * 0.5;
  salvager.z = (s1.z + s2.z) * 0.5;
  const chosen = sim._findNearestAlloyDropoff(salvager);
  assert.equal(chosen?.id, s2.id, 'Salvager picks less-crowded nearby smelter when siblings occupy the first');
});

// ---------------------------------------------------------------------------
// 7. Faction perks (Ironbloom, Glassbone, Aurelia, Rustborn)
// ---------------------------------------------------------------------------

test('faction processing perks: Ironbloom Overpressure +20%, Glassbone Crystal Purity, Aurelia Helios +10%/+20%, Rustborn +15% scrap', () => {
  // Ironbloom Furnace Overpressure (+20% scrap speed when furnaceStacks >= 1)
  const ironSim = makeSim('ironbloom');
  ensurePowerHeadroom(ironSim, 0, 2);
  const ironSmelter = placeSpacedBuilding(ironSim, 0, 'extractor', 5);
  ironSim.recalculateEconomy();
  const baseIronScrapCap = ironSim.teams[0].scrapProcessCap;
  approx(baseIronScrapCap, 5.0, 0.05, 'Isolated Ironbloom smelter runs at base 5.0 Alloy/s');

  // Place a Power Plant directly adjacent (gap <= 1 tile) so furnaceStacks >= 1.
  const adjPower = ironSim.placeBuilding(0, 'power', ironSmelter.tx + ironSmelter.w, ironSmelter.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  });
  assert.ok(adjPower, 'Adjacent Power Plant placed next to Ironbloom Smelter');
  ironSim.recalculateEconomy();
  assert.ok((ironSmelter.furnaceStacks || 0) >= 1, 'Ironbloom Smelter gains Furnace Overpressure stack');
  // Base 5.0 * 1.2 (furnace) * adjMult (1.15 power adjacency) -> strictly >= 6.0 Alloy/s!
  assert.ok(
    ironSim.teams[0].scrapProcessCap >= 6.0,
    `Ironbloom Furnace Overpressure boosts scrap speed by +20% (got ${ironSim.teams[0].scrapProcessCap})`
  );

  // Glassbone Crystal Purity (+20% base, +5% per harmonic tier)
  const glassSim = makeSim('glassbone');
  glassSim.recalculateEconomy();
  approx(glassSim.teams[0].vtxPurityMult, 1.2, 0.01, 'Glassbone starts with +20% Crystal Purity');
  const glassRef = must(glassSim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  glassRef.harmonicTier = 2;
  const glassCaps = computeTeamFacilityCaps(glassSim, 0, 'refinery');
  approx(glassCaps.purityMult, 1.3, 0.01, 'Glassbone Harmonic Tier 2 raises Crystal Purity to 1.30x');

  // Aurelia Helios Power Surplus (+10% at Tier 1 >= 50 excess, +20% at Tier 2 >= 150 excess)
  const aurSim = makeSim('aurelia');
  placeSpacedBuilding(aurSim, 0, 'extractor', 5);
  // Start with 1 power plant (+100 -> total 140 produced - 55 consumed = +85 excess => Helios Tier 1!)
  placeSpacedBuilding(aurSim, 0, 'power', 5);
  aurSim.recalculateEconomy();
  const excessT1 = aurSim.teams[0].powerProduced - aurSim.teams[0].powerConsumed;
  assert.ok(excessT1 >= 50 && excessT1 < 150, `Aurelia excess power in Tier 1 range (${excessT1})`);
  approx(aurSim.teams[0].vtxProcessCap, 22.0, 0.05, 'Aurelia Helios T1 adds +10% Refinery cap');
  approx(aurSim.teams[0].scrapProcessCap, 5.5, 0.05, 'Aurelia Helios T1 adds +10% Smelter cap');

  // Add 1 more power plant (+100 -> +185 excess => Helios Tier 2!)
  placeSpacedBuilding(aurSim, 0, 'power', 5);
  aurSim.recalculateEconomy();
  const excessT2 = aurSim.teams[0].powerProduced - aurSim.teams[0].powerConsumed;
  assert.ok(excessT2 >= 150, `Aurelia excess power in Tier 2 range (${excessT2})`);
  approx(aurSim.teams[0].vtxProcessCap, 24.0, 0.05, 'Aurelia Helios T2 adds +20% Refinery cap');
  approx(aurSim.teams[0].scrapProcessCap, 6.0, 0.05, 'Aurelia Helios T2 adds +20% Smelter cap');

  // Rustborn +15% Scrap processing speed
  const rustSim = makeSim('rustborn');
  ensurePowerHeadroom(rustSim, 0, 2);
  placeSpacedBuilding(rustSim, 0, 'extractor', 5);
  rustSim.recalculateEconomy();
  approx(rustSim.teams[0].scrapProcessCap, 5.75, 0.05, 'Rustborn Scrap Smelter gets +15% speed (5.75 Alloy/s)');
});

// ---------------------------------------------------------------------------
// 8. Spare-capacity overflow VTX smelting (only when rawScrap === 0)
// ---------------------------------------------------------------------------

test('overflow VTX smelting acts as a spare-capacity valve and only runs when rawScrap is empty', () => {
  const { sim } = setupPoweredSmelterSim('chitin');
  const ts = sim.teams[0];
  ts.credits = ts.storageCap; // 100% > SMELTER_VTX_RESERVE_FRAC (90%)
  ts.alloy = 0;
  ts.rawScrap = 50; // Raw Scrap present -> overflow valve must stay CLOSED!

  const creditsWithScrap = ts.credits;
  stepEconomySeconds(sim, 2);
  assert.equal(ts.credits, creditsWithScrap, 'Overflow VTX smelting does NOT burn Credits while rawScrap > 0');
  approx(ts.rawScrap, 40, 0.2, 'Smelter prioritizes real Raw Scrap');

  // Now clear rawScrap -> spare-capacity valve opens and converts overflow VTX into Alloy!
  ts.rawScrap = 0;
  ts.alloy = 0;
  const creditsBeforeOverflow = ts.credits;
  assert.ok(creditsBeforeOverflow > ts.storageCap * SMELTER_VTX_RESERVE_FRAC);
  stepEconomySeconds(sim, 2);
  assert.ok(ts.credits < creditsBeforeOverflow, 'Overflow VTX smelting burns surplus Credits when rawScrap === 0');
  approx(
    ts.alloy,
    (SMELTER_ALLOY_PER_SEC + BASE_ALLOY_TRICKLE) * 2,
    0.25,
    'Overflow VTX smelting yields SMELTER_ALLOY_PER_SEC Alloy/s'
  );
});

// ---------------------------------------------------------------------------
// 9. AI Economic Solver upgrades existing facilities & researches economy techs
// ---------------------------------------------------------------------------

test('AI economic solver upgrades Refineries and Scrap Smelters when raw buffers fill and prioritizes economy research', () => {
  const sim = makeSim('ironbloom', 'chitin');
  const aiTeam = 1;
  // Give Team 1 a Factory, Power headroom, and a completed Scrap Smelter.
  placeNearSpawn(sim, aiTeam, 'power', { free: true, instant: true });
  placeNearSpawn(sim, aiTeam, 'power', { free: true, instant: true });
  placeNearSpawn(sim, aiTeam, 'droidbay', { free: true, instant: true });
  placeNearSpawn(sim, aiTeam, 'factory', { free: true, instant: true });
  const aiSmelter = must(placeNearSpawn(sim, aiTeam, 'extractor', { free: true, instant: true }));
  const aiRef = must(sim.buildings.find((b) => b.team === aiTeam && b.type === 'refinery'));
  sim.recalculateEconomy();

  const ts = sim.teams[aiTeam];
  ts.credits = 6000;
  ts.alloy = 2500;
  ts.rawVtx = Math.round(ts.rawVtxCap * 0.7); // 70% full -> > 45% trigger!
  ts.rawScrap = 0;

  const solver = new AIEconomicSolver(sim, aiTeam, AI_DIFFICULTIES.hard);
  const res1 = must(solver.update(SIM_DT));
  assert.equal(aiRef.upgradingTier, 2, 'AI upgrades T1 Refinery to T2 when rawVtx exceeds 45% hopper');
  assert.ok(res1.rates.rawVtxPct > 0.45, 'computeEconomyRates reports live rawVtxPct');
  assert.ok(res1.rates.vtxProcessCapPerMin > 0, 'computeEconomyRates reports live vtxProcessCapPerMin');

  // Next tick with rawScrap filling -> AI upgrades T1 Scrap Smelter to T2!
  ts.rawScrap = Math.round(ts.rawScrapCap * 0.7);
  const res2 = must(solver.update(SIM_DT));
  assert.equal(aiSmelter.upgradingTier, 2, 'AI upgrades T1 Scrap Smelter to T2 when rawScrap exceeds 45% hopper');
  assert.ok(res2.rates.rawScrapPct > 0.45, 'computeEconomyRates reports live rawScrapPct');
  assert.ok(res2.rates.scrapProcessCapPerMin > 0, 'computeEconomyRates reports live scrapProcessCapPerMin');

  // Research selection includes upg_crystal_cracking / upg_scrap_smelting when queues are clear.
  ts.queues.research = [];
  ts.research.add('upg_harv_boost');
  ts.credits = Math.max(ts.credits, 3000);
  ts.alloy = Math.max(ts.alloy, 1000);
  const myBldgs = sim.buildings.filter((b) => b.team === aiTeam && b.hp > 0);
  const myUnits = sim.units.filter((u) => u.team === aiTeam && u.hp > 0);
  const nextTech = solver.chooseNextResearch(ts, myBldgs, myUnits);
  assert.ok(
    nextTech === 'upg_crystal_cracking' || nextTech === 'upg_scrap_smelting',
    `AI chooses new economy research when raw buffers are high (got ${nextTech})`
  );
});

// ---------------------------------------------------------------------------
// 10. Save/Restore & Net Snapshot + Guest Command Parity
// ---------------------------------------------------------------------------

test('Raw buffers, facility tiers, and upgradeFacility/cancelFacilityUpgrade commands round-trip through save and net sync', () => {
  const sim = makeSim('ironbloom');
  placeNearSpawn(sim, 0, 'power', { free: true, instant: true });
  placeNearSpawn(sim, 0, 'factory', { free: true, instant: true });
  const ref = must(sim.buildings.find((b) => b.team === 0 && b.type === 'refinery'));
  const smelter = must(placeNearSpawn(sim, 0, 'extractor', { free: true, instant: true }));
  sim.recalculateEconomy();

  const ts = sim.teams[0];
  ts.credits = 5000;
  ts.alloy = 1500;
  ts.rawVtx = 320;
  ts.rawScrap = 115;

  // Dispatch upgradeFacility via net command path & advance partway
  assert.equal(sim.executeNetCommand(0, 'upgradeFacility', { buildingId: ref.id }), true);
  assert.equal(ref.upgradingTier, 2);
  sim.step(SIM_DT);
  assert.ok(ref.upgradeProgress > 0 && ref.upgradeProgress < 1);
  assert.equal(ref.processingActive, true);
  assert.equal(smelter.processingActive, true);

  // Save & restore parity
  const saved = sim.serializeState();
  const restored = makeSim('ironbloom');
  restored.restoreState(saved);
  approx(restored.teams[0].rawVtx, ts.rawVtx, 0.5, 'rawVtx round-trips through serializeState/restoreState');
  approx(restored.teams[0].rawScrap, ts.rawScrap, 0.5, 'rawScrap round-trips through serializeState/restoreState');
  assert.equal(restored.buildingById.get(ref.id)?.upgradingTier, 2, 'upgradingTier round-trips through save');
  approx(
    restored.buildingById.get(ref.id)?.upgradeProgress ?? 0,
    ref.upgradeProgress,
    0.01,
    'upgradeProgress round-trips through save'
  );

  // Net snapshot parity (28-col standard building row + derived processingActive on guest)
  const snap = sim.packNetSnapshot();
  const guest = makeSim('ironbloom');
  guest.applyNetSnapshot(snap);
  approx(guest.teams[0].rawVtx, ts.rawVtx, 0.5, 'rawVtx round-trips through packNetSnapshot/applyNetSnapshot');
  approx(guest.teams[0].rawScrap, ts.rawScrap, 0.5, 'rawScrap round-trips through packNetSnapshot/applyNetSnapshot');
  approx(guest.teams[0].vtxProcessCap, ts.vtxProcessCap, 0.2, 'vtxProcessCap syncs to guest');
  approx(guest.teams[0].scrapProcessCap, ts.scrapProcessCap, 0.2, 'scrapProcessCap syncs to guest');
  assert.equal(guest.buildingById.get(ref.id)?.upgradingTier, 2, 'upgradingTier syncs to guest');
  assert.equal(guest.buildingById.get(ref.id)?.processingActive, true, 'guest derives refinery processingActive');
  assert.equal(guest.buildingById.get(smelter.id)?.processingActive, true, 'guest derives smelter processingActive');

  // Cancel upgrade via net command refunds full cost
  assert.equal(sim.executeNetCommand(0, 'cancelFacilityUpgrade', { buildingId: ref.id }), true);
  assert.equal(ref.upgradingTier, 0);
});
