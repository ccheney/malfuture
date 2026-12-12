import type { CpuMesh, ModelMap } from '../models.js';
import { Workshop, paint, ink, iron, steel, hull, trim, primary, secondary, type Paint } from './workshop.js';

const brake = paint([1, 0.058, 0.068], 1.18),
  windowGlass = paint([0.036, 0.115, 0.177], 0, 0, 0.42);
const sheen = paint([0.168, 0.387, 0.491], 0, 0, 0.44),
  tire = paint([0.042, 0.051, 0.08]);
const piping = paint([0.982, 0.766, 0.326], 0.08, 3),
  pipingCool = paint([0.195, 0.78, 0.88], 0.095, 4);

type Point = [number, number, number];
type Section = [z: number, centerX: number, halfWidth: number, base: number, ridge: number, roofWidth: number];

// A continuous skin links the cross sections of the chassis, canopy or fins.
// All vehicles face +Z. The four district masks style the panels, pinstripes
// and lamps at draw time, across all ten liveries in a single batch.
function shell(
  m: Workshop,
  sections: Section[],
  side: Paint,
  shoulder: Paint,
  roof: Paint,
  ends: Paint,
  openBase = false
) {
  const rings = sections.map(([z, x, r, y, h, w]): Point[] => [
    [x - r * 0.79, y, z],
    [x + r * 0.79, y, z],
    [x + r, y + (h - y) * 0.32, z],
    [x + r * 0.954, y + (h - y) * 0.738, z],
    [x + w, h, z],
    [x - w, h, z],
    [x - r * 0.954, y + (h - y) * 0.738, z],
    [x - r, y + (h - y) * 0.32, z],
  ]);
  const finishes = [ink, iron, side, shoulder, roof, shoulder, side, iron];
  for (let k = 0; k < rings.length - 1; k++) {
    const a = rings[k],
      b = rings[k + 1];
    for (let i = openBase ? 1 : 0; i < 8; i++) {
      const j = (i + 1) % 8;
      m.addQuad(a[i], a[j], b[j], b[i], finishes[i]);
    }
  }
  const back = rings[0],
    front = rings[rings.length - 1];
  for (let i = 1; i < 7; i++) {
    m.addTriangle(front[0], front[i], front[i + 1], null, null, null, ends);
    m.addTriangle(back[0], back[i + 1], back[i], null, null, null, ends);
  }
}

// Lamps line up with the two FX trail origins on each end of a vehicle.
function lamps(m: Workshop, side: number, y: number, nose: number, rear: number, tailSide = side) {
  for (const sign of [-1, 1]) {
    m.box(sign * side, y, nose, 39, 14, 10, secondary);
    m.box(sign * tailSide, y, -rear, 35, 13, 10, brake);
  }
}

function skyCab(m: Workshop) {
  // Bow, flared shoulder, and recessed rear deck.
  shell(
    m,
    [
      [-226, 0, 72, -28, 31, 52],
      [-134, 0, 88, -33, 36, 62],
      [79, 0, 73, -29, 32, 51],
      [240, 0, 69, -15, 24, 48],
    ],
    hull,
    trim,
    hull,
    ink
  );
  shell(
    m,
    [
      [-164, 0, 55, 21, 38, 42],
      [-69, 0, 58, 24, 73, 37],
      [48, 0, 56, 24, 73, 34],
      [158, 0, 43, 21, 34, 29],
    ],
    windowGlass,
    sheen,
    windowGlass,
    iron,
    true
  );
  m.plate(0, 73.6, -10, 58, 105, trim, true);
  m.plate(0, 74.4, -10, 19, 105, piping, true);
  m.addQuad([-34, 73.6, 49], [-20, 73.6, 49], [23, 34.7, 158], [16, 34.7, 158], sheen, [0, 1, 0]);
  m.addQuad([-14, 73.6, 49], [-9, 73.6, 49], [29, 34.7, 158], [26, 34.7, 158], sheen, [0, 1, 0]);
  // Swept outriggers with a contrasting inlay and forward running lights.
  for (const s of [-1, 1]) {
    shell(
      m,
      [
        [-221, s * 77, 16, -22, 25, 10],
        [-114, s * 85, 21, -42, 35, 12],
        [143, s * 74, 16, -23, 17, 8],
      ],
      trim,
      hull,
      trim,
      iron
    );
    m.addQuad([s * 80, 35.5, -114], [s * 88, 35.5, -114], [s * 77, 17.5, 138], [s * 69, 17.5, 138], primary, [0, 1, 0]);
    m.addQuad([s * 92, 30, -118], [s * 79, 28, -118], [s * 89, 67, -224], [s * 96, 61, -224], piping, [0, 1, 0]);
    m.addTriangle([s * 89, 67, -224], [s * 79, 28, -118], [s * 78, 17, -217], null, null, null, hull, [-s, 0, 0]);
    m.addTriangle([s * 96, 61, -224], [s * 92, 30, -118], [s * 91, 12, -217], null, null, null, trim, [s, 0, 0]);
    m.addQuad([s * 89, 67, -224], [s * 96, 61, -224], [s * 91, 12, -217], [s * 78, 17, -217], ink, [0, 0, -1]);
    m.addQuad([s * 46, 32, -221], [s * 23, 32, -221], [s * 23, 34.6, -171], [s * 46, 34.6, -171], iron, [0, 1, 0]);
  }
  for (let i = 0; i < 4; i++) m.plate(0, 32.8 + i * 0.62, -216 + i * 11, 89, 4, steel, true);
  m.addQuad([-12, 28.7, 158], [12, 28.7, 158], [5, 24.6, 238], [-5, 24.6, 238], pipingCool, [0, 1, 0]);
  lamps(m, 51, 15, 245, 230, 66);
}

function coupe(m: Workshop) {
  shell(
    m,
    [
      [-205, 0, 81, 25, 82, 72],
      [-136, 0, 91, 21, 87, 74],
      [108, 0, 90, 25, 84, 71],
      [205, 0, 79, 32, 79, 62],
    ],
    hull,
    trim,
    hull,
    ink
  );
  shell(
    m,
    [
      [-151, 0, 71, 73, 88, 64],
      [-85, 0, 72, 78, 125, 52],
      [30, 0, 69, 78, 125, 53],
      [114, 0, 67, 78, 85, 61],
    ],
    windowGlass,
    sheen,
    windowGlass,
    iron,
    true
  );
  m.box(0, 125, -27, 105, 9, 116, hull);
  m.plate(0, 130, -27, 78, 79, windowGlass, true);
  m.addQuad([6, 125.8, 30], [19, 125.8, 30], [60, 85.8, 114], [49, 85.8, 114], sheen, [0, 1, 0]);
  m.addQuad([-6, 125.8, 30], [-1, 125.8, 30], [44, 85.8, 114], [38, 85.8, 114], sheen, [0, 1, 0]);
  for (let i = 0; i < 3; i++) m.plate(0, 83.5 + i, -198 + i * 14, 108, 6, iron, true);
  for (const s of [-1, 1]) {
    for (const z of [-131, 132]) {
      // Each tire has a single exposed cap, with a painted hub inset.
      m.addPrism(s * 78, 33, z, 6, 33, 33, 32, { ...tire, axis: 'x', capTop: s === 1, capBottom: s === -1 });
      const x = s * 95;
      for (let j = 0; j < 6; j++) {
        const a = (j * Math.PI) / 3,
          b = ((j + 1) * Math.PI) / 3;
        m.addTriangle(
          [x, 33, z],
          [x, 33 + 18 * Math.cos(a), z + 18 * Math.sin(a)],
          [x, 33 + 18 * Math.cos(b), z + 18 * Math.sin(b)],
          null,
          null,
          null,
          j % 2 === 0 ? trim : steel,
          [s, 0, 0]
        );
      }
    }
    m.addQuad([s * 92, 48, -100], [s * 92, 59, -99], [s * 91, 65, 99], [s * 91, 54, 99], piping, [s, 0, 0]);
    m.addQuad(
      [s * 38, 84.7, 113],
      [s * 53, 84.7, 113],
      [s * 45, 79.8, 204],
      [s * 37, 79.8, 204],
      pipingCool,
      [0, 1, 0]
    );
    m.box(s * 79, 87, 58, 25, 12, 20, trim);
  }
  m.plate(0, 48, 206, 91, 12, iron);
  lamps(m, 56, 68, 207, 205);
}

function courier(m: Workshop) {
  for (const s of [-1, 1]) {
    m.box(16 * s, 8, 5 - s * 12, 23, 16, 32, ink);
    m.addPrism(16 * s, 46, -s * 12, 5, 13, 10, 67, { ...iron, capTop: false, capBottom: false, topOffsetZ: s * 12 });
    // Arm swing opposes the stride.
    m.addPrism(43 * s, 133, s * 15, 5, 15, 12, 58, { ...hull, topOffsetX: -s * 6, topOffsetZ: -s * 18 });
    m.drum(43 * s, 104, s * 15, 11, 12, ink, 5);
  }
  // A rain cape flares below the waist. The two fabric bands take on
  // district colors but stay much dimmer than the illuminated pack tab.
  m.addPrism(0, 99, -3, 8, 29, 42, 53, { ...hull, capTop: false, aspectZ: 0.729 });
  m.addPrism(0, 83, -3, 8, 40, 42, 7, { ...piping, capTop: false, capBottom: false, aspectZ: 0.735 });
  m.drum(0, 148, 0, 40, 53, hull, 8, 29, 0.677);
  m.drum(0, 174, 0, 37, 13, trim, 8, 41, 0.699);
  m.addQuad([-22, 170, 23], [-16, 170, 24], [3, 146, 26], [-4, 146, 26], pipingCool, [0, 0, 1]);
  m.addQuad([-4, 146, 26], [3, 146, 26], [23, 121, 14], [16, 121, 16], pipingCool, [0, 0, 1]);
  m.box(0, 146, 26, 10, 8, 3, steel);
  m.course(0, 115, -36, 54, 52, 34, 7, trim);
  m.addQuad([-19, 141, -54], [-19, 155, -54], [19, 155, -54], [19, 141, -54], ink);
  m.addQuad([-11, 145, -55], [-11, 151, -55], [11, 151, -55], [11, 145, -55], primary);
  for (const x of [-16, 16])
    m.addQuad([x - 2, 115, -54], [x - 2, 140, -54], [x + 2, 140, -54], [x + 2, 115, -54], iron);
  // Faceted hood, protruding brim and wraparound glasses.
  m.addPrism(0, 198, -3, 8, 29, 24, 37, { ...hull, capTop: false, capBottom: false, aspectZ: 0.958 });
  m.drum(0, 223, -3, 18, 14, trim, 8, 29, 0.958);
  m.box(0, 201, 21, 45, 17, 12, windowGlass);
  m.plate(1, 203, 27.5, 31, 5, secondary);
  m.box(0, 215, 22, 49, 6, 18, piping);
}

export function detailTraffic(models: ModelMap<CpuMesh>): void {
  // Dimensions above are in thousandths of a world unit to keep the
  // miniature model coordinates legible. Scale once at asset build time.
  for (const [id, draw] of [
    ['hoverCar', skyCab],
    ['groundCar', coupe],
    ['civilian', courier],
  ] as const) {
    const source = new Workshop(),
      body = new Workshop();
    draw(source);
    body.merge(source, { scale: 0.001 });
    models[id] = body.model(id);
  }
}
