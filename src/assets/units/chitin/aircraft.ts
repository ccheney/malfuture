import { C, creature, enamel, hand, heraldry, pollen, sides, type Context } from './anatomy.js';
import { membrane } from './wings.js';

export function interceptor(ctx: Context) {
  const { body, part, finish } = creature(ctx, 'interceptor', 0.71);
  // Long striped abdomen and two independent wingbeats distinguish the dart
  // from the compact wasp and its underslung sting.
  body.stem(
    [
      [0, 0.492, -0.36, 0.057],
      [0, 0.451, -0.107, 0.169],
      [0, 0.47, 0.259, 0.214],
      [0, 0.444, 0.472, 0.145],
      [0, 0.434, 0.637, 0.066],
    ],
    [C.seam, C.plate, C.shell, C.seam],
    8
  );
  body.scute(0, 0.589, -0.06, 0.214, 0.129, 0.235, pollen, heraldry);
  body.scute(0, 0.625, 0.231, 0.251, 0.148, 0.239, enamel, heraldry);
  body.mask(0.442, 0.63, 0.201, C.sun, false);
  const tail = part('rudder', [0, 0.462, -0.204]);
  tail.stem(
    [
      [0, 0, 0.095, 0.103],
      [0, 0.047, -0.217, 0.099],
      [0, 0.071, -0.354, 0.096],
      [0, 0.082, -0.416, 0.091],
      [0, 0.089, -0.616, 0.081],
      [0, 0.074, -0.701, 0.073],
      [0, 0.021, -0.855, 0.099],
      [0, 0.028, -0.921, 0.076],
      [0, 0.106, -1.126, 0],
    ],
    [C.shell, heraldry, pollen, C.plate, pollen, heraldry, C.lime, C.ivory],
    6
  );
  for (const s of sides) {
    const x = s * 0.176;
    body.bud(x, 0.524, 0.658, 0.145, 0.141, 0.162, C.acid, C.lime);
    body.sac(s * 0.213, 0.565, 0.758, 0.076, 0.071, 0.051, C.throat, C.shell, 6);
    body.sac(s * 0.226, 0.608, 0.778, 0.028, 0.024, 0.027, C.gold, C.sun, 5);
    body.stem(
      [
        [x, 0.361, 0.519, 0.088],
        [s * 0.214, 0.278, 0.713, 0.078],
        [s * 0.161, 0.252, 0.881, 0.05],
        [s * 0.08, 0.325, 1.011, 0],
      ],
      [C.shell, C.bone, C.ivory],
      6
    );
    body.hook(x, 0.429, 0.254, s * 1.854, 0.065, -0.236, 0.125, C.shell, C.bone);
    const upper = part('wing' + hand(s), [x, 0.585, 0.293]);
    const lower = part('hindwing' + hand(s), [x, 0.571, 0.011]);
    membrane(upper, s, 1.161, 0.072, 0.46, 0.394, [0, 0, 0], true);
    membrane(lower, s, 1.072, 0.048, -0.167, 0.518, [0, 0, 0], true);
    tail.stem(
      [
        [0, 0.084, -0.636, 0.045],
        [0.128 * s, 0.17, -0.792, 0.059],
        [s * 0.197, 0.209, -1.012, 0],
      ],
      [C.horn, C.fang]
    );
  }
  return finish();
}

export function dropship(ctx: Context) {
  const { body, part, finish } = creature(ctx, 'dropship', 1.06);
  // A flying beetle cups a huge egg case in six claws. Elytra rise clear
  // of the beating hindwings and shelter the luminous spine.
  body.sac(0, 0.485, -0.23, 0.581, 0.407, 0.944, C.gum, C.plate, 10);
  body.sac(0, 0.561, 0.477, 0.416, 0.348, 0.438, C.shell, heraldry, 8);
  body.mask(0.477, 0.809, 0.272, C.sun);
  body.antennae(0.538, 0.741, 0.364);
  body.scute(0, 0.791, 0.441, 0.459, 0.242, 0.339, C.ivory, heraldry);
  for (const [j, arc] of [0.938, 1, 0.862].entries()) {
    body.scute(0, 0.753 * arc, -0.077 - j * 0.314, 0.5 * arc, 0.229, 0.346, enamel, C.shell);
  }
  body.sac(0, 0.922, -0.34, 0.308, 0.071, 0.143, C.shell, C.seam);
  part('payload', [0, 0.982, -0.34]).sac(0, 0, 0, 0.245, 0.052, 0.096, C.acid, C.lime);
  for (const s of sides) {
    body.sac(0.196 * s, 0.567, 0.967, 0.106, 0.086, 0.064, C.gold, C.sun, 6);
    body.scale(s * 0.143, 0.342, -0.91, s * 2.92, 0.221, 0.371, 0.238, C.shell, enamel);
    body.hook(s * 0.153, 0.384, -0.992, Math.PI, 0.092, -0.144, 0.224, C.horn, C.ivory);
    const elytron = part('fin' + hand(s), [0.293 * s, 0.783, 0.133]);
    elytron.stem(
      [
        [0, 0, 0.14, 0.041],
        [0.192 * s, 0.163, -0.173, 0.211],
        [0.324 * s, 0.218, -0.506, 0.187],
        [0.41 * s, 0.214, -0.912, 0.109],
        [0.415 * s, 0.129, -1.342, 0],
      ],
      [C.plate, heraldry, enamel, C.bone],
      6
    );
    for (let i = 0; i < 3; i++) {
      elytron.sac(
        (0.217 + i * 0.074) * s,
        0.348 - 0.029 * i,
        -0.272 - 0.207 * i,
        0.059,
        0.085,
        0.089,
        C.nerve,
        C.pink,
        5
      );
      const z = 0.231 - i * 0.383;
      body.stem(
        [
          [s * 0.227, 0.642, z, 0.115],
          [s * 0.539, 0.494, z + 0.037, 0.101],
          [s * 0.503, 0.247, z - 0.088, 0.082],
          [s * 0.407, 0.155, z - 0.167, 0.051],
          [s * 0.22, 0.093, z - 0.204, 0],
        ],
        [heraldry, C.shell, C.bone, C.ivory],
        5
      );
    }
    const wing = part('wing' + hand(s), [s * 0.358, 0.661, 0.291]);
    membrane(wing, s, 1.011, 0.071, 0.28, 0.611, [0, 0, 0], false);
    membrane(wing, s, 1.142, 0.047, -0.258, 0.768, [0, -0.019, -0.134], true);
    body.thorn(s * 0.294, 0.871, 0.471, 0.092, 0.076 * s, 0.293, 0.127, C.bone);
  }
  return finish();
}
