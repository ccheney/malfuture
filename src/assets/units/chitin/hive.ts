import { C, type Context, type V, creature, hand, joint, pollen, sides } from './anatomy.js';

/** Termite queen. A vast pink brood sac drags behind a crowned head. */
export function matriarch(ctx: Context) {
  const bug = creature(ctx, 'mcv', 1.05);
  const { body } = bug;
  bug.gait(0.527, [
    [0.4, 0.57, 0.82, 0.9, 0.7, 1.02, 1.06, 0.155],
    [0.5, 0.18, 0.98, 0.84, 0.2, 1.17, 0.4, 0.16],
    [0.5, -0.26, 0.98, 0.84, -0.34, 1.17, -0.44, 0.16],
    [0.4, -0.7, 0.84, 0.84, -0.86, 1.02, -1.18, 0.155],
  ]);
  body.hull(
    [
      [0, 0.6, 1.0, 0.24, 0.14],
      [0, 0.6, 0.6, 0.56, 0.26, 0.24],
      [0, 0.58, -0.3, 0.78, 0.2, 0.36],
      [0, 0.6, -1.05, 0.6, 0.2, 0.28],
      [0, 0.68, -1.46, 0, 0],
    ],
    { top: C.dusk, side: C.dusk, belly: C.gap },
    10
  );
  const brood = bug.part('core', [0, 0.981, -0.429]);
  brood.orb(0, 0, 0, 0.74, 0.65, 1.02, C.orchid, C.pink, C.gleam, 16);
  // Saddle plates run down the spine, ivory ribs hold the flanks.
  for (const [i, z] of [-1.14, -0.75, -0.33, 0.09].entries()) {
    const k = Math.sqrt(1 - ((z + 0.429) / 1.08) ** 2);
    body.band(0.93, z, 0.79 * k, 0.75 * k, 0.32, C.violet, C.lilac, C.gap, {
      arc: 0.72,
      n: 6,
      roll: 0.07,
      root: C.plum,
    });
    if (i === 3) continue;
    for (const s of sides) {
      body.stem(
        [
          [s * 0.72 * k, 0.52, z + 0.2, 0.12],
          [s * 0.84 * k, 0.92, z + 0.2, 0.095],
          [s * 0.68 * k, 0.98 + 0.4 * k, z + 0.19, 0.07],
          [s * 0.34 * k, 0.98 + 0.63 * k, z + 0.17, 0],
        ],
        [C.bone, C.ivory],
        6
      );
    }
  }
  const crest = bug.part('mast', [0, 1.251, 0.302]);
  crest.orb(0, 0.12, 0.06, 0.17, 0.26, 0.17, C.acid, C.lime, C.gleam, 8);
  for (const s of sides) {
    crest.horn([s * 0.12, -0.02, 0.02], [s * 0.25, 0.3, -0.02], [s * 0.14, 0.62, -0.12], 0.09);
    // The collar fans out behind the head like a crown.
    const crown = bug.part('fin' + hand(s), [s * 0.29, 1.057, 0.548]);
    const ray = (r: number, back = 0): V[] =>
      Array.from({ length: 7 }, (_, i) => {
        const a = 0.1 + i * 0.27,
          k = r * (r > 0.8 && i % 2 ? 0.86 : 1);
        return [s * (Math.sin(a) * k - 0.29), Math.cos(a) * k * 0.95 - 0.1, 0.02 - k * 0.3 - back];
      });
    crown.sheet([ray(0.36), ray(0.6), ray(0.9), ray(1.04)], (i) => [C.plum, C.violet, C.lilac][i], [0, 0.3, 1]);
    crown.sheet([ray(0.36, 0.08), ray(0.9, 0.06), ray(1.04)], (i) => (i ? C.lilac : C.plum), [0, 0.3, -1]);
    crown.settle(0, 0.3);
    body.eye(s * 0.3, 1.12, 1.06, 0.15);
    body.horn([s * 0.26, 0.72, 1.12], [s * 0.46, 0.6, 1.38], [s * 0.18, 0.5, 1.68], 0.14);
  }
  body.carapace(0, 0.86, 0.94, 0.45, 0.38, 0.46, { n: 14, lip: 0.08 });
  body.plates([[0.72, 0.48, 0.62, 0.58, 0.42]], { n: 10, roll: 0.08, arc: 1.6 });
  return bug.finish();
}

/** Floating brood carrier. Honeycomb cells full of eggs ride on a skirted shell. */
export function mother(ctx: Context) {
  const bug = creature(ctx, 'swarmer', 0.84);
  const { body } = bug;
  body.hull(
    [
      [0, 0.38, 0.92, 0.2, 0.12],
      [0, 0.38, 0.6, 0.46, 0.2],
      [0, 0.38, 0, 0.68, 0.24, 0.26],
      [0, 0.38, -0.6, 0.5, 0.2, 0.22],
      [0, 0.38, -0.95, 0, 0],
    ],
    { top: C.dusk, side: C.dusk, belly: C.iris },
    10
  );
  body.carapace(0, 0.36, 0.84, 0.35, 0.3, 0.32, { n: 12, lip: 0.06 });
  const hull = bug.part('turret', [0, 0.572, -0.097]);
  hull.carapace(0, -0.02, 0, 0.72, 0.34, 0.7, { n: 16, lip: 0.08 });
  const nursery = bug.part('core', [0, 0.281, 0], 'turret');
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI) / 3;
    const x = i ? 0.38 * Math.cos(a) : 0,
      z = i ? 0.38 * Math.sin(a) : 0;
    const y = i ? 0.32 : 0.46;
    hull.addPrism(x, y - 0.13, z, 6, 0.185, 0.2, 0.26, { ...C.dusk, capTop: false, capBottom: false });
    hull.rim(x, y + 0.02, z, 0.215, 0.07, 0.07, C.lilac, 6, 0.215, C.lilac);
    hull.addPrism(x, y - 0.06, z, 6, 0.14, 0.12, 0.05, C.throat);
    nursery.orb(x, y - 0.25, z, 0.13, i ? 0.13 : 0.18, 0.13, C.acid, C.lime, C.gleam, 8);
  }
  for (const s of sides) {
    body.eye(s * 0.24, 0.56, 1.0, 0.105);
    body.horn([s * 0.3, 0.34, 0.84], [s * 0.5, 0.3, 1.04], [s * 0.18, 0.28, 1.28], 0.12);
    for (let i = 0; i < 2; i++) {
      const x = s * (0.2 + i * 0.22);
      body.stem(
        [
          [x * 0.8, 0.36, -0.55, 0.09],
          [x * 1.05, 0.2, -0.82, 0.07],
          [x * 1.2, 0.22, -1.1 + i * 0.08, 0],
        ],
        [C.dusk, C.nerve],
        5
      );
    }
    // Hanging skirt plates swing out when the brood launches.
    const pod = bug.part('pod' + hand(s), [s * 0.419, 0.062, 0], 'turret');
    for (let i = 0; i < 3; i++) pod.skirt(s, 0.2 - (i === 1 ? 0 : 0.05), 0.02, 0.4 - i * 0.4, 0.23, 0.44, 0.2, -0.25);
  }
  return bug.finish();
}

/** Tow beetle. Silk winds onto a drum between its wing cases. */
export function graft(ctx: Context) {
  const bug = creature(ctx, 'towrig', 0.84);
  const { body } = bug;
  bug.gait(
    0.399,
    [
      [0.3, 0.34, 0.6, 0.58, 0.32, 0.76, 0.6, 0.12],
      [0.36, 0.02, 0.7, 0.6, -0.06, 0.84, -0.06, 0.125],
      [0.33, -0.32, 0.62, 0.62, -0.46, 0.76, -0.68, 0.12],
    ],
    true
  );
  body.hull(
    [
      [0, 0.46, 0.8, 0, 0],
      [0, 0.48, 0.62, 0.3, 0.18],
      [0, 0.46, 0.2, 0.52, 0.24],
      [0, 0.46, -0.5, 0.48, 0.22],
      [0, 0.5, -0.86, 0.2, 0.12],
    ],
    joint,
    10
  );
  body.plates(
    [
      [0.48, -0.18, 0.54, 0.42, 0.34],
      [0.48, 0.18, 0.6, 0.48, 0.36],
      [0.5, 0.52, 0.42, 0.34, 0.32],
    ],
    { n: 10, roll: 0.07, arc: 1.65 }
  );
  const sacs = bug.part('core', [0, 0.791, -0.144]);
  const drum = bug.part('flywheel', [0, 0.684, -0.619]);
  drum.addPrism(0, 0, 0, 10, 0.222, 0.222, 0.5, { ...C.bone, axis: 'x' });
  for (let i = -1; i <= 1; i++) drum.addCylinder(i * 0.13, 0, 0, 0.25, 0.25, 0.06, 10, { ...C.horn, axis: 'x' });
  for (const s of sides) {
    drum.addPrism(s * 0.27, 0, 0, 7, 0.29, 0.27, 0.07, { ...C.violet, axis: 'x' });
    sacs.orb(s * 0.36, -0.02, -0.06, 0.19, 0.2, 0.3, C.acid, C.lime, C.gleam, 8);
    body.eye(s * 0.22, 0.76, 0.6, 0.1);
    const tool = bug.part('tool' + hand(s), [s * 0.293, 0.508, 0.283]);
    tool.stem(
      [
        [0, 0, 0, 0.12],
        [s * 0.24, -0.02, 0.18, 0.13],
        [s * 0.2, 0, 0.46, 0.08],
        [s * 0.03, 0.08, 0.66, 0],
      ],
      [C.dusk, C.bone, C.ivory],
      6
    );
    tool.thorn(s * 0.22, -0.02, 0.3, 0.06, -s * 0.16, -0.05, 0.26, pollen);
  }
  const hook = bug.part('crane', [0, 0.478, -0.631]);
  hook.stem(
    [
      [0, 0, 0, 0.1],
      [0, 0.082, -0.349, 0.08],
      [0, 0.217, -0.502, 0.12],
      [0, 0.492, -0.481, 0.085],
      [0, 0.608, -0.354, 0],
    ],
    [C.alloy, C.dusk, C.bone, C.ivory],
    6
  );
  body.stem(
    [
      [0, 0.8, 0.4, 0.17],
      [0, 1.05, 0.44, 0.13],
      [0, 1.22, 0.62, 0.08],
      [0, 1.3, 0.84, 0],
    ],
    [C.violet, C.bone, C.ivory],
    6
  );
  return bug.finish();
}
