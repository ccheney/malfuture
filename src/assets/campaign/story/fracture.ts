import {
  Workshop,
  type Paint,
  install,
  paint,
  amber,
  blue,
  brass,
  copper,
  glass,
  ink,
  iron,
  leaf,
  light,
  mint,
  porcelain,
  steel,
  concrete,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';

const orange = paint([0.9, 0.295, 0.066]),
  ruby = paint([0.8, 0.049, 0.025]),
  arc = paint([0.08, 0.68, 1], 1.2),
  tile = paint([0.21, 0.49, 0.49]),
  dark = paint([0.013, 0.022, 0.048]),
  silk = paint([1, 0.935, 0.795]),
  lemon = paint([1, 0.59, 0.012], 0.12),
  frost = paint([0.29, 0.57, 0.76], 0.12);
const tau = 2 * Math.PI;
const sides = [-1, 1];

// Turn the rings about Y. Leave the bore open, including on the tiny
// breakfast gimbal where the view through the gap is the point of the shot.
function race(w: Workshop, r: number, thickness: number, depth: number, finish: Paint, y = 0, count = 36) {
  const chord = 2 * r * Math.tan(Math.PI / count);
  for (let i = 0; i < count; i++) {
    const a = (i * tau) / count;
    w.box(r * Math.sin(a), y, r * Math.cos(a), chord * 1.017, depth, thickness, finish, a);
  }
}

function parcel(w: Workshop, quarter: boolean) {
  for (let i = 0; i < (quarter ? 1 : 4); i++) {
    const a = (i * tau) / 4;
    const at = (x: number, y: number, z: number, b: number, h: number, d: number, p: Paint) => {
      w.box(x * Math.cos(a) + z * Math.sin(a), y, z * Math.cos(a) - x * Math.sin(a), b, h, d, p, a);
    };
    at(0.187, 0.186, 0.187, 0.37, 0.308, 0.37, iron);
    for (const h of [0.096, 0.272]) {
      at(0.178, h, 0.178, 0.349, 0.144, 0.349, copper);
      at(0.182, h, 0.38, 0.35, 0.109, 0.029, copper);
      at(0.38, h, 0.182, 0.029, 0.109, 0.35, copper);
    }
    at(0.186, 0.185, 0.186, 0.39, 0.031, 0.39, arc);
    for (const x of [0.096, 0.259]) {
      at(x, 0.184, 0.196, 0.039, 0.357, 0.404, brass);
      at(0.196, 0.184, x, 0.404, 0.361, 0.039, brass);
      at(x, 0.186, 0.404, 0.056, 0.099, 0.022, iron);
      at(0.404, 0.186, x, 0.022, 0.099, 0.056, iron);
    }
  }
}

function mechanisms(models: ModelMap) {
  install(models, 'zFilm_case', (w) => parcel(w, false));
  install(models, 'zFilm_corner', (w) => parcel(w, true));
  install(models, 'zFilm_bell', (w) => {
    race(w, 0.275, 0.048, 0.075, brass);
    race(w, 0.228, 0.033, 0.095, copper);
    race(w, 0.181, 0.035, 0.093, brass);
    race(w, 0.134, 0.02, 0.067, arc, 0, 24);
    for (let i = 0; i < 12; i++) {
      const a = (i * tau) / 12;
      w.box(0.25 * Math.sin(a), 0, 0.25 * Math.cos(a), 0.019, 0.09, 0.065, i % 3 ? steel : light, a);
    }
    w.addCylinder(0, 0, 0, 0.097, 0.097, 0.131, 16, dark);
    w.drum(0, 0.066, 0, 0.031, 0.021, arc, 8, 0.06);
  });
  install(models, 'zFilm_bearing', (m) => {
    const w = new Workshop();
    race(w, 1.5, 0.18, 0.36, copper);
    for (const side of sides) {
      race(w, 1.59, 0.093, 0.055, brass, 0.18 * side);
      race(w, 1.4, 0.056, 0.045, light, 0.18 * side);
    }
    for (let i = 0; i < 24; i++) {
      const a = (i * tau) / 24;
      w.addCylinder(1.49 * Math.sin(a), 0, 1.49 * Math.cos(a), 0.049, 0.049, 0.428, 6, i % 3 ? steel : brass);
    }
    m.merge(w, 0, 0, 0, Math.PI / 2);
  });
  install(models, 'zFilm_wheel', (m) => {
    const w = new Workshop();
    race(w, 0.82, 0.21, 0.25, steel, 0, 24);
    for (let i = 0; i < 20; i++) {
      const a = (i * tau) / 20;
      w.box(Math.sin(a) * 0.98, 0, Math.cos(a) * 0.98, 0.167, 0.22, 0.257, iron, a);
      if (i % 4 === 0) w.box(Math.sin(a) * 0.47, 0, Math.cos(a) * 0.47, 0.122, 0.16, 0.64, brass, a);
    }
    w.addCylinder(0, 0, 0, 0.32, 0.32, 0.32, 12, iron);
    w.addCylinder(0, 0, 0, 0.203, 0.203, 0.342, 8, copper);
    m.merge(w, 0, 0, 0, Math.PI / 2);
  });
  install(models, 'zFilm_socket', (w) => {
    w.drum(0, 0.095, 0, 1.69, 0.19, iron, 16, 1.85);
    race(w, 1.49, 0.12, 0.17, brass, 0.249);
    race(w, 0.67, 0.087, 0.14, arc, 0.23, 20);
    for (const d of sides) {
      w.box(1.48 * d, 0.719, 0, 0.34, 1.37, 0.84, copper, 0, -d * 0.091);
      for (const h of [0.37, 1.28]) w.box(d * (1.42 + 0.11 * h), h, 0, 0.413, 0.158, 0.945, ink);
      w.box(d * 1.49, 0.88, 0.428, 0.082, 0.593, 0.04, amber);
    }
  });
  install(models, 'zFilm_lathe', (w) => {
    w.box(0, 0.485, 0, 3.28, 0.97, 1.08, ink);
    for (const side of sides) {
      w.box(0, 1.02, side * 0.473, 3.49, 0.136, 0.132, steel);
      w.box(1.262 * side, 1.18, 0, 0.612, 0.84, 1.1, copper);
      w.box(1.26 * side, 1.02, 0.557, 0.493, 0.189, 0.024, iron);
      for (const x of [-0.143, 0, 0.143]) w.box(1.26 * side + x, 1.02, 0.577, 0.077, 0.071, 0.026, x ? mint : ruby);
      for (const x of [1.22, 0.98]) w.addCylinder(side * x, 1.429, 0, 0.308, 0.308, 0.181, 16, { ...iron, axis: 'x' });
    }
    w.addPipe(
      [
        [1.46, 1, -0.34],
        [1.46, 2.3, -0.34],
        [1.32, 2.57, -0.34],
        [0.82, 2.71, -0.34],
        [0.53, 2.71, 0],
        [0.53, 2.45, 0],
      ],
      0.043,
      8,
      steel
    );
    w.drum(0.53, 2.36, 0, 0.09, 0.184, copper, 12, 0.258);
    w.addCylinder(0.53, 2.258, 0, 0.245, 0.194, 0.067, 12, light);
  });
  install(models, 'zFilm_spindle', (w) => {
    w.addCylinder(0, 0, 0, 0.111, 0.111, 1.91, 16, { ...steel, axis: 'x' });
    for (const x of [-0.76, -0.68, 0.395, 0.708])
      w.addCylinder(x, 0, 0, 0.166, 0.166, 0.052, 16, { ...porcelain, axis: 'x' });
    for (let i = 0; i < 10; i++) w.box(0.158 + i * 0.021, 0, 0, 0.014, 0.257, 0.264, iron, 0, 0, 0.24 * i);
  });
  install(models, 'zFilm_freightBell', (w) => {
    w.drum(0, 0.027, 0, 0.172, 0.053, ink, 20, 0.191);
    w.drum(0, 0.062, 0, 0.142, 0.031, brass, 20, 0.161);
    w.drum(0, 0.113, 0, 0.128, 0.071, copper, 20, 0.144);
    w.drum(0, 0.16, 0, 0.084, 0.034, brass, 20, 0.128);
    w.drum(0, 0.183, 0, 0.028, 0.02, brass, 20, 0.084);
    w.drum(0, 0.207, 0, 0.013, 0.047, iron);
    w.drum(0, 0.231, 0, 0.041, 0.021, brass, 12);
  });
}

function lift(models: ModelMap) {
  install(models, 'zFilm_car', (w) => {
    for (const h of [-0.08, 3.15]) {
      w.box(0, h, 0, 5.54, 0.26, 3.44, iron);
      for (let i = -7; i <= 7; i++) w.box(i * 0.351, h + 0.12, 0, 0.326, 0.02, 3.07, steel);
      w.box(0, h, 1.749, 4.981, 0.084, 0.097, amber);
    }
    w.box(0, 1.52, -1.601, 5.26, 3.02, 0.162, ink);
    for (const side of sides) {
      for (const z of [-1.57, 1.494]) w.box(2.613 * side, 1.52, z, 0.223, 3.05, 0.272, copper);
      w.box(2.58 * side, 0.576, 0, 0.143, 1.19, 3.02, iron);
      for (const h of [1.2, 2.64]) w.box(2.53 * side, h, 0, 0.179, 0.072, 3.02, brass);
      for (let j = -3; j <= 3; j++) w.box(2.592 * side, 1.958, j * 0.43, 0.073, 1.52, 0.058, steel);
      w.box(1.248 * side, 1.5, -1.48, 2.388, 2.927, 0.11, iron);
      w.box(1.248 * side, 2.519, -1.409, 1.69, 0.076, 0.05, light);
      w.box(side * 2.26, 1.14, -1.386, 0.169, 0.451, 0.152, ink);
      for (const h of [1.02, 1.15, 1.28]) w.box(side * 2.26, h, -1.298, 0.066, 0.066, 0.03, h < 1.1 ? mint : ruby);
    }
  });
  install(models, 'zFilm_panel', (w) => {
    w.box(0, 1.5, 0, 2.493, 3, 0.116, iron);
    for (const side of sides) {
      w.box(0, 1.485, 0.064 * side, 2.322, 2.73, 0.054, steel);
      w.box(0, 1.483, 0.094 * side, 2.177, 2.528, 0.03, iron);
      for (let j = -4; j <= 4; j++) w.box(j * 0.223, 0.261, side * 0.113, 0.088, 0.17, 0.036, brass, 0, -0.47);
    }
  });
  install(models, 'zFilm_lamp', (w) => {
    w.drum(0, 0.249, 0, 0.147, 0.498, iron, 8, 0.238);
    w.drum(0, 1.486, 0, 0.062, 2.27, iron, 8, 0.096);
    w.drum(0, 2.565, 0, 0.18, 0.18, brass, 12, 0.081);
    w.drum(0, 2.74, 0, 0.265, 0.168, steel, 12, 0.141);
    w.drum(0, 2.909, 0, 0.091, 0.171, steel, 12, 0.265);
  });
  install(models, 'zFilm_globe', (w) => {
    w.drum(0, -0.092, 0, 0.276, 0.187, light, 12, 0.155);
    w.drum(0, 0.067, 0, 0.226, 0.138, light, 12, 0.276);
    w.drum(0, 0.173, 0, 0.094, 0.081, light, 12, 0.226);
  });
  install(models, 'zFilm_radio', (w) => {
    w.course(0, 0, 0, 0.506, 0.274, 0.283, 0.044, ink);
    w.course(0, 0.27, 0, 0.483, 0.038, 0.288, 0.037, copper);
    for (let i = 0; i < 6; i++) w.box(-0.166 + i * 0.035, 0.139, 0.147, 0.018, 0.198, 0.017, steel);
    for (const x of [0.074, 0.153]) {
      w.box(x, 0.19, 0.159, 0.058, 0.078, 0.029, mint);
      w.addCylinder(x, 0.075, 0.158, 0.027, 0.027, 0.052, 8, { ...brass, axis: 'z' });
    }
    w.drum(-0.16, 0.53, 0, 0.007, 0.456, steel);
    w.addPipe(
      [
        [0.22, 0.1, 0],
        [0.36, 0.043, 0.09],
        [0.43, 0.021, 0.025],
        [0.552, 0.021, -0.042],
        [0.749, 0.103, 0],
        [0.81, 1.24, 0.27],
      ],
      0.018,
      6,
      ink
    );
  });
}

function cast(models: ModelMap) {
  install(models, 'zFilm_disk', (w) => {
    w.drum(0, 0.003, 0, 0.103, 0.006, silk, 28);
    race(w, 0.096, 0.006, 0.003, copper, 0.007, 28);
    for (let j = 0; j < 14; j++) {
      const a = (j * tau) / 14;
      w.drum(0.102 * Math.cos(a), 0.004, 0.102 * Math.sin(a), 0.005, 0.006, iron, 6);
    }
    w.plate(0, 0.007, 0.061, 0.023, 0.017, ink, true);
    w.plate(0, 0.007, 0.074, 0.033, 0.005, ink, true);
    w.drum(0, 0.006, 0.081, 0.004, 0.003, ink, 8);
  });
  install(models, 'zFilm_coat', (w) => {
    const brown = paint([0.514, 0.224, 0.084]);
    w.box(0, -0.58, -0.073, 0.673, 0.783, 0.422, brown);
    for (const d of sides) {
      w.box(0.361 * d, -0.333, 0.06, 0.161, 0.91, 0.21, brown, 0, d * 0.15);
      w.box(0.278 * d, 0.038, 0.166, 0.237, 0.486, 0.263, brown);
    }
    w.box(0, 0.237, 0.124, 0.548, 0.128, 0.335, brown);
    for (let j = 0; j < 24; j++) {
      const a = (j * tau) / 24;
      w.box(0.157 * Math.sin(a), 0.157 * Math.cos(a), 0.321, 0.068, 0.124, 0.042, brown, 0, -a);
      w.box(0.104 * Math.sin(a), 0.104 * Math.cos(a), 0.351, 0.034, 0.021, 0.011, ink, 0, -a);
    }
  });
  install(models, 'zFilm_striker', (w) => {
    w.course(0, 0.331, 0, 0.584, 0.208, 0.871, 0.106, ink);
    w.course(0, 0.502, 0, 0.717, 0.107, 0.863, 0.071, orange);
    w.box(0, 0.617, 0, 0.641, 0.033, 0.771, copper);
    for (const d of sides) {
      w.box(0.337 * d, 0.663, 0, 0.051, 0.11, 0.791, orange);
      for (const z of [-0.309, 0.309]) {
        w.addCylinder(0.308 * d, 0.388, z, 0.113, 0.113, 0.16, 8, { ...iron, axis: 'x' });
        w.addCylinder(0.386 * d, 0.388, z, 0.047, 0.047, 0.03, 6, { ...brass, axis: 'x' });
      }
    }
    w.box(0, 0.526, 0.489, 0.407, 0.234, 0.241, orange, 0, 0, 0.105);
    w.box(0, 0.516, 0.619, 0.342, 0.132, 0.07, ink);
    for (const x of [-0.092, 0.092]) w.box(x, 0.523, 0.66, 0.074, 0.047, 0.019, light);
    w.box(0, 0.447, -0.459, 0.211, 0.036, 0.042, ruby);
  });
  install(models, 'zFilm_foot', (w) => {
    w.beam([0, 0, 0], [0, -0.167, 0.112], 0.112, orange);
    w.addCylinder(0, -0.177, 0.12, 0.077, 0.077, 0.152, 8, { ...iron, axis: 'x' });
    w.beam([0, -0.174, 0.12], [0, -0.344, 0.022], 0.085, steel);
    w.box(0, -0.345, 0.06, 0.156, 0.076, 0.213, orange);
    w.box(0, -0.378, 0.06, 0.162, 0.021, 0.227, ink);
  });
  install(models, 'zFilm_hand', (w) => {
    w.box(0, 0.01, -0.174, 0.144, 0.081, 0.135, steel);
    w.box(0, 0.012, -0.32, 0.106, 0.112, 0.23, iron);
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.046;
      w.box(x, 0.009, -0.084, 0.034, 0.038, 0.086, iron);
      w.box(x, -0.004, -0.029, 0.035, 0.037, 0.057, brass, 0, 0, 0.31);
    }
    w.box(0.084, 0.014, -0.105, 0.036, 0.043, 0.092, brass, -0.57);
  });
  install(models, 'zFilm_scientist', (w) => {
    w.course(0, 0.649, 0, 0.562, 0.69, 0.39, 0.092, porcelain);
    w.box(0, 1.076, 0.19, 0.337, 0.427, 0.059, blue);
    w.box(0, 1.297, 0.18, 0.235, 0.057, 0.083, brass);
    for (const side of sides) {
      w.box(0.134 * side, 0.446, 0, 0.145, 0.752, 0.191, iron);
      w.drum(0.256 * side, 1.247, 0, 0.114, 0.209, steel);
    }
    w.drum(0, 1.413, 0, 0.091, 0.273, iron);
  });
  install(models, 'zFilm_lens', (w) => {
    w.course(0, -0.192, 0, 0.421, 0.356, 0.381, 0.062, silk);
    w.box(0, -0.012, 0.193, 0.321, 0.213, 0.048, iron);
    for (const x of [-0.087, 0.087]) {
      w.addCylinder(x, 0, 0.215, 0.081, 0.081, 0.061, 12, { ...ink, axis: 'z' });
      w.addCylinder(x, 0, 0.25, 0.051, 0.051, 0.031, 12, { ...mint, axis: 'z' });
    }
    w.box(0.19, 0.076, 0.163, 0.046, 0.043, 0.384, brass);
    w.addCylinder(0.097, 0.038, 0.357, 0.106, 0.106, 0.046, 16, { ...copper, axis: 'z' });
    w.addCylinder(0.097, 0.038, 0.381, 0.082, 0.082, 0.009, 16, { ...glass, axis: 'z' });
    w.box(0.124, 0.072, 0.389, 0.041, 0.013, 0.008, light, 0, -0.43);
  });
}

function lots(models: ModelMap) {
  install(models, 'zFilm_arcade', (w) => {
    w.box(0, 3.2, -0.37, 8, 6.4, 0.72, iron);
    for (const d of sides) {
      w.box(3.74 * d, 3.2, 0, 0.391, 6.4, 0.58, steel);
      w.box(3.74 * d, 1.03, 0.3, 0.222, 1.32, 0.048, copper);
      w.box(3.74 * d, 3.11, 0.3, 0.085, 1.57, 0.051, amber);
    }
    for (const y of [0.31, 3.65, 6.14]) w.box(0, y, 0.138, 7.76, 0.186, 0.361, steel);
    w.box(0, 5.05, 0.04, 7.05, 1.547, 0.095, glass);
    for (let i = -4; i <= 4; i++) w.box(i * 0.777, 5.05, 0.114, 0.054, 1.628, 0.15, iron);
    w.addPipe(
      [
        [-3.54, 0.25, 0.236],
        [-3.54, 3.93, 0.236],
        [-3.173, 4.24, 0.236],
        [3.178, 4.24, 0.236],
        [3.55, 3.91, 0.236],
        [3.55, 2, 0.236],
      ],
      0.085,
      8,
      copper
    );
    w.vent(2.57, 1.24, 0.31, 1.42, 0.47);
    w.box(0, 2.01, 0.1, 3.37, 2.901, 0.123, ink);
    for (let i = 0; i < 8; i++) w.box(0, 0.769 + i * 0.34, 0.188, 3.26, 0.314, 0.091, i === 7 ? copper : iron);
  });
  install(models, 'zFilm_flats', (w) => {
    w.box(0, 1.74, 0, 4.51, 3.48, 3.53, iron);
    for (let j = 0; j < 3; j++) {
      w.box(0, 0.221 + j * 1.02, 0, 4.71, 0.161, 3.723, concrete);
      for (let i = -3; i <= 3; i++) {
        w.box(i * 0.607, 0.798 + j * 1.02, 1.78, 0.431, 0.536, 0.057, glass);
        w.plate(i * 0.607, 0.812 + j * 1.02, 1.816, 0.372, 0.306, (i + j) % 3 ? blue : amber);
      }
    }
    w.box(0, 3.471, 0, 4.75, 0.152, 3.914, copper);
    w.cells(-0.837, 3.55, 0.447, 2.016, 1.067);
    w.vent(0.376, 3.561, -0.695, 1.726, 0.893);
    w.mast(1.624, 3.543, 0.139, 1.324);
  });
  install(models, 'zFilm_laundry', (w) => {
    w.box(0, 1.45, -0.217, 6.07, 2.76, 3.398, iron);
    for (const y of [0, 2.9]) w.box(0, y, 0, 6.331, 0.282, 3.929, copper);
    w.box(0, 2.55, 1.647, 5.921, 0.242, 0.331, amber);
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.151;
      w.box(x, 1.215, 1.62, 1.093, 1.749, 0.362, tile);
      w.addCylinder(x, 1.156, 1.811, 0.464, 0.464, 0.151, 16, { ...steel, axis: 'z' });
      w.addCylinder(x, 1.156, 1.879, 0.345, 0.345, 0.03, 16, { ...glass, axis: 'z' });
      w.box(x, 1.948, 1.822, 0.48, 0.062, 0.053, mint);
    }
    for (const side of sides) w.drum(side * 2.17, -0.498, 0.968, 0.121, 0.84, steel);
  });
  install(models, 'zFilm_fragment', (w) => {
    w.box(0, -0.217, 0, 8, 0.454, 6, iron);
    for (let j = -1; j <= 1; j++)
      for (let i = -2; i <= 2; i++) {
        const h = 2.23 + 0.63 * Math.cos(i * 7 + j * 4);
        w.addPrism(i * 1.503, -0.422 - h * 0.47, j * 1.851, 6, 1.282, 0.062, h, {
          ...((i + j) % 2 ? ink : iron),
          topOffsetX: 0.28,
        });
        if (j === 1 && i % 2 === 0)
          w.addPrism(i * 1.49, -1.235, 2.281, 5, 0.376, 0.043, 1.853, { ...mint, topOffsetX: 0.28 });
      }
    for (const x of [-2.7, 2.31])
      w.addPipe(
        [
          [x, -0.2, 2.756],
          [x, -1.713, 2.8],
          [x + 0.212, -1.896, 2.8],
          [x + 0.512, -1.891, 2.8],
        ],
        0.104,
        8,
        copper
      );
  });
  install(models, 'zFilm_shelf', (w) => {
    // A third of the shelf, sharing its radial edges with the other two.
    for (let i = 0; i < 16; i++) {
      const a = (i * tau) / 48,
        b = ((i + 1) * tau) / 48;
      const x = 10 * Math.sin(a),
        z = 10 * Math.cos(a),
        xx = 10 * Math.sin(b),
        zz = 10 * Math.cos(b);
      w.addTriangle([0, 0, 0], [x, 0, z], [xx, 0, zz], null, null, null, i % 5 ? concrete : steel, [0, 1, 0]);
      w.addQuad([x, -0.741, z], [xx, -0.741, zz], [xx, 0, zz], [x, 0, z], iron);
      w.box(0.888 * x, 0.041, 0.888 * z, 1.18, 0.083, 0.18, brass, a + 0.065);
      w.box(0.785 * x, 0.066, 0.785 * z, 0.759, 0.145, 0.1, steel, a + 0.065);
    }
    for (const a of [0, tau / 3]) w.box(4.83 * Math.sin(a), -0.262, 4.83 * Math.cos(a), 0.113, 0.58, 9.653, ink, a);
  });
  install(models, 'zFilm_field', (w) => {
    w.box(0, 0, -0.1, 80, 56, 0.15, dark);
    for (let i = 1; i < 824; i++) {
      const x = 34 * Math.sin(1.516 * i) * Math.cos(0.763 * i),
        y = 24 * Math.sin(0.642 * i) * Math.sin(0.247 * i);
      const r = i % 23 === 0 ? 0.168 : i % 7 === 0 ? 0.103 : 0.067;
      w.plate(x, y, 0.017, r, r, i % 6 ? light : frost);
    }
  });
  install(models, 'zFilm_ice', (w) => {
    for (let j = 0; j < 4; j++)
      for (let i = 1; i <= 46; i++) {
        const a = i * 0.213 + (tau * j) / 4,
          r = 0.12 + 0.073 * i;
        const x = Math.cos(a) * r,
          y = Math.sin(a) * r;
        w.box(x, y, 0.265 * Math.sin(3 * a), 0.044, 0.047, 0.042, i % 5 ? arc : silk, 0, a);
      }
  });
  install(models, 'zFilm_porthole', (w) => {
    race(w, 1.29, 0.33, 0.371, iron);
    race(w, 1.236, 0.12, 0.393, brass);
    race(w, 1.123, 0.068, 0.416, copper);
    for (let i = 0; i < 12; i++) {
      const a = (tau * i) / 12;
      w.addCylinder(1.364 * Math.sin(a), 0, 1.364 * Math.cos(a), 0.046, 0.046, 0.414, 6, steel);
    }
  });
}

function kitchen(models: ModelMap) {
  install(models, 'zFilm_gingham', (w) => {
    w.box(0, 0, -0.05, 3.24, 2.419, 0.09, ruby);
    for (let j = -6; j <= 6; j++)
      for (let i = -8; i <= 8; i++) {
        if (i % 2 !== 0 || j % 2 !== 0)
          w.plate(0.186 * i, 0.186 * j, 0.001, 0.185, 0.185, i % 2 && j % 2 ? silk : copper);
      }
  });
  install(models, 'zFilm_bowl', (w) => {
    w.drum(0, 0.012, 0, 0.07, 0.019, porcelain, 20, 0.067);
    w.drum(0, 0.035, 0, 0.113, 0.033, silk, 20, 0.06);
    w.drum(0, 0.077, 0, 0.151, 0.056, silk, 20, 0.113);
    w.drum(0, 0.127, 0, 0.167, 0.044, silk, 20, 0.151);
    race(w, 0.165, 0.012, 0.015, tile, 0.149, 24);
    w.drum(0, 0.15, 0, 0.148, 0.006, porcelain, 20);
  });
  install(models, 'zFilm_egg', (w) => {
    w.addCylinder(0, 0.013, 0, 0.031, 0.034, 0.026, 16, silk);
    w.addCylinder(0, 0.033, 0, 0.022, 0.031, 0.017, 16, silk);
    w.addCylinder(0, 0.044, 0, 0.009, 0.022, 0.009, 16, silk);
    w.addCylinder(0, 0.047, 0, 0.001, 0.009, 0.005, 16, silk);
  });
  install(models, 'zFilm_yolk', (w) => {
    w.addCylinder(0, 0.01, 0, 0.031, 0.034, 0.02, 16, lemon);
    w.addCylinder(0, 0.024, 0, 0.014, 0.031, 0.012, 16, lemon);
    w.drum(-0.011, 0.029, 0.012, 0.006, 0.004, light, 8, 0.008);
  });
  install(models, 'zFilm_gimbal', (w) => race(w, 0.25, 0.013, 0.017, brass));
  install(models, 'zFilm_cradle', (w) => {
    w.drum(0, -0.064, 0, 0.592, 0.117, silk, 8, 0.433);
    for (const d of sides)
      for (const x of [-0.275, 0.275]) {
        w.box(x, -0.136, 0.356 * d, 0.053, 0.176, 0.153, brass, 0, 0, -d * 0.582);
        w.box(x, -0.049, 0.436 * d, 0.074, 0.042, 0.036, arc);
      }
  });
  install(models, 'zFilm_sink', (w) => {
    w.box(0, 0.457, 0, 2.901, 0.914, 1.146, tile);
    w.box(0, 0.928, 0, 2.967, 0.044, 1.179, steel);
    w.plate(0, 0.959, 0, 1.326, 0.839, iron, true);
    for (const side of sides) w.box(0, 0.981, 0.428 * side, 1.449, 0.055, 0.047, porcelain);
    w.addPipe(
      [
        [-0.74, 0.944, 0.329],
        [-0.74, 1.284, 0.329],
        [-0.676, 1.357, 0.251],
        [-0.422, 1.357, 0.141],
        [-0.422, 1.263, 0.141],
      ],
      0.028,
      10,
      steel
    );
  });
  install(models, 'zFilm_spore', (w) => {
    w.addPrism(0, 0.27, 0, 5, 0.02, 0.095, 0.569, { ...leaf, topOffsetX: 0.201 });
    w.addPrism(0.193, 0.621, 0, 5, 0.091, 0.011, 0.286, { ...mint, topOffsetX: -0.087 });
  });
}

export function fractureModels(models: ModelMap) {
  mechanisms(models);
  lift(models);
  cast(models);
  lots(models);
  kitchen(models);
}
