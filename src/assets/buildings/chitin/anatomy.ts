import type { CpuMesh, MaterialDef, ModelPart, Vec3Tuple } from '../../models.js';
import { type BuildingBuilderContext, type NativeModelExtra, NATIVE_PAD_H } from '../primitives.js';
import { C } from './palette.js';
import { Carapace } from './shells.js';

type V = Vec3Tuple;
type Section = [x: number, y: number, z: number, radius: number];

export const sides = [-1, 1] as const;
export const turn = Math.PI * 2;
export const up = NATIVE_PAD_H;

function unit(x: number, y: number, z: number): V {
  const length = Math.hypot(x, y, z) || 1;
  return [x / length, y / length, z / length];
}
function cross(a: V, b: V): V {
  return unit(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]);
}

/** Swept bones, shells and organs share the same ink, scale and negative space.
 * Coordinates face +Z. Radial angles run clockwise from +Z toward +X. */
export class Growth extends Carapace {
  // Transport a section frame down the curve to keep the facets on the same
  // side through bends. Ends are embedded in sockets or taper to points.
  stem(path: Section[], material: MaterialDef | MaterialDef[], n = 4) {
    const from = this.vertexCount;
    let normal: V = [1, 0, 0];
    let ring: V[] = [];
    for (let i = 0; i < path.length; i++) {
      const p = path[i],
        prev = path[Math.max(i - 1, 0)],
        next = path[Math.min(i + 1, path.length - 1)];
      const tangent = unit(next[0] - prev[0], next[1] - prev[1], next[2] - prev[2]);
      if (i === 0 && Math.abs(tangent[0]) > 0.89) normal = [0, 0, 1];
      const binormal = cross(tangent, normal);
      normal = cross(binormal, tangent);
      const old = ring;
      ring = [];
      for (let j = 0; j < n; j++) {
        const a = (turn * j) / n;
        const c = Math.cos(a) * p[3],
          s = Math.sin(a) * p[3];
        ring.push([
          p[0] + c * normal[0] + s * binormal[0],
          p[1] + c * normal[1] + s * binormal[1],
          p[2] + c * normal[2] + s * binormal[2],
        ]);
      }
      if (!i) continue;
      const mat = Array.isArray(material) ? material[Math.min(i - 1, material.length - 1)] : material;
      for (let j = 0; j < n; j++) {
        const k = (j + 1) % n;
        if (!p[3]) this.addTriangle(old[j], old[k], ring[j], null, null, null, mat);
        else if (!prev[3]) this.addTriangle(old[j], ring[k], ring[j], null, null, null, mat);
        else this.addQuad(old[j], old[k], ring[k], ring[j], mat);
      }
    }
    this.soften(from);
    this.settle(from, Math.max(...path.map((q) => q[3])));
  }

  thorn(x: number, y: number, z: number, r: number, dx: number, dy: number, dz: number, mat = C.ivory) {
    this.stem(
      [
        [x, y, z, r],
        [x + dx, y + dy, z + dz, 0],
      ],
      mat,
      5
    );
  }

  // Two-toned hooked bone inclined in a radial plane.
  hook(x: number, y: number, z: number, a: number, r: number, h: number, reach: number, base = C.bone, tip = C.ivory) {
    const dx = Math.sin(a),
      dz = Math.cos(a);
    const bend = reach * 0.65 + Math.sign(reach || 1) * Math.abs(h) * 0.17;
    this.stem(
      [
        [x, y, z, r],
        [x + dx * bend, y + h * 0.43, z + dz * bend, r * 0.71],
        [x + dx * (bend * 0.65 + reach * 0.35), y + h * 0.75, z + dz * (bend * 0.65 + reach * 0.35), r * 0.42],
        [x + dx * reach, y + h, z + dz * reach, 0],
      ],
      [base, tip],
      5
    );
  }

  // Elliptic masses with tapered ends. No coplanar caps between the lobes.
  sac(x: number, y: number, z: number, rx: number, ry: number, rz: number, base = C.iris, top = C.orchid, n = 7) {
    const opts = { aspectX: rx, aspectZ: rz, capTop: false, capBottom: false };
    const from = this.vertexCount;
    if (n < 7) {
      this.addPrism(x, y - 0.64 * ry, z, n, 0.91, 0, 0.72 * ry, { ...opts, ...base });
      this.addPrism(x, y + 0.09 * ry, z, n, 0.84, 0.91, 0.74 * ry, { ...opts, ...base });
      this.addPrism(x, y + 0.73 * ry, z, n, 0, 0.84, 0.54 * ry, { ...opts, ...top });
      this.soften(from);
      this.settle(from, (rx + ry + rz) / 3);
      return;
    }
    this.addPrism(x, y - 0.77 * ry, z, n, 0.83, 0, 0.46 * ry, { ...opts, ...base });
    this.addPrism(x, y - 0.27 * ry, z, n, 1, 0.83, 0.54 * ry, { ...opts, ...base });
    this.addPrism(x, y + 0.28 * ry, z, n, 0.84, 1, 0.56 * ry, { ...opts, ...base });
    this.addPrism(x, y + 0.71 * ry, z, n, 0.49, 0.84, 0.3 * ry, { ...opts, ...top });
    this.addPrism(x, y + 0.93 * ry, z, n, 0, 0.49, 0.14 * ry, { ...opts, ...top });
    this.soften(from);
    this.settle(from, (rx + ry + rz) / 3);
  }

  // Tear-shaped bulb, with a smaller daughter cyst and a painted catchlight.
  bud(x: number, y: number, z: number, rx: number, ry: number, rz: number, base = C.orchid, top = C.pink) {
    this.sac(x, y, z, rx, ry, rz, base, top, 9);
    this.sac(x + rx * 0.48, y + ry * 0.38, z + rz * 0.59, rx * 0.36, ry * 0.37, rz * 0.34, base, top, 6);
    this.addPrism(x - rx * 0.32, y + ry * 0.83, z + rz * 0.16, 5, 0, rx * 0.23, ry * 0.16, {
      ...C.gleam,
      rot: [0.2, 0, 0.34],
      aspectZ: (rz / rx) * 0.65,
      capBottom: false,
    });
  }

  // Pointed, overlapping scale with a raised keel, cut shoulders, inked
  // underside and lighter bevel. Base at y, upper attachment at y+h.
  scale(x: number, y: number, z: number, a: number, w: number, h: number, d: number, plate = C.plate, lip = C.ridge) {
    const c = Math.cos(a),
      s = Math.sin(a);
    const pt = (u: number, v: number, q: number): V => [
      x + c * u * w + s * q * d,
      y + v * h,
      z - s * u * w + c * q * d,
    ];
    const tip = pt(0, 0, 1),
      peak = pt(0, 0.6, 0.91),
      root = pt(0, 1.11, 0.18),
      back = pt(0, 0.38, 0.06);
    for (const side of sides) {
      const upper = pt(side * 0.76, 0.88, 0),
        corner = pt(side, 0.48, 0.49),
        tooth = pt(side * 0.85, 0.23, 0.76);
      const out: V = [s + side * c * 0.4, 0.3, c - side * s * 0.4];
      this.addQuad(upper, root, peak, corner, side > 0 ? plate : lip, out);
      this.addTriangle(peak, tooth, corner, null, null, null, plate, out);
      this.addTriangle(peak, tip, tooth, null, null, null, side > 0 ? C.shell : plate, out);
      this.addQuad(back, corner, tooth, tip, C.seam, [-s + side * c, -0.8, -c - side * s]);
      this.addTriangle(back, upper, corner, null, null, null, C.shell, [side * c, -0.3, -side * s]);
      this.addTriangle(back, root, upper, null, null, null, C.seam, [-s, -0.4, -c]);
    }
  }

  // An armored flying buttress built up in overlapping scales.
  leg(a: number, inner: number, outer: number, y: number, height: number, w: number, count = 3) {
    const s = Math.sin(a),
      c = Math.cos(a),
      step = (outer - inner) / count;
    this.stem(
      [
        [s * inner, y + height * 0.87, c * inner, w * 0.74],
        [s * (inner + outer) * 0.5, y + height * 0.44, c * (inner + outer) * 0.5, w],
        [s * (outer - step * 0.35), y, c * (outer - step * 0.35), w * 0.65],
      ],
      C.shell
    );
    for (let i = 0; i < count; i++) {
      const r = outer - step * (i + 1);
      this.scale(
        s * r,
        y + (height * i) / count,
        c * r,
        a,
        w * (1 - i * 0.07),
        (height * 1.31) / count,
        step * 1.24,
        i === 0 ? C.shell : C.plate,
        i === 0 ? C.plate : C.ridge
      );
    }
    this.hook(
      s * (inner + step * 0.48),
      y + height * 0.9,
      c * (inner + step * 0.48),
      a,
      w * 0.36,
      height * 0.53,
      step * 0.52
    );
  }

  gem(
    x: number,
    y: number,
    z: number,
    r: number,
    h: number,
    base = C.iris,
    mid = C.orchid,
    tip = C.pink,
    dx = 0,
    dz = 0
  ) {
    const point = (i: number, t: number, s: number): V => [
      x + dx * t + Math.sin((i * turn) / 5) * r * s,
      y + h * t,
      z + dz * t + Math.cos((i * turn) / 5) * r * s,
    ];
    for (let i = 0; i < 5; i++) {
      const u = point(i, 0.32, 1),
        v = point(i + 1, 0.32, 1),
        p = point(i + 0.5, 0.73, 0.81),
        q = point(i - 0.5, 0.73, 0.81);
      this.addTriangle(point(0, 0, 0), v, u, null, null, null, base);
      this.addTriangle(u, v, p, null, null, null, mid);
      this.addTriangle(u, p, q, null, null, null, i % 2 ? tip : mid);
      this.addTriangle(q, p, point(0, 1, 0), null, null, null, i % 2 ? mid : tip);
    }
  }

  cluster(x: number, z: number, h: number, y = 0.09, orchid = false) {
    for (const i of [-1, 0, 1]) {
      const d = i * h * 0.35;
      this.gem(
        x + d * 0.45,
        y,
        z + (i ? 0.08 : -0.06),
        h * (i ? 0.17 : 0.24),
        h * (i ? 0.66 : 1),
        orchid ? C.iris : C.moss,
        orchid ? C.orchid : C.acid,
        orchid ? C.pink : C.lime,
        d,
        0.06 * h
      );
    }
  }

  crown(y: number, r: number, h: number, green = false) {
    this.gem(0, y, 0, r * 0.68, h, C.acid, green ? C.acid : C.orchid, green ? C.lime : C.pink);
    for (let i = 0; i < 5; i++) {
      const a = (i * turn) / 5,
        x = r * Math.sin(a),
        z = r * Math.cos(a);
      this.hook(x * 0.52, y - 0.08, z * 0.52, a, r * 0.24, h * (i % 2 ? 0.93 : 0.71), r * 0.16, C.shell, C.ridge);
      this.gem(
        x * 0.48,
        y - 0.12,
        z * 0.48,
        r * 0.26,
        h * 0.52,
        C.moss,
        C.acid,
        green ? C.lime : C.nerve,
        x * 0.18,
        z * 0.18
      );
    }
  }

  // Hollow annulus used for a gullet, a recessed well or an orbit of light.
  rim(
    x: number,
    y: number,
    z: number,
    r: number,
    width: number,
    height: number,
    mat: MaterialDef,
    n = 12,
    rz = r,
    wall = mat
  ) {
    const p = (i: number, inner: number, dy: number): V => [
      x + Math.sin((i * turn) / n) * (r - inner * width),
      y + dy,
      z + Math.cos((i * turn) / n) * (rz - inner * width),
    ];
    for (let i = 0; i < n; i++) {
      const a = p(i, 0, 0),
        b = p(i + 1, 0, 0),
        c = p(i + 1, 1, 0),
        d = p(i, 1, 0);
      this.addQuad(a, b, c, d, mat);
      this.addQuad(p(i, 0, -height), p(i + 1, 0, -height), b, a, wall);
      this.addQuad(d, c, p(i + 1, 1, -height), p(i, 1, -height), wall);
    }
  }

  // Organic rib, spanning the full opening with flared root feet.
  rib(z: number, r: number, y: number, h: number, t: number, x = 0, vertebra = true) {
    for (const s of sides) {
      this.stem(
        [
          [x + s * r * 1.13, y - 0.1, z, t * 2.04],
          [x + s * r, y + h * 0.3, z, t * 1.12],
          [x + s * r * 0.9, y + h * 0.66, z, t * 0.78],
          [x + s * r * 0.62, y + h * 0.9, z, t * 0.96],
          [x, y + h, z, t * 1.15],
        ],
        [C.horn, C.bone, C.bone, C.ivory],
        5
      );
      this.thorn(x + s * r * 1.04, y + h * 0.28, z, t * 0.83, s * r * 0.21, -h * 0.27, t * 1.44, C.bone);
    }
    if (vertebra) {
      this.sac(x, y + h, z, t * 2.05, t * 1.54, t * 1.73, C.bone, C.ivory, 5);
      this.thorn(x, y + h + t * 0.95, z, t * 0.95, 0, t * 2.5, -t * 1.19);
    }
  }

  // Corrugated vault made of individual swept shingles. The opening below
  // is real so emerging units and moving arms stay visible.
  vault(z: number, r: number, y: number, h: number, depth: number, bone = false) {
    const p = (i: number, f: number, q: number): V => {
      const a = (i * Math.PI) / 8;
      const taper = 0.88 + f * 0.17;
      return [
        Math.cos(a) * r * taper * q,
        y + Math.sin(a) * h * taper * q,
        z + depth * (f - 0.45 + 0.15 * Math.cos(4 * a)),
      ];
    };
    for (let i = 0; i < 8; i++) {
      const a = p(i, 0, 1),
        b = p(i + 1, 0, 1),
        c = p(i + 1, 1, 1),
        d = p(i, 1, 1);
      this.addQuad(a, b, c, d, bone ? C.bone : i === 3 || i === 4 ? C.ridge : C.plate);
      this.addQuad(d, c, p(i + 1, 1, 0.88), p(i, 1, 0.88), bone ? C.horn : C.seam, [0, 0, 1]);
      this.addQuad(p(i, 1, 0.88), p(i + 1, 1, 0.88), p(i + 1, 0, 0.88), p(i, 0, 0.88), C.shell);
      this.addQuad(p(i, 0, 0.88), p(i + 1, 0, 0.88), b, a, C.shell, [0, 0, -1]);
    }
    this.thorn(0, y + h * 0.92, z, depth * 0.25, 0, h * 0.43, -depth * 0.53, bone ? C.ivory : C.plate);
  }
}

// Each static layer is one mesh. Separate only pieces with their own
// kinematics or visibility gate. All coordinates and pivots are model-local.
export function colony(ctx: BuildingBuilderContext, id: string, w: number, h: number) {
  const pieces: {
    name: string;
    mesh: Growth;
    pivot: V;
    parent: string | null;
    tiers?: { minTier?: number; maxTier?: number };
  }[] = [];
  function part(
    name: string,
    pivot: V = [0, 0, 0],
    parent: string | null = null,
    tiers?: { minTier?: number; maxTier?: number }
  ) {
    const mesh = new Growth();
    pieces.push({ name, mesh, pivot, parent, tiers });
    return mesh;
  }
  function finish(extra: NativeModelExtra = {}) {
    const parts: Record<string, ModelPart<CpuMesh>> = {};
    for (const { name, mesh, pivot, parent, tiers } of pieces)
      parts[name] = { ...ctx.makePart(mesh, pivot, parent), ...tiers };
    return ctx.makeNativeModel(id, parts, { w, h, faction: 'chitin', ...extra });
  }
  const body = part('body');

  // A scalloped apron, broken by forking exposed roots. Keep the highest
  // ground under the center, so the outer tendrils can pierce the soil.
  const small = w === 1;
  const n = small ? 10 : 30;
  const phase = id.length * 0.82 + id.charCodeAt(0) * 0.41;
  const rim = (i: number, r: number, y: number): V => {
    const a = (i * turn) / n,
      k = (small ? 1 : 0.918 + 0.071 * Math.cos((i * turn) / 3 + phase) + 0.011 * Math.sin(4 * a)) * r;
    return [Math.sin(a) * (w - 0.1) * k, y, Math.cos(a) * (h - 0.1) * k];
  };
  for (let i = 0; i < n; i++) {
    const p = rim(i, 1, 0.085),
      q = rim(i + 1, 1, 0.085);
    body.addTriangle([0, up, 0], p, q, null, null, null, i % 3 ? C.earth : C.loam);
    body.addQuad(rim(i, 1, -0.04), rim(i + 1, 1, -0.04), q, p, C.shell);
    if (small || i % 3) continue;
    const a = rim(i, 0.54, 0.43),
      knee = rim(i + 0.29, 0.72, 0.26);
    const fork = rim(i - 0.09, 0.87, 0.195),
      toe = rim(i + 0.23, 0.98, 0.075);
    const size = 0.16 + 0.03 * Math.sin(i + phase);
    body.stem(
      [
        [...a, size],
        [...knee, size * 0.74],
        [...fork, size * 0.51],
        [...toe, 0],
      ],
      [i % 2 ? C.root : C.horn, C.flesh, C.root],
      5
    );
    body.stem(
      [
        [...knee, size * 0.59],
        [...rim(i + 0.64, 0.86, 0.17), size * 0.32],
        [...rim(i + 1.12, 0.97, 0.075), 0],
      ],
      C.gum,
      4
    );
    body.stem(
      [
        [...fork, size * 0.39],
        [...rim(i - 0.77, 0.95, 0.129), 0],
      ],
      C.horn,
      4
    );
    if (i % 2) {
      const bud = rim(i + 1.13, 0.76, 0.125);
      body.thorn(...bud, 0.083, 0.04, 0.195, 0.07, C.lime);
      body.thorn(...bud, 0.071, -0.123, 0.125, -0.02, C.acid);
    }
  }

  // Growing rib buds take the place of metal upgrade scaffolding.
  function upgrade(height: number) {
    const cage = part('upgradeRig');
    for (let i = 0; i < 8; i++) {
      const a = ((i + 0.5) * turn) / 8,
        s = Math.sin(a),
        c = Math.cos(a);
      const x = s * (w - 0.28),
        z = c * (h - 0.28);
      cage.stem(
        [
          [x, 0.12, z, 0.18],
          [x * 0.99, height * 0.44, z * 0.99, 0.13],
          [x * 0.82, height * 0.81, z * 0.82, 0.09],
          [x * 0.42, height, z * 0.42, 0],
        ],
        [C.root, C.bone, C.nerve]
      );
      cage.thorn(x * 0.85, height * 0.74, z * 0.85, 0.11, s * 0.13, 0.34, c * 0.13, C.lime);
    }
  }
  return { body, part, finish, upgrade };
}

/** Lower and upper fangs follow different arcs, leaving a deep open throat.
 * Floor and teeth can ride apart from the roof on an articulated jaw. */
export function jaws(m: Growth, x: number, y: number, z: number, r: number, h: number, upper: boolean, lower: boolean) {
  for (const side of sides) {
    if ((side === 1 && !upper) || (side === -1 && !lower)) continue;
    const path: Section[] = [];
    for (let i = 0; i <= 10; i++) {
      const a = (i * Math.PI) / 10;
      const sin = Math.sin(a),
        cos = Math.cos(a);
      const px = x + cos * r,
        py = y + side * sin * h,
        pz = z + sin * r * (side === 1 ? 0.12 : 0.44);
      path.push([px, py, pz, r * 0.135]);
      if (i > 0 && i < 10) {
        const size = i % 2 === 1 ? 1 : 0.81;
        m.thorn(
          px,
          py,
          pz + 0.065,
          r * 0.133 * size,
          -cos * r * 0.166,
          -side * h * (0.25 + 0.31 * sin) * size,
          r * 0.074,
          C.fang
        );
      }
    }
    m.stem(path, C.gum, 5);
    // The outer lip curves away from the inward-facing row of teeth.
    m.stem(
      path.map(([px, py, pz, t]) => [x + (px - x) * 1.11, y + (py - y) * 1.14, pz - 0.087, t * 0.76]),
      side === 1 ? C.root : C.horn,
      5
    );
  }
}

export function ramp(
  m: Growth,
  x: number,
  z: number,
  yaw: number,
  len: number,
  w: number,
  height: number,
  liquid = false
) {
  const floor = new Growth();
  const pitch = Math.atan2(height, len);
  const span = Math.hypot(height, len);
  floor.addBox(0, height * 0.5 + 0.12, len * 0.5, w, 0.13, span, { ...(liquid ? C.acid : C.horn), rot: [pitch, 0, 0] });
  for (let i = 0; i < 5; i++) {
    const t = (i + 0.5) / 5;
    if (liquid && i % 2 === 0) continue;
    floor.addBox(0, height * (1 - t) + 0.22, len * t, w * 0.78, 0.08, len * 0.15, {
      ...(liquid ? C.glint : C.bone),
      rot: [pitch, 0, 0],
    });
  }
  for (const s of sides)
    floor.stem(
      [
        [s * w * 0.5, 0.22 + height, 0, 0.17],
        [s * w * 0.56, 0.29 + 0.4 * height, len * 0.71, 0.11],
        [s * w * 0.68, 0.08, len, 0.045],
      ],
      C.bone
    );
  m.merge(floor, x, 0, z, 0, yaw);
}

/** Buttressed central growth with exposed vesicles between plates. */
export function spire(m: Growth, y: number, r: number, h: number, n = 6, green = false) {
  m.addPrism(0, y + h * 0.5, 0, n, r * 0.52, r, h, { ...C.flesh, capBottom: false });
  for (let i = 0; i < n; i++) {
    const a = (i * turn) / n,
      b = a + Math.PI / n,
      s = Math.sin(a),
      c = Math.cos(a);
    m.sac(
      s * r * 0.71,
      y + h * 0.43,
      c * r * 0.71,
      r * 0.275,
      h * 0.32,
      r * 0.275,
      green ? C.acid : C.iris,
      green ? C.lime : C.orchid,
      6
    );
    m.scale(Math.sin(b) * 0.59 * r, y, Math.cos(b) * 0.59 * r, b, r * 0.39, h * 0.83, r * 0.54);
    m.hook(Math.sin(b) * r * 0.77, y + h * 0.49, Math.cos(b) * r * 0.77, b, r * 0.155, h * 0.64, r * 0.23);
    m.scale(s * 0.4 * r, y + h * 0.68, c * 0.4 * r, a, r * 0.34, h * 0.39, r * 0.48);
  }
}
