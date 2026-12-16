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
  green = paint([0.063, 0.36, 0.24]),
  flare = paint([1, 0.81, 0.42], 1.08);
const quarter = turn / 4;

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
  for (let j = 0; j < (chin ? 10 : 6); j++) {
    const a = 0.025 + j * 0.309,
      b = a + 0.309;
    for (let i = 0; i < 9; i++) {
      const c = (i * Math.PI) / 9,
        d = ((i + 1) * Math.PI) / 9;
      const p = point(a, c),
        q = point(b, c),
        r = point(b, d),
        t = point(a, d);
      w.addQuad(p, q, r, t, i === 0 ? surface : i === 6 ? bronze : surface, p);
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
  lathe(w, 0, 0, 14, [
    [-0.24, 0.109],
    [-0.193, 0.173, bronze],
    [-0.043, 0.19, enamel],
    [0.115, 0.18, enamel],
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
    w.addCylinder(0, 0, z, r * 0.87, r, 0.096, 16, { ...m, axis: 'z', aspectX: 0.87, aspectZ: 1.24 });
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
    lathe(w, 0, 0, 12, [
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
  w.course(0, -0.174, 0, 0.365, 0.341, 0.35, 0.062, inspector ? ivory : bronze);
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
    w.drum(0, 0.214, -0.034, 0.198, 0.143, gold, 14, 0.427);
    w.drum(0, 0.145, -0.034, 0.427, 0.031, bronze, 14, 0.445);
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
  w.course(0, -0.039, 0.018, 0.101, 0.092, 0.119, 0.018, m);
  for (let i = -1; i <= 2; i++) {
    const x = (i - 0.5) * 0.024;
    w.box(x, -0.014, 0.106, 0.019, 0.045, 0.078, m, 0, 0, 0.27);
    w.box(x, -0.034, 0.146, 0.018, 0.043, 0.032, bronze, 0, 0, 0.34);
  }
  w.box(-0.061, 0.009, 0.039, 0.037, 0.047, 0.076, m, 0.27);
}
function june(w: Workshop) {
  // The high-mounted fins and broken halo leave the hands free at desk height.
  lathe(w, 0, 0, 10, [
    [0.023, 0.364],
    [0.087, 0.428, bronze],
    [0.131, 0.438, ivory],
    [0.179, 0.413, gold],
    [0.803, 0.258, ivory],
    [0.904, 0.216, navy],
  ]);
  for (let i = 0; i < 10; i++) {
    const a = (turn * i) / 10;
    w.beam(
      [0.42 * Math.sin(a), 0.167, 0.42 * Math.cos(a)],
      [0.257 * Math.sin(a), 0.811, 0.257 * Math.cos(a)],
      0.014,
      bronze
    );
    w.box(0.391 * Math.sin(a), 0.22, 0.391 * Math.cos(a), 0.087, 0.152, 0.049, i % 3 ? navy : gold, a, 0, -0.192);
  }
  w.drum(0, 0.982, 0, 0.202, 0.223, gold, 8, 0.154);
  w.course(0, 0.881, 0.127, 0.289, 0.189, 0.214, 0.04, bronze);
  w.box(0, 0.982, 0.238, 0.239, 0.119, 0.022, black);
  w.box(0, 0.983, 0.254, 0.164, 0.028, 0.018, light);
  for (const s of sides) {
    w.box(s * 0.342, 0.69, -0.066, 0.169, 0.547, 0.182, ivory, 0, -s * 0.38);
    hinge(w, s * 0.316, 0.687, 0.049, 0.076);
    for (let j = 0; j < 4; j++) {
      const x = (0.469 + 0.082 * j) * s,
        y = 0.846 - 0.107 * j;
      w.box(x, y, -0.128, 0.081, 0.47, 0.115, bronze, 0, -s * 0.682);
      w.box(x, y, -0.068, 0.056, 0.429, 0.025, gold, 0, -s * 0.682);
    }
  }
  for (let i = 0; i < 14; i++) {
    const a = (turn * i) / 14;
    if (i !== 4) {
      w.box(0.409 * Math.sin(a), 1.191, 0.409 * Math.cos(a), 0.162, 0.052, 0.067, gold, a);
      w.box(0.444 * Math.sin(a), 1.194, 0.444 * Math.cos(a), 0.111, 0.019, 0.007, light, a);
    }
    w.box(0.423 * Math.sin(a), 0.103, 0.423 * Math.cos(a), 0.142, 0.039, 0.043, flare, a);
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
  w.box(0.063, 0.055, -0.005, 0.021, 0.019, 0.027, scarlet, 0, 0.55);
}

function chair(w: Workshop) {
  for (const s of sides) {
    for (const d of sides) {
      hinge(w, s * 0.336, 0.116, 0.27 * d, 0.104);
      w.beam([s * 0.337, 0.127, 0.269 * d], [s * 0.257, 0.364, 0.156 * d], 0.053, bronze);
    }
    w.course(s * 0.327, 0.42, 0, 0.105, 0.288, 0.688, 0.042, green);
    w.box(s * 0.327, 0.701, 0, 0.107, 0.036, 0.646, gold);
  }
  w.course(0, 0.255, 0, 0.734, 0.095, 0.637, 0.054, bronze);
  w.course(0, 0.35, 0, 0.68, 0.129, 0.638, 0.081, green);
  w.box(0, 0.762, -0.32, 0.696, 0.85, 0.126, green, 0, 0, -0.109);
  for (let i = -2; i <= 2; i++) w.box(i * 0.123, 0.833, -0.24, 0.114, 0.663, 0.089, leaf, 0, 0, -0.11);
  w.box(0, 1.157, -0.301, 0.589, 0.038, 0.15, gold);
  w.box(0.326, 0.615, 0.347, 0.084, 0.054, 0.014, black);
}
function egg(w: Workshop) {
  w.box(0, 0.012, 0, 0.391, 0.029, 0.336, ivory);
  w.drum(0, 0.043, 0, 0.163, 0.033, gold, 16, 0.129);
  w.drum(0, 0.062, 0, 0.158, 0.014, ivory, 16);
  w.drum(0, 0.076, 0, 0.109, 0.025, light, 9, 0.116, 0.83);
  w.drum(0.024, 0.104, 0, 0.03, 0.042, amber, 10, 0.053);
}
function pot(w: Workshop, dark: boolean) {
  w.drum(0, 0.087, 0, 0.132, 0.167, cedar, 12, 0.094);
  w.drum(0, 0.153, 0, 0.138, 0.041, bronze, 12);
  w.drum(0, 0.178, 0, 0.125, 0.013, soil, 12);
  const vein = dark ? glass : cyan;
  w.beam([0, 0.181, 0], [0.008, 0.383, 0.004], 0.017, vein);
  for (const s of sides) {
    w.addPrism(s * 0.032, 0.313, 0.01, 5, 0.057, 0.013, 0.145, {
      ...(dark ? navy : ice),
      aspectZ: 0.36,
      topOffsetX: s * 0.063,
    });
    w.addPrism(s * 0.093, 0.421, 0.01, 5, 0.005, 0.057, 0.071, {
      ...(dark ? navy : ice),
      aspectZ: 0.36,
      topOffsetX: -s * 0.021,
    });
    w.beam([0, 0.24, 0.027], [s * 0.098, 0.387, 0.031], 0.008, vein);
    for (let i = 0; i < 3; i++)
      w.beam(
        [s * (0.039 + i * 0.016), 0.305 + i * 0.023, 0.032],
        [s * (0.044 + i * 0.013), 0.337 + i * 0.031, 0.026],
        0.005,
        vein
      );
  }
}
function phone(w: Workshop) {
  w.beam([0, -0.149, 0], [0, 0.149, 0], 0.045, black);
  for (const s of sides) {
    w.beam([0, s * 0.139, 0], [0, s * 0.18, 0.052], 0.061, ink);
    disc(w, 0, s * 0.181, 0.067, 0.061, 0.076, black);
    disc(w, 0, s * 0.181, 0.108, 0.054, 0.015, bronze);
    for (let i = -1; i <= 1; i++) w.box(i * 0.017, s * 0.181, 0.119, 0.008, 0.036, 0.012, ink);
  }
}

// Arcades and vaults leave the front open to a travelling camera.
function arcade(w: Workshop) {
  for (let i = -3; i <= 3; i++) {
    const x = i * 3.8;
    w.box(x, 1.39, 0, 0.29, 2.78, 0.39, navy);
    w.box(x, 1.49, 0.218, 0.103, 2.65, 0.05, gold);
    for (const y of [0.12, 0.39, 2.78]) w.course(x, y, 0, 0.42, 0.113, 0.53, 0.05, bronze);
    if (i < 3) {
      for (let j = 0; j < 12; j++) {
        const a = (Math.PI * (j + 0.5)) / 12;
        w.box(x + 1.9 + 1.9 * Math.cos(a), 2.82 + 1.9 * Math.sin(a), 0, 0.221, 0.523, 0.33, gold, 0, a);
        w.box(x + 1.9 + 1.762 * Math.cos(a), 2.82 + 1.762 * Math.sin(a), 0.161, 0.043, 0.473, 0.034, light, 0, a);
      }
      w.box(x + 1.9, 0.173, 0, 3.56, 0.345, 0.36, navy);
      w.box(x + 1.9, 0.366, 0, 3.65, 0.043, 0.44, brass);
    }
  }
  w.box(0, 4.98, 0, 23, 0.446, 0.453, navy);
}
function dome(w: Workshop) {
  for (let i = -2; i <= 2; i++) {
    const z = i * 3.24;
    for (const s of sides) {
      w.box(4.2 * s, 1.18, z, 0.158, 2.36, 0.218, bronze);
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
  w.box(0, 2.82, -5.7, 14, 0.037, 0.058, ivory);
  w.box(1.42, 2.732, -5.7, 0.021, 0.183, 0.052, ivory);
  w.box(0, 0.661, -5.8, 14, 1.31, 0.238, navy);
  w.box(0, 1.36, -5.7, 14, 0.08, 0.58, gold);
  for (let i = -2; i <= 2; i++) w.box(i * 3.2, 3.16, -5.83, 0.136, 3.66, 0.25, bronze);
  w.box(0, 4.94, -5.72, 14, 0.175, 0.331, gold);
}
function desk(w: Workshop) {
  for (const s of sides) {
    w.course(s * 1.153, 0, 0, 0.417, 0.993, 1.021, 0.075, navy);
    for (let i = 0; i < 4; i++) w.box(s * 1.153, 0.154 + i * 0.239, 0.522, 0.245, 0.042, 0.043, brass);
  }
  w.course(0, 0.857, 0, 3.21, 0.075, 1.238, 0.083, gold);
  w.course(0, 0.932, 0, 3.17, 0.068, 1.204, 0.073, black);
  for (const s of sides) w.box(0, 1.002, s * 0.513, 2.934, 0.004, 0.009, bronze);
}
function booth(w: Workshop) {
  w.course(0, 0, 0, 1.697, 0.087, 1.624, 0.174, bronze);
  w.course(0, 2.394, 0, 1.754, 0.214, 1.68, 0.167, navy);
  w.box(0, 2.365, 0, 1.486, 0.052, 1.213, light);
  w.box(0, 1.231, -0.77, 1.535, 2.382, 0.091, ink);
  for (const s of sides) for (const d of sides) w.box(s * 0.717, 1.257, d * 0.681, 0.097, 2.45, 0.109, gold);
  w.box(0, 1.105, 0.472, 1.438, 0.079, 0.436, navy);
  w.box(-0.493, 1.531, 0.593, 0.358, 0.785, 0.142, bronze);
  w.box(-0.49, 1.737, 0.673, 0.279, 0.198, 0.024, black);
  for (let j = -1; j <= 1; j++)
    for (let k = 0; k < 3; k++) disc(w, -0.49 + j * 0.077, 1.27 + k * 0.111, 0.674, 0.031, 0.024, ivory);
}
function planet(w: Workshop) {
  const sea = paint([0.073, 0.296, 0.627], 0.227),
    twilit = paint([0.109, 0.398, 0.661], 0.212);
  const v = (a: number, b: number): [number, number, number] => [
    Math.cos(a) * Math.sin(b),
    Math.sin(a),
    Math.cos(a) * Math.cos(b),
  ];
  for (let i = 0; i < 24; i++)
    for (let j = 0; j < 40; j++) {
      const a = -1.5707 + (i * 3.1414) / 24,
        b = (j * turn) / 40,
        c = a + 3.1414 / 24,
        d = b + turn / 40;
      const cloud = Math.sin(0.44 * j + 0.66 * i) + Math.sin(i * 0.63 - j * 0.81);
      w.addQuad(
        v(a, b),
        v(c, b),
        v(c, d),
        v(a, d),
        i > 20 || i < 2 ? ivory : cloud < -1.44 ? glass : cloud > 0.63 ? twilit : sea,
        v(a, b)
      );
    }
  // Thin bands of cloud wrap the limb, with gaps for the moving horizon.
  for (let k = 0; k < 13; k++) {
    const a = 0.93 - k * 0.133;
    for (let j = 0; j < 34; j++) {
      const b = j * 0.083 - 1.441,
        c = b + 0.084;
      const height = (at: number) => a + 0.063 * Math.sin(2.46 * at + k);
      const width = 0.009 + 0.023 * Math.sin(j * 0.33 + k);
      if (width <= 0.001) continue;
      const point = (at: number, h: number): [number, number, number] => {
        const [x, y, z] = v(h, at);
        return [1.008 * x, 1.008 * y, 1.008 * z];
      };
      w.addQuad(
        point(b, height(b)),
        point(c, height(c)),
        point(c, height(c) + width),
        point(b, height(b) + width),
        k % 3 ? ice : ivory,
        v(height(c), c)
      );
    }
  }
}
function lamp(w: Workshop) {
  w.drum(0, 0.023, 0, 0.119, 0.044, bronze);
  w.beam([0, 0, 0], [0, 0.418, 0], 0.022, brass);
  w.beam([0, 0.418, 0], [0.198, 0.495, 0], 0.03, gold);
  w.drum(0.198, 0.466, 0, 0.059, 0.097, navy, 10, 0.128);
  w.drum(0.198, 0.412, 0, 0.109, 0.021, light);
}
function lectern(w: Workshop, nest: boolean) {
  w.course(0, 0, 0, 1.018, 0.128, 0.648, 0.063, bronze);
  w.course(0, 0.128, 0, 0.847, 1.016, 0.513, 0.06, cedar);
  for (let i = -4; i <= 4; i++) w.box(i * 0.091, 0.605, 0.261, 0.044, 0.961, 0.031, ink);
  w.box(0, 0.498, 0.296, 0.224, 0.224, 0.024, gold, 0, turn / 8);
  w.box(0, 0.498, 0.315, 0.154, 0.154, 0.024, navy, 0, turn / 8);
  w.box(0, 0.498, 0.334, 0.068, 0.068, 0.023, amber, 0, turn / 8);
  w.box(0, 1.173, 0, 1.163, 0.113, 0.703, gold, 0, 0, -0.151);
  w.beam([-0.401, 1.219, 0.159], [-0.457, 1.459, 0], 0.026, bronze);
  disc(w, -0.457, 1.459, 0, 0.053, 0.182, black);
  if (nest) {
    disc(w, 0, 0.908, 0.289, 0.189, 0.056, gold);
    disc(w, 0, 0.908, 0.328, 0.154, 0.035, black);
    for (let i = -4; i <= 4; i++)
      w.box(0.024 * i, 0.795 + 0.006 * i * i, 0.372, 0.113, 0.012, 0.019, brass, i * 0.31, i * 0.184);
  }
}
function gull(w: Workshop) {
  w.drum(0, 0, 0, 0.11, 0.124, ivory, 9, 0.078, 1.21);
  w.drum(0, 0.088, 0, 0.041, 0.069, steel, 9, 0.11);
  w.drum(0, -0.049, -0.074, 0.079, 0.123, steel, 9, 0.059);
  for (let j = -1; j <= 1; j++) w.beam([0.03 * j, 0.088, -0.024], [0.041 * j, 0.111, -0.104], 0.025, ivory);
  for (const s of sides) {
    w.addCylinder(s * 0.086, 0.043, 0.046, 0.032, 0.032, 0.039, 8, { ...black, axis: 'x' });
    disc(w, s * 0.075, 0.047, 0.079, 0.012, 0.014, light);
  }
  w.box(0, 0.006, 0.156, 0.04, 0.029, 0.175, navy, 0, 0, 0.033);
}
function rain(w: Workshop) {
  for (let j = 0; j < 121; j++) {
    const x = (((j * 31) % 103) / 103) * 12 - 6,
      z = (((j * 41) % 109) / 109) * 9 - 4.5;
    w.box(x, ((j * 13) % 89) * 0.066, z, 0.008, 0.198, 0.006, j % 4 ? steel : ice, 0, -0.17, 0.1);
  }
}
function chute(w: Workshop) {
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12;
    for (let j = 0; j < 4; j++) {
      const t = ((j + 0.5) * quarter) / 4;
      w.box(
        Math.cos(t) * 1.72 * Math.sin(a),
        3.584 + 1.72 * Math.sin(t),
        Math.cos(t) * 1.72 * Math.cos(a),
        Math.cos(t) * 0.944,
        0.692,
        0.067,
        i % 3 ? scarlet : brass,
        a,
        0,
        -t
      );
    }
    w.beam(
      [Math.sin(a) * 1.72, 3.584, Math.cos(a) * 1.72],
      [Math.sign(Math.sin(a)) * 0.467, 1.131, Math.sign(Math.cos(a)) * 0.263],
      0.019,
      ivory
    );
  }
}
function beetle(w: Workshop) {
  w.drum(0, 0.228, 0, 0.143, 0.141, black, 8, 0.2, 1.69);
  w.drum(0, 0.311, 0, 0.147, 0.104, navy, 8, 0.19, 1.64);
  w.box(0, 0.285, 0.324, 0.194, 0.071, 0.069, cyan);
  w.drum(0, 0.411, -0.02, 0.162, 0.149, brass, 7, 0.121, 1.39);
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
  w.box(0, 0, 0, 0.58, 0.015, 0.358, ivory);
  w.box(0, 0.009, 0, 0.553, 0.008, 0.334, navy);
  w.box(0, 0.016, 0.086, 0.551, 0.008, 0.155, glass);
  for (let k = -7; k <= 7; k++)
    w.box(k * 0.035, 0.023, 0.069 + Math.sin(0.54 * k) * 0.04, 0.054, 0.009, 0.021, light, k * 0.14);
  w.box(-0.06, 0.027, -0.017, 0.201, 0.01, 0.087, green, 0.32);
  for (let i = -2; i <= 2; i++) w.box(-0.064 + i * 0.036, 0.034, -0.032 - i * 0.011, 0.028, 0.006, 0.028, light, 0.32);
  w.drum(0.154, 0.03, -0.073, 0.057, 0.012, brass, 12);
  w.drum(0.154, 0.039, -0.073, 0.042, 0.009, ink, 12);
  for (let k = 0; k < 3; k++) w.box(0.154, 0.045, -0.073, 0.093, 0.008, 0.008, brass, (k * turn) / 6);
}
function form(w: Workshop) {
  w.box(0, 0.003, 0, 0.371, 0.006, 0.486, ivory);
  for (let i = 0; i < 8; i++) {
    w.box(-0.034, 0.007, -0.196 + i * 0.03, 0.238, 0.003, 0.004, steel);
    w.box(0.123, 0.007, -0.196 + i * 0.03, 0.048, 0.003, 0.004, navy);
  }
  for (const s of sides) {
    w.box(0.043, 0.007, 0.144 + s * 0.038, 0.227, 0.003, 0.004, ink);
    w.box(0.043 + 0.112 * s, 0.007, 0.144, 0.004, 0.003, 0.076, ink);
  }
  w.drum(-0.12, 0.008, 0.139, 0.038, 0.007, bronze, 14);
  w.drum(-0.12, 0.013, 0.139, 0.031, 0.004, brass, 14);
}
function stamp(w: Workshop) {
  w.drum(0, 0.005, 0, 0.058, 0.009, scarlet, 14);
  w.drum(0, 0.011, 0, 0.046, 0.005, ivory, 14);
  for (const s of sides) w.box(s * 0.019, 0.016, 0, 0.008, 0.005, 0.048, scarlet);
  w.box(0, 0.017, 0, 0.073, 0.006, 0.008, scarlet);
}
function satellite(w: Workshop) {
  w.course(0, -0.191, 0, 0.471, 0.393, 0.376, 0.062, ivory);
  disc(w, 0, 0, 0.217, 0.179, 0.212, bronze);
  disc(w, 0, 0, 0.325, 0.151, 0.025, black);
  disc(w, 0, 0, 0.344, 0.108, 0.019, glass);
  disc(w, -0.053, 0.046, 0.361, 0.022, 0.019, light);
  for (const s of sides) {
    w.box(s * 0.623, 0, 0, 0.853, 0.454, 0.047, gold);
    for (let j = 0; j < 4; j++) w.box(s * (0.36 + j * 0.187), 0, 0.027, 0.17, 0.395, 0.021, navy);
  }
}
function delta(w: Workshop) {
  shell(
    w,
    0,
    0,
    0.191,
    [
      [-0.151, 0.361, 1.862],
      [0, 0.617, 2.481, bronze],
      [0.172, 0.417, 1.289, ivory, 0, -0.129],
      [0.265, 0.164, 0.651, glass, 0, 0.004],
    ],
    navy
  );
  for (const s of sides) {
    w.box(s * 0.651, 0.034, -0.261, 1.59, 0.105, 0.603, ivory, 0.696 * s);
    w.box(s * 1.19, 0.15, -0.719, 0.081, 0.351, 0.604, gold, 0, -0.31 * s);
    disc(w, s * 0.348, 0.028, -0.959, 0.145, 0.48, bronze);
    disc(w, s * 0.348, 0.028, -1.201, 0.109, 0.051, cyan);
  }
}
function wagon(w: Workshop) {
  w.course(0, 0.379, 0, 1.782, 0.497, 3.912, 0.169, navy);
  w.course(0, 0.876, -0.169, 1.755, 0.813, 3.157, 0.179, glass);
  w.course(0, 1.689, -0.169, 1.826, 0.129, 3.29, 0.134, navy);
  w.box(0, 1.918, 0, 0.125, 0.239, 0.121, bronze);
  w.box(0, 2.116, 0, 0.623, 0.331, 0.351, navy);
  disc(w, 0, 2.112, 0.18, 0.112, 0.043, ice);
  for (const s of sides) {
    for (const z of [-1.219, 1.214]) {
      w.addCylinder(s * 0.84, 0.41, z, 0.412, 0.412, 0.267, 12, { ...black, axis: 'x' });
      w.addCylinder(s * 0.971, 0.41, z, 0.281, 0.281, 0.051, 12, { ...steel, axis: 'x' });
    }
    for (let i = -2; i <= 2; i++) w.box(0.871 * s, 1.319, i * 0.69 - 0.13, 0.042, 0.777, 0.081, navy);
    w.box(0.614 * s, 0.71, 1.96, 0.36, 0.161, 0.057, light);
  }
}
function burst(w: Workshop) {
  for (let i = -3; i <= 3; i++) {
    const h = 1.29 - 0.218 * Math.abs(i);
    w.addPrism(i * 0.229, h / 2, -0.154 * Math.cos(i), 5, 0.012, 0.248, h, {
      ...(i % 2 ? ivory : ice),
      topOffsetX: 0.164 * i,
    });
  }
}
function stairs(w: Workshop) {
  for (let i = 0; i < 11; i++) {
    w.box(0, 0.09 + i * 0.18, -i * 0.326, 4.661, 0.182, 0.326, navy);
    w.box(0, 0.176 + i * 0.18, 0.15 - i * 0.326, 4.682, 0.038, 0.044, brass);
  }
  for (const s of sides) w.beam([s * 2.219, 0.749, 0], [s * 2.219, 2.549, -3.26], 0.077, gold);
}
function fan(w: Workshop) {
  hoop(w, 1, 0.105, 0.119, bronze, quarter);
  for (let i = 0; i < 8; i++) {
    const a = (turn * i) / 8;
    w.box(0.47 * Math.sin(a), 0.47 * Math.cos(a), 0, 0.076, 0.901, 0.105, brass, 0, -a);
  }
  disc(w, 0, 0, 0, 0.22, 0.203, navy);
  disc(w, 0, 0, 0.108, 0.142, 0.053, light);
}

export function aureliaModels(models: ModelMap) {
  const kits: Record<string, (w: Workshop) => void> = {
    june,
    pencil: pencilArms,
    bird: origami,
    chair,
    egg,
    phone,
    arcade,
    dome,
    office,
    desk,
    booth,
    planet,
    lamp,
    lectern: (w) => lectern(w, false),
    nest: (w) => lectern(w, true),
    gull,
    rain,
    chute,
    beetle,
    photo,
    form,
    stamp,
    satellite,
    delta,
    wagon,
    burst,
    stairs,
    fan,
    waking: (w) => {
      half(w, -1, false, gold);
      half(w, 1, true, ivory);
    },
    broom: (w) => {
      w.box(0, 0.129, 0, 4.151, 0.076, 0.085, bronze);
      for (let i = -30; i <= 30; i++) w.box(i * 0.067, 0.054, 0, 0.045, 0.118, 0.089, i % 3 ? ink : steel, 0, 0, 0.26);
      for (const d of sides) w.drum(d * 1.969, 0.147, 0, 0.057, 0.089, amber);
    },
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
    ripple: (w) => hoop(w, 1, 0.021, 0.012, ice),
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
  for (const [key, build] of Object.entries(kits)) install(models, 'auFilm_' + key, build);
}
