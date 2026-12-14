import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { decodeGenesis } from '../src/dev/sandbox/genesis.js';
import { fixture } from './genesisFixture.js';
import { localCharacterPreview } from '../vite.config.js';

test('only June and Mara are imported with independent meshes and sleeves', () => {
  const models = decodeGenesis(fixture());
  assert.deepEqual(
    models.map((c) => c.id),
    ['june', 'mara']
  );
  assert.equal(models[0].parts.body.mesh.vertices[2], 3);
  assert.equal(models[1].parts.body.mesh.vertices[2], 0);
  for (const model of models) {
    assert.deepEqual(model.parts.body.mesh.indices, Uint32Array.of(0, 1, 2));
    assert.ok(model.parts.sleeves.mesh.triangleCount > 0);
  }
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
