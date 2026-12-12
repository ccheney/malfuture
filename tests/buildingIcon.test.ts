import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Mat4, projectToScreen } from '../src/engine/math.js';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { fitBuildingIcon } from '../src/engine/render/iconBaker.js';
import type { ModelPartLike } from '../src/engine/render/programsAndBuffers.js';

function segment(start: number[], end: number[]): ModelPartLike {
  const vertices = new Float32Array(2 * VERTEX_STRIDE);
  vertices.set(start);
  vertices.set(end, VERTEX_STRIDE);
  return { vertices, vao: null, indexCount: 2 };
}

test('structure previews center the posed silhouette in perspective without stretching it', () => {
  const projection = Mat4.perspective(Mat4.create(), Math.PI / 6, 1, 0.2, 120);
  const before = projection.slice();
  const pad = segment([-2, -3, -12], [2, -3, -12]);
  const roof = segment([-1, 0, 0], [1, 0, 0]);
  const roofPose = Mat4.fromTRS(Mat4.create(), 1, 1, -10, 0, 0, 0, 1, 1, 1);
  fitBuildingIcon(projection, [pad, roof], [Mat4.create(), roofPose], Mat4.create());

  const corners = (matrix: Float32Array) => [
    projectToScreen(-2, -3, -12, matrix, 96, 96)!,
    projectToScreen(2, 1, -10, matrix, 96, 96)!,
  ];
  const [a, b] = corners(before);
  const [c, d] = corners(projection);
  assert.ok(Math.abs(c.x + d.x - 96) < 0.001);
  assert.ok(Math.abs(c.y + d.y - 96) < 0.001);
  assert.ok(c.x > 3 && c.x < 5);
  assert.ok(Math.abs((b.x - a.x) / (a.y - b.y) - (d.x - c.x) / (c.y - d.y)) < 0.001);
  assert.equal(c.ndcZ, a.ndcZ);
  assert.equal(d.ndcZ, b.ndcZ);
});

test('a GPU-only part keeps the whole icon on the fallback camera', () => {
  const projection = Mat4.create();
  const pad = segment([-0.5, -0.1, 0], [0.5, -0.1, 0]);
  const roof = { vao: null, indexCount: 3 };
  fitBuildingIcon(projection, [pad, roof], [Mat4.create(), Mat4.create()], Mat4.create());
  assert.deepEqual(projection, Mat4.create());
});
