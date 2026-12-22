import type { BuildingBuilderContext } from '../primitives.js';
import { Foundry, sides, site, TAU } from './foundry.js';
import type { IronbloomPalette } from './palette.js';

// Sheet 07. Revolve the back and face of the reflector as a single shell.
// A triad of brass feed supports, radial seams and edge lamps follow its tilt.
function radar(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'radar', 3, 2);
  b.turn(0, 0.2, 0, 8, [
    [0, 1.62, p.steel],
    [0.2, 1.54, p.steel],
    [0.72, 1.4, p.iron],
    [0.76, 1.5, p.steel],
    [0.86, 1.5, p.chalk],
    [1.05, 1.24, p.red],
    [1.05, 0, p.red],
  ]);
  b.door(0, 0.2, 1.39, 0.84, 0.85);
  for (const s of sides) {
    b.hall(s * 2.04, 0.2, -0.23, 1.01, 0.81, 1.46, p.plate, 0.17);
    b.feed(2.06 * s, 0.71, 0.91, 0.52);
    for (const k of sides) {
      b.addPrism(s * 2.04, 1.19, -0.23 + k * 0.31, 6, 0.09, 0.17, 0.51, p.bronze);
      b.addPrism(s * 2.04, 1.44, -0.23 + k * 0.31, 6, 0.11, 0.12, 0.13, p.rim);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * TAU) / 8;
    b.addBox(Math.sin(a) * 1.53, 0.68, Math.cos(a) * 1.53, 0.16, 0.95, 0.27, { ...p.iron, rot: [-0.22, a, 0] });
    b.addBox(Math.sin(a) * 1.55, 0.72, Math.cos(a) * 1.55, 0.093, 0.2, 0.13, p.lava);
  }
  const base = part('azimuthBase', [0, 1.25, 0]);
  base.turn(0, 0, 0, 10, [
    [0, 1.02, p.iron],
    [0.19, 0.89, p.red],
    [0.27, 0.72, p.steel],
    [0.27, 0, p.plate],
  ]);
  for (const s of sides) {
    base.shell(0.39 * s, 0.26, 0, 0.45, 1.32, 0.87, p.red, 0.095, 0.105);
    base.addPrism(s * 0.43, 1.57, 0, 8, 0.26, 0.26, 0.35, { ...p.bronze, axis: 'x' });
    base.addPrism(s * 0.6, 1.57, 0, 8, 0.14, 0.14, 0.13, { ...p.rim, axis: 'x' });
  }
  const dish = part('dish', [0, 1.57, 0], 'azimuthBase');
  const bowl = new Foundry(p),
    tilt = 0.91;
  bowl.turn(0, 0, 0, 16, [
    [-0.13, 0, p.iron],
    [-0.13, 0.37, p.steel],
    [0.13, 0.52, p.gold],
    [0.26, 1.08, p.red],
    [0.54, 1.73, p.red],
    [0.63, 1.84, p.steel],
    [0.74, 1.84, p.red],
    [0.74, 1.7, p.red],
    [0.5, 1.31, p.chalk],
    [0.31, 0.68, p.chalk],
    [0.27, 0.26, p.gold],
    [0.27, 0, p.seam],
  ]);
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) * TAU) / 16,
      x = Math.cos(a),
      z = Math.sin(a);
    if (i % 2 === 0) {
      bowl.line([x * 0.18, 0.28, z * 0.18], [x * 0.94, 0.41, z * 0.94], 0.022, p.iron);
      bowl.line([x * 0.94, 0.41, z * 0.94], [x * 1.73, 0.75, z * 1.73], 0.022, p.iron);
      bowl.addBox(x * 1.76, 0.75, z * 1.76, 0.08, 0.08, 0.08, p.running);
    }
    bowl.line([x * 0.34, 0.013, z * 0.34], [x * 1.67, 0.47, z * 1.67], 0.046, p.steel);
  }
  bowl.hoop(0, 0.5, 0, 1.3, 0.041, 0.033, p.steel, 16);
  bowl.hoop(0, 0.31, 0, 0.6, 0.041, 0.033, p.iron, 16);
  for (let i = 0; i < 3; i++) {
    const a = (i * TAU) / 3;
    bowl.line([1.17 * Math.cos(a), 0.41, 1.17 * Math.sin(a)], [0, 1.48, 0], 0.058, p.brass);
  }
  bowl.addPrism(0, 1.5, 0, 8, 0.11, 0.17, 0.39, p.iron);
  dish.merge(bowl, 0, 0, 0, tilt);
  part('uplinkCore', [0, Math.cos(tilt) * 1.74, Math.sin(tilt) * 1.74], 'dish').addPrism(
    0,
    0,
    0,
    6,
    0.079,
    0.138,
    0.21,
    p.hot
  );
  return finish();
}

function tech(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'tech', 4, 3);
  b.courses(
    -0.33,
    0.2,
    0.29,
    5.3,
    3.97,
    0.47,
    [
      [0, 0.05, p.steel],
      [0.22, 0, p.steel],
      [0.9, -0.04, p.iron],
      [0.93, 0.06, p.steel],
      [1.07, 0.06, p.chalk],
    ],
    p.iron
  );
  b.door(-0.33, 0.2, 2.23, 1.34, 0.87);
  b.ladder(0.76, 0.2, 2.34, 1.12);
  b.rail(-0.34, 1.27, 2.08, 4.33);
  b.rail(-2.76, 1.27, 0.29, 2.88, true);
  b.hall(0.23, 0.2, -1.72, 5.72, 2.04, 1.59, p.plate, 0.29);
  b.hall(-2.51, 0.2, -0.93, 1.44, 2.45, 2.24, p.iron, 0.24);
  b.window(-2.51, 2.05, 0.21, 1.13, 0.34, 3);
  b.grille(-2.51, 2.65, -0.93, 0.56, 0.86);
  b.hall(2.59, 0.2, -0.43, 1.45, 2.52, 3.54, p.iron, 0.31);
  b.window(2.59, 2.06, 1.35, 1.11, 0.53, 3);
  b.chimney(1.91, 2.24, -1.76, 0.31, 1.83);
  b.chimney(2.81, 2.72, -1.55, 0.34, 1.61);
  for (const x of [-2.32, -1.84, 1.34, 1.77, 2.81]) b.feed(x, 0.94, x > 2 ? 2.05 : 2.51, 0.93, p.plate);
  const x = -0.33,
    z = 0.37;
  b.turn(x, 1.27, z, 12, [
    [0, 1.6, p.steel],
    [0.24, 1.44, p.red],
    [0.4, 1.3, p.red],
    [0.4, 0.93, p.chalk],
    [0.28, 0.86, p.bronze],
    [0.28, 0, p.lava],
  ]);
  for (const s of sides)
    b.pipe(
      [
        [x, 3.86, z],
        [x + 0.57 * s, 4.11, z - 0.43],
        [x + 0.83 * s, 4.11, -0.93],
        [x + 0.85 * s, 3.84, -1.34],
        [x + 0.85 * s, 2.21, -1.34],
      ],
      0.151,
      p.plate
    );
  b.turn(x, 3.54, z, 12, [
    [0, 0.8, p.steel],
    [0.08, 0.92, p.steel],
    [0.2, 0.92, p.chalk],
    [0.5, 0.42, p.red],
    [0.62, 0.3, p.gold],
    [0.62, 0, p.gold],
  ]);
  const core = part('researchCore', [x, 2.49, z]);
  core.turn(0, 0, 0, 10, [
    [-0.83, 0, p.hot],
    [-0.62, 0.58, p.lava],
    [-0.33, 0.39, p.pulse],
    [0, 0.71, p.hot],
    [0.32, 0.41, p.lava],
    [0.62, 0.57, p.pulse],
    [0.83, 0, p.hot],
  ]);
  for (const inside of [false, true]) {
    const r = inside ? 1.31 : 1.49;
    const ring = part(inside ? 'innerRing' : 'ring', [x, inside ? 2.28 : 3.35, z]);
    ring.turn(0, 0, 0, 12, [
      [-0.21, r - 0.37, p.steel],
      [-0.21, r - 0.07, p.steel],
      [-0.13, r, p.steel],
      [0.14, r, inside ? p.gold : p.red],
      [0.19, r - 0.09, p.chalk],
      [0.19, r - 0.36, inside ? p.gold : p.red],
      [0.06, r - 0.42, p.lava],
      [-0.21, r - 0.37, p.bronze],
    ]);
    for (let i = 0; i < 6; i++) {
      const a = (i * TAU) / 6;
      ring.addBox(Math.sin(a) * r * 0.97, 0, Math.cos(a) * r * 0.97, 0.42, 0.09, 0.086, { ...p.hot, rot: [0, a, 0] });
    }
  }
  return finish([
    [1.91, 4.07, -1.76],
    [2.81, 4.33, -1.55],
  ]);
}

// Sheet 06. A tapered steel lattice with downward ceramic insulator strings.
function pylon(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'relay_pylon', 1, 1, false);
  const width = (y: number) => 0.11 + 0.34 * (1 - y / 4.32) ** 2;
  for (const s of sides) {
    for (const v of sides) {
      for (let i = 0; i < 6; i++) {
        const h = 0.2 + i * 0.67,
          k = h + 0.67;
        b.line([s * width(h), h, v * width(h)], [s * width(k), k, v * width(k)], 0.06, i % 2 ? p.chalk : p.red);
        b.line([s * width(h), h, v * width(h)], [-s * width(k), k, v * width(k)], 0.027, p.iron);
        b.line([s * width(h), h, v * width(h)], [s * width(k), k, -v * width(k)], 0.027, p.iron);
      }
      b.addBox(s * 0.43, 0.29, v * 0.43, 0.17, 0.18, 0.17, p.steel);
    }
    b.shell(s * 0.66, 0.2, -0.43, 0.37, 0.62, 0.67, p.plate, 0.056);
    b.shell(s * 0.66, 0.82, -0.43, 0.42, 0.18, 0.72, p.red, 0.06, 0.07);
    b.pipe(
      [
        [s * 0.66, 0.9, -0.43],
        [s * 0.82, 1.38, -0.19],
        [s * 0.82, 2.34, 0],
      ],
      0.027,
      p.seam
    );
    for (const h of [2.9, 3.86]) {
      b.line([s * 0.84, h, 0], [0, h + 0.37, 0], 0.039, p.plate);
      b.addPrism(s * 0.81, h - 0.24, 0, 6, 0.068, 0.068, 0.49, p.copper);
      for (let j = 0; j < 3; j++) b.addPrism(s * 0.81, h - 0.14 - j * 0.12, 0, 6, 0.089, 0.103, 0.069, p.hot);
    }
  }
  for (const h of [2.9, 3.86]) b.addBox(0, h, 0, 1.78, 0.13, 0.2, p.red);
  const core = part('tetherCore', [0, 2.01, 0]);
  core.addPrism(0, 0, 0, 6, 0.055, 0.088, 1.45, p.lava);
  part('ring', [0, 3.41, 0]).hoop(0, 0, 0, 0.23, 0.068, 0.086, p.gold, 8);
  b.addPrism(0, 4.42, 0, 6, 0.032, 0.127, 0.63, p.rim);
  part('emitterTip', [0, 4.75, 0]).addPrism(0, 0, 0, 6, 0.055, 0.096, 0.18, p.pilot);
  return finish();
}

// One battered storey of the furnace. Every face carries raked buttresses, lit slots and a red shoulder.
function terrace(b: Foundry, y: number, w: number, h: number, level: number) {
  const p = b.p;
  const top = y + h;
  b.courses(
    0,
    y,
    0,
    w,
    w,
    0.5,
    [
      [0, 0, p.steel],
      [0.3, -0.06, p.steel],
      [h * 0.66, -0.2, p.iron],
      [h * 0.68, -0.06, p.steel],
      [h * 0.76, -0.06, p.chalk],
      [h, -0.44, p.red],
    ],
    p.iron
  );
  for (let i = 0; i < 4; i++) {
    const face = new Foundry(p);
    const z = w / 2;
    for (const s of sides) {
      const x = s * w * 0.29;
      face.profile(
        x - 0.24,
        x + 0.24,
        [
          [z - 0.6, y],
          [z + (level ? 0.12 : 0.32), y],
          [z + (level ? 0.06 : 0.22), y + h * 0.4],
          [z - 0.32, top + 0.16],
          [z - 0.6, top + 0.16],
        ],
        [p.steel, p.steel, p.red, p.chalk, p.steel],
        p.steel
      );
      face.addBox(s * (z - 0.78), y + h * 0.36, z - 0.1, 0.24, h * 0.36, 0.12, p.lava);
    }
    if (level === 0) {
      face.door(0, y, z - 0.02, 1.7, 1.3);
      face.caution(0, y, z + 0.34, 2, 0.4, 7);
    } else for (const x of [-0.4, 0, 0.4]) face.addBox(x, y + h * 0.36, z - 0.1, 0.24, h * 0.42, 0.12, p.hot);
    if (level < 2) face.rail(0, top, z - 0.62, w * 0.42);
    b.merge(face, 0, 0, 0, 0, (i * Math.PI) / 2);
  }
}

// Open blast-furnace throat: a flared cauldron held by claws. It crowns whichever stage is finished.
function throat(b: Foundry, y: number, r: number, h: number) {
  const p = b.p;
  b.turn(0, y, 0, 14, [
    [0, r * 1.06, p.steel],
    [h * 0.12, r, p.gold],
    [h * 0.16, r * 0.82, p.steel],
    [h * 0.42, r * 0.76, p.lava],
    [h * 0.46, r * 0.86, p.steel],
    [h * 0.9, r * 1.02, p.red],
    [h, r * 1.06, p.chalk],
    [h, r * 0.86, p.chalk],
    [h * 0.8, r * 0.72, p.lava],
    [h * 0.8, 0, p.hot],
  ]);
  for (let i = 0; i < 8; i++) {
    const claw = new Foundry(p);
    claw.profile(
      -r * 0.085,
      r * 0.085,
      [
        [r * 0.72, 0],
        [r * 1.24, 0],
        [r * 1.3, h * 0.6],
        [r * 1.16, h * 1.24],
        [r * 0.94, h * 1.42],
        [r * 1.02, h * 1.02],
        [r * 1.04, h * 0.62],
      ],
      [p.steel, p.steel, p.steel, p.gold, p.gold, p.steel, p.steel],
      p.plate
    );
    b.merge(claw, 0, y, 0, 0, ((i + 0.5) * TAU) / 8);
  }
}

// 05. Monolith of Labor. Each stage lifts the furnace another storey and relights its crown.
function wonder(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'wonder', 5, 5);
  terrace(b, 0.2, 8.5, 2.04, 0);
  const two = part('tier2');
  terrace(two, 2.24, 5.7, 2.04, 1);
  const three = part('tier3');
  terrace(three, 4.28, 3.6, 2.3, 2);
  // Flues flank the crown on screen. The crane stands behind it, and the near corner stays low.
  for (const s of sides) b.chimney(3.12 * s, 2.24, 3.12 * s, 0.56, 2.5);
  for (const s of sides) b.shell(3.1 * s, 2.24, -3.1 * s, 1.3, 0.26, 1.3, p.red, 0.24, 0.08, p.red);
  b.cog(-3.1, 2.5, 3.1, 0.46);
  b.tower(3.1, 2.46, -3.1, 0.5, 2, 4);
  const crane = new Foundry(p);
  crane.jib(0, 0, 0, 2.3, 1.2);
  b.merge(crane, 3.1, 4.7, -3.1, 0, Math.PI);
  for (const stage of [1, 2]) {
    const y = stage === 1 ? 2.24 : 4.28;
    const r = stage === 1 ? 1.95 : 1.35,
      h = stage === 1 ? 1.7 : 1.3;
    throat(part(stage === 1 ? 'onlyTier1' : 'onlyTier2'), y, r, h);
    // Skimmer arms sweep the melt.
    const skimmer = part('driveRotor' + stage, [0, y + h * 0.8 + 0.1, 0]);
    for (let i = 0; i < 2; i++)
      skimmer.addBox(0, 0, 0, 0.2, 0.14, r * 1.36, { ...p.steel, rot: [0, (i * Math.PI) / 2, 0] });
    skimmer.addPrism(0, 0.1, 0, 8, 0.26, 0.4, 0.3, p.gold);
  }
  throat(three, 6.58, 0.98, 1.15);
  const crown = part('crownRing', [0, 7.54, 0], null, 3);
  crown.hoop(0, 0, 0, 0.62, 0.131, 0.18, p.gold);
  for (const s of sides) crown.addBox(0.6 * s, 0, 0, 0.16, 0.22, 0.28, p.hot);
  const fire = part('apexCore', [0, 7.46, 0], null, 3);
  fire.turn(0, 0, 0, 8, [
    [-0.22, 0.32, p.hot],
    [0.13, 0.5, p.hot],
    [0.38, 0.28, p.pulse],
    [0.74, 0, p.lava],
  ]);
  return finish([[0, 7.5, 0, 3]]);
}

// Low sockets cap all four mask directions. The gate's sockets end at its
// jambs, leaving the centre of the opening clear even while connected.
function wall(ctx: BuildingBuilderContext, p: IronbloomPalette, id: 'wall' | 'wallturret' | 'wallgate') {
  const { body: b, part, finish } = site(ctx, p, id, 1, 1, false);
  const one = part('onlyTier1'),
    two = part('tier2'),
    three = part('tier3');
  const gate = id === 'wallgate';
  for (const [i, name] of ['connS', 'connE', 'connN', 'connW'].entries()) {
    const joint = new Foundry(p);
    if (gate && i % 2 === 0) {
      // Recess the lane on the axis perpendicular to the moving doors.
      joint.addBox(0, 0.165, 0.772, 1.24, 0.098, 0.474, p.plate);
      joint.caution(0, 0.215, 0.822, 1.12, 0.129, 7);
      part(name).merge(joint, 0, 0, 0, 0, i * Math.PI * 0.5);
      continue;
    }
    const depth = gate ? 0.36 : 0.69;
    const z = 1.012 - depth * 0.5;
    // Battered cross-section shared with the blocks, so a run of wall reads as one rampart.
    joint.section(
      z - depth / 2,
      z + depth / 2,
      [
        [-0.42, 0.2],
        [0.42, 0.2],
        [0.36, 0.52],
        [0.29, 1.06],
        [0.38, 1.1],
        [0.38, 1.24],
        [0.22, 1.4],
        [-0.22, 1.4],
        [-0.38, 1.24],
        [-0.38, 1.1],
        [-0.29, 1.06],
        [-0.36, 0.52],
      ],
      [p.steel, p.steel, p.plate, p.steel, p.chalk, p.red, p.red, p.red, p.chalk, p.steel, p.plate, p.steel],
      p.iron
    );
    part(name).merge(joint, 0, 0, 0, 0, i * Math.PI * 0.5);
  }
  if (id === 'wall') {
    // A squat bollard of armour: striped foot, raked faces and a heavy lacquered cap.
    b.courses(
      0,
      0.2,
      0,
      1.62,
      1.2,
      0.26,
      [
        [0, 0.08, p.steel],
        [0.26, 0.04, p.steel],
        [0.3, -0.02, p.gold],
        [0.44, -0.03, p.gold],
        [1.1, -0.12, p.plate],
        [1.14, 0.06, p.steel],
        [1.3, 0.06, p.chalk],
      ],
      p.steel
    );
    for (const s of sides) {
      for (const x of [-0.42, 0.42])
        b.profile(
          x - 0.12,
          x + 0.12,
          [
            [s * 0.4, 0.2],
            [s * 0.84, 0.2],
            [s * 0.8, 0.62],
            [s * 0.56, 1.32],
            [s * 0.4, 1.32],
          ],
          [p.steel, p.steel, p.red, p.steel, p.steel],
          p.steel
        );
      b.window(0, 0.98, s * 0.53, 0.34, 0.12, 1, p.lava);
    }
    one.courses(
      0,
      1.5,
      0,
      1.62,
      1.2,
      0.26,
      [
        [0, 0.06, p.chalk],
        [0.26, -0.2, p.red],
      ],
      p.red
    );
    one.cog(0, 1.76, 0, 0.3);
    // The second course widens into a covered fighting gallery.
    two.courses(
      0,
      1.5,
      0,
      1.5,
      1.02,
      0.2,
      [
        [0, 0, p.steel],
        [0.44, -0.06, p.iron],
        [0.56, 0.12, p.steel],
        [0.72, 0.12, p.chalk],
      ],
      p.steel
    );
    for (const s of sides) {
      two.window(0, 1.74, s * 0.47, 1.0, 0.14, 3, p.hot);
      two.rail(0, 2.22, s * 0.52, 1.3);
      three.shell(0.62 * s, 2.2, 0, 0.46, 0.52, 1.2, p.red, 0.1, 0.08, p.chalk);
      three.addPrism(0.62 * s, 2.86, 0.2, 8, 0.17, 0.19, 0.4, { ...p.steel, axis: 'z' });
      three.addPrism(0.62 * s, 2.86, 0.42, 8, 0.13, 0.13, 0.06, { ...p.hot, axis: 'z' });
    }
    three.courses(
      0,
      2.2,
      0,
      0.8,
      0.9,
      0.12,
      [
        [0, 0, p.steel],
        [0.2, 0, p.iron],
        [0.22, 0.06, p.gold],
        [0.36, 0, p.red],
      ],
      p.red
    );
    for (const s of sides) three.line([-0.5, 2.64, s * 0.3], [0.5, 2.64, s * 0.3], 0.06, p.running);
  } else if (gate) {
    for (const s of sides) {
      const x = 0.734 * s;
      b.courses(
        x,
        0.2,
        0,
        0.41,
        0.86,
        0.08,
        [
          [0, 0.05, p.steel],
          [0.3, 0.03, p.gold],
          [0.34, -0.01, p.steel],
          [1.3, -0.04, p.iron],
          [1.33, 0.06, p.steel],
          [1.46, 0.06, p.chalk],
          [1.62, -0.05, p.red],
        ],
        p.red
      );
      b.addBox(x, 1.04, 0.42, 0.12, 0.6, 0.08, p.lava);
      b.tower(x, 1.8, 0, 0.2, 0.46, 2, p.brass);
      b.addBeveledBox(x, 2.34, 0, 0.42, 0.34, 0.56, 0.06, p.red);
      const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR', [0, 0.2, 0]);
      door.leaf(0.279 * s, 0, 0, 0.55, 1.43, s);
      door.addBox(0.28 * s, 1.41, 0.05, 0.48, 0.083, 0.077, p.hot);
      one.addBox(x, 0.38, 0.4, 0.28, 0.34, 0.28, p.steel);
      two.addBox(x, 0.83, 0.39, 0.21, 1.24, 0.24, { ...p.iron, rot: [-0.18, 0, 0] });
      three.addBox(x, 2.54, 0, 0.16, 0.157, 0.16, p.pilot);
    }
    for (const k of sides) b.addBox(0, 2.32 + k * 0.12, 0, 1.3, 0.08, 0.26, p.gold);
    for (let i = 0; i < 7; i++)
      b.addBox(i * 0.17 - 0.51, 2.32, 0, 0.046, 0.28, 0.063, { ...p.bronze, rot: [0, 0, i % 2 ? 0.68 : -0.68] });
    two.addBox(0, 1.76, 0, 1.61, 0.15, 0.25, p.iron);
    three.addBox(0, 2.31, 0, 1.35, 0.11, 0.081, p.running);
  } else {
    b.courses(
      0,
      0.2,
      0,
      1.62,
      1.62,
      0.42,
      [
        [0, 0.06, p.steel],
        [0.28, 0.02, p.steel],
        [0.94, -0.12, p.plate],
        [0.98, 0.04, p.steel],
        [1.12, 0.04, p.chalk],
        [1.33, -0.16, p.red],
      ],
      p.steel
    );
    for (const s of sides) {
      b.shell(s * 0.47, 0.2, 0.68, 0.25, 0.86, 0.42, p.steel, 0.044, 0.052);
      two.addBeveledBox(0.7 * s, 1.44, 0, 0.2, 0.2, 1.1, 0.04, p.gold);
      three.addBox(0.7 * s, 1.44, 0.56, 0.14, 0.14, 0.08, p.hot);
    }
    b.window(0, 0.76, 0.73, 0.2, 0.42, 1);
    one.addPrism(0, 1.51, 0, 8, 0.72, 0.77, 0.14, p.iron);
    two.addPrism(0, 1.52, 0, 8, 0.74, 0.78, 0.16, p.bronze);
    three.hoop(0, 1.53, 0, 0.74, 0.093, 0.09, p.lava, 8);
    const turret = part('turret', [0, 1.56, 0]);
    turret.turn(0, 0, 0, 8, [
      [0, 0.62, p.steel],
      [0.14, 0.72, p.gold],
      [0.24, 0.62, p.steel],
      [0.44, 0.62, p.seam],
      [0.5, 0.76, p.chalk],
      [0.72, 0.5, p.red],
      [0.72, 0, p.red],
    ]);
    turret.cog(0, 0.72, -0.05, 0.3);
    turret.addPrism(-0.4, 0.95, -0.3, 5, 0.019, 0.039, 0.7, p.steel);
    const tip = part('barrel', [0, 0.34, 0.36], 'turret');
    tip.addBeveledBox(0, 0, 0.2, 0.34, 0.26, 0.6, 0.05, p.steel);
    for (const s of sides) {
      tip.addPrism(s * 0.09, 0, 0.64, 6, 0.06, 0.07, 0.56, { ...p.plate, axis: 'z' });
      tip.addPrism(s * 0.09, 0, 0.92, 6, 0.085, 0.085, 0.14, { ...p.gold, axis: 'z' });
    }
  }
  return finish();
}

export function buildIronbloomTechAndWallBuildings(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  return {
    radar: radar(ctx, p),
    tech: tech(ctx, p),
    relay_pylon: pylon(ctx, p),
    wonder: wonder(ctx, p),
    wall: wall(ctx, p, 'wall'),
    wallgate: wall(ctx, p, 'wallgate'),
    wallturret: wall(ctx, p, 'wallturret'),
  };
}
