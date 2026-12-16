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

// The receiving end of the call. A dented safety-orange kettle on two wheels.
// The last three bristles rotate independently and later score the limousine.
function sweeper(m: Workshop, head = true) {
  m.drum(0, 0.205, 0, 0.27, 0.14, ink, 12);
  m.drum(0, 0.316, 0, 0.304, 0.135, porcelain, 12, 0.27);
  m.drum(0, 0.49, 0, 0.305, 0.235, orange, 12, 0.31);
  m.course(0, 0.54, -0.06, 0.56, 0.17, 0.49, 0.07, orange);
  m.box(0, 0.53, -0.328, 0.35, 0.3, 0.108, iron);
  for (let i = 0; i < 4; i++) m.box(0, 0.46 + 0.05 * i, -0.39, 0.27, 0.022, 0.034, ink);
  for (const d of sides) {
    wheel(m, d * 0.32, 0.141, -0.025, 0.141);
    lens(m, d * 0.285, 0.515, 0.12, 0.147, 0.15, iron, 'x');
    lens(m, d * 0.351, 0.515, 0.12, 0.11, 0.035, brass, 'x');
    m.beam([d * 0.28, 0.465, 0.16], [d * 0.13, 0.22, 0.51], 0.085, steel);
    m.box(d * 0.197, 0.625, 0.25, 0.075, 0.072, 0.048, amber);
  }
  m.drum(0, 0.22, 0.51, 0.073, 0.255, ink);
  m.box(0, 0.219, 0.51, 0.31, 0.079, 0.116, orange);
  m.beam([-0.18, 0.644, -0.104], [-0.224, 0.96, -0.172], 0.016, steel);
  m.box(-0.224, 0.96, -0.172, 0.033, 0.05, 0.033, amber);
  if (head) sweeperHead(m);
}
function sweeperHead(m: Workshop) {
  m.drum(0, 0.69, 0.048, 0.108, 0.14, iron);
  m.course(0, 0.683, 0.11, 0.41, 0.184, 0.32, 0.035, orange);
  m.box(0, 0.76, 0.266, 0.36, 0.158, 0.052, graphite);
  for (const d of sides) lens(m, 0.057 * d, 0.758, 0.295, 0.025, 0.02, amber);
  m.box(0, 0.86, 0.205, 0.406, 0.028, 0.23, orange);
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
  m.course(0, 0.175, 0, 0.413, 0.38, 0.3, 0.056, p);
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
  m.course(0, -0.137, 0, 0.379, 0.301, 0.325, 0.053, p);
  m.box(0, 0.049, 0.161, 0.366, 0.141, 0.067, graphite);
  if (round) {
    for (const d of sides) {
      lens(m, 0.085 * d, 0.061, 0.202, 0.071, 0.051, brass);
      lens(m, 0.085 * d, 0.061, 0.237, 0.049, 0.036, visor);
    }
    m.drum(0, 0.158, 0, 0.126, 0.11, p, 12, 0.203, 0.93);
  } else {
    m.box(0, 0.052, 0.203, 0.305, 0.086, 0.031, visor);
    m.box(0, 0.154, 0.15, 0.391, 0.05, 0.208, p);
  }
  for (let j = -2; j <= 2; j++) m.box(j * 0.039, -0.077, 0.161, 0.02, 0.079, 0.048, ink);
  for (const d of sides) {
    lens(m, d * 0.193, 0.034, -0.015, 0.105, 0.075, iron, 'x');
    lens(m, d * 0.234, 0.034, -0.015, 0.077, 0.034, visor === cyan ? cyan : brass, 'x');
  }
}
function person(m: Workshop, p: Paint) {
  tunic(m, p);
  helmetAt(m, p);
  for (const d of sides) {
    const x = d * 0.126;
    m.beam([x, 0.05, 0], [x, -0.469, 0.038], 0.138, iron);
    m.beam([x, -0.447, 0.038], [x, -0.907, 0], 0.104, steel);
    m.box(x, -0.686, 0.025, 0.143, 0.293, 0.148, p);
    m.box(x, -0.926, 0.041, 0.173, 0.135, 0.308, ink);
    m.beam([0.248 * d, 0.439, 0], [d * 0.294, 0.06, 0.027], 0.113, iron);
    m.box(d * 0.29, -0.042, 0.067, 0.143, 0.254, 0.153, p);
    m.box(d * 0.29, -0.234, 0.106, 0.123, 0.167, 0.15, ink);
  }
}
function helmetAt(m: Workshop, p: Paint) {
  const h = new Workshop();
  helmet(h, p, p === blue ? amber : mint, p === porcelain);
  m.merge(h, { pos: [0, 0.723, 0] });
}

function hand(m: Workshop, p: Paint, point: boolean) {
  // Local grip pivot, index towards +Y.
  m.box(0, -0.056, 0, 0.116, 0.106, 0.059, p);
  for (let i = 0; i < 4; i++) {
    const x = i * 0.031 - 0.047,
      h = point && i > 0 ? 0.02 : 0.066 - 0.007 * i;
    m.box(x, h / 2 - 0.01, 0, 0.026, h, 0.044, p);
    m.box(x, h - 0.008, 0.009, 0.027, 0.032, 0.043, steel, 0, 0, 0.38);
  }
  m.box(-0.069, -0.039, 0.042, 0.036, 0.077, 0.037, p, 0, -0.26, -0.41);
  lens(m, 0, -0.066, -0.027, 0.029, 0.035, brass);
}
function humanHead(m: Workshop, ila: boolean) {
  const hair = ila ? steel : ink;
  m.drum(0, -0.119, 0, 0.067, 0.158, skin);
  m.drum(0, 0, 0.008, 0.123, 0.206, skin, 12, 0.075, 1.12);
  m.drum(0, 0.111, 0.003, 0.098, 0.051, skin, 12, 0.124);
  m.drum(0, 0.054, -0.045, 0.144, 0.177, hair, 12, 0.116, 0.89);
  m.drum(0, 0.142, -0.008, 0.084, 0.075, hair, 12, 0.144);
  m.drum(0, -0.004, 0.129, 0.009, 0.051, skin, 6, 0.022);
  m.box(0, -0.066, 0.109, 0.039, 0.008, 0.013, cedar);
  if (!ila) {
    m.drum(0, 0.104, -0.016, 0.145, 0.085, red, 14, 0.143);
    m.drum(0, 0.163, -0.016, 0.076, 0.057, red, 14, 0.145);
    m.drum(0, 0.043, -0.016, 0.141, 0.039, ink, 14, 0.14);
  }
  for (const d of sides) {
    m.drum(0.111 * d, 0.009, -0.003, 0.024, 0.043, skin);
    if (ila) {
      m.beam([0.131 * d, -0.067, -0.032], [d * 0.104, 0.102, 0.039], 0.074, hair);
      m.beam([-0.032, 0.159, 0.071], [0.095 * d, 0.104, 0.083], 0.066, hair);
      m.box(d * 0.054, 0.041, 0.119, 0.026, 0.015, 0.016, ink);
      m.box(d * 0.056, 0.073, 0.129, 0.063, 0.012, 0.014, hair, 0, d * 0.21, -0.055);
    } else {
      lens(m, 0.057 * d, 0.04, 0.131, 0.058, 0.063, brass);
      lens(m, 0.057 * d, 0.04, 0.163, 0.045, 0.019, glass);
      m.box(d * 0.057 - 0.012, 0.056, 0.175, 0.023, 0.013, 0.004, light, 0, 0.55);
    }
  }
}

function engineer(m: Workshop, ila: boolean) {
  m.drum(0, 0.026, 0, 0.139, 0.231, ink, 10, 0.202, 0.754);
  m.drum(0, 0.27, 0, 0.203, 0.39, ila ? duster : iron, 12, 0.134, 0.79);
  m.drum(0, 0.478, 0, 0.113, 0.07, ila ? ivory : graphite, 10, 0.204, 0.71);
  m.drum(0, 0.071, 0, 0.168, 0.053, oak, 10, 0.173, 0.86);
  m.box(0, 0.071, 0.146, 0.091, 0.061, 0.033, brass);
  for (const d of sides) {
    lens(m, 0.195 * d, 0.411, 0, 0.082, 0.1, ila ? ivory : ink, 'x');
    m.beam([d * 0.093, 0.139, 0.096], [d * 0.143, 0.456, 0.117], 0.043, ila ? ink : oak);
    m.box(d * 0.139, 0.418, 0.143, 0.059, 0.051, 0.024, brass);
  }
  m.box(-0.207, 0.045, -0.051, 0.113, 0.206, 0.19, cedar);
  if (ila) lens(m, 0.244, 0.411, 0, 0.086, 0.047, teal, 'x');
  else m.box(0, 0.321, -0.162, 0.255, 0.337, 0.173, ink);
}

function cast(add: Install) {
  add('sweeper', sweeper);
  add('drive', (m) => sweeper(m, false));
  add('sight', sweeperHead);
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
      if (name === 'singer') m.beam([0.131, 0.133, 0], [0.231, 0.445, -0.013], 0.018, brass);
      if (name === 'dispatch') {
        m.box(0, 0.068, 0.216, 0.321, 0.037, 0.014, ink);
        m.beam([-0.209, 0.01, 0.032], [-0.102, -0.118, 0.278], 0.021, steel);
        m.box(-0.094, -0.117, 0.276, 0.09, 0.034, 0.035, ink);
      }
    });
    add(name + 'Body', (m) => {
      tunic(m, p, name === 'salvager');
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
  for (const [name, p] of [
    ['copper', copper],
    ['blue', blue],
    ['white', porcelain],
  ] as const)
    add(name, (m) => person(m, p));
  add('hand', (m) => hand(m, iron, false));
  add('skinHand', (m) => hand(m, skin, false));
  add('point', (m) => hand(m, graphite, true));
  add('boot', (m) => {
    m.course(0, -0.101, 0.05, 0.152, 0.108, 0.279, 0.034, ink);
    m.course(0, -0.058, 0.01, 0.151, 0.093, 0.174, 0.032, iron);
    lens(m, 0, 0, 0, 0.068, 0.169, steel, 'x');
  });
  add('passenger', (m) => {
    m.drum(0, 0.117, 0, 0.075, 0.23, brass, 16);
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
    lens(m, -0.011, 0.164, 0.138, 0.011, 0.007, white);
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
function cab(m: Workshop) {
  m.course(0, 0.239, 0, 2.122, 0.315, 3.744, 0.16, ink);
  m.course(0, 0.515, 0, 2.16, 0.383, 3.803, 0.152, orange);
  m.course(0, 0.875, 0.618, 2.035, 0.346, 2.363, 0.142, copper);
  m.course(0, 1.216, 0.438, 1.844, 0.697, 1.47, 0.112, glass);
  m.course(0, 1.908, 0.438, 2.01, 0.149, 1.666, 0.118, orange);
  for (const d of sides) {
    for (const z of [-1.2, 1.21]) wheel(m, d * 0.963, 0.411, z, 0.408);
    for (const z of [-0.229, 1.107]) m.box(0.884 * d, 1.568, z, 0.136, 0.712, 0.132, orange);
    m.box(d * 0.769, 0.733, 1.901, 0.371, 0.193, 0.057, white);
    m.box(d * 0.909, 1.771, 1.24, 0.107, 0.159, 0.077, amber);
    m.box(d * 0.818, 1.237, -0.854, 0.27, 0.73, 0.29, iron);
    m.beam([d * 0.807, 1.492, -0.874], [0, 2.839, -1.733], 0.2, orange);
  }
  m.box(0, 0.718, 1.911, 1.056, 0.449, 0.091, ink);
  for (let i = -4; i <= 4; i++) m.box(i * 0.113, 0.712, 1.971, 0.06, 0.375, 0.043, steel);
  m.box(0, 1.561, 1.186, 0.053, 0.744, 0.057, orange);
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
function station(add: Install) {
  add('bell', bell);
  add('cab', cab);
  add('disk', (m) => m.addCylinder(0, 0, 0, 0.024, 0.024, 0.0014, 21, white));
  add('clapper', (m) => {
    m.drum(0, -0.914, 0, 0.051, 1.731, ink);
    m.drum(0, -1.603, 0, 0.127, 0.165, iron, 12, 0.164);
    m.drum(0, -1.75, 0, 0.164, 0.158, iron, 12, 0.11);
    m.drum(0, -1.883, 0, 0.078, 0.129, brass);
  });
  add('booth', (m) => {
    m.course(0, 0.021, 0, 2.372, 0.954, 1.517, 0.131, teal);
    m.box(0, 0.519, 0.744, 2.014, 0.55, 0.086, copper);
    m.course(0, 0.961, 0, 2.501, 0.083, 1.87, 0.12, brass);
    m.course(0, 2.161, 0, 2.653, 0.217, 1.78, 0.121, iron);
    m.box(0, 2.164, 0.894, 2.33, 0.08, 0.044, light);
    m.box(0, 2.654, 0, 1.981, 0.693, 0.182, copper);
    for (let i = -2; i <= 2; i++) m.box(i * 0.365, 2.654, 0.1, 0.185, 0.507, 0.062, amber);
    for (const d of sides) {
      for (const e of sides) m.box(d * 1.03, 1.58, e * 0.655, 0.075, 1.165, 0.076, brass);
      lens(m, d * 1.114, 0.591, 0.746, 0.067, 0.112, mint);
    }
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
  add('lamp', (m) => {
    m.course(0, 0, 0, 0.44, 0.166, 0.43, 0.043, ink);
    m.drum(0, 0.401, 0, 0.107, 0.483, iron, 8, 0.176);
    m.drum(0, 1.462, 0, 0.063, 1.806, steel);
    m.drum(0, 2.369, 0, 0.208, 0.107, iron, 12, 0.091);
    for (const y of [0.187, 0.523, 0.704, 2.252]) m.drum(0, y, 0, 0.126, 0.063, brass);
    m.drum(0, 2.484, 0, 0.28, 0.187, white, 16, 0.181);
    m.drum(0, 2.634, 0, 0.279, 0.136, white, 16, 0.284);
    m.drum(0, 2.758, 0, 0.188, 0.135, white, 16, 0.28);
    m.drum(0, 2.842, 0, 0.063, 0.076, iron, 16, 0.196);
    m.drum(0, 2.562, 0, 0.291, 0.023, brass, 16);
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
  add('barrier', (m) => {
    m.box(0, 0.668, 0, 1.927, 0.288, 0.079, graphite);
    for (let i = -3; i <= 3; i++) m.box(i * 0.247, 0.668, 0.046, 0.091, 0.328, 0.029, orange, 0, -0.51);
    for (const d of sides) {
      m.box(0.718 * d, 0.372, 0, 0.096, 0.741, 0.086, iron);
      m.box(0.718 * d, 0.06, 0, 0.148, 0.121, 0.584, steel);
    }
  });
  add('rail', (m) => {
    m.box(0, 0.118, 0, 4.011, 0.237, 0.297, concrete);
    for (let i = -1; i <= 1; i++) {
      m.box(i * 1.741, 0.6, 0, 0.139, 0.894, 0.154, iron);
      m.box(i * 1.741, 1.091, 0, 0.173, 0.045, 0.167, brass);
    }
    for (const y of [0.464, 0.971]) m.box(0, y, 0, 4.023, 0.082, 0.106, steel);
  });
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
    m.box(0, 0.343, 0, 0.135, 0.207, 0.163, ink);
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
  add('contact', (m) => {
    m.box(0, 0, 0, 0.145, 0.17, 0.049, ivory);
    m.box(0, 0, 0.03, 0.083, 0.09, 0.032, brass);
    lens(m, 0, 0, 0.046, 0.036, 0.045, ink);
    for (const d of sides) {
      lens(m, d * 0.047, d * 0.058, 0.031, 0.009, 0.018, iron);
      m.box(0.045 * d, 0.113, 0.007, 0.021, 0.066, 0.023, copper);
    }
  });
  add('switch', (m) => {
    m.box(0, 0, 0.043, 0.03, 0.038, 0.117, porcelain);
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
      shaft(0, 0.012, 0.012, 0.221, p);
      shaft(-0.124, 0.012, 0.011, 0.029, steel);
      shaft(-0.146, 0.011, 0.011, 0.017, red);
      shaft(0.129, 0.003, 0.012, 0.039, porcelain);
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
  add('spire', (m) => {
    m.drum(0, 1.033, 0, 3.435, 2.065, ivory, 20);
    m.drum(0, 2.513, 0, 2.866, 0.927, ivory, 20, 3.525);
    m.drum(0, 3.356, 0, 1.373, 0.824, porcelain, 20, 2.891);
    m.drum(0, 3.88, 0, 0.873, 0.241, brass, 20, 1.441);
    m.drum(0, 4.421, 0, 0.84, 0.985, iron, 16);
    m.drum(0, 4.862, 0, 0.847, 0.249, brass, 16);
    m.drum(0, 5.091, 0, 0.631, 0.329, ink, 16);
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12,
        h = Math.sin(a),
        c = Math.cos(a);
      m.box(h * 3.437, 1.327, c * 3.437, 0.317, 1.414, 0.163, glass, a);
      m.beam([3.557 * h, 2.064, 3.557 * c], [2.898 * h, 2.989, 2.898 * c], 0.081, brass);
      m.beam([2.898 * h, 2.989, 2.898 * c], [1.441 * h, 3.823, 1.441 * c], 0.081, brass);
      m.box(h * 0.837, 4.405, c * 0.837, 0.096, 0.735, 0.069, brass, a);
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
    m.course(0, 0.252, 0, 0.264, 0.291, 0.494, 0.074, duster);
    m.drum(0, 0.549, 0.187, 0.129, 0.227, oak, 10, 0.143);
    m.box(0, 0.494, 0.333, 0.131, 0.101, 0.092, porcelain);
    m.box(0, 0.514, 0.387, 0.081, 0.067, 0.049, ink);
    m.drum(0, 0.451, 0.13, 0.168, 0.056, red);
    m.beam([0, 0.444, -0.181], [0, 0.636, -0.353], 0.067, duster);
    for (const d of sides) {
      m.box(0.076 * d, 0.581, 0.29, 0.033, 0.036, 0.031, ink);
      m.box(d * 0.138, 0.56, 0.178, 0.058, 0.191, 0.116, cedar, 0, 0.251 * d);
    }
  });
  add('spray', (m) => {
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12;
      m.drum(Math.sin(a) * 0.427, 0.054 * Math.sin(a * 5), Math.cos(a) * 0.309, 0.059, 0.124, white, 7, 0.134);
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
