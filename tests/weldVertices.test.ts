import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
import { forEachWeldedCorner, weldVertices } from '../src/engine/weldVertices.js';

function points(list: [number, number, number][]): Float64Array {
  const vertices = new Float64Array(list.length * VERTEX_STRIDE);
  list.forEach((p, i) => vertices.set(p, i * VERTEX_STRIDE));
  return vertices;
}

function groups(vertices: Float64Array, grain: number): number[][] {
  const found: number[][] = [];
  forEachWeldedCorner(vertices, grain, (corners, count) => {
    found.push([...corners.subarray(0, count)].map((offset) => offset / VERTEX_STRIDE));
  });
  return found;
}

test('welded corners: vertices at one position are visited together, in the order they were added', () => {
  const vertices = points([
    [0, 0, 0],
    [1, 2, 3],
    [-0, 0, -0],
    [1, 2, 3.4],
    [1.0001, 2, 3],
    [0, 0, 0],
  ]);
  assert.deepEqual(groups(vertices, 1024), [[0, 2, 5], [1, 4], [3]]);
  assert.deepEqual(groups(vertices, 1), [
    [0, 2, 5],
    [1, 3, 4],
  ]);
  assert.deepEqual(groups(new Float64Array(0), 1024), []);
});

test('welded corners: a large grid matches a direct comparison, whatever came before it', () => {
  const list = Array.from({ length: 6000 }, (_, i): [number, number, number] => [
    ((i * 7) % 19) / 8,
    ((i * 5) % 23) / 8 - 1,
    ((i * 11) % 3) / 2048,
  ]);
  const byPosition = new Map<string, number[]>();
  list.forEach((p, i) => byPosition.set(p.join(), [...(byPosition.get(p.join()) ?? []), i]));
  const expected = [...byPosition.values()];
  assert.ok(expected.length > 1000 && expected.length < 2000, 'positions repeat');
  assert.deepEqual(groups(points(list), 2048), expected);
  const small = list.slice(0, 40);
  assert.deepEqual(
    [...weldVertices(points(small), 40, 2048).subarray(0, 40)],
    [...small.map((p) => small.findIndex((other) => other.join() === p.join()))]
  );
  assert.deepEqual(groups(points(list), 2048), expected);
});

test('welded corners: positions that differ along a single axis stay apart', () => {
  for (const axis of [0, 1, 2]) {
    const list = Array.from({ length: 6000 }, (_, i) => {
      const p: [number, number, number] = [5, 5, 5];
      p[axis] = i * 37 - 90000;
      return p;
    });
    assert.deepEqual(
      groups(points(list), 1),
      list.map((_, i) => [i])
    );
  }
});
