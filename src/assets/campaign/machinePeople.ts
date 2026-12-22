import {
  Workshop,
  amber,
  brass,
  copper,
  hull,
  ink,
  iron,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { CpuMesh, ModelDef, Vec3Tuple } from '../models.js';

const foundry = paint([0.82, 0.24, 0.075], 0, 0, 0.2);
const jade = paint([0.078, 0.39, 0.38]);
const ochre = paint([0.8, 0.5, 0.13]);
const lens = paint([0.036, 0.073, 0.085]);
const arc = paint([0.42, 1, 0.96], 0.92);
const sodium = paint([1, 0.65, 0.125], 1.08);
const sides = [-1, 1] as const;

function bearing(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint) {
  w.addCylinder(x, y, z, r, r, d, 12, { ...m, axis: 'x' });
}

// The number is part of a salvaged brass plate, small enough for a work coat.
function unionPlate(w: Workshop, x: number, y: number, z: number) {
  w.box(x, y, z, 0.39, 0.23, 0.041, brass);
  for (const s of sides) w.box(x + s * 0.145, y, z + 0.024, 0.022, 0.024, 0.01, copper);
  w.box(x - 0.053, y, z + 0.026, 0.026, 0.166, 0.018, ink);
  w.box(x - 0.112, y + 0.04, z + 0.026, 0.026, 0.089, 0.018, ink);
  w.box(x - 0.082, y, z + 0.026, 0.081, 0.026, 0.018, ink);
  w.box(x + 0.066, y + 0.067, z + 0.026, 0.104, 0.027, 0.018, ink);
  w.box(x + 0.075, y - 0.008, z + 0.026, 0.027, 0.16, 0.018, ink, 0, -0.37);
}

function frame(w: Workshop, coil: boolean, alt: boolean) {
  // Ball-and-ring waist, flexible bellows and a separate shoulder yoke.
  w.course(0, 1.05, 0, coil ? 0.75 : 0.94, 0.23, 0.62, 0.1, iron);
  for (let n = 0; n < 4; n++) w.drum(0, 1.3 + n * 0.072, 0, coil ? 0.26 : 0.34, 0.06, n % 2 ? steel : ink, 10);
  w.course(0, 1.51, 0, coil ? 0.82 : 1.06, 0.46, 0.72, 0.13, coil ? jade : foundry);
  w.course(0, 1.94, 0, coil ? 0.91 : 1.26, 0.31, 0.8, 0.13, coil ? jade : foundry);
  w.box(0, 2.065, 0, 1.37, 0.16, 0.32, ink);
  w.drum(0, 2.31, 0, 0.235, 0.19, steel);
  w.drum(0, 2.345, 0, 0.253, 0.08, ink);
  for (const s of sides) {
    w.beam([s * 0.22, 1.14, 0.14], [s * 0.39, 1.67, 0.14], 0.105, brass);
    w.box(s * 0.36, 1.27, 0.31, 0.18, 0.24, 0.14, coil ? ochre : steel);
    w.box(s * 0.36, 1.31, 0.387, 0.105, 0.047, 0.025, brass);
    w.box(s * 0.27, 1.88, -0.404, 0.23, 0.67, 0.22, ink);
    for (let j = 0; j < 4; j++) w.box(s * 0.27, 1.73 + j * 0.1, -0.525, 0.19, 0.042, 0.046, steel);
  }
  if (coil) {
    // Fold-out workshop and her own rear axle. Neither is a truck cab.
    w.box(0, 1.1, -0.31, 0.94, 0.14, 0.16, brass);
    for (const s of sides) {
      w.box(s * 0.29, 1.92, 0.365, 0.095, 0.69, 0.09, ochre, 0, s * 0.15);
      w.box(s * 0.29, 1.99, 0.42, 0.12, 0.12, 0.04, brass);
      w.box(s * 0.34, 1.67, 0.398, 0.21, 0.2, 0.1, ink);
    }
    w.box(0, 1.78, 0.426, 0.44, 0.46, 0.085, ochre);
    w.box(0, 1.74, 0.49, 0.37, 0.18, 0.035, copper);
    for (let j = 0; j < 3; j++) w.box(-0.12 + j * 0.115, 1.865, 0.47, 0.054, 0.18, 0.046, j === 1 ? mint : steel);
    w.course(0, 1.48, -0.62, 0.73, 0.68, 0.4, 0.055, hull);
    w.box(0, 1.88, -0.85, 0.67, 0.1, 0.15, brass);
    w.box(0, 1.66, -0.85, 0.67, 0.1, 0.15, steel);
    if (alt) {
      w.box(-0.45, 2.06, -0.64, 0.36, 0.38, 0.24, ink);
      w.box(-0.45, 2.06, -0.51, 0.29, 0.29, 0.03, amber);
      w.box(-0.45, 2.06, -0.48, 0.034, 0.29, 0.025, steel);
    } else {
      w.drum(-0.45, 2.12, -0.57, 0.105, 0.22, brass, 10, 0.165);
      w.drum(-0.45, 1.97, -0.57, 0.044, 0.09, steel);
    }
  } else {
    w.course(0, 1.68, 0.14, 1.04, 0.41, 0.61, 0.13, hull);
    w.box(0, 1.72, 0.445, 0.72, 0.24, 0.067, iron);
    for (let i = -2; i <= 2; i++) w.box(i * 0.125, 1.72, 0.49, 0.06, 0.15, 0.04, ink);
    unionPlate(w, -0.232, 2.02, 0.464);
    w.box(0.242, 2.02, 0.47, 0.32, 0.2, 0.03, alt ? ink : brass);
    if (alt) w.box(0.242, 2.02, 0.5, 0.059, 0.22, 0.02, porcelain, 0, 0.45);
    else for (const s of sides) w.box(0.242 + s * 0.061, 2.02, 0.5, 0.035, 0.13, 0.024, ink);
    for (const s of sides) {
      w.drum(s * 0.42, 2.125, -0.34, 0.113, 0.69, steel);
      w.drum(s * 0.42, 2.48, -0.34, 0.14, 0.11, ink);
      w.drum(s * 0.42, 2.54, -0.34, 0.105, 0.035, amber);
    }
  }
}

function face(w: Workshop, coil: boolean) {
  w.course(0, -0.14, 0.026, coil ? 0.55 : 0.7, 0.42, 0.6, 0.092, coil ? jade : iron);
  w.box(0, 0.097, 0.328, coil ? 0.49 : 0.64, 0.23, 0.07, lens);
  for (const s of sides) {
    bearing(w, s * (coil ? 0.3 : 0.37), 0.05, 0.005, 0.134, 0.107, steel);
    bearing(w, s * (coil ? 0.36 : 0.43), 0.05, 0.005, 0.087, 0.045, brass);
    w.box(
      s * (coil ? 0.115 : 0.14),
      0.09,
      0.375,
      coil ? 0.105 : 0.169,
      coil ? 0.105 : 0.077,
      0.035,
      coil ? arc : sodium,
      0,
      coil ? s * 0.08 : 0
    );
  }
  w.box(0, -0.096, 0.291, 0.335, 0.095, 0.093, steel);
  for (let i = -2; i <= 2; i++) w.box(i * 0.055, -0.094, 0.343, 0.022, 0.072, 0.018, ink);
  if (coil) {
    // Raised goggles sit on a rolled scarf, above a separate cyan display.
    w.drum(0, 0.285, 0, 0.34, 0.17, ochre, 10, 0.38, 0.98);
    w.box(0, 0.257, 0.174, 0.7, 0.058, 0.51, ochre);
    for (const s of sides) {
      w.addCylinder(s * 0.132, 0.336, 0.294, 0.117, 0.117, 0.077, 12, { ...ink, axis: 'z' });
      w.addCylinder(s * 0.132, 0.336, 0.342, 0.084, 0.084, 0.036, 12, { ...copper, axis: 'z' });
    }
    w.beam([0.26, 0.277, -0.17], [0.43, 0.02, -0.36], 0.11, ochre);
  } else {
    w.course(0, 0.21, -0.025, 0.78, 0.175, 0.68, 0.13, foundry);
    w.box(0, 0.219, 0.18, 0.83, 0.075, 0.548, foundry);
    w.box(0, 0.315, 0.32, 0.21, 0.069, 0.038, brass);
    w.box(0, 0.39, 0, 0.134, 0.044, 0.63, steel);
  }
}

function limb(w: Workshop, s: number, coil: boolean, arm: boolean) {
  const coat = coil ? jade : foundry;
  if (arm) {
    bearing(w, 0, 0, 0, 0.211, 0.32, steel);
    w.course(0, -0.155, 0, coil ? 0.365 : 0.5, 0.4, coil ? 0.52 : 0.665, 0.087, coil ? ochre : hull);
    w.box(0, 0.24, 0, coil ? 0.37 : 0.53, 0.08, coil ? 0.53 : 0.69, coat);
    if (!coil) for (let j = 0; j < 3; j++) w.box(0, -0.066 + j * 0.107, 0.342, 0.35, 0.041, 0.03, amber, 0, s * 0.17);
    w.beam([0, -0.1, 0], [s * 0.093, -0.51, -0.048], 0.224, iron);
    bearing(w, s * 0.09, -0.51, -0.048, 0.157, 0.35, ink);
    bearing(w, s * 0.267, -0.51, -0.048, 0.092, 0.048, brass);
    w.beam([s * 0.09, -0.48, -0.05], [s * 0.087, -0.85, 0.253], coil ? 0.256 : 0.34, coat);
    w.beam([s * 0.232, -0.442, 0.07], [s * 0.238, -0.695, 0.3], 0.077, steel);
    w.course(s * 0.088, -0.99, 0.273, coil ? 0.25 : 0.352, 0.152, 0.27, 0.04, ink);
    w.box(s * 0.084, -1.025, 0.292, 0.293, 0.15, 0.295, steel);
    for (let j = -1; j <= 1; j++) w.box(s * 0.087 + j * 0.095, -1.141, 0.33, 0.076, 0.158, 0.199, iron, 0, 0, -0.22);
    w.box(-s * 0.076, -1.066, 0.453, 0.094, 0.21, 0.122, brass, 0, s * 0.35);
  } else {
    w.beam([0, 0, 0], [s * 0.044, -0.459, 0.08], coil ? 0.19 : 0.246, steel);
    w.course(s * 0.044, -0.352, 0.033, coil ? 0.278 : 0.366, 0.256, 0.39, 0.036, coat);
    bearing(w, s * 0.044, -0.444, 0.051, 0.151, 0.419, ink);
    bearing(w, s * 0.251, -0.444, 0.051, 0.096, 0.043, brass);
    w.beam([s * 0.044, -0.502, 0.071], [s * 0.066, -0.932, -0.021], 0.252, iron);
    w.course(s * 0.064, -0.87, 0.078, coil ? 0.312 : 0.395, 0.346, 0.36, 0.055, coat);
    w.box(s * 0.064, -0.628, 0.27, 0.237, 0.045, 0.032, porcelain);
    w.course(s * 0.07, -1.079, 0.07, coil ? 0.37 : 0.48, 0.18, 0.734, 0.066, ink);
    w.course(s * 0.07, -0.914, 0.099, coil ? 0.334 : 0.442, 0.103, 0.632, 0.042, steel);
    w.box(s * 0.07, -0.918, 0.349, 0.32, 0.098, 0.145, brass);
  }
}

export function buildMachinePerson(key: string, coil: boolean, alt: boolean, core: Workshop): ModelDef<CpuMesh> {
  frame(core, coil, alt);
  const model = core.model(key);
  function part(role: string, w: Workshop, pivot: Vec3Tuple) {
    model.parts[role] = { mesh: w.build(), pivot, parent: null };
  }
  const head = new Workshop();
  face(head, coil);
  part('workerHead', head, [0, 2.5, 0.055]);
  for (const s of sides) {
    const suffix = s === 1 ? 'R' : 'L',
      arm = new Workshop(),
      leg = new Workshop();
    limb(arm, s, coil, true);
    limb(leg, s, coil, false);
    part('workerArm' + suffix, arm, [s * (coil ? 0.611 : 0.79), 2.072, 0]);
    part('leg' + suffix, leg, [s * 0.222, 1.08, 0]);
  }
  if (coil) {
    const wheels = new Workshop();
    for (const s of sides) {
      bearing(wheels, s * 0.45, 0, 0, 0.285, 0.168, ink);
      bearing(wheels, s * 0.545, 0, 0, 0.205, 0.035, steel);
      bearing(wheels, s * 0.58, 0, 0, 0.115, 0.041, ochre);
      for (const d of sides) bearing(wheels, s * 0.604, d * 0.075, 0, 0.022, 0.024, ink);
    }
    part('axleCoil', wheels, [0, 1.1, -0.329]);
    model.parts.axleCoil.wheelRadius = 0.285;
  }
  return model;
}
