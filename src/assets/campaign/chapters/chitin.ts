import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { Growth, sides, turn } from '../../buildings/chitin/anatomy.js';
import { C } from '../../buildings/chitin/palette.js';
import {
  Workshop,
  amber,
  blue,
  brass,
  copper,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  porcelain,
  steel,
  type Paint,
} from '../../environment/workshop.js';
import type { MaterialDef } from '../../models.js';

const pulse = (m: MaterialDef): MaterialDef => ({ ...m, blinkMode: BLINK_MODE.PIPELINE_PULSE });
const sulphur = pulse(C.gold);
const sap = pulse(C.acid);
const brine = { ...C.gleam, color: [0.19, 0.76, 0.96], emissive: 0.52 } satisfies MaterialDef;
const blood = { ...C.gum, color: [0.93, 0.11, 0.14], emissive: 0.34 } satisfies MaterialDef;
const salt = { ...C.alloy, color: [0.9, 0.93, 0.95] } satisfies MaterialDef;
const coral = paint([0.99, 0.34, 0.14], 0.15);
const tide = pulse(brine);
const switchLight = { ...mint, blinkMode: BLINK_MODE.VALVE_INDICATOR };

// Shell and municipal fittings share a draw. Keep the pivots in lot space.
function cast(build: (m: Growth, w: Workshop) => void) {
  return (w: Workshop) => {
    const m = new Growth();
    build(m, w);
    w.merge(m);
  };
}

function dial(w: Workshop, x: number, y: number, z: number, r: number, face: Paint) {
  w.addPrism(x, y, z, 14, r, r, 0.33, { ...iron, axis: 'z' });
  w.addPrism(x, y, z + 0.19, 14, 0.84 * r, 0.84 * r, 0.07, { ...face, axis: 'z' });
  for (let i = -4; i <= 4; i++) {
    const a = 0.52 * i;
    w.box(
      x + 0.69 * r * Math.sin(a),
      y + 0.69 * r * Math.cos(a),
      z + 0.24,
      0.06 * r,
      0.19 * r,
      0.04,
      i === 4 ? blood : ink,
      0,
      -a
    );
  }
  const start = w.vertexCount;
  w.box(x - 0.09 * r, y + 0.24 * r, z + 0.29, 0.095 * r, 0.79 * r, 0.06, blood, 0, 0.36);
  w.markSpinRange(start, SPIN_PART.PENDULUM, x, y);
  w.addPrism(x, y, z + 0.32, 6, r * 0.16, r * 0.16, 0.1, { ...brass, axis: 'z' });
}

// 01. Through the ribs at the spring the scratches are visible on the
// inside wall. Six hollow cups catch the yellow water around Tik's spoon.
const springCave = cast((m, w) => {
  w.drum(0, 0.16, 0, 5.16, 0.63, C.earth, 14, 5.79, 0.88);
  m.rim(0, 0.65, 0, 4.85, 0.66, 0.28, C.horn, 14, 4.22, C.root);
  w.drum(0, 0.51, 0, 4.28, 0.1, amber, 14, 4.28, 0.86);
  for (let i = 0; i < 3; i++) {
    const z = 1.02 - 1.63 * i,
      r = 4.22 - i * 0.51,
      h = 5.57 - i * 0.85;
    m.rib(z, r, 0, h, 0.39);
    m.vault(z - 0.86, r, 0, h, 1.99, true);
    for (const s of sides) {
      m.scale(s * r, 0.1, z, (s * Math.PI) / 2, 1.36, 2.96, 1.24, C.root, C.horn);
      m.stem(
        [
          [s * r, 1.04, z + 0.74, 0.2],
          [s * r * 0.83, 3.09, z + 0.61, 0.11],
          [s * r * 0.54, h * 0.89, z + 0.51, 0.04],
        ],
        sulphur
      );
    }
  }
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6;
    const x = 2.6 * Math.sin(a),
      z = 2.13 * Math.cos(a);
    w.drum(x, 0.67, z, 0.75, 0.38, C.bone, 8, 0.51);
    w.drum(x, 0.87, z, 0.59, 0.06, sulphur, 8);
    w.drum(x + 0.08, 0.91, z, 0.31, 0.03, C.sun, 6, 0.31, 0.56);
    for (const s of sides) {
      const u = (i - 2.5) * 0.67 + s * 0.096;
      w.beam([u, 1.2, -2.62], [u + 0.19, 2.1, -2.62], 0.064, C.throat);
    }
  }
  w.course(0, 0.34, -2.95, 4.5, 2.29, 0.55, 0.24, C.bone);
  w.beam([-0.76, 0.61, 0.71], [0.56, 1.79, -0.23], 0.16, C.glint);
  m.sac(0.8, 1.96, -0.36, 0.63, 0.28, 0.41, C.alloy, C.gleam);
  for (const s of sides) m.cluster(3.93 * s, 2.35, 1.21, 0.32, true);
});

// The old survey animal's inverted spare stamping jig, one foot unbolted.
function foxStand(w: Workshop) {
  w.foot(4.86, 3.44);
  w.course(0, 0.15, -0.4, 2.89, 1.17, 1.64, 0.37, coral);
  w.addPrism(0, 1.44, -0.39, 10, 0.75, 0.75, 2.87, { ...iron, axis: 'x' });
  for (const s of sides) {
    for (let j = -1; j <= 1; j++) {
      const root = [s * 1.07, 1.42, j * 0.53 - 0.39] as const;
      const knee = [s * 1.93, 2.17, j * 1.04 - 0.39] as const;
      w.beam(root, knee, 0.23, steel);
      w.beam(knee, [s * 1.47, 2.73, j * 1.27 - 0.39], 0.16, brass);
      const loose = j === 1 && s === 1;
      w.drum(loose ? 1.91 : s * 1.47, loose ? 0.24 : 2.81, loose ? 1.27 : j * 1.27 - 0.39, 0.31, 0.18, coral, 6, 0.17);
    }
    w.box(s * 0.67, 1.07, 0.44, 0.36, 0.19, 0.14, amber);
  }
  dial(w, 0, 1.43, 0.42, 0.73, C.ivory);
}

// 02. Three drowned fare lanes. Each brass tooth carries its own note,
// rising through six timbres from the dark hinge to the chipped white tip.
function fareOrgan(w: Workshop) {
  w.foot(11.72, 5.2);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 3.24;
    w.course(x, 0.14, 0, 1.08, 2.16, 3.9, 0.29, glass);
    w.course(x, 2.3, 0, 1.15, 0.32, 3.98, 0.29, copper);
    w.plate(x, 1.47, 1.97, 0.68, 0.25, i === 2 ? amber : mint);
    w.box(x, 3.67, -1.45, 0.26, 3.58, 0.34, iron);
    w.box(x, 3.84, -1.25, 0.12, 2.19, 0.05, brass);
    if (i === 3) continue;
    const cx = x + 1.62;
    w.box(cx, 1.46, -0.26, 3.43, 0.43, 0.43, steel);
    w.addPrism(cx, 1.46, 0.16, 10, 0.53, 0.62, 0.87, { ...brass, axis: 'z' });
    const start = w.vertexCount;
    for (let j = 0; j < 6; j++) {
      const a = (turn * j) / 6,
        dx = Math.cos(a),
        dy = Math.sin(a);
      w.box(cx + dx * 0.76, 1.46 + dy * 0.76, 0.4, 0.91, 0.17, 0.28, j === 4 ? coral : copper, 0, a);
      w.box(cx + dx * 1.15, 1.46 + dy * 1.15, 0.4, 0.22, 0.27, 0.41, j === 4 ? amber : C.ivory, 0, a);
    }
    w.markSpinRange(start, SPIN_PART.TURBINE_Z, cx, 1.46);
    w.addPrism(cx, 1.46, 0.69, 7, 0.34, 0.37, 0.23, { ...mint, axis: 'z' });
    for (let j = -2; j <= 2; j++) w.plate(cx, 0.193, j * 0.31 + 1.63, 1.83, 0.17, iron, true);
  }
  w.course(0, 5.12, -1.44, 11.49, 0.91, 1.49, 0.31, blue);
  w.plate(0, 5.61, -0.68, 10.85, 0.57, ink);
  for (let i = 0; i < 6; i++) {
    const x = (i - 2.5) * 1.73;
    w.drum(x, 6.72 + i * 0.23, -1.44, 0.5, 1.76 + i * 0.46, brass, 8, 0.29);
    w.drum(x, 7.6 + i * 0.46, -1.44, 0.54, 0.17, porcelain);
    w.drum(x, 7.71 + i * 0.46, -1.44, 0.36, 0.06, ink);
    w.plate(x, 5.61, -0.66, 1.35, 0.19, i === 4 ? amber : switchLight);
  }
}

function saltPump(w: Workshop) {
  w.drum(0, 0.25, 0, 2.6, 0.78, steel, 10, 3);
  w.drum(0, 2.09, 0, 1.83, 3.22, salt, 10, 2.24);
  w.drum(0, 3.8, 0, 1.94, 0.23, brass, 10);
  w.drum(0, 4.28, 0, 0.85, 0.74, salt, 10, 1.96);
  w.box(0, 2.25, 1.98, 2.26, 0.83, 0.3, iron);
  for (let i = 0; i < 9; i++) w.plate((i - 4) * 0.2, 2.25, 2.14, i % 3 === 0 ? 0.16 : 0.07, 0.41, salt);
  for (const s of sides) {
    const x = 2.47 * s;
    w.drum(x, 1.47, 0, 0.41, 3.18, porcelain);
    w.box(2.09 * s, 3, 0, 1.53, 0.69, 0.72, salt);
    w.drum(x, 1.62, 0, 0.46, 0.24, tide);
  }
  dial(w, 0, 4.9, 0.52, 1.16, salt);
}

// 03. One brittle, unmoving tooth and a circulation of empty hatching
// trays. The taut thread is separate from the rotating bearing.
const toothCarousel = cast((m, w) => {
  w.drum(0, 0.26, 0, 5.31, 0.8, iron, 18, 5.73);
  m.rim(0, 0.88, 0, 5.42, 0.21, 0.34, C.bone, 18);
  w.drum(0, 0.79, 0, 2.28, 0.52, C.horn, 12);
  m.sac(0, 1.54, 0, 1.96, 1.43, 1.83, C.plate, C.ivory, 10);
  m.stem(
    [
      [0, 1.52, 0, 1.44],
      [-0.45, 4.7, 0, 1.31],
      [-0.24, 6.73, 0.26, 0.92],
      [0.63, 7.72, 0.44, 0.63],
      [1.86, 7.89, 0.4, 0.36],
      [2.7, 7.03, 0.65, 0],
    ],
    [C.bone, salt, C.glint, C.gleam],
    9
  );
  for (const s of sides) {
    m.scale(1.17 * s, 1.13, 0, s * 1.4, 1.52, 2.45, 1.14, C.bone, salt);
    w.drum(s * 3.21, 3.25, -4.25, 0.16, 6.48, brass, 6, 0.36);
    w.drum(s * 3.21, 6.63, -4.25, 0.23, 0.45, sulphur, 6);
    w.beam([s * 3.21, 6.6, -4.25], [2.57, 7.14, 0.59], 0.058, C.gleam);
  }
  const start = w.vertexCount;
  for (let i = 0; i < 10; i++) {
    const a = (turn * i) / 10,
      x = 3.79 * Math.sin(a),
      z = 3.79 * Math.cos(a);
    w.box(x, 1.02, z, 1.81, 0.41, 2.15, porcelain, a);
    w.box(x, 1.25, z, 1.52, 0.08, 1.86, glass, a);
    w.box(x, 1.31, z, 0.72, 0.08, 1.43, C.root, a);
    w.box(x * 1.23, 1.42, z * 1.23, 1.23, 0.2, 0.18, i === 0 ? blood : brass, a);
  }
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, 0);
});

function milkTrolley(w: Workshop) {
  w.box(0, 0.78, 0, 4.69, 0.33, 2.18, blue, 0, -0.09);
  for (const s of sides) {
    for (const x of [-1.55, 1.55]) {
      w.addPrism(x, 0.59 - x * 0.09, s * 1.09, 8, 0.61, 0.61, 0.26, { ...iron, axis: 'z' });
      w.addPrism(x, 0.59 - x * 0.09, s * 1.24, 6, 0.28, 0.28, 0.13, { ...brass, axis: 'z' });
    }
    w.beam([-2.2, 0.97, 0.71 * s], [-3.01, 1.68, 0.71 * s], 0.13, steel);
    w.box(-3, 1.68, s * 0.71, 0.51, 0.21, 0.26, s > 0 ? blood : brine);
  }
  for (let i = -1; i <= 1; i++) {
    const x = i * 1.42,
      y = 1.39 - x * 0.09;
    w.drum(x, y, 0, 0.55, 1.08, porcelain, 8, 0.66);
    w.drum(x, y + 0.5, 0, 0.61, 0.22, i < 0 ? blood : i > 0 ? blue : brass);
    w.drum(x, y + 0.67, 0, 0.35, 0.12, steel);
  }
}

// 04. Each filter has its own drop, casing and strap. A strip of red
// cloth on the eleventh hook, a heavy wet hood on the last.
const changeRail = cast((m, w) => {
  w.foot(16, 4.91);
  for (const s of sides) {
    const x = s * 7.49;
    w.course(x, 0.16, 0, 0.95, 1.37, 4, 0.19, steel);
    w.box(x, 4.11, -0.44, 0.61, 6.83, 0.79, iron);
    w.beam([x, 1.32, 1.79], [x, 4.98, -0.44], 0.29, copper);
    w.box(x, 6.3, 0, 0.21, 1.78, 0.18, tide);
  }
  w.box(0, 7.36, -0.43, 15.95, 0.44, 0.94, blue);
  w.box(0, 7.68, -0.43, 15.72, 0.16, 0.73, steel);
  w.box(0, 7.33, 0.08, 14.29, 0.14, 0.13, tide);
  w.course(0, 0.16, -0.27, 13.99, 0.46, 2.81, 0.27, steel);
  w.plate(0, 0.64, -0.27, 13.56, 2.41, glass, true);
  for (let i = 0; i < 40; i++) {
    const x = i === 39 ? 6.37 : -6.76 + i * 0.31;
    const y = 6.32 - ((i * 13) % 39) * 0.083 - (i % 3) * 0.17;
    const material = [C.horn, steel, porcelain, copper, blue][i % 5];
    const start = w.vertexCount;
    w.box(x, (7.24 + y) / 2, -0.46, 0.066, 7.24 - y, 0.1, i === 10 ? blood : steel);
    w.box(x, y, -0.33, 0.13, 0.14, 0.36, brass);
    if (i === 39) {
      w.box(x, 4.68, -0.22, 0.29, 3.47, 0.49, iron);
      w.addPrism(x, 2.91, 0, 9, 0.43, 0.73, 1.91, { ...blue, aspectZ: 1.21 });
      w.addPrism(x, 2.99, 0.54, 9, 0.51, 0.57, 0.32, { ...ink, axis: 'z' });
      w.addPrism(x, 2.98, 0.73, 9, 0.37, 0.37, 0.18, { ...tide, axis: 'z' });
      for (const s of sides) w.box(x + 0.47 * s, 1.65, 0, 0.17, 1.3, 0.42, steel);
    } else {
      w.addPrism(x, y - 0.24, -0.15, 5, 0.1, 0.139, 0.39 + (i % 7) * 0.068, { ...material, aspectZ: 1.53 });
      w.plate(x, y - 0.29, 0.057, 0.16, 0.13, i % 5 === 0 ? amber : light);
      if (i === 10) w.box(x, y - 0.89, 0.03, 0.18, 1.13, 0.19, blood, 0, 0.1);
    }
    w.markSpinRange(start, SPIN_PART.PENDULUM, x, 7.22);
    if (i === 39) {
      const drip = m.vertexCount;
      m.sac(x, 1.23, 0.24, 0.16, 0.25, 0.16, tide, C.glint, 5);
      m.markSpinRange(drip, SPIN_PART.PENDULUM, x, 7.22);
    }
  }
});

function coinFan(w: Workshop) {
  w.foot(6.45, 3.47);
  w.course(0, 0.12, -0.51, 5.52, 3.92, 1.93, 0.37, iron);
  w.addPrism(0, 2.74, 0.31, 14, 2.28, 2.46, 1.17, { ...copper, axis: 'z' });
  w.addPrism(0, 2.74, 0.91, 14, 2.01, 2.01, 0.09, { ...ink, axis: 'z' });
  const rotor = w.vertexCount;
  for (let i = 0; i < 5; i++) {
    const a = (turn * i) / 5;
    w.box(1.08 * Math.cos(a), 2.74 + 1.08 * Math.sin(a), 1.04, 1.59, 0.67, 0.14, blue, 0, a + 0.27);
    w.box(1.64 * Math.cos(a), 2.74 + 1.64 * Math.sin(a), 1.13, 0.31, 0.62, 0.08, brine, 0, a + 0.27);
  }
  w.markSpinRange(rotor, SPIN_PART.TURBINE_Z, 0, 2.74);
  w.addPrism(0, 2.74, 1.16, 8, 0.38, 0.48, 0.45, { ...brass, axis: 'z' });
  w.box(-2.26, 0.89, 1.23, 0.91, 1.52, 0.88, steel);
  w.plate(-2.26, 1.16, 1.69, 0.61, 0.16, amber);
  for (let i = 0; i < 6; i++)
    w.drum(-2.3 + i * 0.46, 0.23, 1.86 + 0.22 * Math.sin(i * 2), 0.21, 0.19 + (i % 3) * 0.09, brass, 6);
}

// 05. The folded toe and the split in the largest scale recur at the
// deep entrance. Only the membrane inside the salt rim moves.
function foldedToe(m: Growth) {
  m.stem(
    [
      [0, 2.35, -1.84, 1.43],
      [0, 1.61, 0, 1.59],
      [0, 0.87, 1.69, 0.87],
      [0, 0.51, 1.83, 0.49],
      [0, 0.35, 0.67, 0],
    ],
    [C.root, C.horn, C.bone, C.ivory],
    8
  );
  m.scale(0, 0.97, -1.43, 0, 1.72, 2.24, 2.73);
  m.scale(0, 0.65, -0.13, 0, 1.3, 1.76, 2.18, C.horn, C.bone);
  for (const s of sides) m.scale(s * 0.65, 2, -1.87, s * 0.54, 0.71, 1.79, 1.69, C.shell, C.ridge);
}

const sleepingHeart = cast((m, w) => {
  w.drum(0, 0.21, 0, 6.62, 0.75, porcelain, 17, 7.39, 0.83);
  m.rim(0, 0.89, 0, 6.32, 0.89, 0.34, salt, 17, 5.29, C.horn);
  w.drum(0, 0.63, 0, 5.5, 0.22, C.throat, 16, 5.54, 0.85);
  const start = m.vertexCount;
  m.sac(0, 1.44, -0.65, 4.13, 3.31, 3.8, C.root, pulse(blood), 13);
  for (const s of sides) {
    m.sac(s * 2.08, 2.34, -1.04, 2.18, 2.47, 2.67, blood, pulse(C.gum), 8);
    m.stem(
      [
        [s * 4.23, 0.78, 1.08, 0.44],
        [s * 3.32, 3.7, 0.33, 0.38],
        [s * 1.37, 4.59, -1.21, 0.31],
        [s * 0.84, 3.58, -2.71, 0.21],
      ],
      pulse(C.fang),
      6
    );
    for (let i = 0; i < 3; i++) {
      const z = i * 1.34 - 1.67;
      m.stem(
        [
          [s * 4.92, 0.64, z, 0.32],
          [s * 4.23, 1.65, z + 0.5, 0.23],
          [s * 3.49, 2.65, z + 0.46, 0.14],
        ],
        pulse(blood)
      );
    }
  }
  m.markSpinRange(start, SPIN_PART.BOB_Y, 0, 0);
  for (let i = 0; i < 12; i++) {
    const a = (turn * (i + 0.5)) / 12;
    if (Math.cos(a) > 0.83) continue;
    const x = Math.sin(a) * 5.74,
      z = Math.cos(a) * 4.71;
    m.scale(x, 0.74, z, a, 1.71, 1.37 + (i % 3) * 0.57, 1.34, C.bone, salt);
    m.hook(x, 1.04, z, a, 0.49, 2.63 + (i % 4) * 0.6, -2.05, C.horn, salt);
    m.gem(x * 1.06, 0.45, z * 1.04, 0.51, 1.39, C.horn, salt, C.glint);
  }
  const toe = new Growth();
  foldedToe(toe);
  m.merge(toe, 0, 0.46, 3.55);
});

function jarBar(w: Workshop) {
  w.foot(6.29, 2.71);
  w.course(0, 0.12, 0, 5.93, 1.27, 1.89, 0.16, blue);
  w.box(0, 1.45, 0, 6.34, 0.13, 2.07, brass);
  for (let i = -2; i <= 2; i++) {
    const x = i * 1.11;
    w.drum(x, 2.16, 0, 0.39, 1.32, i === 0 ? blood : glass, 7, 0.49);
    w.drum(x, 2.92, 0, 0.43, 0.24, brass, 7);
    w.plate(x, 2.26, 0.46, 0.53, 0.34, salt);
    w.plate(x, 2.24, 0.47, 0.36, 0.09, copper);
  }
  for (const s of sides) w.box(s * 2.85, 2.64, -0.79, 0.12, 3.21, 0.12, steel);
  w.box(0, 4.08, 0, 6.32, 0.2, 2.44, coral, 0, 0, 0.12);
  w.box(0, 3.91, 1.2, 6.38, 0.27, 0.13, porcelain);
}

// 06. A scale with a shrimp on its dial stands over four wet weighing
// boards. The whistle cables hang from the unsteady balance arm.
const auctionBalance = cast((m, w) => {
  w.foot(14.75, 7.32);
  for (let i = 0; i < 4; i++) {
    const x = (i - 1.5) * 3.38;
    w.course(x, 0.17, 1.56, 3.18, 0.59, 3.48, 0.34, steel);
    w.plate(x, 0.77, 1.56, 2.94, 3.17, glass, true);
    w.drum(x, 0.79, 1.56, 1.26, 0.036, ink, 3 + i, 1.26, 0.91);
    for (let j = 0; j < 6; j++) w.plate(x + (j - 2.5) * 0.42, 0.81, 3, 0.09, j % 2 === 0 ? 0.25 : 0.14, salt, true);
  }
  w.course(0, 0.17, -1.54, 3.41, 5.53, 2.37, 0.59, blue);
  for (const s of sides) {
    w.beam([s * 4.85, 0.17, -2.27], [s * 1.17, 4.95, -1.6], 0.45, copper);
    w.drum(s * 1.27, 5, -1.75, 0.31, 9.78, steel, 6);
    w.drum(s * 1.27, 9.8, -1.75, 0.55, 0.66, light, 6);
  }
  dial(w, 0, 5.2, -0.18, 2.98, salt);
  for (let j = 0; j < 6; j++) {
    const a = j * 0.63;
    m.sac(
      1.09 * Math.cos(a),
      5 + 0.75 * Math.sin(a),
      0.29,
      0.52 - j * 0.047,
      0.38 - j * 0.036,
      0.23,
      C.gum,
      C.ivory,
      5
    );
  }
  m.sac(1.31, 5.1, 0.5, 0.1, 0.12, 0.1, C.seam, C.throat, 5);
  const start = w.vertexCount;
  w.box(0, 8.86, -1.75, 12.17, 0.59, 0.79, brass);
  w.box(0, 9.22, -1.75, 11.26, 0.19, 0.41, iron);
  for (const s of sides) {
    const x = s * 5.55;
    for (const j of sides) w.beam([x, 8.82, -1.75], [x + j * 1.11, 3.88, -1.75], 0.1, steel);
    w.drum(x, 3.82, -1.75, 1.33, 0.51, copper, 9, 0.83);
    w.drum(x, 4.12, -1.75, 1.28, 0.17, brine, 9);
    w.addPrism(x, 4.56, -1.75, 7, 0.37, 0.64, 0.76, brass);
    w.box(x, 5.02, -1.75, 0.13, 0.37, 0.16, ink);
  }
  w.markSpinRange(start, SPIN_PART.PENDULUM, 0, 8.86);
});

const eelRack = cast((m, w) => {
  w.foot(6.58, 2.76);
  for (const s of sides) w.box(s * 2.88, 1.93, -0.4, 0.28, 3.87, 0.31, steel);
  w.box(0, 3.73, -0.39, 6.42, 0.23, 0.41, copper);
  for (let i = -3; i <= 3; i++) {
    const x = i * 0.79,
      y = 1.45 + Math.sin(i * 4) * 0.49;
    const start = m.vertexCount;
    m.stem(
      [
        [x, 3.71, -0.4, 0.04],
        [x, 3.12, -0.4, 0.04],
        [x, 3.02, -0.4, 0.24],
        [x + 0.19, 2.42, -0.26, 0.19],
        [x - 0.19, y, 0, 0.12],
        [x + 0.16, y - 0.54, 0.41, 0],
      ],
      [C.horn, C.glint, i % 2 ? brine : C.ridge, C.alloy, tide],
      5
    );
    m.markSpinRange(start, SPIN_PART.PENDULUM, x, 3.71);
  }
  w.course(0, 0.16, 0, 5.72, 0.42, 1.53, 0.26, blue);
  w.plate(0, 0.6, 0, 5.42, 1.21, glass, true);
});

// 07. Wet bark to the west, insulated copper to the east. The sap line
// ends at a pair of receptive cups, leaving the cut visible between them.
const speakingFork = cast((m, w) => {
  m.sac(0, 0.21, 0, 6.43, 1.34, 3.57, C.earth, C.root, 13);
  for (const s of sides) {
    const east = s === 1,
      skin = east ? C.horn : C.plate,
      sapColor = east ? sulphur : sap;
    const x = s * 4.76;
    m.stem(
      [
        [0, 0.3, 0, 2.03],
        [s * 2.61, 2.06, -0.3, 1.32],
        [x, 4.61, -0.29, 0.97],
        [s * 4.73, 7.1, -0.28, 0.68],
        [s * 3.42, 9.64, 0, 0.52],
        [s * 1.62, 10.09, 0, 0.22],
      ],
      [C.root, skin, skin, C.bone, C.ivory],
      7
    );
    for (let i = 0; i < 4; i++) {
      const z = -2.69 + i * 1.66;
      m.stem(
        [
          [s * 1.87, 1.87, 0, 0.59],
          [s * 3.9, 1.53, z * 0.74, 0.43],
          [s * 6.21, 0.22, z, 0.18],
          [s * 7.6, 0, z * 1.4, 0],
        ],
        skin
      );
      m.thorn(4.23 * s, 1.27, z * 0.8, 0.21, 1.25 * s, 1.38, 0.31, sapColor);
    }
    for (let i = 0; i < 3; i++) {
      const y = 2.21 + i * 1.77,
        cx = s * (i === 0 ? 3.58 : 4.67);
      m.scale(cx, y, -0.33, (s * Math.PI) / 2, 1.54, 2.44, 1.51, skin, east ? C.bone : C.ridge);
      m.hook(cx * 1.15, y + 0.7, 0.39, (s * Math.PI) / 2, 0.31, 2, 1.07, skin, sapColor);
      m.sac(cx - 0.33 * s, y + 0.71, 0.74, 0.67, 1.1, 0.61, east ? C.gum : C.moss, sapColor, 7);
    }
    m.stem(
      [
        [s * 0.61, 1.4, 0.65, 0.17],
        [s * 2.61, 2.56, 0.94, 0.18],
        [s * 3.95, 5.1, 1.21, 0.13],
        [s * 4.39, 7.1, 0.84, 0.11],
        [s * 3.22, 9.39, 0.46, 0.08],
        [s * 1.57, 9.98, 0.36, 0.072],
      ],
      sapColor,
      5
    );
    w.addPrism(s * 1.68, 10.12, 0, 9, 1.12, 0.43, 1.46, { ...C.bone, axis: 'x', rot: [0, 0, s > 0 ? Math.PI : 0] });
    w.addPrism(s * 0.92, 10.12, 0, 9, 0.86, 0.86, 0.11, { ...sapColor, axis: 'x' });
    m.sac(s * 0.84, 10.12, 0, 0.28, 0.54, 0.54, C.shell, sapColor, 6);
  }
});

const listeningBud = cast((m) => {
  m.sac(0, 0.37, 0, 2.72, 0.59, 1.79, C.shell, C.plate, 8);
  m.stem(
    [
      [0, 0, 0, 1.24],
      [-0.55, 1.82, -0.45, 0.69],
      [0, 3.16, -0.28, 0.49],
      [0, 3.67, 1.02, 0.72],
    ],
    [C.root, C.horn, C.bone],
    7
  );
  for (const s of sides) {
    m.hook(s * 0.49, 0.44, 0.15, s * 1.17, 0.34, 2.34, 1.56, C.horn, sap);
    m.scale(s * 0.47, 0.41, -0.3, s * 1.18, 1.13, 1.32, 1.71);
  }
  const horn = new Growth();
  horn.addPrism(0, 0, 0, 10, 1.73, 0.63, 1.61, C.bone);
  horn.rim(0, 0.92, 0, 1.81, 0.21, 0.27, C.ivory, 10);
  horn.addPrism(0, 0.85, 0, 10, 1.52, 1.52, 0.09, C.throat);
  horn.sac(0, 0.92, 0, 0.86, 0.27, 0.86, C.iris, pulse(C.pink));
  m.merge(horn, 0, 3.56, 0.52, 1.17);
});

// 08. Long Mother's ankle vanishes into a ridge of reef. The white marks
// are set on individual armor plates, far above the small workers' heads.
const curlingFoot = cast((m) => {
  m.stem(
    [
      [0, 0.15, -1.96, 4.78],
      [0, 4.27, -1.61, 5.63],
      [-1.15, 9.52, -1.93, 4.44],
      [-0.61, 14.38, -1.86, 3.87],
      [1.23, 17.05, -2.06, 3.09],
      [2.84, 18.39, -2.36, 0],
    ],
    [C.root, C.shell, C.plate, C.ridge, C.horn],
    11
  );
  for (let i = -1; i <= 1; i++) {
    const toe = new Growth();
    foldedToe(toe);
    const size = i === 0 ? 1.93 : 1.42;
    m.merge(toe, { pos: [i * 4.27, 0, 3.14 - Math.abs(i) * 0.75], rot: [0, i * 0.27, 0], scale: size });
  }
  for (let i = 0; i < 4; i++) {
    const y = 3.41 + i * 3.26,
      x = i === 3 ? 0 : -0.97,
      z = 3.41 - 0.54 * i;
    m.scale(x, y, z - 1.25, 0, 3.39, 3.85, 2.32, C.plate, C.ridge);
    for (const s of sides) {
      m.scale(x + s * (4.81 - 0.46 * i), y - 1.03, -1.27, s * 1.31, 3.66, 4.77, 2.13, C.shell, C.plate);
      m.hook(x + s * (5.48 - 0.42 * i), y + 0.56, -1.43, s * 1.59, 0.79, 3.58, 1.49, C.horn, C.bone);
      for (let j = 0; j < 3; j++) {
        // Match the sloping facet between the point, peak and side tooth.
        const u = 0.31 + j * 0.49;
        const h = 0.66 + j * 0.18 + (i % 2) * 0.23;
        const patch = (cx: number, cy: number, width: number, height: number) => {
          const point = (du: number, dv: number) => {
            const edge = (cx + du) / (3.39 * 0.85);
            const keel = ((cy + dv) / 3.85 - edge * 0.23) / 0.6;
            const depth = 2.32 * (1 - edge * 0.24 - keel * 0.09);
            return [x + s * (cx + du), y + cy + dv, z - 1.25 + depth + 0.024] as const;
          };
          const a = width / 2,
            b = height / 2;
          m.addQuad(point(-a, -b), point(a, -b), point(a, b), point(-a, b), salt, [0, 0, 1]);
        };
        patch(u, h, 0.29, 0.28);
        for (let k = -1; k <= 1; k++) patch(u + 0.111 * k, h + 0.24, 0.072, 0.2 - 0.044 * Math.abs(k));
      }
    }
  }
  for (const s of sides) {
    for (let i = 0; i < 3; i++) {
      const x = s * 4.92 + i * 0.17,
        y = 5.1 + i * 3.79;
      m.stem(
        [
          [x, y, -0.79, 0.47],
          [x + s * 0.91, y + 1.34, 0.16, 0.36],
          [x + s * 0.94, y + 2.17, 0.31, 0.25],
          [x + s * 1.54, y + 2.79, 0.68, 0],
        ],
        [C.gum, C.horn, pulse(C.pink)],
        5
      );
      m.cluster(x + s * 0.68, 0.16, 1.27, y + 1.01, true);
    }
  }
});

function gangBooth(w: Workshop) {
  w.foot(6.64, 3.84);
  w.course(-1.67, 0.16, 0, 2.91, 3.38, 3.43, 0.28, iron);
  w.box(-1.67, 2.42, 1.73, 2.32, 1.52, 0.16, glass);
  w.box(-1.67, 1.59, 1.94, 2.66, 0.17, 0.75, brass);
  w.plate(-1.67, 2.93, 1.83, 1.89, 0.13, light);
  w.box(1.53, 1.47, 0, 0.24, 2.76, 0.21, steel);
  w.box(1.51, 2.54, 0.27, 3.27, 1.66, 0.28, porcelain);
  w.plate(1.51, 2.54, 0.42, 3.08, 1.47, ink);
  for (let i = 0; i < 8; i++) w.box(0.25 + i * 0.36, 2.54, 0.44, 0.117, i % 4 === 3 ? 1.13 : 0.83, 0.05, salt, 0, 0.13);
  w.course(-1.65, 3.51, 0, 3.38, 0.28, 3.82, 0.36, coral);
  w.mast(-2.73, 3.79, -1.4, 1.77, sulphur);
}

// 09. Five pressure pipes over the drum. Two of the throats share a
// pitch, one has a short wet cough. The ceramic ring turns under the lip.
const washChoir = cast((m, w) => {
  w.drum(0, 0.47, -0.55, 5.38, 1.23, iron, 16, 6.31, 0.83);
  w.drum(0, 1.71, -0.55, 5.23, 1.34, blue, 16, 5.29, 0.82);
  m.rim(0, 2.67, -0.55, 5.39, 0.57, 0.37, salt, 16, 4.51, C.alloy);
  w.drum(0, 2.41, -0.55, 4.76, 0.26, glass, 16, 4.77, 0.81);
  const start = w.vertexCount;
  for (let i = 0; i < 18; i++) {
    const a = (turn * i) / 18;
    w.box(3.21 * Math.sin(a), 2.62, 3.21 * Math.cos(a) - 0.55, 0.46, 0.21, 1.11, i % 3 === 0 ? tide : steel, a + 0.51);
  }
  w.markSpinRange(start, SPIN_PART.RADAR_Y, 0, -0.55);
  const heights = [6.88, 9.63, 5.36, 9.63, 8.24];
  for (const [i, y] of heights.entries()) {
    const x = (i - 2) * 1.78,
      z = -1.26 + Math.abs(x) * 0.26;
    w.drum(x, (y + 2.34) / 2, z, 0.63, y - 2.34, salt, 8);
    w.drum(x, y - 0.88, z, 0.72, 0.46, copper, 8);
    w.drum(x, y, z, 0.76, 0.52, porcelain, 8, 0.61);
    w.drum(x, y + 0.27, z, 0.62, 0.04, ink, 8);
    w.drum(x, y + 0.31, z, 0.36, 0.06, i === 2 ? tide : mint, 8);
    w.box(x, y - 1.83, z + 0.63, 0.19, 1.05, 0.12, i === 2 ? switchLight : tide);
    w.box(x * 0.53, 1.36, 3.81, 0.74, 1.32, 0.37, iron);
    w.plate(x * 0.53, 1.36, 4.01, 0.54, 0.76, i === 2 ? amber : tide);
  }
  dial(w, 0, 3.28, 3.38, 1.67, porcelain);
  for (const s of sides) {
    m.stem(
      [
        [s * 5.92, 0, 1.51, 0.48],
        [s * 5.43, 2.44, 1.19, 0.47],
        [s * 4.52, 3.23, 0.72, 0.43],
        [s * 3.51, 3.45, 0, 0.33],
      ],
      [C.horn, C.bone, salt],
      7
    );
    m.sac(s * 3.61, 2.07, 2.64, 0.69, 1.12, 0.76, C.iris, pulse(C.pink));
  }
});

function pressureShoe(w: Workshop) {
  w.foot(4.63, 3.21);
  w.course(0, 0.16, -0.34, 3.54, 1.76, 1.72, 0.34, steel);
  w.addPrism(0, 1.67, 0.52, 12, 1.23, 1.54, 0.55, { ...ink, axis: 'z' });
  const start = w.vertexCount;
  for (let i = 0; i < 6; i++) {
    const a = (turn * i) / 6;
    w.box(Math.cos(a) * 0.63, 1.67 + Math.sin(a) * 0.63, 0.99, 1.41, 0.17, 0.15, brass, 0, a);
    w.box(Math.cos(a) * 1.21, 1.67 + Math.sin(a) * 1.21, 1.01, 0.21, 1.44, 0.24, coral, 0, a);
  }
  w.markSpinRange(start, SPIN_PART.TURBINE_Z, 0, 1.67);
  w.addPrism(0, 1.67, 1.14, 7, 0.31, 0.37, 0.29, { ...tide, axis: 'z' });
  w.drum(0, 2.55, -0.49, 0.47, 1.36, salt);
  w.drum(0, 3.31, -0.49, 0.69, 0.24, brass);
}

// Repeated objects stay low enough to see a single Stalker behind them.
function surveySock(w: Workshop) {
  w.drum(-0.77, 0.13, 0, 0.19, 0.39, steel, 5, 0.34);
  w.box(-0.77, 0.91, 0, 0.086, 1.87, 0.086, iron);
  const start = w.vertexCount;
  for (let i = 0; i < 3; i++) {
    w.addPrism(-0.49 + i * 0.51, 1.72 - i * 0.07, 0, 6, 0.31 - i * 0.057, 0.37 - i * 0.057, 0.54, {
      ...(i === 1 ? porcelain : sulphur),
      axis: 'x',
      rot: [0, 0, -0.14],
      capTop: false,
      capBottom: false,
    });
  }
  w.markSpinRange(start, SPIN_PART.PENDULUM, -0.77, 1.76);
}

const broodScoop = cast((m, w) => {
  w.drum(0, 0.22, 0, 1.04, 0.54, C.horn, 7, 0.61, 0.72);
  w.drum(0, 0.5, 0, 0.89, 0.04, C.moss, 7, 0.86, 0.69);
  for (const s of sides) m.hook(s * 0.82, 0.18, 0, s * 1.72, 0.14, 0.67, 0.47, C.bone, sap);
});

function goldFlag(w: Workshop) {
  w.box(-0.37, 0.84, 0, 0.14, 1.96, 0.14, copper);
  w.box(0.26, 1.48, 0, 1.34, 0.69, 0.09, brass);
  w.plate(0.1, 1.48, 0.05, 0.43, 0.42, porcelain);
  for (let i = 0; i < 4; i++) w.plate(0.49 + Math.floor(i / 2) * 0.18, 1.33 + (i % 2) * 0.25, 0.051, 0.08, 0.11, ink);
  w.box(-0.37, 1.91, 0, 0.23, 0.19, 0.22, sulphur);
}

function steamTins(w: Workshop) {
  w.box(0, 0.12, 0, 2.29, 0.31, 0.98, iron);
  for (let i = -1; i <= 1; i++) {
    w.drum(i * 0.66, 0.57, 0, 0.29, 0.67, steel, 5);
    w.drum(i * 0.66, 0.93, 0, 0.24, 0.12, [sulphur, tide, C.pink][i + 1], 4);
  }
}

function saltSkid(w: Workshop) {
  w.box(0, 0.25, 0, 2.77, 0.26, 1.38, copper);
  for (const s of sides) w.box(0, 0.11, 0.47 * s, 3.12, 0.28, 0.16, iron);
  for (let i = -1; i <= 1; i++) w.drum(i * 0.81, 0.58, 0, 0.34, 0.51 + i * 0.09, salt, 5, 0.55);
  w.beam([-1.29, 0.29, 0], [-1.54, 0.05, 0.79], 0.1, C.horn);
}

// The paired eyes have blue seed lanterns above a dark reflected waterline.
function dewReeds(w: Workshop) {
  for (const [x, z, h] of [
    [-0.68, 0.18, 1.21],
    [-0.42, -0.25, 0.87],
    [-0.06, -0.11, 1.72],
    [0.22, 0.26, 0.58],
    [0.64, -0.17, 1.05],
  ]) {
    w.drum(x, h * 0.43, z, 0.046, h * 1.24, C.root, 5, 0.12);
    w.drum(x, h, z, 0.105, 0.37, glass, 6, 0.18);
    w.drum(x, h + 0.22, z, 0.027, 0.16, tide, 6, 0.12);
    w.beam([x, 0.09, z], [x * 1.33, h * 0.71, z + 0.26], 0.069, C.root);
  }
}

function tideGauge(w: Workshop) {
  w.box(0, 0.82, 0, 0.49, 1.99, 0.39, steel);
  w.box(0, 0.39, 0, 0.54, 0.94, 0.47, glass);
  for (let i = 0; i < 9; i++)
    w.plate(0, 0.19 + i * 0.179, 0.249, i % 3 === 0 ? 0.41 : 0.22, 0.071, i === 4 ? brine : salt);
  w.drum(0, 1.86, 0, 0.28, 0.21, coral, 6);
}

const walkingParcel = cast((m) => {
  m.sac(0, 0.74, 0, 0.67, 0.82, 0.61, C.shell, C.ridge, 5);
  m.gem(0, 1.17, 0, 0.26, 0.67, C.iris, C.pink, C.gleam);
  for (const s of sides)
    for (let i = -1; i <= 1; i++)
      m.stem(
        [
          [s * 0.29, 0.69, 0.17 * i, 0.11],
          [s * 0.87, 0.57, 0.42 * i, 0.09],
          [s * 1.08, 0, 0.72 * i, 0],
        ],
        C.bone,
        3
      );
});

function chalkStack(w: Workshop) {
  for (let i = -1; i <= 1; i++) {
    w.box(i * 0.74, 0.32, 0, 0.69, 0.76, 1.17, iron, 0, 0.11 * i);
    w.plate(i * 0.74, 0.39, 0.59, 0.48, 0.09, salt);
    w.drum(i * 0.74, 0.76, 0, 0.28, 0.29, porcelain, 5, 0.35);
  }
}

function ceramicOffcut(w: Workshop) {
  for (const s of sides) {
    w.addPrism(s * 0.5, 0.43, s * 0.21, 7, 0.48, 0.48, 2.3, { ...salt, axis: 'z' });
    w.addPrism(s * 0.5, 0.43, s * 0.21 + 1.16, 7, 0.32, 0.32, 0.03, { ...ink, axis: 'z', capBottom: false });
  }
}

// Flat route marks. Each stamp keeps the exposed centerline clear.
function stroke(w: Workshop, x: number, z: number, dx: number, dz: number, halfWidth: number, p: Paint) {
  const r = halfWidth / Math.hypot(dx, dz),
    a = r * dz,
    b = -r * dx,
    y = 0.048;
  w.addQuad(
    [x - a, y, z - b],
    [x + a, y, z + b],
    [x + dx + a, y, z + dz + b],
    [x + dx - a, y, z + dz - b],
    p,
    [0, 1, 0]
  );
}

function chinless(w: Workshop) {
  for (let i = -1; i <= 1; i++)
    for (const s of sides) {
      const z = 1.86 * i + s * 0.26,
        x = s * 0.69;
      stroke(w, x, z, s * 0.48, 0.63, 0.16, C.throat);
      stroke(w, x + s * 0.44, z + 0.78, s * 0.13, 0.21, 0.11, C.gum);
    }
}

function bellyTracks(w: Workshop) {
  for (let i = -2; i <= 2; i++)
    for (const s of sides) {
      stroke(w, s * 0.05, 1.02 * i, s * 1.18, -0.37, 0.13, C.horn);
      if (i % 2) stroke(w, s * 1.39, 1.02 * i - 0.5, s * 0.39, -0.51, 0.14, C.earth);
    }
}

function toothPrint(w: Workshop) {
  for (const s of sides) {
    stroke(w, 0, 1.81, 1.32 * s, -1.55, 0.13, C.bone);
    stroke(w, s * 1.32, 0.26, -0.59 * s, -1.04, 0.11, C.ivory);
    stroke(w, s * 0.73, -0.78, -0.72 * s, -0.35, 0.13, brass);
    for (let i = 0; i < 3; i++) w.plate(s * (1.73 + i * 0.24), 0.046, -0.34 - i * 0.45, 0.21, 0.36, porcelain, true);
  }
}

function ventShadow(w: Workshop) {
  for (let i = 0; i < 5; i++) {
    const a = (turn * i) / 5,
      x = Math.cos(a),
      z = Math.sin(a);
    stroke(w, x * 0.47, z * 0.47, 1.26 * x - 0.5 * z, 1.26 * z + 0.5 * x, 0.22, iron);
    stroke(w, x * 1.9, z * 1.9, -0.54 * z, 0.54 * x, 0.12, tide);
  }
}

function saltRakes(w: Workshop) {
  for (const s of sides) {
    stroke(w, s * 1.09, -2.74, 0, 5.48, 0.13, C.bone);
    for (let i = -2; i <= 2; i++) stroke(w, s * 1.27, i * 0.96, 0.53 * s, -0.52, 0.15, salt);
  }
}

function spratSchool(w: Workshop) {
  for (let i = -2; i <= 2; i++) {
    const x = i * 0.81,
      z = Math.sin(3.79 * i) * 1.3;
    stroke(w, x, z, 0.31, 0.76, 0.19, C.alloy);
    for (const s of sides) stroke(w, x, z, -0.17 + s * 0.21, -0.35, 0.085, brine);
  }
}

function twigSap(w: Workshop) {
  for (const s of sides) {
    stroke(w, s * 0.79, -2.65, s * 0.34, 2.66, 0.15, C.root);
    stroke(w, s * 1.13, 0, s * -0.34, 2.66, 0.15, C.gum);
    for (let i = -1; i <= 1; i++) stroke(w, s * (1.11 - Math.abs(i) * 0.18), i * 1.35, s * 0.82, 0.47, 0.09, sap);
  }
}

function paleBand(w: Workshop) {
  for (const s of sides) {
    w.plate(s * 1.24, 0.045, 0, 0.41, 5.33, C.bone, true);
    for (let i = 0; i < 4; i++) stroke(w, s * 1.66, i * 1.12 - 1.99, s * 0.47, 0.33, 0.12, salt);
  }
}

function ceramicRun(w: Workshop) {
  for (const s of sides)
    for (let i = -2; i <= 2; i++) {
      w.plate(1.08 * s, 0.045, 1.12 * i, 0.57, 1.06, porcelain, true);
      if (i % 2) w.plate(1.57 * s, 0.045, 1.12 * i, 0.27, 0.62, blue, true);
    }
}

export const chitinChapterWorks: Record<string, (w: Workshop) => void> = {
  springCave,
  foxStand,
  surveySock,
  chinless,
  fareOrgan,
  saltPump,
  broodScoop,
  bellyTracks,
  toothCarousel,
  milkTrolley,
  goldFlag,
  toothPrint,
  changeRail,
  coinFan,
  steamTins,
  ventShadow,
  sleepingHeart,
  jarBar,
  saltSkid,
  saltRakes,
  auctionBalance,
  eelRack,
  tideGauge,
  dewReeds,
  spratSchool,
  speakingFork,
  listeningBud,
  walkingParcel,
  twigSap,
  curlingFoot,
  gangBooth,
  chalkStack,
  paleBand,
  washChoir,
  pressureShoe,
  ceramicOffcut,
  ceramicRun,
};
