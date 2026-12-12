import {
  Workshop,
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
import { shutter, lantern } from '../civic/details.js';
import {
  type Lots,
  pair,
  cherry,
  petrol,
  gold,
  melon,
  foam,
  tangerine,
  arrow,
  glazing,
  bench,
  cab,
  cargo,
} from './kit.js';

export const drive: Lots = {
  cometMotorLodge(m) {
    for (let j = 0; j < 3; j++) {
      const y = 0.172 + j * 0.548;
      m.course(-0.146, y, -0.305, 1.327, 0.513, 1.016, 0.116, j === 1 ? petrol : porcelain);
      glazing(m, -0.147, y + 0.26, 0.204, 1.092, 0.337, 5, j === 1 ? mint : amber);
      m.box(-0.146, y + 0.514, -0.217, 1.413, 0.086, 1.262, cherry);
      m.box(-0.14, y + 0.511, 0.418, 1.345, 0.038, 0.044, melon);
    }
    m.box(0.663, 1.365, 0.363, 0.187, 2.413, 0.222, iron, 0, -0.069);
    for (let j = 0; j < 5; j++)
      m.box(0.652 + j * 0.031, 1.263 + j * 0.241, 0.486, 0.188, 0.121, 0.047, j % 2 ? light : primary);
    m.addCylinder(0.751, 2.508, 0.366, 0.172, 0.172, 0.147, 8, { ...melon, axis: 'z' });
    m.box(0.463, 2.439, 0.331, 0.564, 0.083, 0.054, brass);
    arrow(m, 0.147, 2.431, 0.397, 0.885, amber);
    m.vent(-0.378, 1.832, -0.343, 0.611, 0.511);
    cab(m, -0.366, 0.17, 0.668, cherry, 1.568);
  },
  orbitGrill(m) {
    m.drum(0, 0.427, -0.049, 0.755, 0.511, petrol, 12, 0.692, 0.826);
    m.drum(0, 0.793, -0.049, 0.777, 0.309, glass, 12, 0.746, 0.826);
    m.drum(0, 1.011, -0.049, 0.904, 0.164, porcelain, 12, 0.782, 0.826);
    m.drum(0, 1.109, -0.049, 0.882, 0.071, melon, 12, 0.908, 0.826);
    m.drum(0, 1.251, -0.049, 0.344, 0.235, steel, 12, 0.883, 0.826);
    m.drum(0, 1.396, -0.049, 0.212, 0.079, primary, 10, 0.304);
    for (let j = 0; j < 12; j++) {
      const a = (j * Math.PI) / 6;
      m.box(Math.sin(a) * 0.734, 0.812, -0.049 + Math.cos(a) * 0.605, 0.055, 0.348, 0.072, brass, a);
    }
    for (const side of pair) bench(m, side * 0.39, 0.17, 0.74, 0.49, cherry);
    m.mast(0, 1.435, -0.048, 0.559, amber);
  },
  skylineDriveIn(m) {
    m.box(0, 1.122, -0.678, 1.758, 1.042, 0.153, iron);
    m.plate(0, 1.135, -0.598, 1.604, 0.881, glass);
    m.addCylinder(0.255, 1.244, -0.591, 0.266, 0.266, 0.017, 12, { ...melon, axis: 'z' });
    for (let j = -5; j <= 5; j++) {
      const h = 0.109 + (((j + 5) * 7) % 5) * 0.073,
        x = j * 0.145;
      m.plate(x, 0.703 + h * 0.5, -0.578, 0.139, h, ink);
      m.plate(x, 0.714 + h * 0.633, -0.57, 0.06, 0.028, amber);
    }
    for (const s of pair) {
      m.box(s * 0.565, 0.489, -0.681, 0.113, 0.653, 0.199, steel);
      m.beam([s * 0.562, 0.166, -0.198], [s * 0.562, 0.751, -0.644], 0.058, iron);
      m.plate(s * 0.292, 0.176, 0.268, 0.041, 1.144, brass, true);
    }
    for (let i = -1; i <= 1; i++)
      cab(m, i * 0.546, 0.17, 0.379, [gold, blue, cherry][i + 1], Math.PI - 0.084 * i, 1.204);
    m.box(0, 1.679, -0.686, 1.779, 0.091, 0.214, cherry);
  },
  sodaRocketStand(m) {
    m.course(0, 0.17, -0.137, 1.388, 0.834, 1.093, 0.182, cherry);
    glazing(m, 0, 0.734, 0.411, 0.962, 0.416, 4, amber);
    m.box(0, 0.49, 0.498, 1.191, 0.065, 0.22, porcelain);
    m.box(0, 1.023, -0.015, 1.598, 0.147, 1.511, petrol);
    m.box(0, 1.036, 0.745, 1.394, 0.058, 0.04, mint);
    for (const side of pair) {
      m.box(0.661 * side, 0.623, 0.423, 0.068, 0.914, 0.067, brass);
      lantern(m, 0.517 * side, 0.834, 0.574, amber);
    }
    m.drum(0, 1.395, -0.114, 0.385, 0.611, cherry, 10, 0.264);
    m.drum(0, 1.417, -0.114, 0.366, 0.195, porcelain, 10, 0.328);
    m.drum(0, 1.736, -0.114, 0.396, 0.085, porcelain, 10, 0.412);
    m.box(0.088, 1.941, -0.078, 0.076, 0.481, 0.078, melon, 0, -0.346);
    for (const x of [-0.405, 0, 0.405]) {
      m.drum(x, 0.256, 0.681, 0.039, 0.184, iron, 5, 0.074);
      m.drum(x, 0.378, 0.681, 0.109, 0.067, gold, 6);
    }
  },
  bubbleWash(m) {
    for (const s of pair) {
      m.box(s * 0.66, 0.719, 0, 0.216, 1.111, 1.482, hull);
      m.box(s * 0.624, 0.697, 0.764, 0.084, 0.901, 0.058, primary);
      m.drum(s * 0.38, 0.632, 0.131, 0.188, 0.884, petrol, 7, 0.206);
      for (let j = 0; j < 3; j++) m.drum(s * 0.38, 0.39 + j * 0.24, 0.131, 0.202, 0.084, foam, 7, 0.206);
      m.plate(s * 0.222, 0.176, 0, 0.066, 1.731, light, true);
    }
    m.course(0, 1.153, 0, 1.665, 0.252, 1.61, 0.154, trim);
    for (let j = -2; j <= 2; j++) m.box(0, 1.504, j * 0.264, 1.362, 0.094, 0.212, blue, 0, 0, 0.374);
    arrow(m, 0, 1.295, 0.849, 0.969, primary);
  },
};

export const haul: Lots = {
  convoyRepairArch(m) {
    for (const x of [-0.641, 0.641]) {
      m.box(x, 0.954, 0, 0.251, 1.563, 1.344, hull);
      m.box(x, 1.081, 0.689, 0.146, 1.232, 0.084, tangerine);
      m.beam([x, 0.916, 0.692], [x * 0.601, 1.964, 0.549], 0.097, steel);
      m.box(0.573 * Math.sign(x), 2.166, -0.05, 0.117, 0.243, 1.376, gold);
    }
    for (const z of [-0.643, 0.528]) {
      m.box(0, 1.911, z, 1.611, 0.229, 0.212, iron);
      for (let j = -3; j <= 3; j++) m.box(j * 0.193, 1.917, z + 0.111, 0.091, 0.171, 0.028, gold, 0, -0.387);
    }
    m.box(0, 2.223, 0.121, 1.372, 0.117, 0.37, steel);
    m.box(0, 1.845, 0.121, 0.057, 0.729, 0.054, ink);
    m.drum(0, 1.488, 0.121, 0.152, 0.123, copper, 6, 0.237);
    m.box(0, 0.226, 0, 0.868, 0.103, 1.632, iron);
    cab(m, 0, 0.279, 0.201, cherry, 0.051, 2.02);
    m.mast(-0.541, 2.29, -0.509, 0.553, beacon);
  },
  freightSleeperHouse(m) {
    for (const z of [-0.354, 0.334]) cargo(m, 0, 0.176, z, z < 0 ? cherry : petrol, 1.427);
    const loft = new Workshop();
    cargo(loft, 0, 0, 0, tangerine, 1.441);
    glazing(loft, 0, 0.243, 0.26, 0.993, 0.271, 5);
    m.merge(loft, -0.329, 0.625, 0, 0, -Math.PI * 0.5);
    m.box(0.34, 0.71, 0, 0.589, 0.063, 1.27, cedar);
    for (let j = 0; j < 4; j++) m.box(0.329, 0.82 + j * 0.113, -0.493 + j * 0.053, 0.372, 0.104, 0.138, steel);
    m.cells(-0.331, 1.074, 0, 0.61, 1.374, 3);
    m.mast(-0.461, 1.15, -0.541, 0.699);
    glazing(m, 0, 0.437, 0.597, 0.835, 0.213, 4);
  },
  axleServiceBay(m) {
    m.box(0, 0.652, -0.542, 1.473, 0.964, 0.529, iron);
    shutter(m, 0, 0.667, -0.264, 0.985, 0.773, amber);
    m.box(0, 1.182, -0.406, 1.575, 0.133, 0.928, trim, 0, 0, -0.109);
    m.vent(0.302, 1.237, -0.446, 0.622, 0.403);
    for (const s of pair) {
      m.box(s * 0.543, 0.646, 0.31, 0.114, 0.972, 0.159, tangerine);
      m.box(s * 0.383, 0.637, 0.31, 0.349, 0.117, 0.546, iron);
      m.box(s * 0.544, 1.114, 0.309, 0.121, 0.083, 0.178, amber);
    }
    m.box(0, 0.196, 0.295, 0.768, 0.061, 1.182, iron);
    for (let j = -3; j <= 3; j++) m.plate(0, 0.23, 0.288 + j * 0.158, 0.666, 0.067, steel, true);
    for (const side of pair) {
      m.box(0.687 * side, 0.291, 0.672, 0.104, 0.26, 0.131, iron);
      m.box(0.687 * side, 0.447, 0.672, 0.115, 0.091, 0.139, brass);
    }
    cab(m, 0, 0.697, 0.344, blue, 0, 1.616);
    m.box(0, 1.262, 0.059, 1.466, 0.065, 0.057, primary);
  },
  salvagePeddler(m) {
    m.box(-0.32, 0.553, -0.22, 0.872, 0.764, 1.103, cedar);
    glazing(m, -0.319, 0.73, 0.333, 0.687, 0.302, 3);
    m.box(-0.339, 1.014, -0.077, 1.022, 0.103, 1.451, copper, 0, 0.116);
    m.box(-0.321, 0.54, 0.493, 0.968, 0.115, 0.359, steel);
    for (let i = 0; i < 3; i++)
      m.addCylinder(-0.647 + i * 0.301, 0.683, 0.48, 0.094, 0.094, 0.193, 6, { ...(i % 2 ? gold : iron), axis: 'z' });
    for (let i = 0; i < 4; i++) {
      m.drum(0.469, 0.277 + i * 0.179, -0.349, 0.238, 0.137, ink);
      m.drum(0.469, 0.353 + i * 0.179, -0.349, 0.223, 0.048, steel);
    }
    cargo(m, 0.499, 0.183, 0.421, blue, 0.647);
    m.mast(-0.548, 1.003, -0.377, 0.711, amber);
  },
  weighbridgeShack(m) {
    m.box(-0.478, 0.588, -0.126, 0.675, 0.842, 1.231, steel);
    m.box(-0.472, 0.788, -0.122, 0.726, 0.327, 1.282, glass);
    glazing(m, -0.472, 0.788, 0.521, 0.586, 0.259, 3, primary);
    m.box(-0.479, 1.067, -0.133, 0.797, 0.229, 1.415, gold);
    m.vent(-0.479, 1.186, -0.297, 0.478, 0.743);
    m.box(0.397, 0.243, 0, 0.743, 0.152, 1.666, iron);
    for (let j = -3; j <= 3; j++) m.plate(0.396, 0.322, 0.202 * j, 0.644, 0.142, steel, true);
    for (const s of pair) m.box(0.397 + s * 0.294, 0.344, 0, 0.062, 0.081, 1.633, gold);
    m.box(-0.009, 0.81, -0.371, 0.656, 0.112, 0.119, iron);
    m.box(0.255, 0.917, -0.371, 0.224, 0.172, 0.223, secondary);
    m.box(-0.192, 0.381, 0.659, 0.141, 0.447, 0.146, iron);
    m.box(0.207, 0.619, 0.663, 0.865, 0.081, 0.077, cherry, 0, 0.103);
    for (let i = 0; i < 4; i++)
      m.box(-0.014 + i * 0.17, 0.599 + i * 0.017, 0.663, 0.079, 0.095, 0.086, porcelain, 0, 0.103);
    m.drum(-0.194, 0.629, 0.664, 0.093, 0.142, tangerine, 6, 0.109);
    m.drum(-0.194, 0.729, 0.664, 0.078, 0.059, amber, 6);
    m.mast(-0.609, 1.18, 0.362, 0.478, mint);
  },
};
