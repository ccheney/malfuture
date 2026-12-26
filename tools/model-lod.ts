import type { CpuMesh } from '../src/assets/models.js';
import { weldVertices } from '../src/engine/weldVertices.js';

/** Keep each connected surface whole. Only distant, detached, unlit details
 * smaller than a fraction of a tile disappear. Sharing one index prefix avoids
 * allocating a second VAO or drawing holes in a hull. */
export function distantGeometry({ vertices, indices, vertexCount }: CpuMesh) {
  if (indices.length <= 1200) return { indices };
  const parent = weldVertices(vertices, vertexCount, 4096).slice(0, vertexCount);
  function root(v: number): number {
    while (parent[v] !== v) {
      parent[v] = parent[parent[v]];
      v = parent[v];
    }
    return v;
  }
  for (let i = 0; i < indices.length; i += 3) {
    const a = root(indices[i]);
    parent[root(indices[i + 1])] = a;
    parent[root(indices[i + 2])] = a;
  }
  const min = new Float32Array(vertexCount * 3).fill(Infinity);
  const max = new Float32Array(vertexCount * 3).fill(-Infinity);
  const keep = new Uint8Array(vertexCount);
  for (let i = 0; i < vertexCount; i++) {
    const r = root(i),
      v = i * 14;
    if (keep[r]) continue;
    if (vertices[v + 11] > 0 || vertices[v + 12] >= 9.5 || vertices[v + 13] !== 0) keep[r] = 1;
    for (let j = 0; j < 3; j++) {
      const p = 3 * r + j;
      min[p] = Math.min(min[p], vertices[v + j]);
      max[p] = Math.max(max[p], vertices[v + j]);
      if (max[p] - min[p] >= 0.15) keep[r] = 1;
    }
  }
  const sorted = indices.slice();
  let next = 0,
    lodCount = 0;
  for (const visible of [1, 0]) {
    for (let i = 0; i < indices.length; i += 3) {
      if (keep[root(indices[i])] !== visible) continue;
      sorted[next++] = indices[i];
      sorted[next++] = indices[i + 1];
      sorted[next++] = indices[i + 2];
    }
    if (visible) {
      if (next === 0 || next === indices.length) return { indices };
      lodCount = next;
    }
  }
  return { indices: sorted, lodCount };
}
