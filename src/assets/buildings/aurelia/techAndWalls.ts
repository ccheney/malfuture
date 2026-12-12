/** Orbital campus, the three stages of the wonder, and the arcaded perimeter wall (06–08). */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext as Context } from '../primitives.js';
import type { AureliaPalette as Paint } from './palette.js';
import {
  campus,
  decal,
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

function buildRadar(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'radar', 3, 2);
  lathe(body, 0, 0, 10, [
    [0.2, 1.6],
    [0.49, 1.55, P.silverPearl],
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
      lathe(body, x, z, 6, [
        [0.2, 0.72],
        [0.58, 0.64, P.pearl],
        [0.72, 0.51, P.navySlate],
        [0.79, 0.42, P.factionGold],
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
  const wing = new MeshBuilder();
  shell(wing, 1.86, 0, 0.23, [
    [0.2, 2.18, 1.17],
    [0.88, 2.32, 1.3, P.navySlate],
    [1.19, 2.91, 1.66, P.pearl],
    [1.56, 2.83, 1.54, P.navy],
    [1.92, 2.69, 1.58, P.solarisSoft],
    [2.13, 2.86, 1.76, P.pearlBright],
    [2.26, 2.7, 1.54, P.factionPanel],
  ]);
  mast(wing, P, 2.78, 2.26, 0, 0.71);
  vent(wing, P, 2.07, 2.26, 0, 0.82, 1.08);
  wing.addBox(1.69, 1.36, 0, 2.73, 0.092, 1.72, P.gold);
  radial(body, wing, 2);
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
    P.navySlate,
    P.navy
  );
  for (let i = 0; i < 4; i++)
    arch.addBox(1.17 + i * 0.19, 2.22 - 0.09 * i, 0, 0.13, 0.091, 0.46, { ...P.solarisSoft, rot: [0, 0, -0.39] });
  radial(body, arch, 2, turn / 4);
  for (const s of sides) {
    shell(body, s * 2.53, s * 1.87, 0.16, [
      [0.2, 1.61, 0.94],
      [0.86, 1.44, 0.92, P.pearl],
      [0.98, 1.42, 0.77, P.factionPanel],
    ]);
    vent(body, P, s * 2.54, 0.98, s * 1.87, 0.72, 0.52);
    body.addPipe(
      [
        [s * 1.34, 0.64, s * 1.87],
        [s * 2.17, 0.64, s * 1.87],
        [s * 3.64, 0.64, s * 1.87],
      ],
      0.16,
      6,
      P.navySlate
    );
  }
  lathe(body, 0, 0, 10, [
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
    [2.17, 0.43, P.gold],
    [2.79, 0.35, P.navy],
    [2.98, 0.58, P.pearlBright],
    [3.1, 0.46, P.factionGold],
    [3.12, 0.36, P.solarisGlow],
  ]);
  const leg = new MeshBuilder();
  rib(
    leg,
    0,
    0.15,
    [
      [0.79, 0.2, 0.106],
      [0.55, 0.97, 0.099],
      [0.47, 2.09, 0.074],
      [0.36, 2.81, 0.062],
    ],
    P.factionGold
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

function buildWonder(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'wonder', 5, 5);
  lathe(body, 0, 0, 12, [
    [0.2, 3.86],
    [0.42, 3.81, P.gold],
    [0.77, 3.79, P.pearl],
    [0.96, 3.53, P.pearlBright],
    [1.21, 3.06, P.gold],
    [2.33, 2.89, P.pearl],
    [2.71, 2.81, P.silverPearl],
    [2.84, 2.91, P.navy],
    [2.96, 2.97, P.solarisSoft],
    [3.16, 2.86, P.pearlBright],
    [3.29, 2.16, P.gold],
  ]);
  const entrance = new MeshBuilder();
  steps(entrance, P, 0, 4.04, 1.66, 1.51, 0.78);
  lancet(entrance, P, 0, 0.97, 3.02, 1.19, 1.85, false);
  for (const s of sides) {
    rib(
      entrance,
      s * 0.81,
      0.38,
      [
        [3.37, 0.81, 0.21],
        [3.12, 2.65, 0.17],
        [2.84, 3.81, 0.064],
      ],
      P.factionGold
    );
    lancet(entrance, P, s * 1.19, 1.08, 2.86, 0.34, 1.31, false);
  }
  radial(body, entrance, 4);
  for (const s of sides)
    for (const t of sides) {
      hexDock(body, P, s * 3.81, t * 3.81, 0.95);
      body.addBox(s * 3.08, 0.64, t * 3.08, 1.87, 0.16, 0.46, { ...P.gold, rot: [0, (-s * t * turn) / 8, 0] });
    }
  const stage1 = part('onlyTier1');
  lathe(stage1, 0, 0, 12, [
    [3.28, 2.14],
    [3.69, 1.68, P.factionPanel],
    [3.88, 1.23, P.gold],
    [3.63, 1.08, P.solarisSoft],
  ]);
  const spire = part('tier2');
  lathe(spire, 0, 0, 8, [
    [3.21, 2.38],
    [4.79, 2.01, P.pearl],
    [5.13, 1.76, P.factionGold],
    [7.57, 1.44, P.pearlBright],
    [7.79, 1.51, P.gold],
    [7.96, 1.27, P.silverPearl],
    [8.09, 1, P.solarisSoft],
  ]);
  const flying = new MeshBuilder();
  rib(
    flying,
    0,
    0.56,
    [
      [3.59, 0.91, 0.21],
      [3.31, 3.47, 0.28],
      [2.16, 4.99, 0.27],
      [1.45, 7.89, 0.14],
    ],
    P.pearlBright,
    P.factionPanel
  );
  rib(
    flying,
    0,
    0.22,
    [
      [3.74, 1, 0.14],
      [3.55, 3.61, 0.16],
      [3.46, 5.89, 0.054],
    ],
    P.gold
  );
  rib(
    flying,
    0,
    0.14,
    [
      [3.48, 5.12, 0.079],
      [3.43, 6.34, 0.037],
    ],
    P.solarisGlow
  );
  radial(spire, flying, 4, turn / 8);
  const glass = new MeshBuilder();
  lancet(glass, P, 0, 3.16, 2.16, 0.73, 1.89);
  lancet(glass, P, 0, 5.08, 1.59, 0.52, 2.48);
  radial(spire, glass, 8);
  const crown = part('tier3');
  const tine = new MeshBuilder();
  rib(
    tine,
    0,
    0.37,
    [
      [1.64, 6.43, 0.16],
      [1.49, 7.81, 0.23],
      [0.82, 9.56, 0.1],
      [0.77, 10.79, 0.033],
    ],
    P.factionGold,
    P.gold
  );
  rib(
    tine,
    0,
    0.12,
    [
      [1.23, 7.94, 0.05],
      [0.68, 9.57, 0.05],
    ],
    P.solarisGlow
  );
  radial(crown, tine, 4, turn / 8);
  const ring = part('crownRing', [0, 9.45, 0], null, 3);
  for (let i = 0; i < 20; i++) {
    if (i % 5 === 0) continue;
    const a = (i * turn) / 20;
    ring.addBox(1.83 * Math.sin(a), 0, 1.83 * Math.cos(a), 0.594, 0.22, 0.25, { ...P.gold, rot: [0, a, 0] });
    decal(ring, 1.83 * Math.sin(a), 0.121, 1.83 * Math.cos(a), 0.58, 0.14, P.solarisGlow, a);
  }
  const sun = part('apexCore', [0, 9.13, 0], null, 3);
  orb(sun, P, 0.52);
  hoop(sun, 0.87, 0.036, 0.043, P.solarisGlow, 0.7, 0.84, 14);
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
      segment.addBox(0, 0.75, 0.73, 0.65, 1.09, 0.57, P.pearl);
      segment.addBox(0, 1.29, 0.73, 0.71, 0.13, 0.58, P.factionGold);
      segment.addBox(0, 0.41, 0.73, 0.71, 0.072, 0.59, P.gold);
    }
    part(name).merge(segment, 0, 0, 0, 0, (i * turn) / 4);
  }
  if (id === 'wall') {
    body.addBox(0, 0.77, 0, 1.63, 1.13, 0.82, P.pearl);
    body.addBox(0, 0.39, 0, 1.66, 0.08, 0.88, P.gold);
    body.addBox(0, 1.36, 0, 1.75, 0.18, 0.89, P.factionGold);
    low.addBox(0, 1.47, 0, 1.53, 0.065, 0.71, P.pearlBright);
    mid.addBox(0, 1.64, 0, 1.64, 0.47, 0.83, P.navySlate);
    mid.addBox(0, 1.89, 0, 1.79, 0.18, 0.92, P.gold);
    for (const s of sides) {
      low.addBox(s * 0.61, 0.89, 0, 0.21, 1.43, 1, P.pearlBright);
      low.addBox(s * 0.61, 1.34, 0, 0.083, 0.31, 1.03, P.solarisSoft);
      mid.addBox(s * 0.66, 1.16, 0, 0.18, 1.87, 1.04, P.factionPanel);
      high.addBox(s * 0.66, 1.34, 0, 0.15, 2.19, 1.1, P.gold);
      lancet(mid, P, s * 0.28, 0.53, 0.43, 0.35, 1.25, false);
      for (const z of [-0.36, 0.36])
        for (const x of [0.23, 0.73]) mid.addBox(s * x, 2, z, 0.24, 0.21, 0.21, P.factionGold);
    }
    high.addBox(0, 2.07, 0, 1.73, 0.18, 0.86, P.gold);
    high.addBox(0, 2.18, 0, 1.59, 0.103, 0.26, P.solarisGlow);
    const badge = new MeshBuilder();
    for (let i = 0; i < 10; i++) {
      const a = (i * turn) / 10;
      badge.addCone(Math.cos(a) * 0.37, Math.sin(a) * 0.37, 0, 0.111, 0.27, 4, {
        ...P.goldDeep,
        rot: [0, 0, a - turn / 4],
      });
    }
    badge.addCylinder(0, 0, 0, 0.37, 0.37, 0.15, 10, { ...P.gold, axis: 'z' });
    badge.addCylinder(0, 0, 0.1, 0.23, 0.31, 0.12, 10, { ...P.factionGold, axis: 'z' });
    high.merge(badge, 0, 1.87, 0.53);
    high.merge(badge, 0, 1.87, -0.53, 0, turn / 2);
  } else if (id === 'wallgate') {
    for (const s of sides) {
      body.addBox(s * 0.72, 1.18, 0, 0.34, 1.97, 0.85, P.pearl);
      body.addBox(s * 0.72, 1.26, 0.44, 0.15, 2, 0.15, P.gold);
      body.addBox(s * 0.72, 1.31, 0.51, 0.061, 1.52, 0.061, P.solarisGlow);
      const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR');
      door.addBox(s * 0.278, 1.03, 0, 0.55, 1.62, 0.22, P.goldDeep);
      door.addBox(s * 0.276, 1.02, 0, 0.4, 1.56, 0.24, P.gold);
      door.addBox(s * 0.046, 1.13, 0, 0.075, 0.39, 0.29, P.solarisGlow);
      mid.addBox(s * 0.68, 2.36, 0, 0.32, 0.46, 0.88, P.factionGold);
      high.addBox(s * 0.68, 2.6, 0, 0.21, 0.37, 0.66, P.pearlBright);
    }
    body.addBox(0, 2.08, 0, 1.81, 0.43, 0.83, P.factionPanel);
    rib(
      body,
      0.21,
      0.29,
      [
        [-0.56, 0.21, 0.056],
        [-0.56, 1.61, 0.056],
        [-0.41, 1.85, 0.042, 0.07],
        [0, 2.02, 0, 0.067],
        [0.41, 1.85, -0.042, 0.07],
        [0.56, 1.61, -0.056],
        [0.56, 0.21, -0.056],
      ],
      P.gold
    );
    body.addBox(0, 2.11, 0.46, 0.27, 0.35, 0.17, P.gold);
    body.addBox(0, 2.11, 0.55, 0.14, 0.24, 0.06, P.solarisGlow);
    low.addBox(0, 2.34, 0, 1.74, 0.097, 0.68, P.gold);
    mid.addBox(0, 2.34, 0, 1.29, 0.1, 0.33, P.solarisSoft);
    high.addBox(0, 2.43, 0, 1.39, 0.1, 0.69, P.gold);
  } else {
    lathe(body, 0, 0, 8, [
      [0.2, 0.89],
      [0.41, 0.83, P.gold],
      [1.51, 0.75, P.pearlBright],
      [1.69, 0.81, P.navySlate],
      [1.88, 0.93, P.gold],
      [1.94, 0.71, P.pearl],
    ]);
    const merlon = new MeshBuilder();
    merlon.addBox(0.77, 2, 0, 0.2, 0.26, 0.26, P.factionGold);
    merlon.addBox(0.734, 1.11, 0, 0.053, 0.41, 0.098, P.navy);
    radial(body, merlon, 8);
    low.addCylinder(0, 1.94, 0, 0.61, 0.59, 0.08, 8, P.navySlate);
    const pier = new MeshBuilder();
    rib(
      pier,
      0,
      0.19,
      [
        [0.81, 0.2, 0.108],
        [0.74, 0.91, 0.07],
        [0.69, 1.54, 0.046],
      ],
      P.factionGold
    );
    radial(mid, pier, 6);
    high.addCylinder(0, 1.65, 0, 0.802, 0.8, 0.085, 8, P.solarisGlow);
    const turret = part('turret', [0, 1.96, 0]);
    shell(turret, 0, -0.04, 0.13, [
      [0, 0.92, 0.96],
      [0.29, 0.93, 0.96, P.pearl],
      [0.38, 0.69, 0.81, P.gold],
    ]);
    const barrel = part('barrel', [0, 0.23, 0.26], 'turret');
    for (const s of sides) {
      barrel.addBox(s * 0.146, 0, 0.38, 0.13, 0.145, 0.83, P.navySlate);
      barrel.addBox(s * 0.146, 0, 0.81, 0.118, 0.13, 0.077, P.solarisSoft);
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
