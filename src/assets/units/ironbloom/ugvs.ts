import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

// K-9 Striker. All shoulder and gun, on four heavy paws.
export function striker(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'droid', 0.35);
  const hide = { belly: p.steel, side: p.red, roof: p.red };
  // Red haunch and chest shells over a narrow bare waist.
  body.hull(
    0,
    [
      [-0.32, 0.2, 0.34, 0.5],
      [0.14, 0.22, 0.34, 0.54],
    ],
    p.steel,
    p.iron
  );
  body.armour(
    0,
    [
      [-0.46, 0.16, 0.24, 0.16, 0.36, 0.43, 0.51],
      [-0.34, 0.26, 0.4, 0.26, 0.3, 0.43, 0.58],
      [-0.2, 0.24, 0.36, 0.22, 0.32, 0.44, 0.56],
    ],
    hide
  );
  body.armour(
    0,
    [
      [0.02, 0.24, 0.42, 0.26, 0.33, 0.46, 0.6],
      [0.14, 0.3, 0.52, 0.32, 0.3, 0.46, 0.63],
      [0.3, 0.26, 0.46, 0.28, 0.32, 0.46, 0.58],
      [0.4, 0.18, 0.3, 0.2, 0.36, 0.45, 0.52],
    ],
    hide
  );
  // Square bulldog muzzle. The visor is the brightest thing on the machine.
  body.armour(
    0,
    [
      [0.36, 0.2, 0.3, 0.22, 0.34, 0.44, 0.53],
      [0.48, 0.28, 0.38, 0.32, 0.29, 0.42, 0.59],
      [0.63, 0.26, 0.34, 0.28, 0.28, 0.4, 0.49],
      [0.78, 0.2, 0.25, 0.2, 0.31, 0.37, 0.43],
    ],
    { belly: p.steel, side: p.red, roof: p.chalk, nose: p.seam }
  );
  const visor = new Machine(p);
  visor.addBox(0, 0, 0, 0.35, 0.13, 0.06, p.seam);
  visor.lamps(0, 0, 0.031, 0.31, 0.12, p.hot);
  body.merge(visor, 0, 0.55, 0.57, -0.95);
  const tail = part('mast', [0, 0.43, -0.38]);
  tail.strut([0, 0, 0], [0, 0.18, -0.17], 0.06, 0.06, p.steel);
  tail.addBox(0, 0.18, -0.17, 0.09, 0.07, 0.11, { ...p.pilot, rot: [0.81, 0, 0] });
  for (const s of sides)
    for (const end of sides) {
      const front = end === 1;
      const leg = part((front ? 'leg' : 'legRear') + side(s), [s * 0.191, 0.434, front ? 0.23 : -0.245]);
      const x = s * 0.1,
        knee: Vec3Tuple = [x, -0.17, front ? -0.05 : 0.07],
        hock: Vec3Tuple = [x + s * 0.02, -0.35, front ? 0.03 : -0.05];
      // Rounded haunch, bare shin, broad paw.
      leg.armour(
        x,
        [
          [-0.13, 0.08, 0.13, 0.08, -0.15, -0.06, 0.05],
          [-0.04, 0.1, 0.19, 0.11, -0.2, -0.04, 0.12],
          [0.08, 0.1, 0.19, 0.11, -0.2, -0.04, 0.11],
          [0.15, 0.08, 0.13, 0.08, -0.13, -0.05, 0.03],
        ],
        { belly: p.steel, side: p.red, roof: front ? p.chalk : p.red }
      );
      leg.addPrism(x + s * 0.09, -0.04, 0.02, 8, 0.06, 0.06, 0.04, { ...p.gold, axis: 'x' });
      leg.strut(knee, hock, 0.11, 0.12, p.gold);
      const toe = hock[2] + 0.04;
      leg.hull(
        x + s * 0.02,
        [
          [toe - 0.11, 0.15, -0.434, -0.36],
          [toe, 0.19, -0.434, -0.31, 0.14],
          [toe + 0.14, 0.17, -0.434, -0.385, 0.14],
        ],
        p.steel,
        p.iron
      );
    }
  const turret = part('turret', [0, 0.548, -0.055]);
  turret.addPrism(0, 0.03, 0, 8, 0.14, 0.17, 0.09, p.steel);
  turret.armour(
    0,
    [
      [-0.26, 0.16, 0.22, 0.16, 0.07, 0.13, 0.2],
      [-0.16, 0.22, 0.32, 0.22, 0.05, 0.13, 0.28],
      [0.08, 0.22, 0.32, 0.22, 0.05, 0.13, 0.28],
      [0.17, 0.16, 0.24, 0.17, 0.07, 0.13, 0.22],
    ],
    { belly: p.steel, side: p.chalk, roof: p.chalk, nose: p.steel }
  );
  turret.chevron(0, 0.28, -0.04, 0.2, 0.22, p.red);
  turret.addPrism(0.21, 0.14, -0.05, 8, 0.12, 0.12, 0.11, { ...p.gold, axis: 'x' });
  const barrel = part('barrel', [0, 0.145, 0.115], 'turret');
  barrel.drum(0, 0, 0, 8, [
    [0, 0.08, p.steel],
    [0.12, 0.08, p.iron],
    [0.14, 0.055, p.gold],
    [0.33, 0.052, p.plate],
    [0.34, 0.085, p.seam],
    [0.5, 0.085, p.red],
    [0.5, 0.055, p.rim],
    [0.44, 0, p.black],
  ]);
  return finish();
}

// Tread-Mule. Three bare rockets on a tilted cradle, wider than the mule that carries them.
export function salvo(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'rocket', 0.38);
  tracks(0.335, 0, 0.22, 0.3, 0.98, 2);
  body.armour(
    0,
    [
      [-0.47, 0.4, 0.46, 0.4, 0.14, 0.24, 0.32],
      [-0.34, 0.44, 0.5, 0.44, 0.08, 0.24, 0.4],
      [0.2, 0.44, 0.5, 0.44, 0.08, 0.24, 0.4],
      [0.53, 0.4, 0.46, 0.38, 0.15, 0.2, 0.26],
    ],
    { belly: p.steel, side: p.steel, roof: p.chalk, nose: p.seam }
  );
  body.lamps(0, 0.21, 0.53, 0.38, 0.075);
  const turn = part('turret', [0, 0.38, -0.024]);
  turn.addPrism(0, 0.05, 0, 8, 0.17, 0.21, 0.1, p.steel);
  for (const s of sides)
    turn.profile(
      s * 0.12,
      s * 0.2,
      [
        [-0.2, 0.06],
        [0.2, 0.06],
        [0.09, 0.36],
        [-0.09, 0.36],
      ],
      p.gold,
      p.gold
    );
  const barrel = part('barrel', [0, 0.32, 0], 'turret');
  const cradle = new Machine(p);
  cradle.addBox(0, -0.15, -0.03, 0.86, 0.06, 0.62, p.steel);
  cradle.addBox(0, -0.02, -0.37, 0.84, 0.28, 0.07, p.seam);
  for (const s of sides)
    cradle.profile(
      s * 0.41,
      s * 0.49,
      [
        [-0.42, -0.2],
        [0.22, -0.2],
        [0.36, -0.06],
        [0.2, 0.11],
        [-0.34, 0.16],
        [-0.42, 0.08],
      ],
      p.red,
      p.red
    );
  cradle.addBox(0, 0.145, -0.14, 0.92, 0.05, 0.14, p.red);
  cradle.stripes(0, 0.17, -0.14, 0.6, 0.12, 6);
  for (const x of [-0.27, 0, 0.27])
    cradle.drum(x, 0, 0, 8, [
      [-0.44, 0.06, p.lava],
      [-0.46, 0.1, p.seam],
      [-0.36, 0.128, p.steel],
      [0.17, 0.128, p.chalk],
      [0.23, 0.128, p.seam],
      [0.26, 0.128, p.red],
      [0.42, 0.075, p.red],
      [0.5, 0, p.gold],
    ]);
  barrel.merge(cradle, 0, 0, 0, -0.36);
  return finish();
}

// Arc-Welder Spider under a foreman's hard hat.
export function welder(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'engineer', 0.38);
  body.turn(0, 0, -0.028, 10, [
    [0.25, 0.12, p.seam],
    [0.31, 0.25, p.steel],
    [0.41, 0.3, p.steel],
    [0.42, 0.38, p.seam],
    [0.46, 0.39, p.gold],
    [0.48, 0.32, p.gold],
    [0.57, 0.27, p.gold],
    [0.64, 0.14, p.gold],
    [0.64, 0, p.gold],
  ]);
  // The ridge and the peak turn the dome into a helmet.
  body.profile(
    -0.05,
    0.05,
    [
      [-0.38, 0.45],
      [0.33, 0.45],
      [0.27, 0.57],
      [0.12, 0.67],
      [-0.18, 0.67],
      [-0.33, 0.57],
    ],
    p.chalk,
    p.chalk
  );
  body.plan(
    0.425,
    0.035,
    [
      [-0.25, 0.2],
      [0.25, 0.2],
      [0.2, 0.44],
      [-0.2, 0.44],
    ],
    p.gold,
    p.gold
  );
  const beacon = part('beacon', [0, 0.617, -0.028]);
  beacon.turn(0, 0, 0, 6, [
    [0, 0.1, p.steel],
    [0.06, 0.1, p.steel],
    [0.065, 0.075, p.red],
    [0.15, 0.07, p.hot],
    [0.18, 0, p.red],
  ]);
  beacon.addBox(0, 0.1, 0.07, 0.07, 0.08, 0.03, p.seam);
  body.hull(
    0,
    [
      [0.15, 0.34, 0.26, 0.42],
      [0.33, 0.36, 0.24, 0.42],
      [0.4, 0.28, 0.28, 0.4],
    ],
    p.red,
    p.red,
    p.seam
  );
  body.lamps(0, 0.34, 0.4, 0.27, 0.11, p.arc, 2);
  for (const s of sides) {
    // Gas bottles ride upright on the back.
    body.turn(s * 0.12, 0.3, -0.37, 8, [
      [0, 0.09, p.steel],
      [0.03, 0.1, p.red],
      [0.31, 0.1, p.red],
      [0.38, 0.05, p.chalk],
      [0.44, 0.04, p.gold],
      [0.44, 0, p.gold],
    ]);
    for (const end of sides) {
      const leg = part((end > 0 ? 'leg' : 'legRear') + side(s), [s * 0.188, 0.38, end * 0.136]);
      const hinge: Vec3Tuple = [s * 0.2, 0.12, end * 0.16],
        foot: Vec3Tuple = [s * 0.29, -0.33, end * 0.26];
      leg.strut([0, -0.02, 0], hinge, 0.13, 0.12, p.steel);
      leg.strut(hinge, foot, 0.1, 0.1, p.plate);
      leg.strut([s * 0.19, 0.18, end * 0.15], [s * 0.25, -0.13, end * 0.215], 0.17, 0.16, p.red);
      leg.addPrism(...foot, 6, 0.07, 0.115, 0.1, p.steel);
    }
    const tool = part('tool' + side(s), [s * 0.166, 0.41, 0.225]);
    const elbow: Vec3Tuple = [s * 0.16, -0.05, 0.16],
      wrist: Vec3Tuple = [s * 0.02, -0.13, 0.33];
    tool.strut([s * 0.04, -0.06, 0], elbow, 0.1, 0.1, p.steel);
    tool.joint(...elbow, s, 0.085, 0.12);
    tool.strut(elbow, wrist, 0.13, 0.12, p.red);
    tool.drum(wrist[0], wrist[1], wrist[2] - 0.02, 6, [
      [0, 0.07, p.steel],
      [0.07, 0.07, p.gold],
      [0.1, 0.045, p.copper],
      [0.2, 0.015, p.arc],
      [0.2, 0, p.arc],
    ]);
  }
  return finish();
}

// Slag-Burner. A pressure vat on tractor wheels with a wide spray bar out front.
export function burner(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'purge', 0.4);
  wheels(0.375, [-0.3], 0.22, 0.25);
  wheels(0.365, [0.35], 0.19, 0.19);
  body.hull(
    0,
    [
      [-0.5, 0.42, 0.2, 0.38],
      [-0.4, 0.5, 0.13, 0.46],
      [0.3, 0.5, 0.13, 0.44],
      [0.54, 0.44, 0.18, 0.36],
    ],
    p.steel,
    p.iron
  );
  for (const s of sides) {
    // Cycle fenders follow each tyre.
    body.profile(
      s * 0.25,
      s * 0.5,
      [
        [-0.56, 0.38],
        [-0.42, 0.53],
        [-0.18, 0.53],
        [-0.03, 0.4],
        [0.02, 0.42],
        [-0.15, 0.6],
        [-0.45, 0.6],
        [-0.62, 0.42],
      ],
      p.red,
      p.red
    );
    body.profile(
      s * 0.25,
      s * 0.48,
      [
        [0.12, 0.38],
        [0.26, 0.42],
        [0.46, 0.42],
        [0.6, 0.3],
        [0.64, 0.33],
        [0.5, 0.49],
        [0.22, 0.49],
        [0.1, 0.45],
      ],
      p.red,
      p.red
    );
    body.lamps(s * 0.16, 0.29, 0.542, 0.13, 0.08);
    body.addBox(0.24 * s, 0.15, 0.6, 0.5, 0.2, 0.07, { ...p.gold, rot: [0.27, 0.24 * s, 0] });
  }
  const vat = new Machine(p);
  vat.turn(0, 0, 0, 10, [
    [-0.46, 0, p.steel],
    [-0.42, 0.13, p.plate],
    [-0.33, 0.215, p.plate],
    [-0.29, 0.225, p.gold],
    [-0.24, 0.225, p.gold],
    [-0.23, 0.205, p.seam],
    [0.23, 0.205, p.liquid],
    [0.24, 0.225, p.seam],
    [0.29, 0.225, p.gold],
    [0.33, 0.215, p.gold],
    [0.42, 0.13, p.plate],
    [0.46, 0, p.plate],
  ]);
  body.merge(vat, 0, 0.7, -0.27, 0, 0, Math.PI / 2);
  body.addBox(0, 0.7, -0.27, 0.07, 0.45, 0.45, p.steel);
  body.addBox(0, 0.48, -0.27, 0.42, 0.1, 0.34, p.steel);
  const turret = part('turret', [0, 0.432, 0.179]);
  turret.shell(0, 0, 0, 0.4, 0.2, 0.36, p.red, 0.09, 0.04, p.chalk);
  turret.addBox(0, 0.22, 0.06, 0.24, 0.08, 0.13, p.seam);
  turret.lamps(0, 0.22, 0.126, 0.22, 0.07, p.crystal);
  for (const s of sides)
    turret.addPipe(
      [
        [s * 0.17, 0.13, 0.12],
        [s * 0.2, 0.15, 0.26],
        [s * 0.06, 0.12, 0.36],
      ],
      0.032,
      5,
      { ...p.liquid, cap: false }
    );
  const barrel = part('barrel', [0, 0.102, 0.111], 'turret');
  barrel.drum(0, 0, 0, 8, [
    [0, 0.1, p.steel],
    [0.18, 0.085, p.iron],
    [0.2, 0.07, p.seam],
    [0.32, 0.07, p.liquid],
    [0.34, 0.09, p.gold],
  ]);
  barrel.hull(
    0,
    [
      [0.33, 0.18, -0.08, 0.08],
      [0.46, 0.6, -0.1, 0.07],
      [0.56, 0.62, -0.1, 0.03],
    ],
    p.seam,
    p.gold
  );
  barrel.lamps(0, -0.035, 0.56, 0.56, 0.085, p.crystal, 6);
  return finish();
}
