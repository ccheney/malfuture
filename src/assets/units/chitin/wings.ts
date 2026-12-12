import { C, type Context, type Cuticle, type V, creature, enamel, hand, heraldry, pollen, sides } from './anatomy.js';

// Build a cambered, scalloped membrane around a stiff leading spar. Span and
// sweep share a local frame so the veins follow even the folded locust wing.
export function membrane(
  wing: Cuticle,
  s: number,
  span: number,
  lift: number,
  sweep: number,
  chord: number,
  origin: V,
  bright: boolean
) {
  const l = Math.hypot(span, sweep);
  const point = (u: number, v: number, y: number): V => [
    origin[0] + s * (span * u + (sweep / l) * chord * v),
    origin[1] + lift * u + chord * y,
    origin[2] + sweep * u - (span / l) * chord * v,
  ];
  const front = bright ? C.orchid : enamel;
  const back = bright ? C.iris : C.plate;
  const edge = [
    [0, 0, 0],
    [0.37, -0.16, 0.18],
    [0.78, -0.17, 0.137],
    [1, 0, 0],
    [0.92, 0.46, -0.07],
    [0.75, 0.512, -0.1],
    [0.672, 0.758, -0.12],
    [0.44, 0.58, -0.158],
    [0.293, 0.648, -0.194],
  ];
  const rim = edge.map(([u, v, h]) => point(u, v, h));
  const ridge = point(0.422, 0.15, 0.213);
  const low = point(0.422, 0.15, -0.12);
  for (let i = 0; i < rim.length; i++) {
    const a = rim[i],
      b = rim[(i + 1) % rim.length];
    wing.addTriangle(
      a,
      b,
      ridge,
      null,
      null,
      null,
      i === 3 ? heraldry : i < 3 ? C.shell : i % 2 ? front : back,
      [0, 1, 0]
    );
    wing.addTriangle(a, b, low, null, null, null, C.plate, [0, -1, 0]);
  }
  wing.stem(
    [
      [...rim[0], 0.059],
      [...rim[1], 0.048],
      [...rim[2], 0.031],
      [...rim[3], 0],
    ],
    [heraldry, C.bone, C.ivory],
    5
  );
  wing.stem(
    [
      [...rim[0], 0.043],
      [...ridge, 0.028],
      [...rim[4], 0],
    ],
    [C.plate, C.bone]
  );
  for (const i of [2, 6, 8])
    wing.stem(
      [
        [...ridge, 0.018],
        [...rim[i], 0],
      ],
      C.shell
    );
  const a = point(0.716, 0.18, 0.077);
  wing.sac(...a, 0.117 * chord, 0.066 * chord, 0.177 * chord, C.moss, pollen, 5);
}

export function locust(ctx: Context) {
  const bug = creature(ctx, 'scout', 0.62);
  const { body } = bug;
  body.stem(
    [
      [0, 0.259, -0.952, 0],
      [0, 0.43, -0.58, 0.122],
      [0, 0.481, -0.135, 0.191],
      [0, 0.39, 0.24, 0.217],
      [0, 0.43, 0.51, 0.147],
    ],
    [C.horn, C.seam, C.plate, C.shell],
    7
  );
  for (let i = 0; i < 4; i++) {
    body.scute(
      0,
      0.582 - i * i * 0.022,
      0.179 - i * 0.237,
      0.258 - i * 0.046,
      0.125 - i * 0.018,
      0.232,
      i === 2 ? pollen : heraldry
    );
  }
  for (const s of sides) {
    const wing = bug.part('wing' + hand(s), [s * 0.148, 0.586, 0.161]);
    membrane(wing, s, 0.66, 0.115, -0.957, 0.409, [0, 0, 0], false);
    // A grasshopper's powerful folded hind legs, held clear of the surface.
    body.stem(
      [
        [s * 0.143, 0.368, -0.023, 0.082],
        [s * 0.291, 0.429, -0.224, 0.138],
        [s * 0.437, 0.377, -0.584, 0.078],
        [s * 0.482, 0.389, -0.743, 0],
      ],
      [C.seam, heraldry, C.bone],
      6
    );
    body.stem(
      [
        [s * 0.434, 0.369, -0.563, 0.063],
        [s * 0.459, 0.201, -0.281, 0.037],
        [s * 0.433, 0.114, 0.041, 0],
      ],
      [C.ivory, C.horn]
    );
    for (let i = 0; i < 2; i++) {
      const z = 0.288 - i * 0.213;
      body.stem(
        [
          [s * 0.123, 0.372, z, 0.061],
          [s * (0.346 + i * 0.061), 0.331, z + 0.127, 0.06],
          [s * (0.4 + i * 0.086), 0.155, z - 0.037, 0.032],
          [s * (0.386 + i * 0.064), 0.121, z - 0.161, 0],
        ],
        [C.horn, C.plate, C.ivory]
      );
    }
  }
  const { head, throat } = bug.head(0.436, 0.436, [0, -0.023, 0.126]);
  head.mask(0.01, 0.04, 0.224, C.lime, false);
  head.antennae(0.131, 0.045, 0.358);
  throat.stem(
    [
      [0, 0, 0, 0.107],
      [0, 0, 0.204, 0.128],
      [0, 0, 0.318, 0.06],
      [0, 0, 0.506, 0],
    ],
    [C.shell, heraldry, C.lime],
    6
  );
  for (const s of sides)
    throat.stem(
      [
        [s * 0.08, 0, 0.071, 0.069],
        [s * 0.105, -0.032, 0.202, 0.057],
        [s * 0.066, 0.012, 0.393, 0],
      ],
      [C.horn, C.ivory]
    );
  return bug.finish();
}

export function wasp(ctx: Context) {
  const bug = creature(ctx, 'gunship', 0.78);
  const { body } = bug;
  body.sac(0, 0.56, 0.093, 0.268, 0.224, 0.375, C.throat, C.plate, 8);
  body.scute(0, 0.659, 0.141, 0.287, 0.18, 0.272, heraldry);
  body.scute(0, 0.665, -0.089, 0.204, 0.137, 0.204, C.bone);
  // A pinched waist gives way to warning bands along the pendent abdomen.
  const sting = bug.part('mast', [0, 0.54, -0.144]);
  sting.stem(
    [
      [0, 0, 0, 0.11],
      [0, -0.027, -0.177, 0.081],
      [0, -0.051, -0.275, 0.181],
      [0, -0.087, -0.38, 0.235],
      [0, -0.139, -0.505, 0.231],
      [0, -0.189, -0.616, 0.161],
      [0, -0.248, -0.713, 0.109],
      [0, -0.379, -0.92, 0],
    ],
    [C.seam, C.shell, pollen, C.plate, C.lime, C.seam, C.ivory],
    8
  );
  for (const s of sides) {
    const wing = bug.part('wing' + hand(s), [s * 0.155, 0.648, 0.125]);
    membrane(wing, s, 1.012, 0.207, 0.271, 0.347, [0, 0, 0], true);
    membrane(wing, s, 0.878, 0.155, -0.413, 0.439, [0, -0.017, -0.063], true);
    body.sac(s * 0.216, 0.679, 0.077, 0.122, 0.11, 0.162, C.shell, heraldry, 6);
    for (let i = 0; i < 3; i++) {
      const z = 0.285 - i * 0.153;
      body.stem(
        [
          [s * 0.121, 0.502, z, 0.06],
          [s * (0.32 + i * 0.039), 0.385, z + 0.043, 0.065],
          [s * (0.328 + i * 0.057), 0.238, z - 0.107, 0.041],
          [s * (0.304 + i * 0.061), 0.173, z - 0.302, 0.024],
          [s * (0.281 + i * 0.048), 0.113, z - 0.277, 0],
        ],
        [C.horn, C.plate, C.shell, C.ivory]
      );
    }
  }
  const { head, throat } = bug.head(0.473, 0.326, [0, -0.082, 0.164]);
  head.mask(0.057, 0.117, 0.246, C.lime);
  head.antennae(0.18, 0.18, 0.322);
  for (const s of sides) {
    head.sac(s * 0.181, 0.093, 0.215, 0.109, 0.123, 0.119, C.moss, pollen, 6);
    throat.stem(
      [
        [s * 0.083, 0, -0.133, 0.099],
        [s * 0.203, -0.025, 0.113, 0.083],
        [s * 0.199, -0.021, 0.221, 0.042],
        [s * 0.15, -0.03, 0.411, 0],
      ],
      [heraldry, C.bone, C.acid],
      6
    );
    throat.thorn(s * 0.19, -0.012, 0.191, 0.053, s * 0.083, 0.039, 0.128, C.ivory);
  }
  return bug.finish();
}

export function strider(ctx: Context) {
  const bug = creature(ctx, 'skimmer', 0.76);
  const { body } = bug;
  body.stem(
    [
      [0, 0.383, -0.881, 0],
      [0, 0.428, -0.463, 0.159],
      [0, 0.39, -0.058, 0.236],
      [0, 0.357, 0.42, 0.167],
      [0, 0.279, 0.648, 0],
    ],
    [C.horn, C.shell, C.plate, C.seam],
    8
  );
  for (let i = 0; i < 3; i++) {
    body.scute(
      0,
      0.491 - i * 0.019,
      -0.115 - i * 0.209,
      0.274 - i * 0.041,
      0.171 - i * 0.02,
      0.233,
      i === 1 ? pollen : heraldry
    );
    body.thorn(0, 0.575 - i * 0.031, -0.183 - i * 0.21, 0.068, 0, 0.107, -0.233, C.bone);
  }
  for (const s of sides) {
    const leg = bug.part('fin' + hand(s), [s * 0.146, 0.367, 0.013]);
    // Flattened water-skating shoes flare on the surface to turn.
    for (const dir of sides) {
      const x = s * (dir > 0 ? 0.504 : 0.602),
        z = dir * 0.383;
      leg.stem(
        [
          [0, 0, z * 0.24, 0.086],
          [x * 0.55, 0.127, z * 0.42, 0.092],
          [x, -0.074, z, 0.068],
          [x * 1.1, -0.13, z * 1.21, 0],
        ],
        [C.shell, C.bone, C.ivory],
        5
      );
      leg.stem(
        [
          [x, -0.113, z - 0.355, 0],
          [x, -0.133, z - 0.096, 0.085],
          [x, -0.094, z + 0.092, 0.079],
          [x, -0.031, z + 0.265, 0],
        ],
        [C.lime, heraldry, C.bone],
        5
      );
      leg.scute(x, -0.067, z - 0.068, 0.108, 0.091, 0.216, heraldry, C.plate, -s * 0.123);
    }
    body.stem(
      [
        [s * 0.152, 0.398, -0.066, 0.057],
        [s * 0.385, 0.333, -0.199, 0.042],
        [s * 0.473, 0.28, -0.486, 0],
      ],
      [C.plate, C.ivory]
    );
  }
  const { head, throat } = bug.head(0.473, 0.197, [0, 0.051, 0.159]);
  head.mask(0.064, 0.091, 0.214, C.gold);
  for (const s of sides) {
    head.scute(s * 0.246, 0.073, 0.025, 0.138, 0.179, 0.317, heraldry, C.plate, -s * 0.28);
    throat.stem(
      [
        [s * 0.202, 0, -0.14, 0.129],
        [s * 0.237, 0, 0.232, 0.114],
        [s * 0.273, -0.032, 0.467, 0.052],
        [s * 0.244, -0.074, 0.769, 0],
      ],
      [enamel, C.ivory, C.lime],
      6
    );
    throat.stem(
      [
        [s * 0.19, 0.063, -0.081, 0.061],
        [s * 0.27, 0.097, 0.246, 0.054],
        [s * 0.319, 0.004, 0.584, 0],
      ],
      [C.shell, C.bone]
    );
  }
  return bug.finish();
}
