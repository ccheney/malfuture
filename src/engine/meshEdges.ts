/**
 * Finds the hard corners of a flat-shaded mesh so the cel shaders can paint worn edges and inset
 * seams that follow the shape. Each vertex carries its triangle's distance to all three sides.
 * Sides that lie inside a flat or gently curved surface read as far away.
 *
 * The buffer starts zeroed, which means "no corners", and fills in over later frames.
 */
import { VERTEX_STRIDE } from './meshBuilder.js';

/** Largest distance, in model units, that the packed format can hold. */
const RANGE = 16;
/** Neighbouring faces that turn less than about 39 degrees are one surface. */
const FLAT_DOT = 0.78;
const EDGE_ATTRIBUTE = 14;

interface PendingEdges {
  buffer: WebGLBuffer;
  vertices: Float32Array;
  indices: Uint32Array;
}

const edgeBuffers = new WeakMap<WebGLBuffer, WebGLBuffer>();
const pending = new WeakMap<WebGL2RenderingContext, PendingEdges[]>();

function capacityFor(count: number): number {
  let size = 16;
  while (size < count * 2) size *= 2;
  return size;
}

/** Give every distinct position one number, however many triangles repeat it. */
function weld(vertices: Float32Array, count: number): Uint32Array {
  const ids = new Uint32Array(count);
  const mask = capacityFor(count) - 1;
  const slots = new Int32Array(mask + 1).fill(-1);
  const q = new Int32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const v = i * VERTEX_STRIDE;
    const x = (q[i * 3] = Math.round(vertices[v] * 2048));
    const y = (q[i * 3 + 1] = Math.round(vertices[v + 1] * 2048));
    const z = (q[i * 3 + 2] = Math.round(vertices[v + 2] * 2048));
    let h = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791);
    h = (h ^ (h >>> 15)) & mask;
    for (;;) {
      const j = slots[h];
      if (j < 0) {
        slots[h] = i;
        ids[i] = i;
        break;
      }
      if (q[j * 3] === x && q[j * 3 + 1] === y && q[j * 3 + 2] === z) {
        ids[i] = j;
        break;
      }
      h = (h + 1) & mask;
    }
  }
  return ids;
}

/**
 * Four normalized shorts per vertex: one minus the distance to each side of the triangle, over RANGE.
 * Interpolation keeps the distances exact across the face.
 */
export function computeEdgeDistances(vertices: Float32Array, indices: Uint32Array): Uint16Array {
  const count = Math.floor(vertices.length / VERTEX_STRIDE);
  const out = new Uint16Array(count * 4);
  const ids = weld(vertices, count);
  const mask = capacityFor(indices.length) - 1;
  const keyA = new Int32Array(mask + 1).fill(-1);
  const keyB = new Int32Array(mask + 1);
  const normal = new Int32Array(mask + 1);
  // 0: one face so far, 1: flat join, 2: hard corner.
  const kind = new Uint8Array(mask + 1);
  const side = new Int32Array(indices.length);
  for (let i = 0; i < indices.length; i++) {
    // Side i lies opposite corner i of its triangle.
    const base = i - (i % 3);
    const va = indices[base + ((i + 1) % 3)];
    const vb = indices[base + ((i + 2) % 3)];
    const a = Math.min(ids[va], ids[vb]);
    const b = Math.max(ids[va], ids[vb]);
    let h = Math.imul(a, 73856093) ^ Math.imul(b, 19349663);
    h = (h ^ (h >>> 15)) & mask;
    while (keyA[h] >= 0 && (keyA[h] !== a || keyB[h] !== b)) h = (h + 1) & mask;
    side[i] = h;
    const n = va * VERTEX_STRIDE + 3;
    if (keyA[h] < 0) {
      keyA[h] = a;
      keyB[h] = b;
      normal[h] = n;
      continue;
    }
    const m = normal[h];
    const turn = vertices[n] * vertices[m] + vertices[n + 1] * vertices[m + 1] + vertices[n + 2] * vertices[m + 2];
    if (turn < FLAT_DOT) kind[h] = 2;
    else if (kind[h] === 0) kind[h] = 1;
  }
  for (let base = 0; base + 2 < indices.length; base += 3) {
    const [i0, i1, i2] = [indices[base], indices[base + 1], indices[base + 2]];
    const p0 = i0 * VERTEX_STRIDE;
    const p1 = i1 * VERTEX_STRIDE;
    const p2 = i2 * VERTEX_STRIDE;
    const e1x = vertices[p1] - vertices[p0];
    const e1y = vertices[p1 + 1] - vertices[p0 + 1];
    const e1z = vertices[p1 + 2] - vertices[p0 + 2];
    const e2x = vertices[p2] - vertices[p0];
    const e2y = vertices[p2 + 1] - vertices[p0 + 1];
    const e2z = vertices[p2 + 2] - vertices[p0 + 2];
    const area = Math.hypot(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
    const lengths = [Math.hypot(e2x - e1x, e2y - e1y, e2z - e1z), Math.hypot(e2x, e2y, e2z), Math.hypot(e1x, e1y, e1z)];
    for (let s = 0; s < 3; s++) {
      if (kind[side[base + s]] === 1) continue;
      const height = Math.min(RANGE, area / Math.max(lengths[s], 1e-6));
      out[i0 * 4 + s] = out[i1 * 4 + s] = out[i2 * 4 + s] = 65535;
      out[indices[base + s] * 4 + s] = Math.round((1 - height / RANGE) * 65535);
    }
  }
  return out;
}

/** Reserve the corner buffer for a mesh and queue the work. */
export function queueMeshEdges(
  gl: WebGL2RenderingContext,
  vbo: WebGLBuffer | null,
  vertices: Float32Array,
  indices: Uint32Array
): void {
  const buffer = vbo && indices.length ? gl.createBuffer() : null;
  if (!vbo || !buffer) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, Math.floor(vertices.length / VERTEX_STRIDE) * 8, gl.STATIC_DRAW);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  edgeBuffers.set(vbo, buffer);
  const queue = pending.get(gl);
  if (queue) queue.push({ buffer, vertices, indices });
  else pending.set(gl, [{ buffer, vertices, indices }]);
}

/** Work through queued meshes for at most `budgetMs`. Returns the number still waiting. */
export function drainMeshEdges(gl: WebGL2RenderingContext, budgetMs = 3): number {
  const queue = pending.get(gl);
  if (!queue?.length) return 0;
  const start = performance.now();
  do {
    const { buffer, vertices, indices } = queue.pop()!;
    if (!gl.isBuffer(buffer)) continue;
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, computeEdgeDistances(vertices, indices));
  } while (queue.length && performance.now() - start < budgetMs);
  gl.bindBuffer(gl.ARRAY_BUFFER, null);
  return queue.length;
}

/** Work out the corners of one mesh now, for a still picture that cannot wait its turn. */
export function finishMeshEdges(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null | undefined): void {
  const queue = pending.get(gl);
  const buffer = vbo ? edgeBuffers.get(vbo) : undefined;
  const at = buffer && queue ? queue.findIndex((job) => job.buffer === buffer) : -1;
  if (at < 0) return;
  // The queue empties from the back, so the wanted mesh goes there.
  queue!.push(...queue!.splice(at, 1));
  drainMeshEdges(gl, 0);
}

/** Add the corner distances of `vbo` to the bound vertex array. Leaves ARRAY_BUFFER changed. */
export function bindMeshEdges(gl: WebGL2RenderingContext, vbo: WebGLBuffer | null | undefined): void {
  const buffer = vbo ? edgeBuffers.get(vbo) : undefined;
  if (!buffer) return;
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(EDGE_ATTRIBUTE);
  gl.vertexAttribPointer(EDGE_ATTRIBUTE, 4, gl.UNSIGNED_SHORT, true, 8, 0);
}

export function deleteMeshEdges(gl: WebGL2RenderingContext, vbo: WebGLBuffer): void {
  const buffer = edgeBuffers.get(vbo);
  if (!buffer) return;
  gl.deleteBuffer(buffer);
  edgeBuffers.delete(vbo);
}
