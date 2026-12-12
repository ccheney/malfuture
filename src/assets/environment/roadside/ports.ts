import {
  type Workshop,
  ink,
  iron,
  steel,
  porcelain,
  brass,
  copper,
  cedar,
  hull,
  trim,
  primary,
  secondary,
  glass,
  blue,
  amber,
  light,
  mint,
  beacon,
} from '../workshop.js';
import { shutter, shrub, lantern, pool } from '../civic/details.js';
import { type Lots, pair, cherry, petrol, gold, foam, tangerine, arrow, glazing, awning, cargo, pv } from './kit.js';

function rotorCraft(m: Workshop, y: number, x: number, z: number) {
  m.course(x, y, z, 0.453, 0.198, 0.745, 0.087, porcelain);
  m.course(x, y + 0.188, z + 0.102, 0.388, 0.137, 0.448, 0.089, glass);
  m.box(x, y + 0.083, z + 0.373, 0.279, 0.074, 0.033, mint);
  for (const s of pair) {
    m.box(x + s * 0.172, y - 0.034, z, 0.067, 0.079, 0.419, iron);
    m.box(x + s * 0.326, y + 0.143, z, 0.274, 0.057, 0.127, steel);
    m.drum(x + s * 0.442, y + 0.183, z, 0.138, 0.102, ink, 7, 0.108);
    m.box(x + s * 0.442, y + 0.272, z, 0.083, 0.063, 0.384, gold, s * 0.761);
  }
}
export const jet: Lots = {
  airCabSummit(m) {
    m.drum(0, 0.445, -0.172, 0.451, 0.548, iron, 8, 0.682);
    m.drum(0, 1.013, -0.172, 0.347, 0.628, glass, 8, 0.42);
    m.drum(0, 1.411, -0.172, 0.602, 0.225, trim, 8, 0.342);
    for (const s of pair) {
      m.beam([s * 0.326, 0.376, -0.152], [s * 0.718, 1.509, -0.155], 0.098, petrol);
      m.box(s * 0.751, 1.741, -0.34, 0.085, 0.199, 0.085, amber);
    }
    m.course(0, 1.495, -0.042, 1.711, 0.17, 1.455, 0.266, hull);
    m.drum(0, 1.682, -0.041, 0.63, 0.043, primary, 10);
    m.drum(0, 1.707, -0.041, 0.558, 0.049, iron, 10);
    rotorCraft(m, 1.787, 0, -0.052);
    m.mast(-0.69, 1.659, 0.309, 0.982);
    arrow(m, 0, 1.552, 0.699, 0.898, secondary);
    m.box(0, 0.257, 0.596, 0.792, 0.182, 0.441, steel);
    glazing(m, 0, 0.279, 0.821, 0.652, 0.128, 4);
  },
  wingCaseGarage(m) {
    m.course(0, 0.17, -0.259, 1.536, 0.851, 1.058, 0.137, steel);
    shutter(m, 0, 0.58, 0.271, 1.058, 0.711, mint);
    for (const s of pair) {
      m.box(0.399 * s, 1.139, -0.226, 0.881, 0.097, 1.329, blue, 0, -s * 0.371);
      m.box(0.399 * s, 1.143, 0.447, 0.881, 0.067, 0.063, primary, 0, -s * 0.371);
      m.box(0.709 * s, 0.588, 0.244, 0.118, 0.802, 0.201, iron);
    }
    m.box(0, 1.308, -0.209, 0.139, 0.114, 1.421, porcelain);
    rotorCraft(m, 0.242, 0, 0.464);
  },
  parcelGantry(m) {
    m.box(0, 0.523, -0.436, 1.502, 0.706, 0.751, hull);
    shutter(m, 0, 0.546, -0.054, 1.132, 0.545, secondary);
    m.cells(0, 0.878, -0.423, 1.396, 0.627, 5);
    for (const s of pair) {
      m.box(s * 0.671, 0.902, 0.301, 0.135, 1.468, 0.179, steel);
      m.box(s * 0.671, 1.427, 0.211, 0.192, 0.136, 1.213, tangerine);
      m.beam([s * 0.671, 0.911, 0.344], [s * 0.671, 1.424, 0.762], 0.062, iron);
      m.box(s * 0.671, 1.512, 0.757, 0.114, 0.115, 0.114, amber);
    }
    m.box(0, 1.59, 0.391, 1.525, 0.144, 0.27, iron);
    m.box(-0.152, 1.533, 0.396, 0.344, 0.196, 0.329, brass);
    m.box(0, 1.59, 0.531, 1.249, 0.066, 0.042, primary);
    m.box(-0.152, 1.197, 0.396, 0.042, 0.529, 0.055, ink);
    cargo(m, -0.152, 0.515, 0.396, cherry, 0.826);
    m.box(0, 0.239, 0.395, 1.085, 0.134, 0.55, steel);
  },
  tiltRotorPad(m) {
    m.course(0, 0.171, -0.32, 1.461, 0.411, 0.862, 0.111, iron);
    m.box(0, 0.623, -0.321, 1.542, 0.105, 0.925, brass);
    m.box(0, 1.032, -0.574, 1.237, 0.772, 0.433, blue);
    glazing(m, 0, 1.138, -0.355, 1.049, 0.391, 6, mint);
    m.vent(0, 1.421, -0.573, 0.711, 0.362);
    m.drum(0, 0.271, 0.313, 0.602, 0.207, steel, 8, 0.636, 0.907);
    m.drum(0, 0.385, 0.313, 0.521, 0.034, primary, 8, 0.564, 0.908);
    rotorCraft(m, 0.487, 0, 0.361);
    for (const s of pair) m.box(0.714 * s, 0.498, 0.526, 0.084, 0.644, 0.121, secondary);
  },
  bearingControlPod(m) {
    m.drum(0, 0.463, 0, 0.541, 0.589, hull, 8, 0.776);
    m.drum(0, 0.799, 0, 0.636, 0.096, copper, 8, 0.521);
    m.drum(0, 1.063, 0, 0.774, 0.451, glass, 8, 0.634);
    m.drum(0, 1.321, 0, 0.753, 0.132, porcelain, 8, 0.833);
    m.drum(0, 1.419, 0, 0.52, 0.103, primary, 8, 0.742);
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4;
      m.box(0.683 * Math.sin(a), 1.09, 0.683 * Math.cos(a), 0.051, 0.555, 0.076, trim, a, 0, 0.291);
    }
    m.mast(-0.22, 1.463, -0.175, 0.744, amber);
    m.addPrism(0.157, 1.631, 0.119, 8, 0.325, 0.098, 0.212, { ...steel, rot: [0.45, 0.691, 0] });
    m.box(0.197, 1.801, 0.193, 0.066, 0.334, 0.066, brass, 0, 0, 0.45);
    m.box(0.254, 1.969, 0.238, 0.081, 0.081, 0.081, beacon);
    shutter(m, 0, 0.468, 0.634, 0.483, 0.42, amber);
  },
};

export const coast: Lots = {
  riverLanternHouse(m) {
    for (const x of [-0.593, 0.593])
      for (const z of [-0.594, 0.394]) m.drum(x, 0.493, z, 0.084, 0.692, cedar, 6, 0.119);
    m.box(0, 0.779, -0.004, 1.609, 0.126, 1.528, copper);
    for (let j = 0; j < 2; j++) {
      const x = j ? 0.106 : -0.085,
        y = 0.838 + j * 0.531,
        w = 1.316 - 0.218 * j;
      m.box(x, y + 0.244, -0.177, w, 0.504, 1.067, j ? petrol : porcelain);
      glazing(m, x, y + 0.257, 0.358, w * 0.83, 0.354, 5, amber);
      m.box(x, y + 0.523, -0.124, w + 0.227, 0.093, 1.311, cedar);
    }
    for (const s of pair) {
      m.box(0.106 + s * 0.306, 2.086, -0.126, 0.711, 0.084, 1.323, petrol, 0, -s * 0.424);
      lantern(m, s * 0.626, 1.133, 0.535, amber);
    }
    m.box(0.106, 2.235, -0.126, 0.123, 0.101, 1.403, brass);
    m.box(0.194, 0.984, 0.736, 0.961, 0.043, 0.042, brass);
    for (const x of [-0.276, 0.651]) m.box(x, 0.908, 0.736, 0.048, 0.211, 0.052, cedar);
    for (let i = 0; i < 4; i++) m.box(-0.452, 0.279 + i * 0.129, 0.795, 0.451, 0.087, 0.133, cedar, 0, 0, 0.019);
  },
  tidalFishPens(m) {
    m.box(0, 0.216, 0.126, 1.583, 0.087, 1.347, petrol);
    for (const s of pair)
      for (const t of pair) {
        const x = s * 0.381,
          z = 0.136 + t * 0.309;
        m.box(x, 0.271, z, 0.613, 0.068, 0.513, cedar);
        m.plate(x, 0.309, z, 0.554, 0.452, pool, true);
        for (let j = -1; j <= 1; j++)
          m.plate(x + j * 0.107, 0.313, z + 0.071 * j, 0.126, 0.027, j === 0 ? light : foam, true);
      }
    for (const s of pair) {
      m.box(s * 0.781, 0.433, 0, 0.068, 0.521, 1.427, steel);
      m.box(s * 0.683, 0.665, -0.578, 0.098, 0.97, 0.091, cedar);
    }
    for (const x of [-0.739, 0.739]) m.drum(x, 0.681, 0.641, 0.061, 0.118, amber, 6);
    pv(m, -0.015, 1.216, -0.467, 1.526, 0.705, 0.119);
    m.box(0, 0.481, -0.669, 0.391, 0.629, 0.314, copper);
    m.box(0, 1.182, -0.599, 1.494, 0.101, 0.087, porcelain);
    lantern(m, 0.326, 1.012, -0.441, mint);
    m.addPipe(
      [
        [0, 0.719, -0.667],
        [0, 0.938, -0.629],
        [0, 0.939, 0.068],
        [0, 0.466, 0.068],
      ],
      0.056,
      5,
      steel
    );
  },
  netMendersBeacon(m) {
    m.drum(-0.321, 0.668, -0.251, 0.29, 1.016, porcelain, 8, 0.427);
    m.drum(-0.321, 1.172, -0.251, 0.335, 0.218, cherry, 8, 0.372);
    m.drum(-0.321, 1.343, -0.251, 0.267, 0.212, porcelain, 8, 0.288);
    m.drum(-0.321, 1.511, -0.251, 0.438, 0.144, iron, 8, 0.303);
    m.drum(-0.321, 1.727, -0.251, 0.226, 0.339, light, 8, 0.237);
    m.drum(-0.321, 1.966, -0.251, 0.107, 0.223, cherry, 8, 0.364);
    m.box(-0.321, 2.127, -0.251, 0.084, 0.163, 0.084, beacon);
    m.box(0.396, 0.547, -0.117, 0.611, 0.751, 1.149, cedar);
    glazing(m, 0.391, 0.638, 0.461, 0.526, 0.248, 3);
    m.box(0.404, 0.953, -0.112, 0.827, 0.084, 1.227, petrol, 0, -0.129);
    for (const s of pair) m.box(0.601 * s, 0.517, 0.674, 0.062, 0.694, 0.075, cedar);
    for (let j = -3; j <= 3; j++) m.box(j * 0.148, 0.619, 0.672, 0.033, 0.441, 0.035, brass, 0, -0.324);
    for (let j = 0; j < 3; j++) m.box(0, 0.43 + j * 0.196, 0.686, 1.216, 0.037, 0.04, steel);
  },
  catchAuction(m) {
    m.box(0, 0.342, -0.361, 1.506, 0.354, 0.934, blue);
    m.box(0, 0.671, -0.629, 1.483, 0.725, 0.279, porcelain);
    for (const s of pair) {
      m.box(s * 0.666, 0.815, 0.385, 0.082, 1.288, 0.076, cedar);
      m.box(s * 0.39, 1.38, -0.109, 0.872, 0.072, 1.303, petrol, 0, s * 0.258);
      m.box(s * 0.376, 0.398, 0.323, 0.648, 0.446, 0.565, steel);
      m.plate(s * 0.376, 0.626, 0.323, 0.578, 0.494, foam, true);
      for (let j = -1; j <= 1; j++)
        m.box(s * 0.376 + 0.139 * j, 0.661, 0.323, 0.081, 0.074, 0.368, j ? blue : porcelain, 0.147);
    }
    m.box(0, 1.35, 0.185, 0.092, 0.109, 1.141, brass);
    m.box(0, 1.297, 0.412, 1.413, 0.084, 0.078, iron);
    awning(m, 0, 1.242, 0.543, 1.623, blue);
    lantern(m, 0, 1.066, 0.732, mint);
    for (const s of pair) m.box(s * 0.41, 1.192, -0.625, 0.087, 0.329, 0.074, cedar);
  },
  mangroveCabana(m) {
    m.box(0, 0.334, -0.033, 1.522, 0.344, 1.141, cedar);
    m.box(0, 0.796, -0.219, 1.26, 0.618, 0.841, petrol);
    glazing(m, 0, 0.795, 0.206, 1.141, 0.459, 6, amber);
    m.drum(0, 1.279, -0.094, 0.289, 0.388, brass, 8, 0.862, 0.883);
    m.drum(0, 1.531, -0.094, 0.186, 0.24, copper, 8, 0.382);
    for (const s of pair) {
      shrub(m, s * 0.529, 0.514, 0.381, 0.277);
      lantern(m, s * 0.332, 0.933, 0.363, amber);
    }
    for (let j = 0; j < 3; j++) m.box(0, 0.227 + j * 0.105, 0.753 - j * 0.149, 0.556, 0.114, 0.157, cedar);
  },
};
