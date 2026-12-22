import { C, collar, creature, hand, hide, joint, pollen, sides, type Context } from './anatomy.js';
import { membrane } from './wings.js';

const amber = { top: pollen, side: C.moss, belly: C.gap };

/** Dragonfly. Headlamp eyes, four long blades and a banded boom. */
export function interceptor(ctx: Context) {
  const { body, part, finish } = creature(ctx, 'interceptor', 0.71);
  body.hull(
    [
      [0, 0.47, -0.36, 0.07, 0.07],
      [0, 0.48, -0.16, 0.17, 0.16],
      [0, 0.48, 0.2, 0.22, 0.2],
      [0, 0.46, 0.46, 0.12, 0.12],
      [0, 0.44, 0.6, 0.16, 0.13],
      [0, 0.43, 0.84, 0.1, 0.09],
      [0, 0.41, 0.94, 0, 0],
    ],
    hide,
    10
  );
  body.plates(
    [
      [0.48, -0.14, 0.18, 0.18, 0.24],
      [0.48, 0.14, 0.24, 0.23, 0.28],
    ],
    { n: 8, roll: 0.05, arc: 1.5 }
  );
  const tail = part('rudder', [0, 0.462, -0.204]);
  tail.hull(
    [
      [0, 0, 0.08, 0.1, 0.1],
      [0, 0.05, -0.2, 0.12, 0.12],
      [0, 0.06, -0.24, 0.12, 0.12],
      [0, 0.07, -0.34, 0.115, 0.115],
      [0, 0.08, -0.52, 0.105, 0.105],
      [0, 0.085, -0.62, 0.105, 0.105],
      [0, 0.07, -0.78, 0.1, 0.1],
      [0, 0.06, -0.88, 0.12, 0.12],
      [0, 0.06, -0.98, 0.07, 0.07],
    ],
    [hide, collar, amber, hide, amber, hide, collar, joint],
    8
  );
  for (const s of sides) {
    const x = s * 0.176;
    body.orb(s * 0.15, 0.53, 0.68, 0.155, 0.16, 0.18, C.acid, C.lime, C.gleam, 10);
    body.horn([s * 0.12, 0.33, 0.62], [s * 0.18, 0.25, 0.84], [s * 0.06, 0.24, 1.0], 0.08);
    const upper = part('wing' + hand(s), [x, 0.585, 0.293]);
    const lower = part('hindwing' + hand(s), [x, 0.571, 0.011]);
    membrane(upper, s, 1.18, 0.072, 0.42, 0.4, [0, 0, 0], true);
    membrane(lower, s, 1.08, 0.048, -0.24, 0.5, [0, 0, 0], true);
    tail.horn([s * 0.04, 0.07, -0.9], [s * 0.18, 0.1, -1.0], [s * 0.1, 0.12, -1.18], 0.055);
  }
  return finish();
}

/** Flying scarab. Raised wing cases shelter a passenger egg case with a light strip along the top. */
export function dropship(ctx: Context) {
  const { body, part, finish } = creature(ctx, 'dropship', 1.06);
  body.hull(
    [
      [0, 0.5, 0.86, 0.22, 0.2],
      [0, 0.52, 0.56, 0.4, 0.34],
      [0, 0.5, 0.2, 0.46, 0.34],
      [0, 0.48, -0.3, 0.6, 0.4, 0.42],
      [0, 0.48, -0.8, 0.46, 0.34, 0.34],
      [0, 0.5, -1.16, 0, 0],
    ],
    { top: C.gum, side: C.gum, belly: C.gap },
    12
  );
  // The lit strip sits in a gap between two abdominal plates.
  body.plates(
    [
      [0.5, -0.94, 0.42, 0.38, 0.3],
      [0.5, -0.68, 0.53, 0.43, 0.3],
      [0.5, -0.06, 0.55, 0.46, 0.34],
      [0.5, 0.34, 0.54, 0.47, 0.44],
    ],
    { n: 10, roll: 0.075, arc: 1.55 }
  );
  body.stem(
    [
      [-0.34, 0.86, -0.34, 0.07],
      [0, 0.94, -0.34, 0.09],
      [0.34, 0.86, -0.34, 0.07],
    ],
    C.gap,
    5
  );
  part('payload', [0, 0.982, -0.34]).orb(0, 0, 0, 0.27, 0.06, 0.1, C.acid, C.lime, C.gleam, 8);
  body.carapace(0, 0.44, 0.82, 0.33, 0.3, 0.32, { n: 12, lip: 0.06 });
  body.stem(
    [
      [0, 0.66, 0.8, 0.12],
      [0, 0.84, 1.0, 0.1],
      [0, 0.92, 1.26, 0],
    ],
    [C.bone, C.ivory],
    6
  );
  for (const s of sides) {
    body.eye(0.23 * s, 0.61, 0.97, 0.11, C.sun, C.gold);
    const elytron = part('fin' + hand(s), [0.293 * s, 0.783, 0.133]);
    elytron.hull(
      [
        [s * 0.02, 0, 0.2, 0.05, 0.05],
        [s * 0.16, 0.16, 0, 0.15, 0.13, 0.08],
        [s * 0.32, 0.28, -0.36, 0.23, 0.15, 0.08],
        [s * 0.42, 0.3, -0.8, 0.21, 0.13, 0.07],
        [s * 0.42, 0.22, -1.14, 0.1, 0.07, 0.04],
        [s * 0.4, 0.16, -1.3, 0, 0],
      ],
      { top: C.violet, side: C.lilac, belly: C.gap },
      10
    );
    for (let i = 0; i < 3; i++) {
      const z = 0.231 - i * 0.383;
      body.stem(
        [
          [s * 0.35, 0.5, z, 0.09],
          [s * 0.6, 0.4, z + 0.05, 0.11],
          [s * 0.56, 0.2, z - 0.06, 0.07],
          [s * 0.3, 0.09, z - 0.16, 0],
        ],
        [C.dusk, C.bone, C.ivory],
        5
      );
    }
    const wing = part('wing' + hand(s), [s * 0.358, 0.661, 0.291]);
    membrane(wing, s, 1.05, 0.071, 0.28, 0.62, [0, 0, 0], true);
    membrane(wing, s, 1.142, 0.047, -0.3, 0.74, [0, -0.03, -0.16], false);
  }
  return finish();
}
