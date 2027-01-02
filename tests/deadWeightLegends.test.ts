import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import { legendAppearance } from '../src/game/campaign/runtime/legendAppearances.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { LEGENDS } from '../src/game/legendRoster.js';
import { SIM_DT } from '../src/game/config.js';
import { distance, type Battle } from '../src/game/sim/operations/war/battle.js';
import { advance, battle } from './deadWeightArmiesSupport.js';

const target = (b: Battle) => b.sim as unknown as CampaignCheckpointSimLike;
const firstOrder = { ironbloom: 0, glassbone: 0, chitin: 2, aurelia: 2, rustborn: 0 };

test('all five Legends deploy with their own command for battles four through nine only', () => {
  for (const op of OPERATIONS) {
    const b = battle(op.code, 'standard', false, warSeed(op.id));
    const { sim, rt } = b;
    const cores = sim.relics.relics.map((core) => core.id);
    assert.equal(sim.legends.active, false);
    advance(b);
    const available = op.index >= 4;
    assert.equal(!!legendAppearance(op.commandId, op.id), available, op.code);
    assert.equal(sim.legends.roster.length, available ? 1 : 0, op.code);
    assert.equal(rt.getFlag('legend:arrival'), available ? SIM_DT : undefined, op.code);
    if (!available) {
      assert.equal(sim.executeNetCommand(0, 'legend', { action: 0 }), false, op.code);
      continue;
    }
    const hero = sim.legends.get(0)!;
    const unit = sim.legends.unit(hero.id)!;
    assert.equal(hero.faction, op.commandId, op.code);
    assert.equal(unit.weapon?.damage, 12);
    assert.ok(unit.maxHp >= 1850);
    assert.equal(unit.popCost, 0);
    assert.equal(hero.core, 0);
    assert.ok(sim.legends.signatureAvailable(hero));
    assert.equal(sim.legends.canAct(0, { action: 3, coreId: cores[0] }), false);
    assert.equal(rt.getFlag('campaign:named_unit:' + hero.id), LEGENDS[op.commandId].name.toUpperCase());
    assert.ok(!b.troops(unit).includes(unit), op.code);
    for (const u of b.units) {
      if (u !== unit && !u.dead && !u.flying && !u.garrisonedIn)
        assert.ok(distance(u, unit) >= unit.radius + u.radius, op.code + ' overlaps ' + u.type);
      if (u.team === 0 && u.type === 'towrig' && op.code !== 'R8') assert.equal(u.hp, u.maxHp, op.code);
    }
    assert.deepEqual(
      sim.relics.relics.map((core) => core.id),
      cores
    );
  }
  assert.equal(legendAppearance('aurelia', 'ironbloom-04'), undefined);
  assert.equal(legendAppearance('glassbone', 'glassbone-10'), undefined);
}, 30000);

for (const op of OPERATIONS.filter((m) => m.index === 4)) {
  test(op.code + ' accepts its opening Legend order and keeps the effect and cooldown on retry', () => {
    const deploy = () => battle(op.code, 'standard', false, warSeed(op.id));
    const b = deploy();
    advance(b, 2 * SIM_DT);
    const hero = b.sim.legends.get(0)!;
    const action = firstOrder[op.commandId];
    const rigs = b.units.filter((u) => u.team === 0 && u.type === 'towrig');
    if (op.code === 'R4') {
      assert.equal(rigs.length, 2);
      for (const rig of rigs) rig.hp -= 50;
    }
    assert.ok(b.sim.executeNetCommand(0, 'legend', { action }));
    advance(b);
    switch (op.commandId) {
      case 'ironbloom':
        assert.ok(hero.stanceUntil > b.now);
        break;
      case 'glassbone':
        assert.ok(b.sim.legends.unit(hero.sensor)?.isDecoy);
        assert.ok(b.sim.legends.canAct(0, { action: 2 }));
        break;
      case 'chitin':
        assert.ok(b.sim.legends.unit(hero.heart)?.isDecoy);
        break;
      case 'aurelia':
        assert.ok(hero.photo?.shields.some(([id, amount]) => b.sim.unitById.get(id)?.type === 'tank' && amount > 0));
        break;
      case 'rustborn':
        assert.equal(hero.parts, 3);
        assert.ok(rigs.every((u) => u.hp === u.maxHp));
        break;
    }
    const bundle = captureCampaignCheckpointBundle(target(b), { checkpointId: op.id + ':practice' });
    const retry = deploy();
    const restore = restoreCampaignCheckpointBundle(target(retry), serializeCampaignCheckpointBundle(bundle), {
      expectedMissionId: op.id,
      isRetry: true,
    });
    assert.ok(restore.ok);
    advance(retry);
    advance(b);
    assert.deepEqual(retry.sim.legends.serialize(), b.sim.legends.serialize());
    assert.equal(retry.sim.legends.roster.length, 1);
    assert.ok(retry.sim.legends.get(0)!.ready[action] > retry.now);
    assert.equal(retry.sim.executeNetCommand(0, 'legend', { action }), false);
  });
}

test('an engineer can recover a disabled Legend without losing its name or spawning a second one', () => {
  const b = battle('I4');
  advance(b, 0.2);
  const hero = b.sim.legends.get(0)!;
  const oldId = hero.id;
  b.strike(b.sim.legends.unit(oldId));
  advance(b, 0.2);
  assert.equal(hero.id, 0);
  assert.equal(b.sim.relics.relics.length, 1);
  const drop = b.sim.relics.relics[0];
  assert.equal(drop.source, 'legend');
  assert.equal(drop.carrierId, null);
  const saved = captureCampaignCheckpointBundle(target(b), { checkpointId: 'ironbloom-04:recovery' });
  const retry = battle('I4');
  assert.ok(restoreCampaignCheckpointBundle(target(retry), serializeCampaignCheckpointBundle(saved)).ok);
  advance(retry);
  assert.deepEqual(
    retry.sim.relics.relics.map((r) => r.id),
    [drop.id]
  );
  const engineer = b.units.find((u) => u.team === 0 && u.isEngineer)!;
  Object.assign(engineer, { x: hero.x, z: hero.z });
  advance(b, 8.2);
  assert.ok(hero.id && hero.id !== oldId);
  assert.equal(b.sim.legends.roster.length, 1);
  assert.equal(b.sim.relics.relics.length, 1);
  assert.equal(b.rt.getFlag('campaign:named_unit:' + hero.id), 'FORTY-SEVEN');
  assert.ok(b.sim.legends.signatureAvailable(hero));
});
