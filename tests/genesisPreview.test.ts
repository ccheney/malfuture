import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { decodeGenesis } from '../src/dev/sandbox/genesis.js';
import { fixture } from './genesisFixture.js';
import { localCharacterPreview } from '../vite.config.js';

test('the two Genesis looks share the figure and rebase hair indices independently', () => {
  const [june, mara, sol, studio, pixie] = decodeGenesis(fixture());
  assert.equal(june.parts.body.mesh.vertices[2], 12);
  assert.equal(mara.parts.body.mesh.vertices[2], 9);
  assert.equal(sol.parts.body.mesh.vertices[2], 6);
  assert.deepEqual(sol.parts.body.mesh.indices, Uint32Array.of(0, 1, 2));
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
    [28, 5],
    [36, 0],
    [44, 0],
    [48, 0x7fc00000],
    [data.byteLength - 4, 2],
    [data.byteLength - 4, 15],
  ]) {
    const broken = data.slice(0);
    new DataView(broken).setUint32(offset, value, true);
    assert.throws(() => decodeGenesis(broken), /Genesis/);
  }
  assert.equal(localCharacterPreview().apply, 'serve');
});
