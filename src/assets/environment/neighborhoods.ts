import type { CpuMesh, ModelMap } from '../models.js';
import {
  Workshop,
  install,
  ink,
  steel,
  iron,
  trim,
  hull,
  glass,
  primary,
  secondary,
  cedar,
  porcelain,
  copper,
  brass,
  amber,
  mint,
  light,
  moss,
  leaf,
  blue,
} from './workshop.js';
import { cityScreens, panel } from './skyline.js';

export const apartments = [
  'lanternCourt',
  'balconyLofts',
  'capsuleWalkup',
  'tramHotel',
  'steppedCondos',
  'residentialFoundry',
  'clinicTerraces',
  'rentCube',
  'canalMaison',
];
export const shops = [
  'radioKitchen',
  'cornerBakery',
  'chargeGarage',
  'latePharmacy',
  'rooftopArcade',
  'signalBaths',
  'courierExchange',
  'printWorkshop',
];
export const fringe = [
  'solarDuplex',
  'rowHouses',
  'orchardHouse',
  'atriumHouse',
  'courtyardVilla',
  'weatherShack',
  'repairBarn',
  'allotment',
  'waterFarm',
];
export const spHomes = ['copperTerrace', 'reedHouse', 'solarCloister', 'citrusCourt', 'weaversHall', 'lilyMarket'];
const apartmentLevels = [5, 4, 6, 5, 4, 4, 4, 5, 4];
apartments.forEach((id, idx) => {
  const levels = apartmentLevels[idx];
  const top = 0.98 + levels * 0.584;
  const mounts = [
    { x: 0, y: top + 0.46, z: 0.62, w: 1.48, h: 0.74, yaw: 0, slotType: 'billboard' },
    { x: 0, y: 2.08, z: -0.84, w: 1.36, h: 0.68, yaw: Math.PI, slotType: 'billboard' },
  ];
  if (id === 'tramHotel' || id === 'capsuleWalkup') {
    mounts.unshift({ x: 0, y: 0.76, z: 0.872, w: 1.28, h: 0.285, yaw: 0, slotType: 'marquee' });
  }
  cityScreens[id] = mounts;
});
shops.forEach((id, idx) => {
  const h = 1.21 + (idx % 3) * 0.37;
  cityScreens[id] = [
    { x: 0, y: 0.76, z: 0.872, w: 1.28, h: 0.285, yaw: 0, slotType: 'marquee' },
    { x: 0, y: h + 0.62, z: 0.62, w: 1.44, h: 0.72, yaw: 0, slotType: 'billboard' },
  ];
});
cityScreens.lilyMarket = [
  { x: 0, y: 0.76, z: 0.872, w: 1.28, h: 0.285, yaw: 0, slotType: 'marquee' },
  { x: 0, y: 2.57, z: 0.62, w: 1.44, h: 0.72, yaw: 0, slotType: 'billboard' },
];
for (const id of ['copperTerrace', 'solarCloister', 'weaversHall']) {
  cityScreens[id] = [{ x: -0.2, y: 1.88, z: 0.42, w: 1.18, h: 0.59, yaw: 0, slotType: 'billboard' }];
}
const flavors = [porcelain, copper, steel, trim, blue, cedar, brass, iron];

function apartment(m: Workshop, id: string, n: number) {
  const roof = flavors[n % flavors.length],
    levels = [5, 4, 6, 5, 4, 4, 4, 5, 4][n];
  m.foot(2.06, 1.92);
  m.box(0, 0.54, -0.04, 1.78, 0.77, 1.63, iron);
  m.box(0, 0.44, 0.779, 1.58, 0.492, 0.054, glass);
  for (const x of [-0.7, -0.54, 0.54, 0.7]) m.plate(x, 0.401, 0.814, 0.11, 0.392, amber);
  m.box(0, 0.929, 0.71, 1.92, 0.1, 0.42, roof);
  const top = 0.98 + levels * 0.584;
  for (let j = 0; j < levels; j++) {
    const y = 0.98 + j * 0.584;
    const off = n === 4 ? -j * 0.108 : 0;
    const x = n === 7 || n === 2 ? ((j % 2) - 0.5) * 0.27 : 0;
    const a = 1.66 + off * 0.4;
    m.box(x, y + 0.271, off * 0.47, a, 0.545, 1.47 + off, hull);
    m.box(x, y + 0.545, off * 0.47, a + 0.13, 0.083, 1.63 + off, roof);
    if ((j + n) % 2 === 0 || n === 1) {
      const side = (j % 2 ? 1 : -1) * 0.33;
      m.box(x + side, y + 0.088, 0.821 + off, 0.94, 0.122, 0.175, iron);
      m.plate(x + side, y + 0.098, 0.913 + off, 0.815, 0.057, j % 2 ? secondary : primary);
      if (n === 0 || n === 4 || n === 8) m.planter(x - side * 1.55, y, 0.75 + off, 0.42, 0.182);
    }
  }
  m.box(-0.79, top * 0.5 + 0.11, -0.38, 0.36, top - 0.17, 0.43, roof);
  m.box(-0.986, top * 0.5, -0.36, 0.041, top * 0.89, 0.066, primary);
  m.box(0.764, top * 0.5, 0.325, 0.241, top - 0.17, 0.28, iron);
  m.box(0.891, top * 0.5, 0.325, 0.03, top * 0.87, 0.044, secondary);
  if (n % 3 === 0) {
    m.drum(0.33, top + 0.28, -0.31, 0.312, 0.55, steel);
    m.drum(0.33, top + 0.56, -0.31, 0.326, 0.08, iron);
    m.drum(0.33, top + 0.572, -0.31, 0.214, 0.075, mint);
  } else m.cells(0.29, top + 0.035, -0.275, 0.78, 0.69);
  m.vent(-0.493, top + 0.04, -0.18, 0.46, 0.52);
  m.mast(-0.62, top + 0.04, -0.45, n === 5 ? 1.08 : 0.62);
  if (n === 6) {
    for (const s of [false, true]) m.box(0.949, top * 0.78, 0, 0.091, s ? 0.18 : 0.62, s ? 0.62 : 0.18, light);
  }
  if (cityScreens[id]) {
    for (const s of cityScreens[id]) {
      panel(m, s);
      if (s.y > top) {
        for (const sx of [-0.52, 0.52]) m.box(sx, top + 0.14, s.z - 0.06, 0.075, 0.34, 0.075, iron);
      }
    }
  }
}

function shop(m: Workshop, id: string, n: number) {
  const h = 1.21 + (n % 3) * 0.37;
  const casing = flavors[n % flavors.length];
  m.foot(1.97, 1.87);
  m.course(0, 0.17, -0.084, 1.83, h - 0.1, 1.56, 0.124, hull);
  m.box(0, 0.49, 0.716, 1.676, 0.64, 0.13, ink);
  for (let i = -3; i <= 3; i++) m.plate(i * 0.22, 0.384, 0.784, 0.184, 0.368, i === -1 ? glass : i > 1 ? mint : amber);
  m.box(0, 0.969, 0.715, 1.99, 0.085, 0.624, casing);
  m.box(0, 1.008, 0.952, 1.827, 0.046, 0.111, n % 2 ? primary : secondary);
  for (const s of cityScreens[id] || []) {
    panel(m, s);
    if (s.y > h) {
      for (const sx of [-0.52, 0.52]) m.box(sx, h + 0.24, s.z - 0.06, 0.07, 0.34, 0.07, steel);
    }
  }
  for (const sign of [-1, 1]) {
    m.box(0.811 * sign, 0.548, 0.91, 0.074, 0.828, 0.066, steel);
    m.box(0.811 * sign, 0.493, 0.955, 0.044, 0.312, 0.038, primary);
  }
  m.course(0, h + 0.066, -0.084, 1.91, 0.148, 1.65, 0.1, casing);
  if (n === 2 || n === 6) {
    m.box(0, h + 0.25, 0.03, 1.86, 0.097, 1.36, iron);
    m.drum(0, h + 0.31, 0.03, 0.591, 0.035, trim, 8);
    m.drum(0, h + 0.34, 0.03, 0.481, 0.04, ink, 8);
    for (const s of [-1, 1]) m.plate(0.159 * s, h + 0.37, 0, 0.086, 0.506, primary, true);
    m.plate(0, h + 0.37, 0, 0.32, 0.097, primary, true);
  } else {
    m.vent(-0.415, h + 0.215, -0.217, 0.72, 0.53);
    m.box(0.41, h + 0.39, -0.263, 0.57, 0.35, 0.68, iron);
    for (const i of [-1, 1]) m.drum(0.41 + i * 0.13, h + 0.652, -0.31, 0.09, 0.23, steel, 6);
    if (n % 2 === 0) m.cells(-0.2, h + 0.224, 0.385, 1.16, 0.435, 5);
    else m.planter(-0.2, h + 0.22, 0.394, 1.23, 0.373);
  }
  // The pharmacy cross, public bath stacks, rooftop game cabinet and fry-shop lanterns.
  if (n === 3) {
    m.box(-0.61, h + 0.57, 0.52, 0.57, 0.157, 0.114, mint);
    m.box(-0.61, h + 0.57, 0.52, 0.157, 0.57, 0.114, mint);
  } else if (n === 5) for (const x of [-0.6, -0.31]) m.drum(x, h + 0.666, -0.26, 0.114, 0.82, brass);
  else if (n === 4) {
    m.box(0.5, h + 0.55, 0.34, 0.65, 0.63, 0.28, iron);
    m.plate(0.5, h + 0.55, 0.486, 0.513, 0.451, primary);
  } else if (n === 0 || n === 1) for (const s of [-1, 1]) m.drum(s * 0.754, 0.74, 1.015, 0.081, 0.245, secondary, 6);
  else m.mast(0.75, h + 0.19, -0.52, 0.63);
}

function cottage(m: Workshop, n: number, sun: boolean, id?: string) {
  const crop = n >= 7;
  const wall = sun ? porcelain : n % 2 ? steel : trim;
  const roof = sun ? copper : n % 3 === 0 ? iron : n % 3 === 1 ? cedar : blue;
  const h = (sun ? 1.16 : 0.786) + (n % 3) * 0.164;
  const x = crop ? -0.458 : -0.206;
  const w = crop ? 0.768 : 1.31;
  m.foot(1.89, 1.78);
  m.box(x, h * 0.5 + 0.135, -0.205, w, h, 1.179, wall);
  m.box(x, 0.446, 0.396, w * 0.85, 0.49, 0.069, iron);
  for (let j = -1; j <= 1; j++) m.plate(x + w * j * 0.244, 0.451, 0.433, w * 0.18, 0.343, j === 0 ? glass : amber);
  if (n % 2 === 0 || crop) {
    for (const s of [-1, 1]) {
      m.box(x + s * w * 0.257, h + 0.259, -0.23, w * 0.64, 0.103, 1.38, roof, 0, -s * 0.326);
      if (n === 0 || sun) m.box(x + s * w * 0.26, h + 0.327, -0.297, w * 0.44, 0.047, 0.87, glass, 0, -s * 0.326);
    }
    m.box(x, h + 0.398, -0.23, 0.124, 0.097, 1.409, brass);
  } else {
    m.box(x, h + 0.17, -0.225, w + 0.205, 0.133, 1.331, roof);
    m.cells(x, h + 0.24, -0.265, w * 0.87, 0.878, 4);
  }
  m.box(x, 0.744, 0.479, w * 0.918, 0.063, 0.334, roof);
  m.box(x, 0.744, 0.649, w * 0.746, 0.042, 0.035, sun ? mint : secondary);
  if (crop) {
    for (let i = 0; i < 4; i++) {
      const px = 0.102 + 0.208 * i;
      m.box(px, 0.179, -0.04, 0.16, 0.073, 1.32, cedar);
      for (let j = 0; j < 5; j++)
        m.drum(px, 0.257, 0.46 - j * 0.259, 0.046, 0.126, (i + j) % 3 ? moss : leaf, 4, 0.119);
    }
    if (n === 8) m.drum(-0.37, h + 0.491, -0.433, 0.252, 0.4, glass, 7);
  } else if (n === 2 || n === 4 || sun) {
    m.box(0.582, 0.692, -0.268, 0.067, 1.12, 0.078, cedar);
    for (let j = 0; j < 3; j++)
      m.drum(0.578, 1.07 + j * 0.246, -0.274, 0.257 - j * 0.068, 0.377, j === 2 ? moss : leaf, 6, 0.465 - j * 0.082);
    m.planter(-0.465, 0.17, 0.67, 0.652, 0.23);
  } else {
    m.box(0.62, 0.491, -0.14, 0.485, 0.682, 0.812, iron);
    m.box(0.611, 0.872, -0.14, 0.553, 0.092, 0.916, roof);
    for (const j of [-1, 0, 1]) m.plate(0.62, 0.492 + j * 0.13, 0.27, 0.397, 0.043, steel);
    m.mast(-0.597, h + 0.209, -0.529, 0.569);
  }
  m.box(0.831, 0.406, 0.679, 0.081, 0.48, 0.084, steel);
  m.box(0.821, 0.657, 0.679, 0.139, 0.124, 0.123, mint);
  if (id && cityScreens[id]) {
    for (const s of cityScreens[id]) {
      panel(m, s);
      for (const sx of [-0.42, 0.42]) m.box(s.x + sx, s.y - 0.42, s.z - 0.06, 0.065, 0.36, 0.065, brass);
    }
  }
}

export function buildNeighborhoods(models: ModelMap<CpuMesh>) {
  apartments.forEach((id, i) => install(models, id, (m) => apartment(m, id, i)));
  shops.forEach((id, i) => install(models, id, (m) => shop(m, id, i)));
  fringe.forEach((id, i) => install(models, id, (m) => cottage(m, i, false, id)));
  spHomes.forEach((id, i) => install(models, id, (m) => (i === 5 ? shop(m, id, 5) : cottage(m, i, true, id))));
}
