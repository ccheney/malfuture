import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { warSeed, type WarFlags } from '../src/game/campaign/deadWeight/scenario.js';
import { armed, type Battle } from '../src/game/sim/operations/war/battle.js';
import { glassbone } from '../tools/deadWeightGlass.js';
import { runTrial } from '../tools/deadWeightTrial.js';
import { advance, battle, order } from './deadWeightArmiesSupport.js';

function deploy(code: string, flags?: WarFlags) {
  const op = OPERATIONS.find((o) => o.code === code)!;
  return battle(code, 'standard', false, warSeed(op.id), flags);
}

function can(b: Battle, order: string) {
  return !!fieldReport(b.rt)?.actions.some((a) => a.id === order && a.available);
}

test('I8 breaching the wall with a squad near the cab still leaves the rescue order to the player', () => {
  const b = deploy('I8', { 'dw:result:I5:shelter': true });
  const cab = b.building('cab')!;
  assert.equal(b.flag('manual:' + cab.id), true);
  for (const key of ['gun0', 'gun1', 'gun2', 'wall']) b.seize(key);
  b.strike('eye1');
  const soldier = b.units.find((u) => u.team === 0 && u.type === 'droid')!;
  for (const guard of b.enemy(cab, 22)) b.strike(guard);
  Object.assign(soldier, { x: cab.x + 5, z: cab.z });
  advance(b, 0.15);
  assert.equal(b.get('eye0'), undefined);
  assert.equal(b.ended, false);
  assert.ok(can(b, 'free-venn') && can(b, 'magazine'));
  order(b, 'free-venn');
  assert.equal(b.flag('result:I8:venn'), true);
  assert.equal(b.flag('plan:I8'), 'A');
});

test('I9 capturing the return line stops both the warning and the lethal shot until enemy power returns', () => {
  const b = deploy('I9');
  b.set('pass', true);
  advance(b, 0.1);
  assert.match(fieldReport(b.rt)!.threat, /Flagship firing/);
  b.reset('pass', 0.1);
  b.seize('link1');
  advance(b, 0.3);
  assert.equal(b.n('clock:pass'), 0.1);
  assert.doesNotMatch(fieldReport(b.rt)!.threat, /Flagship firing/);
  assert.equal(b.ended, false);
  b.seize('link1', 1);
  b.building('link1')!.empTimer = 2;
  advance(b, 0.3);
  assert.equal(b.n('clock:pass'), 0.1);
  b.building('link1')!.empTimer = 0;
  advance(b, 0.3);
  assert.equal(b.flag('lost'), true);
  assert.match(String(b.flag('reason')), /flagship fired/);
});

test('G1 a visible bike can turn a battery by peeling away from the assault group', () => {
  const b = deploy('G1');
  const [lead, wing] = b.units.filter((u) => u.team === 0 && u.type === 'scout');
  const gun = b.building('cross')!;
  assert.equal(b.cell(gun), 'D2');
  Object.assign(lead, { x: gun.x + 8, z: gun.z });
  Object.assign(wing, { x: gun.x + 8, z: gun.z + 4 });
  b.scan('D2', 3, 12, 1);
  advance(b, 0.2);
  assert.equal(b.n('clock:traverse:cross'), 0);
  Object.assign(wing, b.at('C5'));
  advance(b, 0.2);
  assert.equal(b.flag('lure:cross'), lead.id);
  assert.ok(b.n('clock:traverse:cross') > 0);
  b.strike('light');
  advance(b);
  assert.ok(gun.empTimer > 0);
});

test('G3 losing the lift buyer diverts an unsold rack and leaves the destroyed truck recoverable', () => {
  const b = deploy('G3');
  advance(b, 0.2);
  b.strike('lot1');
  advance(b);
  assert.equal(b.flag('once:diversion'), true);
  assert.ok(fieldReport(b.rt)?.pins.some((p) => p.label === 'Rack route' && p.cell === 'D3' && p.urgent));
  assert.equal(b.n('melted'), 0);
  assert.ok(!b.flag('done1'));
  assert.ok(!can(b, 'bid') && b.player.credits >= 1350);
  advance(b, 11);
  assert.ok(can(b, 'bid') && b.sim.stats[0].harvested > 0);
  const funds = b.player.credits;
  order(b, 'bid');
  assert.equal(b.player.credits, funds - 1350);
  assert.equal(b.n('banked'), 1);
  assert.equal(b.flag('done0'), true);
  assert.ok(!fieldReport(b.rt)?.pins.some((p) => p.cell === 'D3' && p.urgent));
});

test('G3 the auction draws the second truck and a real armored defense into the kill zone', () => {
  let intercepted = false;
  const result = runTrial('G3', glassbone.G3A, {
    observe(b) {
      if (b.flag('bought') && b.near('lot1', 'C3', 9) && b.enemy('C3', 20).some((u) => u.type === 'tank')) {
        intercepted = true;
      }
    },
  });
  assert.ok(intercepted && result.sim.stats[0].kills > 0);
  assert.equal(result.n('melted'), 0);
  assert.equal(result.flag('plan:G3'), 'A');
  assert.ok(result.flag('done1'));
}, 20000);

test('G3 taking out the lift stops a moving convoy without paying for either rack', () => {
  const b = deploy('G3');
  advance(b, 48);
  const truck = b.unit('lot0')!;
  assert.ok(truck.moveGoal);
  b.strike('lift');
  advance(b, 0.2);
  assert.ok(!truck.moveGoal);
  advance(b, 8);
  assert.ok(!truck.moveGoal && !b.flag('bought'));
  const raid = runTrial('G3', glassbone.G3B);
  assert.equal(raid.flag('plan:G3'), 'B');
  assert.equal(raid.n('banked'), 2);
  assert.ok(!raid.flag('bought') && raid.sim.stats[0].kills > 0);
}, 20000);

test('G6 a broken sonar alerts its own square and a hidden pack does not report its position', () => {
  for (const key of ['west', 'east']) {
    const b = deploy('G6');
    const point = b.at('E3');
    const hunter = b.units.find((u) => u.team === 1 && armed(u) && !u.flying)!;
    Object.assign(hunter, point);
    b.strike(key);
    b.set('decoy', true);
    advance(b, 0.15);
    assert.equal(b.flag('diverted'), true);
    assert.equal(b.visible(hunter), false);
    assert.doesNotMatch(fieldReport(b.rt)!.opportunity, /Chitin/);
    const log = readFieldLog(b.rt);
    assert.equal(log.find((e) => e.message.includes('Without the sonar'))?.cell, key === 'west' ? 'B2' : 'D2');
    assert.ok(!log.some((e) => e.message.includes('pack reached')));
    b.scan(point, 3, 12);
    advance(b, 0.4);
    assert.match(fieldReport(b.rt)!.opportunity, /Chitin/);
    assert.equal(readFieldLog(b.rt).filter((e) => e.message.includes('pack reached')).length, 1);
  }
});

test('G7 aborting or losing the mast discards partial transmissions, including across a change of file', () => {
  const b = deploy('G7');
  b.seize('mast');
  for (const key of ['rig1', 'rig2', 'original', 'copy']) b.strike(key);
  for (const u of b.enemy(b.get('mast')!, 22)) b.strike(u);
  advance(b, 0.15);
  assert.equal(b.radioSent('G7'), undefined);
  order(b, 'uncut');
  advance(b, 0.5);
  assert.ok(b.n('hold:send') > 0);
  assert.ok(b.radioSent('G7'));
  order(b, 'abort');
  assert.equal(b.n('hold:send'), 0);
  advance(b);
  order(b, 'forgery');
  advance(b, 0.2);
  assert.ok(b.n('hold:send') > 0 && b.n('hold:send') < 0.5);
  assert.equal(readFieldLog(b.rt).filter((e) => e.voice === 'dw-command-G7').length, 1);
  b.strike('mast');
  advance(b);
  assert.equal(b.flag('channel'), '');
  assert.equal(b.n('hold:send'), 0);
});

test('G8 Pell recalls the socket codes to the baths even with five earlier arrivals in range', () => {
  const b = deploy('G8');
  advance(b, 0.1);
  const hero = b.sim.legends.get(0)!;
  const pell = b.sim.legends.unit(hero.id)!;
  b.strike('archive');
  const center = b.at('C3');
  Object.assign(pell, { x: center.x + 5, z: center.z });
  // This survivor is behind Pell in the roster and the only eligible
  // passenger at the breach. The rest of the squad closes in afterwards.
  const [runner] = b.spawn(0, 'C3', ['droid']);
  advance(b, 0.15);
  assert.equal(b.n('courier'), runner.id);
  const squad = b.units.filter((u) => u.team === 0 && u.type === 'droid' && u.id !== runner.id);
  for (const [i, u] of squad.entries()) Object.assign(u, { x: center.x + i * 2, z: center.z + 4 });
  assert.ok(squad.length >= 5);
  assert.equal(hero.sensor, 0);
  assert.ok(b.sim.executeNetCommand(0, 'legend', { action: 2 }));
  assert.equal(hero.channel?.target, b.n('site:mirror'));
  assert.equal(hero.channel?.passengers.length, 5);
  assert.equal(hero.channel?.passengers[0], runner.id);
  advance(b, 3.2);
  assert.equal(b.cell(runner), 'B3');
  assert.equal(b.flag('plan:G8'), 'A');
});

test('G8 breaking the baths or flooding the route cancels the recall without disabling Street Eyes', () => {
  for (const key of ['mirror', 'valve']) {
    const b = deploy('G8');
    advance(b, 0.1);
    const hero = b.sim.legends.get(0)!;
    assert.ok(b.sim.executeNetCommand(0, 'legend', { action: 2 }));
    b.strike(key);
    advance(b, 0.1);
    assert.equal(hero.channel, null);
    hero.ready[2] = 0;
    assert.equal(b.sim.legends.canAct(0, { action: 2 }), false);
    assert.ok(b.sim.executeNetCommand(0, 'legend', { action: 0 }));
    assert.ok(b.sim.executeNetCommand(0, 'legend', { action: 2 }));
    assert.equal(b.sim.legends.get(0)!.channel?.target, hero.sensor);
  }
});

test('G8 only extraction through the mirror earns A, and destroyed mirrors disappear from the escape choices', () => {
  for (const exit of ['B3', 'E3', 'lost'] as const) {
    const b = deploy('G8');
    assert.equal(b.flag('manual:' + b.building('archive')!.id), true);
    b.strike('archive');
    if (exit === 'lost') b.strike('mirror');
    const runner = b.units.find((u) => u.team === 0 && u.type === 'droid')!;
    Object.assign(runner, b.at('C3'));
    advance(b);
    assert.equal(b.flag('courier'), runner.id);
    assert.equal(fieldReport(b.rt)?.opportunity, exit === 'lost' ? 'Drain open.' : 'Mirror baths or drain.');
    Object.assign(runner, b.at(exit === 'lost' ? 'E3' : exit));
    advance(b);
    assert.equal(b.flag('plan:G8'), exit === 'B3' ? 'A' : 'B');
  }
});

test('G9 Ironbloom responds to the uncut order even before the receiver changes hands', () => {
  const b = deploy('G9', { 'dw:plan:G7': 'A' });
  const receiver = b.building('receiver')!;
  assert.equal(receiver.team, 1);
  b.reset('volley:battery', 0.05);
  advance(b, 0.15);
  assert.ok(receiver.hp < receiver.maxHp);
  const hospital = b.building('hospital')!;
  assert.equal(hospital.hp, hospital.maxHp);
});

test('G9 the forgery diverts Ironbloom once and does not divert Aurelia', () => {
  const b = deploy('G9', { 'dw:plan:G7': 'B' });
  const hospital = b.building('hospital')!;
  b.reset('volley:battery', 0.05);
  advance(b, 0.15);
  assert.equal(hospital.hp, hospital.maxHp);
  b.reset('volley:shore', 0.05);
  advance(b, 0.15);
  assert.ok(hospital.hp < hospital.maxHp);
  const before = hospital.hp;
  b.reset('volley:battery', 0.05);
  advance(b, 0.15);
  assert.ok(hospital.hp < before);
});
