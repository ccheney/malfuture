/**
 * Ironbloom sheet 08. Keep all aiming, shutter, charge and recoil pivots
 * separate from their unanimated housings. The Catalyst is on sheet 07.
 */
import type { BuildingBuilderContext } from '../primitives.js';
import { Foundry, sides, site, TAU } from './foundry.js';
import type { IronbloomPalette } from './palette.js';

function plinth(b: Foundry) {
  const p = b.p;
  b.turn(0, 0.2, 0, 12, [
    [0, 1.32, p.steel],
    [0.11, 1.31, p.plate],
    [0.43, 1.18, p.iron],
    [0.49, 1.22, p.steel],
    [0.56, 1.16, p.rim],
    [0.56, 0.96, p.plate],
    [0.54, 0, p.seam],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * TAU) / 8;
    b.addBox(1.31 * Math.sin(a), 0.42, 1.31 * Math.cos(a), 0.24, 0.56, 0.28, { ...p.plate, rot: [-0.61, a, 0] });
    b.addBox(1.44 * Math.sin(a), 0.34, 1.44 * Math.cos(a), 0.15, 0.12, 0.19, { ...p.iron, rot: [0, a, 0] });
  }
}

// Open octagonal ends keep the silhouettes readable at the strategy camera.
function tube(b: Foundry, x: number, y: number, z: number, r: number, len: number) {
  const p = b.p;
  const barrel = new Foundry(p);
  barrel.turn(0, 0, 0, 8, [
    [0, 1.24 * r, p.steel],
    [len * 0.23, 1.35 * r, p.iron],
    [len * 0.26, 1.38 * r, p.plate],
    [len * 0.32, 1.36 * r, p.bronze],
    [len * 0.36, 0.9 * r, p.seam],
    [len * 0.83, 0.77 * r, p.plate],
    [len * 0.86, 0.84 * r, p.steel],
    [len, 0.84 * r, p.iron],
    [len, 0.57 * r, p.rim],
    [len * 0.93, 0.54 * r, p.seam],
    [len * 0.93, 0, p.black],
  ]);
  b.merge(barrel, x, y, z, Math.PI / 2);
}

function turret(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'turret', 2, 2);
  plinth(b);
  const head = part('turret', [0, 0.74, 0]);
  head.addPrism(0, 0.09, 0, 10, 0.85, 0.96, 0.19, p.iron);
  head.shell(0, 0.23, -0.24, 1.16, 0.68, 0.98, p.steel, 0.12, 0.16);
  head.shell(0, 0.84, -0.29, 1.39, 0.58, 1.34, p.iron, 0.21, 0.11, p.plate);
  head.grille(0, 1.42, -0.44, 0.71, 0.41);
  head.addBox(0, 1.11, -0.79, 0.71, 0.19, 0.068, p.steel);
  head.addBox(0, 1.11, -0.831, 0.44, 0.061, 0.049, p.running);
  head.addBox(0, 1.35, 0.32, 0.87, 0.13, 0.23, p.red);
  for (const s of sides) {
    head.addBox(0.7 * s, 1.02, 0.15, 0.21, 1.1, 0.93, { ...p.plate, rot: [-0.39, 0, 0] });
    head.addPrism(s * 0.8, 0.98, 0.16, 8, 0.24, 0.24, 0.15, { ...p.iron, axis: 'x' });
    head.addPrism(s * 0.9, 0.98, 0.16, 6, 0.12, 0.12, 0.08, { ...p.gold, axis: 'x' });
    const barrel = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.28, 1.1, 0.35], 'turret');
    tube(barrel, 0, 0, 0, 0.14, 1.58);
  }
  const drum = part('ammoDrum', [0.67, 0.92, -0.5], 'turret');
  drum.addPrism(0, 0, 0, 10, 0.39, 0.39, 0.58, { ...p.steel, axis: 'z' });
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    drum.addPrism(Math.cos(a) * 0.36, Math.sin(a) * 0.36, 0, 5, 0.074, 0.074, 0.52, { ...p.brass, axis: 'z' });
  }
  return finish();
}

function sam(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'sam', 2, 2);
  plinth(b);
  const head = part('turret', [0, 0.74, 0]);
  head.addPrism(0, 0.16, 0, 8, 0.79, 0.93, 0.32, p.plate);
  for (const s of sides) head.shell(s * 0.49, 0.32, 0, 0.43, 0.93, 1.1, p.iron, 0.13, 0.12);
  head.addPrism(0, 1.17, 0, 8, 0.29, 0.29, 1.71, { ...p.bronze, axis: 'x' });
  const pod = part('launcherPod', [0, 1.23, 0], 'turret');
  for (const s of sides) {
    const x = s * 0.73;
    pod.shell(x, -0.54, 0, 1.24, 1.08, 2.06, p.plate, 0.1);
    for (const z of [-0.61, 0.64]) {
      pod.addBox(x, 0, z, 1.3, 1.14, 0.14, p.bronze);
      pod.addBox(x, 0.586, z, 1.13, 0.062, 0.16, p.gold);
    }
    pod.addBox(x, 0, 1.05, 1.22, 1.08, 0.1, p.iron);
    pod.addBox(x, 0.56, 0, 0.84, 0.06, 0.58, p.red);
    pod.grille(x, 0.59, 0, 0.47, 0.33);
    pod.addBox(x, 0, -1.04, 0.96, 0.84, 0.067, p.iron);
    for (const k of sides) {
      pod.addBox(x, 0.28 * k, -1.086, 0.72, 0.083, 0.05, p.seam);
      pod.addBox(x, 0.28 * k, -1.116, 0.46, 0.047, 0.024, p.pilot);
    }
    for (const k of sides)
      for (const j of sides)
        pod.addPrism(x + 0.291 * k, 0.251 * j, 1.12, 8, 0.232, 0.232, 0.08, { ...p.black, axis: 'z' });
  }
  for (let i = 0; i < 4; i++) {
    const x = i % 2 === 0 ? -0.291 : 0.291,
      y = i < 2 ? 0.251 : -0.251;
    const cell = part('missile' + i, [x, y, 1.17], 'launcherPod');
    for (const s of sides) {
      cell.addPrism(s * 0.73, 0, 0, 8, 0.145, 0.158, 0.11, { ...p.rim, axis: 'z' });
      cell.addPrism(s * 0.73, 0, 0.14, 8, 0.027, 0.139, 0.23, { ...p.red, axis: 'z' });
    }
  }
  return finish();
}

function hive(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'hive', 2, 2);
  b.shell(0, 0.2, 0, 2.59, 1.22, 2.59, p.seam, 0.43);
  b.shell(0, 1.43, 0, 2.84, 0.42, 2.84, p.iron, 0.56, 0.32, p.plate);
  b.shell(0, 1.84, 0, 2.16, 0.26, 2.16, p.plate, 0.42, 0.14, p.iron);
  for (let i = 0; i < 4; i++) {
    const bay = new Foundry(p);
    bay.shell(0.99, 0.2, 0.99, 0.68, 1.37, 0.68, p.plate, 0.13, 0.092);
    bay.addBox(1.12, 1.24, 1.12, 0.53, 0.19, 0.39, { ...p.red, rot: [0, 0.79, 0] });
    for (const y of [0.39, 0.76, 1.13]) {
      bay.addBox(0, y, 1.36, 1.46, 0.065, 0.39, p.iron);
      bay.addBox(0, y + 0.12, 1.39, 0.79, 0.12, 0.23, p.bronze);
      bay.panel(0, y + 0.12, 1.51, 0.23, 0.071, p.lava);
    }
    if (i !== 0) bay.addBox(0, 1.39, 1.55, 1.52, 0.089, 0.73, { ...p.plate, rot: [-0.18, 0, 0] });
    b.merge(bay, 0, 0, 0, 0, (i * Math.PI) / 2);
  }
  part('cellHatches', [0, 1.441, 1.245]).addBox(0, -0.32, 0.22, 1.45, 0.78, 0.083, { ...p.plate, rot: [-0.37, 0, 0] });
  b.addPrism(0, 2.11, 0, 8, 0.52, 0.63, 0.2, p.plate);
  const hub = part('reserveCore', [0, 2.29, 0]);
  hub.addPrism(0, 0, 0, 8, 0.29, 0.43, 0.21, p.iron);
  for (const s of sides) hub.addBox(0.31 * s, 0.07, 0, 0.13, 0.14, 0.27, p.gold);
  for (const x of [-0.53, 0.33, 0.56]) b.addPrism(x, 2.44, -0.48, 5, 0.018, 0.048, x < 0 ? 1.26 : 0.91, p.plate);
  part('beacon', [-0.53, 3.07, -0.48]).addBox(0, 0, 0, 0.119, 0.134, 0.119, p.pilot);
  return finish();
}

function emp(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'emptower', 2, 2);
  plinth(b);
  b.turn(0, 0.74, 0, 10, [
    [0, 0.92, p.plate],
    [0.26, 0.82, p.bronze],
    [0.33, 0.85, p.steel],
    [0.49, 0.61, p.plate],
    [0.61, 0.6, p.red],
    [0.71, 0.38, p.iron],
    [2.98, 0.32, p.copper],
    [3.06, 0.42, p.steel],
    [3.19, 0.37, p.plate],
    [3.26, 0.22, p.iron],
    [3.27, 0, p.plate],
  ]);
  for (let i = 0; i < 4; i++) {
    const unit = new Foundry(p);
    unit.addPrism(0, 0.68, 1.28, 8, 0.116, 0.16, 0.93, p.bronze);
    for (let j = 0; j < 4; j++) unit.addPrism(0, 0.58 + j * 0.153, 1.28, 6, 0.19, 0.2, 0.094, p.rust);
    unit.pipe(
      [
        [0, 1.09, 1.28],
        [0, 1.41, 1.28],
        [0, 1.62, 1.18],
        [0, 1.88, 0.78],
        [0, 3.33, 0.78],
        [0, 3.62, 0.68],
        [0, 3.95, 0.79],
      ],
      0.049,
      p.brass
    );
    unit.addPrism(0, 3.99, 0.79, 6, 0.079, 0.116, 0.141, p.hot);
    b.merge(unit, 0, 0, 0, 0, (i * Math.PI) / 2 + 0.45);
  }
  const coil = part('spire', [0, 1.44, 0]);
  // Continuous helix, no embedded internal discs.
  const points: [number, number, number][] = [];
  for (let i = 0; i <= 112; i++) {
    const a = (i * TAU) / 12;
    points.push([0.429 * Math.cos(a), i * 0.017, 0.429 * Math.sin(a)]);
  }
  coil.addPipe(points, 0.067, 5, p.copper);
  for (const s of sides) {
    const ring = part(s < 0 ? 'chargeRing1' : 'chargeRing2', [0, 2.74 + s * 0.54, 0]);
    for (const t of sides) ring.hoop(0, t * 0.177, 0, 0.79, 0.103, 0.111, t === s ? p.brass : p.gold);
    ring.addBox(0, 0, 0.79, 0.129, 0.47, 0.127, p.hot);
  }
  b.addPrism(0, 4.14, 0, 8, 0.064, 0.113, 0.45, p.brass);
  const tip = part('crystal', [0, 4.39, 0]);
  tip.turn(0, 0, 0, 8, [
    [-0.39, 0.062, p.copper],
    [-0.12, 0.071, p.brass],
    [-0.06, 0.157, p.lava],
    [0.061, 0.161, p.hot],
    [0.152, 0.06, p.hot],
    [0.153, 0, p.hot],
  ]);
  return finish();
}

function obelisk(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'obelisk', 2, 2);
  b.turn(0, 0.2, 0, 8, [
    [0, 1.31, p.steel],
    [0.72, 1.1, p.iron],
    [1.01, 0.82, p.plate],
    [1.18, 0.79, p.steel],
    [2.92, 0.52, p.plate],
    [3.13, 0.78, p.bronze],
    [3.31, 0.83, p.brass],
    [3.31, 0, p.steel],
  ]);
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const face = new Foundry(p);
    face.shell(0, 0.2, 1.13, 0.79, 0.86, 0.79, p.iron, 0.106, 0.119);
    face.window(0, 0.62, 1.48, 0.23, 0.36, 1, p.hot);
    face.addBox(0, 2.53, 0.592, 0.16, 1.26, 0.123, { ...p.blue, rot: [-0.156, 0, 0] });
    face.addBox(0, 2.82, 0.56, 0.087, 0.55, 0.119, { ...p.arc, rot: [-0.156, 0, 0] });
    for (const s of sides) {
      face.pipe(
        [
          [s * 0.51, 0.2, 1.14],
          [s * 0.51, 1.05, 1.14],
          [s * 0.36, 1.41, 0.76],
          [s * 0.27, 2.08, 0.54],
        ],
        0.075,
        p.copper
      );
      face.addPrism(0.51 * s, 0.71, 1.14, 6, 0.11, 0.135, 0.32, p.plate);
    }
    b.merge(face, 0, 0, 0, 0, a);
    const jaw = new Foundry(p);
    jaw.addBox(0, 0.29, 0, 0.39, 0.83, 0.213, { ...p.bronze, rot: [0.19, 0, 0] });
    jaw.addBox(0, 0.873, 0.077, 0.28, 0.58, 0.181, { ...p.brass, rot: [-0.19, 0, 0] });
    jaw.addPrism(0, 1.267, 0.014, 4, 0.043, 0.177, 0.29, { ...p.gold, topOffsetZ: -0.091 });
    jaw.addBox(0, 0.33, 0.139, 0.129, 0.41, 0.071, p.red);
    const x = -Math.sin(a),
      z = Math.cos(a);
    part('focusPetal' + i, [x * 0.71, 3.43, z * 0.71]).merge(jaw, 0, 0, 0, 0, -a);
  }
  const core = part('crystal', [0, 4.04, 0]);
  core.turn(0, 0, 0, 6, [
    [-0.67, 0, p.blue],
    [-0.45, 0.31, p.blue],
    [0.29, 0.33, p.arc],
    [0.72, 0, p.blue],
  ]);
  return finish();
}

function artillery(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'artillery', 2, 2);
  b.turn(0, 0.2, 0, 8, [
    [0, 1.62, p.steel],
    [0.37, 1.56, p.iron],
    [0.53, 1.41, p.plate],
    [0.61, 1.39, p.red],
    [0.61, 1.14, p.iron],
    [0.46, 1.08, p.steel],
    [0.46, 0, p.black],
  ]);
  for (const s of sides)
    for (const k of sides) {
      b.shell(1.17 * s, 0.2, k * 1.17, 0.62, 0.61, 0.71, p.plate, 0.068, 0.111);
      b.addBox(1.17 * s, 0.79, 1.17 * k, 0.26, 0.101, 0.29, p.bronze);
    }
  b.caution(0, 0.21, 1.58, 1.39, 0.14, 6);
  const head = part('turret', [0, 0.68, 0]);
  head.addPrism(0, 0.21, 0, 8, 0.88, 1.06, 0.4, p.plate);
  head.shell(0, 0.43, -0.71, 1.44, 0.92, 0.75, p.iron, 0.11, 0.14);
  head.grille(0, 1.35, -0.71, 0.85, 0.32);
  for (const s of sides) {
    head.shell(0.67 * s, 0.39, 0, 0.47, 1.09, 1.19, p.iron, 0.1, 0.081);
    head.addBox(0.71 * s, 1.12, 0.42, 0.54, 1.19, 0.37, { ...p.plate, rot: [-0.36, 0, 0] });
    head.addPrism(0.8 * s, 1.35, 0, 8, 0.33, 0.33, 0.32, { ...p.bronze, axis: 'x' });
    head.addPrism(0.978 * s, 1.35, 0, 8, 0.21, 0.21, 0.097, { ...p.steel, axis: 'x' });
    head.addBox(0.7 * s, 1.56, 0.32, 0.59, 0.22, 0.23, { ...p.red, rot: [-0.36, 0, 0] });
  }
  const assembly = new Foundry(p);
  assembly.shell(0, -0.34, -0.22, 0.92, 0.69, 1.08, p.steel, 0.11);
  tube(assembly, 0, 0, 0.27, 0.33, 2.31);
  assembly.addPrism(0, -0.27, 0.78, 8, 0.103, 0.16, 1.22, { ...p.brass, axis: 'z' });
  assembly.addBox(0, 0, 2.52, 0.66, 0.54, 0.38, p.plate);
  assembly.addPrism(0, 0, 2.7, 8, 0.207, 0.23, 0.064, { ...p.seam, axis: 'z' });
  for (const s of sides) assembly.addBox(s * 0.33, 0, 2.52, 0.017, 0.184, 0.26, p.black);
  part('barrel', [0, 1.35, 0], 'turret').merge(assembly, 0, 0, 0, -0.67);
  return finish();
}

function aegis(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'aegis_dome', 3, 3);
  b.turn(0, 0.2, 0, 12, [
    [0, 2.17, p.steel],
    [0.17, 2.2, p.plate],
    [0.44, 2.11, p.iron],
    [0.56, 2.16, p.red],
    [0.69, 2.09, p.plate],
    [0.71, 1.97, p.steel],
    [0.74, 0, p.iron],
  ]);
  // Amber glass over a dark meridian cage.
  const glass = { ...p.brass, emissive: 0.31 };
  const rings = [
    [0.89, 2.03],
    [1.6, 1.91],
    [2.22, 1.5],
    [2.68, 0.93],
    [2.87, 0.41],
  ];
  b.turn(0, 0, 0, 12, [
    [0.89, 2.03, p.iron],
    [1.6, 1.91, glass],
    [2.22, 1.5, glass],
    [2.68, 0.93, glass],
    [2.87, 0.41, glass],
    [2.87, 0, p.bronze],
  ]);
  for (const [y, r] of rings) b.hoop(0, y, 0, r, 0.1, 0.091, p.iron);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * TAU) / 12,
      x = Math.sin(a),
      z = Math.cos(a);
    for (let k = 0; k < 4; k++) {
      const [y, r] = rings[k],
        [ny, nr] = rings[k + 1];
      b.line([x * r, y, z * r], [x * nr, ny, z * nr], 0.078, p.steel);
    }
    if (i % 3 === 0) {
      b.addPrism(2.36 * x, 0.47, 2.36 * z, 8, 0.2, 0.25, 0.53, p.iron);
      const conduit = part('projectorPylon' + Math.floor(i / 3), [x * 2.36, 0.32, z * 2.36]);
      conduit.pipe(
        [
          [0, 0.08, 0],
          [0, 1.02, 0],
          [-0.18 * x, 1.21, -0.18 * z],
          [-0.53 * x, 1.21, -0.53 * z],
        ],
        0.113,
        p.hot
      );
      conduit.addPrism(0, 0.35, 0, 8, 0.156, 0.175, 0.18, p.bronze);
    }
  }
  b.door(0, 0.2, 2.1, 0.89, 0.89);
  for (const s of sides) b.feed(s * 1.4, 1.04, 2.04, 0.83);
  b.addPrism(0, 2.94, 0, 8, 0.36, 0.47, 0.19, p.iron);
  const hub = part('shieldCore', [0, 3.06, 0]);
  hub.addPrism(0, 0.11, 0, 8, 0.12, 0.21, 0.64, p.bronze);
  const dish = new Foundry(p);
  dish.turn(0, 0, 0, 12, [
    [0, 0.14, p.plate],
    [0.22, 0.53, p.iron],
    [0.29, 0.52, p.rim],
    [0.1, 0.14, p.plate],
    [0.1, 0, p.steel],
  ]);
  dish.addPrism(0, 0.34, 0, 6, 0.024, 0.064, 0.44, p.rim);
  dish.addPrism(0, 0.56, 0, 6, 0.065, 0.092, 0.1, p.hot);
  hub.merge(dish, 0, 0.41, 0, 0.97);
  return finish();
}

function sleeper(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'sleeper', 1, 1, false);
  b.shell(0, 0.2, 0, 1.46, 0.054, 1.57, p.iron, 0.083, 0, p.seam);
  b.paint(0, 0.266, 0, 1.24, 1.36, p.black);
  for (const side of sides) {
    b.addBox(0.48 * side, 0.29, 0, 0.12, 0.083, 1.16, p.iron);
    b.addBox(0.52 * side, 0.32, -0.63, 0.23, 0.12, 0.16, p.bronze);
  }
  const lid = part('camouflageLid', [0, 0.31, -0.68]);
  lid.addBox(0, 0, 0.68, 1.31, 0.092, 1.4, p.iron);
  lid.paint(0, 0.052, 0.68, 1.16, 1.26, p.bronze);
  for (let i = 0; i < 6; i++) {
    lid.paint(
      i % 2 === 0 ? -0.36 : 0.17,
      0.06,
      0.18 + i * 0.188,
      0.32,
      0.19,
      i % 3 === 0 ? p.plate : p.steel,
      ((i % 3) - 1) * 0.14
    );
  }
  lid.addBox(0, -0.069, 0.69, 1.15, 0.082, 1.24, p.steel);
  for (const s of sides) lid.addBox(0, -0.117, 0.69, 1.39, 0.041, 0.072, { ...p.iron, rot: [0, 0.84 * s, 0] });
  const head = part('popTurret', [0, 0.27, 0.11]);
  head.addPrism(0, 0.18, 0, 8, 0.32, 0.44, 0.36, p.iron);
  head.shell(0, 0.28, -0.07, 0.78, 0.32, 0.56, p.plate, 0.1, 0.04);
  head.addBox(0, 0.62, 0, 0.12, 0.11, 0.24, p.red);
  for (const s of sides) {
    const tip = part(s < 0 ? 'barrelL' : 'barrelR', [0.19 * s, 0.53, 0.18], 'popTurret');
    tube(tip, 0, 0, 0, 0.096, 0.59);
  }
  return finish();
}

function catalyst(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'superweapon', 5, 4);
  b.shell(0, 0.2, 0, 6.83, 1.54, 6.02, p.iron, 1.08, 0.32, p.plate);
  b.shell(0, 1.74, 0, 6.41, 0.22, 5.61, p.steel, 0.94, 0, p.plate);
  b.door(0, 0.2, 2.97, 1.49, 1.22);
  b.rail(0, 1.96, 2.68, 4.26);
  for (const s of sides) {
    b.rail(s * 3.04, 1.96, 0, 3.34, true);
    b.addBox(s * 1.36, 0.98, 2.9, 0.54, 1.66, 0.61, { ...p.rim, rot: [-0.37, 0, 0] });
    b.feed(s * 2.08, 1.04, 3.21, 0.54);
    b.feed(s * 1.78, 1.26, 3.29, 0.57, p.plate);
    const x = s * 3.56;
    b.turn(x, 0.2, 1.97, 10, [
      [0, 0.79, p.iron],
      [0.21, 0.82, p.steel],
      [0.29, 0.75, p.red],
      [1.94, 0.75, p.plate],
      [2.18, 0.77, p.red],
      [2.44, 0.38, p.plate],
      [2.51, 0.27, p.steel],
      [2.51, 0, p.iron],
    ]);
    b.pipe(
      [
        [x, 2.66, 1.97],
        [x, 2.93, 1.97],
        [x * 0.92, 3.16, 1.97],
        [x * 0.74, 3.16, 1.97],
        [x * 0.69, 2.98, 1.97],
        [x * 0.69, 1.96, 1.97],
      ],
      0.13,
      p.iron
    );
    b.feed(x, 1.34, 2.95, 0.44, p.lava);
  }
  for (let i = 0; i < 4; i++) {
    const z = -2.43 + i * 0.87;
    b.shell(-3.61, 0.2, z, 1.52, 1.54, 0.62, p.steel, 0.096, 0.06, p.iron);
    b.pipe(
      [
        [-4.22, 1.75, z],
        [-4.22, 1.08, z],
        [-4.1, 0.83, z],
        [-3.28, 0.83, z],
      ],
      0.077,
      p.copper
    );
    const cap = part('capBank' + i, [-3.61, 1.77, z]);
    cap.addPrism(0, 0.19, 0, 8, 0.274, 0.274, 1.19, { ...p.lava, axis: 'x' });
    for (const s of sides) cap.addPrism(0.62 * s, 0.19, 0, 8, 0.34, 0.34, 0.18, { ...p.plate, axis: 'x' });
    for (let k = 0; k < 5; k++)
      cap.addPrism(k * 0.209 - 0.418, 0.19, 0, 8, 0.313, 0.313, 0.067, { ...p.bronze, axis: 'x' });
  }
  b.hall(3.49, 0.2, -0.99, 1.74, 1.47, 3.02, p.plate, 0.27);
  for (const z of [-1.68, -0.38]) b.grille(3.49, 1.67, z, 1.01, 0.91);
  const head = part('turret', [0, 1.96, 0]);
  head.turn(0, 0, 0, 12, [
    [0, 1.97, p.steel],
    [0.19, 1.85, p.iron],
    [0.31, 1.78, p.bronze],
    [0.39, 1.61, p.plate],
    [0.39, 0, p.iron],
  ]);
  for (const s of sides) {
    head.shell(s * 1.04, 0.39, 0, 0.57, 1.58, 2.06, p.plate, 0.12, 0.19);
    head.addBox(s * 1.04, 1.11, 0.54, 0.39, 1.59, 0.58, { ...p.iron, rot: [-0.47, 0, 0] });
    head.addPrism(s * 1.03, 1.84, 0, 10, 0.51, 0.51, 0.54, { ...p.bronze, axis: 'x' });
    head.addPrism(s * 1.34, 1.84, 0, 10, 0.35, 0.35, 0.21, { ...p.iron, axis: 'x' });
    head.addPrism(s * 1.47, 1.84, 0, 8, 0.19, 0.19, 0.12, { ...p.plate, axis: 'x' });
  }
  const cradle = part('elevationCradle', [0, 1.84, 0], 'turret');
  cradle.addPrism(0, 0, -0.19, 12, 0.71, 0.81, 1.61, { ...p.iron, axis: 'z' });
  cradle.addPrism(0, 0, 0.58, 12, 0.76, 0.76, 0.27, { ...p.bronze, axis: 'z' });
  for (const s of sides) {
    cradle.addPrism(0.52 * s, 0.52, 0.12, 8, 0.166, 0.25, 2.14, { ...p.brass, axis: 'z' });
    cradle.addPrism(0.52 * s, 0.52, 1.17, 8, 0.11, 0.11, 0.17, { ...p.hot, axis: 'z' });
  }
  const slide = part('recoilSled', [0, 0, 0.39], 'elevationCradle');
  tube(slide, 0, 0, -0.33, 0.481, 3.65);
  slide.addPrism(0, 0, 1.46, 12, 0.44, 0.46, 0.14, { ...p.red, axis: 'z' });
  const vents = part('heatVents', [0, 0.54, -1.39], 'turret');
  for (let i = 0; i < 5; i++)
    vents.addBox(i * 0.26 - 0.52, 0, 0.33, 0.21, 0.13, 0.71, { ...p.plate, rot: [-0.18, 0, 0] });
  return finish();
}

export function buildIronbloomDefenseBuildings(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  return {
    turret: turret(ctx, p),
    sam: sam(ctx, p),
    hive: hive(ctx, p),
    artillery: artillery(ctx, p),
    emptower: emp(ctx, p),
    obelisk: obelisk(ctx, p),
    aegis_dome: aegis(ctx, p),
    sleeper: sleeper(ctx, p),
    superweapon: catalyst(ctx, p),
  };
}
