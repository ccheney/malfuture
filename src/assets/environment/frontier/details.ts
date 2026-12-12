import { BLINK_MODE, SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import { type Paint, type Workshop, paint, ink, brass, soil, leaf, moss, cedar, mint, light } from '../workshop.js';

export type Patch = Record<string, (m: Workshop) => void>;
export const sides = [-1, 1];
export const linen = paint([0.944, 0.883, 0.695]),
  honey = paint([0.976, 0.585, 0.064], 0.082),
  garnet = paint([0.614, 0.093, 0.178]);
export const coral = paint([0.97, 0.32, 0.116]),
  violet = paint([0.282, 0.156, 0.388]),
  jade = paint([0.043, 0.48, 0.426]);
export const pool = paint([0.113, 0.754, 0.921], 0.273),
  bloom = paint([1, 0.259, 0.527], 0.209),
  clay = paint([0.442, 0.274, 0.188]);
export const amethyst = paint([0.563, 0.394, 0.985], 0.275),
  aqua = paint([0.14, 0.986, 0.883], 0.621);
export const sparkle = { ...light, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
export const pulse = { ...mint, blinkMode: BLINK_MODE.PIPELINE_PULSE };
export const taiga = paint([0.182, 0.287, 0.146]),
  basalt = paint([0.215, 0.204, 0.24]);

// Eight-sided, tapered soil banks sink into sloping ground. Different surface
// materials keep stone ruins, forest floors and open water distinguishable.
export function bank(m: Workshop, mat = taiga, edge = soil) {
  m.drum(0, -0.039, 0, 0.916, 0.28, edge, 8, 1.007, 0.98);
  m.drum(0, 0.123, 0, 0.858, 0.044, mat, 8, 0.93, 0.98);
}

export function polar(a: number, r: number, y: number, x = 0, z = 0): MeshVec3 {
  return [x + Math.cos(a) * r, y, z + Math.sin(a) * r];
}

// Two colored pyramids with a common equator. Fewer facets than a drum
// leave room for clusters of blossoms, cut stones and small glowing insects.
export function jewel(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  top: Paint,
  base = top,
  n = 5
) {
  for (let i = 0; i < n; i++) {
    const a = polar((i * Math.PI * 2) / n, r, y, x, z),
      b = polar(((i + 1) * Math.PI * 2) / n, r, y, x, z);
    m.addTriangle([x, y + h * 0.5, z], b, a, null, null, null, top);
    m.addTriangle([x, y - h * 0.5, z], a, b, null, null, null, base);
  }
}

export function tuft(m: Workshop, x: number, z: number, h: number, c = leaf) {
  for (let i = -1; i <= 1; i++)
    m.addPrism(x + i * 0.047, 0.145 + h * (i === 0 ? 0.5 : 0.357), z, 4, 0.008, 0.077, h * (i === 0 ? 1 : 0.714), {
      ...(i === 0 ? moss : c),
      topOffsetX: i * h * 0.363,
      topOffsetZ: -0.081,
      capBottom: false,
    });
}

// Alternating canvas panels follow a profile of (height, radius) pairs.
export function fabric(m: Workshop, x: number, z: number, profile: [number, number][], a: Paint, b: Paint, n = 10) {
  for (let j = 1; j < profile.length; j++) {
    const [y0, r0] = profile[j - 1],
      [y1, r1] = profile[j];
    for (let i = 0; i < n; i++) {
      const left = (i * Math.PI * 2) / n,
        right = ((i + 1) * Math.PI * 2) / n;
      m.addQuad(
        polar(left, r0, y0, x, z),
        polar(left, r1, y1, x, z),
        polar(right, r1, y1, x, z),
        polar(right, r0, y0, x, z),
        i % 2 ? a : b
      );
    }
  }
}

export function chime(m: Workshop, x: number, y: number, z: number, len: number, c = light) {
  const start = m.vertexCount;
  m.box(x, y - len * 0.5, z, 0.026, len, 0.026, ink);
  m.drum(x, y - len, z, 0.064, 0.123, c, 5, 0.092);
  m.drum(x, y - len + 0.072, z, 0.029, 0.067, brass, 5, 0.093);
  m.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
}

export function steps(m: Workshop, x: number, y: number, z: number, w: number, count: number, mat = cedar) {
  for (let j = 0; j < count; j++) m.box(x, y - j * 0.093, z + j * 0.123, w, 0.107, 0.147, mat);
}
