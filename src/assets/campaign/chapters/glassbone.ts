import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  porcelain,
  solar,
  steel,
  type Paint,
  type Workshop,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const glaze = paint([0.67, 0.84, 0.86], 0, 0, 0.47);
const enamel = paint([0.08, 0.27, 0.61], 0.04, 0, 0.42);
const jade = paint([0.07, 0.51, 0.49], 0.08, 0, 0.54);
const plum = paint([0.27, 0.12, 0.33], 0, 0, 0.28);
const rose = paint([1, 0.25, 0.49], 0.46);
const violet = paint([0.65, 0.38, 1], 0.54);
const chalk = paint([0.84, 0.97, 1], 0.33);
const seal = paint([1, 0.76, 0.1], 0.28);
const blue = paint([0.13, 0.71, 0.95], 0.44);
const flow = { ...blue, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const ticker = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const flicker = { ...rose, blinkMode: BLINK_MODE.DYING_NEON };

function disc(w: Workshop, x: number, y: number, z: number, radius: number, depth: number, m: Paint, n = 16) {
  w.addCylinder(x, y, z, radius, radius, depth, n, { ...m, axis: 'z' });
}

function rearPanel(w: Workshop, x: number, y: number, z: number, width: number, h: number, color: Paint) {
  const l = x - width / 2,
    r = x + width / 2,
    b = y - h / 2,
    t = y + h / 2;
  w.addQuad([r, b, z], [l, b, z], [l, t, z], [r, t, z], color);
}

// Price flaps, minute counters and locker numerals all use the same municipal type.
function digits(w: Workshop, str: string, x: number, y: number, z: number, h: number, color: Paint) {
  const segments = [0x3f, 0x06, 0x5b, 0x4f, 0x66, 0x6d, 0x7d, 0x07, 0x7f, 0x6f];
  for (let i = 0; i < str.length; i++) {
    const mask = segments[Number(str[i])];
    const cx = x + (i - (str.length - 1) / 2) * h * 0.76;
    for (const [bit, a, b] of [
      [1, 0, 1],
      [2, 1, 0.5],
      [4, 1, -0.5],
      [8, 0, -1],
      [16, -1, -0.5],
      [32, -1, 0.5],
      [64, 0, 0],
    ]) {
      if (mask & bit)
        w.plate(cx + a * h * 0.25, y + b * h * 0.45, z, h * (a ? 0.105 : 0.41), h * (a ? 0.37 : 0.105), color);
    }
  }
}

function seat(w: Workshop, x: number, y: number, z: number, cloth: Paint) {
  w.box(x, y + 0.23, z, 0.66, 0.46, 0.62, iron);
  w.box(x, y + 0.55, z, 0.98, 0.18, 0.94, cloth);
  w.box(x, y + 1.03, z - 0.42, 0.98, 0.99, 0.17, cloth, 0, 0, -0.11);
  for (const s of sides) w.box(x + s * 0.45, y + 0.79, z, 0.09, 0.3, 0.72, brass);
}

// 01 · The bed tower loses one row of lights. The revolving drum is flanked
// by a waiting area on the left and a much smaller yellow threshold on the right.
function saintOrra(w: Workshop) {
  w.foot(14.4, 10);
  w.course(0, 0.17, -1.88, 13.7, 3.7, 5.6, 0.8, solar);
  for (let i = 0; i < 3; i++) {
    const y = 3.87 + 2.12 * i;
    w.course(0, y, -2, 13.3, 1.87, 5, 0.97, glass);
    w.course(0, y + 1.87, -2, 13.7, 0.25, 5.5, 1.12, glaze);
    for (let j = -4; j <= 4; j++) {
      const pane = i === 1 ? ink : j === 2 ? light : (i + j) % 3 ? jade : blue;
      w.plate(j * 1.2, y + 0.95, 0.52, 1.03, 1.34, pane);
      w.plate(j * 1.2, y + 1.31, 0.54, 1.03, 0.12, steel);
      rearPanel(w, j * 1.2, y + 0.89, -4.52, 0.93, 0.98, i === 1 ? ink : j === -3 ? light : jade);
    }
    for (const s of sides) w.box(6.66 * s, y + 0.8, -2, 0.09, 0.72, 2.8, i === 1 ? ink : mint);
  }
  w.cells(-3.96, 10.23, -2, 4.1, 3.65);
  w.vent(4, 10.23, -2, 2.98, 2.37);
  w.mast(-5.8, 10.23, -3.35, 3.72, flow);
  // The hospital clock reads 05:40.
  disc(w, 0, 10.52, 0.99, 2.36, 1.24, enamel, 24);
  disc(w, 0, 10.52, 1.64, 2.06, 0.13, chalk, 24);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(1.79 * Math.sin(a), 10.52 + 1.79 * Math.cos(a), 1.74, 0.115, 0.32, 0.06, ink, 0, -a);
  }
  w.beam([0, 10.52, 1.81], [-1.32, 9.76, 1.81], 0.16, ink);
  w.beam([0, 10.52, 1.85], [0.18, 9.52, 1.85], 0.23, ink);
  disc(w, 0, 10.52, 1.99, 0.22, 0.12, brass, 8);
  w.course(0, 3.54, 2.56, 13.88, 0.68, 4.53, 1.1, enamel);
  w.course(0, 4.22, 2.56, 14.1, 0.18, 4.71, 1.14, glaze);
  for (const s of sides) w.box(s * 6.18, 1.88, 2.84, 0.42, 3.42, 0.47, glaze);
  for (let i = -2; i <= 2; i++) w.plate(i * 1.14, 3.88, 4.84, 0.83, 0.3, i === -2 ? ticker : light);
  w.drum(0, 0.24, 2.93, 1.88, 0.14, ink, 16);
  w.drum(0, 3.53, 2.93, 1.96, 0.3, brass, 16);
  const doors = w.vertexCount;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    w.box(0.86 * Math.sin(a), 1.85, 2.93 + 0.86 * Math.cos(a), 0.078, 3.08, 1.72, glass, a);
    w.box(1.74 * Math.sin(a), 1.85, 2.93 + 1.74 * Math.cos(a), 0.16, 3.08, 0.13, mint, a);
  }
  w.markSpinRange(doors, SPIN_PART.RADAR_Y, 0, 2.93);
  for (let i = 0; i < 3; i++) seat(w, -5.15 + i * 1.13, 0.17, 2.62, i === 1 ? glaze : jade);
  w.box(4, 1.58, 1.14, 2.26, 2.82, 0.56, seal);
  w.plate(4, 1.49, 1.432, 1.89, 2.55, ink);
  w.plate(4, 0.18, 3.09, 1.14, 3.44, seal, true);
  w.plate(4, 4.42, 2.51, 2.19, 0.72, chalk, true);
  w.plate(4, 4.43, 2.51, 0.72, 2.19, chalk, true);
  for (const s of sides) {
    rearPanel(w, 3.53 * s, 1.86, -4.7, 3.71, 3.22, ink);
    for (let i = 0; i < 5; i++) rearPanel(w, 3.53 * s, 0.61 + i * 0.61, -4.72, 3.48, 0.28, i === 3 ? seal : steel);
  }
  w.box(0, 6, -4.62, 0.47, 8.31, 0.3, enamel);
  w.box(0, 5.79, -4.81, 0.18, 7.5, 0.09, flow);
}

// 02 · The upper temple catches dawn on a gimballed mirror. A rain channel
// parts the two pink staircases all the way down to the lotus basin.
function templeMirror(w: Workshop) {
  w.foot(11.76, 11.52);
  for (let i = 0; i < 9; i++) {
    const z = 5.27 - 0.52 * i,
      h = 0.36 * (i + 1);
    for (const s of sides) {
      w.box(2.53 * s, 0.17 + h / 2, z, 4.21, h, 0.52, plum);
      w.plate(2.53 * s, 0.18 + h, z, 4.22, 0.5, i % 3 ? glaze : rose, true);
      w.plate(2.53 * s, h + 0.033, z + 0.267, 4.14, 0.22, rose);
    }
    w.box(0, h / 2 + 0.048, z, 0.8, h, 0.54, flow);
  }
  w.course(0, 0.17, -2.44, 10.94, 3.25, 6.69, 0.54, enamel);
  w.course(0, 3.42, -2.44, 11.57, 0.29, 6.8, 0.63, glaze);
  for (const s of sides) {
    w.beam([s * 4.7, 1.35, 5.41], [s * 4.7, 4.42, 0.81], 0.19, brass);
    w.box(s * 4.7, 0.83, 5.35, 0.28, 1.32, 0.31, jade);
    w.drum(s * 4.6, 6.71, -1.36, 0.33, 6.22, copper, 8, 0.54);
    w.box(s * 4.6, 9.91, -1.36, 1.36, 0.52, 1.61, brass);
    w.beam([s * 3.81, 9.73, -1.36], [s * 5.32, 11.21, -1.36], 0.25, rose);
    for (let i = 0; i < 3; i++) {
      const x = s * (3.95 + i * 0.61);
      const bell = w.vertexCount;
      w.box(x, 9.12, 0.64, 0.06, 1.51, 0.06, brass);
      w.drum(x, 8.39, 0.64, 0.15, 0.46, i === 1 ? light : rose, 6, 0.28);
      w.markSpinRange(bell, SPIN_PART.PENDULUM, x, 9.87);
    }
  }
  w.course(0, 9.87, -1.35, 11.4, 0.38, 4.62, 0.36, jade);
  w.course(0, 10.25, -1.35, 9.5, 0.46, 3.56, 0.47, enamel);
  w.course(0, 10.71, -1.35, 7.6, 0.32, 2.17, 0.43, brass);
  for (const s of sides) {
    w.planter(s * 3.24, 3.71, -4.77, 3.41, 1.38);
    w.box(s * 4.73, 1.91, -5.8, 0.21, 3.64, 0.19, brass);
  }
  for (let j = -3; j <= 3; j++) w.box(j * 1.02, 11.07, -1.35, 0.37, 0.16, 2.33, j === 0 ? rose : jade);
  disc(w, 0, 6.76, -1.68, 2.82, 0.12, enamel, 20);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    w.box(1.51 * Math.sin(a), 6.76 + 1.51 * Math.cos(a), -1.77, 0.26, 2.29, 0.13, i % 2 ? glaze : brass, 0, -a);
  }
  disc(w, 0, 6.76, -1.86, 0.73, 0.21, rose, 8);
  w.box(0, 6.76, -1.31, 9.4, 0.31, 0.32, brass);
  disc(w, 0, 6.76, -1.31, 3.08, 0.65, brass, 24);
  disc(w, 0, 6.76, -0.95, 2.87, 0.12, glaze, 24);
  disc(w, 0, 6.76, -0.86, 2.65, 0.09, jade, 24);
  const mirror = w.vertexCount;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    w.addTriangle(
      [0, 6.76, -0.81],
      [2.6 * Math.cos(a), 6.76 + 2.6 * Math.sin(a), -0.8],
      [2.6 * Math.cos(a + 0.66), 6.76 + 2.6 * Math.sin(a + 0.66), -0.8],
      null,
      null,
      null,
      [glaze, flow, blue, chalk][i % 4]
    );
  }
  w.markSpinRange(mirror, SPIN_PART.PENDULUM, 0, 6.76);
  disc(w, 0, 6.76, -0.72, 0.71, 0.26, light);
}

// 03 · Twin mouths take credits and alloy. Four sample racks turn above the
// mechanical price boards, kept separate from the convoy out on the street.
function bidHall(w: Workshop) {
  w.foot(14.3, 7.2);
  for (const i of [-1, 0, 1]) {
    const x = 6.26 * i;
    w.course(x, 0.17, 0, 1.62, 4.63, 5.37, 0.44, solar);
    w.course(x, 0.17, 0, 1.78, 0.76, 5.51, 0.4, brass);
    for (let j = 0; j < 4; j++) w.plate(x, 1.49 + j * 0.82, 2.702, 0.56, 0.48, j === 1 ? ticker : glaze);
  }
  for (const s of sides) {
    const x = 3.13 * s,
      hue = s < 0 ? amber : blue;
    w.course(x, 4.64, 0, 6.2, 2.65, 5.27, 0.4, ink);
    for (const side of sides) {
      w.beam([x + 2.4 * side, 3.09, 2.23], [x + 1.1 * side, 4.64, 2.23], 0.46, hue);
      w.plate(x + 1.78 * side, 0.183, 0, 0.24, 6.53, hue, true);
    }
    for (let i = -1; i <= 1; i++) w.box(x + i * 1.65, 5.96, 2.72, 1.54, 2.29, 0.28, iron);
    digits(w, s < 0 ? '900' : '220', x, 5.96, 2.88, 1.97, hue);
    w.box(x, 5.96, 2.9, 5.17, 0.105, 0.05, ink);
    w.box(x, 4.67, 2.71, 5.8, 0.17, 0.49, hue);
    for (let i = -2; i <= 2; i++) {
      rearPanel(w, x + i, 5.98, -2.65, 0.81, 2.2, solar);
      rearPanel(w, x + i, 5.44, -2.66, 0.5, 0.61, i === 0 ? ticker : hue);
    }
    w.vent(4.9 * s, 7.77, 0, 2.29, 3.31);
  }
  w.course(0, 7.29, 0, 14.32, 0.48, 6.32, 0.75, glaze);
  w.drum(0, 7.95, 0, 3.17, 0.39, enamel, 20);
  w.drum(0, 9.62, 0, 1.02, 3.17, brass, 8, 1.67);
  w.drum(0, 11.24, 0, 2.12, 0.41, ink, 12, 1.15);
  const samples = w.vertexCount;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2,
      hue = [blue, chalk, mint, amber][i];
    w.box(2.21 * Math.sin(a), 9.57, 2.21 * Math.cos(a), 2.43, 2.81, 0.86, solar, a);
    for (let j = -2; j <= 2; j++) {
      w.box(
        2.67 * Math.sin(a) + j * 0.428 * Math.cos(a),
        9.57,
        2.67 * Math.cos(a) - j * 0.428 * Math.sin(a),
        0.26,
        2.41,
        0.32,
        hue,
        a
      );
    }
  }
  w.markSpinRange(samples, SPIN_PART.RADAR_Y, 0, 0);
}

// 04 · The old fairground press still issues a paper ticket and a wax
// soundtrack. A monster painted across three offset screens watches the queue.
function ghostRailway(w: Workshop) {
  w.foot(11.8, 8.2);
  w.course(0, 0.17, -0.3, 10.77, 2.42, 6.71, 0.84, plum);
  w.course(0, 2.59, -0.3, 11.59, 0.42, 7.14, 0.78, brass);
  for (let i = -5; i <= 5; i++) {
    w.plate(i * 0.79, 1.59, 3.09, 0.58, 1.65, i % 2 ? enamel : jade);
    w.plate(i * 0.85, 2.82, 3.29, 0.38, 0.24, i % 2 ? ticker : light);
  }
  w.box(2.23, 1.83, 3.28, 2.7, 0.54, 0.76, ink);
  w.box(2.23, 1.26, 3.66, 1.83, 1.2, 0.08, porcelain, 0, 0, -0.23);
  for (let j = -2; j <= 2; j++) w.plate(2.23 + 0.34 * j, 1.36, 3.72, 0.16, 0.09, ink);
  w.drum(-1.35, 3.26, 0.17, 2.85, 0.47, steel, 24);
  w.drum(-1.35, 3.58, 0.17, 2.79, 0.21, ink, 24);
  const record = w.vertexCount;
  w.drum(-1.35, 3.7, 0.17, 1.06, 0.05, flicker, 16);
  for (const s of sides) w.plate(-1.35, 3.74, 0.17 + s * 0.45, 1.12, 0.27, chalk, true);
  for (let i = 0; i < 5; i++) w.plate(0.18 + 0.24 * i, 3.701, 0.17, 0.11, 1.36 - i * 0.09, solar, true);
  w.markSpinRange(record, SPIN_PART.RADAR_Y, -1.35, 0.17);
  w.drum(3.72, 3.71, -1.6, 0.66, 1.37, enamel);
  w.beam([3.72, 4.28, -1.6], [2.39, 4.28, 0.68], 0.29, brass);
  w.beam([2.39, 4.28, 0.68], [0.78, 4.08, 1.31], 0.29, brass);
  w.box(0.78, 3.97, 1.31, 0.5, 0.46, 0.68, rose);
  for (let i = -1; i <= 1; i++) {
    const x = 3.46 * i,
      z = i === 0 ? -2.87 : -3.27;
    w.box(x, 5.9, z - 0.09, 0.31, 6.17, 0.35, iron);
    w.box(x, 7.65, z, 3.32, 6.2, 0.26, copper);
    w.plate(x, 7.65, z + 0.14, 3.03, 5.8, i === 0 ? seal : amber);
    w.plate(x, 7.35, z + 0.16, 3.01, 3.12, ink);
    if (i === 0) {
      for (let j = -2; j <= 2; j++)
        w.addTriangle(
          [j * 0.5 - 0.23, 8.47, z + 0.18],
          [j * 0.5, 7.58 + (j % 2) * 0.31, z + 0.18],
          [j * 0.5 + 0.23, 8.47, z + 0.18],
          null,
          null,
          null,
          chalk
        );
    } else {
      w.addTriangle(
        [x - 1.5, 8.89, z + 0.17],
        [x + 1.5, 8.89, z + 0.17],
        [x + i * 1.5, 10.5, z + 0.17],
        null,
        null,
        null,
        ink
      );
      disc(w, x - i * 0.33, 8, z + 0.21, 0.79, 0.07, flicker);
      disc(w, x - i * 0.61, 7.92, z + 0.27, 0.35, 0.08, light);
    }
    w.box(x, 5.04, z + 0.21, 2.65, 0.39, 0.06, enamel);
    for (const s of sides) {
      rearPanel(w, x + s * 0.89, 7.72, z - 0.15, 1.16, 5.47, plum);
      for (let j = 0; j < 4; j++)
        rearPanel(w, x + s * 0.89, 5.8 + j * 1.27, z - 0.17, 0.79, 0.76, (j + i) % 3 ? brass : flicker);
    }
  }
}

// 05 · Six jack sockets in three pairs surround the empty dispatch chair.
// Route inlays repeat their colours and one, two or three short notches.
function switchboard(w: Workshop) {
  w.foot(11.68, 9.86);
  w.drum(0, 0.39, 0.97, 3.66, 0.45, solar, 16, 4.06);
  w.drum(0, 0.63, 0.97, 3.36, 0.05, glaze, 16);
  w.drum(0, 0.7, 0.97, 2.44, 0.12, enamel, 16);
  seat(w, 0, 0.76, 1.14, rose);
  w.course(0, 0.17, -3, 10.68, 5.71, 3.16, 0.52, ink);
  w.course(0, 5.88, -3, 11.41, 0.35, 3.37, 0.61, glaze);
  for (let i = -1; i <= 1; i++) {
    const x = i * 3.18,
      hue = [violet, amber, chalk][i + 1];
    w.box(x, 3.32, -1.36, 3.04, 4.33, 0.33, solar);
    for (const s of sides) {
      const px = x + s * 0.68;
      rearPanel(w, px, 2.97, -4.6, 1.09, 4.84, solar);
      for (let j = 0; j < 8; j++) rearPanel(w, px, 1.01 + j * 0.53, -4.62, 0.79, 0.24, (j + i) % 3 ? hue : ink);
      disc(w, px, 4.46, -1.12, 0.65, 0.23, brass, 12);
      disc(w, px, 4.46, -0.96, 0.49, 0.1, hue, 12);
      disc(w, px, 2.94, -1.04, 0.47, 0.34, ink, 12);
      disc(w, px, 2.94, -0.7, 0.32, 0.37, steel, 10);
      const end = px * 0.66;
      w.beam([px, 2.94, -0.53], [px, 1.18, 0.22], 0.14, hue);
      w.beam([px, 1.18, 0.22], [end, 0.86, 0.78], 0.14, hue);
      w.beam([end, 0.86, 0.78], [end, 0.86, 2.67], 0.14, hue);
      w.drum(end, 0.76, 2.67, 0.18, 0.29, iron, 6);
      w.drum(end, 0.92, 2.67, 0.147, 0.11, hue, 6);
    }
    for (let j = 0; j <= i + 1; j++) w.plate(x + (j - (i + 1) / 2) * 0.5, 5.83, -1.24, 0.29, 0.57, hue);
  }
  // A telephone receiver hangs by its centre lug.
  w.box(0, 7.75, -3.21, 0.52, 3.23, 0.64, brass);
  w.box(0, 9.18, -2, 0.38, 0.39, 2.98, brass);
  const phone = w.vertexCount;
  w.course(0, 8.73, -0.74, 6.48, 0.89, 1.34, 0.38, jade);
  for (const s of sides) {
    w.beam([s * 2.85, 9.21, -0.74], [s * 4.27, 7.79, -0.74], 1.27, jade);
    w.drum(s * 4.12, 7.62, -0.74, 0.73, 1.22, glaze, 10, 1.31);
    w.drum(s * 4.12, 6.93, -0.74, 1.33, 0.28, flow, 10);
  }
  w.markSpinRange(phone, SPIN_PART.PENDULUM, 0, 9.19);
  for (const s of sides) {
    w.course(s * 4.68, 0.17, 1.06, 1.54, 2.61, 4.23, 0.37, enamel);
    for (let j = 0; j < 6; j++) w.plate(s * 4.68, 2.79, -0.38 + j * 0.59, 1.12, 0.33, j === 2 ? ticker : jade, true);
  }
}

// 06 · The sixty-minute photo shop is underwater up to the awning. A camera
// on stilts, a swinging shutter and a wire basket still break the surface.
function photoShop(w: Workshop) {
  w.course(0, -1, -0.68, 6.37, 2.18, 5.19, 0.55, jade);
  w.course(0, 1.18, -0.68, 6.83, 0.34, 5.52, 0.55, glaze);
  w.plate(-0.9, 0.65, 1.93, 3.44, 0.93, glass);
  w.plate(1.68, 0.61, 1.93, 1.31, 1.02, enamel);
  for (let j = -4; j <= 4; j++) w.box(j * 0.62, 1.32, 2.3, 0.6, 0.14, 1.04, j % 2 ? seal : porcelain, 0, 0, 0.34);
  for (const s of sides) {
    w.box(1.42 * s, 6.43, -1, 0.37, 10.11, 0.41, copper);
    w.beam([s * 2.95, 1.42, -2.68], [s * 1.42, 4.46, -1], 0.24, iron);
    for (let j = 0; j < 5; j++) w.box(1.42 * s, 2.43 + j * 1.81, -0.77, 0.39, 0.52, 0.13, j === 2 ? flicker : chalk);
  }
  for (let i = 0; i < 5; i++) w.beam([-1.42, 1.53 + i * 1.74, -1], [1.42, 3.27 + i * 1.74, -1], 0.16, steel);
  w.course(0, 10.21, -0.95, 6.74, 4.25, 2.32, 0.37, enamel);
  w.course(0, 14.46, -0.95, 6.92, 0.39, 2.48, 0.37, brass);
  w.box(-1.61, 15.19, -1, 1.72, 0.69, 1.56, glaze);
  w.plate(-1.61, 15.2, -0.2, 1.42, 0.41, ticker);
  w.drum(2.13, 15, -1, 0.6, 0.3, ink);
  rearPanel(w, 0, 12.35, -2.13, 5.74, 3.53, ink);
  for (let i = -1; i <= 1; i++) {
    rearPanel(w, i * 1.74, 12.35, -2.16, 1.48, 2.08, i === 0 ? blue : jade);
    for (const s of sides)
      for (let j = -1; j <= 1; j++) rearPanel(w, i * 1.74 + 0.53 * j, 12.35 + s * 1.42, -2.16, 0.32, 0.29, glaze);
  }
  digits(w, '60', 1.99, 12.38, 0.25, 1.34, seal);
  disc(w, -0.94, 12.32, 0.39, 1.95, 0.66, glaze, 20);
  disc(w, -0.94, 12.32, 0.88, 1.78, 0.37, ink, 20);
  const shutter = w.vertexCount;
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    w.box(
      -0.94 + 1.11 * Math.sin(a),
      12.32 + 1.11 * Math.cos(a),
      1.14,
      1.01,
      0.72,
      0.11,
      i % 2 ? flow : jade,
      0,
      -a - 0.38
    );
  }
  w.markSpinRange(shutter, SPIN_PART.TURBINE_Z, -0.94, 12.32);
  disc(w, -0.94, 12.32, 1.16, 0.58, 0.11, solar, 12);
  disc(w, -1.13, 12.52, 1.22, 0.17, 0.06, chalk, 8);
  w.vent(-1.56, 1.52, -2.29, 1.71, 1.18);
  const basket = w.vertexCount;
  w.box(2.14, 0.16, 2.79, 1.87, 0.16, 1.02, iron);
  for (let i = -3; i <= 3; i++) w.box(2.14 + i * 0.28, 0.57, 3.27, 0.061, 0.82, 0.077, steel);
  for (const s of sides) {
    w.box(2.14 + s * 0.86, 0.57, 2.79, 0.09, 0.82, 1, iron);
    w.box(2.14, 0.98, 2.79 + s * 0.48, 1.86, 0.12, 0.12, brass);
  }
  w.markSpinRange(basket, SPIN_PART.BOB_Y, 0, 0);
}

// 07 · Empty wash siding. The brushes rotate clear of the central track.
function washSiding(w: Workshop) {
  w.foot(14.54, 10.6);
  w.box(0, 0.22, 0, 6.36, 0.11, 10.44, ink);
  for (let j = -4; j <= 4; j++) w.plate(0, 0.286, j * 1.08, 5.94, 0.41, iron, true);
  for (const s of sides) {
    w.box(s * 1.72, 0.34, 0, 0.25, 0.16, 10.4, steel);
    for (const t of sides) {
      const x = 6.2 * s,
        z = 3.65 * t;
      w.course(x, 0.17, z, 1.67, 1.53, 2.33, 0.32, enamel);
      w.box(x, 4.26, z, 0.78, 5.25, 1.1, glaze);
      w.beam([x, 5.1, z], [x - 1.6 * s, 6.79, z], 0.36, iron);
      w.box(x, 3.76, z, 0.86, 0.61, 1.14, amber);
    }
    w.box(s * 6.19, 6.9, 0, 1.16, 0.49, 8.2, steel);
    w.course(0, 6.68, s * 3.65, 13.71, 0.98, 1.41, 0.32, jade);
    for (let i = -5; i <= 5; i++) {
      const strip = i % 4 ? blue : flow;
      if (s > 0) w.plate(i, 7.17, 4.37, 0.77, 0.31, strip);
      else rearPanel(w, i, 7.17, -4.37, 0.77, 0.31, strip);
    }
    const x = s * 4.38;
    w.drum(x, 7.75, 0, 0.91, 1.15, solar, 10);
    w.drum(x, 8.39, 0, 0.72, 0.19, brass, 10);
    w.drum(x, 3.87, 0, 0.39, 6.95, iron, 8);
    const brush = w.vertexCount;
    for (let j = 0; j < 6; j++) {
      const y = 0.98 + 0.93 * j;
      w.drum(x, y, 0, 1.34, 0.91, j % 2 ? glaze : blue, 10, 1.67);
      for (let i = 0; i < 5; i++) {
        const a = i * Math.PI * 0.4 + j * 0.26;
        w.box(x + 1.52 * Math.sin(a), y, 1.52 * Math.cos(a), 0.27, 0.92, 0.34, j % 2 ? jade : chalk, a);
      }
    }
    w.markSpinRange(brush, SPIN_PART.RADAR_Y, x, 0);
  }
  w.course(0, 6.91, 0, 12.06, 0.63, 4.86, 0.47, enamel);
  w.vent(0, 7.54, 0, 3.66, 2.83);
  w.plate(0, 7.56, -1.95, 5.91, 0.28, mint, true);
  w.plate(0, 7.56, 1.95, 5.91, 0.28, mint, true);
}

// 08 · Three overhanging boards step down into the bath. Broken highlights
// bob between the lane ropes. The shoe lockers stand at the opposite court.
function highBoard(w: Workshop) {
  w.foot(11.74, 11.86);
  w.course(0, 0.17, 0, 11.44, 0.27, 11.51, 0.48, glaze);
  w.plate(0, 0.46, 1.46, 9.9, 7.1, enamel, true);
  for (let i = -3; i <= 3; i++) w.plate(i * 1.32, 0.48, 1.46, 1.17, 6.68, jade, true);
  const ripples = w.vertexCount;
  for (let i = 0; i < 23; i++)
    w.plate(
      (((i * 7) % 23) - 11) * 0.38,
      0.58,
      (((i * 13) % 23) - 11) * 0.28 + 1.46,
      0.82,
      0.13,
      i % 3 ? blue : glaze,
      true
    );
  w.markSpinRange(ripples, SPIN_PART.BOB_Y, 0, 0);
  for (const s of sides) {
    for (let i = 0; i < 12; i++) w.box(2.12 * s, 0.57, 4.52 - i * 0.55, 0.15, 0.17, 0.52, i % 4 ? porcelain : rose);
    w.beam([1.91 * s, 0.41, -4.71], [0.66 * s, 9.84, -3.17], 0.74, glaze);
    w.beam([1.75 * s, 1.82, -4.53], [s * 3.5, s === 1 ? 4.03 : 6.82, -3.46], 0.45, copper);
  }
  for (let i = 0; i < 3; i++) {
    const y = 4.03 + 2.79 * i,
      x = [3.61, -3.23, 0][i];
    const end = 0.83 + i * 0.93;
    w.box(x / 2, y, -3.47, Math.abs(x) + 2.4, 0.49, 2.41, enamel);
    w.box(x, y + 0.19, (end - 3.64) / 2, 1.75, 0.28, end + 3.64, glaze);
    w.box(x, y + 0.19, end, 1.76, 0.31, 0.45, rose);
    for (const s of sides) {
      for (const z of [-4.43, -2.47, -0.84]) w.box(x + s * 0.82, y + 0.73, z, 0.079, 1.14, 0.079, brass);
      w.box(x + s * 0.82, y + 1.29, -2.63, 0.11, 0.1, 3.77, brass);
    }
    for (let j = 0; j <= i; j++) w.plate(x + (j - i / 2) * 0.39, y + 0.34, end - 0.54, 0.17, 0.51, enamel, true);
  }
  for (const s of sides) w.box(s * 0.41, 5.48, -4.93, 0.1, 10.09, 0.12, steel);
  for (const s of sides)
    for (const y of [4.03, 6.82, 9.61]) w.beam([s * 0.41, y, -4.93], [s * 0.41, y, -4.17], 0.1, steel);
  for (let j = 0; j < 19; j++) w.box(0, 0.94 + j * 0.49, -4.93, 0.93, 0.11, 0.12, steel);
}

// 09 · A single black coat among the empty overalls. Each garment pivots at
// its own hook. Paper tags hang from the rail and scatter under the reader.
function cloakroom(w: Workshop) {
  w.foot(15.8, 8.32);
  for (const s of sides) {
    w.course(6.81 * s, 0.17, 0, 1.71, 6.86, 5.92, 0.42, solar);
    w.course(6.81 * s, 7.03, 0, 1.95, 1.13, 6.14, 0.43, copper);
    for (let i = 0; i < 6; i++) w.plate(6.81 * s, 1.14 + i * 0.84, 2.99, 0.81, 0.37, i === 2 ? ticker : steel);
    w.box(0, 7.61, 2.05 * s, 12.74, 0.63, 0.57, iron);
    w.box(0, 7.91, 2.05 * s, 12.62, 0.11, 0.66, mint);
  }
  w.course(0, 7.12, 0, 3.89, 1.25, 5.41, 0.31, enamel);
  w.vent(0, 8.37, 0, 2.7, 3.68);
  w.plate(0, 7.61, 2.72, 2.51, 0.47, ink);
  w.plate(0, 7.64, 2.74, 1.94, 0.16, flow);
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.68,
      y = i % 2 ? 6.2 : 6.62;
    const cloth = i === 0 ? ink : i % 2 ? jade : glaze;
    const garment = w.vertexCount;
    w.box(x, (y + 7.24) / 2, 2.05, 0.12, 7.24 - y, 0.12, brass);
    w.box(x, y - 0.89, 2.05, 0.91, 1.81, 0.72, cloth);
    w.box(x, y - 1.55, 2.05, 0.96, 0.19, 0.75, i === 0 ? seal : enamel);
    for (const s of sides) {
      w.beam([x, y, 2.05], [x + 0.64 * s, y - 0.33, 2.05], 0.17, brass);
      w.beam([x + 0.56 * s, y - 0.36, 2.06], [x + (i === 0 ? 0.15 : 0.64) * s, y - 1.87, 2.58], 0.29, cloth);
      w.box(x + 0.26 * s, y - 2.46, 2.05, 0.44, 1.43, 0.54, cloth);
      w.box(x + 0.26 * s, y - 3.28, 2.21, 0.46, 0.44, 0.86, iron);
    }
    if (i === 0) {
      w.box(x, y - 2.29, 2.06, 1.18, 1.34, 0.76, ink);
      w.box(x, y - 1.99, 2.63, 0.24, 0.4, 0.13, rose);
    }
    w.plate(x + 0.12, y - 0.52, 2.42, 0.27, 0.52, chalk);
    w.markSpinRange(garment, SPIN_PART.PENDULUM, x, 7.24);
    w.box(x, 1.08, -2.08, 1.39, 1.64, 1.9, jade);
    for (let j = 0; j < 4; j++) w.plate(x, 0.52 + 0.37 * j, -1.112, 1.16, 0.17, ink);
    w.box(x, 1.92, -2.08, 1.48, 0.14, 1.99, brass);
    w.plate(x, 2.01, -2.08, 1.23, 1.73, porcelain, true);
  }
  for (let i = 0; i < 17; i++)
    w.box((((i * 7) % 17) - 8) * 0.48, 0.198, (((i * 11) % 17) - 8) * 0.21 + 1.34, 0.35, 0.025, 0.61, chalk, i * 2.18);
}

// Bottles, laundry and wet lockers recur on both sides of the harbor.
function corkRack(w: Workshop) {
  w.foot(6.74, 2.7);
  w.course(0, 0.17, 0, 6.42, 0.89, 2.47, 0.24, enamel);
  w.box(0, 1.13, 0, 6.73, 0.15, 2.65, glaze);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 1.49,
      h = [1.21, 1.84, 1.45, 2.2][i],
      hue = [blue, rose, mint, violet][i];
    w.drum(x, 1.21 + h / 2, 0, 0.58, h, jade, 8);
    w.drum(x, 1.21 + h, 0, 0.23, 0.51, hue, 8, 0.58);
    w.drum(x, 1.69 + h, 0, 0.24, 0.45, glass, 8);
    w.drum(x, 1.31 + h * 0.35, 0, 0.61, 0.41, glaze, 8);
    const cork = w.vertexCount;
    w.drum(x, 1.99 + h, 0, 0.34, 0.31, brass, 6);
    w.markSpinRange(cork, SPIN_PART.BOB_Y, 0, 0);
    for (let j = 0; j <= i; j++) w.plate(x + (j - i / 2) * 0.26, 0.71, 1.25, 0.19, 0.29, hue);
  }
}

function lockers(w: Workshop) {
  w.foot(6.94, 2.44);
  w.course(0, 0.17, -0.36, 6.78, 4.72, 1.67, 0.16, ink);
  for (let i = 0; i < 8; i++) {
    const x = ((i % 4) - 1.5) * 1.63,
      y = i < 4 ? 1.37 : 3.68;
    w.box(x, y, 0.52, 1.57, 2.24, 0.18, i === 1 || i === 6 ? enamel : i % 3 ? jade : steel);
    for (const side of sides) w.plate(x, y + side * 0.86, 0.62, 1.04, 0.096, iron);
    if (i === 1 || i === 6) digits(w, i === 1 ? '28' : '82', x, y + 0.09, 0.63, 0.85, light);
    else w.plate(x, y + 0.27, 0.63, 0.68, 0.29, glaze);
    disc(w, x + 0.49, y - 0.52, 0.68, 0.13, 0.17, i % 2 ? brass : glaze, 8);
  }
  w.box(0, 4.98, -0.28, 6.96, 0.18, 1.91, glaze);
}

function laundryScreen(w: Workshop) {
  for (const s of sides) {
    w.drum(3.1 * s, 0.27, 0, 0.31, 0.72, iron, 6, 0.39);
    w.box(3.1 * s, 2.31, 0, 0.14, 4.17, 0.14, copper);
    w.box(3.1 * s, 4.38, 0, 0.32, 0.35, 0.27, light);
  }
  w.box(0, 4, 0, 6.41, 0.084, 0.072, steel);
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.85,
      h = i === 0 ? 2.87 : 2.24;
    const curtain = w.vertexCount;
    w.box(x, 4 - h / 2, 0, 1.74, h, 0.07, i === 0 ? jade : glaze);
    w.plate(x, 4.19 - h, 0.04, 1.73, 0.12, enamel);
    w.addTriangle(
      [x - 0.84, 4, 0.05],
      [x - 0.4, 4 - h, 0.25],
      [x + 0.21, 4 - h, 0.05],
      null,
      null,
      null,
      i === 0 ? blue : porcelain
    );
    w.markSpinRange(curtain, SPIN_PART.PENDULUM, x, 4);
  }
}

// Repeated curb pieces share a small triangle budget with the street paint.
function ribCrate(w: Workshop) {
  w.box(0, 0.22, 0, 2.63, 0.53, 1.52, solar);
  for (let j = -2; j <= 2; j++) w.box(j * 0.46, 0.82, 0, 0.17, 0.88, 1.27, j === 0 ? mint : glaze, 0, 0.18);
  w.box(0, 0.47, 0, 2.74, 0.14, 1.62, brass);
}

function mirrorPost(w: Workshop) {
  w.box(0, 0.77, 0, 0.18, 1.65, 0.18, iron);
  w.box(0, 1.51, 0, 1.04, 0.7, 0.26, glaze, 0, Math.PI / 4);
  disc(w, 0, 1.51, 0.18, 0.31, 0.16, enamel, 8);
  disc(w, 0, 1.51, 0.29, 0.18, 0.09, flow, 8);
}

function handle(w: Workshop) {
  w.box(0, 0.18, 0, 1.63, 0.44, 0.76, iron);
  for (const s of sides) {
    w.beam([s * 0.34, 0.32, 0], [s * 0.64, 1.34, 0], 0.12, steel);
    w.box(0.64 * s, 1.36, 0, 0.43, 0.16, 0.23, s < 0 ? seal : chalk);
    w.plate(0.51 * s, 0.22, 0.39, 0.32, 0.17, amber);
  }
}

function towelCart(w: Workshop) {
  for (const s of sides) w.box(s * 0.71, 0.14, 0, 0.29, 0.32, 1.05, ink);
  w.box(0, 0.56, 0, 2.18, 0.64, 1.27, jade);
  w.box(0, 0.88, 0, 2.27, 0.12, 1.35, brass);
  for (let j = -1; j <= 1; j++) w.box(j * 0.66, 1.06, 0, 0.58, 0.37, 1.13, j === 0 ? glaze : porcelain);
  w.box(-1.02, 1.15, 0, 0.12, 0.61, 1.34, steel);
}

function streetCase(w: Workshop) {
  w.box(0, 0.2, 0, 1.47, 0.49, 1.13, enamel);
  w.box(0, 0.49, 0, 1.55, 0.12, 1.21, glaze);
  for (const s of sides) w.box(s * 0.46, 0.26, 0, 0.13, 0.66, 1.23, brass);
  w.plate(0, 0.563, 0, 0.58, 0.29, seal, true);
  w.plate(0, 0.2, 0.58, 0.42, 0.21, flow);
}

// A dead tube cuts one letter out of the hotel sign. On the far side of
// the missing streets the same kind of vertical sign ends at HIGH.
function verticalSign(w: Workshop, letters: string) {
  const strokes: Record<string, number[][]> = {
    V: [
      [0, 2, 1, 0],
      [1, 0, 2, 2],
    ],
    A: [
      [0, 0, 1, 2],
      [1, 2, 2, 0],
      [0.4, 0.83, 1.6, 0.83],
    ],
    C: [
      [2, 2, 0, 2],
      [0, 2, 0, 0],
      [0, 0, 2, 0],
    ],
    N: [
      [0, 0, 0, 2],
      [0, 2, 2, 0],
      [2, 0, 2, 2],
    ],
    Y: [
      [0, 2, 1, 1],
      [1, 1, 2, 2],
      [1, 1, 1, 0],
    ],
    H: [
      [0, 0, 0, 2],
      [2, 0, 2, 2],
      [0, 1, 2, 1],
    ],
    I: [
      [1, 0, 1, 2],
      [0, 0, 2, 0],
      [0, 2, 2, 2],
    ],
    G: [
      [2, 2, 0, 2],
      [0, 2, 0, 0],
      [0, 0, 2, 0],
      [2, 0, 2, 1],
      [2, 1, 1.1, 1],
    ],
  };
  const height = letters.length * 1.65;
  w.foot(3.58, 2.7);
  w.course(0, 0.17, 0, 2.8, 1.51, 2.08, 0.33, solar);
  w.course(0, 1.68, 0, 2.27, height + 0.31, 1, 0.21, ink);
  for (const side of sides) w.box(side * 1.14, height / 2 + 1.78, 0, 0.14, height + 0.28, 0.36, jade);
  for (let i = 0; i < letters.length; i++) {
    const y = 1.99 + (letters.length - 1 - i) * 1.65;
    const hue = i === 2 ? flicker : letters === 'HIGH' ? chalk : rose;
    for (const [x1, y1, x2, y2] of strokes[letters[i]]) {
      w.beam([(x1 - 1) * 0.51, y + y1 * 0.59, 0.61], [(x2 - 1) * 0.51, y + y2 * 0.59, 0.61], 0.16, hue);
    }
    rearPanel(w, 0, y + 0.57, -0.51, 1.66, 1.28, i % 2 ? solar : jade);
  }
}

function nightLamp(w: Workshop) {
  w.box(0, 0.64, 0, 0.15, 1.39, 0.15, enamel);
  w.drum(0, 1.44, 0, 0.31, 0.46, rose, 6, 0.21);
  w.drum(0, 1.72, 0, 0.21, 0.17, brass, 6, 0.42);
  w.drum(0, 0.15, 0, 0.19, 0.39, steel, 6, 0.36);
}

function contactBox(w: Workshop) {
  w.box(0, 0.35, 0, 1.35, 0.81, 0.87, iron);
  w.box(0, 0.78, 0, 1.41, 0.11, 0.96, glaze);
  w.plate(0, 0.84, 0, 1.12, 0.74, ink, true);
  for (let i = -1; i <= 1; i++) {
    w.plate(i * 0.34, 0.86, 0, 0.23, 0.56, i === 0 ? flow : blue, true);
    w.plate(i * 0.37, 0.39, 0.45, 0.16, 0.28, i === 0 ? amber : brass);
  }
}

function tideEye(w: Workshop) {
  w.drum(0, 0.16, 0, 0.68, 0.51, solar, 8, 0.53);
  w.drum(0, 0.46, 0, 0.62, 0.13, seal, 8);
  w.box(0, 0.85, 0, 0.16, 0.66, 0.16, iron);
  w.box(0, 1.26, 0, 0.54, 0.54, 0.28, chalk, 0, Math.PI / 4);
  w.box(0, 1.26, 0.18, 0.29, 0.29, 0.09, enamel, 0, Math.PI / 4);
  w.markSpinRange(0, SPIN_PART.BOB_Y, 0, 0);
}

function linenStack(w: Workshop) {
  w.box(0, 0.14, 0, 1.72, 0.32, 1.21, iron);
  for (let j = 0; j < 4; j++) w.box(0, 0.4 + 0.21 * j, 0, 1.42, 0.2, 1.09, j === 1 ? jade : glaze, j * 0.075);
  w.box(0, 0.61, 0, 0.27, 1.07, 1.42, brass);
  w.plate(0, 0.71, 0.72, 0.18, 0.41, porcelain);
}

function paintLine(w: Workshop, x: number, z: number, x2: number, z2: number, width: number, m: Paint) {
  const k = (width * 0.5) / Math.hypot(x2 - x, z2 - z),
    dx = (z2 - z) * k,
    dz = (x - x2) * k;
  w.addQuad([x - dx, 0.046, z - dz], [x2 - dx, 0.046, z2 - dz], [x2 + dx, 0.046, z2 + dz], [x + dx, 0.046, z + dz], m);
}

function quadrant(w: Workshop, tile: Paint) {
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) w.plate(i * 1.08, 0.04, j * 1.08, 1, 1, (i + j) % 2 ? tile : solar, true);
  for (const s of sides) w.plate(0, 0.042, s * 1.74, 3.23, 0.14, tile, true);
}

function wings(w: Workshop) {
  w.plate(0, 0.048, 0.06, 0.48, 1.21, seal, true);
  for (const s of sides)
    for (let j = 0; j < 3; j++)
      paintLine(w, s * 0.39, 0.68 - j * 0.47, s * (1.21 + j * 0.47), 0.26 - j * 0.62, 0.29, j === 2 ? blue : chalk);
}

function pinkSteps(w: Workshop) {
  for (let i = -1; i <= 1; i++) {
    w.plate(0, 0.04, 0.8 * i, 2.28, 0.36, i === 0 ? rose : glaze, true);
    for (const s of sides) w.plate(s * 1.36, 0.04, 0.8 * i, 0.23, 0.36, rose, true);
  }
}

function punchedTicket(w: Workshop) {
  w.plate(0, 0.039, 0, 1.71, 2.83, porcelain, true);
  for (const s of sides) {
    for (let i = -2; i <= 2; i++) w.plate(0.65 * s, 0.051, i * 0.51, 0.23, 0.24, ink, true);
    w.plate(s * 0.2, 0.052, 0, 0.2, 1.37, s < 0 ? solar : rose, true);
  }
}

function brokenCircle(w: Workshop) {
  for (let i = 0; i < 12; i++) {
    if (i === 2 || i === 3 || i === 9) continue;
    const a = (i * Math.PI) / 6,
      b = a + Math.PI / 6;
    paintLine(
      w,
      1.23 * Math.sin(a),
      1.23 * Math.cos(a),
      1.23 * Math.sin(b),
      1.23 * Math.cos(b),
      0.29,
      i === 8 ? seal : chalk
    );
  }
}

function branch(w: Workshop, hue: Paint, notches: number) {
  for (const s of sides) paintLine(w, 0, 1.12, 1.18 * s, -0.17, 0.28, hue);
  for (let j = 0; j < notches; j++) w.plate((j - (notches - 1) / 2) * 0.48, 0.047, -0.63, 0.27, 0.75, hue, true);
}

function doorReflection(w: Workshop) {
  for (const s of sides) {
    w.plate(1.31 * s, 0.036, 0, 0.19, 3.72, glaze, true);
    w.plate(0.59 * s, 0.036, -0.39, 0.84, 2.05, glass, true);
    w.plate(0.22 * s, 0.042, 0.58, 0.14, 0.31, amber, true);
    w.plate(0, 0.036, 1.69 * s, 2.39, 0.27, jade, true);
  }
}

function wetShoes(w: Workshop) {
  for (let j = 0; j < 4; j++) {
    const x = j % 2 ? 0.32 : -0.32,
      z = (j - 1.5) * 1.07;
    w.plate(x, 0.041, z - 0.26, 0.32, 0.26, glaze, true);
    w.plate(x, 0.041, z + 0.16, 0.41, 0.42, j % 2 ? glaze : blue, true);
    w.plate(x, 0.041, z + 0.41, 0.31, 0.08, glaze, true);
  }
}

function tags(w: Workshop) {
  for (let i = 0; i < 4; i++) {
    const x = [-0.36, 0.56, -0.94, 0.19][i],
      z = (i - 1.5) * 0.76;
    w.plate(x, 0.04, z, 0.51, 0.67, i === 3 ? seal : porcelain, true);
    w.plate(x, 0.052, z + 0.19, 0.14, 0.13, ink, true);
    w.plate(x, 0.052, z - 0.12, 0.36, 0.09, solar, true);
  }
}

export const glassboneChapterWorks: Record<string, (w: Workshop) => void> = {
  saintOrra,
  templeMirror,
  bidHall,
  ghostRailway,
  switchboard,
  photoShop,
  washSiding,
  highBoard,
  cloakroom,
  corkRack,
  lockers,
  laundryScreen,
  vacancy: (w) => verticalSign(w, 'VACANCY'),
  highStreet: (w) => verticalSign(w, 'HIGH'),
  nightLamp,
  contactBox,
  tideEye,
  linenStack,
  ribCrate,
  mirrorPost,
  handle,
  towelCart,
  streetCase,
  chair: (w) => seat(w, 0, -0.02, 0, jade),
  wings,
  pinkSteps,
  punchedTicket,
  brokenCircle,
  doorReflection,
  wetShoes,
  tags,
  blueTiles: (w) => quadrant(w, blue),
  whiteTiles: (w) => quadrant(w, chalk),
  ochreTiles: (w) => quadrant(w, brass),
  greenTiles: (w) => quadrant(w, jade),
  violetLine: (w) => branch(w, violet, 1),
  goldLine: (w) => branch(w, amber, 2),
  silverLine: (w) => branch(w, chalk, 3),
  threshold: (w) => {
    for (const s of sides) {
      w.plate(s * 0.27, 0.04, 0, 0.22, 3.47, seal, true);
      w.plate(s * 0.61, 0.04, 1.04, 0.42, 0.31, seal, true);
    }
  },
};
