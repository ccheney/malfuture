import { Workshop, ink, iron, steel, blue, copper, brass, mint, light, glass, amber, paint } from '../workshop.js';
import { sill, part, signs, cyan, enamel, facet, gold, dark, oxide, safety } from './fittings.js';

function dropPod() {
  // A scorched reentry capsule. The outward-leaning feet leave the same
  // recognisable three-fin silhouette from above and from the side.
  const m = new Workshop();
  m.drum(0, 0.273, 0, 0.606, 0.325, dark, 9, 0.69);
  m.drum(0, 0.891, 0, 0.52, 1.115, enamel, 9, 0.636);
  m.drum(0, 1.582, 0, 0.26, 0.439, oxide, 9, 0.553);
  m.drum(0, 1.819, 0, 0.196, 0.072, cyan, 8);
  for (let i = 0; i < 3; i++) {
    const a = i * 2.094;
    const leg = new Workshop();
    leg.beam([0, 1.271, 0.524], [0, 0.127, 0.916], 0.156, iron);
    leg.course(0, -0.034, 0.942, 0.357, 0.212, 0.421, 0.07, steel);
    leg.box(0.012, 0.884, 0.71, 0.249, 0.668, 0.232, safety, 0, 0, -0.351);
    leg.box(0.011, 0.817, 0.861, 0.101, 0.301, 0.046, dark, 0, 0, -0.351);
    leg.box(0, 1.421, 0.55, 0.268, 0.124, 0.196, steel);
    leg.box(0, 1.425, 0.659, 0.099, 0.067, 0.035, amber);
    leg.box(0.464, 0.841, 0.402, 0.336, 0.607, 0.093, dark, 0.89, 0, -0.153);
    leg.box(0.505, 0.844, 0.437, 0.089, 0.469, 0.068, cyan, 0.89, 0, -0.153);
    m.merge(leg, 0, 0, 0, 0, a);
  }
  return m.model('supply_drop_pod');
}

function ingots() {
  const m = new Workshop();
  m.foot(1.847, 1.444);
  for (const s of signs) m.box(0.71 * s, 0.213, 0.026, 0.082, 0.168, 1.326, steel);
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3 - j; i++) {
      const x = (i - 1 + j * 0.5) * 0.466;
      const y = 0.288 + j * 0.218;
      m.box(x, y, -0.01, 0.439, 0.201, 1.1, (i + j) % 2 ? enamel : brass);
      m.plate(x, y, 0.546, 0.247, 0.084, (i + j) % 2 ? steel : oxide);
    }
  for (const s of signs) {
    m.box(0, 0.893, 0.336 * s, 0.497, 0.061, 0.101, ink);
    for (const side of signs) m.beam([0.714 * side, 0.248, 0.336 * s], [0.213 * side, 0.893, 0.336 * s], 0.063, ink);
  }
  sill(m, 0, 0.153, 0.692, 1.443, 6);
  return m.model('alloy_pallet');
}

function canisters() {
  const m = new Workshop();
  const ore = paint([0.074, 0.92, 0.387], 0.746);
  m.foot(1.709, 1.497);
  for (let j = 0; j < 3; j++) {
    const a = j * 2.094 + 1.058;
    const x = 0.436 * Math.sin(a),
      z = 0.436 * Math.cos(a),
      h = j === 1 ? 1.223 : 0.943;
    m.drum(x, 0.293, z, 0.337, 0.241, iron, 8);
    m.drum(x, 0.238 + h * 0.5, z, 0.259, h, ore, 8);
    m.drum(x, 0.233 + h, z, 0.323, 0.18, steel, 8, 0.355);
    m.drum(x, 0.393 + h, z, 0.185, 0.144, dark, 8, 0.307);
    m.drum(x, 0.476 + h, z, 0.115, 0.033, mint, 8);
    for (let i = 0; i < 3; i++) {
      const f = i * 2.094 + a;
      m.box(x + 0.273 * Math.sin(f), 0.324 + h * 0.442, z + 0.273 * Math.cos(f), 0.061, h * 0.807, 0.071, brass, f);
    }
  }
  m.box(0, 0.624, 0.633, 0.48, 0.66, 0.233, glass);
  m.plate(0, 0.676, 0.755, 0.254, 0.094, light);
  m.plate(0, 0.388, 0.755, 0.316, 0.057, ore);
  return m.model('vitrix_canister');
}

function medical() {
  const m = new Workshop();
  m.course(0, -0.071, 0, 1.712, 0.724, 1.221, 0.147, iron);
  m.course(0, 0.32, 0, 1.748, 0.18, 1.244, 0.146, mint);
  m.course(0, 0.618, 0, 1.813, 0.224, 1.318, 0.166, enamel);
  m.course(0, 0.838, 0, 1.424, 0.05, 0.934, 0.071, glass);
  m.plate(0, 0.895, 0, 0.821, 0.229, mint, true);
  m.plate(0, 0.897, 0, 0.237, 0.744, mint, true);
  for (const s of signs) {
    m.box(s * 0.576, 0.411, 0, 0.142, 0.757, 1.265, steel);
    m.box(s * 0.577, 0.663, 0.66, 0.191, 0.257, 0.124, copper);
    m.box(s * 0.575, 0.672, 0.739, 0.096, 0.084, 0.027, light);
  }
  for (let i = 0; i < 3; i++) m.drum(-0.23 + 0.23 * i, 0.588, 0.67, 0.074, 0.428, cyan, 6);
  return m.model('nano_kit');
}

function processor() {
  const m = new Workshop();
  const red = paint([1, 0.233, 0.089], 0.798);
  m.course(0, -0.093, 0, 1.554, 0.431, 1.074, 0.177, dark);
  m.course(0, 0.313, 0, 1.373, 0.156, 0.943, 0.167, steel);
  m.box(0, 0.714, 0, 1.038, 0.689, 0.266, blue, 0, 0, -0.201);
  m.box(0, 1.158, -0.06, 0.886, 0.512, 0.217, ink, 0, 0, -0.201);
  m.box(0, 0.823, 0.171, 0.599, 0.575, 0.113, brass, 0, 0, -0.201);
  m.box(0, 0.837, 0.235, 0.467, 0.44, 0.085, dark, 0, 0, -0.201);
  facet(m, 0, 0.861, 0.287, 0.165, 0.192, 0, red, gold);
  for (const s of signs) {
    m.box(s * 0.598, 0.827, 0, 0.155, 0.936, 0.274, oxide, 0, 0, -0.201);
    m.box(s * 0.584, 1.328, -0.127, 0.23, 0.225, 0.211, steel);
    m.box(s * 0.583, 1.361, 0.004, 0.127, 0.084, 0.073, red);
    for (let j = 0; j < 3; j++)
      m.box(s * 0.414, 0.603 + j * 0.159, 0.218 - j * 0.034, 0.175, 0.056, 0.103, amber, 0, 0, -0.201);
  }
  for (let j = -2; j <= 2; j++) m.plate(j * 0.19, 0.229, 0.541, 0.084, 0.118, j === 0 ? red : safety);
  return m.model('combat_chip');
}

function recon() {
  const m = new Workshop();
  // The deployable antenna folds into the carrying case. Its three blue
  // reflector blades open around the receiver, angled towards the sky.
  m.foot(1.38, 1.147);
  m.course(0, 0.154, 0, 1.166, 0.345, 0.92, 0.117, iron);
  m.box(0, 0.507, 0, 1.127, 0.069, 0.851, blue);
  for (const sign of signs) {
    m.box(sign * 0.542, 0.373, 0.077, 0.133, 0.421, 0.734, enamel);
    m.box(sign * 0.519, 0.433, 0.472, 0.122, 0.091, 0.035, amber);
    m.beam([sign * 0.449, 0.527, 0.07], [0, 0.941, 0], 0.083, steel);
  }
  m.drum(0, 0.78, 0, 0.143, 0.569, brass, 6, 0.194);
  m.plate(0, 0.331, 0.47, 0.66, 0.098, cyan);
  const antenna = new Workshop();
  antenna.drum(0, 0.015, 0, 0.224, 0.149, dark, 7, 0.199);
  for (let j = -2; j <= 2; j++) {
    const x = 0.288 * j,
      y = 0.141 + 0.062 * j * j;
    antenna.box(x, y, -0.049, 0.274, 0.07, 0.761, j % 2 ? blue : glass, 0, j * 0.356, 0.29);
    antenna.box(x, y - 0.092, 0.323, 0.282, 0.067, 0.034, j === 0 ? light : cyan, 0, j * 0.356, 0.29);
    antenna.box(x, y + 0.126, -0.428, 0.272, 0.061, 0.041, enamel, 0, j * 0.356, 0.29);
  }
  for (const s of signs) antenna.beam([s * 0.477, 0.34, -0.031], [0, 0.677, 0.141], 0.041, steel);
  antenna.drum(0, 0.699, 0.141, 0.114, 0.102, cyan, 6);
  const model = m.model('recon_burst');
  model.parts.dish = part(antenna, [0, 1.03, 0]);
  return model;
}

function squad() {
  const m = new Workshop();
  // A stasis rack of folded drone chassis. The narrow eye slots glow
  // between the head restraints and the locking bar folded over each leg.
  m.foot(1.956, 1.148);
  m.course(0, 0.176, -0.18, 1.916, 1.104, 0.536, 0.106, dark);
  m.box(0, 1.281, -0.164, 1.944, 0.108, 0.56, steel);
  m.plate(0, 1.344, -0.153, 1.384, 0.111, gold, true);
  for (let j = -1; j <= 1; j++) {
    const x = j * 0.559;
    m.box(x, 0.727, 0.124, 0.405, 0.621, 0.258, blue);
    m.course(x, 0.911, 0.161, 0.342, 0.311, 0.303, 0.054, enamel);
    m.plate(x, 1.052, 0.318, 0.282, 0.147, ink);
    m.plate(x, 1.051, 0.324, 0.228, 0.064, cyan);
    m.box(x, 0.612, 0.19, 0.507, 0.138, 0.287, oxide);
    m.box(x, 0.611, 0.337, 0.174, 0.091, 0.053, amber);
    for (const s of signs) {
      m.box(x + s * 0.094, 0.391, 0.216, 0.134, 0.327, 0.152, steel, 0, 0, -0.334);
      m.box(x + s * 0.114, 0.241, 0.416, 0.167, 0.116, 0.233, ink);
      m.box(x + s * 0.164, 0.791, 0.269, 0.104, 0.208, 0.135, enamel, 0, 0.334 * s);
    }
  }
  for (const s of signs) {
    m.box(s * 0.926, 0.796, -0.05, 0.119, 1.144, 0.744, safety);
    m.box(s * 0.921, 0.772, 0.339, 0.098, 0.671, 0.064, ink);
    m.box(s * 0.921, 0.874, 0.383, 0.054, 0.349, 0.033, cyan);
  }
  sill(m, 0, 0.169, 0.553, 1.569, 6);
  return m.model('droid_squad');
}

export function supplyCaches() {
  return {
    supply_drop_pod: dropPod(),
    recon_burst: recon(),
    droid_squad: squad(),
    nano_kit: medical(),
    combat_chip: processor(),
    vitrix_canister: canisters(),
    alloy_pallet: ingots(),
  };
}
