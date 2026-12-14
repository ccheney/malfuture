import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { createIdleCrisisState, type AICrisisState } from '../src/game/ai/crisisResponse.js';
import { AIEconomicSolver } from '../src/game/ai/economicSolver.js';
import { AIPerception, type AISimulationLike, type AIUnitState } from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AIUtilityBrain, type AIBrainState } from '../src/game/ai/utilityBrain.js';
import { sendWonderSapper, wonderAssault } from '../src/game/ai/wonderCapture.js';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';

function targetClock(id: number, x: number, z: number): AICrisisState {
  return {
    ...createIdleCrisisState(),
    kind: 'wonder',
    stage: 'mobilize',
    enemyTeam: 0,
    targetBuildingId: id,
    targetPos: { x, z },
    timeLeft: 156,
  };
}

function raid() {
  const site = { team: 0, id: 44, type: 'wonder', hp: 7500, maxHp: 7500, x: 210, z: 55 };
  const clock = { team: 0, active: true, buildingId: site.id, timeLeft: 156 };
  const objective = targetClock(site.id, site.x, site.z);
  const units: AIUnitState[] = Array.from({ length: 6 }, (_, i) => ({
    id: i + 1,
    team: 1,
    type: i < 2 ? 'engineer' : 'tank',
    state: 'IDLE',
    hp: 500,
    maxHp: 500,
    x: 35 - i,
    z: 55,
    weapon: i < 2 ? null : UNITS.tank.weapon,
  }));
  const engineers = units.slice(0, 2),
    escorts = units.slice(2);
  const moves: number[] = [],
    targets: number[] = [],
    stopped: number[] = [];
  const us = { allianceTeam: 2 };
  const sim: AISimulationLike = {
    gameMode: 'skirmish',
    strategy: { wonderVictory: clock },
    teams: [{ allianceTeam: 1 }, us],
    issueMove(ids, x, z) {
      moves.push(x);
      Object.assign(units[ids[0] - 1], { state: 'MOVING', moveGoal: { x, z } });
    },
    issueEngineerAction(ids, id) {
      assert.equal(id, site.id);
      targets.push(...ids);
      Object.assign(units[ids[0] - 1], { state: 'ENGINEER_ACTION', engineerTargetId: id });
      return true;
    },
    executeNetCommand(_team, cmd, payload) {
      assert.equal(cmd, 'stop');
      stopped.push(...(payload!.unitIds as number[]));
      return true;
    },
  };
  const act = (visible = true) => sendWonderSapper(sim, 1, us, engineers, units, visible ? [site] : [], objective);
  return { site, clock, objective, units, engineers, escorts, moves, targets, stopped, sim, act };
}

test('a nearby marching column gets one Sapper, and only a live sighting can trigger capture', () => {
  const { site, engineers, escorts, act, moves, targets, clock, stopped } = raid();
  act(false);
  assert.deepEqual(moves, [], 'an idle army at home is not a departure order');
  for (const u of escorts) Object.assign(u, { state: 'ATTACK_MOVE', moveGoal: { x: site.x, z: site.z }, x: 56 });
  act(false);
  act(false);
  assert.deepEqual(moves, [56], 'follow the column without chasing a hidden beacon or resetting the route');
  for (const u of escorts) u.x = 194;
  engineers[0].x = 192;
  act(false);
  assert.deepEqual(targets, []);
  act();
  act();
  assert.deepEqual(targets, [engineers[0].id]);
  assert.deepEqual(stopped, [], 'a live capture is left alone');
  clock.active = false;
  act();
  assert.deepEqual(stopped, [engineers[0].id]);
});

test('a competing earlier timer, stale ownership or lost escorts rules out the capture', () => {
  const { sim, clock, site, objective, units, escorts, targets, act } = raid();
  for (const u of units) u.x = 200;
  sim.relics = { ascendance: { active: true, team: 0, timeLeft: 100 } };
  assert.equal(wonderAssault(sim, 1, objective), null);
  act();
  sim.relics.ascendance!.active = false;
  clock.buildingId++;
  act();
  clock.buildingId = site.id;
  site.team = 1;
  act();
  site.team = 0;
  escorts[0].hasRelicId = 42;
  escorts[1].isDecoy = true;
  escorts[2].hp = 0;
  act();
  assert.deepEqual(targets, []);
});

test('a defeated infiltrator does not trigger a stream of individual capture attempts', () => {
  const { units, act, targets, engineers } = raid();
  for (const unit of units) unit.x = 200;
  act();
  engineers[0].hp = 0;
  act();
  assert.deepEqual(targets, [engineers[0].id]);
});

test('a Sapper waits for lagging escorts and does not continue alone if their column is lost', () => {
  const { engineers, escorts, site, act, moves, targets, stopped } = raid();
  engineers[0].x = 90;
  for (const u of escorts) Object.assign(u, { x: 71, state: 'MOVING', moveGoal: { x: site.x, z: site.z } });
  act(false);
  assert.deepEqual(moves, [], 'do not reverse toward a lagging formation');
  for (const u of escorts) u.x = 117;
  act(false);
  assert.deepEqual(moves, [117]);
  for (const u of escorts) u.hp = 0;
  act();
  assert.deepEqual(stopped, [engineers[0].id]);
  assert.deepEqual(targets, []);
});

test('Hard pays for a single capture attempt while assembling, then captures a full-health Wonder under escort', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 2925, enableAI: false, aiFaction: 'ironbloom' });
  const config = AI_DIFFICULTIES.hard;
  const team = sim.teams[1];
  for (const b of ['power', 'power', 'power', 'droidbay', 'factory', 'radar', 'tech'])
    assert.ok(placeNearSpawn(sim, 1, b));
  const ours = sim.buildings.filter((b) => b.team === 1);
  const home = ours.find((b) => b.type === 'yard')!;
  const wonder = sim.placeBuilding(0, 'wonder', 86, 86, { free: true, instant: true, ignoreInfluence: true })!;
  assert.ok(wonder);
  const clock = sim.strategy.wonderVictory!;
  Object.assign(sim.teams[0], { credits: 15000, alloy: 6000 });
  for (let stage = 2; stage <= 3; stage++)
    assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: wonder.id }));
  assert.ok(clock.active);
  const crisis = targetClock(wonder.id, wonder.x, wonder.z);
  const goal: AIBrainState = {
    ...new AIUtilityBrain(1, 'ironbloom', config).lastGoal,
    allInPush: true,
    contestKind: 'wonder',
    crisisTimeLeft: 156,
    crisisStage: crisis.stage,
    crisisTargetPos: crisis.targetPos,
    crisisState: crisis,
  };
  const solver = new AIEconomicSolver(sim, 1, config);
  const units = () => sim.units.filter((u) => u.team === 1 && u.hp > 0);
  const choose = () => solver.chooseNextUnit('droid', team, ours, units(), {}, goal);
  team.credits = 14000;
  team.alloy = 6000;
  assert.notEqual(choose(), 'engineer', 'queued troops cannot replace a real escort');
  const column = Array.from({ length: 5 }, (_, i) => sim.spawnUnit(1, 'tank', home.x + i + 8, home.z)!);
  team.credits = UNITS.siege.cost + UNITS.engineer.cost - 1;
  assert.notEqual(choose(), 'engineer', 'keep enough for the first Siege Strider');
  team.credits = 14000;
  goal.crisisTimeLeft = crisis.timeLeft = clock.timeLeft = 6;
  assert.notEqual(choose(), 'engineer', 'the bay and travel time exceed the deadline');
  goal.crisisTimeLeft = crisis.timeLeft = clock.timeLeft = 156;
  assert.equal(choose(), 'engineer');
  const purchases: number[][] = [];
  const order = sim.queueProduction.bind(sim);
  sim.queueProduction = (owner, lane, type) => {
    const { credits, alloy } = team;
    const ok = order(owner, lane, type);
    if (ok && owner === 1 && type === 'engineer') purchases.push([credits - team.credits, alloy - team.alloy]);
    return ok;
  };
  solver.update(1, null, null, goal);
  assert.deepEqual(purchases, [[UNITS.engineer.cost, UNITS.engineer.alloyCost]]);
  assert.notEqual(choose(), 'engineer', 'paid orders count');
  sim._updateProduction(30);
  const runner = units().find((u) => u.type === 'engineer')!;
  // Move the fixture to the breach, with the real trained unit in capture range.
  for (const u of [...column, runner]) Object.assign(u, { x: wonder.x - 5, z: wonder.z, state: 'IDLE' });
  const observation = new AIPerception(sim, 1, config).perceive(true)!;
  const commander = new AISquadCommander(sim, 1, config);
  commander.update(1, observation, null, goal);
  assert.equal(runner.engineerTargetId, wonder.id);
  assert.equal(wonder.hp, wonder.maxHp);
  sim._updateEngineer(runner, SIM_DT);
  assert.equal(wonder.team, 1);
  assert.equal(runner.hp, 0);
  assert.notEqual(choose(), 'engineer', 'a consumed Sapper is not replaced against the stale timer');
  sim.step(SIM_DT);
  assert.equal(clock.active, false);
});
