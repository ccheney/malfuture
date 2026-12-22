import { C, type Context, Cuticle, collar, creature, hand, hide, joint, sides } from './anatomy.js';

/** Harvestman. Four tall legs hold a caged pearl clear of the fight. */
export function synapse(ctx: Context) {
  const bug = creature(ctx, 'empwalker', 0.8);
  const { body } = bug;
  bug.gait(
    0.987,
    [
      [0.2, 0.14, 0.6, 1.24, 0.34, 0.72, 0.6, 0.115],
      [0.2, -0.15, 0.6, 1.24, -0.4, 0.74, -0.66, 0.115],
    ],
    true
  );
  body.hull(
    [
      [0, 0.98, 0.44, 0.08, 0.06],
      [0, 1.0, 0.3, 0.24, 0.14],
      [0, 1.02, 0, 0.36, 0.2, 0.24],
      [0, 1.02, -0.28, 0.28, 0.17],
      [0, 1.04, -0.48, 0, 0],
    ],
    hide,
    10
  );
  for (const s of sides) {
    body.eye(s * 0.14, 1.08, 0.33, 0.09);
    // A nerve bundle dangles between the knees.
    body.stem(
      [
        [s * 0.1, 0.86, -0.02, 0.09],
        [s * 0.17, 0.68, 0.02, 0.06],
        [s * 0.05, 0.4, -0.04, 0],
      ],
      [C.dusk, C.nerve],
      5
    );
  }
  const { head, throat } = bug.head(1.207, -0.041, [0, 0.397, 0.069]);
  head.carapace(0, 0, 0, 0.34, 0.2, 0.34, { n: 12, lip: 0.06 });
  const pearl = bug.part('core', [0, 0.423, -0.004], 'turret');
  pearl.orb(0, 0, 0, 0.26, 0.28, 0.26, C.orchid, C.pink, C.gleam, 12);
  // Four horns curl over the pearl, open along the axis of fire.
  for (const s of sides) {
    for (const dir of sides)
      head.stem(
        [
          [s * 0.18, 0.04, dir * 0.16, 0.11],
          [s * 0.4, 0.26, dir * 0.24, 0.13],
          [s * 0.42, 0.58, dir * 0.22, 0.09],
          [s * 0.15, 0.88, dir * 0.1, 0],
        ],
        [C.violet, C.bone, C.ivory],
        6
      );
    throat.horn([s * 0.08, 0, -0.06], [s * 0.15, 0.03, 0.2], [s * 0.05, 0.02, 0.44], 0.07);
  }
  throat.thorn(0, -0.02, 0.1, 0.075, 0, 0.012, 0.32, C.gleam);
  const halo = bug.part('ring', [0, 0.427, -0.006], 'turret');
  halo.rim(0, 0, 0, 0.36, 0.045, 0.045, C.pink, 14, 0.36, C.nerve);
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    halo.orb(0.34 * Math.cos(a), 0, 0.34 * Math.sin(a), 0.07, 0.07, 0.07, C.orchid, C.gleam, C.gleam, 6);
  }
  return bug.finish();
}

/** Stag beetle. The antlers are the rails of the gun. */
export function maw(ctx: Context) {
  const bug = creature(ctx, 'railgun', 0.88);
  const { body } = bug;
  bug.gait(0.386, [
    [0.36, 0.46, 0.72, 0.66, 0.68, 0.86, 0.98, 0.135],
    [0.44, 0.17, 0.88, 0.62, 0.2, 1.0, 0.38, 0.135],
    [0.44, -0.2, 0.88, 0.62, -0.28, 1.0, -0.46, 0.135],
    [0.36, -0.52, 0.74, 0.64, -0.72, 0.84, -1.0, 0.135],
  ]);
  body.hull(
    [
      [0, 0.48, 0.9, 0.2, 0.12],
      [0, 0.46, 0.55, 0.52, 0.2],
      [0, 0.46, -0.2, 0.66, 0.2, 0.26],
      [0, 0.46, -0.85, 0.46, 0.18, 0.22],
      [0, 0.5, -1.14, 0, 0],
    ],
    joint,
    10
  );
  // Two polished wing cases meet at a dark seam.
  for (const s of sides) {
    body.hull(
      [
        [s * 0.3, 0.5, 0.1, 0.3, 0.3, 0.1],
        [s * 0.33, 0.5, -0.12, 0.35, 0.4, 0.12],
        [s * 0.32, 0.5, -0.5, 0.34, 0.42, 0.12],
        [s * 0.26, 0.5, -0.9, 0.26, 0.3, 0.1],
        [s * 0.12, 0.5, -1.2, 0, 0],
      ],
      { top: C.violet, side: C.lilac, belly: C.gap },
      12
    );
    body.eye(s * 0.32, 0.66, 0.84, 0.115);
    body.horn([s * 0.6, 0.62, 0.36], [s * 0.78, 0.74, 0.34], [s * 0.92, 0.94, 0.16], 0.12);
  }
  body.plates(
    [
      [0.46, 0.32, 0.66, 0.42, 0.42],
      [0.46, 0.66, 0.48, 0.32, 0.34],
    ],
    { n: 10, roll: 0.075, arc: 1.65 }
  );
  const { head, throat } = bug.head(0.775, 0.021, [0, 0.253, 0.279]);
  head.carapace(0, 0.06, -0.16, 0.46, 0.4, 0.5, { n: 14, lip: 0.08 });
  head.orb(0, 0.33, -0.52, 0.2, 0.18, 0.22, C.acid, C.lime, C.gleam, 8);
  for (const s of sides) head.horn([s * 0.28, 0.32, -0.3], [s * 0.42, 0.62, -0.42], [s * 0.34, 0.88, -0.78], 0.14);
  // The bolt lies naked in the channel between the antlers.
  throat.stem(
    [
      [0, 0, -0.2, 0.11],
      [0, 0, 0.3, 0.13],
      [0, 0, 1.0, 0.1],
      [0, 0, 1.5, 0],
    ],
    [C.iris, C.orchid, C.pink],
    8
  );
  for (const s of sides) {
    throat.blade(
      [
        [s * 0.24, 0, -0.32, 0.16, 0.13],
        [s * 0.36, 0, 0.1, 0.19, 0.15],
        [s * 0.4, 0.01, 0.6, 0.15, 0.12],
        [s * 0.35, 0.04, 1.12, 0.12, 0.09],
        [s * 0.14, 0.08, 1.62, 0, 0],
      ],
      [-s, 0, 0],
      C.ivory,
      C.violet
    );
    // Inner tines point at the bolt.
    for (const [z, x] of [
      [0.46, 0.3],
      [0.98, 0.28],
    ])
      throat.thorn(s * x, 0.02, z, 0.1, -s * 0.15, 0.03, 0.16, C.ivory);
    throat.stem(
      [
        [s * 0.36, 0.12, -0.1, 0.05],
        [s * 0.44, 0.13, 0.4, 0.045],
        [s * 0.38, 0.11, 1.05, 0],
      ],
      C.lilac,
      4
    );
  }
  const iris = bug.part('coil', [0, 0, 0.712], 'barrel');
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    iris.stem(
      [
        [0.09 * Math.cos(a), 0.09 * Math.sin(a), -0.24, 0.05],
        [0.12 * Math.cos(a + 0.9), 0.12 * Math.sin(a + 0.9), 0.02, 0.04],
        [0.1 * Math.cos(a + 1.8), 0.1 * Math.sin(a + 1.8), 0.4, 0],
      ],
      [C.pink, C.gleam]
    );
  }
  return bug.finish();
}

/** Centipede. Six overlapping plates with three glowing reactor sacs along the spine. */
export function goreweaver(ctx: Context) {
  const bug = creature(ctx, 'logistics', 0.86);
  const { body } = bug;
  bug.gait(0.516, [
    [0.28, 0.4, 0.6, 0.66, 0.56, 0.72, 0.86, 0.105],
    [0.32, 0, 0.68, 0.76, 0, 0.84, -0.02, 0.11],
    [0.28, -0.42, 0.6, 0.64, -0.6, 0.74, -0.88, 0.105],
  ]);
  body.hull(
    [
      [0, 0.2, -1.02, 0, 0],
      [0, 0.4, -0.75, 0.2, 0.16],
      [0, 0.56, -0.35, 0.32, 0.24],
      [0, 0.6, 0.05, 0.35, 0.26],
      [0, 0.52, 0.45, 0.28, 0.22],
      [0, 0.38, 0.72, 0.14, 0.13],
    ],
    joint,
    8
  );
  const rows: [number, number, number, number, number][] = [];
  for (let i = 0; i < 7; i++) {
    const z = -0.78 + i * 0.24;
    const k = 1 - ((z - 0.02) / 1.25) ** 2;
    rows.push([0.6 * k - 0.1, z, 0.47 * k, 0.4 * k, 0.25]);
  }
  body.plates(rows, { n: 8, roll: 0.055, arc: 1.7 });
  const sacs = bug.part('core', [0, 0.712, 0]);
  for (const z of [-0.45, 0, 0.45]) {
    const y = 0.3 - z * z * 0.7;
    sacs.orb(0, y - 0.06, z * 0.98, 0.17, 0.15, 0.17, C.acid, C.lime, C.gleam, 8);
  }
  body.carapace(0, 0.32, 0.84, 0.28, 0.25, 0.28, { n: 12, lip: 0.05 });
  for (const s of sides) {
    for (const [y, z, w] of [
      [0.5, 0.18, 0.44],
      [0.52, -0.2, 0.45],
      [0.38, -0.62, 0.36],
    ])
      body.horn([s * w, y, z], [s * (w + 0.13), y - 0.06, z - 0.06], [s * (w + 0.16), y - 0.24, z - 0.18], 0.08);
    body.eye(s * 0.18, 0.47, 0.97, 0.09);
    body.horn([s * 0.18, 0.28, 0.98], [s * 0.3, 0.2, 1.12], [s * 0.08, 0.14, 1.26], 0.08);
    body.stem(
      [
        [s * 0.1, 0.54, 0.86, 0.035],
        [s * 0.25, 0.76, 1.0, 0.03],
        [s * 0.42, 0.78, 1.26, 0],
      ],
      [C.dusk, C.lilac],
      4
    );
  }
  return bug.finish();
}

// One antler of the crown, a forked blade with a glowing sac in the fork.
function receptor() {
  const fan = new Cuticle();
  fan.stem(
    [
      [0, 0, 0, 0.2],
      [0, 0.34, 0.12, 0.17],
      [0, 0.68, 0.2, 0.1],
      [0, 1.03, 0.16, 0],
    ],
    [C.dusk, C.violet, C.ivory],
    7
  );
  for (const s of sides)
    fan.stem(
      [
        [0, 0.24, 0.08, 0.13],
        [0.26 * s, 0.46, 0.14, 0.12],
        [0.42 * s, 0.86, 0.16, 0],
      ],
      [C.violet, C.ivory],
      6
    );
  fan.orb(0, 0.5, 0.28, 0.13, 0.17, 0.12, C.acid, C.lime, C.gleam, 8);
  return fan;
}

/** Hive titan. A hill of plates with a three-antlered crown around its living reactor. */
export function sovereign(ctx: Context) {
  const bug = creature(ctx, 'leviathan', 1.28);
  const { body } = bug;
  bug.gait(0.571, [
    [0.52, 0.66, 0.92, 0.98, 0.92, 1.08, 1.26, 0.2],
    [0.66, 0.32, 1.1, 0.92, 0.38, 1.28, 0.56, 0.21],
    [0.7, -0.14, 1.12, 0.92, -0.22, 1.3, -0.38, 0.21],
    [0.54, -0.64, 0.92, 0.94, -0.88, 1.1, -1.14, 0.2],
  ]);
  body.hull(
    [
      [0, 0.55, 1.2, 0.3, 0.16],
      [0, 0.56, 0.7, 0.76, 0.3, 0.26],
      [0, 0.56, -0.1, 0.98, 0.3, 0.38],
      [0, 0.58, -0.9, 0.74, 0.28, 0.3],
      [0, 0.66, -1.42, 0, 0],
    ],
    joint,
    12
  );
  body.plates(
    [
      [0.56, -1.12, 0.68, 0.58, 0.44],
      [0.56, -0.74, 0.88, 0.74, 0.46],
      [0.56, -0.33, 0.99, 0.82, 0.46],
      [0.56, 0.09, 1.02, 0.84, 0.47],
      [0.56, 0.52, 0.94, 0.74, 0.48],
    ],
    { n: 12, roll: 0.09, arc: 1.6 }
  );
  body.carapace(0, 0.6, 1.0, 0.5, 0.42, 0.46, { n: 14, lip: 0.08 });
  for (const s of sides) {
    body.eye(s * 0.27, 0.92, 1.18, 0.14, C.sun, C.gold);
    body.orb(s * 0.44, 0.79, 1.13, 0.08, 0.08, 0.08, C.gold, C.sun, C.sun, 6);
    body.orb(s * 0.12, 0.79, 1.42, 0.065, 0.065, 0.065, C.gold, C.sun, C.sun, 6);
    body.horn([s * 0.36, 0.52, 1.18], [s * 0.6, 0.42, 1.46], [s * 0.2, 0.32, 1.74], 0.16);
    // Flank plates lift to breathe.
    const scales = bug.part('vent' + hand(s), [s * 0.693, 0.941, -0.019]);
    for (let i = 0; i < 3; i++) {
      const z = -0.6 + i * 0.48;
      scales.skirt(s, 0.12, 0.1, z, 0.28, 0.52, 0.22, -0.45, i === 1 ? C.violet : C.dusk);
      if (i === 1) scales.horn([s * 0.24, 0.02, z], [s * 0.46, 0.2, z - 0.06], [s * 0.52, 0.52, z - 0.3], 0.17);
    }
  }
  const fan = receptor();
  const crown = bug.part('core', [0, 1.171, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3 + Math.PI;
    crown.merge(fan, 0.56 * Math.sin(a), 0, 0.56 * Math.cos(a), 0, a);
  }
  crown.orb(0, 0.3, 0, 0.44, 0.3, 0.46, C.nerve, C.pink, C.gleam, 12);
  const sealed = bug.part('sealedCore', [0, 2.1, 0]);
  sealed.orb(0, 0, 0, 0.29, 0.35, 0.29, C.gap, C.dusk, C.lilac, 10);
  sealed.hull(
    [
      [0, 0, -0.06, 0.31, 0.37],
      [0, 0, 0.06, 0.31, 0.37],
    ],
    collar,
    12
  );
  return bug.finish();
}
