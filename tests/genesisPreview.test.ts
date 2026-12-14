import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { decodeGenesis } from '../src/dev/sandbox/genesis.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { localCharacterPreview } from '../vite.config.js';

// Synthetic triangles only. The licensed model is never a test dependency.
function fixture() {
  const data = new ArrayBuffer(24 + 6 * 4 * (VERTEX_STRIDE + 1));
  const header = new DataView(data);
  header.setUint32(0, 0x47394d46);
  [2, 6, 6, 3, 3].forEach((n, i) => header.setUint32(4 + i * 4, n, true));
  const v = new Float32Array(data, 24, 6 * VERTEX_STRIDE);
  for (let i = 0; i < 6; i++) v.set([i % 2, i % 3, i, 0, 0, 1], i * VERTEX_STRIDE);
  new Uint32Array(data, 24 + v.byteLength).set([0, 1, 2, 3, 4, 5]);
  return data;
}
test('the two Genesis looks share the figure and rebase hair indices independently', () => {
  const [studio, pixie] = decodeGenesis(fixture());
  assert.equal(studio.parts.body, pixie.parts.body);
  assert.equal(pixie.parts.hair.mesh.vertices[2], 3);
  assert.deepEqual(pixie.parts.hair.mesh.indices, Uint32Array.of(0, 1, 2));
  assert.ok(studio.parts.accessories.mesh.triangleCount > 0);
  assert.ok(studio.parts.accessories.mesh.vertices.every(Number.isFinite));
});
test('the sandbox rejects invalid preview headers, lengths, geometry and cross-part indices', () => {
  const data = fixture();
  for (const size of [0, 16, 24, data.byteLength - 1])
    assert.throws(() => decodeGenesis(data.slice(0, size)), /Genesis/);
  for (const [offset, value] of [
    [0, 0],
    [4, 1],
    [16, 6],
    [20, 4],
    [24, 0x7fc00000],
    [data.byteLength - 4, 2],
    [data.byteLength - 4, 6],
  ]) {
    const broken = data.slice(0);
    new DataView(broken).setUint32(offset, value, true);
    assert.throws(() => decodeGenesis(broken), /Genesis/);
  }
  assert.equal(localCharacterPreview().apply, 'serve');
});
