/** The Directorate's open assembly floors, flight decks and catch tower (sheets 01, 05, 07). */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import { LAUNCHPAD_STACK } from '../../../game/launchpadStack.js';
import type { BuildingBuilderContext as Context } from '../primitives.js';
import type { AureliaPalette as Paint } from './palette.js';
import {
  campus,
  decal,
  halo,
  hexDock,
  lathe,
  mast,
  pearlDish,
  radial,
  rib,
  shell,
  sides,
  steps,
  turn,
  vent,
} from './architecture.js';

function serviceArm(m: MeshBuilder, P: Paint, length: number) {
  const link = new MeshBuilder();
  rib(
    link,
    0,
    0.21,
    [
      [0, 0, 0.15, 0],
      [length * 0.31, 0.49, 0, -0.13],
      [length * 0.78, 0.44, 0, -0.082],
      [length, 0.062, -0.06, 0],
    ],
    P.pearlBright,
    P.plazaTile
  );
  m.merge(link, 0, 0, 0, 0, -turn / 4);
  for (const [z, y, r] of [
    [0, 0, 0.175],
    [0.31, 0.49, 0.143],
    [0.78, 0.44, 0.106],
  ]) {
    m.addCylinder(0, y, z * length, r, r, 0.265, 7, { ...P.navySlate, axis: 'x' });
    m.addCylinder(0, y, z * length, 0.48 * r, 0.48 * r, 0.29, 6, { ...P.factionGold, axis: 'x' });
  }
  m.addBox(0, 0.07, length, 0.16, 0.13, 0.14, P.solarisGlow);
}

function shuttle(P: Paint) {
  const m = new MeshBuilder();
  shell(
    m,
    0,
    0,
    0.13,
    [
      [0, 0.29, 1.5],
      [0.18, 0.52, 1.8, P.navy],
      [0.35, 0.44, 1.53, P.pearlBright],
      [0.47, 0.25, 0.62, P.solarisSoft, 0, 0.31],
    ],
    P.navySlate
  );
  const fin = new MeshBuilder();
  rib(
    fin,
    0,
    0.087,
    [
      [0.15, -0.14, 0, 0.48],
      [0.51, -0.36, 0, 0.38],
      [1.04, -0.63, 0, 0.12],
    ],
    P.pearl,
    P.pearlBright
  );
  for (const s of sides) {
    m.merge(fin, { pos: [0, 0.17, 0], rot: [turn / 4, 0, 0], scale: [s, 1, 1] });
    m.addBox(0.31 * s, 0.4, -0.53, 0.055, 0.49, 0.26, { ...P.factionPanel, rot: [-0.5, 0, -s * 0.4] });
    m.addCylinder(s * 0.43, 0.19, -0.53, 0.094, 0.135, 0.65, 6, { ...P.goldDeep, axis: 'z' });
  }
  return m;
}

function buildFactory(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'factory', 5, 3);
  // Separate leading/trailing arch surfaces leave an uninterrupted view into the hangar.
  const arc = new MeshBuilder();
  const vault: [number, number, number, number][] = [
    [-2.54, 0.2, 0.29, 0],
    [-2.4, 1.91, 0.28, -0.06],
    [-2.14, 2.5, 0.24, -0.14],
    [-1.75, 2.84, 0.12, -0.19],
    [-1.21, 2.99, 0.04, -0.21],
    [1.16, 2.99, -0.04, -0.21],
    [1.71, 2.85, -0.12, -0.19],
    [2.13, 2.51, -0.22, -0.14],
    [2.4, 1.94, -0.26, -0.06],
    [2.54, 0.2, -0.29, 0],
  ];
  rib(arc, 0, 1.31, vault, P.pearlBright, P.pearl);
  rib(
    arc,
    0,
    0.31,
    vault.map(([x, y, dx, dy]) => [x, y, dx * 1.21, dy * 1.46]),
    P.factionGold,
    P.navySlate
  );
  for (const s of sides) {
    rib(
      arc,
      0,
      0.66,
      [
        [s * 2.5, 0.2, 0.34],
        [s * 2.52, 1.72, 0.19],
      ],
      P.navySlate,
      P.silverPearl
    );
    arc.addBox(s * 2.52, 1.03, 0, 0.45, 1.56, 0.17, P.gold);
  }
  const jets = shuttle(P);
  body.addBox(0, 0.226, 0, 3.55, 0.046, 5.73, P.navyDeep);
  for (const s of sides) {
    const x = 2.41 * s;
    body.merge(arc, x, 0, 0, 0, -turn / 4);
    vent(body, P, x + s * 0.417, 3.2, 0, 0.37, 2.05, 8);
    body.addBox(x, 2.51, 0, 0.66, 0.59, 5.05, P.navy);
    body.addBox(s * 1.89, 2.61, 0, 0.43, 0.18, 4.15, P.navySlate);
    body.addBox(s * 1.89, 2.72, 0, 0.15, 0.08, 4.12, P.gold);
    for (const z of [-1.37, -0.45, 0.47, 1.39]) {
      body.addBox(s * 3.03, 2.9, z, 0.11, 0.18, 0.62, P.solarisSoft);
      rib(
        body,
        z,
        0.21,
        [
          [s * 3.39, 0.2, 0.22],
          [s * 2.95, 1.17, 0.21],
          [s * 2.85, 2.69, 0.12],
        ],
        P.factionPanel
      );
    }
    body.addBox(s * 2.42, 0.66, -0.15, 1.21, 0.96, 4.64, P.navySlate);
    body.addBox(s * 1.88, 1.27, -0.12, 0.11, 0.27, 4.14, P.conduit);
    shell(body, s * 3.87, -2.05, 0.14, [
      [0.2, 0.85, 0.86],
      [2.05, 0.56, 0.59, P.pearl],
      [2.24, 0.85, 0.86, P.navy],
      [2.52, 1.01, 1.06, P.solarisSoft],
      [2.61, 1.05, 1.1, P.pearlBright],
    ]);
    mast(body, P, s * 3.87, 2.61, -2.06, 0.67);
    for (const xx of [0.82, 1.02, 1.49]) decal(body, s * xx, 0.261, 0, 0.077, 5.65, xx === 1.02 ? P.gold : P.plazaTile);
    for (const z of [-1.6, 0.02, 1.6]) decal(body, s * 4.56, 0.21, z, 0.068, 1.32, P.gold);
    body.merge(jets, { pos: [s * 3.92, 0.23, 1.56], rot: [0, 0.18 * s, 0], scale: 0.59 });
  }
  body.addBox(0, 1.35, -2.38, 4.65, 2.26, 0.47, P.navySlate);
  body.addBox(0, 1.39, -2.06, 3.21, 1.68, 0.25, P.navy);
  body.addBox(0, 2.63, -2.42, 4.31, 0.36, 0.83, P.pearl);
  // Split lintel leaves the centre of the assembly lane open to the strategy camera.
  const returnArch = new MeshBuilder();
  rib(
    returnArch,
    2.5,
    0.49,
    [
      [2.26, 2.36, 0, 0.25],
      [1.92, 2.23, 0, 0.24],
      [1.54, 1.84, 0, 0.22],
      [1.17, 1.72, 0, 0.14],
    ],
    P.factionPanel,
    P.pearlBright
  );
  rib(
    returnArch,
    2.76,
    0.05,
    [
      [2.08, 2.27, 0, 0.057],
      [1.88, 2.18, 0, 0.057],
      [1.53, 1.85, 0, 0.057],
      [1.24, 1.74, 0, 0.039],
    ],
    P.navySlate
  );
  returnArch.addCylinder(1.19, 1.69, 2.51, 0.155, 0.18, 0.4, 8, { ...P.gold, axis: 'z' });
  returnArch.addCylinder(1.19, 1.69, 2.74, 0.119, 0.128, 0.09, 8, { ...P.solarisGlow, axis: 'z' });
  const floodlight = new MeshBuilder();
  lathe(floodlight, 0, 0, 8, [
    [0, 0.125],
    [0.2, 0.21, P.navySlate],
    [0.29, 0.22, P.factionGold],
    [0.31, 0.157, P.solarisGlow],
  ]);
  for (const s of sides) {
    body.merge(returnArch, { scale: [s, 1, 1] });
    body.merge(floodlight, s * 1.58, 2.48, -1.92, 2.29, -s * 0.49);
    body.addBox(s * 1.07, 1.28, -1.91, 0.21, 1.3, 0.13, P.plazaTile);
    body.addBox(s * 1.07, 1.28, -1.83, 0.097, 0.94, 0.071, P.conduit);
    for (const z of [-1.65, -0.83, 0, 0.83, 1.65, 2.48]) decal(body, s * 1.19, 0.27, z, 0.108, 0.29, P.runway);
  }
  vent(body, P, 0, 2.81, -2.42, 1.37, 0.52);
  body.addBox(0, 1.53, -1.89, 1.37, 0.16, 0.107, P.indicator);
  const beam = part('gantryBridge', [0, 2.86, 0]);
  for (const s of sides) {
    beam.addBox(0, 0, s * 0.16, 4.05, 0.18, 0.13, P.factionGold);
    beam.addBox(s * 1.92, 0, 0, 0.41, 0.31, 0.61, P.navySlate);
    beam.addBox(s * 1.09, -0.17, 0, 0.36, 0.49, 0.54, P.gold);
    const arm = part(s < 0 ? 'weldArmL' : 'weldArmR', [s * 1.1, -0.37, 0], 'gantryBridge');
    serviceArm(arm, P, 1.6);
    const door = part(s < 0 ? 'bayDoorL' : 'bayDoorR');
    door.addBox(s * 1.42, 0.89, 2.44, 1.35, 1.38, 0.21, P.gold);
    door.addBox(s * 1.44, 0.89, 2.55, 1.09, 1.23, 0.12, P.pearl);
    door.addBox(s * 1.07, 0.96, 2.62, 0.15, 0.81, 0.059, P.navy);
    door.addBox(s * 1.07, 0.96, 2.67, 0.094, 0.68, 0.045, P.solarisSoft);
    for (let j = 0; j < 4; j++) door.addBox(s * 1.49, 0.51 + j * 0.15, 2.62, 0.39, 0.055, 0.046, P.navySlate);
  }
  beam.addBox(0, 0.04, 0, 0.8, 0.46, 0.62, P.gold);
  decal(beam, 0, 0.29, 0, 0.58, 0.43, P.solarisGlow);
  part('rolloutStrobe', [0, 1.53, -1.81]).addBox(0, 0, 0, 0.81, 0.107, 0.05, P.runway);
  const chassis = part('workUnit', [0, 0.25, 0.1]);
  shell(chassis, 0, 0, 0.22, [
    [0.14, 1.34, 1.84],
    [0.21, 1.45, 1.98, P.solarisGlow],
    [0.43, 1.63, 2.19, P.navy],
    [0.66, 1.21, 1.57, P.pearlBright],
  ]);
  shell(chassis, 0, -0.24, 0.16, [
    [0.61, 0.87, 0.91],
    [0.96, 0.58, 0.72, P.factionPanel],
  ]);
  chassis.addBox(0, 0.8, 0.64, 0.14, 0.12, 1.19, P.navySlate);
  for (const s of sides) chassis.addBox(0.68 * s, 0.47, 0, 0.23, 0.25, 1.55, P.factionGold);
  return finish();
}

function buildDroidBay(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'droidbay', 3, 4);
  shell(body, 0, -0.45, 0.52, [
    [0.2, 5.74, 6.67],
    [0.39, 5.71, 6.64, P.plazaTile],
    [0.42, 5.26, 6.23, P.navySlate],
  ]);
  shell(body, 0, -2.12, 0.51, [
    [0.4, 5.19, 2.87],
    [1.68, 4.93, 2.69, P.pearl],
    [1.82, 4.61, 2.45, P.navy],
    [2.17, 4.87, 2.67, P.solarisSoft],
    [2.37, 5.03, 2.76, P.pearl],
    [2.47, 5.03, 2.76, P.gold],
    [2.79, 4.52, 2.2, P.factionPanel],
  ]);
  shell(body, -1.89, -0.19, 0.32, [
    [0.41, 1.54, 3.64],
    [1.39, 1.42, 3.28, P.pearl],
    [1.65, 1.54, 3.33, P.solarisSoft],
    [1.8, 1.59, 3.45, P.pearlBright],
  ]);
  shell(body, 1.91, -0.86, 0.25, [
    [0.4, 1.21, 2.99],
    [1.48, 1.17, 2.95, P.pearl],
    [1.59, 1.29, 2.98, P.gold],
  ]);
  steps(body, P, 1.92, 1.56, 0.85, 1.99, 1.18, 0.41);
  vent(body, P, 1.31, 2.79, -1.99, 1.05, 1.31);
  vent(body, P, -1.88, 1.8, 0.31, 0.79, 0.66);
  hexDock(body, P, -1.88, -0.63, 0.49, 1.8);
  body.addBox(-1.88, 1.02, 1.463, 0.69, 0.26, 0.087, P.navySlate);
  body.addBox(-1.88, 1.02, 1.52, 0.49, 0.095, 0.064, P.indicator);
  decal(body, 1.91, 1.604, -0.67, 0.81, 1.9, P.navySlate);
  for (const z of [-1.19, -0.67, -0.15]) decal(body, 1.91, 1.621, z, 0.52, 0.146, P.runway);
  pearlDish(part('radar', [-1.39, 2.79, -2.24]), P, 0.44);
  // Transparent-looking elevator is framed by the fixed overhead rail and the movable collar.
  shell(body, 0, -1.41, 0.49, [
    [2.71, 1.29, 3.14],
    [3.04, 1.34, 3.22, P.factionGold],
    [3.48, 1.41, 3.18, P.pearlBright],
    [3.62, 1.2, 2.96, P.pearl],
  ]);
  mast(body, P, 0, 3.6, -2.21, 0.79);
  vent(body, P, 0, 3.62, -0.65, 0.86, 0.91);
  lathe(body, 0, -0.49, 12, [
    [0.39, 0.73],
    [0.68, 0.69, P.gold],
    [0.76, 0.59, P.navy],
    [3.01, 0.52, P.solarisSoft],
    [3.12, 0.64, P.gold],
  ]);
  const lift = part('podLift', [0, 1.14, -0.49]);
  lathe(
    lift,
    0,
    0,
    12,
    [
      [0, 0.58],
      [0.16, 0.65, P.pearl],
      [0.28, 0.63, P.solarisGlow],
      [0.37, 0.59, P.gold],
    ],
    false
  );
  for (const s of sides) {
    body.addBox(s * 0.52, 1.84, -0.29, 0.11, 2.39, 0.13, P.plazaTile);
    body.addBox(s * 1.11, 0.76, 1.07, 0.48, 0.71, 0.5, P.factionPanel);
    serviceArm(part(s < 0 ? 'fabArmL' : 'fabArmR', [s * 1.14, 1.18, 1.1]), P, 1.2);
    body.addBox(s * 1.82, 0.47, 3.32, 1.47, 0.54, 0.17, P.pearl);
    body.addBox(s * 2.51, 0.47, 2.75, 0.17, 0.54, 1.31, P.silverPearl);
    decal(body, s * 0.79, 0.216, 3.31, 0.057, 1.09, P.gold);
  }
  rib(
    body,
    3.38,
    0.31,
    [
      [-1.02, 0.2, 0.13],
      [-0.96, 1.44, 0.13],
      [-0.69, 1.75, 0.06, 0.12],
      [0.69, 1.75, -0.06, 0.12],
      [0.96, 1.44, -0.13],
      [1.02, 0.2, -0.13],
    ],
    P.gold
  );
  const gate = part('musterGate', [0, 1.11, 3.38]);
  gate.addBox(0, 0, 0, 1.71, 0.16, 0.13, P.runway);
  gate.addBox(0, 0, 0, 0.34, 0.32, 0.2, P.gold);
  const droid = part('workDroid', [0, 0.42, 1.68]);
  for (const s of sides) {
    droid.addBox(s * 0.15, 0.27, 0, 0.17, 0.54, 0.21, P.navySlate);
    droid.addBox(s * 0.31, 0.79, 0.07, 0.15, 0.45, 0.21, P.gold);
  }
  shell(droid, 0, 0, 0.064, [
    [0.48, 0.42, 0.25],
    [0.95, 0.56, 0.33, P.pearlBright],
  ]);
  droid.addBox(0, 1.08, 0, 0.29, 0.26, 0.32, P.silverPearl);
  droid.addBox(0, 1.11, 0.17, 0.21, 0.085, 0.04, P.solarisGlow);
  return finish();
}
function buildHelipad(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'helipad', 4, 3);
  // Open octagonal lift shaft, so the elevator is visible at the bottom of its stroke.
  lathe(
    body,
    0,
    0,
    8,
    [
      [0.2, 2.46],
      [0.91, 2.33, P.navySlate],
      [1.05, 2.56, P.pearl],
      [1.13, 2.53, P.factionGold],
      [1.15, 2.51, P.pearlBright],
      [1.16, 2.08, P.pearlBright],
      [1.17, 2.01, P.gold],
      [1.15, 1.69, P.navy],
      [0.2, 1.69, P.navyDeep],
    ],
    false
  );
  const deck = part('liftDeck', [0, 1.06, 0]);
  lathe(deck, 0, 0, 8, [
    [-0.49, 1.58],
    [0.069, 1.66, P.plazaTile],
    [0.12, 1.57, P.factionGold],
    [0.13, 1.51, P.navySlate],
    [0.14, 1.32, P.solarisGlow],
    [0.15, 1.23, P.navySlate],
  ]);
  const arrows = new MeshBuilder();
  for (const s of sides)
    for (const z of [0.41, 0.84]) decal(arrows, 0.127 * s, 0.17, z, 0.34, 0.073, P.solarisGlow, s * 0.56);
  radial(deck, arrows, 4);
  const feet = new MeshBuilder();
  rib(
    feet,
    0,
    0.26,
    [
      [2.45, 0.2, 0.22],
      [2.35, 1, 0.17],
    ],
    P.pearl
  );
  feet.addBox(2.39, 0.87, 0, 0.1, 0.091, 0.48, P.solarisSoft);
  radial(body, feet, 8, turn / 16);
  const jet = shuttle(P);
  for (const s of sides) {
    for (const t of sides) {
      decal(body, 3.38 * s, 0.215, t * 1.66, 0.23, 0.068, P.runway);
      decal(body, 3.38 * s, 0.215, t * 2.06, 0.23, 0.068, P.runway);
    }
  }
  for (const s of sides) {
    hexDock(body, P, s * 3.14, 0.37, 0.77);
    body.merge(jet, { pos: [s * 3.14, 0.59, 0.37], scale: 0.68, rot: [0, s * 0.35, 0] });
    mast(body, P, s * 3.58, 0.2, 1.82, 0.79);
    steps(body, P, s * 1.39, 2.24, 0.8, 1.19, 0.94);
    body.addCylinder(s * 1.61, 1.1, -1.27, 0.22, 0.24, 0.21, 7, P.gold);
    serviceArm(part(s < 0 ? 'umbilicalL' : 'umbilicalR', [s * 1.61, 1.11, -1.27]), P, 1.7);
  }
  shell(body, 2.68, -1.81, 0.34, [
    [0.2, 1.59, 1.64],
    [1.09, 1.53, 1.55, P.pearl],
    [1.34, 1.24, 1.25, P.factionGold],
    [2.06, 1.18, 1.2, P.factionPanel],
    [2.24, 1.24, 1.29, P.navy],
    [2.71, 1.62, 1.62, P.solarisSoft],
    [2.84, 1.67, 1.68, P.pearlBright],
  ]);
  const scope = part('radar', [2.68, 2.84, -1.81]);
  mast(scope, P, 0, 0, 0, 0.84);
  scope.addBox(0, 0.27, 0, 0.69, 0.17, 0.21, P.silverPearl);
  part('workAir', [0, 0.19, 0], 'liftDeck').merge(jet, { scale: 1.43 });
  return finish();
}

function buildRepairBay(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'repairbay', 4, 3);
  shell(body, 0, 0, 0.47, [
    [0.2, 5.81, 4.67],
    [0.49, 5.79, 4.58, P.plazaTile],
  ]);
  const drone = shuttle(P);
  let slot = 0;
  for (const s of sides) {
    const x = s * 1.47;
    shell(body, x, 0, 0.48, [
      [0.48, 2.43, 4.48],
      [1.09, 2.31, 4.39, P.pearl],
      [1.27, 2.33, 4.42, P.navy],
      [1.37, 2.34, 4.49, P.solarisSoft],
      [1.61, 2.44, 4.61, P.factionPanel],
      [1.68, 2.35, 4.55, P.plazaTile],
    ]);
    for (const z of [-1.42, 0, 1.42]) {
      lathe(body, x, z, 10, [
        [1.68, 0.73],
        [1.74, 0.68, P.factionGold],
        [1.75, 0.59, P.navy],
        [1.76, 0.52, P.solarisSoft],
        [1.77, 0.41, P.runway],
      ]);
      part('droneSlot' + slot++, [x, 1.91, z]).merge(drone, { scale: 0.5 });
    }
    steps(body, P, x, 2.55, 0.96, 0.65, 0.32);
    hexDock(body, P, s * 3.29, 0, 0.62);
    const arm = new MeshBuilder();
    serviceArm(arm, P, 0.98);
    if (s < 0) part('crane', [-3.29, 0.9, 0]).merge(arm, 0, 0, 0, 0, turn / 4);
    else body.merge(arm, 3.29, 0.9, 0, 0, -turn / 4);
    body.addCylinder(s * 3.29, 0.67, 0, 0.16, 0.28, 0.5, 8, P.navySlate);
    body.addBox(s * 0.44, 1.12, 2.11, 0.29, 1.33, 0.32, P.gold);
    body.addBox(s * 0.4, 1.14, 2.29, 0.114, 0.74, 0.061, P.solarisGlow);
  }
  body.addBox(0, 1.52, 2.11, 0.74, 0.29, 0.29, P.solarisSoft);
  body.addBox(0, 0.79, 0, 0.52, 0.53, 3.86, P.navy);
  for (let i = -4; i <= 4; i++) body.addBox(0, 1.07, i * 0.38, 0.65, 0.1, 0.14, P.plazaTile);
  const printer = part('fabPrinter', [0, 1.33, 0]);
  printer.addBox(0, 0, 0, 0.56, 0.27, 0.63, P.gold);
  rib(
    printer,
    0,
    0.18,
    [
      [-0.34, 0, 0.08],
      [-0.34, 0.74, 0.08, 0.08],
      [0.34, 0.74, -0.08, 0.08],
      [0.34, 0, -0.08],
    ],
    P.solarisGlow
  );
  return finish();
}

function buildLaunchpad(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'launchpad', 4, 4);
  const mount = LAUNCHPAD_STACK.mountY / LAUNCHPAD_STACK.padScaleY;
  lathe(body, 0, 0, 8, [
    [0.2, 3.21],
    [0.84, 3.02, P.navySlate],
    [1.01, 3.12, P.pearl],
    [1.13, 3.09, P.factionPanel],
    [1.14, 2.69, P.pearlBright],
    [1.15, 2.64, P.gold],
    [1.14, 2.53, P.plazaTile],
    [0.94, 2.43, P.navy],
    [0.83, 2.43, P.solarisSoft],
    [0.36, 2.42, P.navySlate],
    [0.37, 1.28, P.navy],
    [0.39, 1.17, P.gold],
    [mount, 1.08, P.navySlate],
  ]);
  const foot = new MeshBuilder();
  rib(
    foot,
    0,
    0.37,
    [
      [3.49, 0.2, 0.26],
      [3.15, 0.59, 0.18],
      [2.97, 1.11, 0.14],
    ],
    P.pearl
  );
  foot.addBox(2.69, 1.17, 0, 0.68, 0.18, 0.49, P.gold);
  radial(body, foot, 8);
  // Centre the black rail precisely behind the carriage. Keep the forward arc clear for launch.
  const z = -2.62;
  shell(body, 0, z, 0.26, [
    [0.2, 2.31, 2.15],
    [1.87, 1.88, 1.78, P.pearl],
    [2.39, 1.37, 1.33, P.silverPearl],
    [7.94, 1.29, 1.22, P.pearl],
    [8.26, 1.64, 1.5, P.factionPanel],
    [8.51, 1.61, 1.45, P.pearlBright],
  ]);
  body.addBox(0, 4.62, -1.97, 0.92, 7.18, 0.21, P.navy);
  body.addBox(0, 4.61, -1.85, 0.19, 6.82, 0.084, P.solarisSoft);
  for (const s of sides) {
    rib(
      body,
      z,
      0.47,
      [
        [s * 1.12, 0.2, 0.31],
        [s * 0.94, 1.72, 0.21],
        [s * 0.68, 2.39, 0.16],
        [s * 0.65, 7.98, 0.11],
      ],
      P.factionGold
    );
    body.addBox(s * 0.38, 4.56, -1.82, 0.094, 6.81, 0.1, P.plazaTile);
    body.merge(shuttle(P), { pos: [s * 2.63, 0.24, 2.52], rot: [0, s * 0.45, 0], scale: 0.81 });
  }
  const truss = new MeshBuilder();
  for (const s of sides) {
    truss.addBox(s * 0.29, 2.39, 0, 0.085, 4.4, 0.09, P.navySlate);
    for (let i = 0; i < 5; i++)
      truss.addBox(0, 0.63 + i * 0.86, 0, 0.052, 1.01, 0.062, { ...P.gold, rot: [0, 0, s * 0.59] });
  }
  const lattice = new MeshBuilder();
  lattice.merge(truss, 0, 0, 0.29);
  radial(body, lattice, 4, 0, -3.13, -1.24);
  body.addBox(-3.13, 4.65, -1.24, 0.76, 0.19, 0.74, P.pearl);
  mast(body, P, -3.13, 4.75, -1.24, 0.63);
  body.addBox(-1.69, 3.69, -1.99, 2.95, 0.21, 0.31, { ...P.plazaTile, rot: [0, 0.45, 0] });
  const carriage = part('catchCarriage', [0, LAUNCHPAD_STACK.carriagePivotY, -2.05]);
  carriage.addBox(0, 0, 0.27, 1.58, 0.53, 0.59, P.navySlate);
  carriage.addBox(0, 0, 0.56, 1.61, 0.24, 0.12, P.gold);
  for (const s of sides) {
    const arm = part(s < 0 ? 'chopstickL' : 'chopstickR', [s * 0.62, 0, 0.25], 'catchCarriage');
    arm.addBox(0, 0, 1.17, 0.24, 0.29, 2.31, P.pearlBright);
    arm.addBox(-s * 0.1, 0, 1.27, 0.11, 0.18, 2.13, P.factionGold);
    arm.addBox(0, 0.14, 1.27, 0.09, 0.048, 1.79, P.solarisSoft);
  }
  halo(part('weldRing', [0, mount + 0.15, 0]), P, 1.26);
  const jib = part('payloadCrane', [0, 8.54, z]);
  jib.addCylinder(0, 0.07, 0, 0.44, 0.54, 0.38, 8, P.gold);
  jib.addBox(0, 0.53, 0, 0.44, 0.56, 0.58, P.factionGold);
  jib.addBox(0, 0.5, -0.88, 0.59, 0.57, 0.65, P.navySlate);
  for (const s of sides) jib.addBox(0, 0.51 + s * 0.16, 1.01, 0.27, 0.097, 4.1, P.gold);
  for (let i = 0; i < 10; i++)
    jib.addBox(0, 0.51, 0.32 + i * 0.28, 0.11, 0.073, 0.43, { ...P.gold, rot: [i % 2 ? 0.88 : -0.88, 0, 0] });
  jib.addBox(0, -0.27, 2.6, 0.055, 1.21, 0.056, P.plazaTile);
  for (const s of sides)
    jib.addPipe(
      [
        [0, -0.89, 2.6],
        [s * 0.93, -1.61, 2.6],
      ],
      0.032,
      4,
      P.silverPearl
    );
  const cable = new MeshBuilder();
  halo(cable, P, 0.98);
  jib.merge(cable, 0, -1.6, 2.6);
  shell(body, 2.33, -1.79, 0.15, [
    [0.2, 1.26, 1.32],
    [1.51, 0.72, 0.82, P.pearl],
    [3.17, 0.58, 0.63, P.factionGold],
  ]);
  const tube = part('umbilicalArm', [2.33, 3.06, -1.79]);
  tube.addBox(-0.87, 0, 0.68, 2.31, 0.25, 0.23, { ...P.pearl, rot: [0, 0.664, 0] });
  tube.addBox(-1.79, 0, 1.39, 0.45, 0.41, 0.42, P.navySlate);
  tube.addBox(-1.97, 0, 1.48, 0.16, 0.24, 0.29, P.solarisSoft);
  return finish();
}

export function buildAureliaProductionBuildings(ctx: Context, P: Paint) {
  return {
    factory: buildFactory(ctx, P),
    droidbay: buildDroidBay(ctx, P),
    repairbay: buildRepairBay(ctx, P),
    helipad: buildHelipad(ctx, P),
    launchpad: buildLaunchpad(ctx, P),
  };
}
