import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import {
  type Workshop,
  type Paint,
  paint,
  amber,
  beacon,
  brass,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  porcelain,
  steel,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const rust = paint([0.82, 0.31, 0.089]),
  tomato = paint([0.8, 0.103, 0.049]),
  mustard = paint([0.97, 0.59, 0.071]);
const oxblood = paint([0.37, 0.081, 0.075]),
  cream = paint([0.97, 0.84, 0.59]),
  apricot = paint([1, 0.43, 0.18]);
const peacock = paint([0.025, 0.38, 0.41]),
  petrol = paint([0.05, 0.18, 0.23]),
  denim = paint([0.17, 0.29, 0.48]);
const cold = paint([0.19, 0.86, 1], 1.03),
  coral = paint([1, 0.22, 0.13], 1.22),
  lemon = paint([1, 0.8, 0.17], 0.82);
const chase = { ...amber, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };

// Five rows of lamps, packed left to right in three bits (five for M, N
// and W). Coalesce adjacent lamps into strips so a sign costs only faces.
const letters: Record<string, number[]> = {
  A: [7, 5, 7, 5, 5],
  B: [6, 5, 6, 5, 6],
  C: [7, 4, 4, 4, 7],
  D: [6, 5, 5, 5, 6],
  E: [7, 4, 6, 4, 7],
  F: [7, 4, 6, 4, 4],
  G: [7, 4, 5, 5, 7],
  I: [7, 2, 2, 2, 7],
  L: [4, 4, 4, 4, 7],
  M: [17, 27, 21, 17, 17],
  N: [17, 25, 21, 19, 17],
  O: [7, 5, 5, 5, 7],
  P: [7, 5, 7, 4, 4],
  S: [7, 4, 7, 1, 7],
  T: [7, 2, 2, 2, 2],
  U: [5, 5, 5, 5, 7],
  W: [17, 17, 21, 21, 10],
  2: [7, 1, 7, 4, 7],
  4: [5, 5, 7, 1, 1],
};
function sign(w: Workshop, text: string, x: number, y: number, z: number, unit: number, mat: Paint, vertical = false) {
  const widths = [...text].map((c) => (letters[c][0] > 7 ? 5 : 3));
  const length = widths.reduce((sum, n) => sum + n + 1, -1);
  let left = -length / 2;
  for (let i = 0; i < text.length; i++) {
    const width = widths[i];
    const center = vertical ? (text.length - 1 - i * 2) * 3 : 0;
    const glyph = letters[text[i]];
    for (let row = 0; row < 5; row++) {
      const on = (j: number) => j < width && (glyph[row] & (1 << (width - 1 - j))) !== 0;
      for (let j = 0; j < width;) {
        if (!on(j)) {
          j++;
          continue;
        }
        const start = j;
        while (on(j)) j++;
        const u = (vertical ? -width / 2 : left) + (j + start) / 2;
        w.plate(x + unit * u, y + (center + 2 - row) * unit, z, (j - start) * unit, unit, mat);
      }
    }
    left += width + 1;
  }
}

// Flat light strips face both streets and the alleys between lots.
function panes(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  width: number,
  depth: number,
  n: number,
  lit: Paint,
  h = 1
) {
  for (const s of sides) {
    for (let i = 0; i < n; i++) {
      const u = (i + 0.5) / n - 0.5,
        m = (i + (s > 0 ? 1 : 0)) % 3 ? ink : lit;
      const px = x + u * width,
        pz = z + depth * s;
      w.addQuad(
        [px - (width * 0.38 * s) / n, y, pz],
        [px + (width * 0.38 * s) / n, y, pz],
        [px + (width * 0.38 * s) / n, y + h, pz],
        [px - (width * 0.38 * s) / n, y + h, pz],
        m
      );
    }
  }
}

function hatch(w: Workshop, x: number, y: number, z: number, col: Paint) {
  w.box(x, y + 1.02, z, 1.53, 2.04, 0.19, ink);
  w.plate(x, y + 1.13, z + 0.11, 1.22, 1.72, col);
  w.plate(x, y + 1.43, z + 0.14, 0.93, 0.71, glass);
  w.box(x, y + 2.18, z + 0.2, 1.82, 0.17, 0.72, brass);
}

// Salt Highway distillery. Three different tank heads and the illuminated
// transfer lines are the first things to clear the dust on the approach.
function distillery(w: Workshop) {
  w.course(0, -0.24, 0, 13.9, 0.88, 11.92, 1.73, iron);
  w.course(0, 0.64, -0.12, 13.47, 4.21, 10.23, 1.09, copper);
  w.course(0, 4.85, -0.12, 13.81, 0.49, 10.92, 1.36, mustard);
  panes(w, 0, 2.82, -0.12, 10.9, 5.14, 9, amber, 1.24);
  hatch(w, 0, 0.64, 5, peacock);
  for (const s of sides) {
    const x = 4.54 * s,
      h = s < 0 ? 10.22 : 13.64;
    w.drum(x, 5.34 + h / 2, -1.06, 2.19, h, s < 0 ? peacock : rust, 9);
    w.drum(x, 5.34 + h + 0.78, -1.06, 1.04, 1.56, steel, 9, 2.19);
    for (let i = 0; i < 3; i++) w.drum(x, 6.1 + i * h * 0.41, -1.06, 2.38, 0.48, i === 2 ? cream : iron, 9);
    w.drum(x, h + 7.97, -1.06, 0.62, 2.17, iron, 7);
    w.drum(x, h + 9.05, -1.06, 0.76, 0.18, coral, 7);
    w.addPipe(
      [
        [x, 5.28, 3.41],
        [x, 9.12, 3.41],
        [1.48 * s, 12.28, 3.41],
        [1.48 * s, 14.62, 2.66],
      ],
      0.43,
      6,
      brass
    );
    w.box(x, 7.13, 3.86, 0.24, 3.29, 0.18, lemon);
    w.box(6.76 * s, 2.76, 0, 0.19, 2.42, 6.73, ink);
    for (let i = -3; i <= 3; i++) {
      const X = 6.89 * s,
        z = i * 0.92;
      w.addQuad(
        [X, 1.76, z + s * 0.19],
        [X, 1.76, z - s * 0.19],
        [X, 3.76, z - s * 0.19],
        [X, 3.76, z + s * 0.19],
        i % 2 ? steel : amber
      );
    }
    w.beam([s * 4.42, 8.91, -2.59], [s * 1.34, 18.42, -2.82], 0.44, steel);
  }
  w.drum(0, 13.66, -0.82, 2.72, 16.65, oxblood, 12, 3.05);
  for (let i = 0; i < 5; i++) w.drum(0, 6.5 + i * 3.59, -0.82, 3.07, 0.41, i % 2 ? iron : rust, 12);
  w.drum(0, 22, -0.82, 3.07, 0.53, cream, 12);
  w.drum(0, 23.11, -0.82, 1.38, 1.73, tomato, 12, 2.72);
  w.drum(0, 24.96, -0.82, 1.22, 2.19, ink, 10);
  w.drum(0, 26.21, -0.82, 1.44, 0.39, coral, 10);
  w.drum(0, 26.45, -0.82, 1.16, 0.19, ink, 10);
  w.box(0, 15.74, 2.77, 12.98, 4.67, 0.66, petrol);
  sign(w, 'FUEL', 0, 15.74, 3.15, 0.76, cold);
  for (const s of sides) w.box(0, 15.74 + s * 2.36, 2.81, 13.28, 0.21, 0.91, tomato);
}

// An over-road motor lodge. The hotel is one long dining car bridging
// two rows of sleepers. Raked tail fins frame a striped sunset.
function overpass(w: Workshop) {
  for (const s of sides) {
    const x = s * 4.47;
    w.course(x, -0.17, 0, 4.87, 1.51, 11.39, 0.95, iron);
    w.course(x, 1.34, 0, 4.03, 10.16, 9.89, 0.53, oxblood);
    hatch(w, x, 1.34, 4.97, apricot);
    for (let i = 0; i < 3; i++) {
      const y = 3.8 + i * 2.63;
      w.box(x, y, 0, 4.49, 0.38, 10.49, cream);
      panes(w, x, y + 0.96, 0, 3.01, 4.97, 2, i % 2 ? mint : amber);
      w.box(6.51 * s, y + 1.32, 0, 0.18, 1.29, 8.03, i % 2 ? glass : ink);
      w.box(6.61 * s, y + 1.72, 0, 0.13, 0.17, 7.91, amber);
    }
    for (const z of [-3.67, 3.67]) w.beam([x, 6.61, z], [s * 0.54, 11.51, z], 0.52, tomato);
  }
  w.box(0, 11.78, 0, 13.94, 0.72, 11.91, iron);
  for (let i = 0; i < 3; i++) {
    const y = 12.14 + i * 2.39;
    w.course(0, y, 0, 13.12, 2.11, 10.33, 1.06, i === 1 ? apricot : cream);
    panes(w, 0, y + 0.31, 0, 10.81, 5.19, 7, i ? glass : mint, 1.41);
    w.box(0, y + 2.24, 0, 13.72, 0.31, 11, oxblood);
    for (const s of sides) {
      w.box(6.57 * s, y + 1.13, 0, 0.19, 1.41, 7.66, glass);
      w.box(6.7 * s, y + 1.52, 0, 0.13, 0.16, 7.48, light);
    }
  }
  w.addCylinder(0, 22.16, -0.77, 4.51, 4.51, 1.54, 18, { ...tomato, axis: 'z' });
  for (let j = 0; j < 5; j++) {
    const width = 2 * Math.sqrt(4.43 ** 2 - (0.38 + j * 0.86) ** 2);
    w.plate(0, 22.42 + j * 0.86, 0.026, width, 0.54, j < 2 ? coral : lemon);
    const y = 22.42 + j * 0.86;
    w.addQuad(
      [width / 2, y - 0.27, -1.57],
      [-width / 2, y - 0.27, -1.57],
      [-width / 2, y + 0.27, -1.57],
      [width / 2, y + 0.27, -1.57],
      j < 2 ? coral : lemon
    );
  }
  for (const s of sides) {
    w.beam([s * 3.08, 19.12, -1.06], [s * 6.39, 27.77, -1.06], 0.89, apricot);
    w.beam([s * 3.08, 19.12, -0.59], [s * 6.39, 27.77, -0.59], 0.23, light);
    w.cells(3.21 * s, 19.34, -3.41, 3.95, 2.84, 4);
    w.box(4.45 * s, 20.44, 3.04, 0.33, 2.41, 0.46, iron);
  }
  w.box(0, 21.24, 3.11, 12.83, 4.39, 0.61, oxblood);
  sign(w, 'BEDS', 0, 21.24, 3.47, 0.75, light);
  for (let i = -7; i <= 7; i++) w.plate(i * 0.81, 11.78, 5.99, 0.39, 0.28, chase);
}

// The old derrick is still on the roof. Its line hangs clear of the
// weigh office and the ground-floor vehicle shutter.
function recovery(w: Workshop) {
  w.course(0, -0.15, 0, 8.96, 0.68, 7.78, 0.58, iron);
  w.box(0, 2.57, -0.26, 8.21, 4.12, 6.57, peacock);
  panes(w, 0, 3.44, -0.26, 7.66, 3.32, 6, amber, 0.81);
  w.box(-4.13, 2.41, -0.23, 0.24, 2.76, 5.81, iron);
  for (let i = -2; i <= 2; i++) w.box(-4.28, 2.41, -0.23 + i * 1.04, 0.11, 2.28, 0.46, i === 0 ? mint : steel);
  w.box(-1.43, 2.48, 3.09, 4.17, 3.97, 0.31, ink);
  for (let j = 0; j < 7; j++) w.plate(-1.43, 0.83 + j * 0.54, 3.26, 3.69, 0.39, j === 5 ? lemon : steel);
  hatch(w, 2.31, 0.54, 3.13, tomato);
  w.box(0, 4.79, -0.26, 8.88, 0.43, 7.41, mustard);
  for (let i = 0; i < 3; i++) {
    const y = 5 + i * 2.66;
    w.course(-1.74, y, -0.56, 4.86, 2.38, 5.62, 0.39, i === 1 ? rust : steel);
    panes(w, -1.74, y + 0.52, -0.56, 4.02, 2.83, 3, i === 1 ? ink : amber, 1.31);
    w.box(-4.21, y + 1.13, -0.56, 0.18, 1.38, 4.66, glass);
    w.box(-1.74, y + 2.48, -0.56, 5.21, 0.37, 6.01, iron);
  }
  for (const s of sides) {
    const z = -0.46 + s * 1.11;
    w.beam([-3.61, 12.94, z], [-1.77, 17.84, z], 0.46, mustard);
    w.beam([0.23, 12.94, z], [-1.77, 17.84, z], 0.46, mustard);
    w.beam([-1.77, 17.84, z], [3.46, 19.81, z], 0.39, mustard);
    w.beam([-3.61, 12.94, z], [3.46, 19.81, z], 0.28, mustard);
    w.beam([-3.83, 12.97, z], [-1.77, 20.87, z], 0.12, iron);
    w.beam([-1.77, 20.87, z], [3.46, 19.81, z], 0.12, iron);
    w.beam([3.45, 19.81, z], [2.91, 12.34, -0.46 + s * 0.47], 0.13, ink);
    w.box(4.13, 2.62, s * 1.42, 0.22, 3.4, 1.91, iron);
    w.box(4.26, 3.32, s * 1.42, 0.08, 0.29, 1.72, mint);
  }
  w.addCylinder(3.41, 19.8, -0.46, 0.63, 0.63, 2.89, 8, { ...tomato, axis: 'z' });
  w.box(-1.77, 19.17, -0.46, 0.44, 3.42, 2.57, steel);
  w.box(-1.77, 20.96, -0.46, 0.36, 0.32, 0.37, beacon);
  w.drum(2.91, 12.24, -0.46, 0.66, 1.24, mustard, 6, 0.87);
  w.addPipe(
    [
      [2.91, 11.73, -0.46],
      [2.91, 10.41, -0.46],
      [2.24, 9.53, -0.46],
      [2.81, 8.74, -0.46],
      [3.68, 8.76, -0.46],
      [3.99, 9.71, -0.46],
    ],
    0.21,
    5,
    tomato
  );
  w.box(0, 6.63, 2.61, 8.84, 3.45, 0.84, tomato);
  sign(w, 'TOW', 0, 6.63, 3.06, 0.59, light);
  // The hook and the broad arrow point to the flatbed entrance from the back.
  w.box(2.98, 2.71, -3.56, 2.06, 3.19, 0.23, iron);
  w.box(2.98, 2.91, -3.73, 0.38, 2.39, 0.16, mustard);
  for (const s of sides) w.beam([2.98, 1.43, -3.73], [2.98 + s * 0.8, 2.46, -3.73], 0.35, mustard);
  for (let i = -4; i <= 4; i++) w.box(i * 0.95, 4.78, 3.52, 0.47, 0.43, 0.19, i % 2 ? ink : lemon, 0, 0.39);
  w.vent(2.27, 5.01, -2.28, 2.87, 1.82);
}

// The night garage follows the old access ramp down to the pay windows.
function nightShift(w: Workshop) {
  w.course(0, -0.18, 0, 8.84, 0.69, 7.91, 0.84, iron);
  for (let i = 0; i < 6; i++) {
    const y = 0.51 + 2.63 * i;
    const x = i * 0.51,
      width = 8.26 - i * 1.02;
    w.box(x, y + 1.16, -0.53, width, 2.33, 5.97, i % 2 ? denim : petrol);
    panes(w, x, y + 0.54, -0.53, width - 0.23, 3.01, 6 - Math.floor(i * 0.72), i % 2 ? amber : mint, 1.21);
    w.box(x, y + 2.46, -0.53, width + 0.41, 0.34, 6.2, steel);
    w.box(x - width / 2 - 0.08, y + 1.15, -0.53, 0.17, 1.09, 5.51, glass);
    w.box(x + width / 2 + 0.04, y + 1.15, -0.53, 0.15, 1.29, 4.79, i % 2 ? ink : denim);
    for (let j = -2; j <= 2; j++)
      w.box(4.28, y + 1.31, -0.53 + j * 0.88, 0.11, 0.84, 0.54, (i + j) % 4 ? glass : amber);
  }
  for (const z of [-3.63, 2.74]) {
    w.beam([-4.15, 0.67, z], [2.26, 17.51, z], 0.46, rust);
    w.beam([-4.2, 0.67, z + 0.24], [2.21, 17.51, z + 0.24], 0.16, lemon);
  }
  w.box(2.57, 11.88, 2.83, 3.37, 11.79, 0.72, ink);
  sign(w, '24', 2.57, 11.96, 3.22, 0.98, lemon, true);
  w.box(2.57, 17.96, 2.83, 3.62, 0.41, 1.04, rust);
  w.box(2.57, 5.83, 2.83, 3.62, 0.29, 1.04, cold);
  hatch(w, 1.49, 0.5, 2.58, cream);
  w.box(0, 3.24, 3.17, 8.61, 0.22, 1.62, mustard, 0, 0, 0.12);
  for (let i = 0; i < 4; i++) w.box(2.51, 16.48, -2.91 + i * 1.34, 2.29, 0.38, 0.91, iron);
  w.mast(3.28, 16.55, -2.79, 2.58);
}

// A lubricant tank built like an inverted oil can. The four legs straddle
// the bottling floor. A maintenance ring circles the enamel shoulder.
function oilCan(w: Workshop) {
  const plum = paint([0.31, 0.18, 0.28]);
  w.course(0, -0.18, 0, 8.81, 0.62, 7.94, 0.81, iron);
  w.course(0, 0.44, 0, 6.91, 4.29, 5.03, 0.41, plum);
  for (const y of [1.11, 3.06]) panes(w, 0, y, 0, 6.14, 2.54, 5, light, 1.04);
  w.course(0, 4.73, 0, 7.12, 0.38, 5.43, 0.46, cream);
  w.drum(0, 6.21, 0, 1.61, 2.22, copper, 8);
  w.drum(0, 8.01, 0, 3.55, 1.48, plum, 12, 1.75);
  for (const s of sides) {
    for (const t of sides) {
      w.beam([s * 3.94, 0.43, t * 3.15], [s * 1.73, 9.44, t * 1.84], 0.56, rust);
      w.beam([s * 1.35, 5.06, t * 2.29], [s * 2.71, 6.61, t * 2.33], 0.29, brass);
    }
    w.box(s * 3.43, 2.11, 0, 0.31, 3.17, 2.75, steel);
    for (let j = 0; j < 3; j++) w.box(s * 3.62, 1.25 + j * 0.87, 0, 0.13, 0.32, 2.12, j === 1 ? amber : ink);
  }
  w.drum(0, 10.96, 0, 3.39, 4.47, cream, 12, 3.58);
  for (let i = 2; i <= 9; i++) {
    const a = ((i + 0.5) * Math.PI) / 6;
    w.box(3.38 * Math.sin(a), 11.08, 3.38 * Math.cos(a), 1.64, 1.92, 0.29, i % 2 ? tomato : plum, a);
    w.box(3.56 * Math.sin(a), 10.98, 3.56 * Math.cos(a), 1.11, 0.29, 0.09, i % 2 ? light : amber, a);
  }
  for (const y of [8.82, 13.09]) w.drum(0, y, 0, 3.89, 0.39, tomato, 12);
  w.box(0, 10.99, 3.23, 8.54, 3.96, 0.96, plum);
  sign(w, 'OIL', 0, 10.99, 3.75, 0.71, lemon);
  w.drum(0, 14.29, 0, 1.79, 2.07, plum, 12, 3.57);
  w.drum(0, 15.61, 0, 1.93, 0.61, coral, 10);
  w.drum(0, 16.18, 0, 1.68, 0.57, iron, 10);
  w.drum(0, 16.76, 0, 0.51, 0.71, brass, 7);
  for (let i = 0; i < 3; i++) w.box(0, 17.23, 0, 4.92, 0.31, 0.48, tomato, (i * Math.PI) / 3);
  for (let i = 0; i < 6; i++) {
    const a = ((i + 0.5) * Math.PI) / 3;
    w.box(2.1 * Math.sin(a), 17.24, 2.1 * Math.cos(a), 2.56, 0.34, 0.38, tomato, a);
  }
  w.box(0, 2.42, 2.99, 6.05, 0.21, 1.51, rust, 0, 0, 0.17);
  hatch(w, 0, 0.44, 2.58, tomato);
}

// Shift radio. A deep listening dish sits atop the dispatch booth and
// its open equipment rack.
function radio(w: Workshop) {
  w.course(0, -0.18, 0, 8.89, 0.53, 7.77, 0.57, oxblood);
  w.course(0, 0.35, 0, 7.98, 3.82, 6.43, 0.71, peacock);
  panes(w, 0, 1.83, 0, 6.51, 3.24, 5, amber, 1.57);
  hatch(w, 1.85, 0.35, 3.31, mustard);
  w.course(0, 4.17, 0, 8.83, 0.58, 7.43, 0.77, cream);
  for (const s of sides) {
    for (const t of sides) w.beam([s * 3.5, 4.71, t * 2.84], [s * 1.72, 10.28, t * 1.61], 0.41, tomato);
    w.beam([-3.5, 4.71, s * 2.84], [1.72, 10.28, s * 1.61], 0.25, brass);
    w.beam([3.5, 4.71, s * 2.84], [-1.72, 10.28, s * 1.61], 0.25, brass);
    w.box(s * 4.03, 2.16, 0, 0.19, 2.55, 4.63, iron);
    for (let i = -2; i <= 2; i++) w.box(4.16 * s, 2.16, i * 0.84, 0.15, 1.97, 0.38, i === 0 ? mint : steel);
  }
  w.drum(0, 7.42, 0, 1.19, 5.36, ink, 7, 1.61);
  for (let j = 0; j < 4; j++) w.drum(0, 5.44 + j * 1.19, 0, 1.65, 0.29, j % 2 ? coral : steel, 7);
  w.course(0, 9.99, 0, 8.23, 0.61, 6.33, 0.85, mustard);
  w.course(0, 10.6, 0, 7.52, 3.59, 5.94, 0.47, petrol);
  panes(w, 0, 11.01, 0, 6.41, 3.01, 5, light, 2.62);
  w.box(0, 12.41, 3.08, 7.72, 3.54, 0.56, ink);
  sign(w, 'FM', 0, 12.39, 3.42, 0.64, coral);
  // The station's two side panels show the same strip of audio levels.
  for (const s of sides) {
    w.box(s * 3.8, 12.36, 0, 0.22, 2.94, 4.89, ink);
    const bars = [0.7, 1.44, 1.07, 2.3, 1.86, 0.97, 1.41];
    for (let i = 0; i < bars.length; i++)
      w.box(s * 3.94, 12.36, (i - 3) * 0.61, 0.13, bars[i], 0.32, i === 3 ? coral : mint);
  }
  w.course(0, 14.19, 0, 8.25, 0.31, 6.55, 0.67, cream);
  w.vent(-2.41, 14.51, -1.34, 2.2, 2.43);
  w.mast(-3.49, 14.5, -2.24, 5.43, beacon);
  w.drum(0.49, 15.47, -0.69, 0.49, 1.97, iron, 8, 1);
  // The upward-facing dish has a real concave surface.
  const center = [0.49, 16.02, -0.69] as const;
  const rim = (a: number) =>
    [0.49 + 3.42 * Math.cos(a), 17.86 - 1.98 * Math.sin(a), -0.69 + 2.38 * Math.sin(a)] as const;
  for (let i = 0; i < 14; i++) {
    const a = rim((i * Math.PI) / 7),
      b = rim(((i + 1) * Math.PI) / 7);
    w.addTriangle(center, b, a, null, null, null, i % 4 ? cream : mustard);
    w.addTriangle([0.49, 15.51, -0.69], a, b, null, null, null, i % 2 ? steel : denim);
    if (i % 7 === 0) w.beam(a, [0.49, 19.79, 1.36], 0.16, tomato);
  }
  w.box(0.49, 19.81, 1.36, 0.49, 0.51, 1.11, cold, 0, 0, 0.42);
}

// The ice house runs two condenser stacks behind the blue loading door.
// The insulated side wall doubles as a rack for the coiled return lines.
function iceHouse(w: Workshop) {
  w.course(0, -0.19, 0, 7.93, 0.72, 6.91, 0.51, iron);
  w.course(0, 0.53, -0.43, 7.24, 6.81, 5.39, 0.46, porcelain);
  for (const y of [1.26, 4.83]) panes(w, 0, y, -0.43, 6.32, 2.72, 4, cold, 1.51);
  w.box(0.86, 2.27, 2.34, 4.03, 3.56, 0.34, denim);
  for (let i = 0; i < 5; i++) w.plate(0.86, 1.23 + i * 0.58, 2.54, 3.57, 0.34, i === 3 ? mint : steel);
  w.box(0.88, 4.07, 2.84, 4.71, 0.19, 1.16, rust, 0, 0, 0.22);
  for (const s of sides) {
    w.box(3.61 * s, 3.84, -0.41, 0.19, 5.61, 4.18, petrol);
    for (let i = 0; i < 5; i++) w.box(3.77 * s, 1.77 + i * 1.04, -0.44, 0.26, 0.36, 3.48, i === 3 ? cold : steel);
    w.box(3.78 * s, 3.87, -2.18, 0.31, 4.41, 0.33, steel);
    const x = s * 1.84;
    w.drum(x, 9.21, -0.61, 0.97, 3.99, peacock, 9, 1.81);
    w.drum(x, 12.01, -0.61, 1.73, 1.68, porcelain, 9, 0.97);
    w.drum(x, 11.28, -0.61, 1.19, 0.27, cold, 9);
    w.drum(x, 12.88, -0.61, 1.79, 0.24, denim, 9);
    w.drum(x, 13.03, -0.61, 1.43, 0.13, ink, 9);
    for (let i = 0; i < 3; i++) w.box(x, 13.18, -0.61, 2.46, 0.16, 0.41, steel, (i * Math.PI) / 3);
    w.beam([x, 9.73, -0.61], [x * 0.63, 7.64, -2.84], 0.32, copper);
  }
  w.course(0, 7.32, -0.43, 7.91, 0.36, 5.96, 0.63, denim);
  w.box(-2.51, 6.81, 2.56, 2.46, 9.92, 0.81, petrol);
  sign(w, 'ICE', -2.51, 6.81, 3.01, 0.53, cold, true);
  w.box(-2.51, 11.88, 2.56, 2.68, 0.37, 1.11, rust);
}

// The whole pie turns up on the roof. A welded dessert fork sticks out
// of the lattice crust, beside the cream and cherry dining balconies.
function pieShop(w: Workshop) {
  w.course(0, -0.16, 0, 7.91, 0.55, 6.71, 1.42, iron);
  w.drum(0, 2.11, -0.52, 3.43, 3.47, oxblood, 12, 3.79, 0.75);
  w.drum(0, 2.22, -0.52, 3.72, 1.29, glass, 12, 3.79, 0.75);
  hatch(w, 0, 0.4, 2.34, mustard);
  for (let i = 0; i < 2; i++) {
    const y = 3.83 + i * 2.31;
    w.course(0, y, -0.34, 7.93, 0.41, 6.1, 1.47, tomato);
    w.course(0, y + 0.41, -0.34, 7.47, 1.91, 5.54, 1.19, cream);
    panes(w, 0, y + 0.71, -0.34, 5.02, 2.79, 4, amber, 1.24);
    for (const s of sides) {
      w.box(3.77 * s, y + 1.36, -0.29, 0.18, 1.21, 3.11, glass);
      w.box(3.86 * s, y + 1.69, -0.31, 0.11, 0.24, 3, coral);
    }
  }
  w.box(0, 5.38, 2.93, 7.34, 3.53, 0.76, oxblood);
  sign(w, 'PIE', 0, 5.38, 3.36, 0.61, light);
  w.box(0, 3.51, 2.79, 7.75, 0.21, 1.26, apricot);
  w.drum(0, 8.82, -0.34, 3.14, 0.81, steel, 14, 2.43);
  w.drum(0, 9.42, -0.34, 2.86, 0.44, tomato, 14);
  w.drum(0, 9.65, -0.34, 3.16, 0.27, apricot, 14);
  w.drum(0, 9.81, -0.34, 2.76, 0.19, oxblood, 14);
  for (let i = -2; i <= 2; i++) {
    const length = 2 * Math.sqrt(2.94 ** 2 - i * i);
    w.box(i, 9.92, -0.34, 0.32, 0.18, length, mustard);
    w.box(0, 10.07, -0.34 + i, length, 0.17, 0.31, cream);
  }
  for (let i = -1; i <= 1; i++) w.box(1.31 + i * 0.52, 10.76, -0.94, 0.23, 1.81, 0.24, steel);
  w.box(1.31, 11.64, -0.94, 1.39, 0.39, 0.28, steel);
  w.beam([1.31, 11.61, -0.94], [2.36, 14.49, -0.94], 0.43, porcelain);
}

// Low wing canopies flare up from the center of the forecourt. A giant
// drop of fuel hangs between them above the old twin dial pumps.
function gas(w: Workshop) {
  w.course(0, -0.17, 0, 5.56, 0.49, 5.43, 0.61, iron);
  w.course(0, 0.32, -0.92, 5.24, 3.33, 3.11, 0.37, peacock);
  panes(w, 0, 1.29, -0.92, 4.41, 1.58, 3, light, 1.72);
  for (const s of sides) {
    const x = s * 1.42;
    w.box(2.59 * s, 1.98, -0.96, 0.19, 1.63, 2.17, glass);
    w.box(2.21 * s, 2.31, 1.56, 0.22, 4.11, 0.25, rust);
    w.box(s * 1.29, 4.09, -0.06, 2.89, 0.24, 5.18, cream, 0, s * 0.43);
    w.box(s * 1.29, 4.08, 2.52, 2.96, 0.31, 0.24, tomato, 0, s * 0.43);
    w.box(x, 1.18, 1.57, 1.23, 1.78, 1.12, tomato);
    w.box(x, 2.36, 1.57, 1.46, 0.87, 1.19, cream);
    w.plate(x, 2.36, 2.19, 1.16, 0.55, ink);
    for (const j of [-1, 0, 1]) w.plate(x + j * 0.32, 2.35, 2.21, 0.16, 0.29, mint);
    w.addPipe(
      [
        [x, 2.53, 1.71],
        [x - 0.94 * s, 2.28, 1.71],
        [x - 0.97 * s, 0.76, 1.71],
        [x - 0.74 * s, 0.52, 1.71],
        [x - 0.49 * s, 1.81, 1.71],
      ],
      0.09,
      5,
      ink
    );
  }
  w.box(0, 6.09, 1.93, 5.48, 2.74, 0.56, petrol);
  sign(w, 'GAS', 0, 6.09, 2.25, 0.45, lemon);
  w.drum(0, 8.06, 1.93, 1.19, 1.26, rust, 9, 0.56, 0.59);
  w.drum(0, 9.54, 1.93, 0.05, 1.71, lemon, 9, 1.19, 0.59);
  for (const s of sides) {
    w.beam([s * 2.12, 4.37, -1.11], [s * 2.12, 6.68, 1.89], 0.19, steel);
    w.box(s * 2.12, 4.63, 1.93, 0.27, 0.86, 0.26, iron);
    w.box(s * 1.51, 4.36, -0.38, 1.58, 0.14, 2.77, petrol, 0, s * 0.43);
    for (let i = -2; i <= 2; i++) w.box(s * 1.49, 4.47, -0.38 + i * 0.49, 1.41, 0.09, 0.24, steel, 0, s * 0.43);
  }
}

// Timber A-frame rebuilt with paired truck ramps. The rooms under the
// gable look down on the turn-off, with the stove chimney at the back.
function lodge(w: Workshop) {
  w.course(0, -0.16, 0, 5.53, 0.61, 5.39, 0.48, oxblood);
  w.box(0, 1.91, -0.39, 5.06, 2.98, 4.44, copper);
  panes(w, 0, 1.52, -0.39, 4.62, 2.24, 4, light, 1.23);
  hatch(w, -0.49, 0.45, 1.88, peacock);
  for (const s of sides) {
    w.box(s * 2.54, 2.11, -0.39, 0.16, 1.27, 3.76, ink);
    w.box(s * 1.28, 6.48, -0.39, 0.33, 6.98, 4.62, peacock, 0, s * 0.38);
    for (let i = -2; i <= 2; i++) w.box(s * 1.46, 6.51, -0.39 + i * 1.01, 0.12, 6.82, 0.21, steel, 0, s * 0.38);
    const z = -0.39 + s * 2.21;
    w.addTriangle([-2.55, 3.34, z], [2.55, 3.34, z], [0, 9.63, z], null, null, null, oxblood, [0, 0, s]);
    w.beam([s * 2.54, 3.26, 1.97], [0, 9.65, 1.97], 0.21, amber);
  }
  for (let i = 0; i < 2; i++) {
    const y = 4.01 + i * 2.11,
      width = 2.68 - i * 1.39;
    w.box(0, y + 0.64, -0.35, width, 1.32, 4.51, i ? amber : glass);
    w.box(0, y, 2.17, width + 0.29, 0.19, 0.68, mustard);
  }
  w.box(-1.66, 7.42, -1.21, 0.71, 5.49, 0.83, iron);
  w.box(-1.66, 10.1, -1.21, 0.89, 0.34, 0.95, rust);
  w.box(-1.66, 10.28, -1.21, 0.57, 0.04, 0.62, ink);
  // The guest towels hang to dry under the attic window.
  w.box(0, 4.96, -2.65, 3.61, 0.09, 0.09, steel);
  for (let i = -1; i <= 1; i++) {
    w.box(i * 1.06, 4.31, -2.68, 0.92, 1.31, 0.063, i ? apricot : porcelain);
    w.box(i * 1.06, 3.91, -2.73, 0.85, 0.21, 0.049, i ? cream : peacock);
  }
  w.box(0, 7.93, -2.62, 0.95, 0.95, 0.14, amber, 0, Math.PI / 4);
  for (const s of sides) {
    w.box(s * 2.67, 2.16, -0.41, 0.14, 0.18, 3.57, rust);
    w.box(s * 2.61, 1.26, -0.41, 0.22, 0.29, 3.57, cream);
    w.box(s * 1.36, 3.37, 2.29, 1.82, 0.14, 0.71, tomato);
  }
  w.box(1.51, 4.67, 2.23, 2.29, 7.11, 0.63, ink);
  sign(w, 'INN', 1.51, 4.67, 2.58, 0.38, mint, true);
  w.box(1.51, 8.34, 2.23, 2.41, 0.26, 0.93, mustard);
}

export const rustbornSkyline = {
  crown2: distillery,
  crown3: overpass,
  tower2: recovery,
  tower3: nightShift,
  tower4: oilCan,
  tower5: radio,
  block2: iceHouse,
  block3: pieShop,
  corner2: gas,
  corner3: lodge,
} as const;
