import { SPIN_PART } from '../../../engine/meshBuilder.js';
import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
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
  glass,
  blue,
  amber,
  light,
  mint,
} from '../workshop.js';
import { both, rearWindows, marquee, vermilion, shell, shutter, sky, pool, polar, shrub, coral } from './details.js';

function receiver(m: Workshop, x: number, y: number, z: number, r: number, azimuth: number) {
  m.drum(x, y * 0.5 + 0.08, z, 0.109, y - 0.16, iron, 6, 0.196);
  m.drum(x, y - 0.036, z, 0.171, 0.104, copper, 8, 0.147);
  const satellite = new Workshop();
  shell(satellite, 0, 0, 10, -0.14, 0.16, [
    [0.072, 1, steel],
    [0.146, 1, porcelain],
    [0.015, 0.573, sky],
    [-0.045, 0.157, blue],
  ]);
  satellite.drum(0, -0.124, 0, 0.16, 0.221, ink, 8, 0.224);
  for (let j = 0; j < 3; j++)
    satellite.beam(polar(0, 0.071, 0, 0.804, (j * Math.PI * 2) / 3), [0, 0.623, 0], 0.052, iron);
  satellite.drum(0, 0.639, 0, 0.11, 0.163, amber, 6, 0.137);
  const start = m.vertexCount;
  m.merge(satellite, { pos: [x, y + r * 0.164, z], rot: [0.615, azimuth, 0], scale: r });
  m.markSpinRange(start, SPIN_PART.RADAR_Y, x, z);
}

function fountain(m: Workshop, lotus: boolean) {
  m.foot(2.65, 2.65);
  shell(m, 0, 0, 12, 0.17, 1.014, [
    [0.263, 1.166, iron],
    [0.417, 1.178, porcelain],
    [0.416, 0.998, brass],
    [0.326, 0.998, blue],
  ]);
  m.drum(0, 0.339, 0, 1.037, 0.044, pool, 12);
  shell(m, 0, 0, 12, 0.366, 0.765, [[0.366, 0.729, sky]]);
  for (const s of both) for (const t of both) shrub(m, s * 0.954, 0.179, t * 0.966, 0.256);
  m.drum(0, 0.573, 0, 0.179, 0.452, porcelain, 8, 0.344);
  if (lotus) {
    for (let j = 0; j < 9; j++) {
      const a = (j * Math.PI * 2) / 9;
      const tip = polar(0, 0.994, 0, 0.692, a);
      for (const side of both) {
        const flank = polar(0, 0.678, 0, 0.457, a + side * 0.422);
        m.addTriangle([0, 0.77, 0], flank, tip, null, null, null, coral, [0, 1, 0]);
        m.addTriangle([0, 0.492, 0], tip, flank, null, null, null, copper, [0, -1, 0]);
      }
    }
    m.drum(0, 0.977, 0, 0.062, 0.779, amber, 8, 0.244);
  } else {
    for (let j = 0; j < 6; j++) {
      const a = (j * Math.PI) / 3;
      m.addPipe(
        [[0, 1.129, 0], polar(0, 1.239, 0, 0.265, a), polar(0, 0.89, 0, 0.503, a), polar(0, 0.362, 0, 0.622, a)],
        0.035,
        4,
        { ...mint, cap: false }
      );
    }
    m.drum(0, 1.008, 0, 0.057, 0.779, primary, 8, 0.179);
  }
}

export function publicWorks(models: ModelMap<CpuMesh>) {
  install(models, 'cyberParkFountain', (m) => fountain(m, false));
  install(models, 'lotusReflectingPool', (m) => fountain(m, true));
  install(models, 'radarDishArray', (m) => {
    m.foot(2.75, 2.3);
    m.course(-0.692, 0.163, 0.35, 1.114, 0.672, 1.04, 0.115, hull);
    shutter(m, -0.693, 0.502, 0.876, 0.751, 0.482, primary);
    receiver(m, 0.56, 0.971, -0.18, 0.754, -0.45);
    receiver(m, -0.62, 1.224, 0.34, 0.473, 0.52);
    receiver(m, -0.42, 0.733, -0.68, 0.417, -2.8);
    m.box(0.464, 0.352, 0.75, 1.155, 0.371, 0.355, steel);
    m.vent(0.46, 0.539, 0.751, 0.939, 0.297);
  });

  install(models, 'holoMonument', (m) => {
    m.foot(1.95, 1.95);
    for (let j = 0; j < 3; j++)
      m.drum(0, 0.274 + j * 0.201, 0, 0.897 - 0.141 * j, 0.204, j === 1 ? trim : iron, 8, 0.952 - 0.141 * j);
    m.drum(0, 0.813, 0, 0.43, 0.086, primary, 8, 0.495);
    for (const s of both) {
      m.beam([s * 0.367, 0.682, 0], [s * 0.718, 1.433, 0], 0.21, brass);
      m.beam([s * 0.718, 1.433, 0], [s * 0.566, 2.475, -0.062], 0.161, porcelain);
      m.beam([s * 0.607, 1.461, 0.067], [s * 0.459, 2.445, 0.009], 0.042, secondary);
    }
    m.addPrism(0, 1.481, -0.082, 6, 0.4, 0, 1.016, { ...glass, capTop: false });
    m.addPrism(0, 2.311, -0.082, 6, 0, 0.4, 0.644, { ...primary, capBottom: false });
    marquee(m, 0, 2.22, 0.31, 0.48, 0.48, light);
  });

  install(models, 'modularClinicBlock', (m) => {
    m.foot(2.85, 2.2);
    m.course(0, 0.17, -0.221, 2.574, 1.032, 1.517, 0.171, porcelain);
    m.course(0, 0.659, -0.221, 2.597, 0.351, 1.534, 0.175, glass);
    m.box(-0.059, 1.211, -0.178, 2.658, 0.141, 1.682, steel);
    m.course(-0.514, 1.279, -0.243, 1.361, 0.224, 1.122, 0.084, porcelain);
    m.vent(0.631, 1.283, -0.584, 0.665, 0.608);
    for (const s of both) {
      const w = s === 1 ? 0.726 : 0.207,
        d = s === 1 ? 0.207 : 0.726;
      m.plate(-0.514, 1.51, -0.243, w, d, vermilion, true);
      m.plate(-0.649, 0.761, 0.552, w * 0.851, d * 0.851, coral);
      m.box(0.583 + s * 0.44, 0.656, 0.945, 0.069, 1, 0.087, steel);
    }
    m.box(0.583, 1.119, 0.82, 1.144, 0.143, 0.648, vermilion);
    m.box(0.583, 1.1, 1.147, 1.049, 0.066, 0.057, light);
    rearWindows(m, 0, 0.826, -0.991, 1.998, 0.327, 5, light);
    shutter(m, 0.562, 0.612, 0.557, 0.702, 0.79, mint);
    m.planter(-0.639, 0.17, 0.748, 1.18, 0.413);
  });

  install(models, 'civicCourthousePlaza', (m) => {
    m.foot(3.1, 2.5);
    for (let j = 0; j < 3; j++)
      m.course(0, 0.168 + j * 0.102, -0.054 * j, 2.915 - j * 0.153, 0.104, 2.305 - j * 0.158, 0.171, concrete);
    m.course(0, 0.47, -0.276, 2.378, 1.089, 1.418, 0.111, hull);
    rearWindows(m, 0, 0.999, -0.986, 1.92, 0.775, 6, amber);
    for (const s of both)
      for (const z of [-0.71, -0.32, 0.07]) m.box(s * 1.19, 0.973, z, 0.127, 0.942, 0.104, porcelain);
    m.box(0, 1.001, 0.45, 1.946, 0.807, 0.06, glass);
    for (let j = -2; j <= 2; j++) {
      const x = j * 0.502;
      m.drum(x, 0.98, 0.668, 0.086, 0.983, porcelain, 6, 0.119);
      m.drum(x, 1.418, 0.668, 0.149, 0.093, brass, 6, 0.093);
      m.box(x, 1.016, 0.496, 0.095, 0.761, 0.048, amber);
    }
    m.course(0, 1.459, -0.081, 2.761, 0.263, 1.957, 0.131, trim);
    m.box(0, 1.628, 0.899, 2.441, 0.087, 0.059, primary);
    m.course(0, 1.722, -0.068, 2.353, 0.141, 1.553, 0.108, iron);
    m.cells(0, 1.862, -0.071, 2.104, 1.285, 7);
    for (const s of both) shrub(m, s * 1.233, 0.372, 0.836, 0.205);
  });

  install(models, 'civicArenaDome', (m) => {
    m.foot(3.341, 2.831);
    // Recessed field and open seating bowl. Keep the eaves behind the two
    // angled marquees, with a clear channel for the live scoreboards.
    shell(
      m,
      0,
      0,
      16,
      0.17,
      1.112,
      [
        [0.55, 1.381, hull],
        [0.741, 1.418, glass],
        [0.811, 1.472, trim],
        [1.069, 1.427, iron],
        [1.166, 1.603, steel],
        [1.225, 1.613, primary],
        [1.326, 1.351, porcelain],
        [1.342, 1.021, hull],
        [1.244, 1.01, secondary],
        [0.957, 0.887, vermilion],
        [0.926, 0.829, ink],
        [0.699, 0.623, vermilion],
      ],
      0.847
    );
    m.drum(0, 0.674, 0, 0.662, 0.083, glass, 16, 0.683, 0.89);
    m.plate(0, 0.718, 0, 0.041, 1.013, light, true);
    for (const s of both) {
      marquee(m, s * 0.619, 0.94, 1.28, 1.04, 0.22, primary, s * 0.34);
      for (const t of both) {
        const x = s * 1.309,
          z = t * 1.033;
        m.beam([x, 0.175, z], [x * 0.946, 1.668, z * 0.946], 0.109, iron);
        m.box(x * 0.946, 1.63, z * 0.946, 0.416, 0.201, 0.151, steel, s * t * 0.769);
        m.box(x * 0.916, 1.635, z * 0.916, 0.32, 0.135, 0.212, light, s * t * 0.769);
      }
    }
    for (let j = 0; j < 16; j++) {
      const a = (j * Math.PI) / 8;
      m.beam(polar(0, 0.238, 0, 1.129, a, 0.847), polar(0, 0.831, 0, 1.49, a, 0.847), 0.094, steel);
      m.beam(polar(0, 1.225, 0, 1.604, a, 0.847), polar(0, 1.363, 0, 1.069, a, 0.847), 0.048, brass);
    }
  });
}
