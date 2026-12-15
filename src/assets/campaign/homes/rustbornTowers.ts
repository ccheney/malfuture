import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  beacon,
  brass,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  steel,
  type Workshop,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const oxide = paint([0.38, 0.14, 0.08]),
  enamel = paint([0.85, 0.18, 0.052]),
  yellow = paint([0.96, 0.61, 0.085]);
const teal = paint([0.064, 0.41, 0.42]),
  cream = paint([0.98, 0.83, 0.56]);
const flare = { ...paint([1, 0.23, 0.038], 1.14), blinkMode: BLINK_MODE.PIPELINE_PULSE };
const bulbs = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };

// Reclaimed coach glazing. On narrow lots the alley walls are nearly as
// visible as the road wall. Only the window faces need additional geometry.
function glazing(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  cols: number,
  offset: number
) {
  for (const s of sides) {
    for (let i = 0; i < cols; i++) {
      const u = (i + 0.5) / cols - 0.5;
      const pane = (i + offset + (s > 0 ? 1 : 3)) % 5;
      const m = pane === 1 ? amber : pane === 2 ? glass : ink;
      const inset = cols >= 5 ? 1.62 : 1.08;
      const px = x + (width - inset) * u,
        pz = z + (depth - inset) * u;
      const a = ((width - inset) * 0.39) / cols,
        b = ((depth - inset) * 0.38) / cols;
      const X = x + s * (width * 0.5 + 0.02),
        Z = z + s * (depth * 0.5 + 0.02);
      w.addQuad(
        [px - a * s, y - 0.49, Z],
        [px + a * s, y - 0.49, Z],
        [px + a * s, y + 0.49, Z],
        [px - a * s, y + 0.49, Z],
        m
      );
      w.addQuad(
        [X, y - 0.49, pz + b * s],
        [X, y - 0.49, pz - b * s],
        [X, y + 0.49, pz - b * s],
        [X, y + 0.49, pz + b * s],
        pane === 3 ? light : ink
      );
      if (s > 0) w.plate(px, y + 0.28, Z + 0.018, a * 1.72, 0.09, pane === 0 ? mint : steel);
      else if (pane === 0) {
        const ledge = Z - 0.017;
        w.addQuad(
          [px + a, y - 0.39, ledge],
          [px - a, y - 0.39, ledge],
          [px - a, y - 0.21, ledge],
          [px + a, y - 0.21, ledge],
          flare
        );
      }
    }
  }
}

function stack(w: Workshop, x: number, y: number, z: number, r: number, h: number) {
  w.drum(x, y + h * 0.5, z, r, h, iron, 7, r * 1.32);
  w.drum(x, y + h * 0.39, z, r * 1.48, h * 0.39, copper, 7);
  w.drum(x, y + h - 0.53, z, r * 1.24, 0.31, flare, 7);
  w.drum(x, y + h, z, r * 1.44, 0.33, steel, 7);
  w.drum(x, y + h + 0.17, z, r, 0.04, ink, 7);
}

// One pod is always in the air. The landing deck of the short stack
// clears the slung carriage even at the extremes of the roof crane's arc.
function crown(w: Workshop) {
  w.course(0, -0.22, -0.47, 13.92, 1.03, 10.82, 1.17, iron);
  w.course(0, 0.81, -0.37, 12.64, 3.69, 9.83, 0.91, oxide);
  w.course(0, 4.5, -0.12, 13.59, 0.57, 10.98, 0.89, yellow);
  glazing(w, 0, 2.99, -0.37, 12.64, 9.83, 8, 2);
  // Truck doors under a striped collision rail, with a pedestrian stair.
  for (const s of sides) {
    const x = 3.31 * s;
    w.box(x, 2.39, 4.68, 4.53, 3.26, 0.31, ink);
    for (let i = 0; i < 6; i++) w.plate(x, 1.23 + i * 0.45, 4.86, 4.19, 0.32, i === 4 ? bulbs : steel);
    w.box(x, 0.41, 5.4, 4.04, 0.18, 1.52, steel, 0, 0, 0.57);
    w.box(x, 4.38, 5.04, 4.91, 0.34, 1.62, enamel, 0, 0, 0.19);
  }
  w.plate(0, 2.04, 4.57, 1.52, 2.47, teal);
  w.plate(0, 2.44, 4.59, 1.11, 1.02, amber);
  for (let i = 0; i < 3; i++) w.box(0, 0.68 - i * 0.26, 5.09 + i * 0.38, 1.73, 0.26, 0.41, brass);

  for (const s of sides) {
    const x = s * 3.11,
      floors = s < 0 ? 6 : 4;
    for (let level = 0; level < floors; level++) {
      const y = 5.07 + level * 2.67;
      const z = level % 2 ? 0.39 : -0.17;
      w.course(x, y, z, 5.49, 2.38, 8.05, 0.41, level % 3 ? copper : teal);
      glazing(w, x, y + 1.47, z, 5.49, 8.05, 4, level + s);
      w.box(x, y + 2.52, z, 5.92, 0.3, 8.63, level % 2 ? iron : enamel);
      w.box(x, y + 0.32, z + 4.32, 5.11, 0.18, 0.91, steel);
      w.box(x, y + 0.65, z + 4.72, 5.06, 0.55, 0.11, level % 3 ? oxide : yellow);
      for (let i = -2; i <= 2; i++) w.plate(x + 0.94 * i, y + 0.71, z + 4.79, 0.43, 0.17, i ? ink : light);
    }
    const top = 5.07 + floors * 2.67;
    // The X braces and exposed waste-heat line span several floors.
    for (let i = 0; i < floors / 2; i++) {
      const y = 5.07 + i * 5.34;
      for (const t of sides)
        w.beam([s * 6.22, y, t * 3.71], [s * 6.22, y + 5.34, -t * 3.71], 0.31, y > 11 ? steel : yellow);
    }
    w.box(s * 6.28, (top + 5) / 2, -3.78, 0.54, top - 5, 0.54, iron);
    w.box(s * 6.58, (top + 5) / 2, -3.78, 0.12, top - 5, 0.19, flare);
    // A stack salvaged from a convoy tractor sits behind each house.
    stack(w, x * 1.47, 5.07, -4.99, 0.62, top - (s > 0 ? 4.27 : 0.92));
    w.vent(x + 1, top + 0.01, -2.01, 2.52, 2.51);
  }
  w.box(0, 10.43, -0.04, 1.21, 11.14, 7.65, iron);
  w.box(0, 13.24, -3.88, 0.79, 16.37, 0.37, brass);
  w.beam([-3.13, 21.01, 0], [-1.97, 23.12, 0], 0.52, steel);
  w.beam([-0.63, 21.01, 0], [-1.97, 23.12, 0], 0.52, steel);
  for (const s of sides) {
    w.box(3.11 * s, 4.81, 5.39, 5.59, 0.16, 0.18, flare);
    w.box(3.11 * s, 4.81, -5.64, 3.52, 0.24, 0.21, amber);
  }
  w.drum(-1.97, 23.06, 0, 1.63, 0.52, ink, 10);
  w.drum(-1.97, 23.43, 0, 1.49, 0.24, amber, 10);
  const crane = w.vertexCount;
  w.box(-0.26, 24.19, 0, 12.61, 1.31, 1.4, yellow);
  w.box(-1.97, 26.03, 0, 0.46, 3.72, 0.74, enamel);
  w.box(-1.97, 27.93, 0, 0.35, 0.33, 0.4, beacon);
  w.box(-5.42, 23.91, 0, 2.32, 2.08, 2.64, iron);
  for (const s of sides) {
    w.beam([-1.97, 27.75, 0], [-5.57, 24.98, s * 0.61], 0.18, steel);
    w.beam([-1.97, 27.75, 0], [5.71, 24.79, s * 0.61], 0.17, steel);
    w.beam([4.69, 23.65, s * 0.49], [4.69, 20.17, s * 1.24], 0.12, ink);
  }
  for (let i = 0; i < 9; i++) w.box(-3.81 + i * 1.07, 24.17, 0, 0.55, 1.31, 1.45, ink, 0, 0.46);
  w.course(4.69, 17.53, 0, 3.86, 2.61, 3.39, 0.32, teal);
  glazing(w, 4.69, 18.93, 0, 3.86, 3.39, 3, 2);
  w.box(4.69, 20.19, 0, 4.13, 0.23, 3.51, cream);
  w.box(4.69, 17.51, 0, 4.05, 0.29, 3.53, enamel);
  w.markSpinRange(crane, SPIN_PART.CRANE_Y, -1.97, 0);
}

// The flats wrap around a cylindrical cooling shaft. Keep the individual
// panes flush with the chord of each facet, including the rear tenements.
function tower(w: Workshop) {
  w.course(0, -0.18, 0, 8.93, 0.59, 7.88, 1.04, iron);
  w.course(0, 0.41, -0.36, 7.94, 2.97, 6.49, 0.86, teal);
  glazing(w, 0, 1.97, -0.36, 7.94, 6.49, 5, 4);
  w.course(0, 3.38, 0, 8.69, 0.48, 7.81, 1.49, enamel);
  w.box(-1.39, 1.64, 2.96, 1.71, 2.51, 0.22, ink);
  w.plate(-1.39, 2.06, 3.09, 1.32, 1.21, mint);
  w.box(0, 3.08, 3.18, 6.28, 0.22, 1.53, yellow, 0, 0, 0.19);
  for (let i = 0; i < 5; i++) w.plate(0.1 + i * 0.54, 0.95, 2.92, 0.33, 0.51, brass);

  const facets = 12;
  for (let j = 0; j < 4; j++) {
    const y = 3.86 + 2.61 * j,
      radius = 3.34 - j * 0.21;
    w.drum(0, y + 1.12, 0, radius, 2.24, j % 2 ? oxide : copper, facets);
    w.drum(0, y + 2.42, 0, radius + 0.24, 0.38, j === 1 ? yellow : steel, facets, radius + 0.51);
    for (let i = 0; i < facets; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / facets;
      const d = radius * Math.cos(Math.PI / facets) + 0.026;
      const point = (u: number, h: number) =>
        [Math.sin(a) * d + Math.cos(a) * u, y + h, Math.cos(a) * d - Math.sin(a) * u] as const;
      const material = (i + j * 2) % 5 === 0 ? amber : ink;
      w.addQuad(point(-0.59, 0.72), point(0.59, 0.72), point(0.59, 1.91), point(-0.59, 1.91), material);
      w.addQuad(point(-0.53, 0.39), point(0.53, 0.39), point(0.53, 0.54), point(-0.53, 0.54), i % 3 ? steel : mint);
    }
  }
  // Rear bypasses rise past the two roof tanks.
  for (const s of sides) {
    const x = s * 3.18;
    stack(w, x, 3.85, -2.65, 0.66, s === 1 ? 15.03 : 12.71);
    for (const y of [5.71, 10.63, 13.94]) {
      w.beam([s * 1.2, y, -1.49], [x, y, -2.65], 0.53, brass);
      w.drum(x, y, -2.65, 1.03, 0.28, ink, 7);
    }
    w.beam([s * 3.79, 3.81, 0.42], [s * 4.14, 9.19, 0.42], 0.42, yellow);
    w.beam([s * 4.14, 9.19, 0.42], [s * 2.08, 13.97, 0.42], 0.43, yellow);
    w.drum(s * 1.22, 15.22, -0.37, 1.08, 1.85, teal, 9, 1.21);
    w.drum(s * 1.22, 16.22, -0.37, 0.68, 0.33, steel, 9, 1.11);
    w.drum(s * 1.22, 16.46, -0.37, 0.49, 0.17, flare);
  }
  // Enormous radiator fan, set into the side of the old shaft.
  const cy = 11.87;
  w.addCylinder(0, cy, 2.39, 2.94, 2.59, 1.36, 16, { ...enamel, axis: 'z' });
  w.addCylinder(0, cy, 3.17, 2.62, 2.62, 0.26, 16, { ...ink, axis: 'z' });
  for (let j = 0; j < 14; j++) {
    const angle = (j * Math.PI) / 7;
    w.box(
      Math.sin(angle) * 2.78,
      cy + Math.cos(angle) * 2.78,
      3.12,
      0.67,
      0.19,
      0.14,
      j % 2 ? bulbs : yellow,
      0,
      -angle
    );
  }
  const rotor = w.vertexCount;
  for (let j = 0; j < 8; j++) {
    const a = (j * Math.PI) / 4;
    w.box(1.42 * Math.sin(a), cy + 1.42 * Math.cos(a), 3.48, 0.61, 2.07, 0.25, j % 4 ? steel : yellow, 0, 0.39 - a);
  }
  w.markSpinRange(rotor, SPIN_PART.TURBINE_Z, 0, cy);
  w.addCylinder(0, cy, 3.64, 0.54, 0.82, 0.65, 10, { ...brass, axis: 'z' });
  w.addCylinder(0, cy, 3.98, 0.32, 0.32, 0.11, 8, { ...light, axis: 'z' });
  w.mast(0, 14.31, -2.02, 3.74);
}

// Three retired sleeper cars face alternating sides of a stair core.
// The roof still picks up dispatches on the salvage band.
function block(w: Workshop) {
  w.course(0, -0.18, 0, 7.97, 0.52, 6.91, 0.56, iron);
  w.course(0, 0.34, -0.28, 7.37, 2.28, 5.55, 0.4, copper);
  glazing(w, 0, 1.67, -0.28, 7.37, 5.55, 5, 3);
  w.plate(0, 1.36, 2.53, 1.43, 2.06, ink);
  w.plate(0, 1.69, 2.56, 1.08, 0.98, amber);
  w.box(0, 2.68, 2.85, 6.81, 0.18, 1.27, yellow, 0, 0, 0.2);
  for (let i = 0; i < 3; i++) {
    const x = i === 1 ? 0.53 : -0.53;
    const z = i === 2 ? 0.26 : -0.16;
    const y = 2.62 + i * 2.29;
    w.course(x, y, z, 6.61, 2, 5.46, 0.54, [teal, enamel, oxide][i]);
    glazing(w, x, y + 1.27, z, 6.61, 5.46, 4, i);
    w.box(x, y + 2.14, z, 6.87, 0.3, 5.72, i === 1 ? cream : iron);
    for (const s of sides) {
      w.box(x, y + 0.44, z + s * 2.99, 5.55, 0.56, 0.57, i === 1 ? oxide : copper);
      for (let j = -2; j <= 2; j++) {
        const a = x + j * 1.06,
          h = y + 0.45,
          d = z + s * 3.29;
        w.addQuad(
          [a - s * 0.31, h - 0.1, d],
          [a + s * 0.31, h - 0.1, d],
          [a + s * 0.31, h + 0.1, d],
          [a - s * 0.31, h + 0.1, d],
          j ? ink : light
        );
      }
    }
  }
  // Striped side ladder doubles as a route beacon.
  w.box(3.02, 6.12, 2.63, 0.96, 7.68, 0.86, iron);
  for (let i = 0; i < 11; i++) w.plate(3.02, 2.82 + i * 0.64, 3.08, 0.71, 0.17, i % 3 ? steel : bulbs);
  w.cells(-2.19, 9.5, 0.69, 2.71, 3.33);
  // Fresh linen on the service side, over the old passenger doors.
  w.box(0, 7.13, -3.38, 6.11, 0.09, 0.09, brass);
  for (let j = -2; j <= 2; j++) w.box(j * 1.09, 6.38, -3.37, 0.94, 1.52, 0.09, j === 1 ? teal : cream, 0, j * 0.038);
  for (const s of sides) {
    w.box(3.69 * s, 2.39, -0.28, 0.14, 0.21, 4.58, flare);
    w.box(3.32 * s, 6.12, -2.64, 0.31, 6.94, 0.36, iron);
    w.box(3.32 * s, 6.12, -2.85, 0.19, 5.68, 0.12, bulbs);
  }
  w.drum(0.89, 10.49, -0.37, 0.32, 2.01, steel, 7, 0.59);
  const mast = w.vertexCount;
  for (const s of sides) {
    w.box(0.89 + s * 0.88, 11.45, -0.76, 1.91, 0.92, 0.25, teal, s * 0.42);
    w.box(0.89 + s * 1.75, 11.45, -1.15, 0.31, 1.17, 0.36, s > 0 ? light : enamel);
  }
  w.markSpinRange(mast, SPIN_PART.RADAR_Y, 0.89, -0.37);
}

// The corner rooms grew around a triangular roadside motel sign. A tire
// swings on an old fan belt above the check-in window.
function corner(w: Workshop) {
  w.course(0, -0.19, 0, 5.56, 0.53, 5.55, 0.63, oxide);
  w.course(0, 0.34, -0.26, 5.28, 2.26, 4.42, 0.71, glass);
  glazing(w, 0, 1.64, -0.26, 5.28, 4.42, 3, 3);
  w.box(-1.21, 1.43, 2, 1.34, 2.21, 0.18, teal);
  w.plate(-1.21, 1.69, 2.1, 1.06, 1.27, light);
  w.box(0.84, 1.12, 2.13, 2.31, 0.15, 0.51, brass);
  w.course(0, 2.6, 0, 5.58, 0.29, 5.51, 0.78, yellow);
  for (let i = 0; i < 2; i++) {
    const y = 2.89 + i * 2.19;
    w.course(-0.34, y, -0.26, 4.62, 2.01, 4.36, 0.44, i ? teal : enamel);
    glazing(w, -0.34, y + 1.15, -0.26, 4.62, 4.36, 3, i);
    w.box(-0.34, y + 2.08, -0.26, 4.84, 0.22, 4.81, iron);
    w.box(-0.78, y + 0.39, 2.12, 3.13, 0.52, 0.52, cream);
    for (let j = -1; j <= 1; j++) w.plate(-0.78 + j * 0.92, y + 0.39, 2.41, 0.63, 0.13, j ? teal : flare);
  }
  w.box(-0.41, 7.69, -0.29, 4.91, 0.23, 4.82, enamel, 0, 0.18);
  for (const z of [-2.32, 1.97]) {
    w.addTriangle([-2.51, 7.23, z], [1.78, 7.23, z], [1.78, 8.05, z], null, null, null, oxide, [0, 0, z]);
  }
  w.box(1.74, 7.61, -0.16, 0.14, 0.83, 4.41, oxide);
  w.box(-0.48, 7.68, -2.63, 4.74, 0.17, 0.19, flare, 0, 0.18);
  w.box(-0.36, 7.7, 2.12, 4.93, 0.38, 0.17, brass, 0, 0.18);
  w.box(-0.48, 7.86, 0.12, 2.73, 0.17, 3.14, iron, 0, 0.18);
  for (let i = -2; i <= 2; i++) w.box(-0.48, 7.97, 0.13 + i * 0.51, 2.37, 0.09, 0.21, steel, 0, 0.18);
  // The support blades close to a point on the lobby canopy.
  for (const z of [-1.09, 1.18]) w.beam([2.39, 2.87, 0], [2.39, 8.61, z], 0.48, yellow);
  w.box(2.39, 8.61, 0.57, 0.59, 0.37, 3.59, oxide);
  w.box(2.39, 8.87, 1.96, 0.31, 0.29, 0.31, beacon);
  const tire = w.vertexCount;
  w.box(1.89, 7.92, 2.29, 0.11, 1.78, 0.11, steel, 0, -0.39);
  w.addCylinder(1.55, 6.42, 2.29, 1.02, 1.02, 0.74, 12, { ...ink, axis: 'z' });
  w.addCylinder(1.55, 6.42, 2.29, 0.67, 0.67, 0.81, 10, { ...amber, axis: 'z' });
  w.addCylinder(1.55, 6.42, 2.29, 0.4, 0.4, 0.89, 7, { ...oxide, axis: 'z' });
  w.markSpinRange(tire, SPIN_PART.PENDULUM, 2.22, 8.61);
}

// A pair of old truck bonnets hinge over the alternator shop. An engine
// bobs on the lift between the counter and the rack of salvaged belts.
function arcade(w: Workshop) {
  w.course(0, -0.18, 0, 5.49, 0.46, 3.93, 0.28, iron);
  w.box(0, 1.61, -0.95, 5.06, 2.72, 1.78, teal);
  glazing(w, 0, 1.64, -0.95, 5.06, 1.78, 3, 1);
  w.box(0, 3.41, -1.66, 4.97, 1.04, 0.29, oxide);
  w.box(0, 3.48, -1.86, 4.76, 0.19, 0.16, amber);
  w.box(1.43, 0.83, 0.98, 2.21, 1.14, 1.52, enamel);
  w.box(1.43, 1.43, 0.99, 2.32, 0.15, 1.62, cream);
  for (let i = 0; i < 3; i++) {
    const x = 0.68 + i * 0.74;
    w.drum(x, 1.75, 1.16, 0.32, 0.49, i ? copper : yellow, 6);
    w.drum(x, 2.01, 1.16, 0.29, 0.09, iron, 6);
  }
  for (const s of sides) {
    const x = 1.33 * s;
    w.box(s * 2.41, 3.36, -0.78, 0.17, 0.81, 1.81, iron, 0, 0, 0.24);
    w.box(2.46 * s, 1.74, 1.49, 0.23, 3.07, 0.23, brass);
    w.beam([s * 2.46, 2.17, 1.49], [s * 2.46, 3.46, -0.39], 0.14, steel);
    w.box(x, 3.59, 0, 2.58, 0.26, 4.07, s < 0 ? yellow : enamel, 0, 0, 0.24);
    w.box(x, 3.07, 1.95, 2.59, 0.39, 0.18, oxide);
    for (let j = -2; j <= 2; j++) {
      w.plate(x + j * 0.48, 3.07, 2.05, 0.35, 0.19, j % 2 ? bulbs : light);
      w.box(x, 3.79 - j * 0.13, j * 0.51, 1.72, 0.12, 0.21, iron, 0, 0, 0.24);
    }
    w.drum(s * 1.96, 4.35, -1.16, 0.31, 1.11, steel, 7, 0.47);
    w.drum(s * 1.96, 4.93, -1.16, 0.39, 0.19, ink, 7);
  }
  const hoist = w.vertexCount;
  for (const s of sides) {
    w.beam([-1.14 + s * 0.72, 3.51, 1.23], [-1.14 + s * 0.38, 1.88, 1.23], 0.11, steel);
    w.box(-1.14 + s * 0.42, 1.74, 1.23, 0.59, 1.03, 0.91, copper, 0, -s * 0.47);
    w.box(-1.14 + s * 0.61, 2.14, 1.23, 0.67, 0.14, 1.01, steel, 0, -s * 0.47);
  }
  w.box(-1.14, 1.21, 1.23, 1.41, 0.58, 0.96, iron);
  w.addCylinder(-1.14, 1.21, 1.84, 0.47, 0.47, 0.29, 8, { ...ink, axis: 'z' });
  w.addCylinder(-1.14, 1.21, 1.98, 0.26, 0.26, 0.17, 6, { ...mint, axis: 'z' });
  w.markSpinRange(hoist, SPIN_PART.BOB_Y, 0, 0);
}

export const rustbornTowers: Record<string, (w: Workshop) => void> = { crown, tower, block, corner, arcade };
