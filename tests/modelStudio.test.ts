import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { decodeGenesis } from '../src/dev/sandbox/genesis.js';
import { fixture } from './genesisFixture.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { prepareModel } from '../src/engine/render/modelStudio.js';
import type { ComicRenderer } from '../src/engine/renderer.js';
import type { ModelPartLike } from '../src/engine/render/programsAndBuffers.js';
import { BUILDINGS, UNITS } from '../src/game/config.js';

test('the character catalog builds complete, finite game meshes independently of the playable roster', () => {
  const models = decodeGenesis(fixture());
  assert.equal(models[0].id, 'june');
  assert.equal(new Set(models.map((c) => c.id)).size, models.length);
  for (const c of models) {
    assert.equal(c.kind, 'character');
    assert.ok(c.name && c.role);
    assert.ok(!UNITS[c.id] && !BUILDINGS[c.id]);
    assert.equal(c.parts.body.mesh, c.mesh);
    for (const { mesh } of Object.values(c.parts)) {
      assert.ok(mesh.triangleCount > 0);
      assert.equal(mesh.triangleCount * 3, mesh.indices.length);
      assert.equal(mesh.vertexCount * VERTEX_STRIDE, mesh.vertices.length);
      assert.ok(mesh.indices.every((i) => i < mesh.vertexCount));
      assert.ok(mesh.vertices.every(Number.isFinite));
      const v = mesh.vertices;
      for (let i = 0; i < v.length; i += VERTEX_STRIDE) {
        const length = Math.hypot(v[i + 3], v[i + 4], v[i + 5]);
        assert.ok(Math.abs(1 - length) < 1e-4, 'normals must remain unit length for the cel and ink passes');
      }
    }
  }
});

test('studio framing fits all visible parts at any turntable angle without changing the model', () => {
  const [c] = decodeGenesis(fixture());
  const parts: ModelPartLike[] = Object.entries(c.parts).map(([role, p]) => ({
    role,
    pivot: p.pivot,
    vertices: p.mesh.vertices,
    indexCount: p.mesh.indices.length,
    vao: {},
  }));
  const original = structuredClone(parts);
  const renderer = { _shouldSkipPart: () => false } as unknown as ComicRenderer;
  const frame = prepareModel(renderer, { parts }, c.id, 'ironbloom', 'characters');
  assert.equal(frame.parts, parts.length);
  assert.equal(
    frame.triangles,
    parts.reduce((total, p) => total + p.indexCount / 3, 0)
  );
  let bottom = Infinity;
  for (const [index, p] of parts.entries()) {
    const m = frame.list[0]._partMats![index]!;
    const vertices = p.vertices!;
    for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
      const x = m[0] * vertices[i] + m[12],
        y = m[5] * vertices[i + 1] + m[13],
        z = m[10] * vertices[i + 2] + m[14];
      bottom = Math.min(bottom, y);
      assert.ok(Math.hypot(x, y, z) < frame.distance * Math.sin(0.45 / 2));
    }
  }
  assert.ok(Math.abs(bottom - frame.floorY) < 0.0001);
  assert.deepEqual(parts, original);
});
