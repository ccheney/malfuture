import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { ALERT_PING, fxDronesAndTrafficMethods } from '../src/engine/render/fxDronesAndTraffic.js';
import { setImpactFrameReducedMotion } from '../src/engine/render/postProcess.js';
import type { RendererContext, CameraLike } from '../src/engine/render/programsAndBuffers.js';

function draw(age: number, life: number, still = false) {
  const marks: Parameters<RendererContext['_pushBillboardQuad']>[] = [];
  const renderer = {
    _pushBillboardQuad: (...args: Parameters<RendererContext['_pushBillboardQuad']>) => marks.push(args),
    _pushFxQuadRaw: () => assert.fail('No alert ground rings'),
    _pushVerticalColumn: () => assert.fail('No alert beacon poles'),
    sampleTerrainHeight: () => 0,
  } as unknown as RendererContext;
  setImpactFrameReducedMotion(renderer, still);
  const alertPings = ['attack', 'unit_attack', 'info', 'superweapon'].map((kind, i) => ({
    x: 10 + i * 10,
    z: 15,
    kind,
    life,
    age,
  }));
  alertPings.push({ x: 500, z: 15, kind: 'enemy', life, age });
  fxDronesAndTrafficMethods._pushAlertPingsFx.call(renderer, { alertPings }, {} as CameraLike, 20, {
    minX: 0,
    maxX: 100,
    minZ: 0,
    maxZ: 100,
  });
  return marks;
}

test('Alerts leave no ground stamp, expire quickly and preserve distinct colours', () => {
  const marks = draw(0, 5);
  assert.equal(marks.length, 4);
  assert.equal(new Set(marks.map((m) => m[6])).size, 4);
  assert.ok(marks.every((m) => m[9] === ALERT_PING.mode && m[10] === 0 && m[3] < 1 && m[4] < 1 && m[8] <= 0.6));
  assert.ok(!draw(1, 4).some((m) => m[0] === 20), 'The unit attack alert is gone before one second');
  assert.equal(draw(1.4, 3).length, 0);
  assert.equal(draw(0, 0).length, 0);
});

test('Alerts fade with age and remaining lifetime, and respect reduced motion', () => {
  const full = draw(0, 5)[0];
  assert.ok(draw(0.65, 3)[0][8] < full[8]);
  assert.equal(draw(0, 0.5)[0][8], full[8] * 0.5);
  assert.notEqual(draw(0.5, 4)[0][11], full[11]);
  assert.equal(draw(0, 5, true)[0][11], draw(0.5, 4, true)[0][11]);
});
