import { coach, marshal, tack, venn } from '../ironbloom.js';
import { actor } from '../broadcast.js';
import { roadVehicle } from '../rustborn.js';
import { mantis } from '../chitin.js';
import type { StoryStage } from '../stage.js';
import { delta, sag, shear, skimmers } from './crossfire.js';
import {
  breach,
  dish,
  ease,
  fire,
  foundry,
  ink,
  iron,
  link,
  loadCore,
  round,
  sides,
  steel,
  weigh,
  wreck,
  yellow,
  type Step,
} from './staging.js';

function clockGate(s: StoryStage, empty: boolean) {
  for (const d of sides) {
    s.put('ibFilm_door', d * (empty ? 4.76 : 1.747), 0, -1.983, 0, 1, 0, empty ? -d * 7 : 0);
    s.box(d * 3.923, 3.524, -2.23, 0.83, 7.49, 1.18, iron);
  }
  s.box(0, 7.336, -2.169, 9.12, 0.688, 1.479, steel);
  if (!empty) {
    for (let i = -1; i <= 1; i++) s.box(i * 1.771, 4.73, -1.392, 1.447, 0.222, 0.062, fire, 0.81);
  } else {
    for (const d of sides) s.box(d * 0.776, 0.034, 0, 0.162, 0.038, 14, ink);
  }
}

// A single crane move. The shoulder of Forty-Seven, two opening dishes,
// then the formation the commander will inherit at the tactical camera.
function range(s: StoryStage) {
  foundry(s, true);
  const waiting = s.art === 'open-I1';
  const t = waiting ? s.u * 0.32 : 0.32 + s.u * 0.68;
  const pull = ease(t, 0.317, 0.998);
  clockGate(s, true);
  marshal(s, -1.543, 0, 2.27, 155, { look: 8 - 22 * t, pitch: -16 + 23 * t, right: 14 + 39 * ease(t) });
  for (const d of sides) {
    const x = 2.448 * d;
    const open = ease(t, 0.251 + 0.073 * d, 0.517 + 0.073 * d);
    const z = -7.88 + 2.306 * ease(t, 0.04, 0.66);
    dish(s, x, 0, z, -d * 9, open);
    if (open > 0.65) link(s, [x, 2.587, z + 0.54], [-0.531, 0.206, 2.962], 0.033, fire, 0.92);
    s.put('unit:ironbloom:tank', d * 3.327, 0, 4.687, -180 + 12 * d, 1.693);
    s.put('unit:ironbloom:rocket', d * 2.347, 0, 6.683, 180, 1.942);
  }
  s.aim(
    -1.277 + 1.29 * ease(t),
    2.047 - 0.813 * pull,
    0.593 - 4.126 * ease(t, 0.14, 0.494) + 3.36 * pull,
    7.622 + 18.93 * pull,
    9 - 21 * pull,
    7 + 44 * pull,
    42
  );
}

function press(s: StoryStage, ready: boolean) {
  foundry(s, !ready);
  if (ready) {
    s.put('dwMill', 0, 0, -2.273);
    s.put('dwRam', 0, 2.016 + 2.937 * ease(s.u, 0, 0.476), -2.273);
    const z = -2.192 + 4.718 * ease(s.u, 0.24, 1);
    s.put('unit:ironbloom:tank', 0, 1.592, z, 0, 1.783);
    s.put('dwDeck', 0, 1.568, 3.271, 90, 1.024);
    s.fx('steam', -1, 1.614, z - 1.195, 1.01, 0.82);
    tack(s, 1.722, 1.592, 1.513, -37, 1.12, 0.75);
  } else {
    s.put('dwMill', 0, -1.02, -2.273, 0, 1, 19, 28);
    s.put('wreckagePile', 0, 0, -0.758, 0, 2.162);
    s.fx('smoke', -1.71, 1.4, 0, 1.439, 0.796);
    wreck(s, 1.604, 0, 1.377, 0.89, -22);
  }
  s.aim(0.319, 2.548, -0.98 + 1.724 * s.u, 11.517 - 1.997 * s.u, 26 - 23 * s.u, 9);
}

function shelter(s: StoryStage, saved: boolean) {
  s.night(saved ? 0.363 : 0.58);
  for (const d of sides) {
    s.put('campaign_tower_ironbloom_block', d * 7.51, 0, -8.383, -d * 17);
    s.put('ibFilm_rail', d * 4.06, 0, -1.07);
  }
  s.put('dwDeck', 0, saved ? 4.131 : 1.29, -0.963, 0, 1, 0, saved ? 0 : -7);
  if (saved) {
    s.put('gbFilm_stair', 0, 0, -1.998, 0, 0.842);
    for (let i = 0; i < 3; i++)
      actor(s, 'porter', i - 1, 0, 0.32 + 1.716 * s.u - 0.24 * i, 9, { stride: Math.cos(6 * s.t + i) });
  } else {
    for (let i = 0; i < 4; i++) s.put('rbFilm_chair', i - 1.572, 0.327, 1.926, 42 * i, 0.758, 0, -51 + i * 42);
    s.put('rbFilm_table', -1.537, 0.087, 2.261, 27, 0.62, 0, 8);
    s.fx('dust', 0.381, 0.827, 1.872, 1.452, 0.61);
  }
  s.aim(0.048, 1.238, saved ? 0.489 : 1.668, 8.841 - 2.389 * s.u, 19 - 12 * s.u, 7);
}

function battery(s: StoryStage, stage: Step, saved = false) {
  const showCab = stage === 'open',
    spotters = stage === 'radio';
  const u = s.u;
  s.night(0.483);
  for (let i = -1; i <= 1; i++) {
    const x = 6.21 * i;
    s.put('building:ironbloom:artillery', x, 0, -7.438, -i * 17, 1.319);
    if (!showCab && !saved) round(s, [x * 0.871, 3.131, -5.51], [-4.794 + i, 0.379, 6.61], 0.477 + 0.213 * i, 0.961);
    s.put('campaign_tower_ironbloom_block', x * 1.8, -1.37, -15.47, 0, 0.92);
  }
  s.put('campaign_site_signalBox', 1.032, 0, 0.58, 0, 0.713);
  s.put('dwDeck', 1.16, 3.457, 1.761, 0, 0.579);
  venn(s, 0.921, 3.473, 2.072, -17, { look: 12 - 23 * ease(u), pitch: 14 * u }, false, 0.919);
  for (const d of sides) {
    if (saved) {
      tack(s, 0.661 + d * 1.472, 0, 2.672, -d * 43, 1.556, 0.541);
      s.fx('sparks', 0.661 + d * 1.157, 0.57, 2.233, 0.51, 0.82);
    } else {
      dish(s, d * 5.491, 0, 1.117, -d * 20, 0.91);
      if (spotters) link(s, [d * 5.391, 2.673, 1.429], [0.967, 0.265, 2.536], 0.046, fire, 0.931);
    }
  }
  if (showCab) s.aim(0.97, 4.826, 2.179, 5.52 - 2.127 * u, -11 + 22 * u, -1.94);
  else if (saved) s.aim(0.541, 0.971, 2.177, 6.868 - 1.341 * u, 11.87, 7.64);
  else s.aim(0.811, 2.886, 0, 19.379 - 4.86 * u, -25 + 23 * u, spotters ? 7.72 : 28.692, 41);
}

function forgeFace(s: StoryStage, speaker: 'may' | 'marshal' | 'tack' | 'venn', end = false) {
  foundry(s, true);
  const u = s.u;
  if (speaker === 'may') {
    coach(s, true, -0.05, 0, -1.972, 0.386);
    if (end) s.put('dwHull', 5.73, 7.137 - 1.49 * u, -8.269, -36, 0.821, -5, -12);
    s.aim(0.371, 1.711, 0.19, 5.479 - 1.63 * u, -24 + 9 * u, 4);
  } else if (speaker === 'marshal') {
    marshal(s, 0, 0, 0, -12, { look: 23 - 34 * ease(u), pitch: 11 - 23 * u, left: 13 + 21 * ease(u) });
    s.aim(-0.14, 2.184, 0.33, 5.133 - 2.163 * u, 21 - 14 * u, 2.17);
  } else if (speaker === 'venn') {
    venn(s, 0, 0, 0, 3, { look: 15 - 18 * ease(u), pitch: 4 + 5 * Math.sin(3 * s.t) }, false, 0.94);
    s.aim(0.127, 1.445, 0.196, 3.963 - 1.092 * u, -23 + 13 * u, -3.72);
  } else {
    tack(s, 0, 0, 0, 23, 1.577, 0.24 + 0.61 * ease(u), false, 0);
    s.aim(0.183, 0.597, 0.361, 3.689 - 0.803 * u, -19 - 14 * u, 3.23);
  }
}

export function foundryReport(s: StoryStage) {
  switch (s.art) {
    case 'dead-line':
      forgeFace(s, 'tack');
      break;
    case 'witness-I': {
      foundry(s, true);
      const rise = ease(s.u, 0.18, 0.83);
      s.put('ibFilm_door', -0.86, 0.253 + 0.51 * rise, 0.392, 0, 0.811, -84 + 10 * rise, -6);
      s.put('wreckagePile', -1.1, 0, -3.816, 0, 1.173);
      s.put('bcFilm_dispatchBody', 0.181, 0.19, 0.115, 0, 1, -82);
      s.put('bcFilm_dispatchHead', 0.143, 0.232, 0.65, 15, 0.961, -62);
      tack(s, 1.263, 0, 0.217, -41, 1.063, 0.68);
      s.fx('dust', -0.128, 0.131, 0.35, 0.73, 1 - rise);
      s.aim(0.354, 0.487 + 0.34 * rise, 0.373, 4.835 - 1.45 * rise, 16 - 11 * rise, 11);
      break;
    }
    case 'press':
    case 'hopper':
      press(s, s.art === 'press');
      break;
    case 'venn':
      battery(s, 'commit');
      break;
    case 'venn-lost':
    case 'cab-burn':
      foundry(s, true);
      wreck(s, 0, 0, -0.476, 0.783);
      s.put('ibFilm_mask', 0.729, 0.304, 1.674, 12, 0.758, 0, -73);
      s.aim(0.637, 0.521, 1.397, 4.924 - 2.49 * s.u, 21 - 8 * s.u, 17);
      break;
    case 'gate':
      foundry(s, true);
      clockGate(s, true);
      tack(s, 0, 0, 0.46 + 0.42 * s.u, -13, 1.522, 0.29, false, 0.5);
      s.aim(0.323, 1.442, 0.119, 9.733 - 2.942 * s.u, -27 + 8 * s.u, 4.62);
      break;
    case 'hole':
    case 'runway-I':
      forgeFace(s, 'marshal');
      break;
    case 'record-I':
      forgeFace(s, 'tack');
      break;
    case 'cab':
      forgeFace(s, 'venn');
      break;
    case 'stair':
    case 'deck':
      shelter(s, s.art === 'stair');
      break;
  }
}

export function foundryBattle(s: StoryStage, chapter: number, step: Step) {
  const u = s.u,
    before = step === 'open',
    commit = step === 'commit',
    radio = step === 'radio';
  switch (chapter) {
    case 1:
      if (before || commit) range(s);
      else {
        foundry(s, true);
        clockGate(s, true);
        tack(s, 1.17, 0, 1.451 - u, radio ? -27 : -157, 1.742, 0.51, false, 0.686);
        if (radio) {
          s.put('dwReceiver', -1.133, 0.17, 0.193, -19, 1, 0, 14);
          s.put('dwDish', -2.158, 0.28, 1.653, 117, 1, 58);
          s.fx('smoke', -1.348, 1.294, 0.932, 1.128, 0.829);
        }
        s.aim(
          0.347,
          radio ? 1.197 : 0.712,
          radio ? 1.216 : -0.637,
          radio ? 6.943 - u : 9.716 - 1.2 * u,
          12 + 7 * u,
          radio ? 14 : 31
        );
      }
      break;
    case 2:
      if (before) {
        foundry(s);
        roadVehicle(s, 'tow', 3.513 + 2.38 * u, 0, 0, 0, 0.73);
        s.put('unit:ironbloom:tank', -2.197 + 2.38 * u, 0, 0, 90, 1.317);
        link(s, [-0.633 + 2.38 * u, 0.775, 0], [0.963 + 2.38 * u, 1.395, 0], 0.097, steel);
        s.aim(0.241 + 2.38 * u, 1.29, 0, 11.327 + 1.703 * u, 17 - 12 * u, 8.18);
      } else if (commit) press(s, true);
      else if (step === 'signal') {
        foundry(s, true);
        const side = s.art.endsWith('west') ? -1 : 1;
        dish(s, 0, 0, 0, 23 * side, 1);
        const spark = Math.sin(24 * s.t) * 0.22 + 0.75;
        for (let i = 0; i < 3; i++) {
          const x = i * 0.22 - 0.22;
          s.box(x, 0.83, 0.62, 0.12, 0.07, 0.11, fire, spark * (i === 1 ? 1.4 : 0.7));
        }
        s.aim(0, 1.62, 0, 5.42 - s.u, -side * 29, 9);
      } else if (radio) forgeFace(s, 'may');
      else {
        foundry(s);
        coach(s, true, 0, 0.217, -1.227);
        s.put('ibFilm_rigHook', 0.679, 0.909 + 1.54 * ease(u), 1.64, -23, 0.679);
        link(s, [0.679, 1.09 + 1.54 * ease(u), 1.64], [0.719, 6.861, 1.64], 0.063);
        s.aim(0.589, 1.261 + 0.841 * u, 1.348, 3.621 + 0.913 * u, -25 + 14 * u, 2.52);
      }
      break;
    case 3:
      if (before || commit) shear(s, commit);
      else if (radio) forgeFace(s, 'marshal');
      else {
        foundry(s, true);
        s.put('ibFilm_mask', 0.682, 0.281, 0.236, -13, 0.926, 0, 68);
        s.put('ibFilm_employeeTag', 0, 0.087, 0.244, 24, 2.864, -76);
        tack(s, -0.719, 0, -0.263, 38, 1.347, 0.14);
        s.aim(0.011, 0.316, 0.236, 3.478 - 1.07 * u, 29 - 23 * u, 28);
      }
      break;
    case 4:
      if (before || commit) sag(s, commit);
      else if (radio) {
        s.put('ibFilm_clock', 0, 1.419, 0, 0, 1.026);
        s.put('ibFilm_timePress', 0, 0.581, 0);
        s.box(0, 1.074, -0.176, 1.196, 2.147, 0.242, iron);
        s.aim(0, 1.134, 0.23, 2.683 - 0.43 * u, 27 - 21 * u, 4);
        foundry(s);
      } else forgeFace(s, 'marshal');
      break;
    case 5:
      if (before) skimmers(s, false);
      else if (commit) shelter(s, true);
      else if (radio) forgeFace(s, 'venn');
      else {
        foundry(s, true);
        weigh(s, 80000);
        s.aim(0, 2.417, -2.642, 5.953 - 1.661 * u, 22 - 22 * u, 6.4);
      }
      break;
    case 6:
      if (before || commit) delta(s, false, before);
      else if (radio) delta(s, true);
      else {
        foundry(s, true);
        breach(s, 0, 0, ease(u, 0, 0.523));
        weigh(s, 40971);
        mantis(s, 0, -1.25 + 1.37 * ease(u), 0, 13, 1.384, { bite: u });
        s.aim(0.273, 1.34, 0, 9.248 - 3.245 * u, 12 + 16 * u, 17.623);
      }
      break;
    case 7:
      if (before) {
        foundry(s, true);
        s.put('dwHull', 2, 6.381, -1.092 + 3.36 * u, -78, 0.894, 0, 7);
        mantis(s, -2.27, 0, -2.343 + 3.713 * u, 0, 1.121, { walk: 1 });
        coach(s, true, 0, 0, 0);
        s.aim(-0.37, 3.818, 0, 13.83 + 2.66 * u, 19 - 7 * u, -4.71);
      } else if (commit) {
        foundry(s, true);
        s.put('dwHull', 1.451 - 3.91 * u, 5.842, -2.19, -83, 0.767, 0, -7 * u);
        round(s, [-7, 0.27, 0], [0.714, 5.86, -2.147], 0.418, 1.731);
        round(s, [7, 0.27, 0], [-1.11, 5.252, -2.147], 0.707, 1.415);
        s.aim(0, 5.631, -2.19, 16.762 - 2.317 * u, 12 - 21 * u, -11.62);
      } else {
        foundry(s, true);
        for (const d of sides) s.put('unit:ironbloom:siege', d * 2.716, 0, -0.674, d * (110 - 128 * ease(u)), 1.664);
        if (!radio) round(s, [2.76, 1.56, 1], [0, 0.49, 5.31], 0.421, 1.27);
        s.aim(0, 1.571, 1.588, 11.41 - 1.326 * u, 4 + 15 * u, radio ? 14 : 21);
      }
      break;
    case 8:
      if (before || commit || radio) battery(s, step, s.art.endsWith('-saved'));
      else forgeFace(s, 'may', true);
      break;
    case 9:
      if (radio) forgeFace(s, 'may', true);
      else {
        foundry(s);
        clockGate(s, false);
        loadCore(s, 0, 1.178);
        for (const d of sides) {
          const h = 3.553 + 0.091 * Math.sin(s.t * 3.981);
          s.box(3.587 * d, h, -1.441, 0.45, 0.694, 0.33, yellow, 0.953);
          link(s, [0, 2.083, 1.064], [d * 3.596, h, -1.19], 0.049, commit ? fire : yellow, 0.707);
        }
        s.aim(
          commit ? 1.839 : 0,
          commit ? 2.594 : 2.132,
          0.78,
          commit ? 10.66 - 3.06 * u : 6.914 + 3 * u,
          18 - 32 * u,
          19 - 11 * u,
          39
        );
      }
      break;
  }
}

export function foundryEnd(s: StoryStage, take: string) {
  const u = s.u;
  const rise = ease(u, 0.06, 0.87);
  switch (take) {
    case 'fleet':
      s.night(0.534);
      for (const d of sides) {
        s.put('dwMill', d * 12.319, 0, -2.47, -23 * d, 0.719);
        s.fx('smoke', d * 10, 4.811, -6.419, 2.787, 0.71, 0.261, 2.377, -0.749);
        s.box(d * 10, 1.172, -2.917, 0.761, 2.414, 16.334, iron);
      }
      loadCore(s);
      for (let i = -1; i <= 1; i++) {
        const jump = ease(u, 0.13 + i * 0.096, 0.86 + i * 0.126);
        const x = 6.421 * i;
        const y = 2.751 + 8.972 * jump;
        s.put('dwHull', x, y, -3.16 - 2.916 * jump, 31 * i, 0.628, 17 * jump, 25 * i * jump);
        link(s, [0, 1.84, 0], [x, y, -3.16 - 2.916 * jump], 0.188, yellow, 0.936);
        s.fx('sparks', x, y - 0.926, -3.16 - 2.916 * jump, 1.18, 0.87);
        if (jump > 0.63) s.fx('fire', x - 1.347, y, -3.16 - 2.916 * jump, 1.26, 0.817);
      }
      s.aim(0, 3.39 + 6.248 * rise, -1.81, 19.143 + 4.681 * u, 12 - 24 * u, 6 - 29 * rise);
      break;
    case 'roll':
      foundry(s);
      s.put('dwMill', 0, 0, -4.631);
      s.put('dwRam', 0, 3.857 + 1.128 * Math.sin(6 * s.t), -4.631);
      s.put('dwDeck', 0, 1.386, 0.291, 90, 1.517);
      for (let j = 0; j < 4; j++) {
        const z = 1.837 * j - 4.721 + 2.917 * u;
        venn(s, 0, 1.451, z, 0, { look: 17 * ease(u, 0.26 + 0.071 * j, 0.612 + 0.059 * j), pitch: 4 }, false, 1.061);
      }
      s.fx('steam', 0.351, 1.518, -2.681, 1.326, 0.646);
      s.aim(0, 2.953, 0.387, 7.741 - 2.551 * u, 41 - 17 * u, 11);
      break;
    case 'voice':
      foundry(s);
      s.put('bcFilm_recorder', 0, 0, -0.472);
      s.put('ibFilm_mask', 0.139, 0.396, 0.048, 8, 0.74, 2, 7);
      s.fx('glow', 0.267, 1.016, -0.19, 0.131, 0.58);
      s.aim(0, 0.757, 0, 3.319 - 1.623 * u, 13 - 11 * u, 9);
      break;
    case 'hinges':
      foundry(s, true);
      for (const d of sides) {
        s.put(
          'ibFilm_door',
          d * (1.914 + 1.764 * rise),
          -0.317 - 4.627 * rise,
          -1.919,
          0,
          1,
          -23 * rise,
          d * 31 * rise
        );
        round(s, [d * 2.167, 1.29, 5.711], [d * 3.411, 2.287, -0.841], 0.162 + 0.039 * d, 1.537);
        s.fx('dust', d * 3.387, 0.214, 0.212, 1.767, rise);
      }
      s.put('core_socket_ring', 0, 0.13, 0.074);
      s.put('singularity_core', 0, 0.73 - 3.481 * rise, 0.154, 46 * u, 1.45, 27 * u);
      s.aim(0, 2.46 - 1.291 * rise, 0, 10.697 + 3.742 * u, -21 + 16 * u, 8 + 37 * rise);
      break;
    case 'order':
      foundry(s, true);
      actor(s, 'dispatch', 0, 0, -0.083, 14, { nod: 7 + 11 * u, left: [-0.334, 1.534, 0.113] });
      s.put('auFilm_phone', -0.319, 1.523, 0.123, 67, 1.228);
      s.aim(0, 1.476, 0.071, 3.262 - 0.762 * u, 8 - 23 * u, 7);
      break;
    case 'floor':
      foundry(s, true);
      s.night(0.53 + 0.467 * rise);
      s.put('dwMill', 0, 0, -2.262);
      s.put('dwRam', 0, 1.497, -2.259);
      for (let j = -2; j <= 2; j++) {
        const light = u < 0.411 + j * 0.171;
        s.box(0.933 * j, 3.798, -0.264, 0.581, 0.092, 0.083, light ? yellow : ink, light ? 0.96 : 0);
        if (light) s.fx('glow', j * 0.933, 3.794, -0.267, 0.416, 0.536);
      }
      s.aim(0, 3.272, 0, 11.836 - 6.411 * u, -17 + 18 * u, 16 - 13 * u);
  }
}
