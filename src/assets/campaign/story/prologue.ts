import {
  Workshop,
  amber,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  install,
  iron,
  light,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../../environment/workshop.js';
import { VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import type { ModelMap } from '../../models.js';

const tide = paint([0.1, 0.36, 0.41]),
  uniform = paint([0.15, 0.24, 0.36]),
  yolk = paint([1, 0.56, 0.035]),
  scarlet = paint([0.88, 0.08, 0.043]),
  skin = paint([0.77, 0.42, 0.25]),
  hair = paint([0.14, 0.078, 0.069]),
  chalk = paint([0.95, 0.96, 0.85]),
  wine = paint([0.46, 0.098, 0.066]),
  enamel = paint([0.06, 0.47, 0.51]);
const sides = [-1, 1],
  tau = Math.PI * 2;

function disc(m: Workshop, x: number, y: number, z: number, r: number, t: number, p: Paint) {
  m.addCylinder(x, y, z, r, r, t, 14, { ...p, axis: 'z' });
}

type Point = [number, number, number];
type Ring = [height: number, width: number, depth: number, forward?: number, side?: number];
const { sin, cos, PI } = Math;
const lapis = paint([0.078, 0.153, 0.254]),
  lacquer = paint([0.043, 0.046, 0.061]),
  bronze = paint([0.55, 0.283, 0.102]),
  gold = paint([0.9, 0.628, 0.284]),
  warmWhite = paint([0.934, 0.891, 0.764]),
  leather = paint([0.213, 0.12, 0.097]),
  blush = paint([0.638, 0.274, 0.184]),
  lip = paint([0.351, 0.125, 0.093]),
  lock = paint([0.229, 0.128, 0.086]),
  lens = paint([0.039, 0.204, 0.249], 0.028, -2, 0.091);

// Indexed surfaces share normals across the sculpt. Outline detection sees
// a continuous cheek or a fold, without tracing every individual triangle.
// Emit separate surfaces for actual seams, for example a boot and its sole.
function surface(
  m: Workshop,
  p: Paint,
  slices: number,
  rows: number,
  sample: (u: number, v: number) => Point,
  closed = true,
  reverse = false
) {
  const width = closed ? slices : slices + 1;
  const vertices: number[] = [],
    indices: number[] = [];
  const color = p.color ?? [1, 1, 1];
  for (let j = 0; j <= rows; j++)
    for (let i = 0; i < width; i++) {
      const u = i / slices,
        v = j / rows;
      const [x, y, z] = sample(u, v);
      vertices.push(
        x,
        y,
        z,
        0,
        0,
        0,
        u,
        v,
        color[0],
        color[1],
        color[2],
        p.emissive ?? 0,
        p.specHatch ?? 0.08,
        p.factionMask ?? 0
      );
    }
  function triangle(a: number, b: number, c: number) {
    const o = a * VERTEX_STRIDE,
      one = b * VERTEX_STRIDE,
      two = c * VERTEX_STRIDE;
    const ax = vertices[one] - vertices[o],
      ay = vertices[one + 1] - vertices[o + 1],
      az = vertices[one + 2] - vertices[o + 2];
    const bx = vertices[two] - vertices[o],
      by = vertices[two + 1] - vertices[o + 1],
      bz = vertices[two + 2] - vertices[o + 2];
    const x = ay * bz - az * by,
      y = az * bx - ax * bz,
      z = ax * by - ay * bx;
    if (x * x + y * y + z * z < 1e-18) return;
    indices.push(a, b, c);
    for (const n of [o, one, two]) {
      vertices[n + 3] += x;
      vertices[n + 4] += y;
      vertices[n + 5] += z;
    }
  }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < slices; i++) {
      const a = j * width + i,
        b = j * width + ((i + 1) % width);
      if (reverse) {
        triangle(a, a + width, b);
        triangle(b, a + width, b + width);
      } else {
        triangle(a, b, a + width);
        triangle(b, b + width, a + width);
      }
    }
  for (let i = 3; i < vertices.length; i += VERTEX_STRIDE) {
    const r = Math.hypot(vertices[i], vertices[i + 1], vertices[i + 2]);
    if (r === 0) vertices[i + 1] = 1;
    else {
      vertices[i] /= r;
      vertices[i + 1] /= r;
      vertices[i + 2] /= r;
    }
  }
  m.merge({ vertices, indices });
}

// Each ring describes an elliptic section. Subdivide between sections with
// short rounded transitions, retaining the exact ends of the profile.
function profile(rings: Ring[]) {
  const curve: Ring[] = [];
  for (let i = 0; i < rings.length; i++) {
    const a = rings[Math.max(0, i - 1)],
      b = rings[i],
      c = rings[Math.min(i + 1, rings.length - 1)];
    const blend = (k: number) => ((a[k] ?? 0) + 6 * (b[k] ?? 0) + (c[k] ?? 0)) / 8;
    const mid = (k: number) => ((b[k] ?? 0) + (c[k] ?? 0)) * 0.5;
    curve.push(i === 0 || i === rings.length - 1 ? b : [blend(0), blend(1), blend(2), blend(3), blend(4)]);
    if (i < rings.length - 1) curve.push([mid(0), mid(1), mid(2), mid(3), mid(4)]);
  }
  return curve;
}
function form(m: Workshop, p: Paint, rings: Ring[], slices = 20, sculpt?: (a: number, v: number, q: Point) => void) {
  const curve = profile(rings);
  surface(m, p, slices, curve.length - 1, (u, v) => {
    const [h, w, d, z = 0, x = 0] = curve[Math.round(v * (curve.length - 1))];
    const a = tau * u;
    const q: Point = [x + w * sin(a), h, z + d * cos(a)];
    sculpt?.(a, v, q);
    return q;
  });
}

function oval(m: Workshop, p: Paint, x: number, y: number, z: number, w: number, h: number, d: number, n = 14) {
  surface(m, p, n, Math.max(5, (n / 2) | 0), (u, v) => {
    const r = sin(PI * v);
    return [x + w * sin(u * tau) * r, y - h * cos(PI * v), z + d * cos(tau * u) * r];
  });
}

// A tapered sweep through the control points of a finger, curl or cord.
// Transport the section's reference axis to avoid rotating the ring at a bend.
type Knot = [number, number, number, number];
function sweep(m: Workshop, p: Paint, knots: Knot[], segments = 9, flatten = 1) {
  const path: Knot[] = [];
  for (let k = 0; k < knots.length; k++) {
    const a = knots[Math.max(0, k - 1)],
      b = knots[k],
      c = knots[Math.min(knots.length - 1, k + 1)];
    const blend = (i: number) => (a[i] + 6 * b[i] + c[i]) / 8;
    const mid = (i: number) => (b[i] + c[i]) * 0.5;
    path.push(k === 0 || k === knots.length - 1 ? b : [blend(0), blend(1), blend(2), blend(3)]);
    if (k < knots.length - 1) path.push([mid(0), mid(1), mid(2), mid(3)]);
  }
  const frames: Point[][] = [];
  let r: Point = [0, 0, 1];
  for (let i = 0; i < path.length; i++) {
    const a = path[Math.max(0, i - 1)],
      b = path[Math.min(path.length - 1, i + 1)];
    const x = b[0] - a[0],
      y = b[1] - a[1],
      z = b[2] - a[2],
      len = Math.hypot(x, y, z) || 1;
    if (i === 0 && Math.abs(z) > len * 0.92) r = [1, 0, 0];
    const dx = y * r[2] - z * r[1],
      dy = z * r[0] - x * r[2],
      dz = x * r[1] - y * r[0];
    const mag = Math.hypot(dx, dy, dz) || 1;
    const b1: Point = [dx / mag, dy / mag, dz / mag];
    r = [(b1[1] * z - b1[2] * y) / len, (b1[2] * x - b1[0] * z) / len, (b1[0] * y - b1[1] * x) / len];
    frames.push([r, b1]);
  }
  surface(m, p, segments, path.length - 1, (u, v) => {
    const i = Math.round(v * (path.length - 1));
    const [x, y, z, w] = path[i],
      [a, b] = frames[i];
    const h = w * cos(u * tau) * flatten,
      l = w * sin(u * tau);
    return [x + h * a[0] + l * b[0], y + h * a[1] + l * b[1], z + h * a[2] + l * b[2]];
  });
}

function hood(m: Workshop, coat: Paint) {
  const lining = coat === yolk ? paint([0.692, 0.261, 0.023]) : wine;
  const bound = coat === yolk ? paint([0.998, 0.716, 0.189]) : paint([1, 0.355, 0.139]);
  // Back, crown and return inside the hood are one surface of revolution
  // with a projecting peak. Drawstrings terminate at the folded collar.
  const arcs = profile([
    [-0.252, 0, 0],
    [-0.239, 0.093, 0.082],
    [-0.207, 0.151, 0.139],
    [-0.152, 0.184, 0.182],
    [-0.092, 0.196, 0.206],
    [-0.029, 0.199, 0.214],
    [0.042, 0.195, 0.202],
    [0.082, 0.181, 0.184],
    [0.107, 0.168, 0.175],
    [0.117, 0.158, 0.166],
    [0.107, 0.149, 0.161],
    [0.058, 0.135, 0.142],
    [0.024, 0, 0],
  ]);
  const layer = (a: number, k: number): Point => {
    const [z, w, h] = arcs[k],
      l = sin(a),
      c = cos(a),
      top = Math.max(c, 0);
    const gathering = Math.max(0, 1 - 2.4 * Math.abs(c + 0.324));
    const ripple = (0.021 * sin(c * 18 + z * 23 + 0.7) + 0.009 * sin(c * 27 - z * 21)) * gathering;
    const r = 1 + ripple * 3.1 + 0.022 * sin(3 * a + 7 * z) + 0.014 * cos(6 * a - 5 * z);
    const visor = 0.114 * top ** 2 * Math.min(1, Math.max(0, (z + 0.03) / 0.139));
    return [l * w * r, 0.184 + h * c + 0.45 * ripple + 0.018 * top * sin(5 * a) * w, z + visor + 0.027 * ripple];
  };
  const draw = (lo: number, hi: number, p: Paint) =>
    surface(m, p, 44, hi - lo, (u, v) => layer(u * tau, lo + Math.round(v * (hi - lo))), true, true);
  draw(0, 15, coat);
  draw(15, 16, lining);
  draw(16, 19, bound);
  draw(19, arcs.length - 1, lining);
  for (const d of sides) {
    const seam: Knot[] = [];
    for (let i = 2; i < 17; i += 2) {
      const [x, y, z] = layer(d * 0.393, i);
      seam.push([x * 1.011, y + 0.002, z, 0.0027]);
    }
    sweep(m, bound, seam, 6);
    const x = d * 0.097;
    disc(m, x, 0.054, 0.121, 0.013, 0.008, bronze);
    sweep(
      m,
      bound,
      [
        [x, 0.055, 0.123, 0.005],
        [x * 1.03, -0.009, 0.144, 0.006],
        [x * 0.883, -0.094, 0.144, 0.005],
      ],
      7
    );
    oval(m, leather, x * 0.88, -0.098, 0.145, 0.008, 0.016, 0.009, 10);
  }
}

function eyes(m: Workshop, side: number, child: boolean) {
  const d = side;
  const x = d * 0.052,
    y = child ? 0.175 : 0.181;
  const arch = child ? 0.0187 : 0.0149;
  const orbit = (a: number) => 0.025 + 0.132 * Math.sqrt(1 - (a / 0.128) ** 2);
  const edge = (f: number, top: boolean): Point => {
    const t = 2 * f - 1;
    const h = Math.sqrt(1 - t * t);
    const a = x + d * t * 0.032;
    return [a, y + t * 0.0025 + (top ? arch : -arch * 0.676) * h, orbit(a)];
  };
  // Almond-shaped eye whites, separate lashes and a dark limbal ring.
  surface(
    m,
    porcelain,
    16,
    5,
    (u, v) => {
      const [a, b, c] = edge(u, true),
        lower = edge(u, false);
      return [a, lower[1] * (1 - v) + b * v, c + 0.006 * sin(PI * v) * sin(PI * u)];
    },
    false,
    d < 0
  );
  // The iris follows the cornea back around the cheek, including in
  // profile. The last, raised glint is the only free-standing catchlight.
  const irisX = x - d * 0.001;
  const irisR = child ? 0.0142 : 0.0117;
  const iris = (p: Paint, r: number, h: number) => {
    surface(m, p, 22, 3, (u, v) => {
      const a = irisX + r * v * sin(tau * u);
      return [a, y + 0.002 + r * v * cos(tau * u), orbit(a) + h - 0.003 * v * v];
    });
  };
  iris(hair, irisR, 0.007);
  iris(lock, irisR * 0.827, 0.0088);
  iris(lacquer, irisR * 0.601, 0.011);
  oval(m, light, irisX - 0.004, y + 0.007, orbit(irisX - 0.004) + 0.011, 0.0036, 0.0036, 0.0016, 9);
  for (const upper of [true, false]) {
    surface(
      m,
      skin,
      16,
      3,
      (u, v) => {
        const [a, b, c] = edge(u, upper);
        return [a, b + (upper ? 1 : -1) * 0.012 * v, c + 0.001 - 0.011 * v * v];
      },
      false,
      d < 0 === upper
    );
  }
  const lid: Knot[] = [];
  for (let i = 0; i < 8; i++) {
    const f = i / 7;
    lid.push([...edge(f, true), 0.0008 + 0.0014 * sin(f * PI)]);
  }
  sweep(m, hair, lid, 6);
  const brow = y + 0.036;
  sweep(
    m,
    hair,
    [
      [d * 0.021, brow, 0.156, 0.0034],
      [d * 0.042, brow + 0.005, 0.151, 0.006],
      [d * 0.063, brow + 0.008, 0.142, 0.0051],
      [d * 0.084, brow + 0.006, 0.126, 0.003],
      [d * 0.097, brow - 0.002, 0.112, 0.001],
    ],
    8,
    0.51
  );
}

function locks(m: Workshop, child: boolean, woman: boolean) {
  // The hairline climbs from the nape over the temple to a side part.
  surface(m, hair, 34, 13, (u, v) => {
    const a = tau * u,
      front = cos(a);
    const bottom = 0.108 + 0.142 * Math.max(0, front) ** 1.8 + 0.009 * sin(a * 7);
    const t = Math.asin((bottom - 0.212) / 0.165);
    const angle = t + (PI / 2 - t) * v;
    const r = cos(angle) * (1 + 0.025 * sin(8 * a + 1.823 * v));
    return [0.15 * r * sin(a), 0.212 + 0.165 * sin(angle), -0.009 + 0.165 * r * front];
  });
  if (child || !woman) {
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.044;
      const z = 0.133 - (0.031 * Math.abs(i)) / 2;
      sweep(
        m,
        i % 2 === 0 ? hair : lock,
        [
          [x * 0.51, 0.338, 0.063, 0.018],
          [x * 0.63 + 0.036, 0.311, z, 0.038],
          [x * 0.91 + 0.02, 0.271, z + 0.016, 0.027],
          [x, 0.252 + 0.008 * sin(i), z + 0.019, 0.014],
          [x - 0.017, 0.224 - 0.008 * cos(7 * i), z + 0.017, 0],
        ],
        9,
        0.66
      );
    }
  } else {
    oval(m, hair, 0, 0.222, -0.164, 0.088, 0.098, 0.084, 18);
    for (let j = -2; j <= 2; j++)
      oval(m, j === 0 ? lock : hair, j * 0.027, 0.226, -0.191, 0.03, 0.068 + 0.011 * cos(j), 0.063, 11);
    sweep(
      m,
      brass,
      [
        [-0.061, 0.163, -0.183, 0.008],
        [0, 0.151, -0.212, 0.009],
        [0.061, 0.163, -0.183, 0.008],
      ],
      8
    );
  }
  for (const d of sides) {
    sweep(
      m,
      hair,
      [
        [d * 0.053, 0.287, 0.104, 0.027],
        [d * 0.11, 0.234, 0.089, 0.029],
        [d * 0.123, 0.166, 0.061, 0.007],
      ],
      9
    );
    if (woman)
      sweep(
        m,
        lock,
        [
          [0.034, 0.325, 0.12, 0.011],
          [d * 0.093, 0.288, 0.136, 0.029],
          [d * 0.137, 0.209, 0.068, 0.014],
          [d * 0.134, 0.145, 0.065, 0.004],
        ],
        10,
        0.64
      );
  }
}

function head(m: Workshop, coat: Paint, child: boolean) {
  const woman = coat === tide || coat === scarlet;
  const jaw = child ? 0.096 : woman ? 0.091 : 0.108;
  form(
    m,
    skin,
    [
      [-0.046, 0.077, 0.063],
      [0.037, 0.056, 0.063],
      [0.118, 0.071, 0.07],
    ],
    18
  );
  // One continuous profile through the chin, buccal plane, cheekbones,
  // eye sockets, bridge of the nose and forehead.
  form(
    m,
    skin,
    [
      [0.026, 0, 0, 0.08],
      [0.038, 0.044, 0.065, 0.056],
      [0.057, jaw * 0.788, 0.093, 0.044],
      [0.086, jaw, 0.111, 0.037],
      [0.109, 0.11, 0.121, 0.032],
      [0.14, 0.124, 0.131, 0.026],
      [0.155, 0.129, 0.135, 0.023],
      [0.179, 0.128, 0.132, 0.021],
      [0.202, 0.129, 0.138, 0.019],
      [0.223, 0.133, 0.142, 0.015],
      [0.276, 0.131, 0.131, 0.009],
      [0.311, 0.109, 0.11, 0.006],
      [0.351, 0, 0],
    ],
    40,
    (_a, _v, q) => {
      const [x, y, z] = q;
      if (z <= 0.037) return;
      const cheek = Math.exp(-(((Math.abs(x) - 0.071) / 0.042) ** 2 + ((y - 0.142) / 0.022) ** 2));
      const eye = Math.exp(-(((Math.abs(x) - 0.053) / 0.034) ** 2 + ((y - 0.179) / 0.02) ** 2));
      q[2] += 0.0026 * cheek - 0.0014 * eye;
    }
  );
  form(
    m,
    skin,
    [
      [0.121, 0, 0, 0.154],
      [0.126, 0.016, 0.016, 0.158],
      [0.135, 0.016, 0.021, 0.16],
      [0.144, 0.015, 0.02, 0.159],
      [0.173, 0.011, 0.01, 0.156],
      [0.209, 0.015, 0.008, 0.148],
    ],
    18
  );
  for (const d of sides) {
    oval(m, skin, d * 0.014, 0.132, 0.158, 0.011, 0.008, 0.011, 12);
    oval(m, blush, d * 0.0147, 0.127, 0.166, 0.0041, 0.0021, 0.0038, 9);
    oval(m, skin, d * 0.129, 0.151, 0.02, 0.023, 0.038, 0.019);
    oval(m, blush, d * 0.139, 0.152, 0.034, 0.009, 0.021, 0.006, 10);
    if (woman) oval(m, gold, 0.14 * d, 0.121, 0.034, 0.009, 0.011, 0.009, 10);
    eyes(m, d, child);
    if (child) {
      for (let j = 0; j < 3; j++)
        oval(m, blush, d * (0.047 + 0.011 * j), 0.146 + 0.003 * (j % 2), 0.154 - 0.004 * j, 0.0019, 0.0017, 0.002, 6);
    }
  }
  const smile = child ? 0.098 : 0.094;
  sweep(
    m,
    lip,
    [
      [-0.034, smile, 0.144, 0.0006],
      [-0.017, 0.097, 0.151, 0.003],
      [-0.007, 0.099, 0.153, 0.004],
      [0, 0.096, 0.154, 0.003],
      [0.009, 0.098, 0.152, 0.004],
      [0.021, 0.096, 0.15, 0.0028],
      [0.035, smile + 0.002, 0.144, 0.0006],
    ],
    7
  );
  oval(m, blush, 0, 0.089, 0.15, 0.019, 0.005, 0.003, 12);
  locks(m, child, woman);
  if (child) hood(m, coat);
  if (coat === copper) {
    for (const d of sides) {
      sweep(m, hair, [
        [0, 0.111, 0.155, 0.004],
        [0.016 * d, 0.108, 0.152, 0.009],
        [0.042 * d, 0.101, 0.139, 0.008],
        [0.053 * d, 0.087, 0.132, 0.003],
      ]);
      sweep(m, hair, [
        [0.118 * d, 0.121, 0.084, 0.011],
        [0.094 * d, 0.075, 0.103, 0.018],
        [0.068 * d, 0.046, 0.12, 0.021],
        [0, 0.037, 0.124, 0.024],
      ]);
    }
  }
}

function uniformCap(m: Workshop, officer: boolean) {
  // A pinched crown, patent leather peak and the embossed nine on an
  // oval brass plate. Two polished rivets pin the chin strap to the band.
  form(
    m,
    uniform,
    [
      [0.279, 0.214, 0.188],
      [0.322, 0.219, 0.193],
      [0.363, 0.252, 0.221],
      [0.388, 0.263, 0.222],
      [0.401, 0.252, 0.212],
      [0.409, 0.188, 0.163],
      [0.407, 0.093, 0.085],
      [0.401, 0, 0],
    ],
    36,
    (_a, _v, q) => {
      q[1] += 0.082 * q[2] + 0.003 * sin(24 * q[0]);
    }
  );
  form(
    m,
    lacquer,
    [
      [0.269, 0.204, 0.179],
      [0.275, 0.219, 0.187],
      [0.317, 0.226, 0.197],
      [0.326, 0.218, 0.189],
    ],
    36
  );
  form(
    m,
    bronze,
    [
      [0.309, 0.226, 0.196],
      [0.312, 0.228, 0.198],
      [0.316, 0.226, 0.196],
    ],
    36
  );
  const peak = (u: number, v: number): Point => {
    const a = (u - 0.5) * 2.42;
    return [
      0.211 * sin(a) * (1 + 0.063 * v),
      0.297 - 0.013 * sin(a) ** 2 - 0.045 * v * v,
      0.174 * cos(a) + 0.149 * v * cos(a) ** 2,
    ];
  };
  surface(m, ink, 32, 5, peak, false, true);
  surface(
    m,
    lacquer,
    32,
    5,
    (u, v) => {
      const q = peak(u, v);
      q[1] -= 0.009;
      return q;
    },
    false
  );
  surface(
    m,
    bronze,
    32,
    1,
    (u, v) => {
      const q = peak(u, 1);
      q[1] -= 0.009 * (1 - v);
      return q;
    },
    false
  );
  oval(m, bronze, 0, 0.357, 0.222, 0.066, 0.042, 0.012, 20);
  oval(m, gold, 0, 0.357, 0.227, 0.058, 0.033, 0.011, 20);
  if (officer) {
    for (const d of sides)
      sweep(
        m,
        ink,
        [
          [-0.029, 0.358 + 0.014 * d, 0.237, 0.003],
          [0, 0.351 + 0.014 * d, 0.239, 0.004],
          [0.029, 0.358 + 0.014 * d, 0.237, 0.003],
        ],
        6
      );
  } else
    sweep(
      m,
      ink,
      [
        [0.012, 0.339, 0.239, 0.004],
        [0.012, 0.374, 0.239, 0.004],
        [-0.012, 0.374, 0.239, 0.004],
        [-0.012, 0.356, 0.239, 0.004],
        [0.011, 0.356, 0.239, 0.004],
      ],
      6
    );
  for (const d of sides) {
    disc(m, d * 0.168, 0.298, 0.136, 0.019, 0.017, gold);
    disc(m, d * 0.168, 0.298, 0.146, 0.011, 0.006, bronze);
  }
}

function robotHead(m: Workshop, officer: boolean) {
  form(
    m,
    iron,
    [
      [-0.037, 0.051, 0.051],
      [0.013, 0.053, 0.053],
      [0.043, 0.085, 0.081],
      [0.054, 0.128, 0.107],
    ],
    24
  );
  for (let i = 0; i < 3; i++) m.drum(0, 0.011 + i * 0.015, 0, 0.064, 0.007, i === 1 ? gold : steel, 20);
  // Rolled enamel corners lead into a flat front for the two optics.
  form(
    m,
    officer ? uniform : warmWhite,
    [
      [0.049, 0, 0],
      [0.049, 0.145, 0.119],
      [0.056, 0.171, 0.148],
      [0.081, 0.202, 0.165],
      [0.102, 0.21, 0.173],
      [0.218, 0.208, 0.175],
      [0.277, 0.204, 0.169],
      [0.29, 0.196, 0.16],
      [0.299, 0, 0],
    ],
    44,
    (a, _v, q) => {
      const k = (Math.abs(sin(a)) ** 3.5 + Math.abs(cos(a)) ** 3.5) ** (-1 / 3.5);
      q[0] *= k;
      q[2] *= k;
    }
  );
  for (const d of sides) {
    const x = d * 0.092,
      y = 0.158;
    const housing = new Workshop();
    form(
      housing,
      ink,
      [
        [-0.019, 0.047, 0.047],
        [0.002, 0.058, 0.058],
        [0.012, 0.055, 0.055],
        [0.019, 0.051, 0.051],
        [0.033, 0.053, 0.053],
        [0.055, 0.051, 0.051],
        [0.062, 0.046, 0.046],
        [0.069, 0.049, 0.049],
        [0.08, 0.043, 0.043],
        [0.08, 0, 0],
      ],
      26
    );
    for (const f of [0.011, 0.035, 0.057, 0.076])
      housing.drum(0, f, 0, f < 0.04 ? 0.055 : f < 0.066 ? 0.052 : 0.047, 0.004, f < 0.019 ? bronze : iron, 28);
    for (let j = 0; j < 16; j++)
      housing.box(0.052 * cos((j * PI) / 8), 0.045, 0.052 * sin((j * PI) / 8), 0.004, 0.016, 0.004, iron);
    m.merge(housing, x, y, 0.169, PI / 2);
    oval(m, lens, x, y, 0.251, 0.035, 0.035, 0.012, 20);
    disc(m, x, y, 0.263, 0.018, 0.006, lacquer);
    disc(m, x - 0.008, y + 0.011, 0.267, 0.0065, 0.003, officer ? amber : mint);
    disc(m, x + 0.014, y + 0.015, 0.262, 0.0036, 0.003, light);
    m.addCylinder(d * 0.208, 0.162, -0.048, 0.038, 0.038, 0.017, 22, { ...iron, axis: 'x' });
    m.addCylinder(d * 0.218, 0.162, -0.048, 0.023, 0.023, 0.009, 20, { ...bronze, axis: 'x' });
  }
  for (let j = -1; j <= 1; j++)
    for (let i = -1; i <= 1; i++) disc(m, i * 0.011, 0.111 + j * 0.009, 0.174, 0.003, 0.004, ink);
  uniformCap(m, officer);
}

function torso(m: Workshop, coat: Paint, robot: boolean) {
  const child = coat === yolk || coat === scarlet;
  const facing = robot ? lapis : coat === tide ? enamel : child ? (coat === yolk ? gold : scarlet) : leather;
  const hem = robot ? 0.83 : coat === tide ? 0.76 : child ? 0.785 : 0.8;
  form(
    m,
    coat,
    [
      [hem - 0.012, 0, 0],
      [hem, 0.236, 0.172],
      [hem + 0.014, 0.244, 0.178],
      [0.901, 0.218, 0.154],
      [0.981, 0.197, 0.135],
      [1.078, 0.175, 0.12],
      [1.131, 0.176, 0.119],
      [1.202, 0.193, 0.132, 0.004],
      [1.271, 0.211, 0.143, 0.006],
      [1.346, 0.223, 0.14, 0.006],
      [1.392, 0.228, 0.121],
      [1.416, 0.201, 0.107],
      [1.45, 0.109, 0.082],
      [1.454, 0.064, 0.061],
    ],
    30,
    (a, v, q) => {
      const folds = 0.004 * sin(7 * a + v) * Math.max(0, 1 - 2.172 * v);
      q[0] += sin(a) * folds;
      q[2] += cos(a) * folds;
    }
  );
  for (const d of sides) {
    // The sleeve ends sit inside a rounded yoke even when the shoulder turns.
    oval(m, robot ? lacquer : coat, d * 0.218, 1.352, 0, 0.081, 0.074, 0.092, 20);
    if (robot) {
      m.addCylinder(d * 0.284, 1.353, 0, 0.068, 0.069, 0.029, 24, { ...bronze, axis: 'x' });
      m.addCylinder(d * 0.301, 1.353, 0, 0.047, 0.044, 0.012, 20, { ...gold, axis: 'x' });
      m.addCylinder(d * 0.311, 1.353, 0, 0.031, 0.031, 0.011, 20, { ...iron, axis: 'x' });
    }
    if (robot) {
      m.addBeveledBox(d * 0.179, 1.417, 0.013, 0.122, 0.026, 0.093, 0.011, { ...lapis, rot: [0, 0, -d * 0.211] });
      m.drum(d * 0.151, 1.439, 0.019, 0.012, 0.011, gold, 14);
      for (let k = 0; k < 2; k++)
        m.box(d * (0.192 + 0.014 * k), 1.428 - 0.003 * k, 0.011, 0.006, 0.005, 0.075, bronze, 0, -0.211 * d);
    } else {
      sweep(
        m,
        facing,
        [
          [d * 0.122, 1.429, -0.016, 0.0038],
          [d * 0.183, 1.421, 0.012, 0.004],
          [d * 0.228, 1.39, 0.08, 0.0035],
          [d * 0.202, 1.343, 0.092, 0.002],
        ],
        6
      );
    }
    // Pocket flaps follow the sloped hip.
    m.addBeveledBox(d * 0.135, 0.953, 0.109, 0.101, 0.105, 0.022, 0.009, {
      ...coat,
      rot: [-0.119, d * 0.54, d * 0.07],
    });
    m.addBeveledBox(d * 0.137, 0.994, 0.116, 0.118, 0.037, 0.021, 0.009, {
      ...facing,
      rot: [-0.123, d * 0.54, d * 0.07],
    });
    disc(m, d * 0.14, 0.99, 0.131, 0.008, 0.008, robot ? gold : bronze);
  }
  if (!child) {
    form(
      m,
      robot ? lacquer : leather,
      [
        [1.055, 0.174, 0.118],
        [1.059, 0.19, 0.134],
        [1.11, 0.189, 0.133],
        [1.114, 0.175, 0.118],
      ],
      24
    );
    m.addBeveledBox(0, 1.083, 0.135, 0.073, 0.049, 0.012, 0.005, bronze);
    m.box(0, 1.083, 0.143, 0.048, 0.028, 0.005, leather);
  }
  if (robot) {
    // A plain navy uniform, white shirt triangle, lapels and a pocket watch.
    surface(
      m,
      porcelain,
      10,
      8,
      (u, v) => [(u - 0.5) * 0.16 * v, 1.286 + v * 0.156, 0.155 - 0.046 * v * v - 0.092 * (u - 0.5) ** 2 * v],
      false
    );
    for (const d of sides) {
      surface(
        m,
        lapis,
        5,
        7,
        (u, v) => {
          const w = 0.086 * sin(v * PI) ** 0.618;
          return [d * (0.006 + 0.108 * v + u * w), 1.252 + v * 0.181, 0.16 - v * v * 0.047 - u * w * 0.346];
        },
        false,
        d < 0
      );
      sweep(
        m,
        ink,
        [
          [0, 1.245, 0.159, 0.004],
          [0.069 * d, 1.355, 0.146, 0.005],
          [0.111 * d, 1.433, 0.111, 0.004],
        ],
        6
      );
    }
    for (let j = 0; j < 4; j++) {
      const y = 1.138 + 0.044 * j;
      disc(m, -0.025, y, 0.129 + 0.006 * j, 0.014, 0.016, bronze);
      disc(m, -0.025, y, 0.139 + 0.006 * j, 0.009, 0.008, gold);
    }
    m.addBeveledBox(0.113, 1.279, 0.137, 0.083, 0.028, 0.013, 0.004, { ...gold, rot: [0, 0.43, 0] });
    sweep(
      m,
      gold,
      [
        [0.091, 1.269, 0.146, 0.003],
        [0.103, 1.179, 0.132, 0.003],
        [0.127, 1.194, 0.121, 0.003],
        [0.142, 1.258, 0.112, 0.003],
      ],
      6
    );
  } else {
    sweep(
      m,
      facing,
      [
        [0, hem, 0.174, 0.008],
        [0, 0.96, 0.146, 0.008],
        [0, 1.071, 0.127, 0.008],
        [0, 1.174, 0.134, 0.008],
        [0, 1.321, 0.158, 0.01],
        [0, 1.386, 0.14, 0.011],
        [0, 1.427, 0.12, 0.01],
      ],
      9
    );
    m.addBeveledBox(0, 1.376, 0.148, 0.021, 0.034, 0.017, 0.004, bronze);
    disc(m, 0, 1.368, 0.159, 0.007, 0.009, ink);
    // Side stitching and a welt keep the silhouette of the coat distinct
    // from the rigid, bright fastening down the centre.
    for (const d of sides)
      sweep(
        m,
        coat,
        [
          [d * 0.231, hem + 0.015, 0, 0.004],
          [d * 0.216, 0.904, 0.007, 0.006],
          [d * 0.179, 1.046, 0.016, 0.004],
          [d * 0.174, 1.13, 0.011, 0.004],
          [d * 0.21, 1.312, 0.012, 0.003],
        ],
        7
      );
    for (let i = 0; i < 4; i++) {
      const z = [0.136, 0.148, 0.157, 0.157][i];
      disc(m, 0.023, 1.178 + i * 0.057, z, 0.009, 0.006, bronze);
    }
  }
  if (coat === tide || coat === scarlet) {
    // Folded, empty storm hood on the mother's shoulders.
    form(
      m,
      coat,
      [
        [1.147, 0, 0, -0.139],
        [1.22, 0.129, 0.034, -0.138],
        [1.351, 0.193, 0.072, -0.133],
        [1.426, 0.18, 0.079, -0.138],
        [1.481, 0.121, 0.057, -0.113],
        [1.464, 0.052, 0.036, -0.1],
        [1.451, 0, 0, -0.1],
      ],
      20
    );
  }
  form(
    m,
    robot ? uniform : coat === tide ? wine : coat,
    [
      [1.403, 0.093, 0.073],
      [1.432, 0.151, 0.111],
      [1.456, 0.156, 0.121],
      [1.491, 0.131, 0.101],
      [1.479, 0.079, 0.071],
      [1.462, 0.044, 0.04],
    ],
    24,
    (a, _v, q) => {
      q[1] += 0.005 * sin(3 * a) - 0.015 * cos(a);
    }
  );
}

function gloves(m: Workshop, robot: boolean, thumb = 1) {
  // Thumb side is the radial edge of the hand. Four digits come off
  // different knuckle heights. Each finger rolls gently into its last joint.
  form(
    m,
    robot ? bronze : skin,
    [
      [-0.059, 0.029, 0.015],
      [-0.051, 0.047, 0.021],
      [-0.032, 0.052, 0.023],
      [-0.009, 0.047, 0.026],
      [0.02, 0.04, 0.026, 0.001],
      [0.045, 0.031, 0.024],
      [0.06, 0.026, 0.022],
    ],
    16
  );
  oval(m, robot ? iron : skin, 0, 0.029, 0, 0.036, 0.039, 0.027, 12);
  if (robot) {
    m.addBeveledBox(0, -0.008, -0.022, 0.075, 0.061, 0.011, 0.005, ink);
    m.addBeveledBox(0, -0.008, -0.03, 0.044, 0.034, 0.009, 0.004, bronze);
    for (const d of sides) disc(m, d * 0.028, 0.013, -0.03, 0.005, 0.005, gold);
  }
  for (let i = 0; i < 4; i++) {
    const x = thumb * (i - 1.5) * 0.024;
    const end = [0.103, 0.122, 0.135, 0.128][i],
      w = [0.0095, 0.011, 0.0116, 0.0115][i];
    const base = -0.035 - 0.004 * i;
    const knuckle = base * 0.558 - end * 0.442;
    if (robot) {
      for (const [a, b, z, r] of [
        [base, knuckle, 0, 0.011],
        [knuckle, -end + 0.008, 0.008, 0.01],
      ]) {
        oval(m, ink, x, a, z, w * 1.092, w * 1.09, w * 1.15, 10);
        sweep(
          m,
          gold,
          [
            [x, a, z, r * 0.812],
            [x, 0.5 * (a + b), z + 0.004, r],
            [x, b, z + 0.008, r * 0.844],
          ],
          8
        );
      }
      oval(m, bronze, x, -end + 0.006, 0.017, w * 0.857, w, w, 9);
    } else {
      sweep(
        m,
        skin,
        [
          [x * 0.922, base + 0.015, 0, w * 1.093],
          [x, base, 0, w * 1.099],
          [x * 1.057, knuckle + 0.009, 0.003, w],
          [x * 1.066, knuckle, 0.004, w * 1.043],
          [x * 1.108, -end + 0.018, 0.012, w * 0.867],
          [x * 1.109, -end + 0.006, 0.017, w * 0.828],
          [x * 1.104, -end, 0.019, 0],
        ],
        10,
        1.027
      );
      oval(m, paint([0.874, 0.557, 0.398]), x * 1.109, -end + 0.012, 0.006, 0.0067, 0.008, 0.002, 8);
    }
  }
  const p = robot ? gold : skin;
  oval(m, robot ? iron : skin, thumb * 0.031, -0.006, 0.015, 0.019, 0.036, 0.015, 11);
  sweep(
    m,
    p,
    [
      [thumb * 0.024, 0.009, 0.009, 0.018],
      [thumb * 0.047, -0.01, 0.019, 0.017],
      [thumb * 0.057, -0.033, 0.029, 0.015],
      [thumb * 0.062, -0.049, 0.04, 0.012],
      [thumb * 0.063, -0.061, 0.044, 0],
    ],
    11
  );
  if (robot) oval(m, iron, thumb * 0.053, -0.023, 0.024, 0.016, 0.014, 0.017, 11);
}

function arm(m: Workshop, coat: Paint, robot: boolean) {
  // Both segments share this mesh. A rounded socket extends beyond the
  // elbow centre, retaining a closed silhouette at the sharpest flexion.
  form(
    m,
    coat,
    [
      [-0.086, 0, 0],
      [-0.054, 0.149, 0.153],
      [0.042, 0.178, 0.185],
      [0.142, 0.193, 0.195],
      [0.216, 0.214, 0.203],
      [0.31, 0.205, 0.212],
      [0.499, 0.231, 0.223],
      [0.682, 0.238, 0.239],
      [0.751, 0.231, 0.226],
      [0.878, 0.248, 0.243],
      [0.953, 0.222, 0.229],
      [1.042, 0.214, 0.214],
      [1.117, 0.181, 0.175],
      [1.178, 0.102, 0.115],
      [1.211, 0, 0],
    ],
    18
  );
  form(
    m,
    robot ? bronze : uniform,
    [
      [0.022, 0.181, 0.182],
      [0.038, 0.194, 0.201],
      [0.109, 0.207, 0.209],
      [0.119, 0.194, 0.198],
    ],
    16
  );
  if (robot) {
    m.drum(0, 0.053, 0, 0.205, 0.03, gold, 18);
    m.drum(0, 0.789, 0, 0.247, 0.031, iron, 20);
  } else {
    form(
      m,
      coat,
      [
        [0.116, 0.196, 0.201],
        [0.128, 0.221, 0.225],
        [0.178, 0.215, 0.215],
        [0.189, 0.209, 0.207],
      ],
      16
    );
  }
}

function rainBoot(m: Workshop) {
  form(
    m,
    lacquer,
    [
      [-0.11, 0, 0, 0.052],
      [-0.11, 0.068, 0.137, 0.055],
      [-0.102, 0.076, 0.138, 0.055],
      [-0.078, 0.075, 0.136, 0.055],
      [-0.072, 0.066, 0.128, 0.053],
    ],
    24
  );
  form(
    m,
    ink,
    [
      [-0.082, 0.076, 0.134, 0.054],
      [-0.065, 0.075, 0.132, 0.052],
      [-0.042, 0.071, 0.117, 0.041],
      [-0.026, 0.068, 0.094, 0.022],
      [-0.005, 0.067, 0.077, 0.007],
      [0.029, 0.062, 0.069],
      [0.057, 0.07, 0.073],
      [0.072, 0.067, 0.071],
      [0.15, 0.077, 0.082],
      [0.199, 0.085, 0.087],
      [0.201, 0.079, 0.074],
    ],
    22
  );
  form(
    m,
    iron,
    [
      [0.162, 0.078, 0.082],
      [0.167, 0.084, 0.087],
      [0.183, 0.086, 0.09],
      [0.186, 0.082, 0.084],
    ],
    20
  );
  form(
    m,
    bronze,
    [
      [0.189, 0.081, 0.088],
      [0.196, 0.088, 0.091],
      [0.2, 0.081, 0.08],
    ],
    20
  );
  for (const d of sides) {
    m.addBeveledBox(d * 0.077, 0.149, 0, 0.01, 0.077, 0.024, 0.004, leather);
    m.addCylinder(d * 0.084, 0.148, 0, 0.008, 0.008, 0.008, 10, { ...gold, axis: 'x' });
  }
}

function trouser(m: Workshop) {
  form(
    m,
    uniform,
    [
      [-0.115, 0, 0],
      [-0.082, 0.122, 0.12],
      [0.024, 0.144, 0.146],
      [0.14, 0.156, 0.154],
      [0.24, 0.16, 0.16],
      [0.42, 0.164, 0.164],
      [0.58, 0.166, 0.166],
      [0.74, 0.168, 0.164],
      [0.9, 0.158, 0.156],
      [1.01, 0.148, 0.148],
      [1.09, 0.122, 0.122],
      [1.145, 0.056, 0.056],
      [1.16, 0, 0],
    ],
    16
  );
}

function swimmer(m: Workshop) {
  // Single charcoal racing suit, gold ankle tags and a continuous goggle
  // strap, following the diving board cut. The red cap stays in the tram.
  const face = new Workshop();
  head(face, tide, false);
  m.merge(face, 0, 1.414, 0, 0.099);
  form(
    m,
    uniform,
    [
      [0.791, 0.138, 0.103],
      [0.858, 0.187, 0.121],
      [0.984, 0.181, 0.121],
      [1.109, 0.141, 0.101],
      [1.244, 0.184, 0.131, 0.014],
      [1.345, 0.194, 0.121],
      [1.399, 0.149, 0.101],
      [1.42, 0.061, 0.059],
    ],
    24
  );
  form(
    m,
    leather,
    [
      [1.57, 0.146, 0.172, -0.003],
      [1.578, 0.161, 0.179, -0.004],
      [1.596, 0.161, 0.18, -0.005],
      [1.599, 0.147, 0.167],
    ],
    26
  );
  for (const d of sides) {
    const x = d * 0.092;
    form(
      m,
      uniform,
      [
        [0.063, 0.043, 0.046, 0, x],
        [0.151, 0.038, 0.039, 0, x],
        [0.198, 0.041, 0.053, -0.008, x],
        [0.333, 0.062, 0.071, -0.014, x],
        [0.423, 0.051, 0.054, 0, x],
        [0.484, 0.058, 0.069, 0.019, x],
        [0.551, 0.061, 0.072, 0.013, x],
        [0.68, 0.08, 0.086, 0.001, x],
        [0.796, 0.092, 0.106, -0.013, x],
        [0.883, 0.091, 0.118, 0, x],
      ],
      17
    );
    m.drum(x, 0.112, 0, 0.047, 0.026, brass, 22);
    m.drum(x, 0.143, 0, 0.043, 0.008, blue, 18);
    sweep(
      m,
      lapis,
      [
        [d * 0.148, 0.834, 0.068, 0.009],
        [d * 0.137, 0.706, 0.061, 0.011],
        [d * 0.12, 0.491, 0.072, 0.009],
        [d * 0.124, 0.311, 0.045, 0.008],
        [d * 0.106, 0.159, 0.034, 0.006],
      ],
      8
    );
    sweep(
      m,
      steel,
      [
        [d * 0.161, 1.365, 0.059, 0.006],
        [d * 0.223, 1.319, 0.026, 0.007],
        [d * 0.262, 1.107, -0.01, 0.005],
        [d * 0.246, 0.863, 0.042, 0.004],
      ],
      8
    );
    form(
      m,
      lacquer,
      [
        [0, 0, 0, 0.049, x],
        [0.002, 0.054, 0.117, 0.048, x],
        [0.019, 0.059, 0.119, 0.052, x],
        [0.043, 0.054, 0.105, 0.045, x],
        [0.071, 0.041, 0.066, 0.009, x],
        [0.093, 0.04, 0.047, 0, x],
      ],
      20
    );
    sweep(
      m,
      uniform,
      [
        [d * 0.155, 1.39, 0, 0.025],
        [d * 0.19, 1.349, 0.001, 0.063],
        [d * 0.218, 1.184, -0.034, 0.052],
        [d * 0.23, 1.049, -0.054, 0.041],
        [d * 0.222, 0.944, -0.02, 0.049],
        [d * 0.223, 0.782, 0.042, 0.029],
      ],
      14
    );
    const hand = new Workshop();
    gloves(hand, false, -d);
    m.merge(hand, d * 0.223, 0.779, 0.043, 0, d * 1.57, 0, 0.807, 0.807, 0.807);
    sweep(m, iron, [
      [d * 0.13, 1.384, 0.041, 0.014],
      [d * 0.167, 1.28, 0.082, 0.011],
      [d * 0.122, 1.098, 0.06, 0.009],
      [d * 0.153, 0.936, 0.075, 0.008],
    ]);
    oval(m, brass, d * 0.056, 1.582, 0.171, 0.053, 0.041, 0.021, 18);
    oval(m, lens, d * 0.056, 1.582, 0.185, 0.044, 0.031, 0.021, 18);
    oval(m, mint, d * 0.052, 1.591, 0.204, 0.01, 0.004, 0.002, 8);
  }
}

function cast(models: ModelMap) {
  const boot = new Workshop(),
    leg = new Workshop(),
    palm = new Workshop(),
    claw = new Workshop();
  rainBoot(boot);
  trouser(leg);
  gloves(palm, false, -1);
  gloves(claw, true, -1);
  models.nineBoot = boot.model('nineBoot');
  models.nineLeg = leg.model('nineLeg');
  models.nineFarPalm = palm.model('nineFarPalm');
  models.nineFarClaw = claw.model('nineFarClaw');
  for (const [role, coat, scale, robot] of [
    ['Boy', yolk, 0.659, false],
    ['Mother', tide, 0.978, false],
    ['Girl', scarlet, 0.624, false],
    ['Father', iron, 1.03, false],
    ['Porter', copper, 1, false],
    ['Daughter', scarlet, 0.975, false],
    ['Driver', uniform, 0.974, true],
    ['Signal', uniform, 1, true],
  ] as const) {
    const body = new Workshop(),
      face = new Workshop(),
      sleeve = new Workshop(),
      hand = new Workshop();
    torso(body, coat, robot);
    if (robot) robotHead(face, role === 'Signal');
    else head(face, coat, scale < 0.8);
    arm(sleeve, coat, robot);
    gloves(hand, robot);
    const name = 'nine' + role;
    for (const [suffix, part] of Object.entries({ Body: body, Head: face, Arm: sleeve, Hand: hand }))
      models[name + suffix] = part.model(name + suffix);
    // Only build complete stand-ins for cast members placed as a whole.
    if (role !== 'Driver' && role !== 'Daughter' && role !== 'Father' && role !== 'Porter') continue;
    // One merged instance for non-speaking passengers. Assemble at the
    // same hinges as the live rig, with a relaxed bend at the elbow.
    const whole = new Workshop();
    whole.merge(body);
    whole.merge(face, 0, 1.478, 0);
    for (const d of sides) {
      whole.merge(boot, d * 0.113, 0.11, 0);
      for (const y of [0.11, 0.517]) whole.merge(leg, { pos: [d * 0.113, y, 0], scale: 0.406 });
      whole.merge(sleeve, { pos: [d * 0.264, 1.053, -0.033], rot: [0.11, 0, d * 0.122], scale: 0.305 });
      whole.merge(sleeve, { pos: [d * 0.266, 0.759, 0.042], rot: [-0.249, 0, d * 0.006], scale: 0.304 });
      whole.merge(d < 0 ? hand : robot ? claw : palm, d * 0.266, 0.741, 0.045, 0, -d * 1.434, 0);
    }
    install(models, name, (m) => m.merge(whole, { scale }));
  }
  install(models, 'nineSwimmer', swimmer);
}

function bell(m: Workshop) {
  // Outer sound bow and waist
  form(
    m,
    brass,
    [
      [0, 0.143, 0.143],
      [0, 0.156, 0.156],
      [0.006, 0.16, 0.16],
      [0.016, 0.158, 0.158],
      [0.026, 0.147, 0.147],
      [0.036, 0.126, 0.126],
    ],
    36
  );
  form(
    m,
    copper,
    [
      [0.031, 0.132, 0.132],
      [0.048, 0.114, 0.114],
      [0.072, 0.099, 0.099],
      [0.096, 0.091, 0.091],
      [0.151, 0.084, 0.084],
      [0.172, 0.078, 0.078],
    ],
    40
  );
  // Solid cast-bronze interior cavity wall + closed crown + rounded bottom lip
  // (descending height yields inward/downward normals so backfaces never show sky/buildings through the bell).
  form(
    m,
    bronze,
    [
      [0.166, 0, 0],
      [0.154, 0.068, 0.068],
      [0.102, 0.076, 0.076],
      [0.056, 0.094, 0.094],
      [0.026, 0.118, 0.118],
      [0.005, 0.134, 0.134],
      [-0.001, 0.139, 0.139],
      [0, 0.145, 0.145],
    ],
    36
  );
  for (const [y, r] of [
    [0.048, 0.117],
    [0.059, 0.108],
    [0.145, 0.088],
  ])
    m.drum(0, y, 0, r, 0.004, gold, 32);
  m.drum(0, 0.177, 0, 0.079, 0.022, brass, 16, 0.093);
  m.drum(0, 0.213, 0, 0.027, 0.057, brass, 12, 0.075);
  // Internal clapper stem and cast-iron striker ball inside the solid bell cavity.
  m.drum(0, 0.084, 0, 0.011, 0.156, iron, 10);
  oval(m, iron, 0, 0.002, 0, 0.029, 0.026, 0.029, 12);
  m.drum(0, -0.016, 0, 0.024, 0.036, iron);
}

function cabin(m: Workshop) {
  // Open window apertures and a continuous aisle. Sliding leaves overlap
  // the outside of the carriage when the driver opens the doors.
  m.course(0, 0.24, 0, 10.76, 0.28, 2.49, 0.3, iron);
  m.course(0, 0.512, 0, 11, 0.089, 2.81, 0.28, cedar);
  for (let i = -5; i <= 5; i++) m.box(0, 0.608, i * 0.235, 10.52, 0.012, 0.019, iron);
  m.course(0, 2.898, 0, 11, 0.204, 2.808, 0.299, tide);
  m.addBeveledBox(0, 3.144, 0, 11.125, 0.193, 2.884, 0.082, porcelain);
  m.box(0, 2.89, 0, 10.51, 0.088, 2.55, cedar);
  for (let i = -2; i <= 2; i++) {
    m.drum(i * 1.91, 2.819, 0, 0.219, 0.082, ink, 12);
    m.drum(i * 1.91, 2.754, 0, 0.191, 0.062, light, 12, 0.14);
  }
  for (const d of sides) {
    m.box(0, 2.779, d * 1.362, 10.49, 0.25, 0.09, tide);
    for (const [a, b] of [
      [-5.23, 0],
      [1.6, 5.23],
    ]) {
      const cx = (a + b) / 2,
        w = b - a;
      m.box(cx, 0.963, d * 1.338, w, 0.76, 0.113, tide);
      m.box(cx, 1.36, d * 1.345, w, 0.152, 0.129, porcelain);
      m.box(cx, 1.452, d * 1.344, w, 0.041, 0.155, brass);
      for (let j = 0; j < 10; j++) m.box(a + ((j + 0.5) * w) / 10, 0.735, d * 1.403, 0.033, 0.032, 0.025, copper);
    }
    for (const x of [-5.16, -3.91, -2.63, -1.34, 0, 1.6, 3.24, 4.36, 5.17]) {
      m.box(x, 2.015, d * 1.344, 0.117, 1.396, 0.118, tide);
      m.box(x, 2.021, d * 1.407, 0.033, 1.313, 0.02, brass);
      m.box(x, 2.018, d * 1.276, 0.047, 1.229, 0.023, cedar);
    }
    // Cantilever benches, luggage racks and leather hand straps.
    for (const x of [-4.63, -3.77, -2.91, -2.05, -1.19, 2.02, 2.865]) {
      m.addBeveledBox(x, 1.028, d * 0.962, 0.843, 0.154, 0.578, 0.057, blue);
      m.addBeveledBox(x, 1.324, d * 1.224, 0.837, 0.551, 0.132, 0.04, uniform);
      m.box(x, 0.807, d * 0.999, 0.123, 0.307, 0.118, steel);
      if (x > 0) {
        seatTrim(m, x, d);
        continue;
      }
      m.beam([x, 2.379, d * 1.289], [x, 2.379, d * 0.756], 0.026, brass);
      m.box(x, 2.334, d * 0.453, 0.046, 0.242, 0.023, cedar);
      m.box(x, 2.214, d * 0.453, 0.156, 0.034, 0.053, iron);
    }
    for (const z of [0.456, 0.75, 0.97, 1.23])
      m.box(-2.954, z === 0.456 ? 2.457 : 2.396, d * z, 4.36, 0.049, 0.046, brass);
    for (const x of [-4.82, -0.63, 2.143]) m.drum(x, 1.752, d * 0.559, 0.034, 2.264, brass, 8);
    const x = d * 5.41;
    m.box(x, 0.968, 0, 0.146, 0.801, 2.24, tide);
    m.box(x, 1.365, 0, 0.161, 0.141, 2.246, porcelain);
    m.box(x, 2.784, 0, 0.169, 0.315, 2.231, tide);
    m.box(x, 2, 0, 0.077, 1.277, 0.064, ink);
    m.box(x, 0.456, 0, 0.215, 0.158, 2.757, ink);
    for (const side of sides) {
      m.box(5.302 * d, 1.787, 1.234 * side, 0.152, 2.404, 0.417, tide, side * d * 0.77);
      m.addCylinder(5.506 * d, 0.941, 0.746 * side, 0.196, 0.196, 0.098, 14, { ...ink, axis: 'x' });
      m.addCylinder(5.561 * d, 0.941, 0.746 * side, 0.147, 0.147, 0.064, 14, {
        ...(d > 0 ? light : scarlet),
        axis: 'x',
      });
      for (const off of [-0.591, 0.589]) {
        const ax = 3.454 * d + off;
        disc(m, ax, 0.393, side * 1.138, 0.384, 0.231, ink);
        disc(m, ax, 0.393, side * 1.261, 0.249, 0.058, steel);
        disc(m, ax, 0.393, side * 1.302, 0.122, 0.094, iron);
      }
    }
    m.box(-1.94, 2.105, d * 1.406, 0.72, 0.812, 0.05, ink);
    for (const h of [-0.258, 0, 0.258]) m.box(-1.94, 2.105 + h, d * 1.443, 0.361, 0.065, 0.029, amber);
    for (const k of sides)
      m.box(-1.94 + k * d * 0.163, k === 1 ? 2.105 : 2.234, d * 1.443, 0.065, k === 1 ? 0.514 : 0.245, 0.029, amber);
    m.vent(d * 3.29, 3.241, 0, 1.441, 1.756);
    m.beam([0.36, 3.24, d * 0.331], [1.471, 3.935, d * 0.331], 0.081, iron);
    m.beam([1.471, 3.935, d * 0.331], [-0.201, 4.412, d * 0.331], 0.058, copper);
  }
  m.box(-0.201, 4.425, 0, 0.126, 0.083, 1.236, ink);
  m.box(5.053, 1.215, 0, 0.7, 0.35, 2.328, cedar);
  m.box(5.063, 1.406, 0, 0.715, 0.055, 2.342, iron);
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.374;
    m.drum(5.125, 1.46, z, 0.164, 0.102, ink, 14);
    m.drum(5.125, 1.523, z, 0.126, 0.031, amber, 14);
    m.box(5.125, 1.545, z, 0.181, 0.016, 0.017, ink, i * 0.76);
  }
}

// Bolt heads and turned fittings use the same bright brass as the driver.
const stainless = paint([0.621, 0.697, 0.729], 0, -1, 0.108);
const gasket = paint([0.038, 0.053, 0.061]);
function carParts(models: ModelMap) {
  const car = new Workshop(),
    door = new Workshop(),
    chime = new Workshop();
  cabin(car);
  bell(chime);
  models.nineBell = chime.model('nineBell');
  door.box(0, 1.63, 0, 0.789, 2.059, 0.066, brass);
  door.box(0, 1.103, 0, 0.628, 0.767, 0.079, copper);
  door.box(0, 2.014, 0, 0.649, 0.95, 0.081, ink);
  door.box(0, 2.014, 0, 0.573, 0.887, 0.094, glass);
  for (const d of sides) door.box(0.325 * d, 1.659, 0, 0.041, 1.897, 0.114, iron);
  for (const d of sides) car.merge(door, 0.8 + d * 0.4, 0, -1.425);
  car.merge(chime, 4.621, 3.396, 0.558);
  car.box(4.825, 3.457, 0.558, 0.059, 0.431, 0.061, iron);
  car.box(4.722, 3.647, 0.558, 0.24, 0.045, 0.056, iron);
  models.nineDoor = door.model('nineDoor');
  models.nineCabin = car.model('nineCabin');
  for (const d of sides) car.merge(door, 0.8 + d * 0.4, 0, 1.425);
  models.nineTram = car.model('nineTram');
  install(models, 'nineChair', kitchenChair);
  install(models, 'nineCase', luggage);
  install(models, 'nineCap', bathingCap);
  install(models, 'nineMirror', rearview);
  install(models, 'nineLever', reverser);
}

// The empty cap rests on one side of its rolled mouth. Creases run
// diagonally towards the spot where the driver pinches it by the crown.
function bathingCap(m: Workshop) {
  const rubber = paint([0.91, 0.042, 0.032]),
    shadow = paint([0.542, 0.023, 0.031]),
    lipRed = paint([0.721, 0.028, 0.034]);
  const fold = (a: number, t: number): Point => {
    const l = sin(a),
      c = cos(a);
    const rim = 0.023 * (1 - l * l) * Math.max(0, c) + 0.007 * (1 + sin(3 * a + 0.78));
    const width = cos((t * PI) / 2);
    const crease = (0.016 * cos(5 * a - 7 * t) + 0.01 * sin(9 * a - 3 * t)) * width;
    const ripple = sin(16 * t + 3 * a) * sin(PI * t);
    const gathered = (0.09 * width + crease * 0.52 - 0.009 * ripple) * (1 - 0.323 * t);
    return [
      l * (0.147 * width + crease * 0.38) + 0.027 * t,
      -0.006 + rim * width ** 2 + 0.094 * sin((t * PI) / 2) + 0.008 * ripple + 0.012 * t * width * sin(3 * a + 0.77),
      gathered * c - 0.016 * t + 0.012 * sin(3 * a + 0.734) * width,
    ];
  };
  surface(m, rubber, 64, 30, (u, t) => fold(u * tau, t));
  surface(
    m,
    shadow,
    64,
    14,
    (u, t) => {
      const [x, y, z] = fold(u * tau, t);
      return [x * 0.965, y - 0.0025, z * 0.957];
    },
    true,
    true
  );
  // The thicker rolled edge casts its own shadow and carries a fine red seam.
  for (const [t, r, p] of [
    [0, 0.0057, lipRed],
    [0.048, 0.0014, shadow],
    [0.086, 0.0011, scarlet],
  ] as const) {
    const loop: Knot[] = [];
    for (let j = 0; j <= 48; j++) loop.push([...fold((tau * j) / 48, t), r]);
    sweep(m, p, loop, 8);
  }
  for (const a of [1.689, 4.831]) {
    const crease: Knot[] = [];
    for (let j = 1; j <= 13; j++) crease.push([...fold(a + 0.241 * sin(j * 0.274), j / 13), 0.0017]);
    sweep(m, lipRed, crease, 7);
  }
}

function rearview(m: Workshop) {
  const silver = paint([0.191, 0.349, 0.427], 0.04, -2, 0.13);
  // An oval-stemmed municipal mirror on a locked ball joint.
  form(
    m,
    bronze,
    [
      [0, 0.022, 0.022],
      [0.011, 0.027, 0.027],
      [0.029, 0.022, 0.022],
      [0.041, 0.016, 0.016],
      [0.124, 0.016, 0.016],
      [0.134, 0.022, 0.022],
      [0.183, 0.019, 0.019],
    ],
    22
  );
  oval(m, iron, 0, 0.165, 0, 0.038, 0.028, 0.03, 20);
  screw(m, 0, 0.156, 0.027, 0.01);
  // Rolled corners on the brass surround and rubber gasket.
  const corner = (a: number) => (Math.abs(sin(a)) ** 5.4 + Math.abs(cos(a)) ** 5.4) ** (-1 / 5.4);
  const back = new Workshop();
  form(
    back,
    bronze,
    [
      [-0.034, 0, 0],
      [-0.031, 0.191, 0.095],
      [-0.022, 0.237, 0.119],
      [0.008, 0.244, 0.126],
      [0.022, 0.241, 0.124],
      [0.029, 0.229, 0.111],
      [0.029, 0, 0],
    ],
    48,
    (a, _t, p) => {
      const f = corner(a);
      p[0] *= f;
      p[2] *= f;
    }
  );
  for (const [z, w, h, mat] of [
    [0.031, 0.232, 0.113, gold],
    [0.034, 0.221, 0.104, gasket],
    [0.036, 0.213, 0.098, silver],
  ] as const) {
    form(
      back,
      mat,
      [
        [z - 0.005, w, h],
        [z, w, h],
        [z + 0.002, w * 0.963, h * 0.946],
        [z + 0.002, 0, 0],
      ],
      48,
      (a, _t, p) => {
        const f = corner(a);
        p[0] *= f;
        p[2] *= f;
      }
    );
  }
  m.merge(back, 0, 0.291, 0, PI / 2);
  for (const d of sides) {
    screw(m, 0.226 * d, 0.291, 0.033, 0.0066, iron);
    m.addCylinder(0.24 * d, 0.291, 0, 0.013, 0.013, 0.025, 14, { ...iron, axis: 'x' });
  }
  // Subtle reflected bands curve along the silvered surface.
  const glint = paint([0.491, 0.667, 0.723], 0.115);
  for (const x of [-0.116, -0.079, 0.109]) {
    surface(
      m,
      x === -0.079 ? glint : blue,
      3,
      11,
      (u, v) => [
        x + (u - 0.5) * (x === -0.079 ? 0.008 : 0.035) + 0.071 * (v - 0.5) + 0.012 * sin(PI * v),
        0.198 + 0.186 * v,
        0.0395,
      ],
      false
    );
  }
}

function reverser(m: Workshop) {
  form(
    m,
    bronze,
    [
      [0, 0.057, 0.052],
      [0.029, 0.059, 0.052],
      [0.064, 0.04, 0.034],
      [0.092, 0.031, 0.029],
      [0.343, 0.017, 0.018],
      [0.378, 0.026, 0.021],
      [0.411, 0.02, 0.018],
    ],
    24
  );
  const grip = new Workshop();
  form(
    grip,
    cedar,
    [
      [-0.133, 0, 0],
      [-0.13, 0.035, 0.035],
      [-0.092, 0.044, 0.044],
      [0, 0.038, 0.038],
      [0.098, 0.044, 0.044],
      [0.131, 0.035, 0.035],
      [0.135, 0, 0],
    ],
    20
  );
  for (const d of sides) {
    grip.drum(0, d * 0.118, 0, 0.043, 0.017, gold, 24);
    for (let i = 0; i < 5; i++) grip.drum(0, d * (0.034 + 0.016 * i), 0, 0.043, 0.004, leather, 20);
  }
  m.merge(grip, 0, 0.406, 0, PI / 2);
  screw(m, 0, 0.406, 0.132, 0.02, bronze);
}

function kitchenChair(m: Workshop) {
  // Turned feet, spindle back, stretcher rails and rounded laminated seat.
  tooling(m, 0, 0.444, 0, 0.472, 0.052, 0.457, cedar);
  for (const d of sides) {
    for (const k of sides) {
      const x = d * 0.181,
        z = k * 0.173;
      form(
        m,
        cedar,
        [
          [0.003, 0.018, 0.018, z, x],
          [0.018, 0.024, 0.024, z, x],
          [0.061, 0.015, 0.015, z, x],
          [0.264, 0.021, 0.021, z, x],
          [0.332, 0.017, 0.017, z, x],
          [0.391, 0.025, 0.025, z, x],
          [0.442, 0.026, 0.026, z, x],
        ],
        12
      );
      m.drum(x, 0.011, z, 0.023, 0.018, leather, 12);
      m.drum(x, 0.428, z, 0.011, 0.009, gold, 12);
    }
    m.addCylinder(d * 0.181, 0.209, 0, 0.014, 0.014, 0.35, 12, { ...leather, axis: 'z' });
    m.addCylinder(0, 0.212, d * 0.173, 0.013, 0.013, 0.362, 12, { ...cedar, axis: 'x' });
    m.box(d * 0.176, 0.384, 0, 0.036, 0.077, 0.389, cedar);
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.089;
    sweep(
      m,
      cedar,
      [
        [x, 0.445, -0.182, 0.021],
        [x, 0.529, -0.186, 0.017],
        [x * 1.079, 0.801, -0.19, 0.012],
        [x * 1.133, 0.958, -0.217, 0.019],
      ],
      12
    );
  }
  sweep(
    m,
    cedar,
    [
      [-0.228, 0.929, -0.221, 0.03],
      [-0.204, 0.948, -0.217, 0.038],
      [0, 0.975, -0.196, 0.041],
      [0.204, 0.948, -0.217, 0.038],
      [0.228, 0.929, -0.221, 0.03],
    ],
    14,
    0.63
  );
}

function luggage(m: Workshop) {
  m.addBeveledBox(0, 0.223, 0, 0.53, 0.447, 0.24, 0.039, cedar);
  for (const d of sides) {
    tooling(m, d * 0.17, 0.225, 0, 0.044, 0.461, 0.247, leather);
    tooling(m, d * 0.17, 0.329, 0.124, 0.053, 0.039, 0.009, brass);
    m.box(d * 0.17, 0.329, 0.13, 0.034, 0.019, 0.008, leather);
    for (const y of [0.036, 0.411]) tooling(m, d * 0.224, y, 0, 0.076, 0.068, 0.246, bronze);
    m.drum(d * 0.093, 0.457, 0, 0.021, 0.018, iron, 10);
  }
  sweep(
    m,
    leather,
    [
      [-0.094, 0.452, 0, 0.018],
      [-0.092, 0.493, 0, 0.018],
      [-0.054, 0.502, 0, 0.02],
      [0.069, 0.502, 0, 0.02],
      [0.093, 0.491, 0, 0.018],
      [0.093, 0.456, 0, 0.017],
    ],
    12
  );
  m.box(-0.033, 0.205, 0.123, 0.106, 0.058, 0.007, porcelain, 0, -0.174);
  m.box(-0.044, 0.214, 0.129, 0.063, 0.009, 0.004, wine, 0, -0.174);
}

function waterfront(models: ModelMap) {
  install(models, 'ninePier', (m) => {
    m.course(0, -0.18, 0, 9.995, 0.687, 5.992, 0.083, iron);
    for (let k = 0; k < 5; k++) m.box(-4 + k * 2, 0.55, 0, 1.98, 0.101, 5.986, concrete);
    for (const d of sides) {
      m.box(0, 0.612, d * 2.737, 9.99, 0.022, 0.147, brass);
      for (let k = -4; k <= 4; k++) m.box(k, 0.611, d * 2.936, 0.444, 0.023, 0.051, porcelain);
    }
  });
  install(models, 'nineRails', (m) => {
    for (let k = -5; k < 5; k++) m.box(k + 0.5, 0, 0, 0.273, 0.097, 2.688, cedar);
    for (const d of sides) m.box(0, 0.094, d * 1.129, 10, 0.124, 0.132, steel);
    m.box(0, 4.619, 0, 10, 0.068, 0.067, ink);
  });
  install(models, 'nineGate', (m) => {
    m.box(0, 1.61, 0, 11.7, 3.372, 1.99, iron);
    m.box(0, 3.35, 0, 11.91, 0.296, 2.235, concrete);
    for (let k = -5; k <= 5; k++) {
      m.box(k, 1.683, 0, 0.152, 3.3, 2.22, steel);
      m.box(k, 3.512, 0, 0.549, 0.05, 2.283, brass);
      m.box(k, 2.459, 0, 0.233, 0.095, 2.283, amber);
    }
    for (const d of sides) {
      m.drum(d * 5.496, 1.948, 0, 0.891, 3.972, copper, 12);
      m.drum(d * 5.496, 3.819, 0, 0.921, 0.138, ink, 12);
      m.mast(d * 5.496, 4, 0, 1.829);
    }
  });
  install(models, 'nineArch', (m) => {
    for (let i = 0; i < 16; i++) {
      const a = (i * Math.PI) / 16,
        b = ((i + 1) * Math.PI) / 16;
      m.beam([0, Math.sin(a) * 5, Math.cos(a) * 5], [0, Math.sin(b) * 5, Math.cos(b) * 5], 0.298, steel);
    }
    for (const d of sides) m.box(0, 2.533, d * 4.106, 0.387, 0.512, 0.39, amber);
  });
}

function baths(models: ModelMap) {
  install(models, 'ninePool', (m) => {
    poolDetail(m);
    // The same white lane stripes are seen from above after the flood.
    m.box(0, 0.187, 0, 21, 0.368, 9.012, enamel);
    for (const d of sides) {
      m.box(0, 0.38, d * 1.686, 19.981, 0.045, 0.211, chalk);
      m.box(0, 0.504, d * 4.237, 21, 0.992, 0.487, porcelain);
      m.box(0, 0.793, d * 4.223, 21, 0.076, 0.565, blue);
      m.box(d * 10.671, 0.457, 0, 1.276, 1, 9.021, porcelain);
      for (let j = -10; j <= 10; j++) m.box(j, 0.701, d * 4.227, 0.022, 0.614, 0.54, steel);
      for (let j = -4; j <= 4; j++) m.box(10.012 * d, 0.672, j, 0.038, 0.545, 0.03, steel);
      m.addPipe(
        [
          [9.557, 0.384, 0.412 * d],
          [9.557, 1.168, d * 0.412],
          [9.774, 1.486, d * 0.412],
          [10.189, 1.486, d * 0.412],
          [10.463, 1.236, d * 0.412],
          [10.463, 0.93, d * 0.412],
        ],
        0.041,
        20,
        stainless
      );
    }
    for (let j = 0; j < 3; j++) m.box(9.558, 0.455 + j * 0.263, 0, 0.111, 0.05, 0.881, steel);
  });
  install(models, 'nineBoard', (m) => {
    boardDetail(m);
    m.box(-8, 2.808, 0, 4.986, 0.198, 0.92, porcelain);
    m.box(-8, 2.91, 0, 4.974, 0.037, 0.879, enamel);
    m.box(-9.198, 1.555, 0, 0.545, 2.373, 0.72, blue);
    for (const d of sides) {
      m.box(-10.565, 2.235, d * 0.415, 0.062, 2.914, 0.058, steel);
      m.beam([-10.565, 3.667, d * 0.415], [-8.971, 3.667, d * 0.415], 0.049, steel);
    }
    for (let j = 0; j < 7; j++) m.box(-10.57, 1.112 + j * 0.294, 0, 0.124, 0.038, 0.812, steel);
  });
  install(models, 'nineTiles', (m) => {
    // Vaulted clerestory above the baths, open at eye level.
    m.box(0, 1.436, 0, 4.002, 2.853, 0.368, porcelain);
    for (let k = 0; k < 8; k++) m.box(0, 0.345 + k * 0.31, 0, 4, 0.02, 0.386, steel);
    for (const d of sides) {
      m.box(d * 1.921, 3.684, 0, 0.161, 7.33, 0.563, uniform);
      m.box(d * 0.917, 4.515, 0, 0.051, 3.642, 0.153, iron);
      m.beam([d * 1.91, 5.146, 0], [d * 1.408, 6.143, 0], 0.207, steel);
      m.beam([d * 1.418, 6.145, 0], [d * 0.656, 6.582, 0], 0.213, steel);
    }
    m.box(0, 6.584, 0, 1.318, 0.218, 0.243, steel);
    m.box(0, 7.192, 0, 4.014, 1.002, 0.52, tide);
    m.box(0, 2.862, 0, 4.02, 0.116, 0.691, blue);
  });
}

function screw(m: Workshop, x: number, y: number, z: number, r: number, mat: Paint = gold) {
  disc(m, x, y, z, r, r * 0.46, mat);
  m.box(x, y, z + 0.244 * r, 1.326 * r, 0.171 * r, 0.085 * r, ink, 0, (x + z) * 5);
}

function warningBand(m: Workshop, x: number, y: number, z: number, n: number, step: number) {
  m.box(x, y, z, (n + 1) * step, step * 1.265, 0.009, ink);
  for (let i = 0; i < n; i++)
    m.box(x + (i - (n - 1) / 2) * step, y, z + 0.005, step * 0.47, step * 1.13, 0.003, brass, 0, -0.428);
}

function tooling(m: Workshop, x: number, y: number, z: number, w: number, h: number, d: number, p: Paint) {
  m.addBeveledBox(x, y, z, w, h, d, Math.min(w, h, d) * 0.19, p);
}

// Origin is the contact plane of the workpiece. The two guide bushings
// on the sliding head remain captive on their columns through the stroke.
function foundryPress(m: Workshop) {
  m.course(0, -0.479, 0, 1.446, 0.063, 0.632, 0.057, gasket);
  m.course(0, -0.416, 0, 1.37, 0.119, 0.576, 0.053, tide);
  m.course(0, -0.297, 0, 1.392, 0.034, 0.598, 0.029, iron);
  m.course(0, -0.263, 0, 1.298, 0.033, 0.563, 0.025, steel);
  // Locating plate, up to the underside of the case.
  m.box(0, -0.225, 0, 0.66, 0.01, 0.409, bronze);
  tooling(m, 0, -0.357, 0.291, 0.483, 0.078, 0.018, iron);
  warningBand(m, 0, -0.357, 0.302, 10, 0.036);
  for (const d of sides) {
    const x = d * 0.49;
    m.box(d * 0.225, -0.357, 0.303, 0.009, 0.041, 0.01, steel);
    for (let i = 0; i < 5; i++) m.box(d * (0.306 + i * 0.06), -0.358, 0.291, 0.034, 0.063, 0.012, gasket, 0, 0.167 * d);
    for (const end of sides) {
      m.drum(d * 0.638, -0.403, end * 0.226, 0.023, 0.076, bronze, 6);
      m.drum(d * 0.605, -0.218, end * 0.214, 0.019, 0.022, ink, 6);
    }
    m.drum(x, 0.247, 0, 0.049, 0.954, stainless, 32);
    // Coaxial pedestal and oil seals.
    for (const [y, r, h, p] of [
      [-0.192, 0.101, 0.076, iron],
      [-0.142, 0.087, 0.026, bronze],
      [-0.116, 0.066, 0.027, gasket],
      [0.533, 0.072, 0.031, bronze],
      [0.562, 0.088, 0.031, iron],
      [0.76, 0.085, 0.04, steel],
    ] as const)
      m.drum(x, y, 0, r, h, p, 24);
    m.drum(x, 0.797, 0, 0.065, 0.049, iron, 8);
    m.drum(x, 0.823, 0, 0.042, 0.011, stainless, 20);
    m.box(d * 0.358, -0.184, 0, 0.033, 0.093, 0.398, iron);
    for (const end of sides) m.drum(d * 0.358, -0.135, end * 0.166, 0.011, 0.012, gold, 8);
    // The stationary back column carries the pressure line and shield.
    tooling(m, x, 0.179, -0.164, 0.128, 0.826, 0.112, tide);
    sweep(
      m,
      gasket,
      [
        [x, -0.108, -0.134, 0.022],
        [d * 0.631, 0.029, -0.086, 0.024],
        [d * 0.628, 0.447, -0.088, 0.022],
        [x, 0.645, -0.056, 0.02],
      ],
      12
    );
    for (let j = 0; j < 3; j++) m.drum(d * 0.625, 0.179 + j * 0.037, -0.09, 0.028, 0.014, bronze, 16);
  }
  // Hollow ram housing extends above the fixed bridge.
  tooling(m, 0, 0.654, 0, 1.286, 0.167, 0.347, copper);
  tooling(m, 0, 0.664, 0.174, 1.149, 0.126, 0.034, bronze);
  for (const d of sides) {
    tooling(m, d * 0.282, 0.665, 0.201, 0.293, 0.091, 0.021, iron);
    warningBand(m, d * 0.282, 0.665, 0.214, 5, 0.041);
    for (const a of [0.461, 0.529]) screw(m, d * a, 0.663, 0.195, 0.019, stainless);
    m.box(d * 0.577, 0.661, 0.156, 0.036, 0.062, 0.049, amber);
  }
  m.drum(0, 0.916, 0, 0.151, 0.367, tide, 32);
  for (const y of [0.575, 0.768, 1.093]) {
    m.drum(0, y, 0, 0.177, 0.049, iron, 28);
    m.drum(0, y - 0.03, 0, 0.155, 0.014, bronze, 28);
  }
  m.drum(0, 0.536, 0, 0.099, 0.066, gasket, 28);
  m.drum(0, 1.124, 0, 0.136, 0.028, stainless, 28);
  disc(m, 0, 0.674, 0.198, 0.107, 0.059, gasket);
  disc(m, 0, 0.674, 0.23, 0.097, 0.014, brass);
  disc(m, 0, 0.674, 0.24, 0.082, 0.012, porcelain);
  for (let j = -6; j <= 6; j++) {
    const a = j * 0.369;
    m.box(0.064 * sin(a), 0.674 + 0.064 * cos(a), 0.25, 0.005, 0.016, 0.004, j >= 4 ? scarlet : iron, 0, -a);
  }
  m.box(0.019, 0.695, 0.254, 0.005, 0.062, 0.004, wine, 0, -0.753);
  disc(m, 0, 0.674, 0.259, 0.01, 0.009, iron);
}

function slidingDie(m: Workshop) {
  m.drum(0, 0.023, 0, 0.118, 0.046, iron, 40);
  m.drum(0, 0.052, 0, 0.134, 0.022, bronze, 40);
  m.drum(0, 0.074, 0, 0.127, 0.024, ink, 32);
  tooling(m, 0, 0.117, 0, 0.98, 0.083, 0.176, iron);
  tooling(m, 0, 0.136, 0, 0.323, 0.102, 0.292, tide);
  m.drum(0, 0.209, 0, 0.097, 0.064, bronze, 30);
  m.drum(0, 0.457, 0, 0.073, 0.479, stainless, 36);
  for (const d of sides) {
    const x = d * 0.49;
    m.drum(x, 0.116, 0, 0.083, 0.121, copper, 26);
    for (const y of [0.063, 0.167]) m.drum(x, y, 0, 0.089, 0.023, ink, 24);
    m.drum(x, 0.181, 0, 0.071, 0.013, brass, 22);
    tooling(m, d * 0.312, 0.114, 0.09, 0.214, 0.046, 0.012, steel);
    for (const i of [0.116, 0.263, 0.38]) screw(m, d * i, 0.117, i === 0.116 ? 0.15 : 0.099, 0.011);
  }
}

function graphite(m: Workshop) {
  // Draw from the sharp end so the animator can follow the paper.
  m.drum(0, 0.004, 0, 0.0027, 0.008, ink, 10, 0.0006);
  m.drum(0, 0.017, 0, 0.0091, 0.019, porcelain, 12, 0.0027);
  m.drum(0, 0.115, 0, 0.0096, 0.178, yolk, 6);
  for (let i = 0; i < 6; i++) {
    const a = (i * PI) / 3;
    m.box(0.0094 * sin(a), 0.116, 0.0094 * cos(a), 0.001, 0.168, 0.001, brass, a);
  }
  m.drum(0, 0.213, 0, 0.01, 0.023, stainless, 20);
  for (let i = 0; i < 4; i++) m.drum(0, 0.206 + 0.0047 * i, 0, 0.0104, 0.0017, iron, 18);
  m.drum(0, 0.228, 0, 0.0094, 0.012, wine, 20);
}

function rubbingDesk(m: Workshop) {
  const slate = paint([0.156, 0.213, 0.291]);
  tooling(m, 0, -0.013, 0, 0.926, 0.061, 0.694, ink);
  tooling(m, 0, 0.004, 0, 0.912, 0.034, 0.68, slate);
  for (const d of sides) {
    tooling(m, 0, 0.029, d * 0.196, 0.857, 0.021, 0.035, bronze);
    m.box(0, 0.04, d * 0.197, 0.815, 0.002, 0.007, gold);
    tooling(m, d * 0.283, 0.031, 0, 0.028, 0.021, 0.339, gasket);
    for (const k of sides) {
      m.drum(d * 0.4, 0.041, k * 0.197, 0.009, 0.008, steel, 10);
      m.drum(d * 0.284, 0.043, k * 0.142, 0.008, 0.007, brass, 8);
      m.drum(d * 0.417, 0.022, k * 0.292, 0.019, 0.008, gasket, 16);
      m.drum(d * 0.417, 0.028, k * 0.292, 0.013, 0.007, stainless, 6);
    }
    for (let i = 0; i < 13; i++) m.plate(d * 0.349, 0.022, 0.126 - i * 0.021, 0.072, 0.009, ink, true);
  }
  for (let i = 0; i < 35; i++) {
    const r = 0.003 + 0.003 * (1 + cos(13 * i));
    const z = (i % 2 ? 1 : -1) * (0.153 + 0.114 * sin(i * 3.017) ** 2);
    if (Math.abs(Math.abs(z) - 0.196) > 0.024)
      oval(m, lens, 0.373 * sin(i * 7.106), 0.022, z, r * 1.37, r * 0.49, r, 9);
  }
}

// Both impressions use exactly the same bell outline. The ticket one is
// printed in ink. The case receives a brass lip around the darker relief.
function impression(m: Workshop, x: number, y: number, z: number, k: number, p: Paint) {
  const contour = [
    [-0.046, 0.018],
    [-0.043, 0.031],
    [-0.036, 0.045],
    [-0.029, 0.053],
    [-0.018, 0.058],
    [0.001, 0.061],
    [0.014, 0.067],
    [0.021, 0.075],
    [0.029, 0.096],
    [0.031, 0.103],
    [0.036, 0.103],
    [0.039, 0.097],
  ];
  for (let i = 1; i < contour.length; i++) {
    const [a, w] = contour[i - 1],
      [b, d] = contour[i];
    m.addQuad(
      [x - (w * k) / 2, y, z + a * k],
      [x + (w * k) / 2, y, z + a * k],
      [x + (d * k) / 2, y, z + b * k],
      [x - (d * k) / 2, y, z + b * k],
      p,
      [0, 1, 0]
    );
  }
  m.drum(x, y - 0.0004, z - 0.049 * k, 0.008 * k, 0.0012, p, 18);
  m.drum(x, y - 0.0004, z + 0.045 * k, 0.0115 * k, 0.0012, p, 20);
}

function seal(m: Workshop) {
  impression(m, 0, 0.0002, 0, 1.663, gold);
  impression(m, 0, 0.0014, 0, 1.602, leather);
  impression(m, 0.001, 0.0026, 0, 1.544, ink);
  m.plate(0, 0.0032, 0.041, 0.129, 0.0041, bronze, true);
  m.plate(0, 0.0032, 0.035, 0.114, 0.0022, gold, true);
  m.drum(0, 0.003, -0.077, 0.006, 0.001, gold, 18);
  sweep(
    m,
    gold,
    [
      [-0.027, 0.0033, -0.043, 0.001],
      [-0.033, 0.0033, -0.03, 0.003],
      [-0.035, 0.0033, -0.007, 0.001],
    ],
    7
  );
}

function freightTicket(m: Workshop) {
  // Cut out each hole all the way through the stock. The pitch and centre
  // line of the die match the travelling points of light on the route map.
  const paper = paint([0.919, 0.851, 0.674]),
    bevel = paint([0.584, 0.381, 0.182]);
  const pitch = 0.041,
    half = pitch / 2,
    z = 0.029;
  const stock = (l: number, r: number, a: number, b: number) =>
    m.box((l + r) / 2, 0, (a + b) / 2, r - l, 0.008, b - a, paper);
  stock(-0.23, -0.096 - half, -0.1, 0.1);
  stock(0.191 + half, 0.23, -0.1, 0.1);
  stock(-0.096 - half, 0.191 + half, -0.1, z - half);
  stock(-0.096 - half, 0.191 + half, z + half, 0.1);
  for (let i = 0; i < 8; i++) {
    const x = -0.096 + pitch * i;
    for (const d of sides) {
      surface(
        m,
        paper,
        24,
        1,
        (u, v) => {
          const a = u * tau,
            l = sin(a),
            f = cos(a);
          const radius = (1 - v) * 0.013 + (v * half) / Math.max(Math.abs(l), Math.abs(f));
          return [x + radius * l, 0.004 * d, z + radius * f];
        },
        true,
        d > 0
      );
      surface(
        m,
        bevel,
        24,
        1,
        (u, v) => [
          x + (0.0108 + v * 0.0022) * sin(tau * u),
          d * (0.0029 + 0.0011 * v),
          z + (0.0108 + v * 0.0022) * cos(tau * u),
        ],
        true,
        d > 0
      );
    }
    surface(
      m,
      ink,
      24,
      1,
      (u, v) => [x + 0.0108 * sin(tau * u), 0.0058 * (v - 0.5), z + 0.0108 * cos(tau * u)],
      true,
      true
    );
  }
  // Perforated tear strip, double-line border, pressed date stamp, weight
  // scale and registration ticks. Keep the Bell readable from either angle.
  const rule = (x: number, z: number, w: number, h: number, p: Paint, y = 0.00445) => m.plate(x, y, z, w, h, p, true);
  for (const d of sides) {
    rule(0, d * 0.087, 0.434, 0.0028, tide);
    rule(0, d * 0.081, 0.425, 0.0009, bronze);
    rule(d * 0.216, 0, 0.0024, 0.175, tide);
    for (let i = 0; i < 17; i++) rule(d * 0.224, i * 0.011 - 0.088, 0.002, 0.005, bevel);
  }
  rule(-0.115, 0, 0.0018, 0.158, bronze);
  rule(0.047, -0.01, 0.309, 0.0021, tide);
  rule(0.047, 0.061, 0.309, 0.0018, tide);
  for (let i = 0; i < 21; i++) {
    const x = -0.098 + i * 0.009;
    rule(x, -0.023, 0.0018, i % 5 === 0 ? 0.02 : 0.011, iron);
    rule(x, -0.052, i % 4 === 1 ? 0.0052 : 0.0022, i % 3 === 2 ? 0.025 : 0.036, uniform);
  }
  rule(0.154, -0.043, 0.097, 0.054, blue);
  rule(0.154, -0.036, 0.088, 0.032, warmWhite, 0.00468);
  for (let i = 0; i < 6; i++)
    for (let j = 0; j < 2; j++)
      rule(0.119 + i * 0.014, -0.044 + j * 0.014, 0.0092, 0.0097, i === 4 && j === 0 ? wine : lapis, 0.00499);
  rule(-0.163, 0.066, 0.058, 0.0025, bronze);
  impression(m, -0.164, 0.0048, 0, 0.928, ink);
}

function punch(m: Workshop) {
  m.course(0, 0, 0, 0.596, 0.042, 0.467, 0.031, ink);
  tooling(m, 0, 0.157, 0, 0.591, 0.286, 0.448, wine);
  tooling(m, 0, 0.161, 0.224, 0.265, 0.164, 0.014, bronze);
  tooling(m, 0, 0.162, 0.232, 0.237, 0.139, 0.011, iron);
  for (let i = 0; i < 8; i++) {
    const x = (i - 3.5) * 0.025;
    m.box(x, 0.167, 0.24, 0.014, 0.094, 0.007, gasket);
    m.box(x, 0.166 + sin(i) * 0.032, 0.244, 0.014, 0.006, 0.004, amber);
  }
  // Slide table at +.379 supports the sheet over its entire travel.
  tooling(m, 0, 0.322, 0.105, 0.651, 0.06, 0.659, iron);
  tooling(m, 0, 0.364, 0.199, 0.524, 0.03, 0.582, gasket);
  tooling(m, 0, 0.555, -0.125, 0.589, 0.392, 0.187, uniform);
  for (const d of sides) {
    tooling(m, d * 0.264, 0.544, 0.091, 0.062, 0.411, 0.283, bronze);
    tooling(m, d * 0.266, 0.499, 0.207, 0.068, 0.245, 0.073, iron);
    tooling(m, d * 0.249, 0.379, 0.321, 0.026, 0.023, 0.276, brass);
    for (const h of [0.421, 0.584, 0.691]) screw(m, d * 0.267, h, 0.243, 0.013);
    m.addCylinder(d * 0.184, 0.594, 0.076, 0.092, 0.092, 0.032, 28, { ...ink, axis: 'x' });
    m.addCylinder(d * 0.22, 0.594, 0.076, 0.047, 0.047, 0.066, 22, { ...stainless, axis: 'x' });
    m.addCylinder(d * 0.201, 0.594, 0.076, 0.072, 0.072, 0.008, 26, { ...bronze, axis: 'x' });
    screw(m, d * 0.3, 0.327, 0.431, 0.013, bronze);
    for (let i = 0; i < 6; i++) {
      const x = d * (0.063 + 0.024 * i);
      m.drum(x, 0.387 + (i % 3) * 0.004, 0.143 + 0.045 * cos(i * 4), 0.012, 0.004, porcelain, 18);
    }
  }
  tooling(m, 0, 0.763, 0, 0.672, 0.084, 0.528, bronze);
  tooling(m, 0, 0.799, -0.01, 0.619, 0.049, 0.457, iron);
  tooling(m, 0, 0.763, 0.263, 0.581, 0.047, 0.012, gold);
  for (const d of sides) screw(m, d * 0.261, 0.763, 0.271, 0.01, bronze);
  m.addCylinder(0, 0.594, 0.076, 0.074, 0.074, 0.369, 36, { ...cedar, axis: 'x' });
  for (let j = -3; j <= 3; j++)
    m.addCylinder(j * 0.051, 0.594, 0.076, 0.076, 0.076, 0.005, 32, { ...leather, axis: 'x' });
}

function feed(m: Workshop) {
  m.addCylinder(0, 0, 0, 0.032, 0.032, 0.483, 26, { ...stainless, axis: 'x' });
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.049;
    m.addCylinder(x, 0, 0, 0.047, 0.047, 0.035, 28, { ...bronze, axis: 'x' });
    for (let j = 0; j < 14; j++) {
      const a = (tau * (j + 0.211 * (i % 2))) / 14;
      m.addBeveledBox(x, -0.049 * sin(a), 0.049 * cos(a), 0.031, 0.011, 0.015, 0.002, { ...gold, rot: [a, 0, 0] });
    }
  }
}

function clockFace(m: Workshop) {
  for (const [z, r, h, p] of [
    [0, 0.505, 0.119, ink],
    [0.063, 0.483, 0.029, bronze],
    [0.081, 0.467, 0.031, brass],
    [0.093, 0.452, 0.024, ink],
    [0.102, 0.431, 0.016, paint([0.97, 0.901, 0.679], 0.14)],
  ] as const)
    m.addCylinder(0, 0, z, r, r, h, 64, { ...p, axis: 'z' });
  for (let k = 0; k < 60; k++) {
    const a = (k * tau) / 60,
      r = k % 5 === 0 ? 0.369 : 0.397;
    m.box(
      r * sin(a),
      r * cos(a),
      0.115,
      k % 5 === 0 ? 0.024 : 0.008,
      k % 5 === 0 ? 0.067 : 0.019,
      0.009,
      uniform,
      0,
      -a
    );
  }
  for (let i = 0; i < 8; i++) {
    const a = ((i + 0.5) * PI) / 4;
    screw(m, 0.46 * sin(a), 0.46 * cos(a), 0.101, 0.011, bronze);
  }
  disc(m, 0, 0, 0.138, 0.038, 0.031, bronze);
  disc(m, 0, 0, 0.155, 0.018, 0.011, gold);
}

function ticketHead(m: Workshop) {
  tooling(m, 0, 0, 0, 0.441, 0.111, 0.09, bronze);
  tooling(m, 0, 0.006, 0.043, 0.424, 0.079, 0.018, brass);
  m.box(0, -0.05, 0, 0.43, 0.016, 0.092, ink);
  for (const d of sides) {
    screw(m, 0.191 * d, 0.011, 0.057, 0.011);
    m.drum(d * 0.198, 0.063, 0, 0.013, 0.034, steel, 14);
  }
  for (let i = 0; i < 8; i++) {
    const x = -0.096 + i * 0.041;
    disc(m, x, 0.005, 0.055, 0.012, 0.007, bronze);
    disc(m, x, 0.005, 0.06, 0.008, 0.005, gasket);
    m.addCylinder(x, -0.064, 0, 0.011, 0.01, 0.014, 18, iron);
  }
  impression(m, -0.161, 0.057, 0, 0.69, ink);
  for (let i = 0; i < 3; i++) m.box(-0.16, 0.021 - i * 0.017, 0.053, 0.051 - i * 0.006, 0.005, 0.004, copper);
}

function paperTail(m: Workshop) {
  const strip = (u: number, v: number): Point => [
    (u - 0.5) * 0.082 + 0.004 * sin(19 * v) * v,
    (v - 0.5) * 0.131 + (0.009 * sin(14 * u) + 0.004 * sin(43 * u)) * (1 - v) ** 5,
    0.014 * sin(v * 7.922) + 0.004 * cos(u * 3.634) - 0.003,
  ];
  surface(m, porcelain, 21, 13, strip, false);
  surface(m, warmWhite, 21, 13, strip, false, true);
}

function seatTrim(m: Workshop, x: number, d: number) {
  for (const k of sides) {
    const sx = x + k * 0.362;
    m.box(sx, 1.106, d * 0.958, 0.004, 0.002, 0.426, tide);
    m.box(sx, 1.313, d * 1.157, 0.007, 0.388, 0.005, blue);
    for (let j = 0; j < 14; j++) m.plate(sx + k * 0.007, 1.106, d * (0.758 + j * 0.029), 0.0026, 0.014, steel, true);
  }
  for (const y of [0.994, 1.04]) m.box(x, y, d * 0.671, 0.731, 0.007, 0.007, uniform);
  m.box(x, 1.106, d * 0.75, 0.721, 0.003, 0.007, tide);
  for (let j = 0; j < 20; j++) m.plate(x - 0.349 + j * 0.037, 1.106, d * 0.742, 0.021, 0.003, steel, true);
  m.box(x, 0.972, d * 0.94, 0.839, 0.037, 0.494, iron);
}

function poolDetail(m: Workshop) {
  // Fired tiles, seams and T-shaped lane markers below the waterline.
  for (let i = 0; i < 39; i++) m.plate(-9.5 + i * 0.5, 0.374, 0, 0.009, 8, blue, true);
  for (let i = -7; i <= 7; i++) m.plate(0, 0.374, 0.5 * i, 20, 0.011, tide, true);
  for (const d of sides) {
    for (const x of [-9.315, 9.315]) {
      m.plate(x, 0.404, d * 1.686, 0.204, 1.192, chalk, true);
      for (let k = 0; k < 3; k++) m.plate(x + d * (0.231 + 0.153 * k), 0.404, d * 1.686, 0.009, 0.207, blue, true);
    }
    for (let j = -18; j <= 18; j++) m.plate(j * 0.5, 0.403, d * 1.686, 0.008, 0.209, steel, true);
    for (let i = -9; i <= 9; i++) {
      m.plate(i + 0.01, 1.005, 4.212 * d, 0.946, 0.376, i % 3 === 0 ? chalk : porcelain, true);
      for (let k = 0; k < 4; k++) m.plate(i + 0.185 * k - 0.266, 1.007, 4.286 * d, 0.086, 0.123, iron, true);
    }
    for (let k = 0; k < 3; k++) m.box(9.994 * d, 0.521 + 0.145 * k, 0, 0.023, 0.009, 7.96, steel);
    m.drum(10.463, 0.98, d * 0.412, 0.119, 0.063, iron, 20);
    m.drum(10.463, 1.015, d * 0.412, 0.086, 0.026, stainless, 20);
  }
}

function boardDetail(m: Workshop) {
  for (const d of sides) {
    m.box(-8.019, 2.827, 0.462 * d, 4.901, 0.033, 0.009, blue);
    m.box(-8.057, 2.929, 0.403 * d, 4.893, 0.004, 0.024, chalk);
    for (let i = 0; i < 8; i++) {
      const x = -9.91 + i * 0.579;
      screw(m, x, 2.806, d * 0.466, 0.026, stainless);
    }
    m.box(-9.199, 1.578, d * 0.37, 0.164, 2.209, 0.041, steel);
    m.beam([-9.014, 1.724, d * 0.276], [-7.597, 2.706, d * 0.276], 0.085, steel);
    m.drum(-9.199, 2.633, d * 0.349, 0.158, 0.149, iron, 16);
  }
  for (let i = 0; i < 19; i++) m.plate(-5.612 - 0.068 * i, 2.93, 0, 0.013, 0.73, tide, true);
  m.plate(-5.558, 2.93, 0, 0.08, 0.902, brass, true);
}

function ticketing(models: ModelMap) {
  install(models, 'nineTicket', freightTicket);
  install(models, 'nineSeal', seal);
  install(models, 'ninePunch', punch);
  install(models, 'nineFeed', feed);
  install(models, 'nineTicketHead', ticketHead);
  install(models, 'ninePaperTail', paperTail);
  install(models, 'nineDial', clockFace);
}

export function prologueModels(models: ModelMap) {
  cast(models);
  carParts(models);
  waterfront(models);
  baths(models);
  ticketing(models);
  install(models, 'ninePress', foundryPress);
  install(models, 'nineDie', slidingDie);
  install(models, 'nineDesk', rubbingDesk);
  install(models, 'ninePencil', graphite);
  install(models, 'nineViaduct', elevatedLine);
  install(models, 'nineTunnel', tunnel);
  install(models, 'nineBellFlowers', bellFlowers);
  install(models, 'ninePowerPlug', powerPlug);
  install(models, 'nineSurveyBoard', surveyBoard);
  install(models, 'nineChalk', surveyChalk);
  install(models, 'nineBellHammer', bellHammer);
  install(models, 'nineRadioBox', chestRadio);
}

function bellFlowers(m: Workshop) {
  const stem = paint([0.16, 0.52, 0.34], 0.12),
    leaf = paint([0.24, 0.66, 0.4], 0.16),
    petal = paint([0.98, 0.93, 0.85], 0.36),
    heart = paint([1, 0.8, 0.28], 0.48);
  const blooms: readonly [number, number, number, number][] = [
    [-0.14, 0.22, -0.04, 1.05],
    [-0.07, 0.29, 0.03, 0.92],
    [0.0, 0.33, -0.02, 1.1],
    [0.08, 0.28, 0.04, 0.95],
    [0.15, 0.21, -0.03, 1.0],
    [-0.04, 0.24, -0.08, 0.85],
    [0.06, 0.23, -0.07, 0.88],
  ];
  for (let i = 0; i < blooms.length; i++) {
    const [bx, by, bz, sc] = blooms[i];
    sweep(
      m,
      stem,
      [
        [bx * 0.2, 0, bz * 0.2, 0.008],
        [bx * 0.58, by * 0.52, bz * 0.55, 0.0065],
        [bx, by, bz, 0.005],
      ],
      6
    );
    // Two slender curved leaves partway up the stem
    const lx = bx * 0.55,
      ly = by * 0.45,
      lz = bz * 0.55;
    m.addBeveledBox(lx + (i % 2 ? 0.032 : -0.032), ly + 0.015, lz + 0.01, 0.056, 0.008, 0.022, 0.003, {
      ...leaf,
      rot: [0.15, i * 0.7, i % 2 ? 0.42 : -0.42],
    });
    // Six-petal blossom cup facing slightly forward
    oval(m, heart, bx, by + 0.01, bz + 0.006, 0.016 * sc, 0.016 * sc, 0.012 * sc, 10);
    for (let p = 0; p < 6; p++) {
      const a = (p * tau) / 6 + i * 0.4;
      oval(
        m,
        petal,
        bx + Math.cos(a) * 0.026 * sc,
        by + 0.012 + Math.sin(a) * 0.024 * sc,
        bz + 0.005 + Math.cos(a * 2) * 0.004,
        0.018 * sc,
        0.015 * sc,
        0.009 * sc,
        10
      );
    }
  }
}

function powerPlug(m: Workshop) {
  const coreGlow = paint([0.24, 0.96, 0.74], 0.55);
  // Heavy brass/steel cylindrical grounding coupler with insulated collar & contact spike
  m.drum(0, 0.09, 0, 0.095, 0.045, iron, 18);
  m.drum(0, 0.04, 0, 0.078, 0.06, bronze, 18);
  m.drum(0, 0.008, 0, 0.068, 0.022, coreGlow, 18);
  m.addCylinder(0, -0.028, 0, 0.052, 0.022, 0.052, 16, steel);
  for (let i = 0; i < 4; i++) {
    const a = (i * PI) / 2 + PI / 4;
    m.box(Math.cos(a) * 0.088, 0.062, Math.sin(a) * 0.088, 0.024, 0.062, 0.024, brass, a);
  }
  m.drum(0, 0.132, 0, 0.046, 0.05, steel, 14);
}

function surveyBoard(m: Workshop) {
  const slate = paint([0.11, 0.14, 0.18]),
    crimson = paint([0.78, 0.14, 0.09]),
    chalkCol = paint([0.93, 0.95, 0.91], 0.08);
  // Tripod legs with brass feet and hub collar
  m.drum(0, 1.24, 0, 0.11, 0.08, brass, 16);
  for (let j = 0; j < 3; j++) {
    const a = (j * tau) / 3 + 0.4;
    const fx = 0.52 * Math.cos(a),
      fz = 0.52 * Math.sin(a);
    m.beam([0, 1.22, 0], [fx, 0.04, fz], 0.042, copper);
    m.drum(fx, 0.03, fz, 0.055, 0.06, iron, 10);
  }
  // Calibrated survey board & top level/sight tube
  m.addBeveledBox(0, 1.48, 0, 0.56, 0.39, 0.09, 0.018, iron);
  m.addBeveledBox(0, 1.48, 0.046, 0.49, 0.33, 0.02, 0.008, slate);
  // Left transit gauge strip + right red day-tally plate
  m.addBeveledBox(-0.135, 1.48, 0.058, 0.16, 0.27, 0.012, 0.004, bronze);
  m.box(-0.135, 1.48, 0.065, 0.12, 0.22, 0.006, chalkCol);
  for (let k = 0; k < 5; k++) m.box(-0.135, 1.39 + k * 0.044, 0.07, 0.09, 0.008, 0.004, ink);
  m.addBeveledBox(0.085, 1.48, 0.058, 0.23, 0.28, 0.014, 0.004, crimson);
  // Top brass optical sight scope
  m.addCylinder(-0.08, 1.72, 0, 0.036, 0.036, 0.34, 16, { ...brass, axis: 'x' });
  m.drum(-0.18, 1.72, 0, 0.042, 0.03, iron, 16);
  m.drum(0.06, 1.72, 0, 0.044, 0.032, iron, 16);
  for (const d of sides) m.box(d * 0.09, 1.68, 0, 0.026, 0.05, 0.036, iron);
}

function surveyChalk(m: Workshop) {
  const chalkMat = paint([0.96, 0.97, 0.93], 0.12);
  // Gripped chalk stick extending forward along -Z / +Y from wrist
  m.addCylinder(0, 0, -0.055, 0.013, 0.01, 0.13, 10, { ...chalkMat, axis: 'z' });
  m.addCylinder(0, 0, 0.012, 0.016, 0.016, 0.038, 10, { ...brass, axis: 'z' });
}

function bellHammer(m: Workshop) {
  // Pivot axle + forged striker rod + rounded brass mallet head whose gold face
  // reaches local (0.246, 0.195, 0) to kiss the bell sound bow at roll = -7.5 deg.
  m.addCylinder(0, 0, 0, 0.028, 0.028, 0.076, 14, { ...iron, axis: 'z' });
  m.beam([0, 0, 0], [0.188, 0.195, 0], 0.024, steel);
  m.addCylinder(0.188, 0.195, 0, 0.042, 0.04, 0.096, 16, { ...brass, axis: 'x' });
  m.addCylinder(0.238, 0.195, 0, 0.036, 0.024, 0.018, 16, { ...gold, axis: 'x' });
  m.addCylinder(0.136, 0.195, 0, 0.036, 0.028, 0.018, 16, { ...bronze, axis: 'x' });
}

function chestRadio(m: Workshop) {
  // Recessed brass-bezeled chest transceiver housing & speaker grille
  m.addBeveledBox(0, 0, 0, 0.22, 0.305, 0.075, 0.012, iron);
  m.addBeveledBox(0, 0, 0.038, 0.19, 0.275, 0.012, 0.006, bronze);
  m.box(0, -0.045, 0.046, 0.155, 0.135, 0.008, ink);
  for (let k = 0; k < 6; k++) m.box(0, -0.095 + k * 0.021, 0.052, 0.138, 0.008, 0.006, brass);
  m.box(0, 0.072, 0.046, 0.155, 0.072, 0.008, gasket);
  for (const d of sides) {
    screw(m, d * 0.088, 0.126, 0.046, 0.007, gold);
    screw(m, d * 0.088, -0.126, 0.046, 0.007, gold);
  }
}

// Both railheads, the pickup wire and the wheelbase follow one centreline.
// The break into the bend is beyond the bath windows, clear of their piers.
function elevatedLine(m: Workshop) {
  for (let i = -24; i <= 24; i++) {
    const angle = (Math.sign(i) * Math.max(0, Math.abs(i) - 11)) / 15;
    const x = i >= -11 && i <= 11 ? i : Math.sign(i) * 11 + 15 * Math.sin(angle);
    const z = 15 * (Math.cos(angle) - 1);
    const c = Math.cos(angle),
      sn = Math.sin(angle);
    m.box(x, -0.16, z, 1.151, 0.309, 3.541, iron, angle);
    if (i % 5 === 0) {
      m.box(x, -1.304, z, 0.496, 2.245, 2.316, concrete, angle);
      m.box(x, -0.548, z, 0.557, 0.517, 3.57, steel, angle);
    }
    m.box(x, -0.002, z, 0.258, 0.107, 2.589, cedar, angle);
    m.box(x, 4.619, z, 1.045, 0.056, 0.063, ink, angle);
    for (const d of sides) {
      m.box(x + sn * d * 1.129, 0.093, z + c * d * 1.129, 1.093, 0.114, 0.125, steel, angle);
      m.box(x + sn * d * 1.761, -0.14, z + c * d * 1.761, 0.371, 0.076, 0.059, i % 4 ? brass : amber, angle);
    }
  }
}

function tunnel(m: Workshop) {
  for (let i = 0; i < 32; i++) {
    const a = ((i + 0.5) * Math.PI) / 32;
    m.box(0, Math.sin(a) * 5.153, Math.cos(a) * 5.153, 29.017, 0.528, 0.18, i % 4 ? uniform : iron, 0, 0, -a);
  }
  for (const d of sides) {
    m.box(0, 0.642, d * 4.351, 28.889, 1.258, 1.247, iron);
    m.box(0, 1.289, d * 3.836, 28.886, 0.063, 0.051, amber);
    for (let i = -4; i <= 4; i++) m.box(i * 3.04, 3.226, d * 3.77, 2.327, 0.061, 0.061, i % 3 ? copper : amber);
  }
}
