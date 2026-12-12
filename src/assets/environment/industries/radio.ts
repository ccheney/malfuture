import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  paint,
  ink,
  steel,
  iron,
  brass,
  glass,
  light,
  copper,
  amber,
  porcelain,
  beacon,
  cedar,
} from '../workshop.js';
import { type District, clerestory, flash, vault, vermilion } from './fixtures.js';

const grape = paint([0.348, 0.164, 0.375]);
const rose = paint([1, 0.19, 0.429], 0.81);
const ocean = paint([0.091, 0.402, 0.519]);

function speaker(m: Workshop, x: number, y: number, z: number, r: number) {
  m.addPrism(x, y, z, 10, r, r, 0.109, { ...ink, axis: 'z', capBottom: false });
  m.addPrism(x, y, z + 0.077, 10, r * 0.681, r * 0.89, 0.068, { ...steel, axis: 'z', capBottom: false });
  m.addPrism(x, y, z + 0.118, 8, r * 0.255, r * 0.643, 0.052, { ...iron, axis: 'z', capBottom: false });
  m.addPrism(x, y, z + 0.149, 6, r * 0.19, r * 0.274, 0.041, { ...amber, axis: 'z', capBottom: false });
}
function equalizer(m: Workshop, y: number, z: number, w: number, h: number) {
  m.box(0, y, z, w, h, 0.072, ink);
  for (let i = 0; i < 11; i++) {
    const x = (i - 5) * w * 0.085;
    const height = (0.51 + 0.295 * Math.cos(i * 2.052)) * h;
    m.plate(x, y - h * 0.411 + height * 0.5, z + 0.042, w * 0.056, height, i % 3 ? rose : amber);
    m.plate(x, y - h * 0.371 + height, z + 0.042, w * 0.056, h * 0.043, i % 3 ? light : flash);
  }
}

function dish(m: Workshop, y: number) {
  const bowl = new Workshop();
  // Faceted, concave bowl. Both surfaces rotate together with the feed tripod.
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6,
      b = a + Math.PI / 6;
    const point = (r: number, t: number, h: number): [number, number, number] => [r * Math.cos(t), h, r * Math.sin(t)];
    const u = point(1.076, a, 0.439),
      v = point(1.076, b, 0.439);
    const p = point(0.517, a, 0.117),
      q = point(0.517, b, 0.117);
    bowl.addTriangle([0, 0.061, 0], q, p, null, null, null, steel);
    bowl.addQuad(p, q, v, u, i % 3 ? porcelain : brass, [0, 1, 0]);
    bowl.addQuad(point(0.234, a, 0), point(0.234, b, 0), v, u, iron, [0, -1, 0]);
    bowl.beam(u, v, 0.049, copper);
    if (i % 4 === 0) bowl.beam(u, [0, 1.142, 0], 0.035, steel);
  }
  bowl.drum(0, 1.173, 0, 0.119, 0.287, rose, 7, 0.076);
  bowl.drum(0, 1.334, 0, 0.142, 0.059, brass);
  const start = m.vertexCount;
  m.merge(bowl, { pos: [0, y, 0], rot: [0.766, 0, 0] });
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

export const radio: District = {
  worksQuietSky(m) {
    m.foot(2.423, 2.407);
    m.drum(0, 0.668, 0, 0.896, 1.003, ocean, 10, 1.122);
    m.drum(0, 1.164, 0, 1.056, 0.189, porcelain, 10);
    m.drum(0, 1.32, 0, 0.853, 0.138, glass, 10);
    m.drum(0, 1.43, 0, 0.896, 0.104, amber, 10);
    m.drum(0, 2.506, 0, 0.203, 2.148, iron, 8, 0.438);
    for (const s of [-1, 1])
      for (const t of [-1, 1]) {
        m.beam([s * 0.556, 1.385, t * 0.555], [s * 0.235, 3.598, t * 0.234], 0.141, porcelain);
        m.beam([s * 0.438, 2.068, t * 0.441], [-s * 0.287, 3.294, t * 0.269], 0.059, steel);
      }
    m.drum(0, 3.584, 0, 0.66, 0.283, iron, 10, 0.437);
    m.drum(0, 3.784, 0, 0.54, 0.117, rose, 10);
    m.drum(0, 4.066, 0, 0.206, 0.521, steel, 8, 0.421);
    dish(m, 4.321);
    equalizer(m, 0.699, 1.009, 1.001, 0.502);
  },
  worksSignalLace(m) {
    m.foot(2.116, 2.109);
    m.box(0, 0.602, -0.104, 1.842, 0.866, 1.497, grape);
    m.box(0, 1.077, -0.104, 1.967, 0.147, 1.616, steel);
    equalizer(m, 0.593, 0.648, 1.558, 0.643);
    for (let j = 0; j < 3; j++) {
      const a = 0.552 - j * 0.141,
        b = a - 0.141,
        y = 1.154 + j * 0.718;
      for (const s of [-1, 1])
        for (const t of [-1, 1]) {
          m.beam([s * a, y, t * a], [s * b, y + 0.718, t * b], 0.081, j % 2 ? porcelain : vermilion);
          m.beam([s * a, y, t * a], [-s * b, y + 0.718, t * b], 0.031, steel);
          m.beam([s * a, y, t * a], [s * b, y + 0.718, -t * b], 0.032, steel);
        }
      m.box(0, y, 0, a * 2 + 0.112, 0.084, a * 2 + 0.112, iron);
      m.box(0, y + 0.231, 0, 0.115, 0.504, 0.107, rose);
    }
    m.box(0, 3.333, 0, 0.428, 0.117, 0.41, steel);
    m.box(0, 3.807, 0, 0.087, 0.974, 0.087, iron);
    for (let i = 0; i < 4; i++) m.box(0, 3.501 + i * 0.169, 0, 0.935 - i * 0.156, 0.044, 0.063, porcelain, i * 0.785);
    m.box(0, 4.321, 0, 0.134, 0.142, 0.128, beacon);
  },
  worksTapeExchange(m) {
    m.foot(2.11, 2.067);
    m.course(0, 0.17, -0.117, 1.846, 2.921, 1.483, 0.144, ocean);
    for (let j = 0; j < 3; j++) {
      const y = 1.029 + j * 0.994;
      m.box(0, y, -0.117, 1.892, 0.154, 1.527, iron);
      m.box(0, y - 0.141, -0.122, 1.865, 0.104, 1.509, glass);
    }
    m.box(0, 0.556, 0.643, 0.696, 0.771, 0.071, ink);
    m.box(0, 0.944, 0.754, 1.275, 0.093, 0.422, brass);
    equalizer(m, 1.488, 0.658, 1.56, 0.671);
    for (const s of [-1, 1]) {
      const x = s * 0.45;
      m.box(x, 0.531, 0.65, 0.04, 0.522, 0.038, rose);
      m.addPrism(x, 2.475, 0.665, 12, 0.401, 0.401, 0.111, { ...ink, axis: 'z' });
      const start = m.vertexCount;
      for (let i = 0; i < 3; i++) m.box(x, 2.475, 0.748, 0.644, 0.081, 0.069, porcelain, 0, (i * Math.PI) / 3);
      m.markSpinRange(start, SPIN_PART.TURBINE_Z, x, 2.475);
      m.addPrism(x, 2.475, 0.801, 8, 0.115, 0.113, 0.073, { ...copper, axis: 'z' });
    }
    m.box(0, 2.154, 0.805, 0.904, 0.029, 0.025, brass);
    for (const s of [-1, 1])
      for (const y of [0.583, 1.492, 2.491]) clerestory(m, s * 0.924, y, -0.117, 1.028, y < 1 ? amber : glass);
    m.mast(-0.438, 3.103, -0.211, 0.837);
    m.vent(0.328, 3.104, -0.262, 0.772, 0.802);
  },
  worksWaxPress(m) {
    m.foot(2.11, 2.116);
    m.course(0, 0.168, 0, 1.893, 1.143, 1.863, 0.174, grape);
    for (const s of [-1, 1]) {
      clerestory(m, s * 0.947, 0.711, 0.028, 1.136, rose);
      m.box(s * 0.716, 0.346, 0.928, 0.118, 0.161, 0.038, steel);
    }
    m.course(0, 1.282, 0, 1.969, 0.175, 1.932, 0.143, copper);
    for (const s of [-1, 1]) speaker(m, s * 0.49, 0.762, 0.896, 0.345);
    const start = m.vertexCount;
    m.drum(-0.118, 1.53, 0, 0.771, 0.126, ink, 16);
    m.drum(-0.118, 1.603, 0, 0.601, 0.034, iron, 16);
    m.drum(-0.118, 1.624, 0, 0.561, 0.021, ink, 16);
    m.drum(-0.118, 1.639, 0, 0.276, 0.032, rose, 12);
    m.drum(-0.118, 1.657, 0, 0.075, 0.074, brass);
    m.plate(-0.118, 1.658, 0.169, 0.192, 0.08, light, true);
    m.markSpinRange(start, SPIN_PART.RADAR_Y, -0.118, 0);
    m.drum(0.722, 1.651, -0.634, 0.135, 0.411, steel);
    m.beam([0.72, 1.827, -0.629], [0.66, 1.827, 0.176], 0.076, porcelain);
    m.beam([0.66, 1.827, 0.176], [0.303, 1.729, 0.334], 0.076, porcelain);
    m.box(0.297, 1.713, 0.331, 0.198, 0.139, 0.109, brass, 0.373);
  },
  worksBandShell(m) {
    m.foot(2.132, 2.13);
    m.box(0, 0.303, 0, 1.928, 0.273, 1.833, cedar);
    m.box(0, 1.043, -0.718, 1.732, 1.242, 0.207, grape);
    for (let i = 0; i < 4; i++) m.box(-0.446 + i * 0.294, 1.626, 0.362, 0.115, 0.095, 0.122, i % 2 ? rose : flash);
    vault(m, 0, 1.666, -0.251, 1.923, 0.564, 1.262, grape, iron);
    for (const s of [-1, 1]) {
      m.box(s * 0.813, 1.028, -0.242, 0.152, 1.298, 1.238, iron);
      m.box(s * 0.692, 0.976, 0.498, 0.457, 1.104, 0.406, cedar);
      speaker(m, s * 0.692, 0.781, 0.72, 0.181);
      speaker(m, s * 0.692, 1.237, 0.72, 0.151);
      m.box(s * 0.801, 1.601, 0.402, 0.138, 0.084, 0.089, flash);
    }
    equalizer(m, 1.212, -0.59, 1.372, 0.748);
    m.box(0, 0.716, 0.056, 0.813, 0.563, 0.526, iron);
    m.box(0, 1.006, 0.059, 0.87, 0.082, 0.586, ocean);
    for (let i = 0; i < 6; i++) m.plate((i - 2.5) * 0.123, 1.051, 0.106, 0.074, 0.213, i % 2 ? rose : light, true);
    m.box(0, 0.823, 0.334, 0.629, 0.094, 0.046, rose);
  },
  worksFieldAerial(m) {
    m.foot(1.934, 1.899);
    m.box(-0.273, 0.563, -0.218, 1.047, 0.792, 1.047, cedar);
    vault(m, -0.273, 0.955, -0.218, 1.207, 0.307, 1.172, ocean, porcelain, 2);
    m.box(-0.498, 0.522, 0.322, 0.391, 0.679, 0.058, ink);
    m.box(-0.013, 0.604, 0.322, 0.334, 0.288, 0.081, amber);
    m.box(0.585, 0.922, 0.016, 0.079, 1.514, 0.084, steel);
    for (const s of [-1, 1]) m.beam([0.578, 0.97, 0.05], [0.622, 0.181, s * 0.649], 0.047, iron);
    for (let j = 0; j < 2; j++) {
      const y = 1.205 + j * 0.367;
      m.box(0.585, y, 0, 0.046, 0.048, 1.372, brass);
      for (let i = -3; i <= 3; i++) m.box(0.585, y + 0.043, i * 0.205, 0.557 + i * 0.044, 0.038, 0.046, porcelain);
    }
    m.box(0.585, 1.648, 0.016, 0.089, 0.081, 0.095, beacon);
    m.drum(0.585, 0.265, 0.016, 0.081, 0.209, iron, 6, 0.181);
    m.box(-0.331, 0.322, 0.674, 0.827, 0.311, 0.313, steel);
    m.vent(-0.331, 0.479, 0.674, 0.721, 0.263);
    m.addPipe(
      [
        [0.585, 0.307, 0],
        [0.585, 0.273, 0.733],
        [0.104, 0.273, 0.733],
        [0.041, 0.361, 0.733],
      ],
      0.037,
      6,
      iron
    );
  },
};
