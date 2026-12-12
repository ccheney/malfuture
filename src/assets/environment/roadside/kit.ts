import {
  Workshop,
  type Paint,
  steel,
  brass,
  porcelain,
  iron,
  ink,
  amber,
  glass,
  blue,
  light,
  paint,
} from '../workshop.js';

export type Lots = Record<string, (m: Workshop) => void>;
export const pair = [-1, 1];
export const cherry = paint([0.74, 0.092, 0.127]),
  tangerine = paint([0.962, 0.367, 0.091]),
  petrol = paint([0.046, 0.425, 0.438]);
export const melon = paint([1, 0.31, 0.321], 0.68),
  foam = paint([0.502, 0.802, 0.831], 0.14),
  gold = paint([0.894, 0.6, 0.131]);
export const violet = paint([0.55, 0.286, 0.685]),
  orchid = paint([1, 0.419, 0.837], 0.58);

export function glazing(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  n: number,
  warm: Paint = amber
) {
  m.plate(x, y, z + 0.006, w, h, ink);
  for (let j = 0; j < n; j++) {
    const u = x + w * ((j + 0.5) / n - 0.5);
    m.plate(u, y, z + 0.012, (0.845 * w) / n, h * 0.736, j % 4 === 1 ? warm : glass);
    if (j % 4 !== 1) m.plate(u, y + 0.217 * h, z + 0.016, (0.716 * w) / n, h * 0.074, foam);
  }
}

export function awning(m: Workshop, x: number, y: number, z: number, w: number, cloth: Paint) {
  m.box(x, y, z, w, 0.066, 0.411, cloth, 0, 0, 0.28);
  for (let i = -2; i <= 2; i++) {
    const u = x + i * w * 0.199;
    if (i % 2) m.box(u, y + 0.034, z, w * 0.196, 0.016, 0.408, porcelain, 0, 0, 0.28);
    m.plate(u, y - 0.101, z + 0.211, w * 0.191, 0.133, i % 2 ? porcelain : cloth);
  }
}

export function pv(m: Workshop, x: number, y: number, z: number, w: number, d: number, slope: number) {
  const bank = new Workshop();
  bank.cells(0, 0, 0, w, d, 5);
  for (const s of pair) bank.plate(s * w * 0.471, 0.091, 0, 0.019, d * 0.966, foam, true);
  m.merge(bank, x, y, z, 0, 0, slope);
}

export function arrow(m: Workshop, x: number, y: number, z: number, w: number, tint: Paint) {
  m.box(x, y, z, w * 0.973, w * 0.148, 0.081, ink);
  m.plate(x, y, z + 0.044, w * 0.924, w * 0.082, tint);
  for (const s of pair)
    m.box(x + w * 0.359, y + s * w * 0.102, z + 0.047, w * 0.303, w * 0.09, 0.048, tint, 0, -s * 0.785);
  for (let j = 0; j < 3; j++) m.plate(x - w * (0.393 - 0.116 * j), y, z + 0.053, w * 0.044, w * 0.072, light);
}

// Miniatures on these forecourts share the approximate parked-car scale.
// All components are merged once in lot-local space.
export function cab(m: Workshop, x: number, y: number, z: number, tint: Paint, heading = 0, size = 1) {
  const body = new Workshop();
  body.box(0, 0.089, 0, 0.294, 0.122, 0.57, tint);
  body.box(0, 0.17, -0.022, 0.253, 0.103, 0.322, glass);
  body.box(0, 0.227, -0.026, 0.241, 0.033, 0.251, tint);
  body.plate(0, 0.106, 0.288, 0.25, 0.052, ink);
  for (const s of pair) {
    body.plate(s * 0.094, 0.11, 0.291, 0.047, 0.034, light);
    body.box(0, 0.066, s * 0.177, 0.309, 0.122, 0.116, iron);
  }
  m.merge(body, { pos: [x, y, z], rot: [0, heading, 0], scale: size });
}

export function cargo(m: Workshop, x: number, y: number, z: number, tint: Paint, w = 1.197) {
  m.box(x, y + 0.212, z, w, 0.424, 0.505, tint);
  for (const s of pair) m.box(x + s * w * 0.451, y + 0.216, z, 0.052, 0.446, 0.539, iron);
  for (let j = -3; j <= 3; j++) {
    const u = x + w * j * 0.111;
    m.plate(u, y + 0.171, z + 0.257, 0.031, 0.206, iron);
    m.plate(u, y + 0.427, z, 0.037, 0.421, steel, true);
  }
  m.plate(x - 0.217 * w, y + 0.326, z + 0.258, 0.3 * w, 0.069, porcelain);
  m.plate(x + 0.233 * w, y + 0.317, z + 0.258, 0.111 * w, 0.081, brass);
}

export function bench(m: Workshop, x: number, y: number, z: number, w: number, finish = blue) {
  m.box(x, y + 0.182, z, w, 0.076, 0.197, finish);
  m.box(x, y + 0.261, z - 0.087, w, 0.206, 0.062, finish, 0, 0, -0.189);
  for (const s of pair) m.box(x + w * 0.324 * s, y + 0.082, z, 0.061, 0.165, 0.14, iron);
}
