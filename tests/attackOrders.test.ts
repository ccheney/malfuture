import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { placeNearSpawn } from './helpers.js';
import { ReplayManager, PlaybackController } from '../src/game/replayManager.js';
import { SIM_DT } from '../src/game/config.js';
import { asReplaySim, computeCheckpointHash, createDirectHostGuestLobby, must, strat } from './simBatchHelpers.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function battle(isNetClient = false) {
  const slots = Array.from({ length: 6 }, (_, i) => ({
    slotIndex: i,
    isHuman: true,
    faction: 'ironbloom' as const,
    difficulty: 'hard',
    allianceTeam: i + 1,
    colorIndex: i,
  }));
  return new Simulation({ mapId: 'helios_commons', seed: 1337, enableAI: false, slots, isNetClient });
}
function setStance(s: Simulation, stance: string, targetTeam = 1) {
  assert.ok(s.executeNetCommand(0, 'setDiplomacy', { targetTeam, stance }));
}
test('An explicit gunship order follows the last sighting, then clears without tracking through fog', () => {
  const s = new Simulation({ mapId: 'rustbasin', seed: 1337, enableAI: false });
  const { x, z } = must(s.buildings.find((b) => b.team === 0 && b.type === 'yard'));
  const gun = must(s.spawnUnit(0, 'gunship', x + 10, z + 8));
  const scout = must(s.spawnUnit(1, 'scout', x + 16, z + 8));
  assert.ok(s.executeNetCommand(0, 'attackTarget', { unitIds: [gun.id], targetId: scout.id }));
  const last = { x: scout.x, z: scout.z };
  scout.x = 130;
  scout.z = 230;
  for (let i = 0; i < 100; i++) {
    if (i === 11) scout.x = 179;
    s.step();
    if (gun.attackTargetId === null) break;
    assert.deepEqual(gun.moveGoal, last);
  }
  assert.equal(gun.attackTargetId, null);
  assert.ok(Math.hypot(gun.x - last.x, gun.z - last.z) < 2);
});

for (const stance of ['ally', 'truce']) {
  test(stance + ' cancels queued and immediate unit and building attacks while retaining the next move', () => {
    const s = battle();
    const yard = must(s.buildings.find((b) => b.team === 1 && b.type === 'yard'));
    const { x, z } = yard;
    const tank = must(s.spawnUnit(1, 'tank', x + 8, z));
    const hp = tank.hp,
      base = yard.hp;
    const attackers = [tank, yard].map((t) => {
      const u = must(s.spawnUnit(0, 'droid', x + 6, z));
      const order = { unitIds: [u.id], targetId: t.id };
      assert.ok(s.executeNetCommand(0, 'attackTarget', order));
      assert.ok(s.executeNetCommand(0, 'attackTarget', { ...order, queue: true }));
      s.issueMove(u.id, x + 15, z + 3, { queue: true });
      return { u, order };
    });
    setStance(s, stance);
    for (const { order } of attackers) assert.equal(s.executeNetCommand(0, 'attackTarget', order), false);
    for (let i = 0; i < 60; i++) {
      s.step();
      for (const { u } of attackers) {
        assert.equal(u.attackTargetId, null);
        if (i === 0) assert.equal(u.state, 'MOVING');
      }
    }
    assert.equal(tank.hp, hp);
    assert.equal(yard.hp, base);
    assert.ok(strat(s).setDiplomacy(0, 1, 'war', { force: true }));
    assert.ok(s.executeNetCommand(0, 'attackTarget', attackers[0].order));
    for (let i = 0; i < 60; i++) s.step();
    assert.ok(tank.hp < hp);
  });
}

function flight(stance: string, miss = false) {
  let s = battle();
  setStance(s, 'truce', 2);
  const shooter = must(s.spawnUnit(0, 'rocket', 60, 60));
  const t = must(s.spawnUnit(1, 'tank', 65, 60));
  const allied = must(s.spawnUnit(2, 'tank', 65, 61));
  const other = must(s.spawnUnit(1, 'tank', 65, 59));
  s._fireWeapon(shooter, { ...must(shooter.weapon), splash: 3 }, t);
  assert.equal(s.projectiles.length, 1);
  if (stance !== 'war') setStance(s, stance);
  assert.ok(strat(s).setDiplomacy(0, 2, 'war', { force: true }));
  if (miss) {
    s.projectiles[0].targetId = null;
    s.projectiles[0].tx = 100;
  }
  shooter.hp = 0;
  const snap = JSON.parse(JSON.stringify(s.serializeState()));
  s = battle();
  assert.ok(s.restoreState(snap));
  assert.equal(s.projectiles.length, 1);
  for (let i = 0; i < 50; i++) s._updateProjectiles(0.05);
  assert.equal(s.projectiles.length, 0);
  assert.equal(must(s.unitById.get(allied.id)).hp, allied.hp);
  return [t, other].map((u) => u.hp - must(s.unitById.get(u.id)).hp);
}
test('Missiles and splash carry launch diplomacy across a lost launcher and a mid-flight load', () => {
  const control = flight('war');
  assert.ok(control.every((loss) => loss > 0));
  assert.deepEqual(flight('truce'), control);
  assert.deepEqual(flight('ally'), control);
  assert.deepEqual(flight('ally', true), [0, 0]);
});

for (const stance of ['ally', 'truce']) {
  test('A pylon intercepts the hostile missile after ' + stance + ' without hitting the former enemy', () => {
    const sim = battle();
    const pylon = must(placeNearSpawn(sim, 0, 'emptower'));
    const shooter = must(sim.spawnUnit(1, 'rocket', pylon.x + 8, pylon.z));
    const target = must(sim.spawnUnit(0, 'tank', pylon.x + 4, pylon.z));
    const initial = [shooter.hp, target.hp];
    sim._fireWeapon(shooter, must(shooter.weapon), target);
    assert.equal(sim.projectiles.length, 1);
    setStance(sim, stance);
    sim.teams[0].lowPower = false;
    pylon.lowPower = false;
    pylon.cooldown = 0;
    sim._updateBuildings(SIM_DT);
    assert.equal(sim.projectiles.length, 0, 'EMP intercepted the missile');
    for (let i = 0; i < 20; i++) sim._updateProjectiles(SIM_DT);
    assert.deepEqual([shooter.hp, target.hp], initial);
    assert.equal(shooter.empTimer, 0);
  });
}

function missileScenario() {
  const sim = battle();
  const { x, z } = must(sim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  const shooter = must(sim.spawnUnit(1, 'rocket', x + 8, z));
  // A fixed light target avoids turning a heavy hull's directional armor when the shooter moves.
  const target = must(sim.spawnUnit(0, 'droid', x + 14, z));
  target.empTimer = 100;
  const initial = target.hp;
  const shots: number[] = [];
  const fire = sim._fireWeapon.bind(sim);
  sim._fireWeapon = (who, weapon, victim) => {
    if (who === shooter && victim === target) shots.push(sim.tick);
    return fire(who, weapon, victim);
  };
  const order = { unitIds: [shooter.id], targetId: target.id };
  const move = { unitIds: [shooter.id], x: x + 8, z: z + 12, queue: true };
  const result = () => ({
    shots,
    damage: initial - target.hp,
    hash: computeCheckpointHash(sim),
    x: shooter.x,
    z: shooter.z,
  });
  return { sim, shooter, target, order, move, result };
}

test('Guest missile, queued attack and follow-up move replay across both peace transitions', () => {
  const war = missileScenario();
  assert.ok(war.sim.executeNetCommand(1, 'attackTarget', war.order));
  war.sim.step();
  assert.equal(war.sim.projectiles.length, 1);
  for (let i = 0; i < 30 && war.sim.projectiles.length; i++) war.sim.step();
  assert.equal(war.result().shots.length, 1);
  assert.ok(war.result().damage > 0);
  for (const stance of ['ally', 'truce']) {
    const live = missileScenario();
    const { sim, shooter, order, move } = live;
    const fromZ = shooter.z;
    const recorder = new ReplayManager();
    recorder.startRecording({ mapId: 'helios_commons', seed: 1337, teams: sim.teams });
    const { hostSession: host, guestSession: guest } = createDirectHostGuestLobby();
    host.inMatch = guest.inMatch = true;
    host._introStartAnnounced = guest._introStartAnnounced = true;
    const received: boolean[] = [];
    host.onCommand = (team, cmd, payload) => {
      const applied = sim.executeNetCommand(team, cmd, payload);
      received.push(applied);
      if (applied) recorder.recordCommand(sim.tick, team, cmd, payload);
      return applied;
    };
    assert.ok(guest.sendCommand('attackTarget', order));
    assert.ok(guest.sendCommand('attackTarget', { ...order, queue: true }));
    assert.ok(guest.sendCommand('move', move));
    sim.step();
    assert.equal(sim.projectiles.length, 1);
    recorder.recordCheckpoint(sim.tick, computeCheckpointHash(sim));
    assert.ok(host.sendCommand('setDiplomacy', { targetTeam: 1, stance }));
    assert.ok(guest.sendCommand('attackTarget', { ...order, queue: true }));
    assert.deepEqual(received, [true, true, true, true, false]);
    for (let i = 0; i < 60; i++) sim.step();
    assert.deepEqual(live.result().shots, war.result().shots);
    assert.equal(live.result().damage, war.result().damage);
    assert.equal(shooter.attackTargetId, null);
    assert.ok(shooter.z > fromZ + 1, 'the queued move ran after the lock was cleared');
    recorder.recordCheckpoint(sim.tick, computeCheckpointHash(sim));
    const replay = recorder.stopRecording(sim.tick);
    const watched = missileScenario();
    const playback = new PlaybackController(replay, {
      sim: asReplaySim(watched.sim),
      onCheckpointMismatch: ({ tick }) => assert.fail('missile replay diverged at tick ' + tick),
    });
    playback.stepTicks(sim.tick);
    assert.deepEqual(watched.result(), live.result());
    assert.ok(playback.getState().ended);
  }
});

test('An allied yard accepts repairs from the engineer alone in a mixed order', () => {
  const sim = battle();
  setStance(sim, 'ally');
  const yard = must(sim.buildings.find((b) => b.team === 1 && b.type === 'yard'));
  yard.hp -= 100;
  sim.teams[0].alloy = 200;
  const hp = yard.hp;
  const engineer = must(sim.spawnUnit(0, 'engineer', yard.x + 4, yard.z));
  const escort = must(sim.spawnUnit(0, 'tank', yard.x + 6, yard.z));
  assert.ok(sim.executeNetCommand(0, 'attackTarget', { unitIds: [engineer.id, escort.id], targetId: yard.id }));
  assert.equal(engineer.engineerTargetId, yard.id);
  assert.equal(escort.attackTargetId, null);
  for (let i = 0; i < 20; i++) sim.step();
  assert.ok(yard.hp > hp);
  assert.equal(yard.team, 1);
});

test('A guest displays the wartime missile once and learns its damage from the host after peace', () => {
  const { sim, shooter, target } = missileScenario();
  const guest = battle(true);
  const start = sim._netEventSeq;
  sim._fireWeapon(shooter, must(shooter.weapon), target);
  const mask = must(sim.projectiles[0].hostileTeams);
  assert.ok(mask & (1 << target.team));
  setStance(sim, 'ally');
  const packet = (seq: number) => must(decodeBinarySnapshot(must(encodeBinarySnapshot(sim.packNetSnapshot(seq)))));
  const launched = packet(start);
  assert.ok(guest.applyNetSnapshot(launched, 100));
  assert.ok(guest.applyNetSnapshot(launched, 101));
  assert.deepEqual(
    guest.projectiles.map((shot) => [shot.hostileTeams, shot.damage]),
    [[mask, 0]]
  );
  const hp = must(guest.unitById.get(target.id)).hp;
  for (let i = 0; i < 24; i++) guest.stepNetClient(SIM_DT);
  assert.equal(guest.projectiles.length, 0);
  assert.equal(must(guest.unitById.get(target.id)).hp, hp);
  const seq = sim._netEventSeq;
  sim._updateProjectiles(1);
  assert.ok(target.hp < hp);
  assert.ok(guest.applyNetSnapshot(packet(seq), 1400));
  for (let i = 0; i < 24; i++) guest.stepNetClient(SIM_DT);
  assert.equal(must(guest.unitById.get(target.id)).hp, Math.round(target.hp));
});
