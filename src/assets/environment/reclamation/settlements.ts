import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  ink,
  iron,
  steel,
  paint,
  concrete,
  cedar,
  copper,
  porcelain,
  blue,
  amber,
  beacon,
  mint,
  brass,
  glass,
  leaf,
  moss,
} from '../workshop.js';
import {
  type Relics,
  ballast,
  creeper,
  drumSet,
  gauge,
  windmill,
  edges,
  rust,
  saffron,
  oxide,
  magenta,
  coolant,
} from './salvage.js';

const tide = paint([0.098, 0.266, 0.312], 0.118);
function marsh(m: Workshop) {
  m.drum(0, -0.036, 0, 0.854, 0.196, tide, 9, 0.938, 0.936);
  for (const s of edges) {
    for (let i = 0; i < 3; i++) {
      m.plate(s * (0.319 + i * 0.129), 0.065, -s * 0.443 + i * 0.098, 0.257, 0.027, i === 2 ? steel : oxide, true);
      m.box(
        s * 0.691,
        0.209,
        s * (0.301 + i * 0.082),
        0.054,
        0.516 - i * 0.075,
        0.062,
        i === 0 ? moss : leaf,
        0,
        (i - 1) * 0.332
      );
    }
  }
}
export const flood: Relics = {
  reclaimDrownedGrid(m) {
    marsh(m);
    for (const s of edges) {
      m.beam([s * 0.712, -0.082, -0.382], [s * 0.401, 2.497, -0.381], 0.123, rust);
      m.box(s * 0.689, 0.311, -0.384, 0.31, 0.755, 0.272, concrete);
      m.box(s * 0.62, 2.419, -0.38, 0.151, 0.551, 0.189, iron);
      for (let i = 0; i < 4; i++) m.drum(s * 0.62, 2.36 + i * 0.092, -0.38, 0.141, 0.043, porcelain, 6);
    }
    m.box(0, 2.329, -0.38, 1.671, 0.13, 0.208, oxide);
    m.box(0, 2.58, -0.381, 0.056, 0.636, 0.061, steel);
    m.box(0, 2.87, -0.381, 0.096, 0.098, 0.095, beacon);
    m.addPipe(
      [
        [-0.607, 2.73, -0.38],
        [-0.679, 1.602, 0.055],
        [-0.31, 0.443, 0.166],
        [0.33, 0.739, 0.246],
        [0.596, 2.705, -0.38],
      ],
      0.041,
      5,
      ink
    );
    m.box(-0.217, 0.541, 0.164, 1.023, 1.136, 0.766, oxide, 0, -0.147);
    for (let j = -2; j <= 2; j++)
      m.box(j * 0.152 - 0.218, 0.619, 0.549, 0.084, 0.641, 0.119, j === 1 ? coolant : steel, 0, -0.147);
    m.drum(0.504, 0.381, 0.315, 0.179, 0.866, rust, 7);
    m.drum(0.504, 0.827, 0.315, 0.197, 0.118, iron, 7);
    creeper(m, -0.45, 2.33, -0.262, 0.662);
  },
  reclaimBackflow(m) {
    marsh(m);
    m.box(-0.229, 0.541, -0.235, 1.021, 1.235, 0.961, concrete);
    m.box(-0.225, 1.176, -0.238, 1.129, 0.171, 1.041, oxide);
    m.addPipe(
      [
        [0.612, -0.108, 0.194],
        [0.612, 1.634, 0.194],
        [0.352, 1.941, 0.194],
        [-0.207, 1.941, 0.194],
        [-0.236, 0.903, 0.194],
      ],
      0.159,
      8,
      rust
    );
    for (const y of [0.491, 1.223, 1.532]) m.drum(0.612, y, 0.194, 0.201, 0.089, iron);
    m.mast(-0.48, 1.259, -0.465, 0.964);
    m.addPrism(-0.227, 0.615, 0.308, 10, 0.48, 0.479, 0.169, { ...ink, axis: 'z' });
    const start = m.vertexCount;
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      m.box(
        -0.227 + 0.243 * Math.cos(a),
        0.615 + 0.243 * Math.sin(a),
        0.435,
        0.341,
        0.138,
        0.107,
        i === 1 ? saffron : steel,
        0,
        a + 0.387
      );
    }
    m.markSpinRange(start, SPIN_PART.TURBINE_Z, -0.227, 0.615);
    m.addPrism(-0.227, 0.615, 0.511, 7, 0.103, 0.147, 0.101, { ...coolant, axis: 'z' });
    creeper(m, -0.694, 1.196, 0.329, 0.634);
  },
  reclaimTideReader(m) {
    marsh(m);
    m.addPipe(
      [
        [-0.625, -0.093, 0.359],
        [-0.624, 0.216, 0.41],
        [-0.282, 0.203, 0.277],
      ],
      0.053,
      5,
      iron
    );
    const start = m.vertexCount;
    m.drum(0, 0.196, 0, 0.507, 0.291, iron, 10, 0.362);
    m.drum(0, 0.41, 0, 0.423, 0.189, saffron, 10, 0.538);
    m.drum(0, 0.538, 0, 0.307, 0.113, porcelain, 10, 0.423);
    for (const s of edges) {
      m.beam([s * 0.288, 0.527, 0], [s * 0.126, 1.284, 0], 0.074, rust);
      m.box(s * 0.273, 0.922, 0, 0.352, 0.052, 0.494, blue, 0, -s * 0.429);
      m.box(s * 0.273, 0.943, 0, 0.033, 0.053, 0.522, steel, 0, -s * 0.429);
    }
    m.drum(0, 1.284, 0, 0.191, 0.127, iron);
    m.drum(0, 1.422, 0, 0.109, 0.179, mint);
    m.drum(0, 1.523, 0, 0.171, 0.07, oxide);
    m.box(0, 1.68, 0, 0.046, 0.303, 0.048, steel);
    m.box(0, 1.839, 0, 0.092, 0.083, 0.097, beacon);
    m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  },
  reclaimLostFerry(m) {
    marsh(m);
    for (let i = 0; i < 7; i++)
      m.box(
        -0.442,
        0.121 - i * 0.009,
        -0.649 + i * 0.218,
        0.781,
        0.117,
        0.187,
        i % 2 ? cedar : copper,
        0.018 * i,
        0.09
      );
    for (const s of edges) {
      m.box(-0.678, 0.343, s * 0.619, 0.167, 0.818, 0.185, cedar, 0, -0.134);
      m.box(-0.626, 0.689, s * 0.615, 0.221, 0.083, 0.232, steel);
    }
    m.drum(0.375, 0.128, 0.126, 0.381, 0.324, rust, 8, 0.169, 1.91);
    m.drum(0.375, 0.286, 0.126, 0.342, 0.062, ink, 8, 0.327, 1.818);
    m.box(0.358, 0.469, 0.105, 0.506, 0.451, 0.481, blue, 0.129, -0.22);
    m.box(0.387, 0.561, 0.331, 0.445, 0.139, 0.056, glass, 0.129, -0.22);
    m.box(0.415, 0.721, 0.116, 0.582, 0.076, 0.596, porcelain, 0.129, -0.22);
    m.box(-0.256, 0.814, -0.565, 0.086, 1.509, 0.092, iron);
    m.box(-0.259, 1.451, -0.564, 0.573, 0.267, 0.076, ink, 0, -0.193);
    m.box(-0.257, 1.462, -0.512, 0.428, 0.076, 0.04, magenta, 0, -0.193);
    creeper(m, -0.385, 1.454, -0.476, 0.928);
  },
};

export const habitat: Relics = {
  reclaimStackHouse(m) {
    ballast(m, 'ties');
    for (let i = 0; i < 2; i++) {
      const x = i === 0 ? -0.131 : 0.127,
        y = 0.632 + i * 0.876;
      m.box(x, y, -0.111, 1.353, 0.934, 1.122, i === 0 ? oxide : rust);
      m.box(x, y + 0.454, -0.101, 1.488, 0.094, 1.279, iron);
      m.box(x - 0.215, y, 0.459, 0.593, 0.346, 0.083, ink);
      for (let j = -1; j <= 1; j++) m.plate(x - 0.217 + j * 0.171, y, 0.504, 0.139, 0.269, j === 0 ? glass : amber);
      m.box(x + 0.379, y - 0.047, 0.466, 0.382, 0.711, 0.072, cedar);
      m.box(x + 0.379, y + 0.087, 0.513, 0.261, 0.138, 0.044, magenta);
      for (let j = -2; j <= 2; j++) m.box(x + 0.68, y, -0.102 + j * 0.194, 0.048, 0.828, 0.074, i === 1 ? cedar : blue);
    }
    m.box(0.131, 1.128, 0.646, 1.364, 0.109, 0.534, steel);
    m.cells(0.273, 2.009, -0.159, 0.873, 0.897);
    m.mast(-0.309, 2.011, -0.371, 0.891);
    for (const x of [-0.508, -0.257]) m.box(x, 0.661, 0.768, 0.039, 1.121, 0.061, brass);
    for (let i = 0; i < 5; i++) m.box(-0.381, 0.241 + i * 0.21, 0.768, 0.278, 0.052, 0.063, steel);
    creeper(m, 0.697, 1.982, 0.478, 0.812);
  },
  reclaimWellKeepers(m) {
    ballast(m, 'heath');
    for (const s of edges) {
      m.beam([-0.279 + s * 0.437, 0.095, -0.083], [-0.279 + s * 0.131, 1.92, -0.083], 0.113, cedar);
      m.beam([-0.279 + s * 0.334, 0.535, -0.083], [-0.279 - s * 0.179, 1.462, -0.083], 0.056, steel);
    }
    m.box(-0.279, 1.949, -0.052, 0.372, 0.214, 0.514, oxide);
    windmill(m, -0.279, 0.226, 1.934, 0.617, 8, saffron);
    m.drum(0.383, 0.576, -0.087, 0.382, 0.896, blue, 8);
    for (const y of [0.281, 0.909]) m.drum(0.383, y, -0.087, 0.403, 0.088, steel);
    m.drum(0.383, 1.141, -0.087, 0.116, 0.238, oxide, 8, 0.453);
    m.addPipe(
      [
        [0.381, 0.419, 0.264],
        [0.381, 0.419, 0.602],
        [-0.032, 0.419, 0.608],
        [-0.032, 0.138, 0.608],
      ],
      0.062,
      5,
      coolant
    );
    drumSet(m, -0.552, 0.513, rust);
  },
  reclaimHollowBlock(m) {
    ballast(m, 'gravel');
    m.box(-0.678, 0.977, -0.059, 0.183, 1.823, 1.348, concrete);
    m.box(-0.156, 0.776, -0.561, 1.173, 1.364, 0.166, concrete);
    m.box(0.553, 0.434, 0.142, 0.207, 0.709, 0.942, concrete);
    m.box(-0.669, 1.361, 0.208, 0.208, 0.457, 0.473, glass);
    for (let i = 0; i < 4; i++) {
      const x = -0.607 + i * 0.354;
      m.box(x, 1.269, -0.563, 0.106, 1.678 - i * 0.221, 0.115, i % 2 ? rust : iron);
      m.box(x, 1.634 - i * 0.118, -0.216, 0.125, 0.097, 0.863 - i * 0.097, cedar, 0, 0, 0.138 * i);
      m.box(x, 0.316, 0.264, 0.326, 0.264, 0.704, i % 2 ? steel : concrete, 0.235 * i, 0.126 * i);
    }
    m.beam([-0.64, 1.851, 0.281], [0.562, 0.527, 0.454], 0.13, rust);
    gauge(m, -0.19, 0.949, -0.443, 0.537, magenta);
    creeper(m, -0.63, 1.875, 0.534, 0.797);
    m.addFoliageCluster(0.354, 0.564, 0.318, 0.25, { puffCount: 2 });
  },
  reclaimHalftrackCafe(m) {
    ballast(m, 'heath');
    m.course(0, 0.327, -0.125, 1.598, 0.914, 1.066, 0.216, oxide);
    m.course(0, 1.207, -0.122, 1.682, 0.139, 1.153, 0.216, porcelain);
    m.box(0, 0.874, 0.415, 1.123, 0.415, 0.062, ink);
    for (let i = -2; i <= 2; i++) {
      m.plate(i * 0.202, 0.881, 0.451, 0.167, 0.252, i === 0 ? glass : amber);
      m.box(i * 0.232, 1.164, 0.544, 0.234, 0.079, 0.593, i % 2 ? rust : porcelain, 0, 0, 0.211);
      m.box(i * 0.232, 1.032, 0.819, 0.234, 0.152, 0.056, i % 2 ? rust : porcelain);
    }
    m.box(0, 0.645, 0.533, 1.212, 0.067, 0.46, cedar);
    for (const s of edges) m.addPrism(s * 0.529, 0.329, 0.168, 8, 0.236, 0.236, 0.684, { ...iron, axis: 'z' });
    for (const s of edges) {
      m.box(s * 0.799, 0.889, -0.083, 0.057, 0.387, 0.451, iron);
      m.box(s * 0.828, 0.898, -0.087, 0.041, 0.312, 0.346, glass);
      m.box(s * 0.836, 0.938, -0.086, 0.048, 0.034, 0.224, amber);
    }
    m.vent(-0.204, 1.346, -0.284, 0.786, 0.475);
    m.drum(0.486, 1.423, -0.297, 0.093, 0.344, copper, 6);
    m.drum(0.486, 1.583, -0.297, 0.14, 0.073, iron, 6);
  },
};
