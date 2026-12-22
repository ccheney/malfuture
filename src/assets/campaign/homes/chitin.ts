import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { Growth, sides, turn } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import type { Workshop } from '../../environment/workshop.js';
import type { MaterialDef, Vec3Tuple } from '../../models.js';
import { Cuticle } from '../../units/chitin/anatomy.js';

// The old skin stays still. Its occupants have hung their own machinery
// from the ribs and channelled a current beneath their feet.
const indigo = { ...C.iris, color: [0.11, 0.26, 0.68] } satisfies MaterialDef;
const moon = { ...C.pink, color: [0.21, 0.7, 1] } satisfies MaterialDef;
const ice = { ...C.gleam, color: [0.68, 1, 1], emissive: 0.78 } satisfies MaterialDef;
const pulse = (m: MaterialDef) => ({ ...m, blinkMode: BLINK_MODE.PIPELINE_PULSE });
const sap = pulse(C.lime);
const silk = pulse(C.pink);
const current = pulse(moon);
const cork = { ...C.horn, color: [0.83, 0.5, 0.23] } satisfies MaterialDef;

// Reuse the brood's swept bone and cuticle geometry. The identity merge keeps
// local shader pivots intact and the whole work in a single instanced draw.
function cast(build: (m: Growth) => void) {
  return (w: Workshop) => {
    const m = new Growth();
    build(m);
    w.merge(m);
  };
}

function pendant(m: Growth, x: number, y: number, z: number, drop: number, r: number, light: MaterialDef) {
  const start = m.vertexCount;
  const base = y - drop;
  m.stem(
    [
      [x, y, z, 0.052],
      [x, base + r, z, 0.038],
    ],
    C.bone
  );
  m.addPrism(x, base + 0.96 * r, z, 6, r * 0.34, r * 1.13, r * 0.7, C.plate);
  m.sac(x, base, z, r, r * 1.49, r, light, C.ivory, 6);
  m.thorn(x, base - r, z, 0.38 * r, 0, -r * 1.14, 0, light);
  m.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
}

// A transept cut from the old shell. A broken ridge exposes each layer
// of nacre. The three pairs of grounded ribs taper towards the toe.
function vault(m: Growth) {
  for (let i = -1; i <= 1; i++) {
    const r = 5.88 - i * 0.37,
      h = 10.9 - i * 0.85,
      z = i * 3.3;
    m.rib(z, r, 0, h, 0.52);
    for (const s of sides) {
      const x = s * r;
      m.scale(x * 1.07, -0.12, z, (s * Math.PI) / 2, 1.87, 4.63, 1.52, C.shell, C.plate);
      m.scale(x * 1.01, 2.93, z, (s * Math.PI) / 2, 1.52, 3.16, 1.06);
      m.thorn(x, 5.06, z, 0.44, s * 1.64, 2.48, -0.64, C.horn);
      m.stem(
        [
          [x * 1.19, 0.15, z + 0.58, 0.25],
          [x * 1.11, 2.2, z + 0.52, 0.17],
          [x, 3.32, z + 0.5, 0.1],
          [x * 0.91, h * 0.65, z + 0.42, 0.06],
        ],
        sap
      );
      if (i < 1) pendant(m, x * 0.61, h * 0.9, z, 3.31 + i * s * 0.79, 0.51, i === 0 ? C.acid : silk);
      else {
        // Inlaid grooves pick out the cut edge against the dark ceiling.
        m.stem(
          [
            [x, 3.14, z + 0.62, 0.13],
            [x * 0.9, h * 0.66, z + 0.46, 0.14],
            [x * 0.62, h * 0.9, z + 0.51, 0.17],
            [0, h, z + 0.59, 0.12],
          ],
          silk
        );
        for (let j = 0; j < 3; j++) {
          const root = x * (1.11 - j * 0.11);
          m.stem(
            [
              [x, 2.49, z, 0.39],
              [root, 0.68, z + 0.64, 0.27],
              [root - 0.44 * s, 0.03, z + 1.41, 0],
            ],
            [C.horn, C.bone],
            5
          );
        }
      }
    }
  }
  for (const s of sides) {
    m.stem(
      [
        [s * 6.15, 6.96, -3.48, 0.37],
        [s * 5.32, 6.67, 0, 0.28],
        [s * 4.9, 6.62, 3.39, 0.16],
      ],
      C.horn
    );
    for (let i = 0; i < 4; i++) {
      const z = -3.9 + i * 1.66;
      const panel = new Growth();
      panel.scale(0, 0, 0, 0, 1.42, 5.1, 2.35, C.plate, C.ridge);
      panel.scale(0, 1.06, 0, 0, 0.52, 3.65, 2.21, C.shell, C.horn);
      m.merge(panel, s * 3.35, 6.6 - i * 0.28, z, -0.61, (s * Math.PI) / 2);
    }
    m.cluster(s * 6.02, 4.4, 2.39);
  }
  // A line of silk pennants marks the safe route under the old joints.
  const line: [number, number, number, number][] = [];
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.16,
      h = 8.26 + x * x * 0.07;
    line.push([x, h, 3.68, 0.08]);
    if (Math.abs(i) === 3) continue;
    const start = m.vertexCount;
    const length = 3.08 - Math.abs(i) * 0.66;
    const tip: Vec3Tuple = [x, h - length, 3.81];
    for (const s of sides) {
      const upper: Vec3Tuple = [x + s * 0.53, h + s * x * 0.071, 3.68];
      const lower: Vec3Tuple = [x + s * 0.48, h - length * 0.7, 3.87];
      const peak: Vec3Tuple = [x, h, 3.81];
      m.addQuad(peak, upper, lower, tip, s === 1 ? C.iris : C.root, [0, 0, 1]);
      m.addQuad(peak, tip, lower, upper, C.shell, [0, 0, -1]);
      m.stem(
        [
          [...upper, 0.052],
          [...lower, 0.061],
          [...tip, 0.03],
        ],
        C.fang,
        3
      );
    }
    m.gem(x, h - length * 0.76, 3.91, 0.28, length * 0.53, C.iris, i ? silk : C.acid, i ? C.pink : C.lime);
    m.markSpinRange(start, SPIN_PART.PENDULUM, x, h);
  }
  m.stem(line, C.ivory);
  m.stem(
    [
      [0, 11.9, -3.73, 0.5],
      [0, 10.84, 0, 0.55],
      [0, 9.98, 3.43, 0.43],
      [0, 9.26, 5, 0],
    ],
    [C.bone, C.horn, C.ivory],
    6
  );
}

// A wet impeller drives the moon. The outer gear turns in the vertical
// plane, the balancing weights circle horizontally and the lens floats.
function pump(m: Growth) {
  m.addPrism(0, 0.33, 0, 16, 5.68, 6.37, 0.98, { ...C.shell, capBottom: false });
  m.rim(0, 1.1, 0, 5.71, 0.71, 0.38, C.ridge, 16, 5.71, C.plate);
  m.addPrism(0, 0.82, 0, 16, 5, 4.9, 0.14, indigo);
  m.rim(0, 0.97, 0, 4.43, 0.12, 0.09, current, 16);
  for (const s of sides) {
    const x = 5.48 * s;
    m.stem(
      [
        [x, 0, 0, 1.91],
        [x * 1.06, 4.2, 0, 0.98],
        [x, 8.18, 0, 0.73],
        [x * 0.74, 11.1, 0, 0.55],
        [x * 0.34, 12.65, 0, 0],
      ],
      [C.root, C.horn, C.bone, C.ivory],
      7
    );
    for (let j = 0; j < 3; j++) {
      const y = j * 1.66;
      m.scale(5.62 * s, y, 0, (s * Math.PI) / 2, 2.54 - j * 0.4, 3.32, 2.15 - j * 0.24);
      m.stem(
        [
          [x, 0.74 + y, 1.96 - j * 0.4, 0.41],
          [x * 0.87, 1.48 + y, 2.73 - j * 0.4, 0.28],
          [x * 0.73, 1.54 + y, 2.99 - j * 0.4, 0],
        ],
        [C.bone, ice]
      );
    }
    m.stem(
      [
        [x * 1.04, 7.04, 0, 0.58],
        [x * 0.86, 6.77, 0, 0.47],
        [x * 0.58, 3.74, 0, 0.34],
        [0, 1.85, 0, 0.57],
      ],
      [C.plate, C.horn, C.plate],
      6
    );
    m.stem(
      [
        [x * 1.07, 1.5, 2, 0.16],
        [x * 1.19, 4.68, 1.27, 0.12],
        [x, 8.04, 0.76, 0.1],
        [x * 0.72, 11.14, 0.43, 0.07],
      ],
      current,
      5
    );
  }
  const h = 6.66;
  const gear = new Growth();
  gear.rim(0, 0.21, 0, 4.83, 0.54, 0.46, C.alloy, 24, 4.83, C.shell);
  gear.rim(0, 0.25, 0, 4.57, 0.13, 0.1, current, 24);
  for (let i = 0; i < 24; i++) {
    const a = (turn * i) / 24;
    const r = i % 3 === 0 ? 4.14 : 4.86;
    gear.addBox(r * Math.sin(a), 0, r * Math.cos(a), 0.32, 0.6, i % 3 === 0 ? 1.25 : 0.44, {
      ...(i % 3 === 0 ? ice : C.plate),
      rot: [0, a, 0],
    });
  }
  let start = m.vertexCount;
  m.merge(gear, 0, h, 0, Math.PI / 2);
  m.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, h);
  start = m.vertexCount;
  m.sac(0, h, 0, 2.85, 2.86, 2.85, moon, ice, 16);
  m.rim(0, h - 0.62, 0, 2.96, 0.28, 0.23, C.alloy, 16, 2.96, indigo);
  m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  start = m.vertexCount;
  m.rim(0, h, 0, 3.43, 0.12, 0.16, ice, 16);
  for (const s of sides) m.sac(3.36 * s, h, 0, 0.42, 0.43, 0.42, indigo, ice, 8);
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// Each strand holds a memory at reading height and a run of little index
// beads higher up. The reader can stand under the harp and look through it.
function library(m: Growth) {
  for (const s of sides) {
    m.stem(
      [
        [s * 6.3, -0.3, 0, 1.81],
        [s * 6.45, 4.37, -0.34, 1.15],
        [s * 5.51, 9.5, 0, 0.71],
        [s * 5.86, 13.84, 0, 0.63],
        [s * 7.26, 16.09, 0, 0],
      ],
      [C.shell, C.plate, C.bone, C.ivory],
      6
    );
    m.stem(
      [
        [s * 6.46, 4.24, 0, 0.94],
        [s * 5.47, 2.41, 2.65, 0.48],
        [s * 5.78, 0.06, 4.24, 0.15],
      ],
      [C.horn, C.bone],
      6
    );
    for (let j = 0; j < 4; j++) {
      m.scale(s * (6.31 - j * 0.22), j * 2.43, 0, (s * Math.PI) / 2, 2 - j * 0.25, 3.53, 1.59 - j * 0.18);
      m.hook(s * 6.2, j * 2.43 + 1, -1.09, s * 2.41, 0.41, 2.57, 1.42);
    }
    m.cluster(s * 5.14, 3.05, 2.08, 0, true);
  }
  for (let tier = 0; tier < 2; tier++) {
    const z = tier ? 1.19 : -1.21;
    const y = (x: number) => 11.26 + 0.072 * x * x - tier * 2.72;
    const path: [number, number, number, number][] = [];
    for (let i = -5; i <= 5; i++) {
      const x = i * 1.18;
      path.push([x, y(x), z, 0.4]);
      if (Math.abs(i) === 5) continue;
      const surface = (i + tier) % 3 === 0 ? C.acid : tier ? silk : current;
      const start = m.vertexCount;
      const drop = 2.9 + ((i * i + 3 * tier) % 5) * 0.56;
      m.stem(
        [
          [x, y(x), z, 0.055],
          [x, y(x) - drop, z, 0.037],
        ],
        C.gold
      );
      for (let j = 1; j <= 2; j++)
        m.addPrism(x, y(x) - 0.39 - j * 0.48, z, 4, 0.22, 0, 0.35, j === 1 ? C.ivory : surface);
      m.gem(x, y(x) - drop - 1.19, z, 0.45, 1.6, C.plate, surface, C.gleam);
      m.markSpinRange(start, SPIN_PART.PENDULUM, x, y(x));
    }
    m.stem(path, C.bone, 6);
    m.stem(
      path.map(([x, h, d]) => [x, h + 0.37, d + 0.13, 0.09]),
      silk
    );
    for (const s of sides)
      m.stem(
        [
          [s * 5.79, y(5.8), 0, 0.67],
          [s * 5.79, y(5.8), z, 0.48],
        ],
        C.horn,
        5
      );
  }
  m.sac(0, 0.51, 2.44, 3.94, 0.82, 1.6, C.shell, C.plate, 9);
  m.rim(0, 1.43, 2.44, 2.71, 0.21, 0.32, C.ivory, 12, 1.18);
  for (let j = -2; j <= 2; j++) m.gem(j, 1.14, 2.44, 0.38, j === 0 ? 1.5 : 0.89, C.iris, silk, C.pink, 0, -0.32);
}

// The bunks wind up a central trunk. Each landing has one lit sleeping
// pouch, an awning of shed cuticle and a small balcony outside.
function berths(m: Growth) {
  m.addPrism(0, 4.72, 0, 9, 1.48, 3.41, 9.8, { ...C.seam, capBottom: false });
  for (let i = 0; i < 5; i++) m.leg((i * turn) / 5, 1.8, 5.4, 0, 3.2, 1.48, 2);
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 5,
      y = 1.48 + i * 0.77;
    const r = 2.78 - i * 0.059;
    const landing = new Growth();
    landing.sac(0, y, r, 1.93, 1.62, 1.51, C.plate, C.shell, 6);
    landing.sac(0, y, r + 1.17, 1.1, 0.87, 0.46, C.throat, C.seam, 4);
    landing.sac(0, y, r + 1.45, 0.77, 0.61, 0.26, i % 3 ? C.gold : C.iris, i % 3 ? C.sun : C.pink, 5);
    landing.scale(0, y + 0.54, r, 0, 1.78, 1.33, 1.98, C.plate, C.ridge);
    landing.addPrism(0, y - 0.74, r + 1.03, 6, 1.65, 1.28, 0.38, { ...C.horn, aspectZ: 0.73, capTop: false });
    landing.addPrism(0, y - 0.52, r + 1.03, 6, 1.64, 1.66, 0.084, { ...silk, aspectZ: 0.73, capBottom: false });
    m.merge(landing, 0, 0, 0, 0, a);
  }
  for (let j = 0; j < 5; j++) {
    const a = (turn * (j + 0.5)) / 5;
    const x = Math.sin(a),
      z = Math.cos(a);
    m.stem(
      [
        [x * 3.96, 0.36, z * 3.96, 0.13],
        [x * 2.84, 3.72, z * 2.84, 0.13],
        [x * 2.37, 6.75, z * 2.37, 0.09],
        [x * 1.64, 9.16, z * 1.64, 0.07],
      ],
      sap,
      3
    );
  }
  m.crown(9.01, 2.46, 3.75, true);
  // Three fireflies make their rounds outside the upper windows.
  const start = m.vertexCount;
  for (let i = 0; i < 3; i++) {
    const a = (i * turn) / 3;
    m.sac(4.39 * Math.sin(a), 7.25 + i, 4.39 * Math.cos(a), 0.23, 0.19, 0.25, sap, C.gleam, 5);
  }
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// A passage bored through the partition. There is no disk in the centre.
// The iris is an inserted mechanism with two swinging shutters.
function hole(m: Growth) {
  const h = 4.09;
  const tunnel = new Growth();
  tunnel.rim(0, 1, 0, 4.11, 1.53, 2, C.plate, 16, 4.11, C.seam);
  tunnel.rim(0, 1.18, 0, 3.77, 0.94, 0.37, C.horn, 16, 3.77, C.shell);
  tunnel.rim(0, 1.21, 0, 3.09, 0.24, 0.28, silk, 16);
  tunnel.rim(0, -0.26, 0, 2.64, 0.24, 0.35, current, 16);
  m.merge(tunnel, 0, h, 0, Math.PI / 2);
  for (const s of sides) {
    m.stem(
      [
        [s * 4.12, -0.14, -0.38, 1.74],
        [s * 4.39, 2.72, 0, 1.19],
        [s * 3.94, 5.31, 0, 1],
        [s * 2.14, 7.83, 0, 0.68],
        [s * 1.83, 9.78, -0.54, 0],
      ],
      [C.root, C.plate, C.horn, C.ivory],
      7
    );
    for (let j = 0; j < 3; j++) {
      m.scale(s * (4.21 - j * 0.42), 0.23 + j * 2.05, 0, (s * Math.PI) / 2, 1.68, 2.82, 1.38);
      m.thorn(s * (4.43 - j * 0.39), 1.62 + j * 2.05, 0.46, 0.42, s * 1.31, 2.3, 0.27, C.bone);
    }
    const start = m.vertexCount;
    m.stem(
      [
        [s * 1.2, h + 3.22, 1.4, 0.21],
        [s * 2.62, h + 1.94, 1.45, 0.57],
        [s * 2.53, h + 0.06, 1.35, 0.39],
        [s * 1.66, h - 1.31, 1.37, 0],
      ],
      [C.bone, C.ivory, C.horn],
      6
    );
    m.stem(
      [
        [s * 1.18, h + 3.18, 1.62, 0.12],
        [s * 2.62, h + 1.94, 1.98, 0.14],
        [s * 2.53, h + 0.06, 1.76, 0.09],
        [s * 1.66, h - 1.31, 1.45, 0],
      ],
      sap
    );
    m.markSpinRange(start, SPIN_PART.PENDULUM, s * 1.2, h + 3.22);
    m.sac(s * 1.2, h + 3.23, 1.39, 0.5, 0.5, 0.49, C.plate, C.alloy);
    m.cluster(s * 4.21, 1.19, 1.74);
  }
  m.scale(0, h + 2.55, 0, 0, 1.64, 1.96, 2, C.shell, C.plate);
  m.gem(0, h + 2.76, 1.69, 0.51, 1.37, C.iris, C.orchid, C.pink);
  m.sac(0, 0.25, 0, 4.36, 1.12, 1.96, C.shell, C.plate);
  for (let j = 0; j < 3; j++)
    m.addPrism(0, 0.98 - 0.35 * j, 1.73 + j * 0.56, 8, 1.91 + j * 0.41, 2.16 + j * 0.43, 0.43, {
      ...C.horn,
      aspectZ: 0.54,
    });
}

function laundry(m: Growth) {
  for (const s of sides) {
    for (const t of sides) {
      m.stem(
        [
          [s * 4.82, -0.1, t * 3.64, 0.76],
          [s * 4.33, 2.48, t * 3.08, 0.47],
          [s * 4.56, 5.92 - t * 0.91, t * 3.19, 0.25],
          [s * 5.32, 7.45 - t * 0.91, t * 3.4, 0],
        ],
        [C.root, C.horn, C.bone],
        6
      );
      m.hook(s * 4.51, 1.72, t * 3.1, s * 1.61, 0.25, 2.84, 1);
    }
    m.stem(
      [
        [s * 4.56, 6.83, -3.19, 0.29],
        [s * 4.56, 5.01, 3.19, 0.29],
      ],
      C.bone,
      5
    );
  }
  const flavors = [C.acid, C.gum, C.ridge, C.gold, C.iris];
  for (let line = -2; line <= 2; line++) {
    const z = line * 1.59;
    const y = (x: number) => 5.04 - line * 0.456 + x * x * 0.043;
    const rope: [number, number, number, number][] = [];
    for (let i = -3; i <= 3; i++) {
      const x = i * 1.52;
      rope.push([x, y(x), z, 0.056]);
      if (Math.abs(i) === 3) continue;
      const k = (i + line * 2 + 10) % 5;
      const h = 1.03 + k * 0.23;
      const top = y(x);
      // Two folds and an uneven hem catch the light on both faces.
      const start = m.vertexCount;
      const p = (j: number, b: number): Vec3Tuple => [
        x + j * 0.57 * (1 - b * 0.13),
        top - b * (h + j * 0.21),
        z + b * (0.19 - j * j * 0.27),
      ];
      for (const side of sides) {
        m.addQuad(p(0, 0), p(side, 0), p(side, 1), p(0, 1), flavors[k], [0, 0, 1]);
        m.addQuad(p(0, 0), p(side, 0), p(side, 1), p(0, 1), C.horn, [0, 0, -1]);
      }
      m.addBox(x, top + 0.04, z, 0.15, 0.37, 0.21, C.ivory);
      m.stem(
        [
          [x, top - h, z + 0.19, 0.095],
          [x, top - h - 0.6, z + 0.19, 0],
        ],
        current
      );
      m.markSpinRange(start, SPIN_PART.PENDULUM, x, top);
    }
    m.stem(rope, C.fang);
  }
}

function cradle(m: Growth) {
  // Half a husk propped open on the nursery floor. Three sleeping
  // grubs tuck their heads underneath the arch of the shell.
  m.sac(0, 0.58, 0.04, 3.15, 1.22, 2.5, C.shell, C.plate, 10);
  m.rim(0, 1.69, 0, 3.04, 0.47, 0.63, C.bone, 14, 2.52, C.root);
  m.sac(0, 1.63, 0, 2.72, 0.55, 2.14, C.flesh, C.gum, 9);
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.33,
      z = 0.46 - Math.abs(i) * 0.59;
    const start = m.vertexCount;
    for (let j = 0; j < 3; j++)
      m.sac(x, 2.17, z - 0.56 * j, 0.52 - j * 0.04, 0.61 - j * 0.05, 0.57, C.bone, C.ivory, 6);
    m.sac(x, 2.43, z + 0.43, 0.57, 0.51, 0.47, C.horn, C.bone, 6);
    for (const s of sides) m.sac(x + s * 0.28, 2.58, z + 0.77, 0.105, 0.093, 0.105, C.throat, C.seam, 5);
    m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  }
  for (let j = 0; j < 3; j++) m.vault(-2.02 + j * 0.64, 2.5 + j * 0.23, 1.21, 2.89 + 0.49 * j, 1.26);
  for (const s of sides) {
    m.stem(
      [
        [s * 2.39, 1.11, -0.16, 0.4],
        [s * 2.67, 3.55, -0.04, 0.29],
        [s * 1.58, 4.81, -0.03, 0.21],
        [0, 5.32, -0.11, 0.23],
      ],
      C.ivory,
      5
    );
    pendant(m, s * 1.54, 4.81, -0.03, 1.08, 0.26, C.gold);
  }
  pendant(m, 0, 5.32, -0.11, 1.35, 0.33, C.pink);
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.49;
    m.scale(Math.sin(a) * 2.72, 0.19, Math.cos(a) * 2.14, a, 0.81, 1.21, 0.74);
    m.gem(Math.sin(a) * 3.26, 0.58, Math.cos(a) * 2.58, 0.18, 0.67, C.iris, silk, C.pink);
  }
}

function moth(m: Growth, x: number, y: number, z: number) {
  m.sac(x, y, z, 0.15, 0.17, 0.47, C.gold, C.bone, 5);
  for (const s of sides) {
    m.stem(
      [
        [x, y, z, 0.12],
        [x + s * 0.55, y + 0.47, z + 0.25, 0.31],
        [x + s * 1.03, y + 0.62, z + 0.23, 0],
      ],
      [C.bone, ice],
      5
    );
    m.thorn(x + s * 0.15, y + 0.04, z - 0.1, 0.22, s * 0.5, 0.21, -0.55, C.ivory);
  }
}

function hearth(m: Growth) {
  m.addPrism(0, 0.18, 0, 10, 3.03, 3.38, 0.6, { ...C.plate, capBottom: false });
  m.rim(0, 0.57, 0, 3.17, 0.19, 0.23, C.horn, 10);
  for (let i = 0; i < 4; i++) {
    const a = (turn * (i + 0.5)) / 4,
      x = 1.77 * Math.sin(a),
      z = 1.77 * Math.cos(a);
    m.addPrism(x, 0.7, z, 8, 0.85, 1.08, 0.51, i === 3 ? C.seam : pulse(C.gold));
    m.sac(x, 1.35, z, 1.04, 0.79, 1.04, C.shell, C.plate, 8);
    m.rim(x, 1.93, z, 0.99, 0.16, 0.39, C.alloy, 10, 0.99, C.horn);
    m.addPrism(x, 1.88, z, 10, 0.81, 0.82, 0.035, [C.acid, C.gold, C.gum, C.seam][i]);
    if (i === 3) {
      const start = m.vertexCount;
      m.addPrism(x, 2.14, z, 10, 0.38, 1.01, 0.38, C.bone);
      m.sac(x, 2.37, z, 0.25, 0.17, 0.25, C.horn, C.ivory, 5);
      m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
    } else {
      for (let j = 0; j < 3; j++)
        m.gem(
          x + (j - 1) * 0.35,
          1.82,
          z + (j % 2) * 0.28,
          0.22,
          j === 1 ? 0.66 : 0.48,
          C.horn,
          i === 0 ? C.moss : C.gum,
          i === 0 ? C.acid : C.gold
        );
    }
  }
  const start = m.vertexCount;
  moth(m, 0, 3.73, 1.96);
  for (let j = 0; j < 5; j++) m.gem(-0.26 * j, 3.23 - j * 0.22, 1.94 - 0.04 * j * j, 0.086, 0.17, ice, ice, C.gleam);
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

function chair(m: Growth) {
  // The best dish, a shell fan, a high-backed chair grown to fit six legs.
  m.sac(-0.68, 0.6, 0, 2.19, 0.96, 2.28, C.shell, C.horn, 9);
  m.sac(-0.68, 1.27, 0.35, 1.74, 0.62, 1.78, C.root, C.gum, 9);
  for (let i = -2; i <= 2; i++) {
    const x = -0.68 + i * 0.45,
      y = 5.63 - 0.61 * Math.abs(i);
    m.stem(
      [
        [x, 0.49, -1.12, 0.58],
        [x, 2.67, -1.35, 0.78],
        [x + i * 0.51, y - 0.51, -1.89, 0.54],
        [x + i * 0.67, y, -2.37, 0],
      ],
      [C.shell, C.plate, C.bone],
      7
    );
    m.stem(
      [
        [x, 1.36, -0.77, 0.17],
        [x, 2.67, -0.59, 0.13],
        [x + i * 0.51, y - 0.51, -1.41, 0.09],
        [x + i * 0.67, y, -2.37, 0],
      ],
      silk
    );
  }
  for (const s of sides) {
    m.stem(
      [
        [-0.68 + s * 1.79, 1.13, 1.48, 0.46],
        [-0.68 + s * 1.82, 2.1, 1.25, 0.38],
        [-0.68 + s * 1.68, 2.38, -0.98, 0.5],
      ],
      C.bone,
      6
    );
    m.gem(-0.68 + s * 1.84, 1.74, 1.37, 0.36, 0.83, C.iris, C.orchid, C.pink);
  }
  m.addPrism(2.43, 0.56, 0.67, 7, 0.39, 0.87, 1.39, C.shell);
  m.rim(2.43, 1.54, 0.67, 1.04, 0.26, 0.37, C.gold, 10, 1.04, C.horn);
  m.addPrism(2.43, 1.32, 0.67, 10, 0.86, 0.61, 0.25, C.bone);
  m.cluster(2.43, 0.67, 1.08, 1.45);
}

// The postman's coat is several layers of cork held by one bright sash.
function post(m: Growth) {
  m.addPrism(0, 0.12, 0, 12, 3.12, 3.37, 0.38, { ...C.shell, capBottom: false });
  m.rim(0, 0.44, 0, 3.23, 0.38, 0.26, C.horn, 12, 3.23, C.seam);
  m.rim(0, 0.36, 0, 2.74, 0.16, 0.15, current);
  m.rim(-1, 0.39, 0.23, 1.3, 0.33, 0.24, C.alloy, 10);
  for (let j = -2; j <= 2; j++) m.addBox(-1 + j * 0.33, 0.34, 0.23, 0.15, 0.13, 1.93 - 0.16 * j * j, C.horn);
  const spin = m.vertexCount;
  for (let i = 0; i < 7; i++) {
    const a = (turn * i) / 7;
    m.addBox(-1 + Math.sin(a) * 1.48, 0.39, 0.23 + Math.cos(a) * 1.48, 0.81, 0.07, 0.16, {
      ...current,
      rot: [0, a, 0],
    });
  }
  m.markSpinRange(spin, SPIN_PART.RADAR_Y, -1, 0.23);
  const keeper = new Cuticle();
  for (const s of sides) {
    for (let j = -1; j <= 1; j++) {
      keeper.stem(
        [
          [s * 0.47, 1.34, j * 0.46, 0.16],
          [s * 1.15, 1.32, j * 0.92, 0.21],
          [s * 1.36, 0.21, j * 1.35, 0],
        ],
        [C.horn, C.ivory],
        5
      );
    }
    keeper.stem(
      [
        [s * 0.87, 2.09, 0.42, 0.19],
        [s * 1.32, 1.54, 1.02, 0.14],
        [s * 0.43, 1.65, 1.74, 0.18],
      ],
      [C.plate, C.ivory],
      5
    );
  }
  keeper.sac(0, 1.94, 0, 1.43, 1.21, 1.38, C.horn, cork, 10);
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 10;
    keeper.scale(Math.sin(a), 1.07, Math.cos(a), a, 0.42, 1.64, 0.59, cork, C.bone);
  }
  keeper.rim(0, 2.11, 0, 1.54, 0.34, 0.21, C.gold, 10);
  keeper.mask(3.36, 0.23, 0.94, C.lime, false);
  keeper.antennae(3.62, 0.41, 1.65);
  keeper.addPrism(0, 3.98, 0, 8, 0.48, 0.94, 0.34, cork);
  keeper.addBox(0, 1.68, 1.78, 1.17, 0.13, 0.86, { ...C.ivory, rot: [0.37, 0, 0] });
  keeper.addTriangle([-0.57, 1.91, 1.45], [0.57, 1.91, 1.45], [0, 1.72, 1.98], null, null, null, C.gold, [0, 1, 0]);
  m.merge(keeper, 1.46, 0.09, -0.41, 0, -0.87);
}

// A split bowl is a shallow polygonal dish with a bright rim and a dark
// reflection. Author the pile with a common left edge, so the other nursery
// can exhibit a reversed set simply by turning the entire fence.
function spoon(m: Growth, x: number, y: number, z: number, r: number) {
  m.addPrism(x - r * 0.83, y, z, 8, r * 0.53, r * 0.29, r * 0.19, { ...C.alloy, aspectZ: 0.63 });
  m.addPrism(x - r * 0.83, y + 0.1 * r, z, 8, r * 0.41, r * 0.41, r * 0.032, {
    ...indigo,
    aspectZ: 0.61,
    capBottom: false,
  });
  m.addBox(x + 0.37 * r, y + 0.06 * r, z, 1.56 * r, 0.12 * r, 0.15 * r, C.glint);
  m.addBox(x + 1.14 * r, y + 0.06 * r, z, 0.44 * r, 0.14 * r, 0.25 * r, C.alloy);
}

function spoons(m: Growth) {
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.89,
      h = 1.84 + 0.51 * (i % 2) ** 2;
    m.stem(
      [
        [x, -0.19, -1.1, 0.25],
        [x, h, -1.1, 0.17],
        [x, h + 0.49, -0.91, 0],
      ],
      [C.horn, C.bone],
      5
    );
    m.sac(x, h, -1.1, 0.19, 0.16, 0.19, C.gold, C.sun, 5);
  }
  for (const y of [0.44, 1.49])
    m.stem(
      [
        [-2.89, y, -1.08, 0.11],
        [2.89, y, -1.08, 0.11],
      ],
      C.ivory
    );
  m.sac(0, 0.13, 0.36, 3.25, 0.55, 1.58, C.plate, C.horn, 9);
  for (let i = -1; i <= 1; i++) {
    const row = new Growth();
    for (const s of sides) spoon(row, s * 1.36, 0, 0, 0.88 + 0.07 * s);
    m.merge(row, -i * 0.21, 0.71 - i * i * 0.09, 0.41 + i * 0.73, i * 0.16, -i * 0.09);
  }
  spoon(m, 0, 0.89, 0.24, 1.34);
}

function cup(m: Growth) {
  m.addPrism(0, 0.58, 0, 8, 0.93, 0.71, 1.26, { ...C.alloy, capTop: false, capBottom: false });
  m.rim(0, 1.26, 0, 1.01, 0.17, 0.21, C.glint, 8);
  m.rim(0, 1.06, 0, 0.74, 0.09, 0.85, C.alloy, 8, 0.74, C.plate);
  m.rim(0, 1.09, 0, 0.86, 0.16, 0.09, C.alloy, 8);
  m.addPrism(0, 0.21, 0, 8, 0.69, 0.68, 0.06, { ...C.seam, capBottom: false });
  m.stem(
    [
      [0.83, 1.02, 0, 0.09],
      [1.33, 1.07, 0, 0.08],
      [1.4, 0.62, 0, 0.085],
      [0.77, 0.32, 0, 0.09],
    ],
    C.alloy
  );
  const start = m.vertexCount;
  m.stem(
    [
      [-0.16, 0.38, 0, 0.08],
      [-1.14, 2.04, 0, 0.11],
    ],
    C.glint
  );
  m.markSpinRange(start, SPIN_PART.PENDULUM, -0.16, 0.38);
}

// A tank of courier resin, three pairs of striding feet and two feelers
// that turn independently of the load.
function mite(m: Growth) {
  for (const s of sides) {
    for (let j = -1; j <= 1; j++) {
      m.stem(
        [
          [s * 0.36, 0.69, j * 0.41, 0.11],
          [s * 0.89, 0.84, j * 0.68, 0.12],
          [s * 1.15, -0.02, j * 0.98, 0],
        ],
        [C.horn, C.bone],
        4
      );
    }
  }
  m.sac(0, 0.84, -0.23, 0.79, 0.61, 1.02, C.shell, C.plate, 6);
  m.sac(0, 1.24, -0.37, 0.63, 0.46, 0.65, C.acid, C.lime, 6);
  const head = m.vertexCount;
  m.sac(0, 0.97, 0.69, 0.48, 0.4, 0.46, C.seam, C.ridge, 5);
  for (const s of sides) {
    m.thorn(s * 0.23, 1.13, 0.84, 0.069, s * 0.34, 0.72, 0.47, C.bone);
    m.thorn(s * 0.26, 1.01, 1.04, 0.12, s * 0.21, 0.07, -0.06, C.sun);
  }
  m.markSpinRange(head, SPIN_PART.CRANE_Y, 0, 0.53);
}

function lamp(m: Growth) {
  m.stem(
    [
      [0, -0.19, 0, 0.47],
      [-0.41, 1.67, 0, 0.26],
      [-0.29, 3.1, 0, 0.19],
      [0.64, 3.5, 0, 0.11],
      [1.06, 3.23, 0, 0],
    ],
    [C.root, C.horn, C.bone, C.ivory],
    5
  );
  m.hook(-0.4, 1.36, 0, -1.23, 0.19, 1.44, 0.82, C.horn, C.ivory);
  m.cluster(-0.38, 0.15, 0.94);
  pendant(m, 0.65, 3.46, 0, 1.28, 0.45, sap);
}

function runnel(m: Growth) {
  // Fishbone grooves carry the tastes down to the drain.
  for (const s of sides) {
    m.stem(
      [
        [s * 0.29, 0.04, -4.16, 0.09],
        [s * 0.54, 0.07, -1.44, 0.12],
        [s * 0.49, 0.07, 1.44, 0.11],
        [s * 0.31, 0.05, 4.16, 0.06],
      ],
      C.horn
    );
    for (let i = -2; i <= 2; i++) {
      const z = i * 1.4;
      m.stem(
        [
          [s * (2.63 - i * i * 0.32), 0.05, z - 0.53, 0],
          [s * 1.13, 0.09, z + 0.17, 0.14],
          [s * 0.51, 0.09, z, 0.08],
        ],
        i % 2 ? C.moss : C.plate
      );
    }
  }
  m.stem(
    [
      [0, 0.03, -4.21, 0.03],
      [0, 0.04, -1.4, 0.18],
      [0, 0.04, 1.4, 0.14],
      [0, 0.03, 4.21, 0.03],
    ],
    current
  );
}

// A smaller mechanical moon nestled in a bowl. The rings share the
// pump's proportions, so it can be recognised far down the slope.
function egg(m: Growth) {
  m.addPrism(0, 0.34, 0, 8, 1.14, 0.59, 0.79, C.horn);
  m.rim(0, 0.81, 0, 1.21, 0.24, 0.19, C.ivory, 8);
  const start = m.vertexCount;
  m.sac(0, 1.52, 0, 0.94, 1.15, 0.94, moon, ice, 7);
  m.rim(0, 1.52, 0, 1.19, 0.28, 0.17, C.alloy, 8, 1.19, indigo);
  for (const s of sides) m.gem(s * 1.17, 1.22, 0, 0.21, 0.5, C.gold, C.sun, ice);
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// Shelters cut from the giant gills on the western bank. One scallop of
// the fan is missing, leaving an opening for laden expedition workers.
function canopy(m: Growth) {
  m.stem(
    [
      [0, -0.16, -1.42, 1.17],
      [-0.32, 2.22, -1.66, 0.67],
      [0, 4.51, -1.11, 0.41],
      [0, 5.12, -0.31, 0.45],
    ],
    [C.root, C.horn, C.bone],
    7
  );
  for (let i = -3; i <= 3; i++) {
    const a = i * 0.76 + Math.PI;
    const s = Math.sin(a),
      c = Math.cos(a);
    const scale = i % 2 ? 1 : 0.87;
    const point = (delta: number, y: number, r: number): Vec3Tuple => [
      Math.sin(a + delta) * r * scale,
      y,
      Math.cos(a + delta) * r * scale,
    ];
    const cap: Vec3Tuple = [0, 5.69, -0.21];
    const tip = point(0, 3.5, 3.48);
    for (const q of sides) {
      const fold = point(q * 0.43, 4.62, 2.36);
      const peak = point(0, 5.37, 1.96);
      m.addQuad(fold, tip, peak, cap, q === 1 ? C.ridge : C.plate, [0, 1, 0]);
      m.addQuad(fold, cap, peak, tip, C.gum, [0, -1, 0]);
    }
    m.stem(
      [
        [0, 5.35, 0, 0.17],
        [s * 2.04 * scale, 4.88, c * 2.04 * scale, 0.14],
        [...tip, 0.04],
      ],
      i % 2 ? sap : silk
    );
    if (i % 2) pendant(m, ...tip, 1.19, 0.33, C.gold);
  }
  m.sac(0, 5.26, -0.17, 0.97, 0.89, 0.74, C.iris, C.orchid, 8);
  for (const s of sides) {
    m.stem(
      [
        [0, 2.56, -1.43, 0.55],
        [s * 1.36, 1.05, -0.67, 0.39],
        [s * 2.47, -0.06, -1.08, 0],
      ],
      [C.root, C.horn],
      5
    );
    m.cluster(1.41 * s, -1.08, 1.51);
    m.sac(s * 1.64, 0.61, 0.78, 1.11, 0.76, 0.83, C.shell, C.plate, 6);
    m.rim(s * 1.64, 1.17, 0.78, 0.91, 0.23, 0.29, C.bone, 8, 0.68);
    m.sac(s * 1.64, 1.21, 0.78, 0.79, 0.62, 0.52, C.moss, C.acid, 6);
  }
}

// A limbering scout and packed baskets under a temporary silk fly.
// The high end of the sail is hauled up by two lines, clear of the door.
function expedition(m: Growth) {
  const fly = (i: number, j: number): Vec3Tuple => [
    1.5 * i,
    6.72 - 0.51 * Math.abs(i) + 0.32 * Math.cos(i * 2) + 0.74 * j * j - 0.35 * j,
    -0.24 + 3.25 * j + 0.26 * Math.cos(i * 2.5),
  ];
  for (let i = -3; i <= 3; i++) {
    const rib: [number, number, number, number][] = [];
    for (let j = -1; j <= 1; j++) {
      rib.push([...fly(i, j), i % 3 ? 0.072 : 0.17]);
      if (i === 3 || j === 1) continue;
      const a = fly(i, j),
        b = fly(i + 1, j),
        c = fly(i + 1, j + 1),
        d = fly(i, j + 1);
      m.addQuad(a, b, c, d, i % 2 ? C.plate : C.ridge, [0, 1, 0]);
      m.addQuad(a, d, c, b, C.root, [0, -1, 0]);
    }
    m.stem(rib, i % 3 ? silk : C.bone);
    if (i % 2) pendant(m, ...fly(i, 1), 1.23, 0.32, C.gold);
  }
  for (const s of sides) {
    for (const t of sides) {
      const [x, y, z] = fly(s * 3, t);
      m.stem(
        [
          [s * 5.01, -0.23, z, 0.76],
          [s * 4.38, y * 0.44, z, 0.47],
          [x, y, z, 0.32],
          [s * 5.26, y + 1.35, z, 0],
        ],
        [C.shell, C.horn, C.bone],
        6
      );
      m.stem(
        [
          [x, y, z, 0.09],
          [...fly(0, t), 0.09],
        ],
        C.fang
      );
    }
    // Each harness hangs off the back rail in reach of the door.
    for (let j = 0; j < 2; j++) {
      const x = s * (1.11 + j * 2.02);
      m.stem(
        [
          [x, 6.71 - j, -2.7, 0.1],
          [x, 2.94, -2.34, 0.09],
        ],
        C.ivory
      );
      m.sac(x, 2.01, -2.34, 0.93, 1.39, 0.93, C.shell, C.horn, 6);
      m.scale(x, 1.41, -2.34, 0, 0.95, 1.37, 1.02, C.horn, cork);
      m.rim(x, 1.91, -2.34, 1.01, 0.22, 0.16, sap, 8);
    }
  }
  const scout = new Cuticle();
  scout.stem(
    [
      [0, 0.97, 0, 0.31],
      [0, 2.13, 0, 0.51],
      [0, 3.09, 0.21, 0.26],
    ],
    [C.plate, C.horn],
    6
  );
  scout.scute(0, 1.29, -0.71, 0.99, 0.88, 1.18);
  for (const s of sides) {
    for (const t of sides) {
      scout.stem(
        [
          [s * 0.32, 1.26, 0, 0.19],
          [s * 1.07, 1.66, 0.6 * t, 0.22],
          [s * 1.19, 0.52, t * 1.13, 0.13],
          [s * 1.53, 0, 1.49 * t, 0],
        ],
        [C.horn, C.plate, C.bone],
        5
      );
    }
    scout.stem(
      [
        [s * 0.33, 2.29, 0, 0.17],
        [s * 1.37, 2.08, 0.67, 0.14],
        [s * 1.48, 2.9 + s * 0.41, 1.12, 0.26],
        [s * 0.98, 3.76 + s * 0.41, 1.39, 0],
      ],
      [C.horn, C.plate, C.ivory],
      5
    );
  }
  m.merge(scout, -1.31, 0, 2.15, 0, 0.32);
  const head = m.vertexCount;
  const face = new Cuticle();
  face.mask(3.29, 0.31, 0.69, C.lime);
  face.antennae(3.54, 0.43, 1.49);
  m.merge(face, -1.31, 0, 2.15, 0, 0.32);
  m.markSpinRange(head, SPIN_PART.CRANE_Y, -1.31, 2.15);
  m.cluster(3.07, 1.58, 1.96);
  m.cluster(2.11, 2.34, 1.04, 0, true);
}

function bloom(m: Growth) {
  // Three buds, one newly opened, picked out against the road.
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.81,
      h = 2.63 - i * i * 1.19 + i * 0.34,
      z = i * i * 0.46;
    m.stem(
      [
        [x * 0.39, -0.12, 0, 0.32],
        [x * 0.93, h * 0.53, z, 0.19],
        [x, h, z - 0.25, 0.12],
      ],
      [C.root, C.horn]
    );
    m.sac(x, h, z - 0.25, 0.58, 0.62, 0.59, i ? C.iris : C.orchid, i ? silk : C.fang, 6);
    for (const s of sides) m.thorn(x, h - 0.54, z - 0.25, 0.22, s * (i ? 0.54 : 0.89), i ? 0.68 : 0.38, 0.32, C.bone);
  }
  m.cluster(0, 0.38, 0.93);
}

function moths(m: Growth) {
  m.cluster(0, 0, 1.05, 0, true);
  const start = m.vertexCount;
  for (const s of sides) {
    const flier = new Growth();
    moth(flier, 0, 0, 0);
    m.merge(flier, { pos: [s * 0.93, 1.97 + s * 0.51, 0], rot: [0, s * Math.PI, 0.31], scale: 0.56 });
  }
  m.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

function web(m: Growth) {
  // Lay the silk across the road surface, with raised ribs to grip.
  const p = (i: number, r: number): Vec3Tuple => [r * Math.sin((i * turn) / 8), 0.072, r * Math.cos((i * turn) / 8)];
  for (let i = 0; i < 8; i++) {
    for (let j = 1; j <= 3; j++) {
      const r = j * 1.15;
      for (const side of sides) {
        const k = i + side * 0.5;
        m.addQuad(
          p(i, r - 0.063),
          p(i, r + 0.063),
          p(k, r * 0.81 + 0.054),
          p(k, r * 0.81 - 0.054),
          j === 2 ? silk : C.horn,
          [0, 1, 0]
        );
      }
    }
    m.stem(
      [
        [...p(i, 0.57), 0.064],
        [...p(i, 3.41), 0.073],
        [...p(i, 4.28), 0],
      ],
      C.bone,
      3
    );
  }
  m.rim(0, 0.13, 0, 0.77, 0.19, 0.09, C.acid, 8);
}

export const chitinWorks: Record<string, (w: Workshop) => void> = {
  vault: cast(vault),
  pump: cast(pump),
  library: cast(library),
  berths: cast(berths),
  hole: cast(hole),
  laundry: cast(laundry),
  expedition: cast(expedition),
  canopy: cast(canopy),
  cradle: cast(cradle),
  hearth: cast(hearth),
  chair: cast(chair),
  post: cast(post),
  spoons: cast(spoons),
  egg: cast(egg),
  cup: cast(cup),
  mite: cast(mite),
  lamp: cast(lamp),
  bloom: cast(bloom),
  moths: cast(moths),
  web: cast(web),
  runnel: cast(runnel),
};
