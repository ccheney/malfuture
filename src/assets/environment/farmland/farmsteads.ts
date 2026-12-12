import { SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import { bud, fern, olive, petals, pigment, straw } from '../landscape/shapes.js';
import {
  amber,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  iron,
  leaf,
  lime,
  mint,
  moss,
  porcelain,
  solar,
  steel,
  type Paint,
  type Workshop,
} from '../workshop.js';

const enamel = pigment('#d44e28'),
  pearl = pigment('#c1e5d9'),
  jade = pigment('#18846f');

function cistern(m: Workshop, x: number, y: number, z: number, r: number, h: number, color: Paint) {
  m.drum(x, y + h * 0.496, z, r, h, color, 8);
  for (const lift of [0.08, 0.92]) m.drum(x, y + h * lift, z, r * 1.071, 0.063, iron, 8);
  m.drum(x, y + h + 0.057, z, r * 0.68, 0.119, steel, 8, r);
  m.drum(x, y + h + 0.157, z, r * 0.288, 0.096, brass, 6);
  m.box(x, y + h * 0.546, z + r, 0.083, h * 0.497, 0.054, mint);
}

// Galvanised sheet vanes sweep the generator shaft. Spin around the hub
// in the same XY plane in both the lit and shadow passes.
function vanes(m: Workshop, y: number, z: number, r: number, count: number) {
  const start = m.vertexCount;
  const xy = (a: number, k: number, depth: number): MeshVec3 => [
    r * k * Math.sin(a),
    y + r * k * Math.cos(a),
    z + depth,
  ];
  for (let j = 0; j < count; j++) {
    const a = (j * 2 * Math.PI) / count;
    if (count === 4) {
      const tip = xy(a, 1, 0);
      m.beam([0, y, z], tip, 0.064, cedar);
      for (let i = 0; i < 5; i++) {
        const t = 0.211 + i * 0.152;
        const p = xy(a, t, 0),
          q = xy(a, t + 0.141, 0);
        const dx = Math.cos(a) * 0.169,
          dy = -Math.sin(a) * 0.169;
        const left: MeshVec3 = [p[0] + dx, p[1] + dy, z + 0.04];
        const right: MeshVec3 = [q[0] + dx, q[1] + dy, z + 0.04];
        m.addQuad(p, q, right, left, i === 4 ? enamel : porcelain, [0, 0, 1]);
        m.addQuad(p, left, right, q, steel, [0, 0, -1]);
      }
    } else {
      const p = xy(a, 0.115, 0),
        q = xy(a + 0.176, 0.994, 0.034),
        s = xy(a + 0.558, 0.942, 0),
        t = xy(a + 0.39, 0.187, -0.018);
      m.addQuad(p, q, s, t, j % 3 === 0 ? enamel : pearl, [0, 0, 1]);
      m.addQuad(p, t, s, q, steel, [0, 0, -1]);
    }
  }
  m.addPrism(0, y, z + 0.037, 8, 0.103, 0.152, 0.216, { ...copper, axis: 'z' });
  m.addPrism(0, y, z + 0.16, 6, 0.059, 0.079, 0.064, { ...amber, axis: 'z' });
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, y);
}

function windpump(m: Workshop) {
  m.foot(1.799, 1.754);
  for (const side of [-1, 1]) {
    for (const end of [-1, 1]) {
      m.beam([side * 0.53, 0.17, end * 0.393 - 0.157], [side * 0.072, 2.129, end * 0.081 - 0.148], 0.085, iron);
    }
    m.beam([side * 0.53, 0.202, 0.234], [-side * 0.301, 1.243, 0.058], 0.064, copper);
    m.beam([side * 0.532, 0.194, -0.549], [-side * 0.299, 1.246, -0.364], 0.064, steel);
  }
  m.box(0, 1.236, -0.159, 0.715, 0.061, 0.61, brass);
  m.box(0, 2.083, -0.144, 0.312, 0.239, 0.972, jade);
  m.box(0, 2.083, -0.655, 0.065, 0.455, 0.328, enamel);
  vanes(m, 2.084, 0.427, 0.845, 10);
  cistern(m, 0.437, 0.17, 0.514, 0.301, 0.631, jade);
  m.addPipe(
    [
      [0, 1.573, -0.156],
      [0, 0.905, -0.156],
      [0, 0.812, 0.632],
      [0.304, 0.812, 0.632],
    ],
    0.053,
    5,
    copper
  );
  m.planter(-0.514, 0.17, 0.525, 0.589, 0.34);
}

function mill(m: Workshop) {
  m.foot(1.909, 1.845);
  m.drum(0, 0.948, -0.134, 0.519, 1.607, porcelain, 10, 0.798);
  m.drum(0, 1.712, -0.134, 0.714, 0.134, cedar, 10);
  m.drum(0, 2.091, -0.134, 0.127, 0.647, enamel, 10, 0.715);
  m.drum(0, 2.477, -0.134, 0.099, 0.185, brass, 6, 0.184);
  m.box(0, 1.824, 0.373, 0.241, 0.215, 0.717, ink);
  vanes(m, 1.824, 0.779, 0.942, 4);
  m.box(0, 0.512, 0.584, 0.372, 0.721, 0.199, cedar);
  m.plate(0, 0.531, 0.69, 0.265, 0.469, ink);
  for (let j = 0; j < 7; j++) {
    const t = ((j + 1) * Math.PI) / 4;
    m.box(Math.sin(t) * 0.638, 1.148, Math.cos(t) * 0.638 - 0.134, 0.193, 0.347, 0.104, glass, t);
    m.box(Math.sin(t) * 0.694, 1.184, Math.cos(t) * 0.694 - 0.134, 0.121, 0.157, 0.054, amber, t);
  }
  for (const s of [-1, 1]) m.drum(0.614 * s, 0.352, 0.592, 0.221, 0.369, straw[2], 6, 0.163);
}

function greenhouse(m: Workshop) {
  m.foot(1.92, 1.9);
  for (const s of [-1, 1]) {
    const x = 0.451 * s;
    m.box(x, 0.538, -0.071, 0.843, 0.754, 1.546, jade);
    m.plate(x, 0.589, 0.708, 0.702, 0.526, ink);
    for (const k of [-1, 0, 1]) m.plate(x + k * 0.213, 0.598, 0.718, 0.155, 0.436, k === 0 ? glass : mint);
    function hoop(t: number, z: number): MeshVec3 {
      return [x + 0.425 * Math.cos(t), 0.894 + 0.535 * Math.sin(t), z];
    }
    for (let i = 0; i < 5; i++) {
      const angle = (i * Math.PI) / 5;
      const end = angle + Math.PI / 5;
      m.addQuad(
        hoop(angle, -0.866),
        hoop(end, -0.866),
        hoop(end, 0.706),
        hoop(angle, 0.706),
        i % 2 ? blue : glass,
        [0, 1, 0]
      );
      for (const z of [-0.866, 0.706]) {
        m.addTriangle([x, 0.891, z], hoop(angle, z), hoop(end, z), null, null, null, jade, [0, 0, z]);
      }
    }
    for (const z of [-0.86, -0.32, 0.195, 0.708])
      m.addPipe(
        Array.from({ length: 6 }, (_, i) => hoop((i * Math.PI) / 5, z)),
        0.031,
        3,
        { ...pearl, cap: false }
      );
    m.box(x, 0.882, -0.053, 0.875, 0.055, 1.615, steel);
    m.planter(x, 0.17, 0.813, 0.741, 0.202);
  }
  m.mast(0.439, 1.385, -0.596, 0.601, mint);
}

function terrace(m: Workshop) {
  m.foot(1.952, 1.913);
  for (let j = 0; j < 4; j++) {
    const y = 0.408 + j * 0.292,
      z = 0.647 - j * 0.427;
    m.box(0, (0.16 + y) * 0.5, z, 1.786, y - 0.16, 0.436, concrete);
    m.box(0, y, z, 1.841, 0.079, 0.449, porcelain);
    m.plate(0, y + 0.045, z, 1.69, 0.348, glass, true);
    m.plate(0, y - 0.102, z + 0.226, 1.577, 0.049, mint);
    for (let k = -2; k <= 2; k++) {
      const x = k * 0.323;
      bud(m, [x, y + 0.123, z], 0.172, 0.192 + 0.032 * Math.sin(k + j), j % 2 ? olive : fern, 5);
    }
    for (const side of [-1, 1]) m.box(side * 0.864, y + 0.108, z, 0.062, 0.175, 0.448, copper);
  }
  for (const s of [-1, 1]) {
    m.box(0.823 * s, 1.401, -0.673, 0.087, 0.978, 0.086, steel);
    m.beam([0.823 * s, 1.763, -0.694], [0.823 * s, 1.489, -0.221], 0.068, iron);
  }
  m.box(0, 1.801, -0.652, 1.772, 0.055, 0.224, jade);
  m.box(0, 1.758, -0.631, 1.558, 0.034, 0.124, mint);
}

function irrigation(m: Workshop) {
  m.foot(1.867, 1.879);
  cistern(m, -0.399, 0.17, -0.391, 0.375, 1.362, jade);
  cistern(m, 0.383, 0.17, -0.388, 0.306, 0.994, enamel);
  m.addPipe(
    [
      [-0.401, 1.441, -0.265],
      [-0.401, 1.441, 0.552],
      [0.385, 1.441, 0.552],
      [0.385, 1.441, -0.385],
      [0.385, 1.06, -0.385],
    ],
    0.092,
    6,
    brass
  );
  m.box(0, 0.318, 0.472, 1.658, 0.279, 0.746, steel);
  m.plate(0, 0.468, 0.472, 1.511, 0.611, glass, true);
  for (const x of [-0.61, -0.225, 0.194, 0.569]) m.plate(x, 0.475, 0.481, 0.081, 0.573, mint, true);
  for (const x of [-0.36, 0, 0.36]) {
    m.box(x, 1.098, 0.556, 0.082, 0.624, 0.091, steel);
    m.drum(x, 0.804, 0.555, 0.154, 0.156, copper, 6, 0.062);
    m.drum(x, 0.728, 0.555, 0.11, 0.043, mint, 6);
  }
  m.mast(0.738, 0.169, 0.044, 1.959, amber);
}

function silo(m: Workshop) {
  m.foot(1.892, 1.823);
  for (const s of [-1, 1]) {
    const x = 0.438 * s;
    m.drum(x, 1.29, -0.329, 0.399, 1.787, s === 1 ? steel : brass, 10);
    m.drum(x, 0.401, -0.329, 0.387, 0.387, iron, 10, 0.148);
    m.drum(x, 2.314, -0.329, 0.103, 0.273, copper, 10, 0.443);
    for (const h of [0.478, 1.337, 2.167]) m.drum(x, h, -0.329, 0.411, 0.058, iron, 10);
    m.box(x, 0.49, 0.431, 0.656, 0.67, 0.756, cedar);
    m.box(x, 0.845, 0.434, 0.738, 0.081, 0.793, porcelain, 0, 0, 0.142);
    for (const i of [-1, 0, 1]) m.plate(x, 0.485 + 0.133 * i, 0.814, 0.484, 0.097, straw[2]);
    m.box(0.113 * s, 1.703, 0.109, 0.043, 1.794, 0.044, iron);
  }
  for (let i = 0; i < 9; i++) m.box(0, 0.902 + i * 0.193, 0.114, 0.269, 0.043, 0.05, steel);
  m.box(0, 2.467, -0.327, 1.024, 0.127, 0.269, steel);
  m.box(0, 2.663, -0.327, 0.342, 0.287, 0.451, enamel);
  m.plate(0, 2.681, -0.094, 0.236, 0.094, amber);
}

function shelter(m: Workshop) {
  m.foot(1.847, 1.907);
  m.box(-0.219, 0.806, -0.163, 1.142, 1.284, 1.315, copper);
  m.box(-0.211, 1.446, -0.15, 1.323, 0.097, 1.443, iron, 0, 0.073);
  m.cells(-0.169, 1.523, -0.156, 0.992, 1.146, 5);
  m.box(-0.409, 0.565, 0.526, 0.381, 0.801, 0.135, cedar);
  m.plate(-0.409, 0.62, 0.601, 0.266, 0.495, glass);
  for (const s of [-1, 1]) m.plate(0.101 + 0.096 * s, 0.896, 0.507, 0.139, 0.302, amber);
  m.box(-0.145, 1.173, 0.637, 1.32, 0.066, 0.565, jade, 0, 0, 0.212);
  for (const x of [-0.726, 0.453]) m.box(x, 0.635, 0.761, 0.065, 0.962, 0.068, iron);
  cistern(m, 0.614, 0.17, -0.417, 0.265, 0.739, blue);
  m.beam([0.512, 0.886, -0.403], [0.342, 1.211, -0.373], 0.08, steel);
  m.mast(0.256, 1.504, -0.658, 1.103);
  m.planter(0.624, 0.17, 0.376, 0.328, 0.511);
  m.box(-0.786, 0.811, -0.128, 0.124, 0.459, 0.692, iron);
  for (const k of [-1, 0, 1]) m.box(-0.856, 0.831 + k * 0.114, -0.11, 0.042, 0.068, 0.548, steel);
}

function wayside(m: Workshop) {
  m.foot(1.892, 1.818);
  m.box(0, 0.723, -0.44, 1.618, 1.132, 0.623, cedar);
  for (let i = -3; i <= 3; i++) {
    const x = 0.244 * i;
    m.plate(x, 0.856, -0.116, 0.191, 0.622, i % 2 ? glass : amber);
    m.box(x, 1.406, -0.009, 0.242, 0.083, 1.574, i % 2 ? pearl : enamel, 0, 0, 0.185);
  }
  for (const s of [-1, 1]) {
    m.box(0.772 * s, 0.741, 0.68, 0.088, 1.156, 0.091, iron);
    m.box(0.517 * s, 1.807, -0.517, 0.088, 0.791, 0.082, copper);
    m.planter(0.745 * s, 0.17, 0.089, 0.241, 0.38);
  }
  m.box(0, 1.971, -0.508, 1.451, 0.437, 0.13, iron);
  m.plate(0, 1.967, -0.432, 1.328, 0.357, leaf);
  for (let i = -2; i <= 2; i++) bud(m, [i * 0.226, 1.973, -0.411], 0.083, 0.129, i % 2 ? petals : straw);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.452;
    m.box(x, 0.354, 0.471, 0.422, 0.379, 0.591, copper);
    m.box(x, 0.571, 0.471, 0.436, 0.085, 0.604, brass);
    for (const k of [-1, 0, 1])
      m.drum(x, 0.686, 0.47 + 0.163 * k, 0.074, 0.154, i === 0 ? lime : i === 1 ? moss : enamel, 5, 0.122);
  }
}

function tracker(m: Workshop) {
  m.foot(1.934, 1.868);
  m.drum(0, 0.406, -0.206, 0.354, 0.493, steel, 8, 0.56);
  m.drum(0, 1.171, -0.206, 0.158, 1.311, iron, 8, 0.267);
  for (const s of [-1, 1]) {
    m.beam([0, 1.049, -0.22], [s * 0.67, 1.731, -0.203], 0.091, steel);
    m.box(s * 0.694, 0.366, 0.084, 0.317, 0.398, 0.902, porcelain);
    m.box(s * 0.694, 0.589, 0.084, 0.334, 0.047, 0.901, copper);
    m.planter(s * 0.408, 0.17, 0.684, 0.652, 0.342);
  }
  m.addPrism(0, 1.794, -0.213, 8, 0.081, 0.081, 1.864, { ...brass, axis: 'x' });
  const at = (x: number, d: number, lift = 0): MeshVec3 => [x, 1.919 - 0.529 * d + lift, -0.149 + 0.848 * d];
  m.box(0, 1.919, -0.149, 1.861, 0.082, 1.938, steel, 0, 0, 0.558);
  for (let i = 0; i < 6; i++)
    for (let k = 0; k < 4; k++) {
      const x = i * 0.298 - 0.882,
        d = k * 0.464 - 0.914;
      m.addQuad(
        at(x, d, 0.055),
        at(x, d + 0.432, 0.055),
        at(x + 0.273, d + 0.432, 0.055),
        at(x + 0.273, d, 0.055),
        (k + i) % 5 ? solar : blue
      );
    }
  m.box(0, 1.402, 0.674, 1.782, 0.052, 0.056, mint);
  m.mast(-0.779, 0.17, -0.677, 0.934, amber);
}

export const farmsteads = {
  farmWindpump: windpump,
  farmSolarMill: mill,
  farmGlassTunnels: greenhouse,
  farmHydroTerraces: terrace,
  farmIrrigation: irrigation,
  farmGrainLift: silo,
  farmShelter: shelter,
  farmWayside: wayside,
  farmSunTracker: tracker,
};
