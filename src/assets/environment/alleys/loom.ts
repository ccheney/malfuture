import { type MeshVec3, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
  cedar,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  porcelain,
  type Paint,
  type Workshop,
} from '../workshop.js';
import { cinnabar, drape, foldingDoors, indigo, jade, rearWindows, rose, saffron, strand } from './details.js';

const dyes = [rose, saffron, jade, indigo, cinnabar];

function dyeVat(m: Workshop, x: number, y: number, z: number, r: number, dye: Paint) {
  m.drum(x, y + r * 0.55, z, r, 1.1 * r, copper, 9, r * 0.73);
  m.drum(x, y + 1.083 * r, z, r * 1.072, 0.169 * r, cedar, 9);
  m.drum(x, y + 1.173 * r, z, r * 0.909, 0.038 * r, dye, 9);
  m.box(x - r * 0.38, y + 1.432 * r, z, 0.039, r * 1.148, 0.041, porcelain, 0, 0.458);
}

function dryingRack(m: Workshop, y: number, z: number, h: number) {
  for (const s of [-1, 1]) m.box(0.841 * s, y - h * 0.5, z, 0.069, h + 0.148, 0.071, cedar);
  m.box(0, y, z, 1.863, 0.063, 0.063, brass);
  for (let i = 0; i < 5; i++) {
    const x = (i - 2) * 0.304;
    const start = m.vertexCount;
    drape(m, x, y, z, 0.284, h * (i % 2 ? 0.671 : 0.884), dyes[i], porcelain);
    m.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
  }
}

function spool(m: Workshop, x: number, y: number, z: number, r: number, h: number, color: Paint) {
  m.drum(x, y + h * 0.5, z, r, h, color, 8);
  for (const end of [0, h]) m.drum(x, y + end, z, r * 1.102, 0.059, brass, 8);
  m.drum(x, y + h + 0.058, z, r * 0.287, 0.081, ink, 6);
}

// Sew a bowed triangular sail between three hard points. Each cross-section
// tapers toward the pin at the top. Front and back are independently shaded.
function sail(m: Workshop, a: MeshVec3, b: MeshVec3, pin: MeshVec3, base: Paint, stripe: Paint) {
  function seam(p: MeshVec3, t: number): MeshVec3 {
    return [
      p[0] + (pin[0] - p[0]) * t,
      p[1] + (pin[1] - p[1]) * t,
      p[2] + (pin[2] - p[2]) * t + 0.269 * Math.sin(t * Math.PI),
    ];
  }
  for (let i = 0; i < 8; i++) {
    const l = seam(a, i / 8),
      r = seam(b, i / 8),
      u = seam(a, (i + 1) / 8),
      v = seam(b, (i + 1) / 8);
    const dye = i === 2 || i === 5 ? stripe : base;
    if (i === 7) {
      m.addTriangle(l, r, pin, null, null, null, dye);
      m.addTriangle(l, pin, r, null, null, null, dye);
    } else {
      m.addQuad(l, r, v, u, dye);
      m.addQuad(l, u, v, r, dye);
    }
  }
  m.beam(a, b, 0.057, brass);
  m.addPipe([a, seam(a, 0.25), seam(a, 0.5), seam(a, 0.75), pin], 0.025, 3, { ...porcelain, cap: false });
}

function sailMaker(m: Workshop) {
  m.foot(2.195, 2.066);
  m.course(0, 0.17, -0.094, 2.071, 1.386, 1.61, 0.224, porcelain);
  rearWindows(m, 0, 0.894, -0.899, 1.451, 0.692, 7, jade);
  foldingDoors(m, 0, 0.635, 0.72, 1.51, 0.878, 7, cedar);
  m.course(0, 1.465, -0.094, 2.168, 0.159, 1.777, 0.234, indigo);
  m.course(0, 1.572, -0.094, 2.169, 0.063, 1.779, 0.234, mint);
  m.course(0, 1.628, -0.094, 2.136, 0.059, 1.74, 0.228, indigo);
  for (const s of [-1, 1]) {
    m.box(s * 0.915, 1.875, -0.328, 0.098, 3.444, 0.104, cedar);
    m.beam([s * 0.915, 3.524, -0.328], [0, 5.564, -0.313], 0.039, iron);
    m.box(s * 0.944, 1.726, 0.623, 0.074, 3.104, 0.09, copper);
  }
  m.drum(0, 3.64, -0.309, 0.064, 4.316, cedar, 7, 0.133);
  m.drum(0, 5.843, -0.309, 0.105, 0.115, amber, 7);
  sail(m, [-0.938, 1.768, -0.33], [-0.054, 2.079, -0.312], [0, 5.617, -0.311], indigo, porcelain);
  sail(m, [0.04, 2.382, -0.292], [0.941, 1.762, -0.343], [0, 4.973, -0.307], rose, saffron);
  sail(m, [-0.949, 1.735, 0.622], [0.952, 2.169, 0.621], [-0.946, 3.265, 0.621], jade, porcelain);
  strand(m, 1.47, 0.815, 1.695, 4, 0.118, (x, top, i) => drape(m, x, top, 0.815, 0.271, 0.495, dyes[i]));
}

function dyeHouse(m: Workshop) {
  m.foot(1.967, 1.899);
  for (let i = 0; i < 2; i++) {
    const y = 0.17 + i * 1.189;
    m.box(0, y + 0.596, -0.221, 1.726, 1.192, 1.287, i ? porcelain : indigo);
    rearWindows(m, 0, y + 0.607, -0.865, 1.446, 0.537, 6);
    m.box(0, y + 1.151, -0.121, 1.861, 0.106, 1.551, cedar);
    foldingDoors(m, 0, y + 0.552, 0.429, 1.534, 1.052, 6, ink, amber);
    for (const s of [-1, 1]) m.box(0.866 * s, y + 0.581, -0.238, 0.037, 0.665, 0.853, glass);
  }
  dryingRack(m, 3.839, 0.545, 1.361);
  dyeVat(m, -0.422, 2.591, -0.245, 0.358, rose);
  dyeVat(m, 0.419, 2.591, -0.245, 0.353, indigo);
  m.planter(0.413, 0.17, 0.747, 0.917, 0.244);
  m.box(-0.502, 0.258, 0.652, 0.73, 0.152, 0.436, cedar);
  for (let i = 0; i < 3; i++) m.box(-0.496, 0.366 + i * 0.082, 0.67, 0.683 - i * 0.067, 0.078, 0.301, dyes[i]);
}

function weaveMill(m: Workshop) {
  m.foot(1.972, 1.871);
  m.box(0, 1.21, -0.156, 1.736, 2.113, 1.415, porcelain);
  for (const y of [0.727, 1.816]) rearWindows(m, 0, y, -0.864, 1.542, 0.702, 7);
  for (let i = 0; i < 3; i++) {
    const x = -0.592 + i * 0.592;
    m.box(x, 2.532, -0.155, 0.837, 0.091, 1.609, indigo, 0, 0.763);
    m.box(x + 0.269, 2.519, -0.159, 0.049, 0.594, 1.526, glass);
    m.box(x + 0.285, 2.816, -0.159, 0.055, 0.078, 1.594, brass);
    m.addTriangle(
      [x - 0.276, 2.255, 0.564],
      [x + 0.239, 2.255, 0.564],
      [x + 0.239, 2.738, 0.564],
      null,
      null,
      null,
      jade
    );
    m.box(x, 1.793, 0.567, 0.469, 0.591, 0.06, glass);
    for (let k = -1; k <= 1; k++) m.plate(x + 0.121 * k, 1.792, 0.606, 0.088, 0.49, light);
  }
  m.box(0, 1.328, -0.131, 1.864, 0.143, 1.542, cedar);
  foldingDoors(m, 0, 0.715, 0.556, 1.622, 0.951, 9, iron);
  for (const s of [-1, 1]) {
    m.drum(s * 0.752, 2.666, -0.637, 0.113, 1.738, copper, 7, 0.186);
    m.drum(s * 0.752, 3.527, -0.637, 0.142, 0.101, indigo, 7);
    spool(m, 0.631 * s, 0.195, 0.772, 0.201, 0.612, s === 1 ? saffron : rose);
    m.box(0.868 * s, 1.74, -0.213, 0.035, 0.665, 0.841, jade);
  }
  m.box(0, 1.14, 0.738, 1.868, 0.094, 0.427, jade);
}

function fabricShop(m: Workshop) {
  m.foot(1.906, 1.885);
  m.box(0, 0.864, -0.295, 1.697, 1.391, 1.178, cedar);
  rearWindows(m, 0, 0.954, -0.884, 1.406, 0.653, 5, jade);
  m.box(0, 1.57, -0.191, 1.918, 0.113, 1.497, indigo);
  foldingDoors(m, 0, 0.804, 0.304, 1.522, 1.169, 6);
  dryingRack(m, 1.594, 0.611, 0.824);
  m.box(0, 0.502, 0.611, 1.791, 0.616, 0.521, copper);
  m.box(0, 0.827, 0.618, 1.843, 0.084, 0.553, brass);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.569;
    for (let k = 0; k < 4; k++) m.box(x, 0.311 + 0.103 * k, 0.893, 0.425 - k * 0.026, 0.097, 0.084, dyes[(i + k) % 5]);
    spool(m, x, 1.676, -0.341, 0.256, 0.584 - i * 0.078, dyes[i + 1]);
  }
}

function indigoYard(m: Workshop) {
  m.foot(1.952, 1.898);
  m.box(0, 0.819, -0.594, 1.752, 1.295, 0.541, indigo);
  rearWindows(m, 0, 0.906, -0.865, 1.541, 0.661, 6);
  m.box(0, 1.476, -0.536, 1.916, 0.092, 0.781, cedar);
  dryingRack(m, 2.272, -0.214, 0.846);
  m.vent(0.184, 1.526, -0.516, 0.901, 0.365);
  for (const side of [-1, 1]) {
    dyeVat(m, side * 0.513, 0.17, 0.086, 0.372, side === 1 ? jade : indigo);
    dyeVat(m, side * 0.613, 0.17, 0.673, 0.213, side === 1 ? rose : saffron);
    m.box(side * 0.736, 0.976, -0.288, 0.055, 0.755, 0.073, brass);
  }
  m.box(0, 0.929, -0.257, 1.482, 0.063, 0.048, brass);
  for (let i = 0; i < 4; i++) m.plate((i - 1.5) * 0.34, 1.169, -0.317, 0.256, 0.245, amber);
}

function handloom(m: Workshop) {
  m.foot(1.829, 1.818);
  for (const s of [-1, 1]) {
    const x = s * 0.685;
    m.box(x, 0.907, -0.231, 0.103, 1.456, 0.127, cedar);
    m.box(x, 0.265, -0.004, 0.164, 0.172, 1.516, cedar);
    m.beam([x, 0.311, 0.664], [x, 1.251, -0.236], 0.081, copper);
    m.beam([x, 0.311, -0.689], [x, 0.981, -0.236], 0.061, brass);
  }
  m.box(0, 1.518, -0.215, 1.56, 0.114, 0.143, cedar);
  m.box(0, 0.972, -0.132, 1.497, 0.062, 0.114, brass);
  for (let i = -6; i <= 6; i++)
    m.beam([i * 0.093, 1.521, -0.199], [i * 0.093, 0.765, -0.079], 0.032, i % 2 ? saffron : porcelain);
  for (let i = 0; i < 7; i++) {
    const a = (i - 3.5) * 0.167,
      b = a + 0.167,
      color = i % 2 ? rose : indigo;
    m.addQuad([a, 0.751, -0.095], [a, 0.552, 0.542], [b, 0.552, 0.542], [b, 0.751, -0.095], color);
    m.plate((a + b) / 2, 0.432, 0.542, b - a, 0.239, color);
  }
  m.addPrism(0, 0.523, 0.46, 8, 0.094, 0.094, 1.601, { ...cedar, axis: 'x' });
  spool(m, -0.362, 0.203, -0.577, 0.208, 0.38, rose);
  spool(m, 0.214, 0.203, -0.577, 0.237, 0.48, jade);
}

export const loomRow = {
  alleySailMaker: sailMaker,
  alleyDyeHouse: dyeHouse,
  alleyWeaveMill: weaveMill,
  alleyFabricShop: fabricShop,
  alleyIndigoYard: indigoYard,
  alleyHandloom: handloom,
};
