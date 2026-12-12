import { C, type Context, creature, enamel, hand, heraldry, pollen, sides } from './anatomy.js';

export function matriarch(ctx: Context) {
  const bug = creature(ctx, 'mcv', 1.05);
  const { body } = bug;
  bug.gait(
    0.527,
    [
      [0.318, 0.577, 0.724, 0.877, 0.678, 0.949, 1.043, 0.147],
      [0.452, 0.178, 0.928, 0.776, 0.206, 1.105, 0.386, 0.17],
      [0.467, -0.227, 0.924, 0.827, -0.309, 1.11, -0.397, 0.164],
      [0.352, -0.717, 0.765, 0.782, -0.817, 0.97, -1.146, 0.153],
    ],
    true
  );
  body.sac(0, 0.591, -0.139, 0.777, 0.425, 1.317, C.throat, C.plate, 9);
  body.sac(0, 0.855, 0.541, 0.504, 0.467, 0.571, C.shell, enamel, 7);
  // The same rib cage and germinating seed seen on the stage-one Brood Nexus.
  const brood = bug.part('core', [0, 0.981, -0.429]);
  brood.bud(0, 0, 0, 0.731, 0.641, 0.997);
  const crest = bug.part('mast', [0, 1.251, 0.302]);
  crest.gem(0, -0.06, 0, 0.174, 0.692, C.iris, C.orchid, C.pink, 0, -0.194);
  for (const s of sides) {
    crest.gem(s * 0.091, 0, 0.134, 0.113, 0.407, C.moss, C.acid, C.lime, s * 0.17, -0.069);
    for (let i = 0; i < 4; i++) {
      const z = -1.07 + i * 0.371;
      const r = i === 0 ? 0.577 : i === 3 ? 0.695 : 0.793;
      const h = 0.68 + r * 1.245;
      body.stem(
        [
          [s * r * 0.87, 0.56, z, 0.136],
          [s * r, 0.953, z, 0.092],
          [s * r * 0.883, h * 0.815, z - 0.028, 0.06],
          [s * r * 0.555, h * 0.955, z - 0.057, 0.055],
          [0, h, z - 0.071, 0.083],
        ],
        [C.horn, C.bone, C.bone, C.ivory],
        5
      );
      body.thorn(s * r * 0.862, h * 0.804, z - 0.027, 0.059, s * 0.077, 0.16, -0.134);
      if (s === 1) {
        body.sac(0, h, z - 0.071, 0.143, 0.096, 0.133, C.horn, C.bone, 5);
        body.thorn(0, h, z - 0.104, 0.081, 0, 0.152, -0.123, C.ivory);
      }
      body.scale(s * r * 0.823, 0.586, z, s * 1.53, 0.269, 0.424, 0.196, i % 2 === 0 ? heraldry : enamel, C.plate);
    }
    // The unfurling collar sweeps back around the queen's head.
    const collar = bug.part('fin' + hand(s), [s * 0.29, 1.057, 0.548]);
    for (let i = 0; i < 3; i++) {
      const x = 0.196 + 0.229 * i,
        y = 0.782 - i * 0.147,
        z = -0.384 + i * 0.168;
      collar.stem(
        [
          [0, -0.153, 0, 0.169],
          [s * x * 0.618, y * 0.347, z * 0.291, 0.208 - i * 0.019],
          [s * x * 0.986, y * 0.654, z * 0.546, 0.107],
          [s * x, y, z, 0],
        ],
        [C.shell, heraldry, C.ivory],
        5
      );
      collar.thorn(s * x * 0.6, y * 0.396, z * 0.317 + 0.08, 0.092, s * 0.075, 0.148, 0.061, pollen);
    }
    body.stem(
      [
        [s * 0.276, 0.781, 0.797, 0.126],
        [s * 0.441, 0.652, 1.059, 0.1],
        [s * 0.415, 0.63, 1.325, 0.071],
        [s * 0.231, 0.834, 1.478, 0],
      ],
      [C.horn, C.bone, C.ivory],
      6
    );
  }
  body.mask(0.839, 0.964, 0.391, C.gold);
  body.scute(0, 1.219, 0.668, 0.42, 0.204, 0.467, C.ivory, heraldry);
  body.gem(0, 1.223, 0.959, 0.119, 0.228, C.moss, C.acid, C.lime, 0, 0.104);
  return bug.finish();
}

export function mother(ctx: Context) {
  const bug = creature(ctx, 'swarmer', 0.84);
  const { body } = bug;
  body.sac(0, 0.391, -0.017, 0.716, 0.311, 0.932, C.shell, C.seam, 9);
  body.sac(0, 0.297, -0.107, 0.577, 0.185, 0.835, C.iris, C.orchid, 7);
  body.mask(0.417, 0.692, 0.313, C.lime);
  const hull = bug.part('turret', [0, 0.572, -0.097]);
  hull.sac(0, 0.101, 0, 0.62, 0.221, 0.624, C.shell, C.horn, 9);
  // Clusters of open brood cells tuck in beneath the movable wing cases.
  const nursery = bug.part('core', [0, 0.281, 0], 'turret');
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI) / 3;
    const x = i ? 0.324 * Math.cos(a) : 0,
      z = i ? 0.324 * Math.sin(a) : 0;
    const y = i ? 0.344 : 0.434;
    hull.addPrism(x, y - 0.132, z, 6, 0.183, 0.149, 0.255, { ...enamel, capTop: false, capBottom: false });
    hull.rim(x, y, z, 0.183, 0.041, 0.082, C.bone, 6, 0.183, C.root);
    hull.addPrism(x, y - 0.061, z, 6, 0.138, 0.123, 0.061, C.throat);
    nursery.sac(x, y - 0.271, z, 0.122, i ? 0.126 : 0.216, 0.122, i % 2 ? C.moss : C.iris, i % 2 ? C.lime : C.pink, 6);
    nursery.thorn(x, y - 0.209, z, 0.051, 0, i ? 0.127 : 0.237, -0.047, i % 2 ? pollen : C.gleam);
  }
  for (const s of sides) {
    // A sheet of fine feeding tendrils trails below the levitating nursery.
    for (let i = 0; i < 3; i++) {
      const x = s * (0.221 + i * 0.179);
      body.stem(
        [
          [x * 0.78, 0.376, -0.285, 0.074],
          [x, 0.254, -0.492, 0.063],
          [x * 1.127, 0.14, -0.694 + i * 0.052, 0.032],
          [x * 1.196, 0.237, -1.019 + i * 0.076, 0],
        ],
        [C.root, C.bone, C.nerve]
      );
    }
    body.stem(
      [
        [s * 0.321, 0.344, 0.448, 0.167],
        [s * 0.553, 0.386, 0.706, 0.138],
        [s * 0.543, 0.403, 0.937, 0.097],
        [s * 0.279, 0.517, 1.176, 0],
      ],
      [C.shell, C.bone, C.ivory],
      6
    );
    const pod = bug.part('pod' + hand(s), [s * 0.419, 0.062, 0], 'turret');
    for (let i = 0; i < 3; i++) {
      const z = 0.376 - i * 0.373;
      const x = s * (i === 1 ? 0.298 : 0.226);
      pod.stem(
        [
          [0, -0.171, z, 0.142],
          [x, -0.036, z, 0.145],
          [x * 1.09, 0.168, z, 0.13],
          [x * 0.878, 0.398, z - 0.085, 0],
        ],
        [C.horn, heraldry, C.plate],
        6
      );
      pod.scale(x * 0.684, -0.19, z, s * 1.531, 0.28, 0.396, 0.219, heraldry, enamel);
      pod.thorn(x * 1.146, 0.146, z, 0.094, s * 0.031, 0.167, -0.069, pollen);
    }
  }
  return bug.finish();
}

export function graft(ctx: Context) {
  const bug = creature(ctx, 'towrig', 0.84);
  const { body } = bug;
  bug.gait(
    0.399,
    [
      [0.232, 0.344, 0.522, 0.547, 0.284, 0.696, 0.584, 0.123],
      [0.354, 0.031, 0.637, 0.586, -0.076, 0.762, -0.075, 0.142],
      [0.341, -0.318, 0.579, 0.639, -0.443, 0.704, -0.666, 0.131],
    ],
    true
  );
  body.sac(0, 0.458, -0.031, 0.612, 0.283, 0.842, C.seam, C.shell, 8);
  body.mask(0.529, 0.429, 0.298, C.lime, false);
  body.scute(0, 0.655, 0.028, 0.641, 0.404, 0.476, heraldry, enamel);
  body.scute(0, 0.741, -0.235, 0.558, 0.236, 0.387, C.bone);
  const sacs = bug.part('core', [0, 0.791, -0.144]);
  // A braided tow line pays out through the fork between two saddle glands.
  const drum = bug.part('flywheel', [0, 0.684, -0.619]);
  drum.addPrism(0, 0, 0, 9, 0.222, 0.222, 0.536, { ...C.root, axis: 'x' });
  for (let i = -2; i <= 2; i++) {
    drum.addCylinder(i * 0.086, 0, 0, 0.25, 0.25, 0.043, 9, { ...C.horn, axis: 'x', angleOffset: i * 0.089 });
  }
  for (const s of sides) {
    drum.addPrism(s * 0.259, 0, 0, 7, 0.259, 0.244, 0.073, { ...heraldry, axis: 'x' });
    body.stem(
      [
        [s * 0.335, 0.409, -0.3, 0.17],
        [s * 0.367, 0.61, -0.601, 0.17],
        [s * 0.276, 0.791, -0.851, 0.089],
        [s * 0.187, 0.946, -1.014, 0],
      ],
      [C.plate, C.horn, C.bone],
      6
    );
    sacs.sac(s * 0.37, 0, 0.039, 0.222, 0.226, 0.366, C.acid, C.lime, 7);
    body.stem(
      [
        [s * 0.491, 0.641, -0.399, 0.086],
        [s * 0.563, 0.871, -0.112, 0.068],
        [s * 0.472, 1.041, -0.023, 0.046],
        [s * 0.292, 1.066, 0.127, 0],
      ],
      [C.horn, C.bone, C.ivory],
      5
    );
    const tool = bug.part('tool' + hand(s), [s * 0.293, 0.508, 0.283]);
    tool.stem(
      [
        [0, 0, 0, 0.132],
        [s * 0.188, -0.07, 0.104, 0.12],
        [s * 0.242, -0.014, 0.312, 0.089],
        [s * 0.14, 0.039, 0.496, 0.063],
        [s * 0.026, 0.132, 0.617, 0],
      ],
      [heraldry, C.horn, C.bone, C.ivory],
      6
    );
    tool.stem(
      [
        [s * 0.214, -0.047, 0.242, 0.062],
        [s * 0.078, -0.117, 0.396, 0.047],
        [-s * 0.016, -0.065, 0.556, 0],
      ],
      [C.shell, pollen],
      5
    );
  }
  const hook = bug.part('crane', [0, 0.478, -0.631]);
  hook.stem(
    [
      [0, 0, 0, 0.095],
      [0, 0.082, -0.349, 0.064],
      [0, 0.217, -0.502, 0.11],
      [0, 0.492, -0.481, 0.075],
      [0, 0.608, -0.354, 0],
    ],
    [C.alloy, C.shell, C.bone, C.ivory],
    6
  );
  body.stem(
    [
      [0, 0.721, 0.313, 0.177],
      [0, 0.99, 0.326, 0.128],
      [0, 1.188, 0.526, 0.068],
      [0, 1.31, 0.769, 0],
    ],
    [C.plate, C.bone, C.ivory],
    6
  );
  body.thorn(0, 1.061, 0.394, 0.072, 0, 0.192, -0.061, pollen);
  return bug.finish();
}
