import { kitchenDisplay } from './destinationBoard.js';
import {
  Workshop,
  install,
  paint,
  amber,
  beacon,
  blue,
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
  porcelain,
  solar,
  steel,
  type Paint,
} from '../environment/workshop.js';
import { forecourt } from './forecourts.js';
import { SPIN_PART } from '../../engine/meshBuilder.js';
import type { ModelMap } from '../models.js';
import { districtModelId, type DistrictLandmark } from './districtKit.js';

// Seen from a command camera, roof silhouettes, signal lights and apertures
// carry most of the detail. +Z faces the road. One static mesh per site.
const red = paint([0.86, 0.16, 0.058]);
const heat = paint([1, 0.23, 0.035], 1.15);
const violet = paint([0.68, 0.37, 1], 0.82);
const ice = paint([0.2, 0.85, 1], 0.79);
const sap = paint([0.68, 1, 0.26], 0.61);
const sides = [-1, 1];

function ring(w: Workshop, x: number, y: number, z: number, r: number, depth: number, material: Paint, flat = false) {
  for (let i = 0; i < 16; i++) {
    const a = (i * Math.PI) / 8,
      c = Math.cos(a) * r,
      s = Math.sin(a) * r;
    if (flat) w.box(x + s, y, z + c, r * 0.405, depth, 0.17, material, a);
    else w.box(x + s, y + c, z, r * 0.405, 0.18, depth, material, 0, -a);
  }
}
function radial(w: Workshop, y: number, r: number, count: number, width: number, depth: number, p: Paint, tilt = 0) {
  for (let i = 0; i < count; i++) {
    const a = (i * Math.PI * 2) / count;
    w.box(r * Math.sin(a), y, r * Math.cos(a), width, depth, 0.28, p, a, 0, tilt);
  }
}
function struts(w: Workshop, height: number, span: number, p: Paint) {
  for (const s of sides) {
    const x = s * span;
    w.course(x, -0.14, 0, 0.78, 0.53, 1.6, 0.13, iron);
    w.box(x, height / 2, 0, 0.4, height, 0.55, p);
    w.box(x, height * 0.65, 0.29, 0.13, height * 0.58, 0.04, light);
    w.beam([x, 0.36, 0.59], [x, height * 0.6, 0], 0.16, steel);
    w.box(x, height + 0.09, 0, 0.47, 0.22, 0.5, beacon);
  }
}
function counter(w: Workshop, p: Paint, sign: Paint) {
  w.foot(3.45, 2.12);
  w.course(0, 0.17, 0, 3.19, 0.94, 1.96, 0.23, p);
  w.course(0, 1.11, 0, 3.03, 1, 1.87, 0.25, glass);
  w.course(0, 2.11, 0, 3.47, 0.18, 2.21, 0.24, sign);
  w.course(0, 2.29, 0, 3.6, 0.22, 2.28, 0.26, iron);
  w.box(0, 1.06, 1.07, 2.7, 0.1, 0.47, steel);
  for (const s of sides) w.box(s * 0.88, 1.63, 0.96, 0.08, 1, 0.11, brass);
  w.vent(-0.87, 2.51, -0.1, 1, 0.68);
  w.mast(1.23, 2.51, -0.66, 1.16);
}
function coach(w: Workshop, school: boolean) {
  const enamel = school ? brass : blue;
  w.course(0, 0.35, 0, 5.26, 0.48, 1.86, 0.21, ink);
  w.course(0, 0.81, 0, 5.36, 0.87, 2, 0.28, enamel);
  w.course(0, 1.68, 0, 5.39, 0.13, 2.02, 0.28, porcelain);
  w.course(0, 1.81, 0, 5.3, 0.78, 1.95, 0.31, glass);
  w.course(0, 2.59, 0, 5.36, 0.2, 2.07, 0.32, enamel);
  for (const s of sides) {
    for (let j = -2; j <= 2; j++) w.box(j * 0.84, 2.2, s * 0.99, 0.076, 0.78, 0.06, porcelain);
    for (const x of [-1.86, 1.86]) {
      w.addCylinder(x, 0.52, s * 0.95, 0.48, 0.48, 0.28, 10, { ...ink, axis: 'z' });
      w.addCylinder(x, 0.52, s * 1.11, 0.23, 0.23, 0.06, 8, { ...steel, axis: 'z' });
    }
    w.box(2.69, 1.22, s * 0.54, 0.07, 0.21, 0.31, light);
  }
  w.vent(-1.44, 2.79, 0, 1.09, 1.28);
  if (school) {
    w.box(0, 1.16, 1.04, 4.6, 0.13, 0.06, red);
    w.box(0.08, 2.89, 0, 1.17, 0.2, 1.35, iron);
    for (const x of [-0.32, 0.32]) w.box(x, 3.12, 0, 0.37, 0.28, 1.17, amber);
    w.mast(1.96, 2.8, 0, 1.2);
  } else {
    for (const s of sides) {
      w.beam([0.3, 2.75, s * 0.36], [1.21, 3.65, s * 0.36], 0.095, iron);
      w.beam([1.21, 3.65, s * 0.36], [-0.21, 4.06, s * 0.36], 0.09, steel);
    }
    w.box(-0.21, 4.08, 0, 0.19, 0.09, 2.67, copper);
    w.box(-0.07, 2.2, 1, 1.08, 0.71, 0.08, ink);
    for (const dy of [0, 0.24]) w.plate(-0.08, 2.19 + dy, 1.05, 0.36, 0.07, amber);
    w.plate(0.07, 2.19, 1.05, 0.07, 0.52, amber);
    w.plate(-0.23, 2.32, 1.05, 0.07, 0.26, amber);
  }
}

const sites: Record<DistrictLandmark, (w: Workshop) => void> = {
  castingBed(w) {
    w.foot(4.6, 3.9);
    w.drum(0, 0.52, 0, 1.86, 0.75, iron, 16, 2.04);
    w.drum(0, 0.94, 0, 1.67, 0.14, heat, 16);
    w.drum(0, 1, 0, 1.1, 0.25, ink, 16);
    ring(w, 0, 1.09, 0, 1.44, 0.14, amber, true);
    radial(w, 1, 1.84, 8, 0.48, 0.42, steel);
    for (const x of [-1.97, 1.97]) w.drum(x, 1.54, -1.28, 0.22, 2.81, copper, 8, 0.32);
  },
  ringCrane(w) {
    struts(w, 4.6, 2.05, copper);
    w.box(0, 4.48, 0, 4.8, 0.42, 0.6, brass);
    for (const s of sides) w.box(s * 0.64, 3.87, 0, 0.055, 1.03, 0.055, ink);
    ring(w, 0, 2.12, 0, 1.4, 0.41, iron);
    ring(w, 0, 2.12, 0.23, 1.4, 0.06, amber);
    w.box(0, 4.79, 0, 1.75, 0.34, 0.94, red);
  },
  lockRod(w) {
    w.foot(2.7, 2.68);
    w.drum(0, 0.78, 0, 1.07, 1.25, iron, 10, 1.32);
    w.drum(0, 2.52, 0, 0.58, 3.5, copper, 8);
    for (const h of [1.43, 1.76, 3.48, 3.8]) w.drum(0, h, 0, 0.73, 0.14, h > 3 ? heat : brass);
    radial(w, 1.26, 1.08, 6, 0.4, 1.88, steel, 0.19);
    w.drum(0, 4.31, 0, 0.97, 0.22, ink);
    w.box(0, 4.45, 0, 1.38, 0.09, 0.24, amber);
  },
  ballotHall(w) {
    counter(w, red, amber);
    for (const i of [-1, 0, 1]) {
      const h = i === 0 ? 2.18 : 1.51;
      w.box(i * 0.86, 2.51 + h * 0.5, 0.43, 0.59, h, 0.19, copper);
      w.plate(i * 0.86, 2.48 + h, 0.54, 0.53, 0.17, amber);
      for (let j = 1; j <= 3; j++) w.plate(i * 0.86, 2.63 + j * 0.28, 0.54, 0.35, 0.08, porcelain);
    }
  },
  weighbridge(w) {
    w.foot(4.62, 3.4);
    for (let i = -3; i <= 3; i++) w.box(i * 0.57, 0.22, 0, 0.49, 0.1, 2.94, steel);
    for (const s of sides) w.box(s * 2.07, 0.29, 0, 0.15, 0.22, 3.24, amber);
    w.box(0, 1.62, -1.45, 0.36, 3.1, 0.33, iron);
    w.addCylinder(0, 2.92, -1.45, 1.1, 1.1, 0.36, 16, { ...brass, axis: 'z' });
    w.addCylinder(0, 2.92, -1.25, 0.91, 0.91, 0.09, 16, { ...ink, axis: 'z' });
    for (let i = -3; i <= 3; i++)
      w.box(0.7 * Math.sin(i * 0.43), 2.92 + 0.7 * Math.cos(i * 0.43), -1.18, 0.08, 0.25, 0.06, amber, 0, -i * 0.43);
    w.beam([0, 2.92, -1.1], [0.57, 3.3, -1.1], 0.11, light);
  },
  streetEye(w) {
    w.drum(0, 0.56, 0, 0.42, 1.32, ink, 8, 0.88);
    w.box(0, 1.88, 0, 0.29, 3.52, 0.23, steel);
    for (const x of [-0.42, 0, 0.42]) w.box(x, 1.11, 0.21, 0.14, 1.12, 0.12, x ? ice : violet);
    ring(w, 0, 3.69, 0, 0.96, 0.26, ice);
    w.addCylinder(0, 3.69, 0, 0.48, 0.48, 0.52, 10, { ...glass, axis: 'z' });
    w.addCylinder(0, 3.69, 0.31, 0.29, 0.29, 0.14, 8, { ...violet, axis: 'z' });
    w.box(0.19, 3.86, 0.4, 0.11, 0.1, 0.06, light);
  },
  dispensary(w) {
    counter(w, porcelain, mint);
    w.box(0, 3.26, 0.49, 1.34, 1.34, 0.17, glass);
    w.box(0, 3.26, 0.62, 0.31, 1.1, 0.12, mint);
    w.box(0, 3.26, 0.62, 1.1, 0.31, 0.12, mint);
    for (let i = -2; i <= 2; i++) w.drum(i * 0.35, 1.32, 1.16, 0.105, 0.35, i === 0 ? violet : ice, 6);
  },
  memoryRack(w) {
    w.foot(3.83, 2.64);
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.67;
      w.course(x, 0.17, 0, 0.53, 2.32, 1.76, 0.12, glass);
      for (const s of sides) w.beam([x, 2.4, s * 0.81], [x, 3.19, 0], 0.13, porcelain);
      w.box(x, 1.64, 0.92, 0.15, 1.3, 0.08, i === 0 ? violet : ice);
      w.box(x, 3.2, 0, 0.36, 0.12, 0.33, light);
    }
  },
  ringline(w) {
    struts(w, 3.1, 2.13, steel);
    w.course(0, 3.06, 0, 5.61, 0.26, 1.31, 0.25, ink);
    w.course(0, 3.32, 0, 5.81, 0.16, 1.39, 0.2, ice);
    w.course(0, 3.48, 0, 5.6, 0.76, 1.4, 0.39, glass);
    w.course(0, 4.24, 0, 5.33, 0.25, 1.42, 0.32, solar);
    for (let i = -3; i <= 3; i++) w.box(i * 0.69, 3.87, 0, 0.07, 0.8, 1.42, steel);
    w.cells(0, 4.5, 0, 3.4, 0.83);
  },
  signalBox(w) {
    counter(w, blue, ice);
    for (let i = -1; i <= 1; i++) {
      w.box(i * 0.6, 3.34, 0.58, 0.16, 1.63, 0.14, steel);
      w.box(i * 0.6, 3.92 + i * 0.33, 0.58, 0.42, 0.62, 0.25, ink);
      w.plate(i * 0.6, 3.93 + i * 0.33, 0.72, 0.25, 0.31, [violet, amber, ice][i + 1]);
    }
  },
  clutch(w) {
    w.drum(0, 0.27, 0, 1.86, 0.68, leaf, 9, 1.26);
    radial(w, 0.83, 1.56, 9, 0.64, 1.39, moss, 0.44);
    for (const [x, z, h] of [
      [-0.69, -0.37, 1.82],
      [0.58, -0.43, 2.16],
      [0, 0.64, 1.42],
    ]) {
      w.drum(x, 0.56 + h * 0.33, z, 0.64, h * 0.68, porcelain, 9, 0.46);
      w.drum(x, 0.55 + h * 0.82, z, 0.2, h * 0.36, lime, 9, 0.64);
      w.drum(x, 0.55 + h * 0.68, z, 0.655, 0.085, sap, 9);
    }
  },
  rootArch(w) {
    for (const s of sides) {
      w.drum(2 * s, 0.43, 0, 0.42, 1.01, leaf, 6, 0.87);
      for (const z of [-0.54, 0.49]) {
        w.beam([2 * s, 0.2, z], [1.68 * s, 2.95, z], 0.42, moss);
        w.beam([1.68 * s, 2.95, z], [0, 4.23, 0], 0.38, lime);
        w.beam([1.9 * s, 1.68, z], [1.21 * s, 3.26, z], 0.13, sap);
      }
      w.beam([s * 1.7, 2.78, 0.31], [s * 2.38, 3.8, 0], 0.17, leaf);
    }
    w.drum(0, 3.81, 0, 0.47, 0.81, sap, 6, 0.08);
  },
  ventFan(w) {
    w.drum(0, 0.61, 0, 1.61, 1.33, iron, 12, 1.85);
    ring(w, 0, 1.4, 0, 1.43, 0.33, brass, true);
    const rotor = w.vertexCount;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      w.box(0.74 * Math.sin(a), 1.42, 0.74 * Math.cos(a), 0.49, 0.16, 1.09, moss, a + 0.35, 0.18);
    }
    w.markSpinRange(rotor, SPIN_PART.RADAR_Y, 0, 0);
    w.drum(0, 1.52, 0, 0.36, 0.38, sap);
    radial(w, 0.85, 1.66, 6, 0.29, 0.82, mint);
  },
  harnessRail(w) {
    struts(w, 3.16, 2.25, iron);
    w.box(0, 3.08, 0, 4.57, 0.21, 0.29, brass);
    for (let i = -4; i <= 4; i++) {
      const x = i * 0.45;
      w.box(x, 2.82, 0, 0.095, 0.53, 0.1, steel);
      if (i === 1) continue;
      for (const s of sides) w.beam([x, 2.62, 0], [x + s * 0.17, 1.25, 0.12], 0.095, i === -2 ? sap : porcelain);
      w.box(x, 1.28, 0.12, 0.38, 0.19, 0.19, leaf);
    }
  },
  nurseryPod(w) {
    w.drum(0, 0.53, 0, 1.13, 1.16, leaf, 8, 1.54);
    radial(w, 1.4, 1.1, 6, 0.57, 2.21, lime, -0.22);
    w.drum(0, 1.51, 0, 0.92, 1.21, mint, 8, 0.56);
    w.drum(0, 2.37, 0, 0.22, 0.63, sap, 8, 0.92);
    for (const s of sides) w.beam([s * 0.76, 1.4, 0], [s * 1.64, 3.36, 0], 0.21, moss);
  },
  tideGate(w) {
    struts(w, 3.68, 2.07, porcelain);
    w.box(0, 3.47, 0, 4.8, 0.53, 1.04, brass);
    w.box(0, 3.47, 0.54, 3.52, 0.18, 0.06, ice);
    for (const s of sides) {
      w.drum(s * 1.96, 1.28, 0.39, 0.18, 2.32, steel);
      for (let i = 0; i < 5; i++) w.box(s * 2.07, 0.64 + i * 0.39, 0.66, i % 2 ? 0.25 : 0.47, 0.095, 0.07, amber);
      w.drum(s * 1.48, 3.97, 0, 0.33, 0.57, glass);
    }
  },
  heliostat(w) {
    w.drum(0, 0.46, 0, 1.21, 1, porcelain, 8, 1.67);
    w.drum(0, 1.44, 0, 0.42, 1.46, brass);
    ring(w, 0, 2.27, 0, 2.06, 0.14, amber, true);
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      w.box(Math.sin(a) * 1.28, 2.19, 1.28 * Math.cos(a), 0.89, 0.16, 1.68, solar, a, 0, -0.24);
      w.box(Math.sin(a) * 1.28, 2.29, 1.28 * Math.cos(a), 0.06, 0.05, 1.64, brass, a, 0, -0.24);
    }
    w.drum(0, 2.58, 0, 0.14, 1.61, light, 6, 0.42);
  },
  glasshouse(w) {
    w.foot(4.47, 2.8);
    w.course(0, 0.17, 0, 4.3, 0.8, 2.63, 0.26, porcelain);
    w.course(0, 0.97, 0, 4, 1.42, 2.45, 0.27, glass);
    w.course(0, 2.39, 0, 3.99, 0.17, 2.43, 0.27, amber);
    for (let i = -2; i <= 2; i++) {
      const x = i * 0.81;
      for (const s of sides) w.beam([x, 2.51, 1.21 * s], [x, 3.43, 0], 0.13, brass);
      w.drum(x, 2.79, 0, 0.29, 0.59, i % 2 ? leaf : lime, 6, 0.4);
      w.box(x, 1.63, 1.26, 0.1, 1.5, 0.11, brass);
    }
    w.box(0, 3.43, 0, 4.28, 0.18, 0.18, light);
  },
  skyLift(w) {
    struts(w, 4.7, 1.8, porcelain);
    w.box(0, 4.46, 0, 3.93, 0.37, 0.72, steel);
    w.course(0, 1.09, 0, 3.14, 0.57, 1.97, 0.2, brass);
    w.course(0, 1.66, 0, 3.01, 1.32, 1.86, 0.22, glass);
    w.course(0, 2.98, 0, 3.14, 0.33, 1.98, 0.22, porcelain);
    for (const s of sides) {
      w.box(s * 0.78, 3.84, 0, 0.11, 1.25, 0.11, ink);
      w.box(s * 0.27, 2.31, 0.94, 0.13, 1.32, 0.13, light);
    }
  },
  uplink(w) {
    w.drum(0, 0.58, 0, 1.17, 1.31, porcelain, 8, 1.68);
    w.drum(0, 2.34, 0, 0.36, 2.68, glass, 8, 0.75);
    for (let i = 0; i < 3; i++) ring(w, 0, 1.44 + i * 0.81, 0, 1.05 + i * 0.24, 0.14, i === 1 ? brass : amber, true);
    radial(w, 2.43, 0.87, 6, 0.26, 2.84, brass, 0.24);
    w.drum(0, 4.27, 0, 0.05, 1.84, light, 6, 0.41);
  },
  roadSchool(w) {
    coach(w, true);
  },
  transitNine(w) {
    coach(w, false);
  },
  rigJack(w) {
    w.foot(3.5, 3.04);
    for (const s of sides) {
      w.drum(s * 1.32, 1.27, -0.71, 0.21, 2.39, red);
      w.beam([s * 1.32, 0.28, 0.9], [s * 1.32, 2.21, -0.71], 0.21, steel);
    }
    w.box(0, 2.45, -0.71, 3.42, 0.32, 0.4, brass);
    w.box(0, 1.78, -0.71, 0.11, 1.3, 0.11, ink);
    w.addCylinder(0, 1.18, -0.5, 0.91, 0.91, 0.7, 12, { ...ink, axis: 'z' });
    w.addCylinder(0, 1.18, -0.12, 0.54, 0.54, 0.14, 10, { ...copper, axis: 'z' });
    w.addCylinder(0, 1.18, 0, 0.28, 0.28, 0.16, 8, { ...steel, axis: 'z' });
    for (let i = 0; i < 3; i++) w.box(-0.78 + i * 0.7, 0.27, 0.99, 0.46, 0.2, 0.35, i === 0 ? amber : iron);
  },
  deedBooth(w) {
    counter(w, copper, amber);
    w.box(0, 3.31, 0.32, 0.16, 1.72, 0.16, steel);
    w.course(0, 3.09, 0.32, 2.61, 1.25, 0.28, 0.12, red);
    for (let i = -2; i <= 2; i++) w.plate(i * 0.41, 3.71, 0.47, 0.19, 0.79, light);
    w.box(0, 1.13, 1.17, 1.19, 0.1, 0.4, porcelain);
  },
  roadKitchen(w) {
    counter(w, cedar, heat);
    kitchenDisplay(w, 0, 1.839, 1.053, 1);
    for (let i = -2; i <= 2; i++) w.box(i * 0.62, 2.3, 1.3, 0.61, 0.13, 1.22, i % 2 ? red : porcelain, 0, 0, 0.19);
    w.drum(0.31, 3.08, -0.56, 0.21, 1.37, iron);
    w.drum(0.31, 3.73, -0.56, 0.36, 0.16, brass);
    for (const s of sides) w.addCylinder(s * 1.11, 0.52, 1, 0.48, 0.48, 0.38, 10, { ...ink, axis: 'z' });
  },
  bellCradle(w) {
    w.drum(0, 0.16, 0, 1.97, 0.47, iron, 12);
    radial(w, 0.59, 1.72, 8, 0.42, 0.77, steel, -0.17);
    ring(w, 0, 0.51, 0, 1.34, 0.18, ice, true);
    ring(w, 0, 2.28, 0, 1.84, 0.27, brass);
    ring(w, 0, 2.28, 0, 1.49, 0.12, light);
    for (const s of sides) w.beam([s * 1.58, 0.35, 0.56], [s * 1.91, 2.35, 0], 0.18, copper);
  },
};
export function createDistrictModels(): ModelMap {
  const models: ModelMap = {};
  for (const key of Object.keys(sites) as DistrictLandmark[]) {
    install(models, districtModelId(key), (w) => {
      forecourt(w, key);
      sites[key](w);
    });
  }
  return models;
}
