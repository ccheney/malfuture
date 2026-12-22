import {
  axle,
  bar,
  bigBlock,
  block,
  cab,
  caution,
  hand,
  lathe,
  rig,
  shell,
  sides,
  spike,
  stack,
  tube,
  type Point,
  type Rig,
  type Shop,
} from './garage.js';
import { bumper, lamp, mudguard, patch, tracks } from './chassis.js';

/** Open bin with flared walls. The load stands exactly on its floor. */
function skip(g: Rig, z: number, y: number, scrap: boolean) {
  const { body: m, part, p } = g;
  const w = scrap ? 1.04 : 0.92,
    d = scrap ? 0.86 : 0.74,
    h = scrap ? 0.36 : 0.34;
  const flare = scrap ? 0.05 : 0.17;
  m.addBox(0, y - 0.03, z, w, 0.06, d, p.sootIron);
  const wall = scrap
    ? [p.zinc, p.rustPlate, p.primer, p.ochre]
    : [p.rustOrange, p.rustPlate, p.rustOrange, p.rustPlate];
  for (const s of sides) {
    const x0 = s * w * 0.5,
      x1 = x0 + s * flare;
    const [za, zb] = [z - d / 2, z + d / 2];
    const [zc, zd] = [za - flare * 0.7, zb + flare * 0.3];
    // Outside skin, inside skin and a rolled rim.
    m.addQuad([x0, y, za], [x0, y, zb], [x1, y + h, zd], [x1, y + h, zc], wall[s < 0 ? 0 : 1], [s, -0.2, 0]);
    m.addQuad(
      [x0 - s * 0.03, y, za],
      [x0 - s * 0.03, y, zb],
      [x1 - s * 0.05, y + h, zd],
      [x1 - s * 0.05, y + h, zc],
      p.scrapIron,
      [-s, 0.2, 0]
    );
    m.addBox(x1 - s * 0.02, y + h, z + (zc + zd - 2 * z) / 2, 0.08, 0.05, zd - zc + 0.05, p.ochre);
    const e = s < 0 ? zc : zd,
      b = s < 0 ? za : zb;
    m.addQuad(
      [-w / 2, y, b],
      [w / 2, y, b],
      [w / 2 + flare, y + h, e],
      [-w / 2 - flare, y + h, e],
      wall[s < 0 ? 2 : 3],
      [0, -0.2, s]
    );
    m.addQuad(
      [-w / 2, y, b - s * 0.03],
      [w / 2, y, b - s * 0.03],
      [w / 2 + flare, y + h, e - s * 0.05],
      [-w / 2 - flare, y + h, e - s * 0.05],
      p.scrapIron,
      [0, 0.2, -s]
    );
    m.addBox(0, y + h, e - s * 0.02, w + flare * 2, 0.05, 0.08, p.ochre);
    for (const t of [-0.3, 0.3])
      bar(m, [x0 + s * 0.02, y - 0.05, z + t * d], [x1 + s * 0.03, y + h, z + t * d * 1.1], 0.06, p.zinc);
    m.addBox(s * w * 0.36, y + h * 0.3, za - flare * 0.2 - 0.05, 0.12, 0.06, 0.04, p.warningRed);
  }
  const load = part('cargo', [0, y, z]);
  let i = 0;
  for (const a of [-1, 0, 1])
    for (const b of [-1, 0, 1]) {
      const x = a * w * 0.29,
        v = b * d * 0.275;
      const peak = h * (a === 0 && b === 0 ? 1.62 : 1.12 + 0.29 * Math.sin(i * 4.3));
      if (scrap) {
        const alloy = [p.zinc, p.ochre, p.rustPlate, p.corrugatedTin][i % 4];
        if (i % 2 === 1)
          load.addCylinder(x, peak / 2, v, 0.122, 0.094, peak, 7, { ...alloy, topOffsetZ: 0.071, capBottom: false });
        else
          shell(
            load,
            x,
            0.28,
            [
              [v - 0.145, 0],
              [v + 0.131, 0],
              [v + 0.115, peak * 0.745],
              [v + 0.033, peak],
              [v - 0.137, peak * 0.85],
            ],
            alloy
          );
      } else {
        load.addPrism(x, peak / 2, v, 5, 0, 0.19, peak, {
          ...p.chalkStencil,
          color: [0.955, 0.983, 1] as Point,
          emissive: i % 2 ? 0.43 : 0.27,
          specHatch: 0.61,
          capBottom: false,
          angleOffset: i,
          topOffsetX: 0.054 * Math.cos(i * 4),
          topOffsetZ: 0.051 * Math.sin(i * 3.4),
        });
      }
      i++;
    }
}

/** Street-eater: a toothed barrel as wide as the machine, a lopsided cab and a flared bin. */
function dozer(shop: Shop) {
  const g = rig(shop),
    { body: m, part, p } = g;
  tracks(g, 0.52, -0.06, 0.27, 1.42, 0.38, {
    skirts: [
      [p.zinc, p.rustPlate],
      [p.rustPlate, p.zinc],
    ],
  });
  shell(
    m,
    0,
    0.82,
    [
      [-0.74, 0.18],
      [0.6, 0.18],
      [0.68, 0.32],
      [0.62, 0.42],
      [-0.74, 0.44],
    ],
    { top: p.primer, side: p.scrapIron, under: p.sootIron },
    0.03
  );
  skip(g, -0.38, 0.45, false);
  cab(m, p, -0.31, 0.42, 0.26, 0.36, 0.42, 0.42, { roof: p.rustOrange, door: p.ochre });
  stack(m, p, 0.44, 0.42, 0.1, 0.5, 0.062);
  stack(m, p, 0.3, 0.42, 0.08, 0.38, 0.05);
  // Conveyor from the throat to the bin.
  shell(
    m,
    0.1,
    0.42,
    [
      [0.02, 0.44],
      [0.6, 0.36],
      [0.66, 0.47],
      [0.02, 0.76],
    ],
    { top: p.sootIron, side: p.rustPlate }
  );
  for (const [t, paint] of [
    [0.18, p.ochre],
    [0.52, p.zinc],
    [0.84, p.ochre],
  ] as const)
    m.addBox(0.1, 0.76 - 0.29 * t, 0.02 + 0.64 * t, 0.36, 0.05, 0.13, { ...paint, rot: [0.424, 0, 0] });
  for (const s of sides) {
    const x = s * 0.45;
    // Bearing cheeks shaped like hammer heads.
    shell(
      m,
      x,
      0.1,
      [
        [0.38, 0.34],
        [0.74, 0.31],
        [0.9, 0.44],
        [0.9, 0.62],
        [0.76, 0.72],
        [0.36, 0.58],
      ],
      { top: p.rustOrange, side: p.rustOrange },
      0.025
    );
    lathe(
      m,
      [s * 0.49, 0.519, 0.723],
      [s, 0, 0],
      [
        [0, 0.12],
        [0.05, 0.12],
        [0.06, 0.06],
        [0.1, 0],
      ],
      10,
      [p.zinc, p.ochre, p.zinc]
    );
  }
  lamp(m, p, -0.4, 0.74, 0.66, 0.06);
  lamp(m, p, 0.4, 0.74, 0.66, 0.06);
  const drum = part('cutter', [0, 0.519, 0.723]);
  lathe(
    drum,
    [-0.39, 0, 0],
    [1, 0, 0],
    [
      [0, 0.16],
      [0.26, 0.17],
      [0.52, 0.17],
      [0.78, 0.16],
    ],
    12,
    [p.scrapIron, p.oiledSteel, p.scrapIron]
  );
  for (let k = 0; k < 15; k++) {
    const a = (k * Math.PI * 2 * 3) / 15 + (k % 3) * 0.3;
    const x = -0.33 + (k / 14) * 0.66;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    spike(
      drum,
      [x, c * 0.15, s * 0.15],
      [x, c * 0.29 - s * 0.05, s * 0.29 + c * 0.05],
      0.06,
      k % 2 ? p.chalkStencil : p.zinc
    );
  }
  const scoop = part('scoop', [0, 0.327, 0.39]);
  for (const s of sides) {
    const x = 0.62 * s;
    bar(scoop, [x, 0, 0], [x, -0.16, 0.56], 0.08, p.zinc, 0.11);
    shell(
      scoop,
      x,
      0.09,
      [
        [0.36, -0.24],
        [0.84, -0.26],
        [0.76, -0.06],
        [0.62, 0.05],
        [0.42, 0.02],
      ],
      { top: p.ochre, side: p.ochre },
      0.02
    );
    lathe(
      scoop,
      [x - s * 0.04, 0, 0],
      [s, 0, 0],
      [
        [0, 0.09],
        [0.1, 0.09],
        [0.1, 0],
      ],
      8,
      [p.weldedBrass, p.primer]
    );
  }
  shell(
    scoop,
    0,
    1.2,
    [
      [0.52, -0.24],
      [0.86, -0.27],
      [0.86, -0.2],
      [0.54, -0.14],
    ],
    { top: p.zinc, side: p.zinc, front: p.oiledSteel, under: p.sootIron }
  );
  caution(scoop, p, 0, -0.235, 0.864, 1.14, 0.06, 9);
  for (let i = -3; i <= 3; i++) spike(scoop, [i * 0.18, -0.225, 0.84], [i * 0.19, -0.27, 1.02], 0.065, p.chalkStencil);
  return g.finish('harvester', 0.92, [
    [0, 0.151, 1.225],
    [0, 0.622, 0.853],
    [0.059, 0.918, -0.358],
  ]);
}

/** Magpie: a long-necked claw crane over a stake-sided cart, driven from a bubble on the wing. */
function picker(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  for (const [i, z] of [-0.66, -0.06, 0.58].entries())
    axle(g, i, 0.56, z, i === 2 ? 0.31 : 0.26, i === 2 ? 0.28 : 0.22, i === 2 ? p.ochre : p.zinc, {
      odd: i === 1 ? p.rustPlate : p.ochre,
    });
  shell(
    m,
    0,
    0.8,
    [
      [-0.92, 0.32],
      [0.72, 0.24],
      [0.9, 0.36],
      [0.84, 0.5],
      [-0.92, 0.54],
    ],
    { top: p.primer, side: p.scrapIron, under: p.sootIron },
    0.035
  );
  skip(g, -0.5, 0.575, true);
  // Wooden stakes keep the pile in. Their tops are ragged on purpose.
  for (const s of sides)
    for (let i = 0; i < 4; i++)
      m.addBox(s * 0.57, 0.8 + (i % 2) * 0.05, -0.84 + i * 0.225, 0.045, 0.44 + (i % 2) * 0.1, 0.12, {
        ...(i % 2 ? p.tarpCanvas : p.rustPlate),
        rot: [0, 0, -s * 0.12],
      });
  for (const s of sides) mudguard(m, s * 0.56, 0.58, 0.31, 0.3, s < 0 ? p.rustPlate : p.rustOrange);
  cab(m, p, 0.42, 0.52, 0.34, 0.36, 0.42, 0.42, { roof: p.rustOrange, door: p.rustPlate });
  bigBlock(m, p, -0.4, 0.52, 0.42, 0.38, 0.36, p.ochre);
  stack(m, p, -0.52, 0.56, 0.14, 0.44, 0.06);
  bumper(m, p, 0.92, 0.38, 0.8);
  m.addCylinder(0, 0.62, 0.207, 0.21, 0.26, 0.22, 12, { ...p.oiledSteel, capBottom: false });
  const crane = part('crane', [0, 0.716, 0.207]);
  lathe(
    crane,
    [0, 0, 0],
    [0, 1, 0],
    [
      [0, 0.23],
      [0.1, 0.23],
      [0.14, 0.17],
      [0.14, 0],
    ],
    12,
    [p.ochre, p.ochre, p.zinc]
  );
  const knee: Point = [0, 0.75, 0.24],
    tip: Point = [0, 0.424, 0.912];
  // Tapered box booms with the hydraulic ram slung beneath.
  shell(
    crane,
    0,
    0.17,
    [
      [-0.09, 0.08],
      [0.1, 0.06],
      [0.32, 0.72],
      [0.24, 0.84],
      [0.14, 0.78],
    ],
    { top: p.rustOrange, side: p.rustOrange, front: p.rustPlate },
    0.025
  );
  bar(crane, knee, tip, 0.12, p.ochre, 0.14);
  bar(crane, [0, 0.16, 0.18], [0, 0.55, 0.56], 0.06, p.zinc);
  for (const q of [knee, tip])
    lathe(
      crane,
      [-0.13, q[1], q[2]],
      [1, 0, 0],
      [
        [0, 0],
        [0, 0.1],
        [0.26, 0.1],
        [0.26, 0],
      ],
      10,
      [p.zinc, p.scrapIron, p.zinc]
    );
  tube(
    crane,
    [
      [0.1, 0.2, 0],
      [0.15, 0.7, 0.1],
      [0.11, 0.78, 0.42],
      [0.08, 0.5, 0.84],
    ],
    0.022,
    p.sootIron,
    4
  );
  for (const s of sides) bar(crane, [s * 0.07, 0.424, 0.912], [s * 0.1, -0.22, 0.83], 0.035, p.zinc);
  block(crane, 0, -0.32, 0.837, 0.44, 0.14, 0.2, { top: p.ochre, side: p.ochre }, { bevel: 0.035, floor: true });
  caution(crane, p, 0, -0.262, 0.942, 0.36, 0.07, 4);
  for (const s of sides) {
    // Hooked claws, two prongs each, that close under the load.
    const jaw = part('jaw' + hand(s), [s * 0.117, -0.25, 0.843], 'crane');
    for (const u of sides) {
      const z = u * 0.06;
      bar(jaw, [0, 0, z], [s * 0.2, -0.1, z + 0.12], 0.075, p.zinc, 0.09);
      bar(jaw, [s * 0.2, -0.1, z + 0.12], [s * 0.17, -0.2, z + 0.19], 0.07, p.rustOrange);
      spike(jaw, [s * 0.18, -0.18, z + 0.17], [-s * 0.02, -0.3, z + 0.23], 0.055, p.chalkStencil);
    }
  }
  patch(m, 0.02, 0.535, 0.66, 0.36, 0.16, p.zinc, 0.1);
  return g.finish('salvager', 0.92, [
    [0.151, 0.141, 1.225],
    [0.044, 0.768, 1.375],
    [-0.191, 1.206, -0.469],
  ]);
}

export function buildCollectors(shop: Shop) {
  return { harvester: dozer(shop), salvager: picker(shop) };
}
