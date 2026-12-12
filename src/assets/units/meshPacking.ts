import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';
import type { CpuMesh } from '../models.js';

/**
 * Flat-shaded triangle soup repeats complete vertices along panel diagonals.
 * Weld bit-identical vertices only. Sharing positions across different normals,
 * UVs or paint would round off the inked edges and break team-color seams.
 */
export function packUnitMesh(mesh: CpuMesh): void {
  const { vertices, indices, vertexCount } = mesh;
  if (vertexCount < 6) return;
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const table = new Uint32Array(1 << Math.ceil(Math.log2(vertexCount * 2)));
  const mask = table.length - 1;
  const remap = new Uint32Array(vertexCount);
  let count = 0;
  for (let i = 0; i < vertexCount; i++) {
    const start = i * VERTEX_STRIDE;
    let hash = 0;
    for (let j = 0; j < VERTEX_STRIDE; j++) hash = Math.imul(hash ^ bits[start + j], 16777619);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (table[slot]) {
      const offset = (table[slot] - 1) * VERTEX_STRIDE;
      let k = 0;
      while (k < VERTEX_STRIDE && bits[start + k] === bits[offset + k]) k++;
      if (k === VERTEX_STRIDE) break;
      slot = (slot + 1) & mask;
    }
    if (!table[slot]) {
      const dest = count * VERTEX_STRIDE;
      if (dest !== start) for (let j = 0; j < VERTEX_STRIDE; j++) bits[dest + j] = bits[start + j];
      table[slot] = ++count;
    }
    remap[i] = table[slot] - 1;
  }
  if (count === vertexCount) return;
  for (let i = 0; i < indices.length; i++) indices[i] = remap[indices[i]];
  mesh.vertexCount = count;
  mesh.vertices = vertices.slice(0, count * VERTEX_STRIDE);
}
