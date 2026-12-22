import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  beacon,
  blue,
  brass,
  concrete,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
  type Workshop,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const red = paint([0.82, 0.124, 0.039], 0, 0, 0.32);
const brick = paint([0.39, 0.118, 0.062]);
const yellow = paint([1, 0.609, 0.084], 0.055);
const chalk = paint([0.94, 0.933, 0.84], 0.09);
const quench = paint([0.09, 0.57, 0.87], 0.26);
const enamel = paint([0.066, 0.266, 0.457]);
const rose = paint([1, 0.354, 0.464], 0.42);
const heat = paint([1, 0.165, 0.018], 1.26);
const hotLine = { ...paint([1, 0.65, 0.128], 1.24), blinkMode: BLINK_MODE.PIPELINE_PULSE };
const pilot = { ...mint, blinkMode: BLINK_MODE.VALVE_INDICATOR };
const chaser = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };

function wheel(w: Workshop, x: number, y: number, z: number, r: number, depth: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, depth, n, { ...m, axis: 'z' });
}

// A porcelain instrument in a lathed brass bezel. The same tooling makes
// the dials on the bridge, in the delta and up on the clock.
function dial(w: Workshop, x: number, y: number, z: number, r: number, clock = false) {
  wheel(w, x, y, z, r, 0.36, brass, 24);
  wheel(w, x, y, z + 0.18, r * 0.88, 0.07, porcelain, 24);
  for (let i = 0; i < 12; i++) {
    const a = clock ? (i * Math.PI) / 6 : (i - 5.5) * 0.31;
    w.box(
      x + r * 0.72 * Math.sin(a),
      y + r * 0.72 * Math.cos(a),
      z + 0.23,
      r * 0.067,
      r * (i % 3 ? 0.14 : 0.25),
      0.039,
      !clock && i > 8 ? red : ink,
      0,
      -a
    );
  }
  const hand = (a: number, length: number, m: Paint, d: number) => {
    w.beam([x, y, z + d], [x + r * length * Math.sin(a), y + r * length * Math.cos(a), z + d], 0.086 * r, m);
  };
  if (clock) {
    hand(1.0167 * Math.PI, 0.48, ink, 0.31);
    hand(0.2 * Math.PI, 0.72, red, 0.42);
  } else {
    const needle = w.vertexCount;
    hand(0.42, 0.74, red, 0.32);
    w.markSpinRange(needle, SPIN_PART.PENDULUM, x, y);
  }
  wheel(w, x, y, z + 0.39, r * 0.105, 0.38, iron, 8);
}

function stripes(w: Workshop, x: number, y: number, z: number, count: number) {
  w.box(x, y, z, count * 0.61, 0.58, 0.14, ink);
  for (let i = 0; i < count; i++)
    w.box(x + (i - (count - 1) / 2) * 0.61, y, z + 0.08, 0.27, 0.52, 0.055, yellow, 0, -0.37);
}

// 01. A counterweight swings through the open brick belfry below the clock.
// The two hammers flank a bell large enough to hear from the bus wash.
function sixPast(w: Workshop) {
  w.foot(8.7, 6.1);
  w.course(0, 0.17, 0, 7.96, 1.58, 5.57, 0.61, brick);
  w.course(0, 1.75, 0, 8.26, 0.26, 5.78, 0.48, concrete);
  w.box(0, 4.46, -1.56, 5.82, 4.94, 1.48, ink);
  for (const s of sides) {
    const x = s * 2.77;
    w.course(x, 2, 0, 1.46, 5.04, 4.52, 0.31, brick);
    w.box(x, 4.49, 2.31, 0.89, 4.84, 0.29, iron);
    w.plate(x, 4.44, 2.47, 0.23, 3.88, amber);
    for (const y of [2.36, 6.49]) w.box(x, y, 2.42, 1.12, 0.42, 0.48, copper);
    w.beam([x, 4.72, 0], [s * 1.15, 6.98, 0], 0.29, brass);
  }
  const pendulum = w.vertexCount;
  w.box(0, 5.03, 0.8, 0.16, 3.84, 0.18, brass);
  wheel(w, 0, 3.44, 0.8, 0.95, 0.38, copper, 16);
  wheel(w, 0, 3.44, 1.01, 0.68, 0.16, light);
  w.markSpinRange(pendulum, SPIN_PART.PENDULUM, 0, 6.91);
  w.course(0, 6.88, 0, 7.21, 4.86, 4.83, 0.72, iron);
  for (const y of [6.87, 11.66]) w.course(0, y, 0, 7.77, 0.37, 5.32, 0.77, red);
  for (const s of sides) {
    for (let j = 0; j < 5; j++) w.box(s * 2.88, 7.91 + j * 0.74, 2.4, 0.38, 0.32, 0.24, j === 2 ? chaser : steel);
    w.box(s * 2.54, 13.12, 0, 0.39, 2.49, 0.54, iron);
    w.beam([s * 2.58, 12.18, 0], [s * 1.55, 13.22, 0], 0.19, copper);
    w.box(s * 1.55, 13.22, 0, 0.52, 0.46, 0.61, steel);
  }
  dial(w, 0, 9.33, 2.59, 2.49, true);
  w.box(0, 14.27, 0, 5.72, 0.32, 0.63, iron);
  w.drum(0, 13.41, 0, 0.61, 1.65, brass, 12, 1.08);
  w.drum(0, 12.59, 0, 1.07, 0.29, brass, 12, 1.33);
  w.drum(0, 12.36, 0, 0.29, 0.28, ink);
  stripes(w, 0, 1.07, 2.79, 8);
}

// 02. A ladle hangs from two yellow uprights over a split ring mould.
// Only the turntable moves. The stationary feed marks the seam.
function splitPattern(w: Workshop) {
  w.foot(10.72, 8.63);
  for (const s of sides) {
    w.course(s * 4.37, 0.17, -1.29, 1.77, 1.06, 4.97, 0.36, iron);
    for (const t of sides) w.beam([s * 4.37, 1.2, -1.29 + t * 1.99], [s * 4.37, 7.68, -1.29 + t * 0.41], 0.47, yellow);
    w.box(s * 4.37, 4.73, -1.29, 0.63, 0.49, 2.63, steel);
    w.box(s * 4.36, 7.91, -1.29, 1.47, 0.79, 1.91, red);
    w.box(s * 2.2, 5.94, -1.29, 0.14, 2.99, 0.14, ink);
    w.box(s * 1.98, 4.81, -1.29, 0.81, 0.47, 0.55, steel);
    w.vent(s * 4.36, 1.23, 0.28, 1.15, 1.35);
  }
  w.box(0, 7.71, -1.29, 9.07, 0.74, 1.21, iron);
  stripes(w, 0, 7.69, -0.65, 11);
  w.addCylinder(0, 4.96, -1.29, 1.94, 1.22, 2.36, 12, { ...brick, rot: [0.28, 0, 0] });
  w.addCylinder(0, 6.07, -0.97, 2.13, 2.13, 0.29, 12, { ...steel, rot: [0.28, 0, 0] });
  w.addCylinder(0, 6.19, -0.92, 1.84, 1.84, 0.11, 12, { ...heat, rot: [0.28, 0, 0] });
  w.box(0, 5.38, 0.98, 0.76, 0.35, 0.86, iron, 0, 0, 0.28);
  w.box(0, 5.55, 1.01, 0.53, 0.25, 0.87, hotLine, 0, 0, 0.28);
  w.box(0, 3.37, 1.42, 0.43, 4.22, 0.39, heat);
  w.box(0, 3.37, 1.61, 0.18, 4.21, 0.08, hotLine);
  w.drum(0, 0.6, 0.48, 3.62, 0.86, ink, 20);
  const mold = w.vertexCount;
  w.drum(0, 1.06, 0.48, 3.33, 0.28, steel, 20);
  w.drum(0, 1.21, 0.48, 2.93, 0.08, heat, 20);
  w.drum(0, 1.28, 0.48, 1.96, 0.17, iron, 20);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8;
    w.box(3.27 * Math.sin(a), 1.27, 0.48 + 3.27 * Math.cos(a), 0.47, 0.41, 0.49, i % 4 ? copper : yellow, a);
  }
  for (const s of sides) w.box(s * 2.44, 1.32, 0.48, 1.52, 0.14, 0.19, ink);
  w.markSpinRange(mold, SPIN_PART.RADAR_Y, 0, 0.48);
  w.box(0, 1.39, 1.94, 0.64, 0.28, 1.33, hotLine);
}

// 03. Tack's upright piano and its chains swing as one below Bast's dial.
function pianoScale(w: Workshop) {
  w.foot(9.7, 5.66);
  w.course(0, 0.17, 0, 8.47, 0.23, 4.76, 0.55, ink);
  w.plate(0, 0.41, 0, 6.3, 3.88, glass, true);
  for (const s of sides) {
    w.box(s * 3.91, 3.43, -0.56, 0.73, 6.51, 1.58, brick);
    w.beam([s * 4.18, 0.22, 2.38], [s * 3.91, 4.27, 0], 0.42, steel);
    w.beam([s * 3.91, 4.91, -0.53], [s * 2.61, 6.45, -0.53], 0.26, yellow);
    wheel(w, s * 2.14, 6.46, 0, 0.57, 0.53, iron);
    wheel(w, s * 2.14, 6.46, 0.29, 0.28, 0.17, brass);
    w.box(s * 1.59, 0.36, 2.34, 1.76, 0.36, 0.81, steel, 0, 0, -0.16);
    w.box(s * 1.59, 0.57, 2.36, 1.57, 0.09, 0.67, yellow, 0, 0, -0.16);
  }
  w.box(0, 6.52, -0.79, 9.35, 0.92, 1.59, iron);
  w.box(0, 7.27, -0.66, 1.42, 1.47, 0.85, red);
  dial(w, 0, 7.76, 0.05, 1.65);
  const hung = w.vertexCount;
  for (const s of sides) {
    w.box(s * 2.14, 5.34, 0.05, 0.111, 2.37, 0.111, steel);
    for (let i = 0; i < 6; i++) w.box(s * 2.14, 4.39 + i * 0.31, 0.05, 0.16, 0.15, 0.16, brass);
    w.box(s * 2.12, 2.94, 0.49, 0.24, 2.56, 1.96, brick);
    w.box(s * 2.12, 1.74, 0.54, 0.42, 0.38, 2.29, iron);
    w.box(s * 0.32, 1.77, 0.88, 0.21, 0.12, 0.71, brass);
  }
  w.box(0, 2.94, -0.09, 4.23, 2.48, 1.14, red);
  w.box(0, 4.21, 0, 4.67, 0.19, 1.39, brick);
  w.plate(0, 3.48, 0.493, 3.62, 0.66, brick);
  w.plate(0, 3.49, 0.505, 1.56, 0.14, brass);
  w.box(0, 2.73, 0.94, 4.03, 0.25, 1.06, ink);
  for (let i = 0; i < 21; i++) {
    const x = (i - 10) * 0.185;
    w.box(x, 2.91, 1, 0.168, 0.12, 0.88, porcelain);
    if (i % 7 !== 2 && i % 7 !== 6) w.box(x + 0.088, 3.03, 0.81, 0.115, 0.14, 0.56, ink);
  }
  w.markSpinRange(hung, SPIN_PART.PENDULUM, 0, 6.45);
}

// 04. The little city. A three-car train circles the buildings on a raised
// track. The tiny blue office is the one painted over in the real district.
function littleCity(w: Workshop) {
  w.foot(10.4, 10.4);
  w.drum(0, 0.75, 0, 4.97, 1.18, iron, 16, 4.41);
  w.drum(0, 1.36, 0, 4.89, 0.16, quench, 24);
  w.drum(0, 1.51, 0, 4.87, 0.18, ink, 24);
  w.drum(0, 1.62, 0, 3.38, 0.17, steel, 24);
  for (let i = 0; i < 32; i++) {
    const a = (i * Math.PI) / 16;
    w.box(4.12 * Math.sin(a), 1.63, 4.12 * Math.cos(a), 0.131, 0.13, 1.24, i % 4 ? brass : chaser, a);
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      x = 2.27 * Math.sin(a),
      z = 2.27 * Math.cos(a),
      h = 1.38 + (i % 3);
    w.course(x, 1.7, z, 1.22, h, 1.16, 0.21, i === 1 ? enamel : brick);
    w.box(x, 1.75 + h, z, 1.36, 0.21, 1.29, i === 1 ? quench : porcelain);
    for (let j = 0; j <= i % 3; j++) w.plate(x, 2.51 + j, z + 0.59, 0.69, 0.36, i === 1 ? mint : light);
  }
  w.course(0, 1.7, 0, 1.81, 4.38, 1.7, 0.32, glass);
  for (let j = 0; j < 5; j++) w.course(0, 2.75 + j * 0.74, 0, 1.95, 0.16, 1.81, 0.34, j % 2 ? steel : quench);
  w.mast(0, 6.08, 0, 1.77);
  const train = w.vertexCount;
  for (let i = -1; i <= 1; i++) {
    const a = i * 0.49,
      x = Math.sin(a),
      z = Math.cos(a);
    w.box(x * 4.1, 2.02, z * 4.1, 1.76, 0.61, 0.83, red, a);
    w.box(x * 4.1, 2.4, z * 4.1, 1.8, 0.18, 0.86, chalk, a);
    for (const side of sides)
      w.box(x * 4.51 + side * z * 0.38, 2.17, z * 4.51 - side * x * 0.38, 0.57, 0.2, 0.051, light, a);
    if (i === 1) w.box(x * 4.1 + z * 0.89, 2.02, z * 4.1 - x * 0.89, 0.1, 0.24, 0.66, light, a);
  }
  w.markSpinRange(train, SPIN_PART.RADAR_Y, 0, 0);
  for (const s of sides) {
    w.box(s * 4.51, 0.96, 4.68, 0.72, 1.59, 0.65, red);
    w.box(s * 4.51, 1.83, 4.68, 0.67, 0.19, 0.61, light);
  }
}

// 05. The slab runs across the map. Its top edge disappears under the
// roller, leaving a strip of cooling steel on the discharge side.
function rollingStand(w: Workshop) {
  w.foot(14.86, 8.32);
  for (const s of sides) {
    w.course(s * 4.5, 0.17, 0, 5.24, 1.14, 4.26, 0.34, brick);
    for (let i = 0; i < 5; i++) {
      const x = s * (2.38 + i * 1.08);
      wheel(w, x, 1.57, 0, 0.47, 4.1, steel, 10);
      wheel(w, x, 1.57, 2.1, 0.26, 0.22, brass, 8);
      w.box(x, 1.44, 2.92, 0.12, 1.97, 0.12, yellow);
    }
    for (const y of [1.64, 2.44]) w.box(s * 4.56, y, 2.92, 4.67, 0.127, 0.137, yellow);
    for (const z of [-2.38, 2.38]) {
      w.course(s * 1.28, 0.17, z, 1.07, 6.82, 1.41, 0.24, iron);
      w.box(s * 1.28, 5.22, z + 0.69, 0.81, 2.36, 0.14, red);
      w.drum(s * 1.28, 7.3, z, 0.39, 0.88, steel);
    }
    w.box(0, 6.73, s * 2.44, 4.33, 1.01, 1.53, red);
    w.box(s * 1.28, 7.88, 0, 0.66, 0.44, 5.88, yellow);
  }
  w.box(0, 2.17, 0, 13.69, 0.32, 3.28, heat);
  w.box(3.49, 2.35, 0, 6.66, 0.07, 3.04, copper);
  for (const s of sides) w.box(0, 2.35, s * 1.49, 13.66, 0.13, 0.18, hotLine);
  wheel(w, 0, 3.84, 0, 1.51, 4.13, steel, 20);
  wheel(w, 0, 3.84, 2.48, 0.58, 1.54, iron);
  const drive = w.vertexCount;
  wheel(w, 0, 3.84, 3.25, 1.42, 0.34, brick, 20);
  wheel(w, 0, 3.84, 3.44, 1.19, 0.09, ink, 20);
  for (let i = 0; i < 5; i++) w.box(0, 3.84, 3.54, 2.59, 0.129, 0.14, i === 0 ? light : brass, 0, (i * Math.PI) / 5);
  w.markSpinRange(drive, SPIN_PART.TURBINE_Z, 0, 3.84);
  wheel(w, 0, 3.84, 3.62, 0.39, 0.33, steel, 8);
  stripes(w, 0, 6.74, 3.22, 6);
  w.mast(-1.21, 8.09, -2.03, 2.11);
}

// 06. A blue survey block barely clears the pontoon. A small brass
// inspection camera looks down the cable towards the southern tide gauge.
function surveyBlock(w: Workshop) {
  w.foot(10.28, 7.59);
  w.course(0, 0.17, 0, 9.52, 0.32, 6.79, 0.51, glass);
  w.course(0, 0.49, 0, 6.27, 0.11, 5.87, 0.49, enamel);
  for (const s of sides) {
    w.course(s * 3.84, 0.17, 0, 1.91, 0.84, 7.52, 0.59, red);
    for (let i = 0; i < 4; i++) w.box(s * 3.84, 1.07, i * 1.79 - 2.67, 1.72, 0.156, 1.68, concrete);
    for (const t of sides) w.beam([s * 3.84, 1.1, t * 2.39], [s * 3.32, 7.89, 0], 0.48, yellow);
    w.box(s * 3.48, 5.26, 0, 0.59, 0.32, 2.06, steel);
    w.box(s * 3.84, 1.46, 3.12, 1.54, 0.68, 0.81, iron);
    w.box(s * 3.84, 1.87, 3.12, 1.21, 0.18, 0.65, pilot);
    w.box(s * 1.56, 6.52, 0, 0.31, 1.94, 0.31, steel);
    wheel(w, s * 1.56, 6.81, 0, 0.69, 0.84, brick);
    wheel(w, s * 1.56, 6.81, 0.48, 0.44, 0.23, brass);
  }
  w.box(0, 7.86, 0, 8.46, 0.8, 1.69, iron);
  w.box(0, 7.83, 0.89, 7.89, 0.26, 0.16, quench);
  dial(w, 0, 8.35, 1.14, 1.73);
  const block = w.vertexCount;
  for (const s of sides) {
    w.box(s * 1.56, 5.05, 0, 0.116, 3.47, 0.12, ink);
    w.box(s * 1.56, 2.4, 0, 0.48, 3.19, 3.88, iron);
    w.box(s * 1.56, 2.61, 1.96, 0.28, 1.86, 0.1, brass);
  }
  w.course(0, 1, 0, 4.54, 2.77, 3.62, 0.38, steel);
  w.plate(0, 2.33, 1.825, 1.83, 1.83, quench);
  w.plate(0, 2.33, 1.841, 1.34, 1.34, enamel);
  w.box(2.13, 2.91, 1.89, 0.68, 0.61, 0.81, brass);
  wheel(w, 2.13, 2.91, 2.39, 0.24, 0.25, ink, 8);
  wheel(w, 2.13, 2.91, 2.53, 0.166, 0.06, rose, 8);
  w.markSpinRange(block, SPIN_PART.BOB_Y, 0, 0);
}

// 07. All three instruments are on the bandstand. The big drum is on
// wheels, with a second pair of sticks keeping time above the kettles.
function percussionClub(w: Workshop) {
  w.foot(11.14, 7.42);
  w.course(0, 0.17, 0, 10.36, 0.94, 6.82, 0.89, brick);
  w.course(0, 1.11, 0, 10.67, 0.21, 7.03, 0.91, brass);
  w.course(0, 1.32, 0, 10.54, 0.09, 6.91, 0.92, steel);
  for (const s of sides) {
    w.box(s * 4.48, 4.1, -2.35, 0.61, 5.53, 0.61, iron);
    w.beam([s * 4.48, 6.78, -2.35], [0, 8.24, -2.35], 0.42, red);
    w.beam([s * 4.61, 4.28, -2.36], [s * 3.12, 7.11, -2.36], 0.19, brass);
    for (let i = 0; i < 5; i++)
      wheel(w, s * (4.21 - i * 0.91), 6.85 + i * 0.296, -2.13, 0.129, 0.16, i % 2 ? light : chaser, 6);
    wheel(w, s * 1.48, 1.83, -0.45, 0.43, 0.57, ink, 10);
    wheel(w, s * 1.48, 1.83, -0.14, 0.22, 0.11, brass, 8);
    w.box(s * 1.48, 2.38, -0.93, 0.34, 0.76, 1.52, iron);
    w.drum(s * 3.63, 2.52, 1.44, 1.09, 1.76, copper, 10, 0.49);
    w.drum(s * 3.63, 1.51, 1.44, 0.53, 0.28, iron, 8, 0.72);
    w.drum(s * 3.63, 3.43, 1.44, 1.18, 0.25, brass, 10);
    w.drum(s * 3.63, 3.58, 1.44, 1.04, 0.09, porcelain, 10);
    w.box(s * 4.65, 2.87, 0.56, 0.15, 3.14, 0.16, steel);
    const stick = w.vertexCount;
    w.beam([s * 4.65, 4.38, 0.56], [s * 3.63, 3.96, 1.54], 0.109, ink);
    w.drum(s * 3.63, 3.96, 1.54, 0.207, 0.36, red, 8);
    w.markSpinRange(stick, SPIN_PART.PENDULUM, s * 4.65, 4.38);
  }
  wheel(w, 0, 4.29, -0.97, 2.37, 1.94, red, 24);
  for (const s of sides) wheel(w, 0, 4.29, -0.97 + s * 0.99, 2.48, 0.22, brass, 24);
  wheel(w, 0, 4.29, 0.17, 2.18, 0.12, porcelain, 24);
  wheel(w, 0, 4.29, 0.25, 0.74, 0.1, red, 16);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(2.37 * Math.sin(a), 4.29 + 2.37 * Math.cos(a), -0.97, 0.12, 0.12, 2.35, steel);
  }
  for (const s of sides) w.box(s * 1.54, 1.96, 2.21, 0.26, 1.14, 1.16, iron);
  w.box(0, 2.52, 2.21, 4.12, 0.2, 1.1, brick);
  for (let i = 0; i < 11; i++)
    w.box(-1.85 + i * 0.37, 2.71, 2.21, 0.32, 0.19, 2.05 - i * 0.101, i % 3 ? yellow : brass);
}

// 08. Venn's observation cab, with its own stair and the student plate
// from the driving school. The signal arm rocks on a horizontal shaft.
function instructorCab(w: Workshop) {
  w.foot(10.86, 7.8);
  for (const x of [-3.64, 0.92]) {
    w.course(x, 0.17, -0.71, 1.49, 1.12, 4.37, 0.41, concrete);
    for (const s of sides) w.box(x, 3.04, -0.71 + s * 1.49, 0.59, 4.12, 0.64, iron);
    w.beam([x, 1.28, -2.24], [x, 4.86, 0.78], 0.38, yellow);
  }
  w.beam([-3.72, 1.19, -2.24], [0.98, 4.86, -2.24], 0.33, steel);
  w.beam([0.98, 1.19, -2.24], [-3.72, 4.86, -2.24], 0.33, steel);
  w.course(-1.36, 4.91, -0.71, 7.37, 0.61, 5.65, 0.78, iron);
  w.course(-1.36, 5.52, -0.71, 6.79, 1.03, 5.21, 0.88, red);
  w.course(-1.36, 6.55, -0.71, 6.55, 1.82, 5.02, 0.93, glass);
  w.course(-1.36, 8.37, -0.71, 7.12, 0.49, 5.62, 0.81, porcelain);
  for (let i = 0; i < 5; i++) {
    w.box(-3.76 + i * 1.2, 7.46, 1.81, 0.13, 1.85, 0.18, steel);
    if (i < 4) w.plate(-3.16 + i * 1.2, 7.97, 1.814, 1.05, 0.2, i === 2 ? light : quench);
  }
  w.vent(-2.64, 8.86, -1.31, 2.61, 1.96);
  w.mast(0.66, 8.86, -1.92, 2.36);
  for (let i = 0; i < 12; i++)
    w.box(3.73, 0.38 + i * 0.445, 3.21 - i * 0.533, 2.12, 0.41, 0.61, i % 3 ? steel : yellow);
  for (const s of sides) {
    const x = 3.73 + s * 0.96;
    w.beam([x, 0.18, 3.33], [x, 5.12, -2.77], 0.26, iron);
    w.beam([x, 1.39, 3.33], [x, 6.33, -2.77], 0.12, yellow);
    for (let i = 0; i < 4; i++) w.box(x, 0.76 + i * 1.66, 3.33 - i * 2.04, 0.126, 1.27, 0.126, iron);
  }
  w.box(2.26, 5.37, -2.61, 1.33, 0.31, 1.33, steel);
  w.box(-1.36, 5.51, 2.19, 2.52, 2.52, 0.32, chalk);
  w.plate(-1.75, 5.52, 2.36, 0.39, 1.71, red);
  w.plate(-1.17, 4.85, 2.36, 0.78, 0.37, red);
  w.box(-3.67, 2.77, 1.36, 0.38, 3.41, 0.49, iron);
  wheel(w, -3.67, 3.44, 1.72, 0.52, 0.45, steel);
  const signal = w.vertexCount;
  w.box(-2.09, 3.34, 2.02, 4.14, 0.33, 0.21, red, 0, -0.064);
  for (let i = 0; i < 4; i++) w.box(-3.11 + i * 0.84, 3.41 - i * 0.054, 2.15, 0.39, 0.33, 0.061, chalk, 0, -0.064);
  w.markSpinRange(signal, SPIN_PART.PENDULUM, -3.67, 3.44);
}

// 09. Paired winding houses stand beside the existing lock rods. Three
// brass catches and a white centreline tie the two hinge faces together.
function hingeHouse(w: Workshop) {
  w.foot(11.74, 7.94);
  w.course(0, 0.17, -1.26, 10.86, 2.24, 4.44, 0.59, brick);
  w.course(0, 2.41, -1.26, 11.32, 0.48, 4.86, 0.57, steel);
  w.course(0, 2.89, -1.26, 8.89, 4.94, 4.19, 0.69, iron);
  w.course(0, 7.83, -1.26, 9.75, 0.59, 4.62, 0.62, red);
  w.course(0, 8.42, -1.46, 6.63, 1.66, 3.52, 0.68, glass);
  w.course(0, 10.08, -1.46, 7.42, 0.39, 4.14, 0.57, brass);
  w.mast(2.4, 10.47, -2.36, 1.73);
  for (let i = -2; i <= 2; i++) w.plate(i * 1.02, 9.21, 0.319, 0.81, 0.34, i ? amber : light);
  for (const s of sides) {
    w.beam([s * 5.16, 0.43, 3.37], [s * 4.14, 7.45, -1.04], 0.91, steel);
    w.beam([s * 5.16, 0.71, 3.76], [s * 4.14, 7.73, -0.65], 0.31, yellow);
    const x = s * 2.74;
    wheel(w, x, 5.63, 1.21, 1.86, 1.07, ink, 20);
    wheel(w, x, 5.63, 1.79, 1.91, 0.27, copper, 20);
    wheel(w, x, 5.63, 1.95, 1.62, 0.11, iron, 20);
    const drum = w.vertexCount;
    for (let i = 0; i < 4; i++) w.box(x, 5.63, 2.09, 3.41, 0.18, 0.19, i ? steel : chalk, 0, (i * Math.PI) / 4);
    w.markSpinRange(drum, SPIN_PART.TURBINE_Z, x, 5.63);
    wheel(w, x, 5.63, 2.21, 0.63, 0.39, brass, 8);
    wheel(w, x, 5.63, 2.46, 0.35, 0.16, ink, 6);
    for (const offset of [-0.23, 0.23])
      w.beam([x + s * 1.73, 5.64, 1.19 + offset], [x + s * 1.23, 0.4, 2.81 + offset], 0.133, ink);
    w.course(x, 0.17, 2.12, 2.43, 0.84, 2.59, 0.39, iron);
    stripes(w, x, 0.57, 3.41, 4);
    w.vent(x, 1.01, 2.46, 1.71, 1.44);
  }
  w.box(0, 4.15, 1.31, 1.61, 6.9, 0.87, ink);
  w.box(0, 4.16, 1.79, 0.39, 6.76, 0.16, chalk);
  for (let i = 0; i < 3; i++) {
    w.box(0, 3.21 + i * 1.27, 2.05, 1.65, 0.74, 1.12, brass);
    w.plate(0, 3.21 + i * 1.27, 2.62, 1.16, 0.24, light);
  }
}

// Small landmarks bridge the scale between the big structures and the
// street. Repeated objects below these are kept deliberately light.
function lunchStop(w: Workshop) {
  w.foot(5.82, 3.48);
  for (const s of sides) {
    w.box(s * 2.37, 1.78, -0.91, 0.26, 3.31, 0.32, iron);
    w.beam([s * 2.37, 2.17, -0.91], [s * 2.37, 3.42, 1.14], 0.14, brass);
  }
  w.box(0, 1.19, -0.64, 4.48, 1.78, 0.17, blue);
  w.box(0, 0.88, 0.17, 4.52, 0.24, 1.44, copper);
  for (let i = -2; i <= 2; i++) w.box(i * 1.1, 3.46, 0, 1.09, 0.27, 3.27, i % 2 ? porcelain : enamel, 0, 0, 0.1);
  w.box(0, 3.46, 1.56, 2.79, 0.91, 0.28, enamel);
  wheel(w, -0.62, 3.46, 1.73, 0.266, 0.09, quench, 10);
  w.box(0.239, 3.46, 1.73, 1.43, 0.129, 0.076, quench);
  for (let i = -1; i <= 1; i++) {
    w.drum(i * 1.2, 1.24, 0.28, 0.48, 0.48, steel, 8);
    w.drum(i * 1.2, 1.54, 0.28, 0.51, 0.12, porcelain, 8);
    w.drum(i * 1.2 - 0.14, 1.62, 0.28, 0.131, 0.041, enamel, 6);
    w.plate(i * 1.2 + 0.132, 1.637, 0.28, 0.31, 0.074, enamel, true);
  }
}

function twinGuards(w: Workshop) {
  w.foot(6.8, 2.86);
  w.box(0, 1.91, -0.32, 6.17, 3.56, 1.62, iron);
  for (const s of sides) {
    const x = s * 1.49;
    wheel(w, x, 1.86, 0.58, 1.38, 0.26, s > 0 ? red : copper, 16);
    wheel(w, x, 1.86, 0.75, 1.13, 0.19, ink, 16);
    const hub = w.vertexCount;
    for (let i = 0; i < 3; i++) w.box(x, 1.86, 0.96, 2.27, 0.18, 0.16, i ? steel : yellow, 0, (i * Math.PI) / 3);
    w.markSpinRange(hub, SPIN_PART.TURBINE_Z, x, 1.86);
    wheel(w, x, 1.86, 1.04, 0.31, 0.34, brass, 8);
    w.plate(x, 3.46, 0.503, 1.64, 0.14, s > 0 ? hotLine : amber);
  }
  w.drum(-1.41, 3.72, 0.31, 0.61, 0.08, blue);
  w.drum(-1.41, 3.94, 0.31, 0.44, 0.41, enamel, 8, 0.52);
}

function rimeRack(w: Workshop) {
  w.foot(6.24, 3.31);
  w.box(0, 1.74, -0.84, 5.72, 3.16, 0.72, enamel);
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.87;
    w.box(x, 1.85, -0.26, 1.47, 2.44, 0.64, porcelain);
    w.plate(x, 2.64, 0.07, 0.91, 0.21, quench);
    const lever = w.vertexCount;
    w.box(x + 0.36, 1.83, 0.51, 0.22, 1.28, 0.25, chalk, 0, -0.58);
    wheel(w, x, 1.33, 0.51, 0.47, 0.42, chalk, 8);
    w.markSpinRange(lever, SPIN_PART.PENDULUM, x, 1.33);
    wheel(w, x, 1.33, 0.75, 0.31, 0.25, steel, 6);
  }
  w.box(0, 3.32, -0.58, 6.16, 0.31, 1.86, chalk);
}

function parcelClock(w: Workshop) {
  w.foot(5.94, 3.12);
  for (const s of sides) w.box(s * 2.45, 2.15, -0.67, 0.29, 4.08, 0.43, iron);
  w.box(0, 3.53, -0.59, 5.68, 1.46, 0.54, enamel);
  for (const s of sides)
    for (let i = 0; i < 4; i++)
      w.plate(s * 1.65, 3.13 + i * 0.28, -0.31, 1.71 - i * 0.16, 0.16, i % 2 ? quench : light);
  dial(w, 0, 3.55, -0.21, 1.05, true);
  w.box(0, 0.53, 0.26, 5.27, 0.72, 1.35, steel);
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.95;
    w.box(x, 1.34, 0.28, 0.89, 0.91, 1.24, i % 2 ? brick : blue);
    w.box(x, 1.34, 0.28, 0.143, 0.94, 1.27, porcelain);
  }
}

function ballotCounter(w: Workshop) {
  w.foot(6.12, 3.59);
  w.box(0, 1.82, -1.09, 5.66, 3.31, 0.46, brick);
  w.box(0, 0.88, 0.37, 5.53, 1.44, 1.54, iron);
  w.box(0, 1.61, 0.29, 5.95, 0.17, 1.86, brass);
  for (let i = -1; i <= 1; i++) {
    w.plate(i * 1.42, 2.45, -0.83, 0.69, 0.69, chalk);
    w.plate(i * 1.42, 1.71, 0.35, 0.87, 0.57, porcelain, true);
    w.plate(i * 1.42 + 0.21, 1.72, 0.35, 0.19, 0.16, red, true);
  }
  w.box(0, 3.45, -0.31, 5.94, 0.17, 2.34, red);
  for (let i = 0; i < 10; i++)
    for (let j = 0; j < 2; j++)
      w.box((i - 4.5) * 0.58, 3.55 + j * 0.58, 0.74, 0.58, 0.58, 0.18, (i + j) % 2 ? chalk : ink);
  w.drum(2.27, 1.93, 0.71, 0.239, 0.47, blue);
  w.drum(2.27, 2.17, 0.71, 0.173, 0.022, steel);
}

function southBuoy(w: Workshop) {
  w.drum(0, 0.16, 0, 2.39, 0.47, ink, 12, 2.66);
  const float = w.vertexCount;
  w.drum(0, 0.68, 0, 2.52, 0.71, red, 12);
  w.drum(0, 1.15, 0, 1.85, 0.31, porcelain, 12, 2.48);
  w.drum(0, 1.97, 0, 0.95, 1.61, red, 10, 1.91);
  w.drum(0, 3.07, 0, 0.48, 0.63, iron);
  w.drum(0, 3.69, 0, 0.58, 0.63, beacon);
  w.drum(0, 4.14, 0, 0.42, 0.29, steel, 8, 0.71);
  wheel(w, 0, 1.56, 1.78, 0.9, 0.72, brass, 12);
  wheel(w, 0, 1.56, 2.18, 0.74, 0.12, glass, 12);
  wheel(w, 0, 1.49, 2.27, 0.29, 0.09, rose, 8);
  for (let i = -2; i <= 2; i++)
    w.box(i * 0.18, 1.83 - 0.056 * Math.abs(i), 2.28, 0.112, 0.43, 0.066, rose, 0, -i * 0.27);
  w.markSpinRange(float, SPIN_PART.BOB_Y, 0, 0);
}

function raisedHand(w: Workshop) {
  w.foot(4.87, 2.83);
  w.box(0, 1.73, -0.49, 4.32, 3.19, 1.49, brick);
  w.box(0, 2.4, 0.31, 3.67, 1.41, 0.12, ink);
  w.box(0, 1.54, 0.6, 4.38, 0.29, 0.86, brass);
  for (let i = 0; i < 4; i++) {
    const x = 0.88 * (i - 1.5);
    w.box(x, 2.29, 0.54, 0.65, 1.01, 0.25, enamel);
    w.plate(x, 2.53, 0.685, 0.48, 0.27, quench);
  }
  w.box(0, 3.41, -0.35, 4.64, 0.32, 1.89, steel);
  w.box(0, 4.26, -0.4, 1.82, 1.58, 0.57, yellow);
  for (let i = 0; i < 4; i++) {
    const x = 0.47 * (i - 1.5);
    w.box(x, 5.53, -0.41, 0.4, 1.57 - Math.abs(x) * 0.53, 0.49, brass, 0, -x * 0.11);
  }
  w.box(-1.02, 4.45, -0.43, 0.45, 1.44, 0.48, yellow, 0, 0.68);
}

function testArch(w: Workshop) {
  w.foot(6.85, 2.75);
  for (const s of sides) {
    w.box(s * 2.91, 2.76, 0, 0.42, 5.21, 0.57, ink);
    for (let i = 0; i < 4; i++) w.box(s * 2.91, 0.87 + i * 1.14, 0, 0.45, 0.56, 0.61, i % 2 ? yellow : chalk);
    w.box(s * 2.91, 5.72, 0, 0.42, 0.37, 0.43, chaser);
  }
  w.box(0, 5.12, 0, 6.66, 0.82, 0.94, red);
  w.box(0, 5.19, 0.53, 2.29, 2.29, 0.19, chalk);
  w.plate(-0.37, 5.19, 0.641, 0.37, 1.61, red);
  w.plate(0.15, 4.57, 0.641, 0.69, 0.37, red);
}

function readers(w: Workshop) {
  w.foot(6.63, 3.71);
  for (const s of sides) {
    const x = s * 2.01;
    w.course(x, 0.17, 0, 1.71, 1.87, 2.81, 0.33, iron);
    w.course(x, 2.04, 0, 1.82, 0.47, 2.97, 0.31, s > 0 ? enamel : red);
    w.box(x, 2.81, -0.41, 1.24, 0.91, 0.57, brass);
    w.plate(x, 2.84, -0.11, 0.97, 0.47, ink);
    w.plate(x, 2.87, -0.09, 0.69, 0.19, s > 0 ? pilot : amber);
    w.plate(x, 1.72, 1.421, 0.91, 0.23, ink);
    w.box(x, 1.34, 1.56, 0.76, 0.86, 0.07, porcelain, 0, 0, -0.32);
    w.box(x, 1.38, 1.61, 0.43, 0.19, 0.06, s > 0 ? blue : red, 0, 0, -0.32);
    w.box(x - s * 0.85, 1.14, 0, 0.11, 0.39, 1.99, amber);
  }
}

// Five bays on the sand fan. May's and Brother's lamps are linked to the
// two seats, and the same pair of seats survives the return on day ten.
function paradeStop(w: Workshop) {
  w.foot(6.67, 3.87);
  for (const s of sides) {
    w.box(s * 2.72, 1.89, -1.21, 0.25, 3.53, 0.43, iron);
    w.beam([s * 2.72, 1.81, -1.21], [s * 2.72, 3.49, 1.29], 0.21, copper);
    w.box(s * 1.24, 0.54, 0.07, 0.55, 0.79, 0.78, steel);
    w.box(s * 1.24, 0.97, 0.11, 2.11, 0.27, 1.17, blue);
    w.box(s * 1.24, 1.49, -0.57, 2.11, 1.06, 0.23, enamel, 0, 0, -0.2);
    w.box(s * 1.24, 2.92, -1.12, 1.81, 0.36, 0.27, s > 0 ? chaser : light);
  }
  w.box(0, 3.54, 0, 6.47, 0.24, 3.56, iron);
  for (let i = -2; i <= 2; i++) {
    w.box(i * 1.23, 3.75, 0, 1.14, 0.29, 3.51, i % 2 ? red : copper);
    w.plate(i * 1.23, 3.905, 0.11, 0.82, 2.11, i % 2 ? porcelain : yellow, true);
  }
  w.box(0, 3.54, 1.81, 3.17, 0.98, 0.17, ink);
  for (const s of sides) {
    w.plate(s * 0.64, 3.61, 1.904, 0.75, 0.31, light);
    for (const t of sides) wheel(w, s * 0.64 + t * 0.22, 3.31, 1.92, 0.106, 0.06, brass, 6);
  }
}

function magnetSling(w: Workshop) {
  w.foot(6.84, 4.27);
  for (const s of sides) {
    w.box(s * 2.83, 2.75, -0.6, 0.56, 5.16, 0.82, iron);
    w.beam([s * 2.83, 0.23, 1.59], [s * 2.83, 3.38, -0.59], 0.31, yellow);
    w.box(s * 1.06, 0.49, 0.29, 0.47, 0.67, 2.84, steel);
  }
  w.box(0, 5.26, -0.6, 6.69, 0.87, 1.31, red);
  stripes(w, 0, 5.27, 0.08, 7);
  const suspended = w.vertexCount;
  for (const s of sides) w.beam([s * 0.37, 4.97, -0.6], [s * 1.31, 3.28, -0.6], 0.11, ink);
  w.drum(0, 3.02, -0.6, 1.52, 0.61, copper, 12, 1.79);
  w.drum(0, 2.65, -0.6, 1.79, 0.18, hotLine, 12);
  for (let i = -3; i <= 3; i++) {
    const a = (i * Math.PI) / 7;
    w.box(1.69 * Math.sin(a), 2.33, 1.69 * Math.cos(a) - 0.69, 0.78, 0.49, 0.61, steel, a);
  }
  w.markSpinRange(suspended, SPIN_PART.PENDULUM, 0, 4.97);
}

// The second microphone on the dock shares the survey radio's orange
// receiver. Two separate needles anticipate the readings at the spillway.
function pontoonPhone(w: Workshop) {
  w.foot(5.79, 3.91);
  w.course(0, 0.17, -0.21, 5.14, 1.81, 2.67, 0.46, enamel);
  w.course(0, 1.98, -0.41, 5.02, 1.93, 2.08, 0.32, iron);
  w.course(0, 3.91, -0.42, 5.43, 0.31, 2.37, 0.34, steel);
  for (const s of sides) {
    dial(w, s * 1.16, 2.93, 0.84, 1.03);
    w.box(s * 1.37, 1.02, 1.43, 0.43, 0.92, 0.56, red);
    w.plate(s * 1.37, 1.02, 1.72, 0.31, 0.55, ink);
  }
  w.box(0, 0.97, 1.37, 2.76, 0.32, 0.37, red);
  w.plate(0, 1.65, 1.14, 1.47, 0.16, pilot);
  w.mast(-1.84, 4.22, -0.77, 1.84);
}

function trainingFoot(w: Workshop) {
  w.foot(5.47, 6.58);
  w.course(0, 0.17, -0.75, 4.89, 1.23, 4.51, 0.81, iron);
  for (let i = -1; i <= 1; i++) {
    w.course(i * 1.56, 0.17, 2.07, 1.42, 0.97, 2.15, 0.32, steel);
    w.box(i * 1.56, 1.19, 2.25, 1.18, 0.14, 0.56, yellow);
  }
  w.addCylinder(0, 2.38, -0.75, 1.34, 1.34, 4.21, 12, { ...steel, axis: 'x' });
  for (const s of sides) {
    w.addCylinder(s * 2.07, 2.38, -0.75, 0.89, 0.89, 0.31, 8, { ...copper, axis: 'x' });
    w.box(s * 1.18, 3.71, -0.84, 0.49, 2.23 + s * 0.51, 0.71, iron, 0, 0.13 * s);
  }
  w.box(0, 2.84, 0.59, 2.23, 1.92, 0.21, chalk);
  w.plate(-0.38, 2.84, 0.71, 0.32, 1.41, red);
  w.plate(0.14, 2.29, 0.71, 0.73, 0.32, red);
}

// Parallel tracks in ochre sand diverge at the hopper. Brother is running
// with a tyre missing, leaving just one stripe on the near side.
function tracks(w: Workshop, damaged: boolean) {
  for (const s of sides) {
    w.plate(s * 0.99, 0.027, 0, 0.97, 4.32, brass, true);
    w.plate(s * 0.83, 0.041, 0, 0.26, 4.24, brick, true);
    if (s === 1 || !damaged) w.plate(s * 1.22, 0.041, 0, 0.24, 4.24, brick, true);
    for (let i = -1; i <= 1; i++) w.plate(s * 1.02, 0.056, i * 1.58, 0.79, 0.131, copper, true);
  }
}

export const ironbloomChapterWorks: Record<string, (w: Workshop) => void> = {
  paradeStop,
  magnetSling,
  pontoonPhone,
  trainingFoot,
  sixPast,
  lunchStop,
  splitPattern,
  twinGuards,
  pianoScale,
  rimeRack,
  littleCity,
  parcelClock,
  rollingStand,
  ballotCounter,
  surveyBlock,
  southBuoy,
  percussionClub,
  raisedHand,
  instructorCab,
  testArch,
  hingeHouse,
  readers,

  washLine(w) {
    for (const s of sides) w.box(s * 1.41, 0.67, 0, 0.11, 1.38, 0.14, iron);
    w.box(0, 1.28, 0, 2.84, 0.051, 0.053, steel);
    for (let i = -1; i <= 1; i++) w.box(i * 0.85, 0.86, 0, 0.69, 0.92, 0.08, i ? porcelain : blue, 0, 0.063 * i);
  },
  bathPails(w) {
    w.box(0, 0.12, 0, 2.1, 0.25, 1.06, iron);
    for (const s of sides) {
      w.drum(s * 0.51, 0.58, 0, 0.46, 0.69, s > 0 ? brass : steel, 6, 0.34);
      w.drum(s * 0.51, 0.93, 0, 0.38, 0.041, s > 0 ? amber : quench, 6);
    }
  },
  halfCast(w) {
    w.box(0, 0.13, 0, 2.61, 0.28, 1.63, iron);
    for (let i = -2; i <= 2; i++) {
      const a = i * 0.61;
      w.box(Math.sin(a), 0.46, Math.cos(a) - 0.45, 0.65, 0.46, 0.39, i % 2 ? steel : copper, a);
    }
  },
  carbons(w) {
    w.box(0, 0.27, 0, 1.67, 0.55, 1.12, brick);
    for (let i = -1; i <= 1; i++) {
      w.box(i * 0.539, 0.67, 0, 0.473, 0.325, 0.94, i ? porcelain : blue);
      w.plate(i * 0.539, 0.839, 0, 0.47, 0.16, red, true);
    }
  },
  ballotBox(w) {
    w.box(0, 0.43, 0, 1.73, 0.87, 1.21, iron);
    w.box(0, 0.91, 0, 1.81, 0.15, 1.29, red);
    w.plate(0, 0.991, 0, 0.91, 0.156, ink, true);
    for (let i = -1; i <= 1; i++) w.plate(i * 0.48, 0.45, 0.61, 0.31, 0.31, chalk);
    w.box(0.14, 1.11, 0, 0.55, 0.31, 0.023, porcelain, 0, 0.17);
  },
  siltPole(w) {
    w.box(0, 0.65, 0, 0.26, 1.41, 0.26, steel);
    w.box(0, 1.29, 0, 0.56, 0.29, 0.43, pilot);
    for (let i = 0; i < 4; i++) w.box(0, 0.19 + i * 0.24, 0, 0.28, 0.13, 0.28, i % 2 ? chalk : red);
  },
  snare(w) {
    w.drum(0, 0.49, 0, 0.66, 0.76, red, 8);
    for (const y of [0.08, 0.89]) w.drum(0, y, 0, 0.71, 0.18, brass, 8);
    w.drum(0, 0.988, 0, 0.61, 0.04, chalk, 8);
  },
  learner(w) {
    w.box(0.41, 0.08, 0, 0.96, 0.19, 0.98, ink);
    w.drum(0.41, 0.67, 0, 0.079, 1.05, red, 6, 0.43);
    w.drum(0.41, 0.68, 0, 0.22, 0.21, chalk, 6, 0.296);
    w.box(-0.61, 0.43, -0.51, 0.86, 0.87, 0.15, ink);
    w.addCylinder(-0.61, 0.39, 0.061, 0.068, 0.42, 1.05, 6, { ...red, axis: 'z' });
  },
  catchPin(w) {
    for (const s of sides) w.box(s * 0.82, 0.31, 0, 0.47, 0.69, 1.21, iron);
    w.addCylinder(0, 0.48, 0, 0.37, 0.37, 2.61, 8, { ...brass, axis: 'x' });
    w.box(0, 0.91, 0, 1.11, 0.17, 0.51, steel);
    w.plate(0, 1.01, 0, 0.89, 0.24, light, true);
  },

  doubleTrack(w) {
    tracks(w, false);
  },
  singleTrack(w) {
    tracks(w, true);
  },
  wetSteps(w) {
    for (let i = 0; i < 6; i++) {
      const x = i % 2 ? 0.29 : -0.29,
        z = i * 0.78 - 1.95;
      w.plate(x, 0.031, z, 0.29, 0.36, glass, true);
      w.plate(x, 0.031, z - 0.31, 0.23, 0.13, blue, true);
    }
  },
  heatStripe(w) {
    w.plate(0, 0.031, 0, 0.42, 4.21, red, true);
    for (let i = -2; i <= 2; i++) w.plate(0.54, 0.032, i * 0.84, 0.46, 0.31, yellow, true);
  },
  freightLane(w) {
    for (const s of sides) {
      w.plate(s * 1.11, 0.032, 0, 0.32, 4.31, ink, true);
      for (let i = -2; i <= 2; i++) w.plate(s * 1.11, 0.046, i * 0.84, 0.32, 0.4, yellow, true);
    }
  },
  punchedSlip(w) {
    w.plate(0, 0.031, 0, 1.15, 2.15, porcelain, true);
    w.plate(0.29, 0.043, 0, 0.21, 1.97, enamel, true);
    for (let i = -2; i <= 2; i++) w.plate(-0.253, 0.044, i * 0.33, 0.19, 0.17, i ? ink : red, true);
  },
  picket(w) {
    for (let i = 0; i < 4; i++)
      for (let j = 0; j < 3; j++)
        w.plate(
          (i - 1.5) * 0.43,
          (i + j) % 2 ? 0.033 : 0.034,
          (j - 1) * 0.43,
          0.425,
          0.425,
          (i + j) % 2 ? ink : chalk,
          true
        );
  },
  reply(w) {
    for (let i = -2; i <= 2; i++) {
      w.plate(-0.43, 0.036, i * 0.52, 0.34, 0.33, i === 1 ? ink : rose, true);
      w.plate(0.43, 0.035, i * 0.52, 0.34, 0.33, i === 1 ? rose : ink, true);
    }
  },
  fourHands(w) {
    w.plate(0, 0.034, 0, 1.86, 0.72, enamel, true);
    for (let i = 0; i < 4; i++) w.plate((i - 1.5) * 0.43, 0.047, 0, 0.257, 0.39, chalk, true);
  },
  chalkMile(w) {
    w.plate(0, 0.033, 0, 0.16, 4.84, chalk, true);
    for (let i = -2; i <= 2; i++) w.plate(-0.37, 0.032, i * 0.91, i === 0 ? 0.49 : 0.31, 0.13, chalk, true);
  },
  firstSteps(w) {
    for (const s of sides) {
      w.plate(s * 0.61, 0.033, 0, 0.84, 1.59, chalk, true);
      w.plate(s * 0.61, 0.046, 0, 0.56, 1.26, iron, true);
      for (let i = -1; i <= 1; i++) w.plate(s * 0.61 + i * 0.29, 0.033, 0.99, 0.24, 0.22, chalk, true);
    }
  },
  weighLine(w) {
    w.plate(0, 0.035, 0, 0.49, 4.86, chalk, true);
    for (const s of sides)
      for (let i = -2; i <= 2; i++) w.plate(s * 0.69, 0.033, i * 0.92, i ? 0.51 : 0.76, 0.17, i ? steel : brass, true);
  },
};
