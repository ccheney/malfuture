import type { ModelFactoryHelpers } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

function bumper(body: Machine, z: number, w: number) {
  const p = body.p;
  body.addBox(0, 0.305, z, w, 0.172, 0.107, p.iron);
  body.lamps(0, 0.324, z + 0.054, w * 0.418, 0.131, p.rim, 5);
  for (const s of sides) {
    body.addBox(s * w * 0.31, 0.314, z + 0.045, w * 0.084, 0.24, 0.091, p.gold);
    body.lamps(s * w * 0.428, 0.317, z + 0.054, w * 0.111, 0.115);
  }
}

export function flagRig(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'mcv', 1.05);
  tracks(0.702, 0, 0.384, 0.51, 2.055, 4);
  body.hull(
    0,
    [
      [-1.062, 1.123, 0.212, 0.506],
      [-0.755, 1.322, 0.157, 0.647],
      [0.846, 1.355, 0.151, 0.648],
      [1.046, 1.212, 0.235, 0.381],
    ],
    p.steel,
    p.plate
  );
  bumper(body, 1.034, 1.228);
  body.cab(0, 0.575, 0.628, 1.091, 0.588, 0.719);
  body.vents(0, 0.647, -0.855, 0.72, 0.281);
  body.shell(0, 0.609, -0.198, 1.146, 0.344, 0.967, p.red, 0.076, 0.034, p.iron);
  // Packed crane rails run down each side and lock into a travelling crosshead.
  for (const s of sides) {
    const x = 0.661 * s;
    body.hull(
      x,
      [
        [-0.901, 0.251, 0.561, 0.883],
        [-0.683, 0.333, 0.584, 1.105],
        [0.287, 0.334, 0.58, 1.105],
        [0.695, 0.253, 0.581, 0.763],
      ],
      p.iron,
      p.steel
    );
    body.addBox(x, 0.862, -0.207, 0.354, 0.104, 1.122, p.red);
    for (const h of [0.989, 1.248]) body.addBox(x, h, -0.139, 0.213, 0.092, 1.655, p.gold);
    for (let i = 0; i < 7; i++) {
      const dz = i * 0.221 - 0.899;
      const dy = i % 2 ? -0.129 : 0.129;
      body.strut([x, 1.117 + dy, dz], [x, 1.117 - dy, dz + 0.221], 0.092, 0.066, p.brass);
    }
    body.stripes(x, 1.294, 0.035, 0.172, 0.076, 3);
    body.stack(x, 0.848, -0.793, 0.642, 0.117);
    body.addBox(x, 0.693, 0.732, 0.312, 0.147, 0.241, p.red);
    body.lamps(x, 0.707, 0.853, 0.224, 0.098, p.hot);
  }
  body.addBox(0, 1.269, 0.235, 1.627, 0.137, 0.183, p.red);
  body.stripes(0, 1.338, 0.235, 1.184, 0.145, 12);
  body.addBox(0, 1.212, 0.256, 0.327, 0.173, 0.231, p.steel);
  body.lamps(0, 1.212, 0.373, 0.292, 0.089, p.hot, 3);
  body.turn(0, 0.942, -0.304, 8, [
    [0, 0.411, p.iron],
    [0.135, 0.394, p.seam],
    [0.203, 0.32, p.copper],
    [0.205, 0, p.plate],
  ]);
  const radar = part('radar', [0, 1.144, -0.304]);
  radar.turn(0, 0, 0, 6, [
    [0, 0.125, p.seam],
    [0.068, 0.068, p.plate],
    [0.229, 0.053, p.iron],
  ]);
  radar.addBox(0, 0.234, 0, 0.675, 0.214, 0.143, { ...p.chalk, rot: [-0.212, 0, 0] });
  radar.addBox(0, 0.225, 0.073, 0.577, 0.123, 0.061, p.seam);
  radar.lamps(0, 0.224, 0.104, 0.548, 0.09, p.lava, 5);
  // A folded, swallow-tailed Union standard on a sprung whip.
  const mast = part('mast', [0.671, 1.189, 0.513]);
  mast.addPrism(0, 0.235, 0, 5, 0.016, 0.032, 0.481, p.rim);
  mast.addBox(0, 0.481, 0, 0.064, 0.064, 0.065, p.pilot);
  mast.addBox(-0.105, 0.357, 0, 0.213, 0.189, 0.044, p.red);
  for (const s of sides)
    mast.strut([-0.175, 0.355 + 0.031 * s, 0], [-0.362, 0.358 + 0.084 * s, -0.053], 0.051, 0.09, p.gold);
  return finish();
}

export function tow(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'towrig', 0.84);
  tracks(0.487, 0.01, 0.29, 0.425, 1.566);
  body.hull(
    0,
    [
      [-0.818, 0.768, 0.213, 0.465],
      [-0.677, 0.928, 0.155, 0.582],
      [0.591, 0.948, 0.168, 0.583],
      [0.798, 0.853, 0.264, 0.492],
    ],
    p.steel,
    p.plate
  );
  bumper(body, 0.811, 0.893);
  body.cab(-0.166, 0.506, 0.446, 0.668, 0.472, 0.633);
  body.addBox(0.328, 0.619, 0.424, 0.274, 0.328, 0.532, p.gold);
  body.vents(0.328, 0.783, 0.417, 0.217, 0.415, 6, p.iron);
  const turret = part('turret', [0.34, 0.776, 0.507]);
  turret.shell(0, 0, 0, 0.241, 0.176, 0.311, p.red, 0.056, 0.029, p.iron);
  const barrel = part('barrel', [0, 0.078, 0.114], 'turret');
  barrel.drum(0, 0, 0, 6, [
    [0, 0.069, p.seam],
    [0.14, 0.063, p.plate],
    [0.182, 0.048, p.brass],
    [0.265, 0.018, p.arc],
    [0.265, 0, p.arc],
  ]);
  body.turn(0, 0.569, -0.297, 8, [
    [0, 0.289, p.iron],
    [0.089, 0.268, p.seam],
    [0.123, 0.204, p.brass],
    [0.123, 0, p.plate],
  ]);
  for (const s of sides) {
    body.hull(
      s * 0.382,
      [
        [-0.835, 0.208, 0.197, 0.546],
        [-0.592, 0.248, 0.344, 0.686],
        [-0.096, 0.233, 0.415, 0.719],
        [0.098, 0.148, 0.496, 0.587],
      ],
      p.red,
      p.steel
    );
    body.stack(s * 0.397, 0.591, -0.179, 0.358, 0.079);
    body.addBox(s * 0.401, 0.484, -0.751, 0.256, 0.16, 0.158, p.gold);
  }
  // Rear derrick with a suspended claw. Negative Z places the hook behind
  // the treads as the boom lowers into its working position.
  const crane = part('crane', [0, 0.689, -0.295]);
  crane.hull(
    0,
    [
      [-0.781, 0.172, 0.494, 0.627],
      [-0.559, 0.164, 0.38, 0.611],
      [-0.104, 0.336, -0.028, 0.308],
      [0.146, 0.314, -0.067, 0.228],
    ],
    p.gold,
    p.chalk,
    p.steel
  );
  crane.joint(0, 0.128, -0.033, 1, 0.145, 0.398);
  crane.joint(0, 0.535, -0.701, -1, 0.088, 0.235);
  for (const s of sides) {
    crane.strut([s * 0.087, 0.018, -0.184], [s * 0.084, 0.407, -0.646], 0.078, 0.083, p.steel);
    crane.line([s * 0.069, 0.526, -0.75], [s * 0.047, 0.186, -0.828], 0.018, p.rim);
    crane.strut([s * 0.132, 0.219, -0.037], [s * 0.047, 0.635, -0.646], 0.036, 0.036, p.brass);
  }
  crane.addBox(0, 0.192, -0.834, 0.192, 0.151, 0.164, p.seam);
  crane.addBox(0, 0.134, -0.838, 0.218, 0.081, 0.181, p.arc);
  for (const s of sides) {
    crane.strut([s * 0.069, 0.154, -0.842], [s * 0.158, -0.012, -0.842], 0.073, 0.082, p.red);
    crane.strut([s * 0.158, -0.011, -0.843], [s * 0.087, -0.078, -0.846], 0.079, 0.067, p.plate);
  }
  const beacon = part('beacon', [-0.356, 0.973, 0.57]);
  beacon.addPrism(0, 0.049, 0, 6, 0.061, 0.077, 0.123, p.hot);
  beacon.addBox(0, 0.057, 0.059, 0.052, 0.091, 0.039, p.seam);
  return finish();
}

export function hive(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'swarmer', 0.84);
  wheels(0.596, [-0.623, -0.051, 0.54], 0.261, 0.243);
  body.hull(
    0,
    [
      [-0.904, 0.961, 0.312, 0.461],
      [-0.754, 1.074, 0.183, 0.565],
      [0.667, 1.04, 0.137, 0.534],
      [0.844, 0.934, 0.247, 0.452],
    ],
    p.steel,
    p.plate
  );
  bumper(body, 0.856, 1.027);
  body.cab(0, 0.476, 0.596, 0.929, 0.379, 0.55);
  for (const s of sides) {
    body.hull(
      0.591 * s,
      [
        [-0.884, 0.303, 0.455, 0.533],
        [-0.753, 0.326, 0.48, 0.622],
        [0.616, 0.326, 0.481, 0.622],
        [0.804, 0.327, 0.467, 0.56],
      ],
      p.iron,
      p.red
    );
    body.vents(s * 0.591, 0.622, 0.478, 0.218, 0.214, 3);
    body.chevron(s * 0.591, 0.622, -0.487, 0.23, 0.126);
    body.lamps(s * 0.591, 0.518, 0.804, 0.23, 0.081, p.hot);
  }
  body.turn(0, 0.54, -0.248, 8, [
    [0, 0.377, p.seam],
    [0.081, 0.352, p.iron],
    [0.252, 0.264, p.red],
    [0.334, 0.289, p.steel],
    [0.346, 0, p.plate],
  ]);
  const turret = part('turret', [0, 0.875, -0.249]);
  turret.addBox(0, 0.103, 0, 0.205, 0.246, 0.959, p.plate);
  for (const z of [-0.321, 0.331]) {
    const height = z < 0 ? 0.179 : 0.065;
    turret.addBox(0, height, z, 0.846, 0.107, 0.136, p.steel);
    for (const s of sides) turret.addBox(s * 0.237, height, z, 0.243, 0.129, 0.156, p.gold);
  }
  // The split launch beds run on two exposed transverse rails. Each cell
  // has its own recessed warm interior and a cool segmented door.
  for (const s of sides) {
    const pod = part('pod' + side(s), [0.301 * s, 0.063, 0], 'turret');
    const rack = new Machine(p);
    rack.hull(
      0,
      [
        [-0.565, 0.334, -0.028, 0.113],
        [-0.432, 0.439, -0.035, 0.189],
        [0.441, 0.437, -0.036, 0.182],
        [0.565, 0.339, -0.017, 0.087],
      ],
      p.red,
      p.iron
    );
    for (let i = -1; i <= 1; i++) {
      rack.turn(0, 0.101, i * 0.367, 6, [
        [0, 0.197, p.steel],
        [0.145, 0.202, p.plate],
        [0.198, 0.202, p.gold],
        [0.198, 0.153, p.chalk],
        [0.143, 0.132, p.seam],
        [0.135, 0, p.hot],
      ]);
      rack.paint(0, 0.241, i * 0.367, 0.041, 0.236, p.steel);
    }
    rack.addBox(s * 0.216, 0.083, 0, 0.065, 0.137, 0.823, p.red);
    pod.merge(rack, 0, 0.141, 0, 0.223);
  }
  const dish = part('dish', [0, 0.212, -0.313], 'turret');
  dish.addPrism(0, 0.164, 0, 5, 0.022, 0.056, 0.383, p.seam);
  dish.addBox(0, 0.356, 0, 0.314, 0.089, 0.086, p.rim);
  dish.lamps(0, 0.356, 0.044, 0.271, 0.071, p.pilot, 3);
  return finish();
}

// Slagjaw carries three crosswise press beds between tall tread guards.
export function slagjaw(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'logistics', 0.86);
  tracks(0.529, 0, 0.282, 0.401, 1.94, 4);
  body.hull(
    0,
    [
      [-0.954, 0.945, 0.214, 0.382],
      [-0.776, 1.031, 0.118, 0.466],
      [0.695, 1.031, 0.118, 0.466],
      [0.936, 0.836, 0.226, 0.356],
    ],
    p.steel,
    p.iron,
    p.seam
  );
  bumper(body, 0.912, 1.123);
  body.cab(0, 0.39, 0.7, 0.799, 0.368, 0.448);
  const dies = part('piston', [0, 0.498, -0.112]);
  for (const i of [-1, 0, 1]) {
    const z = i * 0.371;
    body.shell(0, 0.449, z - 0.112, 0.827, 0.109, 0.36, p.red, 0.045, 0.009, p.seam);
    dies.addBox(0, 0, z, 0.56, 0.147, 0.221, p.black);
    for (const s of sides) {
      // Inset orange work lights glow below each armored retaining jaw.
      dies.addBox(s * 0.165, 0.08, z, 0.043, 0.015, 0.164, p.pulse);
      body.shell(s * 0.373, 0.485, z - 0.112, 0.185, 0.188, 0.317, p.red, 0.029, 0.015);
      body.paint(s * 0.394, 0.676, z - 0.112, 0.058, 0.173, p.chalk);
    }
    body.stripes(0, 0.558, z + 0.031, 0.446, 0.052);
  }
  for (const s of sides) {
    body.stack(s * 0.318, 0.4, -0.795, 0.476, 0.118);
    body.addBox(s * 0.473, 0.506, 0.603, 0.166, 0.114, 0.368, p.gold);
    body.lamps(s * 0.482, 0.498, 0.787, 0.118, 0.082, p.running);
  }
  body.vents(0, 0.462, -0.746, 0.327, 0.125, 3);
  return finish();
}
