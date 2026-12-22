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
    [0, 1.36, p.steel],
    [0.16, 1.34, p.steel],
    [0.38, 1.18, p.iron],
    [0.42, 1.28, p.steel],
    [0.5, 1.28, p.chalk],
    [0.58, 1.08, p.red],
    [0.54, 0, p.seam],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * TAU) / 8;
    b.addBox(1.34 * Math.sin(a), 0.42, 1.34 * Math.cos(a), 0.26, 0.6, 0.3, {
      ...(i % 2 ? p.gold : p.steel),
      rot: [-0.5, a, 0],
    });
    b.addBox(1.44 * Math.sin(a), 0.34, 1.44 * Math.cos(a), 0.15, 0.12, 0.19, { ...p.iron, rot: [0, a, 0] });
  }
}

// Open octagonal ends keep the silhouettes readable at the strategy camera.
function tube(b: Foundry, x: number, y: number, z: number, r: number, len: number) {
  const p = b.p;
  const barrel = new Foundry(p);
  barrel.turn(0, 0, 0, 8, [
    [0, 1.24 * r, p.steel],
    [len * 0.24, 1.38 * r, p.red],
    [len * 0.27, 1.5 * r, p.steel],
    [len * 0.34, 1.5 * r, p.gold],
    [len * 0.36, 0.96 * r, p.seam],
    [len * 0.78, 0.8 * r, p.plate],
    [len * 0.8, 1.16 * r, p.steel],
    [len, 1.16 * r, p.red],
    [len, 0.62 * r, p.chalk],
    [len * 0.93, 0.54 * r, p.seam],
    [len * 0.93, 0, p.black],
  ]);
  b.merge(barrel, x, y, z, Math.PI / 2);
}

function turret(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'turret', 2, 2);
  plinth(b);
  const head = part('turret', [0, 0.74, 0]);
  head.addPrism(0, 0.09, 0, 10, 0.85, 0.96, 0.19, p.steel);
  head.shell(0, 0.18, -0.2, 1.16, 0.56, 1.1, p.steel, 0.12, 0.1);
  // Wedge housing: a long glacis over the breeches, slab cheeks and a raised counterweight.
  head.profile(
    -0.56,
    0.56,
    [
      [-1.0, 0.8],
      [0.44, 0.72],
      [0.62, 0.9],
      [0.16, 1.56],
      [-0.72, 1.56],
      [-1.06, 1.3],
    ],
    [p.steel, p.steel, p.red, p.red, p.gold, p.steel],
    p.iron,
    0.08
  );
  head.cog(0, 1.56, -0.3, 0.3);
  head.addBox(0, 1.06, -1.06, 0.7, 0.2, 0.08, p.running);
  for (const s of sides) {
    head.profile(
      s * 0.58,
      s * 0.86,
      [
        [-0.6, 0.42],
        [0.34, 0.42],
        [0.86, 0.86],
        [0.5, 1.62],
        [-0.1, 1.74],
        [-0.6, 1.1],
      ],
      [p.steel, p.steel, p.chalk, p.red, p.red, p.steel],
      p.red,
      0.05
    );
    head.addPrism(s * 0.88, 0.98, 0.16, 8, 0.24, 0.24, 0.1, { ...p.steel, axis: 'x' });
    head.addPrism(s * 0.95, 0.98, 0.16, 6, 0.13, 0.13, 0.08, { ...p.gold, axis: 'x' });
    const barrel = part(s < 0 ? 'barrelL' : 'barrelR', [s * 0.28, 1.1, 0.35], 'turret');
    tube(barrel, 0, 0, 0, 0.19, 1.72);
  }
  const drum = part('ammoDrum', [0.67, 0.92, -0.86], 'turret');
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
  for (const s of sides) head.shell(s * 0.49, 0.32, 0, 0.43, 0.93, 1.1, p.steel, 0.13, 0.12);
  head.addPrism(0, 1.17, 0, 8, 0.29, 0.29, 1.71, { ...p.bronze, axis: 'x' });
  const pod = part('launcherPod', [0, 1.23, 0], 'turret');
  for (const s of sides) {
    const x = s * 0.73;
    pod.section(
      -1.03,
      1.03,
      [
        [x - 0.6, -0.44],
        [x - 0.46, -0.56],
        [x + 0.46, -0.56],
        [x + 0.6, -0.44],
        [x + 0.6, 0.36],
        [x + 0.4, 0.56],
        [x - 0.4, 0.56],
        [x - 0.6, 0.36],
      ],
      [p.steel, p.steel, p.steel, p.iron, p.red, p.red, p.red, p.iron],
      p.steel
    );
    for (const z of [-0.61, 0.64]) {
      pod.section(
        z - 0.09,
        z + 0.09,
        [
          [x - 0.65, -0.5],
          [x + 0.65, -0.5],
          [x + 0.65, 0.39],
          [x + 0.43, 0.62],
          [x - 0.43, 0.62],
          [x - 0.65, 0.39],
        ],
        p.gold,
        p.brass
      );
    }
    pod.addBeveledBox(x, -0.02, 1.05, 1.18, 1.06, 0.12, 0.04, p.chalk);
    pod.cog(x, 0.57, 0, 0.3);
    pod.addBox(x, 0, -1.04, 0.96, 0.84, 0.067, p.iron);
    for (const k of sides) {
      pod.addBox(x, 0.28 * k, -1.086, 0.72, 0.083, 0.05, p.seam);
      pod.addBox(x, 0.28 * k, -1.116, 0.46, 0.047, 0.024, p.pilot);
    }
    for (const k of sides)
      for (const j of sides)
        pod.addPrism(x + 0.291 * k, 0.251 * j, 1.12, 8, 0.232, 0.232, 0.08, { ...p.seam, axis: 'z' });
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
  // Hex-Cell Launch Citadel: six honeycomb silos shoulder a taller queen cell.
  b.courses(
    0,
    0.2,
    0,
    2.9,
    2.9,
    0.62,
    [
      [0, 0.04, p.steel],
      [0.26, 0, p.steel],
      [0.72, -0.14, p.iron],
      [0.76, -0.02, p.steel],
      [0.88, -0.02, p.gold],
    ],
    p.steel
  );
  const cell = (x: number, z: number, y: number, h: number, r: number) =>
    b.turn(
      x,
      y,
      z,
      6,
      [
        [0, r, p.steel],
        [h * 0.5, r * 0.94, p.iron],
        [h * 0.54, r * 1.02, p.steel],
        [h * 0.88, r * 1.02, p.red],
        [h, r * 0.92, p.chalk],
        [h, r * 0.72, p.chalk],
        [h * 0.8, r * 0.62, p.seam],
        [h * 0.8, 0, p.hot],
      ],
      0
    );
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * TAU) / 6;
    cell(Math.cos(a) * 1.02, Math.sin(a) * 1.02, 0.96, i % 2 ? 0.92 : 0.74, 0.55);
  }
  cell(0, 0, 0.96, 1.36, 0.6);
  for (let i = 0; i < 4; i++) {
    const bay = new Foundry(p);
    bay.shell(1.2, 0.2, 1.2, 0.5, 0.94, 0.5, p.steel, 0.13, 0.08, p.gold);
    for (const s of sides) bay.panel(s * 0.62, 0.62, 1.42, 0.4, 0.2, p.lava);
    b.merge(bay, 0, 0, 0, 0, (i * Math.PI) / 2);
  }
  b.caution(0, 0.2, 1.62, 1.2, 0.2, 5);
  // Front launch flap, hinged on its upper edge.
  const flap = part('cellHatches', [0, 1.02, 1.36]);
  flap.addBeveledBox(0, -0.3, 0.12, 0.76, 0.62, 0.1, 0.04, p.red);
  flap.addBox(0, -0.3, 0.18, 0.5, 0.09, 0.03, p.hot);
  const hub = part('reserveCore', [0, 2.29, 0]);
  hub.turn(0, 0, 0, 6, [
    [-0.22, 0.34, p.hot],
    [0.06, 0.4, p.hot],
    [0.12, 0.3, p.gold],
    [0.26, 0.14, p.gold],
    [0.26, 0, p.gold],
  ]);
  b.addPrism(-1.22, 1.72, -1.22, 5, 0.026, 0.06, 1.2, p.plate);
  part('beacon', [-1.22, 2.36, -1.22]).addBox(0, 0, 0, 0.14, 0.15, 0.14, p.pilot);
  return finish();
}

function emp(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'emptower', 2, 2);
  plinth(b);
  b.turn(0, 0.74, 0, 10, [
    [0, 0.96, p.steel],
    [0.3, 0.9, p.red],
    [0.36, 0.96, p.chalk],
    [0.56, 0.62, p.red],
    [0.61, 0.56, p.steel],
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
    [0, 1.36, p.steel],
    [0.2, 1.3, p.steel],
    [0.66, 1.1, p.iron],
    [0.7, 1.2, p.chalk],
    [1.06, 0.84, p.red],
    [1.18, 0.79, p.steel],
    [2.86, 0.52, p.red],
    [2.92, 0.62, p.steel],
    [3.13, 0.82, p.gold],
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
    [0.32, 1.54, p.iron],
    [0.36, 1.62, p.steel],
    [0.46, 1.62, p.chalk],
    [0.61, 1.42, p.red],
    [0.61, 1.14, p.red],
    [0.46, 1.08, p.steel],
    [0.46, 0, p.black],
  ]);
  for (const s of sides)
    for (const k of sides) {
      b.shell(1.17 * s, 0.2, k * 1.17, 0.62, 0.61, 0.71, p.plate, 0.068, 0.111);
      b.addBox(1.17 * s, 0.82, 1.17 * k, 0.34, 0.14, 0.4, p.gold);
    }
  b.caution(0, 0.21, 1.58, 1.39, 0.14, 6);
  const head = part('turret', [0, 0.68, 0]);
  head.addPrism(0, 0.21, 0, 8, 0.88, 1.06, 0.4, p.plate);
  head.shell(0, 0.43, -0.71, 1.44, 0.92, 0.75, p.red, 0.11, 0.14);
  head.grille(0, 1.35, -0.71, 0.85, 0.32);
  for (const s of sides) {
    head.profile(
      s * 0.46,
      s * 0.94,
      [
        [-0.62, 0.4],
        [0.74, 0.4],
        [0.92, 0.66],
        [0.42, 1.72],
        [-0.16, 1.86],
        [-0.62, 1.2],
      ],
      [p.steel, p.steel, p.red, p.gold, p.red, p.steel],
      p.red,
      0.06
    );
    head.addPrism(0.84 * s, 1.35, 0, 8, 0.33, 0.33, 0.32, { ...p.steel, axis: 'x' });
    head.addPrism(1.02 * s, 1.35, 0, 8, 0.2, 0.2, 0.1, { ...p.gold, axis: 'x' });
  }
  const assembly = new Foundry(p);
  assembly.shell(0, -0.34, -0.22, 0.92, 0.69, 1.08, p.steel, 0.11);
  tube(assembly, 0, 0, 0.27, 0.36, 2.4);
  assembly.addPrism(0, -0.27, 0.78, 8, 0.103, 0.16, 1.22, { ...p.brass, axis: 'z' });
  part('barrel', [0, 1.35, 0], 'turret').merge(assembly, 0, 0, 0, -0.67);
  return finish();
}

function aegis(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'aegis_dome', 3, 3);
  b.turn(0, 0.2, 0, 12, [
    [0, 2.17, p.steel],
    [0.17, 2.2, p.steel],
    [0.4, 2.08, p.iron],
    [0.5, 2.2, p.chalk],
    [0.69, 2.06, p.red],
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
  b.courses(
    0,
    0.2,
    0,
    6.6,
    5.8,
    1.0,
    [
      [0, 0.1, p.steel],
      [0.3, 0.04, p.steel],
      [1.1, -0.1, p.iron],
      [1.14, 0.06, p.steel],
      [1.3, 0.06, p.chalk],
      [1.76, -0.5, p.red],
    ],
    p.steel
  );
  b.door(0, 0.2, 2.97, 1.49, 1.22);
  b.rail(0, 1.96, 2.24, 3.4);
  for (const s of sides) {
    b.rail(s * 2.66, 1.96, 0, 3, true);
    b.addBox(s * 1.36, 0.98, 2.86, 0.54, 1.66, 0.61, { ...p.gold, rot: [-0.37, 0, 0] });
    b.feed(s * 2.08, 1.04, 3.21, 0.54);
    b.feed(s * 1.78, 1.26, 3.29, 0.57, p.plate);
    const x = s * 3.56;
    b.turn(x, 0.2, 1.97, 10, [
      [0, 0.79, p.steel],
      [0.21, 0.82, p.steel],
      [0.29, 0.75, p.gold],
      [1.6, 0.75, p.plate],
      [1.64, 0.84, p.steel],
      [1.86, 0.84, p.chalk],
      [2.36, 0.4, p.red],
      [2.51, 0.27, p.steel],
      [2.51, 0, p.gold],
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
    [0.16, 1.9, p.gold],
    [0.2, 1.74, p.steel],
    [0.39, 1.6, p.red],
    [0.39, 0, p.steel],
  ]);
  for (const s of sides) {
    head.profile(
      s * 0.76,
      s * 1.34,
      [
        [-1.12, 0.36],
        [1.12, 0.36],
        [1.2, 0.62],
        [0.56, 2.2],
        [-0.3, 2.44],
        [-1.12, 1.3],
      ],
      [p.steel, p.steel, p.red, p.chalk, p.red, p.steel],
      p.red,
      0.08
    );
    head.addPrism(s * 1.1, 1.84, 0, 10, 0.48, 0.48, 0.6, { ...p.steel, axis: 'x' });
    head.addPrism(s * 1.4, 1.84, 0, 10, 0.35, 0.35, 0.21, { ...p.gold, axis: 'x' });
    head.addPrism(s * 1.47, 1.84, 0, 8, 0.19, 0.19, 0.12, { ...p.plate, axis: 'x' });
  }
  const cradle = part('elevationCradle', [0, 1.84, 0], 'turret');
  cradle.addPrism(0, 0, -0.19, 12, 0.71, 0.81, 1.61, { ...p.steel, axis: 'z' });
  cradle.addPrism(0, 0, 0.58, 12, 0.76, 0.76, 0.27, { ...p.bronze, axis: 'z' });
  for (const s of sides) {
    cradle.addPrism(0.52 * s, 0.52, 0.12, 8, 0.166, 0.25, 2.14, { ...p.brass, axis: 'z' });
    cradle.addPrism(0.52 * s, 0.52, 1.17, 8, 0.11, 0.11, 0.17, { ...p.hot, axis: 'z' });
  }
  const slide = part('recoilSled', [0, 0, 0.39], 'elevationCradle');
  tube(slide, 0, 0, -0.33, 0.52, 3.75);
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
