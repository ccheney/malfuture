import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  paint,
  ink,
  steel,
  iron,
  porcelain,
  brass,
  copper,
  cedar,
  light,
  glass,
  blue,
  mint,
  beacon,
} from '../workshop.js';
import { type District, clerestory, fan, cargo, shutter, vault, enamel, vermilion } from './fixtures.js';

const tidal = paint([0.047, 0.262, 0.325], 0.11);
function pier(m: Workshop) {
  m.foot(2.08, 2.03);
  m.plate(0, 0.174, 0, 1.867, 1.877, tidal, true);
  for (let i = 0; i < 10; i++) m.plate(0, 0.182, -0.84 + i * 0.18, 1.871, 0.165, i % 3 ? cedar : copper, true);
  for (const s of [-1, 1])
    for (const t of [-1, 1]) {
      m.drum(s * 0.865, 0.19, t * 0.861, 0.075, 0.32, iron, 6);
      m.drum(s * 0.865, 0.35, t * 0.861, 0.087, 0.053, porcelain, 6);
    }
}

export const wharf: District = {
  worksTideCrane(m) {
    m.foot(2.39, 2.31);
    for (const s of [-1, 1]) {
      m.box(s * 0.912, 0.22, 0, 0.112, 0.117, 2.02, steel);
      for (const t of [-1, 1]) {
        m.box(s * 0.91, 0.365, t * 0.75, 0.251, 0.23, 0.47, ink);
        m.beam([s * 0.91, 0.411, t * 0.75], [s * 0.313, 2.44, t * 0.315], 0.152, brass);
        m.beam([s * 0.722, 1.041, t * 0.61], [s * 0.365, 2.29, -t * 0.33], 0.068, iron);
        m.box(s * 0.314, 3.09, t * 0.315, 0.107, 1.34, 0.112, brass);
      }
      for (let i = 0; i < 3; i++) {
        const a = (i % 2 ? 1 : -1) * 0.31;
        m.beam([a, 2.431 + i * 0.433, s * 0.315], [-a, 2.864 + i * 0.433, s * 0.315], 0.055, porcelain);
      }
    }
    m.box(0, 2.412, 0, 1.036, 0.167, 1.027, iron);
    m.drum(0, 3.78, 0, 0.59, 0.174, steel);
    // Counterweight, hoist and its slung container turn as one assembly.
    const start = m.vertexCount;
    m.box(0, 3.991, 0, 0.56, 0.276, 2.17, brass);
    m.box(0, 3.715, -0.849, 0.68, 0.445, 0.45, iron);
    m.box(-0.39, 3.826, 0.274, 0.386, 0.491, 0.624, enamel);
    m.box(-0.39, 3.914, 0.274, 0.401, 0.186, 0.642, glass);
    m.box(-0.39, 4.081, 0.274, 0.436, 0.083, 0.711, porcelain);
    for (const s of [-1, 1]) {
      m.beam([s * 0.219, 4.05, -0.308], [s * 0.132, 5.26, -0.308], 0.098, brass);
      m.beam([s * 0.134, 5.21, -0.308], [s * 0.241, 4.093, 0.99], 0.037, ink);
      m.beam([s * 0.134, 5.21, -0.308], [s * 0.241, 4.093, -0.989], 0.035, ink);
      m.box(s * 0.266, 2.996, 0.934, 0.028, 1.781, 0.032, ink);
    }
    m.box(0, 5.29, -0.308, 0.389, 0.12, 0.16, vermilion);
    m.box(0, 5.38, -0.308, 0.102, 0.079, 0.09, beacon);
    cargo(m, 0, 1.821, 0.936, 0.79, 0.316, 0.391, vermilion);
    m.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 0);
    cargo(m, -0.337, 0.19, -0.414, 0.713, 0.446, 0.582, enamel);
    cargo(m, 0.302, 0.19, 0.268, 0.728, 0.416, 0.546, blue);
    cargo(m, 0.31, 0.605, 0.268, 0.71, 0.385, 0.536, porcelain);
  },
  worksReefPilot(m) {
    pier(m);
    m.box(0.383, 0.657, -0.121, 0.887, 0.973, 1.295, porcelain);
    vault(m, 0.383, 1.141, -0.121, 1.019, 0.381, 1.406, enamel, iron, 2);
    shutter(m, 0.423, 0.18, 0.526, 0.533, 0.698, enamel);
    clerestory(m, 0.828, 0.727, -0.121, 0.947, mint);
    const x = -0.318,
      z = -0.115;
    for (let i = 0; i < 5; i++)
      m.drum(x, 0.452 + i * 0.537, z, 0.478 - 0.036 * i, 0.538, i % 2 ? vermilion : porcelain, 10, 0.514 - 0.036 * i);
    m.drum(x, 2.91, z, 0.54, 0.142, iron, 10, 0.307);
    m.drum(x, 3, z, 0.553, 0.064, brass, 10);
    m.drum(x, 3.265, z, 0.324, 0.475, light, 10);
    for (let j = 0; j < 6; j++)
      m.box(
        x + Math.cos((j * Math.PI) / 3) * 0.318,
        3.27,
        z + Math.sin((j * Math.PI) / 3) * 0.318,
        0.041,
        0.49,
        0.041,
        iron
      );
    const start = m.vertexCount;
    m.box(x, 3.274, z + 0.358, 0.315, 0.298, 0.095, mint);
    m.box(x, 3.274, z - 0.325, 0.346, 0.395, 0.135, brass);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, x, z);
    m.drum(x, 3.625, z, 0.128, 0.268, vermilion, 10, 0.492);
    m.box(x, 3.906, z, 0.054, 0.31, 0.055, iron);
    m.box(x, 4.066, z, 0.095, 0.079, 0.084, beacon);
    cargo(m, 0.14, 0.19, 0.719, 0.493, 0.244, 0.326, brass);
  },
  worksBrineStore(m) {
    m.foot(2.11, 2.07);
    m.course(0, 0.17, -0.134, 1.812, 2.784, 1.481, 0.132, porcelain);
    for (let j = 0; j < 3; j++) {
      const y = 1.008 + j * 0.841;
      m.course(0, y, -0.134, 1.934, 0.107, 1.574, 0.152, blue);
      m.box(0, y + 0.112, -0.134, 1.827, 0.091, 1.508, glass);
    }
    for (const s of [-1, 1]) {
      clerestory(m, s * 0.908, 1.498, -0.253, 0.746, glass);
      fan(m, s * 0.427, 2.364, 0.634, 0.325, steel);
      shutter(m, s * 0.405, 0.17, 0.618, 0.674, 0.761, enamel);
      m.vent(s * 0.414, 2.954, -0.081, 0.675, 0.587);
      m.addPipe(
        [
          [s * 0.934, 0.203, 0.347],
          [s * 0.934, 3.041, 0.347],
          [s * 0.815, 3.219, 0.347],
          [s * 0.52, 3.219, 0.347],
          [s * 0.52, 2.948, 0.347],
        ],
        0.065,
        6,
        enamel
      );
      for (let i = 0; i < 3; i++) m.plate(s * 0.429, 0.181, 0.844 + i * 0.054, 0.637, 0.023, brass, true);
    }
    m.box(0, 1.498, 0.635, 1.604, 0.442, 0.071, tidal);
    // Fishmonger crest, geometric fins and a lit eye.
    m.addPrism(0.048, 1.508, 0.707, 8, 0.363, 0.363, 0.085, { ...mint, axis: 'z', aspectZ: 0.393 });
    m.addTriangle([-0.271, 1.5, 0.724], [-0.531, 1.664, 0.724], [-0.531, 1.336, 0.724], null, null, null, porcelain);
    m.plate(0.249, 1.529, 0.753, 0.071, 0.068, ink);
    m.mast(0.244, 2.954, -0.623, 0.791);
  },
  worksDrydock(m) {
    pier(m);
    for (const s of [-1, 1]) {
      m.box(s * 0.601, 0.247, 0, 0.123, 0.141, 1.897, iron);
      for (const z of [-0.49, 0.469]) m.beam([s * 0.601, 0.272, z], [s * 0.319, 0.625, z], 0.105, brass);
    }
    // Boat on its cradle, with a raked bow and open aft deck.
    m.drum(0, 0.568, 0, 0.452, 0.489, vermilion, 8, 0.216, 2.084);
    m.drum(0, 0.815, 0, 0.469, 0.072, porcelain, 8, 0.446, 2.078);
    m.drum(0, 0.852, 0, 0.391, 0.016, cedar, 8, 0.391, 2.15);
    m.box(0, 1.021, -0.195, 0.581, 0.354, 0.646, enamel);
    m.box(0, 1.139, -0.18, 0.605, 0.159, 0.633, glass);
    m.box(0, 1.237, -0.188, 0.733, 0.065, 0.752, porcelain);
    m.mast(0.069, 1.263, -0.279, 0.737);
    m.box(0, 1.087, 0.352, 0.118, 0.472, 0.145, steel);
    m.box(0, 1.312, 0.352, 0.752, 0.069, 0.081, brass);
    for (const s of [-1, 1]) m.beam([s * 0.341, 1.315, 0.352], [s * 0.333, 0.823, 0.475], 0.024, ink);
    cargo(m, 0.647, 0.197, -0.099, 0.394, 0.327, 0.384, blue);
  },
  worksCatchExchange(m) {
    pier(m);
    for (const s of [-1, 1]) {
      m.box(s * 0.431, 0.801, -0.226, 0.822, 1.245, 1.274, enamel);
      clerestory(m, s * 0.841, 0.834, -0.214, 0.958, light);
      vault(m, s * 0.431, 1.419, -0.226, 0.866, 0.487, 1.395, blue, porcelain, 2);
      m.box(s * 0.431, 1.36, 0.411, 0.178, 0.207, 0.069, glass, 0, 0.786);
      m.box(s * 0.431, 0.652, 0.417, 0.666, 0.774, 0.042, ink);
      for (let j = 0; j < 4; j++) {
        const x = s * (0.111 + j * 0.208);
        m.box(x, 1.011, 0.648, 0.21, 0.067, 0.516, j % 2 ? porcelain : vermilion, 0, 0, 0.277);
        m.box(x, 0.888, 0.881, 0.21, 0.144, 0.045, j % 2 ? porcelain : vermilion);
      }
      cargo(m, s * 0.43, 0.203, 0.624, 0.741, 0.284, 0.434, steel);
      for (let j = 0; j < 3; j++)
        m.box(s * (0.238 + 0.199 * j), 0.501, 0.624, 0.131, 0.052, 0.313, j % 2 ? light : mint, 0.228);
    }
    m.drum(0.587, 1.861, -0.687, 0.098, 0.594, iron, 6);
    m.drum(0.587, 2.158, -0.687, 0.129, 0.08, brass, 6);
  },
  worksNetMenders(m) {
    pier(m);
    m.box(-0.429, 0.561, -0.278, 0.817, 0.76, 1.093, cedar);
    vault(m, -0.429, 0.939, -0.278, 0.953, 0.384, 1.204, blue, porcelain, 2);
    shutter(m, -0.422, 0.194, 0.269, 0.553, 0.626, enamel);
    for (const x of [0.088, 0.795]) {
      m.box(x, 0.773, 0.125, 0.072, 1.176, 0.082, cedar);
      m.box(x, 1.337, 0.125, 0.089, 0.119, 0.093, vermilion);
    }
    m.box(0.441, 1.227, 0.125, 0.844, 0.083, 0.069, iron);
    for (let i = 0; i < 7; i++) {
      const x = 0.134 + i * 0.101;
      m.beam([x, 1.202, 0.124], [x, 0.388, 0.411], 0.021, porcelain);
      m.box(x, 1.161, 0.141, 0.063, 0.071, 0.073, i % 2 ? brass : vermilion);
      m.box(0.438, 0.419 + i * 0.119, 0.402 - i * 0.042, 0.677, 0.021, 0.023, enamel);
    }
    for (let i = 0; i < 3; i++)
      cargo(m, -0.565 + i * 0.34, 0.193, 0.629, 0.309, 0.231, 0.371, i === 2 ? vermilion : steel);
    m.drum(0.461, 0.398, -0.476, 0.259, 0.42, blue);
    m.drum(0.461, 0.6, -0.476, 0.281, 0.064, iron);
  },
};
