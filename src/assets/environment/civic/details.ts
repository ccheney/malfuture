import type { MeshVec3 } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  type Paint,
  paint,
  light,
  porcelain,
  steel,
  brass,
  glass,
  ink,
  iron,
  amber,
  moss,
  lime,
  leaf,
  cedar,
} from '../workshop.js';

export const vermilion = paint([0.76, 0.173, 0.104]),
  lacquer = paint([0.46, 0.08, 0.118]),
  ochre = paint([0.905, 0.469, 0.072]);
export const jade = paint([0.081, 0.486, 0.406], 0.05),
  pool = paint([0.081, 0.543, 0.643], 0.18),
  sky = paint([0.43, 0.771, 0.766], 0.17);
export const flax = paint([0.786, 0.526, 0.295]),
  coral = paint([1, 0.29, 0.25], 0.68);
export const both = [-1, 1];

export function polar(x: number, y: number, z: number, r: number, a: number, aspect = 1): MeshVec3 {
  return [x + Math.sin(a) * r, y, z + Math.cos(a) * r * aspect];
}

// A surface of revolution built from (height, radius, finish) sections. The
// profile can turn inward for a tank throat, dish reflector or roof oculus.
export function shell(
  m: Workshop,
  x: number,
  z: number,
  n: number,
  y: number,
  r: number,
  profile: [number, number, Paint][],
  aspect = 1
) {
  for (const [end, outer, finish] of profile) {
    for (let i = 0; i < n; i++) {
      const a = (i * Math.PI * 2) / n,
        b = ((i + 1) * Math.PI * 2) / n;
      m.addQuad(
        polar(x, y, z, r, a, aspect),
        polar(x, y, z, r, b, aspect),
        polar(x, end, z, outer, b, aspect),
        polar(x, end, z, outer, a, aspect),
        finish
      );
    }
    y = end;
    r = outer;
  }
}

// Facet the glass with offset courses of triangles and a fan of brass ribs.
// Keeping the edges in the mesh lets the roof read at grazing camera angles.
export function cupola(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  r: number,
  h: number,
  n: number,
  frame: Paint,
  panes: Paint[]
) {
  const rows = [0, 0.5, 0.81, 0.97],
    radii = [1, 0.89, 0.63, 0.28];
  const node = (j: number, i: number) =>
    polar(x, y + rows[j] * h, z, r * radii[j], ((i + (j % 2) * 0.5) * Math.PI * 2) / n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      const bottom = node(j, i),
        right = node(j, i + 1),
        top = node(j + 1, i),
        next = node(j + 1, i + 1);
      m.addTriangle(bottom, right, j % 2 ? next : top, null, null, null, panes[(i + j) % panes.length]);
      m.addTriangle(j % 2 ? bottom : right, next, top, null, null, null, panes[(i + j + 1) % panes.length]);
      if (i % 2 === 0) {
        const a = (i * Math.PI * 2) / n;
        const rib = (row: number) => polar(x, y + h * rows[row] + r * 0.01, z, r * radii[row] * 1.008, a);
        m.beam(rib(j), rib(j + 1), 0.041 * r, frame);
      }
    }
  }
  m.drum(x, y + h * 0.978, z, r * 0.205, h * 0.085, frame, n, r * 0.303);
  m.drum(x, y + h * 1.032, z, r * 0.123, h * 0.056, light, n, r * 0.205);
}

// Local front is +Z. Keep the live atlas just ahead of the glass, including
// oblique arena signs and the signs facing the side streets.
export function marquee(m: Workshop, x: number, y: number, z: number, w: number, h: number, neon: Paint, yaw = 0) {
  const face = new Workshop();
  face.box(0, 0, -0.077, w + 0.091, h + 0.091, 0.113, ink);
  face.plate(0, 0, -0.019, w, h, glass);
  const tall = h > w;
  for (const sign of both) {
    face.plate(
      tall ? sign * (w * 0.5 + 0.025) : 0,
      tall ? 0 : sign * (h * 0.5 + 0.025),
      -0.018,
      tall ? 0.019 : w,
      tall ? h : 0.019,
      neon
    );
  }
  for (let j = -2; j <= 2; j++) {
    const size = 0.64 - Math.abs(j) * 0.135;
    face.plate(
      tall ? 0 : j * w * 0.143,
      tall ? j * h * 0.143 : 0,
      -0.013,
      w * (tall ? size : 0.073),
      h * (tall ? 0.073 : size),
      j === 0 ? light : neon
    );
  }
  m.merge(face, x, y, z, 0, yaw);
}

// A single recessed bank of windows on the alley side. Two triangles per
// inset keep the back elevation legible without building a second wall.
export function rearWindows(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  count: number,
  glow: Paint
) {
  const inset = (u: number, front: number, width: number, height: number, mat: Paint) => {
    const left = u - width * 0.5,
      right = u + width * 0.5,
      top = y + height * 0.5,
      bottom = y - height * 0.5;
    m.addQuad([right, bottom, front], [left, bottom, front], [left, top, front], [right, top, front], mat);
  };
  inset(x, z - 0.007, w, h, ink);
  for (let j = 0; j < count; j++)
    inset(x + w * ((j + 0.5) / count - 0.5), z - 0.013, (0.835 * w) / count, h * 0.719, j % 3 === 0 ? glow : glass);
}

export function shutter(m: Workshop, x: number, y: number, z: number, w: number, h: number, glow: Paint) {
  m.box(x, y, z, w, h, 0.055, ink);
  for (let i = -2; i <= 2; i++) m.plate(x, y + i * 0.18 * h, z + 0.031, w * 0.89, 0.122 * h, i === 2 ? glow : steel);
  for (const side of both) m.box(x + side * w * 0.5, y, z, 0.054, h + 0.043, 0.088, iron);
}

export function shop(m: Workshop, x: number, y: number, z: number, w: number, cloth: Paint, glow = amber) {
  m.box(x, y + 0.247, z, w, 0.494, 0.42, cedar);
  m.box(x, y + 0.516, z + 0.024, w + 0.042, 0.058, 0.493, porcelain);
  m.plate(x, y + 0.38, z + 0.216, w * 0.91, 0.11, glow);
  for (const side of both) {
    m.box(x + side * w * 0.445, y + 0.684, z - 0.14, 0.052, 0.71, 0.052, iron);
    m.box(x + side * w * 0.226, y + 0.566, z + 0.135, w * 0.399, 0.1, 0.135, side > 0 ? moss : brass);
  }
  m.box(x, y + 1.035, z, w + 0.04, 0.067, 0.626, cloth, 0, 0, 0.2);
  for (let i = -2; i <= 2; i++) {
    const u = x + i * w * 0.197;
    m.box(u, y + 0.897, z + 0.312, w * 0.185, 0.156, 0.038, i % 2 ? porcelain : cloth);
    if (i % 2) m.box(u, y + 1.071, z, w * 0.15, 0.014, 0.624, porcelain, 0, 0, 0.2);
  }
}

export function lantern(m: Workshop, x: number, y: number, z: number, glow: Paint) {
  m.box(x, y + 0.079, z, 0.047, 0.272, 0.047, ink);
  m.drum(x, y, z, 0.078, 0.148, glow, 6, 0.093);
  m.drum(x, y + 0.085, z, 0.045, 0.034, brass, 6, 0.086);
}

export function shrub(m: Workshop, x: number, y: number, z: number, r: number, top = lime) {
  m.drum(x, y + 0.22 * r, z, r, r * 0.74, leaf, 6, 0.61 * r);
  m.drum(x, y + 0.838 * r, z, 0.45 * r, 0.54 * r, moss, 6, r);
  m.drum(x - 0.28 * r, y + 1.078 * r, z + 0.15 * r, 0.25 * r, 0.441 * r, top, 5, 0.639 * r);
}
