/** Convoy raiders. Everything above the leather belt turns together: hunched back, lopsided
 * shoulders, low-slung head and one absurd home-made weapon each. They stand about twenty pixels
 * tall in a match, so each is built from a few big, pale or brightly painted masses. */
import {
  bar,
  block,
  dome,
  hand,
  lathe,
  rig,
  shell,
  sides,
  spike,
  tube,
  weld,
  type Finish,
  type Metal,
  type Paint,
  type Plate,
  type Point,
  type Shop,
} from './garage.js';

type Crew = 'droid' | 'engineer' | 'purge' | 'rocket';

function boots(g: ReturnType<typeof rig>, belt: number, trousers: Plate, leather: Plate, toe: Plate) {
  const { body, p, part } = g;
  block(body, 0, belt - 0.08, -0.005, 0.27, 0.12, 0.2, { top: p.burntIron, side: p.ochre }, { cut: 0.05 });
  for (const s of sides) {
    const foot = part('leg' + hand(s), [s * 0.092, belt, 0]);
    const ankle: Point = [s * 0.04, -belt + 0.13, -0.01];
    bar(foot, [0, 0.01, 0], ankle, 0.15, trousers, 0.16);
    // Moon boots with a steel toecap. The sole is the lowest point at every swing angle.
    shell(
      foot,
      s * 0.045,
      0.19,
      [
        [-0.12, -belt],
        [0.17, -belt],
        [0.215, -belt + 0.05],
        [0.17, -belt + 0.1],
        [0.06, -belt + 0.18],
        [-0.11, -belt + 0.18],
      ],
      { top: leather, side: leather, front: toe, under: p.sootIron },
      0.03
    );
  }
}

/** Barrel chest hung off a bent spine, wider at the shoulders than the hips. */
function trunk(m: Metal, w: number, coat: Finish) {
  shell(
    m,
    0,
    w,
    [
      [-0.13, 0],
      [0.1, -0.005],
      [0.2, 0.13],
      [0.15, 0.25],
      [-0.06, 0.29],
      [-0.18, 0.15],
    ],
    coat,
    0.04,
    -0.3
  );
}

function arm(m: Metal, from: Point, elbow: Point, to: Point, sleeve: Plate, glove: Plate) {
  bar(m, from, elbow, 0.12, sleeve, 0.12);
  bar(m, elbow, to, 0.13, glove, 0.13);
}

/** One great bowl of a shoulder beaten over an oil drum, with a contrasting rim and bone horns. */
function pauldron(m: Metal, p: Paint, s: number, r: number, paint: Plate, trim: Plate, horns: number) {
  weld(m, [s * 0.16, 0.2, 0.0], [0, 0, -s * 0.3], (q) => {
    dome(q, [0, 0, 0], [r, r * 0.95, r * 1.12], [trim, paint], { n: 12, rings: 4, low: -0.28 });
    for (let i = 0; i < horns; i++) {
      const z = 0.07 - i * 0.13;
      spike(q, [s * r * 0.2, r * 0.7, z], [s * r * 0.3, r * 1.72, z * 1.5], 0.06, p.chalkStencil);
    }
  });
}

/** A cut-down oil drum with a bone hockey mask and a mohawk sawn from sheet. */
function skullMask(m: Metal, p: Paint) {
  block(
    m,
    0,
    0.18,
    0.15,
    0.19,
    0.18,
    0.18,
    { top: p.rustPlate, side: p.rustPlate, front: p.chalkStencil },
    { cut: 0.04, bevel: 0.04, taper: 0.94 }
  );
  m.addBox(0, 0.275, 0.241, 0.15, 0.045, 0.016, p.dieselEmber);
  shell(
    m,
    0,
    0.055,
    [
      [0.24, 0.33],
      [0.2, 0.46],
      [0.1, 0.47],
      [0.0, 0.4],
      [0.04, 0.33],
    ],
    p.ochre
  );
}

/** The loader's welding hood under a wide tin brim. */
function bucketHead(m: Metal, p: Paint) {
  block(m, 0, 0.18, 0.14, 0.18, 0.2, 0.18, p.zinc, { cut: 0.045, taper: 0.86, bevel: 0.04 });
  m.addBox(0, 0.28, 0.228, 0.13, 0.05, 0.016, p.arcCyan);
}

/** Hard hat with a wide brim and a brow lamp. */
function hardHat(m: Metal, p: Paint) {
  block(m, 0, 0.18, 0.13, 0.16, 0.13, 0.16, { top: p.scrapIron, side: p.primer }, { cut: 0.035 });
  m.addBox(0, 0.262, 0.212, 0.135, 0.044, 0.02, p.arcCyan);
  lathe(
    m,
    [0, 0.295, 0.14],
    [0, 1, -0.06],
    [
      [0, 0.1],
      [0, 0.155],
      [0.03, 0.15],
      [0.03, 0.1],
    ],
    12,
    [p.primer, p.chalkStencil, p.chalkStencil]
  );
  dome(m, [0, 0.31, 0.13], [0.125, 0.12, 0.135], p.chalkStencil, { n: 12 });
  block(m, 0, 0.32, 0.255, 0.08, 0.06, 0.04, p.weldArc);
}

/** A sealed diver's bell with one great lamp-green porthole. */
function divingBell(m: Metal, p: Paint) {
  dome(m, [0, 0.27, 0.13], [0.145, 0.145, 0.145], [p.weldedBrass, p.ochre], { n: 12, rings: 4, low: -0.6 });
  lathe(
    m,
    [0, 0.285, 0.22],
    [0, 0.12, 1],
    [
      [0, 0.088],
      [0.07, 0.088],
      [0.05, 0.062],
      [0.06, 0],
    ],
    10,
    [p.zinc, p.zinc, p.vitrixSlag]
  );
}

/** Scrap cannon: a gearbox with a drainpipe through it and a paint-tin magazine. */
function scrapCannon(m: Metal, p: Paint) {
  shell(
    m,
    0,
    0.15,
    [
      [-0.16, -0.06],
      [0.18, -0.07],
      [0.22, 0.03],
      [0.12, 0.1],
      [-0.14, 0.09],
    ],
    { top: p.ochre, side: p.ochre, under: p.sootIron },
    0.03
  );
  lathe(
    m,
    [0, 0.01, 0.17],
    [0, 0, 1],
    [
      [0, 0.065],
      [0.13, 0.062],
      [0.14, 0.1],
      [0.29, 0.115],
      [0.29, 0.075],
      [0.17, 0.05],
      [0.17, 0],
    ],
    10,
    [p.zinc, p.zinc, p.chalkStencil, p.chalkStencil, p.sootIron, p.sootIron]
  );
  lathe(
    m,
    [0.05, -0.035, 0.03],
    [1, 0, 0],
    [
      [0, 0.1],
      [0.11, 0.1],
      [0.11, 0],
    ],
    10,
    [p.rustPlate, p.zinc]
  );
}

/** One rocket, far too big for the man under it, on a rail with a blast shield. */
function harpoonRocket(m: Metal, p: Paint) {
  lathe(
    m,
    [0, 0.07, -0.36],
    [0, 0, 1],
    [
      [0.04, 0],
      [0, 0.08],
      [0.08, 0.105],
      [0.2, 0.115],
      [0.33, 0.115],
      [0.45, 0.115],
      [0.48, 0.155],
      [0.54, 0.15],
      [0.72, 0],
    ],
    12,
    [p.dieselEmber, p.zinc, p.chalkStencil, p.rustOrange, p.chalkStencil, p.ochre, p.ochre, p.ochre]
  );
  for (let i = 0; i < 4; i++)
    weld(m, [0, 0.07, -0.24], [0, 0, (i + 0.5) * (Math.PI / 2)], (q) =>
      shell(
        q,
        0,
        0.03,
        [
          [-0.1, 0.07],
          [0.15, 0.08],
          [0.0, 0.225],
          [-0.14, 0.225],
        ],
        p.rustOrange
      )
    );
  m.addBox(0, -0.055, 0.0, 0.1, 0.06, 0.5, p.scrapIron);
  weld(m, [0.12, -0.06, 0.14], [0, 0.1, 0], (q) => block(q, 0, 0, 0, 0.12, 0.2, 0.04, p.rustPlate, { bevel: 0.025 }));
}

/** Crop-duster lance: a brass boiler that ends in a trumpet. */
function sprayer(m: Metal, p: Paint) {
  lathe(
    m,
    [0, 0, -0.13],
    [0, 0, 1],
    [
      [0, 0],
      [0, 0.08],
      [0.05, 0.1],
      [0.22, 0.1],
      [0.27, 0.055],
      [0.35, 0.055],
      [0.56, 0.165],
      [0.56, 0.13],
      [0.39, 0.045],
      [0.39, 0],
    ],
    12,
    [p.zinc, p.zinc, p.rustOrange, p.zinc, p.chalkStencil, p.ochre, p.chalkStencil, p.vitrixSlag, p.vitrixSlag]
  );
}

/** Open-ended spanner as long as its owner's leg. */
function spanner(m: Metal, p: Paint) {
  bar(m, [0, -0.15, 0.11], [0, 0.19, 0.24], 0.075, p.zinc, 0.08);
  weld(m, [0, 0.22, 0.25], [-1.15, 0, 0], (q) => {
    block(q, 0, -0.045, 0, 0.21, 0.09, 0.09, p.chalkStencil, { bevel: 0.025, floor: true });
    for (const s of sides) block(q, s * 0.075, 0.03, 0, 0.065, 0.12, 0.085, p.chalkStencil, { taper: 0.7 });
  });
}

function torch(m: Metal, p: Paint) {
  block(m, 0, -0.12, 0.18, 0.14, 0.14, 0.18, p.ochre, { bevel: 0.035, floor: true });
  lathe(
    m,
    [0, -0.05, 0.26],
    [0, 0, 1],
    [
      [0, 0.062],
      [0.05, 0.055],
      [0.05, 0.05],
      [0.15, 0],
    ],
    8,
    [p.zinc, p.zinc, p.arcCyan]
  );
}

function crew(shop: Shop, type: Crew) {
  const g = rig(shop),
    { part, p } = g;
  const tech = type === 'engineer';
  const belt = tech ? 0.31 : 0.35;
  boots(
    g,
    belt,
    { droid: p.scrapIron, rocket: p.rustPlate, engineer: p.tarpCanvas, purge: p.ochre }[type],
    { droid: p.rustPlate, rocket: p.zinc, engineer: p.rustPlate, purge: p.rustPlate }[type],
    p.chalkStencil
  );
  const m = part(tech ? 'torso' : 'turret', [0, belt, 0]);

  if (type === 'droid') {
    trunk(m, 0.35, { top: p.zinc, side: p.rustPlate, under: p.burntIron });
    dome(m, [0.03, 0.14, -0.09], [0.2, 0.2, 0.17], p.zinc, { n: 10 });
    skullMask(m, p);
    pauldron(m, p, -1, 0.175, p.rustOrange, p.ochre, 2);
    // The gun arm gets half a road sign instead.
    weld(m, [0.19, 0.215, 0.0], [0, 0, -0.42], (q) =>
      block(q, 0, 0, 0, 0.18, 0.08, 0.28, p.rustOrange, { cut: 0.07, bevel: 0.03, floor: true })
    );
    stack(m, p, -0.02);
    arm(m, [0.17, 0.17, 0.0], [0.2, 0.06, 0.04], [0.14, 0.1, 0.15], p.rustPlate, p.zinc);
    arm(m, [-0.21, 0.15, 0.03], [-0.2, 0.05, 0.12], [0.05, 0.1, 0.28], p.rustPlate, p.zinc);
    scrapCannon(part('barrel', [0.123, 0.155, 0.153], 'turret'), p);
  } else if (type === 'rocket') {
    trunk(m, 0.33, { top: p.rustOrange, side: p.rustOrange, under: p.burntIron });
    bucketHead(m, p);
    pauldron(m, p, -1, 0.16, p.rustPlate, p.zinc, 0);
    arm(m, [0.18, 0.17, 0.02], [0.23, 0.08, 0.08], [0.19, 0.24, 0.14], p.rustPlate, p.zinc);
    arm(m, [-0.19, 0.17, 0.03], [-0.17, 0.1, 0.17], [0.1, 0.24, 0.26], p.rustPlate, p.zinc);
    // Two spare warheads ride in a crate on his back.
    block(m, -0.07, 0.02, -0.2, 0.26, 0.22, 0.15, p.ochre, { bevel: 0.035, floor: true });
    for (const x of [-0.135, -0.015])
      lathe(
        m,
        [x, 0.22, -0.2],
        [0, 1, -0.16],
        [
          [0, 0.052],
          [0.08, 0.052],
          [0.22, 0],
        ],
        8,
        [p.chalkStencil, p.warningRed]
      );
    harpoonRocket(part('barrel', [0.18, 0.32, 0.112], 'turret'), p);
  } else if (type === 'engineer') {
    trunk(m, 0.31, { top: p.rustOrange, side: p.rustOrange, front: p.ochre, under: p.burntIron });
    hardHat(m, p);
    // Tool chest taller than he is, with a warning lamp on a bent pole.
    block(
      m,
      0,
      0.01,
      -0.2,
      0.37,
      0.33,
      0.18,
      { top: p.ochre, side: p.rustOrange },
      { cut: 0.05, bevel: 0.05, floor: true }
    );
    block(m, 0, 0.13, -0.2, 0.385, 0.06, 0.195, p.chalkStencil, { cut: 0.055 });
    bar(m, [0.12, 0.3, -0.21], [0.13, 0.52, -0.19], 0.045, p.zinc);
    block(m, 0.13, 0.5, -0.19, 0.09, 0.08, 0.09, p.strobeAmber);
    for (const s of sides) {
      const arm2 = part('tool' + hand(s), [s * 0.166, 0.194, 0.037], 'torso');
      dome(arm2, [s * 0.025, -0.03, 0], [0.095, 0.1, 0.11], s < 0 ? p.zinc : p.ochre, { n: 8 });
      bar(arm2, [0, 0, 0], [s * 0.05, -0.12, 0.05], 0.11, p.tarpCanvas);
      bar(arm2, [s * 0.05, -0.12, 0.05], [0, -0.085, 0.18], 0.12, p.rustPlate);
      if (s < 0) spanner(arm2, p);
      else torch(arm2, p);
    }
  } else {
    trunk(m, 0.38, { top: p.ochre, side: p.ochre, under: p.burntIron });
    divingBell(m, p);
    // Pressure drums stand higher than the helmet.
    for (const s of sides) {
      lathe(
        m,
        [s * 0.125, -0.02, -0.22],
        [0, 1, 0],
        [
          [0, 0.1],
          [0.03, 0.12],
          [0.16, 0.12],
          [0.23, 0.12],
          [0.33, 0.12],
          [0.33, 0.12],
        ],
        10,
        [p.primer, p.rustOrange, p.vitrixSlag, p.rustOrange]
      );
      dome(m, [s * 0.125, 0.31, -0.22], [0.12, 0.09, 0.12], p.zinc, { n: 10 });
      weld(m, [s * 0.175, 0.19, 0.02], [0, 0, -s * 0.36], (q) =>
        dome(q, [0, 0.01, 0], [0.12, 0.125, 0.16], s < 0 ? p.rustOrange : p.zinc, { n: 10, low: -0.2 })
      );
    }
    tube(
      m,
      [
        [0.2, 0.28, -0.2],
        [0.255, 0.23, -0.08],
        [0.25, 0.1, 0.08],
        [0.18, 0.14, 0.12],
      ],
      0.032,
      p.warningRed,
      5
    );
    arm(m, [0.19, 0.16, 0.02], [0.215, 0.05, 0.05], [0.17, 0.1, 0.15], p.ochre, p.rustPlate);
    arm(m, [-0.19, 0.16, 0.03], [-0.19, 0.05, 0.13], [0.05, 0.11, 0.28], p.ochre, p.rustPlate);
    sprayer(part('barrel', [0.123, 0.175, 0.153], 'turret'), p);
  }
  return g.finish(type, tech ? 0.38 : type === 'droid' ? 0.36 : 0.42);
}

/** Short chimney off the droid's back boiler. */
function stack(m: Metal, p: Paint, x: number) {
  lathe(
    m,
    [x, 0.28, -0.16],
    [-0.1, 1, -0.4],
    [
      [0, 0.045],
      [0.12, 0.045],
      [0.13, 0.065],
      [0.2, 0.065],
      [0.17, 0],
    ],
    8,
    [p.rustPlate, p.ochre, p.ochre, p.dieselEmber]
  );
}

export function buildCrew(shop: Shop) {
  return {
    droid: crew(shop, 'droid'),
    rocket: crew(shop, 'rocket'),
    engineer: crew(shop, 'engineer'),
    purge: crew(shop, 'purge'),
  };
}
