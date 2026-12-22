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
  petals,
  radial,
  rib,
  shell,
  sides,
  steps,
  turn,
  vent,
} from './architecture.js';
import { bone, glasshouse, hull, sweep } from './sculpt.js';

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
  // A shipyard: two white hulls lie either side of the assembly lane, held in raked frames, and the
  // lane itself stays open to the strategy camera.
  body.addBox(0, 0.226, 0, 3.55, 0.046, 5.73, P.navyDeep);
  const glass = { deck: P.vitrixGlow, shoulder: P.solarisSoft, side: P.gold, keel: P.gold };
  for (const s of sides) {
    const x = s * 2.86;
    hull(
      body,
      x,
      [
        [-2.86, 0.84, 0.2, 0.7, 2, 2.4],
        [-1.6, 1.14, 0.2, 0.8, 2.26, 2.78],
        [1.3, 1.14, 0.2, 0.8, 2.26, 2.78],
        [2.36, 0.94, 0.2, 0.72, 1.96, 2.44],
        [2.9, 0.44, 0.2, 0.6, 1.44, 1.8],
      ],
      { deck: P.factionPanel, shoulder: P.gold, side: P.pearlBright, keel: P.navy },
      0.5
    );
    hull(
      body,
      x,
      [
        [-1.72, 0.12, 2.66, 2.7, 2.82, 2.86],
        [-1.36, 0.4, 2.66, 2.72, 2.88, 2.98],
        [1.16, 0.4, 2.66, 2.72, 2.88, 2.98],
        [1.6, 0.12, 2.62, 2.66, 2.78, 2.82],
      ],
      glass,
      0.6
    );
    const frame = new MeshBuilder();
    sweep(
      frame,
      [
        [4.62, 0.2, 0.3, 0.1],
        [4.46, 1.3, 0.34, 0.12],
        [3.96, 2.36, 0.34, 0.12],
        [3.16, 3.02, 0.29, 0.11, P.gold],
        [2.3, 3.36, 0.17, 0.08, P.gold],
        [1.72, 3.44, 0.04, 0.05, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    for (const z of [-1.86, 0, 1.86]) body.merge(frame, { pos: [0, 0, s * z], rot: [0, s < 0 ? turn / 2 : 0, 0] });
    for (const z of [-0.93, 0.93]) {
      body.addBox(s * 4.02, 1.62, z, 0.16, 0.3, 0.98, { ...P.solarisSoft, rot: [0, 0, s * 0.1] });
      decal(body, s * 4.5, 0.215, z, 0.1, 1, P.gold);
    }
    body.addBox(s * 1.89, 2.42, 0, 0.36, 0.52, 4.2, P.navySlate);
    body.addBox(s * 1.89, 2.71, 0, 0.15, 0.08, 4.12, P.gold);
    body.addBox(s * 1.74, 1.27, -0.12, 0.11, 0.27, 4.14, P.conduit);
    for (const xx of [0.82, 1.02, 1.49]) decal(body, s * xx, 0.261, 0, 0.077, 5.65, xx === 1.02 ? P.gold : P.plazaTile);
    for (const z of [-1.65, -0.83, 0, 0.83, 1.65, 2.48]) decal(body, s * 1.19, 0.27, z, 0.108, 0.29, P.runway);
    // Bow lamps mark the ends of the lane.
    body.addCylinder(s * 2.86, 1.05, 2.84, 0.3, 0.34, 0.14, 10, { ...P.gold, axis: 'z' });
    body.addCylinder(s * 2.86, 1.05, 2.92, 0.18, 0.22, 0.08, 8, { ...P.solarisGlow, axis: 'z' });
    body.addBox(s * 1.07, 1.28, -1.91, 0.21, 1.3, 0.13, P.plazaTile);
    body.addBox(s * 1.07, 1.28, -1.83, 0.097, 0.94, 0.071, P.conduit);
  }
  body.addBox(0, 1.35, -2.38, 4.65, 2.26, 0.47, P.navySlate);
  body.addBox(0, 1.39, -2.06, 3.21, 1.68, 0.25, P.navy);
  body.addBox(0, 1.62, -2.62, 3.4, 0.28, 0.08, P.solarisSoft);
  body.addBox(0, 0.86, -2.62, 3.4, 0.62, 0.1, P.pearl);
  body.addBox(0, 1.53, -1.89, 1.37, 0.16, 0.107, P.indicator);
  // The bridge spans the closed end and looks down the whole lane.
  shell(body, 0, -2.36, 0.4, [
    [2.4, 3.3, 0.86],
    [2.74, 3.7, 1.1, P.pearl],
    [2.8, 3.5, 0.98, P.gold],
    [3.14, 3.66, 1.06, P.solarisGlow],
    [3.2, 3.98, 1.16, P.gold],
    [3.3, 3.98, 1.16, P.pearlBright],
    [3.56, 3.1, 0.66, P.factionPanel],
  ]);
  vent(body, P, 0, 3.56, -2.36, 1.5, 0.5);
  for (const s of sides) mast(body, P, s * 1.24, 3.54, -2.36, 0.24);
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
    door.addBox(s * 1.5, 1.22, 2.58, 0.7, 0.34, 0.12, P.factionPanel);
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
  // Five charging silos stand in an arc behind a glass lift, which delivers each droid to the court.
  shell(body, 0, -0.45, 0.52, [
    [0.2, 5.74, 6.67],
    [0.39, 5.71, 6.64, P.pearlBright],
    [0.42, 5.4, 6.33, P.navySlate],
  ]);
  shell(body, 0, -2.02, 0.9, [
    [0.4, 5.62, 3.36],
    [0.86, 5.5, 3.26, P.pearl],
    [0.92, 5.6, 3.36, P.gold],
    [1, 5.5, 3.26, P.pearlBright],
    [1, 5.16, 2.92, P.navy],
  ]);
  const silo = new MeshBuilder();
  lathe(silo, 0, 0, 12, [
    [0, 0.76],
    [0.2, 0.76, P.navy],
    [0.28, 0.72, P.gold],
    [1.24, 0.66, P.pearlBright],
    [1.3, 0.77, P.gold],
    [1.42, 0.77, P.gold],
    [1.68, 0.62, P.factionPanel],
    [1.86, 0.34, P.factionPanel],
    [1.92, 0.24, P.gold],
    [1.98, 0.08, P.solarisGlow],
  ]);
  silo.addBox(0, 0.78, 0.66, 0.46, 0.7, 0.12, { ...P.solarisSoft, rot: [-0.05, 0, 0] });
  silo.addBox(0, 0.78, 0.67, 0.56, 0.1, 0.15, P.gold);
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 8;
    const [x, z] = [2.04 * Math.cos(a), -0.82 - 1.98 * Math.sin(a)];
    const lift = i === 2 ? 1.2 : 1;
    body.merge(silo, { pos: [x, 0.98, z], scale: [1, lift, 1] });
    bone(
      body,
      [
        [x * 0.8, 0.98 + 1.84 * lift, z * 0.8 - 0.1, 0.09],
        [x * 0.52, 3.34, z * 0.52 - 0.24, 0.1],
        [x * 0.2, 3.36, z * 0.2 - 0.4, 0.11],
      ],
      6,
      P.gold
    );
  }
  pearlDish(part('radar', [1.44, 2.86, -2.22]), P, 0.44);
  lathe(body, 0, -0.49, 12, [
    [0.39, 0.78],
    [0.62, 0.74, P.navy],
    [0.72, 0.7, P.gold],
    [0.78, 0.55, P.navy],
    [3.02, 0.52, P.solarisSoft],
    [3.1, 0.7, P.gold],
    [3.34, 1.06, P.pearl],
    [3.44, 1.12, P.gold],
    [3.54, 1.08, P.gold],
    [3.74, 0.66, P.factionPanel],
    [3.8, 0.56, P.gold],
    [4, 0.36, P.solarisGlow],
    [4.06, 0.12, P.solarisGlow],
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
    body.addBox(s * 1.11, 1.13, 1.07, 0.56, 0.08, 0.58, P.gold);
    serviceArm(part(s < 0 ? 'fabArmL' : 'fabArmR', [s * 1.14, 1.18, 1.1]), P, 1.2);
    for (const z of [0.86, 2.02])
      lathe(body, s * 2.2, z, 8, [
        [0.41, 0.48],
        [0.54, 0.45, P.pearlBright],
        [0.56, 0.34, P.gold],
        [0.57, 0.3, P.navy],
        [0.58, 0.18, P.solarisGlow],
      ]);
    // Low bulwarks sweep forward to the gate like the bows of two launches.
    const bow = new MeshBuilder();
    hull(
      bow,
      0,
      [
        [-1.24, 0.16, 0.2, 0.3, 0.66, 0.74],
        [-0.1, 0.2, 0.2, 0.32, 0.78, 0.88],
        [0.62, 0.2, 0.2, 0.34, 0.96, 1.08],
      ],
      { deck: P.gold, shoulder: P.gold, side: P.pearlBright, keel: P.navy }
    );
    body.merge(bow, s * 1.7, 0, 3.42, 0, (-s * turn) / 4);
    decal(body, s * 0.79, 0.216, 3.31, 0.057, 1.09, P.gold);
  }
  const portal: [number, number, number, number?][] = [
    [-1.12, 0.2, 0.2],
    [-1.02, 1.42, 0.19],
    [-0.66, 1.9, 0.08, 0.17],
    [0, 2.06, 0, 0.17],
    [0.66, 1.9, -0.08, 0.17],
    [1.02, 1.42, -0.19],
    [1.12, 0.2, -0.2],
  ];
  rib(body, 3.42, 0.46, portal, P.factionPanel, P.pearlBright);
  rib(
    body,
    3.42,
    0.54,
    portal.map(([x, y, dx, dy = 0]) => [x * 0.93, y - 0.09, dx * 0.4, dy * 0.4]),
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
    16,
    [
      [0.2, 2.3],
      [0.72, 2.16, P.navySlate],
      [0.86, 2.6, P.pearl],
      [1.06, 2.66, P.pearlBright],
      [1.14, 2.6, P.gold],
      [1.15, 2.5, P.gold],
      [1.16, 2.06, P.factionPanel],
      [1.17, 1.94, P.gold],
      [1.15, 1.69, P.navy],
      [0.2, 1.69, P.navyDeep],
    ],
    false
  );
  const deck = part('liftDeck', [0, 1.06, 0]);
  lathe(deck, 0, 0, 16, [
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
  // Four raked fins hold the flight deck up and mark its corners from the air.
  petals(body, 4, turn / 8, (m) =>
    sweep(
      m,
      [
        [3.24, 0.2, 0.44, 0.1],
        [2.98, 0.9, 0.6, 0.12],
        [2.8, 1.5, 0.42, 0.09],
        [2.72, 1.86, 0.06, 0.05],
      ],
      P.pearlBright,
      P.gold,
      P.solarisSoft
    )
  );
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
  lathe(body, 2.9, -1.9, 12, [
    [0.2, 0.92],
    [0.42, 0.88, P.navy],
    [0.5, 0.78, P.gold],
    [1.7, 0.54, P.pearlBright],
    [1.96, 0.62, P.factionPanel],
    [2.06, 0.82, P.gold],
    [2.5, 0.98, P.solarisSoft],
    [2.6, 1.06, P.gold],
    [2.7, 1.04, P.pearlBright],
    [2.92, 0.56, P.factionPanel],
    [2.98, 0.4, P.gold],
  ]);
  const scope = part('radar', [2.9, 2.98, -1.9]);
  mast(scope, P, 0, 0, 0, 0.7);
  scope.addBox(0, 0.23, 0, 0.79, 0.17, 0.21, P.pearlBright);
  scope.addBox(0, 0.23, 0.12, 0.6, 0.09, 0.04, P.solarisGlow);
  part('workAir', [0, 0.19, 0], 'liftDeck').merge(jet, { scale: 1.43 });
  return finish();
}

function buildRepairBay(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'repairbay', 4, 3);
  // An aviary for repair drones: six perches in two rows, cupped between four team-coloured sails.
  shell(body, 0, 0, 0.9, [
    [0.2, 5.6, 5.3],
    [0.42, 5.5, 5.2, P.pearlBright],
    [0.46, 5.24, 4.94, P.gold],
    [0.47, 5.2, 4.9, P.navy],
  ]);
  const drone = shuttle(P);
  const perch = new MeshBuilder();
  lathe(perch, 0, 0, 12, [
    [0.46, 0.66],
    [0.66, 0.64, P.navy],
    [0.74, 0.6, P.gold],
    [1.16, 0.5, P.pearlBright],
    [1.42, 0.5, P.solarisSoft],
    [1.54, 0.69, P.pearl],
    [1.7, 0.7, P.gold],
    [1.75, 0.65, P.pearlBright],
    [1.75, 0.5, P.pearlBright],
    [1.76, 0.48, P.solarisGlow],
    [1.77, 0.34, P.solarisGlow],
    [1.78, 0.32, P.navy],
  ]);
  let slot = 0;
  for (const s of sides) {
    const x = s * 1.47;
    for (const z of [-1.42, 0, 1.42]) {
      body.merge(perch, x, 0, z);
      body.addBox(s * 0.62, 1.02, z, 0.7, 0.16, 0.26, P.gold);
      part('droneSlot' + slot++, [x, 1.91, z]).merge(drone, { scale: 0.5 });
    }
    lathe(body, s * 3.29, 0, 10, [
      [0.2, 0.6],
      [0.36, 0.56, P.pearl],
      [0.42, 0.44, P.gold],
      [0.9, 0.2, P.navySlate],
    ]);
    const arm = new MeshBuilder();
    serviceArm(arm, P, 0.98);
    if (s < 0) part('crane', [-3.29, 0.9, 0]).merge(arm, 0, 0, 0, 0, turn / 4);
    else body.merge(arm, 3.29, 0.9, 0, 0, -turn / 4);
    const sail = new MeshBuilder();
    sweep(
      sail,
      [
        [3.78, 0.2, 0.42, 0.11],
        [3.66, 0.9, 0.7, 0.13],
        [3.24, 1.74, 0.78, 0.12],
        [2.72, 2.2, 0.5, 0.09, P.gold],
        [2.26, 2.48, 0.06, 0.05, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    );
    for (const t of sides) body.merge(sail, { pos: [0, 0, t * 1.86], rot: [0, s < 0 ? turn / 2 : 0, 0] });
  }
  // The parts store runs between the perches, with a glasshouse at each end and the printer in the middle.
  hull(
    body,
    0,
    [
      [-2.5, 0.44, 0.44, 0.6, 0.98, 1.12],
      [-0.6, 0.62, 0.44, 0.62, 1.06, 1.2],
      [0.6, 0.62, 0.44, 0.62, 1.06, 1.2],
      [2.5, 0.44, 0.44, 0.6, 0.98, 1.12],
    ],
    { deck: P.navy, shoulder: P.gold, side: P.pearlBright, keel: P.navy },
    0.7
  );
  for (const s of sides) {
    glasshouse(
      body,
      [0, 1.12, s * 1.5],
      [0.56, 0.78],
      { ribs: 6, rows: 2, open: 0.2, width: 0.12 },
      (row) => (row ? P.solarisGlow : P.solarisSoft),
      P.gold
    );
    lathe(body, 0, s * 1.5, 8, [
      [1.84, 0.2],
      [1.94, 0.18, P.pearlBright],
      [2.06, 0.04, P.gold],
    ]);
  }
  steps(body, P, 0, 2.56, 0.9, 0.62, 0.5);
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
  lathe(body, 0, 0, 16, [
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
    [2.9, 1.36, 1.3, P.factionPanel],
    [5.6, 1.32, 1.25, P.pearlBright],
    [6.3, 1.31, 1.24, P.factionPanel],
    [7.94, 1.29, 1.22, P.pearlBright],
    [8.06, 1.72, 1.56, P.gold],
    [8.3, 1.72, 1.56, P.factionPanel],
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
