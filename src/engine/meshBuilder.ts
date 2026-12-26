/**
 * Procedural flat-shaded 3D mesh builder for MALFUTURE WebGL2 comic renderer.
 * Vertex layout (14 floats):
 *   [px, py, pz, nx, ny, nz, u, v, r, g, b, emissive, specHatch, factionMask]
 * Indices: Uint16Array or Uint32Array, CCW outward winding, zero degenerate triangles.
 */

import { SeededRNG } from './math.js';
import { PALETTE } from '../assets/palette.js';

export const VERTEX_STRIDE = 14;

export const BLINK_MODE = {
  NONE: 0,
  BEACON_40CPM: 1,
  SEQUENTIAL_STROBE: 2,
  DYING_NEON: 3,
  VALVE_INDICATOR: 4,
  PIPELINE_PULSE: 5,
} as const;

export const SPIN_PART = {
  NONE: 0,
  TURBINE_Z: 1,
  RADAR_Y: 2,
  CRANE_Y: 3,
  PENDULUM: 4,
  BOB_Y: 5,
  CLOCK_HOUR: 6,
  CLOCK_MINUTE: 7,
} as const;

export type MeshVec3 = readonly [number, number, number] | Float32Array;
export type MeshVec2 = readonly [number, number];

export interface MeshBuildOpts {
  color?: MeshVec3;
  emissive?: number;
  specHatch?: number;
  factionMask?: number;
  blinkMode?: number;
  uvScale?: number;
  rot?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
  axis?: 'x' | 'y' | 'z';
  aspectX?: number;
  aspectZ?: number;
  angleOffset?: number;
  topOffsetX?: number;
  topOffsetZ?: number;
  capTop?: boolean;
  capBottom?: boolean;
  seed?: number;
  coreColor?: MeshVec3;
  midColor?: MeshVec3;
  deepColor?: MeshVec3;
  tiltSpread?: number;
  beltColor?: MeshVec3;
  frameColor?: MeshVec3;
  fenderColor?: MeshVec3;
  fenderFactionMask?: number;
  withFender?: boolean;
  cap?: boolean;
  oliveColor?: MeshVec3;
  darkColor?: MeshVec3;
  puffCount?: number;
  [key: string]: unknown;
}

export interface MergeTransformOpts {
  pos?: readonly [number, number, number];
  rot?: readonly [number, number, number];
  scale?: number | readonly [number, number, number];
}

export interface BuiltMesh {
  vertices: Float32Array;
  indices: Uint16Array | Uint32Array;
  vertexCount: number;
  triangleCount: number;
}

export interface MergeSourceLike {
  _verts?: ArrayLike<number>;
  _indices?: ArrayLike<number>;
  vertices?: ArrayLike<number>;
  indices?: ArrayLike<number>;
}

const EMPTY_VERTICES = new Float32Array(0);
const ORIGIN_UV: MeshVec2 = [0, 0];
const X_UV: MeshVec2 = [1, 0];
const Y_UV: MeshVec2 = [0, 1];
const DEFAULT_COLOR: readonly [number, number, number] = [0.6, 0.6, 0.6];

/** `Math.hypot` is several times slower, and a texture length has no use for its last bit. */
function sideLength(a: MeshVec3, b: MeshVec3): number {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2];
  return Math.sqrt(x * x + y * y + z * z);
}

type Transform = (x: number, y: number, z: number) => [number, number, number];
const identity: Transform = (x, y, z) => [x, y, z];

// Reuse one set of coefficients for every vertex and normal in the primitive.
function rotationYXZ(rx: number, ry: number, rz: number): Transform | null {
  if (rx === 0 && ry === 0 && rz === 0) return null;
  const cy = Math.cos(ry),
    sy = Math.sin(ry);
  const cx = Math.cos(rx),
    sx = Math.sin(rx);
  const cz = Math.cos(rz),
    sz = Math.sin(rz);

  const m00 = cy * cz + sy * sx * sz;
  const m01 = cx * sz;
  const m02 = -sy * cz + cy * sx * sz;

  const m10 = -cy * sz + sy * sx * cz;
  const m11 = cx * cz;
  const m12 = sy * sz + cy * sx * cz;

  const m20 = sy * cx;
  const m21 = -sx;
  const m22 = cy * cx;

  return (x, y, z) => [m00 * x + m10 * y + m20 * z, m01 * x + m11 * y + m21 * z, m02 * x + m12 * y + m22 * z];
}

function primitiveTransforms(cx: number, cy: number, cz: number, opts: MeshBuildOpts, prism = false) {
  let rx = opts.rot?.[0] || 0;
  const ry = opts.rot?.[1] || 0;
  let rz = opts.rot?.[2] || 0;
  if (prism && opts.axis === 'z') rx += Math.PI * 0.5;
  if (prism && opts.axis === 'x') rz -= Math.PI * 0.5;
  const sc = opts.scale;
  const sx = Array.isArray(sc) ? sc[0] : sc !== undefined ? sc : 1;
  const sy = Array.isArray(sc) ? sc[1] : sc !== undefined ? sc : 1;
  const sz = Array.isArray(sc) ? sc[2] : sc !== undefined ? sc : 1;
  const rotate = rotationYXZ(rx, ry, rz);

  const xf: Transform = (lx, ly, lz) => {
    let x = lx * sx;
    let y = ly * sy;
    let z = lz * sz;
    if (rotate) {
      const r = rotate(x, y, z);
      x = r[0];
      y = r[1];
      z = r[2];
    }
    return [cx + x, cy + y, cz + z];
  };
  return { xf, xformDir: rotate ?? identity };
}

export class MeshBuilder {
  private storage: Float32Array | Float64Array = EMPTY_VERTICES;
  _indices: number[] = [];
  _vertexCount = 0;

  // Expose only initialized rows to transforms that operate before build().
  get _verts(): Float32Array | Float64Array {
    return this.storage.subarray(0, this._vertexCount * VERTEX_STRIDE);
  }

  private reserve(count: number): void {
    const Format = this.storage instanceof Float64Array ? Float64Array : Float32Array;
    const next = new Format(Math.max(72 * VERTEX_STRIDE, this.storage.length * 2, count * VERTEX_STRIDE));
    next.set(this.storage);
    this.storage = next;
  }

  get vertexCount(): number {
    return this._vertexCount;
  }

  get triangleCount(): number {
    return (this._indices.length / 3) | 0;
  }

  private writeVertex(
    verts: Float32Array | Float64Array,
    off: number,
    p: MeshVec3,
    uv: MeshVec2,
    nx: number,
    ny: number,
    nz: number,
    color: MeshVec3,
    emissive: number,
    specHatch: number,
    factionMask: number
  ): void {
    verts[off] = p[0];
    verts[off + 1] = p[1];
    verts[off + 2] = p[2];
    verts[off + 3] = nx;
    verts[off + 4] = ny;
    verts[off + 5] = nz;
    verts[off + 6] = uv[0];
    verts[off + 7] = uv[1];
    verts[off + 8] = color[0];
    verts[off + 9] = color[1];
    verts[off + 10] = color[2];
    verts[off + 11] = emissive;
    verts[off + 12] = specHatch;
    verts[off + 13] = factionMask;
  }

  /**
   * Emits a flat-shaded triangle, enforcing CCW outward winding and rejecting degenerates.
   */
  addTriangle(
    p0: MeshVec3,
    p1: MeshVec3,
    p2: MeshVec3,
    uv0?: MeshVec2 | null,
    uv1?: MeshVec2 | null,
    uv2?: MeshVec2 | null,
    opts: MeshBuildOpts = {},
    outwardHint: MeshVec3 | null = null
  ): void {
    const a = p0;
    let b = p1,
      c = p2;
    const ta: MeshVec2 = uv0 || ORIGIN_UV;
    let tb: MeshVec2 = uv1 || X_UV,
      tc: MeshVec2 = uv2 || Y_UV;

    const e1x = b[0] - a[0],
      e1y = b[1] - a[1],
      e1z = b[2] - a[2];
    const e2x = c[0] - a[0],
      e2y = c[1] - a[1],
      e2z = c[2] - a[2];
    let nx = e1y * e2z - e1z * e2y;
    let ny = e1z * e2x - e1x * e2z;
    let nz = e1x * e2y - e1y * e2x;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-7) return;

    nx /= len;
    ny /= len;
    nz /= len;
    if (outwardHint) {
      const dot = nx * outwardHint[0] + ny * outwardHint[1] + nz * outwardHint[2];
      if (dot < 0) {
        const tmpP = b;
        b = c;
        c = tmpP;
        const tmpU = tb;
        tb = tc;
        tc = tmpU;
        nx = -nx;
        ny = -ny;
        nz = -nz;
      }
    }

    // Authoring tools can merge very distant geometry back into local space.
    // Keep sub-unit differences there without doubling storage for the normal library.
    if (
      this.storage instanceof Float32Array &&
      Math.max(
        Math.abs(a[0]),
        Math.abs(a[1]),
        Math.abs(a[2]),
        Math.abs(b[0]),
        Math.abs(b[1]),
        Math.abs(b[2]),
        Math.abs(c[0]),
        Math.abs(c[1]),
        Math.abs(c[2])
      ) >= 1048576
    )
      this.storage = new Float64Array(this.storage);
    const first = this._vertexCount;
    this._vertexCount += 3;
    if (this._vertexCount * VERTEX_STRIDE > this.storage.length) this.reserve(this._vertexCount);
    const verts = this.storage;
    const color = opts.color || DEFAULT_COLOR;
    const rawEmissive = opts.emissive !== undefined ? opts.emissive : 0.0;
    const specHatch = opts.specHatch !== undefined ? opts.specHatch : 0.0;
    const factionMask = opts.factionMask !== undefined ? opts.factionMask : 0.0;
    const blinkMode = opts.blinkMode !== undefined ? Math.max(0, Math.min(9, Math.round(opts.blinkMode))) : 0;
    const emissive = rawEmissive + blinkMode * 10.0;
    this.writeVertex(verts, first * VERTEX_STRIDE, a, ta, nx, ny, nz, color, emissive, specHatch, factionMask);
    this.writeVertex(verts, (first + 1) * VERTEX_STRIDE, b, tb, nx, ny, nz, color, emissive, specHatch, factionMask);
    this.writeVertex(verts, (first + 2) * VERTEX_STRIDE, c, tc, nx, ny, nz, color, emissive, specHatch, factionMask);
    this._indices.push(first, first + 1, first + 2);
  }

  /**
   * Emits a flat-shaded quad (p0, p1, p2, p3 in CCW order) as two triangles.
   */
  addQuad(
    p0: MeshVec3,
    p1: MeshVec3,
    p2: MeshVec3,
    p3: MeshVec3,
    opts: MeshBuildOpts = {},
    outwardHint: MeshVec3 | null = null
  ): void {
    const uvScale = opts.uvScale !== undefined ? opts.uvScale : 1.0;
    const uLen = sideLength(p0, p1) * uvScale;
    const vLen = sideLength(p0, p3) * uvScale;
    const uv0 = ORIGIN_UV;
    const uv1: MeshVec2 = [uLen, 0];
    const uv2: MeshVec2 = [uLen, vLen];
    const uv3: MeshVec2 = [0, vLen];

    let q1 = p1,
      q3 = p3,
      u1 = uv1,
      u3 = uv3;
    if (outwardHint) {
      const e1x = q1[0] - p0[0],
        e1y = q1[1] - p0[1],
        e1z = q1[2] - p0[2];
      const e2x = p2[0] - p0[0],
        e2y = p2[1] - p0[1],
        e2z = p2[2] - p0[2];
      const nx = e1y * e2z - e1z * e2y;
      const ny = e1z * e2x - e1x * e2z;
      const nz = e1x * e2y - e1y * e2x;
      if (nx * outwardHint[0] + ny * outwardHint[1] + nz * outwardHint[2] < 0) {
        q1 = p3;
        q3 = p1;
        u1 = uv3;
        u3 = uv1;
      }
    }

    const first = this._vertexCount;
    this.addTriangle(p0, q1, p2, uv0, u1, uv2, opts, null);
    const ax = p2[0] - p0[0],
      ay = p2[1] - p0[1],
      az = p2[2] - p0[2];
    const bx = q3[0] - p0[0],
      by = q3[1] - p0[1],
      bz = q3[2] - p0[2];
    const nx = ay * bz - az * by,
      ny = az * bx - ax * bz,
      nz = ax * by - ay * bx;
    const length = Math.hypot(nx, ny, nz);
    if (length < 1e-7) return;
    const offset = first * VERTEX_STRIDE;
    const v = this.storage;
    // A folded or collapsed face still has distinct flat normals.
    if (
      first === this._vertexCount ||
      v[offset + 3] * nx + v[offset + 4] * ny + v[offset + 5] * nz < length * 0.99999
    ) {
      this.addTriangle(p0, p2, q3, uv0, uv2, u3, opts, null);
      return;
    }
    const at = this._vertexCount++ * VERTEX_STRIDE;
    if (this._vertexCount * VERTEX_STRIDE > this.storage.length) this.reserve(this._vertexCount);
    this.storage.copyWithin(at, offset, offset + VERTEX_STRIDE);
    this.storage[at] = q3[0];
    this.storage[at + 1] = q3[1];
    this.storage[at + 2] = q3[2];
    this.storage[at + 6] = u3[0];
    this.storage[at + 7] = u3[1];
    this._indices.push(first, first + 2, first + 3);
  }

  addBox(cx: number, cy: number, cz: number, w: number, h: number, d: number, opts: MeshBuildOpts = {}): this {
    const hx = w * 0.5,
      hy = h * 0.5,
      hz = d * 0.5;
    if (hx <= 1e-6 || hy <= 1e-6 || hz <= 1e-6) return this;
    const { xf, xformDir } = primitiveTransforms(cx, cy, cz, opts);

    const p000 = xf(-hx, -hy, -hz);
    const p100 = xf(hx, -hy, -hz);
    const p110 = xf(hx, hy, -hz);
    const p010 = xf(-hx, hy, -hz);
    const p001 = xf(-hx, -hy, hz);
    const p101 = xf(hx, -hy, hz);
    const p111 = xf(hx, hy, hz);
    const p011 = xf(-hx, hy, hz);

    this.addQuad(p001, p101, p111, p011, opts, xformDir(0, 0, 1)); // +Z
    this.addQuad(p100, p000, p010, p110, opts, xformDir(0, 0, -1)); // -Z
    this.addQuad(p101, p100, p110, p111, opts, xformDir(1, 0, 0)); // +X
    this.addQuad(p000, p001, p011, p010, opts, xformDir(-1, 0, 0)); // -X
    this.addQuad(p011, p111, p110, p010, opts, xformDir(0, 1, 0)); // +Y
    this.addQuad(p000, p100, p101, p001, opts, xformDir(0, -1, 0)); // -Y
    return this;
  }

  addBeveledBox(
    cx: number,
    cy: number,
    cz: number,
    w: number,
    h: number,
    d: number,
    bevel = 0.08,
    opts: MeshBuildOpts = {}
  ): this {
    const hx = w * 0.5,
      hy = h * 0.5,
      hz = d * 0.5;
    const b = Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45);
    if (b <= 1e-4) return this.addBox(cx, cy, cz, w, h, d, opts);

    const ix = hx - b,
      iy = hy - b,
      iz = hz - b;
    const { xf, xformDir } = primitiveTransforms(cx, cy, cz, opts);

    const vx = (sx: number, sy: number, sz: number): [number, number, number] => xf(sx * hx, sy * iy, sz * iz);
    const vy = (sx: number, sy: number, sz: number): [number, number, number] => xf(sx * ix, sy * hy, sz * iz);
    const vz = (sx: number, sy: number, sz: number): [number, number, number] => xf(sx * ix, sy * iy, sz * hz);

    // 6 main faces
    this.addQuad(vx(1, -1, 1), vx(1, -1, -1), vx(1, 1, -1), vx(1, 1, 1), opts, xformDir(1, 0, 0));
    this.addQuad(vx(-1, -1, -1), vx(-1, -1, 1), vx(-1, 1, 1), vx(-1, 1, -1), opts, xformDir(-1, 0, 0));
    this.addQuad(vy(-1, 1, 1), vy(1, 1, 1), vy(1, 1, -1), vy(-1, 1, -1), opts, xformDir(0, 1, 0));
    this.addQuad(vy(-1, -1, -1), vy(1, -1, -1), vy(1, -1, 1), vy(-1, -1, 1), opts, xformDir(0, -1, 0));
    this.addQuad(vz(-1, -1, 1), vz(1, -1, 1), vz(1, 1, 1), vz(-1, 1, 1), opts, xformDir(0, 0, 1));
    this.addQuad(vz(1, -1, -1), vz(-1, -1, -1), vz(-1, 1, -1), vz(1, 1, -1), opts, xformDir(0, 0, -1));

    // 12 edge chamfers
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addQuad(vy(-1, sy, sz), vy(1, sy, sz), vz(1, sy, sz), vz(-1, sy, sz), opts, xformDir(0, sy, sz));
      }
    }
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        this.addQuad(vx(sx, -1, sz), vx(sx, 1, sz), vz(sx, 1, sz), vz(sx, -1, sz), opts, xformDir(sx, 0, sz));
      }
    }
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        this.addQuad(vx(sx, sy, -1), vx(sx, sy, 1), vy(sx, sy, 1), vy(sx, sy, -1), opts, xformDir(sx, sy, 0));
      }
    }

    // 8 corner chamfers
    for (const sx of [-1, 1]) {
      for (const sy of [-1, 1]) {
        for (const sz of [-1, 1]) {
          this.addTriangle(
            vx(sx, sy, sz),
            vy(sx, sy, sz),
            vz(sx, sy, sz),
            [0, 0],
            [1, 0],
            [0.5, 1],
            opts,
            xformDir(sx, sy, sz)
          );
        }
      }
    }
    return this;
  }

  /**
   * Builds a flat-shaded N-sided tapered prism along local Y (or axis 'x'|'y'|'z').
   * Supports aspectX/aspectZ, angleOffset, capTop, capBottom, hollow/topOffset.
   */
  addPrism(
    cx: number,
    cy: number,
    cz: number,
    sides: number,
    radiusTop: number,
    radiusBottom: number,
    height: number,
    opts: MeshBuildOpts = {}
  ): this {
    const n = Math.max(3, sides | 0);
    const hh = height * 0.5;
    if (hh <= 1e-6) return this;

    const rTop = Math.max(0, radiusTop);
    const rBot = Math.max(0, radiusBottom);
    if (rTop <= 1e-6 && rBot <= 1e-6) return this;

    const ax = opts.aspectX !== undefined ? opts.aspectX : 1.0;
    const az = opts.aspectZ !== undefined ? opts.aspectZ : 1.0;
    const angleOffset = opts.angleOffset !== undefined ? opts.angleOffset : n === 4 ? Math.PI * 0.25 : 0;
    const topOffX = opts.topOffsetX || 0;
    const topOffZ = opts.topOffsetZ || 0;
    const capTop = opts.capTop !== false;
    const capBottom = opts.capBottom !== false;

    const { xf, xformDir } = primitiveTransforms(cx, cy, cz, opts, true);

    const botRing: Array<[number, number, number]> = [];
    const topRing: Array<[number, number, number]> = [];
    for (let i = 0; i < n; i++) {
      const a = angleOffset + (i / n) * Math.PI * 2;
      const ca = Math.cos(a),
        sa = Math.sin(a);
      botRing.push(xf(ca * rBot * ax, -hh, sa * rBot * az));
      topRing.push(xf(ca * rTop * ax + topOffX, hh, sa * rTop * az + topOffZ));
    }

    const botCenter = xf(0, -hh, 0);
    const topCenter = xf(topOffX, hh, topOffZ);

    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const aMid = angleOffset + ((i + 0.5) / n) * Math.PI * 2;
      const outSide = xformDir(Math.cos(aMid), 0, Math.sin(aMid));

      if (rTop > 1e-5 && rBot > 1e-5) {
        this.addQuad(botRing[i], botRing[j], topRing[j], topRing[i], opts, outSide);
      } else if (rBot > 1e-5) {
        this.addTriangle(botRing[i], botRing[j], topCenter, [0, 0], [1, 0], [0.5, 1], opts, outSide);
      } else if (rTop > 1e-5) {
        this.addTriangle(botCenter, topRing[j], topRing[i], [0.5, 0], [1, 1], [0, 1], opts, outSide);
      }
    }

    // Planar caps share a centre and one radial UV per rim position. Use one
    // normal for the entire fan to avoid spurious seams from tiny rounding errors.
    const cap = (ring: MeshVec3[], center: MeshVec3, up: number) => {
      const normal = xformDir(0, up, 0);
      const uv: MeshVec2[] = ring.map((_, i) => {
        const angle = angleOffset + (i / n) * Math.PI * 2;
        return [0.5 + Math.cos(angle) * 0.5, 0.5 + Math.sin(angle) * 0.5];
      });
      const from = this._vertexCount;
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.addTriangle(center, ring[i], ring[j], [0.5, 0.5], uv[i], uv[j], opts, normal);
      }
      const first = from * VERTEX_STRIDE;
      for (let k = first + VERTEX_STRIDE; k < this._vertexCount * VERTEX_STRIDE; k += VERTEX_STRIDE) {
        this.storage[k + 3] = this.storage[first + 3];
        this.storage[k + 4] = this.storage[first + 4];
        this.storage[k + 5] = this.storage[first + 5];
      }
    };
    if (capTop && rTop > 1e-5) cap(topRing, topCenter, 1);
    if (capBottom && rBot > 1e-5) cap(botRing, botCenter, -1);
    return this;
  }

  addCylinder(
    cx: number,
    cy: number,
    cz: number,
    rTop: number,
    rBottom: number,
    height: number,
    segments = 12,
    opts: MeshBuildOpts = {}
  ): this {
    return this.addPrism(cx, cy, cz, segments, rTop, rBottom, height, {
      angleOffset: 0,
      ...opts,
    });
  }

  addCone(
    cx: number,
    cy: number,
    cz: number,
    radius: number,
    height: number,
    segments = 8,
    opts: MeshBuildOpts = {}
  ): this {
    return this.addPrism(cx, cy, cz, segments, 0, radius, height, {
      angleOffset: 0,
      ...opts,
    });
  }

  /**
   * Builds a multi-spire faceted Vitrix crystal cluster with pointed pyramidal tips.
   */
  addCrystalCluster(
    cx: number,
    cy: number,
    cz: number,
    count = 7,
    baseRadius = 0.7,
    height = 1.4,
    opts: MeshBuildOpts = {}
  ): this {
    const rng = new SeededRNG(opts.seed !== undefined ? opts.seed : 4242);
    const coreColor = opts.coreColor || PALETTE.vitrix.viridianCore;
    const midColor = opts.midColor || PALETTE.vitrix.viridianMid;
    const deepColor = opts.deepColor || PALETTE.vitrix.viridianDeep;
    const emissive = opts.emissive !== undefined ? opts.emissive : 1.25;
    const specHatch = opts.specHatch !== undefined ? opts.specHatch : 0.75;
    const tiltSpread = opts.tiltSpread !== undefined ? opts.tiltSpread : 0.55;

    for (let i = 0; i < count; i++) {
      const isCenter = i === 0;
      const isInner = i > 0 && i <= Math.ceil(count * 0.35);
      const frac = isCenter ? 1.0 : isInner ? rng.range(0.65, 0.9) : rng.range(0.32, 0.64);
      const spireH = height * frac;
      const shaftR = baseRadius * (isCenter ? 0.24 : isInner ? rng.range(0.14, 0.21) : rng.range(0.09, 0.16));
      const tipH = spireH * rng.range(0.28, 0.4);
      const bodyH = spireH - tipH;

      const ringR = isCenter ? 0 : baseRadius * (isInner ? rng.range(0.14, 0.36) : rng.range(0.38, 0.76));
      const theta = isCenter ? 0 : (i / Math.max(1, count - 1)) * Math.PI * 2 + rng.range(-0.35, 0.35);
      const ox = Math.cos(theta) * ringR;
      const oz = Math.sin(theta) * ringR;

      const tilt = isCenter ? rng.range(0.02, 0.1) : rng.range(0.16, tiltSpread);
      const tiltDir = theta + rng.range(-0.25, 0.25);
      const rx = Math.sin(tiltDir) * tilt;
      const rz = -Math.cos(tiltDir) * tilt;
      const ry = rng.range(0, Math.PI * 2);

      const sides = rng.next() > 0.4 ? 6 : 5;
      const shaftColor = isCenter ? midColor : i % 3 === 0 ? deepColor : midColor;
      const sub = new MeshBuilder();
      sub.addPrism(0, bodyH * 0.5, 0, sides, shaftR * 0.88, shaftR * 1.1, bodyH, {
        color: shaftColor,
        emissive: emissive * 0.85,
        specHatch,
        capTop: false,
      });
      sub.addPrism(0, bodyH + tipH * 0.5, 0, sides, 0, shaftR * 0.88, tipH, {
        color: coreColor,
        emissive: emissive * 1.15,
        specHatch,
        capBottom: false,
        topOffsetX: rng.range(-shaftR * 0.25, shaftR * 0.25),
        topOffsetZ: rng.range(-shaftR * 0.25, shaftR * 0.25),
      });

      this.merge(sub, cx + ox, cy - 0.04, cz + oz, rx, ry, rz);
    }
    return this;
  }

  /**
   * Builds a heavy comic-book caterpillar track assembly aligned along Z.
   */
  addTrackAssembly(
    cx: number,
    cy: number,
    cz: number,
    length: number,
    height: number,
    width: number,
    opts: MeshBuildOpts = {}
  ): this {
    const beltColor = opts.beltColor || PALETTE.metal.deepSteel;
    const frameColor = opts.frameColor || PALETTE.metal.gunmetal;
    const fenderColor = opts.fenderColor || PALETTE.metal.gunmetal;
    const fenderMask = opts.fenderFactionMask !== undefined ? opts.fenderFactionMask : opts.factionMask || 0.0;
    const specHatch = opts.specHatch !== undefined ? opts.specHatch : 0.6;

    const wheelR = height * 0.42;
    const innerLen = Math.max(0.2, length - wheelR * 2.1);

    // Main track core box + angled front/rear idler wedges
    this.addBeveledBox(cx, cy, cz, width * 0.92, height * 0.84, innerLen + wheelR * 1.25, 0.04, {
      color: beltColor,
      specHatch,
    });

    // Front & rear sprockets/idlers
    this.addCylinder(cx, cy + height * 0.03, cz + innerLen * 0.5, wheelR, wheelR, width * 0.95, 10, {
      axis: 'x',
      color: beltColor,
      specHatch,
    });
    this.addCylinder(cx, cy + height * 0.03, cz - innerLen * 0.5, wheelR, wheelR, width * 0.95, 10, {
      axis: 'x',
      color: beltColor,
      specHatch,
    });

    // Bottom road wheels protruding slightly on outer & inner sides
    const wheelCount = Math.max(3, Math.round(length * 2.2));
    for (let i = 0; i < wheelCount; i++) {
      const t = wheelCount === 1 ? 0 : (i / (wheelCount - 1)) * 2 - 1;
      const wz = cz + t * (innerLen * 0.48);
      this.addCylinder(cx, cy - height * 0.14, wz, wheelR * 0.62, wheelR * 0.62, width * 1.04, 8, {
        axis: 'x',
        color: frameColor,
        specHatch: 0.7,
      });
    }

    // Track tread rib cleats across top/bottom for Sobel detail
    const cleatCount = Math.max(4, Math.round(length * 3.5));
    for (let i = 0; i < cleatCount; i++) {
      const t = (i / (cleatCount - 1)) * 2 - 1;
      const tz = cz + t * (innerLen * 0.52);
      this.addBox(cx, cy + height * 0.42, tz, width * 0.96, 0.03, 0.05, {
        color: frameColor,
        specHatch: 0.5,
      });
    }

    // Top armored return fender skirt
    if (opts.withFender !== false) {
      this.addBeveledBox(cx, cy + height * 0.46, cz, width * 1.06, height * 0.18, length * 0.92, 0.03, {
        color: fenderColor,
        specHatch: 0.65,
        factionMask: fenderMask,
      });
    }
    return this;
  }

  /**
   * Sweeps a segmented flat-shaded pipe along an array of [x, y, z] points.
   */
  addPipe(points: ReadonlyArray<MeshVec3>, radius = 0.08, segments = 8, opts: MeshBuildOpts = {}): this {
    if (!points || points.length < 2) return this;
    const rings: Array<Array<[number, number, number]>> = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      let tx: number, ty: number, tz: number;
      if (i === 0) {
        tx = points[1][0] - p[0];
        ty = points[1][1] - p[1];
        tz = points[1][2] - p[2];
      } else if (i === points.length - 1) {
        tx = p[0] - points[i - 1][0];
        ty = p[1] - points[i - 1][1];
        tz = p[2] - points[i - 1][2];
      } else {
        const d1x = p[0] - points[i - 1][0],
          d1y = p[1] - points[i - 1][1],
          d1z = p[2] - points[i - 1][2];
        const d2x = points[i + 1][0] - p[0],
          d2y = points[i + 1][1] - p[1],
          d2z = points[i + 1][2] - p[2];
        const l1 = Math.hypot(d1x, d1y, d1z) || 1;
        const l2 = Math.hypot(d2x, d2y, d2z) || 1;
        tx = d1x / l1 + d2x / l2;
        ty = d1y / l1 + d2y / l2;
        tz = d1z / l1 + d2z / l2;
      }
      const tl = Math.hypot(tx, ty, tz) || 1;
      tx /= tl;
      ty /= tl;
      tz /= tl;

      const ref: [number, number, number] = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      let bx = ty * ref[2] - tz * ref[1];
      let by = tz * ref[0] - tx * ref[2];
      let bz = tx * ref[1] - ty * ref[0];
      const bl = Math.hypot(bx, by, bz) || 1;
      bx /= bl;
      by /= bl;
      bz /= bl;

      const nx = by * tz - bz * ty;
      const ny = bz * tx - bx * tz;
      const nz = bx * ty - by * tx;

      const ring: Array<[number, number, number]> = [];
      for (let s = 0; s < segments; s++) {
        const a = (s / segments) * Math.PI * 2;
        const ca = Math.cos(a) * radius;
        const sa = Math.sin(a) * radius;
        ring.push([p[0] + bx * ca + nx * sa, p[1] + by * ca + ny * sa, p[2] + bz * ca + nz * sa]);
      }
      rings.push(ring);
    }

    for (let i = 0; i < rings.length - 1; i++) {
      const rA = rings[i];
      const rB = rings[i + 1];
      const pA = points[i];
      const pB = points[i + 1];
      const mid: [number, number, number] = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
      for (let s = 0; s < segments; s++) {
        const s2 = (s + 1) % segments;
        const fMid: [number, number, number] = [
          (rA[s][0] + rA[s2][0] + rB[s][0] + rB[s2][0]) * 0.25 - mid[0],
          (rA[s][1] + rA[s2][1] + rB[s][1] + rB[s2][1]) * 0.25 - mid[1],
          (rA[s][2] + rA[s2][2] + rB[s][2] + rB[s2][2]) * 0.25 - mid[2],
        ];
        this.addQuad(rA[s], rA[s2], rB[s2], rB[s], opts, fMid);
      }
    }

    // End caps
    if (opts.cap !== false) {
      const pStart = points[0];
      const pEnd = points[points.length - 1];
      const dirStart: [number, number, number] = [
        pStart[0] - points[1][0],
        pStart[1] - points[1][1],
        pStart[2] - points[1][2],
      ];
      const dirEnd: [number, number, number] = [
        pEnd[0] - points[points.length - 2][0],
        pEnd[1] - points[points.length - 2][1],
        pEnd[2] - points[points.length - 2][2],
      ];
      for (let s = 0; s < segments; s++) {
        const s2 = (s + 1) % segments;
        this.addTriangle(pStart, rings[0][s2], rings[0][s], [0.5, 0.5], [1, 0.5], [0.5, 1], opts, dirStart);
        this.addTriangle(
          pEnd,
          rings[rings.length - 1][s],
          rings[rings.length - 1][s2],
          [0.5, 0.5],
          [1, 0.5],
          [0.5, 1],
          opts,
          dirEnd
        );
      }
    }
    return this;
  }

  /**
   * Builds chunky layered comic-book foliage puffs (matching Ref #2).
   */
  addFoliageCluster(cx: number, cy: number, cz: number, radius = 0.75, opts: MeshBuildOpts = {}): this {
    const rng = new SeededRNG(opts.seed !== undefined ? opts.seed : 9001);
    const olive = opts.oliveColor || PALETTE.foliage.olive;
    const darkLeaf = opts.darkColor || PALETTE.foliage.darkLeaf;
    const puffs = opts.puffCount !== undefined ? opts.puffCount : 6;

    // Octahedral/dodecahedral puff helper
    const addPuff = (px: number, py: number, pz: number, pr: number, col: MeshVec3, rotY: number): void => {
      const sub = new MeshBuilder();
      const h = pr * 1.18;
      sub.addPrism(0, -h * 0.22, 0, 7, pr, pr * 0.68, h * 0.45, {
        color: col,
        specHatch: 0.0,
        emissive: 0.0,
        capTop: false,
      });
      sub.addPrism(0, h * 0.2, 0, 7, pr * 0.52, pr, h * 0.45, {
        color: col,
        specHatch: 0.0,
        emissive: 0.0,
        capBottom: false,
      });
      this.merge(sub, px, py, pz, rng.range(-0.18, 0.18), rotY, rng.range(-0.18, 0.18));
    };

    // Main central crown + surrounding lower & upper lobes
    addPuff(cx, cy + radius * 0.25, cz, radius * 0.72, olive, rng.range(0, 6.28));
    for (let i = 0; i < puffs; i++) {
      const a = (i / puffs) * Math.PI * 2 + rng.range(-0.25, 0.25);
      const dist = radius * rng.range(0.32, 0.62);
      const pr = radius * rng.range(0.42, 0.62);
      const py = cy + rng.range(-radius * 0.12, radius * 0.42);
      const col = i % 2 === 0 ? darkLeaf : olive;
      addPuff(cx + Math.cos(a) * dist, py, cz + Math.sin(a) * dist, pr, col, rng.range(0, 6.28));
    }
    return this;
  }

  /**
   * Merges another MeshBuilder (or built mesh object) into this builder with optional TRS transform.
   */
  merge(
    other: MergeSourceLike | null | undefined,
    txOrOpts: number | MergeTransformOpts = 0,
    ty = 0,
    tz = 0,
    rx = 0,
    ry = 0,
    rz = 0,
    sx = 1,
    sy = 1,
    sz = 1
  ): this {
    if (!other) return this;
    let posX = typeof txOrOpts === 'number' ? txOrOpts : 0;
    let posY = ty;
    let posZ = tz;
    let rotX = rx;
    let rotY = ry;
    let rotZ = rz;
    let scaleX = sx;
    let scaleY = sy;
    let scaleZ = sz;

    if (typeof txOrOpts === 'object' && txOrOpts !== null) {
      const t = txOrOpts;
      const p = t.pos || [0, 0, 0];
      const r = t.rot || [0, 0, 0];
      const s = t.scale !== undefined ? t.scale : 1;
      posX = p[0];
      posY = p[1];
      posZ = p[2];
      rotX = r[0];
      rotY = r[1];
      rotZ = r[2];
      scaleX = Array.isArray(s) ? s[0] : s;
      scaleY = Array.isArray(s) ? s[1] : s;
      scaleZ = Array.isArray(s) ? s[2] : s;
    }

    const srcVerts = other._verts || other.vertices;
    const srcIdx = other._indices || other.indices;
    if (!srcVerts || !srcIdx || srcIdx.length === 0) return this;

    const baseVertex = this._vertexCount;
    const vertCount = (srcVerts.length / VERTEX_STRIDE) | 0;
    const rotate = rotationYXZ(rotX, rotY, rotZ);
    const hasScale = scaleX !== 1 || scaleY !== 1 || scaleZ !== 1;
    const invSx = scaleX !== 0 ? 1 / scaleX : 1;
    const invSy = scaleY !== 0 ? 1 / scaleY : 1;
    const invSz = scaleZ !== 0 ? 1 / scaleZ : 1;

    if ((baseVertex + vertCount) * VERTEX_STRIDE > this.storage.length) this.reserve(baseVertex + vertCount);
    const verts = this.storage;
    for (let i = 0; i < vertCount; i++) {
      const o = i * VERTEX_STRIDE;
      let px = srcVerts[o] * scaleX;
      let py = srcVerts[o + 1] * scaleY;
      let pz = srcVerts[o + 2] * scaleZ;
      let nx = srcVerts[o + 3] * invSx;
      let ny = srcVerts[o + 4] * invSy;
      let nz = srcVerts[o + 5] * invSz;

      if (rotate) {
        const rp = rotate(px, py, pz);
        px = rp[0];
        py = rp[1];
        pz = rp[2];
        const rn = rotate(nx, ny, nz);
        nx = rn[0];
        ny = rn[1];
        nz = rn[2];
      }
      if (hasScale || rotate) {
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
      }

      const off = baseVertex * VERTEX_STRIDE + o;
      verts[off] = px + posX;
      verts[off + 1] = py + posY;
      verts[off + 2] = pz + posZ;
      verts[off + 3] = nx;
      verts[off + 4] = ny;
      verts[off + 5] = nz;
      verts[off + 6] = srcVerts[o + 6];
      verts[off + 7] = srcVerts[o + 7];
      verts[off + 8] = srcVerts[o + 8];
      verts[off + 9] = srcVerts[o + 9];
      verts[off + 10] = srcVerts[o + 10];
      verts[off + 11] = srcVerts[o + 11];
      verts[off + 12] = srcVerts[o + 12];
      verts[off + 13] = srcVerts[o + 13];
    }

    const flipWinding = scaleX * scaleY * scaleZ < 0;
    for (let i = 0; i < srcIdx.length; i += 3) {
      if (flipWinding) {
        this._indices.push(baseVertex + srcIdx[i], baseVertex + srcIdx[i + 2], baseVertex + srcIdx[i + 1]);
      } else {
        this._indices.push(baseVertex + srcIdx[i], baseVertex + srcIdx[i + 1], baseVertex + srcIdx[i + 2]);
      }
    }
    this._vertexCount += vertCount;
    return this;
  }

  /**
   * Marks vertices [startVertex, vertexCount) as a shader-animated rotating sub-part
   * using aFlags.y (specHatch + spinPart * 10) and aUv (2D rotation pivot in local plane).
   */
  markSpinRange(startVertex: number, spinPart: number, pivotA: number, pivotB: number): this {
    const mode = Math.max(0, Math.min(9, Math.round(spinPart)));
    if (mode <= 0) return this;
    const from = Math.max(0, Math.floor(startVertex));
    for (let v = from; v < this._vertexCount; v++) {
      const o = v * VERTEX_STRIDE;
      const rawSpec = this.storage[o + 12] % 10;
      this.storage[o + 12] = rawSpec + mode * 10;
      this.storage[o + 6] = pivotA;
      this.storage[o + 7] = pivotB;
    }
    return this;
  }

  build(): BuiltMesh {
    return {
      vertices: new Float32Array(this._verts),
      indices: this._vertexCount <= 65535 ? new Uint16Array(this._indices) : new Uint32Array(this._indices),
      vertexCount: this._vertexCount,
      triangleCount: (this._indices.length / 3) | 0,
    };
  }
}
