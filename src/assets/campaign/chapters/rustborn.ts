import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  beacon,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  iron,
  light,
  lime,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
  type Workshop,
} from '../../environment/workshop.js';

// Enamel and canvas come off the highway houses. Keep the turquoise
// replacements, red oxide undercoat and thin yellow edges from the garage.
const sides = [-1, 1];
const vermilion = paint([0.78, 0.106, 0.055]),
  primer = paint([0.31, 0.131, 0.077]),
  tangerine = paint([0.94, 0.35, 0.081]);
const teal = paint([0.039, 0.428, 0.421]),
  canvas = paint([0.96, 0.837, 0.585]),
  roadGold = paint([1, 0.673, 0.088], 0.046);
const chalk = paint([0.935, 0.955, 0.847], 0.12),
  cold = paint([0.352, 0.762, 0.862], 0.22),
  rubber = paint([0.142, 0.104, 0.087]);
const chase = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const neon = { ...mint, blinkMode: BLINK_MODE.DYING_NEON };
const pilot = { ...amber, blinkMode: BLINK_MODE.VALVE_INDICATOR };
const feed = { ...paint([0.995, 0.367, 0.073], 0.95), blinkMode: BLINK_MODE.PIPELINE_PULSE };

function hub(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, n = 10) {
  w.addCylinder(x, y, z, r, r, d, n, { ...m, axis: 'z' });
}

function wagon(w: Workshop, length: number, width: number, wheel: number, m: Paint) {
  w.box(0, wheel + 0.19, 0, length - 0.26, 0.52, width - 0.69, ink);
  w.course(0, wheel + 0.36, 0, length, 0.38, width, 0.24, m);
  for (const side of sides) {
    const z = side * width * 0.47;
    for (const end of sides) {
      const x = end * length * 0.32;
      hub(w, x, wheel, z, wheel, 0.56, ink);
      hub(w, x, wheel, z + side * 0.295, wheel * 0.56, 0.08, steel, 8);
      hub(w, x, wheel, z + side * 0.35, wheel * 0.28, 0.08, primer, 6);
    }
  }
}

function spool(w: Workshop, x: number, y: number, z: number, r: number, length: number, m: Paint) {
  w.addCylinder(x, y, z, r, r, length, 10, { ...m, axis: 'x' });
  for (const s of sides) w.addCylinder(x + (s * length) / 2, y, z, r * 1.23, r * 1.23, 0.14, 8, { ...iron, axis: 'x' });
}

// 01. The survey buggy came down on the fence. The witness photo is
// taped to the surviving lamp. The green seam overtakes the levelling rod.
function surveyBed(w: Workshop) {
  w.foot(10.5, 6.6);
  for (let i = -2; i <= 2; i++) {
    const h = 4.8 - 0.42 * i + 0.48 * Math.cos(i * 3);
    const x = i * 1.97;
    w.box(x, h * 0.5, -2.09, 1.95, h, 1.86, i % 2 ? primer : cedar, 0, 0, 0.075);
    w.box(x, 2.95 - 0.14 * i, -0.89, 2, 0.22, 0.34, i % 2 ? lime : mint, 0, -0.064);
  }
  w.box(-3.7, 3.07, -0.58, 0.4, 5.65, 0.28, canvas);
  for (let i = 0; i < 13; i++)
    w.plate(-3.77, 0.62 + 0.41 * i, -0.432, i % 3 ? 0.14 : 0.24, 0.14, i % 3 ? ink : vermilion);
  w.box(-3.7, 3.19, -0.39, 0.56, 0.28, 0.11, lime, 0, 0.15);
  // Pinched hood and split windshield. The back axle is still on blocks.
  w.box(0.3, 1.23, 0.63, 6.42, 0.65, 2.61, iron, 0, -0.124);
  w.box(0.28, 1.8, 0.61, 6.88, 0.75, 3.14, teal, 0, -0.124);
  w.box(-0.44, 2.72, 0.61, 3.64, 1.62, 2.67, glass, 0, -0.11);
  w.box(-0.37, 3.58, 0.61, 4.05, 0.25, 2.96, canvas, 0, -0.144);
  for (const x of [-2.06, -0.3, 1.34]) w.box(x, 2.72 - 0.12 * x, 2.01, 0.17, 1.71, 0.15, roadGold, 0, 0.15);
  w.box(-0.42, 2.29, 2.12, 3.57, 0.19, 0.09, vermilion, 0, -0.087);
  w.box(2.5, 2.02, 0.57, 2.32, 0.3, 3.04, tangerine, 0, -0.23);
  w.vent(2.11, 2.22, -0.04, 1.15, 1.06);
  for (const s of sides) {
    const x = 0.28 + 2.18 * s,
      y = 1.19 - 0.28 * s;
    w.box(x, 0.47, 0.63, 1.28, 0.58, 1.92, primer);
    hub(w, x, y, 2.07, 0.84, 0.63, ink);
    hub(w, x, y, 2.43, 0.49, 0.13, steel, 8);
    hub(w, x, y, 2.55, 0.23, 0.18, copper, 8);
  }
  hub(w, 3.23, 1.58, 2.22, 0.42, 0.38, light);
  w.box(3.2, 1.56, 2.44, 0.44, 0.52, 0.04, porcelain, 0, 0.17);
  w.plate(3.17, 1.55, 2.47, 0.28, 0.28, glass);
  w.box(4.31, 2.52, -0.19, 0.28, 4.72, 0.41, tangerine, 0, 0.1);
  w.box(3.51, 4.79, -0.22, 1.72, 0.23, 0.45, iron);
  const tag = w.vertexCount;
  w.box(2.96, 4.32, 0, 0.079, 0.93, 0.081, steel);
  w.box(2.96, 3.57, 0, 1.07, 1.16, 0.11, canvas);
  for (let i = 0; i < 3; i++) w.plate(2.96, 3.22 + i * 0.23, 0.064, 0.61, 0.09, i ? ink : vermilion);
  w.markSpinRange(tag, SPIN_PART.PENDULUM, 2.96, 4.77);
}

function jarMachine(w: Workshop) {
  w.foot(4.26, 2.9);
  w.box(0.06, 2.62, -0.36, 3.7, 4.86, 1.88, vermilion, 0, -0.064);
  w.box(-0.39, 2.83, 0.72, 2.48, 3.92, 0.31, ink);
  w.box(0.23, 5.13, -0.31, 4.04, 0.39, 2.34, teal, 0, -0.064);
  w.plate(0.15, 5.08, 0.872, 3.41, 0.09, neon);
  for (let i = 0; i < 4; i++) {
    const x = i % 2 ? -0.13 : -0.61,
      y = 1.61 + i * 0.82;
    const shelf = w.vertexCount;
    w.box(x, y, 1.01, 1.98, 0.12, 0.58, steel, 0, i % 2 ? 0.16 : -0.16);
    hub(w, x + 0.21, y + 0.25, 1.12, 0.18, 0.089, brass, 8);
    w.markSpinRange(shelf, SPIN_PART.PENDULUM, x, y);
    w.plate(1.37, y, 0.79, 0.59, 0.44, ink);
    w.plate(1.36, y, 0.8, 0.33, 0.14, i === 1 ? neon : amber);
  }
  w.box(1.31, 0.98, 0.98, 1.18, 0.22, 0.87, steel);
  w.drum(1.31, 1.49, 1.01, 0.37, 0.78, lime, 8, 0.44);
  w.drum(1.31, 1.91, 1.01, 0.42, 0.16, brass);
  w.box(-0.35, 0.62, 1.12, 2.47, 0.38, 0.56, iron, 0, 0.076);
}

// 02. An old sunwheel turns above the concessions. The OPEN tubes sit
// clear of the rays, with one replacement turquoise circuit.
function openSun(w: Workshop) {
  w.foot(10.28, 4.91);
  for (const s of sides) {
    const x = s * 3.72;
    w.course(x, 0.17, 0, 1.58, 1.28, 3.79, 0.24, primer);
    for (const e of sides) w.beam([x, 1.23, 1.44 * e], [x, 6.28, 0], 0.42, tangerine);
    w.box(x, 5.91, 0, 0.67, 1.05, 0.62, teal);
    w.box(x, 6.55, 0, 0.46, 0.29, 0.35, chase);
    w.beam([x, 4.62, -0.61], [0, 7.49, -0.61], 0.21, steel);
  }
  w.box(0, 6.05, -0.83, 0.67, 3.89, 0.63, iron);
  const rays = w.vertexCount;
  for (let i = 0; i < 14; i++) {
    const a = (i * Math.PI) / 7;
    w.box(
      2.67 * Math.sin(a),
      7.51 + 2.67 * Math.cos(a),
      -0.19,
      0.42,
      i % 2 ? 1.53 : 1.97,
      0.24,
      i % 2 ? vermilion : roadGold,
      0,
      -a
    );
  }
  w.markSpinRange(rays, SPIN_PART.TURBINE_Z, 0, 7.51);
  hub(w, 0, 7.51, 0, 2.05, 0.54, tangerine, 18);
  hub(w, 0, 7.51, 0.32, 1.71, 0.17, roadGold, 18);
  w.box(0, 4.53, 0.63, 10.33, 3.1, 1.05, teal);
  w.plate(0, 4.53, 1.17, 9.81, 2.64, ink);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 2.27;
    const tube = i === 1 ? neon : light;
    w.plate(x - 0.69, 4.53, 1.19, 0.24, 2.02, tube);
    if (i < 3) w.plate(x, 5.42, 1.19, 1.32, 0.24, tube);
    if (i === 0 || i === 2) w.plate(x, 3.64, 1.19, 1.32, 0.24, tube);
    if (i === 1 || i === 2) w.plate(x, 4.53, 1.19, 1.3, 0.24, tube);
    if (i !== 2) w.plate(x + 0.69, i === 1 ? 4.97 : 4.53, 1.2, 0.24, i === 1 ? 1.09 : 2.02, tube);
    if (i === 3) w.beam([x - 0.62, 5.39, 1.23], [x + 0.62, 3.69, 1.23], 0.23, tube);
  }
  for (let i = -6; i <= 6; i++) w.plate(0.74 * i, 3.17, 1.18, 0.31, 0.11, chase);
}

// The two actual openings admit the hill behind the souvenir cutouts.
function photoPair(w: Workshop) {
  w.foot(6.46, 3.91);
  for (const s of sides) {
    const x = s * 1.46,
      y = s < 0 ? 3.85 : 2.92,
      m = s < 0 ? tangerine : teal;
    for (const e of sides) {
      w.box(x + e * 0.49, 0.99, -0.79, 0.19, 1.76, 0.25, cedar);
      w.box(x + e * 0.66, y, -0.71, 0.4, 1.11, 0.22, m);
      w.beam([x + e * 0.46, y - 0.93, -0.74], [x + e * 1.21, y - 0.46, -0.76], 0.29, m);
    }
    w.box(x, y + 0.65, -0.71, 2.01, 0.33, 0.29, roadGold);
    w.box(x, y + 0.91, -0.71, 1.09, 0.24, 0.29, m);
    w.box(x, y - 1.24, -0.72, s < 0 ? 1.42 : 2.28, 1.5, 0.23, m);
    w.plate(x, y - 1.38, -0.591, 1.29, 0.23, canvas);
  }
  for (const x of [-0.56, 0.56]) w.beam([x, 0.18, 1.58], [0, 1.46, 1.18], 0.12, iron);
  w.box(0, 1.61, 1.16, 1.36, 0.94, 0.65, primer);
  hub(w, 0, 1.61, 0.72, 0.39, 0.41, ink);
  w.box(0.21, 2.23, 1.15, 0.75, 0.33, 0.29, chase);
}

// 03. The sorting magnet slews between two bins on its own narrow
// platform. The clearance tally has twelve brass tabs under the rail.
function sortingRail(w: Workshop) {
  w.foot(14.73, 8.16);
  for (const s of sides) {
    const x = 5.53 * s;
    w.course(x, 0.17, 0, 2.11, 1.23, 6.73, 0.33, primer);
    for (const e of sides) {
      w.beam([x, 1.31, e * 2.86], [x, 9.46, e * 0.61], 0.62, tangerine);
      w.beam([x, 6.14, e * 1.53], [s * 3.57, 9.25, e * 0.61], 0.34, steel);
    }
    w.box(x, 4.63, 0, 0.91, 0.37, 3.99, iron);
    w.box(x, 9.68, 0, 1.95, 0.83, 2.88, teal);
    w.box(x, 10.24, 0.67, 0.48, 0.39, 0.59, beacon);
    w.drum(s * 3.18, 0.91, 0.63, 1.95, 1.47, iron, 6, 1.46);
    w.drum(s * 3.18, 1.68, 0.63, 2, 0.18, steel, 6);
    w.drum(s * 3.18, 1.78, 0.63, 1.76, 0.06, ink, 6);
    for (let j = -1; j <= 1; j++)
      w.box(s * 3.18 + 0.4 * j, 1.89, 0.65 + 0.38 * j, 1.59, 0.46, 0.62, j ? primer : copper, 0.66 * j, 0.13 * j);
    w.box(0, 9.43, s * 0.77, 13.67, 0.84, 0.38, iron);
    w.box(0, 9.69, s * 0.99, 13.38, 0.14, 0.11, roadGold);
  }
  w.course(0, 9.31, 0, 4.44, 1.88, 2.68, 0.34, vermilion);
  w.plate(0, 10.41, 1.35, 3.65, 1.04, glass);
  w.vent(0, 11.19, 0, 2.91, 1.37);
  w.drum(0, 8.96, 0, 0.73, 0.72, steel);
  const crane = w.vertexCount;
  w.box(0, 8.43, 0, 6.72, 0.56, 1.18, roadGold);
  w.box(-2.67, 7.91, 0, 1.48, 0.86, 1.46, primer);
  for (const e of sides) w.beam([2.01 + e * 0.92, 8.16, 0], [2.01 + e * 0.61, 5.38, 0], 0.14, steel);
  w.drum(2.01, 5.14, 0, 1.01, 1.14, vermilion, 12, 1.78);
  w.drum(2.01, 4.59, 0, 1.89, 0.39, ink, 12);
  w.drum(2.01, 4.33, 0, 1.83, 0.19, feed, 12);
  for (let i = -1; i <= 1; i++)
    w.box(2.01 + 0.66 * i, 4.04, 0.52 * i, 1.42, 0.43, 0.78, i ? steel : primer, 0.86 * i, 0.11 * i);
  w.markSpinRange(crane, SPIN_PART.CRANE_Y, 0, 0);
  w.box(0, 0.69, 3.48, 9.36, 0.96, 0.55, ink);
  for (let i = 0; i < 12; i++) w.plate(0.74 * (i - 5.5), 0.71, 3.769, 0.51, 0.54, brass);
}

function pianoPedal(w: Workshop) {
  w.foot(6.36, 3.94);
  for (const s of sides) {
    w.box(2.66 * s, 2.49, -0.47, 0.49, 4.75, 0.84, iron);
    hub(w, 2.13 * s, 4.69, -0.17, 0.53, 0.55, brass);
    w.beam([2.01 * s, 4.61, 0.18], [2.01 * s, 2.84, 0.18], 0.12, steel);
    w.box(2.17 * s, 1.84, 0.06, 0.19, 2.46, 1.73, copper);
  }
  w.box(0, 4.79, -0.61, 5.69, 0.53, 0.56, steel);
  w.box(0, 1.86, -0.22, 4.43, 2.63, 1.03, primer);
  w.plate(0, 2.68, 0.303, 3.93, 0.63, cedar);
  w.box(0, 1.47, 0.81, 4.67, 0.24, 1.54, ink);
  for (let i = 0; i < 21; i++) {
    const x = 0.2 * (i - 10);
    w.plate(x, 1.61, 0.92, 0.179, 1.18, porcelain, true);
    if (i % 7 !== 2 && i % 7 !== 6) w.box(x + 0.093, 1.69, 0.62, 0.111, 0.15, 0.62, ink);
  }
  for (let i = -1; i <= 1; i++) w.box(0.43 * i, 0.49, 1.04, 0.21, 0.18, 1.33, brass, 0, 0, 0.18);
  w.box(0, 3.28, -0.22, 4.74, 0.23, 1.23, cedar);
  w.box(0.56, 3.45, -0.04, 1.41, 0.15, 0.79, canvas, -0.22);
}

// 04. An exposed spoked capstan below a glazed cab. Both halves of
// the free span share the same drive and graduated lift indicator.
function tideDrum(w: Workshop) {
  w.foot(10.54, 6.58);
  w.course(0, 0.17, -1.38, 9.86, 6.33, 3.14, 0.44, primer);
  w.course(0, 6.5, -1.33, 10.23, 0.52, 3.85, 0.29, vermilion);
  w.course(0, 7.02, -1.36, 9.28, 1.71, 3.29, 0.46, glass);
  w.course(0, 8.73, -1.36, 9.97, 0.39, 3.71, 0.28, canvas);
  for (let i = -3; i <= 3; i++) w.box(1.31 * i, 7.87, 0.32, 0.17, 1.72, 0.19, teal);
  w.mast(3.64, 9.12, -1.27, 1.98);
  for (const s of sides) {
    const x = 4.15 * s;
    w.box(x, 3.45, 1.02, 1.22, 6.56, 1.81, teal);
    w.plate(x, 3.5, 1.94, 0.79, 5.91, ink);
    for (let i = -4; i <= 4; i++)
      w.plate(x, 3.49 + 0.62 * i, 1.96, i % 2 ? 0.36 : 0.67, 0.27, i === 0 ? pilot : canvas);
    w.beam([x, 0.26, 2.76], [x, 3.34, 1.21], 0.44, iron);
    w.box(x, 6.92, 1.05, 0.61, 0.48, 0.55, chase);
  }
  hub(w, 0, 3.45, 0.79, 2.82, 1.73, iron, 18);
  for (let i = 0; i < 4; i++) hub(w, 0, 3.45, 0.48 + i * 0.29, 2.96, 0.24, i % 2 ? copper : steel, 18);
  hub(w, 0, 3.45, 1.66, 3.14, 0.42, roadGold, 18);
  hub(w, 0, 3.45, 1.91, 2.72, 0.14, ink, 18);
  const wheel = w.vertexCount;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    w.box(1.74 * Math.sin(a), 3.45 + 1.74 * Math.cos(a), 2.22, 0.41, 2.23, 0.34, i ? steel : light, 0, -a);
    hub(w, 2.43 * Math.sin(a), 3.45 + 2.43 * Math.cos(a), 2.45, 0.17, 0.17, brass, 6);
  }
  w.markSpinRange(wheel, SPIN_PART.TURBINE_Z, 0, 3.45);
  hub(w, 0, 3.45, 2.19, 1.11, 0.63, vermilion, 12);
  hub(w, 0, 3.45, 2.59, 0.71, 0.36, steel, 8);
}

function saucerCart(w: Workshop) {
  wagon(w, 5.82, 2.86, 0.51, teal);
  for (const s of sides) {
    w.box(s * 2.38, 2.56, -0.75, 0.22, 2.64, 0.25, iron);
    w.beam([s * 2.38, 2.61, -0.75], [s * 2.38, 3.7, 1.21], 0.13, steel);
  }
  for (let i = -3; i <= 3; i++) {
    w.box(i * 0.88, 3.94, 0, 0.875, 0.19, 3.31, i % 2 ? canvas : teal, 0, 0, 0.15);
    w.box(i * 0.88, 3.55, 1.55, 0.873, 0.41, 0.19, i % 2 ? canvas : teal);
  }
  for (let i = 0; i < 6; i++) w.drum(-1.72, 1.36 + 0.14 * i, 0.29, 0.67, 0.14, porcelain, 10, 0.42);
  w.drum(-1.72, 2.16, 0.29, 0.51, 0.052, cold, 10);
  for (const x of [-0.29, 1.14, 1.85]) {
    const z = x > 1.5 ? -0.45 : 0.37;
    w.drum(x, 1.57, z, 0.66, 0.61, roadGold, 9);
    w.drum(x, 1.88, z, 0.67, 0.12, brass, 9);
    w.plate(x, 1.95, z, 0.63, 0.27, vermilion, true);
  }
}

// 05. The opened kitchen floor. Two scrolls carry the coast past the
// armature, with the empty garden framed by a patch of lifted lino.
function floorChart(w: Workshop) {
  w.foot(11.64, 8.39);
  w.course(0, 0.17, 0, 10.83, 1.47, 7.94, 0.33, teal);
  for (let i = -4; i <= 4; i++)
    for (let j = -3; j <= 3; j++) {
      if (Math.abs(i) < 4 && Math.abs(j) < 3) continue;
      w.plate(i * 1.14, 1.653, j * 1.07, 1.12, 1.05, (i + j) % 2 ? canvas : vermilion, true);
    }
  w.box(0, 1.69, 0, 7.82, 0.12, 5.68, canvas);
  for (const s of sides) {
    spool(w, 0, 2.14, 2.85 * s, 0.48, 7.97, porcelain);
    w.box(4.52 * s, 2.04, 0, 0.83, 0.76, 4.28, primer);
    for (let i = -2; i <= 2; i++) w.plate(4.52 * s, 2.44, i * 0.71, 0.58, 0.22, i === 0 ? pilot : brass, true);
  }
  for (let i = -6; i <= 6; i++) {
    const x = 0.56 * i,
      reach = 1.61 + 0.49 * Math.cos(2 * i) + 0.61 * Math.sin(i);
    w.plate(x, 1.759, -1.34 + reach * 0.5, 0.568, reach, glass, true);
    w.plate(x, 1.77, -1.34 + reach, 0.56, 0.11, teal, true);
  }
  w.plate(1.36, 1.78, 1.1, 1.64, 1.32, vermilion, true);
  w.plate(1.36, 1.79, 1.1, 1.43, 1.12, porcelain, true);
  w.box(0, 4.21, -3.36, 0.68, 5.48, 0.68, iron);
  for (const s of sides) w.beam([s * 3.91, 1.83, -3.53], [0, 5.81, -3.36], 0.32, copper);
  w.box(0, 6.37, -1.14, 0.79, 0.61, 5.37, tangerine);
  hub(w, 0, 6.37, 1.15, 0.62, 0.88, steel);
  const arm = w.vertexCount;
  w.box(0, 5.36, 1.1, 0.32, 2.34, 0.37, ink);
  w.drum(0, 3.35, 1.1, 0.34, 2.13, roadGold, 6);
  w.drum(0, 2.08, 1.1, 0.34, 0.56, cedar, 6, 0.071);
  w.drum(0, 4.38, 1.1, 0.68, 0.61, brass);
  w.markSpinRange(arm, SPIN_PART.PENDULUM, 0, 6.37);
}

// A short wheelbase lets all seven buses tuck into the two market ranks.
function marketBus(w: Workshop) {
  wagon(w, 6.14, 2.68, 0.48, vermilion);
  w.course(0, 1.22, 0, 5.91, 1.87, 2.44, 0.31, teal);
  w.course(0, 3.09, 0, 6.27, 0.19, 2.69, 0.36, canvas);
  for (const s of sides) {
    w.box(0, 1.62, 1.24 * s, 5.38, 0.14, 0.084, roadGold);
    for (let i = -2; i <= 2; i++) w.box(i * 1.04, 2.39, s * 1.23, 0.89, 1.06, 0.12, i === 2 ? amber : glass);
    w.box(2.96, 1.39, 0.66 * s, 0.14, 0.28, 0.51, light);
    w.box(-2.99, 1.5, 0.66 * s, 0.11, 0.35, 0.55, vermilion);
  }
  w.box(2.94, 2.52, 0, 0.09, 0.92, 1.88, glass);
  w.vent(-0.93, 3.28, 0, 1.97, 1.46);
  w.box(1.54, 3.81, 0, 1.88, 1.09, 0.27, ink);
  for (let i = 0; i < 4; i++) w.plate(0.96 + i * 0.37, 3.81, 0.149, 0.21, 0.58, i === 0 ? chase : light);
  w.box(-2.39, 3.92, 0, 0.093, 1.34, 0.093, brass);
  w.box(-1.92, 4.29, 0, 0.93, 0.58, 0.093, vermilion);
  w.box(-1.82, 4.29, 0, 0.14, 0.58, 0.11, canvas);
}

// 06. The kitchen can read this foundation at a glance from any corner.
// The test dial and the oversized disconnect sit on the back edge.
function whiteFeet(w: Workshop) {
  w.foot(10.82, 10.34);
  w.course(0, 0.17, 0, 9.67, 0.31, 9.34, 0.48, steel);
  w.plate(0, 0.49, 0, 7.69, 7.42, concrete, true);
  for (const sx of sides)
    for (const sz of sides) {
      const x = 3.83 * sx,
        z = 3.63 * sz;
      w.box(x, 1.07, z, 2.29, 1.18, 2.28, chalk);
      w.drum(x, 1.93, z, 1.05, 0.6, iron, 8);
      w.drum(x, 2.36, z, 0.73, 0.44, tangerine, 8);
      w.drum(x, 2.72, z, 0.97, 0.34, chalk);
      w.drum(x, 2.91, z, 0.47, 0.06, ink, 6);
      w.plate(x, 1.1, z + 1.15, 1.66, 0.29, teal);
      for (let i = 0; i < 3; i++) w.plate((0.52 + i * 0.76) * sx, 0.502, z, 0.38, 0.41, i ? chalk : roadGold, true);
    }
  w.drum(0, 0.6, 0, 2.42, 0.19, ink, 16);
  w.drum(0, 0.73, 0, 2.18, 0.14, porcelain, 16);
  w.drum(0, 0.82, 0, 1.99, 0.06, teal, 16);
  for (const s of sides) {
    w.box(s * 1.72, 2.37, -3.88, 0.52, 3.78, 0.74, iron);
    w.box(s * 1.72, 4.43, -3.88, 0.71, 0.39, 0.89, pilot);
    w.drum(2.84 * s, 1.02, 0.73, 0.36, 1.04, copper);
    w.beam([2.84 * s, 1.29, 0.73], [2.84 * s, 2.62, -0.79], 0.21, steel);
  }
  w.box(0, 2.62, -0.79, 6.17, 0.41, 0.43, vermilion);
  w.box(0, 3.63, -3.93, 3.41, 1.52, 0.56, steel);
  hub(w, 0, 3.89, -3.42, 1.48, 0.52, brass, 14);
  hub(w, 0, 3.89, -3.12, 1.31, 0.11, ink, 14);
  const pen = w.vertexCount;
  w.box(0, 4.34, -2.99, 0.17, 1.38, 0.11, light);
  w.markSpinRange(pen, SPIN_PART.PENDULUM, 0, 3.89);
  hub(w, 0, 3.89, -2.86, 0.28, 0.46, tangerine, 8);
}

function gasketIron(w: Workshop) {
  w.drum(0, 0.55, 0, 2.65, 1.12, primer, 12, 2.93);
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    w.box(2.73 * Math.sin(a), 0.53, 2.73 * Math.cos(a), 0.98, 0.36, 0.18, feed, a);
  }
  w.drum(0, 1.12, 0, 2.81, 0.33, iron, 14);
  const ironTop = w.vertexCount;
  w.drum(0, 1.42, 0, 3.16, 0.36, steel, 18);
  w.drum(0, 1.63, 0, 3.04, 0.11, ink, 18);
  w.drum(0, 1.79, 0, 2.54, 0.23, brass, 18, 2.68);
  w.drum(0, 1.92, 0, 2.37, 0.09, canvas, 18, 2.54);
  for (let i = 0; i < 6; i++) {
    const a = (i * Math.PI) / 3;
    const x = Math.sin(a) * 1.72,
      z = Math.cos(a) * 1.72;
    w.drum(x, 1.98, z, 0.39, 0.06, ink, 8);
    w.drum(x, 2.17, z, 0.18, 0.43, roadGold, 6);
    w.drum(x * 0.56, 1.99, z * 0.56, 0.12 + 0.08 * (i % 2), 0.06, brass, 6);
    w.box(2.89 * Math.sin(a), 1.73, 2.89 * Math.cos(a), 0.21, 0.12, 0.41, vermilion, a);
  }
  w.markSpinRange(ironTop, SPIN_PART.RADAR_Y, 0, 0);
  w.box(0, 2.05, 0, 0.81, 0.23, 0.73, roadGold, 0.24);
}

// 07. Five paper paths descend from one drum onto the composing desk.
// The white lamp on the right has a single brick jammed under its switch.
function streetPress(w: Workshop) {
  wagon(w, 10.46, 5.06, 0.93, teal);
  w.course(0, 1.67, -0.74, 9.74, 4.47, 3.08, 0.52, primer);
  w.course(0, 6.14, -0.76, 10.15, 0.37, 3.49, 0.51, roadGold);
  for (const s of sides) {
    w.box(4.27 * s, 4.91, 0.33, 0.68, 5.97, 1.23, tangerine);
    w.box(4.27 * s, 7.96, 0.33, 0.86, 0.39, 1.46, steel);
    w.vent(4.26 * s, 6.51, -1.52, 1.21, 1.04);
  }
  spool(w, 0, 7.27, 0.18, 0.88, 8.41, canvas);
  w.box(0, 2.31, 1.76, 9.64, 0.44, 2.45, cedar);
  for (let i = -2; i <= 2; i++) {
    const x = 1.48 * i;
    w.box(x, 4.83, 1.12, 1.27, 4.85, 0.11, canvas);
    w.box(x, 2.63, 2.06, 1.27, 0.11, 1.94, porcelain);
    w.plate(x - 0.42, 4.88, 1.19, 0.14, 4.53, teal);
    for (let j = 0; j < 8; j++)
      w.plate(x + 0.11, 2.95 + 0.49 * j, 1.202, 0.57 + 0.23 * ((j + i) % 2), 0.121, j === 2 ? vermilion : ink);
    w.box(x, 6.52, 1.41, 1.43, 0.93, 0.74, brass);
    hub(w, x, 6.52, 1.86, 0.33, 0.24, ink, 8);
    hub(w, x, 6.52, 2.01, 0.19, 0.09, chase, 8);
    const striker = w.vertexCount;
    w.box(x, 4.91, 1.41, 1.29, 0.54, 0.44, iron);
    w.plate(x, 4.91, 1.64, 1.03, 0.19, feed);
    w.markSpinRange(striker, SPIN_PART.BOB_Y, x, 4.91);
  }
  w.drum(4.2, 3.89, 2.26, 0.15, 2.72, steel, 6);
  w.drum(4.2, 5.41, 2.26, 0.47, 0.63, light, 8, 0.63);
  w.box(4.2, 2.89, 2.43, 1.18, 0.65, 0.73, vermilion, -0.17);
  w.box(4.2, 3.35, 2.51, 0.33, 0.24, 0.66, ink, 0, 0, 0.37);
}

function fishScale(w: Workshop) {
  w.foot(5.97, 5.39);
  w.course(0, 0.17, 0.54, 5.31, 0.39, 3.74, 0.31, iron);
  w.plate(0, 0.57, 0.54, 4.94, 3.31, brass, true);
  for (const s of sides) {
    w.box(s * 2.49, 1.72, -1.73, 0.46, 3.19, 0.62, teal);
    for (let i = -2; i <= 2; i++) w.plate(2.09 * s, 0.586, 0.54 + 0.63 * i, 0.49, 0.28, ink, true);
  }
  w.box(0, 3.16, -1.73, 5.83, 0.74, 0.84, vermilion);
  w.box(0, 3.68, -1.72, 6.19, 0.19, 1.28, steel);
  for (let i = -2; i <= 2; i++) w.plate(i * 1.04, 3.16, -1.29, 0.75, 0.27, chase);
  w.drum(0.41, 0.63, 0.54, 1.24, 0.09, teal, 8, 1.24, 0.51);
  for (const s of sides) w.box(-1.01, 0.63, 0.54 + 0.24 * s, 0.91, 0.13, 0.32, teal, -s * 0.65);
  w.drum(1.01, 0.71, 0.47, 0.146, 0.09, porcelain, 6);
}

// 08. The roll book is a bank of nine worn tractor gauges. The bell
// above the slate and the needles move independently of the crossing.
function rollCall(w: Workshop) {
  w.foot(10.07, 4.68);
  for (const s of sides) {
    w.box(4.23 * s, 3.45, 0, 0.58, 6.72, 1.16, primer);
    w.beam([4.21 * s, 0.28, 1.93], [4.21 * s, 3.71, 0.38], 0.32, steel);
    w.box(4.22 * s, 5.63, 0.73, 0.51, 1.58, 0.41, amber);
    w.beam([4.62 * s, 6.73, 0], [0, 9.49, 0], 0.44, teal);
    w.box(1.46 * s, 7.41, 0, 0.24, 1.98, 0.39, cedar);
  }
  w.box(0, 3.94, 0, 8.35, 5.88, 0.62, cedar);
  w.plate(0, 3.97, 0.33, 7.65, 5.43, ink);
  w.box(0, 1.19, 0.59, 8.37, 0.28, 0.74, roadGold);
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++) {
      const x = i * 2.49,
        y = 4.11 + 1.69 * j;
      hub(w, x, y, 0.47, 0.77, 0.24, copper, 10);
      hub(w, x, y, 0.63, 0.64, 0.09, canvas, 10);
      for (let k = -1; k <= 1; k++)
        w.box(
          x + k * 0.39,
          y + 0.43 - Math.abs(k) * 0.16,
          0.692,
          0.094,
          0.19,
          0.067,
          k === 1 ? vermilion : ink,
          0,
          -k * 0.76
        );
      const needle = w.vertexCount;
      w.beam([x, y, 0.77], [x + 0.093 * (i + j), y + 0.36, 0.77], 0.108, vermilion);
      w.markSpinRange(needle, SPIN_PART.PENDULUM, x, y);
      w.plate(x + 1.01, y + 0.29, 0.38, 0.23, 0.44, pilot);
      w.plate(x + 1.01, y - 0.16, 0.38, 0.32, 0.11, chalk);
    }
  w.box(0, 8.49, 0, 3.46, 0.28, 0.41, roadGold);
  const bell = w.vertexCount;
  w.drum(0, 7.95, 0.27, 0.51, 1.01, brass, 10, 0.86);
  w.drum(0, 7.43, 0.27, 0.91, 0.25, roadGold, 10, 1.02);
  w.drum(0, 7.13, 0.27, 0.18, 0.44, iron, 6);
  w.markSpinRange(bell, SPIN_PART.PENDULUM, 0, 8.48);
}

function onlyAxle(w: Workshop) {
  w.foot(5.31, 3.64);
  w.box(0, 2.51, -1.17, 4.86, 4.65, 0.49, teal);
  w.plate(0, 2.52, -0.91, 4.36, 4.14, ink);
  for (const s of sides) {
    w.box(2.25 * s, 2.46, 0.21, 0.29, 4.58, 2.31, tangerine, s * 0.16);
    w.box(1.52 * s, 1.38, -0.35, 0.42, 2.41, 0.64, brass);
    w.addCylinder(1.49 * s, 2.67, -0.23, 0.88, 0.88, 0.61, 12, { ...steel, axis: 'x' });
    w.box(1.46 * s, 4.12, -0.55, 0.61, 0.28, 0.21, light);
  }
  w.box(0, 4.81, -0.15, 5.19, 0.32, 2.72, teal);
  spool(w, 0, 2.67, -0.23, 0.38, 3.92, steel);
  w.box(0, 2.85, 0.11, 2.44, 0.071, 0.12, chase);
  w.box(0, 1.32, -0.41, 2.14, 0.61, 0.36, canvas);
  w.plate(0, 1.34, -0.211, 1.44, 0.16, primer);
  w.box(0, 0.32, -0.14, 4.74, 0.38, 2.73, iron);
}

// 09. A yellow jib raises the advertising board clear of the passing
// recess. The graduated beam still ends at the school driver's white post.
function passingGauge(w: Workshop) {
  w.foot(11.51, 5.98);
  w.course(-3.68, 0.17, -0.72, 3.49, 1.31, 3.84, 0.38, primer);
  for (const s of sides) {
    w.beam([-3.71 + s * 1.29, 1.35, -0.81], [-3.71 + s * 0.56, 7.95, -0.81], 0.53, roadGold);
    w.beam([-3.71, 1.36, -0.81 + s * 1.39], [-3.71, 7.95, -0.81], 0.44, tangerine);
  }
  for (let i = 0; i < 4; i++) w.box(-3.7, 2.38 + i * 1.46, -0.81, 2.06 - i * 0.24, 0.27, 1.72, iron);
  w.box(-3.71, 8.17, -0.81, 1.89, 0.79, 2.21, teal);
  w.box(-3.71, 9.34, -0.81, 0.52, 1.92, 0.46, roadGold);
  w.box(-3.71, 10.44, -0.81, 0.32, 0.48, 0.37, beacon);
  w.beam([-3.71, 10.16, -0.81], [3.68, 8.14, -0.81], 0.16, steel);
  w.box(0.14, 7.98, -0.81, 8.93, 0.61, 1.14, roadGold);
  for (const x of [0.24, 3.98]) {
    hub(w, x, 7.89, -0.81, 0.56, 1.26, iron);
    hub(w, x, 7.89, -0.13, 0.31, 0.18, copper);
  }
  const board = w.vertexCount;
  for (const x of [0.24, 3.98]) w.box(x, 6.76, -0.68, 0.11, 2.43, 0.14, steel);
  w.box(2.11, 4.67, -0.66, 5.94, 2.57, 0.31, teal);
  w.plate(2.11, 4.67, -0.492, 5.56, 2.21, canvas);
  hub(w, 0.4, 4.67, -0.39, 0.87, 0.16, tangerine);
  hub(w, 0.4, 4.67, -0.27, 0.58, 0.14, roadGold);
  for (let i = 0; i < 3; i++) w.box(2.07 + i, 4.62, -0.39, 0.53, 1.76, 0.14, i ? vermilion : primer, 0, -0.34);
  w.markSpinRange(board, SPIN_PART.PENDULUM, 2.11, 7.89);
  w.box(4.98, 2.21, 2.18, 0.63, 4.12, 0.81, chalk);
  w.box(4.98, 3.51, 2.18, 0.71, 0.64, 0.94, vermilion);
  w.box(4.98, 4.36, 2.18, 0.61, 0.23, 0.74, chase);
  w.box(0, 1.06, 2.18, 10.42, 0.72, 0.39, roadGold);
  for (let i = -9; i <= 9; i++) w.plate(i * 0.498, 1.11, 2.39, 0.16, i % 3 ? 0.27 : 0.55, ink);
  hub(w, -4.69, 1.06, 2.16, 0.84, 0.91, vermilion, 12);
  hub(w, -4.69, 1.06, 2.67, 0.48, 0.19, steel, 8);
}

function loft(w: Workshop) {
  w.foot(5.82, 3.78);
  for (const s of sides) {
    w.box(s * 2.25, 1.06, 0, 0.36, 1.84, 0.49, iron);
    w.box(1.47 * s, 4.83, 0, 3.24, 0.21, 3.24, teal, 0, -s * 0.34);
  }
  w.box(0, 2.98, 0, 5.32, 2.62, 2.76, cedar);
  for (let row = 0; row < 2; row++) {
    const y = 2.41 + row * 1.18;
    w.box(0, y - 0.49, 1.61, 5.45, 0.14, 0.78, canvas);
    for (let i = -1.5; i < 2; i++) {
      const x = i * 1.26;
      hub(w, x, y, 1.38, 0.44, 0.11, ink, 8);
      const bird = w.vertexCount;
      w.drum(x, y - 0.15, 1.64, 0.21, 0.39, row === 1 && i === 0.5 ? chalk : steel, 6, 0.29, 1.61);
      w.drum(x + 0.085, y + 0.11, 1.87, 0.16, 0.27, porcelain, 6);
      w.box(x + 0.085, y + 0.08, 2.09, 0.13, 0.094, 0.22, roadGold);
      w.markSpinRange(bird, SPIN_PART.BOB_Y, x, y);
    }
  }
  w.box(-1.06, 1.09, 1.42, 1.29, 0.76, 0.41, vermilion);
  w.plate(-1.06, 1.09, 1.64, 0.91, 0.52, porcelain);
  w.plate(-1.06, 1.09, 1.65, 0.19, 0.18, teal);
}

// The long axis of each road marking is local +Z. Keep every stroke
// a single upward-facing quad, including the converging false tracks.
function stripe(w: Workshop, x0: number, z0: number, x1: number, z1: number, width: number, m: Paint, y = 0.037) {
  const k = (width * 0.5) / Math.hypot(x1 - x0, z1 - z0);
  const dx = (z1 - z0) * k,
    dz = (x0 - x1) * k;
  w.addQuad([x0 - dx, y, z0 - dz], [x1 - dx, y, z1 - dz], [x1 + dx, y, z1 + dz], [x0 + dx, y, z0 + dz], m);
}

// Brass letters from three old storefronts, ready for the press.
function letterBlock(w: Workshop) {
  w.box(0, 0.25, 0, 2.19, 0.51, 1.67, primer);
  w.box(0, 0.62, 0, 2.06, 0.3, 1.55, brass);
}

export const rustbornChapterWorks: Record<string, (w: Workshop) => void> = {
  surveyBed,
  jarMachine,
  openSun,
  photoPair,
  sortingRail,
  pianoPedal,
  tideDrum,
  saucerCart,
  floorChart,
  marketBus,
  lastBus(w) {
    marketBus(w);
    w.drum(2.12, 1.93, 1.43, 0.32, 0.087, primer);
    w.drum(2.12, 2.08, 1.43, 0.2, 0.23, cedar);
    // The final destination is a little house seen in the rear mirror.
    for (const s of sides) w.box(1.54 + s * 0.23, 3.97, -0.21, 0.61, 0.11, 0.13, light, 0, -s * 0.64);
    w.box(1.54, 3.65, -0.21, 0.72, 0.43, 0.13, canvas);
    w.box(1.54, 3.58, -0.29, 0.18, 0.29, 0.09, teal);
  },
  whiteFeet,
  gasketIron,
  streetPress,
  fishScale,
  rollCall,
  onlyAxle,
  passingGauge,
  loft,

  tools(w) {
    w.box(-0.41, 0.13, 0, 0.16, 0.16, 2.11, cedar);
    w.box(-0.41, 0.15, 0.95, 0.58, 0.18, 0.18, roadGold);
    w.box(-0.41, 0.18, -1.14, 0.74, 0.14, 0.78, steel, 0, 0, 0.16);
    w.box(0.48, 0.14, -0.31, 0.13, 0.14, 1.89, tangerine, 0.28);
    w.box(0.75, 0.23, 0.57, 1.04, 0.32, 0.45, brass, 0.28);
    w.box(0.81, 0.16, 0.79, 0.95, 0.23, 0.19, primer, 0.28);
  },
  frostPhone(w) {
    w.box(0, 0.84, 0, 0.21, 1.71, 0.28, iron);
    w.box(0, 1.84, 0, 1.39, 1.67, 0.51, teal);
    w.box(0, 2.77, 0.11, 1.65, 0.22, 0.94, cold);
    w.box(-0.4, 1.88, 0.43, 0.21, 0.87, 0.27, ink);
    for (const s of sides) w.box(-0.4, 1.88 + s * 0.43, 0.49, 0.39, 0.24, 0.51, iron);
    w.plate(0.21, 2.18, 0.27, 0.51, 0.29, mint);
    w.plate(0.21, 1.65, 0.27, 0.44, 0.54, steel);
    for (let i = -1; i <= 1; i++) w.drum(i * 0.46, 2.57, 0.51, 0.112, 0.53 - 0.14 * i, chalk, 4, 0.024);
  },
  taggedFence(w) {
    for (let i = 0; i < 4; i++)
      w.box(0, 0.14 + i * 0.21, 0, 2.96 - i * 0.16, 0.197, 0.93, i % 2 ? steel : primer, 0.057 * i);
    for (const s of sides) w.box(0.76 * s, 0.47, 0, 0.16, 0.97, 1.13, ink);
    w.plate(0.14, 0.971, 0.06, 0.71, 0.59, canvas, true);
    w.plate(0.14, 0.979, 0.06, 0.21, 0.42, vermilion, true);
  },
  cheese(w) {
    w.drum(-0.49, 0.26, -0.21, 0.69, 0.51, roadGold);
    w.drum(-0.49, 0.55, -0.21, 0.71, 0.081, canvas);
    hub(w, 0.64, 0.53, 0.34, 0.54, 0.47, brass, 8);
    hub(w, 0.64, 0.53, 0.59, 0.41, 0.061, roadGold, 8);
    w.plate(0.64, 0.53, 0.632, 0.31, 0.18, vermilion);
  },
  lunchStack(w) {
    w.box(0, 0.17, 0, 2.53, 0.37, 1.58, cedar);
    for (let i = 0; i < 7; i++) {
      const x = i % 2 ? 0.53 : -0.53,
        y = 0.52 + Math.floor(i / 2) * 0.32;
      w.box(x, y, 0.02, 0.89, 0.31, 1.11, i % 3 ? canvas : porcelain);
      w.box(x, y, 0.02, 0.16, 0.34, 1.14, vermilion);
    }
  },
  flagWarden(w) {
    for (const s of sides) w.box(0.19 * s, 0.36, 0, 0.24, 0.78, 0.31, iron);
    w.box(0, 1.07, 0, 0.78, 0.83, 0.54, tangerine);
    w.plate(0, 1.07, 0.28, 0.74, 0.15, chalk);
    w.drum(0, 1.62, 0, 0.31, 0.43, primer, 6);
    w.drum(0, 1.86, 0, 0.28, 0.23, roadGold, 6, 0.48);
    w.beam([0.34, 1.32, 0], [0.81, 1.66, 0], 0.19, teal);
    const flag = w.vertexCount;
    w.box(0.78, 1.91, 0, 0.078, 1.82, 0.079, cedar);
    w.box(0.31, 2.42, 0, 0.94, 0.62, 0.09, chalk);
    w.markSpinRange(flag, SPIN_PART.PENDULUM, 0.78, 1.56);
  },
  looseType(w) {
    letterBlock(w);
    for (const s of sides) w.box(0.71 * s, 0.86, 0, 0.28, 0.21, 1.32, ink);
    w.box(0, 0.86, 0, 1.79, 0.19, 0.24, ink, 0.71);
  },
  depotType(w) {
    letterBlock(w);
    for (const s of sides) {
      w.box(0.68 * s, 0.86, 0, 0.28, 0.21, 1.34, ink);
      w.box(0, 0.86, 0.54 * s, 1.09, 0.21, 0.26, ink);
    }
  },
  towerType(w) {
    letterBlock(w);
    w.box(0.68, 0.86, 0, 0.28, 0.21, 1.34, ink);
    for (let i = -1; i <= 1; i++) w.box(-0.1, 0.86, 0.54 * i, i ? 1.31 : 1.09, 0.21, 0.25, ink);
  },
  redBoard(w) {
    w.box(0, 0.16, 0, 0.84, 0.34, 0.79, ink);
    w.box(0, 0.94, 0, 0.14, 1.47, 0.19, steel);
    hub(w, 0, 1.68, 0.08, 0.72, 0.18, chalk, 8);
    hub(w, 0, 1.68, 0.21, 0.63, 0.13, vermilion, 8);
    w.plate(0, 1.68, 0.29, 0.84, 0.22, light);
  },
  tidePost(w) {
    w.box(0, 0.82, 0, 0.33, 1.83, 0.31, teal);
    for (let i = 0; i < 4; i++) w.box(0, 0.24 + i * 0.39, 0, 0.39, 0.18, 0.34, chalk);
    w.box(0, 1.78, 0, 0.54, 0.19, 0.51, iron);
    w.box(0, 1.97, 0, 0.32, 0.24, 0.34, mint);
  },
  roadWink(w) {
    w.box(0, 0.22, 0, 0.82, 0.49, 0.69, ink);
    w.box(0, 0.87, 0, 0.34, 1.16, 0.32, roadGold);
    w.box(0, 1.31, 0, 0.53, 0.43, 0.41, iron);
    w.plate(0, 1.31, 0.22, 0.36, 0.25, chase);
  },
  marketFlag(w) {
    w.box(0, 0.19, 0, 0.72, 0.4, 0.71, primer);
    w.box(0, 1.37, 0, 0.11, 2.69, 0.13, brass);
    const fabric = w.vertexCount;
    w.box(0.57, 2.23, 0, 1.09, 0.72, 0.087, vermilion);
    w.box(0.75, 2.23, 0, 0.18, 0.71, 0.12, canvas);
    w.markSpinRange(fabric, SPIN_PART.PENDULUM, 0, 2.42);
  },

  skids(w) {
    for (const s of sides) {
      stripe(w, s * 0.79, -2.41, s * 0.79 + 0.31, 1.11, 0.22, rubber);
      stripe(w, s * 0.79 + 0.31, 1.11, s * 0.79 + 0.59, 2.24, 0.23, rubber);
    }
  },
  ruts(w) {
    for (const s of sides) {
      w.plate(1.27 * s, 0.032, 0, 0.51, 5.23, rubber, true);
      for (let i = -2; i <= 2; i++) stripe(w, 0.94 * s, i * 1.03, 1.58 * s, i * 1.03 + 0.26, 0.21, primer, 0.045);
    }
  },
  fallenSlats(w) {
    for (let i = -1; i <= 1; i++) {
      const z = i * 1.43;
      stripe(w, -1.53, z - 0.31, 1.47, z + 0.16, 0.26, cedar);
      stripe(w, -1.4, z + 0.32, 1.53, z + 0.69, 0.26, copper);
      for (const s of sides) w.plate(s * 1.13, 0.046, z + 0.19 * s + 0.19, 0.23, 1.16, steel, true);
    }
  },
  looseBolts(w) {
    for (let i = -2; i <= 2; i++) {
      const x = 0.57 * Math.sin(i * 4),
        z = i * 0.96;
      stripe(w, x - 0.28, z - 0.21, x + 0.18, z + 0.17, 0.19, steel);
      w.plate(x + 0.18, 0.045, z + 0.17, 0.39, 0.36, brass, true);
      w.plate(x + 0.18, 0.057, z + 0.17, 0.16, 0.14, ink, true);
    }
  },
  tariff(w) {
    for (let i = 0; i < 12; i++)
      w.plate(i % 2 ? 0.56 : -0.56, 0.036, (Math.floor(i / 2) - 2.5) * 0.71, 0.86, 0.38, i % 3 ? roadGold : ink, true);
  },
  keyboard(w) {
    w.plate(0, 0.029, 0, 1.74, 4.21, ink, true);
    for (let i = -3; i <= 3; i++) {
      w.plate(0, 0.041, i * 0.59, 1.58, 0.53, canvas, true);
      if (i !== -1 && i !== 3) w.plate(0.39, 0.053, i * 0.59 + 0.29, 0.81, 0.27, ink, true);
    }
  },
  carbon(w) {
    w.plate(0, 0.038, 0, 1.15, 2.74, canvas, true);
    for (let i = -2; i <= 2; i++) {
      w.plate(-0.39, 0.048, i * 0.46, 0.14, 0.16, ink, true);
      w.plate(0.13, 0.046, i * 0.46, i % 2 ? 0.44 : 0.62, 0.14, i === 2 ? vermilion : teal, true);
    }
  },
  scatter(w) {
    for (let i = -3; i <= 3; i++) stripe(w, 0.26 * i, -2.63, 0.98 * i, 2.63, 0.18, i % 2 ? primer : rubber);
  },
  chalk(w) {
    w.plate(-0.81, 0.032, 0, 0.19, 5.02, chalk, true);
    for (let i = 0; i < 4; i++) {
      const z = -1.84 + 1.23 * i,
        r = 0.55 - 0.083 * i;
      w.plate(0.26, 0.037, z, r * 1.5, r * 2, chalk, true);
      w.plate(0.26, 0.04, z, r * 2, r * 1.5, chalk, true);
      w.plate(0.26, 0.051, z, r, r, iron, true);
    }
  },
  fishStamp(w) {
    for (const s of sides) {
      stripe(w, 0, 1.48, s * 0.77, 0.21, 0.29, brass);
      stripe(w, s * 0.77, 0.21, -s * 0.71, -1.31, 0.27, brass);
    }
    w.plate(0.14, 0.048, 0.63, 0.22, 0.22, chalk, true);
  },
  pullout(w) {
    for (const s of sides) {
      w.plate(1.52 * s, 0.037, 0, 0.21, 4.56, chalk, true);
      for (const t of sides) w.plate(s * 1.01, 0.039, 2.18 * t, 0.87, 0.21, chalk, true);
    }
    for (let i = -1; i <= 1; i++) w.plate(0, 0.032, i * 0.81, 1.91, 0.31, roadGold, true);
  },
  measure(w) {
    w.plate(0, 0.031, 0, 0.66, 5.43, roadGold, true);
    for (let i = -5; i <= 5; i++) w.plate(-0.086, 0.049, i * 0.51, i % 3 ? 0.19 : 0.47, 0.134, ink, true);
  },
  braid(w) {
    for (const s of sides)
      for (let i = -3; i < 3; i++) {
        const x = i % 2 ? 0.43 * s : -0.43 * s;
        stripe(w, x, i * 0.84, -x, (i + 1) * 0.84, 0.13, s < 0 ? cold : chalk, s < 0 ? 0.034 : 0.039);
      }
  },
};
