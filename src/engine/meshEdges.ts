/**
 * Finds the hard corners of a flat-shaded mesh so the cel shaders can paint worn edges and inset
 * seams that follow the shape. Each vertex carries its triangle's distance to all three sides.
 * Sides that lie inside a flat or gently curved surface read as far away.
 */
import { VERTEX_STRIDE } from './meshBuilder.js';
import { scratchInts, weldVertices } from './weldVertices.js';

/** Largest distance, in model units, that the packed format can hold. */
const RANGE = 16;
/** Neighbouring faces that turn less than about 39 degrees are one surface. */
const FLAT_DOT = 0.78;
const EDGE_ATTRIBUTE = 14;

const edgeBuffers = new WeakMap<WebGLBuffer, WebGLBuffer>();

function length3(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z);
}

/**
 * Four normalized shorts per vertex: one minus the distance to each side of the triangle, over RANGE.
 * Interpolation keeps the distances exact across the face.
 */
export function computeEdgeDistances(vertices: Float32Array, indices: Uint16Array | Uint32Array): Uint16Array {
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
  // The two shared corners of an indexed quad need consistent interpolants on
  // both triangles. Give each outer side one channel, omitting the diagonal.
  const panel = new Uint32Array(4);
  const channels = new Uint32Array(4);
  const distance = (a: number, b: number, c: number) => {
    const x = vertices[b] - vertices[a],
      y = vertices[b + 1] - vertices[a + 1],
      z = vertices[b + 2] - vertices[a + 2];
    const u = vertices[c] - vertices[a],
      v = vertices[c + 1] - vertices[a + 1],
      w = vertices[c + 2] - vertices[a + 2];
    const height = length3(y * w - z * v, z * u - x * w, x * v - y * u) / Math.max(length3(x, y, z), 1e-6);
    return Math.round((1 - Math.min(RANGE, height) / RANGE) * 65535);
  };
  for (let base = 0; base < corners; base += 3) {
    const i0 = indices[base];
    const i1 = indices[base + 1];
    const i2 = indices[base + 2];
    if (base + 5 < corners && indices[base + 3] === i0 && (indices[base + 4] === i2 || indices[base + 5] === i1)) {
      const flip = indices[base + 4] !== i2;
      panel[0] = i0;
      panel[1] = flip ? i2 : i1;
      panel[2] = flip ? i1 : i2;
      panel[3] = indices[base + (flip ? 4 : 5)];
      channels[0] = base + (flip ? 1 : 2);
      channels[1] = base;
      channels[2] = base + 3;
      channels[3] = base + (flip ? 4 : 5);
      for (let k = 0; k < 4; k++) {
        if (kind[side[channels[k]]] === 1) continue;
        const a = panel[k] * VERTEX_STRIDE,
          b = panel[(k + 1) & 3] * VERTEX_STRIDE;
        for (let j = 0; j < 4; j++) out[panel[j] * 4 + k] = distance(a, b, panel[j] * VERTEX_STRIDE);
      }
      base += 3;
      continue;
    }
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

/** Make the corner buffer of a mesh. It has no memory until `fillMesh` uploads the mesh. */
export function reserveMeshEdges(gl: WebGL2RenderingContext, vbo: WebGLBuffer): WebGLBuffer | null {
  const buffer = gl.createBuffer();
  if (buffer) edgeBuffers.set(vbo, buffer);
  return buffer;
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
