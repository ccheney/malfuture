import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Simulation } from '../src/game/simulation.js';
import { must, strat } from './simBatchHelpers.js';

function battle() {
  const slots = Array.from({ length: 6 }, (_, i) => ({
    slotIndex: i,
    isHuman: true,
    faction: 'ironbloom' as const,
    difficulty: 'hard',
    allianceTeam: i + 1,
    colorIndex: i,
  }));
  return new Simulation({ mapId: 'helios_commons', seed: 1337, enableAI: false, slots });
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
