/** The flight hull and the nine salvage modules are made from the same ribs.
 * +Z is forward. A module is centered on its fracture plane for placement. */
import type { CpuMesh, ModelMap } from '../models.js';
import { Workshop, paint, type Paint, ink, steel, brass, light, beacon } from './workshop.js';

const night = paint([0.046, 0.066, 0.114], 0, 0, 0.6),
  plate = paint([0.146, 0.205, 0.298], 0, 0, 0.42),
  armor = paint([0.41, 0.504, 0.592], 0, 0, 0.45),
  enamel = paint([0.79, 0.808, 0.788], 0, 0, 0.32),
  vermilion = paint([0.812, 0.156, 0.071]),
  gold = paint([1, 0.43, 0.071], 0.6),
  ion = paint([0.25, 0.888, 1], 1.22),
  hot = paint([1, 0.203, 0.025], 1.6),
  glass = paint([0.04, 0.195, 0.32], 0.27);
const sides = [-1, 1] as const;
type Station = [z: number, x: number, y: number, w: number, h: number];
// Loft successive octagonal frames, keeping hard facets at changes of section.
function loft(m: Workshop, sections: Station[], roof: Paint, flank: Paint, under: Paint = night) {
  const rings = sections.map(([z, x, y, w, h]) =>
    [
      [-0.69, 1],
      [0.69, 1],
      [1, 0.42],
      [1, -0.45],
      [0.6, -1],
      [-0.6, -1],
      [-1, -0.45],
      [-1, 0.42],
    ].map(([dx, dy]): [number, number, number] => [x + dx * w, y + dy * h, z])
  );
  for (let i = 1; i < rings.length; i++) {
    const a = rings[i - 1],
      b = rings[i];
    for (let j = 0; j < 8; j++) {
      const k = (j + 1) % 8;
      m.addQuad(a[j], b[j], b[k], a[k], j === 0 ? roof : j >= 3 && j <= 5 ? under : flank);
    }
  }
  for (const i of [0, rings.length - 1]) {
    const pts = rings[i],
      [z, x, y] = sections[i];
    for (let j = 0; j < 8; j++)
      m.addTriangle([x, y, z], pts[i ? (j + 1) % 8 : j], pts[i ? j : (j + 1) % 8], null, null, null, flank);
  }
}
function engine(m: Workshop, x: number, y: number, z: number, r: number, damaged: boolean) {
  for (const [offset, size, len, material] of [
    [0.73, 1.13, 1.43, plate],
    [0.59, 1.2, 0.135, armor],
    [0.18, 1.11, 0.17, ink],
    [0.095, 1.13, 0.065, brass],
    [0, 0.98, 0.156, night],
    [-0.085, 0.8, 0.046, damaged ? hot : ion],
    [-0.117, 0.62, 0.044, damaged ? night : light],
    [-0.142, 0.34, 0.03, damaged ? gold : ion],
  ] as const) {
    m.addPrism(x, y, z + offset, 12, size * r, size * r, len, { axis: 'z', ...material });
  }
  for (let j = 0; j < 12; j++) {
    const a = (j * Math.PI) / 6;
    m.box(
      x + Math.sin(a) * r * 1.04,
      y + Math.cos(a) * r * 1.04,
      z + 0.27,
      r * 0.27,
      0.088,
      0.52,
      j % 3 ? steel : vermilion,
      0,
      -a
    );
  }
}
function bridge(m: Workshop) {
  // Conning spire, two outrigged observation decks, recessed panorama and aerials.
  m.course(0, 1.07, -0.63, 2.3, 0.47, 2.72, 0.4, plate);
  m.course(0, 1.54, -0.69, 1.65, 0.32, 2.18, 0.27, enamel);
  m.course(0, 1.86, -0.72, 1.36, 0.62, 1.63, 0.28, night);
  for (const s of sides) {
    m.beam([s * 0.58, 1.61, -1.29], [s * 0.38, 3.16, -1.43], 0.25, armor);
    m.mast(s * 0.58, 2.31, -1.21, s < 0 ? 1.36 : 1.02);
    m.box(s * 0.474, 2.16, 0.16, 0.24, 0.55, 1.4, vermilion, 0, 0, 0.15);
    m.beam([s * 0.85, 1.07, -0.13], [s * 1.53, 2.21, -0.71], 0.12, steel);
  }
  for (let layer = 0; layer < 2; layer++) {
    const w = layer ? 1.8 : 3.46,
      y = 2.2 + layer * 0.53,
      z = -0.55 - layer * 0.46;
    m.course(0, y, z, w, 0.145, 1.02, 0.18, plate);
    m.course(0, y + 0.145, z, w * 0.96, 0.167, 0.96, 0.17, glass);
    m.course(0, y + 0.312, z, w, 0.098, 1.02, 0.17, enamel);
    for (let j = -6; j <= 6; j++) m.plate(j * w * 0.061, y + 0.224, z + 0.482, w * 0.049, 0.071, j === 0 ? light : ion);
    for (const s of sides) m.box(s * w * 0.482, y + 0.23, z, 0.016, 0.053, 0.52, ion);
  }
  m.mast(0, 3, -1.22, 1.04);
  m.box(0, 3.53, -1.22, 0.62, 0.059, 0.12, armor);
}
function center(section: number, down: boolean) {
  const m = new Workshop(),
    bow = section === 0,
    mid = section === 1;
  const aft = section === 2;
  const w = mid ? 1.61 : 1.44;
  loft(
    m,
    bow
      ? [
          [-2.46, 0, 0, 1.51, 1.02],
          [-0.61, 0, 0.04, 1.41, 0.91],
          [1.46, 0, -0.02, 0.88, 0.62],
          [3.14, 0, -0.1, 0.27, 0.29],
        ]
      : mid
        ? [
            [-2.45, 0, 0, 1.53, 1.03],
            [0.23, 0, 0.06, 1.75, 1.19],
            [2.45, 0, 0, 1.51, 1.02],
          ]
        : [
            [-2.05, 0, 0.05, 1.91, 0.81],
            [0.45, 0, 0, 1.81, 1.22],
            [2.45, 0, 0, 1.53, 1.03],
          ],
    armor,
    plate
  );
  for (const s of sides) {
    for (let i = 0; i < 5; i++) {
      const z = -2.05 + i * 0.91,
        size = bow ? 1 - 0.124 * i : 1,
        x = s * (w + 0.1) * size;
      m.box(x, 0.125, z, 0.22, 0.724, 0.79, night, bow ? -s * 0.21 : 0);
      m.box(x + s * 0.135, 0.21, z, 0.078, 0.45, 0.713, i === 1 ? vermilion : armor, bow ? -s * 0.21 : 0, 0, 0.05);
      for (let j = 0; j < 4; j++)
        m.box(x + s * 0.176, 0.11, z - 0.21 + j * 0.15, 0.04, 0.067, 0.094, down ? hot : ion, bow ? -s * 0.21 : 0);
      m.box(s * 0.61 * size, -(bow ? 0.85 - 0.093 * i : 0.99), z, 0.79 * size, 0.19, 0.787, i % 2 ? plate : ink);
      m.box(s * 0.61 * size, -(bow ? 0.956 - 0.093 * i : 1.093), z, 0.59 * size, 0.04, 0.065, hot);
    }
    if (bow) {
      loft(
        m,
        [
          [-2.38, s * 0.85, 0.77, 0.46, 0.32],
          [-0.43, s * 0.9, 0.66, 0.51, 0.35],
          [2.49, s * 0.51, 0.27, 0.25, 0.26],
          [3.5, s * 0.24, 0.08, 0.13, 0.11],
        ],
        enamel,
        steel
      );
      m.beam([s * 0.638, 0.83, -0.38], [s * 0.271, 0.241, 3.21], 0.058, gold);
      for (let j = 0; j < 4; j++)
        m.box(s * 0.88, 1.117 - j * 0.041, -1.56 + j * 0.295, 0.78, 0.068, 0.12, vermilion, 0, 0, 0.12);
      m.beam([s * 0.69, -0.22, 2.26], [s * 0.27, -0.105, 3.44], 0.11, hot);
    } else if (aft) {
      engine(m, s * 1.01, -0.04, -2.49, 0.7, down);
      m.box(s * 0.99, 1.26, 0.6, 0.91, 0.34, 3.45, plate);
      m.vent(s * 0.99, 1.45, 0.27, 0.79, 2.09, steel);
      m.box(s * 1.51, 1.29, 0.71, 0.091, 0.17, 2.48, vermilion);
    }
  }
  if (bow) {
    m.course(0, 1, -1.195, 0.79, 0.22, 2.49, 0.18, night);
    for (let i = 0; i < 10; i++) m.plate(0, 1.225, -2.14 + i * 0.217, 0.57, 0.105, i % 3 ? armor : ion, true);
    m.beam([0, 0.993, 0.01], [0, 0.204, 3.029], 0.097, ion);
  } else if (mid) {
    bridge(m);
    m.drum(0, 1.28, 1.46, 0.757, 0.28, ink, 12);
    m.drum(0, 1.453, 1.46, 0.64, 0.091, brass, 12);
    m.drum(0, 1.53, 1.46, 0.498, 0.106, down ? hot : ion, 12);
    for (let j = 0; j < 3; j++) m.box(-0.24 + j * 0.24, 1.616, 1.46, 0.083, 0.092, 1.11, plate);
  } else {
    engine(m, 0, -0.252, -2.64, 0.42, down);
    for (let j = 0; j < 7; j++) m.box(0, 1.294, -0.924 + j * 0.445, 0.78, 0.156, 0.221, j === 2 ? gold : steel);
  }
  if (down) {
    // Broken bulkheads expose the transverse ribs and molten service conduits.
    for (const end of sides)
      if (mid || end === (bow ? -1 : 1)) {
        m.box(0, 0.14, 2.39 * end, 2.78, 1.42, 0.238, night);
        for (let i = 0; i < 9; i++) {
          const x = -1.23 + i * 0.307;
          const y = Math.sin(i * 4 + section) * 0.38;
          m.box(x, 0.2 + y, 2.53 * end, 0.178, 1.12 + y, 0.212, i % 3 ? ink : vermilion, 0, 0.12 * i);
          m.beam(
            [x, y - 0.14, 2.61 * end],
            [x + 0.17, y + 0.24, (2.67 + (i % 3) * 0.21) * end],
            i % 2 ? 0.086 : 0.034,
            i % 2 ? brass : hot
          );
        }
      }
    for (let i = 0; i < 6; i++)
      m.beam([-0.94 + i * 0.29, 1.23, -0.23 + i * 0.28], [-0.81 + i * 0.29, 1.25, -0.41 + i * 0.28], 0.064, hot);
  }
  return m;
}
function sideBank(k: number, s: number, down: boolean) {
  const m = new Workshop(),
    bow = k === 0,
    mid = k === 1;
  const x = mid ? 3.52 : bow ? 2.04 : 3.14;
  const sign = s;
  if (mid) {
    // A swept delta silhouette with inset hangars.
    loft(
      m,
      [
        [-2.46, sign * 3.26, 0.17, 1.89, 0.45],
        [-1.22, sign * 2.95, 0.13, 1.68, 0.58],
        [2.395, sign * 1.63, 0.04, 0.63, 0.4],
      ],
      armor,
      plate
    );
    loft(
      m,
      [
        [-2.24, sign * 4.41, 0.445, 0.61, 0.27],
        [-1.1, sign * 4.11, 0.474, 0.47, 0.31],
        [1.86, sign * 2.07, 0.416, 0.264, 0.152],
      ],
      enamel,
      ironBlue()
    );
    m.beam([s * 4.7, 0.736, -2.04], [s * 2.18, 0.623, 1.95], 0.084, vermilion);
    m.beam([s * 4.57, 0.136, -1.15], [s * 2.35, 0.19, 2.02], 0.059, ion);
    m.box(s * 4.79, 0.46, -2.171, 0.164, 0.151, 0.175, beacon);
  } else if (bow) {
    loft(
      m,
      [
        [-2.39, s * 1.76, 0, 0.65, 0.56],
        [-0.74, s * 1.97, -0.03, 0.48, 0.469],
        [2.007, s * 1.363, -0.08, 0.168, 0.227],
      ],
      plate,
      steel
    );
    m.beam([s * 2.019, 0.497, -2.2], [s * 1.47, 0.191, 1.77], 0.129, enamel);
    m.beam([s * 2.436, 0.043, -1.36], [s * 1.57, 0.037, 1.74], 0.053, down ? gold : ion);
  } else {
    loft(
      m,
      [
        [-2.053, s * 2.96, 0, 1.07, 0.76],
        [0.253, s * 2.86, -0.015, 1.184, 0.93],
        [2.42, s * 2.588, 0.193, 1.47, 0.66],
      ],
      armor,
      ink
    );
    engine(m, 2.72 * s, 0.1, -2.314, 0.824, down);
    engine(m, 3.893 * s, -0.1, -1.75, 0.372, down);
    m.course(s * 2.765, 0.76, -0.033, 1.36, 0.341, 3.19, 0.23, plate);
    m.vent(s * 2.747, 1.109, -0.28, 1.11, 1.74);
    m.beam([s * 3.484, 0.675, 0.02], [s * 3.87, 2.199, -1.962], 0.31, vermilion);
    m.beam([s * 3.717, 0.921, 1.287], [s * 3.87, 2.199, -1.962], 0.184, enamel);
    m.box(s * 3.871, 2.333, -2.012, 0.073, 0.149, 0.119, beacon);
  }
  for (let j = 0; j < 4; j++) {
    const z = -1.95 + j * 0.53;
    const xx = mid ? x - 0.38 * j : x - 0.06 * j;
    const y = mid ? 0.747 : bow ? 0.51 : 1.008;
    m.box(s * xx, y, z, 0.59, 0.136, 0.372, j === 1 ? vermilion : plate, mid ? -s * 0.52 : 0);
    m.box(s * xx, y + 0.073, z, 0.339, 0.02, 0.049, down ? hot : light, mid ? -s * 0.52 : 0);
  }
  return m;
}
function ironBlue() {
  return paint([0.204, 0.347, 0.443], 0, 0, 0.31);
}
export function buildDreadnought(): ModelMap<CpuMesh> {
  const ship = new Workshop(),
    result: ModelMap<CpuMesh> = {};
  for (const [k, end] of ['bow', 'mid', 'stern'].entries()) {
    const id = 'salvage_' + end;
    const z = 4.9 * (1 - k);
    ship.merge(center(k, false), 0, 0, z);
    result[id] = center(k, true).model(id);
    for (const s of sides) {
      ship.merge(sideBank(k, s, false), 0, 0, z);
      const side = id + (s < 0 ? '_port' : '_starboard');
      result[side] = sideBank(k, s, true).model(side);
    }
  }
  result.orbital_freighter = ship.model('orbital_freighter');
  const load = new Workshop();
  load.course(0, 0.023, 0, 1.32, 0.47, 1.75, 0.23, night);
  load.box(0, 0.519, 0, 1.083, 0.25, 1.41, enamel, 0.065, 0.11);
  for (const s of sides) {
    load.box(0, 0.684, s * 0.36, 1.22, 0.077, 0.145, vermilion);
    load.box(s * 0.57, 0.328, 0, 0.074, 0.526, 1.66, steel);
    load.box(s * 0.615, 0.38, 0, 0.029, 0.079, 1.12, ion);
  }
  load.vent(0, 0.703, 0, 0.721, 0.55, plate);
  result.hull_load = load.model('hull_load');
  const rock = new Workshop();
  for (let i = 0; i < 5; i++) {
    const a = i * 2.4;
    rock.addPrism(0.33 * Math.cos(a), 0.18 * Math.sin(a * 3), 0.31 * Math.sin(a), 5, 0.38, 0.68, 1.21, {
      ...(i === 3 ? hot : plate),
      rot: [a, a * 0.75, a * 0.6],
    });
  }
  result.falling_slag = rock.model('falling_slag');
  return result;
}
