import { VERTEX_STRIDE, type MeshBuildOpts } from '../../engine/meshBuilder.js';
import type { Vec3Tuple as P } from '../models.js';
import { Sculpt, paint, type Section } from './sculpt.js';
import { Figure, outline, peach, red, edge, point, steel, dark } from './echoShape.js';

const blue = paint('6694ac'),
  bright = paint('95bfcb'),
  navy = paint('344259'),
  deep = paint('292439'),
  glint = paint('b0e1e2');
const skull: Section[] = [
  [-86, 8, 12, 0, 55],
  [-81, 20, 21, 0, 47],
  [-70, 35, 40, 0, 30],
  [-57, 48, 55, 0, 15],
  [-41, 58, 64, 0, 6],
  [-21, 68, 70, 0, 0],
  [-7, 71, 68, 0, -1],
  [6, 72, 68, 0, -2],
  [19, 73, 73, 0, -3],
  [39, 73, 74, 0, -2],
  [61, 65, 68, 0, -4],
  [81, 40, 49, 0, -7],
  [91, 7, 10, 0, -9],
];

// Small contours are attached to the curved face in head-local space.
function facePoint(x: number, y: number, lift: number): P {
  const i = skull.findIndex((r) => r[0] > y);
  const a = skull[i - 1],
    b = skull[i],
    u = (y - a[0]) / (b[0] - a[0]);
  const z = ([, w, d, , cz = 0]: Section) => cz + d * Math.sqrt(Math.max(0, 1 - (x / w) ** 2));
  return [x, y, z(a) * (1 - u) + z(b) * u + lift];
}

type Curve = [number, number, number][];
export interface FaceRegions {
  skinEnd: number;
  eyes: [number, number][];
  irises: [number, number][];
  brows: [number, number][];
  lips: number;
}

export function drawFace(regions?: FaceRegions) {
  const f = new Sculpt();
  f.loft(peach, skull, 64);
  if (regions) regions.skinEnd = f.vertexCount;
  function brush(mat: MeshBuildOpts, s: number, lift: number, points: Curve) {
    const first = f.vertexCount;
    const pt = ([x, top, bottom]: Curve[number], up: boolean) => facePoint(s * x, up ? top : bottom, lift);
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1],
        b = points[i];
      f.addQuad(pt(a, true), pt(a, false), pt(b, false), pt(b, true), mat, [0, 0, 1]);
    }
    const verts = f._verts;
    for (let i = first * VERTEX_STRIDE; i < verts.length; i += VERTEX_STRIDE) {
      const x = verts[i] / 72,
        z = Math.sqrt(Math.max(0, 1 - x * x));
      verts.set([x, 0, z], i + 3);
    }
  }
  for (const s of [-1, 1]) {
    const eyeStart = f.vertexCount;
    brush(paint('be7069'), s, 1, [
      [10, 0, -7],
      [17, 11, -5],
      [28, 14, -5],
      [41, 12, -3],
      [51, 7, 4],
    ]);
    brush(blue, s, 1.6, [
      [12, -1, -6],
      [21, 9, -1],
      [36, 11, 0],
      [49, 8, 5],
    ]);
    brush(paint('ffebce'), s, 2.3, [
      [11, -5, -5],
      [18, 1, -6],
      [25, 4, -7],
      [34, 4, -6],
      [42, 3, -3],
      [48, 5, 5],
    ]);
    const irisStart = f.vertexCount;
    for (const [radius, mat, lift, dx, dy] of [
      [7.5, outline, 2.8, 0, 0],
      [6.2, paint('98603b'), 3.2, 0, 0],
      [5.1, paint('efac59'), 3.6, 0, -1],
      [3.7, outline, 4, 0, 1.1],
      [1.62, paint('fffaef', 0.4), 4.5, -s * 3, 2.1],
    ] as const) {
      const disc: Curve = Array.from({ length: 15 }, (_, i) => {
        const a = (Math.PI * i) / 14,
          x = 28 + dx - radius * Math.cos(a),
          h = radius * Math.sin(a);
        const cy = -1 + dy;
        return [x, Math.min(4.1, cy + h), Math.max(-6.3, cy - h)];
      });
      brush(mat, s, lift, disc);
    }
    regions?.irises.push([irisStart, f.vertexCount]);
    brush(outline, s, 4.7, [
      [10, -6, -7],
      [17, 3, -0.3],
      [26, 7, 3.65],
      [35, 8.1, 4],
      [44, 7, 2],
      [55, 10, 10],
    ]);
    brush(outline, s, 3.1, [
      [10, -5.7, -6],
      [19, -6, -6.55],
      [28, -6.5, -7.2],
      [37, -5, -6.5],
      [45, 0, -2],
      [51, 6, 6],
    ]);
    const browStart = f.vertexCount;
    brush(edge, s, 1.8, [
      [10, 17, 11],
      [23, 21, 15],
      [39, 23, 19.6],
      [54, 18, 18],
    ]);
    regions?.eyes.push([eyeStart, browStart]);
    regions?.brows.push([browStart, f.vertexCount]);
    for (let i = 0; i < 3; i++)
      brush(outline, s, 3, [
        [38 + i * 4, -4 + i * 2, -5 + i * 2],
        [43 + i * 4, -8 + i * 2, -8 + i * 2],
      ]);
    for (let i = 0; i < 17; i++) {
      const x = 10 + ((i * 17) % 40),
        y = -11 - ((i * i * 3) % 14);
      brush(red, s, 1, [
        [x - 0.82, y, y],
        [x, y + 0.67, y - 0.74],
        [x + 0.72, y, y],
      ]);
    }
  }
  // Raised bridge and nose tip, with a soft transition to the cheeks.
  const nose = [
    [-33, 7, 2],
    [-30, 12, 10],
    [-25, 12, 17],
    [-20, 8, 14],
    [-8, 4, 5],
    [5, 1, 0.1],
  ];
  const nosePt = (i: number, t: number) =>
    facePoint(t * nose[i][1], nose[i][0] + (i < 3 ? 2 * t * t : 0), 0.07 + nose[i][2] * (1 - t * t) ** 2);
  for (let i = 1; i < nose.length; i++)
    for (let j = -8; j < 8; j++) {
      const first = f.vertexCount;
      const a = j / 8,
        b = (j + 1) / 8;
      f.addQuad(
        nosePt(i - 1, a),
        nosePt(i - 1, b),
        nosePt(i, b),
        nosePt(i, a),
        i === 1 ? red : i === 2 ? paint('ea9277') : peach
      );
      const verts = f._verts;
      for (let p = first * VERTEX_STRIDE; p < verts.length; p += VERTEX_STRIDE) {
        const x = verts[p] / 12,
          y = verts[p + 1];
        const nx = 1.6 * x * (1 - Math.abs(x)),
          ny = y < -25 ? -0.48 : Math.max(0, -y * 0.009);
        const len = Math.hypot(nx, ny, 1);
        verts.set([nx / len, ny / len, 1 / len], p + 3);
      }
    }
  for (const s of [-1, 1])
    brush(edge, s, 6, [
      [5, -30, -30],
      [7, -28, -30],
      [10, -29, -29],
    ]);
  if (regions) {
    // The lips, teeth, mouth interior and tongue share a curved surface.
    // Keep a fixed topology across speech shapes, including the closed pose.
    regions.lips = f.vertexCount;
    const rows = [
      [-0.1, -0.04, paint('d75561')],
      [-0.04, 0.02, outline],
      [0.02, 0.18, paint('ffe3c9')],
      [0.18, 0.65, outline],
      [0.65, 0.9, paint('a84358')],
      [0.9, 1, outline],
      [1, 1.14, paint('ec796d')],
    ] as const;
    for (const [top, bottom, mat] of rows) {
      const curve: Curve = [];
      for (let i = -12; i <= 12; i++) {
        const x = i * 1.65,
          h = Math.sqrt(1 - (i / 12.1) ** 2);
        curve.push([x, -45 - (top - 0.5) * 18 * h, -45 - (bottom - 0.5) * 18 * h]);
      }
      brush(mat, 1, 2.8, curve);
    }
    return f;
  }
  brush(paint('d75561'), 1, 2, [
    [-16, -47, -47],
    [-10, -43, -49],
    [-5, -42, -48],
    [0, -44, -48],
    [5, -42, -48],
    [11, -44, -48],
    [18, -47, -47],
  ]);
  brush(paint('f6877b'), 1, 2.4, [
    [-14, -47, -47],
    [-7, -48, -54],
    [0, -48, -56],
    [9, -48, -54],
    [17, -47, -47],
  ]);
  brush(outline, 1, 3.1, [
    [-16, -47, -47],
    [-6, -46, -49],
    [2, -47, -50],
    [9, -46, -48],
    [18, -47, -47],
  ]);
  brush(paint('ffe2bb'), 1, 3.4, [
    [-6, -47, -49],
    [1, -47, -49],
    [6, -46, -48],
  ]);
  return f;
}

// Sweep an elliptical lock along a cubic centreline. Controls include local
// thickness so tips curl away from the skull in all three dimensions.
type Knot = [number, number, number, number];
function lock(m: Figure, mat: MeshBuildOpts, path: Knot[], shine = true) {
  const curve: Knot[] = [];
  for (let i = 1; i < path.length; i++) {
    const a = path[Math.max(0, i - 2)],
      b = path[i - 1],
      c = path[i],
      d = path[Math.min(i + 1, path.length - 1)];
    for (let step = 0; step < 6; step++) {
      const t = step / 6;
      curve.push(
        b.map(
          (v, k) =>
            v + 0.5 * t * (c[k] - a[k] + t * (2 * a[k] - 5 * v + 4 * c[k] - d[k] + t * (3 * (v - c[k]) + d[k] - a[k])))
        ) as Knot
      );
    }
  }
  curve.push(path.at(-1)!);
  const rings = curve.map(([x, y, z, r], i) => {
    const before = curve[Math.max(0, i - 1)],
      after = curve[Math.min(curve.length - 1, i + 1)];
    const dx = after[0] - before[0],
      dy = after[1] - before[1],
      len = Math.hypot(dx, dy) || 1;
    return Array.from({ length: 16 }, (_, k) => {
      const a = (k * Math.PI) / 8,
        w = Math.sin(a) * Math.max(0.3, r);
      return point([x + (w * dy) / len, y - (w * dx) / len, z + Math.cos(a) * r * 0.8]);
    });
  });
  m.surface(mat, rings.toReversed());
  for (const [col, k, r] of [
    [deep, 13, 1],
    [navy, 2, 0.88],
    [glint, 15, 1],
  ] as const) {
    if (col === glint && !shine) continue;
    const start = col === glint ? Math.floor(rings.length * 0.33) : 2;
    const end = col === glint ? Math.floor(rings.length * 0.7) : rings.length - 2;
    m.line(col, r, ...rings.slice(start, end).map((row) => row[k]));
  }
}

export function echoHead(hairOnly = false) {
  const m = new Figure();
  if (!hairOnly) {
    const turned = new Sculpt().merge(drawFace(), { rot: [0, -0.57, 0] });
    m.merge(turned, { pos: point([414, 123, 11]), rot: [0, 0, 0.49] });
  }
  // Indigo undercut and the turned-out ends at the nape.
  m.shape(deep, [
    [21, 406, 447, 27, -17],
    [39, 362, 477, 62, -18],
    [91, 328, 508, 78, -26],
    [161, 327, 527, 71, -37],
    [215, 351, 513, 57, -35],
    [248, 377, 458, 36, -36],
  ]);
  for (let i = 0; i < 10; i++) {
    const t = i * 0.34 - 0.1;
    const x = 426 + Math.cos(t) * 86,
      z = -27 - 69 * Math.sin(t);
    const sign = i < 5 ? 1 : -1;
    lock(
      m,
      [navy, blue, deep][i % 3],
      [
        [420, 29, -17, 4],
        [x, 102, z, 27],
        [x + sign * 7, 163, z, 22],
        [x - sign * 6, 218, z - 1, 16],
        [x + sign * 21, 224 + Math.sin(i * 2) * 19, z, 1],
      ],
      false
    );
  }
  lock(m, navy, [
    [393, 57, 14, 13],
    [333, 107, 16, 18],
    [325, 166, 27, 16],
    [343, 201, 28, 10],
    [327, 246, 27, 0.45],
  ]);
  lock(m, blue, [
    [349, 122, 12, 6],
    [335, 165, 11, 14],
    [368, 225, 19, 21],
    [377, 254, 30, 13],
    [362, 274, 30, 0.6],
  ]);
  lock(m, navy, [
    [459, 41, 0, 7],
    [505, 80, 8, 18],
    [515, 152, 14, 25],
    [538, 173, 20, 10],
    [563, 165, 25, 0.45],
  ]);
  lock(m, blue, [
    [480, 77, 26, 7],
    [529, 128, 27, 17],
    [536, 165, 23, 15],
    [515, 205, 21, 17],
    [535, 218, 19, 0.4],
  ]);
  lock(m, navy, [
    [484, 92, 40, 4],
    [506, 149, 37, 26],
    [485, 181, 33, 19],
    [489, 221, 38, 12],
    [462, 227, 41, 0.5],
  ]);
  lock(m, navy, [
    [383, 47, 19, 8],
    [353, 70, 24, 24],
    [340, 103, 21, 23],
    [335, 149, 10, 17],
    [353, 210, 18, 0.8],
  ]);
  // Temple pieces, side part, and a short loose fringe.
  lock(m, blue, [
    [386, 49, 51, 4],
    [342, 88, 47, 10],
    [330, 131, 41, 11],
    [348, 177, 38, 5],
    [333, 210, 45, 0.4],
  ]);
  lock(m, bright, [
    [364, 48, 57, 5],
    [350, 96, 68, 13],
    [360, 132, 67, 9],
    [381, 145, 65, 0.3],
  ]);
  lock(m, blue, [
    [354, 49, 49, 6],
    [361, 89, 78, 9],
    [381, 127, 73, 0.45],
  ]);
  lock(m, blue, [
    [370, 53, 54, 5],
    [390, 79, 74, 15],
    [428, 101, 81, 0.5],
  ]);
  lock(m, bright, [
    [358, 52, 45, 11],
    [390, 52, 59, 19],
    [426, 85, 78, 14],
    [449, 126, 82, 0.35],
  ]);
  lock(m, blue, [
    [389, 44, 48, 12],
    [426, 57, 69, 21],
    [449, 113, 89, 16],
    [472, 174, 93, 19],
    [462, 217, 75, 11],
    [485, 229, 63, 0.4],
  ]);
  lock(m, navy, [
    [428, 33, 39, 7],
    [473, 108, 49, 20],
    [485, 154, 61, 15],
    [478, 181, 69, 8],
    [499, 193, 68, 0.4],
  ]);
  lock(m, blue, [
    [392, 43, 14, 8],
    [455, 46, 27, 28],
    [501, 104, 41, 19],
    [536, 121, 42, 0.6],
  ]);
  lock(m, navy, [
    [480, 111, 29, 6],
    [511, 143, 72, 14],
    [521, 160, 61, 11],
    [511, 201, 52, 7],
    [529, 211, 58, 0.5],
  ]);
  lock(m, blue, [
    [474, 124, 56, 5],
    [500, 157, 69, 12],
    [507, 174, 75, 11],
    [501, 197, 81, 6],
    [516, 215, 76, 0.3],
  ]);
  lock(m, blue, [
    [347, 160, 33, 6],
    [345, 195, 36, 11],
    [358, 213, 49, 8],
    [351, 245, 48, 3],
    [365, 260, 43, 0.3],
  ]);
  lock(
    m,
    navy,
    [
      [346, 110, 14, 4],
      [315, 151, 32, 5],
      [315, 182, 33, 4],
      [330, 201, 31, 0.3],
    ],
    false
  );
  m.seam(outline, 8, [320, 103, 9], [349, 53, 32], [382, 37, 42], [431, 34, 53], [467, 75, 71], [484, 112, 69]);
  for (let i = 0; i < 3; i++) m.plate(steel, [446 + i * 9, 47 + i * 11, 64 + i * 6], [16, 7, 6], -0.53);
  for (const [z, r, d, mat] of [
    [68, 33, 19, outline],
    [79, 30, 12, dark],
    [86, 26, 7, steel],
    [91, 22, 5, dark],
  ] as const) {
    m.addCylinder(...point([481, 114, z]), r, r, d, 32, {
      ...mat,
      axis: 'z',
      scale: [0.75, 1, 1],
      rot: [0, 0.38, 0.28],
    });
  }
  m.plate(outline, [481, 116, 95], [19, 39, 6], -0.24, 0.21);
  m.plate(steel, [482, 116, 99], [11, 31, 4], -0.24, 0.21);
  m.stud(outline, [484, 125, 103], 4, 2);
  m.stud(outline, [480, 108, 103], 3, 2);
  m.plate(outline, [395, 35, 63], [75, 34, 22], -0.29);
  m.plate(steel, [433, 28, 66], [10, 18, 14], -0.35);
  m.plate(dark, [359, 49, 66], [12, 23, 15], -0.35);
  m.plate(paint('593644'), [395, 33, 74], [62, 24, 11], -0.29);
  m.plate(steel, [395, 32, 81], [53, 15, 3], -0.29);
  m.plate(red, [394, 30, 83], [36, 4, 2], -0.29);
  m.plate(outline, [335, 75, 34], [17, 53, 15], 0.65, -0.4);
  m.plate(steel, [330, 75, 43], [9, 41, 9], 0.65, -0.42);
  if (hairOnly) {
    // The actor is seen in reverse angles, including the hidden ear.
    lock(m, navy, [
      [387, 45, 34, 8],
      [342, 64, 34, 17],
      [323, 102, 31, 18],
      [322, 144, 25, 10],
      [340, 167, 17, 0.5],
    ]);
    m.oval(deep, point([335, 103, 23]), 24, 38, 25);
    m.oval(steel, point([318, 105, 27]), 12, 28, 18);
    return m;
  }
  m.oval(paint('c75352'), point([397, 189, 81]), 5, 5, 6);
  m.seam(outline, 2.55, [397, 188, 79], [389, 227, 104]);
  m.seam(paint('dfdbcc'), 1.85, [397, 188, 81], [389, 227, 106]);
  return m;
}
