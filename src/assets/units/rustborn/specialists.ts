import { bar, fold, hand, hull, rig, sides, tooth, type Metal, type Paint, type Point, type Shop } from './garage.js';

// A swept metal vane with a yellow tip and a much darker lower skin.
export function fan(m: Metal, p: Paint, n: number, r: number, spin: number) {
  const thickness = r * 0.047;
  for (let k = 0; k < n; k++) {
    const angle = (k * Math.PI * 2) / n,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const at = (a: number, b: number, y: number): Point => [r * (a * c - b * s * spin), y, r * (a * s + b * c * spin)];
    const shape = (h: number) => [
      at(0.073, -0.061, h),
      at(0.845, -0.131, h),
      at(1, -0.158, h),
      at(0.958, 0.035, h),
      at(0.83, 0.066, h),
      at(0.109, 0.069, h),
    ];
    const top = shape(thickness),
      bottom = shape(-thickness);
    m.addQuad(top[0], top[1], top[4], top[5], p.oiledSteel, [0, 1, 0]);
    m.addQuad(top[1], top[2], top[3], top[4], p.hazardAmber, [0, 1, 0]);
    m.addQuad(bottom[0], bottom[1], bottom[4], bottom[5], p.sootIron, [0, -1, 0]);
    m.addQuad(bottom[1], bottom[2], bottom[3], bottom[4], p.ochre, [0, -1, 0]);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      if (spin > 0) m.addQuad(top[i], top[j], bottom[j], bottom[i], p.scrapIron);
      else m.addQuad(bottom[i], bottom[j], top[j], top[i], p.scrapIron);
    }
  }
  m.addCylinder(0, 0.029, 0, r * 0.146, r * 0.239, 0.108, 7, p.rustOrange);
  m.addCylinder(0, 0.092, 0, r * 0.084, r * 0.087, 0.027, 6, p.zinc);
}

function wasp(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  // The cockpit hangs below the twin diesel pods. A striped tail counterbalances the nose.
  hull(m, 0, 0.369, 0.053, 0.449, 0.224, 1.012, 0.148, p.scrapIron, 0.991, -0.042);
  hull(m, 0, 0.49, 0.281, 0.423, 0.244, 0.604, 0.139, p.glass, 0.761, -0.13);
  hull(m, 0, 0.613, 0.151, 0.364, 0.063, 0.432, 0.077, p.rustOrange, 0.951);
  for (const s of sides) {
    bar(m, [s * 0.103, 0.359, 0.575], [s * 0.087, 0.635, 0.318], 0.043, p.weldedBrass);
    bar(m, [s * 0.164, 0.387, 0.528], [s * 0.178, 0.626, 0.269], 0.039, p.scrapIron);
    m.addBox(s * 0.219, 0.424, 0.286, 0.078, 0.062, 0.195, p.weldArc);
    const x = s * 0.82;
    bar(m, [s * 0.129, 0.469, -0.067], [x, 0.486, -0.04], 0.183, p.rustPlate, 0.113);
    bar(m, [s * 0.14, 0.341, 0.236], [x, 0.424, -0.04], 0.063, p.zinc);
    bar(m, [s * 0.14, 0.314, -0.335], [x, 0.447, -0.04], 0.056, p.oiledSteel);
    fold(
      m,
      x,
      0.24,
      [
        [-0.301, 0.37],
        [-0.283, 0.498],
        [-0.122, 0.56],
        [0.142, 0.51],
        [0.193, 0.408],
        [0.088, 0.312],
        [-0.218, 0.317],
      ],
      p.rustOrange,
      p.primer
    );
    m.addBox(x, 0.417, 0.164, 0.161, 0.087, 0.053, p.sootIron);
    m.addBox(x, 0.424, -0.298, 0.136, 0.081, 0.034, p.dieselEmber);
    m.addCylinder(x, 0.563, -0.04, 0.079, 0.139, 0.128, 8, p.oiledSteel);
    fan(part('rotor' + hand(s), [x, 0.64, -0.04]), p, 3, 0.419, s);
    // Double rudder with forward-swept shoulders and an amber trailing tab.
    fold(
      m,
      s * 0.118,
      0.055,
      [
        [-0.595, 0.387],
        [-0.45, 0.379],
        [-0.307, 0.518],
        [-0.57, 0.678],
        [-0.669, 0.66],
      ],
      p.ochre,
      p.rustPlate
    );
  }
  m.addCylinder(0, 0.425, -0.315, 0.194, 0.105, 0.682, 7, { ...p.sootIron, axis: 'z' });
  for (let i = 0; i < 3; i++)
    m.addCylinder(0, 0.425, -0.205 - 0.16 * i, 0.183 - i * 0.019, 0.175 - i * 0.02, 0.087, 7, {
      ...p.hazardAmber,
      axis: 'z',
    });
  m.addBox(0, 0.425, -0.663, 0.106, 0.09, 0.053, p.warningRed);
  const t = part('turret', [0, 0.289, 0.354]);
  hull(t, 0, -0.034, 0, 0.297, 0.158, 0.327, 0.071, p.oiledSteel, 0.962);
  t.addBox(0, -0.043, 0.147, 0.078, 0.049, 0.052, p.dieselEmber);
  const gun = part('barrel', [0, -0.036, 0.113], 'turret');
  for (const s of sides) {
    gun.addCylinder(0.091 * s, 0, 0.181, 0.027, 0.036, 0.374, 6, { ...p.zinc, axis: 'z' });
    gun.addBox(0.091 * s, 0, 0.337, 0.085, 0.086, 0.127, p.scrapIron);
  }
  return g.finish('gunship', 0.78);
}

function skiff(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  // Fan sits in an open well aft. The deck is low enough to see the fan blades.
  hull(m, 0, 0.281, -0.083, 0.749, 0.141, 1.266, 0.213, p.scrapIron, 1.049);
  hull(m, 0, 0.377, 0.241, 0.652, 0.171, 0.824, 0.14, p.rustOrange, 0.896, -0.081);
  hull(m, 0, 0.526, 0.072, 0.451, 0.196, 0.421, 0.087, p.glass, 0.666, -0.046);
  m.addBox(0, 0.627, 0.04, 0.34, 0.055, 0.273, p.zinc);
  for (const s of sides) {
    const x = s * 0.638;
    bar(m, [s * 0.21, 0.224, 0.238], [x, 0.287, 0.373], 0.145, p.ochre, 0.081);
    bar(m, [s * 0.193, 0.261, -0.486], [x, 0.266, -0.382], 0.123, p.zinc, 0.069);
    fold(
      m,
      x,
      0.236,
      [
        [-0.637, 0.188],
        [0.373, 0.151],
        [0.694, 0.344],
        [0.594, 0.421],
        [-0.531, 0.353],
      ],
      p.rustPlate,
      p.primer
    );
    hull(m, x, 0.383, -0.082, 0.262, 0.081, 1.048, 0.086, p.rustOrange, 0.931);
    m.addBox(x, 0.429, 0.166, 0.234, 0.022, 0.091, p.chalkStencil);
    m.addBox(x, 0.357, 0.615, 0.108, 0.046, 0.131, p.weldArc);
    const rudder = part('fin' + hand(s), [x, 0.391, -0.418]);
    fold(
      rudder,
      0,
      0.057,
      [
        [-0.134, -0.007],
        [0.223, 0.005],
        [-0.09, 0.244],
        [-0.205, 0.249],
      ],
      p.scrapIron,
      p.hazardAmber
    );
    rudder.addBox(0, 0.16, -0.083, 0.062, 0.055, 0.157, p.primer);
  }
  // Individually folded ring panels leave the engine exposed from above.
  const ring = (i: number, r: number, h: number): Point => {
    const a = ((i + 0.5) * Math.PI) / 5;
    return [r * Math.sin(a), h, -0.429 + r * Math.cos(a)];
  };
  for (let i = 0; i < 10; i++) {
    const j = i + 1;
    const innerA = ring(i, 0.304, 0.512),
      innerB = ring(j, 0.304, 0.512);
    const outerA = ring(i, 0.375, 0.512),
      outerB = ring(j, 0.375, 0.512);
    const panel = i % 2 ? p.rustPlate : p.ochre;
    m.addQuad(innerA, outerA, outerB, innerB, panel);
    m.addQuad(outerA, ring(i, 0.375, 0.345), ring(j, 0.375, 0.345), outerB, panel);
    m.addQuad(innerB, ring(j, 0.304, 0.345), ring(i, 0.304, 0.345), innerA, p.scrapIron);
    m.addQuad(ring(i, 0.304, 0.345), ring(j, 0.304, 0.345), ring(j, 0.375, 0.345), ring(i, 0.375, 0.345), p.sootIron);
  }
  m.addCylinder(0, 0.369, -0.429, 0.298, 0.29, 0.091, 10, p.sootIron);
  fan(part('fan', [0, 0.451, -0.429]), p, 5, 0.273, 1);
  const t = part('turret', [0, 0.476, 0.431]);
  hull(t, 0, 0.045, 0, 0.306, 0.148, 0.321, 0.051, p.oiledSteel, 0.81, 0, p.rustPlate);
  const tube = part('barrel', [0, 0.061, 0.092], 'turret');
  tube.addBox(0, 0, 0.281, 0.068, 0.074, 0.536, p.arcCyan);
  for (const s of sides)
    fold(
      tube,
      s * 0.071,
      0.073,
      [
        [0.006, -0.061],
        [0.486, -0.039],
        [0.594, 0.042],
        [0.003, 0.063],
      ],
      p.zinc,
      p.oiledSteel
    );
  tube.addBox(0, 0, 0.162, 0.236, 0.141, 0.079, p.hazardAmber);
  return g.finish('skimmer', 0.76);
}

function stomper(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  hull(m, 0, 0.551, -0.021, 0.654, 0.275, 0.651, 0.139, p.scrapIron, 1.099, 0.021, p.primer);
  for (const s of sides)
    for (const end of sides) {
      const rear = end === -1;
      const leg = part((rear ? 'legRear' : 'leg') + hand(s), [s * 0.263, 0.576, end * 0.195]);
      const joint: Point = [s * 0.216, -0.182, end * 0.157];
      bar(leg, [0, 0, 0], joint, 0.177, p.rustOrange, 0.153);
      leg.addCylinder(...joint, 0.117, 0.119, 0.177, 7, { ...p.oiledSteel, axis: 'x' });
      leg.addBox(s * 0.307, -0.182, end * 0.157, 0.048, 0.11, 0.119, p.zinc);
      bar(leg, joint, [s * 0.178, -0.481, end * 0.253], 0.126, p.ochre, 0.151);
      bar(leg, [s * 0.107, -0.109, end * 0.029], [s * 0.136, -0.412, end * 0.2], 0.049, p.zinc);
      fold(
        leg,
        s * 0.18,
        0.222,
        [
          [end * 0.079, -0.576],
          [end * 0.417, -0.576],
          [end * 0.376, -0.473],
          [end * 0.19, -0.399],
          [end * 0.083, -0.443],
        ],
        p.oiledSteel,
        p.primer
      );
      leg.addBox(s * 0.191, -0.533, end * 0.39, 0.236, 0.082, 0.081, p.rustPlate);
    }
  m.addCylinder(0, 0.757, 0, 0.266, 0.291, 0.158, 8, p.oiledSteel);
  const t = part('turret', [0, 0.819, 0]);
  hull(t, 0, 0.042, 0, 0.668, 0.215, 0.663, 0.11, p.rustOrange, 0.872, -0.049);
  t.addBox(0, 0.069, 0.299, 0.346, 0.112, 0.089, p.sootIron);
  t.addBox(0, 0.077, 0.347, 0.238, 0.045, 0.019, p.weldArc);
  // Porcelain insulators and forked electrodes around a beating arc globe.
  for (const s of sides) {
    t.addCylinder(0.292 * s, 0.229, -0.125, 0.045, 0.061, 0.358, 6, p.arcCyan);
    for (let k = 0; k < 3; k++)
      t.addCylinder(0.292 * s, 0.183 + k * 0.101, -0.125, 0.097, 0.074, 0.059, 6, k === 1 ? p.zinc : p.weldedBrass);
    bar(t, [s * 0.289, 0.395, -0.125], [s * 0.193, 0.464, -0.084], 0.061, p.corrugatedTin);
  }
  t.addCylinder(0, 0.195, -0.045, 0.158, 0.194, 0.127, 7, p.burntIron);
  const spark = part('core', [0, 0.359, -0.045], 'turret');
  spark.addCylinder(0, -0.056, 0, 0.149, 0.104, 0.149, 8, { ...p.arcCyan, capTop: false });
  spark.addPrism(0, 0.092, 0, 8, 0.053, 0.149, 0.149, { ...p.arcCyan, capBottom: false });
  const arc = part('barrel', [0, 0.149, 0.221], 'turret');
  for (const s of sides) {
    bar(arc, [s * 0.142, 0.001, 0], [s * 0.141, 0.103, 0.219], 0.064, p.weldedBrass);
    tooth(arc, [s * 0.142, 0.088, 0.163], [s * 0.055, 0.119, 0.391], 0.091, 0.101, p.arcCyan);
  }
  return g.finish('empwalker', 0.8);
}

export function buildSpecialists(shop: Shop) {
  return { gunship: wasp(shop), skimmer: skiff(shop), empwalker: stomper(shop) };
}
