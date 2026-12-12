import type { CpuMesh, ModelMap } from '../../models.js';
import {
  type Workshop,
  install,
  iron,
  steel,
  porcelain,
  brass,
  copper,
  hull,
  trim,
  primary,
  secondary,
  glass,
  blue,
  amber,
  mint,
  moss,
  lime,
  leaf,
} from '../workshop.js';
import { both, rearWindows, cupola, shell, shutter, sky, pool, jade, polar, shrub, coral } from './details.js';

function terraces(m: Workshop, waterfall: boolean) {
  m.foot(2.9, 2.75);
  for (let j = 0; j < 4; j++) {
    const y = 0.17 + j * 0.719,
      w = 2.343 - 0.476 * j,
      x = waterfall ? -0.082 * j : 0.041 * j,
      z = -0.141 * j;
    m.course(x, y, z, w, 0.632, w * 0.875, 0.181, j % 2 ? trim : hull);
    m.course(x, y + 0.261, z, w + 0.058, 0.291, w * 0.875 + 0.053, 0.177, glass);
    m.course(x, y + 0.605, z, w + 0.186, 0.123, w * 0.875 + 0.19, 0.149, porcelain);
    for (let k = -1; k <= 1; k++)
      m.plate(x + k * w * 0.257, y + 0.411, z + w * 0.4375 + 0.036, w * 0.199, 0.185, k === 1 ? amber : mint);
    rearWindows(m, x, y + 0.41, z - w * 0.4375 - 0.027, w * 0.727, 0.166, 5, amber);
    if (j !== 3) {
      m.planter(x, y + 0.726, z + w * 0.437, w * 0.791, 0.283);
      const s = j % 2 ? 1 : -1;
      shrub(m, x - w * 0.432, y + 0.722, z + s * w * 0.267, 0.295, j === 1 ? coral : lime);
    }
    if (waterfall) {
      m.box(x + w * 0.5, y + 0.411, z, 0.06, 0.621, 0.28, pool);
      if (j !== 3) m.box(x + w * 0.5 - 0.088, y + 0.739, z - 0.077, 0.407, 0.055, 0.287, sky);
    }
  }
  if (waterfall) cupola(m, -0.246, 3.046, -0.427, 0.382, 0.315, 8, brass, [glass, pool, sky]);
  else {
    m.cells(0.117, 3.055, -0.426, 0.898, 0.733, 3);
    m.drum(-0.167, 3.218, -0.664, 0.086, 0.197, trim, 6, 0.107);
  }
}

export function gardens(models: ModelMap<CpuMesh>) {
  install(models, 'skyGardenTerrace', (m) => terraces(m, false));
  install(models, 'cascadeApartments', (m) => terraces(m, true));

  install(models, 'domeConservatory', (m) => {
    m.foot(3.65, 3.25);
    m.course(0, 0.17, 0, 3.217, 1.029, 2.785, 0.28, hull);
    m.course(0, 1.123, 0, 3.417, 0.206, 2.941, 0.318, steel);
    m.box(0, 0.897, 1.416, 2.51, 0.223, 0.07, glass);
    for (let j = -4; j <= 4; j++) m.plate(j * 0.255, 0.899, 1.457, 0.21, 0.099, j % 2 ? primary : mint);
    rearWindows(m, 0, 0.836, -1.393, 2.171, 0.357, 8, mint);
    shutter(m, -0.981, 0.649, 1.406, 0.678, 0.831, secondary);
    m.planter(0.673, 0.172, 1.467, 1.591, 0.286);
    for (const s of both) {
      m.drum(-1.209, 1.828, s * 0.612, 0.387, 1.024, trim, 10, 0.42);
      m.drum(-1.209, 2.258, s * 0.612, 0.404, 0.081, copper, 10);
      m.drum(-1.209, 2.413, s * 0.612, 0.296, 0.163, iron, 10, 0.393);
      m.drum(-1.209, 2.512, s * 0.612, 0.201, 0.056, mint, 10);
    }
    m.drum(0.395, 1.421, 0, 1.198, 0.228, iron, 12, 1.267);
    cupola(m, 0.395, 1.534, 0, 1.194, 1.229, 12, porcelain, [blue, sky, jade, glass, pool]);
    for (const s of both) shrub(m, 1.207, 1.324, s * 1.043, 0.329);
  });

  install(models, 'botanicalBiodome', (m) => {
    m.drum(0, 0.068, 0, 1.387, 0.381, iron, 12, 1.425);
    shell(m, 0, 0, 12, 0.228, 1.388, [
      [0.387, 1.327, trim],
      [0.441, 1.284, mint],
      [0.565, 1.197, brass],
    ]);
    cupola(m, 0, 0.565, 0, 1.194, 1.32, 12, steel, [glass, jade, pool, jade, sky]);
    for (let j = 1; j <= 7; j++) {
      const [x, y, z] = polar(0, 0.203, 0, 1.239, j * Math.PI * 0.25);
      shrub(m, x, y, z, 0.283, j % 3 ? lime : coral);
    }
    m.course(0, 0.108, 1.193, 0.647, 0.615, 0.571, 0.103, trim);
    shutter(m, 0, 0.415, 1.464, 0.474, 0.502, mint);
  });

  install(models, 'hydroponicFarm', (m) => {
    m.foot(3, 2.4);
    for (let j = -1; j <= 1; j++) {
      const x = 0.854 * j;
      m.box(x, 0.302, -0.083, 0.766, 0.261, 1.933, iron);
      m.box(x, 0.451, -0.082, 0.724, 0.054, 1.866, leaf);
      for (let k = -3; k <= 3; k++)
        m.drum(x, 0.535, -0.099 + k * 0.259, 0.169, 0.138, k % 2 ? moss : lime, 5, 0.334, 0.512);
      for (const side of both) {
        const u = x + side * 0.207;
        m.box(u, 0.866, -0.08, 0.493, 0.049, 1.947, side === 1 ? pool : sky, 0, -side * 0.589);
        m.box(x + side * 0.396, 0.681, -0.08, 0.047, 0.122, 1.977, steel);
        for (const z of [-0.941, 0.777]) {
          m.box(x + side * 0.359, 0.538, z, 0.056, 0.356, 0.063, porcelain);
          m.box(u, 0.916, z, 0.501, 0.046, 0.076, porcelain, 0, -side * 0.589);
        }
      }
      m.box(x, 1.023, -0.079, 0.087, 0.073, 1.99, mint);
    }
    m.addCylinder(0, 0.378, 0.992, 0.159, 0.159, 2.473, 8, { ...steel, axis: 'x' });
    for (const s of both) m.box(s * 1.082, 0.385, 0.99, 0.092, 0.433, 0.361, copper);
  });

  install(models, 'verticalGreenhouse', (m) => {
    m.foot(2.05, 2.05);
    m.drum(0, 1.405, 0, 0.35, 2.484, glass, 8, 0.457);
    for (const x of [-0.74, 0.74]) for (const z of [-0.74, 0.74]) m.box(x, 1.394, z, 0.117, 2.493, 0.117, porcelain);
    for (let j = 0; j < 4; j++) {
      const y = 0.184 + j * 0.574;
      m.course(0, y, 0, 1.721, 0.148, 1.721, 0.118, iron);
      m.course(0, y + 0.156, 0, 1.695, 0.052, 1.693, 0.108, mint);
      for (const side of both) {
        m.box(0, y + 0.269, 0.613 * side, 1.397, 0.192, 0.362, leaf);
        for (let k = -1; k <= 1; k++)
          m.drum(k * 0.419, y + 0.388, 0.613 * side, 0.132, 0.193, k === 0 ? moss : lime, 5, 0.238);
      }
    }
    m.box(0, 2.614, 0, 1.876, 0.141, 1.876, hull);
    m.cells(0, 2.686, 0, 1.689, 1.723, 6);
  });
}
