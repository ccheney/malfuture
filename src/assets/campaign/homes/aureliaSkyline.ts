import { BLINK_MODE, SPIN_PART } from '../../../engine/meshBuilder.js';
import { decal, hoop, lathe, rib, shell, sides, turn } from '../../buildings/aurelia/architecture.js';
import { Workshop, amber, light, mint, type Paint } from '../../environment/workshop.js';
import type { MaterialDef } from '../../models.js';
import { hexToRgb } from '../../palette.js';

const lacquer = (hex: string, emissive = 0, blinkMode = 0): MaterialDef => ({
  color: hexToRgb(hex),
  emissive,
  specHatch: 0.48,
  factionMask: 0,
  blinkMode,
});
const chalk = lacquer('#faf0d9'),
  pearl = lacquer('#d6e4e7'),
  navy = lacquer('#101e39'),
  brass = lacquer('#ae7131'),
  gold = lacquer('#ffcc62', 0.12),
  ocean = lacquer('#114b69', 0.05),
  blue = lacquer('#297db5', 0.1),
  jade = lacquer('#147568'),
  plum = lacquer('#4a315f'),
  lavender = lacquer('#a788d7'),
  rose = lacquer('#cd3352'),
  tile = lacquer('#b64829'),
  lagoon = lacquer('#35c2ae', 0.17),
  ice = lacquer('#78f6ff', 0.92),
  sun = lacquer('#ffd24b', 0.89),
  pulse = lacquer('#4cc9ff', 0.94, BLINK_MODE.PIPELINE_PULSE);
const quarter = turn / 4;

// Each pair is one XY pen position on a 3-by-4 signwriter's grid. M is the
// center line. A space lifts the pen. Wide strokes survive distant street views.
const alphabet: Record<string, string> = {
  A: '040110203134 0232',
  B: '040020313222 0222332404',
  C: '30000434',
  E: '30000434 0222',
  F: '040030 0222',
  H: '0004 3034 0232',
  I: '0030 M0M4 0434',
  K: '0004 3002 1234',
  L: '000434',
  N: '04003430',
  O: '0004343000',
  R: '0400303202 1234',
  S: '300002323404',
  T: '0030 M0M4',
  U: '00043430',
  '9': '043430000232',
};
const column = (id: string) => (id === 'M' ? 1.5 : Number(id));

function sign(
  w: Workshop,
  text: string,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  color: Paint,
  yaw = 0,
  pitch = 0,
  vertical = false
) {
  const face = new Workshop(),
    step = vertical ? 6.18 : 5.35;
  for (let i = 0; i < text.length; i++) {
    const pos = step * (i - (text.length - 1) / 2);
    for (const stroke of alphabet[text[i]].split(' '))
      for (let j = 2; j < stroke.length; j += 2) {
        const ax = column(stroke[j - 2]) - 1.5 + (vertical ? 0 : pos),
          ay = 2 - Number(stroke[j - 1]) - (vertical ? pos : 0);
        const dx = column(stroke[j]) - column(stroke[j - 2]),
          dy = Number(stroke[j - 1]) - Number(stroke[j + 1]);
        const f = 0.47 / Math.hypot(dx, dy);
        const point = (end: number, side: number) =>
          [
            ax + dx * end + (dx * (2 * end - 1) - dy * side) * f,
            ay + dy * end + (dy * (2 * end - 1) + dx * side) * f,
            0,
          ] as const;
        face.addQuad(point(0, -1), point(1, -1), point(1, 1), point(0, 1), color);
      }
  }
  w.merge(face, {
    pos: [x, y, z],
    rot: [pitch, yaw, 0],
    scale: [
      width / (4 + (vertical ? 0 : step * (text.length - 1))),
      height / (5 + (vertical ? step * (text.length - 1) : 0)),
      1,
    ],
  });
}

// A run of individually occupied windows. Local positive Z faces the street.
function rooms(
  w: Workshop,
  x: number,
  y: number,
  z: number,
  width: number,
  height: number,
  count: number,
  glass: Paint,
  yaw = 0
) {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  for (let i = 0; i < count; i++) {
    const u = width * ((i + 0.06) / count - 0.5),
      v = u + (width * 0.87) / count;
    const p = (a: number, b: number) => [x + c * a, y + b * height, z - s * a] as const;
    w.addQuad(p(u, -0.5), p(v, -0.5), p(v, 0.5), p(u, 0.5), (i + Math.floor(2.36 * y)) % 5 === 0 ? light : glass);
  }
}
function doors(w: Workshop, x: number, y: number, z: number, trim: Paint) {
  for (const s of sides) {
    w.plate(x + s * 0.39, y + 0.93, z + 0.025, 0.72, 1.86, ocean);
    w.plate(x + s * 0.1, y + 0.96, z + 0.045, 0.07, 0.58, light);
  }
  w.box(x, y + 1.96, z + 0.16, 2.25, 0.18, 0.54, trim, 0, 0, -0.12);
}

// Kite claims offices. A single bent sail wraps the right edge of the slab,
// narrowing leftwards almost to the unbroken gold spine on the west wall.
function crown2(w: Workshop) {
  shell(w, 0, 0, 1.3, [
    [-0.17, 13.94, 11.87],
    [0.53, 13.34, 11.27, navy],
    [0.71, 12.86, 10.31, gold],
    [3.15, 12.86, 10.31, navy],
    [3.54, 13.42, 11.65, chalk],
  ]);
  doors(w, 0, 0.71, 5.15, gold);
  for (const s of sides) {
    rooms(w, 3.34 * s, 1.95, 5.19, 3.4, 1.5, 3, jade);
    rooms(w, 6.46 * s, 1.96, 0, 7.52, 1.67, 6, jade, s * quarter);
  }
  rib(
    w,
    0,
    6.88,
    [
      [-0.17, 3.53, 5.46],
      [-0.18, 9, 5.54],
      [-0.94, 15.3, 4.76],
      [-2.53, 21.6, 3.17],
      [-4.41, 26.57, 1.29],
    ],
    jade,
    navy
  );
  rib(
    w,
    0,
    7.55,
    [
      [5.44, 3.53, 0.61],
      [5.74, 9, 0.72],
      [4.21, 15.37, 0.61],
      [0.96, 21.68, 0.67],
      [-3.12, 26.61, 0.42],
      [-5.34, 28.4, 0.07],
    ],
    gold,
    chalk
  );
  for (const s of sides) {
    w.box(-5.64, 15.13, 3.51 * s, 0.69, 23.38, 0.57, gold);
    w.box(-5.63, 15.1, 3.84 * s, 0.22, 22.6, 0.14, mint);
    for (let i = 0; i < 13; i++) {
      const y = 4.44 + 1.67 * i,
        span = 9.76 - 0.089 * Math.max(0, i - 3) ** 2,
        x = -5.06 + span / 2;
      rooms(w, x, y, 3.48 * s, span, 1.02, Math.ceil(span / 1.4), i % 2 ? ocean : jade, s < 0 ? turn / 2 : 0);
      if (i % 3 === 0) w.box(x, y - 0.67, 3.58 * s, span + 0.24, 0.19, 0.54, pearl);
      if (s > 0) rooms(w, -5.74, y, 0, 5.56, 0.77, 4, blue, -quarter);
    }
    w.box(-0.73, 11.01, 3.87 * s, 9.29, 3.35, 0.54, jade);
    sign(w, 'KITE', -0.73, 11.01, s * 4.18, 7.86, 2.61, light, s > 0 ? 0 : turn / 2);
    for (let i = 0; i < 3; i++) {
      const x = -2.87 + i * 1.39;
      w.beam([x, 3.56, 4.24 * s], [x + 0.61, 5.58, 4.24 * s], 0.49, gold);
    }
  }
}

// Helios daylight exchange. Narrow public level under a wide amber disk,
// a rose-glass observation floor and a compass on the roof.
function crown3(w: Workshop) {
  lathe(w, 0, 0, 12, [
    [-0.17, 5.97],
    [0.41, 5.84, brass],
    [0.79, 5.59, chalk],
    [2.93, 5.37, plum],
    [3.48, 5.81, gold],
    [4.38, 3.67, pearl],
    [6.21, 2.64, rose],
    [14.33, 2.64, plum],
    [16.41, 4.02, gold],
    [17.48, 5.77, chalk],
    [18.23, 5.96, rose],
    [20.79, 5.96, plum],
    [21.17, 5.71, gold],
    [21.46, 4.65, rose],
    [21.52, 3.69, navy],
  ]);
  for (let i = 0; i < 12; i++) {
    const a = (i * turn) / 12,
      x = Math.sin(a),
      z = Math.cos(a);
    rooms(w, 5.79 * x, 19.47, 5.79 * z, 2.83, 1.61, 3, blue, a);
    rooms(w, 5.42 * x, 1.78, 5.42 * z, 2.51, 1.4, 2, ocean, a);
    w.box(x * 5.91, 20.61, z * 5.91, 2.44, 0.19, 0.17, i % 3 ? gold : light, a);
    w.box(x * 3.18, 21.58, z * 3.18, 0.19, 0.12, i % 3 ? 0.46 : 1.02, sun, a);
    if (i % 2 === 0) {
      w.beam([x * 4.92, 3.71, z * 4.92], [x * 3.33, 10.86, z * 3.33], 0.59, chalk);
      w.beam([x * 3.33, 10.86, z * 3.33], [x * 4.67, 17.05, z * 4.67], 0.6, gold);
      w.box(2.59 * x, 10.26, 2.59 * z, 0.54, 7.42, 0.17, amber, a);
    }
  }
  for (const s of sides) {
    w.box(0, 12.83, 4.21 * s, 9.05, 3.63, 0.47, rose);
    w.box(0, 11.01, 4.21 * s, 9.27, 0.19, 0.61, gold);
    sign(w, 'SUN', 0, 12.86, 4.49 * s, 7.56, 2.86, light, s > 0 ? 0 : turn / 2);
    w.box(5.41 * s, 19.52, 0, 3.01, 3.52, 2.11, chalk);
    w.box(6.95 * s, 19.54, 0, 0.09, 2.49, 1.38, rose);
  }
  const dial = w.vertexCount;
  w.box(-0.24, 21.75, 0, 5.67, 0.18, 0.32, light);
  w.box(-2.53, 21.78, 0, 1.03, 0.22, 1.02, sun, turn / 8);
  w.markSpinRange(dial, SPIN_PART.CRANE_Y, 0, 0);
  w.drum(0, 23.22, 0, 0.11, 3.25, gold, 7, 0.81);
  w.drum(0, 24.93, 0, 0.27, 0.6, light, 6, 0.49);
}

// Treasury. The brass vault has been carried eleven floors up to keep
// the register dry. Its diamond stamps repeat on the two side abutments.
function tower2(w: Workshop) {
  shell(w, 0, 0, 0.71, [
    [-0.16, 8.95, 7.96],
    [0.48, 8.64, 7.69, brass],
    [0.69, 8.54, 7.47, gold],
    [3.08, 7.38, 5.88, navy],
    [3.23, 7.96, 6.17, pearl],
    [3.69, 4.67, 5.22, brass],
    [14.43, 4.67, 5.22, plum],
    [15.01, 4.95, 5.69, gold],
    [16.48, 3.71, 4.12, brass],
    [17.04, 3.58, 3.89, chalk],
    [19.14, 0.39, 0.52, gold],
  ]);
  w.box(0, 1.85, 3.17, 2.81, 2.42, 0.71, navy);
  doors(w, 0, 0.71, 3.54, brass);
  for (const s of sides) {
    const x = 3.02 * s;
    shell(w, x, 0, 0.38, [
      [2.91, 2.46, 4.41],
      [9.16, 2.46, 4.41, brass],
      [10.13, 2.19, 3.86, gold],
      [12.31, 1.38, 2.65, plum],
      [13.82, 0.34, 0.63, chalk],
    ]);
    for (const a of sides) {
      for (const u of [-0.46, 0, 0.46]) w.box(x + u, 6.38, 2.23 * a, 0.19, 5.98, 0.19, u === 0 ? sun : gold);
      w.box(x, 2, 3.21 * a, 0.51, 1.93, 0.51, pearl);
    }
    for (let i = 0; i < 6; i++) rooms(w, 4.27 * s, 3.88 + i * 0.91, 0, 3.24, 0.5, 3, navy, s * quarter);
    for (let i = 0; i < 5; i++) rooms(w, 0, 4.46 + i * 1.39, 2.64 * s, 3.16, 0.76, 3, ocean, s < 0 ? turn / 2 : 0);
    w.addCylinder(0, 12.8, 2.98 * s, 2.15, 2.15, 0.89, 12, { ...gold, axis: 'z' });
    w.addCylinder(0, 12.8, 3.46 * s, 1.79, 1.91, 0.17, 12, { ...navy, axis: 'z' });
    w.box(0, 12.8, 3.65 * s, 1.84, 1.84, 0.17, sun, 0, turn / 8);
    w.box(0, 12.8, 3.77 * s, 0.79, 0.79, 0.14, brass, 0, turn / 8);
    w.box(0, 6.71, 2.89 * s, 7.83, 2.48, 0.53, navy);
    sign(w, 'BANK', 0, 6.76, 3.19 * s, 6.91, 1.89, sun, s < 0 ? turn / 2 : 0);
  }
  w.drum(0, 19.79, 0, 0.07, 1.54, light, 6, 0.32);
}

// Blue line lift. Two silver side racks carry a three-storey cradle past
// the waiting platforms. Keep the daylit gap under the upper cabin open.
function tower3(w: Workshop) {
  w.course(0, -0.18, 0, 8.97, 0.63, 7.86, 0.96, navy);
  for (const s of sides) {
    const x = s * 3.39;
    shell(w, x, 0, 0.31, [
      [0.45, 2.03, 6.57],
      [3.17, 1.83, 4.21, blue],
      [17.42, 1.83, 4.21, navy],
      [18.31, 1.91, 4.89, pearl],
      [18.74, 1.15, 3.24, brass],
    ]);
    for (const side of sides) {
      w.box(x, 10.44, side * 2.15, 1.34, 14.21, 0.31, pearl);
      w.box(x, 10.61, side * 2.36, 0.42, 13.75, 0.16, pulse);
      w.box(s * 2.21, 9.76, side * 1.67, 0.09, 17.78, 0.11, brass);
    }
    for (let i = 0; i < 10; i++) rooms(w, 4.34 * s, 3.87 + i * 1.39, 0, 3.41, 0.75, 3, blue, s * quarter);
    w.addCylinder(x, 18.91, 0, 0.95, 0.95, 3.39, 10, { ...gold, axis: 'z' });
    w.addCylinder(x, 18.91, 1.71, 0.64, 0.64, 0.19, 8, { ...ice, axis: 'z' });
    for (let i = 0; i < 2; i++) w.beam([0, 1.76 + i * 0.95, 3.26], [s * 1.33, 0.95 + i * 0.95, 3.26], 0.27, ice);
  }
  w.course(0, 0.45, 0, 5.43, 2.59, 6.11, 0.49, blue);
  w.box(0, 17.45, 0, 6.31, 2.61, 4.14, navy);
  for (const s of sides) {
    w.box(0, 17.46, s * 2.36, 5.96, 2.42, 0.66, navy);
    sign(w, 'LIFT', 0, 17.41, s * 2.77, 5.19, 1.83, ice, s > 0 ? 0 : turn / 2);
    w.box(0, 18.79, s * 2.43, 6.66, 0.21, 0.62, gold);
  }
  for (let i = 0; i < 2; i++) {
    const y = 4.56 + i * 6.59,
      z = i ? 1.84 : -1.84;
    shell(
      w,
      0,
      z,
      0.37,
      [
        [y, 3.72, 2.34],
        [y + 0.55, 4.96, 3.19, gold],
        [y + 2.67, 4.96, 3.19, ocean],
        [y + 3.16, 4.33, 2.97, pearl],
      ],
      navy
    );
    for (const s of sides) {
      rooms(w, 0, y + 1.94, z + s * 1.62, 4.11, 0.99, 4, ice, s > 0 ? 0 : turn / 2);
      w.box(1.21 * s, (y + 21.86) * 0.5, z, 0.14, 15.54 - y, 0.14, brass);
    }
  }
  w.box(0, 19.08, 0, 4.94, 0.59, 2.98, pearl);
  w.vent(0, 19.38, 0, 3.61, 2.11);
}

// Each honeymoon suite has a corner window. Rotating the prefabs by a
// small amount on every landing makes a continuous spiral of balconies.
function tower4(w: Workshop) {
  w.drum(0, 0.13, 0, 3.92, 0.58, plum, 10);
  w.drum(0, 1.84, 0, 2.87, 2.87, navy, 10, 3.53);
  w.box(0, 1.57, 3.09, 2.61, 2.38, 0.69, rose);
  doors(w, 0, 0.42, 3.45, lavender);
  const suite = new Workshop();
  suite.course(0, 0, 0, 5.69, 1.39, 4.73, 0.62, plum);
  suite.course(0, 1.39, 0, 6.31, 0.34, 5.17, 0.76, lavender);
  for (const side of sides) {
    rooms(suite, 0, 0.82, 2.39 * side, 4.31, 0.61, 4, light, side > 0 ? 0 : turn / 2);
    rooms(suite, 2.87 * side, 0.82, 0, 3.47, 0.68, 3, rose, side * quarter);
    suite.box(2.08 * side, 0.69, 2.36 * side, 0.32, 1.37, 0.23, gold);
  }
  for (let i = 0; i < 8; i++) w.merge(suite, 0, 3.21 + i * 1.73, 0, 0.0, i * 0.19);
  w.drum(0, 17.47, 0, 2.19, 0.86, rose, 10, 2.61);
  w.drum(0, 18.09, 0, 1.49, 0.39, gold, 10, 2.19);
  const jewel = w.vertexCount;
  lathe(w, 0, 0, 6, [
    [18.32, 0.13],
    [19.68, 1.62, lavender],
    [20.11, 1.19, sun],
    [20.51, 0.48, rose],
  ]);
  w.markSpinRange(jewel, SPIN_PART.RADAR_Y, 0, 0);
  for (const s of sides) {
    w.box(s * 3.12, 10.05, 2.39 * s, 2.07, 13.69, 0.49, rose);
    for (const y of [6.67, 13.36]) w.box(s * 2.87, y, 1.69 * s, 1.16, 0.31, 1.28, gold);
    w.box(s * 3.12, 10.05, 2.12 * s, 0.44, 12.95, 0.12, lavender);
    sign(w, 'HOTEL', s * 3.12, 10.05, 2.66 * s, 1.49, 12.3, light, s > 0 ? 0 : turn / 2, 0, true);
    for (const h of [3.16, 16.96]) w.box(s * 3.12, h, 2.39 * s, 2.27, 0.18, 0.61, gold);
  }
}

// Drop lane terminal. A swept, cantilevered passenger deck rests on a
// prow and a single offset flight control tower with an orange pilot lamp.
function tower5(w: Workshop) {
  w.course(0, -0.12, 0, 8.91, 0.61, 7.94, 1.03, navy);
  shell(w, -0.42, -0.22, 0.62, [
    [0.48, 7.38, 5.81],
    [2.63, 6.72, 5.21, blue],
    [2.86, 6.76, 5.36, gold],
    [5.42, 2.97, 3.4, pearl, -1.46],
    [10.21, 2.97, 3.4, ocean, -1.46],
    [12.04, 4.82, 4.37, chalk, -0.89],
  ]);
  w.box(0, 1.59, 2.57, 2.62, 2.27, 0.65, chalk);
  doors(w, 0, 0.48, 2.92, navy);
  for (const s of sides) {
    rooms(w, s * 2.39, 1.72, 2.65, 1.42, 1.11, 2, navy);
    for (let i = 0; i < 4; i++) rooms(w, -1.88 + s * 1.53, 6.02 + i * 1.19, -0.22, 2.02, 0.54, 2, blue, quarter * s);
    w.beam([-2.33, 10.09, s * 1.37], [s * 2.27, 12.13, s * 2.54], 0.24, gold);
  }
  for (let i = 0; i < 4; i++)
    for (const s of sides) rooms(w, -1.88, 6.01 + i * 1.19, -0.22 + s * 1.73, 1.86, 0.52, 2, ice, s > 0 ? 0 : turn / 2);
  for (const s of sides) {
    rib(
      w,
      1.58 * s,
      0.62,
      [
        [3.59, 0.45, 0.61],
        [2.61, 4.43, 0.47],
        [1.23, 8.19, 0.41],
        [1.21, 10.42, 0.27],
        [3.31, 12.26, 0.29, -0.21],
      ],
      pearl,
      blue
    );
    w.beam([2.67, 4.41, 1.92 * s], [1.21, 8.29, 1.92 * s], 0.17, pulse);
  }
  shell(
    w,
    0,
    0,
    1.04,
    [
      [11.76, 7.43, 5.94],
      [12.29, 8.77, 7.82, navy],
      [13.69, 8.77, 7.82, blue],
      [13.88, 8.92, 7.93, gold],
      [14.02, 8.73, 7.77, navy],
    ],
    navy
  );
  for (const s of sides) {
    rooms(w, 0, 13, 3.93 * s, 6.56, 0.71, 6, ice, s > 0 ? 0 : turn / 2);
    rooms(w, 4.41 * s, 13, 0, 5.22, 0.69, 5, ocean, s * quarter);
    decal(w, 0.33, 14.04, 2.37 * s, 6.09, 0.24, gold);
  }
  sign(w, 'AIR', 0.41, 14.07, 0, 5.59, 3.3, light, 0, -quarter);
  w.drum(-3.39, 15.16, -1.83, 0.51, 2.31, pearl, 6, 0.74);
  w.drum(-3.39, 16.56, -1.83, 0.94, 0.69, blue, 6, 0.61);
  w.drum(-3.39, 17.11, -1.83, 0.41, 0.41, amber, 6, 0.93);
  w.mast(-3.39, 17.28, -1.83, 1.57, light);
}

// Baths. A pleated shell of pearl over the upper pools casts a scalloped
// shadow across the lower steam rooms. Two folded towels wait on the ledge.
function block2(w: Workshop) {
  shell(w, 0, 0, 0.76, [
    [-0.14, 7.96, 6.98],
    [0.52, 7.81, 6.67, navy],
    [0.69, 7.69, 6.6, lagoon],
    [0.78, 7.26, 5.09, gold],
    [3.19, 7.26, 5.09, ocean],
    [3.61, 7.86, 6.33, pearl],
    [5.46, 7.86, 6.33, jade],
    [5.71, 7.97, 6.52, gold],
    [5.84, 6.99, 5.61, lagoon],
  ]);
  doors(w, 0, 0.79, 2.56, gold);
  for (const s of sides) {
    rooms(w, s * 2.04, 2, 2.57, 1.36, 1.43, 2, mint);
    rooms(w, 3.65 * s, 2.17, 0, 3.44, 1.21, 3, blue, s * quarter);
    rooms(w, 3.95 * s, 4.44, 0, 4.42, 1.28, 3, ocean, s * quarter);
    sign(w, 'BATH', 0, 4.52, 3.2 * s, 5.98, 1.43, light, s === 1 ? 0 : turn / 2);
    w.box(s * 2.38, 5.99, 1.54, 0.86, 0.28, 1.57, chalk);
    w.box(s * 2.38, 6.15, 1.74, 0.86, 0.08, 0.22, gold);
  }
  // Five linked shells. Extend the center rib highest so it reads above the row.
  for (let i = -2; i <= 2; i++) {
    const x = 1.33 * i,
      h = 7.31 - Math.abs(i) * 1.28;
    const panel = new Workshop();
    rib(
      panel,
      0,
      1.21,
      [
        [-1.39, 0, 0.62],
        [-1.56, h * 0.52, 0.57],
        [-1.05, h * 0.83, 0.43, -0.16],
        [0.26, h, 0.13, -0.34],
        [1.61, h * 0.93, 0, 0.11],
      ],
      lagoon,
      i % 2 ? ocean : chalk
    );
    panel.beam([-0.96, h * 0.41, 0], [-0.46, h * 0.81, 0], 0.16, ice);
    w.merge(panel, x, 5.78, -0.51, 0, -quarter);
  }
  w.drum(0, 6.09, 1.29, 1.69, 0.52, gold, 10, 1.46, 0.76);
  w.drum(0, 6.37, 1.29, 1.5, 0.09, ice, 10, 1.54, 0.74);
}

// An old round espresso counter occupies the notch between two wings.
// Its cup and saucer are the rooftop beacon for the night shift.
function block3(w: Workshop) {
  w.course(0, -0.17, 0, 7.96, 0.47, 6.91, 0.58, brass);
  w.course(0, 0.3, -1.68, 7.51, 8.94, 3.06, 0.41, navy);
  w.course(2.31, 0.3, 1.18, 2.88, 7.29, 3.61, 0.36, tile);
  for (let i = 0; i < 4; i++) {
    const h = 1.64 + i * 1.91;
    rooms(w, 0, h, -3.24, 6.32, 1.23, 6, rose, turn / 2);
    rooms(w, -1.61, h, -0.13, 3.87, 1.14, 4, blue);
    for (const s of sides) rooms(w, 3.78 * s, h, -1.69, 2.06, 1.19, 2, jade, s * quarter);
    if (i < 3) {
      rooms(w, 2.33, h, 3.02, 1.91, 1.08, 2, navy);
      rooms(w, 3.79, h, 1.39, 2.41, 1.04, 2, plum, quarter);
      w.box(2.34, h - 0.69, 3.09, 2.43, 0.16, 0.49, chalk);
    }
  }
  w.course(0, 9.24, -1.66, 7.86, 0.38, 3.39, 0.44, gold);
  w.course(2.31, 7.59, 1.18, 3.06, 0.43, 3.91, 0.32, chalk);
  w.vent(2.31, 8.04, 1.21, 1.43, 2.63);
  rooms(w, 0, 8.67, -3.24, 6.47, 0.45, 5, gold, turn / 2);
  lathe(w, -1.44, 1.28, 10, [
    [0.3, 2.07],
    [0.99, 1.94, chalk],
    [1.35, 2.16, rose],
    [3.11, 1.87, ocean],
    [3.41, 2.22, gold],
    [4.63, 1.51, tile],
    [4.79, 0.48, chalk],
  ]);
  for (let i = -2; i <= 2; i++) {
    const a = (i * turn) / 10;
    w.box(-1.44 + 1.95 * Math.sin(a), 2.21, 1.28 + 1.95 * Math.cos(a), 0.17, 1.83, 0.21, pearl, a);
  }
  w.box(0, 8.73, 3.17, 7.52, 2.12, 0.44, rose);
  w.box(0, 9.82, 3.17, 7.68, 0.16, 0.49, gold);
  for (const x of [-2.98, -0.53]) {
    w.beam([x, 6.12, -0.17], [x, 7.83, 3.04], 0.23, brass);
    w.box(x, 9.36, 1.51, 0.19, 0.19, 3.17, brass);
  }
  sign(w, 'CAFE', 0, 8.73, 3.42, 6.54, 1.66, light);
  w.drum(-0.42, 9.85, -1.48, 2.38, 0.46, plum, 10, 1.83, 0.71);
  lathe(w, -0.42, -1.48, 10, [
    [10.08, 0.82],
    [10.47, 1.29, rose],
    [12.17, 1.59, chalk],
    [12.29, 1.57, gold],
    [12.33, 1.31, chalk],
    [12.12, 1.24, brass],
  ]);
  const handle = new Workshop();
  hoop(handle, 0.97, 0.27, 0.33, gold, quarter);
  w.merge(handle, 1.32, 11.23, -1.47);
}

// Canal inn. Three narrow gables, with blue skylights facing the water.
function corner2(w: Workshop) {
  w.course(0, -0.14, 0, 5.59, 0.53, 5.57, 0.39, brass);
  for (let i = -1; i <= 1; i++) {
    const h = i === 0 ? 8.11 : i < 0 ? 5.91 : 6.89,
      x = 1.76 * i,
      z = i === 0 ? 0.32 : -0.19;
    w.box(x, (h + 0.39) / 2, z, 1.74, h - 0.39, 4.05, i === 0 ? jade : i > 0 ? tile : chalk);
    for (let j = 0; j < 3; j++) {
      const y = 1.44 + ((h - 1.93) * j) / 2;
      for (const s of sides) rooms(w, x, y, z + s * 2.05, 1.23, 1.01, 2, navy, s === 1 ? 0 : turn / 2);
      if (i !== 0) rooms(w, 2.66 * i, y, z, 3.23, 1.29, 3, ocean, quarter * i);
    }
    for (const s of sides) {
      w.box(x + s * 0.43, h + 0.98, z, 2.31, 0.21, 4.38, navy, 0, -s * 1.13);
      w.box(x + s * 0.45, h + 1.02, z - 0.33, 1.01, 0.22, 1.48, blue, 0, -s * 1.13);
      w.box(x + s * 0.45, h + 1.02, z - 0.33, 1.08, 0.25, 0.13, gold, 0, -s * 1.13);
      w.beam([x + s * 0.92, h, z + 2.26], [x, h + 2.04, z + 2.26], 0.13, gold);
    }
    w.box(x, h + 2.04, z, 0.19, 0.19, 4.49, gold);
    w.box(x, h + 0.11, z + 2.12, 1.61, 0.14, 0.17, brass);
    w.addPrism(x, h + 0.69, z, 3, 1.29, 1.29, 4.13, { ...tile, angleOffset: -quarter, axis: 'z', aspectX: 0.75 });
  }
  w.box(0, 4.07, 2.48, 5.33, 1.97, 0.44, navy);
  sign(w, 'INN', 0, 4.08, 2.73, 4.28, 1.37, sun);
  for (const s of sides) {
    w.box(s * 1.36, 0.97, 2.21, 1.16, 1.21, 0.59, jade);
    w.drum(s * 1.36, 1.86, 2.27, 0.29, 0.56, lagoon, 6, 0.49);
  }
}

// The Nine ticket hall. Its luminous numeral pierces a ring shaped like
// the brass punch the conductor used before evacuation.
function corner3(w: Workshop) {
  shell(w, 0, 0, 0.52, [
    [-0.11, 5.59, 5.53],
    [0.31, 5.56, 5.41, navy],
    [0.48, 5.22, 4.93, gold],
    [0.56, 4.63, 3.57, pearl],
    [2.68, 4.63, 3.57, plum],
    [3.13, 5.53, 5.11, lavender],
    [3.37, 5.21, 4.99, gold],
  ]);
  doors(w, 0, 0.56, 1.8, lavender);
  for (const s of sides) {
    rooms(w, s * 2.34, 1.63, 0, 2.46, 1.25, 3, ice, s * quarter);
    w.box(2.04 * s, 4.61, 0, 0.54, 2.91, 1.18, navy, 0, -s * 0.17);
    w.box(2.09 * s, 4.46, 0.63, 0.17, 1.93, 0.15, light, 0, -s * 0.17);
    w.addCylinder(0, 6.39, 0.94 * s, 2.17, 2.17, 0.29, 12, { ...plum, axis: 'z' });
    sign(w, '9', 0, 6.39, 1.12 * s, 1.94, 3.09, ice, s === 1 ? 0 : turn / 2);
    w.box(0, 3.63, 1.57 * s, 3.21, 0.52, 0.79, blue);
    for (let j = -2; j <= 2; j++) w.box(j * 0.58, 3.59, 2.02 * s, 0.36, 0.19, 0.14, j === 1 ? light : rose);
  }
  hoop(w, 2.64, 0.63, 1.79, gold, quarter, 0, 16, 6.39);
  rooms(w, 0, 1.59, -1.82, 3.47, 1.49, 6, ocean, turn / 2);
  w.drum(0, 9.42, 0, 0.06, 1.16, light, 6, 0.47);
}

export const aureliaSkyline = {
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
