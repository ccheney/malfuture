import {
  bar,
  block,
  hand,
  lathe,
  rig,
  shell,
  sides,
  spike,
  stack,
  tube,
  type Metal,
  type Paint,
  type Point,
  type Shop,
} from './garage.js';
import { lamp, patch } from './chassis.js';

/** Broad scrap paddles with a painted tip and a heavy hub, big enough to read as a disc. */
export function fan(m: Metal, p: Paint, n: number, r: number, spin: number, blade = p.zinc) {
  const thick = r * 0.045;
  for (let k = 0; k < n; k++) {
    const angle = (k * Math.PI * 2) / n,
      c = Math.cos(angle),
      s = Math.sin(angle);
    const at = (a: number, b: number, y: number): Point => [r * (a * c - b * s * spin), y, r * (a * s + b * c * spin)];
    // The leading edge rides high, so light catches one side of every blade.
    const lead = (a: number, b: number) => at(a, b, thick * 1.4);
    const trail = (a: number, b: number) => at(a, b, -thick * 0.4);
    const inner = [lead(0.1, -0.08), lead(0.72, -0.17), trail(0.72, 0.1), trail(0.1, 0.08)];
    const tip = [lead(0.72, -0.17), lead(0.96, -0.18), trail(0.93, 0.09), trail(0.72, 0.1)];
    for (const [quad, top] of [
      [inner, blade],
      [tip, p.ochre],
    ] as const) {
      m.addQuad(quad[0], quad[1], quad[2], quad[3], top, [0, 1, 0]);
      const under = quad.map(([x, y, z]): Point => [x, y - thick, z]);
      m.addQuad(under[0], under[1], under[2], under[3], p.sootIron, [0, -1, 0]);
      m.addQuad(quad[0], quad[1], under[1], under[0], p.scrapIron, [s * spin, 0, -c * spin]);
    }
  }
  lathe(
    m,
    [0, -thick * 1.5, 0],
    [0, 1, 0],
    [
      [0, r * 0.21],
      [r * 0.13, r * 0.21],
      [r * 0.2, r * 0.12],
      [r * 0.29, 0],
    ],
    8,
    [p.rustOrange, p.rustOrange, p.ochre]
  );
}

/** Fly-by-night: a shark-jawed cockpit slung between two ducted barrels. */
function wasp(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  // Lower jaw, upper snout and the glazed greenhouse behind it.
  shell(
    m,
    0,
    0.44,
    [
      [-0.34, 0.3],
      [0.46, 0.2],
      [0.74, 0.3],
      [0.65, 0.37],
      [-0.34, 0.46],
    ],
    { top: p.primer, side: p.rustPlate, under: p.sootIron },
    0.05
  );
  shell(
    m,
    0,
    0.42,
    [
      [-0.36, 0.42],
      [0.56, 0.41],
      [0.84, 0.43],
      [0.78, 0.52],
      [0.38, 0.66],
      [-0.2, 0.72],
      [-0.4, 0.6],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.warningRed },
    0.07
  );
  shell(
    m,
    0,
    0.34,
    [
      [-0.08, 0.62],
      [0.52, 0.58],
      [0.3, 0.75],
      [0.0, 0.78],
    ],
    p.glass,
    0.04,
    0.2
  );
  m.addBox(0, 0.77, 0.13, 0.08, 0.045, 0.36, { ...p.ochre, rot: [0.08, 0, 0] });
  for (const s of sides) {
    bar(m, [s * 0.15, 0.6, 0.5], [s * 0.13, 0.76, 0.29], 0.035, p.ochre);
    // Bone teeth hang from the snout and stand in the jaw.
    for (let i = 0; i < 4; i++) {
      const z = 0.36 + i * 0.105;
      spike(m, [s * 0.2, 0.44, z], [s * 0.215, 0.33, z + 0.02], 0.045, p.chalkStencil);
    }
    m.addBox(s * 0.2, 0.51, 0.6, 0.05, 0.06, 0.12, p.warningRed);
    const x = s * 0.82;
    // Stub wing, then the open barrel that carries the rotor.
    shell(
      m,
      s * 0.42,
      0.5,
      [
        [-0.24, 0.48],
        [0.16, 0.46],
        [0.12, 0.55],
        [-0.22, 0.57],
      ],
      { top: s < 0 ? p.rustOrange : p.zinc, side: p.scrapIron, under: p.sootIron },
      0.02
    );
    bar(m, [s * 0.18, 0.32, 0.12], [x * 0.86, 0.4, -0.02], 0.06, p.zinc);
    lathe(
      m,
      [x, 0.2, -0.04],
      [0, 1, 0],
      [
        [0, 0.1],
        [0.06, 0.2],
        [0.28, 0.23],
        [0.32, 0.2],
        [0.4, 0.12],
        [0.41, 0],
      ],
      10,
      [p.dieselEmber, s < 0 ? p.rustPlate : p.ochre, p.zinc, p.oiledSteel, p.sootIron]
    );
    for (const e of sides) bar(m, [x, 0.42, -0.04 + e * 0.2], [x, 0.58, -0.04 + e * 0.06], 0.05, p.zinc);
    bar(m, [x, 0.34, 0.16], [x, 0.3, 0.5], 0.075, p.oiledSteel);
    m.addBox(x, 0.3, 0.52, 0.12, 0.12, 0.12, p.ochre);
    fan(part('rotor' + hand(s), [x, 0.64, -0.04]), p, 3, 0.53, s, s < 0 ? p.zinc : p.corrugatedTin);
    // Splayed tail fins.
    shell(
      m,
      s * 0.13,
      0.05,
      [
        [-0.88, 0.46],
        [-0.58, 0.46],
        [-0.72, 0.76],
        [-0.92, 0.78],
      ],
      s < 0 ? p.rustOrange : p.ochre,
      0,
      -0.6
    );
  }
  lathe(
    m,
    [0, 0.54, -0.3],
    [0, 0.02, -1],
    [
      [0, 0.19],
      [0.16, 0.18],
      [0.18, 0.13],
      [0.34, 0.12],
      [0.36, 0.14],
      [0.52, 0.11],
      [0.6, 0],
    ],
    8,
    [p.rustPlate, p.zinc, p.scrapIron, p.ochre, p.rustPlate, p.warningRed]
  );
  const t = part('turret', [0, 0.289, 0.354]);
  lathe(
    t,
    [0, 0.0, 0],
    [0, -1, 0],
    [
      [0, 0.19],
      [0.07, 0.18],
      [0.14, 0.09],
      [0.14, 0],
    ],
    10,
    [p.oiledSteel, p.scrapIron, p.sootIron]
  );
  const gun = part('barrel', [0, -0.036, 0.113], 'turret');
  for (const s of sides)
    lathe(
      gun,
      [0.08 * s, -0.02, -0.02],
      [0, 0, 1],
      [
        [0, 0.05],
        [0.3, 0.05],
        [0.32, 0.075],
        [0.44, 0.075],
        [0.44, 0.035],
        [0.38, 0],
      ],
      8,
      [p.zinc, p.ochre, p.ochre, p.sootIron, p.sootIron]
    );
  return g.finish('gunship', 0.78);
}

/** Bog runner: air-cushion sled with patched rubber skirts and an open propeller ring. */
function skiff(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  block(
    m,
    0,
    0.1,
    -0.02,
    1.34,
    0.2,
    1.36,
    { top: p.asphalt, side: p.sootIron },
    { cut: 0.3, bevel: 0.07, taper: 0.92 }
  );
  block(m, 0, 0.29, -0.02, 1.12, 0.1, 1.22, { top: p.rustPlate, side: p.primer }, { cut: 0.26, bevel: 0.035 });
  shell(
    m,
    0,
    0.62,
    [
      [-0.1, 0.37],
      [0.62, 0.37],
      [0.5, 0.48],
      [0.24, 0.56],
      [-0.1, 0.56],
    ],
    { top: p.rustOrange, side: p.rustOrange },
    0.05
  );
  shell(
    m,
    0,
    0.42,
    [
      [-0.1, 0.52],
      [0.34, 0.52],
      [0.18, 0.65],
      [-0.08, 0.67],
    ],
    p.glass,
    0.03,
    0.16
  );
  patch(m, 0, 0.675, 0.04, 0.3, 0.2, p.zinc, 0.05);
  for (const s of sides) {
    patch(m, s * 0.44, 0.395, 0.24, 0.2, 0.42, s < 0 ? p.ochre : p.rustOrange, s * 0.04);
    lamp(m, p, s * 0.4, 0.42, 0.5, 0.055);
    const x = s * 0.638;
    for (const z of [-0.36, -0.54]) bar(m, [s * 0.42, 0.35, z + 0.06], [x, 0.41, z], 0.07, p.zinc);
    const rudder = part('fin' + hand(s), [x, 0.391, -0.418]);
    shell(
      rudder,
      0,
      0.05,
      [
        [-0.24, -0.02],
        [0.14, -0.02],
        [-0.08, 0.27],
        [-0.28, 0.29],
      ],
      s < 0 ? p.rustOrange : p.ochre
    );
    rudder.addBox(0, 0.19, -0.14, 0.058, 0.07, 0.2, p.chalkStencil);
  }
  lathe(
    m,
    [0, 0.34, -0.429],
    [0, 1, 0],
    [
      [0, 0.4],
      [0.17, 0.4],
      [0.2, 0.36],
      [0.17, 0.31],
      [0.04, 0.29],
      [0.04, 0],
    ],
    14,
    [[p.ochre, p.rustPlate], [p.ochre, p.rustPlate], [p.ochre, p.rustPlate], p.scrapIron, p.sootIron]
  );
  fan(part('fan', [0, 0.451, -0.429]), p, 5, 0.29, 1);
  const t = part('turret', [0, 0.476, 0.431]);
  block(
    t,
    0,
    -0.04,
    0,
    0.3,
    0.16,
    0.32,
    { top: p.rustPlate, side: p.oiledSteel },
    { cut: 0.07, bevel: 0.03, taper: 0.86 }
  );
  const rail = part('barrel', [0, 0.061, 0.092], 'turret');
  rail.addBox(0, 0, 0.281, 0.068, 0.074, 0.536, p.arcCyan);
  for (const s of sides)
    shell(
      rail,
      s * 0.071,
      0.06,
      [
        [0.006, -0.061],
        [0.486, -0.039],
        [0.594, 0.042],
        [0.003, 0.063],
      ],
      p.zinc
    );
  rail.addBox(0, 0, 0.162, 0.236, 0.141, 0.079, p.ochre);
  return g.finish('skimmer', 0.76);
}

/** Storm-walker: four girder legs under a boiler, with a caged ball of lightning on its back. */
function stomper(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  block(
    m,
    0,
    0.44,
    0,
    0.6,
    0.24,
    0.62,
    { top: p.scrapIron, side: p.primer, under: p.sootIron },
    { cut: 0.16, bevel: 0.05, floor: true }
  );
  for (const s of sides)
    for (const end of sides) {
      const rear = end === -1;
      const leg = part((rear ? 'legRear' : 'leg') + hand(s), [s * 0.263, 0.576, end * 0.195]);
      const joint: Point = [s * 0.21, 0.08, end * 0.16],
        ankle: Point = [s * 0.22, -0.44, end * 0.2];
      const paint = s === end ? p.rustOrange : p.rustPlate;
      bar(leg, [0, 0, 0], joint, 0.15, p.scrapIron, 0.13);
      lathe(
        leg,
        [joint[0] - s * 0.1, joint[1], joint[2]],
        [s, 0, 0],
        [
          [0, 0.11],
          [0.18, 0.11],
          [0.21, 0.06],
          [0.21, 0],
        ],
        8,
        [p.oiledSteel, p.ochre, p.ochre]
      );
      // Shin guard: a flared plate wider than the strut behind it.
      bar(leg, joint, ankle, 0.1, p.oiledSteel);
      const [za, zb, zc] = [end * 0.14, end * 0.32, end * 0.36];
      shell(
        leg,
        s * 0.22,
        0.25,
        [
          [za, 0.06],
          [zb - end * 0.03, 0.12],
          [zc, -0.28],
          [zb, -0.42],
          [za + end * 0.02, -0.4],
        ],
        { top: paint, side: paint },
        0.035
      );
      block(
        leg,
        s * 0.22,
        -0.576,
        end * 0.23,
        0.27,
        0.13,
        0.34,
        { top: p.zinc, side: p.scrapIron },
        { cut: 0.07, bevel: 0.045, taper: 0.8 }
      );
      for (const u of sides)
        spike(
          leg,
          [s * 0.22 + u * 0.07, -0.53, end * 0.34],
          [s * 0.22 + u * 0.09, -0.555, end * 0.5],
          0.06,
          p.chalkStencil
        );
    }
  m.addCylinder(0, 0.75, 0, 0.27, 0.3, 0.15, 12, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.819, 0]);
  shell(
    t,
    0,
    0.7,
    [
      [-0.36, -0.05],
      [0.3, -0.07],
      [0.43, 0.03],
      [0.3, 0.17],
      [-0.28, 0.2],
      [-0.4, 0.08],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.sootIron },
    0.07
  );
  shell(
    t,
    0,
    0.4,
    [
      [0.3, 0.02],
      [0.405, 0.04],
      [0.33, 0.13],
    ],
    p.weldArc
  );
  patch(t, -0.2, 0.2, 0.12, 0.22, 0.24, p.zinc, 0.12);
  lathe(
    t,
    [0, 0.16, -0.045],
    [0, 1, 0],
    [
      [0, 0.3],
      [0.08, 0.27],
      [0.1, 0.2],
      [0.12, 0],
    ],
    12,
    [p.ochre, p.burntIron, p.sootIron]
  );
  for (const s of sides) {
    // Ribbed insulator towers lean in over the ball.
    lathe(
      t,
      [s * 0.29, 0.12, -0.14],
      [s * 0.08, 1, 0],
      [
        [0, 0.09],
        [0.08, 0.11],
        [0.12, 0.06],
        [0.18, 0.1],
        [0.22, 0.055],
        [0.28, 0.09],
        [0.34, 0.05],
        [0.4, 0.05],
        [0.42, 0],
      ],
      8,
      [p.weldedBrass, p.weldedBrass, p.chalkStencil, p.chalkStencil, p.weldedBrass, p.weldedBrass, p.zinc, p.zinc]
    );
    tube(
      t,
      [
        [s * 0.335, 0.5, -0.16],
        [s * 0.3, 0.64, -0.12],
        [s * 0.12, 0.69, -0.06],
      ],
      0.03,
      p.zinc,
      5
    );
  }
  stack(t, p, 0.18, 0.14, -0.33, 0.34, 0.055, [0.1, 1, -0.4]);
  const spark = part('core', [0, 0.359, -0.045], 'turret');
  lathe(
    spark,
    [0, -0.12, 0],
    [0, 1, 0],
    [
      [0, 0.08],
      [0.07, 0.18],
      [0.17, 0.21],
      [0.27, 0.17],
      [0.35, 0.07],
      [0.37, 0],
    ],
    10,
    p.arcCyan
  );
  const arc = part('barrel', [0, 0.149, 0.221], 'turret');
  for (const s of sides) {
    bar(arc, [s * 0.142, 0.001, 0], [s * 0.18, 0.05, 0.27], 0.08, p.weldedBrass);
    spike(arc, [s * 0.18, 0.05, 0.25], [s * 0.05, 0.07, 0.46], 0.06, p.arcCyan);
  }
  return g.finish('empwalker', 0.8);
}

export function buildSpecialists(shop: Shop) {
  return { gunship: wasp(shop), skimmer: skiff(shop), empwalker: stomper(shop) };
}
