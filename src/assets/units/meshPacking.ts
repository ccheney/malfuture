import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';
import type { CpuMesh } from '../models.js';

/**
 * Flat-shaded triangle soup repeats complete vertices along panel diagonals.
 * Weld bit-identical vertices only. Sharing positions across different normals,
 * UVs or paint would round off the inked edges and break team-color seams.
 */
export function packUnitMesh(mesh: CpuMesh, triplanar = false): void {
  const { vertices, indices, vertexCount } = mesh;
  if (vertexCount < 6) return;
  const bits = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  // Triplanar shaders derive UVs from position. Keep the original UV bits for
  // animated parts whose pivots live there, and preserve all paint/normal seams.
  const keys = triplanar ? bits.slice() : bits;
  if (triplanar)
    for (let i = 0; i < vertices.length; i += VERTEX_STRIDE) {
      if (vertices[i + 12] < 9.5) keys[i + 6] = keys[i + 7] = 0;
      for (let k = 0; k < 6; k++) keys[i + k] = Math.round(vertices[i + k] * (k < 3 ? 1e6 : 1e5));
    }
  const table = new Uint32Array(1 << Math.ceil(Math.log2(vertexCount * 2)));
  const mask = table.length - 1;
  const remap = new Uint32Array(vertexCount);
  let count = 0;
  for (let i = 0; i < vertexCount; i++) {
    const start = i * VERTEX_STRIDE;
    let hash = 0;
    for (let j = 0; j < VERTEX_STRIDE; j++) hash = Math.imul(hash ^ keys[start + j], 16777619);
    let slot = (hash ^ (hash >>> 16)) & mask;
    while (table[slot]) {
      const offset = (table[slot] - 1) * VERTEX_STRIDE;
      let k = 0;
      while (k < VERTEX_STRIDE && keys[start + k] === keys[offset + k]) k++;
      if (k === VERTEX_STRIDE) break;
      slot = (slot + 1) & mask;
    }
    if (!table[slot]) {
      const dest = count * VERTEX_STRIDE;
      if (dest !== start)
        for (let j = 0; j < VERTEX_STRIDE; j++) {
          bits[dest + j] = bits[start + j];
          if (triplanar) keys[dest + j] = keys[start + j];
        }
      table[slot] = ++count;
    }
    remap[i] = table[slot] - 1;
  }
  if (count === vertexCount) return;
  for (let i = 0; i < indices.length; i++) indices[i] = remap[indices[i]];
  mesh.vertexCount = count;
  mesh.vertices = vertices.slice(0, count * VERTEX_STRIDE);
}

function equalBuffer(a: Uint32Array | Uint16Array, b: Uint32Array | Uint16Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** Repeated wheels, mirrored rigs with identical local pivots and feed parcels can
 * share geometry. The pose, parent and draw parameters remain per part. */
export function sharedUnitMesh(mesh: CpuMesh, bySize: Map<number, CpuMesh[]>): CpuMesh {
  const group = bySize.get(mesh.vertexCount);
  if (!group) {
    bySize.set(mesh.vertexCount, [mesh]);
    return mesh;
  }
  const v = mesh.vertices;
  for (const other of group) {
    const w = other.vertices;
    if (mesh === other) return mesh;
    if (mesh.triangleCount !== other.triangleCount || v[0] !== w[0] || v[1] !== w[1] || v[2] !== w[2]) continue;
    if (
      equalBuffer(
        new Uint32Array(v.buffer, v.byteOffset, v.length),
        new Uint32Array(w.buffer, w.byteOffset, w.length)
      ) &&
      equalBuffer(mesh.indices, other.indices)
    )
      return other;
  }
  group.push(mesh);
  return mesh;
}
