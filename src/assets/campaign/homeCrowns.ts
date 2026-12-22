// The upper works sit on the original public entrances. All coordinates here
// are in the same local space, with the arrival lane running along +Z.
import { BLINK_MODE, SPIN_PART } from '../../engine/meshBuilder.js';
import {
  amber,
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
  paint,
  porcelain,
  solar,
  steel,
  type Paint,
  type Workshop,
} from '../environment/workshop.js';

const sides = [-1, 1];
const signal = paint([0.97, 0.22, 0.063], 0.52);
const blue = paint([0.019, 0.66, 1], 0.81);
const orchid = paint([0.84, 0.26, 0.94], 0.83);
const gilt = paint([1, 0.72, 0.19], 0.28);
const beacon = { ...signal, blinkMode: BLINK_MODE.BEACON_40CPM };
const red = paint([0.63, 0.117, 0.056]);
const violet = paint([0.225, 0.095, 0.34]);
const pitch = paint([0.075, 0.135, 0.205]);

function belt(w: Workshop, y: number, z: number, r: number, mat: Paint, thickness: number, n = 20) {
  const pt = (i: number) => [Math.sin((2 * Math.PI * i) / n) * r, y + Math.cos((2 * Math.PI * i) / n) * r, z] as const;
  for (let i = 0; i < n; i++) w.beam(pt(i), pt(i + 1), thickness, mat);
}

// The Time Office. A monumental clock suspended between two heat stacks.
// A pair of inclined flues carry their loads back down to the gate legs.
export function clockHouse(w: Workshop) {
  w.course(0, 9.29, -0.71, 7.3, 7.89, 3.12, 0.48, iron);
  for (let i = 0; i < 5; i++) {
    const y = 10.2 + i * 1.4;
    w.box(0, y, 0.91, 6.58, 0.87, 0.26, i % 2 ? red : copper);
    for (const side of sides) w.plate(1.63 * side, y, 1.06, 2.86, 0.31, i % 2 ? ink : amber);
  }
  w.course(0, 16.78, -0.14, 10.12, 0.86, 4.49, 0.38, red);
  w.course(0, 17.64, -0.15, 8.45, 4.32, 4.08, 0.71, ink);
  w.course(0, 21.96, -0.15, 8.84, 0.39, 4.27, 0.39, copper);
  for (const sign of sides) {
    // Roof fans, insulated supply lines and a bright edge on the clock cornice.
    const x = 4.99 * sign;
    const vent = sign * 2.51;
    w.box(vent, 22.46, -0.15, 3.18, 0.24, 3.43, iron);
    w.drum(vent, 22.64, -0.15, 1.34, 0.24, ink, 10);
    const fan = w.vertexCount;
    for (let j = 0; j < 4; j++) w.box(vent, 22.79, -0.15, 2.42, 0.055, 0.22, steel, (j * Math.PI) / 4);
    w.drum(vent, 22.9, -0.15, 0.32, 0.24, signal, 8);
    w.markSpinRange(fan, SPIN_PART.RADAR_Y, vent, -0.15);
    w.box(sign * 2.04, 22.27, 2.04, 3.79, 0.12, 0.12, amber);
    w.box(sign * 0.32, 22.42, -0.13, 0.29, 0.22, 3.71, brass);
    for (let j = 0; j < 5; j++) w.box(sign * 3.58, 10.39 + j * 1.21, 1.74, 0.61, 0.21, 0.71, ink);
    w.drum(x, 16.37, -1.29, 0.7, 13.48, red, 8, 1.05);
    w.beam([x, 9.37, 1.51], [sign * 3.43, 16.89, 1.51], 0.72, steel);
    for (const y of [11.4, 15.4, 19.4, 22.2]) w.drum(x, y, -1.29, 1.02, 0.36, ink, 8);
    w.drum(x, 23.34, -1.29, 0.91, 0.73, iron, 8, 0.8);
    w.drum(x, 23.78, -1.29, 0.8, 0.16, signal, 8);
    w.drum(x, 23.88, -1.29, 0.53, 0.08, ink, 8);
    w.box(sign * 3.71, 19.63, 1.95, 0.29, 3.73, 0.19, amber);
    w.beam([x, 14.04, -0.55], [x, 17.36, 1.72], 0.28, brass);
  }
}

// The Dead-Letter Office. Bundles of prism apartments cantilever off the
// mail elevators. The gap between them carries the envelope-shaped bridge.
export function mailExchange(w: Workshop) {
  for (const sign of sides) {
    const x = sign * 3.41;
    const low = sign < 0 ? 7.16 : 10.46,
      high = sign < 0 ? 21.48 : 24.28;
    const color = sign < 0 ? orchid : blue;
    w.course(x, low, -0.31, 3.26, high - low, 3.58, 0.65, pitch);
    for (let i = 0; i < 5; i++) {
      const y = low + i * 2.62;
      const cx = x + sign * (i % 2 ? 0.33 : -0.2);
      w.course(cx, y, -0.06, 4.04, 0.35, 4.01, 0.61, i === 3 ? color : steel);
      w.course(cx, y + 0.35, -0.06, 3.93, 2.24, 3.86, 0.57, i % 2 ? solar : glass);
      for (let j = 0; j < 2; j++) {
        w.plate(cx, y + 1.07 + j * 0.98, 1.883, 2.79, 0.52, ink);
        w.plate(cx + (((i + j) % 3) - 1) * 0.81, y + 1.07 + j * 0.98, 1.903, 0.76, 0.4, (i + j) % 3 ? light : color);
      }
      w.box(cx + sign * 2.018, y + 0.95, 0, 0.1, 1.75, 1.64, color);
    }
    w.box(x - sign * 1.64, (high + low) / 2, 1.58, 0.32, high - low, 0.32, color);
    w.course(x, high - 1, -0.24, 3.21, 1.23, 3.51, 0.5, steel);
    w.course(x, high + 0.24, -0.22, 2.75, 0.26, 2.84, 0.5, ink);
    w.course(x, high + 0.5, -0.22, 2.34, 0.14, 2.41, 0.48, color);
    w.course(x, high + 0.64, -0.22, 1.91, 0.88, 1.96, 0.36, glass);
    w.cells(x, high + 1.53, -0.22, 1.3, 1.24, 3);
    w.box(x + sign * 1.38, high + 1.06, -0.16, 0.22, 1.91, 0.27, orchid);
    w.mast(x, high + 1.49, -0.26, sign < 0 ? 2.9 : 2.15, color);
  }
  w.course(0, 14.26, 0, 6.23, 4.56, 3.04, 0.35, ink);
  w.box(0, 14.12, 1.34, 7.31, 0.24, 0.75, mint);
  for (const s of sides) {
    w.beam([s * 3.41, 18.36, 2.17], [0, 15.88, 2.17], 0.31, mint);
    w.beam([s * 3.41, 14.43, 2.17], [s * 1.17, 16.51, 2.17], 0.19, blue);
  }
  w.box(0, 18.9, 0, 6.59, 0.22, 3.43, pitch);
  w.box(0, 18.98, 1.74, 6.62, 0.12, 0.12, orchid);
  w.vent(0, 19.03, 0, 2.77, 2.25);
}

// The shed leg has hardened into a lantern. The sapphire sac is visible
// between ribs from either side of the ward.
export function lantern(w: Workshop) {
  w.drum(0, 10.23, -0.35, 4.32, 2.78, violet, 9, 2.39, 0.7);
  w.drum(0, 11.36, -0.35, 4.51, 0.38, lime, 9, 4.31, 0.72);
  // A ring of feelers and a translucent-looking segmented shell diffuse the lamp.
  for (let j = 0; j < 10; j++) {
    const a = (j * Math.PI) / 5,
      c = Math.cos(a),
      s = Math.sin(a);
    w.beam([1.5 * s, 19.71, 1.44 * c], [2.95 * s, 17.37, 2.55 * c - 0.29], 0.23, moss);
    w.drum(2.95 * s, 17.25, 2.55 * c - 0.29, 0.29, 0.65, lime, 6, 0.09);
  }
  const start = w.vertexCount;
  w.drum(0, 14.22, -0.34, 2.74, 3.96, paint([0.13, 0.48, 0.76], 0.21), 9, 1.29, 0.8);
  w.drum(0, 17.28, -0.34, 1.07, 2.17, paint([0.4, 0.84, 0.91], 0.16), 9, 2.74, 0.8);
  w.drum(0, 18.84, -0.34, 0.12, 1.09, light, 9, 1.07, 0.8);
  w.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  for (const s of sides) {
    for (const side of sides) {
      const points = [
        [5.48 * s, 5.78, 1.7 * side],
        [4.02 * s, 10.83, 2.19 * side],
        [4.51 * s, 14.94, 1.88 * side],
        [2.94 * s, 18.47, 1.34 * side],
        [1.82 * s, 19.97, 0.62 * side],
      ] as const;
      for (let i = 1; i < points.length; i++) {
        const a = points[i - 1],
          b = points[i];
        w.beam(a, b, 1.61 - i * 0.19, i % 2 ? leaf : violet);
        w.beam([a[0], a[1], a[2] + side * 0.61], [b[0], b[1], b[2] + side * 0.55], 0.19, lime);
      }
      w.drum(s * 4.38, 14.88, 1.98 * side, 0.63, 1.28, moss, 6, 0.95);
    }
    w.beam([s * 1.82, 19.97, 0], [s * 3.42, 21.08, 0], 0.47, leaf);
    w.drum(s * 3.42, 21.36, 0, 0.15, 0.94, lime, 6, 0.47);
    for (let i = 0; i < 3; i++) {
      const x = s * (3.53 + 0.79 * i),
        y = 10.42 - i * 0.87;
      w.beam([s * 2.57, y - 0.75, 1.23], [x, y + 0.54, 2.34], 0.57, violet);
      w.drum(x, y + 1.36, 2.34, 0.051, 1.71, moss, 6, 0.63);
    }
  }
  w.drum(0, 19.75, 0, 1.62, 0.98, moss, 8, 2.5);
  w.drum(0, 20.19, 0, 1.89, 0.22, lime, 8, 1.94);
  w.drum(0, 20.7, 0, 0.87, 0.98, violet, 8, 1.84);
  w.drum(0, 21.44, 0, 0.23, 0.78, orchid, 7, 1.01);
  for (const sign of sides) {
    for (let i = 0; i < 4; i++) {
      const y = 10.96 + i * 1.36;
      w.drum(sign * 4.65, y, 2.08, 0.36, 0.62, lime, 7, 0.58);
      w.drum(sign * 4.65, y + 0.45, 2.08, 0.12, 0.36, mint, 7, 0.36);
    }
    w.beam([sign * 2.52, 10.33, 2.34], [sign * 0.17, 11.55, 3.25], 0.19, mint);
    w.beam([sign * 2.52, 10.33, 2.34], [sign * 3.64, 12.9, 2.66], 0.28, lime);
  }
}

// The solar hotel rises in setbacks around the original open rotunda.
export function sunCourt(w: Workshop) {
  for (const s of sides) {
    const x = 4.71 * s;
    w.course(x, 7.38, -1.64, 2.4, 10.82, 3.42, 0.59, porcelain);
    for (let i = 0; i < 6; i++) {
      const y = 8.32 + i * 1.58;
      w.course(x, y, -1.58, 2.63, 0.7, 3.69, 0.56, i === 2 ? gilt : solar);
      w.plate(x, y + 0.54, 0.28, 1.38, 0.12, light);
    }
    w.box(x, 13.12, 0.49, 0.18, 10.66, 0.24, brass);
    w.drum(x, 19.28, -1.65, 0.16, 2.4, gilt, 8, 1.18);
    w.beam([x, 10.31, 0], [2.42 * s, 14.1, 0], 0.68, brass);
  }
  w.course(0, 11.01, -1.52, 7.9, 3.62, 3.21, 0.67, solar);
  for (let i = 0; i < 3; i++) w.course(0, 11.16 + i * 1.34, -1.41, 9.37, 0.24, 3.65, 0.67, porcelain);
  w.course(0, 14.58, -0.95, 9.82, 0.42, 4.33, 0.88, gilt);
  for (const side of sides) {
    w.cells(side * 2.01, 15.01, 0.69, 3.75, 1.16, 5);
    w.drum(side * 4.71, 18.36, -1.64, 1.26, 0.29, porcelain, 9);
    w.drum(side * 4.71, 18.57, -1.64, 1.14, 0.14, solar, 9);
    for (let j = 0; j < 4; j++) w.box(side * (2.74 + 0.43 * j), 13.02, 0.66, 0.14, 3.11, 0.22, gilt);
  }
  belt(w, 18.48, -0.67, 3.38, brass, 0.47, 22);
  for (let i = -6; i <= 6; i++) {
    const a = (i * Math.PI) / 13;
    const point = (r: number) => [r * Math.sin(a), 18.48 + r * Math.cos(a), -0.67] as const;
    w.beam(point(3.55), point(i % 2 === 0 ? 4.9 : 4.28), i % 2 === 0 ? 0.32 : 0.19, i % 2 === 0 ? porcelain : gilt);
  }
  const start = w.vertexCount;
  w.drum(0, 17.51, -0.67, 1.38, 1.89, amber, 6, 0.03);
  w.drum(0, 19.43, -0.67, 0.03, 1.96, light, 6, 1.38);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, -0.67);
}

// The Rolling Garage. Paired lattice derricks take the weight of a working
// winch above the road. An old boxcar is the control room.
export function windingHouse(w: Workshop) {
  for (const s of sides) {
    for (const z of [-2.77, 0.64]) {
      w.beam([s * 5.77, 5.4, z], [s * 3.85, 18.21, z], 0.67, copper);
      w.beam([s * 3.67, 5.4, z], [s * 2.93, 18.37, z], 0.44, iron);
      for (let j = 0; j < 5; j++) {
        const x = 5.38 - j * 0.34,
          y = 6.14 + j * 2.26;
        w.beam([s * x, y, z], [s * 3.36, y + 1.22, z], 0.22, amber);
        w.beam([s * 3.36, y + 1.22, z], [s * (x - 0.34), y + 2.26, z], 0.22, steel);
      }
    }
    w.box(s * 4.32, 10.94, -1.04, 1.98, 0.43, 4.29, red);
  }
  w.course(0, 8.23, -1.11, 10.19, 2.86, 3.88, 0.27, cedar);
  for (let i = -4; i <= 4; i++) {
    w.plate(i * 1.02, 9.94, 0.852, 0.83, 1.08, ink);
    w.plate(i * 1.02, 10.15, 0.87, 0.69, 0.51, i === -2 ? light : blue);
    w.plate(i * 1.02, 8.78, 0.86, 0.78, 0.14, amber);
  }
  w.course(0, 11.09, -1.08, 10.7, 0.39, 4.21, 0.32, red);
  w.course(0, 17.64, -0.94, 9.84, 0.69, 4.4, 0.36, iron);
  w.box(0, 18.62, -0.88, 9.07, 0.64, 2.14, red);
  for (const s of sides) {
    w.cells(s * 2.3, 18.96, -0.91, 3.42, 1.65, 5);
    for (let i = 0; i < 4; i++)
      w.box(s * (1.17 + i * 0.88), 18.62, 0.24, 0.48, 0.49, 0.14, i % 2 ? ink : amber, 0, 0.36);
    w.box(s * 4.46, 19.23, -0.94, 0.31, 1.3, 2.2, steel);
    w.drum(s * 4.46, 19.98, -1.27, 0.22, 0.25, beacon, 6);
    w.box(s * 4.48, 11.37, 0.69, 1.29, 0.2, 0.15, amber);
  }
  w.box(-3.44, 19.36, -0.83, 0.46, 1.86, 0.46, steel);
  w.box(-3.44, 20.34, -0.83, 0.49, 0.37, 0.49, beacon);
  const start = w.vertexCount;
  belt(w, 15.27, 1.52, 3.81, ink, 0.94, 16);
  belt(w, 15.27, 2.05, 3.29, amber, 0.28, 16);
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      x = Math.sin(a),
      y = Math.cos(a);
    w.beam([0, 15.27, 1.61], [x * 3.74, 15.27 + y * 3.74, 1.61], 0.41, copper);
    w.box(x * 4.16, 15.27 + y * 4.16, 1.52, 1.06, 0.74, 1.11, iron, 0, -a);
  }
  w.addCylinder(0, 15.27, 1.87, 1, 1, 0.89, 8, { ...red, axis: 'z' });
  w.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 15.27);
}
