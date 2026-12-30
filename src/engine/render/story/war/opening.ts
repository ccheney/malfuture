import { loadPath, fleetTable } from './grid.js';
import { Take } from '../aurelia.js';
import { actor } from '../broadcast.js';
import { coach, tack, venn } from '../ironbloom.js';
import { tik } from '../chitin.js';
import type { StoryStage } from '../stage.js';
import {
  ease,
  fire,
  foundry,
  harbor,
  ink,
  iron,
  landing,
  link,
  railLine,
  sides,
  steel,
  weigh,
  yellow,
} from './staging.js';

/** Return to the same windshield after the impact. The motors keep running. */
function windshield(s: StoryStage, atWash: boolean) {
  const drop = atWash ? 0 : ease(s.u, 0.03, 0.39);
  foundry(s, !atWash);
  coach(s, true, 0, 0, 0, atWash ? 0.4 : 0);
  for (const d of sides) {
    const x = d * 0.423,
      angle = 1.02 * Math.sin(s.time * 4.22);
    const a = x + 0.441 * Math.sin(angle),
      b = 1.41 + 0.44 * Math.cos(angle);
    link(s, [x, 1.41, 2.253], [a, b, 2.248], 0.028, ink);
    link(s, [a, b - 0.196, 2.248], [a, b + 0.196, 2.248], 0.049, ink);
    if (atWash) {
      s.box(1.61 * d, 1.68, 1.54, 0.206, 3.36, 0.206, steel);
      for (let i = 0; i < 3; i++)
        s.fx('spray', d * 1.36, 2.476 - i * 0.506, 2.214, 0.411, 0.579, -d * 0.87, -0.52, 0.02);
      s.fx('mist', d * 0.994, 0.36, 1.99, 0.781, 0.713);
    } else {
      s.put('ibFilm_ribs', d * 2.291, 2.09 - 1.79 * drop, -1.846, 13 * d, 0.814, 14, -37 * d * drop);
      s.fx('dust', d * 1.09, 2.169, 2.029, 0.843, 0.93 * drop, 0, -0.51, 0.21);
    }
  }
  if (atWash) {
    s.box(0, 3.336, 1.54, 3.476, 0.28, 0.386, iron);
    s.water(0, 0.038, 0, 6, 7);
    s.aim(0, 1.849, 1.95, 5.61 - 1.34 * s.u, 19 - 13 * s.u, 4);
  } else {
    s.put('dwDeck', 0, 4.39 - 1.427 * drop, 0.656, 0, 1, 7 * drop, -5 * drop);
    s.box(-0.14, 4.536 - 1.987 * drop, 2.325, 6.7, 0.741, 0.45, iron, 0, 0, 0, -6 * drop);
    s.aim(0, 1.904 - 0.156 * drop, 2.09, 4.722 - 1.286 * s.u, -7 + 11 * s.u, 0, 35);
  }
}

export function bridge(s: StoryStage, june: boolean, threat = false) {
  const f = new Take(s),
    e = ease(s.u, 0.22, 0.69);
  f.stageRoom(true);
  f.actor('june', -0.869, 0.488, -0.84, 18, { look: 34 * e - 12, nod: 19 - 30 * e, right: [0.362, 0.602, 0.594] });
  s.box(-0.869, 0.234, -0.84, 1.291, 0.488, 1.19, iron);
  f.actor('orris', 0.996, 0, -1.228, -24, { look: -19 + 23 * e, nod: 13 - 9 * e, left: [-0.23, 1.12, 0.578] });
  s.put('dwConsole', -0.862, -0.179, -0.179, 0, 0.836);
  s.put('dwConsole', 0.893, -0.13, -0.444, 0, 1.073);
  if (threat) {
    s.fx('smoke', -2.78, 0.65, -1.11, 0.78, 0.62);
    s.fx('sparks', -2.36, 2.793, -1.38, 0.51, 0.74 * ease(s.u, 0.16, 0.38));
  }
  if (june) s.aim(-0.59 - 0.179 * s.u, 1.367, -0.61, 3.067 - 0.694 * s.u, -11 - 21 * s.u, 15.2, 35);
  else s.aim(0.857, 1.731, -1.031, 2.397 - 0.323 * s.u, 16 + 4 * s.u, 2.5, 33);
}

function collapse(s: StoryStage) {
  const t = ease(s.u, 0.1, 0.61);
  foundry(s, true);
  s.put('dwMill', -3.776, 0, -2.201);
  s.put('dwRam', -3.776, 2.773 - 0.53 * ease(s.u, 0.03, 0.221), -2.201);
  s.put('dwMill', 5.11, -3.379 * t, -2.201, 0, 1, 0, -24 * t);
  s.put('dwRam', 5.11 + 1.296 * t, 3.19 - 3.719 * t, -2.201, 0, 1, 0, -24 * t);
  s.box(4.18, 0.034, -2.19, 7.68, 0.065, 6.73, ink);
  s.box(-4.753, 1.75, -2.21, 11.52, 0.22, 1.58, fire, 1.07);
  const angle = 0.983 * t;
  // The strip remains pinned to the sound end as it falls. Bright ribs
  // on the continuous strip pass under the press and disappear below grade.
  const edge = 1.007 + 4.44 * Math.cos(angle);
  const height = 1.75 - 4.44 * Math.sin(angle);
  s.box((edge + 1.007) / 2, (1.75 + height) / 2, -2.21, 4.44, 0.22, 1.58, fire, 1.07, 0, 0, (-angle * 180) / Math.PI);
  for (let i = 0; i < 8; i++) {
    const track = -8.91 + ((s.t * 4.26 + i * 1.63) % 13.04);
    const distance = Math.max(0, track - 1.007);
    s.box(
      track - distance + distance * Math.cos(angle),
      1.87 - distance * Math.sin(angle),
      -2.21,
      0.123,
      0.033,
      1.572,
      yellow,
      0.83,
      0,
      0,
      track > 1.007 ? (-angle * 180) / Math.PI : 0
    );
  }
  for (let i = 0; i < 4; i++) {
    s.fx('sparks', 1.36 + i * 1.371, 0.351, -0.813, 1.577, 0.86 * t);
    s.fx('dust', 1.89 + i * 1.371, 0.37, -1.04, 1.291, 0.94 * t, 0.77, 2.71, 0);
  }
  s.aim(-0.248 + 2.94 * t, 2.637 - t, -2.154, 15.36 - 1.658 * s.u, 7 - 14 * s.u, 9 + 11 * t, 41);
}

export function strike(s: StoryStage) {
  const u = s.u;
  switch (s.art) {
    case 'scale': {
      foundry(s);
      s.put('dwBed', 0, 0, 0);
      weigh(s, 80000 * ease(u, 0.33, 0.587));
      tack(s, -2.172 + 1.267 * u, 0.117, 0.228, -211, 1.573, 0.55 * ease(u, 0.34, 0.62), false, 1);
      s.aim(-1.746 + 1.654 * u, 0.914 + 0.26 * u, -0.443, 8.725 + 0.641 * u, -26 + 21 * u, 11 + 8 * u, 38);
      return;
    }
    case 'wash':
    case 'get-off':
      windshield(s, s.art === 'wash');
      return;
    case 'weight': {
      foundry(s);
      weigh(s, 80000);
      s.put('dwBed', 0, 0, 0);
      s.aim(0, 2.47, -2.61, 3.913 - 0.799 * ease(u), -11 + 11 * u, -7 + 6 * u, 36);
      return;
    }
    case 'foot': {
      harbor(s, 0.84);
      const down = ease(u, -0.23, 0.518);
      landing(s, 0, 3.674 - 2.959 * down, -1.8, ease(u, 0.484, 0.73));
      if (u > 0.412) s.fx('ripple', 0, 0.866, -1.8, 1.86 + 6 * (u - 0.41), 0.62 * (1 - ease(u, 0.65, 1)));
      s.aim(0, 2.49 - 0.429 * down, -1.401, 10.64 - 1.13 * u, 37 - 16 * u, 9, 34);
      return;
    }
    case 'berth':
    case 'through':
      bridge(s, s.art === 'berth');
      return;
    case 'buckle':
      collapse(s);
      return;
    case 'coordinates': {
      harbor(s);
      landing(s, -4.68, 0.45, -2.164, 1, 0.72);
      landing(s, 4.137, 5.51 - 4.914 * ease(u), 1.503, 0, 0.913);
      s.put('unit:aurelia:gunship', -12 + 15 * u, 2.876, -0.73, 91, 0.955, 0, 8);
      s.aim(0.46 + 2.67 * u, 5.076 - 1.746 * u, 0, 19.667 - 1.064 * u, -25 + 12 * u, -7 + 3 * u, 42);
      return;
    }
  }
}

function crossing(s: StoryStage) {
  const captured = s.command === 'ironbloom';
  railLine(s, captured ? 0.16 : 30, 0.82, s.art.endsWith('-wreck'));
  s.put('railSwitchBox', 3.42, 0, 0.79, 31, 1.4);
  s.box(2.19, 1.49, 1.64, 0.095, 3.01, 0.11, iron);
  s.box(2.19, 2.347, 1.64, 0.493, 0.58, 0.18, ink);
  s.box(2.19, 2.347, 1.737, 0.257, 0.257, 0.033, fire, s.reduced ? 0.81 : 0.56 + 0.51 * Math.sin(s.t * 3.07));
  venn(s, -0.449, 0, 1.214, 13, { pitch: 12 - 12 * ease(s.u), look: 16 - 24 * ease(s.u), right: 43 }, false, 0.973);
  s.put('bcFilm_recorder', 0.381, 0.219, 1.649, -12, 0.83);
  s.aim(0, 1.21, 0.93, 6.36, -12, 5, 35);
}

function rollCall(s: StoryStage) {
  foundry(s, true);
  s.box(0, 1.627, -0.42, 10.241, 3.252, 0.413, ink);
  for (let i = 0; i < 26; i++) {
    const row = Math.floor(i / 13),
      col = i % 13;
    const x = (col - 6) * 0.762,
      y = 2.102 - row * 0.89;
    const stroke = ease(s.u, (i - 2) * 0.032, i * 0.032 + 0.032);
    s.put('ibFilm_clock', x, y, -0.183, 0, 0.597);
    s.put('ibFilm_timePress', x, y - 0.393, -0.18, 0, 0.493);
    s.box(x + 0.183, y - 0.388, -0.028, 0.047, 0.047, 0.046, stroke > 0.49 ? yellow : ink, stroke);
    s.box(x - 0.065, y - 0.434 - 0.068 * stroke, 0.031, 0.111, 0.151, 0.013, steel);
  }
  s.aim(-1.53 + 1.53 * ease(s.u), 1.933 - 0.303 * s.u, 0, 2.66 + 7.96 * ease(s.u), 23 - 23 * s.u, 2.74, 35);
}

export function square(s: StoryStage, revealed: boolean) {
  const open = revealed ? ease(s.u, 0.018, 0.626) : 0;
  s.night(0.49);
  for (const d of sides) {
    s.put('campaign_tower_aurelia_block', d * 10, 0, -13, -27 * d, 0.93);
    s.put('campaign_site_heliostat', d * 9, 0, -4, 14 * d, 0.86);
    const angle = d * open * 17;
    s.put('dwDeck', d * (4.018 + open), 1.96 + 1.16 * open, 0, 0, 1, 0, -angle);
  }
  for (let i = -2; i <= 2; i++) {
    const x = i * 1.86 + (i < 0 ? -open : open);
    const y = 1.96 + open * (2.35 - 0.535 * Math.abs(i));
    const z = i === 0 ? -4.3 : 0.039;
    if (i === 0) s.put('dwDeck', 0, 1.96, z, 0, 0.692);
    const shift = Math.sin(4.328 * s.time);
    const feet = i === 0 ? 1.96 : y;
    const hands = actor(s, 'dispatch', x, feet, z, 0, {
      left: [x - 0.693 + 0.115 * shift, feet + 1.728 + 0.351 * shift, z + 0.12],
      right: [x + 0.693 - 0.115 * shift, feet + 1.728 + 0.351 * shift, z + 0.12],
    });
    for (const tip of hands) {
      link(s, tip, [tip[0], tip[1] + 0.359, tip[2]], 0.063, fire, 1.2);
      if (revealed) link(s, [0, 0.878, 0.03], tip, 0.053, iron);
    }
  }
  tik(s, 0, 0, 0.44, 0, 1.06, { reach: 1, nod: 0.83 - open, look: 12 - 16 * open, bite: open });
  if (revealed) {
    s.fx('dust', 0, 1.796, 0.13, 1.435, 1 - open);
    s.aim(0, 3.208 - 2.113 * open, 0.295, 12.17 - 7.61 * open, 0, 9 - 8 * open, 42);
  } else s.aim(0, 2.964, -0.39, 23.13 - 10.96 * s.u, -3 + 3 * s.u, 38 - 29 * s.u, 42);
}

export function transmission(s: StoryStage) {
  switch (s.art) {
    case 'crossing-wreck':
    case 'crossing':
      crossing(s);
      break;
    case 'splice-wreck':
    case 'splice':
      crossing(s);
      s.aim(0.061, 1.414, 1.631, 3.15 - 0.421 * s.u, 4 + 16 * s.u, 6, 33);
      break;
    case 'clocks':
      rollCall(s);
      break;
    case 'seam':
      loadPath(s);
      break;
    case 'grid':
      fleetTable(s);
      break;
    case 'factories':
      bridge(s, false);
      break;
    case 'marshaller':
    case 'arms':
      square(s, s.art === 'arms');
      break;
  }
}
