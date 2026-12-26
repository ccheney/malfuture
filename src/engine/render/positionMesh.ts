/** The outline program reads each position eight times. Face normals,
 * UVs and colors split most procedural model vertices at material seams. */
import { VERTEX_STRIDE_FLOATS } from '../gl.js';
import { meshData } from '../meshStore.js';
import type { ModelPartLike } from './programsAndBuffers.js';

export const POSITION_STRIDE_BYTES = 3 * Float32Array.BYTES_PER_ELEMENT;

export function packPartPositions(part: Pick<ModelPartLike, 'vertices' | 'indices' | 'indexCount' | 'stored'>) {
  const { indexCount } = part;
  const { vertices, indices } = meshData(part);
  if (
    !(vertices instanceof Float32Array) ||
    !(indices instanceof Uint32Array || indices instanceof Uint16Array) ||
    indices.length !== indexCount
  )
    return null;
  const count = vertices.length / VERTEX_STRIDE_FLOATS;
  // WebGL 2 reserves index 65535 for primitive restart.
  if (!Number.isInteger(count) || !count || count > 65535 || !indexCount) return null;
  const source = new Uint32Array(vertices.buffer, vertices.byteOffset, vertices.length);
  const slots = new Uint32Array(1 << Math.ceil(Math.log2(count * 2)));
  const mask = slots.length - 1;
  const xyz = new Uint32Array(count * 3);
  const elements = new Uint16Array(indexCount);
  let used = 0;

  for (let i = 0; i < indexCount; i++) {
    const v: number = indices[i] * VERTEX_STRIDE_FLOATS;
    if (v >= source.length) return null;
    const x = source[v],
      y = source[v + 1],
      z = source[v + 2];
    // Probe by hash, then compare all three float bit patterns. Keep
    // signed zero and every source triangle in its original order.
    const hash = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    let slot: number = (hash ^ (hash >>> 16)) & mask;
    while (slots[slot]) {
      const j = (slots[slot] - 1) * 3;
      if (xyz[j] === x && xyz[j + 1] === y && xyz[j + 2] === z) break;
      slot = (slot + 1) & mask;
    }
    if (!slots[slot]) {
      const j = used * 3;
      xyz[j] = x;
      xyz[j + 1] = y;
      xyz[j + 2] = z;
      slots[slot] = ++used;
    }
    elements[i] = slots[slot] - 1;
  }
  return { vertices: new Float32Array(xyz.buffer, 0, used * 3), indices: elements };
}

export function uploadPartPositions(gl: WebGL2RenderingContext, part: ModelPartLike) {
  const packed = packPartPositions(part);
  if (!packed) return null;
  const vbo = gl.createBuffer();
  const ebo = gl.createBuffer();
  if (!vbo || !ebo) {
    if (vbo) gl.deleteBuffer(vbo);
    if (ebo) gl.deleteBuffer(ebo);
    return null;
  }
  // The element binding belongs to the VAO. Leave the previous draw's
  // index buffer intact when a new model enters view.
  gl.bindVertexArray(null);
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, packed.vertices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ebo);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, packed.indices, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, null);
  return {
    vbo,
    ebo,
    indexCount: part.indexCount,
    indexType: gl.UNSIGNED_SHORT,
    positionStrideBytes: POSITION_STRIDE_BYTES,
  };
}
