/** Rustborn defense silhouettes on sheets 07 and 08. */
import { addHoloRingAssembly, type BuildingBuilderContext } from '../primitives.js';
import type { RustbornPalette } from './palette.js';
import { flat, Scrap, sides, turn, workshop } from './scrap.js';

/** A radial plate skirt with wedge-shaped ribs. Radius is measured to the feet. */
function skirt(m: Scrap, r: number, h: number, n: number) {
  const { P } = m;
  m.addCylinder(0, 0.2 + h / 2, 0, r * 0.612, r * 0.808, h, n, {
    ...P.corrugatedTin,
    capBottom: false,
    angleOffset: Math.PI / n,
  });
  m.addCylinder(0, 0.2 + h, 0, 0.66 * r, 0.654 * r, h * 0.151, n, { ...P.zinc, angleOffset: Math.PI / n });
  for (let i = 0; i < n; i++) {
    const a = (i * turn) / n;
    const brace = new Scrap(P);
    brace.addBox(0, h * 0.383, r * 0.795, r * 0.111, h * 0.876, r * 0.221, {
      ...(i % 2 ? P.rustPlate : P.zinc),
      rot: [-Math.atan((r * 0.225) / h), 0, 0],
    });
    brace.addBox(0, h * 0.097, r * 0.884, r * 0.14, h * 0.143, r * 0.192, P.ochre);
    m.merge(brace, 0, 0.2, 0, 0, a);
  }
}

function buildTurret(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'turret', 2, 2);
  skirt(body, 1.768, 0.89, 8);
  const head = part('turret', [0, 1.15, 0]);
  head.addCylinder(0, 0.098, 0, 0.794, 0.92, 0.22, 10, P.scrapIron);
  head.addCylinder(0, 0.36, 0, 0.543, 0.621, 0.339, 8, P.primer);
  head.addCylinder(0, 0.694, 0, 0.277, 0.277, 1.39, 9, { ...P.oiledSteel, axis: 'x' });
  for (const a of sides) {
    head.hull(a * 0.42, 0.52, -0.3, 0.74, 0.78, 1.66, 0.16, P.zinc, 0.08, P.rustOrangeMatte);
    head.plate(a * 0.42, 1.31, -0.62, 0.46, 0.3, P.chalkStencil);
    head.plate(a * 0.42, 1.31, 0.12, 0.34, 0.16, P.strobeAmber);
    // Swept blast shield with a painted edge and a tusk on each cheek.
    head.addBox(a * 0.98, 0.76, 0.34, 0.74, 0.86, 0.14, { ...flat(P.rustPlate), rot: [-0.16, a * 0.5, 0] });
    head.addBox(a * 0.96, 1.17, 0.29, 0.78, 0.14, 0.2, { ...flat(P.ochre), rot: [-0.16, a * 0.5, 0] });
    head.spike(a * 1.2, 0.5, 0.36, 0.95, 0.17, a * 0.2, 0.34);
    head.addPipe(
      [
        [a * 0.7, 0.98, -0.9],
        [a * 1.06, 0.72, -0.62],
        [a * 0.98, 0.72, -0.1],
        [a * 0.7, 0.8, 0.16],
      ],
      0.091,
      5,
      P.weldedBrass
    );
    const barrel = part(a === -1 ? 'barrelL' : 'barrelR', [a * 0.398, 0.91, 0.333], 'turret');
    barrel.addCylinder(0, 0, 0.619, 0.11, 0.16, 1.397, 10, { ...P.corrugatedTin, axis: 'z' });
    barrel.addCylinder(0, 0, 0.3, 0.21, 0.23, 0.44, 10, { ...P.rustPlate, axis: 'z' });
    barrel.addCylinder(0, 0, 0.58, 0.19, 0.19, 0.12, 10, { ...P.chalkStencil, axis: 'z' });
    barrel.addCylinder(0, 0, 1.36, 0.17, 0.17, 0.3, 8, { ...P.ochre, axis: 'z' });
    barrel.addCylinder(0, 0, 1.507, 0.1, 0.1, 0.043, 8, { ...P.sootIron, axis: 'z' });
  }
  const drum = part('ammoDrum', [-0.921, 0.784, -0.562], 'turret');
  drum.addCylinder(0, 0, 0, 0.294, 0.299, 0.64, 8, { ...P.scrapIron, axis: 'z' });
  drum.addBox(0, 0, 0.321, 0.45, 0.092, 0.069, P.ochre);
  return finish();
}

function buildSam(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'sam', 2, 2);
  body.hull(0, 0.205, 0, 2.98, 0.48, 2.962, 0.214, P.scrapIron, 0.16, P.corrugatedTin);
  for (const a of sides)
    for (const b of sides) {
      body.addCylinder(a * 1.422, 0.427, b * 1.422, 0.099, 0.204, 0.471, 6, P.weldedBrass);
      body.addBox(a * 1.422, 0.226, b * 1.422, 0.397, 0.092, 0.397, P.zinc);
    }
  for (let j = 0; j < 4; j++) {
    const panel = new Scrap(P);
    panel.addBox(0, 0.523, 1.415, 2.361, 0.316, 0.079, P.sootIron);
    panel.stripes(0, 0.523, 1.464, 2.326, 0.263, 7);
    body.merge(panel, 0, 0, 0, 0, (j * turn) / 4);
  }
  const head = part('turret', [0, 0.691, 0]);
  head.addCylinder(0, 0.137, 0, 1.04, 1.18, 0.249, 9, P.corrugatedTin);
  for (const a of sides) {
    for (const b of sides) head.rod([a * 0.729, 0.167, b * 0.623], [a * 0.729, 1.18, 0], 0.123);
    head.addCylinder(a * 0.756, 1.18, 0, 0.201, 0.201, 0.299, 8, { ...P.rustPlate, axis: 'x' });
  }
  head.rod([0.833, 0, -0.84], [1.051, 0.521, -1.097], 0.064);
  const dish = part('radar', [1.051, 0.59, -1.097], 'turret');
  dish.addCylinder(0, 0.051, 0, 0.331, 0.106, 0.238, 8, { ...P.zinc, axis: 'z', rot: [-0.68, 0, 0] });
  dish.rod([0, 0.068, 0], [0, 0.272, 0.268], 0.041);
  dish.addBox(0, 0.26, 0.279, 0.079, 0.079, 0.083, P.strobeAmber);
  const pod = part('launcherPod', [0, 1.18, 0], 'turret');
  for (let i = 0; i < 4; i++) {
    const x = i % 2 ? 0.348 : -0.348,
      y = i < 2 ? 0.342 : -0.342;
    pod.addCylinder(x, y, -0.117, 0.33, 0.329, 2.43, 8, { ...P.corrugatedTin, axis: 'z' });
    pod.addCylinder(x, y, -0.84, 0.345, 0.345, 0.5, 8, { ...(i % 3 ? P.rustOrangeMatte : P.rustPlate), axis: 'z' });
    pod.addCylinder(x, y, 1.102, 0.266, 0.266, 0.057, 8, { ...P.sootIron, axis: 'z' });
    pod.addCylinder(x, y, -1.347, 0.251, 0.25, 0.121, 8, { ...P.oiledSteel, axis: 'z' });
    const round = part('missile' + i, [x, y, 1.102], 'launcherPod');
    round.addCylinder(0, 0, 0.099, 0.191, 0.191, 0.256, 8, { ...P.chalkStencil, axis: 'z' });
    round.addCone(0, 0, 0.407, 0.194, 0.394, 8, { ...P.primer, axis: 'z' });
  }
  for (const a of sides)
    for (const b of sides) {
      pod.addBox(0, 0.632 * a, b * 0.669, 1.417, 0.121, 0.139, P.hazardAmberMatte);
      pod.addBox(0.636 * a, 0, b * 0.669, 0.128, 1.267, 0.134, P.hazardAmberMatte);
    }
  return finish();
}

/** A drone loft: four roosts of landing shelves around a glowing charge column. */
function buildHive(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'hive', 2, 2);
  body.around(4, (m, i) => {
    m.hull(0.86, 0.2, 0.86, 1.02, 2.2, 1.02, 0.16, i % 2 ? P.zinc : P.rustPlate);
    for (let j = 0; j < 3; j++) {
      const y = 0.5 + j * 0.64;
      for (const turned of [false, true]) {
        const cell = new Scrap(P);
        cell.panel(0, y + 0.26, 0.525, 0.62, 0.36, j === i % 3 ? P.weldArc : P.sootIron);
        cell.addBox(0, y, 0.64, 0.8, 0.09, 0.28, flat(j % 2 ? P.chalkStencil : P.ochre));
        m.merge(cell, 0.86, 0, 0.86, 0, turned ? turn / 4 : 0);
      }
    }
  });
  body.hull(0, 2.38, 0, 2.94, 0.2, 2.94, 0.34, P.zinc, 0, P.chalkStencil);
  const core = part('reserveCore', [0, 1.274, 0]);
  core.addCylinder(0, 0, 0, 0.24, 0.24, 1.9, 8, P.scrapIron);
  for (let i = -1; i <= 1; i++) core.addCylinder(0, i * 0.62, 0, 0.42, 0.42, 0.34, 10, P.dieselEmber);
  for (const a of sides) {
    for (const b of sides) {
      const x = a * 0.62,
        z = b * 0.62;
      body.addCylinder(x, 2.62, z, 0.56, 0.6, 0.2, 12, P.rustOrangeMatte);
      body.addCylinder(x, 2.724, z, 0.45, 0.45, 0.02, 12, P.sootIron);
      for (let j = 0; j < 2; j++)
        body.addBox(x, 2.76, z, 0.84, 0.05, 0.17, { ...flat(P.ochre), rot: [0, (j * turn) / 4 + 0.4, 0] });
      body.addCylinder(x, 2.79, z, 0.13, 0.15, 0.09, 8, P.zinc);
    }
    // Striped storm petals slide outward as the swarm launches.
    const wing = part(a === -1 ? 'driveShutterL' : 'driveShutterR', [a * 0.952, 2.587, 0]);
    const petal = new Scrap(P);
    petal.addBox(0, 0, 0, 0.98, 0.09, 2.3, flat(P.zinc));
    for (let j = 0; j < 5; j++)
      petal.plate(0, 0.052, (j - 2) * 0.46, 0.96, 0.45, j % 2 ? P.chalkStencil : P.rustOrangeMatte);
    wing.merge(petal, a * 0.42, 0.34, 0, 0, 0, a * 0.62);
  }
  const doors = part('cellHatches', [0, 2.543, -1.125]);
  doors.addBox(0, 0.17, -0.06, 2.2, 0.1, 0.62, { ...flat(P.rustPlate), rot: [0.45, 0, 0] });
  body.addBox(0, 2.72, 1.3, 2.2, 0.1, 0.62, { ...flat(P.rustPlate), rot: [-0.45, 0, 0] });
  body.rod([-0.962, 2.5, -0.962], [-0.962, 3.62, -0.962], 0.05, P.zinc);
  part('beacon', [-0.962, 3.664, -0.962]).addCylinder(0, 0, 0, 0.1, 0.1, 0.16, 6, P.strobeEmber);
  body.flag(1.1, 2.5, -1.1, 1.24, 0.8, 0.7);
  return finish();
}

function buildEmpTower(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'emptower', 2, 2);
  body.tower(0, 0.2, 0, 2.108, 1.309, 2.874, 3, 0.124);
  body.hull(0, 2.982, 0, 1.89, 0.237, 1.896, 0.127, P.rustOrangeMatte);
  body.addBox(0.847, 0.822, 1.21, 0.872, 1.251, 0.517, P.corrugatedTin);
  body.grille(0.847, 1.087, 1.483, 0.64, 0.52, 3, P.glass);
  body.crate(-1.365, 0.2, 0.744, 0.636);
  for (const a of sides)
    for (const b of sides) {
      const x = a * 0.746,
        z = b * 0.746;
      body.rod([x, 3.176, z], [x, 4.031, z], 0.091, P.zinc);
      for (let j = 0; j < 4; j++)
        body.addCylinder(x, 3.271 + j * 0.16, z, 0.119, 0.157, 0.123, 7, { ...P.primer, capBottom: false });
      body.addPipe(
        [
          [x, 3.366, z],
          [a * 1.312, 2.247, b * 0.812],
          [a * 0.919, 1.596, b * 0.49],
          [a * 0.981, 0.331, b * 0.849],
        ],
        0.053,
        5,
        P.rustPlate
      );
      body.addPipe(
        [
          [x, 3.924, z],
          [x * 0.69, 3.84, z * 0.69],
          [0, 4.411, 0],
        ],
        0.038,
        4,
        P.weldedBrass
      );
    }
  const spire = part('spire', [0, 3.197, 0]);
  spire.addCylinder(0, 0.481, 0, 0.348, 0.473, 1.71, 10, P.chalkStencil);
  for (let j = 0; j < 5; j++)
    spire.addCylinder(0, 0.146 + j * 0.239, 0, 0.496 - 0.032 * j, 0.51 - 0.032 * j, 0.096, 9, {
      ...P.scrapIron,
      capBottom: false,
    });
  for (const a of sides) {
    const ring = part(a === 1 ? 'chargeRing1' : 'chargeRing2', [0, a === 1 ? 3.49 : 4.259, 0]);
    addHoloRingAssembly(ring, a === 1 ? 0.516 : 0.455, 9, 0.116, 0.108, P.corrugatedTin, 0);
    for (let j = 0; j < 3; j++)
      ring.addBox(
        0.492 * Math.sin((j * turn) / 3),
        0,
        0.492 * Math.cos((j * turn) / 3),
        0.144,
        0.144,
        0.144,
        P.arcCyan
      );
  }
  const tip = part('crystal', [0, 4.574, 0]);
  tip.addCylinder(0, -0.104, 0, 0.085, 0.126, 0.484, 8, P.weldedBrass);
  tip.addCylinder(0, 0.149, 0, 0.181, 0.217, 0.246, 8, P.arcCyan);
  tip.addCone(0, 0.316, 0, 0.174, 0.137, 8, P.weldArc);
  return finish();
}

function buildObelisk(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'obelisk', 2, 2);
  skirt(body, 1.691, 0.621, 8);
  addHoloRingAssembly(body, 0.753, 10, 0.142, 0.136, P.arcCyan, 0.928);
  body.tower(0, 0.226, 0, 2.23, 0.882, 4.769, 4, 0.122);
  body.hull(0, 4.86, 0, 1.36, 0.25, 1.36, 0.24, P.rustPlate, 0, P.ochre);
  body.around(4, (m) => {
    m.addBox(0, 3.1, 0.82, 1.02, 0.62, 0.1, { ...P.rustOrangeMatte, rot: [-0.14, 0, 0] });
    m.panel(0, 3.1, 0.89, 0.34, 0.6, P.chalkStencil);
  });
  const core = part('crystal', [0, 0.788, 0]);
  core.addCylinder(0, 1.933, 0, 0.162, 0.329, 4.219, 7, P.dieselEmber);
  core.addCylinder(0, 4.572, 0, 0.142, 0.214, 0.829, 8, P.weldArc);
  for (let i = 0; i < 4; i++) {
    const a = (i * turn) / 4;
    const petal = part('focusPetal' + i, [0.282 * Math.sin(a), 5.108, 0.282 * Math.cos(a)]);
    petal.addBox(0, 0.328, 0, 0.212, 0.701, 0.159, { ...P.rustOrange, rot: [0, a, 0] });
  }
  for (const a of sides) {
    body.drum(a * 1.36, 0.206, -0.428, 0.307, P.corrugatedTin);
    body.addPipe(
      [
        [a * 1.36, 1.03, -0.428],
        [a * 1.36, 1.572, -0.428],
        [a * 0.78, 1.89, -0.428],
      ],
      0.089,
      6,
      P.zinc
    );
  }
  return finish();
}

function buildAegisDome(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'aegis_dome', 3, 3);
  body.addCylinder(0, 0.426, 0, 2.327, 2.563, 0.46, 12, P.rustOrangeMatte);
  body.addCylinder(0, 0.703, 0, 2.419, 2.417, 0.102, 12, P.scrapIron);
  // Thin meridians and staggered hoops leave the working shield core visible.
  const at = (i: number, j: number): [number, number, number] => {
    const a = (i * turn) / 14,
      b = (j * turn) / 24;
    return [2.338 * Math.sin(a) * Math.cos(b), 0.691 + 2.338 * Math.sin(b), 2.338 * Math.cos(a) * Math.cos(b)];
  };
  for (let i = 0; i < 14; i++) {
    const a = (i * turn) / 14;
    body.addBox(Math.sin(a) * 2.434, 0.589, Math.cos(a) * 2.434, 0.181, 0.81, 0.193, { ...P.zinc, rot: [-0.32, a, 0] });
    for (let j = 0; j < 6; j++) {
      body.rod(at(i, j), at(i, j + 1), 0.079, P.corrugatedTin);
      if (j % 2 === 0 || j === 5) body.rod(at(i, j), at(i + 1, j), 0.073, P.oiledSteel);
    }
    if (i % 2 === 0) {
      const [x, y, z] = at(i, 3);
      body.addCylinder(x, y, z, 0.085, 0.113, 0.2, 6, P.strobeAmber);
    }
  }
  body.addCylinder(0, 3.047, 0, 0.431, 0.511, 0.148, 10, P.zinc);
  body.addCylinder(0, 3.137, 0, 0.331, 0.329, 0.061, 10, P.arcCyan);
  const core = part('shieldCore', [0, 1.618, 0]);
  core.addCylinder(0, 0, 0, 0.318, 0.433, 1.122, 9, P.dieselEmber);
  for (const a of sides) {
    core.addCylinder(0, 0.357 * a, 0, 0.632, 0.692, 0.212, 10, P.zinc);
    addHoloRingAssembly(core, 1.471, 12, 0.106, 0.112, P.arcCyan, a * 0.391);
  }
  for (let j = 0; j < 4; j++) {
    const a = (turn * (j + 0.5)) / 4;
    const pylon = part('projectorPylon' + j, [1.719 * Math.sin(a), 0.678, 1.719 * Math.cos(a)]);
    pylon.addCylinder(0, 0.156, 0, 0.124, 0.221, 0.971, 7, P.corrugatedTin);
    pylon.addCylinder(0, 0.701, 0, 0.129, 0.149, 0.171, 7, P.arcCyan);
  }
  return finish();
}

function buildSleeper(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'sleeper', 1, 1);
  body.plate(0, 0.227, 0, 1.591, 1.591, P.sootIron);
  for (const a of sides) {
    body.addBox(a * 0.791, 0.23, 0, 0.079, 0.096, 1.61, P.primer);
    body.addBox(0, 0.23, a * 0.791, 1.51, 0.096, 0.079, P.primer);
  }
  const lid = part('camouflageLid', [0, 0.284, -0.767]);
  lid.addBox(0, 0, 0.746, 1.481, 0.096, 1.491, P.primer);
  lid.plate(0, 0.061, 0.746, 1.384, 1.38, P.corrugatedTin);
  for (let j = -4; j <= 4; j++) {
    lid.plate(j * 0.146, 0.069, 0.746, 0.043, 1.28, P.primer);
    lid.plate(0, 0.069, 0.746 + j * 0.146, 1.28, 0.043, P.primer);
  }
  for (const a of sides) {
    lid.addBox(a * 0.634, 0, 0.746, 0.082, 0.159, 1.452, P.scrapIron);
    lid.addBox(a * 0.41, 0, 0, 0.34, 0.169, 0.15, P.rustOrangeMatte);
  }
  const head = part('popTurret', [0, 0.223, 0]);
  head.addCylinder(0, 0.063, 0, 0.423, 0.497, 0.141, 9, P.oiledSteel);
  for (const a of sides) {
    head.rod([a * 0.223, 0.097, 0.28], [a * 0.223, 0.535, -0.062], 0.084, P.primer);
    head.addBox(a * 0.201, 0.694, 0, 0.157, 0.042, 0.271, P.rustOrangeMatte);
    head.addBox(a * 0.201, 0.58, 0, 0.267, 0.227, 0.413, P.zinc);
    const barrel = part(a === -1 ? 'barrelL' : 'barrelR', [a * 0.201, 0.596, 0.126], 'popTurret');
    barrel.addCylinder(0, 0.09, 0.371, 0.069, 0.107, 0.814, 7, { ...P.oiledSteel, axis: 'z', rot: [-0.24, 0, 0] });
    barrel.addCylinder(0, 0.185, 0.766, 0.093, 0.1, 0.113, 7, { ...P.primer, axis: 'z', rot: [-0.24, 0, 0] });
  }
  return finish();
}

/** A shared family of castings links the field piece to the larger emplacement on sheet 07. */
function casting(m: Scrap) {
  const { P } = m;
  m.addCylinder(0, 0, -0.42, 0.975, 0.82, 0.88, 14, { ...P.rustPlate, axis: 'z' });
  m.addCylinder(0, 0, 0.571, 0.931, 0.975, 1.11, 14, { ...P.rustOrangeMatte, axis: 'z' });
  m.addCylinder(0, 0, 1.41, 0.712, 0.939, 1.71, 14, { ...P.chalkStencil, axis: 'z' });
  m.addCylinder(0, 0, 2.76, 0.6, 0.709, 1.291, 14, { ...P.rustOrangeMatte, axis: 'z' });
  for (const z of [0.1, 2.164, 3.3]) {
    const r = z < 1 ? 1 : z < 3 ? 0.753 : 0.668;
    m.addCylinder(0, 0, z, r, r, z > 3 ? 0.34 : 0.22, 14, { ...P.ochre, axis: 'z' });
  }
  m.addCylinder(0, 0, 3.469, 0.524, 0.523, 0.061, 12, { ...P.dieselEmber, axis: 'z' });
  m.addCylinder(0, 0, 3.51, 0.427, 0.427, 0.057, 12, { ...P.sootIron, axis: 'z' });
  for (let i = 0; i < 8; i++) {
    const a = (turn * i) / 8;
    m.addBox(Math.sin(a) * 0.83, Math.cos(a) * 0.83, 1.279, 0.182, 0.094, 0.939, {
      ...P.dieselEmber,
      rot: [-0.105 * Math.cos(a), 0, -a],
    });
  }
}
function buildArtillery(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'artillery', 2, 2);
  skirt(body, 1.863, 0.611, 8);
  body.addCylinder(0, 0.888, 0, 1.308, 1.332, 0.179, 12, P.corrugatedTin);
  body.hoop(0, 0.984, 0, 1.02, 1.26, 16, P.rustOrangeMatte);
  for (let i = 0; i < 8; i++) {
    const a = (i * turn) / 8;
    body.addBox(Math.sin(a) * 1.41, 0.661, Math.cos(a) * 1.41, 0.924, 0.543, 0.212, {
      ...(i % 2 ? P.zinc : P.rustPlate),
      rot: [-0.349, a, 0],
    });
  }
  body.drum(-1.359, 0.2, -1.373, 0.267);
  body.crate(1.339, 0.2, -1.283, 0.648);
  const head = part('turret', [0, 0.991, 0]);
  head.hull(0, 0.138, -0.71, 1.429, 0.627, 0.862, 0.119, P.rustOrange);
  for (const a of sides) {
    head.rod([a * 0.657, 0.051, 0.766], [a * 0.657, 0.926, -0.03], 0.193, P.zinc);
    head.rod([a * 0.657, 0.051, -0.537], [a * 0.657, 0.926, -0.03], 0.163, P.primer);
    head.addCylinder(a * 0.657, 0.923, 0.04, 0.293, 0.293, 0.319, 9, { ...P.scrapIron, axis: 'x' });
    head.addCylinder(a * 0.812, 0.923, 0.04, 0.151, 0.151, 0.139, 8, { ...P.rustOrange, axis: 'x' });
  }
  head.addBox(0.364, 0.793, -0.826, 0.149, 0.118, 0.169, P.strobeAmber);
  head.exhaust(0.427, 0.748, -0.927, 0.509, 0.09);
  head.flood(-0.432, 0.748, -0.927, 0.49);
  const piece = new Scrap(P);
  casting(piece);
  part('barrel', [0, 0.926, 0.014], 'turret').merge(piece, { scale: 0.569, rot: [-0.613, 0, 0] });
  return finish();
}

function buildSuperweapon(ctx: BuildingBuilderContext, P: RustbornPalette) {
  const { body, part, finish } = workshop(ctx, P, 'superweapon', 5, 4);
  // Open circular pit. Each outer wall slopes independently and terminates in a radial brace.
  body.addCylinder(0, 0.401, 0, 3.224, 3.589, 0.446, 12, P.sootIron);
  const face = (i: number, r: number, y: number): [number, number, number] => [
    r * Math.sin((turn * i) / 12),
    y,
    r * Math.cos((turn * i) / 12),
  ];
  for (let i = 0; i < 12; i++) {
    const j = i + 1,
      a = (i * turn) / 12;
    const outward = face(i + 0.5, 1, 0);
    body.addQuad(
      face(i, 3.611, 0.2),
      face(j, 3.611, 0.2),
      face(j, 3.079, 2.073),
      face(i, 3.079, 2.073),
      i % 3 ? P.corrugatedTin : P.rustPlate,
      outward
    );
    body.addQuad(
      face(i, 3.079, 2.073),
      face(j, 3.079, 2.073),
      face(j, 2.142, 2.073),
      face(i, 2.142, 2.073),
      flat(i % 2 ? P.zinc : P.rustOrangeMatte),
      [0, 1, 0]
    );
    body.addQuad(
      face(i, 2.142, 0.617),
      face(j, 2.142, 0.617),
      face(j, 2.142, 2.073),
      face(i, 2.142, 2.073),
      P.scrapIron,
      face(i + 6.5, 1, 0)
    );
    body.addBox(...face(i, 3.384, 1.158), 0.34, 2.086, 0.421, { ...P.rustPlate, rot: [-0.291, a, 0] });
    body.addCylinder(...face(i + 0.5, 2.219, 2.099), 0.083, 0.094, 0.091, 6, P.scrapIron);
  }
  addHoloRingAssembly(body, 2.137, 12, 0.129, 0.166, P.oiledSteel, 2.106);
  for (const a of sides) {
    body.hull(a * 2.79, 0.2, -2.431, 1.347, 1.94, 1.574, 0.212, P.primer, 0.12);
    body.stack(a * 2.79, 2.14, -2.431, 3.817, 0.16);
    body.exhaust(a * 3.137, 2.14, -2.283, 1.311);
    body.hull(a * 3.127, 0.2, 0.74, 1.369, 1.896, 1.512, 0.211, P.corrugatedTin, 0.08);
    body.jib(a * 3.127, 2.091, 0.74, a * 1.069, 1.241, 1.391);
    for (let i = 0; i < 3; i++)
      body.addPipe(
        [
          [a * 3.172, 1.022, -0.477 - i * 0.346],
          [a * 3.644, 0.981, -0.477 - i * 0.346],
          [a * 3.912, 0.694, -0.477 - i * 0.346],
          [a * 3.912, 0.22, -0.477 - i * 0.346],
        ],
        0.089,
        6,
        P.zinc
      );
    body.addBox(a * 0.819, 0.234, 3.179, 0.132, 0.123, 1.281, P.zinc);
  }
  body.hull(0, 0.226, 3.188, 2.341, 1.706, 1.161, 0.173, P.primer, 0.158);
  body.crate(-3.712, 0.213, 1.691, 0.542);
  body.drum(3.978, 0.2, -1.874, 0.293, P.rustPlate);
  body.drum(4.311, 0.2, -2.496, 0.326, P.corrugatedTin);
  body.grille(0, 0.978, 3.713, 1.543, 1.297, 4, P.corrugatedTin);
  body.stripes(0, 1.768, 3.726, 1.876, 0.194, 7);
  const turret = part('turret', [0, 0.688, 0]);
  turret.addCylinder(0, 0.137, 0, 1.721, 1.819, 0.291, 12, P.scrapIron);
  for (const a of sides) {
    for (const b of sides)
      turret.rod([a * 1.118, 0.14, b * 1.211], [a * 1.118, 2.294, 0], 0.241, b === 1 ? P.primer : P.zinc);
    turret.addCylinder(a * 1.208, 2.257, 0, 0.504, 0.504, 0.522, 10, { ...P.corrugatedTin, axis: 'x' });
  }
  const cradle = part('elevationCradle', [0, 2.261, 0], 'turret');
  cradle.addCylinder(0, 0, 0, 0.373, 0.373, 3.02, 10, { ...P.scrapIron, axis: 'x' });
  for (const a of sides) cradle.addCylinder(a * 1.518, 0, 0, 0.282, 0.282, 0.229, 9, { ...P.rustOrange, axis: 'x' });
  const tube = new Scrap(P);
  casting(tube);
  part('recoilSled', [0, 0.063, 0.141], 'elevationCradle').merge(tube, 0, 0, 0, -0.242);
  const vent = part('heatVents', [0, 2.131, -2.676]);
  for (let i = -2; i <= 2; i++) vent.addBox(i * 0.262, 0, 0.073, 0.205, 0.164, 0.672, P.primer);
  for (let i = 0; i < 4; i++) {
    const bank = part('capBank' + i, face(1.5 + i * 3, 2.631, 2.068));
    bank.addCylinder(0, 0.126, 0, 0.216, 0.262, 0.297, 8, P.scrapIron);
    bank.addCylinder(0, 0.301, 0, 0.147, 0.163, 0.116, 8, P.dieselEmber);
  }
  return finish([
    [-2.79, 3.817, -2.431],
    [2.79, 3.817, -2.431],
  ]);
}

export function buildRustbornDefenses(ctx: BuildingBuilderContext, P: RustbornPalette) {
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
