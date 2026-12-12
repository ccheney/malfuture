import { C, type Context, type V, creature, enamel, hand, heraldry, pollen, sides } from './anatomy.js';

const ore = { ...C.alloy, emissive: 0.09 };
const quartz = { ...C.glint, emissive: 0.36 };
const glint = { ...C.gleam, emissive: 0.56 };

// A bowl sunk between the ribs. The inner skin goes all the way down to
// the cargo pivot, leaving a real opening when the stomach is empty.
function stomach(bug: ReturnType<typeof creature>, scrap: boolean) {
  const { body } = bug;
  const r = scrap ? 0.438 : 0.396;
  const d = scrap ? 0.497 : 0.562;
  const h = scrap ? 0.627 : 0.543;
  const z = scrap ? -0.233 : -0.262;
  const n = 12;
  const p = (i: number, scale: number, y: number): V => {
    const a = (i * 2 * Math.PI) / n;
    return [Math.sin(a) * r * scale, y + h, Math.cos(a) * d * scale + z];
  };
  for (let i = 0; i < n; i++) {
    const a = p(i, 1.055, 0.262),
      b = p(i + 1, 1.055, 0.262);
    const c = p(i + 1, 1.193, 0.3),
      e = p(i, 1.193, 0.3);
    const u = p(i, 0.932, 0),
      v = p(i + 1, 0.932, 0);
    body.addTriangle([0, h, z], u, v, null, null, null, C.throat);
    body.addQuad(a, b, v, u, C.root);
    body.addQuad(a, e, c, b, i % 2 === 0 ? C.gum : C.horn);
    body.addQuad(p(i, 1.14, -0.186), p(i + 1, 1.14, -0.186), c, e, C.shell);
  }
  const load = bug.part('cargo', [0, h, z]);
  if (scrap) {
    // Crooked, torn-off plates jammed end first into the craw.
    for (let i = 0; i < 7; i++) {
      const a = (i * 2 * Math.PI) / 7;
      const y = 0.26 + 0.06 * Math.sin(i * 5);
      const x = 0.242 * Math.sin(a),
        dz = 0.303 * Math.cos(a);
      load.addPrism(x, y, dz, 5, 0.122, 0.166, 2 * y, {
        ...(i % 2 === 0 ? ore : quartz),
        aspectZ: 0.68,
        angleOffset: i,
        topOffsetX: 0.034 * Math.cos(i),
      });
    }
    load.gem(0, 0, 0, 0.206, 0.742, ore, quartz, glint, -0.057, 0.035);
    load.addPrism(-0.054, 0.468, 0, 5, 0.091, 0.17, 0.302, { ...ore, aspectZ: 0.85, topOffsetX: 0.194 });
  } else {
    load.gem(0, 0, 0, 0.209, 0.844, ore, quartz, glint, 0.087, -0.023);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + 0.23;
      load.gem(
        0.197 * Math.sin(a),
        0,
        0.326 * Math.cos(a),
        0.153,
        0.586 + 0.125 * Math.cos(i * 2.35),
        ore,
        quartz,
        glint,
        Math.sin(a) * 0.047,
        Math.cos(a) * 0.084
      );
    }
  }
}

export function grazer(ctx: Context) {
  const bug = creature(ctx, 'harvester', 0.9);
  const { body } = bug;
  bug.gait(
    0.365,
    Array.from({ length: 5 }, (_, i) => {
      const z = 0.588 - i * 0.304;
      const x = 0.531 + 0.07 * Math.sin(i * 0.893);
      return [0.295, z, x, 0.506, z - 0.06, x + 0.159, z + 0.171, 0.082];
    })
  );
  body.sac(0, 0.373, -0.063, 0.512, 0.199, 1.061, C.throat, C.shell, 8);
  stomach(bug, false);
  for (const s of sides) {
    // Two files of overlapping spiracles leave the belly exposed between them.
    for (let i = 0; i < 4; i++) {
      const z = 0.195 - i * 0.273,
        x = s * (0.385 + 0.031 * Math.sin(i - 0.12));
      body.scale(x, 0.366, z, s * 1.61, 0.217, 0.407, 0.242, i % 2 ? C.plate : enamel, heraldry);
      body.stem(
        [
          [x * 1.32, 0.527, z, 0.077],
          [x * 1.26, 0.76, z - 0.019, 0.061],
          [x * 1.05, 0.886, z - 0.113, 0],
        ],
        [C.horn, C.ivory]
      );
      body.thorn(x * 1.36, 0.59, z - 0.081, 0.045, s * 0.074, 0.039, -0.088, pollen);
    }
    body.stem(
      [
        [s * 0.09, 0.41, 0.401, 0.206],
        [s * 0.388, 0.618, 0.51, 0.209],
        [s * 0.421, 0.757, 0.78, 0.136],
        [s * 0.374, 0.544, 1.133, 0],
      ],
      [C.shell, heraldry, C.bone],
      6
    );
    body.sac(s * 0.399, 0.864, 0.729, 0.1, 0.072, 0.14, C.gold, C.sun, 5);
    body.stem(
      [
        [s * 0.475, 0.814, 0.697, 0.051],
        [s * 0.561, 1.04, 0.552, 0.031],
        [s * 0.614, 1.11, 0.329, 0],
      ],
      [C.horn, C.ivory]
    );
    // Knobbled molars turn towards one another inside the cheeks.
    const tooth = bug.part('crusher' + hand(s), [s * 0.199, 0.646, 0.76]);
    tooth.addPrism(0, 0, 0, 8, 0.142, 0.178, 0.375, { ...C.root, axis: 'z' });
    tooth.sac(0, 0, 0.191, 0.116, 0.118, 0.073, C.shell, C.nerve, 5);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3,
        x = Math.sin(a),
        y = Math.cos(a);
      tooth.stem(
        [
          [x * 0.128, y * 0.128, -0.166, 0.052],
          [x * 0.156, y * 0.156, 0.071, 0.057],
          [x * 0.181, y * 0.181, 0.203, 0],
        ],
        [C.bone, C.ivory]
      );
    }
  }
  body.scute(0, 0.522, -0.844, 0.334, 0.289, 0.206, heraldry);
  body.sac(0, 0.485, 0.486, 0.493, 0.222, 0.344, C.shell, C.throat, 7);
  const scoop = bug.part('scoop', [0, 0.409, 0.732]);
  // Broad lower jaw curls up at its edges. The radula above it is independent.
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.119,
      lift = x * x * 0.612;
    scoop.stem(
      [
        [x * 0.73, 0, 0, 0.08],
        [x, -0.229 + lift, 0.317, 0.084],
        [x, -0.279 + lift, 0.559, 0.07],
        [x * 1.094, -0.249 + lift, 0.787 - Math.abs(x) * 0.155, 0],
      ],
      [C.seam, C.horn, C.ivory],
      5
    );
  }
  for (const s of sides) {
    scoop.stem(
      [
        [s * 0.359, -0.013, -0.11, 0.092],
        [s * 0.478, -0.03, 0.216, 0.094],
        [s * 0.391, -0.121, 0.487, 0.069],
        [s * 0.297, -0.034, 0.603, 0],
      ],
      [heraldry, C.plate, C.bone],
      5
    );
  }
  return bug.finish([
    [0, 0.136, 1.417],
    [0, 0.787, 0.842],
    [0, 1.234, -0.205],
  ]);
}

export function scarab(ctx: Context) {
  const bug = creature(ctx, 'salvager', 0.92);
  const { body } = bug;
  bug.gait(
    0.423,
    [
      [0.258, 0.333, 0.577, 0.647, 0.426, 0.727, 0.744, 0.112],
      [0.323, 0, 0.653, 0.574, -0.015, 0.828, -0.037, 0.123],
      [0.298, -0.422, 0.562, 0.701, -0.574, 0.706, -0.789, 0.126],
    ],
    true
  );
  body.sac(0, 0.422, -0.115, 0.636, 0.277, 0.922, C.throat, C.seam, 8);
  stomach(bug, true);
  body.scute(0, 0.652, -0.788, 0.486, 0.333, 0.27, heraldry);
  body.scute(0, 0.694, 0.394, 0.53, 0.328, 0.252, C.bone);
  for (const s of sides) {
    // Split, raised wing cases, with veins running from root to tip.
    const cover = bug.part('fin' + hand(s), [s * 0.442, 0.619, 0.277]);
    cover.sac(s * 0.12, 0.201, -0.498, 0.153, 0.288, 0.64, C.plate, heraldry, 7);
    for (let i = 0; i < 3; i++) {
      cover.stem(
        [
          [0, 0, 0, 0.062],
          [s * (0.166 + i * 0.058), 0.424 - i * 0.144, -0.286, 0.05],
          [s * (0.141 + i * 0.048), 0.494 - i * 0.144, -0.618, 0.043],
          [s * 0.111, 0.34 - i * 0.127, -1.164, 0],
        ],
        [C.shell, i === 0 ? C.bone : enamel, C.shell]
      );
    }
    body.sac(s * 0.284, 0.637, 0.598, 0.171, 0.216, 0.225, C.plate, C.shell, 6);
    body.sac(s * 0.322, 0.766, 0.733, 0.081, 0.078, 0.108, C.acid, C.lime, 5);
    const jaw = bug.part('jaw' + hand(s), [s * 0.301, 0.459, 0.563]);
    jaw.stem(
      [
        [0, 0, 0, 0.129],
        [s * 0.157, -0.166, 0.218, 0.146],
        [s * 0.152, -0.228, 0.52, 0.116],
        [-s * 0.016, -0.304, 0.769, 0.071],
        [-s * 0.216, -0.269, 0.794, 0],
      ],
      [C.shell, heraldry, C.bone, C.ivory],
      6
    );
    jaw.thorn(s * 0.116, -0.246, 0.557, 0.085, -s * 0.161, 0.015, 0.011, C.bone);
  }
  const cutter = bug.part('cutter', [0, 0.525, 0.732]);
  cutter.addCylinder(0, 0, 0, 0.153, 0.153, 0.552, 8, { ...C.root, axis: 'x' });
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    cutter.addPrism(0, 0.172 * Math.sin(a), 0.172 * Math.cos(a), 3, 0.067, 0.064, 0.537, {
      ...C.alloy,
      axis: 'x',
      rot: [-a, 0, 0],
    });
  }
  // A hooked nasal horn sweeps loose fragments into the moving rasp.
  const horn = bug.part('crane', [0, 0.854, 0.452]);
  horn.stem(
    [
      [0, -0.123, -0.043, 0.169],
      [0, 0.159, 0.013, 0.171],
      [0, 0.369, 0.244, 0.123],
      [0, 0.389, 0.481, 0.077],
      [0, 0.223, 0.679, 0.065],
      [0, -0.124, 0.785, 0],
    ],
    [C.shell, heraldry, C.plate, C.horn, C.ivory],
    6
  );
  horn.gem(0, 0.321, 0.221, 0.106, 0.313, C.moss, C.acid, C.lime, 0, -0.144);
  for (const s of sides) {
    horn.stem(
      [
        [0, 0.335, 0.552, 0.067],
        [s * 0.125, 0.182, 0.733, 0.053],
        [s * 0.057, -0.041, 0.851, 0],
      ],
      [C.bone, C.ivory]
    );
  }
  return bug.finish([
    [0, 0.17, 1.289],
    [0, 0.724, 0.778],
    [0, 1.253, -0.238],
  ]);
}
