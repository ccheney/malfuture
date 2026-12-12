import type { CpuMesh, ModelMap } from '../models.js';
import {
  Workshop,
  type Paint,
  paint,
  ink,
  iron,
  steel,
  porcelain,
  glass,
  brass,
  copper,
  blue,
  hull,
  trim,
  mint,
  light,
  amber,
} from './workshop.js';

const ember = paint([1, 0.243, 0.062], 1.08);
const ice = paint([0.158, 0.783, 1], 0.754);
const violet = paint([0.985, 0.294, 0.697], 0.745);
const safety = paint([0.952, 0.677, 0.121]);
const sides = [-1, 1];
type Detail = (id: string, draw: (m: Workshop) => void, part?: string) => void;

// A low relief inlay on a horizontal surface. The two long edges follow
// the line between the given points, including across angled roof panels.
function stripe(m: Workshop, x: number, z: number, ex: number, ez: number, y: number, w: number, material: Paint) {
  const scale = (0.5 * w) / Math.hypot(ex - x, ez - z);
  const a = (z - ez) * scale,
    b = (ex - x) * scale;
  m.addQuad([x + a, y, z + b], [ex + a, y, ez + b], [ex - a, y, ez - b], [x - a, y, z - b], material, [0, 1, 0]);
}

function flightHardware(detail: Detail) {
  detail('orbital_freighter', (m) => {
    // Across the dorsal hull, bundles of freight pods are held by a pair
    // of curved rails. The outer engines now saddle the trailing wing roots.
    for (const s of sides) {
      m.beam([s * 2.51, 0.075, -4.975], [s * 2.813, 0.07, -2.741], 0.523, iron);
      m.beam([s * 1.524, 0.436, -4.929], [s * 2.513, 0.467, -3.155], 0.292, steel);
      m.box(s * 2.546, 0.406, -3.827, 0.196, 0.084, 1.64, amber);
      for (const z of [-2.063, -0.43, 1.124]) {
        m.course(s * 2.512, 0.286, z, 0.942, 0.509, 1.313, 0.144, z < 0 ? blue : porcelain);
        for (const a of sides) m.box(s * 2.512, 0.579, z + a * 0.379, 1.016, 0.491, 0.127, steel);
        m.plate(s * 2.513, 0.799, z, 0.561, 0.313, ink, true);
        m.plate(s * 2.513, 0.803, z, 0.371, 0.076, ice, true);
      }
      m.box(s * 3.662, 0.417, -1.663, 0.56, 0.134, 3.051, ink);
      for (let i = 0; i < 8; i++)
        m.plate(s * 3.662, 0.488, -2.884 + i * 0.349, 0.472, 0.167, i % 3 ? steel : amber, true);
      m.addPipe(
        [
          [s * 0.947, 1.092, 0.206],
          [s * 0.947, 1.523, 0.933],
          [s * 0.947, 1.523, 3.707],
          [s * 0.742, 1.027, 4.611],
        ],
        0.103,
        6,
        brass
      );
      m.addPrism(s * 1.45, 0.3, -5.789, 10, 0.756, 0.812, 0.342, { ...copper, axis: 'z' });
      m.addPrism(s * 2.55, 0.05, -5.428, 8, 0.531, 0.553, 0.18, { ...porcelain, axis: 'z' });
      m.box(s * 0.911, 1.674, -1.754, 0.104, 0.351, 2.87, glass);
      for (let j = 0; j < 6; j++) m.box(s * 0.972, 1.714, -2.921 + j * 0.454, 0.041, 0.157, 0.319, j % 3 ? ice : amber);
    }
    m.plate(0, 1.107, -4.531, 1.419, 0.691, ink, true);
    for (let j = 0; j < 7; j++) m.plate(-0.574 + j * 0.191, 1.112, -4.531, 0.108, 0.496, j === 5 ? brass : steel, true);
    m.box(0, 1.312, 2.666, 1.303, 0.406, 3.486, ink);
    for (let j = 0; j < 5; j++) m.box(0, 1.518, 1.411 + j * 0.589, 1.124, 0.105, 0.348, j % 2 ? steel : copper);
    for (const s of sides) m.beam([s * 1.219, 1.139, 4.827], [s * 0.352, 0.372, 7.597], 0.14, brass);
  });

  detail('crashed_hulk_bow', (m) => {
    // The same rail and rib pattern, local to the canted wreck.
    // The prow is a tapered prism, pitched separately from the hull.
    const prow = new Workshop();
    for (const s of sides) {
      prow.beam([s * 0.96, -1.09, -1.288], [s * 0.36, 1.04, -0.602], 0.126, brass);
      prow.beam([s * 1.279, -1.061, -0.431], [s * 0.603, 0.962, -0.174], 0.161, copper);
    }
    for (let i = 0; i < 4; i++) {
      const y = i * 0.418 - 0.789;
      prow.box(0, y, y * 0.324 - 0.941, 1.314 - i * 0.213, 0.311, 0.108, i === 0 ? glass : iron, 0, 0, 0.314);
      prow.box(0.05, y, y * 0.324 - 1.019, 0.824 - i * 0.144, 0.084, 0.054, i === 0 ? ice : ember, 0, 0, 0.314);
    }
    prow.addPipe(
      [
        [-0.349, -0.886, -1.341],
        [-0.521, -0.337, -1.216],
        [-0.38, 0.123, -1.067],
        [-0.727, 0.268, -0.884],
      ],
      0.063,
      5,
      ink
    );
    m.merge(prow, { pos: [0, 1.35, 2.2], rot: [Math.PI * 0.5 - 0.28, 0.08, 0.14] });
    const shell = new Workshop();
    for (const s of sides) {
      shell.box(s * 0.909, 0.771, -0.205, 0.251, 0.192, 3.518, copper);
      for (let j = 0; j < 4; j++)
        shell.box(s * 0.842, 0.914, -1.499 + j * 0.722, 0.687, 0.093, 0.196, j === 2 ? ember : steel, 0, s * 0.187);
      shell.beam([s * 0.945, 0.813, 1.449], [s * 0.488, 0.973, 2.622], 0.139, brass);
    }
    shell.vent(0, 0.802, -0.639, 1.004, 1.651);
    shell.box(0.091, 0.932, 0.76, 0.684, 0.269, 0.762, ink, 0.247);
    shell.box(0.117, 1.084, 0.786, 0.542, 0.093, 0.448, glass, 0.247);
    m.merge(shell, { pos: [0, 0.75, 0], rot: [-0.28, 0.08, 0.14] });
    m.addPipe(
      [
        [-1.302, 0.819, -1.713],
        [-1.253, 1.683, -0.649],
        [-0.882, 1.896, 0.159],
        [-0.423, 2.274, 0.686],
      ],
      0.069,
      5,
      iron
    );
    m.beam([-0.542, 2.694, 0.845], [0.131, 2.457, 0.932], 0.101, brass);
    m.box(-0.179, 2.738, 0.887, 0.108, 0.142, 0.131, ember);
    for (let j = 0; j < 4; j++)
      m.box(
        0.445 + j * 0.205,
        0.394,
        -1.757 + j * 0.11,
        0.156,
        0.178,
        1.053,
        j === 2 ? amber : copper,
        0.177,
        j * 0.214,
        -0.423
      );
  });

  detail('crashed_hulk_mid', (m) => {
    for (const s of sides) {
      for (let j = 0; j < 5; j++) {
        const z = (j - 2) * 0.791;
        const h = 1.74 - 0.095 * (j % 3);
        m.beam([s * 1.547, 0.647, z - 0.21], [s * 1.168, h - 0.081, z], 0.159, steel);
        m.beam(
          [s * 1.182, h - 0.076, z],
          [s * (j % 2 ? 0.398 : 0.548), h, z + s * 0.198],
          0.147,
          j % 3 ? copper : brass
        );
      }
      m.addPipe(
        [
          [s * 1.473, 0.502, -2.22],
          [s * 0.798, 1.55, -1.881],
          [s * 0.698, 1.718, -0.616],
          [s * 0.212, 1.483, 0.166],
        ],
        0.074,
        5,
        ink
      );
      m.box(s * 1.212, 0.736, 1.908, 0.557, 0.375, 0.742, blue, 0.262, s * 0.213, 0.221);
    }
    for (let j = 0; j < 6; j++) {
      const z = (j - 2.5) * 0.674;
      m.box(0.097, 1.566, z, 0.684, 0.164, 0.204, j % 2 ? violet : ember, -0.283 + j * 0.182, 0, 0.157);
      m.box(0.04, 1.68, z, 0.296, 0.066, 0.131, j % 2 ? amber : light, 0.083);
    }
  });

  detail('crashed_hulk_stern', (m) => {
    const roof = new Workshop();
    roof.plate(0, 0.484, 0, 1.357, 2.042, ink, true);
    for (let i = 0; i < 5; i++) roof.plate(0, 0.491, -0.81 + i * 0.395, 1.074, 0.195, i === 3 ? ember : steel, true);
    roof.box(0, 0.059, 1.166, 1.376, 0.286, 0.216, glass);
    for (const s of sides) roof.box(s * 0.446, 0.085, 1.29, 0.404, 0.085, 0.037, s < 0 ? amber : ink);
    m.merge(roof, { pos: [0, 1.65, 0.6], rot: [0.22, 0.12, -0.12] });
    for (const s of sides) {
      const wing = new Workshop();
      wing.course(0, 0.136, 0.117, 1.127, 0.276, 1.893, 0.143, s < 0 ? blue : iron);
      for (let j = -1; j <= 1; j++) wing.box(0, 0.332, j * 0.616 + 0.143, 1.234, 0.211, 0.116, j === 0 ? brass : steel);
      wing.plate(0, 0.418, -0.152, 0.813, 0.209, s < 0 ? ice : ember, true);
      m.merge(wing, { pos: [s * 2.35, 0.55, 0.2], rot: [0.18, 0.22, s * 0.28] });
      for (let j = 0; j < 3; j++) {
        const x = s * 1.25 + (j - 1) * 0.339;
        m.beam([x, 1.273, -0.985], [x - 0.245, 1.94 - Math.abs(j - 1) * 0.139, -2.429], 0.109, j === 1 ? copper : iron);
      }
      m.addPipe(
        [
          [s * 1.084, 1.34, 0.961],
          [s * 1.556, 1.442, -0.532],
          [s * 1.259, 1.754, -1.18],
          [s * 1.016, 1.795, -2.087],
        ],
        0.079,
        6,
        brass
      );
    }
  });
}

function freightRail(detail: Detail) {
  detail('maglev_train', (m) => {
    m.box(0, 1.174, 1.134, 1.329, 0.258, 0.603, ink, 0, 0, 0.158);
    m.box(0, 1.251, 1.217, 1.186, 0.152, 0.562, glass, 0, 0, 0.19);
    for (const s of sides) {
      m.beam([s * 0.525, 1.254, 1.241], [s * 0.369, 1.013, 1.904], 0.086, iron);
      m.beam([s * 0.829, 1.23, 1.319], [s * 0.272, 0.878, 2.705], 0.076, brass);
      m.box(s * 0.723, 0.993, -0.396, 0.082, 0.163, 2.468, ink);
      for (let i = 0; i < 6; i++)
        m.box(s * 0.773, 0.996, -1.377 + i * 0.376, 0.046, 0.098, 0.257, i === 5 ? light : blue);
      m.box(s * 0.623, 1.133, -0.391, 0.14, 0.096, 2.554, porcelain);
      for (const z of [-1.228, 0.953]) {
        m.box(s * 0.839, 0.445, z, 0.209, 0.219, 0.465, steel);
        m.box(s * 0.934, 0.43, z, 0.062, 0.105, 0.32, ice);
      }
      for (let i = 0; i < 3; i++) m.box(s * 0.478, 0.741, -1.935, 0.176, 0.068, 0.056, i ? copper : ember);
    }
    for (let j = 0; j < 6; j++) m.plate(0, 1.387, (j - 3) * 0.36 + 0.03, 0.489, 0.073, j === 0 ? amber : steel, true);
    m.box(0, 0.952, 2.441, 0.153, 0.071, 0.644, iron, 0, 0, 0.246);
    m.box(0, 1.113, 1.768, 0.73, 0.078, 0.523, glass, 0, 0, 0.246);
    m.box(0, 1.111, 1.905, 0.604, 0.049, 0.065, ice, 0, 0, 0.246);
  });
  detail('maglev_car', (m) => {
    for (const s of sides) {
      const z = s * 0.88;
      for (const t of sides) {
        m.addPrism(0, 1.02, z + t * 0.526, 8, 0.487, 0.487, 0.106, { ...steel, axis: 'z' });
        m.box(t * 0.533, 0.986, z, 0.073, 0.519, 1.204, iron);
        m.box(t * 0.586, 1.14, z, 0.059, 0.113, 1.232, brass);
        m.box(t * 0.587, 0.97, z, 0.064, 0.087, 0.878, ice);
        m.box(t * 0.629, 0.316, z, 0.193, 0.119, 0.768, blue);
      }
      for (let j = -2; j <= 2; j++) m.box(s * 0.322, 1.317, z + j * 0.174, 0.133, 0.172, 0.074, steel, 0, -s * 0.785);
      m.addPrism(0, 1.102, s * 1.568, 8, 0.304, 0.304, 0.092, { ...ink, axis: 'z' });
      m.addPrism(0, 1.102, s * 1.632, 6, 0.152, 0.152, 0.067, { ...brass, axis: 'z' });
      m.box(0, 0.791, s * 1.793, 1.056, 0.111, 0.126, steel);
    }
    m.drum(0, 1.027, 0, 0.161, 0.396, ink);
    m.drum(0, 1.251, 0, 0.205, 0.096, brass);
  });
  detail('rail_waystation', (m) => {
    // Segmented glass roof and the overhead platform signs leave the track clear.
    for (const s of sides) {
      for (const t of sides) {
        const x = s * 0.807,
          z = t * 1.223;
        m.plate(x, 3.624, z, 1.416, 2.186, ink, true);
        for (let j = 0; j < 5; j++) m.plate(x, 3.632, z + (j - 2) * 0.414, 1.308, 0.358, j === 1 ? blue : glass, true);
        m.box(x, 3.651, z, 0.071, 0.052, 2.182, steel);
        m.box(s * 1.968, 2.266, t * 1.869, 0.379, 0.991, 0.499, trim);
        m.beam([s * 1.936, 2.536, t * 1.874], [s * 1.354, 3.364, t * 1.874], 0.132, porcelain);
        m.box(s * 0.948, 3.205, t * 2.562, 0.098, 0.361, 0.109, steel);
        m.box(s * 1.696, 2.297, t * 2.347, 0.103, 1.414, 0.11, iron);
        m.box(s * 1.698, 2.687, t * 2.347, 0.171, 0.417, 0.202, amber);
      }
      m.box(s * 1.838, 3.663, 0, 0.246, 0.065, 4.862, iron);
      for (let i = -3; i <= 3; i++) m.plate(s * 1.842, 3.699, i * 0.681, 0.113, 0.489, i % 2 ? ice : light, true);
      m.box(s * 0.613, 0.707, 0, 0.196, 0.067, 5.345, iron);
      m.box(s * 0.613, 0.745, 0, 0.074, 0.027, 5.289, ice);
      m.box(s * 1.954, 1.84, 0.954, 0.468, 0.485, 0.913, blue);
      m.box(s * 1.952, 2.096, 0.954, 0.496, 0.077, 0.958, brass);
      m.box(s * 1.864, 1.105, 2.493, 0.728, 0.432, 0.118, ink);
      for (let j = 0; j < 3; j++) m.plate(s * 1.864, 0.991 + j * 0.113, 2.556, 0.582, 0.051, j ? steel : light);
      const board = new Workshop();
      board.plate(0, 2.949, 0.006, 2.435, 0.225, ink);
      for (let i = -5; i <= 5; i++)
        board.plate(i * 0.21, 2.95, 0.013, 0.14, i % 3 ? 0.113 : 0.064, i > 2 ? amber : ice);
      m.merge(board, 0, 0, s * 2.631, 0, s > 0 ? 0 : Math.PI);
    }
    m.plate(0, 3.63, 0, 0.127, 5.124, safety, true);
    for (let j = -3; j <= 3; j++) m.plate(0, 0.697, j * 0.696, 1.267, 0.171, steel, true);
  });
}

function crossings(detail: Detail) {
  // These two spans repeat down the length of each crossing. Use surface
  // markings and short, inset end joints so adjoining segments butt cleanly.
  detail('bridge_span_solid', (m) => {
    for (const s of sides) {
      m.plate(s * 1.961, 0.494, 0, 0.052, 2.17, porcelain, true);
      m.plate(s * 1.722, 0.494, 0, 0.349, 1.997, ink, true);
      for (let i = -2; i <= 2; i++) {
        const z = i * 0.359;
        stripe(m, s * 1.589, z - 0.104, s * 1.854, z + 0.083, 0.498, 0.116, safety);
      }
      for (const t of sides) {
        m.beam([s * 2.11, -0.684, 0], [s * 2.322, 0.092, t * 0.927], 0.139, steel);
        m.box(s * 2.725, 0.843, t * 0.689, 0.135, 0.757, 0.156, steel);
        m.box(s * 2.459, 0.824, t * 0.99, 0.515, 0.641, 0.119, copper);
        m.plate(s * 1.069, 0.497, t * 1.027, 1.674, 0.031, iron, true);
      }
      m.box(s * 2.716, 0.866, 0, 0.114, 0.089, 1.987, amber);
    }
  });
  detail('bridge_span_holo', (m) => {
    for (const s of sides) {
      m.plate(s * 1.547, 0.427, 0, 0.298, 1.974, ink, true);
      m.plate(s * 1.547, 0.432, 0, 0.085, 1.869, ice, true);
      for (const z of [-0.719, 0, 0.719]) {
        m.box(s * 2.442, 0.432, z, 0.484, 0.603, 0.252, blue);
        m.box(s * 2.232, 0.498, z, 0.163, 0.38, 0.136, light);
        m.plate(s * 1.547, 0.474, z, 0.285, 0.125, porcelain, true);
      }
      for (const t of sides) {
        const z = t * 0.397;
        stripe(m, s * 0.279, z - 0.103, s * 0.745, z + 0.102, 0.427, 0.099, glass);
        stripe(m, s * 0.745, z + 0.102, s * 1.208, z - 0.103, 0.427, 0.099, glass);
        m.plate(s * 1.922, 0.429, z, 0.066, 0.493, light, true);
      }
    }
  });
  detail('bridge_kiosk', (m) => {
    m.box(0, 1.296, -0.011, 1.124, 0.135, 0.97, steel);
    m.vent(-0.139, 1.366, -0.139, 0.531, 0.528);
    m.box(-0.149, 1.312, 0.468, 0.658, 0.068, 0.062, amber);
    m.box(0, 0.967, 0.361, 0.562, 0.306, 0.042, glass, 0, 0, -0.28);
    for (let i = -2; i <= 2; i++)
      m.box(i * 0.09, 0.959, 0.394, 0.052, i % 2 ? 0.077 : 0.159, 0.022, i === 1 ? light : ice, 0, 0, -0.28);
    for (const s of sides) {
      m.box(s * 0.474, 0.763, 0.157, 0.1, 0.965, 0.176, hull);
      m.box(s * 0.478, 0.568, 0.251, 0.073, 0.349, 0.044, ice);
      m.beam([s * 0.534, 0.226, -0.489], [s * 0.441, 1.127, -0.218], 0.115, iron);
    }
    m.box(0.319, 1.527, -0.253, 0.214, 0.086, 0.195, brass);
    m.box(0.317, 1.736, -0.25, 0.354, 0.043, 0.063, porcelain);
  });
  detail('collapsible_gantry', (m) => {
    for (const s of sides) {
      for (let j = 0; j < 3; j++) {
        const y = 1.12 + j * 0.646;
        m.beam([s * 3.403, y, 0.399], [s * 3.911, y + 0.627, 0.399], 0.083, porcelain);
        m.beam([s * 3.911, y, -0.399], [s * 3.403, y + 0.627, -0.399], 0.084, steel);
      }
      m.box(s * 3.65, 3.864, 0, 0.579, 0.38, 0.655, iron);
      m.box(s * 3.65, 4.109, 0, 0.403, 0.132, 0.432, amber);
      m.box(s * 3.649, 2.648, 0.435, 0.482, 0.933, 0.171, ink);
      for (let j = 0; j < 3; j++)
        m.plate(s * 3.65, 2.369 + j * 0.278, 0.525, 0.304, 0.171, j === 0 ? mint : j === 1 ? amber : ember);
      // Staggered directional fins on each face of the backlit sign.
      const sign = new Workshop();
      sign.plate(0, 4.18, 0, 5.474, 0.642, ink);
      for (let i = -3; i <= 3; i++) {
        for (const t of sides)
          sign.beam(
            [i * 0.71 - 0.131, 4.18 + t * 0.187, 0.059],
            [i * 0.71 + 0.156, 4.18, 0.059],
            0.094,
            s > 0 ? violet : ice
          );
      }
      m.merge(sign, 0, 0, s * 0.206, 0, s > 0 ? 0 : Math.PI);
      m.box(0, 4.606, s * 0.236, 5.991, 0.089, 0.192, brass);
    }
  });
}

function landmarks(detail: Detail) {
  detail('overwatch_spire', (m) => {
    for (const s of sides)
      for (const t of sides) {
        m.beam([s * 1.359, 0.341, t * 1.359], [s * 0.527, 2.837, t * 0.527], 0.153, steel);
        m.beam([s * 1.073, 1.207, t * 1.073], [s * 0.567, 2.597, t * 0.567], 0.095, trim);
        m.box(s * 1.381, 0.517, t * 1.381, 0.496, 0.417, 0.496, iron);
        m.box(s * 1.381, 0.763, t * 1.381, 0.267, 0.079, 0.267, amber);
      }
    for (const s of sides) {
      m.box(s * 0.456, 1.823, 0.444, 0.113, 1.765, 0.23, hull);
      m.box(s * 0.456, 1.827, 0.574, 0.061, 1.677, 0.071, ice);
      m.vent(s * 1.417, 0.321, 0, 0.649, 1.214);
    }
    m.box(0, 1.736, 0.539, 0.574, 1.632, 0.118, ink);
    for (let i = 0; i < 6; i++) m.plate(0, 1.192 + 0.213 * i, 0.603, 0.418, 0.095, i === 3 ? amber : steel);
    m.drum(0, 3.072, 0, 0.762, 0.103, iron, 12);
  });
  detail(
    'overwatch_spire',
    (m) => {
      for (const s of sides) m.beam([s * 0.543, 0.792, 0.016], [0, 0.772, 0.567], 0.043, steel);
      for (let j = -3; j <= 3; j++)
        m.box(j * 0.147, 0.526, 0.111, 0.058, 0.488, 0.062, j % 2 ? iron : ice, 0, 0, -0.42);
      m.box(0, 0.784, 0.644, 0.14, 0.111, 0.131, light);
    },
    'dish'
  );
  detail('nano_gantry', (m) => {
    for (const s of sides) {
      m.box(s * 1.495, 0.541, 0, 0.818, 0.445, 1.541, iron);
      for (const t of sides) {
        m.beam([s * 1.546, 0.374, t * 1.648], [s * 1.546, 1.571, t * 0.486], 0.175, steel);
        m.box(s * 1.554, 0.479, t * 1.476, 0.457, 0.315, 0.598, hull);
        m.box(s * 1.398, 1.859, t * 0.642, 0.259, 1.209, 0.084, iron);
        m.box(s * 1.398, 1.869, t * 0.685, 0.089, 0.829, 0.05, mint);
        m.box(s * 0.824, 0.337, t * 1.374, 0.128, 0.024, 1.182, ink);
        for (let j = 0; j < 4; j++) m.plate(s * 0.823, 0.351, t * (0.959 + j * 0.269), 0.114, 0.121, safety, true);
      }
      m.addPipe(
        [
          [s * 1.728, 0.685, 0.207],
          [s * 1.913, 0.951, 0.207],
          [s * 1.913, 2.329, 0.207],
          [s * 1.724, 2.631, 0.207],
        ],
        0.084,
        6,
        copper
      );
      m.box(0, 2.762, s * 0.552, 2.187, 0.222, 0.085, ink);
      for (let i = -4; i <= 4; i++) m.box(i * 0.231, 2.757, s * 0.604, 0.134, 0.125, 0.037, i % 2 ? steel : mint);
    }
    m.box(0, 0.327, 0, 1.358, 0.048, 2.305, steel);
    m.plate(0, 0.356, 0, 0.224, 0.852, mint, true);
    m.plate(0, 0.357, 0, 0.853, 0.216, mint, true);
  });
  detail(
    'nano_gantry',
    (m) => {
      m.box(0, -0.214, 0, 0.308, 0.139, 0.633, iron);
      m.box(0, -0.295, 0, 0.116, 0.074, 0.487, mint);
      for (const s of sides) {
        m.box(s * 0.317, -0.457, 0, 0.214, 0.156, 0.24, brass);
        m.beam([0, -0.181, 0], [s * 0.298, -0.456, 0], 0.074, steel);
      }
    },
    'crane'
  );
  detail('skydrop_pad', (m) => {
    for (const s of sides) {
      m.plate(s * 0.347, 0.47, 0, 0.153, 1.182, porcelain, true);
      for (const t of sides) {
        const yaw = Math.atan2(s, t);
        m.box(s * 1.425, 0.819, t * 1.425, 0.898, 0.091, 0.173, steel, yaw);
        m.box(s * 1.457, 0.884, t * 1.457, 0.579, 0.046, 0.089, ice, yaw);
      }
    }
    m.plate(0, 0.47, 0, 0.553, 0.135, porcelain, true);
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12,
        x = Math.sin(a),
        z = Math.cos(a);
      if (i % 6 !== 3) m.box(x * 1.45, 0.431, z * 1.45, 0.19, 0.036, i % 3 ? 0.071 : 0.279, i % 3 ? steel : light, a);
    }
    m.box(-1.641, 1.089, -1.643, 0.533, 0.176, 0.531, hull);
    m.box(-1.647, 1.623, -1.649, 0.486, 0.117, 0.489, amber);
    m.beam([-1.65, 0.415, -0.776], [-1.65, 1.381, -1.588], 0.112, iron);
  });
  detail(
    'skydrop_pad',
    (m) => {
      for (let i = -2; i <= 1; i++) m.box(i * 0.158, 0.246, 0, 0.069, 0.124, 0.079, i % 2 ? brass : ice);
    },
    'radar'
  );
  detail('geo_reactor', (m) => {
    m.drum(0, 1.823, 0, 1.126, 0.09, ink, 12);
    for (const s of sides)
      for (const t of sides) {
        m.drum(s * 1.317, 0.673, t * 1.317, 0.29, 0.701, iron, 7, 0.417);
        m.drum(s * 1.317, 1.031, t * 1.317, 0.313, 0.134, hull, 7);
        m.addPipe(
          [
            [s * 1.317, 1.078, t * 1.317],
            [s * 1.317, 1.542, t * 1.317],
            [s * 1.197, 1.691, t * 1.197],
            [s * 0.702, 1.691, t * 0.702],
          ],
          0.116,
          6,
          copper
        );
        m.drum(s * 1.317, 1.286, t * 1.317, 0.143, 0.121, ice, 6);
      }
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      for (let j = 0; j < 5; j++)
        m.box(
          Math.sin(a) * 1.761,
          0.677 + j * 0.239,
          Math.cos(a) * 1.761,
          0.507,
          0.106,
          0.211,
          j === 2 ? ice : steel,
          a
        );
    }
  });
  detail(
    'geo_reactor',
    (m) => {
      m.drum(0, 0.129, 0, 0.293, 0.007, ink, 8);
      for (let i = 0; i < 6; i++) {
        const a = (i * Math.PI) / 3;
        m.box(Math.cos(a) * 0.851, 0.081, Math.sin(a) * 0.851, 0.15, 0.046, 0.167, i === 0 ? amber : blue, -a, 0, 0.35);
      }
    },
    'turbine'
  );
  detail('sacred_resonator', (m) => {
    m.drum(0, 0.741, 0, 0.709, 0.098, iron, 12);
    m.drum(0, 0.859, 0, 0.431, 0.171, brass, 8, 0.653);
    m.drum(0, 0.952, 0, 0.342, 0.043, mint, 8);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5;
      const face = new Workshop();
      for (let j = 0; j < 3; j++)
        face.box(0, 0.448 + j * 0.083, 1.936 - j * 0.182, 0.817 - j * 0.118, 0.108, 0.276, j % 2 ? porcelain : steel);
      face.box(0, 0.667, 1.213, 0.115, 0.047, 0.377, ice);
      m.merge(face, 0, 0, 0, 0, a);
      const x = Math.sin(a + Math.PI * 0.25),
        z = Math.cos(a + Math.PI * 0.25);
      m.beam([x * 1.776, 0.882, z * 1.776], [x * 1.286, 3.076, z * 1.286], 0.123, brass);
      for (let j = 0; j < 3; j++) {
        const r = 1.673 - j * 0.173;
        m.box(x * r, 1.38 + j * 0.665, z * r, 0.841, 0.116, 0.216, j === 1 ? mint : trim, a + Math.PI * 0.25);
      }
    }
  });
  detail(
    'sacred_resonator',
    (m) => {
      for (const s of sides)
        for (const t of sides) {
          m.beam([s * 0.029, t * 0.716, 0], [s * 0.392, t * 0.033, 0], 0.045, brass);
          m.beam([0, t * 0.716, s * 0.029], [0, t * 0.033, s * 0.392], 0.045, brass);
        }
    },
    'crystal'
  );
  detail('garrison_strongpoint', (m) => {
    // Tie each projecting arcade into the sloped plinth.
    for (let i = 0; i < 4; i++) {
      const face = new Workshop();
      face.box(0, 0.69, 1.419, 1.579, 0.723, 0.496, iron);
      face.box(0, 1.365, 1.413, 1.692, 0.213, 0.732, steel);
      for (const t of sides) {
        face.beam([t * 0.845, 0.387, 1.742], [t * 0.845, 1.655, 1.217], 0.198, hull);
        face.box(t * 0.641, 0.706, 1.676, 0.127, 0.521, 0.071, brass);
      }
      m.merge(face, 0, 0, 0, 0, i * Math.PI * 0.5);
    }
    m.course(0, 1.813, 0, 1.013, 0.196, 1.012, 0.16, iron);
    m.vent(0, 2.009, 0, 0.776, 0.719);
    m.box(-0.796, 3.026, -1.15, 0.171, 0.425, 0.083, trim);
    for (const s of sides) m.cells(s * 0.807, 1.825, 0, 0.443, 1.741);
  });
}

function caches(detail: Detail) {
  detail('singularity_core', (m) => {
    for (const s of sides)
      for (const t of sides) {
        m.beam([s * 0.041, 0.95 + t * 0.614, 0], [s * 0.413, 0.95 + t * 0.049, 0], 0.041, ice);
        m.beam([0, 0.95 + t * 0.614, s * 0.041], [0, 0.95 + t * 0.049, s * 0.413], 0.041, ice);
      }
  });
  detail(
    'singularity_core',
    (m) => {
      // Collar blocks lie in the same tilted local plane as the gyro.
      const joints = new Workshop();
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI * 0.25;
        joints.box(0.749 * Math.sin(a), 0, 0.749 * Math.cos(a), 0.123, 0.074, 0.117, j % 2 ? iron : porcelain, a);
      }
      m.merge(joints, 0, 0, 0, 0.42, 0, 0.28);
    },
    'ring'
  );
  detail('core_socket_ring', (m) => {
    m.drum(0, 0.348, 0, 0.541, 0.051, ink, 12);
    m.drum(0, 0.381, 0, 0.289, 0.035, brass, 8);
    m.drum(0, 0.402, 0, 0.131, 0.022, ice, 6);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      m.box(0.412 * Math.sin(a), 0.382, 0.412 * Math.cos(a), 0.065, 0.036, 0.174, i % 2 ? amber : steel, a);
    }
  });
  detail('supply_drop_pod', (m) => {
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI * 2) / 3;
      const foot = new Workshop();
      foot.beam([0.821, 0.213, 0], [0.58, 1.246, 0], 0.091, steel);
      foot.box(0.721, 1.469, 0, 0.216, 0.099, 0.354, brass);
      foot.box(0.806, 0.641, 0, 0.141, 0.217, 0.186, ink, 0, 0.215);
      foot.box(0.884, 0.679, 0, 0.042, 0.109, 0.114, ice);
      m.merge(foot, 0, 0, 0, 0, -a);
      const hatch = new Workshop();
      hatch.box(0, 0.883, 0.551, 0.453, 0.822, 0.089, iron, 0, 0, -0.107);
      hatch.box(0, 0.881, 0.603, 0.37, 0.632, 0.056, porcelain, 0, 0, -0.107);
      hatch.box(0, 0.88, 0.639, 0.215, 0.199, 0.052, ink);
      hatch.plate(0, 0.883, 0.669, 0.134, 0.052, safety);
      m.merge(hatch, 0, 0, 0, 0, a);
    }
    m.drum(0, 1.659, 0, 0.321, 0.064, steel, 6);
  });
  detail('alloy_pallet', (m) => {
    for (const s of sides) {
      m.box(s * 0.412, 0.492, 0, 0.082, 0.041, 1.009, iron);
      for (const t of sides) {
        m.box(s * 0.414, 0.334, t * 0.52, 0.082, 0.357, 0.06, iron);
        m.box(s * 0.631, 0.212, t * 0.484, 0.178, 0.122, 0.167, copper);
        m.plate(s * 0.629, 0.278, t * 0.478, 0.113, 0.069, brass, true);
      }
      m.plate(s * 0.221, 0.703, 0, 0.142, 0.27, steel, true);
      m.plate(s * 0.221, 0.707, 0, 0.064, 0.175, amber, true);
    }
  });
  detail('vitrix_canister', (m) => {
    for (const s of sides) {
      m.drum(s * 0.361, 0.31, 0, 0.286, 0.071, ink, 8);
      m.plate(s * 0.361, 0.237, 0.48, 0.244, 0.063, s < 0 ? mint : ice, true);
      for (const t of sides) {
        m.box(s * 0.393, 0.581, t * 0.314, 0.136, 0.655, 0.078, brass);
        m.box(s * 0.393, 0.44, t * 0.342, 0.151, 0.125, 0.054, ink);
      }
    }
    m.box(0, 0.573, 0.323, 0.389, 0.227, 0.078, steel);
    m.plate(0, 0.571, 0.365, 0.301, 0.151, ink);
    for (let j = -1; j <= 1; j++) m.plate(j * 0.088, 0.578, 0.37, 0.047, 0.081, j === 0 ? amber : mint);
  });
  detail('nano_kit', (m) => {
    for (const s of sides) {
      m.box(0, 0.436, s * 0.519, 0.642, 0.101, 0.116, iron);
      for (const t of sides) {
        m.box(t * 0.391, 0.32, s * 0.557, 0.158, 0.281, 0.12, steel);
        m.box(t * 0.388, 0.549, s * 0.41, 0.124, 0.143, 0.142, brass);
        m.plate(t * 0.386, 0.626, s * 0.409, 0.077, 0.079, ink, true);
      }
      m.plate(s * 0.411, 0.627, 0, 0.063, 0.52, mint, true);
    }
    m.plate(0, 0.511, 0.512, 0.421, 0.168, glass);
    m.plate(0, 0.51, 0.516, 0.181, 0.049, mint);
    m.plate(0, 0.511, 0.517, 0.056, 0.157, mint);
  });
  detail('combat_chip', (m) => {
    const chip = new Workshop();
    for (const s of sides) {
      chip.box(s * 0.256, 0.052, 0, 0.046, 0.558, 0.154, brass);
      for (let j = 0; j < 4; j++) chip.box(s * 0.146, -0.178 + j * 0.087, 0, 0.156, 0.039, 0.174, ink);
      for (let j = 0; j < 3; j++) chip.box(s * 0.328, -0.138 + j * 0.126, 0, 0.067, 0.044, 0.091, brass);
    }
    m.merge(chip, 0, 0.78, 0, 0.18, 0.35);
    for (const s of sides) for (const t of sides) m.box(s * 0.391, 0.301, t * 0.24, 0.127, 0.119, 0.148, copper);
  });
  detail('corporate_vault', (m) => {
    for (const s of sides) {
      m.box(s * 0.819, 1.057, 1.383, 0.132, 1.247, 0.204, iron);
      m.box(s * 0.812, 1.057, 1.495, 0.067, 1.061, 0.056, amber);
      m.box(s * 1.379, 1.128, 0, 0.123, 0.979, 1.667, ink);
      for (let i = -2; i <= 2; i++) m.box(s * 1.486, 1.128, i * 0.304, 0.145, 0.807, 0.227, i === 0 ? brass : steel);
      for (const t of sides) {
        m.vent(s * 0.743, 2.221, t * 0.667, 0.516, 0.743);
        m.box(s * 1.383, 1.734, t * 1.361, 0.342, 0.148, 0.347, copper);
        m.plate(s * 1.252, 1.981, t * 1.252, 0.242, 0.169, amber, true);
      }
    }
    for (let j = 0; j < 8; j++) {
      const a = (j * Math.PI) / 4;
      m.box(0.406 * Math.sin(a), 1.024 + 0.406 * Math.cos(a), 1.545, 0.093, 0.234, 0.106, steel, 0, -a);
    }
    m.drum(0, 2.324, 0, 0.576, 0.054, brass, 10);
  });
}

// Append in each part's own coordinates. Retain the original mesh object:
// model.mesh aliases parts.body.mesh, and animated parts keep their pivots.
export function detailExpansion(models: ModelMap<CpuMesh>): void {
  const detail: Detail = (id, draw, part = 'body') => {
    const mesh = models[id].parts[part].mesh;
    const m = new Workshop();
    m.merge(mesh);
    draw(m);
    Object.assign(mesh, m.build());
  };
  flightHardware(detail);
  freightRail(detail);
  crossings(detail);
  landmarks(detail);
  caches(detail);
}
