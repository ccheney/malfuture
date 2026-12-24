import { VERTEX_STRIDE } from './meshBuilder.js';

/** Work arrays shared by every mesh. A model library has thousands, and fresh arrays for each cost more than the work. */
const scratch: Record<string, Int32Array> = {};

export function scratchInts(name: string, length: number): Int32Array {
  const held = scratch[name];
  if (held && held.length >= length) return held;
  return (scratch[name] = new Int32Array(length));
}

/**
 * Give every distinct position one number, however many triangles repeat it: the first vertex found there.
 * Positions match when they round to the same 1/`grain` of a unit. The result lasts until the next call.
 */
export function weldVertices(vertices: Float32Array | Float64Array, count: number, grain: number): Int32Array {
  let size = 16;
  while (size < count * 2) size *= 2;
  const mask = size - 1;
  const ids = scratchInts('ids', count);
  const slots = scratchInts('slots', size).fill(-1, 0, size);
  const q = scratchInts('positions', count * 3);
  for (let i = 0; i < count; i++) {
    const v = i * VERTEX_STRIDE;
    const x = (q[i * 3] = Math.round(vertices[v] * grain));
    const y = (q[i * 3 + 1] = Math.round(vertices[v + 1] * grain));
    const z = (q[i * 3 + 2] = Math.round(vertices[v + 2] * grain));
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
 * Visit each set of vertices that share a position, in the order they were added. `corners` holds their
 * float offsets in `vertices` and is reused between visits.
 */
export function forEachWeldedCorner(
  vertices: Float32Array | Float64Array,
  grain: number,
  visit: (corners: Int32Array, count: number) => void
): void {
  const count = Math.floor(vertices.length / VERTEX_STRIDE);
  const ids = weldVertices(vertices, count, grain);
  const next = scratchInts('nextCorner', count).fill(-1, 0, count);
  const last = scratchInts('lastCorner', count);
  for (let i = 0; i < count; i++) {
    const first = ids[i];
    if (first !== i) next[last[first]] = i;
    last[first] = i;
  }
  const corners = scratchInts('corners', count);
  for (let i = 0; i < count; i++) {
    if (ids[i] !== i) continue;
    let n = 0;
    for (let j = i; j >= 0; j = next[j]) corners[n++] = j * VERTEX_STRIDE;
    visit(corners, n);
  }
}
