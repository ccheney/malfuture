import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import { must } from './simBatchHelpers.js';

test('optional status and airlift columns retain their wire positions across deltas', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const unit = must(sim.spawnUnit(0, 'droid', 51, 65));
  let prior = sim.packNetSnapshot();
  const row = () => must(prior.units?.find((r) => r[0] === unit.id));
  assert.equal(row().length, 33);
  const advance = (tail: unknown[]) => {
    prior = reconstructFullNetSnapshot(prior, sim.packNetSnapshot(0, prior));
    assert.deepEqual(row().slice(33), tail);
    assert.deepEqual(prior.units, sim.packNetSnapshot().units);
  };

  unit.boardTargetId = 302;
  advance([null, { boardTargetId: 302 }]);
  unit.maxShieldHp = 20;
  unit.shieldHp = 10.27;
  unit.firingRevealTimer = 1.14;
  unit.vetXp = 5.7;
  const status = { sh: 10.3, msh: 20, fr: 1.1, vxp: 6 };
  advance([status, { boardTargetId: 302 }]);
  unit.boardTargetId = undefined;
  advance([status]);
  unit.maxShieldHp = unit.shieldHp = unit.firingRevealTimer = unit.vetXp = 0;
  advance([]);
});

test('building status follows the last launchpad field and disappears when cleared', () => {
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const [yard, pad] = sim.buildings;
  Object.assign(pad, {
    type: 'launchpad',
    flightCount: 3,
    catchCarriageY: 12.504,
    catchArmClose: 0.853,
    missionPhase: 'booster_return',
  });
  const base = sim.packNetSnapshot();
  const [first, second] = must(base.buildings);
  assert.equal(first.length, 28);
  assert.deepEqual(second.slice(28), [3, 12.5, 0.85, 'booster_return']);

  yard.freezeTimer = 1.23;
  pad.furnaceStacks = 2;
  pad.harmonicTier = 1;
  pad.siphonPower = 3.8;
  pad.armorFractureTimer = 2.18;
  const updated = reconstructFullNetSnapshot(base, sim.packNetSnapshot(0, base));
  const [a, b] = must(updated.buildings);
  assert.deepEqual(a, [...first, { ft: 1.2 }]);
  assert.deepEqual(b, [...second, { fs: 2, ht: 1, sp: 4, af: 2.2 }]);
  assert.deepEqual(updated.buildings, sim.packNetSnapshot().buildings);

  yard.freezeTimer = 0;
  pad.furnaceStacks = pad.harmonicTier = pad.siphonPower = pad.armorFractureTimer = 0;
  const cleared = reconstructFullNetSnapshot(updated, sim.packNetSnapshot(0, updated));
  assert.deepEqual(cleared.buildings, base.buildings);
});
