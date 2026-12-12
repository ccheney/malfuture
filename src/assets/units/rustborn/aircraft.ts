import { bar, cab, caution, fold, hand, hull, rig, sides, stack, tooth, type Shop } from './garage.js';
import { fan } from './specialists.js';

export function interceptor(shop: Shop) {
  const { body: m, p, part, finish } = rig(shop);
  // A clipped-wing air racer. The exposed radial engines have mismatched
  // fairings, cooling fins and opposite-handed timber propellers.
  fold(
    m,
    0,
    0.286,
    [
      [-0.991, 0.42],
      [-0.726, 0.293],
      [0.417, 0.211],
      [0.86, 0.306],
      [0.923, 0.447],
      [0.412, 0.598],
      [-0.076, 0.583],
      [-0.971, 0.52],
    ],
    p.rustOrange,
    p.scrapIron
  );
  hull(m, 0, 0.568, 0.121, 0.363, 0.303, 0.682, 0.079, p.glass, 0.693, -0.133);
  hull(m, 0, 0.735, -0.02, 0.294, 0.053, 0.419, 0.042, p.zinc);
  m.addBox(0, 0.761, -0.02, 0.079, 0.013, 0.409, p.rustOrange);
  bar(m, [0, 0.598, 0.41], [0, 0.456, 0.909], 0.059, p.chalkStencil, 0.023);
  for (let i = 0; i < 4; i++) m.addBox(0, 0.568 - 0.006 * i, -0.344 - 0.082 * i, 0.182, 0.026, 0.045, p.sootIron);
  bar(m, [0, 0.723, 0.188], [0, 0.568, 0.421], 0.034, p.ochre);
  m.addBox(0, 0.407, 0.925, 0.264, 0.149, 0.063, p.sootIron);
  caution(m, p, 0, 0.401, 0.958, 0.25, 0.111, 4);
  tooth(m, [0, 0.308, 0.841], [0, 0.276, 1.178], 0.176, 0.133, p.chalkStencil);
  const plume = part('exhaust', [0, 0.395, -0.476]);
  for (const s of sides) {
    const x = s * 0.486;
    const facing = s < 0 ? p.rustOrange : p.ochre;
    bar(m, [s * 0.127, 0.332, 0.096], [s * 1.089, 0.398, -0.131], 0.411, facing, 0.074);
    bar(m, [s * 0.319, 0.371, -0.165], [s * 1.146, 0.425, -0.355], 0.106, p.oiledSteel, 0.067);
    m.addBox(1.064 * s, 0.39, -0.164, 0.093, 0.115, 0.475, p.scrapIron);
    m.addBox(1.064 * s, 0.39, 0.076, 0.066, 0.073, 0.031, p.weldArc);
    bar(m, [x * 0.27, 0.201, 0.501], [x, 0.317, 0.042], 0.057, p.zinc);
    m.addCylinder(x, 0.395, -0.029, 0.186, 0.142, 0.872, 8, { ...p.oiledSteel, axis: 'z' });
    m.addCylinder(x, 0.395, 0.27, 0.203, 0.185, 0.332, 8, { ...facing, axis: 'z' });
    m.addCylinder(x, 0.395, 0.447, 0.167, 0.172, 0.038, 8, { ...p.sootIron, axis: 'z' });
    for (let i = 0; i < 4; i++)
      m.addCylinder(x, 0.395, -0.023 - 0.098 * i, 0.192 - i * 0.014, 0.189 - i * 0.014, 0.046, 8, {
        ...(i === 2 || s === 1 ? p.zinc : p.weldedBrass),
        axis: 'z',
        capBottom: false,
      });
    const prop = part('prop' + hand(s), [x, 0.395, 0.498]);
    prop.addCylinder(0, 0, 0.052, 0.016, 0.093, 0.179, 7, { ...p.rustOrange, axis: 'z' });
    for (let i = 0; i < 3; i++) {
      const a = i * ((2 * Math.PI) / 3),
        dx = Math.sin(a),
        dy = Math.cos(a);
      prop.addBox(dx * 0.167, dy * 0.167, 0, 0.071, 0.298, 0.031, { ...p.burntIron, rot: [0, 0, -a] });
      prop.addBox(dx * 0.321, dy * 0.321, 0, 0.072, 0.047, 0.032, { ...p.ochre, rot: [0, 0, -a] });
    }
    plume.addCylinder(x, 0, -0.119, 0.078, 0.017, 0.267, 6, { ...p.dieselEmber, axis: 'z' });
    bar(m, [0, 0.462, -0.787], [s * 0.522, 0.507, -0.867], 0.233, p.rustPlate, 0.072);
    const rudder = part('fin' + hand(s), [s * 0.402, 0.507, -0.842]);
    fold(
      rudder,
      0,
      0.042,
      [
        [-0.201, 0.028],
        [-0.243, 0.329],
        [-0.066, 0.322],
        [0.168, -0.023],
      ],
      p.ochre,
      facing
    );
    rudder.addBox(0, 0.251, -0.11, 0.054, 0.043, 0.217, p.chalkStencil);
  }
  return finish('interceptor', 0.71);
}

export function dropship(shop: Shop) {
  const { body: m, p, part, finish } = rig(shop);
  // Old convoy bus with a corrugated cabin, landing floats and a stepped
  // tandem rotor line to preserve clearance where the disks overlap.
  hull(m, 0, 0.351, -0.078, 0.769, 0.377, 1.985, 0.143, p.burntIron, 1.057);
  hull(m, 0, 0.506, -0.227, 0.856, 0.545, 1.523, 0.085, p.rustPlate, 0.977);
  cab(m, p, 0, 0.207, 0.846, 0.819, 0.669, 0.708);
  hull(m, 0, 0.793, -0.215, 0.911, 0.081, 1.591, 0.083, p.zinc);
  m.addBox(0, 0.291, 1.197, 0.792, 0.156, 0.105, p.scrapIron);
  caution(m, p, 0, 0.286, 1.253, 0.491, 0.105, 6);
  m.addBox(0, 0.842, 0.02, 0.547, 0.071, 0.187, p.sootIron);
  part('payload', [0, 0.881, 0.02]).addBox(0, 0, 0, 0.471, 0.042, 0.111, p.weldArc);
  for (let j = 0; j < 5; j++) m.addBox(0, 0.846, 0.381 - 0.287 * j, 0.781, 0.038, 0.041, p.scrapIron);
  m.addBox(0, 0.174, -1.093, 0.81, 0.105, 0.122, p.oiledSteel);
  for (const s of sides) {
    const x = s * 0.435;
    m.addBox(s * 0.175, 0.49, -1.063, 0.326, 0.557, 0.047, p.rustOrange);
    m.addBox(s * 0.175, 0.591, -1.087, 0.228, 0.201, 0.031, p.glass);
    m.addBox(s * 0.321, 0.184, -1.153, 0.104, 0.061, 0.031, p.warningRed);
    bar(m, [s * 0.306, 0.231, -1.09], [s * 0.039, 0.45, -1.09], 0.044, p.chalkStencil);
    for (let j = 0; j < 5; j++) {
      const z = 0.381 - 0.287 * j;
      m.addBox(x, 0.583, z, 0.042, 0.233, 0.237, p.glass);
      m.addBox(x, 0.515, z - 0.136, 0.074, 0.582, 0.039, p.scrapIron);
      m.addBox(x, 0.349, z, 0.064, 0.163, 0.246, (j + s) % 3 ? p.rustOrangeMatte : p.primer);
    }
    for (const end of sides) {
      bar(m, [x * 0.91, 0.369, end * 0.503], [x * 1.543, 0.201, end * 0.657], 0.097, p.ochre);
      bar(m, [x, 0.492, end * 0.18], [x * 1.541, 0.236, end * 0.611], 0.064, p.oiledSteel);
    }
    m.addCylinder(s * 0.667, 0.189, -0.038, 0.143, 0.163, 1.539, 8, { ...p.oiledSteel, axis: 'z' });
    for (const z of [-0.622, -0.266, 0.27, 0.568])
      m.addCylinder(s * 0.667, 0.189, z, 0.172, 0.17, 0.09, 8, { ...p.hazardAmber, axis: 'z' });
    m.addBox(s * 0.319, 0.369, 1.192, 0.114, 0.064, 0.039, p.weldArc);
    stack(m, p, s * 0.468, 0.614, -0.963, 0.391, 0.057);
    bar(m, [x, 0.714, s * 0.583], [0, 1.017 - 0.087 * s, s * 0.797], 0.061, p.zinc);
    const y = 1.117 - 0.103 * s,
      z = 0.797 * s;
    hull(m, 0, 0.86, z, 0.392, 0.261, 0.407, 0.067, p.rustOrange, 0.76);
    m.addCylinder(0, (y + 0.939) / 2, z, 0.081, 0.113, y - 0.915, 8, p.sootIron);
    fan(part('rotor' + hand(s), [0, y, z]), p, 3, 0.844, s);
  }
  return finish('dropship', 1.06);
}
