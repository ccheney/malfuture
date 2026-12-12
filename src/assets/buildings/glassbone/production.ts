/** Sheets 01, 05 and 07. The fabrication stages are laid out along +Z. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette } from './palette.js';
import {
  aerial,
  dais,
  guideway,
  halo,
  hangar,
  mirror,
  paint,
  quarter,
  rib,
  ring,
  roof,
  servo,
  sides,
  structure,
} from './architecture.js';

export function buildGlassboneProduction(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function factory() {
    const { body, part, finish } = structure(ctx, p, 'factory', 5, 3);
    const canopy = new MeshBuilder();
    hangar(canopy, p, true);
    body.merge(canopy, 0, 0, -0.58);
    guideway(body, p, 2.87, -1.37, 2.85);
    for (const s of sides) {
      for (let i = 0; i < 9; i++)
        body.addBox(s * 1.34, 0.26, -0.08 + i * 0.314, 0.18, 0.028, 0.13, { ...p.gold, rot: [0, -0.51 * s, 0] });
      body.addPipe(
        [
          [s * 2.62, 0.65, 0.3],
          [s * 2.87, 0.29, 0.62],
          [s * 2.87, 0.29, 1.48],
          [s * 2.56, 0.29, 1.76],
          [s * 1.83, 0.29, 1.76],
        ],
        0.062,
        5,
        p.ink
      );
      body.addBox(1.82 * s, 0.295, 1.04, 0.61, 0.18, 2.7, p.carbon);
      paint(body, 1.82 * s, 0.4, 1.04, 0.062, 2.67, p.cyan);
      const leaf = part(s < 0 ? 'bayDoorL' : 'bayDoorR', s * 1.094, 0.32, 1.98);
      rib(
        leaf,
        [
          [0, 0, 0.61, 0.34],
          [0.55, 0, 0.52, 0.28],
          [0.81, 0, 0.36, 0.23],
        ],
        p.white,
        p.carbon,
        p.team
      );
      leaf.addBox(0, 0.81, 0, 0.28, 0.076, 0.16, p.flow);
    }
    const stage = part('gantryBridge', 0, 0.405, 0.84);
    stage.addBox(0, 0, 0, 3.94, 0.1, 0.48, p.slate);
    for (const s of sides) {
      stage.addPrism(s * 1.82, 0.081, 0, 8, 0.32, 0.43, 0.22, p.steel);
      const arm = part(s < 0 ? 'weldArmL' : 'weldArmR', s * 1.42, 1.64, 0, 'gantryBridge');
      const joint = new MeshBuilder();
      servo(joint, p);
      stage.addPipe(
        [
          [s * 1.82, 0.19, 0],
          [s * 1.54, 0.65, 0],
          [s * 1.42, 1.64, 0],
        ],
        0.163,
        6,
        p.steel
      );
      arm.merge(joint, { rot: [0, -quarter, 0], scale: [1.53, 1, 0.9] });
    }
    body.addBeveledBox(0, 0.44, 0.87, 1.8, 0.23, 1.84, 0.096, p.carbon);
    paint(body, 0, 0.567, 0.87, 1.57, 1.68, p.blue);
    for (let i = 0; i < 10; i++) paint(body, 0, 0.576, 0.114 + 0.167 * i, 1.44, 0.091, p.flow);
    const tank = part('workUnit', 0, 0.58, 0.87);
    tank.addPrism(0, 0.19, 0, 6, 0.61, 0.73, 0.27, { ...p.steel, aspectZ: 1.22 });
    for (const s of sides) {
      tank.addBeveledBox(s * 0.58, 0.19, 0.03, 0.28, 0.28, 1.57, 0.054, p.white);
      tank.addBox(s * 0.58, 0.34, 0.03, 0.14, 0.05, 1.27, p.team);
    }
    tank.addPrism(0, 0.46, -0.15, 6, 0.31, 0.49, 0.32, p.carbon);
    tank.addBox(0, 0.51, 0.42, 0.12, 0.13, 0.87, p.white);
    tank.addBox(0, 0.59, 0.56, 0.06, 0.04, 0.55, p.cyan);
    part('rolloutStrobe', 0, 2.19, 0.998).addBox(0, 0, 0, 0.41, 0.082, 0.076, p.strobe);
    // Floor terminal at the edge of the apron.
    body.addBox(-3.78, 0.51, 0.63, 0.87, 0.63, 0.51, p.steel);
    body.addBox(-3.78, 0.875, 0.62, 0.74, 0.32, 0.21, { ...p.glass, rot: [-0.44, 0, 0] });
    for (const x of [-3.96, -3.6]) body.addBox(x, 0.92, 0.731, 0.27, 0.15, 0.027, { ...p.flow, rot: [-0.44, 0, 0] });
    aerial(body, p, 3.79, 0.2, 0.23, 1.4);
    body.addPrism(3.79, 0.375, 0.23, 6, 0.299, 0.443, 0.35, p.slate);
    body.addPipe(
      [
        [3.79, 0.49, 0.23],
        [3.79, 0.29, 0.66],
        [3.22, 0.29, 0.953],
        [2.85, 0.29, 0.953],
      ],
      0.068,
      5,
      p.steel
    );
    return finish();
  }

  function droidbay() {
    const { body, part, finish } = structure(ctx, p, 'droidbay', 3, 4);
    guideway(body, p, 2.62, -1.59, 3.84);
    const side = new MeshBuilder();
    // Delta wing, luminous triangular leading edge and recessed side observation panes.
    roof(
      side,
      [
        [0, 2.36, 1.94],
        [0, 2.59, -3.03],
        [2.8, 2.21, 1.31],
      ],
      [1.2, 2.6, 0.61],
      0.25,
      p.slate,
      p.carbon,
      p.ink
    );
    side.addPipe(
      [
        [0.12, 2.41, 1.8],
        [2.63, 2.27, 1.24],
        [0.115, 2.64, -2.73],
      ],
      0.065,
      4,
      p.white
    );
    side.addPipe(
      [
        [0.34, 2.49, 1.58],
        [2.26, 2.4, 1.13],
        [0.53, 2.65, -1.92],
      ],
      0.04,
      4,
      p.cyan
    );
    side.addPipe(
      [
        [2.26, 2.4, 1.13],
        [1.2, 2.64, 0.61],
        [0.32, 2.65, 0.52],
      ],
      0.043,
      4,
      p.cyan
    );
    rib(
      side,
      [
        [0.2, 0.18, 0.36, 4.89, 1.47],
        [1.16, -0.12, 0.34, 3.73, 1.65],
        [2.23, -0.27, 0.51, 2.87, 1.45],
      ],
      p.carbon,
      p.glass,
      p.team
    );
    side.addPipe(
      [
        [1.73, 0.37, 2.38],
        [1.88, 1.23, 1.6],
        [1.7, 2.17, 1.02],
      ],
      0.148,
      4,
      p.slate
    );
    side.addPipe(
      [
        [1.8, 0.57, 1.3],
        [1.87, 1.71, 0.57],
        [1.69, 1.55, -0.91],
        [1.72, 0.71, -1.46],
        [1.8, 0.57, 1.3],
      ],
      0.054,
      4,
      p.flow
    );
    rib(
      side,
      [
        [0.2, -2.49, 0.43, 0.66, 1.83],
        [1.47, -2.49, 0.24, 0.34, 1.94],
        [1.89, -2.55, 0.21, 0.18, 2.05],
      ],
      p.white,
      p.steel,
      p.cyan
    );
    aerial(side, p, 2.05, 1.84, -2.55, 0.91);
    // Twin guide channels give the moving barrier a physical stop at its raised position.
    rib(
      side,
      [
        [0.2, 2.44, 0.29, 0.64, 1.24],
        [1.36, 2.46, 0.28, 0.31, 1.16],
        [2.1, 2.41, 0.26, 0.33, 1.14],
      ],
      p.slate,
      p.carbon,
      p.cyan
    );
    side.addPipe(
      [
        [1.14, 2.05, 2.42],
        [1.21, 2.15, 1.52],
        [1.24, 2.3, 1.36],
      ],
      0.132,
      5,
      p.steel
    );
    side.addBox(1.075, 1.6, 2.48, 0.07, 1.01, 0.11, p.glass);
    side.addBox(1.14, 2.131, 2.43, 0.2, 0.059, 0.21, p.strobe);
    // Low mast on the opposite diagonal from the high rear communications array.
    aerial(side, p, 2.21, 0.2, 2.39, 1.06);
    side.addPrism(2.21, 0.39, 2.39, 4, 0.12, 0.34, 0.38, p.steel);
    mirror(body, side);
    roof(
      body,
      [
        [0, 2.48, 2.38],
        [-0.74, 2.7, 0.08],
        [0, 2.74, -2.8],
        [0.74, 2.7, 0.08],
      ],
      [0, 3, -0.17],
      0.21,
      p.white,
      p.steel,
      p.carbon
    );
    rib(
      body,
      [
        [2.8, -1.17, 0.2, 1.6],
        [3.55, -1.89, 0.12, 0.54],
        [3.84, -2.28, 0.08, 0.21],
      ],
      p.white,
      p.steel,
      p.team
    );
    body.addBox(0, 2.84, 0.36, 0.41, 0.17, 1.04, { ...p.glass, rot: [0.21, 0, 0] });
    body.addBox(0, 2.94, 0.35, 0.19, 0.041, 0.68, { ...p.flow, rot: [0.21, 0, 0] });
    body.addBox(0, 1.19, -1.71, 2.63, 1.95, 0.28, p.glass);
    for (let i = 0; i < 7; i++) body.addBox(0, 0.4 + 0.24 * i, -1.55, 2.28, 0.12, 0.07, p.cyan);
    const lift = part('podLift', 0, 0.73, 0.78);
    lift.addPrism(0, -0.18, 0, 8, 0.81, 0.73, 0.48, p.slate);
    lift.addPrism(0, 0.09, 0, 8, 0.72, 0.78, 0.1, p.cyan);
    const droid = part('workDroid', 0, 0.14, 0, 'podLift');
    for (const s of sides) {
      droid.addBox(s * 0.18, 0.22, 0, 0.16, 0.44, 0.22, p.slate);
      droid.addBox(s * 0.32, 0.69, 0.18, 0.14, 0.2, 0.49, p.team);
      const joint = new MeshBuilder();
      servo(joint, p);
      body.addPrism(s * 1.15, 1.08, 0.41, 6, 0.14, 0.24, 1.74, p.steel);
      part(s < 0 ? 'fabArmL' : 'fabArmR', s * 1.15, 1.95, 0.41).merge(joint, {
        rot: [0, -quarter, 0],
        scale: [1.18, 0.71, 0.81],
      });
    }
    droid.addPrism(0, 0.64, 0, 4, 0.32, 0.48, 0.53, p.white);
    droid.addBox(0, 0.79, 0.261, 0.36, 0.14, 0.08, p.glass);
    droid.addBox(0, 0.79, 0.315, 0.22, 0.056, 0.033, p.cyan);
    const gate = part('musterGate', 0, 1.22, 2.48);
    gate.addBox(0, 0.16, 0, 2.15, 0.32, 0.13, p.carbon);
    gate.addBox(0, 0.27, 0.079, 1.94, 0.082, 0.04, p.flow);
    return finish();
  }

  function helipad() {
    const { body, part, finish } = structure(ctx, p, 'helipad', 4, 3);
    // A genuine open well leaves room for the elevator to descend into the deck.
    const deck = new MeshBuilder();
    ring(deck, 2.66, 0.82, 1.32, p.deck, 8, 0.62);
    ring(deck, 2.49, 0.842, 0.077, p.cyan, 8);
    ring(deck, 1.42, 0.847, 0.1, p.gold, 8);
    ring(deck, 1.33, 0.83, 0.028, p.ink, 8);
    for (let i = 0; i < 8; i++) {
      const spoke = new MeshBuilder();
      paint(spoke, 0, 0.843, 1.8, 0.085, 0.42, p.flow);
      paint(spoke, 0, 0.838, 2.14, 0.036, 0.21, p.gold);
      for (let j = 0; j < 3; j++) {
        spoke.addBox((j - 1) * 0.28, 0.862, 1.267, 0.128, 0.028, 0.123, { ...p.ink, rot: [0, -0.54, 0] });
      }
      deck.merge(spoke, 0, 0, 0, 0, (i * Math.PI) / 4);
    }
    body.merge(deck, { scale: [1.13, 1, 1] });
    for (const s of sides) {
      body.addPrism(3.19 * s, 0.39, 0.05, 8, 0.36, 0.49, 0.4, p.slate);
      body.addPipe(
        [
          [s * 3.19, 0.53, 0.05],
          [s * 2.82, 1, -0.71],
          [s * 2.02, 1.1, -1.29],
        ],
        0.16,
        6,
        p.steel
      );
      const arm = new MeshBuilder();
      servo(arm, p);
      part(s < 0 ? 'umbilicalL' : 'umbilicalR', 2.02 * s, 1.1, -1.29).merge(arm, {
        rot: [0, -quarter, 0],
        scale: [1.69, 1.29, 1],
      });
      aerial(body, p, s * 2.72, 0.2, -1.94, 1.13);
      body.addBeveledBox(s * 2.71, 0.4, 1.81, 0.56, 0.4, 0.62, 0.08, p.steel);
      paint(body, s * 2.71, 0.611, 1.81, 0.31, 0.3, p.team);
      body.addPipe(
        [
          [s * 3.24, 0.44, 0.19],
          [s * 3.27, 0.28, 1.23],
          [s * 2.76, 0.28, 1.64],
        ],
        0.061,
        5,
        p.ink
      );
    }
    const base = new MeshBuilder();
    servo(base, p);
    body.addPrism(0, 1.02, -2.16, 8, 0.23, 0.36, 0.42, p.steel);
    part('crane', 0, 1.26, -2.16).merge(base, 0, 0, 0, 0, -quarter);
    const radar = part('radar', -2.72, 1.28, -1.94);
    radar.addBox(0, 0, 0, 0.46, 0.073, 0.084, p.white);
    radar.addBox(0.2, 0, 0, 0.082, 0.086, 0.088, p.beacon);
    const lift = part('liftDeck', 0, 0.825);
    lift.addPrism(0, -0.14, 0, 8, 1.27, 1.26, 0.27, { ...p.carbon, angleOffset: Math.PI / 8, aspectX: 1.13 });
    ring(lift, 1.12, 0.015, 0.054, p.steel, 8, 0, true);
    ring(lift, 0.93, 0.019, 0.085, p.ink, 8);
    ring(lift, 0.82, 0.022, 0.018, p.gold, 8);
    for (const s of sides) {
      paint(lift, s * 0.413, 0.021, 0, 0.17, 1.13, p.slate);
      for (let i = 0; i < 4; i++) paint(lift, s * 0.413, 0.039, (i - 1.5) * 0.268, 0.123, 0.129, p.ink);
      paint(lift, s * 0.197, 0.024, 0, 0.026, 1.49, p.steel);
      paint(lift, s * 0.182, 0.045, s * 0.56, 0.067, 0.18, p.strobe);
    }
    const air = part('workAir', 0, 0.065, 0, 'liftDeck');
    roof(
      air,
      [
        [0, 0.28, 1.15],
        [1.27, 0.23, -0.49],
        [0.28, 0.28, -0.29],
        [0, 0.3, -0.76],
        [-0.28, 0.28, -0.29],
        [-1.27, 0.23, -0.49],
      ],
      [0, 0.45, 0.2],
      0.093,
      p.white,
      p.steel,
      p.carbon
    );
    air.addBox(0, 0.403, 0.16, 0.27, 0.15, 0.61, p.glass);
    for (const s of sides) air.addPrism(s * 0.49, 0.167, -0.42, 6, 0.112, 0.147, 0.52, { ...p.team, axis: 'z' });
    return finish();
  }

  function repairbay() {
    const { body, part, finish } = structure(ctx, p, 'repairbay', 4, 3);
    guideway(body, p, 2.52, -2.84, 2.84);
    body.addPrism(0, 0.37, 0, 8, 1.27, 1.14, 0.32, { ...p.slate, aspectZ: 1.36 });
    body.addPrism(0, 0.59, 0, 8, 1.03, 1.21, 0.12, { ...p.glass, aspectZ: 1.33 });
    for (let i = 0; i < 9; i++) paint(body, 0, 0.659, (i - 4) * 0.257, 1.58, 0.134, p.flow);
    for (const s of sides) {
      const rail = new MeshBuilder();
      rib(
        rail,
        [
          [0.2, 0, 0.25, 4.76, 1.29],
          [0.63, 0, 0.22, 3.28, 1.34],
          [0.78, 0, 0.21, 2.41, 1.39],
        ],
        p.steel,
        p.slate,
        p.cyan
      );
      body.merge(rail, { scale: [s, 1, 1] });
      for (const t of sides) {
        const pylon = new MeshBuilder();
        rib(
          pylon,
          [
            [0.2, 2.93, 0.89, 0.96],
            [1.28, 2.99, 0.69, 0.69],
            [2.55, 2.52, 0.54, 0.58],
            [2.8, 2.49, 0.54, 0.54],
          ],
          p.white,
          p.steel,
          p.team,
          p.cyan
        );
        rib(
          pylon,
          [
            [0.2, 3.51, 0.31, 0.49],
            [1.25, 3.24, 0.26, 0.21],
          ],
          p.slate,
          p.carbon
        );
        paint(pylon, 0, 2.82, 2.49, 0.37, 0.36, p.cyan);
        body.merge(pylon, 0, 0, t * 1.93, 0, s * quarter);
      }
      body.addBox(0, 2.55, 1.93 * s, 5.14, 0.24, 0.29, p.carbon);
      body.addBox(0, 2.55, 2.08 * s, 4.55, 0.093, 0.025, p.steel);
      for (let i = 0; i < 12; i++) {
        const x = (i - 5.5) * 0.37;
        body.addBox(x, 2.54, 2.104 * s, 0.065, 0.294, 0.05, { ...p.steel, rot: [0, 0, i % 2 ? 0.86 : -0.86] });
        paint(body, x, 2.682, 1.93 * s, 0.237, 0.16, p.slate);
      }
      body.addBox(0, 2.56, 1.94 * s, 0.64, 0.45, 0.58, p.white);
      body.addBox(0, 2.53, 2.245 * s, 0.36, 0.18, 0.041, p.cyan);
      body.addBox(s * 2.56, 2.46, 0, 0.068, 0.067, 3.54, p.cyan);
      body.addBox(s * 3.05, 0.39, 0, 0.36, 0.37, 3.91, p.carbon);
      body.addBox(s * 3.05, 0.54, 0.18, 0.69, 0.52, 0.61, p.white);
      paint(body, s * 3.05, 0.816, 0.18, 0.36, 0.29, p.flow);
      body.addPipe(
        [
          [3.08 * s, 0.53, 0.22],
          [2.54 * s, 0.29, 0.22],
          [2.29 * s, 0.29, 0.54],
          [1.41 * s, 0.39, 0.54],
        ],
        0.081,
        6,
        p.steel
      );
      body.addPipe(
        [
          [3.08 * s, 0.53, 0.39],
          [2.62 * s, 0.29, 0.39],
          [2.37 * s, 0.29, 0.71],
          [1.41 * s, 0.39, 0.71],
        ],
        0.054,
        5,
        p.gold
      );
      body.addBox(3.05 * s, 0.57, -0.673, 0.57, 0.73, 0.48, p.slate);
      body.addBox(3.05 * s, 0.941, -0.673, 0.43, 0.053, 0.31, p.team);
      for (let i = 0; i < 3; i++) body.addBox(3.05 * s, 0.52 + i * 0.119, -0.424, 0.42, 0.048, 0.037, p.cyan);
    }
    body.addBox(0, 2.56, 0, 0.34, 0.29, 3.84, p.ink);
    body.addBox(0, 2.72, 0, 0.14, 0.06, 3.72, p.steel);
    for (let i = 0; i < 6; i++) {
      const drone = part('droneSlot' + i, i % 2 ? 0.58 : -0.58, 2.2, Math.floor(i / 2) - 1);
      drone.addPrism(0, 0, 0, 4, 0.17, 0.31, 0.16, { ...p.white, aspectZ: 1.6 });
      drone.addBox(0, 0.098, -0.04, 0.16, 0.066, 0.31, p.team);
      drone.addPrism(0, -0.132, 0, 5, 0.13, 0.066, 0.125, p.cyan);
      drone.addBox(i % 2 ? -0.27 : 0.27, 0.12, 0, 0.42, 0.09, 0.095, p.slate);
    }
    const printer = part('fabPrinter', 0, 1.65);
    printer.addPrism(0, 0, 0, 6, 0.35, 0.29, 0.32, p.steel);
    printer.addPrism(0, -0.49, 0, 6, 0.16, 0.038, 0.68, p.flow);
    const crane = part('crane', 0, 2.37, -0.37);
    crane.addPipe(
      [
        [0, 0, 0],
        [0, -0.37, 0.2],
        [0, -0.56, 0.54],
      ],
      0.085,
      5,
      p.steel
    );
    return finish();
  }

  function launchpad() {
    const { body, part, finish } = structure(ctx, p, 'launchpad', 4, 4);
    const top = LAUNCHPAD_STACK.mountY / LAUNCHPAD_STACK.padScaleY;
    dais(body, p, 3.39, top);
    ring(body, 1.09, top + 0.019, 0.113, p.ink, 12);
    ring(body, 0.978, top + 0.023, 0.061, p.cyan, 12, 0, true);
    body.addBox(0, top + 0.022, 1.82, 0.82, 0.04, 3.78, p.ink);
    for (let i = 0; i < 15; i++)
      paint(body, 0, top + 0.055, 0.92 + i * 0.181, 0.396, 0.079, i % 4 ? p.slate : p.strobe);
    for (const s of sides) {
      for (let i = 0; i < 2; i++) {
        const x = (1.33 + i * 0.43) * s;
        rib(
          body,
          [
            [0.2, 2.65, 0.236, 1.58, x],
            [0.64, 2.31, 0.221, 0.92, x],
          ],
          p.steel,
          p.slate
        );
        paint(body, x, 0.651, 2.31, 0.095, 0.77, p.carbon);
      }
      for (let i = 0; i < 5; i++) paint(body, s * 1.94, top + 0.022, 0.411 + i * 0.122, 0.64, 0.068, p.ink);
      body.addBox(2.32 * s, 0.582, -1.64, 0.73, 0.295, 0.71, p.slate);
      paint(body, 2.32 * s, 0.742, -1.48, 0.49, 0.081, p.cyan);
      body.addBox(s * 0.44, top + 0.074, 1.81, 0.14, 0.16, 3.78, p.steel);
      paint(body, 0.29 * s, top + 0.05, 1.81, 0.045, 3.73, p.gold);
      const mast = new MeshBuilder();
      rib(
        mast,
        [
          [0.21, -2.11, 1.16, 2.49, 0.79],
          [1.59, -2.39, 0.91, 1.51, 0.69],
          [6.99, -2.43, 0.57, 0.94, 0.48],
          [7.71, -2.65, 0.42, 0.52, 0.42],
        ],
        p.slate,
        p.carbon,
        p.flow
      );
      mast.addPipe(
        [
          [0.27, 0.54, -0.99],
          [0.17, 1.61, -1.65],
          [0.153, 6.96, -1.94],
          [0.18, 7.63, -2.35],
        ],
        0.055,
        5,
        p.cyan
      );
      rib(
        mast,
        [
          [0.26, -2.33, 0.64, 1.36, 1.59],
          [1.26, -2.27, 0.41, 0.74, 1.29],
        ],
        p.white,
        p.steel,
        p.team
      );
      // Three-pin braces pick up the narrow guide towers from outside the launch corridor.
      mast.addPipe(
        [
          [2.25, 0.41, -1.72],
          [2.72, 1.83, -2.14],
          [2.12, 3.01, -2.3],
          [0.96, 3.47, -2.43],
        ],
        0.131,
        6,
        p.steel
      );
      for (const [x, y, z] of [
        [2.25, 0.41, -1.72],
        [2.72, 1.83, -2.14],
        [2.12, 3.01, -2.3],
        [0.96, 3.47, -2.43],
      ]) {
        mast.addPrism(x, y, z, 8, 0.226, 0.226, 0.33, { ...p.carbon, axis: 'z' });
        mast.addPrism(x, y, z, 8, 0.127, 0.127, 0.36, { ...p.steel, axis: 'z' });
      }
      body.merge(mast, { scale: [s, 1, 1] });
      const arm = part(s < 0 ? 'chopstickL' : 'chopstickR', s * 0.58, 0, 0.25, 'catchCarriage');
      arm.addBox(0, 0, 0.97, 0.211, 0.23, 1.98, p.steel);
      arm.addBox(-s * 0.098, 0.064, 0.94, 0.05, 0.12, 1.81, p.flow);
      arm.addBox(0, 0, 1.88, 0.27, 0.29, 0.39, p.team);
    }
    for (let i = 0; i < 18; i++) body.addBox(0, 1.29 + i * 0.311, -2.19, 0.48, 0.11, 0.185, i % 3 ? p.steel : p.flow);
    halo(part('driveRotor', 0, 6.14, -2.39), p, 1.23);
    const carriage = part('catchCarriage', 0, LAUNCHPAD_STACK.carriagePivotY, -2.05);
    carriage.addBox(0, 0, 0.13, 1.59, 0.48, 0.54, p.carbon);
    carriage.addBox(0, 0.042, 0.405, 1.43, 0.098, 0.036, p.cyan);
    const weld = part('weldRing', 0, top);
    halo(weld, p, 1.12);
    for (let i = 0; i < 4; i++)
      weld.addBox(Math.cos(i * quarter) * 1.08, 0, Math.sin(i * quarter) * 1.08, 0.28, 0.23, 0.28, p.white);
    const crane = part('payloadCrane', 0.77, 5.08, -2.09);
    crane.addPipe(
      [
        [0, 0, 0],
        [0.68, 0.42, 0.44],
        [0.05, 0.42, 1.5],
      ],
      0.128,
      6,
      p.steel
    );
    crane.addBox(0.05, 0.31, 1.5, 0.44, 0.27, 0.43, p.team);
    crane.addBox(0.05, 0.169, 1.5, 0.27, 0.06, 0.29, p.cyan);
    const arm = part('umbilicalArm', -0.62, 3.49, -1.86);
    arm.addPipe(
      [
        [0, 0, 0],
        [-0.23, 0.18, 0.59],
        [0.24, 0.19, 1.52],
      ],
      0.133,
      6,
      p.steel
    );
    arm.addBox(0.24, 0.19, 1.52, 0.19, 0.21, 0.26, p.cyan);
    return finish();
  }
  return {
    factory: factory(),
    droidbay: droidbay(),
    helipad: helipad(),
    repairbay: repairbay(),
    launchpad: launchpad(),
  };
}
