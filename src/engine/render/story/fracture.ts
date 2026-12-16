import type { StoryStage } from './stage.js';
import { actor } from './broadcast.js';
import { mantis } from './chitin.js';
import { prism, pell } from './glassbone.js';
import { player } from './prologue.js';
import { tack, marshal } from './ironbloom.js';
import { roadVehicle } from './rustborn.js';

type V = [number, number, number];
const gold: V = [1, 0.637, 0.223],
  red: V = [0.93, 0.087, 0.029],
  rust: V = [0.68, 0.249, 0.085],
  paper: V = [0.937, 0.883, 0.716],
  iron: V = [0.149, 0.197, 0.231],
  black: V = [0.029, 0.047, 0.076],
  metal: V = [0.427, 0.495, 0.542],
  glass: V = [0.074, 0.333, 0.371],
  blue: V = [0.089, 0.621, 1],
  mint: V = [0.241, 0.994, 0.523],
  ice: V = [0.647, 0.943, 1];
const { sin, cos, PI } = Math,
  deg = PI / 180;
const both = [-1, 1];
function beat(u: number, a = 0, b = 1) {
  const x = Math.max(0, Math.min((u - a) / (b - a), 1));
  return (3 - 2 * x) * x * x;
}
function link(s: StoryStage, from: V, to: V, width: number, color: V, emission = 0, fraction = 1) {
  const [x, y, z] = from;
  const dx = (to[0] - x) * fraction,
    dy = (to[1] - y) * fraction,
    dz = (to[2] - z) * fraction;
  const run = Math.hypot(dx, dz),
    length = Math.hypot(run, dy);
  if (length > 0.0005)
    s.box(
      x + 0.5 * dx,
      y + 0.5 * dy,
      z + 0.5 * dz,
      width,
      width,
      length,
      color,
      emission,
      Math.atan2(dx, dz) / deg,
      -Math.atan2(dy, run) / deg
    );
}
function arc(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  r: number,
  width: number,
  color: V,
  count = 24,
  glow = 0.6
) {
  for (let i = 0; i < count; i++) {
    const a = (i * 2 * PI) / count;
    s.box(x + sin(a) * r, y, z + cos(a) * r, (6.31 * r) / count, width, width, color, glow, a / deg);
  }
}
// Cargo, buildings and machinery share the field library. Turn the
// arcade's front edge (rather than its centre) toward the acting marks.
function frontage(s: StoryStage, x: number, z: number, yaw = 0, y = 0, shop = 'campaign_tower_ironbloom_arcade') {
  s.put(shop, x - 2.82 * sin(yaw * deg), y, z - 2.82 * cos(yaw * deg), yaw, 1.41);
}
function hall(s: StoryStage, z = -4) {
  for (const offset of [-7.82, 0, 7.82]) frontage(s, offset, z);
  for (const side of both) frontage(s, side * 6.11, z + 4, -90 * side);
  for (const h of [4.54, 5.46]) s.box(0, h, z + 1.46, 13.02, 0.164, 0.422, iron);
}
function core(s: StoryStage, x: number, y: number, z: number, size: number) {
  s.put('singularity_core', x, y - 0.95 * size, z, s.reduced ? 38 : s.time * 41, size);
  s.fx('flash', x, y, z, size * 0.242, 0.54);
}
function freightHand(
  s: StoryStage,
  skin: 'glove' | 'clerk' | 'fitter',
  x: number,
  y: number,
  z: number,
  yaw: number,
  k = 1,
  pitch = 0,
  roll = 0
) {
  // Mark the pad of the middle finger. The forearm and knuckles follow
  // it, keeping the wrist on the operator's side of a switch or paper.
  const a = yaw * deg,
    b = pitch * deg,
    c = roll * deg;
  const off = 0.055 * sin(c),
    down = 0.055 * cos(c);
  const pad = 0.182 * cos(b) - down * sin(b);
  const hx = x - k * (pad * sin(a) + off * cos(a));
  const hy = y + k * (down * cos(b) + 0.182 * sin(b));
  const hz = z - k * (pad * cos(a) - off * sin(a));
  s.put('ibFilm_' + skin, hx, hy, hz, yaw, k, pitch, roll);
  // The fingers are at the origin of the close-up rig. Overlap the
  // gauntlet's rear ferrule with a sleeved piston exiting the frame.
  s.put('zFilm_sleeve', hx, hy, hz, yaw, k, pitch, roll);
}
function homes(s: StoryStage, x: number, y: number, z: number, yaw = 0, k = 1) {
  s.put('rowHouses', x, y, z, yaw, k * 2.154);
}
function trace(s: StoryStage, a: V, b: V, radius: number, amount: number) {
  s.fx('beam', ...a, radius, 0.83, (b[0] - a[0]) * amount, (b[1] - a[1]) * amount, (b[2] - a[2]) * amount);
}
function desk(s: StoryStage, h = 1) {
  s.box(0, h - 0.112, 0, 4.2, 0.217, 1.81, iron);
  s.box(0, h - 0.012, 0, 4.24, 0.024, 1.87, glass);
  s.box(0, h - 0.049, 0.937, 4.23, 0.045, 0.031, rust);
}
function street(s: StoryStage, y: number) {
  s.box(0, y - 0.079, 0, 6.78, 0.158, 26, iron);
  for (let i = -4; i <= 4; i++) s.box(0, y + 0.005, 2.9 * i, 0.124, 0.009, 1.64, paper, 0.2);
  for (const d of both) {
    s.box(3.172 * d, y + 0.094, 0, 0.228, 0.188, 26, metal);
    s.box(2.82 * d, y + 0.009, 0, 0.09, 0.016, 26, gold);
  }
}
function lamp(s: StoryStage, x: number, y: number, z: number, on = true, scale = 1.42) {
  const sign = x > 0 ? -1 : 1;
  s.put(
    on ? 'campaign_lamp_service_lit' : 'campaign_lamp_off',
    x - sign * scale * (on ? 0.48 : 0.36),
    y,
    z,
    sign > 0 ? 0 : 180,
    scale
  );
  if (on) s.fx('glow', x, y + 1.91 * scale, z, 0.35 * scale, 0.488);
}
function hill(s: StoryStage, progress: number) {
  street(s, 0.035);
  for (const d of both) {
    for (const z of [-9, -1, 7]) frontage(s, 5 * d, z, -90 * d, 0, 'transitArcade');
    for (let i = 0; i < 8; i++) lamp(s, d * 2.853, 0.167, 8 - i * 2.83, i + 0.3 < progress * 8.35);
  }
}
// The K-9 has the field chassis, mast and four original legs. The small
// orange tray uses its roof mount. It carries freight on this run.
function striker(s: StoryStage, z: number, walk: number, load = true, y = 0) {
  const phase = s.reduced ? 0 : 13 * s.t;
  const lift = walk * 0.014 * Math.abs(sin(phase));
  const top = y + lift;
  s.put('unit:ironbloom:droid:body', 0, top, z);
  s.put('unit:ironbloom:droid:mast', 0, top + 0.43, z - 0.38, 4 * walk * sin(phase));
  for (const d of both)
    for (const end of both) {
      const stride = walk * d * end;
      const joint = end > 0 ? 'leg' : 'legRear';
      s.put(
        'unit:ironbloom:droid:' + joint + (d < 0 ? 'L' : 'R'),
        0.191 * d,
        top + 0.434,
        z + (end > 0 ? 0.23 : -0.245),
        0,
        1,
        -stride * 22 * cos(phase),
        d * 31 * Math.max(0, stride * sin(phase))
      );
    }
  s.put('zFilm_tray', 0, top, z - 0.104);
  if (load) s.put('zFilm_case', 0, top + 0.634, z - 0.104, 0, 0.706);
}
function runCase(s: StoryStage, x: number, z: number, yaw: number, distance: number, beacon = false) {
  const bx = x + 0.546 * sin(yaw * deg),
    bz = z + 0.546 * cos(yaw * deg);
  const h = 0.917 + 0.031 * Math.abs(cos((distance * PI) / 0.58));
  const hand = (side: number): V => [bx + 0.355 * side * cos(yaw * deg), h + 0.097, bz - 0.355 * side * sin(yaw * deg)];
  prism(s, x, 0, z, yaw, { walk: distance, left: hand(-1), right: hand(1), nod: 12 - 8 * beat(s.u) });
  s.put('zFilm_case', bx, h, bz, yaw, 0.88);
  if (beacon) s.fx('beam', bx, h + 0.297, bz, 0.049, 0.931, 0, 4.527, 0);
}
function relay(s: StoryStage) {
  const { u, t } = s;
  switch (s.art) {
    case 'z-departure': {
      s.put('campaign_shop_chapter_glassbone_lockers', 0, 0, -4.53, 0, 1.09);
      for (const d of both) frontage(s, d * 6.755, -0.522, -90 * d, 0, 'campaign_tower_glassbone_arcade');
      s.fx('mist', 0, 0.054, -1.926, 2.381, 0.438, 0.38);
      for (let j = -6; j < 7; j++) {
        s.box(0.88 * j, 0.014, 0, 0.86, 0.028, 6.8, [0.29, 0.497, 0.39]);
        s.box(0.88 * j, 0.039, -1.6, 0.694, 0.031, 0.235, iron);
      }
      const x = -3.55 + 6.48 * u;
      pell(s, 1.92, 0.248 + 0.077 * sin(t * 2), -1.28, -51, { turn: 41 * beat(u), fan: beat(u, 0.3, 0.7) });
      runCase(s, x, 0, 90, x + 3.55);
      s.aim(0.437 * x + 0.323, 1.16, -0.32, 6.71 - 1.35 * u, 10 - 18 * u, 9);
      s.night(0.49);
      break;
    }
    case 'z-missing-route': {
      for (let i = -2; i <= 2; i++) for (const d of both) homes(s, i * 4.85, 0, d * 3.28, 0, 0.901);
      s.box(0, 5.24, 0, 9.52, 0.055, 5.24, rust);
      for (let i = -4; i <= 4; i++) s.box(i, 5.28, 0, 0.029, 0.022, 5, iron, 0, 0, 0, 0);
      for (let i = -3; i <= 3; i++) s.box(0, 5.28, i * 0.697, 9.44, 0.021, 0.026, iron);
      const route: V[] = [
        [-4, 5.32, 1.4],
        [-2, 5.32, 1.4],
        [-0.17, 5.32, -1.4],
        [1.03, 5.32, -1.4],
        [2, 5.32, 0],
        [4, 5.32, 0],
      ];
      for (let i = 1; i < route.length; i++) trace(s, route[i - 1], route[i], 0.066, beat(5.4 * u, i - 1, i));
      // The luminous street is being plotted, so let the carriage
      // trace the dogleg instead of hovering a hand over the roofs.
      const edge = Math.min(route.length - 2, Math.floor(5.4 * u));
      const from = route[edge],
        to = route[edge + 1],
        fraction = beat(5.4 * u, edge, edge + 1);
      const cx = from[0] + fraction * (to[0] - from[0]),
        cz = from[2] + fraction * (to[2] - from[2]);
      s.put('zFilm_plotter', cx, 5.32, cz);
      for (const d of both) s.box(cx + 0.154 * d, 5.632, 0, 0.055, 0.081, 5.232, metal);
      for (const d of both) s.box(0, 5.571, 2.583 * d, 9.516, 0.196, 0.11, iron);
      s.fx('flash', cx, 5.336, cz, 0.153, 0.75);
      s.aim(-1.2 + 2.25 * u, 5.08, 0, 9.35, 24 - 17 * u, 48 + 17 * u);
      break;
    }
    case 'z-hushed': {
      hall(s);
      for (let i = -7; i <= 7; i++) {
        const x = 0.682 * i;
        link(s, [x, 4.43, -2.9], [x + 0.521, 0.196, -2.2], 0.083, mint, 0.36 * (1 - beat(u, 0.23, 0.591)));
        s.put('zFilm_spore', x, 0, -2.28, i * 48, 1.025 + 0.42 * cos(i));
      }
      const lift = beat(u, 0.29, 0.78),
        y = 0.229 + 0.563 * lift,
        z = 0.39 - 0.324 * lift;
      s.put('campaign_plate_idle', 0, 0.025, 0.48, 0, 1.12);
      s.fx('spores', 0.158, 0.189, -1.91, 1.789, 0.73 * (1 - lift));
      mantis(s, 0, 0, -1.089, 0, 1, {
        nod: 1 - lift,
        reach: 1,
        hands: [
          [-0.39, y + 0.134, z + 1.089],
          [0.39, y + 0.134, z + 1.089],
        ],
      });
      s.put('zFilm_case', 0, y, z);
      s.fx('glow', 0, y + 0.184, z + 0.399, 0.163, 0.291);
      s.aim(0, 0.819 + 0.118 * lift, 0.211, 4.577 - 1.455 * u, -26 + 37 * u, 15);
      s.night(0.72);
      break;
    }
    case 'z-passing-place': {
      street(s, 0.049);
      for (const d of both)
        for (let j = -4; j <= 4; j++) {
          const x = d * (6.832 + 0.337 * sin(3 * j));
          s.put(
            j % 2 === 0 ? 'rockSpire' : 'spSandstoneOutcrop',
            x,
            0,
            j * 3,
            j * 44,
            j % 2 === 0 ? 2.833 : 3.241,
            0,
            -d * 4
          );
          if (j % 3 === 0) s.put('campaign_detail_quarry_lamp', d * 3.347, 0.12, j * 3, 90 * d);
        }
      roadVehicle(s, 'school', -1.62, 0.057, -7.86 + 14.17 * u, -90, 0.859);
      roadVehicle(s, 'pickup', 1.56, 0.057, 9 - 17 * u, 90, 1, 0, 0, 17 * u);
      s.fx('dust', 1.561, 0.172, 10.73 - 17 * u, 1.21, 0.688, 0, 0, 2.39);
      s.aim(0, 1.88, 1 - 2 * u, 16.4, 12, 59 - 26 * u, 48);
      break;
    }
    case 'z-surf': {
      s.water(0, 0.065, 0, 42, 37);
      s.box(0, 0.1, 2.3, 34, 0.21, 3.77, iron);
      const x = 5 * u - 2.5;
      roadVehicle(s, 'pickup', x, 0.206, 1.62, 0, 1, 0, 0, 5 * u);
      // The cargo is lashed to the kitchen chair's cushion on the open bed.
      s.put('zFilm_case', x - 1.151, 2.257, 1.62, 0, 0.756);
      for (const side of both) s.box(x - 1.151 + side * 0.193, 2.537, 1.62, 0.055, 0.022, 0.628, iron);
      const skimmer = x - 4 + 4.28 * beat(u, 0.019, 0.714);
      s.put('unit:aurelia:skimmer', skimmer, 0.134 + 0.06 * sin(3 * t), -1.49, 90, 2);
      s.fx('spray', skimmer - 0.912, 0.088, -1.49, 0.849, 0.853, -1.16, 0.14);
      s.fx('ripple', skimmer - 1.2, 0.083, -1.49, 1.362, 0.892);
      s.aim(x - 0.368, 1.318, 0.778, 6.327 - 0.428 * u, -34 - 13 * u, 39);
      break;
    }
    case 'z-sheet-gold': {
      s.water(0, 0.12, 0, 42, 37);
      for (const d of both) {
        s.box(0, 0.543, d * 8.75, 6.342, 1.04, 8.41, iron);
        for (let i = -2; i <= 2; i++) s.box(1.31 * i, 1.093, d * 8.75, 1.286, 0.083, 8.335, paper);
      }
      const a = 1.36 * (1 - beat(u, 0.57, 0.948));
      for (let j = 0; j < 7; j++) {
        const along = (0.5 + j) * 1.32;
        s.put(
          'bridge_span_solid',
          0,
          1.134 + along * sin(a) - 0.294 * cos(a),
          4.599 - along * cos(a) - 0.294 * sin(a),
          0,
          0.6,
          a / deg
        );
      }
      s.put('unit:aurelia:skimmer', 0.146, 1.42, -6.75, 3, 1.85);
      for (const d of both) {
        marshal(s, d * 2.139, 1.139, 5.692, 180 + d * 27, { scale: 0.67, look: d * 22 * beat(u), tilt: -d * 5 });
        for (let i = 0; i < 7; i++) {
          const glow = beat(8 * u, i, i + 1);
          s.fx('trail', 2.728 * d, 1.136, -4.77 - i, 0.11, glow, 0, 2.187 * glow, 0, i);
          s.fx('glow', 2.728 * d, 1.242, -4.77 - i, 0.743, glow);
        }
      }
      s.put('campaign_plate_handover', 0, 1.142, -6.75, 0, 1.227);
      s.fx('shield', 0, 1.162, -6.75, 3.155, 0.743 * beat(u, 0.02, 0.32));
      s.fx('glow', 0, 1.833, -6.672, 4.451, 0.741 * beat(u, 0.047, 0.374));
      s.aim(0, 2.151, 0.17, 16.89 - 2.49 * u, -61 + 22 * u, 26 + 7 * u, 45);
      s.night(0.524 - 0.452 * beat(u, 0.06, 0.31));
      break;
    }
    case 'z-small-courier': {
      s.water(0, 0.217, 0, 42, 37);
      for (let i = -7; i <= 7; i++) s.put('bridge_span_solid', 0, 0.84, 1.32 * i, 0, 0.6);
      const z = -5.86 + 11.75 * u;
      striker(s, z, 1, true, 1.134);
      s.aim(0, 1.527, z, 4.32 + 0.83 * u, 42, 66 - 14 * u);
      break;
    }
    default:
      watch(s);
  }
}

function watch(s: StoryStage) {
  const { u } = s;
  switch (s.art) {
    case 'z-white-line': {
      const stop = beat(u, 0.03, 0.69);
      frontage(s, 0, -9);
      s.box(0, 0.014, 0.651, 8, 0.027, 0.198, paper, 0.31);
      striker(s, -2.08 * (1 - stop), 1 - beat(u, 0.45, 0.682));
      s.aim(-0.215, 0.195, 0.551 - 1.117 * (1 - stop), 2.164 - 0.914 * u, 56, 26 - 7 * u);
      break;
    }
    case 'z-on-watch': {
      hill(s, 0);
      striker(s, -4, 0);
      s.box(0, 1.11, 1, 5.58, 0.233, 1.331, iron);
      for (const d of both) s.box(1.84 * d, 2.42, 1.22, 0.106, 3.518, 0.221, rust);
      s.put('zFilm_mic', 0, 1.223, 1);
      for (let i = -2; i <= 2; i++) {
        const paint = [rust, blue, mint, gold, red][i + 2],
          z = 1.3 - i * i * 0.094;
        s.box(i * 0.39, 1.264, z, 0.192, 0.08, 0.191, black);
        s.box(i * 0.39, 1.361, z, 0.123, 0.111, 0.121, paint, 0.113 + beat(u, 0.061 * i + 0.2, 0.064 * i + 0.311));
      }
      s.aim(0.049, 1.401 - 0.254 * u, 0.557 - 1.68 * u, 3.11 + 1.233 * u, -9 + 14 * u, 14);
      break;
    }
    case 'z-fare': {
      s.put('nineCabin', 0, 0, -4.13, -90);
      const nod = 4 + 9 * beat(u, 0.321, 0.511) - 6 * beat(u, 0.66, 0.85);
      player(s, 'Driver', 0, 0.615, 0, 0, { nod, turn: -8 + 10 * beat(u), left: [-0.261, 2.044, 0.181] });
      s.put('zFilm_receiver', -0.263, 2.074, 0.192, 0, 1, 6, -12);
      s.aim(0, 2.126, 0.142, 0.872 - 0.135 * u, 15 - 21 * u, 3, 46);
      break;
    }
    case 'z-tonnage': {
      desk(s);
      homes(s, 1, 0, -5);
      s.put('zFilm_scale', 0, 1, 0);
      s.put('zFilm_freightBell', -0.581, 1, 0.11, 0, 0.775);
      s.put('zFilm_needle', 0, 1.124, 0.348, 0, 1, 0, 38 - 53 * beat(u));
      for (let j = 0; j < 33; j++)
        s.box(0, 1.239 + j * 0.019, 0, 0.671, 0.018, 0.453, j % 4 ? paper : metal, 0, 3 * sin(j) + 3 * u);
      const pull = 0.585 * beat(u, 0.38, 0.824);
      s.put('nineTicket', 0.071 + pull, 1.882 + 0.132 * pull, 0.081, 0, 1.468, 0, -5 * pull);
      freightHand(s, 'clerk', 0.381 + pull, 1.893 + 0.115 * pull, 0.041, -90, 0.724, 9);
      s.aim(0.137 + 0.24 * pull, 1.537, 0.09, 1.757, -16 + 22 * u, 16);
      break;
    }
    case 'z-deposit': {
      s.night(0.58);
      frontage(s, 0, -2.7, 0, 0, 'transitArcade');
      s.fx('rain', 0, 0.02, -1.825, 1.612, 0.75, -0.313);
      const pay = beat(u, 0.27, 0.716),
        x = -0.25 + 0.377 * pay;
      actor(s, 'nim', -0.641, 0, 0, 84, { bend: 6 + 6 * pay, left: [x - 0.046, 1.151, 0.177], nod: 16 * (1 - pay) });
      player(s, 'Driver', 0.684, 0, 0.011, -79, { nod: 9 + 9 * pay, right: [0.281 - 0.067 * pay, 1.172, 0.191] });
      s.put('zFilm_fareTray', 0.027, 0, 0.098);
      s.put('zFilm_disk', x, 1.119, 0.173, 7, 0.489);
      s.aim(0.03, 1.392 - 0.169 * pay, 0.037, 2.24 - 0.93 * u, 4 - 15 * u, 13 + 7 * u);
      break;
    }
    case 'z-water-bend': {
      const flood = beat(u, 0.221, 0.927),
        x = -4.2 + 5.38 * beat(u, 0, 0.754);
      s.water(0, 0.347 + 1.269 * flood, 0, 42, 36, 180, beat(u, 0.008, 0.892));
      s.put('nineTram', x, 0.014, 0, -7 - 7 * flood, 1, -4 * flood, -6 * flood);
      s.fx('rain', 0, 0.156, -1.826, 9.22, 0.807, -0.558, 0, 0.48);
      const impact = beat(u, 0.267, 0.441) * (1 - beat(u, 0.661, 0.921));
      for (let i = -3; i <= 3; i++) {
        homes(s, 4.69 * i, 0, -6);
        s.fx('spray', 2.24 * i, 1.613, 1.468, 1.561, impact, 0.074, 0.63, -1.361, i);
      }
      s.night(0.72);
      s.aim(x + 1, 1.933, 0.274, 11.7 - 2.11 * u, -29, 12);
      break;
    }
    case 'z-doors': {
      s.put('nineCabin', 0, 0, 0);
      for (const d of both) s.put('nineDoor', 0.8 + d * (0.397 + 0.79 * beat(u, 0.19, 0.81)), 0, 1.425);
      player(s, 'Driver', 0.431, 0.615, 0.946, 170, { turn: 21 * beat(u) });
      for (let i = 1; i <= 45; i++)
        s.put(
          'nineTicket',
          0.804 + 0.692 * cos(2 * i),
          0.618 + 0.003 * (i % 8),
          0.651 + 0.493 * sin(4 * i),
          71 * i,
          0.466
        );
      s.aim(0.822, 0.92, 0.61, 1.523, 177, 3 + 9 * u, 54);
      break;
    }
    case 'z-ticket': {
      striker(s, 0, 0, false);
      s.put('zFilm_disk', -0.026, 0.635, -0.081, -14);
      s.aim(-0.034, 0.641, -0.071, 0.579 - 0.165 * u, -25 + 48 * u, 49 + 20 * u);
      break;
    }
    case 'z-lamp-hill': {
      hill(s, beat(u, 0.028, 0.885));
      striker(s, 8, 0);
      s.aim(0, 1.76 + 1.03 * u, 6 - 11 * u, 7 - 1.18 * u, 2 - 4 * u, 6 - 5 * u);
      break;
    }
  }
}

// The first workers' shift. The same press returns when the tiny new
// Core is carried across the threshold eleven months later.
function machineShop(s: StoryStage) {
  const { u, t } = s;
  if (s.art === 'z-receiving') {
    for (const x of [-8, 0, 8]) frontage(s, x, 5.614, 180);
  } else hall(s, -4);
  switch (s.art) {
    case 'z-receiving': {
      const run = beat(u, 0, 0.44),
        seat = beat(u, 0.421, 0.918);
      s.box(0, 0.016, -2.417, 11, 0.03, 0.238, paper, 0.16);
      striker(s, -3.053 + 1.929 * run, 1 - beat(u, 0.349, 0.462), false);
      s.put('core_socket_ring', 0, 0.162, 1.57, 180, 1.09);
      s.put('zFilm_bearing', 0, 1.914, 1.57);
      // Keep the grain at parcel scale as the inspection stand receives it.
      const center = -3.157 + 1.929 * run + 2.798 * seat;
      core(s, 0, 0.832 + 0.298 * seat + 0.526 * sin(PI * seat), center, 0.306);
      s.fx('arc', 0, 0.472, 1.57, 0.037, sin(PI * seat), 0, 0.623, center - 1.57);
      s.fx('ripple', 0, 0.452, 1.57, 1.257, seat);
      s.aim(0, 1.05 + 0.31 * seat, -0.639 + 1.748 * seat, 6.094, 149 + 12 * u, 18 - 9 * u, 46);
      break;
    }
    case 'z-task-light':
    case 'z-turning': {
      const lit = s.art === 'z-task-light';
      const pause = lit ? 0 : beat(u, 0.171, 0.559);
      s.put('zFilm_lathe', 0, 0, 0);
      s.put('zFilm_spindle', 0, 1.428, 0, 0, 1, (lit ? 229 : 65) * t * (1 - 0.71 * pause));
      for (const d of both) {
        if (!lit)
          freightHand(
            s,
            'glove',
            d * (0.474 + 0.161 * pause),
            1.467 - 0.033 * pause,
            0.174 + 0.316 * pause,
            180 + d * 48,
            0.798,
            11
          );
        for (let j = 0; j < 5; j++)
          s.box(-0.231 + 0.1 * j, 4.254, d * 1.91, 0.081, 0.085, 1.34, paper, 1 - beat(u, 0.1 * j, 0.1 * j + 0.131));
      }
      if (lit) {
        s.fx('sparks', -0.529, 1.331, 0.253, 0.37, 0.812, -0.09, -0.161, 0.094);
        s.fx('glow', 0.53, 2.219, 0.004, 0.361, 0.816);
        s.aim(0, 1.591 - 0.14 * u, 0, 5.94 - 2.387 * u, 29, 16);
        s.night(0.245 + 0.751 * beat(u, 0.181, 0.54));
      } else {
        s.fx('flash', -0.61 + 1.25 * pause, 1.495, 0.087, 0.124, 0.78);
        s.aim(-0.39 + 0.644 * u, 1.44, 0.128, 1.321 + 1.144 * pause, 37 - 24 * u, 13);
        s.night(0.723);
      }
      break;
    }
    case 'z-first-wheels': {
      // Leave the roof mount off the Technical. Each rolling axle stays
      // planted while the body takes its weight from the jacks.
      const settle = beat(u, 0.159, 0.731),
        k = 3.071,
        lift = -0.207 + 0.233 * settle;
      s.put('unit:rustborn:scout:body', 0, lift, 0, 90, k);
      for (const front of [false, true]) {
        const rim = front ? 0.192 : 0.218,
          x = (front ? 0.382 : -0.372) * k;
        s.put(front ? 'unit:rustborn:scout:axle1' : 'unit:rustborn:scout:axle0', x, rim * k, 0, 90, k, 0);
        for (const d of both) link(s, [x, rim * k, 0.74 * d], [x * 0.764, lift + 1.018, 0.598 * d], 0.113, metal);
      }
      for (const d of both) s.box(d * 0.542, 0.188, 0, 0.172, 0.382, 1.643, red);
      s.fx('dust', 0.441, 0.023, 0.651, 0.886, sin(PI * settle), 0.483);
      s.aim(0.065, 0.832 + 0.091 * settle, 0, 5.438, 31 - 17 * u, 9);
      break;
    }
    case 'z-struck': {
      desk(s);
      s.put('zFilm_manifest', 0, 1, 0);
      const cross = beat(u, 0.096, 0.54),
        key = beat(u, 0.603, 0.87);
      if (cross > 0.01) s.box(-0.464 + 0.417 * cross, 1.036, -0.286, 0.832 * cross, 0.012, 0.042, red, 0.34, 3);
      const tipX = -0.464 + 0.831 * cross + 0.403 * key;
      const tipZ = -0.288 + 0.102 * key;
      const tipY = 1.041 + 0.049 * key + 0.128 * sin(PI * key);
      // A red stylus clears the paper before the clerk touches the second key.
      const grip: V = [tipX + 0.042, tipY + 0.132 * (1 - key), tipZ - 0.011];
      if (key < 1) link(s, [tipX, tipY, tipZ], grip, 0.023, red);
      freightHand(s, 'clerk', ...grip, -21, 0.656, 22);
      s.aim(-0.147 + 0.486 * u, 1.014, -0.07, 1.682 - 0.313 * u, 8, 61);
      break;
    }
    case 'z-already-up': {
      const y = 3.6 + 2.92 * beat(u);
      for (const d of both) {
        s.box(d * 2.161, y, 0, 2.641, 0.335, 4.371, iron);
        for (let j = 0; j < 5; j++) s.box(d * (0.34 + j * 0.672), y - 0.231, -1.702, 0.11, 0.124, 4.315, metal);
        link(s, [d * 1.269, y - 0.131, 0.43], [d * 1.269 + 0.358 * sin(2 * t), y - 1.893, 0.416], 0.162, rust);
      }
      for (let j = -5; j <= 5; j++) s.box(j * 0.148, y, 0.296, 0.049, 0.119, 2.342, iron);
      marshal(s, -0.773, y + 0.181, 0, 90, { pitch: 57, tilt: 12, scale: 0.627 });
      s.aim(0, y - 0.228, 0.23, y - 0.947, -12, -71 + 12 * u);
      break;
    }
  }
}

function canal(s: StoryStage) {
  const { u } = s;
  if (s.art === 'z-wash' || s.art === 'z-plate-glass') {
    const wide = s.art === 'z-wash',
      height = wide ? 0.46 + 3.17 * beat(u, 0.086, 0.657) : 3.63 + 0.81 * u;
    s.water(0, 0.208, 0, 42, 37);
    for (const d of both) {
      homes(s, 5.471 * d, 0.228, -0.3, 0, 1.051);
      if (height > 1.136) {
        s.fx('rain', d * 2.17, height - 0.834, 0.991, 0.128, 0.81, 0.08, 1.054 - height, 0.07, d);
        s.fx('ripple', d * 2.17, 0.225, 0.991, 0.812, 0.72, 0, 0, 0, d);
      }
    }
    const yaw = -4 * beat(u),
      tilt = 3 * sin(u * PI);
    s.put('campaign_hall_base_ironbloom_laundry', 0, height, 0, yaw, 0.542, 0, tilt);
    s.put('zFilm_laundry', 0, height, 0, yaw, 1, 0, tilt);
    if (wide) s.aim(0, 2.084 + 0.551 * height, 0, 13.703 - 0.554 * u, 19 - 21 * u, 9 - 10 * u);
    else {
      // A second street passing the windows faster than the floating shop.
      const h = 1.94 + 5.13 * u;
      s.box(0, h, 2.86, 10, 0.279, 1.4, iron, 0, 0, 0, 7);
      for (const d of both) lamp(s, 2.02 * d, h + 0.137 + d * 0.248, 2.624);
      for (let i = -3; i <= 3; i++)
        s.box(0.823 * i, h + 0.182 + i * 0.101, 2.91, 0.541, 0.031, 0.091, paper, 0.35, 0, 0, 7);
      s.aim(-0.37, height + 0.883, 1.715, 3.084, -36 + 19 * u, 11);
    }
    return;
  }
  const close = s.art === 'z-coat',
    burn = close ? beat(u, 0.181, 0.638) : 1;
  lamp(s, 0, 0, 0, false);
  s.put('zFilm_coat', 0, 2.805, 0);
  s.fx('glow', 0, 2.811, 0.395, 0.325 * burn + 0.028, 0.98);
  s.fx('flash', 0, 2.811, 0.354, 0.097 * burn + 0.021, 0.84);
  s.fx('smoke', 0.064, 2.868, 0.361, 0.164, 0.493 * sin(PI * burn), 0.051, 0.098);
  if (close) {
    freightHand(s, 'clerk', 0.551 - 0.393 * burn, 2.613 + 0.144 * burn, 0.441 - 0.079 * burn, -94, 0.789, -17);
    s.aim(0.119, 2.751, 0.329, 1.65 - 0.78 * u, 18 - 32 * u, 1);
  } else {
    s.box(3, 0.056, -4, 6.5, 0.11, 4.7, metal);
    for (const d of both) {
      s.box(3 + 3.17 * d, 0.176, -4, 0.173, 0.148, 4.876, rust);
      s.fx('spray', 3 + 2.81 * d, 0.236, -3, 1.293, 0.953, -d * 0.594, 0.663, 0.1, d);
    }
    s.put('modularClinicBlock', 4, 5.078 + 8.08 * u, -4, 7, 2.107, 4);
    s.aim(1.96, 2.018, -1.684, 7.414 + 2.785 * u, -12, 9 + 4 * u);
  }
}

function roots(s: StoryStage) {
  const { u } = s;
  s.night(0.854);
  if (s.art === 'z-platforms') {
    s.water(0, 0.218, 0, 42, 37);
    for (let i = -7; i < 8; i++) {
      const x = i * 1.73,
        z = 0.131 * i * i - 2.37;
      s.box(x, 0.418, z, 1.389, 0.416, 1.572, iron);
      s.box(x, 0.648, z, 1.271, 0.049, 1.462, glass);
      const on = i < 6 || u < 0.35;
      lamp(s, x, 0.677, z, on, 0.61);
      if (on && i % 3 === 0) s.fx('ripple', x, 0.241, z, 0.978, 0.51, 0, 0, 0, i);
    }
    s.aim(-2.425 + 8.24 * u, 0.39, -0.721, 12.64, 9 + 14 * u, 63);
    return;
  }
  if (s.art === 'z-junction') {
    s.put('core_socket_ring', 0, 0.211, 0, 180, 1.43);
    for (let i = 0; i < 40; i++) {
      const a = (PI * i) / 20;
      const point: V = [sin(a) * 9.5, 0.152, cos(a) * 9.5],
        end: V = [sin(a) * 1.46, 0.674, cos(a) * 1.46];
      link(s, point, end, 0.082, mint, 0.33);
      trace(s, point, end, 0.071, beat(u, 0.006 * i, 0.41 + 0.006 * i));
    }
    const h = 0.215 + 8 * beat(u, 0.492, 0.797);
    s.fx('beam', 0, 0.551, 0, 0.146, 0.978, 0, h, 0);
    s.fx('flash', 0, 0.714, 0, 1.614, 0.729 * beat(u, 0.38, 0.657));
    s.aim(0, 1.45, 0, 10.92 - 3.351 * u, 23 * u, 68 - 41 * u);
    return;
  }
  const white = s.art === 'z-white-run';
  hall(s, -6.56);
  s.water(0, 0.099, 0, 18, 18);
  s.fx('mist', 0, 0.132, 0.127, 3.56, 0.367, 0.511);
  s.fx('bubbles', 0.713, 0.093, -1.773, 1.809, 0.722, 0.041, 0.387);
  for (let i = -6; i <= 6; i++) s.box(0, 0.249, 1.014 * i, 3.475, 0.182, 0.226, iron);
  for (const d of both) {
    s.box(1.379 * d, 0.37, 0, 0.089, 0.149, 13.72, metal);
    let root: V = [d * 2.006, 0.39, -6];
    for (let i = 1; i <= 16; i++) {
      const a = 1.186 * i,
        z = 0.75 * i - 6;
      const point: V = [d * (1.774 * (1 - beat(i, 1, 8)) + 0.292 * cos(a)), 0.632 + 0.202 * d * sin(a), z];
      link(s, root, point, 0.143, mint, 0.611);
      if (white) link(s, root, point, 0.179, ice, 1, beat(u * 18, i - 1, i + 1));
      root = point;
    }
  }
  if (white) {
    const z = -3.826 + 7.49 * u;
    s.fx('bubbles', 0.336, 0.526, z, 1.061, 0.879, 0.141, 0.361, 0.176);
    s.fx('flash', 0, 0.636, z, 0.32, 0.624);
    s.aim(0.11, 0.693, z, 2.084, 32 - 46 * u, 24);
  } else s.aim(0, 0.963, 2.228 - 5.018 * u, 6.56, -15 + 24 * u, 16 + 14 * u);
}

function machineFailure(s: StoryStage) {
  const { u, t } = s;
  hall(s, -5.44);
  s.night(0.476);
  s.put('core_socket_ring', 0, 0.151, 0, 180, 0.979);
  const spin = s.reduced ? 0 : t * 99;
  switch (s.art) {
    case 'z-oval': {
      // A squeezed race, with each roller moving along the deformed track.
      const flat = beat(u, 0.044, 0.857);
      for (let i = 0; i < 36; i++) {
        const a = (i * PI) / 18;
        const x = 1.5 + 0.235 * flat,
          y = 1.5 - 0.238 * flat;
        s.box(
          x * cos(a),
          1.921 + y * sin(a),
          0,
          0.291,
          0.164,
          0.336,
          gold,
          0,
          0,
          0,
          90 + Math.atan2(x * sin(a), y * cos(a)) / deg
        );
        if (i % 3 === 0) {
          const b = a + spin * deg;
          s.box(x * cos(b), 1.922 + y * sin(b), 0.19, 0.081, 0.081, 0.092, paper, 0.493);
        }
      }
      tack(s, -0.236, 0.384, 0.342, -18 + 53 * flat, 1.157, flat);
      s.aim(0, 1.647, 0.012, 6.182 - 1.144 * u, 18 - 15 * u, 12);
      break;
    }
    case 'z-spare': {
      const drop = beat(u, 0.356, 0.694);
      const pull = beat(u, 0.088, 0.427);
      tack(s, 0.219, 0.374, 0.764, -42, 1.193, 1 - pull, false, 0, (grip) => {
        link(s, [-0.868, 0.413, 1.152], grip, 0.085, red);
        s.box(...grip, 0.135, 0.108, 0.148, gold);
      });
      s.put('zFilm_bearing', -0.54 + 0.54 * drop, 3.699 - 1.824 * drop, 0, 0, 1, 0, -55 * drop);
      if (u > 0.61) s.fx('sparks', -0.873, 0.459, 0.878, 0.842, 1 - beat(u, 0.833, 0.963));
      s.aim(-0.23, 0.978 + 0.741 * (1 - drop), 0.664, 3.431, 11, 15);
      break;
    }
    case 'z-true': {
      s.put('zFilm_bearing', 0, 1.914, 0, 0, 1, 0, s.reduced ? 0 : 360 * beat(u, 0.004, 0.818));
      core(s, 0, 1.914, 0.086, 1.421);
      const reach = beat(u, 0.613, 0.96);
      s.box(-1.31, 1.821, 0.342, 0.051, 0.185, 0.115, paper);
      const mount = -2.696 + 0.618 * reach;
      s.put('unit:ironbloom:engineer:toolR', mount, 1.949, 0.272, 90, 1.472);
      s.put('zFilm_weldCuff', mount, 1.949, 0.272, 90);
      s.aim(-0.88 * reach, 1.876, 0.252, 5.59 - 2.603 * reach, 0, 1);
      break;
    }
    case 'z-teeth': {
      const burst = beat(u, 0.235, 0.453);
      s.put('zFilm_bearing', 0, 1.903, 0, 0, 1, 0, spin * 0.425);
      s.put('zFilm_wheel', 0.147, 2.132 + 0.582 * burst, -0.243 + 0.392 * burst, 0, 1.254, 13 * burst, -spin);
      link(s, [-0.643, 2.668, 0.421], [0.51, 2.718 + 1.136 * burst, 0.348], 0.061, red);
      if (burst > 0.065) {
        s.fx('sparks', 0.21, 3.281, 0.443, 1.525, burst);
        s.fx('lightning', -0.643, 2.668, 0.421, 0.042, 0.932, 1.153, 0.05 + 1.136 * burst, -0.073);
        s.fx('smoke', 0.264, 3.078, 0.268, 0.387, burst, 0.231);
      }
      s.aim(0.031, 3.06 + 0.215 * burst, 0.186, 2.216 + 0.941 * burst, -11, 4);
      break;
    }
    case 'z-third': {
      s.put('zFilm_bearing', -0.596, 1.409, -0.191, 0, 0.954, 42, 19);
      const listen = beat(u, 0.324, 0.838);
      tack(s, 0.478, 0.014, 1.718, 16 - 24 * listen, 1.721, 0.34 * listen, true);
      s.fx('snow', 0.039, 0.386, 0.142, 2.362, 0.521, 0.071);
      s.fx('mist', -0.133, 0.056, 0.377, 0.849, 0.665, -0.54);
      s.aim(0.244, 0.454, 1.618, 4.015 - 1.434 * u, -17, 16 - 9 * u);
      break;
    }
  }
}
function fault(s: StoryStage) {
  const { u } = s;
  switch (s.art) {
    case 'z-helio-stop': {
      desk(s);
      const check = beat(u, 0.183, 0.484) - beat(u, 0.682, 0.889);
      for (let i = 0; i < 9; i++) {
        const x = i * 0.293 - 0.71;
        s.put(i === 0 ? 'zFilm_helios' : 'zFilm_lever', x, 1, 0);
      }
      freightHand(s, 'clerk', -0.716, 1.509, 0.318 - 0.031 * check, -128, 0.698, 11);
      s.aim(-0.251 - 0.39 * u, 1.369, 0.166, 1.914 - 0.87 * u, 49 - 34 * u, 21);
      break;
    }
    case 'z-common-rail':
    case 'z-platforms':
    case 'z-white-run':
    case 'z-junction':
      roots(s);
      break;
    default:
      machineFailure(s);
  }
}

function stars(s: StoryStage) {
  s.night(0.536);
  s.put('zFilm_field', 0, 10, -13);
  s.put('zFilm_field', 0, 0.051, 0, 0, 1, -90);
  if (s.art === 'z-sign' || s.art === 'z-drop') s.put('zFilm_field', 0, 6, -7, 0, 0.52);
}
function neighborhood(s: StoryStage, x: number, y: number, z: number, scale: number, lights = 0) {
  s.put('zFilm_fragment', x, y, z, 0, scale);
  for (const d of both)
    for (const end of both) {
      const left = x + 1.934 * d * scale;
      if (end > 0) homes(s, left, y + 0.104 * scale, z + end * 1.37 * scale, 0, scale * 0.778);
      else
        s.put(
          d < 0 ? 'residentialFoundry' : 'cascadeApartments',
          left,
          y + 0.123 * scale,
          z - 1.586 * scale,
          0,
          scale * 0.928
        );
      if (end > 0)
        for (let j = 0; j < 5; j++) {
          const warmth = beat(lights * 10, j + (d + 1) * 2, j + 1 + (d + 1) * 2);
          if (warmth > 0.01)
            s.fx(
              'glow',
              left + 0.583 * (j - 2) * scale,
              y + 1.217 * scale,
              z + 2.812 * scale,
              0.486 * scale,
              warmth * 0.849,
              0,
              0,
              0,
              j + d
            );
        }
    }
}
function liftOff(s: StoryStage) {
  const { u, t } = s;
  switch (s.art) {
    case 'z-orbit': {
      const drift = beat(u);
      s.water(0, 0.123, 0, 42, 37);
      for (let i = -2; i <= 2; i++) {
        homes(s, 4.548 * i, 0.234 + drift * 3.787, -3, 0, 0.924);
        link(s, [i * 1.94, 2.723, 2.046], [i * 1.94 - 0.221, 9.062, 2.046], 0.093, gold);
      }
      s.box(0, 3.619, 2.046, 12, 0.152, 0.272, iron);
      s.aim(0, 4.426 + 0.916 * u, -0.364, 7.755 - 1.491 * u, -2 + 9 * u, 4);
      break;
    }
    case 'z-rifts': {
      s.water(0, 0.213, 0, 42, 37);
      for (let i = 0; i < 3; i++) {
        const a = i * 120 * deg;
        const d = 0.034 + 0.619 * beat(u, 0.118 * i, 0.726 + 0.094 * i);
        const x = d * sin(a + PI / 3),
          z = d * cos(a + PI / 3);
        s.put('zFilm_shelf', x, 0.891, z, 120 * i);
        const running = beat(u, 0.073 * i, 0.619 + 0.104 * i);
        const dx = 10.3 * running * sin(a),
          dz = 10.3 * running * cos(a);
        s.fx('trail', 0, 0.913, 0, 0.213 + 0.337 * running, 1, dx, 0, dz, i);
        s.fx('sparks', dx, 0.949, dz, 0.892, sin(PI * running), 0.112, 0.379, 0, i);
        for (let k = 1; k < 6; k++)
          homes(s, x + 6.37 * sin(a + (k * PI) / 9), 0.939, z + 6.37 * cos(a + (k * PI) / 9), i * 120 + 20 * k, 0.361);
        s.put(
          'campaign_tower_ironbloom_corner',
          x + 3.32 * sin(a + PI / 3),
          0.939,
          z + 3.32 * cos(a + PI / 3),
          i * 120,
          0.363
        );
      }
      s.aim(0, 0.92, 0, 17.52 + 5.698 * u, -14 + 31 * u, 57 + 14 * u);
      break;
    }
    case 'z-keels': {
      s.water(0, 0.195, 0, 42, 37);
      const height = 3.815 + 5.762 * beat(u);
      neighborhood(s, 0, height, 0, 1);
      for (let i = -3; i <= 3; i++) {
        const x = i * 1.172;
        const distance = height - 1.411;
        s.fx('spray', x, 0.197, 1.669, 1.089, 0.872, 0.176 * sin(t + i), distance, -0.173, i);
        s.fx('ripple', x, 0.214, 1.672, 1.647, 0.672, 0, 0, 0, i);
        s.fx('snow', x, height - 2.423, 1.689, 1.223, 0.66, 0.117, 0, -0.2, i);
      }
      s.aim(0, height * 0.778, 0.152, 14.941 + 3.351 * u, -24 + 23 * u, -6 - 7 * u, 45);
      break;
    }
    case 'z-third':
      machineFailure(s);
      break;
    case 'z-peel': {
      const gap = beat(u, 0.021, 0.772),
        height = 4.12 + 3.321 * gap;
      s.water(0, 0.157, 0, 42, 37);
      s.put('building:ironbloom:yard', -4, 0.244, -6, 26, 0.867);
      s.put('zFilm_fragment', 1, height, 6 + gap, 0, 1.211);
      s.put('zFilm_car', 1, height, 1.431 + gap);
      for (const d of both) {
        s.box(1 + 2.283 * d, height + 3.424, 6 + gap, 0.098, 0.036, 7, gold);
        link(s, [1 + 2.281 * d, height + 3.249, 1.312 + gap], [1 + 2.281 * d, 15, 1.312 + gap], 0.067, iron);
      }
      s.aim(0.31, 4.5 + u, 1.924, 19.768 - 2.73 * u, 33, 56 - 21 * u, 48);
      break;
    }
    case 'z-two-shores': {
      stars(s);
      s.put('zFilm_car', 0, 4, -3.014);
      const gap = 0.195 + 0.775 * beat(u);
      for (const d of both) {
        s.put('zFilm_fragment', d * (4 + gap), 4, 1.488);
        s.box((4.123 + gap) * d, 6.673, 1.511, 3.88, 0.125, 6.394, rust);
        for (const z of [-1, 4]) s.box((5.711 + gap) * d, 5.311, z, 0.134, 2.659, 0.134, iron);
        for (let j = 0; j < 4; j++) {
          const x = (2.789 + gap) * d,
            z = -0.369 + 1.116 * j;
          actor(s, j % 2 ? 'porter' : 'dispatch', x, 4, z, -d * 112, { look: d * beat(u) * 15 });
        }
      }
      s.aim(0, 4.925, 0.776, 11.958 - 2.335 * u, 7 - 15 * u, 22);
      break;
    }
    case 'z-warm-air': {
      stars(s);
      s.put('zFilm_fragment', 0, 5.012, 0);
      for (const x of [-2.17, -0.566, 0.286, 1.291]) s.put('viridian', x, 4.433, 2.671, 41 * x, 0.846, 154);
      s.fx('steam', -2.201, 3.117, 2.821, 0.633, 0.911, 1.775, 1.839, 0.241);
      s.fx('mist', -0.715, 5.156, 2.599, 1.528, 0.707, 1.431, 0.013, -0.162);
      s.put('nineTicket', -1.995 + 0.926 * u, 4.61 + 0.316 * sin(2 * t), 3.183, t * 52, 1, 25 * sin(t), 26);
      s.aim(-1.078, 4.272, 2.782, 4.928 - 1.06 * u, -22, 3);
      break;
    }
    case 'z-ring-once': {
      desk(s);
      s.put('zFilm_car', 0, 0.102, -3.143);
      for (const d of both) {
        const x = 0.29 + 0.098 * d;
        s.put('zFilm_call', x, 1, 0);
        s.fx('glow', x, 1.261, 0.054, 0.116, beat(u, 0.159 + d * 0.09, 0.311 + d * 0.087));
      }
      s.put('zFilm_freightBell', -0.143, 1, 0.184);
      s.aim(0.018 - 0.076 * u, 1.124, 0.167, 1.271 - 0.485 * u, 18 - 24 * u, 14);
      break;
    }
  }
}

function streetEnd(s: StoryStage) {
  const { u, t } = s;
  switch (s.art) {
    case 'z-winding': {
      const phase = 127 * t + 67 * Math.max(0, t - 2.245);
      s.put('zFilm_car', 0, 0, -2.64);
      for (const d of both) {
        s.box(d * 1.227, 1.996, 0.227, 0.083, 6, 0.089, metal);
        for (let j = -3; j < 5; j++) s.box(d * 1.527, 1.965 + j - ((phase / 180) % 1), 0.04, 0.316, 0.088, 0.127, rust);
      }
      s.put('zFilm_wheel', 0, 1.936, 0, 0, 1.147, 0, phase);
      s.put('zFilm_wheel', 0.642, 0.441, 0, 0, 0.457, 0, -phase * 2.506);
      s.aim(0.371 - 0.265 * u, 1.426 + 0.283 * u, 0.11, 3.773, 24 - 20 * u, 6);
      break;
    }
    case 'z-car-stop': {
      const stop = beat(u, 0, 0.304),
        open = beat(u, 0.367, 0.744);
      s.put('zFilm_car', 0, stop, 0);
      for (const d of both) s.put('zFilm_panel', d * (1.25 + 2.513 * open), stop, 1.53);
      frontage(s, 0, 10, 180, 1, 'monorailStation');
      s.box(0, 0.945, 7.446, 12, 0.213, 11.782, metal);
      for (let i = 0; i < 5; i++) lamp(s, 1.61 * i - 3.337, 1.052, 6.123);
      s.aim(0, 1.469 + stop, 1.874 + open * 4.34, 2.832 + open * 2.419, 180, 3, 56);
      break;
    }
    case 'z-check-in': {
      s.box(0, 0.621, 0, 3.371, 0.157, 0.925, glass);
      frontage(s, 0, -2.67, 0, 0, 'monorailStation');
      s.put('traceFieldRadio', 0.081, 0.789, -0.021, -13, 0.636);
      for (const x of [-0.197, -0.062]) s.fx('glow', x, 0.991, -0.06, 0.056, 0.677 + 0.172 * sin(9 * t));
      s.aim(0.036, 0.841, 0.078, 1.84 - 0.66 * u, 2 + 23 * u, 17);
      break;
    }
    case 'z-sign': {
      stars(s);
      s.box(0, 2.33, 0, 0.14, 4.653, 0.159, metal);
      s.box(0, 4.102, 0, 4.111, 1.052, 0.171, rust);
      s.box(0, 4.102, 0.111, 3.923, 0.926, 0.062, iron);
      s.box(-0.109, 4.102, 0.167, 3.131, 0.104, 0.081, paper, 0.53);
      for (const d of both) link(s, [1.573, 4.102, 0.169], [0.938, 4.102 + d * 0.349, 0.169], 0.112, paper, 0.696);
      s.aim(-0.396 + 0.676 * u, 4.125, 0, 5.465 - 1.421 * u, 19, -23);
      break;
    }
    case 'z-drop': {
      stars(s);
      s.box(0, 5.897, 4.997, 6.232, 0.222, 10, iron);
      for (let j = 0; j < 5; j++) s.box(0, 6.021, 0.781 + j * 2, 0.161, 0.022, 1.139, paper);
      for (const d of both) link(s, [d * 2.84, 6.63, 6], [d * 2.977, 6.461, -0.466], 0.119, metal);
      s.aim(0, 6.367, 1.482 - 1.691 * u, 8.212 - 2.197 * u, 0, 16);
      break;
    }
    case 'z-vesper':
      // Hand the lens to the world camera. The Yard below is the actual
      // district, with the polar shelf and three cuts in its orbiting backdrop.
      s.orbit(s.reduced ? 0.872 : beat(u, 0, 0.94));
      break;
    case 'z-neighbor': {
      stars(s);
      neighborhood(s, -1.197 + 2.152 * u, 8.621 + 0.491 * u, -1, 1, beat(u, 0.156, 0.881));
      s.box(0, 6.023, 7.276, 9, 0.292, 3.322, iron);
      lamp(s, -4.182, 6.18, 5.824);
      s.aim(0, 8.169, -0.532, 15.251 - 1.637 * u, -7, -3);
      break;
    }
  }
}

// The lights describe the same four spiral arms through the inspection
// window and from the other side of the ice. Embed a few exposed veins.
function polarIce(s: StoryStage, cy: number, cz: number, scale: number, rotation: number) {
  for (let arm = 0; arm < 4; arm++)
    for (let j = 1; j <= 27; j++) {
      const a = rotation * deg + j * 0.298 + (arm * PI) / 2;
      const radius = (0.132 + 0.124 * j) * scale;
      const x = cos(a) * radius,
        y = cy + sin(a) * radius,
        z = cz + 0.271 * sin(a * 3);
      if (j % 5 === 0) s.put('voltaic', x, y, z, a / deg, 0.132 * scale, 29, j * 7);
      s.fx('flash', x, y, z + 0.027, 0.052 * scale, 0.658);
    }
}
function windowOnIce(s: StoryStage) {
  const { t } = s;
  stars(s);
  polarIce(s, 2.13, -2, 0.672, 5 * t);
  s.fx('snow', 0, 1.186, -1.427, 1.223, 0.351, 0.192);
  s.put('zFilm_porthole', 0, 2.13, 0, 0, 1, 90);
  for (const d of both) {
    s.box(3.074 * d, 2.12, 0, 3.613, 5, 0.209, iron);
    s.box(0, 2.13 + 2.672 * d, 0, 3.347, 2.794, 0.216, iron);
  }
  s.box(0, 0.846, 0.212, 3.364, 0.145, 0.744, metal);
  for (let i = 0; i < 6; i++) {
    const x = 0.136 * i - 0.391;
    s.put('zFilm_sample', x, 0.916, 0.358, 6 * i, 0.933 + 0.076 * (i % 3));
  }
}
function research(s: StoryStage) {
  const { u, t } = s;
  stars(s);
  switch (s.art) {
    case 'z-under-pool': {
      const y = 10.06;
      s.put('zFilm_fragment', 0, y, 0, 0, 1.217);
      for (const d of both)
        for (const z of [-0.72, 0.72]) link(s, [d * 2.901, y - 0.218, z], [d * 0.916, 5.342, z], 0.055, metal);
      s.put('reclaimSporeLab', 0, 3.511, 0, 0, 1.314);
      s.put('campaign_hall_chapter_glassbone_highBoard', 0, y + 0.087, 0, 0, 0.567);
      s.put('zFilm_porthole', 0, 4.916, 1.497, 0, 0.469, 90);
      polarIce(s, 2.134, -1, 1.07, 6 * t);
      s.aim(0, 9.284 - 0.48 * u, 0, 22.364 - 1.718 * u, 24 - 31 * u, 19 - 26 * u);
      break;
    }
    case 'z-grain': {
      const split = beat(u, 0.179, 0.689);
      s.put('zFilm_bearing', 0, 7.193, -0.076, 0, 0.973, 22 * split, -27 * split);
      core(s, 0.321 * split, 7.154, 0, 1.493 - 0.973 * split);
      s.fx('sparks', 0.012, 7.154, 0.28, 0.943, sin(PI * split));
      for (let i = 0; i < 23; i++) {
        const a = (2 * PI * i) / 23;
        s.fx(
          i % 3 ? 'arc' : 'trail',
          0,
          7.154,
          0.348,
          0.031,
          split,
          cos(a) * 3.121 * split,
          3.121 * split * sin(a),
          0.121,
          i
        );
      }
      s.aim(0.012, 7.233, 0.375, 2.356 + 2.718 * split, 0, 4);
      break;
    }
    case 'z-dark-center': {
      polarIce(s, 6.188, -1.32, 1.451, 2 * t);
      for (let j = 0; j < 6; j++)
        link(
          s,
          [-2 + 0.36 * j, 5.529 + 0.133 * j, 0.22],
          [-1.651 + 0.36 * j, 5.676 + 0.133 * j, 0.211],
          0.109,
          ice,
          0.621
        );
      const size = 0.118 + 0.383 * beat(u);
      core(s, 0.148, 6.314, 0.172, size * 1.427);
      s.fx('mist', 0.342, 5.927, -0.453, 0.617, 0.579, 0.3);
      s.aim(0.046, 6.219, 0.097, 3.181 - 1.296 * u, -16 + 21 * u, 7);
      break;
    }
    case 'z-test': {
      const height = 0.548 + 11.065 * beat(u, 0.089, 0.904);
      s.box(0, 0.324, 0, 5.02, 0.622, 4.274, metal);
      for (const d of both) for (const z of [-1.773, 1.773]) s.box(2.182 * d, 0.71, z, 0.104, 0.34, 0.108, gold);
      s.put('alleyRepairYard', 0, height, 0, -22 * u, 2.048, 0, 4 * u);
      s.fx('dust', 0.43, 0.652, 0.105, 1.557, sin(PI * beat(u)), 0.547);
      s.fx('arc', 0.338, 0.614, 0.126, 0.047, 0.761, 0.107, height - 0.466, 0.136);
      s.aim(0, height * 0.884 + 1.45, 0, 10.89 + 3.311 * u, 12, -4 - 22 * u);
      break;
    }
  }
}
// Both halves of the egg share a pivot. The yolk is in the kitchen's
// frame until it leaves the tongs, then falls under gravity into the bowl.
function egg(s: StoryStage, x: number, y: number, z: number, scale: number, crack = 0) {
  for (const d of both)
    s.put(
      'zFilm_egg',
      x + d * 0.067 * crack * scale,
      y + 0.013 * crack * scale,
      z,
      0,
      scale,
      0,
      d * (-90 + 37 * crack)
    );
}
function breakfast(s: StoryStage) {
  const { u, t } = s;
  const bank = s.art === 'z-bank' ? 17 * sin(PI * beat(u, 0.16, 0.89)) : 0;
  if (s.art === 'z-sink') s.put('zFilm_gingham', 0, 1.341, -2.182, 0, 1.948);
  else s.put('zFilm_gingham', 0, 1.377, -0.731, 0, 1, 0, bank);
  switch (s.art) {
    case 'z-drawer': {
      const open = beat(u, 0.141, 0.711),
        z = -0.15 + 0.475 * open;
      s.box(0, 0.556, -0.564, 1.506, 1.052, 0.884, glass);
      s.put('zFilm_drawer', 0, 0, z);
      s.put('zFilm_gingham', 0, 0.937, z, 0, 0.224, -90);
      egg(s, 0, 0.999, z, 1.846);
      s.aim(0, 0.976, z, 1.432 - 0.466 * u, -12, 39 + 21 * u);
      break;
    }
    case 'z-breakfast': {
      desk(s);
      const crack = beat(u, 0.16, 0.512);
      const fall = beat(u, 0.461, 0.657);
      egg(s, 0, 1.421, 0, 1.488, crack);
      for (const d of both) link(s, [d * 0.56, 1.657, -0.141], [d * (0.068 + 0.088 * crack), 1.432, 0], 0.023, metal);
      if (u > 0.426) s.put('zFilm_yolk', 0, 1.394 - 0.308 * fall * fall, 0, 0, 1.267);
      s.put('zFilm_bowl', 0, 1, 0);
      if (fall > 0.779) s.put('zFilm_white', 0, 1.065, 0, 0, beat(fall, 0.779, 1));
      s.aim(0, 1.292 - 0.119 * fall, 0, 1.04 - 0.247 * u, 17 - 21 * u, 14 + 24 * fall);
      break;
    }
    case 'z-sink': {
      const lurch = beat(u, 0.192, 0.313) - 0.431 * beat(u, 0.352, 0.821);
      s.put('zFilm_sink', 0, 0, 0);
      const brace = beat(u, 0.161, 0.333);
      const bend = 8 + 22 * lurch;
      const y = 1.257 - 0.213 * brace,
        z = -0.674 + 0.239 * brace;
      // Both palms land on the rear lip and stay there as the researcher
      // rebounds. The magnifier hangs from the same temple hinge as the head.
      actor(s, 'clerk', 0, 0, -0.918, 0, { bend, nod: 13, left: [-0.391, y, z], right: [0.402, y, z] });
      const lean = (bend + 0.8 * sin(2.6 * s.time - 0.918)) * deg;
      s.put(
        'zFilm_lens',
        0,
        0.92 + 0.732 * cos(lean),
        -0.918 + 0.732 * sin(lean),
        0,
        1,
        bend + 13 + 12 * sin(PI * lurch)
      );
      s.aim(0.031, 1.345 - 0.071 * lurch, -0.41, 2.065 - 0.412 * u, -24 + 11 * u, 11);
      break;
    }
    case 'z-bank':
    case 'z-gap': {
      const close = s.art === 'z-gap';
      const twist = close ? 0 : 23 * sin(PI * beat(u, 0.09, 0.91));
      const h = 1.434 + 0.005 * sin(2 * t);
      s.box(0, 1.01, 0, 2.54, 0.078, 1.319, glass, 0, 0, 0, bank);
      for (const d of both) {
        const x = d * 0.327 * cos(bank * deg),
          y = h + 0.327 * d * sin(bank * deg);
        link(s, [x, 1.035 + 0.327 * d * sin(bank * deg), 0], [x, y, 0], 0.039, rust);
        link(s, [x, y, 0], [x * 0.861, y - 0.027 * d * sin(bank * deg), 0], 0.021, gold);
      }
      // The outer hoop rides the chassis. The other two axes counter-rotate
      // while the dish holds its attitude and never acquires a support post.
      s.put('zFilm_gimbal', 0, h, 0, 0, 1.231, 82, bank);
      s.put('zFilm_gimbal', 0, h, 0, 38 + twist, 1.087, 58);
      s.put('zFilm_gimbal', 0, h, 0, 0, 0.923, 18 - twist);
      s.put('zFilm_bowl', 0, h - 0.077, 0);
      s.put('zFilm_white', 0, h - 0.012, 0);
      s.put('zFilm_yolk', 0.009, h + 0.009, 0, 0, 1.242);
      if (close) s.aim(0.124, h - 0.072, 0, 0.574 - 0.214 * u, 17, -18 + 7 * u);
      else s.aim(0, h - 0.016, 0, 1.458 - 0.184 * u, 12 - 19 * u, 34);
      break;
    }
  }
}

function trials(s: StoryStage) {
  const { u, t } = s;
  desk(s);
  hall(s, -3);
  switch (s.art) {
    case 'z-breakaway': {
      const buckle = beat(u, 0.373, 0.572);
      s.box(0, 1.914 - 0.473 * beat(u, 0.019, 0.475) + 0.321 * beat(u, 0.588, 0.861), 0, 1.282, 0.2, 1.034, iron);
      for (let i = 0; i < 4; i++) {
        const a = (i * PI) / 2;
        s.put(
          'zFilm_corner',
          0.749 * buckle * sin(a + PI / 4),
          1 + 0.129 * sin(PI * buckle),
          0.749 * buckle * cos(a + PI / 4),
          i * 90 - 13 * buckle
        );
        link(
          s,
          [0.102 * sin(a), 1.25, 0.102 * cos(a)],
          [0.14 * sin(a) + 0.621 * sin(a + PI / 4) * buckle, 1.087, 0.14 * cos(a) + 0.621 * cos(a + PI / 4) * buckle],
          0.031,
          red
        );
      }
      s.aim(0, 1.172, 0.12, 2.251 + 1.221 * buckle, -19, 21 + 21 * buckle);
      break;
    }
    case 'z-read-spin': {
      s.put('zFilm_case', 0, 1, 0);
      s.box(0.44, 1.091, 0.447, 0.068, 0.168, 0.068, iron);
      s.box(-0.66, 1.22, 0.435, 0.48, 0.476, 0.026, black);
      s.fx('beam', 0.614, 1.189, 0.464, 0.011, 0.994, -1.302, 0, -0.002);
      for (let i = 1; i <= 24; i++) {
        const a = i * 0.476 + 2 * t;
        s.fx('flash', -0.669 + 0.0077 * i * cos(a), 1.212 + 0.0077 * i * sin(a), 0.459, 0.011, 0.78);
      }
      const turn = 27 * sin(4 * t);
      s.put('zFilm_micrometer', 0.481, 1.19, 0.461, 0, 1, turn);
      freightHand(s, 'clerk', 0.548, 1.217, 0.471, -89, 0.736, 0, turn);
      s.aim(0.154 - 0.598 * u, 1.222, 0.481, 1.422 - 0.362 * u, 6, 8);
      s.night(0.704);
      break;
    }
    case 'z-root-eater': {
      const shrivel = beat(u, 0.217, 0.811);
      s.box(0, 1.026, 0, 2.81, 0.044, 1.716, [0.073, 0.221, 0.097]);
      for (let j = 0; j < 6; j++)
        for (let i = -6; i <= 6; i++)
          s.put(
            'zFilm_spore',
            i * 0.164,
            1.041,
            0.174 * j - 0.593,
            (i > 0 ? 180 : 0) + 19 * sin(t * 2 + i),
            0.47 + 0.187 * cos(i + j),
            -12 * j,
            (i > 0 ? 1 : -1) * 19 * shrivel
          );
      link(s, [0.32, 1.96, 0.021], [0, 1.144 + 0.709 * shrivel, 0.012], 0.087, ice, 0.546);
      s.aim(0, 1.477, 0.118, 1.441 - 0.366 * u, -13, 8);
      break;
    }
    case 'z-float': {
      const h = 1.227 + 0.196 * beat(u, 0.093, 0.717) + 0.015 * sin(t * 4);
      s.put('zFilm_cradle', 0, h, 0, 14 * u);
      s.put('zFilm_case', 0, h, 0, 14 * u);
      s.fx('ripple', 0, 1.016, 0, 0.612, 0.638);
      s.fx('glow', 0, 1.062, 0.124, 0.281, 0.613);
      s.aim(0, 1.313 + 0.142 * u, 0, 1.973, 23 - 26 * u, 4);
      break;
    }
    case 'z-invert': {
      s.put('zFilm_sink', 0, 0, 0.024);
      const turn = 180 * beat(u, 0.124, 0.738),
        a = turn * deg;
      s.put('zFilm_cradle', 0, 1.628 + 0.048 * cos(a), 0.048 * sin(a), 0, 0.764, turn);
      s.put('zFilm_case', 0, 1.628 + 0.048 * cos(a), 0.048 * sin(a), 0, 0.764, turn);
      // Turn about the line joining both wrists. Keeping that hinge fixed
      // prevents the hands crossing midway through the power-off test.
      actor(s, 'clerk', 0, 0, -0.761, 0, {
        nod: 14,
        bend: 13,
        left: [-0.435, 1.628, -0.026],
        right: [0.435, 1.628, -0.026],
      });
      egg(s, 0.638, 1.071, 0.274, 1.76);
      link(s, [-0.587, 1.667, -0.133], [-0.693 + 0.083 * sin(4 * t), 1.063, -0.124], 0.023, black);
      s.box(-0.691 + 0.081 * sin(t * 4), 1.081, -0.123, 0.081, 0.101, 0.076, black);
      s.aim(0, 1.57 - 0.071 * u, 0, 2.539, 19 + 17 * u, 17);
      break;
    }
  }
}

function secondShift(s: StoryStage) {
  const { u, t } = s;
  if (s.art === 'z-porthole' || s.art === 'z-another') {
    windowOnIce(s);
    if (s.art === 'z-porthole') s.aim(0, 1.981, 0.108, 4.239 - 1.128 * u, 12 - 16 * u, 8);
    else {
      const turn = beat(u, 0.661, 0.874);
      marshal(s, -1.077, 0, 1.314, 117 - 32 * turn, {
        scale: 0.756,
        look: 19 - 59 * turn,
        right: 21 + 72 * turn,
        pitch: -9,
      });
      s.aim(-0.413, 1.951, 0.499, 3.431, 12 - 24 * u, 4);
    }
    return;
  }
  hall(s, -4.83);
  switch (s.art) {
    case 'z-carry-sun': {
      for (const d of both) s.box(2.73 * d, 2.021, 0, 2.831, 4.067, 0.131, rust);
      s.box(0, 0.076, 0, 3.196, 0.139, 0.339, metal);
      runCase(s, 0.026, -1.84 + 3.091 * u, 0, 3.091 * u, true);
      s.aim(0, 1.256, -1.093 + 2.577 * u, 4.452, -24 + 17 * u, 12);
      break;
    }
    case 'z-look-up': {
      s.put('core_socket_ring', 0, 0.121, 0, 180, 0.781);
      const seat = beat(u, 0.039, 0.642);
      const caseY = 1.116 - 0.812 * seat;
      s.put('zFilm_case', 0, caseY, 0);
      for (let i = 0; i < 8; i++) {
        const a = (i * PI) / 4;
        const watch = beat(u, 0.373 + 0.038 * i, 0.596 + 0.034 * i);
        if (i === 0) {
          // The operator pulls down the hoist control. Tie both ends of the
          // lead to the moving parts so the cable stays taut as the case lands.
          marshal(
            s,
            -0.385,
            0,
            -1.621,
            0,
            { pitch: 21 - 84 * watch, left: 12, right: 81 - 48 * seat, scale: 0.677 },
            (grip) => {
              s.box(...grip, 0.112, 0.286, 0.089, red);
              link(s, grip, [0.39, 4.483, -0.869], 0.028, black);
            }
          );
          s.box(0.39, 4.483, -0.869, 0.151, 0.074, 0.18, metal);
          for (const side of both)
            link(s, [0.197 * side, 8.652, -0.051], [0.197 * side, caseY + 0.354, -0.051], 0.029, gold);
        } else marshal(s, -sin(a) * 2.39, 0, -cos(a) * 2.39, a / deg, { pitch: 21 - 84 * watch, scale: 0.654 });
      }
      s.fx('hologram', 0, 0.522, 0, 1.061, 0.815 * seat);
      s.fx('ripple', 0, 0.334, 0, 0.999, seat);
      s.aim(0, 1.143, 0, 10.371 - 1.352 * u, 26 - 13 * u, 64 + 11 * u);
      break;
    }
    case 'z-batch': {
      s.box(0, 0.41, 0, 1.919, 0.821, 9.071, iron);
      for (let i = 0; i < 9; i++)
        for (const d of both) s.put('zFilm_wheel', d * 0.42, 1.176, 3.622 - i * 0.938 + 0.451 * u, 0, 0.321, 0, 26 * t);
      for (let i = 0; i < 4; i++)
        marshal(s, 1.882, 0, 2.335 - i * 1.99, -64, {
          pitch: i ? -51 : -47 + 76 * beat(u, 0.177, 0.606),
          scale: 0.691,
        });
      s.aim(0.753, 1.241, 1.349, 4.821 - 1.264 * u, -19 + 16 * u, 11);
      break;
    }
  }
}
function pool(s: StoryStage) {
  switch (s.art) {
    case 'z-under-pool':
    case 'z-grain':
    case 'z-dark-center':
    case 'z-test':
      research(s);
      break;
    case 'z-drawer':
    case 'z-breakfast':
    case 'z-bank':
    case 'z-sink':
    case 'z-gap':
      breakfast(s);
      break;
    case 'z-breakaway':
    case 'z-read-spin':
    case 'z-root-eater':
    case 'z-float':
    case 'z-invert':
      trials(s);
      break;
    default:
      secondShift(s);
  }
}
function litCase(s: StoryStage, x: number, y: number, z: number, scale: number, radius: number) {
  s.put('zFilm_case', x, y, z, 0, scale);
  const a = s.reduced ? 0.83 : s.t * 2.477;
  const height = y + 0.447 * scale;
  s.fx('hologram', x, y + 0.351 * scale, z, 0.27 * scale, 0.573);
  s.fx('beam', x, height, z, 0.056, 0.936, radius * sin(a), radius * 0.316, radius * cos(a));
}
function avenue(s: StoryStage, progress: number) {
  street(s, 0.059);
  for (const d of both) {
    for (let i = -2; i <= 2; i++) {
      s.put(
        d < 0 ? 'campaign_tower_ironbloom_block' : 'campaign_tower_glassbone_block',
        6.111 * d,
        0.032,
        i * 4.611,
        -90 * d,
        0.57
      );
      if (progress * 5 > i + 2)
        for (const h of [1.756, 2.772, 4.231]) s.fx('flash', d * 4.035, h, i * 4.611, 0.827, 0.493);
    }
  }
}
function hospital(s: StoryStage) {
  const { u, t } = s;
  s.night(0.631);
  switch (s.art) {
    case 'z-free-plans': {
      desk(s);
      for (let i = -2; i <= 2; i++) {
        homes(s, i * 4.626, 0, -7);
        s.box(
          i * 4.626 + 1.629,
          4.966,
          -6.859,
          0.058,
          1.441,
          0.058,
          red,
          0.141 + beat(u, 0.137 * (i + 2), 0.137 * (i + 2) + 0.206)
        );
      }
      s.box(0, 1.023, 0, 1.538, 0.037, 1.025, paper);
      for (let i = 0; i < 3; i++) arc(s, 0, 1.051, 0, 0.162 + 0.11 * i, 0.023, glass, 20, 0.24);
      s.fx('beam', -0.68 + 1.36 * beat(u), 1.078, -0.551, 0.026, 0.922, 0, 0, 1.107);
      s.put('traceFieldRadio', 1.216, 1.089, 0.012, -11, 0.707);
      s.aim(0.01, 1.06, 0, 2.322 + 1.065 * u, 17, 61 - 36 * u);
      break;
    }
    case 'z-roof': {
      for (let i = -2; i <= 2; i++) homes(s, i * 4.673, 0, -5.61);
      s.box(0, 0.382, 0, 1.082, 0.768, 0.826, iron);
      const argue = 0.176 * sin(t * 2.917);
      const x = -0.697 + argue * 0.724;
      prism(s, -1.327, 0, 0, 72, {
        left: [x, 1.267, 0.314],
        nod: 7 + 31 * argue,
        turn: -4 + 19 * argue,
        calling: argue > 0.031,
      });
      s.put('nineTicket', x + 0.161, 1.312, 0.314, 0, 1, 11, 18);
      s.fx('rain', 0, 0.03, -0.614, 4.162, 0.731, -0.376);
      marshal(
        s,
        1.546,
        0,
        -0.338,
        -82,
        { scale: 0.701, right: 59 - 41 * argue, pitch: 8 - 21 * argue },
        ([gx, gy, gz]) => {
          s.put('nineTicket', gx - 0.177, gy + 0.058, gz, 0, 1, 11, -18);
        }
      );
      litCase(s, 0, 0.769, 0, 0.792, 1.235);
      s.aim(0.253 * cos(PI * u), 1.152, 0, 4.686 - 0.721 * u, 17 - 36 * u, 11);
      break;
    }
    case 'z-dark-side': {
      stars(s);
      s.planet(12, 7.414, -7.831, 11 * u, 10.04);
      for (const d of both) neighborhood(s, d * (7.561 - 3.609 * u), 8.063 + d * 1.231, -0.419, 0.684, 0.8);
      s.aim(0.24, 8.644, -1.27, 15.94 - 1.321 * u, -13, 7);
      break;
    }
    case 'z-vent': {
      frontage(s, 0, -1, 0, 0, 'modularClinicBlock');
      for (const h of [0.172, 0.726, 0.93, 1.131]) s.box(0, h, 0, 2.678, 0.091, 0.151, metal, 0, -3, 31);
      for (const d of both) s.box(d * 0.688, 0.419, 0, 0.14, 1.316, 0.167, iron);
      tack(s, 0.031, 0.21, -0.641 + 1.388 * beat(u), 8, 0.938, 0.093, true, 0.764);
      s.aim(0, 0.436, -0.26 + 0.951 * u, 1.763, -13, 3);
      break;
    }
    case 'z-heist': {
      const z = -0.713 + 3.991 * u;
      hall(s, -3.766);
      s.put('zFilm_porthole', 0, 1.597, -2.617, 0, 1, 90);
      s.put('zFilm_wheel', 1.996, 1.531, -1.511, 64, 1.19);
      for (const d of both) {
        s.box(1.095 * d, 1.354, 0.109, 0.213, 2.708, 0.186, iron);
        s.box(1.047 * d, 1.321, 0.221, 0.057, 2.537, 0.061, ice, 0.825);
      }
      tack(s, -0.218, 0, z, -4, 1.277, 0.124, true, 1);
      const cart = z - 0.979;
      link(s, [-0.151, 0.165, z - 0.227], [0.126, 0.168, cart + 0.396], 0.029, rust);
      s.box(0.198, 0.131, cart, 0.74, 0.096, 0.669, iron);
      for (const d of both) s.put('zFilm_wheel', 0.198 + d * 0.28, 0.119, cart + 0.218, 0, 0.107, 0, -276 * t);
      litCase(s, 0.198, 0.183, cart, 0.747, 1.224);
      s.aim(0.119, 0.506, z - 0.244, 3.268, -24 - 14 * u, 13);
      break;
    }
    case 'z-wake': {
      avenue(s, u);
      litCase(s, 0, 0.062, -4.755 + 6.52 * u, 1.259, 7);
      s.aim(0, 1.739, -2.821 + 5.338 * u, 10.215, -19 + 28 * u, 35);
      break;
    }
    case 'z-grounded': {
      frontage(s, 0, -2.4, 0, 0, 'modularClinicBlock');
      s.box(0, 0.189, -1.334, 7, 0.387, 2.269, metal);
      const stop = beat(u, 0.415, 0.648),
        lower = beat(u, 0.649, 0.857);
      prism(s, 0.516, 0.387, -0.711, -16, {
        left: [0.067, 1.361 + 0.558 * stop, -0.117],
        nod: 14,
        turn: -7 * stop,
        calling: stop > 0.27 && lower < 0.32,
      });
      tack(s, -0.941, 0, 0.071, 47, 1.168, 0, true, 0, (grip) => {
        if (lower < 0.91) link(s, grip, [-0.541, 0.126 + 0.366 * (1 - lower), 0.339], 0.026, metal);
      });
      litCase(s, -0.294, 0.038 + 0.37 * (1 - lower), 0.586, 0.841, 0.834);
      s.aim(0.053, 1.251 - 0.563 * lower, 0.114, 4.737 - 0.829 * u, 12, 4 - 4 * u);
      break;
    }
    case 'z-two-yards': {
      avenue(s, 0);
      s.put('building:ironbloom:yard', 0, 0.05, -10, 0, 1.146);
      s.put('building:glassbone:yard', 0, 0.05, 10, 180, 1.146);
      litCase(s, 0, 0.067, 0, 1.59, 6.144);
      s.fx('beam', 0, 0.711, 0, 0.093, 0.931, 0, 5.794, 0);
      s.night(0.436 - 0.396 * u);
      s.aim(0, 1.184, 0, 23.239 + 6.441 * u, 79 + 8 * u, 66 + 12 * u, 46);
      break;
    }
  }
}

export function fracture(s: StoryStage) {
  switch (s.id) {
    case 'last-mile':
      relay(s);
      break;
    case 'yard-1':
    case 'yard-2':
      machineShop(s);
      break;
    case 'yard-3':
      canal(s);
      break;
    case 'yard-4':
      fault(s);
      break;
    case 'yard-5':
    case 'yard-6':
      liftOff(s);
      break;
    case 'view':
      streetEnd(s);
      break;
    case 'after-pool':
      pool(s);
      break;
    case 'after-hospital':
      hospital(s);
      break;
  }
}
