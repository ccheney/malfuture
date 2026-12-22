import { Growth, sides, turn } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import type { Workshop } from '../../environment/workshop.js';
import type { MaterialDef, Vec3Tuple } from '../../models.js';

const dye = (color: Vec3Tuple, emissive = 0): MaterialDef => ({ ...C.shell, color, emissive });
const kelp = dye([0.12, 0.29, 0.28]),
  verdigris = dye([0.19, 0.58, 0.49]),
  jade = dye([0.27, 1, 0.66], 0.71);
const navy = dye([0.15, 0.19, 0.35]),
  cobalt = dye([0.21, 0.36, 0.71]),
  pool = dye([0.16, 0.81, 1], 0.67);
const rust = dye([0.64, 0.25, 0.16]),
  amber = dye([0.99, 0.57, 0.17], 0.59),
  melon = dye([1, 0.32, 0.21], 0.73);
const rose = dye([0.84, 0.22, 0.55], 0.41),
  scarlet = dye([0.54, 0.14, 0.23]),
  moss = dye([0.33, 0.46, 0.19]);
const milk = dye([1, 0.97, 0.75], 0.77);

type Point = [number, number];

// Broad enamel strokes trace the trade symbol on a piece of shell.
// Flat ribbons keep a strong edge at the overhead camera angle.
function trace(m: Growth, z: number, points: Point[], r: number, mat: MaterialDef) {
  const edge = (i: number, side: number): Vec3Tuple => {
    const [x, y] = points[i],
      a = points[Math.max(0, i - 1)],
      b = points[Math.min(i + 1, points.length - 1)];
    const dx = b[0] - a[0],
      dy = b[1] - a[1];
    const d = (side * r) / Math.hypot(dx, dy);
    return [x - dy * d, y + dx * d, z];
  };
  for (let i = 1; i < points.length; i++) {
    m.addQuad(edge(i - 1, -1), edge(i, -1), edge(i, 1), edge(i - 1, 1), mat, [0, 0, 1]);
  }
}

function seal(m: Growth, x: number, y: number, z: number, r: number, mat: MaterialDef, aspect = 1, n = 10) {
  m.addPrism(x, y, z, n, r, r, 0.055, { ...mat, axis: 'z', aspectZ: aspect, capBottom: false });
}

// Circumferential light wells sit on the actual facet plane. The small
// outer lip carries the roof, catching light even on the back streets.
function gallery(
  m: Growth,
  x: number,
  y: number,
  z: number,
  rx: number,
  rz: number,
  h: number,
  rows: number,
  skin: MaterialDef,
  light: MaterialDef,
  n = 8,
  taper = 1
) {
  const at = (i: number, f: number, k = 1): Vec3Tuple => {
    const a = (turn * (i - 0.5)) / n;
    const s = (1 + (taper - 1) * f) * k;
    return [x + Math.sin(a) * rx * s, y + h * f, z + Math.cos(a) * rz * s];
  };
  for (let i = 0; i < n; i++) {
    m.addQuad(at(i, 0), at(i + 1, 0), at(i + 1, 1), at(i, 1), skin);
    m.addQuad(at(i, 0.91), at(i + 1, 0.91), at(i + 1, 1, 1.07), at(i, 1, 1.07), i % 3 ? C.plate : C.horn);
    m.addTriangle([x, y + h + 0.18, z], at(i, 1, 1.07), at(i + 1, 1, 1.07), null, null, null, C.ridge);
    if (y > 0) m.addTriangle([x, y, z], at(i + 1, 0), at(i, 0), null, null, null, C.seam);
    for (let j = 0; j < rows; j++) {
      const point = (u: number, f: number): Vec3Tuple => {
        const v = ((j + f) * 0.91) / rows;
        const a = at(i, v, 1.018),
          b = at(i + 1, v, 1.018);
        return [a[0] + (b[0] - a[0]) * u, a[1], a[2] + (b[2] - a[2]) * u];
      };
      const k = i * 3 + j * 7;
      const w = k % 3 ? 0.1 : 0.26;
      m.addQuad(
        point(w, 0.26),
        point(1 - w, 0.26),
        point(0.81 - w * 0.5, 0.69),
        point(0.19 + w * 0.5, 0.69),
        k % 7 === 1 ? C.seam : k % 5 === 1 ? C.fang : light
      );
    }
  }
}

function skyline(build: (m: Growth) => void) {
  return (w: Workshop) => {
    const m = new Growth();
    build(m);
    w.merge(m);
  };
}

// The lookouts keep both approaches in sight. Even from behind, the
// amber iris in the open crown can be seen above the old watch wards.
function lookout(m: Growth) {
  gallery(m, 0, -0.21, 0, 5.71, 5.22, 5.35, 3, kelp, amber, 10, 0.85);
  gallery(m, 0, 5.04, 0, 4.29, 3.93, 8.74, 5, navy, jade, 10, 0.79);
  m.sac(0, 13.84, 0, 5.61, 1.28, 4.05, kelp, verdigris, 8);
  for (const s of sides) {
    for (const t of sides) {
      m.stem(
        [
          [s * 4.83, -0.24, t * 4.17, 1.11],
          [s * 4.21, 5.24, t * 3.11, 0.71],
          [s * 3.18, 10.71, t * 2.73, 0.53],
          [s * 4.69, 14.29, t * 1.78, 0.56],
          [s * 6.22, 19.96, t * 0.66, 0.61],
          [s * 5.52, 24.52, t * 0.47, 0.32],
          [s * 4.19, 27.24, 0, 0],
        ],
        [C.root, C.horn, C.bone, C.bone, C.ivory, milk],
        5
      );
      m.scale(s * 4.41, 0.11, t * 3.21, s * (t === 1 ? 0.78 : 2.36), 1.51, 4.9, 1.28, kelp, verdigris);
      m.stem(
        [
          [s * 5.12, 1.19, t * 4.86, 0.19],
          [s * 4.36, 5.35, t * 3.75, 0.15],
          [s * 3.33, 10.48, t * 3.24, 0.12],
          [s * 4.71, 14.33, t * 2.27, 0.088],
        ],
        jade
      );
    }
    m.stem(
      [
        [-6.19, 19.8, 0, 0.51],
        [-3.54, 19.8 + s * 2.85, 0, 0.41],
        [0, 19.8 + s * 3.73, 0, 0.59],
        [3.54, 19.8 + s * 2.85, 0, 0.41],
        [6.19, 19.8, 0, 0.51],
      ],
      C.horn,
      5
    );
    const eye = new Growth();
    seal(eye, 0, 19.8, 0, 5.38, C.throat, 0.59, 12);
    seal(eye, 0, 19.8, 0.08, 4.91, C.gold, 0.54, 12);
    seal(eye, 0, 19.8, 0.16, 1.29, C.throat, 1.86, 8);
    seal(eye, -0.68, 20.72, 0.24, 0.54, milk);
    for (let i = -1; i <= 1; i++)
      eye.thorn(i * 1.63, 22.82 - 0.32 * i * i, 0, 0.41, i * 0.67, 2.69 - 0.62 * i * i, 0, C.fang);
    m.merge(eye, 0, 0, s * 0.33, 0, s === 1 ? 0 : Math.PI);
  }
  m.rib(4.79, 1.83, 0, 3.68, 0.27);
}

// The silk market's two pairs of pleated wings serve as its sign. Each
// panel has a dark root, a luminous rim and a pale spar on the reverse.
function silkMarket(m: Growth) {
  gallery(m, 0, -0.19, 0, 5.82, 4.29, 4.21, 2, navy, pool, 9, 0.85);
  gallery(m, 0, 3.98, 0, 3.92, 3.89, 7.16, 4, cobalt, rose, 8, 0.69);
  gallery(m, 0, 11.1, 0, 2.72, 2.7, 5.88, 3, navy, pool, 7, 0.64);
  m.sac(0, 18.67, 0, 1.46, 5.68, 1.41, C.plate, C.ridge, 8);
  for (const s of sides) {
    for (const t of sides) {
      m.stem(
        [
          [s * 5.52, -0.14, t * 4.89, 0.94],
          [s * 4.47, 3.31, t * 3.16, 0.57],
          [s * 3.39, 8.25, t * 2.43, 0.44],
          [s * 4.57, 12.25, t * 2.04, 0],
        ],
        [C.horn, C.ivory, C.bone],
        5
      );
    }
    const root: Vec3Tuple = [s * 0.56, 18.54, 0];
    const tip: Vec3Tuple[] = [
      [s * 1.21, 20.44, 0.15],
      [s * 3.32, 23.54, 0.48],
      [s * 6.77, 25.96, -0.82],
      [s * 6.42, 22.21, -1.61],
      [s * 5.58, 19.55, -0.72],
      [s * 2.88, 18.31, 0.16],
      [s * 5.71, 16.13, 1.11],
      [s * 4.93, 13.19, 1.43],
      [s * 2.74, 14.08, 0.76],
      [s * 1.08, 16.34, 0.12],
    ];
    for (let i = 0; i < tip.length; i++) {
      const a = tip[i],
        b = tip[i + 1];
      if (b) {
        const seam = (v: Vec3Tuple): Vec3Tuple => [v[0] * 0.71, root[1] * 0.35 + v[1] * 0.65, v[2] * 0.7 + 0.61];
        for (const t of sides) {
          m.addTriangle(root, seam(a), seam(b), null, null, null, i % 2 ? navy : cobalt, [0, 0, t]);
          m.addQuad(seam(a), a, b, seam(b), i === 6 || i === 2 ? milk : i % 3 ? pool : C.pink, [0, 0, t]);
        }
        m.stem(
          [
            [...a, 0.15],
            [...b, 0.13],
          ],
          C.bone
        );
      }
      m.stem(
        [
          [...root, 0.18],
          [...a, 0.069],
        ],
        C.shell
      );
    }
    m.hook(s * 0.33, 22.84, 0, s * 1.42, 0.19, 4.43, 1.63, C.ivory, pool);
  }
  m.gem(0, 16.05, 1.51, 0.71, 6.22, C.iris, C.orchid, C.pink);
  m.rib(4.05, 2.31, 0, 3.61, 0.32);
}

// A climbing concourse winds around the great listening shell. Its coil
// doubles as a two-sided route marker high above the station entrance.
function conch(m: Growth) {
  gallery(m, -0.61, -0.17, 0, 3.42, 3.47, 7.18, 4, scarlet, amber, 8, 0.84);
  gallery(m, 0.48, 6.81, 0, 3.03, 2.65, 4.21, 2, rust, C.fang, 7, 0.8);
  const rail: [number, number, number, number][] = [];
  for (let i = 0; i < 18; i++) {
    const a = (i * turn) / 11;
    const x = 3.47 * Math.sin(a),
      z = 3.1 * Math.cos(a);
    rail.push([x, 0.46 + i * 0.58, z, 0.15]);
    m.addPrism(x, 0.49 + i * 0.58, z, 5, 0.87, 0.52, 0.56, { ...C.horn, aspectZ: 0.81, capBottom: false });
    m.thorn(x, 0.44 + i * 0.58, z, 0.16, 0, -0.58, 0, melon);
  }
  m.stem(rail, C.fang);
  for (const s of sides)
    m.stem(
      [
        [s * 2.66, 8.21, -2.34, 0.32],
        [s * 3.81, 12.45, -2.21, 0.41],
        [s * 3.05, 16.13, -1.76, 0.23],
        [0, 17.78, -1.27, 0.11],
      ],
      C.horn
    );
  m.sac(0, 13.38, -0.21, 4.32, 4.31, 2.96, C.root, rust, 12);
  for (const s of sides) {
    const face = new Growth();
    seal(face, 0, 13.7, 3.02, 4.02, C.throat, 1, 16);
    const coil: Point[] = [];
    for (let j = 0; j <= 41; j++) {
      const a = j * 0.32,
        r = 3.61 - j * 0.084;
      coil.push([Math.cos(a) * r, 13.7 + Math.sin(a) * r]);
    }
    trace(face, 3.09, coil, 0.43, s > 0 ? amber : C.fang);
    m.merge(face, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
  for (let i = 0; i < 7; i++) {
    const a = (i * Math.PI) / 6;
    m.thorn(
      Math.cos(a) * 3.78,
      13.72 + 3.69 * Math.sin(a),
      0,
      0.53,
      Math.cos(a) * 0.63,
      Math.sin(a) * 2.24,
      0,
      C.ivory
    );
  }
}

// The warm baths are wedged into a shelf of giant bracket fungi.
// Three steam strokes and a bowl of water shine below the upper gills.
function baths(m: Growth) {
  gallery(m, 0, -0.14, -0.19, 3.44, 3.21, 6.27, 3, kelp, jade, 8, 0.7);
  gallery(m, -0.84, 5.94, -0.52, 2.34, 2.67, 8.27, 4, navy, C.gold, 7, 0.74);
  for (const [x, y, z, r] of [
    [1.42, 6.28, -0.49, 3.02],
    [-1.36, 9.72, -0.94, 2.98],
    [-0.46, 14.3, -0.1, 3.88],
  ]) {
    m.addPrism(x, y, z, 12, r, r * 0.39, 1.23, { ...C.bone, aspectZ: 0.87 });
    m.addPrism(x, y + 0.67, z, 12, r, r, 0.18, { ...pool, aspectZ: 0.87, capBottom: false, capTop: false });
    m.addPrism(x, y + 1.41, z, 12, r * 0.47, r, 1.37, { ...verdigris, aspectZ: 0.87, capBottom: false });
    m.sac(x, y + 2.03, z, r * 0.59, 0.71, r * 0.53, kelp, verdigris, 6);
    for (let i = 0; i < 6; i++) {
      const a = (turn * i) / 6;
      m.stem(
        [
          [x, y - 0.63, z, 0.12],
          [x + r * Math.sin(a), y + 0.59, z + r * Math.cos(a) * 0.87, 0.097],
        ],
        jade
      );
    }
  }
  const sign = new Growth();
  seal(sign, 0, 8.76, 2.76, 2.86, navy);
  trace(
    sign,
    2.86,
    [
      [-2.23, 8.44],
      [-1.48, 7.21],
      [0, 6.97],
      [1.48, 7.21],
      [2.23, 8.44],
    ],
    0.29,
    pool
  );
  for (let j = -1; j <= 1; j++) {
    const x = j * 1.18;
    trace(
      sign,
      2.88,
      [
        [x, 8.61],
        [x - 0.24, 9.26],
        [x + 0.21, 9.95],
        [x, 10.6],
      ],
      0.19,
      milk
    );
  }

  for (const s of sides) m.merge(sign, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  m.rib(2.81, 1.55, 0, 3.58, 0.28);
  for (const s of sides) {
    m.stem(
      [
        [s * 2.25, 4.15, 1.42, 0.28],
        [s * 1.93, 6.72, 2.74, 0.19],
        [s * 1.68, 10.46, 2.48, 0.164],
      ],
      C.bone
    );
    m.gem(-0.46 + s * 1.61, 15.41, -0.17, 0.29, 0.81, moss, C.acid, C.lime);
  }
}

// Vitrix current runs down a split red carapace. The feed forms a broad
// lightning bolt spanning six floors, with its return on the opposite wall.
function relay(m: Growth) {
  gallery(m, 0, -0.18, 0, 4.21, 3.42, 4.41, 2, C.shell, C.gold, 8, 0.78);
  for (let i = -1; i <= 1; i++) {
    const x = i * 2.36,
      z = i === 0 ? -0.31 : 0.26,
      h = 15.6 - i * 2.43 - i * i * 1.73;
    gallery(m, x, 3.32, z, 1.88, 2.39, h - 3.32, 5, i === 0 ? scarlet : C.shell, melon, 6, 0.83);
    m.gem(x, h - 0.64, z, 1.51, i === 0 ? 6.71 : 4.24, C.root, scarlet, melon, 0.74, -0.33);
    for (const s of sides) {
      m.stem(
        [
          [x - 1.42, 3.79, z + s * 1.34, 0.25],
          [x - 1.21, h - 0.54, z + s * 1.04, 0.12],
          [x + 0.24, h + 2.92, z + s * 0.72, 0],
        ],
        [rust, amber]
      );
    }
  }
  for (const s of sides) {
    for (const t of sides) {
      m.stem(
        [
          [s * 2.91, -0.17, t * 2.28, 0.73],
          [s * 3.61, 4.11, t * 2.04, 0.49],
          [s * 3.78, 8.01, t * 1.55, 0.28],
          [s * 3.47, 11.4, t * 1.11, 0],
        ],
        [C.horn, rust, C.bone],
        5
      );
      m.thorn(s * 3.63, 4.09, t * 2.04, 0.35, s * 0.51, 2.41, t * 0.25, melon);
    }
    const face = new Growth();
    face.scale(0, 3.34, 1.61, 0, 2.51, 11.58, 1.47, C.seam, C.throat);
    const bolt: Vec3Tuple[] = [
      [0.34, 15.34, 3.25],
      [2.1, 15.34, 3.25],
      [-0.23, 10.46, 3.25],
      [2.28, 10.46, 3.25],
      [-1.84, 4.18, 3.25],
      [-0.11, 9.1, 3.25],
      [-2.32, 9.1, 3.25],
    ];
    const [a, b, c, d, e, f, g] = bolt;
    face.addQuad(a, b, c, g, C.gold, [0, 0, 1]);
    face.addQuad(g, c, d, f, amber, [0, 0, 1]);
    face.addTriangle(d, e, f, null, null, null, milk, [0, 0, 1]);
    m.merge(face, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
  m.cluster(-1.13, 3.12, 1.81);
}

// Two blue catchment flasks feed the upper glass ampoule. Bone gutters
// rise clear of the drop. Two white waves mark the water exchange.
function cistern(m: Growth) {
  gallery(m, 0, -0.18, 0, 3.72, 3.45, 4.18, 2, navy, pool, 9, 0.83);
  gallery(m, 0, 3.79, -0.53, 2.68, 2.07, 5.38, 3, kelp, C.fang, 7, 0.94);
  m.rim(0, 9.18, -0.43, 3.12, 0.52, 0.61, C.ivory, 10, 2.56, C.shell);
  m.sac(0, 11.64, -0.31, 2.29, 2.56, 2.28, cobalt, pool, 10);
  m.addPrism(0, 15.19, -0.31, 10, 0, 1.92, 4.92, { ...pool, capBottom: false, topOffsetX: 0.29 });
  m.gem(-0.72, 11.43, 1.65, 0.42, 2.31, pool, milk, C.gleam, 0.32, -0.56);
  for (const s of sides) {
    const x = s * 3.34;
    m.stem(
      [
        [x, 0, 0, 1.01],
        [x, 6.43, 0, 0.81],
        [x * 1.12, 11.53, 0, 0.52],
        [x * 0.84, 14.71, 0, 0.37],
        [x * 0.31, 16.21, 0, 0],
      ],
      [C.plate, C.horn, C.bone, C.ivory],
      6
    );
    m.sac(x * 0.93, 5.64, 0.73, 1.32, 3.26, 1.52, navy, cobalt, 8);
    m.stem(
      [
        [x, 1.81, 1.24, 0.16],
        [x * 0.96, 5.57, 2.27, 0.15],
        [x * 1.11, 11.48, 0.63, 0.13],
        [x * 0.84, 14.72, 0.41, 0.087],
      ],
      pool
    );
    m.rim(x * 0.93, 5.93, 0.73, 1.37, 0.21, 0.31, C.ivory, 8, 1.56, C.bone);
    m.rim(x * 0.93, 5.61, 0.73, 1.37, 0.19, 0.13, pool, 8, 1.56);
    const panel = new Growth();
    panel.addPrism(0, 6.16, 1.59, 8, 2.47, 2.57, 4.27, { ...navy, aspectZ: 0.42 });
    for (const y of [5.6, 6.97])
      trace(
        panel,
        2.77,
        [
          [-2.12, y],
          [-1.06, y + 0.35],
          [0, y - 0.16],
          [1.06, y + 0.35],
          [2.12, y],
        ],
        0.25,
        milk
      );
    m.merge(panel, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
}

// Deep cells in the honey bank run all the way through the block. One
// honey drop over the centre vault identifies it from either approach.
function honeyBank(m: Growth) {
  gallery(m, 0, -0.13, 0, 3.83, 3.26, 2.78, 1, scarlet, C.gold, 8, 0.89);
  for (let i = -1; i <= 1; i++) {
    for (let j = 0; j < 3; j++) {
      const x = i * 2.28,
        y = 3.09 + 2.61 * j + (i === 0 ? 1.31 : 0);
      m.addPrism(x, y, 0, 6, 1.57, 1.57, 5.46, { ...rust, axis: 'z' });
      for (const s of sides) {
        m.addPrism(x, y, 2.76 * s, 6, 1.33, 1.33, 0.13, {
          ...C.throat,
          axis: 'z',
          capTop: s === 1,
          capBottom: s === -1,
        });
        if (i || j !== 1)
          m.addPrism(x, y, 2.85 * s, 6, 0.96, 0.96, 0.12, {
            ...(i * j === 1 ? C.fang : amber),
            axis: 'z',
            capTop: s === 1,
            capBottom: s === -1,
          });
      }
    }
    m.thorn(i * 2.28, i ? 9.37 : 10.34, 0, 0.79, i * 0.38, 1.88 - i * i * 0.51, -0.29, C.bone);
  }
  for (const s of sides) {
    for (const t of sides)
      m.stem(
        [
          [s * 3.11, 0.19, t * 1.76, 0.43],
          [s * 3.64, 3.09, t * 1.76, 0.34],
          [s * 3.67, 8.33, t * 1.76, 0.26],
          [s * 2.27, 9.83, t * 1.76, 0.16],
        ],
        C.horn
      );
    const sigil = new Growth();
    seal(sigil, 0, 6.91, 2.99, 2.36, C.throat, 1.23, 6);
    seal(sigil, 0, 6.39, 3.12, 1.41, C.gold);
    sigil.addTriangle([-1.21, 7.11, 3.15], [1.21, 7.11, 3.15], [0, 9.24, 3.15], null, null, null, C.gold);
    seal(sigil, -0.55, 6.82, 3.24, 0.33, milk, 1.33, 6);
    m.merge(sigil, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
}

// The rooftop herb beds reach out past the rooms like overlapping leaves.
// A pair of full-height cotyledons sprouts from the front threshold.
function herbarium(m: Growth) {
  gallery(m, 0, -0.21, 0, 3.21, 2.92, 7.23, 4, kelp, jade, 8, 0.78);
  gallery(m, -0.44, 6.88, -0.29, 2.34, 2.19, 3.23, 2, moss, C.gold, 7, 0.76);
  for (let i = 0; i < 4; i++) {
    const y = 2.34 + i * 2.49;
    const r = 3.62 - i * 0.24;
    m.addPrism(0, y, -0.04, 8, r, r * 0.69, 0.74, { ...verdigris, aspectZ: 0.8 });
    m.addPrism(0, y + 0.45, -0.04, 8, r * 0.99, r, 0.16, { ...C.lime, aspectZ: 0.8, capBottom: false });
    for (const s of sides) {
      m.hook(s * (r - 0.74), y + 0.16, -0.19, s * 1.57, 0.41, 1.64, 0.86, moss, C.acid);
      m.scale(s * (r - 1.74), y - 0.81, -1.59, s * 2.57, 1.11, 1.52, 1.06, kelp, verdigris);
    }
  }
  for (let i = -2; i <= 2; i++) {
    m.gem(i * 0.69, 10, -0.39, 0.64, 3.74 - i * i * 0.35, moss, C.acid, C.lime, i * 0.37, -0.35);
  }
  const sign = new Growth();
  seal(sign, 0, 6.46, 2.99, 2.57, C.seam, 1.31);
  trace(
    sign,
    3.12,
    [
      [0, 4.06],
      [0, 8.15],
    ],
    0.21,
    C.lime
  );
  for (const s of sides) {
    const y = s < 0 ? 5.33 : 6.58;
    sign.addQuad(
      [0, y, 3.19],
      [s * 1.43, y + 0.17, 3.19],
      [s * 1.99, y + 1.77, 3.19],
      [s * 0.51, y + 1.36, 3.19],
      jade,
      [0, 0, 1]
    );
  }
  for (const s of sides) m.merge(sign, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
}

// A communal kitchen. The handle of the spoon projects beyond the
// curve of the pot and three flues run up the far side of the shell.
function kitchen(m: Growth) {
  gallery(m, 0, -0.15, 0, 2.42, 2.05, 3.67, 2, scarlet, C.gold, 8, 0.76);
  m.sac(0, 4.33, -0.21, 2.74, 2.36, 2.41, rust, scarlet, 10);
  m.rim(0, 5.96, -0.2, 2.65, 0.69, 0.54, amber, 10, 2.34, C.horn);
  m.addPrism(0, 6.35, -0.19, 10, 0.89, 2.32, 0.77, { ...C.bone, aspectZ: 0.89 });
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.06,
      h = 2.73 - i * 0.64;
    m.addPrism(x, 5.39 + h * 0.5, -1.01, 6, 0.31, 0.54, h, { ...C.plate, capBottom: false });
    m.rim(x, 5.39 + h, -1.01, 0.46, 0.22, 0.32, melon, 6);
    m.thorn(x, 5.39 + h, -1.01, 0.15, 0.23, 0.83, -0.34, C.fang);
  }
  for (const s of sides) {
    m.stem(
      [
        [s * 1.47, -0.15, 1.47, 0.57],
        [s * 1.91, 2.78, 1.24, 0.25],
        [s * 2.39, 5.76, 0.72, 0.17],
      ],
      C.horn,
      5
    );
    m.hook(s * 1.84, 2.94, 0.98, s * 1.71, 0.43, 2.08, 0.41, C.plate, C.bone);
    const dish = new Growth();
    seal(dish, 0, 4.21, 2.29, 2.08, C.throat);
    dish.addQuad([-0.98, 2.91, 2.42], [0.98, 2.91, 2.42], [1.73, 4.12, 2.42], [-1.73, 4.12, 2.42], melon);
    trace(
      dish,
      2.44,
      [
        [-1.71, 4.12],
        [1.71, 4.12],
      ],
      0.17,
      C.fang
    );
    trace(
      dish,
      2.48,
      [
        [-0.74, 4.04],
        [0.64, 5.76],
      ],
      0.17,
      milk
    );
    seal(dish, 0.81, 5.86, 2.51, 0.51, milk, 1.24, 8);
    m.merge(dish, 0, 0, 0, 0, s === 1 ? 0 : Math.PI);
  }
}

// The weaver's knot can be seen through the gap between the bobbins.
// Rain silk crosses the whole lozenge, leaving the corners open.
function weaver(m: Growth) {
  gallery(m, 0, -0.11, 0, 2.58, 2.43, 2.92, 2, navy, C.pink, 8, 0.84);
  for (const s of sides) {
    const x = s * 1.44;
    gallery(m, x, 2.61, -0.5, 1.16, 1.72, 5.2, 4, kelp, jade, 6, 0.65);
    m.stem(
      [
        [s * 2.19, 0.02, 0.83, 0.54],
        [s * 2.39, 2.91, 1.34, 0.31],
        [s * 2.27, 5.74, 1.43, 0.21],
        [s * 1.81, 8.81, 1.27, 0.32],
        [s * 2.53, 10.61, 0.82, 0],
      ],
      [C.horn, C.plate, C.bone, C.ivory],
      5
    );
    m.sac(x, 7.91, -0.61, 1.28, 1.04, 1.42, verdigris, C.bone, 6);
    m.gem(x, 8.13, -0.62, 0.61, 1.78, C.iris, C.orchid, C.pink);
    for (const z of [1.81, -2.39]) {
      m.stem(
        [
          [x, 7.69, -0.42, 0.17],
          [s * 1.86, 8.66, z * 0.71, 0.15],
          [0, 9.27, z, 0.093],
        ],
        C.bone
      );
      m.stem(
        [
          [s * 2.31, 5.67, z, 0.13],
          [x, 5.67, -0.52, 0.19],
        ],
        C.horn
      );
    }
    m.rim(x, 7.39, -0.6, 1.24, 0.21, 0.29, C.iris, 8, 1.39, C.orchid);
    const span = new Growth();
    const rim: Point[] = [
      [0, 9.27],
      [2.34, 5.67],
      [0, 2.22],
      [-2.34, 5.67],
      [0, 9.27],
    ];
    trace(span, 1.49, rim, 0.16, C.fang);
    trace(
      span,
      1.51,
      [
        [0, 9.27],
        [0, 2.22],
      ],
      0.11,
      jade
    );
    trace(
      span,
      1.53,
      [
        [-2.34, 5.67],
        [2.34, 5.67],
      ],
      0.11,
      jade
    );
    trace(
      span,
      1.58,
      [
        [0, 7.59],
        [1.39, 5.67],
        [0, 3.77],
        [-1.39, 5.67],
        [0, 7.59],
      ],
      0.23,
      C.pink
    );
    seal(span, 0, 5.67, 1.69, 0.44, milk, 1.28, 6);
    m.merge(span, 0, 0, s > 0 ? 0.34 : -0.94, 0, s === 1 ? 0 : Math.PI);
  }
}

export const chitinSkyline = {
  crown2: skyline(lookout),
  crown3: skyline(silkMarket),
  tower2: skyline(conch),
  tower3: skyline(baths),
  tower4: skyline(relay),
  tower5: skyline(cistern),
  block2: skyline(honeyBank),
  block3: skyline(herbarium),
  corner2: skyline(kitchen),
  corner3: skyline(weaver),
} as const;
