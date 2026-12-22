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
  type Paint,
} from '../../environment/workshop.js';
import type { ModelMap } from '../../models.js';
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

type Point = [number, number, number];
type Section = [radius: number, height: number, finish: Paint];

// Trace an outside profile from foot to lip, then return down the inside.
// The rolled edge and basin share a surface, with no hidden stacked caps.
function turned(w: Workshop, n: number, sections: Section[], aspect = 1) {
  for (let j = 1; j < sections.length; j++) {
    const [r0, h0] = sections[j - 1],
      [r1, h1, m] = sections[j];
    const point = (i: number, r: number, y: number): Point => [
      r * Math.cos((tau * i) / n),
      y,
      aspect * r * Math.sin((tau * i) / n),
    ];
    for (let i = 0; i < n; i++) {
      const a = point(i, r0, h0),
        b = point(i, r1, h1),
        c = point(i + 1, r1, h1),
        d = point(i + 1, r0, h0);
      if (r0 === 0) w.addTriangle(a, b, c, null, null, null, m);
      else if (r1 === 0) w.addTriangle(a, b, d, null, null, null, m);
      else w.addQuad(a, b, c, d, m);
    }
  }
}
function curtain(w: Workshop, s: number) {
  // The checks follow the folds down to a gathered brass sash. Keep the
  // reverse face for the gust that blows the fabric through the window.
  const pleat = (i: number, j: number): Point => {
    const t = j / 10,
      width = 0.61 + 0.617 * Math.abs(t - 0.35);
    return [
      s * ((i - 3) * 0.112 * width + 0.322 * (0.924 - width)),
      1.128 * t + (j === 0 ? 0.014 * (i % 2) : 0),
      0.055 * (i % 2) * width + 0.016 * Math.sin(t * 4.86),
    ];
  };
  for (let j = 0; j < 10; j++)
    for (let i = 0; i < 6; i++) {
      const a = pleat(i, j),
        b = pleat(i + 1, j),
        c = pleat(i + 1, j + 1),
        d = pleat(i, j + 1);
      const cloth = j % 2 ? (i % 2 ? ivory : orange) : i % 2 ? orange : red;
      w.addQuad(a, b, c, d, cloth);
      w.addQuad(d, c, b, a, cloth);
    }
  w.addBeveledBox(0.092 * s, 0.397, 0.064, 0.447, 0.067, 0.043, 0.008, brass);
  wheel(w, 0.018 * s, 0.396, 0.092, 0.041, 0.018, copper, 8);
  w.beam([0.029 * s, 0.391, 0.093], [-0.04 * s, 0.239, 0.077], 0.019, gold);
  w.drum(-0.041 * s, 0.22, 0.079, 0.018, 0.067, brass, 5, 0.043);
}
function drapes(w: Workshop, x: number, y: number, z: number, half: number) {
  for (const s of signs) {
    const pleat = new Workshop();
    curtain(pleat, s);
    w.merge(pleat, x + s * half, y, z);
  }
  w.box(x, y + 1.15, z, half * 2 + 0.67, 0.072, 0.072, brass);
}
// A bent aerial and twin glass eyes distinguish Scrapjack from the crew.
function cast(models: ModelMap) {
  install(models, 'rbFilm_jack_workerHead', (w) => {
    w.course(0, -0.176, 0, 0.846, 0.513, 0.645, 0.081, red);
    w.course(0, 0.299, -0.009, 0.884, 0.068, 0.644, 0.079, coffee);
    w.course(0, 0.337, 0, 0.781, 0.041, 0.584, 0.078, orange);
    w.box(0, 0.089, 0.334, 0.777, 0.39, 0.058, ink);
    for (const d of signs) {
      const x = d * 0.183;
      wheel(w, x, 0.091, 0.376, 0.158, 0.083, copper, 18);
      wheel(w, x, 0.091, 0.421, 0.144, 0.035, steel, 18);
      wheel(w, x, 0.091, 0.448, 0.128, 0.026, ink, 18);
      wheel(w, x, 0.091, 0.464, 0.106, 0.023, cyan, 18);
      wheel(w, x - 0.028, 0.124, 0.477, 0.024, 0.009, light);
      w.addCylinder(0.443 * d, 0.08, -0.022, 0.166, 0.166, 0.091, 14, { ...iron, axis: 'x' });
      w.addCylinder(0.492 * d, 0.08, -0.022, 0.112, 0.112, 0.047, 14, { ...brass, axis: 'x' });
      for (let i = -1; i <= 1; i++) w.box(d * 0.368, 0.089 + i * 0.131, 0.371, 0.032, 0.029, 0.023, brass);
    }
    w.box(0, -0.133, 0.343, 0.514, 0.091, 0.046, steel);
    for (let i = -4; i <= 4; i++) w.box(0.051 * i, -0.131, 0.371, 0.024, 0.057, 0.019, ink);
    w.drum(0.296, 0.389, -0.207, 0.055, 0.057, brass);
    w.beam([0.298, 0.39, -0.207], [0.394, 0.721, -0.171], 0.029, iron);
    w.beam([0.394, 0.721, -0.171], [0.572, 0.738, -0.149], 0.034, iron);
    wheel(w, 0.576, 0.743, -0.149, 0.046, 0.056, amber, 10);
  });
  install(models, 'rbFilm_jack_body', (w) => {
    w.course(0, 1.016, 0, 0.959, 0.219, 0.796, 0.086, iron);
    for (let i = 0; i < 4; i++) w.drum(0, 1.261 + 0.072 * i, 0, 0.367, 0.066, i % 2 ? ink : steel, 12);
    w.course(0, 1.502, 0, 1.23, 0.768, 0.944, 0.13, red);
    w.drum(0, 2.306, 0, 0.243, 0.177, steel);
    for (const d of signs) {
      w.box(0.378 * d, 1.887, 0.485, 0.1, 0.693, 0.081, gold, 0, 0.163 * d);
      w.box(0.347 * d, 1.806, 0.537, 0.136, 0.121, 0.04, brass);
      wheel(w, 0.348 * d, 1.801, 0.561, 0.034, 0.026, iron, 6);
      w.addPipe(
        [
          [d * 0.303, 1.184, 0.211],
          [d * 0.494, 1.362, 0.296],
          [d * 0.507, 1.66, 0.34],
        ],
        0.044,
        8,
        brass
      );
      w.box(d * 0.423, 1.167, 0.243, 0.191, 0.251, 0.33, coffee);
      w.box(d * 0.424, 1.183, 0.41, 0.162, 0.076, 0.048, copper);
    }
    w.box(0, 1.275, 0.492, 0.853, 0.817, 0.071, gold);
    w.box(0, 1.387, 0.534, 0.694, 0.31, 0.042, cedar);
    for (let i = -1; i <= 1; i++) {
      w.box(i * 0.186, 1.472, 0.557, 0.123, 0.249, 0.062, coffee);
      w.box(i * 0.186, 1.555, 0.579, 0.078, 0.187, 0.055, i === 1 ? brass : steel);
    }
    w.box(0, 1.331, 0.587, 0.632, 0.035, 0.047, brass);
    w.box(0, 1.807, -0.542, 0.817, 0.674, 0.253, iron);
    for (let j = -2; j <= 2; j++) {
      w.box(j * 0.127, 2, 0.498, 0.073, 0.253, 0.07, ink);
      w.box(j * 0.132, 1.805, -0.68, 0.059, 0.491, 0.068, steel);
    }
  });
  // Keep Coil's exact head, scarf and eyes. These additional lens
  // rims, knurling and screw heads follow its neck pivot.
  install(models, 'rbFilm_coilGoggles', (w) => {
    for (const d of signs) {
      const x = d * 0.132;
      wheel(w, x, 0.336, 0.366, 0.088, 0.017, glass, 18);
      loop(w, x, 0.336, 0.371, 0.105, 0.015, brass);
      wheel(w, x - 0.024, 0.362, 0.377, 0.022, 0.006, light);
      wheel(w, x + 0.014, 0.342, 0.377, 0.008, 0.006, steel);
      wheel(w, 0.202 * d, 0.181, 0.369, 0.016, 0.011, steel, 8);
      w.box(d * 0.211, 0.042, 0.368, 0.025, 0.019, 0.015, mint);
    }
    w.box(0, 0.337, 0.343, 0.074, 0.031, 0.046, steel);
  });
  install(models, 'rbFilm_coilCap', (w) => {
    w.course(0, -0.155, 0, 0.361, 0.394, 0.512, 0.087, gold);
    w.box(0, 0.239, 0, 0.378, 0.081, 0.535, teal);
    for (const d of signs) wheel(w, d * 0.103, 0.109, 0.261, 0.026, 0.029, steel, 8);
  });
  install(models, 'rbFilm_jack_cowl', (w) => {
    w.course(0, -0.157, 0, 0.519, 0.414, 0.69, 0.082, red);
    w.course(0, 0.256, 0, 0.536, 0.082, 0.699, 0.076, orange);
    for (const d of signs) wheel(w, d * 0.148, 0.139, 0.353, 0.039, 0.029, brass, 8);
  });

  // Civilian shells retain distinct headgear and work lamps. Their
  // articulated boots are the Rustborn engineer's game parts.
  for (const key of ['post', 'tourist', 'miner', 'broker']) {
    const m = key === 'post' ? blue : key === 'tourist' ? leaf : key === 'miner' ? iron : cedar;
    install(models, 'rbFilm_' + key, (w) => {
      w.course(0, 0.684, 0, 0.528, 0.238, 0.404, 0.057, iron);
      w.course(0, 0.838, 0, 0.597, 0.451, 0.469, 0.087, m);
      w.course(0, 1.217, 0, 0.62, 0.119, 0.48, 0.081, steel);
      w.drum(0, 1.344, 0, 0.122, 0.184, ink, 12);
      for (const side of signs) {
        w.box(side * 0.223, 1.047, 0.22, 0.075, 0.399, 0.049, coffee, 0, side * 0.058);
        w.box(side * 0.223, 1.144, 0.254, 0.093, 0.081, 0.036, brass);
        w.box(side * 0.315, 0.861, -0.061, 0.137, 0.23, 0.249, m);
        w.box(side * 0.316, 0.884, 0.075, 0.146, 0.05, 0.045, brass);
        bearing(w, side * 0.287, 1.207, 0.021, 0.099, 0.108);
        w.drum(side * 0.144, 1.089, -0.231, 0.119, 0.459, steel);
      }
      for (let j = -2; j <= 2; j++) w.box(j * 0.059, 1.041, 0.245, 0.03, 0.143, 0.049, ink);
      if (key === 'post') {
        w.box(-0.366, 0.856, -0.116, 0.208, 0.466, 0.54, cedar);
        for (let j = -1; j <= 1; j++) w.box(-0.359, 1.083, 0.125 * j, 0.126, 0.159, 0.094, ivory, 0, 0.147 * j);
      }
    });
    install(models, 'rbFilm_' + key + 'Head', (w) => {
      w.drum(0, 0.143, 0, 0.286, 0.319, key === 'tourist' ? brass : steel, 12, 0.224);
      w.drum(0, -0.015, 0, 0.249, 0.082, ink, 12, 0.204);
      wheel(w, 0, 0.162, 0.211, 0.176, 0.11, iron, 16);
      wheel(w, 0, 0.162, 0.271, 0.156, 0.034, brass, 16);
      wheel(w, 0, 0.162, 0.308, 0.137, 0.052, ink, 16);
      wheel(w, 0, 0.162, 0.342, 0.097, 0.019, key === 'miner' ? mint : amber, 16);
      wheel(w, -0.024, 0.193, 0.355, 0.021, 0.008, light);
      for (const d of signs) {
        bearing(w, d * 0.249, 0.143, -0.051, 0.099, 0.111);
        for (let j = 0; j < 3; j++) w.box(d * 0.157, 0.064 * j + 0.084, 0.233, 0.048, 0.031, 0.064, ink);
      }
      w.drum(0, 0.297, 0.013, 0.354, 0.041, ink, 16, 0.37);
      w.drum(0, 0.393, 0, 0.232, 0.163, m, 16, 0.342);
      w.drum(0, 0.375, 0, 0.311, 0.039, key === 'tourist' ? ivory : brass, 16);
      if (key === 'tourist') {
        for (let i = 0; i < 16; i++) {
          const a = (tau * i) / 16;
          w.box(0.274 * Math.sin(a), 0.425, 0.274 * Math.cos(a), 0.043, 0.103, 0.047, leaf, a);
        }
        w.drum(0, 0.488, 0, 0.183, 0.059, leaf, 14, 0.238);
      }
      if (key === 'miner') {
        wheel(w, 0, 0.398, 0.301, 0.111, 0.143, gold, 12);
        wheel(w, 0, 0.396, 0.381, 0.087, 0.044, light);
        for (const side of signs) wheel(w, side * 0.143, 0.034, 0.212, 0.067, 0.085, iron, 10);
      }
      if (key === 'post') w.box(0, 0.411, 0.291, 0.119, 0.083, 0.038, ivory);
    });
  }
}
// Forearms in contact shots need an independently aimed wrist. The
// glove origin is at the pads, the elbow pistons run down local +Z.
function bearing(w: Workshop, x: number, y: number, z: number, r: number, width: number) {
  w.addCylinder(x, y, z, r, r, width, 14, { ...iron, axis: 'x' });
  for (const d of signs) {
    w.addCylinder(x + d * width * 0.51, y, z, r * 0.71, r * 0.71, 0.018, 12, { ...brass, axis: 'x' });
    w.addCylinder(x + d * width * 0.57, y, z, r * 0.43, r * 0.43, 0.023, 6, { ...steel, axis: 'x' });
  }
}
function armRig(models: ModelMap) {
  install(models, 'rbFilm_socket', (w) => {
    bearing(w, 0, 0, 0, 0.156, 0.263);
    w.addCylinder(0, 0, 0, 0.144, 0.144, 0.167, 12, { ...steel, axis: 'z' });
  });
  install(models, 'rbFilm_link', (w) => {
    wheel(w, 0, 0, 0.513, 0.132, 0.962, steel);
    wheel(w, 0, 0, 0.299, 0.171, 0.437, iron);
    for (const d of signs) {
      wheel(w, d * 0.159, 0, 0.471, 0.044, 0.796, brass, 8);
      wheel(w, d * 0.159, 0, 0.339, 0.06, 0.515, ink, 8);
    }
    for (let j = 0; j < 4; j++) wheel(w, 0, 0, 0.627 + 0.077 * j, 0.155, 0.033, ink);
  });
  for (const [name, finish] of [
    ['teal', teal],
    ['red', red],
    ['gold', brass],
    ['claw', iron],
  ] as const) {
    install(models, 'rbFilm_' + name + 'Sleeve', (w) => {
      w.addCylinder(0, 0, 0.519, 0.186, 0.212, 0.946, 10, { ...finish, axis: 'z' });
      wheel(w, 0, 0, 0.128, 0.24, 0.105, iron);
      wheel(w, 0, 0, 0.212, 0.218, 0.042, chrome);
      wheel(w, 0, 0, 0.855, 0.202, 0.074, brass);
      for (const d of signs) wheel(w, d * 0.147, 0.117, 0.463, 0.034, 0.591, steel, 8);
    });
    install(models, 'rbFilm_' + name + 'Palm', (w) => glove(w, finish, false));
  }
}
function glove(w: Workshop, m: Paint, cuff = true) {
  w.course(0, -0.061, -0.203, 0.254, 0.129, 0.205, 0.044, iron);
  w.course(0, 0.029, -0.217, 0.249, 0.076, 0.179, 0.031, m);
  wheel(w, 0, 0, -0.312, 0.104, 0.076, brass, 12);
  wheel(w, 0, 0, -0.369, 0.096, 0.073, ink);
  for (const d of signs) w.box(d * 0.093, 0.107, -0.214, 0.017, 0.017, 0.122, steel);
  if (cuff) {
    // Macro views crop the operator at the frame edge. The jacket and its
    // corrugated inner line continue well behind the wrist mechanism.
    w.addCylinder(0, 0, -1.904, 0.177, 0.231, 2.202, 12, { ...m, axis: 'z' });
    for (const z of [-0.901, -0.993, -1.472]) wheel(w, 0, 0, z, 0.19, 0.052, z === -0.993 ? brass : iron);
    for (const d of signs) w.beam([d * 0.143, 0.097, -0.854], [d * 0.183, 0.125, -2.988], 0.034, steel);

    w.addCylinder(0, 0, -0.63, 0.133, 0.162, 0.477, 12, { ...m, axis: 'z' });
    for (const z of [-0.422, -0.482, -0.81]) wheel(w, 0, 0, z, 0.158, 0.031, z === -0.482 ? brass : iron);
    for (const d of signs) wheel(w, d * 0.142, 0, -0.647, 0.029, 0.257, steel, 8);
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.083,
      z = 0.016 - 0.009 * Math.abs(i);
    w.beam([x, 0.041, -0.149], [x, 0.067, -0.026], 0.063, m);
    w.beam([x, 0.071, -0.026], [x, -0.022, z], 0.059, steel);
    w.box(x, -0.052, z - 0.018, 0.06, 0.051, 0.057, ink, 0, 0, 0.27);
    for (const [y, q] of [
      [0.035, -0.127],
      [0.057, -0.027],
      [-0.021, z],
    ]) {
      w.addCylinder(x, y, q, 0.034, 0.034, 0.071, 8, { ...iron, axis: 'x' });
      w.addCylinder(x, y, q, 0.016, 0.016, 0.076, 8, { ...brass, axis: 'x' });
    }
  }
  w.beam([-0.101, -0.049, -0.246], [-0.124, -0.123, -0.129], 0.077, m);
  w.beam([-0.121, -0.123, -0.124], [-0.049, -0.122, -0.034], 0.063, brass);
  w.addCylinder(-0.111, -0.122, -0.122, 0.042, 0.042, 0.087, 8, { ...steel, axis: 'x' });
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
    w.course(x, 0.148, -2.006, 1.287, 0.83, 0.05, 0.022, teal);
    w.plate(x, 0.447, -1.979, 1.179, 0.431, shade);
    w.plate(x, 0.447, -1.975, 1.117, 0.367, teal);
    w.plate(x, 0.722, -1.977, 1.219, 0.017, iron);
    for (const d of signs) w.box(x + 0.377 + 0.124 * d, 0.831, -1.969, 0.041, 0.086, 0.061, copper);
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
  for (const d of signs) {
    w.addPipe(
      [
        [d * 0.32, 2.797, -2.261],
        [d * 4.193, 2.797, -2.261],
        [d * 4.62, 2.564, -2.261],
        [d * 4.62, 1.118, -2.261],
      ],
      0.036,
      7,
      copper
    );
    for (let j = 1; j < 4; j++) w.box(d * j * 1.161, 2.773, -2.254, 0.071, 0.187, 0.102, steel);
    w.box(2.18 * d, 2.646, -2.425, 2.415, 0.073, 0.113, light);
  }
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
  for (let j = 0; j < 7; j++) {
    const z = 1.631 - j * 1.425;
    w.box(0, 2.951, z, 4.477, 0.085, 0.094, iron);
    for (const d of signs) w.beam([2.144 * d, 2.521, z], [1.691 * d, 2.962, z], 0.097, copper);
    if (j % 2) w.box(0, 2.884, z, 0.744, 0.042, 0.11, light);
  }
  for (const d of signs) w.plate(0.534 * d, 0.074, -2.727, 0.023, 10.332, brass, true);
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
      w.course(1.416 * s, 0.412, z, 1.282, 0.11, 0.531, 0.076, cedar);
      w.beam([s * 0.825, 0.821, z + 0.572], [s * 0.825, 0.048, z + 0.561], 0.049, steel);
      w.beam([s * 1.976, 0.817, z + 0.572], [s * 1.976, 0.049, z + 0.561], 0.049, steel);
      w.plate(1.416 * s, 0.792, z - 0.182, 1.189, 0.033, cedar);
      w.plate(1.416 * s, 0.872, z + 0.452, 0.714, 0.059, iron, true);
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
  for (let j = 0; j < 24; j++) w.plate(0.114 + 0.049 * j, 1.579, 0.011, 0.009, 0.899, copper);
  for (const y of [0.266, 1.036, 1.919]) {
    w.drum(0.067, y, 0.072, 0.023, 0.153, brass, 7);
    w.plate(0.106, y, 0.088, 0.148, 0.051, iron);
  }
  w.plate(1.187, 0.962, 0.091, 0.125, 0.248, copper);
  wheel(w, 1.187, 0.916, 0.099, 0.017, 0.013, ink, 8);
  w.plate(0.656, 0.131, 0.088, 1.309, 0.107, steel);
  for (let i = 0; i < 8; i++) w.plate(0.095 + i * 0.164, 0.129, 0.092, 0.014, 0.016, iron);
  for (const y of [0.293, 0.77]) w.plate(0.673, y, 0.091, 1.239, 0.014, shade);
  for (let j = 0; j < 16; j++) w.plate(0.676, 1.19 + j * 0.051, 0.016, 1.205, 0.011, copper);
}
function arch(w: Workshop) {
  for (const s of signs) {
    w.box(1.966 * s, 1.413, 0, 2.57, 2.826, 0.183, teal);
    w.box(0.742 * s, 1.121, 0.048, 0.122, 2.242, 0.166, cedar);
    w.box(1.804 * s, 1.012, 0.186, 1.607, 0.114, 0.372, cedar);
    w.box(1.804 * s, 1.061, 0.318, 1.557, 0.052, 0.103, brass);
    for (const y of [0.219, 0.803, 2.576]) w.plate(s * 1.992, y, 0.097, 2.434, 0.031, shade);
    for (const y of [0.192, 0.776, 2.559]) w.plate(s * 1.992, y, 0.099, 2.434, 0.011, blue);
    w.box(1.804 * s, 1.626, 0.107, 1.502, 1.213, 0.064, shade);
    w.box(1.804 * s, 1.636, 0.141, 1.369, 1.046, 0.054, windowLight);
    drapes(w, 1.804 * s, 1.087, 0.183, 0.435);
  }
  w.box(0, 2.45, 0, 1.438, 0.762, 0.204, teal);
  w.box(0, 2.135, 0.051, 1.647, 0.139, 0.176, cedar);
  w.box(0, 2.713, 0.133, 6.514, 0.2, 0.41, ivory);
  w.course(0, 0, 0.387, 1.373, 0.056, 0.703, 0.089, red);
  for (const d of signs) w.plate(0, 0.059, 0.387 + 0.288 * d, 1.184, 0.023, brass, true);
  for (let j = -3; j <= 3; j++) w.plate(0.172 * j, 0.058, 0.383, 0.067, 0.433, coffee, true);
}
function garden(w: Workshop) {
  w.course(0, -0.757, 0, 5.71, 0.688, 4.762, 0.21, coffee);
  w.course(0, -0.094, 0, 5.803, 0.094, 4.84, 0.193, leaf);
  for (const s of signs) {
    w.box(1.007 * s, 1.412, 0, 0.112, 2.829, 0.119, cedar);
    w.beam([1.007 * s, 2.32, 0], [0.719 * s, 2.776, 0], 0.072, brass);
  }
  w.addBeveledBox(0, 2.814, 0, 2.409, 0.156, 0.183, 0.019, cedar);
  for (const d of signs) {
    w.box(0.438 * d, 2.814, 0, 0.126, 0.18, 0.203, iron);
    wheel(w, 0.438 * d, 2.803, 0.111, 0.045, 0.026, brass, 8);
    w.course(d * 1.007, 0, 0, 0.212, 0.34, 0.199, 0.047, iron);
    w.plate(1.007 * d, 0.242, 0.102, 0.089, 0.058, brass);
  }
  for (let i = -6; i <= 6; i++) {
    w.box(i * 0.43, 0.551, -1.846, 0.326, 1.119, 0.091, i === -3 ? blue : ivory, 0, i === -3 ? -0.119 : 0);
    w.box(i * 0.43, 1.083, -1.845, 0.231, 0.231, 0.088, i === -3 ? blue : ivory, 0, 0.785);
    for (const y of [0.34, 0.767]) w.plate(i * 0.43, y, -1.798, 0.029, 0.029, iron);
  }
  for (const y of [0.34, 0.767]) w.box(0, y, -1.924, 5.668, 0.112, 0.082, cedar);
  for (let j = 0; j < 24; j++) {
    const x = 2.433 * Math.sin(j * 1.73),
      z = -1.518 + 0.146 * Math.cos(j);
    w.drum(x, 0.119, z, 0.021, 0.205, leaf, 5, 0.044);
    w.drum(x, 0.242, z, 0.089, 0.087, j % 2 ? ivory : gold, 5, 0.055);
  }
}
function mark(w: Workshop, x: number, y: number, z: number, r: number) {
  wheel(w, x, y + 0.055 * r, z, 0.073 * r, 0.015 * r, ink);
  wheel(w, x, y - 0.101 * r, z, 0.032 * r, 0.014 * r, ink);
  w.box(x, y - 0.02 * r, z, 0.147 * r, 0.153 * r, 0.018 * r, ink);
  w.box(x, y - 0.088 * r, z, 0.222 * r, 0.038 * r, 0.019 * r, ink);
  for (const s of signs) w.box(x + s * 0.073 * r, y - 0.039 * r, z, 0.041 * r, 0.102 * r, 0.012 * r, ink, 0, s * 0.344);
}
function plate(w: Workshop) {
  turned(w, 18, [
    [0.139, 0.002, porcelain],
    [0.17, 0.011, porcelain],
    [0.231, 0.041, ivory],
    [0.232, 0.053, porcelain],
    [0.218, 0.057, teal],
    [0.21, 0.054, ivory],
    [0.157, 0.034, ivory],
    [0, 0.034, porcelain],
  ]);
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
  // Only the removable accessories are specific to the performance.
  // The actual fleet chassis and wheels are supplied by the unit library.
  gingham(w) {
    for (const d of signs) {
      const cloth = new Workshop();
      curtain(cloth, d);
      w.merge(cloth, { pos: [-0.722 + d * 1.563, 1.603, 1.298], scale: 0.684 });
    }
    w.box(-0.722, 2.356, 1.292, 3.704, 0.047, 0.047, brass);
  },
  seats(w) {
    // Cushions face +X under the Technical's open roll cage.
    for (const d of signs) {
      w.course(0.339, 1.133, 0.428 * d, 0.535, 0.117, 0.579, 0.058, cedar);
      w.box(0.093, 1.389, 0.427 * d, 0.052, 0.337, 0.546, coffee);
      for (let j = -1; j <= 1; j++) w.box(0.348, 1.252, 0.428 * d + j * 0.147, 0.464, 0.014, 0.013, brass);
    }
    // The kitchen chair fits over the rear socket, behind the sunshade.
    for (const d of signs) {
      w.box(-1.508, 1.796, 0.279 * d, 0.083, 1.241, 0.065, cedar);
      w.box(-0.794, 1.589, 0.279 * d, 0.073, 0.766, 0.071, cedar);
      w.box(-1.172, 1.438, 0.279 * d, 0.761, 0.059, 0.043, brass);
      for (const x of [-1.506, -0.794]) w.box(x, 1.205, d * 0.279, 0.138, 0.048, 0.129, steel);
    }
    for (let j = -2; j <= 2; j++) w.box(-1.552, 2.196, 0.121 * j, 0.043, 0.46, 0.048, cedar);
    w.box(-1.514, 2.453, 0, 0.112, 0.118, 0.728, cedar);
    w.course(-1.156, 1.952, 0, 0.79, 0.091, 0.749, 0.056, cedar);
    w.box(-1.165, 2.023, 0, 0.728, 0.054, 0.617, coffee);
  },
  surveyRoof(w) {
    // The enclosed district car has the survey office's scanner rack.
    w.course(-0.481, 1.084, 0, 1.924, 0.682, 1.504, 0.141, glass);
    for (const d of signs) {
      w.box(-0.475, 1.215, d * 0.735, 1.848, 0.058, 0.054, blue);
      for (const x of [-1.269, 0.316]) w.box(x, 1.462, 0.755 * d, 0.084, 0.537, 0.045, steel);
    }
    w.course(-0.485, 1.76, 0, 1.966, 0.119, 1.623, 0.146, blue);
    w.mast(-1.186, 1.869, -0.527, 0.837, mint);
    w.course(-0.431, 1.874, 0, 0.567, 0.241, 0.775, 0.072, steel);
    wheel(w, -0.431, 2.022, 0.422, 0.112, 0.119, ink, 14);
    wheel(w, -0.431, 2.022, 0.499, 0.079, 0.037, cyan, 14);
  },
  scrubber(w) {
    for (let j = 0; j < 7; j++)
      loop(w, Math.sin(j * 1.8) * 0.023, 0, j * 0.017, 0.068 + Math.cos(j * 3.721) * 0.019, 0.012, steel);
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
  reflection(w) {
    // Polished inspection panel on the outside rail of the Valkyrie.
    // The little reflection is blocked at the surface by the second cast.
    const panel = paint([0.467, 0.291, 0.093], 0.094, 0, 0.759);
    const slope = 0.174;
    for (let i = -2; i <= 2; i++) {
      const z = -0.023 * i * i;
      w.box(0.342 * i, 0, z, 0.362, 0.638, 0.076, brass, i * slope);
      w.box(0.342 * i, 0, z + 0.04, 0.356, 0.573, 0.022, panel, i * slope);
      for (const d of signs) w.box(0.342 * i, 0.278 * d, z + 0.059, 0.361, 0.017, 0.024, chrome, i * slope);
    }
    for (const d of signs) wheel(w, 0.811 * d, 0, -0.022, 0.061, 0.071, copper, 8);
  },
  wrist(w) {
    w.addCylinder(0, 0, -1.447, 0.151, 0.204, 1.863, 12, { ...iron, axis: 'z' });
    for (const z of [-0.615, -0.731, -0.799]) wheel(w, 0, 0, z, 0.166, 0.038, z === -0.615 ? steel : brass);
    wheel(w, 0, 0, -0.417, 0.141, 0.381, copper, 16);
    for (const z of [-0.538, -0.345, -0.313, -0.277]) wheel(w, 0, 0, z, 0.16, 0.021, iron, 16);
    wheel(w, 0, 0, -0.218, 0.164, 0.086, steel, 14);
    bearing(w, 0, -0.008, -0.166, 0.079, 0.341);
    w.course(0, -0.149, -0.11, 0.329, 0.283, 0.172, 0.041, brass);
    for (let j = -1; j <= 1; j++) {
      const x = 0.108 * j;
      w.course(x, -0.093, -0.017, 0.094, 0.182, 0.132, 0.016, iron);
      w.course(x, -0.064, 0.028, 0.086, 0.147, 0.062, 0.021, brass);
      w.addCylinder(x, 0.081, -0.011, 0.073, 0.073, 0.096, 10, { ...copper, axis: 'x' });
      w.addCylinder(x, 0.081, -0.011, 0.039, 0.039, 0.109, 8, { ...steel, axis: 'x' });
      w.box(x, -0.093, 0.011, 0.083, 0.065, 0.076, steel, 0, 0, -0.322);
      w.box(x, -0.122, -0.043, 0.071, 0.047, 0.117, ink, 0, 0, 0.263);
      w.box(x, 0.107, -0.096, 0.076, 0.026, 0.101, chrome);
    }
    w.beam([-0.151, -0.069, -0.162], [-0.177, -0.11, -0.051], 0.088, copper);
    w.beam([-0.177, -0.11, -0.051], [-0.073, -0.136, 0.026], 0.075, brass);
  },
  receiver(w) {
    // Jointed receiving shoe built into the skimmer rail.
    wheel(w, 0, 0, -0.126, 0.089, 0.302, steel);
    for (const d of signs) {
      w.beam([0, 0, -0.128], [d * 0.245, 0, -0.086], 0.051, brass);
      w.beam([d * 0.245, 0, -0.086], [d * 0.307, -0.038, 0.074], 0.048, chrome);
      w.box(d * 0.314, -0.014, 0.108, 0.036, 0.136, 0.093, ink);
      wheel(w, d * 0.235, 0.016, -0.081, 0.041, 0.084, copper, 8);
    }
  },
  interior,
  aisle,
  door,
  arch,
  garden,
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
    for (const s of signs) {
      w.addPipe(
        [
          [s * 0.438, 0, 0],
          [s * 0.438, -1.922, 0],
          [s * 0.438, -2.27, 0.116],
        ],
        0.019,
        6,
        coffee
      );
      w.beam([s * 0.438, -1.922, 0], [s * 0.438, -2.27, -0.121], 0.029, coffee);
      for (const z of [-0.113, 0.115]) w.drum(s * 0.438, -2.237, z, 0.039, 0.083, brass, 8);
    }
    w.course(0, -2.317, 0, 1.041, 0.088, 0.462, 0.063, cedar);
    for (const d of signs) w.plate(0, -2.225, 0.121 * d, 0.619, 0.011, coffee, true);
    w.plate(0, -2.274, 0.233, 1.006, 0.026, copper);
  },
  locker(w) {
    w.box(0, 1.202, -0.337, 0.931, 2.403, 0.084, shade);
    for (const s of signs) {
      w.box(s * 0.439, 1.211, 0, 0.059, 2.397, 0.774, blue);
      w.box(0, 1.211 + s * 1.122, 0, 0.927, 0.124, 0.779, teal);
      for (let j = 0; j < 4; j++) w.box(s * 0.401, 2.08 + j * 0.06, 0.24, 0.031, 0.026, 0.147, ink);
    }
    w.addBeveledBox(-0.874, 1.219, 0.516, 0.902, 2.378, 0.088, 0.015, { ...blue, rot: [0, 0.345, 0] });
    for (const y of [0.281, 1.207, 2.056]) w.drum(-0.462, y, 0.398, 0.041, 0.183, steel, 8);
    for (let j = 0; j < 4; j++) w.box(-0.856, 1.977 + 0.076 * j, 0.581, 0.585, 0.041, 0.023, ink, 0.345);
    w.plate(0, 0.364, -0.291, 0.361, 0.074, brass);
    for (let j = 0; j < 7; j++) w.plate(0.284, 1.178 + 0.083 * j, -0.288, j % 3 ? 0.062 : 0.109, 0.008, ivory);
    w.box(-0.544, 1.231, 0.474, 0.067, 0.213, 0.119, brass);
  },
  garage(w) {
    w.box(0, 2.312, -4.419, 10.478, 4.628, 0.149, iron);
    for (let j = 0; j < 9; j++) w.box(0, 0.268 + j * 0.502, -4.314, 6.582, 0.462, 0.097, steel);
    w.box(0, 4.779, -4.277, 10.001, 0.337, 0.463, copper);
    for (let j = -3; j <= 3; j++) w.plate(0.811 * j, 3.501, -4.252, 0.75, 0.393, glass);
    w.box(0, 0.224, -4.222, 6.564, 0.107, 0.088, iron);
    for (const d of signs) {
      w.plate(d * 3.391, 1.087, -3.986, 0.191, 1.691, ink);
      for (let j = 0; j < 6; j++) w.box(d * 3.394, 0.399 + 0.237 * j, -3.963, 0.186, 0.108, 0.014, gold, 0, 0.38);
      w.addPipe(
        [
          [4.452 * d, 0.459, -4.183],
          [4.452 * d, 3.673, -4.183],
          [3.681 * d, 4.367, -4.183],
        ],
        0.063,
        7,
        steel
      );
    }
    for (const s of signs) {
      w.box(s * 5.112, 1.649, 0, 0.147, 3.296, 8.766, shade);
      w.box(s * 3.392, 2.288, -4.185, 0.23, 4.578, 0.386, teal);
      for (let j = -2; j <= 2; j++) w.box(s * 4.983, 2.314, j * 1.716, 0.059, 1.317, 1.512, windowLight);
      w.box(s * 4.138, 3.092, -4.278, 0.391, 0.221, 0.194, light);
      w.box(s * 1.021, 0.045, 0, 0.157, 0.061, 7.361, steel);
    }
  },
  chair(w) {
    w.course(0, 0.472, 0, 0.541, 0.071, 0.494, 0.049, cedar);
    w.course(0, 0.541, 0.021, 0.492, 0.041, 0.396, 0.043, copper);
    for (const d of signs) {
      w.beam([0.212 * d, 0.027, -0.181], [0.194 * d, 1.092, -0.251], 0.052, cedar);
      w.beam([0.214 * d, 0.014, 0.193], [0.186 * d, 0.486, 0.145], 0.053, cedar);
      w.box(0.193 * d, 0.294, 0, 0.035, 0.046, 0.398, coffee);
      wheel(w, 0.191 * d, 0.953, -0.19, 0.022, 0.073, brass, 7);
    }
    for (let i = -1; i <= 1; i++) w.beam([i * 0.099, 0.552, -0.201], [i * 0.087, 0.973, -0.239], 0.031, cedar);
    w.addBeveledBox(0, 1.016, -0.239, 0.484, 0.142, 0.071, 0.013, cedar);
    w.plate(0, 1.031, -0.201, 0.306, 0.024, brass);
  },
  parcel(w) {
    w.course(0, 0, 0, 0.661, 0.349, 0.519, 0.038, cedar);
    w.box(0, 0.175, 0, 0.037, 0.362, 0.531, ivory);
    w.box(0, 0.175, 0, 0.675, 0.366, 0.035, ivory);
    w.box(0.142, 0.358, -0.147, 0.191, 0.015, 0.092, porcelain, -0.13);
    for (const d of signs) {
      w.beam([d * 0.291, 0.337, 0.261], [d * 0.114, 0.177, 0.261], 0.013, coffee);
      w.beam([d * 0.291, 0.015, 0.261], [d * 0.114, 0.177, 0.261], 0.013, coffee);
      w.plate(d * 0.191, 0.177, 0.264, 0.202, 0.007, copper);
    }
    w.plate(-0.107, 0.249, 0.263, 0.079, 0.064, red);
    w.plate(-0.109, 0.249, 0.265, 0.031, 0.033, ivory);
    wheel(w, 0, 0.169, 0.269, 0.031, 0.014, coffee, 8);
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
    turned(w, 20, [
      [0.084, 0.003, coffee],
      [0.094, 0.018, iron],
      [0.102, 0.049, red],
      [0.139, 0.16, red],
      [0.142, 0.182, copper],
      [0.137, 0.19, ivory],
      [0.127, 0.19, ivory],
      [0.122, 0.18, porcelain],
      [0, 0.18, coffee],
    ]);
    w.addPipe(
      [
        [0.124, 0.146, 0],
        [0.172, 0.16, 0],
        [0.201, 0.145, 0],
        [0.211, 0.11, 0],
        [0.191, 0.069, 0],
        [0.111, 0.055, 0],
      ],
      0.017,
      7,
      red
    );
    for (let j = 0; j < 9; j++) {
      const a = 0.187 * j + 0.404;
      w.plate(0.114 * Math.cos(a), 0.182, 0.114 * Math.sin(a), 0.008, 0.005, j % 3 ? cedar : copper, true);
    }
    w.plate(-0.047, 0.147, 0.129, 0.037, 0.018, ivory);
    w.plate(0.009, 0.163, 0.14, 0.019, 0.011, copper);
  },
  pan(w) {
    turned(w, 24, [
      [0, 0, brass],
      [0.269, 0, brass],
      [0.28, -0.004, copper],
      [0.297, 0.004, ink],
      [0.313, 0.039, ink],
      [0.352, 0.102, iron],
      [0.35, 0.12, ink],
      [0.334, 0.119, steel],
      [0.278, 0.049, iron],
      [0, 0.049, coffee],
    ]);
    w.addBeveledBox(0.598, 0.108, 0, 0.561, 0.061, 0.073, 0.011, ink);
    w.addBeveledBox(0.759, 0.111, 0, 0.411, 0.093, 0.111, 0.016, cedar);
    for (const x of [0.552, 0.842, 0.924]) w.box(x, 0.109, 0, 0.026, 0.096, 0.119, iron);
    for (const d of signs) w.drum(0.316, 0.097, d * 0.035, 0.017, 0.041, steel, 7);
    for (const j of [0.234, 0.247]) loop(w, 0, -0.003, 0, j, 0.003, copper, true, 5.19);
    const stamp = new Workshop();
    mark(stamp, 0, 0, 0, 1.657);
    w.merge(stamp, 0, -0.006, 0, Math.PI / 2);
  },
  bell(w) {
    wheel(w, 0, 0, 0, 0.084, 0.343, iron);
    turned(w, 20, [
      [0.051, -0.036, iron],
      [0.161, -0.08, copper],
      [0.182, -0.153, brass],
      [0.206, -0.316, brass],
      [0.237, -0.398, gold],
      [0.246, -0.414, copper],
      [0.289, -0.471, brass],
      [0.377, -0.511, gold],
      [0.393, -0.533, copper],
      [0.386, -0.553, brass],
      [0.346, -0.557, gold],
      [0.248, -0.486, coffee],
      [0.157, -0.309, ink],
      [0, -0.148, ink],
    ]);
    for (let j = 0; j < 12; j++) {
      const a = (j * tau) / 12;
      w.box(0.202 * Math.sin(a), -0.266, 0.202 * Math.cos(a), 0.029, 0.089, 0.021, copper, a, 0.29);
    }
    w.drum(0, -0.61, 0, 0.049, 0.166, iron);
    wheel(w, 0, -0.71, 0, 0.078, 0.128, coffee);
  },
  pliers(w) {
    for (const d of signs) {
      w.beam([0.011, 0, d * 0.014], [0.061, 0, d * 0.029], 0.028, chrome);
      w.beam([0.059, 0, d * 0.03], [0.138, 0, -d * 0.04], 0.038, steel);
      for (let j = 0; j < 3; j++) w.box(0.012 + j * 0.009, 0.002, d * 0.011, 0.004, 0.032, 0.007, iron);
      w.addPipe(
        [
          [0.116, 0, -d * 0.023],
          [0.176, 0, -d * 0.067],
          [0.265, 0, -d * 0.083],
          [0.351, 0, -d * 0.069],
        ],
        0.029,
        8,
        red
      );
      w.addCylinder(0.186, 0, -d * 0.068, 0.034, 0.034, 0.024, 8, { ...iron, axis: 'x' });
    }
    w.drum(0.106, 0.022, 0, 0.032, 0.056, brass);
    w.drum(0.106, 0.054, 0, 0.021, 0.011, iron, 6);
    w.box(0.106, 0.062, 0, 0.027, 0.006, 0.006, steel, 0.473);
  },
  pie(w) {
    turned(w, 26, [
      [0, -0.034, steel],
      [0.218, -0.034, steel],
      [0.239, -0.025, iron],
      [0.273, 0.031, steel],
      [0.296, 0.035, chrome],
      [0.303, 0.041, chrome],
      [0.287, 0.047, steel],
      [0.264, 0.041, chrome],
      [0.222, -0.018, steel],
      [0, -0.018, chrome],
    ]);
    for (let j = 0; j < 18; j++) {
      const a = (tau * j) / 18;
      w.beam(
        [0.23 * Math.cos(a), -0.021, 0.23 * Math.sin(a)],
        [0.266 * Math.cos(a), 0.032, 0.266 * Math.sin(a)],
        0.009,
        chrome
      );
    }
  },
  pieWheel(w) {
    // Same fluted tin rotated around X so its symmetry axis aligns with local Z
    // and roll (Rz) spins it smoothly like a rolling wheel along the highway.
    const disc = new Workshop();
    props.pie(disc);
    w.merge(disc, 0, 0, 0, Math.PI / 2);
  },
  hubcap(w) {
    turned(w, 22, [
      [0, -0.042, iron],
      [0.242, -0.042, chrome],
      [0.294, -0.021, steel],
      [0.346, 0.003, iron],
      [0.381, 0.013, chrome],
      [0.412, 0.038, steel],
      [0.407, 0.062, chrome],
      [0.35, 0.062, steel],
      [0.315, 0.036, iron],
    ]);
    for (let j = 0; j < 10; j++) {
      const a = (tau * j) / 10;
      w.drum(0.374 * Math.sin(a), 0.057, 0.374 * Math.cos(a), 0.018, 0.018, brass, 6);
    }
  },
  fragile(w) {
    w.addBeveledBox(0, 0, 0, 0.422, 0.454, 0.039, 0.008, red);
    for (const d of signs) {
      w.plate(0.191 * d, 0, 0.022, 0.009, 0.411, ivory);
      w.plate(0, 0.203 * d, 0.022, 0.389, 0.009, ivory);
    }
    w.beam([-0.127, 0.127, 0.027], [0, -0.038, 0.027], 0.029, ivory);
    w.beam([0.127, 0.127, 0.027], [0, -0.038, 0.027], 0.029, ivory);
    w.box(0, 0.127, 0.027, 0.258, 0.028, 0.03, ivory);
    w.box(0, -0.091, 0.027, 0.031, 0.126, 0.026, ivory);
    w.box(0, -0.149, 0.027, 0.105, 0.027, 0.027, ivory);
  },
  sandwich(w) {
    w.course(0, 0, 0, 0.24, 0.047, 0.177, 0.04, ivory);
    for (let i = -2; i <= 2; i++)
      w.drum(0.044 * i, 0.061, 0.027 * Math.sin(i * 4), 0.063, 0.026, leaf, 6, 0.057, 1.293);
    w.course(0, 0.026, 0, 0.244, 0.021, 0.181, 0.047, cedar);
    w.box(0, 0.08, 0, 0.225, 0.027, 0.181, copper, -0.132);
    w.course(0, 0.092, 0, 0.244, 0.047, 0.18, 0.037, ivory);
    w.course(0, 0.132, 0, 0.249, 0.012, 0.185, 0.041, brass);
    w.box(0.06, 0.071, 0, 0.034, 0.151, 0.19, porcelain);
    for (let i = 0; i < 4; i++) w.plate(-0.09 + i * 0.031, 0.146, 0.03 * Math.cos(i * 7), 0.01, 0.005, ivory, true);
  },
  axle(w) {
    wheel(w, 0, 0, 0, 0.089, 1.442, steel);
    for (const s of signs) {
      wheel(w, 0, 0, 0.664 * s, 0.145, 0.137, iron);
      wheel(w, 0, 0, 0.764 * s, 0.132, 0.069, brass);
    }
    for (const d of signs) {
      wheel(w, 0, 0, d * 0.518, 0.108, 0.162, iron, 16);
      for (let j = 0; j < 8; j++) {
        const a = (tau * j) / 8;
        w.box(0.107 * Math.cos(a), 0.107 * Math.sin(a), d * 0.531, 0.013, 0.026, 0.101, steel, 0, a);
        wheel(w, 0.104 * Math.cos(a), 0.104 * Math.sin(a), d * 0.801, 0.009, 0.011, iron, 6);
      }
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
    w.plate(0, 0.261, 0.007, 0.384, 0.031, teal);
    for (const d of signs) {
      w.plate(d * 0.182, 0, 0.007, 0.006, 0.543, brass);
      for (let j = -4; j <= 4; j++) w.plate(d * 0.195, j * 0.054, 0.007, 0.009, 0.014, coffee);
    }
    w.plate(-0.086, -0.249, 0.007, 0.159, 0.017, ink);
    w.plate(0.105, -0.249, 0.007, 0.106, 0.017, red);
    for (let j = -2; j <= 2; j++) w.plate(-0.131, 0.119 + j * 0.021, 0.011, 0.033, 0.007, ivory);
    for (let i = 0; i < 7; i++) w.box(0.039, 0.207 - 0.043 * i, 0.006, 0.241 - 0.011 * i, 0.009, 0.004, cedar);
    w.box(-0.129, 0.132, 0.006, 0.048, 0.147, 0.004, blue);
    loop(w, 0.01, -0.066, 0.01, 0.147, 0.009, copper, false, 5.99);
    loop(w, 0.01, -0.066, 0.009, 0.156, 0.004, cedar, false, 5.31);
    for (let i = 0; i < 3; i++)
      wheel(w, 0.083 + i * 0.029, -0.183 - 0.017 * i, 0.012, 0.006 + i * 0.002, 0.009, coffee, 7);
  },
  key(w) {
    loop(w, 0, 0.094, 0, 0.046, 0.011, brass);
    w.addBeveledBox(0, -0.028, 0, 0.021, 0.177, 0.022, 0.004, brass);
    w.plate(-0.004, -0.029, 0.012, 0.004, 0.119, copper);
    w.drum(0, 0.017, 0, 0.02, 0.013, chrome, 8);
    wheel(w, -0.041, 0.082, 0.039, 0.008, 0.012, brass, 8);
    for (const y of [-0.064, -0.101]) w.box(0.021, y, 0, 0.046, 0.016, 0.021, brass);
    w.box(-0.041, 0.054, 0.012, 0.062, 0.065, 0.018, copper);
    w.box(-0.041, 0.082, 0.013, 0.048, 0.048, 0.018, copper, 0, 0.785);
    w.box(-0.041, 0.038, 0.029, 0.018, 0.024, 0.011, ink);
  },
  camera(w) {
    w.addBeveledBox(0, 0, 0, 0.35, 0.23, 0.172, 0.021, steel);
    w.box(0, -0.015, 0, 0.351, 0.113, 0.176, coffee);
    w.drum(-0.101, 0.128, 0, 0.044, 0.037, ink);
    w.drum(-0.101, 0.151, 0, 0.034, 0.012, copper);
    w.plate(0.069, 0.126, 0.071, 0.053, 0.032, glass);
    w.plate(0.144, 0.057, 0.089, 0.035, 0.029, amber);
    for (const d of signs) wheel(w, d * 0.145, -0.053, 0.095, 0.012, 0.013, brass, 7);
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
    }
    // Tack keeps four walking legs until the bearing fails at the Yard.
    for (const i of signs) {
      for (const s of signs) {
        w.beam([0.194 * s, 0.192, 0.115 * i], [0.331 * s, 0.263, 0.185 * i], 0.052, porcelain);
        w.beam([0.331 * s, 0.263, 0.185 * i], [0.394 * s, 0.012, 0.255 * i], 0.047, steel);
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
    w.addBeveledBox(0, 0, 0, 1.48, 0.908, 0.086, 0.019, iron);
    for (const d of signs) w.plate(0, 0.364 * d, 0.057, 1.283, 0.018, ivory);
    w.plate(0.231, -0.28, 0.063, 0.687, 0.034, ink);
    w.plate(-0.395, -0.281, 0.064, 0.234, 0.018, coffee);
    w.box(0, 0, 0.045, 1.367, 0.786, 0.021, orange);
    w.beam([-0.518, -0.193, 0.068], [0.104, 0.201, 0.068], 0.062, ivory);
    w.beam([0.104, 0.201, 0.068], [0.512, -0.191, 0.068], 0.063, ivory);
    wheel(w, -0.316, 0.179, 0.066, 0.103, 0.021, ivory);
    wheel(w, 0.592, 0.304, 0.07, 0.044, 0.046, brass, 6);
  },
  coin(w) {
    wheel(w, 0, 0, 0, 0.129, 0.023, copper, 20);
    wheel(w, 0, 0, 0.012, 0.106, 0.016, brass, 20);
    for (let i = 0; i < 5; i++)
      wheel(w, 0.064 * Math.cos((i * tau) / 5), 0.064 * Math.sin((i * tau) / 5), 0.02, 0.024, 0.007, coffee, 8);
  },
  pickle(w) {
    const rind = paint([0.416, 0.583, 0.132]);
    w.addPipe(
      [
        [-0.087, 0.013, 0],
        [-0.049, 0, 0],
        [0.004, -0.007, -0.004],
        [0.053, 0.004, 0],
        [0.081, 0.024, 0],
      ],
      0.044,
      12,
      leaf
    );
    for (let i = -2; i <= 2; i++) wheel(w, i * 0.029, 0.022 * Math.cos(i * 2), 0.038, 0.007, 0.009, rind, 7);
    w.beam([0.063, 0.027, 0.014], [0.109, 0.043, 0.004], 0.011, rind);
  },
  visitor(w) {
    w.course(0, 0.897, 0, 0.448, 0.441, 0.17, 0.073, ink);
    w.drum(0, 1.445, 0, 0.063, 0.332, ink, 10);
    w.course(0, 1.432, 0, 0.316, 0.279, 0.178, 0.042, ink);
    w.drum(0, 1.697, -0.01, 0.143, 0.084, ink, 10, 0.198, 0.61);
    for (const d of signs) w.beam([d * 0.198, 1.248, 0], [d * 0.287, 0.942, 0], 0.113, ink);
  },
  lien(w) {
    loop(w, 0, -0.025, 0, 0.047, 0.008, copper);
    w.addBeveledBox(0, -0.149, 0.019, 0.201, 0.236, 0.026, 0.005, brass);
    w.plate(0, -0.149, 0.033, 0.174, 0.198, ivory);
    wheel(w, 0, -0.066, 0.033, 0.021, 0.014, iron, 10);
    for (let j = 0; j < 4; j++) w.plate(0, -0.102 - 0.016 * j, 0.035, j === 2 ? 0.093 : 0.139, 0.006, coffee);
    for (const d of signs) w.beam([d * 0.011, -0.146, 0.034], [d * 0.031, -0.294, 0.05], 0.022, red);
    wheel(w, 0, -0.218, 0.063, 0.061, 0.021, red, 14);
    wheel(w, 0, -0.218, 0.077, 0.046, 0.012, copper, 14);
    mark(w, 0, -0.218, 0.086, 0.267);
  },
  scaleFace(w) {
    wheel(w, 0, 0, 0, 0.344, 0.233, iron, 24);
    wheel(w, 0, 0, 0.126, 0.318, 0.03, brass, 24);
    wheel(w, 0, 0, 0.142, 0.292, 0.011, ivory, 24);
    for (let j = -9; j <= 9; j++) {
      const a = j * 0.241;
      w.box(
        0.241 * Math.sin(a),
        0.241 * Math.cos(a),
        0.151,
        0.011,
        j % 3 ? 0.029 : 0.061,
        0.004,
        j > 6 ? red : ink,
        0,
        -a
      );
    }
    wheel(w, 0, 0, 0.177, 0.034, 0.035, brass, 10);
    w.plate(0, -0.164, 0.15, 0.176, 0.045, iron);
    w.plate(0, -0.164, 0.154, 0.115, 0.019, mint);
  },
  cluster(w) {
    w.addBeveledBox(0, 0, 0, 1.727, 0.652, 0.422, 0.064, teal);
    w.addBeveledBox(0.018, 0.008, 0.229, 1.508, 0.484, 0.098, 0.019, brass);
    w.addBeveledBox(0.011, 0.007, 0.263, 1.409, 0.392, 0.061, 0.012, ink);
    for (const s of signs) {
      for (const d of signs) wheel(w, s * 0.803, d * 0.219, 0.218, 0.019, 0.015, steel, 7);
      w.box(-0.024, 0.007 + s * 0.163, 0.352, 1.026, 0.04, 0.211, iron);
      w.plate(-0.027, 0.012 + s * 0.171, 0.46, 0.992, 0.008, chrome);
    }
    for (let i = -3; i <= 3; i++) {
      w.box(0.159 * i - 0.011, 0.009, 0.373, 0.011, 0.281, 0.166, iron);
      w.plate(0.159 * i - 0.011, 0.132, 0.46, 0.014, 0.039, brass);
    }
  },
  stove(w) {
    w.course(0, 0, 0, 1.197, 0.09, 0.768, 0.06, teal);
    w.plate(-0.143, 0.092, 0, 0.873, 0.733, ink, true);
    w.drum(-0.144, 0.101, 0, 0.344, 0.019, steel, 20);
    for (let j = 0; j < 10; j++) {
      const a = (j * tau) / 10;
      w.box(-0.144 + 0.332 * Math.sin(a), 0.11, 0.332 * Math.cos(a), 0.026, 0.018, 0.099, iron, a);
    }
    for (const d of signs) {
      w.drum(0.447, 0.108, d * 0.189, 0.079, 0.043, iron, 12);
      w.drum(0.447, 0.137, d * 0.189, 0.068, 0.019, steel, 12);
      w.plate(0.449, 0.149, d * 0.189 - 0.03, 0.012, 0.029, red, true);
    }
  },
  paper(w) {
    w.box(0, 0, 0, 0.462, 0.574, 0.008, ivory);
    for (const d of signs) {
      w.plate(0.201 * d, 0, 0.005, 0.004, 0.539, copper);
      w.plate(0, 0.254 * d, 0.005, 0.399, 0.006, copper);
      for (let j = -4; j <= 4; j++) w.plate(d * 0.22, j * 0.051, 0.006, 0.013, 0.008, cedar);
    }
    for (let j = 0; j < 6; j++) {
      w.plate(-0.067, 0.143 - j * 0.043, 0.006, 0.218 - 0.057 * (j % 2), 0.008, iron);
      w.plate(0.127, 0.143 - j * 0.043, 0.006, 0.093 - 0.016 * (j % 3), 0.008, steel);
    }
    w.plate(-0.091, 0.214, 0.006, 0.162, 0.021, teal);
    w.plate(0.108, 0.214, 0.006, 0.131, 0.016, copper);
    w.plate(-0.087, -0.171, 0.007, 0.193, 0.006, coffee);
    wheel(w, 0.121, -0.172, 0.009, 0.057, 0.009, red, 14);
    wheel(w, 0.121, -0.172, 0.016, 0.042, 0.009, brass, 14);
    mark(w, 0.121, -0.172, 0.023, 0.229);
    w.addTriangle(
      [-0.229, -0.284, 0.005],
      [-0.155, -0.284, 0.005],
      [-0.229, -0.196, 0.007],
      null,
      null,
      null,
      porcelain
    );
    // Reverse face: June's neat arithmetic on the upper half, leaving room at the bottom.
    w.box(0, 0.224, -0.005, 0.34, 0.018, 0.004, blue);
    for (let j = 0; j < 4; j++) {
      w.box(-0.075, 0.165 - j * 0.044, -0.005, 0.175 - 0.025 * (j % 2), 0.009, 0.004, ink);
      w.box(0.102, 0.165 - j * 0.044, -0.005, 0.088, 0.009, 0.004, coffee);
    }
    w.box(0, 0.004, -0.005, 0.336, 0.008, 0.004, copper);
    w.box(0.082, -0.038, -0.005, 0.132, 0.014, 0.004, teal);
  },
  pen(w) {
    w.drum(0, 0.073, 0, 0.019, 0.135, gold, 6);
    w.drum(0, 0.004, 0, 0.019, 0.027, cedar, 6, 0.0017);
    w.drum(0, 0.149, 0, 0.021, 0.017, iron);
    w.drum(0, -0.009, 0, 0.006, 0.011, ink, 6, 0.001);
    for (const y of [0.142, 0.153]) w.drum(0, y, 0, 0.022, 0.003, chrome);
    w.plate(0, 0.107, 0.019, 0.012, 0.047, coffee);
    w.drum(0, 0.165, 0, 0.016, 0.017, red);
  },
  sack(w) {
    turned(
      w,
      13,
      [
        [0.243, 0, coffee],
        [0.403, 0.082, cedar],
        [0.441, 0.273, cedar],
        [0.421, 0.343, cedar],
        [0.304, 0.487, cedar],
        [0.103, 0.586, cedar],
      ],
      0.84
    );
    w.addPipe(
      [
        [-0.296, 0.045, 0.17],
        [-0.341, 0.18, 0.224],
        [-0.291, 0.36, 0.264],
        [-0.149, 0.503, 0.207],
        [-0.047, 0.581, 0.087],
      ],
      0.011,
      5,
      ivory
    );
    for (let i = 0; i < 7; i++) w.plate(-0.333 + i * 0.013, 0.204 + i * 0.025, 0.243 + i * 0.005, 0.036, 0.007, coffee);
    w.addPipe(
      [
        [0.108, 0.617, 0.027],
        [0.221, 0.651, 0.043],
        [0.179, 0.604, 0.073],
        [0.115, 0.614, 0.061],
        [0.159, 0.533, 0.164],
      ],
      0.016,
      5,
      brass
    );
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
    turned(
      w,
      10,
      [
        [0.029, -0.035, cedar],
        [0.069, -0.02, brass],
        [0.081, 0.013, brass],
        [0.066, 0.046, brass],
        [0.032, 0.069, brass],
        [0, 0.071, cedar],
      ],
      1.22
    );
    for (const d of signs) {
      w.drum(0.038 * d, 0.052, -0.022, 0.009, 0.006, coffee, 6);
      w.beam([0.011, 0.053, 0.008], [0.018 * d, 0.091, 0.017], 0.009, leaf);
      w.addTriangle(
        [0, 0.081, 0.03],
        [d * 0.055, 0.116, 0.022],
        [d * 0.033, 0.081, -0.009],
        null,
        null,
        null,
        leaf,
        [0, 1, 0]
      );
    }
  },
  stone(w) {
    turned(
      w,
      10,
      [
        [0.046, -0.018, steel],
        [0.071, -0.004, porcelain],
        [0.066, 0.013, porcelain],
        [0.041, 0.034, ivory],
        [0, 0.042, porcelain],
      ],
      0.831
    );
    w.addPipe(
      [
        [-0.054, 0.021, -0.013],
        [-0.028, 0.038, -0.009],
        [0.014, 0.043, 0.014],
        [0.039, 0.03, 0.024],
        [0.058, 0.01, 0.024],
      ],
      0.004,
      5,
      red
    );
    w.beam([-0.028, 0.038, -0.009], [-0.019, 0.033, -0.028], 0.004, copper);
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
  radio(w) {
    w.addBeveledBox(0, 0.146, 0, 0.339, 0.281, 0.139, 0.021, iron);
    w.plate(0.024, 0.213, 0.071, 0.165, 0.048, ink);
    for (let j = -2; j <= 2; j++)
      w.plate(0.024 + j * 0.027, 0.211, 0.073, 0.015, 0.017 + j * 0.004, j < 2 ? mint : amber);
    for (const d of signs) w.drum(d * 0.079, 0.297, 0, 0.031, 0.041, d < 0 ? steel : red);
    w.addPipe(
      [
        [-0.164, 0.181, 0],
        [-0.195, 0.21, 0],
        [-0.195, 0.312, 0],
        [-0.093, 0.349, 0],
        [0.135, 0.349, 0],
        [0.172, 0.276, 0],
      ],
      0.012,
      6,
      coffee
    );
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
    w.course(0, 0.863, 0, 3.492, 0.11, 1.383, 0.068, shade);
    for (const s of signs) {
      w.box(s * 1.681, 0.954, 0, 0.093, 0.102, 1.351, copper);
      w.box(s * 1.433, 0.277, 0, 0.078, 0.064, 1.079, steel);
      for (const d of signs) w.beam([s * 1.443, 0.537, 0.491 * d], [s * 1.068, 0.866, 0.491 * d], 0.053, brass);
    }
    for (let j = -2; j <= 2; j++) {
      for (let i = 0; i < 6; i++) {
        const x = -1.352 + i * 0.527 + 0.076 * Math.sin(i + j);
        w.plate(
          x,
          1.003,
          j * 0.266 + 0.083 * Math.cos(i + j),
          0.134 + 0.107 * Math.cos(i - j),
          0.006,
          i % 2 ? coffee : copper,
          true
        );
      }
      w.plate(1.449, 1.003, 0.266 * j, 0.026, 0.033, iron, true);
    }
    for (let i = -2; i <= 2; i++) w.box(0, 0.983, i * 0.266, 3.527, 0.035, 0.261, cedar);
    w.box(0, 0.906, 0.684, 3.449, 0.052, 0.057, brass);
    for (const s of signs) for (const a of signs) w.box(1.433 * s, 0.45, a * 0.512, 0.129, 0.916, 0.124, iron);
  },
  runningBoardYellow(w) {
    stepBoard(w, gold, 1);
  },
  runningBoardRed(w) {
    stepBoard(w, red, -1);
  },
  transferPlate(w) {
    w.course(0, 0, 0, 1.06, 0.062, 0.96, 0.04, iron);
    w.plate(0, 0.065, 0, 0.92, 0.82, brass, true);
    w.plate(0, 0.071, 0, 0.72, 0.62, steel, true);
    for (const sx of signs)
      for (const sz of signs) {
        w.box(sx * 0.44, 0.075, sz * 0.39, 0.11, 0.048, 0.11, gold);
        w.plate(sx * 0.31, 0.076, sz * 0.27, 0.06, 0.06, cyan, true);
      }
  },
  windowFrame(w) {
    // Interior galley window surround so foreground curtains anchor cleanly to the rod.
    for (const d of signs) {
      w.box(d * 1.92, 1.56, 0.12, 0.96, 2.24, 0.16, teal);
      w.box(d * 1.44, 1.56, 0.19, 0.11, 1.66, 0.14, cedar);
    }
    w.box(0, 2.46, 0.12, 4.8, 0.56, 0.18, teal);
    w.box(0, 2.2, 0.19, 3.04, 0.11, 0.16, cedar);
    w.box(0, 2.13, 0.24, 2.94, 0.056, 0.056, brass);
    for (const d of signs) wheel(w, d * 1.38, 2.13, 0.24, 0.058, 0.082, copper, 10);
    w.box(0, 0.81, 0.28, 3.3, 0.15, 0.86, teal);
    w.box(0, 0.89, 0.34, 3.06, 0.065, 0.52, cedar);
  },
  curtainRefl(w) {
    // Reflected checked curtains across the Skimmer's polished golden flank.
    const warmRed = paint([0.66, 0.22, 0.08], 0.12, 0, 0.45);
    const warmIvory = paint([0.92, 0.72, 0.36], 0.12, 0, 0.45);
    for (const d of signs) {
      for (let j = 0; j < 5; j++)
        for (let i = 0; i < 3; i++)
          w.plate(d * (0.42 + i * 0.095), -0.18 + j * 0.092, 0, 0.09, 0.088, (i + j) % 2 ? warmIvory : warmRed);
    }
  },
  ticketBell(w) {
    w.plate(0, 0, 0, 0.086, 0.096, ivory, true);
    const stamp = new Workshop();
    mark(stamp, 0, 0, 0, 0.34);
    w.merge(stamp, 0, 0.005, 0, Math.PI / 2);
  },
  hitchRing(w) {
    w.box(0, 0, 0, 0.18, 0.14, 0.18, iron);
    loop(w, 0.11, 0.02, 0, 0.095, 0.028, steel, true);
  },
  chalkStick(w) {
    w.drum(0, 0, 0, 0.015, 0.095, ink, 6);
    w.drum(0, 0.05, 0, 0.017, 0.022, ivory, 6);
  },
};

function stepBoard(w: Workshop, edge: Paint, chassisSide: number) {
  // Mounted steel running board with raised tread ribs and undercarriage brackets.
  w.course(0, 0, 0, 4.16, 0.072, 1.04, 0.024, iron);
  w.box(0, 0.048, -chassisSide * 0.48, 4.18, 0.086, 0.095, edge);
  w.box(0, 0.042, chassisSide * 0.47, 4.16, 0.055, 0.09, steel);
  for (let i = -8; i <= 8; i++) w.box(i * 0.23, 0.056, 0, 0.055, 0.018, 0.82, steel);
  for (const x of [-1.52, 0, 1.52]) {
    w.beam([x, -0.02, chassisSide * 0.28], [x, -0.18, chassisSide * 0.92], 0.075, ink);
    w.box(x, -0.05, 0, 0.14, 0.07, 0.96, ink);
    wheel(w, x, 0.055, -chassisSide * 0.48, 0.024, 0.026, brass, 6);
  }
}

export function rustbornModels(models: ModelMap) {
  cast(models);
  armRig(models);
  for (const [key, make] of Object.entries(props)) install(models, 'rbFilm_' + key, make);
}
