import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { defendObjectives, friendlyCountdown, friendlyObjectives } from '../src/game/ai/objectiveDefense.js';
import {
  AIPerception,
  type AIBuildingState,
  type AISimulationLike,
  type AIUnitState,
} from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { aiOf, strat } from './simBatchHelpers.js';

function arena(builder = 0) {
  const wonder: AIBuildingState = {
    id: 30,
    team: builder,
    type: 'wonder',
    x: 150,
    z: 80,
    w: 4,
    h: 4,
    tx: 73,
    tz: 38,
    hp: 5000,
    maxHp: 5000,
  };
  const yard = { ...wonder, id: 31, team: 0, type: 'yard', x: 32, tx: 14 };
  const troops: AIUnitState[] = Array.from({ length: 10 }, (_, i) => ({
    id: i + 1,
    team: 0,
    type: 'tank',
    x: 35 + i,
    z: 80,
    hp: 900,
    maxHp: 900,
    weapon: UNITS.tank.weapon,
    state: 'IDLE',
  }));
  const clock = { team: builder, active: true, timeLeft: 110, buildingId: wonder.id };
  const orders: { ids: number[]; x: number; z: number }[] = [];
  const fired: { ids: number[]; id: number | string }[] = [];
  const repairs: number[] = [];
  const sappers: number[] = [];
  const sim: AISimulationLike = {
    time: 750,
    gameMode: 'skirmish',
    teams: [1, 1, 2, 3].map((allianceTeam) => ({ allianceTeam })),
    strategy: { wonderVictory: clock },
    buildings: [yard, wonder],
    units: troops,
    fog: { isWorldVisible: (x) => x < 175, isWorldExplored: (x) => x < 200 },
    issueAttack: (ids, id) => fired.push({ ids, id }),
    issueMove: (ids, x, z) => {
      orders.push({ ids, x, z });
      for (const u of troops)
        if (ids.includes(u.id)) Object.assign(u, { state: 'MOVING', moveGoal: { x, z }, waypoints: [] });
    },
    repairBuilding: (_t, id) => {
      repairs.push(id);
      return true;
    },
    issueEngineerAction: (ids, id) => {
      if (id === wonder.id) sappers.push(...ids);
    },
  };
  const ai = new AISquadCommander(sim, 0, AI_DIFFICULTIES.hard);
  const perception = new AIPerception(sim, 0);
  const tick = () => ai.update(0.65, perception.perceive(true));
  return { ai, sim, clock, orders, wonder, yard, troops, fired, repairs, sappers, tick, perception };
}

test('defend the earliest enabled clock, switching to contest a tie or an earlier enemy', () => {
  const { sim, clock } = arena(1);
  sim.relics = { ascendance: { team: 2, active: true, timeLeft: 140 } };
  sim.worldMechanics = { sacredVictory: { team: 0, active: true, timeLeft: 135 } };
  assert.equal(friendlyCountdown(sim, 0)?.kind, 'wonder');
  clock.timeLeft = 150;
  assert.equal(friendlyCountdown(sim, 0)?.kind, 'sacred');
  sim.relics.ascendance!.timeLeft = 135;
  assert.equal(friendlyCountdown(sim, 0), null);
  sim.relics.ascendance!.timeLeft = 12;
  assert.equal(friendlyCountdown(sim, 0), null);
  sim.mutators = { relicVictory: false, sacredVictory: false };
  assert.equal(friendlyCountdown(sim, 0)?.kind, 'wonder');
  sim.mutators.wonders = false;
  assert.equal(friendlyCountdown(sim, 0), null);
  sim.mutators = {};
  sim.gameMode = 'monolith_siege';
  assert.equal(friendlyCountdown(sim, 0), null);
});

test('a Wonder builder recalls the marching army, keeps core runners and workers safe and repairs the Wonder', () => {
  const { ai, sim, troops, orders, tick, wonder, sappers, repairs, clock } = arena();
  wonder.hp *= 0.9;
  troops[0].hasRelicId = 123;
  sim.relics = { relics: [{ id: 123, carrierTeam: 0, carrierId: 1, x: 35, z: 80 }] };
  Object.assign(troops[1], { type: 'harvester', weapon: null });
  Object.assign(troops[2], { type: 'engineer', weapon: null, isEngineer: true });
  for (const u of troops.slice(3)) {
    u.state = 'MOVING';
    u.moveGoal = { x: 90, z: 80 };
    u.waypoints = [{ x: 340, z: 80 }];
    ai.lastWaveIds.add(u.id);
  }
  ai.relayCaptureAssignments.set(4, 13);
  tick();
  const recalled = orders.filter((o) => Math.hypot(o.x - wonder.x, o.z - wonder.z) < 20);
  assert.equal(ai.relicAssignments.get(4)?.role, 'escort');
  assert.deepEqual(new Set(recalled.flatMap((o) => o.ids)), new Set(troops.slice(4).map((u) => u.id)));
  assert.equal(ai.lastWaveIds.size, 0);
  assert.deepEqual(repairs, [wonder.id]);
  assert.deepEqual(sappers, [3]);
  assert.ok(!ai.activeDefendingIds.has(1) && !ai.activeDefendingIds.has(2));
  const count = orders.length;
  tick();
  assert.equal(orders.length, count, 'the next decision leaves the incoming formation alone');
  clock.active = false;
  tick();
  assert.equal(ai.activeDefendingIds.size, 0, 'release defenders once the clock ends');
});

test('an allied Wonder receives a detachment and only visible enemies are attacked', () => {
  const { ai, sim, troops, wonder, fired, tick, orders } = arena(1);
  const [fighter] = troops;
  Object.assign(fighter, { type: 'interceptor', weapon: UNITS.interceptor.weapon, flying: true, x: 155 });
  const enemies = [
    { ...troops[1], id: 200, team: 2, type: 'gunship', flying: true, x: 172, weapon: UNITS.gunship.weapon },
    { ...troops[1], id: 201, team: 2, type: 'siege', x: 176, weapon: UNITS.siege.weapon },
    { ...troops[1], id: 202, team: 1, x: 154 },
  ];
  sim.units = [...troops, ...enemies];
  tick();
  assert.ok(ai.activeDefendingIds.size >= 3 && ai.activeDefendingIds.size <= 5);
  assert.ok(fired.some((a) => a.id === 200 && a.ids.includes(fighter.id)));
  assert.ok(fired.every((a) => a.id === 200));
  assert.ok(orders.some((o) => o.x > wonder.x));
});

test('defenders turn back from an unseen attacker, clear a queued raid and cover the scouted approach', () => {
  const { sim, troops, wonder, orders, fired, tick } = arena();
  const attacker = { ...troops[0], id: 77, team: 2, x: wonder.x + 17, type: 'siege', weapon: UNITS.siege.weapon };
  sim.units = [...troops, attacker];
  const tank = troops[4];
  tank.x = wonder.x + 8;
  tank.state = 'ATTACKING';
  tank.attackTargetId = attacker.id;
  tank.waypoints = [{ x: 300, z: 200 }];
  tick();
  assert.ok(fired.some((a) => a.id === attacker.id && a.ids.includes(tank.id)));
  fired.length = orders.length = 0;
  sim.fog = { isWorldVisible: () => false };
  attacker.x = wonder.x - 11;
  tank.waypoints = [];
  tick();
  assert.equal(fired.length, 0, 'no direct orders through fog');
  const returning = orders.find((o) => o.ids.includes(tank.id));
  assert.ok(returning && returning.x > wonder.x, 'cover the last sighting, not the hidden new location');
});

test('an allied spire timer keeps ground troops on each ring and reserves a separate mobile response', () => {
  const { sim, troops, clock, ai, tick } = arena();
  clock.active = false;
  sim.worldMechanics = {
    sacredVictory: { team: 1, active: true, timeLeft: 125 },
    sacredSites: [100, 170, 250].map((x, i) => ({ id: i, x, z: 110, owner: 1 })),
  };
  for (const u of troops) {
    u.state = 'ATTACK_MOVE';
    u.moveGoal = { x: 360, z: 80 };
    ai.lastWaveIds.add(u.id);
  }
  tick();
  assert.equal(new Set(ai.sacredCaptureAssignments.values()).size, 3);
  assert.ok(ai.activeDefendingIds.size > 0);
  for (const id of ai.sacredCaptureAssignments.keys()) {
    assert.ok(!ai.activeDefendingIds.has(id));
    assert.ok(!ai.lastWaveIds.has(id));
  }
});

test('core guards split across distinct friendly sockets and favor the approach under attack', () => {
  const { sim, yard, troops, perception, orders } = arena();
  const lab = { ...yard, id: 70, type: 'tech', x: 260 };
  sim.buildings!.push(lab);
  sim.relics = {
    ascendance: { team: 0, active: true, timeLeft: 40 },
    relics: [yard, yard, lab].map((b, i) => ({
      id: i + 1,
      x: b.x,
      z: b.z,
      socketBuildingId: b.id,
      socketTeam: 0,
      exposed: true,
    })),
  };
  const snap = perception.perceive()!;
  const clock = friendlyCountdown(sim, 0)!;
  const sites = friendlyObjectives(sim, 0, clock, snap, snap.myBuildings);
  assert.equal(sites.length, 2);
  const raider = { ...troops[0], id: 200, team: 2, x: lab.x + 12 };
  const { guards } = defendObjectives(sim, 0, clock, sites, troops, [raider], snap);
  const reinforcing = orders.filter((o) => o.x > 230).flatMap((o) => o.ids);
  assert.ok(reinforcing.length > guards.size / 2);
  assert.ok(guards.size > reinforcing.length, 'keep a reserve at the quieter vault');
});

test('a real Hard commander regroups around its active Wonder while the clock continues', () => {
  const sim = new Simulation({ mapId: 'rustbasin', difficulty: 'hard', seed: 92 });
  const ai = aiOf(sim);
  const wonder = placeNearSpawn(sim, ai.team, 'wonder')!;
  assert.ok(wonder);
  Object.assign(sim.teams[ai.team], { credits: 20_000, alloy: 8000 });
  const advance = () => sim.executeNetCommand(ai.team, 'advanceWonder', { buildingId: wonder.id });
  assert.ok(advance() && advance());
  const goal = strat(sim).wonderVictory;
  const dx = Math.sign(190 - wonder.x);
  const group = Array.from({ length: 6 }, (_, i) =>
    sim.spawnUnit(ai.team, 'tank', wonder.x + dx * (45 + i), wonder.z)!
  );
  const ids = group.map((u) => u.id);
  sim.issueMove(ids, 192, 192, { attackMove: true });
  for (const id of ids) ai.squads.lastWaveIds.add(id);
  for (let step = 0; step < 420; step++) sim.step(SIM_DT);
  assert.ok(goal.active && goal.timeLeft <= goal.duration - 20);
  assert.ok(group.filter((u) => Math.hypot(u.x - wonder.x, u.z - wonder.z) <= 27).length >= 4);
  assert.ok(ids.every((id) => !ai.squads.lastWaveIds.has(id)));
});
