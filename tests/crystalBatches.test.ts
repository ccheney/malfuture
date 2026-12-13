import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { gatherCrystalInstances } from '../src/engine/render/crystalBatches.js';
import { encodeObjectId } from '../src/engine/render/programsAndBuffers.js';

function crystalRenderer() {
  const storage = () => new Float32Array(512 * 8);
  const resized = new WeakMap<Float32Array, Float32Array>();
  const resident = (handle: Float32Array) => resized.get(handle) ?? handle;
  let target: Float32Array | null = null;
  const uploads: number[][] = [];
  const ctx = {
    mapSize: 64,
    mapWorldSize: 128,
    _ambientCullBounds: { minX: 0, minZ: 0, maxX: 128, maxZ: 128 },
    _viridianMesh: {},
    _voltaicMesh: {},
    _crystalInstVbo: storage(),
    _voltaicInstVbo: storage(),
    crystalInstData: storage(),
    _voltaicInstData: storage(),
    viridianInstCount: 0,
    voltaicInstCount: 0,
    sampleTerrainHeight: () => 1,
    gl: {
      bindBuffer(_type: number, b: Float32Array | null) {
        target = b;
      },
      getBufferSubData() {},
      bufferData(_type: number, bytes: number) {
        assert.ok(target);
        resized.set(target, new Float32Array(bytes / 4));
      },
      bufferSubData(_type: number, offset: number, src: Float32Array, start: number, length: number) {
        assert.ok(target);
        resident(target).set(src.subarray(start, start + length), offset / 4);
        uploads.push([offset, length * 4]);
      },
    },
  };
  const draw = (sim: Parameters<typeof gatherCrystalInstances>[0]) => {
    uploads.length = 0;
    gatherCrystalInstances.call(ctx as unknown as ThisParameterType<typeof gatherCrystalInstances>, sim, 0);
    assert.equal(target, null);
    const va = ctx.viridianInstCount * 8;
    const vb = ctx.voltaicInstCount * 8;
    assert.deepEqual(resident(ctx._crystalInstVbo).subarray(0, va), ctx.crystalInstData.subarray(0, va));
    assert.deepEqual(resident(ctx._voltaicInstVbo).subarray(0, vb), ctx._voltaicInstData.subarray(0, vb));
    return uploads;
  };
  return { ctx, draw };
}

test('crystal uploads preserve cell order, signed zeros and the resident prefix across camera changes', () => {
  const { ctx, draw } = crystalRenderer();
  const data = new Float32Array(42).subarray(2);
  for (const [i, x] of [114, 5, 22, 9, 127].entries()) data.set([x, 2, 7, 1, 0, 0, i === 4 ? 2 : 1, 0], i * 8);
  const cs = { instanceCount: 5, instanceData: data, renderVersion: 1 };
  const sim = { crystalSim: cs };
  assert.deepEqual(draw(sim), [
    [0, 128],
    [0, 32],
  ]);
  const vir = ctx.crystalInstData;
  assert.deepEqual([vir[0], vir[8], vir[16], vir[24]], [5, 9, 22, 114]);
  assert.equal(vir[7], Math.fround(encodeObjectId(181)));
  assert.equal(ctx._voltaicInstData[6], 1);

  cs.renderVersion++;
  assert.deepEqual(draw(sim), []);
  data[3 * 8 + 3] = 0.7;
  data[2 * 8 + 5] = -0;
  cs.renderVersion++;
  assert.deepEqual(draw(sim), [[32, 64]]);
  assert.ok(Object.is(vir[21], -0));
  ctx._ambientCullBounds.maxX = 15;
  assert.deepEqual(draw(sim), []);
  assert.equal(ctx.viridianInstCount, 2);
  assert.equal(ctx.voltaicInstCount, 0);
  data[1] = 8;
  cs.renderVersion++;
  assert.deepEqual(draw(sim), []);
  ctx._ambientCullBounds.maxX = 128;
  assert.deepEqual(draw(sim), [[96, 32]]);
  assert.equal(vir[25], 8);

  data[6] = 3;
  cs.renderVersion++;
  assert.deepEqual(draw(sim), [[0, 64]]);
  assert.equal(ctx.viridianInstCount, 3);
  assert.equal(ctx.voltaicInstCount, 2);
  assert.equal(ctx._voltaicInstData[6], 2);
  ctx._crystalInstVbo = new Float32Array(vir.length);
  assert.deepEqual(draw(sim), [[0, 96]]);
  ctx._voltaicMesh = ctx._viridianMesh;
  draw(sim);
  assert.equal(ctx.viridianInstCount, 5);
  assert.equal(ctx.voltaicInstCount, 0);
  assert.deepEqual(vir.slice(24, 27), new Float32Array([114, 8, 7]));
});

test('each mesh grows its own storage without replacing the buffer referenced by the VAO', () => {
  const { ctx, draw } = crystalRenderer();
  const vir = ctx._crystalInstVbo;
  const vol = ctx._voltaicInstVbo;
  const n = 1100;
  const data = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) data.set([i % 127, 2, 5, 1, i, 0, 1, 0], i * 8);
  const cs = { instanceData: data, instanceCount: 16, renderVersion: 1 };
  const sim = { crystalSim: cs };
  draw(sim);
  cs.instanceCount = n;
  cs.renderVersion++;
  assert.deepEqual(draw(sim), [[0, n * 32]]);
  assert.equal(ctx.viridianInstCount, n);
  assert.equal(ctx._crystalInstVbo, vir);
  assert.equal(ctx._voltaicInstData.length, 512 * 8);
  const large = ctx.crystalInstData;
  for (let i = 0; i < n; i++) data[i * 8 + 6] = 2;
  cs.renderVersion++;
  assert.deepEqual(draw(sim), [[0, n * 32]]);
  assert.equal(ctx.voltaicInstCount, n);
  assert.equal(ctx._voltaicInstVbo, vol);
  assert.equal(ctx.crystalInstData, large);
  assert.deepEqual(draw(sim), []);
});

test('replacement sources and preview lists can grow beyond the initial crystal capacity', () => {
  const { ctx, draw } = crystalRenderer();
  const n = 311;
  const data = new Float32Array(n * 8);
  for (let i = 0; i < n; i++) data.set([5, 0, 1, 1, 0, 0, 1, 0], i * 8);
  const cs = { instanceCount: n, instanceData: data, renderVersion: 4 };
  draw({ crystalSim: cs });
  assert.equal(ctx.viridianInstCount, n);
  const replacement = data.slice();
  replacement[310 * 8 + 2] = 96;
  replacement[310 * 8 + 4] = 1.25;
  draw({ crystalSim: { ...cs, instanceData: replacement } });
  assert.equal(ctx.crystalInstData[310 * 8 + 4], 1.25);
  draw({ crystals: Array.from({ length: n }, (_, i) => ({ x: 7, z: 8, yaw: i, type: 'voltaic' })) });
  assert.equal(ctx.voltaicInstCount, n);
  assert.equal(ctx._voltaicInstData[310 * 8 + 4], 310);
  draw({ crystals: { amount: [1, 0, 3], variant: [1, 0, 3] } });
  assert.equal(ctx.viridianInstCount, 1);
  assert.equal(ctx.voltaicInstCount, 1);
  assert.equal(ctx._voltaicInstData[6], 2);
  draw({ crystalSim: cs });
  assert.equal(ctx.viridianInstCount, n);
  assert.equal(ctx.voltaicInstCount, 0);
  assert.equal(ctx.crystalInstData[310 * 8 + 4], 0);
});
