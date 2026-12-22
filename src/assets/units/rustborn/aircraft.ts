import { bar, caution, hand, lathe, rig, shell, sides, spike, stack, type Point, type Shop } from './garage.js';
import { lamp, patch } from './chassis.js';
import { fan } from './specialists.js';

/** A clipped-wing air racer: bathtub fuselage, two huge radials and one wing off another plane. */
export function interceptor(shop: Shop) {
  const { body: m, p, part, finish } = rig(shop);
  shell(
    m,
    0,
    0.34,
    [
      [-0.98, 0.42],
      [-0.6, 0.28],
      [0.5, 0.2],
      [0.92, 0.32],
      [0.96, 0.42],
      [0.5, 0.58],
      [-0.1, 0.62],
      [-0.98, 0.54],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.scrapIron },
    0.07
  );
  shell(
    m,
    0,
    0.27,
    [
      [-0.3, 0.58],
      [0.42, 0.56],
      [0.2, 0.76],
      [-0.14, 0.79],
    ],
    p.glass,
    0.03,
    0.24
  );
  m.addBox(0, 0.775, 0.02, 0.05, 0.05, 0.36, { ...p.ochre, rot: [0.1, 0, 0] });
  shell(
    m,
    0,
    0.1,
    [
      [-0.9, 0.5],
      [-0.24, 0.58],
      [-0.2, 0.72],
      [-0.5, 0.66],
    ],
    p.chalkStencil,
    0.02
  );
  // Ram spike and bared teeth.
  spike(m, [0, 0.36, 0.88], [0, 0.32, 1.26], 0.1, p.chalkStencil);
  for (const s of sides)
    for (let i = 0; i < 3; i++)
      spike(m, [s * 0.17, 0.41, 0.56 + i * 0.12], [s * 0.18, 0.31, 0.6 + i * 0.12], 0.045, p.chalkStencil);
  const plume = part('exhaust', [0, 0.395, -0.476]);
  for (const s of sides) {
    const x = s * 0.486;
    const facing = s < 0 ? p.rustOrange : p.ochre;
    // Wing panels: inner root, outer panel and a chalked tip, each from a different wreck.
    const panels: [number, number, number, number, typeof p.zinc][] = [
      [0.12, 0.72, 0.3, -0.24, facing],
      [0.72, 1.02, 0.2, -0.26, s < 0 ? p.zinc : p.rustOrange],
      [1.02, 1.16, 0.1, -0.28, p.chalkStencil],
    ];
    for (const [a, b, lead, trail, paint] of panels) {
      const y = (u: number) => 0.35 + 0.07 * u;
      const rake = 0.18 * (b - a);
      const plan: Point[] = [
        [s * a, y(a), lead],
        [s * b, y(b), lead - rake],
        [s * b, y(b), trail - rake * 0.4],
        [s * a, y(a), trail],
      ];
      const lift = (q: Point, h: number): Point => [q[0], q[1] + h, q[2]];
      const [top, low] = [plan.map((q) => lift(q, 0.045)), plan.map((q) => lift(q, -0.03))];
      m.addQuad(top[0], top[1], top[2], top[3], paint, [0, 1, 0]);
      m.addQuad(low[0], low[1], low[2], low[3], p.scrapIron, [0, -1, 0]);
      m.addQuad(top[0], top[1], low[1], low[0], p.zinc, [0, 0, 1]);
      m.addQuad(top[2], top[3], low[3], low[2], p.scrapIron, [0, 0, -1]);
      m.addQuad(top[1], top[2], low[2], low[1], p.zinc, [s, 0, 0]);
    }
    bar(m, [s * 0.95, 0.4, 0.1], [s * 0.95, 0.4, 0.48], 0.055, p.oiledSteel);
    m.addBox(s * 0.95, 0.4, 0.5, 0.08, 0.08, 0.07, p.ochre);
    lathe(
      m,
      [x, 0.395, 0.46],
      [0, 0, -1],
      [
        [0.05, 0],
        [0.05, 0.12],
        [0, 0.15],
        [0.05, 0.22],
        [0.3, 0.225],
        [0.32, 0.17],
        [0.42, 0.17],
        [0.44, 0.2],
        [0.5, 0.2],
        [0.52, 0.16],
        [0.86, 0.12],
        [0.9, 0.08],
        [0.8, 0],
      ],
      10,
      [
        p.sootIron,
        p.sootIron,
        p.zinc,
        s < 0 ? p.rustPlate : p.rustOrange,
        p.zinc,
        p.oiledSteel,
        p.weldedBrass,
        p.weldedBrass,
        p.weldedBrass,
        p.oiledSteel,
        p.scrapIron,
        p.dieselEmber,
      ]
    );
    const prop = part('prop' + hand(s), [x, 0.395, 0.498]);
    lathe(
      prop,
      [0, 0, -0.03],
      [0, 0, 1],
      [
        [0, 0.1],
        [0.07, 0.09],
        [0.2, 0],
      ],
      8,
      [p.warningRed, p.ochre]
    );
    for (let i = 0; i < 3; i++) {
      const a = i * ((2 * Math.PI) / 3),
        dx = Math.sin(a),
        dy = Math.cos(a);
      prop.addBox(dx * 0.17, dy * 0.17, 0, 0.09, 0.27, 0.03, { ...p.zinc, rot: [0, 0.3 * s, -a] });
      prop.addBox(dx * 0.34, dy * 0.34, 0, 0.09, 0.08, 0.032, { ...p.ochre, rot: [0, 0.3 * s, -a] });
    }
    plume.addCylinder(x, 0, -0.1, 0.078, 0.017, 0.3, 6, { ...p.dieselEmber, axis: 'z' });
    // Tail plane and swept rudders.
    m.addBox(s * 0.27, 0.49, -0.84, 0.44, 0.05, 0.26, s < 0 ? p.zinc : p.rustPlate);
    const rudder = part('fin' + hand(s), [s * 0.402, 0.507, -0.842]);
    shell(
      rudder,
      s * 0.03,
      0.055,
      [
        [-0.2, -0.05],
        [0.17, -0.05],
        [-0.02, 0.36],
        [-0.26, 0.4],
      ],
      facing
    );
    rudder.addBox(s * 0.03, 0.25, -0.13, 0.064, 0.08, 0.25, p.chalkStencil);
  }
  return finish('interceptor', 0.71);
}

/** A school-bus-sized whale: snarling nose, fat floats and two rotors that belong to a ship. */
export function dropship(shop: Shop) {
  const { body: m, p, part, finish } = rig(shop);
  shell(
    m,
    0,
    0.86,
    [
      [-1.12, 0.36],
      [-0.94, 0.2],
      [0.9, 0.2],
      [1.24, 0.34],
      [1.24, 0.42],
      [-1.12, 0.5],
    ],
    { top: p.primer, side: p.rustPlate, under: p.sootIron },
    0.06
  );
  // Mid band with bus windows, then one long rounded roof.
  shell(
    m,
    0,
    0.8,
    [
      [-1.04, 0.48],
      [1.0, 0.44],
      [0.92, 0.64],
      [-1.06, 0.66],
    ],
    p.glass
  );
  shell(
    m,
    0,
    0.92,
    [
      [-1.12, 0.64],
      [0.98, 0.62],
      [0.92, 0.76],
      [0.7, 0.88],
      [-0.98, 0.88],
      [-1.14, 0.78],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.sootIron },
    0.1
  );
  // Snout with a painted mouth.
  shell(
    m,
    0,
    0.78,
    [
      [0.88, 0.4],
      [1.24, 0.4],
      [1.18, 0.56],
      [0.9, 0.64],
    ],
    { top: p.rustOrange, side: p.rustOrange },
    0.05
  );
  m.addBox(0, 0.36, 1.235, 0.7, 0.12, 0.05, p.warningRed);
  for (let i = -3; i <= 3; i++) spike(m, [i * 0.1, 0.43, 1.25], [i * 0.1, 0.32, 1.28], 0.05, p.chalkStencil);
  for (let j = 0; j < 4; j++)
    m.addBox(0, 0.88, 0.42 - 0.36 * j, 0.74, 0.05, 0.1, [p.zinc, p.ochre, p.zinc, p.rustPlate][j]);
  patch(m, -0.25, 0.9, 0.22, 0.24, 0.2, p.zinc, 0.1);
  m.addBox(0, 0.88, 0.02, 0.6, 0.06, 0.2, p.sootIron);
  part('payload', [0, 0.881, 0.02]).addBox(0, 0.02, 0, 0.5, 0.05, 0.12, p.weldArc);
  // Tail ramp.
  m.addBox(0, 0.36, -1.13, 0.6, 0.34, 0.05, p.zinc);
  caution(m, p, 0, 0.24, 1.246, 0.56, 0.08, 6);
  for (const s of sides) {
    const x = s * 0.4;
    for (let j = 0; j < 6; j++)
      m.addBox(x, 0.56, 0.86 - 0.37 * j, 0.05, 0.22, 0.09, j % 2 ? p.rustOrange : p.rustPlate);
    m.addBox(s * 0.43, 0.36, 0.1, 0.04, 0.16, 1.0, s < 0 ? p.zinc : p.ochre);
    for (const e of sides) bar(m, [x, 0.34, e * 0.5], [s * 0.67, 0.2, e * 0.56], 0.1, p.ochre);
    lathe(
      m,
      [s * 0.68, 0.19, 0.94],
      [0, 0, -1],
      [
        [0, 0],
        [0.18, 0.15],
        [0.36, 0.18],
        [0.38, 0.15],
        [0.86, 0.15],
        [0.88, 0.18],
        [1.1, 0.18],
        [1.12, 0.15],
        [1.6, 0.13],
        [1.78, 0],
      ],
      10,
      [p.chalkStencil, p.rustPlate, p.rustPlate, p.corrugatedTin, p.ochre, p.ochre, p.ochre, p.corrugatedTin, p.primer]
    );
    lamp(m, p, s * 0.28, 0.5, 1.2, 0.065);
    stack(m, p, s * 0.36, 0.8, -0.38, 0.34, 0.065, [s * 0.5, 1, -0.3]);
    const y = 1.117 - 0.103 * s,
      z = 0.797 * s;
    // Rotor pylon, taller at the back.
    lathe(
      m,
      [0, 0.8, z],
      [0, 1, 0],
      [
        [0, 0.27],
        [0.13, 0.24],
        [0.17, 0.13],
        [y - 0.83, 0.1],
        [y - 0.8, 0],
      ],
      10,
      [s < 0 ? p.ochre : p.rustPlate, p.zinc, p.oiledSteel, p.oiledSteel]
    );
    fan(part('rotor' + hand(s), [0, y, z]), p, 4, 0.844, s, s < 0 ? p.zinc : p.corrugatedTin);
  }
  return finish('dropship', 1.06);
}
