// The four hatchlings have different locomotion: a sprint, a flat scuttle,
// silk-assisted flight and the spring of a squat, distended toad.
import { C, type Context, collar, creature, hand, hide, joint, sides } from './anatomy.js';

/** Mantis. Ivory scythes longer than the body. */
export function mantis(ctx: Context) {
  const bug = creature(ctx, 'droid', 0.35);
  const { body } = bug;
  bug.gait(0.29, [
    [0.09, 0.03, 0.36, 0.42, 0.06, 0.45, 0.2, 0.062],
    [0.09, -0.13, 0.34, 0.46, -0.34, 0.42, -0.52, 0.066],
  ]);
  body.hull(
    [
      [0, 0.5, -0.72, 0, 0],
      [0, 0.44, -0.55, 0.12, 0.08],
      [0, 0.37, -0.3, 0.17, 0.12],
      [0, 0.33, -0.08, 0.1, 0.09],
      [0, 0.38, 0.06, 0.12, 0.1],
      [0, 0.45, 0.2, 0.085, 0.1],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    8
  );
  body.plates(
    [
      [0.41, -0.53, 0.14, 0.12, 0.2],
      [0.37, -0.36, 0.19, 0.16, 0.2],
      [0.35, -0.18, 0.18, 0.17, 0.2],
    ],
    { n: 6, roll: 0.05, sag: 0.01 }
  );
  body.plates([[0.4, 0.07, 0.15, 0.15, 0.16]], { n: 6, roll: 0.045 });
  for (const s of sides) {
    const arm = bug.part('jaw' + hand(s), [s * 0.08, 0.37, 0.13]);
    arm.stem(
      [
        [0, 0, 0, 0.05],
        [s * 0.17, 0.1, -0.02, 0.085],
        [s * 0.24, 0.29, 0.03, 0.055],
      ],
      [C.dusk, C.violet],
      6
    );
    arm.blade(
      [
        [s * 0.24, 0.33, -0.05, 0.05, 0.035],
        [s * 0.27, 0.34, 0.12, 0.11, 0.055],
        [s * 0.28, 0.23, 0.36, 0.12, 0.05],
        [s * 0.22, 0.03, 0.54, 0.09, 0.035],
        [s * 0.12, -0.24, 0.6, 0, 0],
      ],
      [0, -0.75, -0.65],
      C.ivory,
      C.fang
    );
  }
  const { head, throat } = bug.head(0.48, 0.225, [0, -0.008, 0.106]);
  head.hull(
    [
      [0, 0.03, -0.1, 0.07, 0.06],
      [0, 0.05, 0.0, 0.16, 0.08],
      [0, 0.02, 0.11, 0.1, 0.06],
      [0, -0.02, 0.2, 0, 0],
    ],
    hide,
    8
  );
  for (const s of sides) head.eye(s * 0.14, 0.09, 0.035, 0.08);
  throat.stem(
    [
      [0, 0, -0.04, 0.05],
      [0, -0.01, 0.11, 0.055],
      [0, -0.01, 0.29, 0],
    ],
    [C.gap, C.lime],
    6
  );
  return bug.finish();
}

/** Scorpion. The tail carries the launcher and stands twice as tall as the body. */
export function scorpid(ctx: Context) {
  const bug = creature(ctx, 'rocket', 0.38);
  const { body } = bug;
  bug.gait(0.209, [
    [0.15, 0.11, 0.41, 0.35, 0.13, 0.53, 0.26, 0.055],
    [0.17, -0.02, 0.45, 0.33, -0.06, 0.57, -0.06, 0.055],
    [0.14, -0.15, 0.4, 0.33, -0.25, 0.5, -0.4, 0.055],
  ]);
  body.hull(
    [
      [0, 0.23, 0.4, 0.09, 0.05],
      [0, 0.24, 0.27, 0.19, 0.09],
      [0, 0.25, 0, 0.23, 0.1],
      [0, 0.26, -0.26, 0.17, 0.09],
      [0, 0.28, -0.42, 0, 0],
    ],
    hide,
    8
  );
  body.plates(
    [
      [0.26, -0.27, 0.2, 0.13, 0.18],
      [0.25, -0.1, 0.25, 0.16, 0.18],
      [0.24, 0.08, 0.26, 0.17, 0.19],
    ],
    { n: 6, roll: 0.045 }
  );
  for (const s of sides) {
    body.eye(s * 0.08, 0.33, 0.27, 0.058, C.sun, C.gold);
    const claw = bug.part('jaw' + hand(s), [s * 0.13, 0.23, 0.162]);
    claw.stem(
      [
        [0, 0, 0, 0.055],
        [s * 0.19, 0.03, 0.03, 0.08],
        [s * 0.25, 0.02, 0.15, 0.05],
      ],
      [C.dusk, C.violet],
      6
    );
    claw.hull(
      [
        [s * 0.25, 0.02, 0.12, 0.06, 0.05],
        [s * 0.26, 0.03, 0.18, 0.12, 0.09],
        [s * 0.25, 0.03, 0.3, 0.14, 0.1],
        [s * 0.23, 0.03, 0.39, 0.09, 0.06],
      ],
      [collar, hide, joint],
      8
    );
    claw.stem(
      [
        [s * 0.31, 0.03, 0.34, 0.07],
        [s * 0.32, 0.03, 0.47, 0.055],
        [s * 0.18, 0.03, 0.6, 0],
      ],
      [C.bone, C.ivory],
      5
    );
    claw.stem(
      [
        [s * 0.17, 0.03, 0.35, 0.055],
        [s * 0.13, 0.03, 0.44, 0.04],
        [s * 0.15, 0.03, 0.54, 0],
      ],
      [C.bone, C.ivory],
      5
    );
  }
  // Five beads on a dark cord arch over the back. The gland swivels with the last one.
  const { head, throat } = bug.head(0.315, -0.151, [0, 0.572, 0.289]);
  const cord: [number, number, number][] = [
    [0, -0.02, -0.06],
    [0, 0.07, -0.24],
    [0, 0.25, -0.34],
    [0, 0.45, -0.32],
    [0, 0.61, -0.18],
    [0, 0.66, 0.02],
  ];
  const beads: [number, number, number, number][] = [];
  for (let i = 0; i < 5; i++) {
    const [a, b] = [cord[i], cord[i + 1]];
    const r = 0.15 - i * 0.012;
    for (const [t, k] of [
      [0.05, 0.62],
      [0.42, 1],
      [0.8, 0.96],
    ])
      beads.push([0, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t, r * k]);
  }
  beads.push([0, 0.66, 0.06, 0.07]);
  head.stem(
    beads,
    beads.map((_, i) => (i % 3 === 0 ? C.violet : i % 3 === 1 ? C.lilac : C.gap)),
    8
  );
  throat.orb(0, 0.04, -0.08, 0.155, 0.15, 0.2, C.acid, C.lime, C.gleam, 10);
  throat.horn([0, 0.02, 0.06], [0, 0.02, 0.24], [0, -0.16, 0.38], 0.085);
  return bug.finish();
}

/** Tick. A swollen silk gland under a ladybird's open wing cases. */
export function weaver(ctx: Context) {
  const bug = creature(ctx, 'engineer', 0.38);
  const { body } = bug;
  body.hull(
    [
      [0, 0.48, 0.46, 0, 0],
      [0, 0.5, 0.36, 0.13, 0.1],
      [0, 0.52, 0.22, 0.18, 0.13],
      [0, 0.5, 0.12, 0.13, 0.11],
      [0, 0.48, 0.05, 0.24, 0.13, 0.15],
      [0, 0.48, -0.18, 0.29, 0.14, 0.17],
      [0, 0.5, -0.4, 0.16, 0.1],
      [0, 0.52, -0.48, 0, 0],
    ],
    [hide, hide, joint, joint, { ...hide, top: C.dusk }],
    8
  );
  const heart = bug.part('core', [0, 0.709, -0.106]);
  heart.orb(0, -0.02, -0.03, 0.23, 0.26, 0.28, C.orchid, C.pink, C.gleam, 12);
  for (const s of sides) {
    body.eye(s * 0.12, 0.6, 0.28, 0.075, C.sun, C.gold);
    const wing = bug.part('fin' + hand(s), [s * 0.159, 0.504, 0]);
    wing.hull(
      [
        [s * 0.02, 0.04, 0.14, 0.03, 0.04],
        [s * 0.14, 0.07, 0.02, 0.12, 0.09, 0.05],
        [s * 0.23, 0.08, -0.2, 0.15, 0.1, 0.05],
        [s * 0.23, 0.04, -0.4, 0.1, 0.07, 0.04],
        [s * 0.16, 0, -0.52, 0, 0],
      ],
      { top: C.violet, side: C.lilac, belly: C.gap },
      8
    );
    for (let i = 0; i < 2; i++) {
      const z = 0.02 - i * 0.2;
      body.stem(
        [
          [s * 0.18, 0.42, z, 0.045],
          [s * 0.34, 0.33, z + 0.02, 0.055],
          [s * 0.3, 0.1, z - 0.06, 0],
        ],
        [C.dusk, C.bone],
        5
      );
    }
    const tool = bug.part('tool' + hand(s), [s * 0.124, 0.433, 0.115]);
    tool.stem(
      [
        [0, 0, 0, 0.05],
        [s * 0.17, 0.04, 0.06, 0.085],
        [s * 0.21, -0.03, 0.2, 0.05],
      ],
      [C.dusk, C.violet],
      6
    );
    tool.stem(
      [
        [s * 0.21, -0.03, 0.18, 0.06],
        [s * 0.17, -0.07, 0.3, 0.05],
        [s * 0.03, -0.16, 0.4, 0],
      ],
      [C.bone, C.ivory],
      5
    );
    tool.orb(s * 0.13, -0.03, 0.31, 0.05, 0.05, 0.06, C.acid, C.lime, C.lime, 6);
  }
  return bug.finish();
}

/** Spitting toad-bug. Twin acid bladders and a trumpet for a mouth. */
export function ravager(ctx: Context) {
  const bug = creature(ctx, 'purge', 0.4);
  const { body } = bug;
  bug.gait(0.326, [
    [0.16, 0.15, 0.42, 0.42, 0.2, 0.52, 0.42, 0.085],
    [0.14, -0.13, 0.41, 0.5, -0.18, 0.53, -0.46, 0.1],
  ]);
  body.hull(
    [
      [0, 0.38, 0.4, 0.13, 0.1],
      [0, 0.38, 0.2, 0.25, 0.14, 0.16],
      [0, 0.37, -0.15, 0.31, 0.14, 0.2],
      [0, 0.4, -0.44, 0.2, 0.12],
      [0, 0.42, -0.58, 0, 0],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    8
  );
  body.plates(
    [
      [0.4, -0.47, 0.23, 0.2, 0.2],
      [0.4, 0.13, 0.27, 0.24, 0.22],
    ],
    { n: 7, roll: 0.055 }
  );
  const sacks = bug.part('core', [0, 0.599, -0.239]);
  for (const s of sides) sacks.orb(s * 0.17, 0.02, 0.02, 0.21, 0.26, 0.29, C.acid, C.lime, C.gleam, 10);
  // Backbone running between the bladders.
  body.stem(
    [
      [0, 0.52, 0.12, 0.07],
      [0, 0.74, -0.08, 0.085],
      [0, 0.8, -0.28, 0.08],
      [0, 0.62, -0.5, 0.05],
    ],
    [C.violet, C.violet, C.dusk],
    6
  );
  body.horn([0, 0.77, -0.24], [0, 0.88, -0.32], [0, 0.95, -0.46], 0.06);
  const { head, throat } = bug.head(0.481, 0.181, [0, 0.024, 0.196]);
  head.carapace(0, 0.03, 0.03, 0.24, 0.19, 0.24, { n: 10, lip: 0.045 });
  for (const s of sides) {
    head.eye(s * 0.16, 0.16, 0.14, 0.075, C.sun, C.gold);
    throat.horn([s * 0.12, -0.05, 0.05], [s * 0.19, -0.1, 0.24], [s * 0.1, -0.13, 0.42], 0.055);
  }
  throat.hull(
    [
      [0, 0, -0.14, 0.15, 0.14],
      [0, 0, 0.05, 0.16, 0.14],
      [0, 0, 0.09, 0.12, 0.11],
      [0, 0, 0.11, 0.15, 0.14],
      [0, 0, 0.17, 0.145, 0.135],
      [0, 0, 0.19, 0.105, 0.1],
      [0, 0, 0.36, 0.13, 0.125],
    ],
    [hide, joint, joint, collar, joint, hide],
    8
  );
  throat.lip(0, 0, 0.47, 0.17, C.lime, 10);
  return bug.finish();
}
