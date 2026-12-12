import { BLINK_MODE, SPIN_PART, type MeshVec3 } from '../../../engine/meshBuilder.js';
import { glass, ink, iron, light, mint, paint, steel, type Paint, type Workshop } from '../workshop.js';
import { foldingDoors, indigo, rearWindows } from './details.js';

const plum = paint([0.253, 0.071, 0.23]);
const pink = paint([1, 0.067, 0.48], 0.91);
const violet = paint([0.56, 0.23, 1], 0.66);
const cobalt = paint([0.058, 0.551, 1], 0.85);
const lemon = paint([1, 0.855, 0.226], 0.792);
const chase = { ...pink, blinkMode: BLINK_MODE.PIPELINE_PULSE };

function disc(m: Workshop, x: number, y: number, z: number, r: number, h: number, color: Paint, n = 12) {
  m.addPrism(x, y, z, n, r, r, h, { ...color, axis: 'z', capBottom: false });
}

function front(m: Workshop, h: number, wash: Paint) {
  m.foot(1.982, 1.947);
  m.course(0, 0.17, -0.119, 1.846, h - 0.17, 1.581, 0.176, plum);
  m.course(0, h - 0.147, -0.119, 1.887, 0.051, 1.654, 0.176, wash);
  m.course(0, h - 0.096, -0.119, 1.933, 0.125, 1.706, 0.188, ink);
  foldingDoors(m, 0, 0.483, 0.678, 1.371, 0.61, 5, ink, violet);
  rearWindows(m, 0, h * 0.528, -0.91, 1.387, h * 0.431, 7, wash);
  m.box(0, 0.837, 0.778, 1.748, 0.079, 0.459, steel);
  m.box(0, 0.867, 0.997, 1.562, 0.053, 0.053, wash);
  for (const s of [-1, 1]) {
    m.box(s * 0.752, 0.488, 0.748, 0.116, 0.64, 0.162, ink);
    m.box(s * 0.752, 0.493, 0.838, 0.055, 0.513, 0.032, wash);
    m.box(s * 0.928, h * 0.52, 0.235, 0.037, h * 0.674, 0.156, indigo);
    m.box(s * 0.952, h * 0.52, 0.277, 0.028, h * 0.674, 0.044, wash);
    m.box(s * 0.924, h * 0.452, -0.376, 0.04, h * 0.541, 0.213, ink);
    m.box(s * 0.951, h * 0.452, -0.373, 0.04, h * 0.429, 0.06, violet);
  }
}

function equalizer(m: Workshop, x: number, y: number, z: number, w: number, h: number, color: Paint) {
  const beat = [0.38, 0.74, 0.46, 0.25, 0.91, 0.67, 0.35, 0.69, 0.26];
  for (let i = 0; i < beat.length; i++) {
    const dh = h * beat[i],
      dx = x + ((i - 4) * w) / 9;
    m.plate(dx, y + dh * 0.5, z, w * 0.084, dh, color);
    m.plate(dx, y + dh + 0.048, z, w * 0.084, 0.044, lemon);
  }
}

function orbitClub(m: Workshop) {
  m.foot(2.18, 2.179);
  m.drum(0, 2.094, 0, 0.683, 3.922, ink, 12, 1.003);
  for (let j = 0; j < 4; j++) {
    const y = 0.952 + j * 0.923,
      r = 1.143 - 0.094 * j;
    m.drum(0, y, 0, r, 0.198, j % 2 ? indigo : plum, 12, r * 0.869);
    m.drum(0, y + 0.125, 0, r, 0.059, j % 2 ? pink : cobalt, 12);
    for (let i = 0; i < 6; i++) {
      const a = ((i + j * 0.25) * Math.PI) / 3;
      m.box(
        Math.sin(a) * r * 0.84,
        y - 0.397,
        Math.cos(a) * r * 0.84,
        0.277,
        0.59,
        0.115,
        i % 2 ? glass : violet,
        a,
        -0.318
      );
    }
  }
  m.drum(0, 4.082, 0, 0.966, 0.279, plum, 12, 0.684);
  m.drum(0, 4.261, 0, 0.966, 0.086, chase, 12);
  // The crown is a freestanding neon halo with a slowly turning star.
  const loop: MeshVec3[] = [];
  for (let i = 0; i <= 16; i++) {
    const a = (i * Math.PI) / 8;
    loop.push([Math.sin(a) * 0.825, 5.058 + Math.cos(a) * 0.825, 0]);
  }
  m.addPipe(loop, 0.068, 4, { ...pink, cap: false });
  const start = m.vertexCount;
  for (let i = 0; i < 4; i++)
    m.box(0, 5.058, 0, 0.086, i % 2 ? 0.634 : 1.236, 0.129, i % 2 ? violet : lemon, 0, (i * Math.PI) / 4);
  disc(m, 0, 5.058, 0.032, 0.232, 0.126, mint);
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 5.058);
}

function joystickHall(m: Workshop) {
  front(m, 1.621, cobalt);
  m.box(0, 1.976, -0.191, 1.471, 0.672, 1.321, indigo);
  m.box(0, 2.346, -0.191, 1.624, 0.139, 1.461, ink);
  m.box(0, 2.425, -0.191, 1.63, 0.043, 1.46, pink);
  m.drum(-0.326, 2.564, -0.196, 0.316, 0.26, iron, 10, 0.388);
  m.drum(-0.326, 2.899, -0.196, 0.089, 0.573, steel, 8);
  m.drum(-0.326, 3.239, -0.196, 0.343, 0.306, pink, 10, 0.112);
  m.drum(-0.326, 3.524, -0.196, 0.163, 0.264, chase, 10, 0.343);
  for (const s of [-1, 1]) {
    m.drum(0.426, 2.489, -0.163 + s * 0.274, 0.214, 0.116, ink);
    m.drum(0.426, 2.576, -0.163 + s * 0.274, 0.171, 0.092, s === 1 ? lemon : mint);
  }
  m.box(0, 1.477, 0.653, 1.236, 1.12, 0.228, iron);
  m.plate(0, 1.477, 0.778, 1.14, 1.014, ink);
  // Block-pixel lightning on a deep CRT face.
  const glyph = ['0001110', '0011100', '0011000', '0111110', '0001100', '0011000', '0110000'];
  glyph.forEach((row, k) => {
    for (let i = 0; i < row.length; i++)
      if (row[i] === '1') m.plate((i - 3) * 0.13, 1.46 + 0.13 * (3 - k), 0.784, 0.125, 0.126, lemon);
  });
  for (const s of [-1, 1]) m.box(s * 0.671, 1.368, 0.691, 0.074, 0.792, 0.135, pink);
}

function soundSystem(m: Workshop) {
  front(m, 2.811, pink);
  for (const s of [-1, 1]) {
    m.box(s * 0.428, 1.828, 0.673, 0.758, 1.756, 0.246, ink);
    for (const y of [1.396, 2.234]) {
      const r = y < 2 ? 0.332 : 0.276;
      disc(m, s * 0.428, y, 0.815, r, 0.059, y < 2 ? cobalt : pink, 10);
      disc(m, s * 0.428, y, 0.853, r * 0.81, 0.048, iron, 10);
      disc(m, s * 0.428, y, 0.884, r * 0.431, 0.049, glass, 8);
      disc(m, s * 0.428, y, 0.908, r * 0.273, 0.045, violet, 7);
    }
  }
  for (let i = -3; i <= 3; i++) {
    const h = [0.79, 1.28, 0.914, 0.638][Math.abs(i)];
    m.box(0.242 * i, 2.828 + h * 0.5, -0.219, 0.183, h, 0.476, ink);
    m.plate(0.242 * i, 2.828 + h * 0.47, 0.025, 0.118, h * 0.783, i % 2 ? pink : mint);
    m.box(0.242 * i, 2.828 + h, -0.219, 0.183, 0.073, 0.482, lemon);
  }
}

function cinema(m: Workshop) {
  front(m, 1.56, lemon);
  m.vent(-0.384, 1.602, -0.296, 0.656, 0.648);
  m.vent(0.391, 1.602, -0.296, 0.67, 0.64);
  m.box(0, 1.23, 0.756, 1.907, 0.624, 0.371, ink);
  m.box(0, 1.23, 0.944, 1.794, 0.445, 0.041, plum);
  for (const side of [-1, 1]) {
    for (let i = -5; i <= 5; i++) m.plate(i * 0.165, 1.232 + side * 0.266, 0.958, 0.077, 0.058, i % 2 ? pink : lemon);
    m.box(side * 0.433, 1.911, 0.555, 0.062, 0.98, 0.211, pink, 0, side * -0.881);
    m.box(side * 0.719, 1.744, 0.271, 0.078, 0.768, 0.136, violet, 0, side * -0.691);
  }
  equalizer(m, 0, 1.034, 0.972, 1.69, 0.34, mint);
  disc(m, 0, 1.873, 0.627, 0.397, 0.111, ink);
  const at = (n: number): MeshVec3 => {
    const a = (n * Math.PI) / 5,
      r = n % 2 ? 0.16 : 0.371;
    return [Math.sin(a) * r, 1.873 + Math.cos(a) * r, 0.697];
  };
  for (let i = 0; i < 10; i++) m.addTriangle([0, 1.873, 0.697], at(i + 1), at(i), null, null, null, lemon);
}

function highball(m: Workshop) {
  front(m, 1.269, violet);
  m.box(0, 1.746, -0.087, 1.38, 1.052, 0.159, ink);
  const path: MeshVec3[] = [
    [-0.556, 2.129, 0],
    [0, 1.72, 0],
    [0.556, 2.129, 0],
    [-0.556, 2.129, 0],
  ];
  m.addPipe(path, 0.052, 5, mint);
  m.box(0, 1.571, 0, 0.077, 0.35, 0.061, mint);
  m.box(0, 1.418, 0, 0.476, 0.068, 0.065, mint);
  m.beam([0.089, 1.857, 0.019], [0.429, 2.354, 0.019], 0.043, lemon);
  disc(m, 0.208, 2.019, 0.077, 0.131, 0.078, pink, 9);
  for (const s of [-1, 1]) {
    m.box(s * 0.736, 1.656, -0.098, 0.089, 0.812, 0.222, pink);
    m.box(s * 0.81, 1.562, -0.355, 0.081, 0.583, 0.136, cobalt);
    m.box(s * 0.641, 0.761, 0.893, 0.087, 1.174, 0.081, steel);
  }
  m.box(0, 1.352, 0.804, 1.606, 0.082, 0.304, ink);
  equalizer(m, 0, 0.926, 0.679, 1.413, 0.227, pink);
}

function recordStall(m: Workshop) {
  m.foot(1.847, 1.814);
  m.box(0, 0.651, -0.493, 1.674, 0.963, 0.327, ink);
  disc(m, 0, 1.02, -0.309, 0.614, 0.091, indigo, 16);
  disc(m, 0, 1.02, -0.246, 0.518, 0.067, pink, 16);
  disc(m, 0, 1.02, -0.199, 0.47, 0.031, ink, 16);
  disc(m, 0, 1.02, -0.162, 0.207, 0.067, lemon);
  m.box(0, 0.445, 0.349, 1.71, 0.546, 0.839, plum);
  m.box(0, 0.729, 0.349, 1.784, 0.077, 0.884, iron);
  for (const s of [-1, 1]) {
    const x = s * 0.487;
    m.drum(x, 0.807, 0.38, 0.305, 0.08, ink, 12);
    m.drum(x, 0.856, 0.38, 0.19, 0.022, s === 1 ? pink : mint, 12);
    m.drum(x, 0.874, 0.38, 0.053, 0.013, steel);
    m.beam([x + s * 0.249, 0.908, 0.114], [x + s * 0.147, 0.908, 0.467], 0.042, steel);
    m.box(s * 0.744, 1.304, -0.477, 0.113, 0.42, 0.314, violet);
  }
  for (const i of [-1, 0, 1]) m.box(i * 0.094, 0.819, 0.41, 0.054, 0.113, 0.482, i ? steel : light);
  equalizer(m, 0, 0.253, 0.776, 1.537, 0.364, chase);
}

export const velvetRow = {
  alleyOrbitClub: orbitClub,
  alleyJoystickHall: joystickHall,
  alleySoundSystem: soundSystem,
  alleyStarlightCinema: cinema,
  alleyHighball: highball,
  alleyRecordStall: recordStall,
};
