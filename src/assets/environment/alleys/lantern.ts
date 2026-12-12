import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
  cedar,
  copper,
  glass,
  ink,
  light,
  paint,
  porcelain,
  type Paint,
  type Workshop,
} from '../workshop.js';
import { cinnabar, jade, strand, foldingDoors, rearWindows } from './details.js';

const lacquer = paint([0.386, 0.043, 0.061]),
  glaze = paint([0.054, 0.265, 0.274], 0, 0, 0.31);
const scarlet = paint([1, 0.095, 0.038], 0.71),
  honey = paint([1, 0.43, 0.062], 0.69);

// The long faces and the hips share corner vertices at every height. The
// valley in the eaves and the lifted corner tiles survive the overhead view.
function tiledRoof(m: Workshop, y: number, w: number, d: number, rise: number, z = 0, gold = false, covered = false) {
  const length = w * 0.5,
    depth = d * 0.5;
  const tile = gold ? copper : glaze,
    high = gold ? brass : jade;
  for (const s of [-1, 1])
    for (const hip of [false, true]) {
      function edge(t: number, ring: number): MeshVec3 {
        const a = length * [1, 0.67, 0.39][ring],
          b = depth * [1, 0.59, 0.062][ring];
        const tip = Math.max(0, Math.abs(t) - 0.5) * 2;
        const h = y + rise * ([0, 0.24, 1][ring] + tip * [0.325, 0.095, 0][ring]);
        return [a * (hip ? s : t), h, z + b * (hip ? t : s)];
      }
      const n = hip || covered ? 4 : 6;
      for (let i = 0; i < n; i++) {
        const u = (2 * i) / n - 1,
          v = (2 * (i + 1)) / n - 1;
        const a = edge(u, 0),
          b = edge(v, 0);
        const panel = i % 2 === 0 ? tile : high;
        m.addQuad(a, b, edge(v, 1), edge(u, 1), panel, [0, 1, 0]);
        m.addQuad(edge(u, 1), edge(v, 1), edge(v, 2), edge(u, 2), panel, [0, 1, 0]);
        m.addQuad(a, b, [b[0], b[1] - 0.069, b[2]], [a[0], a[1] - 0.069, a[2]], brass, hip ? [s, 0, 0] : [0, 0, s]);
      }
    }
  if (covered) return;
  m.box(0, y + rise, z, w * 0.414, 0.096, d * 0.1, lacquer);
  for (const s of [-1, 1]) m.beam([s * w * 0.17, y + rise, z], [s * w * 0.25, y + rise + 0.095, z], 0.069, brass);
}

function lantern(m: Workshop, x: number, y: number, z: number, r: number, color: Paint) {
  m.box(x, y - 1.85 * r, z, 0.47 * r, 3.8 * r, 0.47 * r, brass);
  m.addPrism(x, y - 0.98 * r, z, 6, r, 0.49 * r, 1.02 * r, { ...color, capTop: false });
  m.drum(x, y - 2.075 * r, z, 0.58 * r, 1.17 * r, color, 6, r);
}

function lamps(m: Workshop, y: number, z: number, w: number, count = 5) {
  for (const s of [-1, 1])
    m.addPipe(
      [
        [s * w * 0.5, y, z],
        [s * w * 0.418, y + 0.106, z - 0.165],
      ],
      0.017,
      3,
      { ...lacquer, cap: false }
    );
  strand(m, y, z, w, count, 0.149, (x, top, i) => lantern(m, x, top, z, 0.092, i % 2 ? honey : scarlet));
}

function hall(m: Workshop, y: number, w: number, h: number, d: number, wall: Paint, z = 0) {
  m.box(0, y + h * 0.5, z, w, h, d, wall);
  rearWindows(m, 0, y + h * 0.513, z - d * 0.5, w * 0.706, h * 0.41, 4);
  const face = z + d * 0.5;
  foldingDoors(m, 0, y + h * 0.46, face + 0.006, w * 0.84, h * 0.74, 5, lacquer);
  for (const s of [-1, 1]) {
    m.box(s * w * 0.45, y + h * 0.5, face, 0.087, h, 0.139, cinnabar);
    m.box(s * w * 0.5, y + h * 0.49, z, 0.043, h * 0.6, d * 0.73, glaze);
    for (const k of [-1, 0, 1]) {
      const x = s * (w * 0.5 + 0.026),
        cy = y + h * 0.49,
        cz = z + d * 0.22 * k;
      const a = h * 0.237,
        b = d * 0.085;
      m.addQuad(
        [x, cy - a, cz - b],
        [x, cy + a, cz - b],
        [x, cy + a, cz + b],
        [x, cy - a, cz + b],
        k === 0 ? glass : amber,
        [s, 0, 0]
      );
    }
  }
  m.box(0, y + h - 0.071, z, w + 0.154, 0.135, d + 0.167, lacquer);
}

function pagoda(m: Workshop) {
  m.foot(2.17, 2.07);
  for (let level = 0; level < 3; level++) {
    const y = 0.17 + level * 1.52,
      w = 1.69 - level * 0.33,
      h = level === 2 ? 1.11 : 1.34;
    hall(m, y, w, h, w * 0.89, level === 1 ? porcelain : cinnabar);
    tiledRoof(m, y + h, w + 0.66, w + 0.54, level === 2 ? 0.673 : 0.47, 0, false, level !== 2);
  }
  lamps(m, 1.481, 0.968, 1.78, 3);
  m.drum(0, 5.067, 0, 0.092, 0.165, brass, 7, 0.154);
  m.drum(0, 5.42, 0, 0.018, 0.564, brass, 6, 0.087);
}

function teaHouse(m: Workshop) {
  m.foot(1.968, 1.91);
  hall(m, 0.17, 1.68, 1.36, 1.29, porcelain, -0.097);
  tiledRoof(m, 1.53, 2.062, 1.982, 0.37, 0, false, true);
  hall(m, 1.62, 1.273, 1.39, 1.182, cinnabar);
  tiledRoof(m, 3.01, 2.035, 1.899, 0.58, 0, true);
  m.box(0, 1.89, 0.684, 1.72, 0.098, 0.407, cedar);
  for (let k = -3; k <= 3; k++) m.box(k * 0.26, 2.048, 0.862, 0.045, 0.346, 0.056, cinnabar);
  m.box(0, 2.219, 0.856, 1.677, 0.061, 0.081, brass);
  lamps(m, 1.46, 0.855, 1.69);
}

function glassShop(m: Workshop) {
  m.foot(1.97, 1.92);
  for (let j = 0; j < 3; j++) {
    const y = 0.17 + j * 0.951;
    hall(m, y, 1.567, 0.951, 1.433, j === 1 ? jade : glaze, -0.09);
    m.box(0, y + 0.794, -0.09, 1.75, 0.054, 1.62, brass);
  }
  tiledRoof(m, 3.031, 2.073, 1.895, 0.427, -0.048);
  m.box(0.64, 2.284, 0.79, 0.091, 1.34, 0.332, lacquer);
  m.box(0.49, 2.834, 0.962, 0.51, 0.088, 0.106, brass);
  const start = m.vertexCount;
  lantern(m, 0.363, 2.855, 0.946, 0.151, scarlet);
  m.markSpinRange(start, SPIN_PART.PENDULUM, 0.363, 2.855);
  lamps(m, 0.977, 0.709, 1.69, 4);
}

function noodleBar(m: Workshop) {
  m.foot(1.904, 1.87);
  hall(m, 0.17, 1.58, 1.185, 1.28, porcelain, -0.124);
  tiledRoof(m, 1.355, 2.053, 1.882, 0.496, 0, true);
  lamps(m, 1.275, 0.816, 1.706);
  m.box(0, 0.373, 0.696, 1.41, 0.415, 0.236, lacquer);
  m.box(0, 0.601, 0.714, 1.52, 0.06, 0.307, cedar);
  for (const x of [-0.53, -0.18, 0.18, 0.53]) {
    m.drum(x, 0.684, 0.735, 0.108, 0.106, porcelain, 7, 0.062);
    m.drum(x, 0.739, 0.735, 0.09, 0.009, amber, 7);
    m.box(x - 0.023, 0.801, 0.725, 0.016, 0.202, 0.018, cedar, 0, -0.38);
  }
}

function moonGarden(m: Workshop) {
  m.foot(1.947, 1.94);
  const r = 0.548,
    y = 0.746,
    z = 0.56;
  // Fan out each quarter-circle into a square frame. The grove behind
  // the opening remains visible through a real tunnel in the garden wall.
  const at = (i: number, outer: boolean, offset: number): MeshVec3 => {
    const t = (i * Math.PI) / 8,
      c = Math.cos(t),
      s = Math.sin(t);
    const k = outer ? 0.607 / Math.max(Math.abs(c), Math.abs(s)) : r;
    return [k * c, y + k * s, z + offset];
  };
  for (let i = 0; i < 16; i++) {
    const a = at(i, false, 0.11),
      b = at(i + 1, false, 0.11);
    m.addQuad(a, at(i, true, 0.11), at(i + 1, true, 0.11), b, porcelain);
    m.addQuad(at(i, false, -0.11), at(i + 1, false, -0.11), at(i + 1, true, -0.11), at(i, true, -0.11), porcelain);
    m.addQuad(a, b, at(i + 1, false, -0.11), at(i, false, -0.11), cinnabar);
  }
  for (const s of [-1, 1]) {
    m.box(s * 0.757, y, z, 0.3, 1.214, 0.22, porcelain);
    m.box(s * 0.82, y, z + 0.143, 0.064, 1.23, 0.091, lacquer);
    m.box(s * 0.88, 0.472, -0.162, 0.077, 0.643, 1.346, porcelain);
    m.box(s * 0.88, 0.79, -0.162, 0.144, 0.071, 1.39, glaze);
    const start = m.vertexCount;
    lantern(m, s * 0.815, 1.34, 0.856, 0.127, scarlet);
    m.markSpinRange(start, SPIN_PART.PENDULUM, s * 0.815, 1.34);
  }
  tiledRoof(m, 1.37, 2.038, 0.877, 0.21, z);
  m.planter(0, 0.17, -0.59, 1.632, 0.487);
  m.beam([-0.121, 0.342, -0.572], [0.207, 1.354, -0.445], 0.145, cedar);
  for (let i = 0; i < 4; i++)
    m.drum(
      (i % 2 ? -0.276 : 0.265) + i * 0.052,
      0.931 + i * 0.296,
      -0.526,
      0.24,
      0.34,
      i === 3 ? light : jade,
      7,
      0.457,
      0.71
    );
}

function paifang(m: Workshop) {
  m.foot(1.943, 1.74);
  for (const s of [-1, 1]) {
    const x = s * 0.658;
    m.box(x, 0.296, 0.097, 0.406, 0.251, 0.615, ink);
    m.drum(x, 0.8, 0.097, 0.117, 1.067, cinnabar, 8, 0.141);
    for (const h of [0.46, 1.024, 1.283]) m.drum(x, h, 0.097, 0.156, 0.075, brass, 8);
    m.beam([x, 0.86, 0.09], [s * 0.368, 1.215, 0.09], 0.103, lacquer);
    m.planter(s * 0.645, 0.17, -0.594, 0.479, 0.296);
  }
  m.box(0, 1.243, 0.073, 1.836, 0.176, 0.419, lacquer);
  m.box(0, 1.214, 0.311, 0.637, 0.258, 0.053, glaze);
  m.plate(0, 1.214, 0.345, 0.487, 0.048, brass);
  tiledRoof(m, 1.332, 2.044, 1.12, 0.22, 0.073);
  lamps(m, 1.297, 0.539, 1.717);
}

export const lanternRow = {
  alleyGoldenPagoda: pagoda,
  alleyTeaHouse: teaHouse,
  alleyJadeGlass: glassShop,
  alleyNoodleBar: noodleBar,
  alleyMoonGarden: moonGarden,
  alleyPaifang: paifang,
};
