/**
 * Ironbloom sheet 01. Heights on fabricated shells are measured from their
 * bottom face. Use single surfaces for painted marks, vents and lap seams.
 */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef, ModelPart, CpuMesh, Vec3Tuple, SmokeAnchorTuple } from '../../models.js';
import { addUpgradeScaffold, NATIVE_PAD_H, type BuildingBuilderContext } from '../primitives.js';
import type { IronbloomPalette } from './palette.js';

export const sides = [-1, 1];
export const TAU = Math.PI * 2;
const floor = NATIVE_PAD_H;
type Section = [height: number, radius: number, finish: MaterialDef];
export type Point = [number, number];
/** One finish for a whole edge band, or one for each edge of the outline in order. */
type Edging = MaterialDef | MaterialDef[];

// Move every corner of a counter-clockwise outline inwards by the same distance.
function inset(outline: Point[], d: number): Point[] {
  const n = outline.length;
  return outline.map((p, i) => {
    const a = outline[(i + n - 1) % n],
      b = outline[(i + 1) % n];
    const s = Math.hypot(p[0] - a[0], p[1] - a[1]),
      t = Math.hypot(b[0] - p[0], b[1] - p[1]);
    const u = [(a[1] - p[1]) / s, (p[0] - a[0]) / s],
      v = [(p[1] - b[1]) / t, (b[0] - p[0]) / t];
    const k = d / (1 + u[0] * v[0] + u[1] * v[1]);
    return [p[0] + (u[0] + v[0]) * k, p[1] + (u[1] + v[1]) * k];
  });
}

// Clip ears so notched outlines close without overlapping faces.
function triangulate(o: Point[]): [number, number, number][] {
  const turn = (a: number, b: number, c: number) =>
    (o[b][0] - o[a][0]) * (o[c][1] - o[a][1]) - (o[b][1] - o[a][1]) * (o[c][0] - o[a][0]);
  const left = o.map((_, i) => i),
    out: [number, number, number][] = [];
  while (left.length > 2) {
    const m = left.length;
    const at = left.findIndex((b, i) => {
      const a = left[(i + m - 1) % m],
        c = left[(i + 1) % m];
      return (
        turn(a, b, c) > 1e-9 &&
        !left.some(
          (q) => q !== a && q !== b && q !== c && turn(a, b, q) >= 0 && turn(b, c, q) >= 0 && turn(c, a, q) >= 0
        )
      );
    });
    const i = Math.max(0, at);
    out.push([left[(i + m - 1) % m], left[i], left[(i + 1) % m]]);
    left.splice(i, 1);
  }
  return out;
}

export class Foundry extends MeshBuilder {
  readonly p: IronbloomPalette;
  constructor(p: IronbloomPalette) {
    super();
    this.p = p;
  }

  // Rectangular sheet with sheared corners. Inset tapers all four walls.
  shell(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat: MaterialDef,
    cut = 0.12,
    inset = 0,
    roof = mat
  ) {
    const ring = (t: number): Vec3Tuple[] => {
      const a = w / 2 - inset * t,
        b = d / 2 - inset * t,
        c = Math.min(cut, a * 0.85, b * 0.85),
        v = y + t * h;
      return [
        [x + a, v, z - b + c],
        [x + a, v, z + b - c],
        [x + a - c, v, z + b],
        [x - a + c, v, z + b],
        [x - a, v, z + b - c],
        [x - a, v, z - b + c],
        [x - a + c, v, z - b],
        [x + a - c, v, z - b],
      ];
    };
    const base = ring(0),
      top = ring(1);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.addQuad(base[i], top[i], top[j], base[j], mat);
    }
    for (let i = 2; i < 8; i++) this.addTriangle(top[0], top[i], top[i - 1], null, null, null, roof);
  }

  // Extrude an outline from depth `lo` to `hi`. A cut chamfers that end. A null face stays open.
  protected slab(
    outline: Point[],
    [lo, hi]: Point,
    [cutLo, cutHi]: Point,
    at: (u: number, v: number, w: number) => Vec3Tuple,
    edge: Edging,
    back: MaterialDef | null,
    front: MaterialDef | null
  ) {
    const n = outline.length;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const a = outline[i],
        b = outline[(i + 1) % n];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const shape = area < 0 ? [...outline].reverse() : outline;
    const finish = (i: number) => (Array.isArray(edge) ? edge[area < 0 ? (2 * n - 2 - i) % n : i] : edge);
    const levels: [number, Point[]][] = [];
    if (cutLo) levels.push([lo, inset(shape, cutLo)]);
    levels.push([lo + cutLo, shape], [hi - cutHi, shape]);
    if (cutHi) levels.push([hi, inset(shape, cutHi)]);
    for (let k = 1; k < levels.length; k++) {
      const [w0, a] = levels[k - 1],
        [w1, b] = levels[k];
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.addQuad(
          at(...a[i], w0),
          at(...a[j], w0),
          at(...b[j], w1),
          at(...b[i], w1),
          finish(i),
          at(shape[j][1] - shape[i][1], shape[i][0] - shape[j][0], 0)
        );
      }
    }
    for (const [mat, [w, ring], side] of [
      [back, levels[0], -1],
      [front, levels[levels.length - 1], 1],
    ] as const) {
      if (!mat) continue;
      for (const [a, b, c] of triangulate(ring))
        this.addTriangle(
          at(...ring[a], w),
          at(...ring[b], w),
          at(...ring[c], w),
          null,
          null,
          null,
          mat,
          at(0, 0, side)
        );
    }
  }

  // Armour plate cut to a plan outline of [x, z] corners. The unseen underside stays open.
  plan(y: number, h: number, outline: Point[], edge: Edging, top: MaterialDef, cut = 0) {
    this.slab(outline, [y, y + h], [0, cut], (u, v, w) => [u, w, v], edge, null, top);
  }

  // Side silhouette of [z, y] corners carried across X.
  profile(x0: number, x1: number, outline: Point[], edge: Edging, face: MaterialDef, cut = 0) {
    this.slab(outline, [Math.min(x0, x1), Math.max(x0, x1)], [cut, cut], (u, v, w) => [w, v, u], edge, face, face);
  }

  // Front silhouette of [x, y] corners carried along Z.
  section(z0: number, z1: number, outline: Point[], edge: Edging, face: MaterialDef, cut = 0) {
    this.slab(outline, [z0, z1], [0, cut], (u, v, w) => [u, v, w], edge, face, face);
  }

  // Revolve a single connected profile, including overhangs and recessed
  // mouths. No hidden end caps between sections. Each material coats the
  // strip that ends at that section.
  turn(x: number, y: number, z: number, n: number, sections: Section[], phase = Math.PI / n) {
    const circle = (h: number, r: number): Vec3Tuple[] =>
      Array.from({ length: n }, (_, i) => {
        const a = (i * TAU) / n + phase;
        return [x + Math.cos(a) * r, y + h, z + Math.sin(a) * r];
      });
    let prev = circle(sections[0][0], sections[0][1]);
    for (let k = 1; k < sections.length; k++) {
      const [h, r, mat] = sections[k],
        next = circle(h, r);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        if (r === 0) this.addTriangle(prev[i], next[i], prev[j], null, null, null, mat);
        else if (sections[k - 1][1] === 0) this.addTriangle(prev[i], next[i], next[j], null, null, null, mat);
        else this.addQuad(prev[i], next[i], next[j], prev[j], mat);
      }
      prev = next;
    }
  }

  hoop(x: number, y: number, z: number, r: number, w: number, h: number, mat: MaterialDef, n = 12) {
    const a = r - w / 2,
      b = r + w / 2,
      v = h / 2;
    this.turn(x, y, z, n, [
      [-v, a, mat],
      [-v, b, mat],
      [v, b, mat],
      [v, a, mat],
      [-v, a, mat],
    ]);
  }

  paint(x: number, y: number, z: number, w: number, d: number, m: MaterialDef, skew = 0) {
    this.addQuad(
      [x - w / 2, y, z + d / 2],
      [x + w / 2, y, z + d / 2],
      [x + w / 2 + skew, y, z - d / 2],
      [x - w / 2 + skew, y, z - d / 2],
      m
    );
  }
  panel(x: number, y: number, z: number, w: number, h: number, m: MaterialDef, skew = 0) {
    this.addQuad(
      [x - w / 2, y - h / 2, z],
      [x + w / 2, y - h / 2, z],
      [x + w / 2 + skew, y + h / 2, z],
      [x - w / 2 + skew, y + h / 2, z],
      m
    );
  }
  grille(x: number, y: number, z: number, w: number, d: number) {
    this.paint(x, y + 0.01, z, w + 0.08, d + 0.08, this.p.rim);
    this.paint(x, y + 0.02, z, w, d, this.p.black);
    for (let i = -2; i <= 2; i++) this.paint(x, y + 0.03, z + d * 0.17 * i, w * 0.94, d * 0.067, this.p.iron);
  }
  caution(x: number, y: number, z: number, w: number, d: number, n = 8) {
    this.paint(x, y + 0.01, z, w, d, this.p.seam);
    for (let i = 0; i < n; i++)
      this.paint(x + w * ((i + 0.3) / n - 0.5), y + 0.02, z, (w * 0.5) / n, d, this.p.gold, (w * 0.38) / n);
  }

  // Alternate orientation of the plate so diagonal tread markings read
  // perpendicular to travel on long loading lanes.
  lane(x: number, y: number, z: number, w: number, d: number) {
    const p = this.p;
    this.paint(x, y + 0.01, z, w, d, p.seam);
    const n = Math.ceil(d / 0.34);
    for (let i = 0; i < n; i++) {
      const a = z + d * ((i + 0.5) / n - 0.5);
      this.addQuad(
        [x - w * 0.5, y + 0.02, a - (d * 0.19) / n],
        [x - w * 0.5, y + 0.02, a + (d * 0.24) / n],
        [x + w * 0.5, y + 0.02, a + (d * 0.53) / n],
        [x + w * 0.5, y + 0.02, a + (d * 0.1) / n],
        p.gold
      );
    }
  }
  ladder(x: number, y: number, z: number, h: number) {
    for (const s of sides) {
      const u = x + 0.18 * s;
      this.pipe(
        [
          [u, y, z],
          [u, y + h + 0.14, z],
          [u, y + h + 0.24, z - 0.15],
          [u, y + h + 0.2, z - 0.34],
          [u, y + h - 0.1, z - 0.42],
        ],
        0.036,
        this.p.brass
      );
    }
    const n = Math.ceil(h / 0.26);
    for (let i = 0; i < n; i++) this.addBox(x, y + ((i + 0.5) * h) / n, z, 0.34, 0.043, 0.048, this.p.rim);
  }
  // A small cross section is enough for braces and hydraulic lines.
  line(a: Vec3Tuple, b: Vec3Tuple, r: number, m: MaterialDef) {
    this.addPipe([a, b], r, 4, { ...m, cap: false });
  }
  pipe(points: Vec3Tuple[], r = 0.105, m = this.p.iron) {
    this.addPipe(points, r, 6, { ...m, cap: false });
  }
  feed(x: number, y: number, z: number, reach: number, mat = this.p.iron) {
    const p = this.p;
    this.pipe(
      [
        [x, floor, z],
        [x, y - 0.14, z],
        [x, y, z - 0.14],
        [x, y, z - reach],
      ],
      0.115,
      mat
    );
    this.addPrism(x, 0.27, z, 6, 0.145, 0.18, 0.14, p.steel);
  }
  // Bolted foot, tapered flue with one brass band, and a broad lacquered crown round a lit bore.
  chimney(x: number, y: number, z: number, r: number, h: number, lip = this.p.red) {
    const p = this.p,
      crown = h - Math.min(0.62, h * 0.27),
      band = 0.3 + (crown - 0.3) * 0.5;
    this.turn(x, y - 0.02, z, r > 0.36 ? 10 : 8, [
      [0, r * 1.4, p.steel],
      [0.16, r * 1.36, p.gold],
      [0.32, r, p.steel],
      [band, r * 0.88, p.plate],
      [band + 0.03, r, p.seam],
      [band + 0.15, r, p.brass],
      [band + 0.18, r * 0.86, p.seam],
      [crown, r * 0.78, p.plate],
      [crown + 0.07, r * 1.04, p.seam],
      [h - 0.1, r * 1.08, lip],
      [h + 0.02, r * 1.02, p.chalk],
      [h + 0.02, r * 0.76, p.chalk],
      [h - 0.14, r * 0.64, p.lava],
      [h - 0.14, 0, p.black],
    ]);
  }
  // Stacked courses of one shorn-cornered plan. Each finish coats the wall up to its height,
  // and `grow` pushes that course out past the nominal footprint.
  courses(
    x: number,
    y: number,
    z: number,
    w: number,
    d: number,
    cut: number,
    levels: [height: number, grow: number, finish: MaterialDef][],
    roof: MaterialDef
  ) {
    const ring = ([h, grow]: [number, number, MaterialDef]): Vec3Tuple[] => {
      const a = Math.max(0.02, w / 2 + grow),
        b = Math.max(0.02, d / 2 + grow),
        c = Math.min(cut, a * 0.85, b * 0.85);
      return [
        [x + a, y + h, z - b + c],
        [x + a, y + h, z + b - c],
        [x + a - c, y + h, z + b],
        [x - a + c, y + h, z + b],
        [x - a, y + h, z + b - c],
        [x - a, y + h, z - b + c],
        [x - a + c, y + h, z - b],
        [x + a - c, y + h, z - b],
      ];
    };
    let low = ring(levels[0]);
    for (const level of levels.slice(1)) {
      const next = ring(level);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        this.addQuad(low[i], next[i], next[j], low[j], level[2]);
      }
      low = next;
    }
    for (let i = 2; i < 8; i++) this.addTriangle(low[0], low[i], low[i - 1], null, null, null, roof);
  }
  // Union blast shelter: battered footing, steel wall, cream eave and a lacquered shoulder roof.
  hall(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    mat = this.p.iron,
    bevel = 0.32,
    roof = this.p.red
  ) {
    const p = this.p,
      eave = h - bevel;
    this.courses(
      x,
      y,
      z,
      w,
      d,
      0.15,
      [
        [0, 0.05, p.steel],
        [0.2, 0, p.steel],
        [eave - 0.12, 0, mat],
        [eave - 0.09, 0.055, p.steel],
        [eave, 0.055, p.chalk],
        [h, 0.055 - bevel, p.red],
      ],
      roof
    );
  }
  // North-light factory roof. Lacquered slopes climb to glazed risers on the +Z side, or -X when
  // turned. Those are the two sides the match camera sees.
  sawtooth(x: number, y: number, z: number, w: number, d: number, h: number, n: number, turned = false) {
    const p = this.p,
      m = new Foundry(p),
      step = d / n;
    const outline: Point[] = [],
      edge: MaterialDef[] = [];
    for (let i = 0; i < n; i++) {
      const lo = i * step - d / 2;
      outline.push([lo, 0], [lo + step * 0.8, h]);
      edge.push(p.red, p.lava);
    }
    outline.push([d / 2, 0]);
    edge.push(p.steel);
    m.profile(-w / 2, w / 2, outline, edge, p.chalk);
    for (let i = 0; i < n; i++) {
      const top = i * step - d / 2 + step * 0.8;
      m.addBox(0, h + 0.01, top - 0.02, w + 0.1, 0.09, 0.13, p.chalk);
      const bars = Math.max(2, Math.round(w / 0.55));
      for (let k = 1; k < bars; k++)
        m.addBox(w * (k / bars - 0.5), h * 0.5, top + step * 0.1 + 0.01, 0.05, h * 1.02, 0.05, {
          ...p.steel,
          rot: [-Math.atan2(step * 0.2, h), 0, 0],
        });
    }
    this.merge(m, x, y, z, 0, turned ? -Math.PI / 2 : 0);
  }
  // Barrel roof along X, or along Z when turned, clamped by cream hoops.
  vault(x: number, y: number, z: number, w: number, d: number, h: number, ribs: number, turned = false) {
    const p = this.p,
      m = new Foundry(p);
    const arch = (k: number): Point[] =>
      Array.from({ length: 11 }, (_, i) => {
        const a = (i * Math.PI) / 10;
        return [Math.cos(a) * (d / 2 + k), Math.sin(a) * (h + k)];
      });
    m.profile(-w / 2, w / 2, arch(0), p.red, p.steel);
    for (let i = 0; i < ribs; i++) {
      const at = (w - 0.16) * (ribs > 1 ? i / (ribs - 1) - 0.5 : 0);
      m.profile(at - 0.08, at + 0.08, arch(0.06), p.chalk, p.chalk);
    }
    this.merge(m, x, y, z, 0, turned ? Math.PI / 2 : 0);
  }
  // Toothed flywheel on the X axis. Spokes and counterweight make its rotation easy to read.
  flywheel(r: number, w: number, teeth = 12) {
    const p = this.p,
      m = new Foundry(p);
    m.turn(0, 0, 0, 14, [
      [-w / 2, r * 0.68, p.gold],
      [-w / 2, r * 0.9, p.gold],
      [w / 2, r * 0.9, p.red],
      [w / 2, r * 0.68, p.gold],
      [-w / 2, r * 0.68, p.steel],
    ]);
    for (let i = 0; i < teeth; i++) {
      const a = (i * TAU) / teeth;
      m.addBox(Math.sin(a) * r * 0.94, 0, Math.cos(a) * r * 0.94, r * 0.25, w * 0.72, r * 0.14, {
        ...p.steel,
        rot: [0, a, 0],
      });
    }
    for (let i = 0; i < 3; i++)
      m.addBox(0, 0, 0, r * 1.44, w * 0.42, r * 0.17, { ...p.rim, rot: [0, (i * Math.PI) / 3, 0] });
    m.addPrism(0, 0, 0, 8, r * 0.2, r * 0.25, w * 1.35, p.red);
    m.addBox(0, 0, r * 0.52, r * 0.5, w * 0.8, r * 0.3, p.chalk);
    this.merge(m, 0, 0, 0, 0, 0, -Math.PI / 2);
  }
  // Cog of the Union, painted flat on roofs and decks.
  cog(x: number, y: number, z: number, r: number, mat = this.p.chalk) {
    const at = (a: number, k: number): Vec3Tuple => [x + Math.sin(a) * r * k, y + 0.012, z + Math.cos(a) * r * k];
    for (let i = 0; i < 8; i++) {
      const a = (i * TAU) / 8,
        half = TAU / 32;
      this.addQuad(
        at(a - half * 2, 0.5),
        at(a + half * 2, 0.5),
        at(a + half * 2, 0.8),
        at(a - half * 2, 0.8),
        mat,
        [0, 1, 0]
      );
      this.addQuad(at(a - half, 0.8), at(a + half, 0.8), at(a + half * 0.8, 1), at(a - half * 0.8, 1), mat, [0, 1, 0]);
    }
  }
  // Split steel leaves with diagonal pressed webs.
  door(x: number, y: number, z: number, w: number, h: number) {
    const p = this.p;
    this.addBox(x, y + h * 0.5, z, w + 0.18, h, 0.16, p.seam);
    for (const s of sides) this.leaf(x + s * w * 0.25, y, z + 0.09, w * 0.47, h * 0.88, s);
    this.panel(x, y + h * 0.945, z + 0.1, w * 0.48, h * 0.065, p.hot);
  }
  leaf(x: number, y: number, z: number, w: number, h: number, s: number) {
    const p = this.p;
    this.addBox(x, y + h * 0.5, z, w, h, 0.12, p.iron);
    for (const k of sides)
      this.panel(
        x + k * s * w * 0.36,
        y + h * (0.5 + k * 0.23),
        z + 0.066,
        w * 0.1,
        h * 0.37,
        p.steel,
        -k * s * w * 0.72
      );
    for (const a of sides)
      for (const k of sides) this.panel(x + a * w * 0.41, y + h * (0.5 + k * 0.415), z + 0.071, 0.054, 0.057, p.rim);
    this.panel(x - s * w * 0.33, y + h * 0.5, z + 0.07, w * 0.17, h * 0.18, p.rim);
  }
  window(x: number, y: number, z: number, w: number, h: number, n: number, glow = this.p.lava) {
    this.addBox(x, y, z, w + 0.14, h + 0.14, 0.09, this.p.seam);
    for (let i = 0; i < n; i++) this.panel(x + w * ((i + 0.5) / n - 0.5), y, z + 0.052, (w / n) * 0.84, h, glow);
  }
  rail(x: number, y: number, z: number, w: number, alongZ = false) {
    const p = this.p;
    const n = Math.ceil(w / 1.15);
    for (let i = 0; i <= n; i++) {
      const a = w * (i / n - 0.5);
      this.addBox(x + (alongZ ? 0 : a), y + 0.14, z + (alongZ ? a : 0), 0.044, 0.3, 0.044, p.steel);
    }
    this.addBox(x, y + 0.3, z, alongZ ? 0.052 : w + 0.04, 0.052, alongZ ? w + 0.04 : 0.052, p.brass);
    this.addBox(x, y + 0.15, z, alongZ ? 0.035 : w, 0.034, alongZ ? w : 0.035, p.bronze);
  }
  tower(x: number, y: number, z: number, w: number, h: number, n: number, mat = this.p.brass) {
    const a = w * 0.5,
      dh = h / n,
      r = Math.min(w * 0.15, 0.095);
    for (const u of sides) {
      for (const v of sides) this.addBox(x + u * a, y + h * 0.5, z + v * a, r * 1.4, h, r * 1.4, mat);
      for (let i = 0; i < n; i++) {
        const l = y + i * dh,
          k = l + dh,
          d = i % 2 === 0 ? a : -a;
        this.line([x - d, l, z + u * a], [x + d, k, z + u * a], r * 0.75, mat);
        this.line([x + u * a, l, z + d], [x + u * a, k, z - d], r * 0.75, mat);
      }
    }
    for (let i = 0; i <= n; i += 2) this.addBox(x, y + i * dh, z, w + r * 2, 0.065, w + r * 2, this.p.steel);
  }
  girder(x: number, y: number, z: number, w: number, alongZ = false) {
    const p = this.p;
    this.addBox(x, y, z, alongZ ? 0.13 : w, 0.32, alongZ ? w : 0.13, p.bronze);
    for (const s of sides)
      this.addBox(x, y + s * 0.16, z, alongZ ? 0.29 : w + 0.08, 0.065, alongZ ? w + 0.08 : 0.29, p.gold);
    const n = Math.ceil(w / 1.25);
    for (let i = 0; i <= n; i++) {
      const t = (w - 0.1) * (i / n - 0.5);
      this.addBox(
        x + (alongZ ? 0 : t),
        y,
        z + (alongZ ? t : 0),
        alongZ ? 0.24 : 0.06,
        0.29,
        alongZ ? 0.06 : 0.24,
        p.brass
      );
    }
  }
  hoist(x: number, y: number, z: number, drop: number) {
    const p = this.p;
    for (const s of sides) {
      this.addBox(x + s * 0.28, y, z, 0.16, 0.18, 1.12, p.steel);
      this.line([x + s * 0.11, y, z], [x, y - drop, z], 0.027, p.black);
    }
    this.addPrism(x, y, z, 8, 0.18, 0.18, 0.51, { ...p.iron, axis: 'x' });
    this.addPrism(x, y - drop, z, 6, 0.16, 0.16, 0.14, { ...p.gold, axis: 'z' });
    this.pipe(
      [
        [x, y - drop, z],
        [x, y - drop - 0.26, z],
        [x + 0.105, y - drop - 0.28, z],
        [x + 0.14, y - drop - 0.16, z],
      ],
      0.038,
      p.steel
    );
  }
  // Open lattice jib with back weight, tie cable and suspended hook. +X reach.
  jib(x: number, y: number, z: number, span: number, drop: number) {
    const p = this.p,
      k = 0.55 + span * 0.2;
    this.addBeveledBox(x, y, z, 0.5 * k, 0.46 * k, 0.56 * k, 0.07 * k, p.red);
    this.addBeveledBox(x - span * 0.28, y - 0.04, z, 0.42 * k, 0.5 * k, 0.6 * k, 0.07 * k, p.steel);
    for (const s of sides) this.addBox(x + span * 0.35, y + s * 0.15 * k, z, span * 1.3, 0.09 * k, 0.28 * k, p.gold);
    const n = Math.ceil(span / 0.42);
    for (let i = 0; i < n; i++) {
      const dh = (i % 2 === 0 ? 0.13 : -0.13) * k;
      this.line([x + (span * i) / n, y + dh, z], [x + (span * (i + 1)) / n, y - dh, z], 0.06 * k, p.brass);
    }
    this.line([x, y, z], [x, y + 0.62 * k, z], 0.09 * k, p.gold);
    this.line([x, y + 0.62 * k, z], [x + span * 0.9, y + 0.13, z], 0.03, p.steel);
    this.line([x, y + 0.62 * k, z], [x - span * 0.28, y + 0.1, z], 0.03, p.steel);
    this.addBox(x + span, y, z, 0.1 * k, 0.44 * k, 0.34 * k, p.chalk);
    this.line([x + span * 0.88, y - 0.12, z], [x + span * 0.88, y - drop, z], 0.03, p.seam);
    this.addPrism(x + span * 0.88, y - drop, z, 6, 0.15 * k, 0.15 * k, 0.16 * k, { ...p.red, axis: 'z' });
    this.addBox(x + span * 0.88, y - drop - 0.17 * k, z, 0.09 * k, 0.17 * k, 0.09 * k, p.steel);
  }
}

// Keep static detailing in the owning tier mesh. Only pivoted subassemblies
// and visibility groups become independent render parts.
export function site(ctx: BuildingBuilderContext, p: IronbloomPalette, id: string, w: number, h: number, steps = true) {
  const parts: Record<string, ModelPart<CpuMesh>> = {};
  const meshes: {
    name: string;
    mesh: Foundry;
    pivot: Vec3Tuple;
    parent: string | null;
    minTier?: number;
    maxTier?: number;
  }[] = [];
  function part(
    name: string,
    pivot: Vec3Tuple = [0, 0, 0],
    parent: string | null = null,
    minTier?: number,
    maxTier?: number
  ) {
    const mesh = new Foundry(p);
    meshes.push({ name, mesh, pivot, parent, minTier, maxTier });
    return mesh;
  }
  const body = part('body');
  const a = w - (steps ? 0.31 : 0.085),
    b = h - (steps ? 0.31 : 0.085);
  body.shell(0, 0, 0, a * 2, floor, b * 2, p.iron, Math.min(a, b) * 0.26, 0.045, p.pad);
  if (steps) {
    for (const side of [false, true]) {
      const len = Math.min(1.85, (side ? b : a) * 1.04);
      const stairs = new Foundry(p);
      for (let i = 0; i < 3; i++) stairs.addBox(0, 0.03 + i * 0.052, 0.164 - i * 0.092, len, 0.065, 0.104, p.plate);
      for (const s of sides)
        stairs.addBox(s * len * 0.51, 0.105, 0.059, 0.085, 0.11, 0.35, { ...p.rim, rot: [0.54, 0, 0] });
      body.merge(stairs, side ? -a : 0, 0, side ? 0 : b, 0, side ? -Math.PI / 2 : 0);
    }
    for (const s of sides) {
      body.grille(s * (a - 0.43), floor, -s * b * 0.55, 0.33, 0.44);
      body.paint(0, floor + 0.006, s * (b - 0.17), a * 1.42, 0.024, p.iron);
      body.paint(s * (a - 0.17), floor + 0.006, 0, 0.024, b * 1.42, p.iron);
      for (const v of sides) {
        body.paint(s * (a - 0.47), floor + 0.009, v * (b - 0.47), 0.065, 0.065, p.steel);
        body.paint(s * (a - 0.59), floor + 0.009, v * (b - 0.47), 0.065, 0.065, p.steel);
      }
    }
  }
  function finish(smokeAnchors?: SmokeAnchorTuple[], rigHeight?: number) {
    if (rigHeight)
      addUpgradeScaffold(part('upgradeRig'), w - 0.04, h - 0.04, floor, rigHeight, p.gold, p.hot, 'industrial');
    for (const { name, mesh, pivot, parent, minTier, maxTier } of meshes) {
      const built = ctx.makePart(mesh, pivot, parent);
      parts[name] = minTier || maxTier ? { ...built, minTier, maxTier } : built;
    }
    return ctx.makeNativeModel(id, parts, { w, h, faction: 'ironbloom', smokeAnchors });
  }
  return { part, body, finish };
}
