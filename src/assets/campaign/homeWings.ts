import { BLINK_MODE, SPIN_PART } from '../../engine/meshBuilder.js';
import {
  Workshop,
  install,
  paint,
  amber,
  beacon,
  blue,
  brass,
  cedar,
  copper,
  glass,
  ink,
  iron,
  leaf,
  light,
  lime,
  mint,
  moss,
  porcelain,
  solar,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { ModelMap } from '../models.js';

const heat = paint([1, 0.27, 0.043], 1.28),
  violet = paint([0.78, 0.28, 1], 1.16),
  sap = paint([0.46, 0.95, 0.25], 0.94);
const pulse = (p: Paint) => ({ ...p, blinkMode: BLINK_MODE.PIPELINE_PULSE });
const sides = [-1, 1];
function kiln(w: Workshop) {
  w.foot(6.95, 4.46);
  for (const s of sides) {
    const x = s * 1.76;
    w.drum(x, 2.04, 0, 1.49, 3.81, iron, 10, 1.62);
    w.drum(x, 4.51, 0, 0.98, 1.27, copper, 10, 1.47);
    w.drum(x, 6.18, 0, 0.79, 2.72, steel);
    for (const y of [1, 3.76, 5.22, 7.41]) w.drum(x, y, 0, y > 5 ? 0.95 : 1.64, 0.28, heat, 10);
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.59;
      w.box(x + 1.49 * Math.sin(a), 2.48, 1.49 * Math.cos(a), 0.3, 1.87, 0.13, pulse(amber), a);
    }
    w.beam([x, 5.63, 0], [x * 1.7, 5.63, 0], 0.43, brass);
    w.beam([x * 1.7, 5.63, 0], [x * 1.7, 0.31, 0], 0.43, brass);
  }
  w.box(0, 1.56, 1.59, 6.57, 0.18, 0.65, steel);
  w.mast(0, 4.27, -0.53, 4.49);
}
function pressing(w: Workshop) {
  w.foot(6.4, 4.32);
  for (let i = 0; i < 4; i++) {
    const y = 0.17 + i * 1.79;
    w.course(0, y, 0, 5.94, 1.56, 3.93, 0.29, i % 2 ? solar : ink);
    w.course(0, y + 1.56, 0, 6.33, 0.23, 4.41, 0.31, i === 2 ? violet : steel);
    for (let j = -2; j <= 2; j++) {
      w.plate(j * 1.07, y + 0.79, 1.99, 0.83, 1.02, (j + i) % 3 === 0 ? light : glass);
      w.box(j * 1.07, y + 0.38, 2.09, 0.91, 0.09, 0.33, steel);
    }
  }
  w.cells(-1, 7.35, 0, 3.11, 2.84, 6);
  w.mast(2.22, 7.35, -1.1, 2.36, mint);
  w.box(-2.51, 4, 2.54, 1.43, 6.61, 0.43, blue);
  for (let i = 0; i < 6; i++) w.box(-2.52, 1.46 + i, 2.84, 0.78, 0.63, 0.21, i % 2 ? mint : violet, i * 0.11);
  const start = w.vertexCount;
  w.box(1.42, 7.83, 0, 2.15, 0.13, 0.25, violet);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 1.42, 0);
}
function garden(w: Workshop) {
  for (let i = -2; i <= 2; i++) {
    const x = i * 1.45,
      z = (i % 2) * 1.04,
      h = 6.33 - Math.abs(i) * 1.11;
    w.drum(x, h * 0.34, z, 0.49, h * 0.77, moss, 7, 1.14);
    for (const s of sides) {
      w.beam([x, h * 0.38, z], [x + s * 0.94, h * 0.89, z + s * 0.54], 0.33, leaf);
      w.beam([x + s * 0.94, h * 0.89, z + s * 0.54], [x + s * 0.38, h + 0.43, z + s * 0.29], 0.21, lime);
    }
    w.drum(x, h - 0.63, z, 0.94, 1.03, pulse(mint), 8, 0.34);
    w.drum(x, h + 0.14, z, 0.21, 0.62, sap, 8, 0.94);
    w.drum(x, h + 0.83, z, 0.084, 1.11, leaf, 5, 0.29);
  }
  for (let j = 0; j < 9; j++) {
    const x = (j - 4) * 0.81;
    w.drum(x, 0.45, 1.36, 0.58, 1.22, leaf, 6, 0.75);
    w.drum(x, 1.36, 1.36, 0.22, 0.83, j % 3 ? sap : mint, 6, 0.61);
  }
}
function belvedere(w: Workshop) {
  w.foot(6.3, 4.6);
  for (const s of sides) {
    w.drum(2.11 * s, 2.4, 0, 0.61, 4.62, porcelain, 12, 1.03);
    for (const y of [0.6, 3.72, 4.51]) w.drum(2.11 * s, y, 0, 0.98, 0.19, brass, 12);
    w.planter(2.38 * s, 0, 1.47, 1.27, 1.27);
  }
  w.course(0, 4.67, 0, 6.9, 0.27, 4.61, 0.91, light);
  w.course(0, 4.94, 0, 6.79, 0.31, 4.46, 0.89, brass);
  w.drum(0, 5.88, 0, 0.41, 1.56, porcelain, 10, 0.71);
  const start = w.vertexCount;
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    w.box(1.65 * Math.sin(a), 6.59, 1.65 * Math.cos(a), 0.82, 0.15, 2.48, i % 2 ? solar : blue, a, 0, -0.22);
    w.box(2.79 * Math.sin(a), 6.95, 2.79 * Math.cos(a), 0.88, 0.13, 0.14, amber, a);
  }
  w.drum(0, 6.64, 0, 0.16, 1.93, brass, 7, 0.74);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}
function wagon(w: Workshop) {
  w.course(0, 0.63, 0, 7.06, 1.09, 3.76, 0.48, iron);
  for (let i = -2; i <= 2; i++) {
    w.addCylinder(i * 1.33, 0.69, 1.83, 0.65, 0.65, 0.49, 10, { ...ink, axis: 'z' });
    w.addCylinder(i * 1.33, 0.69, 2.13, 0.33, 0.33, 0.13, 8, { ...brass, axis: 'z' });
    w.box(i * 1.21, 1.77, 1.9, 0.68, 0.14, 0.14, i % 2 ? amber : light);
  }
  for (const i of [-1, 1]) {
    w.course(i * 1.72, 1.85, 0, 3.28, 2.23, 3.51, 0.31, i === 1 ? cedar : copper);
    w.box(i * 1.72, 3.24, 1.79, 2.32, 0.86, 0.13, glass);
    w.box(i * 1.72, 3.47, 1.89, 1.98, 0.145, 0.19, amber);
    w.mast(i * 2.94, 4.14, -1.46, 1.95, beacon);
  }
  w.course(0, 4.08, 0, 7.18, 0.35, 3.97, 0.28, brass);
  w.cells(1.63, 4.48, 0, 2.78, 2.24);
  for (let i = 0; i < 3; i++) w.drum(-1.82, 4.79 + i * 0.52, 0, 1.07, 0.46, ink, 12);
  w.box(-1.8, 6.13, 0.11, 2.28, 0.12, 0.52, copper);
}
function court(w: Workshop, mat: Paint, signal: Paint) {
  // Lane rails and radial inlay lit all the way from the kiosk to the arrival bay.
  for (const s of sides) {
    w.box(s * 4.61, 0.038, 4.93, 0.61, 0.084, 12.65, mat);
    w.box(s * 4.21, 0.082, 4.91, 0.1, 0.09, 12.67, pulse(signal));
    for (let i = 0; i < 7; i++) w.box(s * 4.64, 0.127, i * 1.7, 0.46, 0.095, 0.26, signal);
    for (let i = 0; i < 3; i++) {
      w.box(s * 6.3, 0.062, 2.41 + i * 2.21, 2.31, 0.13, 1.92, mat);
      w.box(s * 6.3, 0.151, 2.41 + i * 2.21, 1.86, 0.07, 1.51, ink);
      for (let j = -1; j <= 1; j++)
        w.box(s * 6.3, 0.202, 2.41 + i * 2.21 + j * 0.4, 1.54, 0.04, 0.11, j === 0 ? signal : steel);
    }
  }
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    w.box(Math.sin(a) * 3.36, 0.064, 9 + Math.cos(a) * 3.36, 0.77, 0.11, 0.28, i % 3 ? mat : signal, a);
  }
}
export function installHomeWings(result: ModelMap) {
  for (const [id, design, mat, signal] of [
    ['ironbloom', kiln, iron, heat],
    ['glassbone', pressing, solar, mint],
    ['chitin', garden, leaf, sap],
    ['aurelia', belvedere, brass, light],
    ['rustborn', wagon, cedar, amber],
  ] as const) {
    install(result, 'campaign_wing_' + id, design);
    install(result, 'campaign_court_' + id, (w) => court(w, mat, signal));
  }
}
