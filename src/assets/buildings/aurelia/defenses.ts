/** Cel-shaded fortifications. The field artillery uses the Orbital Lance's split pearl casing. */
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
  petals,
  radial,
  rib,
  shell,
  sides,
  steps,
  turn,
} from './architecture.js';
import { sweep } from './sculpt.js';

function pedestal(m: MeshBuilder, P: Paint) {
  lathe(m, 0, 0, 16, [
    [0.2, 1.5],
    [0.36, 1.46, P.navy],
    [0.44, 1.36, P.gold],
    [0.74, 1.08, P.pearlBright],
    [0.86, 1.22, P.pearl],
    [0.94, 1.2, P.gold],
    [0.96, 1.08, P.gold],
    [0.95, 0.87, P.navy],
  ]);
  // Four team-coloured blades spread from the drum and brace it against recoil.
  petals(m, 4, turn / 8, (blade) => {
    sweep(
      blade,
      [
        [2.18, 0.2, 0.2, 0.09],
        [1.9, 0.5, 0.42, 0.13],
        [1.5, 0.86, 0.46, 0.13],
        [1.12, 1.06, 0.3, 0.09, P.gold],
      ],
      P.factionPanel,
      P.pearlBright,
      P.navy
    );
  });
}

function buildTurret(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'turret', 2, 2);
  pedestal(body, P);
  const turret = part('turret', [0, 0.95, 0]);
  lathe(turret, 0, 0, 8, [
    [0, 0.73],
    [0.17, 0.68, P.navySlate],
    [0.27, 0.57, P.gold],
  ]);
  for (const s of sides) {
    const x = s * 0.53;
    rib(
      turret,
      0,
      0.54,
      [
        [x, 0.13, 0.17],
        [x * 0.88, 0.77, 0.12],
      ],
      P.pearl,
      P.silverPearl
    );
    turret.addCylinder(x, 0.82, -0.06, 0.351, 0.35, 0.64, 12, { ...P.gold, axis: 'x' });
    turret.addCylinder(s * 0.86, 0.82, -0.06, 0.225, 0.225, 0.076, 9, { ...P.navy, axis: 'x' });
    turret.addCylinder(s * 0.91, 0.82, -0.06, 0.152, 0.152, 0.067, 9, { ...P.solarisGlow, axis: 'x' });
    shell(
      turret,
      s * 0.38,
      -0.39,
      0.096,
      [
        [0.6, 0.45, 1.36],
        [0.74, 0.52, 1.46, P.navy],
        [1.04, 0.52, 1.46, P.pearlBright],
        [1.1, 0.46, 1.36, P.gold],
        [1.2, 0.34, 1.16, P.factionPanel],
      ],
      P.navy
    );
    const barrel = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.38, 0.83, 0.27], 'turret');
    const tube = new MeshBuilder();
    lathe(tube, 0, 0, 8, [
      [-0.45, 0.17],
      [0.2, 0.22, P.navySlate],
      [0.36, 0.235, P.gold],
      [0.44, 0.15, P.navy],
      [1.2, 0.14, P.navySlate],
      [1.22, 0.2, P.gold],
      [1.48, 0.19, P.pearlBright],
      [1.52, 0.17, P.gold],
      [1.54, 0.12, P.solarisGlow],
    ]);
    barrel.merge(tube, 0, 0, 0, turn / 4);
    barrel.addBox(0, 0.131, 0.83, 0.079, 0.042, 0.79, P.solarisSoft);
  }
  const drum = part('ammoDrum', [0, 0.78, -0.68], 'turret');
  drum.addCylinder(0, 0, 0, 0.37, 0.37, 0.63, 10, { ...P.goldDeep, axis: 'z' });
  drum.addBox(0, 0, -0.29, 0.11, 0.62, 0.12, P.solarisSoft);
  return finish();
}

function buildSam(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'sam', 2, 2);
  pedestal(body, P);
  const turret = part('turret', [0, 0.95, 0]);
  lathe(turret, 0, 0, 10, [
    [0, 0.86],
    [0.21, 0.73, P.silverPearl],
    [0.29, 0.62, P.gold],
  ]);
  for (const s of sides) {
    rib(
      turret,
      0,
      0.94,
      [
        [s * 0.46, 0.17, 0.18],
        [s * 0.42, 0.78, 0.14],
        [s * 0.52, 1.16, 0.13],
      ],
      P.pearl,
      P.plazaTile
    );
    turret.addCylinder(s * 0.71, 1.23, 0, 0.31, 0.31, 0.37, 9, { ...P.navySlate, axis: 'x' });
  }
  const pod = part('launcherPod', [0, 1.28, 0.05], 'turret');
  const sleeve = new MeshBuilder();
  lathe(sleeve, 0, 0, 10, [
    [-1.21, 0.22],
    [-1.09, 0.33, P.navySlate],
    [-0.9, 0.354, P.gold],
    [0.1, 0.35, P.pearlBright],
    [0.62, 0.35, P.factionPanel],
    [0.69, 0.36, P.navy],
    [0.93, 0.375, P.gold],
    [0.95, 0.26, P.gold],
    [0.39, 0.24, P.navyDeep],
  ]);
  let i = 0;
  for (const x of [-0.41, 0.41])
    for (const y of [-0.38, 0.38]) {
      pod.merge(sleeve, x, y, 0, turn / 4);
      const bolt = part('missile' + i++, [x, y, 0.85], 'launcherPod');
      bolt.addCylinder(0, 0, 0, 0.224, 0.224, 0.4, 8, { ...P.navySlate, axis: 'z' });
      bolt.addCone(0, 0, 0.44, 0.2, 0.52, 8, { ...P.solarisSoft, axis: 'z' });
      bolt.addCylinder(0, 0, 0.16, 0.238, 0.238, 0.14, 8, { ...P.gold, axis: 'z' });
    }
  pod.addBox(0, 0, -0.25, 1.41, 0.14, 1.31, P.navySlate);
  pod.addBox(0, 0, -0.12, 0.13, 1.25, 1.61, P.goldDeep);
  return finish();
}

function buildHive(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'hive', 2, 2);
  lathe(
    body,
    0,
    0,
    6,
    [
      [0.2, 1.71],
      [0.4, 1.59, P.factionGold],
      [1.23, 1.57, P.pearlBright],
      [1.34, 1.72, P.gold],
      [1.48, 1.79, P.pearlBright],
      [2.27, 1.16, P.factionPanel],
      [2.39, 1.12, P.factionGold],
      [2.39, 1.03, P.gold],
      [1.41, 0.92, P.navyDeep],
    ],
    false,
    0
  );
  const bay = new MeshBuilder();
  rib(
    bay,
    1.41,
    0.18,
    [
      [0, 0.24, 0.43],
      [0, 0.91, 0.43],
      [0, 1.19, 0.14],
    ],
    P.gold,
    P.navy
  );
  bay.addCylinder(0, 0.69, 1.51, 0.21, 0.21, 0.08, 6, { ...P.navySlate, axis: 'z' });
  for (const s of sides) bay.addBox(s * 0.66, 0.79, 1.36, 0.13, 1.08, 0.15, P.factionPanel);
  // Inlaid hexagons share the pitch of the roof face. Only their caps are visible.
  const cells = new MeshBuilder();
  for (const dx of [-0.375, 0, 0.375])
    for (const dy of [-0.187, 0.187]) {
      lathe(cells, dx, dy, 6, [[0.013, 0.208, P.goldDeep]]);
      lathe(cells, dx, dy, 6, [[0.023, 0.16, P.navy]]);
    }
  bay.merge(cells, 0, 1.875, 1.279, turn / 4 - Math.atan2(0.63 * Math.cos(turn / 12), 0.79));
  rib(
    bay,
    0,
    0.14,
    [
      [1.75, 1.45, 0.1],
      [1.12, 2.36, 0.089],
    ],
    P.gold
  );
  radial(body, bay, 6);
  steps(body, P, 0, 1.65, 0.62, 0.49, 0.29);
  const lid = part('cellHatches', [0, 2.38, -0.91]);
  lid.addCylinder(0, 0, 0.91, 1.052, 1.052, 0.12, 6, { ...P.gold, angleOffset: 0 });
  for (let i = 0; i < 7; i++) {
    const r = i === 6 ? 0 : 0.615;
    lid.addCylinder(r * Math.sin((i * turn) / 6), 0.067, 0.91 + r * Math.cos((i * turn) / 6), 0.307, 0.32, 0.049, 6, {
      ...P.navySlate,
      capBottom: false,
    });
  }
  const core = part('reserveCore', [0, 1.75, 0]);
  orb(core, P, 0.51);
  hoop(core, 0.74, 0.09, 0.059, P.solarisSoft, 0.36);
  mast(part('beacon', [1.32, 1.42, -0.61]), P, 0, 0, 0, 1.04);
  return finish();
}

function buildEmpTower(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'emptower', 2, 2);
  lathe(body, 0, 0, 12, [
    [0.2, 1.32],
    [0.49, 1.29, P.gold],
    [0.62, 1.13, P.navy],
    [0.81, 1.04, P.pearl],
    [0.95, 0.91, P.gold],
    [1.89, 0.55, P.solarisSoft],
    [2.04, 0.73, P.pearlBright],
    [2.18, 0.83, P.gold],
    [2.29, 0.72, P.silverPearl],
  ]);
  const spine = new MeshBuilder();
  sweep(
    spine,
    [
      [1.62, 0.2, 0.24, 0.09],
      [1.36, 0.88, 0.32, 0.1],
      [0.98, 1.6, 0.24, 0.08],
      [0.8, 2.3, 0.07, 0.05, P.gold],
    ],
    P.factionPanel,
    P.pearlBright,
    P.navy
  );
  radial(body, spine, 5);
  const spire = part('spire', [0, 2.23, 0]);
  lathe(spire, 0, 0, 10, [
    [-0.28, 0.48],
    [0.11, 0.61, P.gold],
    [0.19, 0.48, P.plazaTile],
    [0.25, 0.35, P.solarisSoft],
  ]);
  const outer = part('chargeRing1', [0, 3.67, 0]);
  hoop(outer, 1.45, 0.131, 0.155, P.factionGold);
  hoop(outer, 1.28, 0.064, 0.064, P.solarisSoft, 0.84);
  const inner = part('chargeRing2', [0, 3.67, 0]);
  hoop(inner, 1.13, 0.101, 0.128, P.gold, -1.07, 0.4);
  hoop(inner, 0.93, 0.068, 0.072, P.solarisGlow, 0.57);
  for (const s of sides) outer.addCone(1.51 * s, 0, 0, 0.14, 0.38, 5, { ...P.gold, rot: [0, 0, (-s * turn) / 4] });
  const core = part('crystal', [0, 3.61, 0]);
  orb(core, P, 0.42);
  core.addPrism(0, 0.86, 0, 5, 0.017, 0.067, 1.28, P.gold);
  return finish();
}

function buildObelisk(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'obelisk', 2, 2);
  lathe(body, 0, 0, 8, [
    [0.2, 1.66],
    [0.49, 1.52, P.silverPearl],
    [0.58, 1.39, P.gold],
    [1.18, 1.1, P.pearlBright],
    [1.58, 0.92, P.factionPanel],
    [3.43, 0.57, P.pearlBright],
    [3.63, 0.64, P.gold],
    [3.94, 0.49, P.plazaTile],
    [4.08, 0.44, P.factionGold],
  ]);
  const fin = new MeshBuilder();
  sweep(
    fin,
    [
      [1.62, 0.3, 0.12, 0.08],
      [1.42, 1.1, 0.24, 0.09],
      [1.02, 2.1, 0.17, 0.07],
      [0.78, 2.72, 0.04, 0.04],
    ],
    P.gold,
    P.pearlBright,
    P.navy
  );
  rib(
    fin,
    0,
    0.104,
    [
      [1.03, 1.51, 0.063],
      [0.57, 3.49, 0.059],
      [0.49, 3.87, 0.042],
    ],
    P.solarisSoft
  );
  radial(body, fin, 8, turn / 16);
  const stair = new MeshBuilder();
  steps(stair, P, 0, 1.61, 0.67, 0.51, 0.42);
  radial(body, stair, 4);
  const crystal = part('crystal', [0, 4.87, 0]);
  crystal.addCone(0, 0.42, 0, 0.39, 0.85, 6, P.solarisGlow);
  crystal.addPrism(0, -0.34, 0, 6, 0.39, 0.023, 0.68, P.solarisSoft);
  const petal = new MeshBuilder();
  rib(
    petal,
    0,
    0.21,
    [
      [0, -0.16, 0.177],
      [0.29, 0.49, 0.164],
      [0.4, 1.07, 0.13],
      [0.18, 1.67, 0.081],
      [0.16, 2.13, 0.028],
    ],
    P.gold
  );
  rib(
    petal,
    0,
    0.09,
    [
      [0.07, 0.39, 0.04],
      [0.24, 1.03, 0.044],
      [0.09, 1.63, 0.031],
    ],
    P.solarisGlow
  );
  petal.addCone(0.57, 1.05, 0, 0.147, 0.59, 5, { ...P.gold, rot: [0, 0, -turn / 4] });
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4;
    part('focusPetal' + i, [Math.sin(a) * 0.38, 3.88, Math.cos(a) * 0.38]).merge(petal, 0, 0, 0, 0, a - turn / 4);
  }
  return finish();
}
// The same side brackets and split ceramic shrouds appear at two scales.
function trunnions(m: MeshBuilder, P: Paint, h: number, w: number) {
  const cheek = new MeshBuilder();
  rib(
    cheek,
    0,
    0.29,
    [
      [-0.18, 0.13, 0.92],
      [-0.12, 0.5, 0.7],
      [0, 1, 0.42],
    ],
    P.factionPanel,
    P.pearl
  );
  for (const s of sides) {
    m.merge(cheek, { pos: [s * w, 0, 0], scale: [h * 0.83, h, h], rot: [0, turn / 4, 0] });
    m.addCylinder(s * w, h, 0, h * 0.391, h * 0.391, h * 0.35, 10, { ...P.navySlate, axis: 'x' });
    m.addCylinder(s * (w + h * 0.18), h, 0, h * 0.307, h * 0.307, h * 0.067, 10, { ...P.gold, axis: 'x' });
    m.addCylinder(s * (w + h * 0.22), h, 0, h * 0.185, h * 0.185, h * 0.058, 8, { ...P.silverPearl, axis: 'x' });
  }
}

function lance(P: Paint) {
  const m = new MeshBuilder();
  const collar = new MeshBuilder();
  lathe(collar, 0, 0, 12, [
    [-0.36, 0.58],
    [0.27, 0.59, P.plazaTile],
    [0.48, 0.49, P.navy],
    [0.62, 0.61, P.factionGold],
    [0.74, 0.61, P.gold],
    [0.79, 0.48, P.navySlate],
    [1.02, 0.41, P.solarisSoft],
    [1.89, 0.36, P.navy],
    [2.14, 0.27, P.navySlate],
    [3.39, 0.28, P.navyDeep],
    [3.57, 0.26, P.gold],
    [3.6, 0.208, P.navy],
    [3.46, 0.148, P.solarisSoft],
  ]);
  m.merge(collar, 0, 0, 0, turn / 4);
  const cover = new MeshBuilder();
  rib(
    cover,
    0,
    0.69,
    [
      [0.89, 0.32, 0, 0.18],
      [1.79, 0.31, 0, 0.19],
      [3.43, 0.284, 0, 0.137],
      [3.61, 0.33, 0, 0.083],
    ],
    P.pearlBright,
    P.factionPanel
  );
  for (const s of sides) {
    m.merge(cover, { scale: [1, s, 1], rot: [0, -turn / 4, 0] });
    m.addBox(s * 0.29, 0, 2.2, 0.12, 0.111, 2.42, P.solarisSoft);
  }
  const cuff = new MeshBuilder();
  hoop(cuff, 0.63, 0.089, 0.19, P.gold, turn / 4, 0, 10);
  m.merge(cuff, 0, 0, 1.71);
  return m;
}

function buildArtillery(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'artillery', 2, 2);
  lathe(body, 0, 0, 8, [
    [0.2, 1.69],
    [0.49, 1.49, P.silverPearl],
    [0.68, 1.46, P.factionPanel],
    [0.79, 1.39, P.gold],
    [0.82, 1.17, P.navy],
  ]);
  steps(body, P, 0, 1.57, 0.71, 0.61, 0.51);
  for (const s of sides) {
    // Shell hoists stand in white drums either side of the gun.
    for (const z of [-0.5, 0.5])
      lathe(body, s * 1.42, z, 10, [
        [0.2, 0.46],
        [0.34, 0.45, P.navy],
        [0.42, 0.41, P.gold],
        [0.92, 0.36, P.pearlBright],
        [0.98, 0.43, P.gold],
        [1.06, 0.42, P.gold],
        [1.24, 0.22, P.factionPanel],
        [1.3, 0.08, P.solarisGlow],
      ]);
    body.addBox(s * 1.42, 0.6, 0, 0.3, 0.36, 0.4, P.navySlate);
  }
  const turret = part('turret', [0, 0.83, 0]);
  lathe(turret, 0, 0, 10, [
    [0, 1.1],
    [0.17, 1.06, P.gold],
    [0.36, 0.9, P.navySlate],
  ]);
  trunnions(turret, P, 0.96, 0.51);
  const barrel = part('barrel', [0, 0.96, 0], 'turret');
  barrel.merge(lance(P), { scale: [0.71, 0.71, 0.79], rot: [-0.63, 0, 0] });
  barrel.addCylinder(0, -0.28, -0.39, 0.31, 0.411, 0.64, 8, { ...P.navySlate, axis: 'z', rot: [-0.63, 0, 0] });
  return finish();
}

function buildAegisDome(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'aegis_dome', 3, 3);
  lathe(body, 0, 0, 12, [
    [0.2, 2.41],
    [0.42, 2.36, P.silverPearl],
    [0.5, 2.37, P.factionGold],
    [0.67, 2.24, P.pearlBright],
    [0.69, 1.78, P.factionPanel],
    [0.76, 1.72, P.gold],
    [1.04, 1.36, P.pearlBright],
    [1.14, 1.26, P.gold],
    [1.18, 1.08, P.gold],
    [0.93, 0.91, P.solarisSoft],
  ]);
  const stair = new MeshBuilder();
  steps(stair, P, 0, 2.36, 1.09, 0.94, 0.54);
  for (const s of sides)
    rib(
      stair,
      s * 0.68,
      0.13,
      [
        [2.64, 0.25, 0.14],
        [2.25, 0.77, 0.14],
        [1.26, 1.04, 0.071],
      ],
      P.gold
    );
  radial(body, stair, 4);
  const core = part('shieldCore', [0, 2.45, 0]);
  orb(core, P, 0.443);
  hoop(core, 1.54, 0.118, 0.12, P.factionGold);
  hoop(core, 1.36, 0.11, 0.122, P.gold, 0.97, 0.17);
  hoop(core, 1.22, 0.101, 0.101, P.gold, -1.08);
  hoop(core, 0.79, 0.043, 0.049, P.solarisGlow, 0.47, 0.51);
  for (let i = 0; i < 4; i++) {
    const a = turn / 8 + (i * turn) / 4;
    const x = Math.sin(a) * 2.15,
      z = Math.cos(a) * 2.15;
    lathe(body, x, z, 6, [
      [0.2, 0.36],
      [0.74, 0.31, P.gold],
      [0.84, 0.26, P.navy],
    ]);
    const pylon = part('projectorPylon' + i, [x, 0.71, z]);
    lathe(pylon, 0, 0, 6, [
      [-0.21, 0.16],
      [0.44, 0.19, P.pearl],
      [0.57, 0.23, P.factionGold],
      [0.71, 0.176, P.solarisGlow],
    ]);
  }
  return finish();
}

function buildSleeper(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'sleeper', 1, 1);
  shell(body, 0, 0, 0.11, [
    [0.08, 1.81, 1.81],
    [0.133, 1.77, 1.77, P.pearl],
  ]);
  lathe(body, 0, 0, 12, [
    [0.13, 0.75],
    [0.15, 0.72, P.gold],
    [0.16, 0.61, P.navy],
  ]);
  const lid = part('camouflageLid', [0, 0.167, -0.59]);
  lathe(lid, 0, 0.59, 12, [
    [-0.012, 0.62],
    [0.044, 0.62, P.navySlate],
    [0.052, 0.36, P.gold],
    [0.068, 0.31, P.goldDeep],
    [0.08, 0.26, P.factionGold],
  ]);
  for (const s of sides) {
    decal(lid, 0, 0.063, 0.59 + s * 0.47, 0.09, 0.23, P.gold);
    decal(lid, s * 0.47, 0.063, 0.59, 0.23, 0.09, P.gold);
  }
  // Folded away it is a paving slab. Raised, a pearl dome turns on a gold collar.
  const pop = part('popTurret', [0, 0.15, 0]);
  lathe(pop, 0, 0, 12, [
    [0, 0.483],
    [0.1, 0.44, P.gold],
    [0.2, 0.25, P.navySlate],
    [0.58, 0.23, P.navyDeep],
    [0.66, 0.42, P.gold],
    [0.74, 0.47, P.gold],
    [0.96, 0.49, P.pearl],
    [1.14, 0.41, P.factionPanel],
    [1.26, 0.26, P.factionPanel],
    [1.32, 0.13, P.gold],
  ]);
  pop.addBox(0, 0.94, 0.4, 0.2, 0.15, 0.2, P.solarisGlow);
  for (const s of sides) {
    pop.addBox(s * 0.46, 0.91, 0, 0.13, 0.3, 0.42, P.gold);
    const barrel = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.25, 0.92, 0.33], 'popTurret');
    barrel.addCylinder(0, 0, 0.13, 0.085, 0.115, 0.42, 8, { ...P.navySlate, axis: 'z' });
    barrel.addCylinder(0, 0, 0.36, 0.12, 0.12, 0.1, 8, { ...P.gold, axis: 'z' });
    barrel.addCylinder(0, 0, 0.42, 0.075, 0.075, 0.04, 8, { ...P.solarisGlow, axis: 'z' });
  }
  return finish();
}

function buildSuperweapon(ctx: Context, P: Paint) {
  const { body, part, finish } = campus(ctx, P, 'superweapon', 5, 4);
  lathe(body, 0, 0, 12, [
    [0.2, 2.87],
    [0.36, 2.84, P.gold],
    [0.49, 2.71, P.navySlate],
    [0.85, 2.68, P.pearl],
    [0.99, 2.53, P.silverPearl],
    [1.16, 2.43, P.factionGold],
    [1.36, 2.21, P.navySlate],
  ]);
  const stair = new MeshBuilder();
  steps(stair, P, 0, 3.01, 1.52, 1.69, 1.07);
  for (const s of sides) {
    rib(
      stair,
      s * 0.98,
      0.23,
      [
        [2.94, 0.2, 0.175],
        [2.67, 0.81, 0.13],
        [2.29, 1.34, 0.09],
      ],
      P.gold
    );
    stair.addBox(s * 1.89, 0.69, 2.65, 1.97, 0.17, 0.34, P.gold);
  }
  radial(body, stair, 4);
  const turret = part('turret', [0, 1.33, 0]);
  lathe(turret, 0, 0, 12, [
    [0, 2.08],
    [0.19, 2.11, P.gold],
    [0.29, 1.97, P.navySlate],
  ]);
  trunnions(turret, P, 1.75, 1.05);
  const cradle = part('elevationCradle', [0, 1.75, 0], 'turret');
  cradle.addCylinder(0, 0, 0, 0.79, 0.79, 2.11, 10, { ...P.navySlate, axis: 'x' });
  for (const s of sides) {
    shell(
      cradle,
      s * 0.68,
      -0.38,
      0.18,
      [
        [-0.51, 0.434, 1.63],
        [0.48, 0.45, 1.61, P.silverPearl],
        [0.66, 0.32, 1.33, P.pearlBright],
      ],
      P.plazaTile
    );
  }
  cradle.addBox(0, 0, -1.12, 1.04, 1.14, 1, P.plazaTile);
  const sled = part('recoilSled', [0, 0, 0], 'elevationCradle');
  sled.merge(lance(P), { scale: [1.37, 1.36, 1.3] });
  const shutters = part('heatVents', [0, 0.66, -1.47], 'turret');
  for (let i = 0; i < 6; i++) {
    shutters.addBox(0, 0.13 * i, -0.11 * i, 1.43, 0.16, 0.21, P.navySlate);
    shutters.addBox(0, 0.135 * i, -0.11 * i - 0.075, 1.32, 0.06, 0.103, P.solarisSoft);
  }
  for (let i = 0; i < 4; i++) {
    const x = i % 2 === 0 ? -3.21 : 3.21,
      z = i < 2 ? -2.74 : 2.74;
    const cap = part('capBank' + i, [x, 0.2, z]);
    shell(cap, 0, 0, 0.19, [
      [0, 1.68, 1.68],
      [0.83, 1.25, 1.25, P.pearl],
      [0.94, 1.17, 1.17, P.navy],
      [1.86, 1, 1, P.solarisSoft],
      [2, 1.13, 1.13, P.navySlate],
      [2.15, 0.96, 0.96, P.factionPanel],
      [2.17, 0.72, 0.72, P.plazaTile],
    ]);
    const fin = new MeshBuilder();
    rib(
      fin,
      0,
      0.22,
      [
        [0.83, 0, 0.17],
        [0.59, 0.87, 0.119],
      ],
      P.gold
    );
    radial(cap, fin, 4);
    for (let j = 0; j < 4; j++) cap.addBox(0, 1.07 + j * 0.192, 0, 1.06, 0.04, 1.06, P.solarisGlow);
    decal(cap, 0, 2.197, 0, 0.52, 0.51, P.navy);
  }
  return finish();
}
export function buildAureliaDefenseBuildings(ctx: Context, P: Paint) {
  return {
    turret: buildTurret(ctx, P),
    sam: buildSam(ctx, P),
    hive: buildHive(ctx, P),
    emptower: buildEmpTower(ctx, P),
    obelisk: buildObelisk(ctx, P),
    artillery: buildArtillery(ctx, P),
    aegis_dome: buildAegisDome(ctx, P),
    sleeper: buildSleeper(ctx, P),
    superweapon: buildSuperweapon(ctx, P),
  };
}
