import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AI_DIFFICULTIES } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { makeMonolithSim } from './modeBatchHelpers.js';
import { relicsOf, strat, worldMech } from './simBatchHelpers.js';

function bank(sim: Simulation, team: number, index: number) {
  const yard = sim.buildings.find((b) => b.team === team && b.type === 'yard')!;
  const core = relicsOf(sim).relics[index];
  assert.ok(yard && core);
  Object.assign(core, { socketTeam: team, socketBuildingId: yard.id, x: yard.x, z: yard.z, exposed: true });
}

function race() {
  const levels = ['easy', 'normal', 'hard', 'brutal', 'unfair'] as const;
  const sim = new Simulation({
    mapId: 'six_sector_ring',
    seed: 31781,
    enableAI: false,
    slots: Array.from({ length: 6 }, (_, id) => ({ allianceTeam: id + 1, isHuman: id === 0, faction: 'ironbloom' })),
  });
  const target = placeNearSpawn(sim, 0, 'wonder')!;
  assert.ok(target);
  Object.assign(sim.teams[0], { credits: 12000, alloy: 6000 });
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: target.id }));
  assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId: target.id }));
  const wonder = strat(sim).wonderVictory;
  assert.ok(wonder.active);
  const teams = levels.map((level, i) => {
    const id = i + 1;
    bank(sim, id, i);
    const brain = new AIUtilityBrain(id, 'ironbloom', AI_DIFFICULTIES[level]);
    // A second commander can see a cached emergency goal from before the first purchase.
    const stale = { ...brain.lastGoal, contestKind: 'wonder' as const, crisisTimeLeft: 9, allInPush: true };
    return { id, act: () => brain.executeStrategicDecisions(sim, {}, stale) };
  });
  return { sim, wonder, teams };
}

test('every difficulty delays the leading hostile clock late and rereads its live time before spending', () => {
  const { sim, wonder, teams } = race();
  for (const team of teams) {
    wonder.timeLeft = 31;
    team.act();
    assert.equal(wonder.timeLeft, 31);
    assert.equal(relicsOf(sim).getTeamCoreCount(team.id), 1);
    wonder.timeLeft = 30;
    team.act();
    assert.equal(wonder.timeLeft, 90);
    assert.equal(relicsOf(sim).getTeamCoreCount(team.id), 0);
    for (const other of teams) other.act();
    assert.equal(wonder.timeLeft, 90, 'the next AI sees the minute already purchased');
  }
});

test('a friendly lead protects banked cores and the shortest live enemy timer wins over the cached goal', () => {
  const { sim, wonder, teams } = race();
  const sacred = worldMech(sim).sacredVictory;
  wonder.timeLeft = 22;
  Object.assign(sacred, { active: true, team: 1, alliance: sim.teams[1].allianceTeam, timeLeft: 12 });
  teams[0].act();
  assert.equal(wonder.timeLeft, 22);
  assert.equal(relicsOf(sim).getTeamCoreCount(1), 1);
  teams[1].act();
  assert.equal(sacred.timeLeft, 72);
  assert.equal(wonder.timeLeft, 22);
  assert.equal(relicsOf(sim).getTeamCoreCount(2), 0);
});

test('a leading hostile Core countdown must be contested directly, even when a Wonder also threatens', () => {
  const { sim, wonder, teams } = race();
  const store = relicsOf(sim);
  wonder.timeLeft = 18;
  Object.assign(store.ascendance, { active: true, team: 0, timeLeft: 9 });
  assert.equal(teams[0].act().delayedVictory, undefined);
  assert.equal(store.getTeamCoreCount(1), 1);
  assert.equal(store.ascendance.timeLeft, 9);
  assert.equal(wonder.timeLeft, 18);
});

test('a fourth banked core cannot buy a fourth delay, and another seat keeps its own allowance', () => {
  const { sim, wonder, teams } = race();
  const store = relicsOf(sim);
  for (let i = 1; i < 4; i++) bank(sim, 1, i);
  for (let i = 1; i <= 3; i++) {
    wonder.timeLeft = 25;
    assert.equal(teams[0].act().delayedVictory, 'wonder');
    assert.equal(wonder.timeLeft, 85);
    assert.equal(store.sacrifices[1], i);
    assert.equal(store.getTeamCoreCount(1), 4 - i);
  }
  wonder.timeLeft = 25;
  assert.equal(teams[0].act().delayedVictory, undefined);
  assert.equal(wonder.timeLeft, 25);
  assert.equal(store.getTeamCoreCount(1), 1);
  assert.equal(teams[4].act().delayedVictory, 'wonder');
  assert.equal(store.sacrifices[5], 1);
});

test('Monolith attackers can spend a socketed core against relief while the defenders keep theirs', () => {
  const sim = makeMonolithSim({
    enableAI: false,
    slots: [
      { isHuman: false, faction: 'ironbloom', siegeRole: 'defender', allianceTeam: 1 },
      { isHuman: false, faction: 'glassbone', siegeRole: 'attacker', allianceTeam: 2 },
    ],
  });
  const clock = sim.monolithSiege!;
  clock.clockRemainingSec = 25;
  for (const id of [0, 1]) {
    bank(sim, id, id);
    const brain = new AIUtilityBrain(id, sim.teams[id].faction, AI_DIFFICULTIES.easy);
    brain.executeStrategicDecisions(sim);
    assert.equal(clock.clockRemainingSec, id === 0 ? 25 : 85);
    assert.equal(relicsOf(sim).getTeamCoreCount(id), id === 0 ? 1 : 0);
  }
});
