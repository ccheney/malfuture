import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  ink,
  iron,
  steel,
  porcelain,
  glass,
  brass,
  amber,
  light,
  mint,
  blue,
  beacon,
} from '../workshop.js';
import { type District, clerestory, cargo, shutter, vault, flash, vermilion } from './fixtures.js';

function courier(m: Workshop, y: number, z: number, parked = false) {
  cargo(m, 0, y, z, 0.479, 0.253, 0.446, brass);
  m.course(0, y + 0.277, z, 0.618, 0.221, 0.707, 0.119, porcelain);
  m.box(0, y + 0.397, z + 0.322, 0.303, 0.117, 0.095, glass);
  m.plate(0, y + 0.413, z + 0.372, 0.164, 0.039, mint);
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      const x = s * (parked ? 0.354 : 0.52),
        tip = z + t * 0.415;
      m.beam([0, y + 0.393, z], [x, y + 0.511, tip], 0.095, iron);
      m.drum(x, y + 0.523, tip, 0.124, 0.152, vermilion, 6, 0.101);
      if (parked) {
        // Folded blades keep the loading entrance clear.
        m.box(x, y + 0.634, tip, 0.081, 0.057, 0.334, ink);
        m.box(x, y + 0.643, tip + t * 0.119, 0.083, 0.061, 0.061, amber);
        continue;
      }
      const start = m.vertexCount;
      m.box(x, y + 0.634, tip, 0.599, 0.047, 0.105, ink);
      m.box(x + 0.248, y + 0.637, tip, 0.061, 0.056, 0.107, t > 0 ? light : amber);
      m.markSpinRange(start, SPIN_PART.RADAR_Y, x, tip);
    }
}
function pad(m: Workshop, y: number) {
  m.drum(0, y - 0.123, 0, 1.012, 0.183, iron, 12, 0.745);
  m.drum(0, y - 0.041, 0, 0.953, 0.073, steel, 12);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    m.box(Math.sin(a) * 0.873, y, Math.cos(a) * 0.873, 0.295, 0.022, 0.071, i % 3 ? porcelain : flash, a);
  }
  m.plate(0, y + 0.004, 0, 0.697, 0.132, porcelain, true);
  for (const s of [-1, 1]) m.plate(s * 0.313, y + 0.004, 0, 0.135, 0.812, porcelain, true);
}
export const transit: District = {
  worksSkyHarbor(m) {
    m.foot(2.393, 2.387);
    m.course(0, 0.17, 0, 1.985, 0.814, 1.821, 0.169, blue);
    m.course(0, 0.958, 0, 2.165, 0.146, 2.018, 0.216, porcelain);
    shutter(m, 0, 0.179, 0.913, 1.261, 0.637, brass);
    for (const s of [-1, 1]) clerestory(m, s * 0.991, 0.631, 0, 1.221, light);
    m.drum(0, 2.623, 0, 0.412, 3.048, steel, 8, 0.759);
    for (const s of [-1, 1]) {
      m.beam([s * 0.689, 0.993, 0.349], [s * 0.362, 4.235, 0.328], 0.172, porcelain);
      m.beam([s * 0.689, 1.173, 0.446], [s * 0.378, 4.192, 0.422], 0.069, mint);
    }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      m.box(0.612 * Math.sin(a), 1.592 + i * 0.593, 0.612 * Math.cos(a), 0.659, 0.117, 0.994, iron, a);
      m.box(1.082 * Math.sin(a), 1.656 + i * 0.593, 1.082 * Math.cos(a), 0.604, 0.065, 0.087, amber, a);
    }
    m.drum(0, 4.119, 0, 1.148, 0.408, blue, 10, 0.576);
    m.drum(0, 4.352, 0, 1.165, 0.086, brass, 10);
    m.drum(0, 4.616, 0, 1.104, 0.445, glass, 10, 0.937);
    for (let j = 0; j < 10; j++) {
      const a = j * Math.PI * 0.2;
      m.beam(
        [Math.sin(a) * 0.941, 4.378, Math.cos(a) * 0.941],
        [Math.sin(a) * 1.101, 4.839, Math.cos(a) * 1.101],
        0.058,
        steel
      );
    }
    m.drum(0, 4.902, 0, 0.846, 0.149, porcelain, 10, 1.182);
    m.drum(0, 5.147, 0, 0.174, 0.342, iron);
    const start = m.vertexCount;
    m.box(0, 5.489, 0, 1.537, 0.405, 0.207, vermilion);
    m.box(0, 5.479, 0, 1.569, 0.123, 0.236, porcelain);
    m.box(0.713, 5.737, 0, 0.109, 0.116, 0.102, beacon);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
  },
  worksParcelHive(m) {
    m.foot(2.13, 2.121);
    m.course(0, 0.165, -0.125, 1.633, 2.572, 1.54, 0.127, blue);
    for (let i = 0; i < 4; i++) {
      const y = 0.269 + i * 0.596;
      m.box(0, y, 0.659, 1.746, 0.109, 0.554, steel);
      for (const j of [-1, 0, 1]) {
        m.plate(j * 0.492, y + 0.254, 0.649, 0.449, 0.365, ink);
        if ((i + j) % 3 === 0) cargo(m, j * 0.492, y + 0.07, 0.765, 0.384, 0.31, 0.321, i % 2 ? brass : porcelain);
        else m.plate(j * 0.492, y + 0.339, 0.658, 0.306, 0.061, amber);
      }
    }
    for (const s of [-1, 1]) for (const y of [0.741, 1.976]) clerestory(m, s * 0.816, y, -0.267, 0.953, light);
    pad(m, 2.908);
    courier(m, 3.281, 0);
  },
  worksZeppelinPost(m) {
    m.foot(2.137, 2.141);
    m.box(0, 0.703, -0.139, 1.68, 1.072, 1.261, steel);
    shutter(m, -0.371, 0.181, 0.492, 0.684, 0.796, brass);
    shutter(m, 0.361, 0.181, 0.492, 0.694, 0.796, blue);
    m.box(0, 1.258, -0.119, 1.904, 0.14, 1.625, porcelain);
    for (const s of [-1, 1]) {
      m.beam([s * 0.79, 1.314, 0.55], [s * 0.39, 2.377, 0.237], 0.104, vermilion);
      m.beam([s * 0.79, 1.314, -0.61], [s * 0.39, 2.377, -0.296], 0.104, vermilion);
      m.box(s * 0.63, 1.386, -0.119, 0.119, 0.069, 1.349, light);
    }
    for (const s of [-1, 1]) clerestory(m, s * 0.845, 0.788, -0.09, 1.053, amber);
    m.vent(0, 1.329, -0.227, 0.68, 0.864);
    for (let i = -3; i <= 3; i++) m.plate(i * 0.249, 0.175, 0.81, 0.141, 0.312, brass, true);
    m.box(0, 2.276, 0.032, 0.429, 0.265, 1.038, blue);
    m.box(0, 2.263, 0.292, 0.446, 0.101, 0.578, glass);
    const envelope = (z: number, front: number, rear: number, d: number) =>
      m.addPrism(0, 2.962, z, 10, front, rear, d, { ...porcelain, axis: 'z', capTop: false, capBottom: false });
    envelope(-0.722, 0.524, 0.038, 0.598);
    envelope(-0.042, 0.598, 0.524, 0.763);
    envelope(0.541, 0.487, 0.598, 0.403);
    envelope(0.883, 0.02, 0.487, 0.285);
    for (const z of [-0.42, 0.338]) {
      const r = z < 0 ? 0.547 : 0.614;
      m.addPrism(0, 2.962, z, 10, r, r, 0.098, { ...brass, axis: 'z' });
    }
    m.box(0, 2.968, -0.831, 0.082, 1.1, 0.317, vermilion, 0, 0, -0.102);
    m.box(0, 2.962, -0.833, 1.278, 0.07, 0.262, vermilion);
    m.box(0, 3.539, -0.875, 0.101, 0.093, 0.093, beacon);
  },
  worksWingHangar(m) {
    m.foot(2.132, 2.094);
    m.box(0, 0.724, -0.815, 1.851, 1.112, 0.081, blue);
    for (const s of [-1, 1]) m.box(s * 0.883, 0.724, -0.105, 0.094, 1.112, 1.489, blue);
    for (const s of [-1, 1]) {
      clerestory(m, s * 0.93, 0.851, -0.122, 1.027, glass);
      m.box(s * 0.913, 0.307, -0.104, 0.105, 0.123, 1.527, brass);
    }
    vault(m, 0, 1.271, -0.105, 1.971, 0.786, 1.697, porcelain, iron);
    m.box(0, 1.234, 0.641, 1.698, 0.116, 0.071, ink);
    for (const s of [-1, 1]) {
      m.box(s * 0.671, 0.714, 0.693, 0.34, 1.061, 0.088, steel);
      m.box(s * 0.517, 0.714, 0.739, 0.061, 0.999, 0.026, brass);
      m.box(s * 0.846, 1.176, 0.754, 0.117, 0.11, 0.098, beacon);
      for (let i = 0; i < 4; i++) m.box(s * (0.136 + i * 0.161), 1.629 - i * 0.066, 0.752, 0.137, 0.106, 0.069, mint);
    }
    courier(m, 0.188, 0.412, true);
  },
  worksJumpPad(m) {
    m.foot(2.119, 2.103);
    m.drum(0, 0.461, 0, 0.682, 0.592, blue, 10, 0.875);
    m.drum(0, 0.621, 0, 0.815, 0.135, porcelain, 10);
    pad(m, 0.894);
    courier(m, 1.536, 0);
    for (const s of [-1, 1]) {
      m.box(s * 0.832, 0.613, -0.696, 0.092, 0.887, 0.114, iron);
      m.box(s * 0.833, 1.077, -0.696, 0.103, 0.139, 0.126, beacon);
      cargo(m, s * 0.726, 0.194, 0.726, 0.371, 0.259, 0.349, brass);
    }
  },
  worksRunwayOutpost(m) {
    m.foot(1.95, 1.929);
    m.box(-0.204, 0.526, -0.274, 1.197, 0.723, 0.959, porcelain);
    m.box(-0.204, 0.927, -0.257, 1.326, 0.129, 1.093, blue);
    m.cells(-0.204, 0.996, -0.257, 1.118, 0.868);
    m.box(-0.528, 0.48, 0.204, 0.374, 0.61, 0.083, glass);
    m.box(0.025, 0.58, 0.207, 0.551, 0.255, 0.067, iron);
    for (let i = 0; i < 3; i++) m.plate(-0.137 + i * 0.162, 0.58, 0.244, 0.124, 0.189, amber);
    m.box(0.614, 0.903, -0.019, 0.065, 1.471, 0.077, steel);
    m.drum(0.614, 0.304, -0.019, 0.081, 0.257, iron, 7, 0.19);
    m.drum(0.614, 0.228, -0.019, 0.177, 0.086, brass, 7);
    // Graduated fabric bands of a windsock.
    for (let i = 0; i < 5; i++) {
      m.addPrism(0.618, 1.457 - i * 0.027, 0.112 + i * 0.151, 7, 0.145 - i * 0.021, 0.166 - i * 0.021, 0.168, {
        ...(i % 2 ? porcelain : vermilion),
        axis: 'z',
        rot: [0.17, 0, 0],
      });
    }
    for (let i = -1; i <= 1; i++)
      cargo(m, -0.244 + i * 0.41, 0.182, 0.588, 0.363, 0.319, 0.471, i === 0 ? blue : brass);
    m.box(0.614, 1.648, -0.019, 0.072, 0.081, 0.083, beacon);
  },
};
