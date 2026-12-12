import {
  Workshop,
  paint,
  ink,
  iron,
  steel,
  brass,
  copper,
  light,
  hull,
  trim,
  primary,
  glass,
  amber,
  beacon,
  concrete,
} from '../workshop.js';
import { sill, signs, part, gold, oxide, enamel, dark, safety, scarlet } from './fittings.js';

const carmine = paint([0.561, 0.092, 0.071]);

function strongpoint() {
  // A dug-in pillbox with an offset lookout over an inset entrance.
  // Keep the centre open for the occupant lights and upper firing gallery.
  const m = new Workshop();
  m.course(0, -0.211, 0, 3.315, 0.689, 2.72, 0.413, concrete);
  m.course(0, 0.436, 0, 2.975, 0.562, 2.412, 0.433, iron);
  m.course(0, 0.948, 0, 2.747, 0.481, 2.25, 0.48, ink);
  m.course(0, 1.378, 0, 3.143, 0.286, 2.602, 0.387, hull);
  m.course(0, 1.649, 0, 2.788, 0.122, 2.28, 0.348, trim);
  for (let i = 0; i < 4; i++) {
    const face = new Workshop(),
      r = i % 2 ? 1.385 : 1.137;
    face.box(0, 1.191, r, 1.058, 0.076, 0.05, primary);
    for (const s of signs) {
      face.box(s * 0.71, 1.195, r - 0.067, 0.141, 0.489, 0.204, steel);
      face.box(s * 0.957, 0.565, r - 0.023, 0.38, 1.099, 0.407, concrete, 0, 0, -0.18);
      face.box(s * 0.963, 0.659, r + 0.202, 0.301, 0.149, 0.178, trim);
      face.box(s * 0.563, 1.554, r + 0.159, 0.215, 0.075, 0.074, amber);
    }
    m.merge(face, 0, 0, 0, 0, i * Math.PI * 0.5);
  }
  m.box(0, 0.557, 1.349, 1.074, 1.026, 0.244, dark);
  m.plate(0, 0.474, 1.474, 0.716, 0.82, steel);
  m.plate(0, 0.469, 1.48, 0.051, 0.829, ink);
  sill(m, 0, 0.969, 1.491, 1.003, 4);
  m.box(0, 0.077, 1.581, 0.987, 0.179, 0.594, steel, 0, 0, 0.23);
  m.course(-0.467, 1.765, -0.377, 1.336, 0.479, 1.149, 0.229, iron);
  m.course(-0.467, 2.074, -0.377, 1.411, 0.13, 1.175, 0.226, glass);
  m.course(-0.467, 2.189, -0.377, 1.498, 0.157, 1.25, 0.252, steel);
  m.vent(-0.466, 2.348, -0.312, 0.699, 0.663);
  m.mast(0.917, 1.682, -0.828, 1.484, beacon);
  m.drum(0.695, 1.836, 0.367, 0.381, 0.184, steel, 8);
  m.drum(0.695, 1.952, 0.367, 0.312, 0.104, dark, 8);
  m.box(0.695, 2.027, 0.367, 0.332, 0.064, 0.077, brass);
  for (let i = 0; i < 3; i++) m.box(-0.731 + i * 0.328, 1.886, 0.761, 0.268, 0.245, 0.374, hull);
  return m.model('garrison_strongpoint');
}

function vault() {
  const m = new Workshop();
  // An armoured cassette safe with an identifiable face from either
  // approach: mechanical tumblers at the doors, skylight bars on the roof.
  m.course(0, -0.191, 0, 3.243, 0.59, 2.812, 0.424, iron);
  m.course(0, 0.398, 0, 2.761, 1.608, 2.37, 0.311, dark);
  for (const s of signs) {
    m.box(1.317 * s, 1.048, 0, 0.42, 1.501, 1.823, steel);
    for (let k = -2; k <= 2; k++) m.box(1.535 * s, 1.127, 0.312 * k, 0.093, 0.842, 0.155, k === 0 ? brass : ink);
    const door = new Workshop();
    door.course(0, 0.331, 1.174, 2.082, 1.383, 0.522, 0.122, steel);
    door.plate(0, 0.973, 1.439, 1.355, 1.173, ink);
    for (const sign of signs) {
      door.box(0.895 * sign, 1.121, 1.446, 0.229, 1.416, 0.152, brass);
      door.box(0.892 * sign, 1.2, 1.534, 0.087, 0.668, 0.036, scarlet);
    }
    door.addPrism(0, 0.994, 1.503, 8, 0.617, 0.658, 0.115, { ...copper, axis: 'z' });
    door.addPrism(0, 0.994, 1.586, 8, 0.493, 0.505, 0.067, { ...iron, axis: 'z' });
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3;
      door.box(0.363 * Math.sin(a), 0.994 + 0.363 * Math.cos(a), 1.665, 0.128, 0.219, 0.074, enamel, 0, -a);
    }
    door.addPrism(0, 0.994, 1.696, 6, 0.149, 0.237, 0.087, { ...gold, axis: 'z' });
    sill(door, 0, 1.768, 1.418, 2.305, 7);
    m.merge(door, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
  m.course(0, 1.906, 0, 3.212, 0.286, 2.872, 0.489, carmine);
  m.course(0, 2.164, 0, 3.045, 0.091, 2.634, 0.372, steel);
  m.plate(0, 2.261, 0, 2.295, 1.77, ink, true);
  for (let i = -3; i <= 3; i++) {
    m.box(i * 0.316, 2.312, 0, 0.197, 0.118, 1.711, iron);
    m.plate(i * 0.315 + 0.126, 2.27, 0, 0.041, 1.588, i % 3 ? amber : scarlet, true);
  }
  m.drum(0, 2.384, 0, 0.432, 0.184, dark, 8, 0.59);
  m.drum(0, 2.528, 0, 0.258, 0.131, scarlet, 8, 0.353);
  return m.model('corporate_vault');
}

function rogue() {
  const m = new Workshop();
  // Low, lock-jointed sentinel. Four splayed stabilizers and a red glass
  // eye above them give it a different stance from the walking guard.
  for (const s of signs)
    for (const t of signs) {
      const x = 0.624 * s,
        z = 0.617 * t;
      m.beam([x, 0.156, z], [x * 0.537, 0.574, z * 0.537], 0.245, iron);
      m.box(x, 0.138, z, 0.285, 0.235, 0.513, steel, 0.74 * s * t);
      m.box(x, 0.258, z, 0.243, 0.086, 0.405, safety, 0.74 * s * t);
    }
  m.drum(0, 0.29, 0, 0.451, 0.563, dark, 8, 0.633);
  m.drum(0, 0.603, 0, 0.478, 0.109, copper, 8);
  const head = new Workshop();
  head.course(0, 0.011, -0.083, 1.034, 0.468, 0.872, 0.19, iron);
  head.course(0, 0.423, -0.076, 0.935, 0.167, 0.863, 0.155, carmine);
  head.box(0, 0.456, 0.383, 0.505, 0.231, 0.142, ink);
  head.plate(0, 0.438, 0.459, 0.412, 0.092, scarlet);
  head.vent(0.026, 0.591, -0.052, 0.654, 0.484);
  for (const s of signs) {
    head.box(s * 0.506, 0.297, -0.114, 0.247, 0.539, 0.816, oxide, 0, -0.119 * s);
    head.box(s * 0.558, 0.281, 0.287, 0.171, 0.217, 0.127, safety);
  }
  const forward = new Workshop();
  for (const side of signs) {
    const x = 0.259 * side;
    forward.addPrism(x, 0, 0.317, 7, 0.081, 0.099, 0.718, { ...steel, axis: 'z' });
    forward.addPrism(x, 0, 0.091, 6, 0.113, 0.143, 0.347, { ...dark, axis: 'z' });
    forward.box(x, 0, 0.641, 0.181, 0.216, 0.211, iron);
    forward.plate(x, 0, 0.752, 0.096, 0.097, scarlet);
  }
  const guard = m.model('rogue_turret');
  guard.parts.turret = part(head, [0, 0.646, 0]);
  guard.parts.barrel = part(forward, [0, 0.165, 0.349], 'turret');
  return guard;
}

function sentry() {
  const base = new Workshop();
  base.course(0, 0.938, 0, 1.213, 0.247, 0.815, 0.148, dark);
  base.drum(0, 1.19, 0, 0.413, 0.188, steel, 8);
  const model = base.model('sentry_mech');
  const head = new Workshop();
  // Broad arched shoulders, a projecting cyclopean visor and two slim
  // sensor pennants turn a static silhouette into a recognizable walker.
  head.course(0, -0.031, -0.163, 0.999, 0.652, 1.021, 0.166, iron);
  head.course(0, 0.541, -0.126, 1.096, 0.252, 1.064, 0.157, oxide);
  head.box(0, 0.481, 0.402, 0.792, 0.346, 0.258, ink, 0, 0, -0.173);
  head.box(0, 0.774, 0.393, 0.757, 0.105, 0.312, safety, 0, 0, -0.125);
  head.box(0, 0.481, 0.539, 0.694, 0.104, 0.032, scarlet);
  head.addPrism(0.063, 0.466, 0.567, 7, 0.122, 0.123, 0.072, { ...scarlet, axis: 'z' });
  head.plate(0.063, 0.489, 0.606, 0.111, 0.068, light);
  head.vent(0.001, 0.796, -0.12, 0.707, 0.482, dark);
  for (const s of signs) {
    const x = 0.767 * s;
    head.course(x, 0.309, -0.115, 0.625, 0.386, 0.901, 0.119, carmine);
    head.box(x, 0.36, 0.298, 0.324, 0.213, 0.111, safety);
    head.box(x, 0.644, -0.129, 0.485, 0.142, 0.725, steel, 0, s * 0.193);
    head.addPrism(x, 0.039, 0.128, 7, 0.174, 0.244, 0.625, { ...iron, axis: 'z' });
    head.addPrism(x, 0.026, 0.62, 7, 0.116, 0.152, 0.572, { ...steel, axis: 'z' });
    head.addPrism(x, 0.026, 0.906, 6, 0.152, 0.172, 0.175, { ...ink, axis: 'z' });
    head.plate(x, 0.032, 0.999, 0.09, 0.082, scarlet);
    head.box(0.388 * s, 0.818, -0.531, 0.058, s === 1 ? 0.759 : 0.492, 0.059, steel, 0, -s * 0.144);
    head.box(0.428 * s, s === 1 ? 1.192 : 1.067, -0.532, 0.089, 0.124, 0.089, scarlet);
    const leg = new Workshop();
    leg.addPrism(0, 0, 0, 8, 0.242, 0.242, 0.387, { ...steel, axis: 'x' });
    leg.beam([0, 0.026, -0.061], [s * 0.148, -0.412, 0.213], 0.255, iron);
    leg.beam([s * 0.145, -0.373, 0.219], [s * 0.156, -0.892, -0.139], 0.215, steel);
    leg.box(s * 0.144, -0.428, 0.263, 0.352, 0.344, 0.252, oxide, 0, 0, 0.224);
    leg.box(s * 0.144, -0.447, 0.401, 0.252, 0.098, 0.042, amber);
    leg.beam([s * 0.235, -0.478, 0.042], [s * 0.232, -0.881, -0.191], 0.061, copper);
    leg.course(s * 0.175, -1.032, 0.056, 0.511, 0.228, 0.766, 0.125, dark);
    for (const toe of signs) leg.box(0.177 * s + 0.119 * toe, -0.948, 0.429, 0.163, 0.167, 0.276, steel, 0, 0, 0.257);
    model.parts[s < 0 ? 'legL' : 'legR'] = part(leg, [0.51 * s, 1.046, 0]);
  }
  model.parts.turret = part(head, [0, 1.244, 0]);
  return model;
}

export function securitySites() {
  return {
    garrison_strongpoint: strongpoint(),
    corporate_vault: vault(),
    rogue_turret: rogue(),
    sentry_mech: sentry(),
  };
}
