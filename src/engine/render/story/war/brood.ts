import { actor } from '../broadcast.js';
import { gallery, mantis, mother, tik, wetCave } from '../chitin.js';
import type { StoryStage } from '../stage.js';
import { basin, delta, jaws } from './crossfire.js';
import {
  bedrock,
  breach,
  ease,
  fire,
  frost,
  green,
  link,
  loadCore,
  pack,
  round,
  sides,
  starfield,
  steel,
  yellow,
  type Step,
} from './staging.js';

function clutch(s: StoryStage, x: number, y: number, z: number, k: number, awake = false) {
  for (let i = -3; i <= 3; i++) {
    const rise = awake ? ease(s.u, 0.12 + 0.097 * i, 0.66 + 0.063 * i) : 0;
    const at = x + i * 0.837 * k,
      depth = z + Math.sin(i * 2.35) * 0.76 * k;
    if (rise < 0.86)
      s.put(
        'ccFilm_egg',
        at,
        y + (0.419 - 0.38 * rise) * k,
        depth,
        10 * i,
        (0.72 - 0.56 * rise) * k,
        0,
        14 * i + 33 * rise
      );
    if (rise > 0.17)
      s.put(
        'ccFilm_brood',
        at,
        y + 0.116 * rise * k,
        depth + 1.23 * rise * k,
        6 * i,
        0.775 * rise * k,
        6 * Math.cos(12 * s.time + i),
        5 * i
      );
  }
}

function matriarch(s: StoryStage, high = false) {
  bedrock(s);
  const u = s.u;
  s.box(0, 5, -14.331, 62, 26, 1, [0.049, 0.061, 0.077]);
  for (let i = -3; i <= 3; i++) s.put('basaltPillows', i * 5.29, 4.021, -12.091, 23 * i, 6.692, 0, 7 * i);
  const up = (high ? 0.74 : 0.15) + 0.214 * ease(u, 0, 0.87);
  const height = 1.43 + up * 5.69;
  mother(s, 0, 0, -1.56, -11, 1, up, 0.73 + 0.27 * Math.sin(3.124 * u), 0.43);
  if (!high) clutch(s, 0, 0, 0.683, 0.835, true);
  else {
    tik(s, -1.387, 0, 2.366, 146, 0.952, { look: 24 - 33 * u, nod: -1, reach: 0.54 * u });
    s.fx('spores', 0, 3.17, 0.61, 1.742, 0.653, 0.763, 0.694, 0.122);
  }
  s.aim(
    -0.16,
    high ? 3.351 + 1.736 * u : height - 0.354,
    -0.63,
    high ? 12.169 - 3.711 * u : 8.253 - 3.713 * u,
    high ? 26 - 11 * u : -16 + 14 * u,
    high ? -11 + 4 * u : 9 - 9 * u
  );
}

function taste(s: StoryStage, bait = false) {
  wetCave(s);
  const u = s.u;
  tik(s, -0.42, 0, 0.167, 22, 1.136, {
    look: 37 * ease(u, 0.38, 0.71) - 21,
    nod: bait ? 0.721 - 0.387 * u : -0.2,
    reach: ease(u, 0.24, 0.73),
    bite: 0.71,
  });
  if (bait) s.put('ccFilm_vessel', 0.616, 0.049, 0.924, -23, 0.613);
  else {
    s.put('bcFilm_dispatchHead', 0.389, 0.274, 1.182, -46, 1.19, 11, 37);
    s.fx('spores', 0.374, 0.577, 1.35, 0.54, 0.869, -0.121, 0.277, 0.082);
  }
  s.aim(0, 0.931, 0.589, 4.373 - 1.501 * u, -41 + 14 * u, 18 - 10 * u, 40);
}

function bore(s: StoryStage, twin = false) {
  bedrock(s);
  const u = s.u;
  const depth = 2.532 - 3.041 * ease(u, 0.12, 0.71);
  breach(s, 0, 0, 0.593, 1.11);
  for (const d of twin ? sides : [0]) {
    s.put('dwBore', d * 1.639, depth, -0.58, (d + 1) * 111 + s.t * 137, 1, 0, -d * 9);
    if (depth < 0.852) {
      s.fx('sparks', d * 1.639, 0.318, 0, 1.844, 0.847);
      s.fx('dust', d * 1.639, 0.273, 0, 1.527, 0.572, d * 0.41, 1.41, 0);
    }
  }
  if (!twin) tik(s, 1.633, 0, 1.782, -97, 1.067, { look: 11, nod: -0.35, reach: 0.267 });
  s.aim(
    twin ? 0 : 0.55,
    1.483 + depth * 0.201,
    -0.372,
    twin ? 13.372 - 3.157 * u : 8.433 - 2.689 * u,
    twin ? 23 - 28 * u : 28 + 7 * u,
    twin ? 23 : 5 + 17 * u
  );
}

// Same microphone, cage and hard light in C1 and C8. The foreman doesn't
// survive the first descent. The call later comes from under his helmet.
function lift(s: StoryStage, copy: boolean, open = false) {
  gallery(s);
  const u = s.u,
    slide = open ? 0.161 + 1.877 * ease(u, 0.09, 0.731) : 1.415;
  for (const d of sides) {
    const x = (1.36 + slide) * d;
    s.put('ibFilm_door', x, -0.051, 0.397, 0, 0.736);
    s.box(d * 2.031, 2.398, -1.927, 0.177, 4.79, 0.158, steel);
    s.box(d * 1.391, 2.745, -1.635, 0.134, 0.163, 2.258, open ? fire : frost, 0.95);
  }
  s.put('dwDeck', 0, 0.144, -0.8, 0, 0.516);
  const x = copy ? 0.053 : 0;
  const y = copy ? 0.037 : 0.144;
  if (copy) {
    tik(s, x, y, -0.659, 3, 1.368, {
      reach: 0.497,
      look: 11 - 20 * u,
      nod: 0.167 + Math.sin(8 * s.time) * 0.1,
      bite: 0.64,
    });
    s.put('ccFilm_hood', -0.162, 1.593, -0.246, 11, 1.3, 0, -12);
  } else
    actor(s, 'dispatch', 0, y, -0.327, 0, {
      nod: 12 - 19 * ease(u),
      right: [0.41, 1.321, 0.142],
      left: [-0.539, 1.133, 0.281],
    });
  s.put('bcFilm_mic', 0.34, 1.309, 0.207, 12, 0.89);
  link(s, [0.34, 0.151, 0.207], [0.34, 1.339, 0.207], 0.044, steel);
  s.fx('glow', 0, 2.523, -1.184, 0.644, 0.73);
  if (open) {
    for (const d of sides)
      mantis(s, d * 0.896, 0.141, -1.371 + 3.632 * ease(u, 0.281, 0.999), 0, 0.77, { walk: 1, reach: u });
    s.aim(0, 1.36, 0.142, 6.317 + 2.861 * u, 7 - 18 * u, 11);
  } else if (s.art === 'open-C8') s.aim(0.197, 1.529, 0, 5.631 - 2.42 * u, 24 - 21 * u, 11);
  else s.aim(0.113, copy ? 1.306 : 1.539, 0, 3.353 - 1.014 * u, copy ? -13 + 9 * u : 13 - 10 * u, 5, 39);
}

function intake(s: StoryStage, loaded: boolean) {
  bedrock(s);
  const u = s.u;
  const x = loaded ? -3.514 + 6.212 * u : -5.26 + 8.394 * u;
  s.put('building:aurelia:extractor', 5.54, 0, -4.121, -26, 1.402);
  s.put('unit:aurelia:harvester', x, 0, 0, 90, 2.438);
  if (loaded) clutch(s, x, 1.147, -0.164, 0.514);
  for (let i = -3; i <= 3; i++) {
    s.put('viridian', i * 1.235, 0.036, -1.991, 71 * i, 1.08);
    if (i * 1.235 > x) link(s, [x + 1.07, 0.914, 0], [i * 1.235, 0.621, -1.991], 0.051, green, 0.61);
  }
  if (loaded) tik(s, -1.843, 0, 1.98, 93, 0.806, { look: 34 - 81 * u, nod: -0.46 });
  s.aim(
    loaded ? x : x * 0.37,
    1.522,
    0,
    loaded ? 6.786 - 1.264 * u : 12.689 - 2.137 * u,
    -25 + 11 * u,
    loaded ? 26 : 18
  );
}

function pumps(s: StoryStage, cut: boolean, close = false) {
  bedrock(s);
  const u = s.u;
  for (const d of sides) {
    const x = d * 3.321;
    const cold = d === -1;
    const col = cold ? frost : fire;
    s.put('storageTankCluster', x, 0, -1.397, -d * 17, 1.894);
    s.box(x, 1.297, 0.691, 3.048, 0.213, 0.181, col, 0.687);
    for (let i = 0; i < 3; i++) {
      const y = 0.47 + i * 0.392;
      link(s, [d * 0.119, y, 1.129], [x + d * 0.381, y, -0.571], 0.273, steel);
      link(s, [d * 0.119, y + 0.142, 1.129], [x + d * 0.381, y + 0.142, -0.571], 0.059, col, 0.8);
    }
    const broken = cut && cold && u > 0.27;
    s.fx(cold ? 'snow' : 'fire', x, 1.762, 0.063, broken ? 2.177 : 1.062, 0.744);
    if (broken) s.fx('steam', x, 1.27, 0.443, 1.328, 0.877, 1.441, 2.51, 1.963);
  }
  if (close) tik(s, -1.594, 0.231, 1.495, -48, 1.158, { look: 31 * u, reach: ease(u), bite: 1 });
  if (cut) pack(s, -0.48, 0, 2.066, u, 0.667);
  else mantis(s, 0, 0, 2.05, -166, 1.476, { reach: u, look: 16 - 21 * u });
  s.aim(
    close ? -1.933 : 0,
    close ? 1.118 : 1.379,
    close ? 0.81 : 0,
    close ? 5.972 - 1.316 * u : 12.411 - 1.667 * u,
    close ? 27 : 18 - 31 * u,
    close ? 14 : 27
  );
}

function fan(s: StoryStage, reverse = false) {
  gallery(s);
  const u = s.u;
  const spin = reverse ? 548 * u * (1 - u) : 431 * u;
  s.put('campaign_site_ventFan', 0, 1.861, -1.893, 0, 0.78, 90);
  for (let j = 0; j < 8; j++) {
    const phase = spin + j * 45,
      theta = (phase * Math.PI) / 180;
    s.box(
      1.133 * Math.cos(theta),
      1.885 + 1.133 * Math.sin(theta),
      -0.343,
      1.771,
      0.163,
      0.076,
      j % 2 ? steel : yellow,
      0.16,
      0,
      0,
      phase
    );
  }
  if (reverse) {
    for (let j = 0; j < 4; j++) {
      const progress = ease(u, 0.14 * j, 0.68 + 0.08 * j);
      mantis(s, j - 1.5, 0.32, -1 + progress * 4, 3 * j, 0.744, { walk: 1, reach: progress });
    }
  } else {
    for (let i = -2; i <= 2; i++)
      s.put(
        'ccFilm_brood',
        i * 0.611,
        1.111 + u * 0.821,
        2.98 - 3.64 * u + i * 0.296,
        -13 * i,
        0.679,
        146 * u,
        126 * i * u
      );
  }
  s.fx('mist', 0, 1.663, 0.641, 1.421, 0.684, 0, 0.461, reverse ? 3.15 : -4.647);
  s.aim(0, 1.562, 0, reverse ? 6.372 + 2.427 * u : 9.387 - 3.251 * u, reverse ? -23 + 14 * u : 33 - 11 * u, 13);
}

function armor(s: StoryStage, salvage: boolean) {
  bedrock(s);
  const u = s.u;
  s.put('unit:ironbloom:siege', 0, 0.04, -1.471, -23 + 47 * u, 3.199);
  for (const d of sides) {
    const x = 4.715 * d;
    if (salvage) {
      s.put('unit:rustborn:towrig', x + d * u * 1.486, 0.041, 0, 80 * d, 1.719);
      link(s, [1.52 * d, 1.453, -1.411], [x + d * u * 1.486, 0.821, 0], 0.071, yellow);
      s.fx('sparks', 1.66 * d, 1.384, -0.649, 0.816, 0.851);
    }
    for (let j = 0; j < 3; j++)
      mantis(s, (1.651 * ease(u) + j * 0.792) * d, 0, 1.352 + j * 0.761, 164 * d, 0.893, { walk: 1, reach: 0.551 });
  }
  if (!salvage) round(s, [0, 3.114, -0.896], [0.1, 0.257, 3.217], 0.53, 1.218);
  s.aim(
    0,
    1.629,
    0.228,
    salvage ? 14.397 + 2.788 * u : 11.063 - 2.931 * u,
    salvage ? -23 + 14 * u : 18 - 26 * u,
    salvage ? 29 : 12 + 12 * u
  );
}

function collar(s: StoryStage, orbit = false) {
  const u = s.u;
  s.night(0.992);
  if (orbit) {
    const h = 68;
    starfield(s, h);
    s.planet(-2.716, h + 4.951, -14, 12 * u, 7.61, 16, -26);
    for (let i = 0; i < 3; i++) {
      const x = -6.326 + 6.417 * i - 0.571 * u;
      const z = 1.071 - 3.19 * i + u * 1.77;
      const t = ease(u, 0.061 + 0.193 * i, 0.331 + 0.214 * i);
      s.put('dwHull', x, h + 4.618 + 0.784 * i, z, -25 + i * 13, 0.542, 0.71, 12 * t);
      s.put('viridian', x + 1.411, h + 5.745 + 0.784 * i, z, 15, 0.016 + 1.324 * t);
      s.fx('spores', x + 2, h + 6.369 + 0.784 * i, z, 0.86 * t, 0.748, 1, 0, 0);
      if (t > 0 && t < 1) s.fx('explosion', x + 1.412, h + 6.093 + 0.784 * i, z, 1.21 * t, 1 - t);
    }
    s.aim(-2.217 + 4.41 * u, h + 5.891, -2.262, 18.316 + 2.182 * u, 8 - 15 * u, 4, 44);
  } else {
    gallery(s);
    for (const d of sides) {
      s.put('ibFilm_door', (2.704 - 1.239 * ease(u, 0.181, 0.641)) * d, 0, -1.141, 0, 0.783);
      s.box(d * 1.996, 2.238, -0.832, 0.058, 3.888, 0.083, fire, 0.718);
    }
    mantis(s, 0, 0, 0.187, -17, 1.497, { reach: ease(u), look: -23 + 41 * u, bite: 1 });
    clutch(s, 0, 0, 1.672, 0.731, true);
    s.aim(0, 1.237, -0.449, 7.422 - 2.067 * u, 21 - 16 * u, 11);
  }
}

export function broodReport(s: StoryStage) {
  switch (s.art) {
    case 'witness-C':
      bedrock(s);
      for (const d of sides) {
        s.put('dwDeck', d * (4.061 + ease(s.u)), 4.099, 0, 0, 1, 0, -d * 8 * s.u);
        s.fx('dust', d * 1.317, 3.371, 0, 1.491, 0.78);
      }
      tik(s, 0, 0, 0, 9, 1.182, { look: -21 + 34 * s.u, nod: -0.68, reach: s.u });
      s.aim(0, 1.861, 0, 7.733 - 2.914 * s.u, 14, -17);
      break;
    case 'doors':
      matriarch(s);
      break;
    case 'titan':
      jaws(s, true);
      break;
    case 'jaws':
      jaws(s, false);
      break;
    case 'record-C':
      taste(s);
      break;
    case 'runway-C':
      matriarch(s, true);
      break;
  }
}

export function broodBattle(s: StoryStage, chapter: number, step: Step) {
  const approach = step === 'open' || step === 'commit';
  const u = s.u,
    open = step === 'open',
    commit = step === 'commit',
    radio = step === 'radio';
  switch (chapter) {
    case 1:
      if (open) matriarch(s, true);
      else if (commit) bore(s);
      else if (radio) lift(s, false);
      else taste(s);
      break;
    case 2:
      if (approach) intake(s, commit);
      else if (radio) taste(s, true);
      else matriarch(s);
      break;
    case 3:
      if (approach) basin(s, commit);
      else if (radio) {
        s.night(0.483);
        s.put('unit:aurelia:gunship', -0.76, 2.55, -2.61 + 4.21 * u, 19, 2.382);
        breach(s, 0, 0.28, ease(u), 1.264);
        for (let j = 0; j < 4; j++) mantis(s, 0.21 + 2.882 * u, 0, -j * 0.9, 85, 0.674, { walk: 1 });
        s.aim(-0.24, 1.147, 0, 11.627 - 1.619 * u, 13 - 24 * u, 52);
      } else {
        wetCave(s);
        pack(s, 0, 0.041, 0.274, u, 0.981);
        s.aim(0, 0.811, 0.78, 7.647 - 1.185 * u, -18 + 11 * u, 11);
      }
      break;
    case 4:
      if (approach) fan(s, commit);
      else if (radio) {
        gallery(s);
        s.put('gbFilm_monitors', 0, 0, -2.413);
        mantis(s, 0, 0.247, -1.361, 171, 1.284, { reach: u, bite: 1 });
        s.fx('sparks', 0.581, 1.297, -1.751, 0.71, 0.852);
        s.aim(0, 1.348, -1.297, 5.744 - 1.689 * u, -47 + 16 * u, 17);
      } else {
        bedrock(s);
        clutch(s, 0, 0.071, 1.148, 1.106);
        s.put('unit:ironbloom:siege', -0.493, 0.047, -2.317 + u * 1.617, 11, 3.483);
        s.aim(0, 0.914, 0.662, 6.817 - 1.157 * u, 5 + 16 * u, 4);
      }
      break;
    case 5:
      if (approach) armor(s, commit);
      else if (radio) {
        wetCave(s);
        mantis(s, 0, 0.047, 0, 16, 1.427, { reach: u, bite: 0.718 });
        s.fx('shield', 0, 0.89, 0, 1.71, 0.86);
        round(s, [4.11, 5.88, -3.19], [1.041, 1.946, -0.277], 0.46, 0.486);
        s.aim(0, 1, 0, 6.211 - 1.568 * u, 31 - 22 * u, 11);
      } else {
        s.water(0, 0.184, 0, 34, 23);
        clutch(s, 0, 0.144, 0, 1.142, true);
        s.aim(0, 0.651, 0, 6.194 + 1.75 * u, 13 + 15 * u, 19);
      }
      break;
    case 6:
      if (approach) delta(s, open, commit);
      else if (radio) {
        s.water(0, 0.614, 0, 39, 24);
        s.put('dwDeck', 0, 1.626, 0, 0, 1.222, 4 * u, -5 * u);
        for (const d of sides)
          for (let i = -2; i <= 2; i++)
            mantis(s, i * 1.571, 0.438, d * 3.021, d === 1 ? 166 : 8, 0.967, { walk: 1, reach: u });
        s.aim(0, 1.307, 1.26, 9.059 - 1.727 * u, 27 - 11 * u, 7);
      } else pumps(s, false, true);
      break;
    case 7:
      if (open || commit || radio) pumps(s, !open, radio);
      else bore(s, true);
      break;
    case 8:
      if (open || commit || radio) lift(s, !open, radio);
      else {
        bedrock(s);
        tik(s, 0.373, 0, 0, 15, 1.156, { nod: -0.53, reach: u });
        s.put('dwHull', -1.314 + u * 2.619, 8.927, -1.631, 23, 1.281);
        s.aim(0, 3.168, 0, 13.8 - 3.377 * u, 18 - 31 * u, -13);
      }
      break;
    case 9:
      if (open) {
        bedrock(s);
        loadCore(s);
        for (const d of sides) mantis(s, d * 2.136, 0.029, 0.918, -d * 79, 1.217, { reach: u });
        s.aim(0, 1.231, 0, 10.198 - 3.221 * u, 19 - 17 * u, 23);
      } else if (commit) collar(s);
      else matriarch(s, true);
  }
}

export function broodEnd(s: StoryStage, take: string) {
  if (take === 'seal' || take === 'orbit') return collar(s, take === 'orbit');
  const u = s.u;
  s.night(0.693);
  const close = take === 'streets';
  const towns = [
    'campaign_tower_ironbloom_tower',
    'campaign_tower_glassbone_block',
    'campaign_tower_aurelia_block',
    'campaign_tower_ironbloom_block',
  ];
  for (let i = 0; i < 4; i++) {
    const x = i * 4.771 - 7.158;
    const fall = close ? 1 : ease(u, i * 0.146, 0.421 + i * 0.143);
    s.put(towns[i], x, -3.973 * fall, -2.147, -7 * i, 0.631, 6 * fall, (i % 2 ? 1 : -1) * 17 * fall);
    s.put('dwDeck', x, 0.379 - 0.633 * fall, -2.147, 0, 0.579, 0, 11 * fall);
    s.put('viridian', x, -1.36 + fall * 1.573, -0.318, 53 * i, 1.647 * fall + 0.146);
    if (!close) s.fx('dust', x, 0.841, -0.931, 1.76, Math.sin(fall * Math.PI));
  }
  if (close) {
    tik(s, 0, 0, 1.247, 21, 1.129, { reach: ease(u), look: -21 + 25 * u });
    s.put('dwDeck', 1.14, 0.471 + 1.14 * ease(u), 1.421, 22, 0.216, 9, 21 * u);
    s.aim(0.415, 1.487, 1.061, 6.746 - 2.289 * u, 18 - 15 * u, 11);
  } else s.aim(-2.79 + 4.766 * u, 2.219, -1.344, 21.197 - 2.091 * u, 18 - 39 * u, 17 + 14 * u);
}
