import {
  Workshop,
  install,
  paint,
  amber,
  light,
  mint,
  ink,
  iron,
  steel,
  glass,
  cedar,
  copper,
  brass,
  porcelain,
  blue,
  leaf,
  concrete,
  type Paint,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';
import { buildMachinePerson } from '../machinePeople.js';
import { kitchenDisplay } from '../destinationBoard.js';

// The household travels left to right. All vehicles have their nose on +X,
// with the serving counter, passenger seat and classroom windows on +Z.
const red = paint([0.73, 0.105, 0.052]),
  orange = paint([0.85, 0.29, 0.07]),
  gold = paint([0.99, 0.62, 0.12]),
  teal = paint([0.05, 0.43, 0.41]),
  shade = paint([0.035, 0.21, 0.23]),
  ivory = paint([0.985, 0.858, 0.63]),
  coffee = paint([0.19, 0.08, 0.05]),
  loam = paint([0.102, 0.071, 0.06]),
  cyan = paint([0.1, 0.96, 1], 1.1),
  windowLight = paint([1, 0.58, 0.22], 0.26),
  chrome = paint([0.69, 0.78, 0.78], 0, 0, 0.45);
const signs = [-1, 1],
  tau = 2 * Math.PI;

function wheel(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, segments = 12) {
  w.addCylinder(x, y, z, r, r, d, segments, { ...m, axis: 'z' });
}
function loop(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, flat = false, span = tau) {
  w.addPipe(
    Array.from({ length: 25 }, (_, i) => {
      const a = (i * span) / 24;
      return [x + r * Math.cos(a), y + (flat ? 0 : r * Math.sin(a)), z + (flat ? r * Math.sin(a) : 0)] as [
        number,
        number,
        number,
      ];
    }),
    d,
    5,
    m
  );
}
function rubber(w: Workshop) {
  wheel(w, 0, 0, 0, 0.5, 0.31, ink, 20);
  for (let i = 0; i < 16; i++) {
    const a = (i * tau) / 16;
    w.box(0.5 * Math.cos(a), 0.5 * Math.sin(a), 0, 0.027, 0.084, 0.34, iron, 0, a);
  }
  for (const s of signs) {
    wheel(w, 0, 0, s * 0.153, 0.363, 0.052, iron, 16);
    wheel(w, 0, 0, s * 0.184, 0.313, 0.043, steel, 16);
    wheel(w, 0, 0, s * 0.213, 0.232, 0.035, ink);
    wheel(w, 0, 0, s * 0.232, 0.145, 0.067, copper, 10);
    for (let i = 0; i < 6; i++)
      wheel(w, 0.184 * Math.sin((i * tau) / 6), 0.184 * Math.cos((i * tau) / 6), s * 0.24, 0.029, 0.029, brass, 6);
    w.box(0, 0.29, s * 0.213, 0.049, 0.069, 0.03, ivory);
  }
}
function wheels(w: Workshop, xs: number[], z: number, r = 0.5) {
  // Long shots and parked vehicles use a single outside hub face. The
  // full tread and bolt circles are reserved for articulated close-ups.
  for (const x of xs)
    for (const d of signs) {
      const at = d * z;
      wheel(w, x, r, at, r, 0.682 * r, ink, 14);
      wheel(w, x, r, at + d * 0.354 * r, 0.676 * r, 0.082 * r, steel);
      wheel(w, x, r, at + d * 0.41 * r, 0.475 * r, 0.081 * r, iron, 10);
      wheel(w, x, r, at + d * 0.464 * r, 0.29 * r, 0.091 * r, copper, 8);
      for (let i = 0; i < 5; i++)
        w.box(
          x + 0.38 * r * Math.sin((i * tau) / 5),
          r + 0.38 * r * Math.cos((i * tau) / 5),
          at + d * 0.454 * r,
          0.074 * r,
          0.074 * r,
          0.03 * r,
          brass
        );
    }
}
function curtain(w: Workshop, s: number) {
  // Gingham widens at the loose end. The edge follows the tie-back.
  for (let j = 0; j < 10; j++) {
    const t = j / 9,
      f = 0.67 + 0.5 * Math.abs(t - 0.35);
    for (let k = 0; k < 6; k++) {
      const x = s * ((k - 2.5) * 0.105 * f + 0.28 * (0.9 - f));
      w.box(
        x,
        0.058 + j * 0.112,
        0.013 * (k % 2),
        0.109 * f,
        0.117,
        0.027,
        j % 2 ? (k % 2 ? ivory : orange) : k % 2 ? orange : red,
        0,
        0
      );
    }
  }
  w.box(0, 0.396, 0.035, 0.475, 0.073, 0.06, brass);
}
function drapes(w: Workshop, x: number, y: number, z: number, half: number) {
  for (const s of signs) {
    const pleat = new Workshop();
    curtain(pleat, s);
    w.merge(pleat, x + s * half, y, z);
  }
  w.box(x, y + 1.15, z, half * 2 + 0.67, 0.072, 0.072, brass);
}
function sunday(w: Workshop, staticWheels: boolean) {
  w.course(0, 0.4, 0, 6.6, 0.48, 2.8, 0.18, ink);
  w.course(0, 0.84, 0, 6.59, 0.27, 2.93, 0.21, red);
  w.course(-0.52, 1.1, 0, 5.54, 2.01, 2.84, 0.19, teal);
  w.course(-0.52, 3.09, 0, 5.72, 0.16, 3.05, 0.24, ivory);
  w.course(-0.52, 3.24, 0, 5.47, 0.11, 2.83, 0.16, iron);
  w.vent(-1.12, 3.34, -0.53, 1.51, 0.81);
  w.course(2.69, 1.1, 0, 1.2, 0.56, 2.62, 0.1, orange);
  w.course(2.52, 1.66, 0, 0.87, 1.1, 2.55, 0.17, glass);
  w.course(2.56, 2.75, 0, 1.21, 0.13, 2.84, 0.18, gold);
  for (const s of signs) {
    w.box(-0.5, 1.29, 1.42 * s, 5.12, 0.09, 0.065, brass);
    w.box(2.4, 2.19, 1.27 * s, 0.075, 1.08, 0.06, steel, 0, -0.13);
    w.box(3.27, 1.37, 0.87 * s, 0.09, 0.193, 0.36, light);
    w.box(-3.29, 1.22, 1.11 * s, 0.09, 0.12, 0.35, red);
    w.box(-1.98 + s * 0.76, 1.9, -1.425, 1.21, 1.02, 0.071, glass);
    w.box(-3.287, 2.11, s * 0.57, 0.066, 1.05, 0.92, shade);
    w.box(-3.331, 2.1, s * 0.57, 0.037, 0.85, 0.77, windowLight);
  }
  w.drum(1.55, 3.54, -0.65, 0.211, 1.59, ink);
  for (const y of [3.51, 4.06, 4.33]) w.drum(1.55, y, -0.65, 0.251, 0.09, brass);
  w.drum(1.55, 4.45, -0.65, 0.14, 0.23, steel, 12, 0.255);
  for (let i = -3; i <= 3; i++) w.box(3.308, 1.36, 0.153 * i, 0.05, 0.45, 0.102, steel);
  w.box(-0.7, 2.16, 1.429, 4.24, 1.39, 0.037, shade);
  w.box(-0.7, 2.165, 1.457, 4.05, 1.21, 0.029, windowLight);
  drapes(w, -0.7, 1.57, 1.52, 1.68);
  for (let j = -4; j <= 4; j++) {
    w.box(-0.7 + j * 0.53, 2.967, 1.73, 0.531, 0.1, 1.04, j % 2 ? ivory : red, 0, 0, 0.245);
    w.box(-0.7 + j * 0.53, 2.76, 2.216, 0.532, 0.196, 0.067, j % 2 ? ivory : red);
  }
  kitchenDisplay(w, -0.7, 2.3, 1.57, 0.95);
  w.box(-0.7, 1.55, 1.635, 4.37, 0.115, 0.62, ivory);
  w.box(-0.7, 1.49, 1.86, 4.255, 0.082, 0.167, copper);
  for (let i = 0; i < 6; i++) w.box(1.862, 1.61 + 0.11 * i, 1.423, 0.42, 0.07, 0.041, shade);
  if (staticWheels) wheels(w, [-2.19, 2.19], 1.349);
}
function pickup(w: Workshop, parked = true) {
  w.course(0, 0.4, 0, 4.69, 0.36, 2.17, 0.17, ink);
  w.course(0, 0.76, 0, 4.64, 0.15, 2.195, 0.12, orange);
  w.course(1.49, 0.91, 0, 1.67, 0.41, 2.05, 0.13, orange);
  w.vent(1.49, 1.32, 0, 0.81, 1.22);
  w.box(-2.25, 1.09, 0, 0.17, 0.58, 2.1, orange);
  w.box(-0.78, 1.22, 0, 0.12, 0.68, 2.07, red);
  for (const s of signs) {
    w.box(-1.52, 1.125, 1.028 * s, 1.44, 0.43, 0.097, orange);
    w.box(-1.52, 1.26, 1.081 * s, 1.38, 0.098, 0.03, brass);
    w.box(0.66, 1.7, 0.97 * s, 0.098, 1.082, 0.093, iron, 0, 0.139);
    w.box(-0.746, 1.856, 0.977 * s, 0.085, 0.747, 0.093, iron);
    w.box(-0.14, 2.195, 0.972 * s, 1.31, 0.09, 0.093, ink);
    w.course(-0.16, 0.91, s * 0.5, 0.79, 0.12, 0.857, 0.064, cedar);
    w.box(-0.588, 1.388, s * 0.5, 0.16, 0.828, 0.852, coffee, 0, 0.12);
    w.box(2.316, 1.113, s * 0.76, 0.067, 0.167, 0.244, light);
  }
  w.box(0.585, 2.19, 0, 0.113, 0.109, 2.03, iron);
  for (let j = -2; j <= 2; j++) w.box(2.326, 1.117, j * 0.173, 0.049, 0.317, 0.086, steel);
  wheel(w, -0.72, 2.163, 0, 0.124, 2.099, gold);
  for (const z of [-0.77, 0.77]) wheel(w, -0.72, 2.16, z, 0.137, 0.087, coffee);
  // The kitchen chair is bolted through the rear deck.
  w.box(-1.51, 1.378, -0.24, 0.7, 0.13, 0.719, cedar);
  for (const s of signs) {
    for (const a of signs) w.box(-1.51 + a * 0.289, 1.139, -0.24 + s * 0.302, 0.085, 0.48, 0.086, cedar);
    w.box(-1.809, 1.786, -0.24 + s * 0.302, 0.077, 0.88, 0.092, cedar);
  }
  for (let i = -1; i <= 1; i++) w.box(-1.807, 1.747, -0.24 + i * 0.141, 0.051, 0.688, 0.058, cedar);
  w.box(-1.803, 2.164, -0.24, 0.086, 0.132, 0.76, cedar);
  if (parked) wheels(w, [-1.53, 1.55], 0.994, 0.422);
}
function bus(w: Workshop, fixedBell = true, parked = true) {
  w.course(0, 0.56, 0, 9.92, 0.51, 2.94, 0.17, iron);
  w.course(0, 1.05, 0, 9.91, 2.53, 3.03, 0.15, gold);
  for (const s of signs) {
    for (let i = -4; i <= 4; i++) {
      const x = i * 1.043;
      w.box(x, 2.564, s * 1.534, 0.933, 1.52, 0.074, ink);
      w.box(x, 2.739, s * 1.581, 0.804, 0.983, 0.041, (i + s) % 5 ? glass : windowLight);
      w.box(x, 2.049, s * 1.581, 0.806, 0.282, 0.044, teal);
      w.box(x, 2.653, s * 1.611, 0.877, 0.075, 0.035, steel);
    }
    w.box(0, 1.53, s * 1.523, 9.513, 0.15, 0.066, red);
    w.box(0, 3.883, s * 0.791, 10, 0.167, 1.703, teal, 0, 0, s * 0.346);
    w.box(0, 3.602, s * 1.58, 10, 0.167, 0.137, ivory);
    w.box(s * 0.619, 4.694, 0, 0.158, 1.46, 0.223, copper);
    w.box(s * 0.425, 5.504, 0, 1.138, 0.16, 1.54, red, 0, -s * 0.55);
    w.box(s * 4.951, 2.614, 0, 0.058, 1.514, 2.491, glass);
    w.box(4.964, 1.406, s * 0.986, 0.101, 0.218, 0.343, light);
  }
  w.box(0, 5.194, 0, 1.725, 0.156, 0.38, cedar);
  if (fixedBell) {
    w.drum(0, 4.816, 0, 0.211, 0.596, brass, 16, 0.391);
    w.drum(0, 4.541, 0, 0.41, 0.123, brass, 16, 0.457);
    w.drum(0, 4.38, 0, 0.084, 0.244, iron);
  }
  if (parked) wheels(w, [-4, -2.71, 2.71, 4], 1.399, 0.575);
}
function recovery(w: Workshop) {
  w.course(0, 0.91, 0, 7.49, 0.633, 3.146, 0.193, ink);
  w.course(0, 1.54, 0, 7.64, 0.34, 3.23, 0.257, orange);
  w.course(2.22, 1.88, 0, 3.04, 0.752, 3.17, 0.274, orange);
  w.course(1.974, 2.617, 0, 2.26, 1.17, 3.13, 0.241, glass);
  w.course(2.041, 3.779, 0, 2.819, 0.194, 3.378, 0.31, gold);
  w.box(3.785, 1.49, 0, 0.22, 0.693, 3.47, ink);
  for (const s of signs) {
    w.box(2.053, 3.157, s * 1.571, 0.159, 1.19, 0.119, steel, 0, 0.087);
    w.box(3.769, 2.14, s * 1.097, 0.19, 0.248, 0.484, light);
    w.box(1.944, 2.207, s * 1.619, 1.798, 0.123, 0.139, ivory);
    w.drum(0.51, 2.94, s * 1.21, 0.179, 2.47, steel);
    w.drum(0.51, 4.176, s * 1.21, 0.214, 0.142, ink);
    w.beam([-0.163, 1.894, s * 0.462], [-3.81, 4.481, s * 0.462], 0.39, gold);
    w.beam([-2.481, 1.879, s * 0.46], [-2.821, 3.68, s * 0.46], 0.176, chrome);
  }
  for (let i = -4; i <= 4; i++) w.box(3.902, 1.498, 0.342 * i, 0.031, 0.687, 0.164, gold, 0, 0, -0.47);
  wheel(w, -3.8, 4.48, 0, 0.363, 1.379, iron);
  wheel(w, -0.732, 2.06, 0, 0.493, 1.59, copper);
  wheels(w, [-2.717, -1.109, 2.55], 1.463, 0.766);
}
function car(w: Workshop, wreck: boolean) {
  w.course(0, 0.338, 0, 4.18, 0.776, 1.995, 0.167, wreck ? iron : blue);
  w.course(-0.24, 1.113, 0, 2.967, wreck ? 0.47 : 0.836, 1.85, 0.16, glass);
  w.box(-0.24, wreck ? 1.566 : 1.953, 0, 3.058, 0.145, 1.985, wreck ? coffee : iron, 0, wreck ? 0.078 : 0);
  for (const s of signs) {
    for (const x of [-1.55, -0.15, 1.09])
      w.box(x, wreck ? 1.321 : 1.51, 0.928 * s, 0.113, wreck ? 0.507 : 0.768, 0.091, steel, 0, -0.052);
    w.box(2.094, 0.851, s * 0.599, 0.075, 0.194, 0.35, wreck ? iron : light);
    if (wreck) w.box(1.49, 1.319, s * 0.48, 1.12, 0.118, 0.817, copper, 0, -s * 0.323);
  }
  if (!wreck) {
    w.mast(-1.121, 1.969, -0.542, 0.994, mint);
    w.box(-1.141, 2.263, 0.067, 0.628, 0.49, 0.7, porcelain);
    wheel(w, -1.141, 2.271, 0.432, 0.164, 0.078, glass);
  }
  wheels(w, [-1.371, 1.377], 0.941, 0.415);
}
function skimmer(w: Workshop) {
  for (const s of signs) {
    w.course(0.521, 0.481, s * 0.93, 7.31, 0.487, 0.851, 0.397, ivory);
    w.box(-0.4, 1.378, s * 1.004, 6.12, 0.938, 0.571, brass);
    w.box(-0.391, 1.299, s * 1.304, 5.777, 0.746, 0.035, paint([0.36, 0.23, 0.081]));
    w.box(-0.391, 1.611, s * 1.331, 5.66, 0.051, 0.037, light);
    w.box(-3.002, 2.157, s * 0.893, 0.938, 1.61, 0.167, ivory, 0, 0.541);
    w.box(-3.535, 0.976, s * 0.971, 0.235, 0.512, 0.605, cyan);
  }
  w.course(0.11, 0.673, 0, 7.496, 0.623, 2.066, 0.88, ivory);
  w.course(0.386, 1.28, 0, 5.618, 0.835, 2.014, 0.753, glass);
  w.course(0.117, 2.115, 0, 5.3, 0.186, 2.108, 0.731, ivory);
}

// Jack borrows the industrial joints from a foundry worker. Coil is built
// from the playable Legend, with the hip axle detached after the locker.
function cast(models: ModelMap) {
  for (const name of ['jack', 'coil']) {
    const jack = name === 'jack';
    const person = buildMachinePerson('mechanic', !jack, true, new Workshop());
    for (const [role, part] of Object.entries(person.parts)) {
      const w = new Workshop();
      if (jack && role === 'workerHead') {
        w.course(0, -0.171, 0, 0.832, 0.539, 0.652, 0.055, red);
        w.box(0, 0.089, 0.334, 0.758, 0.385, 0.059, ink);
        for (const s of signs) {
          wheel(w, s * 0.186, 0.094, 0.389, 0.145, 0.09, steel);
          wheel(w, s * 0.186, 0.094, 0.445, 0.105, 0.037, cyan);
          w.box(s * 0.433, 0.065, -0.038, 0.094, 0.382, 0.388, iron);
        }
        w.box(0, -0.132, 0.343, 0.494, 0.084, 0.046, brass);
        w.beam([0.305, 0.319, -0.21], [0.412, 0.743, -0.166], 0.033, iron);
        w.beam([0.412, 0.743, -0.166], [0.567, 0.77, -0.16], 0.038, iron);
        w.box(0.568, 0.763, -0.16, 0.057, 0.064, 0.06, amber);
      } else if (jack && role === 'body') {
        w.course(0, 1.016, 0, 0.959, 0.52, 0.796, 0.086, iron);
        w.course(0, 1.502, 0, 1.23, 0.768, 0.944, 0.13, red);
        w.drum(0, 2.306, 0, 0.243, 0.177, steel);
        for (const s of signs) {
          w.box(0.378 * s, 1.887, 0.485, 0.1, 0.693, 0.081, gold, 0, 0.163 * s);
          w.box(0.347 * s, 1.806, 0.537, 0.136, 0.121, 0.04, brass);
        }
        w.box(0, 1.234, 0.492, 0.853, 0.957, 0.071, gold);
        w.box(0, 1.387, 0.534, 0.694, 0.31, 0.042, cedar);
        w.box(0, 1.56, 0.565, 0.645, 0.048, 0.036, ivory);
        w.box(0, 1.807, -0.542, 0.817, 0.674, 0.253, iron);
        for (let j = -2; j <= 2; j++) w.box(j * 0.127, 2, 0.498, 0.073, 0.253, 0.07, ink);
      } else {
        w.merge(part.mesh);
        if (jack && role.startsWith('workerArm')) w.course(0, -0.152, 0, 0.508, 0.411, 0.671, 0.07, red);
      }
      const id = 'rbFilm_' + name + '_' + role;
      models[id] = w.model(id);
    }
  }
  install(models, 'rbFilm_postLeg', (w) => {
    w.box(0, -0.291, 0, 0.17, 0.598, 0.189, iron);
    w.box(0, -0.58, 0.052, 0.226, 0.181, 0.359, coffee);
    w.box(0, -0.328, 0.1, 0.162, 0.068, 0.088, brass);
  });
  for (const key of ['post', 'tourist', 'miner', 'broker']) {
    const color = key === 'post' ? blue : key === 'tourist' ? leaf : key === 'miner' ? iron : cedar;
    install(models, 'rbFilm_' + key, (w) => {
      w.course(0, 0.694, 0, 0.562, 0.627, 0.474, 0.087, color);
      w.box(0, 0.721, 0, 0.65, 0.113, 0.506, coffee);
      w.box(0, 1.176, 0.223, 0.256, 0.111, 0.057, brass);
      w.drum(0, 1.344, 0, 0.117, 0.187, steel);
      w.drum(0, 1.541, 0, 0.303, 0.313, color === leaf ? brass : steel, 10, 0.224);
      for (const s of signs) {
        if (key !== 'post') {
          w.box(s * 0.146, 0.405, 0, 0.17, 0.598, 0.189, iron);
          w.box(s * 0.147, 0.112, 0.052, 0.226, 0.181, 0.359, coffee);
        }
        w.box(s * 0.334, 1.057, 0.019, 0.153, 0.386, 0.202, color, 0, -s * 0.096);
        w.beam([s * 0.356, 0.867, 0.039], [s * 0.245, 0.943, 0.42], 0.152, brass);
        wheel(w, s * 0.253, 0.964, 0.469, 0.099, 0.197, iron);
      }
      wheel(w, 0, 1.589, 0.241, 0.174, 0.12, ink);
      wheel(w, 0, 1.589, 0.31, 0.117, 0.032, key === 'miner' ? mint : amber);
      w.drum(0, 1.732, 0.035, 0.364, 0.062, ink, 12, 0.388);
      w.drum(0, 1.829, 0, 0.251, 0.163, color, 12, 0.338);
      w.drum(0, 1.846, 0, 0.288, 0.039, key === 'tourist' ? ivory : brass);
      if (key === 'miner') {
        wheel(w, 0, 1.824, 0.296, 0.113, 0.145, gold);
        wheel(w, 0, 1.824, 0.375, 0.084, 0.041, light);
        for (const s of signs) wheel(w, s * 0.172, 1.428, 0.215, 0.073, 0.093, iron);
      }
      if (key === 'post') w.box(-0.344, 0.83, -0.108, 0.21, 0.449, 0.53, cedar);
    });
  }
}
function glove(w: Workshop, m: Paint) {
  // Wrist recedes to -Z, fingertips pinch at the origin.
  w.box(0, 0, -0.226, 0.255, 0.141, 0.251, iron);
  w.box(0, 0.083, -0.22, 0.258, 0.073, 0.232, m);
  wheel(w, 0, 0.01, -0.382, 0.149, 0.149, brass);
  wheel(w, 0, 0, -0.609, 0.129, 0.398, m);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.083;
    w.box(x, 0.036, -0.075, 0.072, 0.083, 0.17, m, 0, 0, 0.21);
    w.box(x, -0.033, 0.011, 0.069, 0.11, 0.062, steel, 0, 0, -0.301);
  }
  w.box(-0.111, -0.116, -0.081, 0.076, 0.075, 0.207, brass, 0, 0, 0.198);
}
function interior(w: Workshop) {
  // Long galley seen from the aisle. Keep the stage-right end open to
  // camera. Window sills sit at y=1.05, the work island is a separate set.
  for (let j = -10; j <= 10; j++) w.box(j * 0.467, 0.025, 0, 0.46, 0.047, 5.9, j % 3 ? cedar : coffee);
  w.box(0, 1.469, -2.971, 9.838, 2.842, 0.113, teal);
  w.box(0, 0.551, -2.442, 9.731, 1, 0.846, shade);
  w.box(0, 1.042, -2.378, 9.765, 0.09, 0.957, ivory);
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.345;
    w.box(x, 0.563, -2.006, 1.287, 0.83, 0.05, teal);
    w.box(x + 0.377, 0.834, -1.962, 0.266, 0.048, 0.058, brass);
    w.box(x, 2.685, -2.729, 1.322, 0.368, 0.499, shade);
  }
  for (const x of [-3.2, 0, 3.2]) {
    w.box(x, 1.827, -2.884, 2.927, 1.391, 0.122, coffee);
    w.box(x, 1.834, -2.794, 2.764, 1.22, 0.08, windowLight);
    drapes(w, x, 1.242, -2.656, 1.04);
    w.box(x, 1.844, -2.737, 0.052, 1.212, 0.064, brass);
  }
  w.box(0, 2.804, -2.433, 9.743, 0.177, 0.168, cedar);
  kitchenDisplay(w, 0, 2.65, -2.353, 0.804);
  for (const s of signs) {
    w.box(s * 4.835, 1.489, 0, 0.144, 2.926, 5.897, teal);
    w.box(s * 4.757, 1.859, 0, 0.09, 1.057, 3.679, glass);
  }
  for (const x of [-2.377, 2.381]) {
    for (let i = 0; i < 8; i++) w.drum(x, 1.121 + i * 0.039, -2.407, 0.22, 0.044, i % 2 ? ivory : porcelain, 12, 0.18);
    w.drum(x + 0.512, 1.22, -2.454, 0.097, 0.276, glass, 8);
    w.drum(x + 0.512, 1.373, -2.454, 0.105, 0.047, brass, 8);
  }
}
function aisle(w: Workshop) {
  w.box(0, 0.028, -2.73, 4.55, 0.056, 10.419, cedar);
  w.box(0, 0.062, -2.73, 1.119, 0.016, 10.377, coffee);
  w.box(0, 1.515, -7.912, 4.58, 2.96, 0.106, gold);
  w.box(0, 2.11, -7.83, 3.816, 1.096, 0.052, glass);
  for (let j = -3; j <= 3; j++) {
    w.box(0.446 * j, 1.863, -7.777, 0.342, 0.191, 0.071, iron);
    wheel(w, 0.446 * j, 1.97, -7.73, 0.084, 0.067, light);
  }
  w.box(0, 3.037, -2.76, 4.605, 0.106, 10.452, shade);
  for (const s of signs) {
    w.box(s * 2.231, 0.547, -2.733, 0.11, 0.971, 10.415, gold);
    w.box(s * 2.231, 2.863, -2.733, 0.11, 0.341, 10.413, teal);
    w.box(s * 2.143, 1.071, -2.733, 0.308, 0.111, 10.413, cedar);
    w.box(s * 0.432, 2.946, -2.731, 0.08, 0.133, 10.38, brass);
    for (let j = 0; j < 8; j++) {
      const z = 2.24 - j * 1.406;
      w.box(2.22 * s, 1.833, z, 0.14, 1.756, 0.116, iron);
      w.box(2.223 * s, 2.325, z - 0.68, 0.108, 0.056, 1.413, gold);
      if (j < 2) continue;
      w.box(1.416 * s, 0.467, z, 1.282, 0.11, 0.531, cedar);
      w.box(1.417 * s, 0.731, z - 0.241, 1.283, 0.558, 0.094, copper, 0, 0, -0.061);
      w.box(1.417 * s, 0.824, z + 0.57, 1.287, 0.086, 0.462, cedar);
      for (const a of signs) w.box(1.413 * s + a * 0.496, 0.274, z, 0.086, 0.473, 0.312, iron);
    }
  }
}
function door(w: Workshop) {
  w.box(0.678, 0.598, 0, 1.347, 1.196, 0.095, shade);
  for (let i = 0; i < 7; i++) w.box(0.095 + i * 0.194, 0.583, 0.059, 0.18, 1.136, 0.052, teal);
  for (const s of signs) {
    w.box(0.674 + s * 0.627, 1.614, 0, 0.105, 0.993, 0.102, teal);
    w.box(0.674, 1.566 + s * 0.479, 0, 1.34, 0.091, 0.113, cedar);
    wheel(w, 1.187, 1.016, 0.119 * s, 0.067, 0.082, brass);
  }
  for (let j = 0; j < 24; j++) w.box(0.114 + 0.049 * j, 1.579, 0.011, 0.009, 0.899, 0.008, copper);
  for (let j = 0; j < 16; j++) w.box(0.676, 1.19 + j * 0.051, 0.011, 1.205, 0.011, 0.009, copper);
}
function arch(w: Workshop) {
  for (const s of signs) {
    w.box(1.966 * s, 1.413, 0, 2.57, 2.826, 0.183, teal);
    w.box(0.742 * s, 1.121, 0.048, 0.122, 2.242, 0.166, cedar);
    w.box(1.804 * s, 1.626, 0.107, 1.502, 1.213, 0.064, shade);
    w.box(1.804 * s, 1.636, 0.141, 1.369, 1.046, 0.054, windowLight);
    drapes(w, 1.804 * s, 1.087, 0.183, 0.435);
  }
  w.box(0, 2.45, 0, 1.438, 0.762, 0.204, teal);
  w.box(0, 2.135, 0.051, 1.647, 0.139, 0.176, cedar);
  w.box(0, 2.713, 0.133, 6.514, 0.2, 0.41, ivory);
  w.box(0, 0.028, 0.387, 1.373, 0.056, 0.703, red);
}
function garden(w: Workshop) {
  w.course(0, -0.757, 0, 5.71, 0.688, 4.762, 0.21, coffee);
  w.course(0, -0.094, 0, 5.803, 0.094, 4.84, 0.193, leaf);
  for (const s of signs) {
    w.box(1.007 * s, 1.412, 0, 0.112, 2.829, 0.119, cedar);
    w.beam([1.007 * s, 2.32, 0], [0.719 * s, 2.776, 0], 0.072, brass);
  }
  w.box(0, 2.814, 0, 2.409, 0.156, 0.183, cedar);
  for (let i = -6; i <= 6; i++) {
    w.box(i * 0.43, 0.551, -1.846, 0.326, 1.119, 0.091, i === -3 ? blue : ivory, 0, i === -3 ? -0.119 : 0);
    w.box(i * 0.43, 1.083, -1.845, 0.231, 0.231, 0.088, i === -3 ? blue : ivory, 0, 0.785);
  }
  for (const y of [0.34, 0.767]) w.box(0, y, -1.924, 5.668, 0.112, 0.082, cedar);
  for (let j = 0; j < 24; j++) {
    const x = 2.433 * Math.sin(j * 1.73),
      z = -1.518 + 0.146 * Math.cos(j);
    w.drum(x, 0.119, z, 0.021, 0.205, leaf, 5, 0.044);
    w.drum(x, 0.242, z, 0.089, 0.087, j % 2 ? ivory : gold, 5, 0.055);
  }
}
function gantry(w: Workshop) {
  w.box(0, 3.072, 0, 37, 0.7, 3.53, iron);
  w.box(0, 3.471, 0, 37, 0.173, 3.58, steel);
  for (let i = -3; i <= 3; i++) {
    w.box(i * 5.9, 1.478, 0, 0.573, 2.874, 1.431, concrete);
    for (const s of signs) {
      w.beam([i * 5.9, 1.609, 0.593], [i * 5.9 + s * 1.258, 2.878, 0.593], 0.271, concrete);
      w.box(i * 5.9 + s * 1.409, 3.124, 1.788, 0.676, 0.088, 0.05, amber);
    }
  }
}
function backdrop(w: Workshop) {
  w.box(0, 1.944, 0, 6.05, 3.147, 0.109, ivory);
  w.box(0, 0.478, 0, 6.25, 0.215, 1.074, iron);
  for (const s of signs) {
    w.box(3.021 * s, 1.944, 0, 0.143, 3.311, 0.131, cedar);
    for (const a of signs) wheel(w, 2.437 * s, 0.366, a * 0.443, 0.364, 0.287, ink);
    for (const y of [1.219, 1.587]) w.box(0, y, -0.078, 5.983, 0.097, 0.033, coffee);
  }
  for (let i = -7; i <= 7; i++) {
    w.box(i * 0.389, 1.157, -0.105, 0.254, 1.381, 0.045, i === 2 ? blue : porcelain, 0, i === 2 ? 0.136 : 0);
    w.box(i * 0.389, 1.817, -0.108, 0.18, 0.18, 0.044, i === 2 ? blue : porcelain, 0, 0.786);
  }
  w.box(0, 0.714, 0.083, 5.939, 0.591, 0.071, leaf);
  w.box(0.051, 1.643, 0.08, 0.324, 1.629, 0.069, cedar);
  for (let i = -1; i <= 1; i++) {
    wheel(w, 0.619 * i, 2.56 - i * i * 0.374, 0.091, 0.67, 0.083, leaf);
    for (let j = -1; j <= 1; j++)
      wheel(w, 0.657 * i + 0.216 * j, 2.437 - 0.37 * i * i + 0.167 * Math.sin(j + 3 * i), 0.152, 0.079, 0.08, red, 7);
  }
  w.box(3.574, 0.469, 0, 1.036, 0.123, 0.158, steel);
}

function mark(w: Workshop, x: number, y: number, z: number, r: number) {
  wheel(w, x, y + 0.055 * r, z, 0.073 * r, 0.015 * r, ink);
  wheel(w, x, y - 0.101 * r, z, 0.032 * r, 0.014 * r, ink);
  w.box(x, y - 0.02 * r, z, 0.147 * r, 0.153 * r, 0.018 * r, ink);
  w.box(x, y - 0.088 * r, z, 0.222 * r, 0.038 * r, 0.019 * r, ink);
  for (const s of signs) w.box(x + s * 0.073 * r, y - 0.039 * r, z, 0.041 * r, 0.102 * r, 0.012 * r, ink, 0, s * 0.344);
}
function plate(w: Workshop) {
  w.addCylinder(0, 0.024, 0, 0.23, 0.159, 0.047, 18, porcelain);
  w.drum(0, 0.047, 0, 0.207, 0.01, ivory, 18);
}
function chart(w: Workshop) {
  w.box(0, 0.01, 0, 2.447, 0.02, 1.673, ivory);
  for (const s of signs) {
    wheel(w, s * 1.239, 0.079, 0, 0.094, 1.712, porcelain);
    w.box(0, 0.026, s * 0.777, 2.391, 0.009, 0.014, copper);
  }
  for (let j = -4; j <= 4; j++) {
    w.box(j * 0.259, 0.024, 0, 0.006, 0.004, 1.527, cedar);
    w.box(0, 0.024, j * 0.173, 2.39, 0.004, 0.005, cedar);
  }
  for (let i = 0; i < 4; i++) {
    const path: [number, number, number][] = [];
    for (let j = 0; j < 19; j++)
      path.push([j * 0.124 - 1.108, 0.0315, 0.332 * (i - 1.5) + 0.092 * Math.sin(j + i) + 0.047 * Math.cos(j * 3)]);
    w.addPipe(path, 0.009, 4, i === 0 ? blue : cedar);
  }
  w.box(-0.383, 0.033, 0.079, 0.202, 0.01, 0.153, teal);
  for (let i = -2; i <= 2; i++) w.box(-0.383 + i * 0.039, 0.043, 0.117, 0.041, 0.01, 0.051, i % 2 ? ivory : red);
}
function gauge(w: Workshop) {
  // A segment of the numbered mileage barrel. The two visible facets
  // carry 9 and 0, a quarter turn apart. Axis along the shaft is X.
  w.addCylinder(0, 0, 0, 0.147, 0.147, 0.149, 16, { ...ivory, axis: 'x' });
  for (let j = 0; j < 4; j++) {
    const digit = new Workshop();
    for (const s of signs) {
      digit.box(s * 0.042, 0, 0.146, 0.018, 0.116, 0.009, ink);
      digit.box(0, s * 0.055, 0.144, 0.082, 0.016, 0.012, ink);
    }
    if (j !== 0) {
      digit.box(-0.042, -0.028, 0.15, 0.021, 0.04, 0.009, ivory);
      digit.box(0, 0.006, 0.146, 0.073, 0.012, 0.009, ink);
    }
    w.merge(digit, 0, 0, 0, (j * tau) / 4);
  }
}
const props: Record<string, (w: Workshop) => void> = {
  rubber,
  sunday: (w) => sunday(w, true),
  kitchen: (w) => sunday(w, false),
  pickup,
  cab: (w) => pickup(w, false),
  coach: (w) => bus(w, true, false),
  tractor(w) {
    w.course(0, 0.24, 0, 1.181, 0.361, 1.112, 0.093, orange);
    w.course(-0.171, 0.601, 0, 0.676, 0.444, 0.893, 0.077, glass);
    w.course(-0.171, 1.045, 0, 0.831, 0.11, 1.041, 0.041, ivory);
    for (const d of signs) {
      wheel(w, -0.36, 0.349, 0.51 * d, 0.348, 0.205, ink);
      wheel(w, -0.36, 0.349, 0.637 * d, 0.165, 0.066, brass);
      wheel(w, 0.421, 0.223, 0.51 * d, 0.224, 0.2, iron);
      w.box(0.585, 0.46, 0.263 * d, 0.079, 0.121, 0.212, light);
    }
  },
  bridle(w) {
    w.beam([-1.398, 0, 0], [0, 0.849, 0], 0.065, steel);
    w.beam([1.398, 0, 0], [0, 0.849, 0], 0.065, steel);
    for (const d of signs) w.box(d * 1.398, -0.147, 0, 0.124, 0.36, 1.961, iron);
    wheel(w, 0, 0.887, 0, 0.147, 0.181, gold);
  },
  reel(w) {
    wheel(w, 0, 0, 0, 0.496, 0.519, iron, 18);
    for (const s of signs) {
      wheel(w, 0, 0, 0.261 * s, 0.651, 0.108, steel, 20);
      wheel(w, 0, 0, 0.322 * s, 0.596, 0.035, teal, 20);
      wheel(w, 0, 0, 0.372 * s, 0.162, 0.118, brass, 8);
      for (let j = 0; j < 8; j++)
        wheel(w, 0.432 * Math.sin((j * tau) / 8), 0.432 * Math.cos((j * tau) / 8), 0.362 * s, 0.09, 0.055, iron, 8);
    }
  },
  wrist(w) {
    wheel(w, 0, 0, -0.391, 0.149, 0.343, copper, 10);
    wheel(w, 0, 0, -0.215, 0.17, 0.086, steel, 10);
    w.course(0, -0.149, -0.11, 0.327, 0.284, 0.194, 0.031, brass);
    for (let j = -1; j <= 1; j++) {
      w.box(0.106 * j, 0, -0.03, 0.096, 0.253, 0.133, brass);
      w.box(0.106 * j, 0.021, 0.04, 0.081, 0.16, 0.035, steel);
      w.box(0.106 * j, -0.076, 0.06, 0.086, 0.065, 0.039, ink);
    }
    w.box(-0.152, -0.101, -0.023, 0.118, 0.096, 0.164, copper, 0, 0.227);
  },
  relief(w) {
    for (let j = -5; j <= 5; j++) {
      const x = j * 2.36,
        h = 2.56 + 0.73 * Math.cos(j * 2.71);
      w.course(x, 0, 0, 2.53, h, 2.421, 0.312, cedar);
      w.course(x, h * 0.713, 0.12, 2.32, 0.189, 2.37, 0.29, copper);
      w.course(x, h, 0, 2.427, 0.394, 2.538, 0.33, concrete);
      w.course(x + 0.19, h + 0.33, -0.18, 1.679, 1.162 + 0.412 * Math.sin(j * 1.68), 1.365, 0.25, cedar);
    }
  },

  school: bus,
  steeple: (w) => bus(w, false),
  tow: recovery,
  suv: (w) => car(w, false),
  wreck: (w) => car(w, true),
  skimmer,
  interior,
  aisle,
  door,
  arch,
  garden,
  gantry,
  backdrop,
  chart,
  gauge,
  redHand: (w) => glove(w, red),
  tealHand: (w) => glove(w, teal),
  goldHand: (w) => glove(w, brass),
  claw: (w) => glove(w, ink),
  plate,
  curtain: (w) => curtain(w, 1),

  arrival(w) {
    for (let i = -7; i <= 7; i++) w.box(i * 0.373, 0.026, 2.379, 0.365, 0.048, 4.752, i % 3 ? cedar : coffee);
    for (const d of signs) {
      w.box(d * 2.531, 1.429, 2.366, 0.116, 2.856, 4.79, teal);
      w.box(d * 2.451, 1.731, 2.346, 0.058, 1.161, 4.382, windowLight);
      w.box(d * 2.416, 1.136, 2.311, 0.151, 0.105, 4.419, ivory);
      for (let i = 0; i < 4; i++) w.box(d * 2.39, 1.681, 0.588 + i * 1.098, 0.089, 1.204, 0.074, cedar);
    }
    w.box(0, 2.841, 2.349, 4.931, 0.079, 4.766, shade);
    w.box(0, 1.717, -0.56, 1.754, 2.809, 0.027, windowLight);
  },
  swing(w) {
    for (const s of signs) w.beam([s * 0.438, 0, 0], [s * 0.438, -2.277, 0], 0.031, steel);
    w.box(0, -2.277, 0, 1.041, 0.085, 0.459, cedar);
  },
  locker(w) {
    w.box(0, 1.202, -0.337, 0.931, 2.403, 0.084, shade);
    for (const s of signs) {
      w.box(s * 0.439, 1.211, 0, 0.059, 2.397, 0.774, blue);
      w.box(0, 1.211 + s * 1.122, 0, 0.927, 0.124, 0.779, teal);
      for (let j = 0; j < 4; j++) w.box(s * 0.401, 2.08 + j * 0.06, 0.24, 0.031, 0.026, 0.147, ink);
    }
    w.box(-0.874, 1.219, 0.516, 0.902, 2.378, 0.088, blue, 0.345);
    w.box(-0.544, 1.231, 0.474, 0.067, 0.213, 0.119, brass);
  },
  garage(w) {
    w.box(0, 2.312, -4.419, 10.478, 4.628, 0.149, iron);
    for (let j = 0; j < 9; j++) w.box(0, 0.268 + j * 0.502, -4.314, 6.582, 0.462, 0.097, steel);
    w.box(0, 4.779, -4.277, 10.001, 0.337, 0.463, copper);
    for (const s of signs) {
      w.box(s * 5.112, 1.649, 0, 0.147, 3.296, 8.766, shade);
      w.box(s * 3.392, 2.288, -4.185, 0.23, 4.578, 0.386, teal);
      for (let j = -2; j <= 2; j++) w.box(s * 4.983, 2.314, j * 1.716, 0.059, 1.317, 1.512, windowLight);
      w.box(s * 4.138, 3.092, -4.278, 0.391, 0.221, 0.194, light);
      w.box(s * 1.021, 0.045, 0, 0.157, 0.061, 7.361, steel);
    }
  },
  chair(w) {
    w.box(0, 0.51, 0, 0.48, 0.075, 0.47, cedar);
    for (const s of signs) {
      w.box(0.185 * s, 0.494, -0.198, 0.057, 0.988, 0.056, cedar);
      w.box(0.185 * s, 0.241, 0.177, 0.056, 0.493, 0.057, cedar);
    }
    w.box(0, 0.891, -0.193, 0.481, 0.196, 0.054, cedar);
  },
  parcel(w) {
    w.course(0, 0, 0, 0.661, 0.349, 0.519, 0.038, cedar);
    w.box(0, 0.175, 0, 0.037, 0.362, 0.531, ivory);
    w.box(0, 0.175, 0, 0.675, 0.366, 0.035, ivory);
    w.box(0.142, 0.358, -0.147, 0.191, 0.015, 0.092, porcelain, -0.13);
  },
  serving(w) {
    plate(w);
    for (let j = -1; j <= 1; j++) {
      w.drum(j * 0.086, 0.071, j * 0.057, 0.087, 0.028, ivory, 9, 0.063);
      w.drum(j * 0.086, 0.096, j * 0.057, 0.038, 0.038, gold, 9, 0.049);
    }
    w.box(0.051, 0.097, -0.088, 0.172, 0.022, 0.067, copper, 0.162);
  },
  cup(w) {
    w.drum(0, 0.095, 0, 0.137, 0.173, red, 16, 0.091);
    w.drum(0, 0.185, 0, 0.143, 0.018, ivory, 16);
    w.drum(0, 0.195, 0, 0.13, 0.009, coffee, 16);
    loop(w, 0.136, 0.097, 0, 0.066, 0.015, red);
  },
  pan(w) {
    w.addCylinder(0, 0.053, 0, 0.351, 0.291, 0.106, 24, ink);
    w.drum(0, 0.105, 0, 0.322, 0.01, iron, 24);
    w.drum(0, 0.113, 0, 0.31, 0.008, coffee, 24);
    w.box(0.638, 0.091, 0, 0.656, 0.061, 0.084, ink, 0, 0.092);
    w.box(0.764, 0.113, 0, 0.366, 0.078, 0.109, cedar, 0, 0.091);
    w.addCylinder(0, -0.001, 0, 0.278, 0.278, 0.005, 24, brass);
    const stamp = new Workshop();
    mark(stamp, 0, 0, 0, 1.872);
    w.merge(stamp, 0, -0.008, 0, Math.PI / 2);
  },
  bell(w) {
    wheel(w, 0, 0, 0, 0.084, 0.343, iron);
    w.drum(0, -0.252, 0, 0.189, 0.395, brass, 16, 0.297);
    w.drum(0, -0.48, 0, 0.295, 0.091, copper, 16, 0.393);
    w.addCylinder(0, -0.536, 0, 0.391, 0.397, 0.062, 16, brass);
    w.addCylinder(0, -0.564, 0, 0.363, 0.359, 0.032, 16, ink);
    w.drum(0, -0.61, 0, 0.049, 0.166, iron);
    wheel(w, 0, -0.71, 0, 0.078, 0.128, coffee);
  },
  pliers(w) {
    for (const s of signs) {
      w.beam([0.024, 0, s * 0.021], [0.138, 0, -s * 0.04], 0.043, steel);
      w.beam([0.122, 0, -s * 0.039], [0.338, 0, -s * 0.057], 0.046, red);
    }
    w.drum(0.106, 0.022, 0, 0.032, 0.056, brass);
  },
  pie(w) {
    w.addCylinder(0, 0, 0, 0.299, 0.234, 0.068, 24, steel);
    w.drum(0, 0.034, 0, 0.297, 0.012, chrome, 24);
    w.drum(0, 0.044, 0, 0.254, 0.014, iron, 24);
    w.drum(0, 0.052, 0, 0.233, 0.012, steel, 24);
  },
  hubcap(w) {
    w.addCylinder(0, 0, 0, 0.406, 0.237, 0.085, 24, chrome);
    w.drum(0, 0.046, 0, 0.369, 0.015, iron, 24);
    loop(w, 0, 0.053, 0, 0.405, 0.02, steel, true);
    for (let j = 0; j < 10; j++) {
      const a = (tau * j) / 10;
      w.drum(0.374 * Math.sin(a), 0.057, 0.374 * Math.cos(a), 0.018, 0.018, brass, 6);
    }
  },
  fragile(w) {
    w.box(0, 0, 0, 0.422, 0.454, 0.039, red);
    w.beam([-0.127, 0.127, 0.027], [0, -0.038, 0.027], 0.029, ivory);
    w.beam([0.127, 0.127, 0.027], [0, -0.038, 0.027], 0.029, ivory);
    w.box(0, 0.127, 0.027, 0.258, 0.028, 0.03, ivory);
    w.box(0, -0.091, 0.027, 0.031, 0.126, 0.026, ivory);
    w.box(0, -0.149, 0.027, 0.105, 0.027, 0.027, ivory);
  },
  sandwich(w) {
    w.course(0, 0, 0, 0.24, 0.047, 0.177, 0.04, ivory);
    w.box(0, 0.055, 0, 0.246, 0.034, 0.183, leaf, 0.088);
    w.box(0, 0.08, 0, 0.225, 0.027, 0.181, copper, -0.132);
    w.course(0, 0.092, 0, 0.244, 0.047, 0.18, 0.037, ivory);
    w.box(0.06, 0.07, 0, 0.032, 0.15, 0.19, porcelain);
  },
  axle(w) {
    wheel(w, 0, 0, 0, 0.089, 1.442, steel);
    for (const s of signs) {
      wheel(w, 0, 0, 0.664 * s, 0.145, 0.137, iron);
      wheel(w, 0, 0, 0.764 * s, 0.132, 0.069, brass);
    }
    for (const z of [-0.19, -0.11, 0.241]) wheel(w, 0, 0, z, 0.096, 0.026, chrome);
    const path: [number, number, number][] = [];
    for (let i = 0; i <= 32; i++) {
      const a = i * 0.433,
        r = 0.012 + i * 0.0022;
      path.push([r * Math.cos(a), r * Math.sin(a), 0.801]);
    }
    w.addPipe(path, 0.007, 5, ink);
  },
  slip(w) {
    w.box(0, 0, 0, 0.417, 0.586, 0.01, ivory);
    for (let i = 0; i < 7; i++) w.box(0.039, 0.207 - 0.043 * i, 0.006, 0.241 - 0.011 * i, 0.009, 0.004, cedar);
    w.box(-0.129, 0.132, 0.006, 0.048, 0.147, 0.004, blue);
    loop(w, 0.01, -0.066, 0.01, 0.147, 0.009, copper, false, 5.99);
    loop(w, 0.01, -0.066, 0.009, 0.156, 0.004, cedar, false, 5.31);
    for (let i = 0; i < 3; i++)
      wheel(w, 0.083 + i * 0.029, -0.183 - 0.017 * i, 0.012, 0.006 + i * 0.002, 0.009, coffee, 7);
  },
  key(w) {
    loop(w, 0, 0.094, 0, 0.046, 0.011, brass);
    w.box(0, -0.028, 0, 0.021, 0.177, 0.022, brass);
    for (const y of [-0.064, -0.101]) w.box(0.021, y, 0, 0.046, 0.016, 0.021, brass);
    w.box(-0.041, 0.054, 0.012, 0.062, 0.065, 0.018, copper);
    w.box(-0.041, 0.082, 0.013, 0.048, 0.048, 0.018, copper, 0, 0.785);
    w.box(-0.041, 0.038, 0.029, 0.018, 0.024, 0.011, ink);
  },
  camera(w) {
    w.box(0, 0, 0, 0.35, 0.23, 0.172, steel);
    w.box(0.064, 0.13, 0, 0.09, 0.055, 0.125, iron);
    wheel(w, 0, 0, 0.12, 0.1, 0.123, ink);
    wheel(w, 0, 0, 0.184, 0.081, 0.021, chrome);
    wheel(w, 0, 0, 0.202, 0.067, 0.019, glass);
    wheel(w, 0.028, 0.023, 0.213, 0.018, 0.01, light);
  },
  spider(w) {
    w.course(0, 0.103, 0, 0.489, 0.294, 0.381, 0.049, orange);
    for (let i = -1; i <= 1; i++) {
      wheel(w, i * 0.129, 0.263, 0.198, 0.061, 0.039, iron);
      wheel(w, i * 0.129, 0.263, 0.226, 0.038, 0.029, cyan);
      for (const s of signs) {
        w.beam([0.194 * s, 0.192, 0.103 * i], [0.331 * s, 0.263, 0.166 * i], 0.052, porcelain);
        w.beam([0.331 * s, 0.263, 0.166 * i], [0.394 * s, 0.012, 0.234 * i], 0.047, steel);
      }
    }
  },
  mold(w) {
    for (let i = -7; i <= 7; i++) {
      const a = i * 0.149;
      const strip = new Workshop();
      strip.course(0, 0, 0, 1.171, 1.418, 0.569, 0.097, copper);
      for (const y of [0.107, 1.29]) strip.box(0, y, 0.263, 1.177, 0.137, 0.172, orange);
      mark(strip, 0, 0.704, 0.296, 2.58);
      w.merge(strip, 7.64 * Math.sin(a), 0, 7.64 * (Math.cos(a) - 1), 0, a);
    }
  },
  cameraSign(w) {
    w.box(0, 0, 0, 1.48, 0.908, 0.086, iron);
    w.box(0, 0, 0.045, 1.367, 0.786, 0.021, orange);
    w.beam([-0.518, -0.193, 0.068], [0.104, 0.201, 0.068], 0.062, ivory);
    w.beam([0.104, 0.201, 0.068], [0.512, -0.191, 0.068], 0.063, ivory);
    wheel(w, -0.316, 0.179, 0.066, 0.103, 0.021, ivory);
    wheel(w, 0.592, 0.304, 0.07, 0.044, 0.046, brass, 6);
  },
  jaw(w) {
    w.course(0, -0.4, 0, 3.159, 0.4, 3.124, 0.67, concrete);
    for (const s of signs)
      for (let i = -2; i <= 2; i++) w.drum(1.303 * s, 0.184, 0.482 * i, 0.039, 0.512, porcelain, 6, 0.143);
    for (let i = -2; i <= 2; i++) w.drum(0.452 * i, 0.174, 1.294, 0.02, 0.424, porcelain, 6, 0.126);
  },
  coin(w) {
    wheel(w, 0, 0, 0, 0.129, 0.023, copper, 20);
    wheel(w, 0, 0, 0.012, 0.106, 0.016, brass, 20);
    for (let i = 0; i < 5; i++)
      wheel(w, 0.064 * Math.cos((i * tau) / 5), 0.064 * Math.sin((i * tau) / 5), 0.02, 0.024, 0.007, coffee, 8);
  },
  paper(w) {
    w.box(0, 0, 0, 0.462, 0.574, 0.011, ivory);
    for (let i = -2; i <= 2; i++) w.box(0.014, 0.098 + 0.049 * i, 0.007, 0.31 - 0.02 * i, 0.011, 0.005, iron);
    for (const s of signs) w.box(0.145 * s, -0.168, 0.008, 0.083, 0.052, 0.007, s === 1 ? red : teal);
  },
  pen(w) {
    w.drum(0, 0.073, 0, 0.019, 0.135, gold, 6);
    w.drum(0, 0.004, 0, 0.019, 0.027, cedar, 6, 0.0017);
    w.drum(0, 0.149, 0, 0.021, 0.017, iron);
    w.drum(0, 0.165, 0, 0.016, 0.017, red);
  },
  sack(w) {
    w.drum(0, 0.17, 0, 0.421, 0.34, cedar, 12, 0.292, 0.85);
    w.drum(0, 0.461, 0, 0.109, 0.266, cedar, 12, 0.424, 0.85);
    w.drum(0, 0.611, 0, 0.13, 0.052, ivory, 9);
    w.drum(0, 0.686, 0, 0.187, 0.125, cedar, 9, 0.091);
    w.drum(0, 0.75, 0, 0.148, 0.019, loam, 9);
    for (let j = -2; j <= 2; j++)
      w.beam([j * 0.116, 0.433, 0.27 - 0.028 * j * j], [j * 0.024, 0.589, 0.089], 0.019, coffee);
  },
  tray(w) {
    w.box(0, 0.026, 0, 1.3, 0.054, 0.732, chrome);
    for (const s of signs) {
      w.box(s * 0.647, 0.068, 0, 0.04, 0.098, 0.79, steel);
      w.box(0, 0.067, s * 0.366, 1.306, 0.099, 0.04, steel);
      w.box(0.705 * s, 0.102, 0, 0.13, 0.04, 0.328, brass);
    }
    w.box(0, 0.071, 0, 1.25, 0.045, 0.69, loam);
    for (let i = 0; i < 68; i++)
      w.drum(
        0.573 * Math.sin(i * 8.9),
        0.091,
        0.291 * Math.cos(i * 1.946),
        0.034,
        0.014,
        i % 4 ? loam : coffee,
        5,
        0.048
      );
  },
  potato(w) {
    w.drum(0, 0, 0, 0.06, 0.069, brass, 8, 0.077, 1.25);
    w.drum(0, 0.048, 0, 0.043, 0.035, brass, 8, 0.063, 1.24);
    w.drum(-0.01, 0.065, 0.015, 0.012, 0.011, cedar, 6);
    w.drum(0.026, 0.047, 0.021, 0.014, 0.074, leaf, 6, 0.008);
  },
  stone(w) {
    w.drum(0, 0.011, 0, 0.047, 0.059, porcelain, 7, 0.071);
    w.beam([-0.04, 0.041, -0.016], [0.024, 0.041, 0.033], 0.009, red);
    w.beam([0.024, 0.041, 0.032], [0.04, 0.013, 0.041], 0.009, red);
  },
  can(w) {
    w.drum(0, 0, 0, 0.191, 0.347, teal, 12, 0.217);
    w.drum(0, 0.178, 0, 0.159, 0.019, shade);
    loop(w, 0, 0.19, 0, 0.168, 0.019, brass);
    w.beam([0, -0.111, 0.152], [0, 0.197, 0.571], 0.068, steel);
    wheel(w, 0, 0.2, 0.574, 0.077, 0.061, brass);
  },
  ring: (w) => loop(w, 0, 0, 0, 0.5, 0.026, red, true),
  hawser: (w) => loop(w, 0, 0, 0, 0.618, 0.047, coffee),
  steering(w) {
    loop(w, 0, 0, 0, 0.384, 0.041, ink);
    for (let i = 0; i < 3; i++)
      w.beam([0, 0, 0], [0.36 * Math.sin((tau * i) / 3), 0.36 * Math.cos((tau * i) / 3), 0], 0.042, steel);
    wheel(w, 0, 0, 0, 0.104, 0.121, copper);
  },
  gear(w) {
    wheel(w, 0, 0, 0, 0.149, 0.062, copper, 16);
    wheel(w, 0, 0, 0.05, 0.085, 0.05, brass);
    for (let j = 0; j < 12; j++) {
      const a = (tau * j) / 12;
      w.box(0.15 * Math.cos(a), 0.15 * Math.sin(a), 0, 0.065, 0.029, 0.043, brass, 0, a);
    }
  },
  radio(w) {
    w.box(0, 0.146, 0, 0.339, 0.281, 0.139, iron);
    for (let i = -2; i <= 2; i++) w.box(0.027, 0.118 + i * 0.027, 0.076, 0.18, 0.014, 0.015, ink);
    wheel(w, -0.113, 0.213, 0.083, 0.033, 0.02, amber);
    w.box(-0.124, 0.346, 0, 0.017, 0.281, 0.015, steel, 0, 0.176);
  },
  spool(w) {
    for (let i = 0; i < 16; i++) {
      const a = (tau * i) / 16;
      w.box(0.187 * Math.cos(a), 0.187 * Math.sin(a), 0, 0.034, 0.079, 1.542, i % 3 ? ivory : porcelain, 0, a);
    }
    for (let i = 0; i < 3; i++) w.box(0.182, 0.063, 0.462 - i * 0.317, 0.019, 0.063, 0.173, cedar, 0, 0.342);
  },
  slab(w) {
    w.course(0, -0.732, 0, 4.749, 0.673, 4.635, 0.183, coffee);
    w.course(0, -0.143, 0, 4.876, 0.157, 4.706, 0.223, concrete);
    for (const s of signs)
      for (const a of signs) {
        const h = 2.5 + s * 0.48 + a * 0.842;
        w.course(s * 1.155, 0, a * 1.158, 1.789, h, 1.781, 0.11, s === 1 ? steel : teal);
        for (let j = 0.423; j < h; j += 0.534) w.box(s * 1.155, j, a * 1.158, 1.806, 0.162, 1.809, amber);
      }
  },
  hook(w) {
    w.addPipe(
      [
        [0, 0.445, 0],
        [0, 0.102, 0],
        [-0.101, 0, 0],
        [-0.104, -0.147, 0],
        [0, -0.241, 0],
        [0.131, -0.206, 0],
        [0.158, -0.121, 0],
      ],
      0.046,
      7,
      gold
    );
    wheel(w, 0, 0.273, 0, 0.122, 0.143, iron);
  },
  ash: (w) => w.drum(0, 0, 0, 0.158, 0.198, paint([0.391, 0.548, 0.61]), 7, 0.116),
  dirt: (w) => w.drum(0, 0, 0, 0.051, 0.073, loam, 6, 0.069),
  chalk: (w) => w.drum(0, 0, 0, 0.047, 0.079, ivory, 6, 0.067),
  drop: (w) => w.drum(0, 0, 0, 0.022, 0.071, mint, 6, 0.044),
  dirtPatch: (w) => w.drum(0, 0, 0, 0.43, 0.093, loam, 14, 0.41),
  pavement(w) {
    w.box(0, 0, 0, 37, 0.063, 10.701, iron);
    for (const s of signs) {
      w.box(0, 0.043, 4.966 * s, 36, 0.018, 0.127, ivory);
      w.box(0, 0.043, 4.664 * s, 36, 0.018, 0.073, gold);
    }
    for (let j = -4; j <= 4; j++) w.box(j * 4, 0.044, 0, 1.97, 0.021, 0.114, gold);
  },
  table(w) {
    w.box(0, 0.923, 0, 3.492, 0.107, 1.383, shade);
    for (let i = -2; i <= 2; i++) w.box(0, 0.983, i * 0.266, 3.527, 0.035, 0.261, cedar);
    w.box(0, 0.906, 0.684, 3.449, 0.052, 0.057, brass);
    for (const s of signs) for (const a of signs) w.box(1.433 * s, 0.45, a * 0.512, 0.129, 0.916, 0.124, iron);
  },
};

export function rustbornModels(models: ModelMap) {
  cast(models);
  for (const [key, make] of Object.entries(props)) install(models, 'rbFilm_' + key, make);
}
