import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Paint,
  type Workshop,
  paint,
  ink,
  iron,
  steel,
  mint,
  glass,
  porcelain,
  light,
  beacon,
  brass,
  blue,
} from '../workshop.js';
import { type District, clerestory, flash, shutter, vermilion } from './fixtures.js';

const acid = paint([0.844, 0.952, 0.115], 0.215);
const rubber = paint([0.072, 0.064, 0.072]);
function checkers(m: Workshop, x: number, y: number, z: number, w: number) {
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 14; i++)
      m.plate(x + ((i - 6.5) * w) / 14, y + ((j - 1) * w) / 14, z, w / 14, w / 14, (i + j) % 2 ? porcelain : ink);
}
function racer(m: Workshop, y: number, z: number, body: Paint) {
  m.course(0, y + 0.088, z, 0.664, 0.212, 1.292, 0.135, body);
  m.box(0, y + 0.095, z, 0.734, 0.072, 1.315, ink);
  m.addPrism(0, y + 0.376, z - 0.069, 4, 0.285, 0.414, 0.185, { ...glass, aspectZ: 1.38 });
  m.box(0, y + 0.474, z - 0.098, 0.429, 0.052, 0.507, body);
  m.box(0, y + 0.31, z + 0.435, 0.098, 0.022, 0.405, porcelain);
  for (const s of [-1, 1]) {
    for (const b of [-1, 1]) {
      m.addPrism(s * 0.362, y + 0.145, z + b * 0.372, 8, 0.145, 0.145, 0.153, { ...rubber, axis: 'x' });
      m.addPrism(s * 0.443, y + 0.145, z + b * 0.372, 6, 0.086, 0.086, 0.016, { ...steel, axis: 'x' });
    }
    m.box(s * 0.195, y + 0.206, z + 0.638, 0.136, 0.068, 0.066, light);
    m.box(s * 0.213, y + 0.341, z - 0.545, 0.046, 0.232, 0.062, ink);
  }
  m.box(0, y + 0.468, z - 0.55, 0.821, 0.058, 0.184, body, 0, 0, 0.147);
}

export const circuit: District = {
  worksFinishPylon(m) {
    m.foot(2.398, 2.361);
    m.course(0, 0.167, -0.435, 1.849, 4.515, 1.067, 0.166, iron);
    for (const s of [-1, 1]) {
      m.beam([s * 1.018, 0.183, 0.779], [s * 0.808, 5.086, -0.256], 0.183, vermilion);
      m.box(s * 0.817, 2.416, -0.793, 0.19, 4.529, 0.318, porcelain);
      m.box(s * 0.861, 2.354, -0.775, 0.128, 4.226, 0.112, acid);
      m.box(s * 0.859, 4.733, 0.063, 0.097, 0.548, 0.752, steel);
      m.box(s * 0.857, 5.192, -0.326, 0.123, 0.105, 0.135, beacon);
    }
    for (let j = 0; j < 5; j++) {
      const y = 0.749 + j * 0.751,
        z = 0.622 - 0.117 * j;
      m.box(0, y, z - 0.338, 1.531, 0.635, 0.732, glass);
      m.box(0, y + 0.306, z - 0.369, 1.751, 0.113, 0.917, j % 2 ? steel : porcelain);
      m.box(0, y + 0.264, z + 0.094, 1.559, 0.056, 0.066, j % 2 ? flash : acid);
      for (let i = -2; i <= 2; i++) m.plate(i * 0.288, y - 0.192, z + 0.034, 0.246, 0.09, i === j - 2 ? light : blue);
    }
    m.box(0, 4.623, 0.255, 2.057, 0.696, 0.447, ink);
    checkers(m, 0, 4.622, 0.482, 1.879);
    m.box(0, 5.062, -0.027, 2.162, 0.105, 1.509, vermilion, 0, 0, -0.083);
    for (let j = -2; j <= 2; j++) m.box(j * 0.325, 4.105, 0.482, 0.213, 0.213, 0.099, j === 2 ? mint : beacon);
    m.box(0.349, 5.119, -0.022, 0.748, 0.047, 1.428, porcelain, 0, 0, -0.083);
    m.box(0.349, 5.143, -0.022, 0.311, 0.029, 1.432, ink, 0, 0, -0.083);
    m.mast(-0.519, 5.119, -0.458, 0.887);
    for (let i = -3; i <= 3; i++) m.plate(0.256 * i, 0.178, 0.887, 0.127, 0.327, porcelain, true);
  },
  worksSpinSalon(m) {
    m.foot(2.112, 2.115);
    m.drum(0, 1.39, 0, 0.787, 2.455, glass, 10);
    for (let j = 0; j < 4; j++) {
      const y = 0.278 + j * 0.771;
      m.drum(0, y, 0, 0.933, 0.153, j % 2 ? porcelain : iron, 10);
      m.drum(0, y + 0.089, 0, 0.868, 0.055, acid, 10);
    }
    for (let i = 0; i < 5; i++) {
      const a = i * Math.PI * 0.4 + 0.628;
      m.box(0.782 * Math.sin(a), 1.413, 0.782 * Math.cos(a), 0.117, 2.156, 0.084, vermilion, a);
    }
    m.drum(0, 2.811, 0, 0.798, 0.218, ink, 12, 0.619);
    const start = m.vertexCount;
    racer(m, 2.918, 0, vermilion);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    m.box(0, 0.602, 0.733, 0.655, 0.709, 0.145, ink);
    m.box(0, 0.899, 0.804, 0.869, 0.093, 0.454, vermilion);
  },
  worksPaddockClub(m) {
    m.foot(2.124, 2.082);
    m.box(0, 1.193, -0.203, 1.814, 2.055, 1.364, iron);
    for (let i = 0; i < 4; i++) {
      const y = 0.237 + i * 0.477,
        z = 0.665 - i * 0.138;
      m.box(0, y, z, 1.896, 0.375, 0.47, steel);
      for (let j = -3; j <= 3; j++)
        m.box(j * 0.254, y + 0.211, z + 0.158, 0.165, 0.164, 0.141, j % 3 ? vermilion : acid);
      m.box(0, y - 0.067, z + 0.236, 1.839, 0.088, 0.064, ink);
    }
    m.box(0, 2.342, -0.213, 1.948, 0.339, 1.392, glass);
    m.box(0, 2.597, -0.117, 2.019, 0.136, 1.644, porcelain, 0, 0, -0.113);
    for (const s of [-1, 1]) {
      m.beam([s * 0.946, 0.244, 0.787], [s * 0.946, 2.582, -0.372], 0.112, blue);
      m.box(s * 0.724, 3.128, -0.393, 0.046, 1.171, 0.057, iron);
      m.box(s * 0.508, 3.54, -0.393, 0.396, 0.293, 0.054, s > 0 ? acid : vermilion);
    }
    m.box(0, 2.827, 0.244, 1.098, 0.352, 0.165, ink);
    checkers(m, 0, 2.828, 0.331, 1.014);
  },
  worksPitLift(m) {
    m.foot(2.097, 2.073);
    m.box(0, 0.906, -0.609, 1.85, 1.475, 0.597, blue);
    m.box(0, 1.692, -0.56, 1.98, 0.128, 0.832, porcelain);
    m.vent(0.361, 1.758, -0.549, 0.858, 0.437);
    shutter(m, 0, 0.177, -0.302, 1.329, 1.163, vermilion);
    for (const s of [-1, 1]) {
      m.box(s * 0.637, 0.875, 0.256, 0.164, 1.413, 0.216, vermilion);
      m.box(s * 0.637, 1.491, 0.256, 0.183, 0.091, 0.248, light);
      m.box(s * 0.636, 0.371, 0.242, 0.229, 0.369, 0.439, steel);
    }
    m.box(0, 0.721, 0.255, 1.397, 0.13, 1.309, iron);
    racer(m, 0.786, 0.255, acid);
    checkers(m, 0, 1.476, -0.302, 1.148);
  },
  worksFoamTunnel(m) {
    m.foot(2.114, 2.099);
    m.plate(0, 0.175, 0, 1.673, 1.811, glass, true);
    for (const z of [-0.776, 0, 0.776]) {
      for (const s of [-1, 1]) {
        m.box(s * 0.829, 0.913, z, 0.21, 1.489, 0.19, blue);
        m.box(s * 0.764, 0.961, z, 0.096, 1.193, 0.219, mint);
        m.beam([s * 0.827, 1.589, z], [s * 0.585, 1.958, z], 0.204, porcelain);
      }
      m.box(0, 1.963, z, 1.335, 0.222, 0.218, vermilion);
    }
    for (const s of [-1, 1]) {
      m.box(s * 0.843, 1.576, 0, 0.178, 0.183, 1.865, steel);
      m.box(s * 0.384, 0.196, 0, 0.083, 0.058, 1.932, brass);
      m.drum(s * 0.469, 0.903, 0.372, 0.057, 1.578, steel, 6);
      const start = m.vertexCount;
      for (let i = 0; i < 7; i++)
        m.drum(s * 0.469, 0.409 + i * 0.169, 0.372, 0.249, 0.158, i % 2 ? blue : porcelain, 6, 0.309);
      m.markSpinRange(start, SPIN_PART.RADAR_Y, s * 0.469, 0.372);
    }
    checkers(m, 0, 1.953, 0.888, 1.022);
  },
  worksTireStop(m) {
    m.foot(1.977, 1.943);
    m.box(0, 0.714, -0.348, 1.679, 1.089, 0.948, steel);
    m.box(0, 1.273, -0.296, 1.902, 0.143, 1.211, vermilion);
    shutter(m, -0.26, 0.171, 0.128, 0.947, 0.875, acid);
    checkers(m, 0.241, 1.254, 0.313, 0.571);
    for (const [x, z, n] of [
      [0.547, 0.362, 5],
      [0.512, 0.738, 2],
      [-0.658, 0.658, 3],
      [-0.278, 0.59, 2],
    ]) {
      for (let i = 0; i < n; i++) m.drum(x, 0.269 + i * 0.186, z, 0.198, 0.17, rubber);
      m.drum(x, 0.186 + n * 0.186, z, 0.106, 0.027, steel, 7);
    }
    for (const s of [-1, 1]) clerestory(m, s * 0.841, 0.762, -0.326, 0.722, glass);
    m.vent(-0.387, 1.351, -0.531, 0.63, 0.442);
    m.box(0.578, 0.983, 0.142, 0.295, 0.178, 0.06, light);
  },
};
