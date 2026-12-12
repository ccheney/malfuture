import type { CpuMesh, ModelMap } from '../../models.js';
import {
  Workshop,
  install,
  ink,
  iron,
  steel,
  porcelain,
  cedar,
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
import {
  both,
  rearWindows,
  marquee,
  ochre,
  vermilion,
  shutter,
  shop,
  sky,
  jade,
  lantern,
  lacquer,
  coral,
  flax,
  cupola,
} from './details.js';

function nightMarket(m: Workshop, seafood: boolean) {
  m.foot(2.9, 2.3);
  for (const s of both) {
    const x = s * 0.72;
    shop(
      m,
      x,
      0.17,
      0.493,
      1.137,
      seafood ? (s > 0 ? blue : jade) : s > 0 ? ochre : vermilion,
      s === -1 ? secondary : primary
    );
    marquee(m, x, 0.48, 0.915, 0.68, 0.2, s === -1 ? secondary : primary);
    m.box(x, 0.396, 0.813, 0.822, 0.424, 0.117, iron);
    const back = new Workshop();
    shop(back, 0, 0.169, 0.503, 1.092, seafood ? porcelain : lacquer);
    m.merge(back, x, 0, 0, 0, Math.PI);
    if (seafood) m.cells(x, 1.35, 0, 1.152, 1.737, 5);
    else {
      m.box(x, 1.351, 0, 1.225, 0.067, 0.824, s < 0 ? jade : blue, 0, -0.127 * s);
      for (let j = -1; j <= 1; j++) m.box(x + j * 0.364, 1.393 - j * 0.046 * s, 0, 0.047, 0.061, 0.842, brass);
    }
    m.box(s * 1.327, 0.836, 0, 0.067, 1.36, 0.077, iron);
  }
  m.box(0, 1.487, 0, 2.705, 0.043, 0.044, ink);
  for (const x of [-1.061, -0.353, 0.353, 1.061]) lantern(m, x, 1.037, 1.026, seafood ? mint : amber);
}

function foodHall(m: Workshop, pv: boolean) {
  m.foot(2.95, 2.25);
  for (const s of both) {
    shop(m, s * 0.62, 0.172, 0.453, 1.014, s === 1 ? vermilion : blue);
    for (const x of [-1.119, 1.119]) m.box(x, 0.761, s * 0.683, 0.096, 1.199, 0.091, pv ? steel : cedar);
  }
  m.box(0, 0.417, -0.462, 2.169, 0.491, 0.469, cedar);
  m.box(0, 0.679, -0.462, 2.265, 0.051, 0.522, porcelain);
  for (let j = -2; j <= 2; j++) m.drum(j * 0.417, 0.786, -0.451, 0.137, 0.171, j % 2 ? jade : ochre, 6, 0.18);
  if (pv) {
    for (let j = -1; j <= 1; j++) {
      const wing = new Workshop();
      wing.cells(0, 0, 0, 0.925, 1.988, 4);
      wing.box(0.428, 0.102, 0, 0.044, 0.059, 1.989, primary);
      m.merge(wing, j * 0.912, 1.379, 0, 0, 0, 0.395);
      m.box(j * 0.912, 1.289, -0.673, 0.795, 0.118, 0.124, copper);
      m.box(j * 0.912, 1.289, 0.673, 0.795, 0.118, 0.124, copper);
    }
  } else {
    for (const s of both) {
      m.box(0, 1.438, 0.496 * s, 2.751, 0.094, 1.074, blue, 0, 0, s * 0.277);
      for (let i = -3; i <= 3; i++) m.box(i * 0.396, 1.489, 0.496 * s, 0.055, 0.054, 1.083, brass, 0, 0, s * 0.277);
    }
    m.box(0, 1.59, 0, 2.855, 0.099, 0.132, vermilion);
    for (let i = -3; i <= 3; i++) lantern(m, 0.389 * i, 1.05, 1.012, i % 2 ? light : amber);
  }
}

function ramen(m: Workshop, tea: boolean) {
  m.foot(2.65, 2.25);
  m.course(0, 0.17, -0.091, 2.244, 1.328, 1.832, 0.124, tea ? blue : lacquer);
  rearWindows(m, 0, 0.971, -1.008, 1.664, 0.239, 7, amber);
  m.box(0, 1.269, 1.012, 2.227, 0.148, 0.48, cedar);
  marquee(m, 0, 0.78, 0.905, 1.76, 0.52, amber);
  marquee(m, 0, 1.24, 1.325, 1.86, 0.11, secondary);
  marquee(m, 1.24, 2.05, 0.345, 0.22, 1.32, primary);
  m.box(1.122, 1.787, 0.189, 0.198, 1.394, 0.127, iron);
  m.box(0, 0.446, 0.985, 1.99, 0.077, 0.226, flax);
  for (let i = -2; i <= 2; i++) {
    lantern(m, i * 0.426, 1.138, 1.147, i % 2 ? amber : coral);
    m.drum(i * 0.353, 0.256, 1.143, 0.049, 0.185, iron, 5, 0.073);
    m.drum(i * 0.353, 0.364, 1.143, 0.089, 0.051, vermilion, 6);
  }
  for (let j = 0; j < 3; j++) {
    const x = (j % 2 ? 1 : -1) * 0.172,
      w = 1.835 - 0.262 * j,
      y = 1.488 + j * 0.678,
      z = 0.69 - j * 0.118;
    m.course(x, y, -0.17, w, 0.676, (z + 0.17) * 2, 0.09, hull);
    rearWindows(m, x, y + 0.319, -z - 0.341, w * 0.754, 0.289, 5, tea ? mint : amber);
    m.box(x, y + 0.341, z, w * 0.926, 0.364, 0.062, ink);
    for (let i = -2; i <= 2; i++)
      m.plate(
        x + i * w * 0.174,
        y + 0.343,
        z + 0.034,
        w * 0.147,
        0.252,
        (i + j) % 3 === 0 ? glass : tea ? mint : amber
      );
    m.box(x, y + 0.624, -0.135, w + 0.269, 0.11, (z + 0.268) * 2, tea ? jade : vermilion);
    m.box(x, y + 0.664, z + 0.125, w + 0.267, 0.068, 0.102, brass);
  }
  for (const z of [-0.475, -0.239])
    m.addPipe(
      [
        [-1.184, 0.17, z],
        [-1.184, 2.504, z],
        [-1.051, 2.665, z],
        [-0.521, 2.665, z],
      ],
      0.054,
      5,
      copper
    );
  m.vent(0.22, 3.529, -0.449, 0.542, 0.39);
  if (tea) {
    m.planter(-0.301, 3.521, 0.196, 1.016, 0.324);
    m.mast(-0.538, 3.518, -0.34, 0.99, amber);
  } else {
    // A stoneware bowl, a golden broth line and crossed chopsticks as a roof sign.
    m.drum(-0.166, 3.732, 0.004, 0.524, 0.407, porcelain, 10, 0.246);
    m.drum(-0.166, 3.924, 0.004, 0.549, 0.085, lacquer, 10, 0.52);
    m.drum(-0.166, 3.969, 0.004, 0.469, 0.04, amber, 10);
    for (const s of both) m.beam([-0.178, 3.942, 0.086 * s], [s * 0.397 - 0.18, 4.527, -0.158 * s], 0.05, brass);
  }
}

function capsule(m: Workshop, skybar: boolean) {
  m.foot(2.75, 2.35);
  m.course(0.139, 0.17, -0.195, 1.736, 3.183, 1.42, 0.131, hull);
  m.box(-0.869, 1.809, 0.255, 0.334, 2.928, 0.489, trim);
  marquee(m, -1.045, 2, 0.24, 0.38, 1.84, primary, -Math.PI * 0.5);
  for (let j = 0; j < 4; j++) {
    const y = 0.817 + j * 0.61,
      x = skybar ? -0.056 : j % 2 ? -0.14 : 0.224;
    rearWindows(m, 0.144, y + 0.197, -0.906, 1.282, 0.342, 5, j % 2 ? amber : sky);
    m.box(0.14, y - 0.064, -0.945, 1.35, 0.066, 0.232, steel);
    m.course(x, y, 0.621, 1.456, 0.511, 0.575, 0.123, j % 2 ? porcelain : steel);
    m.box(x, y + 0.273, 0.897, 1.232, 0.312, 0.06, ink);
    for (const s of both) m.plate(x + s * 0.268, y + 0.275, 0.93, 0.425, 0.166, j % 2 ? sky : amber);
    m.box(1.028, y + 0.231, -0.171, 0.11, 0.344, 1.004, iron);
    m.box(1.074, y + 0.241, -0.171, 0.04, 0.16, 0.852, j === 1 ? secondary : primary);
  }
  marquee(m, 0.32, 2.88, 0.94, 0.7, 0.15, primary);
  shutter(m, 0.044, 0.493, 0.527, 0.96, 0.527, amber);
  m.planter(0.911, 0.171, 0.723, 0.551, 0.369);
  m.course(0.105, 3.304, -0.01, 1.994, 0.162, 1.827, 0.173, iron);
  if (skybar) {
    m.cells(0.011, 3.468, -0.419, 1.548, 0.781, 6);
    m.planter(0.014, 3.469, 0.597, 1.636, 0.338);
    m.mast(-0.669, 3.457, -0.663, 0.932);
  } else {
    m.course(-0.073, 3.463, -0.013, 1.564, 0.458, 1.132, 0.134, glass);
    m.box(-0.073, 3.952, -0.013, 1.763, 0.106, 1.294, trim);
    m.box(-0.073, 3.905, 0.658, 1.436, 0.064, 0.084, secondary);
    m.vent(0.201, 4.01, -0.25, 0.605, 0.441);
    m.mast(-0.56, 4.006, 0.239, 0.412);
  }
}

export function venues(models: ModelMap<CpuMesh>) {
  install(models, 'nightMarketBazaar', (m) => nightMarket(m, false));
  install(models, 'fishAuctionMarket', (m) => nightMarket(m, true));
  install(models, 'solarMarketCanopy', (m) => foodHall(m, true));
  install(models, 'cyberBazaarPavilion', (m) => foodHall(m, false));
  install(models, 'ramenArcade', (m) => ramen(m, false));
  install(models, 'lanternTeahouse', (m) => ramen(m, true));
  install(models, 'neonCapsuleHotel', (m) => capsule(m, false));
  install(models, 'hostelRoofGarden', (m) => capsule(m, true));

  install(models, 'holoArcadePlaza', (m) => {
    m.foot(3, 2.55);
    m.course(0, 0.17, -0.24, 2.581, 1.285, 1.829, 0.218, hull);
    m.course(0, 1.341, -0.182, 2.751, 0.189, 2.013, 0.252, iron);
    rearWindows(m, 0, 0.79, -1.081, 1.915, 0.348, 7, secondary);
    m.box(0, 0.432, -1.122, 1.983, 0.084, 0.122, primary);
    marquee(m, 0, 1.1, 0.77, 1.88, 0.34, primary);
    for (const s of both) {
      m.box(s * 0.62, 0.491, 0.688, 0.807, 0.644, 0.157, trim);
      marquee(m, s * 0.62, 0.5, 0.825, 0.64, 0.4, s > 0 ? secondary : primary);
      for (let j = 0; j < 3; j++)
        m.box(s * (1.147 + j * 0.043), 0.848, -0.68 + j * 0.48, 0.131, 1.367, 0.101, secondary);
      m.vent(s * 0.856, 1.531, -0.368, 0.455, 0.651);
    }
    m.drum(0, 1.577, -0.164, 0.577, 0.139, trim, 8, 0.706);
    m.drum(0, 1.681, -0.164, 0.435, 0.103, secondary);
    const die = new Workshop();
    die.box(0, 0, 0, 0.535, 0.535, 0.535, glass);
    for (const s of both)
      for (const t of both) {
        die.box(0.271 * s, 0.271 * t, 0, 0.038, 0.038, 0.572, primary);
        die.box(0, 0.271 * s, 0.271 * t, 0.572, 0.038, 0.038, primary);
        die.box(0.271 * s, 0, 0.271 * t, 0.038, 0.572, 0.038, primary);
        die.plate(0.107 * s, 0.107 * t, 0.269, 0.088, 0.088, amber);
      }
    m.merge(die, 0, 2.185, -0.164, 0.441, 0.757, 0.374);
  });

  install(models, 'holoMall', (m) => {
    m.foot(5.15, 4.15);
    m.course(0, 0.17, 0, 4.444, 1.881, 3.429, 0.379, hull);
    for (let i = -1; i <= 1; i++)
      shop(m, i * 1.31, 0.23, 1.667, 1.148, [vermilion, blue, jade][i + 1], i === 1 ? mint : amber);
    m.course(0, 1.528, 0, 4.811, 0.154, 3.818, 0.395, iron);
    m.course(0, 2.191, 0, 4.669, 0.124, 3.769, 0.355, steel);
    rearWindows(m, 0, 1.049, -1.715, 3.387, 0.686, 9, amber);
    rearWindows(m, -0.58, 2.969, -1.501, 2.337, 0.371, 7, primary);
    for (const x of [-1.323, 0, 1.323]) m.box(x, 1.461, -1.799, 1.19, 0.123, 0.352, copper);
    marquee(m, 0, 1.92, 1.965, 3.84, 0.42, primary);
    marquee(m, -0.58, 4.59, 0.565, 1.68, 0.62, primary);
    marquee(m, 2.4, 2.15, 0.28, 0.24, 1.64, secondary);
    for (const s of both) {
      m.box(2.259 * s, 1.903, 0, 0.128, 0.387, 2.716, glass);
      m.box(2.315 * s, 1.903, 0, 0.077, 0.134, 2.643, secondary);
      m.box(-0.58 + 0.578 * s, 3.969, 0.435, 0.119, 0.764, 0.115, steel);
      m.box(-0.58 + 0.578 * s, 4.103, 0.435, 0.05, 0.279, 0.169, light);
    }
    m.course(-0.584, 2.048, -0.193, 2.803, 1.47, 2.532, 0.285, trim);
    m.course(-0.584, 2.711, -0.193, 2.92, 0.519, 2.611, 0.251, glass);
    m.course(-0.584, 3.445, -0.193, 3.062, 0.195, 2.759, 0.249, iron);
    for (let j = -3; j <= 3; j++) m.plate(-0.584 + j * 0.342, 2.963, 1.117, 0.279, 0.345, j % 2 ? sky : primary);
    cupola(m, -0.584, 3.64, -0.326, 1.106, 0.528, 12, brass, [glass, jade, sky]);
    m.course(1.389, 2.312, 0.063, 1.419, 0.763, 2.399, 0.178, hull);
    m.vent(1.519, 3.079, -0.561, 0.617, 0.735);
    m.cells(1.467, 3.079, 0.418, 0.768, 0.91);
    m.planter(0.033, 2.316, 1.425, 2.865, 0.406);
    m.planter(1.425, 2.316, 1.491, 0.917, 0.344);
  });
}
