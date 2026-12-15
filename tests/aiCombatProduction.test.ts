import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { TILE_SIZE } from '../src/engine/math.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { assessCounters, reinforcementWindow } from '../src/game/ai/counterProduction.js';
import { AIUtilityBrain, type AIBrainState } from '../src/game/ai/utilityBrain.js';
import type { CounterIntel, RivalIntel } from '../src/game/ai/enemyIntel.js';
import { AIPerception, type AIPerceptionSnapshot, type ObservedThreats } from '../src/game/ai/perception.js';
import { AI_DIFFICULTIES, BUILDINGS, FACTION_ORDER, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

function trainingBase(difficulty: 'normal' | 'hard' | 'brutal' | 'unfair', aiFaction = 'ironbloom', advanced = true) {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 2925, aiFaction, enableAI: false });
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES[difficulty]);
  const types = ['power', 'power', 'power', 'droidbay', 'factory', 'radar'];
  if (advanced) types.push('tech', 'helipad');
  for (const type of types) {
    assert.ok(placeNearSpawn(sim, 1, type));
  }
  const buildings = sim.buildings.filter((b) => b.team === 1);
  const yard = buildings.find((b) => b.type === 'yard')!;
  const train = (type: string) => sim.spawnUnit(1, type, yard.x + 8, yard.z);
  for (let i = 0; i < 6; i++) train('harvester');
  const team = sim.teams[1];
  team.alloy = 1000;
  const choose = (
    lane: string,
    threats: Partial<ObservedThreats> = {},
    goal: AIBrainState | null = null,
    counterIntel?: CounterIntel
  ) =>
    solver.chooseNextUnit(
      lane,
      team,
      buildings,
      sim.units.filter((u) => u.team === 1),
      {
        counterIntel,
        observedThreats: { air: 0, heavy: 0, walls: 0, infantry: 0, swarm: 0, hover: 0, sleepers: 0, ...threats },
      },
      goal
    );
  return { sim, solver, team, train, choose, yard, buildings };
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

test('Hard budgets one flagship for twelve fighting vehicles and preserves a winning Core', () => {
  const { sim, team, train, choose, yard, solver } = trainingBase('hard');
  sim.time = 900;
  Object.assign(team, {
    storageCap: 20000,
    alloyStorageCap: 5000,
    credits: 12000,
    alloy: 3400,
    vtxProcessRate: 80,
    alloyIncome: 25,
  });
  const initial = sim.units.filter((u) => u.team === 1 && u.weapon && u.category === 'vehicle').length;
  for (let i = initial; i < 11; i++) train('tank');
  train('logistics');
  train('logistics');
  train('droid');
  const core = sim.relics.relics[0];
  Object.assign(core, { socketTeam: 1, socketBuildingId: yard.id });
  assert.notEqual(choose('vehicle'), 'leviathan', 'infantry, workers and support do not count toward the escort');
  train('tank');
  const clock = sim.relics.ascendance!;
  Object.assign(clock, { active: true, team: 1, alliance: team.allianceTeam });
  assert.notEqual(choose('vehicle'), 'leviathan');
  clock.active = false;
  core.socketBuildingId = null;
  assert.notEqual(choose('vehicle'), 'leviathan');
  core.socketBuildingId = yard.id;
  // With room for an entire second column, build out the firing line before committing a Core.
  yard.yardTier = 4;
  assert.notEqual(choose('vehicle'), 'leviathan');
  yard.yardTier = 1;
  // Move inside the fourteen-tank threshold with the current roster's actual population.
  for (let i = 0; i < 4; i++) train('droid');
  team.credits = 11000;
  assert.equal(choose('vehicle'), null);
  assert.equal(choose('droid'), null);
  team.credits = 12000;
  const { cap, used } = sim.getPopUsage(1);
  const scout = train('scout')!;
  scout.popCost = cap - used;
  assert.equal(sim.getPopUsage(1).used, cap);
  assert.equal(choose('vehicle'), 'leviathan');
  assert.ok(sim.queueProduction(1, 'vehicle', 'leviathan'));
  Object.assign(team, { credits: 20000, alloy: 5000 });
  Object.assign(sim.relics.relics[1], { socketTeam: 1, socketBuildingId: yard.id });
  assert.notEqual(choose('vehicle'), 'leviathan', 'respect a paid command order');
  clock.active = true;
  solver.update(1);
  assert.ok(
    !team.queues.vehicle.some((q) => q.type === 'leviathan'),
    'a new Ascendance clock preserves the winning socket'
  );
});

test('AI budgets the sealed command reactor only in Core-free matches', () => {
  const { sim, team, train, choose } = trainingBase('brutal');
  sim.time = 900;
  sim.mutators.relics = false;
  for (let i = 0; i < 12; i++) train('tank');
  train('logistics');
  train('logistics');
  Object.assign(team, { credits: 12000, alloy: 3400, storageCap: 20000, alloyStorageCap: 5000 });
  assert.notEqual(choose('vehicle'), 'leviathan');
  Object.assign(team, { credits: 16000, alloy: 4500 });
  assert.equal(choose('vehicle'), 'leviathan');
});

test('all factions scale from a first rig to four, count paid orders and stop at eight', () => {
  for (const faction of FACTION_ORDER) {
    const { sim, team, train, choose } = trainingBase('hard', faction);
    Object.assign(team, { credits: 20000, alloy: 7000, alloyIncome: 10 });
    const initial = sim.units.filter((u) => u.team === 1 && u.weapon).length;
    for (let i = initial; i < 4; i++) train('tank');
    assert.equal(choose('vehicle'), 'logistics', faction);
    assert.ok(sim.queueProduction(1, 'vehicle', 'logistics'));
    assert.notEqual(choose('vehicle'), 'logistics', 'an order in progress counts');
    for (let i = 0; i < 4; i++) train('droid');
    for (let i = 1; i < 4; i++) {
      assert.equal(choose('vehicle'), 'logistics', faction);
      train('logistics');
    }
    assert.notEqual(choose('vehicle'), 'logistics');
    for (let i = 0; i < 16; i++) train('rocket');
    for (let i = 4; i < 8; i++) {
      assert.equal(choose('vehicle'), 'logistics', faction);
      train('logistics');
    }
    assert.notEqual(choose('vehicle'), 'logistics');
    const rig = sim.units.find((u) => u.team === 1 && u.type === 'logistics')!;
    sim.damageUnit(rig, 50000);
    sim._cleanupDead();
    assert.equal(choose('vehicle'), 'logistics', 'replace a loss');
  }
});

test('a rollout between perception scans cannot trigger a ninth rig order', () => {
  const { sim, solver, team, train, buildings } = trainingBase('brutal', 'rustborn');
  Object.assign(team, { credits: 18000, alloy: 6500 });
  for (let i = 0; i < 19; i++) train('droid');
  for (let i = 0; i < 7; i++) train('logistics');
  const myUnits = sim.units.filter((u) => u.team === 1);
  assert.ok(sim.queueProduction(1, 'vehicle', 'logistics'));
  sim._updateProduction(60);
  assert.equal(team.queues.vehicle.length, 0);
  assert.equal(sim.units.filter((u) => u.type === 'logistics' && u.team === 1).length, 8);
  solver.update(1, { time: sim.time, myUnits, myBuildings: buildings });
  assert.ok(!team.queues.vehicle.some((q) => q.type === 'logistics'));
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
  for (const type of ['railgun', 'siege', 'swarmer', 'gunship', 'logistics']) {
    assert.ok(types.includes(type), `missing ${type} in ${types.join(', ')}`);
  }
  assert.ok(!types.includes('leviathan'), 'no banked Core');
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

function scouting(threat: Partial<ObservedThreats>, extra: Partial<RivalIntel> = {}): CounterIntel {
  const pressure = { air: 0, heavy: 0, walls: 0, infantry: 0, swarm: 0, hover: 0, sleepers: 0, ...threat };
  const rival: RivalIntel = {
    team: 0,
    faction: 'rustborn',
    lastSeen: 0,
    priority: 1,
    antiAir: 0,
    fortifications: 0,
    harassment: 0,
    pressure,
    defense: pressure,
    ...extra,
  };
  return { pressure, defense: rival.defense, focusTeam: rival.team, rivals: new Map([[rival.team, rival]]) };
}

test('old building damage does not block an established column from replacing repair rigs', () => {
  const { team, train, choose, yard } = trainingBase('hard');
  yard.hp = yard.maxHp * 0.6;
  for (let i = 0; i < 8; i++) train('tank');
  Object.assign(team, { credits: 5000, alloy: 1000 });
  assert.equal(choose('vehicle'), 'logistics');
  const air = scouting({ air: 3 });
  assert.notEqual(choose('vehicle', {}, null, air), 'logistics');
  assert.equal(choose('droid', {}, null, air), 'rocket');
  team.alloy = UNITS.logistics.alloyCost!;
  assert.notEqual(choose('vehicle'), 'logistics', 'keep enough Alloy for a repair flight');
});

test('each faction counters screened artillery on the ground and answers mass aircraft even on a tight budget', () => {
  const column = scouting({ heavy: 12, siege: 8 }, { antiAir: 5 });
  const wing = scouting({ air: 16 }, { faction: 'aurelia' });
  const harassment = scouting({ infantry: 2 }, { faction: 'chitin', harassment: 0.6 });
  for (const faction of FACTION_ORDER) {
    const { sim, team, train, choose } = trainingBase('hard', faction);
    for (let i = 0; i < 3; i++) train('tank');
    team.credits = 4000;
    team.alloy = 1600;
    assert.ok(['railgun', 'skimmer'].includes(choose('vehicle', { air: 20 }, null, column)!), faction);
    assert.equal(choose('helipad', { air: 20 }, null, column), null, 'avoid massed air defenses');
    assert.equal(choose('vehicle', {}, null, harassment), 'flamer', faction);
    assert.equal(choose('helipad', {}, null, wing), 'interceptor', faction);
    team.credits = sim.getEffectiveCost(1, UNITS.rocket.cost, 'unit');
    team.alloy = sim.getEffectiveCost(1, UNITS.rocket.alloyCost!, 'unit');
    assert.equal(choose('droid', {}, null, wing), 'rocket');
    assert.ok(sim.queueProduction(1, 'droid', 'rocket'));
    assert.equal(team.credits + team.alloy, 0);
  }
});

test('a clock changes the mix from a protected siege line to fast aircraft that can still arrive', () => {
  const { team, choose, train, yard } = trainingBase('brutal');
  for (let i = 0; i < 3; i++) train('tank');
  const goal: AIBrainState = {
    ...new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.brutal).lastGoal,
    contestKind: 'wonder',
    allInPush: true,
    crisisStage: 'mobilize',
    crisisTimeLeft: 150,
    crisisTargetPos: { x: yard.x - 190, z: yard.z },
  };
  const defended = scouting({}, { fortifications: 6, antiAir: 5 });
  team.credits = UNITS.siege.cost;
  assert.equal(choose('vehicle', {}, goal, defended), 'siege');
  assert.equal(choose('helipad', {}, goal, defended), null);
  goal.crisisTimeLeft = 45;
  goal.crisisStage = 'desperation';
  goal.crisisTargetPos = { x: yard.x - 230, z: yard.z };
  assert.equal(choose('helipad', {}, goal, defended), 'gunship', 'fly when the armor cannot arrive in time');
  const exposed = scouting({}, { fortifications: 5 });
  assert.equal(choose('helipad', {}, goal, exposed), 'gunship');
  assert.notEqual(choose('vehicle', {}, goal, exposed), 'siege');
});

function wonderAssault(seconds: number): AIBrainState {
  return {
    ...new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.hard).lastGoal,
    contestKind: 'wonder',
    allInPush: true,
    crisisStage: 'mobilize',
    crisisTimeLeft: seconds,
    crisisTargetPos: { x: 300, z: 200 },
  };
}

test('reinforcement estimates use the next online trainer and only orders ahead on its lane', () => {
  const { sim, team, buildings } = trainingBase('hard');
  const goal = wonderAssault(50);
  const mission = assessCounters(sim, 1, null, goal, true);
  const trainers = buildings.map((b) => ({ ...b, x: 40, z: 200 }));
  const factory = trainers.find((b) => b.type === 'factory')!;
  const forward = { ...factory, id: 999, x: 275 };
  trainers.push(forward);
  const window = () => reinforcementWindow(mission, team, trainers)!;
  assert.ok(window()(UNITS.tank) < 0, 'the nearest exit is not necessarily next');
  assert.ok(window()(UNITS.gunship) > 0);
  assert.ok(window()(UNITS.engineer) < 0);
  team.credits = 5000;
  assert.ok(sim.queueProduction(1, 'vehicle', 'gunship'));
  assert.ok(window()(UNITS.tank) < 0, 'air orders leave the factory rotation alone');
  assert.ok(window()(UNITS.gunship) < 0, 'the first gunship occupies the pad');
  assert.ok(sim.queueProduction(1, 'vehicle', 'tank'));
  assert.ok(window()(UNITS.tank) > 0, 'the next tank rolls out of the forward factory');
  team._trainerRoundRobin = { factory: 1 };
  assert.ok(window()(UNITS.tank) < 0, 'account for the current rotation as well as pending work');
  team.queues.vehicle.length = 0;
  assert.ok(window()(UNITS.tank) > 0);
  const sabotaged = reinforcementWindow(mission, team, trainers, { isBuildingSabotaged: (id) => id === forward.id });
  assert.ok(sabotaged!(UNITS.tank) < 0);
  forward.poweredOff = true;
  assert.ok(window()(UNITS.tank) < 0);
  assert.equal(reinforcementWindow(mission, team, []), undefined);
  assert.equal(reinforcementWindow({ ...mission, target: null }, team, trainers), undefined);
});

test('air missions count scouted defenses along the approach and disregard remote batteries', () => {
  const { sim, team, solver, buildings, train } = trainingBase('hard');
  team.credits = 6000;
  team.alloy = 1600;
  for (let i = 0; i < 3; i++) train('tank');
  const goal = wonderAssault(155);
  const myBuildings = buildings.map((b) => ({ ...b, x: 40, z: 200 }));
  const units = sim.units.filter((u) => u.team === 1);
  const snap: Partial<AIPerceptionSnapshot> = {
    myBuildings,
    counterIntel: scouting({}, { antiAir: 5 }),
    knownEnemyBuildings: new Map(),
  };
  const pick = () => solver.chooseNextUnit('helipad', team, myBuildings, units, snap, goal);
  assert.equal(pick(), null, 'retain the broad warning without known positions');
  for (let id = 1; id <= 3; id++) {
    snap.knownEnemyBuildings!.set(id, {
      id,
      team: 0,
      type: 'sam',
      x: 80 + 40 * id,
      z: 320,
      tx: 40 + 20 * id,
      tz: 160,
      w: 2,
      h: 2,
      lastSeen: 0,
      hpEst: 100,
      maxHp: 100,
      isDefense: true,
      isProduction: false,
      isYard: false,
    });
  }
  assert.equal(pick(), 'gunship');
  assert.equal(assessCounters(sim, 1, snap, null, true).antiAir, 5, 'ordinary combat keeps the rival estimate');
  for (const sam of snap.knownEnemyBuildings!.values()) sam.z = 202;
  assert.equal(pick(), null, 'the route crosses three live batteries far from the objective');
  myBuildings.push({ ...myBuildings.find((b) => b.type === 'helipad')!, x: 270, id: 999 });
  team._trainerRoundRobin = { helipad: 1 };
  assert.equal(pick(), 'gunship', 'the forward pad avoids the observed batteries');
  team._trainerRoundRobin.helipad = 0;
  snap.knownEnemyBuildings!.get(1)!.poweredOff = true;
  assert.equal(pick(), 'gunship');
});

test('unreachable infantry orders yield to the deadline unless the base needs immediate cover', () => {
  const { team, choose, train, yard } = trainingBase('hard');
  train('tank');
  const goal = wonderAssault(15);
  goal.crisisTargetPos = { x: yard.x - 230, z: yard.z };
  team.credits = 450;
  assert.equal(choose('droid', {}, goal), null);
  assert.equal(choose('droid', {}, goal, scouting({ air: 4 })), 'rocket');
});

test('a long core countdown can fund a lab but a short clock leaves the cash for field units', () => {
  const { sim, solver, team, train, buildings, yard } = trainingBase('unfair', 'ironbloom', false);
  for (let i = 0; i < 4; i++) train('tank');
  const goal: AIBrainState = {
    ...new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES.unfair).lastGoal,
    contestKind: 'relic',
    allInPush: true,
    crisisStage: 'mobilize',
    crisisTimeLeft: 170,
    crisisTargetPos: { x: yard.x - 130, z: yard.z },
  };
  const snap = { counterIntel: scouting({ walls: 8 }, { antiAir: 4 }), knownScrapFields: [] };
  Object.assign(team, { credits: 1650, alloy: 550, vtxProcessRate: 80, alloyIncome: 25 });
  const units = sim.units.filter((u) => u.team === 1);
  const plan = () => solver.chooseNextBuilding(team, buildings, units, snap, null, goal);
  assert.equal(plan()?.type, 'tech');
  solver.update(1, snap, null, goal);
  assert.equal(solver._savingForBuilding?.type, 'tech');
  assert.equal(team.queues.droid.length + team.queues.vehicle.length, 0);
  goal.crisisTimeLeft = 35;
  assert.notEqual(plan()?.type, 'tech');
  solver.update(1, snap, null, goal);
  assert.equal(solver._savingForBuilding, null);
  assert.ok(team.queues.droid.length + team.queues.vehicle.length > 0);
});

test('air defense protects the winning Wonder and falls back to power or a cheaper dual-purpose turret', () => {
  const { sim, solver, team, buildings } = trainingBase('brutal');
  const wonder = placeNearSpawn(sim, 1, 'wonder', { free: true, instant: true }, 14, 2)!;
  buildings.push(wonder);
  Object.assign(sim.strategy.wonderVictory!, { active: true, team: 1, buildingId: wonder.id, timeLeft: 130 });
  const snap = { counterIntel: scouting({ air: 12 }), knownScrapFields: [] };
  const plan = () =>
    solver.chooseNextBuilding(
      team,
      buildings,
      sim.units.filter((u) => u.team === 1),
      snap
    );
  Object.assign(team, { credits: 3000, alloy: 1000, powerProduced: 500, powerConsumed: 180, lowPower: false });
  const sam = plan();
  assert.equal(sam?.type, 'sam');
  const noFoundry = buildings.filter((b) => b.type !== 'factory');
  assert.equal(
    solver.chooseNextBuilding(
      team,
      noFoundry,
      sim.units.filter((u) => u.team === 1),
      snap
    )?.type,
    'sam'
  );
  assert.ok(sam?.spot);
  const b = BUILDINGS.sam;
  assert.ok(
    Math.hypot((sam.spot.tx + b.w / 2) * TILE_SIZE - wonder.x, (sam.spot.tz + b.h / 2) * TILE_SIZE - wonder.z) <=
      b.weapon!.range
  );
  team.powerProduced = team.powerConsumed;
  assert.equal(plan()?.type, 'power');
  Object.assign(team, { powerProduced: 500, credits: 580, alloy: 120, alloyIncome: 0, vtxProcessRate: 0 });
  assert.equal(plan()?.type, 'turret');
});

test('on a public 220-second timer, Normal and Hard fund an assault before the final alarm', () => {
  for (const difficulty of ['normal', 'hard'] as const) {
    const { sim, solver, team, yard } = trainingBase(difficulty);
    const goal: AIBrainState = {
      ...new AIUtilityBrain(1, 'ironbloom', AI_DIFFICULTIES[difficulty]).lastGoal,
      contestKind: 'wonder',
      crisisStage: 'alert',
      crisisTimeLeft: 220,
      crisisTargetPos: { x: yard.x - 140, z: yard.z },
    };
    const snap = { counterIntel: scouting({}, { fortifications: 5, antiAir: 1 }), knownScrapFields: [] };
    Object.assign(team, { credits: 0, alloy: 0, vtxProcessRate: 90, alloyIncome: 24 });
    const counts = (type: string) => sim.units.filter((u) => u.team === 1 && u.type === type).length;
    for (let t = 0; t < 160; t++) {
      goal.crisisTimeLeft = 220 - t;
      if (t >= 40) goal.crisisStage = 'mobilize';
      sim.depositCredits(1, 90);
      sim.depositAlloy(1, 24);
      solver.update(1, snap, null, goal);
      sim.time++;
      sim._updateProduction(1);
      if (t === 39) assert.ok(counts('tank') + counts('siege') + counts('gunship') > 0, 'mobilize before 180 seconds');
    }
    const result = sim.units
      .filter((u) => u.team === 1)
      .map((u) => u.type)
      .join(', ');
    assert.ok(counts('siege') >= 2 && counts('tank') >= 2 && counts('gunship') >= 1, result);
    assert.ok(counts('droid') <= 5, result);
  }
});

test('an early warning at a 1,000-credit start keeps smelter savings when a guard remains', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 14951,
    aiFaction: 'rustborn',
    startingCredits: 1000,
    enableAI: false,
  });
  const solver = new AIEconomicSolver(sim, 1, AI_DIFFICULTIES.hard);
  const team = sim.teams[1];
  solver.update(1);
  assert.equal(team.credits, 1000 - BUILDINGS.power.cost);
  sim._updateBuildings(10);
  const goal = new AIUtilityBrain(1, team.faction, AI_DIFFICULTIES.hard).lastGoal;
  goal.shouldDefend = true;
  goal.readyCombatCount = 1;
  solver.update(1, { underAttack: true, fog: sim.updateTeamFog(1) }, null, goal);
  assert.equal(solver._savingForBuilding?.type, 'extractor');
  assert.equal(team.credits, 1000 - BUILDINGS.power.cost);
});

test('Brutal funds one Sapper for the last scouted vault when live troops can escort it', () => {
  const { sim, solver, team, train, yard } = trainingBase('brutal');
  const enemy = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  assert.ok(placeNearSpawn(sim, 1, 'extractor'));
  train('salvager');
  train('tank');
  train('tank');
  sim.step(SIM_DT); // Publish the board's core count.
  const cores = sim.relics.relics;
  assert.ok(cores.length >= 3);
  for (let i = 0; i < cores.length; i++) {
    const vault = i === 0 ? enemy : yard;
    Object.assign(cores[i], {
      x: vault.x,
      z: vault.z,
      socketTeam: vault.team,
      socketBuildingId: vault.id,
      exposed: true,
    });
  }
  const perception = new AIPerception(sim, 1, AI_DIFFICULTIES.brutal);
  Object.assign(team, { credits: 500, alloy: 160, vtxProcessRate: 45, alloyIncome: 12 });
  const pick = (
    intel: Partial<AIPerceptionSnapshot>,
    units: AIPerceptionSnapshot['myUnits'] = sim.units.filter((u) => u.team === 1)
  ) =>
    solver.chooseNextUnit(
      'droid',
      team,
      sim.buildings.filter((b) => b.team === 1),
      units,
      intel
    );
  assert.ok(sim.spawnUnit(1, 'scout', enemy.x + 8, enemy.z));
  const seen = perception.perceive(true)!;
  assert.ok(seen.knownEnemyBuildings.has(enemy.id));
  assert.notEqual(
    pick({ ...seen, knownEnemyBuildings: new Map() }),
    'engineer',
    'a ping alone cannot identify a vault'
  );
  assert.notEqual(
    pick(
      seen,
      seen.myUnits.filter((u) => !u.weapon)
    ),
    'engineer',
    'no escort'
  );
  assert.notEqual(
    pick(
      seen,
      seen.myUnits.filter((u) => u.type !== 'harvester')
    ),
    'engineer',
    'worker losses'
  );
  assert.equal(pick({ ...seen, counterIntel: scouting({ air: 6 }) }), 'rocket', 'cover an imminent air raid first');
  assert.equal(pick(seen), 'engineer');
  team.credits = 350;
  solver.update(1, seen);
  assert.equal(team.credits, 350, 'the next delivery can fund the mission');
  sim.depositCredits(1, 150);
  solver.update(1, seen);
  assert.deepEqual(
    team.queues.droid.map((q) => q.type),
    ['engineer']
  );
  assert.equal(team.alloy + team.credits, 0);
  sim.depositCredits(1, 2000);
  sim.depositAlloy(1, 600);
  assert.notEqual(pick(seen), 'engineer', 'count the paid order');
  sim._updateProduction(15);
  assert.ok(sim.units.some((u) => u.team === 1 && u.type === 'engineer'));
  assert.notEqual(pick(seen), 'engineer', 'count the finished Sapper');
});
