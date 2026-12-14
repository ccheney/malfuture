import type { Vec3Tuple as Point } from '../models.js';
import { VERTEX_STRIDE, type MeshBuildOpts } from '../../engine/meshBuilder.js';
import { Sculpt, aqua, ink, skin, blush, orange, gold, metal, petrol, shell, paint, type Section } from './sculpt.js';

const hair = paint('1597a6'),
  light = paint('43c9ce'),
  low = paint('16415d'),
  lip = paint('bd4352');
const face: Section[] = [
  [0, 1.3, 1.7, 0, 6],
  [0.75, 3.1, 3.3, 0, 5.1],
  [2.7, 5.15, 5.6, 0, 3.3],
  [5.5, 7.5, 7.55, 0, 1.65],
  [8.5, 8.65, 9, 0, 0.55],
  [11.2, 8.9, 9.1, 0, 0.2],
  [14.7, 9.25, 9.65, 0, 0.05],
  [18.4, 8.8, 9],
  [22, 6, 6],
  [23.5, 2, 2],
];

// Project the linework onto the cheek and brow sections instead of a flat face card.
function surface(x: number, y: number, lift: number): Point {
  const j = face.findIndex((row) => row[0] > y);
  const a = face[j - 1],
    b = face[j];
  const t = (y - a[0]) / (b[0] - a[0]);
  const depth = ([, w, d, , z = 0]: Section) => z + d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2));
  return [x, y, depth(a) * (1 - t) + depth(b) * t + lift];
}

function features(m: Sculpt) {
  type Line = [number, number][];
  function stroke(mat: MeshBuildOpts, side: number, lift: number, top: Line, bottom: Line) {
    for (let i = 1; i < top.length; i++) {
      const pt = ([x, y]: Line[number]) => surface(x * side, y, lift);
      m.addQuad(pt(top[i - 1]), pt(top[i]), pt(bottom[i]), pt(bottom[i - 1]), mat, [0, 0, 1]);
    }
  }
  for (const s of [-1, 1]) {
    const upper: Line = [
      [1.35, 9.3],
      [2.3, 10.45],
      [3.6, 11],
      [4.9, 11.1],
      [6, 10.95],
      [6.9, 10.86],
    ];
    const lower: Line = [
      [1.35, 9.3],
      [2.3, 8.95],
      [3.6, 8.68],
      [4.9, 8.85],
      [6, 9.54],
      [6.9, 10.86],
    ];
    stroke(
      paint('984455'),
      s,
      0.09,
      [
        [1.35, 10.2],
        [2.3, 11.6],
        [3.6, 12.1],
        [4.9, 12.45],
        [6, 12.4],
        [7.4, 12.1],
      ],
      upper
    );
    stroke(paint('fff1dd'), s, 0.19, upper, lower);
    stroke(
      ink,
      s,
      0.25,
      [
        [1.35, 9.3],
        [2.3, 10.8],
        [3.6, 11.48],
        [4.9, 11.72],
        [6, 11.68],
        [7.7, 12],
      ],
      upper
    );
    stroke(
      ink,
      s,
      0.23,
      lower,
      lower.map(([x, y], i) => [x, y - (i > 0 ? 0.15 : 0)])
    );
    stroke(
      ink,
      s,
      0.2,
      [
        [1.6, 13.21],
        [3.6, 13.7],
        [5.7, 14.15],
        [7.4, 13.65],
      ],
      [
        [1.6, 12.55],
        [3.6, 13.0],
        [5.7, 13.75],
        [7.4, 13.65],
      ]
    );
    for (const [r, mat, depth, dy] of [
      [1.24, ink, 0.29, 0],
      [1.02, petrol, 0.35, 0],
      [0.8, aqua, 0.4, -0.25],
      [0.57, ink, 0.45, 0.15],
      [0.26, paint('ffffff', 0.4), 0.5, 0.55],
    ] as const) {
      const circle = (sign: number): Line =>
        Array.from({ length: 15 }, (_, i) => {
          const t = (Math.PI * i) / 14;
          return [4 + r * Math.cos(t) + (r < 0.3 ? -s * 0.4 : 0), 9.91 + dy + sign * r * Math.sin(t)];
        });
      stroke(mat, s, depth, circle(1), circle(-1));
    }
    for (let i = 0; i < 3; i++) {
      const x = 4.8 + i * 0.63;
      stroke(
        blush,
        s,
        0.12,
        [
          [x, 7.57 + i * 0.18],
          [x + 0.46, 8 + i * 0.18],
        ],
        [
          [x, 7.4 + i * 0.18],
          [x + 0.46, 7.93 + i * 0.18],
        ]
      );
    }
  }
  // Feather the bridge into the cheeks, with a small upturned tip.
  const rows = [
    [5.96, 0.1],
    [6.22, 0.72],
    [6.72, 1.48],
    [7.16, 1.3],
    [8.75, 0.58],
    [10.82, 0.03],
  ];
  const point = (i: number, t: number): Point => {
    const [y, r] = rows[i];
    const width = [0.54, 1.1, 1.22, 1.14, 0.72, 0.39][i];
    return surface(t * width, y + (i < 3 ? 0.25 * t * t : 0), 0.022 + r * (1 - t * t) ** 2);
  };
  for (let i = 1; i < rows.length; i++) {
    for (let k = -6; k < 6; k++) {
      const a = k / 6,
        b = (k + 1) / 6;
      const first = m.vertexCount;
      m.addQuad(
        point(i - 1, a),
        point(i - 1, b),
        point(i, b),
        point(i, a),
        i === 1 && Math.abs(k + 0.5) < 3 ? blush : k >= 1 && k < 5 && i < 5 ? paint('e99178') : skin
      );
      const v = m._verts;
      for (let n = first; n < m.vertexCount; n++) {
        const x = v[n * VERTEX_STRIDE],
          y = v[n * VERTEX_STRIDE + 1];
        const nx = x * (1.28 - Math.abs(x)) * 1.28;
        const ny = y < 6.7 ? -0.48 : Math.max(0.04, (10.8 - y) * 0.08);
        const len = Math.hypot(nx, ny, 1);
        v.set([nx / len, ny / len, 1 / len], n * VERTEX_STRIDE + 3);
      }
    }
  }
  for (const side of [-1, 1])
    stroke(
      blush,
      side,
      0.5,
      [
        [0.39, 6.27],
        [0.91, 6.39],
      ],
      [
        [0.39, 6.13],
        [0.91, 6.32],
      ]
    );
  const part: Line = [
    [-2.45, 4.3],
    [-1.2, 4.1],
    [0, 4],
    [1.1, 4.1],
    [2.25, 4.17],
  ];
  stroke(
    lip,
    1,
    0.22,
    [
      [-2.45, 4.3],
      [-0.95, 4.72],
      [0, 4.52],
      [0.75, 4.71],
      [2.25, 4.17],
    ],
    part
  );
  stroke(paint('ed7774'), 1, 0.21, part, [
    [-2.45, 4.3],
    [-1.1, 3.45],
    [0, 3.33],
    [1, 3.5],
    [2.25, 4.17],
  ]);
  stroke(
    ink,
    1,
    0.3,
    part,
    part.map(([x, y]) => [x, y - 0.12])
  );

  m.oval(ink, [5.45, 6.95, 7.47], 0.13, 0.13, 0.15);
  stroke(
    petrol,
    -1,
    0.17,
    [
      [5.2, 6.72],
      [6.1, 6.72],
      [7.6, 8.2],
    ],
    [
      [5.2, 6.38],
      [6.1, 6.38],
      [7.6, 7.82],
    ]
  );
}

export function relayHead() {
  const m = new Sculpt();
  m.loft(skin, face, 48);
  features(m);
  m.loft(low, [
    [3, 7.6, 5.5, 0, -4],
    [9, 10.6, 7.6, 0, -3.9],
    [16, 11.1, 9.3, 0, -2.3],
    [20, 10.2, 9.3, 0, -1],
    [23, 7.9, 7.35],
    [25.2, 3, 3],
    [25.4, 0.3, 0.3],
  ]);
  // Tapered overlapping locks form the back of the bob.
  for (let i = -6; i <= 6; i++) {
    const t = i * 0.245,
      x = Math.sin(t),
      z = -Math.cos(t),
      end = -3 + Math.cos(i * 1.7) * 2;
    m.loft(
      [petrol, hair, low, hair][(i + 8) % 4],
      [
        [end, 0.09, 0.09, x * 14, z * 10],
        [end + 2, 1.4, 1.3, x * 12, z * 11],
        [3, 2, 2, x * 10, z * 10],
        [10, 2.4, 2.6, x * 9.8, z * 10],
        [17, 2.2, 2.25, x * 9.5, z * 9.9],
        [22, 2, 2, x * 7, z * 7.6],
        [25.4, 0.6, 0.75, x * 2, z * 2],
      ],
      14
    );
  }
  m.oval(hair, [0, 18.5, -0.4], 10.8, 7.2, 10.5);
  for (const s of [-1, 1]) {
    m.loft(
      s === 1 ? light : hair,
      [
        [-2, 0.1, 0.1, 7 * s, 7],
        [1, 1.1, 0.7, 9.7 * s, 6.3],
        [5, 1.5, 1.4, 10 * s, 6.4],
        [10, 1.4, 1.95, 8.6 * s, 6.3],
        [17, 2.1, 2.65, 8.8 * s, 5.3],
        [22, 1.2, 1.2, 6 * s, 4.9],
      ],
      16
    );
    // Over-ear receivers with concentric illuminated dials.
    for (const [offset, radius, width, mat] of [
      [10, 5.05, 3, ink],
      [11.7, 4.68, 1.8, metal],
      [12.8, 4.13, 1, shell],
      [13.38, 3.35, 0.4, orange],
      [13.65, 2.88, 0.43, ink],
      [13.9, 2.1, 0.35, petrol],
      [14.13, 1.42, 0.16, aqua],
    ] as const) {
      m.addCylinder(offset * s, 10.6, 0, radius, radius, width, 32, { ...mat, axis: 'x' });
    }
    m.panel(ink, [s * 14.2, 11, 0], [0.28, 0.54, 2.7]);
    m.panel(gold, [s * 12, 6.8, -2.8], [2.6, 2, 1.9], s * 0.15);
    m.panel(ink, [s * 12, 4.9, -2.8], [1.3, 2, 1.2]);
    m.panel(aqua, [s * 12, 3.8, -2.8], [0.85, 1.3, 0.74]);
  }
  for (const [side, root, tip, end, mat] of [
    [-1, 3, -9, 6, petrol],
    [-1, 3, -7.4, 11, light],
    [-1, 5, -4.5, 13.2, hair],
    [1, 4, 9.5, 6.9, petrol],
    [1, 3, 8, 13, light],
    [-1, 4, -1.25, 10.3, hair],
  ] as const) {
    const x = root + side * 1.3;
    m.loft(
      mat,
      [
        [end, 0.05, 0.08, tip, 10.8 - 0.052 * tip ** 2],
        [end + 3, 1.48, 0.95, tip - side * 1.3, 11 - 0.046 * tip ** 2],
        [18, 2.75, 1.63, (tip + x) * 0.5, 10.43 - Math.abs(tip + x) * 0.22],
        [21, 2.8, 1.53, x, 9.44 - Math.abs(x) * 0.2],
        [24, 2, 1.3, root, 5.61],
        [25.1, 0.39, 0.32, root, 1],
      ],
      18
    );
  }
  m.line(light, 0.16, [2.6, 22, 9.24], [2, 20, 10.9], [1.3, 17.8, 11.71], [-0.38, 14.4, 11.6]);
  for (const s of [-1, 1]) {
    m.line(petrol, 0.11, [8.6 * s, 13, 8.14], [8.3 * s, 10, 8.23], [9.69 * s, 5, 7.81], [9.42 * s, 1.1, 7.01]);
    m.line(aqua, 0.12, [9.17 * s, 11.4, 8.15], [9 * s, 10.3, 8.3], [9.38 * s, 8.66, 8.02]);
    m.line(ink, 0.15, [7.4 * s, 11.48, 5.4], [7.62 * s, 12.36, 5.04]);
  }
  m.line(aqua, 0.13, [-8.1, 19, 9.33], [-8.6, 15, 8.38], [-9, 11.5, 7.5]);
  // A pair of brass clips on the longer temple lock.
  for (const dy of [0, 1.28]) m.panel(gold, [-8.17, 13.3 + dy, 8.12], [3.1, 0.47, 0.47], -0.34, -0.49);
  const band = Array.from({ length: 21 }, (_, i): Point => [
    Math.cos((i * Math.PI) / 20) * 12.4,
    11.8 + 14.2 * Math.sin((i * Math.PI) / 20),
    -1.3,
  ]);
  m.line(ink, 1.26, ...band);
  m.line(orange, 0.47, ...band.map(([x, y, z]): Point => [x, y, z + 1.09]));
  // A high, offset knot and two short signal pins.
  m.oval(low, [-7, 23, -7], 6.4, 5.6, 6);
  for (let i = 0; i < 4; i++) m.oval(i % 2 ? petrol : hair, [-10 + i * 2, 23.4, -7.2], 2.72, 5.66, 6.25);
  for (const d of [0, 2.1]) m.line(gold, 0.34, [-12, 19 + d, -3], [-17, 25 + d, -4.2]);
  return m;
}
