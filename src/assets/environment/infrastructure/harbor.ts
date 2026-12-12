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
  moss,
  lime,
  leaf,
} from '../workshop.js';
import { type Designs, sides, display, vermilion, ladder, arch, ring } from './fixtures.js';

function lanternGate(m: Workshop, festival = false) {
  for (const s of sides) {
    const x = s * 1.517;
    m.drum(x, 0.147, 0, 0.206, 0.294, iron, 6, 0.28);
    m.drum(x, 1.416, 0, 0.116, 2.296, festival ? trim : vermilion, 6, 0.16);
    m.box(x, 0.411, 0, 0.321, 0.091, 0.307, brass);
    m.beam([x, 1.996, 0], [x * 0.712, 2.471, 0], 0.087, festival ? copper : hull);
    m.box(x, 2.561, 0, 0.403, 0.307, 0.366, hull);
    m.box(s * 1.499, 2.784, 0, 0.877, 0.155, 0.412, iron, 0, s * 0.175);
    m.box(s * 1.505, 2.876, 0, 0.89, 0.054, 0.43, festival ? secondary : primary, 0, s * 0.176);
  }
  m.box(0, 2.311, 0, 3.478, 0.104, 0.236, trim);
  m.box(0, 2.665, 0, 2.242, 0.217, 0.34, hull);
  m.box(0, 2.794, 0, 2.238, 0.058, 0.401, festival ? secondary : primary);
  display(m, { x: 0, y: 2.55, z: 0.26, w: 1.65, h: 0.36, slotType: 'marquee' }, amber);
  for (const x of festival ? [-1.077, -0.561, 0, 0.561, 1.077] : [-0.912, 0, 0.912]) {
    const y = 2.078 + Math.abs(x) * 0.08;
    if (festival) m.box(x, y, 0, 0.19, 0.191, 0.127, x === 0 ? light : amber, 0, 0.785);
    else m.drum(x, y, 0, 0.127, 0.244, amber, 6, 0.104);
    m.box(x, y - 0.132, 0, 0.106, 0.058, 0.112, copper);
    m.box(x, (y + 2.353) * 0.5, 0, 0.048, 2.353 - y, 0.05, iron);
  }
}

export const harbor: Designs = {
  harborQuayWall(m) {
    m.course(0, 0, -0.056, 2.85, 1.106, 1.473, 0.146, concrete);
    m.box(0, 1.164, 0, 2.85, 0.116, 1.62, steel);
    for (const x of [-0.971, 0, 0.971]) {
      m.box(x, 0.546, 0.705, 0.35, 1.058, 0.116, iron);
      arch(m, x, 0.637, 0.775, 0.264, 0.264, 0.088, 0.122, [ink], 9, Math.PI * 2);
      m.drum(x, 1.346, 0.413, 0.101, 0.247, iron, 6, 0.134);
      m.drum(x, 1.477, 0.413, 0.176, 0.068, brass, 6);
    }
    ladder(m, -0.49, 0.177, 0.814, 1.044, copper);
    for (let i = -3; i <= 3; i++) m.plate(i * 0.357, 1.226, 0.681, 0.197, 0.152, i % 2 ? ink : brass, true);
  },
  harborBeaconLighthouse(m) {
    m.drum(0, 0.219, 0, 1.146, 0.438, concrete, 8, 1.38);
    m.drum(0, 0.628, 0, 0.882, 0.428, iron, 8, 1.05);
    m.drum(0, 2.019, 0, 0.462, 2.435, hull, 10, 0.823);
    for (const y of [1.542, 2.484]) m.drum(0, y, 0, 0.964 - y * 0.144, 0.229, vermilion, 10, 0.997 - y * 0.144);
    m.box(0, 0.956, 0.798, 0.412, 0.929, 0.152, iron);
    m.plate(0, 1.161, 0.877, 0.248, 0.175, amber);
    m.drum(0, 3.166, 0, 0.763, 0.249, trim, 10, 0.451);
    m.drum(0, 3.355, 0, 0.82, 0.131, iron, 10);
    m.drum(0, 3.771, 0, 0.436, 0.699, primary, 10, 0.461);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      m.box(0.45 * Math.cos(a), 3.747, 0.45 * Math.sin(a), 0.055, 0.724, 0.056, ink);
      // The harbor plaque occupies the two forward railing bays.
      if (i !== 2) m.box(0.739 * Math.cos(a), 3.537, 0.739 * Math.sin(a), 0.039, 0.278, 0.039, brass);
      if (i !== 1 && i !== 2) {
        const b = a + Math.PI / 4;
        m.beam(
          [0.739 * Math.cos(a), 3.672, 0.739 * Math.sin(a)],
          [0.739 * Math.cos(b), 3.672, 0.739 * Math.sin(b)],
          0.038,
          brass
        );
      }
    }
    m.drum(0, 4.21, 0, 0.218, 0.282, hull, 10, 0.688);
    m.drum(0, 4.4, 0, 0.18, 0.114, trim);
    m.drum(0, 4.683, 0, 0.041, 0.469, { ...amber, blinkMode: BLINK_MODE.BEACON_40CPM }, 6, 0.082);
    display(m, { x: 0, y: 3.7, z: 0.62, w: 1.1, h: 0.44, slotType: 'harbor' });
  },
  mooredCargoBarge(m) {
    m.course(0, 0, 0, 1.802, 0.25, 3.137, 0.299, vermilion);
    m.course(0, 0.221, 0, 1.95, 0.372, 3.35, 0.342, iron);
    m.course(0, 0.592, 0, 1.749, 0.065, 3.138, 0.339, steel);
    for (const s of sides) {
      const x = s * 0.367;
      m.box(x, 0.946, -0.426, 0.677, 0.587, 1.694, s === 1 ? copper : hull);
      for (let i = -3; i <= 3; i++) m.box(x, 0.951, -0.426 + i * 0.223, 0.704, 0.513, 0.047, s === 1 ? brass : trim);
      for (const z of [-0.87, 0.071, 1.055]) m.box(s * 0.904, 0.448, z, 0.162, 0.404, 0.196, ink);
      m.box(s * 0.595, 0.778, 1.153, 0.108, 0.328, 0.126, iron);
    }
    m.course(0, 0.661, 1.023, 1.097, 0.448, 0.783, 0.107, hull);
    m.course(0, 1.105, 1.023, 1.163, 0.278, 0.805, 0.143, glass);
    m.box(0, 1.41, 1.023, 1.218, 0.065, 0.887, trim);
    m.box(-0.363, 1.513, 1.01, 0.071, 0.184, 0.061, steel);
    m.box(-0.363, 1.632, 1.01, 0.153, 0.102, 0.151, amber);
    m.box(0, 1.159, -1.417, 0.092, 0.999, 0.092, iron);
    m.beam([0, 1.577, -1.412], [0.489, 1.381, -0.089], 0.094, brass);
    m.beam([0, 0.987, -1.412], [0.29, 1.442, -0.611], 0.065, steel);
  },
  floatingChannelBuoy(m) {
    m.drum(0, 0.131, 0, 0.678, 0.262, vermilion, 6, 0.84);
    m.drum(0, 0.309, 0, 0.622, 0.106, porcelain, 6, 0.676);
    m.drum(0, 0.417, 0, 0.472, 0.129, iron, 6, 0.634);
    for (let i = 0; i < 4; i++) {
      const a = i * Math.PI * 0.5,
        c = Math.cos(a),
        s = Math.sin(a);
      m.beam([0.431 * c, 0.416, 0.431 * s], [0.138 * c, 1.409, 0.138 * s], 0.072, steel);
      m.beam([0.431 * c, 0.416, 0.431 * s], [-0.128 * s, 1.429, 0.128 * c], 0.042, brass);
    }
    m.drum(0, 1.454, 0, 0.249, 0.105, iron, 6);
    m.drum(0, 1.633, 0, 0.139, 0.271, mint, 6, 0.169);
    m.drum(0, 1.841, 0, 0.044, 0.162, copper, 6, 0.194);
  },
  acidSluiceGate(m) {
    for (const s of sides) {
      const x = s * 1.241;
      m.course(x, 0, 0, 0.575, 2.311, 1.12, 0.122, concrete);
      m.box(x, 1.106, 0.546, 0.287, 1.74, 0.119, hull);
      for (let i = 0; i < 5; i++)
        m.plate(x, 0.715 + i * 0.232, 0.612, i % 2 ? 0.134 : 0.222, 0.069, i === 4 ? mint : porcelain);
      m.drum(0.716 * s, 1.972, 0, 0.057, 1.804, steel, 6);
      m.drum(0.716 * s, 2.693, 0, 0.126, 0.184, copper, 6);
      m.box(0.716 * s, 1.687, 0, 0.205, 0.188, 0.477, brass);
    }
    m.box(0, 0.906, 0, 2.01, 1.55, 0.352, iron);
    for (let i = 0; i < 5; i++) m.box(0, 0.334 + i * 0.263, 0.182, 1.909, 0.122, 0.088, i === 3 ? mint : steel);
    m.box(0, 2.44, 0, 3.003, 0.31, 0.855, trim);
    m.vent(0, 2.597, 0, 1.002, 0.52);
    m.box(0, 2.434, 0.433, 0.852, 0.094, 0.071, amber);
  },
  neonLanternArch: (m) => lanternGate(m),
  festivalDiamondArch: (m) => lanternGate(m, true),
  steamVentGrate(m) {
    m.course(0, 0, 0, 1.72, 0.101, 1.72, 0.217, steel);
    m.plate(0, 0.105, 0, 1.41, 1.41, ink, true);
    for (let i = -3; i <= 3; i++) m.box(0, 0.127, 0.196 * i, 1.318, 0.034, 0.093, i % 2 ? iron : steel);
    for (const s of sides) {
      m.plate(s * 0.766, 0.107, 0, 0.079, 0.629, copper, true);
      m.plate(s * 0.534, 0.107, s * 0.757, 0.156, 0.08, mint, true);
      m.box(s * 0.428, 0.136, 0, 0.044, 0.028, 1.379, steel);
    }
  },
  hologramProjectorPad(m) {
    m.drum(0, 0.064, 0, 1.15, 0.128, iron, 8, 1.28);
    m.drum(0, 0.136, 0, 0.673, 0.059, glass, 8, 0.769);
    ring(m, 0, 0.143, 0, 0.983, 0.072, 0.046, [primary, primary, trim], 12);
    for (const s of sides) for (const z of sides) m.box(0.679 * s, 0.157, 0.679 * z, 0.221, 0.119, 0.193, hull, 0.785);
    m.drum(0, 0.194, 0, 0.298, 0.091, primary, 6, 0.391);
    // Preserve the free space above the lens for the projected news plate.
    m.addPrism(0, 0.409, 0, 5, 0.226, 0, 0.239, mint);
    m.addPrism(0, 0.664, 0, 5, 0, 0.226, 0.314, primary);
  },
  overgrownConservatoryArch(m) {
    for (const s of sides) {
      const x = s * 1.554;
      m.course(x, 0, -0.018, 0.509, 0.367, 1.299, 0.087, concrete);
      for (const z of [-0.432, 0.432]) m.box(x, 1.139, z, 0.146, 1.789, 0.153, trim);
      arch(m, 0, 1.931, 0.427 * s, 1.622, 0.762, 0.106, 0.128, [hull, trim], 10);
      m.box(x, 1.253, 0, 0.095, 0.141, 1.004, primary);
    }
    for (let i = -3; i <= 3; i++) {
      const x = 0.437 * i,
        y = 2.637 - 0.173 * x * x,
        z = i % 2 ? 0.201 : -0.196;
      m.box(x, y, 0, 0.12, 0.111, 1.055, hull);
      m.drum(x, y + 0.081, z, 0.231, 0.292, i % 2 ? leaf : moss, 6, 0.391);
      m.drum(x + 0.103, y + 0.161, -z, 0.119, 0.154, i % 2 ? lime : moss, 5, 0.243);
    }
    for (const x of [-1.312, -1.054, 0.886, 1.318]) {
      m.drum(x, 2.009, 0.518, 0.096, 0.716, leaf, 5, 0);
      m.box(x, 2.178, 0.556, 0.095, 0.079, 0.113, mint);
    }
  },
};
