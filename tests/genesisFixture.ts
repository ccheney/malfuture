import { VERTEX_STRIDE } from '../src/engine/meshBuilder.js';
// Synthetic triangles only. The licensed model is never a test dependency.
export function fixture() {
  const data = new ArrayBuffer(48 + 15 * 4 * (VERTEX_STRIDE + 1));
  const header = new DataView(data);
  header.setUint32(0, 0x47394d46);
  [5, 15, 15, 3, 3, 3, 3, 3, 3, 3, 3].forEach((n, i) => header.setUint32(4 + i * 4, n, true));
  const v = new Float32Array(data, 48, 15 * VERTEX_STRIDE);
  for (let i = 0; i < 15; i++) v.set([i % 2, i % 3, i, 0, 0, 1], i * VERTEX_STRIDE);
  new Uint32Array(data, 48 + v.byteLength).set([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14]);
  return data;
}
