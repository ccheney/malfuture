import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { computeEdgeDistances } from '../src/engine/meshEdges.js';

type Point = [number, number, number];

/** Flat-shaded panels: two triangles each, with corners of their own as the model builder makes them. */
function mesh(panels: Point[][]): { vertices: Float32Array; indices: Uint32Array } {
  const vertices: number[] = [];
  for (const [a, b, c, d] of panels) {
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const length = Math.hypot(...n);
    for (const p of [a, b, c, a, c, d]) {
      vertices.push(...p, ...n.map((value) => value / length), ...new Array(VERTEX_STRIDE - 6).fill(0));
    }
  }
  return {
    vertices: new Float32Array(vertices),
    indices: Uint32Array.from({ length: panels.length * 6 }, (_, i) => i),
  };
}

/** A strip of 2 by 1 panels, each turned by `degrees` from the one before. */
function strip(panels: number, degrees: number): Point[][] {
  const faces: Point[][] = [];
  let [x, y] = [0, 0];
  for (let i = 0; i < panels; i++) {
    const angle = (i * degrees * Math.PI) / 180;
    const [nx, ny] = [x + 2 * Math.cos(angle), y + 2 * Math.sin(angle)];
    faces.push([
      [x, y, 0],
      [nx, ny, 0],
      [nx, ny, 1],
      [x, y, 1],
    ]);
    [x, y] = [nx, ny];
  }
  return faces;
}

const distance = (value: number): number => (value === 0 ? Infinity : (1 - value / 65535) * 16);

test('mesh edges: a lone panel is bounded by its rim and not by its diagonal', () => {
  const { vertices, indices } = mesh(strip(1, 0));
  const edges = computeEdgeDistances(vertices, indices);
  // Side s of a triangle lies opposite its corner s. The first triangle is rim, diagonal, rim.
  const ownSide = [0, 1, 2].map((s) => distance(edges[s * 4 + s]));
  assert.ok(Math.abs(ownSide[0] - 2) < 1e-3, 'the far rim is two units away');
  assert.equal(ownSide[1], Infinity, 'the diagonal lies inside the panel');
  assert.ok(Math.abs(ownSide[2] - 1) < 1e-3, 'the near rim is one unit away');
  assert.ok(distance(edges[4]) < 1e-3, 'the second corner sits on the far rim');
});

test('mesh edges: a gentle turn is one surface and a sharp one is a corner', () => {
  // The first triangle's side 0 is its join with the next panel.
  const seam = (degrees: number): number => {
    const { vertices, indices } = mesh(strip(2, degrees));
    return distance(computeEdgeDistances(vertices, indices)[0]);
  };
  assert.equal(seam(20), Infinity);
  assert.ok(Math.abs(seam(60) - 2) < 1e-3);
});

test('mesh edges: a mesh reads the same whatever was worked out before it', () => {
  const small = mesh(strip(3, 50));
  const alone = computeEdgeDistances(small.vertices, small.indices);
  const large = mesh(strip(400, 41));
  const largeAlone = computeEdgeDistances(large.vertices, large.indices);
  assert.deepEqual(computeEdgeDistances(small.vertices, small.indices), alone);
  assert.deepEqual(computeEdgeDistances(large.vertices, large.indices), largeAlone);
  assert.ok(
    alone.some((value) => value > 0 && value < 65535),
    'the small mesh has corners to compare'
  );
});
