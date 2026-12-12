import {
  Workshop,
  paint,
  ink,
  iron,
  steel,
  glass,
  brass,
  copper,
  mint,
  primary,
  trim,
  hull,
  light,
} from '../workshop.js';
import { cyan, enamel, facet, gold, part, signs, violet, dark } from './fittings.js';

const midnight = paint([0.059, 0.057, 0.123], 0, 0, 0.62),
  lapis = paint([0.122, 0.176, 0.39], 0, 0, 0.54);
const pearl = paint([0.76, 0.99, 1], 1.56),
  aurora = paint([0.319, 0.49, 1], 0.92);

function core() {
  // A dark lens suspended inside broken gimbals. Three axe-like vanes
  // counter-rotate against the outer forks as it travels with the carrier.
  const m = new Workshop(),
    y = 0.95;
  facet(m, 0, y, 0, 0.276, 0.619, 0, midnight, lapis, 0.486);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.2566;
    const side = new Workshop();
    for (const s of signs) {
      side.beam([0.031, s * 0.624, 0], [0.183, s * 0.139, 0.263], 0.061, brass);
      side.beam([0, s * 0.673, 0.071], [0.108, s * 0.19, 0.348], 0.036, i % 2 ? aurora : cyan);
    }
    side.box(0.057, 0, 0.304, 0.138, 0.246, 0.161, lapis, 0.165, 0.162);
    side.box(0.058, 0, 0.394, 0.05, 0.163, 0.038, pearl, 0, 0.162);
    m.merge(side, 0, y, 0, 0, a);
  }
  const outer = new Workshop(),
    inner = new Workshop();
  for (const s of signs) {
    outer.beam([-0.386, s * 0.379, s * 0.56], [0.169, s * 0.472, s * 0.658], 0.1, brass);
    outer.beam([0.169, s * 0.472, s * 0.658], [0.556, s * 0.367, s * 0.281], 0.084, brass);
    outer.beam([-0.48, s * 0.318, s * 0.526], [-0.027, s * 0.387, s * 0.668], 0.026, gold);
    outer.box(0.12, s * 0.472, s * 0.669, 0.217, 0.172, 0.147, midnight, 0.4);
    outer.box(0.137, s * 0.48, s * 0.74, 0.094, 0.079, 0.05, pearl, 0.4);
  }
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    const piece = new Workshop();
    piece.beam([-0.386, 0.043, 0.498], [0.054, -0.047, 0.694], 0.059, steel);
    piece.beam([0.051, -0.047, 0.694], [0.318, -0.169, 0.612], 0.031, aurora);
    facet(piece, 0.046, -0.056, 0.69, 0.086, 0.162, 0.068, cyan, pearl);
    inner.merge(piece, 0, 0, 0, 0, a);
  }
  const artifact = m.model('singularity_core');
  artifact.parts.ring = part(outer, [0, y, 0]);
  artifact.parts.ringInner = part(inner, [0, y, 0]);
  return artifact;
}

function cradle() {
  const m = new Workshop();
  // Fractured docking clamps resolve to a triangular opening around the
  // moving object. Fine, isolated light wells continue down into the base.
  m.drum(0, 0.011, 0, 0.837, 0.306, midnight, 6, 1.039);
  m.drum(0, 0.15, 0, 0.706, 0.07, lapis, 6, 0.837);
  m.drum(0, 0.194, 0, 0.472, 0.041, ink, 6, 0.524);
  m.drum(0, 0.221, 0, 0.257, 0.024, aurora, 6, 0.32);
  for (let j = 0; j < 3; j++) {
    const face = new Workshop();
    face.course(0, -0.123, 1.061, 0.936, 0.447, 0.883, 0.21, iron);
    face.course(0, 0.313, 1.029, 0.824, 0.103, 0.806, 0.204, brass);
    face.box(0, 0.568, 1.12, 0.478, 0.532, 0.424, lapis, 0, 0, -0.339);
    face.box(0, 0.864, 1.03, 0.499, 0.147, 0.388, enamel, 0, 0, -0.339);
    face.plate(0, 0.192, 1.507, 0.529, 0.066, gold);
    face.box(0, 0.738, 0.807, 0.232, 0.164, 0.127, cyan, 0, 0, -0.339);
    for (const s of signs) {
      face.beam([s * 0.29, 0.31, 1.341], [s * 0.29, 0.891, 1.023], 0.09, brass);
      face.box(s * 0.394, 0.317, 0.832, 0.069, 0.177, 0.241, aurora);
    }
    m.merge(face, 0, 0, 0, 0, (j * Math.PI * 2) / 3);
  }
  for (let i = 0; i < 6; i++)
    m.box(0.569 * Math.sin(i * 1.047), 0.205, 0.569 * Math.cos(i * 1.047), 0.032, 0.024, 0.188, cyan, i * 1.047);
  return m.model('core_socket_ring');
}

function resonator() {
  const m = new Workshop();
  // Paired tuning forks rise out of a terraced offering stair. Their open
  // centre frames a moving shard and the line of sight through the spire.
  m.course(0, -0.131, 0, 2.55, 0.464, 2.048, 0.467, dark);
  m.course(0, 0.32, 0, 2.366, 0.149, 1.982, 0.39, brass);
  m.course(0, 0.453, 0, 2.165, 0.209, 1.828, 0.428, hull);
  m.drum(0, 0.725, 0, 0.546, 0.223, glass, 8, 0.741);
  m.drum(0, 0.854, 0, 0.393, 0.11, gold, 8, 0.52);
  m.drum(0, 1.064, 0, 0.163, 0.365, primary, 7, 0.353);
  for (const s of signs) {
    const bay = new Workshop();
    for (let j = 0; j < 4; j++) {
      bay.box(0, 0.056 + 0.137 * j, 1.578 - 0.19 * j, 1.293 - 0.092 * j, 0.164, 0.304, j % 2 ? steel : enamel);
      bay.box(0, 0.146 + 0.137 * j, 1.618 - 0.19 * j, 0.175, 0.024, 0.163, j === 3 ? light : brass);
    }
    for (const t of signs) {
      bay.box(t * 0.751, 0.278, 1.178, 0.172, 0.457, 0.521, hull);
      bay.box(t * 0.75, 0.53, 1.178, 0.154, 0.085, 0.414, primary);
    }
    m.merge(bay, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
    const wing = new Workshop();
    for (let j = 0; j < 3; j++) {
      const h = 2.388 - 0.357 * j;
      const z = (j - 1) * 0.453;
      const x = 1.228 + 0.114 * j;
      const dx = -0.67 + 0.059 * j;
      wing.addPrism(x, 0.479 + h * 0.5, z, 5, 0.115, 0.268, h, {
        ...(j === 0 ? enamel : trim),
        topOffsetX: dx,
        angleOffset: 0.24,
      });
      wing.beam([x + 0.128, 0.54, z], [x + dx + 0.101, 0.516 + h, z], 0.103, brass);
      wing.beam([x - 0.18, 0.874, z], [x + dx - 0.08, 0.426 + h, z], 0.054, primary);
      wing.drum(x + dx, 0.523 + h, z, 0.124, 0.104, brass, 6);
      wing.drum(x + dx, 0.701 + h, z, 0.064, 0.292, j === 0 ? pearl : mint, 5, 0.102);
    }
    wing.course(1.207, 0.031, 0, 0.744, 0.628, 1.63, 0.179, hull);
    wing.box(1.575, 0.407, 0, 0.075, 0.137, 1.225, brass);
    for (let k = 0; k < 5; k++) wing.box(1.617, 0.397, (k - 2) * 0.205, 0.036, 0.097, 0.102, k % 2 ? dark : gold);
    m.merge(wing, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
  const gem = new Workshop();
  facet(gem, 0, 0, 0, 0.418, 0.723, 0, cyan, pearl, 0.414);
  for (let i = 0; i < 5; i++) {
    const a = i * 1.2566;
    facet(
      gem,
      0.422 * Math.cos(a),
      -0.114,
      0.422 * Math.sin(a),
      0.093,
      0.314,
      0.042,
      i % 2 ? aurora : violet,
      pearl,
      a
    );
    gem.beam([0, 0.762, 0], [0.421 * Math.cos(a), 0.084, 0.421 * Math.sin(a)], 0.027, copper);
  }
  const shrine = m.model('sacred_resonator');
  shrine.parts.crystal = part(gem, [0, 2.04, 0]);
  return shrine;
}

export function relicSites() {
  return { singularity_core: core(), core_socket_ring: cradle(), sacred_resonator: resonator() };
}
