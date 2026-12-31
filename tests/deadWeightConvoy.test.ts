import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { isCampaignConvoyUnit } from '../src/game/campaign/deadWeight/convoy.js';
import { isArmyUnit } from '../src/game/tacticalGauntletSystem.js';
import { advance, battle, order } from './deadWeightArmiesSupport.js';

test('ordinary full-army moves leave the record and decoy in the siding until the switch is thrown', () => {
  const b = battle('G4');
  advance(b, 1);
  const cars = ['car', 'twin', 'engine', 'second'].map((k) => b.unit(k)!);
  for (const u of cars) assert.ok(isCampaignConvoyUnit(b.sim, u.id));
  const army = b.units.filter((u) => u.team === 0 && isArmyUnit(u) && !isCampaignConvoyUnit(b.sim, u.id));
  const pell = b.sim.legends.get(0)!;
  assert.equal(pell.faction, 'glassbone');
  assert.deepEqual(
    army.filter((u) => b.sim.legends.special(u.id)).map((u) => u.id),
    [pell.id]
  );
  assert.equal(army.filter((u) => !b.sim.legends.special(u.id)).length, 7);
  for (const u of cars) assert.equal(b.sim.legends.eligibleAlly(u, 0), false);
  assert.ok(army.some((u) => b.sim.legends.eligibleAlly(u, 0)));
  b.send(
    army.map((u) => u.id),
    'B2'
  );
  advance(b, 12);
  for (const u of cars) assert.equal(b.cell(u), 'E3');
  order(b, 'twin');
  advance(b, 8);
  assert.notEqual(b.cell(cars[1]), 'E3');
  assert.equal(b.cell(cars[0]), 'E3');
});

test('only the specific field-controlled loads are excluded from bulk selection', () => {
  for (const [code, keys] of [
    ['A5', ['cannon']],
    ['A9', ['flagship', 'flight1', 'flight2']],
    ['R9', ['cradle']],
    ['I6', []],
    ['C6', []],
  ] as const) {
    const b = battle(code);
    const special = b.units.filter((u) => isCampaignConvoyUnit(b.sim, u.id)).map((u) => u.id);
    assert.deepEqual(
      special,
      keys.map((k) => b.unit(k)!.id),
      code
    );
  }
});
