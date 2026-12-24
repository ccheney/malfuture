import { MeshBuilder, VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import { forEachWeldedCorner } from '../../../engine/weldVertices.js';
import type { MaterialDef, Vec3Tuple } from '../../models.js';

type V = Vec3Tuple;
/** Centre, half width, height above the centre and depth below it. */
export type Slice = [x: number, y: number, z: number, w: number, up: number, down?: number];
export interface Hide {
  top: MaterialDef;
  side: MaterialDef;
  belly: MaterialDef;
}

// Corners lean at most 19 degrees off their own face. The shader calls two faces one surface while
// they turn less than about 39 degrees, so a softened shell never picks up false creases.
const LEAN = 0.33;

function middle(ring: V[]): V {
  const c: V = [0, 0, 0];
  for (const p of ring) for (let i = 0; i < 3; i++) c[i] += p[i] / ring.length;
  return c;
}

/** Smooth, wet carapace: closed bodies, overlapping plates, domes and knives. Lengths run along Z
 * unless a comment says otherwise. Hard corners appear only where one skin meets the next. */
export class Carapace extends MeshBuilder {
  /** Share of the full tilt in `settle`. Units need all of it, because their parts are smallest. */
  protected calm = 0.75;

  /** Round the shading of every face added since `from`, except across corners sharper than `crease`. */
  soften(from: number, crease = 1.3) {
    const v = this._verts.subarray(from * VERTEX_STRIDE);
    const flat = v.slice();
    const dot = (a: number, b: number) =>
      flat[a + 3] * flat[b + 3] + flat[a + 4] * flat[b + 4] + flat[a + 5] * flat[b + 5];
    const limit = Math.cos(crease);
    const faces: number[] = [];
    forEachWeldedCorner(flat, 4096, (corners, count) => {
      for (let c = 0; c < count; c++) {
        const i = corners[c];
        let [nx, ny, nz] = [0, 0, 0];
        faces.length = 0;
        for (let d = 0; d < count; d++) {
          const j = corners[d];
          if (dot(i, j) < limit) continue;
          // The two halves of a flat quad count once.
          let known = 0;
          while (known < faces.length && dot(j, faces[known]) <= 0.9995) known++;
          if (known < faces.length) continue;
          faces.push(j);
          nx += flat[j + 3];
          ny += flat[j + 4];
          nz += flat[j + 5];
        }
        const length = Math.hypot(nx, ny, nz) || 1;
        const cos = Math.min(1, (nx * flat[i + 3] + ny * flat[i + 4] + nz * flat[i + 5]) / length);
        const angle = Math.acos(cos);
        if (angle < 1e-3) continue;
        const t = Math.min(1, LEAN / angle);
        const keep = Math.sin((1 - t) * angle) / Math.sin(angle);
        const lean = Math.sin(t * angle) / Math.sin(angle) / length;
        v[i + 3] = flat[i + 3] * keep + nx * lean;
        v[i + 4] = flat[i + 4] * keep + ny * lean;
        v[i + 5] = flat[i + 5] * keep + nz * lean;
      }
    });
  }

  /** Tilt the shading of small round parts towards the sky. The outline pass inks any pixel whose
   * normal turns quickly, so a full half turn across a horn or an eye would paint it solid black. */
  settle(from: number, r: number, calm = this.calm) {
    const k = calm * Math.min(0.78, Math.max(0.26, 0.86 - r * 1.05));
    const v = this._verts;
    for (let i = from * VERTEX_STRIDE + 3; i < this.vertexCount * VERTEX_STRIDE; i += VERTEX_STRIDE) {
      const x = v[i] * (1 - k),
        y = v[i + 1] * (1 - k) + k,
        z = v[i + 2] * (1 - k);
      const length = Math.hypot(x, y, z);
      v[i] = x / length;
      v[i + 1] = y / length;
      v[i + 2] = z / length;
    }
  }

  /** Stretch a skin over successive rings. A ring of one point closes the end. */
  skin(rings: V[][], paint: (i: number, j: number) => MaterialDef, closed = true, crease?: number) {
    const from = this.vertexCount;
    const hearts = rings.map(middle);
    for (let i = 1; i < rings.length; i++) {
      const a = rings[i - 1],
        b = rings[i];
      const n = Math.max(a.length, b.length);
      for (let j = 0; j < (closed ? n : n - 1); j++) {
        const k = (j + 1) % n;
        const quad = [a[j % a.length], a[k % a.length], b[k % b.length], b[j % b.length]];
        const c = middle(quad);
        const out: V = [0, 1, 2].map((x) => c[x] - (hearts[i - 1][x] + hearts[i][x]) * 0.5) as V;
        const m = paint(i - 1, j);
        if (a.length === 1) this.addTriangle(quad[0], quad[2], quad[3], null, null, null, m, out);
        else if (b.length === 1) this.addTriangle(quad[0], quad[1], quad[2], null, null, null, m, out);
        else this.addQuad(quad[0], quad[1], quad[2], quad[3], m, out);
      }
    }
    this.soften(from, crease);
  }

  /** One face of a thin leaf or tongue. Rows run across it, and `out` points at the viewer's side. */
  sheet(rows: V[][], paint: (i: number, j: number) => MaterialDef, out: V) {
    const from = this.vertexCount;
    for (let i = 1; i < rows.length; i++)
      for (let j = 1; j < rows[i].length; j++)
        this.addQuad(rows[i - 1][j - 1], rows[i - 1][j], rows[i][j], rows[i][j - 1], paint(i - 1, j - 1), out);
    this.soften(from);
  }

  /** Body of oval slices, bright on the back and dark below. Zero width makes a point. Pass one hide
   * for each gap between slices to stripe the body. */
  hull(slices: Slice[], hide: Hide | Hide[], n = 10) {
    const from = this.vertexCount;
    const rings = slices.map(([x, y, z, w, up, down = up]) =>
      w <= 0
        ? [[x, y, z] as V]
        : Array.from({ length: n }, (_, j): V => {
            const a = (2 * Math.PI * j) / n,
              c = Math.cos(a);
            return [x + w * Math.sin(a), y + c * (c > 0 ? up : down), z];
          })
    );
    this.skin(rings, (i, j) => {
      const a = (2 * Math.PI * (j + 0.5)) / n;
      const low = Math.min(a, 2 * Math.PI - a);
      const m = Array.isArray(hide) ? hide[Math.min(i, hide.length - 1)] : hide;
      return low < 1 ? m.top : low < 2 ? m.side : m.belly;
    });
    this.settle(from, Math.max(...slices.map((q) => (q[3] + q[4]) * 0.5)));
  }

  /** Armadillo plate arched over the Z axis: a dark throat in front, a swollen shell, then a pale lip
   * rolled over the plate behind. `flank` paints the lowest facets, `root` the part
   * shaded by the plate in front, and `seal` closes the open rear. */
  band(
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    shell: MaterialDef,
    rim: MaterialDef,
    gap: MaterialDef,
    { roll = 0.05, flare = 1.05, arc = 1.75, n = 8, x = 0, sag = 0, flank = shell, root = shell, seal = false } = {}
  ) {
    const ring = (r: number, f: number, grow = 0, drop = 0): V[] =>
      Array.from({ length: n + 1 }, (_, i) => {
        const a = arc * ((2 * i) / n - 1);
        return [x + Math.sin(a) * (w * r + grow), y + Math.cos(a) * (h * r + grow) - drop, z + f];
      });
    const front = d * 0.5,
      back = -d * 0.5;
    const from = this.vertexCount;
    const crest = ring(0.95, front * 0.62);
    const tail = ring(flare, back, 0, sag);
    const lip = ring(flare, back - roll, roll * 0.4, sag);
    this.skin([ring(0.8, front), crest], () => gap, false);
    this.skin(
      [crest, ring(1.02, front * 0.1), tail],
      (i, j) => (Math.abs((2 * j + 1) / n - 1) * arc > 1.2 ? flank : i ? shell : root),
      false
    );
    this.skin([tail, lip], () => rim, false);
    const under = ring(flare * 0.86, back - roll * 0.7, 0, sag);
    for (let i = 0; i < n; i++) this.addQuad(lip[i], lip[i + 1], under[i + 1], under[i], gap, [0, 0, -1]);
    for (let i = 0; seal && i < n; i++)
      this.addTriangle([x, y + h * 0.1, z + back * 0.8], under[i], under[i + 1], null, null, null, flank, [0, 0, -1]);
    this.settle(from, (w + h) * 0.5);
  }

  /** Domed cap with a thick rolled brim. `teeth` pulls every second brim point outwards. */
  dome(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    hide: Hide,
    rim: MaterialDef,
    { n = 12, lip = 0.05, teeth = 0, lean = 0 } = {}
  ) {
    const ring = (r: number, h: number, grow = 0, jag = 0): V[] =>
      Array.from({ length: n }, (_, j) => {
        const a = (2 * Math.PI * j) / n;
        const k = r * (1 + (j % 2 ? 0 : jag));
        return [x + Math.sin(a) * (rx * k + grow), y + h, z + Math.cos(a) * (rz * k + grow) + h * lean];
      });
    const from = this.vertexCount;
    const brim = ring(1, 0, 0, teeth);
    const top = ring(0.93, lip, 0, teeth * 0.4);
    const under = ring(0.86, -lip);
    for (let j = 0; j < n; j++) {
      const k = (j + 1) % n;
      this.addQuad(under[j], under[k], brim[k], brim[j], hide.belly, [0, -1, 0]);
    }
    this.skin([brim, top], () => rim);
    const high = ry - lip;
    this.skin([top, ring(0.8, lip + high * 0.5), ring(0.47, lip + high * 0.86), [[x, y + ry, z + ry * lean]]], (i) =>
      i ? hide.top : hide.side
    );
    this.settle(from, (rx + ry + rz) / 3);
  }

  /** Glossy organ. The pole and one shoulder facet carry the painted catchlight. */
  orb(
    x: number,
    y: number,
    z: number,
    rx: number,
    ry: number,
    rz: number,
    base: MaterialDef,
    top: MaterialDef,
    gleam: MaterialDef = top,
    n = 8
  ) {
    const from = this.vertexCount;
    const small = n < 8;
    const levels = small
      ? [
          [0.8, -0.6],
          [0.95, 0.3],
        ]
      : [
          [0.75, -0.66],
          [1, 0],
          [0.82, 0.57],
          [0.42, 0.9],
        ];
    const rings: V[][] = levels.map(([r, h]) =>
      Array.from({ length: n }, (_, j) => {
        const a = (2 * Math.PI * (j + 0.5)) / n;
        return [x + Math.sin(a) * r * rx, y + h * ry, z + Math.cos(a) * r * rz];
      })
    );
    this.skin([[[x, y - ry, z]], ...rings, [[x, y + ry, z]]], (i, j) => {
      if (small) return i < 2 ? base : j === 1 ? gleam : top;
      return i < 2 ? base : i === 3 && (j === 0 || j === 1) ? gleam : top;
    });
    this.settle(from, (rx + ry + rz) / 3, 1);
  }

  /** Two-edged knife: a pale cutting edge along `side`, a darker spine opposite. Points carry their
   * reach along `side` and half their thickness, and the last one is the tip. */
  blade(
    path: [x: number, y: number, z: number, reach: number, thick: number][],
    side: V,
    edge: MaterialDef,
    spine: MaterialDef
  ) {
    const from = this.vertexCount;
    const size = Math.hypot(...side);
    const s = side.map((c) => c / size) as V;
    const ring = (i: number): V[] => {
      const [x, y, z, w, t] = path[i];
      if (w <= 0) return [[x, y, z]];
      const p = path[Math.max(0, i - 1)],
        q = path[Math.min(path.length - 1, i + 1)];
      const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]];
      const f = [s[1] * d[2] - s[2] * d[1], s[2] * d[0] - s[0] * d[2], s[0] * d[1] - s[1] * d[0]];
      const k = t / (Math.hypot(...f) || 1);
      const at = (u: number, v: number): V => [
        x + s[0] * u + f[0] * v,
        y + s[1] * u + f[1] * v,
        z + s[2] * u + f[2] * v,
      ];
      return [at(w, 0), at(-w * 0.12, k), at(-w * 0.62, 0), at(-w * 0.12, -k)];
    };
    this.skin(
      path.map((_, i) => ring(i)),
      (_, j) => (j === 0 || j === 3 ? edge : spine),
      true,
      0.9
    );
    this.settle(from, Math.max(...path.map((q) => q[3])));
  }

  /** Curved plate hanging from its origin down -Y and swelling out along +Z, with a pale lower lip.
   * Turn it into place with `merge`, then `settle` it there. */
  shield(w: number, h: number, bulge: number, shell: MaterialDef, rim: MaterialDef, back: MaterialDef, thick = 0.05) {
    const rows = [
      [0, 0.72, 0.05],
      [0.36, 1, 0.8],
      [0.76, 0.88, 1],
      [1, 0.34, 0.86],
    ];
    const grid = rows.map(([v, width, out]) =>
      [-1, -0.5, 0, 0.5, 1].map((u): V => [
        u * w * width,
        -v * h - (1 - u * u) * h * 0.06 * v,
        bulge * out - u * u * w * 0.42,
      ])
    );
    this.sheet(grid, (i) => (i === 2 ? rim : shell), [0, 0, 1]);
    const inside = [grid[0], grid[1], grid[3]].map((row) =>
      [row[0], row[2], row[4]].map(([x, y, z]): V => [x * 0.86, y + thick, z - thick * 2])
    );
    this.sheet(inside, () => back, [0, 0, -1]);
    const hem = [
      ...grid.map((r) => r[0]),
      ...grid[3].slice(1),
      ...grid
        .slice(0, 3)
        .reverse()
        .map((r) => r[4]),
    ];
    for (let i = 1; i < hem.length; i++) {
      const a = hem[i - 1],
        b = hem[i];
      this.addQuad(
        a,
        b,
        [b[0] * 0.86, b[1] + thick, b[2] - thick * 2],
        [a[0] * 0.86, a[1] + thick, a[2] - thick * 2],
        back,
        [a[0] + b[0], a[1] + b[1] + h, 0]
      );
    }
  }
}
