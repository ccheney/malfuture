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
  light,
  paint,
  porcelain,
  steel,
  type Paint,
  type Workshop,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const vermilion = paint([0.79, 0.144, 0.054], 0, 0, 0.29);
const oxide = paint([0.42, 0.105, 0.067]);
const ochre = paint([0.97, 0.56, 0.08]);
const arc = paint([0.18, 0.72, 0.96], 0.78);
const heat = { ...paint([1, 0.24, 0.04], 1.19), blinkMode: BLINK_MODE.PIPELINE_PULSE };
const lamps = [amber, glass, blue, light, glass, amber, glass, ink, blue] as const;

// A single recess and one outward quad per pane. Each shift leaves a
// different pattern of kitchen lights, including on the service alleys.
function windows(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  yaw: number,
  span: number,
  n: number,
  h: number,
  phase: number
) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw),
    pitch = span / n;
  function pane(cx: number, width: number, height: number, depth: number, material: Paint) {
    const point = (u: number, v: number) =>
      [x + (cx + u) * c + depth * s, y + v, z - (cx + u) * s + depth * c] as const;
    const a = width / 2,
      b = height / 2;
    w.addQuad(point(-a, -b), point(a, -b), point(a, b), point(-a, b), material);
  }
  pane(0, span, h, 0.015, ink);
  for (let i = 0; i < n; i++)
    pane((i - (n - 1) / 2) * pitch, pitch * 0.77, h * 0.72, 0.042, lamps[(phase + i * 2) % lamps.length]);
}

function chimney(w: Workshop, x: number, y: number, z: number, h: number, r: number) {
  w.drum(x, y + h * 0.5, z, r * 0.77, h, iron, 8, r);
  for (const level of [0.12, 0.71, 0.91, 1]) {
    w.drum(
      x,
      y + h * level,
      z,
      r * (1.09 - 0.22 * level),
      level === 0.71 ? h * 0.13 : r * 0.24,
      level === 0.71 ? vermilion : steel
    );
  }
  w.drum(x, y + h + r * 0.13, z, r * 0.66, r * 0.065, ink);
  w.drum(x, y + h + r * 0.17, z, r * 0.47, r * 0.038, heat);
}

// The line shaft runs right through the upper hall. Unequal chimneys,
// iron cheeks and the teeth on its flywheel break up the skyline.
function crown(w: Workshop) {
  w.foot(14, 12);
  w.course(0, 0.17, -0.28, 13.44, 3.39, 10.63, 1.11, steel);
  w.course(0, 3.56, -0.28, 13.82, 0.62, 10.91, 1.02, ink);
  windows(w, 0, 1.94, -5.595, Math.PI, 10.74, 9, 1.83, 2);
  w.box(0, 1.77, 5.08, 4.68, 3.18, 0.32, iron);
  for (let i = 0; i < 3; i++) w.box(0, 0.23 + i * 0.18, 5.82 - i * 0.24, 4.64, 0.21, 0.34, i === 2 ? ochre : steel);
  w.course(0, 4.18, -1.13, 4.68, 15.7, 6.24, 0.57, iron);
  w.box(0, 11.34, 2.21, 3.86, 15.23, 0.53, ink);
  for (let i = 0; i < 9; i++) w.plate(0, 4.75 + i * 1.06, 2.49, 2.97, 0.54, i % 3 ? heat : amber);
  for (const s of sides) {
    const x = s * 4.06;
    windows(w, x, 1.93, 5.04, 0, 2.91, 3, 1.47, s + 1);
    windows(w, s * 6.72, 2.12, -0.28, (s * Math.PI) / 2, 7.31, 6, 1.39, 4);
    w.plate(s * 1.05, 1.85, 5.25, 1.87, 2.35, glass);
    w.plate(s * 1.05, 2.66, 5.28, 1.64, 0.24, arc);
    w.box(x, 3.21, 5.21, 3.29, 0.27, 1.24, vermilion, 0, 0, 0.18);
    w.course(x, 4.18, -0.57, 4.87, 11.98, 8.93, 0.58, oxide);
    for (let floor = 0; floor < 5; floor++) {
      const y = 5.42 + 2.26 * floor;
      windows(w, x, y, 3.895, 0, 3.73, 3, 1.61, floor + 2 + s);
      windows(w, x, y, -5.035, Math.PI, 3.61, 3, 1.61, 2 * floor + 3 + s);
      windows(w, s * 6.495, y, -0.57, (s * Math.PI) / 2, 7.22, 6, 1.51, 3 * floor + 1 + s);
      w.box(x, y - 0.94, 4.15, 4.52, 0.34, 0.91, floor % 2 ? steel : vermilion);
    }
    for (const y of [6.53, 13.33]) {
      w.box(s * 6.57, y, -0.57, 0.34, 0.41, 7.19, vermilion);
      w.box(s * 6.79, y, -0.57, 0.11, 0.12, 5.72, brass);
    }
    w.box(s * 5.96, 9.82, 4.52, 0.34, 11.82, 0.34, iron);
    w.box(s * 5.96, 10.19, 4.73, 0.17, 10.5, 0.11, amber);
    for (const z of [-3.94, 2.73]) w.box(s * 6.47, 10.12, z, 0.52, 12.42, 0.44, steel);
    w.course(x, 15.83, -0.57, 5.46, 0.71, 9.57, 0.73, iron);
    w.course(x, 16.54, -0.53, 5.04, 1.39, 8.88, 0.71, vermilion);
    w.vent(s * 5.42, 17.94, 2.21, 1.64, 2.24);
    chimney(w, x, 17.93, -2.51, 8.45 - 1.48 * s, 1.58);
    w.beam([s * 5.12, 17.93, -0.14], [s * 0.67, 20.96, -0.14], 0.71, ochre);
    w.beam([s * 4.82, 17.93, -3.57], [s * 0.67, 20.96, -3.57], 0.53, steel);
    w.box(s * 1.24, 11.31, -4.39, 0.42, 14.36, 0.4, copper);
    for (const y of [7.06, 11.57, 16.11]) w.box(s * 1.24, y, -4.4, 0.69, 0.35, 0.66, brass);
    w.beam([s * 1.37, 14.46, 2.17], [s * 1.37, 14.46, 4.43], 0.37, iron);
  }
  w.box(0, 14.52, 4.19, 10.79, 0.42, 1.23, ochre);
  w.box(0, 15.42, 4.72, 10.63, 0.17, 0.14, brass);
  for (let i = -3; i <= 3; i++) w.box(i * 1.7, 14.96, 4.72, 0.13, 1.02, 0.14, iron);
  // The wheel turns in front of both wings, clear of the roof vents.
  w.addCylinder(0, 20.84, -4.58, 1.21, 1.21, 0.33, 10, { ...oxide, axis: 'z' });
  w.addCylinder(0, 20.84, -4.81, 0.87, 0.91, 0.22, 8, { ...brass, axis: 'z' });
  w.addCylinder(0, 20.84, -4.99, 0.53, 0.53, 0.19, 8, { ...ink, axis: 'z' });
  for (let i = 0; i < 7; i++) windows(w, 0, 5.31 + i * 1.96, -4.25, Math.PI, 1.66, 2, 0.94, i + 1);
  w.addCylinder(0, 20.84, 0.11, 1.39, 1.54, 9.2, 10, { ...steel, axis: 'z' });
  const rotor = w.vertexCount;
  for (let i = 0; i < 20; i++) {
    const a = (i * Math.PI) / 10;
    w.box(4.33 * Math.cos(a), 20.84 + 4.33 * Math.sin(a), 4.74, 0.81, 1.49, 0.96, i % 5 ? vermilion : ochre, 0, a);
    if (i % 5 === 0) w.box(4.94 * Math.cos(a), 20.84 + 4.94 * Math.sin(a), 4.74, 0.59, 0.96, 0.86, steel, 0, a);
  }
  for (let i = 0; i < 4; i++) w.box(0, 20.84, 4.74, 8.35, 0.46, 0.53, i === 0 ? amber : brass, 0, (i * Math.PI) / 4);
  w.markSpinRange(rotor, SPIN_PART.TURBINE_Z, 0, 20.84);
  w.addCylinder(0, 20.84, 4.94, 1.08, 1.37, 1.35, 10, { ...ink, axis: 'z' });
  w.addCylinder(0, 20.84, 5.69, 0.73, 0.73, 0.27, 8, { ...heat, axis: 'z' });
}

// The upper floors stop short of the east wall to leave a loading terrace.
// A short slewing derrick lowers baskets of parts into that open notch.
function tower(w: Workshop) {
  w.foot(9, 8);
  w.course(0, 0.17, -0.36, 8.43, 2.94, 6.87, 0.56, oxide);
  windows(w, 0, 1.65, -3.795, Math.PI, 6.97, 6, 1.57, 5);
  w.box(-1.94, 1.62, 3.15, 3.18, 2.82, 0.27, ink);
  for (let j = 0; j < 5; j++) w.plate(-1.94, 0.64 + j * 0.45, 3.3, 2.85, 0.32, j === 4 ? heat : steel);
  w.box(1.58, 1.84, 3.2, 2.94, 1.93, 0.3, glass);
  for (let j = 0; j < 3; j++) w.plate(0.69 + j * 0.89, 1.91, 3.36, 0.71, 1.33, j === 0 ? arc : amber);
  for (let level = 0; level < 5; level++) {
    const y = 3.11 + level * 2.1,
      narrow = level > 1;
    const x = narrow ? -1.31 : 0,
      width = narrow ? 5.46 : 8.04;
    w.course(x, y, -0.44, width + 0.46, 0.31, 7.04, 0.58, narrow ? iron : ochre);
    w.course(x, y + 0.31, -0.44, width, 1.79, 6.46, 0.54, level % 2 ? steel : iron);
    windows(w, x, y + 1.21, 2.79, 0, width - 1.2, narrow ? 4 : 6, 1.29, level);
    windows(w, x, y + 1.21, -3.67, Math.PI, width - 1.2, narrow ? 4 : 6, 1.27, level + 3);
    windows(w, -4.03, y + 1.21, -0.44, -Math.PI / 2, 4.95, 4, 1.29, 7 + level);
    windows(w, x + width / 2, y + 1.21, -0.44, Math.PI / 2, 4.95, 4, 1.24, 1 + level);
    w.box(x, y + 0.51, 3.22, width - 1.29, 0.49, 0.85, level % 2 ? vermilion : oxide);
    if (level < 2) w.box(2.38, y + 0.87, 3.42, 0.69, 0.77, 0.44, porcelain);
  }
  w.course(2.88, 7.31, -0.36, 2.92, 0.37, 6.84, 0.29, ochre);
  w.course(2.84, 7.68, -2.18, 2.47, 3.1, 2.31, 0.25, vermilion);
  w.vent(2.84, 10.79, -2.18, 1.98, 1.58);
  w.box(2.91, 7.72, 0.81, 1.78, 0.1, 3.24, iron);
  for (const s of sides) {
    w.box(-1.32 + s * 2.19, 8.48, 3.34, 0.27, 10.84, 0.37, ochre);
    w.box(-1.32 + s * 2.19, 9.56, 3.57, 0.13, 7.67, 0.09, light);
    w.box(-1.32 + s * 1.61, 8.47, -3.72, 0.19, 10.72, 0.37, copper);
    w.box(s * 4.19, 1.72, -0.19, 0.23, 2.71, 2.97, iron);
    w.box(s * 4.33, 2.59, -0.19, 0.06, 0.27, 2.52, amber);
    w.beam([s * 4.11, 1.21, 2.79], [s * 3.12, 3.22, 3.34], 0.36, steel);
  }
  // The back of each landing opens onto a common fire escape.
  for (let i = 0; i < 5; i++) {
    const y = 3.43 + i * 2.1;
    w.box(-1.32, y, -3.84, 3.27, 0.18, 0.32, steel);
    w.box(-1.32, y + 0.83, -3.91, 3.05, 0.14, 0.16, ochre);
  }
  for (let i = 0; i < 4; i++) {
    const sign = i % 2 ? 1 : -1;
    w.beam(
      [-4.23, 3.27 + i * 2.56, -2.96 * sign - 0.44],
      [-4.23, 5.83 + i * 2.56, 2.96 * sign - 0.44],
      0.26,
      vermilion
    );
  }
  w.box(-4.19, 8.49, -3.42, 0.43, 10.55, 0.41, iron);
  w.box(-4.19, 8.49, 2.52, 0.43, 10.55, 0.41, iron);
  w.box(-4.41, 8.49, 2.52, 0.07, 9.95, 0.21, arc);
  w.box(1.64, 2.99, 3.51, 3.24, 0.17, 0.85, vermilion, 0, 0, 0.19);
  w.box(2.83, 9.31, -0.99, 1.79, 1.97, 0.31, iron);
  for (let i = 0; i < 5; i++) w.plate(2.83, 8.69 + i * 0.32, -0.82, 1.49, 0.16, i === 2 ? heat : steel);
  w.box(4.09, 9.15, -2.18, 0.18, 2.77, 0.29, steel);
  for (const s of sides) w.box(2.91 + s * 0.64, 7.83, 0.81, 0.16, 0.13, 2.93, amber);
  w.course(-1.31, 13.61, -0.44, 5.91, 0.62, 7.08, 0.61, vermilion);
  w.vent(-0.58, 14.24, -2.26, 2.71, 1.89);
  w.mast(-3.54, 14.23, -2.69, 2.82);
  w.drum(-1.23, 14.58, 0.72, 1.27, 0.76, ink, 10, 1.61);
  w.drum(-1.23, 15, 0.72, 1.24, 0.28, brass, 10);
  const swivel = w.vertexCount;
  w.box(-0.04, 15.43, 0.72, 7.46, 0.63, 1.21, ochre);
  w.box(-3.1, 15.04, 0.72, 1.18, 1.45, 1.47, oxide);
  for (const s of sides) {
    const z = 0.72 + s * 0.44;
    w.beam([-2.11, 15.72, z], [-1.31, 18.41, z], 0.24, ochre);
    w.beam([-0.52, 15.72, z], [-1.31, 18.41, z], 0.24, ochre);
    w.beam([-1.31, 18.41, z], [3.53, 15.75, z], 0.098, iron);
    w.addCylinder(3.13, 15.42, z + s * 0.16, 0.37, 0.37, 0.16, 8, { ...iron, axis: 'z' });
    w.box(3.13, 13.86, z, 0.087, 2.89, 0.087, ink);
    w.box(3.13, 12.03, z, 1.27, 0.59, 0.14, steel);
  }
  w.box(-1.31, 18.52, 0.72, 0.6, 0.34, 1.41, vermilion);
  w.box(-1.31, 18.84, 0.72, 0.31, 0.31, 0.31, beacon);
  w.box(3.13, 12.46, 0.72, 1.27, 0.31, 0.99, ochre);
  w.box(3.13, 11.98, 0.72, 1.11, 0.66, 0.81, copper);
  w.box(3.13, 11.51, 0.72, 1.27, 0.29, 0.99, iron);
  for (let i = -2; i < 3; i++) w.box(1.06 + i * 0.56, 15.44, 1.344, 0.24, 0.51, 0.06, ink, 0, -0.33);
  w.markSpinRange(swivel, SPIN_PART.CRANE_Y, -1.23, 0.72);
}

// Northlight glazing over the sewing floor. The aprons and the boilers
// share the same hot line down the rear of the block.
function block(w: Workshop) {
  w.foot(8, 7);
  w.course(0, 0.17, -0.29, 7.66, 2.69, 6.17, 0.62, steel);
  w.course(0, 2.86, -0.29, 7.94, 0.31, 6.37, 0.52, ochre);
  w.course(0, 3.17, -0.29, 7.34, 5.86, 5.87, 0.54, oxide);
  w.plate(-1.62, 1.37, 2.82, 1.67, 2.36, ink);
  w.plate(-1.62, 1.74, 2.84, 1.41, 1.08, glass);
  w.plate(-1.62, 2.42, 2.85, 1.23, 0.15, arc);
  windows(w, 1.13, 1.62, 2.795, 0, 3.91, 4, 1.37, 4);
  windows(w, 0, 1.62, -3.375, Math.PI, 5.91, 5, 1.37, 5);
  for (let i = 0; i < 3; i++) {
    const y = 4.17 + i * 1.86;
    windows(w, 0, y, 2.645, 0, 6.01, 5, 1.32, i * 3);
    windows(w, 0, y, -3.225, Math.PI, 6.01, 5, 1.32, i + 2);
    for (const s of sides) windows(w, s * 3.67, y, -0.29, (s * Math.PI) / 2, 4.73, 4, 1.16, i + 1 + s);
    w.box(0, y - 0.71, 2.93, 6.58, 0.33, 0.84, i === 1 ? ochre : iron);
  }
  for (const s of sides) {
    w.box(3.12 * s, 5.89, 2.96, 0.24, 5.71, 0.36, vermilion);
    w.box(s * 2.61, 6.02, -3.29, 0.23, 5.86, 0.32, copper);
    w.beam([s * 3.75, 0.22, 2.76], [s * 3.47, 2.92, 1.18], 0.41, iron);
    w.box(s * 3.78, 1.17, -0.93, 0.28, 1.98, 1.87, iron);
  }
  w.box(0, 9.12, -0.21, 7.65, 0.24, 6.16, ink);
  // Each pitched roof returns vertically in a strip of blue glass.
  for (let i = 0; i < 3; i++) {
    const z = -2.27 + i * 2;
    w.box(0, 9.69, z, 6.92, 0.17, 2.19, i === 1 ? vermilion : steel, 0, 0, -0.48);
    w.box(0, 9.73, z + 0.86, 6.94, 1.01, 0.18, glass);
    for (let j = -2; j <= 2; j++) w.plate(j * 1.28, 9.75, z + 0.96, 1.17, 0.66, j === 1 ? light : blue);
    for (const s of sides) {
      const x = s * 3.46;
      w.addTriangle([x, 9.18, z - 0.97], [x, 9.18, z + 0.94], [x, 10.2, z + 0.94], null, null, null, iron, [s, 0, 0]);
      w.box(s * 3.51, 9.73, z, 0.13, 0.26, 2.24, brass, 0, 0, -0.48);
      w.box(s * 3.72, 4.99 + 1.86 * i, -0.29, 0.23, 0.19, 4.91, steel);
    }
  }
  chimney(w, -2.32, 9.59, -2.19, 2.29, 0.86);
  for (const s of sides) {
    w.box(s * 2.44, 7.46, 3.01, 0.13, 0.13, 0.74, iron);
    w.box(s * 3.94, 1.55, -0.93, 0.09, 0.29, 1.31, amber);
  }
  w.box(-1.63, 2.81, 3.06, 2.01, 0.19, 0.78, vermilion, 0, 0, 0.21);
  w.box(0, 7.42, 3.25, 5.03, 0.064, 0.067, iron);
  for (let i = -2; i < 3; i++) w.box(i * 0.89, 6.96, 3.25, 0.68, 0.93, 0.09, i % 2 ? blue : porcelain, 0, i * 0.06);
}

// Octagonal shift station at a street corner. The three brass mouths of
// its whistle travel together around the steam riser.
function corner(w: Workshop) {
  w.foot(5.6, 5.6);
  const octagon = { angleOffset: Math.PI / 8 };
  const wall = 2.43 * Math.cos(Math.PI / 8);
  w.drum(0, 3.46, 0, 2.43, 6.58, { ...oxide, ...octagon });
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    for (let j = 0; j < 3; j++) {
      if (i === 0 && j === 0) continue;
      windows(w, s * wall, 1.38 + 2.06 * j, c * wall, a, 1.64, 2, 1.27, i + j * 3);
    }
    const b = a + Math.PI / 8;
    w.box(2.39 * Math.sin(b), 3.51, 2.39 * Math.cos(b), 0.21, 6.57, 0.29, iron, b);
  }
  w.box(0, 1.34, 2.33, 1.62, 2.36, 0.26, ink);
  w.plate(0, 1.47, 2.48, 1.31, 1.92, glass);
  w.plate(0, 2.18, 2.5, 0.93, 0.19, arc);
  for (let i = 0; i < 3; i++) {
    w.drum(0, 2.61 + 2.06 * i, 0, 2.74, 0.28, { ...octagon, ...(i === 1 ? steel : vermilion) });
  }
  w.box(0, 2.55, 2.5, 1.85, 0.22, 0.57, ochre, 0, 0, 0.18);
  for (const s of sides) {
    w.box(s * 1.03, 1.43, 2.29, 0.22, 2.53, 0.21, brass);
    w.box(s * 1.03, 1.89, 2.44, 0.13, 0.87, 0.1, light);
    w.box(s * 2.31, 3.57, 1.06, 0.26, 4.76, 0.39, steel, (s * Math.PI) / 8);
    w.box(s * 2.46, 3.57, 1.21, 0.11, 4.12, 0.14, arc, (s * Math.PI) / 8);
  }
  w.drum(0, 7.18, 0, 1.59, 0.67, iron, 8, 2.47);
  w.drum(0, 7.64, 0, 1.28, 0.29, brass);
  w.drum(0, 8.14, 0, 0.51, 1.11, steel);
  const horn = w.vertexCount;
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3;
    w.addPrism(Math.sin(a) * 1.19, 8.29, Math.cos(a) * 1.19, 8, 0.61, 0.18, 1.74, {
      ...copper,
      axis: 'z',
      rot: [-0.19, a, 0],
    });
    w.addCylinder(Math.sin(a) * 2.06, 8.46, Math.cos(a) * 2.06, 0.64, 0.64, 0.16, 8, {
      ...ochre,
      axis: 'z',
      rot: [-0.19, a, 0],
    });
    w.addCylinder(Math.sin(a) * 2.14, 8.48, Math.cos(a) * 2.14, 0.54, 0.54, 0.027, 8, {
      ...ink,
      axis: 'z',
      rot: [-0.19, a, 0],
    });
  }
  w.markSpinRange(horn, SPIN_PART.RADAR_Y, 0, 0);
  w.drum(0, 8.82, 0, 0.27, 0.28, beacon);
}

// A retired tram shed is now a counter for lunch tins. Its barrel vault
// has a narrow row of roof lights and an enamel rail over the open hatch.
function arcade(w: Workshop) {
  w.foot(5.5, 4);
  w.course(0, 0.17, -0.65, 5.08, 3.08, 2.51, 0.24, oxide);
  windows(w, 0, 1.97, -1.905, Math.PI, 4.44, 4, 1.27, 5);
  for (const s of sides) {
    windows(w, s * 2.54, 1.94, -0.65, (s * Math.PI) / 2, 1.92, 2, 1.23, 3 + s);
    w.box(s * 2.38, 1.76, 1.56, 0.22, 3.18, 0.24, iron);
    w.box(s * 2.38, 2.12, 1.72, 0.12, 1.48, 0.11, amber);
    w.box(s * 2.38, 3.23, -0.06, 0.42, 0.23, 3.84, ochre);
  }
  w.plate(0, 1.87, 0.63, 4.34, 2.38, ink);
  w.box(0, 0.71, 1.01, 4.21, 1.07, 0.82, vermilion);
  w.box(0, 1.32, 1.14, 4.53, 0.16, 1.07, cedar);
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.8;
    w.plate(x, 2.64, 0.65, 0.64, 0.55, i % 2 ? light : amber);
    w.box(x, 1.57, 1.12, 0.52, 0.34, 0.51, i % 2 ? blue : steel);
    w.box(x, 1.76, 1.12, 0.56, 0.07, 0.53, porcelain);
  }
  w.box(0, 3.14, 1.71, 4.43, 0.57, 0.24, vermilion);
  for (let i = -4; i <= 4; i++) w.plate(i * 0.46, 3.15, 1.86, 0.29, 0.31, i % 3 ? porcelain : ochre);
  const point = (i: number, z: number) => {
    const a = (i * Math.PI) / 8;
    return [2.52 * Math.cos(a), 3.3 + 1.49 * Math.sin(a), z] as const;
  };
  for (let i = 0; i < 8; i++) {
    w.addQuad(
      point(i, 1.76),
      point(i, -1.92),
      point(i + 1, -1.92),
      point(i + 1, 1.76),
      i === 3 || i === 4 ? glass : steel
    );
    for (const s of sides) {
      const z = s === 1 ? 1.76 : -1.92;
      w.addTriangle([0, 3.3, z], point(i, z), point(i + 1, z), null, null, null, s === 1 ? oxide : iron, [0, 0, s]);
      w.beam(point(i, z), point(i + 1, z), 0.15, s === 1 ? vermilion : iron);
    }
  }
  for (let j = 0; j < 4; j++) w.box(0, 4.79, -1.32 + j * 0.81, 0.89, 0.096, 0.47, amber);
  w.box(0, 3.79, 1.79, 2.67, 0.42, 0.11, ochre);
  w.box(0, 0.76, 1.45, 3.62, 0.48, 0.14, iron);
  for (let i = -4; i < 5; i++) w.plate(i * 0.39, 0.76, 1.54, 0.19, 0.31, i % 3 ? steel : amber);
  for (const s of sides) {
    w.box(s * 2.55, 1.04, -0.65, 0.17, 0.15, 2.14, brass);
    w.box(s * 2.55, 2.91, -0.65, 0.26, 0.24, 2.53, vermilion);
    w.box(s * 2.31, 1.72, -1.82, 0.26, 3.19, 0.31, iron);
    w.box(s * 2.31, 2.61, -1.966, 0.19, 0.58, 0.066, amber);
  }
  w.box(0, 0.72, -1.91, 3.74, 0.27, 0.15, steel);
  w.box(0, 3.26, -1.93, 4.57, 0.15, 0.13, ochre);
  for (let i = -1; i <= 1; i++) w.box(i * 0.86, 3.85, -1.94, 0.72, 0.48, 0.11, i === 0 ? arc : glass);
}

export const ironbloomTowers: Record<string, (w: Workshop) => void> = { crown, tower, block, corner, arcade };
