import { BLINK_MODE } from '../../../engine/meshBuilder.js';
import {
  amber,
  brass,
  glass,
  ink,
  iron,
  light,
  mint,
  paint,
  porcelain,
  solar,
  steel,
  type Workshop,
  type Paint,
} from '../../environment/workshop.js';

const sides = [-1, 1];
const cobalt = paint([0.07, 0.25, 0.65], 0.1, 0, 0.48);
const enamel = paint([0.86, 0.88, 0.79], 0, 0, 0.41);
const grape = paint([0.27, 0.14, 0.38], 0.05, 0, 0.42);
const oxblood = paint([0.46, 0.13, 0.21], 0, 0, 0.39);
const jade = paint([0.04, 0.46, 0.45], 0.09, 0, 0.64);
const copper = paint([0.73, 0.32, 0.17], 0.1, 0, 0.4);
const laser = paint([0.12, 0.69, 1], 0.98);
const violet = paint([0.68, 0.34, 1], 0.81);
const pink = paint([1, 0.2, 0.47], 0.73);
const gold = paint([1, 0.71, 0.08], 0.82);
const ice = paint([0.72, 0.99, 1], 0.77);
const pulse = { ...laser, blinkMode: BLINK_MODE.PIPELINE_PULSE };
const flash = { ...pink, blinkMode: BLINK_MODE.SEQUENTIAL_STROBE };
const rooms = [glass, solar, amber, jade, ink, light, glass, ink, jade, solar, mint, ink, solar];

// Glass curtain walls follow the rake and setbacks of the concrete frame.
// The room lights sit on the facade plane, including the service elevations.
type Floor = readonly [x: number, y: number, z: number, width: number, depth: number];
function rake(w: Workshop, low: Floor, high: Floor, levels: number, skin: Paint, columns: number, rows: number) {
  function at(t: number, side: number, s: number, bias = 0) {
    const a = 1 - t;
    const x = low[0] * a + high[0] * t,
      y = low[1] * a + high[1] * t,
      z = low[2] * a + high[2] * t;
    const dx = (low[3] * a + high[3] * t) / 2,
      dz = (low[4] * a + high[4] * t) / 2;
    const k = side < 2 ? 1 : -1;
    return side % 2 === 0
      ? ([x + k * s * dx, y, z + k * (dz + bias)] as const)
      : ([x + k * (dx + bias), y, z - k * s * dz] as const);
  }
  for (let side = 0; side < 4; side++) {
    const count = side % 2 ? rows : columns;
    w.addQuad(at(0, side, -1), at(0, side, 1), at(1, side, 1), at(1, side, -1), skin);
    for (let i = 0; i < levels; i++) {
      const h = (i + 0.22) / levels,
        t = (i + 0.79) / levels;
      for (let j = 0; j < count; j++) {
        const a = ((j + 0.15) * 2) / count - 1,
          b = ((j + 0.85) * 2) / count - 1;
        w.addQuad(
          at(h, side, a, 0.026),
          at(h, side, b, 0.026),
          at(t, side, b, 0.026),
          at(t, side, a, 0.026),
          rooms[(3 * i + 7 * j + side) % rooms.length]
        );
      }
    }
  }
  w.plate(high[0], high[1], high[2], high[3], high[4], steel, true);
}

function lens(w: Workshop, x: number, y: number, z: number, r: number, m: Paint, n = 12) {
  w.addCylinder(x, y, z, r, r, 0.17, n, { ...m, axis: 'z', capBottom: false });
}

function doors(w: Workshop, x: number, z: number, neon: Paint) {
  w.box(x, 1.41, z, 2.86, 2.48, 0.26, ink);
  for (const s of sides) {
    w.plate(x + 0.61 * s, 1.39, z + 0.15, 1.12, 2.23, glass);
    w.plate(x + 0.61 * s, 1.71, z + 0.18, 0.85, 1.31, neon);
  }
  w.box(x, 2.74, z + 0.23, 3.21, 0.18, 0.92, neon);
}

// Chrome Optics. Two slopes of smoked blue glass taper into the
// rooftop aerial behind the giant almond-shaped eye.
function crown2(w: Workshop) {
  w.foot(13.92, 11.89);
  rake(w, [0, 0.17, 0, 12.81, 9.82], [0, 5.64, 0, 12.81, 9.82], 3, solar, 7, 4);
  w.course(0, 5.64, 0, 13.61, 0.51, 10.76, 0.86, enamel);
  doors(w, -1.24, 4.94, mint);
  rake(w, [0, 6.15, -0.58, 12.41, 7.66], [-1.54, 18.44, -0.87, 9.29, 6.91], 7, cobalt, 5, 3);
  rake(w, [-1.54, 18.44, -0.87, 9.29, 6.91], [-3.55, 25.32, -1.66, 5.26, 5.33], 4, ink, 3, 3);
  // White ceramic meridians pull the roof all the way up to the aerial.
  for (const s of sides) {
    w.beam([6.37, 6.07, -0.58 + s * 3.92], [3.28, 18.42, -0.87 + s * 3.55], 0.5, enamel);
    w.beam([3.28, 18.42, -0.87 + s * 3.55], [-0.89, 25.51, -1.66 + s * 2.74], 0.5, enamel);
    w.beam([-6.27, 6.15, -0.58 + s * 3.92], [-6.27, 25.47, -1.66 + s * 2.74], 0.37, jade);
    w.beam([-5.57, 6.15, -0.58 + s * 3.94], [-5.57, 25.32, -1.66 + s * 2.77], 0.23, pulse);
  }
  w.course(-3.56, 25.32, -1.66, 5.99, 0.42, 5.91, 0.78, brass);
  w.cells(-3.37, 25.75, -1.33, 3.67, 3.26);
  w.mast(-5.71, 25.76, -3.26, 2.91, laser);
  w.box(-0.62, 13.13, 3.37, 10.28, 5.87, 1.16, ink);
  for (let i = 0; i < 4; i++) {
    const x = 4.7 - i * 0.65;
    w.box(x, 9.61 + 2.47 * i, -4.43, 0.31, 4.3, 0.23, i % 2 ? ice : gold);
  }
  for (const s of sides) {
    const pt = (i: number) => [-5.57 + i * 1.65, 13.13 + s * 2.29 * Math.sin((i * Math.PI) / 6), 4.11] as const;
    for (let i = 0; i < 6; i++) w.beam(pt(i), pt(i + 1), 0.36, ice);
    w.box(-0.61, 13.13 + s * 2.77, 3.99, 9.78, 0.12, 0.17, laser);
  }
  lens(w, -0.62, 13.13, 4.02, 1.92, gold);
  lens(w, -0.62, 13.13, 4.16, 1.04, ink);
  lens(w, -1.11, 13.67, 4.3, 0.54, light, 8);
  w.box(5.22, 6.11, 3.46, 2.31, 0.23, 0.55, brass);
  for (let i = 0; i < 4; i++)
    w.box(4.89 + i * 0.41, 7.51 + i * 0.35, 3.48, 0.22, 2.69 + i * 0.74, 0.37, i % 2 ? gold : enamel);
}

// The hatters' stack. Wide neon hat brims protect the upper floors of a
// public hat market. Each ring of windows faces out over the next brim.
function crown3(w: Workshop) {
  w.drum(0, 0.24, 0, 6.91, 0.69, iron, 12, 6.91, 0.85);
  w.drum(0, 9.85, 0, 2.32, 19.13, oxblood, 8, 3.86);
  const tiers = [
    [0.58, 5.92, 5.83],
    [7.01, 4.46, 4.89],
    [12.43, 4.42, 5.39],
    [17.87, 3.32, 6.11],
  ];
  for (const [j, [y, h, r]] of tiers.entries()) {
    w.drum(0, y + h / 2, 0, r, h, glass, 12, r, 0.84);
    w.drum(0, y + h + 0.18, 0, r + 0.71, 0.42, j % 2 ? copper : brass, 12, r + 0.29, 0.84);
    w.drum(0, y + h + 0.44, 0, r + 0.82, 0.17, j % 2 ? pink : gold, 12, r + 0.82, 0.84);
    const pt = (a: number, k: number) => [r * 0.99 * Math.sin(a), k, r * 0.84 * 0.99 * Math.cos(a)] as const;
    const floors = Math.round(h / 1.94);
    for (let i = 0; i < 12; i++) {
      const a = ((i + 0.5) * Math.PI) / 6;
      for (let f = 0; f < floors; f++) {
        const b = y + (h * (f + 0.16)) / floors,
          t = b + (0.66 * h) / floors;
        w.addQuad(
          pt(a - 0.19, b),
          pt(a + 0.19, b),
          pt(a + 0.19, t),
          pt(a - 0.19, t),
          rooms[(i + 3 * j + f * 5) % rooms.length]
        );
      }
    }
  }
  for (const s of sides) w.beam([5.41 * s, 1.11, -0.27], [4.81 * s, 19.16, -0.27], 0.51, brass);
  w.drum(0, 22.16, 0, 2.23, 1.11, oxblood, 12, 5.04, 0.84);
  w.drum(0, 23.22, 0, 1.79, 1.18, gold, 10, 2.34, 0.84);
  w.drum(0, 23.93, 0, 0.24, 0.71, oxblood, 10, 1.8, 0.84);
  // Eight-point marquee hung from the projecting lounge.
  w.box(0, 16.74, 4.87, 0.38, 8.55, 0.77, brass);
  // Three luminous receipt strips hang down the delivery side.
  for (let i = -1; i <= 1; i++) {
    w.box(i * 0.74, 11.24, -4.83, 0.55, 10.14 + i * 0.71, 0.43, oxblood);
    w.box(i * 0.74, 11.24, -5.07, 0.24, 9.71 + i * 0.71, 0.11, i ? pink : gold);
  }
  for (let i = 0; i < 4; i++)
    w.box(0, 15.91, 5.23, 0.49, i % 2 ? 4.01 : 5.63, 0.29, i % 2 ? flash : gold, 0, (i * Math.PI) / 4);
  lens(w, 0, 15.91, 5.51, 1.03, light, 8);
  lens(w, 0, 15.91, 5.65, 0.49, pink, 8);
  doors(w, 0, 4.99, gold);
}

// Overnight capsules slot into a tall lift spine. Staggering the doors
// leaves half of each capsule's roof free for the neighbour above.
function tower2(w: Workshop) {
  w.course(0, -0.14, 0, 8.98, 0.43, 7.92, 0.91, iron);
  w.course(0, 0.29, -0.39, 7.76, 2.65, 6.22, 0.46, grape);
  doors(w, 0, 2.77, light);
  w.course(0, 2.94, -0.81, 3.42, 16.27, 5.83, 0.44, ink);
  for (let i = 0; i < 6; i++) {
    const s = i % 2 ? -1 : 1,
      x = s * 0.93,
      y = 2.94 + i * 2.47;
    w.course(x, y, 0, 6.89, 2.21, 6.63, 0.67, i % 2 ? grape : enamel);
    for (let t = -2; t <= 2; t++) {
      const a = x + t * 1.08;
      w.plate(a, y + 1.11, 3.34, 0.91, 1.37, rooms[(t + 2 + i * 3) % rooms.length]);
      w.addQuad(
        [a + 0.42, y + 0.71, -3.34],
        [a - 0.42, y + 0.71, -3.34],
        [a - 0.42, y + 1.53, -3.34],
        [a + 0.42, y + 1.53, -3.34],
        i % 2 ? jade : ink
      );
    }
    for (const k of sides) w.box(x + k * 3.44, y + 1.17, 0, 0.085, 0.85, 4.96, i % 2 ? glass : solar);
    w.box(x, y + 0.25, 3.32, 5.64, 0.15, 0.27, i % 2 ? flash : brass);
  }
  for (const s of sides) w.box(1.19 * s, 11.29, -3.76, 0.18, 15.59, 0.22, brass);
  for (let i = 0; i < 6; i++) {
    const h = 4.56 + i * 2.47;
    w.box(0, h, -3.77, 1.41, 0.93, 0.11, i % 2 ? jade : cobalt);
    w.box(0, h, -3.86, 0.89, 0.41, 0.11, i % 3 ? pink : light);
  }
  w.cells(0, 19.49, 0.82, 2.43, 1.17);
  w.mast(1.55, 19.49, -2.81, 1.87, flash);
  w.course(0, 19.21, -0.81, 4.33, 0.27, 6.18, 0.73, pink);
  w.vent(0, 19.49, -1.62, 2.66, 3.26);
  // A giant route nine on the lift is legible from the tram.
  w.box(-1.39, 12.32, 3.54, 3.82, 7.03, 0.44, ink);
  for (const y of [9.53, 12.33, 15.15]) w.plate(-1.39, y, 3.79, 2.88, 0.63, gold);
  w.plate(-0.22, 12.31, 3.8, 0.61, 5.73, gold);
  w.plate(-2.56, 13.65, 3.8, 0.61, 2.66, gold);
  w.plate(-1.39, 14.89, 3.81, 1.67, 0.1, light);
}

// The pattern cutters' guild. Two diagonal blades shear over a textile
// hall, with the handles of the shop scissors picked out in brass.
function tower3(w: Workshop) {
  w.course(0, -0.14, 0, 8.84, 0.51, 7.93, 0.91, iron);
  rake(w, [0, 0.37, -0.51, 7.47, 5.91], [0, 6.76, -0.51, 7.47, 5.91], 3, jade, 5, 3);
  rake(w, [0, 6.76, -0.51, 7.47, 5.91], [0, 16.56, -0.51, 1.84, 5.91], 5, glass, 4, 3);
  for (const s of sides) {
    for (const z of [-3.34, 2.39]) {
      w.beam([s * 4.08, 5.98, z], [-s * 0.71, 20.47, z], 0.57, enamel);
      w.beam([s * 3.76, 5.86, z + 0.31], [-s * 1.02, 20.36, z + 0.31], 0.12, pulse);
    }
    for (let i = 0; i < 5; i++)
      w.box(s * (3.6 - i * 0.53), 6.91 + i * 1.87, -0.51, 0.55, 0.23, 6.61, i % 2 ? jade : mint);
    w.box(s * 2.73, 3.31, 2.63, 0.44, 5.96, 0.46, brass);
    w.box(s * 1.32, 6.33, 2.51, 1.11, 1.13, 0.49, ink);
    w.beam([s * 2.51, 1.67, -3.59], [0, 6.29, -3.59], 0.25, gold);
    w.beam([s * 1.88, 1.64, -3.61], [0, 5.26, -3.61], 0.19, ice);
    lens(w, s * 1.31, 6.28, 2.76, 1.19, gold);
    lens(w, s * 1.31, 6.28, 2.89, 0.69, ink);
    w.beam([s * 0.63, 7.16, 2.95], [-s * 1.56, 12.29, 2.95], 0.41, ice);
  }
  lens(w, 0, 8.64, 3.22, 0.35, brass, 8);
  w.box(0, 8.64, 2.62, 0.34, 0.34, 0.66, iron);
  w.box(0, 3.13, 2.57, 6.62, 0.29, 1.64, cobalt);
  doors(w, 0, 2.53, laser);
  w.box(0, 15.94, -0.49, 2.26, 0.27, 6.57, brass);
  w.drum(0, 18.95, -0.49, 0.07, 4.86, mint, 5, 0.69);
}

// Night pharmacy. The cool dome houses a single growing floor. The
// capsule racks beneath it are turned to face both streets of the junction.
function tower4(w: Workshop) {
  w.course(0, -0.16, 0, 8.76, 0.53, 7.95, 1.19, ink);
  rake(w, [0, 0.37, -0.44, 8.12, 6.41], [0, 3.19, -0.44, 8.12, 6.41], 1, grape, 5, 4);
  w.course(0, 3.19, -0.16, 8.74, 0.47, 7.61, 0.87, pink);
  doors(w, -1.57, 2.83, ice);
  w.drum(0, 7.94, -0.17, 3.44, 8.61, glass, 8, 3.44);
  for (let j = 0; j < 4; j++) {
    const y = 4.64 + 2.15 * j;
    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4 + j * 0.17;
      w.box(3.24 * Math.sin(a), y, 3.24 * Math.cos(a) - 0.17, 1.72, 1.49, 0.47, (i + j) % 3 ? jade : porcelain, a);
      w.box(3.49 * Math.sin(a), y + 0.26, 3.49 * Math.cos(a) - 0.17, 1.41, 0.57, 0.12, (i + j) % 3 ? solar : light, a);
    }
  }
  w.drum(0, 12.33, -0.17, 3.72, 0.47, steel, 12, 3.63);
  w.drum(0, 12.67, -0.17, 3.61, 0.22, pink, 12);
  const roof = (i: number, t: number) =>
    [
      3.5 * Math.sin((i * Math.PI) / 6) * Math.cos(t),
      12.78 + 3.7 * Math.sin(t),
      -0.17 + 3.5 * Math.cos((i * Math.PI) / 6) * Math.cos(t),
    ] as const;
  for (let i = 0; i < 12; i++) {
    for (let j = 0; j < 3; j++) {
      const a = j * 0.43,
        b = a + 0.43;
      w.addQuad(roof(i, a), roof(i + 1, a), roof(i + 1, b), roof(i, b), i % 3 ? jade : ice);
    }
  }
  w.drum(0, 16.36, -0.17, 0.84, 0.22, brass, 12, 1.07);
  // A thick white cross in a magenta border, larger than the bay behind it.
  w.box(0, 8.64, 3.17, 1.16, 4.74, 0.69, grape);
  for (const wscale of [1, 0.76]) {
    const z = wscale === 1 ? 3.56 : 3.78,
      m = wscale === 1 ? flash : ice;
    w.box(0, 8.64, z, 4.94 * wscale, 1.63 * wscale, 0.28, m);
    w.box(0, 8.64, z + 0.022, 1.63 * wscale, 4.94 * wscale, 0.28, m);
  }
}

// Air post. Short cantilevered floors climb the service wall on a rake.
// Two folded paper wings meet at the nose of a glider above the roof.
function tower5(w: Workshop) {
  w.foot(8.92, 7.94);
  rake(w, [-0.35, 0.17, -1.15, 7.87, 4.94], [-0.35, 14.86, -1.15, 7.87, 4.94], 8, oxblood, 5, 3);
  for (let i = 0; i < 6; i++) {
    const x = -1.42 + i * 0.54,
      y = 2.99 + i * 1.94;
    w.course(x, y, 1.93, 5.69, 1.59, 2.65, 0.55, i % 2 ? copper : brass);
    w.plate(x, y + 0.87, 3.27, 4.49, 1.09, ink);
    for (let j = -1; j <= 1; j++) w.plate(x + j * 1.41, y + 0.87, 3.292, 1.2, 0.93, j === 0 ? light : glass);
    w.box(x, y, 3.29, 4.64, 0.13, 0.15, i % 2 ? gold : mint);
  }
  doors(w, 0, 1.38, amber);
  w.box(3.78, 7.74, 1.09, 0.74, 15.24, 0.96, ink);
  for (let i = 0; i < 8; i++) w.box(3.84, 1.19 + i * 1.83, 1.59, 0.39, 1.27, 0.13, i % 2 ? pulse : light);
  w.course(-0.38, 14.86, -0.92, 8.14, 0.35, 5.66, 0.31, copper);
  w.cells(-1.37, 15.21, -2.07, 4.41, 1.75);
  w.drum(0, 15.99, 0.33, 0.33, 1.91, brass, 7, 0.74);
  // Rear sorting chutes make a stack of air-mail envelopes.
  for (let i = 0; i < 3; i++) {
    const y = 3.21 + i * 4.31;
    w.box(-0.46, y, -3.71, 4.68, 2.43, 0.22, ink);
    for (const s of sides)
      w.beam([-0.46 + s * 2.24, y + 1.09, -3.83], [-0.46, y - 0.36, -3.83], 0.16, i === 1 ? gold : light);
    w.box(-0.46, y - 0.39, -3.86, 0.52, 0.52, 0.13, i === 1 ? pink : mint, 0, Math.PI / 4);
  }
  // Layer the wings to show the folded edge from both directions.
  for (const s of sides) {
    const wing = [s * 4.31, 18.28, -2.74] as const;
    const nose = [0, 17.07, 3.61] as const;
    const fin = [s * 0.47, 17.11, -1.71] as const;
    const keel = [0, 16.21, -1.83] as const;
    w.addTriangle(nose, wing, fin, null, null, null, ice, [0, 1, 0]);
    w.addTriangle(nose, fin, keel, null, null, null, laser, [-s, 1, 0]);
    w.addTriangle(nose, keel, fin, null, null, null, cobalt, [s, -1, 0]);
    w.beam(nose, wing, 0.18, pulse);
    w.beam(fin, wing, 0.19, porcelain);
  }
}

// A pair of shirt factories sharing a rain tank on the roof of the short
// wing. The neck and sleeves of the sign project over the covered walk.
function block2(w: Workshop) {
  w.foot(7.92, 6.91);
  rake(w, [-1.72, 0.17, -0.41, 3.89, 5.47], [-1.72, 12.67, -0.41, 3.89, 5.47], 7, grape, 3, 3);
  rake(w, [1.91, 0.17, -1.25, 3.31, 3.72], [1.91, 8.47, -1.25, 3.31, 3.72], 4, jade, 2, 2);
  for (let i = 0; i < 4; i++) {
    const y = 2.38 + i * 2.88;
    w.course(-1.73, y, -0.41, 4.18, 0.24, 5.86, 0.37, i % 2 ? steel : pink);
  }
  w.course(1.89, 8.47, -1.25, 3.67, 0.23, 4.19, 0.41, brass);
  w.drum(1.96, 10.14, -1.43, 1.24, 2.98, ink, 9, 1.24);
  for (const y of [9.01, 10.07, 11.29]) w.drum(1.96, y, -1.43, 1.33, 0.14, y === 10.07 ? mint : steel, 9);
  w.drum(1.96, 11.97, -1.43, 0.19, 0.69, copper, 9, 1.41);
  w.vent(-1.76, 12.67, -0.64, 2.61, 3.72);
  w.mast(-3.17, 12.67, 1.47, 1.81);
  w.box(1.69, 2.81, 1.87, 3.84, 0.17, 3.05, steel);
  doors(w, 1.79, 0.71, mint);
  w.box(3.34, 1.49, 3.03, 0.28, 2.84, 0.27, brass);
  w.box(1.66, 6.15, 0.92, 3.41, 3.72, 0.71, ink);
  w.box(-2.66, 6.53, -3.26, 0.34, 12.27, 0.19, brass);
  for (let i = 0; i < 6; i++) w.box(-2.66, 1.34 + i * 1.88, -3.37, 0.21, 1.04, 0.08, i % 2 ? mint : pink);
  w.box(1.66, 6.03, 1.38, 1.86, 2.69, 0.21, pink);
  for (const s of sides) {
    w.box(1.66 + s * 1.19, 6.68, 1.37, 0.97, 1.31, 0.19, pink, 0, s * 0.58);
    w.beam([1.66 + s * 0.34, 7.41, 1.54], [1.66, 7.05, 1.54], 0.16, light);
  }
  w.plate(1.66, 5.03, 1.51, 1.83, 0.19, ice);
}

// Canal cinema. The big paired reels are cut out of a ribbed marquee,
// with a strip of sprocket holes running along the edge of the pavement.
function block3(w: Workshop) {
  w.course(0, -0.12, 0, 7.96, 0.41, 6.93, 0.64, ink);
  rake(w, [0, 0.29, -0.79, 7.48, 4.92], [0, 7.67, -0.79, 7.48, 4.92], 4, oxblood, 5, 3);
  w.course(0, 3.16, 1.88, 7.96, 0.62, 2.87, 0.52, brass);
  for (let i = -4; i <= 4; i++) w.box(i * 0.73, 3.46, 3.32, 0.43, 0.38, 0.09, i % 2 ? light : gold);
  doors(w, 0, 1.79, flash);
  for (let i = -3; i <= 3; i++) {
    const h = 4.36 - 0.61 * Math.abs(i);
    w.box(i, 7.66 + h / 2, -0.67, 0.89, h, 4.58, i % 2 ? copper : grape);
    w.box(i, 7.67 + h, -0.67, 0.93, 0.17, 4.59, i % 2 ? gold : brass);
    w.plate(i, 7.77 + h / 2, 1.646, 0.19, h - 0.37, pink);
    w.box(i, 7.77 + h / 2, -2.98, 0.14, h - 0.35, 0.08, i % 2 ? gold : pink);
  }
  for (const s of sides) {
    w.box(s * 3.31, 5.58, 1.92, 0.28, 6.96, 0.54, amber);
    w.box(s * 2.44, 1.59, 1.86, 0.65, 2.41, 0.36, ink);
    for (let i = 0; i < 3; i++) w.plate(s * 2.44, 0.92 + 0.68 * i, 2.07, 0.51, 0.49, i === 1 ? pink : light);
    const x = s * 1.44,
      y = 7.17 + s * 0.29;
    w.box(x, y, 1.74, 1.13, 1.8, 0.36, ink);
    lens(w, x, y, 1.96, 1.61, ink, 16);
    lens(w, x, y, 2.09, 1.45, s < 0 ? gold : light, 16);
    for (let i = 0; i < 5; i++) {
      const a = (2 * Math.PI * i) / 5;
      lens(w, x + 0.91 * Math.sin(a), y + 0.91 * Math.cos(a), 2.21, 0.39, ink, 6);
    }
    lens(w, x, y, 2.23, 0.24, pink, 6);
  }
}

// Seven o'clock tea. Ceramic upswept eaves carry a cup and three separate
// ribbons of neon steam. Service windows wrap round both side streets.
function corner2(w: Workshop) {
  w.foot(5.54, 5.54);
  rake(w, [0, 0.17, -0.46, 4.56, 3.99], [0, 5.52, -0.46, 4.56, 3.99], 3, glass, 3, 2);
  doors(w, 0, 1.58, amber);
  for (const s of sides) {
    w.box(s * 2.14, 2.96, 1.59, 0.29, 5.61, 0.41, copper);
    w.box(s * 2.14, 4.02, 1.93, 0.21, 2.14, 0.29, gold);
    w.box(s * 2.29, 3.86, -0.21, 0.19, 0.18, 4.51, brass);
    w.box(s * 2.14, 3.02, -2.48, 0.24, 5.87, 0.21, copper);
  }
  for (let i = -3; i <= 3; i++) {
    const y = 5.72 + i * i * 0.068;
    w.box(i * 0.76, y, -0.02, 0.84, 0.33, 5.21, jade, 0, 0.15 * i);
    w.box(i * 0.76, y, 2.61, 0.84, 0.32, 0.17, i % 2 ? mint : brass, 0, 0.15 * i);
  }
  w.drum(0, 6.44, 0, 1.24, 1.13, enamel, 12, 0.71);
  w.drum(0, 7.01, 0, 1.28, 0.14, light, 12);
  w.drum(0, 7.1, 0, 1.09, 0.063, copper, 12);
  w.addCylinder(1.27, 6.57, 0, 0.53, 0.53, 0.17, 10, { ...light, axis: 'z' });
  lens(w, 1.32, 6.57, 0.1, 0.26, ink, 10);
  for (let i = -1; i <= 1; i++) {
    const x = i * 0.61,
      y = 7.16;
    w.beam([x, y, 0], [x + 0.26, y + 0.76, 0], 0.17, ice);
    w.beam([x + 0.26, y + 0.76, 0], [x - 0.11, y + 1.45, 0], 0.17, pulse);
  }
}

// A tuning shop with a fan of organ pipes and a keyboard running
// vertically up the lift entrance. One high note is still lit.
function corner3(w: Workshop) {
  w.course(0, -0.16, 0, 5.58, 0.43, 5.54, 0.47, ink);
  rake(w, [0, 0.27, -0.69, 4.87, 3.79], [0, 6.81, -0.69, 4.87, 3.79], 4, cobalt, 3, 2);
  w.course(0, 6.81, -0.63, 5.44, 0.28, 4.14, 0.39, brass);
  for (let i = 0; i < 7; i++) {
    const x = -2.19 + 0.73 * i,
      h = 3.52 - i * 0.42;
    w.drum(x, 7.06 + h / 2, -1.08, 0.33, h, steel, 6, 0.31);
    w.drum(x, 7.06 + h, -1.08, 0.337, 0.19, i % 2 ? pink : violet, 6);
    w.drum(x, 7.16 + h, -1.08, 0.23, 0.066, ink, 6);
  }
  w.box(-1.48, 4.19, 1.64, 1.98, 7.87, 0.91, grape);
  for (let i = 0; i < 10; i++) {
    w.box(-1.48, 0.87 + 0.73 * i, 2.14, 1.69, 0.63, 0.13, i === 6 ? flash : enamel);
    if (i !== 2 && i !== 6 && i !== 9) w.box(-1.86, 1.24 + 0.73 * i, 2.29, 1.01, 0.36, 0.21, ink);
  }
  doors(w, 0.99, 1.29, violet);
  w.box(0.85, 2.95, 1.89, 3.22, 0.23, 1.52, iron);
  w.box(0.85, 2.92, 2.63, 3.01, 0.145, 0.19, pulse);
  w.vent(1.41, 7.1, 0.54, 1.23, 0.86);
  for (let i = 0; i < 3; i++) {
    w.box(0, 1.91 + i * 1.69, -2.63, 4.91, 0.094, 0.18, i === 2 ? pulse : steel);
    w.box(2.48, 1.91 + i * 1.69, -0.69, 0.16, 0.094, 3.76, i === 2 ? pulse : steel);
  }
}

export const glassboneSkyline = {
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
