import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { visibleHitFlash } from '../src/engine/render/hitFlash.js';

test('a fresh hit pops, then steady damage settles to a light tint', () => {
  const entity = { hitFlash: 1 };
  assert.equal(visibleHitFlash(entity, 1, 10, false), 1);
  const settled = visibleHitFlash(entity, 1, 10.5, false);
  assert.ok(settled > 0.1 && settled < 0.35, `steady fire keeps the paint visible (${settled})`);
  assert.equal(entity.hitFlash, 1, 'drawing never changes the simulation value');
});

test('a hit after a pause pops again', () => {
  const entity = {};
  visibleHitFlash(entity, 1, 4, false);
  assert.equal(visibleHitFlash(entity, 0, 5, false), 0);
  assert.equal(visibleHitFlash(entity, 1, 6, false), 1);
});

test('reduced motion never shows the full flash', () => {
  assert.ok(visibleHitFlash({}, 1, 2, true) < 0.35);
});
