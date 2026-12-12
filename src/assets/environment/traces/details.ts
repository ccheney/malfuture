import type { MeshVec3 } from '../../../engine/meshBuilder.js';
import { type Workshop, paint, ink, steel, moss, lime, leaf, brass } from '../workshop.js';

export type Traces = Record<string, (m: Workshop) => void>;
export const sides = [-1, 1];
export const enamel = paint([0.074, 0.49, 0.463]),
  poppy = paint([0.85, 0.227, 0.088]),
  canvas = paint([0.739, 0.552, 0.321]);
export const ochre = paint([0.93, 0.607, 0.094]),
  plum = paint([0.397, 0.193, 0.383]),
  pink = paint([0.943, 0.448, 0.519]);
export const ultraviolet = paint([0.666, 0.466, 0.967], 0.36),
  frost = paint([0.613, 0.809, 0.849], 0.126);
export const patina = paint([0.133, 0.257, 0.217]),
  rust = paint([0.464, 0.204, 0.129]);

// Cable runs touch the ground between bends. Six facets per bend would be
// hard to see at this scale, so use a square jacket.
export function lead(m: Workshop, points: MeshVec3[], color = ink, w = 0.047) {
  for (let k = 1; k < points.length; k++) m.beam(points[k - 1], points[k], w, color);
}

export function tire(m: Workshop, x: number, y: number, z: number, r: number, w: number) {
  m.addCylinder(x, y, z, r, r, w, 6, { ...ink, axis: 'x' });
  m.addCylinder(x, y, z, 0.51 * r, 0.51 * r, w + 0.031, 5, { ...steel, axis: 'x' });
}

// Folded leaves with a pointed silhouette and a lighter face.
export function grass(m: Workshop, x: number, z: number, h = 0.32, y = -0.037) {
  for (let i = 0; i < 4; i++) {
    const a = i * 2.41,
      dx = Math.cos(a),
      dz = Math.sin(a),
      r = h * (i % 2 ? 0.65 : 0.38);
    const l: MeshVec3 = [x + dz * 0.095, y, z - dx * 0.095],
      b: MeshVec3 = [x - dz * 0.095, y, z + dx * 0.095];
    const bud: MeshVec3 = [x + r * dx, y + h * (1 - i * 0.137), z + r * dz];
    const fold: MeshVec3 = [x + r * dx * 0.143, y + h * 0.453, z + r * dz * 0.143];
    m.addTriangle(l, fold, bud, null, null, null, i % 2 ? moss : leaf);
    m.addTriangle(b, fold, l, null, null, null, leaf);
    m.addTriangle(fold, b, bud, null, null, null, i % 2 ? lime : moss);
    m.addTriangle(l, b, bud, null, null, null, leaf);
  }
}

export function marker(m: Workshop, x: number, z: number, color = brass) {
  m.box(x, 0.091, z, 0.058, 0.326, 0.058, steel);
  m.box(x, 0.245, z, 0.139, 0.091, 0.078, color);
}
