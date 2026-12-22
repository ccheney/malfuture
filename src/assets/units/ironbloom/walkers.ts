import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

// Rail-Howitzer. A siege bore slung between four raised knees, breech high over the hips.
export function howitzer(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'siege', 0.92);
  body.armour(
    0,
    [
      [-1.08, 0.5, 0.62, 0.5, 0.54, 0.62, 0.7],
      [-0.86, 0.7, 0.96, 0.74, 0.4, 0.56, 0.77],
      [0.36, 0.7, 0.94, 0.72, 0.4, 0.56, 0.77],
      [0.72, 0.5, 0.66, 0.5, 0.5, 0.58, 0.68],
    ],
    { belly: p.steel, side: p.red, roof: p.iron, nose: p.steel }
  );
  body.vents(0, 0.77, -0.7, 0.56, 0.24, 4, p.lava);
  body.lamps(0, 0.59, 0.722, 0.5, 0.09, p.hot, 4);
  // Two cast yokes carry the leg trunnions. Each diagonal pair steps on its own.
  for (const end of sides) {
    const z = end * 0.691 - 0.167;
    body.addBox(0, 0.566, z, 1.16, 0.2, 0.26, p.steel);
    for (const s of sides) {
      const leg = part((end === 1 ? 'leg' : 'legRear') + side(s), [s * 0.534, 0.581, z]);
      const knee: Vec3Tuple = [s * 0.21, 0.2, end * 0.2],
        ankle: Vec3Tuple = [s * 0.25, -0.44, end * 0.13];
      leg.strut([0, -0.02, 0], knee, 0.21, 0.2, p.gold);
      leg.strut(knee, ankle, 0.15, 0.15, p.steel);
      // Shin guard, flared at the top so the knee reads as a shoulder.
      leg.armour(
        s * 0.25,
        [
          [end * 0.17 - 0.17, 0.12, 0.2, 0.16, -0.24, 0.1, 0.27],
          [end * 0.17, 0.18, 0.3, 0.22, -0.32, 0.1, 0.34],
          [end * 0.17 + 0.17, 0.12, 0.2, 0.16, -0.24, 0.1, 0.27],
        ],
        { belly: p.red, side: p.red, roof: p.chalk }
      );
      leg.addPrism(s * 0.4, 0.1, end * 0.17, 8, 0.08, 0.08, 0.05, { ...p.gold, axis: 'x' });
      leg.line([s * 0.12, -0.02, end * 0.02], [s * 0.22, -0.4, end * 0.04], 0.04, p.rim);
      const toe = end * 0.13;
      leg.hull(
        s * 0.25,
        [
          [toe - 0.24, 0.27, -0.581, -0.52, 0.2],
          [toe, 0.36, -0.581, -0.38, 0.22],
          [toe + 0.24, 0.27, -0.581, -0.52, 0.2],
        ],
        p.steel,
        p.plate
      );
    }
  }
  body.turn(0, 0.76, -0.114, 12, [
    [0, 0.47, p.steel],
    [0.07, 0.47, p.gold],
    [0.1, 0.4, p.seam],
    [0.1, 0, p.steel],
  ]);
  const turret = part('turret', [0, 0.86, -0.114]);
  turret.hull(
    0,
    [
      [-0.5, 0.7, 0, 0.14],
      [0.3, 0.76, 0, 0.14],
      [0.46, 0.6, 0.02, 0.09],
    ],
    p.steel,
    p.iron
  );
  for (const s of sides) {
    // Trunnion cheeks: broad at the foot, leaning in to the pin.
    turret.profile(
      s * 0.29,
      s * 0.44,
      [
        [-0.52, 0.04],
        [0.44, 0.04],
        [0.44, 0.14],
        [0.17, 0.46],
        [-0.17, 0.52],
        [-0.42, 0.3],
      ],
      p.red,
      p.red,
      0.03
    );
    turret.joint(0.45 * s, 0.301, 0, s, 0.15, 0.08);
  }
  // Everything past the trunnion pin recoils as one piece.
  const barrel = part('barrel', [0, 0.301, 0], 'turret');
  const gun = new Machine(p);
  gun.armour(
    0,
    [
      [-0.86, 0.3, 0.4, 0.3, -0.16, 0, 0.18],
      [-0.72, 0.38, 0.54, 0.38, -0.2, 0.02, 0.28],
      [-0.1, 0.38, 0.54, 0.38, -0.18, 0.02, 0.28],
      [0.22, 0.32, 0.42, 0.3, -0.16, 0.02, 0.22],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.seam }
  );
  gun.vents(0, 0.28, -0.52, 0.28, 0.26, 4, p.copper);
  gun.stripes(0, 0.28, -0.2, 0.32, 0.13);
  // Smouldering breech.
  gun.drum(0, 0.02, 0, 8, [
    [-0.885, 0, p.lava],
    [-0.865, 0.11, p.hot],
    [-0.93, 0.15, p.gold],
    [-0.84, 0.17, p.gold],
  ]);
  gun.drum(0, 0, 0, 12, [
    [0.2, 0.2, p.seam],
    [0.52, 0.19, p.plate],
    [0.54, 0.225, p.seam],
    [0.64, 0.225, p.gold],
    [0.66, 0.17, p.seam],
    [1.14, 0.16, p.iron],
    [1.2, 0.25, p.seam],
    [1.5, 0.265, p.red],
    [1.56, 0.24, p.chalk],
    [1.56, 0.17, p.rim],
    [1.4, 0.15, p.seam],
    [1.4, 0, p.lava],
  ]);
  for (const s of sides) gun.addBox(0.16 * s, -0.12, 0.72, 0.1, 0.1, 1.0, p.steel);
  barrel.merge(gun, 0, 0, 0, -0.314);
  return finish();
}

// Tesla-Goliath. All shoulders: two live coils on a hunched back, and a head sunk between them.
export function goliath(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'empwalker', 0.8);
  body.armour(
    0,
    [
      [-0.27, 0.32, 0.5, 0.42, 0.6, 0.7, 0.82],
      [-0.12, 0.38, 0.6, 0.46, 0.55, 0.7, 0.84],
      [0.16, 0.38, 0.6, 0.46, 0.55, 0.7, 0.84],
      [0.28, 0.28, 0.42, 0.36, 0.6, 0.7, 0.8],
    ],
    { belly: p.steel, side: p.gold, roof: p.seam }
  );
  body.turn(0, 0.8, 0, 8, [
    [0, 0.24, p.seam],
    [0.17, 0.3, p.steel],
    [0.17, 0, p.black],
  ]);
  for (const s of sides) {
    const leg = part('leg' + side(s), [0.338 * s, 0.692, 0]);
    const x = 0.09 * s;
    leg.strut([0.02 * s, 0, 0], [x, -0.26, 0.1], 0.2, 0.22, p.steel);
    leg.joint(0, 0, 0, s, 0.16, 0.26);
    leg.strut([x, -0.24, 0.08], [x, -0.6, -0.04], 0.18, 0.2, p.seam);
    // Knee and shin are one flared plate, wide at the ankle.
    leg.armour(
      x,
      [
        [-0.17, 0.26, 0.3, 0.2, -0.56, -0.42, -0.3],
        [0.06, 0.32, 0.36, 0.26, -0.58, -0.4, -0.14],
        [0.24, 0.26, 0.3, 0.2, -0.5, -0.36, -0.17],
      ],
      { belly: p.steel, side: p.red, roof: p.red }
    );
    leg.lamps(x, -0.31, 0.236, 0.15, 0.09, p.arc, 1);
    leg.armour(
      x,
      [
        [-0.32, 0.34, 0.34, 0.24, -0.692, -0.63, -0.56],
        [-0.16, 0.44, 0.44, 0.32, -0.692, -0.62, -0.49],
        [0.16, 0.48, 0.48, 0.34, -0.692, -0.62, -0.48],
        [0.4, 0.4, 0.4, 0.3, -0.692, -0.65, -0.6],
      ],
      { belly: p.steel, side: p.iron, roof: p.plate }
    );
    for (const t of sides) leg.addBox(x + t * 0.12, -0.66, 0.41, 0.13, 0.064, 0.1, p.gold);
  }
  const turret = part('turret', [0, 0.923, 0]);
  turret.armour(
    0,
    [
      [-0.5, 0.44, 0.62, 0.42, 0.12, 0.26, 0.46],
      [-0.28, 0.56, 0.84, 0.52, 0.05, 0.28, 0.63],
      [0.02, 0.58, 0.86, 0.54, 0.02, 0.26, 0.6],
      [0.36, 0.4, 0.6, 0.42, 0.06, 0.2, 0.36],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.steel }
  );
  turret.vents(0, 0.622, -0.13, 0.36, 0.2, 3, p.arc);
  // Exposed generator drum across the back.
  turret.addPrism(0, 0.3, -0.46, 8, 0.17, 0.17, 0.5, { ...p.steel, axis: 'x' });
  for (const x of [-0.14, 0, 0.14]) turret.addPrism(x, 0.3, -0.46, 8, 0.19, 0.19, 0.06, { ...p.copper, axis: 'x' });
  turret.armour(
    0,
    [
      [0.24, 0.28, 0.36, 0.26, 0.2, 0.32, 0.52],
      [0.42, 0.28, 0.36, 0.24, 0.17, 0.3, 0.47],
      [0.54, 0.22, 0.28, 0.2, 0.18, 0.27, 0.36],
    ],
    { belly: p.steel, side: p.chalk, roof: p.chalk, nose: p.seam }
  );
  turret.lamps(0, 0.275, 0.54, 0.24, 0.1, p.arc, 1);
  const core = part('core', [0, 0.416, -0.031], 'turret');
  for (const s of sides) {
    const x = s * 0.6;
    turret.armour(
      x,
      [
        [-0.36, 0.2, 0.32, 0.22, -0.02, 0.14, 0.32],
        [-0.2, 0.28, 0.46, 0.32, -0.1, 0.12, 0.4],
        [0.16, 0.28, 0.46, 0.32, -0.1, 0.12, 0.4],
        [0.36, 0.2, 0.34, 0.24, -0.04, 0.12, 0.28],
      ],
      { belly: p.steel, side: p.red, roof: p.red, nose: p.steel },
      -s * 0.02
    );
    turret.lamps(x, 0.11, 0.362, 0.2, 0.15, p.arc, 3);
    turret.stripes(x - s * 0.02, 0.4, 0.13, 0.26, 0.07, 5);
    // Porcelain stack, copper collar, live cap.
    turret.turn(x - s * 0.02, 0.38, -0.06, 8, [
      [0, 0.19, p.steel],
      [0.06, 0.18, p.gold],
      [0.08, 0.1, p.seam],
      [0.3, 0.09, p.arc],
      [0.32, 0, p.steel],
    ]);
    for (let i = 0; i < 3; i++)
      turret.addPrism(x - s * 0.02, 0.485 + 0.08 * i, -0.06, 8, 0.145, 0.165, 0.045, p.copper);
    core.turn(s * 0.58, 0.225, -0.029, 10, [
      [0, 0.1, p.arc],
      [0.03, 0.2, p.seam],
      [0.09, 0.225, p.blue],
      [0.15, 0.19, p.arc],
      [0.19, 0.08, p.chalk],
      [0.19, 0, p.chalk],
    ]);
  }
  const barrel = part('barrel', [0, 0.104, 0.289], 'turret');
  barrel.drum(0, 0, 0, 8, [
    [0, 0.13, p.seam],
    [0.08, 0.13, p.gold],
    [0.11, 0.09, p.seam],
    [0.15, 0.09, p.copper],
    [0.2, 0, p.arc],
  ]);
  return finish();
}
