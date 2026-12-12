import type { MaterialDef, ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { type Machine, rig, side, sides } from './workshop.js';

const bed = 0.59,
  lip = 1.046,
  center = -0.442;

// Common replaceable skip. The four flared walls have a contrasting folded
// rim and a dark liner so the contents remain legible at partial fill.
function hopper(body: Machine) {
  const p = body.p;
  body.addBox(0, bed - 0.06, center, 1.062, 0.12, 0.938, p.seam);
  const corners = (a: number, b: number, y: number): Vec3Tuple[] => [
    [a, y, center - b],
    [a, y, center + b],
    [-a, y, center + b],
    [-a, y, center - b],
  ];
  const base = corners(0.49, 0.43, bed - 0.016),
    rim = corners(0.66, 0.551, lip),
    inside = corners(0.578, 0.475, lip),
    floor = corners(0.445, 0.386, bed);
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    body.addQuad(base[i], rim[i], rim[j], base[j], i % 2 ? p.iron : p.red);
    body.addQuad(rim[i], inside[i], inside[j], rim[j], p.rim);
    body.addQuad(floor[i], floor[j], inside[j], inside[i], p.steel);
  }
  for (const s of sides) {
    for (const dz of [-0.384, 0, 0.384]) {
      body.strut(
        [s * 0.492, bed - 0.011, center + dz],
        [s * 0.668, lip - 0.011, center + dz * 1.2],
        0.076,
        0.061,
        p.steel
      );
    }
    body.addBox(s * 0.638, lip - 0.013, center, 0.118, 0.054, 1.104, p.red);
    body.vents(s * 0.638, lip + 0.014, center, 0.086, 0.543, 5, p.rim);
  }
  body.stripes(0, lip, center - 0.511, 1.125, 0.074, 10);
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

export function hauler(ctx: ModelFactoryHelpers) {
  const { p, body, part, wheels, finish } = rig(ctx, 'harvester', 0.9);
  wheels(0.638, [-0.646, -0.034, 0.565], 0.298, 0.268);
  body.hull(
    0,
    [
      [-0.958, 1.13, 0.266, 0.411],
      [-0.817, 1.21, 0.199, 0.552],
      [0.624, 1.235, 0.171, 0.547],
      [0.858, 1.15, 0.24, 0.49],
    ],
    p.steel,
    p.plate
  );
  hopper(body);
  ore(part('cargo', [0, bed, center]));
  // Belt rises between the two furnace shoulders to spill into the open skip.
  body.hull(
    0,
    [
      [0.018, 0.394, 0.888, 1.095],
      [0.184, 0.394, 0.503, 1.084],
      [0.772, 0.372, 0.381, 0.641],
    ],
    p.iron,
    p.seam
  );
  for (let i = 0; i < 5; i++)
    body.addBox(0, 0.715 + i * 0.075, 0.679 - i * 0.099, 0.298, 0.031, 0.054, { ...p.rim, rot: [0.646, 0, 0] });
  for (const s of sides) {
    const x = s * 0.643;
    body.hull(
      x,
      [
        [-0.944, 0.352, 0.52, 0.596],
        [-0.828, 0.352, 0.53, 0.664],
        [0.586, 0.352, 0.533, 0.679],
        [0.79, 0.352, 0.512, 0.565],
      ],
      p.iron,
      p.red
    );
    body.hull(
      s * 0.403,
      [
        [0.089, 0.449, 0.44, 1.036],
        [0.355, 0.449, 0.448, 1.14],
        [0.559, 0.449, 0.441, 1.14],
        [0.789, 0.449, 0.354, 0.911],
      ],
      p.red,
      p.plate,
      p.steel
    );
    body.stack(s * 0.414, 1.004, 0.232, 0.352, 0.093);
    body.vents(s * 0.411, 1.14, 0.453, 0.314, 0.16, 3);
    body.lamps(s * 0.48, 0.79, 0.789, 0.247, 0.148);
    body.addBox(s * 0.571, 0.944, 0.42, 0.2, 0.129, 0.5, p.gold);
    body.strut([s * 0.159, 0.629, 0.817], [s * 0.159, 1.094, 0.08], 0.071, 0.075, p.gold);
    // Two counter-running toothed rolls, each on its own Z shaft.
    const roll = part('crusher' + side(s), [s * 0.267, 0.637, 0.88]);
    roll.drum(0, 0, 0, 8, [
      [-0.152, 0.164, p.seam],
      [0.109, 0.17, p.iron],
      [0.141, 0.115, p.rim],
      [0.141, 0.066, p.seam],
      [0.168, 0, p.gold],
    ]);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      roll.addBox(0.178 * Math.cos(a), 0.178 * Math.sin(a), -0.018, 0.077, 0.068, 0.228, {
        ...(i % 2 ? p.brass : p.chalk),
        rot: [0, 0.16 * s, a],
      });
    }
  }
  const scoop = part('scoop', [0, 0.363, 0.727]);
  scoop.hull(
    0,
    [
      [0.075, 1.095, -0.18, -0.11],
      [0.337, 1.238, -0.258, -0.172],
      [0.62, 1.352, -0.286, -0.227],
    ],
    p.steel,
    p.plate
  );
  for (const s of sides) {
    scoop.hull(
      s * 0.567,
      [
        [-0.084, 0.15, -0.092, 0.094],
        [0.233, 0.152, -0.224, 0.071],
        [0.616, 0.115, -0.277, -0.174],
      ],
      p.red,
      p.gold
    );
    scoop.joint(s * 0.602, 0, 0, s, 0.111, 0.167);
    scoop.strut([s * 0.565, -0.068, 0.197], [s * 0.566, -0.16, 0.523], 0.17, 0.059, p.rim);
  }
  scoop.stripes(0, -0.219, 0.589, 0.94, 0.055, 8);
  for (let i = -3; i <= 3; i++)
    scoop.hull(
      i * 0.19,
      [
        [0.576, 0.132, -0.293, -0.202],
        [0.781, 0.067, -0.301, -0.269],
      ],
      p.iron,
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

export function crawler(ctx: ModelFactoryHelpers) {
  const { p, body, part, tracks, finish } = rig(ctx, 'salvager', 0.92);
  tracks(0.625, -0.071, 0.321, 0.439, 1.862);
  body.hull(
    0,
    [
      [-0.966, 1.07, 0.24, 0.446],
      [-0.72, 1.18, 0.15, 0.57],
      [0.648, 1.17, 0.165, 0.57],
      [0.893, 1.06, 0.28, 0.411],
    ],
    p.iron,
    p.steel
  );
  hopper(body);
  scrap(part('cargo', [0, bed, center]));
  body.cab(-0.404, 0.518, 0.46, 0.446, 0.518, 0.576);
  body.hull(
    0.417,
    [
      [0.071, 0.456, 0.51, 0.752],
      [0.205, 0.454, 0.494, 0.841],
      [0.619, 0.46, 0.489, 0.841],
      [0.781, 0.429, 0.436, 0.654],
    ],
    p.plate,
    p.red
  );
  body.vents(0.413, 0.841, 0.42, 0.311, 0.342, 5, p.copper);
  for (const s of sides) {
    body.hull(
      s * 0.471,
      [
        [0.683, 0.178, 0.187, 0.447],
        [1.076, 0.169, 0.087, 0.335],
        [1.327, 0.123, 0.06, 0.115],
      ],
      p.steel,
      p.gold
    );
    body.lamps(s * 0.368, 0.37, 0.895, 0.177, 0.082, p.arc);
  }
  body.turn(0, 0.522, 0.373, 8, [
    [0, 0.235, p.seam],
    [0.174, 0.219, p.iron],
    [0.221, 0.203, p.gold],
    [0.221, 0, p.seam],
  ]);
  // Knuckle boom and the suspended, energised horseshoe magnet.
  const crane = part('crane', [0, 0.733, 0.373]);
  crane.hull(
    0,
    [
      [-0.209, 0.275, -0.066, 0.387],
      [-0.092, 0.293, -0.033, 0.723],
      [0.125, 0.236, 0.016, 0.712],
      [0.391, 0.199, 0.477, 0.647],
      [0.838, 0.163, 0.429, 0.567],
    ],
    p.gold,
    p.red,
    p.seam
  );
  crane.joint(0, 0.584, 0, 1, 0.14, 0.344);
  for (const s of sides) {
    crane.strut([s * 0.113, 0.112, 0.037], [s * 0.113, 0.53, 0.573], 0.059, 0.071, p.steel);
    crane.line([s * 0.067, 0.455, 0.721], [s * 0.127, 0.133, 0.862], 0.022, p.rim);
    crane.line([s * 0.058, 0.461, 0.819], [s * 0.132, 0.133, 0.913], 0.023, p.seam);
  }
  crane.addBox(0, 0.747, -0.035, 0.156, 0.073, 0.129, p.pilot);
  crane.turn(0, 0, 0.884, 8, [
    [-0.12, 0, p.arc],
    [-0.12, 0.21, p.blue],
    [-0.055, 0.227, p.seam],
    [0.009, 0.232, p.arc],
    [0.114, 0.175, p.red],
    [0.14, 0, p.rim],
  ]);
  // A second separator roller takes the loose scraps below the magnet.
  const separator = part('cutter', [0, 0.241, 1.054]);
  separator.addPrism(0, 0, 0, 8, 0.107, 0.107, 0.87, { ...p.iron, axis: 'x' });
  for (let i = -2; i <= 2; i++)
    separator.addPrism(i * 0.14, 0, 0, 5, 0.172, 0.172, 0.068, {
      ...(i % 2 ? p.brass : p.plate),
      axis: 'x',
      angleOffset: i * 0.67,
    });
  return finish([
    [0, 0.266, 1.306],
    [0, 0.861, 1.202],
    [0, 1.248, -0.445],
  ]);
}
