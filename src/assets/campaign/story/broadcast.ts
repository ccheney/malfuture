import {
  Workshop,
  install,
  amber,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

const red = paint([0.83, 0.078, 0.044]),
  orange = paint([0.98, 0.285, 0.025]),
  cyan = paint([0.04, 0.85, 1], 1),
  ivory = paint([0.96, 0.93, 0.82]),
  white = paint([1, 0.98, 0.83], 1.25),
  duster = paint([0.43, 0.19, 0.076]),
  teal = paint([0.057, 0.365, 0.37]),
  wine = paint([0.52, 0.097, 0.225]),
  skin = paint([0.72, 0.41, 0.25]),
  oak = paint([0.69, 0.396, 0.17]),
  graphite = paint([0.035, 0.045, 0.067]),
  slate = paint([0.21, 0.27, 0.34]),
  wetsuit = paint([0.16, 0.32, 0.41]),
  indigo = paint([0.044, 0.113, 0.263]);
const sides = [-1, 1],
  tau = 2 * Math.PI;

function lens(m: Workshop, x: number, y: number, z: number, r: number, d: number, p: Paint, axis: 'z' | 'x' = 'z') {
  m.addCylinder(x, y, z, r, r, d, 16, { ...p, axis });
}
function wheel(m: Workshop, x: number, y: number, z: number, r: number) {
  lens(m, x, y, z, r, r * 0.58, graphite, 'x');
  lens(m, x, y, z, r * 0.72, r * 0.61, steel, 'x');
  lens(m, x, y, z, r * 0.58, r * 0.65, ink, 'x');
  lens(m, x, y, z, r * 0.28, r * 0.7, brass, 'x');
}

// The street unit has lost the hotel's full-width cleaner. Mount a
// worn bristle hub in its place without changing the Aurelia casting.
function adapter(m: Workshop) {
  for (const d of sides) {
    wheel(m, 0.305 * d, 0.128, -0.091, 0.128);
    lens(m, d * 0.276, 0.295, 0.132, 0.097, 0.122, iron, 'x');
    lens(m, d * 0.336, 0.295, 0.132, 0.082, 0.017, brass, 'x');
    lens(m, d * 0.345, 0.295, 0.132, 0.043, 0.021, steel, 'x');
    m.beam([d * 0.275, 0.299, 0.166], [d * 0.114, 0.215, 0.51], 0.072, orange);
    m.beam([d * 0.274, 0.403, 0.096], [d * 0.281, 0.213, -0.154], 0.049, copper);
    m.box(d * 0.276, 0.435, 0, 0.017, 0.191, 0.288, orange);
    for (let j = -1; j <= 1; j++) m.box(d * 0.291, 0.43 + 0.041 * j, 0, 0.011, 0.016, 0.231, steel);
  }
  m.drum(0, 0.194, 0.51, 0.062, 0.142, ink);
  m.drum(0, 0.226, 0.51, 0.084, 0.035, brass);
  m.box(0, 0.219, 0.51, 0.315, 0.056, 0.086, steel);
  m.beam([-0.184, 0.499, -0.112], [-0.224, 0.768, -0.172], 0.013, iron);
  m.drum(-0.224, 0.768, -0.172, 0.021, 0.042, amber);
}
function brush(m: Workshop) {
  m.drum(0, 0.107, 0, 0.14, 0.049, orange, 16, 0.231);
  m.drum(0, 0.081, 0, 0.235, 0.03, iron, 16);
  for (let i = 0; i < 12; i++) {
    const a = (tau * i) / 12,
      x = Math.sin(a),
      z = Math.cos(a);
    m.drum(x * 0.19, 0.105, z * 0.19, 0.013, 0.04, brass, 6);
    if (i % 4 === 0) {
      m.beam([x * 0.17, 0.083, z * 0.17], [x * 0.236, 0.043, z * 0.236], 0.022, steel);
      m.beam([x * 0.236, 0.043, z * 0.236], [x * 0.293 - z * 0.052, -0.009, z * 0.293 + x * 0.052], 0.016, steel);
    }
  }
}
function limo(m: Workshop) {
  m.course(0, 0.23, 0, 2.03, 0.268, 6.95, 0.26, ink);
  m.course(0, 0.39, 0, 2.08, 0.223, 7, 0.22, brass);
  m.course(0, 0.583, 0, 2.05, 0.487, 6.94, 0.24, ivory);
  m.course(0, 1.068, 0, 2.068, 0.052, 6.97, 0.24, brass);
  m.course(0, 1.6, -0.39, 1.93, 0.108, 4.772, 0.135, brass);
  m.course(0, 1.707, -0.39, 1.78, 0.053, 4.61, 0.112, porcelain);
  for (const d of sides) {
    for (const z of [-2.25, 2.38]) wheel(m, d * 0.98, 0.367, z, 0.36);
    for (const z of [-2.684, -1.177, 0.373, 1.868]) {
      m.box(0.92 * d, 1.372, z, 0.09, 0.533, 0.091, brass);
      m.box(d * 1.027, 0.84, z, 0.012, 0.438, 0.022, iron);
      m.box(d * 1.04, 0.98, z + 0.177, 0.04, 0.036, 0.24, brass);
    }
    m.box(d * 0.745, 0.797, 3.477, 0.392, 0.105, 0.054, white);
    m.box(d * 0.797, 0.817, -3.47, 0.262, 0.202, 0.053, red);
    m.box(d * 0.856, 1.383, 2.072, 0.093, 0.681, 0.11, brass, 0, 0, -0.71);
  }
  m.box(0, 1.364, -2.68, 1.85, 0.504, 0.046, glass);
  m.box(0, 1.364, 2.072, 1.68, 0.65, 0.041, glass, 0, 0, -0.71);
  m.box(0, 0.804, 3.476, 1.045, 0.45, 0.08, ink);
  for (let i = -7; i <= 7; i++) m.box(i * 0.064, 0.804, 3.523, 0.032, 0.402, 0.04, brass);
  for (const z of [-2.34, -0.837, 0.66]) {
    m.box(0, 1.164, z, 1.74, 0.247, 0.21, duster);
    for (const d of sides) m.box(d * 0.474, 1.324, z, 0.374, 0.18, 0.178, oak);
  }
}

function tunic(m: Workshop, p: Paint, coat = false) {
  m.drum(0, 0.112, 0, 0.153, 0.245, iron, 10);
  m.drum(0, 0.204, 0, 0.186, 0.076, brass, 10);
  m.addBeveledBox(0, 0.362, 0, 0.421, 0.382, 0.316, 0.051, p);
  m.addBeveledBox(0, 0.393, -0.162, 0.296, 0.222, 0.083, 0.019, iron);
  m.addBeveledBox(0, 0.071, 0, 0.389, 0.153, 0.254, 0.033, iron);
  for (const d of sides) {
    m.box(d * 0.137, 0.072, 0.124, 0.083, 0.066, 0.024, steel);
    m.beam([d * 0.091, 0.129, -0.094], [d * 0.159, 0.204, -0.131], 0.027, brass);
    m.box(d * 0.143, 0.317, 0.167, 0.067, 0.032, 0.017, ink);
    lens(m, d * 0.142, 0.317, 0.176, 0.009, 0.009, d > 0 ? mint : amber);
    lens(m, d * 0.214, 0.448, 0, 0.089, 0.123, ink, 'x');
  }
  for (let j = -2; j <= 2; j++) m.box(0, 0.387 + j * 0.033, -0.208, 0.227, 0.016, 0.019, ink);

  m.drum(0, 0.588, 0, 0.091, 0.149, ink, 10);
  m.drum(0, 0.562, 0, 0.14, 0.042, steel, 10);
  for (const d of sides) {
    lens(m, d * 0.237, 0.45, 0, 0.112, 0.116, p, 'x');
    m.box(d * 0.113, 0.428, 0.157, 0.141, 0.11, 0.048, coat ? oak : iron);
    m.box(d * 0.113, 0.458, 0.186, 0.139, 0.026, 0.015, brass);
    if (coat) {
      m.beam([0.18 * d, 0.548, 0.141], [0, 0.288, 0.175], 0.042, duster);
      m.box(d * 0.141, 0.042, 0.128, 0.224, 0.671, 0.055, p, 0, 0.132 * d);
    }
  }
  if (coat) m.drum(0, 0.037, -0.05, 0.198, 0.709, p, 10, 0.306, 0.76);
  else for (let i = -2; i <= 2; i++) m.box(i * 0.055, 0.269, 0.158, 0.029, 0.083, 0.014, ink);
}

function helmet(m: Workshop, p: Paint, visor: Paint, round = false) {
  m.addBeveledBox(0, 0.012, 0, 0.379, 0.301, 0.325, 0.045, p);
  m.addBeveledBox(0, -0.073, 0.114, 0.294, 0.149, 0.117, 0.026, iron);
  m.addBeveledBox(0, -0.078, 0.164, 0.234, 0.098, 0.062, 0.015, graphite);
  for (const d of sides) {
    m.box(d * 0.132, -0.059, 0.171, 0.019, 0.112, 0.024, brass, 0, -d * 0.107);
    lens(m, d * 0.131, -0.087, 0.186, 0.008, 0.011, steel);
    m.box(d * 0.166, 0.079, -0.15, 0.038, 0.085, 0.033, steel);
    m.box(d * 0.07, 0.059, -0.164, 0.122, 0.046, 0.027, iron);
    for (let j = 0; j < 4; j++) m.box(d * 0.074, -0.032 - 0.02 * j, -0.161, 0.097, 0.01, 0.021, ink);
  }

  m.addBeveledBox(0, 0.049, 0.161, 0.366, 0.141, 0.067, 0.017, graphite);
  if (round) {
    for (const d of sides) {
      lens(m, 0.085 * d, 0.061, 0.202, 0.071, 0.051, brass);
      lens(m, 0.085 * d, 0.061, 0.233, 0.056, 0.02, ink);
      lens(m, 0.085 * d, 0.061, 0.246, 0.049, 0.013, visor);
      lens(m, 0.085 * d, 0.061, 0.254, 0.028, 0.008, glass);
      lens(m, 0.085 * d - 0.011, 0.075, 0.261, 0.009, 0.006, white);
    }
    m.drum(0, 0.158, 0, 0.126, 0.11, p, 12, 0.203, 0.93);
  } else {
    m.addBeveledBox(0, 0.052, 0.203, 0.305, 0.086, 0.031, 0.01, visor);
    for (const d of sides) {
      m.box(d * 0.162, 0.053, 0.203, 0.017, 0.091, 0.025, brass);
      lens(m, d * 0.162, 0.07, 0.218, 0.006, 0.008, ink);
    }
    m.box(0, 0.129, 0.146, 0.374, 0.016, 0.211, iron);
    for (let i = 0; i < 3; i++) m.box(-0.112 + i * 0.017, 0.052, 0.221, 0.009, 0.069, 0.004, white, 0, -0.371);

    m.box(0, 0.154, 0.15, 0.391, 0.05, 0.208, p);
  }
  for (let j = -2; j <= 2; j++) m.box(j * 0.039, -0.077, 0.198, 0.016, 0.073, 0.009, steel);
  for (const d of sides) {
    lens(m, d * 0.193, 0.034, -0.015, 0.105, 0.075, iron, 'x');
    lens(m, d * 0.234, 0.034, -0.015, 0.077, 0.034, visor === cyan ? cyan : brass, 'x');
    lens(m, d * 0.256, 0.034, -0.015, 0.043, 0.013, ink, 'x');
    lens(m, d * 0.266, 0.034, -0.015, 0.026, 0.011, steel, 'x');
    for (let i = 0; i < 6; i++) {
      const a = (tau * i) / 6;
      lens(m, d * 0.242, 0.034 + 0.093 * Math.sin(a), -0.015 + 0.093 * Math.cos(a), 0.007, 0.023, steel, 'x');
    }
  }
}

function hand(m: Workshop, p: Paint, point: boolean, mirror: number, bare = false) {
  // The palm faces +Z. The middle finger starts at the grip mark, and each
  // successive phalanx curls farther about the object in the palm.
  const joint = bare ? skin : graphite,
    knuckle = bare ? skin : brass;
  m.addBeveledBox(0, -0.048, 0, 0.103, 0.114, 0.056, 0.016, p);
  m.drum(0, -0.104, 0, 0.038, 0.034, joint, 12, 0.042, 0.771);
  for (let i = 0; i < 4; i++) {
    const x = mirror * (i - 1.5) * 0.025,
      h = [0.026, 0.028, 0.025, 0.02][i];
    const bend = point ? (i === 0 ? 0.017 : 1.082) : 0.37;
    let y = -0.007,
      z = 0;
    for (let j = 0; j < 3; j++) {
      const a = bend * (j + 0.674),
        size = h * (1 - j * 0.135);
      const dy = Math.cos(a) * size,
        dz = Math.sin(a) * size;
      lens(m, x, y, z, 0.011, 0.022, joint, 'x');
      m.addBeveledBox(x, y + dy / 2, z + dz / 2, 0.022, size, 0.021, 0.004, { ...p, rot: [a, 0, 0] });
      if (!bare)
        m.box(
          x,
          y + dy / 2 + 0.008 * Math.sin(a),
          z + dz / 2 - 0.008 * Math.cos(a),
          0.013,
          0.007,
          0.007,
          steel,
          0,
          0,
          a
        );
      y += dy;
      z += dz;
    }
  }
  lens(m, -0.042 * mirror, -0.054, 0.019, 0.019, 0.029, knuckle, 'x');
  m.beam([-0.046 * mirror, -0.061, 0.021], [-0.066 * mirror, -0.026, 0.052], 0.029, p);
  m.beam([-0.066 * mirror, -0.026, 0.052], [-0.046 * mirror, -0.005, 0.056], 0.025, p);
  if (!bare) {
    m.addBeveledBox(0, -0.063, -0.027, 0.086, 0.066, 0.021, 0.007, steel);
    for (const d of sides) lens(m, 0.03 * d, -0.066, -0.039, 0.007, 0.008, brass);
    for (let j = -1; j <= 1; j++) m.box(0, -0.065 + 0.013 * j, -0.041, 0.029, 0.006, 0.007, ink);
  }
}
function limb(m: Workshop, p: Paint, kind: 'arm' | 'forearm' | 'thigh' | 'calf', organic: boolean) {
  // Unit shaft along +Z. Scale once to fit the distance between the two
  // articulated pivot pins. A mechanically extended arm exposes its piston.
  const arm = kind === 'arm' || kind === 'forearm',
    upper = kind === 'arm' || kind === 'thigh';
  const r = arm ? (upper ? 0.202 : 0.151) : upper ? 0.197 : 0.152;
  if (organic) {
    m.addCylinder(0, 0, 0.489, r * 0.791, r, 1.01, 16, { ...p, axis: 'z' });
    m.addCylinder(0, 0, 0.126, r * 0.964, r * 1.076, 0.289, 16, { ...p, axis: 'z' });
    if (p === ivory) {
      m.addCylinder(0, 0, 0.756, r, r * 0.946, 0.203, 16, { ...porcelain, axis: 'z' });
      m.addCylinder(0, 0, 0.988, r * 0.64, r * 0.858, 0.228, 16, { ...skin, axis: 'z' });
    }
    return;
  }
  lens(m, 0, 0, 0.472, r * 0.592, 1.052, steel);
  for (const d of sides) {
    lens(m, d * r * 0.689, 0.013, 0.513, r * 0.152, 0.816, brass);
    lens(m, 0, 0, d < 0 ? 0.109 : 0.853, r * 0.831, 0.084, ink);
  }
  m.addCylinder(0, 0, 0.424, r * 0.869, r, 0.539, 12, { ...p, axis: 'z' });
  m.addBeveledBox(0, -0.871 * r, 0.409, r * 1.112, 0.293 * r, 0.422, r * 0.104, iron);
  for (let i = 0; i < 3; i++) m.box(0, -r, 0.304 + 0.107 * i, r * 0.881, 0.084 * r, 0.052, i === 0 ? brass : ink);
  lens(m, 0, 0, 0.679, r * 0.961, 0.051, copper);
  lens(m, 0, 0, 0.941, r * 0.758, 0.061, graphite);
}
function elbowPin(m: Workshop) {
  lens(m, 0, 0, 0, 0.066, 0.132, graphite, 'x');
  lens(m, 0, 0, 0, 0.051, 0.141, steel, 'x');
  lens(m, 0, 0, 0, 0.033, 0.147, brass, 'x');
  lens(m, 0, 0, 0, 0.016, 0.151, ink, 'x');
}

// Vary brow, cheek and jaw independently. These are also the surveyor and
// engineer seen up close in the dispatcher's testimony and Pell's memory.
type Contour = readonly [y: number, xRadius: number, zRadius: number, cz: number];
function contours(m: Workshop, rings: readonly Contour[], p: Paint, sides = 24) {
  const point = ([y, xr, zr, cz]: Contour, a: number): [number, number, number] => [
    xr * Math.sin(a),
    y,
    cz + zr * Math.cos(a),
  ];
  for (let j = 0; j < sides; j++) {
    const a = (tau * j) / sides,
      b = (tau * (j + 1)) / sides;
    for (let i = 1; i < rings.length; i++) {
      const lo = rings[i - 1],
        hi = rings[i];
      m.addQuad(point(lo, a), point(lo, b), point(hi, b), point(hi, a), p, [
        Math.sin((a + b) / 2),
        0,
        Math.cos((a + b) / 2),
      ]);
    }
    const top = rings.at(-1)!;
    m.addTriangle(point(top, a), point(top, b), [0, top[0], top[3]], null, null, null, p, [0, 1, 0]);
    const base = rings[0];
    m.addTriangle(point(base, b), point(base, a), [0, base[0], base[3]], null, null, null, p, [0, -1, 0]);
  }
}
function humanHead(m: Workshop, ila: boolean, diver = false) {
  const hair = ila ? paint([0.667, 0.691, 0.684]) : graphite;
  const lips = paint([0.465, 0.162, 0.119]),
    bridge = paint([0.768, 0.46, 0.293]);
  m.drum(0, -0.131, -0.011, 0.065, 0.162, skin, 18, 0.071);
  contours(
    m,
    [
      [-0.109, 0.032, 0.041, 0.063],
      [-0.099, 0.051, 0.064, 0.048],
      [-0.077, 0.081, 0.093, 0.022],
      [-0.034, 0.104, 0.111, 0.011],
      [0.007, 0.119, 0.119, 0.009],
      [0.041, 0.117, 0.112, 0.009],
      [0.066, 0.12, 0.12, 0.007],
      [0.108, 0.113, 0.114, 0.001],
      [0.136, 0.099, 0.104, 0.001],
      [0.162, 0.069, 0.063, 0.002],
    ],
    skin
  );
  contours(
    m,
    [
      [-0.021, 0.018, 0.009, 0.132],
      [-0.012, 0.021, 0.017, 0.137],
      [0.003, 0.014, 0.012, 0.135],
      [0.048, 0.009, 0.011, 0.121],
    ],
    bridge,
    12
  );
  for (const d of sides) {
    m.beam([0, -0.048, 0.123], [0.027 * d, -0.051, 0.116], 0.006, lips);
    m.beam([0, -0.054, 0.122], [0.023 * d, -0.052, 0.116], 0.004, bridge);
    lens(m, d * 0.111, 0.013, -0.009, 0.029, 0.028, skin, 'x');
    lens(m, d * 0.125, 0.013, -0.011, 0.016, 0.013, cedar, 'x');
    if (ila) {
      const x = d * 0.048;
      m.addCylinder(x, 0.034, 0.116, 0.022, 0.023, 0.013, 16, {
        ...ivory,
        axis: 'z',
        aspectZ: 0.411,
        rot: [0, 0.395 * d, 0],
      });
      lens(m, x - 0.003, 0.035, 0.123, 0.009, 0.008, cedar);
      lens(m, x - 0.003, 0.036, 0.129, 0.006, 0.003, ink);
      lens(m, x - 0.006, 0.039, 0.132, 0.002, 0.003, white);
      m.beam([x - 0.021 * d, 0.038, 0.127], [x, 0.045, 0.122], 0.005, ink);
      m.beam([x, 0.045, 0.122], [x + 0.025 * d, 0.041, 0.101], 0.005, ink);
      m.beam([d * 0.026, 0.058, 0.127], [0.064 * d, 0.067, 0.112], 0.009, iron);
      m.beam([d * 0.064, 0.067, 0.112], [d * 0.081, 0.059, 0.099], 0.006, steel);
      lens(m, d * 0.125, -0.016, 0.003, 0.008, 0.017, brass, 'x');
    } else {
      lens(m, d * 0.054, 0.04, 0.131, 0.054, 0.062, ink);
      lens(m, d * 0.054, 0.04, 0.154, 0.053, 0.034, brass);
      lens(m, d * 0.054, 0.04, 0.172, 0.046, 0.012, copper);
      lens(m, d * 0.054, 0.04, 0.179, 0.042, 0.009, glass);
      lens(m, d * 0.054, 0.04, 0.185, 0.032, 0.007, indigo);
      for (let k = 0; k < 6; k++) {
        const a = (k * tau) / 6;
        lens(m, d * 0.054 + 0.049 * Math.sin(a), 0.04 + 0.049 * Math.cos(a), 0.172, 0.003, 0.004, steel);
      }
      m.beam([d * 0.054 - 0.022, 0.048, 0.19], [d * 0.054 - 0.007, 0.062, 0.19], 0.005, light);
      m.beam([d * 0.096, 0.044, 0.154], [d * 0.14, 0.044, 0.008], 0.021, ink);
      lens(m, d * 0.136, 0.044, 0.021, 0.022, 0.024, brass, 'x');
    }
  }
  if (!ila && !diver) {
    contours(
      m,
      [
        [0.032, 0.138, 0.134, -0.034],
        [0.086, 0.134, 0.139, -0.019],
        [0.122, 0.126, 0.141, -0.012],
        [0.165, 0.099, 0.106, -0.008],
        [0.189, 0.063, 0.078, -0.006],
        [0.199, 0.023, 0.033, -0.004],
      ],
      red
    );
    m.drum(0, 0.047, -0.046, 0.145, 0.029, graphite, 22, 0.146, 0.889);
    for (const d of sides) m.beam([d * 0.074, 0.181, 0.025], [d * 0.109, 0.123, 0.066], 0.006, copper);
  } else {
    contours(
      m,
      [
        [0.096, 0.126, 0.127, -0.011],
        [0.133, 0.116, 0.127, -0.012],
        [0.163, 0.097, 0.113, -0.021],
        [0.185, 0.06, 0.077, -0.021],
        [0.193, 0.016, 0.027, -0.023],
      ],
      hair
    );
    for (let j = -9; j <= 9; j++) {
      const a = j * 0.104,
        depth = 0.057 * Math.cos(a * 1.29),
        x = 0.14 * Math.sin(a * 1.86),
        z = -0.129 * Math.cos(a * 1.86);
      const y = ila ? -0.089 - depth : 0.014 - depth;
      m.beam([x * 0.77, 0.134, z * 0.787], [x, y + 0.036, z], 0.046, hair);
      m.beam([x, y + 0.041, z], [x * 0.817, y, z - 0.013], 0.036, hair);
    }
    for (const d of sides)
      for (let j = 0; j < 4; j++) {
        const x = d * (0.066 + 0.017 * j),
          y = 0.103 - 0.022 * j;
        m.beam([-0.019, 0.158, 0.071], [x, y, 0.103 - 0.014 * j], 0.036, hair);
        m.beam([x, y, 0.103 - 0.014 * j], [d * 0.13, y - 0.06, 0.023], 0.022, hair);
      }
  }
}
function engineer(m: Workshop, ila: boolean, diver = false) {
  m.drum(0, 0.026, 0, 0.139, 0.231, diver ? wetsuit : slate, 10, 0.202, 0.754);
  m.drum(0, 0.27, 0, 0.203, 0.39, ila ? duster : diver ? wetsuit : slate, 12, 0.134, 0.79);
  m.drum(0, 0.478, 0, 0.113, 0.07, ila ? ivory : diver ? steel : oak, 10, 0.204, 0.71);
  if (diver) {
    for (const d of sides) {
      m.beam([0.093 * d, 0.079, 0.091], [0.171 * d, 0.427, 0.089], 0.02, ivory);
      m.beam([0.17 * d, 0.08, 0.02], [0.195 * d, 0.41, 0.02], 0.018, cyan);
      lens(m, 0.189 * d, 0.413, 0, 0.076, 0.095, wetsuit, 'x');
    }
    return;
  }
  m.drum(0, 0.071, 0, 0.168, 0.053, oak, 10, 0.173, 0.86);
  m.box(0, 0.071, 0.146, 0.091, 0.061, 0.033, brass);
  for (const d of sides) {
    lens(m, 0.195 * d, 0.411, 0, 0.082, 0.1, ila ? ivory : slate, 'x');
    m.beam([d * 0.093, 0.139, 0.096], [d * 0.143, 0.456, 0.117], 0.043, ila ? ink : oak);
    m.box(d * 0.139, 0.418, 0.143, 0.059, 0.051, 0.024, brass);
  }
  m.box(-0.207, 0.045, -0.051, 0.113, 0.206, 0.19, cedar);
  if (ila) lens(m, 0.244, 0.411, 0, 0.083, 0.047, ivory, 'x');
  else {
    m.box(0, 0.321, -0.162, 0.255, 0.337, 0.173, cedar);
    m.box(0, 0.36, -0.25, 0.19, 0.05, 0.025, brass);
  }
}

function cast(add: Install) {
  add('drive', adapter);
  add('brush', brush);
  add('limo', limo);
  for (const [name, p, v, round] of [
    ['salvager', duster, cyan, false],
    ['clerk', porcelain, mint, false],
    ['singer', copper, cyan, true],
    ['dispatch', ivory, cyan, false],
    ['porter', blue, amber, true],
    ['inspector', iron, amber, false],
  ] as const) {
    add(name + 'Head', (m) => {
      helmet(m, p, v, round);
      if (name === 'salvager') {
        m.addBeveledBox(0, 0.156, -0.016, 0.438, 0.075, 0.371, 0.023, duster);
        for (const d of sides) m.box(0.121 * d, 0.173, 0.206, 0.059, 0.016, 0.08, brass);
        m.box(-0.177, 0.057, 0.233, 0.035, 0.142, 0.043, iron);
      }
      if (name === 'clerk') {
        m.drum(0, 0.192, -0.041, 0.172, 0.057, teal, 12, 0.209);
        lens(m, 0, 0.202, 0.147, 0.049, 0.03, brass);
        lens(m, 0, 0.202, 0.168, 0.029, 0.019, ink);
      }
      if (name === 'singer') m.beam([0.131, 0.133, 0], [0.231, 0.445, -0.013], 0.018, brass);
      if (name === 'dispatch') {
        m.addPipe(
          [
            [-0.233, 0.038, -0.027],
            [-0.212, 0.172, -0.041],
            [-0.108, 0.232, -0.052],
            [0.108, 0.232, -0.052],
            [0.212, 0.172, -0.041],
            [0.233, 0.038, -0.027],
          ],
          0.016,
          12,
          steel
        );
        for (const d of sides) lens(m, d * 0.217, 0.033, -0.016, 0.129, 0.036, graphite, 'x');

        m.box(0, 0.068, 0.216, 0.321, 0.037, 0.014, ink);
        m.beam([-0.209, 0.01, 0.032], [-0.102, -0.118, 0.278], 0.021, steel);
        m.box(-0.094, -0.117, 0.276, 0.09, 0.034, 0.035, ink);
      }
    });
    add(name + 'Body', (m) => {
      tunic(m, p, name === 'salvager');
      if (name === 'salvager') {
        for (const d of sides) {
          m.beam([0.171 * d, 0.558, 0.148], [0.044 * d, 0.354, 0.184], 0.057, oak);
          m.addBeveledBox(d * 0.123, 0.042, 0.199, 0.144, 0.115, 0.045, 0.014, cedar);
          m.box(d * 0.123, 0.079, 0.223, 0.136, 0.029, 0.018, oak);
          lens(m, d * 0.124, 0.059, 0.233, 0.012, 0.011, brass);
        }
      }
      if (name === 'singer') {
        m.drum(0, 0.46, 0, 0.142, 0.24, wine, 10, 0.336, 0.848);
        m.box(-0.187, 0.218, -0.177, 0.164, 0.511, 0.076, wine, 0, -0.2);
      }
    });
  }
  for (const name of ['nim', 'ila']) {
    add(name + 'Body', (m) => engineer(m, name === 'ila'));
    add(name + 'Head', (m) => humanHead(m, name === 'ila'));
  }
  add('diverHead', (m) => humanHead(m, false, true));
  add('diverBody', (m) => engineer(m, false, true));
  add('band', (m) => {
    lens(m, 0, 0, 0, 0.077, 0.099, teal);
    lens(m, 0, 0, 0.041, 0.079, 0.012, cyan);
    lens(m, 0, 0, -0.042, 0.079, 0.009, ivory);
  });
  add('joint', elbowPin);
  add('knee', (m) => m.drum(0, 0, 0, 0.066, 0.111, iron, 12, 0.071));
  add('skinElbow', (m) => {
    lens(m, 0, 0, 0, 0.044, 0.068, skin, 'x');
    m.drum(0, 0, 0, 0.043, 0.068, skin, 12);
  });
  add('nimElbow', (m) => {
    lens(m, 0, 0, 0, 0.047, 0.072, slate, 'x');
    m.drum(0, 0, 0, 0.046, 0.072, slate, 12);
  });
  for (const [role, p] of [
    ['nim', slate],
    ['ila', ivory],
    ['salvager', duster],
    ['porter', blue],
    ['clerk', porcelain],
    ['inspector', iron],
    ['singer', copper],
    ['dispatch', steel],
  ] as const)
    add(role + 'Arm', (m) => limb(m, p, 'arm', role === 'nim' || role === 'ila'));
  add('forearm', (m) => limb(m, iron, 'forearm', false));
  add('nimForearm', (m) => limb(m, slate, 'forearm', true));
  add('ilaForearm', (m) => limb(m, skin, 'forearm', true));
  for (const [id, limbName] of [
    ['Thigh', 'thigh'],
    ['Calf', 'calf'],
  ] as const) {
    add('human' + id, (m) => limb(m, slate, limbName, true));
    add('worker' + id, (m) => limb(m, iron, limbName, false));
  }
  for (const d of sides) {
    const suffix = d === 1 ? 'R' : '';
    add('hand' + suffix, (m) => hand(m, iron, false, d));
    add('point' + suffix, (m) => hand(m, graphite, true, d));
    add('skinHand' + suffix, (m) => hand(m, skin, false, d, true));
  }
  add('boot', (m) => {
    m.course(0, -0.101, 0.05, 0.152, 0.108, 0.279, 0.034, ink);
    m.course(0, -0.058, 0.01, 0.151, 0.093, 0.174, 0.032, iron);
    lens(m, 0, 0, 0, 0.068, 0.169, steel, 'x');
  });
  add('passenger', (m) => {
    m.drum(0, 0.117, 0, 0.075, 0.23, brass, 32);
    for (let j = 0; j < 28; j++) {
      const a = (tau * j) / 28;
      m.box(Math.sin(a) * 0.075, 0.041, Math.cos(a) * 0.075, 0.006, 0.027, 0.006, copper, a);
      if (j % 4 === 0) m.drum(Math.sin(a) * 0.044, 0.249, Math.cos(a) * 0.044, 0.004, 0.009, steel, 8);
    }

    for (const y of [0.018, 0.063, 0.218]) m.drum(0, y, 0, 0.079, 0.014, copper, 16);
    m.drum(0, 0.238, 0, 0.051, 0.024, brass, 16, 0.079);
    m.drum(0, 0.261, 0, 0.007, 0.038, iron);
    m.drum(0, 0.282, 0, 0.013, 0.013, amber);
    for (const d of sides) {
      lens(m, d * 0.074, 0.144, 0, 0.029, 0.069, iron, 'x');
      m.box(d * 0.112, 0.16, 0, 0.028, 0.097, 0.078, steel, 0, -d * 0.21);
      lens(m, d * 0.124, 0.137, 0, 0.011, 0.014, brass, 'x');
    }
    lens(m, 0, 0.151, 0.073, 0.06, 0.066, ink);
    lens(m, 0, 0.151, 0.107, 0.053, 0.015, brass);
    lens(m, 0, 0.151, 0.119, 0.043, 0.02, glass);
    lens(m, 0, 0.151, 0.131, 0.034, 0.009, cyan);
    lens(m, 0, 0.15, 0.138, 0.021, 0.009, indigo);
    lens(m, 0, 0.15, 0.144, 0.012, 0.005, graphite);
    lens(m, -0.011, 0.164, 0.148, 0.009, 0.004, white);
    for (let j = 0; j < 10; j++) {
      const a = (tau * j) / 10;
      lens(m, Math.sin(a) * 0.048, 0.151 + Math.cos(a) * 0.048, 0.118, 0.003, 0.008, steel);
    }
  });
}

function bell(m: Workshop) {
  // Open double skin, expanding from a crown pivot. Copper lip visible from below.
  const contour = [
    [0.01, 0],
    [0.657, -0.121],
    [0.823, -0.422],
    [0.936, -1.107],
    [1.24, -1.574],
    [1.323, -1.682],
    [1.302, -1.723],
    [1.205, -1.723],
    [1.162, -1.634],
    [0.851, -1.167],
    [0.714, -0.448],
    [0.563, -0.242],
    [0.01, -0.179],
  ];
  for (let i = 1; i < contour.length; i++) {
    const [r0, y0] = contour[i - 1],
      [r1, y1] = contour[i];
    for (let j = 0; j < 24; j++) {
      const a = (j * tau) / 24,
        b = ((j + 1) * tau) / 24;
      m.addQuad(
        [r0 * Math.sin(a), y0, r0 * Math.cos(a)],
        [r1 * Math.sin(a), y1, r1 * Math.cos(a)],
        [r1 * Math.sin(b), y1, r1 * Math.cos(b)],
        [r0 * Math.sin(b), y0, r0 * Math.cos(b)],
        i === 5 || i === 7 || i === 2 ? brass : i > 7 ? duster : copper
      );
    }
  }
  m.drum(0, 0.029, 0, 0.22, 0.336, iron);
  for (const d of sides) m.box(d * 0.28, 0.061, 0, 0.088, 0.3, 0.091, brass);
}
// The salvage cab uses the production 6x6. Its folding service hatch,
// tow-orange visor and open glove compartment fit over the front fascia.
function glovebox(m: Workshop) {
  m.course(0, 1.99, 0.426, 2.076, 0.068, 1.496, 0.085, orange);
  // Roof reinforcement ribs, side grab rails, amber clearance lamps and seating pad.
  for (let i = -3; i <= 3; i++) {
    m.box(i * 0.26, 2.028, 0.34, 0.044, 0.012, 1.18, copper);
  }
  for (const d of sides) {
    m.box(0.913 * d, 1.593, 1.181, 0.128, 0.699, 0.091, orange);
    lens(m, d * 0.486, 1.229, 1.357, 0.059, 0.154, brass, 'x');
    m.box(0.746 * d, 1.241, 1.229, 0.424, 0.111, 0.086, orange);
    // Roof side grab rails and stanchions.
    m.box(d * 0.96, 2.078, 0.42, 0.026, 0.026, 1.22, iron);
    for (const z of [-0.14, 0.42, 0.98]) m.drum(d * 0.96, 2.046, z, 0.018, 0.056, brass, 8);
    // Corner clearance marker lights along the visor brow.
    m.box(d * 0.78, 2.036, 1.07, 0.12, 0.036, 0.062, iron);
    m.box(d * 0.78, 2.038, 1.095, 0.092, 0.022, 0.024, amber);
  }
  for (const x of [-0.28, 0, 0.28]) {
    m.box(x, 2.036, 1.075, 0.082, 0.032, 0.054, iron);
    m.box(x, 2.038, 1.098, 0.062, 0.02, 0.02, amber);
  }
  // Bolted brass-rimmed resting pad for the passenger on the roof.
  m.drum(-0.167, 2.026, 0.901, 0.145, 0.014, iron, 16);
  m.drum(-0.167, 2.032, 0.901, 0.118, 0.008, brass, 16);
  for (let i = -4; i <= 4; i++) m.box(i * 0.088, 1.811, 1.218, 0.061, 0.104, 0.042, i % 3 ? orange : brass);
  m.box(0, 1.207, 1.518, 1.001, 0.083, 0.684, ink);
  m.box(0, 1.258, 1.539, 0.558, 0.034, 0.343, porcelain);
  m.box(0, 1.443, 1.227, 1.011, 0.459, 0.064, ink);
  m.box(0, 1.449, 1.26, 0.939, 0.372, 0.016, iron);
  for (let i = -1; i <= 1; i++) m.box(-0.379 + i * 0.055, 1.263, 1.503, 0.033, 0.034, 0.216, i === 1 ? red : steel);
}

type Install = (id: string, build: (m: Workshop) => void) => void;
function clock(m: Workshop, x: number, y: number, z: number, r: number) {
  lens(m, x, y, z, r, 0.071, brass);
  lens(m, x, y, z + 0.04, r * 0.915, 0.029, graphite);
  lens(m, x, y, z + 0.057, r * 0.818, 0.021, porcelain);
  for (let i = 0; i < 12; i++) {
    const a = (i * tau) / 12;
    m.box(x + Math.sin(a) * r * 0.69, y + Math.cos(a) * r * 0.69, z + 0.071, 0.044 * r, r * 0.167, 0.016, ink, 0, -a);
  }
  lens(m, x, y, z + 0.081, r * 0.082, 0.021, ink);
}

// Small practicals are sized for the actors' actual grip marks. Knurling,
// folded edges and insulating rings remain legible in the macro lenses.
function practicals(add: Install) {
  add('lapels', (m) => {
    const coat = paint([0.514, 0.224, 0.084]);
    m.addBeveledBox(0, -0.313, 0.336, 0.482, 1.101, 0.103, 0.046, coat);
    for (const d of sides) {
      m.beam([d * 0.239, 0.174, 0.372], [d * 0.048, -0.144, 0.389], 0.082, cedar);
      m.beam([d * 0.238, 0.189, 0.406], [d * 0.054, -0.123, 0.426], 0.009, oak);
      m.addBeveledBox(d * 0.15, -0.561, 0.387, 0.141, 0.196, 0.045, 0.018, cedar);
      m.box(d * 0.15, -0.521, 0.419, 0.144, 0.041, 0.018, oak);
      lens(m, d * 0.149, -0.522, 0.429, 0.011, 0.012, brass);
    }
    m.box(0, -0.463, 0.388, 0.041, 0.657, 0.014, cedar);
    for (let i = 0; i < 5; i++) lens(m, 0, -0.149 - i * 0.129, 0.402, 0.017, 0.016, brass);
  });
  add('goggles', (m) => {
    lens(m, 0, 0, 0, 0.083, 0.075, ink);
    lens(m, 0, 0, 0.036, 0.076, 0.034, brass);
    lens(m, 0, 0, 0.056, 0.059, 0.021, blue);
    lens(m, 0, 0, 0.069, 0.051, 0.014, glass);
    m.beam([-0.037, 0.006, 0.079], [-0.009, 0.031, 0.079], 0.006, ivory);
    for (let i = 0; i < 8; i++)
      lens(m, 0.068 * Math.sin((tau * i) / 8), 0.068 * Math.cos((tau * i) / 8), 0.056, 0.004, 0.012, steel);
  });
  add('bulb', (m) => {
    m.drum(0, -0.012, 0, 0.013, 0.024, brass, 14);
    m.drum(0, 0.005, 0, 0.019, 0.014, ivory, 14, 0.011);
    m.drum(0, 0.016, 0, 0.017, 0.011, ivory, 14, 0.019);
    m.drum(0, 0.026, 0, 0.007, 0.009, ivory, 14, 0.017);
    for (const y of [-0.018, -0.013, -0.008]) m.drum(0, y, 0, 0.014, 0.002, ink, 14);
  });
  add('pin', (m) => {
    lens(m, 0, 0, 0, 0.038, 0.039, steel);
    lens(m, 0, 0, 0.026, 0.028, 0.017, brass);
    m.box(0, 0, 0.036, 0.039, 0.004, 0.003, ink, 0, 0.514);
  });
  add('calibration', (m) => {
    m.drum(0, 0.027, 0, 0.169, 0.051, graphite, 24, 0.173);
    m.drum(0, 0.152, 0, 0.127, 0.228, iron, 24, 0.157);
    m.drum(0, 0.269, 0, 0.108, 0.042, ink, 24, 0.132);
    m.drum(0, 0.081, 0, 0.157, 0.024, brass, 24);
    for (const d of sides) {
      m.drum(0.084 * d, 0.285, 0, 0.029, 0.065, steel, 14, 0.034);
      lens(m, 0.084 * d, 0.311, 0, 0.017, 0.061, brass);
    }
    m.addPipe(
      [
        [-0.084, 0.294, 0],
        [-0.084, 0.361, 0],
        [-0.065, 0.397, 0],
        [0.065, 0.397, 0],
        [0.084, 0.361, 0],
        [0.084, 0.294, 0],
      ],
      0.015,
      12,
      steel
    );
    for (let i = -3; i <= 3; i++) lens(m, i * 0.014, 0.397, 0, 0.019, 0.011, ink, 'x');
    for (let j = 0; j < 10; j++) {
      const a = (j * tau) / 10;
      m.box(0.141 * Math.sin(a), 0.164, 0.141 * Math.cos(a), 0.019, 0.113, 0.016, graphite, a, 0, -0.138);
    }
  });
  add('shippingMass', (m) => {
    m.addBeveledBox(0, 0, 0, 0.92, 0.945, 0.92, 0.064, iron);
    for (const d of sides) {
      m.addBeveledBox(0, d * 0.357, 0, 0.954, 0.098, 0.954, 0.021, ink);
      for (const e of sides) {
        m.addBeveledBox(d * 0.358, 0, e * 0.419, 0.087, 0.91, 0.107, 0.021, steel);
        m.addCylinder(d * 0.388, 0.473, e * 0.414, 0.067, 0.083, 0.062, 12, brass);
        for (const y of [-0.33, 0.335]) lens(m, d * 0.35, y, e * 0.475, 0.022, 0.044, copper);
      }
    }
    for (let i = -2; i <= 2; i++) m.box(i * 0.077, 0.018, 0.467, 0.039, 0.155, 0.024, brass, 0, -0.411);
  });
  add('coin', (m) => {
    m.addCylinder(0, 0, 0, 0.038, 0.038, 0.009, 24, brass);
    m.drum(0, 0.004, 0, 0.031, 0.003, copper, 24);
    m.drum(0, 0.006, 0, 0.016, 0.002, brass, 6);
    for (let i = 0; i < 14; i++) {
      const a = (tau * i) / 14;
      m.box(0.036 * Math.sin(a), 0, 0.036 * Math.cos(a), 0.003, 0.009, 0.005, copper, a);
    }
  });
  add('socket', (m) => {
    m.drum(0, 0.015, 0, 0.078, 0.039, graphite, 16, 0.089);
    m.drum(0, 0.037, 0, 0.072, 0.016, brass, 18);
    m.drum(0, 0.044, 0, 0.049, 0.014, iron, 16);
    m.drum(0, 0.054, 0, 0.033, 0.019, ink, 16);
    for (const d of sides) m.drum(0.061 * d, 0.046, 0, 0.009, 0.006, ink, 8);
  });
  add('jack', (m) => {
    m.drum(0, 0, 0, 0.017, 0.131, brass, 16);
    m.drum(0, 0.055, 0, 0.032, 0.105, ink, 18);
    m.drum(0, 0.101, 0, 0.023, 0.049, copper, 16);
    for (let j = 0; j <= 5; j++) m.drum(0, 0.018 + j * 0.012, 0, 0.035, 0.005, j === 0 ? amber : steel, 16);
    m.drum(0, 0.133, 0, 0.013, 0.041, graphite, 12, 0.029);
  });
  add('printer', (m) => {
    m.addBeveledBox(0, 0.183, 0, 0.74, 0.36, 0.366, 0.044, iron);
    m.addBeveledBox(0, 0.361, 0, 0.692, 0.07, 0.311, 0.026, ink);
    m.addBeveledBox(0, 0.126, 0.183, 0.576, 0.081, 0.056, 0.017, graphite);
    for (const d of sides) {
      lens(m, 0.307 * d, 0.123, 0.181, 0.024, 0.044, brass);
      lens(m, 0.286 * d, 0.289, 0.177, 0.024, 0.031, d > 0 ? mint : amber);
    }
    for (let j = -4; j <= 4; j++) m.box(0.064 * j, 0.395, 0, 0.022, 0.006, 0.224, steel);
    lens(m, 0, 0.159, 0.197, 0.018, 0.507, steel, 'x');
  });
  add('print', (m) => {
    m.box(0, 0, 0, 0.496, 0.011, 0.351, ivory);
    m.plate(0, 0.008, -0.014, 0.461, 0.282, glass, true);
    for (const d of sides) m.plate(d * 0.139, 0.009, -0.019, 0.01, 0.217, blue, true);
    m.plate(0, 0.009, 0.066, 0.442, 0.026, steel, true);
    m.plate(-0.086, 0.01, -0.029, 0.007, 0.141, porcelain, true);
    m.plate(-0.068, 0.011, -0.104, 0.042, 0.015, white, true);
  });
  add('lantern', (m) => {
    m.drum(0, 0, 0, 0.097, 0.202, light, 20, 0.083);
    for (const d of sides) {
      m.drum(0, 0.111 * d, 0, 0.101, 0.043, ink, 18, 0.114);
      m.drum(0, 0.135 * d, 0, 0.091, 0.009, brass, 16);
    }
    for (let j = 0; j < 6; j++) {
      const a = (tau * j) / 6;
      m.drum(0.094 * Math.sin(a), 0, 0.094 * Math.cos(a), 0.007, 0.215, steel, 8);
    }
    m.addPipe(
      [
        [-0.079, 0.127, 0],
        [-0.087, 0.202, 0],
        [-0.052, 0.238, 0],
        [0.052, 0.238, 0],
        [0.087, 0.202, 0],
        [0.079, 0.127, 0],
      ],
      0.01,
      10,
      brass
    );
  });
  add('carrier', (m) => {
    m.addBeveledBox(0, 0, 0, 0.36, 0.275, 0.26, 0.032, cedar);
    m.addBeveledBox(0, 0.008, 0.128, 0.296, 0.208, 0.022, 0.008, ink);
    // Curled cat silhouette peering out from inside the barred carrier.
    contours(
      m,
      [
        [-0.082, 0.085, 0.055, 0.065],
        [-0.042, 0.102, 0.065, 0.072],
        [0.005, 0.076, 0.052, 0.082],
      ],
      oak,
      14
    );
    contours(
      m,
      [
        [-0.015, 0.042, 0.04, 0.128],
        [0.018, 0.058, 0.052, 0.132],
        [0.052, 0.052, 0.048, 0.128],
        [0.074, 0.032, 0.03, 0.122],
      ],
      oak,
      14
    );
    m.drum(0, 0.018, 0.172, 0.012, 0.009, duster, 10);
    for (const d of sides) {
      // Pointed cat ears
      m.beam([d * 0.032, 0.062, 0.126], [d * 0.048, 0.104, 0.124], 0.022, oak);
      m.beam([d * 0.032, 0.066, 0.134], [d * 0.045, 0.095, 0.132], 0.011, duster);
      // Glowing cat eyes
      lens(m, 0.024 * d, 0.032, 0.172, 0.011, 0.011, mint);
      lens(m, 0.024 * d, 0.032, 0.179, 0.005, 0.004, ink);
      // Carrier trim & side vents
      m.addBeveledBox(0, 0.118 * d, 0, 0.37, 0.034, 0.274, 0.012, brass);
      for (let i = 0; i < 5; i++) m.box(0.18 * d, 0.025, 0.038 * (i - 2), 0.01, 0.096, 0.016, ink);
    }
    for (let i = -3; i <= 3; i++) m.drum(i * 0.043, 0.008, 0.188, 0.005, 0.21, steel);
    m.addPipe(
      [
        [-0.082, 0.14, 0],
        [-0.082, 0.195, 0],
        [0.082, 0.195, 0],
        [0.082, 0.14, 0],
      ],
      0.012,
      8,
      iron
    );
  });
  add('controlKey', (m) => {
    m.addBeveledBox(0, 0.046, 0, 0.167, 0.093, 0.467, 0.018, iron);
    m.addBeveledBox(0, 0.086, 0.026, 0.113, 0.049, 0.278, 0.011, graphite);
    m.drum(0, 0.132, 0.038, 0.029, 0.112, brass, 14, 0.042);
    lens(m, 0, 0.191, 0.036, 0.035, 0.103, steel, 'x');
    m.addBeveledBox(0, 0.19, 0.12, 0.099, 0.062, 0.169, 0.017, { ...porcelain, rot: [-0.175, 0, 0] });
    for (const d of sides) lens(m, d * 0.057, 0.193, 0.037, 0.024, 0.014, ink, 'x');
    m.box(0, 0.104, -0.158, 0.096, 0.038, 0.059, ink);
  });
}
function station(add: Install) {
  practicals(add);
  add('bell', bell);
  add('glovebox', glovebox);
  add('disk', (m) => {
    // Matte cream punched ticket chad (no emissive UFO glow).
    m.addCylinder(0, 0, 0, 0.017, 0.017, 0.0014, 24, ivory);
    m.drum(0, 0.0008, 0, 0.014, 0.0004, porcelain, 20);
    m.box(0.002, 0.0011, 0, 0.011, 0.0003, 0.0025, indigo, 0.4);
  });
  add('clapper', (m) => {
    m.drum(0, -0.914, 0, 0.051, 1.731, ink);
    m.drum(0, -1.603, 0, 0.127, 0.165, iron, 12, 0.164);
    m.drum(0, -1.75, 0, 0.164, 0.158, iron, 12, 0.11);
    m.drum(0, -1.883, 0, 0.078, 0.129, brass);
  });
  add('arcade', (m) => {
    m.box(0, 0.375, 0, 4.711, 0.753, 0.502, iron);
    m.box(0, 0.859, 0, 4.744, 0.354, 0.651, steel, 0, 0, -0.326);
    m.box(0, 0.645, 0.391, 4.711, 0.044, 0.072, amber);
    m.beam([-2.317, 0.441, 0], [-2.317, 6.482, 1.334], 0.2, iron);
    m.beam([-2.317, 0.441, 0.139], [-2.317, 6.482, 1.473], 0.078, brass);
    m.box(0, 6.147, 1.291, 4.729, 0.434, 1.007, iron);
    m.box(0, 5.933, 1.786, 4.53, 0.075, 0.044, brass);
    for (let i = -2; i <= 2; i++) {
      m.box(i * 0.849, 0.921, 0.206, 0.762, 0.098, 0.421, ink, 0, 0, 0.352);
      m.box(i * 0.849, 0.948, 0.211, 0.603, 0.078, 0.306, porcelain, 0, 0, 0.35);
    }
  });
  add('seat', (m) => {
    m.box(0, 0.261, 0, 0.118, 0.52, 0.165, steel);
    m.box(0, 0.078, 0, 0.513, 0.155, 0.482, ink);
    m.box(0, 0.613, -0.271, 0.087, 0.841, 0.1, iron);
    m.box(0, 0.846, -0.223, 0.58, 0.481, 0.111, orange, 0, 0, -0.149);
    m.box(0, 0.51, 0.013, 0.601, 0.113, 0.511, orange);
  });
  add('schedule', (m) => {
    m.box(0, 0, 0, 1.515, 0.617, 0.083, iron);
    m.box(0, 0, 0.043, 1.426, 0.546, 0.031, brass);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.455,
        a = ((i + 1) * tau) / 3;
      clock(m, x, 0, 0.113, 0.214);
      m.box(x + Math.sin(a) * 0.067, Math.cos(a) * 0.067, 0.209, 0.014, 0.136, 0.02, ink, 0, -a);
    }
  });
  add('meter', (m) => clock(m, 0, 0, 0, 0.218));
  add('recorder', (m) => {
    m.box(0, 0.677, 0, 1.68, 1.354, 0.239, ink);
    for (let row = 0; row < 5; row++) {
      for (let col = -2; col <= 2; col++) {
        const x = col * 0.297,
          y = 0.142 + row * 0.256;
        m.box(x, y, 0.122, 0.277, 0.222, 0.05, iron);
        lens(m, x - 0.049, y, 0.159, 0.078, 0.066, brass);
        lens(m, x - 0.049, y, 0.199, 0.043, 0.04, ink);
        lens(m, x + 0.087, y + 0.041, 0.158, 0.023, 0.034, row % 2 ? mint : amber);
      }
    }
    for (const d of sides) m.box(d * 0.796, 0.682, 0.135, 0.035, 1.314, 0.051, brass);
  });
  add('mic', (m) => {
    m.drum(0, 0.018, 0, 0.082, 0.037, brass, 14, 0.107);
    m.drum(0, 0.141, 0, 0.023, 0.224, copper);
    m.course(0, 0.217, 0, 0.158, 0.247, 0.147, 0.039, brass);
    m.addBeveledBox(0, 0.343, 0, 0.135, 0.207, 0.163, 0.027, ink);
    for (const y of [0.055, 0.194, 0.208]) m.drum(0, y, 0, 0.033, 0.008, brass, 16);
    for (const d of sides) {
      m.box(d * 0.039, 0.348, 0.089, 0.009, 0.197, 0.007, brass);
      lens(m, d * 0.116, 0.292, 0, 0.022, 0.015, copper, 'x');
    }
    for (let i = -3; i <= 3; i++) m.box(0, 0.344 + 0.026 * i, 0, 0.147, 0.008, 0.177, steel);
    for (const d of sides) lens(m, d * 0.091, 0.291, 0, 0.037, 0.043, brass, 'x');
  });
  add('office', (m) => {
    m.box(0, 0.471, 0, 2.716, 0.94, 1.068, iron);
    m.course(0, 0.934, 0, 2.95, 0.067, 1.257, 0.088, oak);
    m.box(0, 0.905, 0.553, 2.643, 0.058, 0.061, brass);
    for (const d of sides) {
      m.box(d * 1.044, 0.476, 0.57, 0.531, 0.743, 0.107, teal);
      for (let i = 0; i < 3; i++) m.box(d * 1.044, 0.221 + 0.228 * i, 0.625, 0.193, 0.042, 0.046, brass);
    }
  });
  add('clockwork', (m) => {
    m.box(0, 0.04, 0, 1.184, 0.077, 0.686, ink);
    for (let i = -4; i <= 4; i++) {
      m.box(i * 0.113, 0.147, -0.047, 0.017, 0.183, 0.032, steel);
      m.box(i * 0.113, 0.224, -0.047, 0.061, 0.027, 0.21, blue);
    }
    m.box(0, 0.247, -0.047, 1.126, 0.032, 0.086, cyan);
    m.box(0.106, 0.101, 0.102, 0.039, 0.102, 0.049, white);
    m.box(0.158, 0.091, 0, 0.053, 0.036, 0.672, concrete);
    m.box(0.166, 0.271, 0.051, 0.039, 0.088, 0.02, brass);
    lens(m, 0.146, 0.299, 0.051, 0.039, 0.022, brass);
    lens(m, 0.146, 0.299, 0.067, 0.015, 0.016, ink);
  });
}

function kitchen(add: Install) {
  add('board', (m) => {
    // Two cities on one scratched floor. Keep feet and pencils at y=0.06.
    for (let i = -8; i <= 8; i++) {
      m.box(i * 0.181, 0.026, 0, 0.179, 0.058, 6.3, i % 3 ? oak : cedar);
      for (const z of [-2.334, 0.81, 2.391]) m.drum(i * 0.181 - 0.063, 0.053, z, 0.011, 0.008, iron);
    }
    for (const d of sides) {
      for (let j = 0; j < 32; j++) {
        const a = (j * tau) / 32,
          b = ((j + 1) * tau) / 32;
        m.beam(
          [0.412 * d + Math.sin(a) * 0.206, 0.057, 0.196 * Math.cos(a)],
          [0.412 * d + Math.sin(b) * 0.206, 0.057, 0.196 * Math.cos(b)],
          0.006,
          ink
        );
      }
      for (let j = -3; j <= 3; j++) {
        m.plate(d * 0.418 + j * 0.047, 0.058, -0.303, 0.005, 0.427 + 0.089 * Math.sin(j), iron, true);
        m.plate(d * 0.418, 0.059, -0.267 + j * 0.043, 0.41, 0.005, ink, true);
      }
    }
    const coast = [
      [-1.12, -0.635],
      [-0.817, -0.55],
      [-0.718, -0.519],
      [-0.63, -0.229],
      [-0.361, -0.153],
      [-0.107, -0.211],
      [-0.061, -0.544],
      [0.103, -0.587],
      [0.216, -0.419],
      [0.198, -0.044],
      [0.463, 0.15],
      [0.522, 0.088],
      [0.797, 0.159],
      [0.941, 0.457],
    ];
    for (let j = 1; j < coast.length; j++)
      m.beam([coast[j - 1][0], 0.057, coast[j - 1][1]], [coast[j][0], 0.057, coast[j][1]], 0.008, ink);
  });
  add('chart', (map) => {
    map.addBeveledBox(0, 0.059, -0.094, 1.723, 0.013, 1.016, 0.009, porcelain);
    const ocean = paint([0.18, 0.432, 0.504]),
      land = paint([0.697, 0.564, 0.334]);
    map.plate(0, 0.066, -0.094, 1.689, 0.971, land, true);
    for (let i = 0; i < 31; i++) {
      const z = -0.558 + i * 0.031;
      const middle = 0.048 * Math.sin(i * 0.361) + 0.034 * Math.cos(i * 0.537);
      map.plate(middle, 0.067, z, 0.192 + 0.058 * Math.cos(i * 0.428), 0.033, ocean, true);
      map.plate(middle, 0.068, z, 0.023 + 0.007 * Math.cos(i * 0.428), 0.011, ivory, true);
    }
    for (const d of sides) {
      const x = 0.414 * d;
      for (let j = -3; j <= 3; j++) {
        map.plate(x + j * 0.083, 0.067, -0.149, 0.006, 0.766, cedar, true);
        map.plate(x, 0.068, -0.154 + j * 0.102, 0.572, 0.005, cedar, true);
      }
      map.drum(x, 0.069, 0.042, 0.236, 0.003, ink, 40);
      map.drum(x, 0.071, 0.042, 0.222, 0.003, d < 0 ? oak : blue, 40);
      map.drum(x, 0.074, 0.042, 0.196, 0.003, ivory, 40);
      for (const e of sides) map.drum(0.802 * d, 0.072, -0.094 + 0.443 * e, 0.021, 0.024, brass, 14);
      for (let i = -2; i <= 2; i++) map.plate(x + i * 0.041, 0.076, 0.133, 0.019, 0.023, steel, true);
    }
    for (let j = -4; j <= 4; j++) map.plate(j * 0.044, 0.074, -0.102, 0.031, 0.013, red, true);
    for (const d of sides) {
      map.plate(0.789 * d, 0.073, -0.092, 0.004, 0.869, ink, true);
      map.plate(0, 0.073, -0.092 + 0.438 * d, 1.571, 0.004, ink, true);
    }
  });
  add('counter', (m) => {
    m.box(0, 0.506, 0, 1.949, 0.906, 0.68, teal);
    m.box(0, 0.977, 0, 2.005, 0.079, 0.733, porcelain);
    m.box(0, 0.918, 0.34, 1.999, 0.048, 0.038, brass);
    for (const d of sides) {
      m.box(d * 0.477, 0.518, 0.349, 0.922, 0.708, 0.049, glass);
      m.box(d * 0.477, 0.518, 0.377, 0.872, 0.659, 0.019, teal);
      m.box(d * 0.145, 0.687, 0.417, 0.042, 0.201, 0.061, brass);
      m.drum(d * 0.713, 1.034, -0.101, 0.098, 0.065, iron, 10);
      m.drum(d * 0.713, 1.117, -0.101, 0.101, 0.141, ivory, 10, 0.088);
      lens(m, d * 0.811, 1.113, -0.101, 0.05, 0.033, porcelain);
      lens(m, d * 0.811, 1.113, -0.081, 0.031, 0.023, ink);
    }
    m.drum(0.264, 1.028, 0, 0.221, 0.041, steel, 16);
    m.drum(0.264, 1.067, 0, 0.194, 0.047, ink, 16);
    m.drum(0.264, 1.109, 0, 0.183, 0.088, copper, 16, 0.143);
    m.drum(0.264, 1.156, 0, 0.156, 0.019, iron, 16);
    m.box(0.006, 1.115, 0, 0.252, 0.037, 0.083, ink);
  });
  add('gingham', (m) => {
    m.box(0, 2.237, 0, 2.023, 0.097, 0.087, brass);
    for (const d of sides) {
      m.box(d * 0.969, 1.697, 0, 0.093, 1.117, 0.083, teal);
      for (let j = 0; j < 4; j++) {
        const x = d * (0.647 + j * 0.084);
        m.box(x, 1.746, 0.066, 0.088, 0.957, 0.064, j % 2 ? ivory : red, 0);
        for (let k = 0; k < 7; k++) m.box(x, 1.323 + k * 0.137, 0.101, 0.082, 0.042, 0.009, j % 2 ? copper : cedar);
      }
      m.box(d * 0.775, 1.638, 0.134, 0.314, 0.067, 0.075, brass);
    }
    m.box(0, 2.273, 0.103, 1.954, 0.196, 0.062, red);
    for (let i = -10; i <= 10; i++) m.box(i * 0.091, 2.273, 0.143, 0.041, 0.196, 0.022, porcelain);
  });
  add('menu', (m) => {
    m.course(0, -0.29, 0, 0.755, 0.578, 0.165, 0.052, copper);
    m.box(0, 0, 0.091, 0.652, 0.506, 0.067, ink);
    for (const d of sides) {
      lens(m, d * 0.119, 0.09, 0.129, 0.081, 0.049, brass);
      lens(m, d * 0.119, 0.09, 0.159, 0.056, 0.033, amber);
      for (const y of [-0.218, 0.218]) lens(m, d * 0.274, y, 0.129, 0.013, 0.034, steel);
    }
    for (let j = 0; j < 5; j++) m.box(0, -0.065 - j * 0.03, 0.156, 0.41, 0.016, 0.027, brass);
  });
  add('cabinet', (m) => {
    m.addBeveledBox(0, 0, 0, 0.599, 0.532, 0.242, 0.026, teal);
    m.addBeveledBox(0, 0, 0.12, 0.546, 0.477, 0.027, 0.013, glass);
    m.addBeveledBox(0, 0, 0.133, 0.518, 0.449, 0.017, 0.008, teal);
    for (const d of sides) {
      m.addBeveledBox(0, 0.253 * d, 0.03, 0.632, 0.038, 0.278, 0.012, d > 0 ? porcelain : iron);
      m.drum(-0.278, 0.161 * d, 0.13, 0.014, 0.095, brass, 12);
      m.box(-0.152, 0.179 * d, 0.141, 0.146, 0.033, 0.027, copper);
      for (let i = -1; i <= 1; i++) lens(m, -0.154 + 0.046 * i, 0.179 * d, 0.158, 0.007, 0.011, brass);
    }
    for (let j = -2; j <= 2; j++) m.box(-0.145, j * 0.034, 0.146, 0.11, 0.014, 0.022, iron);
  });
  add('contact', (m) => {
    m.addBeveledBox(0, 0, 0, 0.145, 0.17, 0.049, 0.013, ivory);
    m.addBeveledBox(0, 0, 0.029, 0.086, 0.094, 0.031, 0.009, brass);
    lens(m, 0, 0, 0.046, 0.036, 0.045, ink);
    for (const d of sides) {
      lens(m, d * 0.047, d * 0.058, 0.031, 0.009, 0.018, iron);
      m.box(0.045 * d, 0.113, 0.007, 0.021, 0.066, 0.023, copper);
    }
  });
  add('switch', (m) => {
    lens(m, 0, 0, 0.011, 0.029, 0.039, steel);
    lens(m, 0, 0, 0.042, 0.017, 0.079, porcelain);
    for (let i = 0; i < 3; i++) lens(m, 0, 0, 0.067 + 0.007 * i, 0.021, 0.004, brass);
    lens(m, 0, 0, 0.105, 0.027, 0.033, ivory);
    lens(m, 0, 0, 0.123, 0.014, 0.005, brass);
  });
  for (const [key, p] of [
    ['yellow', paint([1, 0.718, 0.042])],
    ['bluePencil', paint([0.033, 0.416, 0.922])],
  ] as const) {
    add(key, (m) => {
      function shaft(x: number, r: number, base: number, l: number, q: Paint) {
        m.addCylinder(x, 0, 0, r, base, l, 8, { ...q, axis: 'x' });
      }
      shaft(0, 0.018, 0.018, 0.216, p);
      shaft(-0.113, 0.018, 0.018, 0.017, ink);
      shaft(-0.129, 0.019, 0.019, 0.024, steel);
      for (const x of [-0.119, -0.131]) shaft(x, 0.02, 0.02, 0.004, brass);

      shaft(-0.151, 0.017, 0.017, 0.023, red);
      shaft(0.129, 0.004, 0.018, 0.044, porcelain);
      shaft(0.153, 0.001, 0.004, 0.014, ink);
    });
  }
  add('chair', (m) => {
    m.box(0, 0.472, 0, 0.498, 0.078, 0.508, oak);
    for (const d of sides) {
      for (const e of sides) m.box(d * 0.19, 0.238, e * 0.168, 0.045, 0.477, 0.045, cedar, 0, 0.109 * d);
      m.box(d * 0.191, 0.727, -0.21, 0.05, 0.521, 0.046, cedar);
    }
    m.box(0, 0.927, -0.207, 0.476, 0.211, 0.051, oak);
    for (let j = -2; j <= 2; j++) m.box(j * 0.067, 0.665, -0.209, 0.025, 0.31, 0.026, cedar);
  });
  add('ticket', (m) => {
    m.box(0, 0, 0, 0.177, 0.106, 0.003, ivory);
    for (const d of sides) {
      m.box(d * 0.079, 0, 0.002, 0.003, 0.091, 0.002, copper);
      m.box(0, d * 0.044, 0.002, 0.161, 0.003, 0.002, copper);
    }
    // The first unseated number is his own. Seven-segment ink on paper.
    for (const [i, segments] of ['acdefg', 'abcdef', 'bc'].entries()) {
      const x = (i - 1) * 0.044;
      for (const [j, letter] of ['a', 'g', 'd'].entries())
        if (segments.includes(letter)) m.box(x, 0.025 * (1 - j), 0.004, 0.03, 0.005, 0.002, indigo);
      for (const [j, letter] of ['b', 'c', 'e', 'f'].entries())
        if (segments.includes(letter))
          m.box(x + (j < 2 ? 0.013 : -0.013), j === 1 || j === 2 ? -0.012 : 0.012, 0.004, 0.005, 0.026, 0.002, indigo);
    }
    m.box(-0.039, 0, 0.004, 0.0017, 0.098, 0.002, oak, 0, -0.64);
  });
  add('relay', (m) => {
    m.box(0, 0.011, 0, 0.078, 0.021, 0.095, iron);
    for (const d of sides) m.drum(d * 0.024, 0.027, 0, 0.011, 0.027, brass);
    m.drum(0, 0.044, -0.023, 0.012, 0.027, steel);
  });
}

function rotunda(add: Install) {
  add('mapRoll', (m) => {
    lens(m, 0, 0, 0, 0.041, 0.625, ivory, 'x');
    for (const d of sides) {
      lens(m, 0.319 * d, 0, 0, 0.036, 0.018, cedar, 'x');
      lens(m, 0.331 * d, 0, 0, 0.018, 0.011, ink, 'x');
      lens(m, 0.238 * d, 0, 0, 0.043, 0.008, brass, 'x');
    }
  });
  add('island', (m) => {
    m.box(0, 0, 0, 0.746, 0.024, 0.652, ivory);
    for (let i = 1; i <= 5; i++) {
      const w = i * 0.055 + 0.05,
        h = i * 0.051 + 0.031;
      for (const d of sides) {
        m.plate(d * w, 0.014, 0, 0.005, 2 * h, iron, true);
        m.plate(0, 0.014, d * h, 2 * w, 0.005, iron, true);
        m.plate(d * 0.117, 0.015, 0, 0.004, 0.519, iron, true);
        m.plate(0, 0.015, d * 0.105, 0.63, 0.004, iron, true);
      }
    }
    m.box(0, 0.026, 0, 0.145, 0.022, 0.123, brass);
  });
  add('lots', (m) => {
    // Four 30 x 5 blocks, last seat set by hand in the shot.
    m.box(0, 0.011, 0, 0.864, 0.024, 0.864, brass);
    m.box(0, 0.025, 0, 0.834, 0.009, 0.834, ink);
    for (let i = 0; i < 4; i++) {
      const a = (i * tau) / 4;
      for (let j = 0; j < 30; j++)
        for (let k = 0; k < 5; k++) {
          if (i === 0 && j === 29 && k === 4) continue;
          const x = (j - 17) * 0.023,
            z = (13 + k) * 0.023;
          m.plate(
            x * Math.cos(a) + z * Math.sin(a),
            0.032,
            z * Math.cos(a) - x * Math.sin(a),
            0.018,
            0.018,
            ivory,
            true
          );
        }
    }
    m.box(0, 0.03, 0, 0.54, 0.026, 0.54, oak);
    m.box(0, 0.112, 0, 0.248, 0.151, 0.316, glass);
    m.drum(0, 0.214, 0, 0.097, 0.098, brass, 12, 0.209, 0.95);
    m.drum(0, 0.281, 0, 0.037, 0.056, amber);
    for (let i = -2; i <= 2; i++) {
      m.box(0, 0.114, 0.066 * i, 0.264, 0.163, 0.017, brass);
      m.box(i * 0.053, 0.114, 0, 0.018, 0.163, 0.333, copper);
    }
  });
  add('receiver', (m) => {
    m.course(0, -0.424, 0, 1.406, 0.851, 0.497, 0.076, cedar);
    m.box(-0.123, 0, 0.239, 1.077, 0.727, 0.084, ink);
    m.box(-0.123, 0, 0.283, 0.931, 0.604, 0.041, glass);
    lens(m, 0.517, 0.164, 0.268, 0.103, 0.145, brass);
    for (let i = 0; i < 7; i++) m.box(0.519, -0.121 - i * 0.037, 0.253, 0.213, 0.024, 0.021, ink);
    for (const d of sides) {
      m.beam([0, 0.402, 0], [d * 0.54, 1.056, 0], 0.017, iron);
      lens(m, 0.54 * d, 1.056, 0, 0.035, 0.039, brass);
    }
  });
  add('aerial', (m) => {
    m.drum(0, 2.376, 0, 0.173, 4.756, brass, 14, 0.364);
    for (let i = 0; i < 9; i++) m.drum(0, i * 0.551 + 0.215, 0, 0.384 - 0.022 * i, 0.092, copper, 14);
    m.drum(0, 5.21, 0, 0.083, 0.993, light, 12, 0.179);
    m.drum(0, 0, 0, 0.411, 0.457, iron, 12);
  });
  add('baths', (m) => {
    // Open stage end, fanlights and back wall. The tiled floor travels.
    for (const d of sides) {
      m.box(d * 4.137, 2.787, -2, 0.314, 5.55, 17, glass);
      for (let i = 0; i < 6; i++) {
        const z = 4.584 - i * 2.666;
        m.box(d * 3.891, 2.434, z, 0.285, 4.851, 0.264, iron);
        m.beam([d * 3.891, 4.76, z], [d * 2.092, 6.338, z], 0.237, iron);
        m.beam([d * 2.092, 6.338, z], [0, 6.719, z], 0.237, iron);
        m.box(d * 3.679, 3.696, z - 1.135, 0.088, 0.081, 1.97, mint);
        for (let k = 0; k < 4; k++) {
          m.box(d * 3.895, 1.502, z - 0.692 * k, 0.194, 2.584, 0.63, teal);
          m.box(d * 3.788, 1.388, z - 0.692 * k - 0.153, 0.079, 0.192, 0.058, steel);
          for (let j = 0; j < 3; j++) m.box(d * 3.793, 2.583 - j * 0.085, z - 0.692 * k, 0.047, 0.032, 0.428, ink);
        }
      }
    }
    m.box(0, 3, -10.292, 8, 6.301, 0.341, teal);
    m.box(0, 1.543, -10.011, 3.552, 3.146, 0.28, ink);
    m.box(0, 3.245, -9.991, 3.563, 0.087, 0.254, light);
    for (let j = -3; j <= 3; j++) m.box(j * 0.867, 4.521, -10.027, 0.76, 1.442, 0.273, glass);
  });
  add('poolFloor', (m) => {
    m.box(0, -0.122, 0, 7.956, 0.242, 6, porcelain);
    for (let j = -11; j <= 11; j++)
      m.plate(j * 0.33, 0.002, 0, j % 5 === 0 ? 0.157 : 0.011, 5.994, j % 5 === 0 ? teal : concrete, true);
    for (let i = -9; i <= 9; i++) m.plate(0, 0.004, i * 0.33, 7.936, 0.011, concrete, true);
    for (const d of sides) {
      m.box(d * 3.82, -0.28, 0, 0.225, 0.199, 6.003, steel);
      for (let n = 0; n < 9; n++) lens(m, d * 3.836, -0.349, -2.725 + 0.686 * n, 0.133, 0.288, iron, 'x');
    }
  });
  add('trolley', (m) => {
    m.course(0, 0.145, 0, 0.853, 0.078, 0.794, 0.047, iron);
    for (const d of sides) {
      for (const e of sides) wheel(m, 0.285 * d, 0.071, 0.236 * e, 0.069);
      m.box(d * 0.371, 0.243, 0, 0.033, 0.103, 0.756, brass);
      m.box(d * 0.285, 0.49, -0.326, 0.043, 0.723, 0.042, steel);
    }
    m.box(0, 0.852, -0.328, 0.621, 0.035, 0.035, copper);
  });
  add('dog', (m) => {
    // Sculpted shaggy dog torso, neck, tapered muzzle, floppy ears, collar and tail.
    const fur = paint([0.59, 0.34, 0.16]),
      muzzle = paint([0.82, 0.67, 0.48]);
    m.addCylinder(0, 0.35, -0.02, 0.125, 0.142, 0.52, 16, { ...fur, axis: 'z' });
    m.drum(0, 0.355, 0.19, 0.132, 0.21, fur, 14, 0.118);
    m.drum(0, 0.335, -0.22, 0.115, 0.17, duster, 14, 0.102);
    // Neck & red collar with brass tag
    m.beam([0, 0.39, 0.18], [0, 0.56, 0.25], 0.155, fur);
    m.drum(0, 0.475, 0.215, 0.112, 0.042, red, 14);
    lens(m, 0, 0.445, 0.32, 0.022, 0.012, brass);
    // Sculpted head & tapered snout
    contours(
      m,
      [
        [0.49, 0.068, 0.078, 0.27],
        [0.54, 0.098, 0.105, 0.275],
        [0.6, 0.102, 0.108, 0.268],
        [0.65, 0.082, 0.086, 0.258],
        [0.68, 0.048, 0.052, 0.25],
      ],
      oak,
      16
    );
    m.addCylinder(0, 0.548, 0.39, 0.044, 0.068, 0.135, 14, { ...muzzle, axis: 'z' });
    m.addCylinder(0, 0.562, 0.458, 0.024, 0.032, 0.034, 12, { ...ink, axis: 'z' });
    // Curved wagging tail
    m.beam([0, 0.41, -0.23], [0, 0.55, -0.36], 0.052, duster);
    m.beam([0, 0.55, -0.36], [0, 0.67, -0.41], 0.038, fur);
    for (const d of sides) {
      // Eyes & brows
      lens(m, 0.052 * d, 0.602, 0.352, 0.017, 0.015, ink);
      lens(m, 0.052 * d - 0.005, 0.608, 0.361, 0.005, 0.004, white);
      // Floppy angled ears
      m.beam([d * 0.095, 0.632, 0.245], [d * 0.132, 0.505, 0.238], 0.056, cedar);
      m.beam([d * 0.132, 0.505, 0.238], [d * 0.125, 0.445, 0.252], 0.044, duster);
    }
  });
  add('bill', (m) => {
    m.box(0, 0, 0, 0.352, 0.181, 0.008, ivory);
    m.plate(-0.035, 0.055, 0.005, 0.251, 0.006, ink);
    for (let i = 0; i < 3; i++) m.plate(0, 0.027 - i * 0.027, 0.006, 0.296, 0.005, steel);
    for (const d of sides) m.box(0.063, 0.007, 0.011, 0.023, 0.164, 0.004, d === 1 ? red : blue, 0, d * 0.824);
  });
}

export function broadcastModels(models: ModelMap) {
  const add: Install = (id, build) => install(models, 'bcFilm_' + id, build);
  cast(add);
  station(add);
  kitchen(add);
  rotunda(add);
}
