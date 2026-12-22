import { VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import { directorParts } from '../legends.js';
import { aureliaWorks } from '../homes/aurelia.js';
import { aureliaChapterWorks } from '../chapters/aurelia.js';
import { hoop, lathe, shell, sides, turn } from '../../buildings/aurelia/architecture.js';
import {
  Workshop,
  install,
  steel,
  amber,
  light,
  brass,
  cedar,
  leaf,
  soil,
  type Paint,
} from '../../environment/workshop.js';
import type { MaterialDef, ModelMap } from '../../models.js';

const paint = (color: MaterialDef['color'], emissive = 0, factionMask = 0, specHatch = 0.31): MaterialDef => ({
  color,
  emissive,
  factionMask,
  specHatch,
});
const ink = paint([0.064, 0.086, 0.117]),
  navy = paint([0.054, 0.098, 0.178]),
  black = paint([0.019, 0.03, 0.057]),
  ivory = paint([0.93, 0.92, 0.84]),
  gold = paint([0.98, 0.72, 0.29], 0.05, 0, 0.61),
  bronze = paint([0.53, 0.264, 0.092]),
  glass = paint([0.055, 0.25, 0.34], 0.05),
  cyan = paint([0.34, 0.92, 1], 0.91),
  ice = paint([0.38, 0.69, 0.93], 0.37),
  olive = paint([0.27, 0.36, 0.155]),
  scarlet = paint([0.75, 0.102, 0.061]),
  green = paint([0.063, 0.36, 0.24]);
const quarter = turn / 4;
const walnut = paint([0.251, 0.119, 0.062]),
  ochre = paint([0.756, 0.342, 0.136]),
  parchment = paint([0.998, 0.953, 0.816]),
  enamel = paint([0.112, 0.213, 0.284], 0, 0, 0.614);
type Point = [number, number, number];

// The same milled channels recur on the reception counter, public
// instruments and portable tools. Paths are in the local frame of each part.
function tube(w: Workshop, points: Point[], r: number, p: Paint) {
  w.addPipe(points, r, 9, p);
}
function bezel(w: Workshop, x: number, y: number, z: number, r: number, m: MaterialDef) {
  const ring = new Workshop();
  hoop(ring, r, r * 0.106, r * 0.108, m, quarter, 0, 28);
  w.merge(ring, x, y, z);
}

function disc(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint) {
  w.addCylinder(x, y, z, r, r, d, 14, { ...m, axis: 'z' });
}
function hinge(w: Workshop, x: number, y: number, z: number, r: number) {
  w.addCylinder(x, y, z, r, r, 0.063, 10, { ...bronze, axis: 'x' });
  w.addCylinder(x, y, z, r * 0.74, r * 0.74, 0.073, 10, { ...gold, axis: 'x' });
}

// A single oval housing. The seam is a cut through every ring, so June can
// offer exactly the porcelain half we see alongside Orris at the descent.
function half(w: Workshop, side: number, lit: boolean, surface: Paint, chin = true) {
  const point = (i: number, a: number): [number, number, number] => [
    side * (0.003 + 0.195 * Math.sin(i) * Math.sin(a)),
    0.254 * Math.cos(i),
    0.184 * Math.cos(i) * 0.02 + 0.163 * Math.sin(i) * Math.cos(a),
  ];
  for (let j = 0; j < (chin ? 20 : 12); j++) {
    const a = 0.025 + j * 0.1545,
      b = a + 0.1545;
    for (let i = 0; i < 18; i++) {
      const c = (i * Math.PI) / 18,
        d = ((i + 1) * Math.PI) / 18;
      const p = point(a, c),
        q = point(b, c),
        r = point(b, d),
        t = point(a, d);
      w.addQuad(p, q, r, t, i === 12 ? bronze : surface, p);
    }
    w.addQuad(point(a, 0), point(b, 0), point(b, Math.PI), point(a, Math.PI), ink, [-side, 0, 0]);
  }
  hinge(w, side * 0.19, 0, -0.014, 0.061);
  const x = side * 0.087;
  w.box(x, 0.014, 0.143, 0.129, 0.04, 0.024, black, side * 0.39);
  if (lit) w.box(x, 0.014, 0.157, 0.096, 0.016, 0.008, side > 0 ? cyan : amber, side * 0.39);
  for (let i = -3; i < 4; i++) {
    const y = i * 0.057;
    disc(w, 0.015 * side, y, 0.163 * Math.sqrt(1 - (y / 0.254) ** 2), 0.006, 0.009, bronze);
  }
}

function hood(w: Workshop, founder: boolean) {
  const enamel = founder ? ivory : gold;
  lathe(w, 0, 0, 26, [
    [-0.24, 0.109],
    [-0.193, 0.173, bronze],
    [-0.158, 0.181, enamel],
    [-0.043, 0.19, enamel],
    [0.115, 0.18, enamel],
    [0.157, 0.165, enamel],
    [0.19, 0.143, enamel],
    [0.229, 0.073, enamel],
    [0.236, 0.022, gold],
  ]);
  for (const s of sides) hinge(w, s * 0.172, -0.013, 0, 0.047);
  for (const [z, r, m] of [
    [0.107, 0.176, bronze],
    [0.122, 0.167, gold],
    [0.141, 0.153, black],
  ] as const)
    w.addCylinder(0, 0, z, r * 0.87, r, 0.096, 28, { ...m, axis: 'z', aspectX: 0.87, aspectZ: 1.24 });
  w.beam([-0.078, 0.031, 0.194], [-0.066, 0.082, 0.194], 0.008, ice);
  w.beam([-0.071, 0.087, 0.194], [-0.033, 0.134, 0.194], 0.011, steel);
  for (const s of sides)
    for (let i = 0; i < 4; i++) {
      w.beam([0.132 * s, 0.074 - i * 0.043, 0.193], [0.146 * s, 0.064 - i * 0.043, 0.174], 0.008, bronze);
    }
  w.beam([-0.033, 0.134, 0.19], [0.024, 0.138, 0.19], 0.007, steel);
}
function coat(w: Workshop, style: 'director' | 'founder' | 'orris' | 'fen' | 'child' | 'soma') {
  const small = style === 'child',
    business = style === 'orris' || style === 'founder',
    garden = style === 'fen',
    robe = style === 'director' || style === 'founder';
  const cloth = business ? black : garden ? olive : small || style === 'soma' ? ivory : navy;
  if (robe) {
    lathe(w, 0, 0, 24, [
      [0.012, 0.392],
      [0.045, 0.39, gold],
      [0.07, 0.383, black],
      [0.97, 0.194, cloth],
      [1.01, 0.2, bronze],
      [1.04, 0.2, gold],
    ]);
    for (const s of sides) {
      w.beam([0, 0.52, 0.305], [s * 0.23, 0.8, 0.092], 0.017, gold);
      w.beam([0, 0.54, 0.302], [s * 0.01, 0.98, 0.197], 0.012, bronze);
    }
  } else {
    if (!garden)
      for (const s of sides) {
        w.course(s * 0.133, 0.021, 0.048, 0.182, 0.147, 0.305, 0.061, black);
        w.drum(s * 0.133, 0.47, 0, 0.106, 0.77, cloth, 8, 0.082);
        hinge(w, s * 0.207, 0.5, 0, 0.06);
        w.drum(s * 0.133, 0.444, 0, 0.101, 0.051, bronze);
      }
    w.course(0, 0.708, 0, 0.452, 0.315, 0.32, 0.076, cloth);
    w.course(0, 0.94, 0, 0.466, 0.063, 0.327, 0.071, garden ? cedar : bronze);
  }
  shell(
    w,
    0,
    0,
    0.072,
    [
      [0.987, 0.388, 0.291],
      [1.31, 0.51, 0.378, cloth],
      [1.425, 0.616, 0.342, cloth],
      [1.487, 0.437, 0.31, cloth],
      [1.513, 0.264, 0.257, bronze],
    ],
    ink
  );
  w.drum(0, 1.572, 0, 0.086, 0.21, ink);
  w.drum(0, 1.563, 0, 0.118, 0.042, gold);
  if (garden) {
    w.box(0, 1.178, 0.202, 0.33, 0.26, 0.059, leaf);
    w.box(0, 1.286, 0.239, 0.341, 0.038, 0.024, cedar);
    for (const s of sides) {
      w.box(s * 0.157, 1.41, 0.177, 0.067, 0.285, 0.041, leaf, 0, -s * 0.16);
      disc(w, s * 0.139, 1.29, 0.24, 0.026, 0.021, gold);
      w.box(s * 0.226, 0.91, 0, 0.119, 0.243, 0.283, olive);
    }
  } else {
    if (robe || business) {
      w.box(0, 1.346, 0.177, 0.206, 0.216, 0.039, ivory, 0, quarter / 2);
      for (const s of sides) w.beam([s * 0.234, 1.474, 0.184], [0, 1.121, 0.19], 0.027, gold);
      if (style === 'director') {
        disc(w, 0, 1.391, 0.207, 0.085, 0.056, bronze);
        disc(w, 0, 1.391, 0.237, 0.071, 0.022, gold);
        disc(w, 0, 1.391, 0.25, 0.055, 0.011, ink);
        for (let k = -2; k <= 2; k++) w.box(k * 0.016, 1.392, 0.258, 0.006, 0.075, 0.004, brass);
      } else if (style === 'founder') {
        w.drum(0, 1.543, -0.072, 0.466, 0.243, gold, 12, 0.202, 0.56);
        w.drum(0, 1.667, -0.072, 0.471, 0.023, bronze, 12, 0.464, 0.56);
      } else w.box(0.145, 1.277, 0.194, 0.141, 0.04, 0.034, gold);
    }
    for (const s of sides)
      for (let k = 0; k < 3; k++) disc(w, s * 0.099, 0.803 + k * 0.105, 0.167, 0.016, 0.01, bronze);
  }
}
function visor(w: Workshop, inspector: boolean) {
  shell(
    w,
    0,
    0,
    0.076,
    [
      [-0.177, 0.269, 0.244],
      [-0.152, 0.312, 0.306, ink],
      [-0.083, 0.368, 0.346, inspector ? ivory : bronze],
      [0.104, 0.37, 0.357, inspector ? ivory : bronze],
      [0.166, 0.332, 0.302, gold],
    ],
    ink
  );
  for (let j = -2; j <= 2; j++) w.box(j * 0.032, -0.101, 0.171, 0.013, 0.039, 0.016, ink);

  w.box(0, -0.013, 0.179, 0.295, 0.205, 0.039, black);
  for (const s of sides) {
    hinge(w, s * 0.19, 0, 0, 0.077);
    disc(w, 0.07 * s, 0, 0.208, 0.026, 0.021, inspector ? cyan : light);
  }
  if (inspector) {
    w.drum(0, 0.18, 0, 0.253, 0.106, navy, 12, 0.214);
    w.drum(0, 0.239, 0, 0.251, 0.033, ivory);
    w.box(0, 0.126, 0.165, 0.39, 0.03, 0.251, bronze);
    disc(w, 0, 0.186, 0.222, 0.043, 0.038, gold);
  } else {
    w.drum(0, 0.214, -0.034, 0.198, 0.143, gold, 30, 0.427);
    w.drum(0, 0.145, -0.034, 0.427, 0.031, bronze, 30, 0.445);
    for (let i = 0; i < 10; i++) {
      const a = (i * turn) / 10;
      w.beam(
        [0.19 * Math.sin(a), 0.287, -0.034 + 0.19 * Math.cos(a)],
        [0.438 * Math.sin(a), 0.151, -0.034 + 0.438 * Math.cos(a)],
        0.015,
        light
      );
    }
  }
}
function glove(w: Workshop, m: Paint) {
  w.addCylinder(0, 0, -0.019, 0.049, 0.042, 0.053, 16, { ...ink, axis: 'z' });
  w.addCylinder(0, 0, -0.003, 0.049, 0.049, 0.013, 16, { ...gold, axis: 'z' });
  w.course(0, -0.039, 0.029, 0.105, 0.083, 0.111, 0.023, m);
  for (let i = -1; i <= 2; i++) {
    const x = (i - 0.5) * 0.024;
    w.addCylinder(x, 0.002, 0.083, 0.016, 0.016, 0.023, 10, { ...ink, axis: 'x' });
    w.box(x, -0.014, 0.106, 0.019, 0.035, 0.066, m, 0, 0, 0.27);
    w.addCylinder(x, -0.026, 0.137, 0.012, 0.012, 0.021, 10, { ...ink, axis: 'x' });
    w.box(x, -0.035, 0.149, 0.019, 0.027, 0.034, m, 0, 0, 0.41);
    w.addCylinder(x, -0.041, 0.164, 0.011, 0.011, 0.018, 10, { ...bronze, axis: 'x' });
  }
  w.box(-0.061, 0.009, 0.039, 0.037, 0.047, 0.076, m, 0.27);
}
// Unit castings are built along +Z. Their ends retract into the two
// bearings, leaving no square edges where the elbow turns.
function sleeve(w: Workshop, jacket: Paint, forearm: boolean) {
  const r = forearm ? 0.132 : 0.161;
  const band = (z: number, length: number, a: number, b: number, m: Paint) => {
    w.addCylinder(0, 0, z, b * r, a * r, length, 18, { ...m, axis: 'z' });
  };
  band(0.074, 0.142, 0.583, 0.891, ink);
  band(0.158, 0.081, 0.937, 1, bronze);
  band(0.271, 0.156, 1, 0.963, jacket);
  band(0.527, 0.369, 0.963, 0.777, jacket);
  band(0.735, 0.069, 0.789, 0.743, gold);
  band(0.801, 0.065, 0.742, 0.726, ink);
  band(0.885, 0.137, 0.665, 0.643, steel);
  band(0.961, 0.051, 0.654, 0.531, bronze);
  for (const d of sides) w.box(d * r * 0.908, 0, 0.381, 0.018, 0.036, 0.311, bronze, 0, -d * 0.083);
}

function bearing(w: Workshop) {
  lathe(w, 0, 0, 16, [
    [-0.083, 0.017],
    [-0.064, 0.055, navy],
    [-0.031, 0.078, glass],
    [0.031, 0.078, glass],
    [0.064, 0.055, navy],
    [0.083, 0.017, bronze],
  ]);
  w.addCylinder(0, 0, 0, 0.053, 0.053, 0.162, 16, { ...bronze, axis: 'x' });
  for (const d of sides) {
    w.addCylinder(0.081 * d, 0, 0, 0.041, 0.041, 0.011, 16, { ...gold, axis: 'x' });
    w.addCylinder(0.089 * d, 0, 0, 0.023, 0.023, 0.009, 8, { ...ink, axis: 'x' });
  }
}

function pencilArms(w: Workshop) {
  for (const s of sides) {
    w.beam([s * 0.337, 0.674, 0.046], [s * 0.427, 0.384, 0.197], 0.098, navy);
    w.beam([s * 0.427, 0.384, 0.197], [s * 0.197, 0.391, 0.532], 0.102, ivory);
    hinge(w, s * 0.439, 0.388, 0.196, 0.073);
    const g = new Workshop();
    glove(g, gold);
    w.merge(g, s * 0.189, 0.39, 0.537);
  }
  w.beam([0.113, 0.237, 0.63], [0.259, 0.599, 0.572], 0.029, gold);
}

function origami(w: Workshop) {
  for (const s of sides) {
    const wing: [number, number, number] = [s * 0.117, 0.104, -0.036];
    w.addQuad([0, 0, -0.067], [0, 0.005, 0.048], [s * 0.051, 0.032, 0.032], wing, ivory, [0, 1, 0]);
    w.addQuad([0, 0, -0.067], [0, 0.005, 0.048], [s * 0.051, 0.032, 0.032], wing, brass, [0, -1, 0]);
  }
  w.beam([0, 0, 0.031], [0, 0.067, 0.065], 0.021, ivory);
  w.beam([0, 0.067, 0.065], [0, 0.051, 0.096], 0.014, bronze);
  for (const d of sides) {
    tube(
      w,
      [
        [0, 0.003, -0.067],
        [0.117 * d, 0.104, -0.036],
        [0.051 * d, 0.032, 0.032],
      ],
      0.002,
      parchment
    );
    tube(
      w,
      [
        [0.117 * d, 0.104, -0.036],
        [0.018 * d, 0.011, 0.006],
      ],
      0.002,
      bronze
    );
  }
  w.box(0.063, 0.055, -0.005, 0.021, 0.019, 0.027, scarlet, 0, 0.55);
}

// The home and chapter renderers fuse fixtures with their movable props.
// Split only the pieces the performances actually separate. The mesh in the
// shared map library stays intact, including its shader animation metadata.
function fixture(
  w: Workshop,
  recipe: (m: Workshop) => void,
  keep: (x: number, y: number, z: number, moving: boolean, red: number) => boolean,
  scale: number,
  origin: [number, number, number]
) {
  const m = new Workshop();
  recipe(m);
  const { vertices, indices } = m.build();
  const chosen: number[] = [];
  const pieces: number[] = [];
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i] * VERTEX_STRIDE,
      b = indices[i + 1] * VERTEX_STRIDE,
      c = indices[i + 2] * VERTEX_STRIDE;
    const mean = (k: number) => (vertices[a + k] + vertices[b + k] + vertices[c + k]) / 3;
    if (keep(mean(0), mean(1), mean(2), vertices[a + 12] >= 10, vertices[a + 8])) {
      for (const j of [a, b, c]) {
        chosen.push(pieces.length / VERTEX_STRIDE);
        pieces.push(...vertices.subarray(j, j + VERTEX_STRIDE));
        // The shot controls each detached prop directly.
        pieces[pieces.length - VERTEX_STRIDE + 12] %= 10;
      }
    }
  }
  w.merge({ vertices: pieces, indices: chosen }, { scale, pos: origin });
}
function breakfast(x: number, y: number, z: number, moving: boolean, red: number) {
  // The towel touches the jade seat. Include the underside of the
  // towel, while keeping the entire felt cushion on the trolley.
  return !moving && red > 0.44 && Math.abs(x) < 0.93 && y > 1.57 && y < 2.37 && z > -0.796 && z < 1.11;
}
function chair(w: Workshop) {
  fixture(
    w,
    aureliaWorks.gale,
    (x, y, z, moving, r) => y > 0.381 && !moving && !breakfast(x, y, z, moving, r),
    0.285,
    [0, -0.11, 0]
  );
  for (const d of sides) {
    const x = d * 0.379;
    // Welt and rounded ends on the felt arm rolls.
    tube(
      w,
      [
        [x, 0.527, -0.252],
        [x, 0.608, -0.246],
        [x, 0.637, -0.172],
        [x, 0.642, 0.285],
        [x, 0.614, 0.364],
        [x, 0.515, 0.372],
      ],
      0.048,
      green
    );
    tube(
      w,
      [
        [x - d * 0.051, 0.561, -0.224],
        [x - d * 0.051, 0.65, -0.181],
        [x - d * 0.051, 0.652, 0.286],
        [x - d * 0.051, 0.618, 0.381],
      ],
      0.006,
      gold
    );
    disc(w, x, 0.551, 0.376, 0.031, 0.027, bronze);
    for (const z of [-0.23, 0.305]) {
      w.drum(d * 0.326, 0.195, z, 0.037, 0.13, bronze, 14);
      w.addCylinder(d * 0.37, 0.093, z, 0.039, 0.039, 0.047, 16, { ...gold, axis: 'x' });
    }
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.142;
    tube(
      w,
      [
        [x, 0.391, -0.252],
        [x, 0.71, -0.269],
        [x, 0.958, -0.307],
        [x, 1.058, -0.319],
      ],
      0.018,
      green
    );
    for (const y of [0.552, 0.737]) disc(w, x, y, -0.243, 0.014, 0.032, bronze);
  }
  tube(
    w,
    [
      [-0.393, 0.348, -0.308],
      [-0.389, 1.009, -0.388],
      [-0.339, 1.092, -0.414],
      [0, 1.117, -0.42],
      [0.339, 1.092, -0.414],
      [0.389, 1.009, -0.388],
      [0.393, 0.348, -0.308],
    ],
    0.019,
    gold
  );
}
function egg(w: Workshop) {
  fixture(w, aureliaWorks.gale, breakfast, 0.21, [0, -0.332, -0.03]);
  // Rim and raised lip of a bone china saucer, with a thin gold filet.
  lathe(
    w,
    0,
    0,
    32,
    [
      [0.073, 0.132],
      [0.086, 0.164, ivory],
      [0.095, 0.173, parchment],
      [0.098, 0.17, gold],
      [0.098, 0.15, ivory],
      [0.093, 0.138, parchment],
    ],
    false
  );
  for (const d of sides) w.plate(d * 0.18, 0.056, 0, 0.006, 0.373, bronze, true);
}
function pot(w: Workshop, dark: boolean) {
  lathe(
    w,
    0,
    0,
    22,
    [
      [0.004, 0.081],
      [0.011, 0.095, walnut],
      [0.026, 0.095, ochre],
      [0.031, 0.091, walnut],
      [0.126, 0.124, ochre],
      [0.134, 0.129, walnut],
      [0.142, 0.138, bronze],
      [0.158, 0.141, ochre],
      [0.172, 0.137, ochre],
      [0.177, 0.132, bronze],
      [0.177, 0.117, ochre],
      [0.169, 0.113, walnut],
    ],
    false
  );
  w.drum(0, 0.161, 0, 0.117, 0.023, soil, 20);
  for (let j = 0; j < 10; j++) {
    const a = (j * turn) / 10;
    w.drum(0.083 * Math.sin(a), 0.175, 0.083 * Math.cos(a), 0.013, 0.011, j % 3 ? walnut : cedar, 5, 0.021);
  }
  const vein = dark ? glass : cyan;
  tube(
    w,
    [
      [0, 0.17, 0],
      [0.007, 0.211, 0.004],
      [0, 0.267, -0.006],
      [0.008, 0.349, -0.004],
    ],
    0.007,
    vein
  );
  // Swept, double-sided glass leaves. Each half bends about a silver midrib.
  for (const side of sides) {
    const rib: Point[] = [];
    const edge = (a: number, s: number): Point => {
      const bulge = Math.sin(a * Math.PI);
      return [
        side * (0.095 * a + 0.038 * bulge) + s * 0.046 * bulge,
        0.224 + 0.218 * a - 0.013 * bulge,
        0.005 + side * 0.017 * a + (0.018 - 0.023 * Math.abs(s)) * bulge,
      ];
    };
    for (let j = 0; j < 9; j++) {
      const a = j / 8,
        p = edge(a, 0);
      rib.push(p);
      if (j === 8) break;
      for (const d of sides) {
        const b = (j + 1) / 8;
        const rim = edge(b, d),
          base = edge(a, d);
        const tone = dark ? (d < 0 ? glass : navy) : d === side ? ice : enamel;
        for (const k of sides) w.addQuad(p, base, rim, edge(b, 0), tone, [0, 0, k]);
        if (j > 0 && j % 2 === 0) w.beam(p, rim, 0.003, vein);
      }
    }
    tube(w, rib, 0.004, vein);
    const tip = rib[8];
    w.drum(tip[0], tip[1] + 0.003, tip[2], 0.007, 0.014, vein, 7, 0.009);
  }
}

function phone(w: Workshop) {
  // Lacquered receiver with an inset brass spine, grip flutes, enamel
  // ferrules and individually perforated grilles on the two transducers.
  const handle: Point[] = [
    [0, -0.17, 0.053],
    [0, -0.14, 0.006],
    [0, -0.106, -0.013],
    [0, -0.064, -0.019],
    [0, 0.064, -0.019],
    [0, 0.106, -0.013],
    [0, 0.14, 0.006],
    [0, 0.17, 0.053],
  ];
  w.addPipe(handle, 0.031, 18, ink);
  for (const side of sides)
    tube(
      w,
      handle.map(([x, y, z]) => [x + side * 0.029, y, z]),
      0.004,
      brass
    );
  for (let j = -4; j <= 4; j++) w.drum(0, j * 0.018, -0.019, 0.033, 0.004, black, 16);
  for (const d of sides) {
    const y = d * 0.175;
    const ear = new Workshop();
    lathe(ear, 0, 0, 24, [
      [-0.063, 0.008],
      [-0.056, 0.032, bronze],
      [-0.039, 0.054, black],
      [-0.016, 0.061, ink],
      [0.001, 0.062, ink],
      [0.009, 0.064, gold],
      [0.023, 0.068, black],
      [0.032, 0.065, ink],
      [0.037, 0.055, bronze],
      [0.037, 0.049, gold],
      [0.031, 0.045, black],
      [0.031, 0.002, enamel],
    ]);
    w.merge(ear, 0, y, 0.079, quarter);
    for (let i = 0; i < 10; i++) {
      const a = (i * turn) / 10;
      disc(w, 0.031 * Math.sin(a), y + 0.031 * Math.cos(a), 0.112, 0.0048, 0.004, black);
    }
    disc(w, 0, y, 0.113, 0.014, 0.005, bronze);
    disc(w, 0, y, 0.117, 0.008, 0.005, black);
  }
}
// The greenhouse interior is open to the camera.
function dome(w: Workshop) {
  for (let i = -2; i <= 2; i++) {
    const z = i * 3.24;
    for (const s of sides) {
      const x = 4.2 * s;
      w.drum(x, 0.116, z, 0.201, 0.23, navy, 12, 0.263);
      w.drum(x, 1.242, z, 0.124, 2.113, bronze, 14, 0.176);
      for (const y of [0.25, 0.387, 2.03, 2.212, 2.339]) w.drum(x, y, z, y > 1 ? 0.156 : 0.194, 0.044, gold, 16);
      w.beam([x - s * 0.127, 0.468, z], [x - s * 0.113, 1.956, z], 0.028, light);
      const arch: Point[] = [];
      for (let j = 0; j <= 20; j++)
        arch.push([s * 4.018 * Math.cos((quarter * j) / 20), 2.36 + 4.018 * Math.sin((quarter * j) / 20), z]);
      tube(w, arch, 0.047, bronze);
      if (i < 2) {
        w.box(x, 0.391, z + 1.62, 0.236, 0.673, 3.241, navy);
        w.box(x, 0.767, z + 1.62, 0.255, 0.094, 3.241, gold);
        for (let k = 1; k < 4; k++) w.drum(x, 1.619, z + k * 0.81, 0.027, 1.63, brass, 9);
      }
      for (let j = 0; j < 8; j++) {
        const a = ((j + 0.5) * quarter) / 8;
        w.box(4.2 * s * Math.cos(a), 2.36 + 4.2 * Math.sin(a), z, 0.145, 0.841, 0.218, gold, 0, a * s);
        if (i < 2) w.box(4.2 * s * Math.cos(a), 2.36 + 4.2 * Math.sin(a), z + 1.62, 0.079, 0.067, 3.25, navy);
      }
    }
  }
}
function office(w: Workshop) {
  w.box(0, -0.08, 0, 14, 0.159, 12, navy);
  for (let i = -5; i <= 5; i++) w.box(0, 0.003, i, 14, 0.007, 0.013, steel);
  for (const s of sides) {
    w.box(s * 6.72, 2.5, 0, 0.29, 5, 12, black);
    for (let j = -2; j <= 2; j++) {
      w.box(s * 6.56, 2.56, j * 2.2, 0.18, 4.7, 0.075, gold);
      w.box(s * 6.454, 2.68, j * 2.2, 0.06, 1.1, 0.136, light);
    }
  }
  // One hand-painted horizon. A few brush hairs drag past its edges.
  w.box(0, 2.82, -5.7, 14, 0.029, 0.044, parchment);
  for (let i = -1; i <= 1; i++)
    tube(
      w,
      [
        [-6.84, 2.824 + i * 0.016, -5.673],
        [-0.414, 2.821 + i * 0.014, -5.671],
        [1.398, 2.817 + i * 0.018, -5.67],
        [2.841, 2.826 + i * 0.019, -5.674],
        [6.77, 2.813 + i * 0.016, -5.675],
      ],
      0.004,
      ivory
    );
  for (const [x, h] of [
    [1.42, 0.172],
    [1.451, 0.044],
    [-0.916, 0.053],
  ]) {
    w.drum(x, 2.808 - h * 0.5, -5.667, 0.011, h, parchment, 9, 0.004);
    w.drum(x, 2.808 - h, -5.667, 0.004, 0.021, parchment, 9, 0.008);
  }
  for (const d of sides) {
    for (let j = -2; j <= 2; j++) {
      const z = 2.2 * j;
      w.addBeveledBox(6.548 * d, 1.193, z + 0.864, 0.109, 1.821, 1.423, 0.04, enamel);
      for (let k = 0; k < 4; k++) w.box(6.478 * d, 0.623 + k * 0.341, z + 0.864, 0.043, 0.094, 1.169, navy);
    }
    for (let i = -3; i <= 3; i++) w.plate(i * 1.926, 0.009, d * 4.952, 0.017, 1.804, brass, true);
    w.box(6.523 * d, 0.153, 0, 0.267, 0.298, 11.921, bronze);
    w.box(6.491 * d, 0.318, 0, 0.264, 0.037, 11.982, gold);
  }
  w.box(0, 0.661, -5.8, 14, 1.31, 0.238, navy);
  w.box(0, 1.36, -5.7, 14, 0.08, 0.58, gold);
  for (let i = -2; i <= 2; i++) {
    const x = i * 3.2;
    w.drum(x, 3.168, -5.83, 0.101, 3.621, bronze, 16, 0.123);
    for (const y of [1.591, 4.691]) {
      w.drum(x, y, -5.83, 0.132, 0.39, navy, 14);
      for (const d of sides) w.drum(x, y + d * 0.172, -5.83, 0.154, 0.049, gold, 16);
    }
    for (const d of sides) {
      w.box(x, 0.619, -5.8 + d * 0.163, 0.231, 1.216, 0.142, bronze);
      w.box(x, 0.619, -5.8 + d * 0.241, 0.089, 1.157, 0.024, gold);
      w.box(x, 3.148, -5.83 + d * 0.108, 0.041, 2.843, 0.044, gold);
    }
  }
  for (const d of sides)
    for (const y of [0.114, 0.221, 1.176, 1.293, 4.807]) {
      w.box(0, y, -5.8 + d * 0.147, 13.943, 0.046, 0.071, gold);
    }
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 3.2;
    for (const d of sides) {
      w.addBeveledBox(x, 0.697, -5.8 + d * 0.137, 2.84, 0.796, 0.08, 0.025, enamel);
      for (let j = -3; j <= 3; j++) w.box(x + j * 0.368, 0.702, -5.8 + d * 0.184, 0.044, 0.614, 0.032, bronze);
      w.box(x, 0.702, -5.8 + d * 0.202, 0.462, 0.462, 0.077, bronze, 0, 0.785);
      w.box(x, 0.702, -5.8 + d * 0.249, 0.309, 0.309, 0.017, navy, 0, 0.785);
      w.box(x, 0.702, -5.8 + d * 0.263, 0.141, 0.141, 0.017, gold, 0, 0.785);
    }
  }
  w.box(0, 4.94, -5.72, 14, 0.175, 0.331, gold);
}
function desk(w: Workshop) {
  // Chamfered walnut edge, leather writing pad and recessed drawer handles.
  for (const d of sides) {
    const x = 1.153 * d;
    w.course(x, 0, 0, 0.462, 0.067, 1.066, 0.071, bronze);
    w.course(x, 0.067, 0, 0.421, 0.804, 1.021, 0.065, navy);
    for (let j = 0; j < 3; j++) {
      const y = 0.206 + j * 0.261;
      w.addBeveledBox(x, y, 0.512, 0.346, 0.245, 0.054, 0.019, walnut);
      w.addBeveledBox(x, y, 0.542, 0.271, 0.191, 0.031, 0.009, cedar);
      tube(
        w,
        [
          [x - 0.086, y + 0.02, 0.548],
          [x - 0.086, y, 0.59],
          [x + 0.086, y, 0.59],
          [x + 0.086, y + 0.02, 0.548],
        ],
        0.011,
        gold
      );
      disc(w, x, y + 0.045, 0.559, 0.015, 0.014, black);
    }
  }
  shell(
    w,
    0,
    0,
    0.111,
    [
      [0.854, 3.06, 1.127],
      [0.891, 3.158, 1.211, bronze],
      [0.913, 3.203, 1.234, gold],
      [0.965, 3.203, 1.234, walnut],
      [0.982, 3.17, 1.205, bronze],
      [1, 3.158, 1.192, black],
    ],
    ink
  );
  for (const d of sides) {
    w.box(0, 1.002, 0.531 * d, 2.926, 0.004, 0.008, gold);
    w.box(0, 1.002, 0.514 * d, 2.926, 0.004, 0.004, bronze);
    w.box(1.463 * d, 1.002, 0, 0.007, 0.004, 1.064, gold);
    for (const a of sides)
      for (let j = 0; j < 3; j++) w.plate(d * (1.32 - 0.043 * j), 1.003, a * 0.489, 0.032, 0.008, brass, true);
  }
}
function booth(w: Workshop) {
  w.course(0, 0, 0, 1.697, 0.087, 1.624, 0.174, bronze);
  shell(
    w,
    0,
    0,
    0.217,
    [
      [2.394, 1.742, 1.663],
      [2.452, 1.793, 1.714, gold],
      [2.519, 1.752, 1.682, navy],
      [2.61, 1.546, 1.52, enamel],
      [2.644, 1.383, 1.34, bronze],
    ],
    navy
  );
  w.drum(0, 2.367, 0, 0.479, 0.049, light, 20, 0.381);
  w.addBeveledBox(0, 1.231, -0.77, 1.535, 2.382, 0.091, 0.034, ink);
  for (const s of sides)
    for (const d of sides) {
      const x = s * 0.717,
        z = d * 0.681;
      w.drum(x, 1.257, z, 0.051, 2.45, gold, 16);
      for (const y of [0.148, 1.149, 2.263]) {
        w.drum(x, y, z, 0.063, 0.161, navy, 16);
        w.drum(x, y + 0.061, z, 0.069, 0.026, gold, 16);
      }
      tube(
        w,
        [
          [x, 1.871, z],
          [x, 2.011, z],
          [x * 0.927, 2.153, z],
          [x * 0.758, 2.293, z],
          [x * 0.511, 2.361, z],
          [0, 2.369, z],
        ],
        0.023,
        brass
      );
    }
  w.addBeveledBox(0, 1.105, 0.472, 1.438, 0.079, 0.436, 0.028, navy);
  w.box(0, 1.114, 0.691, 1.38, 0.014, 0.018, gold);
  w.addBeveledBox(-0.493, 1.531, 0.593, 0.358, 0.785, 0.142, 0.043, bronze);
  w.addBeveledBox(-0.49, 1.531, 0.669, 0.31, 0.731, 0.045, 0.019, navy);
  w.addBeveledBox(-0.49, 1.737, 0.693, 0.269, 0.182, 0.026, 0.009, black);
  // Milled side coin escutcheon on the cabinet's +X flank so the operator's token clears the housing cleanly.
  w.addBeveledBox(-0.31, 1.587, 0.588, 0.016, 0.148, 0.072, 0.004, gold);
  w.box(-0.301, 1.587, 0.588, 0.006, 0.114, 0.024, black);
  w.box(-0.302, 1.678, 0.588, 0.008, 0.016, 0.036, amber);
  w.plate(-0.495, 1.747, 0.709, 0.167, 0.028, bronze);
  w.plate(-0.495, 1.747, 0.711, 0.142, 0.015, ink);
  w.plate(-0.495, 1.689, 0.709, 0.064, 0.007, amber);
  for (let j = -1; j <= 1; j++)
    for (let k = 0; k < 4; k++) {
      const x = -0.49 + j * 0.079,
        y = 1.239 + k * 0.098;
      disc(w, x, y, 0.698, 0.036, 0.022, bronze);
      disc(w, x, y, 0.711, 0.027, 0.017, k ? ivory : j === 1 ? scarlet : gold);
      if (k) w.plate(x, y, 0.721, 0.01, 0.006, navy);
    }
}
function lectern(w: Workshop, nest: boolean) {
  const assembled = nest ? aureliaChapterWorks.birdHouse : aureliaChapterWorks.lectern;
  // The game rostrum already includes the rescue at the rail. The bird
  // stays hidden until the last approach, then rises from its actual nest.
  fixture(w, assembled, (_x, _y, _z, moving) => !moving, 0.378, [0.162, nest ? -0.73 : -0.058, 0]);
  if (nest) {
    // Gilt rim around the dockers' cut into the old speaker.
    bezel(w, 0, 1.213, 0.145, 0.168, gold);
    for (let i = 0; i < 12; i++) {
      const a = (i * turn) / 12;
      disc(w, 0.158 * Math.sin(a), 1.213 + 0.158 * Math.cos(a), 0.155, 0.005, 0.006, ink);
    }
    disc(w, 0, 1.213, 0.123, 0.161, 0.019, bronze);
    disc(w, 0, 1.213, 0.134, 0.145, 0.018, black);
    for (let j = -3; j <= 3; j++)
      w.box(j * 0.029, 1.104 + 0.003 * j * j, 0.159, 0.065, 0.011, 0.013, brass, j * 0.43, j * 0.27);
  }
}
function gull(w: Workshop) {
  w.drum(0, 0, 0, 0.11, 0.124, ivory, 18, 0.078, 1.21);
  w.drum(0, 0.088, 0, 0.041, 0.069, steel, 18, 0.11);
  w.drum(0, -0.049, -0.074, 0.079, 0.123, steel, 9, 0.059);
  for (let j = -1; j <= 1; j++) w.beam([0.03 * j, 0.088, -0.024], [0.041 * j, 0.111, -0.104], 0.025, ivory);
  for (const s of sides) {
    w.addCylinder(s * 0.086, 0.043, 0.046, 0.032, 0.032, 0.039, 8, { ...black, axis: 'x' });
    disc(w, s * 0.075, 0.047, 0.079, 0.012, 0.014, light);
  }
  w.box(0, 0.006, 0.156, 0.04, 0.029, 0.175, navy, 0, 0, 0.033);
}
function chute(w: Workshop) {
  // A scalloped panel bows between each pair of suspension lines.
  const seam = (a: number, q: number): Point => {
    const t = q * 1.474,
      r = (1.698 + 0.069 * (1 - Math.cos(a * 12))) * Math.cos(t);
    return [r * Math.sin(a), 3.584 + 1.721 * Math.sin(t), r * Math.cos(a)];
  };
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12;
    for (let j = 0; j < 4; j++)
      for (let k = 0; k < 8; k++) {
        const b = a + (turn * j) / 48,
          c = b + turn / 48,
          p = k / 8,
          q = p + 0.125;
        for (const d of sides)
          w.addQuad(seam(b, p), seam(c, p), seam(c, q), seam(b, q), i % 3 ? scarlet : brass, [
            d * Math.sin(b),
            q * d,
            d * Math.cos(b),
          ]);
      }
    tube(
      w,
      Array.from({ length: 9 }, (_, j) => seam(a, j / 8)),
      0.012,
      bronze
    );
    tube(
      w,
      [seam(a, 0), [0.162 + Math.sign(Math.sin(a)) * 0.444, 0.948, Math.sign(Math.cos(a)) * 0.229]],
      0.008,
      ivory
    );
  }
  hoop(w, 0.178, 0.024, 0.021, bronze, 0, 0, 36, 5.291);
}
function beetle(w: Workshop) {
  w.drum(0, 0.228, 0, 0.143, 0.141, black, 8, 0.2, 1.69);
  w.drum(0, 0.311, 0, 0.147, 0.104, navy, 8, 0.19, 1.64);
  w.box(0, 0.285, 0.324, 0.194, 0.071, 0.069, cyan);
  w.drum(0, 0.411, -0.02, 0.162, 0.149, brass, 20, 0.121, 1.39);
  for (let i = -2; i <= 2; i++) {
    const z = i * 0.069;
    tube(
      w,
      [
        [-0.151, 0.349, z],
        [-0.117, 0.491, z - 0.014],
        [0, 0.523, z - 0.033],
        [0.117, 0.491, z - 0.014],
        [0.151, 0.349, z],
      ],
      0.011,
      i % 2 ? bronze : ochre
    );
  }
  for (const s of sides) {
    for (let j = -1; j <= 1; j++) {
      w.beam([s * 0.14, 0.205, j * 0.138], [s * 0.245, 0.253, j * 0.26], 0.033, ink);
      w.beam([s * 0.245, 0.253, j * 0.26], [s * 0.318, 0.016, j * 0.298], 0.029, bronze);
    }
    w.beam([s * 0.069, 0.304, 0.292], [s * 0.092, 0.456, 0.397], 0.012, bronze);
    disc(w, s * 0.092, 0.456, 0.394, 0.021, 0.041, amber);
    w.beam([s * 0.181, 0.208, 0.158], [s * 0.164, 0.49, 0.13], 0.058, black);
  }
}
function photo(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.58, 0.015, 0.358, 0.004, ivory);
  for (let j = 0; j < 12; j++) {
    const x = -0.25 + j * 0.044;
    w.plate(x, 0.014, -0.106, 0.039, 0.064 + 0.025 * Math.cos(j * 2), enamel, true);
    w.plate(x, 0.015, -0.118, 0.021, 0.006, amber, true);
  }
  w.box(0, 0.009, 0, 0.553, 0.008, 0.334, navy);
  w.box(0, 0.016, 0.086, 0.551, 0.008, 0.155, glass);
  for (let k = -7; k <= 7; k++)
    w.box(k * 0.035, 0.023, 0.069 + Math.sin(0.54 * k) * 0.04, 0.054, 0.009, 0.021, light, k * 0.14);
  w.box(-0.06, 0.027, -0.017, 0.201, 0.01, 0.087, green, 0.32);
  for (let i = -2; i <= 2; i++) w.box(-0.064 + i * 0.036, 0.034, -0.032 - i * 0.011, 0.028, 0.006, 0.028, light, 0.32);
  w.drum(0.154, 0.03, -0.073, 0.057, 0.012, brass, 12);
  w.drum(0.154, 0.039, -0.073, 0.042, 0.009, ink, 12);
  for (let j = 0; j < 12; j++) {
    const a = (j * turn) / 12;
    w.drum(0.154 + 0.049 * Math.sin(a), 0.036, -0.073 + 0.049 * Math.cos(a), 0.003, 0.004, navy, 6);
  }
  for (let k = 0; k < 3; k++) w.box(0.154, 0.045, -0.073, 0.093, 0.008, 0.008, brass, (k * turn) / 6);
}
function instrument(w: Workshop, driver: boolean) {
  // Tool axis +Z, so the tip remains pinned while the barrel rotates.
  const tool = new Workshop();
  if (driver) {
    lathe(tool, 0, 0, 18, [
      [-0.139, 0.018],
      [-0.12, 0.047, bronze],
      [-0.103, 0.06, scarlet],
      [-0.087, 0.063, navy],
      [0.066, 0.055, scarlet],
      [0.094, 0.061, scarlet],
      [0.109, 0.052, ink],
      [0.122, 0.032, gold],
    ]);
    for (let i = 0; i < 9; i++) {
      const a = (turn * i) / 9;
      tool.box(0.059 * Math.sin(a), -0.009, 0.059 * Math.cos(a), 0.011, 0.131, 0.009, bronze, a);
    }
  } else {
    lathe(tool, 0, 0, 16, [
      [0.001, 0.002],
      [0.104, 0.018, black],
      [0.197, 0.029, gold],
      [0.253, 0.031, navy],
      [0.336, 0.032, bronze],
      [0.397, 0.03, gold],
      [0.932, 0.029, navy],
      [0.956, 0.031, gold],
      [0.984, 0.03, bronze],
      [0.999, 0.012, gold],
    ]);
    for (let j = 0; j < 4; j++) tool.drum(0, 0.424 + 0.036 * j, 0, 0.031, 0.013, brass, 14);
    tool.beam([0, 0.929, 0.026], [0, 0.694, 0.041], 0.012, gold);
  }
  w.merge(tool, 0, 0, 0, quarter);
}
function coin(w: Workshop) {
  disc(w, 0, 0, 0, 0.068, 0.025, bronze);
  for (const s of sides) {
    bezel(w, 0, 0, 0.013 * s, 0.068, gold);
    disc(w, 0, 0, 0.014 * s, 0.049, 0.007, brass);
    w.box(0, 0, 0.019 * s, 0.046, 0.046, 0.004, bronze, 0, turn / 8);
    w.box(0, 0, 0.022 * s, 0.024, 0.024, 0.003, light, 0, turn / 8);
  }
}
function form(w: Workshop) {
  w.addBeveledBox(0, 0.003, 0, 0.371, 0.006, 0.486, 0.002, parchment);
  for (const d of sides) w.plate(0, 0.0068, d * 0.226, 0.342, 0.002, bronze, true);
  for (let j = 0; j < 6; j++) w.plate(-0.136 + j * 0.009, 0.007, -0.201, 0.007, 0.016, bronze, true);
  w.plate(0.037, 0.007, -0.201, 0.201, 0.008, navy, true);
  for (let i = 0; i < 8; i++) {
    const z = -0.159 + 0.025 * i;
    for (let j = 0; j < 4; j++) {
      w.plate(-0.126 + 0.061 * j, 0.007, z, 0.038 + 0.017 * Math.sin(j * 4 + i * 7), 0.004, steel, true);
    }
    w.plate(0.127, 0.007, z, 0.037, 0.003, navy, true);
    w.plate(0.093, 0.007, z, 0.006, 0.006, bronze, true);
  }
  for (const s of sides) {
    w.box(0.043, 0.007, 0.144 + s * 0.038, 0.227, 0.003, 0.004, ink);
    w.box(0.043 + 0.112 * s, 0.007, 0.144, 0.004, 0.003, 0.076, ink);
  }
  w.drum(-0.12, 0.008, 0.139, 0.038, 0.007, bronze, 14);
  w.drum(-0.12, 0.013, 0.139, 0.031, 0.004, brass, 24);
  w.drum(-0.12, 0.016, 0.139, 0.02, 0.003, bronze, 12);
  w.plate(-0.12, 0.018, 0.139, 0.006, 0.025, parchment, true);
  for (const d of sides) w.box(-0.12 + 0.006 * d, 0.019, 0.135, 0.004, 0.001, 0.014, gold, d * 0.57);
  for (let i = 0; i < 14; i++) {
    const a = (i * turn) / 14;
    w.drum(-0.12 + 0.026 * Math.sin(a), 0.016, 0.139 + 0.026 * Math.cos(a), 0.0014, 0.002, bronze, 6);
  }
}
function stamp(w: Workshop) {
  w.drum(0, 0.005, 0, 0.058, 0.009, scarlet, 14);
  w.drum(0, 0.011, 0, 0.046, 0.005, ivory, 14);
  for (const s of sides) w.box(s * 0.019, 0.016, 0, 0.008, 0.005, 0.048, scarlet);
  w.box(0, 0.017, 0, 0.073, 0.006, 0.008, scarlet);
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12;
    w.drum(Math.sin(a) * 0.052, 0.011, Math.cos(a) * 0.052, 0.002, 0.005, parchment, 7);
  }
}
function satellite(w: Workshop) {
  w.course(0, -0.191, 0, 0.471, 0.393, 0.376, 0.062, ivory);
  disc(w, 0, 0, 0.217, 0.179, 0.212, bronze);
  disc(w, 0, 0, 0.325, 0.151, 0.025, black);
  disc(w, 0, 0, 0.344, 0.108, 0.019, glass);
  bezel(w, 0, 0, 0.334, 0.172, gold);
  bezel(w, 0, 0, 0.346, 0.116, enamel);
  disc(w, 0, 0, 0.351, 0.073, 0.012, navy);
  disc(w, 0, 0, 0.36, 0.031, 0.009, black);
  disc(w, -0.053, 0.046, 0.361, 0.022, 0.019, light);
  w.vent(0, 0.203, 0, 0.258, 0.174);
  for (let i = 0; i < 16; i++) {
    const a = (i * turn) / 16;
    w.box(0.177 * Math.sin(a), 0.177 * Math.cos(a), 0.251, 0.015, 0.018, 0.091, steel, 0, -a);
  }
  for (const s of sides) {
    w.box(s * 0.623, 0, 0, 0.853, 0.454, 0.047, gold);
    for (let j = 0; j < 4; j++) w.box(s * (0.36 + j * 0.187), 0, 0.027, 0.17, 0.395, 0.021, navy);
    for (let j = -2; j <= 2; j++) w.plate(s * 0.636, j * 0.075, 0.039, 0.729, 0.006, enamel);
    w.addCylinder(s * 0.229, 0, 0, 0.056, 0.056, 0.361, 12, { ...bronze, axis: 'z' });
  }
}
function stairs(w: Workshop) {
  for (let i = 0; i < 11; i++) {
    w.box(0, 0.09 + i * 0.18, -i * 0.326, 4.661, 0.182, 0.326, navy);
    w.box(0, 0.176 + i * 0.18, 0.15 - i * 0.326, 4.682, 0.038, 0.044, brass);
  }
  for (const d of sides) {
    const x = d * 2.219;
    tube(
      w,
      [
        [x, 0.567, 0.21],
        [x, 0.706, 0.179],
        [x, 0.749, 0],
        [x, 2.549, -3.26],
        [x, 2.555, -3.48],
      ],
      0.045,
      gold
    );
    for (let j = 0; j < 11; j += 2) {
      w.drum(x, 0.457 + j * 0.18, -j * 0.326, 0.027, 0.56, bronze, 12);
      w.drum(x, 0.711 + j * 0.18, -j * 0.326, 0.041, 0.074, navy, 12);
      w.box(d * 1.921, 0.098 + j * 0.18, 0.168 - j * 0.326, 0.27, 0.041, 0.025, light);
    }
  }
}
function fan(w: Workshop) {
  hoop(w, 1, 0.105, 0.119, bronze, quarter, 0, 36);
  bezel(w, 0, 0, 0.064, 0.987, gold);
  bezel(w, 0, 0, 0.092, 0.296, navy);
  for (let i = 0; i < 8; i++) {
    const a = (turn * i) / 8;
    w.box(0.47 * Math.sin(a), 0.47 * Math.cos(a), 0, 0.076, 0.901, 0.105, brass, 0, -a);
  }
  disc(w, 0, 0, 0, 0.22, 0.203, navy);
  disc(w, 0, 0, 0.108, 0.142, 0.053, light);
}

export function aureliaModels(models: ModelMap) {
  const kits: Record<string, (w: Workshop) => void> = {
    juneHull: (w) => directorParts.chassis(w, false),
    juneHead: directorParts.optics,
    juneUpper: (w) => directorParts.link(w, false),
    juneLower: (w) => directorParts.link(w, true),
    elbow: bearing,
    pencil: pencilArms,
    bird: origami,
    chair,
    egg,
    phone,
    dome,
    office,
    desk,
    booth,
    lectern: (w) => lectern(w, false),
    nest: (w) => lectern(w, true),
    gull,
    chute,
    beetle,
    photo,
    form,
    stamp,
    satellite,
    nib: (w) => instrument(w, false),
    driver: (w) => instrument(w, true),
    coin,
    fork: (w) => {
      w.drum(0, 0.101, 0, 0.012, 0.317, walnut, 12, 0.016);
      w.drum(0, 0.239, 0, 0.022, 0.036, gold, 14);
      w.addBeveledBox(0, 0.273, 0, 0.121, 0.024, 0.016, 0.004, bronze);
      for (let j = -2; j <= 2; j++)
        tube(
          w,
          [
            [0.026 * j, 0.28, 0],
            [0.026 * j, 0.344, 0],
            [0.026 * j, 0.361, 0.019],
          ],
          0.006,
          steel
        );
    },
    printer: (w) => {
      w.addBeveledBox(0, 0, 0, 0.881, 0.58, 0.351, 0.062, bronze);
      w.addBeveledBox(0, 0.042, 0.167, 0.795, 0.332, 0.079, 0.021, navy);
      w.addBeveledBox(0, -0.091, 0.215, 0.725, 0.139, 0.051, 0.012, black);
      w.addCylinder(0, -0.161, 0.226, 0.032, 0.032, 0.718, 18, { ...steel, axis: 'x' });
      for (const d of sides) {
        disc(w, 0.326 * d, 0.123, 0.215, 0.041, 0.029, gold);
        disc(w, 0.326 * d, 0.123, 0.234, 0.025, 0.012, ink);
      }
      for (let i = -5; i <= 5; i++) w.plate(0.047 * i, 0.119, 0.211, 0.022, 0.097, i === 3 ? light : bronze);
    },
    microphone: (w) => {
      w.drum(0, -0.323, 0.064, 0.103, 0.035, navy, 24, 0.118);
      w.drum(0, -0.301, 0.064, 0.091, 0.011, bronze, 24);
      tube(
        w,
        [
          [0, -0.304, 0.064],
          [0, -0.192, 0.064],
          [0, -0.094, 0.021],
          [0, -0.043, 0],
        ],
        0.013,
        steel
      );
      for (const d of sides) {
        w.beam([0, -0.069, 0], [0.086 * d, 0, 0], 0.011, gold);
        hinge(w, 0.079 * d, 0, 0, 0.025);
      }
      w.addBeveledBox(0, 0, 0, 0.137, 0.172, 0.076, 0.029, bronze);
      for (const d of sides)
        for (let i = -3; i <= 3; i++) w.box(0, i * 0.018, d * 0.041, 0.109 - 0.012 * Math.abs(i), 0.011, 0.009, navy);
    },
    ruler: (w) => {
      w.addBeveledBox(0, 0, 0, 0.112, 0.026, 0.699, 0.007, gold);
      for (let j = -15; j <= 15; j++) w.plate(0.036, 0.014, j * 0.021, j % 5 ? 0.022 : 0.039, 0.003, ink, true);
      w.drum(-0.023, 0.014, -0.296, 0.017, 0.002, bronze, 16);
    },
    ledger: (w) => {
      w.course(0, -0.008, 0, 1.151, 0.024, 0.731, 0.033, walnut);
      for (const d of sides) {
        w.course(0.276 * d, 0.006, 0, 0.541, 0.018, 0.682, 0.021, parchment);
        w.plate(0.276 * d, 0.025, -0.296, 0.464, 0.012, bronze, true);
      }
    },
    stairs,
    fan,
    waking: (w) => {
      half(w, -1, false, gold);
      half(w, 1, true, ivory);
    },
    sweeper: (w) =>
      fixture(
        w,
        aureliaWorks.sweeper,
        (x, y, z, moving) => !moving && y > 0.281 && y < 2.75 && Math.abs(x) < 0.95 && z > -0.71,
        0.3,
        [0, -0.09, -0.069]
      ),
    broom: (w) => fixture(w, aureliaWorks.sweeper, (_x, _y, z, moving) => moving && z > 1, 0.69, [0, -0.358, -0.976]),
    split: (w) => {
      half(w, -1, true, gold);
      half(w, 1, true, ivory);
    },
    alone: (w) => {
      half(w, -1, true, gold);
      half(w, 1, false, ivory);
    },
    mask: (w) => {
      half(w, -1, true, gold);
      half(w, 1, true, gold);
    },
    chinless: (w) => {
      half(w, -1, true, gold, false);
      half(w, 1, true, gold, false);
      for (const s of sides) w.beam([s * 0.067, -0.058, 0.065], [s * 0.092, -0.165, 0.081], 0.014, bronze);
    },
    porcelain: (w) => half(w, 1, true, ivory),
    socket: (w) => {
      w.drum(0, 0, 0, 0.163, 0.356, ink, 12, 0.149);
      for (const s of sides) disc(w, s * 0.065, 0.018, 0.144, 0.016, 0.021, amber);
    },
    hood: (w) => hood(w, false),
    veil: (w) => hood(w, true),
    shade: (w) => visor(w, false),
    cap: (w) => visor(w, true),
    glove: (w) => glove(w, ivory),
    hand: (w) => glove(w, gold),
    claw: (w) => glove(w, steel),
    pot: (w) => pot(w, false),
    dormant: (w) => pot(w, true),
    bezel: (w) => hoop(w, 1, 0.021, 0.012, ice),
    joint: (w) => {
      hinge(w, 0, 0, 0, 0.071);
      w.drum(0, 0, 0, 0.064, 0.064, ink);
    },
    boot: (w) => {
      w.course(0, -0.089, 0.055, 0.195, 0.132, 0.359, 0.041, ink);
      w.course(0, 0.043, 0, 0.19, 0.122, 0.201, 0.047, olive);
    },
  };
  for (const style of ['director', 'founder', 'orris', 'fen', 'child', 'soma'] as const)
    kits[style] = (w) => coat(w, style);
  for (const [key, jacket] of [
    ['navy', navy],
    ['black', black],
    ['white', ivory],
    ['olive', olive],
  ] as const) {
    kits[key + 'Upper'] = (w) => sleeve(w, jacket, false);
    kits[key + 'Lower'] = (w) => sleeve(w, jacket, true);
  }
  for (const [key, build] of Object.entries(kits)) install(models, 'auFilm_' + key, build);
}
