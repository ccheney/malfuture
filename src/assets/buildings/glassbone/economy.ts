/** Glassbone command and processing structures. Sheets 02–04 and 06. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import type { GlassbonePalette } from './palette.js';
import {
  aerial,
  dais,
  diagonal,
  guideway,
  halo,
  hangar,
  jewel,
  mirror,
  paint,
  radial,
  rib,
  ring,
  roof,
  servo,
  sides,
  structure,
} from './architecture.js';

export function buildGlassboneEconomy(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function yard() {
    const { body, part, finish } = structure(ctx, p, 'yard', 4, 4);
    guideway(body, p, 2.06, 0, 3.84);
    const node = part('onlyTier1');
    node.addPrism(0, 0.79, 0, 8, 2.41, 2.89, 1.18, { ...p.slate, angleOffset: Math.PI / 8 });
    const slope = new MeshBuilder();
    // Recessed entrance with a stepped threshold and two side rails.
    slope.addBox(0, 0.68, 2.681, 1.38, 0.95, 0.12, p.ink);
    for (const s of sides) {
      slope.addBox(0.304 * s, 0.685, 2.754, 0.56, 0.85, 0.07, p.glass);
      slope.addBox(0.593 * s, 0.677, 2.817, 0.063, 0.91, 0.052, p.gold);
      rib(
        slope,
        [
          [0.2, 3.24, 0.15, 1.18, s * 0.711],
          [0.791, 2.748, 0.117, 0.278, s * 0.643],
        ],
        p.steel,
        p.carbon
      );
    }
    for (let i = 0; i < 4; i++) slope.addBox(0, 0.23 + 0.057 * i, 3.53 - 0.209 * i, 1.27, 0.086, 0.237, p.deck);
    slope.addBox(0, 1.12, 2.77, 1.21, 0.061, 0.062, p.cyan);
    rib(
      slope,
      [
        [1.12, 2.21, 1.44, 1.16],
        [1.23, 1.83, 1.39, 1.11],
        [2.58, 0.68, 0.94, 0.74],
      ],
      p.slate,
      p.carbon,
      p.flow
    );
    roof(
      slope,
      [
        [0.75, 0.41, 2.06],
        [1.31, 0.52, 0.8],
        [2.96, 0.38, 1.37],
        [2.03, 0.41, 2.38],
      ],
      [1.58, 1.52, 1.58],
      0.22,
      p.carbon,
      p.slate,
      p.gold
    );
    radial(node, slope);
    const wing = new MeshBuilder();
    roof(
      wing,
      [
        [1.49, 1.3, 1.67],
        [1.31, 1.74, 0.37],
        [2.71, 3.03, -0.86],
        [2.8, 2.82, 0.31],
      ],
      [2.21, 2.38, 0.38],
      0.22,
      p.white,
      p.steel,
      p.carbon
    );
    mirror(node, wing);
    node.addPrism(0, 1.95, 0, 8, 0.77, 2.3, 1.43, p.carbon);
    node.addPrism(0, 2.71, 0, 8, 0.52, 0.65, 0.12, p.steel);
    node.addPrism(0, 2.79, 0, 8, 0.38, 0.47, 0.05, p.cyan);
    aerial(node, p, 0, 2.8, 0, 0.77);
    halo(part('driveRotor1', 0, 3.19), p, 0.83);

    const city = part('onlyTier2');
    const wingBay = new MeshBuilder();
    hangar(wingBay, p, false);
    city.merge(wingBay, { pos: [0, 0, -0.39], scale: [0.85, 1.09, 1.23] });
    aerial(city, p, 0, 3.09, -0.89, 0.74);
    for (const s of sides) {
      city.addPipe(
        [
          [2.26 * s, 0.61, -0.24],
          [2.99 * s, 0.45, 0.16],
          [3.13 * s, 0.39, 0.57],
          [3.13 * s, 0.39, 1.47],
        ],
        0.142,
        6,
        p.steel
      );
      city.addBox(3.13 * s, 0.29, 1.47, 0.54, 0.21, 0.54, p.slate);
      for (let i = 0; i < 3; i++) paint(city, (2.41 + i * 0.21) * s, 0.219, 1.47, 0.088, 0.49, p.team);
    }
    // Additional approach steps remain under both later spires.
    const curb = part('tier2');
    for (const sign of sides) {
      rib(
        curb,
        [
          [0.2, 2.58, 0.19, 1.96, 1.02 * sign],
          [0.52, 2.27, 0.17, 1.36, 1.02 * sign],
        ],
        p.white,
        p.slate
      );
    }
    const tower = part('tier3');
    dais(tower, p, 2.58, 1.03);
    const foot = new MeshBuilder();
    rib(
      foot,
      [
        [0.2, 2.82, 0.85, 1.68],
        [0.96, 2.03, 0.76, 1.61],
        [1.39, 1.46, 0.64, 1.03],
      ],
      p.white,
      p.slate,
      p.carbon
    );
    rib(
      foot,
      [
        [0.2, 3.37, 0.61, 0.79],
        [1.15, 3.22, 0.44, 0.6],
        [1.53, 3.49, 0.41, 0.49],
        [3.79, 2.93, 0.18, 0.29],
      ],
      p.white,
      p.slate,
      p.team
    );
    radial(tower, foot, 4, diagonal);
    const split = part('onlyTier3');
    const tine = new MeshBuilder();
    rib(
      tine,
      [
        [0.84, 1.26, 1.13, 0.83],
        [2.2, 1.79, 1.21, 1.03],
        [3.88, 1.27, 0.53, 0.53],
        [4.23, 1.27, 0.13, 0.14],
      ],
      p.carbon,
      p.slate,
      p.blue,
      p.flow
    );
    rib(
      tine,
      [
        [3.14, 0.45, 0.25, 0.43],
        [4.48, 0.7, 0.88, 0.85],
        [5.82, 0.54, 0.66, 0.63],
        [6.9, 0.24, 0.15, 0.26],
      ],
      p.slate,
      p.carbon,
      p.team,
      p.cyan
    );
    rib(
      tine,
      [
        [0.2, 2.91, 0.47, 1.46],
        [0.91, 2.25, 0.44, 1.31],
        [1.36, 1.91, 0.3, 0.85],
      ],
      p.steel,
      p.slate,
      p.cyan
    );
    radial(split, tine);
    jewel(part('driveFloat3', 0, 2.64), p, 0, 0, 0, 0.84, 2.63);
    halo(part('driveRotor3', 0, 4.56), p, 1.72);
    const monolith = part('tier4');
    dais(monolith, p, 2.26, 1.72, 1.03, p.gold);
    monolith.addPrism(0, 3.78, 0, 4, 0.64, 1.43, 4.16, { ...p.cyan, angleOffset: 0 });
    const shield = new MeshBuilder();
    for (const s of sides) {
      shield.addPipe(
        [
          [s * 0.79, 2.28, 1.902],
          [s * 0.473, 4.74, 1.182],
          [s * 0.268, 5.89, 0.917],
        ],
        0.063,
        5,
        p.cyan
      );
      shield.addPipe(
        [
          [s * 0.75, 2.62, 1.81],
          [0, 3.33, 1.617],
        ],
        0.024,
        4,
        p.ink
      );
      shield.addPipe(
        [
          [s * 0.75, 2.7, 1.78],
          [0, 3.41, 1.591],
        ],
        0.022,
        4,
        p.steel
      );
    }
    rib(
      shield,
      [
        [1.47, 1.02, 1.87, 1.54],
        [2.21, 1.29, 1.65, 1.23],
        [4.74, 0.79, 0.99, 0.79],
        [5.89, 0.59, 0.56, 0.68],
        [6.36, 0.67, 0.1, 0.12],
      ],
      p.slate,
      p.carbon
    );
    shield.addPipe(
      [
        [-0.57, 4.46, 1.272],
        [-0.22, 4.81, 1.2],
        [0.22, 4.81, 1.2],
        [0.57, 4.46, 1.272],
      ],
      0.078,
      4,
      p.gold
    );
    rib(
      shield,
      [
        [0.2, 2.93, 0.78, 1.62],
        [1.12, 2.51, 0.74, 1.12],
        [1.7, 1.97, 0.67, 0.94],
        [1.91, 1.64, 0.59, 0.59],
      ],
      p.steel,
      p.carbon,
      p.accent
    );
    radial(monolith, shield);
    jewel(part('driveFloat4', 0, 7.45), p, 0, 0, 0, 0.73, 1.91);
    halo(part('holo', 0, 5.85), p, 1.46);
    halo(part('driveRotor4', 0, 7.04), p, 1.62);
    // Small service crane and scanning transceiver share the rear loading apron at all tiers.
    for (const s of sides) {
      body.addPrism(s * 2.58, 0.41, -2.55, 6, 0.33, 0.48, 0.42, p.carbon);
      body.addPrism(s * 2.58, 0.65, -2.55, 6, 0.23, 0.37, 0.1, p.steel);
    }
    const crane = part('crane', -2.58, 0.66, -2.55);
    crane.addPipe(
      [
        [0, 0, 0],
        [-0.16, 0.51, 0],
        [-0.16, 0.71, 0.47],
      ],
      0.104,
      6,
      p.white
    );
    crane.addBox(-0.16, 0.64, 0.47, 0.16, 0.19, 0.16, p.cyan);
    const radar = part('radar', 2.58, 0.7, -2.55);
    radar.addPrism(0, 0.31, 0, 6, 0.055, 0.12, 0.63, p.slate);
    radar.addBox(0, 0.61, 0, 0.62, 0.112, 0.14, p.white);
    part('beacon', 0.26, 0.62, 0, 'radar').addBox(0, 0, 0, 0.13, 0.121, 0.147, p.beacon);
    return finish(5.33);
  }

  function refinery() {
    const { body, part, finish } = structure(ctx, p, 'refinery', 4, 3);
    guideway(body, p, 1.85, 0.2, 2.88);
    dais(body, p, 1.96, 0.83);
    body.addBox(0, 0.4, 1.83, 1.42, 0.37, 1.65, p.ink);
    paint(body, 0, 0.599, 1.83, 1.26, 1.55, p.glass);
    const frame = new MeshBuilder();
    rib(
      frame,
      [
        [0.2, 1.97, 0.21, 1.74, 0.85],
        [0.93, 1.42, 0.18, 1.07, 0.85],
        [1.56, 0.95, 0.18, 0.91, 0.85],
      ],
      p.white,
      p.slate
    );
    rib(
      frame,
      [
        [0.2, 0.07, 1.03, 2.25, 1.43],
        [1.29, 0.02, 0.89, 2.14, 1.27],
        [1.8, 0.11, 0.71, 1.72, 1.06],
      ],
      p.slate,
      p.ink,
      p.team
    );
    frame.addPipe(
      [
        [0.67, 0.92, 1.16],
        [0.67, 1.47, 0.99],
        [0.46, 1.63, 0.93],
      ],
      0.08,
      5,
      p.flow
    );
    mirror(body, frame);
    const cargo = part('hopperCargo', 0, 0.61, 1.85);
    cargo.addCrystalCluster(0, 0, 0, 6, 0.51, 0.84, { coreColor: p.vitrix.color });
    const crusher = part('crusher', 0, 1.19, 0.05);
    crusher.addPrism(0, 0, 0, 8, 0.64, 0.69, 0.78, p.glass);
    for (let i = 0; i < 6; i++)
      crusher.addBox(
        Math.cos((i * Math.PI) / 3) * 0.65,
        0,
        Math.sin((i * Math.PI) / 3) * 0.65,
        0.15,
        0.75,
        0.16,
        i % 2 ? p.vitrix : p.cyan
      );
    const hood = part('onlyTier1');
    roof(
      hood,
      [
        [-0.44, 1.91, 1.95],
        [-1.58, 2.21, 0.23],
        [-1.49, 2.28, -1.63],
        [1.49, 2.28, -1.63],
        [1.58, 2.21, 0.23],
        [0.44, 1.91, 1.95],
      ],
      [0, 2.56, -0.36],
      0.4,
      p.white,
      p.steel,
      p.carbon
    );
    rib(
      hood,
      [
        [1.92, 0.15, 0.89, 3.64],
        [2.47, -0.41, 0.87, 2.36],
        [2.72, -0.89, 0.67, 1.69],
      ],
      p.carbon,
      p.slate,
      p.blue
    );
    hood.addBox(0, 1.74, 1.96, 0.72, 0.085, 0.043, p.cyan);
    for (const s of sides) {
      hood.addBox(s * 0.96, 2.375, -0.66, 0.72, 0.11, 0.84, { ...p.slate, rot: [0, 0, -s * 0.116] });
      for (let i = 0; i < 5; i++)
        hood.addBox(s * 0.96, 2.442, -0.91 + i * 0.135, 0.48, 0.029, 0.072, { ...p.ink, rot: [0, 0, -s * 0.116] });
      hood.addPrism(s * 2.19, 0.64, -0.18, 8, 0.68, 0.99, 0.89, p.slate);
      hood.addPrism(s * 2.19, 1.16, -0.18, 6, 0.49, 0.59, 0.22, p.carbon);
      jewel(hood, p, s * 2.19, 2.39, -0.18, 0.43, 2.38, false, 0.7);
      for (let i = 0; i < 3; i++)
        hood.addBox(s * 1.95, 0.57, -1.18 - 0.39 * i, 1.41, 0.63, 0.31, i === 1 ? p.team : p.steel);
      hood.addPipe(
        [
          [s * 1.88, 0.54, 0.33],
          [s * 1.88, 0.43, 1.48],
          [s * 1.52, 0.43, 1.87],
          [s * 0.84, 0.43, 1.87],
        ],
        0.087,
        6,
        p.steel
      );
      aerial(hood, p, s * 0.31, 2.65, -1.25, s > 0 ? 0.85 : 1.15);
    }
    const tier = part('tier2');
    const dock = new MeshBuilder();
    dock.addBox(2.19, 0.61, 0, 1.69, 0.35, 0.63, p.slate);
    dock.addPrism(3.07, 0.77, 0, 4, 0.99, 1.07, 0.27, { ...p.slate, aspectZ: 1.21 });
    for (const s of sides) paint(dock, 3.07 + 0.53 * s, 0.917, 0, 0.066, 1.08, p.strobe);
    paint(dock, 3.07, 0.924, 0, 0.42, 0.45, p.blue);
    for (const s of sides) paint(dock, 3.07, 0.92, 0.588 * s, 0.91, 0.072, p.cyan);
    for (let i = 0; i < 4; i++) paint(dock, 2.94 + i * 0.087, 0.942, 0, 0.046, 0.282, p.ice);
    mirror(tier, dock);
    dais(tier, p, 1.56, 2.05, 1.64);
    const drum = part('driveRotor', 0, 2.61, 0, null, 2);
    drum.addPrism(0, 0, 0, 8, 1.11, 1.18, 1.11, p.glass);
    const vane = new MeshBuilder();
    rib(
      vane,
      [
        [-0.57, 1.11, 0.66, 0.14],
        [0.36, 1.07, 0.59, 0.14],
        [0.58, 0.91, 0.54, 0.22],
      ],
      p.steel,
      p.ink,
      p.cyan
    );
    radial(drum, vane, 8, Math.PI / 8);
    drum.addPrism(0, 0.59, 0, 8, 0.86, 0.94, 0.085, p.cyan);
    ring(drum, 0.85, 0.642, 0.16, p.carbon, 8);
    ring(drum, 0.64, 0.646, 0.046, p.ice, 8);
    for (const s of sides) aerial(drum, p, 0.831 * s, 0.61, 0, 0.62);
    const fin = new MeshBuilder();
    rib(
      fin,
      [
        [0.2, 2.46, 0.8, 0.84],
        [1.22, 2.16, 0.72, 0.81],
        [2.42, 2.31, 0.7, 0.6],
        [3.94, 2.06, 0.53, 0.55],
        [4.34, 1.93, 0.43, 0.45],
      ],
      p.white,
      p.slate,
      p.cyan,
      p.cyan
    );
    rib(
      fin,
      [
        [0.7, 2.52, 0.47, 0.51],
        [2.41, 2.73, 0.38, 0.36],
        [3.6, 2.59, 0.11, 0.18],
      ],
      p.carbon,
      p.steel,
      p.team
    );
    radial(tier, fin, 4, diagonal * 0.78);
    roof(
      tier,
      [
        [-0.31, 1.96, 2.15],
        [-1.68, 2.07, 0.27],
        [1.68, 2.07, 0.27],
        [0.31, 1.96, 2.15],
      ],
      [0, 2.22, 1.07],
      0.27,
      p.steel,
      p.white,
      p.ink
    );
    tier.addBox(0, 1.82, 2.17, 0.52, 0.089, 0.048, p.cyan);
    const crown = part('tier3');
    dais(crown, p, 0.95, 3.87, 3.14, p.amber);
    dais(crown, p, 0.64, 4.82, 3.87);
    const spine = new MeshBuilder();
    rib(
      spine,
      [
        [1.89, 1.19, 0.47, 0.42],
        [3.75, 0.97, 0.47, 0.51],
        [5.04, 0.74, 0.14, 0.19],
      ],
      p.white,
      p.carbon,
      p.amber
    );
    jewel(spine, p, 0, 3.41, 2.56, 0.28, 1.85, false, 0.53);
    radial(crown, spine, 4, diagonal * 0.78);
    for (const s of sides) {
      crown.addPipe(
        [
          [s * 1.15, 1.73, 0.91],
          [s * 1.53, 2.67, 0.86],
          [s * 1.52, 3.79, 0.68],
          [s * 1.26, 4.09, 0.49],
          [s * 0.43, 4.13, 0.21],
        ],
        0.105,
        7,
        s < 0 ? p.amber : p.flow
      );
      crown.addPipe(
        [
          [s * 1.09, 2.11, -0.79],
          [s * 1.61, 2.54, -1.16],
          [s * 1.65, 3.35, -1.16],
          [s * 0.58, 3.62, -0.35],
        ],
        0.1,
        6,
        s > 0 ? p.amber : p.flow
      );
    }
    jewel(part('driveFloat3', 0, 6.1), p, 0, 0, 0, 0.55, 1.91);
    const rings = part('driveRotor3', 0, 5.85);
    halo(rings, p, 1.4);
    halo(rings, p, 0.95, -0.5, p.amber);
    part('beacon', 0, 1.64, 1.28).addBox(0, 0, 0, 0.38, 0.12, 0.11, p.beacon);
    return finish(4.2);
  }

  function extractor() {
    const { body, part, finish } = structure(ctx, p, 'extractor', 3, 2);
    guideway(body, p, 1.07, 0.78, 1.87);
    dais(body, p, 1.61, 0.84);
    const drum = part('kilnDrum', 0, 0.85);
    drum.addPrism(0, 0, 0, 8, 1.18, 1.21, 0.12, p.glass);
    ring(drum, 1.12, 0.079, 0.11, p.gold, 16, 0, true);
    const cargo = part('hopperCargo', 0, 0.92);
    for (let i = 0; i < 6; i++)
      cargo.addBox(Math.sin(i) * 0.63, 0.19, Math.cos(i) * 0.63, 0.23, 0.25 + 0.071 * i, 0.25, {
        ...(i % 3 ? p.steel : p.cyan),
        rot: [0, i, 0.14],
      });
    const intake = new MeshBuilder();
    rib(
      intake,
      [
        [0.2, 1.41, 0.24, 0.81, 0.63],
        [0.89, 1.27, 0.21, 0.78, 0.56],
        [1.23, 1.26, 0.28, 0.61, 0.39],
      ],
      p.steel,
      p.slate,
      p.team
    );
    mirror(body, intake);
    body.addBox(0, 1.09, 1.37, 0.79, 0.29, 0.41, p.carbon);
    body.addBox(0, 1.09, 1.59, 0.41, 0.13, 0.047, p.flow);
    const tray = part('onlyTier1');
    const tong = new MeshBuilder();
    rib(
      tong,
      [
        [0.2, 1.72, 0.7, 0.63],
        [1.05, 1.73, 0.59, 0.55],
        [1.23, 1.54, 0.52, 0.51],
        [2.13, 0.92, 0.27, 0.28],
      ],
      p.white,
      p.slate,
      p.team,
      p.cyan
    );
    radial(tray, tong, 4, diagonal);
    const arm = new MeshBuilder();
    servo(arm, p);
    for (const s of sides) {
      tray.addPrism(s * 2.18, 0.54, 0, 6, 0.23, 0.42, 0.68, p.carbon);
      tray.merge(arm, { pos: [s * 2.18, 0.96, 0], scale: [-s * 0.96, 0.93, 0.82] });
    }
    const tier = part('tier2');
    const casing = new MeshBuilder();
    rib(
      casing,
      [
        [0.21, 1.66, 0.78, 0.86],
        [0.98, 1.63, 0.68, 0.65],
        [1.52, 1.21, 0.65, 0.66],
        [1.75, 0.88, 0.62, 0.54],
      ],
      p.white,
      p.slate,
      p.flow
    );
    radial(tier, casing, 4, diagonal * 0.82);
    for (const s of sides)
      for (const t of sides) {
        tier.addPipe(
          [
            [s * 2.29, 0.21, t * 0.42],
            [s * 2.23, 0.64, t * 0.42],
            [s * 1.88, 1.03, t * 0.42],
            [s * 1.11, 1.12, t * 0.42],
          ],
          0.137,
          6,
          t > 0 ? p.steel : p.flow
        );
      }
    const head = part('driveFloat2', 0, 2.64);
    head.addPrism(0, 0, 0, 8, 0.37, 0.27, 0.55, p.slate);
    head.addPrism(0, 0.31, 0, 8, 0.27, 0.32, 0.081, p.ice);
    const prong = new MeshBuilder();
    rib(
      prong,
      [
        [-0.71, 0.46, 0.12, 0.12],
        [0.12, 0.61, 0.23, 0.26],
        [0.82, 0.42, 0.12, 0.114],
      ],
      p.cyan,
      p.white
    );
    radial(head, prong, 3);
    head.addPrism(0, -0.97, 0, 6, 0.178, 0.056, 1.49, p.flow);
    halo(part('driveRotor2', 0, 1.97), p, 1.28);
    const crown = part('tier3');
    dais(crown, p, 1.12, 2.24, 1.59, p.amber);
    crown.addPrism(0, 3.05, 0, 6, 0.12, 0.33, 1.73, p.flow);
    const fin = new MeshBuilder();
    rib(
      fin,
      [
        [1.46, 0.83, 0.62, 0.51],
        [2.37, 0.72, 0.57, 0.54],
        [3.21, 0.54, 0.48, 0.41],
        [4.56, 0.36, 0.14, 0.13],
      ],
      p.slate,
      p.carbon,
      p.cyan,
      p.amber
    );
    radial(crown, fin, 4);
    const rings = part('driveRotor3', 0, 3.31);
    halo(rings, p, 1.12, 0, p.amber);
    halo(rings, p, 1.03, 0.57, p.amber);
    const shelf = new MeshBuilder();
    shelf.addPipe(
      [
        [0.61, 2.23, -0.23],
        [1.87, 1.7, -0.45],
        [2.26, 1.96, -0.58],
      ],
      0.115,
      5,
      p.steel
    );
    shelf.addBox(2.23, 2.05, -0.59, 1.13, 0.19, 1.01, p.carbon);
    paint(shelf, 2.23, 2.166, -0.59, 0.95, 0.82, p.cyan);
    for (let i = 0; i < 3; i++)
      shelf.addPrism(2.23, 2.29 + i * 0.212, -0.59, 4, 0.39 - 0.041 * i, 0.49 - 0.041 * i, 0.205, {
        ...p.white,
        aspectX: 1.39,
      });
    mirror(crown, shelf);
    const vent = part('heatVent', 0, 0.84, -1.34);
    for (let i = 0; i < 4; i++) vent.addBox(0, 0.08 + 0.061 * i, i * 0.13, 0.74, 0.08, 0.08, p.steel);
    part('beacon', 0, 1.18, -1.01).addBox(0, 0, 0, 0.29, 0.097, 0.14, p.beacon);
    return finish(3.64);
  }

  function power() {
    const { body, part, finish } = structure(ctx, p, 'power', 3, 2);
    dais(body, p, 1.82, 0.71);
    dais(body, p, 0.91, 1.15, 0.71, p.flow);
    body.addPrism(0, 1.17, 0, 8, 0.59, 0.48, 0.08, p.ice);
    const arch = new MeshBuilder();
    rib(
      arch,
      [
        [0.2, 1.82, 0.83, 0.89],
        [0.84, 1.41, 0.65, 0.84],
        [1.61, 1.76, 0.61, 0.61],
        [2.83, 1.12, 0.41, 0.32],
        [2.98, 1.04, 0.28, 0.16],
      ],
      p.white,
      p.slate,
      p.team,
      p.cyan
    );
    rib(
      arch,
      [
        [0.2, 2.07, 0.36, 0.61],
        [0.89, 1.79, 0.29, 0.41],
        [1.41, 1.89, 0.24, 0.31],
      ],
      p.carbon,
      p.steel,
      p.flow
    );
    // Keep the open axis of the optical well visible at the diagonal game camera.
    const lugs = new MeshBuilder();
    radial(lugs, arch);
    body.merge(lugs, { scale: [1.04, 1, 0.78] });
    const port = new MeshBuilder();
    rib(
      port,
      [
        [0.2, 2.27, 0.72, 0.93],
        [0.66, 2.04, 0.63, 0.73],
        [0.91, 1.7, 0.56, 0.58],
      ],
      p.steel,
      p.carbon,
      p.cyan
    );
    for (let i = 0; i < 4; i++) port.addBox(0, 0.39 + i * 0.098, 2.65 - i * 0.068, 0.58, 0.051, 0.082, p.ink);
    const sockets = new MeshBuilder();
    radial(sockets, port, 4, diagonal);
    body.merge(sockets, { scale: [1, 1, 0.834] });
    halo(part('turbine', 0, 2), p, 0.74);
    halo(part('turbine2', 0, 2.61), p, 0.88);
    const vent = part('heatVent', 0, 0.72, 1.43);
    for (let i = 0; i < 4; i++) vent.addBox(0, 0.02 * i, i * 0.11, 0.62, 0.053, 0.075, p.white);
    return finish();
  }

  function silo() {
    const { body, part, finish } = structure(ctx, p, 'silo', 2, 3);
    const cargo = part('cargo', 0, 0.72);
    const truss = part('tier2');
    const conduit = part('onlyTier1');
    for (const s of sides)
      for (const t of sides) {
        const x = s * 0.88,
          z = t * 1.42;
        body.addPrism(x, 0.49, z, 8, 0.77, 0.87, 0.58, p.carbon);
        body.addPrism(x, 0.78, z, 8, 0.67, 0.74, 0.11, p.team);
        jewel(cargo, p, x, 1.03, z, 0.705, 2.48, false, 0.71);
        // Smoked panes and continuous side stays are visible above the live fill line.
        truss.addPrism(x, 1.808, z, 8, 0.56, 0.57, 1.97, p.glass);
        for (const sign of sides) {
          truss.addBox(x + 0.53 * sign, 1.82, z + 0.5 * sign * s * t, 0.119, 2.04, 0.119, p.steel);
          truss.addBox(x + 0.53 * sign, 1.63, z + 0.5 * sign * s * t, 0.143, 0.074, 0.143, p.cyan);
        }
        for (let i = 0; i < 3; i++) {
          truss.addPrism(x, 1.01 + 0.63 * i, z, 8, 0.739, 0.763, 0.112, {
            ...p.slate,
            capTop: false,
            capBottom: false,
          });
        }
        truss.addPrism(x, 2.92, z, 8, 0.44, 0.711, 0.33, p.steel);
        truss.addPrism(x, 3.11, z, 8, 0.37, 0.43, 0.06, p.cyan);
        conduit.addPipe(
          [
            [x, 0.48, z + t * 0.65],
            [x, 0.34, z + t * 0.94],
            [x + s * 0.62, 0.34, z + t * 0.71],
            [x + s * 0.78, 0.34, z],
            [x + s * 0.63, 0.47, z],
          ],
          0.081,
          6,
          p.flow
        );
      }
    for (const s of sides) {
      body.addBox(0, 0.49, s * 1.44, 1.61, 0.48, 0.57, p.slate);
      rib(
        truss,
        [
          [0.2, 2.69, 0.41, 0.46],
          [1.28, 2.41, 0.35, 0.38],
          [2.56, 2.41, 0.35, 0.38],
          [3.27, 0.74, 0.35, 0.33],
        ].map(([y, z, w, d]) => [y, z * s, w, d]),
        p.carbon,
        p.steel,
        p.cyan,
        p.cyan
      );
      rib(
        truss,
        [
          [0.2, 0, 0.42, 0.63, 1.67 * s],
          [2.71, 0, 0.36, 0.51, 1.67 * s],
          [3.28, 0, 0.38, 0.38, 0.62 * s],
        ],
        p.slate,
        p.carbon,
        p.team
      );
    }
    truss.addPrism(0, 1.88, 0, 8, 0.73, 0.69, 2.84, p.carbon);
    jewel(part('driveFloat2', 0, 3.926), p, 0, 0, 0, 0.72, 1.82, false, 0.46);
    const valve = part('pressureValve', 0, 0.82, 1.49);
    valve.addPrism(0, 0, 0, 6, 0.26, 0.29, 0.16, p.steel);
    valve.addPrism(0, 0.1, 0, 6, 0.19, 0.21, 0.06, p.beacon);
    return finish(3.09);
  }

  function alloysilo() {
    const { body, part, finish } = structure(ctx, p, 'alloysilo', 3, 2);
    const pods = part('onlyTier1');
    const jackets = part('tier2');
    for (const s of sides)
      for (const t of sides) {
        const x = s * 1.55,
          z = t * 0.89;
        body.addPrism(x, 0.46, z, 6, 0.77, 0.86, 0.54, p.slate);
        body.addPrism(x, 0.72, z, 6, 0.71, 0.78, 0.108, p.team);
        body.addPrism(x, 1.36, z, 6, 0.64, 0.65, 1.29, p.glass);
        pods.addPrism(x, 2.03, z, 6, 0.59, 0.73, 0.18, p.steel);
        pods.addPrism(x, 2.13, z, 6, 0.48, 0.51, 0.06, p.ice);
        for (let i = 0; i < 3; i++) pods.addBox(x, 1.56 + i * 0.11, z + t * 0.569, 0.31, 0.049, 0.044, p.cyan);
        const shell = new MeshBuilder();
        rib(
          shell,
          [
            [0.69, 0.6, 0.57, 0.11],
            [0.92, 0.63, 0.5, 0.12],
            [1.84, 0.64, 0.5, 0.12],
            [2.12, 0.6, 0.57, 0.13],
          ],
          p.steel,
          p.carbon,
          p.cyan
        );
        const sleeve = new MeshBuilder();
        radial(sleeve, shell, 6);
        jackets.merge(sleeve, x, 0, z);
        jackets.addPrism(x, 2.18, z, 6, 0.56, 0.736, 0.31, p.white);
        jackets.addPrism(x, 2.36, z, 6, 0.39, 0.42, 0.069, p.slate);
        jackets.addPrism(x, 2.409, z, 6, 0.27, 0.29, 0.04, p.cyan);
      }
    body.addBox(0, 0.43, 0, 2.14, 0.45, 2.38, p.carbon);
    const ingot = part('ingotCargo', 0, 0.66);
    for (let i = 0; i < 6; i++) {
      ingot.addPrism(0, 0.098 + i * 0.19, 0, 4, 1.02, 1.11, 0.17, { ...p.steel, aspectZ: 1.43 });
    }
    for (const s of sides) {
      pods.addPipe(
        [
          [s * 1.29, 0.53, 1.38],
          [s * 0.84, 0.63, 1.71],
          [s * 0.46, 0.73, 1.71],
          [s * 0.25, 0.45, 1.79],
        ],
        0.093,
        5,
        p.flow
      );
      pods.addPipe(
        [
          [s * 1.21, 0.53, -1.26],
          [s * 0.69, 0.58, -1.61],
          [s * 0.37, 0.33, -1.76],
        ],
        0.12,
        5,
        p.steel
      );
      for (let i = 0; i < 4; i++) body.addBox(s * 1.55, 0.42, (i - 1.5) * 0.154, 0.48, 0.29, 0.071, p.team);
      jackets.addBox(0, 2.01, s * 0.69, 2.89, 0.26, 0.21, p.carbon);
      jackets.addBox(0, 2.11, s * 0.69, 2.84, 0.096, 0.14, p.flow);
    }
    const stack = part('stackerCrane', 0, 2.28, 0, null, 2);
    stack.addBox(0, 0, 0, 0.41, 0.19, 1.68, p.white);
    stack.addBox(0, -0.21, 0, 0.56, 0.29, 0.58, p.slate);
    stack.addPrism(0, 0.17, 0, 6, 0.18, 0.29, 0.23, p.cyan);
    halo(part('driveRotor2', 0, 2.92), p, 0.98);
    return finish(2.57);
  }

  function geotap() {
    const { body, part, finish } = structure(ctx, p, 'geotap', 3, 3);
    dais(body, p, 2.41, 1.21);
    dais(body, p, 1.2, 1.6, 1.21);
    const plinth = new MeshBuilder();
    rib(
      plinth,
      [
        [0.2, 2.69, 0.94, 0.92],
        [0.98, 2.39, 0.97, 0.93],
        [1.55, 1.73, 0.78, 0.72],
        [1.64, 1.42, 0.6, 0.43],
      ],
      p.white,
      p.slate,
      p.team
    );
    rib(
      plinth,
      [
        [0.2, 3, 0.61, 0.26],
        [0.88, 2.78, 0.58, 0.23],
      ],
      p.ink,
      p.carbon
    );
    for (let i = 0; i < 5; i++) plinth.addBox(0, 0.31 + i * 0.11, 3.107 - i * 0.035, 0.51, 0.057, 0.081, p.steel);
    rib(
      plinth,
      [
        [1.31, 0.93, 0.46, 0.36],
        [2.12, 0.71, 0.41, 0.36],
        [2.95, 0.64, 0.33, 0.26],
        [3.23, 0.53, 0.21, 0.21],
      ],
      p.slate,
      p.carbon,
      p.flow
    );
    radial(body, plinth, 4, diagonal * 0.743);
    const base = new MeshBuilder();
    rib(
      base,
      [
        [0.2, 2.38, 0.62, 0.83],
        [0.73, 2.25, 0.54, 0.58],
        [1.191, 2.08, 0.41, 0.43],
      ],
      p.slate,
      p.carbon,
      p.steel
    );
    for (let i = 0; i < 3; i++) base.addBox(0, 0.32 + i * 0.117, 2.752 - 0.057 * i, 0.31, 0.054, 0.057, p.ink);
    radial(body, base, 4, diagonal * 0.743 + diagonal);
    const drill = part('boreHead', 0, 2.14);
    drill.addPrism(0, 0, 0, 8, 0.36, 0.45, 1.49, p.steel);
    for (let i = 0; i < 3; i++) drill.addPrism(0, -0.36 + i * 0.47, 0, 8, 0.47, 0.47, 0.147, p.flow);
    const valve = part('ventValve', 0, 3.24);
    valve.addPrism(0, 0, 0, 6, 0.09, 0.177, 1.54, p.cyan);
    halo(valve, p, 0.61, 0.42);
    const pump = part('pumpArm', 0, 1.23, 1.49);
    pump.addPipe(
      [
        [0, 0, 0],
        [0, 0.13, 0.62],
        [0, -0.24, 1.02],
      ],
      0.156,
      6,
      p.steel
    );
    pump.addBox(0, -0.25, 1.05, 0.41, 0.21, 0.22, p.team);
    return finish();
  }
  return {
    yard: yard(),
    refinery: refinery(),
    extractor: extractor(),
    power: power(),
    silo: silo(),
    alloysilo: alloysilo(),
    geotap: geotap(),
  };
}
