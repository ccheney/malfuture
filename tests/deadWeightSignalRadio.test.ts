import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import { armed, type Battle } from '../src/game/sim/operations/war/battle.js';
import { advance, battle, order } from './deadWeightArmiesSupport.js';

function deploy(code: string) {
  const mission = OPERATIONS.find((op) => op.code === code)!;
  const b = battle(code, 'standard', false, warSeed(mission.id));
  advance(b, 0.4);
  return b;
}

function calls(b: Battle) {
  return readFieldLog(b.rt).flatMap((entry) => (entry.voice ? [[entry.voice, entry.cell]] : []));
}

test('G2 Pell reports the first lost turret once, at the correct amplifier', () => {
  for (const [first, cell, second] of [
    ['low', 'B3', 'high'],
    ['high', 'D3', 'low'],
  ]) {
    const b = deploy('G2');
    b.strike('amp-' + first, 100);
    advance(b);
    assert.ok(b.owns('amp-' + first));
    assert.deepEqual(calls(b), []);
    b.strike('amp-' + first);
    advance(b);
    assert.deepEqual(calls(b), [['dw-command-G2', cell]]);
    // Keep the loss active past the dispatch log's six-second duplicate window.
    advance(b, 7);
    b.strike('amp-' + second);
    advance(b);
    assert.deepEqual(calls(b), [['dw-command-G2', cell]]);
  }
});

test('G4 Pell waits for the west gun to fire on the twin and only calls if the black car is still waiting', () => {
  for (const route of ['wait', 'release early', 'east only']) {
    const b = deploy('G4');
    if (route === 'east only') b.strike('westGun');
    order(b, 'dark');
    order(b, 'twin');
    advance(b, 10);
    const gun = route === 'east only' ? 'eastGun' : 'westGun';
    assert.equal(b.flag('shot:' + gun), 'twin');
    assert.deepEqual(calls(b), []);
    if (route === 'release early') order(b, 'record');
    advance(b, 9);
    assert.ok(b.n('clock:reload:' + gun) > 0);
    assert.equal(!!b.flag('sent:car'), route === 'release early');
    assert.deepEqual(calls(b), route === 'wait' ? [['dw-command-G4', undefined]] : []);
  }
});

function recoverRecording(b: Battle, target: { x: number; z: number }) {
  for (const guard of b.enemy(target, 32).filter(armed)) b.strike(guard);
  const engineer = b.units.find((unit) => unit.team === 0 && unit.type === 'engineer')!;
  Object.assign(engineer, { x: target.x - 6, z: target.z });
  b.sim.issueStop(engineer.id);
  advance(b, 6.5);
}

for (const [code, site, recovered, cell] of [
  ['G5', 'works', 'master', 'E2'],
  ['A8', 'office', 'authority', 'C5'],
] as const) {
  test(code + ' losing the building calls out the recovery route only while the recording is missing', () => {
    for (const acquired of [false, true]) {
      const b = deploy(code);
      if (acquired) recoverRecording(b, b.building(site)!);
      assert.equal(!!b.flag(recovered), acquired);
      assert.deepEqual(calls(b), []);
      b.strike(site);
      advance(b, 0.4);
      assert.deepEqual(calls(b), acquired ? [] : [['dw-command-' + code, cell]]);
      if (code === 'A8') assert.equal(!!b.unit('shunter'), !acquired);
      else assert.equal(!!b.flag('win'), acquired);
    }
  });
}

test('G5 the wreck is recoverable without a false cleanup warning after both teams are killed', () => {
  for (const survivor of [true, false]) {
    const b = deploy('G5');
    b.strike('erase');
    if (!survivor) b.strike('erase2');
    advance(b);
    assert.equal(!!b.unit('erase2'), survivor);
    b.strike('works');
    advance(b, 0.5);
    assert.equal(b.ended, false);
    assert.equal(b.flag('saved'), 1);
    assert.equal(
      readFieldLog(b.rt).some((entry) => entry.message.startsWith('Their cleanup crew')),
      survivor
    );
    assert.deepEqual(calls(b), survivor ? [['dw-command-G5', 'E2']] : []);
    if (!survivor) {
      recoverRecording(b, b.at('E2'));
      assert.equal(b.flag('master'), true);
      assert.equal(b.flag('win'), true);
      assert.deepEqual(calls(b), []);
    }
  }
});

test('G6 Pell needs both a sonar diversion and a visible swarm at the pier, in either order', () => {
  for (const scanFirst of [false, true]) {
    const b = deploy('G6');
    const hunter = b.units.find((unit) => unit.team === 1 && armed(unit) && !unit.flying)!;
    Object.assign(hunter, b.at('E3'));
    const scan = () => {
      b.scan('E3', 3, 12);
      advance(b, 0.5);
    };
    if (scanFirst) scan();
    else order(b, 'divert');
    assert.equal(!!b.flag('diverted'), !scanFirst);
    assert.equal(b.visible(hunter), scanFirst);
    assert.deepEqual(calls(b), []);
    if (scanFirst) order(b, 'divert');
    else scan();
    assert.deepEqual(calls(b), [['dw-command-G6', 'E3']]);
  }
});

test('A1 June calls on the pier impact, never on the ramp hit or a reversed salvo', () => {
  for (const reversed of [false, true]) {
    const b = deploy('A1');
    b.reset('volley', 0.1);
    advance(b, 0.2);
    assert.ok(!b.get('ramp') && b.owns('pier'));
    assert.deepEqual(calls(b), []);
    if (reversed) {
      const scout = b.units.find((unit) => unit.team === 0 && unit.type === 'scout')!;
      Object.assign(scout, b.at('B4'));
      advance(b);
      Object.assign(scout, b.at('B1'));
      advance(b);
      assert.equal(b.flag('bypass'), true);
    }
    b.reset('volley', 0.1);
    advance(b, 0.2);
    assert.equal(b.n('volley'), 2);
    assert.equal(b.owns('pier'), reversed);
    assert.deepEqual(calls(b), reversed ? [] : [['dw-command-A1', undefined]]);
  }
});
