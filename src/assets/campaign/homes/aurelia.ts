import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { decal, hoop, lathe, radial, rib, shell, sides, turn } from '../../buildings/aurelia/architecture.js';
import { Workshop, amber, brass, glass, ink, light, steel, type Paint } from '../../environment/workshop.js';
import type { MaterialDef } from '../../models.js';
import { hexToRgb } from '../../palette.js';

// The company uses the same pierced gold fittings on lift cars, awnings and luggage.
const enamel = (hex: string, emissive = 0, blinkMode = 0): MaterialDef => ({
  color: hexToRgb(hex),
  specHatch: 0.48,
  factionMask: 0,
  emissive,
  blinkMode,
});
const ivory = enamel('#f1ede0'),
  silver = enamel('#afc7d6'),
  navy = enamel('#152b49'),
  gold = enamel('#f7c562', 0.09),
  bronze = enamel('#ac6e2e'),
  blue = enamel('#236986', 0.07),
  pane = enamel('#123e57', 0.06),
  cyan = enamel('#56e4ff', 0.93),
  wine = enamel('#ac233f'),
  jade = enamel('#0e916d'),
  sun = enamel('#ffd754', 0.94),
  signal = enamel('#75ebff', 0.94, BLINK_MODE.PIPELINE_PULSE),
  chase = enamel('#ffb849', 0.9, BLINK_MODE.SEQUENTIAL_STROBE);
const quarter = turn / 4;

function pendant(w: Workshop, x: number, y: number, z: number, drop: number, bulb: Paint) {
  const start = w.vertexCount;
  w.box(x, y - drop / 2, z, 0.065, drop, 0.065, bronze);
  w.drum(x, y - drop, z, 0.2, 0.25, gold, 6, 0.46);
  w.drum(x, y - drop - 0.46, z, 0.41, 0.72, bulb, 6, 0.12);
  w.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
}

// Twin express lift shafts. The skybridge carries a suspended model of the
// station with a revolving ring, a floating heart and occupied squares on its rim.
function palace(w: Workshop) {
  for (const s of sides) {
    const x = 5.9 * s;
    shell(w, x, 0, 0.8, [
      [-0.17, 5, 8.4],
      [0.46, 4.94, 8.2, navy],
      [1, 4.6, 7.6, gold],
      [2.1, 4.05, 6.2, ivory],
      [12.1, 4.05, 6.2, pane],
      [12.5, 4.42, 7, gold],
      [14.7, 3.52, 5.75, ivory, 0.26 * s],
      [16.1, 2.98, 4.9, navy, 0.47 * s],
      [16.38, 3.14, 5.24, gold, 0.47 * s],
      [18.8, 1.6, 2.6, ivory, 0.78 * s],
    ]);
    // A hooked gold crown and a strip of sky between it and the glazed cap.
    w.mast(x + s * 0.78, 18.8, 0, 2.25, amber);
    rib(
      w,
      0,
      1.08,
      [
        [s * 4, 15.29, 0, 0.34],
        [s * 5.38, 15.7, 0.29, -0.46],
        [s * 5.31, 18.62, 0.41],
        [s * 4.14, 20.69, 0.12],
      ],
      bronze,
      gold
    );
    w.beam([s * 5.31, 16.21, 0.56], [s * 5.28, 18.53, 0.56], 0.17, cyan);
    w.box(x, 15.29, 2.72, 0.96, 0.96, 0.37, gold, 0, quarter / 2);
    w.box(x, 15.29, 2.94, 0.53, 0.53, 0.14, cyan, 0, quarter / 2);
    for (let i = 0; i < 8; i++) {
      const y = 2.55 + i * 1.2;
      w.box(x, y, -3.11, 2.47, 0.23, 0.09, i % 3 ? blue : light);
      w.box(x + s * 2.03, y, 0, 0.1, 0.47, 4.5, i % 3 ? silver : gold);
      w.plate(x, y, 3.13, 2.5, 0.21, i % 3 ? blue : signal);
    }
    for (const side of sides) {
      const end = x + side * 1.43;
      w.box(end, 7.49, 3.11, 0.27, 11.52, 0.61, ivory);
      w.box(end, 7.46, 3.45, 0.12, 10.6, 0.1, gold);
    }
    const carY = s > 0 ? 3 : 7.72;
    const car = w.vertexCount;
    shell(
      w,
      x,
      3.65,
      0.4,
      [
        [carY, 1.4, 0.93],
        [carY + 0.52, 2.46, 1.96, gold],
        [carY + 1.87, 2.38, 1.89, blue],
        [carY + 2, 2.52, 2.04, signal],
        [carY + 2.62, 1.5, 1.24, ivory],
      ],
      navy
    );
    w.plate(x, carY + 1.25, 4.66, 0.1, 1.48, light);
    w.markSpinRange(car, SPIN_PART.BOB_Y, 0, 0);
    // The portal springs directly out of the lift foundations.
    for (const z of [-2.14, 2.14]) {
      rib(
        w,
        z,
        0.61,
        [
          [s * 3.72, 0.42, 0.46],
          [s * 3.24, 5.46, 0.41],
          [s * 2.61, 7.11, 0.37, -s * 0.21],
          [s * 1.39, 8.2, 0.19, -s * 0.43],
          [0, 8.46, 0, -s * 0.49],
        ],
        gold,
        ivory
      );
    }
  }
  shell(
    w,
    0,
    0,
    0.4,
    [
      [8.32, 8.41, 5.04],
      [8.69, 8.64, 5.44, bronze],
      [9.9, 8.39, 5.13, blue],
      [10.1, 8.6, 5.46, cyan],
      [10.51, 8.74, 5.8, ivory],
    ],
    navy
  );
  lathe(w, 0, 0, 12, [
    [-0.1, 3.47],
    [0.26, 3.36, navy],
    [0.34, 2.95, gold],
    [0.39, 2.71, blue],
  ]);
  for (let i = -4; i <= 4; i++) w.box(i * 0.83, 9.33, 2.65, 0.13, 1.31, 0.25, gold);
  for (const i of [-2, 0, 2]) pendant(w, i, 8.28, -0.45, 1.7 + Math.abs(i) * 0.58, light);
  lathe(w, 0, 0, 12, [
    [10.51, 2.61],
    [11.1, 1.97, navy],
    [11.29, 1.84, gold],
    [11.85, 0.61, signal],
  ]);
  const y = 15.36;
  hoop(w, 4.05, 0.4, 0.55, gold, quarter, 0, 24, y);
  const orbit = w.vertexCount;
  hoop(w, 3.28, 0.24, 0.28, cyan, 0.51, 0.33, 20, y);
  const station = new Workshop();
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    station.box(Math.sin(a) * 3.16, 0, Math.cos(a) * 3.16, 0.89, 0.69, 0.81, ivory, a);
    station.box(Math.sin(a) * 3.6, 0, Math.cos(a) * 3.6, 0.67, 0.29, 0.14, i % 2 ? navy : amber, a);
  }
  w.merge(station, 0, y, 0, 0.51, 0, 0.33);
  w.markSpinRange(orbit, SPIN_PART.RADAR_Y, 0, 0);
  const core = w.vertexCount;
  lathe(w, 0, 0, 8, [
    [y - 1.96, 0.1],
    [y - 0.12, 1.31, blue],
    [y + 0.16, 1.34, gold],
    [y + 1.94, 0.12, cyan],
  ]);
  w.markSpinRange(core, SPIN_PART.BOB_Y, 0, 0);
}

// Guest balconies double as the oxygen gauge. In the late audit only three
// upper windows show an occupied room. The gold fins shelter paired doors.
function suites(w: Workshop, audit: boolean) {
  w.course(0, -0.15, 0, 11.8, 0.69, 6.2, 0.77, navy);
  for (const s of sides) {
    const x = 2.46 * s;
    w.course(x, 0.53, 0, 4.87, 3.46, 4.77, 0.4, ivory);
    w.plate(x, 1.93, 2.41, 2.41, 2.8, navy);
    for (const j of sides) w.plate(x + j * 0.51, 1.84, 2.45, 0.94, 2.5, audit && s > 0 ? pane : gold);
    w.box(x, 3.25, 2.49, 1.18, 0.18, 0.24, audit && s > 0 ? ink : cyan);
    rib(
      w,
      0,
      4.6,
      [
        [s * 5.39, 0.42, 0.38],
        [s * 4.64, 3.77, 0.46],
        [s * 4.63, 8.8, 0.44],
        [s * 4.11, 11.08, 0.23],
      ],
      bronze,
      gold
    );
    w.box(s * 4.67, 6.29, 2.47, 0.21, 5.86, 0.39, signal);
  }
  shell(w, 0, 0, 0.78, [
    [3.35, 10.7, 6.7],
    [3.92, 11.4, 7.1, ivory],
    [9.91, 9.25, 5.93, navy],
    [10.48, 9, 5.72, ivory],
  ]);
  for (let i = 0; i < 3; i++) {
    const y = 4.03 + i * 1.95,
      z = 3.55 - i * 0.19;
    w.course(0, y, -0.04, 11.72 - i * 0.67, 0.26, 7.64 - i * 0.37, 0.96, i === 2 ? gold : silver);
    for (let j = -2; j <= 2; j++) {
      const x = j * 1.69;
      const lit = audit ? i === 2 && Math.abs(j) < 2 : (j + i) % 3 !== 0;
      w.box(x, y + 0.97, z, 1.51, 1.31, 0.31, lit ? blue : pane);
      w.plate(x, y + 1.33, z + 0.17, 1.14, 0.31, lit ? light : navy);
      w.plate(x, y + 0.56, z + 0.18, 1.36, 0.06, gold);
    }
  }
  w.drum(0, 10.91, -0.26, 2.37, 0.97, blue, 12, 3.42, 0.69);
  w.drum(0, 11.58, -0.26, 0.91, 0.41, gold, 12, 2.46, 0.69);
  const vane = w.vertexCount;
  for (const s of sides) {
    w.box(s * 1.03, 11.97, -0.26, 1.79, 0.15, 0.27, navy);
    w.box(s * 1.88, 11.98, -0.26, 0.21, 0.24, 1.21, signal);
  }
  w.drum(0, 12.03, -0.26, 0.14, 0.87, ivory, 6, 0.45);
  w.markSpinRange(vane, SPIN_PART.RADAR_Y, 0, -0.26);
  for (const s of sides) w.mast(3.33 * s, 10.48, 0, 1.5, light);
  pendant(w, 0, 3.36, 3.17, 1.04, audit ? signal : light);
}

function picture(w: Workshop, board: boolean) {
  // The optical board loses its right strip when June takes the inspection frame.
  shell(w, 0, 0, 0.78, [
    [-0.14, 11.8, 5.7],
    [0.44, 11.72, 5.59, navy],
    [1.1, 10.4, 4.67, ivory],
    [1.29, 10.8, 4.93, gold],
  ]);
  w.course(0, 1.29, -0.89, 10.6, 7.28, 2.53, 0.46, navy);
  w.plate(0, 5.03, 0.4, 9.45, 6.41, pane);
  for (let row = 0; row < 6; row++)
    for (let i = -5; i <= 5; i++) {
      const occupied = (i * 7 + row * 3) % 5 === 0;
      w.plate(i * 0.84, 2.44 + row * 0.99, 0.44, 0.69, 0.71, occupied ? light : (row + i) % 3 ? blue : navy);
      if (occupied) w.plate(i * 0.84, 2.37 + row * 0.99, 0.46, 0.31, 0.26, bronze);
    }
  for (const s of sides) {
    rib(
      w,
      0,
      3.72,
      [
        [s * 5.32, 1.21, 0.56],
        [s * 5.23, 7.72, 0.51],
        [s * 4.14, 9.26, 0.31, -s * 0.36],
        [s * 1.47, 9.53, 0, -s * 0.28],
      ],
      ivory,
      gold
    );
    w.box(s * 5.28, 4.83, 1.91, 0.21, 5.89, 0.09, signal);
  }
  if (board) {
    w.plate(3.59, 5.06, 0.51, 2.37, 6.67, ink);
    w.box(2.39, 5.06, 0.54, 0.12, 6.62, 0.11, chase);
    const start = w.vertexCount;
    w.box(-0.84, 4.59, 0.93, 2.26, 3.23, 0.41, bronze, 0, -0.13);
    w.box(-1.33, 4.52, 1.19, 1.28, 3.31, 0.12, gold, 0, -0.13);
    w.box(-0.87, 5.03, 1.3, 1.54, 0.22, 0.19, navy, 0, -0.13);
    w.box(-1.36, 5.06, 1.41, 0.45, 0.12, 0.08, cyan);
    w.markSpinRange(start, SPIN_PART.PENDULUM, -0.84, 3.04);
  } else {
    const lens = new Workshop();
    hoop(lens, 3.97, 0.19, 0.25, gold, quarter, 0, 24);
    for (const s of sides) {
      lens.box(3.84 * s, 0, 0, 0.55, 1.02, 0.36, ivory);
      lens.box(3.84 * s, 0, 0.22, 0.41, 0.61, 0.11, cyan);
    }
    const start = w.vertexCount;
    w.merge(lens, 0, 5.29, 1);
    w.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 5.29);
  }
}
function friedEgg(w: Workshop, x: number, y: number, z: number, r: number) {
  w.drum(x, y + r * 0.1, z, r, r * 0.2, ivory, 8, r * 0.77);
  w.drum(x - r * 0.1, y + r * 0.36, z, r * 0.29, r * 0.32, sun, 6, r * 0.44);
}

function revolving(w: Workshop) {
  lathe(w, 0, 0, 16, [
    [-0.19, 5.52],
    [0.38, 5.31, navy],
    [0.49, 5.06, gold],
    [0.53, 4.66, ivory],
    [0.56, 3.45, wine],
  ]);
  for (const s of sides) {
    w.drum(s * 4.13, 3.22, 0, 0.53, 5.51, blue, 8, 0.79);
    for (const y of [0.91, 4.99, 5.91]) w.drum(s * 4.13, y, 0, 0.79, 0.27, y === 4.99 ? light : gold);
    w.beam([s * 4.13, 4.62, 0], [s * 2.33, 6.3, 0], 0.54, ivory);
  }
  // The atrium has an open roof so the runaway fourth plate is always visible.
  hoop(w, 5.11, 1.31, 0.42, gold, 0, 0, 20, 6.17);
  hoop(w, 5.24, 1.52, 0.27, ivory, 0, 0, 20, 6.52);
  hoop(w, 3.72, 0.13, 0.28, signal, 0, 0, 20, 6.32);
  const blade = new Workshop();
  blade.box(0, 3.39, 1.69, 0.12, 4.94, 2.89, pane);
  blade.box(0, 3.4, 3.17, 0.24, 5.17, 0.19, gold);
  blade.box(0, 2.72, 1.62, 0.19, 0.15, 3.33, light);
  blade.box(0, 5.97, 1.93, 0.19, 0.16, 3.84, gold);
  blade.box(0, 0.83, 1.65, 0.22, 0.31, 3.16, bronze);
  const start = w.vertexCount;
  radial(w, blade, 4);
  w.drum(0, 3.52, 0, 0.34, 5.96, gold);
  w.drum(0, 6.59, 0, 0.17, 1.2, cyan, 6, 0.57);
  friedEgg(w, 1.62, 0.57, 1.62, 0.72);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// Folding arcade, with a scalloped shopfront and suspended gate lanterns.
function arcade(w: Workshop) {
  for (const s of sides) {
    for (const z of [-2.21, 2.21]) {
      const x = s * 5.05;
      w.course(x, -0.13, z, 1.77, 0.84, 1.86, 0.37, navy);
      rib(
        w,
        z,
        0.82,
        [
          [x, 0.7, 0.54],
          [x * 0.91, 3.72, 0.37],
          [x * 0.82, 4.72, 0.41, -s * 0.22],
          [x * 0.57, 5.44, 0.13, -s * 0.43],
          [0, 5.86, 0, -s * 0.39],
        ],
        ivory,
        gold
      );
      w.box(x * 0.94, 2.47, z + 0.45, 0.12, 2.8, 0.11, signal, 0, s * 0.15);
    }
    w.box(s * 4.62, 3.14, 0, 0.35, 0.59, 4.14, gold);
    pendant(w, s * 3.13, 5.31, 2.21, 1.16, light);
    w.planter(s * 5.08, 0, 0, 1.41, 1.12);
  }
  for (let i = -5; i <= 5; i++) {
    const x = i * 0.94,
      y = 6.25 - 0.075 * i * i;
    w.box(x, y, 0, 1.04, 0.22, 5.48, i % 2 ? ivory : blue, 0, -i * 0.15);
    const start = w.vertexCount;
    w.box(x, y - 0.32, 2.74, 0.82, 0.78, 0.14, i % 2 ? gold : navy, 0, -i * 0.15);
    w.box(x, y - 0.63, 2.83, 0.61, 0.12, 0.08, i % 2 ? light : chase, 0, -i * 0.15);
    w.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
  }
}

function showroom(w: Workshop) {
  // A staircase built of copies of the same department, each a car-length
  // further up the slope. A cut gem turns above every jewelry counter.
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 5.22,
      y = 0.34 + i * 2.67,
      z = -i * 1.11;
    shell(w, x, z, 0.56, [
      [-0.11, 5.13, 7.8],
      [y, 5.14, 7.8, navy],
      [y + 0.23, 5.2, 7.91, gold],
    ]);
    for (let floor = 0; floor < i; floor++) {
      w.plate(x, 1.69 + floor * 2.67, z + 3.92, 3.77, 1.94, blue);
      for (let j = -2; j <= 2; j++)
        w.plate(x + j * 0.67, 1.43 + floor * 2.67, z + 3.94, 0.4, 1.28, j === i ? signal : navy);
      w.plate(x, 0.46 + floor * 2.67, z + 3.93, 3.94, 0.16, gold);
    }
    w.course(x, y + 0.23, z - 1.47, 4.91, 4.55, 4.87, 0.56, blue);
    for (const s of sides) {
      w.box(x + 2.13 * s, y + 2.46, z + 2.18, 0.47, 4.66, 0.59, ivory);
      w.box(x + 2.13 * s, y + 2.46, z + 2.51, 0.22, 3.9, 0.11, signal);
      w.box(x + s * 1.37, y + 2.74, z + 0.99, 0.26, 3.79, 0.21, bronze);
      w.plate(x + s * 0.71, y + 2.87, z + 0.99, 0.98, 2.91, pane);
      w.box(x + s * 1.34, y + 1.4, z + 2.7, 0.31, 0.38, 0.23, light);
    }
    w.course(x, y + 0.21, z + 2.43, 3.41, 0.85, 1.61, 0.39, ivory);
    w.course(x, y + 1.06, z + 2.43, 3.39, 0.18, 1.62, 0.41, bronze);
    const start = w.vertexCount;
    lathe(w, x, z + 2.51, 5, [
      [y + 1.42, 0.071],
      [y + 2.65, 0.87, i === 1 ? blue : jade],
      [y + 3.01, 0.61, i === 1 ? cyan : signal],
    ]);
    w.markSpinRange(start, SPIN_PART.RADAR_Y, x, z + 2.51);
    w.course(x, y + 4.78, z - 0.31, 5.19, 0.46, 7.68, 0.53, ivory);
    w.cells(x, y + 5.25, z - 0.36, 3.97, 3.49, 5);
    for (let j = -2; j <= 2; j++)
      w.box(x + 0.85 * j, y + 4.72, z + 3.66, 0.77, 0.7, 0.19, j % 2 ? wine : gold, 0, 0, 0.32);
  }
  w.beam([6.48, 10.61, 1.09], [6.48, 9.35, 2.53], 0.12, bronze);
  w.box(6.48, 9.35, 2.53, 0.74, 0.57, 0.48, navy);
  w.box(6.48, 9.35, 2.83, 0.41, 0.38, 0.15, { ...light, blinkMode: BLINK_MODE.BEACON_40CPM });
}

function skimmer(w: Workshop) {
  lathe(w, 0, 0, 10, [
    [-0.11, 5.39],
    [0.39, 5.18, navy],
    [0.55, 5.1, ivory],
    [0.59, 4.74, pane],
  ]);
  for (let i = 0; i < 10; i++) {
    const a = (i * turn) / 10;
    decal(w, Math.sin(a) * 4.46, 0.62, Math.cos(a) * 4.46, 2.1, 0.24, i % 2 ? gold : chase, a);
  }
  const start = w.vertexCount;
  shell(
    w,
    0,
    0,
    0.61,
    [
      [1.01, 1.74, 5.43],
      [1.61, 2.37, 7.18, navy, 0, 0.34],
      [1.81, 2.53, 7.24, gold, 0, 0.34],
      [2.11, 2.36, 6.36, ivory],
      [2.96, 1.81, 3.94, blue, 0, -0.25],
      [3.24, 1.58, 3.11, ivory, 0, -0.46],
    ],
    cyan
  );
  for (const s of sides) {
    w.addPrism(2.37 * s, 1.99, -0.96, 4, 1.68, 1.86, 0.39, {
      ...ivory,
      aspectX: 1.38,
      topOffsetZ: 0.52,
      rot: [0, s * 0.41, 0],
    });
    w.box(2.78 * s, 2.21, -0.95, 2.75, 0.16, 0.47, gold, s * 0.42);
    w.addCylinder(3.84 * s, 1.93, -1.52, 0.62, 0.74, 3.43, 8, { ...navy, axis: 'z' });
    w.addCylinder(3.84 * s, 1.93, 0.27, 0.49, 0.64, 0.21, 8, { ...cyan, axis: 'z' });
    w.box(3.84 * s, 2.49, -1.5, 0.49, 0.21, 2.64, ivory);
    w.beam([s * 0.78, 2.01, -2.11], [s * 1.45, 3.66, -3.58], 0.43, gold);
    w.box(s * 0.71, 1.87, 3.73, 0.45, 0.21, 0.15, light, s * 0.6);
  }
  w.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
}

// Three bookings for the same room. The empty fourth setting at the wedding
// faces the water. A much smaller guest is helping himself under the table.
function guest(w: Workshop, x: number, y: number, z: number, coat: Paint) {
  w.drum(x, y + 0.42, z, 0.36, 0.85, coat, 5, 0.27);
  w.drum(x, y + 1.12, z, 0.31, 0.53, gold, 6, 0.21);
  w.box(x, y + 1.12, z + 0.23, 0.4, 0.1, 0.13, ink);
  w.beam([x + 0.21, y + 0.67, z], [x + 0.46, y + 0.51, z + 0.47], 0.17, coat);
}
function breakfast(w: Workshop, table: 'cloud' | 'bread' | 'wedding') {
  w.drum(0, 0, 0, 3.37, 0.32, navy, 12);
  w.drum(0, 0.22, 0, 3.23, 0.12, bronze, 12);
  for (let i = -4; i <= 4; i++) w.plate(0, 0.286, i * 0.59, 2 * Math.sqrt(8.9 - (i * 0.59) ** 2), 0.05, navy, true);
  const poleX = table === 'cloud' ? 2.44 : -2.44;
  w.drum(poleX, 2.29, -0.58, 0.091, 4.16, gold, 6, 0.16);
  w.beam([poleX, 4.31, -0.58], [poleX * 0.63, 4.78, -0.58], 0.12, gold);
  // Keep the canopy behind the table to leave the miniature place settings visible.
  const canopy = w.vertexCount;
  const cloth = table === 'wedding' ? wine : table === 'bread' ? gold : blue;
  w.drum(poleX * 0.63, 4.72, -0.58, 0.21, 0.89, cloth, 10, 1.78);
  w.drum(poleX * 0.63, 4.29, -0.58, 1.79, 0.16, ivory, 10);
  w.drum(poleX * 0.63, 5.21, -0.58, 0.07, 0.31, gold, 6, 0.22);
  w.markSpinRange(canopy, SPIN_PART.PENDULUM, poleX * 0.63, 4.78);
  w.drum(0, 0.93, 0.33, 0.19, 1.35, bronze, 8, 0.59);
  w.drum(0, 1.65, 0.33, 1.47, 0.23, ivory, 12, 1.53);
  w.box(0, 0.66, -1.33, 0.79, 0.76, 0.71, navy);
  guest(w, 0, 1.03, -1.33, cloth);
  for (const s of sides) {
    w.box(1.92 * s, 0.71, 0.32, 0.83, 0.89, 0.93, navy);
    w.box(2.24 * s, 1.34, 0.32, 0.23, 1.4, 0.96, cloth);
    friedEgg(w, 0.83 * s, 1.77, 0.36, 0.44);
  }
  if (table === 'bread') {
    w.drum(0, 1.91, 1.09, 0.68, 0.29, brass, 7, 0.49, 0.55);
    const car = w.vertexCount;
    w.box(0, 2.19, 1.19, 0.62, 0.21, 0.31, wine);
    w.box(-0.04, 2.36, 1.17, 0.36, 0.17, 0.27, pane);
    for (const s of sides) w.addCylinder(s * 0.19, 2.1, 1.32, 0.09, 0.09, 0.13, 6, { ...ink, axis: 'z' });
    w.markSpinRange(car, SPIN_PART.CRANE_Y, 0, 0.39);
  }
  if (table === 'wedding') {
    guest(w, -1.91, 1.15, 0.32, ivory);
    w.drum(-1.91, 2.69, 0.32, 0.34, 0.24, light, 8, 0.71);
    guest(w, 0.53, 0.27, 1.23, navy);
    w.box(1.04, 0.91, 1.77, 0.39, 0.37, 0.12, amber, 0, -0.19);
  }
  if (table === 'cloud') {
    const cloud = w.vertexCount;
    for (let i = -1; i <= 1; i++) w.drum(i * 0.41, 3.21 - i * i * 0.16, -1.28, 0.48, 0.52, ivory, 6, 0.34);
    w.addCylinder(-0.91, 3.62, -1.58, 0.54, 0.54, 0.31, 10, { ...sun, axis: 'z' });
    w.markSpinRange(cloud, SPIN_PART.BOB_Y, 0, 0);
  }
}

function laundry(w: Workshop) {
  w.course(0, -0.2, 0, 11.5, 0.52, 7.7, 0.71, navy);
  w.course(0, 0.32, -1.31, 10.91, 4.68, 4.83, 0.51, ivory);
  for (const s of sides) {
    const x = 2.62 * s;
    w.addCylinder(x, 2.63, 1.27, 2.21, 2.37, 0.53, 16, { ...gold, axis: 'z', capBottom: false });
    w.addCylinder(x, 2.63, 1.59, 1.96, 2.04, 0.17, 16, { ...pane, axis: 'z', capBottom: false });
    const spin = w.vertexCount;
    for (let i = 0; i < 7; i++) {
      const a = (i * turn) / 7;
      w.box(
        x + 1.21 * Math.sin(a),
        2.63 + 1.21 * Math.cos(a),
        1.76,
        0.38,
        1.31,
        0.19,
        i % 2 ? silver : cyan,
        0,
        0.34 - a
      );
    }
    w.markSpinRange(spin, SPIN_PART.TURBINE_Z, x, 2.63);
    w.addCylinder(x, 2.63, 1.84, 0.43, 0.69, 0.29, 8, { ...navy, axis: 'z' });
    w.box(5.1 * s, 6.34, -1.34, 0.18, 3.86, 0.17, bronze);
    w.drum(5.1 * s, 8.36, -1.34, 0.21, 0.37, light, 6);
    w.box(x, 0.41, 2.87, 3.67, 0.19, 1.72, blue);
    for (let i = 0; i < 5; i++)
      w.drum(x + 1.1 - i * 0.53, 0.53, 2.39 + i * 0.23, 0.41, 0.25, i % 2 ? signal : ivory, 6, 0.53, 0.55);
  }
  for (const s of sides) w.vent(2.71 * s, 5.01, -1.39, 3.74, 2.76);
  w.box(0, 8.08, -1.34, 10.3, 0.071, 0.09, navy);
  for (let i = -3; i <= 3; i++) {
    const x = 1.41 * i;
    const cloth = w.vertexCount;
    w.box(x, 6.94, -1.34, 1.22, 2.29, 0.11, i % 2 ? ivory : silver);
    w.box(x, 6.11, -1.27, 1.15, 0.19, 0.06, i === 1 ? wine : gold);
    w.markSpinRange(cloth, SPIN_PART.PENDULUM, x, 8.08);
  }
}

function piano(w: Workshop) {
  for (let i = 0; i < 4; i++)
    w.course(0, -0.14, 0.51 - i * 0.56, 6.9 - 0.32 * i, 0.43 + 0.27 * i, 5.58 - i * 1.12, 0.21, i % 2 ? ivory : silver);
  const casework = new Workshop();
  casework.course(0, 0, 0, 4.38, 3.36, 1.21, 0.18, navy);
  casework.box(0, 3.38, 0, 4.68, 0.24, 1.54, bronze);
  casework.plate(0, 2.61, 0.63, 3.89, 1.07, blue);
  for (let i = -5; i <= 5; i++) casework.plate(i * 0.35, 2.59, 0.68, 0.13, 0.88 - Math.abs(i) * 0.09, gold);
  casework.box(0, 1.63, 1.01, 4.34, 0.27, 0.97, bronze);
  casework.box(0, 1.84, 1.03, 4.08, 0.19, 0.95, ivory);
  for (let i = -10; i <= 10; i++) {
    if (i % 7 !== 0 && Math.abs(i) % 7 !== 4) casework.box(i * 0.19, 2, 0.89, 0.09, 0.17, 0.54, ink);
    casework.plate(i * 0.19, 1.84, 1.52, 0.024, 0.19, navy);
  }
  for (const s of sides) casework.box(s * 2.08, 0.86, 1.14, 0.23, 1.71, 0.28, navy);
  w.merge(casework, 0, 1.37, -1.27, 0, 0, -0.13);
  w.box(-1.97, 1.37, -1.26, 0.52, 0.55, 1.21, bronze);
  w.course(2.23, 0.57, 1.77, 2.03, 0.22, 1.54, 0.18, gold);
  w.plate(2.23, 0.8, 1.77, 1.83, 1.33, blue, true);
  w.beam([1.62, 2.79, -0.08], [2.24, 2.59, 1.73], 0.13, bronze);
  const drops = w.vertexCount;
  for (let i = 0; i < 4; i++) w.drum(2.24, 1.17 + i * 0.38, 1.71, 0.044, 0.24, signal, 5, 0.13);
  w.markSpinRange(drops, SPIN_PART.BOB_Y, 0, 0);
}

function gale(w: Workshop) {
  // Brass castors, a folded towel and a small signature plate sewn into the felt.
  w.course(0, -0.16, 0, 5.76, 0.43, 5.1, 0.62, bronze);
  w.course(0, 0.27, 0, 5.49, 0.11, 4.89, 0.57, wine);
  for (const s of sides) {
    for (const z of [-0.81, 1.07]) {
      w.addCylinder(s * 1.15, 0.71, z, 0.32, 0.32, 0.23, 8, { ...navy, axis: 'x' });
      w.addCylinder(s * 1.3, 0.71, z, 0.17, 0.17, 0.09, 6, { ...gold, axis: 'x' });
    }
    w.box(s * 1.33, 1.76, 0.04, 0.47, 1.43, 2.52, jade);
    w.box(s * 1.33, 2.51, 0.04, 0.54, 0.15, 2.58, gold);
  }
  w.course(0, 0.91, 0, 3.02, 0.67, 2.5, 0.21, jade);
  w.box(0, 2.62, -1.32, 2.86, 3.35, 0.47, jade, 0, 0, -0.13);
  for (let i = -2; i <= 2; i++) w.box(i * 0.5, 3.11, -1.13, 0.45, 2.11, 0.22, jade, 0, 0, -0.13);
  w.box(0, 3.71, -1.04, 1.26, 0.41, 0.14, gold);
  w.box(0, 3.71, -0.96, 0.84, 0.09, 0.04, bronze);
  w.box(0, 1.71, 0.15, 1.83, 0.26, 1.87, ivory);
  w.box(0, 1.91, 0.12, 1.51, 0.14, 1.62, silver);
  friedEgg(w, 0, 1.99, 0.14, 0.69);
  const pen = w.vertexCount;
  w.beam([1.46, 2.49, 1.04], [2.34, 3.64, 1.22], 0.14, navy);
  w.drum(2.34, 3.64, 1.22, 0.19, 0.3, amber, 6);
  w.markSpinRange(pen, SPIN_PART.PENDULUM, 1.46, 2.49);
}

// Two airport tractors take opposite ends of the roll. Its burgundy tail
// trails behind them, already carrying the high-water stain.
function tractors(w: Workshop) {
  for (const s of sides) {
    const x = 3.92 * s;
    for (const d of sides)
      for (const z of [-1.29, 1.46]) {
        w.addCylinder(x + d * 0.97, 0.61, z, 0.61, 0.61, 0.46, 9, { ...navy, axis: 'x' });
        w.addCylinder(x + d * 1.21, 0.61, z, 0.33, 0.33, 0.075, 7, { ...gold, axis: 'x' });
      }
    shell(
      w,
      x,
      0,
      0.37,
      [
        [0.46, 1.81, 3.75],
        [1.11, 2.32, 4.73, bronze],
        [1.36, 2.61, 4.79, ivory],
        [1.79, 2.46, 4.17, gold],
        [2.16, 1.97, 2.8, ivory, 0, -0.4],
        [2.89, 1.83, 1.87, pane, 0, -0.67],
        [3.09, 2.07, 2.31, ivory, 0, -0.69],
      ],
      navy
    );
    w.box(x, 1.51, 2.31, 1.45, 0.19, 0.14, light);
    w.box(x, 3.18, -0.66, 1.33, 0.21, 0.41, chase);
    w.box(x - s * 1.19, 1.13, -0.4, 0.41, 1.45, 0.65, navy);
    w.box(x - s * 1.23, 1.68, -0.4, 0.58, 0.29, 0.68, signal);
  }
  w.addCylinder(0, 1.33, -0.4, 1.19, 1.19, 4.91, 12, { ...wine, axis: 'x' });
  for (const s of sides) w.addCylinder(2.11 * s, 1.33, -0.4, 1.21, 1.21, 0.17, 12, { ...gold, axis: 'x' });
  w.box(0, 0.09, -2.41, 4.87, 0.14, 4, wine);
  for (const s of sides) decal(w, 2.12 * s, 0.17, -2.41, 0.17, 3.96, gold);
  decal(w, 0, 0.18, -3.66, 4.88, 0.55, bronze);
}

function viaduct(w: Workshop) {
  for (const s of sides) {
    const x = s * 4.13;
    w.course(x, -0.24, 0, 2.41, 0.83, 6.47, 0.46, navy);
    w.course(x, 0.59, 0, 1.57, 3.93, 4.31, 0.35, silver);
    for (const d of sides) {
      w.beam([x, 1.42, d * 1.66], [x - s * 2.2, 4.51, d * 2.86], 0.46, gold);
      w.box(x, 2.37, d * 2.19, 0.41, 2.62, 0.15, signal);
    }
    w.box(0, 4.33, 2.86 * s, 11.71, 0.76, 0.51, navy);
    for (let j = -3; j <= 3; j++) {
      w.box(j * 1.71, 5.26, 3.09 * s, 0.15, 1.61, 0.21, ivory);
      w.box(j * 1.71, 4.53, 3.17 * s, 0.74, 0.16, 0.11, chase);
    }
    w.box(0, 6.05, 3.09 * s, 11.58, 0.17, 0.21, gold);
    w.box(0, 4.81, 1.38 * s, 11.62, 0.12, 1.27, wine);
    for (const d of sides) decal(w, 0, 4.89, 1.38 * s + d * 0.49, 11.62, 0.093, gold);
  }
  for (let i = -10; i <= 10; i++) w.box(i * 0.56, 4.64, 0, 0.34, 0.31, 6.34, steel);
}

function sweeper(w: Workshop) {
  w.course(0, -0.18, 0, 6.91, 0.46, 4.76, 0.38, navy);
  rib(
    w,
    -1.31,
    0.41,
    [
      [-2.48, 0.26, 0.47],
      [-2.62, 5.44, 0.23],
      [-2.03, 6.79, 0.18, -0.15],
      [0.31, 7.26, 0, -0.23],
    ],
    bronze,
    gold
  );
  pendant(w, 0.29, 7.16, -1.34, 1.17, light);
  w.box(0, 0.64, 0.23, 1.61, 0.68, 1.54, navy);
  w.course(0, 0.8, 0.24, 1.79, 1.52, 1.76, 0.31, ivory);
  w.drum(0, 2.5, 0.19, 0.39, 0.48, amber, 8, 0.61);
  w.plate(0, 1.86, 1.13, 1.29, 0.42, navy);
  for (const s of sides) w.plate(s * 0.33, 1.87, 1.15, 0.16, 0.21, cyan);
  const brush = w.vertexCount;
  w.box(0, 1.14, 1.34, 6.31, 0.21, 0.23, bronze);
  for (let i = -11; i <= 11; i++) w.box(i * 0.27, 0.84, 1.48, 0.17, 0.59, 0.34, i % 2 ? ink : silver, 0, 0, 0.24);
  w.markSpinRange(brush, SPIN_PART.CRANE_Y, 0, 1.29);
}

function launch(w: Workshop) {
  const hull = w.vertexCount;
  shell(w, 0, 0, 1.63, [
    [-0.46, 3.24, 8.62],
    [0.43, 4.63, 10.78, navy],
    [0.58, 4.72, 10.97, gold],
    [1.21, 4.91, 11.38, ivory],
    [1.36, 5.02, 11.52, bronze],
  ]);
  shell(w, 0, -0.81, 0.74, [
    [1.36, 3.61, 6.06],
    [1.76, 3.4, 5.91, ivory],
    [3.04, 3.25, 4.76, blue, 0, -0.42],
    [3.37, 3.87, 5.5, ivory, 0, -0.42],
  ]);
  w.cells(0, 3.38, -1.31, 2.61, 4.08, 4);
  w.mast(0, 3.54, 0.21, 2.19, amber);
  for (const s of sides) {
    w.box(1.81 * s, 1.61, 3.21, 0.21, 0.26, 1.79, light);
    for (let j = -3; j <= 3; j++) {
      w.box(1.73 * s, 2.39, -1.11 + j * 0.59, 0.17, 1.34, 0.12, gold);
      w.box(2.39 * s, 1.59, 1.03 * j, 0.22, 0.68, 0.13, navy);
    }
    w.box(2.39 * s, 1.9, 0, 0.19, 0.19, 6.52, gold);
    w.drum(1.16 * s, 1.78, -4.46, 0.47, 0.87, blue, 7);
    w.drum(1.16 * s, 2.23, -4.46, 0.5, 0.17, signal, 7);
  }
  w.markSpinRange(hull, SPIN_PART.BOB_Y, 0, 0);
}

// A porter with a cloche, a tray and a kickstand that still tries to fold down.
function trolley(w: Workshop) {
  w.box(-0.31, 0.27, 0, 1.68, 0.19, 1.12, bronze);
  for (const x of [-1.02, 0.39]) w.box(x, 0.68, 0, 0.18, 1.28, 0.84, navy);
  w.box(-0.31, 1.29, 0, 1.89, 0.14, 1.26, gold);
  w.drum(-0.61, 1.62, 0, 0.19, 0.53, ivory, 6, 0.49);
  w.drum(-0.61, 1.94, 0, 0.11, 0.12, gold, 4);
  friedEgg(w, 0.22, 1.37, 0, 0.34);
  guest(w, 1.14, 0.37, 0, blue);
  w.box(1.14, 0.23, 0, 0.57, 0.46, 0.62, navy);
  w.beam([0.98, 1.04, 0], [0.56, 1.17, 0.15], 0.17, blue);
  for (const x of [-1, 0.33]) w.box(x, 0.14, 0, 0.24, 0.28, 1.14, navy);
  w.box(1.14, 1.87, 0, 0.63, 0.22, 0.62, wine);
  const stand = w.vertexCount;
  w.box(-1.07, 0.53, 0.57, 0.14, 0.89, 0.11, gold, 0, -0.39);
  w.markSpinRange(stand, SPIN_PART.PENDULUM, -0.93, 0.91);
}

function profiles(w: Workshop) {
  w.drum(0, 0.21, 0, 0.19, 0.66, bronze, 6, 0.54);
  w.box(0, 1.69, 0, 0.16, 2.61, 0.17, navy);
  w.drum(0, 3.27, 0, 0.62, 1.04, light, 8, 0.93);
  w.drum(0, 3.88, 0, 0.29, 0.21, gold, 8, 0.68);
  // Two profiles on the same shade, turning from one side of the hall to the other.
  const heads = w.vertexCount;
  for (const s of sides) {
    w.box(s * 0.28, 3.31, 0.77, 0.37, 0.61, 0.12, s > 0 ? bronze : pane, s * 0.36, 0, 0.24);
    w.box(s * 0.13, 3.27, 0.86, 0.17, 0.16, 0.18, navy);
  }
  w.markSpinRange(heads, SPIN_PART.CRANE_Y, 0, 0);
}

function citrus(w: Workshop) {
  w.drum(0, 0.43, 0, 1.12, 0.99, ivory, 8, 0.72);
  w.drum(0, 0.93, 0, 1.17, 0.19, gold);
  w.drum(0, 1.13, 0, 0.73, 0.31, jade, 6, 1.1);
  w.box(0, 1.82, 0, 0.21, 1.49, 0.22, bronze);
  for (const s of sides) {
    w.drum(s * 0.48, 2.37 + s * 0.21, 0, 0.52, 0.96, glass, 6, 0.89);
    w.drum(s * 0.35, 2.94 + s * 0.21, 0, 0.34, 0.69, jade, 6, 0.74);
    w.drum(s * 0.56, 2.36 + s * 0.21, 0.69, 0.17, 0.33, amber, 5, 0.19);
  }
}

function runner(w: Workshop) {
  w.box(0, 0.037, 0, 5.37, 0.12, 8.49, wine);
  for (const s of sides) {
    decal(w, s * 2.48, 0.102, 0, 0.17, 8.47, gold);
    for (let i = -2; i <= 2; i++) decal(w, s * 2.09, 0.107, i * 1.73, 0.36, 0.36, bronze, quarter / 2);
  }
  decal(w, 0, 0.105, 0, 2.35, 2.35, gold, quarter / 2);
  decal(w, 0, 0.112, 0, 2.07, 2.07, wine, quarter / 2);
  decal(w, 0, 0.12, 0, 0.88, 0.88, sun, quarter / 2);
  for (let i = -4; i <= 4; i++) decal(w, i * 0.57, 0.11, 3.03 + 0.22 * Math.sin(i * 1.73), 0.58, 0.69, bronze);
}

// The gardeners buy time by shutting these ornamental fountains off in Helios Commons.
// Gilt paper birds circle the lowest jet, like the ballot Orris folds at the draw.
function fountain(w: Workshop) {
  lathe(w, 0, 0, 12, [
    [-0.11, 3.28],
    [0.19, 3.22, navy],
    [0.48, 3.45, ivory],
    [0.59, 3.45, gold],
    [0.62, 3.13, gold],
    [0.37, 2.97, blue],
    [0.41, 1.09, pane],
    [1.16, 0.36, ivory],
    [1.67, 1.76, bronze],
    [1.89, 1.89, gold],
    [1.91, 1.57, blue],
    [1.96, 0.62, signal],
    [2.36, 0.28, ivory],
    [2.74, 0.97, gold],
    [2.83, 0.95, cyan],
  ]);
  for (let i = 0; i < 6; i++) {
    const a = (i * turn) / 6;
    w.beam(
      [1.74 * Math.sin(a), 1.92, 1.74 * Math.cos(a)],
      [1.99 * Math.sin(a), 0.42, 1.99 * Math.cos(a)],
      0.11,
      signal
    );
  }
  const birds = w.vertexCount;
  const bird = new Workshop();
  bird.drum(0, 0.76, 2.59, 0.34, 0.32, gold, 4, 0.22, 0.61);
  bird.beam([-0.17, 0.71, 2.59], [-0.53, 1.12, 2.59], 0.11, ivory);
  for (const s of sides) bird.box(0.09, 1, 2.59 + s * 0.19, 0.39, 0.74, 0.09, gold, 0, -0.51, s * 0.55);
  radial(w, bird, 3);
  w.markSpinRange(birds, SPIN_PART.RADAR_Y, 0, 0);
  const spray = w.vertexCount;
  w.drum(0, 3.22, 0, 0.28, 0.77, cyan, 7, 0.11);
  w.drum(0, 3.88, 0, 0.06, 0.52, light, 7, 0.28);
  w.markSpinRange(spray, SPIN_PART.BOB_Y, 0, 0);
}

export const aureliaWorks: Record<string, (w: Workshop) => void> = {
  fountain,
  tractors,
  viaduct,
  sweeper,
  launch,
  trolley,
  profiles,
  citrus,
  runner,
  revolving,
  arcade,
  showroom,
  skimmer,
  cloud: (w) => breakfast(w, 'cloud'),
  bread: (w) => breakfast(w, 'bread'),
  wedding: (w) => breakfast(w, 'wedding'),
  laundry,
  piano,
  gale,
  palace,
  suites: (w) => suites(w, false),
  audit: (w) => suites(w, true),
  picture: (w) => picture(w, false),
  board: (w) => picture(w, true),
};
