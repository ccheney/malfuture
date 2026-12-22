/** Sculpted forms shared by Glassbone machines and buildings: bevelled plates cut from an
 * outline, swept bone blades and faceted crystals. Every piece keeps its broad faces flat and
 * ends in a real corner, which the paint shader picks out as a bright edge. */
import type { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef as Paint, Vec3Tuple as Point } from '../../models.js';

/** One corner of a plate, as [x, z] seen from above. */
export type Corner = readonly [number, number];

/** Complete a symmetrical outline from its right half, listed from nose to tail. */
export function symmetric(half: readonly Corner[]): Corner[] {
  const left = half.filter(([x]) => x > 1e-6).map(([x, z]): Corner => [-x, z]);
  return [...half, ...left.reverse()];
}

const cross2 = (a: Corner, b: Corner, c: Corner) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);

function turning(outline: readonly Corner[]): number {
  let area = 0;
  outline.forEach((a, i) => {
    const b = outline[(i + 1) % outline.length];
    area += a[0] * b[1] - b[0] * a[1];
  });
  return Math.sign(area) || 1;
}

/** Move every edge inwards by the same distance. Sharp tips are limited, not inverted. */
export function inset(outline: readonly Corner[], distance: number): Corner[] {
  const n = outline.length,
    turn = turning(outline);
  const inward = (a: Corner, b: Corner): Corner => {
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      l = Math.hypot(dx, dz) || 1;
    return [(-dz / l) * turn, (dx / l) * turn];
  };
  return outline.map((c, i) => {
    const u = inward(outline[(i + n - 1) % n], c),
      v = inward(c, outline[(i + 1) % n]);
    const k = distance / Math.max(0.3, 1 + u[0] * v[0] + u[1] * v[1]);
    return [c[0] + (u[0] + v[0]) * k, c[1] + (u[1] + v[1]) * k];
  });
}

function triangulate(outline: readonly Corner[]): Array<[number, number, number]> {
  const turn = turning(outline);
  const left = outline.map((_, i) => i);
  const out: Array<[number, number, number]> = [];
  for (let guard = 0; left.length > 3 && guard < 200; guard++) {
    const i = left.findIndex((b, k) => {
      const a = left[(k + left.length - 1) % left.length],
        c = left[(k + 1) % left.length];
      const [pa, pb, pc] = [outline[a], outline[b], outline[c]];
      if (cross2(pa, pb, pc) * turn <= 1e-9) return false;
      return !left.some((q) => {
        if (q === a || q === b || q === c) return false;
        const p = outline[q];
        return cross2(pa, pb, p) * turn >= 0 && cross2(pb, pc, p) * turn >= 0 && cross2(pc, pa, p) * turn >= 0;
      });
    });
    const k = i < 0 ? 0 : i;
    out.push([left[(k + left.length - 1) % left.length], left[k], left[(k + 1) % left.length]]);
    left.splice(k, 1);
  }
  if (left.length === 3) out.push([left[0], left[1], left[2]]);
  return out;
}

export interface PlateFinish {
  top: Paint;
  /** The bevel round the top. It defaults to the top paint. */
  rim?: Paint;
  side: Paint;
  /** Leave it out when nothing can see below the plate. */
  under?: Paint;
}

/** A thick plate cut from an outline. The bevel slopes in at the top, and the flanks draw in
 * towards the bottom by `undercut` so that the plate appears to float over what is below it. */
export function plate(
  m: MeshBuilder,
  outline: readonly Corner[],
  base: number,
  height: number,
  { top, rim = top, side, under }: PlateFinish,
  bevel = 0.05,
  undercut = bevel,
  rise = Math.min(bevel * 0.8, height * 0.7)
) {
  const at = (c: Corner, y: number): Point => [c[0], y, c[1]];
  const foot = undercut ? inset(outline, undercut) : outline;
  const crown = inset(outline, bevel);
  const turn = turning(outline);
  const shoulder = base + height - rise;
  outline.forEach((a, i) => {
    const j = (i + 1) % outline.length,
      b = outline[j];
    const out: Point = [(b[1] - a[1]) * turn, 0, (a[0] - b[0]) * turn];
    m.addQuad(at(foot[i], base), at(foot[j], base), at(b, shoulder), at(a, shoulder), side, out);
    const slope: Point = [out[0], Math.hypot(out[0], out[2]), out[2]];
    m.addQuad(at(a, shoulder), at(b, shoulder), at(crown[j], base + height), at(crown[i], base + height), rim, slope);
  });
  for (const [a, b, c] of triangulate(crown)) {
    const y = base + height;
    m.addTriangle(at(crown[a], y), at(crown[b], y), at(crown[c], y), null, null, null, top, [0, 1, 0]);
  }
  if (!under) return;
  for (const [a, b, c] of triangulate(foot))
    m.addTriangle(at(foot[a], base), at(foot[b], base), at(foot[c], base), null, null, null, under, [0, -1, 0]);
}

const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Point, b: Point): Point => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (a: Point): Point => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** A blade knot: position, width and thickness. A knot with no width closes to a point. */
export type Knot = readonly [number, number, number, number, number];

function smooth(knots: readonly Knot[], steps: number): Knot[] {
  if (steps < 2) return [...knots];
  const out: Knot[] = [];
  for (let i = 1; i < knots.length; i++) {
    const a = knots[Math.max(0, i - 2)],
      b = knots[i - 1],
      c = knots[i],
      d = knots[Math.min(knots.length - 1, i + 1)];
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const mix = (k: number) => {
        const v =
          0.5 *
          (2 * b[k] +
            (c[k] - a[k]) * t +
            (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t +
            (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t);
        return k > 2 ? Math.max(0, v) : v;
      };
      out.push([mix(0), mix(1), mix(2), mix(3), mix(4)]);
    }
  }
  out.push(knots[knots.length - 1]);
  return out;
}

export interface BladeOptions {
  /** The outer face points this way, for a blade that lies flat. */
  face?: Point;
  /** The width runs this way, for a rib that bends in one plane. */
  across?: Point;
  /** Flat part of the outer face, from 0 (a ridge) to 1 (a slab). */
  flat?: number;
  /** Curve steps between two knots. */
  steps?: number;
  back?: Paint;
  /** A strip of light or team colour along the middle of the outer face. */
  inlay?: Paint;
}

/** A tapering blade of bone swept through knots: a flat or ridged outer face, two chamfers
 * and a darker inside. With `across`, the outer face is across x direction of travel. */
export function blade(m: MeshBuilder, knots: readonly Knot[], face: Paint, chamfer: Paint, options: BladeOptions = {}) {
  const { flat = 0.42, steps = 3, back = chamfer, inlay } = options;
  const path = smooth(knots, steps);
  const paints = [face, chamfer, back, back, back, chamfer];
  const rings = path.map((k, i) => {
    const p = path[Math.max(0, i - 1)],
      q = path[Math.min(path.length - 1, i + 1)];
    const along = unit([q[0] - p[0], q[1] - p[1], q[2] - p[2]]);
    let side: Point, out: Point;
    if (options.face) {
      side = unit(cross(along, options.face));
      out = cross(side, along);
    } else {
      const a = options.across ?? [1, 0, 0];
      const lean = dot(a, along);
      side = unit([a[0] - along[0] * lean, a[1] - along[1] * lean, a[2] - along[2] * lean]);
      out = cross(side, along);
    }
    const [x, y, z, w, t] = k;
    const at = (u: number, v: number): Point => [
      x + side[0] * w * u + out[0] * t * v,
      y + side[1] * w * u + out[1] * t * v,
      z + side[2] * w * u + out[2] * t * v,
    ];
    const f = flat * 0.5;
    return {
      out,
      side,
      points: [at(-f, 0.5), at(f, 0.5), at(0.5, 0.06), at(0.3, -0.5), at(-0.3, -0.5), at(-0.5, 0.06)],
      strip: [at(-f * 0.5, 0.5 + 0.016 / Math.max(t, 0.05)), at(f * 0.5, 0.5 + 0.016 / Math.max(t, 0.05))],
    };
  });
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1],
      b = rings[i];
    for (let j = 0; j < 6; j++) {
      const n = (j + 1) % 6;
      const lift = [1, 1, -1, -1, -1, 1][j],
        lean = [0, 1, 1, 0, -1, -1][j];
      const hint: Point = [
        a.out[0] * lift + a.side[0] * lean,
        a.out[1] * lift + a.side[1] * lean,
        a.out[2] * lift + a.side[2] * lean,
      ];
      m.addQuad(a.points[j], a.points[n], b.points[n], b.points[j], paints[j], hint);
    }
    if (inlay && i > 1 && i < rings.length - 1) m.addQuad(a.strip[0], a.strip[1], b.strip[1], b.strip[0], inlay, a.out);
  }
  for (const end of [0, 1]) {
    const { points, side, out } = rings[end ? rings.length - 1 : 0];
    const normal = cross(out, side).map((v) => (end ? v : -v)) as Point;
    for (let j = 1; j < 5; j++) m.addTriangle(points[0], points[j], points[j + 1], null, null, null, chamfer, normal);
  }
}

export interface Glass {
  light: Paint;
  mid: Paint;
  deep: Paint;
}

/** A pointed crystal from foot to tip. Each face takes one tone, so it reads as cut glass.
 * The foot is open. For a crystal that floats, use base 0, which closes it to a second point. */
export function gem(
  m: MeshBuilder,
  glass: Glass,
  foot: Point,
  tip: Point,
  radius: number,
  { sides = 6, base = 0.5, belly = 0.2, shoulder = 0.68, neck = 0.84, spin = 0, squash = 1 } = {}
) {
  const axis: Point = [tip[0] - foot[0], tip[1] - foot[1], tip[2] - foot[2]];
  const up = unit(axis);
  const u = unit(cross(Math.abs(up[1]) > 0.9 ? [0, 0, 1] : [0, 1, 0], up));
  const v = cross(up, u);
  const at = (i: number, t: number, r: number): Point => {
    const a = spin + (i * 2 * Math.PI) / sides;
    const c = Math.cos(a) * r * radius,
      s = Math.sin(a) * r * radius * squash;
    return [0, 1, 2].map((k) => foot[k] + axis[k] * t + u[k] * c + v[k] * s) as Point;
  };
  const tone = [glass.light, glass.mid, glass.deep];
  for (let i = 0; i < sides; i++) {
    const a = spin + ((i + 0.5) * 2 * Math.PI) / sides;
    const out = [0, 1, 2].map((k) => u[k] * Math.cos(a) + v[k] * Math.sin(a) * squash) as Point;
    if (base > 0)
      m.addQuad(at(i, 0, base), at(i + 1, 0, base), at(i + 1, belly, 1), at(i, belly, 1), tone[(i + 2) % 3], out);
    else m.addTriangle(foot, at(i + 1, belly, 1), at(i, belly, 1), null, null, null, tone[(i + 2) % 3], out);
    m.addQuad(at(i, belly, 1), at(i + 1, belly, 1), at(i + 1, shoulder, neck), at(i, shoulder, neck), tone[i % 3], out);
    m.addTriangle(at(i, shoulder, neck), at(i + 1, shoulder, neck), tip, null, null, null, tone[(i + 1) % 3], out);
  }
}
