import type { ModelFactoryHelpers, Vec3Tuple } from '../../models.js';
import { duct, impeller } from './flight.js';
import { rig, side, sides } from './workshop.js';

export function interceptor(ctx: ModelFactoryHelpers) {
  const { body, part, p, finish } = rig(ctx, 'interceptor', 0.71);
  // The broad shoulder covers the swing pivots even at full sweep.
  body.hull(
    0,
    [
      [-0.96, 0.37, 0.32, 0.43],
      [-0.52, 0.6, 0.21, 0.55, 0.38],
      [0.17, 0.69, 0.18, 0.56, 0.44],
      [0.66, 0.34, 0.22, 0.47, 0.19],
      [1.25, 0.048, 0.29, 0.338],
    ],
    p.steel,
    p.red,
    p.gold
  );
  body.hull(
    0,
    [
      [-0.19, 0.24, 0.49, 0.55],
      [0.18, 0.31, 0.49, 0.706, 0.168],
      [0.39, 0.28, 0.465, 0.686, 0.168],
      [0.81, 0.133, 0.39, 0.428],
    ],
    p.seam,
    p.blue
  );
  body.strut([0, 0.682, 0.39], [0, 0.424, 0.81], 0.027, 0.023, p.iron);
  body.addBox(0, 0.692, 0.311, 0.214, 0.03, 0.042, { ...p.seam, rot: [0.096, 0, 0] });
  body.vents(0, 0.553, -0.356, 0.183, 0.246);
  const flare = part('exhaust', [0, 0.371, -0.833]);
  for (const s of sides) {
    body.drum(s * 0.245, 0.371, 0, 8, [
      [-0.827, 0, p.hot],
      [-0.841, 0.104, p.lava],
      [-0.84, 0.141, p.rim],
      [-0.703, 0.174, p.steel],
      [-0.592, 0.18, p.gold],
      [-0.084, 0.208, p.iron],
      [0.304, 0.185, p.red],
      [0.361, 0.155, p.rim],
      [0.326, 0, p.black],
    ]);
    flare.drum(s * 0.245, 0, 0, 6, [
      [-0.34, 0, p.lava],
      [-0.077, 0.069, p.hot],
      [0.019, 0.1, p.lava],
    ]);
    const pivot = s * 0.302;
    body.turn(pivot, 0.471, -0.031, 8, [
      [0, 0.134, p.steel],
      [0.1, 0.142, p.red],
      [0.123, 0.12, p.plate],
      [0.123, 0, p.gold],
    ]);
    const wing = part('sweep' + side(s), [pivot, 0.414, -0.031]);
    const panel = (x: number, y: number, fore: number, aft: number): Vec3Tuple[] => [
      [x * s, y, fore],
      [x * s, y, aft],
      [x * s, y - 0.065, aft],
      [x * s, y - 0.04, fore],
    ];
    const spans = [
      panel(-0.093, 0.06, 0.349, -0.481),
      panel(0.546, 0.058, -0.068, -0.513),
      panel(0.646, 0.058, -0.141, -0.512),
      panel(0.923, 0.055, -0.335, -0.508),
    ];
    for (let i = 1; i < spans.length; i++) {
      const a = spans[i - 1],
        b = spans[i];
      wing.addQuad(a[0], a[1], b[1], b[0], i === 2 ? p.chalk : p.red, [0, 1, 0]);
      wing.addQuad(a[1], a[2], b[2], b[1], p.iron, [0, 0, -1]);
      wing.addQuad(a[2], a[3], b[3], b[2], p.steel, [0, -1, 0]);
      wing.addQuad(a[3], a[0], b[0], b[3], p.gold, [0, 0, 1]);
    }
    wing.addBox(0.908 * s, 0.025, -0.405, 0.07, 0.085, 0.297, p.steel);
    wing.lamps(0.908 * s, 0.025, -0.255, 0.063, 0.072, p.running, 1);
    wing.chevron(0.324 * s, 0.061, -0.263, 0.238, 0.154);
    body.hull(
      s * 0.241,
      [
        [-1.019, 0.048, 0.801, 0.891],
        [-0.864, 0.063, 0.504, 0.883],
        [-0.653, 0.08, 0.447, 0.712],
        [-0.414, 0.095, 0.46, 0.533],
      ],
      p.red,
      p.chalk
    );
    body.strut([s * 0.15, 0.331, 0.61], [s * 0.501, 0.37, 0.492], 0.137, 0.049, p.plate);
  }
  return finish();
}

export function dropship(ctx: ModelFactoryHelpers) {
  const { body, part, p, finish } = rig(ctx, 'dropship', 1.06);
  // Ribbed container slung below an overhead truss. Ducts and hubs pitch together.
  body.shell(0, 0.112, -0.189, 0.907, 0.546, 1.786, p.steel, 0.105, 0.074, p.iron);
  body.hull(
    0,
    [
      [-1.168, 0.511, 0.47, 0.649],
      [-0.834, 0.779, 0.52, 0.83, 0.609],
      [0.55, 0.806, 0.488, 0.83, 0.591],
      [0.914, 0.761, 0.184, 0.725, 0.583],
      [1.218, 0.512, 0.236, 0.443],
    ],
    p.iron,
    p.red,
    p.plate
  );
  body.hull(
    0,
    [
      [0.536, 0.604, 0.627, 0.835],
      [0.813, 0.728, 0.511, 0.849, 0.49],
      [1.164, 0.57, 0.448, 0.555, 0.465],
    ],
    p.seam,
    p.blue
  );
  body.strut([0, 0.851, 0.807], [0, 0.556, 1.17], 0.047, 0.033, p.steel);
  body.lamps(0, 0.326, 1.22, 0.409, 0.105, p.hot, 3);
  body.vents(0, 0.831, -0.601, 0.356, 0.287, 5);
  body.chevron(0, 0.831, 0.12, 0.431, 0.202);
  // Cream collar behind the flight deck and a striped sill above the tail ramp.
  body.hull(
    0,
    [
      [0.36, 0.83, 0.46, 0.848, 0.62],
      [0.54, 0.83, 0.46, 0.848, 0.62],
    ],
    p.chalk,
    p.chalk
  );
  body.stripes(0, 0.831, -0.8, 0.56, 0.1, 7);
  body.addBox(0, 0.831, -0.09, 0.54, 0.042, 0.145, p.seam);
  part('payload', [0, 0.857, -0.09]).addBox(0, 0, 0, 0.476, 0.022, 0.079, p.arc);
  for (const s of sides) {
    body.addBox(0.368 * s, 0.108, -0.145, 0.157, 0.102, 1.7, p.seam);
    for (let i = 0; i < 4; i++) {
      const z = 0.432 - 0.399 * i;
      body.addBox(s * 0.454, 0.385, z, 0.047, 0.411, 0.319, p.plate);
      body.addBox(s * 0.478, 0.48, z, 0.017, 0.103, 0.197, p.blue);
      body.addBox(s * 0.415, 0.438, z - 0.192, 0.144, 0.647, 0.076, p.gold);
    }
    body.addBox(s * 0.192, 0.342, -1.088, 0.354, 0.382, 0.061, p.red);
    body.addBox(s * 0.275, 0.476, -1.12, 0.104, 0.049, 0.022, p.pilot);
    body.addBox(s * 0.081, 0.316, -1.124, 0.073, 0.148, 0.024, p.steel);
    for (let i = 0; i < 3; i++) body.addBox(s * 0.231, 0.257 + 0.056 * i, -1.12, 0.143, 0.029, 0.019, p.seam);
    for (const end of sides) {
      const z = end * 0.651 - 0.036,
        x = 0.99 * s;
      const index = (end === 1 ? 2 : 0) + (s === 1 ? 1 : 0);
      body.strut([s * 0.254, 0.648, z], [x * 0.644, 0.71, z], 0.194, 0.121, p.red);
      body.joint(s * 0.536, 0.684, z, s, 0.107, 0.164);
      const hinge = 'lift' + index;
      duct(part(hinge, [x, 0.708, z]), 0, 0, 0, 0.325);
      impeller(part('rotor' + index, [0, 0.008, 0], hinge), 0.325, 5, s * end);
    }
  }
  return finish();
}
