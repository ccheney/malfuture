// Small structures are single meshes except for the moving machinery. All
// dimensions and attachment points are in world units relative to the site.
import { Workshop, paint, type Paint, ink, steel, brass } from '../workshop.js';
import type { CpuMesh, ModelPart, Vec3Tuple } from '../../models.js';

export const dark = paint([0.105, 0.137, 0.163], 0, 0, 0.49);
export const enamel = paint([0.838, 0.781, 0.626], 0, 0, 0.34);
export const safety = paint([0.965, 0.584, 0.106], 0, 0, 0.38);
export const oxide = paint([0.61, 0.201, 0.101], 0, 0, 0.26);
export const scarlet = paint([1, 0.084, 0.058], 0.91);
export const cyan = paint([0.092, 0.828, 1], 0.81);
export const violet = paint([0.76, 0.248, 0.94], 0.78);
export const gold = paint([1, 0.718, 0.205], 0.82);
export const signs = [-1, 1] as const;

export function part(m: Workshop, pivot: Vec3Tuple, parent: string | null = null): ModelPart<CpuMesh> {
  return { mesh: m.build(), pivot, parent };
}

// The raised band above a dock mouth carries contrasting cuts into the
// side of the structure, visible even when the ground lies in shadow.
export function sill(m: Workshop, x: number, y: number, z: number, w: number, count = 5) {
  m.box(x, y, z, w, 0.126, 0.102, ink);
  for (let i = 0; i < count; i++)
    m.box(x + ((i + 0.5) / count - 0.5) * w, y, z + 0.054, (w * 0.52) / count, 0.114, 0.017, safety, 0, 0.33);
}

export function rack(m: Workshop, x: number, y: number, z: number, w: number, d: number, tone: Paint) {
  m.box(x, y + 0.18, z, w, 0.36, d, tone);
  for (const sign of signs) {
    const dx = x + sign * w * 0.31;
    m.box(dx, y + 0.19, z, 0.056, 0.403, d + 0.032, ink);
    m.plate(dx, y + 0.394, z, 0.041, d * 0.78, steel, true);
  }
  m.plate(x, y + 0.182, z + d * 0.5 + 0.004, w * 0.368, 0.088, brass);
}

// A faceted shard made of a pointed cap, a differently cut shoulder and a
// longer keel. Cut lengths, taper and tilt need not be rotationally uniform.
export function facet(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  tilt: number,
  material: Paint,
  cap: Paint,
  angle = 0
) {
  const top: Vec3Tuple = [x + tilt, y + h, z - r * 0.13];
  const bottom: Vec3Tuple = [x - tilt * 0.38, y - h, z + r * 0.075];
  const ring: Vec3Tuple[] = [];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 + angle;
    ring.push([x + r * Math.cos(a), y + h * 0.17 * Math.cos(2 * a), z + r * 0.87 * Math.sin(a)]);
  }
  for (let i = 0; i < 5; i++) {
    const a = ring[i],
      b = ring[(i + 1) % 5];
    m.addTriangle(top, b, a, null, null, null, i === 1 || i === 2 ? cap : material);
    m.addTriangle(bottom, a, b, null, null, null, material);
  }
}

export function curvedWire(m: Workshop, from: Vec3Tuple, to: Vec3Tuple, sag: number, width: number, material: Paint) {
  let start = from;
  for (let i = 1; i <= 4; i++) {
    const f = i * 0.25;
    const end: Vec3Tuple = [
      from[0] + (to[0] - from[0]) * f,
      from[1] + (to[1] - from[1]) * f - 4 * sag * f * (1 - f),
      from[2] + (to[2] - from[2]) * f,
    ];
    m.beam(start, end, width, material);
    start = end;
  }
}
