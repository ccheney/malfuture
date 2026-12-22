/** Communications, research and fortress architecture on sheets 06–08. */
import { addHoloRingAssembly, type BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { flat, Scrap, turn, sides, workshop } from './scrap.js';
import { rampart } from './yard.js';

/** Dished panels with an open lip and three feed struts. */
function receiver(m: Scrap, x: number, y: number, z: number, r: number, yaw: number) {
  const { P } = m;
  const bowl = new Scrap(P);
  const at = (i: number, d: number, depth: number): [number, number, number] => [
    Math.sin((turn * i) / 12) * d,
    Math.cos((turn * i) / 12) * d,
    depth,
  ];
  for (let i = 0; i < 12; i++) {
    bowl.addQuad(
      at(i, 0.22, 0),
      at(i, 1, 0.34),
      at(i + 1, 1, 0.34),
      at(i + 1, 0.22, 0),
      i % 3 ? P.chalkStencil : P.rustOrangeMatte,
      [0, 0, 1]
    );
    bowl.addQuad(at(i, 0.22, 0), at(i, 1, 0.34), at(i + 1, 1, 0.34), at(i + 1, 0.22, 0), P.corrugatedTin, [0, 0, -1]);
    bowl.rod(at(i, 1, 0.34), at(i + 1, 1, 0.34), 0.044);
    if (i % 4 === 0) bowl.rod(at(i, 0.84, 0.29), [0, 0, 1.06], 0.038);
  }
  bowl.addCylinder(0, 0, 0, 0.231, 0.11, 0.19, 8, { ...P.scrapIron, axis: 'z' });
  bowl.addCylinder(0, 0, 1.05, 0.072, 0.091, 0.17, 6, { ...P.strobeAmber, axis: 'z' });
  m.merge(bowl, { pos: [x, y, z], rot: [-0.59, yaw, 0], scale: r });
}

function buildRadar(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'radar', 3, 2);
  body.hull(-0.49, 0.2, 0, 3.13, 1.39, 2.92, 0.239, P.corrugatedTin, 0.091);
  body.hull(-0.49, 1.58, 0, 3.46, 0.14, 3.13, 0.22, P.zinc, 0, P.chalkStencil);
  body.plate(-0.49, 1.73, 0, 2.5, 2.1, P.ochre);
  body.rail(-0.49, 1.72, 1.46, 2.96);
  body.rail(-1.99, 1.72, 0, 2.65, true);
  body.grille(-0.52, 0.85, 1.46, 1.16, 1.12, 3, P.zinc);
  body.tower(-0.49, 1.72, 0, 2.11, 0.77, 3.31, 4, 0.09);
  body.hull(1.81, 0.2, -0.44, 1.73, 1.63, 1.89, 0.15, P.primer);
  body.roof(1.81, 1.78, -0.44, 2, 0.52, 2.09);
  body.grille(1.81, 1.26, 0.53, 1.38, 0.49, 3, P.glass);
  body.addBox(1.26, 0.592, 1.07, 0.89, 0.774, 0.871, P.scrapIron);
  body.grille(1.26, 0.63, 1.529, 0.649, 0.411, 4, P.zinc);
  body.addPipe(
    [
      [1.26, 0.22, 1.417],
      [0.46, 0.306, 1.71],
      [0.08, 0.43, 1.24],
    ],
    0.072,
    5,
    P.sootIron
  );
  body.rod([2.31, 1.59, -0.74], [2.31, 3.27, -0.74], 0.039);
  for (let i = 0; i < 3; i++) body.addBox(2.31, 3.16 - i * 0.23, -0.74, 0.57, 0.042, 0.041, P.zinc);
  const mast = part('azimuthBase', [-0.49, 5.01, 0]);
  mast.addCylinder(0, 0.143, 0, 0.551, 0.7, 0.295, 8, P.primer);
  mast.rod([0, 0.28, 0], [0, 2.03, 0], 0.072, P.zinc);
  mast.rod([-0.81, 0.85, -0.46], [0.82, 0.86, 0.46], 0.096);
  for (const a of sides) {
    mast.addBox(a * 0.37, 1.55, 0, 0.122, 0.63, 0.11, P.zinc);
    mast.rod([0, 1.55, 0], [a * 0.37, 1.55, 0], 0.051);
  }
  receiver(mast, -0.82, 0.88, -0.44, 0.538, -1.66);
  receiver(part('dish', [0.75, 0.83, 0.45], 'azimuthBase'), 0, 0, 0, 1.133, 0.97);
  receiver(body, -1.07, 3.36, 0.79, 0.459, -0.47);
  const core = part('uplinkCore', [-0.49, 3.43, 0]);
  core.addCylinder(0, 0, 0, 0.219, 0.301, 0.67, 7, P.strobeAmber);
  addHoloRingAssembly(core, 0.443, 7, 0.099, 0.11, P.hazardAmber, 0);
  return finish();
}

function buildTech(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'tech', 4, 3);
  body.hull(-0.47, 0.2, -1.21, 3.55, 2.88, 2.76, 0.33, P.corrugatedTin, 0.14);
  body.hull(-0.47, 3.06, -1.21, 3.78, 0.25, 2.86, 0.38, P.ochre, 0, P.zinc);
  body.hoop(-0.47, 3.322, -1.094, 1.08, 1.3, 16, P.rustOrangeMatte);
  for (const a of sides) body.plate(-0.47 + a * 1.6, 3.32, -0.5, 0.4, 1, P.ochre);
  body.hull(-1.61, 0.2, 1.11, 3.57, 1.57, 2.31, 0.14, P.primer);
  body.roof(-1.61, 1.74, 1.11, 3.83, 0.782, 2.57);
  body.grille(-1.66, 0.978, 2.291, 2.22, 1.19, 6, P.scrapIron);
  body.grille(-1.66, 1.88, 2.357, 0.82, 0.31, 2, P.weldArc);
  body.container(2.32, 0.2, -0.34, 2.02, 1.34, 3.44, P.rustOrangeMatte);
  body.container(2.34, 1.58, -0.01, 1.98, 1.16, 2.31);
  body.grille(2.27, 2.23, 1.173, 1.36, 0.388, 4, P.glass);
  body.tarp(0.821, 0.2, 1.43, 1.23, 1.48, 1.74);
  body.crate(0.627, 0.2, 1.481, 0.714);
  body.drum(-3.37, 0.2, -0.548, 0.268);
  body.drum(-3.08, 0.2, -1.29, 0.277);
  for (const a of sides) {
    const x = -0.47 + a * 0.67;
    body.stack(x, 3.31, -2.28, 4.73, 0.156);
    body.addPipe(
      [
        [x, 0.52, 0.71],
        [x, 2.81, 0.551],
        [x, 3.41, 0.39],
        [x, 3.44, -0.801],
      ],
      0.101,
      6,
      P.zinc
    );
  }
  body.jib(-2.96, 1.982, 0.96, -0.51, 1.32, 1.63);
  body.jib(2.56, 2.78, -0.438, 0.855, 1.678, 1.411, true);
  const ring = part('ring', [-0.47, 3.58, -1.094]);
  body.addCylinder(-0.47, 3.375, -1.094, 1, 0.967, 0.127, 12, P.sootIron);
  addHoloRingAssembly(ring, 0.94, 12, 0.147, 0.184, P.zinc, 0);
  for (const a of sides) ring.addBox(0, 0, 0.94 * a, 0.441, 0.211, 0.163, P.rustOrange);
  addHoloRingAssembly(part('innerRing', [-0.47, 3.62, -1.094]), 0.622, 9, 0.123, 0.117, P.weldedBrass, 0);
  const coil = part('researchCore', [-0.47, 3.64, -1.094]);
  coil.addCylinder(0, 0, 0, 0.241, 0.363, 0.38, 8, P.dieselEmber);
  coil.addCylinder(0, 0.21, 0, 0.314, 0.346, 0.071, 8, P.zinc);
  return finish([
    [-1.14, 4.73, -2.28],
    [0.2, 4.73, -2.28],
  ]);
}

function buildRelayPylon(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'relay_pylon', 1, 1);
  body.tower(0, 0.2, -0.089, 1.15, 0.31, 3.29, 4, 0.072);
  body.addBox(0.37, 0.73, 0.59, 0.638, 0.89, 0.417, P.corrugatedTin);
  body.grille(0.37, 0.84, 0.812, 0.472, 0.31, 4, P.zinc);
  body.addPipe(
    [
      [0.39, 0.5, 0.59],
      [0.31, 0.37, 0.85],
      [-0.73, 0.24, 0.848],
    ],
    0.041,
    4,
    P.sootIron
  );
  for (const a of sides)
    for (const y of [2.21, 2.93]) {
      body.addBox(a * 0.45, y + 0.03, -0.089, 0.86, 0.13, 0.17, flat(P.ochre));
      body.rod([0, y + 0.36, -0.089], [a * 0.8, y + 0.06, -0.089], 0.06, P.zinc);
      for (let i = 0; i < 3; i++)
        body.addCylinder(a * 0.79, y - 0.05 - i * 0.09, -0.089, 0.1, 0.13, 0.08, 7, {
          ...P.chalkStencil,
          capBottom: false,
        });
      body.addPipe(
        [
          [a * 0.816, y - 0.192, -0.089],
          [a * 0.729, y - 0.33, 0.39],
          [a * 0.829, y - 0.346, 0.89],
        ],
        0.024,
        3,
        P.sootIron
      );
    }
  addHoloRingAssembly(part('ring', [0, 2.61, -0.085]), 0.278, 7, 0.093, 0.113, P.rustOrange, 0);
  part('tetherCore', [0, 1.663, -0.089]).addCylinder(0, 0, 0, 0.151, 0.121, 1.54, 7, P.weldedBrass);
  body.addCylinder(0, 3.58, -0.089, 0.4, 0.3, 0.2, 10, P.rustOrangeMatte);
  part('emitterTip', [0, 3.858, -0.089]).addCylinder(0, 0, 0, 0.136, 0.174, 0.491, 8, P.weldArc);
  return finish();
}

function buildWonder(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wonder', 5, 5);
  rampart(body, 0.2, 8.49, 2.04);
  body.hull(0, 2.31, 0, 5.58, 2.29, 5.51, 0.58, P.rustPlate, 0.48);
  body.hull(0, 4.59, 0, 5.42, 0.19, 5.35, 0.56, P.zinc, 0, P.rustOrangeMatte);
  // Terrace lanes, a war-painted face and leaning girders on all four sides.
  body.around(4, (m) => {
    m.plate(0, 2.33, 3.42, 4.9, 0.72, P.rustOrangeMatte);
    m.plate(0, 2.34, 3.42, 1.1, 0.72, P.chalkStencil);
    m.grin(2.62, 2.7, 2.9, 1.72, 0.2);
    for (const x of [-2.3, -0.78, 0.78, 2.3]) m.spike(x, 2.2, 4, 1.05, 0.3, 0, 0.42);
  });
  // Four striped ribs climb from the terrace corners and meet at the forge.
  const rib = [
    [4.44, 2.2],
    [4.2, 3.5],
    [3.62, 4.68],
    [2.78, 5.6],
    [1.7, 6.12],
  ] as const;
  body.around(4, (m) => m.arch(rib, 0.62, 0.42, [P.rustPlate, P.chalkStencil]), 0, 0, 0, turn / 8);
  for (const a of sides)
    for (const b of sides) {
      const x = a * 3.86,
        z = b * 3.86;
      body.hull(x, 0.2, z, 1.62, 3.1, 1.62, 0.26, a === b ? P.corrugatedTin : P.zinc, 0.18);
      body.hull(x, 3.3, z, 1.06, 0.62, 1.06, 0.18, P.weldArc);
      body.tent(x, 4.06, z, 1.66, 0.9);
      if (b > 0) body.flag(x, 4.8, z, 1.5, 1.05, a > 0 ? 2.4 : 0.7);
    }
  // The first forge is a squat furnace in a ring of girders. Later stages build the keep over it.
  const low = part('onlyTier1');
  low.hull(0, 4.78, 0, 3.86, 1.18, 3.86, 0.62, P.corrugatedTin, 0.3);
  low.addCylinder(0, 6.26, 0, 1.12, 1.4, 0.64, 12, P.rustPlate);
  low.addCylinder(0, 6.62, 0, 1.26, 1.26, 0.16, 12, P.ochre);
  low.addCylinder(0, 6.71, 0, 0.92, 0.92, 0.05, 12, P.dieselEmber);
  low.around(8, (m, i) => m.spike(0, 5.9, 1.42, i % 2 ? 1.5 : 2, 0.27, 0, 0.36, i % 2 ? P.zinc : P.chalkStencil));
  low.around(4, (m) => m.grille(0, 5.42, 1.86, 1.7, 0.5, 4, P.weldArc));
  const keep = part('tier2');
  keep.hull(0, 4.78, 0, 4.25, 1.752, 4.21, 0.452, P.corrugatedTin, 0.417);
  keep.hull(0, 6.53, 0, 3.92, 0.273, 3.93, 0.481, P.zinc, 0, P.rustOrangeMatte);
  for (const a of sides) {
    keep.jib(a * 2.16, 4.78, 1.94, a * 1.229, 0.581, 1.673);
    keep.rod([a * 2.28, 2.317, -1.24], [a * 2.27, 4.62, -1.24], 0.143, P.primer);
  }
  keep.around(4, (m) => {
    m.grille(0, 5.6, 1.98, 2.3, 0.7, 5, P.dieselEmber);
    for (const s of sides) m.spike(s * 1.1, 6.76, 1.72, 0.95, 0.24, 0, 0.3);
  });
  const forge = part('tier3');
  forge.addCylinder(0, 7.273, 0, 1.122, 1.61, 0.959, 12, P.rustPlate);
  forge.addCylinder(0, 7.983, 0, 1.01, 1.158, 0.489, 12, P.dieselEmber);
  forge.addCylinder(0, 8.25, 0, 1.24, 1.04, 0.13, 12, P.ochre);
  for (const a of sides)
    for (const b of sides) {
      const x = a * 1.871,
        z = b * 1.754;
      forge.stack(x, 4.78, z, 7.608, 0.293, true);
      forge.addPrism(x, 8.066, z, 6, 0.033, 0.211, 0.926, { ...P.dieselEmber, topOffsetX: a * 0.106 });
    }
  // Gear rim and hooked teeth float just clear of the four corner torches.
  const crown = part('crownRing', [0, 8.997, 0], null, 3);
  addHoloRingAssembly(crown, 1.854, 12, 0.3, 0.26, P.rustOrangeMatte, 0);
  crown.around(12, (m, i) => {
    m.spike(0, -0.1, 1.93, 1.02, 0.24, 0, 0.34, i % 2 ? P.zinc : P.chalkStencil);
    if (i % 2 === 0) m.rod([0, 0, 0], [0, 0, 1.811], 0.109, P.ochre);
  });
  const hub = part('apexCore', [0, 8.868, 0], null, 3);
  hub.addCylinder(0, 0, 0, 0.476, 0.648, 0.387, 9, P.corrugatedTin);
  hub.addPrism(0, 0.539, 0, 6, 0.058, 0.213, 0.949, P.weldArc);
  return finish([
    [-1.871, 7.608, 1.754, 3],
    [1.871, 7.608, 1.754, 3],
  ]);
}

/** Sheets of armour welded on at odd angles, one per side. */
function patchwork(m: Scrap, y: number, r: number, w: number, h: number) {
  const { P } = m;
  m.around(4, (f, i) => {
    f.addBox(i % 2 ? 0.08 : -0.06, y, r, w, h, 0.1, {
      ...flat([P.zinc, P.ochre, P.chalkStencil, P.zinc][i]),
      rot: [0, 0, i % 2 ? 0.1 : -0.08],
    });
  });
}

/** Square forts, because a wall tile never turns to follow its neighbours. */
function buildWall(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wall', 1, 1);
  body.hull(0, 0.2, 0, 1.62, 0.34, 1.62, 0.3, P.scrapIron, 0.08);
  const fort = part('onlyTier1');
  fort.hull(0, 0.5, 0, 1.3, 0.72, 1.3, 0.24, P.rustPlate, 0.1, P.rustOrangeMatte);
  patchwork(fort, 0.78, 0.62, 0.62, 0.42);
  fort.plate(0, 1.23, 0, 0.42, 0.42, P.chalkStencil);
  fort.around(4, (m) => m.spike(0, 0.82, 0.66, 0.86, 0.21, 0, 0.26), 0, 0, 0, turn / 8);
  const wall = part('tier2');
  wall.hull(0, 0.5, 0, 1.52, 1.02, 1.52, 0.26, P.corrugatedTin, 0.1);
  const post = part('onlyTier2');
  patchwork(post, 0.78, 0.735, 0.7, 0.4);
  post.container(0, 1.52, 0, 1.2, 0.62, 0.92, P.rustOrangeMatte);
  post.grille(0, 1.86, 0.47, 0.8, 0.26, 3, P.weldArc);
  post.around(4, (m) => m.spike(0, 1.3, 0.8, 0.8, 0.19, 0, 0.22), 0, 0, 0, turn / 8);
  const bunker = part('tier3');
  bunker.hull(0, 0.2, 0, 1.74, 1.96, 1.74, 0.34, P.zinc, 0.14);
  bunker.hull(0, 2.1, 0, 1.66, 0.24, 1.66, 0.36, P.ochre, 0, P.rustOrangeMatte);
  bunker.around(4, (m) => {
    m.stripes(0, 0.62, 0.86, 1.02, 0.3, 4);
    m.addBox(0, 1.3, 0.83, 0.84, 0.6, 0.12, { ...flat(P.rustPlate), rot: [-0.07, 0, 0] });
    m.panel(0, 1.42, 0.9, 0.6, 0.17, P.weldArc);
  });
  bunker.around(4, (m) => m.spike(0, 1.9, 0.92, 1.02, 0.22, 0, 0.2), 0, 0, 0, turn / 8);
  bunker.hull(0, 2.34, 0, 0.72, 0.2, 0.72, 0.18, P.chalkStencil);
  return finish(undefined, undefined, 1.13);
}

function buildWallGate(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wallgate', 1, 1);
  body.addBox(0, 2.02, 0, 1.76, 0.26, 0.34, P.rustPlate);
  body.plate(0, 2.156, 0, 1.2, 0.3, P.rustOrangeMatte);
  body.stripes(0, 2.02, 0.178, 1.16, 0.2, 5);
  const feet = part('tier2'),
    rim = part('tier3');
  for (const a of sides) {
    body.hull(a * 0.7, 0.2, 0, 0.52, 1.5, 1.04, 0.1, a > 0 ? P.zinc : P.corrugatedTin, 0.05, P.ochre);
    body.addBox(a * 0.7, 1.86, 0, 0.26, 0.4, 0.3, P.zinc);
    for (const b of sides) body.spike(a * 0.78, 1.52, b * 0.4, 0.72, 0.17, a * 0.1, b * 0.16);
    body.addCylinder(a * 0.7, 2.2, 0, 0.12, 0.14, 0.14, 8, P.strobeAmber);
    const door = part(a === -1 ? 'gateDoorL' : 'gateDoorR', [a * 0.271, 0.861, 0]);
    door.addBox(0, 0, 0, 0.536, 1.298, 0.18, P.rustOrangeMatte);
    for (const f of sides) {
      const face = new Scrap(P);
      face.addQuad(
        [-0.25, -0.24, 0.1],
        [-0.25, 0, 0.1],
        [0.25, 0.42, 0.1],
        [0.25, 0.18, 0.1],
        flat(P.chalkStencil),
        [0, 0, 1]
      );
      face.stripes(0, -0.498, 0.1, 0.51, 0.2, 2);
      door.merge(face, { scale: [a * f, 1, 1], rot: [0, f > 0 ? 0 : turn / 2, 0] });
    }
    feet.addBox(a * 0.7, 0.53, 0.56, 0.3, 0.68, 0.3, { ...P.primer, rot: [-0.18, 0, 0] });
    feet.addBox(a * 0.7, 0.53, -0.56, 0.3, 0.68, 0.3, { ...P.primer, rot: [0.18, 0, 0] });
    rim.addBox(a * 0.7, 1.66, 0, 0.58, 0.16, 1.12, flat(P.chalkStencil));
    for (const b of sides) rim.addBox(a * 0.7, 1.3, b * 0.53, 0.3, 0.22, 0.08, P.weldArc);
  }
  return finish(undefined, undefined, 1.09);
}

function buildWallTurret(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wallturret', 1, 1);
  body.hull(0, 0.2, 0, 1.76, 1.3, 1.76, 0.38, P.corrugatedTin, 0.2);
  body.hull(0, 1.46, 0, 1.62, 0.22, 1.62, 0.42, P.zinc, 0, P.ochre);
  patchwork(body, 0.74, 0.8, 0.7, 0.54);
  const brace = part('tier2'),
    parapet = part('tier3');
  brace.around(
    4,
    (m) => m.addBox(0, 0.66, 0.96, 0.24, 1, 0.3, { ...P.rustPlate, rot: [-0.2, 0, 0] }),
    0,
    0,
    0,
    turn / 8
  );
  parapet.around(4, (m) => m.spike(0, 1.3, 0.9, 0.8, 0.2, 0, 0.12), 0, 0, 0, turn / 8);
  const head = part('turret', [0, 1.713, 0]);
  head.addCylinder(0, 0.04, 0, 0.62, 0.72, 0.16, 12, P.scrapIron);
  head.hull(0, 0.12, -0.06, 1.34, 0.62, 1.3, 0.34, P.rustPlate, 0.16, P.rustOrangeMatte);
  head.addBox(0, 0.4, 0.56, 1.06, 0.5, 0.18, { ...flat(P.zinc), rot: [-0.2, 0, 0] });
  head.plate(0, 0.755, -0.12, 0.24, 0.7, P.chalkStencil);
  for (const a of sides) head.spike(a * 0.56, 0.36, 0.5, 0.62, 0.15, a * 0.22, 0.2);
  head.rod([-0.36, 0.66, -0.34], [-0.36, 1.14, -0.34], 0.045);
  head.addCylinder(-0.36, 1.15, -0.34, 0.06, 0.06, 0.09, 6, P.strobeEmber);
  const barrel = part('barrel', [0, 0.396, 0.591], 'turret');
  for (const a of sides) {
    barrel.addCylinder(a * 0.22, 0, 0.26, 0.1, 0.13, 0.62, 8, { ...P.corrugatedTin, axis: 'z' });
    barrel.addCylinder(a * 0.22, 0, 0.56, 0.15, 0.15, 0.18, 8, { ...P.ochre, axis: 'z' });
    barrel.addCylinder(a * 0.22, 0, 0.66, 0.08, 0.08, 0.03, 8, { ...P.sootIron, axis: 'z' });
  }
  return finish(undefined, undefined, 1.178);
}

export function buildRustbornTechAndWalls(ctx: BuildingBuilderContext, P: RustbornPalette) {
  return {
    radar: buildRadar(ctx, P),
    tech: buildTech(ctx, P),
    relay_pylon: buildRelayPylon(ctx, P),
    wonder: buildWonder(ctx, P),
    wall: buildWall(ctx, P),
    wallgate: buildWallGate(ctx, P),
    wallturret: buildWallTurret(ctx, P),
  };
}
