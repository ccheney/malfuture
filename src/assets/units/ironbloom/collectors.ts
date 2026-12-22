import type { MaterialDef, ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { type Machine, rig, side, sides } from './workshop.js';

const bed = 0.59,
  lip = 1.1,
  center = -0.46;

// Quarry skip shared by both collectors. Red flared walls, a pale liner and a striped tailboard.
function hopper(body: Machine) {
  const p = body.p;
  body.addBox(0, bed - 0.06, center, 1.0, 0.12, 0.9, p.seam);
  const corners = (a: number, b: number, y: number): Vec3Tuple[] => [
    [a, y, center - b],
    [a, y, center + b],
    [-a, y, center + b],
    [-a, y, center - b],
  ];
  const base = corners(0.5, 0.42, bed - 0.03),
    belt = corners(0.71, 0.54, lip - 0.14),
    rim = corners(0.74, 0.56, lip),
    inside = corners(0.63, 0.47, lip),
    floor = corners(0.46, 0.39, bed);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    body.addQuad(base[i], belt[i], belt[j], base[j], p.red);
    body.addQuad(belt[i], rim[i], rim[j], belt[j], p.chalk);
    body.addQuad(rim[i], inside[i], inside[j], rim[j], p.chalk);
    body.addQuad(floor[i], floor[j], inside[j], inside[i], p.iron);
  }
  for (const s of sides)
    for (const dz of [-0.36, 0, 0.36])
      body.strut([s * 0.51, bed - 0.03, center + dz], [s * 0.75, lip - 0.06, center + dz * 1.25], 0.1, 0.08, p.steel);
  body.stripes(0, lip, center - 0.515, 1.2, 0.08, 9);
}

function ore(cargo: Machine) {
  // Colour comes from the resource in the renderer. Keep the mineral pale
  // here so both Voltaic and Viridian retain bright cleavage faces.
  const ore: MaterialDef = { color: [0.91, 0.98, 1], factionMask: 0, specHatch: 0.61, emissive: 0.38 };
  const tip: MaterialDef = { ...ore, color: [1, 1, 1], emissive: 0.8 };
  for (let row = -1; row <= 1; row++)
    for (let col = -1; col <= 1; col++) {
      const x = col * 0.29,
        z = row * 0.246,
        r = 0.2 - 0.023 * Math.abs(row * col);
      const height = 0.77 - 0.108 * Math.abs(col) - 0.127 * Math.abs(row) + col * row * 0.037;
      const dx = 0.061 * col + 0.035 * row,
        dz = 0.045 * row - 0.043 * col;
      const axis = { angleOffset: 0.48 * row + 0.73 * col, capBottom: false, capTop: false };
      cargo.addPrism(x, height * 0.36, z, 5, r, r * 0.81, height * 0.72, {
        ...ore,
        ...axis,
        topOffsetX: dx,
        topOffsetZ: dz,
      });
      cargo.addPrism(x + dx, height * 0.86, z + dz, 5, 0, r, height * 0.28, {
        ...tip,
        ...axis,
        topOffsetX: dx * 0.55,
        topOffsetZ: dz * 0.55,
      });
    }
}

// Furnace Hauler. The jaw and the skip are the whole machine; the crew get one corner.
export function hauler(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'harvester', 0.9);
  wheels(0.62, [-0.67, -0.055, 0.56], 0.33, 0.295);
  body.hull(
    0,
    [
      [-1.0, 0.8, 0.3, 0.5],
      [-0.86, 0.92, 0.2, 0.56],
      [0.66, 0.92, 0.18, 0.56],
      [0.84, 0.86, 0.26, 0.48],
    ],
    p.steel,
    p.iron
  );
  hopper(body);
  ore(part('cargo', [0, bed, center]));
  // Belt from the crushers up into the skip.
  body.hull(
    0,
    [
      [0.03, 0.34, 0.8, 1.12],
      [0.2, 0.34, 0.5, 1.09],
      [0.77, 0.34, 0.38, 0.64],
    ],
    p.steel,
    p.seam
  );
  for (let i = 0; i < 5; i++)
    body.addBox(0, 0.725 + i * 0.075, 0.679 - i * 0.099, 0.27, 0.035, 0.06, { ...p.gold, rot: [0.646, 0, 0] });
  for (const s of sides) {
    // One running board per side, cut up over the front wheel.
    body.profile(
      s * 0.53,
      s * 0.8,
      [
        [-1.02, 0.5],
        [-0.93, 0.6],
        [0.7, 0.6],
        [0.9, 0.42],
        [0.95, 0.5],
        [0.74, 0.69],
        [-0.96, 0.69],
        [-1.08, 0.56],
      ],
      p.red,
      p.red
    );
    // Two counter-running toothed rolls, each on its own Z shaft.
    const roll = part('crusher' + side(s), [s * 0.267, 0.637, 0.88]);
    roll.drum(0, 0, 0, 8, [
      [-0.152, 0.17, p.seam],
      [0.11, 0.18, p.iron],
      [0.14, 0.12, p.rim],
      [0.14, 0.07, p.seam],
      [0.17, 0, p.gold],
    ]);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      roll.addBox(0.19 * Math.cos(a), 0.19 * Math.sin(a), -0.018, 0.1, 0.08, 0.23, {
        ...(i % 2 ? p.gold : p.chalk),
        rot: [0, 0.16 * s, a],
      });
    }
  }
  body.cab(-0.46, 0.67, 0.42, 0.56, 0.54, 0.6);
  // Boiler and paired flues opposite the cab.
  body.armour(
    0.46,
    [
      [0.12, 0.5, 0.54, 0.38, 0.62, 0.8, 1.0],
      [0.22, 0.52, 0.58, 0.4, 0.62, 0.82, 1.1],
      [0.56, 0.52, 0.58, 0.4, 0.62, 0.82, 1.1],
      [0.74, 0.46, 0.52, 0.36, 0.6, 0.74, 0.9],
    ],
    { belly: p.steel, side: p.red, roof: p.iron, nose: p.steel }
  );
  body.vents(0.46, 1.1, 0.44, 0.3, 0.2, 3, p.lava);
  body.lamps(0.46, 0.72, 0.745, 0.32, 0.11, p.lava, 3);
  for (const x of [0.34, 0.58]) body.stack(x, 1.0, 0.2, 0.46, 0.1);
  const scoop = part('scoop', [0, 0.363, 0.727]);
  scoop.hull(
    0,
    [
      [0.075, 1.1, -0.2, -0.1],
      [0.337, 1.26, -0.27, -0.16],
      [0.62, 1.4, -0.29, -0.2],
    ],
    p.steel,
    p.plate
  );
  for (const s of sides) {
    // Deep side cheeks turn the plate into a jaw.
    scoop.profile(
      s * 0.62,
      s * 0.74,
      [
        [-0.1, -0.1],
        [0.2, -0.25],
        [0.7, -0.29],
        [0.74, -0.2],
        [0.42, 0.1],
        [-0.06, 0.13],
      ],
      p.gold,
      p.gold
    );
    scoop.joint(s * 0.7, 0, 0, s, 0.12, 0.12, p.red);
  }
  scoop.stripes(0, -0.195, 0.55, 1.14, 0.11, 8);
  for (let i = -3; i <= 3; i++)
    scoop.hull(
      i * 0.198,
      [
        [0.56, 0.15, -0.3, -0.17],
        [0.84, 0.06, -0.31, -0.27],
      ],
      p.steel,
      p.gold
    );
  return finish([
    [0, 0.181, 1.398],
    [0, 0.656, 0.977],
    [0, 1.221, -0.332],
  ]);
}

function scrap(cargo: Machine) {
  const p = cargo.p;
  for (let i = 0; i < 3; i++)
    for (let j = 0; j < 3; j++) {
      const h = 0.637 - 0.068 * Math.abs(i - 1) - 0.049 * Math.abs(j - 1);
      const x = (i - 1) * 0.284,
        z = (j - 1) * 0.25;
      cargo.addPrism(x, h * 0.5, z, 5, 0.217, 0.148, h, {
        ...[p.iron, p.rust, p.plate][(i + j) % 3],
        angleOffset: j * 0.56,
      });
      cargo.addBox(x, h, z, 0.318, 0.082, 0.136, {
        ...[p.rim, p.copper, p.steel][i],
        rot: [j * 0.432, i * j, i * 0.2 - 0.22],
      });
    }
  cargo.addPrism(0.104, 0.621, 0.012, 8, 0.182, 0.182, 0.128, { ...p.steel, axis: 'z', rot: [-0.32, 0.57, 0] });
}

// Magnet-Crawler. A yellow knuckle boom and a dinner-table magnet ahead of the skip.
export function crawler(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'salvager', 0.92);
  tracks(0.625, -0.071, 0.32, 0.45, 1.9, 3);
  body.hull(
    0,
    [
      [-0.98, 0.94, 0.24, 0.46],
      [-0.76, 0.98, 0.15, 0.57],
      [0.65, 0.98, 0.165, 0.57],
      [0.9, 0.92, 0.28, 0.42],
    ],
    p.steel,
    p.iron
  );
  hopper(body);
  scrap(part('cargo', [0, bed, center]));
  body.cab(-0.47, 0.53, 0.47, 0.5, 0.54, 0.6);
  body.armour(
    0.47,
    [
      [0.14, 0.42, 0.5, 0.38, 0.52, 0.66, 0.8],
      [0.22, 0.44, 0.54, 0.4, 0.52, 0.68, 0.88],
      [0.6, 0.44, 0.54, 0.4, 0.52, 0.68, 0.88],
      [0.78, 0.4, 0.46, 0.34, 0.5, 0.6, 0.7],
    ],
    { belly: p.steel, side: p.red, roof: p.red, nose: p.steel }
  );
  body.vents(0.47, 0.88, 0.41, 0.3, 0.26, 4, p.copper);
  for (const s of sides) {
    // Gathering forks reach under the magnet.
    body.hull(
      s * 0.5,
      [
        [0.66, 0.2, 0.18, 0.46],
        [1.08, 0.18, 0.08, 0.32],
        [1.36, 0.1, 0.05, 0.11],
      ],
      p.steel,
      p.gold
    );
    body.lamps(s * 0.3, 0.34, 0.905, 0.2, 0.09, p.hot, 1);
  }
  body.turn(0, 0.54, 0.373, 10, [
    [0, 0.27, p.steel],
    [0.12, 0.27, p.red],
    [0.19, 0.22, p.seam],
    [0.19, 0, p.seam],
  ]);
  const crane = part('crane', [0, 0.733, 0.373]);
  crane.profile(
    -0.12,
    0.12,
    [
      [-0.24, -0.02],
      [0.16, -0.02],
      [0.2, 0.34],
      [0.42, 0.52],
      [0.96, 0.46],
      [1.0, 0.58],
      [0.42, 0.74],
      [-0.02, 0.8],
      [-0.26, 0.5],
    ],
    p.gold,
    p.gold,
    0.03
  );
  crane.addPrism(0, 0.6, 0.1, 8, 0.14, 0.14, 0.34, { ...p.red, axis: 'x' });
  crane.addBox(0, 0.42, -0.24, 0.36, 0.3, 0.2, p.red);
  crane.addBox(0, 0.84, 0.02, 0.15, 0.09, 0.13, p.pilot);
  for (const s of sides) {
    crane.strut([s * 0.17, 0.1, 0.1], [s * 0.17, 0.5, 0.46], 0.06, 0.07, p.rim);
    crane.line([s * 0.05, 0.5, 0.9], [s * 0.17, 0.12, 0.9], 0.024, p.seam);
  }
  crane.turn(0, 0, 0.9, 12, [
    [-0.13, 0, p.arc],
    [-0.13, 0.24, p.arc],
    [-0.1, 0.3, p.seam],
    [-0.02, 0.3, p.arc],
    [0, 0.31, p.seam],
    [0.08, 0.31, p.red],
    [0.14, 0.2, p.red],
    [0.17, 0, p.chalk],
  ]);
  // The separator roller takes loose scraps below the magnet.
  const separator = part('cutter', [0, 0.241, 1.054]);
  separator.addPrism(0, 0, 0, 8, 0.107, 0.107, 0.8, { ...p.iron, axis: 'x' });
  for (let i = -2; i <= 2; i++)
    separator.addPrism(i * 0.14, 0, 0, 5, 0.172, 0.172, 0.068, {
      ...(i % 2 ? p.gold : p.plate),
      axis: 'x',
      angleOffset: i * 0.67,
    });
  return finish([
    [0, 0.266, 1.306],
    [0, 0.861, 1.202],
    [0, 1.248, -0.445],
  ]);
}
