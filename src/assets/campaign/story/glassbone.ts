import {
  type Workshop,
  type Paint,
  install,
  paint,
  ink,
  iron,
  steel,
  glass,
  solar,
  porcelain,
  light,
  mint,
  brass,
  copper,
  amber,
  cedar,
  leaf,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

// The Garment Ward viewed from street level. The route marks, facets of the glass and
// hardware on the Bell are repeated at three scales, down to the seal on a receipt.
const sides = [-1, 1];
const jade = paint([0.07, 0.45, 0.44], 0.06, 0, 0.78),
  cobalt = paint([0.09, 0.23, 0.51], 0.04, 0, 0.64),
  rose = paint([0.76, 0.32, 0.41]),
  pearl = paint([0.87, 0.88, 0.93], 0.06, 0, 0.34),
  lilac = paint([0.41, 0.34, 0.62], 0.11, 0, 0.63),
  violet = paint([0.66, 0.36, 1], 0.92),
  flash = paint([0.38, 0.91, 1], 0.97),
  fog = paint([0.41, 0.62, 0.74], 0.13, 0, 0.65),
  enamel = paint([0.034, 0.43, 0.23], 0.04),
  brake = paint([1, 0.14, 0.075], 0.86),
  paper = paint([0.95, 0.86, 0.63], 0.15);
const coats = {
  prism: glass,
  rill: cobalt,
  index: ink,
  teacher: rose,
  asta: lilac,
  child: lilac,
  runner: jade,
  saffron: brass,
};
function disc(w: Workshop, x: number, y: number, z: number, r: number, h: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, h, n, { ...m, axis: 'z' });
}
function wheel(w: Workshop, x: number, y: number, z: number, r: number, m: Paint) {
  w.addCylinder(x, y, z, r, r, r * 0.59, 20, { ...ink, axis: 'x' });
  for (const side of sides) {
    w.addCylinder(x + side * r * 0.28, y, z, r * 0.74, r * 0.74, r * 0.13, 16, { ...m, axis: 'x' });
    w.addCylinder(x + side * r * 0.33, y, z, r * 0.57, r * 0.57, r * 0.1, 12, { ...iron, axis: 'x' });
    w.addCylinder(x + side * r * 0.38, y, z, r * 0.22, r * 0.22, r * 0.16, 10, { ...steel, axis: 'x' });
  }
}
function seal(w: Workshop, x: number, y: number, z: number, r: number) {
  disc(w, x, y, z, r, 0.018, brass, 16);
  disc(w, x, y, z + 0.01, r * 0.85, 0.009, copper, 16);
  for (const d of sides)
    for (let i = 0; i < 3; i++)
      w.beam(
        [x, y - r * 0.34, z + 0.017],
        [x + d * (0.29 + 0.225 * i) * r, y + (0.78 - 0.31 * i) * r, z + 0.017],
        r * 0.105,
        light
      );
}

// +Z faces camera. The head, fins and hands each pivot independently of Pell's
// brass relay box. The five lamps are switched by the performance.
function pell(w: Workshop) {
  w.addPrism(0, 0.62, -0.02, 6, 0.377, 0.12, 0.91, { ...cobalt, aspectZ: 0.76, topOffsetZ: -0.058 });
  w.drum(0, 0.18, 0, 0.135, 0.084, iron);
  w.drum(0, 0.126, 0, 0.089, 0.035, violet);
  w.drum(0, 1.058, -0.023, 0.34, 0.08, iron, 8, 0.354, 0.83);
  w.drum(0, 1.122, 0, 0.128, 0.13, brass);
  for (const d of sides) {
    w.beam([d * 0.1, 0.18, 0.07], [d * 0.284, 1.04, 0.113], 0.035, fog);
    w.beam([d * 0.16, 0.35, 0.08], [d * 0.29, 0.37, 0.276], 0.044, ink);
    disc(w, d * 0.297, 0.94, 0.046, 0.094, 0.227, iron);
    disc(w, d * 0.297, 0.94, 0.164, 0.065, 0.03, brass);
    w.box(d * 0.299, 0.524, 0.309, 0.054, 0.269, 0.181, copper);
    for (const y of [0.418, 0.629]) disc(w, d * 0.299, y, 0.405, 0.018, 0.018, steel, 6);
  }
  w.addBeveledBox(0, 0.525, 0.288, 0.592, 0.26, 0.24, 0.047, brass);
  w.box(0, 0.539, 0.408, 0.521, 0.166, 0.017, ink);
  for (let i = -2; i <= 2; i++) w.box(i * 0.095, 0.54, 0.42, 0.061, 0.126, 0.011, glass);
}
function pearlHead(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.43, 0.322, 0.416, 0.086, pearl);
  w.addBeveledBox(0, -0.023, 0.213, 0.385, 0.14, 0.149, 0.031, ink);
  w.box(0, -0.022, 0.292, 0.335, 0.04, 0.019, violet);
  w.box(0, -0.115, 0.172, 0.215, 0.029, 0.105, iron);
  for (const d of sides) {
    w.addCylinder(d * 0.209, 0.003, -0.02, 0.082, 0.082, 0.034, 10, { ...steel, axis: 'x' });
    w.addCylinder(d * 0.233, 0.003, -0.02, 0.035, 0.035, 0.017, 8, { ...ink, axis: 'x' });
    w.box(d * 0.126, 0.083, -0.044, 0.025, 0.155, 0.207, steel, 0, 0, -0.37);
  }
}
function fin(w: Workshop) {
  w.addPrism(0, 0.539, 0, 5, 0.103, 0.049, 1.016, { ...lilac, aspectZ: 0.64 });
  w.box(0, 0.549, 0.066, 0.021, 0.96, 0.019, violet);
  w.beam([-0.048, 0.075, 0], [-0.097, 1.05, 0], 0.022, steel);
  w.beam([0.048, 0.075, 0], [0.096, 1.05, 0], 0.018, pearl);
  w.drum(0, 1.065, 0, 0.106, 0.036, ink, 5, 0.102, 0.69);
  w.drum(0, 1.09, 0, 0.091, 0.026, violet, 5, 0.09, 0.65);
  disc(w, 0, 0.03, 0, 0.081, 0.101, brass);
}
function face(w: Workshop, who: keyof typeof coats) {
  const surface = who === 'asta' ? lilac : who === 'rill' ? fog : coats[who];
  w.addPrism(0, -0.025, 0.009, 5, 0.154, 0.05, 0.26, { ...surface, aspectZ: 1.13, topOffsetZ: -0.015 });
  w.addPrism(0, 0.155, -0.005, 5, 0.017, 0.154, 0.104, { ...surface, topOffsetX: -0.068, topOffsetZ: -0.068 });
  w.box(0, 0.014, 0.124, 0.212, 0.109, 0.048, ink, 0, 0.23);
  w.box(0, 0.015, 0.153, 0.174, 0.022, 0.017, who === 'index' ? amber : mint, 0, 0.23);
  for (const d of sides) {
    w.addCylinder(0.138 * d, 0, -0.003, 0.043, 0.043, 0.029, 8, { ...brass, axis: 'x' });
    w.beam([0.132 * d, 0.057, 0], [0.052 * d, 0.174, -0.067], 0.014, fog);
  }
  if (who === 'asta')
    for (let j = 0; j < 7; j++)
      disc(w, 0, 0.147, -0.12 - j * 0.022, 0.058 + 0.054 * Math.sin(j * 0.53), 0.017, j % 2 ? steel : fog);
  if (who === 'prism') w.beam([-0.105, 0.091, -0.035], [-0.212, 0.193, -0.168], 0.022, mint);
}
function body(w: Workshop, who: keyof typeof coats) {
  const m = coats[who];
  w.drum(0, 1.032, 0, 0.149, 0.298, iron, 6, 0.115, 0.74);
  w.drum(0, 1.253, 0, 0.256, 0.333, m, 6, 0.124, 0.72);
  w.drum(0, 1.412, 0, 0.195, 0.094, m, 6, 0.251, 0.76);
  w.drum(0, 1.512, 0, 0.061, 0.213, ink);
  w.drum(0, 1.505, 0, 0.073, 0.031, brass);
  w.drum(0, 0.941, 0, 0.145, 0.137, ink, 6, 0.18, 0.77);
  w.drum(0, 0.996, 0, 0.158, 0.062, brass, 8, 0.15, 0.8);
  w.box(0, 1.304, 0.146, 0.028, 0.173, 0.03, who === 'index' ? amber : mint, 0, 0, 0.32);
  for (const d of sides) {
    disc(w, 0.216 * d, 1.383, 0, 0.096, 0.151, m, 8);
    w.beam([d * 0.197, 1.39, 0.076], [d * 0.042, 1.221, 0.13], 0.026, who === 'teacher' ? porcelain : steel);
  }
  if (who === 'prism') {
    // A single diagonal shoulder mirror with a long taper. Both faces catch light.
    w.addPrism(0.1, 1.324, -0.23, 4, 0.182, 0.008, 1.96, { ...fog, aspectZ: 0.27, rot: [-0.14, 0, 0.409] });
    w.addPrism(-0.34, 2.343, -0.372, 4, 0.009, 0.182, 0.31, { ...jade, aspectZ: 0.27, rot: [-0.14, 0, 0.409] });
    for (const x of [-0.061, 0.061]) w.box(-0.199 + x, 1.998, -0.323, 0.09, 0.294, 0.093, pearl, 0, 0.408, -0.14);
  }
  if (who === 'asta') {
    w.drum(0, 1.395, 0, 0.171, 0.19, lilac, 8, 0.317, 0.84);
    w.drum(0, 1.34, 0, 0.271, 0.081, solar, 8, 0.321, 0.81);
    w.drum(0, 0.971, 0, 0.149, 0.63, solar, 8, 0.311, 0.76);
  }
  if (who === 'rill') w.drum(0, 1.092, 0, 0.161, 0.255, cobalt, 6, 0.198, 0.78);
}
function fingers(w: Workshop, m: Paint, point: boolean) {
  w.addBeveledBox(0, 0.115, 0, 0.129, 0.121, 0.08, 0.019, m);
  w.drum(0, 0.189, 0, 0.051, 0.054, steel);
  for (let j = 0; j < 4; j++) {
    const x = (j - 1.5) * 0.031,
      fall = point && j !== 1 ? 0.049 : 0;
    disc(w, x, 0.073, 0.006, 0.016, 0.069, ink, 8);
    w.box(x, 0.052 + fall * 0.35, 0.012, 0.024, 0.048 - fall * 0.52, 0.036, m);
    w.box(x, 0.018 + fall, 0.024 + fall * 0.29, 0.023, 0.033, 0.031, steel, 0, 0, fall * 19);
  }
  w.beam([-0.057, 0.132, 0.01], [-0.083, 0.071, 0.042], 0.031, m);
  w.beam([-0.083, 0.071, 0.042], [-0.048, 0.038, 0.062], 0.027, steel);
}
// Socket at 0, exposed steel piston at 1, stretched by the rig along the bone.
function limb(w: Workshop, m: Paint, thick: number) {
  disc(w, 0, 0, 0.04, 0.177 * thick, 0.105, ink, 8);
  w.addPrism(0, 0, 0.438, 7, 0.102 * thick, 0.173 * thick, 0.627, { ...m, axis: 'z' });
  disc(w, 0, 0, 0.819, 0.084 * thick, 0.355, steel, 8);
  disc(w, 0, 0, 0.753, 0.121 * thick, 0.068, brass, 8);
  w.box(0, 0.112 * thick, 0.376, 0.046, 0.055, 0.392, iron);
}
// Garment Ward. Keep a clear centre for long tracking shots and the street glimpsed
// through the apartment windows. A strip of raised tile catches the shifting rain.
function ward(w: Workshop) {
  for (const d of sides) {
    w.box(9 * d, 0.039, -1, 6, 0.082, 26, solar);
    w.box(6.15 * d, 0.09, -1, 0.095, 0.029, 26, amber);
    for (let j = -6; j <= 6; j++) {
      w.box(4.84 * d, 0.02, j * 2, 0.089, 0.026, 1.3, fog);
      w.box(8 * d, 0.083, j * 2, 3.64, 0.019, 0.061, iron);
    }
    w.box(10 * d, 5, -6, 0.84, 10, 0.74, iron);
    w.beam([10 * d, 3, -6], [7 * d, 6.28, -6], 0.49, solar);
    w.box(9.56 * d, 3, -5.594, 0.11, 4.82, 0.11, flash);
  }
  w.box(0, 6.19, -6, 24, 0.71, 2.41, ink);
  w.box(0, 6.27, -4.77, 24, 0.09, 0.11, fog);
  for (let j = -6; j <= 6; j++) w.box(j * 1.87, 5.818, -6, 0.52, 0.05, 1.22, j % 3 ? steel : flash);
}
function rain(w: Workshop) {
  for (let j = 0; j < 45; j++) {
    const x = (((j * 7) % 23) - 11) * 0.8,
      z = -0.2 - ((j * 11) % 19) * 0.46,
      y = ((j * 13) % 29) * 0.19;
    w.beam([x, y, z], [x + 0.021, y + 0.115 + 0.032 * (j % 5), z], 0.007, j % 4 ? fog : pearl);
  }
}
function windowFrame(w: Workshop) {
  w.box(0, 0.296, 0, 11, 0.592, 0.217, solar);
  w.box(0, 0.584, 0, 11, 0.093, 0.394, steel);
  w.box(0, 4.28, 0, 11, 0.39, 0.351, solar);
  w.box(0, 4.048, 0, 10.48, 0.056, 0.176, flash);
  for (const i of [-2, -1, 1, 2]) {
    w.box(i * 2.65, 2.283, 0, 0.185, 3.54, 0.307, ink);
    w.box(i * 2.65, 2.283, 0.157, 0.056, 3.49, 0.022, steel);
  }
  for (const d of sides) w.beam([4.24 * d, 4.1, 0.04], [5.32 * d, 2.987, 0.04], 0.225, steel);
}
function desk(w: Workshop) {
  w.addBeveledBox(0, 0.805, 0, 3.34, 0.159, 1.16, 0.048, solar);
  w.box(0, 0.89, 0, 3.27, 0.02, 1.123, glass);
  w.box(0, 0.813, 0.584, 2.959, 0.023, 0.021, flash);
  for (const d of sides) {
    w.box(1.31 * d, 0.391, 0, 0.437, 0.779, 0.877, iron);
    for (let j = 0; j < 3; j++) {
      w.box(1.31 * d, 0.16 + j * 0.224, 0.449, 0.359, 0.178, 0.051, solar);
      w.box(1.31 * d, 0.192 + j * 0.224, 0.482, 0.171, 0.035, 0.035, brass);
    }
  }
}
function stair(w: Workshop) {
  for (let i = 0; i < 16; i++) {
    w.box(0, 0.088 * (i + 1), -0.33 * i, 3.64, 0.176 * (i + 1), 0.33, solar);
    w.box(0, 0.176 * (i + 1) - 0.031, -0.33 * i + 0.087, 3.64, 0.065, 0.19, i % 4 ? steel : jade);
  }
  for (const d of sides) {
    w.beam([d * 1.743, 1.03, 0.09], [d * 1.743, 3.747, -5.02], 0.089, brass);
    for (let j = 0; j <= 5; j++) w.box(1.743 * d, 0.584 + 0.528 * j, -0.99 * j, 0.056, 0.871, 0.056, iron);
  }
}
function tread(w: Workshop) {
  w.addBeveledBox(0, -0.05, 0.207, 2.82, 0.1, 0.407, 0.025, solar);
  w.box(0, -0.044, 0.412, 2.66, 0.035, 0.013, steel);
  for (const d of sides)
    for (let i = 0; i < 3; i++) w.box(d * (1.311 - i * 0.124), 0.009, 0.226, 0.041, 0.021, 0.195, flash);
}
function plaque(w: Workshop) {
  w.box(0, -0.099, 0.184, 2.68, 0.059, 0.374, copper);
  for (let i = -4; i <= 4; i++)
    for (let j = 0; j < 4; j++) {
      const x = i * 0.291,
        z = 0.052 + j * 0.083;
      w.box(x, -0.06, z, 0.271, 0.018, 0.07, i === 0 && j === 2 ? light : brass);
      for (let n = 0; n < 3; n++) w.box(x - 0.068 + n * 0.071, -0.048, z, 0.045, 0.006, 0.012, n === 2 ? copper : ink);
    }
}
function doubleDoor(w: Workshop, green: boolean) {
  w.addBeveledBox(0, 1.456, 0, 1.48, 2.91, 0.147, 0.047, green ? enamel : solar);
  w.box(0, 0.42, 0.077, 1.284, 0.63, 0.021, green ? glass : iron);
  if (green) {
    disc(w, 0, 1.921, 0.079, 0.393, 0.084, ink, 20);
    disc(w, 0, 1.921, 0.108, 0.347, 0.065, brass, 20);
    disc(w, 0, 1.921, 0.132, 0.296, 0.061, glass, 20);
    w.box(-0.096, 1.955, 0.17, 0.048, 0.391, 0.012, flash, 0, -0.509);
    for (let j = 0; j < 12; j++)
      disc(w, 0.363 * Math.sin(j * 0.524), 1.921 + 0.363 * Math.cos(j * 0.524), 0.127, 0.017, 0.019, steel, 6);
  } else {
    w.box(0, 1.256, 0.087, 0.743, 0.124, 0.077, ink);
    w.box(0, 1.263, 0.136, 0.689, 0.06, 0.015, light);
    for (let j = 0; j < 3; j++) w.box(0, 2.55 - j * 0.102, 0.089, 1.079, 0.047, 0.051, steel);
  }
  for (const d of sides) w.box(0.548 * d, 1.012, 0.123, 0.069, 0.417, 0.091, brass);
}
function bed(w: Workshop) {
  w.addBeveledBox(0, 0.657, 0, 2.296, 0.209, 1.054, 0.061, pearl);
  w.addBeveledBox(-0.766, 0.788, 0, 0.468, 0.112, 0.713, 0.054, fog);
  w.addBeveledBox(0.329, 0.845, 0, 1.547, 0.314, 1.063, 0.104, solar);
  for (let j = 0; j < 5; j++)
    w.box(0.209 + j * 0.147, 0.967, 0.013, 0.042, 0.083, 1.041, j % 2 ? steel : fog, 0.088, 0, -0.064);
  w.box(0, 0.512, 0, 2.38, 0.105, 1.087, iron);
  for (const d of sides) {
    w.box(1.19 * d, 0.871, 0, 0.058, 0.606, 1.061, steel);
    for (const side of sides) w.box(1.021 * d, 0.245, 0.469 * side, 0.083, 0.486, 0.083, iron);
  }
  faceAtPillow(w);
}
function faceAtPillow(w: Workshop) {
  w.addPrism(-0.752, 0.981, 0.021, 7, 0.144, 0.079, 0.31, { ...lilac, axis: 'x' });
  w.box(-0.788, 1.096, 0.067, 0.041, 0.048, 0.16, mint, 0, 0, 0.077);
  w.beam([-0.492, 0.878, 0.271], [-0.281, 0.918, 0.438], 0.119, lilac);
  w.beam([-0.281, 0.918, 0.438], [-0.02, 0.903, 0.551], 0.082, fog);
}
function bike(w: Workshop, shell: Paint) {
  for (const d of sides) {
    wheel(w, 0, 0.358, d * 0.788, 0.349, flash);
    w.beam([0, 0.367, 0.786 * d], [0, 0.702, 0.28 * d], 0.121, steel);
    w.addBeveledBox(d * 0.307, 0.724, -0.531, 0.246, 0.469, 0.741, 0.077, ink);
    w.box(d * 0.349, 0.744, -0.531, 0.189, 0.297, 0.604, shell);
  }
  w.addBeveledBox(0, 0.622, 0, 0.544, 0.296, 1.266, 0.099, shell);
  w.addBeveledBox(0, 0.877, 0.191, 0.427, 0.347, 0.942, 0.109, glass);
  w.box(0, 0.874, -0.459, 0.483, 0.124, 0.53, ink);
  w.box(0, 0.785, 0.644, 0.362, 0.103, 0.119, light);
  w.box(0, 0.761, -0.728, 0.236, 0.089, 0.192, brake);
  w.box(0, 1.032, 0.366, 0.848, 0.087, 0.101, steel);
}
function bottle(w: Workshop) {
  w.drum(0, 0.131, 0, 0.074, 0.243, cobalt, 10);
  w.drum(0, 0.274, 0, 0.038, 0.052, fog, 10, 0.076);
  w.drum(0, 0.319, 0, 0.038, 0.061, glass);
  w.drum(0, 0.36, 0, 0.051, 0.031, steel);
  for (let j = 0; j < 3; j++) w.drum(0, 0.194 - j * 0.043, 0, 0.077, 0.018, j === 1 ? pearl : flash, 10);
}
function pharmacy(w: Workshop) {
  w.box(0, 1.78, 0, 7.41, 3.584, 0.209, ink);
  for (let i = 0; i < 4; i++) {
    const y = 0.524 + i * 0.685;
    w.box(0, y, 0.364, 7.361, 0.064, 0.643, solar);
    w.box(0, y, 0.701, 7.36, 0.033, 0.034, i % 2 ? flash : violet);
    for (let j = -10; j <= 10; j++) {
      const x = j * 0.342;
      w.drum(x, y + 0.219, 0.451, 0.113, 0.351, (i + j) % 3 ? cobalt : lilac, 6);
      w.drum(x, y + 0.43, 0.451, 0.063, 0.086, steel, 6);
      w.plate(x, y + 0.201, 0.572, 0.162, 0.109, j % 4 ? fog : pearl);
    }
  }
  for (const j of [-1, 1]) w.box(0, 3.59, 0.201, j < 0 ? 0.216 : 1.12, j < 0 ? 1.12 : 0.216, 0.219, mint);
}
function rib(w: Workshop) {
  const point = (j: number, x: number) => [x + 0.141 * Math.sin(j * 0.31), 0.129 * j, 0] as const;
  for (let j = 0; j < 10; j++) {
    w.beam(point(j, 0), point(j + 1, 0), 0.067, lilac);
    w.beam(point(j, 0.047), point(j + 1, 0.047), 0.028, flash);
  }
  for (const y of [0, 1.287]) w.box(0.013, y, 0, 0.151, 0.063, 0.167, brass);
}
function rack(w: Workshop) {
  for (const d of sides) {
    w.box(d * 0.918, 0.731, 0, 0.088, 1.451, 0.57, steel);
    w.box(d * 0.922, 0.749, 0.301, 0.056, 1.05, 0.042, flash);
    w.box(0, 0.725 + d * 0.681, 0, 1.849, 0.101, 0.627, iron);
  }
  for (let j = -5; j <= 5; j++) {
    const x = j * 0.153;
    w.beam([x, 0.077, -0.17], [x, 0.679, 0.214], 0.116, lilac);
    w.beam([x, 0.679, 0.214], [x, 1.392, -0.17], 0.116, fog);
    w.beam([x, 0.679, 0.292], [x, 1.373, -0.103], 0.027, pearl);
  }
}
function cart(w: Workshop) {
  w.addBeveledBox(0, 0.383, 0, 2.22, 0.197, 1.36, 0.053, iron);
  for (const side of sides) {
    w.box(1.021 * side, 0.627, 0, 0.109, 0.401, 1.348, brass);
    w.box(0.94 * side, 0.391, 0.687, 0.182, 0.082, 0.024, brake);
    for (const d of sides) wheel(w, 0.859 * side, 0.204, 0.419 * d, 0.197, copper);
  }
  w.box(0, 0.502, -0.632, 2.111, 0.213, 0.144, steel);
}
function carriage(w: Workshop) {
  w.addBeveledBox(0, 1.746, 0, 7.93, 2.875, 2.74, 0.282, solar);
  w.box(0, 0.603, 1.374, 7.567, 0.149, 0.062, brass);
  for (let j = -4; j <= 4; j++) {
    w.box(j * 0.784, 1.895, 1.39, 0.698, 1.531, 0.101, j % 3 ? glass : cobalt);
    w.box(j * 0.784, 2.495, 1.447, 0.618, 0.079, 0.014, flash);
    for (let d = -1; d <= 1; d++) w.box(j * 0.784 + d * 0.176, 1.759, 1.45, 0.072, 1.023, 0.038, lilac, 0, 0.147);
  }
  for (const d of sides) {
    w.box(d * 3.942, 1.945, 0, 0.11, 1.016, 2.043, glass);
    w.box(d * 3.991, 0.987, 0, 0.081, 0.167, 2.031, light);
    for (let j = 0; j < 2; j++) disc(w, d * (2.601 + 0.622 * j), 0.359, 1.02, 0.35, 0.311, iron);
  }
  seal(w, 2.941, 1.879, 1.478, 0.513);
}
function gauge(w: Workshop) {
  disc(w, 0, 0, 0, 0.44, 0.191, iron, 36);
  disc(w, 0, 0, 0.099, 0.401, 0.066, brass, 36);
  disc(w, 0, 0, 0.133, 0.367, 0.023, paper, 36);
  for (let j = -16; j <= 16; j++) {
    const a = j * 0.109;
    w.box(
      0.299 * Math.sin(a),
      0.299 * Math.cos(a),
      0.149,
      0.01,
      j % 4 ? 0.045 : 0.101,
      0.008,
      j > 13 ? brake : ink,
      0,
      -a
    );
  }
  disc(w, 0, 0, 0.17, 0.036, 0.07, copper);
}
function market(w: Workshop, fruit: boolean) {
  w.box(0, 1.66, 0, 3.261, 3.31, 0.276, iron);
  w.box(0, 1.592, 0.148, 3.079, 2.509, 0.097, glass);
  w.box(0, 0.456, 0.585, 3.241, 0.881, 0.961, solar);
  w.box(0, 0.913, 0.62, 3.261, 0.109, 1.04, brass);
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.358,
      m = i % 2 ? paper : fruit ? enamel : cobalt;
    w.box(x, 2.983, 0.796, 0.358, 0.061, 1.479, m, 0, 0, 0.295);
    w.box(x, 2.621, 1.482, 0.359, 0.265, 0.078, m);
    if (fruit) {
      for (let j = 0; j < 4 - Math.abs(i % 3); j++) {
        w.drum(x, 1.081 + j * 0.247, 0.626, 0.096, 0.221, amber, 8, 0.137);
        w.drum(x, 1.194 + j * 0.247, 0.626, 0.058, 0.102, brass, 7, 0.097);
        w.box(x, 1.252 + j * 0.247, 0.626, 0.021, 0.081, 0.026, leaf, 0, 0.296);
      }
    } else {
      w.drum(x, 1.071, 0.631, 0.045, 0.164, fog, 6, 0.14, 2.66);
      w.box(x, 1.074, 0.278, 0.131, 0.179, 0.114, jade, 0, 0, 0.22);
    }
  }
}
function dog(w: Workshop) {
  w.drum(0, 0.132, 0, 0.182, 0.223, cedar, 9, 0.348, 0.641);
  w.drum(0.192, 0.206, 0.136, 0.114, 0.181, iron, 7, 0.147);
  w.box(0.247, 0.164, 0.267, 0.144, 0.089, 0.103, ink);
  for (const d of sides) w.box(0.192 + d * 0.099, 0.259, 0.162, 0.047, 0.147, 0.08, ink, 0, -0.41 * d);
  w.beam([-0.243, 0.126, 0.091], [-0.023, 0.076, 0.221], 0.087, copper);
}

function key(w: Workshop) {
  disc(w, 0, 0.062, 0, 0.062, 0.025, brass);
  disc(w, 0, 0.062, 0.016, 0.036, 0.016, copper);
  w.box(0, -0.069, 0, 0.026, 0.162, 0.025, brass);
  for (let j = 0; j < 2; j++) w.box(0.019, -0.136 + j * 0.038, 0, 0.058, 0.018, 0.025, brass);
}
function receipt(w: Workshop) {
  w.box(0, 0, 0, 0.396, 0.229, 0.007, paper);
  seal(w, -0.096, -0.023, 0.008, 0.061);
  for (let j = 0; j < 3; j++) w.plate(0.055, 0.084 - j * 0.019, 0.006, 0.186 - j * 0.047, 0.006, copper);
  const points = [
    [-0.144, -0.069],
    [-0.071, 0.048],
    [-0.098, 0.046],
    [-0.083, -0.038],
    [0.069, 0.015],
    [0.14, 0.004],
  ];
  for (let j = 1; j < points.length; j++)
    w.beam([points[j - 1][0], points[j - 1][1], 0.029], [points[j][0], points[j][1], 0.029], 0.009, ink);
}
function certificate(w: Workshop) {
  w.box(0, 0, 0, 0.648, 0.405, 0.022, fog);
  w.box(0, 0, 0.013, 0.621, 0.38, 0.009, paper);
  w.plate(0, 0.111, 0.021, 0.43, 0.017, glass);
  for (let j = 0; j < 5; j++) w.plate(-0.069, 0.046 - j * 0.031, 0.021, 0.369 - 0.019 * j, 0.008, steel);
  for (const d of sides) {
    const x = 0.193 + 0.029 * d;
    w.box(x, -0.066, 0.022, 0.053, 0.116, 0.006, enamel);
    disc(w, x, -0.042, 0.028, 0.017, 0.009, brass);
    disc(w, x, -0.042, 0.034, 0.011, 0.008, glass);
  }
  for (let i = 0; i < 4; i++) disc(w, -0.268 + 0.072 * i, -0.143, 0.027, 0.013, 0.009, brass, 6);
}
function keyboard(w: Workshop, portable = false) {
  // The playable model leaves C5, G5, Bb5, C6 and D6 free to move.
  w.addBeveledBox(0, 0, 0, 1.067, 0.075, 0.312, 0.021, ink);
  for (const d of sides) w.box(d * 0.497, 0.041, 0, 0.085, 0.058, 0.31, solar);
  for (let j = 0; j < 14; j++) {
    const x = (j - 6.5) * 0.064;
    if (portable || ![0, 4, 7, 8].includes(j)) w.box(x, 0.051, 0, 0.061, 0.052, 0.269, pearl);
    if (j % 7 !== 2 && j % 7 !== 6 && (portable || j !== 5)) w.box(x + 0.032, 0.09, -0.054, 0.039, 0.042, 0.141, ink);
  }
  for (let j = 0; j < 5; j++) w.box(-0.497, 0.071, 0.043 * j - 0.087, 0.046, 0.005, 0.011, j === 2 ? amber : steel);
}
function price(w: Workshop) {
  // Blind punch marks with the same spacing on the school card and the final bill.
  for (let j = 0; j < 9; j++) {
    const x = -0.19 + j * 0.025;
    w.box(x, 0, 0, 0.012, 0.031 + 0.019 * (j % 3), 0.003, ink);
    if (j % 3 !== 2) w.box(x, 0.043, 0, 0.011, 0.009, 0.004, copper);
  }
  for (let j = 0; j < 5; j++) {
    w.box(0.069 + j * 0.03, 0, 0, 0.028, 0.103, 0.006, pearl);
    if (j !== 2 && j !== 4) w.box(0.084 + j * 0.03, 0.019, 0.005, 0.016, 0.068, 0.006, ink);
  }
}
function tile(w: Workshop) {
  for (let j = -7; j <= 7; j++)
    for (let i = -7; i <= 7; i++)
      w.plate(i * 0.57, 0.019, j * 0.57, 0.555, 0.555, Math.abs(i) === 3 ? jade : (i + j) % 5 ? fog : steel, true);
}
function handset(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.081, 0.409, 0.081, 0.024, steel);
  for (const d of sides) {
    disc(w, 0, d * 0.204, 0.04, 0.096, 0.114, iron);
    disc(w, 0, d * 0.204, 0.099, 0.085, 0.032, brass);
    disc(w, 0, d * 0.204, 0.118, 0.061, 0.012, ink);
    for (let i = -1; i <= 1; i++) w.plate(0, d * 0.204 + i * 0.02, 0.126, 0.056, 0.009, mint);
  }
}
function spool(w: Workshop) {
  disc(w, 0, 0, 0, 0.092, 0.294, copper);
  for (const d of sides) disc(w, 0, 0, d * 0.147, 0.119, 0.032, steel);
  seal(w, 0, 0, 0.172, 0.103);
}
function crowd(w: Workshop) {
  for (let j = -2; j < 3; j++) {
    const x = 0.708 * j,
      coat = [solar, cobalt, lilac, glass, iron][j + 2];
    w.drum(x, 1.14, 0, 0.254, 0.591, coat, 6, 0.13, 0.72);
    w.drum(x, 1.471, 0, 0.063, 0.187, iron);
    w.drum(x, 1.606, 0, 0.147, 0.261, coat, 5, 0.068);
    w.plate(x, 1.62, 0.145, 0.184, 0.029, mint);
    for (const d of sides) {
      w.beam([x + 0.197 * d, 1.368, 0], [x + 0.27 * d, 0.765, 0.131], 0.094, steel);
      w.beam([x + 0.09 * d, 0.915, 0], [x + 0.143 * d, 0.05, 0.146 * d], 0.121, ink);
      w.box(x + 0.143 * d, 0.057, 0.146 * d + 0.042, 0.135, 0.117, 0.237, iron);
    }
  }
}
function ear(w: Workshop) {
  const point = (i: number) =>
    [0.37 * Math.cos(i * 0.471) * (1 - 0.034 * i), 0.501 * Math.sin(i * 0.471) * (1 - 0.034 * i), 0.021 * i] as const;
  for (let j = 0; j < 24; j++) w.beam(point(j), point(j + 1), 0.087, j % 3 ? paper : porcelain);
  w.beam([-0.192, -0.231, 0.017], [0.047, -0.454, 0.052], 0.116, pearl);
}
function projector(w: Workshop) {
  w.addBeveledBox(0, 0.373, 0, 0.691, 0.566, 0.526, 0.059, cobalt);
  for (const d of sides) {
    disc(w, d * 0.217, 0.808, 0, 0.226, 0.154, ink);
    disc(w, d * 0.217, 0.808, 0.085, 0.17, 0.087, steel);
    for (let j = 0; j < 5; j++)
      disc(w, d * 0.217 + 0.113 * Math.cos(1.256 * j), 0.808 + 0.113 * Math.sin(1.256 * j), 0.132, 0.041, 0.019, ink);
  }
  disc(w, 0, 0.376, 0.296, 0.176, 0.239, ink);
  disc(w, 0, 0.376, 0.421, 0.123, 0.033, light);
}
export function glassboneModels(models: ModelMap) {
  const make = (id: string, fn: (w: Workshop) => void) => install(models, 'gbFilm_' + id, fn);
  const forms = {
    pell,
    pearl: pearlHead,
    fin,
    ward,
    monitors,
    mailWall,
    luggage,
    dust,
    snapshot,
    envelope,
    rain,
    window: windowFrame,
    desk,
    stair,
    tread,
    plaque,
    bed,
    bottle,
    pharmacy,
    rib,
    rack,
    cart,
    carriage,
    gauge,
    dog,
    key,
    receipt,
    certificate,
    keyboard,
    price,
    tile,
    handset,
    spool,
    crowd,
    ear,
    projector,
  };
  for (const [id, fn] of Object.entries(forms)) make(id, fn);
  for (const who of Object.keys(coats) as (keyof typeof coats)[]) {
    make(who, (w) => body(w, who));
    make(who + 'Head', (w) => face(w, who));
  }
  make('lavender', (w) => fingers(w, lilac, false));
  make('glove', (w) => fingers(w, brass, false));
  make('blueHand', (w) => fingers(w, cobalt, false));
  make('hand', (w) => fingers(w, jade, false));
  make('roseHand', (w) => fingers(w, rose, false));
  make('indexFinger', (w) => fingers(w, cobalt, true));
  make('microphone', (w) => {
    w.drum(0, 0.014, 0, 0.104, 0.028, iron, 12);
    w.drum(0, 0.119, 0, 0.017, 0.192, brass);
    w.addBeveledBox(0, 0.294, 0, 0.152, 0.227, 0.111, 0.032, steel);
    for (let j = -2; j <= 2; j++) w.box(0, 0.294 + 0.029 * j, 0.061, 0.117, 0.014, 0.012, ink);
    w.box(0, 0.202, 0.058, 0.047, 0.016, 0.019, brake);
  });
  make('jawKey', (w) => {
    w.addBeveledBox(0.057, 0.023, 0, 0.084, 0.046, 0.073, 0.012, copper);
    for (const d of sides) {
      w.beam([0.087, 0.026, d * 0.024], [-0.117, 0.026, d * 0.049], 0.022, brass);
      for (let j = 0; j < 4; j++) w.box(-0.108 + 0.024 * j, 0.027, d * 0.028, 0.013, 0.025, 0.031, amber);
    }
    w.drum(0.058, 0.051, 0, 0.013, 0.014, steel, 8);
  });
  make('clasp', (w) => {
    w.addBeveledBox(0, 0, 0, 0.182, 0.047, 0.089, 0.011, brass);
    w.box(0, 0, 0.044, 0.109, 0.022, 0.012, amber);
    for (const d of sides) w.box(0.078 * d, 0.016, -0.019, 0.029, 0.073, 0.104, copper);
  });
  make('piston', (w) => limb(w, iron, 1));
  make('blueArm', (w) => limb(w, cobalt, 1));
  make('sleeve', (w) => limb(w, rose, 1.5));
  make('leg', (w) => limb(w, glass, 1.09));
  make('brace', (w) => limb(w, brass, 1.22));
  make('shoe', (w) => w.addBeveledBox(0, -0.028, 0.041, 0.151, 0.126, 0.269, 0.038, ink));
  make('green', (w) => doubleDoor(w, true));
  make('steel', (w) => doubleDoor(w, false));
  make('bike', (w) => bike(w, cobalt));
  make('taxi', (w) => bike(w, brass));
  make('fruit', (w) => market(w, true));
  make('fish', (w) => market(w, false));
  make('portable', (w) => keyboard(w, true));
  make('coin', (w) => w.drum(0, 0.012, 0, 0.057, 0.024, brass, 12));
  make('lamp', (w) => {
    w.drum(0, 1.551, 0, 0.047, 3.101, iron, 8, 0.091);
    w.drum(0, 3.182, 0, 0.216, 0.151, brass, 8, 0.084);
    w.drum(0, 3.438, 0, 0.254, 0.371, light, 8, 0.201);
    w.drum(0, 3.701, 0, 0.043, 0.16, ink, 8, 0.292);
  });
}

// Ward monitors and the dispatch shelves are shallow reverse sets. Their warm racks
// keep the cyan and lavender facets legible when viewed through a glass window.
function monitors(w: Workshop) {
  w.box(0, 2, 0, 11, 4, 0.206, iron);
  for (let j = -5; j <= 5; j++) {
    const x = j * 0.991;
    w.box(x, 1.841, 0.129, 0.978, 3.501, 0.093, j % 3 ? solar : glass);
    w.box(x, 2.931, 0.218, 0.827, 0.201, 0.093, ink);
    w.box(x, 2.935, 0.27, 0.68, 0.069, 0.037, j === 0 ? amber : flash);
    w.box(x, 1.386, 0.247, 0.754, 0.501, 0.112, steel);
    w.box(x, 1.396, 0.312, 0.686, 0.418, 0.036, ink);
    for (let i = 0; i < 6; i++)
      w.box(x - 0.241 + i * 0.093, 1.396, 0.334, 0.041, 0.041 + (i % 3) * 0.071, 0.012, i === 4 ? violet : mint);
    w.box(x, 0.618, 0.194, 0.903, 0.39, 0.116, glass);
  }
  w.box(0, 2.387, 0.283, 11, 0.057, 0.198, steel);
  for (let j = 0; j < 3; j++) w.box(0, 0.892 + j * 0.052, 0.247, 11, 0.022, 0.074, j === 1 ? brass : iron);
}
function mailWall(w: Workshop) {
  for (const d of sides) {
    w.box(d * 3.64, 1.873, 0, 3.26, 3.748, 0.383, ink);
    for (let j = 0; j < 5; j++)
      for (let i = 0; i < 6; i++) {
        const x = d * (2.374 + j * 0.633),
          y = 0.312 + i * 0.586;
        w.box(x, y, 0.219, 0.614, 0.569, 0.113, (i + j) % 3 ? iron : solar);
        w.box(x, y + 0.139, 0.292, 0.381, 0.048, 0.069, brass);
        w.plate(x - 0.119 * d, y - 0.084, 0.283, 0.236, 0.121, (j + i) % 4 ? paper : fog);
      }
  }
  for (let i = 0; i < 8; i++) w.box(0, 2.541 + i * 0.126, 0.244, 4.13, 0.087, 0.157, solar, 0, 0, -0.41);
}
function luggage(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.773, 0.226, 0.512, 0.043, brass);
  w.box(0, 0.014, 0, 0.781, 0.031, 0.518, copper);
  for (const d of sides) {
    w.box(d * 0.268, 0, 0, 0.071, 0.236, 0.524, iron);
    w.box(d * 0.268, 0.041, 0.267, 0.081, 0.062, 0.023, steel);
  }
  w.box(0, -0.014, 0.273, 0.234, 0.049, 0.032, ink);
}
function dust(w: Workshop) {
  w.drum(0, 0, 0, 0.344, 0.009, fog, 20);
  for (const d of sides)
    for (let j = 0; j < 5; j++) {
      w.box(d * (0.46 + j * 0.161), 0, 0, 0.126, 0.012, 0.83, steel);
      w.box(d * (0.46 + j * 0.161), 0.007, 0, 0.092, 0.009, 0.671, iron);
      w.box(d * (0.46 + j * 0.161), 0.014, 0.208, 0.092, 0.009, 0.068, j % 2 ? mint : brass);
    }
}
function snapshot(w: Workshop) {
  w.box(0, 0, 0, 0.917, 0.036, 0.617, paper);
  w.box(0, 0.021, 0, 0.842, 0.012, 0.532, ink);
  for (let j = -4; j <= 4; j++) {
    const x = j * 0.077;
    w.box(x, 0.035, -0.124, 0.073, 0.021, 0.126, j % 2 ? fog : brass);
    w.box(x, 0.034, 0.058, 0.07, 0.017, 0.056, j % 3 ? amber : paper);
  }
  w.box(0, 0.035, 0.108, 0.682, 0.014, 0.037, copper);
  for (const d of sides) {
    w.box(0.349 * d, 0.039, 0, 0.018, 0.017, 0.36, steel);
    w.box(0.204 * d, 0.041, 0.181, 0.318, 0.013, 0.011, brass);
  }
}
function envelope(w: Workshop) {
  w.box(0, 0, 0, 0.394, 0.226, 0.009, paper);
  for (const d of sides) w.beam([d * 0.187, 0.101, 0.009], [0, -0.019, 0.009], 0.009, copper);
  disc(w, 0, -0.019, 0.016, 0.021, 0.009, rose);
}
