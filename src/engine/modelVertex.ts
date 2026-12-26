/** Read-only model stream. Dynamic terrain and crater edits use the mutable float layout. */
export const MODEL_STRIDE = 32;

export type ModelIndices = Uint16Array | Uint32Array;
export interface BakedGeometry {
  lodCount?: number;
  packed: Uint8Array;
  edges: Uint16Array;
  bounds: { minX: number; minY: number; minZ: number; maxX: number; maxY: number; maxZ: number };
}

// Binary16 for pivots and surface flags. Pivots can be negative, while a clock hand
// combines a spin code and a fractional hatch intensity into a single value above 70.
const float = new Float32Array(1);
const bits = new Uint32Array(float.buffer);
function half(value: number): number {
  float[0] = value;
  const word = bits[0];
  const sign = (word >>> 16) & 0x8000;
  const exp = (word >>> 23) & 255;
  if (exp < 113) return sign | Math.round(Math.abs(value) * 16777216);
  if (exp > 142) return sign | 0x7bff;
  return sign | (((word & 0x7fffffff) - 0x38000000 + 0x1000) >>> 13);
}
function real(bits: number): number {
  const e = (bits >>> 10) & 31;
  const sign = bits & 32768 ? -1 : 1;
  return sign * (e ? 1 + (bits & 1023) / 1024 : (bits & 1023) / 1024) * 2 ** (Math.max(1, e) - 15);
}

export function packVertices(source: Float32Array): Uint8Array {
  const bytes = new Uint8Array((source.length / 14) * MODEL_STRIDE);
  const positions = new Float32Array(bytes.buffer);
  const normals = new Int8Array(bytes.buffer);
  const halves = new Uint16Array(bytes.buffer);
  for (let i = 0, b = 0; i < source.length; i += 14, b += MODEL_STRIDE) {
    for (let j = 0; j < 3; j++) {
      positions[(b >> 2) + j] = source[i + j];
      normals[b + 12 + j] = Math.round(Math.max(-1, Math.min(1, source[i + 3 + j])) * 127);
      bytes[b + 16 + j] = Math.round(Math.max(0, Math.min(1, source[i + 8 + j])) * 255);
      halves[(b >> 1) + 12 + j] = half(source[i + 11 + j]);
    }
    bytes[b + 19] = 255;
    halves[(b >> 1) + 10] = half(source[i + 6]);
    halves[(b >> 1) + 11] = half(source[i + 7]);
  }
  return bytes;
}

export function unpackVertices(bytes: Uint8Array): Float32Array {
  const out = new Float32Array((bytes.length / MODEL_STRIDE) * 14);
  const positions = new Float32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2);
  const normals = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const halves = new Uint16Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 1);
  for (let i = 0, b = 0; i < out.length; i += 14, b += MODEL_STRIDE) {
    for (let j = 0; j < 3; j++) {
      out[i + j] = positions[(b >> 2) + j];
      out[i + 3 + j] = normals[b + 12 + j] / 127;
      out[i + 8 + j] = bytes[b + 16 + j] / 255;
      out[i + 11 + j] = real(halves[(b >> 1) + 12 + j]);
    }
    out[i + 6] = real(halves[(b >> 1) + 10]);
    out[i + 7] = real(halves[(b >> 1) + 11]);
  }
  return out;
}

const models = new WeakSet<WebGLBuffer>();
export function markModelBuffer(vbo: WebGLBuffer): void {
  models.add(vbo);
}
export function modelBuffer(vbo?: WebGLBuffer | null): boolean {
  return !!vbo && models.has(vbo);
}

export function bindModelLayout(gl: WebGL2RenderingContext): void {
  for (let i = 0; i <= 4; i++) gl.enableVertexAttribArray(i);
  gl.vertexAttribPointer(0, 3, gl.FLOAT, false, MODEL_STRIDE, 0);
  gl.vertexAttribPointer(1, 3, gl.BYTE, true, MODEL_STRIDE, 12);
  gl.vertexAttribPointer(2, 2, gl.HALF_FLOAT, false, MODEL_STRIDE, 20);
  gl.vertexAttribPointer(3, 3, gl.UNSIGNED_BYTE, true, MODEL_STRIDE, 16);
  gl.vertexAttribPointer(4, 3, gl.HALF_FLOAT, false, MODEL_STRIDE, 24);
}
