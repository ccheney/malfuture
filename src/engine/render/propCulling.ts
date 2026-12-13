import { VERTEX_STRIDE_FLOATS } from '../gl.js';
import type { ModelPartLike, PropBatch, RendererContext } from './programsAndBuffers.js';

// Prop and shadow vertex shaders rotate turbine blades in XY, dishes and
// crane jibs in XZ. Bound the entire orbit about the UV pivot, including
// the unanimated pose. The final yaw does not change distance to the origin.
export function propRadius(parts: ModelPartLike[], heightScale: number): number {
  let maxSq = 0;
  for (const part of parts) {
    const v = part.vertices ?? part.mesh?.vertices;
    if (!v?.length || v.length % VERTEX_STRIDE_FLOATS) return Infinity;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE_FLOATS) {
      const x = v[i],
        y = v[i + 1],
        z = v[i + 2];
      let sq = x * x + y * y + z * z;
      // Include a small tolerance around the shader's spin flag threshold.
      if (v[i + 12] >= 9.49) {
        const px = v[i + 6],
          py = v[i + 7];
        const pivot = Math.hypot(px, py);
        const xy = pivot + Math.hypot(x - px, y - py);
        const xz = pivot + Math.hypot(x - px, z - py);
        sq = Math.max(sq, xy * xy + z * z, xz * xz + y * y);
      }
      maxSq = Math.max(maxSq, sq);
    }
  }
  return Math.sqrt(maxSq) * Math.max(1, heightScale);
}

// Normalized world-space clip planes from a column-major WebGL matrix.
export class ClipPlanes {
  private readonly matrix = new Float32Array(16).fill(NaN);
  private readonly planes = new Float64Array(24);
  private padX = 0;
  private padY = 0;

  update(m: Float32Array, padX = 0, padY = 0): boolean {
    let changed = padX !== this.padX || padY !== this.padY;
    for (let i = 0; i < 16; i++) {
      if (this.matrix[i] !== m[i]) {
        changed = true;
        break;
      }
    }
    if (!changed) return false;
    this.matrix.set(m);
    this.padX = padX;
    this.padY = padY;
    for (let i = 0; i < 6; i++) {
      const row = i >> 1;
      const sign = i % 2 ? -1 : 1;
      // A post-projection offset of d in NDC extends this side to (1 + d) * w.
      const w = row === 0 ? 1 + padX : row === 1 ? 1 + padY : 1;
      const x = m[3] * w + sign * m[row];
      const y = m[7] * w + sign * m[row + 4];
      const z = m[11] * w + sign * m[row + 8];
      const inv = 1 / Math.hypot(x, y, z);
      const p = i * 4;
      this.planes[p] = x * inv;
      this.planes[p + 1] = y * inv;
      this.planes[p + 2] = z * inv;
      this.planes[p + 3] = (m[15] * w + sign * m[row + 12]) * inv;
    }
    return true;
  }

  intersects(x: number, y: number, z: number, radius: number): boolean {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      if (x * p[i] + y * p[i + 1] + z * p[i + 2] + p[i + 3] < -radius) return false;
    }
    return true;
  }

  // Reject both triangles only when all four corners fail the same plane.
  // Use a small world-space margin for float rounding in the vertex shader.
  intersectsQuad(
    x0: number,
    y0: number,
    z0: number,
    x1: number,
    y1: number,
    z1: number,
    x2: number,
    y2: number,
    z2: number,
    x3: number,
    y3: number,
    z3: number
  ): boolean {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2],
        d = -p[i + 3] - 0.05;
      if (
        x0 * x + y0 * y + z0 * z < d &&
        x1 * x + y1 * y + z1 * z < d &&
        x2 * x + y2 * y + z2 * z < d &&
        x3 * x + y3 * y + z3 * z < d
      )
        return false;
    }
    return true;
  }
}

export interface PropViews {
  camera: ClipPlanes;
  light: ClipPlanes;
}

export interface FrameViews extends PropViews {
  outlined: ClipPlanes;
}

// Shared by the main instance passes, including frames with no static props.
export const frameViews = new WeakMap<RendererContext, FrameViews>();

// Reclassify after camera/sun motion but upload only if membership changed.
// Camera instances occupy the prefix shared by both passes. Anything else
// inside the light frustum still casts a shadow, even behind the camera.
export function packVisibleProps(
  batch: PropBatch,
  views: PropViews | undefined,
  camLo: number,
  camHi: number,
  unionLo: number,
  unionHi: number,
  shadows: boolean
): boolean {
  const labels = (batch.visibility ??= new Uint8Array(batch.instData.length / 8));
  const radius = batch.radius ?? Infinity;
  let index = 0;
  let cameraCount = 0;
  let changed = batch._dirty;
  for (const chunk of batch.chunks) {
    const inCam = (chunk.bitLo & camLo) !== 0 || (chunk.bitHi & camHi) !== 0;
    const inLight = shadows && ((chunk.bitLo & unionLo) !== 0 || (chunk.bitHi & unionHi) !== 0);
    const src = chunk.data;
    for (let i = 0; i < src.length; i += 8) {
      let label = 0;
      if ((inCam || inLight) && src[i + 3] !== 0) {
        const x = src[i],
          y = src[i + 1],
          z = src[i + 2];
        const r = Math.abs(src[i + 3]) * radius + 0.05;
        if (inCam && (!views || views.camera.intersects(x, y, z, r))) {
          label = 1;
          cameraCount++;
        } else if (inLight && (!views || views.light.intersects(x, y, z, r))) {
          label = 2;
        }
      }
      if (labels[index] !== label) {
        labels[index] = label;
        changed = true;
      }
      index++;
    }
  }
  if (!changed) return false;
  const dst = batch.instData;
  let cameraOffset = 0;
  let shadowOffset = cameraCount * 8;
  index = 0;
  for (const chunk of batch.chunks) {
    const src = chunk.data;
    for (let i = 0; i < src.length; i += 8) {
      const label = labels[index++];
      if (label === 0) continue;
      const offset = label === 1 ? cameraOffset : shadowOffset;
      for (let k = 0; k < 8; k++) dst[offset + k] = src[i + k];
      if (label === 1) cameraOffset += 8;
      else shadowOffset += 8;
    }
  }
  batch.camVisibleCount = cameraCount;
  batch.visibleCount = shadowOffset / 8;
  return true;
}
