import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { evaluateCrisisState } from '../src/game/ai/crisisResponse.js';
import { chooseSacredSite } from '../src/game/ai/sacredSites.js';
import {
  AIPerception,
  type AISimulationLike,
  type AIUnitState,
  type KnownSacredSite,
} from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AIUtilityBrain } from '../src/game/ai/utilityBrain.js';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { aiOf, worldMech } from './simBatchHelpers.js';

function spire(id: string, owner: number, x: number): KnownSacredSite {
  return { id, owner, x, z: 60, tx: x / 2, tz: 30, captureProgress: 0, captureTeam: -1, lastSeen: 600 };
}

test('only a nearby force strong enough to take the exposed spire diverts from a closer one', () => {
  const { snap, units, home } = setup();
  const sites = [spire('near', 2, 80), spire('breach', 1, 101)];
  const choose = () => chooseSacredSite(sites, snap, home)?.id;
  assert.equal(choose(), 'near');
  snap.battleOpenings = [{ team: 1, x: 101, z: 60, remaining: 10.2, loss: 28 }];
  assert.equal(choose(), 'breach');
  for (const unit of units) unit.z += 180;
  assert.equal(choose(), 'near');
});

function setup() {
  const sites = [spire('near', 2, 80), spire('west', 1, 130), spire('east', 1, 180)];
  const units: AIUnitState[] = Array.from({ length: 12 }, (_, i) => ({
    id: i + 1,
    type: 'tank',
    team: 0,
    x: 32 + i,
    z: 60,
    hp: 900,
    maxHp: 900,
    weapon: UNITS.tank.weapon,
    state: 'IDLE',
  }));
  const home = { id: 20, team: 0, type: 'yard', x: 40, z: 60, tx: 20, tz: 30, w: 4, h: 4, hp: 2000, maxHp: 2000 };
  const moves: { ids: number[]; x: number }[] = [];
  const clock = { active: false, team: -1, timeLeft: 360 };
  const sim: AISimulationLike = {
    time: 600,
    teams: [1, 2, 3, 4].map((allianceTeam) => ({ allianceTeam })),
    buildings: [home],
    units,
    fog: { isWorldVisible: () => true, isWorldExplored: () => true },
    worldMechanics: { sacredSites: sites, sacredVictory: clock },
    issueMove: (ids, x, z) => {
      moves.push({ ids, x });
      for (const u of units)
        if (ids.includes(u.id)) {
          u.state = 'MOVING';
          u.moveGoal = { x, z };
        }
    },
  };
  const cmd = new AISquadCommander(sim, 0, AI_DIFFICULTIES.hard);
  const perception = new AIPerception(sim, 0, AI_DIFFICULTIES.hard);
  const snap = perception.perceive()!;
  const brain = new AIUtilityBrain(0, 'ironbloom', AI_DIFFICULTIES.hard, 1337);
  const plan = () =>
    cmd._handleSacredSites({}, units, [], snap, null, brain.evaluate(sim, snap, null, 1.5), home, true);
  return { sim, sites, units, home, clock, moves, cmd, perception, snap, plan };
}

test('a 2-1 split sends a ground squad after the leader, protecting home defenders and core missions', () => {
  const { sim, cmd, snap, units, moves, plan } = setup();
  const crisis = evaluateCrisisState(sim, 0, snap);
  assert.equal(crisis.stage, 'alert');
  assert.equal(crisis.enemyTeam, 1);
  units[11].hasRelicId = 23;
  units[10].flying = true;
  units[9].weapon = null;
  cmd.relicAssignments.set(9, { role: 'collector', relicId: 27, assignedAt: 600 });
  cmd.activeDefendingIds.add(8);
  plan();
  assert.equal(moves.length, 1);
  assert.equal(moves[0].x, 130, 'the closest site belongs to the wrong opponent');
  assert.ok(moves[0].ids.length >= 4 && moves[0].ids.length <= 6);
  assert.ok(moves[0].ids.every((id) => id <= 7));
  plan();
  assert.equal(moves.length, 1, 'let a moving squad complete its march');
  sim.relics = { ascendance: { active: true, team: 2, timeLeft: 50 } };
  plan();
  assert.equal(cmd.sacredCaptureAssignments.size, 0, 'an earlier Core deadline releases this squad');
});

test('allied rivals count together and the approach avoids known broken crossings', () => {
  const { sim, cmd, snap, moves, plan } = setup();
  sim.teams![3].allianceTeam = 2;
  snap.knownSacredSites[2].owner = 3;
  snap.knownSacredSites[2].z = 140;
  snap.knownBridges = [
    {
      id: 1,
      kind: 'bridge',
      x: 88,
      z: 60,
      kioskX: 93,
      kioskZ: 61,
      state: 'destroyed',
      hp: 0,
      maxHp: 100,
      holoTeam: -1,
      lastSeen: 600,
    },
  ];
  const crisis = evaluateCrisisState(sim, 0, snap);
  assert.equal(crisis.kind, 'sacred');
  assert.deepEqual(crisis.targetPos, { x: 180, z: 140 });
  plan();
  assert.equal(moves[0].x, 180);
  assert.equal(new Set(cmd.sacredCaptureAssignments.values()).size, 1);
});

test('a lone hostile spire leaves the base strike intact until its owner takes a second', () => {
  const { snap, units, plan, moves } = setup();
  units.length = 7;
  snap.knownSacredSites[2].owner = 3;
  plan();
  assert.equal(moves.length, 0);
  snap.knownSacredSites[2].owner = 1;
  plan();
  assert.equal(moves[0]?.x, 130);
  assert.ok(moves[0]?.ids.length >= 4);
});

test('a public timer can direct the defense to a previously neutral site without revealing new locations', () => {
  const { sim, clock, cmd, home, units, moves } = setup();
  sim.fog = { isWorldVisible: () => false, isWorldExplored: (x) => x === 130 };
  const fresh = new AIPerception(sim, 0);
  const snap = fresh.perceive()!;
  assert.equal(snap.knownSacredSites.length, 1);
  assert.equal(snap.knownSacredSites[0].owner, -1);
  clock.active = true;
  clock.team = 1;
  const urgency = evaluateCrisisState(sim, 0, snap);
  assert.deepEqual(urgency.targetPos, { x: 130, z: 60 });
  cmd._handleSacredSites({}, units, [], snap, null, null, home);
  assert.deepEqual(
    moves.map((m) => m.x),
    [130]
  );
  assert.equal(snap.knownSacredSites[0].owner, -1, 'planning cannot rewrite the last sighting');
});

test('a blocked capture force switches sites, and a new owner keeps guards at the ring', () => {
  const { cmd, units, snap, home, moves, plan } = setup();
  plan();
  for (const u of units) if (cmd.sacredCaptureAssignments.has(u.id)) u.pathBlocked = true;
  cmd._pruneState(units, [home], [], snap);
  plan();
  assert.equal(moves.at(-1)?.x, 180);
  assert.ok(![...cmd.sacredCaptureAssignments.values()].includes('west'));
  const east = snap.knownSacredSites[2];
  for (const u of units) {
    if (cmd.sacredCaptureAssignments.has(u.id)) u.x = east.x;
    u.state = 'IDLE';
    u.pathBlocked = false;
  }
  east.owner = 0;
  cmd._pruneState(units, [home], [], snap);
  plan();
  const guards = () => [...cmd.sacredCaptureAssignments.values()].filter((s) => s === east.id).length;
  assert.equal(guards(), 1);
  east.captureTeam = 2;
  east.captureProgress = 0.4;
  plan();
  assert.ok(guards() >= 4, 'reinforce a threatened holding');
});

test('the AI knows when its own site is lost, but cannot see the occupier or hidden capture progress', () => {
  const { sim, sites, perception } = setup();
  sites[1].owner = 0;
  const visited = perception.perceive(true)!.knownSacredSites[1];
  assert.equal(visited.owner, 0);
  sim.time = 620;
  sim.fog = { isWorldVisible: () => false, isWorldExplored: () => true };
  sites[1].owner = 2;
  sites[1].captureProgress = 0.99;
  sites[1].captureTeam = 1;
  const lost = perception.perceive(true)!.knownSacredSites[1];
  assert.equal(lost.owner, -1);
  assert.equal(lost.captureTeam, -1);
  assert.equal(lost.captureProgress, 0);
  assert.equal(lost.lastSeen, 600);
});

test('a small force protects all three sites and reinforces the one being taken', () => {
  const { clock, cmd, units, snap, plan } = setup();
  clock.active = true;
  clock.team = 0;
  units.length = 6;
  for (const site of snap.knownSacredSites) site.owner = 0;
  snap.knownSacredSites[2].captureTeam = 2;
  snap.knownSacredSites[2].captureProgress = 0.6;
  plan();
  const assignments = [...cmd.sacredCaptureAssignments.values()];
  assert.equal(new Set(assignments).size, 3);
  assert.equal(assignments.filter((id) => id === 'east').length, 3);
  assert.ok(assignments.length < units.length, 'keep one defender for the base');
});

test('spire raids respect opening grace and disabled victory conditions', () => {
  const { sim, cmd, moves, plan } = setup();
  sim.time = 10;
  plan();
  sim.time = 600;
  sim.mutators = { sacredVictory: false };
  plan();
  sim.mutators.sacredVictory = true;
  sim.gameMode = 'monolith_siege';
  plan();
  assert.equal(moves.length, 0);
  assert.equal(cmd.sacredCaptureAssignments.size, 0);
});

test('a Hard army breaks a live Sacred Resonator countdown by taking and holding the actual site', () => {
  const sim = new Simulation({ mapId: 'resonator_spire', seed: 4242, difficulty: 'hard', enableAI: true });
  const world = worldMech(sim);
  const ai = aiOf(sim);
  const yard = sim.buildings.find((b) => b.team === ai.team && b.type === 'yard')!;
  const distance = (site: { x: number; z: number }) => Math.hypot(site.x - yard.x, site.z - yard.z);
  const site = [...world.sacredSites].sort((a, b) => distance(a) - distance(b))[0];
  for (const s of world.sacredSites) s.owner = 0;
  sim.reconZones.push({
    team: ai.team,
    x: site.x,
    z: site.z,
    tx: site.tx,
    tz: site.tz,
    radiusTiles: 10,
    life: 3,
    maxLife: 3,
  });
  const defender = sim.spawnUnit(0, 'droid', site.x, site.z)!;
  sim.setUnitStance([defender.id], 'hold');
  for (let i = 0; i < 8; i++)
    sim.spawnUnit(ai.team, 'tank', yard.x + 7 + (i % 4) * 2, yard.z + 8 + Math.floor(i / 4) * 2);
  sim.step(SIM_DT);
  assert.equal(world.sacredVictory.active, true);
  let peak = 0;
  for (let i = 0; i < 1200 && world.sacredVictory.active; i++) {
    sim.step(SIM_DT);
    peak = Math.max(peak, ai.squads.sacredCaptureAssignments.size);
  }
  assert.ok(peak >= 4);
  assert.ok(defender.hp <= 0);
  assert.equal(world.sacredVictory.active, false);
  assert.equal(site.owner, ai.team);
  for (let i = 0; i < 60; i++) sim.step(SIM_DT);
  assert.ok([...ai.squads.sacredCaptureAssignments.values()].includes(site.id), 'retain a sentry on the ring');
});

test('a force holding two spires can defend a threatened ring and continue toward the last one', () => {
  const { snap, plan, cmd } = setup();
  const [first, second, last] = snap.knownSacredSites;
  first.owner = second.owner = 0;
  plan();
  const assigned = (id: string | number) =>
    [...cmd.sacredCaptureAssignments.values()].filter((value) => value === id).length;
  assert.ok(assigned(first.id) && assigned(second.id));
  assert.ok(assigned(last.id) >= 4);
  first.captureTeam = 1;
  first.captureProgress = 0.25;
  plan();
  assert.ok(assigned(first.id) >= 4);
  assert.ok(assigned(second.id) && assigned(last.id));
});
