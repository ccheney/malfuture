import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  Workshop,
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
} from '../../environment/workshop.js';

// The Garment Ward. The same blue glass and brass joints run through the
// couriers, their houses and the mechanisms that carry mail above the street.
const sides = [-1, 1];
const tile = paint([0.63, 0.79, 0.84], 0, 0, 0.48);
const cobalt = paint([0.075, 0.26, 0.63], 0.08, 0, 0.48);
const indigo = paint([0.19, 0.15, 0.32], 0, 0, 0.38);
const jade = paint([0.16, 0.63, 0.67], 0.19, 0, 0.77);
const ice = paint([0.63, 1, 0.94], 0.63, 0, 0.65);
const azure = paint([0.13, 0.74, 1], 1.14);
const lilac = paint([0.72, 0.43, 1], 0.83);
const pink = paint([1, 0.22, 0.52], 0.81);
const signal = { ...azure, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const ticker = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const enamel = paint([1, 0.64, 0.05], 0.18);

function disc(w: Workshop, x: number, y: number, z: number, r: number, d: number, m: Paint, count = 12) {
  w.addCylinder(x, y, z, r, r, d, count, { ...m, axis: 'z' });
}

// The envelope and the split V of the courier service are legible at roof height.
function letter(w: Workshop, x: number, y: number, z: number, size: number, paper = tile) {
  w.box(x, y, z, size, size * 0.61, size * 0.08, paper);
  for (const s of sides)
    w.beam(
      [x + s * 0.49 * size, y + 0.27 * size, z + size * 0.052],
      [x, y - 0.065 * size, z + size * 0.052],
      size * 0.045,
      cobalt
    );
  w.plate(x, y - 0.08 * size, z + size * 0.08, size * 0.14, size * 0.13, pink);
}

// The ceramic head tapers down to a clear chin. The optical ribbon reads
// as two separate eyes on the larger statue outside the exchange.
function mask(w: Workshop, x: number, y: number, z: number, r: number) {
  const band = (dy: number, h: number, top: number, base: number, m: Paint) =>
    w.addPrism(x, y + dy * r, z, 8, top * r, base * r, h * r, {
      ...m,
      aspectZ: 1.11,
      capBottom: false,
      capTop: false,
    });
  band(-0.65, 1.05, 0.97, 0.45, jade);
  band(0.21, 0.67, 0.89, 0.97, mint);
  band(0.74, 0.39, 0.55, 0.89, ice);
  band(1.015, 0.16, 0, 0.55, tile);
  for (const s of sides)
    w.box(x + s * r * 0.38, y - 0.11 * r, z + 0.91 * r, 0.62 * r, 0.17 * r, 0.19 * r, ink, s * 0.4, 0.14 * s);
}

function runner(w: Workshop, x: number, y: number, z: number, jacket = cobalt) {
  for (const s of sides) {
    const step = jacket === enamel ? -s * 0.24 : s * 0.14;
    w.beam([x + s * 0.11, y + 0.81, z], [x + s * 0.16, y + 0.06, z + step], 0.142, jade);
    w.box(x + s * 0.16, y + 0.057, z + step + 0.063, 0.157, 0.11, 0.244, ink);
    w.beam([x + s * 0.184, y + 1.21, z], [x + s * 0.189, y + 0.91, z + 0.34], 0.122, mint);
  }
  w.drum(x, y + 0.86, z, 0.136, 0.26, jacket, 5, 0.235);
  w.drum(x, y + 1.13, z, 0.262, 0.31, jacket, 5, 0.134, 0.74);
  w.box(x, y + 1.02, z + 0.167, 0.4, 0.066, 0.095, brass);
  mask(w, x, y + 1.49, z + 0.044, 0.188);
  const arm = w.vertexCount;
  letter(w, x, y + 0.97, z + 0.38, 0.48);
  w.markSpinRange(arm, SPIN_PART.PENDULUM, x, y + 1.08);
}

// Glazed apartment courses with staggered lit bays, projecting tile sills
// and slit windows on both returns. Returns the height of the roof.
function apartments(w: Workshop, x: number, z: number, width: number, depth: number, floors: number, body: Paint) {
  w.course(x, -0.19, z, width + 0.5, 0.49, depth + 0.52, 0.36, ink);
  const front = z + depth / 2;
  for (let i = 0; i < floors; i++) {
    const y = 0.3 + i * 2.12;
    w.course(x, y, z, width, 1.9, depth, 0.42, i % 3 ? body : solar);
    w.course(x, y + 1.9, z, width + 0.39, 0.22, depth + 0.39, 0.43, i % 3 === 1 ? tile : iron);
    for (let j = -1; j <= 1; j++) {
      const pane = x + j * width * 0.264;
      const lit = (i * 5 + j + 2) % 4;
      w.plate(pane, y + 1.05, front + 0.021, width * 0.228, 1.39, ink);
      w.plate(pane, y + 1.11, front + 0.035, width * 0.184, 0.96, lit === 0 ? light : lit === 1 ? jade : glass);
      if (lit === 2) w.plate(pane, y + 1.42, front + 0.05, width * 0.175, 0.11, azure);
    }
    // Opaque back wall seen on turning the camera. A band of service
    // windows alternates between lit laundries and shuttered galleries.
    const rear = z - depth / 2 - 0.022;
    for (const s of sides) {
      const a = x + s * width * 0.21;
      w.addQuad(
        [a + width * 0.17, y + 0.56, rear],
        [a - width * 0.17, y + 0.56, rear],
        [a - width * 0.17, y + 1.31, rear],
        [a + width * 0.17, y + 1.31, rear],
        (i + s) % 3 ? glass : ice
      );
    }
    w.box(x, y + 0.32, front + 0.17, width - 0.68, 0.115, 0.48, steel);
    for (const s of sides)
      w.box(x + (s * width) / 2, y + 1.1, z, 0.075, 0.54, depth - 1.2, (i + s) % 3 ? glass : amber);
  }
  return 0.3 + floors * 2.12;
}

function line(w: Workshop, x: number, y: number, z: number, n: number) {
  const pitch = 1.47;
  w.box(x, y, z, (n + 0.65) * pitch, 0.063, 0.06, steel);
  for (let i = 0; i < n; i++) {
    const a = x + (i - (n - 1) / 2) * pitch,
      h = [1.8, 2.18, 1.37, 2.02][i % 4];
    const start = w.vertexCount;
    const cloth = [porcelain, cobalt, tile, lilac, jade][i % 5];
    // A turned hem and a loose triangular fold catch the light as it swings.
    w.box(a, y - h * 0.5, z, 1.19, h, 0.055, cloth);
    w.plate(a, y - h + 0.21, z + 0.032, 1.18, 0.084, i % 2 ? mint : cobalt);
    w.addTriangle(
      [a - 0.58, y - h, z + 0.04],
      [a - 0.22, y - h + 0.045, z + 0.265],
      [a - 0.37, y, z + 0.04],
      null,
      null,
      null,
      i % 2 ? solar : tile
    );
    w.markSpinRange(start, SPIN_PART.PENDULUM, a, y);
  }
}

function landing(w: Workshop) {
  // The public stair runs under a fan of glass ribs. A business card
  // lies on the step where Pell came back for the injured runner.
  w.foot(11.71, 11.81);
  w.course(0, 0.17, -4.19, 11.28, 4.21, 3.09, 0.57, solar);
  w.course(0, 4.38, -4.19, 11.54, 0.31, 3.38, 0.57, tile);
  for (let i = 0; i < 16; i++) {
    const z = 5.29 - i * 0.51;
    const y = i * 0.282 + 0.17;
    w.box(0, y + 0.14, z, 5.42, 0.28, 0.536, i % 4 === 3 ? jade : tile);
    w.plate(0, y + 0.143, z + 0.274, 4.81, 0.091, i % 3 ? cobalt : signal);
    if (i % 4 === 0) for (const s of sides) w.box(s * 2.63, y + 0.71, z, 0.127, 1.34, 0.13, steel);
  }
  for (const s of sides) {
    w.beam([s * 2.63, 1.38, 5.39], [s * 2.63, 5.94, -2.86], 0.16, brass);
    w.planter(s * 4.14, 0.17, 3.1, 2.45, 2.24);
    w.mast(s * 4.51, 4.7, -4.31, 5.14, signal);
    for (let i = 0; i < 4; i++) {
      const z = 1.54 - i * 1.59,
        y = 6.19 + i * 0.89;
      w.beam([s * 4.8, 0.17, z], [s * 3.46, y, z - 1.36], 0.64, indigo);
      w.beam([s * 3.46, y, z - 1.36], [0, y + 1.46, z - 1.36], 0.41, i % 2 ? azure : ice);
      w.beam([s * 4.47, 1.36, z + 0.14], [s * 3.38, y, z - 0.91], 0.14, i % 2 ? signal : jade);
      w.box(s * 1.76, y + 0.73, z - 1.36, 3.72, 0.14, 1.09, i % 2 ? solar : cobalt, 0, -s * 0.397);
    }
  }
  runner(w, 1.23, 4.69, -3.36);
  runner(w, -0.69, 2.426, 1.72, enamel);
  w.box(-1.69, 2.441, 1.69, 0.48, 0.024, 0.28, porcelain, 0.35);
}

function piano(w: Workshop) {
  // Nobody can read the piano teacher's price through the sheets. A pair
  // of quavers and two octaves of keys rise above the public stairs.
  const roof = apartments(w, 0, -1.8, 10.6, 5.8, 4, indigo);
  for (const s of sides) {
    w.box(s * 4.94, roof + 1.62, -0.32, 0.48, 4.85, 0.39, brass);
    w.beam([s * 5.07, roof - 0.4, 0.6], [s * 5.07, roof + 2.79, 2.57], 0.25, tile);
    w.box(s * 5.91, 5.1, -1, 0.39, 10.3, 1.25, ink);
    for (let j = 0; j < 6; j++) w.box(s * 5.93, 1.21 + j * 1.58, -0.33, 0.45, 1.19, 0.083, j % 2 ? pink : signal);
    w.beam([s * 2.61, 0.91, 5.66], [s * 2.61, 3.54, 1.3], 0.14, brass);
    w.vent(s * 2.28, roof, -2.48, 2.63, 2.1);
  }
  for (let i = 0; i < 10; i++) {
    const z = 5.58 - i * 0.45,
      y = i * 0.265;
    w.box(0, y + 0.07, z, 5.4, 0.28, 0.47, tile);
    w.plate(0, y + 0.085, z + 0.24, 4.93, 0.12, i % 3 === 0 ? signal : cobalt);
  }
  w.box(0, roof + 2.44, 0.33, 10.67, 4.83, 0.65, cobalt);
  w.plate(0, roof + 2.46, 0.67, 10.36, 4.49, ink);
  for (let i = 0; i < 14; i++) {
    const x = (i - 6.5) * 0.71;
    w.box(x, roof + 1.59, 0.86, 0.649, 2.46, 0.32, i === 4 || i === 7 ? signal : ice);
    if (i % 7 !== 2 && i % 7 !== 6) w.box(x + 0.35, roof + 2.1, 1.08, 0.4, 1.44, 0.3, ink);
  }
  for (const s of sides) {
    disc(w, s * 1.21 - 0.48, roof + 4.1 + s * 0.26, 0.9, 0.63, 0.33, pink);
    w.box(s * 1.21, roof + 5.41 + s * 0.26, 0.9, 0.27, 2.78, 0.36, pink);
  }
  w.beam([-1.31, roof + 6.39, 0.9], [1.31, roof + 6.96, 0.9], 0.45, pink);
  line(w, 0, roof + 2.8, 2.57, 7);
  line(w, 0, roof - 1.93, 1.99, 6);
}

function post(w: Workshop) {
  // A rain funnel pours into the faceted sorting pipe. Two winged carriers
  // circle at different heights around its throat.
  w.foot(8.44, 6.17);
  w.course(0, 0.17, 0, 7.99, 2.74, 5.61, 0.93, indigo);
  w.course(0, 2.91, 0, 8.46, 0.37, 6.08, 1.09, tile);
  w.plate(0, 1.5, 2.84, 4.36, 1.58, ink);
  for (let i = -2; i <= 2; i++) w.plate(i * 0.79, 1.62, 2.862, 0.57, 1.12, i === 0 ? ticker : jade);
  w.drum(0, 4.34, 0, 1.37, 2.12, cobalt, 10, 2.72);
  w.drum(0, 9.7, 0, 1.15, 9.2, glass, 10, 1.45);
  for (let i = 0; i < 10; i++) {
    const a = (i * Math.PI) / 5;
    w.box(1.39 * Math.sin(a), 9.43, 1.39 * Math.cos(a), 0.28, 8.73, 0.33, i % 2 ? tile : signal, a);
    w.drum(0, 5.53 + i * 0.87, 0, 1.53, 0.115, i % 3 ? ticker : brass, 10);
  }
  w.drum(0, 14.68, 0, 4.18, 2.39, solar, 12, 1.42);
  w.drum(0, 15.91, 0, 4.28, 0.35, ice, 12);
  w.drum(0, 16.09, 0, 3.95, 0.055, ink, 12);
  for (let i = 0; i < 4; i++) ring(w, 1.4 + i * 0.71, 16.124, 0.16, i % 2 ? signal : jade, 24);
  for (const s of sides) {
    w.beam([s * 3.26, 3.17, 0], [s * 2.38, 6.59, 0], 0.63, tile);
    w.beam([s * 2.38, 6.59, 0], [s * 1.5, 7.54, 0], 0.36, brass);
    w.mast(s * 3.18, 3.28, -1.74, 5.41, lilac);
  }
  letter(w, 0, 4.64, 2.13, 3.88, light);
  const flight = w.vertexCount;
  for (const s of sides) {
    const z = s * 4.44,
      y = 10.36 + s * 1.1;
    w.drum(0, y, z, 0.36, 0.64, ice, 6, 0.75);
    for (const side of sides) {
      w.beam([0, y, z + side * 0.42], [-s * 0.89, y + 0.47, z + side * 1.34], 0.29, azure);
      w.box(-s * 0.85, y + 0.55, z + side * 1.31, 0.85, 0.13, 0.35, lilac);
    }
    w.box(0, y - 0.43, z, 1.07, 0.33, 0.86, enamel);
    w.box(s * 0.89, y - 0.09, z, 0.87, 0.095, 0.24, signal);
  }
  w.markSpinRange(flight, SPIN_PART.RADAR_Y, 0, 0);
}

function ring(w: Workshop, r: number, y: number, width: number, m: Paint, count = 20) {
  const at = (i: number, rad: number, h = y) =>
    [Math.sin((2 * Math.PI * i) / count) * rad, h, Math.cos((2 * Math.PI * i) / count) * rad] as const;
  for (let i = 0; i < count; i++) {
    w.addQuad(at(i, r), at(i + 1, r), at(i + 1, r - width), at(i, r - width), m);
    w.addQuad(at(i, r), at(i, r, y - width * 0.54), at(i + 1, r, y - width * 0.54), at(i + 1, r), m);
  }
}

function exchange(w: Workshop) {
  // Old optical exchange. A mechanical portrait of a glass courier turns
  // to follow the route marks on the spinning crown of the building.
  w.drum(0, 0.45, 0, 6.61, 1.19, ink, 12, 7.06);
  w.drum(0, 1.17, 0, 6.71, 0.27, mint, 12);
  w.drum(0, 3.44, 0, 4.93, 4.39, indigo, 12, 6.51);
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8,
      x = Math.sin(a),
      z = Math.cos(a);
    w.beam([6.33 * x, 1.26, 6.33 * z], [4.82 * x, 5.62, 4.82 * z], 0.52, i % 4 ? tile : azure);
    if (i % 2) w.box(5.8 * x, 3.41, 5.8 * z, 1.66, 2.64, 0.17, i % 3 ? glass : amber, a, 0, -0.345);
  }
  w.drum(0, 5.76, 0, 5.61, 0.49, cobalt, 16);
  ring(w, 5.64, 6.04, 0.37, brass, 16);
  w.drum(0, 7.39, 0, 5.33, 2.66, glass, 12, 3.31, 0.71);
  w.drum(0, 9.44, 0, 1.51, 1.48, jade, 12, 5.33, 0.71);
  w.drum(0, 10.4, 0, 1.27, 2.1, solar, 10, 1.56);
  for (const s of sides) {
    disc(w, s * 4.31, 8.54, 1.75, 1.12, 1.58, ink);
    disc(w, s * 4.31, 8.54, 2.6, 0.85, 0.21, brass);
    disc(w, s * 4.31, 8.54, 2.73, 0.61, 0.15, signal);
    for (let i = 0; i < 4; i++)
      w.beam(
        [s * 0.12, 6.29 + i * 0.6, 2.55 + i * 0.39],
        [s * (3.42 - i * 0.15), 7.21 + i * 0.56, 2.02 + i * 0.21],
        0.21,
        i === 3 ? brass : ice
      );
    w.beam([s * 4.77, 1.21, -2.1], [s * 6.67, 3.56, -2.1], 0.89, cobalt);
    // The two rising fins are spare memory ribs, split into glass panes.
    for (let i = 0; i < 3; i++) {
      const x = s * (5.13 + i * 0.75);
      w.addPrism(x, 9.74 + i * 0.79, -2.1, 4, 0.087, 0.89, 12.57 + i * 1.72, {
        ...[cobalt, jade, ice][i],
        aspectZ: 2.03,
        topOffsetX: s * 1.76,
        topOffsetZ: -1.18,
      });
      w.beam([x, 3.83, -0.87], [x + s * 1.76, 15.78 + i * 1.65, -3.08], 0.12, i === 1 ? lilac : signal);
    }
  }
  const neck = w.vertexCount;
  mask(w, 0, 13.97, 0, 2.84);
  for (const s of sides) {
    w.box(s * 1.05, 13.72, 2.94, 0.81, 0.16, 0.13, light, s * 0.4, 0.14 * s);
    w.addCylinder(s * 2.64, 13.69, -0.11, 0.64, 0.64, 0.57, 10, { ...brass, axis: 'x' });
    w.addCylinder(s * 2.97, 13.69, -0.11, 0.44, 0.44, 0.12, 10, { ...ink, axis: 'x' });
    w.beam([s * 2.92, 13.37, -0.1], [s * 1.04, 10.04, -0.44], 0.145, signal);
  }
  w.box(0, 12.16, 2.16, 0.99, 0.104, 0.26, indigo);
  w.markSpinRange(neck, SPIN_PART.CRANE_Y, 0, 0);
  const halo = w.vertexCount;
  ring(w, 4.73, 17.26, 0.36, azure);
  ring(w, 4.19, 17.05, 0.14, ice);
  for (let i = 0; i < 10; i++) {
    const a = (Math.PI * i) / 5;
    w.box(4.56 * Math.sin(a), 17.45, 4.56 * Math.cos(a), i % 5 ? 0.33 : 1.81, 0.37, 0.61, i % 5 ? cobalt : pink, a);
  }
  w.markSpinRange(halo, SPIN_PART.RADAR_Y, 0, 0);
}

function terraces(w: Workshop) {
  // Staggered balconies and a maintenance gallery over a narrow passage.
  for (const s of sides) {
    const x = s * 4.78;
    const roof = apartments(w, x, -0.73, 5.52, 5.69, s < 0 ? 4 : 6, s < 0 ? indigo : glass);
    w.vent(x, roof, -1.58, 3.1, 2.02);
    w.mast(x + s * 1.67, roof, 0.41, 3.19, signal);
    w.box(x - s * 2.17, roof / 2, 2.24, 0.23, roof, 0.23, s < 0 ? pink : signal);
    w.box(x + s * 1.84, roof * 0.56, 2.98, 1.29, roof * 0.73, 0.88, ink);
    for (let i = 0; i < 5; i++)
      w.box(x + s * 1.84, roof * (0.28 + i * 0.14), 3.49, 0.82, roof * 0.09, 0.19, i % 2 ? lilac : azure, 0, s * 0.29);
  }
  w.course(0, 5.04, -1.35, 5.61, 0.35, 2.61, 0.35, brass);
  w.box(0, 6.12, -1.35, 4.67, 1.45, 2.24, glass);
  w.box(0, 6.97, -1.35, 5.48, 0.28, 2.74, tile);
  for (let i = -2; i <= 2; i++) w.plate(i * 0.82, 6.12, -0.204, 0.65, 1.11, i % 2 ? ice : jade);
  line(w, 0, 8.7, 2.73, 6);
  line(w, 0, 4.61, 2.61, 5);
  w.planter(-4.12, 0, 3.03, 2.57, 1.14);
}

function mast(w: Workshop) {
  // The fallen mast still transmits. A whole triangular lattice rests
  // on the roof decks with three aerials swinging over the service walk.
  for (const s of sides) {
    const roof = apartments(w, s * 5.74, 0, 4.01, 5.56, s < 0 ? 2 : 3, solar);
    w.box(s * 5.74, roof + 0.14, 0, 4.36, 0.28, 6.18, tile);
    w.box(s * 5.74, roof + 0.32, 2.24, 2.62, 0.073, 1.06, s > 0 ? mint : lilac);
    for (let i = -1; i <= 1; i++) w.plate(s * 5.74 + i * 0.65, roof + 0.37, 2.24, 0.39, 0.94, cobalt, true);
  }
  const deck = (x: number) => 6.16 + x * 0.185;
  const pt = (x: number, z: number) => [x, deck(x) + (z === 0 ? 1.73 : 0), z] as const;
  for (const z of [-1.23, 0, 1.23]) w.beam(pt(-7.27, z), pt(7.27, z), 0.24, z === 0 ? signal : steel);
  for (let i = 0; i < 14; i++) {
    const x = i - 7;
    w.box(x + 0.5, deck(x + 0.5), 0, 0.91, 0.14, 2.51, i % 3 ? brass : ice, 0, 0.183);
    for (const s of sides)
      w.beam(pt(x, i % 2 ? 0 : 1.23 * s), pt(x + 1, i % 2 ? 1.23 * s : 0), 0.103, i % 4 === 0 ? azure : tile);
  }
  for (const x of [-4.12, 0, 4.12]) {
    const y = deck(x) + 1.71;
    disc(w, x, y, 0, 0.49, 0.98, brass, 8);
    const pivot = w.vertexCount;
    w.beam([x, y, 0], [x + 0.81, y + 5.95, -0.22], 0.16, solar);
    for (let i = 0; i < 5; i++) {
      w.box(
        x + 0.33 + i * 0.108,
        y + 2.42 + i * 0.77,
        -0.16,
        2.64 - 0.31 * i,
        0.13,
        0.24,
        i % 2 ? jade : ice,
        0,
        -0.134
      );
    }
    w.drum(x + 0.81, y + 6.04, -0.22, 0.12, 0.57, pink, 5, 0.28);
    w.markSpinRange(pivot, SPIN_PART.PENDULUM, x, y);
  }
  w.box(-4.11, 5.11, 2.49, 0.11, 0.83, 0.11, brass);
  line(w, 0, 5.46, 2.49, 5);
}

function press(w: Workshop) {
  // The long end of the lever lifts the hot iron above a folded shirt.
  w.foot(10.88, 7.39);
  w.course(0, 0.18, -1.84, 10.11, 3.92, 3.41, 0.71, solar);
  w.course(0, 4.1, -1.84, 10.62, 0.42, 3.91, 0.52, tile);
  for (const s of sides) {
    const x = 3.76 * s;
    w.drum(x, 5.7, -2.11, 1.02, 2.45, cobalt, 10, 1.33);
    w.drum(x, 7.42, -2.11, 0.68, 1.28, steel, 8, 1.05);
    for (let i = 0; i < 4; i++) w.drum(x, 7.24 + i * 0.44, -2.11, 0.81, 0.19, i % 2 ? ink : mint, 8);
    w.drum(x, 8.68, -2.11, 0.94, 0.22, glass, 8);
    w.vent(x, 0.175, 2.44, 1.74, 1.56);
    // Narrow, broken ribbons of vapour bend clear of the two stacks.
    const vapour = w.vertexCount;
    for (let i = 0; i < 3; i++) {
      const y = 8.86 + i * 0.57;
      const edge = (t: number) => [x + s * 0.56 * t + 0.19 * Math.sin(t * 5), y + 0.49 * t, -2.09 + 0.22 * i] as const;
      w.beam(edge(0), edge(0.5), 0.118, ice);
      w.beam(edge(0.5), edge(1), 0.083, mint);
    }
    w.markSpinRange(vapour, SPIN_PART.PENDULUM, x, 8.73);
  }
  disc(w, 0, 5.67, 0.074, 2.26, 0.52, ink, 16);
  const fan = w.vertexCount;
  for (let i = 0; i < 7; i++) {
    const a = (2 * Math.PI * i) / 7;
    w.box(Math.sin(a) * 1.12, 5.67 + Math.cos(a) * 1.12, 0.51, 0.56, 1.76, 0.23, i % 2 ? azure : jade, 0, -a - 0.21);
  }
  w.markSpinRange(fan, SPIN_PART.TURBINE_Z, 0, 5.67);
  disc(w, 0, 5.67, 0.71, 0.51, 0.29, brass);
  w.course(0, 0.17, 1.96, 5.72, 0.91, 2.96, 0.48, ink);
  w.course(0, 1.08, 1.96, 5.88, 0.23, 3.02, 0.47, steel);
  w.box(0, 1.4, 1.93, 2.76, 0.16, 2.32, ice);
  w.box(0, 1.44, 1.25, 4.16, 0.14, 0.83, tile);
  w.box(-3.76, 1.9, 1.56, 0.62, 3.54, 1.02, cobalt);
  disc(w, -3.76, 3.1, 1.87, 0.68, 1.48, brass);
  const arm = w.vertexCount;
  w.box(-1.83, 3.12, 1.86, 6.71, 0.45, 0.73, enamel);
  w.box(0, 2.91, 1.86, 0.83, 0.47, 0.72, steel);
  w.course(0, 2.45, 1.92, 4.86, 0.39, 2.51, 0.52, cobalt);
  w.course(0, 2.36, 1.92, 4.99, 0.12, 2.66, 0.49, ticker);
  w.markSpinRange(arm, SPIN_PART.PENDULUM, -3.76, 3.1);
  w.cells(0, 4.56, -2.23, 3.69, 1.88);
  runner(w, 4.04, 0.17, 0.73, indigo);
}

function terminus(w: Workshop) {
  // A tram hangs over two live rails beneath a sprung diamond pickup.
  w.foot(15.73, 7.84);
  for (const s of sides) {
    w.box(0, 0.25, -1.12 + s * 1.01, 15.69, 0.21, 0.19, signal);
    w.box(7.04 * s, 3.65, -2.95, 0.41, 7.16, 0.53, cobalt);
    w.beam([7.04 * s, 6.24, -2.95], [7.04 * s, 7.03, -0.14], 0.27, brass);
    w.box(7.04 * s, 6.78, -1.46, 0.42, 0.21, 3.51, ink);
    w.box(7.04 * s, 6.89, -0.14, 0.52, 0.48, 0.4, amber);
    w.box(0, 0.276, 2.53 + s * 1.09, 15.27, 0.15, 0.19, brass);
    for (let j = 0; j < 5; j++) w.plate(s * (3.44 + j * 0.77), 0.179, 2.6, 0.49, 1.51, steel, true);
  }
  w.box(0, 6.92, -1.11, 15.12, 0.091, 0.091, ink);
  const train = w.vertexCount;
  w.course(0, 0.68, -1.12, 11.21, 0.56, 2.69, 0.64, ink);
  w.course(0, 1.24, -1.12, 12.68, 1.23, 3.21, 0.89, cobalt);
  w.course(0, 2.47, -1.12, 12.54, 1.41, 3.12, 0.91, glass);
  w.course(0, 3.88, -1.12, 12.38, 0.53, 3.37, 0.94, tile);
  for (const s of sides) {
    w.box(0, 1.55, -1.12 + s * 1.63, 10.93, 0.17, 0.12, ice);
    for (let i = -5; i <= 5; i++) {
      const door = Math.abs(i) === 3;
      w.box(
        i * 0.953,
        door ? 2.62 : 3.19,
        -1.12 + s * 1.62,
        0.83,
        door ? 2.56 : 1.05,
        0.14,
        door ? enamel : i % 3 ? jade : light
      );
      if (door) w.box(i * 0.953, 2.61, -1.12 + s * 1.71, 0.081, 2.45, 0.13, ink);
    }
    w.box(s * 6.33, 2.01, -1.12, 0.12, 0.23, 1.44, light);
    w.beam([0, 4.47, -1.12], [s * 1.77, 5.67, -1.12], 0.17, brass);
    w.beam([s * 1.77, 5.67, -1.12], [0, 6.87, -1.12], 0.17, steel);
    w.vent(3.44 * s, 4.41, -1.12, 2.04, 1.91);
  }
  w.markSpinRange(train, SPIN_PART.BOB_Y, 0, 0);
  w.box(-5.82, 1.74, 3.44, 0.16, 3.31, 0.21, iron);
  w.box(-5.82, 2.65, 3.44, 2.45, 1.73, 0.23, ink);
  for (let i = 0; i < 5; i++) {
    w.plate(-6.51, 2.11 + i * 0.267, 3.58, 0.58, 0.147, i === 2 ? ticker : azure);
    w.plate(-5.41, 2.11 + i * 0.267, 3.58, 1.22, 0.147, i === 2 ? light : porcelain);
  }
  runner(w, -2.75, 0.17, 2.49);
  runner(w, 2.58, 0.17, 2.87, indigo);
}

function stair(w: Workshop, clue: 'hook' | 'parrot' | 'pot' | 'vane') {
  // Each house has its own landing. The object in the apartment window
  // above it identifies the family who actually paid for these steps.
  const hull = { hook: indigo, parrot: cobalt, pot: glass, vane: jade }[clue];
  const roof = apartments(w, 0, -1.7, 6.54, 4.61, clue === 'vane' ? 4 : 3, hull);
  w.cells(0, roof, -2.1, 4.54, 2.31);
  w.mast(-2.29, roof, -0.52, 2.83);
  for (let i = 0; i < 9; i++) {
    const z = 4.84 - i * 0.49,
      y = i * 0.266;
    w.box(0, y + 0.116, z, 3.86, 0.24, 0.54, tile);
    w.plate(0, y + 0.125, z + 0.276, 3.65, 0.097, i % 2 ? jade : azure);
    for (const s of sides) {
      if (i % 2 === 0) w.box(s * 1.92, y + 0.57, z, 0.12, 1.19, 0.13, iron);
      // Reclaimed storage boxes below the higher steps.
      if (i >= 3) w.box(s * 1.46, y / 2, z, 0.86, y, 0.43, i % 3 === 0 ? brass : solar);
    }
  }
  for (const s of sides) {
    w.beam([s * 1.92, 1.02, 5.09], [s * 1.92, 3.39, 0.71], 0.166, brass);
    w.box(s * 1.98, 4.22, 0.95, 0.8, 2.96, 0.22, hull, s * 0.52);
  }
  w.box(-2.32, 0.82, 4.62, 1.08, 0.84, 0.26, brass);
  for (let i = 0; i < 3; i++) w.plate(-2.36, 0.62 + i * 0.21, 4.765, 0.65 + i * 0.1, 0.093, ink);
  w.box(0, 4.22, 0.82, 3.26, 3.07, 0.37, ink);
  w.plate(0, 4.27, 1.022, 2.85, 2.7, glass);
  w.box(0, 2.76, 1.58, 4.38, 0.26, 1.54, steel);
  w.box(0, 5.8, 1.29, 4.33, 0.22, 1.19, ice);
  const start = w.vertexCount;
  if (clue === 'hook') {
    w.box(0, 4.97, 1.74, 0.13, 1.64, 0.17, steel);
    w.beam([0, 4.23, 1.74], [-0.42, 3.9, 1.74], 0.16, steel);
    w.beam([-0.42, 3.9, 1.74], [-0.73, 4.41, 1.74], 0.16, brass);
    w.markSpinRange(start, SPIN_PART.PENDULUM, 0, 5.81);
  } else if (clue === 'parrot') {
    w.beam([-0.04, 3.51, 1.83], [-0.69, 2.41, 2.53], 0.21, cobalt);
    w.drum(0, 3.49, 1.87, 0.52, 1.19, mint, 7, 0.21);
    w.drum(0.15, 4.29, 1.86, 0.35, 0.69, jade, 7, 0.51);
    disc(w, 0.29, 4.35, 2.31, 0.09, 0.12, ink, 6);
    w.box(0.59, 4.11, 1.94, 0.48, 0.27, 0.46, enamel);
    letter(w, 0.94, 3.77, 2.12, 1.05);
    w.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  } else if (clue === 'pot') {
    w.drum(0, 3.27, 1.71, 0.75, 0.75, copper, 8, 0.49);
    for (let i = -2; i <= 2; i++)
      w.addPrism(0, 4.12, 1.68, 5, 0.035, 0.19, 1.46 - Math.abs(i) * 0.21, {
        ...mint,
        topOffsetX: i * 0.49,
        topOffsetZ: (i % 2) * 0.68,
      });
    w.plate(0, 3.34, 2.47, 0.86, 0.1, tile);
    for (const s of sides) w.beam([0.13, 3.34 + s * 0.23, 2.47], [0.48, 3.34, 2.47], 0.09, tile);
    w.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 1.71);
  } else {
    w.box(0, 3.77, 1.86, 0.109, 1.73, 0.121, brass);
    w.box(0, 4.57, 1.86, 2.7, 0.16, 0.21, brass);
    w.drum(0, 4.62, 1.86, 0.44, 0.48, amber, 8, 0.21, 0.57);
    for (const s of sides) w.beam([1.01, 4.57 + s * 0.31, 1.86], [1.49, 4.57, 1.86], 0.16, brass);
    w.box(-1.11, 4.56, 1.86, 0.58, 0.68, 0.18, brass);
    letter(w, 1.29, 4.03, 2.08, 1.05, light);
    w.markSpinRange(start, SPIN_PART.CRANE_Y, 0, 1.86);
  }
}

function earpiece(w: Workshop) {
  // A folded model of the inner ear hangs on a ribbon between two windows.
  const roof = apartments(w, 0, -0.91, 6.39, 4.16, 5, indigo);
  for (let i = 0; i < 2; i++) {
    const y = 3.5 + i * 4.24;
    w.box(0, y, 1.48, 3.42, 1.84, 0.42, ink);
    w.plate(0, y, 1.71, 3.11, 1.58, light);
    w.box(0, y - 0.89, 2.02, 4.21, 0.23, 1.3, tile);
    w.drum(i ? 0.77 : -0.77, y - 0.55, 1.94, 0.28, 0.55, i ? jade : cobalt, 6, 0.37);
    mask(w, i ? 0.77 : -0.77, y - 0.095, 2.04, 0.25);
  }
  for (const s of sides) {
    w.box(s * 2.72, roof * 0.53, 1.35, 0.145, roof * 0.91, 0.21, signal);
    w.beam([s * 2.6, roof, -1.44], [s * 1.74, roof + 1.71, 2.71], 0.24, brass);
  }
  w.box(0, roof + 1.68, 2.74, 3.87, 0.19, 0.19, brass);
  const ribbon = w.vertexCount;
  w.box(0, (roof + 8.37) * 0.5, 2.79, 0.124, roof - 5.01, 0.072, pink);
  const curl = (t: number) => {
    const a = t * 3.42 * Math.PI,
      r = 1.26 - 1.11 * t;
    return [Math.sin(a) * r, 5.46 + Math.cos(a) * r, 2.86 + t * 0.36] as const;
  };
  for (let i = 0; i < 20; i++) w.beam(curl(i / 20), curl((i + 1) / 20), 0.233, i % 3 ? porcelain : ice);
  w.markSpinRange(ribbon, SPIN_PART.PENDULUM, 0, roof + 1.68);
  w.vent(0, roof, -0.77, 2.81, 2.1);
}

function projector(w: Workshop) {
  // Outdoor screen with five marquees. The silhouette swings from the end
  // of a long radius, so it travels nearly horizontally across the wall.
  w.foot(11.93, 8.78);
  w.course(0, 0.17, -2.63, 11.57, 7.89, 2.84, 0.48, indigo);
  w.plate(0, 4.28, -1.18, 10.51, 6.91, ink);
  w.plate(0, 4.18, -1.15, 10.07, 6.48, jade);
  w.plate(0, 4.75, -1.11, 9.97, 5.1, tile);
  for (let i = -2; i <= 2; i++) {
    w.box(i * 2.02, 7.73, -0.82, 1.88, 0.29, 0.63, ticker);
    w.plate(i * 2.02, 4.31, -1.06, 1.92, 3.84, i % 2 ? jade : glass);
    w.plate(i * 2.02, 4, -1.02, 1.04, 3.18, solar);
    w.plate(i * 2.02, 5.94, -0.996, 1.55, 0.19, i % 2 ? ice : light);
  }
  const walker = w.vertexCount;
  w.box(0, 3.09, -0.81, 0.57, 1.01, 0.083, ink, 0, -0.14);
  disc(w, 0.088, 3.94, -0.81, 0.31, 0.084, ink, 8);
  for (const s of sides) w.beam([s * 0.1, 2.77, -0.81], [s * 0.46, 1.69, -0.81], 0.19, ink);
  w.box(0.43, 3.18, -0.77, 1.16, 0.18, 0.14, ink, 0, 0.14);
  w.box(0.99, 3.04, -0.71, 0.86, 0.74, 0.071, porcelain, 0, 0.19);
  w.markSpinRange(walker, SPIN_PART.PENDULUM, 0, 26);
  for (const s of sides) {
    w.box(s * 5.27, 4.14, -1.16, 0.21, 7.46, 0.21, pink);
    w.mast(s * 4.51, 8.08, -2.58, 2.15, azure);
    w.box(s * 3.38, 0.46, 2.83, 3.13, 0.59, 0.96, solar);
    w.box(s * 3.38, 0.84, 2.83, 3.27, 0.17, 1.02, brass);
  }
  w.box(0, 0.69, 3.37, 1.69, 1.05, 1.41, ink);
  w.box(0, 1.65, 3.32, 1.86, 1.09, 1.05, cobalt);
  disc(w, 0, 1.86, 2.62, 0.45, 0.55, light);
  for (const s of sides) {
    const x = 0.56 * s;
    disc(w, x, 2.53, 3.32, 0.56, 0.58, ink);
    const reel = w.vertexCount;
    for (let i = 0; i < 3; i++) w.box(x, 2.53, 3.67, 0.96, 0.105, 0.077, steel, 0, (i * Math.PI) / 3);
    w.markSpinRange(reel, SPIN_PART.TURBINE_Z, x, 2.53);
  }
  runner(w, -1.54, 0.17, 3.65, enamel);
}

function awning(w: Workshop, fabric: Paint) {
  w.foot(6.79, 5.48);
  w.course(0, 0.17, -1.66, 6.37, 3.91, 1.77, 0.39, indigo);
  w.plate(0, 2.14, -0.74, 5.48, 3.26, glass);
  for (const s of sides) {
    w.box(s * 2.93, 1.98, 2.11, 0.134, 3.69, 0.135, brass);
    w.beam([s * 2.93, 2.47, 2.11], [s * 2.93, 3.97, 0], 0.15, steel);
  }
  for (let i = -4; i <= 4; i++) {
    w.box(i * 0.72, 3.82, 0.72, 0.705, 0.19, 3.64, i % 2 ? tile : fabric, 0, 0, 0.185);
    w.box(i * 0.72, 3.32, 2.48, 0.707, i % 2 ? 0.53 : 0.42, 0.106, i % 2 ? ice : fabric);
  }
}

function fish(w: Workshop) {
  awning(w, cobalt);
  // Cold counter and a two-sided, jointed fish sign.
  runner(w, 1.74, 0.17, 0.32);
  w.box(0, 0.71, 1.79, 5.54, 1.07, 1.26, indigo);
  w.box(0, 1.26, 1.79, 5.63, 0.14, 1.35, ice);
  for (let i = -3; i <= 3; i++) {
    w.drum(i * 0.71, 1.41, 1.75, 0.093, 0.17, i % 2 ? jade : steel, 6, 0.25, 2.06);
    w.plate(i * 0.71, 1.06, 2.45, 0.38, 0.21, i % 3 ? pink : light);
  }
  w.box(0, 5.41, -1.52, 0.16, 2.83, 0.21, brass);
  const start = w.vertexCount;
  w.addPrism(0.13, 5.71, -1.46, 8, 0.49, 0.97, 2.3, { ...jade, axis: 'x', aspectZ: 1.11 });
  w.addPrism(-1.49, 5.71, -1.46, 8, 0.97, 0.064, 1.09, { ...mint, axis: 'x', aspectZ: 1.11 });
  for (const s of sides) {
    disc(w, -0.65, 5.86, -1.46 + s * 0.89, 0.249, 0.21, ink, 8);
    disc(w, -0.65, 5.86, -1.46 + s * 1.02, 0.118, 0.14, light, 6);
    w.beam([1.19, 5.71, -1.46], [2.29, 5.71 + s * 0.91, -1.46], 0.39, pink);
    w.beam([-0.09, 5.71 + s * 0.52, -1.46], [0.77, 5.71 + s * 1.24, -1.46], 0.21, azure);
  }
  w.markSpinRange(start, SPIN_PART.CRANE_Y, 0, -1.46);
}

function cleaner(w: Workshop) {
  awning(w, lilac);
  for (const s of sides) {
    const x = 1.33 * s;
    w.course(x, 0.17, 0.28, 2.46, 2.71, 1.91, 0.26, tile);
    disc(w, x, 1.47, 1.34, 1.005, 0.28, solar);
    disc(w, x, 1.47, 1.49, 0.86, 0.13, ink);
    w.plate(x, 2.59, 1.27, 1.88, 0.21, s < 0 ? ticker : pink);
    const spin = w.vertexCount;
    for (let j = 0; j < 4; j++) {
      const a = (j * Math.PI) / 2;
      w.box(
        x + Math.sin(a) * 0.48,
        1.47 + Math.cos(a) * 0.48,
        1.59,
        0.44,
        0.46,
        0.09,
        [lilac, azure, ice, steel][j],
        0,
        -a + 0.43
      );
    }
    w.markSpinRange(spin, SPIN_PART.TURBINE_Z, x, 1.47);
    w.box(s * 2.84, 5.28, -1.23, 0.17, 2.72, 0.16, brass);
  }
  line(w, 0, 6.56, -1.21, 4);
}

function records(w: Workshop) {
  // The record seller's sign is a turntable with a moving, off-centre label.
  // The stylus stays put. Downstairs the sleeves echo the colours of the line.
  w.foot(6.87, 5.55);
  w.course(0, 0.17, -1.12, 6.42, 6.23, 3.11, 0.47, solar);
  w.course(0, 6.4, -1.12, 6.78, 0.32, 3.46, 0.42, tile);
  w.plate(0, 2.05, 0.47, 5.54, 3.09, ink);
  for (const s of sides) {
    w.box(2.91 * s, 3.58, 0.59, 0.16, 5.7, 0.19, lilac);
    w.vent(1.93 * s, 6.73, -1.56, 1.68, 1.37);
  }
  w.box(0, 0.67, 1.89, 5.32, 1.04, 1.29, indigo);
  w.box(0, 1.25, 1.89, 5.54, 0.16, 1.39, brass);
  for (let i = 0; i < 7; i++) {
    const x = (i - 3) * 0.71;
    w.box(x, 1.63, 1.86, 0.67, 0.69, 0.65, [jade, lilac, enamel, porcelain][i % 4]);
    w.plate(x, 1.63, 2.201, 0.38, 0.38, ink);
    w.plate(x, 1.63, 2.218, 0.16, 0.16, ice);
  }
  disc(w, 0, 5.81, 0.92, 2.42, 0.61, pink, 16);
  disc(w, 0, 5.81, 1.29, 2.21, 0.21, ink, 16);
  const spin = w.vertexCount;
  disc(w, 0, 5.81, 1.46, 0.75, 0.16, azure);
  w.plate(0, 6.14, 1.56, 0.97, 0.16, ice);
  for (const s of sides)
    for (let i = 0; i < 4; i++) w.plate(s * (1.13 + 0.25 * i), 5.81, 1.42, 0.103, 0.8, i % 2 ? steel : solar);
  w.markSpinRange(spin, SPIN_PART.TURBINE_Z, 0, 5.81);
  w.beam([2.31, 7.06, 1.71], [1.44, 5.43, 1.71], 0.18, brass);
  w.box(1.42, 5.38, 1.71, 0.32, 0.36, 0.46, ice);
  disc(w, 2.31, 7.06, 1.28, 0.29, 1.16, steel, 8);
}

function loom(w: Workshop) {
  // The outer threads run all the way to the shuttle house. The three
  // bobbins run at different radii under a saw-toothed roof.
  w.foot(11.66, 7.37);
  w.course(0, 0.17, -1.45, 11.11, 8.41, 3.76, 0.55, indigo);
  for (let i = -2; i <= 2; i++) {
    w.box(i * 2.11, 9.19, -1.44, 2.19, 0.39, 4.19, i % 2 ? azure : tile, 0, 0.52);
    w.box(i * 2.11, 8.69, -1.44, 1.77, 0.67, 3.71, glass);
  }
  for (const s of sides) {
    w.box(s * 5.19, 4.42, 1.71, 0.59, 8.53, 1.41, solar);
    w.box(s * 5.19, 4.42, 2.47, 0.136, 8.53, 0.15, signal);
    w.mast(s * 4.3, 9.37, -1.58, 3.63, lilac);
  }
  w.box(0, 8.35, 1.51, 10.84, 0.43, 2.25, steel);
  for (let i = 0; i < 27; i++) {
    w.box((i - 13) * 0.329, 4.41, 0.63, 0.105, 7.84, 0.11, [jade, signal, tile, brass][i % 4]);
  }
  for (const j of [-1, 0, 1]) {
    const x = 3.09 * j;
    const r = j === 0 ? 1.14 : 0.91;
    w.drum(x, 4.31, 2.01, 0.26, 8.12, brass);
    const spin = w.vertexCount;
    w.drum(x, 3.86, 2.01, r, 5.41, j === 0 ? cobalt : jade, 10);
    for (const s of sides) w.drum(x, 3.86 + s * 2.78, 2.01, 1.41, 0.26, ink, 10);
    for (let i = 0; i < 7; i++) {
      const a = i * 1.21;
      w.box(
        x + r * Math.sin(a),
        1.75 + i * 0.68,
        2.01 + r * Math.cos(a),
        0.89,
        0.21,
        0.14,
        j === 0 ? lilac : ice,
        a,
        0,
        0.19
      );
    }
    w.markSpinRange(spin, SPIN_PART.RADAR_Y, x, 2.01);
  }
}

function fitting(w: Workshop) {
  // A carousel of dresses cut for glass shoulders. Open sides let you
  // see all the way through when the clothes swing past the doorway.
  w.drum(0, 0.12, 0, 3.29, 0.37, ink, 12, 3.39);
  ring(w, 3.29, 0.32, 0.16, azure, 12);
  w.drum(0, 3.21, 0, 0.33, 5.81, brass, 8, 0.54);
  w.drum(0, 5.55, 0, 3.39, 0.28, indigo, 12);
  w.drum(0, 6.21, 0, 1.07, 1.11, cobalt, 12, 3.39);
  ring(w, 3.41, 5.76, 0.26, lilac, 12);
  w.drum(0, 7.32, 0, 0, 1.24, signal, 6, 0.89);
  const rack = w.vertexCount;
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const x = 1.96 * Math.sin(a),
      z = 1.96 * Math.cos(a);
    const bolt = [pink, jade, tile, enamel, lilac][i];
    w.box(x, 4.71, z, 0.081, 1.63, 0.093, steel);
    w.drum(x, 3.48, z, 0.61, 1.12, bolt, 6, 0.37, 0.79);
    w.drum(x, 2.01, z, 0.37, 1.89, bolt, 6, 0.85, 0.81);
    w.drum(x, 2.94, z, 0.45, 0.16, brass, 6);
    w.drum(x, 1.05, z, 0.81, 0.16, ice, 6, 0.91, 0.81);
    w.box(x, 3.97, z, 1.66, 0.25, 0.33, bolt, a);
  }
  w.markSpinRange(rack, SPIN_PART.RADAR_Y, 0, 0);
}

function chair(w: Workshop) {
  // Pell's perforated brass chair travels from the stop to the platform end.
  for (const s of sides) {
    w.box(s * 0.53, 0.42, 0, 0.12, 0.82, 1.07, steel);
    w.box(s * 0.53, 1.51, -0.47, 0.12, 1.33, 0.12, brass);
  }
  w.box(0, 0.83, 0, 1.27, 0.16, 1.21, brass);
  for (let j = 0; j < 4; j++) w.box(0, 1.26 + j * 0.27, -0.48, 1.08, 0.156, 0.109, j === 3 ? azure : steel);
}

function mailSeat(w: Workshop, n: number) {
  // Keep an empty seat beside the stack at every visit. A tube in the
  // back of the stack feeds straight from the rain mailbox.
  chair(w);
  w.box(1.48, 1.22, -0.52, 1.18, 2.51, 0.46, solar);
  w.plate(1.48, 2.42, -0.27, 1.16, 0.15, brass);
  w.plate(1.48, 2.18, -0.27, 0.87, 0.16, signal);
  for (let i = 0; i < n; i++) w.box(1.48, 0.22 + i * 0.211, 0.27, 1.23, 0.19, 0.94, i % 2 ? porcelain : ice, i * 0.13);
  letter(w, 1.48, 1.84, -0.19, 0.68);
}

function dryingMat(w: Workshop) {
  w.plate(0, 0.045, 0, 5.4, 3.91, solar, true);
  for (let i = -3; i <= 3; i++) w.plate(i * 0.69, 0.06, 0, 0.45, 3.58, i % 2 ? steel : jade, true);
  for (const s of sides) w.plate(0, 0.072, s * 1.63, 5.36, 0.13, signal, true);
}

function chalk(w: Workshop) {
  for (const s of sides) {
    w.plate(s * 3.62, 0.056, 0, 0.16, 5.19, ice, true);
    w.plate(0, 0.056, s * 2.52, 7.06, 0.16, ice, true);
    for (let i = -2; i <= 2; i++) w.plate(i * 1.52, 0.058, s * 2.92, 0.38, 0.145, ticker, true);
  }
}

function postbox(w: Workshop) {
  w.drum(0, 0.49, 0, 0.44, 1.03, cobalt, 6, 0.66);
  w.course(0, 0.98, 0, 1.57, 1.35, 1.06, 0.16, solar);
  w.course(0, 2.33, 0, 1.78, 0.19, 1.19, 0.18, enamel);
  w.plate(0, 2.06, 0.55, 1.29, 0.15, signal);
  letter(w, 0, 1.53, 0.59, 0.92);
}

function pickup(w: Workshop) {
  // A winged post carrier circles the last parcel on a street collection pad.
  w.drum(0, 0.047, 0, 1.12, 0.18, solar, 8, 1.21);
  ring(w, 1.05, 0.15, 0.11, signal, 8);
  w.box(0, 0.29, 0, 0.86, 0.32, 0.53, porcelain);
  w.box(0, 0.31, 0, 0.213, 0.35, 0.54, brass);
  const flight = w.vertexCount;
  w.drum(0, 1.85, 0.78, 0.23, 0.43, jade, 6, 0.44);
  w.box(0, 1.68, 0.78, 0.73, 0.19, 0.59, cobalt);
  for (const s of sides) {
    w.beam([0, 1.84, 0.78 + s * 0.24], [-0.47, 2.15, 0.78 + s * 0.83], 0.17, ice);
    w.box(-0.51, 2.19, 0.78 + s * 0.83, 0.57, 0.115, 0.24, lilac);
  }
  w.box(0.39, 1.84, 0.78, 0.18, 0.12, 0.22, amber);
  w.markSpinRange(flight, SPIN_PART.RADAR_Y, 0, 0);
}

function dog(w: Workshop) {
  // The brown dog on the rail, under the changing storefronts.
  w.box(-1.19, 0.74, -0.67, 0.15, 1.58, 0.16, brass);
  w.box(-1.19, 1.61, -0.67, 0.2, 0.17, 0.21, light);
  w.beam([-1.19, 1.23, -0.67], [0.56, 0.82, 0], 0.059, cobalt);
  w.box(0, 0.67, 0, 1.34, 0.54, 0.49, copper);
  for (const s of sides) {
    for (const side of sides)
      w.beam([0.49 * s, 0.58, 0.14 * side], [0.54 * s + 0.04 * side, 0.03, 0.16 * side], 0.141, copper);
    w.box(0.94, 1.19, 0.239 * s, 0.083, 0.073, 0.052, ink);
    w.box(0.64, 1.11, s * 0.24, 0.26, 0.39, 0.13, ink, 0, 0.41);
  }
  w.box(0.76, 1.07, 0, 0.56, 0.59, 0.47, copper);
  w.box(1.09, 1.14, 0, 0.49, 0.21, 0.32, brass, 0, 0.33);
  w.box(1.32, 1.22, 0, 0.094, 0.14, 0.24, ink, 0, 0.33);
  const tail = w.vertexCount;
  w.beam([-0.56, 0.74, 0], [-1.11, 1.41, 0], 0.14, copper);
  w.markSpinRange(tail, SPIN_PART.CRANE_Y, -0.56, 0);
}

export const glassboneWorks: Record<string, (w: Workshop) => void> = {
  exchange,
  piano,
  landing,
  terraces,
  post,
  mast,
  press,
  terminus,
  loom,
  projector,
  earpiece,
  fish,
  cleaner,
  records,
  fitting,
  pickup,
  westSteps: (w) => stair(w, 'hook'),
  recordSteps: (w) => stair(w, 'parrot'),
  eastSteps: (w) => stair(w, 'pot'),
  canalSteps: (w) => stair(w, 'vane'),
  firstMail: (w) => mailSeat(w, 1),
  fourthMail: (w) => mailSeat(w, 4),
  seventhMail: (w) => mailSeat(w, 7),
  chair,
  postbox,
  dog,
  dryingMat,
  chalk,
  courier: (w) => runner(w, 0, 0, 0),
  bearer: (w) => runner(w, 0, 0, 0, enamel),
};
