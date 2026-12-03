/**
 * Procedural flat-shaded 3D mesh builder for POSTFLESH WebGL2 comic renderer.
 * Vertex layout (14 floats):
 *   [px, py, pz, nx, ny, nz, u, v, r, g, b, emissive, specHatch, factionMask]
 * Indices: Uint32Array, CCW outward winding, zero degenerate triangles.
 */

import { SeededRNG } from './math.js';
import { PALETTE } from '../assets/palette.js';

export const VERTEX_STRIDE = 14;

const DEFAULT_COLOR = [0.6, 0.6, 0.6];

function rotateYXZ(x, y, z, rx, ry, rz) {
  if (rx === 0 && ry === 0 && rz === 0) return [x, y, z];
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

  return [m00 * x + m10 * y + m20 * z, m01 * x + m11 * y + m21 * z, m02 * x + m12 * y + m22 * z];
}

function makeTransformFn(cx, cy, cz, opts) {
  const rot = opts.rot || [0, 0, 0];
  const rx = rot[0] || 0;
  const ry = rot[1] || 0;
  const rz = rot[2] || 0;
  const sc = opts.scale;
  const sx = Array.isArray(sc) ? sc[0] : sc !== undefined ? sc : 1;
  const sy = Array.isArray(sc) ? sc[1] : sc !== undefined ? sc : 1;
  const sz = Array.isArray(sc) ? sc[2] : sc !== undefined ? sc : 1;
  const hasRot = rx !== 0 || ry !== 0 || rz !== 0;

  return (lx, ly, lz) => {
    let x = lx * sx;
    let y = ly * sy;
    let z = lz * sz;
    if (hasRot) {
      const r = rotateYXZ(x, y, z, rx, ry, rz);
      x = r[0];
      y = r[1];
      z = r[2];
    }
    return [cx + x, cy + y, cz + z];
  };
}

export class MeshBuilder {
  constructor() {
    this._verts = [];
    this._indices = [];
    this._vertexCount = 0;
  }

  get vertexCount() {
    return this._vertexCount;
  }

  get triangleCount() {
    return (this._indices.length / 3) | 0;
  }

  _pushVertex(p, n, uv, opts) {
    const c = opts.color || DEFAULT_COLOR;
    const emissive = opts.emissive !== undefined ? opts.emissive : 0.0;
    const specHatch = opts.specHatch !== undefined ? opts.specHatch : 0.0;
    const factionMask = opts.factionMask !== undefined ? opts.factionMask : 0.0;
    this._verts.push(
      p[0],
      p[1],
      p[2],
      n[0],
      n[1],
      n[2],
      uv[0],
      uv[1],
      c[0],
      c[1],
      c[2],
      emissive,
      specHatch,
      factionMask
    );
    const idx = this._vertexCount;
    this._vertexCount++;
    return idx;
  }

  /**
   * Emits a flat-shaded triangle, enforcing CCW outward winding and rejecting degenerates.
   */
  addTriangle(p0, p1, p2, uv0, uv1, uv2, opts = {}, outwardHint = null) {
    let a = p0,
      b = p1,
      c = p2;
    let ta = uv0 || [0, 0],
      tb = uv1 || [1, 0],
      tc = uv2 || [0, 1];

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

    const n = [nx, ny, nz];
    const i0 = this._pushVertex(a, n, ta, opts);
    const i1 = this._pushVertex(b, n, tb, opts);
    const i2 = this._pushVertex(c, n, tc, opts);
    this._indices.push(i0, i1, i2);
  }

  /**
   * Emits a flat-shaded quad (p0, p1, p2, p3 in CCW order) as two triangles.
   */
  addQuad(p0, p1, p2, p3, opts = {}, outwardHint = null) {
    const uvScale = opts.uvScale !== undefined ? opts.uvScale : 1.0;
    const uLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]) * uvScale;
    const vLen = Math.hypot(p3[0] - p0[0], p3[1] - p0[1], p3[2] - p0[2]) * uvScale;
    const uv0 = [0, 0];
    const uv1 = [uLen, 0];
    const uv2 = [uLen, vLen];
    const uv3 = [0, vLen];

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

    this.addTriangle(p0, q1, p2, uv0, u1, uv2, opts, null);
    this.addTriangle(p0, p2, q3, uv0, uv2, u3, opts, null);
  }

  addBox(cx, cy, cz, w, h, d, opts = {}) {
    const hx = w * 0.5,
      hy = h * 0.5,
      hz = d * 0.5;
    if (hx <= 1e-6 || hy <= 1e-6 || hz <= 1e-6) return this;
    const xf = makeTransformFn(cx, cy, cz, opts);
    const r = opts.rot || [0, 0, 0];
    const xformDir = (dx, dy, dz) => rotateYXZ(dx, dy, dz, r[0] || 0, r[1] || 0, r[2] || 0);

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

  addBeveledBox(cx, cy, cz, w, h, d, bevel = 0.08, opts = {}) {
    const hx = w * 0.5,
      hy = h * 0.5,
      hz = d * 0.5;
    const b = Math.min(bevel, hx * 0.45, hy * 0.45, hz * 0.45);
    if (b <= 1e-4) return this.addBox(cx, cy, cz, w, h, d, opts);

    const ix = hx - b,
      iy = hy - b,
      iz = hz - b;
    const xf = makeTransformFn(cx, cy, cz, opts);
    const r = opts.rot || [0, 0, 0];
    const xformDir = (dx, dy, dz) => rotateYXZ(dx, dy, dz, r[0] || 0, r[1] || 0, r[2] || 0);

    const vx = (sx, sy, sz) => xf(sx * hx, sy * iy, sz * iz);
    const vy = (sx, sy, sz) => xf(sx * ix, sy * hy, sz * iz);
    const vz = (sx, sy, sz) => xf(sx * ix, sy * iy, sz * hz);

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
  addPrism(cx, cy, cz, sides, radiusTop, radiusBottom, height, opts = {}) {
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

    let baseRot = opts.rot ? [...opts.rot] : [0, 0, 0];
    if (opts.axis === 'z') {
      baseRot = [baseRot[0] + Math.PI * 0.5, baseRot[1], baseRot[2]];
    } else if (opts.axis === 'x') {
      baseRot = [baseRot[0], baseRot[1], baseRot[2] - Math.PI * 0.5];
    }

    const localOpts = { ...opts, rot: baseRot };
    const xf = makeTransformFn(cx, cy, cz, localOpts);
    const xformDir = (dx, dy, dz) => rotateYXZ(dx, dy, dz, baseRot[0], baseRot[1], baseRot[2]);

    const botRing = [];
    const topRing = [];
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
        this.addQuad(botRing[i], botRing[j], topRing[j], topRing[i], localOpts, outSide);
      } else if (rBot > 1e-5) {
        this.addTriangle(botRing[i], botRing[j], topCenter, [0, 0], [1, 0], [0.5, 1], localOpts, outSide);
      } else if (rTop > 1e-5) {
        this.addTriangle(botCenter, topRing[j], topRing[i], [0.5, 0], [1, 1], [0, 1], localOpts, outSide);
      }
    }

    if (capTop && rTop > 1e-5) {
      const outUp = xformDir(0, 1, 0);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.addTriangle(topCenter, topRing[j], topRing[i], [0.5, 0.5], [1, 0.5], [0.5, 1], localOpts, outUp);
      }
    }
    if (capBottom && rBot > 1e-5) {
      const outDown = xformDir(0, -1, 0);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.addTriangle(botCenter, botRing[i], botRing[j], [0.5, 0.5], [1, 0.5], [0.5, 1], localOpts, outDown);
      }
    }
    return this;
  }

  addCylinder(cx, cy, cz, rTop, rBottom, height, segments = 12, opts = {}) {
    return this.addPrism(cx, cy, cz, segments, rTop, rBottom, height, {
      angleOffset: 0,
      ...opts,
    });
  }

  addCone(cx, cy, cz, radius, height, segments = 8, opts = {}) {
    return this.addPrism(cx, cy, cz, segments, 0, radius, height, {
      angleOffset: 0,
      ...opts,
    });
  }

  /**
   * Builds a multi-spire faceted Vitrix crystal cluster with pointed pyramidal tips.
   */
  addCrystalCluster(cx, cy, cz, count = 7, baseRadius = 0.7, height = 1.4, opts = {}) {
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
  addTrackAssembly(cx, cy, cz, length, height, width, opts = {}) {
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
  addPipe(points, radius = 0.08, segments = 8, opts = {}) {
    if (!points || points.length < 2) return this;
    const rings = [];

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      let tx, ty, tz;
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

      const ref = Math.abs(ty) < 0.9 ? [0, 1, 0] : [1, 0, 0];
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

      const ring = [];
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
      const mid = [(pA[0] + pB[0]) * 0.5, (pA[1] + pB[1]) * 0.5, (pA[2] + pB[2]) * 0.5];
      for (let s = 0; s < segments; s++) {
        const s2 = (s + 1) % segments;
        const fMid = [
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
      const dirStart = [pStart[0] - points[1][0], pStart[1] - points[1][1], pStart[2] - points[1][2]];
      const dirEnd = [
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
  addFoliageCluster(cx, cy, cz, radius = 0.75, opts = {}) {
    const rng = new SeededRNG(opts.seed !== undefined ? opts.seed : 9001);
    const olive = opts.oliveColor || PALETTE.foliage.olive;
    const darkLeaf = opts.darkColor || PALETTE.foliage.darkLeaf;
    const puffs = opts.puffCount !== undefined ? opts.puffCount : 6;

    // Octahedral/dodecahedral puff helper
    const addPuff = (px, py, pz, pr, col, rotY) => {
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
  merge(other, tx = 0, ty = 0, tz = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    if (!other) return this;
    if (typeof tx === 'object' && tx !== null) {
      const t = tx;
      const p = t.pos || [0, 0, 0];
      const r = t.rot || [0, 0, 0];
      const s = t.scale !== undefined ? t.scale : 1;
      tx = p[0];
      ty = p[1];
      tz = p[2];
      rx = r[0];
      ry = r[1];
      rz = r[2];
      sx = Array.isArray(s) ? s[0] : s;
      sy = Array.isArray(s) ? s[1] : s;
      sz = Array.isArray(s) ? s[2] : s;
    }

    const srcVerts = other._verts || other.vertices;
    const srcIdx = other._indices || other.indices;
    if (!srcVerts || !srcIdx || srcIdx.length === 0) return this;

    const baseVertex = this._vertexCount;
    const vertCount = (srcVerts.length / VERTEX_STRIDE) | 0;
    const hasRot = rx !== 0 || ry !== 0 || rz !== 0;
    const hasScale = sx !== 1 || sy !== 1 || sz !== 1;
    const invSx = sx !== 0 ? 1 / sx : 1;
    const invSy = sy !== 0 ? 1 / sy : 1;
    const invSz = sz !== 0 ? 1 / sz : 1;

    for (let i = 0; i < vertCount; i++) {
      const o = i * VERTEX_STRIDE;
      let px = srcVerts[o] * sx;
      let py = srcVerts[o + 1] * sy;
      let pz = srcVerts[o + 2] * sz;
      let nx = srcVerts[o + 3] * invSx;
      let ny = srcVerts[o + 4] * invSy;
      let nz = srcVerts[o + 5] * invSz;

      if (hasRot) {
        const rp = rotateYXZ(px, py, pz, rx, ry, rz);
        px = rp[0];
        py = rp[1];
        pz = rp[2];
        const rn = rotateYXZ(nx, ny, nz, rx, ry, rz);
        nx = rn[0];
        ny = rn[1];
        nz = rn[2];
      }
      if (hasScale || hasRot) {
        const nl = Math.hypot(nx, ny, nz) || 1;
        nx /= nl;
        ny /= nl;
        nz /= nl;
      }

      this._verts.push(
        px + tx,
        py + ty,
        pz + tz,
        nx,
        ny,
        nz,
        srcVerts[o + 6],
        srcVerts[o + 7],
        srcVerts[o + 8],
        srcVerts[o + 9],
        srcVerts[o + 10],
        srcVerts[o + 11],
        srcVerts[o + 12],
        srcVerts[o + 13]
      );
    }

    const flipWinding = sx * sy * sz < 0;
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

  build() {
    return {
      vertices: new Float32Array(this._verts),
      indices: new Uint32Array(this._indices),
      vertexCount: this._vertexCount,
      triangleCount: (this._indices.length / 3) | 0,
    };
  }
}
