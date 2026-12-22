import type { BuildingBuilderContext } from '../primitives.js';
import { Foundry, sides, site, TAU } from './foundry.js';
import type { IronbloomPalette } from './palette.js';

function ladle(b: Foundry, x: number, y: number, z: number) {
  const p = b.p,
    lip = new Foundry(p);
  lip.turn(0, 0, 0, 10, [
    [-0.62, 0, p.steel],
    [-0.62, 0.36, p.steel],
    [-0.34, 0.56, p.red],
    [-0.04, 0.6, p.red],
    [-0.02, 0.68, p.steel],
    [0.12, 0.68, p.gold],
    [0.14, 0.6, p.steel],
    [0.4, 0.62, p.red],
    [0.42, 0.7, p.steel],
    [0.52, 0.7, p.chalk],
    [0.52, 0.52, p.chalk],
    [0.3, 0.46, p.lava],
    [0.3, 0, p.hot],
  ]);
  b.merge(lip, x, y, z, 1.22);
  for (const s of sides) {
    b.addBox(x + s * 0.65, y - 0.4, z, 0.16, 0.97, 0.28, p.steel);
    b.addPrism(x + s * 0.62, y, z, 8, 0.22, 0.22, 0.29, { ...p.plate, axis: 'x' });
  }
  b.pipe(
    [
      [x, y - 0.18, z + 0.22],
      [x, y - 0.32, z + 0.68],
      [x, y - 0.6, z + 0.85],
      [x, 0.42, z + 0.94],
    ],
    0.09,
    p.pulse
  );
}

// 02. The first mill occupies one side of the site. Its open crane court
// fills in at T2, becomes a double rail deck at T3 and carries the spire at T4.
function yard(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'yard', 4, 4);
  const yardFront = new Foundry(p);
  yardFront.door(0, 0.2, 0, 1.62, 1.48);
  for (const s of sides) {
    yardFront.shell(s * 1.57, 0.2, 0.12, 0.46, 1.12, 0.58, p.plate, 0.05, 0.115);
    yardFront.feed(s * 2.03, 1.1, 0.47, 0.56);
  }
  yardFront.window(0, 1.94, 0, 1.26, 0.19, 5, p.lava);
  b.merge(yardFront, -2.52, 0, 0, 0, -Math.PI / 2);
  b.hall(-1.44, 0.2, 0, 2.16, 2.04, 4.95, p.iron, 0.37);
  b.hall(0.98, 0.2, -1.5, 2.77, 2.04, 1.94, p.iron, 0.37);
  b.chimney(-1.5, 2.24, -1.47, 0.47, 2.31);
  b.window(-1.66, 1.48, 2.48, 0.49, 0.18, 2);

  for (const s of sides) {
    b.paint(s * 1.51, 0.214, 3.18, 0.41, 0.39, p.steel);
    b.addPrism(s * 1.51, 0.33, 3.18, 6, 0.087, 0.18, 0.23, p.plate);
  }
  b.addBox(0.96, 0.58, 0.98, 2.68, 0.76, 3, p.steel);
  b.window(0.95, 0.56, 2.5, 1.92, 0.17, 3);
  for (const x of [-2.02, 1.96]) b.addBox(x, 1.01, 2.52, 0.25, 1.58, 0.29, p.plate);

  const outpost = part('onlyTier1');
  outpost.sawtooth(-1.44, 2.22, 0.62, 1.52, 2.85, 0.62, 3);
  outpost.cog(0.3, 2.24, -1.5, 0.52);
  outpost.hall(2.22, 0.2, 0.84, 0.82, 2.05, 3.24, p.iron, 0.24);
  outpost.caution(0.84, 0.96, 2.31, 1.85, 0.2);
  outpost.grille(0.87, 0.96, 1.5, 1.65, 0.65);
  outpost.door(1, 1, -0.51, 1.24, 1.04);
  outpost.shell(0.56, 0.96, 0.38, 0.92, 0.3, 0.92, p.red, 0.16, 0.08, p.steel);
  outpost.tower(0.56, 1.24, 0.38, 0.5, 1.9, 4, p.brass);
  part('crane', [0.56, 3.3, 0.38], null, 1, 1).jib(0, 0, 0, 2.2, 1.35);
  const radar = part('radar', [1.56, 2.24, -1.5], null, 1, 2);
  radar.addPrism(0, 0.14, 0, 8, 0.19, 0.28, 0.28, p.steel);
  radar.addBox(0, 0.42, 0, 0.93, 0.32, 0.15, p.red);
  radar.addBox(0, 0.42, 0.09, 0.7, 0.12, 0.07, p.rim);
  part('beacon', [-1.5, 4.6, -1.02]).addBox(0, 0, 0, 0.13, 0.14, 0.12, p.pilot);

  const t2 = part('tier2');
  t2.chimney(-0.32, 2.24, -1.47, 0.44, 2.52);
  t2.hall(0.76, 0.93, 0.96, 3.53, 1.29, 3.08);
  for (const x of [-1.43, 1.5]) {
    t2.addBox(x, 1.04, 2.56, 0.38, 1.68, 0.42, p.red);
    t2.addBox(x, 2.04, 2.31, 0.38, 0.36, 0.86, { ...p.red, rot: [0.78, 0, 0] });
    t2.addBox(x, 2.26, 0.7, 0.38, 0.17, 2.85, p.red);
    t2.addBox(x, 0.48, 2.67, 0.46, 0.56, 0.39, p.steel);
  }
  t2.addBox(0, 0.79, 2.54, 1.39, 1.2, 0.14, p.black);
  t2.window(0, 1.54, 2.56, 1.18, 0.16, 1);
  t2.pipe(
    [
      [0, 0.79, 2.57],
      [0, 0.79, 2.83],
      [0, 0.3, 3.14],
      [0, 0.28, 3.63],
    ],
    0.21,
    p.pulse
  );
  t2.grille(0, 0.2, 3.19, 0.95, 0.88);
  for (const x of [-0.48, 0, 0.48])
    t2.pipe(
      [
        [x, 1.76, 2.43],
        [x, 2.25, 2.43],
        [x, 2.38, 2.27],
        [x, 2.38, 1.58],
      ],
      0.126
    );
  const office = part('onlyTier2');
  office.sawtooth(-1.44, 2.22, 0.62, 1.52, 2.85, 0.62, 3);
  // Foreman's bridge: a glazed cabin that leans out under a hipped roof.
  office.courses(
    0.62,
    2.2,
    0.62,
    1.7,
    1.86,
    0.2,
    [
      [0, 0.06, p.steel],
      [0.36, 0, p.gold],
      [0.8, 0.14, p.lava],
      [0.86, 0.3, p.steel],
      [0.98, 0.3, p.chalk],
      [1.28, -0.24, p.red],
    ],
    p.red
  );
  for (const s of sides) {
    office.addBox(0.62 + s * 0.42, 2.78, 1.62, 0.09, 0.5, 0.1, { ...p.steel, rot: [0.3, 0, 0] });
    office.addBox(-0.3, 2.78, 0.62 + s * 0.42, 0.1, 0.5, 0.09, { ...p.steel, rot: [0, 0, 0.3] });
  }
  office.cog(0.62, 3.48, 0.62, 0.5);
  office.girder(1.9, 3.08, -0.62, 1.7);
  const hook = part('drivePiston2', [2.62, 1.71, -0.62]);
  hook.line([0, 1.43, 0], [0, 0.05, 0], 0.037, p.seam);
  hook.addBox(0, 0, 0, 0.17, 0.23, 0.18, p.gold);

  const t3 = part('tier3');
  t3.courses(
    0,
    2.24,
    0,
    5.27,
    5.25,
    0.4,
    [
      [0, 0, p.steel],
      [0.1, 0.04, p.steel],
      [0.23, 0.04, p.gold],
    ],
    p.red
  );
  t3.courses(
    0,
    2.44,
    0,
    3,
    2.78,
    0.2,
    [
      [0, 0.1, p.steel],
      [0.16, 0, p.steel],
      [0.6, 0, p.iron],
      [0.62, 0.08, p.chalk],
      [0.74, 0.08, p.chalk],
    ],
    p.plate
  );
  t3.window(0, 2.85, 1.39, 2.47, 0.34, 4);
  for (const s of sides) {
    t3.rail(s * 2.5, 2.44, 0, 4.27, true);
    t3.rail(0, 2.44, s * 2.47, 4.37);
    for (const v of sides) {
      t3.shell(s * 2.24, 0.2, v * 2.29, 0.86, 1.87, 0.86, p.iron, 0.15, 0.08);
      t3.shell(s * 2.24, 2.07, v * 2.29, 0.72, 0.19, 0.72, p.red);
      t3.addBox(s * 2.24, 1.64, v * 2.64, 0.13, 0.54, 0.09, p.lava);
    }
  }
  const bridge = part('onlyTier3');
  for (const z of [-0.84, 1.68]) {
    for (const s of sides) bridge.tower(2.1 * s, 2.44, z, 0.33, 1.48, 3);
    for (const s of sides) bridge.girder(0, 3.98, z + s * 0.31, 4.74);
    bridge.hoist(z * 0.45, 4.24, z, 0.63);
  }
  const hoop = part('holo', [0, 3.39, 0], null, 3, 3);
  hoop.hoop(0, 0, 0, 0.89, 0.17, 0.12, p.bronze);
  for (const s of sides) hoop.addBox(s * 0.9, 0.04, 0, 0.22, 0.15, 0.31, p.hot);

  const t4 = part('tier4');
  for (const s of sides) {
    t4.chimney(2.1 * s, 2.44, 0.76, 0.38, 2.58);
    t4.tower(s * 2.84, 0.2, 2.93, 0.24, 1.82, 4, p.steel);
    t4.addBox(s * 2.84, 2.04, 2.93, 0.4, 0.28, 0.36, p.iron);
    t4.panel(s * 2.84, 2.04, 3.12, 0.33, 0.19, p.hot);
  }
  for (const s of sides) {
    const ledge = new Foundry(p);
    ledge.addBox(-0.35, 2.75, 0, 0.53, 0.61, 0.55, p.iron);
    ledge.addBox(-0.35, 2.92, 0, 0.55, 0.11, 0.57, p.red);
    for (const v of sides) {
      ledge.girder(0, 3.14, v * 0.17, 1.94);
    }
    ledge.line([0.81, 3.1, 0], [0.81, 2.68, 0], 0.028, p.steel);
    ledge.addBox(0.81, 2.65, 0, 0.15, 0.16, 0.15, p.brass);
    t4.merge(ledge, s * 2.1, 0, -0.36, 0, (-s * Math.PI) / 2);
  }
  t4.turn(0, 3.18, 0, 8, [
    [0, 1.62, p.steel],
    [0.3, 1.52, p.gold],
    [1.24, 1.12, p.iron],
    [1.3, 1.26, p.steel],
    [1.5, 1.26, p.red],
    [1.62, 0.95, p.chalk],
    [2.1, 0.86, p.lava],
    [2.16, 0.98, p.steel],
    [2.34, 0.94, p.red],
    [2.9, 0.6, p.plate],
    [3.36, 0.44, p.red],
    [3.4, 0.58, p.gold],
    [3.62, 0.62, p.gold],
    [3.67, 0.44, p.chalk],
    [3.55, 0, p.hot],
  ]);
  for (let i = 0; i < 4; i++) {
    const fin = new Foundry(p);
    fin.pipe(
      [
        [0, 3.18, 1.57],
        [0, 3.91, 1.49],
        [0, 4.61, 1.01],
        [0, 5.27, 0.93],
        [0, 5.92, 0.61],
        [0, 6.96, 0.35],
      ],
      0.29,
      p.plate
    );
    fin.pipe(
      [
        [0, 3.18, 1.82],
        [0, 3.91, 1.74],
        [0, 4.61, 1.26],
        [0, 5.27, 1.18],
        [0, 5.92, 0.86],
        [0, 6.96, 0.6],
      ],
      0.103,
      p.pulse
    );
    t4.merge(fin, 0, 0, 0, 0, (i * Math.PI) / 2);
  }
  part('drivePulse', [0, 6.85, 0], null, 4).addPrism(0, 0.26, 0, 8, 0.12, 0.36, 0.7, p.hot);
  return finish(
    [
      [-1.5, 4.55, -1.47, 1],
      [-0.32, 4.76, -1.47, 2],
      [-2.1, 5.02, 0.76, 4],
      [2.1, 5.02, 0.76, 4],
    ],
    4.4
  );
}

// 03. The open receiving hopper feeds the tier-three induction vessel.
function refinery(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'refinery', 4, 3);
  b.hall(0.82, 0.2, -1.12, 4.01, 2.14, 2.33, p.iron, 0.39);
  for (const x of [-0.91, 2.58]) {
    b.addBox(x, 1.1, -1.11, 0.2, 1.8, 2.5, p.steel);
    b.addBox(x, 2.36, -1.12, 0.2, 0.16, 1.72, p.chalk);
  }
  b.chimney(1.81, 2.34, -1.17, 0.42, 2.06);
  b.hall(-0.18, 0.2, 0.93, 2.59, 1.46, 2.34);
  b.door(-0.18, 0.2, 2.12, 1.85, 1.13);
  b.paint(-0.18, 0.211, 2.37, 2.02, 0.56, p.plate);
  for (const s of sides) b.lane(-0.18 + s * 0.892, 0.21, 2.37, 0.17, 0.56);
  b.hall(1.86, 0.2, 1.03, 1.57, 1.07, 1.75, p.steel, 0.17);
  b.window(1.85, 0.87, 1.93, 1.13, 0.21, 3);
  for (const x of [1.39, 1.89, 2.39])
    b.pipe(
      [
        [x, 1.27, 1.25],
        [x, 1.66, 1.25],
        [x, 1.84, 1.06],
        [x, 1.84, -0.11],
      ],
      0.108
    );
  for (const z of [-1.72, -1.23, -0.73])
    b.pipe([
      [3.41, 0.2, z],
      [3.41, 1.45, z],
      [3.26, 1.63, z],
      [2.77, 1.63, z],
    ]);
  const hopper = new Foundry(p);
  hopper.turn(0, 0, 0, 4, [
    [0, 0.86, p.steel],
    [0.14, 0.95, p.gold],
    [0.62, 1.56, p.red],
    [0.76, 1.6, p.chalk],
    [0.76, 1.36, p.chalk],
    [0.16, 0.82, p.plate],
    [0.16, 0, p.seam],
  ]);
  b.merge(hopper, -0.18, 1.66, 0.87);
  b.addCrystalCluster(-0.18, 1.88, 0.87, 7, 0.7, 1.12, {
    seed: 123,
    coreColor: p.crystal.color,
    midColor: p.liquid.color,
    emissive: 1.12,
  });
  const ore = part('hopperCargo', [-0.18, 1.93, 0.87]);
  ore.addCrystalCluster(0, 0, 0, 10, 0.82, 1.82, {
    seed: 146,
    coreColor: p.crystal.color,
    midColor: p.liquid.color,
    emissive: 1.15,
  });
  const crusher = part('crusher', [-0.18, 2.09, 0.87]);
  for (let i = 0; i < 6; i++) {
    const a = (i * TAU) / 6;
    crusher.addBox(0.66 * Math.cos(a), 0, 0.66 * Math.sin(a), 0.19, 0.26, 0.28, { ...p.iron, rot: [0, -a, 0] });
  }
  part('beacon', [2.4, 2.37, -0.67]).addPrism(0, 0.1, 0, 6, 0.11, 0.15, 0.22, p.pilot);
  const bin = part('onlyTier1');
  bin.sawtooth(0.36, 2.33, -1.12, 1.5, 1.5, 0.46, 2, true);
  bin.courses(
    -2.46,
    0.2,
    -0.57,
    1.64,
    2.56,
    0.12,
    [
      [0, 0.05, p.steel],
      [0.2, 0, p.steel],
      [1.2, 0, p.iron],
      [1.22, 0.08, p.gold],
      [1.41, 0.08, p.gold],
    ],
    p.seam
  );
  bin.paint(-2.46, 1.63, -0.57, 1.35, 2.31, p.black);
  for (let i = 0; i < 5; i++)
    bin.addBox(-2.46, 1.7, i * 0.41 - 1.38, 0.99, 0.22, 0.32, {
      ...(i % 2 ? p.iron : p.rust),
      rot: [0, 0.35, i % 2 ? 0.32 : -0.53],
    });
  const t2 = part('tier2');
  t2.chimney(-0.19, 2.34, -1.17, 0.39, 1.89);
  t2.shell(-2.44, 0.2, -0.23, 1.9, 0.63, 4.16, p.steel);
  t2.rail(-3.27, 0.83, -0.21, 3.43, true);
  for (let i = 0; i < 4; i++) t2.addBox(-2.19, 0.28 + i * 0.145, 2.46 - i * 0.173, 0.87, 0.158, 0.19, p.plate);
  for (const z of [-1.21, 0.61]) {
    t2.turn(-2.43, 0.83, z, 8, [
      [0, 0.74, p.steel],
      [0.23, 0.72, p.gold],
      [0.24, 0.64, p.steel],
      [1.86, 0.64, p.plate],
      [1.9, 0.74, p.steel],
      [2.08, 0.74, p.chalk],
      [2.42, 0.36, p.red],
      [2.5, 0.24, p.gold],
      [2.5, 0, p.gold],
    ]);
    t2.window(-2.43, 2.06, z + 0.607, 0.22, 1, 1, p.hot);
    t2.pipe(
      [
        [-2.43, 3.3, z],
        [-2.43, 3.57, z],
        [-2.28, 3.69, z],
        [-1.58, 3.69, z],
        [-1.46, 3.46, z],
        [-1.46, 0.21, z],
      ],
      0.079
    );
  }
  const t3 = part('tier3');
  t3.turn(0.82, 2.34, -0.22, 10, [
    [0, 1.06, p.steel],
    [0.37, 0.86, p.gold],
    [0.52, 0.99, p.steel],
    [0.98, 0.99, p.liquid],
    [1.02, 1.08, p.steel],
    [1.4, 1.08, p.red],
    [1.46, 1.08, p.chalk],
    [2.0, 0.62, p.red],
    [2.11, 0.5, p.steel],
    [2.11, 0, p.crystal],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = (TAU * i) / 8;
    t3.addPrism(0.82 + 0.7 * Math.sin(a), 4.25, -0.22 + 0.7 * Math.cos(a), 6, 0.128, 0.168, 0.17, {
      ...p.crystal,
      rot: [0.66, a, 0],
    });
  }
  for (const s of sides) {
    const x = s < 0 ? -2.43 : 2.79;
    const start = 0.82 + s * 0.76;
    t3.pipe(
      [
        [start, 3.36, 0.04],
        [x, 3.36, 0.04],
        [x, 3.36, 1.41],
        [s * 0.65, 3.36, 1.41],
        [s * 0.65, 2.27, 1.41],
      ],
      0.19,
      p.liquid
    );
    for (const u of [0.22, 0.73])
      t3.addPrism(x * (1 - u) + s * 0.65 * u, 3.36, 1.41, 8, 0.236, 0.236, 0.13, { ...p.iron, axis: 'x' });
    t3.addBox(s * 0.65, 2.27, 1.41, 0.37, 0.26, 0.37, p.steel);
  }
  t3.hoop(-0.18, 2.3, 0.87, 0.78, 0.19, 0.114, p.bronze, 8);
  t3.hoop(-0.18, 3.36, 0.87, 0.68, 0.15, 0.149, p.plate, 8);
  for (const s of sides)
    t3.pipe(
      [
        [-0.18 + 0.66 * s, 2.25, 0.54],
        [-0.18 + 0.66 * s, 3.38, 0.54],
        [-0.18 + 0.66 * s, 3.38, 0.19],
      ],
      0.083,
      p.plate
    );
  t3.turn(2.8, 1.19, 0.22, 8, [
    [0, 0.43, p.steel],
    [0.21, 0.53, p.gold],
    [1.76, 0.53, p.plate],
    [1.8, 0.62, p.steel],
    [1.94, 0.62, p.chalk],
    [2.23, 0.29, p.red],
    [2.23, 0, p.gold],
  ]);
  return finish(
    [
      [1.81, 4.4, -1.17, 1],
      [-0.19, 4.23, -1.17, 2],
    ],
    3.5
  );
}

// 04. Scrap receiving pit, magnetic lifting frame and caster.
function extractor(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'extractor', 3, 2);
  b.hall(0.74, 0.2, -0.76, 3.38, 1.58, 1.81, p.iron, 0.22);
  b.chimney(1.79, 1.78, -0.86, 0.36, 1.96);
  b.window(0.58, 1.17, 0.17, 1.77, 0.38, 5);
  b.hall(-1.72, 0.2, -0.91, 1.36, 1.1, 1.39, p.steel, 0.2);
  b.feed(-2.34, 1.07, 0.05, 0.53);
  b.pipe(
    [
      [-1.72, 1.3, -0.91],
      [-1.72, 1.58, -0.91],
      [-1.56, 1.73, -0.91],
      [-0.55, 1.73, -0.91],
    ],
    0.12
  );
  const pit = part('onlyTier1');
  pit.paint(-0.42, 0.221, 0.92, 3.54, 1.37, p.seam);
  pit.addBox(-0.42, 0.52, 1.51, 3.64, 0.64, 0.17, p.red);
  pit.addBox(-0.42, 0.87, 1.51, 3.74, 0.1, 0.26, p.gold);
  for (const x of [-2.16, 1.32]) {
    pit.addBox(x, 0.52, 0.86, 0.17, 0.64, 1.34, p.red);
    pit.addBox(x, 0.87, 0.83, 0.26, 0.1, 1.24, p.gold);
  }
  for (const x of [-1.89, -0.53, 0.84]) pit.shell(x, 0.2, 1.59, 0.26, 0.76, 0.42, p.steel, 0.03, 0.065);
  // A ladle tips molten steel into the ingot pit from a pair of trunnion frames.
  ladle(pit, -1.72, 2.1, 0.62);
  for (const s of sides) {
    const x = -1.72 + s * 0.78;
    pit.line([x, 0.2, 0.12], [x, 2.1, 0.62], 0.17, p.gold);
    pit.line([x, 0.2, 1.36], [x, 2.1, 0.62], 0.17, p.gold);
  }
  const scrap = part('hopperCargo', [-0.38, 0.27, 0.87], null, 1, 2);
  for (let i = 0; i < 20; i++) {
    const a = i * 2.4;
    scrap.addBox(((i % 5) - 2) * 0.6, 0.43 + 0.22 * Math.cos(a), Math.floor(i / 5) * 0.22 - 0.33, 0.66, 0.21, 0.32, {
      ...[p.rust, p.plate, p.iron, p.bronze][i % 4],
      rot: [a, a * 0.3, a * 0.13],
    });
  }
  // The furnace itself turns on the hearth. Buckstays, tuyere belt and a glowing throat.
  const drum = part('kilnDrum', [0.14, 1.78, -0.72]);
  drum.turn(0, 0, 0, 10, [
    [0, 0.8, p.steel],
    [0.1, 0.82, p.gold],
    [0.24, 0.76, p.seam],
    [0.42, 0.74, p.lava],
    [0.44, 0.86, p.steel],
    [0.62, 0.84, p.red],
    [1.1, 0.6, p.red],
    [1.12, 0.74, p.steel],
    [1.34, 0.8, p.gold],
    [1.36, 0.62, p.chalk],
    [1.16, 0.5, p.lava],
    [1.16, 0, p.hot],
  ]);
  for (let i = 0; i < 5; i++) {
    const a = (i * TAU) / 5;
    drum.addBox(Math.sin(a) * 0.76, 0.78, Math.cos(a) * 0.76, 0.12, 0.84, 0.14, { ...p.steel, rot: [-0.42, a, 0] });
  }
  const vent = part('heatVent', [1.88, 1.17, 0.08]);
  vent.addBox(0, 0, 0.44, 1.03, 0.16, 0.93, p.red);
  vent.grille(0, 0.08, 0.44, 0.68, 0.56);
  b.hall(1.94, 0.2, 0.61, 1.01, 0.89, 1.15, p.plate, 0.12);
  b.window(1.94, 0.66, 1.21, 0.63, 0.39, 4, p.pulse);
  part('beacon', [2.29, 1.79, -0.26]).addBox(0, 0.1, 0, 0.16, 0.2, 0.16, p.pilot);
  const smelter = part('onlyTier2');
  smelter.merge(pit);
  const two = part('tier2');
  for (const x of [-2.49, 2.49]) two.tower(x, 0.2, -0.05, 0.38, 3.55, 5);
  for (const z of [-0.37, 0.27]) two.girder(0, 3.78, z, 5.31);
  const magnet = part('drivePiston', [-1.22, 4.03, -0.05], null, 2);
  magnet.hoist(0, 0, 0, 0.68);
  magnet.addPrism(0, -1.05, 0, 8, 0.22, 0.41, 0.16, p.gold);
  const three = part('tier3');
  three.chimney(-1.72, 1.3, -0.91, 0.33, 1.98);
  three.addBox(-0.12, 1.42, 0.36, 3.34, 0.16, 1.05, p.plate);
  for (const x of [-1.65, 0.02, 1.38]) three.addBox(x, 0.79, 0.35, 0.16, 1.18, 0.28, p.steel);
  for (const z of [0.71, 1.53]) three.addBox(-0.19, 0.43, z, 3.64, 0.13, 0.086, p.plate);
  for (const x of [-0.94, 0.83]) ladle(three, x, 2.23, 0.52);
  three.addBox(-0.17, 0.36, 1.12, 3.39, 0.2, 0.79, p.seam);
  for (let i = 0; i < 7; i++) three.addBox(-1.54 + i * 0.45, 0.5, 1.12, 0.32, 0.12, 0.56, i % 2 ? p.hot : p.lava);
  return finish(
    [
      [1.79, 3.74, -0.86, 1],
      [-1.72, 3.28, -0.91, 3],
    ],
    3.35
  );
}

// 06. The exposed axial generator is bracketed by a pair of cooling stacks
// and the louvred exciter. Both roof impellers remain independently driven.
function power(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'power', 3, 2);
  for (const x of [0.5, 1.93]) {
    b.turn(x, 0.2, -0.86, 8, [
      [0, 0.8, p.steel],
      [0.2, 0.74, p.steel],
      [0.78, 0.68, p.iron],
      [0.84, 0.62, p.chalk],
      [0.84, 0, p.iron],
    ]);
    b.chimney(x, 1.04, -0.86, 0.55, x > 1 ? 2.38 : 2.72);
  }
  b.hall(-1.6, 0.2, -1.08, 2.3, 1.98, 1.34, p.plate, 0.3);
  b.window(-1.02, 1.36, -0.4, 0.9, 0.42, 3);
  for (let i = 0; i < 2; i++) {
    const x = -1.1 - i * 0.98;
    b.turn(x, 2.16, -1.08, 10, [
      [0, 0.48, p.steel],
      [0.1, 0.46, p.chalk],
      [0.1, 0.38, p.chalk],
      [0.02, 0.37, p.seam],
      [0.02, 0, p.seam],
    ]);
    const rotor = part(i ? 'turbine2' : 'turbine', [x, 2.2, -1.08]);
    for (let j = 0; j < 3; j++)
      rotor.addBox(0, 0.056, 0, 0.13, 0.046, 0.7, { ...p.rim, rot: [0, (j * Math.PI) / 3, 0] });
    rotor.addPrism(0, 0.084, 0, 6, 0.074, 0.12, 0.1, p.gold);
  }
  const vent = part('heatVent', [-2.2, 1.5, -0.4]);
  for (let i = 0; i < 4; i++) vent.addBox(0, i * -0.17, 0.12, 0.78, 0.06, 0.24, { ...p.red, rot: [0.4, 0, 0] });
  // Barrel generator on the front rail, driving the exposed flywheel at the end the camera sees.
  const casing = new Foundry(p);
  casing.turn(0, 0, 0, 12, [
    [-1.66, 0, p.steel],
    [-1.66, 0.44, p.steel],
    [-1.46, 0.66, p.red],
    [-1.16, 0.7, p.red],
    [-1.14, 0.8, p.steel],
    [-0.94, 0.8, p.chalk],
    [-0.92, 0.68, p.seam],
    [-0.26, 0.68, p.hot],
    [-0.24, 0.76, p.steel],
    [-0.12, 0.76, p.gold],
    [-0.1, 0.68, p.seam],
    [0.5, 0.68, p.hot],
    [0.52, 0.8, p.steel],
    [0.76, 0.8, p.chalk],
    [0.92, 0.6, p.red],
    [0.96, 0.24, p.steel],
    [1.3, 0.2, p.rim],
  ]);
  b.merge(casing, 0.62, 1.12, 0.82, 0, 0, Math.PI / 2);
  for (const x of [-0.02, 1.84]) b.shell(x, 0.2, 0.82, 0.5, 0.5, 1.36, p.steel, 0.08, 0.06);
  part('driveWheel', [-1.12, 1.26, 0.82]).flywheel(1.03, 0.4);
  // Outboard bearing, low enough to leave the wheel open to the camera.
  b.paint(-1.12, 0.215, 0.82, 0.62, 1.9, p.seam);
  b.courses(
    -1.86,
    0.2,
    0.82,
    0.5,
    0.76,
    0.1,
    [
      [0, 0.08, p.steel],
      [0.5, 0, p.red],
      [1.1, -0.12, p.red],
      [1.3, -0.16, p.chalk],
    ],
    p.chalk
  );
  b.addPrism(-1.62, 1.26, 0.82, 8, 0.15, 0.15, 0.7, { ...p.rim, axis: 'x' });
  b.hall(-2.5, 0.2, 1.3, 0.52, 0.8, 0.76, p.plate, 0.16);
  b.window(-2.5, 0.62, 1.7, 0.3, 0.18, 1);
  b.pipe(
    [
      [-2.4, 0.5, 0.95],
      [-2.4, 0.5, 0.2],
      [-2.4, 0.9, -0.1],
      [-2.4, 0.9, -0.5],
    ],
    0.12,
    p.copper
  );
  return finish([
    [1.93, 3.42, -0.86],
    [0.5, 3.76, -0.86],
  ]);
}

function silo(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'silo', 2, 3);
  const cargo = part('cargo', [0, 0.63, 0]);
  for (const x of [-0.79, 0.79])
    for (const z of [-1.64, 0, 1.64]) {
      // The dark return column keeps a low reservoir visually enclosed.
      b.addPrism(x, 1.39, z, 8, 0.54, 0.54, 1.53, { ...p.steel, capTop: false, capBottom: false });
      const s = Math.sign(x);
      b.pipe(
        [
          [x + s * 0.91, 0.21, z + 0.31],
          [x + s * 0.91, 1.11, z + 0.31],
          [x + s * 0.76, 1.27, z + 0.31],
          [x + s * 0.51, 1.27, z + 0.31],
        ],
        0.07,
        p.plate
      );
      b.turn(x, 0.2, z, 8, [
        [0, 0.72, p.steel],
        [0.22, 0.64, p.steel],
        [0.25, 0.72, p.seam],
        [0.4, 0.72, p.red],
        [0.43, 0, p.seam],
      ]);
      b.turn(x, 2.14, z, 8, [
        [0, 0, p.steel],
        [0, 0.72, p.steel],
        [0.12, 0.74, p.chalk],
        [0.4, 0.4, p.red],
        [0.44, 0.24, p.gold],
        [0.5, 0, p.gold],
      ]);
      for (const s of sides) b.addBox(x + s * 0.61, 1.39, z, 0.093, 1.54, 0.13, p.steel);
      cargo.turn(x, 0, z, 8, [
        [0, 0.6, p.liquid],
        [1.43, 0.6, p.liquid],
        [1.49, 0.59, p.crystal],
        [1.49, 0, p.liquid],
      ]);
      b.pipe(
        [
          [x, 2.55, z],
          [x, 2.77, z],
          [x * 0.82, 2.88, z],
          [0, 2.88, z],
        ],
        0.081
      );
    }
  b.pipe(
    [
      [0, 2.88, -1.69],
      [0, 2.88, 1.69],
    ],
    0.106
  );
  part('onlyTier1').addPrism(0, 2.95, 0, 8, 0.23, 0.28, 0.25, p.iron);
  const valve = part('pressureValve', [0, 3.1, 0]);
  valve.addPrism(0, 0.027, 0, 6, 0.087, 0.098, 0.137, p.pulse);
  valve.hoop(0, 0, 0, 0.31, 0.086, 0.07, p.red, 8);
  for (const a of [0, Math.PI * 0.5]) valve.addBox(0, 0, 0, 0.58, 0.08, 0.063, { ...p.brass, rot: [0, a, 0] });
  const t2 = part('tier2');
  for (const s of sides)
    for (const v of sides) {
      t2.addBox(s * 1.51, 1.61, v * 1.21 - 1.25, 0.18, 2.82, 0.18, p.brass);
      t2.line([s * 1.51, 2.28, v * 1.21 - 1.25], [s * 0.93, 2.95, v * 1.21 - 1.25], 0.094, p.bronze);
    }
  t2.shell(0, 2.83, -1.26, 3.33, 0.16, 2.6, p.gold, 0.09, 0, p.red);
  for (const s of sides) {
    t2.rail(1.58 * s, 2.99, -1.26, 2.26, true);
    t2.pipe(
      [
        [s * 1.35, 2.99, -0.87],
        [s * 1.35, 3.44, -0.87],
        [s * 1.21, 3.58, -0.87],
        [0.25 * s, 3.58, -0.87],
        [0, 3.55, -0.87],
      ],
      0.15
    );
  }
  t2.rail(0, 2.99, -2.47, 3.1);
  t2.grille(0, 3, -1.89, 1.48, 0.71);
  t2.addPrism(0, 3.6, -0.87, 8, 0.21, 0.3, 0.52, p.iron);
  t2.addPrism(0, 3.89, -0.87, 8, 0.18, 0.18, 0.08, p.hot);
  return finish(undefined, 2.9);
}

function alloysilo(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'alloysilo', 3, 2);
  // Ingots pyramid up between two armoured ends, under a travelling gantry.
  const ingot = (m: Foundry, x: number, y: number, z: number, w: number, d: number, mat = p.rim) =>
    m.shell(x, y, z, w, 0.4, d, mat, 0.05, 0.08);
  const cargo = part('ingotCargo', [0, 0.34, 0]);
  for (const x of [-1.04, 1.04]) {
    b.shell(x, 0.2, 0, 1.94, 0.14, 2.98, p.steel, 0.12, 0.03, p.iron);
    for (let i = 0; i < 3; i++)
      for (let j = 0; j < 3 - i; j++)
        ingot(
          cargo,
          x + (j - (2 - i) / 2) * 0.62,
          i * 0.42,
          0,
          0.58,
          2.5 - i * 0.16,
          i === 2 ? p.hot : i ? p.rim : p.plate
        );
    for (const z of [-1.4, 1.4]) b.caution(x, 0.33, z, 1.8, 0.14, 7);
  }
  for (const s of sides) {
    const x = s * 2.42;
    // Raked bastions with a lacquered shoulder. Each roof wears one cream cast ingot.
    b.courses(
      x,
      0.2,
      0,
      0.62,
      3.12,
      0.12,
      [
        [0, 0.12, p.steel],
        [0.3, 0.04, p.steel],
        [1.3, 0, p.iron],
        [1.34, 0.12, p.steel],
        [1.46, 0.12, p.chalk],
        [1.72, -0.06, p.red],
      ],
      p.red
    );
    for (const z of [-1.1, 0, 1.1]) b.shell(x + s * 0.34, 0.2, z, 0.26, 1.2, 0.3, p.steel, 0.04, 0.08);
    b.window(x, 1.02, 1.55, 0.3, 0.5, 1);
    for (const z of [-0.74, 0.74]) ingot(b, x, 1.92, z, 0.42, 0.92, p.gold);
  }
  const gantry = (m: Foundry, z: number) => {
    for (const s of sides) {
      for (const k of sides) m.line([s * 2.05, 0.3, z + k * 0.5], [s * 2.05, 2.5, z + k * 0.16], 0.13, p.gold);
      m.addBox(s * 2.05, 0.36, z, 0.3, 0.2, 1.3, p.steel);
    }
    for (const k of sides) m.girder(0, 2.62, z + k * 0.24, 4.5);
    m.addBeveledBox(0.7, 2.86, z, 0.8, 0.34, 0.86, 0.07, p.red);
    m.cog(0.7, 3.03, z, 0.3);
  };
  const one = part('onlyTier1');
  gantry(one, -0.62);
  one.line([0.7, 2.7, -0.62], [0.7, 1.86, -0.62], 0.045, p.seam);
  one.addPrism(0.7, 1.8, -0.62, 8, 0.26, 0.36, 0.2, p.red);
  const two = part('tier2');
  for (const z of [-0.98, 0.98]) gantry(two, z);
  for (const s of sides) {
    two.addBox(0, 0.62, s * 1.56, 4.3, 0.44, 0.14, p.red);
    two.addBox(0, 0.88, s * 1.56, 4.3, 0.09, 0.22, p.gold);
    two.window(0, 0.6, s * 1.62, 1.3, 0.16, 3, p.hot);
  }
  part('stackerCrane', [0, 3.04, 0], null, 2).hoist(0, 0, 0, 0.97);
  return finish(undefined, 2.6);
}

function geotap(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'geotap', 3, 3);
  b.turn(0, 0.22, 0.49, 12, [
    [0, 2.02, p.steel],
    [0.3, 1.94, p.red],
    [0.44, 1.86, p.chalk],
    [0.44, 1.55, p.chalk],
    [0.11, 1.32, p.rust],
    [0.09, 1.14, p.lava],
    [0.09, 0, p.hot],
  ]);
  for (let i = 0; i < 12; i++) {
    const a = (i * TAU) / 12;
    b.addBox(Math.sin(a) * 1.87, 0.51, 0.49 + Math.cos(a) * 1.87, 0.26, 0.6, 0.62, {
      ...(i % 3 === 0 ? p.gold : p.steel),
      rot: [0, a, 0],
    });
  }
  for (const s of sides) {
    b.hall(1.74 * s, 0.2, -1.69, 1.56, 1.31, 1.53, p.steel, 0.18);
    b.chimney(1.83 * s, 1.51, -1.74, 0.24, 1.05);
    b.rail(s * 2.39, 1.51, -1.69, 1.19, true);
    b.feed(s * 2.23, 1.12, -0.55, 0.56);
    b.line([s * 0.95, 0.3, -1.67], [s * 0.62, 3.41, -0.98], 0.26, p.red);
    b.line([s * 0.95, 0.3, -0.5], [s * 0.62, 3.41, -0.98], 0.2, p.red);
    b.addBox(s * 0.74, 1.94, -1.08, 0.2, 0.16, 0.8, p.chalk);
  }
  for (const x of [-0.83, 0.83]) {
    b.addBox(x, 0.91, -1.55, 0.37, 1.38, 0.61, p.steel);
    b.addPrism(x, 1.26, -1.47, 8, 0.25, 0.25, 0.47, { ...p.plate, axis: 'x' });
  }
  const arm = part('pumpArm', [0, 3.32, -1.02]);
  arm.addPrism(0, 0, 0, 8, 0.27, 0.27, 1.66, { ...p.iron, axis: 'x' });
  for (const s of sides) {
    arm.addBeveledBox(s * 0.35, 0, 0.51, 0.25, 0.46, 2.5, 0.05, p.gold);
    arm.line([0.35 * s, 0, -0.64], [0.35 * s, -1.5, -0.85], 0.12, p.rim);
  }
  arm.addPrism(0, 0, 1.51, 8, 0.25, 0.25, 0.98, { ...p.bronze, axis: 'x' });
  arm.addPrism(0, -0.51, 1.51, 8, 0.18, 0.18, 1.06, p.rim);
  const head = part('boreHead', [0, 0.92, 0.49]);
  head.turn(0, 0, 0, 8, [
    [-0.69, 0.05, p.iron],
    [0.16, 0.34, p.copper],
    [0.26, 0.26, p.plate],
    [0.34, 0.5, p.steel],
    [0.56, 0.54, p.gold],
    [0.6, 0.48, p.steel],
    [1.19, 0.48, p.red],
    [1.43, 0.38, p.chalk],
    [1.43, 0.2, p.chalk],
    [0.82, 0.2, p.steel],
  ]);
  for (let i = 0; i < 3; i++)
    head.addPrism(0, i * 0.26 - 0.4, 0, 8, 0.24 + 0.07 * i, 0.22 + 0.07 * i, 0.09, {
      ...p.steel,
      rot: [0.22, i * 2, 0],
    });
  part('ventValve', [1.45, 1.6, -1.29]).addPrism(0, 0.15, 0, 6, 0.19, 0.14, 0.31, p.gold);
  return finish([
    [-1.83, 2.56, -1.74],
    [1.83, 2.56, -1.74],
  ]);
}

export function buildIronbloomEconomyBuildings(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  return {
    yard: yard(ctx, p),
    power: power(ctx, p),
    refinery: refinery(ctx, p),
    extractor: extractor(ctx, p),
    silo: silo(ctx, p),
    alloysilo: alloysilo(ctx, p),
    geotap: geotap(ctx, p),
  };
}
