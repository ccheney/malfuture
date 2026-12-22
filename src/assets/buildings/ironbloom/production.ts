/**
 * Ironbloom production halls (05) and orbital yard (07).
 * Weld heads point along local +Z. All child pivots are parent-relative.
 */
import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { Foundry, sides, site } from './foundry.js';
import type { IronbloomPalette } from './palette.js';

function arm(b: Foundry, reach: number) {
  const p = b.p;
  const elbow = reach * 0.44;
  b.line([0, 0, 0], [0, 0.26, elbow], 0.18, p.gold);
  b.line([0.06, -0.05, 0], [0.06, 0.11, elbow], 0.052, p.rim);
  b.line([0, 0.26, elbow], [0, 0.13, reach * 0.8], 0.148, p.brass);
  for (const [y, z, r] of [
    [0, 0, 0.2],
    [0.26, elbow, 0.166],
    [0.13, reach * 0.8, 0.116],
  ]) {
    b.addPrism(0, y, z, 8, r, r, 0.29, { ...p.bronze, axis: 'x' });
    b.addPrism(0, y, z, 6, r * 0.61, r * 0.61, 0.34, { ...p.rim, axis: 'x' });
  }
  b.line([0, 0.13, reach * 0.8], [0, 0.01, reach - 0.04], 0.086, p.steel);
  b.addPrism(0, 0, reach - 0.02, 6, 0.036, 0.063, 0.1, { ...p.arc, axis: 'z' });
}

function factory(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'factory', 5, 3);
  b.hall(0, 0.2, -1.87, 8.37, 1.95, 1.46, p.plate, 0.25);
  b.chimney(-3.48, 2.15, -1.86, 0.39, 2.2);
  b.chimney(-2.34, 2.15, -1.86, 0.39, 2.02);
  b.panel(0, 0.98, -1.124, 4.3, 1.41, p.black);
  b.window(0, 1.24, -1.1, 4.14, 0.85, 3, p.lava);
  b.sawtooth(1.24, 2.13, -1.87, 1.02, 5.2, 0.62, 4, true);
  b.paint(0, 0.22, 0.68, 3.25, 3.93, p.iron);
  for (const s of sides) {
    b.lane(1.48 * s, 0.22, 0.68, 0.24, 3.92);
    b.paint(0.72 * s, 0.234, 0.68, 0.15, 3.92, p.black);
    b.paint(0.72 * s, 0.245, 0.68, 0.055, 3.92, p.rim);
    const side = new Foundry(p);
    side.hall(0, 0.2, 0, 3.31, 1.94, 1.56, p.iron, 0.28);
    side.door(0, 0.2, 0.81, 1.64, 1.59);
    side.window(0, 1.7, 0.93, 1.25, 0.19, 1);
    for (const k of sides) {
      side.shell(1.25 * k, 0.2, 0.81, 0.44, 1.54, 0.62, p.plate, 0.058, 0.114);
      side.addBox(1.25 * k, 1.45, 1, 0.23, 0.55, 0.1, p.red);
      side.feed(1.39 * k, 0.86, 1.26, 0.42, p.rim);
    }
    b.merge(side, 3.06 * s, 0, 0.36, 0, s * Math.PI * 0.5);
    b.addBox(s * 3.06, 2.23, 0.36, 0.36, 0.22, 3.3, p.gold);
    b.addBox(s * 3.06, 2.35, 0.36, 0.2, 0.086, 3.24, p.steel);
    // Gate pylons, striped and capped in the livery.
    b.courses(
      s * 2.24,
      0.2,
      1.78,
      0.74,
      0.82,
      0.12,
      [
        [0, 0.08, p.steel],
        [0.3, 0, p.steel],
        [1.3, -0.06, p.iron],
        [1.34, 0.06, p.gold],
        [1.52, 0.06, p.gold],
        [1.86, -0.14, p.red],
      ],
      p.chalk
    );
    b.addBox(s * 2.24, 1.02, 2.17, 0.2, 0.7, 0.09, p.hot);
    b.addBox(s * 2.24, 0.8, -0.79, 0.56, 1.16, 0.55, p.iron);
    b.feed(3.42 * s, 1.19, 2.39, 0.57);
    b.feed(3.15 * s, 1.35, 2.38, 0.57, p.plate);
    b.addBox(s * 3.06, 1.7, 2.03, 0.83, 0.28, 0.107, p.red);
    part(s < 0 ? 'bayDoorL' : 'bayDoorR', [0, 0.2, 1.94]).leaf(s * 0.56, 0, 0, 1.1, 1.28, s);
  }
  const bridge = part('gantryBridge', [0, 2.56, 0.21]);
  for (const s of sides) {
    bridge.girder(0, 0, 0.38 * s, 6.63);
    bridge.addBeveledBox(s * 3.06, 0.02, 0, 0.62, 0.5, 1.36, 0.08, p.red);
    bridge.cog(s * 3.06, 0.27, 0, 0.27);
    bridge.addBox(s * 1.62, -0.47, 0, 0.26, 0.81, 0.26, p.plate);
    bridge.addBeveledBox(s * 1.62, -0.24, 0, 0.56, 0.24, 1.04, 0.05, p.red);
    arm(part(s < 0 ? 'weldArmL' : 'weldArmR', [s * 1.62, -0.83, 0], 'gantryBridge'), 1.6);
  }
  bridge.hoist(0, 0.28, 0, 0.98);
  const strobe = part('rolloutStrobe', [0, 1.95, 2.12]);
  for (const s of sides) strobe.addBox(s * 2.18, 0, 0, 0.29, 0.15, 0.15, p.running);
  const tank = part('workUnit', [0, 0.26, 0.24]);
  tank.shell(0, 0.2, 0, 1.45, 0.37, 1.94, p.red, 0.22, 0.07, p.plate);
  tank.turn(0, 0.57, -0.16, 8, [
    [0, 0.58, p.steel],
    [0.12, 0.59, p.iron],
    [0.34, 0.39, p.red],
    [0.34, 0, p.red],
  ]);
  tank.addPrism(0, 0.79, 0.59, 8, 0.076, 0.11, 0.69, { ...p.iron, axis: 'z' });
  tank.addPrism(0, 0.94, -0.17, 8, 0.2, 0.21, 0.07, p.red);
  for (const s of sides) {
    tank.addBox(s * 0.73, 0.235, 0, 0.34, 0.46, 1.93, p.seam);
    for (const z of [-0.66, 0, 0.66]) tank.addPrism(s * 0.74, 0.21, z, 8, 0.19, 0.19, 0.36, { ...p.iron, axis: 'x' });
    tank.addBox(s * 0.72, 0.51, 0, 0.39, 0.1, 1.68, p.plate);
    tank.addBox(s * 0.54, 0.36, 0.97, 0.17, 0.11, 0.1, p.hot);
  }
  return finish([
    [-3.48, 4.35, -1.86],
    [-2.34, 4.17, -1.86],
  ]);
}

function droidbay(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'droidbay', 3, 4);
  // One great barrel vault over the pressing hall, and a glazed kiln front below it.
  b.courses(
    0,
    0.2,
    -2.36,
    4.97,
    1.88,
    0.12,
    [
      [0, 0.06, p.steel],
      [0.24, 0, p.steel],
      [1.7, 0, p.iron],
      [1.74, 0.08, p.gold],
      [1.88, 0.08, p.gold],
    ],
    p.steel
  );
  b.vault(0, 2.08, -2.36, 4.9, 1.9, 0.92, 4);
  b.shell(0, 0.21, -1.41, 2.21, 2.34, 0.89, p.plate, 0.14, 0.14, p.red);
  b.window(0, 1.25, -0.96, 1.48, 1.73, 3, p.lava);
  b.paint(0, 0.22, 0.94, 2.86, 5.18, p.steel);
  for (const s of sides) {
    const x = s * 2.06;
    b.hall(x, 0.2, 0.32, 1.12, 1.48, 3.96, p.plate, 0.21);
    b.courses(
      x,
      0.2,
      2.23,
      1.42,
      1.74,
      0.36,
      [
        [0, 0.06, p.steel],
        [0.26, 0, p.steel],
        [1.42, -0.12, p.iron],
        [1.46, 0, p.steel],
        [1.6, 0, p.chalk],
        [1.98, -0.32, p.red],
      ],
      p.red
    );
    b.feed(x, 0.94, 3.31, 0.57, p.plate);
    b.feed(x + s * 0.35, 1.13, 3.29, 0.62);
    b.window(x, 1.36, 2.93, 0.26, 0.44, 1);
    b.grille(x, 1.68, 0.2, 0.56, 0.76);
    b.addBox(x, 1.78, -0.92, 0.72, 0.24, 0.58, p.gold);
    b.tower(x, 1.92, -0.92, 0.27, 1.09, 3, p.plate);
    b.addPrism(x, 3.2, -2.36, 6, 0.024, 0.043, 0.62, p.steel);
    b.addBox(x, 3.52, -2.36, 0.13, 0.13, 0.13, p.pilot);
    b.addBox(s * 1.24, 0.72, 0.1, 0.41, 1.04, 0.62, p.steel);
    arm(part(s < 0 ? 'fabArmL' : 'fabArmR', [s * 1.24, 1.2, 0.1]), 1.2);
    b.paint(s * 0.68, 0.24, 1.94, 0.14, 3.26, p.rim);
  }
  const loading = new Foundry(p);
  loading.door(0, 0.2, 0, 1.48, 1.21);
  loading.window(0, 1.29, 0.13, 0.93, 0.13, 1);
  for (const k of sides) loading.addBox(k * 1.03, 0.9, 0.08, 0.24, 1.44, 0.18, { ...p.iron, rot: [-0.15, 0, 0] });
  b.merge(loading, -2.62, 0, 0.017, 0, -Math.PI / 2);
  b.addBeveledBox(0, 3.06, -0.92, 4.7, 0.36, 0.4, 0.05, p.red);
  b.caution(0, 3.24, -0.92, 3.6, 0.26, 13);
  b.addBox(0, 1.78, 2.36, 3.3, 0.34, 0.51, p.red);
  b.caution(0, 1.96, 2.36, 3.21, 0.32, 12);
  b.window(0, 1.79, 2.63, 1.37, 0.11, 1, p.running);
  const gate = part('musterGate', [0, 0.94, 2.36]);
  for (let i = 0; i < 5; i++) gate.addBox(0, i * 0.271 - 0.55, 0, 3.31, 0.25, 0.17, i === 4 ? p.red : p.iron);
  const lift = part('podLift', [0, 0.32, 0.66]);
  lift.shell(0, -0.09, 0, 1.76, 0.19, 1.81, p.steel, 0.31, 0, p.plate);
  lift.grille(0, 0.1, 0, 1.03, 1.03);
  const droid = part('workDroid', [0, 0.12, 0], 'podLift');
  for (const s of sides) {
    droid.addBox(0.42 * s, 0.23, 0, 0.26, 0.44, 1.13, p.seam);
    for (const z of [-0.34, 0.34]) droid.addPrism(0.42 * s, 0.23, z, 8, 0.2, 0.2, 0.28, { ...p.plate, axis: 'x' });
  }
  droid.shell(0, 0.25, 0, 0.96, 0.38, 1.16, p.plate, 0.16, 0.09);
  droid.shell(0, 0.63, -0.06, 0.71, 0.29, 0.66, p.red, 0.11, 0.04);
  droid.window(0, 0.78, 0.28, 0.47, 0.086, 1, p.arc);
  return finish();
}

function helipad(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'helipad', 4, 3);
  const x = -0.82;
  for (const s of sides) {
    b.addBox(x, 0.31, s * 1.69, 4.17, 0.22, 0.46, p.steel);
    b.caution(x, 0.42, s * 1.69, 3.91, 0.23, 12);
    for (const end of sides) {
      b.line([x + 1.81 * end, 0.32, s * 1.66], [x - 1.81 * end, 1.14, s * 1.66], 0.162, p.plate);
      b.addBox(x + 2.07 * end, 0.66, s * 1.77, 0.22, 0.93, 0.23, p.iron);
    }
    b.addPrism(x, 0.74, s * 1.66, 8, 0.24, 0.24, 0.44, { ...p.steel, axis: 'z' });
  }
  const deck = part('liftDeck', [x, 1.73, 0.02]);
  deck.courses(
    0,
    -0.2,
    0,
    5.31,
    4.75,
    0.62,
    [
      [0, -0.24, p.steel],
      [0.14, 0, p.steel],
      [0.36, 0, p.red],
    ],
    p.iron
  );
  // Landing roundel, large enough to read from any zoom.
  const disc = (r0: number, r1: number, y: number, mat = p.red) =>
    deck.turn(
      0,
      y,
      0,
      16,
      [
        [0, r0, mat],
        [0, r1, mat],
      ],
      Math.PI / 16
    );
  disc(1.96, 1.78, 0.176, p.chalk);
  disc(1.78, 0, 0.178, p.red);
  for (const s of sides) {
    deck.caution(0, 0.16, s * 2.24, 4, 0.16, 18);
    deck.lane(s * 2.48, 0.17, 0, 0.14, 3.56);
    for (const k of sides) {
      deck.addBox(s * 2.09, 0.24, k * 1.92, 0.16, 0.15, 0.15, p.running);
      deck.addBox(s * 2.07, -0.63, 1.77 * k, 0.12, 1.03, 0.14, p.rim);
    }
    deck.paint(s * 0.56, 0.19, 0, 0.32, 1.9, p.chalk);
    deck.rail(s * 2.56, 0.16, 0, 1.9, true);
    deck.addPrism(s * 1.45, 0.32, -1.54, 8, 0.25, 0.34, 0.34, p.bronze);
    arm(part(s < 0 ? 'umbilicalL' : 'umbilicalR', [s * 1.45, 0.55, -1.54], 'liftDeck'), 1.7);
  }
  deck.ladder(-1.61, -1.03, 2.51, 1.17);
  deck.paint(0, 0.19, 0, 0.8, 0.32, p.chalk);
  const air = part('workAir', [0, 0.19, 0.18], 'liftDeck');
  air.shell(0, 0.21, 0, 0.82, 0.4, 2.46, p.plate, 0.22, 0.08);
  air.shell(0, 0.59, 0.55, 0.64, 0.27, 0.96, p.bronze, 0.12, 0.1, p.rim);
  air.addBox(0, 0.71, 0.96, 0.36, 0.22, 0.08, { ...p.lava, rot: [-0.53, 0, 0] });
  air.addBox(0, 0.45, -1.41, 0.29, 0.25, 1.08, p.iron);
  air.addBox(0, 0.52, -1.76, 1.51, 0.1, 0.38, p.rim);
  for (const s of sides) {
    air.addBox(s * 0.77, 0.44, -0.16, 1.15, 0.14, 0.58, { ...p.plate, rot: [0, s * 0.25, 0] });
    air.hoop(s * 1.26, 0.53, -0.24, 0.42, 0.13, 0.19, p.plate, 10);
    for (let i = 0; i < 3; i++)
      air.addBox(s * 1.26, 0.53, -0.24, 0.077, 0.072, 0.72, { ...p.steel, rot: [0, (i * Math.PI) / 3, 0] });
    air.addBox(s * 0.7, 0.71, -1.76, 0.09, 0.53, 0.4, { ...p.red, rot: [-0.3, 0, 0] });
    air.addBox(0.26 * s, 0.12, 0, 0.11, 0.23, 1.23, p.steel);
  }
  b.turn(2.54, 0.2, 0.1, 8, [
    [0, 1, p.steel],
    [0.26, 0.96, p.gold],
    [0.34, 0.76, p.steel],
    [1.3, 0.68, p.plate],
    [1.32, 0.76, p.steel],
    [1.72, 0.74, p.red],
    [1.76, 0.66, p.steel],
    [2.24, 0.7, p.plate],
    [2.46, 1.04, p.steel],
    [2.58, 0.96, p.chalk],
    [3.06, 1.08, p.lava],
    [3.1, 1.22, p.steel],
    [3.24, 1.22, p.chalk],
    [3.5, 0.62, p.red],
    [3.5, 0, p.red],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = Math.PI * i * 0.25 + 0.393;
    b.addBox(2.54 + Math.cos(a), 3.03, 0.1 + Math.sin(a), 0.095, 0.57, 0.074, p.steel);
  }
  b.feed(2.89, 1.06, 1.31, 0.78);
  b.pipe(
    [
      [1.82, 0.22, 1.43],
      [1.49, 0.22, 1.71],
      [1.22, 0.22, 1.71],
      [0.72, 0.22, 2.17],
      [0.33, 0.22, 2.17],
    ],
    0.1,
    p.bronze
  );
  b.door(2.54, 0.2, 0.84, 0.65, 0.96);
  b.addBox(3.14, 4.0, -0.42, 0.06, 1.2, 0.07, p.steel);
  b.addBox(3.14, 4.62, -0.42, 0.14, 0.11, 0.14, p.pilot);
  const radar = part('radar', [2.54, 3.7, 0.1]);
  radar.addPrism(0, 0.21, 0, 8, 0.09, 0.26, 0.41, p.steel);
  radar.addPrism(0, 0.48, 0, 10, 0.42, 0.13, 0.24, { ...p.rim, rot: [0.97, 0, 0] });
  return finish();
}

function repairbay(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'repairbay', 4, 3);
  b.hall(0, 0.2, -1.76, 6.61, 1.72, 1.34, p.iron, 0.19);
  b.hall(2.61, 0.2, 0.53, 1.4, 1.72, 3.29, p.plate, 0.19);
  b.window(-0.38, 1.38, -1.05, 4.96, 0.32, 5);
  b.door(2.61, 0.2, 2.18, 0.91, 1.27);
  b.feed(3.14, 1.21, 2.47, 0.62, p.bronze);
  for (const x of [-2.56, -1.79, 0.74, 1.33]) b.feed(x, 0.99, -0.63, 0.57);
  b.paint(-0.36, 0.225, 0.85, 2.52, 3.07, p.seam);
  for (const s of sides) {
    b.lane(-0.36 + s * 1.18, 0.23, 0.85, 0.14, 3.07);
    b.addBox(-0.36 + s * 0.77, 0.26, 0.85, 0.11, 0.09, 3.08, p.rim);
    b.girder(-0.45, 2.35, 0.58 + s * 1.14, 5.92);
    for (const x of [-3.18, 2.23]) b.addBeveledBox(x, 2.42, 0.58 + s * 1.14, 0.5, 0.44, 0.46, 0.06, p.red);
    for (const x of [-3.18, 2.23]) b.tower(x, 0.2, 0.58 + s * 1.14, 0.24, 2.11, 4);
  }
  for (let i = 0; i < 6; i++) {
    const x = i < 4 ? i * 1.43 - 2.39 : 2.61;
    const z = i < 4 ? -1.73 : i === 4 ? -0.56 : 1.35;
    b.shell(x, 1.9, z, 1.02, 0.12, 0.9, p.steel, 0.16, 0.04, p.iron);
    b.hoop(x, 2.03, z, 0.33, 0.09, 0.03, p.chalk, 8);
    const drone = part('droneSlot' + i, [x, 2.21, z]);
    drone.shell(0, -0.12, 0, 0.43, 0.24, 0.7, p.red, 0.086, 0.045);
    drone.addBox(0, 0.04, 0.33, 0.29, 0.12, 0.13, p.arc);
    drone.addBox(0, 0.04, -0.38, 0.11, 0.16, 0.41, p.steel);
    for (const s of sides) {
      drone.line([0, 0, 0], [s * 0.42, 0.06, -0.07], 0.081, p.plate);
      drone.addPrism(s * 0.4, 0.12, -0.08, 6, 0.18, 0.17, 0.09, p.iron);
      drone.addBox(s * 0.4, 0.18, -0.08, 0.47, 0.04, 0.07, p.rim);
    }
  }
  b.hall(-2.35, 0.2, 1.72, 0.84, 0.65, 0.81, p.plate, 0.126);
  b.grille(-2.35, 0.85, 1.72, 0.42, 0.43);
  b.feed(-2.35, 0.51, 2.37, 0.31, p.bronze);
  b.hall(-2.26, 0.2, -0.12, 0.89, 0.53, 0.78, p.iron, 0.12);
  b.window(-2.26, 0.51, 0.28, 0.63, 0.116, 2);
  const crane = part('crane', [-0.36, 2.68, 0.58]);
  for (const s of sides) crane.girder(0.38 * s, 0, 0, 2.86, true);
  crane.addBeveledBox(0, 0.32, 0, 1.2, 0.34, 0.94, 0.08, p.red);
  crane.cog(0, 0.49, 0, 0.36);
  const printer = part('fabPrinter', [0, 0, 0], 'crane');
  printer.line([0, 0.29, 0], [0, -0.77, 0], 0.075, p.steel);
  printer.addPrism(0, -0.76, 0, 8, 0.22, 0.29, 0.32, p.gold);
  printer.addPrism(0, -0.99, 0, 6, 0.16, 0.073, 0.19, p.arc);
  return finish();
}

// The flight renderer supplies the parked vehicle. Both catch pins, the
// carriage and the mount must use the same coordinates as the flying stages.
function launchpad(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'launchpad', 4, 4);
  const mount = LAUNCHPAD_STACK.mountY;
  b.paint(0, 0.21, 0.86, 5.61, 2.03, p.seam);
  for (const s of sides) {
    b.paint(s * 1.87, 0.22, 0.69, 0.88, 1.13, p.lava);
    b.rail(s * 2.22, 0.21, -0.22, 1.83);
    for (let i = 0; i < 3; i++) b.addBox(s * 1.91, 0.23, 0.28 + i * 0.42, 1.24, 0.08, 0.14, p.iron);
  }
  b.turn(0, 0.2, 0, 12, [
    [0, 1.66, p.steel],
    [(mount - 0.2) * 0.35, 1.56, p.steel],
    [mount - 0.2, 1.42, p.red],
    [mount - 0.2, 1.13, p.chalk],
    [mount - 0.24, 1.06, p.bronze],
    [mount - 0.24, 0, p.seam],
  ]);
  b.hoop(0, mount - 0.043, 0, 0.91, 0.112, 0.08, p.pulse);
  b.tower(0, 0.2, -2.47, 1.23, 7.91, 8, p.plate);
  b.hall(0, 0.2, -2.49, 1.74, 1.09, 1.81, p.iron, 0.24);
  b.door(0, 0.2, -1.56, 0.73, 0.84);
  for (const s of sides) {
    b.line([s * 1.13, 0.26, -2.83], [s * 0.56, 2.95, -2.83], 0.126, p.iron);
    b.addBox(s * 0.52, 4.23, -1.81, 0.12, 7.72, 0.14, p.rim);
  }
  for (const s of sides) {
    b.rail(s * 2.09, 0.204, 1.96, 1.66);
    b.paint(s * 1.85, 0.211, 2.59, 1.12, 0.027, p.steel);
  }
  b.courses(
    0,
    7.74,
    -2.47,
    1.42,
    1.42,
    0.12,
    [
      [0, 0, p.steel],
      [0.12, 0.12, p.steel],
      [0.3, 0.12, p.chalk],
      [0.42, 0.02, p.red],
    ],
    p.red
  );
  // Swing decks wrap the lattice in livery colour where a crew would stand.
  for (const y of [2.62, 5.18])
    b.courses(
      0,
      y,
      -2.47,
      1.4,
      1.4,
      0.12,
      [
        [0, 0, p.steel],
        [0.06, 0.12, p.steel],
        [0.44, 0.12, p.red],
        [0.5, 0.12, p.chalk],
      ],
      p.steel
    );
  b.tower(-2.52, 0.59, -1.64, 0.39, 3.53, 6, p.plate);
  b.hall(-2.52, 0.2, -1.64, 1.13, 0.73, 1.19, p.iron, 0.19);
  b.window(-2.52, 0.52, -1.01, 0.74, 0.26, 3);
  b.addBox(-2.52, 4.29, -1.64, 0.11, 0.49, 0.11, p.pilot);
  b.tower(2.39, 0.2, 2.81, 0.59, 3.88, 6, p.bronze);
  b.turn(2.39, 0.2, 2.17, 8, [
    [0, 0.69, p.iron],
    [0.35, 0.55, p.steel],
    [0.4, 0.31, p.plate],
    [2.23, 0.31, p.rim],
    [2.39, 0.33, p.gold],
    [3.71, 0.31, p.plate],
    [4.41, 0.056, p.rim],
    [4.41, 0, p.pilot],
  ]);
  for (const s of sides) b.line([2.39 + s * 0.53, 0.28, 2.17], [2.39 + s * 0.28, 1.5, 2.17], 0.116, p.steel);
  b.addBox(2.39, 2.56, 2.54, 0.85, 0.16, 0.93, p.brass);
  b.grille(-2.33, 0.2, 2.68, 1.08, 0.67);
  const carriage = part('catchCarriage', [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]);
  carriage.shell(0, -0.23, -0.33, 1.82, 0.47, 1.64, p.bronze, 0.09, 0, p.gold);
  carriage.addBox(0, 0, 0.35, 1.88, 0.39, 0.27, p.iron);
  for (const s of sides) {
    const catchArm = part(s < 0 ? 'chopstickL' : 'chopstickR', [s * 0.58, 0, 0.25], 'catchCarriage');
    catchArm.addBox(0, 0, 1.07, 0.23, 0.29, 2.21, p.gold);
    catchArm.addBox(s * 0.08, 0.018, 1.12, 0.14, 0.16, 1.85, p.bronze);
    catchArm.addPrism(0, 0.02, 0.14, 8, 0.18, 0.19, 0.32, p.plate);
    catchArm.addBox(-s * 0.08, 0, 2.16, 0.26, 0.24, 0.28, p.iron);
  }
  const weld = part('weldRing', [0, mount + 0.16, 0]);
  weld.hoop(0, 0, 0, 1.2, 0.19, 0.22, p.gold);
  weld.hoop(0, 0.06, 0, 1.09, 0.1, 0.09, p.arc);
  for (const s of sides) weld.addBox(1.22 * s, 0, 0, 0.39, 0.29, 0.37, p.plate);
  const crane = part('payloadCrane', [0, 8.11, -2.47]);
  crane.addPrism(0, 0.16, 0, 8, 0.27, 0.44, 0.43, p.steel);
  const jib = new Foundry(p);
  jib.jib(0, 0.48, 0, 3.63, 1.63);
  crane.merge(jib, 0, 0, 0, 0, -0.82);
  const arm = part('umbilicalArm', [-2.52, 3.39, -1.64]);
  arm.addBox(0.94, 0.04, 0.51, 2.33, 0.22, 0.24, { ...p.plate, rot: [0, -0.52, 0] });
  arm.addBox(1.92, 0.04, 1.07, 0.32, 0.36, 0.35, p.red);
  return finish();
}
export function buildIronbloomProductionBuildings(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  return {
    factory: factory(ctx, p),
    droidbay: droidbay(ctx, p),
    helipad: helipad(ctx, p),
    repairbay: repairbay(ctx, p),
    launchpad: launchpad(ctx, p),
  };
}
