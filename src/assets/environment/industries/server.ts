import { type Workshop, paint, ink, iron, steel, porcelain, glass, mint, blue, beacon } from '../workshop.js';
import { type District, clerestory, fan, flash, flow } from './fixtures.js';

const violet = paint([0.301, 0.18, 0.489]);
const orchid = paint([0.898, 0.31, 1], 0.789);
const frost = paint([0.263, 0.698, 1], 0.651);

function rack(m: Workshop, x: number, y: number, z: number, w: number, n: number) {
  m.box(x, y + n * 0.095, z, w, n * 0.19, 0.127, iron);
  for (let i = 0; i < n; i++) {
    const h = y + 0.096 + i * 0.19;
    m.plate(x, h, z + 0.067, w * 0.918, 0.151, ink);
    m.plate(x - w * 0.316, h, z + 0.071, w * 0.135, 0.069, i % 3 ? frost : flash);
    m.plate(x + w * 0.099, h, z + 0.071, w * (0.307 + (i % 4) * 0.083), 0.043, i % 4 ? steel : orchid);
  }
}
export const server: District = {
  worksMemorySpine(m) {
    m.foot(2.34, 2.307);
    m.course(0, 0.169, -0.078, 1.819, 1.155, 1.842, 0.169, iron);
    rack(m, 0, 0.193, 0.879, 1.247, 5);
    m.box(0, 3.537, -0.316, 1.772, 4.478, 1.27, ink);
    for (const j of [-1, 0, 1]) {
      const x = j * 0.649,
        h = 6.459 - Math.abs(j) * 0.913 + j * 0.254;
      m.course(x, 1.306, -0.013, 0.515, h - 1.306, 1.744, 0.118, j === 0 ? violet : blue);
      m.box(x, h, -0.013, 0.542, 0.157, 1.793, steel);
      m.box(x, h - 0.209, -0.013, 0.533, 0.076, 1.762, j ? mint : orchid);
      rack(m, x, 1.47, 0.87, 0.447, Math.floor((h - 1.821) / 0.19));
      m.vent(x, h + 0.078, -0.011, 0.41, 1.468);
    }
    for (const s of [-1, 1]) {
      m.box(s * 0.323, 3.17, 0.395, 0.065, 4.339, 0.094, flow(mint));
      m.addPipe(
        [
          [s * 0.882, 1, 0.371],
          [s * 1.061, 1.37, 0.371],
          [s * 1.061, 4.75, 0.371],
          [s * 0.87, 5.078, 0.371],
        ],
        0.074,
        6,
        frost
      );
      for (let j = 0; j < 4; j++) m.box(s * 0.966, 1.834 + j * 0.832, -0.121, 0.26, 0.15, 1.581, iron);
    }
  },
  worksIceLoop(m) {
    m.foot(2.142, 2.104);
    m.box(0, 0.626, -0.015, 1.872, 0.915, 1.772, iron);
    rack(m, 0, 0.219, 0.889, 1.496, 4);
    for (const s of [-1, 1]) {
      const x = s * 0.479,
        h = s > 0 ? 3.47 : 2.892;
      m.drum(x, (h + 1) * 0.5, -0.206, 0.406, h - 1, blue, 10);
      m.drum(x, h, -0.206, 0.459, 0.17, porcelain, 10);
      m.drum(x, h + 0.165, -0.206, 0.196, 0.189, iron, 10, 0.395);
      for (let i = 0; i < 3; i++) {
        const a = (i - 1) * 1.285;
        m.box(x + Math.sin(a) * 0.39, (h + 1) * 0.5, Math.cos(a) * 0.39 - 0.206, 0.152, h - 1, 0.063, flow(mint), a);
        m.drum(x, 1.164 + i * (h - 1.32) * 0.349, -0.206, 0.447, 0.121, steel, 10);
      }
      m.addPipe(
        [
          [x, h + 0.196, -0.206],
          [x, h + 0.484, -0.206],
          [x, h + 0.484, 0.424],
          [x, h + 0.277, 0.656],
          [x, 1.066, 0.656],
        ],
        0.102,
        7,
        iron
      );
      m.drum(x, 1.553, 0.656, 0.132, 0.273, frost);
    }
  },
  worksDreamVisor(m) {
    m.foot(2.122, 2.076);
    m.course(0, 0.17, -0.131, 1.747, 2.445, 1.566, 0.219, violet);
    for (let i = 0; i < 3; i++) {
      const y = 1.107 + i * 0.712;
      m.course(0, y, -0.131, 1.894, 0.123, 1.631, 0.257, ink);
      m.box(0, y + 0.064, -0.149, 1.763, 0.064, 1.484, i % 2 ? orchid : frost);
    }
    for (const s of [-1, 1]) {
      m.box(s * 0.623, 0.683, 0.641, 0.184, 1.034, 0.209, porcelain);
      m.box(s * 0.622, 0.693, 0.755, 0.071, 0.731, 0.046, mint);
      m.box(s * 0.75, 1.922, 0.407, 0.311, 1.28, 0.292, iron);
      for (let i = 0; i < 5; i++) m.plate(s * 0.75, 1.531 + 0.194 * i, 0.556, 0.205, 0.102, i % 2 ? orchid : mint);
    }
    for (const y of [1.527, 2.234]) {
      m.box(0, y, 0.658, 1.152, 0.486, 0.048, ink);
      for (let i = -3; i <= 3; i++)
        m.box(i * 0.149, y, 0.69, 0.098, i % 2 ? 0.129 : 0.276, 0.034, y < 2 ? mint : orchid);
      for (const s of [-1, 1]) clerestory(m, s * 0.877, y, -0.211, 0.891, y < 2 ? frost : orchid);
    }
    m.box(0, 0.629, 0.665, 0.877, 0.877, 0.079, ink);
    m.box(0, 0.624, 0.714, 0.715, 0.762, 0.033, glass);
    m.box(0, 1.109, 0.781, 1.173, 0.083, 0.455, orchid);
    // Giant roof-mounted visor and a swept headband.
    m.box(0, 2.816, -0.018, 0.343, 0.413, 0.308, steel);
    m.course(0, 2.886, 0.272, 1.775, 0.811, 0.818, 0.205, porcelain);
    m.course(0, 2.959, 0.311, 1.701, 0.649, 0.839, 0.188, ink);
    for (const s of [-1, 1]) {
      m.plate(s * 0.344, 3.286, 0.736, 0.557, 0.332, glass);
      m.box(s * 0.361, 3.286, 0.75, 0.33, 0.064, 0.028, s > 0 ? frost : orchid, 0, 0.203);
      m.beam([s * 0.814, 3.361, 0.214], [s * 0.556, 3.652, -0.502], 0.139, steel);
    }
    m.box(0, 3.652, -0.502, 1.224, 0.142, 0.136, ink);
    m.addPipe(
      [
        [-0.552, 3.019, 0.214],
        [-0.978, 2.782, 0.152],
        [-0.978, 1.93, -0.226],
        [-0.725, 1.718, -0.226],
      ],
      0.056,
      5,
      mint
    );
  },
  worksSiliconBath(m) {
    m.foot(2.114, 2.077);
    m.course(0, 0.173, 0, 1.679, 1.497, 1.626, 0.131, iron);
    m.course(0, 1.645, 0, 1.833, 0.131, 1.796, 0.139, steel);
    m.plate(0, 1.783, 0, 1.528, 1.522, mint, true);
    for (const s of [-1, 1]) {
      fan(m, s * 0.417, 0.904, 0.823, 0.376, blue);
      m.box(s * 0.419, 1.464, 0.832, 0.722, 0.089, 0.055, flow(frost));
      for (let j = -2; j <= 2; j++) m.box(s * 0.864, 0.921, j * 0.256, 0.131, 1.349, 0.096, j % 2 ? steel : violet);
    }
    for (let j = -2; j <= 2; j++) {
      const y = 1.917 + (j % 2) * 0.085;
      m.box(j * 0.29, y, 0, 0.191, 0.364, 1.268, ink);
      for (let i = -1; i <= 1; i++) m.plate(j * 0.29, y + 0.186, i * 0.382, 0.125, 0.257, i ? steel : orchid, true);
    }
  },
  worksChargeBank(m) {
    m.foot(2.07, 2.044);
    m.box(0, 0.946, -0.439, 1.758, 1.556, 0.945, blue);
    m.box(0, 1.738, -0.439, 1.867, 0.139, 1.036, porcelain);
    m.cells(0, 1.809, -0.435, 1.738, 0.842);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.574;
      m.drum(x, 0.826, 0.439, 0.253, 1.291, ink);
      m.drum(x, 1.493, 0.439, 0.201, 0.18, steel, 8, 0.256);
      m.drum(x, 1.593, 0.439, 0.118, 0.105, mint);
      for (let j = 0; j < 4; j++) m.drum(x, 0.329 + j * 0.272, 0.439, 0.26, 0.143, j <= i + 2 ? frost : iron, 8);
      m.addPipe(
        [
          [x, 1.58, 0.439],
          [x, 1.842, 0.439],
          [x, 2.011, 0.241],
          [x, 2.011, -0.281],
          [x, 1.844, -0.281],
        ],
        0.047,
        5,
        violet
      );
    }
    m.box(0, 0.244, 0.819, 1.89, 0.128, 0.118, iron);
    m.box(0, 0.247, 0.884, 1.626, 0.059, 0.034, flow(orchid));
  },
  worksEdgeCache(m) {
    m.foot(1.934, 1.945);
    m.box(-0.239, 0.689, -0.115, 1.222, 1.051, 1.412, blue);
    m.box(-0.239, 1.231, -0.115, 1.332, 0.116, 1.52, porcelain);
    m.cells(-0.239, 1.292, -0.115, 1.192, 1.284);
    rack(m, -0.233, 0.243, 0.617, 1.048, 5);
    for (const z of [-0.509, 0.118]) {
      m.box(0.633, 0.543, z, 0.39, 0.749, 0.517, steel);
      m.vent(0.633, 0.918, z, 0.38, 0.492);
      m.addPipe(
        [
          [0.335, 1.119, z],
          [0.636, 1.088, z],
          [0.636, 0.94, z],
        ],
        0.059,
        6,
        ink
      );
    }
    fan(m, -0.598, 0.622, 0.724, 0.114, steel);
    clerestory(m, -0.855, 0.777, -0.112, 1.094, frost);
    m.box(0.637, 1.061, 0.598, 0.066, 1.026, 0.069, steel);
    m.box(0.637, 1.567, 0.598, 0.123, 0.161, 0.119, beacon);
    m.box(0.574, 0.433, 0.598, 0.469, 0.509, 0.337, violet);
    m.box(0.574, 0.529, 0.774, 0.312, 0.061, 0.043, frost);
  },
};
