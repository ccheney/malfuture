import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { decal, hoop, lathe, rib, shell, sides, turn } from '../../buildings/aurelia/architecture.js';
import { Workshop, beacon, cedar, ink, leaf, lime, moss, soil, steel, type Paint } from '../../environment/workshop.js';
import type { MaterialDef } from '../../models.js';
import { hexToRgb } from '../../palette.js';

// The survey fleet uses the same enamel, brass and optical glass as the hotel.
// Keep the two passenger colours independent of the surrounding ward's palette.
function enamel(hex: string, emissive = 0, blinkMode = 0): MaterialDef {
  return { color: hexToRgb(hex), specHatch: 0.54, factionMask: 0, emissive, blinkMode };
}
const pearl = enamel('#f3efe2'),
  silver = enamel('#b2c8d4'),
  navy = enamel('#172d47'),
  brass = enamel('#ebbb57', 0.06),
  bronze = enamel('#a56435'),
  earth = enamel('#49311f'),
  glass = enamel('#125571', 0.08),
  jade = enamel('#198471'),
  rose = enamel('#cc4760'),
  wax = enamel('#ffc033', 0.14),
  blue = enamel('#2697ef', 0.39),
  amber = enamel('#ff8129', 0.47),
  glow = enamel('#fff0ad', 0.64),
  cyan = enamel('#77e5fb', 0.52),
  sweep = enamel('#64e4f6', 0.77, BLINK_MODE.PIPELINE_PULSE),
  chase = enamel('#ffbd51', 0.82, BLINK_MODE.SEQUENTIAL_STROBE),
  pilot = enamel('#5bffbc', 0.7, BLINK_MODE.VALVE_INDICATOR);
const quarter = turn / 4;
function disk(w: Workshop, x: number, y: number, z: number, r: number, depth: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, depth, n, { ...m, axis: 'z' });
}

// 01. The sluice still turns beneath a clock whose hands stopped at 05:17.
function gateClock(w: Workshop) {
  w.foot(11.6, 7.7);
  shell(w, 0, -0.84, 0.87, [
    [0.16, 10.92, 5.64],
    [0.86, 10.51, 5.32, navy],
    [1.15, 10.18, 5.17, brass],
    [4.97, 9.56, 4.8, glass],
    [5.38, 9.91, 5.21, pearl],
    [6.12, 8.46, 4.63, navy],
    [8.8, 5.29, 3.92, pearl],
    [10.04, 3.4, 3.41, brass],
    [10.72, 2.34, 2.69, navy],
  ]);
  for (const s of sides) {
    const x = s * 4.3;
    w.course(x, 0.16, 1.38, 1.55, 5.36, 3.54, 0.47, pearl);
    for (let j = 0; j < 8; j++) w.plate(x, 1.04 + j * 0.55, 3.164, j % 2 ? 0.38 : 0.74, 0.13, j < 3 ? jade : navy);
    w.course(x, 5.52, 1.38, 1.73, 0.29, 3.62, 0.46, brass);
    w.mast(x, 5.8, 1.48, 1.48, chase);
    w.box(s * 2.95, 3.08, 1.69, 0.12, 3.81, 0.47, sweep);
  }
  w.box(0, 2.95, 1.57, 5.47, 4.42, 0.51, navy);
  for (let j = 0; j < 5; j++) w.plate(0, 1.39 + j * 0.8, 1.84, 5.21, 0.4, glass);
  disk(w, 0, 3, 2.24, 0.55, 1.07, bronze);
  const wheel = w.vertexCount;
  const rim = new Workshop();
  hoop(rim, 2.39, 0.24, 0.4, brass, quarter);
  for (let j = 0; j < 4; j++) rim.box(0, 0, 0, 4.58, 0.16, 0.17, pearl, 0, (j * turn) / 8);
  rim.box(0, 2.28, 0, 0.65, 0.33, 0.55, chase);
  w.merge(rim, 0, 3, 2.71);
  w.markSpinRange(wheel, SPIN_PART.TURBINE_Z, 0, 3);
  disk(w, 0, 3, 2.91, 0.51, 0.39, brass);
  // The dial stands clear of the sloping parapet.
  const y = 7.85;
  disk(w, 0, y, 1.5, 2.63, 1.15, navy, 24);
  disk(w, 0, y, 2.1, 2.48, 0.22, brass, 24);
  disk(w, 0, y, 2.23, 2.22, 0.12, pearl, 24);
  for (let i = 0; i < 12; i++) {
    const a = (turn * i) / 12;
    w.box(1.89 * Math.sin(a), y + 1.89 * Math.cos(a), 2.31, 0.15, i % 3 ? 0.32 : 0.55, 0.061, navy, 0, -a);
  }
  for (const [fraction, len] of [
    [(5 + 17 / 60) / 12, 1.17],
    [17 / 60, 1.76],
  ]) {
    w.beam([0, y, 2.4], [len * Math.sin(turn * fraction), y + len * Math.cos(turn * fraction), 2.4], 0.16, navy);
  }
  disk(w, 0, y, 2.51, 0.23, 0.13, rose, 8);
  w.drum(0, 11.29, -0.84, 0.92, 1.17, sweep, 8);
  w.drum(0, 12.12, -0.84, 0.16, 0.59, brass, 8, 1.24);
}

// The nest is wedged in a dead microphone. When it returns on stilts the
// salt line has dried on the first speaker and the white wing is extended.
function rostrum(w: Workshop, raised: boolean) {
  const h = raised ? 1.89 : 0.56;
  for (const x of [-1.73, 1.73])
    for (const z of [-0.83, 0.83]) {
      w.drum(x, h / 2 - 0.09, z, 0.19, h + 0.23, cedar, 6, 0.27);
      w.drum(x, h * 0.58, z, 0.25, 0.21, raised ? pearl : jade, 6);
    }
  w.course(0, h - 0.23, 0, 4.38, 0.32, 2.73, 0.33, bronze);
  shell(w, 0, 0, 0.24, [
    [h, 2.15, 1.38],
    [h + 0.37, 1.83, 1.19, brass],
    [h + 1.87, 1.48, 1.02, navy],
    [h + 2.16, 2.89, 1.45, pearl],
  ]);
  w.box(0, h + 1.15, 0.58, 0.85, 0.85, 0.12, brass, 0, turn / 8);
  w.box(0, h + 1.15, 0.67, 0.48, 0.48, 0.12, glass, 0, turn / 8);
  for (let i = 0; i < 5; i++) {
    const x = i * 0.49 - 1.14;
    w.beam([x, h + 2.19, 0.71], [x + 0.22, h + 1.66 - (i % 3) * 0.38, 0.81], 0.124, i % 2 ? leaf : moss);
  }
  w.beam([-0.69, h + 2.11, 0], [-0.43, h + 3.25, -0.22], 0.13, bronze);
  disk(w, -0.43, h + 3.25, -0.15, 0.51, 0.83, navy);
  disk(w, -0.43, h + 3.25, 0.28, 0.39, 0.06, ink);
  for (let i = 0; i < 3; i++)
    w.box(-0.43, h + 3.02 + i * 0.063, 0.51, 0.98, 0.069, 0.51, i % 2 ? cedar : bronze, 0.35 * i);
  const bird = w.vertexCount;
  w.drum(-0.24, h + 3.37, 0.57, 0.41, 0.49, silver, 6, 0.24, 0.68);
  w.drum(0.07, h + 3.72, 0.6, 0.2, 0.3, navy, 6, 0.25);
  w.box(0.34, h + 3.72, 0.6, 0.24, 0.11, 0.12, wax);
  w.plate(0.1, h + 3.77, 0.83, 0.063, 0.067, glow);
  w.box(-0.54, h + (raised ? 3.69 : 3.38), 0.8, raised ? 1.19 : 0.71, 0.26, 0.17, pearl, 0, raised ? -0.77 : 0.31);
  w.markSpinRange(bird, SPIN_PART.PENDULUM, -0.2, h + 3.16);
}

function hat(w: Workshop) {
  w.drum(0, 0.14, 0, 0.81, 0.09, brass, 9, 0.97, 0.87);
  w.drum(0, 0.38, 0, 0.42, 0.41, wax, 7, 0.57);
  w.drum(0, 0.31, 0, 0.54, 0.13, navy, 7, 0.57);
  w.box(0.42, 0.32, 0.52, 0.19, 0.24, 0.09, rose, -0.28);
  w.markSpinRange(0, SPIN_PART.BOB_Y, 0, 0);
}

// Six green shares in the hotel. The seventh setting is still empty.
function pilotBoat(w: Workshop) {
  shell(w, 0, 0, 0.78, [
    [-0.45, 4.3, 1.51],
    [0.58, 6.21, 2.61, navy],
    [0.81, 6.39, 2.67, bronze],
    [0.91, 6.12, 2.44, pearl],
    [0.94, 5.38, 1.91, earth],
  ]);
  w.course(-0.91, 0.94, 0, 2.58, 1.18, 1.69, 0.3, glass);
  w.course(-0.91, 2.12, 0, 2.91, 0.18, 1.9, 0.34, brass);
  for (let i = -3; i <= 3; i++) {
    w.drum(i * 0.65, 1, 1.08, 0.27, 0.14, navy, 6);
    if (i !== 3) w.drum(i * 0.65, 1.17, 1.08, 0.13, 0.23, pilot, 6, 0.22);
  }
  w.box(1.41, 2, 0, 0.12, 2.25, 0.12, bronze);
  const lamp = w.vertexCount;
  w.box(1.41, 3.16, 0, 0.51, 0.47, 0.72, navy);
  w.box(1.41, 3.16, 0.37, 0.48, 0.39, 0.08, sweep);
  w.markSpinRange(lamp, SPIN_PART.RADAR_Y, 1.41, 0);
}

// 02. Stained leaf-shaped roof panels on the Sunwell. The mirror carriage
// sweeps over the cornice while the five sockets stay on the fixed lintel.
function sunwell(w: Workshop) {
  lathe(w, 0, 0, 16, [
    [-0.18, 5.85],
    [0.36, 5.71, navy],
    [0.72, 5.37, pearl],
    [1.03, 5.2, bronze],
    [4.63, 4.62, glass],
    [4.89, 4.98, brass],
    [5.15, 4.85, jade],
  ]);
  for (let j = 0; j < 12; j++) {
    const a = ((j + 0.5) * turn) / 12;
    const petal = new Workshop();
    petal.beam([0, 0.62, 5.32], [0, 4.84, 4.72], 0.28, pearl);
    petal.box(0, 3.21, 5.05, 0.1, 1.69, 0.15, j % 2 ? brass : glow, 0, 0, -0.16);
    petal.beam([0, 5.11, 4.87], [0, 7.31, 2.42], 0.17, brass);
    petal.beam([0, 7.31, 2.42], [0, 7.97, 0.41], 0.17, brass);
    w.merge(petal, 0, 0, 0, 0, a);
    const pane = new Workshop();
    pane.addQuad(
      [0, 5.23, 4.58],
      [0.79, 6.13, 3.61],
      [0, 7.2, 2.44],
      [-0.79, 6.13, 3.61],
      j % 3 === 0 ? blue : j % 3 === 1 ? jade : cyan
    );
    w.merge(pane, 0, 0, 0, 0, (j * turn) / 12);
  }
  lathe(w, 0, 0, 12, [
    [5.15, 4.75],
    [7.17, 2.48, glass],
    [7.81, 0.81, jade],
    [8.06, 1.12, brass],
    [8.52, 0.45, glow],
  ]);
  w.course(0, 0.74, 4.51, 4.65, 3.1, 1.49, 0.23, navy);
  w.plate(0, 2.16, 5.27, 3.49, 2.5, glass);
  for (const s of sides) w.plate(s * 0.17, 2.04, 5.29, 0.13, 1.48, brass);
  w.course(0, 3.84, 4.51, 5.43, 0.69, 2.33, 0.32, bronze);
  for (let i = -2; i <= 2; i++) disk(w, i, 4.19, 5.68, 0.25, 0.11, glow, 8);
  const mirror = w.vertexCount;
  for (let i = 0; i < 3; i++) {
    const a = (turn * i) / 3;
    w.box(1.66 * Math.sin(a), 8.48, 1.66 * Math.cos(a), 0.13, 0.19, 3.49, brass, a);
    w.box(3.41 * Math.sin(a), 8.54, 3.41 * Math.cos(a), 2.1, 0.18, 1.4, pearl, a, 0, -0.42);
    w.box(3.36 * Math.sin(a), 8.66, 3.36 * Math.cos(a), 1.92, 0.09, 1.24, sweep, a, 0, -0.42);
  }
  w.markSpinRange(mirror, SPIN_PART.CRANE_Y, 0, 0);
}

function seedCart(w: Workshop) {
  for (const x of [-1.65, 1.65])
    for (const s of sides) {
      disk(w, x, 0.53, s * 1.02, 0.56, 0.31, navy, 9);
      disk(w, x, 0.53, s * 1.19, 0.3, 0.09, brass, 7);
    }
  w.course(0, 0.59, 0, 4.68, 0.55, 2.16, 0.28, jade);
  w.course(0, 1.14, 0, 4.87, 0.13, 2.28, 0.29, brass);
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.57;
    w.drum(x, 1.6, 0, 0.69, 0.73, bronze, 7, 0.49);
    w.drum(x, 1.96, 0, 0.73, 0.21, pearl, 7);
    for (const s of sides) {
      w.addPrism(x + 0.26 * s, 2.56, 0, 5, 0.04, 0.56, 1.46, { ...leaf, topOffsetX: s * 0.91, topOffsetZ: 0.38 * s });
      w.addPrism(x + 0.1 * s, 2.75, 0, 5, 0.04, 0.62, 1.8, { ...moss, topOffsetX: s * 0.31, topOffsetZ: -0.86 * s });
    }
  }
  // A palm and four little fingers reaching above the new leaf.
  const hand = w.vertexCount;
  w.box(0, 3.62, 0.39, 0.66, 0.61, 0.22, pilot, 0, 0.09);
  for (let i = 0; i < 4; i++)
    w.box((i - 1.5) * 0.17, 3.97, 0.39, 0.12, 0.72 - Math.abs(i - 1.44) * 0.16, 0.16, cyan, 0, (1.5 - i) * 0.11);
  w.box(-0.4, 3.72, 0.39, 0.18, 0.49, 0.17, cyan, 0, 0.57);
  w.markSpinRange(hand, SPIN_PART.PENDULUM, 0, 3.27);
  w.box(1.06, 1.59, 1.13, 0.76, 0.57, 0.078, pearl, 0, -0.15);
  w.plate(1.08, 1.61, 1.18, 0.49, 0.11, navy);
}

function seedTray(w: Workshop) {
  w.box(0, 0.18, 0, 2.42, 0.41, 1.09, bronze);
  w.plate(0, 0.39, 0, 2.25, 0.94, soil, true);
  for (let i = -1; i <= 1; i++) {
    const x = 0.76 * i;
    for (const s of sides)
      w.addPrism(x, 0.63, 0, 4, 0, 0.31, 0.69, {
        ...(s < 0 ? moss : lime),
        topOffsetX: s * 0.48,
        topOffsetZ: s * 0.18,
      });
    w.box(x, 0.71, -0.29, 0.29, 0.49, 0.06, pearl, 0, -0.14);
  }
}

// 03. The dairy's old reserve rack. Sight glasses face the striped loading
// apron. A horned head stamped on the header matches the cow on the invoice.
function reserve(w: Workshop) {
  w.foot(11.88, 6.18);
  w.course(0, 0.16, 0, 11.32, 0.79, 4.45, 0.44, navy);
  w.course(0, 0.95, 0, 11.43, 0.28, 4.54, 0.39, brass);
  w.box(0, 3.76, -1.59, 10.72, 5.16, 0.63, navy);
  for (let j = 0; j < 6; j++) {
    const x = (j - 2.5) * 1.77;
    lathe(w, x, 0.21, 8, [
      [1.22, 0.82],
      [1.83, 0.71, silver],
      [2, 0.79, brass],
      [5.27, 0.79, glass],
      [5.53, 0.81, brass],
      [6.15, 0.43, pearl],
      [6.81, 0.31, bronze],
    ]);
    w.box(x, 3.62, 1, 0.49, 3.57, 0.14, navy);
    w.plate(x, 3.61, 1.083, 0.24, 2.94, sweep);
    for (let i = 0; i < 4; i++) w.plate(x + 0.15, 2.37 + i * 0.76, 1.106, 0.23, 0.057, pearl);
    w.box(x, 6.56, 0, 1.12, 0.16, 1.35, silver);
    w.box(x, 1.38, 2, 0.86, 0.36, 0.89, bronze);
    w.plate(x, 1.4, 2.46, 0.65, 0.19, chase);
  }
  w.course(0, 6.78, -0.29, 11.61, 0.57, 3.72, 0.42, navy);
  w.course(0, 7.35, -0.29, 11.14, 0.18, 3.57, 0.42, brass);
  for (const s of sides) {
    w.vent(3.79 * s, 7.53, -0.35, 2.38, 2.11);
    rib(
      w,
      0,
      0.28,
      [
        [s * 0.44, 8.71, 0.1, 0.26],
        [s * 1.46, 9.3, 0.23, 0.11],
        [s * 1.85, 10.16, 0.06],
      ],
      brass
    );
  }
  const logo = w.vertexCount;
  w.drum(0, 8.86, 0, 1.18, 1.47, pearl, 6, 0.62, 0.6);
  w.drum(0, 8.19, 0.37, 0.89, 0.69, jade, 7, 0.67, 0.65);
  for (const s of sides) {
    w.box(s * 0.89, 9.02, 0, 0.83, 0.42, 0.39, navy, 0, s * 0.31);
    w.box(s * 0.51, 8.93, 0.51, 0.24, 0.24, 0.25, navy, 0, turn / 8);
    w.box(s * 0.37, 8.21, 0.88, 0.13, 0.17, 0.16, navy);
  }
  w.markSpinRange(logo, SPIN_PART.BOB_Y, 0, 0);
}

// Pale bands break at the hinged doors. A refrigerated car is still lit.
function liner(w: Workshop, reefer: boolean) {
  const base = w.vertexCount;
  w.course(0, -0.69, 0, 6.14, 1.61, 2.76, 0.34, glass);
  w.course(0, 0.92, 0, 6.19, 0.16, 2.82, 0.27, bronze);
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.89;
    w.box(x, 1.12, 0, 1.78, 0.18, 2.64, navy);
    w.plate(x, 1.22, 0.53, 1.7, 0.34, pearl, true);
    w.plate(x, 0.56, 1.39, 1.42, 0.42, i === 0 && reefer ? pilot : silver);
    w.box(x - 0.85, 0.44, 1.38, 0.09, 1.06, 0.09, bronze);
  }
  if (reefer) {
    w.plate(0, 1.24, -0.47, 1.18, 0.17, amber, true);
    for (let i = -1; i <= 1; i++) w.plate(i * 0.51, 1.24, -0.05, 0.16, 0.73, amber, true);
  } else w.vent(0, 1.22, -0.45, 1.23, 1.19);
  w.markSpinRange(base, SPIN_PART.BOB_Y, 0, 0);
}

function whiteClutch(w: Workshop) {
  w.drum(0, 0.13, 0, 1.26, 0.31, navy, 7, 1.4, 0.68);
  for (const [x, z, h] of [
    [-0.69, 0.06, 0.87],
    [0, -0.29, 1.32],
    [0.63, 0.18, 0.73],
    [-0.1, 0.37, 0.59],
  ]) {
    w.drum(x, 0.27 + h * 0.31, z, 0.44, h * 0.62, silver, 5, 0.23);
    w.drum(x, 0.27 + h * 0.81, z, 0.13, h * 0.42, pearl, 5, 0.44);
  }
}

// 04. Three hulls carry different cargo. The official trailer alone has
// a continuous sheet, an off-centre balcony and a rail full of marigolds.
function deedTrailer(w: Workshop, load: 'press' | 'piano' | 'blank') {
  const trim = load === 'press' ? jade : load === 'piano' ? rose : glass;
  for (const s of sides) {
    for (const x of [-3.68, -2.01, 3.61]) {
      disk(w, x, 0.89, s * 1.87, 0.9, 0.63, ink, 10);
      disk(w, x, 0.89, s * 2.21, 0.54, 0.1, bronze, 8);
      disk(w, x, 0.89, s * 2.28, 0.24, 0.09, pearl, 6);
    }
    w.box(s * 4.88, 2.67, 0, 0.39, 1.44, 3.98, brass);
  }
  shell(
    w,
    0,
    0,
    0.51,
    [
      [1.22, 10.23, 4.42],
      [1.83, 10.74, 4.54, navy],
      [2.13, 10.51, 4.23, brass],
      [3.5, 10.09, 4.1, trim],
      [5.03, 9.76, 3.97, glass],
      [5.32, 10.5, 4.49, pearl],
      [5.66, 10.07, 4.24, bronze],
    ],
    navy
  );
  for (let j = -4; j <= 4; j++) w.box(j * 1.01, 4.21, 2.07, 0.15, 1.61, 0.27, brass);
  for (let i = -2; i <= 2; i++) w.plate(i * 1.49, 2.7, 2.12, 1.01, 0.22, pearl);
  w.cells(-2.86, 5.66, -0.31, 3.41, 2.82);
  w.mast(-4.11, 5.66, 1.1, 1.57, chase);
  if (load === 'piano') {
    w.box(1.71, 3.12, 2.81, 5.39, 1.86, 1.31, navy);
    for (let i = 0; i < 12; i++) {
      const x = i * 0.39 - 0.48;
      w.box(x, 3.97, 3.44, 0.36, 0.24, 1.28, pearl);
      if (i % 3) w.box(x - 0.21, 4.16, 3.16, 0.18, 0.19, 0.67, ink);
    }
    w.box(1.71, 4.7, 2.59, 5.43, 0.17, 1.79, navy, 0, 0, 0.62);
  } else if (load === 'blank') {
    w.course(1.52, 5.65, 0, 3.77, 0.23, 3.41, 0.28, navy);
    w.vent(1.55, 5.88, 0, 3.31, 2.92);
  } else {
    // A loose corner has caught against a roller halfway to the water.
    w.box(2.93, 4.19, 2.28, 2.43, 0.78, 0.72, navy);
    w.addCylinder(2.93, 4.1, 2.66, 0.29, 0.29, 2.38, 10, { ...silver, axis: 'x' });
    const paper = w.vertexCount;
    rib(
      w,
      2.87,
      0.11,
      [
        [2.93, 4.09, 0.86],
        [2.97, 3.31, 0.79],
        [3.19, 1.84, 0.83],
        [3.1, 0.49, 0.76],
        [3.68, 0.2, 0.94],
      ],
      pearl
    );
    w.markSpinRange(paper, SPIN_PART.PENDULUM, 2.93, 4.09);
    const balcony = w.vertexCount;
    for (const x of [-3.93, 0.16]) {
      w.beam([x, 5.14, 2.11], [x, 3.49, 3.52], 0.13, brass);
      w.box(x, 3.94, 3.46, 0.12, 1.25, 0.12, brass);
    }
    w.box(-1.88, 3.43, 2.81, 4.37, 0.23, 1.72, pearl);
    w.box(-1.88, 4.43, 3.48, 4.38, 0.14, 0.21, brass);
    w.box(-1.88, 4.01, 3.58, 3.9, 0.53, 0.61, bronze);
    for (let i = 0; i < 6; i++) {
      const x = 0.59 * i - 3.39;
      w.drum(x, 4.36, 3.59, 0.31, 0.37, leaf, 5, 0.24);
      w.drum(x, 4.64 + (i % 2) * 0.09, 3.58, 0.23, 0.29, i % 2 ? wax : amber, 6, 0.32);
    }
    w.markSpinRange(balcony, SPIN_PART.PENDULUM, -1.88, 5.17);
    w.addCylinder(1.57, 6.57, 0, 0.89, 0.89, 3.08, 12, { ...pearl, axis: 'x' });
    w.addCylinder(1.57, 6.57, 0, 0.27, 0.27, 3.49, 8, { ...bronze, axis: 'x' });
  }
}

function coldBox(w: Workshop) {
  w.box(-0.53, 0.37, 0, 1.59, 0.77, 1.26, glass);
  w.box(-0.53, 0.81, 0, 1.68, 0.18, 1.34, silver);
  w.plate(-0.53, 0.4, 0.64, 0.69, 0.29, pearl);
  for (let i = 0; i < 2; i++) {
    w.drum(0.88, 0.17 + i * 0.35, 0, 0.57, 0.34, wax, 9);
    w.drum(0.88, 0.19 + i * 0.35, 0, 0.59, 0.18, pearl, 9);
  }
  for (const s of sides) decal(w, 0.88 + s * 0.11, 0.71, 0, 0.1, 0.41, navy, -s * 0.72);
}

// 05. The five arms of Pentad's switch floor have one string of lamps per
// service. From the top of the roof the blue and amber stairs diverge.
function pentad(w: Workshop) {
  lathe(
    w,
    0,
    0,
    5,
    [
      [-0.13, 5.74],
      [0.37, 5.64, navy],
      [0.53, 5.32, brass],
      [0.64, 5.09, pearl],
    ],
    true,
    quarter
  );
  lathe(w, 0, 0, 10, [
    [0.57, 1.83],
    [4.91, 1.17, navy],
    [5.75, 3.27, bronze],
    [6.34, 3.66, pearl],
    [8.15, 3.64, glass],
    [8.41, 4.06, brass],
    [8.64, 3.85, navy],
    [9.16, 1.91, pearl],
  ]);
  for (let i = 0; i < 5; i++) {
    const a = (i * turn) / 5;
    const m = new Workshop();
    const line = i === 4 ? blue : i === 1 ? amber : i === 0 ? jade : silver;
    rib(
      m,
      0,
      1.11,
      [
        [4.62, 0.31, 0.59],
        [3.99, 3.26, 0.39],
        [2.44, 4.77, 0.29, -0.29],
        [0.83, 5.26, 0.1, -0.32],
      ],
      navy,
      line
    );
    m.box(3.24, 5.81, 0, 4.01, 0.33, 1.82, line);
    m.box(3.44, 6.09, 0, 3.78, 0.3, 1.46, navy);
    m.box(3.45, 7.23, 0, 0.17, 2.37, 0.19, pearl);
    for (let j = 0; j < 5; j++)
      m.box(5.05, 6.53 + j * 0.42, 0, 0.18, 0.28, 1.03, i === 0 ? steel : j === i ? chase : glow);
    m.box(4.89, 7.44, 0, 0.23, 2.89, 1.51, navy);
    m.box(4.01, 8.68, 0, 2.46, 0.19, 1.88, line);
    m.box(3.31, 8.82, 0, 3.96, 0.11, 0.22, line);
    w.merge(m, 0, 0, 0, 0, a - quarter);
  }
  w.drum(0, 9.53, 0, 0.54, 0.89, bronze);
  const pointer = w.vertexCount;
  for (const s of sides) {
    w.box(s * 1.24, 10.04, 0, 2.51, 0.44, 0.54, s < 0 ? blue : amber);
    w.box(s * 2.38, 10.05, 0, 0.89, 0.54, 0.91, glow, turn / 8);
  }
  w.markSpinRange(pointer, SPIN_PART.CRANE_Y, 0, 0);
  w.drum(0, 10.34, 0, 0.18, 0.89, brass, 5, 0.67);
}

function berth(w: Workshop, stripe: MaterialDef) {
  w.foot(6.41, 4.17);
  for (const s of sides) {
    const x = s * 2.26;
    w.course(x, 0.17, 0, 1.21, 3.08, 2.52, 0.29, navy);
    w.plate(x, 1.73, 1.28, 0.52, 2.3, stripe);
    w.box(x, 2.58, 1.31, 0.71, 0.23, 0.15, glow);
    w.box(s * 0.64, 0.26, 0, 0.22, 0.17, 3.61, stripe);
    w.beam([x, 3.04, 0], [s * 0.61, 4.1, 0], 0.29, bronze);
  }
  shell(
    w,
    0,
    0,
    0.48,
    [
      [3.31, 6.79, 3.9],
      [3.57, 6.68, 3.89, brass],
      [4.11, 6.38, 3.72, stripe],
      [4.29, 6.21, 3.58, pearl],
    ],
    navy
  );
  w.box(0, 4.38, 0, 5.65, 0.19, 1.46, stripe);
  w.plate(0, 3.82, 1.94, 3.59, 0.27, navy);
  for (let i = -2; i <= 2; i++) w.plate(0.67 * i, 3.82, 1.96, 0.49, 0.13, chase);
  const swatch = w.vertexCount;
  w.box(1.92, 3.35, 2.06, 0.84, 0.95, 0.06, stripe === blue ? pearl : wax, 0, -0.15);
  w.markSpinRange(swatch, SPIN_PART.PENDULUM, 1.92, 3.84);
}

function cases(w: Workshop) {
  for (const [x, h, trim] of [
    [-0.74, 0.42, rose],
    [0.08, 0.57, glass],
    [0.83, 0.31, brass],
  ] as const) {
    w.box(x, h, 0, 0.69, h * 2, 0.75, trim);
    w.box(x, h + 0.03, 0, 0.12, h * 2 + 0.03, 0.78, navy);
    w.box(x, 2 * h + 0.1, 0, 0.41, 0.14, 0.11, bronze);
    w.plate(x + 0.19, h + 0.11, 0.39, 0.17, 0.23, pearl);
  }
}

function benches(w: Workshop) {
  for (let i = 0; i < 4; i++) {
    const y = 0.19 + i * 0.31;
    w.box(0, y, 0, 3.32, 0.18, 0.87, i % 2 ? jade : cedar);
    for (const s of sides) w.box(1.09 * s, y - 0.1, 0, 0.14, 0.14, 1.16, brass);
    disk(w, -0.94, y, 0.49, 0.1, 0.17, navy, 5);
  }
}

// 06. The weather bureau turns a hinged silver mirror over its copper
// darkroom. The three square foundations use the same survey monuments.
function weatherMirror(w: Workshop) {
  shell(w, 0, 0, 0.81, [
    [-0.18, 9.61, 7.4],
    [0.49, 9.44, 7.12, bronze],
    [0.77, 9.02, 6.89, pearl],
    [3.42, 8.83, 6.76, navy],
    [3.82, 9.54, 7.32, brass],
    [4.11, 8.5, 6.41, silver],
  ]);
  w.plate(-1.32, 2.08, 3.46, 3.25, 2.52, glass);
  w.plate(-1.32, 2.08, 3.49, 0.14, 2.52, rose);
  w.box(-1.32, 3.26, 3.98, 4.25, 0.21, 1.43, bronze);
  for (let i = 0; i < 3; i++) {
    w.plate(1.17 + i * 0.95, 2.31, 3.46, 0.65, 1.41, i ? glass : rose);
    w.plate(1.17 + i * 0.95, 2.88, 3.48, 0.65, 0.12, glow);
  }
  w.mast(3.19, 4.11, -1.94, 3.76, chase);
  w.vent(-2.97, 4.11, 1.81, 1.44, 2.16);
  lathe(w, 0, 0, 10, [
    [4.11, 2.27],
    [4.48, 2.28, navy],
    [4.86, 1.52, brass],
    [5.24, 1.42, glass],
    [5.37, 1.54, sweep],
  ]);
  const stage = w.vertexCount;
  for (const s of sides) {
    w.beam([s * 0.71, 5.27, 0], [s * 2.67, 7.33, 0], 0.33, bronze);
    w.beam([s * 2.67, 7.33, 0], [s * 2.97, 9.21, 0], 0.29, brass);
  }
  w.addCylinder(0, 9.23, 0, 0.37, 0.37, 6.41, 8, { ...bronze, axis: 'x' });
  const mirror = new Workshop();
  hoop(mirror, 3.25, 0.22, 0.43, brass, quarter, 0, 20);
  disk(mirror, 0, 0, 0, 3.12, 0.27, navy, 20);
  for (let j = -3; j <= 3; j++) {
    const y = 0.79 * j,
      span = 2 * Math.sqrt(9 - (Math.abs(y) + 0.36) ** 2);
    mirror.plate(0, y, 0.15, span, 0.69, j === 2 ? sweep : j % 2 ? silver : pearl);
    mirror.box(0, y, -0.16, span, 0.13, 0.11, glass);
  }
  mirror.box(0, 0, 0.17, 0.12, 5.91, 0.14, brass);
  w.merge(mirror, 0, 9.23, 0.57, -0.61);
  w.markSpinRange(stage, SPIN_PART.CRANE_Y, 0, 0);
}

function surveyPins(w: Workshop) {
  for (const s of sides) {
    for (const t of sides) {
      const x = 2.78 * s,
        z = 2.78 * t;
      w.drum(x, 0.44, z, 0.19, 1.1, navy, 5, 0.36);
      w.drum(x, 1.14, z, 0.19, 0.31, wax, 5);
      w.drum(x, 1.49, z, 0.06, 0.41, glow, 5, 0.22);
      w.box(x, 0.091, t * 1.98, 0.54, 0.19, 1.79, bronze);
      w.box(s * 1.98, 0.091, z, 1.79, 0.19, 0.54, bronze);
    }
    w.box(0, 0.89, 2.78 * s, 5.59, 0.042, 0.043, pearl);
    w.box(2.78 * s, 0.89, 0, 0.043, 0.042, 5.59, pearl);
  }
  for (const a of [-turn / 8, turn / 8]) decal(w, 0, 0.082, 0, 0.23, 3.49, pearl, a);
}

function calendar(w: Workshop) {
  for (const s of sides) w.box(s * 1.4, 1, 0, 0.14, 2.27, 0.2, bronze);
  w.box(0, 2.09, 0, 3.28, 0.14, 0.23, navy);
  for (let i = -2; i <= 2; i++) {
    const x = 0.55 * i,
      y = 1.05 + Math.abs(i) * 0.17;
    const cup = w.vertexCount;
    w.box(x, (2.08 + y) / 2, 0, 0.048, 2.08 - y, 0.05, brass);
    w.drum(x, y, 0, 0.15, 0.43, i === 0 ? bronze : silver, 6, 0.24);
    w.markSpinRange(cup, SPIN_PART.PENDULUM, x, 2.09);
  }
}

// 07. The steps are the hour marks. The tall pierced gnomon casts a
// triangular shadow over the market stalls without covering the dial.
function dial(w: Workshop) {
  lathe(w, 0, 0, 24, [
    [-0.15, 7.9],
    [0.39, 7.85, navy],
    [0.43, 7.19, bronze],
    [0.81, 7.17, pearl],
    [0.86, 6.47, brass],
    [1.22, 6.46, silver],
    [1.3, 5.73, brass],
    [1.71, 5.71, pearl],
  ]);
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12;
    const mark = new Workshop();
    mark.box(0, 1.77, 4.38, i % 3 ? 0.19 : 0.41, 0.12, 2.45, i % 3 ? bronze : navy);
    mark.box(0, 1.79, 2.81, 0.41, 0.15, 0.41, brass, turn / 8);
    for (let j = 0; j < 3; j++) mark.box(0, 1.27 - j * 0.414, 6.04 + j * 0.69, 2.47, 0.09, 0.55, i % 3 ? silver : jade);
    w.merge(mark, 0, 0, 0, 0, a);
  }
  w.drum(0, 1.95, 0, 1.86, 0.49, navy, 12, 2.43);
  w.drum(0, 2.28, 0, 1.72, 0.22, brass, 12);
  for (const s of sides) {
    rib(
      w,
      s * 0.51,
      0.24,
      [
        [-1.57, 2.38, 0.63],
        [-0.86, 6.47, 0.38],
        [0.16, 10.54, 0.21],
        [0.91, 12.36, 0.045],
      ],
      bronze,
      brass
    );
    w.beam([0.82, 11.84, s * 0.51], [4.74, 1.75, s * 0.51], 0.32, navy);
    w.beam([-0.68, 6.43, s * 0.51], [2.83, 6.43, s * 0.51], 0.16, brass);
    w.beam([-0.22, 8.72, s * 0.51], [1.96, 8.72, s * 0.51], 0.12, brass);
  }
  const bell = w.vertexCount;
  w.box(1.06, 5.37, 0, 0.09, 2.31, 0.12, bronze);
  w.drum(1.06, 4.09, 0, 0.21, 0.6, brass, 7, 0.54);
  w.drum(1.06, 3.31, 0, 0.51, 1.02, glow, 7, 0.15);
  w.markSpinRange(bell, SPIN_PART.PENDULUM, 1.06, 6.43);
  disk(w, 0.66, 11.35, 0, 0.56, 1.33, brass);
  disk(w, 0.66, 11.35, 0.71, 0.34, 0.15, glow);
}

// The six folded birds ride inside an open brass cage driven by the belt at
// the back. Coloured tips make the biased pockets visible at command height.
function ballot(w: Workshop) {
  w.foot(6.81, 4.82);
  for (const s of sides) {
    w.beam([s * 2.12, 0.16, -1.51], [0, 3.54, -1.54], 0.31, bronze);
    w.beam([s * 2.56, 0.16, 1.61], [0, 3.54, 1.62], 0.26, brass);
    w.box(s * 2.45, 0.64, 0, 0.34, 1.14, 3.73, navy);
  }
  disk(w, 0, 3.54, 0, 2.72, 1.23, glass, 18);
  disk(w, 0, 3.54, 0, 0.41, 3.81, brass);
  const cage = w.vertexCount;
  const frame = new Workshop();
  hoop(frame, 2.91, 0.28, 0.49, brass, quarter, 0, 18);
  w.merge(frame, 0, 3.54, 1.11);
  for (let i = 0; i < 6; i++) {
    const bird = new Workshop();
    bird.box(0, 1.48, 1, 0.4, 2.41, 0.12, navy);
    bird.box(0.35, 1.77, 1.12, 0.78, 0.36, 0.18, bronze, 0, 0.48);
    for (const s of sides) bird.box(0.17 + s * 0.22, 2.01, 1.14, 0.64, 0.34, 0.11, pearl, 0, 0.72 * s);
    bird.box(0.84, 1.98, 1.19, 0.23, 0.22, 0.19, i < 3 ? chase : cyan, 0, turn / 8);
    w.merge(bird, 0, 3.54, 0, 0, 0, (i * turn) / 6);
  }
  w.markSpinRange(cage, SPIN_PART.TURBINE_Z, 0, 3.54);
  w.box(0, 0.79, 1.62, 1.25, 1.01, 0.17, pearl, 0, 0.14);
  for (const s of sides) w.beam([s * 0.94, 3.42, -1.77], [2.39 + s * 0.41, 0.89, -1.77], 0.11, navy);
  disk(w, 2.39, 0.89, -1.78, 0.52, 0.41, brass);
}

function bulbs(w: Workshop) {
  for (const s of sides) w.box(1.37 * s, 0.81, 0, 0.12, 1.71, 0.12, bronze);
  w.box(0, 1.61, 0, 3.12, 0.12, 0.19, brass);
  for (let i = -2; i <= 2; i++) w.drum(i * 0.54, 1.32, 0, 0.21, 0.48, i === 2 ? glass : chase, 5, 0.09);
}

// 08. Twin overhead cable drums lift a glass cot over its return rails.
// Keep a full metre of slack between the sling and the dolly below.
function cradle(w: Workshop) {
  w.foot(11.51, 7.13);
  for (const s of sides) {
    const x = 4.61 * s;
    for (const t of sides) {
      w.beam([x, 0.17, t * 2.71], [x, 8.49, t * 0.36], 0.52, navy);
      w.beam([x + s * 0.33, 1.24, t * 2.41], [x + s * 0.33, 7.93, t * 0.48], 0.13, brass);
    }
    w.course(x, 0.17, 0, 1.69, 1.66, 6.19, 0.47, pearl);
    w.box(x, 8.88, 0, 1.61, 1.12, 2.61, brass);
    w.box(0, 0.33, s * 1.23, 8.43, 0.27, 0.33, silver);
    w.box(0, 0.48, s * 1.23, 7.53, 0.06, 0.12, chase);
    disk(w, x, 8.88, 1.34, 0.42, 0.19, navy);
    w.mast(x, 9.42, 0, 2.03, beacon);
  }
  w.box(0, 9.22, 0, 9.16, 0.57, 1.84, navy);
  w.box(0, 9.54, 0, 8.01, 0.19, 1.91, pearl);
  w.plate(0, 9.22, 0.93, 6.95, 0.21, sweep);
  for (const s of sides) {
    const x = s * 2.08;
    disk(w, x, 8.69, 0, 0.91, 2.19, bronze);
    const reel = w.vertexCount;
    for (let i = 0; i < 3; i++) w.box(x, 8.69, 1.15, 1.64, 0.17, 0.16, brass, 0, (turn * i) / 6);
    w.markSpinRange(reel, SPIN_PART.TURBINE_Z, x, 8.69);
    for (const t of sides) w.beam([x, 8.69, t * 0.87], [x, 4.33, t * 1.71], 0.12, navy);
  }
  const load = w.vertexCount;
  shell(
    w,
    0,
    0,
    0.87,
    [
      [1.93, 5.16, 2.03],
      [2.76, 7.17, 3.61, navy],
      [3.33, 7.09, 3.62, pearl],
      [3.57, 7.24, 3.89, brass],
      [4.61, 6.52, 3.42, jade],
      [5.66, 5.23, 2.33, glass],
      [5.92, 3.89, 1.79, cyan],
    ],
    bronze
  );
  for (const s of sides) {
    w.box(s * 2.08, 3.66, 0, 0.29, 2.54, 3.87, pearl);
    w.box(s * 2.08, 5, 0, 0.36, 0.24, 3.65, brass);
  }
  for (let j = 0; j < 4; j++) disk(w, (j - 1.5) * 0.94, 4.11, 1.81, 0.33, 0.19, pilot, 8);
  w.markSpinRange(load, SPIN_PART.BOB_Y, 0, 0);
}

function portrait(w: Workshop) {
  w.foot(6.47, 5.31);
  w.course(0, 0.17, -1.32, 5.69, 4.33, 2.41, 0.39, rose);
  w.course(0, 4.5, -0.61, 6.37, 0.37, 3.8, 0.48, brass);
  w.plate(0, 2.37, -0.09, 5.11, 3.59, navy);
  w.box(-0.91, 1.41, 0.49, 0.29, 2.54, 0.31, bronze);
  for (const s of sides) w.beam([-0.91, 1.44, 0.51], [-0.91 + s * 0.94, 0.17, 1.78], 0.17, brass);
  for (let i = 0; i < 5; i++)
    w.box(-0.91, 2.79, 0.11 + i * 0.36, 2.39 - i * 0.14, 2.26 - i * 0.14, 0.41, i % 2 ? navy : ink);
  disk(w, -0.91, 2.79, 1.71, 0.97, 0.42, brass);
  disk(w, -0.91, 2.79, 1.95, 0.79, 0.14, glass);
  const shutter = w.vertexCount;
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    w.box(-0.91 + 0.57 * Math.cos(a), 2.79 + 0.57 * Math.sin(a), 2.04, 0.67, 0.32, 0.08, silver, 0, a + 1.13);
  }
  w.markSpinRange(shutter, SPIN_PART.TURBINE_Z, -0.91, 2.79);
  disk(w, -0.91, 2.79, 2.09, 0.34, 0.09, sweep);
  for (let i = 0; i < 3; i++) {
    const y = 1.27 + i * 1.07;
    w.box(1.73, y, 0.19, 1.11, 1.03, 0.09, pearl);
    w.plate(1.73, y, 0.25, 0.87, 0.89, glass);
    disk(w, 1.72, y, 0.28, 0.36, 0.09, brass, 8);
    w.plate(1.72 + (i % 2 ? -0.19 : 0.19), y, 0.35, 0.39, 0.79, navy);
  }
}

function towHook(w: Workshop) {
  w.box(0, 0.21, 0, 2.43, 0.42, 1.31, navy);
  w.addCylinder(0, 0.68, 0, 0.56, 0.56, 1.54, 8, { ...bronze, axis: 'x' });
  for (const s of sides) w.addCylinder(s * 0.8, 0.68, 0, 0.67, 0.67, 0.23, 8, { ...brass, axis: 'x' });
  w.box(0, 0.71, 0.64, 0.26, 0.19, 0.61, pearl);
  w.box(0.16, 0.74, 0.94, 0.43, 0.24, 0.19, amber);
}

function waitingRow(w: Workshop) {
  for (const s of sides) w.box(s * 1.09, 0.34, 0, 0.14, 0.77, 0.79, bronze);
  w.box(0, 0.62, 0, 3.17, 0.18, 0.67, navy);
  for (let i = 0; i < 4; i++) {
    const x = 0.81 * (i - 1.5);
    w.box(x, 0.78, 0, 0.74, 0.19, 0.79, glass);
    w.box(x, 1.19, -0.39, 0.73, 0.96, 0.17, jade, 0, 0, -0.16);
    w.plate(x, 1.44, -0.3, 0.46, 0.18, pearl);
  }
}

// 09. A canopy on the edge of the pier, each glass pane resting between
// two brass ribs. Eleven separate highlights travel along the crescent.
function shelter(w: Workshop) {
  w.foot(15.84, 8.1);
  for (const s of sides) {
    for (const z of [-2.48, 2.48]) {
      rib(
        w,
        z,
        0.64,
        [
          [s * 6.94, 0.16, 0.52],
          [s * 6.94, 3.84, 0.39],
          [s * 6.47, 5.53, 0.38],
          [s * 5.86, 6.01, 0.26, -s * 0.19],
        ],
        navy,
        pearl
      );
      w.box(s * 6.94, 2.18, z, 0.87, 0.41, 0.76, brass);
    }
    w.box(s * 6.89, 5.08, 0, 0.47, 0.41, 6.26, bronze);
    w.box(s * 4.52, 0.86, -2.36, 3.71, 1.39, 1.62, glass);
    w.box(s * 4.52, 1.6, -2.36, 3.89, 0.21, 1.84, brass);
    w.plate(s * 4.52, 0.96, -1.54, 2.92, 0.25, sweep);
  }
  for (let j = -5; j <= 5; j++) {
    const a = j * 0.179,
      r = 8.93,
      x = r * Math.sin(a),
      y = r * Math.cos(a) - 1.09;
    w.box(x, y, 0, 1.52, 0.28, 6.87, j % 2 ? brass : bronze, 0, -a);
    w.box(x + 0.16 * Math.sin(a), y + 0.16 * Math.cos(a), 0, 1.29, 0.12, 6.69, j % 2 ? glow : wax, 0, -a);
    for (const s of sides) w.box(x, y, s * 3.46, 1.45, 0.34, 0.19, chase, 0, -a);
    const edge = a - 0.0895;
    w.box(r * Math.sin(edge), r * Math.cos(edge) - 1.09, 0, 0.12, 0.49, 7.13, pearl, 0, -edge);
  }
  for (const s of sides) {
    w.box(s * 7.45, 3.88, 0, 0.21, 3.17, 0.26, bronze);
    const fan = w.vertexCount;
    for (let i = 0; i < 4; i++) w.box(s * 7.45, 4.29, 0.42, 1.44, 0.19, 0.15, brass, 0, (i * turn) / 8);
    w.markSpinRange(fan, SPIN_PART.TURBINE_Z, s * 7.45, 4.29);
    disk(w, s * 7.45, 4.29, 0.53, 0.24, 0.11, sweep, 8);
  }
}

function phials(w: Workshop) {
  w.box(0, 0.42, 0, 2.11, 0.93, 1.22, cedar);
  for (const s of sides) w.box(s * 0.78, 0.47, 0, 0.11, 0.93, 1.27, brass);
  for (const s of [-1, 0, 1]) {
    const x = s * 0.57;
    w.drum(x, 1.23, 0, 0.17, 0.67, s < 0 ? rose : s === 0 ? cyan : jade, 6, 0.24);
    w.drum(x, 1.66, 0, 0.12, 0.24, brass, 5, 0.09);
  }
}

// Anchored in pairs so neither set of chairs washes into the corridor.
function banquet(w: Workshop) {
  w.box(0, 0.14, 0, 4.39, 0.3, 0.29, bronze);
  for (const s of sides) {
    const x = s * 1.59;
    w.drum(x, 0.64, 0, 0.23, 1.33, navy, 6, 0.51);
    w.drum(x, 1.29, 0, 1.26, 0.17, brass, 12);
    w.drum(x, 1.41, 0, 1.17, 0.09, pearl, 12);
    w.drum(x, 1.8, 0, 0.11, 0.77, glass, 6, 0.19);
    w.drum(x, 2.24, 0, 0.19, 0.28, glow, 6, 0.36);
    for (const t of sides) {
      w.drum(x, 1.48, t * 0.72, 0.29, 0.07, jade, 8);
      w.drum(x, 0.38, t * 1.74, 0.21, 0.86, bronze, 6, 0.34);
      w.box(x, 0.81, t * 1.74, 0.93, 0.2, 0.86, rose);
      w.box(x, 1.18, t * 2.14, 0.93, 0.81, 0.14, navy);
    }
  }
  decal(w, 0.91, 1.48, 0.06, 0.49, 0.77, navy, 0.22);
  for (let i = -1; i <= 1; i++) decal(w, 0.91, 1.49, 0.06 + i * 0.15, 0.32, 0.046, pearl, 0.22);
}

function floatLight(w: Workshop) {
  w.drum(0, 0.19, 0, 0.49, 0.51, amber, 6, 0.74);
  w.drum(0, 0.59, 0, 0.13, 0.32, pearl, 5, 0.42);
  w.drum(0, 0.94, 0, 0.12, 0.45, chase, 5);
  w.markSpinRange(0, SPIN_PART.BOB_Y, 0, 0);
}

// Route marks face +Z. Each layer sits slightly above the previous one.
// Reserve the saturated colours for the moving water and the two berths.
function wake(w: Workshop) {
  for (const s of sides)
    for (let i = 0; i < 4; i++) {
      const x = s * (1.56 - i * 0.31),
        z = i * 1.19 - 2;
      decal(w, x, 0.077, z, 0.22, 1.09, i === 3 ? pearl : cyan, -0.28 * s);
      if (i < 3) decal(w, x + 0.38 * s, 0.071, z - 0.56, 0.11, 0.46, pearl, -0.41 * s);
    }
}

function chalkGarden(w: Workshop) {
  for (let i = 0; i < 10; i++) {
    const a = (turn * i) / 10;
    decal(w, 1.62 * Math.sin(a), 0.074, 1.62 * Math.cos(a), 0.91, 0.123, pearl, a);
    if (i % 2 === 0) decal(w, 0.79 * Math.sin(a), 0.081, 0.79 * Math.cos(a), 0.31, 0.91, brass, a);
  }
}

function apron(w: Workshop) {
  for (const s of sides) {
    decal(w, 1.81 * s, 0.069, 0, 0.11, 5.37, pearl);
    for (let i = -2; i <= 2; i++) decal(w, 1.11 * s, 0.074, 1.09 * i, 0.87, 0.28, i === 2 ? sweep : wax, -0.42 * s);
  }
}

function deed(w: Workshop) {
  for (let j = 0; j < 3; j++) {
    const x = j === 1 ? 0.29 : 0,
      z = (j - 1) * 2.21;
    decal(w, x, 0.074 + j * 0.009, z, 1.3, 2.29, pearl, j === 1 ? 0 : j === 0 ? 0.21 : -0.21);
    for (let i = -1; i <= 1; i++) decal(w, x, 0.11, z + i * 0.34, 0.72, 0.086, bronze);
    decal(w, x + 0.17, 0.12, z + 0.72, 0.29, 0.29, rose, turn / 8);
  }
}

function queue(w: Workshop, stripe: MaterialDef) {
  for (const s of sides) {
    decal(w, s * 1.47, 0.064, 0, 0.21, 6.1, stripe);
    for (let i = -1; i <= 1; i++) {
      decal(w, s * 0.49, 0.077, i * 1.79, 1.09, 0.29, stripe, 0.48 * s);
      decal(w, s * 1.49, 0.086, i * 1.79, 0.51, 0.19, pearl);
    }
  }
}

function contact(w: Workshop) {
  decal(w, 0, 0.07, 0, 2.11, 5.23, navy);
  for (let i = -1; i <= 1; i++) {
    decal(w, 0, 0.082, 1.62 * i, 1.29, 1.44, i === 0 ? glass : silver);
    for (const s of sides) decal(w, s * 0.91, 0.084, i * 1.62, 0.16, 0.57, pearl);
  }
}

function soilTrace(w: Workshop) {
  for (let i = 0; i < 7; i++) {
    const x = 0.27 * Math.sin(i * 1.63),
      z = (i - 3) * 0.84;
    decal(w, x, 0.07 + 0.005 * i, z, 0.71 + (i % 3) * 0.18, 0.93, earth, Math.cos(i) * 0.37);
    decal(w, x + (i % 2 ? 0.76 : -0.67), 0.108, z + 0.22, 0.29, 0.23, i % 3 ? bronze : jade, i * 0.41);
  }
}

function towLine(w: Workshop) {
  for (const s of sides) {
    decal(w, 1.12 * s, 0.067, 0, 0.17, 6.17, navy);
    decal(w, 1.12 * s, 0.081, 0, 0.07, 6.17, silver);
    for (let i = -2; i <= 2; i++)
      decal(w, 1.36 * s, 0.095, i * 1.24, i === 0 ? 1.44 : 0.81, 0.13, i === 0 ? amber : pearl);
  }
}

function fish(w: Workshop) {
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.71,
      z = 1.2 - Math.abs(i) * 0.87;
    decal(w, x, 0.088, z, 0.32, 0.77, i ? cyan : brass, turn / 8);
    decal(w, x - 0.24, 0.09, z - 0.43, 0.32, 0.19, pearl, -0.19);
    decal(w, x + 0.19, 0.102, z + 0.17, 0.11, 0.09, navy);
  }
}

export const aureliaChapterWorks: Record<string, (w: Workshop) => void> = {
  gateClock,
  lectern: (w) => rostrum(w, false),
  hat,
  pilotBoat,
  wake,
  sunwell,
  seedCart,
  seedTray,
  chalkGarden,
  reserve,
  liner: (w) => liner(w, false),
  reefer: (w) => liner(w, true),
  whiteClutch,
  apron,
  deedPress: (w) => deedTrailer(w, 'press'),
  pianoVan: (w) => deedTrailer(w, 'piano'),
  blankVan: (w) => deedTrailer(w, 'blank'),
  coldBox,
  deed,
  pentad,
  blueGate: (w) => berth(w, blue),
  amberGate: (w) => berth(w, amber),
  cases,
  benches,
  blueQueue: (w) => queue(w, blue),
  amberQueue: (w) => queue(w, amber),
  weatherMirror,
  surveyPins,
  calendar,
  contact,
  dial,
  ballot,
  bulbs,
  soilTrace,
  cradle,
  portrait,
  waitingRow,
  towHook,
  towLine,
  shelter,
  birdHouse: (w) => rostrum(w, true),
  phials,
  banquet,
  floatLight,
  fish,
};
