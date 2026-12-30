import type { StoryStage } from '../stage.js';
import {
  ease,
  fire,
  frost,
  green,
  ink,
  iron,
  landing,
  link,
  loadCore,
  sides,
  steel,
  weigh,
  yellow,
} from './staging.js';

// The recorder shows a physical cutaway of the harbor and the receiving bed.
// Bring the hull to rest on one side. Only then does the distant floor move.
export function loadPath(s: StoryStage) {
  s.night(0.62);
  const touchdown = ease(s.u, 0.29, 0.46);
  const pulse = ease(s.u, 0.44, 0.74);
  const hit = ease(s.u, 0.712, 0.786);
  const fall = ease(s.u, 0.755, 0.93);
  const deck = 2.06;
  s.box(0, 0.09, 0, 18, 0.18, 6.2, ink);
  for (let i = -8; i <= 8; i++) {
    s.box(i, 0.19, 2.58, 0.041, 0.031, i % 4 === 0 ? 0.66 : 0.33, steel, 0.4);
    s.box(i, 0.513, -0.3, 1.007, 0.67, 4.52, iron);
    s.box(i, 1.48, -0.94, 1.007, 1.22, 3.22, ink);
    const hot = touchdown > 0.72 && (i + 8) / 16 < pulse;
    const seam = 1.06 + Math.sin(0.73 * i + 1) * 0.113;
    s.put('viridian', i, seam - 0.16, 1.18, i * 47, 0.36 + 0.08 * (i % 3));
    s.box(i, seam, 1.61, 1.04, 0.15, 0.13, hot ? fire : green, hot ? 2.05 : 0.57, 0, 0, 4.65 * Math.cos(i * 0.73 + 1));
    s.box(i, deck, -0.119, 0.993, 0.113, 3.96, steel);
  }
  for (const d of sides) {
    const x = d < 0 ? -5.7 : 5.07;
    s.box(x, 1.59, 1.744, 0.12, 1.094, 0.13, d < 0 ? frost : yellow, d < 0 ? touchdown : hit);
    s.box(x, deck + 0.134, -0.02, d < 0 ? 4.06 : 6.68, 0.18, 3.91, iron);
  }
  landing(s, -5.7, deck + 0.2 + 2.17 * (1 - touchdown), 0, ease(s.u, 0.43, 0.51), 0.362);
  s.put('gantryCrane', -7.17, deck, -1.07, 22, 0.43);
  s.put('gantryCrane', -3.6, deck, -1.07, -37, 0.43);
  for (let i = -1; i <= 1; i++) {
    const x = 5.07 + i * 2.22;
    const y = deck + 0.21 - (0.44 + i * 0.12) * fall;
    const roll = -(11 + i * 8) * fall;
    s.put('dwMill', x, y, -0.31, 0, 0.226, 0, roll);
    s.put('dwRam', x + 0.15 * fall, y + 0.78 - 0.3 * hit, -0.31, 0, 0.226, 0, roll);
    if (hit && !s.reduced) s.fx('sparks', x, y + 0.4, 0.34, 0.981, hit * (1 - fall * 0.77));
  }
  weigh(s, Math.round(80000 * hit), 0.32, deck, -0.83);
  const pan = ease(s.u, 0.39, 0.81);
  s.aim(
    -3.21 + pan * 6.97,
    2.86 - pan * 0.24,
    0,
    14.5 + 3.04 * Math.sin(Math.PI * pan) - 3.17 * pan,
    -12 + 19 * pan,
    14 + 5 * pan,
    37
  );
}

// The second interception scales the same circuit up to the entire fleet.
// The five branches ignite in sequence as the Core comes under load.
export function fleetTable(s: StoryStage) {
  s.night(0.72);
  const active = ease(s.u, 0.12, 0.84);
  s.box(0, 0.1, 0, 18.93, 0.2, 15.1, ink);
  for (let n = -7; n <= 7; n++) {
    s.box(n, 0.205, 0, 0.018, 0.01, 14, iron, 0.09);
    s.box(0, 0.205, n, 17.6, 0.01, 0.018, iron, 0.09);
  }
  for (const d of sides) {
    s.box(8.77 * d, 0.22, 0, 0.05, 0.047, 14, frost, 0.51);
    s.box(0, 0.22, 7.03 * d, 17.58, 0.047, 0.05, frost, 0.51);
  }
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5;
    const x = 6.36 * Math.sin(a),
      z = -5.06 * Math.cos(a);
    const on = ease(active, i * 0.172, 0.22 + i * 0.172);
    link(s, [0, 0.26, 0], [x, 0.26, z], 0.114, steel);
    link(s, [0, 0.38, 0], [x * on, 0.38, z * on], 0.081, i === 1 ? fire : frost, 1.34);
    s.box(x, 0.28, z, 2.94, 0.11, 2.87, iron);
    for (const d of sides) {
      s.box(x + 1.45 * d, 0.37, z, 0.072, 0.07, 2.82, i === 1 ? fire : yellow, on);
      s.box(x, 0.37, z + 1.43 * d, 2.96, 0.07, 0.072, i === 1 ? fire : yellow, on);
    }
    s.put('dwMill', x, 0.337, z, i * 72, 0.27);
    s.put('dwRam', x, 1.247 - 0.346 * on, z, i * 72, 0.27);
    s.put('dwHull', x, 4.17 - 1.48 * on, z, 18 + i * 72, 0.162);
    if (on && !s.reduced) s.fx('arc', x, 1.33, z, 0.12, on, 0, 1.54, 0, i);
  }
  loadCore(s, 0, 0, 0.32, active);
  s.aim(0, 1.25, 0, 7.96 + 15.86 * ease(s.u, 0.04, 0.78), -6 + 21 * active, 35 + 21 * active, 41);
}
