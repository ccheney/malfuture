import { fitCampaignScreen } from './liveSigns.js';
import { clockHouse, mailExchange, lantern, sunCourt, windingHouse } from './homeCrowns.js';
import { installHomeWings } from './homeWings.js';
import { BLINK_MODE, SPIN_PART } from '../../engine/meshBuilder.js';
import {
  Workshop,
  install,
  paint,
  amber,
  blue,
  brass,
  cedar,
  concrete,
  copper,
  glass,
  ink,
  iron,
  leaf,
  light,
  lime,
  mint,
  moss,
  porcelain,
  solar,
  steel,
  type Paint,
} from '../environment/workshop.js';
import type { ModelMap } from '../models.js';

// Civic works face the approach (+Z). Only local mesh ranges move, using the
// same vertex animation as the city's cranes, wind farms and signal stations.
const sides = [-1, 1];
const redIron = paint([0.47, 0.14, 0.093]);
const enamel = paint([0.79, 0.148, 0.052]),
  kiln = paint([1, 0.28, 0.056], 1.36);
const azure = paint([0.09, 0.64, 1], 1.05),
  ultraviolet = paint([0.64, 0.27, 1], 0.87);
const blueMoon = paint([0.21, 0.76, 1], 1.86),
  resin = paint([0.64, 0.96, 0.21], 0.77);
const gilt = paint([1, 0.76, 0.29], 0.25, 0, 0.34),
  sand = paint([0.96, 0.65, 0.26]);
const pulse = (p: Paint): Paint => ({ ...p, blinkMode: BLINK_MODE.PIPELINE_PULSE });
const chase = (p: Paint): Paint => ({ ...p, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE });
function span(w: Workshop, x: number, y: number, z: number, r: number, mat: Paint, width = 0.23, n = 24) {
  const at = (a: number) => [x + Math.sin(a) * r, y + Math.cos(a) * r, z] as const;
  for (let i = 0; i < n; i++) w.beam(at((i * Math.PI * 2) / n), at(((i + 1) * Math.PI * 2) / n), width, mat);
}
function clock(w: Workshop, y: number, z: number, r: number) {
  w.addCylinder(0, y, z, r, r, 0.43, 24, { ...ink, axis: 'z' });
  span(w, 0, y, z + 0.25, r, brass, r * 0.14);
  for (let i = 0; i < 12; i++) {
    const a = (i * Math.PI) / 6;
    w.box(Math.sin(a) * r * 0.79, y + Math.cos(a) * r * 0.79, z + 0.29, 0.115, i % 3 ? 0.22 : 0.48, 0.09, light, 0, -a);
  }
  // Both hands point straight up before the clock uniforms are applied.
  const hour = w.vertexCount;
  w.box(0, y + r * 0.255, z + 0.41, 0.24, r * 0.61, 0.115, kiln);
  w.markSpinRange(hour, SPIN_PART.CLOCK_HOUR, 0, y);
  const minute = w.vertexCount;
  w.box(0, y + r * 0.365, z + 0.55, 0.131, r * 0.83, 0.1, light);
  w.markSpinRange(minute, SPIN_PART.CLOCK_MINUTE, 0, y);
  w.addCylinder(0, y, z + 0.62, 0.23, 0.23, 0.15, 8, { ...brass, axis: 'z' });
}

function timeOffice(w: Workshop) {
  // Four legs and open floor slats leave a clear view through the clock house.
  for (const side of sides) {
    for (const z of [-1.65, 1.65]) {
      const x = side * 4.83;
      w.course(x, -0.2, z, 1.68, 0.94, 1.51, 0.19, iron);
      w.box(x, 3.24, z, 0.82, 5.48, 0.7, enamel);
      w.box(x, 2.99, z + 0.38, 0.23, 4.21, 0.08, steel);
      for (const y of [1.13, 4.32, 5.24]) w.box(x, y, z, 1.03, 0.24, 0.95, y === 1.13 ? amber : iron);
      w.beam([x, 3.12, z], [side * 2.98, 5.46, z], 0.39, copper);
    }
    w.drum(side * 5.08, 7.28, -1.28, 0.7, 6.35, iron, 10, 0.92);
    for (let j = 0; j < 4; j++) w.drum(side * 5.08, 9.43 + j * 0.46, -1.28, 0.78, 0.19, j === 3 ? kiln : steel, 10);
    w.mast(side * 4.9, 9.31, 0.83, 2.65);
  }
  w.course(0, 5.42, 0, 12.63, 0.45, 5.45, 0.37, ink);
  for (let i = -8; i <= 8; i++) w.box(i * 0.7, 5.96, 0, 0.48, 0.22, 5.66, steel);
  w.course(0, 6.07, -0.26, 9.55, 1.2, 4.13, 0.38, enamel);
  w.course(0, 7.27, -0.26, 9.47, 1.61, 4.09, 0.41, glass);
  for (let i = -5; i <= 5; i++) {
    w.box(i * 0.81, 8, 1.86, 0.105, 1.72, 0.18, brass);
    w.plate(i * 0.81, 8.58, 1.97, 0.65, 0.12, amber);
  }
  w.course(0, 8.88, -0.26, 10.4, 0.36, 4.7, 0.39, iron);
  w.box(0, 9.34, -0.39, 7.68, 0.21, 2.87, copper);
  for (const s of sides) w.vent(s * 2.92, 9.46, -0.35, 1.39, 1.57);
  clockHouse(w);
  clock(w, 19.55, 2.36, 3.13);
  for (let i = 0; i < 8; i++) w.box(-5.74 + i * 0.54, 0.49 + i * 0.63, -1.71, 0.75, 0.22, 1.56, brass);
  // An upturned hopper and the clerk's ring of time cards.
  w.drum(3.45, 0.72, 2.65, 0.62, 1.51, copper, 8, 1.1);
  w.drum(3.45, 1.56, 2.65, 0.77, 0.18, amber);
  for (let i = 0; i < 6; i++) w.box(-3.48 + i * 0.35, 6.73, 1.89, 0.27, 0.68, 0.11, blue);
}

function mailTower(w: Workshop) {
  // Tenement mail shafts, a service bridge and linen on the public landing.
  for (const s of sides) {
    const x = s * 3.62,
      storeys = s < 0 ? 4 : 6;
    w.course(x, -0.22, 0, 3.86, 0.72, 4.6, 0.37, ink);
    for (let i = 0; i < storeys; i++) {
      const y = i * 1.66 + 0.5;
      w.course(x, y, 0, 3.63, 1.44, 4.21, 0.29, i % 2 ? glass : solar);
      w.course(x, y + 1.44, 0, 4.09, 0.22, 4.61, 0.33, i === 2 ? azure : steel);
      for (let col = -1; col <= 1; col++)
        w.plate(x + col * 0.97, y + 0.84, 2.12, 0.76, 0.67, (i + col) % 3 === 0 ? light : ink);
      w.box(x - 1.83 * s, y + 0.9, 0, 0.1, 0.54, 2.4, blue);
      w.box(x, y + 0.68, -2.13, 3.12, 0.18, 0.14, azure);
    }
    w.box(x + s * 1.38, storeys * 0.84, 2.24, 0.24, storeys * 1.66, 0.29, pulse(s < 0 ? ultraviolet : azure));
    w.vent(x, storeys * 1.66 + 0.51, -0.4, 1.8, 1.48);
    w.mast(x, storeys * 1.66 + 0.58, 1.36, s === 1 ? 3.31 : 1.77, azure);
  }
  w.course(0, 4.54, -0.64, 5.41, 0.43, 1.87, 0.28, steel);
  w.box(0, 5.71, -0.62, 4.7, 1.56, 1.33, glass);
  w.box(0, 6.62, -0.62, 5.3, 0.18, 1.87, mint);
  w.box(0, 4.71, 2.27, 7.32, 0.052, 0.051, steel);
  for (let i = -2; i < 3; i++) {
    w.box(i * 1.15, 4.02, 2.27, 0.93, 1.38, 0.044, i === 1 ? blue : porcelain, 0, 0.08, i * 0.07);
    w.box(i * 1.15, 3.65, 2.32, 0.85, 0.09, 0.05, i % 2 ? mint : blue);
  }
  for (let i = 0; i < 11; i++)
    w.box(-3.93 + i * 0.75, 7.43, 2.51, 0.57, i % 3 ? 1.1 : 1.59, 0.23, i % 3 ? azure : ultraviolet);
  w.box(2.58, 2.21, 2.36, 0.75, 4.1, 0.36, porcelain);
  for (let i = 0; i < 7; i++) w.box(2.58, 1.86 + i * 0.46, 2.58, 0.54, 0.14, 0.13, chase(mint));
  for (let i = 0; i < 6; i++) w.box(2.39, 0.18 + i * 0.19, 3.12, 1.18, 0.16, 0.83, i % 2 ? brass : porcelain, i * 0.16);
  const start = w.vertexCount;
  w.box(-2.42, 7.88, -0.32, 1.85, 0.12, 0.21, mint);
  w.box(-2.42, 7.88, -0.32, 0.21, 0.12, 1.85, ultraviolet);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, -2.42, -0.32);
  mailExchange(w);
}

function shedRib(w: Workshop) {
  // The library hangs inside a cast-off leg. The paired ribs bend inwards
  // around a clear passage, lit by a floating blue pump moon.
  for (let i = -1; i <= 1; i++) {
    const z = i * 2.61,
      h = 8.82 - i * 0.57;
    for (const s of sides) {
      const x = s * (5.9 + i * 0.46);
      w.drum(x, 0.82, z, 0.78, 2.12, leaf, 7, 1.63);
      const pts = [
        [x, 0.9, z],
        [x * 1.03, 3.45, z - 0.4],
        [x * 0.91, 5.65, z - 0.83],
        [x * 0.65, h - 0.76, z - 1.16],
        [0, h, z - 1.38],
      ] as const;
      for (let j = 1; j < pts.length; j++) {
        w.beam(pts[j - 1], pts[j], 1.12 - j * 0.11, j === 3 ? lime : moss);
        const [a, b, c] = pts[j - 1],
          [d, e, f] = pts[j];
        w.beam([a, b, c + 0.45], [d, e, f + 0.45], 0.114, pulse(resin));
      }
      w.beam([x, 0.66, z], [x * 1.33, 2.47, z + 0.16], 0.46, leaf);
      w.drum(x * 1.02, 3.42, z - 0.39, 0.75, 0.92, lime, 7, 0.87);
      w.drum(x * 1.02, 3.43, z - 0.39, 0.86, 0.24, mint, 7);
      const drop = 2.06 + (i + 1) * 0.36;
      w.box(s * 3.59, h - drop * 0.5 - 0.83, z - 0.88, 0.075, drop, 0.075, leaf);
      w.drum(s * 3.59, h - drop - 0.64, z - 0.88, 0.41, 1.23, i === 0 ? blueMoon : resin, 6, 0.11);
    }
  }
  for (const s of sides) w.beam([s * 1.62, 8.26, -3.9], [s * 1.62, 8.06, 1.22], 0.32, leaf);
  const start = w.vertexCount;
  w.drum(0, 5.96, -0.71, 1.24, 1.3, blueMoon, 12, 0.51);
  w.drum(0, 7.05, -0.71, 0.45, 0.9, azure, 12, 1.24);
  w.drum(0, 6.62, -0.71, 1.44, 0.19, mint, 12);
  w.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  lantern(w);
}

function reception(w: Workshop) {
  // A hotel lobby on the tide line. Twin lift cores flank the opening in
  // the dome. A model of Kite still turns over the brass reception counter.
  for (const s of sides) {
    for (const z of [-2.01, 1.92]) {
      const x = s * 4.89;
      w.drum(x, 0.51, z, 0.87, 1.35, porcelain, 10, 1.36);
      w.drum(x, 3.82, z, 0.62, 5.54, glass, 10, 0.83);
      for (const y of [1.12, 3.13, 6.42]) w.drum(x, y, z, 0.92, 0.24, y === 3.13 ? light : gilt, 10);
      w.box(x, 4.07, z + 0.72, 0.19, 4.59, 0.16, light);
    }
    w.planter(s * 4.8, 0, 3.25, 3.38, 1.3);
    w.box(s * 4.81, 7.02, 0, 2.19, 0.73, 6.72, porcelain);
  }
  for (let i = 0; i < 16; i++) {
    const a = ((i + 0.5) * Math.PI) / 16,
      b = ((i + 1) * Math.PI) / 16;
    const pt = (theta: number, z: number) => [5.07 * Math.cos(theta), 7.4 + Math.sin(theta) * 3.5, z] as const;
    for (const z of [-2.83, 2.8]) w.beam(pt((i * Math.PI) / 16, z), pt(b, z), 0.33, gilt);
    if (i % 2 === 0) w.box(...pt(a, 0), 1.01, 0.14, 5.68, solar, 0, Math.PI / 2 - a);
  }
  w.course(0, -0.19, -1.6, 6.36, 0.5, 2.2, 0.61, porcelain);
  w.course(0, 0.31, -1.6, 5.85, 1.17, 1.87, 0.62, brass);
  w.course(0, 1.48, -1.6, 6.21, 0.16, 2.03, 0.55, light);
  const start = w.vertexCount;
  span(w, 0, 4.62, 0, 2.23, gilt);
  w.drum(0, 4.63, 0, 1.34, 0.32, leaf, 9, 1.15);
  w.box(0.27, 4.96, 0, 0.64, 0.47, 0.66, porcelain);
  w.box(-0.65, 5.19, 0, 0.47, 1.03, 0.45, light);
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
  sunCourt(w);
}

function flatbeds(w: Workshop) {
  for (const s of sides) {
    const x = s * 4.83;
    w.course(x, 0.59, 0, 3.76, 0.76, 8.41, 0.41, ink);
    w.course(x, 1.35, 0, 3.92, 0.3, 8.59, 0.36, enamel);
    for (const z of [-2.86, -1.02, 1.03, 2.86]) {
      for (const side of sides) {
        const hub = x + side * 1.65;
        w.addCylinder(hub, 0.86, z, 0.87, 0.87, 0.69, 10, { ...ink, axis: 'x' });
        w.addCylinder(hub + side * 0.39, 0.86, z, 0.53, 0.53, 0.19, 8, { ...copper, axis: 'x' });
      }
    }
    w.course(x, 1.65, -1.21, 3.65, 3.43, 5.48, 0.38, s > 0 ? copper : redIron);
    w.course(x, 5.08, -1.21, 3.87, 0.38, 5.81, 0.21, sand);
    w.box(x, 3.53, 1.58, 2.97, 1.41, 0.19, glass);
    for (let j = -1; j <= 1; j++) w.box(x + j * 0.82, 3.53, 1.73, 0.13, 1.62, 0.11, steel);
    w.vent(x, 5.48, -2.17, 2.6, 1.26);
    w.drum(x, 6.52, -0.08, 0.25, 2.48, ink);
    w.drum(x, 7.76, -0.08, 0.38, 0.21, brass);
    for (let j = 0; j < 6; j++) w.box(x - 1.22 + j * 0.49, 1.74, 4.19, 0.36, 0.12, 0.26, j % 2 ? ink : amber);
    w.mast(x + s * 1.38, 5.46, -3.31, 2.87);
  }
  w.box(0, 5.72, 0, 11.11, 0.59, 1.38, iron);
  for (let i = -4; i <= 4; i++) w.box(i * 0.96, 5.72, 0.74, 0.47, 0.43, 0.12, i % 2 ? enamel : light, 0, 0.37);
  w.box(0, 4.88, 0, 0.18, 1.57, 0.18, ink);
  const start = w.vertexCount;
  w.box(0, 4.13, 0, 4.1, 0.33, 0.33, steel);
  for (const s of sides) w.addCylinder(s * 1.78, 4.13, 0, 0.69, 0.69, 0.45, 10, { ...porcelain, axis: 'x' });
  w.markSpinRange(start, SPIN_PART.PENDULUM, 0, 5.37);
  windingHouse(w);
}

// Signs built by the roadside fair, including the hat on the machine that ate the keys.
function attraction(w: Workshop, gator: boolean) {
  w.foot(4.52, 2.05);
  if (gator) {
    w.course(0, 0.18, 0, 3.99, 0.54, 1.69, 0.4, moss);
    for (let i = -4; i <= 4; i++) {
      w.drum(i * 0.38, 0.91, 0.61, 0.05, 0.42, porcelain, 4, 0.16);
      w.drum(i * 0.38, 1.98, 0.61, 0.16, 0.42, porcelain, 4, 0.05);
    }
    w.course(0, 2.19, 0, 4.34, 0.76, 1.82, 0.46, lime);
    for (const s of sides) {
      w.drum(s * 0.73, 3.1, 0.46, 0.37, 0.46, porcelain, 7);
      w.box(s * 0.73, 3.13, 0.83, 0.15, 0.26, 0.08, ink);
    }
    w.drum(0, 3.31, -0.19, 1.55, 0.13, sand, 12);
    w.drum(0, 3.74, -0.19, 0.72, 0.81, sand, 12, 0.94);
    w.drum(0, 3.52, -0.19, 0.92, 0.2, enamel, 12);
    w.box(0, 1.45, -0.52, 3.17, 1.73, 0.53, ink);
    w.box(0, 1.43, -0.18, 0.84, 0.21, 0.17, amber);
  } else {
    w.course(0, 1.32, 0, 3.6, 1.14, 1.57, 0.33, sand);
    for (const s of sides) {
      w.beam([s * 0.96, 2, 0], [s * 1.51, 5.3, 0], 0.61, sand);
      w.box(s * 1.47, 5.42, 0.43, 0.94, 0.82, 1.61, brass);
      w.box(s * 1.47, 5.48, 1.25, 0.66, 0.2, 0.12, amber);
      for (const x of [-0.29, 0.29]) w.box(s * 1.47 + x, 6.04, 0.29, 0.12, 0.67, 0.12, copper);
      for (const z of [-0.47, 0.47]) w.box(s * 1.42, 0.78, z, 0.34, 1.22, 0.34, concrete);
      for (let j = 0; j < 4; j++) w.box(s * (1.07 + j * 0.11), 2.63 + j * 0.62, 0.33, 0.29, 0.34, 0.06, cedar);
    }
  }
}

export function createHomeWorks(): ModelMap {
  const result: ModelMap = {};
  const halls = {
    ironbloom: timeOffice,
    glassbone: mailTower,
    chitin: shedRib,
    aurelia: reception,
    rustborn: flatbeds,
  };
  for (const [name, make] of Object.entries(halls)) {
    const model = 'campaign_home_' + name;
    install(result, model, (w) => {
      make(w);
      fitCampaignScreen(w, model);
    });
  }
  install(result, 'campaign_home_alligator', (w) => attraction(w, true));
  install(result, 'campaign_home_giraffe', (w) => attraction(w, false));
  installHomeWings(result);
  return result;
}
