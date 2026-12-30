import { vehicleParts } from '../warVehicles.js';
import {
  install,
  paint,
  ink,
  iron,
  steel,
  brass,
  porcelain,
  copper,
  amber,
  light,
  glass,
  mint,
  beacon,
  concrete,
  type Workshop,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

const blue = paint([0.25, 0.75, 1], 1.12);
const red = paint([1, 0.12, 0.04], 1.04);
const gold = paint([0.72, 0.384, 0.083], 0, 0, 0.31);
const enamel = paint([0.83, 0.848, 0.8], 0, 0, 0.24);
const hazard = paint([0.963, 0.659, 0.156]);
const rust = paint([0.484, 0.171, 0.087]);
const sides = [-1, 1];
const pi = Math.PI;

function stripe(w: Workshop, x: number, y: number, z: number, count: number, size: number) {
  w.box(x, y, z, (count + 0.64) * size, size, 0.04, ink);
  for (let i = 0; i < count; i++) {
    w.box(x + (i + 0.5 - count / 2) * size, y, z + 0.022, size * 0.46, size, 0.012, hazard, 0, -0.48);
  }
}

// The camera can read the scale from the empty lane and from Tack's eye.
// Digits are separate pieces. A single in-world display serves both takes.
function gate(models: ModelMap) {
  install(models, 'dwMeter', (w) => {
    for (const d of sides) {
      w.box(1.39 * d, 1.37, 0, 0.196, 2.74, 0.24, iron);
      w.course(1.39 * d, 0, 0, 0.56, 0.17, 0.64, 0.08, steel);
      w.box(1.39 * d, 0.91, 0.131, 0.09, 1.67, 0.036, copper);
      w.mast(1.37 * d, 2.88, 0, d === 1 ? 0.44 : 0.93, d === 1 ? beacon : mint);
    }
    w.addBeveledBox(0, 2.45, 0, 3.18, 1.04, 0.39, 0.086, copper);
    w.addBeveledBox(0, 2.47, 0.213, 2.93, 0.86, 0.14, 0.055, iron);
    w.box(0, 2.47, 0.289, 2.76, 0.696, 0.012, paint([0.041, 0.052, 0.071]));
    w.box(0, 3.003, 0.076, 3.33, 0.062, 0.94, steel, 0, 0, 0.071);
    for (let i = -16; i <= 16; i++) {
      w.plate(i * 0.08, 2.169, 0.298, 0.019, i % 4 === 0 ? 0.068 : 0.036, porcelain);
    }
    // Uppercase T for tonnes.
    w.plate(1.196, 2.574, 0.298, 0.196, 0.054, light);
    w.plate(1.196, 2.448, 0.298, 0.044, 0.213, light);
    for (const d of sides) {
      for (const j of sides) w.plate(d * 1.497, 2.463 + 0.386 * j, 0.209, 0.056, 0.054, steel);
    }
    stripe(w, 0, 2.002, 0.199, 30, 0.077);
  });
  for (let digit = 0; digit <= 9; digit++) {
    install(models, 'dwDigit' + digit, (w) => {
      const mask = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111][digit];
      for (let bit = 0; bit < 7; bit++) {
        const horizontal = bit % 3 === 0;
        const dx = horizontal ? 0 : bit < 3 ? 0.128 : -0.128;
        const dy = [2, 1, -1, -2, -1, 1, 0][bit] * 0.103;
        w.box(
          dx,
          dy,
          0,
          horizontal ? 0.232 : 0.047,
          horizontal ? 0.043 : 0.176,
          0.01,
          mask & (1 << bit) ? red : paint([0.147, 0.064, 0.046])
        );
      }
    });
  }
  install(models, 'dwBed', (w) => {
    w.course(0, -0.065, 0, 10.28, 0.124, 4.1, 0.17, ink);
    for (let i = -4; i <= 4; i++) {
      w.box(i * 1.1, 0.058, 0, 1.084, 0.102, 3.86, i % 2 ? steel : concrete);
      for (const d of sides) {
        w.box(i * 1.1, 0.112, 1.63 * d, 0.99, 0.017, 0.18, hazard);
        for (const e of sides) w.drum(i * 1.1 + e * 0.38, 0.125, 1.85 * d, 0.039, 0.047, ink, 6);
      }
    }
  });
  install(models, 'dwMill', (w) => {
    for (const d of sides) {
      const x = d * 3.62;
      w.course(x, -0.06, 0, 1.67, 2.29, 2.66, 0.19, steel);
      w.course(x, 2.23, 0, 1.36, 4.84, 2.17, 0.13, iron);
      w.box(x, 4.81, 1.13, 0.67, 4.48, 0.14, rust);
      for (let i = 0; i < 6; i++) w.box(x, 3.14 + i * 0.53, 1.232, 0.57, 0.112, 0.08, i === 5 ? red : steel);
      for (const side of sides) w.drum(x * 0.728, 3.038, side * 0.97, 0.159, 6.15, steel, 12);
    }
    w.addBeveledBox(0, 6.86, 0, 9.43, 1.76, 3.13, 0.21, copper);
    w.drum(0, 5.93, 0, 1.48, 1.16, ink, 14);
    stripe(w, 0, 6.77, 1.573, 18, 0.417);
    w.box(0, 0.694, 0, 6.23, 1.35, 2.8, iron);
    for (let i = -5; i <= 5; i++) {
      w.addCylinder(i * 0.505, 1.346, 0, 0.239, 0.239, 2.97, 8, { ...steel, rot: [pi / 2, 0, 0] });
    }
  });
  install(models, 'dwRam', (w) => {
    w.drum(0, 2.03, 0, 1.16, 3.2, steel, 14);
    w.course(0, 0.26, 0, 4.67, 0.85, 2.36, 0.25, copper);
    w.addBeveledBox(0, 0.128, 0, 4.85, 0.27, 2.56, 0.09, ink);
    stripe(w, 0, 0.62, 1.184, 12, 0.313);
  });
}

function fleet(models: ModelMap) {
  // Orris has left room for exactly one pilot. The four external nozzles
  // frame the bare seat and restraint when the camera crosses the cockpit.
  install(models, 'dwPod', (w) => {
    w.course(0, 0, 0, 2.341, 0.419, 3.927, 0.49, gold);
    w.course(0, 0.341, 0, 1.934, 0.443, 3.471, 0.49, enamel);
    w.course(0, 0.784, -0.027, 1.637, 0.071, 2.898, 0.473, ink);
    w.addBeveledBox(0, 0.971, -0.068, 0.725, 0.197, 0.683, 0.074, steel);
    w.addBeveledBox(0, 1.34, -0.341, 0.784, 0.913, 0.27, 0.074, iron);
    w.addBeveledBox(0, 1.913, -0.369, 0.497, 0.314, 0.247, 0.062, steel);
    w.box(0, 1.19, 0.863, 1.434, 0.612, 0.437, enamel);
    w.box(0, 1.511, 0.862, 1.44, 0.052, 0.31, ink);
    for (let i = -4; i <= 4; i++) w.box(0.12 * i, 1.543, 0.861, 0.091, 0.023, 0.203, i % 3 ? blue : amber);
    for (const d of sides) {
      w.addBeveledBox(0.914 * d, 1.136, -0.166, 0.381, 0.884, 2.556, 0.168, brass);
      w.addBeveledBox(0.814 * d, 1.68, -0.715, 0.236, 0.714, 1.414, 0.088, enamel);
      w.beam([d * 0.794, 1.961, -0.312], [d * 0.749, 1.516, 1.334], 0.113, steel);
      w.beam([d * 0.254, 1.623, -0.194], [d * 0.141, 1.107, 0.148], 0.091, hazard);
      w.box(d * 0.438, 1.067, 0.019, 0.119, 0.386, 0.861, iron);
      w.addCylinder(d * 1.227, 0.521, -0.416, 0.339, 0.284, 2.776, 12, { ...iron, rot: [pi / 2, 0, 0] });
      w.addCylinder(d * 1.227, 0.521, -1.859, 0.334, 0.312, 0.118, 12, { ...blue, rot: [pi / 2, 0, 0] });
      w.box(d * 1.451, 0.689, -0.449, 0.114, 0.079, 1.881, light);
    }
  });
  install(models, 'dwSpentBooster', (w) => {
    w.drum(0, 2.891, 0, 0.646, 5.488, enamel, 16);
    for (const y of [0.617, 1.114, 3.533, 5.395]) w.drum(0, y, 0, 0.671, 0.169, y === 3.533 ? iron : gold, 16);
    w.drum(0, 5.692, 0, 0.626, 0.173, steel, 16);
    for (const d of sides) {
      w.box(0.731 * d, 1.728, 0, 0.134, 2.515, 0.267, steel);
      w.box(0.841 * d, 4.684, 0, 0.497, 0.774, 0.159, iron);
      for (const e of sides) w.addCylinder(0.251 * d, 0.157, 0.251 * e, 0.219, 0.157, 0.311, 9, ink);
    }
  });

  // Berth Six. A forefoot, piston and hull can move independently.
  install(models, 'dwShoe', (w) => {
    w.addBeveledBox(0, 0.29, 0, 5.73, 0.59, 4.66, 0.25, iron);
    w.course(0, 0.34, 0, 5.58, 0.79, 4.47, 0.56, gold);
    w.course(0, 1.106, 0, 4.71, 0.28, 3.82, 0.39, brass);
    for (const d of sides) {
      for (let i = -2; i <= 2; i++) {
        w.box(i * 0.82, 0.804, d * 2.252, 0.512, 0.49, 0.171, ink);
        w.box(i * 0.82, 0.893, d * 2.35, 0.424, 0.076, 0.113, blue);
      }
      w.box(2.35 * d, 0.978, 0, 0.336, 0.63, 3.06, enamel);
      w.beam([d * 1.93, 1.25, 0], [d * 0.88, 3.6, 0], 0.43, gold);
    }
    w.drum(0, 1.69, 0, 1.49, 0.98, steel, 14, 1.73);
    w.drum(0, 2.77, 0, 1.21, 1.48, gold, 14);
    w.drum(0, 3.414, 0, 1.32, 0.24, ink, 14);
  });
  install(models, 'dwStrut', (w) => {
    w.drum(0, 2.254, 0, 0.87, 4.56, steel, 14);
    w.drum(0, 6.14, 0, 1.63, 4.38, enamel, 14, 1.39);
    for (let i = 0; i < 3; i++) w.drum(0, 4.21 + i * 0.43, 0, 1.532, 0.224, i === 1 ? ink : brass, 14);
    for (const d of sides) {
      w.beam([d * 1.04, 2.19, 0], [d * 3.37, 7.82, 0], 0.356, iron);
      w.beam([d * 1.978, 4.42, 0], [d * 3.37, 7.82, 0], 0.589, gold);
    }
  });
  // Bow to +Z. The honeycomb of small portholes sells its scale in orbit.
  install(models, 'dwHull', (w) => {
    w.addBeveledBox(0, 0, 0, 7.4, 3.2, 17.59, 1.13, gold);
    w.addBeveledBox(0, 1.089, -0.3, 6.49, 2.27, 16.08, 0.89, enamel);
    w.addBeveledBox(0, 2.19, -3.01, 3.06, 1.49, 5.56, 0.528, gold);
    w.addBeveledBox(0, 2.341, -2.812, 3.21, 0.309, 5.509, 0.126, ink);
    w.box(0, 0.27, 8.806, 4.4, 0.327, 0.122, glass);
    for (let i = -7; i <= 7; i++) w.plate(i * 0.276, 0.27, 8.874, 0.211, 0.079, i % 3 ? light : blue);
    for (const d of sides) {
      w.mast(d * 1.08, 2.73, -3.93, 1.762, amber);
      w.addBeveledBox(d * 3.77, 0.11, -1.93, 1.586, 2.062, 12.724, 0.4, gold);
      w.box(4.573 * d, 0.428, -1.91, 0.035, 0.656, 11.65, ink);
      for (let i = -15; i <= 15; i++) {
        w.box(4.611 * d, 0.431, -1.91 + i * 0.36, 0.057, 0.207, 0.218, i % 4 ? light : blue);
      }
      for (let i = -2; i <= 2; i++) {
        w.addBeveledBox(3.02 * d, 1.435, i * 2.57, 1.41, 1.34, 2.26, 0.242, i === -1 ? brass : porcelain);
        w.vent(3.07 * d, 2.12, i * 2.57, 0.85, 1.66);
      }
      for (const i of [-1, 1]) {
        w.addCylinder(d * 2.42, -0.18, 4.54 * i, 1.03, 1.32, 3.56, 12, iron);
        w.addCylinder(d * 2.42, -1.977, 4.54 * i, 1.08, 1.026, 0.125, 12, blue);
      }
      for (const j of [1, 3.23]) {
        w.addCylinder(d * j, 0, -8.6, 0.617, 0.92, 1.9, 12, { ...ink, rot: [pi / 2, 0, 0] });
        w.addCylinder(d * j, 0, -9.56, 0.711, 0.715, 0.14, 12, { ...blue, rot: [pi / 2, 0, 0] });
      }
    }
    w.vent(0, 2.23, 4.09, 1.87, 2.65, brass);
    w.mast(0, 1.74, 6.696, 1.43, blue);
  });
  install(models, 'dwConsole', (w) => {
    w.course(0, 0, 0, 1.462, 0.754, 0.601, 0.098, gold);
    w.addBeveledBox(0, 0.816, 0, 1.621, 0.189, 0.674, 0.06, ink);
    for (let i = -3; i <= 3; i++) {
      w.box(i * 0.189, 0.941, -0.096, 0.137, 0.051, 0.102, i % 2 ? amber : blue);
      w.plate(i * 0.189, 0.82, 0.34, 0.15, 0.04, i === 2 ? red : light);
    }
    w.box(0, 1.06, 0.194, 1.38, 0.349, 0.102, glass, 0, 0, 0.25);
    w.box(0, 1.257, 0.249, 1.414, 0.056, 0.133, brass);
  });
}

function weapons(models: ModelMap) {
  install(models, 'dwMagnet', (w) => {
    w.drum(0, 0.168, 0, 1.72, 0.323, ink, 16);
    w.drum(0, 0.532, 0, 1.38, 0.434, hazard, 16, 1.681);
    w.drum(0, 0.961, 0, 0.85, 0.458, iron, 12, 1.139);
    for (let i = 0; i < 12; i++) {
      const a = (i * pi) / 6;
      w.box(1.711 * Math.sin(a), 0.169, 1.711 * Math.cos(a), 0.619, 0.096, 0.067, blue, a);
    }
  });
  install(models, 'dwBore', (w) => {
    w.drum(0, 1.319, 0, 1.162, 2.647, steel, 12, 0.088);
    w.drum(0, 2.718, 0, 1.223, 0.43, ink, 12);
    w.drum(0, 5.129, 0, 0.872, 4.38, rust, 12);
    for (let i = 0; i < 28; i++) {
      const a = i * 0.684;
      const r = 0.119 + i * 0.039;
      w.box(Math.sin(a) * r, 0.15 + i * 0.09, Math.cos(a) * r, r * 0.834, 0.157, 0.265, i % 4 ? iron : brass, a, 0.24);
    }
    for (let i = 0; i < 5; i++) w.drum(0, 3.22 + i * 0.73, 0, 0.93, 0.206, i === 0 ? amber : iron, 12);
  });
  install(models, 'dwDeck', (w) => {
    w.course(0, -0.662, 0, 7.959, 0.652, 5.497, 0.151, iron);
    for (let i = 0; i < 8; i++) w.box(i - 3.5, -0.023, 0, 0.982, 0.061, 4.974, i % 2 ? concrete : steel);
    for (const d of sides) {
      w.box(0, 0.019, d * 2.09, 7.955, 0.031, 0.109, porcelain);
      for (let i = 0; i < 4; i++) w.box(i * 2 - 3, -0.21, d * 2.821, 0.381, 0.132, 0.176, amber);
      w.box(0, -0.619, d * 2.371, 7.822, 0.144, 0.541, steel);
    }
    stripe(w, 0, -0.281, 2.747, 18, 0.39);
  });
}

export function deadWeightModels(models: ModelMap) {
  gate(models);
  fleet(models);
  weapons(models);
  vehicleParts(models);
}
