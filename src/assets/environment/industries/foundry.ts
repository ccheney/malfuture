import { SPIN_PART } from '../../../engine/meshBuilder.js';
import { type Workshop, ink, steel, iron, porcelain, copper, brass, amber, cedar, beacon, paint } from '../workshop.js';
import { type District, flow, shutter, vault } from './fixtures.js';

const refractory = paint([0.416, 0.14, 0.089]);
const slag = paint([1, 0.25, 0.045], 1.04);
const gold = paint([1, 0.765, 0.231], 0.86);

function stack(m: Workshop, x: number, y: number, z: number, r: number, h: number) {
  m.drum(x, y + h * 0.5, z, r * 0.69, h, refractory, 8, r);
  for (let i = 0; i < 3; i++)
    m.drum(x, y + (0.27 + 0.305 * i) * h, z, r * (0.974 - i * 0.089), 0.073, i === 2 ? porcelain : iron);
  m.drum(x, y + h, z, r * 0.814, 0.118, steel);
  m.drum(x, y + h + 0.061, z, r * 0.604, 0.018, ink);
}
function pot(m: Workshop, x: number, z: number, r: number) {
  m.drum(x, 0.408, z, r, 0.458, refractory, 8, r * 0.57);
  m.drum(x, 0.624, z, r + 0.035, 0.094, iron);
  m.drum(x, 0.674, z, r * 0.881, 0.025, slag);
  m.drum(x, 0.687, z, r * 0.482, 0.016, gold, 6, r * 0.71);
}

export const foundry: District = {
  worksSunBelly(m) {
    m.foot(2.41, 2.39);
    m.drum(0, 0.592, 0, 0.857, 0.857, iron, 10, 1.028);
    m.drum(0, 1.117, 0, 0.805, 0.231, flow(slag), 10);
    m.drum(0, 2.112, 0, 0.948, 1.803, refractory, 10, 0.823);
    m.drum(0, 3.633, 0, 0.442, 1.249, copper, 10, 0.948);
    m.drum(0, 4.294, 0, 0.572, 0.169, iron, 10);
    m.drum(0, 4.402, 0, 0.462, 0.122, slag, 10);
    stack(m, 0, 4.453, 0, 0.382, 1.472);
    for (let i = 0; i < 8; i++) {
      const a = i * Math.PI * 0.25;
      m.beam(
        [Math.sin(a) * 0.91, 0.749, Math.cos(a) * 0.91],
        [Math.sin(a) * 0.984, 3.035, Math.cos(a) * 0.984],
        0.109,
        steel
      );
      m.box(Math.sin(a) * 0.899, 2.421, Math.cos(a) * 0.899, 0.226, 0.675, 0.091, amber, a);
    }
    for (const y of [1.592, 2.974]) m.drum(0, y, 0, 1.084, 0.149, iron, 10);
    for (const s of [-1, 1]) {
      m.addPipe(
        [
          [s * 0.287, 4.797, 0],
          [s * 0.815, 4.797, 0],
          [s * 1.043, 4.443, 0],
          [s * 1.043, 1.974, 0],
          [s * 0.752, 1.817, 0],
        ],
        0.128,
        7,
        steel
      );
      m.drum(s * 1.043, 3.814, 0, 0.154, 0.163, brass, 6);
      m.drum(s * 1.043, 4.207, 0, 0.154, 0.067, flow(slag), 6);
    }
    m.box(0, 0.846, 0.93, 0.474, 0.558, 0.153, ink);
    m.box(0, 0.703, 1.027, 0.309, 0.627, 0.092, flow(slag));
    m.box(0, 0.29, 0.991, 0.582, 0.212, 0.363, iron);
    m.plate(0, 0.398, 1.055, 0.36, 0.164, gold, true);
  },
  worksBellowsHall(m) {
    m.foot(2.144, 2.115);
    m.box(0, 1.115, -0.152, 1.831, 1.901, 1.427, refractory);
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 0.614;
      // Sawtooth daylight monitors with bright vertical clerestories.
      m.addPrism(x, 2.221, -0.152, 3, 0.411, 0.411, 1.457, {
        ...iron,
        axis: 'z',
        angleOffset: Math.PI,
        aspectZ: 0.651,
      });
      m.box(x, 2.307, -0.152, 0.699, 0.072, 1.524, steel, 0, 0.567);
      m.box(x + 0.264, 2.263, -0.152, 0.062, 0.354, 1.395, amber);
      m.box(x, 1.574, 0.559, 0.422, 0.666, 0.061, ink);
      for (let i = 0; i < 4; i++) m.plate(x, 1.373 + 0.126 * i, 0.594, 0.351, 0.073, i === 0 ? slag : amber);
      shutter(m, x, 0.177, 0.557, 0.473, 0.801, copper);
    }
    for (const s of [-1, 1]) {
      stack(m, s * 0.583, 2.274, -0.524, 0.245, s > 0 ? 1.731 : 1.383);
      m.box(s * 0.921, 1.179, -0.152, 0.11, 0.147, 1.491, ink);
      m.box(s * 0.921, 1.791, -0.152, 0.11, 0.112, 1.491, copper);
    }
    m.box(0, 1.064, 0.696, 1.961, 0.167, 0.506, iron);
    m.box(0, 1.043, 0.955, 1.672, 0.057, 0.028, flow(slag));
  },
  worksAnvilGuild(m) {
    m.foot(2.094, 2.079);
    m.box(0, 1.457, -0.121, 1.582, 2.578, 1.398, refractory);
    vault(m, 0, 2.737, -0.121, 1.877, 0.812, 1.641, iron, copper, 2);
    m.box(0, 3.551, -0.121, 0.132, 0.104, 1.731, brass);
    for (const s of [-1, 1]) {
      const x = s * 0.737;
      m.box(x, 1.585, 0.523, 0.311, 2.851, 0.409, cedar);
      m.box(x, 2.94, 0.524, 0.41, 0.251, 0.502, iron);
      m.addPrism(x, 3.286, 0.524, 4, 0.033, 0.323, 0.493, { ...copper, capBottom: false });
      m.box(x, 3.592, 0.525, 0.069, 0.172, 0.073, brass);
      m.box(x, 1.91, 0.74, 0.143, 1.19, 0.042, amber);
      for (const z of [-0.548, 0.011]) {
        m.box(s * 0.798, 1.732, z, 0.057, 1.317, 0.288, ink);
        m.box(s * 0.824, 1.743, z, 0.042, 1.19, 0.21, amber);
      }
    }
    m.box(0, 0.711, 0.602, 0.995, 1.082, 0.109, ink);
    for (let j = -2; j <= 2; j++) m.plate(j * 0.165, 0.669, 0.661, 0.147, 0.943, cedar);
    m.box(0, 1.253, 0.704, 1.224, 0.159, 0.482, brass);
    // Brass cog suspended between the gables.
    const rot = m.vertexCount;
    m.addPrism(0, 2.136, 0.684, 12, 0.426, 0.426, 0.148, { ...brass, axis: 'z' });
    for (let i = 0; i < 10; i++) {
      const a = i * Math.PI * 0.2;
      m.box(0.451 * Math.cos(a), 2.136 + 0.451 * Math.sin(a), 0.684, 0.174, 0.123, 0.143, brass, 0, a);
    }
    m.addPrism(0, 2.136, 0.759, 8, 0.303, 0.303, 0.041, { ...ink, axis: 'z', capBottom: false });
    m.box(0, 2.136, 0.791, 0.446, 0.12, 0.035, porcelain);
    m.box(0, 2.034, 0.792, 0.142, 0.223, 0.036, porcelain);
    m.markSpinRange(rot, SPIN_PART.TURBINE_Z, 0, 2.136);
    stack(m, 0.424, 2.858, -0.565, 0.161, 1.068);
  },
  worksLadleYard(m) {
    m.foot(2.107, 2.089);
    for (const s of [-1, 1]) {
      m.box(s * 0.792, 1.139, -0.418, 0.164, 1.948, 0.186, iron);
      m.beam([s * 0.792, 0.174, 0.409], [s * 0.792, 1.931, -0.419], 0.111, copper);
      m.box(s * 0.792, 2.165, -0.418, 0.24, 0.143, 0.264, brass);
      m.box(s * 0.792, 2.26, -0.418, 0.096, 0.083, 0.092, beacon);
      pot(m, s * 0.553, 0.584, 0.358);
    }
    m.box(0, 1.687, -0.419, 1.815, 0.137, 0.172, steel);
    m.addPrism(0, 1.492, -0.317, 10, 0.55, 0.362, 0.922, { ...copper, rot: [0.76, 0, 0] });
    m.addPrism(0, 1.837, 0.011, 10, 0.564, 0.579, 0.131, { ...iron, rot: [0.76, 0, 0] });
    m.addPrism(0, 1.883, 0.056, 10, 0.494, 0.493, 0.034, { ...slag, rot: [0.76, 0, 0] });
    m.addPipe(
      [
        [0, 1.616, 0.344],
        [0, 1.515, 0.597],
        [0, 0.336, 0.597],
      ],
      0.08,
      6,
      flow(gold)
    );
    m.box(0, 0.253, 0.593, 0.477, 0.163, 0.361, iron);
    m.plate(0, 0.339, 0.593, 0.469, 0.232, slag, true);
    for (let j = 0; j < 5; j++)
      m.drum(0.14 * Math.cos(j * 2), 0.461 + j * 0.115, 0.598 + Math.sin(j) * 0.136, 0.026, 0.062, gold, 4);
  },
  worksRollingMill(m) {
    m.foot(2.13, 2.098);
    m.box(0, 1.041, -0.532, 1.843, 1.749, 0.827, iron);
    m.box(0, 1.947, -0.533, 1.967, 0.132, 0.968, copper);
    for (const s of [-1, 1]) m.box(s * 0.923, 0.981, -0.535, 0.059, 1.562, 0.15, brass);
    m.vent(-0.417, 2.013, -0.521, 0.747, 0.661);
    m.vent(0.417, 2.013, -0.521, 0.747, 0.661);
    m.box(0, 0.795, -0.099, 1.401, 1.162, 0.133, ink);
    for (const s of [-1, 1]) {
      m.box(s * 0.672, 0.735, 0.169, 0.185, 1.113, 0.571, brass);
      m.box(s * 0.522, 0.429, 0.475, 0.092, 0.426, 1.018, iron);
      m.box(s * 0.672, 1.124, 0.455, 0.108, 0.081, 0.028, amber);
    }
    for (const y of [0.556, 1.003])
      m.addPrism(0, y, 0.192, 9, 0.197, 0.197, 1.24, { ...steel, axis: 'x', capTop: false, capBottom: false });
    for (let i = 0; i < 5; i++)
      m.addPrism(0, 0.634, 0.427 + i * 0.122, 6, 0.061, 0.061, 0.993, { ...copper, axis: 'x' });
    for (let j = -1; j <= 1; j++)
      m.box(j * 0.207, 0.757, 0.474, 0.154, 0.071 + j * 0.022, 1.003, j === 0 ? flow(gold) : slag);
    for (let j = 0; j < 6; j++) m.plate((j - 2.5) * 0.271, 1.63, -0.114, 0.205, 0.18, j % 2 ? steel : amber);
  },
  worksCoalKiln(m) {
    m.foot(1.962, 1.923);
    m.drum(-0.154, 0.514, -0.211, 0.655, 0.697, refractory, 10, 0.739);
    m.drum(-0.154, 1.009, -0.211, 0.35, 0.332, cedar, 10, 0.685);
    m.drum(-0.154, 1.303, -0.211, 0.213, 0.275, iron, 8, 0.368);
    m.drum(-0.154, 1.447, -0.211, 0.244, 0.074, brass);
    m.drum(-0.154, 1.488, -0.211, 0.17, 0.023, ink);
    for (const y of [0.412, 0.821]) m.drum(-0.154, y, -0.211, 0.762 - y * 0.099, 0.077, iron, 10);
    m.box(-0.139, 0.46, 0.441, 0.643, 0.582, 0.214, ink);
    m.box(-0.139, 0.436, 0.562, 0.478, 0.395, 0.041, slag);
    for (let j = -2; j <= 2; j++) m.box(j * 0.102 - 0.139, 0.459, 0.599, 0.042, 0.492, 0.044, iron);
    for (let j = 0; j < 6; j++)
      m.addPrism(0.547, 0.249 + (j % 2) * 0.169, 0.003 + Math.floor(j * 0.5) * 0.207, 6, 0.102, 0.102, 0.615, {
        ...cedar,
        axis: 'x',
      });
    for (let j = 0; j < 7; j++) m.drum(-0.632 + j * 0.164, 0.211, 0.773, 0.073, 0.158 + (j % 3) * 0.037, ink, 5, 0.128);
  },
};
