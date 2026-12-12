/** Communications, research and fortress architecture on sheets 06–08. */
import { addHoloRingAssembly, type BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { Scrap, turn, sides, workshop } from './scrap.js';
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
      i % 4 ? P.zinc : P.chalkStencil,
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
  body.hull(-0.49, 1.58, 0, 3.46, 0.14, 3.13, 0.22, P.zinc);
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
  body.hull(-0.47, 3.06, -1.21, 3.78, 0.25, 2.86, 0.38, P.primer);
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
      body.rod([0, y + 0.33, -0.089], [a * 0.85, y, -0.089], 0.059, P.primer);
      body.rod([0, y, -0.089], [a * 0.85, y, -0.089], 0.055, P.zinc);
      for (let i = 0; i < 3; i++)
        body.addCylinder(a * 0.816, y - i * 0.085, -0.089, 0.092, 0.11, 0.078, 6, { ...P.zinc, capBottom: false });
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
  body.addCylinder(0, 3.58, -0.089, 0.267, 0.212, 0.23, 7, P.scrapIron);
  part('emitterTip', [0, 3.858, -0.089]).addCylinder(0, 0, 0, 0.136, 0.174, 0.491, 8, P.weldArc);
  return finish();
}

function buildWonder(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wonder', 5, 5);
  rampart(body, 0.2, 8.49, 2.04);
  body.hull(0, 2.31, 0, 5.58, 2.29, 5.51, 0.58, P.zinc, 0.48);
  body.hull(0, 4.59, 0, 5.42, 0.19, 5.35, 0.56, P.primer);
  for (const a of sides) {
    for (const b of sides) {
      const x = a * 3.78,
        z = b * 3.78;
      body.hull(x, 0.2, z, 1.64, 2.99, 1.64, 0.234, P.corrugatedTin, 0.216);
      body.hull(x, 3.17, z, 1.51, 0.189, 1.51, 0.194, P.primer);
      body.hull(x, 3.34, z, 1.12, 0.613, 1.12, 0.139, P.glass);
      body.hull(x, 3.94, z, 1.52, 0.391, 1.52, 0.104, P.zinc, 0.39);
      body.flood(x, 3.96, z + 0.548, 0.179);
      body.addBox(a * 1.73, 3.44, b * 2.581, 0.303, 2.21, 0.459, { ...P.primer, rot: [-0.19 * b, 0, 0] });
    }
    for (let i = -3; i <= 3; i++) {
      body.addBox(a * 3.937, 2.465, i * 0.854, 0.49, 0.4, 0.521, P.zinc);
      body.addBox(i * 0.854, 2.465, a * 3.937, 0.521, 0.4, 0.49, P.zinc);
    }
    body.rail(0, 4.78, a * 2.571, 4.184);
  }
  body.grille(0, 3.52, 2.553, 1.47, 1.23, 4, P.ochre);
  const low = part('onlyTier1');
  low.hull(0, 4.78, 0, 3.58, 0.66, 3.48, 0.41, P.scrapIron, 0.17);
  low.grille(0, 5.089, 1.68, 2.09, 0.421, 6, P.weldArc);
  low.jib(0, 5.44, 0, 1.46, 0.71, 1.43);
  const keep = part('tier2');
  keep.hull(0, 4.78, 0, 4.25, 1.752, 4.21, 0.452, P.corrugatedTin, 0.417);
  keep.hull(0, 6.53, 0, 3.92, 0.273, 3.93, 0.481, P.zinc);
  for (const a of sides) {
    keep.jib(a * 2.16, 4.78, 1.94, a * 1.229, 0.581, 1.673);
    keep.grille(a * 0.774, 5.594, 1.976, 0.872, 0.66, 4, P.dieselEmber);
    keep.rod([a * 2.28, 2.317, -1.24], [a * 2.27, 4.62, -1.24], 0.143, P.primer);
  }
  const forge = part('tier3');
  forge.addCylinder(0, 7.273, 0, 1.122, 1.61, 0.959, 10, P.primer);
  forge.addCylinder(0, 7.983, 0, 1.01, 1.158, 0.489, 10, P.dieselEmber);
  forge.addCylinder(0, 8.25, 0, 1.19, 1.04, 0.111, 10, P.zinc);
  for (const a of sides)
    for (const b of sides) {
      const x = a * 1.871,
        z = b * 1.754;
      forge.stack(x, 4.78, z, 7.608, 0.293, true);
      forge.addPrism(x, 8.066, z, 6, 0.033, 0.211, 0.926, { ...P.dieselEmber, topOffsetX: a * 0.106 });
    }
  // Gear rim and hooked teeth float just clear of the four corner torches.
  const crown = part('crownRing', [0, 8.997, 0], null, 3);
  addHoloRingAssembly(crown, 1.854, 12, 0.219, 0.229, P.rustOrangeMatte, 0);
  for (let i = 0; i < 12; i++) {
    const t = (turn * i) / 12;
    const x = Math.sin(t),
      z = Math.cos(t);
    crown.addBox(x * 1.927, 0.24, z * 1.927, 0.247, 0.89, 0.154, { ...P.zinc, rot: [0.33, t, 0] });
    if (i % 2 === 0) crown.rod([0, 0, 0], [x * 1.811, 0, z * 1.811], 0.109, P.ochre);
  }
  const hub = part('apexCore', [0, 8.868, 0], null, 3);
  hub.addCylinder(0, 0, 0, 0.476, 0.648, 0.387, 9, P.corrugatedTin);
  hub.addPrism(0, 0.539, 0, 6, 0.058, 0.213, 0.949, P.weldArc);
  return finish([
    [-1.871, 7.608, 1.754, 3],
    [1.871, 7.608, 1.754, 3],
  ]);
}

function buildWall(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wall', 1, 1);
  body.addBox(0, 0.627, 0, 1.81, 0.847, 0.164, P.primer);
  const fence = part('onlyTier1');
  for (let i = -2; i <= 2; i++) {
    const y = i % 2 ? 0.97 : 1.12;
    fence.addBox(i * 0.355, y * 0.5 + 0.2, i % 2 ? 0.11 : 0.15, 0.339, y, 0.096, {
      ...(i % 2 ? P.zinc : P.corrugatedTin),
      rot: [0, 0, 0.035 * i],
    });
    if (i % 2)
      fence.addBox(i * 0.355, 0.741, 0.179, 0.282, 0.217, 0.043, { ...P.rustOrangeMatte, rot: [0, 0, 0.109 * i] });
    fence.addBox(i * 0.355, 1.271, 0, 0.057, 0.529, 0.06, { ...P.burntIron, rot: [-0.34, 0, 0] });
  }
  fence.rod([-0.86, 1.427, -0.06], [0.86, 1.427, -0.06], 0.039);
  for (const a of sides) fence.rod([a * 0.789, 0.244, 0.552], [a * 0.789, 1.151, 0], 0.089);
  const wall = part('tier2');
  wall.hull(0, 0.2, 0, 1.853, 1.293, 0.789, 0.109, P.corrugatedTin, 0.088);
  wall.stripes(0, 0.998, 0.392, 1.44, 0.287, 5);
  const post = part('onlyTier2');
  post.container(-0.349, 1.499, 0, 1.06, 0.707, 0.701, P.rustOrangeMatte);
  post.grille(-0.349, 1.883, 0.354, 0.733, 0.247, 3, P.glass);
  post.addBox(0.571, 1.834, 0, 0.483, 0.678, 0.572, P.glass);
  post.grille(0.562, 1.762, 0.306, 0.477, 0.279, 2, P.weldArc);
  post.addBox(0.571, 2.166, 0, 0.612, 0.098, 0.681, P.zinc);
  for (const s of sides) post.rod([0.552 + s * 0.123, 0.21, 0.464], [0.552 + s * 0.123, 1.559, 0.464], 0.036);
  for (let i = 0; i < 6; i++) post.addBox(0.552, 0.391 + i * 0.218, 0.464, 0.273, 0.044, 0.06, P.zinc);
  const bunker = part('tier3');
  bunker.hull(0, 0.2, 0, 1.793, 2.068, 1.263, 0.093, P.zinc, 0.226);
  bunker.addBox(0, 2.281, 0, 1.89, 0.283, 1.18, P.corrugatedTin);
  for (const a of sides) {
    bunker.addBox(a * 0.61, 0.946, 0.604, 0.16, 1.531, 0.261, { ...P.primer, rot: [-0.172, 0, 0] });
    bunker.flood(a * 0.64, 2.364, 0.267, 0.349, 1);
  }
  bunker.stripes(0, 2.291, 0.603, 1.83, 0.21, 6);
  bunker.stripes(0, 1.416, 0.531, 1.152, 0.261, 4);
  // Continuous wire coils stand off the top rear edge.
  const wire: [number, number, number][] = [];
  for (let i = 0; i <= 40; i++)
    wire.push([-0.811 + i * 0.04, 2.604 + 0.157 * Math.cos((turn * i) / 5), -0.273 + 0.163 * Math.sin((turn * i) / 5)]);
  bunker.addPipe(wire, 0.022, 3, { ...P.sootIron, cap: false });
  for (const a of sides) {
    bunker.addBox(0.618 * a, 2.41, -0.29, 0.114, 0.141, 0.384, P.rustOrangeMatte);
    bunker.rod([a * 0.621, 2.356, -0.26], [a * 0.621, 2.784, -0.377], 0.042);
  }
  return finish(undefined, undefined, 1.13);
}

function buildWallGate(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wallgate', 1, 1);
  body.addBox(0, 1.998, 0, 1.76, 0.18, 0.21, P.primer);
  body.stripes(0, 2, 0.119, 1.209, 0.143, 5);
  const feet = part('tier2'),
    rim = part('tier3');
  for (const a of sides) {
    body.hull(a * 0.702, 0.2, 0, 0.478, 1.332, 0.887, 0.079, P.corrugatedTin, 0.061);
    body.addBox(a * 0.702, 1.704, 0, 0.178, 0.636, 0.179, P.rustOrangeMatte);
    body.addCylinder(a * 0.701, 1.991, 0, 0.128, 0.128, 0.329, 8, { ...P.zinc, axis: 'z' });
    body.addCylinder(a * 0.706, 2.144, 0, 0.078, 0.093, 0.137, 6, P.strobeAmber);
    body.rod([a * 0.391, 1.98, 0], [a * 0.391, 0.302, 0], 0.031);
    const door = part(a === -1 ? 'gateDoorL' : 'gateDoorR', [a * 0.271, 0.861, 0]);
    door.addBox(0, 0, 0, 0.536, 1.298, 0.16, P.zinc);
    door.rod([-a * 0.248, 0.181, 0.083], [a * 0.239, 0.611, 0.083], 0.042);
    door.rod([-a * 0.248, 0.181, 0.083], [-a * 0.248, -0.61, 0.083], 0.046);
    door.stripes(0, -0.498, 0.091, 0.51, 0.141, 2);
    feet.addBox(a * 0.637, 0.53, 0.449, 0.161, 0.677, 0.426, { ...P.primer, rot: [-0.18, 0, 0] });
    rim.addBox(a * 0.703, 1.467, 0, 0.533, 0.144, 1.008, P.zinc);
    rim.rail(a * 0.881, 1.539, 0, 0.96, true, 0.261);
  }
  return finish(undefined, undefined, 1.09);
}

function buildWallTurret(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'wallturret', 1, 1);
  body.hull(0, 0.2, 0, 1.811, 1.318, 1.594, 0.282, P.corrugatedTin, 0.179);
  body.hull(0, 1.501, 0, 1.773, 0.218, 1.53, 0.381, P.zinc);
  body.grille(0, 1.034, 0.718, 0.641, 0.253, 4, P.glass);
  const brace = part('tier2'),
    parapet = part('tier3');
  for (const a of sides) {
    brace.addBox(a * 0.566, 0.692, 0.776, 0.143, 0.981, 0.171, { ...P.primer, rot: [-0.157, 0, 0] });
    parapet.addBox(a * 0.831, 1.462, 0, 0.21, 0.592, 0.832, P.rustPlate);
    parapet.rod([a * 0.841, 1.619, -0.294], [a * 0.841, 2.121, -0.294], 0.033);
  }
  const head = part('turret', [0, 1.713, 0]);
  head.addCylinder(0, 0.062, 0, 0.628, 0.717, 0.126, 8, P.scrapIron);
  head.hull(0, 0.128, 0, 1.32, 0.609, 1.27, 0.298, P.zinc, 0.119);
  head.grille(0, 0.391, 0.599, 0.644, 0.234, 2, P.burntIron);
  head.plate(-0.234, 0.748, -0.029, 0.339, 0.503, P.rustOrangeMatte);
  head.rod([-0.312, 0.698, -0.251], [-0.312, 1.134, -0.251], 0.039);
  head.addCylinder(-0.312, 1.137, -0.251, 0.043, 0.047, 0.068, 6, P.strobeEmber);
  head.flood(0.249, 0.698, -0.143, 0.176, 1);
  const barrel = part('barrel', [0, 0.396, 0.591], 'turret');
  for (const a of sides)
    barrel.addCylinder(a * 0.149, 0, 0.194, 0.051, 0.076, 0.481, 7, { ...P.oiledSteel, axis: 'z' });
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
