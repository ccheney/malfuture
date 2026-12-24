import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { uploadMesh } from '../src/engine/gl.js';
import { reuploadModelMeshes } from '../src/engine/render/modelMeshes.js';

test('a restored context uploads a mesh once, however many parts and models share it', () => {
  let uploads = 0;
  const gl = new Proxy({} as Record<string, unknown>, {
    get: (_, name) => () => {
      if (name === 'createVertexArray') uploads++;
      return {};
    },
  }) as unknown as WebGL2RenderingContext;
  const mesh = uploadMesh(gl, { vertices: new Float32Array(14 * 3), indices: new Uint32Array([0, 1, 2]) });
  const parts = Array.from({ length: 5 }, () => ({ ...mesh, _batchGeometry: mesh }));
  const bare = { vao: mesh.vao, vbo: {}, ebo: {} };
  uploads = 0;
  reuploadModelMeshes(gl, { units: { tank: { parts } }, props: { wall: { mesh } }, debris: { bare } });
  assert.equal(uploads, 1);
  assert.ok(parts.every((part) => part.vbo === mesh.vbo && part._batchGeometry === mesh));
  assert.deepEqual(bare, { vao: null, vbo: null, ebo: null }, 'a dead handle with no geometry behind it is dropped');
});
