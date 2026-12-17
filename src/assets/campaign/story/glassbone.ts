import {
  Workshop,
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
  cedar,
  amber,
} from '../../environment/workshop.js';
import { courierParts } from '../legends.js';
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

// Reuse Pell's field mesh. These mounts let the film animate the six glass
// fins, the relay lamps and the visor without moving her hands off the keys.
function pellRig(models: ModelMap) {
  const mount = (name: string, build: (w: Workshop) => void, x = 0, y = 0, z = 0) => {
    const part = new Workshop();
    build(part);
    install(models, 'gbFilm_' + name, (w) => w.merge(part, -x, -y, -z));
  };
  mount('shell', (w) => {
    courierParts.hull(w);
    courierParts.relay(w);
    // Link hardware and the dark sockets become visible at portrait distance.
    w.box(0, 0.868, 0.829, 0.86, 0.182, 0.016, ink);
    for (const d of sides) {
      w.beam([d * 0.221, 0.86, 0.195], [d * 0.352, 0.86, 0.659], 0.068, iron);
      w.beam([0.468 * d, 1.244, 0.115], [0.493 * d, 1.241, 0.421], 0.109, iron);
      w.addCylinder(d * 0.456, 1.244, 0.115, 0.092, 0.133, 0.126, 14, { ...steel, axis: 'x' });
      w.addCylinder(d * 0.532, 1.244, 0.115, 0.061, 0.061, 0.044, 12, { ...brass, axis: 'x' });
      for (const y of [0.744, 0.934]) disc(w, 0.447 * d, y, 0.837, 0.018, 0.022, steel, 8);
    }
    w.drum(0, 0.246, 0, 0.139, 0.044, ink, 12);
    w.drum(0, 0.213, 0, 0.119, 0.033, violet, 12);
  });
  mount(
    'visor',
    (w) => {
      courierParts.head(w);
      w.addBeveledBox(0, 1.57, 0.532, 0.55, 0.184, 0.052, 0.022, ink);
      w.box(0, 1.609, 0.601, 0.428, 0.013, 0.009, pearl);
      for (const d of sides) {
        w.addCylinder(d * 0.313, 1.571, 0.205, 0.103, 0.103, 0.118, 12, { ...iron, axis: 'x' });
        w.addCylinder(d * 0.375, 1.571, 0.205, 0.071, 0.071, 0.017, 12, { ...steel, axis: 'x' });
        w.addCylinder(d * 0.389, 1.571, 0.205, 0.031, 0.031, 0.017, 8, { ...brass, axis: 'x' });
      }
    },
    0,
    1.57,
    0.21
  );
  for (const d of sides)
    for (let i = 0; i < 3; i++)
      mount('fin' + d + '_' + i, (w) => courierParts.fin(w, d, i), d * 0.297, 0.692, -0.096 * i);
  for (let i = -2; i <= 2; i++) mount('relay' + i, (w) => courierParts.lamp(w, i, false));
}

function face(w: Workshop, who: keyof typeof coats) {
  const surface = who === 'asta' ? lilac : who === 'rill' ? fog : coats[who];
  w.addPrism(0, -0.025, 0.009, 10, 0.154, 0.05, 0.26, { ...surface, aspectZ: 1.13, topOffsetZ: -0.015 });
  w.addPrism(0, 0.155, -0.005, 10, 0.017, 0.154, 0.104, { ...surface, topOffsetX: -0.068, topOffsetZ: -0.068 });
  w.addBeveledBox(0, 0.014, 0.132, 0.248, 0.109, 0.065, 0.025, { ...ink, rot: [0, 0, 0.185] });
  const optic = who === 'index' ? amber : who === 'teacher' ? light : mint;
  w.box(0, 0.015, 0.166, 0.202, 0.014, 0.011, optic, 0, 0.185);
  for (const d of sides) {
    const eye = d * 0.057;
    disc(w, eye, 0.015 + 0.185 * eye, 0.17, 0.024, 0.013, optic, 12);
    disc(w, eye, 0.015 + 0.185 * eye, 0.179, 0.013, 0.009, glass, 12);
    disc(w, eye - 0.004, 0.022 + 0.185 * eye, 0.186, 0.007, 0.007, pearl, 8);
    w.addCylinder(0.138 * d, 0, -0.003, 0.054, 0.054, 0.029, 12, { ...iron, axis: 'x' });
    w.addCylinder(0.152 * d, 0, -0.003, 0.037, 0.037, 0.019, 12, { ...brass, axis: 'x' });
    w.addCylinder(0.163 * d, 0, -0.003, 0.013, 0.013, 0.014, 8, { ...steel, axis: 'x' });
    w.beam([0.132 * d, 0.057, 0], [0.052 * d, 0.174, -0.067], 0.014, fog);
    w.beam([0.117 * d, -0.045, 0.073], [0.044 * d, -0.123, 0.093], 0.018, steel);
    w.beam([0.111 * d, 0.079, 0.093], [0.053 * d, 0.163, 0.064], 0.008, pearl);
  }
  if (who === 'asta')
    for (let j = 0; j < 7; j++)
      disc(w, 0, 0.147, -0.12 - j * 0.022, 0.058 + 0.054 * Math.sin(j * 0.53), 0.017, j % 2 ? steel : fog);
  if (who === 'prism') w.beam([-0.105, 0.091, -0.035], [-0.212, 0.193, -0.168], 0.022, mint);
}
function body(w: Workshop, who: keyof typeof coats) {
  const m = coats[who];
  w.drum(0, 1.032, 0, 0.149, 0.298, iron, 6, 0.115, 0.74);
  w.drum(0, 1.253, 0, 0.256, 0.333, m, 12, 0.124, 0.72);
  w.drum(0, 1.412, 0, 0.195, 0.094, m, 12, 0.251, 0.76);
  w.drum(0, 1.512, 0, 0.061, 0.213, ink);
  w.drum(0, 1.505, 0, 0.073, 0.031, brass);
  w.drum(0, 0.941, 0, 0.145, 0.137, ink, 6, 0.18, 0.77);
  w.drum(0, 0.996, 0, 0.158, 0.062, brass, 8, 0.15, 0.8);
  w.drum(0, 1.449, 0, 0.173, 0.038, iron, 12, 0.208, 0.72);
  w.drum(0, 1.476, 0, 0.133, 0.022, steel, 12, 0.162, 0.77);
  w.box(0, 1.304, 0.146, 0.028, 0.173, 0.03, who === 'index' ? amber : mint, 0, 0, 0.32);
  for (const d of sides) {
    disc(w, 0.236 * d, 1.383, 0, 0.087, 0.162, m, 12);
    disc(w, 0.236 * d, 1.383, 0.064, 0.064, 0.047, iron, 12);
    disc(w, 0.236 * d, 1.383, 0.094, 0.034, 0.019, brass, 10);
    for (let j = 0; j < 3; j++)
      w.beam(
        [d * 0.046, 1.157 - 0.047 * j, 0.114],
        [d * 0.131, 1.193 - 0.047 * j, 0.082],
        0.012,
        j === 1 ? brass : steel
      );
    w.box(0.089 * d, 1, 0.123, 0.047, 0.084, 0.039, iron);
    w.beam([d * 0.197, 1.39, 0.076], [d * 0.042, 1.221, 0.13], 0.026, who === 'teacher' ? porcelain : steel);
  }
  if (who === 'prism') {
    // A single diagonal shoulder mirror with a long taper rising over the anatomical left shoulder.
    w.addPrism(-0.1, 1.324, -0.23, 4, 0.182, 0.008, 1.96, { ...fog, aspectZ: 0.27, rot: [-0.14, 0, -0.409] });
    w.addPrism(0.34, 2.343, -0.372, 4, 0.009, 0.182, 0.31, { ...jade, aspectZ: 0.27, rot: [-0.14, 0, -0.409] });
    for (const d of sides)
      w.box(0.192 + 0.046 * d, 1.998 - 0.02 * d, -0.334, 0.068, 0.285, 0.088, pearl, 0, -0.409, -0.14);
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
    w.addBeveledBox(x, 0.052 + fall * 0.35, 0.012, 0.024, 0.048 - fall * 0.52, 0.036, 0.005, m);
    disc(w, x, 0.034 + fall * 0.69, 0.021, 0.013, 0.033, ink, 10);
    w.addBeveledBox(x, 0.018 + fall, 0.024 + fall * 0.29, 0.023, 0.033, 0.031, 0.006, {
      ...steel,
      rot: [fall * 19, 0, 0],
    });
    w.box(x, 0.111, 0.039, 0.014, 0.056, 0.009, steel);
  }
  w.beam([-0.057, 0.132, 0.01], [-0.083, 0.071, 0.042], 0.031, m);
  w.beam([-0.083, 0.071, 0.042], [-0.048, 0.038, 0.062], 0.027, steel);
}
// Socket at 0, exposed steel piston at 1, stretched by the rig along the bone.
function limb(w: Workshop, m: Paint, thick: number) {
  disc(w, 0, 0, 0.019, 0.168 * thick, 0.163, iron, 14);
  for (const d of sides) {
    w.addCylinder(0.141 * d * thick, 0, 0, 0.128, 0.128, 0.059, 12, { ...ink, axis: 'x' });
    w.addCylinder(0.174 * d * thick, 0, 0, 0.088, 0.088, 0.033, 12, { ...steel, axis: 'x' });
    w.addCylinder(0.195 * d * thick, 0, 0, 0.041, 0.041, 0.018, 8, { ...brass, axis: 'x' });
  }
  w.addPrism(0, 0, 0.438, 12, 0.102 * thick, 0.173 * thick, 0.627, { ...m, axis: 'z' });
  disc(w, 0, 0, 0.819, 0.084 * thick, 0.355, steel, 8);
  disc(w, 0, 0, 0.753, 0.121 * thick, 0.068, brass, 8);
  w.box(0, 0.112 * thick, 0.376, 0.046, 0.055, 0.392, iron);
  w.box(0, 0.142 * thick, 0.314, 0.029, 0.009, 0.149, m === brass ? light : fog);
  disc(w, 0, 0, 0.92, 0.102 * thick, 0.043, iron, 12);
}
// Garment Ward. Keep a clear centre for long tracking shots and the street glimpsed
// through the apartment windows. A strip of raised tile catches the shifting rain.
function ward(w: Workshop) {
  for (const d of sides) {
    // Planted rain gardens sit beyond the kerb, with open drainage slots
    // between each pair and a feed pipe from the elevated tram line.
    for (const j of [-1, 0, 1]) {
      const z = -3.45 + j * 5.43;
      w.planter(7.75 * d, 0.083, z, 2.25, 1.26);
      w.plate(6.593 * d, 0.084, z, 0.412, 1.626, ink, true);
      for (let i = -4; i <= 4; i++) w.plate(6.593 * d, 0.086, z + i * 0.165, 0.377, 0.071, steel, true);
    }
    w.addPipe(
      [
        [9.54 * d, 5.75, -5.29],
        [9.54 * d, 0.67, -5.29],
        [9.29 * d, 0.36, -5.29],
        [8.774 * d, 0.36, -5.29],
      ],
      0.091,
      8,
      copper
    );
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
function windowFrame(w: Workshop) {
  w.box(0, 0.649, 0.021, 10.721, 0.028, 0.219, ink);
  for (const d of sides) {
    w.box(0, 0.674, 0.103 * d, 10.671, 0.027, 0.033, brass);
    w.beam([4.21 * d, 0.611, 0.044], [5.21 * d, 1.48, 0.044], 0.151, iron);
    w.plate(3.872 * d, 0.314, 0.119, 2.138, 0.359, ink);
    for (let i = 0; i < 4; i++) w.plate(3.872 * d, 0.199 + i * 0.075, 0.129, 2.037, 0.031, steel);
  }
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
function stair(w: Workshop) {
  for (let i = 0; i < 16; i++) {
    w.box(0, 0.088 * (i + 1), -0.33 * i, 3.64, 0.176 * (i + 1), 0.33, solar);
    w.box(0, 0.176 * (i + 1) - 0.031, -0.33 * i + 0.087, 3.64, 0.065, 0.19, i % 4 ? steel : jade);
  }
  for (const d of sides) {
    w.addPipe(
      [
        [d * 1.743, 0.112, 0.219],
        [d * 1.743, 0.954, 0.219],
        [d * 1.743, 1.03, 0.09],
        [d * 1.743, 3.747, -5.02],
        [d * 1.743, 3.747, -5.43],
      ],
      0.052,
      10,
      brass
    );
    w.beam([d * 1.743, 0.503, 0.08], [d * 1.743, 3.22, -5.02], 0.033, steel);
    for (let j = 0; j < 16; j++)
      w.plate(d * 1.519, 0.176 * (j + 1) + 0.003, -j * 0.33, 0.193, 0.116, j % 4 ? ink : amber, true);
    for (let j = 0; j <= 5; j++) w.box(1.743 * d, 0.584 + 0.528 * j, -0.99 * j, 0.056, 0.871, 0.056, iron);
  }
}
function tread(w: Workshop) {
  for (const d of sides) w.addCylinder(1.237 * d, -0.028, 0.016, 0.043, 0.043, 0.312, 8, { ...brass, axis: 'x' });
  for (const z of [0.082, 0.173, 0.264, 0.353]) w.plate(0, 0.002, z, 1.972, 0.034, iron, true);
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
      for (const d of sides) w.plate(x + 0.118 * d, -0.05, z, 0.009, 0.009, copper, true);
      // Two engraved rows, with a highlighted courier seal on the surviving name.
      for (let n = 0; n < 5; n++)
        w.plate(x - 0.087 + n * 0.033, -0.049, z - 0.008, n === j ? 0.013 : 0.026, 0.009, ink, true);
      w.plate(x - 0.036, -0.049, z + 0.011, 0.137 - 0.009 * j, 0.005, copper, true);
      w.plate(x + 0.083, -0.049, z, 0.021, 0.037, i === 0 && j === 2 ? jade : copper, true);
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
  for (const d of sides) {
    const x = 0.548 * d;
    w.addPipe(
      [
        [x, 0.807, 0.074],
        [x, 0.82, 0.181],
        [x, 1.198, 0.181],
        [x, 1.211, 0.074],
      ],
      0.036,
      10,
      brass
    );
    for (const y of [0.807, 1.211]) disc(w, x, y, 0.084, 0.067, 0.054, steel);
    w.plate(0.683 * d, 1.432, 0.078, 0.019, 2.591, iron);
    for (let j = -2; j <= 2; j++) w.plate(0.687 * d, 1.434 + j * 0.579, 0.083, 0.036, 0.057, brass);
    w.box(0.672 * d, 1.39, -0.077, 0.042, 2.719, 0.021, steel);
    w.box(0.522 * d, 1.01, -0.081, 0.056, 0.386, 0.017, brass);
  }
  for (let j = -3; j <= 3; j++) w.box(j * 0.143, 0.323, 0.099, 0.049, 0.262, 0.012, steel, 0, -0.436);
}
function bed(w: Workshop) {
  w.addBeveledBox(0, 0.657, 0, 2.296, 0.209, 1.054, 0.061, pearl);
  w.addBeveledBox(-0.766, 0.788, 0, 0.468, 0.112, 0.713, 0.054, fog);
  w.addBeveledBox(0.329, 0.845, 0, 1.547, 0.314, 1.063, 0.104, solar);
  for (let j = 0; j < 5; j++)
    w.box(0.209 + j * 0.147, 0.967, 0.013, 0.042, 0.083, 1.041, j % 2 ? steel : fog, 0.088, 0, -0.064);
  w.addBeveledBox(0, 0.512, 0, 2.38, 0.105, 1.087, 0.038, iron);
  for (const d of sides) {
    w.addPipe(
      [
        [0.281, 0.568, d * 0.531],
        [0.281, 0.827, d * 0.531],
        [0.342, 0.872, d * 0.531],
        [0.93, 0.872, d * 0.531],
        [0.981, 0.825, d * 0.531],
        [0.981, 0.568, d * 0.531],
      ],
      0.029,
      8,
      steel
    );
    w.beam([d * 0.912, 0.117, -0.326], [-d * 0.851, 0.464, -0.326], 0.069, steel);
  }
  for (const d of sides) {
    w.box(1.19 * d, 0.871, 0, 0.058, 0.606, 1.061, steel);
    for (const side of sides) {
      const x = d * 1.021,
        z = 0.469 * side;
      w.box(x, 0.308, z, 0.079, 0.346, 0.081, iron);
      disc(w, x, 0.092, z, 0.092, 0.076, ink);
      disc(w, x, 0.092, z + 0.036, 0.046, 0.019, steel, 8);
      w.drum(x, 0.194, z, 0.059, 0.076, brass);
    }
  }
  faceAtPillow(w);
}
function faceAtPillow(w: Workshop) {
  const patient = new Workshop();
  face(patient, 'asta');
  w.merge(patient, -0.721, 0.978, 0.051, -Math.PI / 2, 0, Math.PI / 2);
  // Keep shoulder and upper arm resting above the blanket top (y=1.002) so the arm connects cleanly to the bed hand.
  w.drum(-0.515, 0.962, 0.165, 0.142, 0.172, lilac);
  w.beam([-0.515, 0.992, 0.235], [-0.24, 1.032, 0.442], 0.114, lilac);
  disc(w, -0.24, 1.032, 0.442, 0.068, 0.094, steel);
}
function bottle(w: Workshop) {
  w.drum(0, 0.131, 0, 0.074, 0.243, cobalt, 10);
  w.drum(0, 0.274, 0, 0.038, 0.052, fog, 10, 0.076);
  w.drum(0, 0.319, 0, 0.038, 0.061, glass);
  w.drum(0, 0.36, 0, 0.051, 0.031, steel, 12);
  w.drum(0, 0.378, 0, 0.042, 0.006, brass, 12);
  w.drum(0, 0.025, 0, 0.078, 0.027, glass, 12, 0.069);
  for (let j = 0; j < 3; j++) w.drum(0, 0.301 + j * 0.017, 0, 0.043, 0.007, brass, 12);
  w.plate(0, 0.076, 0.076, 0.082, 0.035, porcelain);
  for (let j = -2; j <= 2; j++) w.plate(j * 0.012, 0.076, 0.077, 0.006, j % 2 ? 0.012 : 0.024, solar);
  w.box(-0.037, 0.144, 0.069, 0.009, 0.186, 0.005, pearl);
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
  for (const y of [0, 1.287]) {
    w.addBeveledBox(0.013, y, 0, 0.151, 0.063, 0.167, 0.013, brass);
    disc(w, 0.016, y, 0.084, 0.019, 0.013, iron);
    for (let j = -1; j <= 1; j++) w.box(0.013 + 0.036 * j, y === 0 ? -0.053 : 1.34, 0, 0.016, 0.047, 0.029, steel);
  }
  for (let j = 2; j < 9; j += 2) w.box(0.142 * Math.sin(j * 0.31), j * 0.129, 0, 0.088, 0.033, 0.088, copper);
}
function cart(w: Workshop) {
  w.addBeveledBox(0, 0.383, 0, 2.22, 0.197, 1.36, 0.053, iron);
  for (const side of sides) {
    w.box(1.021 * side, 0.627, 0, 0.109, 0.401, 1.348, brass);
    w.box(0.94 * side, 0.391, 0.687, 0.182, 0.082, 0.024, brake);
    for (const d of sides) wheel(w, 0.859 * side, 0.204, 0.419 * d, 0.197, copper);
  }
  w.box(0, 0.502, -0.632, 2.111, 0.213, 0.144, steel);
  for (const d of sides) {
    w.addPipe(
      [
        [0.813 * d, 0.484, -0.61],
        [0.813 * d, 1.136, -0.61],
        [0.7 * d, 1.227, -0.61],
        [0, 1.227, -0.61],
      ],
      0.032,
      8,
      steel
    );
    w.plate(0.511 * d, 0.382, 0.686, 0.493, 0.113, ink);
    for (let i = 0; i < 4; i++) w.box((0.326 + 0.121 * i) * d, 0.383, 0.69, 0.057, 0.107, 0.012, brass, 0, -0.311);
  }
  for (let j = -4; j <= 4; j++) w.plate(j * 0.211, 0.483, 0.016, 0.171, 1.046, steel, true);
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
  for (let j = 0; j < 6; j++) {
    const a = (j * Math.PI) / 3;
    const x = 0.418 * Math.cos(a),
      y = 0.418 * Math.sin(a);
    disc(w, x, y, 0.103, 0.015, 0.014, steel, 8);
    w.box(x, y, 0.111, 0.019, 0.004, 0.002, ink, 0, a);
  }
  // The mechanical counter and the overload stop sit below the sweep.
  w.addBeveledBox(0, -0.198, 0.153, 0.254, 0.086, 0.016, 0.007, iron);
  for (let j = -2; j <= 2; j++) {
    w.plate(0.045 * j, -0.198, 0.163, 0.036, 0.059, ink);
    w.plate(0.045 * j, -0.198, 0.164, 0.02, 0.034, j === 2 ? brake : paper);
    w.plate(0.045 * j, -0.198, 0.165, 0.009, 0.022, ink);
  }
  disc(w, 0, 0, 0.17, 0.036, 0.07, copper);
  disc(w, 0, 0, 0.207, 0.021, 0.009, brass);
  w.beam([-0.247, -0.266, 0.153], [-0.227, -0.188, 0.153], 0.004, steel);
  w.beam([-0.227, -0.188, 0.153], [-0.249, -0.138, 0.153], 0.004, steel);
  w.beam([-0.227, -0.188, 0.153], [-0.175, -0.157, 0.153], 0.003, steel);
}
function receipt(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.396, 0.229, 0.007, 0.003, paper);
  for (let j = -4; j <= 4; j++) disc(w, 0.18, j * 0.022, 0.004, 0.005, 0.002, copper, 6);
  for (const d of sides) w.plate(0, d * 0.1, 0.006, 0.326, 0.003, brass);
  w.plate(0.036, -0.071, 0.006, 0.202, 0.005, steel);
  for (let j = 0; j < 5; j++) w.plate(0.017 + j * 0.027, -0.054, 0.006, 0.017, 0.012, j === 2 ? rose : solar);
  seal(w, -0.096, -0.023, 0.008, 0.061);
  for (let j = 0; j < 3; j++) w.plate(0.055, 0.084 - j * 0.019, 0.006, 0.186 - j * 0.047, 0.006, copper);
  // The seal has split diagonally, just below Pell's own signature.
  w.beam([-0.152, -0.006, 0.039], [-0.096, -0.018, 0.039], 0.005, ink);
  w.beam([-0.096, -0.018, 0.039], [-0.059, -0.064, 0.039], 0.005, ink);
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
  w.addBeveledBox(0, 0, 0, 0.648, 0.405, 0.022, 0.009, fog);
  for (const d of sides) {
    w.plate(0, d * 0.164, 0.021, 0.545, 0.006, brass);
    w.plate(d * 0.272, 0, 0.021, 0.005, 0.331, brass);
  }
  for (let j = 0; j < 8; j++) w.plate(-0.234 + j * 0.044, 0.068, 0.021, 0.023, 0.01, j % 2 ? jade : solar);
  disc(w, 0.193, -0.066, 0.019, 0.098, 0.003, brass, 32);
  disc(w, 0.193, -0.066, 0.021, 0.089, 0.003, porcelain, 32);
  w.box(0, 0, 0.013, 0.621, 0.38, 0.009, paper);
  w.plate(0, 0.111, 0.021, 0.43, 0.017, glass);
  for (let j = 0; j < 5; j++) w.plate(-0.069, 0.046 - j * 0.031, 0.021, 0.369 - 0.019 * j, 0.008, steel);
  for (const d of sides) {
    const x = 0.193 + 0.029 * d;
    w.box(x, -0.066, 0.025, 0.053, 0.116, 0.006, enamel);
    w.plate(x, -0.095, 0.029, 0.038, 0.039, glass);
    w.box(x - d * 0.017, -0.071, 0.031, 0.005, 0.021, 0.005, brass);
    disc(w, x, -0.042, 0.028, 0.017, 0.009, brass);
    disc(w, x, -0.042, 0.034, 0.011, 0.008, glass);
  }
  for (let i = 0; i < 4; i++) disc(w, -0.268 + 0.072 * i, -0.143, 0.027, 0.013, 0.009, brass, 6);
}
// Key fronts travel past the felt, with the same instrument and key profile
// when it is strapped to the teacher's back and when it rests on Pell's lap.
function keyCap(w: Workshop, black: boolean, x = 0, y = 0, z = 0) {
  if (black) {
    w.addBeveledBox(x, y, z, 0.039, 0.042, 0.141, 0.005, ink);
    w.plate(x, y + 0.0215, z + 0.004, 0.023, 0.111, iron, true);
  } else {
    w.addBeveledBox(x, y, z, 0.061, 0.052, 0.269, 0.004, pearl);
    w.box(x, y - 0.009, z + 0.13, 0.055, 0.018, 0.013, porcelain);
    w.plate(x, y + 0.0265, z + 0.116, 0.05, 0.003, fog, true);
  }
}
function keyboard(w: Workshop, portable = false) {
  w.addBeveledBox(0, -0.009, 0, 1.067, 0.057, 0.312, 0.019, ink);
  w.box(0, 0.019, -0.139, 0.942, 0.062, 0.021, rose);
  w.box(0, -0.006, 0.156, 1.013, 0.011, 0.006, brass);
  for (const d of sides) {
    const x = d * 0.497;
    w.addBeveledBox(x, 0.028, 0, 0.085, 0.084, 0.31, 0.011, solar);
    for (const z of [-0.131, 0.131]) w.drum(x, 0.071, z, 0.008, 0.004, brass, 8);
    w.box(d * 0.451, 0.048, 0, 0.006, 0.061, 0.281, steel);
  }
  for (let i = -2; i <= 2; i++) w.plate(0.497, 0.071, i * 0.022, 0.051, 0.011, ink, true);
  for (let j = 0; j < 14; j++) {
    const x = (j - 6.5) * 0.064;
    if (portable || ![0, 4, 7, 8].includes(j)) keyCap(w, false, x, 0.051, 0);
    if (j % 7 !== 2 && j % 7 !== 6 && (portable || j !== 5)) keyCap(w, true, x + 0.032, 0.09, -0.054);
  }
  for (let j = 0; j < 5; j++) w.box(-0.497, 0.071, 0.043 * j - 0.087, 0.046, 0.005, 0.011, j === 2 ? amber : steel);
}
function cardStock(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.478, 0.251, 0.011, 0.005, paper);
  // Only the obverse has the school's emblem. The first turn reveals a blank reverse.
  for (const side of sides) {
    w.box(0, 0.109 * side, -0.006, 0.441, 0.003, 0.001, copper);
    w.box(0.22 * side, 0, -0.006, 0.003, 0.216, 0.001, copper);
    w.box(0.042 * side, 0.013, -0.008, 0.008, 0.091, 0.004, solar);
    disc(w, 0.042 * side + 0.014, -0.039, -0.008, 0.021, 0.004, solar, 12);
  }
  w.box(0, 0.066, -0.008, 0.091, 0.011, 0.004, solar, 0, 0.165);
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
function spool(w: Workshop) {
  disc(w, 0, 0, 0, 0.092, 0.294, copper, 18);
  const winding = (j: number) =>
    [0.094 * Math.cos(j * 0.571), 0.094 * Math.sin(j * 0.571), -0.132 + j * 0.003] as const;
  for (let j = 0; j < 88; j++) w.beam(winding(j), winding(j + 1), 0.012, brass);
  for (const d of sides) disc(w, 0, 0, d * 0.147, 0.119, 0.032, steel);
  seal(w, 0, 0, 0.172, 0.103);
}
function ear(w: Workshop) {
  const point = (i: number) =>
    [0.37 * Math.cos(i * 0.471) * (1 - 0.034 * i), 0.501 * Math.sin(i * 0.471) * (1 - 0.034 * i), 0.021 * i] as const;
  for (let j = 0; j < 24; j++) w.beam(point(j), point(j + 1), 0.087, j % 3 ? paper : porcelain);
  w.beam([-0.192, -0.231, 0.017], [0.047, -0.454, 0.052], 0.116, pearl);
}
export function glassboneModels(models: ModelMap) {
  const make = (id: string, fn: (w: Workshop) => void) => install(models, 'gbFilm_' + id, fn);
  pellRig(models);
  const forms = {
    money,
    shoebox,
    newsprint,
    waterfront,
    chartBase,
    glassWall,
    gangway,
    cord,
    ward,
    monitors,
    mailWall,
    snapshot,
    envelope,
    window: windowFrame,
    stair,
    tread,
    plaque,
    bed,
    bottle,
    pharmacy,
    rib,
    cart,
    gauge,
    receipt,
    certificate,
    keyboard,
    price,
    cardStock,
    tile,
    spool,
    ear,
    board,
    callbox,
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
  make('jawKey', (w) => {
    w.addBeveledBox(0.057, 0.023, 0, 0.084, 0.046, 0.073, 0.012, copper);
    for (const d of sides) {
      w.beam([0.087, 0.026, d * 0.024], [-0.117, 0.026, d * 0.049], 0.022, brass);
      for (let j = 0; j < 4; j++) w.box(-0.108 + 0.024 * j, 0.027, d * 0.028, 0.013, 0.025, 0.031, amber);
    }
    w.drum(0.058, 0.051, 0, 0.02, 0.014, iron, 12);
    w.drum(0.058, 0.061, 0, 0.012, 0.007, brass, 10);
    for (let j = -1; j <= 1; j++) w.box(0.091, 0.026, j * 0.019, 0.036, 0.021, 0.009, steel);
    w.plate(0.027, 0.048, 0, 0.007, 0.045, light, true);
  });
  make('clasp', (w) => {
    w.addBeveledBox(0, 0, 0, 0.182, 0.047, 0.089, 0.011, brass);
    w.box(0, 0, 0.044, 0.109, 0.022, 0.012, amber);
    for (let j = -1; j <= 1; j++) w.plate(j * 0.026, 0, 0.051, 0.007, 0.017, ink);
    for (const d of sides) disc(w, 0.07 * d, 0.006, 0.047, 0.011, 0.008, iron, 8);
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
  make('ivory', (w) => keyCap(w, false));
  make('ebony', (w) => keyCap(w, true));
  make('portable', (w) => keyboard(w, true));
  make('coin', (w) => {
    w.drum(0, 0.012, 0, 0.057, 0.024, brass, 18);
    w.drum(0, 0.024, 0, 0.044, 0.003, copper, 18);
    w.drum(0, 0.026, 0, 0.026, 0.003, brass, 6);
    w.plate(0, 0.028, 0, 0.021, 0.013, ink, true);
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
        w.plate(x, y + 0.131, 0.279, 0.441, 0.096, ink);
        w.box(x, y + 0.168, 0.295, 0.464, 0.041, 0.056, brass);
        w.plate(x + 0.174 * d, y - 0.084, 0.283, 0.043, 0.043, steel);
        w.plate(x - 0.119 * d, y - 0.084, 0.283, 0.236, 0.121, (j + i) % 4 ? paper : fog);
      }
  }
  for (let i = 0; i < 8; i++) w.box(0, 2.541 + i * 0.126, 0.244, 4.13, 0.087, 0.157, solar, 0, 0, -0.41);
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
  w.addBeveledBox(0, 0, 0, 0.394, 0.226, 0.009, 0.004, paper);
  w.addTriangle([-0.183, 0.101, 0.006], [0, -0.02, 0.006], [0.183, 0.101, 0.006], null, null, null, porcelain);
  for (const d of sides) w.beam([d * 0.18, -0.102, 0.007], [d * 0.052, 0.003, 0.007], 0.003, brass);
  for (const d of sides) w.beam([d * 0.187, 0.101, 0.009], [0, -0.019, 0.009], 0.009, copper);
  disc(w, 0, -0.019, 0.016, 0.021, 0.009, rose);
}

// The same dry newspaper, waterfront, loading case and survey marks recur
// at street scale and in the little numbered prints on the office counter.
function money(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.371, 0.024, 0.201, 0.006, paper);
  w.plate(0, 0.013, 0, 0.349, 0.176, jade, true);
  for (const d of sides) {
    w.plate(0.131 * d, 0.014, 0, 0.064, 0.129, porcelain, true);
    w.plate(0.131 * d, 0.015, 0, 0.038, 0.082, glass, true);
    w.plate(0, 0.016, 0.073 * d, 0.226, 0.005, brass, true);
  }
  w.drum(0, 0.016, 0, 0.054, 0.004, brass, 12);
  w.drum(0, 0.019, 0, 0.034, 0.003, enamel, 6);
  w.box(-0.077, 0, 0, 0.023, 0.031, 0.204, rose);
}
function shoebox(w: Workshop) {
  w.course(0, 0, 0, 0.838, 0.041, 0.626, 0.036, cedar);
  for (const d of sides) {
    w.box(0.397 * d, 0.148, 0, 0.021, 0.282, 0.581, brass);
    w.box(0, 0.148, 0.281 * d, 0.803, 0.282, 0.022, brass);
    w.box(0, 0.274, 0.283 * d, 0.813, 0.028, 0.026, copper);
    w.box(0.39 * d, 0.15, 0.293, 0.035, 0.27, 0.016, cedar);
    w.box(0.396 * d, 0.275, 0, 0.029, 0.028, 0.572, copper);
  }
  w.plate(0.069, 0.141, 0.297, 0.367, 0.137, paper);
  w.plate(0.03, 0.159, 0.299, 0.248, 0.026, glass);
  for (let i = 0; i < 7; i++) w.plate(-0.081 + 0.029 * i, 0.114, 0.3, 0.013, 0.039, i === 4 ? rose : ink);
  w.addPipe(
    [
      [-0.276, 0.286, 0.274],
      [-0.276, 0.306, 0.307],
      [-0.276, 0.179, 0.307],
      [-0.241, 0.179, 0.307],
      [-0.241, 0.274, 0.307],
    ],
    0.005,
    6,
    steel
  );
}
function newsprint(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.348, 0.288, 0.031, 0.007, paper);
  w.plate(0, 0.101, 0.018, 0.306, 0.046, solar);
  w.plate(-0.084, 0.012, 0.019, 0.134, 0.102, steel);
  w.plate(-0.085, 0.016, 0.02, 0.087, 0.068, jade);
  for (let i = 0; i < 10; i++) w.plate(0.074, 0.061 - 0.019 * i, 0.02, 0.136 - 0.006 * (i % 3), 0.006, iron);
  for (let i = 0; i < 4; i++) w.plate(-0.084, -0.064 - 0.018 * i, 0.02, 0.134, 0.007, iron);

  for (const d of sides) w.box(0.169 * d, 0, 0.001, 0.005, 0.284, 0.008, cedar);
}
function waterfront(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 1.773, 0.019, 0.966, 0.007, paper);
  for (let i = 0; i < 24; i++) {
    const z = -0.457 + i * 0.04,
      shore = 0.094 + 0.063 * Math.cos(i * 0.413) + 0.024 * Math.sin(i * 1.106);
    w.plate((0.871 + shore) / 2, 0.011, z, 0.871 - shore, 0.041, solar, true);
    w.plate(shore, 0.012, z, 0.021, 0.041, jade, true);
    if (i % 5 === 1) w.plate(shore + 0.056, 0.013, z, 0.149, 0.024, brass, true);
  }
  for (let j = -3; j <= 3; j++) {
    w.plate(-0.391, 0.013, 0.129 * j, 0.796, 0.009, iron, true);
    w.plate(-0.391 + j * 0.108, 0.013, 0, 0.008, 0.784, steel, true);
    for (let i = 0; i < 4; i++)
      w.plate(-0.699 + 0.092 * i, 0.014, 0.129 * j + 0.046, 0.06, 0.053, (j + i) % 3 ? brass : jade, true);
  }
  w.drum(0.649, 0.013, -0.288, 0.109, 0.004, brass, 16);
  w.drum(0.649, 0.016, -0.288, 0.098, 0.004, solar, 16);
  w.box(0.649, 0.02, -0.288, 0.012, 0.005, 0.161, paper, 0.246);
}
function chartBase(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 2.711, 0.033, 1.167, 0.015, iron);
  for (const d of sides) {
    w.box(1.304 * d, 0.023, 0, 0.038, 0.019, 1.117, brass);
    w.box(0, 0.023, 0.542 * d, 2.611, 0.019, 0.026, brass);
    for (let j = -9; j <= 9; j++) w.plate(j * 0.129, 0.019, d * 0.497, 0.006, j % 3 ? 0.025 : 0.057, fog, true);
  }
  for (const d of sides)
    for (let i = 0; i < 3; i++)
      for (let j = -2; j <= 2; j++) {
        const x = (0.471 + i * 0.294) * d,
          z = 0.146 * j;
        w.plate(x, 0.027, z, 0.232, 0.114, solar, true);
        w.plate(x - 0.042, 0.028, z, 0.093, 0.079, j === i ? mint : steel, true);
        w.plate(x + 0.067, 0.028, z, 0.081, 0.079, glass, true);
      }
}
function glassWall(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 4.17, 3.12, 0.17, 0.039, solar);
  for (const d of sides) {
    w.box(d * 1.97, 0, 0.098, 0.161, 3.081, 0.046, iron);
    w.plate(0.097 * d, -0.919, 0.087, 0.176, 0.461, brass);
    w.plate(0, d * 1.436, 0.09, 3.86, 0.067, steel);
    for (let i = 0; i < 5; i++) w.plate(d * 1.971, 0.534 * i - 1.018, 0.123, 0.021, 0.201, i === 2 ? mint : steel);
  }
}
function gangway(w: Workshop) {
  w.course(0, -0.017, 0, 2.612, 0.092, 9.237, 0.047, iron);
  for (let j = -8; j <= 8; j++) w.plate(0, 0.078, j * 0.53, 2.542, 0.505, steel, true);
  for (const d of sides) {
    const x = 1.34 * d;
    w.addCylinder(x, 0.816, 0, 0.049, 0.049, 9.28, 10, { ...brass, axis: 'z' });
    w.addCylinder(x, 0.465, 0, 0.022, 0.022, 9.28, 8, { ...steel, axis: 'z' });
    for (let j = -4; j <= 4; j++) {
      w.drum(x, 0.411, 1.106 * j, 0.042, 0.815, iron, 8, 0.068);
      w.drum(x, 0.104, 1.106 * j, 0.084, 0.061, amber);
      w.plate(1.153 * d, 0.08, j * 1.106, 0.065, 0.691, porcelain, true);
    }
  }
}
function cord(w: Workshop) {
  const loop = Array.from(
    { length: 71 },
    (_, i) => [0.028 * Math.cos(i * 0.916), -0.007 * i, 0.028 * Math.sin(i * 0.916)] as const
  );
  w.addPipe(loop, 0.008, 5, ink);
  w.drum(0, 0, 0, 0.037, 0.066, brass);
}
// Unlit dispatch board frame with dark sockets so the scene controls each lamp individually.
function board(w: Workshop) {
  w.addBeveledBox(0, 1.95, 0, 4.4, 2.8, 0.28, 0.06, ink);
  w.box(0, 1.95, 0.14, 4.18, 2.58, 0.04, solar);
  for (const d of sides) {
    w.box(d * 2.18, 1.65, 0, 0.16, 3.3, 0.34, iron);
    w.box(0, 1.95 + d * 1.36, 0.16, 4.3, 0.09, 0.08, brass);
  }
  for (let row = 0; row < 3; row++) {
    for (let col = -3; col <= 3; col++) {
      const x = col * 0.54,
        y = 1.24 + row * 0.7;
      disc(w, x, y, 0.165, 0.19, 0.045, iron, 18);
      disc(w, x, y, 0.185, 0.155, 0.025, ink, 18);
    }
  }
}
// Street-side Glassbone call-box post anchoring the coiled handset cord.
function callbox(w: Workshop) {
  w.box(0, 0.95, 0, 0.14, 1.9, 0.14, iron);
  w.addBeveledBox(0, 1.28, 0.12, 0.34, 0.46, 0.18, 0.03, solar);
  w.box(0, 1.28, 0.22, 0.26, 0.36, 0.02, ink);
  w.box(0, 1.42, 0.23, 0.22, 0.06, 0.02, flash);
  disc(w, 0, 1.22, 0.23, 0.055, 0.025, brass, 12);
  w.box(0, 1.88, 0.06, 0.42, 0.08, 0.28, steel);
}
