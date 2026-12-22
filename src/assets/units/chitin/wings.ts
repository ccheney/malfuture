import { C, type Context, type Cuticle, type V, collar, creature, hand, hide, pollen, sides } from './anatomy.js';

// Outline of one wing: distance along the span, then the front and back edges across the chord.
const OUTLINE = [
  [0, 0, 0.16],
  [0.26, -0.13, 0.52],
  [0.52, -0.17, 0.7],
  [0.78, -0.13, 0.6],
  [0.94, 0, 0.42],
  [1, 0.16, 0.24],
];

// Smooth cambered pane behind a stiff leading spar. Span and sweep share a local frame so the veins
// follow even the folded locust wing.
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
  const row = (v: (front: number, back: number) => number, y: number) =>
    OUTLINE.map(([u, front, back]) => point(u, v(front, back), y * Math.sin(Math.PI * Math.min(1, u + 0.14))));
  const front = row((f) => f, 0.03),
    crest = row((f, b) => f * 0.55 + b * 0.45, 0.13),
    rear = row((_, b) => b, -0.05);
  const pane = bright ? [C.pink, C.orchid] : [C.violet, C.dusk];
  const from = wing.vertexCount;
  for (let i = 1; i < front.length; i++) {
    wing.addQuad(front[i - 1], front[i], crest[i], crest[i - 1], pane[0], [0, 1, 0]);
    wing.addQuad(crest[i - 1], crest[i], rear[i], rear[i - 1], pane[1], [0, 1, 0]);
  }
  wing.soften(from);
  const spar = [0.075, 0.068, 0.055, 0.04, 0.03, 0];
  wing.stem(
    front.map((p, i) => [...p, spar[i] * Math.min(1, chord * 2)]),
    [C.violet, C.lilac, C.lilac, C.ivory],
    5
  );
  // Two dark veins fan out from the shoulder.
  for (const [mid, end] of [
    [crest[2], rear[3]],
    [crest[1], rear[2]],
  ])
    wing.stem(
      [
        [...front[0], 0.03],
        [mid[0], mid[1] + 0.012, mid[2], 0.026],
        [...end, 0],
      ],
      C.gap,
      4
    );
}

/** Locust. Folded jumping legs rise higher than the back. */
export function locust(ctx: Context) {
  const bug = creature(ctx, 'scout', 0.62);
  const { body } = bug;
  body.hull(
    [
      [0, 0.32, -1.02, 0, 0],
      [0, 0.4, -0.7, 0.12, 0.1],
      [0, 0.42, -0.3, 0.2, 0.16],
      [0, 0.42, 0.1, 0.23, 0.18],
      [0, 0.42, 0.4, 0.17, 0.15],
      [0, 0.44, 0.52, 0.1, 0.1],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    8
  );
  body.plates(
    [
      [0.42, -0.68, 0.16, 0.15, 0.22],
      [0.43, -0.46, 0.21, 0.19, 0.24],
      [0.43, 0.24, 0.25, 0.25, 0.42],
    ],
    { n: 8, roll: 0.055 }
  );
  for (const s of sides) {
    const wing = bug.part('wing' + hand(s), [s * 0.148, 0.586, 0.161]);
    membrane(wing, s, 0.24, 0.12, -1.04, 0.34, [0, 0, 0], true);
    // The great hind thighs.
    body.stem(
      [
        [s * 0.17, 0.4, 0.02, 0.09],
        [s * 0.46, 0.66, -0.2, 0.17],
        [s * 0.68, 0.94, -0.56, 0.08],
      ],
      [C.plum, C.violet],
      7
    );
    body.stem(
      [
        [s * 0.68, 1.04, -0.59, 0],
        [s * 0.69, 0.92, -0.61, 0.095],
        [s * 0.7, 0.44, -0.62, 0.075],
        [s * 0.66, 0.11, -0.32, 0],
      ],
      [C.gap, C.lilac, C.ivory],
      5
    );
    for (let i = 0; i < 2; i++) {
      const z = 0.32 - i * 0.22;
      body.stem(
        [
          [s * 0.15, 0.37, z, 0.06],
          [s * (0.38 + i * 0.05), 0.4, z + 0.1, 0.07],
          [s * (0.46 + i * 0.06), 0.12, z + 0.12, 0],
        ],
        [C.dusk, C.bone],
        5
      );
    }
  }
  const { head, throat } = bug.head(0.436, 0.436, [0, -0.023, 0.126]);
  head.carapace(0, 0, 0.05, 0.2, 0.17, 0.24, { n: 10, lip: 0.04 });
  for (const s of sides) {
    head.eye(s * 0.15, 0.1, 0.12, 0.09);
    head.stem(
      [
        [s * 0.07, 0.14, 0.1, 0.028],
        [s * 0.2, 0.36, 0.16, 0.026],
        [s * 0.32, 0.38, 0.42, 0],
      ],
      [C.dusk, C.lilac],
      4
    );
    throat.horn([s * 0.09, -0.03, 0.08], [s * 0.14, -0.05, 0.25], [s * 0.05, -0.05, 0.42], 0.055);
  }
  throat.stem(
    [
      [0, 0, 0, 0.1],
      [0, 0, 0.2, 0.09],
      [0, 0, 0.46, 0],
    ],
    [C.dusk, C.lime],
    6
  );
  return bug.finish();
}

/** Wasp. Wide shoulders, no waist, and a striped abdomen that ends in the gun. */
export function wasp(ctx: Context) {
  const bug = creature(ctx, 'gunship', 0.78);
  const { body } = bug;
  body.hull(
    [
      [0, 0.56, -0.24, 0.07, 0.07],
      [0, 0.56, -0.08, 0.2, 0.16],
      [0, 0.56, 0.14, 0.27, 0.22],
      [0, 0.54, 0.34, 0.15, 0.14],
      [0, 0.52, 0.42, 0.09, 0.09],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    10
  );
  body.plates([[0.54, 0.12, 0.29, 0.29, 0.38]], { n: 10, roll: 0.06 });
  // A pinched waist gives way to warning bands along the pendent abdomen.
  const sting = bug.part('mast', [0, 0.54, -0.144]);
  sting.stem(
    [
      [0, 0.01, -0.02, 0.075],
      [0, -0.01, -0.16, 0.07],
      [0, -0.04, -0.27, 0.19],
      [0, -0.07, -0.37, 0.25],
      [0, -0.12, -0.5, 0.265],
      [0, -0.17, -0.62, 0.24],
      [0, -0.23, -0.74, 0.19],
      [0, -0.28, -0.82, 0.11],
      [0, -0.44, -1.0, 0],
    ],
    [C.gap, C.violet, pollen, C.gap, pollen, C.violet, C.gap, C.ivory],
    10
  );
  for (const s of sides) {
    const wing = bug.part('wing' + hand(s), [s * 0.155, 0.648, 0.125]);
    membrane(wing, s, 1.04, 0.207, 0.24, 0.4, [0, 0, 0], true);
    membrane(wing, s, 0.86, 0.155, -0.42, 0.42, [0, -0.02, -0.08], true);
    for (let i = 0; i < 3; i++) {
      const z = 0.27 - i * 0.16;
      body.stem(
        [
          [s * 0.13, 0.46, z, 0.06],
          [s * (0.34 + i * 0.03), 0.38, z + 0.05, 0.075],
          [s * (0.32 + i * 0.05), 0.12, z - 0.2, 0],
        ],
        [C.dusk, C.bone],
        5
      );
    }
  }
  const { head, throat } = bug.head(0.473, 0.326, [0, -0.082, 0.164]);
  head.hull(
    [
      [0, 0.08, 0.02, 0.09, 0.08],
      [0, 0.08, 0.12, 0.23, 0.17, 0.15],
      [0, 0.05, 0.24, 0.2, 0.14, 0.14],
      [0, 0, 0.36, 0, 0],
    ],
    hide,
    10
  );
  for (const s of sides) {
    head.eye(s * 0.18, 0.13, 0.2, 0.12);
    head.stem(
      [
        [s * 0.07, 0.2, 0.22, 0.03],
        [s * 0.2, 0.36, 0.34, 0.028],
        [s * 0.34, 0.3, 0.58, 0],
      ],
      [C.dusk, C.lilac],
      4
    );
    throat.horn([s * 0.1, 0, -0.04], [s * 0.23, -0.03, 0.2], [s * 0.07, -0.04, 0.42], 0.085);
  }
  return bug.finish();
}

/** Pond skater. Four broad floats around a slim hull. */
export function strider(ctx: Context) {
  const bug = creature(ctx, 'skimmer', 0.76);
  const { body } = bug;
  body.hull(
    [
      [0, 0.4, -0.9, 0, 0],
      [0, 0.42, -0.5, 0.16, 0.13],
      [0, 0.4, 0, 0.24, 0.17],
      [0, 0.36, 0.42, 0.16, 0.13],
      [0, 0.3, 0.66, 0, 0],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    8
  );
  body.plates(
    [
      [0.4, -0.56, 0.18, 0.18, 0.24],
      [0.4, -0.32, 0.23, 0.22, 0.26],
      [0.39, -0.06, 0.27, 0.25, 0.28],
    ],
    { n: 8, roll: 0.05 }
  );
  for (const s of sides) {
    const leg = bug.part('fin' + hand(s), [s * 0.146, 0.367, 0.013]);
    for (const dir of sides) {
      const x = s * (dir > 0 ? 0.504 : 0.602),
        z = dir * 0.383;
      leg.stem(
        [
          [0, 0, z * 0.24, 0.07],
          [x * 0.55, 0.14, z * 0.5, 0.1],
          [x, -0.05, z, 0.06],
        ],
        [C.dusk, C.lilac],
        6
      );
      leg.hull(
        [
          [x, -0.08, z - 0.33, 0, 0],
          [x, -0.09, z - 0.12, 0.1, 0.07],
          [x, -0.09, z + 0.1, 0.09, 0.07],
          [x, -0.04, z + 0.3, 0, 0],
        ],
        [hide, hide, collar],
        6
      );
    }
  }
  const { head, throat } = bug.head(0.473, 0.197, [0, 0.051, 0.159]);
  head.carapace(0, 0.02, 0.06, 0.24, 0.2, 0.26, { n: 10, lip: 0.05 });
  for (const s of sides) {
    head.eye(s * 0.15, 0.17, 0.18, 0.08, C.sun, C.gold);
    throat.stem(
      [
        [s * 0.2, 0, -0.14, 0.1],
        [s * 0.25, 0, 0.24, 0.1],
        [s * 0.27, -0.03, 0.48, 0.06],
        [s * 0.24, -0.06, 0.77, 0],
      ],
      [C.violet, C.bone, C.lime],
      6
    );
  }
  return bug.finish();
}
