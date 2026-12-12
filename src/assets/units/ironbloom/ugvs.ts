import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

export function striker(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'droid', 0.35);
  // Low waist, broad chest, tapered muzzle and a pair of backswept receiver ears.
  body.hull(
    0,
    [
      [-0.43, 0.24, 0.37, 0.46],
      [-0.28, 0.36, 0.31, 0.54],
      [-0.04, 0.27, 0.39, 0.56],
      [0.23, 0.38, 0.3, 0.58, 0.32],
      [0.38, 0.22, 0.39, 0.54],
    ],
    p.steel,
    p.red
  );
  body.hull(
    0,
    [
      [0.27, 0.2, 0.43, 0.55],
      [0.4, 0.32, 0.46, 0.65, 0.25],
      [0.49, 0.29, 0.43, 0.63, 0.23],
      [0.64, 0.16, 0.44, 0.515],
    ],
    p.red,
    p.chalk,
    p.black
  );
  const goggles = new Machine(p);
  goggles.addBox(0, 0, 0, 0.288, 0.103, 0.061, p.seam);
  goggles.lamps(0, 0, 0.031, 0.263, 0.099, p.hot);
  body.merge(goggles, 0, 0.591, 0.547, -0.831);
  body.addBox(0, 0.416, 0.552, 0.18, 0.042, 0.15, p.iron);
  body.addBox(0, 0.427, -0.44, 0.16, 0.054, 0.025, p.lava);
  const tail = part('mast', [0, 0.43, -0.38]);
  tail.strut([0, 0, 0], [0, 0.18, -0.17], 0.046, 0.044, p.plate);
  tail.addBox(0, 0.166, -0.155, 0.063, 0.055, 0.08, { ...p.gold, rot: [0.81, 0, 0] });
  for (const s of sides) {
    body.addPrism(s * 0.112, 0.667, 0.382, 4, 0.014, 0.063, 0.167, {
      ...p.seam,
      topOffsetZ: -0.065,
      topOffsetX: s * 0.036,
    });
    body.addBox(s * 0.158, 0.456, 0.016, 0.05, 0.086, 0.3, p.gold);
    for (const end of sides) {
      const front = end === 1;
      const leg = part((front ? 'leg' : 'legRear') + side(s), [s * 0.191, 0.434, front ? 0.23 : -0.245]);
      const knee: Vec3Tuple = [s * 0.058, -0.176, front ? -0.083 : 0.082],
        hock: Vec3Tuple = [s * 0.05, -0.34, front ? 0.016 : -0.094];
      leg.strut([0, 0, 0], knee, 0.128, 0.138, p.red);
      leg.joint(s * 0.036, 0, 0, s, 0.104, 0.168, front ? p.chalk : p.gold);
      leg.strut(knee, hock, 0.073, 0.076, p.plate);
      leg.addBox(knee[0], knee[1], knee[2], 0.128, 0.071, 0.102, p.gold);
      leg.line([s * 0.042, -0.14, knee[2] - 0.028], [s * 0.04, -0.34, hock[2] - 0.043], 0.021, p.brass);
      leg.strut(hock, [s * 0.048, -0.394, hock[2] + 0.044], 0.1, 0.086, p.steel);
      leg.addBox(s * 0.048, -0.401, hock[2] + 0.055, 0.125, 0.066, 0.158, p.seam);
    }
  }
  const turret = part('turret', [0, 0.548, -0.055]);
  turret.addPrism(0, 0.032, 0, 8, 0.114, 0.136, 0.076, p.iron);
  turret.hull(
    0,
    [
      [-0.208, 0.18, 0.067, 0.132],
      [-0.14, 0.254, 0.046, 0.215, 0.21],
      [0.082, 0.214, 0.064, 0.215, 0.18],
      [0.16, 0.177, 0.082, 0.177],
    ],
    p.steel,
    p.red
  );
  turret.chevron(0, 0.215, -0.038, 0.15, 0.086);
  turret.addBox(0.117, 0.153, 0.052, 0.065, 0.074, 0.155, p.gold);
  turret.lamps(0.117, 0.153, 0.13, 0.062, 0.064, p.lava, 1);
  const barrel = part('barrel', [0, 0.145, 0.115], 'turret');
  barrel.drum(0, 0, 0, 6, [
    [0, 0.053, p.steel],
    [0.15, 0.047, p.plate],
    [0.16, 0.038, p.copper],
    [0.394, 0.033, p.seam],
    [0.413, 0.051, p.rim],
    [0.48, 0.048, p.steel],
    [0.48, 0, p.black],
  ]);
  return finish();
}

export function salvo(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'rocket', 0.38);
  tracks(0.344, 0, 0.209, 0.296, 0.922, 2);
  body.hull(
    0,
    [
      [-0.435, 0.51, 0.172, 0.285],
      [-0.31, 0.55, 0.094, 0.394],
      [0.24, 0.565, 0.094, 0.394],
      [0.46, 0.473, 0.159, 0.273],
    ],
    p.iron,
    p.chalk,
    p.steel
  );
  body.lamps(0, 0.212, 0.46, 0.378, 0.096);
  body.vents(0, 0.394, -0.24, 0.34, 0.114, 3);
  const turn = part('turret', [0, 0.38, -0.024]);
  turn.turn(0, 0, 0, 8, [
    [0, 0.2, p.iron],
    [0.09, 0.161, p.steel],
    [0.099, 0, p.rim],
  ]);
  turn.addBox(0, 0.176, 0, 0.214, 0.225, 0.194, p.steel);
  turn.addBox(0, 0.23, 0.125, 0.13, 0.15, 0.165, p.plate);
  turn.lamps(0, 0.238, 0.208, 0.11, 0.086, p.lava, 1);
  const barrel = part('barrel', [0, 0.32, 0], 'turret');
  // Two independently housed, upward-raked cassettes on a common rocker.
  for (const s of sides) {
    const pod = new Machine(p);
    pod.hull(
      0,
      [
        [-0.306, 0.215, -0.137, 0.118],
        [-0.24, 0.271, -0.175, 0.184, 0.232],
        [0.168, 0.271, -0.175, 0.184, 0.232],
        [0.25, 0.234, -0.164, 0.164],
      ],
      p.steel,
      p.red,
      p.black
    );
    pod.addBox(s * 0.128, 0.009, -0.025, 0.055, 0.227, 0.398, p.red);
    pod.addBox(0, 0.009, 0.136, 0.32, 0.246, 0.068, p.gold);
    pod.stripes(0, 0.184, 0.099, 0.194, 0.083, 3);
    pod.vents(0, 0.184, -0.123, 0.168, 0.146);
    for (const t of sides) {
      pod.drum(0, 0.08 * t, 0.248, 6, [
        [0, 0.08, p.seam],
        [0.021, 0.078, p.plate],
        [0.021, 0.058, p.rim],
        [0.029, 0.052, p.seam],
        [0.099, 0, p.gold],
      ]);
    }
    barrel.merge(pod, s * 0.218, 0, 0, -0.31);
  }
  return finish();
}

export function welder(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'engineer', 0.38);
  body.turn(0, 0, -0.028, 8, [
    [0.252, 0, p.seam],
    [0.307, 0.258, p.steel],
    [0.42, 0.316, p.red],
    [0.556, 0.286, p.chalk],
    [0.64, 0.195, p.chalk],
    [0.64, 0.148, p.iron],
    [0.625, 0, p.seam],
  ]);
  // Enclosed wire drum, spinning warning lamp, horizontal array of welding eyes.
  const beacon = part('beacon', [0, 0.617, -0.028]);
  beacon.turn(0, 0, 0, 6, [
    [0, 0.102, p.steel],
    [0.037, 0.109, p.iron],
    [0.044, 0.081, p.gold],
    [0.13, 0.081, p.hot],
    [0.158, 0, p.gold],
  ]);
  beacon.addBox(0, 0.078, 0.074, 0.068, 0.108, 0.029, p.seam);
  body.hull(
    0,
    [
      [0.153, 0.292, 0.361, 0.576],
      [0.3, 0.396, 0.366, 0.555, 0.327],
      [0.359, 0.292, 0.397, 0.514],
    ],
    p.steel,
    p.gold,
    p.seam
  );
  body.lamps(0, 0.457, 0.359, 0.263, 0.108, p.arc, 3);
  for (const s of sides) {
    body.addPrism(s * 0.106, 0.475, -0.315, 6, 0.068, 0.087, 0.316, p.red);
    body.addPrism(s * 0.106, 0.641, -0.315, 6, 0.042, 0.068, 0.054, p.brass);
    for (const end of sides) {
      const leg = part((end > 0 ? 'leg' : 'legRear') + side(s), [s * 0.188, 0.38, end * 0.136]);
      const hinge: Vec3Tuple = [s * 0.178, 0.111, end * 0.124],
        foot: Vec3Tuple = [s * 0.278, -0.343, end * 0.245];
      leg.strut([0, 0, 0], hinge, 0.118, 0.122, p.iron);
      leg.strut(hinge, foot, 0.087, 0.079, p.steel);
      leg.strut(hinge, [s * 0.229, -0.125, end * 0.186], 0.119, 0.113, p.gold);
      leg.line([s * 0.123, 0.061, end * 0.082], [s * 0.228, -0.29, end * 0.204], 0.022, p.rim);
      leg.addPrism(...hinge, 6, 0.074, 0.074, 0.136, { ...p.red, axis: 'x' });
      leg.addPrism(...foot, 5, 0.049, 0.079, 0.074, p.seam);
    }
    const tool = part('tool' + side(s), [s * 0.166, 0.41, 0.225]);
    tool.strut([0, 0, 0], [s * 0.088, -0.027, 0.174], 0.079, 0.082, p.plate);
    tool.strut([s * 0.088, -0.027, 0.174], [-s * 0.05, -0.089, 0.337], 0.086, 0.081, p.red);
    tool.joint(s * 0.083, -0.024, 0.164, s, 0.059, 0.105);
    tool.drum(-s * 0.053, -0.087, 0.314, 5, [
      [0, 0.05, p.steel],
      [0.085, 0.048, p.iron],
      [0.113, 0.031, p.copper],
      [0.18, 0.013, p.arc],
      [0.18, 0, p.arc],
    ]);
  }
  return finish();
}

export function burner(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'purge', 0.4);
  wheels(0.366, [-0.337, 0.326], 0.208, 0.198);
  body.hull(
    0,
    [
      [-0.527, 0.56, 0.175, 0.365],
      [-0.424, 0.611, 0.123, 0.44],
      [0.323, 0.598, 0.123, 0.441],
      [0.529, 0.53, 0.153, 0.344],
    ],
    p.steel,
    p.iron
  );
  // V scraper ahead of the sealed chassis.
  for (const s of sides) {
    body.addBox(0.226 * s, 0.178, 0.548, 0.466, 0.213, 0.095, { ...p.gold, rot: [0.27, 0.24 * s, 0] });
    body.strut([0.025 * s, 0.075, 0.65], [0.463 * s, 0.075, 0.532], 0.067, 0.067, p.rim);
    body.addBox(0.361 * s, 0.421, -0.02, 0.258, 0.074, 0.88, p.red);
    body.vents(0.361 * s, 0.458, 0.27, 0.187, 0.172, 3);
    body.lamps(s * 0.345, 0.42, 0.42, 0.181, 0.066, p.hot, 1);
  }
  const vessel = new Machine(p);
  vessel.turn(0, 0, 0, 8, [
    [-0.428, 0, p.seam],
    [-0.36, 0.157, p.plate],
    [-0.308, 0.163, p.gold],
    [-0.288, 0.16, p.seam],
    [0.288, 0.16, p.liquid],
    [0.308, 0.163, p.seam],
    [0.36, 0.157, p.gold],
    [0.428, 0, p.plate],
  ]);
  body.merge(vessel, 0, 0.584, -0.318, 0, 0, Math.PI / 2);
  body.addBox(0, 0.585, -0.318, 0.068, 0.351, 0.34, p.steel);
  for (const s of sides) {
    const x = 0.19 * s;
    body.addPipe(
      [
        [x, 0.619, -0.249],
        [x, 0.552, -0.115],
        [x, 0.489, -0.068],
        [x, 0.422, 0.065],
      ],
      0.026,
      5,
      { ...p.brass, cap: false }
    );
    body.addBox(x, 0.422, -0.313, 0.157, 0.116, 0.369, p.steel);
  }
  const turret = part('turret', [0, 0.432, 0.179]);
  turret.shell(0, 0, 0, 0.44, 0.181, 0.355, p.red, 0.082, 0.038, p.chalk);
  turret.stripes(0, 0.181, -0.06, 0.24, 0.08, 4);
  turret.addBox(0, 0.21, 0.042, 0.178, 0.07, 0.122, p.seam);
  turret.lamps(0, 0.21, 0.104, 0.165, 0.068, p.crystal);
  const barrel = part('barrel', [0, 0.102, 0.111], 'turret');
  barrel.drum(0, 0, 0, 6, [
    [0, 0.09, p.steel],
    [0.213, 0.075, p.iron],
    [0.318, 0.067, p.liquid],
    [0.366, 0.077, p.brass],
  ]);
  barrel.hull(
    0,
    [
      [0.335, 0.154, -0.067, 0.067],
      [0.475, 0.487, -0.093, 0.058],
      [0.538, 0.483, -0.09, 0.04],
    ],
    p.seam,
    p.gold
  );
  barrel.lamps(0, -0.021, 0.538, 0.416, 0.076, p.crystal, 5);
  return finish();
}
