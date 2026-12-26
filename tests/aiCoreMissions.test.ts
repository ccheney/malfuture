import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import type { AICommander } from '../src/game/ai.js';
import { deliverCore } from '../src/game/ai/coreMissions.js';
import type { AIBuildingState, AISimulationLike, AIUnitState } from '../src/game/ai/perception.js';
import { SIM_DT } from '../src/game/config.js';
import { Simulation } from '../src/game/simulation.js';
import { getBuildingEdgeDist } from '../src/game/worldSystemHelpers.js';
import { relicsOf } from './simBatchHelpers.js';

function encounter(type: string, difficulty: 'easy' | 'hard' | 'brutal' = 'hard') {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 7170, difficulty, aiFaction: 'ironbloom' });
  const ai = sim.aiControllers[0] as AICommander;
  const home = sim.buildings.find((b) => b.team === ai.team && b.type === 'yard')!;
  const enemy = sim.buildings.find((b) => b.team === 0 && b.type === 'yard')!;
  const unit = sim.spawnUnit(ai.team, type, home.x - 30, home.z + 20)!;
  const escort = sim.spawnUnit(ai.team, 'rocket', unit.x + 4, unit.z + 5)!;
  const core = sim.relics.relics[0];
  core.x = unit.x;
  core.z = unit.z;
  core.cooldown = 0;
  sim.issueMove(unit.id, enemy.x, enemy.z);
  sim.issueMove(unit.id, enemy.x, enemy.z, { attackMove: true, queue: true });
  const finish = () => {
    for (let i = 0; i < 600 && core.socketBuildingId == null; i++) sim.step(SIM_DT);
    assert.equal(core.socketBuildingId, home.id, 'the core reached the friendly vault');
    assert.equal(core.socketTeam, ai.team);
  };
  return { sim, ai, home, enemy, unit, core, escort, finish };
}

test('automatic pickup replaces a march into the enemy base and its queued attack at the next scheduled decision', () => {
  for (const difficulty of ['easy', 'hard'] as const) {
    const { sim, ai, home, enemy, unit, core, finish } = encounter('scout', difficulty);
    ai._elapsed = ai.openingDelaySec;
    ai.thinkTimer = 0;
    const nextDecision = () => {
      do sim.step(SIM_DT);
      while (ai.thinkTimer > 0);
    };
    ai.squads.lastWaveIds.add(unit.id);
    ai.squads.retreatingUnitIds.add(unit.id);
    sim.step(SIM_DT);
    assert.equal(unit.hasRelicId, core.id);
    assert.equal(unit.state, 'MOVING');
    assert.equal(unit.waypoints.length, 1);
    assert.ok(unit.moveGoal && getBuildingEdgeDist(unit.moveGoal.x, unit.moveGoal.z, home) > 100);

    nextDecision();
    const goal = unit.moveGoal;
    assert.ok(goal && getBuildingEdgeDist(goal.x, goal.z, home) <= 4.5);
    assert.equal(unit.waypoints.length, 0);
    assert.equal(unit.attackMove, false);
    assert.equal(ai.squads.lastWaveIds.has(unit.id), false);
    assert.equal(ai.squads.retreatingUnitIds.has(unit.id), false);
    for (let i = 0; i < 20; i++) sim.step(SIM_DT);
    assert.equal(unit.moveGoal, goal, 'a valid return route is not restarted on every update');
    sim.issueMove(unit.id, enemy.x, enemy.z);
    nextDecision();
    assert.ok(unit.moveGoal && getBuildingEdgeDist(unit.moveGoal.x, unit.moveGoal.z, home) <= 4.5);
    finish();
  }
});

test('picking up a core leaves human movement and queued orders alone', () => {
  const { sim, enemy, home, core } = encounter('scout');
  const manual = sim.spawnUnit(0, 'tank', enemy.x + 30, enemy.z - 20)!;
  core.x = manual.x;
  core.z = manual.z;
  sim.issueMove(manual.id, home.x, home.z);
  sim.issueMove(manual.id, enemy.x, enemy.z, { queue: true });
  const original = manual.moveGoal;
  for (let tick = 0; tick < 20; tick++) sim.step(SIM_DT);
  assert.equal(manual.hasRelicId, core.id);
  assert.equal(manual.moveGoal, original);
  assert.equal(manual.waypoints.length, 1);
});

test('a visible pre-reveal core gets a collector even during assault assembly and an escort on the return', () => {
  const { sim, ai, unit, enemy, core, finish } = encounter('tank');
  // A spotter identifies a valid base target. The collector is standing by
  // for the next wave and would ordinarily be kept out of side missions.
  const spotter = sim.spawnUnit(ai.team, 'scout', enemy.x + 8, enemy.z - 3)!;
  sim.setUnitStance(spotter.id, 'hold');
  sim.issueStop(unit.id);
  core.x -= 12;
  sim.time = 135;
  ai.squads.waveTimer = 120;
  sim._updateFog();
  assert.equal(core.exposed, false);
  sim.step(SIM_DT);
  assert.ok(ai.knownEnemyBuildings.has(enemy.id));
  assert.equal(ai.squads.relicAssignments.get(unit.id)?.role, 'collector');
  assert.ok(unit.moveGoal && Math.hypot(unit.moveGoal.x - core.x, unit.moveGoal.z - core.z) < 3);
  let protectedOnReturn = false;
  for (let i = 0; i < 300 && core.socketBuildingId == null; i++) {
    sim.step(SIM_DT);
    if (unit.hasRelicId === core.id) {
      protectedOnReturn ||= [...ai.squads.relicAssignments.values()].some(
        (role) => role.role === 'escort' && role.carrierId === unit.id
      );
    }
  }
  assert.ok(protectedOnReturn);
  finish();
});

test('nearby armor interrupts an attack, kills an enemy carrier and recovers its dropped core', () => {
  const { sim, ai, unit, core, finish } = encounter('tank');
  const carrier = sim.spawnUnit(0, 'scout', unit.x - 8, unit.z)!;
  core.x = carrier.x;
  core.z = carrier.z;
  assert.ok(sim.relics.tryPickup(carrier, core.id));
  carrier.hp = 1;
  sim.step(SIM_DT);
  assert.equal(unit.attackTargetId, carrier.id);
  assert.equal(ai.squads.relicAssignments.get(unit.id)?.role, 'interceptor');
  let recovered = false;
  for (let i = 0; i < 180; i++) {
    sim.step(SIM_DT);
    if (core.carrierTeam === ai.team) {
      recovered = true;
      break;
    }
  }
  assert.equal(carrier.hp, 0);
  assert.ok(recovered, 'the nearby squad must recover the drop after the shockwave');
  finish();
});

test('an anchored carrier packs up and delivers instead of resuming combat', () => {
  const { sim, ai, unit, core, finish } = encounter('siege');
  unit.anchored = true;
  unit.anchorTarget = true;
  unit.anchorProgress = 1;
  assert.ok(sim.relics.tryPickup(unit, core.id));
  sim.step(SIM_DT);
  assert.equal(unit.anchored, false);
  assert.equal(unit.anchorTarget, false);
  assert.equal(ai.squads.relicAssignments.get(unit.id)?.role, 'return');
  finish();
});

test('a reloaded commander cancels its own interception when the carrier escapes', () => {
  const { sim, ai, unit, core, enemy } = encounter('tank');
  const runner = sim.spawnUnit(0, 'scout', unit.x - 8, unit.z)!;
  core.x = runner.x;
  core.z = runner.z;
  assert.ok(sim.relics.tryPickup(runner, core.id));
  sim.step(SIM_DT);
  assert.equal(ai.squads.relicAssignments.get(unit.id)?.role, 'interceptor');
  const restored = new Simulation({ mapId: 'rustbasin', seed: 7170, difficulty: 'hard', aiFaction: 'ironbloom' });
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  const commander = restored.aiControllers[0] as AICommander;
  const interceptor = restored.unitById.get(unit.id)!;
  assert.equal(interceptor.attackTargetId, runner.id);
  assert.equal(commander.squads.relicAssignments.get(unit.id)?.role, 'interceptor');
  const escaped = restored.unitById.get(runner.id)!;
  escaped.x = enemy.x;
  escaped.z = enemy.z;
  const vault = restored.buildingById.get(enemy.id)!;
  assert.ok(relicsOf(restored).trySocket(escaped, vault));
  restored._updateFog();
  // Loading preserves the tactical clock. Release on the next scheduled decision.
  assert.equal(commander.thinkTimer, ai.thinkTimer);
  for (let t = 0; t <= Math.ceil(commander.thinkInterval / SIM_DT); t++) {
    restored.step(SIM_DT);
    if (commander.thinkTimer === 0) break;
  }
  assert.notEqual(interceptor.attackTargetId, runner.id);
  assert.equal(commander.squads.relicAssignments.has(unit.id), false);
  const guest = new Simulation({ mapId: 'rustbasin', seed: 7170, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(restored.packNetSnapshot(0)));
  assert.equal(guest.aiControllers.length, 0);
  assert.notEqual(guest.unitById.get(unit.id)?.attackTargetId, runner.id);
});

test('a reloaded Glassbone commander releases its own temporary hold without changing a guard post', () => {
  const config = { mapId: 'rustbasin', seed: 7170, difficulty: 'hard', aiFaction: 'glassbone' };
  const sim = new Simulation(config);
  const ai = sim.aiControllers[0] as AICommander;
  const yard = sim.buildings.find((b) => b.team === ai.team && b.type === 'yard')!;
  const held = sim.spawnUnit(ai.team, 'droid', yard.x + 10, yard.z)!;
  const guard = sim.spawnUnit(ai.team, 'droid', yard.x + 13, yard.z)!;
  sim.setUnitStance([held.id, guard.id], 'hold');
  ai.squads._factionTacticsState.cloakStageStartedAt.set(held.id, sim.time);
  const restored = new Simulation(config);
  assert.ok(restored.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
  restored.step(SIM_DT);
  assert.equal(restored.unitById.get(held.id)?.stance, 'aggressive');
  assert.equal(restored.unitById.get(guard.id)?.stance, 'hold');
  const guest = new Simulation({ ...config, isNetClient: true });
  assert.ok(guest.applyNetSnapshot(restored.packNetSnapshot(0)));
  assert.equal(guest.unitById.get(held.id)?.stance, 'aggressive');
  assert.equal(guest.unitById.get(guard.id)?.stance, 'hold');
});

test('delivery tries the nearest completed vault, falls back when unreachable, and ignores a captured one', () => {
  const bld = (id: number, x: number, type = 'tech'): AIBuildingState => ({
    id,
    x,
    type,
    team: 1,
    z: 12,
    tx: x / 2,
    tz: 6,
    w: 3,
    h: 3,
    hp: 800,
    maxHp: 800,
  });
  const buildings = [bld(1, 20, 'yard'), bld(2, 68), { ...bld(3, 88), buildProgress: 0.4 }, { ...bld(4, 94), team: 0 }];
  const u: AIUnitState = { id: 77, type: 'droid', team: 1, hp: 300, maxHp: 300, x: 100, z: 12, hasRelicId: 7 };
  const goals: number[] = [];
  const sim: AISimulationLike = {
    time: 15,
    issueMove: (_ids, x, z) => {
      u.pathBlocked = x === 68;
      u.moveGoal = { x, z };
      u.state = 'MOVING';
      goals.push(x);
    },
  };
  const order = deliverCore(sim, u, buildings, undefined);
  assert.deepEqual(goals, [68, 20]);
  buildings[0].team = 0;
  buildings[2].buildProgress = 1;
  deliverCore(sim, u, buildings, order);
  assert.deepEqual(goals, [68, 20, 88]);
});
