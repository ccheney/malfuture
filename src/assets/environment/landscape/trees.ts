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
  type Joint,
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

function roots(m: Workshop, p: Point, r: number, count: number, close = false) {
  for (let i = 0; i < count; i++) {
    const a = (turn * i) / count + 0.3,
      r1 = r * (0.9 + 0.17 * Math.sin(i * 3.5));
    limb(
      m,
      [
        [...radial(p, a, r1, -0.018), 0],
        ...(close
          ? [[...radial(p, a - 0.03, r * 0.714, 0.055 * r), r * 0.073] as [number, number, number, number]]
          : []),
        [...radial(p, a + 0.17, r * 0.47, 0.19 * r), 0.145 * r],
        ...(close
          ? ([
              [...radial(p, a + 0.142, r * 0.205, 0.412 * r), 0.123 * r],
              [p[0] - 0.085 * r, p[1] + (0.57 + 0.071 * Math.sin(i)) * r, p[2] + 0.08 * r, 0.063 * r],
            ] as Parameters<typeof limb>[1])
          : [[...radial(p, a, r * 0.12, 0.68 * r), 0.175 * r] as [number, number, number, number]]),
      ],
      bark,
      close ? 12 : 3
    );
    if (close) {
      const base = radial(p, a + 0.13, r * 0.447, 0.086 * r);
      limb(
        m,
        [
          [...base, 0.066 * r],
          [...radial(p, a + 0.27, r * 0.749, 0.033), 0.052 * r],
          [...radial(p, a + 0.435, r * 0.936, -0.016), 0.012 * r],
        ],
        bark,
        8
      );
      rosette(m, radial(p, a + 0.514, r * 0.432, 0.015), 0.116 + 0.045 * Math.cos(i), fern, 9, a);
    }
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

// The closer pass keeps the original branch plan, but resolves bark,
// hanging fronds and secondary roots at human eye level.
export function broadleaf(m: Workshop, kind: Tree, close = false) {
  const fig = kind === 'banyan' || kind === 'rain';
  const flowering = kind === 'peach' || kind === 'jacaranda';
  const flat = kind === 'acacia' || kind === 'rain';
  const r = fig ? 1.55 : flowering ? 1.25 : 0.96;
  const h = fig || flowering ? 2.37 : 1.83;
  const color = crowns[kind],
    lean = flat ? 0.18 : -0.11;
  const fork: Point = [lean * r, h * 0.38, 0.01];
  roots(m, [0, 0, 0], r * 0.59, fig ? 8 : 5, close);
  if (close) {
    // Bend the bark and flutes along a continuous S curve into the fork.
    // The root crowns fade into the trunk instead of ending in a flat ring.
    const trunk: Parameters<typeof limb>[1] = [];
    const flutes: Parameters<typeof limb>[1][] = Array.from({ length: 13 }, () => []);
    for (let q = 0; q <= 18; q++) {
      const t = q / 18;
      const cx = fork[0] * (0.5 - 0.5 * Math.cos(t * Math.PI)) - 0.11 * r * Math.sin(Math.PI * t);
      const cz = 0.078 * Math.sin(Math.PI * t) + fork[2] * t;
      const width = r * (0.126 + 0.101 * (1 - t) ** 3 + 0.016 * Math.cos(t * 6.28));
      const base: Point = [cx, -0.04 + t * (fork[1] + 0.04), cz];
      trunk.push([...base, width]);
      for (const [i, ridge] of flutes.entries()) {
        const a = i * goldenAngle + 0.142 * Math.sin(t * 4 + i) + 0.037 * Math.sin(9 * t - i * 0.7);
        const size = (0.014 + 0.007 * Math.cos(i * 3.59)) * Math.sin(t * Math.PI);
        ridge.push([...radial(base, a, width - 0.007), size]);
      }
    }
    trunk.push([fork[0] * 0.84, h * 0.522, -0.04 * r, 0.102 * r], [0, h * 0.79, -0.1 * r, 0.06 * r]);
    limb(m, trunk, bark, 22);
    for (const ridge of flutes) limb(m, ridge, bark, 5);
  } else {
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
  }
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
      close ? 12 : 4
    );
    if (close)
      for (const d of [-1, 1]) {
        const tip = radial(p, a + d * 1.172, r * 0.342, h * 0.048);
        const crotch = radial(elbow, a + d * 0.93, r * 0.293, h * 0.024);
        limb(
          m,
          [
            [...elbow, r * 0.034],
            [...crotch, r * 0.022],
            [...tip, r * 0.006],
          ],
          bark,
          8
        );
        crown(m, tip, r * 0.192, h * 0.082, color, a + d, 12);
      }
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
    crown(m, p, r * (0.47 + 0.04 * (i % 2)), h * (flat ? 0.1 : 0.148), color, a, close ? 20 : fig ? 12 : 8);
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
        if (close) {
          const length = h * (0.11 + 0.092 * Math.sin(i + j) ** 2);
          const strand = (t: number) => radial(start, angle + 0.195 * t, r * 0.114 * t, -length * t * t);
          limb(
            m,
            [
              [...start, 0.011],
              [...strand(0.41), 0.01],
              [...strand(0.78), 0.006],
              [...strand(1), 0],
            ],
            color,
            5
          );
          for (let q = 0; q < 12; q++) {
            const dir = angle + (q % 2 ? 1 : -1) * (1.215 - 0.04 * q);
            const t = 0.16 + q * 0.068;
            blade(
              m,
              strand(t),
              dir,
              0.141 - 0.066 * t,
              -0.097 - 0.028 * t,
              0.029 - 0.013 * t,
              0.04,
              color,
              q % 3 === 1
            );
          }
          continue;
        }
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

// A hollow old trunk that forks into three heavy boughs. The boughs carry the outline, the twigs
// only roughen it, and shelf fungus gives the bare wood one warm accent.
export function snag(m: Workshop, split: boolean) {
  const wood = split
    ? ramp('#46384f', '#775654', '#b37a5d', '#ffb870')
    : ramp('#6c566a', '#a68070', '#dcac84', '#ffe0ac');
  roots(m, [0, 0, 0], 0.62, 6);
  limb(
    m,
    [
      [0, -0.04, 0, 0.33],
      [0.05, 0.22, 0.02, 0.215],
      [-0.06, 0.62, 0, 0.19],
      [0.03, 0.98, 0.03, 0.2],
      [split ? 0.17 : 0.02, 1.3, 0, 0.13],
    ],
    wood,
    7,
    wood[3]
  );
  const boughs: Joint[][] = [
    [
      [-0.02, 0.9, 0.02, 0.125],
      [-0.42, 1.2, 0.12, 0.105],
      [-0.6, 1.62, 0.05, 0.075],
      [-0.98, 1.86, 0.16, 0.034],
      [-1.08, 2.12, 0.1, 0],
    ],
    [
      [0.04, 1.02, 0, 0.12],
      [0.34, 1.4, -0.12, 0.1],
      [0.36, 1.84, -0.2, 0.068],
      [0.68, 2.14, -0.16, 0.032],
      [0.66, 2.42, -0.22, 0],
    ],
    [
      [0.02, 0.74, 0.08, 0.095],
      [0.3, 0.98, 0.36, 0.078],
      [0.62, 1.12, 0.5, 0.05],
      [0.86, 1.42, 0.46, 0],
    ],
  ];
  if (split) boughs.splice(1, 1);
  for (const bough of boughs) {
    limb(m, bough, wood, 5);
    // Each bend throws a shorter fork outward and up.
    for (let k = 1; k < bough.length - 1; k++) {
      const [x, y, z, r] = bough[k];
      const away = Math.atan2(z, x) + (k % 2 ? 0.95 : -0.95);
      const run = 0.44 - k * 0.07;
      limb(
        m,
        [
          [x, y, z, r * 0.62],
          [...radial([x, y, z], away, run * 0.6, 0.12), r * 0.42],
          [...radial([x, y, z], away + 0.25, run, 0.36), 0],
        ],
        wood,
        3
      );
    }
  }
  if (split) {
    // Lightning left a tall charred splinter and a bright torn face.
    limb(
      m,
      [
        [0.16, 1.18, -0.02, 0.15],
        [0.26, 1.66, -0.06, 0.085],
        [0.2, 2.34, -0.02, 0],
      ],
      [wood[0], wood[0], wood[1], wood[3]],
      4
    );
    face(m, [0.05, 1.3, 0.12], [0.3, 1.32, 0.08], [0.2, 2.04, 0.03], wood[3]);
  } else {
    const dark = wood[0];
    face(m, [-0.13, 0.5, 0.2], [0.1, 0.5, 0.2], [0, 0.86, 0.225], dark);
  }
  for (let i = 0; i < 3; i++) {
    const p: Point = [0.17 - i * 0.03, 0.42 + i * 0.17, 0.1 + i * 0.02];
    bud(m, p, 0.13 - i * 0.02, 0.045, petals, 5);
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
