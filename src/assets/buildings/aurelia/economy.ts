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
  petals,
  radial,
  rib,
  shell,
  sides,
  steps,
  terrace,
  turn,
  vent,
} from './architecture.js';
import { glasshouse, hull, sweep } from './sculpt.js';

function buildYard(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'yard', 4, 4, 6);
  // A processional way leads in from each side. The citadel above it grows with every tier.
  const way = new MeshBuilder();
  for (const s of sides) decal(way, s * 0.77, 0.214, 3.42, 0.07, 0.78, P.gold);
  decal(way, 0, 0.212, 3.42, 1.2, 0.78, P.navyDeep);
  radial(body, way, 4);
  const portal = new MeshBuilder();
  shell(portal, 0, 2.95, 0.12, [
    [0.2, 1.7, 0.9],
    [0.86, 1.6, 0.84, P.pearlBright],
    [0.92, 1.72, 0.92, P.gold],
    [1.02, 1.66, 0.88, P.factionPanel],
  ]);
  portal.addBox(0, 0.53, 3.39, 1.05, 0.66, 0.06, P.navyDeep);
  for (const s of sides) portal.addBox(s * 0.22, 0.5, 3.42, 0.34, 0.54, 0.04, P.solarisGlow);
  const cyanGlass = (row: number) => (row === 1 ? P.solarisGlow : P.solarisSoft);

  const office = part('onlyTier1');
  terrace(office, P, { r: 3.15, y: 0.2, h: 1, deck: P.navySlate });
  terrace(office, P, { r: 2.2, y: 1.2, h: 0.72, deck: P.navySlate });
  glasshouse(office, [0, 1.9, 0], [1.82, 1.32], { ribs: 8, rows: 3, open: 0.2, width: 0.1 }, cyanGlass, P.gold);
  radial(office, portal, 4);
  lathe(office, 0, 0, 10, [
    [3.12, 0.52],
    [3.2, 0.62, P.gold],
    [3.34, 0.5, P.pearlBright],
    [3.44, 0.2, P.factionPanel],
  ]);
  mast(office, P, 0, 3.4, 0, 0.78);
  // Four team-coloured sails lean in over the glass like a closing lotus.
  petals(office, 4, turn / 8, (sail) =>
    sweep(
      sail,
      [
        [4.42, 0.2, 0.42, 0.1],
        [4.16, 0.8, 0.66, 0.13],
        [3.42, 1.62, 0.74, 0.13],
        [2.46, 2.42, 0.56, 0.11],
        [1.66, 3.1, 0.22, 0.07, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    )
  );
  pearlDish(part('radar', [2.72, 1.2, 0], null, 1, 1), P, 0.52);

  const hq = part('tier2', [0, 0, 0], null, 2, 2);
  terrace(hq, P, { r: 3.35, y: 0.2, h: 1.12, deck: P.navySlate });
  terrace(hq, P, { r: 2.56, y: 1.32, h: 0.86, deck: P.navySlate });
  terrace(hq, P, { r: 1.9, y: 2.18, h: 0.72, deck: P.navySlate, n: 14 });
  glasshouse(hq, [0, 2.88, 0], [1.5, 1.1], { ribs: 8, rows: 3, open: 0.24, width: 0.1 }, cyanGlass, P.gold);
  radial(hq, portal, 4);
  petals(hq, 4, turn / 8, (sail) =>
    sweep(
      sail,
      [
        [4.62, 0.2, 0.46, 0.11],
        [4.4, 0.96, 0.74, 0.14],
        [3.6, 1.94, 0.82, 0.14],
        [2.54, 2.9, 0.62, 0.12],
        [1.5, 3.86, 0.24, 0.07, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    )
  );
  // Shorter white sails fill the gaps, so the second flowering reads as eight points.
  petals(hq, 4, 0, (sail) =>
    sweep(
      sail,
      [
        [3.02, 1.24, 0.24, 0.08],
        [2.94, 1.9, 0.4, 0.1],
        [2.36, 2.76, 0.42, 0.1],
        [1.62, 3.42, 0.14, 0.06, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    )
  );
  lathe(hq, 0, 0, 10, [
    [3.86, 0.46],
    [3.96, 0.58, P.gold],
    [4.08, 0.44, P.pearlBright],
    [4.16, 0.2, P.solarisGlow],
  ]);
  mast(hq, P, 0, 4.12, 0, 0.62);
  const crane = part('crane', [0, 1.42, -1.81], null, 2, 2);
  crane.addBox(0, 0, -0.51, 1.12, 0.28, 1.6, P.goldDeep);
  crane.addBox(0, 0.14, -1.2, 0.74, 0.21, 0.52, P.solarisSoft);

  const tower = part('tier3');
  terrace(tower, P, { r: 3.4, y: 0.2, h: 1.2, deck: P.navySlate });
  terrace(tower, P, { r: 2.72, y: 1.4, h: 1.1, deck: P.navySlate });
  terrace(tower, P, { r: 2.12, y: 2.5, h: 1.05, deck: P.navySlate, n: 14 });
  lathe(tower, 0, 0, 14, [
    [3.5, 1.56],
    [5.1, 1.12, P.pearlBright],
    [5.36, 1.5, P.navy],
    [5.44, 1.86, P.gold],
    [5.7, 1.94, P.solarisGlow],
    [5.8, 2, P.gold],
    [5.94, 1.9, P.pearlBright],
    [5.94, 1.42, P.navySlate],
  ]);
  glasshouse(tower, [0, 5.92, 0], [1.44, 0.8], { ribs: 8, rows: 2, open: 0.48, width: 0.11 }, cyanGlass, P.gold);
  radial(tower, portal, 4);
  petals(tower, 4, turn / 8, (sail) =>
    sweep(
      sail,
      [
        [4.7, 0.2, 0.5, 0.12],
        [4.46, 1.2, 0.8, 0.15],
        [3.6, 2.5, 0.84, 0.15],
        [2.5, 3.9, 0.56, 0.12],
        [1.86, 5.34, 0.24, 0.08, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    )
  );
  petals(tower, 4, 0, (sail) => {
    sweep(
      sail,
      [
        [3.16, 1.36, 0.26, 0.09],
        [3.02, 2.3, 0.44, 0.11],
        [2.24, 3.7, 0.4, 0.1],
        [1.36, 4.9, 0.14, 0.06, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    sail.addBox(1.36, 4.35, 0, 0.09, 1.1, 0.26, { ...P.solarisGlow, rot: [0, 0, 0.26] });
  });
  const holo = part('holo', [0, 6.97, 0], null, 3, 3);
  hoop(holo, 0.95, 0.11, 0.11, P.solarisGlow);
  for (const s of sides) holo.addBox(s * 0.91, 0, 0, 0.38, 0.2, 0.24, P.gold);
  orb(part('beacon', [0, 6.39, 0], null, 3), P, 0.36);

  const crown = part('tier4');
  petals(crown, 4, turn / 8, (corner) => {
    // Golden outriggers rise clear of the sails and carry the halo.
    sweep(
      corner,
      [
        [5.02, 0.2, 0.24, 0.16],
        [4.98, 1.5, 0.22, 0.17],
        [4.24, 3.6, 0.2, 0.15],
        [2.96, 5.7, 0.18, 0.13],
        [1.72, 7.5, 0.1, 0.08],
      ],
      P.gold,
      P.gold,
      P.solarisGlow
    );
    corner.addBox(4.05, 1.42, 0, 1.8, 0.14, 0.2, P.goldDeep);
  });
  crown.addPrism(0, 6.91, 0, 8, 0.11, 0.28, 1.62, P.solarisGlow);
  halo(part('driveRotor', [0, 7.86, 0], null, 4), P, 1.5, true);
  return finish();
}

function buildPower(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'power', 3, 2);
  lathe(body, 0, 0, 20, [
    [0.2, 1.62],
    [0.56, 1.5, P.pearl],
    [0.62, 1.34, P.navy],
    [0.86, 1.32, P.solarisSoft],
    [0.92, 1.5, P.navyDeep],
    [1, 1.54, P.gold],
    [1.08, 1.46, P.gold],
  ]);
  // The reactor vessel is a ribbed sphere: enamel at the waist, porcelain above, glass around the throat.
  glasshouse(
    body,
    [0, 1.06, 0],
    [1.44, 1.24],
    { ribs: 8, rows: 3, open: 0.36, width: 0.09 },
    (row) => (row === 0 ? P.factionPanel : row === 1 ? P.pearlBright : P.solarisGlow),
    P.gold
  );
  lathe(body, 0, 0, 16, [
    [2.06, 0.8],
    [2.17, 0.84, P.gold],
    [2.22, 0.74, P.gold],
    [1.96, 0.6, P.navy],
    [1.98, 0.5, P.solarisGlow],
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
      [-0.2, 0.92],
      [0.1, 0.96, P.pearlBright],
      [0.22, 0.88, P.gold],
      [0.22, 0.76, P.gold],
      [0.06, 0.73, P.solarisGlow],
      [-0.2, 0.75, P.navy],
      [-0.2, 0.92, P.silverPearl],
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
    // Charge columns stand at the front, transformer vaults at the back.
    lathe(body, s * 2.3, 1.28, 10, [
      [0.2, 0.44],
      [0.34, 0.42, P.pearl],
      [0.42, 0.3, P.gold],
      [0.62, 0.3, P.solarisGlow],
      [0.66, 0.38, P.gold],
      [0.74, 0.38, P.gold],
      [0.78, 0.28, P.navy],
      [0.94, 0.28, P.solarisGlow],
      [0.98, 0.36, P.gold],
      [1.1, 0.3, P.pearlBright],
      [1.24, 0.1, P.pearlBright],
    ]);
    shell(body, s * 1.98, -1.18, 0.22, [
      [0.2, 1.16, 1.02],
      [0.78, 1, 0.9, P.pearl],
      [0.84, 1.1, 1, P.gold],
      [0.94, 1.04, 0.94, P.gold],
      [1.14, 0.7, 0.6, P.factionPanel],
    ]);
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
  // A round crystal conservatory stands between two white arches that run down into the tray.
  lathe(body, 0, -0.72, 16, [
    [0.2, 1.96],
    [0.72, 1.86, P.pearl],
    [0.8, 1.74, P.navy],
    [1.5, 1.74, P.solarisSoft],
    [1.58, 1.88, P.navyDeep],
    [1.74, 1.92, P.gold],
    [2.16, 1.7, P.factionPanel],
    [2.24, 1.62, P.gold],
    [2.52, 1.1, P.pearlBright],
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
    // Domed assay cells flank the tray and feed the hall through gold ducts.
    lathe(body, x * 1.12, 1.35, 12, [
      [0.2, 0.86],
      [0.74, 0.8, P.pearl],
      [0.8, 0.72, P.navy],
      [1.04, 0.72, P.solarisSoft],
      [1.1, 0.86, P.gold],
      [1.2, 0.84, P.gold],
      [1.52, 0.66, P.factionPanel],
      [1.72, 0.34, P.factionPanel],
      [1.8, 0.2, P.gold],
    ]);
    body.addBox(x * 1.12, 0.5, 2.18, 0.62, 0.6, 0.14, P.gold);
    body.addBox(x * 1.12, 0.48, 2.23, 0.46, 0.5, 0.1, P.solarisGlow);
    body.addPipe(
      [
        [x * 1.12, 1.7, 1.35],
        [x * 1.12, 2.08, 1.3],
        [x * 1.04, 2.16, 0.8],
        [x * 0.86, 1.98, 0.2],
      ],
      0.13,
      7,
      P.gold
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
  glasshouse(
    roof,
    [0, 2.2, -0.72],
    [1.46, 1.16],
    { ribs: 8, rows: 3, open: 0.2, width: 0.1 },
    (row) => (row === 1 ? P.solarisGlow : P.solarisSoft),
    P.gold
  );
  lathe(roof, 0, -0.72, 8, [
    [3.26, 0.4],
    [3.36, 0.48, P.gold],
    [3.5, 0.3, P.pearlBright],
  ]);
  mast(roof, P, 0, 3.46, -0.72, 0.6);
  hexDock(roof, P, -2.98, -1.5, 0.78);
  hexDock(roof, P, 2.98, -1.5, 0.78);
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
  // The crucible hall is round, lit from inside by the melt, with a pair of flues behind it.
  shell(body, 0, -0.64, 0.34, [
    [0.2, 4.3, 2.3],
    [0.44, 4.2, 2.24, P.navy],
    [1.1, 3.9, 2.1, P.pearl],
    [1.18, 3.98, 2.2, P.gold],
    [1.28, 3.8, 2.04, P.gold],
  ]);
  lathe(body, 0, -0.59, 14, [
    [1.2, 1.4],
    [1.36, 1.3, P.navy],
    [1.6, 1.28, P.bullionGlow],
    [1.66, 1.4, P.gold],
    [1.78, 1.4, P.gold],
    [1.84, 1.1, P.pearlBright],
  ]);
  for (const s of sides)
    lathe(body, s * 0.98, -1.5, 10, [
      [0.2, 0.42],
      [1.3, 0.34, P.pearl],
      [1.36, 0.42, P.gold],
      [1.5, 0.4, P.gold],
      [2.5, 0.27, P.pearlBright],
      [2.56, 0.36, P.gold],
      [2.86, 0.38, P.factionPanel],
      [2.92, 0.33, P.gold],
      [2.92, 0.24, P.gold],
      [2.7, 0.22, P.navyDeep],
      [2.71, 0.2, P.bullionGlow],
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
      [0.6, 2.4, 1.12, P.pearl],
      [0.66, 2.54, 1.22, P.gold],
      [0.75, 2.52, 1.2, P.gold],
      [0.75, 2.26, 1, P.gold],
      [0.7, 2.2, 0.96, P.navyDeep],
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
  glasshouse(
    bin,
    [0, 1.8, -0.59],
    [1.14, 0.86],
    { ribs: 6, rows: 3, open: 0.24, width: 0.13 },
    (row) => (row === 2 ? P.pearlBright : P.bullionGlow),
    P.gold
  );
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
  shell(low, 0, -1.77, 0.4, [
    [0.74, 3.5, 1.86],
    [1.5, 3.3, 1.72, P.pearl],
    [1.56, 3.5, 1.86, P.gold],
    [1.68, 3.46, 1.82, P.gold],
    [2.08, 2.7, 1.24, P.factionPanel],
  ]);
  const high = part('tier2');
  for (const s of sides) {
    const x = s * 0.89;
    lathe(low, x * 0.9, -1.77, 10, [
      [2.04, 0.46],
      [2.14, 0.5, P.gold],
      [2.22, 0.4, P.gold],
      [2.4, 0.16, P.solarisGlow],
    ]);
    const tank = new MeshBuilder();
    lathe(tank, 0, 0, 14, [
      [-1.01, 0.55],
      [-0.6, 0.68, P.pearl],
      [-0.56, 0.62, P.gold],
      [0.1, 0.62, P.solarisSoft],
      [0.12, 0.69, P.gold],
      [0.3, 0.69, P.gold],
      [0.32, 0.62, P.gold],
      [0.98, 0.62, P.solarisSoft],
      [1.02, 0.7, P.gold],
      [1.2, 0.7, P.gold],
      [1.5, 0.58, P.pearlBright],
      [1.74, 0.28, P.pearlBright],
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
  // An open strongroom. Bullion is stacked between raked walls, and a round door as tall as the
  // building leans back against the front one.
  const low = part('onlyTier1'),
    high = part('tier2');
  const cargo = part('ingotCargo', [0, 0.22, 0]);
  const crane = part('stackerCrane', [0, 1.34, 0]);
  const wall = (length: number): MeshBuilder => {
    const m = new MeshBuilder();
    hull(
      m,
      0,
      [
        [-length, 0.34, 0.2, 0.32, 1.02, 1.2],
        [length, 0.34, 0.2, 0.32, 1.02, 1.2],
      ],
      { deck: P.navy, shoulder: P.gold, side: P.pearl, keel: P.navy },
      0.5
    );
    m.addBox(0, 1.25, 0, 0.17, 0.1, 2 * length, P.gold);
    for (const s of sides)
      m.addBox(s * 0.315, 0.64, 0, 0.05, 0.3, 1.3 * length, { ...P.factionPanel, rot: [0, 0, s * 0.07] });
    return m;
  };
  for (const s of sides) {
    body.merge(wall(1.5), s * 2.45, 0, 0);
    body.merge(wall(2.45), 0, 0, s * 1.43, 0, turn / 4);
    crane.addBox(0, 0.31, s * 1.43, 0.36, 0.71, 0.32, P.navySlate);
    for (const t of sides) {
      const [x, z] = [t * 2.42, s * 1.42];
      lathe(body, x, z, 12, [
        [0.2, 0.56],
        [0.34, 0.54, P.navy],
        [1.2, 0.44, P.pearlBright],
        [1.26, 0.54, P.gold],
        [1.38, 0.54, P.gold],
        [1.42, 0.44, P.navy],
      ]);
      lathe(low, x, z, 12, [
        [1.4, 0.46],
        [1.6, 0.4, P.factionPanel],
        [1.78, 0.22, P.factionPanel],
        [1.86, 0.1, P.gold],
      ]);
      lathe(high, x, z, 12, [
        [1.4, 0.4],
        [1.74, 0.38, P.solarisGlow],
        [1.8, 0.52, P.gold],
        [1.92, 0.5, P.gold],
        [2.1, 0.38, P.factionPanel],
        [2.24, 0.16, P.factionPanel],
        [2.34, 0.06, P.gold],
      ]);
    }
    for (const x of [-1.47, -0.49, 0.49, 1.47]) {
      for (let i = 0; i < 4; i++) {
        cargo.addBox(x, 0.14 + i * 0.28, s * 0.52, 0.8, 0.25, 0.83, i === 3 ? P.gold : P.goldDeep);
        decal(cargo, x, 0.27 + i * 0.28, s * 0.52, 0.047, 0.81, P.navySlate);
      }
    }
  }
  const door = new MeshBuilder(),
    spoke = new MeshBuilder();
  lathe(door, 0, 0, 16, [
    [-0.16, 0.78],
    [0.02, 0.84, P.navy],
    [0.12, 0.8, P.gold],
    [0.12, 0.66, P.gold],
    [0.05, 0.63, P.goldDeep],
    [0.06, 0.34, P.navySlate],
    [0.2, 0.3, P.gold],
    [0.24, 0.16, P.gold],
    [0.27, 0.13, P.solarisGlow],
  ]);
  spoke.addBox(0, 0.12, 0.45, 0.1, 0.1, 0.42, P.gold);
  spoke.addPrism(0, 0.13, 0.72, 6, 0.06, 0.075, 0.1, P.pearlBright);
  radial(door, spoke, 6);
  body.merge(door, 0, 0.98, 1.72, turn / 4 - 0.14);
  for (const s of sides) {
    body.addBox(s * 0.98, 0.5, 1.72, 0.24, 0.62, 0.3, P.pearlBright);
    high.addBox(s * 0.98, 0.9, 1.72, 0.2, 0.2, 0.26, P.solarisGlow);
    low.addBox(s * 0.98, 0.86, 1.72, 0.2, 0.1, 0.26, P.gold);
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
