import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { canCompleteSet, CoreRunHistory, finalCoreBeacon, finalCoreVault } from '../src/game/ai/coreMissions.js';
import { AIPerception, type AISimulationLike, type AIUnitState, type KnownRelic } from '../src/game/ai/perception.js';
import { AISquadCommander } from '../src/game/ai/squadCommander.js';
import { AI_DIFFICULTIES, SIM_DT, UNITS } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { cloneSimGraph } from '../src/game/sim/serialization.js';

function scenario() {
  const home = { id: 50, type: 'yard', team: 0, tx: 18, tz: 23, w: 4, h: 4, x: 40, z: 50, hp: 3000, maxHp: 3000 };
  const vault = { ...home, id: 55, team: 2, type: 'tech', x: 186, tx: 91 };
  const units: AIUnitState[] = Array.from({ length: 8 }, (_, i) => ({
    id: 100 + i,
    team: 0,
    hp: 350,
    maxHp: 350,
    x: 45 + i,
    z: 50,
    state: 'IDLE',
    type: i === 0 ? 'scout' : 'droid',
    weapon: UNITS[i === 0 ? 'scout' : 'droid'].weapon,
  }));
  const relics: KnownRelic[] = [0, 1, 0, 2, 2].map((owner, i) => ({
    id: i + 1,
    socketTeam: owner,
    socketBuildingId: owner === 2 ? vault.id : home.id + owner,
    carrierId: null,
    carrierTeam: -1,
    x: owner === 2 ? vault.x : home.x,
    z: 50,
    exposed: true,
    visible: true,
    cooldown: 0,
    lastSeen: 400,
  }));
  const pickups: number[] = [];
  const stopped: number[] = [];
  const sim: AISimulationLike = {
    time: 400,
    gameMode: 'skirmish',
    teams: [{ allianceTeam: 1 }, { allianceTeam: 1 }, { allianceTeam: 2 }],
    relics: { relics, ascendance: { totalCores: 5 } },
    units,
    buildings: [home, vault],
    fog: { isWorldVisible: () => true },
    issueMove(ids, x, z) {
      for (const u of units)
        if (ids.includes(u.id)) {
          u.moveGoal = { x, z };
          u.state = 'MOVING';
        }
    },
    executeNetCommand(team, cmd, payload) {
      if (cmd === 'stop') {
        stopped.push(...(payload!.unitIds as number[]));
        return true;
      }
      if (cmd !== 'pickupRelic') return false;
      const r = relics.find((r) => r.id === payload?.relicId)!;
      pickups.push(r.id);
      sim.issueMove!(payload!.unitIds as number[], r.x, r.z);
      return true;
    },
  };
  const perception = new AIPerception(sim, 0, AI_DIFFICULTIES.hard);
  const cmd = new AISquadCommander(sim, 0, AI_DIFFICULTIES.hard);
  const snapshot = () => perception.perceive(true)!;
  function release(i: number, x: number) {
    Object.assign(relics[i], { x, socketTeam: -1, socketBuildingId: null });
  }
  return { sim, home, vault, units, relics, pickups, stopped, cmd, snapshot, release };
}

test('closing a five-core set requires every socket, including permanent allies and extra drops', () => {
  const { sim, snapshot, vault, relics } = scenario();
  assert.equal(finalCoreVault(sim, 0, snapshot())?.id, vault.id);
  relics[3].socketBuildingId = 77;
  assert.equal(finalCoreVault(sim, 0, snapshot()), null, 'the two missing cores now occupy different vaults');
  relics[3].socketBuildingId = vault.id;
  sim.relics!.ascendance!.totalCores = 6;
  assert.equal(finalCoreVault(sim, 0, snapshot()), null, 'an unaccounted core cannot be assumed to be ours');
  sim.relics!.ascendance!.totalCores = 5;
  sim.mutators = { relicVictory: false };
  assert.equal(finalCoreBeacon(sim, 0, snapshot()), null);
});

test('the final public beacon gets a scout without revealing an unseen vault', () => {
  const { sim, snapshot, cmd, units, home, vault } = scenario();
  sim.fog = { isWorldVisible: (x) => x < 70 };
  const snap = snapshot();
  assert.equal(finalCoreVault(sim, 0, snap), null);
  assert.equal(finalCoreBeacon(sim, 0, snap)?.x, vault.x);
  cmd.scoutTimer = 100;
  cmd._handleRelicReturnAndIntercept([home], units, [], snap);
  assert.equal(units[0].moveGoal?.x, vault.x);
  assert.equal(cmd.scoutingUnitIds.size, 1);
  assert.equal(snap.knownEnemyBuildings.size, 0);
});

test('a defended alliance can send a second runner for its last two remote cores', () => {
  const { sim, cmd, release, snapshot, pickups } = scenario();
  release(3, 155);
  release(4, 210);
  const snap = snapshot();
  assert.ok(canCompleteSet(sim, 0, snap));
  cmd.update(1, snap);
  sim.time = 401;
  cmd.update(1, snapshot());
  assert.deepEqual(pickups, [4, 5]);
  assert.equal(cmd.relicAssignments.size, 2);
});

test('a runner clipped outside pickup range yields to a different unit instead of retrying forever', () => {
  const { cmd, units, release, snapshot, sim, pickups, stopped } = scenario();
  const coreX = 80;
  release(4, coreX);
  const runner = units[0];
  runner.state = 'MOVING';
  runner.moveGoal = { x: coreX - 3.5, z: 50 };
  cmd.relicAssignments.set(runner.id, { role: 'collector', relicId: 5, goal: runner.moveGoal, assignedAt: 399 });
  cmd.update(1, snapshot());
  assert.deepEqual(stopped, [runner.id]);
  assert.equal(cmd.relicAssignments.has(runner.id), false);
  assert.deepEqual(pickups, [5]);
  const replacement = Array.from(cmd.relicAssignments.keys())[0];
  const nextGoal = { x: 61, z: 75 };
  units.find((u) => u.id === replacement)!.moveGoal = nextGoal;
  sim.time = 401;
  cmd._pruneState(units, [], [], snapshot());
  assert.deepEqual(stopped, [runner.id], 'a newer order must survive the cleanup');
});

test('a partial route within real pickup range works and a blocked approach cools down only for that runner', () => {
  const { units, relics, release } = scenario();
  release(4, 86);
  const u = units[1],
    core = relics[4];
  const history = new CoreRunHistory();
  const order = { role: 'collector' as const, assignedAt: 10, relicId: core.id };
  u.state = 'MOVING';
  u.pathBlocked = true;
  u.path = [{ x: 83.5, z: 50 }];
  u.moveGoal = { x: 83.5, z: 50 };
  assert.equal(history.active(u, core, order, 11), true);
  u.moveGoal.x = 82.5;
  assert.equal(history.active(u, core, order, 12), false);
  assert.equal(history.canTry(u, core, 13), false);
  assert.equal(history.canTry(units[2], core, 13), true);
  assert.equal(history.canTry(u, relics[3], 13), true);
  assert.equal(history.canTry(u, core, 25), true);
  u.type = 'engineer';
  assert.equal(history.active(u, core, order, 25), true);
});

test('a replay rewind restores a blocked core run without keeping later retries', () => {
  const { units, relics, release } = scenario();
  release(4, 86);
  const unit = units[0],
    core = relics[4];
  const order = { role: 'collector' as const, assignedAt: 10, relicId: core.id };
  const history = new CoreRunHistory();
  assert.equal(history.active(unit, core, order, 12), false);
  const frame = cloneSimGraph({ history, unit });
  assert.equal(history.active(unit, core, order, 23), false);
  const restored = cloneSimGraph(frame);
  assert.notEqual(restored.unit, unit);
  assert.equal(restored.history.canTry(restored.unit, core, 21), false);
  assert.equal(restored.history.canTry(restored.unit, core, 22), true);
  assert.equal(history.canTry(unit, core, 24), false);
});

test('one Sapper steals the lone remaining core and actually starts Ascendance on return', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 7170, difficulty: 'hard', aiFaction: 'ironbloom' });
  const home = sim.buildings.find((b) => b.type === 'yard' && b.team === 1)!;
  const vault = sim.placeBuilding(0, 'tech', home.tx + 10, home.tz, {
    free: true,
    instant: true,
    ignoreInfluence: true,
  })!;
  assert.ok(vault);
  const cores = sim.relics.relics;
  for (const [i, core] of cores.entries()) {
    const b = i === 0 ? vault : home;
    Object.assign(core, { socketBuildingId: b.id, socketTeam: b.team, x: b.x, z: b.z, exposed: true });
  }
  sim.relics.update(SIM_DT);
  const timer = sim.relics.ascendance;
  assert.ok(timer && !timer.active);
  const near = sim.spawnUnit(1, 'engineer', vault.x - 5, vault.z)!;
  const far = sim.spawnUnit(1, 'engineer', home.x, home.z + 7)!;
  const issued: number[] = [];
  const direct = sim.issueEngineerAction.bind(sim);
  sim.issueEngineerAction = (ids, id, opts) => {
    if (id === vault.id) issued.push(...[ids].flat());
    return direct(ids, id, opts);
  };
  for (let ticks = 0; ticks < 400 && !timer.active; ticks++) sim.step(SIM_DT);
  assert.deepEqual(issued, [near.id]);
  assert.notEqual(far.engineerTargetId, vault.id);
  assert.equal(vault.team, 0, 'the heist leaves the building intact');
  assert.equal(cores[0].socketBuildingId, home.id);
  assert.equal(timer.team, 1);
  assert.ok(timer.active);
});

test('the AI can retire command to restore the last missing socket without abandoning it for an incomplete set', () => {
  const sim = new Simulation({
    mapId: 'rustbasin',
    seed: 101,
    enableAI: false,
    mutators: { relics: true, relicVictory: true },
  });
  const commander = new AISquadCommander(sim, 1, AI_DIFFICULTIES.hard);
  const perception = new AIPerception(sim, 1, AI_DIFFICULTIES.hard);
  const yard = sim.buildings.find((b) => b.team === 1 && b.type === 'yard')!;
  const unit = sim.spawnUnit(1, 'leviathan', yard.x + 5, yard.z)!;
  unit.x = yard.x + 4;
  unit.z = yard.z;
  const relics = sim.relics.relics;
  const bank = (i: number) =>
    Object.assign(relics[i], { socketTeam: 1, socketBuildingId: yard.id, exposed: true, x: yard.x, z: yard.z });
  bank(0);
  assert.ok(sim.relics.installCommandCore(unit, relics[0].id));
  const act = () => {
    sim.relics.update(SIM_DT);
    commander.update(1, perception.perceive(true));
  };
  act();
  assert.equal(relics[0].carrierId, unit.id);
  for (let i = 1; i < relics.length; i++) bank(i);
  act();
  assert.equal(relics[0].socketBuildingId, yard.id);
  assert.equal(sim.unitById.has(unit.id), false);
  sim.relics.update(SIM_DT);
  assert.equal(sim.relics.ascendance?.active, true);
});
