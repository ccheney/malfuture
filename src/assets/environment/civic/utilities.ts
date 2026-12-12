import { SPIN_PART } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  type Paint,
  install,
  ink,
  iron,
  steel,
  porcelain,
  concrete,
  brass,
  copper,
  hull,
  trim,
  primary,
  secondary,
  blue,
  amber,
  light,
  mint,
  beacon,
} from '../workshop.js';
import { both, rearWindows, marquee, ochre, vermilion, polar, shell, shutter, sky, jade, pool } from './details.js';

function stack(m: Workshop, x: number, y: number, z: number, r: number, h: number, accent: Paint) {
  shell(m, x, z, 8, y, r, [
    [y + h * 0.19, r * 1.09, iron],
    [y + h * 0.23, r, steel],
    [y + h * 0.53, r * 0.855, porcelain],
    [y + h * 0.68, r * 0.82, vermilion],
    [y + h * 0.86, r * 0.76, porcelain],
    [y + h * 0.89, r * 0.86, iron],
    [y + h * 0.956, r * 0.86, accent],
    [y + h, r * 0.86, iron],
    [y + h, r * 0.615, steel],
    [y + h * 0.72, r * 0.615, ink],
  ]);
  m.drum(x, y + h * 0.72, z, 0.629 * r, 0.018, ink);
}

function exchangers(m: Workshop, high: boolean) {
  const x = high ? -0.36 : -0.62,
    w = high ? 1.27 : 0.96,
    top = high ? 1.44 : 1.08,
    z = high ? 0.737 : 0.431;
  m.foot(high ? 2.75 : 2.5, high ? 2.35 : 2);
  m.course(x, 0.17, z - 0.744, w, top - 0.17, 1.48, 0.102, hull);
  m.box(x, top, z - 0.744, w + 0.081, 0.101, 1.55, steel);
  if (high) {
    // Ceramic transformer bank with a pair of finned heat sinks.
    m.box(x, top + 0.161, z - 0.711, w * 0.837, 0.279, 1.158, iron);
    for (let i = -3; i <= 3; i++) m.box(x + i * 0.145, top + 0.337, z - 0.711, 0.068, 0.235, 1.077, steel);
    for (const side of both) m.box(x, top + 0.158, z - 0.711 + side * 0.593, w * 0.753, 0.087, 0.059, primary);
    m.box(x, 0.618, z + 0.017, 0.93, 0.243, 0.092, copper);
    for (let i = -2; i <= 2; i++) m.plate(x + i * 0.159, 0.619, z + 0.071, 0.085, 0.169, ink);
  } else {
    m.vent(x, top + 0.051, z - 0.681, w * 0.814, 0.75);
    for (let j = 0; j < 3; j++) m.box(x - 0.244 + j * 0.242, top + 0.101, z - 1.21, 0.099, 0.125, 0.222, ochre);
    m.box(0.526, 0.211, 0.852, 1.046, 0.102, 0.139, iron);
    for (let j = 0; j < 5; j++) m.plate(0.185 + 0.169 * j, 0.225, 0.928, 0.093, 0.051, brass);
  }
  rearWindows(m, x, top * 0.675, z - 1.484, w * 0.774, 0.24, 5, high ? mint : amber);
  marquee(m, x, high ? 1.02 : 0.72, high ? 0.805 : 0.505, high ? 0.96 : 0.82, high ? 0.24 : 0.21, primary);
  for (let i = 0; i < 5; i++) m.box(x - w * 0.51, top * 0.526, z - 0.317 - i * 0.212, 0.144, top * 0.59, 0.077, iron);
  // Ribbed porcelain insulators share the copper bus running down the row.
  const axis = high ? 0.675 : 0.494,
    rise = high ? 1.968 : 1.642;
  for (let i = -1; i <= 1; i++) {
    const cz = i * (high ? 0.684 : 0.596);
    m.drum(axis, 0.337, cz, 0.23, 0.334, iron, 6, 0.29);
    m.drum(axis, rise * 0.5 + 0.16, cz, 0.109, rise - 0.314, copper, 6, 0.181);
    for (let j = 0; j < 4; j++) {
      const y = 0.548 + (j * (rise - 0.686)) / 4;
      m.drum(axis, y, cz, j % 2 ? 0.196 : 0.262, 0.086, j % 2 ? porcelain : primary, 6, 0.178);
    }
    m.drum(axis, rise - 0.217, cz, 0.139, 0.117, brass, 6, 0.23);
  }
  m.box(axis, rise, 0, 0.124, 0.109, high ? 1.54 : 1.36, copper);
  for (const s of both) m.beam([x + w * 0.38, top, z - 0.71 + s * 0.55], [axis, rise, s * 0.59], 0.067, brass);
}

function factory(m: Workshop, brick: boolean) {
  m.foot(2.35, 2.15);
  const wall = brick ? vermilion : hull;
  m.course(0, 0.17, -0.046, 2.054, 1.479, 1.7, 0.111, wall);
  m.box(0, 1.649, -0.046, 2.187, 0.112, 1.823, ink);
  for (const x of [-0.552, 0.23]) shutter(m, x, 0.706, 0.816, 0.57, 0.945, amber);
  rearWindows(m, 0, 1.262, -0.896, 1.712, 0.265, 7, brick ? amber : sky);
  for (const s of both) m.box(s * 0.727, 0.635, -0.947, 0.177, 0.931, 0.117, iron);
  m.box(-0.137, 1.336, 0.9, 1.704, 0.095, 0.311, ochre);
  for (let i = 0; i < 6; i++) m.plate(-0.769 + i * 0.256, 1.515, 0.809, 0.211, 0.102, i === 1 ? light : sky);
  for (const s of both) {
    m.box(s * 1.039, 1.082, -0.053, 0.083, 0.242, 1.268, iron);
    for (let j = -2; j <= 2; j++) m.box(s * 1.079, 1.102, j * 0.235, 0.026, 0.129, 0.189, primary);
  }
  for (let i = 0; i < 3; i++)
    m.addPipe(
      [
        [-1.107, 0.193, -0.529 + i * 0.32],
        [-1.107, 1.776, -0.529 + i * 0.32],
        [-0.65, 1.776, -0.529 + i * 0.32],
      ],
      0.053,
      5,
      { ...copper, cap: false }
    );
  if (brick) {
    for (const x of [-0.714, -0.213, 0.288]) {
      m.box(x, 1.883, -0.029, 0.433, 0.364, 1.59, steel);
      m.box(x, 2.141, -0.029, 0.584, 0.084, 1.741, blue, 0, 0.33);
      m.box(x + 0.222, 2.043, -0.029, 0.043, 0.226, 1.437, sky);
    }
    stack(m, 0.779, 1.69, -0.369, 0.261, 1.48, amber);
    m.mast(0.78, 1.695, 0.568, 0.715);
  } else {
    m.course(-0.517, 1.701, -0.018, 0.919, 0.467, 1.46, 0.089, trim);
    m.vent(-0.529, 2.171, -0.017, 0.612, 0.92);
    m.box(-0.529, 1.953, 0.722, 0.654, 0.139, 0.069, primary);
    for (const s of both) stack(m, 0.484, 1.694, s * 0.419, 0.31, s === 1 ? 1.17 : 1.474, secondary);
  }
  m.box(0.814, 0.837, 0.851, 0.21, 1.29, 0.165, steel);
  for (let i = 0; i < 3; i++) m.plate(0.812, 0.44 + i * 0.318, 0.939, 0.084, 0.245, i === 2 ? secondary : ink);
}

function waterWorks(m: Workshop, brine: boolean) {
  m.foot(3.05, 2.3);
  for (const s of both) {
    const x = s * 0.745;
    shell(m, x, 0.368, 12, 0.167, 0.593, [
      [0.298, 0.683, iron],
      [0.608, 0.672, brine ? porcelain : concrete],
      [0.678, 0.7, steel],
      [0.678, 0.584, iron],
      [0.59, 0.584, ink],
    ]);
    m.drum(x, 0.579, 0.368, 0.592, 0.042, brine ? pool : jade, 12);
    shell(m, x, 0.368, 12, 0.606, 0.476, [[0.607, 0.449, brine ? sky : mint]]);
    m.drum(x, 0.667, 0.368, 0.092, 0.144, copper, 8, 0.146);
    m.box(x, 0.712, 0.368, 1.37, 0.074, 0.114, brass, s * 0.76);
    m.box(x, 0.774, 0.368, 0.199, 0.071, 0.162, iron);
  }
  if (brine) {
    m.course(-0.695, 0.17, -0.65, 1.304, 0.938, 0.715, 0.107, hull);
    rearWindows(m, -0.693, 0.79, -1.008, 1.011, 0.205, 4, sky);
    m.vent(-0.702, 1.11, -0.651, 0.947, 0.434);
    m.box(-0.702, 0.921, -0.291, 0.957, 0.127, 0.042, secondary);
    for (const y of [0.523, 1.058]) {
      m.addCylinder(0.673, y, -0.684, 0.231, 0.231, 1.32, 8, { ...porcelain, axis: 'x' });
      for (const s of both) m.addCylinder(0.673 + s * 0.445, y, -0.684, 0.251, 0.251, 0.083, 8, { ...blue, axis: 'x' });
    }
    m.addPipe(
      [
        [1.33, 0.524, -0.684],
        [1.396, 0.524, -0.684],
        [1.396, 1.06, -0.684],
        [1.313, 1.06, -0.684],
      ],
      0.066,
      5,
      steel
    );
  } else {
    m.box(0, 0.329, -0.694, 2.696, 0.307, 0.509, hull);
    for (let j = -1; j < 2; j++) {
      m.box(j * 0.841, 0.591, -0.689, 0.73, 0.245, 0.456, iron);
      m.vent(j * 0.841, 0.712, -0.689, 0.675, 0.36);
      m.box(j * 0.841, 0.551, -0.463, 0.462, 0.084, 0.044, amber);
    }
  }
}

export function utilities(models: ModelMap<CpuMesh>) {
  install(models, 'industrialComplex', (m) => factory(m, false));
  install(models, 'enamelKilns', (m) => factory(m, true));
  install(models, 'plasmaSubstation', (m) => exchangers(m, false));
  install(models, 'substationRelayTower', (m) => exchangers(m, true));
  install(models, 'desalinationPlant', (m) => waterWorks(m, true));
  install(models, 'sewageTreatmentBasin', (m) => waterWorks(m, false));

  install(models, 'refinerySiloBlock', (m) => {
    m.foot(3.95, 2.85);
    for (const [x, z, h, r] of [
      [-0.945, 0.091, 3.11, 0.781],
      [0.75, -0.287, 2.702, 0.668],
    ]) {
      shell(m, x, z, 12, 0.166, r, [
        [0.491, r, iron],
        [0.634, r * 0.94, steel],
        [h * 0.685, r * 0.94, hull],
        [h * 0.733, r * 0.95, copper],
        [h - 0.259, r * 0.94, trim],
        [h - 0.19, r, iron],
        [h, 0.75 * r, steel],
      ]);
      m.drum(x, h, z, r * 0.712, 0.076, concrete, 12, r * 0.768);
      m.drum(x, h + 0.114, z, 0.216, 0.181, ink, 8, 0.29);
      m.drum(x, h + 0.224, z, 0.183, 0.059, secondary, 8, 0.23);
      m.box(x, h * 0.505, z + r * 0.94, 0.232, h * 0.72, 0.063, iron);
      for (let j = 0; j < 10; j++)
        m.plate(x, h * (0.216 + j * 0.061), z + r * 0.94 + 0.035, 0.197, 0.041, j === 6 ? amber : steel);
    }
    m.box(-0.124, 2.283, 0, 1.536, 0.161, 0.606, iron);
    for (const s of both) {
      m.box(-0.124, 2.628, s * 0.266, 1.375, 0.052, 0.051, ochre);
      for (let j = -1; j <= 1; j++) m.box(j * 0.222, 2.49, s * 0.266, 0.052, 0.322, 0.052, steel);
    }
    for (let i = 0; i < 3; i++) {
      const x = -0.46 + i * 0.209;
      m.addPipe(
        [
          [x, 0.174, 1.04],
          [x, 1 + i * 0.25, 1.04],
          [x, 1.178 + i * 0.25, 0.86],
          [x, 1.178 + i * 0.25, 0.055],
        ],
        0.086,
        6,
        { ...(i === 1 ? brass : copper), cap: false }
      );
    }
    stack(m, 1.427, 0.17, 0.758, 0.348, 4.32, secondary);
    m.box(0.665, 0.531, 0.799, 0.597, 0.73, 0.649, hull);
    m.vent(0.661, 0.898, 0.798, 0.567, 0.568);
  });

  install(models, 'coolingTowerTwin', (m) => {
    m.foot(2.95, 1.85);
    for (const s of both) {
      const x = s * 0.716;
      shell(m, x, 0, 12, 0.166, 0.645, [
        [0.523, 0.601, ink],
        [0.627, 0.697, steel],
        [1.197, 0.521, porcelain],
        [1.786, 0.431, trim],
        [2.131, 0.448, trim],
        [2.323, 0.505, vermilion],
        [2.531, 0.587, porcelain],
        [2.59, 0.626, iron],
        [2.59, 0.515, steel],
        [2.328, 0.45, ink],
      ]);
      m.drum(x, 2.315, 0, 0.45, 0.043, primary, 12);
      m.drum(x, 2.356, 0, 0.402, 0.058, ink, 12);
      for (let j = 0; j < 8; j++) {
        const a = j * Math.PI * 0.25;
        m.beam(polar(x, 0.17, 0, 0.692, a), polar(x, 0.592, 0, 0.656, a + 0.344), 0.073, concrete);
      }
      m.box(x + s * 0.552, 2.614, 0, 0.072, 0.081, 0.078, beacon);
    }
    m.box(0, 1.28, 0, 0.787, 0.196, 0.288, hull);
    m.box(0, 1.349, 0.151, 0.68, 0.055, 0.047, secondary);
    m.box(0, 0.459, 0.573, 0.696, 0.58, 0.512, iron);
    shutter(m, 0, 0.448, 0.843, 0.478, 0.362, primary);
    m.vent(0, 0.751, 0.574, 0.501, 0.32);
  });

  install(models, 'solarConcentrator', (m) => {
    m.foot(2.615, 2.39);
    m.drum(0, 0.504, 0, 0.31, 0.674, iron, 8, 0.448);
    m.drum(0, 1.273, 0, 0.157, 1.735, trim, 8, 0.288);
    for (let j = 0; j < 4; j++) {
      const a = (j + 0.5) * Math.PI * 0.5;
      m.beam(polar(0, 0.426, 0, 0.418, a), polar(0, 2.084, 0, 0.173, a), 0.051, copper);
      const x = Math.sin(a) * 1.053,
        z = Math.cos(a) * 1.053;
      m.drum(x, 0.457, z, 0.071, 0.584, iron, 6, 0.166);
      const mirror = new Workshop();
      mirror.box(0, 0, 0, 0.904, 0.066, 0.652, steel);
      for (const s of both) {
        mirror.plate(s * 0.215, 0.035, 0, 0.41, 0.61, blue, true);
        mirror.plate(s * 0.215, 0.039, -0.066, 0.402, 0.411, sky, true);
        mirror.plate(s * 0.215, 0.042, -0.214, 0.402, 0.068, light, true);
      }
      m.merge(mirror, x, 0.766, z, -0.497, a);
    }
    shell(m, 0, 0, 8, 1.914, 0.182, [
      [2.06, 0.332, hull],
      [2.122, 0.346, copper],
      [2.439, 0.268, amber],
      [2.508, 0.35, iron],
      [2.655, 0.16, brass],
    ]);
    m.drum(0, 2.667, 0, 0.125, 0.076, light, 8, 0.184);
  });

  install(models, 'wasteIncinerator', (m) => {
    m.foot(2.8, 2.2);
    m.course(-0.281, 0.17, 0, 1.722, 1.107, 1.57, 0.157, hull);
    m.course(-0.281, 1.269, 0, 1.854, 0.197, 1.652, 0.2, iron);
    for (const s of both) stack(m, -0.694, 1.453, s * 0.391, 0.284, 1.283, secondary);
    rearWindows(m, -0.28, 0.902, -0.785, 1.282, 0.278, 5, amber);
    for (let i = -1; i <= 1; i++) m.box(-1.161, 0.707, 0.321 * i, 0.156, 0.849, 0.139, copper);
    m.vent(0.11, 1.468, 0, 0.71, 1.24);
    m.box(-0.281, 0.696, 0.797, 1.225, 0.86, 0.144, ink);
    m.plate(-0.281, 0.652, 0.875, 1.04, 0.525, vermilion);
    m.plate(-0.281, 0.581, 0.88, 0.911, 0.292, secondary);
    for (let j = -2; j <= 2; j++) m.box(-0.281 + j * 0.178, 0.676, 0.909, 0.054, 0.675, 0.066, iron);
    m.box(-0.281, 1.114, 0.898, 1.29, 0.111, 0.26, ochre);
    for (const s of both) m.box(0.904, 1.016, s * 0.395, 1.055, 0.425, 0.086, steel, 0, 0.483);
    m.box(0.921, 0.946, 0, 1.041, 0.087, 0.808, ink, 0, 0.483);
    for (let i = -2; i <= 2; i++) m.box(0.909 + i * 0.147, 1.01 + i * 0.077, 0, 0.062, 0.063, 0.72, copper, 0, 0.483);
  });

  install(models, 'cryoStorageSpheres', (m) => {
    m.foot(2.85, 2);
    for (const [x, z, r, y] of [
      [-0.622, 0.026, 0.658, 1.073],
      [0.701, -0.133, 0.546, 0.911],
    ]) {
      for (let j = 0; j < 4; j++) {
        const a = (j + 0.5) * Math.PI * 0.5;
        m.beam(polar(x, 0.169, z, r * 0.966, a), polar(x, y, z, r * 0.72, a), 0.097, steel);
      }
      shell(m, x, z, 10, y - 0.93 * r, 0.31 * r, [
        [y - 0.632 * r, 0.787 * r, iron],
        [y - 0.138 * r, r, blue],
        [y + 0.092 * r, r, mint],
        [y + 0.543 * r, 0.852 * r, porcelain],
        [y + 0.843 * r, 0.559 * r, porcelain],
        [y + 0.967 * r, 0.289 * r, steel],
      ]);
      m.drum(x, y + 0.985 * r, z, 0.15, 0.079, iron, 8, r * 0.321);
      m.drum(x, y + 1.078 * r, z, 0.123, 0.071, sky);
    }
    for (const x of [0.139, 0.294])
      m.addPipe(
        [
          [x, 0.177, 0.79],
          [x, 1.026, 0.79],
          [x, 1.19, 0.59],
          [x, 1.19, 0],
          [x < 0.2 ? -0.448 : 0.665, 1.19, 0],
        ],
        0.052,
        5,
        copper
      );
    m.box(0.205, 0.442, 0.753, 0.533, 0.556, 0.322, iron);
    m.plate(0.205, 0.566, 0.918, 0.333, 0.103, mint);
  });

  install(models, 'scrapRecyclerYard', (m) => {
    m.foot(3.05, 2.35);
    m.course(-0.793, 0.165, -0.29, 1.129, 0.841, 1.229, 0.124, iron);
    shutter(m, -0.793, 0.556, 0.331, 0.739, 0.533, secondary);
    shell(m, -0.793, -0.29, 8, 0.974, 0.326, [
      [1.309, 0.607, vermilion],
      [1.376, 0.631, steel],
      [1.376, 0.533, ochre],
      [1.046, 0.269, ink],
    ]);
    for (const s of both) m.box(0.746, 0.358, s * 0.769, 0.993, 0.426, 0.094, steel);
    for (let i = 0; i < 12; i++) {
      const x = 0.502 + (i % 3) * 0.274,
        z = -0.548 + (i % 4) * 0.333;
      m.box(
        x,
        0.286 + Math.floor(i / 4) * 0.111,
        z,
        0.517,
        0.19,
        0.269,
        [copper, steel, blue, vermilion][i % 4],
        i * 0.731,
        -0.23 + i * 0.061
      );
    }
    m.drum(-0.12, 0.49, 0.52, 0.179, 0.642, iron, 6, 0.288);
    m.box(-0.12, 1.155, 0.52, 0.184, 1.31, 0.192, ochre);
    const start = m.vertexCount;
    m.box(-0.12, 1.745, 0.52, 0.4, 0.259, 0.41, iron);
    m.beam([-0.369, 1.696, 0.629], [0.971, 1.943, 0.054], 0.144, ochre);
    m.beam([-0.119, 1.91, 0.52], [0.939, 1.99, 0.071], 0.044, steel);
    m.box(0.935, 1.559, 0.083, 0.042, 0.76, 0.042, ink);
    m.drum(0.935, 1.162, 0.083, 0.105, 0.132, iron, 8, 0.252);
    m.drum(0.935, 1.06, 0.083, 0.256, 0.087, amber);
    m.markSpinRange(start, SPIN_PART.CRANE_Y, -0.12, 0.52);
  });

  install(models, 'waterTankGantry', (m) => {
    m.foot(1.95, 1.95);
    m.drum(0, 0.978, 0, 0.12, 1.652, copper, 6, 0.19);
    for (let j = 0; j < 4; j++) {
      const a = (j + 0.5) * Math.PI * 0.5;
      m.beam(polar(0, 0.17, 0, 0.946, a), polar(0, 1.928, 0, 0.589, a), 0.133, iron);
      m.beam(polar(0, 0.293, 0, 0.913, a), polar(0, 1.671, 0, 0.676, a + Math.PI * 0.5), 0.057, steel);
    }
    shell(m, 0, 0, 12, 1.463, 0.19, [
      [1.77, 0.704, blue],
      [1.868, 0.728, iron],
      [2.287, 0.693, porcelain],
      [2.4, 0.7, jade],
      [2.637, 0.691, porcelain],
      [2.71, 0.749, steel],
      [3.01, 0.127, iron],
    ]);
    m.drum(0, 3.063, 0, 0.078, 0.166, amber, 6, 0.126);
    for (const x of [-0.109, 0.109]) m.box(x, 1.422, 0.752, 0.044, 2.518, 0.044, copper);
    for (let j = 0; j < 11; j++) m.box(0, 0.334 + j * 0.222, 0.75, 0.217, 0.036, 0.038, brass);
  });
}
