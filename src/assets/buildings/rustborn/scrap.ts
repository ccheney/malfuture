/** Welded steel, mended roofs and crane equipment shared by the Rustborn sheets. */
import { MeshBuilder, VERTEX_STRIDE, type MeshBuildOpts } from '../../../engine/meshBuilder.js';
import type { MaterialDef, ModelDef, ModelPart, SmokeAnchorTuple, Vec3Tuple } from '../../models.js';
import { addUpgradeScaffold, NATIVE_PAD_H, type BuildingBuilderContext } from '../primitives.js';
import { RUSTBORN_FACTION, type RustbornPalette } from './palette.js';

type V = Vec3Tuple;
type Mat = MaterialDef;
export const sides = [-1, 1] as const;
export const turn = Math.PI * 2;

/** The same paint without the tiled plating, seams and chips. Large tops and round skins read
 * better from the match camera when they stay calm. */
export const flat = (mat: Mat): Mat => ({ ...mat, specHatch: Math.min(mat.specHatch ?? 0, 0.1) });

/** Everything attached to a rigid part is batched into its single mesh. */
export class Scrap extends MeshBuilder {
  readonly P: RustbornPalette;
  constructor(palette: RustbornPalette) {
    super();
    this.P = palette;
  }

  /** Rolled steel shades as one curve instead of a fan of inked facets. */
  override addCylinder(
    cx: number,
    cy: number,
    cz: number,
    rTop: number,
    rBottom: number,
    height: number,
    segments = 12,
    opts: MeshBuildOpts = {}
  ): this {
    const first = this.vertexCount;
    super.addCylinder(cx, cy, cz, rTop, rBottom, height, segments, {
      ...opts,
      specHatch: Math.min(opts.specHatch ?? 0, 0.1),
    });
    if (segments < 7 || opts.rot || opts.topOffsetX || opts.topOffsetZ) return this;
    const verts = this._verts;
    const c = [cx, cy, cz];
    const k = { x: 0, y: 1, z: 2 }[opts.axis ?? 'y'];
    const [u, v] = [(k + 1) % 3, (k + 2) % 3];
    for (let i = first * VERTEX_STRIDE; i < verts.length; i += VERTEX_STRIDE) {
      const along = verts[i + 3 + k];
      const du = verts[i + u] - c[u],
        dv = verts[i + v] - c[v];
      const r = Math.hypot(du, dv);
      if (Math.abs(along) > 0.95 || r < 1e-4) continue;
      const out = Math.sqrt(1 - along * along) / r;
      verts[i + 3 + u] = du * out;
      verts[i + 3 + v] = dv * out;
    }
    return this;
  }

  /** A flat applique. Only exposed faces need triangles. */
  plate(x: number, y: number, z: number, w: number, d: number, mat: Mat) {
    const a = w / 2,
      b = d / 2;
    this.addQuad([x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], [x - a, y, z - b], flat(mat));
  }

  panel(x: number, y: number, z: number, w: number, h: number, mat: Mat) {
    const a = w / 2,
      b = h / 2;
    this.addQuad([x - a, y - b, z], [x + a, y - b, z], [x + a, y + b, z], [x - a, y + b, z], mat);
  }

  /** Powder-coated square tube. Thin cables use a triangle section. */
  rod(from: V, to: V, r = 0.04, mat: Mat = this.P.burntIron) {
    this.addPipe([from, to], r, r < 0.035 ? 3 : 4, { ...mat, cap: false });
  }

  /** Clipped octagonal block with optional sloping sides. Tall ones get a wide chamfer under the lid,
   * and their corner posts come from a different wreck. */
  hull(
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    cut: number,
    mat: Mat,
    inset = 0,
    lid: Mat = mat
  ) {
    const { P } = this;
    const ring = (a: number, b: number, level: number): V[] => [
      [x - a + cut, level, z + b],
      [x + a - cut, level, z + b],
      [x + a, level, z + b - cut],
      [x + a, level, z - b + cut],
      [x + a - cut, level, z - b],
      [x - a + cut, level, z - b],
      [x - a, level, z - b + cut],
      [x - a, level, z + b - cut],
    ];
    const lip = h > 0.42 ? Math.min(0.16, h * 0.2, Math.min(w, d) * 0.08) : 0;
    const rim = y + h - lip;
    const base = ring(w / 2, d / 2, y),
      brow = ring(w / 2 - inset * (1 - lip / h), d / 2 - inset * (1 - lip / h), rim),
      top = lip ? ring(w / 2 - inset - lip, d / 2 - inset - lip, y + h) : brow;
    const post = mat === P.rustPlate || mat === P.primer ? P.zinc : P.rustPlate;
    const cap = flat(lid);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.addQuad(base[i], base[j], brow[j], brow[i], i % 2 && h > 0.6 ? post : mat);
      if (lip) this.addQuad(brow[i], brow[j], top[j], top[i], cap);
      this.addTriangle([x, y + h, z], top[i], top[j], null, null, null, cap);
    }
  }

  /** Paint is diagonal on decking as well as on upright doors. */
  stripes(x: number, y: number, z: number, length: number, width: number, n: number, flat = false) {
    const { P } = this;
    if (flat) this.plate(x, y, z, length, width, P.sootIron);
    else this.panel(x, y, z, length, width, P.sootIron);
    const pitch = length / (n + 0.38);
    const point = (t: number, top: number): V => [
      x - length / 2 + (t + top * 0.38) * pitch,
      y + (flat ? 0.009 : width * (top - 0.5)),
      z + (flat ? width * (0.5 - top) : 0.009),
    ];
    for (let i = 0; i < n; i++) this.addQuad(point(i, 0), point(i + 0.52, 0), point(i + 0.52, 1), point(i, 1), P.ochre);
  }

  /** Oily yard floor inside a pale kerb, mended with a few big sheets instead of a tiled grid. */
  deck(w: number, d: number) {
    const { P } = this;
    const y = NATIVE_PAD_H;
    const cut = Math.min(0.56, w * 0.25, d * 0.25);
    const ring = (inset: number, level: number): V[] => {
      const a = w - 0.08 - inset,
        b = d - 0.08 - inset;
      return [
        [-a + cut, level, b],
        [a - cut, level, b],
        [a, level, b - cut],
        [a, level, -b + cut],
        [a - cut, level, -b],
        [-a + cut, level, -b],
        [-a, level, -b + cut],
        [-a, level, b - cut],
      ];
    };
    const [foot, rim, lip] = [ring(0, 0), ring(0.05, y - 0.02), ring(0.19, y)];
    const floor = flat(P.deckPlate);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.addQuad(foot[i], foot[j], rim[j], rim[i], i % 2 ? P.ochre : P.rustPlate);
      this.addQuad(rim[i], rim[j], lip[j], lip[i], flat(i % 2 ? P.ochre : P.zinc));
      this.addTriangle([0, y, 0], lip[i], lip[j], null, null, null, floor);
    }
    if (w * d < 3) return;
    // Mending sheets hug the kerb, where buildings leave the floor open.
    const paints = [P.corrugatedTin, P.primer, P.scrapIron];
    const [hx, hz] = [w - 0.36, d - 0.36];
    [
      [-0.52, 0.76, 0.6, 0.42],
      [0.7, 0.7, 0.42, 0.5],
      [-0.76, -0.3, 0.4, 0.62],
      [0.3, -0.76, 0.7, 0.4],
      [0.78, -0.12, 0.36, 0.44],
    ].forEach(([u, v, pw, pd], i) => {
      this.plate(hx * u, y + 0.006 + i * 0.001, hz * v, hx * pw, hz * pd, paints[i % 3]);
    });
  }

  grille(x: number, y: number, z: number, w: number, h: number, num: number, mat: Mat = this.P.corrugatedTin) {
    this.addBox(x, y, z, w, h, 0.08, this.P.sootIron);
    for (let i = 0; i < num; i++)
      this.panel(x + ((i + 0.5) / num - 0.5) * w * 0.92, y, z + 0.046, (w * 0.49) / num, h * 0.8, mat);
  }

  /** Curved sheet-steel exhaust with a black bore, seam and heat collar. */
  exhaust(x: number, y: number, z: number, height: number, r = 0.13) {
    const { P } = this;
    this.addCylinder(x, y + height * 0.36, z, r, r * 1.09, height * 0.72, 7, {
      ...P.zinc,
      capBottom: false,
      capTop: false,
    });
    this.addCylinder(x, y + 0.07, z, r * 1.46, r * 1.65, 0.14, 7, { ...P.scrapIron, capBottom: false });
    this.addCylinder(x, y + height * 0.78, z - r * 0.38, r, r, height * 0.2, 7, {
      ...P.corrugatedTin,
      topOffsetZ: -r * 0.76,
      capBottom: false,
      capTop: false,
    });
    this.addCylinder(x, y + height * 0.94, z - r * 0.76, r, r, height * 0.12, 7, { ...P.sootIron, capBottom: false });
  }

  /** A flared smokestack in fairground stripes, with a center vertex at the plume anchor. */
  stack(x: number, y: number, z: number, top: number, r: number, lit = false) {
    const { P } = this;
    const h = top - y;
    const at = (t: number) => r * (1.24 - 0.44 * t);
    const bands: [number, number, Mat][] = [
      [0, 0.44, P.rustPlate],
      [0.44, 0.6, P.chalkStencil],
      [0.6, 0.78, P.rustOrange],
      [0.78, 0.94, P.chalkStencil],
    ];
    const open = { capBottom: false, capTop: false };
    for (const [a, b, mat] of bands)
      this.addCylinder(x, y + ((a + b) / 2) * h, z, at(b), at(a), (b - a) * h, 10, { ...mat, ...open });
    for (const t of [0.03, 0.955]) {
      const a = at(t) * 1.16;
      this.addCylinder(x, y + t * h, z, a, a, Math.max(0.09, h * 0.075), 10, { ...P.zinc, capBottom: false });
    }
    this.addCylinder(x, top + 0.01, z, r * 0.76, r * 0.78, 0.026, 10, {
      ...(lit ? P.dieselEmber : P.sootIron),
      capBottom: false,
    });
  }

  /** Salvaged freight box with lock bars, roof folds, ribs, peeling paint and corner frame. */
  container(x: number, y: number, z: number, w: number, h: number, d: number, paint: Mat = this.P.rustPlate) {
    const { P } = this;
    this.addBox(x, y + h * 0.5, z, w, h, d, paint);
    this.addBox(x, y + h - 0.035, z, w + 0.055, 0.085, d + 0.055, P.zinc);
    this.plate(x, y + h + 0.015, z, w - 0.085, d - 0.085, paint);
    const long = w > d;
    const count = Math.max(3, Math.round(Math.max(w, d) / 0.42));
    for (let i = 0; i < count; i++) {
      const k = (i + 0.5) / count - 0.5;
      if (long) {
        this.plate(x + k * w, y + h + 0.025, z, 0.08, d * 0.88, P.primer);
        this.panel(x + k * w, y + h * 0.5, z + d * 0.5 + 0.01, 0.05, h * 0.88, P.burntIron);
      } else {
        this.plate(x, y + h + 0.025, z + k * d, w * 0.88, 0.08, P.primer);
        for (const a of sides)
          this.addQuad(
            [x + a * (w / 2 + 0.01), y + 0.03, z + k * d],
            [x + a * (w / 2 + 0.01), y + 0.03, z + k * d + 0.05],
            [x + a * (w / 2 + 0.01), y + h - 0.08, z + k * d + 0.05],
            [x + a * (w / 2 + 0.01), y + h - 0.08, z + k * d],
            P.burntIron,
            [a, 0, 0]
          );
      }
    }
    this.plate(x - w * 0.14, y + h + 0.034, z + d * 0.16, w * 0.42, d * 0.3, P.chalkStencil);
    for (const a of sides) {
      this.addBox(x + a * (w / 2 - 0.03), y + h / 2, z + d / 2, 0.065, h, 0.07, P.primer);
      this.addBox(x + a * 0.105, y + h * 0.48, z + d / 2 + 0.018, 0.05, h * 0.83, 0.06, P.zinc);
    }
    this.panel(x + w * 0.31, y + h * 0.56, z + d / 2 + 0.028, w * 0.16, h * 0.22, P.chalkStencil);
  }

  drum(x: number, y: number, z: number, r = 0.23, mat: Mat = this.P.rustPlate) {
    this.addCylinder(x, y + r * 1.45, z, r, r, r * 2.9, 8, { ...mat, capBottom: false });
    for (const t of [0.64, 2.27])
      this.addCylinder(x, y + r * t, z, 1.07 * r, 1.07 * r, r * 0.3, 8, {
        ...this.P.zinc,
        capBottom: false,
        capTop: false,
      });
    this.plate(x + r * 0.47, y + r * 2.9 + 0.008, z, 0.08, 0.08, this.P.sootIron);
  }

  crate(x: number, y: number, z: number, size = 0.52) {
    const { P } = this;
    this.addBox(x, y + size / 2, z, size, size, size, P.tarpCanvas);
    for (const a of sides) {
      this.plate(x + a * size * 0.35, y + size + 0.008, z, 0.055, size, P.burntIron);
      this.panel(x + a * size * 0.35, y + size / 2, z + size / 2 + 0.008, 0.055, size, P.burntIron);
    }
    this.rod([x - size * 0.32, y + 0.03, z + size / 2], [x + size * 0.32, y + size - 0.03, z + size / 2], 0.035);
  }

  /** Market awning: broad canvas stripes over a tubular frame, with a ragged scalloped edge. */
  tarp(x: number, y: number, z: number, w: number, h: number, d: number, paint: Mat = this.P.rustOrangeMatte) {
    const { P } = this;
    for (const a of sides) {
      const u = x + a * w * 0.46;
      this.rod([u, y, z + d * 0.46], [u, y + h, z + d * 0.46], 0.06, P.zinc);
      this.rod([u, y, z - d * 0.46], [u, y + h + 0.27, z - d * 0.46], 0.06, P.zinc);
    }
    const n = 5;
    const sag = (t: number) => y + h - 0.16 * Math.sin(Math.PI * t);
    for (let i = 0; i < n; i++) {
      const [x0, x1] = [x + w * (i / n - 0.5), x + w * ((i + 1) / n - 0.5)];
      const [y0, y1] = [sag(i / n), sag((i + 1) / n)];
      const cloth = flat(i % 2 ? P.chalkStencil : paint);
      const front = z + d / 2;
      this.addQuad([x0, y0, front], [x1, y1, front], [x1, y1 + 0.3, z - d / 2], [x0, y0 + 0.3, z - d / 2], cloth);
      this.addQuad([x0, y0, front], [x1, y1, front], [x1, y1 - 0.13, front], [x0, y0 - 0.13, front], cloth, [0, 0, 1]);
      this.addTriangle(
        [x0, y0 - 0.13, front],
        [x1, y1 - 0.13, front],
        [(x0 + x1) / 2, (y0 + y1) / 2 - 0.27, front],
        null,
        null,
        null,
        cloth,
        [0, 0, 1]
      );
    }
  }

  /** Repeats one fitting around an upright axis. The drawing faces +Z. */
  around(n: number, draw: (m: Scrap, i: number) => void, x = 0, y = 0, z = 0, start = 0) {
    for (let i = 0; i < n; i++) {
      const m = new Scrap(this.P);
      draw(m, i);
      this.merge(m, x, y, z, 0, start + (i * turn) / n);
    }
  }

  /** Sharpened girder standing on `y`, leaning out by `dx` and `dz` at its point. */
  spike(x: number, y: number, z: number, h: number, r: number, dx = 0, dz = 0, mat: Mat = this.P.chalkStencil) {
    this.addPrism(x, y + h / 2, z, 4, 0.02, r, h, {
      ...flat(mat),
      capBottom: false,
      capTop: false,
      topOffsetX: dx,
      topOffsetZ: dz,
    });
  }

  /** Four-sided big-top roof with striped panels and a deep valance. */
  tent(x: number, y: number, z: number, w: number, h: number, paint: Mat = this.P.rustOrangeMatte) {
    const { P } = this;
    this.around(
      4,
      (m) => {
        for (let i = 0; i < 3; i++) {
          const cloth = flat(i % 2 ? P.chalkStencil : paint);
          const [a, b] = [(i / 3 - 0.5) * w, ((i + 1) / 3 - 0.5) * w];
          m.addTriangle([a, 0, w / 2], [b, 0, w / 2], [0, h, 0], null, null, null, cloth);
          m.addQuad([a, -0.2, w / 2], [b, -0.2, w / 2], [b, 0, w / 2], [a, 0, w / 2], cloth);
        }
      },
      x,
      y,
      z
    );
  }

  /** Two-tone war banner on a leaning pole, painted on both faces. */
  flag(x: number, y: number, z: number, h: number, len: number, yaw = 0.8, paint: Mat = this.P.rustOrangeMatte) {
    const { P } = this;
    const m = new Scrap(P);
    m.rod([0, 0, 0], [0, h, 0], 0.045, P.zinc);
    const drop = Math.min(h * 0.6, len * 0.62);
    const at = (t: number, v: number): V => [t * len, h - 0.06 - v * drop - t * t * drop * 0.2, 0];
    for (const [a, b, mat] of [
      [0, 0.5, paint],
      [0.5, 1, P.chalkStencil],
    ] as [number, number, Mat][])
      for (const s of sides) {
        const cloth = flat(mat);
        m.addQuad(at(0, a), at(0.8, a), at(0.8, b), at(0, b), cloth, [0, 0, s]);
        m.addTriangle(at(0.8, a), at(1.06, a), at(0.8, b), null, null, null, cloth, [0, 0, s]);
      }
    this.merge(m, x, y, z, 0, yaw);
  }

  /** Curved girder in the plane facing +Z: points are [distance, height]. Segments alternate paint. */
  arch(points: readonly (readonly [number, number])[], w: number, t: number, paints: readonly Mat[]) {
    const lower = points.map(([z, y], i) => {
      const [a, b] = [points[Math.max(0, i - 1)], points[Math.min(points.length - 1, i + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [z + ((b[1] - a[1]) / l) * -t, y + ((b[0] - a[0]) / l) * t] as const;
    });
    for (let i = 0; i + 1 < points.length; i++) {
      const mat = paints[i % paints.length];
      const [a, b, c, d] = [points[i], points[i + 1], lower[i + 1], lower[i]];
      this.addQuad(
        [-w / 2, a[1], a[0]],
        [w / 2, a[1], a[0]],
        [w / 2, b[1], b[0]],
        [-w / 2, b[1], b[0]],
        flat(mat),
        [0, 1, 0.6]
      );
      for (const s of sides)
        this.addQuad(
          [(s * w) / 2, a[1], a[0]],
          [(s * w) / 2, b[1], b[0]],
          [(s * w) / 2, c[1], c[0]],
          [(s * w) / 2, d[1], d[0]],
          mat,
          [s, 0, 0]
        );
    }
  }

  /** Flat painted ring for landing marks and tank tops. */
  hoop(x: number, y: number, z: number, inner: number, outer: number, n: number, mat: Mat) {
    const at = (r: number, i: number): V => [x + r * Math.sin((turn * i) / n), y, z + r * Math.cos((turn * i) / n)];
    for (let i = 0; i < n; i++)
      this.addQuad(at(inner, i), at(outer, i), at(outer, i + 1), at(inner, i + 1), flat(mat), [0, 1, 0]);
  }

  /** Grinning war paint on a wall leaning back by `lean` per unit of height: two hot eyes and fangs. */
  grin(y: number, z: number, w: number, h: number, lean: number) {
    const { P } = this;
    const at = (x: number, v: number, off = 0.03): V => [x * w * 0.5, y + v * h, z - v * h * lean + off];
    this.addQuad(at(-1, 0), at(1, 0), at(1, 1), at(-1, 1), P.sootIron, [0, 0, 1]);
    for (const s of sides)
      this.addTriangle(
        at(s * 0.2, 0.52, 0.05),
        at(s * 0.86, 0.6, 0.05),
        at(s * 0.86, 0.94, 0.05),
        null,
        null,
        null,
        P.dieselEmber,
        [0, 0, 1]
      );
    for (let i = 0; i < 5; i++) {
      const x = (i - 2) * 0.38;
      this.addTriangle(
        at(x - 0.17, 0.42, 0.05),
        at(x + 0.17, 0.42, 0.05),
        at(x, 0.05, 0.05),
        null,
        null,
        null,
        P.chalkStencil,
        [0, 0, 1]
      );
    }
  }

  /** Lattice tower with flared feet, bold posts and one zigzag brace per face. */
  tower(
    x: number,
    y: number,
    z: number,
    base: number,
    top: number,
    h: number,
    n: number,
    post = 0.085,
    paint: Mat = this.P.rustPlate
  ) {
    const { P } = this;
    const corner = (k: number, i: number): V => {
      const w = (base + ((top - base) * i) / n) * 0.5;
      return [x + ((k + 1) % 4 < 2 ? 1 : -1) * w, y + (h * i) / n, z + (k % 4 < 2 ? 1 : -1) * w];
    };
    for (let k = 0; k < 4; k++) {
      this.rod(corner(k, 0), corner(k, n), post * 1.2, paint);
      for (let i = 0; i < n; i++) {
        const a = corner(k, i),
          b = corner(k + 1, i),
          c = corner(k + 1, i + 1),
          d = corner(k, i + 1);
        this.rod(d, c, post * 0.8, P.zinc);
        if ((i + k) % 2) this.rod(a, c, post * 0.66, P.ochre);
        else this.rod(b, d, post * 0.66, P.ochre);
      }
    }
  }

  rail(x: number, y: number, z: number, len: number, alongZ = false, h = 0.42) {
    const { P } = this;
    const posts = Math.ceil(len / 1.12);
    const at = (t: number, dy: number): V => [x + (alongZ ? 0 : len * t), y + dy, z + (alongZ ? len * t : 0)];
    for (let i = 0; i <= posts; i++) this.rod(at(i / posts - 0.5, 0), at(i / posts - 0.5, h), 0.035);
    for (const t of [0.46, 1]) this.rod(at(-0.5, h * t), at(0.5, h * t), 0.034, t === 1 ? P.zinc : P.scrapIron);
  }

  /** Stamped treads and twin stringers running downhill towards +Z. */
  stairs(x: number, y: number, z: number, w: number, h: number, d: number) {
    const steps = Math.ceil(h / 0.2);
    const { P } = this;
    this.addBox(x, y + h / 2, z, w, 0.11, Math.hypot(h, d), { ...P.scrapIron, rot: [Math.atan2(h, d), 0, 0] });
    for (let i = 0; i < steps; i++)
      this.plate(x, y + ((i + 0.5) * h) / steps + 0.08, z + d * (0.5 - (i + 0.5) / steps), w, d / steps, P.zinc);
    for (const a of sides) {
      const u = x + (a * w) / 2;
      for (const k of sides)
        this.rod([u, y + (k < 0 ? h : 0), z + (k * d) / 2], [u, y + 0.42 + (k < 0 ? h : 0), z + (k * d) / 2], 0.04);
      this.rod([u, y + h + 0.42, z - d / 2], [u, y + 0.42, z + d / 2], 0.04);
    }
  }

  /** Roof or floor mounted I-beam crane. The hook counterweights hang clear of the cab. */
  jib(x: number, y: number, z: number, dx: number, dz: number, h: number, load = false) {
    const { P } = this;
    this.addCylinder(x, y + 0.15, z, 0.35, 0.43, 0.3, 8, { ...P.rustOrange, capBottom: false });
    this.addCylinder(x, y + 0.45, z, 0.24, 0.24, 0.47, 8, { ...P.scrapIron, axis: 'x' });
    const boom = (t: number, dy: number): V => [
      x + t * dx,
      y + 0.47 + (h - 0.47) * t + dy * (1 - t * 0.79),
      z + t * dz,
    ];
    this.rod(boom(0, 0.19), boom(1, 0.19), 0.09, P.ochre);
    this.rod(boom(0, -0.19), boom(1, -0.19), 0.086, P.ochre);
    for (let i = 0; i < 6; i++)
      this.rod(boom(i / 6, 0.19 * (-1) ** i), boom((i + 1) / 6, -0.19 * (-1) ** i), 0.038, P.zinc);
    this.rod([x - dx * 0.14, y + 0.71, z - dz * 0.14], boom(1, 0.19), 0.024, P.sootIron);
    this.rod([x - dx * 0.14, y + 0.71, z - dz * 0.14], boom(0, 0), 0.076, P.burntIron);
    this.addCylinder(x + dx, y + h, z + dz, 0.115, 0.115, 0.17, 6, { ...P.zinc, axis: 'x' });
    this.rod(boom(1, 0), [x + dx, y + h - 0.88, z + dz], 0.031, P.sootIron);
    this.addBox(x + dx, y + h - 0.87, z + dz, 0.16, 0.19, 0.16, P.hazardAmber);
    if (load) this.crate(x + dx, y + h - 1.51, z + dz, 0.58);
    else
      this.addPipe(
        [
          [x + dx, y + h - 0.91, z + dz],
          [x + dx, y + h - 1.12, z + dz],
          [x + dx + 0.15, y + h - 1.15, z + dz],
          [x + dx + 0.18, y + h - 1.05, z + dz],
        ],
        0.039,
        4,
        P.sootIron
      );
  }

  flood(x: number, y: number, z: number, h: number, n = 2) {
    const { P } = this;
    this.rod([x, y, z], [x, y + h, z], 0.062, P.oiledSteel);
    this.addBox(x, y + h, z, n * 0.23, 0.34, 0.21, P.burntIron);
    for (let i = 0; i < n; i++) this.panel(x + (i - (n - 1) / 2) * 0.23, y + h, z + 0.12, 0.174, 0.22, P.weldArc);
  }

  /** Pitched roof of long painted sheets. A few come from other wrecks, and one is a loose patch. */
  roof(x: number, y: number, z: number, w: number, rise: number, d: number, paint: Mat = this.P.rustOrangeMatte) {
    const { P } = this;
    const slope = Math.atan2(rise, w / 2);
    for (const a of sides) {
      const f = new Scrap(P);
      const run = Math.hypot(w / 2, rise);
      f.addBox(0, 0, 0, run, 0.12, d, P.primer);
      const n = Math.max(3, Math.round(d / 0.62));
      const odd = a > 0 ? 1 : n - 2;
      for (let j = 0; j < n; j++) {
        const lane = ((j + 0.5) / n - 0.5) * d;
        const sheet = j === odd ? P.zinc : j === (odd + 2) % n ? P.rustPlate : paint;
        f.plate(0, 0.067, lane, run - 0.02, d / n - 0.03, sheet);
      }
      f.plate(run * 0.12 * a, 0.075, d * 0.2 * a, run * 0.4, d * 0.24, P.ochre);
      this.merge(f, x + (a * w) / 4, y + rise / 2, z, 0, 0, -a * slope);
      this.addTriangle(
        [x - w / 2, y, z + (a * d) / 2],
        [x + w / 2, y, z + (a * d) / 2],
        [x, y + rise, z + (a * d) / 2],
        null,
        null,
        null,
        P.rustPlate,
        [0, 0, a]
      );
    }
    this.addBox(x, y + rise + 0.03, z, 0.2, 0.14, d + 0.08, flat(P.chalkStencil));
  }

  /** Two banks of cylinder heads and separate curved header pipes. */
  engine(x: number, y: number, z: number, s: number) {
    const { P } = this;
    const m = new Scrap(P);
    m.addBox(0, 0.29, 0, 1.45, 0.58, 1.74, P.sootIron);
    for (const a of sides) {
      m.addBox(a * 0.48, 0.68, 0, 0.55, 0.4, 1.91, { ...P.zinc, rot: [0, 0, a * -0.46] });
      for (let i = -1; i <= 1; i++) {
        m.addCylinder(a * 0.48, 0.9, i * 0.6, 0.122, 0.13, 0.1, 6, { ...P.scrapIron, capBottom: false });
        m.addPipe(
          [
            [a * 0.49, 0.21, i * 0.6],
            [a * 0.88, 0.24, i * 0.6],
            [a * 0.86, 0.48, i * 0.6],
            [a * 0.63, 0.61, i * 0.6],
          ],
          0.088,
          5,
          { ...P.corrugatedTin, cap: false }
        );
      }
    }
    m.addBox(0, 0.78, 0, 0.36, 0.23, 1.63, P.rustOrange);
    m.grille(0, 0.53, 0.915, 0.76, 0.66, 5);
    this.merge(m, { pos: [x, y, z], scale: s });
  }
}

/** Local origins are expressed in the parent part's coordinates. */
export function workshop(ctx: BuildingBuilderContext, P: RustbornPalette, id: string, w: number, h: number) {
  const builders: { role: string; mesh: Scrap; pivot: V; parent: string | null; minTier?: number; maxTier?: number }[] =
    [];
  function part(role: string, pivot: V = [0, 0, 0], parent: string | null = null, minTier?: number, maxTier?: number) {
    const mesh = new Scrap(P);
    builders.push({ role, mesh, pivot, parent, minTier, maxTier });
    return mesh;
  }
  const body = part('body');
  body.deck(w, h);
  function finish(smokeAnchors?: SmokeAnchorTuple[], rigHeight?: number, wallHeight?: number): ModelDef {
    if (rigHeight)
      addUpgradeScaffold(part('upgradeRig'), w, h, NATIVE_PAD_H, rigHeight, P.primer, P.strobeAmber, 'scrap');
    // Short straps meet at the tile edge without hiding the door or the painted facade.
    if (wallHeight) {
      for (const [i, name] of ['connS', 'connE', 'connN', 'connW'].entries()) {
        const link = new Scrap(P);
        if (id === 'wallgate' && i % 2 === 0) {
          for (const a of sides) {
            link.addBox(a * 0.684, 0.364, 0.679, 0.207, 0.316, 0.712, P.primer);
            link.addBox(a * 0.684, 0.55, 0.679, 0.248, 0.079, 0.701, P.corrugatedTin);
          }
        } else {
          // Heavy slabs meet at the tile edge, so a run of walls reads as one barricade.
          link.addBox(0, 0.2 + wallHeight * 0.36, 0.78, 0.68, wallHeight * 0.72, 0.52, P.corrugatedTin);
          link.addBox(0, 0.25 + wallHeight * 0.72, 0.78, 0.8, 0.12, 0.52, flat(P.rustOrangeMatte));
          for (const a of sides) link.addBox(a * 0.35, 0.52, 0.82, 0.07, 0.36, 0.3, flat(P.ochre));
        }
        part(name).merge(link, 0, 0, 0, 0, (i * turn) / 4);
      }
    }
    const parts: Record<string, ModelPart> = {};
    for (const { role, mesh, pivot, parent, minTier, maxTier } of builders) {
      const modelPart = ctx.makePart(mesh, pivot, parent);
      if (minTier !== undefined) modelPart.minTier = minTier;
      if (maxTier !== undefined) modelPart.maxTier = maxTier;
      parts[role] = modelPart;
    }

    return ctx.makeNativeModel(id, parts, { w, h, faction: RUSTBORN_FACTION, smokeAnchors });
  }
  return { body, part, finish };
}
