import { C, type Context, Cuticle, creature, enamel, hand, heraldry, sides } from './anatomy.js';

export function karkinos(ctx: Context) {
  const bug = creature(ctx, 'tank', 0.8);
  const { body } = bug;
  bug.gait(
    0.405,
    [
      [0.401, 0.148, 0.739, 0.502, 0.137, 0.908, 0.246, 0.142],
      [0.385, -0.072, 0.722, 0.511, -0.234, 0.871, -0.361, 0.137],
      [0.277, -0.283, 0.473, 0.489, -0.539, 0.565, -0.732, 0.123],
    ],
    true
  );
  body.sac(0, 0.509, -0.032, 0.846, 0.349, 0.746, C.seam, C.plate, 10);
  body.scute(0, 0.634, -0.067, 0.805, 0.299, 0.669, heraldry);
  body.sac(0, 0.41, 0.51, 0.379, 0.173, 0.203, C.throat, C.horn, 6);
  for (const s of sides) {
    body.stem(
      [
        [s * 0.157, 0.451, 0.476, 0.094],
        [s * 0.253, 0.63, 0.623, 0.079],
        [s * 0.309, 0.831, 0.596, 0.05],
      ],
      [C.shell, C.horn]
    );
    body.sac(s * 0.312, 0.807, 0.596, 0.093, 0.092, 0.1, C.acid, C.lime, 6);
    for (let i = 0; i < 3; i++) {
      body.thorn(s * (0.416 + i * 0.128), 0.707, -0.451 + i * 0.216, 0.105, s * 0.177, 0.143, -0.194, C.bone);
      body.thorn(s * (0.059 + i * 0.101), 0.501, 0.662, 0.05, -s * 0.021, -0.137, 0.084);
    }
    // Palm, hooked fixed finger and broad inner tooth form a pair of claws.
    const claw = bug.part('jaw' + hand(s), [s * 0.378, 0.466, 0.296]);
    claw.stem(
      [
        [0, 0, 0, 0.167],
        [s * 0.289, -0.087, 0.143, 0.178],
        [s * 0.342, 0.011, 0.401, 0.272],
        [s * 0.298, 0.021, 0.628, 0.179],
        [s * 0.181, 0.071, 0.832, 0.104],
        [-s * 0.006, 0.121, 0.894, 0],
      ],
      [C.seam, C.plate, heraldry, C.horn, C.ivory],
      7
    );
    claw.stem(
      [
        [s * 0.302, -0.007, 0.381, 0.162],
        [s * 0.092, -0.061, 0.471, 0.122],
        [-s * 0.016, -0.074, 0.614, 0.083],
        [s * 0.017, 0, 0.774, 0],
      ],
      [C.shell, C.horn, C.bone],
      6
    );
    claw.scute(s * 0.317, 0.158, 0.407, 0.23, 0.177, 0.267, C.bone, heraldry);
    claw.thorn(s * 0.302, 0.109, 0.648, 0.085, -s * 0.183, -0.012, 0.01, C.bone);
    claw.thorn(s * 0.366, 0.106, 0.367, 0.098, s * 0.196, 0.16, -0.085, C.ivory);
  }
  const { head, throat } = bug.head(0.755, -0.091, [0, 0.161, 0.237]);
  head.sac(0, 0.09, -0.032, 0.423, 0.269, 0.478, C.shell, enamel, 8);
  head.scute(0, 0.222, -0.051, 0.452, 0.232, 0.466, heraldry);
  head.gem(0, 0.377, -0.108, 0.098, 0.209, C.iris, C.orchid, C.pink, 0, -0.13);
  throat.stem(
    [
      [0, 0, -0.15, 0.178],
      [0, 0, 0.175, 0.211],
      [0, 0, 0.463, 0.146],
      [0, 0, 0.698, 0.167],
      [0, 0, 0.812, 0.144],
    ],
    [C.shell, heraldry, C.iris, C.shell],
    8
  );
  throat.lip(0, 0, 0.939, 0.183, C.pink);
  for (const s of sides) {
    head.stem(
      [
        [s * 0.198, 0.19, 0, 0.136],
        [s * 0.338, 0.265, -0.198, 0.111],
        [s * 0.294, 0.412, -0.511, 0],
      ],
      [C.horn, C.bone],
      6
    );
    throat.stem(
      [
        [s * 0.148, 0, 0.156, 0.104],
        [s * 0.237, 0.022, 0.384, 0.084],
        [s * 0.209, 0.081, 0.739, 0.051],
        [s * 0.144, 0.151, 1.058, 0],
      ],
      [C.horn, C.bone, C.ivory],
      5
    );
  }
  return bug.finish();
}

export function belcher(ctx: Context) {
  const bug = creature(ctx, 'flamer', 0.76);
  const { body } = bug;
  bug.gait(0.341, [
    [0.241, 0.314, 0.524, 0.411, 0.383, 0.619, 0.587, 0.113],
    [0.362, 0.011, 0.625, 0.503, -0.014, 0.729, -0.099, 0.129],
    [0.292, -0.376, 0.553, 0.506, -0.441, 0.621, -0.653, 0.122],
  ]);
  body.sac(0, 0.347, -0.14, 0.61, 0.241, 0.872, C.throat, C.root, 8);
  const reservoir = bug.part('core', [0, 0.607, -0.412]);
  reservoir.sac(0, 0, 0, 0.494, 0.432, 0.565, C.moss, C.acid, 9);
  for (const s of sides) {
    reservoir.sac(s * 0.176, 0.301, 0.035, 0.174, 0.158, 0.214, C.acid, C.lime, 6);
    reservoir.sac(s * 0.292, 0.233, -0.16, 0.095, 0.085, 0.119, C.lime, C.sun, 5);
    for (let i = 0; i < 3; i++) {
      const z = -0.619 + i * 0.242;
      body.scale(
        s * (i === 0 ? 0.307 : 0.413),
        0.321,
        z,
        s * 1.512,
        0.221,
        0.431,
        0.23,
        i === 1 ? heraldry : C.plate,
        enamel
      );
      body.thorn(s * (i === 0 ? 0.371 : 0.46), 0.613, z, 0.089, -s * 0.083, 0.288, -0.112, C.bone);
    }
    // Swept, scalloped valves splay open to vent the swollen sac.
    const valve = bug.part('vent' + hand(s), [s * 0.437, 0.543, -0.225]);
    valve.stem(
      [
        [0, 0, 0, 0.094],
        [s * 0.066, 0.091, -0.296, 0.165],
        [-s * 0.034, 0.236, -0.513, 0.119],
        [-s * 0.188, 0.397, -0.733, 0],
      ],
      [C.plate, heraldry, C.ivory],
      6
    );
    valve.thorn(0, 0.182, -0.466, 0.093, s * 0.136, 0.146, -0.263, C.bone);
  }
  const { head, throat } = bug.head(0.484, 0.219, [0, 0.045, 0.144]);
  head.sac(0, 0.081, 0, 0.449, 0.329, 0.354, C.seam, C.plate, 8);
  head.scute(0, 0.224, 0.029, 0.465, 0.227, 0.37, heraldry);
  for (const s of sides) {
    head.sac(s * 0.284, 0.205, 0.215, 0.106, 0.076, 0.114, C.gold, C.sun, 6);
    head.stem(
      [
        [s * 0.217, 0.233, 0.075, 0.113],
        [s * 0.361, 0.324, 0.052, 0.087],
        [s * 0.451, 0.494, -0.159, 0],
      ],
      [C.horn, C.ivory],
      5
    );
    throat.stem(
      [
        [s * 0.168, 0, -0.083, 0.129],
        [s * 0.272, -0.078, 0.169, 0.121],
        [s * 0.266, -0.153, 0.411, 0.09],
        [s * 0.163, -0.094, 0.652, 0],
      ],
      [heraldry, C.horn, C.bone],
      6
    );
  }
  throat.stem(
    [
      [0, 0, -0.127, 0.247],
      [0, 0, 0.139, 0.266],
      [0, 0, 0.264, 0.202],
      [0, 0, 0.392, 0.196],
    ],
    [C.shell, C.acid, C.root],
    9
  );
  throat.lip(0, 0, 0.563, 0.24, C.lime, 10);
  for (let i = 0; i < 10; i++) {
    const x = Math.sin((i * Math.PI) / 5),
      y = Math.cos((i * Math.PI) / 5);
    throat.thorn(x * 0.183, y * 0.183, 0.557, 0.043, -x * 0.067, -y * 0.067, i % 2 ? 0.093 : 0.057, C.ivory);
  }
  return bug.finish();
}

export function arachnid(ctx: Context) {
  const bug = creature(ctx, 'siege', 0.92);
  const { body } = bug;
  bug.gait(0.592, [
    [0.239, 0.328, 0.616, 0.941, 0.594, 0.753, 0.78, 0.096],
    [0.381, 0.122, 0.808, 0.899, 0.243, 0.938, 0.292, 0.099],
    [0.342, -0.14, 0.789, 0.846, -0.243, 0.931, -0.31, 0.09],
    [0.244, -0.338, 0.598, 0.824, -0.572, 0.729, -0.771, 0.091],
  ]);
  body.sac(0, 0.657, -0.109, 0.501, 0.352, 0.669, C.seam, C.plate, 8);
  body.mask(0.606, 0.437, 0.276, C.lime);
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const z = 0.195 - i * 0.269;
      body.scale(s * 0.34, 0.453, z, s * 1.562, 0.222, 0.411, 0.306, heraldry, C.plate);
      body.sac(s * 0.413, 0.821, z, 0.122, 0.157, 0.116, C.moss, C.lime, 5);
    }
    body.sac(s * 0.139, 0.571, 0.677, 0.046, 0.042, 0.056, C.moss, C.lime, 5);
    body.thorn(s * 0.223, 0.776, 0.432, 0.093, s * 0.188, 0.289, -0.093, C.bone);
  }
  const { head, throat } = bug.head(0.823, -0.095, [0, 0.119, 0.031]);
  head.sac(0, 0.071, 0, 0.42, 0.285, 0.445, C.shell, C.root, 8);
  // The trumpet blooms on an inclined stalk. Its petal tips surround the spore.
  const flower = new Cuticle();
  flower.stem(
    [
      [0, 0, -0.139, 0.251],
      [0, 0, 0.176, 0.327],
      [0, 0, 0.421, 0.19],
      [0, 0, 0.572, 0.237],
      [0, 0, 0.731, 0.251],
    ],
    [C.shell, heraldry, C.horn, C.plate],
    9
  );
  flower.lip(0, 0, 0.864, 0.304, C.gold, 10);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      x = Math.cos(a),
      y = Math.sin(a);
    flower.stem(
      [
        [x * 0.146, y * 0.146, 0.149, 0.167],
        [x * 0.271, y * 0.271, 0.322, 0.127],
        [x * 0.28, y * 0.28, 0.623, 0.084],
        [x * 0.414, y * 0.414, 0.812, 0.106],
        [x * 0.491, y * 0.491, 0.973, 0],
      ],
      [C.shell, i % 2 === 0 ? C.bone : enamel, heraldry, i % 2 === 0 ? C.ivory : C.pink],
      5
    );
  }
  flower.sac(0, 0, 0.831, 0.197, 0.196, 0.211, C.acid, C.lime, 7);
  throat.merge(flower, 0, 0, 0, -0.993, 0, 0);
  return bug.finish();
}
