import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

export function howitzer(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'siege', 0.92);
  body.hull(
    0,
    [
      [-1.149, 0.678, 0.544, 0.719],
      [-0.856, 0.916, 0.378, 0.77],
      [0.392, 0.847, 0.399, 0.77],
      [0.867, 0.564, 0.511, 0.622],
    ],
    p.steel,
    p.plate
  );
  body.vents(0, 0.77, -0.679, 0.711, 0.329, 5, p.lava);
  for (const s of sides) {
    body.hull(
      0.437 * s,
      [
        [-0.719, 0.126, 0.449, 0.707],
        [-0.476, 0.212, 0.417, 0.788],
        [0.224, 0.221, 0.437, 0.788],
        [0.397, 0.154, 0.465, 0.686],
      ],
      p.red,
      p.iron
    );
    body.vents(0.454 * s, 0.788, -0.141, 0.151, 0.484, 5, p.brass);
    body.strut([0.391 * s, 0.604, -0.314], [0.45 * s, 0.61, 0.331], 0.202, 0.088, p.seam);
    body.strut([0.269 * s, 0.751, 0.412], [0.184 * s, 0.631, 0.849], 0.077, 0.071, p.gold);
  }
  body.lamps(0, 0.561, 0.867, 0.457, 0.087, p.hot, 4);
  // Bridge the splayed legs with two cast yokes. The feet sit beneath
  // individual trunnions so each diagonal pair can take its own step.
  for (const end of sides) {
    const z = end * 0.691 - 0.167;
    body.addBox(0, 0.566, z, 1.203, 0.252, 0.303, p.iron);
    for (const s of sides) {
      const leg = part((end === 1 ? 'leg' : 'legRear') + side(s), [s * 0.534, 0.581, z]);
      const joint: Vec3Tuple = [s * 0.187, 0.045, end * 0.199],
        ankle: Vec3Tuple = [s * 0.183, -0.438, end * 0.119];
      leg.strut([0, 0, 0], joint, 0.223, 0.227, p.gold);
      leg.strut(joint, ankle, 0.173, 0.151, p.steel);
      leg.strut([s * 0.186, -0.104, end * 0.179], ankle, 0.21, 0.184, p.red);
      leg.line([s * 0.107, 0.011, 0], [s * 0.182, -0.428, 0.038 * end], 0.044, p.rim);
      leg.joint(...joint, s, 0.143, 0.213, p.chalk);
      const toe = end * 0.119;
      leg.hull(
        s * 0.17,
        [
          [toe - 0.196, 0.269, -0.576, -0.487],
          [toe, 0.314, -0.581, -0.371],
          [toe + 0.198, 0.276, -0.581, -0.51],
        ],
        p.seam,
        p.plate
      );
      leg.addBox(s * 0.17, -0.532, end * 0.119, 0.298, 0.061, 0.385, p.iron);
    }
  }
  body.turn(0, 0.723, -0.114, 10, [
    [0, 0.467, p.iron],
    [0.111, 0.501, p.seam],
    [0.142, 0.411, p.gold],
    [0.142, 0, p.iron],
  ]);
  const turret = part('turret', [0, 0.86, -0.114]);
  turret.hull(
    0,
    [
      [-0.71, 0.627, 0.029, 0.151],
      [-0.421, 0.863, 0, 0.161],
      [0.142, 0.903, 0, 0.148],
      [0.489, 0.652, 0.02, 0.087],
    ],
    p.steel,
    p.iron
  );
  for (const s of sides) {
    turret.hull(
      0.349 * s,
      [
        [-0.58, 0.183, 0.05, 0.219],
        [-0.147, 0.254, 0.014, 0.511, 0.218],
        [0.159, 0.211, 0.034, 0.446, 0.193],
        [0.453, 0.129, 0.044, 0.126],
      ],
      p.red,
      p.chalk
    );
    turret.joint(0.432 * s, 0.289, 0, s, 0.142, 0.174);
    turret.strut([0.361 * s, 0.134, -0.493], [0.355 * s, 0.32, -0.189], 0.115, 0.11, p.seam);
  }
  // The carriage and the long raked rail move together under recoil.
  const barrel = part('barrel', [0, 0.301, 0], 'turret');
  const rail = new Machine(p);
  rail.hull(
    0,
    [
      [-0.881, 0.312, -0.128, 0.159],
      [-0.715, 0.49, -0.164, 0.247],
      [-0.059, 0.502, -0.139, 0.247],
      [0.396, 0.354, -0.119, 0.165],
    ],
    p.iron,
    p.red,
    p.seam
  );
  rail.vents(0, 0.247, -0.49, 0.363, 0.374, 6, p.copper);
  rail.stripes(0, 0.247, -0.179, 0.371, 0.123);
  rail.drum(0, 0, 0, 8, [
    [0.343, 0.164, p.seam],
    [0.586, 0.15, p.plate],
    [0.661, 0.163, p.gold],
    [0.718, 0.133, p.iron],
    [1.216, 0.133, p.steel],
    [1.294, 0.194, p.rim],
    [1.539, 0.194, p.red],
    [1.552, 0.122, p.iron],
    [1.441, 0.115, p.seam],
    [1.439, 0, p.lava],
  ]);
  for (const s of sides) {
    rail.addBox(0.166 * s, 0.007, 0.843, 0.092, 0.117, 0.907, p.iron);
    rail.addBox(0.183 * s, 0.064, 0.829, 0.059, 0.028, 0.674, p.hot);
  }
  barrel.merge(rail, 0, 0, 0, -0.314);
  return finish();
}

export function goliath(ctx: ModelFactoryHelpers) {
  const { p, body, part, finish } = rig(ctx, 'empwalker', 0.8);
  body.hull(
    0,
    [
      [-0.304, 0.5, 0.628, 0.787],
      [-0.154, 0.799, 0.564, 0.896],
      [0.184, 0.749, 0.563, 0.877],
      [0.291, 0.399, 0.61, 0.777],
    ],
    p.steel,
    p.iron,
    p.gold
  );
  body.turn(0, 0.794, 0, 8, [
    [0, 0.255, p.seam],
    [0.185, 0.28, p.plate],
    [0.185, 0, p.black],
  ]);
  for (const s of sides) {
    const leg = part('leg' + side(s), [0.338 * s, 0.692, 0]);
    const knee: Vec3Tuple = [0.075 * s, -0.293, 0.113],
      ankle: Vec3Tuple = [s * 0.101, -0.547, -0.063];
    leg.strut([0, 0, 0], knee, 0.228, 0.225, p.iron);
    leg.strut(knee, ankle, 0.211, 0.243, p.steel);
    leg.joint(0, 0, 0, s, 0.164, 0.267);
    leg.hull(
      0.086 * s,
      [
        [-0.189, 0.238, -0.604, -0.392],
        [0.03, 0.296, -0.598, -0.183],
        [0.24, 0.266, -0.44, -0.195, 0.189],
      ],
      p.red,
      p.plate,
      p.seam
    );
    leg.lamps(0.086 * s, -0.301, 0.24, 0.174, 0.078, p.hot, 1);
    leg.line([0.096 * s, -0.133, -0.087], [0.097 * s, -0.559, -0.173], 0.056, p.rim);
    leg.hull(
      0.089 * s,
      [
        [-0.271, 0.338, -0.692, -0.623],
        [-0.131, 0.4, -0.692, -0.498],
        [0.179, 0.395, -0.692, -0.498],
        [0.328, 0.358, -0.692, -0.585],
      ],
      p.seam,
      p.iron,
      p.steel
    );
    leg.stripes(0.088 * s, -0.498, 0.095, 0.28, 0.088, 4);
  }
  const turret = part('turret', [0, 0.923, 0]);
  turret.hull(
    0,
    [
      [-0.439, 0.534, 0.094, 0.371],
      [-0.266, 0.875, 0.052, 0.506, 0.74],
      [0.101, 0.876, 0.021, 0.506, 0.774],
      [0.381, 0.391, 0.117, 0.283],
    ],
    p.steel,
    p.red,
    p.iron
  );
  turret.vents(0, 0.506, -0.157, 0.482, 0.204, 5, p.copper);
  for (const s of sides) {
    turret.addPipe(
      [
        [s * 0.206, 0.238, -0.389],
        [s * 0.291, 0.326, -0.453],
        [s * 0.492, 0.311, -0.371],
        [s * 0.55, 0.244, -0.229],
      ],
      0.035,
      5,
      { ...p.copper, cap: false }
    );
  }
  turret.chevron(0, 0.506, 0.027, 0.284, 0.097);
  turret.hull(
    0,
    [
      [0.157, 0.402, 0.263, 0.474],
      [0.318, 0.417, 0.204, 0.422],
      [0.466, 0.313, 0.206, 0.331],
    ],
    p.iron,
    p.chalk,
    p.seam
  );
  turret.lamps(0, 0.271, 0.466, 0.287, 0.107, p.arc, 1);
  const core = part('core', [0, 0.416, -0.031], 'turret');
  for (const s of sides) {
    const x = s * 0.547;
    turret.hull(
      x,
      [
        [-0.316, 0.26, -0.08, 0.344],
        [-0.11, 0.393, -0.12, 0.374],
        [0.178, 0.358, -0.092, 0.374],
        [0.316, 0.27, -0.027, 0.229],
      ],
      p.red,
      p.plate,
      p.steel
    );
    turret.stripes(x, 0.374, 0.112, 0.274, 0.095);
    turret.lamps(x, 0.088, 0.316, 0.183, 0.155, p.arc, 3);
    // Two exposed porcelain insulators link the shoulders to the live caps.
    turret.turn(x, 0.338, -0.084, 8, [
      [0, 0.153, p.seam],
      [0.108, 0.145, p.copper],
      [0.119, 0.085, p.steel],
      [0.351, 0.082, p.arc],
      [0.373, 0, p.steel],
    ]);
    for (let i = 0; i < 3; i++) turret.addPrism(x, 0.479 + 0.078 * i, -0.084, 8, 0.122, 0.133, 0.038, p.copper);
    core.turn(s * 0.529, 0.21, -0.059, 8, [
      [0, 0.073, p.arc],
      [0.048, 0.16, p.seam],
      [0.123, 0.169, p.blue],
      [0.175, 0.111, p.arc],
      [0.193, 0, p.chalk],
    ]);
  }
  const barrel = part('barrel', [0, 0.104, 0.289], 'turret');
  barrel.drum(0, 0, 0, 8, [
    [0, 0.127, p.seam],
    [0.077, 0.112, p.iron],
    [0.117, 0.089, p.copper],
    [0.155, 0, p.arc],
  ]);
  return finish();
}
