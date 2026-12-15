import {
  axle,
  bar,
  cab,
  caution,
  fold,
  hand,
  hull,
  rig,
  sides,
  stack,
  tooth,
  type Metal,
  type Paint,
  type Point,
  type Rig,
  type Shop,
} from './garage.js';
import { bumper, engine, plough } from './chassis.js';

function truck(g: Rig, wrecker: boolean) {
  const { body: m, p } = g;
  const length = wrecker ? 1.67 : 1.47;
  const front = length / 2;
  const radius = wrecker ? 0.26 : 0.236;
  for (const [i, z] of [radius - front, 0.03, front - radius * 0.87].entries())
    axle(g, i, 0.511, z, radius, 0.242, p.zinc);
  hull(m, 0, 0.327, 0, 0.842, 0.297, length, 0.065, p.scrapIron, 0.989, 0, p.primer);
  for (const s of sides) {
    m.addBox(s * 0.473, 0.51, 0, 0.299, 0.081, length * 0.93, s > 0 ? p.rustPlate : p.rustOrange);
    m.addBox(s * 0.463, 0.536, front - 0.34, 0.311, 0.076, 0.162, p.ochre);
  }
  cab(m, p, 0, 0.474, front - 0.337, 0.698, 0.362, 0.521);
  bumper(m, p, front, 0.282, 1.083);
  m.addBox(0, 0.436, front - 0.011, 0.424, 0.222, 0.076, p.sootIron);
  for (let i = -2; i < 3; i++) m.addBox(0.074 * i, 0.42, front + 0.036, 0.032, 0.186, 0.024, p.zinc);
}

function winch(g: Rig) {
  const { body: m, p, part } = g;
  const drum = part('flywheel', [0, 0.716, -0.517]);
  drum.addCylinder(0, 0, 0, 0.151, 0.151, 0.598, 8, { ...p.scrapIron, axis: 'x' });
  for (const s of sides) {
    const x = s * 0.348;
    drum.addCylinder(x, 0, 0, 0.19, 0.19, 0.121, 8, { ...p.ochre, axis: 'x' });
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3;
      drum.addBox(x + s * 0.059, Math.cos(a) * 0.1, Math.sin(a) * 0.1, 0.029, 0.139, 0.054, {
        ...p.burntIron,
        rot: [a, 0, 0],
      });
    }
    fold(
      m,
      0.241 * s,
      0.067,
      [
        [-0.745, 0.404],
        [-0.193, 0.461],
        [-0.416, 0.775],
        [-0.594, 0.777],
      ],
      p.primer
    );
  }
}

function towRig(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  truck(g, true);
  winch(g);
  // Pivoted A-frame over the rear reel, with a suspended hook and hazard block.
  const hook = part('crane', [0, 0.563, -0.179]);
  for (const s of sides) {
    bar(hook, [s * 0.312, 0, 0], [s * 0.057, 0.624, -0.772], 0.091, p.hazardAmber, 0.126);
    bar(hook, [s * 0.281, 0.011, -0.076], [s * 0.127, 0.422, -0.712], 0.047, p.zinc);
  }
  hook.addCylinder(0, 0.621, -0.779, 0.094, 0.098, 0.233, 7, { ...p.oiledSteel, axis: 'x' });
  hook.addBox(0, 0.435, -0.825, 0.034, 0.396, 0.037, p.sootIron);
  hook.addBox(0, 0.225, -0.824, 0.173, 0.154, 0.123, p.ochre);
  hook.addBox(0, 0.224, -0.884, 0.171, 0.043, 0.018, { ...p.scrapIron, rot: [0, 0, 0.56] });
  bar(hook, [0, 0.18, -0.821], [0.068, 0.051, -0.821], 0.056, p.zinc);
  bar(hook, [0.068, 0.051, -0.821], [-0.031, 0.014, -0.821], 0.055, p.zinc);
  bar(hook, [-0.031, 0.014, -0.821], [-0.095, 0.093, -0.821], 0.047, p.zinc);
  m.addCylinder(0, 0.7, 0.036, 0.186, 0.233, 0.45, 8, p.oiledSteel);
  const t = part('turret', [0, 0.921, 0.058]);
  hull(t, 0, 0.044, 0.076, 0.442, 0.186, 0.422, 0.082, p.rustOrange, 0.827);
  t.addBox(-0.178, 0.163, 0.033, 0.125, 0.104, 0.153, p.scrapIron);
  t.addBox(-0.178, 0.163, 0.111, 0.084, 0.064, 0.028, p.arcCyan);
  const line = part('barrel', [0, 0.103, 0.185], 'turret');
  line.addCylinder(0, 0, 0.212, 0.056, 0.081, 0.494, 7, { ...p.zinc, axis: 'z' });
  line.addBox(0, 0, 0.396, 0.163, 0.144, 0.118, p.oiledSteel);
  tooth(line, [0, 0, 0.462], [0, 0, 0.723], 0.281, 0.148, p.ochre);
  for (const s of sides) tooth(line, [s * 0.095, 0, 0.49], [s * 0.193, 0, 0.325], 0.091, 0.077, p.zinc);
  return g.finish('towrig', 0.84);
}

// The top slot of each stack leaves the waiting saw visible from above.
function cage(m: Metal, p: Paint, s: number) {
  m.addBox(0, 0.006, 0, 0.503, 0.081, 0.484, p.oiledSteel);
  m.addCylinder(0, 0.256, 0, 0.19, 0.19, 0.461, 8, p.sootIron);
  for (let i = 0; i < 3; i++) {
    const y = 0.135 + i * 0.156;
    m.addCylinder(0, y, 0, 0.239, 0.253, 0.056, 8, { ...(i === 2 ? p.oiledSteel : p.scrapIron), capBottom: false });
    m.addBox(0, y, 0.241, 0.199, 0.034, 0.033, i === 2 ? p.weldArc : p.dieselEmber);
  }
  for (const a of sides) for (const b of sides) m.addBox(a * 0.21, 0.25, b * 0.206, 0.052, 0.552, 0.047, p.weldedBrass);
  for (const a of sides) {
    m.addBox(a * 0.212, 0.516, 0, 0.055, 0.042, 0.464, p.hazardAmber);
    m.addBox(0, 0.512, a * 0.211, 0.454, 0.047, 0.05, p.hazardAmber);
  }
  const edge = (k: number, r: number): Point => [r * Math.sin(k * s), 0.495, r * Math.cos(k * s)];
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    m.addTriangle(
      edge(a, 0.103),
      edge(a + 0.66, 0.103),
      edge(a + 0.112, 0.277),
      null,
      null,
      null,
      p.chalkStencil,
      [0, 1, 0]
    );
  }
  m.addCylinder(0, 0.487, 0, 0.083, 0.128, 0.073, 7, p.rustOrange);
  m.addBox(0, 0.532, 0, 0.119, 0.026, 0.055, p.warningRed);
}

function swarmBus(shop: Shop) {
  const g = rig(shop),
    { part, body: m, p } = g;
  truck(g, false);
  m.addCylinder(0, 0.651, -0.254, 0.309, 0.373, 0.322, 8, p.oiledSteel);
  const t = part('turret', [0, 0.793, -0.25]);
  hull(t, 0, 0.03, 0, 0.957, 0.099, 0.579, 0.073, p.rustOrange, 0.969);
  t.addBox(0, 0.244, -0.021, 0.169, 0.494, 0.428, p.scrapIron);
  t.addBox(0, 0.478, -0.031, 0.187, 0.113, 0.458, p.rustOrange);
  t.addBox(0, 0.379, 0.199, 0.123, 0.059, 0.034, p.weldArc);
  for (const s of sides) cage(part('pod' + hand(s), [s * 0.333, 0.054, 0], 'turret'), p, s);
  return g.finish('swarmer', 0.85);
}

function landTrain(shop: Shop) {
  const g = rig(shop),
    { part, p, body: m } = g;
  for (const [i, z] of [-0.774, -0.276, 0.284, 0.792].entries())
    axle(g, i, 0.59, z, 0.248, 0.293, i === 0 ? p.hazardAmber : p.zinc);
  hull(m, 0, 0.341, 0, 1.068, 0.264, 2.062, 0.11, p.scrapIron);
  for (const s of sides) {
    m.addBox(0.573 * s, 0.493, 0, 0.368, 0.087, 1.919, p.rustPlate);
    stack(m, p, 0.531 * s, 0.522, 0.197, s > 0 ? 0.551 : 0.662, 0.081);
    m.addBox(0.462 * s, 0.621, 0.629, 0.153, 0.181, 0.466, p.rustOrange);
    m.addBox(0.44 * s, 0.618, 0.886, 0.128, 0.108, 0.089, p.weldArc);
  }
  cab(m, p, 0, 0.451, 0.568, 0.871, 0.555, 0.706, p.rustOrange);
  hull(m, 0, 0.577, 0.931, 0.659, 0.343, 0.268, 0.067, p.primer, 0.91);
  m.addBox(0, 0.58, 1.054, 0.49, 0.264, 0.058, p.sootIron);
  for (let k = -3; k <= 3; k++) m.addBox(0.064 * k, 0.579, 1.093, 0.029, 0.243, 0.031, p.zinc);
  m.addBox(0, 0.292, 1.044, 1.22, 0.144, 0.118, p.oiledSteel);
  caution(m, p, 0, 0.298, 1.106, 0.955, 0.081, 10);
  // A folded shipping container command module, divided from the cab by a flexible neck.
  m.addBox(0, 0.684, -0.521, 1.136, 0.419, 0.992, p.rustOrangeMatte);
  m.addBox(0, 0.928, -0.514, 1.199, 0.098, 1.047, p.zinc);
  for (const s of sides) {
    for (let i = 0; i < 4; i++)
      m.addBox(0.574 * s, 0.696, -0.15 - 0.253 * i, 0.057, 0.436, 0.069, i % 2 ? p.primer : p.rustPlate);
    m.addBox(0.473 * s, 0.984, -0.524, 0.106, 0.053, 0.992, p.hazardAmber);
  }
  hull(m, 0, 1.001, -0.499, 0.532, 0.136, 0.706, 0.086, p.scrapIron, 0.856, 0, p.rustPlate);
  m.addCylinder(0, 1.104, -0.512, 0.09, 0.163, 0.11, 7, p.oiledSteel);
  const dish = part('dish', [0, 1.152, -0.512]);
  dish.addCylinder(0, 0.066, 0, 0.229, 0.063, 0.142, 8, {
    ...p.chalkStencil,
    axis: 'z',
    rot: [-0.537, 0, 0],
    aspectZ: 0.747,
  });
  dish.addCylinder(0, 0.096, 0.051, 0.177, 0.083, 0.099, 8, {
    ...p.scrapIron,
    axis: 'z',
    rot: [-0.537, 0, 0],
    aspectZ: 0.739,
  });
  bar(dish, [0, 0.072, 0.053], [0, 0.17, 0.244], 0.045, p.zinc);
  dish.addBox(0, 0.186, 0.254, 0.054, 0.067, 0.052, p.strobeAmber);
  return g.finish('mcv', 1.05);
}

// Offset hoist leaves three clear slots in the flatbed and one working headlight.
function pitBoss(shop: Shop) {
  const g = rig(shop),
    { body: m, p, part } = g;
  for (const [i, z] of [-0.752, -0.208, 0.674].entries())
    axle(g, i, 0.481, z, 0.253, 0.237, i === 1 ? p.zinc : p.hazardAmber);
  hull(m, 0, 0.331, 0, 0.884, 0.288, 2.038, 0.117, p.scrapIron, 0.938, 0, p.rustPlate);
  cab(m, p, 0.093, 0.454, 0.648, 0.791, 0.536, 0.62);
  m.addBox(0.105, 0.563, 0.96, 0.494, 0.179, 0.065, p.sootIron);
  for (let i = -2; i <= 2; i++) m.addBox(0.105 + i * 0.085, 0.559, 0.998, 0.032, 0.149, 0.027, p.zinc);
  m.addBox(0.097, 1.044, 0.824, 0.556, 0.066, 0.084, p.oiledSteel);
  for (let i = -1; i <= 1; i++) m.addBox(0.096 + i * 0.171, 1.053, 0.868, 0.113, 0.045, 0.032, p.strobeAmber);
  engine(m, p, -0.442, 0.564, 0.671, 0.243, 0.52);
  stack(m, p, -0.459, 0.683, 0.449, 0.471, 0.066);
  stack(m, p, -0.478, 0.631, 0.641, 0.318, 0.054);
  hull(m, 0, 0.361, 1.011, 1.113, 0.189, 0.129, 0.031, p.oiledSteel);
  caution(m, p, -0.077, 0.367, 1.079, 0.699, 0.085, 7);
  m.addBox(0.401, 0.389, 1.094, 0.143, 0.095, 0.041, p.weldArc);
  for (const side of sides)
    m.addBox(side * 0.48, 0.535, -0.355, 0.27, 0.066, 1.296, side === 1 ? p.rustOrange : p.primer);
  for (let i = 0; i < 3; i++) {
    const z = -0.811 + i * 0.387;
    const plate = [p.rustOrange, p.ochre, p.corrugatedTin][i];
    hull(m, 0, 0.518, z, 0.816, 0.116, 0.366, 0.053, p.sootIron);
    for (const side of sides) {
      m.addBox(side * 0.338, 0.613, z, 0.136, 0.184, 0.294, plate);
      m.addBox(side * 0.264, 0.629, z, 0.036, 0.063, 0.137, p.dieselEmber);
    }
    for (let j = -1; j <= 1; j++) m.addBox(0, 0.587, z + j * 0.087, 0.508, 0.031, 0.051, p.scrapIron);
  }
  m.addCylinder(-0.468, 0.593, 0.109, 0.145, 0.167, 0.22, 7, p.burntIron);
  const elbow: Point = [-0.41, 1.172, -0.13],
    tip: Point = [-0.122, 1.281, -0.766];
  bar(m, [-0.464, 0.65, 0.113], elbow, 0.119, p.ochre);
  bar(m, elbow, tip, 0.097, p.hazardAmber, 0.113);
  bar(m, [-0.459, 0.69, -0.016], [-0.288, 1.195, -0.392], 0.049, p.zinc);
  m.addCylinder(...elbow, 0.093, 0.093, 0.172, 7, { ...p.oiledSteel, axis: 'x' });
  const chain = part('antenna', tip);
  chain.addCylinder(0, -0.152, 0, 0.018, 0.019, 0.311, 5, p.sootIron);
  chain.addBox(0, -0.326, 0, 0.136, 0.114, 0.126, p.ochre);
  chain.addBox(0, -0.355, 0, 0.141, 0.035, 0.136, p.zinc);
  bar(chain, [0, -0.381, 0], [0.061, -0.446, 0], 0.029, p.oiledSteel);
  bar(chain, [0.061, -0.446, 0], [0.112, -0.399, 0], 0.032, p.oiledSteel);
  return g.finish('logistics', 0.86);
}

function radioMast(m: Metal, p: Paint, x: number, z: number, height: number): Point {
  for (const s of sides) {
    bar(m, [x + s * 0.084, 0, z], [x + s * 0.017, height, z], 0.032, p.zinc);
    for (let i = 0; i < 4; i++) {
      const a = i / 4,
        b = (i + 1) / 4;
      bar(
        m,
        [x + s * (0.084 - 0.067 * a), a * height, z],
        [x - s * (0.084 - 0.067 * b), b * height, z],
        0.021,
        p.burntIron
      );
    }
  }
  m.addBox(x, height * 0.84, z, 0.275, 0.025, 0.055, p.ochre);
  m.addBox(x, height, z, 0.096, 0.098, 0.084, p.strobeEmber);
  return [x, height, z];
}

function fortress(shop: Shop) {
  const g = rig(shop),
    { p, body: m, part } = g;
  for (const [i, z] of [-0.762, 0, 0.778].entries())
    axle(g, i, 0.839, z, 0.376, 0.369, i === 1 ? p.zinc : p.rustOrange, 10);
  hull(m, 0, 0.499, -0.008, 1.465, 0.507, 2.212, 0.208, p.scrapIron, 0.964, 0, p.primer);
  plough(m, p, 1.028, 0.398, 1.946, 0.512);
  cab(m, p, 0, 0.709, 0.711, 1.081, 0.313, 0.552);
  engine(m, p, 0, 0.713, -0.88, 0.979, 0.433);
  for (const s of sides) {
    const x = s * 0.799;
    fold(
      m,
      x,
      0.418,
      [
        [-1.119, 0.691],
        [1.094, 0.702],
        [0.971, 0.862],
        [-0.951, 0.877],
      ],
      p.rustPlate,
      p.primer
    );
    m.addBox(x, 0.895, 0.202, 0.411, 0.087, 0.968, p.rustOrange);
    m.addBox(x, 0.943, 0.246, 0.412, 0.024, 0.104, p.chalkStencil);
    for (let i = 0; i < 3; i++) stack(m, p, x, 0.846, -0.501 - 0.224 * i, 0.332 + 0.152 * i, 0.097);
    m.addBox(x, 0.814, 0.898, 0.286, 0.134, 0.206, p.oiledSteel);
    m.addBox(x, 0.833, 0.992, 0.219, 0.073, 0.064, p.weldArc);
    tooth(m, [s * 0.879, 0.537, 1.004], [s * 1.053, 0.905, 1.422], 0.198, 0.294, p.chalkStencil);
    m.addBox(s * 1.035, 0.729, -0.023, 0.048, 0.229, 1.409, p.oiledSteel);
    for (let j = -1; j < 2; j++)
      m.addBox(s * 1.057, 0.718, 0.447 * j, 0.043, 0.19, 0.328, j === 1 ? p.hazardAmber : p.rustPlate);
  }
  m.addCylinder(0, 0.902, -0.088, 0.537, 0.612, 0.346, 10, p.oiledSteel);

  // The three radio towers share one articulated platform, so the sagging
  // signal cables stay attached while the mast whips under braking.
  hull(m, 0, 1.086, 0, 1.089, 0.183, 1.067, 0.116, p.rustOrange, 0.947, 0, p.primer);
  m.addCylinder(0, 1.254, 0, 0.407, 0.496, 0.19, 10, p.sootIron);
  m.addCylinder(0, 1.347, 0, 0.411, 0.413, 0.074, 10, p.weldedBrass);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    const x = 0.412 * Math.sin(a),
      z = 0.412 * Math.cos(a);
    bar(m, [x, 1.317, z], [1.2 * x, 1.879, 1.2 * z], 0.061, p.oiledSteel);
    m.addBox(1.2 * x, 1.878, 1.2 * z, 0.073, 0.095, 0.076, p.strobeAmber);
  }
  const dynamo = part('radar', [0, 1.485, 0]);
  dynamo.addCylinder(0, 0, 0, 0.262, 0.302, 0.25, 8, p.rustPlate);
  for (let n = 0; n < 6; n++) {
    const a = (Math.PI * n) / 3;
    dynamo.addBox(0.284 * Math.sin(a), 0, 0.284 * Math.cos(a), 0.092, 0.245, 0.066, {
      ...p.dieselEmber,
      rot: [0, a, 0],
    });
  }
  const array = part('mast', [0, 0.943, 0]);
  const left = radioMast(array, p, -0.887, 0.386, 1.225);
  const back = radioMast(array, p, -0.25, -0.717, 1.617);
  const right = radioMast(array, p, 0.764, -0.286, 1.463);
  array.addPipe([left, [-0.562, 1.026, -0.097], back, [0.168, 1.144, -0.478], right], 0.018, 4, p.sootIron);
  dynamo.addCylinder(0, 0.217, 0, 0.201, 0.134, 0.203, 8, p.oiledSteel);
  dynamo.addCylinder(0, 0.322, 0, 0.258, 0.244, 0.057, 8, p.hazardAmber);
  const cell = part('sealedCore', [0, 2.1, 0]);
  cell.addCylinder(0, 0, 0, 0.232, 0.213, 0.475, 8, p.sootIron);
  for (const s of sides) cell.addCylinder(0, s * 0.138, 0, 0.251, 0.251, 0.068, 8, p.weldedBrass);
  cell.addCylinder(0, 0.25, 0, 0.164, 0.202, 0.087, 8, p.scrapIron);
  return g.finish('leviathan', 1.28);
}

export function buildConvoy(shop: Shop) {
  return {
    logistics: pitBoss(shop),
    towrig: towRig(shop),
    swarmer: swarmBus(shop),
    mcv: landTrain(shop),
    leviathan: fortress(shop),
  };
}
