/** Welded steel, mended roofs and crane equipment shared by the Rustborn sheets. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { MaterialDef, ModelDef, ModelPart, SmokeAnchorTuple, Vec3Tuple } from '../../models.js';
import { addUpgradeScaffold, NATIVE_PAD_H, type BuildingBuilderContext } from '../primitives.js';
import { RUSTBORN_FACTION, type RustbornPalette } from './palette.js';

type V = Vec3Tuple;
type Mat = MaterialDef;
export const sides = [-1, 1] as const;
export const turn = Math.PI * 2;

/** Everything attached to a rigid part is batched into its single mesh. */
export class Scrap extends MeshBuilder {
  readonly P: RustbornPalette;
  constructor(palette: RustbornPalette) {
    super();
    this.P = palette;
  }

  /** A flat applique. Only exposed faces need triangles. */
  plate(x: number, y: number, z: number, w: number, d: number, mat: Mat) {
    const a = w / 2,
      b = d / 2;
    this.addQuad([x - a, y, z + b], [x + a, y, z + b], [x + a, y, z - b], [x - a, y, z - b], mat);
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

  /** Segmented rolled plate with an octagonal footprint and optional sloping sides. */
  hull(x: number, y: number, z: number, w: number, h: number, d: number, cut: number, mat: Mat, inset = 0) {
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
    const base = ring(w / 2, d / 2, y),
      top = ring(w / 2 - inset, d / 2 - inset, y + h);
    for (let i = 0; i < 8; i++) {
      const j = (i + 1) % 8;
      this.addQuad(base[i], base[j], top[j], top[i], i % 2 ? this.P.scrapIron : mat);
      this.addTriangle([x, y + h, z], top[i], top[j], null, null, null, mat);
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

  deck(w: number, d: number) {
    const { P } = this;
    const y = NATIVE_PAD_H;
    this.hull(0, 0, 0, 2 * w - 0.16, y, 2 * d - 0.16, Math.min(0.56, w * 0.25, d * 0.25), P.scrapIron);
    const nx = w === 1 ? 1 : w + 1,
      nz = d === 1 ? 1 : d + 1;
    const dx = (2 * w - 0.24) / nx,
      dz = (2 * d - 0.24) / nz;
    for (let i = 0; i < nx; i++)
      for (let j = 0; j < nz; j++) {
        const x = (i - (nx - 1) / 2) * dx,
          z = (j - (nz - 1) / 2) * dz;
        const xo = i === 0 || i === nx - 1,
          zo = j === 0 || j === nz - 1;
        if (xo && zo) continue;
        this.plate(x, y + 0.008, z, dx - 0.025, dz - 0.025, (i * 3 + j * 5) % 7 === 2 ? P.primer : P.corrugatedTin);
        if (xo || zo) {
          for (const sign of sides)
            this.plate(
              x + (xo ? Math.sign(x) : sign) * (dx / 2 - 0.12),
              y + 0.018,
              z + (zo ? Math.sign(z) : sign) * (dz / 2 - 0.12),
              0.07,
              0.07,
              P.sootIron
            );
        }
      }
    for (const a of sides)
      for (const b of sides) {
        const x = (w - 0.19) * a,
          z = (d - 0.19) * b;
        this.plate(x, y + 0.013, z - b * Math.min(d * 0.26, 0.6), 0.075, 0.075, P.zinc);
        this.plate(x - a * Math.min(w * 0.26, 0.6), y + 0.013, z, 0.075, 0.075, P.zinc);
      }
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

  /** A flared, banded smokestack, with a center vertex at the plume anchor. */
  stack(x: number, y: number, z: number, top: number, r: number, lit = false) {
    const { P } = this;
    const h = top - y;
    this.addCylinder(x, (y + top) / 2, z, r * 0.8, r * 1.24, h, 9, { ...P.primer, capBottom: false, capTop: false });
    for (const t of [0.04, 0.41, 0.75, 0.975]) {
      const a = r * (1.35 - t * 0.44);
      this.addCylinder(x, y + t * h, z, a, a, Math.min(0.09, h * 0.05), 9, { ...P.scrapIron, capBottom: false });
    }
    this.addCylinder(x, top + 0.01, z, r * 0.74, r * 0.76, 0.026, 9, {
      ...(lit ? P.dieselEmber : P.sootIron),
      capBottom: false,
    });
  }

  /** Salvaged freight box with lock bars, roof folds, ribs, peeling paint and corner frame. */
  container(x: number, y: number, z: number, w: number, h: number, d: number, paint: Mat = this.P.rustPlate) {
    const { P } = this;
    this.addBox(x, y + h * 0.5, z, w, h, d, paint);
    this.addBox(x, y + h - 0.035, z, w + 0.055, 0.085, d + 0.055, P.burntIron);
    this.plate(x, y + h + 0.015, z, w - 0.045, d - 0.045, paint);
    const long = w > d;
    const count = Math.max(4, Math.round(Math.max(w, d) / 0.24));
    for (let i = 0; i < count; i++) {
      const k = (i + 0.5) / count - 0.5;
      if (long) {
        this.plate(x + k * w, y + h + 0.025, z, 0.055, d * 0.94, P.primer);
        this.panel(x + k * w, y + h * 0.5, z + d * 0.5 + 0.01, 0.05, h * 0.88, P.burntIron);
      } else {
        this.plate(x, y + h + 0.025, z + k * d, w * 0.94, 0.055, P.primer);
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
    this.plate(x - w * 0.18, y + h + 0.034, z + d * 0.18, w * 0.3, d * 0.27, P.corrugatedTin);
    for (const a of sides) {
      this.addBox(x + a * (w / 2 - 0.03), y + h / 2, z + d / 2, 0.065, h, 0.07, P.primer);
      this.addBox(x + a * 0.105, y + h * 0.48, z + d / 2 + 0.018, 0.05, h * 0.83, 0.06, P.zinc);
    }
    this.panel(x + w * 0.31, y + h * 0.56, z + d / 2 + 0.028, w * 0.16, h * 0.22, P.chalkStencil);
  }

  drum(x: number, y: number, z: number, r = 0.23, mat: Mat = this.P.rustPlate) {
    this.addCylinder(x, y + r * 1.45, z, r, r, r * 2.9, 8, { ...mat, capBottom: false });
    for (const t of [0.64, 2.27])
      this.addCylinder(x, y + r * t, z, 1.07 * r, 1.07 * r, r * 0.22, 8, {
        ...this.P.burntIron,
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

  /** Draped panels over a tubular camp frame. */
  tarp(x: number, y: number, z: number, w: number, h: number, d: number) {
    const { P } = this;
    for (const a of sides) {
      const u = x + a * w * 0.46;
      this.rod([u, y, z + d * 0.46], [u, y + h, z + d * 0.46], 0.055, P.oiledSteel);
      this.rod([u, y, z - d * 0.46], [u, y + h + 0.27, z - d * 0.46], 0.055, P.oiledSteel);
      this.rod([u, y + h, z + d * 0.46], [u, y + h + 0.27, z - d * 0.46], 0.041, P.oiledSteel);
    }
    for (let i = 0; i < 4; i++) {
      const x0 = x + w * (i / 4 - 0.5),
        x1 = x0 + w / 4;
      const dy = y + h - (i === 0 || i === 3 ? 0 : 0.11),
        ey = y + h - (i === 0 || i === 3 ? 0.11 : 0.16);
      const a: V = [x0, i >= 2 ? ey : dy, z + d * 0.5],
        b: V = [x1, i >= 2 ? dy : ey, z + d * 0.5];
      this.addQuad(a, b, [x1, b[1] + 0.3, z - d / 2], [x0, a[1] + 0.3, z - d / 2], i === 2 ? P.zinc : P.tarpCanvas);
      this.addQuad(a, b, [x1, b[1] - 0.15, z + d / 2], [x0, a[1] - 0.12, z + d / 2], P.tarpCanvas, [0, 0, 1]);
    }
  }

  /** Lattice tower with flared feet, cross-braces and alternating steel hoops. */
  tower(x: number, y: number, z: number, base: number, top: number, h: number, n: number, post = 0.085) {
    const { P } = this;
    const corner = (k: number, i: number): V => {
      const w = (base + ((top - base) * i) / n) * 0.5;
      return [x + ((k + 1) % 4 < 2 ? 1 : -1) * w, y + (h * i) / n, z + (k % 4 < 2 ? 1 : -1) * w];
    };
    for (let k = 0; k < 4; k++) {
      this.rod(corner(k, 0), corner(k, n), post, P.primer);
      for (let i = 0; i < n; i++) {
        const a = corner(k, i),
          b = corner(k + 1, i),
          c = corner(k + 1, i + 1),
          d = corner(k, i + 1);
        this.rod(d, c, post * 0.64, P.scrapIron);
        this.rod(a, c, post * 0.52, P.corrugatedTin);
        this.rod(b, d, post * 0.47, P.burntIron);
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
    this.addCylinder(x, y + 0.15, z, 0.35, 0.43, 0.3, 8, { ...P.primer, capBottom: false });
    this.addCylinder(x, y + 0.45, z, 0.24, 0.24, 0.47, 8, { ...P.scrapIron, axis: 'x' });
    const boom = (t: number, dy: number): V => [
      x + t * dx,
      y + 0.47 + (h - 0.47) * t + dy * (1 - t * 0.79),
      z + t * dz,
    ];
    this.rod(boom(0, 0.19), boom(1, 0.19), 0.078, P.rustPlate);
    this.rod(boom(0, -0.19), boom(1, -0.19), 0.076, P.primer);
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

  /** Sawn panels of a pitched roof, with standing seams and tin replacement sheets. */
  roof(x: number, y: number, z: number, w: number, rise: number, d: number) {
    const { P } = this;
    const m = [P.rustPlate, P.primer, P.rustOrangeMatte, P.corrugatedTin, P.zinc];
    const slope = Math.atan2(rise, w / 2);
    for (const a of sides) {
      const f = new Scrap(P);
      const run = Math.hypot(w / 2, rise);
      f.addBox(0, 0, 0, run, 0.12, d, P.burntIron);
      for (let i = 0; i < 3; i++)
        for (let j = 0; j < 3; j++) {
          f.plate(
            ((i - 1) * run) / 3,
            0.067,
            ((j - 1) * d) / 3,
            run / 3 - 0.02,
            d / 3 - 0.02,
            m[(i * 2 + j * 3 + (a > 0 ? 1 : 0)) % 5]
          );
        }
      for (let j = -1; j <= 1; j++) {
        const x0 = (run * j) / 3;
        for (const sign of sides) f.plate(x0 + sign * run * 0.141, 0.074, d * 0.369, 0.027, d * 0.211, P.scrapIron);
      }
      this.merge(f, x + (a * w) / 4, y + rise / 2, z, 0, 0, -a * slope);
      this.addTriangle(
        [x - w / 2, y, z + (a * d) / 2],
        [x + w / 2, y, z + (a * d) / 2],
        [x, y + rise, z + (a * d) / 2],
        null,
        null,
        null,
        P.primer,
        [0, 0, a]
      );
    }
    this.addBox(x, y + rise + 0.03, z, 0.13, 0.11, d + 0.05, P.corrugatedTin);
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

export function cage(m: Scrap, x: number, y: number, z: number, w: number, h: number, d: number, n: number) {
  const { P } = m;
  for (const a of sides) {
    for (const b of sides) m.addBox(x + (a * w) / 2, y + h / 2, z + (b * d) / 2, 0.137, h, 0.137, P.primer);
    for (let j = 0; j <= n; j++) {
      const t = j / n;
      const r = j === 0 || j === n ? 0.072 : 0.031;
      m.rod([x - w / 2, y + t * h, z + (a * d) / 2], [x + w / 2, y + t * h, z + (a * d) / 2], r, P.corrugatedTin);
      m.rod([x + (a * w) / 2, y + t * h, z - d / 2], [x + (a * w) / 2, y + t * h, z + d / 2], r, P.corrugatedTin);
      m.rod([x + w * (t - 0.5), y, z + (a * d) / 2], [x + w * (t - 0.5), y + h, z + (a * d) / 2], 0.037);
      m.rod([x + (a * w) / 2, y, z + d * (t - 0.5)], [x + (a * w) / 2, y + h, z + d * (t - 0.5)], 0.037);
    }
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
          link.addBox(0, 0.34, 0.672, 0.413, 0.272, 0.734, P.scrapIron);
          link.addBox(0, 0.43 + wallHeight * 0.28, 0.62, 0.184, wallHeight * 0.61, 0.838, P.primer);
          link.addBox(0, 0.45 + wallHeight * 0.58, 0.62, 0.221, 0.102, 0.833, P.zinc);
          link.addBox(0, 0.701, 0.959, 0.264, 0.221, 0.11, P.rustOrangeMatte);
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
