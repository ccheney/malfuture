import { MeshBuilder, VERTEX_STRIDE, type MeshBuildOpts } from '../../engine/meshBuilder.js';
import { hexToRgb } from '../palette.js';
import type { Vec3Tuple as Point } from '../models.js';

export function paint(hex: string, emissive = 0): MeshBuildOpts {
  return { color: hexToRgb(hex), emissive };
}
export const ink = paint('191528'),
  skin = paint('f1a682'),
  blush = paint('b95a55'),
  petrol = paint('126778'),
  aqua = paint('31e6de', 0.28),
  ice = paint('a6fff8', 0.5),
  shell = paint('363250'),
  plum = paint('52344e'),
  orange = paint('ff7737'),
  gold = paint('ffba52'),
  metal = paint('78768a'),
  cream = paint('e8ddc6');

// Horizontal sections, in ascending order. The optional slope is the rise at the right edge.
export type Section = [y: number, widthRadius: number, depthRadius: number, x?: number, z?: number, slope?: number];
const delta = (a: Point, b: Point) => a.map((v, i) => v - b[i]) as Point;
function normal([x, y, z]: Point, [a, b, c]: Point): Point {
  const nx = y * c - z * b,
    ny = z * a - x * c,
    nz = x * b - y * a;
  const len = Math.hypot(nx, ny, nz) || 1;
  return [nx / len, ny / len, nz / len];
}

export class Sculpt extends MeshBuilder {
  // Smooth only within a garment or anatomical surface. Seams, trim and end caps
  // keep their hard normals so the game's ink pass can pick out their edges.
  loft(mat: MeshBuildOpts, rows: Section[], sides = 24) {
    const rings = rows.map(([y, w, d, x = 0, z = 0, rise = 0]) =>
      Array.from({ length: sides }, (_, i): Point => {
        const t = (2 * Math.PI * i) / sides;
        return [x + w * Math.sin(t), y + rise * Math.sin(t), z + d * Math.cos(t)];
      })
    );
    this.surface(mat, rings);
    for (const j of [0, rows.length - 1]) {
      const [y, , , x = 0, z = 0] = rows[j];
      for (let i = 0; i < sides; i++)
        this.addTriangle([x, y, z], rings[j][i], rings[j][(i + 1) % sides], null, null, null, mat, [0, j ? 1 : -1, 0]);
    }
  }
  surface(mat: MeshBuildOpts, rings: Point[][]) {
    const sides = rings[0].length;
    const normals = rings.map((ring, j) =>
      ring.map((_, i) =>
        normal(
          delta(ring[(i + 1) % sides], ring[(i + sides - 1) % sides]),
          delta(rings[Math.min(j + 1, rings.length - 1)][i], rings[Math.max(j - 1, 0)][i])
        )
      )
    );
    for (let i = 0; i < sides; i++) {
      const k = (i + 1) % sides;
      for (let j = 1; j < rings.length; j++) {
        const start = this.vertexCount;
        const a = rings[j - 1],
          b = rings[j],
          na = normals[j - 1],
          nb = normals[j];
        this.addQuad(a[i], a[k], b[k], b[i], mat);
        const v = this._verts;
        const ns = [na[i], na[k], nb[k], na[i], nb[k], nb[i]];
        for (let n = start; n < this.vertexCount; n++) v.set(ns[n - start], n * VERTEX_STRIDE + 3);
      }
    }
  }
  oval(mat: MeshBuildOpts, [x, y, z]: Point, w: number, h: number, d: number) {
    const rows: Section[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = (i / 10 - 0.5) * 3.1;
      rows.push([y + h * Math.sin(t), w * Math.cos(t), d * Math.cos(t), x, z]);
    }
    this.loft(mat, rows, 20);
  }
  line(mat: MeshBuildOpts, r: number, ...points: Point[]) {
    this.addPipe(points, r, 8, mat);
  }
  panel(mat: MeshBuildOpts, center: Point, size: Point, tilt = 0, turn = 0) {
    this.addBeveledBox(...center, ...size, Math.min(...size) * 0.18, { ...mat, rot: [0, turn, tilt] });
  }
}
