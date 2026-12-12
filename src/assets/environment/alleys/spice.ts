import { type MeshVec3 } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
  cedar,
  copper,
  ink,
  iron,
  light,
  lime,
  moss,
  paint,
  porcelain,
  type Paint,
  type Workshop,
} from '../workshop.js';
import { awning, cinnabar, foldingDoors, indigo, jade, rearWindows, rose, saffron } from './details.js';

const sandstone = paint([0.859, 0.604, 0.353]);

function domedRoof(m: Workshop, x: number, y: number, z: number, r: number, color: Paint) {
  m.drum(x, y + r * 0.115, z, r, 0.23 * r, brass, 12, r * 0.95);
  const profile = [
    [0.23, 0.995],
    [0.577, 0.924],
    [0.841, 0.716],
    [1.022, 0.387],
    [1.261, 0.071],
  ];
  for (let i = 1; i < profile.length; i++) {
    const [lo, a] = profile[i - 1],
      [hi, b] = profile[i];
    m.addPrism(x, y + r * (hi + lo) * 0.5, z, 12, r * b, r * a, r * (hi - lo), {
      ...color,
      capTop: false,
      capBottom: false,
    });
  }
  m.drum(x, y + r * 1.425, z, 0.014, r * 0.412, brass, 6, r * 0.132);
  m.drum(x, y + r * 1.626, z, r * 0.064, r * 0.096, light, 6);
}

// A vaulted aisle is built as transverse fabric strips. The sawtooth fringe
// and the striping continue around the vault to the far side of the stall.
function vault(m: Workshop, x: number, y: number, z: number, w: number, d: number, h: number, color: Paint) {
  const pos = (i: number, depth: number): MeshVec3 => {
    const t = (Math.PI * i) / 8;
    return [x - Math.cos(t) * w * 0.5, y + Math.sin(t) * h, z + depth * d * 0.5];
  };
  for (let i = 0; i < 8; i++) {
    const a = pos(i, 1),
      b = pos(i + 1, 1),
      c = pos(i + 1, -1),
      e = pos(i, -1);
    const cloth = i % 2 ? porcelain : color;
    m.addQuad(a, b, c, e, cloth);
    m.addQuad(a, e, c, b, cloth);
    m.addTriangle(a, [(a[0] + b[0]) * 0.5, (a[1] + b[1]) * 0.5 - 0.166, a[2]], b, null, null, null, cloth);
    m.addTriangle(c, [(c[0] + e[0]) * 0.5, (c[1] + e[1]) * 0.5 - 0.166, c[2]], e, null, null, null, cloth);
  }
  for (const sign of [-1, 1]) {
    const side = x + sign * (w * 0.5 - 0.026);
    m.box(side, y, z, 0.063, 0.063, d + 0.058, brass);
    for (const end of [-1, 1]) m.box(side, (y + 0.17) * 0.5, z + end * d * 0.436, 0.078, y - 0.17, 0.084, cedar);
  }
}

function bowl(m: Workshop, x: number, y: number, z: number, r: number, dye: Paint) {
  m.drum(x, y + r * 0.379, z, r, r * 0.76, cedar, 7, r * 0.638);
  m.drum(x, y + r * 0.802, z, r * 1.04, r * 0.132, brass, 7);
  m.drum(x, y + r * 1.235, z, r * 0.092, r * 0.76, dye, 7, r * 0.956);
}

function counter(m: Workshop, x: number, z: number, w: number, spices: Paint[]) {
  m.box(x, 0.334, z, w, 0.329, 0.409, cedar);
  m.box(x, 0.517, z, w + 0.059, 0.067, 0.458, sandstone);
  const pitch = w / spices.length;
  for (let i = 0; i < spices.length; i++) {
    const px = x + pitch * (i + 0.5 - spices.length / 2);
    m.plate(px, 0.341, z + 0.211, pitch * 0.783, 0.192, spices[i]);
    bowl(m, px, 0.551, z, pitch * 0.428, spices[i]);
  }
}

function exchange(m: Workshop) {
  m.foot(2.217, 2.094);
  m.course(0, 0.17, -0.189, 2.041, 1.462, 1.691, 0.199, sandstone);
  rearWindows(m, 0, 0.897, -1.035, 1.445, 0.571, 6);
  m.course(0, 1.543, -0.189, 2.154, 0.177, 1.824, 0.205, copper);
  foldingDoors(m, 0, 0.827, 0.667, 1.593, 1.253, 6, cedar, light);
  m.drum(0, 2.376, -0.119, 0.856, 1.321, porcelain, 12, 0.964);
  for (let i = 0; i < 12; i++) {
    const t = ((i + 0.5) * Math.PI) / 6;
    m.box(Math.sin(t) * 0.896, 2.343, -0.119 + Math.cos(t) * 0.896, 0.241, 0.982, 0.114, indigo, t);
    m.box(Math.sin(t) * 0.961, 2.359, -0.119 + Math.cos(t) * 0.961, 0.101, 0.712, 0.041, amber, t);
  }
  domedRoof(m, 0, 2.981, -0.119, 1.026, jade);
  awning(m, 0, 1.456, 0.661, 1.819, 0.487, cinnabar, saffron);
  counter(m, 0, 0.868, 1.627, [saffron, rose, moss, cinnabar]);
}

function caravanserai(m: Workshop) {
  m.foot(1.963, 1.883);
  m.box(0, 1.042, -0.461, 1.789, 1.756, 0.901, sandstone);
  rearWindows(m, 0, 1.121, -0.912, 1.613, 0.804, 5, jade);
  m.box(0, 1.965, -0.461, 1.881, 0.147, 0.971, copper);
  foldingDoors(m, 0, 0.838, -0.003, 1.416, 1.252, 5);
  for (const side of [-1, 1]) {
    const x = side * 0.686;
    m.box(x, 1.567, -0.557, 0.487, 2.804, 0.608, porcelain);
    m.box(x, 2.867, -0.56, 0.579, 0.097, 0.708, cedar);
    m.plate(x, 2.446, -0.243, 0.21, 0.612, jade);
    domedRoof(m, x, 2.946, -0.561, 0.362, indigo);
    m.box(x, 0.371, 0.461, 0.347, 0.422, 0.869, copper);
    for (const i of [-1, 0, 1]) m.box(x, 0.625, 0.461 + i * 0.276, 0.377, 0.103, 0.213, i ? rose : jade);
  }
  vault(m, 0, 1.375, 0.442, 1.762, 1.031, 0.592, cinnabar);
  m.box(0, 2.297, -0.576, 0.882, 0.533, 0.454, copper);
  m.plate(0, 2.282, -0.341, 0.689, 0.312, ink);
  m.plate(0, 2.292, -0.336, 0.471, 0.093, amber);
}

function pepperHall(m: Workshop) {
  m.foot(1.994, 1.952);
  for (let k = 0; k < 3; k++) {
    const y = 0.17 + k * 0.918,
      z = 0.478 - 0.176 * k;
    m.box(0, y + 0.459, (z - 0.884) * 0.5, 1.764, 0.918, z + 0.884, k % 2 ? porcelain : sandstone);
    rearWindows(m, 0, y + 0.486, -0.884, 1.521, 0.473, 6, k % 2 ? jade : amber);
    foldingDoors(m, 0, y + 0.422, z + 0.006, 1.631, 0.744, 7, iron);
    m.box(0, y + 0.892, (z - 0.884) * 0.5, 1.882, 0.087, z + 0.982, copper);
    awning(m, 0, y + 0.797, z, 1.796, 0.451, k % 2 ? jade : cinnabar, saffron);
  }
  vault(m, 0, 3.172, -0.276, 1.612, 1.147, 0.573, saffron);
  counter(m, 0, 0.784, 1.582, [moss, cinnabar, saffron]);
}

function pottery(m: Workshop) {
  m.foot(1.931, 1.861);
  m.box(0, 0.92, -0.557, 1.733, 1.501, 0.641, sandstone);
  rearWindows(m, 0, 0.992, -0.878, 1.178, 0.583, 4);
  m.box(0, 1.695, -0.567, 1.886, 0.109, 0.706, cedar);
  m.box(0, 0.873, -0.22, 1.487, 1.124, 0.057, ink);
  awning(m, 0, 1.566, -0.239, 1.831, 1.099, jade);
  for (const side of [-1, 1]) m.box(side * 0.827, 0.633, 0.807, 0.058, 0.974, 0.073, copper);
  m.box(0, 0.331, 0.614, 1.69, 0.314, 0.493, cedar);
  m.box(0, 0.518, 0.614, 1.737, 0.076, 0.511, brass);
  const colors = [indigo, cinnabar, jade, porcelain];
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 0.416,
      r = i % 2 ? 0.184 : 0.163;
    m.drum(x, 0.669, 0.608, r, 0.227, colors[i], 8, r * 0.538);
    m.drum(x, 0.844, 0.608, r * 0.379, 0.126, colors[i], 8, r);
    m.drum(x, 0.94, 0.608, r * 0.506, 0.068, brass, 8, r * 0.368);
    m.plate(x, 1.228, -0.174, 0.266, 0.191, colors[i]);
  }
  domedRoof(m, 0, 1.741, -0.558, 0.319, copper);
}

function fruitArcade(m: Workshop) {
  m.foot(1.916, 1.93);
  for (const side of [-1, 1]) {
    const x = 0.476 * side;
    vault(m, x, 1.329, -0.053, 0.906, 1.691, side === 1 ? 0.694 : 0.459, side === 1 ? saffron : jade);
    m.box(x, 0.347, 0.323, 0.789, 0.359, 0.926, cedar);
    for (let j = 0; j < 3; j++) {
      const z = 0.641 - j * 0.328,
        y = 0.552 + j * 0.117;
      m.box(x, y, z, 0.813, 0.096, 0.321, brass);
      for (let k = -1; k <= 1; k++) {
        const fruit = side < 0 ? [lime, cinnabar, saffron] : [rose, saffron, moss];
        m.drum(x + k * 0.243, y + 0.121, z, 0.071, 0.142, fruit[j], 6, 0.133);
      }
    }
    m.box(x, 0.756, -0.558, 0.759, 1.148, 0.082, copper);
    m.plate(x, 0.966, -0.51, 0.613, 0.49, ink);
    for (let i = -1; i <= 1; i++) m.plate(x + 0.19 * i, 0.999, -0.504, 0.137, 0.292, amber);
  }
}

function cart(m: Workshop) {
  m.foot(1.881, 1.811);
  vault(m, 0, 1.177, -0.143, 1.709, 1.343, 0.391, cinnabar);
  counter(m, 0, 0.337, 1.552, [saffron, copper, moss, cinnabar]);
  m.box(0, 0.431, -0.337, 1.461, 0.507, 0.782, cedar);
  for (const s of [-1, 1]) {
    const x = s * 0.772;
    m.addPrism(x, 0.402, -0.206, 10, 0.283, 0.283, 0.092, { ...iron, axis: 'x' });
    m.addPrism(s * 0.824, 0.402, -0.206, 8, 0.166, 0.166, 0.051, { ...brass, axis: 'x' });
    m.beam([s * 0.618, 0.507, 0.376], [s * 0.618, 0.637, 0.866], 0.056, copper);
    bowl(m, s * 0.323, 0.687, -0.427, 0.186, s < 0 ? rose : lime);
  }
}

export const spiceRow = {
  alleySpiceExchange: exchange,
  alleyCaravanserai: caravanserai,
  alleyPepperHall: pepperHall,
  alleyPottery: pottery,
  alleyFruitArcade: fruitArcade,
  alleySpiceCart: cart,
};
