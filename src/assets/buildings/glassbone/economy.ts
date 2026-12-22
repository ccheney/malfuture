/** Glassbone command and processing structures. Each has one landmark that names its job from
 * above: the yard cages a seed crystal, power floats one in rings, the refinery wears a shell. */
import { MeshBuilder } from '../../../engine/meshBuilder.js';
import type { BuildingBuilderContext } from '../primitives.js';
import { gem, plate, symmetric } from './forms.js';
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
  servo,
  sides,
  structure,
  tusk,
} from './architecture.js';

export function buildGlassboneEconomy(ctx: BuildingBuilderContext, p: GlassbonePalette) {
  function yard() {
    const { body, part, finish } = structure(ctx, p, 'yard', 4, 4);
    guideway(body, p, 2.06, 0, 3.7);
    // Tier 1: eight ribs close over the seed crystal of a city.
    const node = part('onlyTier1');
    dais(node, p, 2.72, 0.98);
    dais(node, p, 1.72, 1.46, 0.98, p.gold);
    gem(node, p.cyanGlass, [0, 1.4, 0], [0, 3.95, 0], 0.98, { sides: 8, belly: 0.26, shoulder: 0.6, neck: 0.78 });
    const cage = new MeshBuilder();
    tusk(
      cage,
      [
        [0.2, 3.02, 1.1, 0.95],
        [1.2, 3.0, 0.98, 0.72],
        [2.4, 2.42, 0.72, 0.5],
        [3.35, 1.36, 0, 0.08],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(node, cage, 4, diagonal);
    const flank = new MeshBuilder();
    rib(
      flank,
      [
        [0.9, 2.2, 1.62, 0.95],
        [1.5, 1.86, 1.42, 0.8],
        [2.14, 1.34, 0.78, 0.4],
      ],
      p.team,
      p.steel,
      p.cyan
    );
    radial(node, flank);
    // The front door sits under a bone lintel at the head of the ramp.
    node.addBox(0, 0.56, 2.56, 1.3, 0.72, 0.22, p.ink);
    for (const s of sides) {
      node.addBox(0.31 * s, 0.53, 2.7, 0.52, 0.58, 0.05, p.cyanGlass.mid);
      rib(
        node,
        [
          [0.2, 3.1, 0.24, 1.2, s * 0.86],
          [0.98, 2.72, 0.2, 0.5, s * 0.78],
        ],
        p.white,
        p.steel
      );
    }
    node.addBeveledBox(0, 1, 2.74, 1.86, 0.2, 0.36, 0.06, p.white);
    halo(part('driveRotor1', 0, 3.19), p, 1.3);

    // Tier 2: the cage opens into a winged hall.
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
      city.addPrism(3.05 * s, 0.4, 1.5, 6, 0.36, 0.44, 0.4, p.white);
      gem(city, p.cyanGlass, [3.05 * s, 0.56, 1.5], [3.05 * s, 1.35, 1.5], 0.25);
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
        p.steel
      );
    }
    const tower = part('tier3');
    dais(tower, p, 2.58, 1.03);
    const foot = new MeshBuilder();
    rib(
      foot,
      [
        [0.2, 2.82, 0.95, 1.68],
        [0.96, 2.03, 0.86, 1.61],
        [1.39, 1.46, 0.7, 1.03],
      ],
      p.team,
      p.steel
    );
    tusk(
      foot,
      [
        [0.2, 3.32, 0.78, 0.9],
        [1.25, 3.42, 0.66, 0.64],
        [2.6, 3.24, 0.44, 0.42],
        [3.9, 2.5, 0, 0.06],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(tower, foot, 4, diagonal);
    // Tier 3: four split tines hold the crystal up in the light.
    const split = part('onlyTier3');
    const tine = new MeshBuilder();
    tusk(
      tine,
      [
        [0.84, 1.3, 1.2, 0.8],
        [2.2, 1.82, 1.1, 0.72],
        [3.9, 1.52, 0.78, 0.52],
        [5.4, 1.02, 0.48, 0.32],
        [6.9, 0.3, 0, 0.06],
      ],
      p.white,
      p.cyanGlass.mid,
      p.team
    );
    rib(
      tine,
      [
        [0.2, 2.91, 0.56, 1.46],
        [0.91, 2.25, 0.5, 1.31],
        [1.36, 1.91, 0.34, 0.85],
      ],
      p.steel,
      p.slate,
      p.cyan
    );
    radial(split, tine);
    jewel(part('driveFloat3', 0, 2.64), p, 0, 0, 0, 0.95, 2.63, false, 0.2);
    halo(part('driveRotor3', 0, 4.56), p, 1.86);
    // Tier 4: a lit monolith behind four bone shields.
    const monolith = part('tier4');
    dais(monolith, p, 2.26, 1.72, 1.03, p.gold);
    gem(monolith, p.cyanGlass, [0, 1.7, 0], [0, 6.5, 0], 1.3, { sides: 8, belly: 0.1, shoulder: 0.86, neck: 0.5 });
    const shield = new MeshBuilder();
    tusk(
      shield,
      [
        [1.47, 1.42, 1.86, 0.8],
        [2.5, 1.52, 1.6, 0.66],
        [4.4, 1.12, 1.04, 0.46],
        [5.8, 0.86, 0.56, 0.3],
        [6.55, 0.98, 0, 0.06],
      ],
      p.white,
      p.steel,
      p.team,
      2,
      0.6
    );
    shield.addPipe(
      [
        [-0.52, 4.3, 1.36],
        [0, 4.72, 1.36],
        [0.52, 4.3, 1.36],
      ],
      0.09,
      4,
      p.gold
    );
    rib(
      shield,
      [
        [0.2, 2.93, 0.82, 1.62],
        [1.12, 2.51, 0.76, 1.12],
        [1.7, 1.97, 0.69, 0.94],
        [1.91, 1.64, 0.6, 0.59],
      ],
      p.steel,
      p.slate,
      p.accent
    );
    radial(monolith, shield);
    jewel(part('driveFloat4', 0, 7.45), p, 0, 0, 0, 0.73, 1.91);
    halo(part('holo', 0, 5.85), p, 1.46);
    halo(part('driveRotor4', 0, 7.04), p, 1.62);
    // Small service crane and scanning transceiver share the rear loading apron at all tiers.
    for (const s of sides) {
      body.addPrism(s * 2.58, 0.41, -2.55, 6, 0.36, 0.5, 0.42, p.white);
      body.addPrism(s * 2.58, 0.65, -2.55, 6, 0.26, 0.38, 0.1, p.gold);
    }
    const crane = part('crane', -2.58, 0.66, -2.55);
    crane.addPipe(
      [
        [0, 0, 0],
        [-0.16, 0.51, 0],
        [-0.16, 0.71, 0.47],
      ],
      0.12,
      6,
      p.white
    );
    crane.addBox(-0.16, 0.64, 0.47, 0.2, 0.22, 0.2, p.cyan);
    const radar = part('radar', 2.58, 0.7, -2.55);
    radar.addPrism(0, 0.31, 0, 6, 0.07, 0.14, 0.63, p.steel);
    radar.addBeveledBox(0, 0.61, 0, 0.74, 0.15, 0.17, 0.04, p.white);
    part('beacon', 0.26, 0.62, 0, 'radar').addBox(0, 0, 0, 0.13, 0.17, 0.19, p.beacon);
    return finish(5.33);
  }

  function refinery() {
    const { body, part, finish } = structure(ctx, p, 'refinery', 4, 3);
    guideway(body, p, 1.85, 0.2, 2.75);
    dais(body, p, 1.96, 0.83);
    // The hopper lies open in front, between two bone rails.
    body.addBox(0, 0.4, 1.83, 1.42, 0.37, 1.65, p.shadow);
    paint(body, 0, 0.599, 1.83, 1.26, 1.55, p.cyanGlass.deep);
    const frame = new MeshBuilder();
    rib(
      frame,
      [
        [0.2, 1.97, 0.26, 1.74, 0.87],
        [0.93, 1.42, 0.24, 1.07, 0.87],
        [1.6, 0.95, 0.24, 0.91, 0.87],
      ],
      p.white,
      p.steel
    );
    rib(
      frame,
      [
        [0.2, -0.13, 1.03, 2.25, 1.43],
        [1.2, -0.18, 0.89, 2.1, 1.27],
        [1.75, -0.2, 0.71, 1.6, 1.06],
      ],
      p.steel,
      p.slate,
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
    crusher.addPrism(0, 0, 0, 8, 0.64, 0.69, 0.78, p.cyanGlass.deep);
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
    // Tier 1: overlapping plates step up like the back of an armoured beetle.
    const hood = part('onlyTier1');
    const shell = { side: p.slate, under: p.ink };
    plate(
      hood,
      symmetric([
        [0, 1.92],
        [0.62, 1.66],
        [1.5, 0.7],
        [1.56, -0.1],
        [0, -0.2],
      ]),
      1.62,
      0.3,
      { ...shell, top: p.team, rim: p.white },
      0.16,
      0.16,
      0.16
    );
    plate(
      hood,
      symmetric([
        [0, 1.02],
        [0.68, 0.82],
        [1.72, -0.22],
        [1.74, -1.02],
        [0, -1.02],
      ]),
      1.84,
      0.36,
      { ...shell, top: p.white },
      0.2,
      0.18,
      0.2
    );
    plate(
      hood,
      symmetric([
        [0, 0.1],
        [0.62, -0.1],
        [1.52, -1.0],
        [1.3, -1.78],
        [0.5, -2.14],
        [0, -2.16],
      ]),
      2.12,
      0.42,
      { ...shell, top: p.team, rim: p.white },
      0.2,
      0.18,
      0.2
    );
    rib(
      hood,
      [
        [0.8, -1.2, 2.4, 1.3],
        [2.14, -1.1, 2.3, 1.5],
      ],
      p.slate,
      p.slate
    );
    gem(hood, p.cyanGlass, [0, 2.5, -1.7], [0, 2.52, -0.3], 0.28, { squash: 0.7, belly: 0.4, spin: Math.PI / 6 });
    const works = new MeshBuilder();
    // Tall reagent crystals, each gripped by three bone claws.
    const tank = new MeshBuilder();
    tank.addPrism(0, 0.45, 0, 8, 0.78, 0.92, 0.5, p.white);
    tank.addPrism(0, 0.73, 0, 8, 0.66, 0.7, 0.08, p.gold);
    gem(tank, p.cyanGlass, [0, 0.72, 0], [0, 3.5, 0], 0.6, { belly: 0.14, shoulder: 0.72, neck: 0.86, base: 0.8 });
    const claw = new MeshBuilder();
    tusk(
      claw,
      [
        [0.4, 0.78, 0.46, 0.34],
        [1.2, 0.86, 0.38, 0.26],
        [2.1, 0.7, 0, 0.05],
      ],
      p.white,
      p.steel
    );
    radial(tank, claw, 3, Math.PI);
    works.merge(tank, 2.62, 0, -0.42);
    for (let i = 0; i < 3; i++)
      works.addBeveledBox(1.95, 0.5, -1.36 - 0.42 * i, 1.3, 0.56, 0.33, 0.08, i === 1 ? p.team : p.steel);
    works.addPipe(
      [
        [2.4, 0.5, 0.33],
        [2.2, 0.4, 1.48],
        [1.62, 0.4, 1.87],
        [0.84, 0.4, 1.87],
      ],
      0.11,
      6,
      p.gold
    );
    mirror(hood, works);
    for (const s of sides) aerial(hood, p, s * 0.72, 2.5, -1.7, s > 0 ? 0.85 : 1.15);

    const tier = part('tier2');
    const dock = new MeshBuilder();
    dock.addBox(2.19, 0.5, 0, 1.69, 0.3, 0.63, p.slate);
    dock.addPrism(2.94, 0.6, 0, 8, 0.82, 0.94, 0.5, { ...p.white, aspectZ: 1.15 });
    paint(dock, 2.94, 0.87, 0, 0.98, 1.1, p.team);
    for (const s of sides) paint(dock, 2.94 + 0.4 * s, 0.885, 0, 0.08, 0.9, p.strobe);
    paint(dock, 2.94, 0.885, 0, 0.36, 0.42, p.cyan);
    mirror(tier, dock);
    dais(tier, p, 1.56, 2.05, 1.64);
    const drum = part('driveRotor', 0, 2.61, 0, null, 2);
    drum.addPrism(0, 0, 0, 8, 1.11, 1.18, 1.11, p.cyanGlass.deep);
    const vane = new MeshBuilder();
    rib(
      vane,
      [
        [-0.57, 1.11, 0.66, 0.18],
        [0.36, 1.07, 0.59, 0.18],
        [0.58, 0.91, 0.54, 0.24],
      ],
      p.white,
      p.steel,
      p.cyan
    );
    radial(drum, vane, 8, Math.PI / 8);
    drum.addPrism(0, 0.6, 0, 8, 0.8, 0.94, 0.12, p.gold);
    gem(drum, p.cyanGlass, [0, 0.6, 0], [0, 1.24, 0], 0.62, { sides: 8, belly: 0.14, shoulder: 0.5, neck: 0.62 });
    const fin = new MeshBuilder();
    tusk(
      fin,
      [
        [0.2, 2.42, 0.95, 0.9],
        [1.3, 2.5, 0.84, 0.7],
        [2.9, 2.36, 0.62, 0.48],
        [4.4, 1.66, 0, 0.07],
      ],
      p.white,
      p.cyanGlass.mid,
      p.team
    );
    radial(tier, fin, 4, diagonal * 0.78);
    plate(
      tier,
      symmetric([
        [0, 2.12],
        [0.5, 1.98],
        [1.7, 0.5],
        [1.6, 0.1],
        [0, 0.1],
      ]),
      1.76,
      0.32,
      { ...shell, top: p.team, rim: p.white },
      0.16
    );
    const crown = part('tier3');
    dais(crown, p, 0.95, 3.87, 3.14, p.amber);
    dais(crown, p, 0.64, 4.82, 3.87);
    const spine = new MeshBuilder();
    tusk(
      spine,
      [
        [1.89, 1.3, 0.5, 0.42],
        [3.5, 1.24, 0.46, 0.4],
        [5.3, 0.62, 0, 0.06],
      ],
      p.white,
      p.steel,
      p.amber
    );
    jewel(spine, p, 0, 3.6, 2.72, 0.28, 1.7, false, 0.4);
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
        0.13,
        7,
        p.gold
      );
      crown.addPipe(
        [
          [s * 1.09, 2.11, -0.79],
          [s * 1.61, 2.54, -1.16],
          [s * 1.65, 3.35, -1.16],
          [s * 0.58, 3.62, -0.35],
        ],
        0.12,
        6,
        p.gold
      );
    }
    jewel(part('driveFloat3', 0, 6.1), p, 0, 0, 0, 0.55, 1.91);
    const rings = part('driveRotor3', 0, 5.85);
    halo(rings, p, 1.4);
    halo(rings, p, 0.95, -0.5, p.amber);
    part('beacon', 0, 1.62, 1.82).addBox(0, 0, 0, 0.5, 0.1, 0.09, p.beacon);
    return finish(4.2);
  }

  function extractor() {
    const { body, part, finish } = structure(ctx, p, 'extractor', 3, 2);
    guideway(body, p, 1.07, 0.78, 1.75);
    dais(body, p, 1.61, 0.84, 0.2, p.amber);
    // A pool of molten scrap turns under four bone tongs.
    const drum = part('kilnDrum', 0, 0.85);
    drum.addPrism(0, 0, 0, 12, 1.16, 1.22, 0.14, p.gold);
    ring(drum, 1.04, 0.085, 1.0, p.amberGlass.deep, 12);
    ring(drum, 0.86, 0.095, 0.2, p.amber, 12, 0, true);
    ring(drum, 0.5, 0.095, 0.16, p.amberGlass.mid, 12, 0, true);
    const cargo = part('hopperCargo', 0, 0.92);
    for (let i = 0; i < 6; i++)
      cargo.addBox(Math.sin(i) * 0.63, 0.19, Math.cos(i) * 0.63, 0.23, 0.25 + 0.071 * i, 0.25, {
        ...(i % 3 ? p.steel : p.gold),
        rot: [0, i, 0.14],
      });
    const intake = new MeshBuilder();
    rib(
      intake,
      [
        [0.2, 1.41, 0.26, 0.81, 0.63],
        [0.89, 1.3, 0.24, 0.78, 0.58],
        [1.23, 1.28, 0.3, 0.61, 0.42],
      ],
      p.white,
      p.steel,
      p.team
    );
    mirror(body, intake);
    body.addBeveledBox(0, 1.13, 1.32, 1.02, 0.28, 0.6, 0.08, p.team);
    body.addBox(0, 1.1, 1.63, 0.56, 0.12, 0.05, p.flow);
    const tray = part('onlyTier1');
    const tong = new MeshBuilder();
    tusk(
      tong,
      [
        [0.2, 1.78, 0.86, 0.72],
        [1.0, 1.9, 0.76, 0.58],
        [1.75, 1.56, 0.52, 0.42],
        [2.42, 0.74, 0, 0.07],
      ],
      p.white,
      p.amberGlass.mid,
      p.team
    );
    radial(tray, tong, 4, diagonal);
    const arm = new MeshBuilder();
    servo(arm, p);
    for (const s of sides) {
      tray.addPrism(s * 2.18, 0.54, 0, 6, 0.26, 0.46, 0.68, p.white);
      tray.merge(arm, { pos: [s * 2.18, 0.96, 0], scale: [-s * 0.96, 0.93, 0.82] });
    }
    const tier = part('tier2');
    const casing = new MeshBuilder();
    tusk(
      casing,
      [
        [0.21, 1.72, 0.95, 0.9],
        [1.0, 1.72, 0.86, 0.72],
        [1.6, 1.36, 0.74, 0.6],
        [1.86, 0.94, 0.54, 0.4],
      ],
      p.white,
      p.steel,
      p.team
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
          t > 0 ? p.steel : p.gold
        );
      }
    const head = part('driveFloat2', 0, 2.64);
    head.addPrism(0, 0, 0, 8, 0.4, 0.3, 0.55, p.white);
    head.addPrism(0, 0.31, 0, 8, 0.3, 0.36, 0.1, p.gold);
    const prong = new MeshBuilder();
    tusk(
      prong,
      [
        [-0.71, 0.4, 0.14, 0.14],
        [0.12, 0.62, 0.32, 0.26],
        [0.95, 0.4, 0, 0.05],
      ],
      p.white,
      p.amberGlass.mid
    );
    radial(head, prong, 3);
    gem(head, p.amberGlass, [0, -0.2, 0], [0, -1.7, 0], 0.22, { belly: 0.2 });
    halo(part('driveRotor2', 0, 1.97), p, 1.28, 0, p.amber);
    const crown = part('tier3');
    dais(crown, p, 1.12, 2.24, 1.59, p.amber);
    gem(crown, p.amberGlass, [0, 2.2, 0], [0, 4.3, 0], 0.42, { belly: 0.2, shoulder: 0.66 });
    const fin = new MeshBuilder();
    tusk(
      fin,
      [
        [1.46, 0.92, 0.72, 0.5],
        [2.6, 0.9, 0.6, 0.42],
        [3.6, 0.72, 0.42, 0.3],
        [4.7, 0.3, 0, 0.05],
      ],
      p.white,
      p.steel,
      p.team
    );
    radial(crown, fin, 4);
    const rings = part('driveRotor3', 0, 3.31);
    halo(rings, p, 1.24, 0, p.amber);
    halo(rings, p, 1.1, 0.62, p.amber);
    const shelf = new MeshBuilder();
    shelf.addPipe(
      [
        [0.61, 2.23, -0.23],
        [1.87, 1.7, -0.45],
        [2.26, 1.96, -0.58],
      ],
      0.13,
      5,
      p.steel
    );
    shelf.addBeveledBox(2.23, 2.05, -0.59, 1.13, 0.22, 1.01, 0.07, p.team);
    for (let i = 0; i < 3; i++)
      shelf.addPrism(2.23, 2.27 + i * 0.212, -0.59, 4, 0.39 - 0.041 * i, 0.49 - 0.041 * i, 0.205, {
        ...(i === 1 ? p.gold : p.steel),
        aspectX: 1.39,
      });
    mirror(crown, shelf);
    const vent = part('heatVent', 0, 0.84, -1.34);
    for (let i = 0; i < 4; i++) vent.addBox(0, 0.08 + 0.061 * i, i * 0.13, 0.74, 0.08, 0.08, p.white);
    part('beacon', 0, 1.18, -1.01).addBox(0, 0, 0, 0.29, 0.097, 0.14, p.beacon);
    return finish(3.64);
  }

  function power() {
    const { body, part, finish } = structure(ctx, p, 'power', 3, 2);
    dais(body, p, 1.8, 0.71);
    dais(body, p, 0.98, 1.1, 0.71, p.flow);
    // The largest free crystal on the field, held by rings and four curved tusks.
    gem(body, p.cyanGlass, [0, 1.06, 0], [0, 3.36, 0], 0.72, { belly: 0.36, shoulder: 0.62, neck: 0.84, base: 0.34 });
    const arch = new MeshBuilder();
    tusk(
      arch,
      [
        [0.2, 1.86, 0.94, 0.9],
        [1.0, 1.9, 0.84, 0.68],
        [2.05, 1.8, 0.62, 0.46],
        [3.12, 1.02, 0, 0.07],
      ],
      p.white,
      p.steel,
      p.team
    );
    const lugs = new MeshBuilder();
    radial(lugs, arch);
    body.merge(lugs, { scale: [1.1, 1, 0.8] });
    const port = new MeshBuilder();
    rib(
      port,
      [
        [0.2, 2.24, 0.86, 0.93],
        [0.72, 2.04, 0.76, 0.76],
        [1.02, 1.66, 0.62, 0.52],
      ],
      p.team,
      p.steel,
      p.cyan
    );
    const sockets = new MeshBuilder();
    radial(sockets, port, 4, diagonal);
    body.merge(sockets, { scale: [1, 1, 0.834] });
    halo(part('turbine', 0, 1.84), p, 1.12);
    halo(part('turbine2', 0, 2.5), p, 0.98);
    const vent = part('heatVent', 0, 0.76, 1.2);
    for (let i = 0; i < 4; i++) vent.addBox(0, 0.02 * i, i * 0.11, 0.62, 0.07, 0.08, p.steel);
    return finish();
  }

  function silo() {
    const { body, part, finish } = structure(ctx, p, 'silo', 2, 3);
    const cargo = part('cargo', 0, 0.72);
    const truss = part('tier2');
    const conduit = part('onlyTier1');
    // Four bone hands close round four crystals. The crystals rise and fall with the store.
    const hand = new MeshBuilder();
    hand.addPrism(0, 0.36, 0, 8, 0.8, 0.86, 0.32, p.slate);
    hand.addPrism(0, 0.6, 0, 8, 0.7, 0.82, 0.16, p.team);
    hand.addPrism(0, 0.7, 0, 8, 0.6, 0.62, 0.05, p.cyan);
    const finger = new MeshBuilder();
    tusk(
      finger,
      [
        [0.24, 0.74, 0.52, 0.36],
        [0.9, 0.84, 0.44, 0.26],
        [1.65, 0.78, 0.28, 0.18],
        [2.2, 0.5, 0, 0.05],
      ],
      p.white,
      p.steel,
      undefined,
      1
    );
    radial(hand, finger, 4, diagonal);
    const collar = new MeshBuilder();
    for (const y of [1.62, 2.44])
      collar.addPrism(0, y, 0, 8, 0.8, 0.8, 0.15, { ...p.gold, capTop: false, capBottom: false });
    for (const s of sides) collar.addBeveledBox(s * 0.78, 1.8, 0, 0.16, 1.9, 0.3, 0.05, p.white);
    collar.addPrism(0, 2.86, 0, 8, 0.44, 0.82, 0.34, p.white);
    collar.addPrism(0, 3.06, 0, 8, 0.32, 0.42, 0.1, p.team);
    for (const s of sides)
      for (const t of sides) {
        const x = s * 0.88,
          z = t * 1.42;
        body.merge(hand, x, 0, z);
        gem(cargo, p.cyanGlass, [x, -0.02, z], [x, 2.34, z], 0.62, {
          belly: 0.16,
          shoulder: 0.66,
          neck: 0.82,
          base: 0.7,
          spin: s * t * 0.3,
        });
        truss.merge(collar, x, 0, z);
      }
    for (const s of sides) {
      conduit.addPipe(
        [
          [s * 0.3, 0.3, 2.3],
          [s * 0.18, 0.3, 0.7],
          [s * 0.18, 0.3, -0.7],
          [s * 0.3, 0.3, -2.3],
        ],
        0.1,
        6,
        s > 0 ? p.gold : p.flow
      );
      tusk(
        truss,
        [
          [0.2, 0, 0.5, 0.66, 1.62 * s],
          [1.8, 0, 0.42, 0.56, 1.74 * s],
          [2.9, 0, 0.36, 0.46, 1.2 * s],
          [3.3, 0, 0.3, 0.4, 0.5 * s],
        ],
        p.white,
        p.white,
        p.team
      );
      const stay = new MeshBuilder();
      tusk(
        stay,
        [
          [0.2, 2.6, 0.5, 0.46],
          [1.6, 2.72, 0.42, 0.4],
          [2.9, 1.9, 0.36, 0.34],
          [3.3, 0.7, 0.3, 0.3],
        ],
        p.white,
        p.steel,
        p.team
      );
      truss.merge(stay, 0, 0, 0, 0, s > 0 ? 0 : Math.PI);
    }
    truss.addPrism(0, 1.78, 0, 8, 0.52, 0.6, 3.1, p.steel);
    truss.addPrism(0, 3.3, 0, 8, 0.6, 0.8, 0.2, p.gold);
    jewel(part('driveFloat2', 0, 4.02), p, 0, 0, 0, 0.66, 1.72, false, 0.2);
    const valve = part('pressureValve', 0, 0.82, 1.49);
    valve.addPrism(0, -0.26, 0, 6, 0.2, 0.24, 0.6, p.white);
    valve.addPrism(0, 0.04, 0, 6, 0.26, 0.29, 0.1, p.gold);
    valve.addPrism(0, 0.12, 0, 6, 0.19, 0.21, 0.08, p.beacon);
    return finish(3.09);
  }

  function alloysilo() {
    const { body, part, finish } = structure(ctx, p, 'alloysilo', 3, 2);
    const pods = part('onlyTier1');
    const jackets = part('tier2');
    // Metal, not crystal: ribbed blue casks with bone crowns round a gold ingot well.
    const cask = new MeshBuilder();
    cask.addPrism(0, 0.44, 0, 6, 0.78, 0.86, 0.5, p.white);
    cask.addPrism(0, 0.73, 0, 6, 0.7, 0.7, 0.1, p.gold);
    cask.addPrism(0, 1.32, 0, 6, 0.64, 0.64, 1.12, p.team);
    const cap = new MeshBuilder();
    cap.addPrism(0, 1.9, 0, 6, 0.78, 0.7, 0.14, p.white);
    cap.addPrism(0, 2.08, 0, 6, 0.44, 0.78, 0.24, p.white);
    cap.addPrism(0, 2.22, 0, 6, 0.3, 0.36, 0.1, p.gold);
    const fang = new MeshBuilder();
    tusk(
      fang,
      [
        [0.4, 0.72, 0.3, 0.26],
        [1.2, 0.76, 0.26, 0.2],
        [1.9, 0.72, 0.2, 0.18],
        [2.36, 0.5, 0, 0.05],
      ],
      p.white,
      p.steel,
      undefined,
      1
    );
    radial(cap, fang, 3);
    const jacket = new MeshBuilder();
    const slat = new MeshBuilder();
    rib(
      slat,
      [
        [0.69, 0.6, 0.57, 0.14],
        [0.92, 0.65, 0.5, 0.16],
        [1.84, 0.66, 0.5, 0.16],
        [2.12, 0.6, 0.57, 0.16],
      ],
      p.white,
      p.steel,
      p.amberGlass.mid
    );
    radial(jacket, slat, 6);
    jacket.addPrism(0, 2.24, 0, 6, 0.5, 0.8, 0.34, p.white);
    jacket.addPrism(0, 2.46, 0, 6, 0.4, 0.46, 0.12, p.gold);
    gem(jacket, p.amberGlass, [0, 2.48, 0], [0, 2.94, 0], 0.27);
    for (const s of sides) {
      for (const t of sides) {
        const [x, z] = [s * 1.6, t * 0.92];
        body.merge(cask, x, 0, z);
        const turn = s > 0 ? -Math.PI / 2 : Math.PI / 2;
        pods.merge(cap, x, 0, z, 0, turn);
        jackets.merge(jacket, x, 0, z);
      }
      pods.addPipe(
        [
          [s * 1.2, 0.5, 1.36],
          [s * 0.84, 0.4, 1.62],
          [s * 0.3, 0.4, 1.62],
        ],
        0.1,
        5,
        p.gold
      );
      jackets.addBeveledBox(0, 2.05, s * 0.72, 2.3, 0.26, 0.28, 0.07, p.white);
      jackets.addBox(0, 2.19, s * 0.72, 1.9, 0.04, 0.1, p.amber);
      rib(
        body,
        [
          [0.2, 0, 0.3, 1.5, s * 0.92],
          [0.86, 0, 0.24, 1.3, s * 0.86],
        ],
        p.white,
        p.steel
      );
    }
    plate(
      body,
      symmetric([
        [0, 1.36],
        [0.62, 1.2],
        [0.82, 0.6],
        [0.82, -0.6],
        [0.62, -1.2],
        [0, -1.36],
      ]),
      0.18,
      0.46,
      { top: p.deck, rim: p.gold, side: p.slate },
      0.1,
      0.04
    );
    const ingot = part('ingotCargo', 0, 0.66);
    for (let i = 0; i < 6; i++)
      ingot.addPrism(0, 0.098 + i * 0.19, 0, 4, 0.86, 0.96, 0.17, { ...(i % 2 ? p.steel : p.gold), aspectZ: 1.43 });
    const stack = part('stackerCrane', 0, 2.28, 0, null, 2);
    stack.addBeveledBox(0, 0, 0, 0.44, 0.22, 1.68, 0.06, p.white);
    stack.addBox(0, -0.21, 0, 0.56, 0.29, 0.58, p.team);
    stack.addPrism(0, 0.17, 0, 6, 0.18, 0.29, 0.23, p.gold);
    halo(part('driveRotor2', 0, 2.92), p, 0.98, 0, p.amber);
    return finish(2.57);
  }

  function geotap() {
    const { body, part, finish } = structure(ctx, p, 'geotap', 3, 3);
    // Heat, not light: amber runs up the bore between four hooked bone anchors.
    dais(body, p, 2.3, 1.05, 0.2, p.amber);
    dais(body, p, 1.2, 1.5, 1.05, p.gold);
    const anchor = new MeshBuilder();
    rib(
      anchor,
      [
        [0.2, 2.62, 1.16, 0.95],
        [1.0, 2.42, 1.08, 0.9],
        [1.6, 1.78, 0.86, 0.7],
        [1.72, 1.4, 0.6, 0.4],
      ],
      p.team,
      p.steel
    );
    tusk(
      anchor,
      [
        [0.2, 3.0, 0.62, 0.6],
        [1.3, 2.84, 0.62, 0.5],
        [2.4, 2.1, 0.5, 0.4],
        [3.3, 1.02, 0, 0.07],
      ],
      p.white,
      p.amberGlass.mid
    );
    radial(body, anchor, 4, diagonal);
    const vent = new MeshBuilder();
    rib(
      vent,
      [
        [0.2, 2.42, 0.86, 0.7],
        [0.8, 2.3, 0.76, 0.52],
        [1.16, 2.06, 0.6, 0.36],
      ],
      p.white,
      p.steel
    );
    for (let i = 0; i < 3; i++) vent.addBox(0, 0.36 + i * 0.16, 2.78 - 0.055 * i, 0.42, 0.075, 0.06, p.amber);
    radial(body, vent);
    const drill = part('boreHead', 0, 2.14);
    drill.addPrism(0, 0, 0, 8, 0.4, 0.5, 1.49, p.steel);
    for (let i = 0; i < 3; i++) {
      drill.addPrism(0, -0.4 + i * 0.47, 0, 8, 0.56, 0.6, 0.2, p.amberGlass.mid);
      drill.addPrism(0, -0.27 + i * 0.47, 0, 8, 0.5, 0.56, 0.06, p.gold);
    }
    const valve = part('ventValve', 0, 3.24);
    gem(valve, p.amberGlass, [0, -0.42, 0], [0, 0.86, 0], 0.34, { belly: 0.3, shoulder: 0.56 });
    halo(valve, p, 0.74, 0.1, p.amber);
    const pump = part('pumpArm', 0, 1.23, 1.49);
    pump.addPipe(
      [
        [0, 0, 0],
        [0, 0.13, 0.62],
        [0, -0.24, 1.02],
      ],
      0.17,
      6,
      p.white
    );
    pump.addBeveledBox(0, -0.25, 1.05, 0.5, 0.26, 0.28, 0.06, p.gold);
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
