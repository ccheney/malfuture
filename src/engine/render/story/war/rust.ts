import { actor } from '../broadcast.js';
import { mantis } from '../chitin.js';
import { roadVehicle, workshop } from '../rustborn.js';
import type { StoryStage } from '../stage.js';
import { catchBooster, exchange, shear, skimmers } from './crossfire.js';
import {
  breach,
  ease,
  frost,
  harbor,
  ink,
  link,
  loadCore,
  round,
  sides,
  steel,
  wreck,
  yellow,
  type Step,
} from './staging.js';

function chart(s: StoryStage, stamp = false) {
  const w = workshop(s),
    u = s.u;
  w.counter();
  w.put('chart', 0, 1.048, 0, -7, 0.782);
  const x = -0.457 + 0.79 * ease(u, 0.093, 0.788);
  w.put('pen', x, 1.174, -0.049, 43, 1.286, 0, 18);
  if (stamp) w.put('slip', 0.417, 1.183, 0.042, -14, 1.087, -87);
  w.actor('coil', 0.077, 0, -1.061, 4, {
    left: [-0.524, 1.178, -0.318],
    right: [x + 0.114, 1.223, -0.179],
    nod: 23 - 11 * u,
    turn: 16 * u - 9,
  });
  s.aim(
    stamp ? 0.212 : x * 0.31,
    1.199,
    0,
    stamp ? 2.37 - 0.851 * u : 4.491 - 2.113 * u,
    18 - 7 * u,
    stamp ? 54 + 17 * u : 21 + 17 * u
  );
}

function bargain(s: StoryStage, pan = false) {
  const w = workshop(s),
    u = s.u;
  w.counter();
  const grip = ease(u, 0.152, 0.622);
  w.actor('coil', -0.211, 0, -0.946, 8, {
    turn: -17 + 21 * grip,
    nod: 11 - 19 * grip,
    right: pan ? [0.451, 1.13 + 0.477 * grip, -0.079] : [0.398, 1.319, 0.174],
    left: [-0.566, 1.169, -0.054],
  });
  if (pan) {
    w.put('pan', 0.041, 1.077 + 0.474 * grip, -0.073, 7, 0.843, 13 * grip, 3 * grip);
    w.put('plate', -0.811, 1.042, 0.167, 7);
    w.put('cup', 0.749, 1.032, -0.164);
    s.fx('steam', -0.067, 1.233 + 0.426 * grip, -0.069, 0.336, 0.53, 0.04, 0.418, 0.09);
  } else {
    w.put('radio', 0.394, 1.026, 0.137, -11);
    w.put('coin', -0.343, 1.057, 0.182, 12, 1.741);
    w.put('pliers', -0.944, 1.082, 0.153, 17);
  }
  s.aim(-0.023, 1.436, -0.313, 3.596 - 0.921 * u, pan ? 28 - 21 * u : -17 + 9 * u, 7);
}

function salvage(s: StoryStage, towed: boolean) {
  const w = workshop(s),
    u = s.u;
  w.highway(towed ? u * 2.382 : 0);
  const pull = ease(u, 0.217, 0.744);
  const x = towed ? 2.15 * pull : 0;
  const tail = -3.812 + x;
  roadVehicle(s, 'tow', 3.363 + x, 0.08, 0, 0, 0.767);
  s.put('unit:ironbloom:siege', tail, 0.031, 0.114, 88, 1.885, 0, towed ? 4 : 11);
  const hook = towed ? tail + 1.984 : 0.866 - 2.749 * pull;
  const y = towed ? 1.045 : 0.507 + 1.966 * Math.sin(Math.PI * pull) + 0.638 * pull;
  w.put('hook', hook, y, 0.322, 0, 1.537, 0, -37 - 51 * pull);
  const sag = towed ? 0.142 : 0.674 - 0.484 * pull;
  const mid = (hook + 1.264 + x) * 0.5;
  link(s, [hook, y, 0.294], [mid, y * 0.5 + 0.561 - sag, 0.294], 0.083, steel);
  link(s, [mid, y * 0.5 + 0.561 - sag, 0.294], [1.264 + x, 1.072, 0.294], 0.083, steel);
  if (towed) {
    s.fx('sparks', tail - 1.14, 0.18, 0.71, 0.728, 0.767, -0.597, 0.389, 0);
    round(s, [-8.92, 2.417, -4.773], [5.68, 0.049, 1.482], 0.611, 1.046);
  } else {
    w.actor('coil', -0.272, 0, 1.243, -91, { turn: -27 + 72 * pull, right: -54 + 36 * pull });
  }
  s.aim(
    towed ? x : hook,
    1.171,
    0,
    towed ? 13.619 - 2.414 * u : 7.073 - 2.436 * pull,
    towed ? 41 - 16 * u : -19 + 26 * u,
    towed ? 11 : 22
  );
}

function galley(s: StoryStage, bus = false) {
  const w = workshop(s),
    u = s.u;
  w.highway();
  s.night(0.43);
  if (bus) {
    roadVehicle(s, 'school', 0.227, 0.314, -2.733, -8, 0.874, 16, -7);
    s.fx('smoke', 1.918, 1.313, -2.562, 1.184, 0.792);
    for (let i = -2; i <= 2; i++)
      w.put('serving', i * 0.684, 0.097, 1.537 + 0.521 * Math.sin(i * 1.23), i * 14, 1.279, 5, 9 * i);
    s.aim(0.213, 0.564, 1.362, 5.197 - 2.176 * u, 13 - 9 * u, 12);
  } else {
    w.sunday(-1.119, 0.061, -0.821, 0, 0.77);
    w.actor('coil', 1.807, 0, 0.239, -51, { turn: 23 - 39 * u, nod: -11, right: -22 - 28 * u });
    s.fx('steam', -1.641, 2.204, 0.303, 0.419, 0.583);
    s.aim(0.071, 1.729, 0.178, 8.366 - 2.919 * u, 9 + 17 * u, 8);
  }
}

function lostRoad(s: StoryStage, drown = false) {
  const w = workshop(s),
    u = s.u;
  if (drown) {
    harbor(s, 0.397 + u * 0.616);
    s.put('treeCluster', 0, -0.914, -0.781, 11, 1.481);
    link(s, [0.031, 0.496, -0.217], [-0.049, 1.915, 0.327], 0.163, [0.286, 0.171, 0.134]);
    link(s, [-0.049, 1.742, 0.219], [-0.827, 2.228, 0.53], 0.092, [0.152, 0.131, 0.114]);
    w.put('stove', -0.189, 2.039, 0.273, 17, 1.122, 34, -21);
    w.put('pan', -0.258, 2.277, 0.473, 19, 1.11, 32, -21);
    s.fx('smoke', -0.137, 2.318, 0.286, 0.672, 0.718);
    s.aim(0.041, 2.068, 0.021, 7.318 - 2.376 * u, 22 - 31 * u, 8);
  } else {
    w.highway();
    s.put('dwHull', 0.731, 2.971, -4.471, 88, 1.227, -2, 9);
    const dx = -5.316 + 6.771 * u;
    w.sunday(dx, 0.064, 1.674, 5 * u, 0.671);
    for (let j = -1; j <= 2; j++) wreck(s, 4.751 * j, 0.081, -0.956, 0.697, 31 * j);
    s.aim(-2.873 + 3.378 * u, 1.881, 0, 12.233 + 3.419 * u, -51 + 18 * u, 13);
  }
}

function hotWorks(s: StoryStage, cold = false) {
  const w = workshop(s),
    u = s.u;
  w.highway();
  w.put('garage', 0, 0, -3.221, -13, 0.871);
  w.sunday(1.817 + 2.241 * ease(u), 0.066, 1.429, u * 3.31, 0.771);
  breach(s, -2.819, 0, ease(u), 0.871);
  for (let i = 0; i < 4; i++) {
    const t = ease(u, 0.07 * i, 0.64 + 0.09 * i);
    mantis(s, -2.761 + (cold ? -2.143 : 2.736) * t, -1.017 + 1.121 * t, i * 1.341 - 1, cold ? -93 : 81, 0.873, {
      walk: 1,
    });
  }
  if (!cold) s.fx('fire', 0.437, 2.19, -1.427, 1.337, 0.767);
  s.aim(cold ? 0 : -1.329, 1.298, 0.158, cold ? 14.917 - 2.814 * u : 9.167 + 1.211 * u, cold ? 23 : -34 + 18 * u, 19);
}

function monster(s: StoryStage, ready = false) {
  const w = workshop(s),
    u = s.u;
  w.highway();
  const lift = ease(u, 0.213, 0.741);
  for (const d of sides) {
    const x = d * (5.111 - 1.161 * lift);
    roadVehicle(s, 'wreck', x, 0.14, -0.031, -d * 9, 0.614, 0, 6 * d);
    link(s, [x, 1.303, 0], [d * 1.19, 0.781 + 1.763 * lift, 0.037], 0.086, steel);
    s.fx('sparks', x - d * 1.287, 0.769, 0, 0.707, 0.864);
  }
  if (ready) {
    s.put('unit:rustborn:leviathan', 0, 0.164, -0.794, -13, 2.423);
    w.actor('coil', 0.821, 0, 2.514, -17, { turn: 37 * lift, nod: -14, right: -37 - 21 * lift });
    w.put('axle', -0.761, 0.369 + 1.779 * lift, 2.462, 86, 2.136, 0, 16 * u);
    s.aim(0, 1.994, 1.041, 9.873 - 1.166 * u, 33 - 21 * u, 12);
  } else {
    s.box(0, 6.311, -0.307, 13.821, 0.436, 0.377, yellow);
    for (const side of sides) {
      s.box(6.518 * side, 3.118, -0.307, 0.413, 6.366, 0.387, steel);
      link(s, [side * 0.877, 6.533, -0.307], [side * 0.437, 1.638 + 1.714 * lift, -0.081], 0.084, ink);
    }
    w.put('reel', 0, 1.656 + 1.714 * lift, 0, 0, 1.782, 0, 215 * u);
    w.put('axle', 0, 1.287 + 1.85 * lift, -0.138, 81, 2.777);
    w.actor('coil', -0.111, 0, 1.812, -77, { nod: -29, right: -73, left: -16 });
    s.aim(0, 1.457 + 0.936 * lift, 0, 14.789 - 4.436 * u, 27 - 13 * u, 21);
  }
}

function wheelhouse(s: StoryStage, truck = false) {
  const w = workshop(s),
    u = s.u;
  w.highway(truck ? u * 6.6 : 0);
  if (truck) {
    s.put('unit:rustborn:leviathan', -0.637 + u * 1.44, 0.092, 0, 89, 2.343, 0, Math.sin(s.t * 2) * 1.53);
    w.sunday(-6.745, 0.072, -3.298, s.t * 2.51, 0.641);
    round(s, [1.538, 2.477, 0], [5.81, 0.318, 1.341], 0.347);
    s.fx('dust', -2.733, 0.542, 1.253, 1.17, 0.816, -1.15, 0.32, 0);
    s.aim(0.527, 2.267, 0, 11.418 - 1.441 * u, -42 + 23 * u, 6);
  } else {
    w.put('windowFrame');
    const a = 0.321 * Math.sin(s.time * 1.62);
    w.actor('coil', 0, 0, -0.843, 3, {
      nod: 6,
      turn: -17 + 29 * u,
      left: [-0.344, 1.287 - a, -0.181],
      right: [0.344, 1.287 + a, -0.181],
    });
    w.put('steering', 0, 1.287, -0.197, 0, 1, 0, a * 69);
    s.aim(0, 1.439, -0.162, 3.467 - 0.579 * u, -17 + 21 * u, 8);
  }
}

function loadout(s: StoryStage, bridge: boolean, final = false) {
  const w = workshop(s),
    u = s.u;
  const motion = final ? u * 6.676 : 0;
  if (bridge) harbor(s, 0.369);
  else w.highway(motion);
  const turn = bridge && !final ? ease(u, 0.046, 0.86) : 1;
  const h = bridge ? 5.341 - 3.551 * turn : 4.261;
  s.put('dwHull', 0, h, -1.411, 90, 1.052, 0, bridge ? 18 * (1 - turn) : 0);
  if (bridge) {
    for (let i = -2; i <= 2; i++) s.put('dwDeck', i * 6.331, h + 2.642, -1.316, 0, 0.801, 0, 11 * (1 - turn));
    for (let i = 0; i < 4; i++) {
      const x = 8.131 - 5.341 * i + motion;
      if (i === 0) w.sunday(x, h + 2.696, -1.018, motion, 0.642);
      else roadVehicle(s, i === 2 ? 'school' : 'pickup', x, h + 2.721, -1.018, 0, 0.503, 0, 0, motion);
    }
  } else {
    for (const d of sides) {
      const z = -1.339 + d * 4.23;
      s.box(0, 2.636, z, 20.287, 0.476, 1.477, ink);
      s.box(0, 2.707, z + d * 0.741, 20.275, 0.19, 0.075, yellow, 0.21);
      for (let i = -3; i <= 3; i++) {
        const p = i * 2.816;
        s.box(p, 2.112, z - d * 0.514, 0.751, 1.732, 0.732, steel);
        for (const dir of sides)
          link(s, [p, 2.612, z + d * 0.641], [p + dir * 0.836, 3.317, z + d * 0.251], 0.152, yellow);
      }
    }
    for (let i = -4; i <= 4; i++) {
      w.put('axle', 2.126 * i, 1.414, -1.361, 0, 5.637);
      for (const d of sides) w.put('reel', 2.135 * i, 1.343, -1.339 + d * 4.414, 0, 1.927, 0, -motion * 48);
    }
    if (!final) loadCore(s, 0, 4.417);
    else w.sunday(10.519, 0.069, 3.791, motion, 0.812);
  }
  s.aim(
    bridge ? motion * 0.34 : 1.821,
    bridge ? h + 1.817 : 3.137,
    bridge ? -0.871 : 1.25,
    final ? 27.812 + 2.77 * u : 24.719 - 4.631 * u,
    bridge ? -39 + 13 * u : 34 - 19 * u,
    bridge ? 26 : 10 + 12 * u
  );
}

export function rustReport(s: StoryStage) {
  switch (s.art) {
    case 'witness-R':
      lostRoad(s);
      break;
    case 'tractor':
      wheelhouse(s, true);
      break;
    case 'record-R':
      chart(s);
      break;
    case 'runway-R':
      galley(s);
      break;
  }
}

export function rustBattle(s: StoryStage, chapter: number, step: Step) {
  const w = workshop(s),
    u = s.u;
  const open = step === 'open',
    commit = step === 'commit',
    radio = step === 'radio';
  switch (chapter) {
    case 1:
      if (open || commit) salvage(s, commit);
      else if (radio) bargain(s);
      else chart(s, true);
      break;
    case 2:
      if (open) {
        w.highway();
        w.put('garage', -2.163, 0, -3.182, 13, 0.757);
        roadVehicle(s, 'tow', 0.743 + 2.271 * u, 0.081, 1.892, 0, 0.682);
        w.actor('coil', -1.31, 0, 1.733, 44, { turn: 13 * u, left: -19 });
        s.aim(0, 1.392, 0, 11.274 - 2.368 * u, -18 + 13 * u, 14);
      } else if (commit) {
        w.highway();
        for (const d of sides) {
          s.put('unit:glassbone:harvester', 0.941 + d * 3.766 - 2.583 * u, 0.249, 0, -96, 2.214);
          s.put('viridian', -1 + d * 3.641, 0, 0.841, 77 * d, 1.271);
          link(s, [-1 + d * 3.641, 0.671, 0.841], [0.941 + d * 3.766 - 2.583 * u, 1.121, 0], 0.042, frost, 0.861);
        }
        s.aim(0, 1.081, 0, 12.193 - 2.641 * u, 32 - 16 * u, 19);
      } else if (radio) galley(s, true);
      else chart(s);
      break;
    case 3:
      if (open || commit) shear(s, commit);
      else if (radio) wheelhouse(s);
      else {
        w.highway();
        w.sunday(-2.228, 0.069, -1.182, 0, 0.687);
        actor(s, 'inspector', 0.147, 0, 0.212, -24, { nod: 17 - 16 * u, right: [0.493, 1.316, 0.428] });
        w.put('slip', 0.481, 1.317, 0.429, -12, 0.797);
        s.aim(0, 1.29, 0.196, 5.697 - 1.843 * u, 23 - 12 * u, 9);
      }
      break;
    case 4:
      if (open || commit) exchange(s, commit);
      else if (radio) bargain(s, true);
      else {
        harbor(s, 0.461);
        const rise = ease(u, 0.13, 0.799);
        const y = -0.21 + 1.736 * rise;
        w.put('hook', 0, y + 0.614, 0.231, 0, 1.771, 0, 24 * u);
        link(s, [0.167, 6.247, 0], [0, y + 1.117, 0.146], 0.101, steel);
        mantis(s, 0, y, 0, 11, 0.876, { reach: u, bite: 1 });
        s.fx('spray', 0, 0.61, 0.481, 0.764, 1 - rise);
        s.aim(0, y + 0.781, 0, 5.36 - 1.471 * u, 15 - 17 * u, 9);
      }
      break;
    case 5:
      if (open || radio) hotWorks(s, open);
      else if (commit) {
        w.highway();
        s.put('building:glassbone:factory', -1.769, 0, -3.326, 26, 1.211);
        w.actor('coil', 2.61, 0.052, 2.335, -129, { turn: -16 * u, nod: -14, right: -45 });
        s.aim(-0.56, 1.977, -0.282, 12.687 - 1.913 * u, 33 - 18 * u, 22);
      } else catchBooster(s, false);
      break;
    case 6:
      if (open) {
        w.highway();
        for (let i = -1; i <= 1; i++) s.put('unit:rustborn:siege', i * 3.297, 0.046, 0, -17 * i, 1.836);
        s.put('auFilm_satellite', 2.117 - 2.31 * u, 6.162, 0.464, 33, 1.421, 18);
        s.aim(0, 2.913, 0.191, 14.152 - 1.775 * u, 11 + 27 * u, 38 + 29 * u);
      } else if (commit || radio) catchBooster(s, radio);
      else {
        w.highway();
        s.put('dwSpentBooster', -0.832, 3.323 - 1.171 * u, -0.791, 90, 1.923, 88, 13 * u);
        w.sunday(-2.371, 0.069, 2.481, 0, 0.64);
        s.fx('fire', -2.426, 0.562, -1.276, 1.123, 0.91);
        s.aim(1.411, 2.584, -0.418, 15.416 - 3.682 * u, -44 + 16 * u, 14);
      }
      break;
    case 7:
      if (open || commit) skimmers(s, commit, commit);
      else if (radio) chart(s);
      else lostRoad(s, true);
      break;
    case 8:
      if (open || commit) monster(s, commit);
      else if (radio) {
        w.highway();
        w.sunday(-0.873, 0.071, -1.453, 0, 0.806);
        w.actor('coil', 0.667, 0, 1.386, -114, {
          turn: 31 - 31 * u,
          left: [0.363, 1.678, 0.637],
          right: [0.973, 1.148, 0.186],
          nod: -19,
        });
        s.aim(0.176, 1.51, 0.543, 5.821 - 1.013 * u, 16 + 26 * u, 8);
      } else bargain(s, true);
      break;
    case 9:
      if (open || commit) loadout(s, commit);
      else galley(s);
  }
}

export function rustEnd(s: StoryStage, take: string) {
  if (take === 'axles' || take === 'road') return loadout(s, take === 'road', true);
  const w = workshop(s),
    u = s.u;
  w.highway();
  w.sunday(-2.266, 0.042, -3.103, 0, 0.631);
  if (take === 'chain') {
    w.actor('coil', 0.153, 0, 0, 7, { turn: 22 - 18 * u, nod: 7, right: [0.53, 1.466, 0.471] });
    const lift = ease(u, 0.09, 0.771);
    for (const d of sides) s.box(d * 3.291, 1, 1.076, 0.139, 1.923, 0.197, yellow);
    for (let i = -11; i <= 11; i++) {
      const t = i / 11;
      const height = 1.811 - (1 - t * t) * (0.482 + 0.97 * (1 - lift));
      s.box(3.317 * t, height, 1.076, 0.319, 0.073, 0.102, i % 2 ? ink : yellow, 0.171, 0, 0, 16 * t);
    }
    s.aim(0, 1.417, 0.792, 9.882 - 4.871 * u, -11 + 17 * u, 14);
  } else {
    w.put('chair', 0, 0, 0.147, 7, 1.19);
    w.actor('coil', -0.017, -0.261, 0.182, 12, {
      seat: -84,
      bare: true,
      turn: 31 - 37 * u,
      nod: -9 + 13 * u,
      left: [-0.343, 0.948, 0.738],
      right: [0.383, 0.991, 0.637],
    });
    w.put('pan', 0.013, 0.941, 0.569, -13, 0.73);
    s.aim(0.034, 1.097, 0.29, 3.981 + 3.76 * u, 19 - 11 * u, 7);
  }
}
