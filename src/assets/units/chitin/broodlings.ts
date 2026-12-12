// The four hatchlings have different locomotion: a sprint, a flat scuttle,
// silk-assisted flight and the spring of a squat, distended toad.
import { C, type Context, creature, enamel, hand, heraldry, pollen, sides } from './anatomy.js';

export function mantis(ctx: Context) {
  const bug = creature(ctx, 'droid', 0.35);
  const { body } = bug;
  bug.gait(0.29, [
    [0.1, 0.06, 0.36, 0.38, 0.12, 0.42, 0.24, 0.052],
    [0.1, -0.12, 0.33, 0.46, -0.33, 0.39, -0.46, 0.061],
  ]);
  body.stem(
    [
      [0, 0.45, -0.62, 0],
      [0, 0.36, -0.35, 0.15],
      [0, 0.31, 0, 0.13],
      [0, 0.42, 0.19, 0.094],
      [0, 0.5, 0.23, 0.12],
    ],
    [C.seam, C.shell, C.horn, C.plate],
    6
  );
  for (let i = 0; i < 3; i++) {
    body.scute(
      0,
      0.38 + i * 0.023,
      -0.05 - i * 0.158,
      0.19 - i * 0.034,
      0.125 - i * 0.013,
      0.192,
      i === 1 ? pollen : heraldry
    );
  }
  // Forelegs fold back inside the long ivory sickles.
  for (const s of sides) {
    const arm = bug.part('jaw' + hand(s), [s * 0.08, 0.37, 0.13]);
    arm.stem(
      [
        [0, 0, 0, 0.055],
        [s * 0.18, -0.11, 0.06, 0.051],
        [s * 0.228, 0.067, 0.19, 0.082],
        [s * 0.25, 0.2, 0.3, 0.04],
        [s * 0.28, 0.27, 0.31, 0],
      ],
      [C.seam, C.plate, heraldry, C.ivory],
      5
    );
    arm.stem(
      [
        [s * 0.227, 0.155, 0.26, 0.046],
        [s * 0.197, 0.102, 0.371, 0.062],
        [s * 0.14, -0.044, 0.453, 0.043],
        [s * 0.09, -0.221, 0.46, 0],
      ],
      [C.horn, C.bone, C.ivory],
      5
    );
    arm.thorn(s * 0.148, -0.03, 0.45, 0.031, -s * 0.018, -0.03, -0.104, C.ivory);
  }
  const { head, throat } = bug.head(0.48, 0.225, [0, -0.008, 0.106]);
  head.mask(0.025, 0.017, 0.152, C.lime, false);
  head.antennae(0.11, 0.01, 0.164);
  throat.stem(
    [
      [0, 0, -0.07, 0.067],
      [0, 0, 0.095, 0.083],
      [0, 0, 0.19, 0.049],
      [0, 0, 0.29, 0],
    ],
    [C.shell, C.bone, pollen],
    6
  );
  return bug.finish();
}

export function scorpid(ctx: Context) {
  const bug = creature(ctx, 'rocket', 0.38);
  const { body } = bug;
  bug.gait(0.209, [
    [0.144, 0.121, 0.38, 0.32, 0.117, 0.506, 0.24, 0.058],
    [0.178, 0, 0.44, 0.284, -0.045, 0.531, -0.031, 0.055],
    [0.13, -0.129, 0.368, 0.297, -0.218, 0.468, -0.38, 0.057],
  ]);
  body.sac(0, 0.236, -0.024, 0.27, 0.176, 0.39, C.throat, C.plate, 7);
  body.scute(0, 0.358, 0.048, 0.252, 0.091, 0.17, heraldry, enamel);
  body.scute(0, 0.325, -0.121, 0.267, 0.08, 0.172, C.bone, C.plate);
  body.mask(0.251, 0.245, 0.167, C.gold);
  for (const s of sides) {
    const claw = bug.part('jaw' + hand(s), [s * 0.13, 0.23, 0.162]);
    claw.stem(
      [
        [0, 0, 0, 0.071],
        [s * 0.199, -0.022, 0.118, 0.063],
        [s * 0.239, 0.014, 0.245, 0.125],
        [s * 0.261, 0.04, 0.376, 0.061],
        [s * 0.135, 0.072, 0.504, 0],
      ],
      [C.horn, C.plate, heraldry, C.ivory],
      5
    );
    claw.stem(
      [
        [s * 0.216, 0, 0.24, 0.068],
        [s * 0.111, 0.019, 0.323, 0.046],
        [s * 0.135, 0.044, 0.437, 0],
      ],
      [C.shell, C.bone]
    );
    claw.thorn(s * 0.24, 0.063, 0.245, 0.059, s * 0.095, 0.089, -0.053);
  }
  // The tail swivels at the last tergite. Bands darken the joints in the arch.
  const { head, throat } = bug.head(0.315, -0.151, [0, 0.572, 0.289]);
  head.stem(
    [
      [0, 0, 0, 0.155],
      [0, 0.073, -0.19, 0.116],
      [0, 0.228, -0.285, 0.101],
      [0, 0.412, -0.26, 0.089],
      [0, 0.568, -0.156, 0.091],
      [0, 0.603, 0.016, 0.074],
      [0, 0.575, 0.196, 0.131],
      [0, 0.538, 0.308, 0],
    ],
    [C.plate, heraldry, C.shell, enamel, heraldry, C.seam, C.iris],
    6
  );
  for (const [y, z] of [
    [0.229, -0.28],
    [0.414, -0.251],
    [0.567, -0.148],
    [0.599, 0.005],
  ]) {
    head.thorn(0, y, z, 0.087, 0, 0.138, -0.124, C.bone);
  }
  head.scute(0, 0.592, 0.189, 0.158, 0.138, 0.182, heraldry, C.plate);
  for (const s of sides) {
    throat.stem(
      [
        [s * 0.065, 0, -0.172, 0.067],
        [s * 0.095, 0, 0.046, 0.081],
        [s * 0.072, 0, 0.193, 0.048],
        [s * 0.045, -0.044, 0.358, 0],
      ],
      [C.acid, C.bone, C.ivory],
      5
    );
  }
  throat.thorn(0, -0.051, -0.068, 0.059, 0, -0.037, 0.545, pollen);
  return bug.finish();
}

export function weaver(ctx: Context) {
  const bug = creature(ctx, 'engineer', 0.38);
  const { body } = bug;
  body.sac(0, 0.472, -0.057, 0.302, 0.198, 0.312, C.seam, C.shell, 7);
  body.mask(0.524, 0.205, 0.196, C.sun, false);
  const heart = bug.part('core', [0, 0.709, -0.106]);
  heart.bud(0, 0, 0, 0.217, 0.259, 0.244);
  for (const s of sides) {
    // Open basket of fingers sheltering the luminous silk gland.
    for (let i = 0; i < 3; i++) {
      const z = -0.282 + i * 0.156;
      const x = s * (i === 1 ? 0.259 : 0.193);
      body.stem(
        [
          [x * 0.58, 0.4, z, 0.068],
          [x, 0.527, z, 0.059],
          [x, 0.766, z - 0.022, 0.037],
          [x * 0.58, 0.939 - i * 0.019, z - 0.026, 0],
        ],
        [heraldry, C.bone, C.ivory]
      );
    }
    const wing = bug.part('fin' + hand(s), [s * 0.159, 0.504, 0]);
    wing.scute(s * 0.129, 0, -0.096, 0.123, 0.119, 0.283, heraldry, enamel, -s * 0.59);
    for (let i = 0; i < 2; i++) {
      const z = -0.087 - i * 0.099;
      wing.stem(
        [
          [0, 0, z, 0.037],
          [s * (0.24 - i * 0.161), -0.106, z - 0.093, 0.056],
          [s * (0.196 - i * 0.131), -0.276, z - 0.17, 0.034],
          [s * (0.084 - i * 0.1), -0.38 + i * 0.043, z - 0.243, 0],
        ],
        [C.shell, C.bone, pollen]
      );
    }
    const tool = bug.part('tool' + hand(s), [s * 0.124, 0.433, 0.115]);
    tool.stem(
      [
        [0, 0, 0, 0.067],
        [s * 0.179, -0.071, 0.042, 0.075],
        [s * 0.184, -0.111, 0.204, 0.045],
        [s * 0.073, -0.118, 0.316, 0.061],
        [s * 0.008, -0.161, 0.389, 0],
      ],
      [heraldry, C.shell, C.ivory, C.lime],
      6
    );
    tool.stem(
      [
        [s * 0.167, -0.103, 0.181, 0.038],
        [s * 0.143, -0.031, 0.307, 0.027],
        [s * 0.037, -0.074, 0.38, 0],
      ],
      [C.bone, C.ivory]
    );
    tool.stem(
      [
        [s * 0.133, -0.035, 0.303, 0.011],
        [s * 0.092, -0.131, 0.319, 0.014],
      ],
      C.gleam
    );
  }
  return bug.finish();
}

export function ravager(ctx: Context) {
  const bug = creature(ctx, 'purge', 0.4);
  const { body } = bug;
  bug.gait(0.326, [
    [0.161, 0.174, 0.383, 0.343, 0.204, 0.474, 0.431, 0.092],
    [0.115, -0.115, 0.367, 0.471, -0.14, 0.479, -0.441, 0.121],
  ]);
  body.sac(0, 0.335, -0.048, 0.347, 0.222, 0.507, C.seam, C.flesh, 7);
  const sacks = bug.part('core', [0, 0.599, -0.239]);
  for (const s of sides) {
    sacks.sac(s * 0.163, 0, -0.018, 0.222, 0.275, 0.302, C.acid, C.lime, 7);
    sacks.sac(s * 0.26, 0.155, 0.09, 0.072, 0.066, 0.079, C.moss, C.lime, 5);
    body.scale(s * 0.31, 0.327, -0.17, s * 1.47, 0.216, 0.298, 0.15, heraldry);
    body.stem(
      [
        [s * 0.232, 0.44, -0.387, 0.086],
        [s * 0.295, 0.696, -0.433, 0.051],
        [s * 0.167, 0.865, -0.36, 0],
      ],
      [C.bone, C.ivory]
    );
  }
  body.scute(0, 0.527, -0.172, 0.143, 0.357, 0.378, heraldry);
  const { head, throat } = bug.head(0.481, 0.181, [0, 0.024, 0.196]);
  head.mask(0.084, 0.023, 0.242, C.gold, false);
  for (const s of sides) {
    head.thorn(s * 0.154, 0.17, -0.05, 0.092, s * 0.088, 0.228, -0.041);
    throat.stem(
      [
        [s * 0.081, 0, -0.05, 0.063],
        [s * 0.115, 0, 0.219, 0.045],
        [s * 0.162, 0.056, 0.394, 0],
      ],
      [C.horn, C.bone]
    );
  }
  throat.stem(
    [
      [0, 0, -0.16, 0.166],
      [0, 0, 0.123, 0.15],
      [0, 0, 0.263, 0.105],
      [0, 0, 0.37, 0.117],
    ],
    [C.shell, heraldry, C.root],
    7
  );
  throat.lip(0, 0, 0.48, 0.137, C.lime);
  return bug.finish();
}
