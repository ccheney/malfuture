/** Orbital campus, the three stages of the wonder, and the arcaded perimeter wall (06–08). */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext as Context } from '../primitives.js';
import type { AureliaPalette as Paint } from './palette.js';
import {
  campus,
  decal,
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
} from './architecture.js';
import { bone, glasshouse, hull, sweep } from './sculpt.js';

function buildRadar(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'radar', 3, 2);
  lathe(body, 0, 0, 14, [
    [0.2, 1.6],
    [0.49, 1.55, P.pearlBright],
    [0.56, 1.49, P.gold],
    [0.58, 1.18, P.pearl],
    [0.9, 1.14, P.navy],
    [1.17, 0.94, P.pearlBright],
    [1.24, 0.84, P.factionGold],
  ]);
  const riser = new MeshBuilder();
  rib(
    riser,
    0,
    0.23,
    [
      [1.43, 0.43, 0.15],
      [1.19, 1.06, 0.12],
      [0.88, 1.23, 0.08],
    ],
    P.factionPanel
  );
  radial(body, riser, 6);
  steps(body, P, 0, 1.55, 0.83, 0.67, 0.42);
  for (const s of sides)
    for (const t of sides) {
      const x = s * 1.99,
        z = t * 0.91;
      lathe(body, x, z, 10, [
        [0.2, 0.7],
        [0.32, 0.67, P.navy],
        [0.62, 0.6, P.pearlBright],
        [0.68, 0.64, P.gold],
        [0.82, 0.38, P.factionPanel],
      ]);
      const dish = new MeshBuilder();
      pearlDish(dish, P, 0.45);
      body.merge(dish, x, 0.8, z, 0, s * t * 1.3);
      body.addBox(s * 1.37, 0.44, z * 0.66, 0.9, 0.16, 0.29, { ...P.gold, rot: [0, -s * t * 0.41, 0] });
    }
  const swivel = part('azimuthBase', [0, 1.21, 0]);
  lathe(swivel, 0, 0, 10, [
    [0, 0.68],
    [0.27, 0.53, P.navySlate],
    [0.36, 0.58, P.gold],
  ]);
  for (const s of sides) {
    rib(
      swivel,
      0,
      0.33,
      [
        [s * 0.45, 0.27, 0.12],
        [s * 0.55, 0.95, 0.1],
      ],
      P.pearl
    );
    swivel.addCylinder(s * 0.55, 0.88, 0, 0.24, 0.24, 0.34, 8, { ...P.gold, axis: 'x' });
  }
  const dish = part('dish', [0, 0.88, 0], 'azimuthBase');
  const array = new MeshBuilder();
  hoop(array, 1.48, 0.144, 0.17, P.factionGold, 0, 0, 20, 0.58);
  hoop(array, 1.33, 0.047, 0.11, P.solarisSoft, 0, 0, 20, 0.58);
  hoop(array, 1.09, 0.084, 0.093, P.gold, 0.82, 0, 16, 0.65);
  hoop(array, 1, 0.081, 0.11, P.gold, -0.97, 0.31, 16, 0.65);
  lathe(array, 0, 0, 10, [
    [-0.2, 0.31],
    [0.13, 0.58, P.pearl],
    [0.26, 0.5, P.factionGold],
    [0.39, 0.28, P.solarisGlow],
  ]);
  const spoke = new MeshBuilder();
  rib(
    spoke,
    0,
    0.11,
    [
      [0.13, 0.02, 0, 0.08],
      [1.42, 0.56, 0, 0.049],
    ],
    P.navySlate
  );
  radial(array, spoke, 4);
  array.addPrism(0, 0.97, 0, 7, 0.034, 0.145, 1.63, P.pearlBright);
  array.addCylinder(0, 1.74, 0, 0.11, 0.11, 0.13, 7, P.gold);
  dish.merge(array, 0, 0, 0, 0.54);
  const ball = part('uplinkCore', [0, 0.65, 0.4], 'dish');
  orb(ball, P, 0.28);
  return finish();
}

function buildTech(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'tech', 4, 3);
  // Two research ships lie docked at a central reactor, their prows running out over the floor.
  const wing = new MeshBuilder();
  hull(
    wing,
    0,
    [
      [0.6, 1.02, 0.98, 1.24, 1.92, 2.3],
      [2.1, 1.08, 0.98, 1.24, 1.96, 2.38],
      [3.06, 0.78, 1.1, 1.34, 1.88, 2.22],
      [3.78, 0.18, 1.5, 1.62, 1.8, 1.92],
    ],
    { deck: P.factionPanel, shoulder: P.gold, side: P.pearlBright, keel: P.navy }
  );
  for (const s of sides) wing.addBox(s * 1.03, 1.5, 1.42, 0.1, 0.24, 1.5, { ...P.solarisSoft, rot: [0, 0, s * 0.18] });
  glasshouse(
    wing,
    [0, 2.28, 1.76],
    [0.5, 0.52],
    { ribs: 6, rows: 2, open: 0.24, width: 0.1, squash: 1.35 },
    (row) => (row ? P.solarisGlow : P.vitrixGlow),
    P.gold
  );
  const dock = new MeshBuilder();
  shell(dock, 1.9, 0, 0.26, [
    [0.2, 2.1, 1.5],
    [0.36, 2, 1.4, P.pearl],
    [0.44, 1.8, 1.2, P.gold],
    [1.04, 1.5, 0.9, P.navySlate],
  ]);
  mast(dock, P, 2.72, 2.26, 0, 0.71);
  dock.merge(wing, 0, 0, 0, 0, turn / 4);
  radial(body, dock, 2);
  const arch = new MeshBuilder();
  for (const s of sides) {
    rib(
      arch,
      s * 0.68,
      0.34,
      [
        [0.31, 2.29, 0.07, 0.21],
        [1.26, 2.07, 0.08, 0.2],
        [1.91, 1.76, 0.13, 0.18],
        [2.43, 1.29, 0.18, 0.13],
        [2.73, 0.2, 0.18, 0.05],
      ],
      P.pearlBright,
      P.pearl
    );
    rib(
      arch,
      s * 0.47,
      0.106,
      [
        [0.31, 2.21, 0.04, 0.14],
        [1.29, 2.01, 0.068, 0.14],
        [1.99, 1.62, 0.086, 0.117],
        [2.55, 0.68, 0.106, 0.063],
      ],
      P.gold
    );
  }
  rib(
    arch,
    0,
    0.86,
    [
      [0.31, 2.15, 0.06, 0.24],
      [1.32, 1.94, 0.061, 0.23],
      [2.01, 1.54, 0.08, 0.19],
      [2.53, 0.57, 0.084, 0.14],
    ],
    P.navy,
    P.navyDeep
  );
  for (let i = 0; i < 4; i++)
    arch.addBox(1.17 + i * 0.19, 2.22 - 0.09 * i, 0, 0.13, 0.091, 0.46, { ...P.solarisSoft, rot: [0, 0, -0.39] });
  radial(body, arch, 2, turn / 4);
  for (const s of sides) {
    for (const x of [1.86, 3.02])
      lathe(body, s * x, s * 2.02, 10, [
        [0.2, 0.52],
        [0.34, 0.5, P.navy],
        [0.42, 0.44, P.gold],
        [0.9, 0.42, P.pearlBright],
        [0.96, 0.48, P.gold],
        [1.06, 0.46, P.gold],
        [1.28, 0.24, P.solarisSoft],
        [1.36, 0.06, P.solarisGlow],
      ]);
    body.addBox(s * 2.44, 0.44, s * 2.02, 0.7, 0.2, 0.24, P.navySlate);
  }
  lathe(body, 0, 0, 14, [
    [0.2, 1.43],
    [1.4, 1.21, P.plazaTile],
    [2.17, 1.08, P.navy],
    [2.41, 0.91, P.gold],
    [2.54, 0.96, P.pearl],
    [2.63, 0.76, P.gold],
    [2.66, 0.54, P.solarisSoft],
  ]);
  const ring = part('ring', [0, 3.94, 0]);
  hoop(ring, 1.48, 0.14, 0.15, P.gold, 0, 0, 20);
  hoop(ring, 1.34, 0.058, 0.093, P.solarisSoft, 0, 0, 20);
  const gimbal = part('innerRing', [0, 3.94, 0]);
  for (const s of sides) hoop(gimbal, s === 1 ? 1.23 : 1.08, 0.12, 0.116, P.factionGold, s * 0.96);
  const core = part('researchCore', [0, 3.89, 0]);
  orb(core, P, 0.47);
  hoop(core, 0.74, 0.048, 0.044, P.solarisSoft, 0.68, 0.66, 12);
  return finish();
}

function buildRelayPylon(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'relay_pylon', 1, 1);
  lathe(body, 0, 0, 8, [
    [0.2, 0.84],
    [0.47, 0.71, P.pearl],
    [0.56, 0.61, P.gold],
    [0.8, 0.53, P.navy],
    [1.84, 0.36, P.solarisSoft],
    [1.98, 0.51, P.pearlBright],
    [2.17, 0.45, P.gold],
    [2.72, 0.37, P.pearlBright],
    [2.92, 0.62, P.factionPanel],
    [3.04, 0.62, P.gold],
    [3.12, 0.5, P.pearlBright],
    [3.14, 0.36, P.solarisGlow],
  ]);
  const leg = new MeshBuilder();
  sweep(
    leg,
    [
      [0.98, 0.2, 0.2, 0.07],
      [0.8, 0.9, 0.24, 0.07],
      [0.56, 1.9, 0.18, 0.06],
      [0.42, 2.74, 0.06, 0.04, P.gold],
    ],
    P.factionPanel,
    P.pearlBright,
    P.navy
  );
  radial(body, leg, 4, turn / 8);
  const well = part('tetherCore', [0, 1.45, 0]);
  hoop(well, 0.54, 0.075, 0.21, P.pearl);
  hoop(well, 0.55, 0.086, 0.061, P.solarisGlow, 0, 0, 12, 0.1);
  const ring = part('ring', [0, 3.57, 0]);
  hoop(ring, 0.58, 0.044, 0.059, P.solarisGlow, 0.55, 0, 12);
  hoop(ring, 0.51, 0.047, 0.041, P.solarisSoft, -0.72, 0, 12);
  const tip = part('emitterTip', [0, 3.57, 0]);
  orb(tip, P, 0.27);
  tip.addPrism(0, 0.33, 0, 6, 0.019, 0.044, 0.88, P.gold);
  return finish();
}

// Pointed trim is inset in both the tall cathedral windows and the gatehouse.
function lancet(m: MeshBuilder, P: Paint, x: number, y: number, z: number, w: number, h: number, lit = true) {
  const a = w * 0.5,
    b = w * 0.077;
  rib(
    m,
    z,
    0.08,
    [
      [x, y, a],
      [x, y + h * 0.74, a],
      [x, y + h, b],
    ],
    lit ? P.solarisSoft : P.navy
  );
  rib(
    m,
    z + 0.051,
    0.108,
    [
      [x - a, y, b],
      [x - a, y + h * 0.74, b, 0.031],
      [x, y + h, 0, b * 1.72],
      [x + a, y + h * 0.74, -b, 0.031],
      [x + a, y, -b],
    ],
    P.gold
  );
}

/** The Grand Meridian: a terraced liner of a palace that gains a spire, then a golden lotus holding a sun. */
function buildWonder(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'wonder', 5, 5);
  terrace(body, P, { r: 4.25, y: 0.2, h: 0.85, deck: P.navySlate, n: 20 });
  terrace(body, P, { r: 3.45, y: 1.05, h: 0.95, deck: P.navy, n: 20, lit: P.solarisGlow });
  terrace(body, P, { r: 2.75, y: 2, h: 1.1, deck: P.silverPearl });
  const entrance = new MeshBuilder();
  steps(entrance, P, 0, 4.02, 1.5, 1.62, 1.8);
  lancet(entrance, P, 0, 1.9, 2.72, 1.05, 1.32);
  for (const s of sides) {
    // Lamp pylons line each stair.
    lathe(entrance, s * 1.24, 4.42, 8, [
      [0.2, 0.32],
      [0.4, 0.29, P.navy],
      [1.35, 0.17, P.pearlBright],
      [1.41, 0.27, P.gold],
      [1.5, 0.25, P.gold],
      [1.74, 0.2, P.solarisGlow],
      [1.94, 0.04, P.solarisGlow],
    ]);
  }
  radial(body, entrance, 4);
  petals(body, 4, turn / 8, (m) =>
    sweep(
      m,
      [
        [6, 0.2, 0.42, 0.13],
        [5.62, 1.25, 0.86, 0.15],
        [4.75, 2.6, 1.02, 0.14],
        [3.6, 3.75, 0.8, 0.11],
        [2.9, 4.25, 0.5, 0.08, P.gold],
        [2.35, 4.55, 0.1, 0.05, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    )
  );
  const stage1 = part('onlyTier1');
  glasshouse(
    stage1,
    [0, 3.1, 0],
    [2.2, 1.42],
    { ribs: 12, rows: 3, open: 0.22, width: 0.09 },
    (row) => [P.solarisSoft, P.vitrixGlow, P.solarisGlow][row],
    P.gold
  );
  lathe(stage1, 0, 0, 12, [
    [4.36, 0.86],
    [4.48, 0.84, P.gold],
    [4.56, 0.6, P.pearlBright],
    [4.78, 0.5, P.solarisGlow],
    [4.86, 0.62, P.gold],
    [5.04, 0.12, P.factionPanel],
    [5.32, 0.02, P.gold],
  ]);
  const spire = part('tier2');
  lathe(spire, 0, 0, 16, [
    [3.08, 2.25],
    [3.24, 2.2, P.navy],
    [3.36, 2.26, P.gold],
    [3.46, 2.08, P.gold],
    [4.25, 1.7, P.pearlBright],
    [4.75, 1.52, P.pearlBright],
    [4.86, 1.6, P.gold],
    [4.94, 1.46, P.gold],
    [5.22, 1.4, P.solarisGlow],
    [5.32, 1.5, P.navy],
    [5.42, 1.36, P.gold],
    [6.3, 1.14, P.pearlBright],
    [7.05, 1.08, P.pearlBright],
    [7.32, 1.26, P.navy],
    [7.5, 1.62, P.solarisSoft],
    [7.66, 1.74, P.gold],
    [7.74, 1.68, P.pearlBright],
    [7.74, 1.3, P.navySlate],
  ]);
  glasshouse(
    spire,
    [0, 7.74, 0],
    [1.24, 0.82],
    { ribs: 8, rows: 2, open: 0.2, width: 0.1 },
    (row) => (row ? P.solarisGlow : P.vitrixGlow),
    P.gold
  );
  // Flying sails stand between the four great petals and carry the height of the tower.
  petals(spire, 4, 0, (m) => {
    sweep(
      m,
      [
        [3.0, 3.1, 0.34, 0.12],
        [2.72, 4.3, 0.46, 0.12],
        [2.16, 5.7, 0.4, 0.1],
        [1.72, 6.8, 0.24, 0.07, P.gold],
        [1.6, 7.45, 0.08, 0.05, P.gold],
      ],
      P.pearlBright,
      P.gold,
      P.navy
    );
    m.addBox(1.72, 5.05, 0, 0.9, 0.14, 0.2, P.gold);
  });
  petals(spire, 8, turn / 16, (m) => {
    rib(
      m,
      0,
      0.24,
      [
        [2.06, 3.62, 0.05],
        [1.6, 4.62, 0.05],
      ],
      P.solarisGlow
    );
    rib(
      m,
      0,
      0.16,
      [
        [1.37, 5.56, 0.04],
        [1.1, 6.9, 0.04],
      ],
      P.solarisGlow
    );
  });
  const crown = part('tier3');
  petals(crown, 8, turn / 16, (m) =>
    sweep(
      m,
      [
        [1.52, 7.6, 0.2, 0.07, P.gold],
        [1.98, 8.25, 0.4, 0.08],
        [2.18, 8.85, 0.32, 0.07],
        [2.36, 9.5, 0.03, 0.03, P.pearlBright],
      ],
      P.factionPanel,
      P.gold,
      P.goldDeep
    )
  );
  petals(crown, 4, 0, (m) =>
    sweep(
      m,
      [
        [1.3, 7.7, 0.22, 0.09],
        [1.56, 8.6, 0.34, 0.1],
        [1.44, 9.6, 0.3, 0.09],
        [0.98, 10.5, 0.18, 0.06, P.pearlBright],
        [0.46, 11.15, 0.03, 0.03, P.pearlBright],
      ],
      P.gold,
      P.gold,
      P.goldDeep
    )
  );
  const ring = part('crownRing', [0, 9.45, 0], null, 3);
  for (let i = 0; i < 20; i++) {
    if (i % 5 === 0) continue;
    const a = (i * turn) / 20;
    ring.addBox(1.83 * Math.sin(a), 0, 1.83 * Math.cos(a), 0.594, 0.22, 0.2, { ...P.gold, rot: [0, a, 0] });
    decal(ring, 1.83 * Math.sin(a), 0.121, 1.83 * Math.cos(a), 0.58, 0.12, P.solarisGlow, a);
  }
  const sun = part('apexCore', [0, 9.13, 0], null, 3);
  orb(sun, P, 0.62);
  hoop(sun, 0.95, 0.05, 0.06, P.solarisGlow, 0.7, 0.84, 14);
  return finish();
}

function buildWall(ctx: Context, P: Paint, id: 'wall' | 'wallgate' | 'wallturret') {
  const { body, part, finish } = campus(ctx, P, id, 1, 1);
  const low = part('onlyTier1'),
    mid = part('tier2'),
    high = part('tier3');
  // Only the lateral segments meet the gate's piers. The other two masks extend the transit lane.
  for (const [i, name] of ['connS', 'connE', 'connN', 'connW'].entries()) {
    const segment = new MeshBuilder();
    if (id === 'wallgate' && i % 2 === 0) {
      for (const s of sides) segment.addBox(s * 0.37, 0.239, 0.81, 0.068, 0.04, 0.43, P.solarisSoft);
    } else {
      // Raked like a ship's side, with a team-coloured deck and one unbroken line of light.
      hull(
        segment,
        0,
        [
          [0.4, 0.44, 0.2, 0.36, 1.1, 1.28],
          [1.04, 0.44, 0.2, 0.36, 1.1, 1.28],
        ],
        { deck: P.factionPanel, shoulder: P.gold, side: P.pearl, keel: P.navy },
        0.56
      );
      segment.addBox(0, 1.29, 0.72, 0.13, 0.07, 0.63, P.solarisGlow);
    }
    part(name).merge(segment, 0, 0, 0, 0, (i * turn) / 4);
  }
  if (id === 'wall') {
    shell(body, 0, 0, 0.34, [
      [0.2, 1.5, 1.5],
      [0.42, 1.44, 1.44, P.navy],
      [0.5, 1.34, 1.34, P.gold],
      [1.3, 1.04, 1.04, P.pearlBright],
      [1.36, 1.3, 1.3, P.navy],
      [1.5, 1.34, 1.34, P.gold],
      [1.56, 1.22, 1.22, P.pearlBright],
    ]);
    petals(body, 4, 0, (m) =>
      rib(
        m,
        0,
        0.3,
        [
          [0.7, 0.56, 0.03],
          [0.57, 1.18, 0.03],
        ],
        P.navySlate
      )
    );
    shell(low, 0, 0, 0.26, [
      [1.54, 1.04, 1.04],
      [1.74, 0.62, 0.62, P.factionPanel],
      [1.78, 0.5, 0.5, P.gold],
      [1.96, 0.1, 0.1, P.solarisGlow],
    ]);
    shell(mid, 0, 0, 0.28, [
      [1.54, 0.98, 0.98],
      [1.9, 0.9, 0.9, P.solarisSoft],
      [1.95, 1.24, 1.24, P.navy],
      [2.06, 1.26, 1.26, P.gold],
      [2.32, 0.56, 0.56, P.factionPanel],
      [2.38, 0.3, 0.3, P.gold],
      [2.56, 0.06, 0.06, P.solarisGlow],
    ]);
    petals(high, 4, turn / 8, (m) =>
      sweep(
        m,
        [
          [1.04, 0.2, 0.17, 0.07],
          [0.98, 1.1, 0.23, 0.08],
          [0.86, 1.95, 0.2, 0.07],
          [0.66, 2.46, 0.12, 0.05],
          [0.42, 2.76, 0.03, 0.03],
        ],
        P.gold,
        P.pearlBright,
        P.navy
      )
    );
  } else if (id === 'wallgate') {
    for (const s of sides) {
      shell(body, s * 0.76, 0, 0.13, [
        [0.2, 0.52, 1.24],
        [0.42, 0.48, 1.18, P.navy],
        [0.5, 0.45, 1.1, P.gold],
        [1.78, 0.4, 0.8, P.pearlBright],
        [1.84, 0.5, 0.94, P.gold],
        [1.96, 0.5, 0.94, P.gold],
        [2.02, 0.4, 0.8, P.pearlBright],
      ]);
      for (const t of sides)
        body.addBox(s * 0.76, 1.1, t * 0.5, 0.13, 1, 0.07, { ...P.solarisGlow, rot: [-t * 0.118, 0, 0] });
      const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR');
      door.addBox(s * 0.278, 1.03, 0, 0.55, 1.62, 0.22, P.goldDeep);
      door.addBox(s * 0.3, 1.02, 0, 0.36, 1.5, 0.26, P.gold);
      door.addBox(s * 0.3, 1.36, 0, 0.36, 0.22, 0.28, P.factionPanel);
      door.addBox(s * 0.046, 1.13, 0, 0.075, 0.46, 0.29, P.solarisGlow);
      shell(mid, s * 0.76, 0, 0.12, [
        [2, 0.36, 0.7],
        [2.32, 0.32, 0.62, P.solarisSoft],
        [2.37, 0.46, 0.84, P.gold],
        [2.45, 0.44, 0.8, P.gold],
        [2.62, 0.16, 0.36, P.factionPanel],
      ]);
      high.addPrism(s * 0.76, 2.82, 0, 6, 0.02, 0.13, 0.52, P.gold);
      high.addBox(s * 0.76, 2.13, 0, 0.44, 0.09, 0.78, P.gold);
    }
    // The lintel springs from pier to pier in a shallow arch.
    const arch = new MeshBuilder();
    hull(
      arch,
      0,
      [
        [-0.66, 0.38, 1.78, 1.86, 2, 2.1],
        [-0.3, 0.46, 1.86, 1.96, 2.18, 2.3],
        [0.3, 0.46, 1.86, 1.96, 2.18, 2.3],
        [0.66, 0.38, 1.78, 1.86, 2, 2.1],
      ],
      { deck: P.factionPanel, shoulder: P.gold, side: P.pearlBright, keel: P.navy }
    );
    body.merge(arch, 0, 0, 0, 0, turn / 4);
    for (const t of sides) {
      const crest = new MeshBuilder();
      crest.addCylinder(0, 0, 0, 0.2, 0.23, 0.1, 8, { ...P.gold, axis: 'z' });
      crest.addCylinder(0, 0, 0.06, 0.1, 0.14, 0.06, 8, { ...P.solarisGlow, axis: 'z' });
      body.merge(crest, 0, 2.08, t * 0.45, 0, t < 0 ? turn / 2 : 0);
    }
    lathe(low, 0, 0, 8, [
      [2.27, 0.3],
      [2.35, 0.27, P.gold],
      [2.43, 0.1, P.solarisGlow],
    ]);
    lathe(mid, 0, 0, 8, [
      [2.28, 0.34],
      [2.38, 0.3, P.gold],
      [2.52, 0.24, P.solarisGlow],
      [2.62, 0.06, P.solarisGlow],
    ]);
    high.addPrism(0, 2.78, 0, 6, 0.03, 0.11, 0.44, P.gold);
  } else {
    lathe(body, 0, 0, 12, [
      [0.2, 1.02],
      [0.4, 0.98, P.navy],
      [0.48, 0.9, P.gold],
      [1.36, 0.74, P.pearlBright],
      [1.6, 0.96, P.navySlate],
      [1.7, 1.02, P.gold],
      [1.84, 1.02, P.factionPanel],
      [1.92, 0.94, P.gold],
      [1.92, 0.8, P.navy],
      [1.86, 0.76, P.navySlate],
    ]);
    petals(body, 8, 0, (m) =>
      rib(
        m,
        0,
        0.16,
        [
          [0.87, 0.6, 0.03],
          [0.74, 1.26, 0.03],
        ],
        P.solarisSoft
      )
    );
    low.addCylinder(0, 1.9, 0, 0.61, 0.59, 0.08, 12, P.navySlate);
    petals(mid, 4, turn / 8, (m) =>
      sweep(
        m,
        [
          [1.1, 0.2, 0.22, 0.07],
          [0.98, 0.9, 0.24, 0.07],
          [1.04, 1.6, 0.2, 0.06],
          [1.1, 2.04, 0.08, 0.04],
        ],
        P.gold,
        P.pearlBright,
        P.navy
      )
    );
    high.addCylinder(0, 1.42, 0, 0.82, 0.8, 0.1, 12, P.solarisGlow);
    const turret = part('turret', [0, 1.96, 0]);
    lathe(turret, 0, 0, 12, [
      [-0.04, 0.5],
      [0.05, 0.48, P.gold],
    ]);
    hull(
      turret,
      0,
      [
        [-0.72, 0.26, 0.1, 0.18, 0.34, 0.42],
        [-0.42, 0.46, 0.04, 0.16, 0.42, 0.56],
        [0.18, 0.5, 0.04, 0.16, 0.4, 0.54],
        [0.5, 0.38, 0.06, 0.15, 0.3, 0.36],
      ],
      { deck: P.factionPanel, shoulder: P.gold, side: P.pearlBright, keel: P.navy }
    );
    turret.addBox(0, 0.55, -0.24, 0.2, 0.08, 0.38, P.solarisGlow);
    const barrel = part('barrel', [0, 0.23, 0.26], 'turret');
    for (const s of sides) {
      bone(
        barrel,
        [
          [s * 0.19, 0, 0.1, 0.13],
          [s * 0.19, 0, 0.42, 0.13, P.pearlBright],
          [s * 0.19, 0, 0.44, 0.08, P.gold],
          [s * 0.19, 0, 0.72, 0.075],
          [s * 0.19, 0, 0.73, 0.115, P.gold],
          [s * 0.19, 0, 0.86, 0.11, P.gold],
          [s * 0.19, 0, 0.87, 0.06, P.solarisGlow],
        ],
        8,
        P.navySlate
      );
    }
  }
  return finish();
}

export function buildAureliaTechAndWallBuildings(ctx: Context, P: Paint) {
  return {
    radar: buildRadar(ctx, P),
    tech: buildTech(ctx, P),
    relay_pylon: buildRelayPylon(ctx, P),
    wonder: buildWonder(ctx, P),
    wall: buildWall(ctx, P, 'wall'),
    wallgate: buildWall(ctx, P, 'wallgate'),
    wallturret: buildWall(ctx, P, 'wallturret'),
  };
}
