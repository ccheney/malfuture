import { kitchenDisplay } from '../destinationBoard.js';
import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  Workshop,
  type Paint,
  paint,
  amber,
  beacon,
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
  porcelain,
  steel,
} from '../../environment/workshop.js';

// The houses are side-on, with the serving side and lowered steps at +Z.
// Orange fleet paint wears down to dark primer. Old enamel and turquoise
// replacement doors distinguish the civilian wagons from the salvage crews.
const sides = [-1, 1];
const rust = paint([0.85, 0.39, 0.15]),
  gold = paint([0.95, 0.66, 0.17]),
  primer = paint([0.29, 0.14, 0.1]);
const cherry = paint([0.71, 0.09, 0.055]),
  teal = paint([0.07, 0.43, 0.43]),
  canvas = paint([0.97, 0.86, 0.61]);
const fire = paint([1, 0.32, 0.068], 1.3);
const chase = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const pulse = { ...fire, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const spark = { ...mint, blinkMode: BLINK_MODE.VALVE_INDICATOR };

function disc(w: Workshop, x: number, y: number, z: number, r: number, d: number, mat: Paint, n = 10) {
  w.addCylinder(x, y, z, r, r, d, n, { ...mat, axis: 'z' });
}

function flatbed(w: Workshop, length: number, depth: number, axles: number[], mat: Paint) {
  w.course(0, 0.61, 0, length - 0.55, 0.99, depth - 1.19, 0.32, ink);
  w.course(0, 1.59, 0, length, 0.42, depth, 0.39, mat);
  for (const s of sides) {
    const z = s * (depth / 2 - 0.26);
    for (const x of axles) {
      disc(w, x, 0.81, z, 0.84, 0.79, ink);
      disc(w, x, 0.81, z + s * 0.44, 0.51, 0.12, steel, 8);
      disc(w, x, 0.81, z + s * 0.53, 0.28, 0.09, primer, 6);
    }
    w.box(0, 1.82, z + 0.28 * s, length - 1, 0.095, 0.15, brass);
    for (const end of sides) {
      w.box(end * (length / 2 - 0.78), 1.73, z + 0.31 * s, 0.48, 0.16, 0.12, end > 0 ? light : fire);
    }
  }
}

function exhaust(w: Workshop, x: number, y: number, z: number, height: number, r: number) {
  w.drum(x, y + height / 2, z, r, height, ink, 8, r * 1.2);
  w.drum(x, y + height * 0.48, z, r * 1.37, height * 0.52, steel);
  for (const f of [0.26, 0.68, 0.95]) w.drum(x, y + height * f, z, r * 1.52, 0.19, f > 0.8 ? pulse : primer);
  w.drum(x, y + height, z, 1.24 * r, 0.18, copper);
  w.drum(x, y + height + 0.1, z, r * 0.82, 0.04, ink);
}

// Sunday's old griddle was big enough for sixty breakfasts. She's turned
// it into a revolving roof sign above the striped lunch counter.
function sunday(w: Workshop, travelling = false) {
  flatbed(w, 15.9, 5.79, [-6.55, -4.71, -2.87, 3.95, 5.79], cherry);
  w.course(-1.81, 2.01, 0, 11.38, 4.73, 5.38, 0.63, teal);
  w.course(-1.81, 6.74, 0, 11.86, 0.29, 5.81, 0.82, canvas);
  w.course(-1.81, 7.03, 0, 11.49, 0.14, 5.47, 0.79, cherry);
  // Cab visor, a sweep of chrome, louvres and a pair of cheek lamps.
  w.course(5.91, 2.01, 0, 3.91, 1.54, 5.23, 0.6, rust);
  w.course(5.74, 3.55, 0, 3.51, 1.84, 4.97, 0.64, glass);
  w.course(5.88, 5.39, 0, 4.11, 0.35, 5.62, 0.65, gold);
  for (const s of sides) {
    w.box(7.92, 2.87, s * 1.59, 0.22, 0.46, 0.68, light);
    w.box(5.94, 4.44, s * 2.54, 0.24, 1.9, 0.18, steel, 0, -0.2);
    w.box(-1.84, 2.61, s * 2.73, 10.12, 0.29, 0.16, porcelain);
    w.box(-1.84, 2.29, s * 2.73, 10.12, 0.15, 0.17, fire);
    exhaust(w, 4.47, 5.48, s * 1.83, s < 0 ? 6.61 : 5.14, 0.29);
  }
  for (let i = -3; i <= 3; i++) w.box(7.96, 2.76, i * 0.3, 0.19, 1.15, 0.14, steel);
  w.box(-1.74, 4.68, 2.74, 9.56, 2.36, 0.18, ink);
  for (let i = -4; i <= 4; i++) {
    const x = i - 1.74;
    w.box(x, 6.03, 3.55, 1, 0.19, 2.12, i % 2 ? cherry : canvas, 0, 0, 0.32);
    w.box(x, 5.52, 4.52, 0.98, 0.43, 0.17, i % 2 ? cherry : gold);
    w.plate(x, 5.53, 4.62, 0.45, 0.13, chase);
    w.plate(x, 5.21, 2.85, 0.8, 0.3, i % 3 ? amber : mint);
    w.box(x, 4.62, -2.71, 0.82, 1.77, 0.09, glass);
  }
  kitchenDisplay(w, -1.74, 4.62, 2.94, 1.78);
  w.box(-1.74, 3.72, 3.2, 9.71, 0.29, 1.28, porcelain);
  if (!travelling)
    for (let i = -2; i <= 2; i++) {
      const x = i * 1.79 - 1.74;
      w.drum(x, 1.17, 4.37, 0.15, 2.39, steel, 6, 0.46);
      w.drum(x, 2.46, 4.37, 0.59, 0.26, cherry);
      w.drum(x, 3.96, 3.32, 0.36, 0.17, light, 8, 0.21);
    }
  w.vent(-6.21, 7.18, 0, 1.52, 3.91);
  w.drum(-1.55, 7.69, 0, 1.38, 1.03, primer, 12, 2.07);
  w.drum(-1.55, 8.19, 0, 2.25, 0.35, fire, 16);
  const pan = w.vertexCount;
  w.drum(-1.55, 8.69, 0, 3.42, 0.69, ink, 20, 2.88);
  w.drum(-1.55, 9.04, 0, 3.52, 0.13, steel, 20);
  w.drum(-1.55, 9.13, 0, 3.13, 0.08, primer, 20);
  w.box(2.66, 9.22, 0, 2.49, 0.47, 0.75, cherry, 0, 0.24);
  for (const s of sides) {
    const x = -1.55 + s * 1.33;
    w.drum(x, 9.22, s * 0.54, 1.36, 0.14, light, 9, 1.21, 1.13);
    w.drum(x, 9.47, s * 0.37, 0.56, 0.37, gold, 9, 0.77);
  }
  if (!travelling) w.markSpinRange(pan, SPIN_PART.RADAR_Y, -1.55, 0);
}

// Three rows of three stub tractors ahead of the school. The old bell and
// its frayed pull are free to swing under the sheet-metal steeple.
function school(w: Workshop, travelling = false) {
  flatbed(w, 15.04, 5.81, [-6.11, -4.31, 4.31, 6.11], primer);
  w.course(0, 2.01, 0, 14.5, 5.27, 5.32, 0.43, gold);
  for (const s of sides) {
    for (let i = -4; i <= 4; i++) {
      const x = i * 1.45;
      w.box(x, 4.93, s * 2.69, 1.19, 2.41, 0.13, ink);
      w.box(x, 5.26, s * 2.77, 0.99, 1.31, 0.07, (i + s) % 4 ? glass : amber);
      w.box(x, 4.09, s * 2.77, 0.98, 0.44, 0.08, teal);
    }
    w.box(0, 3.17, s * 2.75, 13.93, 0.35, 0.21, cherry);
    w.box(0, 6.74, s * 2.75, 13.93, 0.19, 0.21, primer);
    w.box(0, 7.82, s * 1.56, 15.58, 0.31, 3.38, teal, 0, 0, s * 0.42);
    w.box(0, 7.17, s * 3.11, 15.8, 0.31, 0.31, porcelain);
    w.box(1.02 * s, 9.44, 0, 0.34, 3.84, 0.48, rust);
    w.beam([1.62 * s, 11.1, 0], [0, 12.42, 0], 0.29, gold);
  }
  w.box(0, 11.15, 0, 3.48, 0.24, 0.83, primer);
  disc(w, 0, 11.07, 0, 0.25, 1.08, brass, 8);
  for (const s of sides) w.box(0.81 * s, 11.91, 0, 2.29, 0.15, 2.75, cherry, 0, -s * 0.67);
  const bell = w.vertexCount;
  w.drum(0, 10.2, 0, 0.43, 1.32, brass, 10, 0.86);
  w.drum(0, 9.5, 0, 0.78, 0.26, amber, 10, 1.11);
  w.drum(0, 9.14, 0, 0.21, 0.44, primer);
  w.beam([0, 9.12, 0], [0, 8.93, 3.51], 0.09, porcelain);
  w.box(0, 6.63, 3.51, 0.09, 4.68, 0.09, porcelain);
  for (const s of sides) w.beam([0, 4.31, 3.51], [s * 0.18, 3.83, 3.57], 0.08, canvas);
  if (travelling) {
    // The school is moving lengthwise on its road chassis. The yard's
    // nine parked tractors and loose bell would project into other lanes.
    w.course(7.79, 1.81, 0, 1.67, 1.43, 5.12, 0.45, rust);
    w.course(7.72, 3.24, 0, 1.56, 1.45, 4.72, 0.34, glass);
    w.course(7.79, 4.69, 0, 1.86, 0.26, 5.13, 0.39, teal);
    for (const s of sides) w.box(8.62, 2.35, s * 1.49, 0.13, 0.41, 0.75, light);
    return;
  }
  w.markSpinRange(bell, SPIN_PART.PENDULUM, 0, 11.07);
  for (let i = -1; i <= 1; i++) {
    const x = 4.41 * i;
    w.box(x, 0.9, 4.76, 0.42, 0.59, 5.01, iron);
    for (let j = 0; j < 3; j++) {
      const z = 3.56 + 1.49 * j;
      w.box(x, 1.14, z, 2.65, 1.07, 1.26, (i + j) % 2 ? rust : cherry);
      for (const s of sides) {
        w.addCylinder(x + 1.32 * s, 0.68, z, 0.7, 0.7, 0.77, 7, { ...ink, axis: 'x' });
        w.box(x + s * 0.81, 1.54, z + 0.66, 0.57, 0.24, 0.12, light);
      }
      w.box(x, 2.01, z - 0.14, 1.75, 0.75, 0.97, glass);
      w.box(x, 2.43, z - 0.14, 2, 0.15, 1.13, canvas);
    }
  }
  w.mast(-6.06, 8.33, 0, 3.14, beacon);
}

// An entire power station jury-rigged from two truck engines. Rim markings
// stay put while each slanted blade revolves in front of the radiator.
function dynamo(w: Workshop) {
  w.foot(11.64, 6.23);
  w.course(0, 0.16, 0, 10.86, 1.71, 5.81, 0.53, primer);
  w.course(0, 1.87, 0, 11.32, 0.53, 6, 0.62, rust);
  for (const s of sides) {
    const x = s * 2.57;
    w.course(x, 2.4, 0, 4.92, 5.11, 4.87, 0.43, iron);
    w.course(x, 7.51, 0, 5.07, 0.37, 5.4, 0.32, gold);
    w.vent(x * 0.65, 7.88, 1.23, 2.2, 1.49);
    for (let j = 0; j < 3; j++) {
      const px = s * (1.07 + j * 1.39);
      exhaust(w, px, 7.88, -1.21, 7.78 - j * 1.53, 0.43);
      w.beam([px, 8.1, 0.12], [px, 9.76 - j * 0.34, -1.1], 0.29, copper);
      w.box(px, 5.11, -2.52, 0.73, 3.81, 0.17, copper);
      w.box(px, 4.63, -2.65, 0.21, 2.53, 0.13, pulse);
    }
    w.addPipe(
      [
        [x, 7.28, 1.38],
        [x * 1.9, 8.49, 1.38],
        [x * 2.14, 7.89, 1.38],
        [x * 2.14, 2.89, 1.38],
        [x * 1.57, 1.64, 1.38],
      ],
      0.33,
      6,
      brass
    );
    for (const y of [3.15, 4.9, 6.65]) w.drum(x * 2.14, y, 1.38, 0.42, 0.23, steel, 6);
    disc(w, x, 4.93, 2.49, 2.41, 0.48, rust, 18);
    disc(w, x, 4.93, 2.76, 2.12, 0.17, ink, 18);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      w.box(x + Math.sin(a) * 2.26, 4.93 + Math.cos(a) * 2.26, 2.77, 0.32, 0.15, 0.09, i % 3 ? gold : light, 0, -a);
    }
    const fan = w.vertexCount;
    for (let i = 0; i < 7; i++) {
      const a = (i * Math.PI * 2) / 7;
      w.box(x + Math.sin(a) * 1.09, 4.93 + Math.cos(a) * 1.09, 2.98, 0.55, 1.69, 0.18, i ? steel : gold, 0, 0.32 - a);
    }
    w.markSpinRange(fan, SPIN_PART.TURBINE_Z, x, 4.93);
    disc(w, x, 4.93, 3.13, 0.63, 0.53, primer);
    disc(w, x, 4.93, 3.42, 0.34, 0.09, pulse, 8);
  }
  for (let i = -6; i <= 6; i++) w.box(i * 0.77, 1.14, 2.93, 0.41, 1.19, 0.21, i % 2 ? gold : ink, 0, 0.31);
  w.mast(-3.91, 7.88, 1.51, 4.52);
}

// Coil's scrap magnet carries a crumpled cab by its roof. Jib, load and
// counterweight are one range so the cables stay taut throughout the slew.
function magnet(w: Workshop) {
  flatbed(w, 14.51, 5.11, [-6.03, -4.24, 0, 4.24, 6.03], iron);
  for (const s of sides) {
    for (const x of [-5.36, 4.78]) {
      w.beam([x, 1.94, 1.84 * s], [x, 0.47, 3.85 * s], 0.47, gold);
      w.drum(x, 0.24, s * 3.85, 0.56, 0.62, iron, 6, 0.89);
    }
    w.beam([-5.74, 2.11, s * 1.87], [-2.51, 7.32, s * 0.94], 0.42, steel);
    for (const z of [-1, 1]) w.beam([-2.5 + s * 1.43, 2, z * 1.55], [-2.5 + s * 0.84, 9.31, z], 0.5, rust);
    for (let i = 0; i < 3; i++) {
      w.beam(
        [-2.5 + s * 1.29, 2.46 + i * 2.19, 1.46 - i * 0.16],
        [-2.5 - s * 1.04, 4.66 + i * 2.19, 1.28 - i * 0.16],
        0.23,
        iron
      );
      w.drum(1.92 + i * 1.92, 2.58, s, 0.72, 1.16, i === 1 ? teal : copper);
      w.drum(1.92 + i * 1.92, 3.21, s, 0.77, 0.19, steel);
    }
  }
  w.drum(-2.5, 9.33, 0, 2.08, 0.74, primer, 12);
  w.drum(-2.5, 9.83, 0, 1.79, 0.29, chase, 12);
  const jib = w.vertexCount;
  w.course(-2.5, 9.97, 0, 3.68, 1.87, 3.46, 0.52, glass);
  w.course(-2.5, 11.84, 0, 4.04, 0.3, 3.86, 0.52, gold);
  w.box(-6.31, 10.81, 0, 2.19, 2.69, 3.1, primer);
  for (let i = 0; i < 3; i++) w.box(-6.31, 10.11 + i * 0.7, 0, 2.35, 0.23, 3.19, iron);
  w.box(-0.67, 12.43, 0, 13.43, 0.59, 1.52, gold);
  w.box(-2.56, 13.86, 0, 0.63, 3.22, 0.75, rust);
  w.box(-2.56, 15.54, 0, 0.46, 0.29, 0.54, beacon);
  for (const s of sides) {
    w.beam([-6.69, 12.65, s * 0.54], [-2.56, 15.33, s * 0.28], 0.18, steel);
    w.beam([-2.56, 15.33, s * 0.28], [5.61, 12.65, s * 0.54], 0.16, ink);
    for (let j = 0; j < 8; j++) w.box(-1.73 + j * 0.96, 12.43, s * 0.78, 0.42, 0.59, 0.09, primer, 0, 0.42);
    w.beam([5.12, 12.43, s * 0.57], [5.12, 8.04, s * 0.74], 0.12, ink);
  }
  w.drum(5.12, 7.98, 0, 0.76, 0.81, rust, 10, 1.68);
  w.drum(5.12, 7.46, 0, 1.72, 0.29, pulse, 10);
  w.course(5.09, 6.13, 0, 2.78, 1.19, 2.52, 0.29, glass);
  w.course(4.73, 5.15, 0, 4.41, 0.98, 2.77, 0.33, teal);
  for (const x of [3.25, 6.18]) for (const s of sides) disc(w, x, 5.15, s * 1.29, 0.59, 0.44, ink, 8);
  w.markSpinRange(jib, SPIN_PART.CRANE_Y, -2.5, 0);
}

function house(w: Workshop, travelling = false) {
  flatbed(w, 11.42, 5.68, [-4.51, -2.69, 2.69, 4.51], teal);
  w.box(-0.56, 4.17, -0.33, 9.42, 4.32, 4.45, cedar);
  for (let i = 0; i < 12; i++) w.box(-4.91 + i * 0.79, 4.11, 1.92, 0.66, 4.22, 0.12, i % 4 ? copper : rust);
  for (const s of sides) {
    w.addTriangle(
      [-5.27, 6.31, s * 2.22 - 0.33],
      [4.15, 6.31, s * 2.22 - 0.33],
      [-0.56, 9.12, s * 2.22 - 0.33],
      null,
      null,
      null,
      canvas,
      [0, 0, s]
    );
    w.box(-0.56 + s * 2.55, 7.62, -0.33, 6.03, 0.29, 5.66, teal, 0, -0.54 * s);
    for (let i = -2; i <= 2; i++)
      w.box(-0.56 + s * 2.55, 7.78, -0.33 + i * 1.22, 5.96, 0.12, 0.12, steel, 0, -0.54 * s);
    const x = -0.56 + s * 2.95;
    w.box(x, 4.62, 2.01, 2.08, 2.03, 0.21, ink);
    w.plate(x, 4.64, 2.13, 1.87, 1.75, amber);
    for (const t of sides) w.box(x + t * 0.72, 4.64, 2.17, 0.43, 1.82, 0.12, cherry, 0, t * 0.13);
    w.planter(x, 3.16, 2.31, 2.19, 0.61);
  }
  disc(w, -0.56, 7.18, 1.95, 0.68, 0.22, glass, 8);
  disc(w, -0.56, 7.18, 2.1, 0.45, 0.13, light, 8);
  w.box(-0.56, 3.99, 2.03, 2.18, 3.96, 0.22, canvas);
  w.plate(-0.56, 3.87, 2.16, 1.79, 3.71, teal);
  w.plate(-0.56, 4.62, 2.18, 1.34, 1.27, glass);
  w.box(0.03, 3.55, 2.24, 0.28, 0.22, 0.25, brass);
  if (!travelling) {
    for (let i = 0; i < 5; i++) w.box(-0.56, 1.87 - i * 0.43, 3.11 + 0.47 * i, 2.44, 0.27, 0.54, i % 2 ? cedar : brass);
    for (const s of sides) {
      const x = -0.56 + s * 1.22;
      w.addPipe(
        [
          [x, 3.29, 2.34],
          [x, 1.47, 3.53],
          [x, 0.87, 4.56],
          [x, 0.43, 5.01],
        ],
        0.074,
        5,
        steel
      );
    }
  }
  exhaust(w, 3.12, 6.75, -1.45, 3.96, 0.37);
  for (let i = 0; i < 3; i++) {
    w.drum(4.77, 2.37 + 0.77 * i, 1.19, 0.64, 0.72, cherry);
    w.drum(4.77, 2.73 + 0.77 * i, 1.19, 0.68, 0.13, gold);
  }
  if (travelling) return;
  // A wire runs from the laundry post to the chimney.
  w.box(-4.48, 8.26, -1.45, 0.11, 3.81, 0.11, steel);
  w.box(-0.69, 10.12, -1.45, 7.62, 0.06, 0.06, ink);
  for (const x of [-3.71, -2.37, 1.94]) {
    const cloth = w.vertexCount;
    w.box(x, 9.32, -1.45, 1.11, 1.63, 0.08, x < 0 ? porcelain : gold);
    w.box(x, 8.79, -1.45, 1.12, 0.19, 0.12, cherry);
    w.markSpinRange(cloth, SPIN_PART.PENDULUM, x, 10.12);
  }
}

// The children's unbolted sign goes round on the slatted luggage belt,
// passing an occupied window with each revolution.
function belt(w: Workshop) {
  w.drum(0, 0.55, 0, 4.97, 1.29, iron, 20, 5.32);
  w.drum(0, 1.22, 0, 5.13, 0.21, gold, 20);
  w.drum(0, 1.43, 0, 5.06, 0.24, ink, 20);
  w.course(0, 1.55, 0, 4.12, 1.23, 3.43, 0.52, teal);
  w.course(0, 2.78, 0, 4.01, 1.76, 3.32, 0.68, glass);
  w.course(0, 4.54, 0, 4.76, 0.24, 3.96, 0.81, rust);
  w.vent(0, 4.78, 0, 2.31, 2.56);
  w.mast(1.6, 4.78, 0.82, 2.72);
  for (const x of [-1.27, 0, 1.27]) w.box(x, 3.62, 1.7, 0.12, 1.88, 0.18, brass);
  const start = w.vertexCount;
  for (let i = 0; i < 24; i++) {
    const a = (i * Math.PI) / 12;
    const x = Math.sin(a),
      z = Math.cos(a);
    w.box(x * 4.02, 1.61, z * 4.02, 0.82, 0.12, 1.98, i % 4 ? steel : amber, a);
    if (i % 3 || !i) continue;
    w.box(x * 4.03, 2.13, z * 4.03, 1.54, 0.92, 1.16, i % 2 ? cherry : cedar, a);
    w.box(x * 4.03, 2.17, z * 4.03, 0.24, 0.99, 1.21, i % 2 ? canvas : mint, a);
  }
  w.box(0, 3.33, 4.06, 0.22, 3.38, 0.22, ink);
  w.box(0, 5.39, 4.06, 3.41, 2.12, 0.17, canvas);
  w.box(0, 5.39, 4.06, 3.12, 1.84, 0.22, teal);
  w.box(-0.07, 5.39, 4.06, 2.19, 0.24, 0.29, light);
  for (const s of sides) w.box(0.81, 5.39 + s * 0.29, 4.06, 0.91, 0.24, 0.29, light, 0, -s * 0.77);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
}

// Leave the jacks and quotation rail standing after Coil slips away. The
// back panels fold up against the jambs and the white sheet rolls tight.
function lift(w: Workshop, empty: boolean) {
  w.foot(11.68, 7.38);
  for (const s of sides) {
    const x = 4.91 * s;
    w.course(x, 0.17, 0, 1.54, 1.34, 5.02, 0.33, primer);
    w.box(x, 4.32, 0, 0.79, 6.44, 1.27, rust);
    w.box(x, 4.62, 0.69, 0.33, 5.52, 0.21, steel);
    w.box(x, 2.27, 0, 1.26, 0.66, 2.81, gold);
    w.beam([x, 5.04, 0], [s * 2.87, 7.49, 0], 0.42, iron);
    for (let j = 0; j < 4; j++) {
      const px = empty ? s * 4.95 : s * (0.61 + j * 1.21);
      const z = empty ? -3.17 + j * 0.53 : -3;
      w.box(px, 3.38, z, 1.19, 6.46, 0.24, j % 2 ? copper : cedar, empty ? s * 1.22 : 0);
      w.box(px, 4.43, z, 1.04, 1.73, 0.29, glass, empty ? s * 1.22 : 0);
    }
    for (let j = 0; j < 4; j++) w.box(x, 3.68 + j * 0.65, 0.84, 0.42, 0.24, 0.14, empty ? steel : chase);
  }
  w.box(0, 7.53, 0, 11.32, 0.61, 1.55, iron);
  w.box(0, 7.19, 0.74, 8.78, 0.14, 0.36, empty ? steel : light);
  w.box(0, 2.21, 0.84, 9.61, 0.51, 4.29, steel);
  w.box(0, 2.49, 0.84, 8.85, 0.09, 3.87, ink);
  if (empty) {
    w.addCylinder(0, 2.91, -0.48, 0.38, 0.38, 8.32, 10, { ...porcelain, axis: 'x' });
    for (const s of sides) w.addCylinder(2.32 * s, 2.91, -0.48, 0.42, 0.42, 0.17, 8, { ...primer, axis: 'x' });
    return;
  }
  w.box(0, 2.59, 0.84, 8.45, 0.1, 3.66, porcelain);
  w.addCylinder(0, 3.42, 0.8, 0.37, 0.37, 7.62, 10, { ...ink, axis: 'x' });
  for (const x of [-2.31, -1.57, 1.72]) w.addCylinder(x, 3.42, 0.8, 0.46, 0.46, 0.21, 8, { ...fire, axis: 'x' });
  for (const s of sides) {
    w.addCylinder(s * 3.45, 3.42, 0.8, 0.78, 0.78, 0.45, 10, { ...primer, axis: 'x' });
    w.addCylinder(s * 3.74, 3.42, 0.8, 0.55, 0.55, 0.19, 8, { ...brass, axis: 'x' });
  }
  disc(w, 0, 3.42, 0.83, 0.78, 1.24, iron);
  disc(w, 0, 3.42, 1.48, 0.47, 0.12, rust, 6);
  const tag = w.vertexCount;
  w.box(2.71, 6.57, 0.72, 0.09, 1.47, 0.1, ink);
  w.box(2.71, 5.48, 0.72, 1.42, 1.52, 0.16, canvas);
  for (let j = 0; j < 3; j++) w.plate(2.71, 5.91 - j * 0.41, 0.82, 1.08 - j * 0.24, 0.16, j === 2 ? cherry : ink);
  w.markSpinRange(tag, SPIN_PART.PENDULUM, 2.71, 7.31);
}

function cab(w: Workshop) {
  flatbed(w, 6.42, 4.05, [-1.94, 1.94], gold);
  w.course(0, 2.01, 0, 6.06, 1.04, 3.82, 0.43, rust);
  w.course(0, 3.05, 0, 5.91, 2.09, 3.73, 0.59, glass);
  w.course(0, 5.14, 0, 6.64, 0.35, 4.36, 0.51, cherry);
  w.vent(-1.09, 5.5, -0.46, 2.31, 1.72);
  w.mast(2.37, 5.49, -1.27, 3.25);
  w.box(0, 3.48, 2.07, 1.69, 3.71, 0.19, teal);
  w.plate(0, 4.09, 2.18, 1.36, 1.63, ink);
  w.box(0.56, 2.96, 2.21, 0.33, 0.12, 0.16, brass);
  w.plate(-1.51, 2.53, 1.94, 0.78, 0.96, porcelain);
  for (let i = 0; i < 4; i++) w.box(0, 1.59 - i * 0.47, 2.44 + i * 0.42, 1.86, 0.23, 0.51, i % 2 ? iron : gold);
  w.beam([1.29, 5.31, 1.62], [1.29, 5.31, 2.67], 0.14, steel);
  const horn = w.vertexCount;
  w.box(1.29, 4.88, 2.67, 0.12, 0.89, 0.12, ink);
  w.addCylinder(1.29, 4.11, 2.69, 1, 0.33, 0.94, 10, { ...brass, axis: 'z' });
  disc(w, 1.29, 4.11, 3.17, 0.85, 0.05, ink);
  disc(w, 1.29, 4.11, 3.27, 0.34, 0.22, spark);
  w.markSpinRange(horn, SPIN_PART.PENDULUM, 1.29, 5.31);
}

// The ticket taker keeps a key almost as big as his booth. Four brass
// teeth on the marquee record the animals passed on the way to the exit.
function tickets(w: Workshop) {
  w.foot(6.55, 4.36);
  w.course(0, 0.17, 0, 5.74, 2.01, 3.96, 0.56, cherry);
  w.course(0, 2.18, 0, 5.66, 2.11, 3.79, 0.64, glass);
  w.course(0, 4.29, 0, 6.51, 0.36, 4.65, 0.49, teal);
  w.box(0, 2.22, 2.21, 4.91, 0.21, 0.79, canvas);
  for (let i = 0; i < 4; i++) {
    const x = -1.89 + i * 1.26;
    w.box(x, 4.93, 2.16, 1.21, 0.62, 0.63, primer);
    w.drum(x, 5.64 + i * 0.12, 2.16, 0.14, 1.39 + i * 0.21, brass, 5, 0.57);
    w.box(x, 4.93, 2.49, 0.81, 0.23, 0.11, chase);
  }
  w.box(0, 6.39, 0, 0.24, 3.51, 0.31, iron);
  const key = w.vertexCount;
  disc(w, -1.53, 8.17, 0, 1.33, 0.31, gold, 12);
  disc(w, -1.53, 8.17, 0, 0.71, 0.37, teal);
  w.box(0.94, 8.17, 0, 3.64, 0.46, 0.31, gold);
  for (const x of [1.69, 2.52]) w.box(x, 7.56, 0, 0.41, 0.93, 0.31, amber);
  w.markSpinRange(key, SPIN_PART.RADAR_Y, 0, 0);
}

function menagerie(w: Workshop) {
  for (const s of sides) {
    const x = 3.83 * s,
      camel = s === -1,
      hide = camel ? gold : porcelain;
    for (const side of sides)
      for (const z of [-0.89, 0.89]) {
        const foot = x + side * 2.03;
        w.course(foot, -0.09, z, 1.48, 0.55, 1.51, 0.16, iron);
        w.beam([foot, 0.38, z], [x + side * 1.77, 4.81, z], 0.68, hide);
        w.box(foot, 0.73, z, 0.96, 0.52, 0.95, primer);
        w.box(foot, 1.12, z, 0.81, 0.17, 0.83, chase);
      }
    w.course(x, 4.29, 0, 5.69, 2.13, 3.22, 0.71, hide);
    if (camel) {
      for (const hump of [x - 0.82, x + 1.11]) w.drum(hump, 6.96, 0, 0.64, 1.17, hide, 7, 1.16, 1.18);
    } else {
      w.box(x, 6.37, 0, 2.74, 0.51, 3.61, cherry);
      w.box(x, 5.43, 1.73, 2.61, 1.63, 0.23, teal);
      w.box(x, 5.21, 1.89, 1.25, 1.25, 0.14, gold, 0, Math.PI / 4);
    }
    w.beam([x - s * 2.36, 5.93, -0.86], [x - s * 2.93, 2.08, -1.27], 0.39, cedar);
    w.beam([x + s * 1.93, 5.47, 0], [x + s * 2.94, 8.61, 0.34], camel ? 1.13 : 1.64, hide);
    w.course(x + s * 2.94, 8.1, 0.62, 1.82, 1.76, 2.31, 0.37, hide);
    w.course(x + s * 2.94, 7.76, 2.04, 1.71, 0.89, 1.05, 0.32, copper);
    for (const side of sides) {
      const eye = x + s * 2.94 + side * 0.47;
      disc(w, eye, 9.02, 1.77, 0.41, 0.22, light, 8);
      disc(w, eye, 9.02, 1.92, 0.19, 0.11, ink, 6);
      w.box(eye, 10.15, 0.42, 0.31, 0.95, 0.44, hide, 0, -side * 0.31);
      w.box(eye, 8.24, 2.57, 0.23, 0.13, 0.08, primer);
    }
    w.beam([x + s * 1.54, 6.36, 1.63], [x + s * 1.82, 5.85, 1.63], 0.07, primer);
    w.beam([x + s * 1.82, 5.85, 1.63], [x + s * 1.51, 5.33, 1.63], 0.07, primer);
  }
}

// A slit-scan camera on the photographer's dolly. The print unspools
// through the rollers down to a shallow tray on the ground.
function camera(w: Workshop) {
  flatbed(w, 6.73, 3.29, [-2.21, 2.21], teal);
  for (const s of sides) {
    w.beam([s * 2, 2.01, 0], [0, 4.09, 0], 0.23, brass);
    w.beam([s * 1.76, 5.36, 0], [s * 1.44, 7.17, 0], 0.25, steel);
    const x = 1.45 * s;
    disc(w, x, 7.44, 0, 1.41, 0.91, ink, 16);
    const reel = w.vertexCount;
    for (let i = 0; i < 5; i++) {
      const a = (i * Math.PI * 2) / 5;
      disc(w, x + Math.sin(a) * 0.83, 7.44 + Math.cos(a) * 0.83, 0.49, 0.33, 0.14, i ? steel : amber, 6);
    }
    w.markSpinRange(reel, SPIN_PART.TURBINE_Z, x, 7.44);
    disc(w, x, 7.44, 0.55, 0.24, 0.23, rust, 6);
  }
  w.course(0, 3.44, 0, 4.65, 2.49, 2.31, 0.33, copper);
  disc(w, 0, 4.7, 1.36, 1.17, 0.94, ink, 14);
  disc(w, 0, 4.7, 1.92, 0.91, 0.26, brass, 14);
  disc(w, 0, 4.7, 2.11, 0.69, 0.16, glass, 12);
  w.box(0, 4.72, 2.22, 0.19, 1.17, 0.12, spark);
  w.box(-1.73, 5.23, 1.21, 0.93, 0.81, 0.23, { ...light, blinkMode: BLINK_MODE.BEACON_40CPM });
  w.addCylinder(0, 2.26, 1.42, 0.34, 0.34, 4.62, 8, { ...iron, axis: 'x' });
  w.box(0, 2.18, 2.05, 4.02, 0.27, 1.3, porcelain);
  w.box(0, 1.21, 2.67, 4.02, 2.16, 0.11, porcelain);
  w.plate(0, 1.28, 2.74, 3.63, 1.61, teal);
  for (let i = 0; i < 3; i++) w.plate(-0.35 + i * 0.81, 0.98, 2.77, 0.67, 1.04 - i * 0.23, glass);
  disc(w, 1.21, 1.74, 2.78, 0.28, 0.08, light);
  w.plate(-1.15, 1.11, 2.77, 0.12, 0.75, primer);
  disc(w, -1.15, 1.53, 2.82, 0.41, 0.13, lime, 8);
  w.box(0, 0.11, 2.74, 4.69, 0.41, 2.01, ink);
  w.plate(0, 0.33, 2.74, 4.12, 1.65, mint, true);
}

function horizon(w: Workshop) {
  flatbed(w, 11.76, 3.51, [-4.72, -2.91, 2.91, 4.72], rust);
  for (const s of sides) {
    w.box(5.44 * s, 6, 0, 0.36, 8.12, 0.45, iron);
    w.beam([s * 5.44, 5.88, 0], [s * 5.44, 2.09, -1.66], 0.17, steel);
    w.box(s * 5.44, 10.29, 0, 0.31, 0.54, 0.32, beacon);
  }
  w.addCylinder(0, 9.83, 0, 0.39, 0.39, 11.55, 10, { ...gold, axis: 'x' });
  const curtain = w.vertexCount;
  w.box(0, 6.07, 0, 10.39, 7.21, 0.16, teal);
  disc(w, 3.17, 8.03, 0.11, 1.15, 0.14, light, 16);
  w.plate(0, 3.61, 0.1, 10.33, 2.12, leaf);
  for (let i = 0; i < 3; i++) {
    const x = -0.91 + i * 1.82;
    w.plate(x, 5.18, 0.22, 1.54, 3.65 - i * 0.79, glass);
    for (let j = 0; j < 3; j++) w.plate(x, 4.76 + 0.61 * j, 0.24, 1.04, 0.22, amber);
  }
  w.box(-3.45, 4.92, 0.17, 0.29, 3.82, 0.13, primer);
  for (const s of sides) {
    disc(w, -3.45 + s * 0.51, 6.86 + s * 0.42, 0.21, 1.17, 0.19, lime, 8);
    for (let i = 0; i < 3; i++)
      disc(w, -3.45 + s * (0.29 + i * 0.39), 6.48 + s * (0.41 + i * 0.34), 0.37, 0.19, 0.13, cherry, 6);
  }
  // Garden side of the curtain.
  for (let i = -6; i <= 6; i++) {
    const x = i * 0.79;
    w.box(x, 4.59, -0.14, 0.61, 3.97, 0.13, canvas);
    w.box(x, 6.57, -0.14, 0.45, 0.45, 0.13, canvas, 0, Math.PI / 4);
  }
  for (const y of [3.35, 5.38]) w.box(0, y, -0.27, 10.29, 0.36, 0.16, porcelain);
  w.box(0, 2.48, 0, 10.52, 0.21, 0.44, brass);
  w.markSpinRange(curtain, SPIN_PART.BOB_Y, 0, 0);
}

// The same toll islands grow a two-storey deed office right across the
// carriageway. The old paper roll is still feeding the street from above.
function frontage(w: Workshop, office: boolean) {
  for (const s of sides) {
    const x = s * 5.95;
    w.course(x, -0.11, 0, 4.07, 0.64, 8.63, 1.29, iron);
    w.course(x, 0.53, 0, 3.56, 2.23, 4.81, 0.57, office ? teal : cherry);
    w.course(x, 2.76, 0, 3.4, 1.91, 4.82, 0.61, glass);
    w.course(x, 4.67, 0, 3.91, 0.25, 5.43, 0.53, canvas);
    w.box(x, 3.53, 2.45, 0.17, 2.14, 0.12, brass);
    w.box(x, 2.71, 2.62, 2.74, 0.21, 0.64, steel);
    for (const z of [-2.24, 2.24]) w.beam([x, 4.71, z], [x * 0.71, 6.81, z], 0.46, gold);
    w.box(x, 1.39, 3.51, 1.05, 1.82, 0.76, primer);
    w.box(x, 1.84, 3.94, 0.81, 0.36, 0.13, s < 0 ? mint : fire);
    if (!office) {
      const arm = w.vertexCount;
      w.beam([x, 1.81, 3.39], [s * 2.21, 5.96, 3.39], 0.31, porcelain);
      for (let i = 1; i <= 5; i++)
        w.box(x - s * i * 0.67, 1.81 + i * 0.74, 3.39, 0.34, 0.48, 0.34, cherry, 0, s * 0.73);
      w.markSpinRange(arm, SPIN_PART.PENDULUM, x, 1.81);
    }
  }
  w.course(0, 6.65, 0, 16.68, 0.63, 6.73, 0.81, iron);
  w.course(0, 7.28, 0, 16.41, 0.39, 6.44, 0.81, gold);
  for (let i = -8; i <= 8; i++) w.plate(i * 0.84, 6.97, 3.38, 0.61, 0.32, i % 3 ? chase : light);
  if (!office) {
    for (const s of sides) w.cells(4.73 * s, 7.67, 0, 5.69, 3.81, 6);
    w.mast(0, 7.67, 0, 3.15);
    return;
  }
  for (let i = 0; i < 2; i++) {
    const y = 7.67 + i * 2.71;
    w.course(0, y, 0, 15.52, 2.39, 5.93, 0.41, glass);
    w.course(0, y + 2.39, 0, 15.86, 0.32, 6.2, 0.53, canvas);
    for (let j = -6; j <= 6; j++) {
      w.plate(j * 1.07, y + 1.34, 2.98, 0.92, 1.54, (j + i) % 3 ? ink : amber);
      w.box(j * 1.07, y + 0.43, 3.14, 0.99, 0.16, 0.52, steel);
    }
  }
  w.vent(-4.66, 13.09, 0, 3.26, 3.2);
  w.mast(6.79, 13.09, -1.61, 3.41);
  w.box(2.71, 13.91, 1.45, 3.94, 1.74, 2.78, teal);
  w.addCylinder(2.71, 14.96, 1.45, 1.13, 1.13, 3.01, 12, { ...porcelain, axis: 'x' });
  const paper = w.vertexCount;
  w.box(2.71, 14.22, 3.08, 2.82, 0.09, 1.76, porcelain);
  w.box(2.71, 10.67, 3.93, 2.82, 7.12, 0.09, porcelain);
  for (let i = 0; i < 11; i++)
    w.plate(2.71, 13.57 - i * 0.51, 4, i % 4 ? 1.84 : 2.43, i % 4 ? 0.13 : 0.26, i % 4 ? ink : cherry);
  w.markSpinRange(paper, SPIN_PART.BOB_Y, 0, 0);
}

function pump(w: Workshop) {
  w.course(0, 0, 0, 2.94, 0.21, 1.49, 0.28, steel);
  w.course(-0.31, 0.21, 0, 1.49, 1.97, 1.16, 0.14, cherry);
  w.course(-0.31, 2.18, 0, 1.79, 1.47, 1.24, 0.26, porcelain);
  w.plate(-0.31, 2.89, 0.64, 1.19, 0.86, ink);
  for (let i = -1; i <= 1; i++) w.plate(-0.31 + i * 0.33, 2.89, 0.66, 0.19, 0.49, i === 1 ? spark : mint);
  w.addPipe(
    [
      [0.44, 3.31, 0],
      [1.17, 2.87, 0],
      [1.24, 0.61, 0],
      [0.86, 0.39, 0.1],
      [0.6, 0.78, 0.13],
      [0.57, 1.7, 0.18],
    ],
    0.11,
    6,
    ink
  );
  w.box(0.51, 1.73, 0.21, 0.23, 0.69, 0.34, gold, 0, 0.33);
}

function spares(w: Workshop) {
  for (let i = 0; i < 3; i++) w.drum(-0.57, 0.21 + i * 0.48, 0, 0.97, 0.43, ink, 10);
  w.drum(-0.57, 1.43, 0, 0.56, 0.12, steel);
  w.drum(-0.57, 1.53, 0, 0.29, 0.16, primer);
  w.box(0.98, 0.57, 0.3, 1.09, 1.18, 1.29, rust);
  w.box(0.98, 1.19, 0.3, 1.14, 0.12, 1.34, gold);
  w.box(0.98, 1.39, 0.3, 0.71, 0.28, 0.16, iron);
  w.plate(0.98, 0.78, 0.96, 0.68, 0.26, amber);
}

function ramp(w: Workshop) {
  for (const s of sides) {
    const x = s * 2.5;
    w.box(x, 0.021, 0, 3.07, 0.16, 7.93, iron);
    for (let i = -4; i <= 4; i++) w.plate(x, 0.11, i * 0.85, 2.76, 0.35, i % 4 ? steel : chase, true);
    for (const t of sides) w.box(x + t * 1.49, 0.16, 0, 0.11, 0.15, 7.91, gold);
  }
}

// Salvaged windpump beside the sand verge. The orange vane lets the
// drivers check the wind from a moving cab.
function windpump(w: Workshop) {
  for (const s of sides) {
    for (const z of sides) {
      w.course(2.43 * s, -0.1, 1.59 * z, 1.31, 0.52, 1.37, 0.26, iron);
      w.beam([2.43 * s, 0.42, 1.59 * z], [s * 0.41, 10.69, 0.51 * z], 0.24, copper);
    }
    for (let i = 0; i < 3; i++)
      w.beam(
        [s * (2.43 - i * 0.53), 0.43 + i * 2.71, 1.59 - i * 0.29],
        [-s * (1.9 - i * 0.53), 3.14 + i * 2.71, 1.3 - i * 0.29],
        0.11,
        steel
      );
  }
  w.box(0, 7.37, 0, 3.51, 0.32, 2.52, gold);
  w.drum(0, 1.37, 0, 1.45, 2.92, teal, 10, 1.71);
  w.drum(0, 2.82, 0, 1.54, 0.27, brass, 10);
  w.box(0, 5.11, 0, 0.23, 4.37, 0.31, steel);
  w.box(0, 10.56, 0, 1.47, 1.38, 2.12, iron);
  disc(w, 0, 10.61, 1.11, 0.58, 1.14, rust);
  const blades = w.vertexCount;
  for (let i = 0; i < 9; i++) {
    const a = (i * Math.PI * 2) / 9;
    const x = Math.sin(a),
      y = Math.cos(a);
    w.box(x * 1.25, 10.61 + y * 1.25, 1.74, 0.11, 2.42, 0.14, steel, 0, -a);
    w.box(x * 2.21, 10.61 + y * 2.21, 1.88, 0.81, 1.82, 0.23, i % 3 ? porcelain : rust, 0, 0.21 - a);
    w.box(x * 3.09, 10.61 + y * 3.09, 1.88, 0.82, 0.14, 0.24, i % 3 ? copper : light, 0, 0.21 - a);
  }
  w.markSpinRange(blades, SPIN_PART.TURBINE_Z, 0, 10.61);
  disc(w, 0, 10.61, 1.95, 0.53, 0.81, amber);
}

// The wages office hands out three brand-new front doors and a box of
// burnt-sugar tins. One coin rolls loose in the window above them.
function doors(w: Workshop) {
  flatbed(w, 11.69, 4.57, [-4.66, -2.87, 2.87, 4.66], copper);
  w.box(0, 4.39, -0.61, 10.87, 4.76, 2.72, primer);
  w.box(0, 6.97, -0.21, 11.83, 0.44, 4.41, cherry);
  for (let i = -1; i <= 1; i++) {
    const x = i * 3.46;
    w.box(x, 4.29, 0.92, 3.09, 4.57, 0.43, canvas);
    w.box(x, 4.13, 1.21, 2.66, 4.25, 0.27, i === 1 ? rust : i ? teal : cherry);
    w.plate(x, 5.09, 1.36, 2.19, 1.56, glass);
    for (let j = 0; j < i + 2; j++) w.plate(x + (j - (i + 1) * 0.5) * 0.44, 5.09, 1.39, 0.21, 0.78, light);
    w.box(x, 3.69, 1.42, 1.07, 0.31, 0.25, brass);
    w.plate(x, 3.69, 1.56, 0.86, 0.14, ink);
    disc(w, x + 0.87, 3.26, 1.45, 0.21, 0.26, gold, 8);
    for (let j = 0; j < 3; j++) {
      w.drum(x - 0.76, 0.32 + j * 0.62, 2.98, 0.69, 0.53, teal, 8);
      w.drum(x - 0.76, 0.61 + j * 0.62, 2.98, 0.72, 0.12, brass, 8);
    }
  }
  w.box(0, 7.57, 0, 0.46, 0.81, 0.42, steel);
  const coin = w.vertexCount;
  disc(w, 0, 9.24, 0, 1.54, 0.36, gold, 14);
  disc(w, 0, 9.24, 0, 1.26, 0.47, brass, 14);
  w.box(0, 9.24, 0, 0.82, 0.82, 0.51, amber, 0, Math.PI / 4);
  w.markSpinRange(coin, SPIN_PART.RADAR_Y, 0, 0);
}

function canteen(w: Workshop) {
  w.foot(6.81, 4.64);
  w.box(0, 1.18, -1.41, 5.97, 2.14, 1.36, teal);
  w.box(0, 1.03, 1.34, 5.51, 1.79, 1.27, cherry);
  w.box(0, 1.96, 1.34, 5.87, 0.26, 1.58, canvas);
  for (const s of sides) {
    w.box(s * 2.79, 2.57, -1.28, 0.17, 4.91, 0.21, steel);
    w.beam([s * 2.79, 2.84, -1.28], [s * 2.79, 4.01, 2.26], 0.17, brass);
    w.drum(s * 1.99, 2.39, 1.21, 0.62, 0.63, iron);
    w.drum(s * 1.99, 2.77, 1.21, 0.53, 0.17, brass);
    w.drum(s * 1.99, 2.93, 1.21, 0.17, 0.19, primer);
  }
  for (let i = -4; i <= 4; i++) {
    const x = i * 0.74;
    w.box(x, 4.57, 0.17, 0.74, 0.19, 4.91, i % 2 ? teal : canvas, 0, 0, 0.27);
    w.box(x, 3.76, 2.49, 0.72, 0.39, 0.16, i % 2 ? teal : gold);
    w.plate(x, 3.76, 2.58, 0.28, 0.14, chase);
    if (i % 2) continue;
    w.drum(i * 0.49, 2.64, -1.21, 0.34, 0.82, i === 0 ? rust : amber, 6);
    w.drum(i * 0.49, 3.11, -1.21, 0.28, 0.13, porcelain, 6);
  }
  for (let i = -1; i <= 1; i++) w.drum(i * 0.71, 2.23, 1.47, 0.32, 0.28, porcelain, 8, 0.17);
}

function fitter(w: Workshop) {
  disc(w, 0.63, 0.94, 0, 0.96, 0.83, ink, 10);
  disc(w, 0.63, 0.94, 0.48, 0.54, 0.19, copper, 8);
  disc(w, 0.63, 0.94, 0.62, 0.32, 0.14, steel, 6);
  w.box(-0.94, 0.29, 0.19, 0.61, 0.55, 1.15, iron);
  w.box(-0.89, 0.46, 0.85, 0.54, 0.91, 0.46, primer);
  w.box(-0.88, 1.1, 0.21, 0.83, 1.02, 0.61, teal, 0, -0.24);
  w.box(-0.68, 1.72, 0.24, 0.61, 0.61, 0.57, ink);
  w.box(-0.43, 1.79, 0.38, 0.22, 0.21, 0.47, mint);
  w.drum(-0.68, 2.07, 0.21, 0.37, 0.24, gold, 6, 0.55);
  const arm = w.vertexCount;
  w.beam([-0.83, 1.32, 0.57], [-0.42, 1.08, 0.83], 0.27, teal);
  w.beam([-0.42, 1.08, 0.83], [0.17, 0.87, 0.77], 0.23, brass);
  w.box(0.27, 0.91, 0.76, 0.69, 0.14, 0.14, ink, 0, 0.09);
  w.markSpinRange(arm, SPIN_PART.PENDULUM, 0.63, 0.94);
  disc(w, 0.63, 0.94, 0.77, 0.12, 0.08, spark, 6);
}

function post(w: Workshop) {
  w.drum(0, 0.29, 0, 0.39, 0.63, iron, 6, 0.91);
  w.box(0, 1.13, 0, 0.26, 1.54, 0.31, steel);
  w.course(0, 1.84, 0, 2.53, 1.12, 1.22, 0.21, teal);
  w.plate(0, 2.46, 0.63, 1.91, 0.37, ink);
  w.plate(0, 2.47, 0.65, 1.67, 0.12, amber);
  w.box(1.31, 2.92, 0, 0.12, 1.41, 0.14, brass);
  w.box(1.23, 3.61, 0, 0.76, 0.47, 0.13, cherry);
  w.box(-0.44, 0.39, 0.88, 1.52, 0.82, 0.82, cedar);
  w.box(-0.44, 0.39, 0.88, 0.21, 0.89, 0.87, canvas);
}

// The district fronts face +Z. For a moving unit the front axle points
// down +Z instead, with the same scale and pivot as a convoy Tow-Rig.
export function buildRoadHome(key: 'house' | 'sunday' | 'school') {
  const frame = new Workshop();
  const body = new Workshop();
  const build = { house, sunday, school }[key];
  build(frame, true);
  body.merge(frame, { rot: [0, -Math.PI / 2, 0], scale: key === 'house' ? 0.28 : 0.25 });
  return body.model('campaign_road_' + key);
}

export const rustbornWorks: Record<string, (w: Workshop) => void> = {
  doors,
  windpump,
  canteen,
  fitter,
  post,
  sunday,
  school,
  dynamo,
  magnet,
  house,
  belt,
  cab,
  tickets,
  menagerie,
  camera,
  horizon,
  pump,
  spares,
  ramp,
  lift: (w) => lift(w, false),
  emptyLift: (w) => lift(w, true),
  toll: (w) => frontage(w, false),
  office: (w) => frontage(w, true),
};
