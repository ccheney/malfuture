import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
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
  moss,
  paint,
  porcelain,
  steel,
  type Paint,
  type Workshop,
} from '../../environment/workshop.js';

// The same ochre trusses, punched enamel panels and rolled rims turn up in the
// houses as in the works. Blue belongs to water, time cards and tram tickets.
const sides = [-1, 1];
const enamel = paint([0.81, 0.147, 0.062], 0, 0, 0.28);
const oxide = paint([0.43, 0.119, 0.075]);
const ochre = paint([0.98, 0.57, 0.083], 0.06);
const quench = paint([0.08, 0.57, 0.92], 0.73);
const furnace = paint([1, 0.22, 0.036], 1.26);
const pour = { ...paint([1, 0.61, 0.095], 1.35), blinkMode: BLINK_MODE.PIPELINE_PULSE };
const chaser = { ...light, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };

function stripes(w: Workshop, x: number, y: number, z: number, n: number) {
  w.box(x, y, z, n * 0.73, 0.53, 0.16, ink);
  for (let i = 0; i < n; i++) w.box(x + (i - (n - 1) / 2) * 0.73, y, z + 0.09, 0.34, 0.49, 0.05, ochre, 0, -0.42);
}

function truss(w: Workshop, x: number, y: number, z: number, span: number, bays: number) {
  for (const s of sides) w.box(x, y + s * 0.66, z, span + 0.25, 0.24, 0.33, ochre);
  for (let i = 0; i < bays; i++) {
    const a = x - span * 0.5 + (span * i) / bays,
      rise = i % 2 ? 0.66 : -0.66;
    w.beam([a, y - rise, z], [a + span / bays, y + rise, z], 0.18, brass);
  }
}

// Open rims leave the action behind a moving wheel visible from the lane.
function rim(w: Workshop, x: number, y: number, z: number, r: number, m: Paint) {
  const facets = r > 1.6 ? 20 : 12;
  const edge = (i: number, radius: number, depth: number) => {
    const a = (i * 2 * Math.PI) / facets;
    return [x + Math.cos(a) * radius, y + Math.sin(a) * radius, z + depth] as const;
  };
  const t = r * 0.09;
  for (let i = 0; i < facets; i++) {
    const j = i + 1;
    const a = edge(i, r, t),
      b = edge(j, r, t),
      c = edge(j, r, -t),
      d = edge(i, r, -t);
    const e = edge(i, r - 2 * t, t),
      f = edge(j, r - 2 * t, t),
      g = edge(j, r - 2 * t, -t),
      h = edge(i, r - 2 * t, -t);
    w.addQuad(a, b, f, e, m);
    w.addQuad(d, h, g, c, m);
    w.addQuad(a, d, c, b, iron);
    w.addQuad(e, f, g, h, iron);
  }
}

function flywheel(w: Workshop, x: number, y: number, z: number, r: number, m = enamel) {
  const start = w.vertexCount;
  rim(w, x, y, z, r, m);
  for (let i = 0; i < 4; i++)
    w.box(x, y, z, 1.76 * r, 0.115 * r, 0.112 * r, i === 0 ? brass : steel, 0, (i * Math.PI) / 4);
  w.box(x + r * 0.69, y, z + r * 0.08, r * 0.22, r * 0.27, r * 0.1, light);
  w.markSpinRange(start, SPIN_PART.TURBINE_Z, x, y);
  w.addCylinder(x, y, z, r * 0.23, r * 0.27, r * 0.49, 8, { ...brass, axis: 'z' });
  w.addCylinder(x, y, z + r * 0.25, r * 0.12, r * 0.12, r * 0.08, 6, { ...ink, axis: 'z' });
}

function stack(w: Workshop, x: number, y: number, z: number, h: number) {
  w.drum(x, y + 0.56, z, 0.97, 1.12, oxide, 8, 1.34);
  w.drum(x, y + h * 0.5, z, 0.67, h, iron, 8, 0.97);
  for (const f of [0.21, 0.62, 0.93, 1]) w.drum(x, y + f * h, z, 1.09 - 0.27 * f, 0.22, f === 0.93 ? enamel : steel);
  w.drum(x, y + h + 0.12, z, 0.64, 0.05, ink);
  w.drum(x, y + h + 0.15, z, 0.47, 0.04, pour);
}

function shiftHand(w: Workshop, x: number, y: number, z: number, coat = blue) {
  for (const s of sides) {
    w.box(x + s * 0.133, y + 0.28, z, 0.21, 0.56, 0.27, ink);
    w.beam([x + s * 0.24, y + 0.91, z], [x + s * 0.3, y + 0.65, z + 0.24], 0.16, coat);
  }
  w.drum(x, y + 0.74, z, 0.33, 0.54, coat, 5, 0.24);
  w.box(x, y + 0.78, z + 0.246, 0.38, 0.089, 0.07, porcelain);
  w.box(x, y + 1.16, z, 0.36, 0.38, 0.37, iron);
  w.box(x, y + 1.2, z + 0.19, 0.34, 0.085, 0.048, light);
  w.drum(x, y + 1.39, z, 0.17, 0.21, ochre, 6, 0.34);
}

// Two pours feed the rotating molds. Keep the hot line visible all the
// way from the mouths of the furnaces into the open bed at the curb.
function casting(w: Workshop) {
  w.foot(13.8, 10);
  w.course(0, 0.17, -2.12, 12.94, 3.34, 5.26, 0.76, iron);
  for (const s of sides) {
    const x = s * 3.2;
    w.addBeveledBox(x, 4.36, -2.14, 6.12, 4.94, 5.06, 0.91, steel);
    w.addBeveledBox(x, 5.68, -0.16, 5.37, 1.44, 1.1, 0.29, enamel);
    w.plate(x, 5.63, 0.4, 4.28, 0.61, ink);
    for (let i = -3; i <= 3; i++) w.plate(x + i * 0.58, 5.65, 0.42, 0.33, 0.37, i % 2 ? pour : amber);
    stack(w, x + s * 0.61, 6.83, -2.76, 6.55 - s * 0.75);
    w.vent(x - s * 1.35, 6.84, -1.91, 1.59, 1.78);
    w.course(x, 0.2, 0.3, 4.89, 4.32, 1.55, 0.37, oxide);
    w.plate(x, 2.46, 1.09, 3.91, 3.61, ink);
    w.plate(x, 2.45, 1.11, 2.95, 2.68, furnace);
    for (const side of sides) {
      w.box(x + side * 1.73, 2.24, 1.23, 0.39, 3.32, 0.52, steel);
      w.box(x + side * 0.98, 2.18, 1.81, 0.32, 0.57, 1.8, iron);
    }
    w.box(x, 2.01, 1.79, 2, 0.28, 1.76, ink);
    w.box(x, 2.21, 1.89, 1.74, 0.21, 1.57, pour);
    w.box(x, 1.67, 2.84, 1.57, 1.45, 0.53, furnace, 0, 0, -0.28);
    w.box(x, 1.68, 3.1, 0.88, 1.39, 0.11, pour, 0, 0, -0.28);
    w.drum(x, 0.46, 2.99, 1.88, 0.61, ink, 12);
    const mold = w.vertexCount;
    w.drum(x, 0.85, 2.99, 1.84, 0.39, steel, 12);
    w.drum(x, 1.064, 2.99, 1.56, 0.06, furnace, 12);
    w.drum(x, 1.11, 2.99, 1.18, 0.11, iron, 12);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      w.box(x + 1.77 * Math.sin(a), 1.04, 2.99 + 1.77 * Math.cos(a), 0.35, 0.28, 0.24, brass, a);
    }
    w.markSpinRange(mold, SPIN_PART.RADAR_Y, x, 2.99);
    w.box(s * 5.96, 2.36, 1.1, 0.73, 4.89, 1.36, steel, 0, 0, -0.33);
    w.box(s * 5.96, 3.05, 1.64, 0.28, 2.63, 0.15, amber, 0, 0, -0.33);
  }
  w.box(0, 4.81, 0.68, 1.11, 5.72, 1.34, ink);
  w.mast(0, 7.67, 0.61, 2.13);
  stripes(w, 0, 0.46, 4.61, 4);
}

// A sister of old Sella. The cab, load, and counterweight all slew together.
function crane(w: Workshop) {
  w.foot(13.49, 8.55);
  w.course(-2.5, 0.17, 0, 6.34, 1.17, 6.08, 0.78, iron);
  for (const s of sides) {
    const z = s * 1.66;
    for (const d of sides) w.beam([-2.5 + d * 2.51, 1.26, z], [-2.5 + d * 0.96, 8.62, z * 0.64], 0.53, ochre);
    for (let i = 0; i < 3; i++) {
      const sign = i % 2 ? 1 : -1;
      w.beam(
        [-2.5 + sign * (2.5 - i * 0.5), 1.33 + 2.35 * i, z * (1 - i * 0.12)],
        [-2.5 - sign * (2 - i * 0.5), 3.68 + 2.35 * i, z * (0.88 - i * 0.12)],
        0.25,
        steel
      );
    }
    w.drum(-2.5, 7.96 + s * 0.46, 0, 1.85, 0.51, iron, 10);
  }
  w.drum(-2.5, 7.96, 0, 1.74, 0.49, enamel, 10);
  stripes(w, -2.5, 0.88, 3.07, 7);
  const jib = w.vertexCount;
  w.course(-2.5, 8.61, 0, 4.21, 1.4, 3.83, 0.36, enamel);
  for (let i = 0; i < 6; i++) w.box(-6.58 + i * 2.8, 10.01, 0, 0.23, 0.23, 1.78, iron);
  for (const s of sides) {
    truss(w, 0.4, 10.63, s * 0.85, 14.4, 10);
    w.beam([-6.54, 11.33, s * 0.85], [-2.5, 14.94, s * 0.82], 0.125, ink);
    w.beam([-2.5, 14.94, s * 0.82], [7.42, 11.33, s * 0.85], 0.125, ink);
    w.beam([-3.63, 10.03, s * 0.87], [-2.5, 14.94, s * 0.82], 0.28, ochre);
    w.beam([-0.73, 10.03, s * 0.87], [-2.5, 14.94, s * 0.82], 0.28, ochre);
    w.box(5.48 + s * 0.83, 7.47, 0, 0.085, 4.93, 0.085, ink);
  }
  w.box(-2.5, 14.91, 0, 0.51, 0.43, 2.26, oxide);
  w.box(-2.5, 15.24, 0, 0.29, 0.24, 0.36, beacon);
  for (let i = 0; i < 3; i++) w.course(-5.94, 8.48 + i * 0.52, 0, 1.96, 0.45, 2.86, 0.18, i === 2 ? enamel : steel);
  w.course(-0.03, 7.54, 0, 2.12, 0.42, 2.09, 0.25, ochre);
  w.course(-0.03, 7.96, 0, 2, 1.54, 1.97, 0.33, glass);
  w.course(-0.03, 9.5, 0, 2.19, 0.49, 2.2, 0.33, ochre);
  w.plate(-0.03, 9.16, 1.01, 1.35, 0.19, quench);
  w.box(5.48, 9.99, 0, 2.26, 0.66, 2.23, iron);
  w.box(5.48, 5.05, 0, 2.09, 0.53, 0.67, ochre);
  stripes(w, 5.48, 5.05, 0.35, 3);
  w.drum(5.48, 4.52, 0, 1.17, 0.65, iron, 10, 1.46);
  w.drum(5.48, 4.21, 0, 1.48, 0.13, pour, 10);
  for (let i = 0; i < 3; i++) w.box(5.48, 3.87, i * 0.61 - 0.61, 4.98, 0.48, 0.56, i === 1 ? copper : steel);
  w.markSpinRange(jib, SPIN_PART.CRANE_Y, -2.5, 0);
  for (const x of [3, 6]) w.box(x, 0.46, 0, 0.39, 0.63, 6.55, iron);
  for (const z of [-2.4, -1.61, 2.4]) w.box(4.35, 1.08, z, 5.04, 0.61, 0.73, steel);
  shiftHand(w, -5.69, 0.17, 3.31);
}

// Window slats pass in front of the blue glass. Each shutter has its own
// hinge, so the sky breaks into a moving comb against the orange kiln.
function kiln(w: Workshop) {
  w.foot(11.9, 6.4);
  w.addBeveledBox(0, 3.67, -0.68, 10.72, 7, 4.82, 0.67, oxide);
  w.box(0, 5.32, 1.72, 8.03, 2.42, 0.36, ink);
  w.plate(0, 5.28, 1.91, 7.64, 1.94, quench);
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.66,
      hinge = w.vertexCount;
    w.box(x, 5.32, 2, 0.31, 2.28, 0.16, iron);
    w.box(x, 4.38, 2.1, 0.26, 0.28, 0.09, light);
    w.markSpinRange(hinge, SPIN_PART.PENDULUM, x, 6.44);
  }
  for (const s of sides) {
    const x = s * 4.61;
    w.course(x, 0.17, 0.89, 2.04, 7.47, 3.88, 0.37, steel);
    w.box(x, 4.79, 2.86, 1.17, 4.71, 0.26, enamel);
    w.box(x, 4.8, 3.03, 0.37, 3.68, 0.1, pour);
    stack(w, x, 7.64, 0.38, 4.34);
    w.vent(s * 2.12, 7.18, -0.42, 3.15, 1.66);
    w.box(s * 1.85, 1.85, 1.74, 3.06, 2.7, 0.36, ink);
    for (let j = 0; j < 4; j++) w.plate(s * 1.85, 0.95 + j * 0.54, 1.94, 2.73, 0.33, j === 1 ? pour : furnace);
    w.beam([s * 3.42, 0.2, 2.9], [s * 3.42, 3.5, 1.82], 0.49, iron);
  }
  w.course(0, 3.31, 2.26, 10.33, 0.44, 1.64, 0.2, steel);
  truss(w, 0, 7.15, 2, 8.42, 8);
  w.mast(0, 7.12, 0, 3.39);
}

function press(w: Workshop) {
  w.foot(11.66, 7.7);
  w.course(0, 0.17, 0, 10.91, 1.1, 5.11, 0.66, iron);
  for (const s of sides) {
    const x = s * 4.22;
    w.addBeveledBox(x, 5.31, -0.56, 2.35, 8.43, 3.38, 0.48, enamel);
    w.box(x, 3.98, 1.17, 1.16, 4.39, 0.26, ink);
    for (let j = 0; j < 4; j++) w.plate(x, 2.55 + j * 0.88, 1.31, 0.78, 0.42, j === 3 ? chaser : steel);
    w.drum(x * 0.7, 4.75, -0.41, 0.31, 6.94, brass);
    w.box(x, 1.46, 1.98, 1.38, 2.69, 0.83, steel, 0, 0, -0.31);
    w.drum(x, 9.72, -0.56, 0.74, 1.56, steel, 8, 0.97);
    w.drum(x, 10.54, -0.56, 0.44, 0.14, amber);
  }
  w.course(0, 7.19, -0.45, 11.48, 1.95, 4.81, 0.52, iron);
  w.course(0, 9.14, -0.45, 10.82, 0.49, 4.29, 0.36, ochre);
  // The pump manifold feeds both rams from a single rooftop flywheel.
  w.course(0, 9.63, -0.45, 5.88, 0.48, 3.29, 0.44, iron);
  for (const s of sides) {
    w.vent(s * 2.07, 10.12, -0.43, 1.12, 2.27);
    w.box(s * 3.2, 9.94, -0.55, 0.77, 0.29, 0.52, oxide);
    for (const d of sides) w.drum(s * 4.32, 9.71, -0.45 + d * 1.53, 0.19, 0.18, steel, 6);
  }
  w.drum(0, 10.18, -0.45, 1.24, 0.19, ink, 12);
  const pump = w.vertexCount;
  for (let i = 0; i < 4; i++) w.box(0, 10.3, -0.45, 2.24, 0.08, 0.22, i === 0 ? amber : steel, (i * Math.PI) / 4);
  w.markSpinRange(pump, SPIN_PART.RADAR_Y, 0, -0.45);
  w.drum(0, 10.36, -0.45, 0.42, 0.17, enamel, 8);
  w.course(0, 1.27, 0, 5.71, 0.92, 3.92, 0.47, steel);
  w.box(0, 2.33, 0, 4.93, 0.33, 2.41, furnace);
  w.box(0, 2.52, 0, 4.34, 0.07, 1.94, pour);
  w.drum(0, 6.1, 0, 1.13, 2.49, ink);
  // Long lever hinged at the rear upright. The die comes down on the billet.
  const lever = w.vertexCount;
  w.beam([-3.24, 5.67, -1.97], [0, 5.12, -1.97], 0.58, ochre);
  w.box(0, 5.12, -1.17, 0.63, 0.58, 1.71, ochre);
  w.drum(0, 5.39, 0, 0.83, 3.58, steel);
  w.course(0, 3.33, 0, 4.52, 1.21, 3.83, 0.27, enamel);
  stripes(w, 0, 3.84, 1.94, 5);
  w.markSpinRange(lever, SPIN_PART.PENDULUM, -3.24, 5.67);
  w.addCylinder(0, 8.26, 2.37, 0.66, 0.66, 1.3, 8, { ...ink, axis: 'z' });
  flywheel(w, 0, 8.26, 2.83, 2.96, ochre);
  for (let i = 0; i < 4; i++) w.box(0, 0.32 + i * 0.22, 3.66 - i * 0.32, 5.54, 0.24, 0.38, steel);
  shiftHand(w, 3.45, 0.17, 3.12);
}

// Freight cage at the north head of the lane. Paired sheaves and exposed
// chains frame the deck. A raised gate leaves the boarding bar visible.
function freight(w: Workshop) {
  w.foot(13.54, 9.89);
  for (const s of sides) {
    const x = 5.19 * s;
    w.course(x, 0.17, 0, 2.64, 2.07, 8.32, 0.44, iron);
    for (const z of [-3.07, 3.07]) {
      w.box(x, 7.48, z, 1.08, 11.29, 1.23, oxide);
      w.box(x, 7.52, z + 0.65, 0.32, 10.66, 0.16, ochre);
      for (const h of [2.5, 7.78, 12.93]) w.box(x, h, z, 1.36, 0.29, 1.57, steel);
    }
    for (let i = 0; i < 4; i++)
      w.beam([x, 2.17 + i * 2.64, i % 2 ? 3 : -3], [x, 4.81 + i * 2.64, i % 2 ? -3 : 3], 0.36, ochre);
    w.box(x, 12.89, 0, 1.64, 0.85, 7.75, steel);
    w.box(x * 0.67, 7.32, 1.98, 0.16, 13.32, 0.16, ink);
    w.box(x * 1.11, 8.2, 1.98, 0.13, 11.61, 0.13, ink);
    w.course(x * 1.11, 3.12, 1.98, 1.16, 3.42, 1.04, 0.17, steel);
    w.box(x, 2.41, 4.02, 1.86, 4.33, 0.69, enamel);
    w.box(x, 2.71, 4.41, 0.58, 2.76, 0.15, amber);
    w.mast(x, 13.32, -2.44, 2.17);
    flywheel(w, x * 0.89, 13.64, 1.98, 1.23, ochre);
  }
  truss(w, 0, 12.67, -3.02, 10.42, 8);
  truss(w, 0, 12.67, 3.08, 10.42, 8);
  for (let i = -3; i <= 3; i++) w.box(i * 1.14, 3.41, -3.21, 0.17, 5.98, 0.18, steel);
  w.box(0, 6.48, -3.21, 8.02, 0.34, 0.41, enamel);
  w.box(0, 0.47, 0.38, 7.94, 0.56, 8.42, iron);
  for (let j = 0; j < 9; j++) w.plate(0, 0.76, -3.13 + 0.87 * j, 7.61, 0.65, steel, true);
  w.box(0, 0.77, 4.25, 7.83, 0.13, 0.34, pour);
  for (const s of sides) w.box(s * 3.71, 1.01, 0, 0.28, 0.54, 7.91, ochre);
  w.box(0, 8.36, 3.07, 9.57, 0.83, 0.74, iron);
  stripes(w, 0, 8.36, 3.49, 12);
  for (let i = -2; i <= 2; i++) w.box(i * 1.68, 10.38, 3.1, 0.26, 3.57, 0.26, steel);
}

// Forty-Seven was a door once. The numeral is assembled from luminous
// channel stock and stays legible without a texture or language overlay.
function threshold(w: Workshop) {
  for (const s of sides) {
    const x = 5.07 * s;
    w.course(x, -0.11, 0, 3.05, 1.49, 5.37, 0.62, iron);
    w.course(x, 1.38, 0, 2.32, 7.15, 3.92, 0.32, oxide);
    w.box(x, 5.29, 1.94, 1.92, 6.08, 0.59, enamel);
    for (let j = 0; j < 4; j++) {
      const y = 2.41 + j * 1.34;
      for (const d of sides) w.box(x + d * 0.37, y, 2.28, 0.95, 0.21, 0.14, chaser, 0, d * 0.59);
    }
    w.box(3.85 * s, 4.11, 0.41, 0.28, 7.04, 1.26, brass);
    w.box(3.63 * s, 3.77, 0.41, 0.18, 6.28, 0.46, amber);
    w.beam([x, 5.77, -1.52], [s * 2.44, 8.31, -1.52], 0.58, steel);
    w.mast(x, 9.4, -0.78, 2.69);
    w.plate(s * 3.24, 0.13, 0, 0.33, 6.63, ochre, true);
  }
  w.addBeveledBox(0, 8.77, 0, 13.31, 1.71, 4.03, 0.38, steel);
  // A raised hand on the roof faces the approach to the voting halls.
  w.course(0, 9.63, 0, 4.06, 0.16, 3.13, 0.41, oxide);
  w.plate(0, 9.8, 0, 3.53, 2.66, ink, true);
  w.plate(0, 9.82, 0.36, 1.54, 0.93, ochre, true);
  w.plate(-0.96, 9.82, 0.14, 0.29, 0.83, ochre, true);
  w.plate(0, 9.82, 1.01, 1.28, 0.23, amber, true);
  for (let i = 0; i < 4; i++) w.plate((i - 1.5) * 0.41, 9.82, -0.52, 0.31, [0.86, 1.21, 1.07, 0.72][i], ochre, true);
  for (const s of sides) {
    w.vent(s * 3.34, 9.63, -0.05, 1.73, 2.48);
    w.box(s * 5.13, 9.73, 0.94, 1.68, 0.21, 0.31, amber);
    w.box(s * 5.13, 9.73, 0.44, 1.68, 0.21, 0.31, iron);
    for (const d of sides) w.box(s * 5.07 + d * 1.14, 4.83, -0.06, 0.24, 5.81, 1.52, steel);
  }
  truss(w, 0, 8.97, 2.03, 12.65, 10);
  w.addBeveledBox(0, 9.16, 2.43, 6.11, 4.63, 0.76, 0.31, enamel);
  w.plate(0, 9.16, 2.82, 5.49, 3.87, ink);
  w.box(-0.67, 9.16, 2.92, 0.39, 3.16, 0.14, light);
  w.box(-2.26, 9.72, 2.92, 0.39, 2.04, 0.14, light);
  w.box(-1.34, 8.72, 2.92, 2.23, 0.38, 0.14, light);
  w.box(1.44, 10.55, 2.92, 2.09, 0.39, 0.14, light);
  w.beam([2.31, 10.47, 2.92], [0.95, 7.61, 2.92], 0.39, light);
  stripes(w, 0, 7.52, 1.93, 9);
}

// Behind the boiler fronts, the fitters live in houses made from the
// same cast frames. Alternating landings leave room for the orange stair.
function lodging(w: Workshop) {
  w.foot(11.96, 7.54);
  for (const s of sides) {
    const x = 3.28 * s,
      floors = s === 1 ? 5 : 4;
    w.course(x, 0.17, -0.61, 5.09, 1.03, 5.81, 0.42, iron);
    for (let level = 0; level < floors; level++) {
      const y = 1.2 + level * 2.17;
      w.course(x, y, -0.61, 4.77, 1.91, 5.47, 0.39, level % 2 ? oxide : steel);
      w.course(x, y + 1.91, -0.61, 5.14, 0.26, 5.97, 0.41, iron);
      for (let i = -1; i <= 1; i++) {
        w.plate(x + 1.23 * i, y + 1, 2.14, 0.98, 1.36, ink);
        w.plate(x + 1.23 * i, y + 1.13, 2.16, 0.77, 0.89, (level + i + s) % 3 ? amber : glass);
      }
      w.box(x + 2.39 * s, y + 0.96, -0.66, 0.05, 0.71, 3.74, level % 2 ? glass : light);
      w.box(x, y + 0.36, 2.64, 4.17, 0.32, 0.79, level % 2 ? enamel : brass);
      w.box(s * 0.37, y + 0.31, 2.33, 2.4, 0.18, 1.21, ochre, 0, 0.99 * (level % 2 ? 1 : -1));
    }
    const roof = 1.2 + floors * 2.17;
    w.drum(x, roof + 0.94, -1.46, 1.45, 1.88, oxide, 8);
    w.drum(x, roof + 1.85, -1.46, 1.49, 0.19, brass, 8);
    w.drum(x, roof + 2.02, -1.46, 0.48, 0.19, steel, 8, 1.31);
    w.drum(x, roof + 2.13, -1.46, 0.39, 0.08, ink, 8);
    w.drum(x, roof + 0.71, -1.46, 1.47, 0.17, steel, 8);
    w.vent(x, roof, 0.94, 2.87, 1.49);
    w.mast(x + s * 1.75, roof, -2.69, 2.86);
  }
  w.box(0, 3.15, -0.81, 2.01, 5.94, 4.53, ink);
  w.box(0, 6.01, 0, 1.97, 12.02, 2.18, glass);
  w.box(0, 6.04, 1.14, 0.39, 11.31, 0.15, quench);
  w.planter(-3.14, 0.17, 3.25, 4.12, 0.79);
  shiftHand(w, 4.23, 0.17, 3.32, enamel);
}

function rack(w: Workshop) {
  w.foot(6.91, 4.73);
  w.course(0, 0.17, -0.59, 5.98, 5.67, 2.97, 0.29, blue);
  w.plate(0, 3.57, 0.92, 5.27, 3.86, ink);
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.71;
    for (let j = 0; j < 4; j++) {
      const y = 2.18 + 0.89 * j;
      w.plate(x, y, 0.94, 0.63, 0.81, blue);
      if ((i + 3 * j) % 5) {
        w.plate(x, y + 0.1, 0.97, 0.49, 0.58, j === 1 ? light : porcelain);
        w.plate(x, y + 0.25, 0.99, 0.26, 0.11, iron);
      }
    }
    w.box(x, 5.64, 1.03, 0.45, 0.17, 0.17, chaser);
  }
  for (const s of sides) {
    w.box(s * 2.91, 2.79, 0.99, 0.41, 5.49, 0.6, iron);
    w.box(s * 2.93, 3.46, 1.33, 0.21, 4.22, 0.09, quench);
  }
  w.course(0, 5.84, -0.17, 6.83, 0.46, 3.91, 0.24, steel);
  w.box(0, 6.21, 1.82, 5.67, 0.14, 0.14, quench);
  w.box(0, 1.28, 1.32, 5.77, 0.33, 0.97, ochre);
  w.box(0, 0.69, 1.19, 5.51, 0.9, 0.51, iron);
  w.vent(1.37, 6.31, -0.31, 2.44, 1.46);
  w.mast(-2.47, 6.3, -1.44, 2.62, quench);
  flywheel(w, -1.03, 6.74, 0.31, 0.95, brass);
}

function booth(w: Workshop) {
  w.foot(6.88, 5.42);
  w.course(0, 0.17, -0.24, 6.28, 1.78, 4.21, 0.61, enamel);
  w.course(0, 1.95, -0.24, 6.11, 2.02, 4.09, 0.62, glass);
  w.course(0, 3.97, -0.24, 6.84, 0.38, 4.76, 0.54, iron);
  for (let i = -2; i <= 2; i++) {
    w.box(i * 1.15, 2.96, 1.84, 0.14, 2.05, 0.16, brass);
    w.box(i * 1.15, 3.89, 1.94, 0.87, 0.17, 0.16, i === 0 ? quench : amber);
  }
  w.box(0, 1.86, 2.04, 5.48, 0.28, 0.83, porcelain);
  w.course(0, 4.35, -0.38, 5.81, 0.69, 3.76, 0.54, oxide);
  w.vent(-1.61, 5.05, -0.73, 1.78, 1.7);
  w.mast(2.24, 5.04, -1.3, 2.84);
  w.box(1, 5.33, 0.42, 1.76, 0.62, 1.1, steel);
  for (const s of sides) {
    w.addCylinder(1 + s * 0.46, 6.03, 0.42, 0.49, 0.49, 0.9, 10, { ...porcelain, axis: 'z' });
    w.addCylinder(1 + s * 0.46, 6.03, 0.91, 0.22, 0.22, 0.17, 8, { ...ink, axis: 'z' });
  }
  w.box(1.7, 2.19, 2.15, 0.89, 0.56, 0.57, iron);
  w.box(1.7, 2.25, 2.46, 0.66, 0.17, 0.07, chaser);
  w.box(1.7, 1.61, 2.57, 0.48, 1.36, 0.07, porcelain, 0, 0, -0.19);
  shiftHand(w, -1.91, 0.17, 2.34, ochre);
}

function mess(w: Workshop) {
  w.foot(11.83, 7.92);
  w.course(0, 0.17, -1.86, 11.21, 4.37, 3.68, 0.45, oxide);
  w.plate(0, 2.93, 0.02, 10.19, 2.32, ink);
  for (let j = -4; j <= 4; j++) {
    w.plate(j * 1.08, 3.19, 0.05, 0.86, 1.28, j % 3 ? amber : glass);
    const x = j * 1.26;
    w.box(x, 4.63, 0.16, 1.26, 0.21, 5.83, j % 2 ? enamel : porcelain, 0, 0, 0.19);
    w.box(x, 3.86, 3.02, 1.26, 0.46, 0.16, j % 2 ? oxide : ochre);
  }
  for (const s of sides) w.box(s * 5.44, 2.08, 2.66, 0.17, 4, 0.17, iron);
  w.course(0, 0.17, 1.24, 10.82, 1.11, 1.32, 0.27, iron);
  w.course(0, 1.28, 1.24, 11.26, 0.24, 1.51, 0.27, brass);
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.39;
    w.drum(x, 0.48, 2.99, 0.1, 0.69, steel, 5, 0.26);
    w.drum(x, 0.89, 2.99, 0.44, 0.16, enamel, 8);
    if (i % 2) w.drum(x, 1.58, 1.59, 0.28, 0.12, porcelain, 6, 0.19);
  }
  // Tack's kettle on the roof doubles as a whistling shop sign.
  w.drum(-1.7, 5.29, -1.51, 1.76, 1.09, ink, 10);
  w.drum(-1.7, 5.87, -1.51, 1.69, 0.15, furnace, 10);
  w.drum(-1.7, 6.39, -1.51, 1.94, 0.93, copper, 12, 1.39);
  w.drum(-1.7, 7.39, -1.51, 1.23, 1.07, brass, 12, 1.94);
  w.beam([-0.31, 6.69, -1.51], [1.6, 8.12, -1.51], 0.71, copper);
  w.drum(1.65, 8.18, -1.51, 0.56, 0.49, steel, 8, 0.33);
  w.drum(1.65, 8.44, -1.51, 0.35, 0.08, light);
  const lid = w.vertexCount;
  w.drum(-1.7, 8.1, -1.51, 0.47, 0.34, enamel, 12, 1.44);
  w.drum(-1.7, 8.39, -1.51, 0.34, 0.28, ink);
  w.markSpinRange(lid, SPIN_PART.PENDULUM, -2.96, 7.93);
  for (const s of sides) w.beam([-1.7 + 1.63 * s, 7.07, -1.81], [-1.7 + s, 9.68, -1.81], 0.25, steel);
  w.box(-1.7, 9.68, -1.81, 2.21, 0.34, 0.36, ink);
  shiftHand(w, 1.45, 0.17, 0.47, ochre);
  w.drum(-4.93, 0.26, 3.19, 0.32, 0.18, brass, 7, 0.22);
}

function baths(w: Workshop) {
  w.foot(11.76, 8.45);
  w.course(0, 0.17, -3, 11.1, 4.06, 2.04, 0.49, blue);
  for (const s of sides) {
    const x = s * 2.79;
    w.course(x, 0.17, 0.89, 5.32, 1.18, 5.49, 0.96, steel);
    w.course(x, 1.35, 0.89, 5.36, 0.25, 5.55, 0.96, porcelain);
    w.course(x, 1.6, 0.89, 4.94, 0.05, 5.11, 0.94, glass);
    const surface = w.vertexCount;
    for (let j = -2; j <= 2; j++) {
      w.plate(x + 0.84 * Math.cos(j * 4 + s), 1.73, 0.81 + j * 0.76, 1.81, 0.12, j % 2 ? blue : quench, true);
    }
    w.markSpinRange(surface, SPIN_PART.BOB_Y, 0, 0);
    w.drum(x, 5.24, -2.99, 1.16, 2.06, steel, 8);
    w.drum(x, 6.14, -2.99, 1.24, 0.31, quench, 8);
    for (const d of sides) {
      w.box(x + d * 1.48, 2.89, -1.86, 0.17, 2.57, 0.21, brass);
      w.box(x + d * 1.48, 4.09, -1.38, 0.21, 0.23, 1.18, brass);
      w.box(x + d * 1.48, 2.81, -0.91, 0.13, 2.51, 0.14, quench);
      w.box(x + d * 0.47, 1.19, 3.72, 0.11, 2.07, 0.15, steel);
    }
    for (let j = 0; j < 4; j++) w.box(x, 0.57 + j * 0.45, 3.75, 0.92, 0.11, 0.15, steel);
    w.box(x, 3.14, -1.93, 2.56, 0.13, 0.19, light);
    w.box(x, 2.43, -1.82, 1.46, 1.42, 0.17, s === 1 ? porcelain : ochre);
  }
  w.box(0, 3.91, -1.68, 1.23, 4.43, 1.29, iron);
  flywheel(w, 0, 4.85, -0.78, 1.74, enamel);
}

function laundry(w: Workshop) {
  w.foot(11.46, 7);
  for (const s of sides) {
    const x = s * 4.53;
    w.course(x, 0.17, -0.81, 2.09, 6.56, 3.91, 0.32, steel);
    w.box(x, 4.63, 1.2, 1.59, 3.8, 0.31, blue);
    for (let i = 0; i < 4; i++) w.plate(x, 3.49 + i * 0.66, 1.36, 1.17, 0.29, i % 2 ? quench : ink);
    w.course(x, 6.73, -0.74, 2.34, 0.37, 4.19, 0.32, enamel);
    w.mast(x, 7.11, -1.47, 1.78);
    w.course(x * 0.64, 0.17, 1.91, 4.59, 1.17, 1.99, 0.36, iron);
    w.course(x * 0.64, 1.34, 1.91, 4.68, 0.19, 2.06, 0.36, porcelain);
    w.plate(x * 0.64, 1.55, 1.91, 3.98, 1.65, blue, true);
    w.box(x, 5.99, 1.7, 0.34, 0.32, 1.31, iron);
    flywheel(w, x, 5.99, 1.86, 0.76, ochre);
  }
  for (const z of [-1.67, 1.87]) {
    const h = z > 0 ? 5.37 : 7.34;
    w.box(0, h, z, 9.14, 0.077, 0.077, iron);
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.48,
        y = h - 1.09 + 0.17 * Math.cos(i * 4 + z),
        line = w.vertexCount;
      w.box(x, y, z, 1.23, 2 * (h - y), 0.088, (i + (z > 0 ? 1 : 0)) % 3 ? porcelain : enamel);
      w.box(x, y * 2 - h + 0.31, z + 0.053, 1.19, 0.15, 0.067, i % 2 ? blue : ochre);
      w.markSpinRange(line, SPIN_PART.PENDULUM, x, h);
    }
  }
  for (let i = 0; i < 8; i++) w.box(0, 0.26 + i * 0.31, 0.51 - i * 0.48, 6.97, 0.28, 0.57, i % 2 ? steel : iron);
  shiftHand(w, -1.52, 0.17, 0.72);
}

// The nameplate stays empty. Two arms of the tree are tied to the wall
// around the frame, with a shallow fruit crate waiting under the right one.
function apricot(w: Workshop) {
  w.foot(6.94, 3.61);
  w.course(0, 0.17, -0.69, 6.72, 4.88, 1.72, 0.24, oxide);
  w.course(0, 5.05, -0.69, 6.91, 0.33, 1.79, 0.23, steel);
  w.plate(0, 2.94, 0.21, 6.13, 3.78, iron);
  w.box(0, 2.73, 0.31, 2.53, 1.62, 0.15, steel);
  w.plate(0, 2.73, 0.4, 2.29, 1.41, ink);
  for (const s of sides) {
    w.box(s * 2.97, 3, 0.22, 0.12, 3.98, 0.16, brass);
    w.box(s * 2.97, 4.66, 0.49, 0.55, 0.23, 0.61, light);
    w.beam([0, 0.91, 0.81], [s * 1.63, 1.71, 0.64], 0.33, cedar);
    w.beam([s * 1.63, 1.71, 0.64], [s * 1.53, 3.89, 0.58], 0.24, cedar);
    w.beam([s * 1.53, 3.89, 0.58], [s * 0.31, 4.49, 0.56], 0.19, cedar);
    for (let j = 0; j < 3; j++) {
      const x = s * (2.24 - j * 0.44),
        y = 1.83 + j * 1.29;
      w.beam([s * 1.55, y - 0.27, 0.58], [x + s * 0.58, y + 0.52, 0.64], 0.17, cedar);
      w.drum(x, y + 0.29, 0.59, 0.93, 0.67, j % 2 ? leaf : moss, 6, 0.46, 0.61);
      w.drum(x + s * 0.45, y + 0.76, 0.61, 0.37, 0.36, j % 2 ? moss : lime, 6, 0.78, 0.63);
      w.drum(x, y + 0.09, 1.04, 0.17, 0.38, ochre, 6, 0.23);
      w.drum(x + s * 0.44, y + 0.31, 1.02, 0.19, 0.27, porcelain, 5, 0.12);
    }
  }
  w.drum(0, 0.89, 0.74, 0.26, 1.47, cedar, 6, 0.4);
  w.box(2.16, 0.47, 1.16, 1.71, 0.63, 0.98, cedar);
  for (let i = -1; i <= 1; i++) w.drum(2.16 + i * 0.47, 0.84, 1.16, 0.21, 0.31, ochre, 5, 0.17);
}

function tractor(w: Workshop) {
  for (const x of [-1.95, 1.48, 2.39]) {
    const r = x < 0 ? 0.82 : 0.64;
    for (const s of sides) {
      w.addCylinder(x, r, s * 1.14, r, r, 0.58, 9, { ...ink, axis: 'z' });
      w.addCylinder(x, r, s * 1.46, 0.62 * r, 0.62 * r, 0.12, 7, { ...steel, axis: 'z' });
      w.box(x, r, s * 1.54, 0.27, 0.28, 0.1, brass);
    }
  }
  w.course(0, 0.88, 0, 6.29, 0.59, 2.72, 0.47, enamel);
  w.course(-1.12, 1.47, 0, 2.94, 1.48, 2.42, 0.41, glass);
  w.box(-0.96, 2.31, 1.24, 2.03, 0.12, 0.09, quench);
  w.course(-1.12, 2.95, 0, 3.23, 0.25, 2.78, 0.33, ochre);
  w.box(-2.91, 1.53, 0, 0.72, 0.79, 2.27, iron);
  for (const s of sides) {
    w.box(-3.29, 1.57, s * 0.71, 0.13, 0.37, 0.51, light);
    w.box(1.34, 1.92, 0.67 * s, 1.7, 0.94, 1.07, s > 0 ? cedar : blue);
    w.box(1.34, 1.93, 0.67 * s, 0.29, 0.99, 1.13, brass);
  }
  w.box(2.69, 2.23, 0, 0.56, 1.53, 2.15, iron);
  stripes(w, 1.78, 1.23, 1.37, 3);
  // Em's duty hat. Its three punched numbers catch the light as it tips.
  const hat = w.vertexCount;
  w.drum(-1.12, 3.265, 0, 1.01, 0.13, ink, 10);
  w.drum(-1.12, 3.69, 0, 0.52, 0.66, iron, 10, 0.67);
  w.drum(-1.12, 3.56, 0, 0.68, 0.19, oxide, 10);
  for (let i = -1; i <= 1; i++) w.box(-1.12 + i * 0.16, 3.56, 0.68, 0.11, 0.13, 0.09, amber);
  w.markSpinRange(hat, SPIN_PART.PENDULUM, -1.12, 3.28);
}

function cart(w: Workshop) {
  w.foot(6.83, 3.98);
  for (const s of sides) {
    w.box(0, 0.26, s * 1.12, 6.67, 0.23, 0.18, steel);
    for (const x of [-1.49, 1.49]) {
      w.addCylinder(x, 0.91, s * 1.11, 0.61, 0.61, 0.44, 9, { ...iron, axis: 'z' });
      w.addCylinder(x, 0.91, s * 1.4, 0.31, 0.31, 0.17, 7, { ...copper, axis: 'z' });
    }
    w.box(0, 2.01, s * 1.36, 5.31, 1.56, 0.31, oxide, 0, 0, s * 0.31);
    w.box(0, 2.79, s * 1.6, 5.84, 0.24, 0.33, ochre);
    w.box(s * 2.64, 2.04, 0, 0.28, 1.6, 2.94, steel, 0, -s * 0.29);
    for (let i = -2; i <= 2; i++) w.box(i, 2.01, s * 1.56, 0.18, 1.58, 0.17, steel, 0, 0, s * 0.31);
  }
  w.box(0, 1.31, 0, 5.35, 0.46, 2.81, ink);
  stripes(w, 0, 1.29, 1.48, 3);
  w.box(2.76, 2.18, 1.29, 0.27, 0.21, 0.22, amber);
}

function boots(w: Workshop) {
  for (const s of sides) {
    w.box(s * 2.94, 1.43, 0, 0.31, 3.11, 0.41, iron);
    w.box(s * 2.94, 3.08, 0, 0.29, 0.22, 0.36, amber);
    w.box(0, 1.53 + s * 0.88, 0, 6.09, 0.17, 0.19, steel);
    w.box(s * 0.31, 0.49, 0.93, 0.43, 1.04, 0.49, cedar);
    w.box(s * 0.31, 0.19, 1.21, 0.49, 0.42, 0.76, ink);
    w.box(s * 0.31, 1, 0.93, 0.47, 0.14, 0.54, brass);
  }
  for (let i = -5; i <= 5; i++) w.box(i * 0.51, 1.46, 0, 0.1, 2.41, 0.11, iron);
  const note = w.vertexCount;
  w.box(1.26, 1.91, 0.17, 0.81, 1.17, 0.07, porcelain, 0, 0.11);
  for (const y of [1.88, 2.09]) w.box(1.26, y, 0.216, 0.51, 0.06, 0.04, iron, 0, 0.11);
  w.markSpinRange(note, SPIN_PART.PENDULUM, 1.21, 2.47);
}

// A handwheel, its blue return pipes and a brake shoe share the bath supply.
function wheel(w: Workshop) {
  w.foot(6.74, 4.63);
  for (const s of sides) {
    const x = s * 2.38;
    w.drum(x, 1.97, -0.69, 0.64, 3.64, blue);
    for (const y of [0.68, 3.68]) w.drum(x, y, -0.69, 0.81, 0.34, steel);
    w.box(x, 3.96, -0.68, 1.32, 0.31, 1.31, quench);
    w.beam([x, 0.26, 1.33], [0, 3.37, -0.7], 0.43, steel);
  }
  w.box(0, 3.02, -0.69, 5.28, 0.92, 0.95, blue);
  w.course(0, 0.17, -0.61, 2.45, 4.14, 1.79, 0.31, iron);
  w.addCylinder(0, 3.04, 0.57, 0.76, 0.76, 1.4, 8, { ...steel, axis: 'z' });
  flywheel(w, 0, 3.04, 1.48, 2.34, enamel);
  w.box(0, 0.51, 1.74, 2.24, 0.73, 0.87, iron);
  stripes(w, 0, 0.51, 2.18, 3);
}

function lamp(w: Workshop) {
  w.drum(0, 0.36, 0, 0.34, 0.87, iron, 6, 0.58);
  w.box(0, 1.38, 0, 0.19, 1.33, 0.19, ochre);
  w.box(0, 2.14, 0, 1.22, 0.72, 0.48, ink);
  w.plate(0, 2.14, 0.25, 0.97, 0.47, chaser);
  w.box(0, 2.55, 0.12, 1.37, 0.16, 0.94, enamel);
}

function sealed(w: Workshop) {
  booth(w);
  for (const s of sides) w.box(0, 2.89, 2.05 + s * 0.08, 3.81, 0.26, 0.11, ochre, 0, s * 0.45);
  w.addCylinder(0, 2.89, 2.19, 0.58, 0.58, 0.18, 8, { ...enamel, axis: 'z' });
  w.box(0, 2.89, 2.31, 0.62, 0.12, 0.11, light);
  for (let i = 0; i < 9; i++) {
    const x = 1.52 - i * 0.33,
      y = 2.24 - i * 0.17,
      z = 2.65 + 0.12 * Math.sin(i);
    const sheet = w.vertexCount;
    w.box(x, y, z, 0.47, 0.08, 0.76, porcelain, 0.09 * i, 0.49);
    w.box(x, y + 0.06, z, 0.27, 0.07, 0.11, iron, 0.09 * i, 0.49);
    w.markSpinRange(sheet, SPIN_PART.PENDULUM, x + 0.81, y + 0.37);
  }
}

// Overhead line, pantograph and enamel steps above the laundry alley.
function tram(w: Workshop) {
  w.foot(11.9, 8.72);
  for (const s of sides) {
    const x = s * 5.31;
    w.box(x, 4.83, -1.86, 0.31, 9.43, 0.31, iron);
    w.box(x, 9.32, -1.84, 0.58, 0.36, 0.58, amber);
    w.box(0, 2.63, -1.91 + s * 1.02, 11.9, 0.31, 0.28, steel);
    for (const d of sides) w.box(x, 1.35, -1.81 + d * 1.31, 0.58, 2.36, 0.63, steel);
    w.beam([s * 3.13, 1.03, 4.06], [s * 3.13, 3.28, 0.09], 0.12, brass);
    for (let i = 0; i < 3; i++) w.box(s * 3.13, 0.56 + i * 1.08, 4.03 - i * 1.91, 0.11, 0.96, 0.11, ochre);
  }
  w.box(0, 9.22, -1.86, 10.81, 0.09, 0.09, steel);
  w.course(0, 2.29, -1.72, 11.82, 0.33, 4.31, 0.31, iron);
  for (let i = 0; i < 9; i++) w.box(0, 0.33 + i * 0.26, 3.94 - i * 0.44, 6.32, 0.23, 0.51, i % 3 ? steel : ochre);
  w.course(0, 2.77, -1.86, 9.72, 0.66, 2.79, 0.39, ink);
  w.course(0, 3.43, -1.86, 10, 3.38, 3.68, 0.74, enamel);
  w.course(0, 6.81, -1.86, 9.96, 0.32, 3.57, 0.74, porcelain);
  for (let i = -3; i <= 3; i++) {
    const x = i * 1.18;
    w.plate(x, 5.49, 0.01, 1.07, 1.86, ink);
    w.plate(x, 5.52, 0.03, 0.93, 1.49, i % 3 ? amber : glass);
  }
  for (const s of sides) {
    w.box(s * 4.96, 5.43, -1.86, 0.16, 1.71, 2.17, glass);
    w.box(s * 4.99, 4.01, -1.86, 0.12, 0.31, 2.11, light);
    w.box(s * 0.61, 4.92, 0.11, 1.09, 3.34, 0.17, iron);
    w.box(s * 0.61, 5.48, 0.22, 0.86, 1.64, 0.09, quench);
    w.beam([0, 7.18, -1.86], [s * 1.39, 8.24, -1.86], 0.13, iron);
    w.beam([s * 1.39, 8.24, -1.86], [0, 9.19, -1.86], 0.13, iron);
  }
  w.vent(-2.56, 7.14, -1.86, 1.93, 1.57);
  shiftHand(w, 2.43, 2.55, 0.5, ochre);
}

function plates(w: Workshop) {
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 2.1;
    w.box(x, 0.035, 0, 2.03, 0.16, 3.39, ink);
    w.box(x, 0.13, 0, 1.77, 0.12, 3.11, steel);
    for (const s of sides) w.plate(x, 0.204, s * 1.31, 1.49, 0.19, chaser, true);
    for (let j = 0; j <= i; j++) w.plate(x + (j - i / 2) * 0.37, 0.205, 0, 0.16, 1.48, ink, true);
  }
}

function bench(w: Workshop) {
  for (const s of sides) w.box(s * 1.19, 0.46, 0, 0.21, 1.16, 0.54, iron);
  w.box(0, 0.59, 0.13, 3.34, 0.16, 0.77, cedar);
  w.box(0, 1.03, -0.22, 3.34, 0.46, 0.19, oxide);
  w.box(0.96, 0.72, 0.23, 0.58, 0.07, 0.39, light, -0.33);
  w.drum(-0.84, 0.86, 0.22, 0.23, 0.44, brass, 6);
  w.drum(-0.84, 1.09, 0.22, 0.18, 0.04, iron, 6);
}

function tickets(w: Workshop) {
  for (let i = 0; i < 5; i++) {
    const x = i * 0.6 - 1.2,
      y = 0.14 + Math.sin(i * 2) * 0.069,
      z = 0.53 * Math.sin(i * 1.2);
    w.box(x, y, z, 0.46, 0.05, 0.97, porcelain, 0.2 * i, 0, 0.07);
    w.box(x, y + 0.04, z, 0.28, 0.027, 0.09, i === 1 ? quench : ink, 0.2 * i);
  }
}

function spools(w: Workshop) {
  for (const s of sides) {
    const x = s * 0.86;
    w.drum(x, 0.69, 0, 0.61, 1.19, copper, 7);
    for (const y of [0.11, 1.28]) w.drum(x, y, 0, 0.77, 0.17, steel, 7);
    w.drum(x, 1.38, 0, 0.24, 0.061, s === 1 ? ink : amber, 6);
  }
}

function shift(w: Workshop) {
  shiftHand(w, -0.62, 0, 0);
  shiftHand(w, 0.53, 0, 0.23, enamel);
}

export const ironbloomWorks: Record<string, (w: Workshop) => void> = {
  casting,
  crane,
  kiln,
  press,
  freight,
  threshold,
  lodging,
  rack,
  booth,
  mess,
  baths,
  laundry,
  apricot,
  tractor,
  cart,
  boots,
  plates,
  bench,
  tickets,
  spools,
  wheel,
  lamp,
  sealed,
  tram,
  shift,
};
