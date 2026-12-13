/**
 * Core math, coordinate constants, projection helpers, and deterministic RNG.
 * Right-handed Y-up: X = East, Y = Up, Z = South.
 */

export const TILE_SIZE = 2.0;
export const MAP_SIZE = 192;
export const WORLD_SIZE = TILE_SIZE * MAP_SIZE;

export interface Ray3 {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

export interface ScreenProjection {
  x: number;
  y: number;
  ndcZ: number;
  visible: boolean;
}

export type Vec3Like = Float32Array | readonly number[];
export type Mat4Like = Float32Array | readonly number[];

export const clamp = (v: number, min: number, max: number): number => (v < min ? min : v > max ? max : v);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = clamp((x - e0) / (e1 - e0), 0, 1);
  return t * t * (3 - 2 * t);
};

export function angleDiff(a: number, b: number): number {
  const turn = Math.PI * 2;
  let d = b - a + Math.PI;
  // Two pi has three trailing zero bits in its binary64 significand.
  // The first eight multiples are exact, so subtracting a truncated
  // number of turns reproduces the remainder even at the wrap boundary.
  if (Math.abs(d) < 8 * turn) d -= Math.trunc(d / turn) * turn;
  else d %= turn;
  if (d < 0) d += turn;
  return d - Math.PI;
}

export function lerpAngle(a: number, b: number, t: number): number {
  return a + angleDiff(a, b) * t;
}

export class SeededRNG {
  state: number;

  constructor(seed = 1337) {
    this.state = seed >>> 0;
  }
  next(): number {
    let t = (this.state += 0x6d2b79f5);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(min: number, max: number): number {
    return min + (max - min) * this.next();
  }
  int(min: number, maxInclusive: number): number {
    return Math.floor(this.range(min, maxInclusive + 1));
  }
}

export function mulberry32(seed: number): () => number {
  const rng = new SeededRNG(seed);
  return () => rng.next();
}

const COMPASS_8_DIRS = ['E', 'SE', 'S', 'SW', 'W', 'NW', 'N', 'NE'] as const;

/** 8-way compass direction from delta vector (North = -Z, East = +X). */
export function compassDirectionFromDelta(dx: number, dz: number): string {
  const angle = Math.atan2(dz, dx);
  const idx = ((Math.round((angle / (Math.PI * 2)) * 8) % 8) + 8) % 8;
  return COMPASS_8_DIRS[idx];
}

export const Vec2 = {
  len: (x: number, y: number): number => Math.hypot(x, y),
  dist: (ax: number, ay: number, bx: number, by: number): number => Math.hypot(bx - ax, by - ay),
};

export const Vec3 = {
  create: (x = 0, y = 0, z = 0): Float32Array => new Float32Array([x, y, z]),
  normalize(out: Float32Array, a: Vec3Like): Float32Array {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    out[0] = a[0] / l;
    out[1] = a[1] / l;
    out[2] = a[2] / l;
    return out;
  },
  cross(out: Float32Array, a: Vec3Like, b: Vec3Like): Float32Array {
    const ax = a[0],
      ay = a[1],
      az = a[2];
    const bx = b[0],
      by = b[1],
      bz = b[2];
    out[0] = ay * bz - az * by;
    out[1] = az * bx - ax * bz;
    out[2] = ax * by - ay * bx;
    return out;
  },
  dot: (a: Vec3Like, b: Vec3Like): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2],
};

export const Mat4 = {
  create: (): Float32Array => {
    const m = new Float32Array(16);
    m[0] = m[5] = m[10] = m[15] = 1;
    return m;
  },
  identity(out: Float32Array): Float32Array {
    out.fill(0);
    out[0] = out[5] = out[10] = out[15] = 1;
    return out;
  },
  multiply(out: Float32Array, a: Mat4Like, b: Mat4Like): Float32Array {
    const a00 = a[0],
      a01 = a[1],
      a02 = a[2],
      a03 = a[3];
    const a10 = a[4],
      a11 = a[5],
      a12 = a[6],
      a13 = a[7];
    const a20 = a[8],
      a21 = a[9],
      a22 = a[10],
      a23 = a[11];
    const a30 = a[12],
      a31 = a[13],
      a32 = a[14],
      a33 = a[15];
    for (let i = 0; i < 4; i++) {
      const b0 = b[i * 4],
        b1 = b[i * 4 + 1],
        b2 = b[i * 4 + 2],
        b3 = b[i * 4 + 3];
      out[i * 4] = b0 * a00 + b1 * a10 + b2 * a20 + b3 * a30;
      out[i * 4 + 1] = b0 * a01 + b1 * a11 + b2 * a21 + b3 * a31;
      out[i * 4 + 2] = b0 * a02 + b1 * a12 + b2 * a22 + b3 * a32;
      out[i * 4 + 3] = b0 * a03 + b1 * a13 + b2 * a23 + b3 * a33;
    }
    return out;
  },
  perspective(out: Float32Array, fovyRad: number, aspect: number, near: number, far: number): Float32Array {
    const f = 1.0 / Math.tan(fovyRad / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  },
  ortho(
    out: Float32Array,
    left: number,
    right: number,
    bottom: number,
    top: number,
    near: number,
    far: number
  ): Float32Array {
    out.fill(0);
    const lr = 1 / (left - right);
    const bt = 1 / (bottom - top);
    const nf = 1 / (near - far);
    out[0] = -2 * lr;
    out[5] = -2 * bt;
    out[10] = 2 * nf;
    out[12] = (left + right) * lr;
    out[13] = (top + bottom) * bt;
    out[14] = (far + near) * nf;
    out[15] = 1;
    return out;
  },
  lookAt(out: Float32Array, eye: Vec3Like, target: Vec3Like, up: Vec3Like): Float32Array {
    let zx = eye[0] - target[0],
      zy = eye[1] - target[1],
      zz = eye[2] - target[2];
    let len = Math.hypot(zx, zy, zz) || 1;
    zx /= len;
    zy /= len;
    zz /= len;
    let xx = up[1] * zz - up[2] * zy;
    let xy = up[2] * zx - up[0] * zz;
    let xz = up[0] * zy - up[1] * zx;
    len = Math.hypot(xx, xy, xz) || 1;
    xx /= len;
    xy /= len;
    xz /= len;
    const yx = zy * xz - zz * xy;
    const yy = zz * xx - zx * xz;
    const yz = zx * xy - zy * xx;
    out[0] = xx;
    out[1] = yx;
    out[2] = zx;
    out[3] = 0;
    out[4] = xy;
    out[5] = yy;
    out[6] = zy;
    out[7] = 0;
    out[8] = xz;
    out[9] = yz;
    out[10] = zz;
    out[11] = 0;
    out[12] = -(xx * eye[0] + xy * eye[1] + xz * eye[2]);
    out[13] = -(yx * eye[0] + yy * eye[1] + yz * eye[2]);
    out[14] = -(zx * eye[0] + zy * eye[1] + zz * eye[2]);
    out[15] = 1;
    return out;
  },
  fromTRS(
    out: Float32Array,
    tx: number,
    ty: number,
    tz: number,
    rx: number,
    ry: number,
    rz: number,
    sx: number,
    sy: number,
    sz: number
  ): Float32Array {
    // Y-X-Z Euler order
    const cy = Math.cos(ry),
      syR = Math.sin(ry);
    const cx = Math.cos(rx),
      sxR = Math.sin(rx);
    const cz = Math.cos(rz),
      szR = Math.sin(rz);

    const m00 = cy * cz + syR * sxR * szR;
    const m01 = cx * szR;
    const m02 = -syR * cz + cy * sxR * szR;

    const m10 = -cy * szR + syR * sxR * cz;
    const m11 = cx * cz;
    const m12 = syR * szR + cy * sxR * cz;

    const m20 = syR * cx;
    const m21 = -sxR;
    const m22 = cy * cx;

    out[0] = m00 * sx;
    out[1] = m01 * sx;
    out[2] = m02 * sx;
    out[3] = 0;
    out[4] = m10 * sy;
    out[5] = m11 * sy;
    out[6] = m12 * sy;
    out[7] = 0;
    out[8] = m20 * sz;
    out[9] = m21 * sz;
    out[10] = m22 * sz;
    out[11] = 0;
    out[12] = tx;
    out[13] = ty;
    out[14] = tz;
    out[15] = 1;
    return out;
  },
  invert(out: Float32Array, m: Mat4Like): Float32Array | null {
    const a00 = m[0],
      a01 = m[1],
      a02 = m[2],
      a03 = m[3];
    const a10 = m[4],
      a11 = m[5],
      a12 = m[6],
      a13 = m[7];
    const a20 = m[8],
      a21 = m[9],
      a22 = m[10],
      a23 = m[11];
    const a30 = m[12],
      a31 = m[13],
      a32 = m[14],
      a33 = m[15];
    const b00 = a00 * a11 - a01 * a10;
    const b01 = a00 * a12 - a02 * a10;
    const b02 = a00 * a13 - a03 * a10;
    const b03 = a01 * a12 - a02 * a11;
    const b04 = a01 * a13 - a03 * a11;
    const b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30;
    const b07 = a20 * a32 - a22 * a30;
    const b08 = a20 * a33 - a23 * a30;
    const b09 = a21 * a32 - a22 * a31;
    const b10 = a21 * a33 - a23 * a31;
    const b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1.0 / det;
    out[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    out[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    out[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    out[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    out[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    out[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    out[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    out[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    out[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    out[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    out[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    out[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    out[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    out[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    out[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    out[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return out;
  },
  transformPoint(m: Mat4Like, x: number, y: number, z: number): [number, number, number] {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
    ];
  },
};

export function unprojectRay(ndcX: number, ndcY: number, invViewProj: Mat4Like): Ray3 {
  const near = Mat4.transformPoint(invViewProj, ndcX, ndcY, -1);
  const far = Mat4.transformPoint(invViewProj, ndcX, ndcY, 1);
  const dx = far[0] - near[0];
  const dy = far[1] - near[1];
  const dz = far[2] - near[2];
  const len = Math.hypot(dx, dy, dz) || 1;
  return {
    ox: near[0],
    oy: near[1],
    oz: near[2],
    dx: dx / len,
    dy: dy / len,
    dz: dz / len,
  };
}

export function rayIntersectsPlane(ray: Ray3, planeY = 0): [number, number, number] | null {
  if (Math.abs(ray.dy) < 1e-5) return null;
  const t = (planeY - ray.oy) / ray.dy;
  if (t < 0) return null;
  return [ray.ox + ray.dx * t, planeY, ray.oz + ray.dz * t];
}

export function projectToScreen(
  wx: number,
  wy: number,
  wz: number,
  viewProj: Mat4Like,
  width: number,
  height: number,
  out?: ScreenProjection
): ScreenProjection | null {
  const clipX = viewProj[0] * wx + viewProj[4] * wy + viewProj[8] * wz + viewProj[12];
  const clipY = viewProj[1] * wx + viewProj[5] * wy + viewProj[9] * wz + viewProj[13];
  const clipZ = viewProj[2] * wx + viewProj[6] * wy + viewProj[10] * wz + viewProj[14];
  const clipW = viewProj[3] * wx + viewProj[7] * wy + viewProj[11] * wz + viewProj[15];
  if (clipW <= 0.001) return null;
  const ndcX = clipX / clipW;
  const ndcY = clipY / clipW;
  const ndcZ = clipZ / clipW;
  const x = (ndcX * 0.5 + 0.5) * width;
  const y = (1.0 - (ndcY * 0.5 + 0.5)) * height;
  const visible = ndcZ >= -1 && ndcZ <= 1;
  if (out) {
    out.x = x;
    out.y = y;
    out.ndcZ = ndcZ;
    out.visible = visible;
    return out;
  }
  return { x, y, ndcZ, visible };
}
