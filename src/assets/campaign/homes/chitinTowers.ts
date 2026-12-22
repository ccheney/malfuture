import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { Growth, sides, turn } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import type { Workshop } from '../../environment/workshop.js';
import type { MaterialDef, Vec3Tuple } from '../../models.js';

const tide = { ...C.pink, color: [0.13, 0.87, 0.86] } satisfies MaterialDef;
const pollen = { ...C.lime, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const silk = { ...C.pink, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const honey = { ...C.gold, emissive: 0.59 };
const mulberry = { ...C.plate, color: [0.46, 0.21, 0.42] } satisfies MaterialDef;

// Each course follows the changing centre and girth of the stem. Scale
// edges project past the slit windows and catch the light on all sides.
type Course = [x: number, y: number, z: number, rx: number, rz: number];
function chambers(m: Growth, levels: Course[], n: number, light: MaterialDef, offset = 0) {
  const vertex = ([x, y, z, rx, rz]: Course, i: number, k = 1): Vec3Tuple => {
    const a = ((i - 0.5) * turn) / n;
    return [x + rx * k * Math.sin(a), y, z + rz * k * Math.cos(a)];
  };
  for (let j = 1; j < levels.length; j++) {
    const lo = levels[j - 1],
      hi = levels[j];
    for (let i = 0; i < n; i++) {
      const a = vertex(lo, i),
        b = vertex(lo, i + 1),
        c = vertex(hi, i + 1),
        d = vertex(hi, i);
      const t = i * 7 + j * 3 + offset;
      m.addQuad(a, b, c, d, t % 3 ? C.shell : mulberry);
      const e = vertex(hi, i, 1.12),
        f = vertex(hi, i + 1, 1.12);
      const lip: Vec3Tuple = [(e[0] + f[0]) * 0.5, e[1] - (hi[1] - lo[1]) * 0.23, (e[2] + f[2]) * 0.5];
      m.addTriangle(f, e, lip, null, null, null, t % 2 ? C.ridge : C.plate);
      m.addQuad(d, c, f, e, t % 3 ? C.horn : C.bone, [0, 1, 0]);
      // Soft hexagonal light wells, with the occasional dark bunk.
      const p = (s: number, u: number, outset = 0.064): Vec3Tuple => [
        (a[0] * (1 - s) + b[0] * s) * (1 - u) + (d[0] * (1 - s) + c[0] * s) * u + outset * Math.sin((i * turn) / n),
        lo[1] + (hi[1] - lo[1]) * u,
        (a[2] * (1 - s) + b[2] * s) * (1 - u) + (d[2] * (1 - s) + c[2] * s) * u + outset * Math.cos((i * turn) / n),
      ];
      const col = t % 9 === 1 ? C.plate : t % 4 === 0 ? honey : t % 5 === 0 ? C.iris : light;
      const sill = t % 2 ? 0.27 : 0.16;
      const left = p(sill, 0.31),
        right = p(1 - sill, 0.31),
        upper = p(1 - sill, 0.54),
        lower = p(sill, 0.54);
      m.addQuad(left, right, upper, lower, col);
      m.addTriangle(left, p(0.5, 0.1, 0.19), right, null, null, null, t % 2 ? C.root : C.throat);
      m.addTriangle(upper, p(0.5, 0.7, 0.14), lower, null, null, null, t % 4 ? col : C.sun);
      if (t % 3 === 0)
        m.addQuad(p(0.47, 0.26, 0.13), p(0.53, 0.26, 0.13), p(0.53, 0.62, 0.13), p(0.47, 0.62, 0.13), C.seam);
      if (j === levels.length - 1)
        m.addTriangle([hi[0], hi[1] + 0.43, hi[2]], d, c, null, null, null, t % 2 ? C.plate : C.ridge);
    }
  }
}

function tassel(m: Growth, x: number, y: number, z: number, len: number, r: number, light: MaterialDef) {
  const first = m.vertexCount;
  m.stem(
    [
      [x, y, z, 0.055],
      [x, y - len, z, 0.038],
    ],
    C.bone
  );
  m.gem(x, y - len - r * 1.55, z, r, r * 2.2, C.plate, light, C.gleam);
  m.markSpinRange(first, SPIN_PART.PENDULUM, x, y);
}

// The upper wards lean out to leave a light well above a central bridge.
// A small flight of couriers transfers pollen across the two roof gardens.
function crown(m: Growth) {
  for (const s of sides) {
    const z = -s * 0.64;
    const levels: Course[] = [];
    for (let i = 0; i <= 8; i++) {
      const belly = Math.sin(i * 0.54);
      levels.push([
        s * (3.18 + i * 0.13),
        i * (s < 0 ? 2.67 : 2.39) - 0.18,
        z,
        2.54 + belly * 0.32,
        3.43 + belly * 0.62,
      ]);
    }
    chambers(m, levels, 6, s === 1 ? tide : silk, s + 1);
    const [x, y] = levels[8];
    for (const t of sides) {
      m.stem(
        [
          [s * 5.43, -0.19, t * 4.86, 1.08],
          [s * 5.19, 5.66, t * 3.38, 0.71],
          [s * 6.05, 12.4, t * 2.16, 0.53],
          [s * 5.82, y, t * 1.62, 0.39],
          [s * 6.64, y + 3.3, t * 2.15, 0],
        ],
        [C.root, C.horn, C.bone, C.ivory],
        6
      );
      m.hook(s * 5.31, 2.26, t * 4.26, s * 1.42, 0.38, 4.74, 0.94, C.plate, C.ridge);
      m.stem(
        [
          [s * 5.63, 0.21, t * 5.68, 0.19],
          [s * 5.49, 5.81, t * 3.91, 0.15],
          [s * 6.1, 12.49, t * 2.67, 0.11],
          [s * 5.94, y, t * 1.91, 0.06],
        ],
        pollen
      );
    }
    m.gem(x, y - 0.37, z, 1.58, s < 0 ? 6.96 : 5.53, C.iris, C.orchid, silk, 0.55 * s, -0.21);
    for (let i = 0; i < 4; i++) {
      const a = (i * turn) / 4;
      m.hook(
        x + 1.44 * Math.sin(a),
        y - 0.29,
        z + 1.59 * Math.cos(a),
        a,
        0.46,
        3.36 + (i % 2) * 1.36,
        0.28,
        C.plate,
        C.bone
      );
    }
    m.stem(
      [
        [s * 3.8, -0.26, 4.74, 0.94],
        [s * 3.37, 4, 3.89, 0.62],
        [s * 2.16, 5.42, 3.52, 0.45],
        [0, 6.04, 3.51, 0.42],
      ],
      [C.root, C.bone, C.ivory],
      6
    );
    m.gem(s * 3.32, 0, 4.89, 0.52, 2.08, C.moss, C.acid, C.lime, -s * 0.56);
  }
  m.rib(-2.36, 2.91, 0, 5.11, 0.39);
  m.addPrism(0, 6.17, 0, 8, 4.41, 3.81, 0.86, { ...C.plate, aspectZ: 0.94 });
  m.addPrism(0, 6.68, 0, 8, 4.19, 4.41, 0.17, { ...pollen, aspectZ: 0.94 });
  chambers(
    m,
    [
      [0, 6.73, 0, 3.05, 2.48],
      [0, 9.04, 0, 2.51, 2.93],
    ],
    8,
    honey
  );
  for (const s of sides) {
    m.stem(
      [
        [-3.61, 17.15, s * 1.34, 0.34],
        [-1.46, 15.99, s * 1.34, 0.37],
        [1.39, 15.87, s * 1.34, 0.33],
        [3.73, 17.32, s * 1.34, 0.42],
      ],
      C.bone,
      5
    );
    tassel(m, s * 1.11, 15.93, 1.32, 1.84, 0.42, silk);
  }
  m.addPrism(0, 15.83, 0, 6, 3.67, 3.04, 0.46, { ...C.horn, aspectZ: 0.45 });
  tassel(m, 0, 15.76, 1.31, 3.53, 0.69, pollen);
  const start = m.vertexCount;
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 5;
    const courier = new Growth();
    courier.sac(0, 0, 0, 0.31, 0.23, 0.22, C.moss, pollen, 5);
    for (const side of sides) courier.thorn(0, 0.09, side * 0.08, 0.15, -0.13, 0.32, side * 0.53, C.fang);
    m.merge(courier, 5.14 * Math.sin(a), 23.31 + i * 0.47, 5.14 * Math.cos(a), 0, a);
  }
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// The dew collectors hang over compact, alternating rings of homes.
// Six pale vanes sweep the air above the lamps in the collector.
function tower(m: Growth) {
  const levels: Course[] = [];
  for (let i = 0; i <= 7; i++) {
    const r = 2.88 + Math.cos(i * 1.36) * 0.52;
    levels.push([0, i * 2.02 - 0.14, 0, r * 1.04, r * 0.92]);
  }
  chambers(m, levels, 9, C.acid);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * turn) / 6,
      x = Math.sin(a),
      z = Math.cos(a);
    m.stem(
      [
        [3.78 * x, -0.16, 3.81 * z, 0.69],
        [3.06 * x, 4.91, 3.09 * z, 0.43],
        [3.93 * x, 9.65, 3.44 * z, 0.33],
        [3.54 * x, 13.74, 3.07 * z, 0.24],
        [4.23 * x, 15.46, 3.83 * z, 0],
      ],
      [C.plate, C.horn, C.bone, C.ivory],
      5
    );
    m.scale(3.42 * x, 0.06, 2.89 * z, a, 0.94, 3.07, 0.95);
    m.thorn(3.89 * x, 9.65, 3.36 * z, 0.37, x * 0.54, 1.97, z * 0.68, C.ivory);
    m.scale(3.62 * x, 7.62, 3.09 * z, a, 0.83, 2.11, 0.78, C.plate, C.bone);
    m.hook(3.46 * x, 2.21, 3.05 * z, a, 0.32, 2.77, 0.31, C.horn, C.bone);
    m.stem(
      [
        [3.17 * x, 4.83, 3.39 * z, 0.075],
        [4.17 * x, 9.74, 3.69 * z, 0.11],
        [3.76 * x, 13.77, 3.16 * z, 0.08],
      ],
      silk
    );
    if (i % 2) tassel(m, 3.51 * x, 13.84, 3.28 * z, 2.35, 0.39, tide);
  }
  m.rib(2.86, 1.33, 0.08, 3.23, 0.21);
  m.rim(0, 14.43, 0, 3.36, 0.51, 0.51, C.ridge, 12, 3.18, C.plate);
  m.rim(0, 14.12, 0, 2.84, 1.1, 0.17, tide, 12, 2.67);
  m.sac(0, 14.86, 0, 1.41, 1.26, 1.41, C.iris, C.orchid, 9);
  m.gem(0, 15.29, 0, 0.86, 3.71, C.orchid, C.pink, C.gleam);
  const start = m.vertexCount;
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    const vane = new Growth();
    vane.stem(
      [
        [0, 15.34, 0.52, 0.26],
        [0, 15.77, 1.74, 0.31],
        [0.48, 16.21, 2.97, 0.14],
        [0.39, 17.44, 3.74, 0],
      ],
      [C.bone, C.ivory, tide],
      5
    );
    vane.scale(0, 15.19, 1.32, 0.46, 0.74, 1.17, 1.48, C.plate, C.ridge);
    m.merge(vane, 0, 0, 0, 0, a);
  }
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// The wide row houses carry a nursery under a corrugated roof. The air
// duct projects in front of the tall rooms, with a turning flower inside.
function block(m: Growth) {
  chambers(
    m,
    [
      [0, -0.21, 0, 3.76, 2.84],
      [0, 1.72, 0, 3.39, 2.7],
      [0, 3.61, 0, 3.76, 2.88],
      [0, 5.53, -0.21, 3.41, 2.45],
    ],
    8,
    honey
  );
  chambers(
    m,
    [
      [-0.81, 5.41, -0.59, 2.43, 2.01],
      [-0.81, 7.29, -0.59, 2.21, 1.95],
      [-0.81, 9.11, -0.59, 2.54, 2.03],
    ],
    6,
    C.pink
  );
  for (const s of sides) {
    m.stem(
      [
        [s * 2.96, -0.18, 2.77, 0.53],
        [s * 2.43, 2.09, 2.56, 0.31],
        [s * 2.63, 5.51, 1.51, 0.18],
        [s * 3.29, 6.67, 1.39, 0],
      ],
      [C.horn, C.bone, C.ivory],
      5
    );
    m.scale(s * 2.79, 0.16, 2.39, s * 0.51, 0.97, 2.65, 0.81);
    m.stem(
      [
        [s * 3.05, -0.17, -2.78, 0.46],
        [s * 2.39, 2.88, -2.16, 0.38],
        [s * 2.87, 5.05, -1.68, 0.28],
        [s * 3.31, 6.93, -2.11, 0],
      ],
      [C.root, C.horn, C.bone],
      5
    );
    m.stem(
      [
        [s * 2.18, 0.07, 2.44, 0.21],
        [s * 2.22, 2.2, 2.64, 0.16],
        [s * 1.31, 3.53, 2.72, 0.11],
      ],
      silk
    );
    m.gem(s * 2.76, 0.81, 3.04, 0.24, 1.06, C.iris, C.orchid, silk);
  }
  for (let j = -1; j <= 1; j++) {
    const arch = new Growth();
    arch.vault(j * 1.11, 2.11, 8.32, 2.72 - j * 0.19, 1.37);
    m.merge(arch, -0.81, 0, -0.61);
  }
  m.cluster(2.12, -0.43, 2.39, 5.51);
  for (const s of sides) {
    m.stem(
      [
        [-0.81 + s * 1.96, 9.21, -2.11, 0.16],
        [-0.81 + s * 1.51, 10.48, -2.14, 0.17],
        [-0.81, 11.27, -2.02, 0.11],
      ],
      C.ivory,
      5
    );
    m.stem(
      [
        [-0.81 + s * 1.74, 9.88, -2.16, 0.11],
        [-0.81 + s * 1.67, 9.86, -0.66, 0.12],
        [-0.81 + s * 1.71, 9.67, 1.11, 0.08],
      ],
      silk
    );
    m.gem(s * 2.6, 1.47, -2.47, 0.28, 1.17, C.moss, pollen, C.lime);
  }
  const duct = new Growth();
  duct.rim(0, 0.2, 0, 1.56, 0.37, 0.56, C.bone, 9, 1.56, C.plate);
  m.merge(duct, 0, 4.37, 2.59, Math.PI / 2);
  m.addPrism(0, 4.37, 2.61, 9, 1.21, 1.21, 0.16, { ...C.throat, axis: 'z', capBottom: false });
  const start = m.vertexCount;
  for (let i = 0; i < 5; i++) {
    const a = (turn * i) / 5;
    m.addPrism(Math.sin(a) * 0.66, 4.37 + Math.cos(a) * 0.66, 2.83, 4, 0.12, 0.29, 0.93, {
      ...pollen,
      rot: [0, 0, -a + 0.3],
      capBottom: false,
      capTop: false,
    });
  }
  m.sac(0, 4.37, 2.89, 0.31, 0.32, 0.21, C.iris, C.gleam, 5);
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 4.37);
}

// A cluster of cantilevered rooms branching over the corner. The mailbox
// drops are visible beneath the eaves from either intersecting street.
function corner(m: Growth) {
  chambers(
    m,
    [
      [0, -0.22, 0, 2.59, 2.45],
      [0, 1.82, 0, 1.91, 1.96],
      [0, 3.65, 0, 1.61, 1.76],
    ],
    7,
    tide
  );
  for (const s of sides) {
    const x = s * 1.07,
      z = -s * 0.75,
      h = s === 1 ? 5.79 : 7.28;
    m.stem(
      [
        [s * 2.06, -0.18, -s * 1.87, 0.72],
        [s * 1.12, 2.05, -s * 1.12, 0.59],
        [x, h - 1.56, z, 0.87],
      ],
      [C.root, C.horn],
      6
    );
    chambers(
      m,
      [
        [x, 3.03, z, 1.21, 1.29],
        [x, 4.61, z, 1.54, 1.85],
        [x, h, z, 1.36, 1.51],
      ],
      6,
      s === 1 ? C.acid : honey,
      s + 2
    );
    m.sac(x, h, z, 1.71, 0.81, 1.81, C.plate, C.ridge, 7);
    for (let i = 0; i < 4; i++) {
      const a = (turn * (i + 0.5)) / 4;
      m.scale(x + Math.sin(a) * 0.96, h - 0.52, z + Math.cos(a) * 0.96, a, 0.87, 1.01, 0.78);
    }
    m.cluster(x, z, 1.43, h + 0.45, s === 1);
    m.rim(x, h + 0.71, z, 1.12, 0.19, 0.23, s === 1 ? silk : pollen, 8);
    m.hook(s * 1.84, 1.31, -s * 1.54, -s * 2.85, 0.25, 2.91, 0.25, C.horn, C.ivory);
    m.stem(
      [
        [s * 1.45, 0.08, 1.78, 0.42],
        [s * 1.83, 2.5, 1.59, 0.26],
        [s * 1.35, 4.51, 1.88, 0.19],
        [s * 0.89, 4.7, 2.41, 0.09],
      ],
      [C.horn, C.bone, C.ivory]
    );
    tassel(m, s * 0.89, 4.7, 2.41, 1.29, 0.32, C.gold);
  }
}

// The opening stays clear between the milky roof and the market counter.
// Little folded awnings and a line of fruit continue around the back.
function arcade(m: Growth) {
  for (const s of sides) {
    m.rib(s * 1.08, 1.96, -0.11, 3.91, 0.24);
    for (const t of sides) {
      m.scale(t * 2.04, 0.08, s * 1.06, t * 1.56, 0.81, 1.77, 0.66, C.shell, C.plate);
      m.thorn(t * 2.14, 1.63, s * 1.2, 0.21, t * 0.51, 1.25, s * 0.34, C.bone);
    }
  }
  for (let j = -1; j <= 1; j++) m.vault(j * 0.84, 2.29, 2.17, 1.95 - j * 0.24, 1.28);
  for (const s of sides) {
    m.stem(
      [
        [s * 2.07, 1.61, 1.14, 0.12],
        [s * 1.49, 3.61, 1.34, 0.09],
        [0, 4.07, 1.41, 0.075],
      ],
      silk
    );
    for (let j = 0; j < 3; j++) {
      const z = j * 0.78 - 0.74;
      m.thorn(s * 1.43, 3.42, z, 0.25, s * 0.59, 0.61, -0.36, C.fang);
      m.gem(s * 1.22, 3.83, z, 0.24, 0.51, C.moss, pollen, C.lime);
    }
  }
  m.addPrism(0, 0.39, 0, 8, 1.75, 1.62, 1.12, { ...C.plate, aspectZ: 0.59, capBottom: false });
  m.addPrism(0, 1.01, 0, 8, 1.91, 1.79, 0.14, { ...C.horn, aspectZ: 0.61 });
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.56;
    m.sac(x, 1.26, 0.51, 0.31, 0.31, 0.44, i % 2 ? C.iris : C.moss, i % 2 ? C.pink : C.acid, 5);
    m.gem(x, 1.05, -0.48, 0.29, 0.72 + (i % 2) * 0.21, C.horn, honey, C.sun);
    tassel(m, x, 3.86 - i * i * 0.11, 1.34, 0.64 + (i % 2) * 0.14, 0.25, i % 2 ? pollen : silk);
  }
}

function grow(build: (m: Growth) => void) {
  return (w: Workshop) => {
    const m = new Growth();
    build(m);
    w.merge(m);
  };
}
export const chitinTowers: Record<string, (w: Workshop) => void> = {
  crown: grow(crown),
  tower: grow(tower),
  block: grow(block),
  corner: grow(corner),
  arcade: grow(arcade),
};
