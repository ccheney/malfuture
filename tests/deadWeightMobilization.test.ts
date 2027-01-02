import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { advance, battle, construct, order } from '../tools/deadWeightTrial.js';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { acceptsFieldOrder, fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { warPlans } from '../src/game/campaign/deadWeight/roster.js';
import { assignments, constructionGrant } from '../src/game/sim/operations/war/mobilization.js';
import { openingUnits } from '../src/game/sim/operations/war/deployment.js';

test('each construction chapter introduces a production goal within the available technology', () => {
  for (const op of OPERATIONS) {
    const plan = assignments[op.code];
    const construction = op.index >= 3 && (op.mode === 'Build' || op.mode === 'Mobile');
    assert.equal(!!plan, construction, op.code);
    assert.equal(!!constructionGrant(op), construction, op.code);
    if (!plan) continue;
    const roster = warPlans(op);
    assert.ok(
      plan.works.every((type) => roster.buildings.includes(type)),
      op.code
    );
    if (plan.unit) assert.ok(roster.units.includes(plan.unit), op.code);
    const opening = openingUnits(op);
    assert.ok(
      opening.length <= 9 && !opening.some((type) => ['siege', 'gunship', 'railgun', 'interceptor'].includes(type)),
      op.code
    );
  }
});

test('I3 waits for real construction and a newly trained tank, then starts both clocks together', () => {
  const b = battle('I3');
  const goal = () => fieldReport(b.rt)?.goal;
  advance(b, 25);
  assert.equal(b.n('army:time'), 0);
  assert.equal(b.elapsed, 0);
  assert.deepEqual(goal(), { faction: 'ironbloom', building: 'factory' });
  assert.ok(!acceptsFieldOrder(b.rt, 'move-out'));
  construct(b, ['factory']);
  advance(b, 1);
  assert.deepEqual(goal(), { faction: 'ironbloom', building: 'factory' });
  advance(b, 25);
  assert.deepEqual(goal(), { faction: 'ironbloom', unit: 'tank', trained: 0, total: 1 });
  assert.ok(b.sim.queueProduction(0, 'vehicle', 'tank'));
  assert.ok(!acceptsFieldOrder(b.rt, 'move-out'));
  advance(b, 25);
  assert.equal(goal(), undefined);
  assert.equal(b.n('army:time'), 0);
  order(b, 'move-out');
  assert.ok(!b.flag('staging'));
  assert.ok(b.n('army:time') > 0 && b.n('army:time') < 1);
  advance(b, 3);
  assert.ok(Math.abs(b.elapsed - 3) < 0.1);
  assert.equal(b.n('melted'), 0);
  assert.ok(!acceptsFieldOrder(b.rt, 'move-out'));
});

test('an alternate build order can use the full preparation window without blocking the mission', () => {
  const b = battle('C3');
  const seconds = constructionGrant(b.op)!.seconds;
  advance(b, seconds - 1);
  assert.ok(b.flag('staging') && fieldReport(b.rt)?.goal);
  assert.equal(b.n('army:time'), 0);
  advance(b, 2);
  assert.ok(!b.flag('staging') && !b.ended);
  assert.equal(fieldReport(b.rt)?.goal, undefined);
  assert.ok(b.n('army:time') > 0 && b.n('army:time') < 2);
});
