import {
  axle,
  bar,
  cab,
  fold,
  hand,
  hull,
  pennant,
  rig,
  sides,
  stack,
  tooth,
  type Plate,
  type Point,
  type Shop,
} from './garage.js';
import { bumper, engine, halftrack, plough, tracks } from './chassis.js';

function technical(shop: Shop) {
  const g = rig(shop),
    { p, part, body: m } = g;
  axle(g, 0, 0.355, -0.372, 0.218, 0.192, p.rustPlate);
  axle(g, 1, 0.366, 0.382, 0.192, 0.169, p.zinc);
  hull(m, 0, 0.265, 0, 0.602, 0.187, 1.081, 0.056, p.scrapIron, 0.975);
  fold(
    m,
    0,
    0.556,
    [
      [0.153, 0.299],
      [0.55, 0.301],
      [0.593, 0.375],
      [0.168, 0.479],
    ],
    p.rustOrange,
    p.primer
  );
  bumper(m, p, 0.555, 0.226, 0.647);
  m.addBox(0, 0.426, 0.363, 0.265, 0.09, 0.199, { ...p.oiledSteel, rot: [0.161, 0, 0] });
  for (const s of sides) {
    m.addBox(s * 0.067, 0.455, 0.459, 0.086, 0.047, 0.035, p.sootIron);
    m.addBox(s * 0.271, 0.398, -0.293, 0.068, 0.161, 0.502, p.rustPlate);
    // Bare tube frame and a rolled sun awning.
    bar(m, [s * 0.244, 0.342, 0.277], [s * 0.21, 0.61, 0.106], 0.04, p.zinc);
    bar(m, [s * 0.238, 0.341, -0.176], [s * 0.21, 0.61, 0.003], 0.047, p.oiledSteel);
    m.addBox(s * 0.132, 0.391, 0.032, 0.191, 0.192, 0.097, { ...p.burntIron, rot: [-0.189, 0, 0] });
  }
  bar(m, [-0.245, 0.615, 0.059], [0.245, 0.615, 0.059], 0.061, p.ochre, 0.077);
  m.addBox(0, 0.545, 0.187, 0.439, 0.061, 0.033, { ...p.glass, rot: [-0.424, 0, 0] });
  m.addBox(0, 0.344, -0.296, 0.46, 0.066, 0.441, p.sootIron);
  m.addBox(0, 0.369, -0.545, 0.587, 0.131, 0.043, p.rustOrange);
  for (const s of sides) m.addBox(s * 0.211, 0.38, -0.568, 0.108, 0.057, 0.033, p.warningRed);
  m.addCylinder(0, 0.499, -0.315, 0.089, 0.128, 0.274, 6, p.oiledSteel);
  const t = part('turret', [0, 0.592, -0.303]);
  fold(
    t,
    0,
    0.141,
    [
      [-0.176, 0.035],
      [0.111, 0.035],
      [0.113, 0.155],
      [-0.12, 0.176],
    ],
    p.scrapIron,
    p.rustOrange
  );
  t.addBox(-0.123, 0.113, -0.026, 0.124, 0.124, 0.205, p.hazardAmber);
  t.addBox(0.118, 0.136, 0.035, 0.106, 0.18, 0.096, { ...p.rustOrange, rot: [-0.26, 0, 0.13] });
  const tube = part('barrel', [0, 0.122, 0.058], 'turret');
  tube.addCylinder(0, 0, 0.232, 0.032, 0.048, 0.499, 6, { ...p.zinc, axis: 'z' });
  tube.addBox(0, 0, 0.445, 0.095, 0.092, 0.149, p.scrapIron);
  tube.addBox(0, 0, 0.521, 0.052, 0.059, 0.014, p.sootIron);
  pennant(part('mast', [0.265, 0.413, -0.511]), p, 0.417, 0.214);
  return g.finish('scout', 0.65);
}

function brawler(shop: Shop) {
  const g = rig(shop),
    { p, part, body: m } = g;
  tracks(g, 0.493, 0, 0.299, 1.438, 0.416);
  hull(m, 0, 0.339, 0.013, 0.839, 0.393, 1.39, 0.138, p.scrapIron, 0.904, -0.048, p.rustPlate);
  plough(m, p, 0.711, 0.244, 1.117, 0.303);
  engine(m, p, 0, 0.523, -0.519, 0.614, 0.291);
  for (const s of sides) {
    stack(m, p, 0.401 * s, 0.466, -0.598, s < 0 ? 0.324 : 0.25, 0.056);
    m.addBox(0.265 * s, 0.479, 0.586, 0.144, 0.052, 0.106, p.weldArc);
  }
  m.addCylinder(0, 0.562, 0.083, 0.35, 0.372, 0.118, 8, p.sootIron);
  const t = part('turret', [0, 0.601, 0.084]);
  hull(t, 0, 0.113, 0, 0.858, 0.257, 0.697, 0.182, p.rustOrange, 0.793, -0.056, p.rustOrangeMatte);
  hull(t, -0.106, 0.252, -0.083, 0.346, 0.063, 0.307, 0.097, p.oiledSteel, 0.975, 0, p.zinc);
  t.addBox(-0.117, 0.304, 0.032, 0.223, 0.061, 0.07, p.scrapIron);
  t.addBox(-0.117, 0.304, 0.07, 0.157, 0.029, 0.012, p.dieselEmber);
  t.addBox(0.168, 0.238, -0.057, 0.067, 0.027, 0.523, p.chalkStencil);
  for (const s of sides) {
    const vent = part('vent' + hand(s), [s * 0.322, 0.154, -0.111], 'turret');
    vent.addBox(s * 0.098, 0, 0, 0.102, 0.192, 0.374, { ...p.primer, rot: [0, 0, s * 0.167] });
    for (let i = -1; i <= 1; i++)
      vent.addBox(s * 0.144, 0.038, i * 0.104, 0.031, 0.123, 0.04, { ...p.zinc, rot: [-0.258, 0, s * 0.135] });
    tooth(t, [s * 0.25, 0.115, 0.252], [s * 0.263, 0.078, 0.433], 0.131, 0.123, p.ochre);
  }
  const gun = part('barrel', [0, 0.102, 0.22], 'turret');
  gun.addCylinder(0, 0, 0.133, 0.116, 0.131, 0.285, 8, { ...p.scrapIron, axis: 'z' });
  gun.addCylinder(0, 0, 0.43, 0.07, 0.079, 0.48, 8, { ...p.zinc, axis: 'z' });
  gun.addCylinder(0, 0, 0.317, 0.091, 0.094, 0.089, 8, { ...p.burntIron, axis: 'z' });
  fold(
    gun,
    0,
    0.248,
    [
      [0.582, -0.082],
      [0.896, -0.094],
      [0.968, 0.084],
      [0.629, 0.12],
      [0.583, 0.056],
    ],
    p.oiledSteel,
    p.rustPlate
  );
  gun.addBox(0, 0, 0.932, 0.159, 0.116, 0.035, { ...p.sootIron, rot: [0.381, 0, 0] });
  for (const s of sides)
    gun.addBox(0.123 * s, 0.013, 0.746, 0.026, 0.127, 0.052, { ...p.sootIron, rot: [0.327, 0, 0] });
  return g.finish('tank', 0.82);
}

function fireRig(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  halftrack(g);
  cab(m, p, 0, 0.425, 0.418, 0.574, 0.239, 0.424);
  for (const s of sides) {
    const x = s * 0.38;
    m.addCylinder(x, 0.602, -0.369, 0.168, 0.149, 0.776, 8, { ...p.primer, axis: 'z' });
    m.addCylinder(x, 0.602, -0.771, 0.104, 0.129, 0.066, 8, { ...p.dieselEmber, axis: 'z' });
    for (const z of [-0.62, -0.161]) m.addCylinder(x, 0.602, z, 0.182, 0.18, 0.083, 8, { ...p.ochre, axis: 'z' });
  }
  m.addCylinder(0, 0.585, -0.083, 0.242, 0.27, 0.272, 7, p.oiledSteel);
  const t = part('turret', [0, 0.694, -0.079]);
  hull(t, 0, 0.063, -0.022, 0.634, 0.197, 0.449, 0.103, p.rustOrange, 0.78, -0.035);
  for (const s of sides) {
    // Ember-coloured louvers open from the twin pressurised jackets.
    t.addBox(s * 0.23, 0.12, -0.053, 0.117, 0.139, 0.257, p.dieselEmber);
    const vent = part('vent' + hand(s), [s * 0.184, 0.153, -0.054], 'turret');
    for (let i = -1; i <= 1; i++)
      vent.addBox(s * 0.072, 0.053, i * 0.099, 0.177, 0.051, 0.074, { ...p.oiledSteel, rot: [-0.38, 0, 0] });
  }
  const gun = part('barrel', [0, 0.119, 0.097], 'turret');
  gun.addBox(0, 0, 0.118, 0.307, 0.139, 0.283, p.scrapIron);
  for (const s of sides) {
    const x = s * 0.103;
    gun.addCylinder(x, 0, 0.527, 0.048, 0.052, 0.612, 6, { ...p.zinc, axis: 'z' });
    gun.addCylinder(x, 0, 0.864, 0.094, 0.056, 0.207, 7, { ...p.rustPlate, axis: 'z' });
    gun.addCylinder(x, 0, 0.967, 0.069, 0.075, 0.033, 7, { ...p.moltenAlloy, axis: 'z' });
    tooth(gun, [x, 0, 0.975], [s * 0.126, 0.038, 1.112], 0.095, 0.104, p.weldArc);
  }
  gun.addBox(0, 0, 0.653, 0.332, 0.116, 0.072, p.rustOrange);
  return g.finish('flamer', 0.76);
}

function thunderhead(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  // Open gun carriage on high, widely spread tyres.
  axle(g, 0, 0.553, -0.449, 0.315, 0.275, p.zinc);
  axle(g, 1, 0.534, 0.321, 0.251, 0.22, p.rustPlate);
  hull(m, 0, 0.325, -0.036, 0.911, 0.292, 1.406, 0.078, p.primer, 0.91, 0, p.scrapIron);
  cab(m, p, 0.174, 0.434, 0.438, 0.465, 0.298, 0.461, p.zinc);
  bumper(m, p, 0.684, 0.266, 0.813);
  for (const s of sides) m.addBox(0.458 * s, 0.352, 0.012, 0.103, 0.176, 0.212, p.rustOrange);
  stack(m, p, -0.308, 0.448, 0.337, 0.344, 0.063);
  for (const s of sides) {
    bar(m, [s * 0.286, 0.425, -0.254], [s * 0.631, 0.065, -0.834], 0.102, p.hazardAmber, 0.132);
    m.addBox(0.619 * s, 0.067, -0.83, 0.303, 0.115, 0.156, p.oiledSteel);
  }
  m.addCylinder(0, 0.55, -0.236, 0.338, 0.412, 0.191, 8, p.rustOrange);
  const t = part('turret', [0, 0.604, -0.237]);
  for (const s of sides) {
    fold(
      t,
      s * 0.216,
      0.114,
      [
        [-0.411, 0.018],
        [0.295, 0.021],
        [0.128, 0.252],
        [-0.126, 0.318],
      ],
      p.oiledSteel,
      p.rustOrange
    );
    t.addCylinder(s * 0.257, 0.217, 0, 0.126, 0.121, 0.12, 8, { ...p.zinc, axis: 'x' });
    t.addBox(s * 0.385, 0.116, -0.178, 0.164, 0.198, 0.423, p.burntIron);
    for (let i = -1; i <= 1; i++)
      t.addCylinder(s * 0.385, 0.225, -0.183 + i * 0.129, 0.04, 0.056, 0.211, 6, p.weldedBrass);
  }
  const gun = part('barrel', [0, 0.225, 0], 'turret');
  const at = (z: number): Point => [0, z * 0.266, z];
  // Inclined barrel is built along the same centreline as its bands.
  function sleeve(z: number, r: number, length: number, mat: Plate) {
    gun.addCylinder(...at(z), r, r, length, 8, { ...mat, axis: 'z', rot: [-Math.atan(0.266), 0, 0] });
  }
  sleeve(-0.045, 0.17, 0.548, p.scrapIron);
  sleeve(0.342, 0.146, 0.393, p.rustOrange);
  sleeve(0.816, 0.09, 0.713, p.zinc);
  sleeve(0.832, 0.113, 0.105, p.ochre);
  sleeve(1.251, 0.148, 0.296, p.oiledSteel);
  sleeve(1.396, 0.093, 0.017, p.sootIron);
  for (const s of sides) {
    bar(gun, [s * 0.108, 0.041, 0.11], [s * 0.108, 0.211, 0.677], 0.058, p.burntIron);
    gun.addBox(s * 0.148, 0.331, 1.236, 0.034, 0.109, 0.084, p.dieselEmber);
  }
  return g.finish('siege', 0.94);
}

function railBuster(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  halftrack(g, 0.125);
  cab(m, p, -0.159, 0.428, 0.364, 0.391, 0.295, 0.462, p.rustPlate);
  stack(m, p, 0.254, 0.453, 0.295, 0.314, 0.069);
  m.addCylinder(0, 0.612, -0.234, 0.291, 0.371, 0.319, 8, p.oiledSteel);
  const t = part('turret', [0, 0.739, -0.215]);
  hull(t, 0, 0.126, -0.063, 0.747, 0.271, 0.689, 0.149, p.rustOrange, 0.737, -0.057);
  t.addBox(0, 0.278, -0.191, 0.239, 0.077, 0.329, p.sootIron);
  for (const s of sides) {
    t.addCylinder(0.321 * s, 0.175, -0.088, 0.107, 0.109, 0.568, 6, { ...p.oxidizedCopper, axis: 'z' });
    t.addBox(0.31 * s, 0.261, -0.093, 0.059, 0.057, 0.491, p.arcCyan);
    t.addBox(0.32 * s, 0.185, 0.067, 0.191, 0.202, 0.091, p.zinc);
  }
  const coil = part('coil', [0, 0.167, 0.407], 'turret');
  coil.addCylinder(0, 0, 0, 0.16, 0.173, 0.239, 8, { ...p.scrapIron, axis: 'z' });
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    coil.addBox(0.16 * Math.cos(a), 0.16 * Math.sin(a), 0, 0.081, 0.073, 0.251, {
      ...(i % 2 ? p.ochre : p.arcCyan),
      rot: [0, 0, a],
    });
  }
  const gun = part('barrel', [0, 0.167, 0.14], 'turret');
  gun.addBox(0, 0, 0.746, 0.061, 0.063, 1.044, p.arcCyan);
  for (const s of sides) {
    const x = 0.091 * s;
    fold(
      gun,
      x,
      0.084,
      [
        [-0.08, -0.052],
        [1.353, -0.065],
        [1.487, 0.043],
        [0.013, 0.094],
      ],
      p.oiledSteel,
      p.zinc
    );
    gun.addBox(x, 0, 1.137, 0.102, 0.146, 0.071, p.rustOrange);
    gun.addBox(x, 0.011, 0.704, 0.102, 0.16, 0.136, p.ochre);
  }
  return g.finish('railgun', 0.88);
}

export function buildArmor(shop: Shop) {
  return {
    scout: technical(shop),
    tank: brawler(shop),
    flamer: fireRig(shop),
    siege: thunderhead(shop),
    railgun: railBuster(shop),
  };
}
