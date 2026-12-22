import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { hoop, lathe, radial, rib, shell, sides, turn } from '../../buildings/aurelia/architecture.js';
import { Workshop, amber, light, lime, moss, type Paint } from '../../environment/workshop.js';
import type { MaterialDef } from '../../models.js';
import { hexToRgb } from '../../palette.js';

function finish(hex: string, emissive = 0, blinkMode = 0): MaterialDef {
  return { color: hexToRgb(hex), factionMask: 0, emissive, specHatch: 0.56, blinkMode };
}
const pearl = finish('#eef2ee'),
  alloy = finish('#a9bdcc'),
  navy = finish('#112641'),
  gold = finish('#f8ca66', 0.11),
  brass = finish('#ac7238'),
  azure = finish('#276a8e', 0.06),
  teal = finish('#12495b', 0.05),
  sky = finish('#63ecff', 0.8),
  pulse = finish('#71d9f6', 0.77, BLINK_MODE.PIPELINE_PULSE),
  emerald = finish('#15806a'),
  rose = finish('#b23355');
const quarter = turn / 4;

// Flat glazing lets the homes keep their window mullions, even on the far
// side of an octagonal drum, without building a box per window.
function pane(w: Workshop, x: number, y: number, z: number, yaw: number, width: number, height: number, mat: Paint) {
  const dx = (width * Math.cos(yaw)) / 2,
    dz = (-width * Math.sin(yaw)) / 2;
  w.addQuad(
    [x - dx, y - height / 2, z - dz],
    [x + dx, y - height / 2, z + dz],
    [x + dx, y + height / 2, z + dz],
    [x - dx, y + height / 2, z - dz],
    mat
  );
}

function lobby(w: Workshop, x: number, z: number, y: number, awning: Paint) {
  for (const s of sides) {
    w.plate(x + s * 0.49, y + 1.06, z + 0.03, 0.91, 2.12, azure);
    w.plate(x + s * 0.14, y + 1.04, z + 0.056, 0.07, 0.63, gold);
    w.box(x + s * 1.11, y + 1.14, z + 0.08, 0.18, 2.35, 0.25, pearl);
  }
  w.box(x, y + 2.27, z + 0.37, 2.91, 0.19, 1.08, awning, 0, 0, 0.13);
  w.plate(x, y + 2.19, z + 0.935, 2.44, 0.087, light);
}

function grove(w: Workshop, x: number, y: number, z: number, size: number) {
  // Lopsided clusters follow the prevailing wind off the salt channel.
  for (let i = -1; i <= 1; i++) {
    const h = size * (1 - 0.34 * Math.abs(i) + i * 0.12);
    w.addPrism(x + i * size * 0.29, y + h * 0.51, z, 4, 0.053, h * 0.28, h * 1.09, {
      ...(i < 0 ? lime : i > 0 ? moss : emerald),
      topOffsetX: h * 0.15,
      capBottom: false,
    });
  }
}

// Shutters face every direction. Recess the
// glass below a bright sill and vary the occupied rooms around each level.
function bay(w: Workshop, y: number, radius: number, count: number, level: number, height: number) {
  const r = radius * Math.cos(Math.PI / count) + 0.016;
  const width = radius * Math.sin(Math.PI / count) * 1.79;
  for (let i = 0; i < count; i++) {
    const a = (turn * i) / count,
      s = Math.sin(a),
      c = Math.cos(a);
    const lit = (level * 5 + i * 3) % 7 < 2;
    pane(w, r * s, y, r * c, a, width, height, i % 3 ? teal : azure);
    pane(w, (r + 0.02) * s, y + height * 0.23, (r + 0.02) * c, a, width * 0.81, height * 0.23, lit ? light : navy);
    pane(w, (r + 0.02) * s, y - height * 0.44, (r + 0.02) * c, a, width, 0.11, level % 3 === 0 ? gold : alloy);
  }
}

function crown(w: Workshop) {
  // Twelve bays per floor, four swept ribs and a slowly turning orbital sunshade.
  shell(w, 0, 0, 1.72, [
    [-0.21, 13.96, 11.96],
    [0.38, 13.82, 11.59, navy],
    [0.59, 13.49, 11.36, gold],
    [0.76, 12.27, 9.91, alloy],
    [3.23, 12.27, 9.91, navy],
    [3.52, 13.63, 11.18, pearl],
    [3.7, 13.66, 11.2, gold],
  ]);
  lobby(w, 0, 4.96, 0.76, gold);
  for (const s of sides) {
    grove(w, s * 5.61, 3.7, 0, 2.18);
    for (const z of [-2.2, 0, 2.2]) pane(w, s * 6.15, 2.03, z, s * quarter, 1.71, 1.58, azure);
    for (const z of sides) {
      grove(w, 2.53 * s, 3.7, 4.88 * z, 1.97);
      w.box(2.53 * s, 3.88, 5.41 * z, 2.68, 0.42, 0.27, emerald);
      grove(w, 1.72 * s, 12.97, 4.02 * z, 1.36);
      for (let i = 0; i < 3; i++) {
        const x = s * (1.96 + i * 0.94);
        pane(w, x, 1.91, 4.97 * z, z > 0 ? 0 : turn / 2, 0.74, 1.82, teal);
        pane(w, x, 2.44, 5 * z, z > 0 ? 0 : turn / 2, 0.61, 0.33, i === 0 ? light : gold);
      }
    }
  }
  lathe(w, 0, 0, 12, [
    [3.7, 4.81],
    [4.13, 4.53, pearl],
    [12.22, 4.53, navy],
    [12.6, 5.36, alloy],
    [12.86, 5.37, gold],
    [13.1, 3.69, pearl],
    [21.19, 3.69, navy],
    [21.71, 4.27, pearl],
    [21.89, 4.31, gold],
    [22.39, 2.71, alloy],
    [23.27, 2.41, azure],
    [23.62, 1.69, pearl],
    [24.62, 0.97, brass],
  ]);
  for (let i = 0; i < 8; i++) bay(w, 5.16 + i * 2.01 + (i >= 4 ? 0.93 : 0), i >= 4 ? 3.69 : 4.53, 12, i, 1.64);
  const blade = new Workshop();
  rib(
    blade,
    0,
    1.26,
    [
      [6.37, 3.56, 0.44],
      [5.18, 7.31, 0.46],
      [4.76, 11.38, 0.38],
      [5.54, 13.43, 0.46],
      [5.51, 16.67, 0.49],
      [4.71, 20.42, 0.34],
      [3.33, 23.66, 0.26],
      [2.34, 25.12, 0.08],
    ],
    pearl,
    gold
  );
  blade.beam([5.53, 13.5, 0.66], [5.52, 16.64, 0.66], 0.17, pulse);
  blade.beam([5.54, 16.57, 0.66], [4.68, 20.46, 0.66], 0.17, pulse);
  blade.beam([3.31, 21.87, 0], [4.73, 20.17, 0], 0.33, brass);
  radial(w, blade, 4, turn / 8);
  const shade = w.vertexCount;
  hoop(w, 3.69, 0.36, 0.27, gold, 0, 0, 16, 25.88);
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6;
    w.box(2.09 * Math.sin(a), 25.56, 2.09 * Math.cos(a), 0.72, 0.2, 3.01, i % 2 ? azure : pearl, a, 0, -0.22);
    w.box(3.49 * Math.sin(a), 25.91, 3.49 * Math.cos(a), 0.63, 0.49, 0.61, sky, a);
  }
  w.markSpinRange(shade, SPIN_PART.RADAR_Y, 0, 0);
  lathe(w, 0, 0, 8, [
    [24.62, 0.91],
    [25.56, 0.66, navy],
    [25.97, 0.78, gold],
    [27.86, 0.08, sky],
  ]);
}

// Every second floor shifts the next pair of suites across the exterior lift.
function tower(w: Workshop) {
  shell(w, 0, 0, 0.81, [
    [-0.17, 8.98, 7.94],
    [0.37, 8.71, 7.79, navy],
    [0.56, 8.47, 7.55, pearl],
    [0.63, 7.38, 5.88, gold],
    [3.03, 7.38, 5.88, teal],
    [3.38, 8.11, 6.55, brass],
  ]);
  lobby(w, 0, 2.94, 0.63, pearl);
  for (const s of sides) {
    w.box(s * 2.62, 1.71, 3.09, 0.38, 2.41, 0.52, pearl);
    w.box(s * 2.62, 1.74, 3.37, 0.17, 1.56, 0.11, light);
    w.box(s * 1.98, 1.91, -2.96, 1.47, 1.79, 0.16, navy);
    w.box(s * 1.98, 2.54, -3.08, 1.31, 0.24, 0.1, amber);
    for (let i = -2; i <= 2; i++) pane(w, s * 3.71, 1.8, i * 0.72, s * quarter, 0.49, 1.69, i === 0 ? light : navy);
  }
  for (let i = 0; i < 3; i++) {
    const s = i % 2 === 0 ? 1 : -1,
      x = s * 0.77,
      y = 3.38 + i * 3.94;
    shell(
      w,
      x,
      -0.24,
      0.74,
      [
        [y, 6.17, 5.68],
        [y + 0.32, 7.31, 6.59, alloy],
        [y + 0.52, 7.23, 6.51, pearl],
        [y + 0.61, 6.68, 5.91, gold],
        [y + 3.61, 6.68, 5.91, navy],
        [y + 3.94, 7.09, 6.47, pearl],
      ],
      navy
    );
    for (const side of sides) {
      for (let j = 0; j < 2; j++) {
        const h = y + j * 1.49 + 1.34;
        for (let col = -2; col <= 2; col++) {
          const color = (col + 3 * i + j) % 4 === 0 ? light : azure;
          pane(w, x + col, h, -0.24 + side * 2.98, side === 1 ? 0 : turn / 2, 0.88, 1.14, teal);
          pane(w, x + col, h + 0.21, -0.24 + side * 3.01, side === 1 ? 0 : turn / 2, 0.77, 0.39, color);
        }
        for (let col = -1; col <= 1; col++) {
          pane(w, x + side * 3.36, h, -0.24 + 1.36 * col, side * quarter, 1.17, 1.16, azure);
          pane(w, x + side * 3.38, h + 0.23, -0.24 + 1.36 * col, side * quarter, 0.96, 0.31, col === j ? light : navy);
        }
      }
      w.box(x + 2.57 * side, y + 2.06, -3.24, 0.12, 3.07, 0.18, gold);
      grove(w, s * 3.27, y + 3.94, side * 1.72, 1.14);
    }
  }
  w.box(-0.46, 9.15, 3.08, 1.44, 12.23, 0.85, navy);
  for (const s of sides) w.box(-0.46 + s * 0.61, 9.19, 3.54, 0.17, 12.17, 0.15, gold);
  for (let i = 2; i < 11; i++) w.plate(-0.46, 1.31 + 1.31 * i, 3.56, 0.71, 0.17, pulse);
  const cab = w.vertexCount;
  shell(
    w,
    -0.46,
    3.48,
    0.25,
    [
      [7.62, 0.72, 0.61],
      [7.96, 1.39, 0.98, pearl],
      [9.53, 1.39, 0.98, azure],
      [9.82, 0.97, 0.79, gold],
    ],
    navy
  );
  w.plate(-0.46, 8.77, 3.99, 0.1, 1.42, sky);
  w.markSpinRange(cab, SPIN_PART.BOB_Y, 0, 0);
  // Raised lap pool and the sweeping split canopy at the top.
  w.course(0.37, 15.2, -0.12, 3.97, 0.34, 5.28, 0.77, gold);
  w.course(0.37, 15.54, -0.12, 3.66, 0.08, 5.01, 0.59, azure);
  for (let j = -2; j <= 2; j++)
    w.plate(0.52 + 0.19 * j, 15.632, 0.87 * j, 1.47 - 0.23 * j, 0.09, j % 2 ? sky : teal, true);
  for (const x of [-1.09, 1.71]) w.box(x, 18.4 + 0.21 * x, 0, 0.21, 0.31, 2.93, gold, 0, 0.21);
  for (const s of sides) {
    rib(
      w,
      s * 1.63,
      0.74,
      [
        [-1.98, 15.16, 0.31],
        [-2.28, 16.92, 0.42],
        [-1.52, 18, 0.36, -0.36],
        [-0.1, 18.39, 0.06, -0.27],
        [2.53, 18.98, 0, -0.12],
      ],
      gold,
      pearl
    );
  }
  for (let j = -1; j <= 1; j++) {
    w.box(0.33, 18.49, j * 0.92, 4.1, 0.16, 0.73, j === 0 ? sky : azure, 0, 0.21);
  }
}

// The top floor recedes to give every apartment a strip of greenhouse.
function block(w: Workshop) {
  shell(w, 0, 0, 0.62, [
    [-0.19, 7.99, 6.98],
    [0.34, 7.79, 6.76, navy],
    [0.51, 7.48, 6.47, brass],
    [0.58, 7.05, 4.67, pearl],
    [2.93, 7.05, 4.67, teal],
    [3.21, 7.78, 6.61, gold],
  ]);
  lobby(w, 0, 2.34, 0.58, rose);
  for (const s of sides) {
    w.box(s * 2.32, 1.44, 2.53, 1.33, 1.71, 0.45, navy);
    w.plate(s * 2.32, 1.87, 2.78, 0.83, 0.56, amber);
    w.box(s * 1.93, 1.65, -2.39, 1.63, 1.54, 0.19, azure);
    for (let j = -1; j <= 1; j++) pane(w, 3.54 * s, 1.64, j * 0.93, s * quarter, 0.62, 1.6, j ? navy : light);
  }
  for (let i = 0; i < 3; i++) {
    const y = 3.21 + 2.04 * i,
      z = 2.42 - i * 0.86,
      d = z + 2.76;
    w.course(0, y, z - d / 2, 6.83, 1.79, d, 0.49, navy);
    w.course(0, y + 1.79, z - d / 2, 7.25, 0.25, d + 0.44, 0.55, i === 1 ? gold : pearl);
    for (let j = -2; j <= 2; j++) {
      w.plate(1.09 * j, y + 0.93, z + 0.02, 0.94, 1.54, azure);
      w.plate(1.09 * j, y + 1.32, z + 0.04, 0.81, 0.37, (i + j) % 3 ? navy : light);
      pane(w, 1.07 * j, y + 1.02, -2.79, turn / 2, 0.78, 1.19, j === i ? light : teal);
    }
    for (const s of sides) {
      const count = 4 - i;
      for (let j = 0; j < count; j++) pane(w, 3.44 * s, y + 0.91, -1.65 + j * 0.93, s * quarter, 0.74, 1.31, azure);
      grove(w, s * 1.94, y, z + 0.49, 1.03);
    }
    w.box(0, y + 0.26, z + 0.78, 5.96, 0.27, 0.14, emerald);
  }
  // The roof garden has a vented glass ridge between its gilt vaults.
  for (const z of [-2.36, 0.38]) {
    const edge: Parameters<typeof rib>[3] = [];
    for (let i = 0; i <= 9; i++) {
      const a = (i * Math.PI) / 9;
      edge.push([2.49 * Math.cos(a), 9.33 + 2.47 * Math.sin(a), 0.09 * Math.cos(a), 0.09 * Math.sin(a)]);
    }
    rib(w, z, 0.17, edge, gold);
    grove(w, 0, 9.33, z > 0 ? -0.13 : -1.82, 1.83);
  }
  for (let i = 0; i < 9; i++) {
    const a = (Math.PI * i) / 9,
      b = (Math.PI * (i + 1)) / 9;
    const p = (t: number, z: number) => [2.49 * Math.cos(t), 9.33 + 2.47 * Math.sin(t), z] as const;

    if (i !== 4) w.box(...p((a + b) / 2, -1.01), 0.86, 0.14, 2.68, i % 2 ? teal : azure, 0, (a + b) / 2 - quarter);
  }
  const shutters = w.vertexCount;
  w.box(0, 11.88, -1.01, 0.76, 0.13, 3.02, pulse);
  w.markSpinRange(shutters, SPIN_PART.PENDULUM, -0.38, 11.88);
}

// Corner aerie. A shuttered little observatory keeps watch over the attic.
function corner(w: Workshop) {
  w.course(0, -0.16, 0, 5.59, 0.57, 5.59, 0.54, alloy);
  w.course(0, 0.41, -0.39, 4.78, 2.39, 4.18, 0.51, navy);
  lobby(w, 0, 1.71, 0.41, gold);
  for (const s of sides) {
    grove(w, 1.92 * s, 0.42, 2, 1.51);
    pane(w, s * 2.42, 1.57, -0.49, s * quarter, 2.82, 1.68, teal);
    pane(w, s * 2.45, 1.92, -0.49, s * quarter, 2.21, 0.28, light);
    pane(w, s * 0.91, 1.62, -2.49, turn / 2, 1.28, 1.83, azure);
  }
  lathe(w, 0, 0, 8, [
    [2.76, 2.21],
    [3.04, 2.83, pearl],
    [3.24, 2.81, brass],
    [3.32, 2.49, alloy],
    [4.96, 2.49, navy],
    [5.11, 2.82, gold],
    [5.32, 2.49, pearl],
    [6.96, 2.49, navy],
    [7.23, 2.79, pearl],
    [7.39, 2.68, gold],
    [7.46, 1.97, emerald],
    [7.69, 1.62, navy],
    [8.18, 1.39, azure],
    [8.57, 0.81, pearl],
  ]);
  for (let j = 0; j < 2; j++) bay(w, 4.17 + 2 * j, 2.49, 8, j, 1.37);
  const fins = new Workshop();
  fins.beam([2.66, 2.94, 0], [2.58, 7.33, 0], 0.24, gold);
  fins.box(2.76, 4.72, 0, 0.06, 2.73, 0.12, pulse);
  radial(w, fins, 4, turn / 8);
  for (const s of sides) grove(w, 0, 7.4, s * 2.02, 1.05);
  const vane = w.vertexCount;
  w.drum(0, 8.79, 0, 0.17, 0.46, brass, 6, 0.37);
  w.box(-0.25, 8.86, 0, 2.54, 0.13, 0.14, sky);
  w.box(-1.32, 8.86, 0, 0.39, 0.43, 0.22, rose, 0, turn / 8);
  w.markSpinRange(vane, SPIN_PART.RADAR_Y, 0, 0);
}

// Covered florist. The wing-shaped roof rises on the road side to let
// sunlight into a narrow garden between the canopy and the shop window.
function arcade(w: Workshop) {
  w.course(0, -0.13, 0, 5.5, 0.41, 3.98, 0.41, navy);
  shell(w, 0, -0.69, 0.26, [
    [0.28, 5.21, 2.13],
    [0.82, 5.19, 2.09, pearl],
    [2.81, 5.19, 2.09, teal],
    [3.09, 5.31, 2.31, gold],
    [3.19, 4.84, 2.23, alloy],
  ]);
  for (let i = -3; i <= 3; i++) {
    pane(w, i * 0.61, 1.88, -1.76, turn / 2, 0.51, 1.58, i % 3 ? navy : azure);
    w.plate(i * 0.63, 1.82, 0.39, 0.54, 1.71, i === 0 ? light : azure);
    w.plate(i * 0.63, 2.28, 0.42, 0.41, 0.31, i % 3 ? navy : amber);
  }
  for (const s of sides) {
    pane(w, 2.61 * s, 1.86, -0.68, s * quarter, 1.19, 1.53, azure);
    pane(w, 2.63 * s, 2.11, -0.68, s * quarter, 0.94, 0.27, light);
    w.beam([2.31 * s, 0.24, 1.54], [2.03 * s, 4.38, 1.47], 0.23, gold);
    w.box(2.24 * s, 1.29, 1.64, 0.091, 1.53, 0.11, sky, 0, 0.07 * s);
    w.box(1.53 * s, 0.54, 0.98, 1.43, 0.54, 0.96, pearl);
    grove(w, 1.59 * s, 0.82, 0.93, 1.13);
    for (let j = -1; j <= 1; j++)
      w.drum(1.56 * s + 0.36 * j, 1.11 + 0.32 * (j === 0 ? 1 : 0), 1.13, 0.17, 0.29, j === 0 ? rose : amber, 5, 0.13);
  }
  for (let j = -4; j <= 4; j++) {
    const x = j * 0.59,
      h = 3.57 + j * j * 0.049;
    w.box(x, h, 0.14, 0.69, 0.16, 3.57, j % 2 ? pearl : teal, 0, 0.16 * j, -0.2);
    w.box(x, h + 0.29, 1.87, 0.65, 0.21, 0.16, gold, 0, 0.16 * j);
  }
  for (const x of [-1.54, 0, 1.54]) {
    const start = w.vertexCount;
    const height = x === 0 ? 3.91 : 4.27;
    w.box(x, (height + 2.92) / 2, 1.69, 0.054, height - 2.92, 0.06, brass);
    w.drum(x, 2.87, 1.69, 0.19, 0.51, x === 0 ? rose : light, 6, 0.29);
    w.drum(x, 2.54, 1.69, 0.27, 0.16, gold, 6, 0.1);
    w.markSpinRange(start, SPIN_PART.PENDULUM, x, height);
  }
}

export const aureliaTowers: Record<string, (w: Workshop) => void> = { crown, tower, block, corner, arcade };
