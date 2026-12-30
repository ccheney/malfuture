import type { StoryStage } from '../stage.js';
import { city, pell, person, prism } from '../glassbone.js';
import { mantis } from '../chitin.js';
import { sag } from './crossfire.js';
import {
  breach,
  dish,
  ease,
  fire,
  frost,
  ink,
  iron,
  link,
  loadCore,
  round,
  sides,
  steel,
  weigh,
  yellow,
  type Step,
} from './staging.js';

function suite(s: StoryStage, flood = 0) {
  s.night(0.53);
  city(s, !flood);
  if (flood) s.water(0, flood, 0, 21, 26);
  s.put('gbFilm_monitors', 0, 0, -2.683);
  for (const d of sides) s.put('campaign_site_memoryRack', d * 3.11, 0, -0.98, -d * 40, 0.433);
}

function signal(s: StoryStage, who: 'index' | 'prism' | 'pell', full = true) {
  suite(s);
  const u = s.u,
    press = ease(u, 0.14, 0.4) - ease(u, 0.66, 0.83);
  const talk = who === 'pell';
  const night = who === 'index';
  const move = 18 * ease(u, 0.27, 0.84);
  const severe = s.art === 'radio-G9' || s.art === 'end-GB-ask' || s.art === 'fraud';
  const pos = night ? (severe ? 17 : -16) : 14;
  if (talk)
    pell(s, 0, 0.277, -0.46, -6, {
      turn: 15 - move,
      nod: -5 + 7 * press,
      bank: 3 - 6 * u,
      signal: full ? 5 : 1,
      fan: 0.8 * press,
    });
  else {
    person(s, who, 0, 0, -0.28, pos, {
      turn: night ? move : 9 - move,
      nod: 9 - 8 * press,
      calling: true,
      right: [0.337, 1.06 - 0.035 * press, 0.457],
    });
    if (night)
      for (const d of sides)
        person(s, 'index', 1.063 * d, 0, -1.11, -d * 25, { turn: d * move, nod: 9 - 7 * press, calling: true });
  }
  s.put('dwConsole', 0, 0, 0.526, 0, 0.801);
  s.put('bcFilm_mic', -0.285, 0.93, 0.554, 0, 0.745);
  const color = full ? frost : fire;
  for (let j = -7; j <= 7; j++) {
    const x = j * 0.075;
    const height = 0.025 + 0.129 * (0.3 + Math.abs(Math.sin(j * 7.21 + s.t * 11.24))) * press;
    s.box(x, 0.742, 0.84, 0.038, height, 0.038, color, 0.941);
  }
  if (severe) s.aim(0, 1.564, -0.189, 2.811 - 1.34 * u, 11 - 17 * u, 4, 39);
  else
    s.aim(
      -0.055,
      night ? 1.43 : 1.327,
      -0.042,
      (talk ? 3.131 : night ? 3.79 : 2.873) - 0.61 * u,
      -pos + 7 * u,
      8 - 6 * press,
      38
    );
}

function recorder(s: StoryStage, sealed: boolean, playback = false) {
  suite(s);
  const u = s.u;
  s.put('bcFilm_recorder', 0, 0.247, 0, 0, 0.982);
  s.box(0, 0.166, 0, 2.824, 0.291, 0.934, ink);
  for (const d of sides) {
    s.put('gbFilm_spool', 0.363 * d, 1.13, 0.344, 0, 1.24, 0, playback ? 539 * u * d : 0);
    link(s, [0.349 * d, 0.975, 0.368], [0.088 * d, 0.621, 0.381], 0.026, steel);
  }
  link(s, [-0.103, 0.621, 0.381], [0.103, 0.621, 0.381], 0.028, playback ? fire : frost, 0.693);
  if (sealed) {
    s.put('gbFilm_envelope', 0, 0.877, 0.542, -4, 1.603, 0, 13);
    s.box(0.054, 0.921, 0.597, 0.08, 0.086, 0.041, fire, 0.55);
  } else {
    const x = playback ? -0.32 + u * 0.68 : 0.057;
    s.box(x, 0.864, 0.571, 0.012, 0.861, 0.012, frost, 0.8);
    if (playback && Math.abs(x) < 0.06) s.fx('sparks', x, 0.631, 0.615, 0.24, 0.614);
  }
  s.aim(0, sealed ? 0.965 : 1.04, 0.404, 2.377 - (playback ? 1.16 : 0.685) * u, -18 + 22 * u, 7);
}

function copies(s: StoryStage, many: boolean) {
  suite(s);
  const u = s.u;
  const wave = ease(u, 0.21, 0.66);
  const count = many ? 3 : 1;
  for (let j = -count; j <= count; j++) {
    const x = j * 1.052,
      z = -0.085 * j * j;
    prism(s, x, 0, z, -j * 8, { calling: true, nod: 8 * Math.cos(s.t * 2.11 + j * 0.513), turn: -17 + 23 * wave });
    if (j !== 0) {
      s.box(x, 1.96 * wave, z + 0.282, 0.755, 0.031, 0.045, frost, 0.871);
      s.fx('hologram', x, 0.873, z, 0.887, 0.41);
    }
  }
  s.aim(0, 1.271, 0, many ? 3.087 + 2.94 * wave : 3.824 - 0.97 * u, -17 + 31 * u, 10);
}

function archive(s: StoryStage, blackout = false, reverse = false) {
  city(s);
  s.night(0.66);
  const u = s.u;
  for (let i = -3; i <= 3; i++) {
    const x = i * 2.571;
    s.put('campaign_site_memoryRack', x, 0, -1.42, 0, 0.359);
    s.put('gbFilm_monitors', x, 1.574, -1.233, 0, 0.21);
    const t = blackout ? ease(u, 0.29 + 0.05 * i, 0.51 + 0.05 * i) : 0;
    if (t > 0.28) {
      s.box(x, 1.971, -1.107, 2.26, 0.875, 0.068, ink);
      s.fx('smoke', x, 1.824, -0.816, 0.546, t * 0.787);
    }
    if (t > 0 && t < 1) s.fx('arc', x, 2.077, -1, 0.283, 0.87, 0.746, -1.741, 0.37);
    else if (!t) s.fx('glow', x, 1.821, -0.835, 0.487, 0.37);
  }
  pell(s, reverse ? 0.71 : -0.74, 0.55, 1.347, reverse ? 26 : 147, {
    signal: blackout ? Math.floor(5 * (1 - u)) : 4,
    turn: -13 + 43 * u,
    fan: 1 - 0.86 * u,
    nod: -8 + 21 * u,
  });
  if (reverse) prism(s, -1.137, 0, 0.64, 43, { turn: 7 - 17 * u });
  if (s.art === 'end-GB-arc') s.aim(0, 1.784, -0.918, 5.335 + 3.25 * u, -38 + 18 * u, 12);
  else if (reverse) s.aim(0, 1.526, 1.129, 5.139 - 1.843 * u, 17 - 7 * u, 7);
  else s.aim(0.821 - u * 1.624, 1.449, -0.361, 9.138 - 4.14 * u, 42 - 26 * u, 19 - 10 * u);
}

function auction(s: StoryStage, bids: boolean) {
  suite(s);
  const u = s.u;
  const sold = ease(u, 0.33, 0.407);
  const h = 1.875 - 0.768 * sold;
  person(s, 'saffron', 0, 0, -0.461, 10, {
    calling: true,
    left: [-0.369, h, 0.086],
    right: [0.576, 1.163, 0.148],
    turn: -17 + 31 * u,
    nod: 14 * sold,
  });
  s.put('dwConsole', 0, 0, 0.26, 0, 0.827);
  s.put('bcFilm_mic', 0.343, 0.987, 0.31, 0, 0.877);
  link(s, [-0.325, h, 0.086], [-0.535, h + 0.151, 0.253], 0.041, steel);
  s.box(-0.535, h + 0.109, 0.259, 0.263, 0.135, 0.166, yellow, 0.336);
  if (sold > 0 && sold < 1) s.fx('sparks', -0.536, 1.166, 0.281, 0.163, 0.461);
  if (bids) {
    for (const d of sides) {
      const y = 1.067 + 0.86 * ease(u, d === 1 ? 0.03 : 0.21, d === 1 ? 0.43 : 0.83);
      person(s, 'runner', d * 1.132, 0, 1.464, -d * 151, { left: [d * 0.986, y, 1.153] });
      s.put('gbFilm_price', d * 0.986, y + 0.174, 1.153, -d * 13, 1.834);
    }
  }
  s.aim(0, 1.327, 0, bids ? 5.36 - 1.51 * u : 3.493 - u * 0.75, bids ? 7 : 19 - 9 * u, bids ? 19 : 7);
}

function channel(s: StoryStage, live: boolean) {
  city(s);
  const u = s.u;
  const strikes = live ? ease(u, 0.38, 0.571) : 0;
  dish(s, 0, 0, 0, 26, 1 - strikes);
  for (const d of sides) {
    const x = 4.18 * d;
    s.put('unit:ironbloom:siege', x, 0, -4.127, -d * (12 + 32 * ease(u, 0.07, 0.4)), 2.178);
    if (live) round(s, [x, 1.862, -3.683], [d * 0.36, 1.817, 0.126], 0.51 + 0.126 * d);
    else s.fx('beam', 0, 2.378, 0, 0.047, 0.637, x, 0.283, -4.127);
  }
  if (live) s.aim(0, 1.672, -0.822, 12.637 - 3.671 * u, 27 - 21 * u, 27 - 14 * u);
  else s.aim(0.149, 1.773, -0.917, 7.819 + 4.219 * u, -7 - 26 * u, 7 + 7 * u);
}

function depths(s: StoryStage, close: boolean) {
  city(s);
  const u = s.u;
  const tide = close ? 2.768 : 0.316;
  s.water(0, tide, 0, 24, 27);
  if (close) {
    s.put('unit:chitin:leviathan', -7 + 14 * u, -0.637, -3.294, 83, 3.621, 0, 3);
    for (let i = -2; i <= 2; i++) s.fx('spray', i * 1.061, tide, -1.776, 0.781, 0.67, 0.77, 0.63, 0);
    s.put('gbFilm_window', 0, 0, 0, 0, 1.3);
    s.put('dwDeck', 0, 2.948, 1.928, 0, 0.708);
    pell(s, 1.147, 3.016, 1.311, -146, { turn: -58 + 118 * u, fan: 0.223, signal: 3 });
    s.aim(0, 4.267, -0.557, 6.015 + 1.726 * u, 12 - 18 * u, 4);
  } else {
    s.put('gbFilm_stair', 0, 0, -2.391);
    for (let i = -2; i <= 2; i++) {
      const z = 5.26 - 7.448 * u + 0.764 * ((i * i) % 3);
      mantis(s, 1.316 * i, 0, z, 180 - i * 5, 0.806, { walk: 1 });
      s.fx('ripple', 1.31 * i, tide + 0.027, z, 0.827, 0.77);
    }
    s.aim(0, 1, 1.714 - 2 * u, 9.284 - 2.718 * u, 46 - 11 * u, 21);
  }
}

function mirror(s: StoryStage, exit: boolean) {
  city(s);
  const u = s.u;
  for (const d of sides) {
    s.put('gbFilm_glassWall', 0.54 + 3.124 * d, 1.568, 0);
    s.fx('steam', 2.037 * d, 0.087, 0.284, 1.467, 0.717, -d * 0.25, 2.2, 0.087);
  }
  s.water(0, 0.088, 0, 21, 25);
  const rising = exit ? ease(u, 0.23, 0.711) : 0;
  for (const y of [0.113, 3.067]) s.box(0.541, y, 0.093, 2.093, 0.079, 0.083, frost, 0.92);
  s.box(-0.43, 1.558, 0.132, 0.082, 3.081, 0.079, frost, 0.918);
  s.box(1.495, 1.558, 0.132, 0.082, 3.081, 0.079, frost, 0.918);
  prism(s, 0.542, 0.082, exit ? 2.23 - 4.19 * rising : -1.081, exit ? 176 : 0, {
    walk: exit ? 4.19 * rising : undefined,
    turn: 11 * u,
  });
  if (!exit) prism(s, 0.542, 0.082, 1.081, 180, { turn: 11 * u });
  if (exit && rising > 0.1 && rising < 0.85) s.fx('hologram', 0.542, 1.081, 0.229, 1.22, 0.922);
  pell(s, -1.174, 0.47, 0.911, 38, { turn: 26 * u, bank: 3 - 5 * u, signal: 5 });
  s.aim(0, 1.41, 0.395, exit ? 6.917 + 1.763 * u : 6.612 - 2.127 * u, exit ? 45 - 29 * u : 31 + 13 * u, 13);
}

export function glassReport(s: StoryStage) {
  switch (s.art) {
    case 'witness-G':
      suite(s);
      prism(s, 0.917, 0, -0.36, -67, { turn: 18 * ease(s.u), nod: 9 });
      pell(s, -0.785, 0.24, 0.14, 48, { signal: 3, turn: 24 * ease(s.u), bank: 8 - 9 * s.u });
      s.aim(0, 1.318, 0, 4.853 - 1.279 * s.u, 13 - 28 * s.u, 4);
      return;
    case 'original':
      channel(s, true);
      return;
    case 'forgery':
      channel(s, false);
      return;
    case 'uncut':
      signal(s, 'prism');
      return;
    case 'fraud':
      signal(s, 'prism', false);
      return;
    case 'record-G':
      recorder(s, false, true);
      return;
    case 'runway-G':
      copies(s, false);
      return;
    case 'salvo':
      city(s);
      s.put('unit:ironbloom:railgun', 0, 0, -0.874, 24 - 19 * s.u, 2.197);
      pell(s, -1.723, 0.42, 0.437, 33, { signal: 1 });
      s.aim(-0.162, 1.33, 0, 7.268 - 1.376 * s.u, -19 + 15 * s.u, 11);
  }
}

export function glassBattle(s: StoryStage, chapter: number, step: Step) {
  const u = s.u,
    open = step === 'open',
    commit = step === 'commit',
    radio = step === 'radio';
  switch (chapter) {
    case 1:
      if (open) signal(s, 'prism', false);
      else if (commit) {
        city(s);
        s.put('gbFilm_stair', 0, 0, -0.673);
        for (const d of sides) {
          s.put('unit:glassbone:scout', 3.363 * d, 0, 1.121 - 2.85 * u, -d * 21, 1.725);
          round(s, [5.746 * d, 1.814, -4.727], [1.207 * d, 0.398, -1.053], 0.5 + 0.115 * d, 0.918);
        }
        s.aim(0, 1.599, -1.39, 10.271 - 2.621 * u, -31 + 14 * u, 14);
      } else if (radio) copies(s, true);
      else recorder(s, true);
      break;
    case 2:
      if (open) archive(s);
      else if (commit) {
        suite(s);
        breach(s, 0, 0, ease(u, 0.05, 0.794), 0.651);
        mantis(s, -0.231, -1.122 + 1.76 * ease(u, 0.157, 0.68), 0.47, 16, 1.186, { reach: u });
        s.aim(0, 0.873, 0.249, 6.977 - 2.381 * u, 33 - 22 * u, 23);
      } else if (radio) archive(s, true, true);
      else signal(s, 'pell', false);
      break;
    case 3:
      if (open || radio) auction(s, radio);
      else if (commit) {
        city(s);
        const x = -5.421 + u * 10.618;
        s.put('unit:glassbone:logistics', x, 0, 0, 90, 2.28);
        s.put('campaign_site_memoryRack', x - 0.476, 1.39, 0, 90, 0.296);
        round(s, [x - 1.82, 1.23, -3.755], [x - 0.77, 0.014, 0.575], 0.417, 0.42);
        s.aim(x, 1.12, 0, 6.57 + 1.536 * u, -31 + 8 * u, 18);
      } else recorder(s, false, true);
      break;
    case 4:
      if (open || commit) sag(s, commit);
      else if (radio) recorder(s, false);
      else {
        suite(s);
        const x = -0.24 + 0.638 * ease(u, 0.29, 0.84);
        s.put('gbFilm_certificate', x, 1.068, 0.62, -14, 1.053, 0, -8);
        pell(s, -0.21, 0.356, -0.28, 13, { signal: 3, right: [x - 0.256, 0.994, 0.577], turn: 23 * u });
        s.aim(0, 1.299, 0.557, 3.636 - 2.26 * u, -3 + 17 * u, 6);
      }
      break;
    case 5:
      if (open) copies(s, false);
      else if (commit) channel(s, false);
      else if (radio) signal(s, 'index');
      else {
        city(s);
        s.water(0, 0.496, 0, 23, 26);
        const y = 0.568 + Math.sin(s.time * 1.531) * 0.126;
        s.put('core_socket_ring', 0, y, 0, 0, 0.734);
        s.put('gbFilm_spool', 0, y + 0.6, 0, 75 * u, 2.343);
        s.fx('ripple', 0, 0.504, 0, 0.643 + 2.119 * u, 0.758);
        s.fx('glow', 0, y + 0.78, 0, 0.434, 0.821);
        s.aim(0, 1.01, 0, 4.879 - 1.99 * u, -12 + 26 * u, 23);
      }
      break;
    case 6:
      if (open || radio) depths(s, radio);
      else if (commit) {
        city(s);
        s.water(0, 0.261, 0, 19, 24);
        const x = 3.891 - 9.853 * u;
        s.put('campaign_bike_blue_0', x, 0.184, 1.634, -90, 0.829);
        for (let j = 1; j <= 4; j++) {
          const z = -1.34 + (j % 2);
          mantis(s, x + 1.574 * j, 0, z, -60 - j * 5, 0.916, { walk: 1 });
          s.fx('spray', x + 1.53 * j, 0.233, z, 0.412, 0.75);
        }
        s.aim(-2.17 * u, 1.024, 0, 8.881 + 1.868 * u, 35 - 17 * u, 24);
      } else signal(s, 'pell');
      break;
    case 7:
      if (open) signal(s, 'index', false);
      else if (commit) channel(s, true);
      else if (radio) signal(s, 'prism');
      else archive(s, false, true);
      break;
    case 8:
      if (open || commit) mirror(s, commit);
      else if (radio) {
        suite(s);
        s.put('gbFilm_shoebox', 0, 0.731, 0.517, -8, 1.218);
        s.box(0, 0.362, 0.511, 1.626, 0.716, 0.971, iron);
        s.put('gbFilm_prismHead', 0, 1.062 + 0.119 * u, 0.504, 18 - 28 * u, 0.883, 0, 12);
        pell(s, 0, 0.557, -0.745, 3, { signal: 1, nod: 22, turn: -8 + 17 * u, fan: 0.114 });
        s.aim(0, 1.196, 0.494, 3.074 - 1.13 * u, -11 + 15 * u, 8);
      } else {
        city(s);
        weigh(s, 0, 0, 0, 0);
        for (const d of sides) person(s, 'runner', 1.472 * d, 0, 0.147, -d * 49, { nod: -15 });
        s.aim(0, 2.091, 0, 6.776 - 2.731 * u, 14 - 9 * u, 8);
      }
      break;
    case 9:
      if (open) {
        city(s);
        loadCore(s, 0, -0.731);
        for (const d of sides) person(s, 'index', d * 1.63, 0, 0.617, -d * 45, { calling: true });
        s.aim(0, 1.11, -0.469, 8.659 - 2.469 * u, 24 - 39 * u, 19);
      } else if (commit) archive(s, true);
      else signal(s, 'index');
  }
}

export function glassEnd(s: StoryStage, take: string) {
  switch (take) {
    case 'terms':
      signal(s, 'prism');
      break;
    case 'arc':
      archive(s, true);
      break;
    case 'ask':
      signal(s, 'pell', false);
      break;
    case 'turn': {
      city(s);
      const depth = 0.12 - ease(s.u, 0.11, 0.7) * 1.28;
      for (const d of sides) {
        s.put('campaign_lamp_service_lit', d * 2.836, 0, -2.385, 0, 1.57);
        s.box(d * 2.836, 0.031, 0, 0.143, 0.043, 17, frost, 0.34);
      }
      s.box(-4.876, 0.028, -2.317, 4.317, 0.041, 0.15, frost, 0.58);
      s.put('campaign_bike_blue_0', 0, 0, depth, 191 - 32 * ease(s.u, 0.44, 0.87), 0.73, 0, -8);
      person(s, 'runner', -0.8, 0, depth - 0.837, 143, { turn: -51 + 96 * ease(s.u, 0.27, 0.91) });
      s.aim(0, 0.789, depth, 5.933 + 6.16 * s.u, 38 - 11 * s.u, 16 + 31 * s.u);
      break;
    }
    case 'tanks': {
      city(s);
      const fall = ease(s.u, 0.29, 0.75);
      breach(s, 0, 0, fall, 1.41);
      for (let i = -1; i <= 1; i++) {
        const t = ease(s.u, 0.22 + i * 0.073, 0.77 + i * 0.059);
        s.put(
          'unit:ironbloom:tank',
          i * (3.592 - 1.78 * t),
          -2.187 * t,
          -2.134 + 1.916 * s.u,
          0,
          1.976,
          18 * t,
          -i * 53 * t
        );
        s.fx('dust', i * 2.23, 0.31, 0, 1.674, fall * 0.812);
      }
      s.aim(0, 0.612, 0, 12.082 - 2.117 * s.u, 31 - 14 * s.u, 22 + 34 * fall);
    }
  }
}
