import { SPIN_PART } from '../../../engine/meshBuilder.js';
import {
  amber,
  beacon,
  blue,
  brass,
  copper,
  glass,
  ink,
  iron,
  light,
  moss,
  paint,
  porcelain,
  steel,
  type Workshop,
  type Paint,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const red = paint([0.82, 0.15, 0.055], 0, 0, 0.26);
const oxblood = paint([0.41, 0.084, 0.059]);
const yellow = paint([0.99, 0.59, 0.087]);
const enamel = paint([0.068, 0.36, 0.37], 0, 0, 0.31);
const indigo = paint([0.13, 0.21, 0.37]);
const slate = paint([0.26, 0.32, 0.39]);
const plum = paint([0.32, 0.16, 0.25]);
const arc = paint([0.19, 0.79, 1], 0.91);
const heat = paint([1, 0.28, 0.043], 1.14);
const panes = [amber, glass, steel, light, glass, blue, glass, amber, ink, blue, light];

// Thin window reveals wrap the street and the service alley. The same
// glazing also fits the flat faces of a pressure drum or cooling tower.
function sash(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  a: number,
  span: number,
  n: number,
  phase: number,
  h = 1.23
) {
  const s = Math.sin(a),
    c = Math.cos(a),
    pitch = span / n;
  function tile(u: number, v: number, d: number) {
    return [x + u * c + d * s, y + v, z - u * s + d * c] as const;
  }
  const half = h / 2;
  w.addQuad(
    tile(-span / 2, -half, 0.018),
    tile(span / 2, -half, 0.018),
    tile(span / 2, half, 0.018),
    tile(-span / 2, half, 0.018),
    ink
  );
  for (let i = 0; i < n; i++) {
    const l = (i - n / 2 + 0.12) * pitch,
      r = l + pitch * 0.76,
      b = h * 0.36;
    w.addQuad(
      tile(l, -b, 0.041),
      tile(r, -b, 0.041),
      tile(r, b, 0.041),
      tile(l, b, 0.041),
      panes[(i + phase) % panes.length]
    );
  }
}

function belt(w: Workshop, x: number, y: number, z: number, width: number, depth: number, phase: number) {
  for (const s of sides) {
    sash(w, x, y, z + (s * depth) / 2, s > 0 ? 0 : Math.PI, width - 1, Math.round(width / 1.4), phase + 1 + s);
    sash(w, x + (s * width) / 2, y, z, (s * Math.PI) / 2, depth - 1, Math.round(depth / 1.4), phase + 4 + s);
  }
}

function door(w: Workshop, x: number, z: number, trim: Paint) {
  w.box(x, 1.42, z, 1.99, 2.55, 0.24, ink);
  w.plate(x, 1.36, z + 0.13, 1.63, 2.23, iron);
  w.plate(x, 1.96, z + 0.15, 1.43, 0.52, light);
  w.box(x, 2.74, z + 0.17, 2.46, 0.18, 0.87, trim, 0, 0, 0.13);
}

// Workers cast this voting hand as five separate lengths of illuminated rail.
function unionSign(w: Workshop, x: number, y: number, z: number, size: number, m: Paint) {
  w.box(x, y, z, size, size, 0.19, ink);
  w.plate(x, y - size * 0.14, z + 0.11, size * 0.48, size * 0.31, m);
  w.plate(x - size * 0.3, y - size * 0.06, z + 0.11, size * 0.1, size * 0.34, m);
  w.plate(x, y - size * 0.39, z + 0.11, size * 0.46, size * 0.082, red);
  for (let i = 0; i < 4; i++) {
    const h = [0.29, 0.42, 0.37, 0.25][i] * size;
    w.plate(x + (i - 1.5) * size * 0.13, y + h / 2, z + 0.12, size * 0.091, h, m);
  }
}

// Apartments occupy the wide collars of an old quench tower. The waist
// is left open to the cooling fins, above a deep red loading dock.
function crown2(w: Workshop) {
  w.foot(14, 12);
  w.course(0, 0.17, 0, 13.48, 3.18, 10.41, 0.46, oxblood);
  belt(w, 0, 1.79, 0, 13.48, 10.41, 2);
  door(w, 0, 5.26, yellow);
  w.course(0, 3.35, 0, 13.66, 0.53, 10.83, 0.87, steel);
  const facets = 10;
  w.drum(0, 7.79, 0, 4.54, 7.84, enamel, facets, 5.76);
  w.drum(0, 14.64, 0, 3.08, 5.87, steel, facets, 4.54);
  w.drum(0, 20.5, 0, 4.71, 5.86, porcelain, facets, 3.08);
  for (const y of [6.41, 10.23, 23.94]) {
    const r = y > 20 ? 5.13 : y > 8 ? 5.01 : 5.67;
    w.drum(0, y, 0, r, 1.98, iron, facets);
    w.drum(0, y - 0.91, 0, r + 0.28, 0.34, y > 20 ? red : brass, facets);
    for (let i = 0; i < facets; i++) {
      const a = ((i + 0.5) * 2 * Math.PI) / facets,
        rim = r * Math.cos(Math.PI / facets);
      sash(w, rim * Math.sin(a), y, rim * Math.cos(a), a, r * 0.47, 2, i + Math.floor(y), 1.14);
    }
  }
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4,
      s = Math.sin(a),
      c = Math.cos(a);
    w.beam([4.6 * s, 11.2, 4.6 * c], [3.21 * s, 17.58, 3.21 * c], 0.44, iron);
    w.beam([3.21 * s, 17.58, 3.21 * c], [4.69 * s, 23.04, 4.69 * c], 0.39, red);
  }
  w.drum(0, 17.58, 0, 3.62, 0.63, ink, facets);
  w.drum(0, 17.62, 0, 3.66, 0.24, arc, facets);
  w.drum(0, 25.19, 0, 5.41, 0.62, red, facets);
  w.drum(0, 25.52, 0, 4.76, 0.13, ink, facets);
  const fan = w.vertexCount;
  for (let i = 0; i < 8; i++) {
    const a = (i * Math.PI) / 4;
    w.box(2.6 * Math.sin(a), 25.76, 2.6 * Math.cos(a), 1.29, 0.16, 3.59, i % 2 ? slate : steel, a, 0.18);
  }
  w.markSpinRange(fan, SPIN_PART.RADAR_Y, 0, 0);
  w.drum(0, 25.98, 0, 0.96, 0.75, yellow, 8, 1.36);
  for (const s of sides) {
    w.vent(s * 5.69, 3.91, -3.41, 1.73, 2.64);
    w.box(s * 5.22, 6.68, 3.6, 0.63, 5.73, 0.79, red);
    w.beam([s * 5.22, 9.41, 3.6], [s * 3.22, 11.23, 3.6], 0.62, brass);
  }
}

// An open casting bay between two narrow fireproof stair towers. The
// ladle hangs from a roof trolley above the lined receiving pit.
function crown3(w: Workshop) {
  w.foot(14, 12);
  w.drum(0, 0.6, 0.72, 3.56, 0.94, steel, 10);
  w.drum(0, 1.07, 0.72, 3.29, 0.17, ink, 10);
  w.drum(0, 1.19, 0.72, 2.69, 0.13, heat, 10);
  for (const s of sides) {
    const x = 5.04 * s;
    w.course(x, 0.17, -0.34, 3.6, 3.85, 9.61, 0.66, slate);
    w.course(x, 4.02, -1.11, 3.06, 15.48, 6.51, 0.42, indigo);
    door(w, x, 4.51, red);
    for (let j = 0; j < 7; j++) {
      const y = 5.13 + j * 2.13;
      sash(w, x, y, 2.145, 0, 2.06, 2, j + 1 + s);
      sash(w, x, y, -4.365, Math.PI, 2.06, 1, j + 4);
      sash(w, s * 6.57, y, -1.11, (s * Math.PI) / 2, 5.43, 3, j * 2);
    }
    w.beam([s * 6.09, 3.88, 4.04], [s * 4.61, 19.79, 2.71], 0.62, red);
    w.beam([s * 3.66, 3.88, 4.04], [s * 4.01, 19.79, 2.71], 0.42, yellow);
    w.box(x, 19.95, -0.18, 3.69, 1.11, 9.61, steel);
    w.box(x, 21.68, -0.43, 2.84, 2.51, 7.66, red);
    w.vent(x, 22.96, -1.63, 2.23, 2.72);
    w.box(s * 5.13, 23.74, 2.31, 0.39, 1.67, 0.46, iron);
    w.box(s * 5.13, 24.66, 2.31, 0.29, 0.34, 0.29, beacon);
    w.box(0, 20.99, 0.71 + s * 1.75, 12.04, 0.53, 0.48, yellow);
    w.beam([s * 5.12, 3.87, -4.41], [s * 3.61, 15.74, -4.41], 0.48, copper);
    w.box(s * 2.51, 15.59, 0.72, 0.38, 9.61, 0.38, brass);
    sash(w, s * 6.84, 2.14, -0.34, (s * Math.PI) / 2, 7.59, 5, 1 + s);
    sash(w, x, 1.73, -5.145, Math.PI, 2.28, 2, 1 + s);
    for (let j = 0; j < 4; j++) sash(w, s * 3.51, 6.71 + j * 3.26, -1.11, (-s * Math.PI) / 2, 4.28, 1, 2 + j, 0.49);
    w.box(s * 2.51, 11.68, 0.72, 0.64, 2.01, 0.67, brass);
  }
  w.box(0, 21.83, 0.71, 6.78, 1.28, 4.36, iron);
  w.box(0, 22.73, 0.71, 5.68, 0.68, 3.68, copper);
  for (let j = -4; j <= 4; j++) {
    const x = j * 0.67;
    w.addQuad(
      [x - 0.36, 21.34, 2.91],
      [x - 0.01, 21.34, 2.91],
      [x + 0.36, 22.33, 2.91],
      [x + 0.01, 22.33, 2.91],
      yellow
    );
  }
  w.box(0, 13.14, -3.61, 7.46, 2.06, 1.87, iron);
  sash(w, 0, 13.19, -4.545, Math.PI, 6.81, 5, 3);
  w.box(0, 12.08, -3.61, 8.23, 0.29, 2.27, amber);
  w.box(0, 20.23, 0.72, 5.88, 1.31, 2.36, slate);
  w.drum(0, 9.93, 0.72, 2.69, 4.41, copper, 10, 1.77);
  w.drum(0, 8.19, 0.72, 2.01, 0.48, iron, 10);
  w.drum(0, 12.07, 0.72, 2.81, 0.51, red, 10);
  w.drum(0, 12.36, 0.72, 2.26, 0.12, heat, 10);
  w.drum(0, 12.43, 0.72, 1.53, 0.12, amber, 10);
  unionSign(w, 0, 21.41, 2.97, 3.11, light);
}

// Offices fitted below a single sloping sheet of mill steel. The rows
// get shorter as they approach the high edge of the folded roof.
function tower2(w: Workshop) {
  w.foot(9, 8);
  w.course(0, 0.17, 0, 8.41, 3.29, 6.69, 0.46, iron);
  door(w, -1.3, 3.38, red);
  for (const s of sides) sash(w, s * 4.205, 1.98, 0, (s * Math.PI) / 2, 5.13, 4, 2);
  sash(w, 0, 1.81, -3.345, Math.PI, 6.73, 5, 0);
  w.box(2.34, 1.69, 3.38, 2.33, 1.42, 0.13, glass);
  w.plate(2.34, 1.94, 3.47, 1.68, 0.26, arc);
  w.course(0, 3.46, 0, 8.67, 0.42, 6.96, 0.41, red);
  for (const s of sides) {
    const z = s * 2.94;
    w.addQuad([-3.73, 3.88, z], [3.73, 3.88, z], [3.73, 19.97, z], [-3.73, 12.51, z], s > 0 ? slate : indigo, [
      0,
      0,
      s,
    ]);
    w.addQuad(
      [s * 3.73, 3.88, -2.94],
      [s * 3.73, 3.88, 2.94],
      [s * 3.73, 16.24 + s * 3.73, 2.94],
      [s * 3.73, 16.24 + s * 3.73, -2.94],
      iron,
      [s, 0, 0]
    );
    for (let j = 0; j < 7; j++) {
      const trim = Math.max(0, j - 3) * 1.94;
      sash(
        w,
        trim * 0.5,
        5.11 + 2 * j,
        z,
        s > 0 ? 0 : Math.PI,
        6.97 - trim,
        Math.floor(6 - Math.max(0, j - 3) * 1.5),
        j + 2 + s,
        1.41
      );
    }
    for (let j = 0; j < (s < 0 ? 4 : 7); j++) sash(w, s * 3.73, 5.11 + j * 2, 0, (s * Math.PI) / 2, 5.08, 4, 2 * j + 5);
    w.beam([-3.71, 4.04, z * 1.09], [3.71, 11.46, z * 1.09], 0.41, yellow);
    w.beam([-3.71, 11.43, z * 1.09], [3.71, 18.85, z * 1.09], 0.41, red);
    w.box(3.64, 11.86, s * 2.9, 0.63, 16.11, 0.66, red);
  }
  w.box(0, 16.36, 0, 11.42, 0.57, 6.64, porcelain, 0, Math.PI / 4);
  for (let j = -2; j <= 2; j++) {
    w.box(j * 1.34 - 0.23, 16.61 + j * 1.34, 0, 1.59, 0.19, 5.92, indigo, 0, Math.PI / 4);
    w.box(j * 1.34 - 0.33, 16.73 + j * 1.34, 0, 0.37, 0.21, 5.84, j === 2 ? heat : steel, 0, Math.PI / 4);
  }
  for (let j = -1; j <= 1; j++) w.box(-3.74, 5.76 + j * 1.29, -0.31, 0.39, 0.64, 2.89, steel);
  w.box(-3.74, 11.48, 0, 0.39, 0.34, 4.68, red);
  w.box(-3.74, 4.03, 0, 0.39, 0.34, 4.68, red);
  w.box(-3.68, 7.98, 2.1, 0.85, 8.54, 1.44, iron);
  w.box(-4.14, 8.64, 2.1, 0.13, 5.21, 0.72, amber);
  w.box(4.01, 11.46, 0, 0.53, 14.83, 1.13, red);
  w.box(4.31, 13.41, 0, 0.09, 10.34, 0.41, light);
  unionSign(w, 1.54, 8.72, 3.39, 3.54, amber);
}

// Water for the bath houses, held in a riveted header above the pipe shop.
function tower3(w: Workshop) {
  w.foot(9, 8);
  w.course(0, 0.17, -0.21, 8.28, 5.31, 6.6, 0.47, enamel);
  for (const y of [1.56, 4.06]) belt(w, 0, y, -0.21, 8.28, 6.6, Math.floor(y));
  door(w, 1.38, 3.2, yellow);
  w.course(0, 5.48, -0.21, 8.66, 0.57, 7.24, 0.47, iron);
  w.vent(2.59, 6.07, -0.29, 1.36, 2.94);
  w.drum(0, 8.56, 0, 1.43, 5.16, steel, 8);
  for (const s of sides) {
    for (const t of sides) {
      w.beam([s * 3.13, 5.77, t * 2.59], [s * 2.01, 11.63, t * 1.67], 0.49, yellow);
      w.beam([s * 3.13, 5.94, t * 2.59], [-s * 2.01, 11.52, t * 1.67], 0.23, iron);
    }
    w.box(-2.19 + s * 0.4, 6.86, 3.28, 0.39, 12.91, 0.38, brass);
    w.beam([-2.19 + s * 0.4, 13.12, 3.28], [-2.19 + s * 0.4, 13.12, 1.38], 0.39, brass);
  }
  w.drum(0, 11.64, 0, 3.76, 1.91, iron, 12, 2.26);
  w.drum(0, 14.04, 0, 3.76, 3.06, yellow, 12);
  w.drum(0, 16.23, 0, 1.04, 1.53, slate, 12, 3.82);
  for (const y of [12.51, 15.51]) w.drum(0, y, 0, 3.94, 0.29, red, 12);
  for (let i = 0; i < 12; i++) {
    const a = ((i + 0.5) * Math.PI) / 6;
    w.box(3.64 * Math.sin(a), 14, 3.64 * Math.cos(a), 1.53, 0.88, 0.14, i % 3 ? ink : porcelain, a);
    w.box(3.73 * Math.sin(a), 14.05, 3.73 * Math.cos(a), 1.24, 0.19, 0.07, arc, a);
  }
  w.drum(0, 17.18, 0, 1.12, 0.43, red);
  w.mast(0, 17.39, 0, 2.46);
}

// Shift lodgings built across the stair core. The rooms alternate between
// the sunny side and the tracks. Roof plots share a cistern and a clothesline.
function tower4(w: Workshop) {
  w.foot(9, 8);
  w.course(0, 0.17, -0.56, 6.59, 3.07, 5.93, 0.36, iron);
  w.course(0, 3.24, 0, 3.93, 12.4, 5.06, 0.41, oxblood);
  door(w, 0, 2.48, brass);
  for (let i = 0; i < 5; i++) {
    const s = i % 2 ? 1 : -1,
      y = 3.24 + i * 2.37;
    w.course(s * 1.11, y, 0, 6.41, 2.07, 6.52, 0.37, [slate, red, porcelain, enamel, copper][i]);
    belt(w, s * 1.11, y + 1.11, 0, 6.41, 6.52, 2 * i);
    w.box(s * 1.11, y + 2.19, 0, 6.51, 0.32, 6.69, iron);
    w.box(s * 1.11, y + 0.22, 3.43, 5.83, 0.36, 0.61, brass);
    w.box(s * 3.72, y + 2.39, 0, 0.51, 0.14, 6.36, steel);
    for (const t of sides) w.beam([s * 1.86, y - 1.81, 2.02 * t], [s * 4.01, y, 2.02 * t], 0.27, steel);
  }
  for (const s of sides) {
    w.box(2.79 * s, 1.74, 2.62, 0.58, 3.19, 1.09, red);
    w.box(2.79 * s, 2.08, 3.21, 0.22, 1.53, 0.12, amber);
    w.box(s * 1.74, 16.13, 1.34, 0.17, 2.37, 0.19, steel);
    sash(w, 3.29 * s, 1.68, -0.65, (s * Math.PI) / 2, 4.71, 4, 2 + s);
  }
  w.drum(-2.86, 15.84, -1.67, 1.18, 1.65, enamel, 8);
  w.drum(-2.86, 16.72, -1.67, 1.21, 0.17, brass, 8);
  w.box(0, 17.19, 1.34, 3.63, 0.11, 0.13, iron);
  for (let i = 0; i < 4; i++)
    w.box(i * 0.86 - 1.36, 16.61, 1.34, 0.68, 1.22, 0.085, i % 3 ? porcelain : blue, 0, i * 0.08);
  w.planter(-1.29, 15.08, 2.53, 4.61, 1.01);
  w.planter(-3.31, 15.08, 1.01, 1.61, 1.57);
  sash(w, 0, 1.63, -3.525, Math.PI, 5.35, 4, 6);
}

// Three grades of molding sand arrive at different heights. The sloping
// ducts all feed the same weighing shed on the street.
function tower5(w: Workshop) {
  w.foot(9, 8);
  w.course(0, 0.17, -0.08, 8.52, 3.46, 6.62, 0.49, slate);
  w.course(0, 3.63, -0.08, 8.71, 0.37, 6.81, 0.42, red);
  belt(w, 0, 2, -0.08, 8.52, 6.62, 5);
  door(w, -1.23, 3.31, red);
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 2.76,
      y = [14.28, 19.71, 16.61][i],
      z = [0.45, -1.72, 0.14][i];
    w.drum(x, 5.48, z, 1.47, 3.03, iron, 8, 0.41);
    w.drum(x, (6.93 + y) / 2, z, 1.47, y - 6.93, i === 1 ? enamel : steel, 8);
    for (const h of [7.12, y - 2.4, y]) w.drum(x, h, z, 1.61, h === y ? 0.41 : 0.79, h === y ? porcelain : red);
    w.drum(x, y + 0.87, z, 0.45, 1.42, iron, 8, 1.49);
    w.drum(x, y + 1.71, z, 0.48, 0.41, amber, 8);
    w.box(x, (y + 6.83) * 0.5, z - 1.45, 0.34, y - 6.77, 0.26, brass);
    w.box(x, (y + 6.83) * 0.5, z - 1.61, 0.16, y - 8.23, 0.11, ink);
    w.box(x, 10.06, z + 1.48, 0.49, 5.71, 0.19, ink);
    for (let j = 0; j < 4; j++) w.plate(x, 8.18 + j * 1.18, z + 1.59, 0.28, 0.88, j === i ? arc : brass);
    w.beam([x, 6.78, z + 1.3], [x, 4.03, 2.74], 0.31, brass);
    if (i !== 1) {
      w.beam([x, y - 0.46, z], [0, y + 2.82, -1.71], 0.57, copper);
      w.box(x, 5.29, z - 1.1, 0.29, 2.74, 0.35, steel);
    }
  }
  for (const s of sides) w.beam([s * 3.12, 10.61, -1.17], [s * 0.96, 9.19, -2.56], 0.26, steel);
  w.box(0, 9.48, 2.14, 1.81, 10.98, 1.07, yellow);
  for (let j = 0; j < 5; j++) sash(w, 0, 5.09 + j * 2.17, 2.675, 0, 1.51, 2, j + 1, 1.39);
  w.box(0, 14.18, 0.66, 1.49, 1.19, 2.81, iron);
  w.vent(0, 14.99, 2.14, 1.46, 0.76);
}

// A frame of blue enamel ribs spans the whole assembly room. Paired
// skylights follow the pitch of the roof above the two voting galleries.
function block2(w: Workshop) {
  w.foot(8, 7);
  w.course(0, 0.17, -0.29, 7.31, 4.45, 5.68, 0.41, slate);
  w.course(0, 4.62, -0.29, 7.71, 0.34, 6.09, 0.31, brass);
  for (const s of sides) {
    const z = -0.29 + s * 2.76;
    w.addTriangle([-3.42, 4.94, z], [3.42, 4.94, z], [0, 12.88, z], null, null, null, glass, [0, 0, s]);
    for (let i = -3; i <= 3; i++) {
      const h = 6.19 - Math.abs(i) * 1.76;
      w.box(i * 0.77, 5.41 + h / 2, z + s * 0.06, 0.41, h, 0.11, i % 2 ? light : amber);
    }
    const angle = s * Math.atan2(7.98, 3.49);
    w.box(1.74 * s, 8.91, -0.29, 8.83, 0.36, 5.97, indigo, 0, -angle);
    for (const depth of [-2.18, -0.15, 1.8]) {
      w.box(1.95 * s, 9.06, depth, 5.66, 0.19, 1.48, ink, 0, -angle);
      w.box(2.06 * s, 9.11, depth, 5.33, 0.14, 1.24, depth < 0 ? blue : arc, 0, -angle);
    }
    for (const depth of [-3.19, -1.17, 0.87, 2.74]) {
      w.beam([s * 3.58, 4.87, depth], [0, 12.97, depth], 0.28, red);
    }
    for (const y of [1.49, 3.54]) sash(w, 3.655 * s, y, -0.29, (s * Math.PI) / 2, 4.61, 4, Math.round(y) + s);
    w.box(s * 2.23, 2.49, 2.61, 1.39, 3.86, 0.26, indigo);
    w.plate(s * 2.23, 2.65, 2.76, 0.58, 2.82, amber);
    w.beam([s * 3.67, 0.24, 2.47], [s * 2.76, 4.92, 2.47], 0.42, iron);
  }
  sash(w, 0, 2.81, -3.13, Math.PI, 6.02, 5, 7, 2.02);
  w.box(0, 4.51, 2.86, 6.23, 0.37, 0.58, red);
  w.box(0, 12.98, -0.29, 0.56, 0.41, 6.39, brass);
  w.box(0, 13.27, -0.29, 0.19, 0.21, 5.89, light);
  door(w, 0, 2.59, red);
  unionSign(w, 0, 6.28, 2.67, 2.65, arc);
}

// Each court steps back one garden on the old drying terraces. A pair
// of hot water feeds and the red stair run all the way up the alley.
function block3(w: Workshop) {
  w.foot(8, 7);
  for (let i = 0; i < 4; i++) {
    const y = 0.17 + i * 2.61,
      d = 5.94 - i * 1.27,
      z = -3.21 + d / 2;
    w.course(0, y, z, 7.19, 2.32, d, 0.33, i % 2 ? porcelain : steel);
    w.course(0, y + 2.32, z, 7.47, 0.29, d + 0.32, 0.33, i % 2 ? oxblood : enamel);
    belt(w, 0, y + 1.36, z, 7.19, d, 2 * i);
    if (i !== 3) for (const s of sides) w.planter(s * 2.22, y + 2.62, z + d / 2 - 0.46, 2.17, 0.83);
    w.box(0, y + 1.13, -3.29, 2.57, 0.21, 0.33, red, 0, i % 2 ? 0.84 : -0.84);
    w.box(2.07, y + 2.13, z + d / 2 + 0.28, 2.53, 0.17, 0.91, i % 2 ? yellow : red, 0, 0, 0.19);
  }
  for (const s of sides) w.box(3.62 * s, 5.38, -2.48, 0.37, 10.57, 0.46, copper);
  w.drum(-2.36, 11.62, -2.09, 0.94, 2.02, enamel);
  w.drum(-2.36, 12.69, -2.09, 1.03, 0.22, brass);
  w.drum(-2.36, 12.93, -2.09, 0.47, 0.29, iron, 8, 0.96);
  w.vent(0.89, 10.63, -2.09, 2.71, 1.43);
  door(w, -0.55, 2.79, red);
}

// A little traction substation. Bent bus bars rise over the ridge, held
// off the corrugated service sheds by paired porcelain insulators.
function corner2(w: Workshop) {
  w.foot(5.6, 5.6);
  w.course(0, 0.17, -0.27, 5.07, 4.72, 4.48, 0.44, indigo);
  w.course(0, 4.89, -0.27, 5.29, 0.32, 4.74, 0.49, red);
  belt(w, 0, 3.91, -0.27, 5.07, 4.48, 3);
  door(w, 0, 2.01, yellow);
  for (const s of sides) {
    w.box(s * 2.54, 1.57, -0.34, 0.43, 2.41, 2.43, iron);
    for (let j = 0; j < 4; j++) w.box(s * 2.76, 0.91 + j * 0.46, -0.34, 0.076, 0.14, 1.93, j === 2 ? heat : steel);
    w.box(s * 1.74, 2.64, 2.09, 0.42, 4.39, 0.44, steel);
    w.plate(s * 1.74, 2.69, 2.34, 0.17, 3.21, arc);
    const x = s * 1.39;
    w.drum(x, 6.41, 0.09, 0.74, 2.41, iron, 6);
    for (let i = 0; i < 4; i++) w.drum(x, 5.66 + i * 0.56, 0.09, 0.77, 0.32, porcelain, 6, 0.99);
    for (const z of [-0.34, 0.51]) {
      w.box(x, 8.12, z, 0.28, 1.28, 0.28, copper);
      w.beam([x, 8.71, z], [s * 0.67, 9.42, z], 0.29, copper);
    }
  }
  for (const z of [-0.34, 0.51]) w.box(0, 9.42, z, 1.52, 0.31, 0.29, brass);
  w.box(0, 4.01, 2.23, 1.69, 1.66, 0.32, ink);
  w.addTriangle([-0.47, 3.91, 2.42], [0.08, 4.73, 2.42], [0.38, 4.73, 2.42], null, null, null, amber, [0, 0, 1]);
  w.addTriangle([0.47, 4.14, 2.42], [-0.08, 3.31, 2.42], [-0.38, 3.31, 2.42], null, null, null, amber, [0, 0, 1]);
  w.plate(0, 4.01, 2.425, 0.74, 0.21, amber);
  w.vent(0, 5.22, -1.54, 3.21, 1.18);
  sash(w, 0, 1.63, -2.51, Math.PI, 3.79, 3, 5);
}

// Tram cinema. An illuminated strip of punched shifts runs down the
// corner beside a curved queue balcony and a rooftop apricot tree.
function corner3(w: Workshop) {
  w.foot(5.6, 5.6);
  w.course(-0.53, 0.17, -0.78, 3.83, 6.42, 3.69, 0.34, plum);
  w.course(1.41, 0.17, -0.18, 2.22, 8.24, 4.37, 0.44, oxblood);
  for (let i = 0; i < 3; i++) {
    sash(w, -0.81, 1.32 + 2.03 * i, -2.625, Math.PI, 2.77, 2, 1 + i);
    sash(w, -2.445, 1.32 + 2.03 * i, -0.78, -Math.PI / 2, 2.78, 2, 4 + i);
    sash(w, 2.52, 1.48 + 2.12 * i, -0.18, Math.PI / 2, 3.16, 3, i);
  }
  w.drum(-0.83, 2.96, 0.97, 1.78, 0.38, brass, 10, 1.68, 0.93);
  w.drum(-0.83, 4.27, 0.97, 1.61, 2.26, glass, 10, 1.61, 0.93);
  w.drum(-0.83, 5.52, 0.97, 1.74, 0.34, red, 10, 1.78, 0.93);
  for (let i = -2; i <= 2; i++) {
    const a = (i * Math.PI) / 5;
    w.box(-0.83 + 1.54 * Math.sin(a), 4.37, 0.97 + 1.42 * Math.cos(a), 0.63, 1.31, 0.13, i % 2 ? amber : light, a);
  }
  w.course(-0.53, 6.59, -0.78, 4.01, 0.39, 3.91, 0.34, iron);
  w.planter(-1.04, 6.98, -0.91, 2.19, 1.49);
  w.drum(-1.57, 7.71, -0.93, 0.16, 1.41, copper, 5);
  w.drum(-1.57, 8.37, -0.93, 0.56, 0.91, moss, 6, 1.11);
  door(w, -0.87, 1.17, red);
  w.course(1.41, 8.41, -0.18, 2.47, 0.31, 4.57, 0.38, steel);
  w.vent(1.41, 8.74, -0.96, 1.53, 1.89);
  w.box(1.51, 5.06, 2.09, 1.63, 7.17, 0.33, ink);
  for (let i = 0; i < 8; i++) {
    w.plate(1.51, 2.01 + i * 0.87, 2.28, 1.31, 0.69, i % 3 ? amber : arc);
    w.plate(i % 2 ? 1.81 : 1.21, 2.01 + i * 0.87, 2.31, 0.41, 0.29, ink);
  }
  w.box(1.56, 5.17, -2.44, 0.93, 5.88, 0.28, ink);
  for (let i = 0; i < 6; i++) w.box(1.56, 2.78 + i * 0.94, -2.61, 0.58, 0.53, 0.11, i % 2 ? arc : amber);
  for (const s of sides) w.drum(-1.57 + s * 0.52, 8.18, -0.29, 0.13, 0.26, amber, 5);
  w.mast(1.36, 8.74, 1.34, 1.76);
}

export const ironbloomSkyline = {
  crown2,
  crown3,
  tower2,
  tower3,
  tower4,
  tower5,
  block2,
  block3,
  corner2,
  corner3,
} as const;
