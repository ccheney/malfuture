import type { Workshop } from '../workshop.js';
import {
  bark,
  blade,
  bud,
  face,
  fern,
  goldenAngle,
  limb,
  olive,
  petals,
  radial,
  ramp,
  rosette,
  straw,
  turn,
  type Point,
  type Ramp,
} from '../landscape/shapes.js';
import { crown } from '../landscape/trees.js';

const needle = ramp('#112d38', '#195453', '#358064', '#85be71');
const spruce = ramp('#132d40', '#1c515d', '#428b8a', '#98cfb4');
const pale = ramp('#3e3236', '#8d6952', '#d8ba88', '#fae5be');
const fruit = ramp('#70242a', '#ca382d', '#fc632b', '#ffd079');
const cream = ramp('#624546', '#a87965', '#f9c670', '#fff5cd');
const blossom = ramp('#8a334a', '#cf4357', '#eb7665', '#ffca8d');
const violet = ramp('#392947', '#604780', '#a26bbd', '#ebafdf');
const gold = ramp('#764233', '#af612f', '#ed9a32', '#ffe076');
const savanna = ramp('#463038', '#795434', '#af7f32', '#edbe58');
const bog = ramp('#103138', '#19594b', '#2a8460', '#94bd62');

// Below-grade trunks avoid floating trees on the downhill edge of a stamp.
function foot(m: Workshop, p: Point, w: number, wood = bark) {
  limb(
    m,
    [
      [0, -0.36, 0, w * 1.55],
      [0, 0.34, 0, w * 1.04],
      [...p, w * 0.75],
    ],
    wood,
    5
  );
}
function roots(m: Workshop, w: number, n = 4, wood = bark) {
  for (let i = 0; i < n; i++) {
    const a = (i * turn) / n + 0.25;
    limb(
      m,
      [
        [0, w * 0.613, 0, w * 0.194],
        [...radial([0, -0.107, 0], a, w * (0.92 + 0.155 * Math.sin(a * 3)), 0), 0],
      ],
      wood,
      3
    );
  }
}

// Radial folds make each tier legible both edge-on and viewed from the sky.
function whorl(m: Workshop, p: Point, r: number, h: number, palette: Ramp, phase: number, n = 12, bright = false) {
  const top = radial(p, phase, r * 0.085, h);
  const rim: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i * turn) / n + phase;
    rim.push(
      radial(p, a, r * (i % 2 ? 0.61 : 1 + 0.089 * Math.sin(a * 3.5)), h * (i % 2 ? 0.232 : 0.062 * Math.cos(a * 2.55)))
    );
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face(m, top, rim[j], rim[i], palette[(i % 2) + (bright ? 2 : 1)]);
    face(m, p, rim[i], rim[j], palette[0]);
  }
}

export function fir(m: Workshop, species: 'spruce' | 'foxtail' | 'twins') {
  const straight = species === 'spruce',
    twins = species === 'twins';
  const head: Point = straight ? [0, 2.73, 0] : twins ? [-0.27, 2.31, 0.02] : [0.3, 2.17, 0.145];
  const color = straight ? spruce : needle;
  foot(m, head, 0.148);
  for (let i = 0; i < (straight ? 4 : 3); i++) {
    const f = i / (straight ? 3 : 2);
    const p: Point = [head[0] * f, (twins ? 0.847 : 1.042) + (head[1] - (twins ? 0.847 : 1.042)) * f, head[2] * f];
    const width = (straight ? 1.026 : twins ? 0.88 : 1.127) * (1 - 0.462 * f);
    whorl(m, p, width, straight ? 1.51 : twins ? 1.424 : 1.217, color, i * 0.43, straight ? 14 : 12, i > 1);
  }
  if (twins) {
    limb(m, [
      [0, 0.086, 0, 0.113],
      [0.471, 0.865, -0.186, 0.095],
      [0.562, 2.037, -0.205, 0.051],
    ]);
    whorl(m, [0.48, 1.027, -0.18], 0.636, 1.079, spruce, 0.58, 10);
    whorl(m, [0.55, 1.68, -0.21], 0.49, 1.16, spruce, 0.89, 10, true);
  } else if (!straight) {
    limb(m, [
      [0.046, 0.546, 0, 0.105],
      [-0.686, 1.74, -0.234, 0.055],
    ]);
    whorl(m, [-0.64, 1.401, -0.229], 0.674, 1.167, olive, 0.33, 10);
    whorl(m, [-0.666, 2.03, -0.231], 0.424, 0.77, olive, 0.85, 10, true);
  }
  roots(m, 0.603);
  rosette(m, [0.252, -0.085, 0.171], 0.44, color, 4);
}

type Bough = [x: number, y: number, z: number, radius: number, height: number];
// Use one continuous branch per major mass. The last crown hides the fork.
function arbor(m: Workshop, base: Point, c: Ramp, boughs: Bough[], wood = bark, n = 8) {
  for (const [i, [x, y, z, r, h]] of boughs.entries()) {
    const p: Point = [x, y, z];
    limb(
      m,
      [
        [...base, 0.116],
        [...p, 0.055],
      ],
      wood,
      3
    );
    crown(m, p, r, h, c, 0.37 + i * goldenAngle, n);
  }
}

function cascadingLeaves(m: Workshop, plan: Bough[], color: Ramp, count: number, length: number) {
  for (const [x, y, z, r] of plan.slice(0, 2)) {
    for (let j = 0; j < count; j++) {
      const a = Math.atan2(z, x) + (j - (count - 1) * 0.5) * 0.648;
      blade(
        m,
        radial([x, y, z], a, r * 0.632),
        a,
        0.19,
        -length * (1 + 0.326 * Math.sin(j * 2.288)),
        0.163,
        0.094,
        color,
        j % 2 === 0
      );
    }
  }
}

type Species = 'oak' | 'alder' | 'fig' | 'flame' | 'wisteria' | 'ginkgo';
const broadleafPlans: Record<Species, [Ramp, Point, Bough[]]> = {
  oak: [
    olive,
    [0.094, 1.518, 0.11],
    [
      [-0.595, 2.109, -0.21, 0.817, 0.636],
      [0.296, 2.339, 0.663, 0.771, 0.551],
      [0.53, 2.58, -0.455, 0.746, 0.593],
      [-0.12, 2.904, 0.058, 0.892, 0.771],
    ],
  ],
  alder: [
    needle,
    [-0.073, 1.609, -0.043],
    [
      [0.365, 2.31, 0.259, 0.684, 0.787],
      [-0.41, 2.873, -0.281, 0.711, 0.831],
      [0.117, 3.449, 0.068, 0.69, 0.764],
    ],
  ],
  fig: [
    fern,
    [-0.182, 1.21, 0.062],
    [
      [-0.579, 2.052, 0.293, 0.758, 0.562],
      [0.643, 1.98, 0.148, 0.795, 0.551],
      [-0.074, 2.145, -0.603, 0.79, 0.613],
      [0.129, 2.706, 0.033, 0.988, 0.73],
    ],
  ],
  flame: [
    blossom,
    [0.105, 1.29, -0.071],
    [
      [-0.579, 2.256, 0.398, 0.733, 0.534],
      [0.69, 2.058, 0.223, 0.768, 0.611],
      [-0.079, 1.992, -0.692, 0.794, 0.486],
      [0.056, 2.581, -0.089, 0.91, 0.694],
    ],
  ],
  wisteria: [
    violet,
    [-0.108, 1.604, -0.013],
    [
      [-0.577, 2.447, 0.062, 0.865, 0.548],
      [0.474, 2.31, 0.304, 0.773, 0.548],
      [0.116, 2.759, -0.26, 0.906, 0.649],
    ],
  ],
  ginkgo: [
    gold,
    [0.174, 1.264, 0.09],
    [
      [-0.511, 2.066, 0.304, 0.764, 0.539],
      [0.583, 2.569, -0.151, 0.751, 0.562],
      [-0.29, 3.085, -0.266, 0.773, 0.65],
      [0.047, 3.417, 0.141, 0.502, 0.579],
    ],
  ],
};

export function broadleaf(m: Workshop, kind: Species) {
  const [c, fork, plan] = broadleafPlans[kind];
  const wood = kind === 'alder' ? pale : bark;
  foot(m, fork, kind === 'fig' ? 0.283 : 0.202, wood);
  arbor(m, fork, c, plan, wood);
  roots(m, 0.71, 4, wood);
  if (kind === 'fig') {
    for (const [x, y, z] of plan.slice(0, 3))
      limb(
        m,
        [
          [x * 1.31, -0.128, z * 1.31, 0.078],
          [x, y, z, 0.059],
        ],
        bark,
        3
      );
  } else if (kind === 'wisteria') {
    cascadingLeaves(m, plan, c, 5, 0.834);
  } else if (kind === 'flame') {
    for (const [x, y, z, r, h] of plan) bud(m, [x + r * 0.304, y + h * 0.821, z], 0.18, 0.153, petals, 3);
  } else {
    rosette(m, [-0.315, -0.045, 0.263], 0.407, c, 4);
    if (kind === 'alder') rosette(m, [0.219, -0.056, -0.158], 0.507, olive, 5);
  }
}

export function orchard(m: Workshop, kind: 'apple' | 'lemon' | 'pear') {
  const apple = kind === 'apple',
    pear = kind === 'pear';
  const fork: Point = [apple ? -0.108 : 0.069, 0.923, 0.071];
  const plan: Bough[] = apple
    ? [
        [-0.496, 1.643, 0.243, 0.601, 0.473],
        [0.47, 1.753, 0.153, 0.679, 0.553],
        [0, 2.018, -0.29, 0.814, 0.547],
      ]
    : pear
      ? [
          [-0.436, 1.813, 0.089, 0.639, 0.563],
          [0.395, 2.019, -0.173, 0.712, 0.694],
          [0.022, 2.439, 0.055, 0.628, 0.605],
        ]
      : [
          [-0.381, 1.762, -0.298, 0.691, 0.589],
          [0.395, 1.751, 0.285, 0.702, 0.617],
          [0.125, 2.234, -0.099, 0.809, 0.533],
        ];
  foot(m, fork, 0.164, pale);
  arbor(m, fork, apple ? olive : pear ? cream : fern, plan, bark);
  for (const [x, y, z, r, h] of plan) {
    for (let j = 0; j < 2; j++) {
      const a = Math.atan2(z, x) + 0.563 - j * 1.282;
      bud(
        m,
        radial([x, y, z], a, r * 0.778, 0.257 * h),
        0.126,
        apple ? 0.118 : 0.153,
        apple ? fruit : pear ? petals : gold
      );
    }
  }
  if (pear)
    limb(
      m,
      [
        [-0.22, -0.16, -0.05, 0.044],
        [-0.089, 1.581, -0.025, 0.044],
      ],
      pale,
      4,
      pale[3]
    );
  rosette(m, [0.179, -0.084, 0.142], 0.36, olive, 4);
}

export function acacia(m: Workshop) {
  const fork: Point = [-0.26, 1.375, 0.09];
  foot(m, fork, 0.19);
  const plan: Bough[] = [
    [-0.665, 2.478, -0.206, 0.789, 0.298],
    [0.639, 2.497, 0.219, 0.784, 0.269],
    [0.116, 2.643, -0.626, 0.809, 0.332],
    [-0.228, 2.353, 0.623, 0.814, 0.259],
  ];
  arbor(m, fork, savanna, plan);
  roots(m, 0.616, 3);
  rosette(m, [0.258, -0.057, -0.163], 0.486, straw, 4);
}

export function baobab(m: Workshop) {
  const fork: Point = [-0.037, 1.911, 0.012];
  limb(
    m,
    [
      [0, -0.361, 0, 0.388],
      [0.071, 0.728, -0.019, 0.536],
      [...fork, 0.306],
    ],
    pale,
    7
  );
  const plan: Bough[] = [
    [-0.849, 2.857, 0.165, 0.558, 0.271],
    [0.827, 2.68, 0.276, 0.557, 0.299],
    [0.338, 3.097, -0.557, 0.662, 0.352],
    [-0.186, 3.15, 0.65, 0.652, 0.317],
  ];
  for (const [i, [x, y, z, r, h]] of plan.entries()) {
    const joint: Point = [x * 0.871, y - 0.407, z * 0.971];
    limb(
      m,
      [
        [...fork, 0.194],
        [...joint, 0.13],
        [x, y, z, 0.071],
      ],
      pale,
      3
    );
    limb(
      m,
      [
        [...joint, 0.064],
        [x * 1.441, y - 0.221, z * 0.673, 0],
      ],
      pale,
      3
    );
    crown(m, [x, y, z], r, h, olive, i * 0.73, 6);
  }
  roots(m, 0.952, 5, pale);
}

export function palm(m: Workshop) {
  const head: Point = [0.107, 2.647, -0.083];
  limb(
    m,
    [
      [0, -0.372, 0, 0.267],
      [-0.15, 1.249, 0.14, 0.133],
      [...head, 0.17],
    ],
    bark,
    6
  );
  for (let i = 0; i < 19; i++) {
    const a = i * goldenAngle;
    blade(
      m,
      head,
      a,
      1.135 - 0.22 * Math.sin(i),
      i < 8 ? -0.71 - 0.234 * Math.cos(i * 4) : 0.196 + 0.396 * Math.cos(i),
      0.285,
      0.431,
      i < 5 ? savanna : olive,
      i > 10
    );
  }
  for (let i = 0; i < 4; i++) bud(m, radial(head, (i * turn) / 4, 0.203, -0.191), 0.166, 0.233, straw);
  roots(m, 0.752);
}

export function mangrove(m: Workshop) {
  const fork: Point = [0.092, 1.363, 0.076];
  foot(m, fork, 0.154);
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    limb(
      m,
      [
        [...radial([0, -0.19, 0], a, 0.976), 0.051],
        [...radial([0, 0.762, 0], a + 0.29, 0.528), 0.098],
        [...fork, 0.121],
      ],
      bark,
      3
    );
  }
  arbor(m, fork, bog, [
    [-0.583, 2.182, 0.264, 0.779, 0.55],
    [0.575, 2.017, 0.073, 0.793, 0.488],
    [0.01, 2.58, -0.316, 0.973, 0.639],
  ]);
}

export function willow(m: Workshop) {
  const fork: Point = [-0.261, 1.35, -0.086];
  foot(m, fork, 0.218);
  const plan: Bough[] = [
    [-0.486, 2.202, -0.266, 0.848, 0.565],
    [0.454, 2.153, 0.196, 0.832, 0.614],
    [-0.047, 2.68, -0.062, 0.911, 0.651],
  ];
  arbor(m, fork, bog, plan);
  cascadingLeaves(m, plan, fern, 6, 1.26);
  roots(m, 0.817);
}

export function bogPine(m: Workshop) {
  const head: Point = [-0.127, 2.821, 0.079];
  foot(m, head, 0.236);
  whorl(m, [0, 1.633, 0], 1.055, 1.385, bog, 0.37, 14);
  whorl(m, [-0.077, 2.21, 0.048], 0.843, 1.367, fern, 1.237, 14);
  whorl(m, head, 0.686, 1.196, bog, 0.77, 12, true);
  roots(m, 0.943, 5);
  for (let j = 0; j < 6; j++) {
    const a = j * goldenAngle;
    limb(
      m,
      [
        [...radial([0, -0.118, 0], a, 0.721), 0.123],
        [...radial([0, 0.414 + 0.251 * Math.cos(a), 0], a, 0.753), 0],
      ],
      bark,
      4
    );
  }
  rosette(m, [0.391, -0.08, 0.344], 0.526, fern, 6);
}
