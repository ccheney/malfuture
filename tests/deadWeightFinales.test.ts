import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { advance, battle, order } from './deadWeightArmiesSupport.js';
import { fieldReport, warMarkers } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import {
  captureCampaignCheckpointBundle,
  restoreCampaignCheckpointBundle,
  serializeCampaignCheckpointBundle,
  type CampaignCheckpointSimLike,
} from '../src/game/campaign/checkpoints.js';
import { canBoardDropship } from '../src/game/sim/airliftRules.js';
import { aliveBed } from '../src/game/sim/operations/war/brood/colony.js';
import { type Battle } from '../src/game/sim/operations/war/battle.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function play(code: string) {
  const op = OPERATIONS.find((o) => o.code === code)!;
  return battle(code, 'standard', false, warSeed(op.id));
}
function pickUp(b: Battle, team = 0) {
  const relic = b.sim.relics.relics[0];
  const runner = b.units.find(
    (u) => u.team === team && u.type === 'droid' && u.hp > 0 && !b.sim.legends.special(u.id)
  )!;
  assert.ok(runner, 'need ordinary infantry');
  runner.x = relic.x;
  runner.z = relic.z;
  assert.ok(b.sim.relics.tryPickup(runner, relic.id));
  assert.equal(relic.carrierTeam, team);
  return runner;
}
function secure(b: Battle) {
  const bearer = pickUp(b),
    yard = b.building('yard')!;
  bearer.x = yard.x;
  bearer.z = yard.z;
  assert.ok(b.sim.relics.trySocket(bearer, yard));
  return yard;
}
function sim(b: Battle) {
  return b.sim as unknown as CampaignCheckpointSimLike;
}
function can(b: Battle, id: string) {
  return !!fieldReport(b.rt)?.actions.some((a) => a.id === id && a.available);
}

test('Pentad has one original. A socket supplies custody but no economy or command currency', () => {
  for (const code of ['I9', 'G9', 'C9', 'A9', 'R9']) {
    const b = play(code);
    const system = b.sim.relics;
    assert.equal(system.relics.length, 1, code);
    const original = system.relics[0];
    assert.equal(original.id, b.flag('original'));
    assert.equal(system.spawnRelicAt!(original.x, original.z, { source: 'pentad', force: true }), null);
    assert.equal(system.spawnRelicAt!(original.x, original.z, { source: 'cache', force: true }), null);
    const before = system.getTeamBonuses(0);
    secure(b);
    assert.equal(system.getTeamCoreCount(0), 1);
    assert.deepEqual(system.getTeamBonuses(0), before);
    assert.equal(system.sacrificeCore(0, original.id), false);
    assert.equal(system.replenishAt, 0);
    if (code === 'R9')
      assert.equal(
        system.installCommandCore(
          b.units.find((u) => u.team === 0 && u.type === 'leviathan')!,
          original.id
        ),
        false
      );
    assert.equal(system.relics.length, 1);
    advance(b, 0.3);
    assert.equal(system.ascendance?.active, false);
  }
});

test('a fallen Legend leaves recoverable loot at Pentad without granting custody of the original', () => {
  for (const code of ['I9', 'G9', 'C9', 'A9', 'R9']) {
    const b = play(code);
    advance(b);
    const system = b.sim.relics;
    const original = system.relics[0];
    b.strike(b.sim.legends.unit(b.sim.legends.get(0)!.id));
    assert.equal(system.relics.length, 2, code);
    const drop = system.relics[1];
    const runner = b.units.find((u) => u.team === 0 && u.type === 'droid')!;
    Object.assign(runner, { x: drop.x, z: drop.z });
    assert.ok(!system.tryPickup(runner, drop.id));
    drop.cooldown = 0;
    assert.ok(system.tryPickup(runner, drop.id));
    const yard = b.building('yard')!;
    Object.assign(runner, { x: yard.x, z: yard.z });
    assert.ok(system.trySocket(runner, yard));
    advance(b, 0.3);
    assert.equal(b.flag('original'), original.id);
    assert.equal(original.carrierId, null);
    assert.equal(original.socketBuildingId, null);
    assert.equal(b.n('lastOwner', -1), -1);
    assert.equal(drop.socketBuildingId, yard.id);
    assert.equal(system.ascendance?.active, false);
  }
});

test('Bearer loses stealth and airlift privileges. The same Core drops on death and can be stolen back', () => {
  const b = play('A9'),
    vault = b.sim.relics;
  const ship = b.unit('flight1')!;
  const body = b.units.find((u) => u.team === 0 && u.type === 'droid' && !b.sim.legends.special(u.id))!;
  const base = body.speed;
  body.stealthed = true;
  assert.ok(canBoardDropship(body, ship));
  const u = pickUp(b);
  assert.equal(u.id, body.id);
  assert.equal(u.stealthed, false);
  assert.equal(u.speed, base * 0.65);
  assert.equal(canBoardDropship(u, ship), false);
  const core = vault.relics[0];
  const original = core.id;
  b.strike(u);
  assert.equal(core.carrierId, null);
  core.cooldown = 0;
  const rival = pickUp(b, 1);
  const room = b.building('plate')!;
  rival.x = room.x;
  rival.z = room.z;
  assert.ok(vault.trySocket(rival, room));
  assert.equal(core.socketTeam, 1);
  const thief = b.units.find((x) => x.type === 'engineer' && x.team === 0)!;
  thief.x = room.x;
  thief.z = room.z;
  assert.equal(vault.infiltrateSocket!(thief, room).length, 1);
  assert.equal(core.carrierId, thief.id);
  assert.equal(core.id, original);
  assert.equal(vault.relics.length, 1);
  assert.equal(thief.relicSpeedMult, 0.65);
});

test('A9 names who pays for the landing before either order is confirmed', () => {
  const b = play('A9');
  secure(b);
  b.seize('range');
  advance(b, 0.25);
  order(b, 'arm-a');
  advance(b);
  assert.match(fieldReport(b.rt)!.threat, /213 lives at Triad/);
  assert.ok(!b.flag('transfer'));
  order(b, 'cancel');
  b.strike('coupler1');
  b.strike('coupler2');
  advance(b, 0.25);
  order(b, 'arm-b');
  advance(b);
  assert.match(fieldReport(b.rt)!.threat, /flagship.*trench.*spare Triad/);
  assert.ok(!b.flag('transfer'));
  assert.ok(b.unit('flagship'));
});

test('Hostile firing deadlines stay visible after a rival steals the Core during a confirmed transfer', () => {
  for (const code of ['A9', 'C9']) {
    const b = play(code);
    const yard = secure(b);
    b.seize(code === 'A9' ? 'range' : 'clamps');
    advance(b, 0.25);
    order(b, 'arm-a');
    advance(b);
    order(b, 'confirm');
    advance(b, 0.5);
    const before = b.n('mass');
    assert.ok(before > 0);
    const thief = b.spawn(1, b.cell(yard), ['engineer'])[0];
    thief.x = yard.x;
    thief.z = yard.z;
    const relics = b.sim.relics;
    assert.equal(relics.infiltrateSocket!(thief, yard).length, 1);
    const socket = b.building('plate')!;
    thief.x = socket.x;
    thief.z = socket.z;
    assert.ok(relics.trySocket(thief, socket));
    advance(b, 1.25);
    const report = fieldReport(b.rt)!;
    assert.equal(b.n('mass'), before);
    assert.match(report.metric, /Paused/);
    assert.match(report.threat, /firing in 85s/);
    assert.ok(report.threat.endsWith('cut ' + (code === 'A9' ? 'A5' : 'E1')));
    b.strike('link1');
    advance(b);
    assert.match(fieldReport(b.rt)!.threat, /return line offline/);
  }
});

test('State, binary guest and retry keep the original, its socket, split orders and load in sync', () => {
  const b = battle('G9');
  const yard = secure(b);
  b.seize('receiver');
  b.seize('west');
  b.seize('east');
  advance(b, 0.25);
  assert.ok(can(b, 'arm-a'));
  assert.ok(can(b, 'arm-b'));
  assert.equal(b.sim.executeNetCommand(0, 'campaign_field_order', { order: 'confirm' }), false);
  const bundle = serializeCampaignCheckpointBundle(
    captureCampaignCheckpointBundle(sim(b), { checkpointId: b.op.id + ':dw:2' })
  );
  order(b, 'arm-a');
  assert.equal(b.flag('transfer'), undefined);
  assert.equal(can(b, 'arm-a'), false);
  advance(b);
  assert.ok(can(b, 'confirm'));
  order(b, 'confirm');
  advance(b, 1);
  assert.ok(b.n('mass') > 0 && b.n('mass') < 1);
  yard.poweredOff = true;
  advance(b, 0.15);
  const paused = b.n('mass');
  advance(b, 0.8);
  assert.equal(b.n('mass'), paused);
  yard.poweredOff = false;
  advance(b, 0.3);
  assert.ok(b.n('mass') > paused);
  const target = battle('G9');
  assert.ok(target.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  const client = battle('G9', 'standard', true);
  const packet = decodeBinarySnapshot(encodeBinarySnapshot(b.sim.packNetSnapshot(0))!);
  assert.ok(client.sim.applyNetSnapshot(packet!));
  for (const copy of [target, client]) {
    assert.equal(copy.sim.relics.relics.length, 1);
    assert.equal(copy.sim.relics.relics[0].socketBuildingId, yard.id);
    assert.equal(copy.flag('choice'), 'A');
    assert.equal(copy.flag('transfer'), true);
    assert.equal(copy.flag('mass'), b.flag('mass'));
  }
  order(b, 'cancel');
  assert.equal(b.n('mass'), 0);
  assert.equal(b.flag('transfer'), false);
  advance(b);
  order(b, 'arm-b');
  assert.equal(b.flag('choice'), 'B');
  assert.equal(restoreCampaignCheckpointBundle(sim(b), bundle, { expectedMissionId: b.op.id, isRetry: true }).ok, true);
  const restored = b.sim.campaignRuntime!;
  assert.equal(restored.getFlag('dw:choice'), undefined);
  assert.equal(restored.getFlag('dw:transfer'), undefined);
  assert.equal(restored.getFlag('dw:win'), undefined);
  assert.equal(b.sim.relics.relics[0].socketBuildingId, yard.id);
});

test('R9 identifies the exposed cradle before hookup and flags critical damage on the map', () => {
  const b = play('R9');
  advance(b, 0.25);
  const cradle = b.unit('cradle')!;
  assert.equal(fieldReport(b.rt)!.threat, 'Defend the cradle at C3.');
  cradle.hp = cradle.maxHp * 0.4;
  advance(b);
  assert.ok(fieldReport(b.rt)!.pins.some((p) => p.label === 'Booster cradle' && p.cell === 'C3' && p.urgent));
  b.spawn(0, 'C3', ['towrig']);
  advance(b, 0.25);
  order(b, 'hitch');
  advance(b);
  assert.doesNotMatch(fieldReport(b.rt)!.threat, /Defend the cradle/);
});

test('R9 Coil calls Sunday on the first tow, even if the player releases and reattaches the cable', () => {
  const b = play('R9');
  b.spawn(0, 'C3', ['towrig']);
  advance(b, 0.2);
  assert.ok(!b.radioSent('R9'));
  order(b, 'hitch');
  assert.ok(b.radioSent('R9'));
  advance(b);
  order(b, 'throw');
  advance(b);
  order(b, 'hitch');
  assert.equal(readFieldLog(b.rt).filter((e) => e.voice === 'dw-command-R9').length, 1);
});

test('taking the deep conduit seals active breaches and rules out fresh ones behind the convoy', () => {
  const b = play('R9');
  b.strike('yard');
  b.sim.time = 35;
  advance(b);
  assert.equal(b.flag('mouth:back'), 'warning');
  assert.ok(b.owns('mouth:back', 2));
  b.seize('link2');
  advance(b);
  assert.equal(b.flag('mouth:back'), 'sealed');
  assert.ok(!b.get('mouth:back'));
  b.sim.time = 63;
  advance(b);
  assert.ok(!b.ended);
  assert.ok(!b.get('mouth:bay'));
  assert.equal(b.flag('mouth:bay'), undefined);
});

test('The C9 scout reveals the opening tow ambush, then the firing line disappears back into fog', () => {
  const b = play('C9');
  advance(b, 2.5);
  assert.ok(b.flag('once:ambush'));
  assert.ok(fieldReport(b.rt)?.pins.some((p) => p.label === 'Nexus' && p.cell === 'A4'));
  advance(b, 4);
  assert.ok(b.visible(b.at('C2')));
  assert.ok(!b.visible(b.at('E5')));
  advance(b, 8);
  assert.ok(!b.visible(b.at('C2')));
  assert.ok(fieldReport(b.rt)?.pins.some((p) => p.label === 'Nexus'));
});

test('C9 lets a hostile battery shatter the clamp shield, then ranges the fixed socket until the spotter dies', () => {
  const b = play('C9');
  advance(b, 9);
  assert.ok(b.building('clamps')!.shieldHp);
  assert.equal(b.flag('batteryTarget'), 'D2');
  assert.ok(!b.radioSent('C9'));
  assert.ok(fieldReport(b.rt)?.pins.some((p) => p.cell === 'D2' && p.urgent));
  advance(b, 13);
  assert.ok(!b.get('shield'));
  assert.equal(b.building('clamps')!.shieldHp, 0);
  assert.equal(b.flag('batteryTarget'), 'C3');
  assert.deepEqual(
    readFieldLog(b.rt)
      .filter((e) => e.voice === 'dw-command-C9')
      .map((e) => e.cell),
    ['C3']
  );
  assert.ok(fieldReport(b.rt)?.pins.some((p) => p.cell === 'C3' && p.label.startsWith('Salvo')));
  order(b, 'blind-west');
  advance(b);
  assert.ok(!b.get('spot'));
  assert.ok(!fieldReport(b.rt)?.pins.some((p) => p.label.startsWith('Salvo')));
  const left = b.n('clock:heavy');
  advance(b, 8);
  assert.equal(b.n('clock:heavy'), left);
  assert.equal(b.building('clamps')!.shieldHp, 0);
}, 20000);

test('C9 can spend the west healing ground to save the enemy pylon. EMP still opens the clamps.', () => {
  const b = play('C9');
  advance(b, 1);
  assert.ok(can(b, 'blind-west') && aliveBed(b, 'B3', 11));
  order(b, 'blind-west');
  assert.ok(!aliveBed(b, 'B3', 11));
  advance(b, 17);
  assert.equal(b.owns('shield', 1), true);
  assert.ok(!b.radioSent('C9'));
  assert.ok(!fieldReport(b.rt)?.threat.includes('West guns'));
  const pylon = b.building('shield')!;
  const clamps = b.building('clamps')!;
  assert.ok(clamps.shieldHp);
  pylon.empTimer = 2;
  advance(b);
  assert.equal(clamps.shieldHp, 0);
  advance(b, 3.1);
  assert.ok(clamps.shieldHp);
  b.seize('shield', 3);
  advance(b);
  assert.equal(clamps.shieldHp, 0);
}, 20000);

test('Neither a public signal nor its position marker discloses unseen enemies', () => {
  const b = play('C9');
  const item = b.sim.relics.relics[0];
  assert.equal(b.sim.teams.length, 5);
  assert.equal(new Set(b.sim.teams.map((t) => t.faction)).size, 5);
  advance(b, 0.3);
  const before = JSON.stringify(b.rt.getState().flags);
  const hidden = warMarkers(b.rt, b.sim.map, { isWorldVisible: () => false });
  const signal = hidden.find((p) => p.label === 'SINGULARITY CORE');
  assert.ok(signal);
  const center = b.sim.map.campaign.cells[signal.coord].worldCenter;
  assert.equal(signal.x, center.x);
  assert.equal(signal.z, center.z);
  assert.equal(JSON.stringify(b.rt.getState().flags), before);
  assert.equal(item.id, b.n('original'));
});

test('The radio orders require an actual live choice, obey pause, and cannot be doubled up', () => {
  const b = play('I1');
  const u = b.units.find((x) => x.type === 'tank' && x.team === 0)!;
  Object.assign(u, b.at('C3'));
  advance(b, 0.15);
  assert.ok(can(b, 'drop-hopper'));
  const press = () => b.sim.executeNetCommand(0, 'campaign_field_order', { order: 'drop-hopper' });
  b.rt.setBriefingPaused(true);
  assert.equal(press(), false);
  b.rt.setBriefingPaused(false);
  assert.equal(press(), true);
  assert.equal(press(), false);
  assert.equal(b.sim.executeNetCommand(1, 'campaign_field_order', { order: 'drop-hopper' }), false);
  advance(b);
  assert.ok(b.get('hopper') && b.get('press'));
  assert.equal(press(), false);
  advance(b, 1.1);
  assert.equal(b.get('hopper'), undefined);
  assert.equal(b.get('press'), undefined);
  assert.equal(press(), false);
});
