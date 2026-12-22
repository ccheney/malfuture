import { hexToRgb } from '../../palette.js';
import { paint, type Paint, type Workshop } from '../workshop.js';

export type Point = [x: number, y: number, z: number];
export type Ramp = [underside: Paint, shade: Paint, mid: Paint, sun: Paint];

export const pigment = (hex: string) => paint(hexToRgb(hex), 0, 0, 0);
export const ramp = (a: string, b: string, c: string, d: string): Ramp => [
  pigment(a),
  pigment(b),
  pigment(c),
  pigment(d),
];
export const bark = ramp('#584058', '#96604c', '#cb8856', '#f5c07c');
export const olive = ramp('#162f32', '#2c5941', '#5b8c3e', '#acd251');
export const fern = ramp('#122f3a', '#116054', '#359964', '#90d975');
export const straw = ramp('#553637', '#995d35', '#dda545', '#ffdc82');
export const petals = ramp('#802f42', '#cb4c4a', '#fa8b61', '#ffdb99');
export const bone = pigment('#ffedc8');
export const turn = Math.PI * 2;
export const goldenAngle = Math.PI * (3 - Math.sqrt(5));

export function radial([x, y, z]: Point, angle: number, length: number, rise = 0): Point {
  return [x + length * Math.cos(angle), y + rise, z + length * Math.sin(angle)];
}

export function face(m: Workshop, a: Point, b: Point, c: Point, color: Paint) {
  m.addTriangle(a, b, c, null, null, null, color);
}

// Rings run clockwise as viewed from above. A single connected skin keeps the
// edges of a crooked limb together, including where it narrows to a spike.
export type Joint = [x: number, y: number, z: number, radius: number];
export function limb(m: Workshop, path: Joint[], colors: Ramp = bark, n = 4, cut?: Paint) {
  const [x, , z] = path[0],
    end = path[path.length - 1];
  const dx = end[0] - x,
    dz = end[2] - z;
  const yaw = Math.atan2(dx, dz);
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // Bend each section through the local tangent, without twisting the bark.
  const rings = path.map(([cx, cy, cz, r], k) => {
    const a = path[Math.max(0, k - 1)],
      b = path[Math.min(path.length - 1, k + 1)];
    const slope = Math.atan2((b[0] - a[0]) * s + (b[2] - a[2]) * c, b[1] - a[1]);
    const slopeCos = Math.cos(slope),
      slopeSin = Math.sin(slope);
    return Array.from({ length: n }, (_, i): Point => {
      const a = (turn * i) / n;
      const u = r * Math.cos(a),
        v = r * Math.sin(a);
      return [cx + c * u + s * v * slopeCos, cy - v * slopeSin, cz - s * u + c * v * slopeCos];
    });
  });
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const tint = colors[i === 0 ? 2 : i === n - 1 ? 0 : 1];
    for (let k = 1; k < rings.length; k++) {
      const low = rings[k - 1],
        high = rings[k];
      if (path[k][3] === 0) face(m, low[i], high[i], low[j], tint);
      else if (path[k - 1][3] === 0) face(m, low[i], high[i], high[j], tint);
      else m.addQuad(low[i], high[i], high[j], low[j], tint);
    }
    const rim = rings[rings.length - 1];
    if (cut) face(m, [end[0], end[1], end[2]], rim[j], rim[i], cut);
  }
}

// A folded blade has two differently painted halves, a high rib, and a
// darker reverse. The undersides remain visible at low camera angles.
export function blade(
  m: Workshop,
  base: Point,
  angle: number,
  run: number,
  rise: number,
  width: number,
  bow: number,
  colors: Ramp,
  bright = false
) {
  const tip = radial(base, angle, run, rise);
  const knee = radial(base, angle, run * 0.55, rise * 0.55 + bow);
  const edgeA = radial(knee, angle + Math.PI / 2, width);
  const edgeB = radial(knee, angle - Math.PI / 2, width);
  const rib = radial(knee, angle, -Math.sign(rise) * width * 0.3, width * 0.55);
  const left = colors[bright ? 3 : 2],
    right = colors[bright ? 2 : 1];
  face(m, base, edgeA, rib, left);
  face(m, edgeA, tip, rib, left);
  face(m, base, rib, edgeB, right);
  face(m, rib, tip, edgeB, right);
  face(m, base, edgeB, edgeA, colors[0]);
  face(m, edgeA, edgeB, tip, colors[1]);
}

export function rosette(m: Workshop, p: Point, size: number, colors: Ramp, count = 7, phase = 0) {
  for (let i = 0; i < count; i++) {
    const k = i / count;
    blade(
      m,
      p,
      i * goldenAngle + phase,
      size * (1 - k * 0.6),
      size * (0.31 + k),
      size * 0.225,
      size * 0.23,
      colors,
      i % 3 === 0
    );
  }
}

export function bud(m: Workshop, center: Point, r: number, h: number, colors: Ramp, n = 4) {
  const top = radial(center, 0, 0, h),
    base = radial(center, 0, 0, -h);
  for (let i = 0; i < n; i++) {
    const a = radial(center, (turn * i) / n, r),
      b = radial(center, (turn * (i + 1)) / n, r);
    face(m, base, a, b, colors[1]);
    face(m, top, b, a, colors[i === 0 ? 3 : 2]);
  }
}

// A five-point corolla with bent tips and a raised pollen button.
export function bloom(m: Workshop, p: Point, r: number, colors: Ramp, n = 5, heart = straw) {
  for (let i = 0; i < n; i++) {
    const a = (i * turn) / n;
    const tip = radial(p, a, r, r * (0.25 + 0.14 * (i % 2)));
    const left = radial(p, a + 2.12 / n, 0.62 * r, 0.16 * r),
      right = radial(p, a - 2.12 / n, 0.62 * r, 0.16 * r);
    face(m, p, left, tip, colors[3]);
    face(m, p, tip, right, colors[2]);
    face(m, p, right, left, colors[1]);
    face(m, left, right, tip, colors[1]);
  }
  bud(m, radial(p, 0, 0, 0.19 * r), 0.35 * r, 0.28 * r, heart);
}
