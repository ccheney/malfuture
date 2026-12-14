import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { payForUpgrade, planSkirmishWonder, planYardUpgrade } from '../src/game/ai/buildingUpgrades.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AI_DIFFICULTIES, FACILITY_TIERS, SILO_TIER2_UPGRADE, SIM_DT, YARD_TIERS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { getWonderStageCost } from '../src/game/strategySystem.js';
import { placeNearSpawn } from './helpers.js';

test('upgrade the yard that sets the population cap, including the bonus from expansion yards', () => {
  const outpost = { id: 1, type: 'yard', team: 1, tx: 30, tz: 20, x: 64, z: 44, w: 4, h: 4, hp: 1200, maxHp: 1200 };
  const main = { ...outpost, id: 2, yardTier: 3, upgradingTier: 0 };
  const yards = [outpost, { ...outpost, id: 3 }, { ...outpost, id: 4 }, main];
  const pop = { cap: 290, maxCap: 340, used: 217, queued: 12 };
  const sim = { getPopUsage: () => pop, upgradeYard: () => true };
  const plan = () => planYardUpgrade(sim, 1, yards, false, false);
  assert.equal(plan()?.b, main);
  assert.equal(plan()?.price, YARD_TIERS[4]);
  main.upgradingTier = 4;
  assert.equal(plan(), null, 'do not also upgrade the lower-tier outpost');
  main.yardTier = 4;
  main.upgradingTier = 0;
  assert.equal(plan(), null);
});

test('parallel processor upgrades share the remaining grid power', () => {
  const refinery = {
    id: 1,
    type: 'refinery',
    team: 1,
    tx: 34,
    tz: 50,
    x: 72,
    z: 103,
    w: 4,
    h: 3,
    hp: 2000,
    maxHp: 2000,
    upgradingTier: 2,
  };
  const smelter = { ...refinery, id: 2, type: 'extractor', upgradingTier: 0 };
  const team = { credits: 2500, alloy: 500, rawScrap: 800, rawScrapCap: 1100, powerProduced: 100, powerConsumed: 80 };
  const solver = new AIEconomicSolver({ hasPrereqs: () => true, upgradeFacility: (_team, id) => id === smelter.id });
  const attempt = () => solver._tryUpgradeFacilities(team, [refinery, smelter], []);
  assert.equal(attempt(), false, '20 spare power cannot support two 15-power upgrades');
  team.powerProduced += 10;
  assert.equal(attempt(), true);
});

test('a short processing backlog can fund an upgrade without waiting on a missing resource', () => {
  const b = { id: 4, type: 'silo', team: 1, tx: 40, tz: 16, x: 82, z: 35, w: 2, h: 3, hp: 1200, maxHp: 1200 };
  const price = SILO_TIER2_UPGRADE.silo;
  const plan = [{ b, price, priority: 1, canSave: true }];
  const funds = { credits: 100, alloy: 50, alloyIncome: 0, vtxProcessRate: 25 };
  const buy = () => payForUpgrade(funds, plan, 'storage_upgrade', null, () => assert.fail('not yet affordable'));
  assert.equal(buy(), false);
  funds.alloyIncome = 5;
  assert.deepEqual(buy(), { type: 'storage_upgrade', tier: 2, credits: price.cost, alloy: price.alloyCost });
  const worker = { credits: 1050, alloy: 0 };
  assert.equal(
    payForUpgrade(funds, plan, 'storage_upgrade', worker, () => true),
    false
  );
  assert.equal(
    payForUpgrade({ ...funds, storageCap: 400 }, plan, 'storage_upgrade', null, () => true),
    false
  );
});

test('a mature Hard base builds both stores and pays for all five upgrade paths while training', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, aiFaction: 'chitin', enableAI: false });
  const team = sim.teams[1];
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  for (const type of [
    'power',
    'power',
    'power',
    'power',
    'refinery',
    'extractor',
    'factory',
    'factory',
    'droidbay',
    'radar',
    'tech',
  ]) {
    assert.ok(placeNearSpawn(sim, 1, type), type);
  }
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  for (const type of ['harvester', 'harvester', 'salvager', 'salvager', 'tank', 'tank', 'tank', 'tank']) {
    assert.ok(sim.spawnUnit(1, type, yard.x + 9, yard.z));
  }
  // Prior waves have been lost. The current wallet is empty and the army
  // remains below the old 78% yard threshold, despite steady production.
  Object.assign(sim.stats[1], { earned: 100000, alloyEarned: 25000, unitsBuilt: 110 });
  team.credits = team.alloy = 0;
  const originalUnits = new Set(sim.units.map((u) => u.id));
  const paid = new Set<string>();
  const targets = { yard: 4, refinery: 3, extractor: 3, silo: 2, alloysilo: 2 };
  const finished = () =>
    Object.entries(targets).every(([type, tier]) =>
      sim.buildings.some((b) => b.team === 1 && b.type === type && b.yardTier === tier && !b.upgradingTier)
    );
  for (let second = 0; second < 250 && !finished(); second++) {
    sim.depositCredits(1, 150);
    sim.depositAlloy(1, 55);
    sim.depositRawVtx(1, 120);
    sim.depositRawScrap(1, 30);
    solver.update(1);
    for (const b of sim.buildings) {
      if (b.team !== 1 || !b.upgradingTier) continue;
      const tier = b.upgradingTier;
      const price =
        b.type === 'yard'
          ? YARD_TIERS[tier]
          : b.type === 'silo' || b.type === 'alloysilo'
            ? SILO_TIER2_UPGRADE[b.type]
            : FACILITY_TIERS[b.type as 'refinery' | 'extractor'][tier];
      assert.equal(b.yardTier + 1, tier);
      assert.equal(b._upgradePaidCredits, price.cost);
      assert.equal(b._upgradePaidAlloy, price.alloyCost);
      paid.add(b.type + tier);
    }
    for (let tick = 0; tick < 1 / SIM_DT; tick++) sim.step(SIM_DT);
  }
  assert.ok(finished(), `completed all paths, orders seen: ${[...paid].join(', ')}`);
  for (const [type, max] of Object.entries(targets)) {
    for (let tier = 2; tier <= max; tier++) assert.ok(paid.has(type + tier), type + tier);
  }
  assert.ok(
    sim.units.some((u) => u.team === 1 && u.weapon && !originalUnits.has(u.id)),
    'continue training troops'
  );
  assert.equal(sim.getPopCap(1), YARD_TIERS[4].popCap);
  for (const type of ['silo', 'alloysilo']) {
    assert.equal(sim.buildings.filter((b) => b.team === 1 && b.type === type).length, 1);
  }
});

test('a two-core warning allows a funded Wonder race, while a running enemy clock takes priority', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, aiFaction: 'ironbloom', enableAI: false });
  const ts = sim.teams[1];
  const brain = new AIUtilityBrain(1, ts.faction, AI_DIFFICULTIES.hard);
  const goal = {
    ...brain.lastGoal,
    personality: 'turtle' as const,
    crisisStage: 'alert' as const,
    contestKind: 'relic' as const,
  };
  for (const type of [
    'power',
    'power',
    'power',
    'power',
    'power',
    'refinery',
    'extractor',
    'factory',
    'factory',
    'radar',
    'tech',
    'silo',
    'alloysilo',
  ]) {
    assert.ok(placeNearSpawn(sim, 1, type), type);
  }
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  for (let i = 0; i < 6; i++) assert.ok(sim.spawnUnit(1, 'tank', yard.x + 9, yard.z));
  const buildings = () => sim.buildings.filter((b) => b.team === 1);
  const units = sim.units.filter((u) => u.team === 1);
  const plan = (allInPush = false) => planSkirmishWonder(sim, 1, ts, buildings(), units, { ...goal, allInPush });
  Object.assign(ts, { credits: 4800, alloy: 1600 });
  assert.equal(plan(), null, 'opening budget stays with the army');
  sim.time = 1800;
  assert.equal(plan(true), null, 'mobilize for a real countdown');
  sim.mutators.wonders = false;
  assert.equal(plan(), null);
  sim.mutators.wonders = true;
  assert.equal(plan()?.tier, 1);
  const wonder = placeNearSpawn(sim, 1, 'wonder')!;
  assert.ok(wonder);
  const price = getWonderStageCost(sim, 1);
  ts.credits = price.vtx - 100;
  ts.alloy = price.alloy;
  ts.vtxProcessRate = 10;
  assert.deepEqual(plan(), { type: 'wonder', tier: 2, credits: price.vtx, alloy: price.alloy });
  ts.credits = price.vtx;
  const actions = brain.executeStrategicDecisions(sim, { myBuildings: buildings(), myUnits: units }, goal);
  assert.equal(actions.advancedWonder, wonder.id);
  assert.equal(ts.credits, 0);
  assert.equal(ts.alloy, 0);
  assert.equal(plan(), null, 'no hold without a source of alloy');
  ts.credits = price.vtx;
  ts.alloy = price.alloy;
  assert.equal(plan()?.tier, 3);
  assert.equal(plan(true), null);
});
