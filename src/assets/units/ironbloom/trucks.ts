import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { Machine, rig, side, sides } from './workshop.js';

function bumper(body: Machine, z: number, w: number) {
  const p = body.p;
  body.addBox(0, 0.3, z, w, 0.17, 0.12, p.steel);
  body.stripes(0, 0.385, z, w * 0.94, 0.11, 9);
  for (const s of sides) {
    body.addBox(s * w * 0.3, 0.3, z + 0.05, w * 0.09, 0.24, 0.1, p.gold);
    body.lamps(s * w * 0.41, 0.3, z + 0.061, w * 0.13, 0.11, p.hot, 1);
  }
}

// Gantry Flag-Rig. The packed foundry rides under its own yellow gantry and the Union flag.
export function flagRig(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'mcv', 1.05);
  tracks(0.71, 0, 0.4, 0.52, 2.1, 4, false);
  body.hull(
    0,
    [
      [-1.06, 1.0, 0.22, 0.5],
      [-0.8, 1.04, 0.15, 0.6],
      [0.85, 1.04, 0.15, 0.6],
      [1.05, 1.0, 0.25, 0.42],
    ],
    p.steel,
    p.plate
  );
  bumper(body, 1.05, 1.24);
  body.plan(
    0.53,
    0.12,
    [
      [-0.94, -0.94],
      [0.94, -0.94],
      [0.94, 0.42],
      [0.78, 0.62],
      [-0.78, 0.62],
      [-0.94, 0.42],
    ],
    p.red,
    p.iron,
    0.04
  );
  for (const s of sides) {
    body.skirt(s, 0.91, [-0.92, -0.26], [0.24, 0.57], p.red);
    body.skirt(s, 0.91, [-0.22, 0.44], [0.24, 0.57], p.red);
  }
  body.cab(0, 0.55, 0.74, 1.06, 0.62, 0.58);
  // Roll-formed roof of the packed foundry, with three pale hoops.
  const arch = (w: number, h: number): [number, number][] =>
    Array.from({ length: 11 }, (_, i) => {
      const a = (i * Math.PI) / 10;
      return [Math.cos(a) * w, 0.64 + Math.sin(a) * h];
    });
  body.section(-0.98, 0.36, arch(0.56, 0.58), p.red, p.seam);
  for (const z of [-0.94, -0.36, 0.22]) body.section(z, z + 0.11, arch(0.6, 0.62), p.chalk, p.chalk);
  body.lamps(0, 0.86, 0.362, 0.6, 0.2, p.lava, 4);
  for (const s of sides) {
    const x = s * 0.76;
    // Gantry: two rails, four raked legs and a striped crosshead over the cab.
    body.addBox(x, 1.29, -0.12, 0.15, 0.13, 1.84, p.gold);
    for (const end of sides) body.strut([x, 0.64, end * 0.5 - 0.3], [x, 1.26, end * 0.68 - 0.2], 0.11, 0.12, p.gold);
    body.strut([x, 0.7, -0.76], [x, 1.2, 0.34], 0.06, 0.06, p.brass);
    body.addBox(x, 1.38, -1.0, 0.19, 0.09, 0.12, p.pilot);
    body.stack(s * 0.38, 0.92, -1.0, 0.72, 0.13);
  }
  for (const z of [0.42, -0.9]) body.addBox(0, 1.41, z, 1.72, 0.14, 0.2, p.red);
  body.stripes(0, 1.48, 0.42, 1.5, 0.16, 11);
  body.addBox(0, 1.27, 0.42, 0.34, 0.16, 0.3, p.steel);
  const radar = part('radar', [0, 1.144, -0.304]);
  radar.addPrism(0, 0.15, 0, 8, 0.12, 0.2, 0.26, p.steel);
  radar.addBox(0, 0.36, 0, 0.72, 0.24, 0.12, { ...p.chalk, rot: [-0.5, 0, 0] });
  radar.lamps(0, 0.35, 0.09, 0.5, 0.09, p.lava, 4);
  // A swallow-tailed Union standard, big enough to find the rig in a crowd.
  const mast = part('mast', [0.671, 1.189, 0.513]);
  mast.addPrism(0, 0.4, 0, 6, 0.022, 0.04, 0.86, p.rim);
  mast.addBox(0, 0.85, 0, 0.09, 0.08, 0.09, p.pilot);
  const cloth = (x: number, y: number): Vec3Tuple => [x, 0.62 + y, Math.sin(x * 7) * 0.035];
  for (const face of sides) {
    for (let i = 0; i < 3; i++) {
      const x0 = -i * 0.17,
        x1 = x0 - 0.17,
        tail = i === 2 ? 0.09 : 0;
      const hint: Vec3Tuple = [0, 0, face];
      const mat = i === 1 ? p.chalk : p.red;
      for (const s of sides)
        mast.addQuad(cloth(x0, 0), cloth(x0, s * 0.17), cloth(x1, s * 0.17), cloth(x1 + tail, 0), mat, hint);
    }
  }
  return finish();
}

// Crane-Hauler. Six fat tyres, a short cab and a boom as long as the truck.
export function tow(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'towrig', 0.84);
  wheels(0.5, [-0.55, 0.02, 0.56], 0.29, 0.26);
  body.hull(
    0,
    [
      [-0.88, 0.62, 0.22, 0.46],
      [-0.72, 0.7, 0.17, 0.54],
      [0.66, 0.7, 0.17, 0.54],
      [0.8, 0.66, 0.24, 0.48],
    ],
    p.steel,
    p.iron
  );
  bumper(body, 0.84, 1.0);
  body.cab(-0.2, 0.5, 0.48, 0.66, 0.5, 0.6);
  // Welding post on a yellow locker beside the cab.
  body.addBeveledBox(0.33, 0.64, 0.45, 0.32, 0.28, 0.58, 0.05, p.gold);
  body.vents(0.33, 0.78, 0.32, 0.2, 0.2, 3, p.steel);
  const turret = part('turret', [0.34, 0.776, 0.507]);
  turret.shell(0, 0, 0, 0.26, 0.18, 0.28, p.red, 0.06, 0.03, p.red);
  const barrel = part('barrel', [0, 0.078, 0.114], 'turret');
  barrel.drum(0, 0, 0, 6, [
    [0, 0.08, p.steel],
    [0.14, 0.075, p.plate],
    [0.182, 0.055, p.gold],
    [0.28, 0.018, p.arc],
    [0.28, 0, p.arc],
  ]);
  for (const s of sides) {
    // Slab-sided rear bed with a dropped, striped tail.
    body.profile(
      s * 0.36,
      s * 0.65,
      [
        [-0.98, 0.32],
        [-0.86, 0.56],
        [0.12, 0.56],
        [0.12, 0.7],
        [-0.8, 0.7],
        [-1.0, 0.52],
      ],
      p.red,
      p.red
    );
    body.addBox(s * 0.5, 0.42, -0.98, 0.3, 0.2, 0.1, p.gold);
    body.lamps(s * 0.5, 0.52, 0.782, 0.18, 0.09, p.hot, 1);
    body.stack(s * 0.46, 0.68, 0.06, 0.52, 0.09);
  }
  body.turn(0, 0.54, -0.297, 10, [
    [0, 0.36, p.steel],
    [0.1, 0.34, p.red],
    [0.15, 0.27, p.seam],
    [0.15, 0, p.seam],
  ]);
  // The hook hangs behind the rear axle as the boom lowers.
  const crane = part('crane', [0, 0.689, -0.295]);
  crane.addBeveledBox(0, 0.14, 0.12, 0.5, 0.36, 0.3, 0.06, p.red);
  crane.profile(
    -0.13,
    0.13,
    [
      [0.2, -0.04],
      [0.22, 0.3],
      [0.02, 0.42],
      [-0.84, 0.86],
      [-0.99, 0.79],
      [-0.96, 0.66],
      [-0.2, -0.04],
    ],
    p.gold,
    p.gold,
    0.03
  );
  crane.section(
    -0.94,
    -0.76,
    [
      [-0.17, 0.64],
      [0.17, 0.64],
      [0.17, 0.9],
      [-0.17, 0.9],
    ],
    p.chalk,
    p.chalk
  );
  for (const s of sides) {
    crane.strut([s * 0.17, 0.02, -0.12], [s * 0.17, 0.42, -0.52], 0.07, 0.08, p.rim);
    crane.line([s * 0.06, 0.7, -0.9], [s * 0.08, 0.3, -0.9], 0.02, p.seam);
    crane.strut([s * 0.1, 0.16, -0.9], [s * 0.19, 0.02, -0.9], 0.08, 0.09, p.steel);
    crane.strut([s * 0.19, 0.03, -0.9], [s * 0.08, -0.08, -0.9], 0.08, 0.08, p.gold);
  }
  crane.turn(0, 0.12, -0.9, 8, [
    [0, 0, p.arc],
    [0, 0.17, p.arc],
    [0.04, 0.19, p.seam],
    [0.18, 0.19, p.red],
    [0.24, 0.1, p.red],
    [0.24, 0, p.chalk],
  ]);
  const beacon = part('beacon', [-0.356, 0.973, 0.57]);
  beacon.addPrism(0, 0.05, 0, 6, 0.07, 0.09, 0.14, p.hot);
  beacon.addBox(0, 0.06, 0.07, 0.06, 0.1, 0.04, p.seam);
  return finish();
}

// Hive-Truck. Six wide launch cells over an armoured snout with one vision slit.
export function hive(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'swarmer', 0.84);
  wheels(0.6, [-0.623, -0.051, 0.54], 0.28, 0.265);
  body.hull(
    0,
    [
      [-0.92, 0.8, 0.32, 0.5],
      [-0.76, 0.88, 0.18, 0.57],
      [0.5, 0.88, 0.14, 0.57],
      [0.96, 0.8, 0.2, 0.36],
    ],
    p.steel,
    p.iron
  );
  // Low snout: a long sloped bonnet under a hooded slit.
  body.armour(
    0,
    [
      [0.18, 0.84, 0.96, 0.74, 0.5, 0.62, 0.84],
      [0.44, 0.86, 1.0, 0.76, 0.46, 0.6, 0.86],
      [0.66, 0.86, 0.98, 0.74, 0.4, 0.54, 0.64],
      [1.0, 0.7, 0.78, 0.6, 0.28, 0.36, 0.42],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.steel }
  );
  const slit = new Machine(p);
  slit.addBox(0, 0, 0, 0.78, 0.15, 0.07, p.seam);
  slit.lamps(0, 0, 0.036, 0.68, 0.1, p.arc, 2);
  body.merge(slit, 0, 0.77, 0.56, -0.8);
  body.lamps(0, 0.35, 1.0, 0.5, 0.08, p.hot, 4);
  body.chevron(0, 0.545, 0.82, 0.3, 0.18);
  for (const s of sides) {
    body.profile(
      s * 0.45,
      s * 0.77,
      [
        [-0.98, 0.42],
        [-0.86, 0.55],
        [0.72, 0.55],
        [0.92, 0.36],
        [0.97, 0.44],
        [0.76, 0.65],
        [-0.9, 0.65],
        [-1.05, 0.48],
      ],
      p.red,
      p.red
    );
    body.addBox(s * 0.3, 0.32, 0.99, 0.1, 0.18, 0.12, p.gold);
  }
  body.turn(0, 0.55, -0.248, 10, [
    [0, 0.42, p.steel],
    [0.1, 0.4, p.gold],
    [0.14, 0.3, p.seam],
    [0.346, 0.26, p.iron],
    [0.346, 0, p.steel],
  ]);
  const turret = part('turret', [0, 0.875, -0.249]);
  turret.addBox(0, 0.1, 0, 0.2, 0.2, 0.92, p.steel);
  for (const z of [-0.33, 0.33]) turret.addBox(0, z < 0 ? 0.17 : 0.07, z, 0.8, 0.11, 0.13, p.gold);
  for (const s of sides) {
    const pod = part('pod' + side(s), [0.301 * s, 0.063, 0], 'turret');
    const rack = new Machine(p);
    rack.armour(
      0,
      [
        [-0.64, 0.3, 0.42, 0.4, -0.06, 0.06, 0.16],
        [-0.52, 0.34, 0.5, 0.46, -0.09, 0.06, 0.2],
        [0.52, 0.34, 0.5, 0.46, -0.09, 0.06, 0.2],
        [0.64, 0.3, 0.42, 0.4, -0.06, 0.06, 0.16],
      ],
      { belly: p.steel, side: p.red, roof: p.seam }
    );
    for (let i = -1; i <= 1; i++)
      rack.turn(0, 0.12, i * 0.4, 6, [
        [0, 0.226, p.steel],
        [0.13, 0.23, p.red],
        [0.2, 0.22, p.chalk],
        [0.2, 0.165, p.chalk],
        [0.1, 0.14, p.seam],
        [0.13, 0.06, p.hot],
        [0.17, 0, p.gold],
      ]);
    pod.merge(rack, 0, 0.13, 0, 0.26);
  }
  const dish = part('dish', [0, 0.212, -0.313], 'turret');
  dish.addPrism(0, 0.2, 0, 5, 0.03, 0.06, 0.44, p.steel);
  dish.addBox(0, 0.43, 0, 0.36, 0.13, 0.1, p.chalk);
  dish.lamps(0, 0.43, 0.052, 0.3, 0.09, p.pilot, 3);
  return finish();
}

// Slagjaw. A furnace with teeth, trailing three glowing drone nests.
export function slagjaw(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'logistics', 0.86);
  tracks(0.55, -0.04, 0.3, 0.42, 1.92, 4);
  body.hull(
    0,
    [
      [-1.0, 0.8, 0.22, 0.4],
      [-0.84, 0.84, 0.12, 0.5],
      [0.62, 0.84, 0.12, 0.5],
      [0.86, 0.8, 0.14, 0.34],
    ],
    p.steel,
    p.iron
  );
  // Open mouth: molten throat, underslung jaw, hooded brow, interlocking teeth.
  body.addBox(0, 0.4, 0.78, 0.76, 0.2, 0.06, p.lava);
  body.lamps(0, 0.4, 0.812, 0.7, 0.18, p.lava, 1);
  body.profile(
    -0.47,
    0.47,
    [
      [0.66, 0.12],
      [1.02, 0.14],
      [1.16, 0.26],
      [1.1, 0.33],
      [0.72, 0.28],
    ],
    p.steel,
    p.iron
  );
  body.profile(
    -0.5,
    0.5,
    [
      [0.52, 0.5],
      [1.0, 0.5],
      [1.13, 0.56],
      [1.02, 0.68],
      [0.72, 0.84],
      [0.52, 0.84],
    ],
    p.red,
    p.red,
    0.05
  );
  for (let i = -2; i <= 2; i++) {
    body.addPrism(i * 0.19, 0.4, 1.09, 4, 0.02, 0.09, 0.18, p.gold);
    if (i < 2) body.addPrism(i * 0.19 + 0.095, 0.45, 1.07, 4, 0.085, 0.02, 0.18, { ...p.chalk, capTop: false });
  }
  for (const s of sides) {
    body.addPrism(s * 0.3, 0.76, 0.93, 8, 0.1, 0.12, 0.1, { ...p.gold, axis: 'z', rot: [-0.4, 0, 0] });
    body.addPrism(s * 0.3, 0.79, 0.99, 8, 0.07, 0.07, 0.05, { ...p.hot, axis: 'z', rot: [-0.4, 0, 0] });
  }
  const nests = [-0.66, -0.19, 0.28];
  const dies = part('piston', [0, 0.498, -0.112]);
  for (const z of nests) {
    body.turn(0, 0.48, z, 10, [
      [0, 0.27, p.steel],
      [0.06, 0.29, p.red],
      [0.24, 0.27, p.red],
      [0.24, 0.215, p.chalk],
      [0.05, 0.19, p.seam],
      [0.05, 0, p.lava],
    ]);
    dies.addPrism(0, 0.02, z + 0.112, 8, 0.12, 0.15, 0.2, { ...p.steel, capBottom: false });
    dies.addBox(0, 0.13, z + 0.112, 0.17, 0.025, 0.05, p.pulse);
  }
  for (const s of sides) {
    body.addBeveledBox(s * 0.39, 0.56, -0.19, 0.18, 0.22, 1.26, 0.05, p.red);
    for (const z of [-0.43, 0.05]) body.addBox(s * 0.39, 0.58, z, 0.2, 0.25, 0.1, p.gold);
    body.stack(s * 0.34, 0.46, -0.96, 0.62, 0.13);
  }
  return finish();
}
