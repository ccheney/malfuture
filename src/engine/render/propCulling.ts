import { VERTEX_STRIDE_FLOATS } from '../gl.js';
import { meshData } from '../meshStore.js';
import type { ModelPartLike, PropBatch, RendererContext } from './programsAndBuffers.js';

/** An upright cylinder around a model's origin. It holds the model at any yaw, with y measured from the origin. */
export interface PropColumn {
  radius: number;
  low: number;
  high: number;
}

// Prop and shadow vertex shaders turn blades, signs and clock hands in XY, dishes and crane jibs in XZ,
// and bob some parts by up to 0.071. Cover the whole orbit about the UV pivot, and the still pose too.
const BOB = 0.08;

export function propColumn(parts: ModelPartLike[], heightScale: number): PropColumn | undefined {
  let radius = 0;
  let low = Infinity;
  let high = -Infinity;
  for (const part of parts) {
    const v = meshData(part).vertices;
    if (!v?.length || v.length % VERTEX_STRIDE_FLOATS) return undefined;
    for (let i = 0; i < v.length; i += VERTEX_STRIDE_FLOATS) {
      const x = v[i],
        y = v[i + 1],
        z = v[i + 2];
      radius = Math.max(radius, Math.hypot(x, z));
      low = Math.min(low, y);
      high = Math.max(high, y);
      // Include a small tolerance around the shader's spin flag threshold.
      if (v[i + 12] >= 9.49) {
        const px = v[i + 6],
          py = v[i + 7];
        const xy = Math.hypot(x - px, y - py);
        radius = Math.max(radius, Math.hypot(Math.abs(px) + xy, z), Math.hypot(px, py) + Math.hypot(x - px, z - py));
        low = Math.min(low, y - BOB, py - xy);
        high = Math.max(high, y + BOB, py + xy);
      }
    }
  }
  return { radius, low: low * heightScale, high: high * heightScale };
}

// Normalized world-space clip planes from a column-major WebGL matrix.
export class ClipPlanes {
  private readonly matrix = new Float32Array(16).fill(NaN);
  readonly planes = new Float64Array(24);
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

  // The volume a sphere sweeps along a line. It is outside only if one plane rejects both ends.
  intersectsSweep(x: number, y: number, z: number, dx: number, dy: number, dz: number, radius: number): boolean {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      const start = x * p[i] + y * p[i + 1] + z * p[i + 2] + p[i + 3];
      if (start < -radius && start + dx * p[i] + dy * p[i + 1] + dz * p[i + 2] < -radius) return false;
    }
    return true;
  }

  // Reject both triangles only when all four corners fail the same plane.
  // The extra padding for an entire group is in world units, in addition
  // to a small rounding margin for the vertex shader.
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
    z3: number,
    padding = 0
  ): boolean {
    const p = this.planes;
    for (let i = 0; i < 24; i += 4) {
      const x = p[i],
        y = p[i + 1],
        z = p[i + 2],
        d = -p[i + 3] - (0.05 + padding);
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

// Tests one model's column at many places. What each plane needs from the column is worked out once.
export class ColumnTest {
  private readonly rows = new Float64Array(30);

  // With a fall, a column that starts above the floor also counts wherever it passes on the way down.
  // It ends no farther from a plane than it began, or never leaves, so one position per plane is enough.
  aim({ planes }: ClipPlanes, column: PropColumn, margin: number, fallX = 0, fallZ = 0, floor = 0): void {
    const rows = this.rows;
    for (let i = 0; i < 6; i++) {
      const p = i * 4;
      const x = planes[p],
        y = planes[p + 1],
        z = planes[p + 2];
      // Gain towards the plane for each unit of height lost.
      const fall = fallX || fallZ || floor ? Math.max(0, fallX * x - y + fallZ * z) : 0;
      const rise = y + fall;
      const o = i * 5;
      rows[o] = x;
      rows[o + 1] = rise;
      rows[o + 2] = z;
      rows[o + 3] = planes[p + 3] + margin - floor * fall;
      rows[o + 4] = column.radius * Math.sqrt(x * x + z * z) + Math.max(column.low * rise, column.high * rise);
    }
  }

  hits(x: number, y: number, z: number, scale: number): boolean {
    const r = this.rows;
    for (let o = 0; o < 30; o += 5) {
      if (x * r[o] + y * r[o + 1] + z * r[o + 2] + r[o + 3] + scale * r[o + 4] < 0) return false;
    }
    return true;
  }
}

// Every surface that takes a shadow lies above this height. The ground bottoms out near -1 on all maps,
// and model skirts reach about 2 below it.
const SHADOW_FLOOR = -8;
// Covers the shadow filter's reach (under two texels of the widest map) and its normal offset.
const SHADOW_MARGIN = 0.4;

/** Picks the shadow casters worth drawing: those whose shadow can fall on something the camera sees. */
export class CasterView {
  private readonly camera: ClipPlanes;
  private readonly light: ClipPlanes;
  private readonly lit = new ColumnTest();
  private readonly shading = new ColumnTest();
  // Sideways travel of a shadow for each unit it falls.
  private fallX = 0;
  private fallZ = 0;
  private onScreen = false;

  constructor(camera: ClipPlanes, light: ClipPlanes) {
    this.camera = camera;
    this.light = light;
  }

  // A shadow map kept for later frames needs every caster, since the camera moves on without it.
  update(sun: ArrayLike<number>, onScreen: boolean): boolean {
    const x = -sun[0] / sun[1];
    const z = -sun[2] / sun[1];
    onScreen &&= sun[1] > 0;
    if (this.onScreen === onScreen && this.fallX === x && this.fallZ === z) return false;
    this.onScreen = onScreen;
    this.fallX = x;
    this.fallZ = z;
    return true;
  }

  intersects(x: number, y: number, z: number, radius: number): boolean {
    if (!this.light.intersects(x, y, z, radius)) return false;
    if (!this.onScreen) return true;
    const r = radius + SHADOW_MARGIN;
    const drop = Math.max(0, y + r - SHADOW_FLOOR);
    return this.camera.intersectsSweep(x, y, z, this.fallX * drop, -drop, this.fallZ * drop, r);
  }

  // Aim at one model before asking about its instances.
  aim(column: PropColumn, margin: number): void {
    this.lit.aim(this.light, column, margin);
    if (this.onScreen)
      this.shading.aim(this.camera, column, margin + SHADOW_MARGIN, this.fallX, this.fallZ, SHADOW_FLOOR);
  }

  hits(x: number, y: number, z: number, scale: number): boolean {
    return this.lit.hits(x, y, z, scale) && (!this.onScreen || this.shading.hits(x, y, z, scale));
  }
}

export interface PropViews {
  camera: ClipPlanes;
  casters: CasterView;
}

export interface FrameViews extends PropViews {
  light: ClipPlanes;
  outlined: ClipPlanes;
}

// Shared by the main instance passes, including frames with no static props.
export const frameViews = new WeakMap<RendererContext, FrameViews>();

export class PropVisibility {
  readonly selection: Uint32Array;
  readonly resident: Uint32Array;
  maskLo = 0;
  maskHi = 0;
  uploadStart = 0;
  uploadEnd = 0;

  constructor(batch: PropBatch) {
    const capacity = batch.instData.length / 8;
    this.selection = new Uint32Array(capacity);
    this.resident = new Uint32Array(capacity);
    for (const chunk of batch.chunks) {
      this.maskLo |= chunk.bitLo;
      this.maskHi |= chunk.bitHi;
    }
  }
}

const onCamera = new ColumnTest();

// Return whether the instance buffer needs an upload. Draw counts can change
// on their own when a prefix of the resident rows becomes visible.
// Camera instances occupy the prefix shared by both passes. Anything else
// whose shadow can reach the view follows, even from behind the camera.
export function packVisibleProps(
  batch: PropBatch,
  views: PropViews | undefined,
  camLo: number,
  camHi: number,
  unionLo: number,
  unionHi: number,
  shadows: boolean
): boolean {
  const state = (batch.visibility ??= new PropVisibility(batch));
  if (!batch._dirty && !batch.visibleCount && !(state.maskLo & unionLo) && !(state.maskHi & unionHi)) return false;
  const { selection, resident } = state;
  const chunks = batch.chunks;
  const stride = chunks.length;
  const column = batch.column;
  const test = views && column ? views : undefined;
  if (test && column) {
    onCamera.aim(test.camera, column, 0.05);
    if (shadows) test.casters.aim(column, 0.05);
  }
  let cameraCount = 0;
  let tail = selection.length;
  for (let j = 0; j < stride; j++) {
    const chunk = chunks[j];
    if (!(chunk.bitLo & unionLo) && !(chunk.bitHi & unionHi)) continue;
    const inCam = (chunk.bitLo & camLo) !== 0 || (chunk.bitHi & camHi) !== 0;
    const src = chunk.data;
    for (let i = 0; i < src.length; i += 8) {
      if (src[i + 3] === 0) continue;
      const x = src[i],
        y = src[i + 1],
        z = src[i + 2];
      const scale = Math.abs(src[i + 3]);
      // A stable key for (row in chunk, chunk index). Zero marks an empty
      // GPU slot. Grow the two selections from opposite ends of one array.
      const key = (i / 8) * stride + j + 1;
      if (inCam && (!test || onCamera.hits(x, y, z, scale))) selection[cameraCount++] = key;
      else if (shadows && (!test || test.casters.hits(x, y, z, scale))) selection[--tail] = key;
    }
  }
  // A dynamic edit can affect rows beyond the current draw count too.
  if (batch._dirty) resident.fill(0);
  const dst = batch.instData;
  const count = cameraCount + selection.length - tail;
  let first = count;
  let end = 0;
  for (let row = 0; row < count; row++) {
    // Walk the tail backwards to preserve the original caster order.
    const key = selection[row < cameraCount ? row : selection.length - 1 - (row - cameraCount)];
    if (resident[row] === key) continue;
    resident[row] = key;
    const src = chunks[(key - 1) % stride].data;
    const from = Math.floor((key - 1) / stride) * 8;
    if (row < first) first = row;
    end = row + 1;
    for (let k = 0; k < 8; k++) dst[row * 8 + k] = src[from + k];
  }
  batch.camVisibleCount = cameraCount;
  batch.visibleCount = count;
  state.uploadStart = end ? first * 8 : 0;
  state.uploadEnd = end * 8;
  return end > 0;
}
