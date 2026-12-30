import { Take } from '../aurelia.js';
import { actor } from '../broadcast.js';
import { mantis } from '../chitin.js';
import { roadVehicle } from '../rustborn.js';
import type { StoryStage } from '../stage.js';
import { basin, catchBooster, exchange } from './crossfire.js';
import { bridge } from './opening.js';
import {
  bedrock,
  ease,
  fire,
  frost,
  harbor,
  ink,
  landing,
  link,
  loadCore,
  round,
  sides,
  starfield,
  steel,
  wreck,
  yellow,
  type Step,
} from './staging.js';

function dock(s: StoryStage, drop: boolean) {
  harbor(s, 0.312);
  const u = s.u;
  if (drop) {
    landing(s, 0.37, 1.746 - 1.55 * ease(u, 0.13, 0.639), -1.886, ease(u, 0.439, 0.871), 1.417);
    for (const d of sides) {
      s.fx('spray', d * 3.386, 0.476, 1.612, 2.274, ease(u, 0.26, 0.629), d * 1.96, 3.14, 0.32);
      s.put('unit:aurelia:skimmer', d * 6.39, 0.42, -1.57 + 6.38 * u, -d * 15, 1.71);
    }
    s.aim(0.092, 3.414 - 1.773 * u, -1.635, 17.012 - 4.881 * u, -21 + 14 * u, 13 - 7 * u);
  } else {
    for (const d of sides) {
      s.put('dwDeck', d * 6.678, 1, -4.619);
      s.put('unit:ironbloom:siege', d * 5.474, 1.081, -4.613, -d * 17, 2.177);
      const z = 5.389 - 7.26 * u;
      s.put('unit:aurelia:skimmer', d * 2.07, 0.352, z, 180, 1.67);
      s.fx('spray', d * 2.079, 0.446, z + 1.386, 0.531, 0.821, 0.31, 0.77, 2.74);
      round(s, [d * 4.628, 2.841, -3.921], [d * 2.92, 0.489, 1.147], 0.484 + 0.153 * d, 1.31);
    }
    s.put('unit:aurelia:dropship', 0.179, 6.724 - 2.413 * u, 1.176 - 7.928 * u, 180, 1.596, 7, -3);
    s.aim(0, 2.071, -1.581, 17.687 - 3.531 * u, 32 - 21 * u, 24 - 9 * u);
  }
}

function paperwork(s: StoryStage, seal: boolean, close = false) {
  const f = new Take(s),
    u = s.u,
    sign = ease(u, 0.25, 0.667);
  f.desktop(true);
  f.actor('june', -0.724, 0.598, -1.076, 21, {
    nod: 19 - 24 * ease(u, 0.58, 0.861),
    look: 13 - 11 * u,
    right: [0.336, 0.461, 0.817],
  });
  f.put('printer', 0.611, 1.299, -0.357);
  const z = seal ? 0.146 : -0.196 + 0.438 * sign;
  f.put('form', 0.657, 1.034, z, 0, 1.215, 0, 0);
  f.put('form', -0.106, 1.034, 0.027, -21, 1.239);
  if (seal) {
    f.put('stamp', 0.742, 1.063, z + 0.184, 12, 1.427);
    f.signature(0.594, z + 0.093, 1.061);
    f.signature(-0.122, 0.061, 1.068);
    if (close) {
      s.box(0.641, 1.06, z - 0.074, 0.228, 0.006, 0.073, fire, 0.421);
      f.put('nib', 0.608 - 0.036 * sign, 1.092, z - 0.014, 27, 1.124, -16);
    }
  }
  if (close) s.aim(0.469 + 0.153 * u, 1.117, z, 1.974 - 0.853 * u, -16 + 13 * u, 53 + 18 * u, 38);
  else if (seal) s.aim(-0.279 - 0.33 * u, 1.369, -0.475, 3.087 - 1.073 * u, -18 - 11 * u, 19 - 11 * u, 37);
  else s.aim(0.207 + 0.24 * u, 1.271, -0.199, 3.994 - 2.009 * u, 26 - 17 * u, 23 + 19 * u);
}

function collectors(s: StoryStage, attack: boolean) {
  const f = new Take(s),
    u = s.u;
  f.arcade(-5);
  s.night(attack ? 0.44 + 0.41 * ease(u, 0.28, 0.71) : 0.28);
  for (const d of sides) {
    const x = d * 4.148;
    s.put('building:aurelia:power', x, 0, -1.721, d * 7, 1.12);
    const dark = attack && u > 0.524 && d === 1;
    s.box(x, 0.319, 0.322, 4.218, 0.055, 0.094, dark ? ink : frost, dark ? 0 : 0.987);
    if (attack) {
      const rx = 10.78 * u - 4.917 + 1.176 * d;
      s.put('campaign_bike_blue_0', rx, 0.04, 2.112 + 0.689 * d, 90, 0.83, 0, 5 * d);
      s.fx('trail', rx - 0.835, 0.319, 2.169 + 0.72 * d, 0.066, 0.693, -1.819, 0, 0);
      round(s, [rx, 0.971, 2.08], [3.971, 0.779, 0.114], 0.48 + 0.131 * d, 0.873);
    } else {
      s.put('unit:aurelia:tank', x * 0.681, 0, -0.183 + 4.364 * u, -d * 14, 1.991);
      link(s, [x, 1.54, 0], [x * 0.681, 0.581, -0.181 + 4.36 * u], 0.061, frost, 0.872);
      s.fx('shield', x * 0.681, 0.521, -0.183 + 4.364 * u, 2.479, 0.711);
    }
  }
  s.aim(
    attack ? -2.71 + 5.971 * u : 0,
    1.531,
    0.522,
    attack ? 8.312 + 2.473 * u : 14.568 - 3.301 * u,
    attack ? -38 + 16 * u : 21 - 11 * u,
    attack ? 14 : 31
  );
}

function pool(s: StoryStage, dry: boolean) {
  const f = new Take(s),
    u = s.u;
  f.arcade(-4);
  const level = dry ? 0.015 : 0.81 - 0.777 * ease(u, 0.21, 0.911);
  if (!dry) s.water(0, level, 0, 6.297, 8.536);
  else s.box(0, 0.016, 0, 6.297, 0.026, 8.536, [0.219, 0.319, 0.441]);
  for (const d of sides) {
    s.put('dwDeck', d * 7.094, 0.816, 0, 0, 1.064);
    s.put('campaign_lamp_service_lit', d * 3.432, 0.857, -1.681);
  }
  for (let i = -4; i <= 4; i++) s.box(i * 0.581, 0.039, 0, 0.055, 0.031, 6.617, steel);
  if (dry) {
    f.actor('june', -0.893, 0.043, 0.523, 28, { nod: 18 + 11 * u, look: 26 - 18 * u, right: [0.424, 0.142, 0.358] });
    f.put('mask', 0.391, 0.206, 0.824, 39, 0.907, -78, 16);
    s.aim(-0.36, 0.697, 0.529, 5.871 - 2.662 * u, -26 + 19 * u, 19 + 11 * u);
  } else {
    f.actor('orris', 3.21, 0.836, 0.317, -39, { look: -14 * u, nod: 23, right: [0.457, 1.151, 0.461] });
    s.fx('ripple', 0.149, level + 0.033, 0.058, 1.03 + 2.18 * u, 0.717);
    s.aim(1.349, 1.132, 0.062, 9.853 - 1.414 * u, -16 + 11 * u, 19 + 18 * u);
  }
}

function parasite(s: StoryStage, removed: boolean) {
  harbor(s, 0.43);
  const u = s.u;
  if (!removed) {
    landing(s, 0, 0, -1, 0.711);
    for (let i = 0; i < 7; i++) {
      const dx = Math.sin(i * 1.348) * 0.876;
      s.put('ccFilm_brood', dx, 1.422 + i * 0.741 + u * 1.52, 0.343, -11, 1.041, -81, 11 * dx);
    }
    s.aim(0, 2.483 + 2.171 * u, 0.196, 8.22 - 1.38 * u, 12 + 21 * u, 6);
  } else {
    s.put('dwShoe', 0, 3.063, 0.174, -24, 0.931, 95, 3);
    for (const d of sides) {
      link(s, [d * 2.331, 9.731, -1.961], [d * 1.363, 3.38, -1.28], 0.127, steel);
      link(s, [d * 6.211, 3.681, 4], [0, 3.681, 1.136], 0.039, fire, 1.09);
    }
    s.fx('sparks', 0.013, 3.216, 1.307, 0.572, 0.57);
    s.aim(0, 3.411, 0, 10.053 - 4.196 * u, 28 - 32 * u, 8);
  }
}

function battery(s: StoryStage, shoot: boolean) {
  const u = s.u;
  const x = shoot ? -0.767 : -6.816 + 10.277 * u;
  s.night(0.41);
  for (const i of [-2, -1, 0, 1, 2]) s.put('nineRails', i * 10, 0, -0.817);
  for (const d of sides) {
    s.put('campaign_tower_aurelia_block', d * 9.478, 0, -11.46, -13 * d);
    s.put('building:aurelia:power', d * 5.03, 0, -5.47, -11 * d);
    const gone = shoot || x > 5.03 * d;
    for (let j = 0; j < 9; j++)
      s.box(d * 4.21 + 0.356 * j, 0.092, 1.827, 0.137, 0.145, 0.316, gone ? ink : frost, gone ? 0 : 0.78);
    if (!shoot && !gone) link(s, [d * 5.03, 1.971, -4.048], [x, 0.593, -0.84], 0.057, frost, 0.864);
  }
  s.put('unit:aurelia:railgun', x, 0.173, -0.817, shoot ? 122 + 11 * u : 90, 2.06);
  if (shoot) {
    s.put('unit:ironbloom:tank', 5.233, 0, -5.011, -63, 1.912);
    round(s, [x + 2.393, 1.956, -2.353], [5.23, 0.936, -5.011], 0.53, 1.39);
  } else s.put('campaign_bike_blue_0', x - 3.884, 0.057, 2.228, 90, 0.86);
  s.aim(
    shoot ? 1.112 : x * 0.74,
    1.183,
    shoot ? -2.177 : 0,
    shoot ? 12.983 - 1.694 * u : 8.871 + 3.19 * u,
    shoot ? -32 + 6 * u : 24 + 4 * u,
    shoot ? 24 : 11
  );
}

function spire(s: StoryStage, beam: boolean) {
  const f = new Take(s),
    u = s.u;
  f.arcade(-11);
  for (const d of sides) s.put('campaign_tower_aurelia_tower', 13 * d, 0, -13, -d * 22, 1.214);
  s.put('building:aurelia:wonder', 0, 0, -2.191, 8, 1);
  s.put('building:aurelia:radar', -8.16, 0, 1.427, -17, 1.784);
  if (beam) {
    const x = -7.472 + 14.394 * ease(u, 0.163, 0.843);
    s.put('unit:ironbloom:siege', 5.85, 0, 6.317, -152, 2.241);
    for (let i = -3; i <= 3; i++) s.put('unit:ironbloom:tank', i * 1.461, 0.043, 7.478, -184, 1.146);
    link(s, [0, 10.811, -2.197], [x, 0.081, 7.367], 0.26, frost, 2.11);
    s.fx('explosion', x, 0.41, 7.33, 1.471, 0.83);
    s.fx('smoke', x - 1.874, 2.087, 7.261, 1.418, 0.666);
    s.aim(1.73, 4.373, 1.976, 21.972 + 3.53 * u, 42 - 16 * u, 26);
  } else {
    s.box(-8.16, 6.931, 1.427, 0.143, 11.432, 0.143, steel);
    s.fx('glow', -8.16, 12.632, 1.427, 0.881, 0.879);
    round(s, [-12.441, 14.944, 3.662], [-8.16, 12.333, 1.427], 0.398, 1.537);
    s.aim(-2.928, 5.717 + 2.229 * u, -1.196, 20.472 - 3.373 * u, -18 + 21 * u, 8 - 12 * u);
  }
}

function orbital(s: StoryStage, crew: boolean) {
  const u = s.u,
    h = 68;
  starfield(s, h);
  s.planet(2.46, h + 2.817, -14.671, 17 * u, 8.456, 13, 22);
  if (crew) {
    s.put('dwPod', 0, h, 0, 18 - 26 * u);
    s.aim(0, h + 1.401, 0, 6.867 - 3.752 * u, -34 + 27 * u, 27 + 16 * u);
  } else {
    s.put('auFilm_satellite', -0.571 + 1.091 * u, h + 1.471, 0.613, -27 + 16 * u, 1.37, 12, 31 - 26 * u);
    s.put('dwHull', -4.531 + 0.768 * u, h + 2.963, -7.851, 19, 0.284, -12);
    s.aim(0, h + 1.618, 0.082, 6.719 - 1.091 * u, -17 + 11 * u, 16);
  }
}

function couplers(s: StoryStage, shear = false) {
  harbor(s, 0.518);
  const u = s.u,
    fall = shear ? ease(u, 0.29, 0.763) : 0;
  const y = 5.689 - 2.823 * fall;
  s.put('dwHull', 0, y, 0, 0, 1, 3 * fall);
  for (const d of sides) {
    const x = (6.294 + 4.391 * fall) * d;
    s.put('unit:aurelia:dropship', x, 5.97 + u, -0.739, -d * (35 - 63 * fall), 2.167);
    link(s, [x, 6.36 + u, -0.739], [d * (3.97 + 4.191 * fall), 5.687 - 0.821 * fall, 0], 0.176, steel);
    if (shear) round(s, [d * 7.268, 7.742, 0.526], [d * 4.194, 5.689, 0], 0.314 + 0.047 * d, 0.773);
    if (fall > 0.474) s.fx('spray', d * 3.411, 1.286, 2.581, 2.11, fall, 2.49 * d, 2.92, 1.16);
  }
  s.aim(0, 5.211 - 1.352 * fall, 0, 24.678 + 4.493 * u, 23 - 29 * u, 22 + 14 * u);
}

export function fleetReport(s: StoryStage) {
  switch (s.art) {
    case 'witness-A':
      bridge(s, true, true);
      break;
    case 'reserve':
      couplers(s);
      break;
    case 'record-A':
      paperwork(s, true, true);
      break;
    case 'runway-A':
      bridge(s, false, true);
      break;
    case 'pier':
    case 'pier-lost':
      harbor(s, 0.724);
      s.put('dwDeck', 0, 1, 0, 0, 1.31);
      if (s.art === 'pier') s.put('unit:ironbloom:siege', 0, 1.061, 0, 37 - 26 * s.u, 2.074);
      else wreck(s, 0, 1.062, 0, 0.974, 19);
      s.aim(0, 2.184, 0, 9.811 - 2.659 * s.u, -29 + 21 * s.u, 16);
  }
}

export function fleetBattle(s: StoryStage, chapter: number, step: Step) {
  const f = new Take(s),
    u = s.u;
  const open = step === 'open',
    commit = step === 'commit',
    radio = step === 'radio';
  switch (chapter) {
    case 1:
      if (open || commit) dock(s, open);
      else paperwork(s, !radio);
      break;
    case 2:
      if (open || commit) collectors(s, open);
      else pool(s, !radio);
      break;
    case 3:
      if (open || commit) basin(s, commit);
      else if (radio) {
        bedrock(s);
        for (const d of sides) wreck(s, d * 2.841, 0, -1.43, 0.81, 19 * d);
        const z = -2.137 + u * 3.261;
        mantis(s, 0, 0.049, z, 6, 1.384, { walk: 1, limp: 0.57 });
        clutchRide(s, z);
        s.aim(0.072, 1.319, z, 6.917 - 1.311 * u, 52 - 36 * u, 26);
      } else parasite(s, false);
      break;
    case 4:
      if (open || commit) exchange(s, commit);
      else if (radio) {
        const lost = s.art.endsWith('-lathe');
        harbor(s, 0.651);
        s.put('dwDeck', 0, 1.13, 0);
        if (lost) wreck(s, -2.291, 1.154, -0.427, 0.58, 29);
        else s.put('dwConsole', -1.194, 1.161, 0, 17);
        actor(s, 'inspector', 0.036, 1.162, -0.073, 7, { nod: 11 - 18 * u, right: [0.482, 2.521, 0.597] });
        s.put('unit:rustborn:skimmer', -5.416 + 9.163 * u, 0.718, -5.517, 87, 3.123);
        s.aim(-0.276, 2.449, -0.073, 5.034 + 2.274 * u, 22 - 17 * u, 12);
      } else parasite(s, true);
      break;
    case 5:
      if (open || commit) battery(s, commit);
      else if (radio) {
        s.night(0.49);
        f.stageRoom();
        for (const x of [-1, 1]) for (let i = 0; i < 3; i++) f.put('chair', x * 0.972, 0, -1.377 * i, x * 9);
        f.actor('orris', 0.073, 0, -0.334, 7, { nod: 9, look: -16 + 21 * u });
        f.crowd(0, -3.392, 6);
        s.aim(0.048, 1.433, -1.271, 6.787 - 2.527 * u, 7 - 11 * u, 12);
      } else {
        bedrock(s);
        for (let i = -1; i <= 1; i++) s.put('unit:rustborn:siege', i * 3.227, 0, -1.427, -11 * i, 1.94);
        round(s, [0.316, 1.752, -0.643], [-0.29, 0.481, 5.22], 0.57, 0.768);
        s.aim(0, 1.528, -0.673, 11.471 - 3.127 * u, 22 - 13 * u, 7);
      }
      break;
    case 6:
      if (open) catchBooster(s, false);
      else if (commit) bridge(s, true);
      else if (radio && s.art.endsWith('-shelf')) {
        bedrock(s);
        s.put('dwSpentBooster', -0.41, 2.792 - 4.376 * ease(u, 0.169, 0.557), -0.744, 24, 0.947, -23 * u, -51 * u);
        for (const d of sides) round(s, [d * 6.473, 5.713, 1.719], [d * 0.612, 0.45, 0], 0.53 + 0.086 * d, 1.34);
        s.aim(0, 1.485, 0, 8.543 + 2.899 * u, -27 + 33 * u, 18);
      } else if (radio) catchBooster(s, true);
      else orbital(s, false);
      break;
    case 7:
      if (open || commit) spire(s, commit);
      else if (radio) orbital(s, true);
      else {
        f.desktop(true);
        f.put('chair', 0.379, 0, -1.834, 33);
        for (const d of sides) {
          f.put('phone', d * 0.373, 1.142 + 0.073 * Math.abs(Math.sin(s.time * 8 + d)), 0, 11, 1, 88, 0);
          s.fx('glow', 0.381 * d, 1.176, 0.018, 0.14, 0.6);
        }
        s.aim(0, 1.294, -0.241, 4.51 - 2.146 * u, 11 - 19 * u, 32 - 13 * u);
      }
      break;
    case 8:
      if (open) {
        harbor(s, 0.477);
        s.put('dwDeck', 0, 1.017, 0, 0, 1.581);
        roadVehicle(s, 'tow', -4.253 - u, 1.133, 1.338, 180, 0.626);
        s.put('dwMagnet', -0.739 - u, 1.124, 1.338);
        s.put('unit:glassbone:scout', 3.477, 1.138, 1.329, -91, 1.831);
        s.put('unit:aurelia:dropship', 0, 6.767 - 4.211 * u, -0.991, 13, 2.55);
        s.fx('dust', 0, 1.234, -0.846, 2.421, u);
        s.aim(0, 2.681, 0.117, 13.547 - 2.393 * u, -21 + 38 * u, 18);
      } else if (commit) {
        f.desktop(true);
        f.actor('june', -0.671, 0.522, -1.019, 19, { nod: 17 - 26 * u, right: [0.333, 0.61, 0.672] });
        s.put('bcFilm_recorder', 0.293, 1.042, 0, -18, 0.487);
        s.aim(-0.224, 1.399, -0.32, 3.411 - 0.719 * u, -11 - 13 * u, 11);
      } else if (radio) paperwork(s, true, true);
      else couplers(s);
      break;
    case 9:
      if (open) {
        f.arcade(-4);
        loadCore(s);
        f.actor('orris', 1.61, 0, 0.911, -44, { nod: 11, look: 31 * u });
        s.aim(0.531, 1.239, 0.329, 7.347 - 2.946 * u, 19 - 28 * u, 16);
      } else if (commit) {
        f.stageRoom(true);
        f.actor('director', 1.094, 0, -0.731, -46, { nod: 7, look: 21 * u });
        f.actor('june', -0.588, 0.451, 0.143, 48, { nod: 13 - 21 * u, look: 14 * u, right: [0.271, 0.763, 0.477] });
        s.box(-0.588, 0.223, 0.143, 1.234, 0.46, 1.317, steel);
        s.aim(0.114, 1.439, -0.314, 4.553 - 1.216 * u, 17 - 23 * u, 9);
      } else bridge(s, false, true);
  }
}

function clutchRide(s: StoryStage, z: number) {
  for (const d of sides) s.put('ccFilm_brood', d * 0.297, 1.748, z - 0.372, 19 * d, 0.713, 0, -11 * d);
}

export function fleetEnd(s: StoryStage, take: string) {
  const f = new Take(s),
    u = s.u;
  switch (take) {
    case 'flag': {
      harbor(s, 0.817);
      landing(s, -1.638, 0.338, -3.138, 0.797, 1.027);
      s.put('dwDeck', 0, 1.184, 2.73);
      f.actor('orris', -0.13, 1.27, 2.113, 15, { look: -11 + 18 * u, nod: 12 - 19 * u });
      link(s, [1.161, 1.198, 1.939], [1.161, 6.396, 1.939], 0.053, steel);
      const y = 3.124 + 2.764 * ease(u, 0.163, 0.919);
      for (let i = 0; i < 13; i++) {
        const z = 1.939 + 0.171 * Math.sin(i * 0.581 + s.t * 3);
        s.box(1.25 + 0.161 * i, y, z, 0.169, 1.065, 0.052, i === 2 || i === 3 || i === 7 ? yellow : frost, 0.228);
      }
      s.aim(0.473, 2.918 + 1.387 * u, 1.71, 6.847 + 4.294 * u, -26 + 19 * u, 6 - 13 * u);
      break;
    }
    case 'water': {
      f.arcade(-6);
      f.water(0.731);
      const h = 0.537 + 0.827 * ease(u, 0.161, 0.856);
      f.actor('soma', 0, 0, 0, 12, {
        nod: 17 + 11 * u,
        look: 18,
        right: [0.38, h, 0.604],
        rightGrip: (p) => {
          s.put('viridian', p[0], p[1] + 0.016, p[2] + 0.141, 16, 0.051 + 0.117 * u);
          s.fx('glow', p[0], p[1] + 0.121, p[2], 0.122, 0.811);
        },
      });
      s.fx('ripple', 0.481, 0.762, 0.724, 0.687 + u, 0.673);
      s.aim(0.317, 1.029 + 0.44 * u, 0.35, 3.813 - 1.749 * u, -23 + 16 * u, 19 - 8 * u);
      break;
    }
    case 'shear':
      couplers(s, true);
      break;
    case 'tables': {
      harbor(s, 0.373);
      s.put('dwDeck', 0, 0.551, 0.413);
      s.put('auFilm_desk', 0, 1.631, 0, 0, 0.927, 180);
      s.put('bcFilm_dispatchBody', 0, 1.933, 0, 0, 1.213, 0, -90);
      s.put('bcFilm_dispatchHead', -0.249, 1.912, 0, -11, 1.027, 0, -90);
      for (const d of sides)
        actor(s, 'porter', d * 1.963, 0.572, 0, -d * 87, {
          crouch: 0.61,
          left: [1.479 * d, 1.634, 0.32],
          right: [1.479 * d, 1.634, -0.341],
        });
      s.put('unit:aurelia:dropship', 3.894 - u, 3.112 + 1.329 * u, -6.177, 11, 1.837);
      s.aim(0, 1.847, 0, 7.321 - 1.391 * u, 29 - 41 * u, 16);
    }
  }
}
