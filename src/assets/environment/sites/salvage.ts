import {
  Workshop,
  ink,
  iron,
  steel,
  glass,
  copper,
  blue,
  light,
  amber,
  trim,
  primary,
  hull,
  concrete,
} from '../workshop.js';
import { sill, rack, part, signs, dark, safety, oxide, enamel, gold } from './fittings.js';

export function buildSalvageNode() {
  const m = new Workshop();
  // A raised transfer dock with a recessed loading lane and a bankside
  // office. The crane slews over the apron while the inventory stays put.
  m.course(0, -0.18, 0, 3.31, 0.302, 2.994, 0.47, dark);
  m.course(0, 0.119, 0, 3.22, 0.096, 2.904, 0.45, steel);
  m.box(0.01, 0.215, 0.857, 1.3, 0.05, 1.226, ink);
  for (let i = 0; i < 7; i++) m.box(0.01, 0.265, 0.441 + i * 0.157, 1.13, 0.054, 0.082, steel);
  for (const s of signs) {
    m.box(s * 0.658, 0.272, 0.884, 0.099, 0.112, 1.29, safety);
    m.box(s * 1.397, 0.309, -0.031, 0.168, 0.195, 1.96, iron);
    m.box(s * 1.467, 0.408, -0.031, 0.061, 0.052, 1.882, primary);
    for (let i = 0; i < 2; i++) rack(m, s * 0.892, 0.229 + i * 0.413, -0.834, 0.86, 0.756, i === 0 ? oxide : blue);
  }
  rack(m, 1.044, 0.23, 0.119, 0.593, 0.877, trim);
  rack(m, 1.048, 0.23, 0.968, 0.58, 0.604, enamel);
  for (let i = 0; i < 5; i++)
    m.box(1.064, 0.682 + 0.113 * i, 0.074, 0.458, 0.084, 0.761, i % 2 ? steel : ink, i * 0.095);
  m.course(-1.028, 0.215, 0.548, 0.778, 1.004, 1.403, 0.145, hull);
  m.course(-1.028, 0.813, 0.551, 0.816, 0.324, 1.452, 0.163, glass);
  m.course(-1.028, 1.186, 0.565, 0.875, 0.093, 1.495, 0.177, trim);
  m.plate(-1.028, 0.67, 1.254, 0.443, 0.112, primary);
  m.cells(-1.035, 1.286, 0.561, 0.658, 0.953, 3);
  m.box(-1.437, 1.052, 0.557, 0.032, 0.06, 1.133, light);
  m.box(0.008, 0.587, -0.128, 0.488, 0.744, 0.738, ink);
  m.drum(0, 0.928, 0, 0.335, 1.12, iron, 8, 0.513);
  for (const s of signs) {
    m.beam([s * 0.421, 0.277, 0.231], [s * 0.206, 1.575, 0.038], 0.154, safety);
    m.box(s * 0.108, 1.296, 0.304, 0.078, 0.599, 0.076, primary);
  }
  m.drum(0, 1.671, 0, 0.303, 0.642, copper, 8);
  m.drum(0, 1.823, 0, 0.421, 0.117, iron, 8);
  sill(m, 0, 0.216, 1.524, 1.344, 6);
  const derrick = new Workshop();
  derrick.course(0, -0.061, -0.134, 0.66, 0.37, 0.89, 0.112, trim);
  derrick.box(0, 0.194, -0.469, 0.724, 0.398, 0.389, iron);
  derrick.box(0, 0.286, -0.67, 0.536, 0.086, 0.045, amber);
  derrick.box(0, 0.16, 0.229, 0.53, 0.24, 0.28, glass);
  for (const s of signs) {
    derrick.beam([s * 0.214, 0.002, 0.076], [s * 0.214, 0.45, 1.536], 0.108, safety);
    derrick.beam([s * 0.16, 0.5, -0.084], [s * 0.16, 0.478, 1.47], 0.047, steel);
    derrick.beam([s * 0.183, 0.076, -0.353], [s * 0.183, 0.573, 0.105], 0.096, safety);
    derrick.box(s * 0.113, 0.172, 1.44, 0.027, 0.552, 0.026, ink);
  }
  for (let j = 0; j < 5; j++) derrick.box(0, 0.137 + j * 0.071, 0.463 + j * 0.236, 0.384, 0.04, 0.068, iron);
  derrick.box(0, 0.468, 1.457, 0.594, 0.173, 0.219, iron);
  derrick.box(0, 0.472, 1.577, 0.465, 0.061, 0.031, gold);
  derrick.drum(0, -0.115, 1.439, 0.26, 0.166, steel, 6, 0.325);
  derrick.drum(0, -0.205, 1.439, 0.312, 0.072, safety, 6);
  const relay = m.model('salvageNode');
  relay.parts.ring = part(derrick, [0, 1.94, 0]);
  relay.w = relay.h = 1;
  return relay;
}

export function buildScrapPile() {
  // Permanent low steel bin walls and a conveyor discharge, so an almost
  // depleted field still reads as a pickup point. Wrecks use a separate kit.
  const yard = new Workshop();
  yard.course(0, -0.148, 0, 3.317, 0.287, 2.992, 0.443, iron);
  yard.course(0, 0.131, 0, 3.183, 0.067, 2.829, 0.386, concrete);
  for (const s of signs) {
    yard.box(1.483 * s, 0.381, -0.05, 0.253, 0.498, 2.146, dark);
    yard.box(1.459 * s, 0.614, -0.05, 0.302, 0.104, 2.18, safety);
    for (let j = 0; j < 3; j++) yard.box(1.604 * s, 0.321, -0.89 + j * 0.852, 0.125, 0.486, 0.199, steel);
    yard.box(1.443 * s, 0.456, 1.036, 0.164, 0.098, 0.101, gold);
  }
  yard.box(0, 0.363, -1.355, 2.46, 0.411, 0.161, dark);
  yard.box(0, 0.566, -1.34, 2.51, 0.089, 0.206, steel);
  yard.box(0.567, 0.168, 1.461, 1.313, 0.095, 0.689, ink, 0, 0, 0.179);
  for (let k = 0; k < 4; k++) yard.box(0.564, 0.274 - k * 0.026, 1.259 + 0.147 * k, 1.208, 0.066, 0.072, steel);
  sill(yard, -0.734, 0.234, 1.329, 0.971);
  yard.mast(-1.349, 0.616, -0.879, 1.67, gold);
  const pile = new Workshop();
  // Stock arrives in three stages: strapped recovered ingots, stacks of
  // pressed car bodies and a loose layer of beams, coils and turbine rotors.
  for (let n = 0; n < 3; n++)
    for (let j = 0; j < 3; j++) {
      const x = (j - 1) * 0.854,
        z = (n - 1) * 0.794;
      const h = [4, 3, 2, 3, 4, 3, 2, 1, 2][3 * n + j];
      for (let i = 0; i < h; i++) {
        const k = 7 * n + 3 * j + i;
        const mat = [copper, steel, blue, iron, oxide, enamel][k % 6];
        const px = x + 0.064 * Math.sin(k * 2),
          pz = z + 0.033 * Math.cos(k * 3);
        pile.box(px, 0.159 + i * 0.331, pz, 0.771, 0.318, 0.681, mat, 0.158 * Math.sin(k));
        if (i === h - 1 || j === 0 || n === 2) {
          for (const side of signs) pile.box(px + side * 0.197, 0.161 + i * 0.331, pz, 0.062, 0.337, 0.789, ink);
          pile.plate(px, 0.172 + i * 0.331, pz + 0.353, 0.256, 0.079, i % 2 ? safety : steel);
        }
      }
    }
  for (let n = 0; n < 7; n++) {
    const x = ((n % 3) - 1) * 0.394;
    pile.box(x, 1.39 + 0.063 * n, -0.204, 0.136, 0.149, 1.623, n % 2 ? steel : oxide, 0.62 - 0.191 * n, 0.28, -0.287);
  }
  for (let j = 0; j < 3; j++) {
    const x = -1.049 + 0.234 * j;
    const y = 1.481 + (j === 1 ? 0.376 : 0);
    pile.addPrism(x, y, -0.762, 7, 0.148, 0.148, 0.791, { ...copper, axis: 'z', rot: [0.167, 0, 0.061] });
    pile.addPrism(x, y - 0.065, -0.353, 7, 0.085, 0.085, 0.026, { ...ink, axis: 'z' });
  }
  pile.box(1.021, 0.932, 0.542, 0.615, 0.12, 1.056, enamel, -0.234, 0.182, 0.305);
  pile.drum(0.943, 1.121, 0.437, 0.318, 0.195, dark, 10, 0.372);
  pile.drum(0.943, 1.224, 0.437, 0.232, 0.071, copper, 8);
  pile.drum(0.943, 1.281, 0.437, 0.153, 0.054, ink, 8);
  const stock = yard.model('scrapPile');
  stock.parts.cargo = part(pile, [0, 0.2, 0]);
  return stock;
}
