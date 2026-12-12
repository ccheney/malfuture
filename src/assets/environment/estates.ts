import { BLINK_MODE, SPIN_PART, type MeshVec3 } from '../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../models.js';
import {
  type Paint,
  type Workshop,
  install,
  paint,
  ink,
  iron,
  porcelain,
  brass,
  cedar,
  glass,
  amber,
  mint,
  light,
  leaf,
  moss,
  beacon,
} from './workshop.js';

type District = Record<string, (m: Workshop) => void>;
const marble = paint([0.96, 0.918, 0.797]),
  gold = paint([0.97, 0.621, 0.166], 0.12),
  teak = paint([0.63, 0.357, 0.196]);
const sea = paint([0.028, 0.486, 0.508], 0.09),
  pool = paint([0.065, 0.755, 0.878], 0.23),
  deep = paint([0.067, 0.164, 0.279]);
const ruby = paint([0.694, 0.081, 0.147]),
  coral = paint([1, 0.322, 0.192]),
  rose = paint([0.965, 0.385, 0.489]);
const jade = paint([0.085, 0.336, 0.271]),
  plum = paint([0.222, 0.092, 0.192]),
  pearl = paint([0.77, 0.913, 0.91]);
const shimmer = { ...mint, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const bulbs = { ...light, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const sides = [-1, 1];

// Facade detail carries around the block when lots are rotated toward the street.
function bays(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, tint = deep) {
  const back = z - d * 0.5 - 0.005;
  for (let i = -1; i <= 1; i++) {
    const lo = y - h * 0.5,
      hi = y + h * 0.5,
      c = i === 0 ? amber : tint;
    const x0 = x + w * (i * 0.208 - 0.078),
      x1 = x + w * (i * 0.208 + 0.078);
    m.addQuad([x1, lo, back], [x0, lo, back], [x0, hi, back], [x1, hi, back], c);
    for (const s of sides) {
      const edge = x + s * (w * 0.5 + 0.005),
        z0 = z + d * (i * 0.213 - 0.079),
        z1 = z + d * (i * 0.213 + 0.079);
      m.addQuad([edge, lo, z1], [edge, lo, z0], [edge, hi, z0], [edge, hi, z1], c, [s, 0, 0]);
    }
  }
}

// Long ribbon windows, recessed from the overhanging eaves. The thin inlays
// use the same mesh as their supporting wall, even on the illuminated panes.
function salon(
  m: Workshop,
  x: number,
  y: number,
  z: number,
  w: number,
  h: number,
  d: number,
  roof = marble,
  wall = glass
) {
  m.box(x, y + (h - 0.13) * 0.5, z, w, h - 0.13, d, wall);
  bays(m, x, y + h * 0.46, z, w, h * 0.58, d, wall === deep ? sea : deep);
  m.box(x, y + h - 0.065, z, w + 0.13, 0.13, d + 0.14, roof);
  const front = z + d * 0.5;
  for (let j = -2; j <= 2; j++)
    m.plate(x + w * j * 0.183, y + h * 0.46, front + 0.005, w * 0.155, h * 0.62, j === 1 ? amber : deep);
  for (const s of sides) m.box(x + s * w * 0.475, y + h * 0.45, front, 0.044, h * 0.9, 0.082, brass);
  m.plate(x, y + h - 0.105, front + 0.074, w * 0.74, 0.031, light);
}

function infinityPool(m: Workshop, x: number, y: number, z: number, w: number, d: number) {
  m.box(x, y + 0.066, z, w, 0.132, d, marble);
  m.box(x, y + 0.129, z + 0.027, w - 0.102, 0.054, d - 0.041, pool);
  m.plate(x, y + 0.14, z + d * 0.5 + 0.009, w - 0.133, 0.035, shimmer);
  for (let i = 0; i < 4; i++)
    m.plate(
      x + w * (0.29 - i * 0.16),
      y + 0.16,
      z + d * (i % 2 ? 0.14 : -0.13),
      w * (0.07 + 0.024 * i),
      0.019,
      i % 2 ? mint : pearl,
      true
    );
}

function parasol(m: Workshop, x: number, y: number, z: number, c: Paint, r = 0.24) {
  m.box(x, y + r * 0.835, z, 0.027, r * 1.67, 0.027, brass);
  const tip: MeshVec3 = [x, y + 1.88 * r, z];
  const edge = (j: number): MeshVec3 => [
    x + r * Math.sin((j * Math.PI) / 4),
    y + 1.44 * r,
    z + r * Math.cos((j * Math.PI) / 4),
  ];
  for (let i = 0; i < 8; i++) m.addTriangle(tip, edge(i), edge(i + 1), null, null, null, i % 2 ? marble : c);
  m.drum(x, y + r * 1.9, z, 0.022, 0.057, gold, 5);
}

function cabana(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, shade: Paint) {
  for (const s of sides)
    for (const t of sides) m.box(x + s * w * 0.445, y + h * 0.5, z + t * d * 0.43, 0.049, h, 0.049, teak);
  for (let j = -3; j <= 3; j++) m.box(x + (w * j) / 7, y + h, z, w * 0.126, 0.055, d, j % 2 ? shade : marble);
  m.box(x, y + 0.095, z, w * 0.74, 0.146, d * 0.6, shade);
  m.box(x, y + 0.203, z - d * 0.196, w * 0.68, 0.112, d * 0.206, marble);
}

function cypress(m: Workshop, x: number, y: number, z: number, h: number) {
  m.drum(x, y + h * 0.128, z, 0.105, h * 0.256, porcelain, 6, 0.082);
  m.drum(x, y + h * 0.391, z, 0.14, h * 0.324, leaf, 6, 0.091);
  m.drum(x, y + h * 0.776, z, 0.023, h * 0.448, moss, 6, 0.14);
}

function helipad(m: Workshop, x: number, y: number, z: number, r: number) {
  m.drum(x, y + 0.077, z, r, 0.154, deep, 12, r * 0.77);
  m.drum(x, y + 0.154, z, r * 0.971, 0.032, gold, 12);
  m.drum(x, y + 0.175, z, r * 0.843, 0.022, ink, 12);
  for (const s of sides) {
    m.plate(x + s * r * 0.32, y + 0.19, z, r * 0.157, r * 0.95, marble, true);
    for (const t of sides) m.box(x + s * r * 0.665, y + 0.189, z + t * r * 0.665, 0.062, 0.067, 0.062, beacon);
  }
  m.plate(x, y + 0.19, z, r * 0.5, r * 0.168, marble, true);
}

// Cascading duplexes hung off a narrow elevator core leave the upper decks
// open to the sky. Each roof is composed for the high RTS camera.
const heights: District = {
  estateCrownPool(m) {
    m.foot(2.29, 2.23);
    m.course(0, 0.17, 0, 1.87, 0.632, 1.76, 0.21, deep);
    m.box(0, 0.429, 0.899, 1.18, 0.49, 0.081, teak);
    for (const s of sides) {
      m.plate(0.17 * s, 0.429, 0.944, 0.311, 0.458, amber);
      cypress(m, s * 0.818, 0.17, 0.881, 0.942);
    }
    m.box(-0.48, 3.11, -0.39, 0.743, 5.85, 0.936, marble);
    for (let j = 0; j < 5; j++) {
      const x = j % 2 ? 0.195 : -0.095,
        y = 0.802 + j * 0.95;
      m.course(x, y, 0, 1.844, 0.175, 1.919, 0.174, marble);
      m.course(x, y + 0.175, -0.095, 1.542, 0.775, 1.337, 0.195, glass);
      for (let i = -2; i <= 2; i++)
        m.plate(x + i * 0.208, y + 0.526, 0.578, 0.157, 0.54, (i + j) % 3 === 0 ? amber : deep);
      m.box(x, y + 0.27, 0.885, 1.438, 0.153, 0.091, j % 2 ? sea : gold);
      m.box(x, y + 0.354, 0.885, 1.457, 0.028, 0.094, light);
    }
    m.box(-0.878, 3.351, -0.39, 0.089, 5.204, 0.42, brass);
    m.box(-0.925, 3.355, -0.39, 0.038, 4.952, 0.074, light);
    m.course(0, 5.552, 0, 2.226, 0.192, 2.117, 0.234, marble);
    salon(m, -0.248, 5.744, -0.515, 1.363, 0.666, 0.789, teak);
    infinityPool(m, -0.207, 5.744, 0.562, 1.533, 0.815);
    parasol(m, 0.773, 5.744, 0.41, coral, 0.288);
    m.box(-0.25, 6.43, -0.51, 1.401, 0.071, 0.83, gold);
    for (let i = 0; i < 6; i++) m.box(-0.83 + 0.229 * i, 6.51, -0.51, 0.153, 0.085, 0.766, teak, 0, 0.22);
    m.box(-0.25, 6.47, -0.086, 1.32, 0.028, 0.031, light);
  },
  estateJetSet(m) {
    m.foot(2.07, 2.03);
    m.drum(0, 1.875, 0, 0.497, 3.41, deep, 10, 0.802);
    for (let j = 0; j < 4; j++) {
      const y = 0.757 + j * 0.84,
        r = 0.927 - 0.066 * j;
      m.drum(0, y, 0, r, 0.149, marble, 12, r - 0.135);
      m.drum(0, y + 0.093, 0, r * 0.97, 0.044, j % 2 ? gold : sea, 12);
    }
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3,
        dx = Math.cos(a),
        dz = Math.sin(a);
      m.beam([dx * 0.836, 0.181, dz * 0.836], [dx * 0.492, 3.587, dz * 0.492], 0.087, brass);
    }
    helipad(m, 0, 3.587, 0, 0.958);
    m.box(0, 0.526, 0.777, 0.869, 0.642, 0.283, teak);
    for (const s of sides) m.plate(0.152 * s, 0.465, 0.922, 0.253, 0.498, amber);
    m.box(0, 0.865, 0.78, 1.074, 0.073, 0.509, marble);
  },
  estateSkyGrove(m) {
    m.foot(2.035, 2.01);
    for (let i = 0; i < 4; i++) {
      const y = 0.17 + i * 0.813;
      salon(m, ((i % 2) - 0.5) * 0.34, y, -0.12, 1.451, 0.813, 1.364, i === 2 ? teak : marble);
      m.box(0, y + 0.058, 0.754, 1.856, 0.115, 0.398, porcelain);
      m.planter(((i % 2) - 0.5) * 1.147, y + 0.116, 0.774, 0.673, 0.277);
    }
    m.box(0.785, 1.86, -0.449, 0.322, 3.389, 0.783, teak);
    for (let j = 0; j < 3; j++) m.box(0.967, 1.956, -0.706 + j * 0.25, 0.069, 3.176, 0.092, brass);
    cabana(m, 0.222, 3.422, -0.135, 0.792, 0.671, 0.788, sea);
    for (const z of [-0.623, 0.047]) cypress(m, -0.431, 3.422, z, 0.926);
  },
  estateGlassManor(m) {
    m.foot(2.075, 2.036);
    salon(m, 0, 0.17, -0.318, 1.768, 0.805, 1.086);
    salon(m, -0.277, 0.975, -0.163, 1.146, 0.813, 1.403, teak);
    for (let j = 0; j < 5; j++) m.box(-0.814, 1.113, -0.704 + j * 0.27, 0.128, 1.876, 0.067, marble);
    cabana(m, 0.602, 0.975, -0.306, 0.556, 0.534, 0.927, coral);
    infinityPool(m, 0.084, 0.17, 0.599, 1.453, 0.601);
    m.planter(-0.245, 1.788, 0.356, 0.894, 0.268);
    m.cells(-0.228, 1.788, -0.289, 0.852, 0.707);
  },
  estatePearlVilla(m) {
    m.foot(2.02, 2);
    for (const s of sides) {
      const x = 0.451 * s,
        y = s > 0 ? 1.92 : 1.295;
      m.drum(x, 0.17 + y * 0.5, -0.278, 0.424, y, sea, 10, 0.362, 1.435);
      for (let i = 1; i <= 3; i++) m.drum(x, 0.17 + (y * i) / 3, -0.278, 0.531, 0.123, marble, 10, 0.441, 1.305);
      m.drum(x, y + 0.32, -0.278, 0.269, 0.184, brass, 10, 0.407, 1.408);
      m.drum(x, y + 0.424, -0.278, 0.146, 0.045, glass, 10, 0.268, 1.408);
    }
    infinityPool(m, -0.126, 0.17, 0.677, 1.439, 0.508);
    parasol(m, 0.684, 0.17, 0.568, ruby);
    m.box(0, 0.691, 0.286, 0.8, 1.032, 0.235, deep);
    m.box(0, 1.216, 0.337, 1.137, 0.097, 0.464, marble);
    for (const s of sides) m.plate(0.149 * s, 0.53, 0.407, 0.266, 0.69, amber);
  },
  estateGardenSuite(m) {
    m.foot(1.935, 1.867);
    salon(m, -0.24, 0.17, -0.326, 1.159, 0.837, 0.91, teak);
    cabana(m, 0.612, 0.17, -0.256, 0.525, 0.736, 0.981, jade);
    m.planter(-0.213, 1.007, -0.521, 0.919, 0.32);
    infinityPool(m, 0.25, 0.17, 0.577, 1.049, 0.47);
    for (const z of [0.357, 0.655]) cypress(m, -0.686, 0.17, z, z + 0.43);
    for (let i = 0; i < 4; i++) m.plate(-0.382, 0.174, 0.186 + i * 0.191, 0.228, 0.131, marble, true);
  },
};

// A cut-out wet berth within the plinth keeps the boat, wake and pilings
// together even on landlocked canal lots. The quay is at y = .28.
function quay(m: Workshop, sail: boolean) {
  m.foot(2.048, 2.03);
  m.plate(0, 0.173, 0.574, 1.862, 0.778, sea, true);
  m.box(0, 0.225, -0.365, 1.939, 0.11, 1.176, teak);
  for (let j = -5; j <= 5; j++) m.plate(j * 0.167, 0.283, -0.361, 0.009, 1.156, cedar, true);
  for (const s of sides) {
    const x = s * 0.849;
    m.box(x, 0.226, 0.532, 0.225, 0.108, 0.834, teak);
    for (const z of [0.29, 0.862]) {
      m.drum(x, 0.297, z, 0.055, 0.216, deep, 6);
      m.drum(x, 0.412, z, 0.066, 0.043, light, 6);
    }
    m.plate(0.581 * s, 0.177, 0.809, 0.245, 0.028, mint, true);
  }
  m.drum(0, 0.249, 0.589, 0.677, 0.148, marble, 8, 0.512, 0.321);
  m.drum(0, 0.326, 0.589, 0.564, 0.02, teak, 8, 0.602, 0.303);
  m.box(-0.042, 0.391, 0.589, 0.62, 0.113, 0.253, deep);
  m.box(-0.073, 0.471, 0.589, 0.522, 0.063, 0.28, marble);
  if (sail) {
    m.box(0.041, 0.913, 0.589, 0.026, 1.082, 0.033, brass);
    for (const s of sides) {
      const a: MeshVec3 = [0.041, 0.537, 0.589],
        b: MeshVec3 = [s * 0.577, 0.547, 0.589],
        c: MeshVec3 = [0.041, s === 1 ? 1.203 : 1.424, 0.589];
      for (const nz of sides) m.addTriangle(a, b, c, null, null, null, s === 1 ? coral : marble, [0, 0, nz]);
    }
  } else {
    m.box(-0.248, 0.586, 0.592, 0.034, 0.185, 0.04, brass);
    m.box(-0.248, 0.684, 0.592, 0.195, 0.048, 0.055, light);
  }
}

const riviera: District = {
  estateRegatta(m) {
    quay(m, false);
    // A curved bow rising to the mast. Each floor shares a stern line.
    const stern = -0.815;
    for (let i = 0; i < 7; i++) {
      const y = 0.28 + i * 0.661,
        w = 1.723 - 0.025 * i * i,
        d = 1.102 - i * 0.051;
      const x = stern + w * 0.5;
      m.course(x, y, -0.331, w, 0.554, d, 0.129, i % 2 ? sea : glass);
      m.course(x, y + 0.554, -0.331, w + 0.153, 0.107, d + 0.156, 0.145, marble);
      for (let j = 1; j < 6; j++)
        m.plate(stern + (w * j) / 6, y + 0.265, -0.328 + d * 0.5, 0.053, 0.433, j === 2 ? amber : deep);
      if (i > 0) m.beam([stern + w + 0.025 * (2 * i - 1), y, -0.331], [stern + w, y + 0.661, -0.331], 0.136, marble);
    }
    m.box(stern, 2.969, -0.281, 0.128, 5.638, 0.124, gold);
    m.box(stern, 5.828, -0.28, 0.108, 0.123, 0.115, beacon);
    m.beam([stern, 5.64, -0.28], [1.051, 0.281, -0.292], 0.05, brass);
    m.beam([stern, 5.64, -0.28], [0.924, 0.281, 0.317], 0.045, marble);
    for (let i = 0; i < 3; i++) m.box(-0.565, 5.531 - i * 0.139, -0.284, 0.432, 0.075, 0.058, i === 1 ? marble : ruby);
  },
  estateYachtClub(m) {
    quay(m, true);
    for (let i = 0; i < 3; i++)
      salon(m, 0.091 * i, 0.28 + i * 0.781, -0.375, 1.666 - i * 0.235, 0.781, 0.952, marble, i % 2 ? sea : deep);
    m.drum(-0.627, 1.795, -0.344, 0.312, 3.03, marble, 10, 0.292);
    m.drum(-0.627, 3.356, -0.344, 0.345, 0.186, sea, 10);
    m.drum(-0.627, 3.531, -0.344, 0.053, 0.171, coral, 10, 0.412);
    m.box(-0.627, 3.785, -0.344, 0.027, 0.43, 0.027, gold);
    m.box(-0.472, 3.891, -0.344, 0.298, 0.116, 0.026, ruby);
    parasol(m, 0.5, 2.623, -0.476, coral, 0.321);
  },
  estateLighthouse(m) {
    quay(m, false);
    salon(m, 0, 0.28, -0.352, 1.746, 0.775, 0.898, deep);
    let y = 1.055;
    for (let j = 0; j < 5; j++) {
      const r = 0.531 - j * 0.054;
      m.drum(-0.267, y + 0.211, -0.388, r - 0.054, 0.422, j % 2 ? ruby : marble, 10, r);
      y += 0.422;
    }
    m.drum(-0.267, y + 0.08, -0.388, 0.492, 0.16, deep, 10, 0.284);
    m.drum(-0.267, y + 0.384, -0.388, 0.253, 0.448, glass, 10);
    const start = m.vertexCount;
    m.box(-0.267, y + 0.389, -0.388, 0.703, 0.212, 0.244, brass);
    for (const s of sides) m.box(-0.267 + s * 0.355, y + 0.389, -0.388, 0.047, 0.187, 0.214, light);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, -0.267, -0.388);
    m.drum(-0.267, y + 0.714, -0.388, 0.088, 0.216, ruby, 10, 0.414);
    m.drum(-0.267, y + 0.901, -0.388, 0.032, 0.164, brass, 6, 0.072);
    m.box(-0.267, y + 0.994, -0.388, 0.067, 0.088, 0.067, beacon);
    cabana(m, 0.576, 1.055, -0.402, 0.587, 0.521, 0.677, sea);
  },
  estateCanalVilla(m) {
    quay(m, false);
    salon(m, 0, 0.28, -0.346, 1.667, 0.741, 0.94, teak);
    salon(m, -0.28, 1.021, -0.346, 1.021, 0.74, 0.94, marble, sea);
    for (const s of sides) m.box(-0.28 + s * 0.289, 1.862, -0.346, 0.679, 0.093, 1.16, coral, 0, -s * 0.449);
    m.box(-0.28, 2.015, -0.346, 0.092, 0.091, 1.192, marble);
    parasol(m, 0.569, 1.021, -0.539, sea, 0.333);
    m.planter(0.585, 1.021, -0.015, 0.578, 0.187);
  },
  estateSunDeck(m) {
    quay(m, true);
    m.drum(-0.53, 0.988, -0.372, 0.322, 1.416, sea, 10, 0.432, 1.217);
    m.drum(-0.53, 1.729, -0.372, 0.449, 0.116, marble, 10, 0.349, 1.184);
    parasol(m, -0.52, 1.787, -0.356, ruby, 0.313);
    salon(m, 0.346, 0.28, -0.339, 0.949, 0.68, 0.976);
    infinityPool(m, 0.341, 0.96, -0.556, 0.949, 0.473);
    parasol(m, 0.445, 0.96, -0.042, coral, 0.244);
  },
  estateBoatHouse(m) {
    quay(m, false);
    salon(m, -0.374, 0.28, -0.367, 0.922, 0.802, 0.921, teak, sea);
    for (const s of sides) m.box(-0.374 + s * 0.261, 1.198, -0.371, 0.651, 0.095, 1.128, deep, 0, -s * 0.518);
    m.box(-0.374, 1.36, -0.371, 0.083, 0.097, 1.134, brass);
    cabana(m, 0.541, 0.28, -0.336, 0.718, 0.751, 1.071, coral);
    m.box(0.187, 0.794, 0.146, 0.058, 1.022, 0.05, brass);
    m.box(0.336, 1.217, 0.146, 0.275, 0.115, 0.029, ruby);
  },
};

// Open rings around the moon gates and the aquarium windows. Each sector
// has an inner wall so the opening survives oblique views and backface culling.
function ring(m: Workshop, x: number, y: number, z: number, r: number, rim: number, depth: number, c: Paint, n = 12) {
  const at = (j: number, radius: number, d: number): MeshVec3 => [
    x + radius * Math.cos((j * Math.PI * 2) / n),
    y + radius * Math.sin((j * Math.PI * 2) / n),
    z + d * depth * 0.5,
  ];
  for (let j = 0; j < n; j++) {
    const a = at(j, r, 1),
      b = at(j + 1, r, 1),
      u = at(j, r - rim, 1),
      v = at(j + 1, r - rim, 1);
    const p = at(j, r, -1),
      q = at(j + 1, r, -1),
      h = at(j, r - rim, -1),
      k = at(j + 1, r - rim, -1);
    m.addQuad(a, b, v, u, c);
    m.addQuad(q, p, h, k, c);
    m.addQuad(a, p, q, b, c);
    m.addQuad(h, u, v, k, c);
  }
}

function marquee(m: Workshop, w: number, z: number) {
  m.box(0, 0.483, z, w * 0.856, 0.626, 0.171, ink);
  for (let j = -2; j <= 2; j++) m.plate(w * j * 0.148, 0.475, z + 0.089, w * 0.128, 0.504, j === 0 ? amber : ruby);
  m.course(0, 0.794, z, w, 0.215, 0.566, 0.105, ruby);
  m.box(0, 1.012, z, w + 0.042, 0.058, 0.571, gold);
  for (let i = -6; i <= 6; i++) m.plate(w * i * 0.065, 0.903, z + 0.286, 0.051, 0.053, bulbs);
  m.plate(0, 0.174, z + 0.17, w * 0.491, 0.461, ruby, true);
  for (const s of sides) m.plate(s * w * 0.206, 0.178, z + 0.175, 0.021, 0.449, gold, true);
}

function sunburst(m: Workshop, y: number, z: number, r: number) {
  for (let j = -5; j <= 5; j++) {
    const a = j * 0.272;
    m.beam([0, y, z], [Math.sin(a) * r, y + Math.cos(a) * r, z], 0.052, j % 2 ? gold : light);
  }
  m.addPrism(0, y, z + 0.041, 12, r * 0.373, r * 0.43, 0.125, { ...gold, axis: 'z' });
  m.addPrism(0, y, z + 0.125, 12, r * 0.286, r * 0.267, 0.057, { ...ruby, axis: 'z' });
}

function cupola(m: Workshop, x: number, y: number, z: number, r: number, c: Paint) {
  m.drum(x, y + 0.118 * r, z, r, 0.236 * r, gold, 10);
  m.drum(x, y + 0.459 * r, z, r * 0.737, 0.446 * r, c, 10, r * 0.961);
  m.drum(x, y + 0.817 * r, z, r * 0.171, 0.27 * r, c, 10, r * 0.737);
  m.drum(x, y + 1.024 * r, z, r * 0.098, 0.144 * r, gold, 8, r * 0.208);
  m.drum(x, y + 1.174 * r, z, r * 0.081, 0.156 * r, light, 6, r * 0.107);
}

const opera: District = {
  estateGrandOpera(m) {
    m.foot(2.348, 2.321);
    m.course(0, 0.17, -0.194, 2.138, 1.242, 1.732, 0.293, plum);
    bays(m, 0, 0.804, -0.194, 2.138, 0.834, 1.732, brass);
    m.course(0, 1.411, -0.194, 2.19, 0.169, 1.823, 0.305, gold);
    m.drum(0, 2.454, -0.199, 0.937, 1.748, ruby, 12, 0.862);
    m.drum(0, 3.39, -0.199, 0.993, 0.127, gold, 12);
    cupola(m, 0, 3.454, -0.199, 0.909, plum);
    // Stepped organ pipes silhouette the entrance, framing the domed hall.
    for (const s of sides) {
      for (let j = 0; j < 3; j++) {
        const x = s * (0.604 + 0.182 * j),
          y = 3.367 - 0.458 * j,
          z = 0.623 - 0.093 * j;
        m.box(x, 0.085 + y * 0.5, z, 0.16, y - 0.17, 0.293, brass);
        m.plate(x, 0.31 + y * 0.472, z + 0.15, 0.079, y - 0.846, plum);
        m.box(x, y, z, 0.191, 0.089, 0.327, light);
      }
      m.box(s * 0.868, 1.748, -0.754, 0.258, 3.156, 0.277, plum);
      m.drum(s * 0.868, 3.435, -0.754, 0.042, 0.218, gold, 8, 0.225);
    }
    m.box(0, 1.651, 0.746, 1.214, 1.712, 0.251, ruby);
    sunburst(m, 1.688, 0.902, 0.794);
    marquee(m, 1.582, 0.797);
  },
  estateStarTheatre(m) {
    m.foot(2.079, 2.003);
    m.course(0, 0.17, -0.166, 1.868, 1.839, 1.378, 0.271, deep);
    for (const y of [0.712, 1.543]) bays(m, 0, y, -0.166, 1.868, 0.616, 1.378, brass);
    for (let i = 0; i < 3; i++) {
      m.course(0, 2.009 + i * 0.289, -0.16, 1.946 - i * 0.324, 0.235, 1.512 - i * 0.226, 0.266, plum);
      m.course(0, 2.244 + i * 0.289, -0.16, 1.962 - i * 0.324, 0.054, 1.53 - i * 0.226, 0.27, gold);
    }
    m.box(0, 2.277, 0.362, 0.739, 2.558, 0.461, ruby);
    for (const s of sides) {
      m.box(s * 0.395, 2.082, 0.47, 0.091, 2.428, 0.285, gold);
      m.box(s * 0.473, 2.041, 0.47, 0.056, 1.947, 0.259, light);
    }
    m.addPrism(0, 3.186, 0.47, 12, 0.582, 0.582, 0.393, { ...deep, axis: 'z' });
    ring(m, 0, 3.186, 0.674, 0.606, 0.053, 0.114, gold);
    const point = (j: number): MeshVec3 => {
      const a = j * Math.PI * 0.2,
        r = j % 2 ? 0.204 : 0.471;
      return [Math.sin(a) * r, 3.186 + Math.cos(a) * r, 0.666];
    };
    for (let j = 0; j < 10; j++) {
      m.addTriangle([0, 3.186, 0.811], point(j + 1), point(j), null, null, null, j % 2 ? gold : light);
    }
    for (let j = -2; j <= 2; j++) m.plate(j * 0.121, 1.85, 0.598, 0.035, 1.46 - 0.211 * Math.abs(j), brass);
    marquee(m, 1.594, 0.623);
  },
  estateBrassArcade(m) {
    m.foot(2.034, 1.934);
    salon(m, 0, 0.17, -0.179, 1.789, 1.115, 1.315, gold, plum);
    m.box(0, 1.949, -0.234, 1.646, 1.343, 0.999, ruby);
    bays(m, 0, 1.972, -0.234, 1.646, 0.901, 0.999, brass);
    for (let j = -3; j <= 3; j++) {
      const h = 3.537 - 0.107 * j * j,
        x = 0.256 * j;
      m.box(x, h * 0.5 + 0.085, 0.416, 0.202, h - 0.17, 0.33, brass);
      m.plate(x, h * 0.5 + 0.186, 0.586, 0.092, h - 0.672, deep);
      m.box(x, h, 0.414, 0.224, 0.129, 0.381, gold);
      m.box(x, h + 0.121, 0.414, 0.107, 0.118, 0.199, light);
    }
    cupola(m, 0, 2.615, -0.264, 0.548, jade);
    marquee(m, 1.619, 0.641);
  },
  estateRubyGallery(m) {
    m.foot(2, 1.974);
    m.course(0, 0.17, -0.132, 1.78, 1.1, 1.485, 0.314, marble);
    bays(m, 0, 0.746, -0.132, 1.78, 0.839, 1.485, plum);
    m.course(0, 1.27, -0.132, 1.891, 0.108, 1.589, 0.319, gold);
    m.drum(0, 1.628, -0.132, 0.697, 0.5, plum, 8, 0.735);
    cupola(m, 0, 1.878, -0.132, 0.481, ruby);
    for (const s of sides)
      for (const x of [0.571, 0.779]) {
        m.box(s * x, 0.751, 0.566, 0.124, 1.162, 0.19, brass);
        m.box(s * x, 0.76, 0.68, 0.06, 0.872, 0.05, ruby);
      }
    m.box(0, 0.558, 0.638, 0.909, 0.773, 0.134, plum);
    for (const s of sides) m.plate(0.162 * s, 0.507, 0.709, 0.276, 0.56, amber);
    sunburst(m, 0.911, 0.73, 0.432);
  },
  estateRecital(m) {
    m.foot(1.945, 1.968);
    for (let i = 0; i < 3; i++) {
      const z = 0.292 - i * 0.449,
        h = 1.394 + i * 0.286;
      m.box(0, h * 0.5 + 0.085, z, 1.665, h - 0.17, 0.447, plum);
      for (const s of sides) {
        m.box(s * 0.443, h + 0.099, z, 0.979, 0.127, 0.484, i === 1 ? ruby : gold, 0, -s * 0.302);
        m.box(s * 0.776, h * 0.5 + 0.085, z, 0.147, h - 0.17, 0.432, brass);
        m.box(s * 0.851, h * 0.5 + 0.085, z, 0.014, h - 0.53, 0.252, ruby);
      }
    }
    sunburst(m, 1, 0.557, 0.632);
    bays(m, 0, 0.986, -0.606, 1.665, 1.104, 0.447, brass);
    marquee(m, 1.362, 0.637);
  },
  estateBandstand(m) {
    m.foot(1.912, 1.812);
    m.drum(0, 0.269, 0, 0.773, 0.198, plum, 10, 0.854);
    m.drum(0, 0.388, 0, 0.784, 0.04, gold, 10);
    for (let i = 0; i < 8; i++) {
      const x = Math.cos((i * Math.PI) / 4) * 0.627,
        z = Math.sin((i * Math.PI) / 4) * 0.627;
      m.drum(x, 0.792, z, 0.04, 0.768, brass, 5);
      m.drum(x, 1.111, z, 0.097, 0.116, amber, 5);
    }
    m.drum(0, 1.213, 0, 0.823, 0.078, gold, 10);
    m.drum(0, 1.388, 0, 0.226, 0.272, ruby, 10, 0.831);
    m.drum(0, 1.594, 0, 0.068, 0.14, light, 6, 0.189);
    for (let j = 0; j < 2; j++) m.box(0, 0.319 - j * 0.074, 0.759 + j * 0.091, 0.638, 0.084, 0.161, porcelain);
  },
};

// The roof profile bends upward at every corner. Split the eaves at each
// midpoint to keep the broad, flat facets distinct from their gold lip.
function tileRoof(m: Workshop, x: number, y: number, z: number, w: number, d: number, c = jade) {
  const at = (i: number, k: number, h: number): MeshVec3 => {
    const a = (i * Math.PI) / 4;
    return [
      x + k * w * 0.5 * Math.round(Math.cos(a)),
      y + (h + (i % 2 ? 0.065 * k : 0)) * w,
      z + k * d * 0.5 * Math.round(Math.sin(a)),
    ];
  };
  for (let i = 0; i < 8; i++) {
    const a = at(i, 1, 0),
      b = at(i + 1, 1, 0),
      u = at(i, 0.63, 0.084),
      v = at(i + 1, 0.63, 0.084);
    m.addQuad(a, u, v, b, c, [0, 1, 0]);
    m.addQuad(u, at(i, 0.243, 0.227), at(i + 1, 0.243, 0.227), v, c, [0, 1, 0]);
    m.addQuad(at(i, 1, -0.035), a, b, at(i + 1, 1, -0.035), brass);
  }
  m.box(x, y + w * 0.222, z, w * 0.289, w * 0.052, d * 0.287, cedar);
}

function grove(m: Workshop, x: number, y: number, z: number, h: number, autumn = false) {
  const bark = cedar,
    bloom = autumn ? coral : moss;
  const point = (dx: number, dy: number, dz: number): MeshVec3 => [x + dx * h, y + dy * h, z + dz * h];
  m.beam(point(0, 0, 0), point(-0.094, 0.389, 0), h * 0.088, bark);
  m.beam(point(-0.094, 0.37, 0), point(0.063, 0.923, -0.061), h * 0.067, bark);
  for (const s of sides) {
    const end = point(s * 0.216, 0.64 + s * 0.1, s * 0.046);
    m.beam(point(-0.057, 0.4 + s * 0.101, 0), end, h * 0.046, bark);
    m.drum(end[0], end[1], end[2], 0.114 * h, 0.164 * h, s > 0 ? bloom : autumn ? ruby : leaf, 6, h * 0.214, 0.812);
  }
  m.drum(x + 0.063 * h, y + 0.92 * h, z - 0.061 * h, 0.134 * h, 0.16 * h, bloom, 6, 0.233 * h, 0.85);
}

function pond(m: Workshop, x: number, z: number, w: number, d: number) {
  m.course(x, 0.17, z, w, 0.055, d, 0.132, ink);
  m.course(x, 0.225, z, w - 0.062, 0.019, d - 0.062, 0.132, sea);
  for (let i = -1; i <= 1; i++) {
    m.drum(x + w * i * 0.29, 0.256, z + (i === 0 ? 0.19 : -0.19) * d, 0.096, 0.032, i === 0 ? moss : jade, 6);
    m.drum(
      x + w * (i - 0.101) * 0.228,
      0.25,
      z + (i === 0 ? -0.14 : 0.171) * d,
      0.038,
      0.016,
      i ? coral : marble,
      5,
      0.074,
      0.53
    );
  }
}

function teaRoom(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, roof = jade) {
  m.box(x, y + h * 0.5, z, w, h, d, cedar);
  bays(m, x, y + h * 0.5, z, w, h * 0.631, d, marble);
  const front = z + d * 0.5;
  for (let j = -2; j <= 2; j++) {
    m.plate(x + w * j * 0.178, y + h * 0.494, front + 0.004, w * 0.147, h * 0.718, j === 0 ? glass : amber);
    m.plate(x + w * j * 0.178, y + h * 0.591, front + 0.009, w * 0.154, 0.041, cedar);
  }
  for (const s of sides) {
    m.box(x + s * w * 0.473, y + h * 0.5, front, 0.056, h, 0.067, ruby);
    m.drum(x + s * w * 0.555, y + h * 0.726, front + 0.053, 0.089, 0.214, light, 6);
    m.drum(x + s * w * 0.555, y + h * 0.91, front + 0.053, 0.023, h * 0.234, brass, 5);
  }
  tileRoof(m, x, y + h, z, w * 1.258, d * 1.232, roof);
}

const zen: District = {
  estateMoonGate(m) {
    m.foot(2.244, 2.19);
    teaRoom(m, 0, 0.17, -0.196, 1.696, 0.893, 1.351);
    m.box(0, 1.683, -0.167, 1.424, 1.227, 1.043, ruby);
    for (const s of sides) {
      m.box(s * 0.467, 1.944, 0.346, 0.162, 0.631, 0.078, brass);
      m.box(s * 0.175, 1.944, 0.346, 0.321, 0.59, 0.096, glass);
    }
    tileRoof(m, 0, 2.294, -0.156, 1.926, 1.657, ink);
    m.box(0, 2.778, -0.167, 1.087, 0.278, 0.845, cedar);
    m.box(0, 2.942, -0.167, 1.629, 0.106, 0.946, gold);
    ring(m, 0, 3.851, -0.167, 1.037, 0.182, 0.34, ruby, 16);
    ring(m, 0, 3.851, 0.014, 0.911, 0.041, 0.049, light, 16);
    m.drum(0, 4.411, -0.167, 0.034, 0.335, brass, 6);
    m.drum(0, 4.169, -0.167, 0.168, 0.217, amber, 8, 0.236);
    m.drum(0, 3.978, -0.167, 0.06, 0.175, ruby, 5);
    grove(m, -0.744, 0.17, 0.725, 0.862, true);
    pond(m, 0.311, 0.765, 1.041, 0.426);
  },
  estateTeaSpire(m) {
    m.foot(2.012, 1.967);
    m.box(0, 1.857, -0.201, 0.659, 3.374, 0.668, cedar);
    for (let i = 0; i < 3; i++)
      teaRoom(
        m,
        0,
        0.17 + i * 1.081,
        -0.201,
        1.547 - i * 0.236,
        0.873 - i * 0.037,
        1.163 - i * 0.086,
        i === 1 ? ink : jade
      );
    for (let j = 0; j < 3; j++) m.drum(0, 3.574 + j * 0.129, -0.201, 0.071, 0.114, gold, 6, 0.204 - j * 0.026);
    m.drum(0, 4.006, -0.201, 0.016, 0.289, gold, 6, 0.074);
    grove(m, 0.611, 0.17, 0.618, 0.879);
    pond(m, -0.302, 0.692, 0.988, 0.446);
  },
  estateLanternCourt(m) {
    m.foot(2.024, 1.953);
    m.drum(0, 0.45, -0.096, 0.674, 0.56, ink, 8, 0.825);
    for (let j = 0; j < 3; j++) {
      const y = 0.73 + j * 0.761,
        r = 0.682 - j * 0.057;
      m.drum(0, y + 0.304, -0.096, r, 0.608, j === 1 ? coral : amber, 8, r - 0.09);
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4;
        m.beam(
          [Math.cos(a) * (r - 0.09), y, Math.sin(a) * (r - 0.09) - 0.096],
          [Math.cos(a) * r, y + 0.61, Math.sin(a) * r - 0.096],
          0.05,
          cedar
        );
      }
      m.drum(0, y + 0.689, -0.096, r + 0.102, 0.161, ink, 8, r + 0.12);
    }
    tileRoof(m, 0, 3.013, -0.096, 1.594, 1.489, ruby);
    m.drum(0, 3.499, -0.096, 0.045, 0.253, gold, 6, 0.131);
    for (const s of sides) grove(m, 0.643 * s, 0.17, 0.676, 0.711, s === 1);
  },
  estateMapleLodge(m) {
    m.foot(1.967, 1.96);
    teaRoom(m, -0.207, 0.17, -0.228, 1.203, 0.779, 1.084, ink);
    teaRoom(m, -0.293, 1.165, -0.316, 0.834, 0.635, 0.893, ruby);
    m.box(-0.293, 1.087, -0.316, 0.698, 0.199, 0.701, cedar);
    grove(m, 0.594, 0.17, 0.135, 0.991, true);
    pond(m, -0.193, 0.656, 1.356, 0.491);
  },
  estateKoiCourt(m) {
    m.foot(2.034, 2.058);
    teaRoom(m, 0, 0.17, -0.565, 1.573, 0.872, 0.668);
    pond(m, 0, 0.426, 1.773, 0.949);
    grove(m, -0.556, 0.17, -0.073, 0.977, true);
    ring(m, 0.159, 1.056, 0.79, 0.884, 0.107, 0.209, cedar);
    for (const s of sides) m.box(0.159 + s * 0.578, 0.398, 0.79, 0.183, 0.349, 0.314, porcelain);
    for (let i = 0; i < 4; i++) m.box(0.159, 0.29 + 0.033 * Math.sin(i), 0.094 + i * 0.216, 0.481, 0.085, 0.19, teak);
  },
  estateBonsai(m) {
    m.foot(1.924, 1.866);
    m.course(0, 0.17, 0, 1.718, 0.172, 1.573, 0.184, marble);
    m.plate(0, 0.345, 0, 1.458, 1.307, moss, true);
    m.drum(0.491, 0.42, -0.35, 0.092, 0.156, iron, 5, 0.181, 0.714);
    grove(m, -0.211, 0.342, -0.247, 1.273);
    grove(m, 0.414, 0.342, 0.134, 0.732, true);
    for (let j = 0; j < 5; j++)
      m.drum(-0.539 + j * 0.267, 0.373, 0.444 + Math.sin(j) * 0.111, 0.101, 0.066, porcelain, 6, 0.144, 0.726);
    for (const s of sides) {
      m.box(0.68 * s, 0.566, -0.597, 0.106, 0.503, 0.109, cedar);
      m.box(0.68 * s, 0.87, -0.597, 0.164, 0.238, 0.166, light);
      m.drum(0.68 * s, 1.029, -0.597, 0.035, 0.139, jade, 4, 0.224);
    }
  },
};

// Submerged support collars, glass pressure domes and pearl-white ribs.
function bubble(m: Workshop, x: number, y: number, z: number, r: number, c = pool) {
  const band = (lo: number, hi: number, a: number, b: number, mat: Paint) => {
    m.drum(x, y + (hi + lo) * r * 0.5, z, b * r, (hi - lo) * r, mat, 10, a * r);
  };
  band(0, 0.39, 0.495, 0.913, pearl);
  band(0.39, 0.53, 0.913, 1, deep);
  band(0.53, 0.618, 1, 1.011, mint);
  band(0.618, 1.051, 1, 0.862, c);
  band(1.051, 1.349, 0.862, 0.481, sea);
  band(1.349, 1.418, 0.481, 0.236, pearl);
}

function porthole(m: Workshop, x: number, y: number, z: number, r: number) {
  m.addPrism(x, y, z, 10, r, r, 0.092, { ...pearl, axis: 'z' });
  m.addPrism(x, y, z + 0.058, 10, r * 0.671, r * 0.756, 0.042, { ...deep, axis: 'z' });
  m.addPrism(x, y, z + 0.094, 10, r * 0.456, r * 0.582, 0.051, { ...pool, axis: 'z' });
}

function reefBed(m: Workshop) {
  m.foot(2.03, 2.014);
  m.course(0, 0.17, 0, 1.903, 0.034, 1.898, 0.269, sea);
  for (let j = -2; j <= 2; j++)
    m.plate(j * 0.281, 0.21, 0.792 + Math.sin(j) * 0.08, 0.162, 0.019, j % 2 ? mint : pool, true);
}

const reef: District = {
  estateNautilus(m) {
    reefBed(m);
    m.drum(0, 0.665, 0, 0.562, 0.923, deep, 10, 0.946);
    for (let j = 0; j < 3; j++) {
      const y = 1.127 + 0.758 * j,
        r = 0.753 - 0.063 * j;
      m.drum(0, y + 0.267, 0, r, 0.534, sea, 10, r - 0.223);
      m.drum(0, y + 0.578, 0, r + 0.088, 0.088, shimmer, 10);
      m.drum(0, y + 0.69, 0, r + 0.132, 0.136, pearl, 10, r + 0.054);
    }
    for (const s of sides) {
      m.beam([s * 0.863, 0.204, 0.17], [s * 0.535, 3.483, 0.07], 0.163, pearl);
      m.beam([s * 0.894, 0.256, 0.18], [s * 0.594, 3.453, 0.08], 0.085, coral);
    }
    // Chambered shell. A continuous pale spiral runs out from the aperture.
    const coil = (j: number): MeshVec3 => {
      const a = 0.477 * j,
        r = 0.125 + 0.047 * j;
      return [r * Math.sin(a), 4.183 + r * Math.cos(a), 0.46];
    };
    m.addPrism(0, 4.183, 0.019, 16, 0.984, 0.748, 0.849, { ...deep, axis: 'z' });
    for (let j = 0; j < 19; j++) {
      const a = coil(j),
        b = coil(j + 1);
      m.beam(a, b, 0.077 + j * 0.009, j % 3 === 1 ? coral : pearl);
    }
    porthole(m, 0, 4.183, 0.547, 0.218);
    porthole(m, 0, 0.685, 0.773, 0.374);
  },
  estateBubbleTower(m) {
    reefBed(m);
    m.drum(0, 1.935, -0.264, 0.189, 3.462, pearl, 8, 0.493);
    for (let j = 0; j < 3; j++) {
      const x = j % 2 ? 0.451 : -0.451,
        y = 0.371 + j * 0.925;
      m.drum(x, y, 0.052, 0.37, 0.149, deep, 8, 0.197);
      bubble(m, x, y + 0.074, 0.052, 0.566, j % 2 ? sea : pool);
      m.beam([0, y - 0.079, -0.178], [x, y + 0.187, 0.042], 0.222, brass);
    }
    bubble(m, 0, 3.112, -0.239, 0.696);
    m.drum(0, 4.133, -0.239, 0.089, 0.106, beacon, 8);
    for (const s of sides) m.beam([s * 0.652, 0.204, 0.79], [0, 0.834, -0.231], 0.138, deep);
  },
  estateAnemone(m) {
    reefBed(m);
    m.drum(0, 1.117, 0, 0.331, 1.826, glass, 10, 0.657);
    m.drum(0, 2.275, 0, 0.823, 0.49, pearl, 10, 0.331);
    m.drum(0, 2.617, 0, 0.811, 0.194, deep, 10, 0.856);
    bubble(m, 0, 2.714, 0, 0.756, sea);
    for (let j = 0; j < 9; j++) {
      const a = (j * Math.PI * 2) / 9;
      const point = (r: number, y: number): MeshVec3 => [Math.cos(a) * r, y, Math.sin(a) * r];
      const top = point(0.927, 2.865 + (j % 3) * 0.326);
      m.beam(point(0.86, 0.207), point(0.437, 1.73), 0.136, coral);
      m.beam(point(0.437, 1.73), top, 0.12, j % 2 ? rose : coral);
      m.drum(top[0], top[1], top[2], 0.077, 0.216, shimmer, 6, 0.115);
    }
  },
  estateTideLab(m) {
    reefBed(m);
    m.drum(0, 0.525, -0.264, 0.807, 0.642, pearl, 10, 0.677, 0.83);
    m.drum(0, 0.97, -0.264, 0.818, 0.248, deep, 10, 0.836, 0.83);
    bubble(m, 0, 1.094, -0.264, 0.697);
    for (const s of sides) {
      m.box(0.552 * s, 0.668, 0.341, 0.356, 0.928, 0.529, teak);
      porthole(m, 0.552 * s, 0.699, 0.618, 0.201);
      m.drum(0.552 * s, 1.22, 0.342, 0.115, 0.179, brass, 6, 0.18);
      m.drum(0.552 * s, 1.382, 0.342, 0.075, 0.145, mint, 6);
    }
    for (let i = 0; i < 4; i++) m.box(0, 0.522 - i * 0.079, 0.406 + i * 0.138, 0.682, 0.083, 0.164, pearl);
  },
  estateShellHouse(m) {
    reefBed(m);
    m.drum(0, 0.724, -0.081, 0.805, 1.04, deep, 12, 0.617, 0.888);
    m.drum(0, 1.292, -0.081, 0.916, 0.098, mint, 12, 0.804, 0.861);
    for (let j = -3; j <= 3; j++) {
      const x = 0.254 * j,
        h = 2.246 - 0.069 * j * j;
      m.addPrism(x, (h + 1.134) * 0.5, -0.104, 6, 0.089, 0.197, h - 1.134, {
        ...(j % 2 ? rose : pearl),
        aspectZ: 3.77,
        topOffsetZ: -0.274,
        capBottom: false,
      });
      m.beam([x, 1.241, 0.611], [x, h, -0.104], 0.049, coral);
    }
    porthole(m, 0, 0.76, 0.593, 0.446);
    for (const s of sides) m.box(s * 0.672, 0.472, 0.466, 0.099, 0.536, 0.12, brass);
  },
  estatePearlDiver(m) {
    reefBed(m);
    m.drum(-0.217, 0.407, -0.206, 0.704, 0.406, deep, 10, 0.567);
    bubble(m, -0.217, 0.61, -0.206, 0.669);
    m.box(0.548, 0.453, 0.245, 0.639, 0.113, 1.308, teak);
    for (let j = 0; j < 7; j++) m.plate(0.547, 0.512, -0.274 + 0.174 * j, 0.617, 0.015, cedar, true);
    for (const s of sides) {
      m.drum(0.548 + s * 0.235, 0.446, 0.778, 0.06, 0.487, brass, 6);
      m.drum(0.548 + s * 0.235, 0.75, 0.778, 0.068, 0.143, light, 6);
    }
    parasol(m, 0.646, 0.51, -0.215, coral, 0.274);
    porthole(m, -0.237, 0.714, 0.313, 0.251);
  },
};

// Insertion order is the placement contract for each district – landmark,
// two mid-rises, two low houses and a small building for the outer lots.
const districts = { heights, riviera, opera, zen, reef };
export const estates: Record<string, string[]> = Object.fromEntries(
  Object.entries(districts).map(([name, buildings]) => [name, Object.keys(buildings)])
);
export function buildEstates(models: ModelMap<CpuMesh>): void {
  for (const buildings of Object.values(districts)) {
    for (const [id, build] of Object.entries(buildings)) install(models, id, build);
  }
}
