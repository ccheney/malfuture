import { C, type Context, Cuticle, creature, collar, hand, hide, joint, sides, tusk } from './anatomy.js';

/** Battle crab. The two claws are wider than the turret they shield. */
export function karkinos(ctx: Context) {
  const bug = creature(ctx, 'tank', 0.8);
  const { body } = bug;
  bug.gait(0.405, [
    [0.45, 0.14, 0.82, 0.5, 0.12, 0.99, 0.2, 0.135],
    [0.43, -0.12, 0.81, 0.5, -0.26, 0.96, -0.4, 0.135],
    [0.33, -0.33, 0.6, 0.48, -0.64, 0.69, -0.84, 0.125],
  ]);
  body.hull(
    [
      [0, 0.42, 0.6, 0.18, 0.1],
      [0, 0.42, 0.42, 0.56, 0.14, 0.18],
      [0, 0.42, -0.05, 0.74, 0.14, 0.22],
      [0, 0.42, -0.5, 0.5, 0.14, 0.18],
      [0, 0.45, -0.7, 0, 0],
    ],
    joint,
    8
  );
  body.carapace(0, 0.52, -0.05, 0.86, 0.36, 0.7, { n: 16, lip: 0.075, teeth: 0.07 });
  body.plates(
    [
      [0.42, -0.66, 0.5, 0.32, 0.26],
      [0.42, -0.42, 0.7, 0.43, 0.28],
    ],
    { n: 10, roll: 0.07, arc: 1.5 }
  );
  // Lateral spines, as on a swimming crab.
  for (const s of sides) {
    body.horn([s * 0.74, 0.59, 0.05], [s * 0.93, 0.64, 0.07], [s * 1.1, 0.74, 0.18], 0.13);
    body.stem(
      [
        [s * 0.17, 0.56, 0.5, 0.075],
        [s * 0.23, 0.78, 0.63, 0.06],
      ],
      C.dusk,
      6
    );
    body.eye(s * 0.24, 0.84, 0.64, 0.105);
    // Mouth plates fold together below the eyes.
    body.hull(
      [
        [s * 0.13, 0.42, 0.5, 0.12, 0.14],
        [s * 0.11, 0.38, 0.68, 0.1, 0.13],
        [s * 0.07, 0.34, 0.78, 0, 0],
      ],
      tusk,
      6
    );
    const claw = bug.part('jaw' + hand(s), [s * 0.378, 0.466, 0.296]);
    claw.stem(
      [
        [0, 0, 0, 0.13],
        [s * 0.26, 0.06, -0.02, 0.17],
        [s * 0.41, 0.05, 0.13, 0.12],
      ],
      [C.dusk, C.violet],
      6
    );
    claw.hull(
      [
        [s * 0.4, 0.05, 0.1, 0.1, 0.09],
        [s * 0.42, 0.06, 0.17, 0.2, 0.17],
        [s * 0.42, 0.07, 0.24, 0.23, 0.2],
        [s * 0.4, 0.08, 0.44, 0.29, 0.24, 0.18],
        [s * 0.36, 0.07, 0.66, 0.24, 0.18, 0.15],
        [s * 0.34, 0.06, 0.72, 0.12, 0.09],
      ],
      [joint, collar, hide, hide, joint],
      10
    );
    // The outer finger hooks over the short inner one and leaves a dark notch between them.
    claw.stem(
      [
        [s * 0.49, 0.08, 0.6, 0.14],
        [s * 0.52, 0.08, 0.82, 0.125],
        [s * 0.4, 0.07, 1.01, 0.08],
        [s * 0.2, 0.05, 1.08, 0],
      ],
      [C.bone, C.ivory],
      6
    );
    claw.stem(
      [
        [s * 0.25, 0.05, 0.62, 0.11],
        [s * 0.17, 0.05, 0.78, 0.09],
        [s * 0.2, 0.05, 0.96, 0],
      ],
      [C.bone, C.ivory],
      6
    );
    claw.thorn(s * 0.44, 0.24, 0.36, 0.085, s * 0.09, 0.17, -0.1, C.ivory);
  }
  // A barnacle cannon rides the shell with its acid gland exposed at the rear.
  const { head, throat } = bug.head(0.755, -0.091, [0, 0.161, 0.237]);
  head.carapace(0, 0.04, 0.02, 0.44, 0.32, 0.42, { n: 12, lip: 0.07 });
  head.orb(0, 0.17, -0.42, 0.29, 0.25, 0.27, C.acid, C.lime, C.gleam, 10);
  for (const s of sides) head.horn([s * 0.3, 0.16, -0.16], [s * 0.39, 0.34, -0.36], [s * 0.3, 0.5, -0.62], 0.11);
  throat.hull(
    [
      [0, 0, -0.16, 0.2, 0.2],
      [0, 0.01, 0.16, 0.25, 0.23],
      [0, 0.01, 0.32, 0.2, 0.19],
      [0, 0, 0.35, 0.24, 0.23],
      [0, 0, 0.43, 0.23, 0.22],
      [0, 0, 0.45, 0.17, 0.17],
      [0, 0, 0.83, 0.155, 0.155],
    ],
    [hide, hide, joint, collar, joint, hide],
    10
  );
  throat.lip(0, 0, 1.04, 0.23, C.pink);
  return bug.finish();
}

/** Bombardier beetle. Two raised wing cases frame a boiling acid tank. */
export function belcher(ctx: Context) {
  const bug = creature(ctx, 'flamer', 0.76);
  const { body } = bug;
  bug.gait(0.341, [
    [0.25, 0.31, 0.56, 0.47, 0.42, 0.68, 0.64, 0.11],
    [0.36, 0.01, 0.65, 0.52, -0.02, 0.79, -0.08, 0.115],
    [0.3, -0.34, 0.58, 0.52, -0.46, 0.68, -0.7, 0.115],
  ]);
  body.hull(
    [
      [0, 0.38, 0.5, 0.2, 0.12],
      [0, 0.38, 0.2, 0.42, 0.16],
      [0, 0.38, -0.4, 0.5, 0.18, 0.2],
      [0, 0.42, -0.86, 0.26, 0.14],
      [0, 0.44, -1.0, 0, 0],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    10
  );
  const reservoir = bug.part('core', [0, 0.607, -0.412]);
  reservoir.orb(0, 0.02, -0.02, 0.46, 0.46, 0.55, C.acid, C.lime, C.gleam, 14);
  // Two dark straps hold the tank down.
  for (const z of [-0.2, 0.17]) {
    const r = Math.sqrt(1 - (z / 0.55) ** 2);
    reservoir.stem(
      Array.from({ length: 9 }, (_, i): [number, number, number, number] => {
        const a = -1.7 + i * 0.425;
        return [Math.sin(a) * 0.46 * r, 0.02 + Math.cos(a) * 0.46 * r, z, 0.045];
      }),
      C.gap,
      4
    );
  }
  body.plates([[0.4, -0.88, 0.3, 0.26, 0.26]], { n: 8, arc: 1.6 });
  for (const s of sides) {
    for (let i = 0; i < 3; i++) body.skirt(s, 0.4 - i * 0.02, 0.53, 0.1 - i * 0.29, 0.18, 0.32, 0.13, -0.2);
    // Swept wing cases splay open to vent the swollen sac.
    const valve = bug.part('vent' + hand(s), [s * 0.437, 0.543, -0.225]);
    valve.hull(
      [
        [0, 0.02, 0.24, 0.04, 0.05],
        [s * 0.08, 0.13, 0.08, 0.1, 0.17],
        [s * 0.12, 0.22, -0.2, 0.1, 0.25],
        [s * 0.08, 0.26, -0.5, 0.08, 0.2],
        [-s * 0.03, 0.28, -0.76, 0, 0],
      ],
      { top: C.violet, side: C.violet, belly: C.gap },
      8
    );
    valve.stem(
      [
        [0, 0.07, 0.24, 0.03],
        [s * 0.08, 0.31, 0.06, 0.045],
        [s * 0.12, 0.48, -0.22, 0.05],
        [s * 0.07, 0.47, -0.52, 0.04],
        [-s * 0.03, 0.29, -0.8, 0],
      ],
      C.lilac,
      5
    );
  }
  const { head, throat } = bug.head(0.484, 0.219, [0, 0.045, 0.144]);
  head.carapace(0, 0.07, 0.02, 0.43, 0.29, 0.36, { n: 12, lip: 0.06 });
  for (const s of sides) {
    head.eye(s * 0.26, 0.25, 0.24, 0.1, C.sun, C.gold);
    throat.horn([s * 0.26, -0.07, 0], [s * 0.38, -0.12, 0.34], [s * 0.18, -0.12, 0.74], 0.12);
  }
  throat.hull(
    [
      [0, 0, -0.12, 0.26, 0.24],
      [0, 0, 0.1, 0.29, 0.27],
      [0, 0, 0.17, 0.25, 0.23],
      [0, 0, 0.2, 0.28, 0.26],
      [0, 0, 0.29, 0.27, 0.25],
      [0, 0, 0.31, 0.21, 0.2],
      [0, 0, 0.4, 0.2, 0.19],
    ],
    [hide, hide, joint, collar, joint],
    10
  );
  throat.lip(0, 0, 0.6, 0.28, C.lime, 12);
  return bug.finish();
}

/** Mortar spider. A spore flower on tall legs, the only ground unit that stands on stilts. */
export function arachnid(ctx: Context) {
  const bug = creature(ctx, 'siege', 0.92);
  const { body } = bug;
  bug.gait(0.592, [
    [0.24, 0.3, 0.66, 1.0, 0.6, 0.84, 0.86, 0.11],
    [0.36, 0.1, 0.86, 0.96, 0.24, 1.06, 0.33, 0.11],
    [0.34, -0.16, 0.84, 0.94, -0.3, 1.04, -0.42, 0.11],
    [0.24, -0.36, 0.64, 0.92, -0.64, 0.8, -0.88, 0.11],
  ]);
  body.hull(
    [
      [0, 0.6, 0.72, 0.1, 0.08],
      [0, 0.63, 0.55, 0.27, 0.2, 0.16],
      [0, 0.64, 0.34, 0.2, 0.17],
      [0, 0.66, 0.24, 0.4, 0.24, 0.24],
      [0, 0.66, -0.1, 0.46, 0.26, 0.28],
      [0, 0.68, -0.36, 0.28, 0.2],
      [0, 0.7, -0.44, 0.4, 0.28],
      [0, 0.72, -0.68, 0.44, 0.34],
      [0, 0.72, -0.94, 0.27, 0.22],
      [0, 0.72, -1.05, 0, 0],
    ],
    [hide, hide, joint, hide, hide, joint, hide, hide, hide],
    10
  );
  body.orb(0, 0.96, -0.72, 0.22, 0.16, 0.24, C.acid, C.lime, C.gleam, 8);
  for (const s of sides) {
    body.eye(s * 0.15, 0.76, 0.6, 0.1);
    body.orb(s * 0.25, 0.7, 0.62, 0.055, 0.055, 0.055, C.acid, C.lime, C.lime, 6);
    body.horn([s * 0.1, 0.56, 0.66], [s * 0.15, 0.47, 0.82], [s * 0.05, 0.31, 0.88], 0.075);
  }
  const { head, throat } = bug.head(0.823, -0.095, [0, 0.119, 0.031]);
  head.carapace(0, -0.01, 0, 0.43, 0.25, 0.43, { n: 12, lip: 0.07 });
  // Eight petals peel back from a glowing spore. The stalk tilts up to lob it.
  const flower = new Cuticle();
  flower.hull(
    [
      [0, 0, -0.14, 0.26, 0.26],
      [0, 0, 0.12, 0.33, 0.33],
      [0, 0, 0.36, 0.21, 0.21],
      [0, 0, 0.4, 0.27, 0.27],
      [0, 0, 0.48, 0.27, 0.27],
      [0, 0, 0.68, 0.33, 0.33],
    ],
    [hide, hide, joint, collar, joint],
    10
  );
  flower.lip(0, 0, 0.78, 0.36, C.gold, 12);
  const petal = new Cuticle();
  petal.shield(0.2, 0.52, 0.13, C.violet, C.lilac, C.dusk, 0.035);
  const facing = new Cuticle();
  facing.merge(petal, 0, 0, 0, 0, Math.PI);
  const open = new Cuticle();
  open.merge(facing, 0, 0.27, 0.6, 2.65);
  for (let i = 0; i < 8; i++) flower.hang(open, 0, 0, 0, 0, 0, ((i + 0.5) * Math.PI) / 4);
  flower.orb(0, 0, 0.8, 0.22, 0.22, 0.24, C.acid, C.lime, C.gleam, 10);
  throat.merge(flower, 0, 0.07, 0.05, -0.993, 0, 0);
  return bug.finish();
}
