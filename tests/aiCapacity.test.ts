import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AI_DIFFICULTIES, UNITS } from '../src/game/config.js';
import { placeNearSpawn } from './helpers.js';
import { must } from './simBatchHelpers.js';
import { capacityYardTarget } from '../src/game/ai/buildingUpgrades.js';

function lateBase() {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 31781, aiFaction: 'ironbloom', enableAI: false });
  const team = sim.teams[1];
  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === 1));
  for (const kind of ['power', 'power', 'power', 'factory', 'droidbay', 'refinery', 'extractor', 'radar', 'tech'])
    assert.ok(placeNearSpawn(sim, 1, kind), kind);
  yard.yardTier = 4;
  sim.time = 900;
  const soldier = (type: string) => must(sim.spawnUnit(1, type, yard.x + 8, yard.z + 9));
  for (const type of ['harvester', 'harvester', 'harvester', 'salvager', 'salvager']) soldier(type);
  for (let i = 0; i < 16; i++) soldier('tank');
  team.credits = 20000;
  team.alloy = 7000;
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  const choose = (lane = 'vehicle') =>
    solver.chooseNextUnit(
      lane,
      team,
      sim.buildings.filter((b) => b.team === 1),
      sim.units.filter((u) => u.team === 1),
      null,
      null
    );
  return { sim, team, yard, solver, choose, soldier };
}
test('a Tier 4 commander pays once for each missing Yard, including after a loss', () => {
  const { sim, team, yard, solver, choose, soldier } = lateBase();
  assert.equal(sim.getPopCap(1), 280);
  assert.equal(choose(), 'mcv');
  const before = team.credits;
  solver.update(1);
  assert.equal(team.queues.vehicle[0]?.type, 'mcv');
  assert.ok(team.credits <= before - UNITS.mcv.cost);
  assert.notEqual(choose(), 'mcv', 'no second pending order');
  assert.ok(sim.cancelProduction(1, 'vehicle', 0));
  const moving = soldier('mcv');
  assert.notEqual(choose(), 'mcv', 'an MCV in transit reserves its site');
  sim.killUnit(moving);
  const second = must(placeNearSpawn(sim, 1, 'yard'));
  assert.equal(sim.getPopCap(1), 310);
  assert.equal(choose(), 'mcv');
  const third = must(placeNearSpawn(sim, 1, 'yard'));
  assert.equal(sim.getPopCap(1), 340);
  assert.notEqual(choose(), 'mcv');
  for (let i = 0; i < 70; i++) soldier('tank');
  for (let i = 0; i < 15; i++) soldier('logistics');
  assert.ok(UNITS[must(choose())].weapon, 'tier 4 can train combat units beyond the early headcount ceiling');
  assert.equal(yard.yardTier, 4);
  assert.equal(second.yardTier, 1);
  sim.damageBuilding(third, third.maxHp * 3);
  assert.equal(sim.getPopCap(1), 310);
  assert.equal(choose(), 'mcv');
});
test('a late army leaves a slot for a paid MCV across production queues without a cap exemption', () => {
  const { sim, team, choose, soldier } = lateBase();
  const u = soldier('tank');
  const usage = sim.getPopUsage(1);
  u.popCost = UNITS.tank.popCost + usage.cap - usage.used - UNITS.mcv.popCost;
  team.credits = 200;
  team.alloy = 0;
  assert.equal(sim.canQueueProduction(1, 'droid', 'droid'), true);
  assert.equal(choose('droid'), null);
  assert.equal(sim.isMcvPopCapExempt(1, 'mcv'), false);
  team.credits = UNITS.mcv.cost;
  team.alloy = UNITS.mcv.alloyCost;
  assert.equal(choose(), 'mcv');
  assert.ok(sim.queueProduction(1, 'vehicle', 'mcv'));
  assert.equal(sim.getPopUsage(1).queued, 1);
  assert.equal(sim.canQueueProduction(1, 'droid', 'droid'), false);
});
test('a friendly countdown releases the Yard reserve and leaves the Factory free for defenses', () => {
  const { sim, team, solver, choose } = lateBase();
  Object.assign(must(sim.relics.ascendance), { active: true, team: 1, timeLeft: 120 });
  solver.update(1);
  assert.notEqual(solver._savingForYard?.type, 'mcv');
  assert.equal(
    team.queues.vehicle.some((q) => q.type === 'mcv'),
    false
  );
  assert.notEqual(choose(), 'mcv');
});

test('population expansion honors Nomadic limits', () => {
  assert.equal(capacityYardTarget({ gameMode: 'skirmish' }), 3);
  assert.equal(
    capacityYardTarget({ gameMode: 'nomadic_mcv', nomadic: { active: true, config: { maxYardCount: 1 } } }),
    1
  );
  assert.equal(
    capacityYardTarget({ gameMode: 'nomadic_mcv', nomadic: { active: true, config: { maxYardCount: 2 } } }),
    2
  );
});

test('a stocked Hard AI buys and deploys both expansion yards without scripted orders', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 917,
    enableAI: true,
    aiFaction: 'ironbloom',
    difficulty: 'hard',
    mutators: { relics: false, caches: 'off', disasters: 'off' },
  });
  const yard = must(sim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  yard.yardTier = 4;
  sim.time = 900;
  for (const type of [
    'power',
    'power',
    'power',
    'power',
    'power',
    'factory',
    'factory',
    'refinery',
    'extractor',
    'tech',
    'silo',
    'silo',
    'silo',
    'alloysilo',
    'radar',
    'droidbay',
  ])
    placeNearSpawn(sim, 1, type);
  for (const type of [
    'harvester',
    'harvester',
    'harvester',
    'harvester',
    'salvager',
    'salvager',
    ...Array<string>(12).fill('tank'),
  ])
    sim.spawnUnit(1, type, yard.x + 8, yard.z + 6);
  sim.recalculateEconomy();
  const team = sim.teams[1];
  team.credits = team.storageCap;
  team.alloy = team.alloyStorageCap;
  const caps = [sim.getPopCap(1)];
  let orders = 0;
  const queue = sim.queueProduction.bind(sim);
  sim.queueProduction = (side, lane, kind) => {
    const paid = queue(side, lane, kind);
    if (paid && side === 1 && kind === 'mcv') orders++;
    return paid;
  };
  for (let i = 0; i < 3600 && !sim.gameOver && caps.at(-1) !== 340; i++) {
    sim.step();
    if (sim.getPopCap(1) !== caps.at(-1)) caps.push(sim.getPopCap(1));
  }
  assert.deepEqual(caps, [280, 310, 340]);
  assert.equal(orders, 2);
});
