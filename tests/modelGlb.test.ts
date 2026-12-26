import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { encodeModelGlb } from '../build-tools/bake-models.js';
import { decodeModelGlb } from '../src/assets/modelGlb.js';
import { MeshBuilder } from '../src/engine/meshBuilder.js';
import { computeEdgeDistances } from '../src/engine/meshEdges.js';
import { packVertices, unpackVertices } from '../src/engine/modelVertex.js';

test('the standard GLB scene contains visible meshes and restores shared animated rigs', () => {
  const builder = new MeshBuilder();
  builder.addBox(0, 1, 2, 1, 1, 1, { emissive: 1.5, blinkMode: 2, specHatch: 0.25, factionMask: -2 });
  builder.markSpinRange(0, 1, -1.5, 2);
  const mesh = builder.build();
  const glb = encodeModelGlb({
    props: {
      sample: {
        id: 'sample',
        mesh,
        parts: {
          body: { mesh, pivot: [0, 1, 2], parent: null },
          rotor: { mesh, pivot: [1, 1, 1], parent: 'body', footContact: Float32Array.of(0.5) },
        },
      },
    },
  });
  assert.equal(glb.toString('ascii', 0, 4), 'glTF');
  const metadata = JSON.parse(glb.toString('utf8', 20, 20 + glb.readUInt32LE(12)));
  assert.equal(metadata.asset.version, '2.0');
  assert.equal(metadata.meshes.length, 1);
  assert.equal(metadata.nodes.length, 3);
  const bytes = new Uint8Array(glb).buffer;
  const model = decodeModelGlb(bytes).props!.sample;
  assert.equal(model.mesh, model.parts.rotor.mesh);
  assert.deepEqual(model.parts.rotor.footContact, Float32Array.of(0.5));
  const decoded = model.mesh!;
  assert.deepEqual(decoded.indices, mesh.indices);
  assert.equal(decoded.indices.buffer, bytes);
  const baked = (decoded as typeof decoded & { baked: import('../src/engine/modelVertex.js').BakedGeometry }).baked;
  assert.deepEqual(baked.packed, packVertices(mesh.vertices));
  assert.deepEqual(baked.edges, computeEdgeDistances(mesh.vertices, mesh.indices));
  const unpacked = unpackVertices(baked.packed);
  for (let k = 0; k < mesh.vertices.length; k++) assert.ok(Math.abs(mesh.vertices[k] - unpacked[k]) < 0.005);
  assert.throws(() => decodeModelGlb(bytes.slice(0, -1)));
});
