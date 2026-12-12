import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  ink,
  iron,
  steel,
  porcelain,
  glass,
  concrete,
  brass,
  moss,
  amber,
  light,
  blue,
  beacon,
} from '../workshop.js';
import {
  type Relics,
  edges,
  ballast,
  creeper,
  gauge,
  drumSet,
  rust,
  oxide,
  saffron,
  coolant,
  violet,
  acid,
} from './salvage.js';

// A family of service machines. Hinged legs follow the contour of the body,
// with broad feet set into the ground instead of a vehicle plinth.
function legs(m: Workshop, tint: Paint) {
  for (const s of edges)
    for (const t of edges) {
      const x = s * 0.636,
        z = t * 0.584;
      m.drum(x, 0.068, z, 0.126, 0.181, iron, 6, 0.209);
      m.beam([x, 0.141, z], [x, 0.596, z * 0.778], 0.133, steel);
      m.beam([x, 0.596, z * 0.778], [s * 0.243, 0.379, t * 0.204], 0.187, tint);
      m.box(x, 0.596, z * 0.778, 0.178, 0.191, 0.267, ink);
      m.box(x, 0.619, z * 0.778, 0.202, 0.067, 0.158, amber);
    }
}

export const waste: Relics = {
  reclaimPoisonStack(m) {
    ballast(m, 'service');
    m.drum(-0.179, 1.093, -0.134, 0.491, 1.824, oxide, 10, 0.567);
    m.drum(-0.179, 2.126, -0.134, 0.239, 0.309, rust, 10, 0.492);
    for (let i = 0; i < 3; i++) {
      const y = 0.463 + 0.692 * i;
      m.drum(-0.179, y, -0.134, 0.581 - i * 0.024, 0.137, iron, 10);
      m.drum(-0.179, y + 0.101, -0.134, 0.568 - i * 0.023, 0.076, i === 1 ? acid : saffron, 10);
    }
    m.drum(-0.179, 2.528, -0.134, 0.139, 0.524, steel, 7, 0.179);
    m.drum(-0.179, 2.814, -0.134, 0.181, 0.139, iron, 7);
    m.drum(-0.179, 2.891, -0.134, 0.124, 0.027, acid, 7);
    m.addPipe(
      [
        [0.113, 2.044, -0.138],
        [0.644, 2.097, -0.142],
        [0.697, 1.913, -0.134],
        [0.697, 0.356, -0.134],
        [0.694, 0.296, 0.473],
      ],
      0.092,
      6,
      brass
    );
    m.drum(0.645, 0.121, 0.585, 0.238, 0.034, acid, 8, 0.283, 0.633);
    m.box(-0.176, 1.072, 0.414, 0.483, 0.447, 0.101, saffron, 0, 0.784);
    m.box(-0.176, 1.104, 0.472, 0.076, 0.261, 0.039, ink);
    m.plate(-0.176, 0.933, 0.471, 0.078, 0.064, ink);
    drumSet(m, -0.293, 0.624, rust);
  },
  reclaimSporeLab(m) {
    ballast(m, 'service');
    m.box(-0.108, 0.717, -0.065, 1.286, 1.121, 1.154, porcelain);
    m.box(-0.105, 1.337, -0.067, 1.427, 0.149, 1.261, oxide);
    m.box(-0.124, 0.882, 0.514, 1.028, 0.466, 0.057, ink);
    for (let i = 0; i < 4; i++) m.plate(-0.465 + i * 0.227, 0.876, 0.548, 0.193, 0.347, i === 1 ? acid : glass);
    m.drum(-0.334, 1.473, -0.195, 0.297, 0.168, steel);
    m.drum(-0.334, 1.769, -0.195, 0.236, 0.451, glass);
    m.drum(-0.334, 1.78, -0.195, 0.249, 0.126, acid);
    m.drum(-0.334, 2.049, -0.195, 0.274, 0.113, iron);
    m.mast(0.258, 1.405, -0.387, 0.906);
    m.box(0.682, 0.683, 0.014, 0.231, 1.128, 0.651, rust);
    m.addPipe(
      [
        [0.36, 1.424, 0.28],
        [0.36, 1.67, 0.28],
        [0.685, 1.687, 0.28],
        [0.685, 1.071, 0.28],
      ],
      0.059,
      5,
      steel
    );
    gauge(m, 0.527, 0.638, 0.627, 0.418, coolant);
    m.box(0.471, 0.475, 0.546, 0.388, 0.585, 0.236, blue);
    creeper(m, -0.656, 1.356, 0.526, 0.764);
  },
  reclaimScumSkimmer(m) {
    ballast(m);
    m.drum(0, 0.312, 0, 0.872, 0.351, iron, 12, 0.811);
    m.drum(0, 0.503, 0, 0.762, 0.087, oxide, 12);
    m.drum(0, 0.551, 0, 0.674, 0.024, acid, 12);
    m.drum(0, 0.813, 0, 0.142, 0.551, steel, 7);
    const start = m.vertexCount;
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3,
        x = Math.sin(a),
        z = Math.cos(a);
      m.box(x * 0.363, 0.824, z * 0.363, 0.091, 0.118, 0.698, brass, a);
      m.box(x * 0.544, 0.661, z * 0.544, 0.346, 0.268, 0.093, i === 0 ? steel : rust, a);
    }
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
    m.drum(0, 1.096, 0, 0.243, 0.22, oxide, 6);
    m.box(0, 1.407, 0, 0.06, 0.452, 0.053, iron);
    m.box(0, 1.638, 0, 0.119, 0.113, 0.118, beacon);
    for (const s of edges) m.box(s * 0.543, 0.462, -0.589, 0.238, 0.599, 0.266, saffron);
    gauge(m, 0, 0.356, 0.829, 0.374, amber);
  },
  reclaimCleanupCrab(m) {
    legs(m, oxide);
    m.course(0, 0.31, 0, 0.936, 0.561, 0.942, 0.142, porcelain);
    m.box(0, 0.724, 0.465, 0.671, 0.193, 0.067, ink);
    for (const s of edges) {
      m.box(s * 0.167, 0.733, 0.502, 0.134, 0.083, 0.071, acid);
      m.beam([s * 0.31, 0.476, 0.355], [s * 0.288, 0.189, 0.762], 0.095, iron);
      m.drum(s * 0.262, 0.143, 0.757, 0.163, 0.134, blue, 8, 0.191);
      const start = m.vertexCount;
      m.box(s * 0.262, 0.067, 0.757, 0.338, 0.061, 0.127, brass);
      m.markSpinRange(start, SPIN_PART.RADAR_Y, s * 0.262, 0.757);
    }
    m.drum(0, 1.029, -0.159, 0.328, 0.374, oxide, 8);
    m.drum(0, 1.21, -0.159, 0.34, 0.093, ink, 8);
    m.drum(0, 1.28, -0.159, 0.166, 0.096, acid, 8);
  },
};

export const extract: Relics = {
  reclaimPitHoist(m) {
    ballast(m, 'gravel');
    for (const s of edges) {
      m.beam([s * 0.635, 0.125, -0.618], [s * 0.331, 2.417, -0.276], 0.136, steel);
      m.beam([s * 0.694, 0.155, 0.597], [s * 0.331, 2.417, -0.276], 0.163, rust);
      m.beam([s * 0.472, 1.397, -0.426], [s * 0.493, 1.413, 0.103], 0.102, brass);
      m.box(s * 0.624, 0.242, -0.613, 0.376, 0.318, 0.374, concrete);
    }
    m.box(0, 2.318, -0.251, 1.16, 0.248, 0.38, saffron);
    m.addPrism(0, 2.491, -0.193, 12, 0.407, 0.407, 0.189, { ...ink, axis: 'z' });
    const start = m.vertexCount;
    for (let j = 0; j < 4; j++)
      m.box(0, 2.491, -0.09, 0.712, 0.056, 0.08, j === 0 ? brass : steel, 0, (j * Math.PI) / 4);
    m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 2.491);
    m.box(0, 2.501, -0.012, 0.154, 0.153, 0.169, amber);
    for (const s of edges) m.beam([s * 0.391, 2.516, -0.109], [s * 0.271, 1.321, 0.229], 0.029, ink);
    m.drum(0, 1.085, 0.218, 0.363, 0.504, oxide, 8, 0.241);
    m.drum(0, 1.327, 0.218, 0.391, 0.089, steel);
    m.drum(0, 1.379, 0.218, 0.304, 0.039, ink);
    for (let i = 0; i < 5; i++)
      m.drum(-0.442 + i * 0.197, 0.219, 0.604, 0.124, 0.233 + (i % 2) * 0.122, i === 3 ? coolant : iron, 5, 0.159);
  },
  reclaimGeodePump(m) {
    ballast(m, 'gravel');
    for (const s of edges) {
      m.box(s * 0.56, 1.077, -0.393, 0.147, 1.921, 0.192, oxide);
      m.beam([s * 0.576, 0.097, 0.448], [s * 0.574, 1.638, -0.382], 0.113, steel);
      m.box(s * 0.573, 1.415, -0.271, 0.073, 0.781, 0.095, coolant);
    }
    m.box(0, 2.075, -0.166, 1.429, 0.278, 0.789, rust);
    m.vent(0.263, 2.215, -0.197, 0.638, 0.524);
    m.box(-0.449, 2.304, -0.131, 0.171, 0.219, 0.172, beacon);
    const start = m.vertexCount;
    m.drum(0, 1.041, 0.033, 0.144, 1.815, iron, 7);
    for (let j = 0; j < 9; j++) {
      const a = j * 0.854;
      m.box(
        0.125 * Math.sin(a),
        0.482 + j * 0.148,
        0.033 + 0.125 * Math.cos(a),
        0.291,
        0.086,
        0.423,
        j % 3 ? steel : brass,
        a,
        0.213
      );
    }
    m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0.033);
    m.drum(0, 0.297, 0.033, 0.391, 0.251, rust, 8, 0.45);
    m.drum(0, 0.43, 0.033, 0.35, 0.025, coolant);
    drumSet(m, -0.533, 0.598, violet);
  },
  reclaimProspector(m) {
    legs(m, saffron);
    m.drum(0, 0.606, 0, 0.431, 0.512, iron, 8, 0.497);
    m.drum(0, 0.908, 0, 0.456, 0.166, brass);
    const start = m.vertexCount;
    m.course(0, 0.969, -0.053, 0.746, 0.446, 0.623, 0.101, blue);
    m.box(0, 1.201, 0.261, 0.536, 0.253, 0.109, ink);
    m.addPrism(0, 1.201, 0.377, 7, 0.098, 0.123, 0.163, { ...coolant, axis: 'z' });
    m.mast(-0.167, 1.41, -0.179, 0.448);
    m.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 0);
    m.beam([0, 0.691, 0.291], [0, 0.768, 0.771], 0.116, rust);
    m.box(0, 0.441, 0.774, 0.11, 0.693, 0.099, porcelain, 0, 0.086);
    m.box(0.017, 0.161, 0.773, 0.223, 0.091, 0.119, amber);
    m.box(0, 0.841, -0.536, 0.616, 0.414, 0.248, oxide);
    m.plate(0, 1.053, -0.539, 0.504, 0.131, light, true);
  },
  reclaimScreeSorter(m) {
    ballast(m, 'gravel');
    for (const s of edges) {
      m.box(s * 0.513, 0.629, -0.354, 0.139, 1.063, 0.166, saffron);
      m.beam([s * 0.548, 0.106, 0.706], [s * 0.548, 1.117, -0.421], 0.107, rust);
      m.box(s * 0.431, 0.729, 0.163, 0.111, 0.162, 1.449, steel, 0, 0, 0.466);
    }
    m.box(0, 0.651, 0.147, 0.828, 0.124, 1.454, ink, 0, 0, 0.466);
    for (let i = 0; i < 7; i++) {
      const y = 0.476 + i * 0.083,
        z = 0.701 - i * 0.157;
      m.box(0, y, z, 0.837, 0.053, 0.068, i % 2 ? oxide : iron, 0, 0, 0.466);
      m.drum(((i % 3) - 1) * 0.181, y + 0.071, z, 0.074, 0.134, i === 4 ? coolant : i % 3 ? concrete : moss, 5, 0.121);
    }
    m.drum(0, 1.292, -0.397, 0.65, 0.421, blue, 6, 0.383, 0.732);
    m.drum(0, 1.517, -0.397, 0.688, 0.079, iron, 6, 0.658, 0.735);
    m.drum(0, 1.568, -0.397, 0.526, 0.031, ink, 6, 0.531, 0.681);
    m.box(0, 0.287, 0.739, 0.865, 0.19, 0.286, rust);
  },
};
