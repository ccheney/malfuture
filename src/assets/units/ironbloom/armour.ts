import type { ModelFactoryHelpers } from '../../models.js';
import { type Machine, rig, sides } from './workshop.js';

function cupola(m: Machine, x: number, y: number, z: number, r: number) {
  const p = m.p;
  m.turn(x, y, z, 8, [
    [0, r, p.seam],
    [r * 0.21, r, p.seam],
    [r * 0.46, r * 0.8, p.plate],
    [r * 0.46, 0, p.iron],
  ]);
  m.addBox(x, y + r * 0.55, z + r * 0.36, r * 1.11, r * 0.4, r * 0.55, p.steel);
  m.lamps(x, y + r * 0.55, z + r * 0.637, r * 0.96, r * 0.4, p.hot, 1);
}

// A broad glacis, stepped cheek plates and a long, low bustle make up the Anvil.
export function anvil(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'tank', 0.8);
  tracks(0.571, -0.019, 0.36, 0.438, 1.853, 4);
  body.hull(
    0,
    [
      [-0.938, 0.927, 0.235, 0.422],
      [-0.789, 1.034, 0.117, 0.566],
      [0.494, 1.073, 0.115, 0.566, 0.884],
      [0.936, 0.83, 0.212, 0.348],
    ],
    p.steel,
    p.plate,
    p.iron
  );
  body.vents(0, 0.566, -0.662, 0.661, 0.187, 4);
  body.lamps(0, 0.269, 0.936, 0.311, 0.092, p.hot, 3);
  body.turn(0, 0.524, -0.052, 10, [
    [0, 0.427, p.seam],
    [0.112, 0.359, p.iron],
    [0.112, 0, p.seam],
  ]);
  for (const s of sides) {
    body.addBox(0.354 * s, 0.26, 0.917, 0.136, 0.138, 0.111, p.red);
    body.lamps(0.354 * s, 0.26, 0.973, 0.11, 0.085, p.hot, 1);
    body.strut([0.291 * s, 0.567, 0.434], [0.183 * s, 0.369, 0.924], 0.087, 0.061, p.gold);
    // Spaced armour skirts over the return run of each tread.
    for (let i = -1; i <= 1; i++) {
      body.addBox(0.761 * s, 0.364, 0.338 * i, 0.067, 0.198, 0.303, {
        ...(i ? p.iron : p.red),
        rot: [0, 0, -s * 0.17],
      });
    }
    body.addBox(0.594 * s, 0.529, -0.023, 0.273, 0.08, 0.164, p.steel);
    body.stripes(0.594 * s, 0.569, -0.023, 0.238, 0.128, 4);
  }
  const turret = part('turret', [0, 0.609, -0.078]);
  turret.hull(
    0,
    [
      [-0.586, 0.537, 0.07, 0.234],
      [-0.481, 0.748, 0.034, 0.348, 0.622],
      [0.129, 1.014, 0.003, 0.348, 0.69],
      [0.413, 0.572, 0.049, 0.237, 0.451],
    ],
    p.iron,
    p.red,
    p.steel
  );
  for (const s of sides) {
    turret.hull(
      0.369 * s,
      [
        [-0.336, 0.166, 0.031, 0.266],
        [-0.04, 0.345, 0.018, 0.298, 0.276],
        [0.277, 0.268, 0.045, 0.245, 0.167],
        [0.394, 0.139, 0.086, 0.19],
      ],
      p.steel,
      p.plate,
      p.red
    );
    turret.addBox(0.399 * s, 0.174, -0.397, 0.126, 0.167, 0.189, p.gold);
    turret.vents(0.171 * s, 0.348, -0.36, 0.183, 0.15, 3);
    turret.lamps(s * 0.352, 0.143, 0.394, 0.117, 0.073, p.hot, 1);
  }
  cupola(turret, -0.143, 0.348, -0.059, 0.141);
  turret.chevron(0.144, 0.348, -0.02, 0.195, 0.172);
  turret.addBox(0, 0.132, 0.398, 0.356, 0.24, 0.185, p.seam);
  const antenna = part('mast', [0.277, 0.342, -0.369], 'turret');
  antenna.addPrism(0, 0.121, 0, 5, 0.011, 0.025, 0.249, p.rim);
  antenna.addBox(0, 0.234, 0, 0.028, 0.068, 0.032, p.pilot);
  const barrel = part('barrel', [0, 0.141, 0.428], 'turret');
  barrel.drum(0, 0, 0, 8, [
    [0, 0.138, p.black],
    [0.177, 0.126, p.plate],
    [0.222, 0.083, p.steel],
    [0.281, 0.083, p.gold],
    [0.31, 0.072, p.seam],
    [0.788, 0.067, p.iron],
    [0.816, 0.079, p.rim],
    [0.866, 0.079, p.seam],
  ]);
  barrel.hull(
    0,
    [
      [0.842, 0.168, -0.073, 0.073],
      [0.913, 0.243, -0.087, 0.087],
      [1.094, 0.221, -0.068, 0.084],
    ],
    p.steel,
    p.red,
    p.plate
  );
  barrel.lamps(0, 0.008, 1.094, 0.152, 0.106, p.black, 1);
  for (const s of sides) barrel.paint(0, 0.091, 0.955 + s * 0.031, 0.155, 0.026, p.seam);
  return finish();
}

export function furnace(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'flamer', 0.76);
  tracks(0.557, -0.046, 0.318, 0.386, 1.556);
  body.hull(
    0,
    [
      [-0.85, 0.955, 0.187, 0.38],
      [-0.686, 1.039, 0.111, 0.492],
      [0.382, 1.09, 0.127, 0.492],
      [0.749, 0.817, 0.234, 0.366],
    ],
    p.steel,
    p.iron
  );
  // Paired heat exchangers mounted longitudinally behind the turret bearing.
  for (const s of sides) {
    body.drum(0.44 * s, 0.597, 0, 8, [
      [-0.841, 0, p.iron],
      [-0.792, 0.151, p.plate],
      [-0.704, 0.171, p.seam],
      [-0.681, 0.174, p.gold],
      [-0.268, 0.174, p.copper],
      [-0.231, 0.174, p.seam],
      [-0.21, 0.135, p.rim],
      [-0.201, 0, p.seam],
    ]);
    body.addBox(s * 0.445, 0.564, -0.472, 0.363, 0.456, 0.072, p.steel);
    body.hull(
      s * 0.297,
      [
        [0.477, 0.331, 0.289, 0.447],
        [0.741, 0.31, 0.115, 0.401],
        [0.861, 0.344, 0.127, 0.306],
      ],
      p.red,
      p.gold,
      p.iron
    );
    body.lamps(s * 0.296, 0.233, 0.861, 0.268, 0.124, p.hot);
  }
  body.vents(0, 0.492, -0.698, 0.353, 0.216, 4, p.lava);
  // An exposed vertical blast chamber with pulsing embers and a guard cage.
  const turret = part('turret', [0, 0.481, 0.051]);
  turret.turn(0, 0, 0, 10, [
    [-0.029, 0.37, p.iron],
    [0.074, 0.365, p.steel],
    [0.133, 0.338, p.red],
    [0.133, 0, p.seam],
  ]);
  turret.turn(0, 0, 0, 10, [
    [0.346, 0.362, p.iron],
    [0.417, 0.353, p.red],
    [0.477, 0.278, p.red],
    [0.477, 0.199, p.rim],
    [0.455, 0, p.black],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    turret.addBox(Math.sin(a) * 0.306, 0.241, Math.cos(a) * 0.306, 0.084, 0.253, 0.091, { ...p.steel, rot: [0, a, 0] });
  }
  const core = part('core', [0, 0.241, 0], 'turret');
  core.addPrism(0, 0, 0, 10, 0.297, 0.297, 0.261, p.lava);
  core.turn(0, 0, 0, 8, [
    [0.193, 0.18, p.iron],
    [0.271, 0.164, p.copper],
    [0.271, 0.105, p.gold],
    [0.256, 0, p.hot],
  ]);
  for (const s of sides) {
    turret.stack(s * 0.269, 0.09, -0.135, 0.456, 0.079);
    turret.addPipe(
      [
        [s * 0.209, 0.23, 0.156],
        [s * 0.34, 0.224, 0.369],
        [s * 0.288, 0.198, 0.506],
        [s * 0.098, 0.198, 0.516],
      ],
      0.048,
      6,
      { ...p.copper, cap: false }
    );
  }
  const barrel = part('barrel', [0, 0.218, 0.235], 'turret');
  barrel.hull(
    0,
    [
      [0, 0.306, -0.147, 0.132],
      [0.289, 0.348, -0.126, 0.156, 0.26],
      [0.505, 0.302, -0.118, 0.111],
    ],
    p.seam,
    p.red
  );
  barrel.stripes(0, 0.159, 0.253, 0.211, 0.076, 4);
  barrel.drum(0, 0, 0, 8, [
    [0.44, 0.131, p.iron],
    [0.529, 0.136, p.steel],
    [0.585, 0.162, p.lava],
    [0.661, 0.194, p.copper],
    [0.788, 0.211, p.seam],
    [0.835, 0.19, p.gold],
    [0.835, 0.145, p.rim],
    [0.781, 0.114, p.lava],
    [0.771, 0, p.hot],
  ]);
  return finish();
}

export function crucible(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'railgun', 0.88);
  tracks(0.69, -0.079, 0.319, 0.418, 1.986, 4);
  // Raised forecastle and two low pontoon bows with their own deck lights.
  body.hull(
    0,
    [
      [-1.069, 0.75, 0.241, 0.485],
      [-0.813, 1.235, 0.133, 0.705, 0.976],
      [-0.124, 1.229, 0.124, 0.671, 0.964],
      [0.543, 1.1, 0.208, 0.511, 0.83],
      [0.953, 0.4, 0.395, 0.466],
    ],
    p.steel,
    p.plate,
    p.red
  );
  for (const s of sides) {
    body.hull(
      0.557 * s,
      [
        [-0.728, 0.344, 0.418, 0.671],
        [-0.131, 0.423, 0.333, 0.659, 0.281],
        [0.687, 0.408, 0.279, 0.547, 0.247],
        [1.007, 0.188, 0.385, 0.42],
      ],
      p.iron,
      p.chalk,
      p.seam
    );
    body.strut([s * 0.557, 0.679, -0.145], [s * 0.557, 0.573, 0.602], 0.116, 0.044, p.red);
    body.addBox(s * 0.578, 0.434, 0.799, 0.266, 0.108, 0.267, { ...p.gold, rot: [0.23, 0, 0] });
    body.lamps(s * 0.571, 0.403, 1.007, 0.147, 0.037, p.arc, 1);
    body.stack(s * 0.354, 0.63, -0.796, 0.323, 0.096);
  }
  body.strut([0, 0.65, -0.08], [0, 0.453, 0.965], 0.172, 0.049, p.seam);
  const turret = part('turret', [0, 0.669, -0.297]);
  turret.turn(0, 0, 0, 10, [
    [-0.04, 0.455, p.seam],
    [0.118, 0.397, p.iron],
    [0.139, 0, p.red],
  ]);
  turret.hull(
    0,
    [
      [-0.607, 0.472, 0.143, 0.311],
      [-0.396, 0.792, 0.104, 0.606, 0.55],
      [0.077, 0.789, 0.088, 0.606, 0.555],
      [0.36, 0.471, 0.151, 0.51],
    ],
    p.iron,
    p.red,
    p.steel
  );
  turret.vents(0, 0.606, -0.214, 0.402, 0.252, 5, p.arc);
  turret.chevron(0, 0.606, -0.012, 0.232, 0.108);
  for (const s of sides) {
    turret.hull(
      s * 0.351,
      [
        [-0.366, 0.152, 0.19, 0.515],
        [-0.104, 0.258, 0.093, 0.574, 0.17],
        [0.276, 0.265, 0.135, 0.483, 0.196],
        [0.482, 0.138, 0.247, 0.426],
      ],
      p.steel,
      p.chalk
    );
    turret.addBox(s * 0.409, 0.35, 0.073, 0.161, 0.116, 0.435, p.blue);
    turret.lamps(0.35 * s, 0.339, 0.482, 0.104, 0.145, p.arc, 1);
  }
  const coil = part('coil', [0, 0.364, 0.544], 'turret');
  coil.drum(0, 0, 0, 8, [
    [-0.218, 0.196, p.iron],
    [0.1, 0.196, p.arc],
    [0.123, 0.218, p.copper],
    [0.176, 0.203, p.plate],
    [0.179, 0.116, p.seam],
  ]);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    coil.addBox(0.184 * Math.cos(a), 0.184 * Math.sin(a), -0.061, 0.057, 0.111, 0.327, { ...p.steel, rot: [0, 0, a] });
  }
  const barrel = part('barrel', [0, 0.364, 0.681], 'turret');
  barrel.addBox(0, 0, 0.653, 0.091, 0.096, 1.403, p.arc);
  for (const s of sides) {
    barrel.hull(
      s * 0.103,
      [
        [-0.089, 0.135, -0.109, 0.109],
        [0.317, 0.139, -0.098, 0.098],
        [1.204, 0.109, -0.068, 0.068],
        [1.426, 0.133, -0.084, 0.084],
      ],
      p.steel,
      p.plate
    );
    barrel.addBox(0.104 * s, 0, 1.319, 0.164, 0.184, 0.183, p.red);
    barrel.addBox(0.102 * s, 0, 0.369, 0.151, 0.205, 0.051, p.gold);
  }
  return finish();
}

// An elevated command bridge straddles the two induction rails. The mast
// and all four flues move with the upper works, clear of the drive nacelles.
export function juggernaut(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'leviathan', 1.28);
  tracks(0.879, -0.576, 0.426, 0.544, 1.063, 2);
  tracks(0.879, 0.581, 0.426, 0.544, 1.097, 2);
  body.hull(
    0,
    [
      [-1.147, 1.29, 0.267, 0.512],
      [-0.916, 1.613, 0.131, 0.666],
      [0.612, 1.674, 0.131, 0.666, 1.42],
      [1.17, 0.952, 0.214, 0.432],
    ],
    p.iron,
    p.plate,
    p.steel
  );
  body.hull(
    0,
    [
      [0.561, 0.546, 0.364, 0.692],
      [0.771, 0.542, 0.176, 0.645],
      [1.22, 0.431, 0.129, 0.441],
    ],
    p.seam,
    p.red,
    p.iron
  );
  body.lamps(0, 0.322, 1.22, 0.376, 0.149, p.hot, 4);
  body.stripes(0, 0.686, 0.631, 0.379, 0.072, 5);
  body.vents(0, 0.666, -0.965, 0.641, 0.202);
  for (const s of sides) {
    // Outboard arches over the joint between drive units.
    body.hull(
      0.911 * s,
      [
        [-0.557, 0.402, 0.493, 0.624],
        [-0.336, 0.446, 0.327, 0.781, 0.328],
        [0.323, 0.446, 0.327, 0.781, 0.328],
        [0.558, 0.402, 0.494, 0.626],
      ],
      p.steel,
      p.chalk
    );
    body.vents(0.911 * s, 0.781, -0.123, 0.251, 0.336, 4, p.copper);
    body.stripes(0.911 * s, 0.781, 0.187, 0.241, 0.113, 4);
    body.addBox(0.954 * s, 0.485, 0, 0.404, 0.117, 0.482, p.gold);
    body.hull(
      0.593 * s,
      [
        [0.491, 0.466, 0.378, 0.671],
        [0.83, 0.414, 0.239, 0.598, 0.303],
        [1.104, 0.368, 0.278, 0.474],
      ],
      p.iron,
      p.red,
      p.steel
    );
    body.lamps(0.593 * s, 0.374, 1.104, 0.318, 0.135, p.hot);
    body.strut([s * 0.294, 0.673, 0.589], [s * 0.268, 0.439, 1.156], 0.099, 0.054, p.gold);
    body.vents(0.524 * s, 0.666, -0.862, 0.307, 0.372, 5);
  }
  body.turn(0, 0.65, -0.066, 12, [
    [-0.011, 0.662, p.iron],
    [0.121, 0.664, p.seam],
    [0.17, 0.594, p.brass],
    [0.17, 0, p.steel],
  ]);
  const turret = part('turret', [0, 0.816, -0.072]);
  turret.hull(
    0,
    [
      [-0.842, 0.853, 0.065, 0.358],
      [-0.562, 1.238, 0.008, 0.492, 1.05],
      [0.117, 1.368, 0.003, 0.49, 1.125],
      [0.556, 1.051, 0.055, 0.309],
    ],
    p.steel,
    p.red,
    p.iron
  );
  for (const s of sides) {
    turret.hull(
      s * 0.593,
      [
        [-0.589, 0.257, 0.089, 0.394],
        [-0.399, 0.448, 0.033, 0.422, 0.298],
        [0.182, 0.423, 0.023, 0.422, 0.314],
        [0.598, 0.226, 0.073, 0.219],
      ],
      p.iron,
      p.chalk,
      p.gold
    );
    turret.addBox(0.729 * s, 0.19, -0.074, 0.209, 0.132, 0.58, p.red);
    turret.vents(s * 0.606, 0.422, -0.165, 0.221, 0.309, 5, p.lava);
    turret.lamps(s * 0.586, 0.144, 0.598, 0.171, 0.066, p.lava);
    turret.stack(0.386 * s, 0.308, -0.602, 0.416, 0.098);
    turret.stack(0.161 * s, 0.306, -0.663, 0.346, 0.083);
    turret.addBox(s * 0.327, 0.25, 0.486, 0.435, 0.313, 0.341, p.seam);
    turret.addBox(s * 0.333, 0.417, 0.379, 0.317, 0.091, 0.357, p.gold);
    turret.stripes(s * 0.333, 0.462, 0.462, 0.244, 0.114, 4);
  }
  turret.shell(0, 0.434, -0.184, 0.79, 0.243, 0.607, p.plate, 0.108, 0.062, p.iron);
  turret.shell(0, 0.571, -0.173, 0.786, 0.109, 0.61, p.seam, 0.113, 0.01);
  turret.shell(0, 0.676, -0.173, 0.809, 0.066, 0.639, p.red, 0.113, 0.023);
  turret.lamps(0, 0.623, 0.137, 0.558, 0.084, p.hot, 5);
  turret.chevron(0, 0.742, -0.015, 0.394, 0.155, p.gold);
  cupola(turret, -0.183, 0.742, -0.28, 0.103);
  const dish = part('dish', [0.122, 0.735, -0.289], 'turret');
  dish.addPrism(0, 0.077, 0, 6, 0.039, 0.075, 0.179, p.seam);
  dish.addBox(0, 0.184, 0, 0.421, 0.135, 0.1, { ...p.chalk, rot: [-0.23, 0, 0] });
  dish.addBox(0, 0.182, 0.047, 0.338, 0.067, 0.057, p.lava);
  const barrel = part('barrel', [0, 0.235, 0.511], 'turret');
  for (const s of sides) {
    const x = s * 0.326;
    barrel.drum(x, 0, 0, 8, [
      [0, 0.158, p.iron],
      [0.276, 0.172, p.iron],
      [0.308, 0.151, p.hot],
      [0.353, 0.16, p.copper],
      [0.45, 0.119, p.steel],
      [1.121, 0.11, p.iron],
    ]);
    for (const t of sides) {
      barrel.addBox(x + 0.101 * t, 0, 0.817, 0.082, 0.129, 0.908, p.seam);
      barrel.addBox(x + 0.102 * t, 0.071, 0.777, 0.061, 0.035, 0.653, p.pulse);
    }
    barrel.hull(
      x,
      [
        [1.065, 0.288, -0.105, 0.126],
        [1.183, 0.357, -0.134, 0.131, 0.301],
        [1.449, 0.29, -0.11, 0.111],
      ],
      p.steel,
      p.red,
      p.rim
    );
    barrel.lamps(x, 0, 1.449, 0.208, 0.139, p.lava, 1);
    barrel.paint(x, 0.135, 1.228, 0.23, 0.089, p.chalk);
  }
  return finish();
}
