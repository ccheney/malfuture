import {
  axle,
  bar,
  bigBlock,
  block,
  cab,
  hand,
  lathe,
  rig,
  shell,
  sides,
  spike,
  stack,
  tube,
  weld,
  type Metal,
  type Paint,
  type Point,
  type Shop,
} from './garage.js';
import { bedroll, bumper, lamp, lattice, mudguard, patch, plough } from './chassis.js';

/** Harpoon tractor: a dragster nose, tyres that grow towards the back and a gallows over them. */
function towRig(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  axle(g, 0, 0.54, -0.5, 0.36, 0.3, p.ochre, { n: 12, lugs: true, odd: p.zinc });
  axle(g, 1, 0.46, 0.2, 0.22, 0.2, p.zinc);
  axle(g, 2, 0.46, 0.7, 0.22, 0.2, p.zinc, { odd: p.rustPlate });
  shell(
    m,
    0,
    0.6,
    [
      [-0.94, 0.34],
      [-0.7, 0.22],
      [0.9, 0.2],
      [1.0, 0.34],
      [0.3, 0.52],
      [-0.9, 0.54],
    ],
    { top: p.rustPlate, side: p.primer, under: p.sootIron },
    0.035
  );
  // Long bonnet with the engine out in the wind.
  shell(
    m,
    0,
    0.42,
    [
      [0.38, 0.4],
      [1.0, 0.32],
      [1.02, 0.52],
      [0.38, 0.62],
    ],
    { top: p.rustOrange, side: p.rustOrange, front: p.sootIron },
    0.035
  );
  for (let i = -2; i <= 2; i++) m.addBox(i * 0.075, 0.42, 1.02, 0.035, 0.18, 0.03, p.chalkStencil);
  bigBlock(m, p, 0, 0.55, 0.64, 0.4, 0.34, p.ochre);
  bumper(m, p, 1.02, 0.25, 0.78);
  cab(m, p, 0, 0.5, 0.16, 0.5, 0.32, 0.36, { roof: p.zinc, door: p.rustPlate });
  for (const s of sides) {
    stack(m, p, s * 0.31, 0.5, -0.02, 0.44, 0.05, [s * 0.16, 1, -0.16]);
    mudguard(m, s * 0.46, 0.7, 0.22, 0.24, s < 0 ? p.rustPlate : p.rustOrange);
  }
  // Exposed cable drum at the hips.
  const drum = part('flywheel', [0, 0.716, -0.517]);
  lathe(
    drum,
    [-0.3, 0, 0],
    [1, 0, 0],
    [
      [0, 0],
      [0, 0.21],
      [0.05, 0.21],
      [0.07, 0.14],
      [0.53, 0.14],
      [0.55, 0.21],
      [0.6, 0.21],
      [0.6, 0],
    ],
    12,
    [[p.ochre, p.primer], p.ochre, p.primer, [p.oiledSteel, p.scrapIron], p.primer, p.ochre, [p.ochre, p.primer]]
  );
  for (const s of sides)
    shell(
      m,
      0.24 * s,
      0.06,
      [
        [-0.8, 0.46],
        [-0.2, 0.46],
        [-0.42, 0.78],
        [-0.6, 0.78],
      ],
      p.scrapIron,
      0.015
    );
  const hook = part('crane', [0, 0.563, -0.179]);
  for (const s of sides) {
    bar(hook, [s * 0.34, 0, 0], [s * 0.07, 0.7, -0.76], 0.1, p.rustOrange, 0.12);
    bar(hook, [s * 0.32, 0.0, -0.16], [s * 0.18, 0.4, -0.5], 0.05, p.zinc);
  }
  bar(hook, [-0.19, 0.4, -0.45], [0.19, 0.4, -0.45], 0.06, p.ochre);
  lathe(
    hook,
    [-0.13, 0.7, -0.77],
    [1, 0, 0],
    [
      [0, 0],
      [0, 0.12],
      [0.05, 0.09],
      [0.21, 0.09],
      [0.26, 0.12],
      [0.26, 0],
    ],
    10,
    [p.zinc, p.zinc, p.oiledSteel, p.zinc, p.zinc]
  );
  hook.addBox(0, 0.48, -0.85, 0.035, 0.42, 0.035, p.sootIron);
  block(hook, 0, 0.16, -0.85, 0.19, 0.15, 0.14, p.ochre, { bevel: 0.03, floor: true });
  tube(
    hook,
    [
      [0, 0.18, -0.85],
      [0.09, 0.07, -0.85],
      [0.04, -0.04, -0.85],
      [-0.08, -0.03, -0.85],
      [-0.11, 0.06, -0.85],
    ],
    0.035,
    p.zinc,
    5
  );
  m.addCylinder(0, 0.88, 0.058, 0.13, 0.17, 0.1, 10, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.921, 0.058]);
  shell(
    t,
    0,
    0.3,
    [
      [-0.2, 0],
      [0.24, 0],
      [0.27, 0.1],
      [0.05, 0.2],
      [-0.2, 0.18],
    ],
    { top: p.rustOrange, side: p.rustOrange },
    0.03,
    0.15
  );
  // The bow arms make it a ballista from above.
  for (const s of sides) {
    bar(t, [s * 0.1, 0.1, 0.18], [s * 0.36, 0.12, 0.06], 0.06, p.zinc, 0.08);
    bar(t, [s * 0.36, 0.12, 0.06], [s * 0.1, 0.12, -0.18], 0.018, p.sootIron);
  }
  const line = part('barrel', [0, 0.103, 0.185], 'turret');
  lathe(
    line,
    [0, 0.03, -0.1],
    [0, 0, 1],
    [
      [0, 0.06],
      [0.34, 0.05],
      [0.36, 0.08],
      [0.46, 0.08],
      [0.48, 0.035],
      [0.62, 0.035],
      [0.62, 0.13],
      [0.94, 0],
    ],
    8,
    [p.oiledSteel, p.zinc, p.ochre, p.zinc, p.oiledSteel, p.chalkStencil, p.chalkStencil]
  );
  for (const s of sides) spike(line, [s * 0.09, 0.03, 0.54], [s * 0.21, 0.03, 0.36], 0.045, p.chalkStencil);
  return g.finish('towrig', 0.84);
}

/** Flat toothed disc lying level, seen from above. */
function sawblade(m: Metal, p: Paint, s: number, y: number, r: number) {
  const at = (k: number, q: number, v = y): Point => [q * Math.sin(k * s), v, q * Math.cos(k * s)];
  const n = 10;
  for (let i = 0; i < n; i++) {
    const a = (i * 2 * Math.PI) / n,
      b = ((i + 1) * 2 * Math.PI) / n;
    m.addTriangle(
      at(a, 0),
      at(a, r * 0.76),
      at(b, r * 0.76),
      null,
      null,
      null,
      i % 2 ? p.zinc : p.chalkStencil,
      [0, 1, 0]
    );
    m.addTriangle(at(a, r * 0.76), at(b, r * 0.76), at(a - 0.06, r), null, null, null, p.chalkStencil, [0, 1, 0]);
    m.addTriangle(
      at(a, r * 0.76, y - 0.03),
      at(b, r * 0.76, y - 0.03),
      at(a - 0.06, r),
      null,
      null,
      null,
      p.oiledSteel,
      [0, -1, 0]
    );
  }
}

/** A stack of spare blades in an open spindle rack, with the next one spinning on top. */
function spindle(m: Metal, p: Paint, s: number) {
  lathe(
    m,
    [0, -0.02, 0],
    [0, 1, 0],
    [
      [0, 0.24],
      [0.07, 0.26],
      [0.08, 0.17],
      [0.16, 0.17],
      [0.17, 0.25],
      [0.21, 0.25],
      [0.22, 0.17],
      [0.3, 0.17],
      [0.31, 0.25],
      [0.35, 0.25],
      [0.36, 0.17],
      [0.46, 0.17],
    ],
    10,
    [
      p.ochre,
      p.ochre,
      p.sootIron,
      p.oiledSteel,
      p.zinc,
      p.zinc,
      p.dieselEmber,
      p.oiledSteel,
      p.zinc,
      p.zinc,
      p.dieselEmber,
    ]
  );
  for (const a of sides) {
    bar(m, [a * 0.24, 0.02, -0.12], [a * 0.27, 0.42, -0.12], 0.05, p.rustOrange);
    bar(m, [a * 0.24, 0.02, 0.12], [a * 0.27, 0.42, 0.12], 0.05, p.rustOrange);
  }
  sawblade(m, p, s, 0.47, 0.345);
  lathe(
    m,
    [0, 0.47, 0],
    [0, 1, 0],
    [
      [0, 0.11],
      [0.05, 0.09],
      [0.06, 0.045],
      [0.11, 0.035],
      [0.11, 0],
    ],
    8,
    [p.rustOrange, p.rustOrange, p.warningRed, p.warningRed]
  );
}

/** Buzzbomb: a low flatbed with its nose tucked under two horizontal circular saws. */
function swarmBus(shop: Shop) {
  const g = rig(shop),
    { part, body: m, p } = g;
  for (const [i, z] of [-0.56, 0.0, 0.54].entries())
    axle(g, i, 0.5, z, 0.23, 0.2, i === 1 ? p.ochre : p.zinc, { n: 8 });
  shell(
    m,
    0,
    0.78,
    [
      [-0.76, 0.3],
      [-0.64, 0.18],
      [0.56, 0.17],
      [0.86, 0.24],
      [0.86, 0.32],
      [0.44, 0.48],
      [-0.76, 0.48],
    ],
    { top: p.rustPlate, side: p.primer, under: p.sootIron },
    0.035
  );
  // Slab-sided wedge cab, low enough to look over.
  shell(
    m,
    0,
    0.66,
    [
      [0.12, 0.4],
      [0.86, 0.3],
      [0.84, 0.4],
      [0.52, 0.71],
      [0.12, 0.71],
    ],
    { top: p.rustOrange, side: p.rustOrange, front: p.rustOrange },
    0.05,
    0.16
  );
  weld(m, [0, 0.555, 0.68], [0.77, 0, 0], (q) => {
    q.addBox(0, 0.02, 0, 0.42, 0.04, 0.12, p.sootIron);
    q.addBox(0, 0.045, 0, 0.36, 0.02, 0.06, p.weldArc);
  });
  patch(m, 0.12, 0.71, 0.32, 0.16, 0.32, p.chalkStencil, 0.0);
  for (let i = -2; i <= 2; i++) spike(m, [i * 0.15, 0.26, 0.8], [i * 0.17, 0.23, 1.02], 0.075, p.chalkStencil);
  for (const s of sides) {
    block(m, s * 0.5, 0.47, -0.03, 0.26, 0.05, 1.38, s < 0 ? p.rustPlate : p.zinc, { bevel: 0.02, floor: true });
    lamp(m, p, s * 0.34, 0.48, 0.7, 0.07);
    stack(m, p, s * 0.32, 0.48, -0.67, 0.28, 0.065, [s * 0.25, 1, -0.2]);
  }
  m.addCylinder(0, 0.62, -0.25, 0.27, 0.34, 0.32, 12, { ...p.oiledSteel, capBottom: false });
  const t = part('turret', [0, 0.793, -0.25]);
  shell(
    t,
    0,
    1.06,
    [
      [-0.2, -0.05],
      [0.2, -0.05],
      [0.24, 0.02],
      [0.18, 0.06],
      [-0.18, 0.06],
      [-0.24, 0.02],
    ],
    { top: p.zinc, side: p.zinc, front: p.ochre },
    0.02
  );
  // Drive housing between the blades.
  shell(
    t,
    0,
    0.2,
    [
      [-0.3, 0.04],
      [0.3, 0.04],
      [0.32, 0.16],
      [0.1, 0.5],
      [-0.24, 0.5],
    ],
    { top: p.rustOrange, side: p.rustPlate },
    0.03
  );
  t.addBox(0, 0.27, 0.24, 0.11, 0.08, 0.06, p.weldArc);
  for (const s of sides) spindle(part('pod' + hand(s), [s * 0.37, 0.054, 0], 'turret'), p, s);
  return g.finish('swarmer', 0.85);
}

/** A walking town: cow-catcher, bonnet engine, container house with awnings rolled for travel. */
function landTrain(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  for (const [i, z] of [-0.8, -0.28, 0.24, 0.82].entries())
    axle(g, i, 0.58, z, i === 3 ? 0.24 : 0.27, 0.27, [p.ochre, p.zinc, p.rustPlate, p.ochre][i], { odd: p.zinc });
  shell(
    m,
    0,
    0.94,
    [
      [-1.08, 0.3],
      [-0.96, 0.2],
      [0.98, 0.2],
      [1.08, 0.32],
      [1.04, 0.46],
      [-1.08, 0.48],
    ],
    { top: p.primer, side: p.scrapIron, under: p.sootIron },
    0.035
  );
  plough(m, p, 0.94, 0.29, 1.12, 0.32, p.rustPlate);
  // Bonnet, engine and cab.
  shell(
    m,
    0,
    0.6,
    [
      [0.56, 0.44],
      [1.02, 0.42],
      [1.04, 0.62],
      [0.92, 0.7],
      [0.56, 0.74],
    ],
    { top: p.rustPlate, side: p.rustPlate, front: p.sootIron },
    0.04
  );
  for (let k = -2; k <= 2; k++) m.addBox(0.095 * k, 0.52, 1.035, 0.05, 0.17, 0.03, p.chalkStencil);
  bigBlock(m, p, 0, 0.67, 0.81, 0.46, 0.32, p.ochre);
  cab(m, p, 0, 0.46, 0.4, 0.84, 0.62, 0.48, { roof: p.rustOrange, door: p.rustPlate });
  for (const s of sides) {
    lamp(m, p, s * 0.37, 0.6, 0.98, 0.085);
    stack(m, p, s * 0.49, 0.5, 0.14, s > 0 ? 0.76 : 0.62, 0.07);
    mudguard(m, s * 0.58, 0.82, 0.24, 0.3, s < 0 ? p.rustOrange : p.zinc);
    block(m, s * 0.58, 0.5, -0.28, 0.3, 0.06, 1.44, s < 0 ? p.rustPlate : p.ochre, { bevel: 0.02, floor: true });
  }
  // Container house: one long wall team paint, the other whatever the last owner used.
  const [front, rear] = [0.08, -1.06];
  const mid = (front + rear) / 2,
    len = front - rear;
  block(m, 0, 0.48, mid, 0.98, 0.5, len, { top: p.zinc, side: p.rustOrange }, { bevel: 0.05 });
  for (const s of sides)
    for (let i = 0; i < 5; i++)
      m.addBox(s * 0.49, 0.7, rear + 0.12 + i * 0.225, 0.04, 0.42, 0.07, i % 2 ? p.rustOrange : p.rustPlate);
  // Roof: patched sheets, a hatch, a stack of tyres and rolled canvas on the edges.
  patch(m, -0.24, 0.985, -0.88, 0.4, 0.28, p.rustOrange, 0.04);
  patch(m, 0.25, 0.985, -0.12, 0.36, 0.3, p.rustPlate, -0.05);
  patch(m, -0.27, 0.99, -0.12, 0.26, 0.24, p.ochre, 0.09);
  for (const s of sides) bedroll(m, p, s * 0.5, 1.02, mid, len * 0.94, 0.085, 'z');
  for (let i = 0; i < 2; i++)
    lathe(
      m,
      [0.24, 0.98 + i * 0.09, -0.86],
      [0, 1, 0],
      [
        [0, 0.15],
        [0.09, 0.15],
        [0.09, 0.07],
        [0.02, 0.06],
      ],
      10,
      [p.asphalt, p.asphalt, p.sootIron]
    );
  lathe(
    m,
    [0, 0.96, -0.512],
    [0, 1, 0],
    [
      [0, 0.24],
      [0.06, 0.24],
      [0.1, 0.12],
      [0.2, 0.09],
      [0.2, 0],
    ],
    12,
    [p.scrapIron, p.zinc, p.oiledSteel, p.zinc]
  );
  const dish = part('dish', [0, 1.152, -0.512]);
  // Deep enough to read as a bowl from the match camera.
  lathe(
    dish,
    [0, 0.05, -0.02],
    [0, 0.72, 0.69],
    [
      [-0.03, 0.05],
      [0.1, 0.27],
      [0.12, 0.27],
      [0.02, 0.07],
      [0.02, 0],
    ],
    12,
    [p.corrugatedTin, p.ochre, [p.chalkStencil, p.zinc], p.oiledSteel]
  );
  bar(dish, [0, 0.06, 0.0], [0, 0.23, 0.17], 0.035, p.zinc);
  dish.addBox(0, 0.24, 0.18, 0.07, 0.07, 0.07, p.strobeAmber);
  return g.finish('mcv', 1.05);
}

/** Hive foreman: cab on one side, drone cradles down the middle and a crane arm across the back. */
function pitBoss(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  for (const [i, z] of [-0.78, -0.26, 0.7].entries())
    axle(g, i, 0.5, z, 0.25, 0.23, i === 1 ? p.zinc : p.ochre, { odd: p.rustPlate, n: 8 });
  shell(
    m,
    0,
    0.82,
    [
      [-1.04, 0.32],
      [-0.94, 0.2],
      [0.94, 0.2],
      [1.06, 0.3],
      [1.0, 0.48],
      [-1.04, 0.48],
    ],
    { top: p.tarpCanvas, side: p.primer, under: p.sootIron },
    0.035
  );
  // Half a bus, half an engine bay.
  cab(m, p, 0.17, 0.46, 0.7, 0.56, 0.56, 0.54, { roof: p.rustOrange, door: p.ochre });
  m.addBox(0.17, 0.57, 0.995, 0.4, 0.15, 0.04, p.sootIron);
  for (let i = -1; i <= 1; i++) m.addBox(0.17 + i * 0.12, 0.57, 1.02, 0.065, 0.13, 0.03, p.chalkStencil);
  m.addBox(0.17, 1.09, 0.78, 0.5, 0.07, 0.09, p.scrapIron);
  m.addBox(0.17, 1.1, 0.83, 0.42, 0.06, 0.04, p.strobeAmber);
  bigBlock(m, p, -0.32, 0.46, 0.74, 0.38, 0.4);
  stack(m, p, -0.46, 0.5, 0.42, 0.5, 0.06, [-0.12, 1, -0.1]);
  bumper(m, p, 1.04, 0.34, 0.98);
  for (const s of sides)
    block(m, s * 0.5, 0.49, -0.42, 0.26, 0.06, 1.22, s < 0 ? p.rustPlate : p.zinc, { bevel: 0.02, floor: true });
  for (let i = 0; i < 3; i++) {
    // Three bright landing pads, each with its own colour and a pair of clamps.
    const z = -0.83 + i * 0.385;
    const paint = [p.rustOrange, p.ochre, p.chalkStencil][i];
    block(m, 0, 0.47, z, 0.62, 0.06, 0.35, paint, { cut: 0.09, bevel: 0.025 });
    patch(m, 0, 0.53, z, 0.22, 0.17, p.sootIron);
    for (const s of sides)
      block(m, s * 0.33, 0.48, z, 0.15, 0.25, 0.28, { top: paint, side: i ? p.rustPlate : p.zinc }, { bevel: 0.06 });
  }
  m.addCylinder(-0.44, 0.6, 0.14, 0.13, 0.17, 0.24, 10, { ...p.oiledSteel, capBottom: false });
  const elbow: Point = [-0.41, 1.16, -0.1],
    tip: Point = [-0.122, 1.281, -0.766];
  lattice(m, p, [-0.45, 0.68, 0.13], elbow, 0.15, 3, p.rustOrange);
  bar(m, elbow, tip, 0.1, p.ochre, 0.13);
  bar(m, [-0.44, 0.74, 0.02], [-0.3, 1.18, -0.36], 0.05, p.zinc);
  m.addCylinder(...elbow, 0.1, 0.1, 0.2, 10, { ...p.zinc, axis: 'x' });
  const chain = part('antenna', tip);
  chain.addCylinder(0, -0.152, 0, 0.018, 0.019, 0.311, 5, p.sootIron);
  block(chain, 0, -0.4, 0, 0.17, 0.13, 0.15, { top: p.ochre, side: p.ochre }, { bevel: 0.03, floor: true });
  for (const s of sides) {
    bar(chain, [s * 0.05, -0.38, 0], [s * 0.11, -0.47, 0], 0.035, p.zinc);
    bar(chain, [s * 0.11, -0.47, 0], [s * 0.04, -0.53, 0], 0.03, p.zinc);
  }
  return g.finish('logistics', 0.86);
}

function radioMast(m: Metal, p: Paint, x: number, z: number, height: number): Point {
  lattice(m, p, [x, 0, z], [x, height, z], 0.13, 5, p.zinc);
  m.addBox(x, height * 0.84, z, 0.3, 0.035, 0.05, p.ochre);
  m.addBox(x, height * 0.7, z, 0.2, 0.03, 0.045, p.ochre);
  m.addBox(x, height, z, 0.1, 0.1, 0.1, p.strobeEmber);
  return [x, height, z];
}

/** The king's rig: a fighting deck on tractor tyres, tusked like an elephant, crowned with coils. */
function fortress(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  for (const [i, z] of [-0.78, 0, 0.78].entries())
    axle(g, i, 0.85, z, 0.39, 0.36, i === 1 ? p.zinc : p.ochre, {
      n: 12,
      lugs: i !== 1,
      odd: i === 1 ? p.ochre : p.rustPlate,
    });
  shell(
    m,
    0,
    1.36,
    [
      [-1.14, 0.42],
      [-0.96, 0.26],
      [0.9, 0.26],
      [1.12, 0.44],
      [1.0, 0.72],
      [-1.1, 0.76],
    ],
    { top: p.primer, side: p.scrapIron, under: p.sootIron },
    0.05
  );
  plough(m, p, 0.96, 0.42, 1.96, 0.54);
  cab(m, p, 0, 0.7, 0.72, 0.98, 0.36, 0.5, { armoured: true });
  bigBlock(m, p, 0, 0.72, -0.86, 0.86, 0.46);
  for (const s of sides) {
    const x = s * 0.82;
    // Sloped side deck, cut into three plates that never matched.
    const row = s < 0 ? [p.rustOrange, p.zinc, p.rustPlate] : [p.rustPlate, p.rustOrange, p.ochre];
    row.forEach((paint, i) => {
      const c = 0.72 - i * 0.71;
      shell(
        m,
        x,
        0.46,
        [
          [c - 0.37, 0.8],
          [c + 0.36, 0.8],
          [c + 0.36, 0.9 + (i % 2) * 0.03],
          [c + 0.26, 0.97 + (i % 2) * 0.03],
          [c - 0.3, 0.97 + (i % 2) * 0.03],
          [c - 0.37, 0.9],
        ],
        { top: paint, side: paint, under: p.sootIron },
        0.045
      );
    });
    for (let i = 0; i < 3; i++) stack(m, p, x, 0.95, -0.5 - 0.23 * i, 0.3 + 0.15 * i, 0.085, [s * 0.18, 1, -0.1]);
    lamp(m, p, s * 0.72, 1.02, 0.98, 0.1);
    // Bone tusks curl up either side of the plough.
    lathe(
      m,
      [s * 0.8, 0.5, 1.0],
      [s * 0.3, 0.1, 1],
      [
        [0, 0.14],
        [0.3, 0.1],
      ],
      6,
      p.chalkStencil
    );
    spike(m, [s * 0.88, 0.53, 1.27], [s * 1.02, 0.95, 1.5], 0.1, p.chalkStencil);
    for (let j = -1; j < 2; j++)
      block(m, s * 1.05, 0.62, 0.39 * j, 0.06, 0.26, 0.26, [p.rustPlate, p.chalkStencil, p.rustOrange][j + 1], {
        floor: true,
        bevel: 0.015,
      });
  }
  m.addCylinder(0, 0.88, -0.088, 0.52, 0.62, 0.36, 12, { ...p.oiledSteel, capBottom: false });

  // The radio towers share one articulated platform, so the sagging signal cables
  // stay attached while the masts whip under braking.
  block(
    m,
    0,
    1.0,
    0,
    1.1,
    0.18,
    1.08,
    { top: p.rustOrange, side: p.rustPlate },
    { cut: 0.26, bevel: 0.05, floor: true }
  );
  lathe(
    m,
    [0, 1.17, 0],
    [0, 1, 0],
    [
      [0, 0.48],
      [0.13, 0.42],
      [0.14, 0.45],
      [0.21, 0.45],
      [0.21, 0],
    ],
    12,
    [p.sootIron, p.weldedBrass, p.weldedBrass, p.scrapIron]
  );
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x = 0.41 * Math.sin(a),
      z = 0.41 * Math.cos(a);
    bar(m, [x, 1.32, z], [1.24 * x, 1.85, 1.24 * z], 0.065, i % 2 ? p.zinc : p.rustPlate);
    m.addBox(1.24 * x, 1.88, 1.24 * z, 0.09, 0.1, 0.09, p.strobeAmber);
  }
  const dynamo = part('radar', [0, 1.485, 0]);
  lathe(
    dynamo,
    [0, -0.12, 0],
    [0, 1, 0],
    [
      [0, 0.32],
      [0.24, 0.27],
      [0.26, 0.17],
      [0.4, 0.2],
      [0.41, 0.27],
      [0.47, 0.27],
      [0.47, 0],
    ],
    12,
    [[p.dieselEmber, p.rustPlate], p.zinc, p.oiledSteel, p.ochre, p.ochre, p.scrapIron]
  );
  const array = part('mast', [0, 0.943, 0]);
  const left = radioMast(array, p, -0.887, 0.386, 1.225);
  const back = radioMast(array, p, -0.25, -0.717, 1.617);
  const right = radioMast(array, p, 0.764, -0.286, 1.463);
  tube(array, [left, [-0.562, 1.026, -0.097], back, [0.168, 1.144, -0.478], right], 0.02, p.sootIron, 4);
  const cell = part('sealedCore', [0, 2.1, 0]);
  lathe(
    cell,
    [0, -0.24, 0],
    [0, 1, 0],
    [
      [0, 0],
      [0, 0.2],
      [0.06, 0.26],
      [0.13, 0.26],
      [0.15, 0.2],
      [0.33, 0.2],
      [0.35, 0.26],
      [0.42, 0.26],
      [0.5, 0.16],
      [0.53, 0],
    ],
    12,
    [
      p.oiledSteel,
      p.weldedBrass,
      p.weldedBrass,
      p.zinc,
      [p.dieselEmber, p.sootIron],
      p.zinc,
      p.weldedBrass,
      p.zinc,
      p.scrapIron,
    ]
  );
  return g.finish('leviathan', 1.28);
}

export function buildConvoy(shop: Shop) {
  return {
    logistics: pitBoss(shop),
    towrig: towRig(shop),
    swarmer: swarmBus(shop),
    mcv: landTrain(shop),
    leviathan: fortress(shop),
  };
}
