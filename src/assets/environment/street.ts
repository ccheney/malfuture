import type { CpuMesh, ModelMap } from '../models.js';
import { BLINK_MODE, SPIN_PART } from '../../engine/meshBuilder.js';
import {
  Workshop,
  install,
  ink,
  iron,
  steel,
  porcelain,
  brass,
  copper,
  glass,
  primary,
  secondary,
  light,
  amber,
  beacon,
  blue,
  mint,
  cedar,
  paint,
  type Paint,
} from './workshop.js';
import { cityScreens, panel, type FacadeSign } from './skyline.js';

export const streetVariants: Record<string, string[]> = {
  streetLamp: ['tramLamp', 'lanternStandard', 'dockLight', 'courtLamp'],
  cyberFence: ['arcadeScreens', 'civicHedge', 'harborBollards', 'bikeRack'],
  parkedCar: ['taxiStand', 'podVan', 'superCoupe', 'cargoTrike'],
  cyberCrateCluster: ['coldParcels', 'dockBoxes', 'glassBales'],
  holoBillboard: ['guestMarquee', 'cinemaPanel'],
};
const crimson = paint([0.82, 0.072, 0.055], 0.26);
const staticSign = (y: number, w: number, h: number, z: number, slotType: string, x = 0): FacadeSign => ({
  x,
  y,
  z,
  w,
  h,
  yaw: 0,
  slotType,
});
cityScreens.neonBillboardStack = [
  staticSign(1.94, 1.91, 0.56, 0.43, 'market', -0.1),
  staticSign(3.011, 1.8, 1.01, 0.38, 'roster', 0.12),
  staticSign(4.01, 1.57, 0.52, 0.31, 'wide', -0.04),
];
cityScreens.holoBillboard = [
  staticSign(2.52, 2.68, 1.34, 0.24, 'billboard'),
  { ...staticSign(2.52, 2.68, 1.34, -0.24, 'billboard'), yaw: Math.PI },
];
cityScreens.neonSign = [staticSign(1.68, 0.637, 1.29, 0.21, 'tall')];
for (const id of streetVariants.holoBillboard) {
  const slotType = id === 'guestMarquee' ? 'roster' : 'billboard';
  const front = staticSign(3.32, 3.37, 1.69, 0.336, slotType);
  cityScreens[id] = [front, { ...front, yaw: Math.PI, z: -front.z, slotType }];
}
function sign(m: Workshop, id: string) {
  const signs = cityScreens[id],
    last = signs[signs.length - 1],
    h = last.y + last.h * 0.5,
    w = last.w;
  m.course(0, -0.149, 0, Math.min(w * 0.7, 1.123), 0.38, 0.61, 0.115, iron);
  for (const s of [-1, 1]) {
    const x = Math.min(0.414, w * 0.34) * s;
    m.box(x, h * 0.5, 0, 0.123, h, 0.181, steel);
    m.box(x, 0.556, 0, 0.243, 0.782, 0.303, ink);
    m.box(x, 0.81, 0.158, 0.175, 0.102, 0.028, secondary);
    m.box(x, h - 0.24, -0.11, 0.137, 0.73, 0.08, brass);
  }
  for (const p of signs) {
    panel(m, p);
    m.box(p.x, p.y, p.z * 0.5, p.w + 0.071, p.h + 0.066, Math.max(0.065, Math.abs(p.z) - 0.191), iron);
    for (const s of [-1, 1])
      m.box(p.x + s * (p.w * 0.5 + 0.082), p.y, p.z * 0.81, 0.061, p.h * 0.89, 0.079, {
        ...primary,
        blinkMode: BLINK_MODE.DYING_NEON,
      });
  }
  if (w > 1.4) {
    m.box(0, h + 0.139, 0, w + 0.21, 0.091, 0.732, ink);
    m.cells(0.041, h + 0.191, 0, w * 0.849, 0.506, 7);
    for (const s of [-1, 1]) m.box(w * 0.43 * s, h + 0.221, 0, 0.066, 0.108, 0.068, beacon);
    m.beam([-0.29, 0.74, 0], [w * 0.43, signs[0].y - signs[0].h * 0.5, 0.074], 0.08, iron);
    m.beam([0.29, 0.74, 0], [-w * 0.43, signs[0].y - signs[0].h * 0.5, 0.074], 0.08, iron);
  }
}
function lamp(m: Workshop, i: number) {
  m.drum(0, 0.076, 0, 0.112, 0.268, iron, 6, 0.19);
  const h = i === 2 ? 2.25 : i === 0 ? 1.89 : 1.62;
  m.box(0, h * 0.5, 0, 0.073, h, 0.079, i === 2 ? cedar : iron);
  m.box(0, 0.42, 0, 0.134, 0.32, 0.143, steel);
  m.box(0, 0.472, 0.074, 0.08, 0.075, 0.022, amber);
  if (i === 2) {
    m.box(0, h, 0, 0.948, 0.083, 0.137, crimson);
    for (const s of [-1, 1]) {
      const x = s * 0.32,
        start = m.vertexCount;
      m.box(x, h - 0.12, 0, 0.041, 0.24, 0.04, ink);
      m.drum(x, h - 0.32, 0, 0.136, 0.226, crimson, 7, 0.149);
      m.drum(x, h - 0.32, 0, 0.151, 0.079, amber, 7);
      m.box(x, h - 0.489, 0, 0.038, 0.14, 0.032, brass);
      m.markSpinRange(start, SPIN_PART.PENDULUM, x, h);
    }
  } else {
    m.beam([0, h - 0.49, 0], [0, h, 0.39], 0.062, steel);
    m.box(0, h, 0.294, 0.089, 0.079, 0.683, iron);
    m.box(0, h, 0.533, i === 4 ? 0.314 : 0.211, 0.108, 0.354, i === 4 ? brass : steel);
    m.box(0, h - 0.065, 0.531, 0.178, 0.037, 0.313, i === 3 ? amber : i === 4 ? light : primary);
    if (i === 1 || i === 4) {
      m.box(0.11, h * 0.734, 0.043, 0.221, 0.471, 0.039, blue);
      m.plate(0.111, h * 0.745, 0.067, 0.106, 0.274, mint);
    }
    if (i === 3) m.box(0, h + 0.097, 0, 0.114, 0.13, 0.11, beacon);
  }
}
function verge(m: Workshop, i: number) {
  for (const s of [-1, 1]) {
    m.box(s * 0.514, 0.341, 0, 0.101, 0.74, 0.174, iron);
    m.box(s * 0.514, 0.678, 0, 0.112, 0.048, 0.206, i === 3 ? amber : primary);
  }
  if (i === 2) {
    m.planter(0, 0.05, 0, 1.18, 0.39);
    m.box(0, 0.521, 0, 1.06, 0.243, 0.272, paint([0.18, 0.35, 0.18]));
  } else if (i === 4) {
    for (let j = -1; j <= 1; j++)
      for (const s of [-1, 1]) m.beam([j * 0.29, 0.035, 0.223 * s], [j * 0.29, 0.384, 0], 0.036, steel);
    m.box(0, 0.401, 0, 1.13, 0.043, 0.048, mint);
  } else if (i === 3) {
    for (const s of [-1, 1]) m.beam([s * 0.478, 0.579, 0], [0, 0.382, 0.039], 0.038, cedar);
    m.drum(0, 0.128, 0.129, 0.177, 0.226, steel);
  } else {
    m.box(0, 0.336, 0, 1.014, 0.441, 0.088, ink);
    m.box(0, 0.54, 0, 1.06, 0.066, 0.14, steel);
    for (let j = -3; j <= 3; j++)
      m.box(j * 0.131, 0.342, 0, 0.036, 0.293, 0.102, i === 1 ? secondary : steel, 0, -0.393);
    m.box(0, 0.24, -0.053, 0.94, 0.048, 0.014, primary);
  }
}
// Side profile from tail to nose, extruded across the body and pinched in at the roof.
type Station = [z: number, y: number, half: number];
function skin(m: Workshop, line: Station[], floor: number, finish: (i: number) => Paint, side: Paint) {
  for (let i = 1; i < line.length; i++) {
    const [z0, y0, w0] = line[i - 1],
      [z1, y1, w1] = line[i];
    m.addQuad([-w0, y0, z0], [-w1, y1, z1], [w1, y1, z1], [w0, y0, z0], finish(i));
    const f0 = line[0][2],
      base = Math.max(f0, line[line.length - 1][2]);
    m.addQuad([base, floor, z0], [w0, y0, z0], [w1, y1, z1], [base, floor, z1], side);
    m.addQuad([-base, floor, z1], [-w1, y1, z1], [-w0, y0, z0], [-base, floor, z0], side);
  }
  const [tz, ty, tw] = line[0],
    [nz, ny, nw] = line[line.length - 1];
  m.addQuad([tw, floor, tz], [-tw, floor, tz], [-tw, ty, tz], [tw, ty, tz], side);
  m.addQuad([-nw, floor, nz], [nw, floor, nz], [nw, ny, nz], [-nw, ny, nz], side);
}
// Sedan, taxi, van, coupe and cargo trike. About ten pixels long in a match, so shape beats detail.
function vehicle(m: Workshop, i: number) {
  const van = i === 2,
    low = i === 3,
    trike = i === 4;
  const w = trike ? 0.13 : 0.158;
  const shell = [steel, brass, porcelain, crimson, blue][i];
  const deck = low ? 0.115 : van ? 0.15 : 0.137,
    roof = low ? 0.172 : van ? 0.3 : 0.226;
  skin(
    m,
    [
      [-0.27, deck - 0.012, w * 0.94],
      [-0.2, deck + 0.008, w],
      [0.08, deck, w],
      [0.23, deck - 0.02, w * 0.95],
      [0.272, deck - 0.05, w * 0.84],
    ],
    0.045,
    () => shell,
    shell
  );
  const cabin: Station[] = van
    ? [
        [-0.262, deck, w * 0.95],
        [-0.25, roof, w * 0.86],
        [0.1, roof, w * 0.86],
        [0.215, deck - 0.008, w * 0.93],
      ]
    : [
        [low ? -0.215 : trike ? -0.05 : -0.2, deck, w * 0.93],
        [low ? -0.08 : trike ? -0.03 : -0.135, roof, w * 0.72],
        [low ? 0.02 : 0.045, roof, w * 0.72],
        [low ? 0.16 : 0.145, deck - 0.004, w * 0.9],
      ];
  skin(m, cabin, deck - 0.004, (k) => (k === 2 ? shell : glass), van ? shell : glass);
  if (i === 1) m.box(0, roof + 0.02, -0.04, 0.12, 0.036, 0.05, amber);
  if (van) m.box(0, roof + 0.014, -0.09, 0.17, 0.028, 0.16, iron);
  if (low) {
    m.box(0, 0.168, -0.247, w * 2.05, 0.014, 0.062, ink);
    for (const s of [-1, 1]) m.box(s * w * 0.6, 0.134, -0.243, 0.014, 0.06, 0.034, ink);
    m.plate(0, deck + 0.004, 0.17, 0.05, 0.13, porcelain, true);
  }
  for (const t of [-1, 1]) m.box(0, 0.062, t * 0.272, w * 1.74, 0.034, 0.026, iron);
  if (trike) m.course(0, deck, -0.165, 0.25, 0.135, 0.2, 0.03, copper);
  for (const s of [-1, 1]) {
    for (const t of [-1, 1]) {
      m.addPrism(s * w * 0.96, 0.058, t * 0.168, 8, 0.062, 0.062, 0.05, { axis: 'x', ...ink });
      m.box(s * (w * 0.96 + 0.026), 0.058, t * 0.168, 0.01, 0.05, 0.05, steel);
    }
    m.box(s * w * 0.62, deck - 0.045, 0.268, 0.066, 0.026, 0.02, light);
    m.box(s * w * 0.62, deck - 0.03, -0.272, 0.072, 0.024, 0.014, crimson);
  }
}
function crates(m: Workshop, i: number) {
  const finish = [copper, porcelain, blue, glass][i];
  for (const s of [-1, 1]) {
    m.box(s * 0.311, 0.213, -0.041, 0.545, 0.44, 0.79, finish);
    for (const j of [-1, 1]) m.box(s * 0.31 + j * 0.159, 0.223, -0.041, 0.046, 0.465, 0.808, iron);
    m.plate(s * 0.31, 0.225, 0.36, 0.191, 0.097, amber);
  }
  m.box(0.023, 0.67, -0.098, 0.72, 0.407, 0.65, iron);
  m.box(0.023, 0.894, -0.098, 0.757, 0.073, 0.696, finish);
  m.box(0.023, 0.631, 0.239, 0.516, 0.141, 0.025, i === 1 ? mint : secondary);
  for (const x of [-0.2, 0.2]) m.box(x, 0.72, -0.096, 0.038, 0.459, 0.708, steel);
}
function crossing(m: Workshop, i: number) {
  const h = i === 2 ? 2.49 : 1.41;
  for (const s of [-1, 1]) {
    const x = 1.11 * s;
    m.drum(x, 0.109, 0, 0.308, 0.39, iron, 6, 0.424);
    m.box(x, h * 0.5, 0, 0.214, h, 0.68, steel);
    m.box(x, h * 0.616, 0.365, 0.127, h * 0.48, 0.065, i === 1 ? copper : secondary);
    m.beam([x, h * 0.58, 0], [x * 0.493, h, 0], 0.101, iron);
    if (i === 1) m.box(x, h + 0.419, 0, 0.112, 0.83, 0.112, steel, 0, s * 0.32);
  }
  if (i === 1) {
    for (const s of [-1, 1]) m.box(0.918 * s, h, 0.085, 0.933, 0.315, 1.133, iron, 0, s * 0.223);
    for (let j = 0; j < 4; j++) m.box(0.423, h - 0.038, j * 0.194 - 0.31, 0.481, 0.041, 0.047, copper, 0, 0.422);
  } else {
    m.box(0, h, 0, 2.919, 0.182, 0.795, iron);
    for (const s of [-1, 1]) {
      if (i === 0) m.addPrism(0, h + 0.264, s * 0.201, 8, 0.175, 0.175, 2.87, { axis: 'x', ...copper });
      else m.box(0, h + 0.172, 0.29 * s, 2.97, 0.121, 0.135, steel);
      m.box(0, h, s * 0.397, 2.53, 0.042, 0.043, i === 0 ? amber : primary);
    }
    for (let j = -1; j <= 1; j++) m.box(0.868 * j, h + 0.279, 0, 0.094, 0.45, 0.811, iron);
  }
}
export function buildStreet(models: ModelMap<CpuMesh>) {
  for (const id of ['holoBillboard', 'neonBillboardStack', 'neonSign', ...streetVariants.holoBillboard])
    install(models, id, (m) => sign(m, id));
  for (const [kind, fn] of Object.entries({
    streetLamp: lamp,
    cyberFence: verge,
    parkedCar: vehicle,
    cyberCrateCluster: crates,
  })) {
    [kind, ...streetVariants[kind]].forEach((id, i) => install(models, id, (m) => fn(m, i)));
  }
  ['pipeBridge', 'ruinedOverpass', 'monorailGantry'].forEach((id, i) => install(models, id, (m) => crossing(m, i)));
  install(models, 'skyDrone', (m) => {
    m.course(0, 5.93, 0, 0.538, 0.241, 0.631, 0.125, iron);
    for (const s of [-1, 1]) {
      m.box(s * 0.259, 6.063, 0, 0.44, 0.103, 0.167, steel, 0, s * 0.17);
      for (const t of [-1, 1]) {
        const x = s * 0.466,
          z = t * 0.264;
        m.drum(x, 6.113, z, 0.184, 0.127, iron);
        m.drum(x, 6.066, z, 0.194, 0.043, primary);
        const v = m.vertexCount;
        m.box(x, 6.195, z, 0.342, 0.028, 0.044, steel);
        m.markSpinRange(v, SPIN_PART.RADAR_Y, x, z);
      }
    }
    m.box(0, 6.04, 0.32, 0.227, 0.074, 0.035, mint);
  });
}

// Flush cabinets where a tall piece of street furniture would foul the train.
export const trackFurniture = ['railSwitchBox', 'railInspectionPad', 'railContactFrame'];
export function buildTrackFurniture(models: ModelMap<CpuMesh>) {
  for (const [index, id] of trackFurniture.entries())
    install(models, id, (m) => {
      const span = index === 0 ? 0.81 : 1.6;
      m.course(0, -0.149, 0, span, 0.23, 0.716, 0.083, iron);
      for (let n = -3; n <= 3; n++) m.plate(n * span * 0.11, 0.084, 0, span * 0.056, 0.53, n % 2 ? steel : ink, true);
      for (const s of [-1, 1])
        m.box(0, 0.103, 0.32 * s, span * 0.85, 0.048, 0.05, { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE });
      if (index === 0) m.vent(0, 0.09, 0.02, 0.48, 0.355);
      if (index !== 2) return;
      // Power cable continues over the tracks on a deep portal truss.
      for (const s of [-1, 1]) {
        m.box(s * 3.25, 1.73, 0, 0.176, 5.31, 0.256, steel);
        m.box(s * 3.25, 0.32, 0, 0.35, 1.64, 0.471, iron);
        m.box(s * 3.25, 0.926, 0, 0.352, 0.115, 0.479, brass);
        m.beam([s * 3.25, 3.42, 0], [s * 2.47, 4.193, 0], 0.125, iron);
        m.box(s * 3.25, 4.416, 0, 0.105, 0.163, 0.143, beacon);
        m.box(0, 4.22, s * 0.182, 6.744, 0.136, 0.072, steel);
      }
      m.box(0, 4.17, 0, 6.79, 0.093, 0.465, iron);
      m.box(0, 4.112, 0, 3.235, 0.052, 0.243, primary);
      for (let i = -6; i <= 6; i++) m.box(i * 0.487, 4.348, 0, 0.089, 0.25, 0.445, i % 3 === 0 ? brass : iron);
    });
}
