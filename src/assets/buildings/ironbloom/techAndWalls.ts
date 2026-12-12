import type { BuildingBuilderContext } from '../primitives.js';
import { Foundry, sides, site, TAU } from './foundry.js';
import type { IronbloomPalette } from './palette.js';

// Sheet 07. Revolve the back and face of the reflector as a single shell.
// A triad of brass feed supports, radial seams and edge lamps follow its tilt.
function radar(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'radar', 3, 2);
  b.turn(0, 0.2, 0, 8, [
    [0, 1.57, p.iron],
    [0.89, 1.38, p.plate],
    [1, 1.44, p.steel],
    [1.05, 1.36, p.iron],
    [1.05, 0, p.plate],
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
    b.addBox(Math.sin(a) * 1.55, 0.92, Math.cos(a) * 1.55, 0.093, 0.17, 0.13, p.lava);
  }
  const base = part('azimuthBase', [0, 1.25, 0]);
  base.turn(0, 0, 0, 10, [
    [0, 1.02, p.iron],
    [0.19, 0.89, p.red],
    [0.27, 0.72, p.steel],
    [0.27, 0, p.plate],
  ]);
  for (const s of sides) {
    base.shell(0.39 * s, 0.26, 0, 0.45, 1.32, 0.87, p.plate, 0.095, 0.105);
    base.addPrism(s * 0.43, 1.57, 0, 8, 0.26, 0.26, 0.35, { ...p.bronze, axis: 'x' });
    base.addPrism(s * 0.6, 1.57, 0, 8, 0.14, 0.14, 0.13, { ...p.rim, axis: 'x' });
  }
  const dish = part('dish', [0, 1.57, 0], 'azimuthBase');
  const bowl = new Foundry(p),
    tilt = 0.91;
  bowl.turn(0, 0, 0, 16, [
    [-0.13, 0, p.iron],
    [-0.13, 0.37, p.steel],
    [0.13, 0.52, p.iron],
    [0.26, 1.08, p.plate],
    [0.54, 1.73, p.iron],
    [0.65, 1.82, p.bronze],
    [0.72, 1.82, p.brass],
    [0.72, 1.71, p.rim],
    [0.5, 1.31, p.plate],
    [0.31, 0.68, p.rim],
    [0.27, 0.26, p.plate],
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
  b.shell(-0.33, 0.2, 0.29, 5.3, 1.07, 3.97, p.iron, 0.47, 0.09, p.plate);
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
    [0, 1.53, p.steel],
    [0.31, 1.33, p.iron],
    [0.4, 1.22, p.red],
    [0.4, 0.93, p.rim],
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
    [0, 0.84, p.iron],
    [0.15, 0.78, p.plate],
    [0.22, 0.61, p.red],
    [0.33, 0.52, p.steel],
    [0.33, 0, p.iron],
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
      [-0.21, r - 0.07, p.iron],
      [-0.11, r, p.steel],
      [0.14, r, p.plate],
      [0.19, r - 0.09, p.rim],
      [0.19, r - 0.36, p.iron],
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
        b.line([s * width(h), h, v * width(h)], [s * width(k), k, v * width(k)], 0.045, p.plate);
        b.line([s * width(h), h, v * width(h)], [-s * width(k), k, v * width(k)], 0.027, p.iron);
        b.line([s * width(h), h, v * width(h)], [s * width(k), k, -v * width(k)], 0.027, p.iron);
      }
      b.addBox(s * 0.43, 0.29, v * 0.43, 0.17, 0.18, 0.17, p.steel);
    }
    b.shell(s * 0.66, 0.2, -0.43, 0.37, 0.62, 0.67, p.plate, 0.056);
    b.addBox(s * 0.66, 0.86, -0.43, 0.26, 0.11, 0.47, p.red);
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
  for (const h of [2.9, 3.86]) b.addBox(0, h, 0, 1.74, 0.063, 0.13, p.iron);
  const core = part('tetherCore', [0, 2.01, 0]);
  core.addPrism(0, 0, 0, 6, 0.055, 0.088, 1.45, p.lava);
  part('ring', [0, 3.41, 0]).hoop(0, 0, 0, 0.23, 0.068, 0.086, p.gold, 8);
  b.addPrism(0, 4.42, 0, 6, 0.032, 0.127, 0.63, p.rim);
  part('emitterTip', [0, 4.75, 0]).addPrism(0, 0, 0, 6, 0.055, 0.096, 0.18, p.pilot);
  return finish();
}

function terrace(b: Foundry, y: number, w: number, h: number, level: number) {
  const p = b.p;
  const top = y + h;
  b.shell(0, y, 0, w, h, w, p.iron, 0.24, 0.38, p.steel);
  b.shell(0, top - 0.11, 0, w - 0.41, 0.21, w - 0.41, p.plate, 0.31, 0, p.plate);
  for (let i = 0; i < 4; i++) {
    const face = new Foundry(p);
    const z = w / 2;
    for (const s of sides) {
      face.addBox(s * w * 0.29, y + h * 0.49, z - 0.05, 0.45, h * 1.025, 0.59, { ...p.plate, rot: [-0.2, 0, 0] });
      face.shell(s * w * 0.29, y, z + 0.16, 0.55, 0.47, 0.53, p.steel, 0.061, 0.05);
      if (level < 2) face.addBox(s * (z - 0.62), y + 0.69, z - 0.11, 0.18, 0.64, 0.16, p.lava);
    }
    if (level === 0) face.door(0, y, z, 1.41, 1.33);
    else {
      for (const x of [-0.44, 0, 0.44])
        face.addBox(x, y + 0.63, z - 0.08, 0.21, 0.88, 0.26, { ...p.hot, rot: [-0.18, 0, 0] });
    }
    face.addBox(0, y + h * 0.75, z - 0.27, 1.12, 0.42, 0.15, p.steel);
    for (let j = -1; j <= 1; j++) face.panel(0, y + h * 0.75 + j * 0.1, z - 0.18, 0.92, 0.047, p.plate);
    if (level < 2) {
      face.rail(0, top + 0.1, z - 0.43, w - 1.45);
      face.grille(0, top + 0.1, z - 0.81, w * 0.29, 0.38);
      for (const s of sides) face.paint(s * w * 0.298, top + 0.11, z - 0.69, 0.45, 0.13, p.red);
    }
    b.merge(face, 0, 0, 0, 0, (i * Math.PI) / 2);
  }
  if (level < 2) {
    for (let i = 0; i < 11; i++)
      b.addBox(w * 0.39 - i * 0.234, y + 0.12 + (h * i) / 11, w * 0.5 + 0.35, 0.29, 0.19, 0.67, p.plate);
    b.line([w * 0.39, y + 0.051, w * 0.5 + 0.36], [w * 0.39 - 2.34, top - 0.157, w * 0.5 + 0.36], 0.138, p.iron);
    for (let i = 0; i < 3; i++)
      b.addBox(w * 0.39 - 1.17 * i, y + 0.19 + (h * i) / 2, w * 0.5 + 0.68, 0.039, 0.42, 0.039, p.brass);
    b.line([w * 0.39, y + 0.36, w * 0.5 + 0.69], [w * 0.39 - 2.34, top + 0.27, w * 0.5 + 0.69], 0.054, p.brass);
  }
}

function wonder(ctx: BuildingBuilderContext, p: IronbloomPalette) {
  const { body: b, part, finish } = site(ctx, p, 'wonder', 5, 5);
  terrace(b, 0.2, 8.14, 2.04, 0);
  const two = part('tier2');
  terrace(two, 2.34, 5.54, 2.04, 1);
  const three = part('tier3');
  terrace(three, 4.48, 3.27, 2.11, 2);
  for (const s of sides) {
    b.tower(3.15 * s, 2.34, -2.68 * s, 0.37, 1.88, 4);
    const crane = new Foundry(p);
    crane.jib(0, 0, 0, 1.83, 1.01);
    b.merge(crane, 3.15 * s, 4.31, -2.68 * s, 0, s * Math.PI * 0.5);
  }
  for (const stage of [1, 2]) {
    const y = stage === 1 ? 2.34 : 4.48;
    const deck = part(stage === 1 ? 'onlyTier1' : 'onlyTier2');
    const r = stage === 1 ? 2.26 : 1.67;
    deck.turn(0, y, 0, 12, [
      [0, r, p.iron],
      [0.34, r * 0.95, p.plate],
      [0.37, r * 0.81, p.seam],
      [0.22, r * 0.74, p.rust],
      [0.22, 0, p.lava],
    ]);
    const flywheel = part('driveRotor' + stage, [0, y + 0.44, 0]);
    for (let i = 0; i < 3; i++)
      flywheel.addBox(0, 0, 0, 0.19, 0.16, r * 1.76, { ...p.iron, rot: [0, (i * Math.PI) / 3, 0] });
    flywheel.addPrism(0, 0.09, 0, 8, 0.28, 0.36, 0.25, p.gold);
  }
  three.turn(0, 6.69, 0, 12, [
    [0, 1.21, p.iron],
    [0.31, 1.12, p.steel],
    [0.68, 1, p.lava],
    [0.79, 0.99, p.red],
    [0.88, 1.04, p.plate],
    [0.88, 0.76, p.rim],
    [0.67, 0.72, p.lava],
    [0.67, 0, p.hot],
  ]);
  for (let i = 0; i < 8; i++) {
    const a = (i * TAU) / 8;
    three.addBox(Math.sin(a) * 1.1, 7.22, Math.cos(a) * 1.1, 0.18, 1.14, 0.214, { ...p.plate, rot: [-0.21, a, 0] });
  }
  const crown = part('crownRing', [0, 7.54, 0], null, 3);
  crown.hoop(0, 0, 0, 0.74, 0.131, 0.18, p.bronze);
  for (const s of sides) crown.addBox(0.71 * s, 0, 0, 0.16, 0.22, 0.28, p.hot);
  const fire = part('apexCore', [0, 7.46, 0], null, 3);
  fire.turn(0, 0, 0, 8, [
    [-0.22, 0.32, p.hot],
    [0.13, 0.54, p.hot],
    [0.38, 0.28, p.pulse],
    [0.74, 0, p.lava],
  ]);
  return finish([[0, 7.59, 0, 3]]);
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
    joint.addBox(0, 0.37, z, 0.69, 0.35, depth, p.iron);
    joint.addBox(0, 0.85, z, 0.46, 0.69, depth, p.plate);
    joint.addBox(0, 1.21, z, 0.54, 0.13, depth, p.steel);
    joint.addBox(0, 1.29, z, 0.28, 0.047, depth, p.red);
    part(name).merge(joint, 0, 0, 0, 0, i * Math.PI * 0.5);
  }
  if (id === 'wall') {
    b.shell(0, 0.2, 0, 1.69, 1.16, 0.71, p.plate, 0.09, 0.08);
    for (const x of [-0.68, 0, 0.68]) {
      b.addBox(x, 0.78, 0, 0.14, 1.18, 0.83, p.iron);
      b.shell(x, 0.2, 0.39, 0.19, 0.41, 0.32, p.steel, 0.04, 0.038);
      b.panel(x, 1.2, 0.423, 0.075, 0.144, p.lava);
      two.addBox(x, 1.31, 0.38, 0.135, 1.68, 0.22, { ...p.plate, rot: [-0.16, 0, 0] });
    }
    one.addBox(0, 1.41, 0, 1.84, 0.15, 0.83, p.iron);
    one.addBox(0, 1.5, 0, 0.73, 0.047, 0.26, p.red);
    two.shell(0, 1.36, 0, 1.56, 0.72, 0.54, p.iron, 0.047, -0.08);
    two.addBox(0, 2.08, 0, 1.83, 0.16, 0.92, p.steel);
    for (const s of sides) {
      two.rail(0, 2.16, s * 0.37, 1.64);
      two.panel(0.34 * s, 1.76, 0.36, 0.34, 0.1, p.black);
      three.shell(0.76 * s, 2.14, 0, 0.32, 0.49, 0.94, p.plate, 0.061);
      three.addPrism(0.76 * s, 2.71, 0.26, 8, 0.113, 0.119, 0.27, { ...p.steel, axis: 'z' });
      three.addPrism(0.76 * s, 2.71, 0.411, 8, 0.079, 0.075, 0.07, { ...p.hot, axis: 'z' });

      for (let i = 0; i < 12; i++) {
        const y = i % 2 === 0 ? 0.058 : -0.058;
        three.line([-0.66 + i * 0.11, 2.58 + y, s * 0.32], [-0.55 + i * 0.11, 2.58 - y, s * 0.32], 0.025, p.running);
      }
    }
    const access = new Foundry(p);
    access.ladder(0, 0.2, 0.85, 1.94);
    two.merge(access, 0, 0, 0, 0, -Math.PI / 2);
    three.addBox(0, 2.31, 0, 1.62, 0.29, 0.74, p.iron);
    three.addBox(0, 2.46, 0, 1.56, 0.086, 0.47, p.red);
  } else if (gate) {
    for (const s of sides) {
      const x = 0.734 * s;
      b.shell(x, 0.2, 0, 0.41, 1.53, 0.77, p.plate, 0.065, 0.041);
      b.addBox(x, 1.13, 0.38, 0.091, 0.56, 0.082, p.lava);
      b.tower(x, 1.73, 0, 0.156, 0.57, 2, p.brass);
      b.addBox(x, 2.34, 0, 0.37, 0.28, 0.44, p.gold);
      const door = part(s < 0 ? 'gateDoorL' : 'gateDoorR', [0, 0.2, 0]);
      door.leaf(0.279 * s, 0, 0, 0.55, 1.43, s);
      door.addBox(0.28 * s, 1.41, 0.05, 0.48, 0.083, 0.077, p.hot);
      one.addBox(x, 0.38, 0.4, 0.28, 0.34, 0.28, p.steel);
      two.addBox(x, 0.83, 0.39, 0.21, 1.24, 0.24, { ...p.iron, rot: [-0.18, 0, 0] });
      three.addBox(x, 2.54, 0, 0.16, 0.157, 0.16, p.pilot);
    }
    for (const k of sides) b.addBox(0, 2.32 + k * 0.11, 0, 1.44, 0.059, 0.16, p.brass);
    for (let i = 0; i < 7; i++)
      b.addBox(i * 0.17 - 0.51, 2.32, 0, 0.046, 0.28, 0.063, { ...p.bronze, rot: [0, 0, i % 2 ? 0.68 : -0.68] });
    two.addBox(0, 1.76, 0, 1.61, 0.15, 0.25, p.iron);
    three.addBox(0, 2.31, 0, 1.35, 0.11, 0.081, p.running);
  } else {
    b.shell(0, 0.2, 0, 1.59, 1.33, 1.59, p.plate, 0.42, 0.11);
    for (const s of sides) {
      b.addBox(0.65 * s, 1.03, 0, 0.31, 0.76, 1.51, p.iron);
      b.shell(s * 0.47, 0.2, 0.62, 0.23, 0.77, 0.48, p.iron, 0.044, 0.052);
      two.addBox(0.67 * s, 1.49, 0, 0.29, 0.25, 1.58, p.red);
      three.addBox(0.67 * s, 1.58, 0.72, 0.22, 0.16, 0.15, p.hot);
    }
    b.window(0, 0.91, 0.743, 0.13, 0.42, 1);
    one.addPrism(0, 1.51, 0, 8, 0.72, 0.77, 0.14, p.iron);
    two.addPrism(0, 1.52, 0, 8, 0.74, 0.78, 0.16, p.bronze);
    three.hoop(0, 1.53, 0, 0.74, 0.093, 0.09, p.lava, 8);
    const turret = part('turret', [0, 1.56, 0]);
    turret.turn(0, 0, 0, 8, [
      [0, 0.62, p.iron],
      [0.16, 0.68, p.plate],
      [0.24, 0.61, p.steel],
      [0.43, 0.61, p.black],
      [0.48, 0.69, p.plate],
      [0.63, 0.56, p.plate],
      [0.63, 0, p.iron],
    ]);
    turret.addBox(0, 0.67, -0.11, 0.43, 0.062, 0.23, p.red);
    for (const x of [-0.28, 0.23]) turret.addPrism(x, 0.87, -0.12, 5, 0.019, 0.039, x < 0 ? 0.78 : 0.57, p.steel);
    const tip = part('barrel', [0, 0.34, 0.36], 'turret');
    tip.addBox(0, 0, 0.25, 0.247, 0.189, 0.56, p.steel);
    tip.addPrism(0, 0, 0.53, 6, 0.062, 0.093, 0.34, { ...p.plate, axis: 'z' });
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
