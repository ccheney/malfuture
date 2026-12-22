import type { Workshop } from '../workshop.js';
import {
  blade,
  bloom,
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
} from './shapes.js';
import { crown } from './trees.js';

const slate = ramp('#34354a', '#575a6e', '#81828c', '#c4b59c');
const rust = ramp('#493139', '#834435', '#bd6340', '#ef9b59');
const lime = ramp('#4d514d', '#928571', '#ceb695', '#f7dfb9');
const sand = ramp('#6d4540', '#ac694c', '#dc975e', '#ffd693');
const basalt = ramp('#2a384a', '#465469', '#6b7a93', '#b4bac7');
const sulfur = ramp('#3f4328', '#73791e', '#b8cf34', '#edff8d');

// Sheared shelves follow one fracture line. Layer heights and bevels are
// shared around the rim so neighboring bands meet without overlapping caps.
type Layer = [height: number, width: number, tone: number];
const block: Layer[] = [
  [0, 1, 0],
  [0.68, 0.89, 1],
  [0.894, 0.65, 2],
];
const vein: Layer[] = [
  [0, 1, 0],
  [0.35, 0.922, 1],
  [0.414, 0.946, 3],
  [0.84, 0.78, 1],
  [0.927, 0.65, 2],
];
const bluff: Layer[] = [
  [0, 0.94, 0],
  [0.315, 0.838, 1],
  [0.37, 1, 0],
  [0.66, 0.928, 2],
  [0.748, 0.91, 3],
  [0.91, 0.786, 2],
];
const island: Layer[] = [
  [0, 0.98, 0],
  [0.32, 1, 1],
  [0.38, 0.948, 3],
  [0.72, 0.85, 1],
  [0.911, 0.76, 2],
];

function stone(
  m: Workshop,
  p: Point,
  w: number,
  d: number,
  h: number,
  c: Ramp,
  phase: number,
  lean = 0,
  layers = block,
  n = 6
) {
  let rim: Point[] = [];
  for (const [t, r, k] of layers) {
    const next: Point[] = [];
    for (let i = 0; i < n; i++) {
      const a = phase + (turn * i) / n;
      const size = r * (0.95 + 0.084 * Math.cos(3 * a + phase) + 0.06 * Math.sin(i * 1.39));
      next.push([
        p[0] + t * lean + w * size * Math.cos(a),
        p[1] + t * h * (1 + 0.096 * Math.cos(a + 1.18)),
        p[2] + d * size * Math.sin(a),
      ]);
    }
    if (rim.length) {
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        const material = c[i % 4 === 0 && k > 1 && k < 3 ? k - 1 : k];
        m.addQuad(rim[i], next[i], next[j], rim[j], material);
      }
    }
    rim = next;
  }
  const peak: Point = [p[0] + lean - w * 0.167, p[1] + h, p[2] + d * 0.08];
  for (let i = 0; i < n; i++) face(m, peak, rim[(i + 1) % n], rim[i], c[i % 3 === 0 ? 2 : 3]);
}

function rubble(m: Workshop, radius: number, colors: Ramp, count: number, aspect = 1) {
  for (let i = 0; i < count; i++) {
    const a = i * goldenAngle + 0.45;
    const width = radius * (0.126 + 0.059 * Math.cos(3.44 * i));
    const [x, y, z] = radial([0, -0.016, 0], a, (0.85 + 0.065 * Math.sin(i)) * radius);
    stone(m, [x, y, z * aspect], width, width * 0.72, width * 0.94, colors, a, 0, block, 4);
  }
}

export function crag(m: Workshop, kind: 'fault' | 'fans' | 'butte' | 'sand' | 'karst') {
  if (kind === 'fans') {
    for (let i = 0; i < 5; i++) {
      stone(
        m,
        [-0.62 + 0.29 * i, -0.02, i % 2 ? 0.12 : -0.15],
        0.283,
        0.627,
        0.73 + 0.32 * Math.cos(i * 3.49),
        basalt,
        i * 0.5,
        0.26,
        vein,
        5
      );
    }
    rubble(m, 1, slate, 5);
  } else if (kind === 'sand' || kind === 'butte') {
    const h = kind === 'butte' ? 1.05 : 1.4;
    const c = kind === 'butte' ? rust : sand;
    stone(m, [-0.274, 0, -0.229], 0.726, 0.572, h, c, 0.36, 0.027, bluff, 7);
    stone(m, [0.478, 0, -0.105], 0.514, 0.598, h * 0.701, c, 1.31, -0.103, bluff);
    stone(m, [0.053, 0, 0.386], 0.635, 0.365, h * 0.332, c, 1.82, -0.032, block);
    rubble(m, 1.066, c, 5, kind === 'butte' ? 0.987 : 0.758);
    rosette(m, [-0.612, 0.012, 0.355], 0.278, olive);
  } else {
    const mossy = kind === 'karst';
    const c = mossy ? lime : slate,
      h = mossy ? 1.346 : 1.053;
    stone(m, [-0.224, 0, -0.16], 0.73, 0.69, h, c, 0.84, -0.061, vein, 7);
    stone(m, [0.504, 0, 0.087], 0.487, 0.73, h * 0.717, c, 1.134, 0.025, block, 5);
    stone(m, [-0.079, 0, 0.497], 0.74, 0.436, h * 0.36, c, 1.54, -0.09, block, 5);
    rubble(m, 1, c, 5);
    if (mossy) {
      crown(m, [-0.319, 1.263, -0.135], 0.594, 0.157, olive, 0.51);
      for (let i = 0; i < 8; i++) {
        const a = (turn * i) / 8;
        blade(
          m,
          radial([-0.297, 1.296, -0.134], a, 0.378),
          a,
          0.17,
          -0.31 - 0.17 * Math.cos(i),
          0.084,
          0.128,
          olive,
          i % 2 === 0
        );
      }
      rosette(m, [0.435, 0.903, 0.046], 0.328, fern);
    } else rosette(m, [0.541, 0.012, 0.618], 0.295, straw);
  }
}

// Six-sided cooling columns, tallest at the back, snapped off at different heights.
function columns(m: Workshop, c: Ramp) {
  const pitch = 0.31;
  for (let row = -2; row <= 2; row++) {
    for (let col = -2; col <= 2; col++) {
      const x = pitch * 1.732 * (col + (row & 1) * 0.5) * 0.98,
        z = pitch * 1.5 * row;
      const far = Math.hypot(x * 0.95, z * 1.1);
      if (far > 0.95) continue;
      const jitter = 0.5 + 0.5 * Math.sin(col * 7.3 + row * 4.1);
      const h = Math.max(0.12, (1.02 - far * 0.82 - z * 0.42) * (0.66 + 0.5 * jitter));
      const rim = (r: number, y: number): Point[] =>
        Array.from({ length: 6 }, (_, i) => radial([x, y, z], (turn * i) / 6 + turn / 12, r));
      const low = rim(pitch * 0.98, -0.02),
        high = rim(pitch * 0.96, h - 0.05),
        cap = rim(pitch * 0.82, h + 0.05 * (jitter - 0.4));
      for (let i = 0; i < 6; i++) {
        const k = (i + 1) % 6;
        m.addQuad(low[i], high[i], high[k], low[k], c[i % 3 === 0 ? 2 : i % 3 === 1 ? 1 : 0]);
        m.addQuad(high[i], cap[i], cap[k], high[k], c[3]);
        face(m, radial([x, cap[0][1], z], 0, 0), cap[k], cap[i], c[jitter > 0.55 ? 3 : 2]);
      }
    }
  }
}

export function boulders(m: Workshop, dark: boolean) {
  if (dark) {
    columns(m, basalt);
    rubble(m, 1.02, basalt, 7, 0.86);
    rosette(m, [0.669, 0, 0.55], 0.269, fern);
    return;
  }
  const rocks: [x: number, z: number, w: number, h: number, lean: number][] = [
    [-0.3, -0.33, 0.66, 1.02, -0.16],
    [0.5, -0.4, 0.45, 0.6, 0.14],
    [0.16, 0.36, 0.58, 0.44, 0.05],
    [-0.66, 0.33, 0.34, 0.29, -0.05],
    [0.84, 0.2, 0.25, 0.2, 0.04],
  ];
  for (const [i, [x, z, w, h, lean]] of rocks.entries())
    stone(m, [x, -0.017, z], w, w * 0.88, h, slate, 0.7 * i, lean, i < 2 ? vein : block, 6 + (i % 2));
  rubble(m, 0.973, slate, 6, 0.822);
  crown(m, [-0.42, 0.93, -0.36], 0.36, 0.13, olive, 0.4, 7);
  rosette(m, [0.6, 0.01, 0.52], 0.26, olive);
}

export function spire(m: Workshop, split: boolean) {
  const c = split ? rust : slate;
  stone(m, [0, -0.021, 0], 0.843, 0.741, 0.623, c, 0.41, 0, block, 7);
  stone(m, [-0.139, 0.125, -0.081], 0.487, 0.534, 2.419, c, 0.13, split ? -0.29 : 0.248, vein);
  stone(m, [0.346, 0.044, 0.179], 0.329, 0.357, split ? 2.058 : 1.414, c, 0.46, split ? 0.281 : 0.178, vein, 5);
  stone(m, [-0.468, 0.043, 0.232], 0.279, 0.391, 0.952, c, 0.5, -0.106, block, 5);
  rubble(m, 0.856, c, 4, 0.836);
}

export function islet(m: Workshop, kind: 'acid' | 'vents' | 'garden' | 'blossoms') {
  const garden = kind === 'garden' || kind === 'blossoms';
  stone(m, [0, -0.07, 0], garden ? 1.085 : 1, 0.98, 0.391, garden ? lime : basalt, 0.113, 0, island, 10);
  crown(m, [0, 0.288, 0], 0.821, 0.108, garden ? olive : fern, 0.44, 12);
  if (garden) {
    const c = kind === 'garden' ? olive : petals;
    limb(m, [
      [-0.18, 0.245, -0.125, 0.148],
      [0.052, 0.713, -0.067, 0.101],
      [-0.054, 1.303, 0, 0.061],
    ]);
    for (let i = 0; i < 5; i++) {
      const a = (i * turn) / 5;
      const p = radial([0, 1.181 + 0.086 * Math.sin(2 * a), 0], a, 0.312);
      limb(m, [
        [0.003, 0.853, 0, 0.062],
        [...p, 0.029],
      ]);
      crown(m, p, 0.44, 0.215, c, a, 8);
      if (kind === 'garden') {
        for (let j = 0; j < 4; j++) {
          const angle = a + 0.575 * (j - 1.5);
          blade(m, radial(p, angle, 0.296), angle, 0.061, -0.45 - 0.192 * Math.cos(i - j), 0.084, 0.01, c, j % 2 === 0);
        }
      } else bloom(m, radial(p, a, 0.102, 0.169), 0.188, petals);
    }
    crown(m, [0.076, 1.38, -0.031], 0.471, 0.25, c, 2.6);
    rosette(m, [0.463, 0.272, 0.387], 0.322, fern);
    rosette(m, [-0.458, 0.252, -0.446], 0.245, olive);
    for (let j = 0; j < 4; j++) {
      const a = j * 1.67;
      const bed = radial([0, 0.267, 0], a, 0.624);
      rosette(m, bed, 0.182, fern, 4);
      bloom(m, radial(bed, 0, 0, 0.128), 0.139, petals);
    }
    rubble(m, 1, lime, 4);
  } else {
    if (kind === 'acid') {
      stone(m, [-0.198, 0.275, -0.138], 0.446, 0.443, 0.515, slate, 0.5, 0.082, vein);
      for (const a of [0, 2.11, 4.22]) {
        rosette(m, radial([0, 0.323, 0], a, 0.433), 0.361, sulfur, 7, a);
      }
    } else {
      for (let i = 0; i < 4; i++) {
        const p = radial([0, 0.294, 0], i * goldenAngle, 0.342);
        const r = 0.162 + 0.036 * Math.cos(i * 4.24),
          h = i === 0 ? 0.47 : 0.265 + 0.121 * Math.cos(i);
        m.drum(p[0], p[1] + h * 0.5, p[2], r * 0.8, h, basalt[1], 7, r * 1.411);
        m.drum(p[0], p[1] + h, p[2], r, 0.073, sulfur[2], 7);
        m.drum(p[0], p[1] + h + 0.039, p[2], r * 0.67, 0.009, basalt[0], 7);
      }
    }
  }
}
