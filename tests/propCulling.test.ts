import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { ClipPlanes, packVisibleProps, propRadius } from '../src/engine/render/propCulling.js';
import type { PropBatch } from '../src/engine/render/programsAndBuffers.js';

test('camera clipping retains shadow casters, overlaps and instance order, including across camera changes', () => {
  const matrix = Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1);
  const camera = new ClipPlanes();
  const light = new ClipPlanes();
  assert.equal(camera.update(matrix), true);
  assert.equal(camera.update(matrix), false);
  matrix[12] = -6;
  light.update(matrix);
  const data = new Float32Array([6, 11, 0, 1.4, -3, 5.1, 0].flatMap((x, i) => [x, 0, 0, i === 6 ? 0 : 1, 0, 0, 0, i]));
  const batch = {
    radius: 0.5,
    chunks: [{ bitLo: 1, bitHi: 0, data }],
    instData: new Float32Array(data.length),
    _dirty: false,
  } as unknown as PropBatch;
  const pack = () => packVisibleProps(batch, { camera, light }, 1, 0, 1, 0, true);
  const ids = () => Array.from({ length: batch.visibleCount }, (_, i) => batch.instData[i * 8 + 7]);
  assert.ok(pack());
  assert.deepEqual(ids(), [2, 3, 0, 5]);
  assert.equal(batch.camVisibleCount, 2);
  assert.equal(pack(), false);
  camera.update(matrix);
  assert.ok(pack());
  assert.deepEqual(ids(), [0, 5]);
  assert.equal(batch.camVisibleCount, 2);
  assert.equal(packVisibleProps(batch, undefined, 1, 0, 1, 0, true), true);
  assert.deepEqual(ids(), [0, 1, 2, 3, 4, 5]);
});

test('prop bounds enclose rotating geometry at full building height and fail open without vertex data', () => {
  const vertex = new Float32Array(14);
  vertex[0] = 1;
  vertex[6] = 5;
  vertex[12] = 10;
  const part = { vao: null, indexCount: 3 };
  assert.equal(propRadius([part], 1), Infinity);
  assert.ok(propRadius([{ ...part, vertices: vertex }], 1.18) >= 9 * 1.18);
});
