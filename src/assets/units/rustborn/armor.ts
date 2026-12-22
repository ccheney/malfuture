import {
  axle,
  bar,
  bigBlock,
  block,
  cab,
  hand,
  lathe,
  pennant,
  rig,
  shell,
  sides,
  spike,
  stack,
  tube,
  weld,
  type Point,
  type Shop,
} from './garage.js';
import { bedroll, bumper, halftrack, lamp, mudguard, patch, plough, tracks } from './chassis.js';

/** Dune buggy: a coffin-nosed racer on drag-strip rear wheels, with a gun too big for it. */
function technical(shop: Shop) {
  const g = rig(shop),
    { p, part, body: m } = g;
  axle(g, 0, 0.4, -0.4, 0.29, 0.22, p.ochre, { n: 12, odd: p.zinc });
  axle(g, 1, 0.4, 0.42, 0.195, 0.15, p.ochre);
  // Coffin nose, open cockpit and a stubby tail.
  shell(
    m,
    0,
    0.52,
    [
      [-0.1, 0.2],
      [0.54, 0.15],
      [0.71, 0.22],
      [0.69, 0.32],
      [0.1, 0.49],
      [-0.1, 0.49],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.sootIron },
    0.07,
    0.1
  );
  shell(
    m,
    0,
    0.5,
    [
      [-0.62, 0.26],
      [-0.46, 0.18],
      [0.0, 0.18],
      [0.0, 0.4],
      [-0.6, 0.4],
    ],
    { top: p.rustPlate, side: p.rustPlate, under: p.sootIron },
    0.05
  );
  // Racing stripe, laid on the slope of the bonnet.
  const slope = (z: number): Point => [0, 0.49 - (z - 0.1) * 0.288 + 0.012, z];
  const [near, far] = [slope(0.16), slope(0.63)];
  m.addQuad(
    [-0.07, near[1], near[2]],
    [0.07, near[1], near[2]],
    [0.07, far[1], far[2]],
    [-0.07, far[1], far[2]],
    p.chalkStencil,
    [0, 1, 0]
  );
  for (const s of sides) {
    lamp(m, p, s * 0.17, 0.41, 0.54, 0.075);
    spike(m, [s * 0.16, 0.24, 0.64], [s * 0.23, 0.31, 0.86], 0.06, p.chalkStencil);
    bar(m, [s * 0.18, 0.21, 0.42], [s * 0.38, 0.195, 0.42], 0.09, p.zinc);
    bar(m, [s * 0.18, 0.28, -0.4], [s * 0.38, 0.29, -0.4], 0.1, p.zinc);
    // One heavy roll hoop, swept back to the tail.
    tube(
      m,
      [
        [s * 0.21, 0.42, 0.16],
        [s * 0.19, 0.7, 0.0],
        [s * 0.23, 0.38, -0.6],
      ],
      0.036,
      p.ochre
    );
  }
  block(m, 0, 0.66, 0.0, 0.46, 0.055, 0.2, p.rustOrange, { bevel: 0.02, floor: true });
  bigBlock(m, p, 0, 0.36, -0.53, 0.44, 0.28);
  m.addCylinder(0, 0.47, -0.303, 0.1, 0.13, 0.24, 8, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.592, -0.303]);
  shell(
    t,
    0,
    0.24,
    [
      [-0.24, 0.02],
      [0.16, 0.01],
      [0.18, 0.15],
      [0.02, 0.25],
      [-0.24, 0.22],
    ],
    { top: p.rustOrange, side: p.rustPlate },
    0.04
  );
  // One road sign for a gun shield.
  weld(t, [-0.19, 0.02, 0.12], [-0.2, 0.24, 0], (q) =>
    block(q, 0, 0, 0, 0.17, 0.27, 0.04, p.chalkStencil, { bevel: 0.03, floor: true })
  );
  lathe(
    part('barrel', [0, 0.122, 0.058], 'turret'),
    [0, 0, -0.04],
    [0, 0, 1],
    [
      [0, 0.075],
      [0.22, 0.07],
      [0.24, 0.05],
      [0.46, 0.05],
      [0.48, 0.09],
      [0.68, 0.1],
      [0.68, 0.06],
      [0.5, 0.04],
      [0.5, 0],
    ],
    10,
    [p.zinc, p.zinc, p.zinc, p.ochre, p.ochre, p.zinc, p.sootIron, p.sootIron]
  );
  pennant(part('mast', [0.22, 0.36, -0.5]), p, 0.5, 0.26);
  return g.finish('scout', 0.65);
}

/** Pit-fighter: a bulldozer hull, a boiler-plate turret worn askew and a mortar for a face. */
function brawler(shop: Shop) {
  const g = rig(shop),
    { p, part, body: m } = g;
  tracks(g, 0.5, -0.02, 0.32, 1.5, 0.43, {
    skirts: [
      [p.rustOrange, p.zinc, p.rustPlate],
      [p.rustPlate, p.rustOrange, p.ochre],
    ],
  });
  shell(
    m,
    0,
    0.74,
    [
      [-0.72, 0.2],
      [0.58, 0.18],
      [0.74, 0.32],
      [0.44, 0.52],
      [-0.7, 0.54],
    ],
    { top: p.rustPlate, side: p.primer, under: p.sootIron },
    0.04
  );
  plough(m, p, 0.72, 0.26, 1.2, 0.34);
  bigBlock(m, p, 0, 0.46, -0.61, 0.54, 0.34);
  for (const s of sides) stack(m, p, s * 0.36, 0.5, -0.66, s < 0 ? 0.42 : 0.31, 0.07, [s * 0.3, 1, -0.2]);
  m.addCylinder(0, 0.555, 0.06, 0.36, 0.38, 0.09, 12, { ...p.sootIron, capBottom: false });
  const t = part('turret', [0, 0.601, 0.084]);
  // Boiler plate with a chamfer wide enough to catch the light from any side.
  shell(
    t,
    0,
    0.88,
    [
      [-0.5, 0.02],
      [0.36, -0.01],
      [0.48, 0.1],
      [0.2, 0.31],
      [-0.42, 0.34],
      [-0.54, 0.16],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.sootIron },
    0.09,
    0.2
  );
  // A bank-vault door welded over one cheek.
  lathe(
    t,
    [0.35, 0.15, 0.0],
    [1, 0.24, 0],
    [
      [0, 0.17],
      [0.09, 0.17],
      [0.11, 0.13],
      [0.09, 0.07],
      [0.12, 0],
    ],
    12,
    [p.ochre, p.ochre, p.rustPlate, p.zinc]
  );
  lathe(
    t,
    [-0.16, 0.31, -0.18],
    [0, 1, 0],
    [
      [0, 0.16],
      [0.07, 0.15],
      [0.09, 0.12],
      [0.09, 0],
    ],
    12,
    [p.zinc, p.zinc, p.zinc]
  );
  patch(t, 0.15, 0.328, -0.12, 0.2, 0.34, p.chalkStencil, 0.12);
  for (const s of sides) {
    const vent = part('vent' + hand(s), [s * 0.29, 0.17, -0.27], 'turret');
    block(vent, s * 0.12, -0.09, 0, 0.15, 0.2, 0.32, s < 0 ? p.zinc : p.rustPlate, { bevel: 0.045, floor: true });
    spike(t, [s * 0.26, 0.13, 0.32], [s * 0.4, 0.24, 0.66], 0.09, p.chalkStencil);
  }
  lathe(
    part('barrel', [0, 0.102, 0.22], 'turret'),
    [0, 0.01, 0],
    [0, 0, 1],
    [
      [0, 0.19],
      [0.2, 0.18],
      [0.24, 0.13],
      [0.46, 0.125],
      [0.5, 0.18],
      [0.72, 0.195],
      [0.94, 0.205],
      [0.98, 0.18],
      [0.98, 0.135],
      [0.6, 0.11],
      [0.6, 0],
    ],
    12,
    [p.rustPlate, p.zinc, p.zinc, p.ochre, p.ochre, p.chalkStencil, p.chalkStencil, p.zinc, p.sootIron, p.dieselEmber]
  );
  return g.finish('tank', 0.82);
}

/** Dragon wagon: shark-jawed cab, two fat fuel drums and nozzles as long as the hull. */
function fireRig(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  halftrack(g);
  cab(m, p, 0, 0.42, 0.4, 0.56, 0.3, 0.42, { armoured: true });
  // Painted jaw full of bone.
  shell(
    m,
    0,
    0.62,
    [
      [0.6, 0.14],
      [0.86, 0.13],
      [0.94, 0.2],
      [0.78, 0.34],
      [0.6, 0.34],
    ],
    { top: p.primer, side: p.primer, under: p.sootIron },
    0.03
  );
  for (let i = -2; i <= 2; i++) {
    spike(m, [i * 0.115, 0.17, 0.86], [i * 0.125, 0.4, 0.99], 0.055, p.chalkStencil);
    if (i) spike(m, [i * 0.12, 0.5, 0.6], [i * 0.125, 0.32, 0.79], 0.05, p.chalkStencil);
  }
  for (const s of sides) {
    const x = s * 0.35;
    lathe(
      m,
      [x, 0.66, -0.86],
      [0, 0, 1],
      [
        [0, 0],
        [0, 0.1],
        [0.07, 0.19],
        [0.3, 0.21],
        [0.36, 0.21],
        [0.5, 0.21],
        [0.68, 0.19],
        [0.76, 0.1],
        [0.76, 0],
      ],
      12,
      [p.dieselEmber, p.zinc, p.ochre, p.warningRed, p.ochre, p.ochre, p.zinc, p.zinc]
    );
    for (const z of [-0.68, -0.26]) bar(m, [x + s * 0.15, 0.4, z], [x + s * 0.21, 0.66, z], 0.06, p.scrapIron);
  }
  m.addBox(0, 0.86, -0.51, 0.66, 0.05, 0.07, p.zinc);
  m.addCylinder(0, 0.585, -0.083, 0.24, 0.29, 0.26, 10, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.694, -0.079]);
  shell(
    t,
    0,
    0.52,
    [
      [-0.2, 0],
      [0.22, 0],
      [0.26, 0.1],
      [0.08, 0.24],
      [-0.2, 0.22],
    ],
    { top: p.rustOrange, side: p.rustOrange },
    0.04,
    0.2
  );
  patch(t, 0.06, 0.245, -0.07, 0.1, 0.22, p.chalkStencil, -0.1);
  for (const s of sides) {
    // Louvres swing up off the glowing heat exchangers.
    t.addBox(s * 0.27, 0.1, -0.05, 0.09, 0.11, 0.26, p.dieselEmber);
    const vent = part('vent' + hand(s), [s * 0.2, 0.17, -0.054], 'turret');
    for (const u of sides) vent.addBox(s * 0.1, 0.03, u * 0.09, 0.2, 0.04, 0.16, { ...p.zinc, rot: [-0.24, 0, 0] });
  }
  const gun = part('barrel', [0, 0.119, 0.097], 'turret');
  block(gun, 0, -0.07, 0.13, 0.32, 0.15, 0.26, { top: p.zinc, side: p.scrapIron }, { bevel: 0.03, floor: true });
  for (const s of sides) {
    const x = s * 0.105;
    lathe(
      gun,
      [x, 0, 0.24],
      [s * 0.03, 0, 1],
      [
        [0, 0.05],
        [0.4, 0.046],
        [0.42, 0.075],
        [0.56, 0.075],
        [0.74, 0.115],
        [0.74, 0.085],
        [0.6, 0.05],
        [0.6, 0],
      ],
      10,
      [p.zinc, p.weldedBrass, p.rustOrange, p.rustOrange, p.zinc, p.moltenAlloy, p.weldArc]
    );
    spike(gun, [x + s * 0.02, 0, 0.83], [x + s * 0.03, 0.01, 1.1], 0.045, p.dieselEmber);
  }
  gun.addBox(0, 0.01, 0.52, 0.36, 0.06, 0.07, p.rustOrange);
  return g.finish('flamer', 0.76);
}

/** Train-gun on a hot-rod tractor: monster back wheels, tiny cab, bore you could sleep in. */
function thunderhead(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  axle(g, 0, 0.56, -0.42, 0.37, 0.3, p.ochre, { n: 12, lugs: true, odd: p.rustPlate });
  axle(g, 1, 0.5, 0.46, 0.22, 0.2, p.zinc, { odd: p.ochre });
  shell(
    m,
    0,
    0.66,
    [
      [-0.84, 0.3],
      [-0.6, 0.2],
      [0.66, 0.18],
      [0.78, 0.28],
      [0.7, 0.42],
      [-0.8, 0.48],
    ],
    { top: p.rustPlate, side: p.primer, under: p.sootIron },
    0.035
  );
  cab(m, p, 0.19, 0.4, 0.42, 0.38, 0.32, 0.42, { roof: p.rustOrange, door: p.zinc });
  bigBlock(m, p, -0.2, 0.38, 0.5, 0.36, 0.34, p.ochre);
  bumper(m, p, 0.78, 0.27, 0.86);
  stack(m, p, -0.38, 0.4, 0.26, 0.42, 0.055, [-0.2, 1, -0.2]);
  for (const s of sides) {
    // Recoil spades dig in behind the wheels.
    bar(m, [s * 0.2, 0.36, -0.62], [s * 0.44, 0.09, -1.0], 0.09, p.ochre, 0.12);
    block(m, s * 0.46, 0, -1.02, 0.34, 0.16, 0.12, { top: p.zinc, side: p.oiledSteel }, { bevel: 0.03 });
    for (const u of sides)
      spike(m, [s * 0.46 + u * 0.1, 0.06, -1.05], [s * 0.46 + u * 0.12, 0.02, -1.2], 0.05, p.chalkStencil);
    mudguard(m, s * 0.5, 0.46, 0.22, 0.24, s < 0 ? p.rustOrange : p.rustPlate);
  }
  m.addCylinder(0, 0.53, -0.236, 0.33, 0.38, 0.14, 12, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.604, -0.237]);
  for (const s of sides) {
    shell(
      t,
      s * 0.235,
      0.1,
      [
        [-0.4, 0],
        [0.32, 0],
        [0.2, 0.2],
        [0.06, 0.34],
        [-0.12, 0.34],
      ],
      { top: p.rustOrange, side: p.rustOrange },
      0.025
    );
    lathe(
      t,
      [s * 0.27, 0.225, -0.02],
      [s, 0, 0],
      [
        [0, 0.12],
        [0.08, 0.12],
        [0.09, 0.08],
        [0.06, 0],
      ],
      10,
      [p.zinc, p.ochre, p.scrapIron]
    );
  }
  // Ready rack: shells as big as fire extinguishers.
  block(t, 0, 0.0, -0.45, 0.62, 0.12, 0.2, { top: p.sootIron, side: p.primer }, { bevel: 0.02, floor: true });
  for (let i = -1; i <= 1; i++)
    lathe(
      t,
      [i * 0.19, 0.08, -0.45],
      [0, 1, 0],
      [
        [0, 0.075],
        [0.2, 0.075],
        [0.28, 0.05],
        [0.34, 0],
      ],
      8,
      [p.weldedBrass, p.chalkStencil, p.primer]
    );
  const gun = part('barrel', [0, 0.225, 0], 'turret');
  const slope = 0.266;
  const at = (z: number, y = 0): Point => [0, z * slope + y, z];
  lathe(
    gun,
    at(-0.34),
    [0, slope, 1],
    [
      [0, 0],
      [0, 0.12],
      [0.06, 0.19],
      [0.5, 0.2],
      [0.56, 0.16],
      [0.84, 0.155],
      [0.88, 0.125],
      [1.2, 0.12],
      [1.22, 0.16],
      [1.3, 0.16],
      [1.32, 0.12],
      [1.5, 0.12],
      [1.54, 0.2],
      [1.84, 0.225],
      [1.84, 0.155],
      [1.5, 0.12],
      [1.5, 0],
    ],
    12,
    [
      p.rustPlate,
      p.rustPlate,
      p.rustOrange,
      p.zinc,
      p.zinc,
      p.zinc,
      p.chalkStencil,
      p.ochre,
      p.ochre,
      p.ochre,
      p.chalkStencil,
      p.zinc,
      p.rustOrange,
      p.chalkStencil,
      p.sootIron,
      p.dieselEmber,
    ]
  );
  // Recuperators, and tiger stripes round the muzzle.
  for (const s of sides)
    bar(gun, at(0.1, 0.2).map((v, i) => (i ? v : s * 0.1)) as Point, [s * 0.09, 0.36, 0.72], 0.06, p.oiledSteel);
  return g.finish('siege', 0.94);
}

/** Overhead power line on tracks: twin girders, humming drums and a driver kept well to one side. */
function railBuster(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  halftrack(g, 0.14, p.zinc);
  cab(m, p, -0.18, 0.42, 0.36, 0.34, 0.34, 0.42, { roof: p.rustPlate, door: p.ochre });
  // Generator beside the driver, venting forwards.
  block(
    m,
    0.19,
    0.42,
    0.36,
    0.34,
    0.2,
    0.5,
    { top: p.zinc, side: p.corrugatedTin, front: p.sootIron },
    { bevel: 0.03 }
  );
  for (let i = -1; i <= 1; i++) m.addBox(0.19 + i * 0.1, 0.52, 0.615, 0.04, 0.15, 0.03, p.arcCyan);
  stack(m, p, 0.3, 0.6, 0.2, 0.24, 0.05, [0.2, 1, -0.2]);
  bumper(m, p, 0.76, 0.28, 0.7);
  m.addCylinder(0, 0.6, -0.234, 0.28, 0.36, 0.3, 12, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.739, -0.215]);
  shell(
    t,
    0,
    0.56,
    [
      [-0.42, 0],
      [0.24, 0],
      [0.3, 0.12],
      [0.08, 0.28],
      [-0.36, 0.3],
      [-0.46, 0.16],
    ],
    { top: p.rustOrange, side: p.rustOrange, under: p.sootIron },
    0.045,
    0.2
  );
  // Salvaged transformer drums ride outboard.
  for (const s of sides) {
    lathe(
      t,
      [s * 0.38, 0.13, -0.44],
      [0, 0, 1],
      [
        [0, 0],
        [0, 0.09],
        [0.05, 0.135],
        [0.16, 0.135],
        [0.24, 0.135],
        [0.36, 0.135],
        [0.44, 0.135],
        [0.6, 0.135],
        [0.65, 0.09],
        [0.65, 0],
      ],
      10,
      [p.zinc, p.zinc, p.oxidizedCopper, p.arcCyan, p.oxidizedCopper, p.arcCyan, p.oxidizedCopper, p.zinc, p.zinc]
    );
    t.addBox(s * 0.27, 0.14, -0.12, 0.12, 0.08, 0.1, p.scrapIron);
  }
  for (let i = 0; i < 3; i++) t.addBox(0, 0.31, -0.28 + i * 0.12, 0.26, 0.06, 0.05, p.zinc);
  const coil = part('coil', [0, 0.167, 0.407], 'turret');
  lathe(
    coil,
    [0, 0, -0.12],
    [0, 0, 1],
    [
      [0, 0.1],
      [0.02, 0.19],
      [0.22, 0.19],
      [0.24, 0.1],
    ],
    12,
    [p.zinc, [p.arcCyan, p.weldedBrass], p.zinc]
  );
  const gun = part('barrel', [0, 0.167, 0.14], 'turret');
  gun.addBox(0, 0, 0.78, 0.05, 0.05, 1.12, p.arcCyan);
  for (const s of sides) {
    const x = 0.095 * s;
    shell(
      gun,
      x,
      0.085,
      [
        [-0.08, -0.06],
        [1.42, -0.05],
        [1.62, 0.02],
        [1.4, 0.075],
        [0, 0.12],
      ],
      { top: p.zinc, side: p.oiledSteel, under: p.sootIron },
      0.02
    );
    for (const z of [0.56, 0.86, 1.16])
      gun.addBox(x + s * 0.012, 0.01, z, 0.1, 0.17, 0.075, z === 0.86 ? p.rustOrange : p.ochre);
  }
  bedroll(m, p, 0, 0.55, -0.86, 0.5, 0.075, 'x');
  return g.finish('railgun', 0.88);
}

export function buildArmor(shop: Shop) {
  return {
    scout: technical(shop),
    tank: brawler(shop),
    flamer: fireRig(shop),
    siege: thunderhead(shop),
    railgun: railBuster(shop),
  };
}
