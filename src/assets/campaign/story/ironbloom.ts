import {
  Workshop,
  install,
  paint,
  ink,
  iron,
  steel,
  glass,
  porcelain,
  copper,
  brass,
  amber,
  mint,
  light,
  cedar,
  type Paint,
} from '../../environment/workshop.js';
import { buildMachinePerson } from '../machinePeople.js';
import type { ModelMap } from '../../models.js';

const orange = paint([0.86, 0.235, 0.06]),
  enamel = paint([0.094, 0.33, 0.218]),
  red = paint([0.44, 0.101, 0.044]),
  hot = paint([1, 0.22, 0.033], 1.35),
  paper = paint([0.96, 0.855, 0.64], 0.06),
  violet = paint([0.24, 0.072, 0.38]),
  chalk = paint([0.96, 0.946, 0.85], 0.17),
  lens = paint([0.28, 1, 1], 1.14);
const sides = [-1, 1];

function disc(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, d, n, { ...m, axis: 'z' });
}

function badge(w: Workshop) {
  w.box(0, 0, 0, 0.48, 0.265, 0.04, brass);
  for (const s of sides) disc(w, 0.202 * s, 0, 0.023, 0.018, 0.02, copper, 6);
  w.box(-0.052, 0, 0.029, 0.036, 0.19, 0.018, ink);
  w.box(-0.14, 0.043, 0.029, 0.036, 0.13, 0.018, ink);
  w.box(-0.096, -0.019, 0.03, 0.13, 0.036, 0.018, ink);
  w.box(0.086, 0.075, 0.03, 0.139, 0.036, 0.018, ink);
  w.box(0.089, -0.008, 0.03, 0.037, 0.181, 0.018, ink, 0, -0.4);
}

function hand(w: Workshop, m: Paint) {
  // The palm lies flat over the work, fingers extend toward +Z.
  w.addBeveledBox(0, 0, -0.12, 0.255, 0.127, 0.23, 0.03, iron);
  w.course(0, 0.035, -0.11, 0.259, 0.045, 0.19, 0.037, m);
  w.box(0, 0, -0.43, 0.174, 0.14, 0.43, ink);
  w.course(0, -0.1, -0.48, 0.24, 0.215, 0.42, 0.055, m);
  for (const z of [-0.262, -0.323]) w.box(0, 0, z, 0.24, 0.208, 0.035, brass);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.086;
    w.addCylinder(x, 0, 0, 0.058, 0.058, 0.069, 8, { ...ink, axis: 'x' });
    w.box(x, 0.008, 0.073, 0.072, 0.081, 0.095, steel);
    w.box(x, -0.016, 0.158, 0.068, 0.071, 0.093, brass, 0, 0, 0.45);
  }
  w.box(-0.15, -0.009, -0.025, 0.072, 0.08, 0.16, m, -0.37);
  w.box(-0.16, -0.054, 0.066, 0.078, 0.087, 0.085, steel);
}

// Scaffolding and furnace hands have a single round lens. This is the
// same face in both of the photographs that the die cutters compare.
function shiftHand(w: Workshop, coat: Paint, hat: Paint) {
  for (const d of sides) {
    w.course(d * 0.169, 0, 0.063, 0.253, 0.127, 0.389, 0.049, ink);
    w.box(d * 0.169, 0.423, 0, 0.164, 0.692, 0.196, steel);
    w.course(d * 0.169, 0.157, 0, 0.204, 0.229, 0.231, 0.029, coat);
    disc(w, d * 0.169, 0.485, 0.087, 0.079, 0.069, brass, 8);
    w.box(d * 0.389, 0.982, 0, 0.162, 0.622, 0.219, iron);
    w.course(d * 0.391, 1.115, 0, 0.212, 0.255, 0.293, 0.064, coat);
    w.box(d * 0.389, 0.698, 0.058, 0.168, 0.152, 0.209, ink);
    w.box(d * 0.389, 0.824, 0, 0.191, 0.048, 0.262, brass);
  }
  w.course(0, 0.683, 0, 0.564, 0.351, 0.422, 0.064, iron);
  w.course(0, 0.955, 0, 0.668, 0.435, 0.47, 0.086, coat);
  for (let i = -2; i <= 2; i++) w.box(i * 0.067, 1.067, 0.232, 0.033, 0.119, 0.031, ink);
  w.box(-0.162, 1.243, 0.242, 0.164, 0.069, 0.019, porcelain);
  w.course(0, 1.366, 0, 0.397, 0.381, 0.389, 0.067, iron);
  disc(w, 0, 1.546, 0.195, 0.135, 0.096, ink);
  disc(w, 0, 1.546, 0.239, 0.092, 0.041, brass);
  disc(w, 0, 1.546, 0.262, 0.058, 0.032, amber);
  w.drum(0, 1.713, 0.059, 0.265, 0.055, hat, 10);
  w.drum(0, 1.791, 0, 0.178, 0.129, hat, 10, 0.251);
  w.box(0, 1.816, 0, 0.048, 0.101, 0.369, steel);
}

const people: Record<string, (w: Workshop) => void> = {
  scaffolder: (w) => shiftHand(w, steel, brass),
  shopHand: (w) => shiftHand(w, orange, orange),
  fitterHand: (w) => shiftHand(w, enamel, porcelain),
  phoneArm(w) {
    // The elbow folds back toward the earpiece.
    w.beam([0, 0, 0], [0.094, -0.206, 0.289], 0.096, enamel);
    disc(w, 0.095, -0.203, 0.282, 0.091, 0.098, copper);
    w.beam([0.098, -0.202, 0.284], [0.043, 0.362, 0.357], 0.079, steel);
    w.box(0.055, 0.338, 0.369, 0.139, 0.167, 0.117, ink);
    for (let j = -1; j <= 1; j++) w.box(0.023, 0.342 + j * 0.044, 0.414, 0.145, 0.03, 0.057, brass);
  },
  employeeTag(w) {
    w.box(0, 0, 0, 0.48, 0.265, 0.04, brass);
    w.box(0, 0, 0.024, 0.407, 0.218, 0.028, copper);
    disc(w, -0.122, 0, 0.038, 0.069, 0.019, iron);
    for (let i = -1; i <= 1; i++) w.box(0.063, 0.045 * i, 0.047, 0.199, 0.016, 0.013, porcelain);
  },
  token(w) {
    disc(w, 0, 0, 0, 0.311, 0.081, iron, 16);
    disc(w, 0, 0, 0.037, 0.273, 0.037, brass, 16);
    disc(w, 0, 0, 0.058, 0.241, 0.012, copper, 16);
  },

  badge,
  glove: (w) => hand(w, orange),
  clerk: (w) => hand(w, enamel),
  fitter: (w) => hand(w, ink),
  venn(w) {
    w.course(0, 0.7, 0, 0.62, 0.68, 0.45, 0.123, enamel);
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
    w.addBeveledBox(0, 0.12, 0, 0.33, 0.69, 0.296, 0.052, iron);
    w.addBeveledBox(0, 0.14, 0.069, 0.34, 0.699, 0.23, 0.057, porcelain);
    for (const s of sides) {
      disc(w, 0.117 * s, 0.258, 0.195, 0.068, 0.083, copper);
      disc(w, 0.117 * s, 0.258, 0.232, 0.052, 0.04, brass);
      disc(w, 0.117 * s, 0.258, 0.255, 0.033, 0.016, amber);
      for (let i = 0; i < 4; i++) w.box(0.172 * s, 0.323 - i * 0.041, -0.034, 0.018, 0.021, 0.1, ink);
    }
    disc(w, 0, -0.063, 0.186, 0.159, 0.082, brass, 16);
    disc(w, 0, -0.063, 0.229, 0.139, 0.013, porcelain, 16);
    for (let i = -2; i <= 2; i++)
      for (let j = -2; j <= 2; j++)
        if (i * i + j * j <= 4) disc(w, i * 0.035, -0.063 + j * 0.035, 0.24, 0.009, 0.012, iron, 6);
  },
  sleeve(w) {
    disc(w, 0, 0, 0, 0.099, 0.188, brass);
    disc(w, 0, 0, 0.091, 0.07, 0.04, iron);
    w.box(0, -0.18, 0, 0.079, 0.36, 0.082, enamel);
    disc(w, 0, -0.355, 0, 0.075, 0.147, ink);
    w.box(0, -0.524, 0.064, 0.089, 0.349, 0.08, steel, 0, 0, -0.365);
    w.box(0, -0.47, 0.048, 0.128, 0.18, 0.127, enamel, 0, 0, -0.365);
    w.box(0, -0.735, 0.14, 0.147, 0.16, 0.106, ink);
    for (let i = -1; i <= 1; i++) {
      w.box(i * 0.05, -0.842, 0.139, 0.04, 0.098, 0.047, brass);
      w.box(i * 0.05, -0.906, 0.166, 0.037, 0.064, 0.049, iron, 0, 0, -0.49);
    }
  },
  spindle(w) {
    w.box(0, -0.292, 0, 0.066, 0.584, 0.072, steel);
    w.drum(0, -0.154, 0, 0.066, 0.308, enamel);
    disc(w, 0, -0.341, 0.023, 0.068, 0.118, brass);
    w.course(0, -0.69, 0.055, 0.141, 0.114, 0.28, 0.034, ink);
    w.box(0, -0.559, 0, 0.097, 0.099, 0.093, copper);
  },
  key(w) {
    disc(w, 0, 0, 0, 0.109, 0.035, brass);
    disc(w, 0, 0, 0.021, 0.073, 0.045, ink);
    w.box(0, -0.27, 0, 0.045, 0.425, 0.045, brass);
    for (const y of [-0.435, -0.369]) w.box(0.047, y, 0, 0.132, 0.04, 0.049, brass);
  },
  phone(w) {
    w.addBeveledBox(0, 0, 0, 0.103, 0.502, 0.114, 0.028, ink);
    for (const s of sides) {
      w.box(0.047, 0.247 * s, 0, 0.156, 0.112, 0.139, iron);
      w.addCylinder(0.14, 0.247 * s, 0, 0.114, 0.103, 0.095, 12, { ...ink, axis: 'x' });
    }
  },
  tack(w) {
    w.course(0, -0.047, 0, 0.416, 0.109, 0.451, 0.071, ink);
    w.course(0, 0.041, 0, 0.465, 0.119, 0.464, 0.064, porcelain);
    w.course(0, 0.146, 0, 0.382, 0.053, 0.386, 0.057, paper);
    w.box(0, 0.061, 0.235, 0.356, 0.167, 0.104, iron);
    for (let i = -1; i <= 1; i++) {
      disc(w, 0.104 * i, 0.066, 0.296, 0.052, 0.046, ink);
      disc(w, 0.104 * i, 0.066, 0.32, 0.036, 0.019, lens);
    }
    for (const s of sides) {
      w.drum(s * 0.135, 0.119, -0.206, 0.053, 0.252, steel);
      for (let i = 0; i < 5; i++) w.drum(s * 0.135, 0.13 + i * 0.018, -0.206, 0.061, 0.011, porcelain);
      w.drum(s * 0.135, 0.235, -0.206, 0.065, 0.019, copper);
      for (const z of [-0.128, 0.128])
        w.addCylinder(s * 0.224, 0.016, z, 0.071, 0.071, 0.073, 10, { ...iron, axis: 'x' });
    }
    w.drum(0, 0.201, 0.017, 0.093, 0.044, copper);
    w.drum(0, 0.26, 0.017, 0.066, 0.084, amber);
    w.drum(0, 0.307, 0.017, 0.057, 0.016, light);
  },
  foot(w) {
    w.beam([0, 0, 0], [0.135, 0.034, 0.029], 0.071, iron);
    w.beam([0.124, 0.049, 0.028], [0.211, -0.115, 0.119], 0.102, orange);
    disc(w, 0.136, 0.021, 0.037, 0.069, 0.14, ink, 8);
    disc(w, 0.136, 0.021, 0.12, 0.035, 0.022, brass, 8);
    w.beam([0.199, -0.095, 0.094], [0.232, -0.282, 0.164], 0.055, steel);
    w.drum(0.233, -0.259, 0.16, 0.049, 0.047, ink, 6, 0.066);
  },
  wires(w) {
    for (let i = -1; i <= 1; i++) {
      w.beam([0, i * 0.017, 0], [0.073, -0.045, 0.054 * i], 0.018, ink);
      w.beam([0.073, -0.045, 0.054 * i], [0.15 + i * 0.022, -0.165, 0.026 * i], 0.015, i === 0 ? red : iron);
      w.box(0.156 + i * 0.023, -0.17, 0.026 * i, 0.012, 0.034, 0.012, copper);
    }
  },
  pincer(w) {
    w.beam([0, 0, 0], [0, -0.08, 0.137], 0.056, iron);
    w.box(0, -0.092, 0.207, 0.084, 0.081, 0.166, orange, 0, 0, 0.13);
    disc(w, 0, -0.104, 0.305, 0.046, 0.054, ink, 8);
    for (const s of sides) w.box(0.032 * s, -0.104, 0.367, 0.022, 0.035, 0.121, steel, -0.13 * s);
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
    disc(w, 0, 1.65, 0.198, 0.151, 0.118, ink);
    disc(w, 0, 1.65, 0.257, 0.112, 0.049, brass);
    disc(w, 0, 1.65, 0.287, 0.071, 0.037, amber);
    for (const s of sides) {
      w.box(0.181 * s, 0.34, 0, 0.19, 0.68, 0.22, red);
      w.course(0.181 * s, 0, 0.06, 0.264, 0.18, 0.406, 0.048, steel);
      w.box(0.43 * s, 1.128, 0, 0.175, 0.61, 0.289, ink);
      w.box(0.43 * s, 0.852, 0, 0.185, 0.087, 0.29, porcelain);
      w.box(0.43 * s, 0.732, 0.016, 0.172, 0.182, 0.194, iron);
    }
  },
};

// A split bearing in the archive film, the cooling bed and the final crossing.
// A second arc has the crew marks cast individually into the brass.
function arc(w: Workshop, marked: boolean) {
  const n = marked ? 40 : 20;
  for (let i = 0; i < n; i++) {
    const a = ((i + 0.5) * Math.PI) / 20,
      x = Math.cos(a),
      y = Math.sin(a);
    w.box(x, y, 0, 0.242, 0.178, 0.284, marked ? brass : iron, 0, a);
    w.box(x * 1.122, y * 1.122, 0, 0.054, 0.184, 0.316, marked ? copper : steel, 0, a);
    w.box(x * 0.89, y * 0.89, 0, 0.047, 0.147, 0.307, marked ? amber : ink, 0, a);
    if (marked) {
      w.box(x, y, 0.144, 0.164, 0.126, 0.023, iron, 0, a);
      for (let j = -1; j <= 1; j++) {
        const offset = 0.037 * j;
        w.box(x - offset * y, y + offset * x, 0.162, 0.121 - 0.027 * ((i + j + 1) % 3), 0.018, 0.017, light, 0, a);
      }
    } else if (i % 2 === 0) w.box(x, y, 0.158, 0.31, 0.047, 0.057, copper, 0, a);
  }
}

const shop: Record<string, (w: Workshop) => void> = {
  wheel(w) {
    disc(w, 0, 0, 0, 1, 0.45, iron, 32);
    disc(w, 0, 0, 0.21, 0.946, 0.111, steel, 32);
    disc(w, 0, 0, 0.264, 0.842, 0.054, ink, 32);
    disc(w, 0, 0, 0.283, 0.791, 0.054, red, 24);
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * i) / 6,
        x = Math.cos(a),
        y = Math.sin(a);
      w.box(x * 0.555, y * 0.555, 0.326, 0.49, 0.076, 0.105, orange, 0, a);
      disc(w, x * 0.89, y * 0.89, 0.276, 0.031, 0.049, brass, 6);
    }
    disc(w, 0, 0, 0.35, 0.39, 0.166, copper, 16);
    disc(w, 0, 0, 0.43, 0.306, 0.086, ink);
    disc(w, 0, 0, 0.489, 0.172, 0.144, steel, 8);
    for (let i = 0; i < 6; i++)
      disc(w, 0.245 * Math.cos((i * Math.PI) / 3), 0.245 * Math.sin((i * Math.PI) / 3), 0.485, 0.037, 0.082, brass, 6);
  },
  hook(w) {
    w.box(0, 4, 0, 0.043, 8, 0.049, ink);
    disc(w, 0, 0, 0, 0.292, 0.187, red, 16);
    disc(w, 0, 0, 0.095, 0.226, 0.08, orange);
    disc(w, 0, 0, 0.16, 0.095, 0.08, ink, 8);
    w.box(0, -0.293, 0, 0.187, 0.22, 0.184, brass);
    w.beam([0, -0.361, 0], [-0.148, -0.529, 0], 0.098, iron);
    w.beam([-0.148, -0.529, 0], [-0.049, -0.726, 0], 0.106, iron);
    w.beam([-0.049, -0.726, 0], [0.149, -0.662, 0], 0.115, steel);
    w.beam([0.149, -0.662, 0], [0.164, -0.536, 0], 0.076, steel);
  },
  bed(w) {
    w.course(0, 0, 0, 8.21, 0.137, 3.8, 0.33, iron);
    for (let i = -6; i <= 6; i++) {
      const x = i * 0.59;
      w.box(x, 0.133, 0, 0.549, 0.061, 3.31, i % 3 ? steel : copper);
      for (const z of [-1.41, 1.41]) w.drum(x, 0.168, z, 0.062, 0.022, brass, 6);
    }
    for (const s of sides) w.box(0, 0.143, 1.724 * s, 7.88, 0.042, 0.082, amber);
  },
  door(w) {
    // Local pivot at the lower hinge. At 90° pitch the back is the road.
    w.box(0, 3.5, 0, 3.43, 7, 0.46, iron);
    for (const s of sides) {
      w.box(1.54 * s, 3.5, 0.17, 0.354, 7, 0.53, red);
      w.box(1.53 * s, 3.5, 0.45, 0.073, 6.68, 0.056, brass);
      w.box(1.54 * s, 3.5, -0.237, 0.101, 6.93, 0.025, porcelain);
    }
    for (let i = 0; i < 4; i++) {
      const y = 0.897 + i * 1.7;
      w.box(0, y, 0.239, 2.67, 1.52, 0.136, red);
      w.beam([-1.27, y - 0.68, 0.328], [1.27, y + 0.68, 0.328], 0.154, copper);
      w.box(0, y + 0.78, 0.344, 2.83, 0.147, 0.195, steel);
      for (const s of sides) disc(w, 1.167 * s, y + 0.778, 0.441, 0.061, 0.044, brass, 6);
    }
    w.box(0, 0.209, 0.402, 3.429, 0.418, 0.197, ink);
    for (let i = -4; i <= 4; i++) w.box(i * 0.359, 0.209, 0.512, 0.169, 0.392, 0.048, brass, 0, -0.451);
  },
  block(w) {
    w.addBeveledBox(0, 0.65, 0, 3, 1.3, 3, 0.108, iron);
    w.course(0, 0.12, 0, 3.03, 0.071, 3.03, 0.082, mint);
    for (const side of sides) {
      w.box(side * 1.255, 0.662, 0, 0.117, 1.251, 3.019, steel);
      for (const z of [-1.218, 1.218]) w.drum(side * 1.255, 1.32, z, 0.101, 0.115, brass, 8);
    }
  },
  wall(w) {
    w.box(0, 3, -0.206, 8, 6, 0.412, iron);
    for (let i = -2; i <= 2; i++) {
      const x = 1.545 * i;
      w.box(x, 3, 0, 1.414, 5.831, 0.106, i % 2 ? red : ink);
      for (let j = 0; j < 3; j++) {
        const y = 0.473 + 1.77 * j;
        w.box(x, y + 0.627, 0.041, 1.218, 1.387, 0.1, iron);
        w.box(x, y + 1.081, 0.097, 1.087, 0.277, 0.065, j === 2 ? amber : glass);
        for (let k = -1; k <= 1; k++) w.box(x, y + 0.426 + 0.16 * k, 0.128, 1.028, 0.08, 0.173, ink);
      }
    }
    for (const s of sides) {
      w.box(s * 3.91, 3, 0.115, 0.18, 6, 0.399, copper);
      w.box(0, 3 + 2.57 * s, 0.223, 8, 0.167, 0.233, steel);
    }
  },
  mold: (w) => arc(w, false),
  ring: (w) => arc(w, true),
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
    disc(w, 0, 0, 0, 0.53, 0.193, copper, 24);
    disc(w, 0, 0, 0.104, 0.487, 0.092, ink, 24);
    disc(w, 0, 0, 0.151, 0.433, 0.029, paper, 24);
    for (let i = 0; i < 24; i++) {
      const a = (i * Math.PI) / 12;
      w.box(0.381 * Math.sin(a), 0.381 * Math.cos(a), 0.167, 0.018, i % 2 ? 0.042 : 0.089, 0.017, iron, 0, -a);
    }
    w.beam([0, 0, 0.189], [-0.02, -0.214, 0.189], 0.045, ink);
    w.beam([0, 0, 0.206], [0.196, 0.266, 0.206], 0.031, red);
    disc(w, 0, 0, 0.212, 0.044, 0.058, brass);
  },
  desk(w) {
    w.course(0, 0.85, 0, 3.65, 0.15, 1.64, 0.121, cedar);
    w.box(0, 0.834, 0, 3.664, 0.071, 1.656, brass);
    for (const s of sides) {
      w.box(s * 1.451, 0.409, 0, 0.52, 0.819, 1.395, iron);
      for (let i = 0; i < 3; i++) {
        w.box(s * 1.451, 0.163 + i * 0.262, 0.705, 0.441, 0.229, 0.08, red);
        w.box(s * 1.451, 0.191 + i * 0.262, 0.762, 0.158, 0.037, 0.058, brass);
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
    w.drum(0, 0.029, 0.14, 0.236, 0.041, ink, 14, 0.236, 0.88);
    w.drum(0, 0.092, 0, 0.234, 0.133, enamel, 14, 0.223);
    w.drum(0, 0.132, 0, 0.261, 0.123, enamel, 14, 0.244);
    w.drum(0, 0.206, 0, 0.094, 0.054, enamel, 14, 0.26);
    w.drum(0, 0.059, 0, 0.232, 0.063, iron, 14);
    for (let i = -1; i <= 1; i++) {
      disc(w, i * 0.075, 0.119, 0.241 - i * i * 0.011, 0.036, 0.029, copper);
      disc(w, i * 0.075, 0.119, 0.254 - i * i * 0.011, 0.028, 0.011, brass);
      for (let j = 0; j < 2 + i; j++)
        w.box(i * 0.075 + (j - (1 + i) * 0.5) * 0.011, 0.119, 0.262 - i * i * 0.011, 0.005, 0.027, 0.005, iron);
    }
  },
};

function manifest(w: Workshop, blank: boolean) {
  w.box(0, 0.037, 0, 0.684, 0.073, 0.789, paper);
  for (let i = 0; i < 13; i++) {
    const z = i * 0.054 - 0.318;
    w.plate(0, 0.076, z + 0.019, 0.642, 0.005, cedar, true);
    w.drum(0.29, 0.077, z, 0.009, 0.007, iron, 6);
    if (!blank || i !== 10) {
      for (let k = 0; k < 4; k++) {
        const len = 0.094 + 0.024 * Math.sin(k * i + 1);
        w.box(-0.221 + 0.125 * k, 0.079, z, len, 0.004, 0.009, iron, -0.049 * Math.sin(i + k));
      }
    }
  }
  w.plate(0.251, 0.077, 0, 0.006, 0.725, red, true);
}
const fittings: Record<string, (w: Workshop) => void> = {
  ledger(w) {
    w.box(0, 0.024, 0, 1.497, 0.048, 0.866, red);
    for (const side of sides) {
      w.box(0.357 * side, 0.055, 0, 0.699, 0.103, 0.802, porcelain);
      for (let i = 0; i < 3; i++) w.box(side * 0.361, 0.061 + 0.019 * i, 0.402, 0.68, 0.005, 0.007, cedar);
      for (const z of [-0.377, 0.377]) w.box(side * 0.731, 0.049, z, 0.053, 0.051, 0.108, brass);
    }
    for (let i = -3; i <= 3; i++) w.box(0, 0.195, i * 0.106, 0.124, 0.047, 0.017, brass);
  },
  page: (w) => manifest(w, false),
  blank: (w) => manifest(w, true),
  ticket(w) {
    w.box(0, 0.005, 0, 0.396, 0.01, 0.27, paper);
    w.plate(-0.131, 0.011, 0, 0.008, 0.242, red, true);
    for (let i = 0; i < 6; i++) {
      w.plate(0.019, 0.011, -0.09 + i * 0.036, 0.246 - 0.046 * (i % 3), 0.006, iron, true);
      w.plate(0.168, 0.012, -0.09 + i * 0.036, 0.017, 0.017, ink, true);
    }
  },
  pencil(w) {
    w.drum(0, 0.011, 0, 0.012, 0.022, ink, 6, 0.002);
    w.drum(0, 0.151, 0, 0.012, 0.266, violet, 6);
    w.drum(0, 0.273, 0, 0.013, 0.023, brass);
  },
  stamp(w) {
    w.box(0, 0.039, 0, 0.173, 0.076, 0.142, iron);
    w.box(0, 0.069, 0, 0.15, 0.044, 0.119, copper);
    w.drum(0, 0.124, 0, 0.022, 0.107, cedar, 10, 0.041);
    w.drum(0, 0.183, 0, 0.043, 0.05, brass, 10, 0.027);
  },
  radio(w) {
    w.addBeveledBox(0, 0.187, 0, 0.593, 0.373, 0.25, 0.045, iron);
    w.box(0, 0.195, 0.112, 0.517, 0.305, 0.073, ink);
    disc(w, -0.083, 0.186, 0.151, 0.138, 0.031, brass, 16);
    disc(w, -0.083, 0.186, 0.168, 0.116, 0.016, ink, 16);
    for (let i = -4; i <= 4; i++) {
      const span = 0.219 - 0.006 * i * i;
      w.box(-0.083, 0.186 + i * 0.022, 0.181, span, 0.011, 0.009, copper);
      w.box(-0.083 + i * 0.022, 0.186, 0.18, 0.011, span, 0.009, copper);
    }
    w.box(0.157, 0.275, 0.156, 0.119, 0.058, 0.019, mint);
    for (let i = 0; i < 2; i++) disc(w, 0.154, 0.103 + i * 0.092, 0.169, 0.039, 0.059, steel);
    w.box(-0.233, 0.564, -0.027, 0.014, 0.463, 0.014, brass, 0, 0.136);
    w.drum(-0.263, 0.8, -0.027, 0.018, 0.032, hot);
  },
  kettle(w) {
    w.drum(0, 0.059, 0, 0.19, 0.112, copper, 12, 0.164);
    w.drum(0, 0.167, 0, 0.128, 0.122, copper, 12, 0.19);
    w.drum(0, 0.232, 0, 0.047, 0.043, brass, 12, 0.137);
    w.drum(0, 0.267, 0, 0.049, 0.053, ink);
    w.beam([0.116, 0.074, 0], [0.307, 0.252, 0], 0.085, copper);
    w.drum(0.301, 0.249, 0, 0.054, 0.032, brass);
    for (const side of sides) w.beam([side * 0.154, 0.158, -0.058], [side * 0.109, 0.395, 0], 0.028, iron);
    w.box(0, 0.394, 0, 0.242, 0.037, 0.038, ink);
  },
  mallet(w) {
    w.box(0, 0.183, 0, 0.042, 0.418, 0.044, cedar);
    w.addCylinder(0, 0.389, 0, 0.051, 0.051, 0.209, 10, { ...steel, axis: 'x' });
    w.box(0.095, 0.389, 0, 0.073, 0.124, 0.124, iron);
  },
  die(w) {
    w.course(0, 0, 0, 0.494, 0.259, 0.34, 0.033, steel);
    w.box(0, 0.115, 0.174, 0.279, 0.071, 0.014, iron);
    for (const side of sides) {
      disc(w, 0.174 * side, 0.108, 0.167, 0.032, 0.02, ink);
      w.box(0.126 * side, 0.302, 0, 0.026, 0.135, 0.038, brass);
    }
    w.box(0, 0.364, 0, 0.292, 0.034, 0.038, ink);
  },
  clamp(w) {
    w.box(0, -0.157, 0, 0.361, 0.088, 0.127, steel);
    for (const d of sides) {
      w.box(d * 0.131, 0, 0, 0.099, 0.335, 0.126, steel);
      w.box(d * 0.131, 0.152, 0, 0.112, 0.064, 0.133, hot);
      disc(w, 0.131 * d, 0.08, 0.068, 0.039, 0.012, brass);
      disc(w, 0.131 * d, 0.08, 0.078, 0.029, 0.014, ink);
    }
  },
  forge(w) {
    w.box(0, 0.526, 0, 2.64, 0.179, 1.272, iron);
    for (const side of sides) {
      disc(w, 0, 0.399, 0.591 * side, 0.394, 0.181, ink);
      disc(w, 0, 0.399, 0.671 * side, 0.277, 0.103, copper);
      disc(w, 0, 0.399, 0.71 * side, 0.101, 0.123, steel);
      w.box(1.239 * side, 1.396, 0, 0.065, 2.033, 0.069, brass);
      w.box(1.03 * side, 0.314, 0, 0.084, 0.631, 0.395, steel);
    }
    w.course(-0.437, 0.614, 0, 1.241, 0.24, 0.866, 0.126, red);
    w.course(-0.437, 0.851, 0, 1.133, 0.038, 0.795, 0.128, hot);
    for (let i = 0; i < 6; i++)
      for (const side of sides) {
        w.drum(-0.887 + i * 0.184, 0.981, side * 0.178, 0.042, 0.19, hot, 8);
        w.drum(-0.887 + i * 0.184, 1.079, side * 0.178, 0.063, 0.048, light, 8);
      }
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
  track(w) {
    for (let i = 0; i < 48; i++) {
      const a = (i * Math.PI) / 24;
      const x = Math.sin(a),
        z = Math.cos(a);
      w.box(x * 4.68, 0.034, z * 4.68, 0.163, 0.069, 1.644, cedar, a);
      for (const r of [4.162, 5.198]) {
        w.box(x * r, 0.081, z * r, r * 0.132, 0.092, 0.081, steel, a);
        w.box(x * r, 0.131, z * r, 0.127, 0.022, 0.134, i % 4 ? iron : amber, a);
      }
    }
  },
  reel(w) {
    for (let i = 0; i < 12; i++) {
      const a = (Math.PI * i) / 6;
      w.box(0.291 * Math.cos(a), 0.291 * Math.sin(a), 0, 0.044, 0.165, 0.065, brass, 0, a);
      if (i % 2 === 0) w.box(0.141 * Math.cos(a), 0.141 * Math.sin(a), 0, 0.289, 0.041, 0.043, iron, 0, a);
    }
    disc(w, 0, 0, 0, 0.079, 0.087, steel);
  },
  swing(w) {
    for (const d of sides) w.box(d * 0.442, -1.412, 0, 0.028, 2.824, 0.027, iron);
    w.box(0, -2.816, 0, 1.067, 0.097, 0.368, cedar);
    w.drum(0, -2.476, 0, 0.161, 0.651, red, 8, 0.351);
    w.drum(0, -1.924, 0, 0.178, 0.417, cedar, 10, 0.274);
    w.drum(0, -1.807, -0.024, 0.114, 0.178, ink, 10, 0.247);
    for (const side of sides) {
      w.beam([0.123 * side, -2.22, 0], [0.442 * side, -2.383, 0], 0.091, red);
      w.beam([0.149 * side, -2.766, 0.065], [0.191 * side, -3.148, 0.439], 0.1, ink);
      w.box(0.191 * side, -3.147, 0.476, 0.151, 0.147, 0.285, brass);
    }
  },
  photo(w) {
    w.box(0, 0.012, 0, 0.272, 0.024, 0.33, paper);
    w.plate(0, 0.026, 0, 0.232, 0.29, copper, true);
    w.plate(0, 0.028, 0.1, 0.169, 0.066, iron, true);
    w.plate(0, 0.029, -0.01, 0.118, 0.149, iron, true);
    w.drum(0, 0.032, 0, 0.045, 0.009, ink, 10);
    w.drum(0, 0.039, 0, 0.03, 0.01, brass, 10);
  },
};

export function ironbloomModels(models: ModelMap) {
  // Keep the exact rig of the deployed Legend, with the camera controlling
  // each joint independently of the gameplay walk and idle cycles.
  const rig = buildMachinePerson('ibFilm_marshal', false, false, new Workshop());
  for (const [role, { mesh }] of Object.entries(rig.parts)) {
    const id = 'ibFilm_' + role;
    models[id] = { id, mesh, parts: { body: { mesh, pivot: [0, 0, 0], parent: null } } };
  }
  for (const [name, make] of Object.entries({ ...people, ...shop, ...fittings }))
    install(models, 'ibFilm_' + name, make);
}
