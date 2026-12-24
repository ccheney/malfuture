/**
 * Finds the hard corners of a flat-shaded mesh so the cel shaders can paint worn edges and inset
 * seams that follow the shape. Each vertex carries its triangle's distance to all three sides.
 * Sides that lie inside a flat or gently curved surface read as far away.
 *
 * The buffer starts zeroed, which means "no corners", and fills in over later frames.
 */
import { VERTEX_STRIDE } from './meshBuilder.js';
import { scratchInts, weldVertices } from './weldVertices.js';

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
/**
 * Queued buffers that have since been deleted. `gl.isBuffer` would answer the same question, but
 * it waits for the GPU process every time.
 */
const deleted = new WeakSet<WebGLBuffer>();

function length3(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/**
 * Four normalized shorts per vertex: one minus the distance to each side of the triangle, over RANGE.
 * Interpolation keeps the distances exact across the face.
 */
export function computeEdgeDistances(vertices: Float32Array, indices: Uint32Array): Uint16Array {
  const count = Math.floor(vertices.length / VERTEX_STRIDE);
  const corners = indices.length - (indices.length % 3);
  const out = new Uint16Array(count * 4);
  const ids = weldVertices(vertices, count, 2048);
  // Each edge hangs on the list of its lower-numbered end.
  const first = scratchInts('first', count).fill(-1, 0, count);
  const next = scratchInts('next', corners);
  const far = scratchInts('far', corners);
  const normal = scratchInts('normal', corners);
  // 0: one face so far, 1: flat join, 2: hard corner.
  const kind = scratchInts('kind', corners);
  const side = scratchInts('side', corners);
  let edges = 0;
  for (let base = 0; base < corners; base += 3) {
    for (let s = 0; s < 3; s++) {
      // Side s lies opposite corner s of its triangle.
      const va = indices[base + (s === 2 ? 0 : s + 1)];
      const vb = indices[base + (s === 0 ? 2 : s - 1)];
      const a = Math.min(ids[va], ids[vb]);
      const b = Math.max(ids[va], ids[vb]);
      const n = va * VERTEX_STRIDE + 3;
      let e = first[a];
      while (e >= 0 && far[e] !== b) e = next[e];
      if (e < 0) {
        e = edges++;
        next[e] = first[a];
        first[a] = e;
        far[e] = b;
        normal[e] = n;
        kind[e] = 0;
      } else {
        const m = normal[e];
        const turn = vertices[n] * vertices[m] + vertices[n + 1] * vertices[m + 1] + vertices[n + 2] * vertices[m + 2];
        if (turn < FLAT_DOT) kind[e] = 2;
        else if (kind[e] === 0) kind[e] = 1;
      }
      side[base + s] = e;
    }
  }
  for (let base = 0; base < corners; base += 3) {
    const i0 = indices[base];
    const i1 = indices[base + 1];
    const i2 = indices[base + 2];
    const p0 = i0 * VERTEX_STRIDE;
    const p1 = i1 * VERTEX_STRIDE;
    const p2 = i2 * VERTEX_STRIDE;
    const e1x = vertices[p1] - vertices[p0];
    const e1y = vertices[p1 + 1] - vertices[p0 + 1];
    const e1z = vertices[p1 + 2] - vertices[p0 + 2];
    const e2x = vertices[p2] - vertices[p0];
    const e2y = vertices[p2 + 1] - vertices[p0 + 1];
    const e2z = vertices[p2 + 2] - vertices[p0 + 2];
    const area = length3(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
    for (let s = 0; s < 3; s++) {
      if (kind[side[base + s]] === 1) continue;
      const length =
        s === 0 ? length3(e2x - e1x, e2y - e1y, e2z - e1z) : s === 1 ? length3(e2x, e2y, e2z) : length3(e1x, e1y, e1z);
      const height = Math.min(RANGE, area / Math.max(length, 1e-6));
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
    if (deleted.has(buffer)) continue;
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

export function hasMeshEdges(vbo: WebGLBuffer): boolean {
  return edgeBuffers.has(vbo);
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
  deleted.add(buffer);
  edgeBuffers.delete(vbo);
}

/** Forget work queued before the context was lost. Its buffers are gone, and the restored context uploads new meshes. */
export function discardMeshEdges(gl: WebGL2RenderingContext): void {
  pending.delete(gl);
}
