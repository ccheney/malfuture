import type { CpuMesh, ModelMap } from '../models.js';
import { BLINK_MODE, SPIN_PART } from '../../engine/meshBuilder.js';
import {
  Workshop,
  install,
  ink,
  iron,
  steel,
  brass,
  porcelain,
  copper,
  glass,
  blue,
  light,
  mint,
  amber,
  cedar,
  paint,
} from './workshop.js';

export const marinas = [
  'flyingFishPier',
  'outboardRental',
  'catamaranBerth',
  'riverTram',
  'solarFerry',
  'floatingCabana',
];
const jade = paint([0.127, 0.547, 0.481]),
  scarlet = paint([0.781, 0.102, 0.137]);
const sides = [-1, 1] as const;

// Local -Z is land. The end of the gangway crosses the water line and
// the craft shelter in a slip along the opposite side of the pontoon.
function dock(m: Workshop, n: number) {
  const yacht = n === 2 || n === 5;
  const finish = yacht ? porcelain : n % 2 ? blue : jade;
  m.box(0, 0.167, -1.48, 0.83, 0.143, 1.045, steel, 0, 0, 0.138);
  m.box(0, 0.058, -0.476, 3.44, 0.25, 1.319, iron);
  m.box(0, 0.197, -0.476, 3.48, 0.089, 1.347, yacht ? brass : cedar);
  for (let k = -6; k <= 6; k++) m.plate(0.255 * k, 0.246, -0.476, 0.023, 1.318, ink, true);
  for (const side of sides) {
    for (const z of [-0.991, 0.05]) {
      m.drum(side * 1.57, 0.179, z, 0.097, 0.963, iron, 6, 0.122);
      m.drum(side * 1.57, 0.658, z, 0.102, 0.093, light, 6);
      m.drum(side * 1.57, 0.544, z, 0.106, 0.08, copper, 6);
    }
    m.beam([side * 1.566, 0.46, -1.003], [side * 1.566, 0.46, 0.052], 0.03, steel);
    m.box(side * 1.254, 0.124, 0.991, 0.28, 0.195, 1.72, iron);
    m.box(side * 1.254, 0.232, 0.991, 0.29, 0.052, 1.735, cedar);
    m.drum(side * 1.254, 0.257, 1.772, 0.081, 0.782, steel, 6);
    m.drum(side * 1.254, 0.588, 1.772, 0.092, 0.082, side === 1 ? mint : scarlet, 6);
    m.box(side * 1.248, 0.17, 1.854, 0.228, 0.072, 0.038, mint);
  }
  if (yacht) {
    m.drum(-0.729, 0.711, -0.48, 0.031, 0.95, steel, 6);
    m.drum(-0.729, 1.153, -0.48, 0.105, 0.3, porcelain, 8, 0.599);
    m.drum(-0.729, 1.012, -0.48, 0.584, 0.068, jade, 8);
    for (const s of sides) m.box(0.473 + 0.427 * s, 0.325, -0.411, 0.349, 0.163, 0.798, porcelain, 0, 0, -0.13);
    m.planter(0.718, 0.25, -0.964, 0.877, 0.268);
  } else {
    m.box(-0.708, 0.602, -0.555, 1.067, 0.719, 0.919, finish);
    m.box(-0.708, 0.773, -0.547, 1.103, 0.239, 0.952, glass);
    m.plate(-0.708, 0.761, -0.067, 0.752, 0.112, amber);
    m.box(-0.708, 1.012, -0.555, 1.329, 0.11, 1.071, porcelain);
    m.cells(-0.708, 1.078, -0.555, 1.224, 0.981);
    m.mast(-1.233, 1.134, -0.883, 0.677);
    for (let i = 0; i < 3; i++) {
      const x = 0.332 + 0.366 * i;
      m.box(x, 0.403, -0.452, 0.322, 0.302, 0.59, i === 1 ? copper : steel);
      m.box(x, 0.567, -0.452, 0.33, 0.056, 0.625, porcelain);
    }
  }
  const begin = m.vertexCount;
  for (const s of sides) {
    const width = n === 2 ? 0.145 : 0.32;
    m.box(0.343 * s, -0.006, 1.0, width, 0.274, 1.613, iron);
    m.box(0.343 * s, 0.139, 1.021, width + 0.017, 0.099, 1.542, finish);
  }
  m.course(0, 0.109, 1.025, 0.91, 0.124, 1.522, 0.196, porcelain);
  m.course(0, 0.229, 1.023, 0.84, 0.079, 1.42, 0.189, yacht ? cedar : steel);
  m.course(0, 0.298, 0.936, 0.748, 0.31, 0.873, 0.136, glass);
  m.course(0, 0.597, 0.946, 0.84, 0.07, 0.933, 0.121, finish);
  m.box(0, 0.489, 1.38, 0.543, 0.042, 0.022, light);
  for (const s of sides) m.box(0.375 * s, 0.448, 0.98, 0.02, 0.098, 0.571, amber);
  if (n === 2) {
    m.drum(0, 1.657, 0.983, 0.02, 2.03, steel, 5, 0.047);
    for (const s of sides) {
      const a: [number, number, number] = [0.04 * s, 0.882, 0.957],
        b: [number, number, number] = [s * 0.78, 1.013, 0.973],
        c: [number, number, number] = [0.043 * s, 2.118 + 0.356 * s, 0.984];
      m.addTriangle(a, b, c, null, null, null, s === 1 ? porcelain : jade);
      m.addTriangle(c, b, a, null, null, null, s === 1 ? porcelain : jade);
    }
  } else if (n === 4) m.cells(0, 0.64, 0.984, 0.776, 0.782);
  else if (yacht) m.vent(0, 0.667, 0.76, 0.349, 0.375);
  else {
    m.mast(0, 0.67, 0.873, 0.671);
    m.box(0, 1.218, 0.873, 0.32, 0.042, 0.044, { ...mint, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE });
  }
  m.markSpinRange(begin, SPIN_PART.BOB_Y, 0, 0);
}
export function buildMarinas(models: ModelMap<CpuMesh>) {
  marinas.forEach((id, n) => install(models, id, (m) => dock(m, n)));
}
