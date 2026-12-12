import type { Workshop } from '../workshop.js';
import {
  bark,
  blade,
  bloom,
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
  turn,
  type Point,
  type Ramp,
} from './shapes.js';

const willow = ramp('#133639', '#156464', '#439e79', '#9fd474');
const copper = ramp('#462631', '#94422e', '#d97832', '#efb74b');
const jacaranda = ramp('#3c304c', '#674280', '#ac77c7', '#f2c2dc');
const fir = ramp('#102c37', '#17564c', '#429067', '#a4d66a');
const larch = ramp('#142c3e', '#226573', '#6bb6aa', '#caefdf');
const blossom = ramp('#88435a', '#de6a74', '#ffbca2', '#fff2ca');

// Two uneven, interlocking contours give a crown a scalloped dark lip and
// broad, high-value planes. Each lobe closes below with a single fan.
export function crown(m: Workshop, p: Point, r: number, h: number, colors: Ramp, phase: number, n = 10) {
  const low = radial(p, phase, 0.06 * r, -0.8 * h);
  const top = radial(p, phase, -0.17 * r, h);
  const edges: Point[] = [],
    shoulders: Point[] = [];
  for (let i = 0; i < n; i++) {
    const a = phase + (turn * i) / n;
    const notch = i % 2;
    edges.push(
      radial(
        p,
        a,
        r * (1 - 0.22 * notch + 0.07 * Math.cos(3 * a)),
        h * (0.27 * notch - 0.23 + 0.14 * Math.sin(a * 5.4))
      )
    );
    shoulders.push(radial(p, a + 0.14, r * (0.69 - 0.17 * notch), h * (0.51 + 0.16 * Math.sin(3 * a) + 0.17 * notch)));
  }
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    face(m, low, edges[i], edges[j], colors[0]);
    face(m, edges[i], shoulders[i], edges[j], colors[i % 3 === 0 ? 2 : 1]);
    face(m, edges[j], shoulders[i], shoulders[j], colors[2]);
    face(m, top, shoulders[j], shoulders[i], colors[i % 4 === 0 ? 2 : 3]);
  }
}

function roots(m: Workshop, p: Point, r: number, count: number) {
  for (let i = 0; i < count; i++) {
    const a = (turn * i) / count + 0.3,
      r1 = r * (0.9 + 0.17 * Math.sin(i * 3.5));
    limb(
      m,
      [
        [...radial(p, a, r1, -0.018), 0],
        [...radial(p, a + 0.17, r * 0.47, 0.19 * r), 0.145 * r],
        [...radial(p, a, r * 0.12, 0.68 * r), 0.175 * r],
      ],
      bark,
      3
    );
  }
}

type Tree = 'oak' | 'willow' | 'acacia' | 'banyan' | 'rain' | 'peach' | 'jacaranda';
const crowns: Record<Tree, Ramp> = {
  oak: olive,
  willow,
  acacia: copper,
  banyan: fern,
  rain: willow,
  peach: petals,
  jacaranda,
};

export function broadleaf(m: Workshop, kind: Tree) {
  const fig = kind === 'banyan' || kind === 'rain';
  const flowering = kind === 'peach' || kind === 'jacaranda';
  const flat = kind === 'acacia' || kind === 'rain';
  const r = fig ? 1.55 : flowering ? 1.25 : 0.96;
  const h = fig || flowering ? 2.37 : 1.83;
  const color = crowns[kind],
    lean = flat ? 0.18 : -0.11;
  const fork: Point = [lean * r, h * 0.38, 0.01];
  roots(m, [0, 0, 0], r * 0.59, fig ? 8 : 5);
  limb(
    m,
    [
      [0, -0.04, 0, r * 0.21],
      [-0.04 * r, 0.22 * h, 0.04, r * 0.118],
      [...fork, 0.115 * r],
      [0, h * 0.79, -0.1 * r, 0.06 * r],
    ],
    bark,
    7
  );

  const count = fig ? 7 : 5;
  for (let i = 0; i < count; i++) {
    const a = (i * turn) / count + (flowering ? -0.38 : fig ? 0.82 : 0.38);
    const height =
      h * ((flat ? 0.74 : 0.63) + Math.sin(i * 2.3 + (kind === 'jacaranda' ? 1.1 : 0)) * (flat ? 0.045 : 0.095));
    const p = radial([0, height, 0], a, 0.52 * r);
    const elbow = radial([fork[0] * 0.48, height - 0.13 * h, 0], a + 0.3, 0.34 * r);
    limb(
      m,
      [
        [...fork, 0.077 * r],
        [...elbow, 0.049 * r],
        [...p, 0.033 * r],
      ],
      bark,
      4
    );
    if (kind === 'banyan') {
      // Climbing buttresses and aerial roots descend from the same bough.
      const base = radial([0, -0.02, 0], a - 0.33, 0.36 * r);
      limb(
        m,
        [
          [...base, 0.12],
          [...radial([0, 0.48, 0], a, 0.178 * r), 0.074],
          [...elbow, 0.055],
        ],
        bark,
        5
      );
      for (let j = 0; j < 2; j++) {
        const start = radial(p, a + j, 0.17 * r);
        const tip = radial([start[0], 0, start[2]], a, 0.04, j === 0 ? 0 : 0.37 + 0.08 * i);
        limb(
          m,
          [
            [...tip, j === 0 ? 0.045 : 0],
            [...start, 0.029],
          ],
          bark,
          3
        );
      }
    }
    crown(m, p, r * (0.47 + 0.04 * (i % 2)), h * (flat ? 0.1 : 0.148), color, a, fig ? 12 : 8);
    const outer = radial(p, a + 0.36, 0.23 * r, 0.041 * h);
    crown(m, outer, 0.245 * r, 0.095 * h, color, a + 0.8, 6);
    if (flowering) {
      bloom(m, radial(outer, a, 0.09 * r, 0.16), 0.191, blossom);
      if (kind === 'jacaranda') {
        // Racemes hanging just below the outermost spray.
        for (let j = 0; j < 4; j++) {
          const drop = radial(outer, a + 0.67, 0.184 + 0.018 * Math.sin(j * 3.5), -0.082 - 0.083 * j);
          bud(m, drop, 0.128 - 0.019 * j, 0.13 - 0.013 * j, j === 3 ? blossom : jacaranda, 5);
        }
      } else bloom(m, radial(p, a - 1.21, 0.269, 0.218), 0.156, blossom);
    } else if (kind === 'willow' || kind === 'rain') {
      for (let j = 0; j < 5; j++) {
        const angle = a + (j - 2) * 0.58;
        const start = radial(p, angle, r * 0.334, 0.04 * h);
        blade(
          m,
          start,
          angle,
          0.092 * r,
          -h * (0.22 + 0.16 * Math.sin(i + j) ** 2),
          0.073 * r,
          0.01,
          color,
          j % 3 === 0
        );
      }
    } else {
      const tuft = radial(p, a - 0.65, r * 0.24, h * 0.039);
      for (const side of [-1, 1])
        blade(m, tuft, a - 0.49 + side * 0.43, 0.15 * r, 0.12 * h, 0.061 * r, 0.028, color, side === 1);
    }
  }
  const high: Point = [0.05 * r, h * (flat ? 0.892 : 0.82), -0.095 * r];
  crown(m, high, r * 0.6, h * (flat ? 0.108 : 0.18), color, 2.8, 14);
  if (flowering || fig)
    crown(m, radial(high, 0.8, 0.29 * r, h * 0.011), r * 0.345, (flat ? 0.085 : 0.13) * h, color, 0.2);
  if (flowering) {
    for (let i = 0; i < 4; i++) bloom(m, radial(high, i * goldenAngle, 0.25 * r, 0.28), 0.166, blossom);
  }
}

// Pleated whorls with interleaved points make the boughs read from above.
function conifer(m: Workshop, p: Point, r: number, h: number, colors: Ramp, levels: number, narrow = false) {
  limb(
    m,
    [
      [...p, r * 0.204],
      [...radial(p, 0, 0, h * 0.56), r * 0.087],
    ],
    bark
  );
  for (let l = 0; l < levels; l++) {
    const f = l / levels,
      rise = f * 0.57;
    const base = radial(p, 0, 0, h * (0.19 + rise));
    const top = radial(base, 0, 0.032 * r, h * (l === levels - 1 ? 0.81 - rise : narrow ? 0.435 : 0.36));
    const radius = r * (narrow ? 1.12 - f * f : 0.99 - 0.67 * f);
    const rim: Point[] = [];
    for (let i = 0; i < 10; i++) {
      rim.push(radial(base, (i * turn) / 10 + l * 0.49, radius * (i % 2 ? 0.65 : 1), h * (i % 2 ? 0.062 : 0)));
    }
    for (let i = 0; i < rim.length; i++) {
      const j = (i + 1) % rim.length;
      face(m, top, rim[j], rim[i], colors[1 + (i % 2) + Number(l === levels - 1)]);
      face(m, base, rim[i], rim[j], colors[0]);
    }
  }
}

export function pines(m: Workshop, frost: boolean) {
  const c = frost ? larch : fir;
  crown(m, [0, 0.108, 0], 1.23, 0.207, frost ? fir : olive, 1.24, 12);
  conifer(m, [-0.53, 0.06, 0.26], 0.565, 2.15, c, 3);
  conifer(m, [0.11, 0.05, -0.43], 0.625, 2.84, c, 4);
  conifer(m, [0.62, 0.045, 0.33], 0.45, frost ? 1.98 : 1.57, c, 3);
  if (frost) conifer(m, [0.1, 0.08, 0.715], 0.321, 1.18, willow, 2);
  else {
    // Survey collars with a reflective inlay.
    m.drum(-0.53, 0.417, 0.26, 0.131, 0.135, bark[0], 6);
    m.drum(-0.53, 0.411, 0.26, 0.136, 0.054, larch[3], 6);
  }
}

export function cypress(m: Workshop) {
  conifer(m, [-0.309, 0, 0.033], 0.312, 2.9, fir, 4, true);
  conifer(m, [0.329, 0, -0.05], 0.249, 2.18, olive, 3, true);
  rosette(m, [0.056, 0, 0.126], 0.26, fern);
}

export function bamboo(m: Workshop) {
  for (let i = 0; i < 7; i++) {
    const a = goldenAngle * i;
    const height = [2.51, 2.17, 1.75, 2.24, 1.48, 2.46, 1.91][i];
    const p = radial([0, -0.008, 0], a, i === 0 ? 0 : 0.307);
    p[0] *= 1.32;
    const lean = (i === 0 ? 0.04 : 0.219 - 0.086 * Math.abs(Math.sin(a))) / height;
    const at = (h: number) => radial(p, a, h * lean, h);
    limb(
      m,
      [
        [...p, 0.076],
        [...at(height), 0.046],
      ],
      i % 2 ? fern : olive,
      6,
      olive[3]
    );
    for (let j = 1; j <= 5; j++) {
      const h = (height * j) / 5 - 0.052;
      const r = 0.083 - j * 0.005;
      m.addPrism(...at(h), 5, r, r, 0.052, { ...olive[3], capTop: false, capBottom: false });
      if (j < 3) continue;
      const side = a + j * goldenAngle;
      const leaf = radial(at(h), side, 0.157, 0.105);
      limb(
        m,
        [
          [...at(h), 0.025],
          [...leaf, 0.016],
        ],
        olive,
        3
      );
      for (let k = -1; k < 2; k++) {
        blade(
          m,
          leaf,
          side + k * 0.77,
          (k === 0 ? 0.387 : 0.299) * (1 - 0.25 * Math.abs(Math.sin(side))),
          0.053 - k * 0.119,
          0.082,
          0.064,
          i % 2 ? fern : olive,
          j === 5
        );
      }
    }
  }
}

export function snag(m: Workshop, split: boolean) {
  const wood = split ? ramp('#29202d', '#483237', '#835143', '#ed9c5e') : bark;
  roots(m, [0, 0, 0], 0.417, 5);
  limb(
    m,
    [
      [0, -0.04, 0, 0.182],
      [0.076, 0.39, 0.018, 0.108],
      [-0.129, 0.875, 0, 0.117],
      [0.064, 1.27, 0.036, 0.095],
      [split ? 0.22 : -0.046, 1.68, -0.03, 0.059],
      [-0.114, 2.19, 0.083, 0.032],
    ],
    wood,
    6,
    wood[3]
  );
  for (let i = 0; i < 5; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const z = 0.25 * Math.cos(i * 2.4),
      h = 0.676 + 0.235 * i;
    const width = side * (0.7 - i * 0.071);
    const elbow: Point = [width * 0.6, h + 0.169, z];
    const end: Point = [width, h + 0.382, z * 0.74];
    const origin: Point = [i < 2 ? -0.077 : i > 3 && split ? 0.18 : 0.028, h, 0];
    limb(
      m,
      [
        [...origin, 0.072 - i * 0.007],
        [...elbow, 0.05],
        [...end, 0.03],
        [width * 0.88, h + 0.53, z, 0.009],
      ],
      wood,
      4,
      wood[3]
    );
    limb(
      m,
      [
        [...elbow, 0.03],
        [width * 0.84, h + 0.22, z * 1.53, 0.022],
        [width * 1.09, h + 0.373, z * 1.5, 0],
      ],
      wood,
      3
    );
  }
  if (split) {
    limb(
      m,
      [
        [0.05, 1.29, 0, 0.078],
        [0.229, 1.73, -0.07, 0.074],
        [0.478, 1.92, -0.059, 0.031],
        [0.504, 2.157, -0.022, 0],
      ],
      wood
    );
    for (let i = 0; i < 3; i++)
      limb(
        m,
        [
          [0.068, 0.44, 0, 0.043],
          [0.27 - i * 0.173, 0.7, 0.14, 0],
        ],
        wood
      );
  }
}

export function stumps(m: Workshop) {
  const cuts: [number, number, number, number][] = [
    [-0.309, -0.153, 0.647, 0.25],
    [0.393, 0.123, 0.356, 0.23],
    [-0.143, 0.435, 0.205, 0.158],
  ];
  for (const [x, z, h, r] of cuts) {
    roots(m, [x, 0, z], r * 1.93, 4);
    limb(
      m,
      [
        [x, -0.025, z, r * 1.31],
        [x, h * 0.45, z, r],
        [x, h, z, r * 0.92],
      ],
      bark,
      7,
      bark[1]
    );
    // End grain is painted in nested fans instead of three buried cylinders.
    for (const [i, color] of [bark[3], bark[2], bark[3]].entries()) {
      const center: Point = [x, h + 0.003 + i * 0.004, z],
        radius = (0.79 - 0.223 * i) * r;
      for (let j = 0; j < 7; j++)
        face(m, center, radial(center, (turn * (j + 1)) / 7, radius), radial(center, (turn * j) / 7, radius), color);
    }
    limb(
      m,
      [
        [x, h * 0.53, z, 0.072],
        [x + r * 1.34, h * 0.82, z + 0.05, 0.055],
      ],
      bark,
      4,
      bark[3]
    );
  }
  rosette(m, [0.291, 0.009, -0.361], 0.286, olive);
  for (let k = 0; k < 3; k++) bud(m, [-0.573, 0.108 + k * 0.11, -0.032], 0.084, 0.037, petals);
}
