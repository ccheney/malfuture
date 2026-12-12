/** Sheets 02–04 and 06. The branch office and flight deck are replaced by the citadel. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext as Context } from '../primitives.js';
import type { AureliaPalette as Paint } from './palette.js';
import {
  campus,
  decal,
  halo,
  hexDock,
  hoop,
  lathe,
  mast,
  orb,
  pearlDish,
  radial,
  rib,
  shell,
  sides,
  steps,
  turn,
  vent,
} from './architecture.js';

function buildYard(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'yard', 4, 4, 6);
  // Shared recessed service road. The chambers above it change completely at T2 and T3.
  for (const s of sides) decal(body, s * 0.77, 0.214, 2.5, 0.07, 2.72, P.goldDeep);
  const office = part('onlyTier1');
  function pavilion(width: number, depth: number, y: number) {
    shell(office, 0, 0, 0.45, [
      [0.2, width, depth],
      [y, width - 0.55, depth - 0.55, P.pearl],
      [y + 0.13, width - 0.78, depth - 0.78, P.navyDeep],
      [y + 0.28, width - 0.78, depth - 0.78, P.solarisSoft],
      [y + 0.45, width - 0.72, depth - 0.72, P.navy],
      [y + 0.56, width, depth, P.gold],
      [y + 0.69, width - 0.06, depth - 0.06, P.pearlBright],
    ]);
  }
  pavilion(6.45, 2.93, 1.15);
  pavilion(3.18, 6.32, 1.17);
  shell(office, 0, -0.2, 0.48, [
    [1.85, 2.04, 4.45],
    [2.24, 2, 4.04, P.factionPanel],
    [2.64, 1.82, 3.24, P.pearlBright],
    [2.78, 1.48, 2.74, P.pearl],
  ]);
  const portal = new MeshBuilder();
  portal.addBox(0, 0.73, 3.05, 1.35, 1.06, 0.19, P.navy);
  rib(
    portal,
    3.19,
    0.14,
    [
      [-0.75, 0.2, 0.09],
      [-0.58, 1.17, 0.09, 0.08],
      [0.58, 1.17, 0.09, -0.08],
      [0.75, 0.2, 0.09],
    ],
    P.gold
  );
  radial(office, portal, 4);
  for (const s of sides) {
    vent(office, P, s * 2.46, 1.84, 0, 0.69, 1.15);
    office.addBox(s * 0.99, 2.26, -0.3, 0.1, 0.19, 1.83, P.solarisSoft);
  }
  mast(office, P, 0, 2.76, -0.88, 1.12);
  pearlDish(part('radar', [0, 2.78, 0.51], null, 1, 1), P, 0.58);
  const hq = part('tier2', [0, 0, 0], null, 2, 2);
  shell(hq, 0, -0.4, 0.65, [
    [0.2, 3.6, 4.66],
    [0.6, 3.3, 4.23, P.pearl],
    [1.32, 2.2, 2.55, P.silverPearl],
    [1.45, 2.84, 3.07, P.factionGold],
    [1.87, 2.76, 3.02, P.navy],
    [2.49, 2.16, 3.1, P.factionPanel],
  ]);
  shell(
    hq,
    0,
    0,
    0.69,
    [
      [2.36, 1.96, 5],
      [2.55, 2.35, 5.73, P.pearl],
      [2.91, 2.4, 5.83, P.solarisSoft],
      [3.06, 2.58, 5.94, P.gold],
      [3.24, 2.5, 5.72, P.pearlBright],
    ],
    P.navy
  );
  // The canopy has swept outer tips and a short, straight leading edge at its root.
  const wing = new MeshBuilder();
  const shape: [number, number, number, number][] = [
    [0.49, -0.49, 0, 1.68],
    [1.79, -0.54, 0, 1.52],
    [2.32, -0.26, 0, 0.7],
    [3.71, -0.22, 0, 0.45],
    [3.84, -0.22, 0, 0.29],
  ];
  const skin = new MeshBuilder();
  rib(skin, 0, 0.23, shape, P.pearlBright, P.pearlBright);
  wing.merge(skin, 0, 3.08, 0, turn / 4);
  const rim = new MeshBuilder();
  rib(rim, 0, 0.12, shape, P.factionGold);
  wing.merge(rim, 0, 2.91, 0, turn / 4);
  shell(wing, 2.03, 1.11, 0.38, [
    [0.2, 1.58, 2.62],
    [0.83, 1.21, 2.1, P.navySlate],
    [0.89, 1.87, 2.78, P.navy],
    [1.04, 1.89, 2.76, P.pearl],
  ]);
  decal(wing, 2.03, 1.052, 2.14, 0.68, 0.1, P.solarisGlow);
  for (const s of sides) {
    hq.merge(wing, { scale: [s, 1, 1] });
    mast(hq, P, s * 0.81, 3.26, -1, 0.94);
    hq.addPrism(s * 0.81, 3.38, -1, 8, 0.31, 0.46, 0.34, P.gold);
  }
  const roof = new MeshBuilder();
  rib(
    roof,
    0,
    1.12,
    [
      [-2.52, 3.2, 0, 0.15],
      [-2.09, 3.54, 0, 0.41],
      [-0.38, 3.52, 0, 0.46],
      [1.29, 3.29, 0, 0.19],
      [1.93, 3.25, 0, 0.1],
    ],
    P.pearlBright,
    P.pearl
  );
  rib(
    roof,
    0,
    0.71,
    [
      [-0.61, 3.93, 0, 0.08],
      [0.07, 3.94, 0, 0.18],
      [1.44, 3.48, 0, 0.13],
    ],
    P.solarisGlow,
    P.navy
  );
  hq.merge(roof, 0, 0, 0, 0, -turn / 4);
  const crane = part('crane', [0, 1.42, -1.81], null, 2, 2);
  crane.addBox(0, 0, -0.51, 1.12, 0.28, 1.6, P.goldDeep);
  crane.addBox(0, 0.14, -1.2, 0.74, 0.21, 0.52, P.solarisSoft);

  const tower = part('tier3');
  lathe(tower, 0, 0, 8, [
    [0.2, 3.19],
    [0.38, 3.24, P.pearl],
    [0.75, 3.13, P.navySlate],
    [0.98, 3.24, P.pearlBright],
    [1.17, 2.81, P.pearl],
    [1.69, 2.56, P.navy],
    [1.86, 2.67, P.gold],
    [2.92, 2.48, P.pearl],
    [3.17, 2.34, P.navy],
    [3.41, 2.56, P.factionPanel],
    [3.77, 2.37, P.pearlBright],
    [4, 1.84, P.navy],
    [5.34, 1.53, P.pearl],
    [5.57, 1.45, P.navy],
    [5.8, 1.51, P.solarisSoft],
    [6.09, 1.51, P.pearlBright],
    [6.14, 1.05, P.gold],
    [6.16, 0.81, P.solarisGlow],
  ]);
  const pier = new MeshBuilder();
  rib(
    pier,
    0,
    0.56,
    [
      [3.22, 0.2, 0.32],
      [3.06, 1.3, 0.26],
      [2.55, 1.96, 0.25],
      [2.42, 3.61, 0.23],
      [1.66, 4.24, 0.16],
      [1.51, 5.37, 0.08],
    ],
    P.factionGold,
    P.gold
  );
  rib(
    pier,
    0,
    0.22,
    [
      [3.41, 0.63, 0.06],
      [3.32, 1.25, 0.055],
      [2.8, 1.96, 0.06],
      [2.65, 3.35, 0.035],
    ],
    P.solarisGlow
  );
  radial(tower, pier, 4, turn / 8);
  const court = new MeshBuilder();
  steps(court, P, 0, 3.4, 1.18, 0.78, 0.77);
  court.addBox(0, 1.95, 2.39, 1.23, 1.94, 0.34, P.navy);
  court.addBox(0, 1.82, 2.57, 0.69, 1.64, 0.08, P.solarisSoft);
  for (const s of sides) {
    rib(
      court,
      2.26,
      0.4,
      [
        [s * 0.92, 0.91, 0.19],
        [s * 0.87, 2.91, 0.15],
        [s * 0.72, 3.63, 0.09],
      ],
      P.gold
    );
    court.addBox(s * 0.62, 2.79, 2.57, 0.1, 0.52, 0.07, P.gold);
    court.addBox(s * 0.4, 4.39, 1.65, 0.14, 0.78, 0.09, P.navy);
  }
  radial(tower, court, 4);
  const holo = part('holo', [0, 6.97, 0], null, 3, 3);
  hoop(holo, 0.95, 0.11, 0.11, P.solarisGlow);
  for (const s of sides) holo.addBox(s * 0.91, 0, 0, 0.38, 0.2, 0.24, P.gold);
  orb(part('beacon', [0, 6.39, 0], null, 3), P, 0.36);

  const crown = part('tier4');
  const corner = new MeshBuilder();
  rib(
    corner,
    0,
    0.39,
    [
      [4.54, 0.2, 0.44],
      [4.47, 0.85, 0.29],
      [4.3, 2.34, 0.07],
    ],
    P.pearlBright,
    P.gold
  );
  rib(
    corner,
    0,
    0.16,
    [
      [4.25, 0.68, 0.05],
      [4.17, 2.59, 0.045],
    ],
    P.solarisGlow
  );
  corner.addBox(3.59, 1, 0, 1.75, 0.18, 0.28, P.gold);
  rib(
    corner,
    0,
    0.43,
    [
      [2.64, 1.11, 0.23],
      [2.65, 3.5, 0.22],
      [2.53, 4.77, 0.07],
    ],
    P.gold
  );
  rib(
    corner,
    0,
    0.35,
    [
      [1.88, 3.71, 0.24],
      [1.62, 5.39, 0.16],
      [1.56, 6.19, 0.19],
      [1.13, 7.37, 0.065],
    ],
    P.gold
  );
  radial(crown, corner, 4, turn / 8);
  crown.addPrism(0, 6.91, 0, 8, 0.11, 0.28, 1.62, P.solarisGlow);
  halo(part('driveRotor', [0, 7.86, 0], null, 4), P, 1.5, true);
  return finish();
}

function buildPower(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'power', 3, 2);
  lathe(body, 0, 0, 16, [
    [0.2, 1.49],
    [0.63, 1.36, P.silverPearl],
    [0.75, 1.26, P.navy],
    [0.84, 1.24, P.solarisSoft],
    [0.95, 1.41, P.factionGold],
    [1.35, 1.36, P.pearl],
    [1.69, 1.22, P.pearlBright],
    [1.95, 0.94, P.factionPanel],
    [2.1, 0.71, P.pearlBright],
    [2.17, 0.57, P.gold],
    [1.89, 0.52, P.navy],
    [1.92, 0.43, P.solarisGlow],
  ]);
  // Both ducted fans share the same horizontal shaft. Their blades are pitched.
  const axle = part('driveWheel', [0, 1.53, 0]);
  const shroud = new MeshBuilder(),
    fan = new MeshBuilder();
  lathe(
    shroud,
    0,
    0,
    16,
    [
      [-0.17, 0.91],
      [0.12, 0.91, P.goldDeep],
      [0.21, 0.84, P.factionGold],
      [0.21, 0.73, P.gold],
      [0.06, 0.71, P.solarisSoft],
      [-0.17, 0.73, P.navy],
      [-0.17, 0.91, P.silverPearl],
    ],
    false
  );
  lathe(fan, 0, 0, 8, [
    [-0.25, 0.21],
    [0.14, 0.25, P.navy],
    [0.22, 0.22, P.gold],
    [0.26, 0.15, P.solarisGlow],
  ]);
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 10;
    fan.addBox(0.46 * Math.cos(a), 0, 0.46 * Math.sin(a), 0.56, 0.055, 0.18, { ...P.pearlBright, rot: [0.54, -a, 0] });
  }
  for (const s of sides) {
    const x = s * 2.01;
    body.merge(shroud, x, 1.53, 0, 0, 0, (-s * turn) / 4);
    axle.merge(fan, x, 0, 0, 0, 0, (-s * turn) / 4);
    body.addCylinder(s * 1.61, 1.53, 0, 0.27, 0.34, 0.85, 8, { ...P.navySlate, axis: 'x' });
    rib(
      body,
      0,
      0.5,
      [
        [x, 0.2, 0.44],
        [x, 0.7, 0.26],
        [x, 1.33, 0.12],
      ],
      P.pearl
    );
    hexDock(body, P, s * 2.33, 1.3, 0.52);
    shell(body, s * 1.98, -1.18, 0.1, [
      [0.2, 1.06, 0.96],
      [0.98, 0.84, 0.81, P.factionPanel],
    ]);
    vent(body, P, s * 1.98, 0.98, -1.18, 0.69, 0.59);
    body.addPipe(
      [
        [s * 1.02, 0.45, -0.6],
        [s * 1.56, 0.45, -1.29],
        [s * 1.96, 0.45, -1.29],
      ],
      0.09,
      5,
      P.gold
    );
    body.addPipe(
      [
        [s * 0.61, 0.52, 1.1],
        [s * 0.74, 0.53, 1.46],
        [s * 0.74, 0.21, 1.6],
      ],
      0.083,
      5,
      P.silverPearl
    );
  }
  steps(body, P, 0, 1.53, 0.81, 0.54, 0.55);
  const outlet = part('heatVent', [0, 1.9, 0]);
  outlet.addPrism(0, 0.12, 0, 9, 0.18, 0.38, 0.3, P.solarisGlow);
  for (const s of sides) {
    const coil = part(s < 0 ? 'turbine' : 'turbine2', [0, 2.09, 0]);
    for (let i = 0; i < 4; i++) {
      const a = (i * turn) / 4;
      coil.addPrism(
        Math.cos(a) * (0.34 + s * 0.08),
        0.18,
        Math.sin(a) * (0.34 + s * 0.08),
        4,
        0.008,
        0.045,
        0.57,
        P.solarisGlow
      );
    }
  }
  return finish();
}

// One continuous curved shell arches from the rear compressor to the lip of the crystal tray.
function buildRefinery(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'refinery', 4, 3, 4.45);
  shell(body, 0, -0.69, 0.29, [
    [0.2, 3.33, 3.46],
    [0.81, 3.26, 3.31, P.navy],
    [2.17, 2.99, 2.82, P.silverPearl],
    [2.61, 2.25, 2.23, P.factionPanel],
  ]);
  const hood = new MeshBuilder();
  for (const s of sides) {
    rib(
      hood,
      s * 0.88,
      0.42,
      [
        [-2.48, 0.2, 0.23],
        [-2.25, 2.42, 0.2, -0.07],
        [-1.88, 2.72, 0.09, -0.18],
        [0.07, 2.72, 0, -0.18],
        [0.51, 2.51, -0.1, -0.18],
        [1.03, 1.98, -0.17, -0.11],
        [1.21, 0.87, -0.16, -0.04],
        [1.4, 0.65, -0.1, -0.1],
        [2.34, 0.65, -0.02, -0.13],
        [2.79, 0.24, -0.09, -0.04],
      ],
      P.pearlBright,
      P.pearl
    );
    rib(
      hood,
      s * 0.88,
      0.16,
      [
        [1.18, 2.03, 0.035],
        [1.38, 0.97, 0.035],
        [1.54, 0.79, 0, 0.035],
        [2.4, 0.79, 0, 0.035],
        [2.81, 0.33, 0.025, 0.02],
      ],
      P.factionGold
    );
    const x = s * 1.75;
    shell(body, x, 1.11, 0.18, [
      [0.2, 1.27, 1.98],
      [0.31, 1.22, 2, P.gold],
      [1.21, 1.11, 1.93, P.pearl],
      [1.68, 0.89, 1.34, P.pearlBright],
    ]);
    body.addBox(x, 0.61, 2.08, 0.82, 0.79, 0.16, P.gold);
    body.addBox(x, 0.59, 2.14, 0.7, 0.67, 0.11, P.navy);
    steps(body, P, x, 2.49, 0.51, 0.69, 0.45);
    for (const dx of [-0.14, 0.14])
      body.addPipe(
        [
          [x + dx, 1.62, 1.15],
          [x + dx, 2.02, 1.15],
          [x + dx, 2.17, 0.92],
          [x * 0.8, 2.17, 0.32],
        ],
        0.069,
        6,
        P.plazaTile
      );
    const brace = new MeshBuilder();
    rib(
      brace,
      0,
      0.77,
      [
        [1.14, 2.68, 0.15],
        [1.82, 1.94, 0.24],
        [1.92, 0.24, 0.23],
      ],
      P.navy,
      P.navySlate
    );
    rib(
      brace,
      0,
      0.34,
      [
        [1.32, 2.68, 0.07],
        [2.06, 1.93, 0.08],
        [2.14, 1.65, 0.08],
      ],
      P.solarisSoft
    );
    body.merge(brace, { pos: [0, 0, -0.6], scale: [s, 1, 1] });
  }
  rib(
    hood,
    0,
    1.38,
    [
      [0.22, 2.36, 0, 0.24],
      [0.79, 2.21, 0.07, 0.16],
      [1.13, 1.92, 0.1, 0.09],
      [1.32, 1.65, 0.08, 0.04],
    ],
    P.solarisSoft,
    P.navy
  );
  hood.addBox(1.34, 1.66, 0, 0.19, 0.15, 1.39, P.gold);
  body.merge(hood, 0, 0, 0, 0, -turn / 4);
  shell(body, 0, 1.8, 0.11, [
    [0.2, 1.53, 1.85],
    [0.48, 1.65, 1.79, P.pearl],
    [0.51, 1.38, 1.54, P.navyDeep],
  ]);
  const scanner = part('crusher', [0, 1.57, 1.33]);
  hoop(scanner, 0.53, 0.082, 0.08, P.gold, 0, 0, 10);
  for (const s of sides)
    scanner.addPipe(
      [
        [s * 0.35, 0, 0],
        [0, -0.69, 0],
      ],
      0.028,
      4,
      P.solarisGlow
    );
  part('hopperCargo', [0, 0.52, 1.91]).addCrystalCluster(0, 0, 0, 7, 0.68, 1.05, { seed: 17 });
  part('beacon', [0, 2.58, 1]).addBox(0, 0, 0, 0.87, 0.14, 0.1, P.solarisGlow);

  const roof = part('onlyTier1');
  shell(roof, 0, -0.82, 0.21, [
    [2.55, 1.39, 2.61],
    [3.04, 1.18, 1.84, P.pearlBright],
  ]);
  vent(roof, P, 0, 3.04, -1.1, 0.82, 0.97);
  mast(roof, P, 0, 3.04, -0.29, 0.92);
  shell(roof, -2.74, -0.78, 0.37, [
    [0.2, 1, 1.78],
    [0.77, 0.91, 1.73, P.navySlate],
    [0.9, 2.09, 2.45, P.silverPearl],
    [0.97, 2.15, 2.42, P.pearlBright],
  ]);
  const tanks = part('tier2');
  hexDock(tanks, P, -3.05, 1.73, 0.65);
  for (const s of sides) {
    const x = 2.51 * s;
    lathe(tanks, x, -1.97, 10, [
      [0.2, 0.68],
      [0.61, 0.58, P.navySlate],
      [1.08, 0.51, P.pearl],
      [1.36, 0.56, P.gold],
      [3.39, 0.48, P.pearlBright],
      [3.68, 0.56, P.factionGold],
      [4.13, 0.43, P.pearlBright],
      [4.2, 0.29, P.navy],
      [4.16, 0.21, P.solarisSoft],
    ]);
    tanks.addBox(x, 2.39, -1.49, 0.2, 1.33, 0.12, P.indicator);
    tanks.addPipe(
      [
        [s * 1.18, 2.19, -1.2],
        [s * 1.52, 2.7, -1.2],
        [s * 1.72, 2.74, -1.49],
        [x, 2.74, -1.94],
      ],
      0.12,
      6,
      P.solarisSoft
    );
    tanks.addPipe(
      [
        [x, 0.43, -2.19],
        [s * 3.38, 0.43, -2.19],
        [s * 3.38, 2, -2.19],
        [x, 2, -2.19],
      ],
      0.089,
      5,
      P.silverPearl
    );
    for (const z of [-0.61, 0.42, 1.45]) {
      if (s === -1 && z > 1) continue;
      shell(tanks, s * 3.03, z, 0.08, [
        [0.2, 1.54, 0.94],
        [0.38, 1.62, 0.99, P.plazaTile],
        [0.42, 1.43, 0.8, P.navySlate],
      ]);
      decal(tanks, s * 3.6, 0.44, z, 0.087, 0.53, P.runway);
      tanks.addBox(s * 2.42, 0.69, z, 0.87, 0.21, 1, P.gold);
      decal(tanks, s * 2.42, 0.81, z, 0.67, 0.74, P.solarisSoft);
    }
  }
  const top = part('tier3');
  lathe(top, 0, -0.6, 12, [
    [2.42, 0.89],
    [2.98, 0.97, P.navy],
    [3.13, 0.79, P.gold],
    [3.17, 0.64, P.solarisGlow],
  ]);
  const claw = new MeshBuilder();
  rib(
    claw,
    0,
    0.33,
    [
      [0.96, 2.6, 0.14],
      [1.07, 3.2, 0.18],
      [0.73, 4.05, 0.056],
    ],
    P.factionGold
  );
  radial(top, claw, 4, turn / 8, 0, -0.6);
  for (const s of sides)
    top.addPipe(
      [
        [s * 2.5, 4.15, -1.97],
        [s * 2.47, 4.67, -1.85],
        [s * 2.04, 4.95, -1.31],
        [s * 1.52, 4.95, -0.61],
      ],
      0.115,
      7,
      P.plazaTile
    );
  const core = part('driveRotor', [0, 4.95, -0.6], null, 3);
  orb(core, P, 0.46);
  hoop(core, 0.9, 0.04, 0.05, P.solarisGlow, 0.9);
  hoop(core, 1.05, 0.04, 0.046, P.solarisSoft, -0.8);
  const frame = new MeshBuilder();
  halo(frame, P, 1.67, true);
  top.merge(frame, 0, 4.95, -0.6);
  top.addPrism(0, 3.86, -0.6, 7, 0.2, 0.39, 1.43, P.solarisSoft);
  return finish();
}

function buildExtractor(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'extractor', 3, 2, 4);
  shell(body, 0, -0.64, 0.16, [
    [0.2, 4.27, 2.38],
    [0.5, 4.23, 2.41, P.navySlate],
    [1.46, 4.01, 2.22, P.pearl],
    [1.82, 3.69, 1.74, P.pearlBright],
  ]);
  body.addBox(0, 0.89, 0.54, 1.73, 1.4, 0.19, P.navyDeep);
  body.addBox(0, 0.85, 0.64, 1.29, 0.86, 0.06, P.bullionGlow);
  body.addBox(0, 0.58, 0.83, 1.16, 0.21, 0.63, P.navySlate);
  for (const s of sides) {
    const x = s * 1.53;
    const housing = new MeshBuilder();
    rib(
      housing,
      0,
      0.86,
      [
        [-1.58, 0.2, 0.25],
        [-1.5, 1.47, 0.27, -0.09],
        [-1.07, 1.83, 0.13, -0.18],
        [0.24, 1.83, -0.085, -0.18],
        [0.63, 1.34, -0.17, -0.09],
        [0.66, 0.2, -0.17],
      ],
      P.factionPanel,
      P.silverPearl
    );
    housing.addBox(0.72, 1.45, 0, 0.13, 0.55, 0.54, { ...P.navy, rot: [0, 0, 0.62] });
    body.merge(housing, x, 0, 0, 0, -turn / 4);
    body.addPipe(
      [
        [x, 1.1, -0.86],
        [s * 2.36, 1.1, -0.86],
        [s * 2.53, 0.91, -0.86],
        [s * 2.53, 0.2, -0.86],
      ],
      0.125,
      6,
      P.plazaTile
    );
    body.addPipe(
      [
        [x, 0.52, 0.14],
        [s * 2.46, 0.52, 0.14],
        [s * 2.46, 0.2, 0.27],
      ],
      0.088,
      6,
      P.gold
    );
    body.addBox(s * 2.06, 0.37, 0.97, 1.21, 0.33, 1.17, P.silverPearl);
  }
  const bin = part('onlyTier1');
  const stage2 = part('onlyTier2');
  for (const stage of [bin, stage2]) {
    shell(stage, 0, 1.31, 0.13, [
      [0.2, 1.94, 0.83],
      [0.7, 2.48, 1.18, P.navySlate],
      [0.75, 2.21, 0.99, P.navyDeep],
    ]);
    stage.addBox(0, 0.59, 1.87, 0.67, 0.1, 0.06, P.solarisSoft);
  }
  const scrap = part('hopperCargo', [0, 0.75, 1.32], null, 1, 2);
  for (let i = 0; i < 12; i++)
    scrap.addBox(0.74 * Math.cos(i * 4), 0.11 + i * 0.022, 0.26 * Math.sin(i * 3.7), 0.34, 0.17, 0.23, {
      ...(i % 3 ? P.plazaTile : P.goldDeep),
      rot: [i * 0.8, i * 0.5, 0.45],
    });
  const arm = part('drivePiston1', [2.06, 0.55, 1.23]);
  rib(
    arm,
    0,
    0.22,
    [
      [0, -0.16, 0.21],
      [-0.03, 0.94, 0.15, 0.06],
      [-0.85, 0.81, 0, 0.1],
      [-0.97, 0.44, 0.08],
    ],
    P.navySlate,
    P.pearl
  );
  arm.addBox(-0.97, 0.36, 0, 0.31, 0.19, 0.28, P.gold);
  steps(bin, P, -2.05, 1.64, 0.66, 0.51, 0.34);
  shell(bin, 0, -0.59, 0.24, [
    [1.76, 2.19, 2.13],
    [1.94, 2.14, 2.08, P.navy],
    [2.01, 2.08, 2.05, P.bullionGlow],
    [2.33, 1.82, 1.88, P.pearlBright],
  ]);
  vent(bin, P, 0, 2.33, -0.59, 1.25, 1.16, 7);
  const kiln = part('kilnDrum', [0, 1.82, -0.59], null, 2);
  lathe(kiln, 0, 0, 12, [
    [-0.08, 0.89],
    [0.15, 0.8, P.navySlate],
    [0.22, 0.76, P.factionGold],
    [0.24, 0.61, P.solarisSoft],
  ]);
  for (let i = 0; i < 6; i++)
    decal(
      kiln,
      Math.sin((i * turn) / 6) * 0.44,
      0.26,
      Math.cos((i * turn) / 6) * 0.44,
      0.16,
      0.26,
      P.solarisGlow,
      (i * turn) / 6
    );
  vent(bin, P, -1.54, 2.01, -0.57, 0.53, 0.93);
  const slats = part('heatVent', [1.51, 2.04, -0.71]);
  for (let i = 0; i < 4; i++) slats.addBox(0, 0, (i - 1.5) * 0.23, 0.55, 0.08, 0.14, P.navySlate);
  part('beacon', [0, 1.48, 0.66]).addBox(0, 0, 0, 1.13, 0.1, 0.06, P.bullionGlow);
  const forge = part('tier2');
  for (const s of sides) {
    const x = s * 1.53;
    rib(
      forge,
      -0.58,
      0.48,
      [
        [x, 1.87, 0.34],
        [x, 2.39, 0.22],
        [s * 1.38, 3.18, 0.19],
      ],
      P.gold,
      P.pearl
    );
    forge.addCylinder(s * 1.38, 3.16, -0.58, 0.245, 0.24, 0.57, 9, { ...P.gold, axis: 'z' });
    forge.addCylinder(s * 1.38, 3.16, -0.58, 0.125, 0.125, 0.61, 8, { ...P.navySlate, axis: 'z' });
    forge.addPipe(
      [
        [s * 1.36, 3.19, -0.58],
        [s * 0.55, 3.55, -0.58],
      ],
      0.136,
      7,
      P.solarisGlow
    );
    forge.addPipe(
      [
        [s * 0.55, 3.55, -0.58],
        [s * 0.25, 3.27, -0.54],
        [s * 0.41, 2.95, -0.75],
        [0, 2, -0.59],
      ],
      0.026,
      4,
      P.solarisGlow
    );
    rib(
      forge,
      1.4,
      0.32,
      [
        [s * 1.54, 0.45, 0.17],
        [s * 1.35, 1.9, 0.09],
      ],
      P.gold,
      P.navySlate
    );
  }
  forge.addBox(0, 1.91, 1.4, 3.15, 0.25, 0.37, P.gold);
  forge.addBox(0, 2.04, 1.4, 2.97, 0.048, 0.17, P.navy);
  const grab = part('drivePiston', [0, 1.9, 1.4], null, 2);
  grab.addBox(0, 0, 0, 0.44, 0.39, 0.49, P.pearl);
  grab.addPrism(0, -0.41, 0, 6, 0.084, 0.13, 0.53, P.navy);
  grab.addPrism(0, -0.68, 0, 7, 0.18, 0.19, 0.18, P.solarisGlow);
  const mill = part('tier3');
  const disk = part('driveRotor', [0, 4.39, -0.59], null, 3);
  halo(disk, P, 1.34);
  lathe(disk, 0, 0, 12, [
    [-0.36, 0.46],
    [-0.17, 0.94, P.navy],
    [0.01, 0.93, P.pearl],
    [0.33, 0.53, P.pearlBright],
    [0.38, 0.48, P.gold],
    [0.4, 0.36, P.factionPanel],
  ]);
  for (const s of sides) {
    disk.addBox(s * 0.98, -0.08, 0, 0.44, 0.14, 0.18, P.gold);
    mill.addBox(s * 1.94, 0.61, 1.21, 0.86, 0.17, 0.68, P.factionGold);
    for (const dz of [-0.15, 0.15]) mill.addBox(s * 1.94, 0.79, 1.21 + dz, 0.66, 0.21, 0.26, P.pearlBright);
  }
  const coil = part('driveFloat', [0, 3.03, -0.58], null, 3);
  for (let i = 0; i < 4; i++) hoop(coil, 0.49 - i * 0.059, 0.034, 0.036, P.solarisGlow, 0.34, 0, 10, (i - 1.5) * 0.42);
  lathe(mill, 0, 1.17, 12, [
    [0.2, 0.71],
    [0.4, 0.74, P.gold],
    [0.65, 0.72, P.navySlate],
    [0.69, 0.71, P.solarisSoft],
  ]);
  const stamp = new MeshBuilder();
  decal(stamp, 0, 0.705, 0.47, 0.145, 0.28, P.silverPearl);
  radial(mill, stamp, 8, 0, 0, 1.17);
  return finish();
}
function buildSilo(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'silo', 2, 3, 3.55);
  shell(body, 0, -0.19, 0.25, [
    [0.2, 3.52, 4.92],
    [0.68, 3.39, 4.81, P.plazaTile],
    [0.78, 3.34, 4.69, P.navySlate],
  ]);
  shell(body, 0, 2.28, 0.17, [
    [0.2, 3.06, 0.71],
    [1.14, 2.91, 0.67, P.pearl],
    [1.52, 2.58, 0.66, P.pearlBright],
  ]);
  body.addBox(0, 0.76, 2.68, 1.22, 1.17, 0.34, P.factionPanel);
  body.addBox(0, 0.66, 2.84, 0.82, 0.91, 0.12, P.navy);
  // The centre sight glass stays readable at both tiers, independent of tank orientation.
  const cargo = part('cargo', [0, 0.76, -0.21]);
  cargo.addCylinder(0, 0.98, 0, 0.29, 0.29, 1.94, 9, P.vitrixGlow);
  cargo.addBox(0, 0.46, 3, 0.34, 0.91, 0.06, P.solarisGlow);
  const valve = part('pressureValve', [0, 1.57, 2.26]);
  lathe(valve, 0, 0, 8, [
    [-0.12, 0.33],
    [0.11, 0.3, P.factionGold],
    [0.15, 0.19, P.solarisGlow],
  ]);
  const low = part('onlyTier1');
  shell(low, 0, -1.77, 0.21, [
    [0.74, 3.49, 1.85],
    [1.73, 3.46, 1.78, P.pearl],
    [2.04, 2.9, 1.68, P.factionPanel],
  ]);
  const high = part('tier2');
  for (const s of sides) {
    const x = s * 0.89;
    vent(low, P, x, 2.04, -1.79, 0.87, 1.02);
    mast(low, P, x, 2.04, -2.44, 0.41);
    const tank = new MeshBuilder();
    lathe(tank, 0, 0, 10, [
      [-1.01, 0.55],
      [-0.82, 0.62, P.silverPearl],
      [-0.59, 0.59, P.navySlate],
      [0.98, 0.58, P.vitrixGlow],
      [1.1, 0.62, P.navy],
      [1.39, 0.62, P.silverPearl],
      [1.71, 0.37, P.pearl],
    ]);
    low.merge(tank, x, 1.28, 0, turn / 4);
    low.addPipe(
      [
        [x, 0.7, -1.25],
        [s * 1.79, 0.65, -1.22],
        [s * 1.78, 0.23, -1.21],
      ],
      0.1,
      6,
      P.navy
    );
    for (const z of [-1.58, 0.98]) {
      lathe(high, x, z, 10, [
        [0.7, 0.76],
        [1.03, 0.63, P.pearl],
        [1.18, 0.64, P.gold],
        [2.36, 0.58, P.solarisSoft],
        [2.49, 0.63, P.factionGold],
        [2.86, 0.59, P.solarisSoft],
        [3.08, 0.65, P.gold],
        [3.18, 0.48, P.pearlBright],
      ]);
      high.addPipe(
        [
          [x, 3.18, z],
          [x, 3.46, z],
          [x * 0.85, 3.55, z],
          [0, 3.55, z],
        ],
        0.091,
        6,
        P.navySlate
      );
      high.addBox(x, 1.84, z + 0.572, 0.126, 1.04, 0.06, P.solarisGlow);
    }
    rib(
      high,
      -0.29,
      0.44,
      [
        [s * 1.68, 0.72, 0.17],
        [s * 1.56, 3.08, 0.14],
        [s * 1.29, 3.46, 0.13, -0.11],
        [0, 3.46, 0, -0.16],
      ],
      P.factionGold
    );
  }
  high.addBox(0, 3.44, -0.32, 0.46, 0.31, 3.87, P.gold);
  high.addBox(0, 3.6, -0.32, 0.16, 0.04, 3.76, P.conduit);
  high.addBox(0, 2.53, 1.85, 0.33, 2.18, 0.38, P.gold);
  lathe(part('drivePulse', [0, 3.66, -0.29], null, 2), 0, 0, 10, [
    [-0.37, 0.38],
    [0.06, 0.43, P.gold],
    [0.1, 0.33, P.solarisGlow],
  ]);
  return finish();
}

function buildAlloySilo(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'alloysilo', 3, 2, 2.25);
  // A genuinely open vault. Each wall is a tapered girder with an interior track.
  const low = part('onlyTier1'),
    high = part('tier2');
  const cargo = part('ingotCargo', [0, 0.22, 0]);
  const crane = part('stackerCrane', [0, 1.34, 0]);
  for (const s of sides) {
    rib(
      body,
      0,
      2.99,
      [
        [s * 2.49, 0.2, 0.29],
        [s * 2.32, 1.12, 0.17],
        [s * 2.32, 1.27, 0.21],
      ],
      P.pearl,
      P.silverPearl
    );
    shell(body, 0, s * 1.43, 0.13, [
      [0.2, 5.12, 0.67],
      [1.16, 4.99, 0.46, P.factionPanel],
      [1.29, 4.9, 0.47, P.pearlBright],
    ]);
    body.addBox(0, 1.33, s * 1.43, 4.51, 0.09, 0.19, P.navy);
    crane.addBox(0, 0.31, s * 1.43, 0.31, 0.71, 0.29, P.navySlate);
    for (const dx of [-2.41, -1.09, 1.09, 2.41]) {
      for (const stage of [low, high])
        rib(
          stage,
          s * 1.47,
          0.76,
          [
            [dx * 1.07, 0.2, 0.18],
            [dx, 1.31, 0.13],
            [dx, 1.44, 0.12],
          ],
          stage === low ? P.navySlate : P.factionGold
        );
    }
    high.addBox(s * 2.46, 1.23, 0, 0.23, 0.23, 2.94, P.gold);
    for (const x of [-1.47, -0.49, 0.49, 1.47]) {
      for (let i = 0; i < 4; i++) {
        cargo.addBox(x, 0.14 + i * 0.28, s * 0.57, 0.8, 0.25, 0.83, i === 3 ? P.gold : P.goldDeep);
        decal(cargo, x, 0.27 + i * 0.28, s * 0.57, 0.047, 0.81, P.navySlate);
      }
    }
  }
  body.addBox(0, 0.72, 1.75, 1.72, 1.09, 0.22, P.gold);
  low.addBox(0, 0.67, 1.85, 1.41, 0.94, 0.1, P.navySlate);
  low.addCylinder(0, 0.71, 1.902, 0.21, 0.21, 0.05, 8, { ...P.gold, axis: 'z' });
  high.addBox(0, 0.67, 1.85, 1.45, 0.94, 0.1, P.navySlate);
  high.addBox(0, 0.632, 1.902, 1.21, 0.81, 0.03, P.bullionGlow);
  for (const s of sides) {
    high.addBox(s * 0.54, 0.67, 1.918, 0.081, 0.92, 0.022, P.gold);
    high.addBox(s * 0.36, 0.67, 1.918, 0.041, 0.92, 0.022, P.goldDeep);
    body.addBox(s * 1.81, 0.79, 1.73, 0.66, 0.17, 0.063, P.navySlate);
    body.addBox(s * 1.81, 0.79, 1.77, 0.41, 0.068, 0.045, P.indicator);
    body.addBox(s * 2.67, 0.65, 0, 0.15, 0.89, 1.09, P.gold);
    body.addBox(s * 2.73, 0.57, 0, 0.071, 0.74, 0.79, P.navySlate);
  }
  crane.addBox(0, 0.69, 0, 0.36, 0.19, 3.14, P.pearlBright);
  crane.addBox(0, 0.8, 0, 0.17, 0.06, 2.87, P.navy);
  const lift = part('drivePiston', [0, 0.63, 0.26], 'stackerCrane');
  lift.addBox(0, 0, 0, 0.54, 0.44, 0.51, P.factionGold);
  lift.addBox(0, -0.37, 0, 0.08, 0.49, 0.1, P.navy);
  lift.addBox(0, -0.57, 0, 0.4, 0.13, 0.35, P.gold);
  return finish();
}

function buildGeotap(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'geotap', 3, 3);
  lathe(body, 0, 0, 16, [
    [0.2, 2.09],
    [0.63, 1.92, P.navySlate],
    [0.76, 2.02, P.pearl],
    [0.84, 1.92, P.factionPanel],
    [0.85, 1.45, P.pearlBright],
    [0.77, 1.32, P.navySlate],
    [0.72, 1.05, P.gold],
    [0.35, 0.92, P.navy],
    [0.34, 0.85, P.solarisGlow],
  ]);
  const arm = new MeshBuilder();
  rib(
    arm,
    0,
    0.47,
    [
      [2.29, 0.2, 0.39],
      [2.17, 0.92, 0.23],
      [1.99, 1.78, 0.19, 0.06],
      [1.65, 2.58, 0.16, 0.11],
      [1.23, 3.01, 0.11, 0.15],
      [0.79, 3.21, 0.08, 0.14],
    ],
    P.pearlBright,
    P.silverPearl
  );
  rib(
    arm,
    0,
    0.19,
    [
      [2.61, 0.2, 0.069],
      [2.38, 1, 0.07],
      [2.19, 1.79, 0.064],
      [1.79, 2.6, 0.036],
    ],
    P.factionGold
  );
  rib(
    arm,
    0,
    0.16,
    [
      [1.8, 1.61, 0.052],
      [1.46, 2.48, 0.046],
      [0.83, 3, 0.053],
    ],
    P.solarisGlow
  );
  radial(body, arm, 4, turn / 8);
  const collar = part('pumpArm', [0, 3.11, 0]);
  hoop(collar, 0.94, 0.19, 0.23, P.factionGold);
  hoop(collar, 0.76, 0.082, 0.18, P.solarisGlow);
  const bore = part('boreHead', [0, 0.41, 0]);
  bore.addPrism(0, 1.33, 0, 8, 0.16, 0.36, 2.71, P.solarisSoft);
  for (let i = 0; i < 3; i++) {
    const a = (i * turn) / 3;
    bore.addPipe(
      [
        [Math.cos(a) * 0.68, 0, Math.sin(a) * 0.68],
        [Math.cos(a + 0.76) * 0.52, 1.3, Math.sin(a + 0.76) * 0.52],
        [Math.cos(a + 1.31) * 0.31, 2.76, Math.sin(a + 1.31) * 0.31],
      ],
      0.042,
      5,
      P.solarisGlow
    );
  }
  const valves = part('ventValve', [0, 0.82, 0]);
  for (const s of sides) {
    shell(body, s * 2.38, 0, 0.15, [
      [0.2, 1.03, 1.06],
      [0.81, 0.74, 0.77, P.factionPanel],
    ]);
    valves.addCylinder(s * 2.38, 0, 0, 0.27, 0.31, 0.26, 8, P.navySlate);
    valves.addCylinder(s * 2.38, 0.14, 0, 0.19, 0.24, 0.08, 8, P.solarisSoft);
    for (const x of [0.88, 1.14])
      body.addPipe(
        [
          [s * x, 0.65, 1.38],
          [s * x, 0.64, 1.96],
          [s * x, 0.2, 2.18],
        ],
        0.09,
        6,
        P.plazaTile
      );
  }
  steps(body, P, 0, 2.36, 0.87, 0.94, 0.61);
  return finish();
}
export function buildAureliaEconomyBuildings(ctx: Context, P: Paint) {
  return {
    yard: buildYard(ctx, P),
    power: buildPower(ctx, P),
    refinery: buildRefinery(ctx, P),
    extractor: buildExtractor(ctx, P),
    silo: buildSilo(ctx, P),
    alloysilo: buildAlloySilo(ctx, P),
    geotap: buildGeotap(ctx, P),
  };
}
