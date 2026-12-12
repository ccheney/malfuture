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
}
