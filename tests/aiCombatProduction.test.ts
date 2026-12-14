import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIUtilityBrain, type AIBrainState } from '../src/game/ai/utilityBrain.js';
import type { ObservedThreats } from '../src/game/ai/perception.js';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

function trainingBase(difficulty: 'hard' | 'brutal') {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 2925, aiFaction: 'ironbloom', enableAI: false });
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES[difficulty]);
  for (const type of ['power', 'power', 'power', 'droidbay', 'factory', 'radar', 'tech', 'helipad']) {
    assert.ok(placeNearSpawn(sim, 1, type));
  }
  const buildings = sim.buildings.filter((b) => b.team === 1);
  const yard = buildings.find((b) => b.type === 'yard')!;
  const train = (type: string) => sim.spawnUnit(1, type, yard.x + 8, yard.z);
  for (let i = 0; i < 6; i++) train('harvester');
  const team = sim.teams[1];
  team.alloy = 1000;
  const choose = (lane: string, threats: Partial<ObservedThreats> = {}, goal: AIBrainState | null = null) =>
    solver.chooseNextUnit(
      lane,
      team,
      buildings,
      sim.units.filter((u) => u.team === 1),
      {
        observedThreats: { air: 0, heavy: 0, walls: 0, infantry: 0, swarm: 0, hover: 0, sleepers: 0, ...threats },
      },
      goal
    );
  return { sim, solver, team, train, choose, yard };
}

test('Hard saves through cheaper purchases and reserves only what can be produced', () => {
  const { team, train, choose } = trainingBase('hard');
  team.credits = 700;
  assert.equal(choose('droid'), null);
  assert.equal(choose('vehicle'), null);
  team.credits = UNITS.tank.cost;
  assert.equal(choose('vehicle'), 'tank');
  for (let i = 0; i < 3; i++) train('tank');
  const armor = { heavy: 20 };
  team.credits = 1300;
  assert.equal(choose('vehicle', armor), null);
  assert.equal(choose('helipad', armor), null);
  assert.equal(choose('droid', armor), null);
  team.credits = UNITS.railgun.cost;
  assert.equal(choose('vehicle', armor), 'railgun');
  assert.equal(choose('vehicle', { walls: 10 }), 'siege');
  assert.equal(choose('helipad', { air: 8 }), 'interceptor');
  team.alloy = 0;
  team.alloyIncome = 0.5;
  assert.equal(choose('droid', armor), 'droid', 'a dry smelter should not freeze all production');
  for (let i = 0; i < 3; i++) train('droid');
  assert.equal(choose('droid'), 'droid', 'surplus credits can finish a wave while waiting on alloy');
  for (let i = 0; i < 4; i++) train('droid');
  assert.equal(choose('droid'), null, 'one wave is enough until the foundry can supply more armor');
});

test('an established Hard column can save for a command vehicle despite competing reinforcements', () => {
  const { sim, team, train, choose } = trainingBase('hard');
  sim.time = 900;
  for (const type of ['tank', 'tank', 'siege', 'railgun', 'rocket', 'rocket', 'droid', 'droid']) train(type);
  team.credits = 2000;
  assert.equal(choose('vehicle', { heavy: 6 }), null);
  assert.equal(choose('droid', { heavy: 6 }), null);
  team.credits = UNITS.leviathan.cost;
  assert.equal(choose('vehicle', { heavy: 6 }), 'leviathan');
  assert.ok(sim.queueProduction(1, 'vehicle', 'leviathan'));
  team.credits = 4000;
  team.alloy = 900;
  assert.notEqual(choose('vehicle', { heavy: 6 }), 'leviathan');
});

test('a long Wonder clock still calls for siege vehicles before the last emergency wave', () => {
  const { sim, team, train, choose } = trainingBase('brutal');
  sim.time = 1700;
  for (let i = 0; i < 3; i++) train('tank');
  const goal: AIBrainState = {
    ...new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.brutal).lastGoal,
    allInPush: true,
    contestKind: 'wonder',
    crisisStage: 'mobilize',
    crisisTimeLeft: 152,
  };
  const defenses = { walls: 12 };
  team.credits = 650;
  assert.equal(choose('droid', defenses, goal), null);
  team.credits = UNITS.siege.cost;
  assert.equal(choose('vehicle', defenses, goal), 'siege');
  team.credits = 650;
  goal.crisisStage = 'desperation';
  goal.crisisTimeLeft = 40;
  assert.ok(choose('droid', defenses, goal), 'do not hold the last available reinforcements');
});

function trainArmy(difficulty: 'hard' | 'brutal', heavy: number) {
  const { sim, team, choose } = trainingBase(difficulty);
  sim.time = 360;
  team.credits = team.alloy = 0;
  team.alloyIncome = 22;
  // Small deposits are individually below the price of even the cheapest droid.
  // Run actual orders and training without unrelated construction or combat.
  for (let second = 0; second < 360; second++) {
    team.credits = Math.min(team.storageCap, team.credits + 65);
    team.alloy = Math.min(team.alloyStorageCap, team.alloy + team.alloyIncome);
    for (const lane of ['vehicle', 'helipad', 'droid']) {
      const unit = choose(lane, { heavy });
      if (unit) assert.ok(sim.queueProduction(1, lane === 'droid' ? lane : 'vehicle', unit));
    }
    sim.time++;
    sim._updateProduction(1);
  }
  return sim.units.filter((u) => u.team === 1).map((u) => u.type);
}

test('Brutal builds combined arms from incremental income with competing queues', () => {
  const types = trainArmy('brutal', 0);
  assert.ok(types.filter((type) => type === 'tank').length >= 4);
  for (const type of ['railgun', 'siege', 'swarmer', 'gunship', 'leviathan']) {
    assert.ok(types.includes(type), `missing ${type} in ${types.join(', ')}`);
  }
  assert.equal(types.filter((type) => type === 'leviathan').length, 1, 'count an order while it is training');
});

test('Hard responds to an observed tank mass with more tank destroyers behind an escort', () => {
  const neutral = trainArmy('hard', 0);
  const counter = trainArmy('hard', 20);
  const railguns = (types: string[]) => types.filter((t) => t === 'railgun').length;
  assert.ok(railguns(counter) > railguns(neutral));
  assert.ok(counter.filter((t) => t === 'tank').length >= 3);
});

test('AI recovers a destroyed yard even with two held orders in the foundry', () => {
  const { sim, solver, team, yard } = trainingBase('hard');
  team.credits = 6000;
  assert.ok(sim.queueProduction(1, 'vehicle', 'tank'));
  assert.ok(sim.queueProduction(1, 'vehicle', 'tank'));
  sim.damageBuilding(yard, yard.maxHp * 2);
  sim.step(SIM_DT);
  assert.equal(sim.getPopCap(1), 0);
  const before = team.credits;
  solver.update(1);
  assert.equal(team.credits, before - sim.getEffectiveCost(1, UNITS.mcv.cost, 'unit'));
  solver.update(1);
  assert.deepEqual(
    team.queues.vehicle.map((q) => q.type),
    ['tank', 'tank', 'mcv']
  );
  sim._updateProduction(UNITS.mcv.buildTime * 3);
  assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'mcv').length, 1);
  assert.ok(sim.enableAIForTeam(1, 'hard'));
  for (let i = 0; i < 60 / SIM_DT && sim.getPopCap(1) === 0; i++) sim.step(SIM_DT);
  assert.ok(sim.getPopCap(1) > 0, 'the AI deploys the replacement yard');
});
