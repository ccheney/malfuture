import type { MeshBuildOpts } from '../../engine/meshBuilder.js';
import type { Vec3Tuple as P } from '../models.js';
import { paint, Sculpt } from './sculpt.js';

// The design grid is the original 872 × 1342 pose sheet. Silhouettes give the
// left and right edges. Each section also has a depth, a centreline and a cant.
export type Slice = [y: number, left: number, right: number, radius: number, z?: number, drop?: number];
export const point = ([x, y, z]: P): P => [x - 410, 1342 - y, z];
export const outline = paint('241822'),
  peach = paint('f2b18a'),
  red = paint('b75c54'),
  fabric = paint('614350'),
  dark = paint('392834'),
  edge = paint('39212d'),
  tan = paint('d29a65'),
  wrap = paint('a45770'),
  cyan = paint('659fa5'),
  steel = paint('88747a'),
  cream = paint('e1c8a3');

export class Figure extends Sculpt {
  shape(mat: MeshBuildOpts, rows: Slice[], n = 32) {
    this.loft(
      mat,
      rows.toReversed().map(([y, l, r, d, z = 0, drop = 0]) => [1342 - y, (r - l) / 2, d, (r + l) / 2 - 410, z, -drop]),
      n
    );
  }
  seam(mat: MeshBuildOpts, r: number, ...p: P[]) {
    this.line(mat, r, ...p.map(point));
  }
  plate(mat: MeshBuildOpts, center: P, size: P, angle = 0, turn = 0) {
    this.panel(mat, point(center), size, -angle, turn);
  }
  stud(mat: MeshBuildOpts, p: P, r: number, d: number) {
    this.addCylinder(...point(p), r, r, d, 24, { ...mat, axis: 'z' });
  }
  // A crease is a tapering wedge of fabric, with the fold on the underside.
  fold(mat: MeshBuildOpts, a: P, b: P, c: P, depth = 3) {
    const mid: P = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3 + depth];
    for (const [p, q] of [
      [a, b],
      [b, c],
      [c, a],
    ])
      this.addTriangle(point(p), point(q), point(mid), null, null, null, mat, [0, 0, 1]);
  }
}
