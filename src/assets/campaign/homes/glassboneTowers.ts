import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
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
const plum = paint([0.21, 0.16, 0.33], 0, 0, 0.28);
const enamel = paint([0.07, 0.27, 0.61], 0.04, 0, 0.41);
const jade = paint([0.07, 0.54, 0.54], 0.11, 0, 0.58);
const tile = paint([0.67, 0.82, 0.86], 0, 0, 0.42);
const blue = paint([0.12, 0.68, 1], 0.75);
const rose = paint([1, 0.21, 0.51], 0.66);
const pearl = paint([0.76, 0.53, 1], 0.66);
const flow = { ...blue, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const chase = { ...mint, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const flicker = { ...rose, blinkMode: BLINK_MODE.DYING_NEON };
const panes = [glass, jade, ink, light, glass, solar, jade, ink, amber, solar, glass, ink, mint];

// The same ceramic sash wraps every apartment, including the service side.
// One quad per pane, with the sill and the lit blind on separate planes.
function rooms(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  levels: number,
  columns: number,
  offset: number
) {
  const half = width / 2,
    side = depth / 2;
  for (let row = 0; row < levels; row++) {
    const h = y + row * 1.84 + 0.94;
    const start = offset + row * 5;
    for (let i = 0; i < columns; i++) {
      const pitch = (width - 0.83) / columns,
        a = x + (i - (columns - 1) * 0.5) * pitch;
      w.plate(a, h, z + side + 0.016, pitch * 0.83, 1.23, panes[(start + i * 3) % panes.length]);
      if ((i + row) % 3 === 1) w.plate(a, h + 0.36, z + side + 0.027, pitch * 0.83, 0.12, steel);
      const l = a - pitch * 0.41,
        r = a + pitch * 0.41,
        b = z - side - 0.016;
      w.addQuad(
        [r, h - 0.47, b],
        [l, h - 0.47, b],
        [l, h + 0.49, b],
        [r, h + 0.49, b],
        panes[(start + 2 * i + 2) % panes.length]
      );
    }
    const n = Math.ceil((depth - 0.76) / 1.58);
    for (const s of sides) {
      const a = x + s * (half + 0.016);
      for (let i = 0; i < n; i++) {
        const pitch = (depth - 0.82) / n;
        const b = z + (i - (n - 1) * 0.5) * pitch;
        const l = b + s * pitch * 0.41,
          r = b - s * pitch * 0.41;
        w.addQuad(
          [a, h - 0.55, l],
          [a, h - 0.55, r],
          [a, h + 0.43, r],
          [a, h + 0.43, l],
          panes[(start + i * 3 + 4 + s) % panes.length]
        );
      }
    }
    w.box(x, h - 0.71, z + side + 0.14, width - 0.47, 0.126, 0.39, row % 4 === 2 ? tile : steel);
  }
}

// Paired inward chevrons point towards the door beneath each projecting sign.
function blade(w: Workshop, x: number, y: number, z: number, glyphs: number, neon: Paint) {
  const height = glyphs * 1.31 + 0.46;
  w.box(x, y, z, 1.19, height, 0.48, ink);
  w.box(x + 0.56, y, z, 0.11, height, 0.54, brass);
  w.box(x - 0.54, y, z, 0.081, height - 0.34, 0.51, flow);
  for (let i = 0; i < glyphs; i++) {
    const a = y + (i - (glyphs - 1) * 0.5) * 1.31;
    for (const s of sides)
      w.beam([x + s * 0.34, a + 0.23, z + 0.29], [x, a - 0.21, z + 0.29], 0.15, i % 3 === 1 ? chase : neon);
    w.plate(x, a + 0.46, z + 0.26, 0.41, 0.09, neon);
  }
}

// Split-Prism residence. A rotating optical relay floats in the notch
// between the two roof spires. Its cyan rim is visible from the next ward.
function crown(w: Workshop) {
  w.course(0, -0.18, 0, 13.97, 0.54, 11.85, 1.16, ink);
  w.course(0, 0.36, -0.42, 13.14, 2.82, 10.47, 0.93, glass);
  w.course(0, 3.18, 0, 13.85, 0.55, 11.86, 1.01, tile);
  w.course(0, 3.73, 0, 13.62, 0.21, 11.68, 1.07, flow);
  // Eight narrow shopfronts and two public doors.
  for (const s of sides) {
    for (let i = 0; i < 4; i++) {
      const x = s * (1.93 + 1.02 * i);
      w.plate(x, 1.79, 4.84, 0.89, 2.25, i % 3 ? jade : amber);
      w.plate(x, 2.67, 4.85, 0.87, 0.26, i === 0 ? blue : ink);
      const z = i * 1.99 - 3.41,
        a = s * 6.59;
      w.addQuad(
        [a, 0.81, z + s * 0.83],
        [a, 0.81, z - s * 0.83],
        [a, 2.57, z - s * 0.83],
        [a, 2.57, z + s * 0.83],
        i % 2 ? solar : jade
      );
      w.addQuad(
        [x + 0.41, 1.04, -5.68],
        [x - 0.41, 1.04, -5.68],
        [x - 0.41, 2.61, -5.68],
        [x + 0.41, 2.61, -5.68],
        i === 1 ? amber : ink
      );
    }
    w.box(s * 0.65, 1.63, 4.86, 1.24, 2.52, 0.14, enamel);
    w.plate(s * 0.65, 1.98, 4.95, 0.85, 1.36, mint);
    w.box(s * 5.56, 1.76, 5.08, 0.55, 2.88, 0.47, brass);
  }
  for (const s of sides) {
    const x = 4.06 * s,
      roof = 3.94 + 9 * 1.84;
    w.course(x, 3.94, -0.34, 5.14, roof - 3.94, 9.58, 0.39, s > 0 ? enamel : plum);
    rooms(w, x, 3.94, -0.34, 5.14, 9.58, 9, 3, s + 1);
    for (let i = 1; i <= 3; i++) {
      const y = 3.86 + i * 5.52;
      w.course(x, y, -0.34, 5.51, 0.25, 10.13, 0.58, i === 2 ? brass : tile);
    }
    w.box(x - s * 2.29, 12.31, 4.57, 0.26, 16.8, 0.36, flow);
    w.box(x + s * 2.28, 12.31, -5.24, 0.42, 16.73, 0.36, brass);
    w.box(x + s * 2.25, 12.31, -5.47, 0.19, 15.86, 0.17, mint);
    // The stepped braces soar above the service decks in three planes.
    for (let i = 0; i < 3; i++) {
      const top = 28.06 - i * 1.86,
        a = s * (5.76 - i * 1.32),
        b = -2.53 + i * 1.65;
      w.addPrism(a, (20.46 + top) / 2, b, 4, 0.086, 1.31, top - 20.46, {
        ...[tile, enamel, jade][i],
        topOffsetX: s * 0.76,
        topOffsetZ: -1.68,
        aspectZ: 1.69,
      });
      w.beam([a, 20.58, b + 1.49], [a + s * 0.77, top - 0.06, b - 1.58], 0.132, i === 0 ? pearl : flow);
    }
    w.vent(x, 20.67, 3.21, 2.68, 1.74);
    w.beam([s * 6.66, 4.04, -4.32], [s * 6.66, 13.92, 3.51], 0.29, tile);
    w.beam([s * 6.66, 13.92, 3.51], [s * 6.66, 20.05, -3.54], 0.29, tile);
    w.beam([s * 5.97, 14.21, -5.33], [s * 1.54, 19.76, -5.33], 0.38, steel);
  }
  for (const s of sides) {
    w.box(-5.62, 9.27 + s * 3.19, 4.67, 0.45, 0.28, 0.74, steel);
    w.box(5.69, 15.71 + s * 2.71, 4.67, 0.45, 0.28, 0.74, steel);
  }
  blade(w, -5.62, 9.27, 5.09, 6, flicker);
  blade(w, 5.69, 15.71, 5.14, 5, pearl);
  for (const y of [7.39, 16.59]) {
    w.box(0, y + 1.07, -0.37, 3.21, 1.89, 4.34, glass);
    w.box(0, y, -0.37, 3.84, 0.32, 4.95, brass);
    w.box(0, y + 2.04, -0.37, 3.84, 0.26, 4.95, tile);
    for (let i = -1; i <= 1; i++) w.plate(i * 0.92, y + 1, 1.815, 0.81, 1.33, i === 0 ? amber : jade);
  }
  const halo = w.vertexCount;
  const point = (i: number, r: number, z: number) =>
    [r * Math.sin((i * Math.PI) / 10), 22.67 + r * Math.cos((i * Math.PI) / 10), z] as const;
  for (let i = 0; i < 20; i++) {
    const m = i % 5 ? blue : light;
    w.addQuad(point(i, 2.51, 2.76), point(i, 2.24, 2.76), point(i + 1, 2.24, 2.76), point(i + 1, 2.51, 2.76), m);
    w.addQuad(point(i, 2.51, 2.76), point(i + 1, 2.51, 2.76), point(i + 1, 2.51, 2.39), point(i, 2.51, 2.39), jade);
    w.addQuad(point(i, 2.51, 2.39), point(i + 1, 2.51, 2.39), point(i + 1, 2.24, 2.39), point(i, 2.24, 2.39), m);
    if (i % 5 === 0) w.beam(point(i, 0.64, 2.58), point(i, 2.91, 2.58), 0.18, pearl);
  }
  w.markSpinRange(halo, SPIN_PART.TURBINE_Z, 0, 22.67);
  const gem = w.vertexCount;
  w.drum(0, 21.78, 2.59, 1.07, 1.79, mint, 5, 0.05);
  w.drum(0, 23.55, 2.59, 0.047, 1.78, pearl, 5, 1.07);
  w.markSpinRange(gem, SPIN_PART.RADAR_Y, 0, 2.59);
}

// Ringline apartments. A luminous laundry conveyor winds twice around
// the galleries before it reaches the spinning sign above the penthouse.
function tower(w: Workshop) {
  w.course(0, -0.17, 0, 8.84, 0.47, 7.98, 1.28, ink);
  w.drum(0, 1.61, 0, 3.82, 2.62, plum, 12, 3.82, 0.91);
  w.drum(0, 3.06, 0, 4.05, 0.31, tile, 12, 3.87, 0.95);
  w.drum(0, 9.39, 0, 3.43, 12.48, solar, 12, 3.43, 0.91);
  w.drum(0, 15.71, 0, 3.76, 0.34, tile, 12, 3.89, 0.95);
  const pt = (a: number, r: number, y: number) => [r * Math.sin(a), y, r * 0.91 * Math.cos(a)] as const;
  // Recessed glass by the lift, full-height windows around the curve.
  for (let i = 0; i < 12; i++) {
    const angle = (i * Math.PI) / 6,
      front = angle + Math.PI / 12;
    w.beam(pt(angle, 3.43, 3.16), pt(angle, 3.43, 15.59), 0.119, i % 3 ? steel : blue);
    const pane = (r: number, y: number, h: number, m: Paint) => {
      const b = y - h / 2,
        t = y + h / 2;
      w.addQuad(pt(front - 0.2, r, b), pt(front + 0.2, r, b), pt(front + 0.2, r, t), pt(front - 0.2, r, t), m);
    };
    for (let j = 0; j < 7; j++) {
      const h = 4.09 + j * 1.76;
      pane(3.396, h, 1.33, ink);
      pane(3.413, h + 0.03, 1.08, panes[(i * 3 + j * 5) % panes.length]);
      if ((j + i) % 3 === 1) pane(3.429, h + 0.38, 0.19, tile);
    }
    if (i > 0 && i < 11) pane(3.786, 1.53, 1.82, i % 3 ? jade : light);
  }
  const at = (step: number, r: number, bias = 0) => pt((step * Math.PI) / 12, r, 3.09 + step * 0.256 + bias);
  for (let i = 0; i < 48; i++) {
    w.addQuad(at(i, 4.11), at(i + 1, 4.11), at(i + 1, 3.21), at(i, 3.21), i % 4 ? iron : tile);
    w.addQuad(
      at(i, 4.11, -0.2),
      at(i + 1, 4.11, -0.2),
      at(i + 1, 4.11),
      at(i, 4.11),
      i % 6 === 0 ? chase : i < 24 ? rose : pearl
    );
  }
  // Suspended sorting bins just before the two return turns.
  for (const step of [10, 11, 12, 24, 25, 26, 33, 34, 35, 45, 46, 47]) {
    const [x, y, z] = at(step, 3.81),
      a = (step * Math.PI) / 12;
    w.box(x, y - 0.34, z, 0.069, 0.49, 0.069, steel);
    const bin = w.vertexCount;
    w.box(x, y - 0.87, z, 0.73, 0.74, 0.42, step % 3 === 1 ? brass : tile, a);
    w.box(x, y - 0.74, z, 0.75, 0.13, 0.47, step % 3 === 1 ? ink : enamel, a);
    w.markSpinRange(bin, SPIN_PART.PENDULUM, x, y - 0.22);
  }
  for (const s of sides) {
    w.box(s * 0.64, 1.52, 3.29, 1.22, 2.51, 0.51, glass);
    w.plate(s * 0.64, 1.9, 3.566, 0.94, 1.39, amber);
    w.plate(s * 0.12, 1.26, 3.581, 0.1, 0.52, tile);
  }
  w.box(0, 2.88, 3.36, 3.29, 0.18, 1.08, flow);
  // A service spine cuts the helical rail beside the route indicators.
  w.box(-3.46, 8.25, 0.41, 1.38, 15.92, 1.36, ink);
  w.box(-3.99, 8.26, 0.42, 0.46, 15.44, 0.94, brass);
  for (let i = 0; i < 11; i++) w.box(-4.23, 1.53 + i * 1.34, 0.42, 0.17, 0.92, 0.65, i % 3 ? glass : chase);
  blade(w, -3.52, 10.61, 1.31, 5, pearl);
  w.drum(0, 16.21, 0, 1.47, 0.74, enamel, 10, 2.13);
  w.vent(0, 15.88, 2.46, 1.66, 0.92);
  w.cells(0.08, 15.88, -2.55, 2.85, 1.01);
  w.mast(-3.48, 16.21, 0.45, 2.48, flow);
  const orbit = w.vertexCount;
  w.drum(0, 16.95, 0, 0.16, 1.28, brass, 8);
  // Two-sided postmark. The front and reverse have different seals.
  w.box(0, 17.93, 0, 4.83, 2.55, 0.34, ink);
  for (const s of sides) {
    w.box(0, 17.94, s * 0.186, 4.58, 2.31, 0.089, s < 0 ? enamel : jade);
    for (const side of sides) w.beam([2.24 * side, 18.98, s * 0.27], [0, 17.69, s * 0.27], 0.158, mint);
    w.box(0, 17.63, s * 0.34, 0.49, 0.49, 0.12, s < 0 ? amber : rose, 0, Math.PI / 4);
  }
  w.markSpinRange(orbit, SPIN_PART.RADAR_Y, 0, 0);
}

// The stepped block has a narrow garden on the third landing.
// A length of wash hangs below the glassed-in sewing room.
function block(w: Workshop) {
  w.course(0, -0.18, 0, 7.98, 0.47, 6.97, 0.62, ink);
  w.course(0, 0.29, -0.34, 7.35, 1.99, 5.93, 0.42, glass);
  w.course(0, 2.28, -0.03, 7.94, 0.31, 6.85, 0.52, tile);
  for (let i = -2; i <= 2; i++) {
    w.plate(i * 1.25, 1.35, 2.647, 1.14, 1.78, i === 0 ? ink : jade);
    w.plate(i * 1.25, 1.69, 2.663, 0.92, 0.78, i === 0 ? pearl : light);
  }
  for (let i = 0; i < 2; i++) {
    const y = 2.59 + i * 3.83;
    const x = -i * 0.81,
      z = -0.28 - i * 0.58;
    const width = 7.27 - i * 1.68,
      depth = 5.89 - i * 1.28;
    w.course(x, y, z, width, 3.68, depth, 0.39, i ? solar : plum);
    rooms(w, x, y, z, width, depth, 2, 4 - i, i * 3);
    w.course(x, y + 3.68, z, width + 0.36, 0.15, depth + 0.5, 0.45, i ? brass : tile);
  }
  // External cooling ducts cross the back wall above the shutters.
  for (const s of sides) {
    w.box(s * 2.05 - 0.44, 4.63, -3.31, 0.34, 8.92, 0.32, steel);
    w.box(s * 2.05 - 0.44, 6.41, -3.4, 0.38, 0.33, 0.17, chase);
    w.box(s * 3.67, 1.36, -0.38, 0.122, 0.56, 4.14, jade);
  }
  w.box(-0.53, 9.19, -3.32, 4.57, 0.31, 0.26, steel);
  w.box(2.66, 3.32, 2.91, 1.16, 5.94, 0.52, ink);
  for (let i = 0; i < 5; i++) w.box(2.65, 1.11 + i * 1.06, 3.21, 0.85, 0.57, 0.16, i % 2 ? rose : flow, 0, -0.18);
  w.box(2.89, 6.59, -0.67, 1.19, 0.38, 3.64, iron);
  for (let j = -1; j <= 1; j++)
    w.drum(2.89, 6.91 + j * 0.074, -0.67 + j * 1.01, 0.21, 0.56 + j * 0.15, j ? jade : mint, 5, 0.5);
  w.cells(-1.16, 10.26, -1.49, 3.26, 2.43);
  w.vent(0.67, 10.26, 0.44, 1.72, 1.06);
  w.mast(-3.17, 10.26, 0.74, 1.97, chase);
  for (const s of sides) w.beam([-0.81 + s * 2.68, 9.43, 1.39], [-0.81 + s * 2.68, 9.81, 2.45], 0.13, brass);
  w.box(-0.81, 9.81, 2.45, 5.42, 0.076, 0.077, steel);
  for (let i = 0; i < 5; i++) {
    const x = -2.86 + i * 1.024,
      h = i % 2 ? 1.68 : 1.18;
    const cloth = w.vertexCount;
    w.box(x, 9.81 - h / 2, 2.45, 0.84, h, 0.066, [tile, pearl, enamel, porcelain, jade][i]);
    w.plate(x, 10.01 - h, 2.493, 0.82, 0.12, i % 2 ? ink : blue);
    w.markSpinRange(cloth, SPIN_PART.PENDULUM, x, 9.81);
  }
}

// A narrow capsule hotel under a wet ceramic rain hood. The armature on
// the roof carries three prisms through the reflected light of the rooms.
function corner(w: Workshop) {
  w.course(0, -0.16, 0, 5.59, 0.37, 5.58, 0.68, ink);
  w.course(-0.48, 0.21, -0.26, 3.76, 7.36, 4.42, 0.39, plum);
  rooms(w, -0.48, 0.21, -0.26, 3.76, 4.42, 4, 2, 1);
  w.course(-0.48, 7.57, -0.26, 4.32, 0.29, 4.92, 0.83, enamel);
  w.cells(-1.39, 7.86, -0.86, 1.66, 2.05);
  w.vent(-1.47, 7.86, 1.14, 1.54, 1.09);
  for (let j = 0; j < 4; j++) {
    w.box(-0.47, 0.44 + j * 1.84, -2.56, 3.41, 0.129, 0.38, steel);
    w.box(-2.45, 0.44 + j * 1.84, -0.31, 0.29, 0.119, 4.08, j === 1 ? jade : steel);
  }
  w.box(-1.99, 3.97, -2.59, 0.162, 7.35, 0.16, flow);
  w.box(-1.96, 4.9, 2.13, 0.2, 5.31, 0.23, brass);
  // Round stair turret with a continuous vertical optical line.
  w.drum(1.81, 3.47, -0.48, 0.94, 6.73, glass, 8);
  for (let i = 0; i < 4; i++) {
    const y = 1.07 + i * 1.61;
    w.drum(1.81, y, -0.48, 0.95, 0.21, i === 2 ? rose : tile, 8);
    w.box(2.66, y + 0.68, -0.48, 0.21, 0.97, 0.18, flow);
  }
  w.drum(1.81, 7.11, -0.48, 0.26, 0.75, brass, 8, 0.92);
  w.box(1.79, 4.46, 0.89, 0.71, 4.14, 1.44, steel);
  blade(w, 1.93, 4.64, 1.73, 3, rose);
  w.box(-0.47, 2.07, 2.31, 4.32, 0.25, 0.88, enamel, 0, 0, 0.16);
  w.box(-0.47, 1.99, 2.73, 4.15, 0.096, 0.096, pearl);
  for (const s of sides) {
    w.box(-0.44 + s * 0.52, 1.07, 2.01, 0.98, 1.85, 0.19, glass);
    w.plate(-0.44 + s * 0.52, 1.21, 2.12, 0.8, 1.19, light);
  }
  w.drum(0.31, 8.18, 0.46, 0.31, 0.69, brass, 8);
  const head = w.vertexCount;
  for (let i = 0; i < 3; i++) {
    const a = (i * 2 * Math.PI) / 3;
    w.addPrism(0.31 + 0.47 * Math.sin(a), 8.62, 0.46 + 0.47 * Math.cos(a), 4, 0.05, 0.41, 1.13, {
      ...[mint, pearl, blue][i],
      topOffsetX: 0.79 * Math.sin(a),
      topOffsetZ: 0.79 * Math.cos(a),
    });
  }
  w.markSpinRange(head, SPIN_PART.RADAR_Y, 0.31, 0.46);
}

// Street kitchen. The curved skylight shelters the seats below a turning
// bowl sign. Counter, shutter slats and paper menus face the pavement.
function arcade(w: Workshop) {
  w.course(0, -0.14, 0, 5.49, 0.35, 3.94, 0.41, iron);
  w.course(0, 0.21, -0.87, 5.22, 2.49, 1.96, 0.33, plum);
  w.plate(0, 1.62, 0.126, 4.56, 1.85, ink);
  for (let i = 0; i < 6; i++) {
    w.plate(i * 0.73 - 1.83, 2.13, 0.146, 0.54, 0.86, i % 2 ? amber : tile);
    w.plate(i * 0.73 - 1.83, 2.26, 0.16, 0.42, 0.094, solar);
    w.plate(i * 0.73 - 1.83, 2.07, 0.16, 0.34, 0.094, solar);
    const z = -1.875;
    w.addQuad(
      [1.36, 0.51 + i * 0.32, z],
      [-1.36, 0.51 + i * 0.32, z],
      [-1.36, 0.72 + i * 0.32, z],
      [1.36, 0.72 + i * 0.32, z],
      i === 4 ? light : steel
    );
  }
  w.box(0, 0.67, 0.79, 4.58, 0.94, 0.78, enamel);
  w.box(0, 1.21, 0.76, 4.68, 0.16, 0.96, brass);
  for (let i = -1; i <= 1; i++) {
    w.drum(i * 1.43, 1.37, 0.76, 0.22, 0.16, porcelain, 6, 0.11);
    w.drum(i * 1.43, 0.54, 1.59, 0.077, 0.67, steel, 5, 0.18);
    w.drum(i * 1.43, 0.89, 1.59, 0.29, 0.17, rose, 8);
  }
  for (const s of sides) {
    w.box(2.46 * s, 1.47, 1.71, 0.194, 2.57, 0.194, tile);
    w.box(2.46 * s, 2.67, 0.1, 0.28, 0.23, 3.69, brass);
    w.box(2.62 * s, 1.56, -0.91, 0.079, 1.49, 0.99, jade);
    w.box(2.67 * s, 1.19, -0.91, 0.083, 0.13, 1.08, chase);
    const x = 2.01 * s;
    w.box(x, 3.01, 1.75, 0.055, 0.96, 0.055, brass);
    const lantern = w.vertexCount;
    w.drum(x, 2.48, 1.75, 0.18, 0.39, rose, 6, 0.24);
    w.drum(x, 2.26, 1.75, 0.23, 0.12, light, 6, 0.11);
    w.markSpinRange(lantern, SPIN_PART.PENDULUM, x, 3.31);
  }
  const arch = (i: number, z: number) =>
    [2.63 * Math.cos((i * Math.PI) / 10), 2.74 + 1.13 * Math.sin((i * Math.PI) / 10), z] as const;
  for (let i = 0; i < 10; i++) {
    w.addQuad(arch(i, -1.84), arch(i + 1, -1.84), arch(i + 1, 1.81), arch(i, 1.81), i % 2 ? jade : solar);
    for (const s of sides) w.beam(arch(i, s * 1.81), arch(i + 1, s * 1.81), 0.14, s < 0 ? steel : flow);
  }
  // Mounted off centre to leave the entrance visible.
  w.box(-1.29, 3.74, 1.13, 0.176, 1.11, 0.22, brass);
  const sign = w.vertexCount;
  w.drum(-1.29, 4.36, 1.13, 0.77, 0.62, rose, 9, 0.33);
  w.drum(-1.29, 4.7, 1.13, 0.79, 0.105, light, 9);
  for (const side of sides) w.beam([-1.29 + side * 0.13, 4.45, 1.13], [-1.01 + side * 0.23, 5.27, 1.13], 0.095, tile);
  w.markSpinRange(sign, SPIN_PART.CRANE_Y, -1.29, 1.13);
}

export const glassboneTowers: Record<string, (w: Workshop) => void> = { crown, tower, block, corner, arcade };
