import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  ink,
  iron,
  steel,
  concrete,
  porcelain,
  copper,
  brass,
  hull,
  trim,
  primary,
  secondary,
  amber,
  mint,
  light,
  glass,
  blue,
  leaf,
  lime,
} from '../workshop.js';
import { type Designs, sides, display, infrastructureScreens, red, vermilion, ladder, ring } from './fixtures.js';

function dispensers(m: Workshop, fresh = false) {
  m.course(0, 0, 0, 2.35, 0.134, 1.15, 0.115, concrete);
  const flavors = [primary, secondary, mint];
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.692,
      tint = flavors[i];
    m.course(x, 0.13, -0.069, 0.656, 1.143, 0.802, 0.076, fresh ? porcelain : hull);
    m.plate(x, 0.731, 0.336, 0.504, 0.449, ink);
    m.plate(x, 0.318, 0.336, 0.356, 0.116, ink);
    for (let j = 0; j < 3; j++) {
      const dx = x + (j - 1) * 0.139;
      m.plate(dx, 0.858, 0.342, 0.102, 0.104, tint);
      m.plate(dx, 0.63, 0.342, 0.101, 0.104, flavors[(i + j) % 3]);
      m.plate(dx, 0.755, 0.342, 0.05, 0.023, light);
    }
    m.box(x, 0.432, 0.36, 0.397, 0.067, 0.1, steel);
    if (fresh) m.drum(x, 0.191, 0.465, 0.085, 0.162, i === 1 ? leaf : lime, 6, 0.126);
  }
  m.box(0, 1.393, 0.012, 2.25, 0.133, 1.041, fresh ? copper : trim);
  m.box(0, 1.446, 0.003, 2.125, 0.071, 0.879, iron);
  if (fresh)
    for (let j = 0; j < 7; j++)
      m.box((j - 3) * 0.299, 1.476, 0.301, 0.281, 0.056, 0.499, j % 2 ? porcelain : blue, 0, 0, 0.137);
  else m.vent(0.423, 1.378, -0.115, 0.831, 0.414);
  m.box(0, 1.185, 0.359, 2.063, 0.33, 0.18, steel);
  display(m, { x: 0, y: 1.15, z: 0.58, w: 1.85, h: 0.32, slotType: 'marquee' }, fresh ? mint : primary);
}

export const utility: Designs = {
  utilityPowerPylon(m) {
    for (const s of sides) {
      for (const t of sides) {
        m.box(s * 0.52, 0.105, t * 0.52, 0.34, 0.21, 0.34, concrete);
        m.beam([s * 0.52, 0.165, t * 0.52], [s * 0.11, 3.704, t * 0.11], 0.094, steel);
        m.beam([s * 0.504, 0.314, t * 0.504], [s * 0.009, 1.415, t * 0.352], 0.056, iron);
        m.beam([s * 0.262, 2.508, t * 0.25], [s * 0.35, 1.415, t * -0.353], 0.061, iron);
      }
    }
    for (const [y, w] of [
      [1.415, 0.826],
      [2.51, 0.574],
      [3.632, 0.337],
    ])
      m.box(0, y, 0, w, 0.105, w, iron);
    for (const [y, w] of [
      [2.65, 2.35],
      [3.35, 1.75],
    ]) {
      m.box(0, y, 0, w, 0.093, 0.16, steel);
      for (const s of sides) {
        const x = s * (w * 0.5 - 0.094);
        m.beam([x, y, 0], [s * 0.159, y + 0.368, 0], 0.075, steel);
        m.drum(x, y - 0.199, 0, 0.076, 0.311, { ...mint, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE }, 5, 0.092);
        m.box(x, y - 0.181, 0, 0.179, 0.052, 0.18, porcelain);
      }
    }
    m.drum(0, 3.866, 0, 0.039, 0.572, { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE }, 6, 0.097);
  },
  pipelineSegmentRun(m) {
    for (const x of [-0.98, 0.98]) {
      m.box(x, 0.11, 0, 0.28, 0.22, 1.38, concrete);
      m.box(x, 0.357, 0, 0.212, 0.319, 1.158, iron);
    }
    for (const s of sides) {
      const z = s * 0.364;
      m.addCylinder(0, 0.632, z, 0.231, 0.231, 2.75, 8, { ...steel, axis: 'x' });
      m.box(0, 0.862, z, 2.734, 0.039, 0.076, { ...mint, blinkMode: BLINK_MODE.PIPELINE_PULSE });
      for (const x of [-0.98, 0.98]) m.addCylinder(x, 0.632, z, 0.279, 0.279, 0.115, 8, { ...copper, axis: 'x' });
    }
    m.box(0, 0.539, 0, 0.472, 0.65, 1.087, iron);
    m.box(0, 0.911, 0, 0.487, 0.097, 1.163, brass);
    for (let i = -2; i <= 2; i++) m.plate(0, 0.964, i * 0.208, 0.28, 0.114, iron, true);
  },
  pipelineJunctionValve(m) {
    m.course(0, 0, 0, 2.45, 0.176, 2.25, 0.18, concrete);
    m.drum(-0.39, 0.694, 0, 0.456, 1.071, iron, 8, 0.558);
    m.drum(-0.39, 1.328, 0, 0.242, 0.208, copper, 8, 0.485);
    m.drum(-0.39, 1.525, 0, 0.083, 0.217, steel);
    ring(m, -0.39, 1.707, 0, 0.342, 0.06, 0.083, [{ ...red, blinkMode: BLINK_MODE.VALVE_INDICATOR }], 8);
    for (const angle of [0, Math.PI * 0.5]) m.box(-0.39, 1.695, 0, 0.615, 0.054, 0.063, vermilion, angle);
    for (const s of sides) {
      const z = s * 0.448;
      m.drum(0.614, 0.608, z, 0.256, 0.876, copper, 8, 0.286);
      m.drum(0.614, 1.096, z, 0.289, 0.106, iron);
      m.addPipe(
        [
          [-0.391, 0.782, 0],
          [0.32, 0.832, z],
          [0.621, 0.832, z],
        ],
        0.086,
        6,
        steel
      );
      m.addPipe(
        [
          [0.601, 1.136, z],
          [0.601, 1.338, z],
          [0.601, 1.338, 0],
        ],
        0.062,
        5,
        brass
      );
    }
    m.box(0.601, 1.336, 0, 0.174, 0.175, 0.181, { ...amber, blinkMode: BLINK_MODE.VALVE_INDICATOR });
    m.box(-0.36, 0.82, 0.453, 0.506, 0.504, 0.118, steel);
    m.addCylinder(-0.39, 0.836, 0.508, 0.156, 0.156, 0.044, 8, { ...porcelain, axis: 'z' });
    m.box(-0.36, 0.858, 0.534, 0.117, 0.027, 0.009, vermilion, 0, 0.72);
  },
  industrialFlareStack(m) {
    m.course(0, 0, 0, 2.1, 0.22, 2.1, 0.19, concrete);
    m.course(0, 0.22, 0, 1.31, 0.632, 1.28, 0.141, iron);
    m.drum(0, 2.46, 0, 0.162, 3.33, steel, 8, 0.381);
    for (const s of sides) {
      m.beam([s * 0.725, 0.22, 0], [s * 0.252, 1.69, 0], 0.107, copper);
      m.drum(0, 2.7 + s * 0.9, 0, 0.394, 0.108, copper);
    }
    m.drum(0, 2.74, 0, 0.456, 0.091, iron);
    ladder(m, 0.012, 0.365, 0.443, 3.27, brass);
    m.drum(0, 4.124, 0, 0.323, 0.302, ink, 8, 0.191);
    for (const s of sides) m.addPrism(0.146 * s, 4.521, 0, 5, 0, 0.183, 0.529, { ...red, topOffsetX: s * 0.162 });
    m.addPrism(0, 4.644, 0, 7, 0, 0.255, 0.761, { ...amber, topOffsetX: 0.104, topOffsetZ: 0.073 });
  },
  craneGantryRail(m) {
    m.course(0, 0, 0, 3, 0.159, 2.5, 0.139, concrete);
    for (const s of sides) {
      const x = s * 1.15;
      m.box(x, 0.238, 0, 0.243, 0.16, 2.288, iron);
      for (const z of [-0.891, 0.891]) {
        m.box(x, 0.395, z, 0.341, 0.212, 0.451, hull);
        m.beam([x, 0.452, z], [x, 3.11, z * 0.332], 0.191, trim);
        m.box(x, 0.914, z * 0.876, 0.218, 0.121, 0.271, secondary);
      }
      m.box(x, 3.093, 0, 0.322, 0.214, 1.382, iron);
      m.beam([x, 2.481, 0], [x * 0.542, 3.199, 0], 0.128, copper);
    }
    m.box(0, 3.301, 0, 2.965, 0.327, 0.76, hull);
    for (const s of sides) {
      m.box(0, 3.256, s * 0.388, 2.657, 0.092, 0.056, primary);
      m.box(0.228 + s * 0.32, 2.528, 0, 0.041, 1.039, 0.057, ink);
    }
    m.box(0.228, 3.05, 0, 0.918, 0.257, 0.561, steel);
    m.box(0.228, 1.945, 0, 1.008, 0.224, 0.678, copper);
    for (let i = -2; i <= 2; i++) m.box(0.228 + 0.168 * i, 1.945, 0.342, 0.081, 0.201, 0.022, brass, 0, 0.35);
    m.box(-0.948, 2.978, 0.59, 0.625, 0.641, 0.595, hull);
    m.box(-0.948, 3.058, 0.608, 0.643, 0.274, 0.612, glass);
    m.box(-0.948, 3.293, 0.591, 0.737, 0.082, 0.7, trim);
  },
  storageTankCluster(m) {
    m.course(0, 0, 0, 2.85, 0.171, 2.45, 0.162, concrete);
    for (const [x, z, h] of [
      [-0.706, -0.484, 1.37],
      [0.706, -0.484, 1.37],
      [0, 0.527, 1.619],
    ]) {
      m.drum(x, 0.17 + h * 0.5, z, 0.489, h, hull, 10, 0.513);
      m.drum(x, 0.26 + h, z, 0.309, 0.191, trim, 10, 0.5);
      m.drum(x, 0.374 + h, z, 0.185, 0.087, iron);
      for (const r of [0.247, 0.784]) m.drum(x, 0.17 + h * r, z, 0.513, 0.09, r < 0.5 ? iron : red, 10);
      m.box(x - 0.264, 0.777, z + 0.411, 0.081, 0.817, 0.106, steel);
    }
    m.addPipe(
      [
        [-0.7, 1.645, -0.484],
        [-0.7, 1.645, 0.521],
        [0, 1.645, 0.521],
        [0.7, 1.645, 0.521],
        [0.7, 1.645, -0.484],
      ],
      0.071,
      6,
      copper
    );
    ladder(m, 0, 0.214, 1.049, 1.683, brass);
    m.box(0, 2.048, 0.527, 0.104, 0.127, 0.099, amber);
  },
  convoyWreckTruck(m) {
    m.course(0, 0.02, 0, 1.595, 0.11, 2.741, 0.214, iron);
    for (const s of sides)
      for (const z of [-0.918, -0.312, 0.823]) {
        const detached = s === 1 && z > 0;
        m.addCylinder(s * (detached ? 0.662 : 0.533), 0.259, z, 0.227, 0.227, 0.204, 7, {
          ...ink,
          axis: 'x',
          rot: [0, detached ? 0.301 : 0, 0],
        });
        m.addCylinder(s * (detached ? 0.727 : 0.638), 0.259, z, 0.126, 0.126, 0.046, 6, { ...steel, axis: 'x' });
      }
    m.box(0, 0.442, -0.026, 1.091, 0.193, 2.494, steel);
    // Split windscreen, buckled bumper and spilled goods.
    m.box(-0.051, 0.651, 0.781, 1.141, 0.243, 0.947, copper, 0.054, 0.071);
    m.box(-0.069, 0.832, 0.719, 1.023, 0.328, 0.726, glass, 0.054, 0.074);
    m.box(-0.081, 1, 0.728, 1.104, 0.084, 0.839, iron, 0.054, 0.074);
    m.box(-0.051, 0.831, 1.105, 0.054, 0.318, 0.083, iron, 0, -0.42);
    m.box(0.066, 0.459, 1.29, 1.247, 0.115, 0.119, iron, 0.029, -0.084);
    m.plate(0.301, 0.638, 1.285, 0.184, 0.09, amber);
    for (const s of sides) m.box(0.514 * s, 0.684, -0.446, 0.093, 0.405, 1.599, copper, 0.055, s * 0.172);
    m.box(-0.251, 0.773, -0.628, 0.473, 0.508, 0.861, steel, 0.237, 0.108);
    m.box(0.153, 0.654, -0.223, 0.493, 0.322, 0.463, brass, -0.391, 0.238);
    m.box(0.405, 0.481, -1.043, 0.497, 0.704, 0.413, copper, 0.172, -0.381);
  },
  checkpointBarricade(m) {
    for (const s of sides) {
      m.course(s * 0.772, 0, 0, 0.931, 0.459, 0.527, 0.078, concrete);
      m.box(s * 0.958, 0.8, 0, 0.138, 0.893, 0.161, iron);
      m.plate(s * 0.774, 0.294, 0.268, 0.655, 0.106, amber);
      m.box(s * 0.958, 1.287, 0, 0.188, 0.193, 0.2, s === 1 ? mint : red);
    }
    m.box(-0.78, 0.427, 0.246, 0.429, 0.442, 0.089, iron);
    m.plate(-0.78, 0.431, 0.296, 0.289, 0.076, amber);
    m.box(0, 0.875, 0.133, 2.012, 0.167, 0.11, porcelain, 0, 0.151);
    for (let i = -3; i <= 3; i++) m.box(0.251 * i, 0.875 + 0.038 * i, 0.133, 0.126, 0.17, 0.117, vermilion, 0, 0.151);
    m.addCylinder(-0.936, 0.73, 0.159, 0.149, 0.149, 0.216, 8, { ...iron, axis: 'z' });
  },
  fuelCanopyBay(m) {
    m.course(0, 0, 0, 2.75, 0.151, 2.15, 0.195, concrete);
    for (const s of sides) {
      const x = s * 0.668;
      m.box(x, 1.03, -0.291, 0.202, 1.741, 0.223, steel);
      m.course(x, 0.151, 0, 0.463, 0.952, 0.565, 0.071, trim);
      m.plate(x, 0.814, 0.287, 0.361, 0.224, ink);
      m.plate(x, 0.852, 0.292, 0.236, 0.068, amber);
      m.plate(x, 0.738, 0.292, 0.196, 0.028, mint);
      m.box(x, 0.397, 0, 0.474, 0.107, 0.579, hull);
      m.addPipe(
        [
          [x, 0.896, 0.046],
          [x + 0.361 * s, 0.862, 0.091],
          [x + 0.437 * s, 0.383, 0.081],
          [x + 0.298 * s, 0.282, 0.191],
          [x + 0.22 * s, 0.623, 0.183],
        ],
        0.039,
        5,
        ink
      );
      m.box(x, 1.766, 0.391, 0.484, 0.048, 0.169, light);
    }
    m.course(0, 1.804, 0, 2.69, 0.324, 1.831, 0.155, hull);
    m.box(0, 2.104, 0, 2.723, 0.115, 1.871, trim);
    m.box(0, 1.967, -0.925, 2.47, 0.085, 0.053, secondary);
    display(m, infrastructureScreens.fuelCanopyBay[0]);
    m.cells(0, 2.162, 0.046, 2.37, 1.372, 7);
  },
  vendingKioskRow: (m) => dispensers(m),
  freshJuiceRow: (m) => dispensers(m, true),
  concreteRetainingWall(m) {
    m.course(0, 0, -0.18, 2.75, 0.774, 1.15, 0.107, concrete);
    m.box(0, 1.032, -0.334, 2.66, 0.555, 0.732, steel);
    for (const x of [-1.05, -0.407, 0.407, 1.05]) {
      m.box(x, 0.632, 0.295, 0.237, 1.292, 0.336, concrete, 0, 0, -0.354);
      m.box(x, 1.248, 0.054, 0.245, 0.126, 0.263, iron);
    }
    for (const x of [-0.696, 0, 0.696]) {
      m.plate(x, 0.537, 0.401, 0.187, 0.105, ink);
      m.plate(x, 0.273, 0.401, 0.12, 0.415, iron);
    }
    m.box(0, 1.397, -0.354, 2.719, 0.17, 0.798, porcelain);
    for (let i = -2; i <= 2; i++) m.plate(i * 0.512, 1.486, -0.354, 0.466, 0.612, concrete, true);
    m.box(0, 1.224, -0.025, 2.666, 0.063, 0.146, iron);
  },
  supplyHelipad(m) {
    m.drum(0, 0.056, 0, 1.493, 0.112, concrete, 8, 1.58);
    m.drum(0, 0.124, 0, 1.371, 0.034, ink, 12);
    ring(m, 0, 0.145, 0, 1.237, 0.047, 0.012, [steel, steel, steel, mint], 16);
    for (const s of sides) {
      m.plate(s * 0.333, 0.147, 0, 0.157, 1.049, secondary, true);
      for (const t of sides) {
        m.box(s * 0.974, 0.156, t * 0.974, 0.13, 0.073, 0.135, mint, 0.785);
        m.plate(s * 0.889, 0.15, t * 0.159, 0.147, 0.063, porcelain, true);
      }
    }
    m.plate(0, 0.147, 0, 0.524, 0.159, secondary, true);
  },
};
