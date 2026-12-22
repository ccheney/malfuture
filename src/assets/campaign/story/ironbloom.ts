import {
  Workshop,
  install,
  paint,
  ink,
  iron,
  steel,
  porcelain,
  copper,
  brass,
  amber,
  light,
  cedar,
  mint,
  type Paint,
} from '../../environment/workshop.js';
import { ironbloomWorks } from '../homes/ironbloom.js';
import { ironbloomChapterWorks } from '../chapters/ironbloom.js';
import { SPIN_PART, VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import type { ModelMap } from '../../models.js';

const orange = paint([0.86, 0.235, 0.06]),
  enamel = paint([0.094, 0.33, 0.218]),
  red = paint([0.44, 0.101, 0.044]),
  hot = paint([1, 0.22, 0.033], 1.35),
  paper = paint([0.96, 0.855, 0.64], 0.06),
  violet = paint([0.24, 0.072, 0.38]),
  chalk = paint([0.96, 0.946, 0.85], 0.17),
  lens = paint([1, 0.649, 0.188], 1.06);
const sides = [-1, 1];

function disc(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, d, n, { ...m, axis: 'z' });
}

// Turned spherical joints keep continuous silhouettes when the wrist
// bends past the camera. Each hemisphere tapers to its own end cap.
function ball(w: Workshop, x: number, y: number, z: number, r: number, m: Paint) {
  for (let i = 0; i < 8; i++) {
    const lo = ((i - 4) * Math.PI) / 8,
      hi = ((i - 3) * Math.PI) / 8;
    const y0 = y + r * Math.sin(lo),
      y1 = y + r * Math.sin(hi);
    w.addPrism(x, (y0 + y1) / 2, z, 16, r * Math.cos(hi), r * Math.cos(lo), y1 - y0, {
      ...m,
      capTop: false,
      capBottom: false,
    });
  }
}

const verdigris = paint([0.142, 0.258, 0.243], 0, 0, 0.31);
const saddle = paint([0.326, 0.139, 0.095]);
const pewter = paint([0.577, 0.602, 0.573], 0, 0, 0.37);

function rim(w: Workshop, x: number, y: number, z: number, r: number, width: number, metal: Paint, segments = 24) {
  const path: [number, number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const a = (i * 2 * Math.PI) / segments;
    path.push([x + r * Math.sin(a), y + r * Math.cos(a), z]);
  }
  w.addPipe(path, width, 6, metal);
}

function screw(w: Workshop, x: number, y: number, z: number, r: number, angle: number) {
  disc(w, x, y, z, r, r * 0.36, ink);
  disc(w, x, y, z + r * 0.221, r * 0.812, r * 0.319, pewter);
  w.box(x, y, z + r * 0.4, r * 1.292, r * 0.156, r * 0.052, iron, 0, angle);
}

function badge(w: Workshop) {
  w.addBeveledBox(0, 0, 0, 0.48, 0.265, 0.04, 0.011, copper);
  w.addBeveledBox(0, 0, 0.016, 0.462, 0.239, 0.015, 0.005, brass);
  for (const d of sides) {
    screw(w, 0.198 * d, 0, 0.024, 0.021, d * 0.571);
    w.plate(0, d * 0.104, 0.025, 0.314, 0.005, copper);
  }
  w.box(-0.052, 0, 0.029, 0.036, 0.19, 0.018, ink);
  w.box(-0.14, 0.043, 0.029, 0.036, 0.13, 0.018, ink);
  w.box(-0.096, -0.019, 0.03, 0.13, 0.036, 0.018, ink);
  w.box(0.086, 0.075, 0.03, 0.139, 0.036, 0.018, ink);
  w.box(0.089, -0.008, 0.03, 0.037, 0.181, 0.018, ink, 0, -0.4);
}

function hand(w: Workshop, m: Paint) {
  // The palm lies flat over the work, fingers extend toward +Z.
  w.addBeveledBox(0, 0, -0.111, 0.249, 0.147, 0.218, 0.032, iron);
  w.addBeveledBox(0, 0.066, -0.106, 0.244, 0.052, 0.174, 0.017, m);
  for (const d of sides) {
    w.box(d * 0.093, 0.094, -0.122, 0.017, 0.009, 0.122, brass);
    w.addCylinder(d * 0.125, 0, -0.143, 0.029, 0.029, 0.019, 12, { ...brass, axis: 'x' });
  }
  ball(w, 0, 0, -0.224, 0.104, ink);
  const sleeve = (z: number, d: number, a: number, b: number, color: Paint) =>
    w.addCylinder(0, 0, z, a, b, d, 16, { ...color, axis: 'z' });
  sleeve(-0.269, 0.051, 0.112, 0.126, brass);
  sleeve(-0.452, 0.332, 0.117, 0.154, m);
  sleeve(-0.334, 0.065, 0.125, 0.133, steel);
  for (let i = 0; i < 4; i++) sleeve(-0.269 - i * 0.017, 0.009, 0.125, 0.129, ink);
  for (const d of sides) w.beam([d * 0.102, 0.031, -0.344], [d * 0.131, 0.045, -0.616], 0.028, brass);
  // Three paired phalanges mirror the field worker's hand.
  for (let i = -1; i <= 1; i++) {
    const x = 0.084 * i;
    ball(w, x, 0, 0, 0.043, ink);
    w.addBeveledBox(x, 0.007, 0.066, 0.069, 0.082, 0.109, 0.018, steel);
    w.box(x, 0.049, 0.067, 0.044, 0.011, 0.059, m);
    w.addCylinder(x, -0.003, 0.116, 0.034, 0.034, 0.074, 12, { ...ink, axis: 'x' });
    w.addBeveledBox(x, -0.019, 0.159, 0.069, 0.067, 0.088, 0.015, { ...brass, rot: [0.401, 0, 0] });
    w.addBeveledBox(x, -0.049, 0.169, 0.061, 0.029, 0.063, 0.014, { ...iron, rot: [0.401, 0, 0] });
  }
  ball(w, -0.127, -0.009, -0.072, 0.047, iron);
  w.addBeveledBox(-0.153, -0.013, -0.024, 0.072, 0.082, 0.141, 0.022, { ...m, rot: [0, -0.42, 0] });
  ball(w, -0.169, -0.036, 0.029, 0.043, ink);
  w.addBeveledBox(-0.158, -0.066, 0.068, 0.073, 0.077, 0.094, 0.015, { ...steel, rot: [0.57, 0.17, 0] });
}

// These pieces are normally part of a single map mesh. Split the original
// workshop triangles at the existing hinges for the close and moving shots.
// Keep the source model intact and leave movement to the shot's own clock.
function isolate(source: (w: Workshop) => void, keep: (x: number, y: number, z: number, part: number) => boolean) {
  const original = new Workshop();
  source(original);
  const { vertices, indices } = original.build();
  const out: number[] = [],
    faces: number[] = [];
  const table = new Map<number, number>();
  for (let i = 0; i < indices.length; i += 3) {
    const tri = indices.subarray(i, i + 3);
    if (
      !tri.every((vertex) => {
        const v = vertex * VERTEX_STRIDE;
        return keep(vertices[v], vertices[v + 1], vertices[v + 2], Math.floor(vertices[v + 12] / 10));
      })
    )
      continue;
    for (const vertex of tri) {
      let target = table.get(vertex);
      if (target === undefined) {
        target = table.size;
        table.set(vertex, target);
        const v = vertex * VERTEX_STRIDE;
        out.push(...vertices.subarray(v, v + VERTEX_STRIDE));
        out[target * VERTEX_STRIDE + 12] %= 10;
      }
      faces.push(target);
    }
  }
  return { vertices: new Float32Array(out), indices: new Uint32Array(faces) };
}

const people: Record<string, (w: Workshop) => void> = {
  shopHand(w) {
    w.merge(
      isolate(ironbloomWorks.shift, (x) => x > 0),
      { pos: [-0.636, 0, -0.276], scale: 1.2 }
    );
  },
  fitterHand(w) {
    w.merge(
      isolate(ironbloomWorks.shift, (x) => x < 0),
      { pos: [0.744, 0, 0], scale: 1.2 }
    );
  },
  phoneArm(w) {
    // The elbow folds back toward the earpiece.
    w.beam([0, 0, 0], [0.094, -0.206, 0.289], 0.096, enamel);
    disc(w, 0.095, -0.203, 0.282, 0.091, 0.098, copper);
    w.beam([0.098, -0.202, 0.284], [0.043, 0.362, 0.357], 0.079, steel);
    w.box(0.055, 0.338, 0.369, 0.139, 0.167, 0.117, ink);
    for (let j = -1; j <= 1; j++) w.box(0.023, 0.342 + j * 0.044, 0.414, 0.145, 0.03, 0.057, brass);
  },
  employeeTag(w) {
    w.addBeveledBox(0, 0, 0, 0.48, 0.265, 0.04, 0.012, brass);
    w.addBeveledBox(0, 0, 0.024, 0.407, 0.218, 0.028, 0.009, copper);
    rim(w, 0, 0.166, 0, 0.052, 0.009, brass, 14);
    for (const d of sides) screw(w, 0.214 * d, 0, 0.022, 0.012, 0.32 * d);
    disc(w, -0.122, 0, 0.038, 0.069, 0.019, iron);
    for (let i = -1; i <= 1; i++) w.box(0.063, 0.045 * i, 0.047, 0.199, 0.016, 0.013, porcelain);
  },
  token(w) {
    disc(w, 0, 0, 0, 0.311, 0.081, iron, 16);
    disc(w, 0, 0, 0.037, 0.273, 0.037, brass, 16);
    disc(w, 0, 0, 0.058, 0.241, 0.012, copper, 20);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      w.box(Math.cos(a) * 0.257, Math.sin(a) * 0.257, 0.058, 0.025, 0.014, 0.008, iron, 0, a);
    }
  },

  badge,
  glove: (w) => hand(w, orange),
  clerk: (w) => hand(w, enamel),
  fitter: (w) => hand(w, ink),
  venn(w) {
    w.drum(0, 1.017, 0, 0.357, 0.559, enamel, 20, 0.307, 0.705);
    w.drum(0, 0.744, 0, 0.308, 0.091, iron, 20, 0.237, 0.701);
    w.drum(0, 0.804, 0, 0.319, 0.032, copper, 20, 0.319, 0.719);
    w.drum(0, 1.304, 0, 0.379, 0.075, enamel, 20, 0.356, 0.719);
    for (const d of sides) {
      ball(w, d * 0.327, 1.303, 0, 0.119, iron);
      ball(w, d * 0.164, 0.707, 0, 0.082, ink);
      w.addCylinder(d * 0.369, 1.305, 0, 0.134, 0.134, 0.073, 16, { ...copper, axis: 'x' });
    }
    w.drum(0, 1.34, 0, 0.38, 0.18, ink, 12, 0.365, 0.79);
    w.drum(0, 1.41, 0, 0.37, 0.055, brass, 12, 0.37, 0.79);
    w.drum(0, 1.48, 0, 0.13, 0.17, steel);
    for (const s of sides) {
      w.beam([0.24 * s, 1.37, 0.19], [0, 1.14, 0.244], 0.022, brass);
      w.box(0.32 * s, 1.3, 0, 0.167, 0.22, 0.258, iron);
      w.box(s * 0.224, 0.742, 0.217, 0.068, 0.069, 0.04, copper);
    }
    w.box(0, 0.96, 0.23, 0.041, 0.43, 0.022, ink);
    for (let i = 0; i < 4; i++) disc(w, 0, 0.789 + 0.099 * i, 0.255, 0.018, 0.032, brass, 6);
    disc(w, 0, 1.144, 0.265, 0.068, 0.028, brass);
    disc(w, 0, 1.144, 0.286, 0.037, 0.019, iron, 6);
  },
  mask(w) {
    // The high forehead and circular intercom are also readable in profile.
    w.addBeveledBox(0, 0.119, 0, 0.331, 0.634, 0.297, 0.064, iron);
    w.addBeveledBox(0, 0.162, 0.085, 0.339, 0.583, 0.197, 0.063, porcelain);
    disc(w, 0, 0.33, 0.056, 0.163, 0.239, porcelain, 32);
    w.drum(0, 0.053, -0.012, 0.153, 0.253, iron, 16, 0.126);
    for (let i = -2; i <= 2; i++) w.box(i * 0.042, 0.284, -0.153, 0.017, 0.136, 0.019, brass);
    for (let i = 0; i < 3; i++) w.box(0, -0.203 - i * 0.024, 0, 0.21, 0.018, 0.182, i === 1 ? brass : iron);
    for (const s of sides) {
      const x = 0.111 * s;
      disc(w, x, 0.257, 0.182, 0.079, 0.073, copper, 24);
      disc(w, x, 0.257, 0.221, 0.067, 0.023, ink, 24);
      disc(w, x, 0.257, 0.233, 0.059, 0.019, brass, 24);
      disc(w, x, 0.257, 0.242, 0.048, 0.013, lens, 20);
      disc(w, x, 0.257, 0.251, 0.026, 0.011, iron, 16);
      disc(w, x, 0.257, 0.258, 0.018, 0.008, amber, 16);
      disc(w, x - 0.011, 0.271, 0.263, 0.009, 0.006, light, 12);
      w.addCylinder(0.174 * s, 0.248, -0.021, 0.08, 0.08, 0.067, 18, { ...steel, axis: 'x' });
      w.addCylinder(0.205 * s, 0.248, -0.021, 0.052, 0.052, 0.026, 18, { ...copper, axis: 'x' });
      for (let i = 0; i < 3; i++) w.box(0.169 * s, 0.058 + i * 0.036, 0.036, 0.012, 0.016, 0.086, ink);
    }
    disc(w, 0, -0.063, 0.186, 0.159, 0.082, brass, 32);
    disc(w, 0, -0.063, 0.229, 0.139, 0.013, porcelain, 32);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        if (i * i + j * j <= 4) disc(w, i * 0.035, -0.063 + j * 0.035, 0.24, 0.009, 0.012, iron, 6);
  },
  sleeve(w) {
    disc(w, 0, 0, 0, 0.099, 0.188, brass);
    disc(w, 0, 0, 0.091, 0.07, 0.04, iron);
    w.drum(0, -0.183, 0, 0.057, 0.326, enamel, 12, 0.049);
    w.drum(0, -0.148, 0, 0.061, 0.021, copper, 12);
    w.drum(0, -0.272, 0, 0.059, 0.073, steel, 12);
    w.beam([0.035, -0.159, 0.014], [0.046, -0.31, 0.038], 0.024, brass);
    disc(w, 0, -0.355, 0, 0.075, 0.147, ink);
  },
  forearm(w) {
    const arm = new Workshop();
    arm.box(0, -0.524, 0.064, 0.089, 0.349, 0.08, steel, 0, 0, -0.365);
    arm.box(0, -0.47, 0.048, 0.128, 0.18, 0.127, enamel, 0, 0, -0.365);
    ball(arm, 0, -0.662, 0.126, 0.061, brass);
    arm.addBeveledBox(0, -0.738, 0.14, 0.151, 0.162, 0.109, 0.026, iron);
    arm.addBeveledBox(0, -0.741, 0.08, 0.138, 0.126, 0.039, 0.019, enamel);
    arm.beam([0.069, -0.718, 0.14], [0.108, -0.79, 0.171], 0.041, copper);
    ball(arm, 0.104, -0.792, 0.171, 0.023, steel);
    arm.beam([0.103, -0.796, 0.174], [0.079, -0.823, 0.199], 0.033, brass);
    for (let i = -1; i <= 1; i++) {
      ball(arm, i * 0.05, -0.814, 0.14, 0.024, copper);
      arm.addBeveledBox(i * 0.05, -0.846, 0.139, 0.038, 0.074, 0.043, 0.009, brass);
      ball(arm, i * 0.05, -0.886, 0.142, 0.025, ink);
      arm.box(i * 0.05, -0.906, 0.166, 0.037, 0.064, 0.049, iron, 0, 0, -0.49);
    }

    w.merge(arm, 0, 0.355, 0);
  },
  spindle(w) {
    w.drum(0, -0.292, 0, 0.038, 0.584, steel, 12);
    w.drum(0, -0.456, 0, 0.057, 0.112, enamel, 12, 0.043);
    ball(w, 0, -0.563, 0, 0.067, brass);
    w.drum(0, -0.154, 0, 0.066, 0.308, enamel);
    disc(w, 0, -0.341, 0.023, 0.068, 0.118, brass);
    w.course(0, -0.69, 0.055, 0.141, 0.114, 0.28, 0.034, ink);
    w.box(0, -0.559, 0, 0.097, 0.099, 0.093, copper);
  },
  key(w) {
    rim(w, 0, 0, 0, 0.102, 0.029, brass);
    rim(w, 0, 0, 0.012, 0.072, 0.014, amber, 16);
    w.drum(0, -0.292, 0, 0.033, 0.415, brass, 12);
    for (const y of [-0.125, -0.175, -0.342]) w.drum(0, y, 0, 0.048, 0.032, copper, 12);
    w.addBeveledBox(0.052, -0.448, 0, 0.156, 0.142, 0.062, 0.011, brass);
    for (const y of [-0.474, -0.416]) w.box(0.132, y, 0, 0.084, 0.038, 0.052, amber);
  },
  phone(w) {
    w.addPipe(
      [
        [0.119, -0.246, 0],
        [0.036, -0.213, 0],
        [0, -0.15, 0],
        [-0.013, 0, 0],
        [0, 0.15, 0],
        [0.036, 0.213, 0],
        [0.119, 0.246, 0],
      ],
      0.064,
      14,
      ink
    );
    for (const d of sides) {
      const y = d * 0.247;
      w.addCylinder(0.089, y, 0, 0.105, 0.066, 0.139, 20, { ...iron, axis: 'x' });
      w.addCylinder(0.108, y, 0, 0.109, 0.102, 0.019, 20, { ...copper, axis: 'x' });
      w.addCylinder(0.161, y, 0, 0.116, 0.113, 0.048, 20, { ...ink, axis: 'x' });
      w.addCylinder(0.191, y, 0, 0.081, 0.088, 0.018, 16, { ...steel, axis: 'x' });
      for (let i = -2; i <= 2; i++) w.box(0.202, y + 0.021 * i, 0, 0.007, 0.009, 0.107 - 0.01 * i * i, ink);
      w.drum(0, d * 0.146, 0, 0.068, 0.022, steel, 16);
    }
  },
  wires(w) {
    // Torn hip socket collar with exposed frayed copper and enamel leads.
    w.addCylinder(0.015, 0, 0, 0.062, 0.055, 0.052, 10, { ...steel, axis: 'x' });
    w.addCylinder(0.042, 0, 0, 0.052, 0.048, 0.018, 10, { ...brass, axis: 'x' });
    for (let i = -1; i <= 1; i++) {
      w.beam([0.025, i * 0.019, 0], [0.095, -0.052, 0.062 * i], 0.022, i === 0 ? orange : ink);
      w.beam([0.095, -0.052, 0.062 * i], [0.175 + i * 0.026, -0.185, 0.034 * i], 0.018, i === 0 ? red : brass);
      w.box(0.182 + i * 0.026, -0.194, 0.034 * i, 0.018, 0.044, 0.018, i === 0 ? amber : copper);
    }
  },
  cutter(w) {
    w.course(0, 0.661, 0, 0.7, 0.78, 0.493, 0.113, ink);
    w.box(-0.157, 1.234, 0.255, 0.101, 0.444, 0.052, iron, 0, 0.34);
    w.box(0.157, 1.234, 0.255, 0.101, 0.444, 0.052, iron, 0, -0.34);
    w.box(0, 0.723, 0.24, 0.582, 0.11, 0.048, steel);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      disc(w, 0.219 + 0.046 * Math.sin(a), 1.259 + 0.051 * Math.cos(a), 0.308, 0.048, 0.057, chalk, 6);
    }
    disc(w, 0.219, 1.259, 0.341, 0.039, 0.055, porcelain);
    w.box(0.199, 1.128, 0.293, 0.022, 0.145, 0.026, enamel, 0, -0.27);
    w.addBeveledBox(0, 1.639, 0, 0.439, 0.402, 0.415, 0.058, steel);
    w.drum(0, 1.465, 0, 0.163, 0.128, brass, 16);
    for (const d of sides) {
      ball(w, 0.394 * d, 1.326, 0, 0.146, ink);
      ball(w, 0.421 * d, 0.969, 0, 0.113, iron);
      w.addCylinder(0.24 * d, 1.644, 0, 0.095, 0.095, 0.059, 18, { ...copper, axis: 'x' });
      disc(w, d * 0.181, 0.421, 0.098, 0.087, 0.099, iron, 16);
      for (let i = -1; i <= 1; i++) w.addBeveledBox(d * 0.43 + i * 0.059, 0.662, 0.094, 0.05, 0.13, 0.08, 0.017, steel);
    }
    disc(w, 0, 1.65, 0.198, 0.151, 0.118, ink);
    disc(w, 0, 1.65, 0.257, 0.112, 0.049, brass);
    disc(w, 0, 1.65, 0.287, 0.071, 0.037, amber, 20);
    disc(w, 0, 1.65, 0.306, 0.039, 0.015, ink, 16);
    disc(w, -0.016, 1.673, 0.316, 0.018, 0.011, light, 12);
    for (const s of sides) {
      w.box(0.181 * s, 0.34, 0, 0.19, 0.68, 0.22, red);
      w.course(0.181 * s, 0, 0.06, 0.264, 0.18, 0.406, 0.048, steel);
      w.box(0.43 * s, 1.128, 0, 0.175, 0.61, 0.289, ink);
      w.box(0.43 * s, 0.852, 0, 0.185, 0.087, 0.29, porcelain);
      w.box(0.43 * s, 0.732, 0.016, 0.172, 0.182, 0.194, iron);
    }
  },
};

// The crew's cast marks fit the bearing shared by the fracture and finale.
function crewMarks(w: Workshop) {
  const n = 40;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) * Math.PI) / 20,
      x = Math.cos(a),
      y = Math.sin(a);
    w.box(x, y, 0.144, 0.164, 0.126, 0.023, iron, 0, a);
    for (let j = -1; j <= 1; j++) {
      const offset = 0.037 * j;
      w.box(x - offset * y, y + offset * x, 0.162, 0.121 - 0.027 * ((i + j + 1) % 3), 0.018, 0.017, light, 0, a);
    }
  }
}

function axleFace(z: number) {
  const depth = Math.abs(z);
  // The original rim and hub have separate front and rear faces.
  return [0.89, 1.33, 1.315, 1.485].some((plane) => Math.abs(plane - depth) < 0.0001);
}

const shop: Record<string, (w: Workshop) => void> = {
  // Both views of the quarry share the cut face and the same trunk.
  // The axis starts at the break for an outward recoil on either side.
  root(w) {
    const bark = paint([0.076, 0.311, 0.176]);
    const vein = paint([0.308, 0.586, 0.247]);
    w.addCylinder(2.03, 0, 0, 0.281, 0.241, 4.06, 16, { ...bark, axis: 'x' });
    for (let i = 0; i < 12; i++) {
      const path: [number, number, number][] = [];
      for (let j = 0; j <= 24; j++) {
        const f = j / 24,
          a = (i * Math.PI) / 6 + 3.19 * f + 0.074 * Math.sin(i + f * 15);
        const r = 0.293 + 0.027 * Math.sin(f * 12 + i);
        path.push([4.06 * f, Math.cos(a) * r, Math.sin(a) * r]);
      }
      const radius = i % 3 ? 0.108 : 0.052;
      w.addPipe(path, radius, 10, i % 3 === 0 ? mint : i % 3 === 1 ? vein : bark);
      w.addCylinder(0.014, path[0][1], path[0][2], radius, radius, 0.032, 12, { ...mint, axis: 'x' });
    }
    w.addCylinder(0, 0, 0, 0.237, 0.237, 0.015, 18, { ...vein, axis: 'x' });
    w.addCylinder(-0.012, 0, 0, 0.174, 0.174, 0.013, 14, { ...mint, axis: 'x' });
  },
  wheel(w) {
    disc(w, 0, 0, 0, 1, 0.45, iron, 48);
    rim(w, 0, 0, 0.222, 0.981, 0.018, pewter, 48);
    rim(w, 0, 0, 0.305, 0.792, 0.024, copper, 40);
    for (const z of [-0.151, -0.078, 0.152]) rim(w, 0, 0, z, 0.994, 0.008, ink, 48);
    disc(w, 0, 0, 0.21, 0.946, 0.111, steel, 32);
    disc(w, 0, 0, 0.264, 0.842, 0.054, ink, 32);
    disc(w, 0, 0, 0.283, 0.791, 0.054, red, 24);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * i) / 6,
        x = Math.cos(a),
        y = Math.sin(a);
      w.box(x * 0.555, y * 0.555, 0.326, 0.49, 0.076, 0.105, orange, 0, a);
      disc(w, x * 0.89, y * 0.89, 0.276, 0.045, 0.023, ink, 12);
      disc(w, x * 0.89, y * 0.89, 0.288, 0.031, 0.046, brass, 6);
      w.box(x * 0.514, y * 0.514, 0.383, 0.303, 0.024, 0.018, brass, 0, a);
      const b = a + Math.PI / 12;
      w.box(0.906 * Math.cos(b), 0.906 * Math.sin(b), 0.268, 0.031, 0.009, 0.006, pewter, 0, b);
    }
    disc(w, 0, 0, 0.35, 0.39, 0.166, copper, 16);
    disc(w, 0, 0, 0.43, 0.306, 0.086, ink);
    disc(w, 0, 0, 0.489, 0.172, 0.144, steel, 8);
    for (let i = 0; i < 6; i++)
      disc(w, 0.245 * Math.cos((i * Math.PI) / 3), 0.245 * Math.sin((i * Math.PI) / 3), 0.485, 0.037, 0.082, brass, 6);
  },
  hook(w) {
    for (const d of sides) {
      w.drum(d * 0.221, 4, 0, 0.021, 8, iron, 8);
      disc(w, 0, 0, d * 0.091, 0.274, 0.042, red, 24);
      w.addBeveledBox(d * 0.127, -0.206, 0, 0.053, 0.269, 0.247, 0.021, orange);
    }
    disc(w, 0, 0, 0, 0.231, 0.133, steel, 24);
    disc(w, 0, 0, 0.109, 0.214, 0.039, orange, 24);
    rim(w, 0, 0, 0.135, 0.203, 0.012, brass);
    screw(w, 0, 0, 0.131, 0.097, 0.534);
    for (let i = 0; i < 5; i++) {
      const a = (i * 2 * Math.PI) / 5;
      disc(w, 0.151 * Math.cos(a), 0.151 * Math.sin(a), 0.132, 0.023, 0.039, ink, 8);
    }
    w.drum(0, -0.325, 0, 0.119, 0.131, brass, 16, 0.089);
    w.drum(0, -0.397, 0, 0.089, 0.049, steel, 16);
    w.addPipe(
      [
        [0, -0.386, 0],
        [0, -0.431, 0],
        [-0.073, -0.49, 0],
        [-0.126, -0.555, 0],
        [-0.129, -0.632, 0],
        [-0.089, -0.699, 0],
        [-0.019, -0.731, 0],
        [0.061, -0.717, 0],
        [0.123, -0.661, 0],
        [0.152, -0.596, 0],
      ],
      0.055,
      12,
      iron
    );
    w.addCylinder(0.152, -0.547, 0, 0.013, 0.055, 0.118, 12, pewter);
    w.beam([0.011, -0.443, 0], [0.149, -0.549, 0], 0.022, brass);
  },
  // Compact pulley-block hook without overhead sky cables for vehicle jibs.
  rigHook(w) {
    for (const d of sides) {
      disc(w, 0, 0, d * 0.091, 0.274, 0.042, red, 24);
      w.addBeveledBox(d * 0.127, -0.206, 0, 0.053, 0.269, 0.247, 0.021, orange);
    }
    disc(w, 0, 0, 0, 0.231, 0.133, steel, 24);
    disc(w, 0, 0, 0.109, 0.214, 0.039, orange, 24);
    rim(w, 0, 0, 0.135, 0.203, 0.012, brass);
    screw(w, 0, 0, 0.131, 0.097, 0.534);
    w.drum(0, -0.325, 0, 0.119, 0.131, brass, 16, 0.089);
    w.drum(0, -0.397, 0, 0.089, 0.049, steel, 16);
    w.addPipe(
      [
        [0, -0.386, 0],
        [0, -0.431, 0],
        [-0.073, -0.49, 0],
        [-0.126, -0.555, 0],
        [-0.129, -0.632, 0],
        [-0.089, -0.699, 0],
        [-0.019, -0.731, 0],
        [0.061, -0.717, 0],
        [0.123, -0.661, 0],
        [0.152, -0.596, 0],
      ],
      0.055,
      12,
      iron
    );
    w.addCylinder(0.152, -0.547, 0, 0.013, 0.055, 0.118, 12, pewter);
    w.beam([0.011, -0.443, 0], [0.149, -0.549, 0], 0.022, brass);
  },
  door(w) {
    // Local pivot at the lower hinge. At 90° pitch the back is the road.
    w.addBeveledBox(0, 3.5, 0, 3.43, 7, 0.46, 0.072, iron);
    for (const s of sides) {
      w.box(1.54 * s, 3.5, 0.17, 0.354, 7, 0.53, red);
      w.box(1.53 * s, 3.5, 0.45, 0.073, 6.68, 0.056, brass);
      w.box(1.54 * s, 3.5, -0.237, 0.101, 6.93, 0.025, porcelain);
    }
    for (let i = 0; i < 4; i++) {
      const y = 0.897 + i * 1.7;
      w.addBeveledBox(0, y, 0.239, 2.67, 1.52, 0.136, 0.051, red);
      w.plate(0, y, 0.308, 2.394, 1.239, saddle);
      for (const d of sides) {
        w.addCylinder(1.424 * d, y, 0.445, 0.062, 0.062, 1.408, 12, copper);
        w.box(1.43 * d, y + 0.487, 0.45, 0.159, 0.079, 0.179, steel);
        w.box(1.147 * d, y - 0.32 * d, 0.332, 0.044, 0.457, 0.049, brass);
      }
      w.beam([-1.27, y - 0.68, 0.328], [1.27, y + 0.68, 0.328], 0.154, copper);
      w.box(0, y + 0.78, 0.344, 2.83, 0.147, 0.195, steel);
      for (const s of sides) disc(w, 1.167 * s, y + 0.778, 0.441, 0.061, 0.044, brass, 6);
    }
    w.addBeveledBox(0, 0.209, 0.402, 3.429, 0.418, 0.197, 0.037, ink);
    for (let i = -4; i <= 4; i++) w.box(i * 0.359, 0.209, 0.512, 0.169, 0.392, 0.048, brass, 0, -0.451);
  },
  block(w) {
    // This is the blue inspection square and camera from the survey block.
    // The straps finish slightly above the walkable top, leaving the centre
    // clear for Tack. Cables extend separately as the load descends.
    const block = isolate(
      ironbloomChapterWorks.surveyBlock,
      (_, y, __, motion) => motion === SPIN_PART.BOB_Y && y < 4.01
    );
    const sy = 1.3 / (3.77 - 0.805);
    w.merge(block, { pos: [0, -0.805 * sy, 0], scale: [0.661, sy, 0.763] });
  },
  mold(w) {
    // Lift the actual half-cast off the foundry pallet for the chain rig.
    const pattern = isolate(
      ironbloomChapterWorks.halfCast,
      (_, y) => y > 0.2 && y < 0.71 && Math.abs(y - 0.27) > 0.001
    );
    w.merge(pattern, { pos: [0, 0.45, 0.46], rot: [-Math.PI / 2, 0, 0] });
  },
  marks: crewMarks,
  rail(w) {
    for (let i = 0; i <= 20; i++) {
      const x = i * 0.2 - 2;
      w.box(x, 0.834, 0, 0.061, 1.668, 0.072, ink);
      w.drum(x, 1.731, 0, 0.01, 0.213, steel, 5, 0.081);
    }
    for (const y of [0.244, 1.416]) w.box(0, y, 0, 4.091, 0.108, 0.095, iron);
  },
  ribs(w) {
    for (let i = 0; i < 18; i++) {
      const a = (Math.PI * i) / 9;
      const x = Math.sin(a),
        y = Math.cos(a);
      w.box(x * 3.3, y * 3.3, 0, 1.239, 0.225, 1.74, iron, 0, -a);
      w.box(x * 3.089, y * 3.089, 0, 1.135, 0.233, 0.267, steel, 0, -a);
      disc(w, x * 3.079, y * 3.079, 0.143, 0.059, 0.088, copper, 6);
      if (i % 3 === 0) w.box(x * 2.967, y * 2.967, 0, 0.635, 0.055, 0.168, amber, 0, -a);
    }
  },
  clock(w) {
    // The pared-down parcel clock has the Union's 06:06 hand positions.
    const dial = isolate(ironbloomChapterWorks.parcelClock, (x, y, z) => Math.abs(x) < 1.08 && y > 2.44 && z > -0.398);
    w.merge(dial, { pos: [0, -1.775, 0.105], scale: 0.5 });
  },
  desk(w) {
    // Separate desktop, plank inlays, brass frame, and green blotter cleanly
    // so 24-bit depth never Z-fights while keeping the writing plane at y=1.005.
    w.addBeveledBox(0, 0.905, 0, 3.65, 0.152, 1.64, 0.047, cedar);
    w.course(0, 0.798, 0, 3.664, 0.064, 1.656, 0.065, brass);
    // Rolled edge, oak boards and a flush linoleum writing surface.
    for (let i = -4; i <= 4; i++) {
      w.plate(0, 0.985, i * 0.182, 3.511, 0.174, i % 3 ? saddle : cedar, true);
      for (let j = 0; j < 4; j++)
        w.plate(
          -1.307 + 0.871 * j,
          0.989,
          i * 0.182 - 0.062 + j * 0.038,
          0.193 + 0.268 * Math.abs(Math.sin(i + 2 * j)),
          0.004,
          j % 2 ? saddle : cedar,
          true
        );
    }
    w.course(0, 0.986, 0, 2.866, 0.011, 1.372, 0.072, brass);
    w.course(0, 0.999, 0, 2.831, 0.006, 1.341, 0.073, verdigris);
    for (const d of sides) {
      w.plate(0, 1.009, 0.621 * d, 2.676, 0.005, brass, true);
      w.plate(d * 1.344, 1.009, 0, 0.005, 1.232, brass, true);
      w.addCylinder(0, 0.922, 0.816 * d, 0.023, 0.023, 3.559, 10, { ...copper, axis: 'x' });
      for (let j = -4; j <= 4; j++) {
        const x = d * 1.562 + 0.148;
        w.plate(x, 0.993, j * 0.069, 0.11, 0.006, brass, true);
        w.plate(x, 0.993, j * 0.069 + 0.032, 0.053, 0.004, brass, true);
      }
      for (const side of sides) w.drum(d * 1.686, 0.995, side * 0.65, 0.023, 0.009, pewter, 8);
    }
    for (const s of sides) {
      w.box(s * 1.451, 0.409, 0, 0.52, 0.819, 1.395, iron);
      for (let i = 0; i < 3; i++) {
        const x = s * 1.451,
          y = 0.163 + i * 0.262;
        w.addBeveledBox(x, y, 0.705, 0.441, 0.229, 0.08, 0.022, red);
        w.plate(x, y + 0.048, 0.749, 0.193, 0.061, brass);
        w.plate(x, y + 0.048, 0.753, 0.168, 0.042, porcelain);
        w.addPipe(
          [
            [x - 0.112, y - 0.038, 0.739],
            [x - 0.097, y - 0.038, 0.795],
            [x + 0.097, y - 0.038, 0.795],
            [x + 0.112, y - 0.038, 0.739],
          ],
          0.017,
          8,
          brass
        );
      }
    }
  },
  seat(w) {
    for (const side of sides) {
      w.box(side * 0.256, 0.552, -0.077, 0.062, 1.141, 0.065, steel, 0, 0, -0.18);
      w.box(side * 0.256, 0.238, 0.156, 0.062, 0.58, 0.053, iron, 0, 0, -0.646);
      disc(w, side * 0.26, 0.479, 0.058, 0.061, 0.083, brass, 8);
    }
    w.addBeveledBox(0, 0.901, -0.14, 0.532, 0.41, 0.107, 0.055, red);
  },
  cushion(w) {
    w.course(0, -0.037, 0.217, 0.499, 0.074, 0.479, 0.053, orange);
    w.box(0, -0.049, 0.431, 0.441, 0.074, 0.063, iron);
  },
  cap(w) {
    const cap = isolate(ironbloomWorks.tractor, (_, __, ___, motion) => motion === SPIN_PART.PENDULUM);
    w.merge(cap, { pos: [0.415, -1.184, 0], scale: 0.37 });
    // Punched numbers on the existing three studs appear only at close range.
    for (let i = -1; i <= 1; i++) {
      const x = i * 0.059;
      disc(w, x, 0.133, 0.263, 0.027, 0.019, brass);
      for (let n = 0; n < i + 2; n++) w.box(x + (n - (i + 1) * 0.5) * 0.012, 0.133, 0.277, 0.006, 0.021, 0.006, ink);
    }
  },
};

function manifest(w: Workshop, blank: boolean) {
  // Layer page stock, horizontal rules, vertical margins, and ink strokes at
  // distinct Y heights so crossing lines never coplanar Z-fight on 24-bit depth.
  w.course(0, 0, 0, 0.684, 0.062, 0.789, 0.011, porcelain);
  w.course(0, 0.064, 0, 0.68, 0.004, 0.786, 0.016, paper);
  for (let j = 0; j < 4; j++) {
    w.plate(0, 0.014 + j * 0.013, 0.396, 0.649, 0.0025, saddle);
    w.box(0.343, 0.014 + j * 0.013, 0, 0.002, 0.0025, 0.727, cedar);
  }
  w.plate(-0.276, 0.073, 0, 0.004, 0.722, copper, true);
  w.plate(-0.286, 0.073, 0, 0.002, 0.722, copper, true);
  w.plate(0.019, 0.0705, -0.364, 0.393, 0.009, red, true);
  for (let i = 0; i < 13; i++) {
    const z = i * 0.054 - 0.318;
    w.plate(0, 0.0705, z + 0.019, 0.642, 0.005, cedar, true);
    w.drum(0.29, 0.074, z, 0.009, 0.007, iron, 6);
    if (!blank || i !== 10) {
      for (let k = 0; k < 4; k++) {
        const len = 0.076 + 0.033 * Math.sin(k * 4.7 + i * 2.81);
        const x = -0.208 + 0.121 * k;
        // An ink flourish joined to the long cross stroke, cleanly layered above paper.
        const h = 0.011 + 0.006 * Math.cos(7 * k + i);
        w.plate(x, 0.0755, z, len, 0.004, iron, true);
        w.addQuad(
          [x - len * 0.34, 0.0805, z + 0.007],
          [x - len * 0.24, 0.0805, z + 0.007],
          [x - len * 0.066, 0.0805, z - h],
          [x - len * 0.169, 0.0805, z - h],
          iron
        );
        if ((i + k) % 3) w.plate(x + 0.011, 0.078, z - 0.008, 0.003, 0.021, iron, true);
      }
    }
  }
  w.plate(0.251, 0.073, 0, 0.006, 0.725, red, true);
}
function rivet(w: Workshop, x = 0, y = 0, z = 0) {
  w.addCylinder(x, y, z, 0.042, 0.042, 0.19, 16, hot);
  w.drum(x, y + 0.098, z, 0.063, 0.048, light, 16);
  w.drum(x, y + 0.134, z, 0.041, 0.024, hot, 16, 0.063);
}
const fittings: Record<string, (w: Workshop) => void> = {
  rivet,
  ledger(w) {
    w.addBeveledBox(0, 0.026, 0, 1.497, 0.048, 0.866, 0.014, red);
    w.addCylinder(0, 0.059, 0, 0.067, 0.067, 0.881, 14, { ...saddle, axis: 'z' });
    for (const side of sides) {
      w.box(0.357 * side, 0.055, 0, 0.699, 0.103, 0.802, porcelain);
      for (let i = 0; i < 3; i++) w.box(side * 0.361, 0.061 + 0.019 * i, 0.402, 0.68, 0.005, 0.007, cedar);
      for (const z of [-0.377, 0.377]) w.box(side * 0.731, 0.049, z, 0.053, 0.051, 0.108, brass);
    }
    for (let i = -3; i <= 3; i++) {
      const z = i * 0.107;
      w.addPipe(
        [
          [-0.061, 0.147, z],
          [-0.062, 0.188, z],
          [-0.046, 0.218, z],
          [0, 0.231, z],
          [0.046, 0.218, z],
          [0.062, 0.188, z],
          [0.061, 0.147, z],
        ],
        0.011,
        8,
        brass
      );
    }
  },
  page: (w) => manifest(w, false),
  blank: (w) => manifest(w, true),
  pencil(w) {
    w.drum(0, 0.007, 0, 0.005, 0.014, ink, 8, 0.001);
    w.drum(0, 0.025, 0, 0.013, 0.028, porcelain, 8, 0.004);
    w.drum(0, 0.15, 0, 0.013, 0.229, violet, 8);
    w.box(0.005, 0.153, 0.011, 0.002, 0.214, 0.002, porcelain);
    for (const y of [0.259, 0.273]) w.drum(0, y, 0, 0.014, 0.013, brass, 12);
    w.drum(0, 0.286, 0, 0.012, 0.013, red, 12);
  },
  stamp(w) {
    w.addBeveledBox(0, 0.014, 0, 0.174, 0.028, 0.144, 0.007, ink);
    w.addBeveledBox(0, 0.045, 0, 0.171, 0.055, 0.137, 0.012, copper);
    w.plate(0, 0.043, 0.069, 0.124, 0.024, iron);
    for (const d of sides) screw(w, 0.049 * d, 0.043, 0.071, 0.008, 0.63 * d);
    w.drum(0, 0.074, 0, 0.044, 0.027, brass, 20, 0.058);
    w.drum(0, 0.107, 0, 0.022, 0.049, saddle, 16, 0.038);
    w.drum(0, 0.146, 0, 0.03, 0.035, cedar, 16, 0.022);
    w.drum(0, 0.165, 0, 0.037, 0.009, brass, 16);
    ball(w, 0, 0.192, 0, 0.047, saddle);
    w.drum(0, 0.234, 0, 0.019, 0.008, brass, 12);
  },
  kettle(w) {
    const pot = isolate(ironbloomWorks.mess, (_, y) => y > 4.81);
    w.merge(pot, { pos: [0.17, -0.47, 0.151], scale: 0.1 });
    w.drum(0, 0.182, 0, 0.197, 0.014, copper, 24);
    w.drum(0, 0.072, 0, 0.183, 0.011, pewter, 24);
    w.drum(0, 0.266, 0, 0.156, 0.014, iron, 24);
    w.drum(0.335, 0.368, 0, 0.049, 0.029, brass, 16);
    w.drum(0.335, 0.387, 0, 0.036, 0.009, ink, 16);
    w.addCylinder(0, 0.498, -0.03, 0.024, 0.024, 0.171, 12, { ...saddle, axis: 'x' });
    for (const d of sides) disc(w, d * 0.145, 0.224, 0.096, 0.014, 0.033, steel);
  },
  mallet(w) {
    w.drum(0, 0.183, 0, 0.027, 0.418, cedar, 12, 0.032);
    w.drum(0, 0.031, 0, 0.036, 0.024, iron, 12);
    w.drum(0, 0.332, 0, 0.036, 0.035, brass, 12);
    w.addCylinder(0, 0.389, 0, 0.051, 0.051, 0.209, 10, { ...steel, axis: 'x' });
    w.addBeveledBox(0.095, 0.389, 0, 0.073, 0.124, 0.124, 0.017, iron);
  },
  die(w) {
    w.course(0, 0, 0, 0.499, 0.032, 0.344, 0.047, ink);
    w.course(0, 0.031, 0, 0.485, 0.19, 0.338, 0.037, steel);
    w.course(0, 0.218, 0, 0.497, 0.039, 0.349, 0.041, pewter);
    w.plate(0, 0.13, 0.172, 0.23, 0.094, iron);
    for (let i = -2; i <= 2; i++) w.plate(i * 0.04, 0.131, 0.175, 0.017, 0.056, ink);
    for (const d of sides) {
      disc(w, 0.173 * d, 0.123, 0.167, 0.036, 0.023, copper, 16);
      disc(w, 0.173 * d, 0.123, 0.18, 0.028, 0.009, ink, 16);
      w.drum(d * 0.124, 0.267, 0, 0.029, 0.027, brass);
      for (const e of sides) w.drum(0.186 * d, 0.261, 0.115 * e, 0.022, 0.013, iron, 6);
    }
    w.addPipe(
      [
        [-0.125, 0.261, 0],
        [-0.125, 0.334, 0],
        [-0.104, 0.364, 0],
        [0.104, 0.364, 0],
        [0.125, 0.334, 0],
        [0.125, 0.261, 0],
      ],
      0.018,
      10,
      brass
    );
    w.addCylinder(0, 0.364, 0, 0.023, 0.023, 0.161, 12, { ...ink, axis: 'x' });
  },
  clamp(w) {
    w.addPipe(
      [
        [-0.131, 0.168, 0],
        [-0.131, -0.092, 0],
        [-0.111, -0.132, 0],
        [-0.071, -0.156, 0],
        [0.071, -0.156, 0],
        [0.111, -0.132, 0],
        [0.131, -0.092, 0],
        [0.131, 0.168, 0],
      ],
      0.052,
      12,
      steel
    );
    for (const d of sides) {
      w.addBeveledBox(d * 0.131, 0.148, 0, 0.118, 0.069, 0.128, 0.017, hot);
      w.addBeveledBox(d * 0.131, 0.088, 0, 0.129, 0.124, 0.141, 0.023, pewter);
      rim(w, d * 0.131, 0.079, 0.074, 0.04, 0.007, brass, 18);
      disc(w, d * 0.131, 0.079, 0.072, 0.034, 0.008, ink, 20);
      w.drum(d * 0.131, 0.017, 0, 0.061, 0.029, copper, 16);
    }
  },
  forge(w) {
    w.addBeveledBox(0, 0.526, 0, 2.64, 0.179, 1.272, 0.047, iron);
    w.addCylinder(0, 0.399, 0, 0.091, 0.091, 1.263, 12, { ...ink, axis: 'z' });
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      w.box(0.179 * Math.cos(a), 0.399 + 0.179 * Math.sin(a), 0.729, 0.154, 0.029, 0.04, brass, 0, a);
    }
    for (let j = -3; j <= 3; j++) screw(w, j * 0.367, 0.524, 0.638, 0.029, 0.31 * j);
    for (const side of sides) {
      disc(w, 0, 0.399, 0.591 * side, 0.394, 0.181, ink);
      disc(w, 0, 0.399, 0.671 * side, 0.277, 0.103, copper);
      disc(w, 0, 0.399, 0.71 * side, 0.101, 0.123, steel);
      w.box(1.239 * side, 1.396, 0, 0.065, 2.033, 0.069, brass);
      w.box(1.03 * side, 0.314, 0, 0.084, 0.631, 0.395, steel);
    }
    w.course(-0.437, 0.614, 0, 1.241, 0.24, 0.866, 0.126, red);
    w.course(-0.437, 0.851, 0, 1.133, 0.038, 0.795, 0.128, hot);
    for (let i = 0; i < 6; i++) for (const side of sides) rivet(w, -0.887 + i * 0.184, 0.981, side * 0.178);
    w.box(0.584, 0.714, 0, 0.593, 0.18, 0.342, steel);
    w.box(0.584, 0.897, 0, 0.237, 0.206, 0.209, iron);
    w.box(0.584, 1.021, 0, 0.651, 0.108, 0.232, steel);
  },
  canopy(w) {
    for (const side of sides) {
      w.box(0, 0, side * 0.437, 2.839, 0.059, 0.987, side < 0 ? orange : porcelain, 0, 0, 0.339 * side);
      w.box(0, -0.176, side * 0.891, 2.847, 0.128, 0.044, red);
    }
  },
  // Reuse the cart from the home yard without the paving slab and
  // straight rails baked into its lot. Turn its stock wheels separately.
  cartHopper(w) {
    w.merge(isolate(ironbloomWorks.cart, (_, y, z) => y > 1.07 && !axleFace(z)));
  },
  slagBarge(w) {
    // Industrial canal barge carrying glowing molten foundry slag.
    w.addBeveledBox(0, 0.31, 0, 4.7, 0.62, 2.15, 0.09, iron);
    w.addBeveledBox(2.42, 0.36, 0, 0.56, 0.52, 1.72, 0.08, steel);
    for (const s of sides) {
      w.box(0, 0.64, s * 1.04, 4.64, 0.14, 0.14, copper);
      w.box(0.35, 0.84, s * 0.82, 2.86, 0.34, 0.16, red);
    }
    for (const x of [-1.08, 1.78]) w.box(x, 0.84, 0, 0.16, 0.34, 1.76, red);
    w.box(0.35, 0.72, 0, 2.68, 0.14, 1.48, ink);
    w.box(0.35, 0.82, 0, 2.48, 0.12, 1.28, hot);
    for (let i = -2; i <= 2; i++) w.box(0.35 + i * 0.44, 0.89, 0.18 * Math.sin(i * 2.1), 0.28, 0.07, 0.48, amber);
    w.addBeveledBox(-1.74, 1.04, 0, 0.96, 0.92, 1.32, 0.06, steel);
    w.box(-1.74, 1.54, 0, 1.08, 0.1, 1.44, red);
    w.plate(-1.24, 1.18, 0, 0.04, 0.44, amber);
    w.box(-1.25, 1.18, 0, 0.04, 0.34, 0.88, lens);
    w.drum(-1.92, 1.88, -0.34, 0.12, 0.68, ink, 8, 0.15);
    w.drum(-1.92, 2.14, -0.34, 0.15, 0.1, brass, 8);
  },
  cartWheel(w) {
    w.merge(
      isolate(ironbloomWorks.cart, (x, _, z) => x > 0 && z > 0 && axleFace(z)),
      -1.49,
      -0.91,
      -1.11
    );
    // Crisp spoked rim, hub bolts and an index lug make wheel roll unmistakable.
    rim(w, 0, 0, 0.232, 0.515, 0.036, brass, 18);
    rim(w, 0, 0, 0.218, 0.602, 0.022, pewter, 18);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const spoke = i === 0 ? porcelain : i === 3 ? amber : brass;
      w.box(Math.cos(a) * 0.34, Math.sin(a) * 0.34, 0.252, 0.35, 0.072, 0.056, spoke, 0, a);
      disc(w, Math.cos(a) * 0.515, Math.sin(a) * 0.515, 0.264, 0.038, 0.038, i === 0 ? amber : steel, 6);
    }
    disc(w, 0, 0, 0.382, 0.155, 0.052, brass, 8);
    disc(w, 0, 0, 0.404, 0.078, 0.038, ink, 6);
  },
  track(w) {
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24;
      const x = Math.sin(a),
        z = Math.cos(a);
      w.box(x * 4.68, 0.034, z * 4.68, 0.177, 0.069, 1.908, cedar, a);
      for (const r of [4.096, 5.448]) {
        w.box(x * r, 0.081, z * r, r * 0.132, 0.092, 0.081, steel, a);
        w.box(x * r, 0.131, z * r, 0.127, 0.022, 0.134, i % 4 ? iron : amber, a);
      }
    }
  },
  reel(w) {
    rim(w, 0, 0, 0.041, 0.301, 0.018, brass, 32);
    rim(w, 0, 0, -0.038, 0.301, 0.016, steel, 32);
    disc(w, 0, 0, 0, 0.198, 0.054, ink, 32);
    disc(w, 0, 0, 0.028, 0.162, 0.012, iron, 28);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      w.addBeveledBox(0.181 * Math.cos(a), 0.181 * Math.sin(a), 0.042, 0.232, 0.039, 0.024, 0.008, {
        ...pewter,
        rot: [0, 0, a],
      });
      disc(w, 0.277 * Math.cos(a), 0.277 * Math.sin(a), 0.056, 0.017, 0.014, copper, 8);
    }
    disc(w, 0, 0, 0.027, 0.087, 0.11, brass, 18);
    disc(w, 0, 0, 0.086, 0.061, 0.029, iron, 12);
    screw(w, 0, 0, 0.103, 0.032, -0.499);
  },
  projector(w) {
    w.course(0, 0, 0, 0.977, 0.097, 0.682, 0.073, ink);
    w.course(0, 0.094, 0, 0.795, 1.033, 0.547, 0.059, verdigris);
    for (let i = -2; i <= 2; i++) w.plate(0, 0.379 + i * 0.075, 0.276, 0.613, 0.037, ink);
    w.addBeveledBox(0, 1.317, 0, 1.073, 0.659, 0.737, 0.081, iron);
    w.addBeveledBox(0, 1.322, 0.364, 0.886, 0.502, 0.039, 0.014, verdigris);
    for (const d of sides) {
      w.beam([0, 1.431, 0.099], [d * 0.484, 1.932, 0.102], 0.12, steel);
      disc(w, d * 0.484, 1.932, 0.203, 0.072, 0.319, copper, 16);
      disc(w, d * 0.217, 1.438, 0.403, 0.069, 0.059, brass, 16);
      disc(w, d * 0.217, 1.438, 0.443, 0.026, 0.027, ink);
      w.beam([d * 0.576, 1.935, 0.363], [d * 0.214, 1.438, 0.417], 0.023, ink);
      for (const side of sides) screw(w, d * 0.389, 1.319 + side * 0.18, 0.388, 0.021, d * side * 0.731);
    }
    w.box(0, 1.412, 0.41, 0.433, 0.021, 0.029, ink);
    w.plate(0, 1.186, 0.391, 0.404, 0.085, ink);
    for (let i = -2; i <= 2; i++) w.plate(i * 0.073, 1.181, 0.397, 0.029, 0.058, i < 2 ? amber : steel);
    disc(w, 0, 1.28, -0.511, 0.191, 0.393, brass, 20);
    disc(w, 0, 1.28, -0.703, 0.23, 0.08, ink, 20);
    disc(w, 0, 1.28, -0.752, 0.163, 0.023, light, 20);
  },
  timePress(w) {
    w.addBeveledBox(0, 0, 0, 1.05, 0.469, 0.319, 0.047, brass);
    w.addBeveledBox(0, 0, 0.163, 0.979, 0.369, 0.043, 0.019, steel);
    w.addBeveledBox(0, -0.081, 0.184, 0.847, 0.079, 0.048, 0.017, ink);
    w.box(0, -0.127, 0.217, 0.893, 0.039, 0.134, copper);
    for (let j = -3; j <= 3; j++) w.plate(j * 0.094, 0.071, 0.189, 0.052, 0.085, Math.abs(j) < 3 ? ink : amber);
    for (const d of sides) screw(w, d * 0.414, 0.102, 0.19, 0.035, 0.474 * d);
  },
  wedge(w) {
    w.course(0, 0, 0, 0.197, 0.028, 0.254, 0.021, iron);
    w.course(0, 0.028, 0, 0.112, 0.116, 0.145, 0.027, steel);
    w.course(0, 0.144, 0, 0.204, 0.032, 0.252, 0.021, brass);
    disc(w, 0, 0.087, 0.081, 0.047, 0.033, ink, 10);
    screw(w, 0, 0.087, 0.105, 0.034, 0.611);
    w.plate(0, 0.177, 0, 0.168, 0.173, saddle, true);
  },
  boltTray(w) {
    w.course(0, 0, 0, 0.559, 0.087, 0.529, 0.038, cedar);
    w.course(0, 0.086, 0, 0.509, 0.006, 0.475, 0.022, ink);
    for (const d of sides) {
      w.box(0.268 * d, 0.091, 0, 0.023, 0.038, 0.438, brass);
      w.box(0, 0.09, d * 0.246, 0.471, 0.036, 0.021, copper);
    }
  },
  letter(w) {
    w.course(0, 0, 0, 0.078, 0.036, 0.123, 0.007, iron);
    w.course(0, 0.036, 0, 0.074, 0.019, 0.118, 0.009, brass);
    w.plate(0, 0.057, 0, 0.059, 0.101, ink, true);
  },
  photo(w) {
    w.box(0, 0.012, 0, 0.272, 0.024, 0.33, paper);
    w.plate(0, 0.0265, 0, 0.243, 0.298, saddle, true);
    w.plate(0, 0.029, 0, 0.232, 0.29, copper, true);
    for (const d of sides) {
      w.plate(0.071 * d, 0.0365, 0.003, 0.023, 0.061, ink, true);
      w.plate(0.049 * d, 0.0365, 0.076, 0.014, 0.047, brass, true);
      w.plate(0.084 * d, 0.0365, 0.113, 0.026, 0.046, steel, true);
    }
    w.plate(0, 0.0315, 0.1, 0.169, 0.066, iron, true);
    w.plate(0, 0.034, -0.01, 0.118, 0.149, iron, true);
    w.drum(0, 0.039, 0, 0.045, 0.009, ink, 10);
    w.drum(0, 0.046, 0, 0.03, 0.01, brass, 16);
    w.drum(0, 0.053, 0, 0.017, 0.006, ink, 16);
    w.drum(-0.006, 0.058, -0.006, 0.006, 0.006, light, 8);
  },
};

export function ironbloomModels(models: ModelMap) {
  for (const [name, make] of Object.entries({ ...people, ...shop, ...fittings }))
    install(models, 'ibFilm_' + name, make);
}
