import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { createHomeWorks } from '../src/assets/campaign/homeWorks.js';
import { SPIN_PART, VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { TimeOfficeClock } from '../src/engine/render/timeOfficeClock.js';

test('the Time Office reads local wall time including the minute fraction, noon and backwards adjustments', () => {
  const clock = new TimeOfficeClock();
  const hands = clock.angles;
  for (const [h, m, s, hourDegrees, minuteDegrees] of [
    [0, 0, 0, 0, 0],
    [12, 0, 0, 0, 0],
    [15, 15, 0, 97.5, 90],
    [18, 30, 30, 195.25, 183],
    [23, 59, 59, 359.99166667, 359.9],
    [1, 0, 0, 30, 0],
    [9, 45, 0, 292.5, 270],
  ]) {
    const now = new Date(2026, 0, 12, h, m, s).getTime();
    clock.update(now);
    clock.update(now + 999);
    assert.equal(hands, clock.angles);
    assert.ok(Math.abs(hands[0] + (hourDegrees * Math.PI) / 180) < 1e-6);
    assert.ok(Math.abs(hands[1] + (minuteDegrees * Math.PI) / 180) < 1e-6);
  }
});
test('the big clock has two independently animated hands on one hub', () => {
  const mesh = createHomeWorks().campaign_home_ironbloom.mesh!;
  const hands = new Map<number, number>();
  let pivot: number | undefined;
  for (let i = 0; i < mesh.vertices.length; i += VERTEX_STRIDE) {
    const v = mesh.vertices;
    const mode = Math.floor(v[i + 12] / 10 + 0.05);
    if (mode !== SPIN_PART.CLOCK_HOUR && mode !== SPIN_PART.CLOCK_MINUTE) continue;
    pivot ??= v[i + 7];
    assert.equal(v[i + 6], 0);
    assert.equal(v[i + 7], pivot);
    hands.set(mode, Math.max(hands.get(mode) ?? 0, v[i + 1] - pivot));
  }
  assert.equal(hands.size, 2);
  assert.ok(hands.get(SPIN_PART.CLOCK_MINUTE)! > hands.get(SPIN_PART.CLOCK_HOUR)!);
});
