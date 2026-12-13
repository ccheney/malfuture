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

test('prop uploads reuse a resident tail, bound changed rows and invalidate hidden edits', () => {
  const chunk = (bitLo: number, bitHi: number, ...ids: number[]) => ({
    bitLo,
    bitHi,
    data: new Float32Array(ids.flatMap((id) => [id, -0, 0, 1, 0, 0, 0, id])),
  });
  const high = 0x80000000;
  const chunks = [chunk(high, 0, 11, 12, 13), chunk(0, 1, 21), chunk(0, high, 31)];
  const batch = { chunks, instData: new Float32Array(40), visibleCount: 0, _dirty: true } as unknown as PropBatch;
  const gpu = new Float32Array(40);
  const pack = (lo: number, hi: number, shadowHi: number, expected: number[], camera: number) => {
    const upload = packVisibleProps(batch, undefined, lo, hi, high, shadowHi | hi, true);
    batch._dirty = false;
    const { uploadStart, uploadEnd } = batch.visibility!;
    if (upload) gpu.set(batch.instData.subarray(uploadStart, uploadEnd), uploadStart);
    assert.equal(batch.camVisibleCount, camera);
    assert.equal(batch.visibleCount, expected.length);
    assert.deepEqual(
      Array.from({ length: expected.length }, (_, i) => gpu[i * 8 + 7]),
      expected
    );
    assert.deepEqual(gpu.slice(0, expected.length * 8), batch.instData.slice(0, expected.length * 8));
    return upload ? [uploadStart, uploadEnd] : null;
  };
  assert.deepEqual(pack(high, 0, 1, [11, 12, 13, 21], 3), [0, 32]);
  assert.deepEqual(pack(high, 0, high | 1, [11, 12, 13, 21, 31], 3), [32, 40]);
  assert.equal(pack(high, 0, 1, [11, 12, 13, 21], 3), null);
  assert.equal(pack(high, 0, high | 1, [11, 12, 13, 21, 31], 3), null);
  assert.deepEqual(pack(0, 1, high, [21, 11, 12, 13, 31], 1), [0, 32]);
  assert.equal(pack(0, 1, 0, [21, 11, 12, 13], 1), null);
  chunks[2].data[1] = 9;
  batch._dirty = true;
  pack(0, 1, 0, [21, 11, 12, 13], 1);
  assert.deepEqual(pack(0, 1, high, [21, 11, 12, 13, 31], 1), [32, 40]);
  assert.equal(gpu[33], 9);
  chunks[0].data[11] = 0;
  batch._dirty = true;
  pack(0, 1, high, [21, 11, 13, 31], 1);
  assert.equal(packVisibleProps(batch, undefined, 0, 0, 0, 0, false), false);
  assert.equal(batch.visibleCount, 0);
  assert.equal(packVisibleProps(batch, undefined, 0, 0, 0, 0, false), false);
  assert.equal(pack(0, 1, high, [21, 11, 13, 31], 1), null);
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
