import { C, type Context, creature, enamel, hand, heraldry, pollen, sides } from './anatomy.js';

export function synapse(ctx: Context) {
  const bug = creature(ctx, 'empwalker', 0.8);
  const { body } = bug;
  bug.gait(
    0.987,
    [
      [0.169, 0.122, 0.513, 1.217, 0.304, 0.619, 0.511, 0.093],
      [0.18, -0.135, 0.509, 1.236, -0.373, 0.652, -0.582, 0.095],
    ],
    true
  );
  body.sac(0, 1.021, -0.041, 0.359, 0.303, 0.388, C.plate, C.shell, 8);
  for (const s of sides) {
    // The strider trails a dangling nerve bundle between its four knees.
    body.scale(s * 0.183, 0.796, 0.038, s * 1.25, 0.225, 0.323, 0.189, heraldry, enamel);
    body.sac(s * 0.135, 0.988, 0.287, 0.092, 0.107, 0.079, C.acid, C.lime, 5);
    for (let i = 0; i < 2; i++) {
      const z = i ? -0.081 : 0.117;
      body.stem(
        [
          [s * 0.082, 0.909, z, 0.083],
          [s * 0.172, 0.713, z + 0.026, 0.044],
          [s * 0.155, 0.564, z - 0.052, 0.029],
          [s * 0.047, 0.442 - i * 0.103, z - 0.014, 0],
        ],
        [C.horn, C.bone, C.nerve]
      );
    }
  }
  const { head, throat } = bug.head(1.207, -0.041, [0, 0.397, 0.069]);
  head.sac(0, 0.075, 0, 0.284, 0.207, 0.287, C.plate, heraldry, 7);
  const pearl = bug.part('core', [0, 0.423, -0.004], 'turret');
  pearl.bud(0, 0, 0, 0.244, 0.269, 0.232, C.iris, C.pink);
  pearl.gem(0, 0.119, 0, 0.121, 0.332, C.iris, C.orchid, C.gleam);
  // Two forks arc up and enclose the floating synapse, open along the axis of fire.
  for (const s of sides) {
    for (const dir of sides) {
      head.stem(
        [
          [s * 0.104, 0.018, dir * 0.089, 0.111],
          [s * 0.299, 0.177, dir * 0.148, 0.132],
          [s * 0.42, 0.432, dir * 0.197, 0.083],
          [s * 0.329, 0.675, dir * 0.153, 0.058],
          [s * 0.161, 0.85, dir * 0.086, 0],
        ],
        [C.shell, heraldry, C.bone, C.ivory],
        6
      );
      head.gem(s * 0.378, 0.356, dir * 0.163, 0.077, 0.231, C.moss, C.acid, C.lime, s * 0.19, dir * 0.053);
    }
    throat.stem(
      [
        [s * 0.082, 0, -0.06, 0.061],
        [s * 0.124, 0.031, 0.189, 0.082],
        [s * 0.073, 0.023, 0.401, 0],
      ],
      [C.horn, C.ivory]
    );
  }
  throat.thorn(0, -0.033, 0.104, 0.081, 0, 0.012, 0.338, C.gleam);
  const halo = bug.part('ring', [0, 0.427, -0.006], 'turret');
  halo.rim(0, 0, 0, 0.343, 0.031, 0.041, C.pink, 12, 0.343, C.nerve);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    halo.sac(0.322 * Math.cos(a), 0, 0.322 * Math.sin(a), 0.067, 0.076, 0.065, C.orchid, C.gleam, 5);
  }
  return bug.finish();
}

export function maw(ctx: Context) {
  const bug = creature(ctx, 'railgun', 0.88);
  const { body } = bug;
  bug.gait(0.386, [
    [0.29, 0.477, 0.626, 0.672, 0.703, 0.752, 0.969, 0.145],
    [0.41, 0.189, 0.841, 0.592, 0.216, 0.924, 0.403, 0.149],
    [0.438, -0.183, 0.847, 0.581, -0.239, 0.93, -0.41, 0.145],
    [0.31, -0.472, 0.659, 0.617, -0.638, 0.739, -0.914, 0.139],
  ]);
  body.sac(0, 0.498, -0.032, 0.702, 0.383, 1.109, C.shell, C.seam, 9);
  for (let i = 0; i < 4; i++) {
    const z = 0.374 - i * 0.358;
    const r = i === 3 ? 0.581 : 0.742;
    body.scute(0, 0.574, z, r, 0.308, 0.457, i % 2 === 0 ? heraldry : C.bone);
    for (const s of sides) {
      body.stem(
        [
          [s * r * 0.722, 0.552, z, 0.142],
          [s * r, 0.762, z - 0.057, 0.088],
          [s * r * 1.161, 0.901, z - 0.285, 0],
        ],
        [C.horn, C.ivory],
        5
      );
      body.sac(s * r, 0.656, z + 0.051, 0.065, 0.093, 0.067, C.moss, pollen, 5);
    }
  }
  const { head, throat } = bug.head(0.775, 0.021, [0, 0.253, 0.279]);
  head.sac(0, 0.229, -0.181, 0.506, 0.354, 0.713, C.shell, C.plate, 8);
  // The Vitrix bolt sits naked in a channel between pinching bone rails.
  throat.stem(
    [
      [0, 0, -0.217, 0.12],
      [0, 0, 0.294, 0.141],
      [0, 0, 0.812, 0.094],
      [0, 0, 1.173, 0.114],
      [0, 0, 1.599, 0],
    ],
    [C.root, C.iris, C.orchid, C.pink],
    6
  );
  for (const s of sides) {
    head.sac(s * 0.294, 0.34, 0.142, 0.104, 0.085, 0.177, C.acid, C.lime, 6);
    head.stem(
      [
        [s * 0.18, 0.213, -0.247, 0.202],
        [s * 0.339, 0.48, -0.466, 0.181],
        [s * 0.425, 0.622, -0.693, 0.095],
        [s * 0.371, 0.857, -0.886, 0],
      ],
      [C.plate, C.horn, C.ivory],
      6
    );
    throat.stem(
      [
        [s * 0.251, 0, -0.331, 0.194],
        [s * 0.276, 0, 0.134, 0.156],
        [s * 0.236, 0.006, 0.592, 0.103],
        [s * 0.227, 0.044, 1.109, 0.073],
        [s * 0.154, 0.109, 1.471, 0],
      ],
      [C.plate, heraldry, C.bone, C.ivory],
      6
    );
    for (let i = 0; i < 4; i++) {
      const z = 0.204 + i * 0.239;
      throat.thorn(s * (0.235 - i * 0.011), 0.057, z, 0.081, -s * 0.097, 0.105, z * 0.106 + 0.083, C.bone);
    }
    throat.stem(
      [
        [s * 0.186, -0.041, -0.089, 0.13],
        [s * 0.208, -0.139, 0.083, 0.081],
        [s * 0.156, -0.165, 0.731, 0.054],
        [s * 0.122, -0.047, 1.22, 0],
      ],
      [C.shell, C.plate, pollen],
      5
    );
  }
  for (let i = 0; i < 3; i++)
    head.scute(0, 0.39 + i * 0.009, 0.127 - i * 0.244, 0.411 - i * 0.051, 0.221, 0.295, i === 1 ? C.ivory : heraldry);
  const iris = bug.part('coil', [0, 0, 0.712], 'barrel');
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    iris.stem(
      [
        [0.069 * Math.cos(a), 0.069 * Math.sin(a), -0.207, 0.051],
        [0.102 * Math.cos(a + 0.9), 0.102 * Math.sin(a + 0.9), 0.023, 0.036],
        [0.087 * Math.cos(a + 1.8), 0.087 * Math.sin(a + 1.8), 0.387, 0],
      ],
      [C.pink, C.gleam]
    );
  }
  return bug.finish();
}

export function sovereign(ctx: Context) {
  const bug = creature(ctx, 'leviathan', 1.28);
  const { body } = bug;
  bug.gait(
    0.571,
    [
      [0.422, 0.669, 0.817, 0.944, 0.916, 0.962, 1.231, 0.186],
      [0.593, 0.352, 1.009, 0.85, 0.38, 1.183, 0.555, 0.201],
      [0.672, -0.12, 1.038, 0.845, -0.195, 1.194, -0.332, 0.211],
      [0.462, -0.61, 0.811, 0.914, -0.849, 1.003, -1.066, 0.208],
    ],
    true
  );
  body.sac(0, 0.629, -0.071, 1.016, 0.514, 1.382, C.throat, C.shell, 10);
  body.sac(0, 0.461, 0.693, 0.651, 0.297, 0.452, C.seam, C.root, 8);
  for (let i = 0; i < 4; i++) {
    const z = 0.431 - i * 0.426;
    body.scute(0, 0.769, z, i < 3 ? 1.032 : 0.828, 0.432, 0.531, i % 2 === 0 ? C.bone : enamel);
  }
  // A radiating fan of six sail bones frames the cell at the top of the crown.
  for (const s of sides) {
    const sail = bug.part('fin' + hand(s), [s * 0.497, 0.839, -0.064]);
    for (let i = 0; i < 3; i++) {
      const z = -0.602 + i * 0.417,
        x = 0.368 + 0.109 * i;
      sail.stem(
        [
          [0, -0.093, z, 0.214],
          [s * x, 0.128, z, 0.243],
          [s * (x + 0.145), 0.347, z - 0.224, 0.166],
          [s * (x + 0.204), 0.69 - i * 0.085, z - 0.497, 0],
        ],
        [C.shell, heraldry, C.ivory],
        6
      );
      sail.gem(s * x, 0.181, z, 0.114, 0.313, C.moss, C.acid, C.lime, s * 0.084, -0.037);
      sail.scale(s * (x * 0.725), -0.203, z, s * 1.359, 0.276, 0.376, 0.308, C.plate, C.bone);
      body.thorn(s * (0.105 + i * 0.14), 0.633, 1.044 - i * 0.032, 0.082, -s * 0.041, -0.224, 0.134, C.fang);
    }
  }
  const { head, throat } = bug.head(0.887, 0.263, [0, 0.091, 0.394]);
  head.sac(0, 0.139, -0.113, 0.739, 0.436, 0.779, C.seam, C.plate, 9);
  head.scute(0, 0.431, -0.144, 0.681, 0.282, 0.594, heraldry, enamel);
  head.scute(0, 0.38, 0.211, 0.542, 0.277, 0.408, C.ivory, heraldry);
  const heart = bug.part('core', [0, 0.682, -0.291], 'turret');
  heart.gem(0, -0.203, 0, 0.22, 0.673, C.iris, C.orchid, C.pink, 0, -0.13);
  for (const s of sides) {
    head.stem(
      [
        [s * 0.223, 0.453, -0.114, 0.131],
        [s * 0.326, 0.658, -0.195, 0.116],
        [s * 0.251, 0.986, -0.372, 0],
      ],
      [C.horn, C.ivory],
      6
    );
    head.stem(
      [
        [s * 0.361, 0.161, 0.056, 0.168],
        [s * 0.604, 0.367, -0.115, 0.161],
        [s * 0.652, 0.577, -0.35, 0.11],
        [s * 0.509, 0.77, -0.761, 0],
      ],
      [heraldry, C.horn, C.ivory],
      6
    );
    for (let i = 0; i < 3; i++) {
      head.sac(
        s * (0.258 + i * 0.143),
        0.291 + i * 0.043,
        0.517 - i * 0.112,
        0.104 - i * 0.012,
        0.094 - i * 0.008,
        0.107,
        C.gold,
        C.sun,
        5
      );
    }
    // The outer jaws part to expose the two glowing inner spines.
    const jaw = bug.part('jaw' + hand(s), [s * 0.479, 0.077, 0.213], 'turret');
    jaw.stem(
      [
        [0, 0, -0.199, 0.242],
        [s * 0.173, 0.018, 0.288, 0.234],
        [s * 0.222, 0.086, 0.717, 0.164],
        [s * 0.133, 0.179, 1.057, 0.107],
        [-s * 0.081, 0.341, 1.278, 0],
      ],
      [C.plate, heraldry, C.horn, C.ivory],
      7
    );
    for (let i = 0; i < 3; i++) {
      const z = 0.35 + i * 0.243;
      jaw.thorn(s * 0.133, 0.068, z, 0.103, -s * 0.22, 0.072, 0.184, C.bone);
      jaw.thorn(s * 0.251, 0.123, z - 0.165, 0.091, s * 0.159, 0.154, -0.135, C.ivory);
    }
    throat.stem(
      [
        [s * 0.268, 0, -0.217, 0.182],
        [s * 0.319, 0, 0.213, 0.152],
        [s * 0.347, 0.06, 0.641, 0.104],
        [s * 0.283, 0.168, 1.218, 0],
      ],
      [C.shell, C.orchid, C.pink],
      6
    );
    throat.stem(
      [
        [s * 0.271, -0.032, 0.078, 0.141],
        [s * 0.379, -0.132, 0.302, 0.101],
        [s * 0.377, -0.119, 0.711, 0.075],
        [s * 0.302, 0.012, 1.117, 0],
      ],
      [C.horn, C.bone, C.ivory],
      6
    );
  }
  throat.stem(
    [
      [0, 0, -0.219, 0.295],
      [0, 0, 0.109, 0.31],
      [0, 0, 0.278, 0.237],
    ],
    [C.root, C.seam],
    10
  );
  throat.lip(0, 0, 0.536, 0.284, C.pink, 12);
  for (let i = 0; i < 12; i++) {
    const x = Math.cos((i * Math.PI) / 6),
      y = Math.sin((i * Math.PI) / 6);
    throat.thorn(x * 0.221, y * 0.221, 0.536, 0.057, -x * 0.111, -y * 0.111, i % 2 === 0 ? 0.121 : 0.076, C.ivory);
  }
  return bug.finish();
}
