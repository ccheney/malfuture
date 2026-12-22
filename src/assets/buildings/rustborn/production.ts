/** Workshops on sheet 05 and the tower crane on sheet 07. */
import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import { addHoloRingAssembly, type BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { Scrap, sides, turn, workshop } from './scrap.js';

function tool(m: Scrap, len: number) {
  const { P } = m;
  for (const t of [0, 0.56]) m.addCylinder(0, t * 0.31, t * len, 0.157, 0.157, 0.32, 8, { ...P.scrapIron, axis: 'x' });
  m.rod([0, 0, 0], [0, 0.18, len * 0.56], 0.124, P.hazardAmber);
  m.rod([0, 0.18, len * 0.56], [0, 0, len * 0.87], 0.104, P.rustPlate);
  m.rod([0, 0, len * 0.87], [0, 0, len], 0.073, P.zinc);
  m.addBox(0, 0, len, 0.084, 0.082, 0.111, P.weldArc);
  m.addPipe(
    [
      [0.11, 0, 0],
      [0.11, 0.27, len * 0.42],
      [0.11, 0.14, len * 0.63],
      [0.063, 0, len * 0.84],
    ],
    0.037,
    4,
    P.sootIron
  );
}

/** A faceted barrel vault made from overlapping curved ribs and corrugated patches. */
function vault(m: Scrap, z: number, depth: number, shutters?: readonly [Scrap, Scrap]) {
  const { P } = m;
  const nodes = [
    [0, 3.25],
    [0.97, 3.18],
    [1.88, 2.89],
    [2.53, 2.31],
    [2.86, 1.55],
  ];
  for (const a of sides)
    for (let i = 0; i < 4; i++) {
      const [x, y] = nodes[i],
        [u, v] = nodes[i + 1],
        w = Math.hypot(u - x, v - y);
      const sheet = new Scrap(P);
      sheet.addBox(0, 0, 0, w + 0.062, 0.188, depth, P.burntIron);
      for (let k = -1; k <= 1; k++) {
        const mat = [P.rustPlate, P.corrugatedTin, P.primer, P.rustOrangeMatte, P.zinc][
          (i + 2 * k + (a === 1 ? 5 : 7)) % 5
        ];
        sheet.plate(0, 0.101, (k * depth) / 3, w - 0.013, depth / 3 - 0.015, mat);
        if (mat === P.corrugatedTin)
          for (let j = -1; j <= 1; j++)
            sheet.plate(j * w * 0.24, 0.112, (k * depth) / 3, 0.036, depth / 3 - 0.015, P.scrapIron);
      }
      for (const b of sides)
        sheet.rod([-w / 2, 0.07, b * depth * 0.49], [w / 2, 0.07, b * depth * 0.49], 0.051, P.zinc);
      const rib = shutters && i < 2 ? shutters[a === -1 ? 0 : 1] : m;
      rib.merge(sheet, (a * (x + u)) / 2, (y + v) / 2, z, 0, 0, a * Math.atan2(v - y, u - x));
    }
}

function buildFactory(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'factory', 5, 3);
  vault(body, -1.95, 1.19);
  const shutters = [part('driveRoofL'), part('driveRoofR')] as const;
  vault(body, 1.945, 0.61, shutters);
  body.addBox(0, 1.39, -2.32, 4.66, 2.38, 0.31, P.primer);
  body.plate(0, 0.228, 0.3, 4.54, 5.09, P.scrapIron);
  for (const a of sides) {
    // Each half of the front gable nests behind its fixed shoulder.
    const hood = shutters[a === -1 ? 0 : 1];
    hood.addBox(a * 0.811, 2.501, 2.169, 1.611, 1.086, 0.149, P.rustPlate);
    hood.grille(a * 0.683, 2.565, 2.255, 1.18, 0.51, 5);
    hood.addBox(a * 0.785, 2.006, 2.246, 1.576, 0.128, 0.147, P.zinc);
    body.addBox(a * 1.993, 2.402, 1.97, 0.879, 0.561, 0.27, P.primer);
    body.addBox(a * 2.65, 1.01, -0.15, 0.48, 1.62, 4.61, P.primer);
    body.addBox(a * 1.938, 1.19, 1.899, 1.588, 1.97, 0.447, P.rustPlate);
    body.addBox(a * 2.43, 2.32, -0.1, 0.21, 0.19, 3.69, P.zinc);
    body.addBox(a * 0.83, 0.27, 0.32, 0.094, 0.077, 5.06, P.zinc);
    for (const t of [-1, 0, 1]) {
      body.addBox(a * 2.59, 1.31, t * 1.16, 0.62, 2.19, 0.139, P.corrugatedTin);
      body.addBox(a * 2.91, 1.07, t * 1.16 - 0.47, 0.075, 0.47, 0.75, P.sootIron);
      for (let k = -2; k <= 2; k++)
        body.addBox(a * 2.95, 1.07, t * 1.16 - 0.47 + 0.134 * k, 0.05, 0.381, 0.059, P.corrugatedTin);
    }
    body.stack(a * 1.99, 2.62, -1.96, 3.97, 0.117);
    body.exhaust(a * 2.31, 2.37, -1.63, 1.25, 0.11);
    const door = part(a === -1 ? 'bayDoorL' : 'bayDoorR', [a * 0.599, 1.112, 2.326]);
    door.addBox(0, 0, 0, 1.18, 1.639, 0.141, P.corrugatedTin);
    for (let i = -3; i <= 3; i++) door.panel(i * 0.157, 0, 0.086, 0.063, 1.58, P.scrapIron);
    for (const t of [-0.702, 0, 0.702]) door.stripes(0, t, 0.101, 1.16, t === 0 ? 0.34 : 0.169, 4);
    tool(part(a === -1 ? 'weldArmL' : 'weldArmR', [a * 1.62, -0.21, 0], 'gantryBridge'), 1.75);
  }
  body.hull(3.68, 0.2, -1.43, 1.8, 1.92, 2.25, 0.151, P.rustPlate);
  body.engine(3.68, 2.12, -1.43, 1.02);
  part('drivePiston', [3.68, 3.08, -1.43]).addBox(0, 0, 0, 0.53, 0.24, 1.68, P.hazardAmberMatte);
  body.tarp(3.76, 0.2, 1.02, 1.91, 1.54, 1.79);
  body.crate(3.41, 0.2, 1.04, 0.77);
  body.drum(4.3, 0.2, 1.31, 0.27);
  body.addCylinder(-3.59, 0.86, 0.29, 0.646, 0.646, 2.57, 10, { ...P.primer, axis: 'z' });
  for (const z of [-0.65, 1.19]) body.addCylinder(-3.59, 0.86, z, 0.695, 0.695, 0.139, 10, { ...P.zinc, axis: 'z' });
  body.crate(-3.73, 0.2, -1.73, 0.83);
  for (const x of [-3.56, -4.19]) body.drum(x, 0.2, 2.08, 0.269);
  const bridge = part('gantryBridge', [0, 2.49, 0]);
  bridge.rod([-1.44, 0.011, -0.091], [1.44, 0.011, -0.091], 0.045, P.zinc);
  for (const a of sides) {
    bridge.addBox(a * 1.938, 0, 0, 1.293, 0.24, 0.26, P.rustOrange);
    bridge.addBox(a * 1.938, 0.13, 0, 1.294, 0.06, 0.39, P.zinc);
    bridge.addBox(a * 1.62, -0.064, 0, 0.41, 0.46, 0.44, P.scrapIron);
  }
  const lamp = part('rolloutStrobe', [0, 1.909, 2.393]);
  for (const a of sides) lamp.addBox(a * 1.38, 0, 0, 0.22, 0.15, 0.13, P.strobeAmber);
  const vehicle = part('workUnit', [0, 0.29, 0]);
  vehicle.hull(0, 0.26, 0, 1.59, 0.37, 2.29, 0.19, P.rustOrange);
  vehicle.hull(0, 0.63, -0.22, 1.32, 0.52, 1.2, 0.12, P.glass, 0.137);
  vehicle.addBox(0, 1.19, -0.22, 1.12, 0.11, 1.04, P.zinc);
  vehicle.grille(0, 0.52, 1.17, 0.78, 0.32, 5);
  for (const a of sides)
    for (const b of sides)
      vehicle.addCylinder(a * 0.829, 0.324, b * 0.73, 0.318, 0.318, 0.29, 9, { ...P.sootIron, axis: 'x' });
  return finish([
    [-1.99, 3.97, -1.96],
    [1.99, 3.97, -1.96],
  ]);
}

function buildDroidBay(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'droidbay', 3, 4);
  body.container(-1.93, 0.2, -1.69, 1.43, 1.16, 3.33);
  body.container(-1.91, 1.39, -1.98, 1.47, 1.15, 2.77, P.rustOrangeMatte);
  body.container(1.42, 1.87, -2.61, 2.38, 1.22, 1.58);
  body.addBox(1.43, 1.77, -2.57, 2.79, 0.17, 2.24, P.zinc);
  body.rail(1.49, 1.85, -1.54, 2.55);
  body.addBox(1.21, 0.96, -2.65, 1.79, 1.54, 1.65, P.scrapIron);
  body.stairs(2.28, 0.2, -0.34, 0.8, 1.58, 2.34);
  body.tower(0.97, 3.13, -2.77, 0.58, 0.15, 1.11, 2, 0.061);
  const antenna = part('radar', [2.04, 3.15, -2.66]);
  antenna.rod([0, 0, 0], [0, 0.35, 0], 0.061);
  antenna.addCylinder(0, 0.49, 0, 0.43, 0.13, 0.35, 10, { ...P.zinc, axis: 'z', rot: [-0.83, 0, 0] });
  antenna.rod([0, 0.53, 0], [0, 0.97, 0.37], 0.039);
  // Riveted furnace with an arched, incandescent mouth and feed tray.
  body.hull(-0.25, 0.2, -1.57, 2.08, 1.59, 2.31, 0.19, P.corrugatedTin);
  body.hull(-0.25, 1.79, -1.57, 2.08, 0.71, 2.31, 0.17, P.primer, 0.4);
  body.stack(-0.25, 2.5, -1.57, 4.61, 0.31);
  for (const a of sides) {
    body.addPipe(
      [
        [-0.25 + a * 0.83, 1.28, -1.45],
        [-0.25 + a * 1.11, 1.47, -1.45],
        [-0.25 + a * 1.11, 2.17, -1.45],
        [-0.25 + a * 1.56, 2.31, -1.67],
      ],
      0.121,
      6,
      P.zinc
    );
    body.addBox(a * 1.5, 0.82, 0.74, 0.42, 1.22, 0.54, P.primer);
    tool(part(a === -1 ? 'fabArmL' : 'fabArmR', [a * 1.5, 1.52, 0.74]), 1.25);
    body.addBox(a * 1.13, 0.99, 2.81, 0.22, 1.57, 0.19, P.zinc);
    body.addBox(a * 1.13, 1.81, 2.81, 0.23, 0.18, 0.21, P.strobeAmber);
    body.addBox(a * 1.06, 0.238, 1.37, 0.15, 0.053, 3.41, P.ochre);
  }
  body.addCylinder(-0.25, 0.991, -0.39, 0.749, 0.741, 0.231, 12, { ...P.scrapIron, axis: 'z' });
  body.addCylinder(-0.25, 0.99, -0.26, 0.589, 0.589, 0.07, 12, { ...P.dieselEmber, axis: 'z' });
  body.addBox(-0.25, 0.66, -0.16, 1.04, 0.14, 0.72, P.zinc);
  body.plate(0, 0.236, 1.73, 1.99, 3.92, P.sootIron);
  body.stripes(0, 0.25, 3.56, 2.23, 0.29, 8, true);
  for (const a of sides) body.drum(-2.19, 0.2, 1.52 + a * 0.38, 0.283);
  const lift = part('podLift', [0, 0.408, 1.11]);
  lift.addBox(0, 0, 0, 1.96, 0.19, 1.69, P.corrugatedTin);
  lift.stripes(0, 0.104, 0.69, 1.91, 0.21, 6, true);
  const bot = part('workDroid', [0, 0.096, 0], 'podLift');
  bot.addBox(0, 0.39, 0, 0.68, 0.48, 0.68, P.rustOrange);
  bot.hull(0, 0.633, 0, 0.93, 0.39, 0.59, 0.11, P.zinc);
  bot.grille(0, 0.839, 0.303, 0.71, 0.241, 2, P.weldArc);
  for (const a of sides) bot.addBox(a * 0.411, 0.147, 0, 0.266, 0.31, 1.09, P.sootIron);
  const gate = part('musterGate', [0, 0.98, 2.81]);
  gate.addBox(0, 0, 0, 2.11, 0.571, 0.129, P.scrapIron);
  gate.stripes(0, 0, 0.071, 2.11, 0.29, 8);
  return finish([[-0.25, 4.61, -1.57]]);
}

function buildHelipad(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'helipad', 4, 3);
  // Control loft: a glazed cab under a striped big top, reached by one long stair.
  body.hull(2.63, 0.2, -1.85, 1.5, 1.42, 1.5, 0.2, P.corrugatedTin);
  body.tower(2.63, 1.62, -1.85, 1.24, 1.24, 1.09, 1, 0.11);
  body.stairs(3.22, 0.2, -0.15, 0.71, 1.59, 2.31);
  body.hull(2.63, 2.68, -1.85, 2.3, 0.22, 2.02, 0.3, P.zinc, 0, P.ochre);
  body.hull(2.63, 2.89, -1.85, 1.62, 0.86, 1.4, 0.2, P.weldArc, -0.12);
  body.around(4, (m) => m.addBox(0, 3.32, 0.84, 0.16, 0.86, 0.16, P.rustPlate), 2.63, 0, -1.85, turn / 8);
  body.tent(2.63, 3.94, -1.85, 2.3, 0.78);
  const radar = part('radar', [2.21, 3.97, -1.63]);
  radar.addCylinder(0, 0.36, 0, 0.07, 0.1, 0.72, 6, P.scrapIron);
  radar.addCylinder(0, 0.72, 0, 0.42, 0.12, 0.28, 10, { ...P.chalkStencil, axis: 'z', rot: [-0.51, 0, 0] });
  // Landing ring around the lift well.
  body.plate(0, 0.227, 0.35, 3.51, 3.51, P.sootIron);
  body.hoop(0, 0.24, 0.35, 2.1, 2.42, 16, P.ochre);
  const deck = part('liftDeck', [0, 0.69, 0.35]);
  deck.hull(0, -0.11, 0, 3.4, 0.22, 3.4, 0.98, P.zinc, 0, P.asphalt);
  deck.hoop(0, 0.118, 0, 1.24, 1.5, 16, P.rustOrangeMatte);
  for (const a of sides) {
    deck.plate(a * 0.46, 0.122, 0, 0.32, 1.7, P.chalkStencil);
    body.rod([a * 1.266, 0.213, 1.51], [-a * 1.266, 0.71, 1.51], 0.086, P.corrugatedTin);
    body.addBox(a * 2.21, 0.791, -0.99, 0.46, 1.21, 0.5, P.rustPlate);
    body.panel(a * 2.21, 1, -0.73, 0.32, 0.276, P.weldArc);
    tool(part(a === -1 ? 'umbilicalL' : 'umbilicalR', [a * 2.21, 1.36, -0.99]), 1.86);
    body.addPipe(
      [
        [a * 2.21, 0.98, -0.91],
        [a * 2.61, 0.73, -0.67],
        [a * 2.72, 0.25, -0.11],
        [a * 2.49, 0.263, 0.68],
        [a * 1.71, 0.26, 0.97],
      ],
      0.063,
      5,
      P.sootIron
    );
    body.stripes(a * 2.32, 0.235, 2.53, 1.94, 0.4, 5, true);
    for (const b of sides) body.addCylinder(a * 3.4, 0.303, b * 2.39, 0.12, 0.17, 0.2, 7, P.strobeAmber);
    body.addBox(-3.05, 0.34, -1.75 + a * 0.6, 1.1, 0.28, 0.2, P.scrapIron);
  }
  deck.plate(0, 0.122, 0, 0.62, 0.32, P.chalkStencil);
  // Fuel tanker shell and a windsock stand on the quiet side of the pad.
  body.addCylinder(-3.05, 0.94, -1.75, 0.56, 0.56, 1.5, 12, { ...P.rustOrangeMatte, axis: 'z' });
  body.addCylinder(-3.05, 0.94, -1.75, 0.58, 0.58, 0.44, 12, { ...P.chalkStencil, axis: 'z' });
  for (const a of sides) body.addCylinder(-3.05, 0.94, -1.75 + a * 0.82, 0.3, 0.5, 0.16, 12, { ...P.zinc, axis: 'z' });
  body.rod([-3.2, 0.2, 0.7], [-3.2, 2.5, 0.7], 0.06, P.zinc);
  for (let i = 0; i < 4; i++)
    body.addCylinder(-3.2, 2.42 - i * 0.05, 0.92 + i * 0.32, 0.25 - i * 0.035, 0.285 - i * 0.035, 0.32, 8, {
      ...(i % 2 ? P.chalkStencil : P.ochre),
      axis: 'z',
    });
  const plane = part('workAir', [0, 0.128, 0], 'liftDeck');
  plane.hull(0, 0.114, 0, 1.11, 0.561, 2.32, 0.34, P.rustOrange, 0.14);
  plane.hull(0, 0.664, 0.24, 0.76, 0.228, 0.94, 0.17, P.glass, 0.127);
  plane.addBox(0, 0.421, -0.19, 2.83, 0.149, 0.644, P.zinc);
  for (const a of sides) {
    plane.addCylinder(a * 1.24, 0.57, -0.16, 0.403, 0.36, 0.35, 10, P.scrapIron);
    plane.addCylinder(a * 1.24, 0.751, -0.16, 0.304, 0.31, 0.041, 10, P.sootIron);
    plane.addBox(a * 1.24, 0.78, -0.16, 0.56, 0.071, 0.106, P.ochre);
    plane.addBox(a * 0.39, 0.116, 0, 0.12, 0.218, 1.32, P.oiledSteel);
  }
  return finish();
}

function buildRepairBay(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'repairbay', 4, 3);
  body.plate(0, 0.22, 0, 1.97, 4.41, P.primer);
  body.plate(0, 0.232, 0, 1.65, 4.08, P.sootIron);
  for (const a of sides) {
    body.tarp(a * 3, 0.2, -1.06, 1.59, 1.52, 2.43);
    body.addBox(a * 2.07, 2.91, 0, 0.231, 0.272, 4.79, P.primer);
    body.addBox(a * 2.07, 3.07, 0, 0.36, 0.065, 4.83, P.zinc);
    body.addBox(0, 3.21, a * 1.09, 4.77, 0.214, 0.22, P.primer);
    body.addBox(0, 3.34, a * 1.09, 4.77, 0.051, 0.36, P.zinc);
    for (const b of sides) {
      body.addBox(a * 2.07, 1.54, b * 2.11, 0.23, 2.72, 0.31, P.primer);
      body.addBox(a * 2.07, 0.278, b * 2.11, 0.49, 0.161, 0.52, P.scrapIron);
      body.rod([a * 2.07, 2.15, b * 2.11], [a * 2.07, 2.88, b * 1.36], 0.069);
      body.crate(a * 3.11, 0.2, -1.31 + b * 0.474, 0.74);
    }
    body.drum(a * 3.37, 0.2, 1.33);
    body.drum(a * 2.91, 0.2, 0.89, 0.26, P.hazardAmber);
    body.rod([a * 0.484, 0.247, 1.12], [a * 0.484, 0.247, 2], 0.054, P.zinc);
    for (let i = 0; i < 3; i++) {
      body.addBox((i - 1) * 1.19, 3.067, a * 1.09, 0.353, 0.244, 0.331, P.corrugatedTin);
      body.addBox((i - 1) * 1.19, 2.998, a * 1.09, 0.142, 0.117, 0.349, P.strobeAmber);
    }
  }
  for (let i = 0; i < 4; i++) body.plate(0, 0.249, 1.16 + i * 0.26, 0.91, 0.076, P.zinc);
  const crane = part('crane', [-2.91, 0.2, 2.11]);
  crane.jib(0, 0, 0, 1.76, -0.42, 2.05);
  const printer = part('fabPrinter', [0, 2.91, 0]);
  body.addBox(0, 3.14, 0, 0.22, 0.18, 2.28, P.corrugatedTin);
  printer.addBox(0, -0.04, 0, 0.62, 0.54, 0.53, P.scrapIron);
  printer.addCylinder(0, -0.48, 0, 0.18, 0.073, 0.41, 6, P.dieselEmber);
  for (let i = 0; i < 6; i++) {
    const drone = part('droneSlot' + i, [((i % 3) - 1) * 1.19, 2.586, i < 3 ? -1.09 : 1.09]);
    drone.addBox(0, 0.283, 0, 0.142, 0.542, 0.159, P.corrugatedTin);
    drone.hull(0, -0.32, 0, 0.667, 0.474, 0.69, 0.118, P.hazardAmberMatte, 0.07);
    drone.grille(0, -0.13, 0.304, 0.391, 0.26, 2, P.weldArc);
    for (const a of sides)
      drone.addPipe(
        [
          [a * 0.19, -0.25, 0],
          [a * 0.384, -0.499, 0],
          [a * 0.218, -0.686, 0.146],
        ],
        0.061,
        5,
        P.oiledSteel
      );
  }
  return finish();
}

function buildLaunchpad(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { part, body, finish } = workshop(ctx, P, 'launchpad', 4, 4);
  const y = LAUNCHPAD_STACK.mountY;
  body.hull(0, 0.2, 0, 6.57, y - 0.2, 6.66, 0.4, P.corrugatedTin, 0.14);
  body.plate(0, y + 0.009, 0, 2.95, 3.71, P.sootIron);
  body.plate(0, y + 0.018, 0, 2.61, 3.36, P.scrapIron);
  body.addCylinder(0, 9.891, -2.61, 0.099, 0.119, 0.192, 8, P.strobeEmber);
  body.tower(0, y, -2.61, 1.66, 1.17, 7.31, 6, 0.129);
  for (const a of sides) {
    body.addBox(a * 0.51, 4.21, -1.85, 0.117, 7.34, 0.117, P.zinc);
    body.stripes(0, y + 0.022, a * 1.67, 2.88, 0.23, 9, true);
    body.rail(a * 3.04, y, 0.58, 3.66, true);
    body.flood(a * 3.02, y, 2.73, 1.76, 3);
    for (let i = 0; i < 3; i++)
      body.addPipe(
        [
          [a * (1.45 + i * 0.51), y - 0.02, 3.07],
          [a * (1.45 + i * 0.51), y + 0.018, 3.45],
          [a * (1.45 + i * 0.51), 0.216, 3.67],
        ],
        0.09,
        5,
        P.zinc
      );
  }
  body.container(-2.33, y, 1.13, 1.04, 0.93, 1.87);
  body.addBox(0, y - 0.14, 3.31, 1.59, 0.11, 1.09, { ...P.zinc, rot: [0.331, 0, 0] });
  // High boom runs across the back of the pad to keep the stack's flight path clear.
  body.hull(0, 7.84, -2.61, 1.81, 0.73, 1.76, 0.2, P.hazardAmber);
  body.grille(0, 8.26, -1.704, 1.41, 0.44, 3, P.glass);
  body.tower(0, 8.59, -2.61, 0.72, 0.18, 1.24, 2, 0.079);
  for (const s of sides) {
    const z = -2.61 + s * 0.271;
    body.rod([-3.39, 8.61, z], [3.57, 8.61, z], 0.099, P.primer);
    body.rod([-3.39, 9.13, z], [3.57, 9.13, z], 0.087, P.ochre);
    for (let i = 0; i < 14; i++)
      body.rod(
        [-3.34 + i * 0.491, 8.614 + 0.514 * (i % 2), z],
        [-3.34 + (i + 1) * 0.491, 9.128 - 0.514 * (i % 2), z],
        0.064,
        P.corrugatedTin
      );
    body.rod([s * 3.22, 9.13, -2.61], [0, 9.83, -2.61], 0.042, P.oiledSteel);
  }
  body.addBox(-3.27, 8.73, -2.61, 0.77, 0.98, 0.96, P.zinc);
  body.rod([3.24, 8.78, -2.61], [3.24, 6.72, -2.61], 0.049);
  part('drivePiston', [3.24, 6.69, -2.61]).crate(0, -0.54, 0, 0.681);
  const carriage = part('catchCarriage', [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]);
  carriage.addBox(0, 0, 0, 1.6, 0.53, 0.72, P.primer);
  carriage.stripes(0, 0, 0.364, 1.56, 0.29, 6);
  for (const a of sides) {
    const fork = part(a === -1 ? 'chopstickL' : 'chopstickR', [a * 0.58, 0, 0.25], 'catchCarriage');
    fork.addBox(0, 0, 1.12, 0.235, 0.286, 2.32, P.hazardAmber);
    fork.addBox(0, 0.171, 1.12, 0.295, 0.079, 2.32, P.zinc);
    fork.addBox(-a * 0.081, 0, 2.22, 0.313, 0.381, 0.197, P.rustPlate);
  }
  const ring = part('weldRing', [0, y + 0.12, 0]);
  addHoloRingAssembly(ring, 1.18, 10, 0.16, 0.24, P.hazardAmber, 0);
  for (let i = 0; i < 4; i++)
    ring.addBox(Math.cos((i * turn) / 4), 0, Math.sin((i * turn) / 4), 0.19, 0.19, 0.19, P.weldArc);
  part('payloadCrane', [2.69, y, 0.78]).jib(0, 0, 0, -1.64, 0.39, 2.94, true);
  const arm = part('umbilicalArm', [-0.55, 3.05, -2]);
  arm.rod([0, 0, 0], [0.35, 0.13, 1.28], 0.117, P.zinc);
  arm.addBox(0.35, 0.14, 1.32, 0.29, 0.331, 0.29, P.rustOrange);
  return finish();
}

export function buildRustbornProduction(ctx: BuildingBuilderContext, P: RustbornPalette) {
  return {
    factory: buildFactory(ctx, P),
    droidbay: buildDroidBay(ctx, P),
    helipad: buildHelipad(ctx, P),
    repairbay: buildRepairBay(ctx, P),
    launchpad: buildLaunchpad(ctx, P),
  };
}
