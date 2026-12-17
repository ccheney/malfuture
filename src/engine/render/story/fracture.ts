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
  // Gentle continuous grade rising toward the far hilltop so lamps climb a real hill
  // and the avenue crests cleanly against skyline buildings rather than ending in void.
  const rise = (z: number) => Math.max(0, (8.5 - z) * 0.095);
  const slope = Math.atan(0.095) / deg;
  const midZ = -2.9;
  const midY = 0.035 + rise(midZ);
  s.box(0, midY - 0.079, midZ, 6.78, 0.158, 26.8, iron, 0, 0, slope);
  for (const d of both) {
    s.box(3.172 * d, midY + 0.094, midZ, 0.228, 0.188, 26.8, metal, 0, 0, slope);
    s.box(2.82 * d, midY + 0.015, midZ, 0.09, 0.016, 26.8, gold, 0, 0, slope);
  }
  for (let seg = 0; seg < 7; seg++) {
    const z = 8.5 - seg * 3.8;
    const y = 0.035 + rise(z);
    s.box(0, y + 0.015, z, 0.124, 0.01, 1.7, paper, 0.2, 0, slope);
  }
  for (const d of both) {
    for (const z of [-13.5, -6.5, 0.5, 7.5]) frontage(s, 5 * d, z, -90 * d, rise(z), 'transitArcade');
    for (let i = 0; i < 8; i++) {
      const z = 8 - i * 2.83;
      lamp(s, d * 2.853, 0.167 + rise(z), z, i + 0.3 < progress * 8.35);
    }
  }
  const crestY = rise(-16.5);
  for (const x of [-6.8, 0, 6.8]) homes(s, x, crestY, -17.8, 0, 1.08);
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
      for (const lx of [-6.85, 0, 6.85]) s.put('campaign_shop_chapter_glassbone_lockers', lx, 0, -4.53, 0, 1.09);
      s.box(0, 5.55, -2.2, 16.5, 0.36, 7.2, iron);
      for (const d of both) frontage(s, d * 6.755, -0.522, -90 * d, 0, 'campaign_tower_glassbone_arcade');
      s.fx('mist', 0, 0.054, -1.926, 2.381, 0.438, 0.38);
      for (let j = -6; j < 7; j++) {
        s.box(0.88 * j, 0.014, 0, 0.86, 0.028, 6.8, [0.29, 0.497, 0.39]);
        s.box(0.88 * j, 0.039, -1.6, 0.694, 0.031, 0.235, iron);
      }
      const x = -3.45 + 6.35 * u;
      // Stage Pell beside the far lockers (z=-2.55) while Prism strides across the foreground (z=+0.55)
      // so Prism and the Bell case pass cleanly in front of Pell's wings and relay housing with zero clipping.
      pell(s, 1.55, 0.248 + 0.077 * sin(t * 2), -2.55, -26, { turn: 38 * beat(u), fan: beat(u, 0.3, 0.7) });
      runCase(s, x, 0.55, 90, x + 3.45);
      s.aim(0.42 * x + 0.35, 1.18, -0.42, 6.85 - 1.25 * u, 9 - 16 * u, 9);
      s.night(0.49);
      break;
    }
    case 'z-missing-route': {
      // Grounded cartographic plotting table inside the dispatch room instead of floating over roofs.
      hall(s, -6.2);
      s.box(0, 2.52, 0, 9.75, 5.04, 5.45, iron);
      for (const dx of [-4.65, 4.65]) for (const dz of [-2.5, 2.5]) s.box(dx, 2.55, dz, 0.38, 5.06, 0.36, metal);
      s.box(0, 5.18, 0, 9.72, 0.16, 5.42, black);
      s.box(0, 5.25, 0, 9.48, 0.05, 5.18, [0.16, 0.26, 0.31]);
      for (let i = -4; i <= 4; i++) s.box(i, 5.28, 0, 0.03, 0.016, 5.08, glass, 0.18);
      for (let i = -3; i <= 3; i++) s.box(0, 5.285, i * 0.697, 9.38, 0.016, 0.03, glass, 0.18);
      // Subtle low-relief district blocks on the plotting board so the newly found street reads as a city map.
      for (let i = -4; i <= 3; i++)
        for (let j = -2; j <= 2; j++) {
          const h = 0.055 + 0.045 * ((Math.abs(i * 5 + j * 3) % 3) * 0.5);
          s.box(i + 0.5, 5.28 + h * 0.5, j * 0.7 + 0.35, 0.62, h, 0.44, [0.22, 0.3, 0.35]);
        }
      const route: V[] = [
        [-4, 5.33, 1.4],
        [-2, 5.33, 1.4],
        [-0.17, 5.33, -1.4],
        [1.03, 5.33, -1.4],
        [2, 5.33, 0],
        [4, 5.33, 0],
      ];
      for (let i = 1; i < route.length; i++) trace(s, route[i - 1], route[i], 0.068, beat(5.4 * u, i - 1, i));
      // The luminous street is being plotted, so let the carriage
      // trace the dogleg instead of hovering a hand over the roofs.
      const edge = Math.min(route.length - 2, Math.floor(5.4 * u));
      const from = route[edge],
        to = route[edge + 1],
        fraction = beat(5.4 * u, edge, edge + 1);
      const cx = from[0] + fraction * (to[0] - from[0]),
        cz = from[2] + fraction * (to[2] - from[2]);
      s.put('zFilm_plotter', cx, 5.33, cz);
      for (const d of both) s.box(cx + 0.154 * d, 5.642, 0, 0.055, 0.081, 5.232, metal);
      for (const d of both) s.box(0, 5.581, 2.583 * d, 9.516, 0.196, 0.11, iron);
      s.fx('flash', cx, 5.346, cz, 0.153, 0.75);
      s.aim(-1.2 + 2.25 * u, 5.08, 0, 9.35, 24 - 17 * u, 48 + 17 * u);
      s.night(0.42);
      break;
    }
    case 'z-hushed': {
      // Underground Chitin filter-run tunnel (dark quarry rock & ribbed arches instead of Ironbloom arcades).
      s.box(0, 2.6, -4.4, 15.5, 5.6, 0.5, black);
      for (const d of both) {
        s.box(5.6 * d, 2.6, -0.625, 0.6, 5.6, 7.05, black);
        for (let r = -3; r <= 2; r++) {
          s.box(4.85 * d, 2.4, r * 1.45 - 0.5, 0.42, 4.9, 0.42, iron, 0, 0, 0, d * 8);
          s.put('spSandstoneOutcrop', 5.2 * d, 0, r * 1.6 - 0.6, r * 37, 1.55);
        }
      }
      for (let r = -3; r <= 1; r++) s.box(0, 4.65, r * 1.45 - 0.5, 10.6, 0.36, 0.45, iron);
      const hush = 1 - beat(u, 0.23, 0.591);
      for (let i = -6; i <= 6; i++) {
        const x = 0.72 * i;
        const midX = x + 0.28 * sin(i * 1.7);
        link(s, [x, 4.45, -3.4], [midX, 2.25, -2.85], 0.068, mint, 0.42 * hush);
        link(s, [midX, 2.25, -2.85], [x + 0.32 * cos(i), 0.12, -2.45], 0.056, mint, 0.34 * hush);
        s.put('zFilm_spore', x, 0, -2.35, i * 48, 0.95 + 0.36 * cos(i));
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
      s.night(0.76);
      break;
    }
    case 'z-passing-place': {
      // Extend canyon roadway cleanly into -Z so it never ends in void.
      street(s, 0.049);
      s.box(0, -0.03, -21, 6.78, 0.158, 16, iron);
      for (let i = 5; i <= 8; i++) s.box(0, 0.054, -2.9 * i, 0.124, 0.009, 1.64, paper, 0.2);
      for (const d of both) {
        s.box(3.172 * d, 0.143, -21, 0.228, 0.188, 16, metal);
        for (let j = -7; j <= 4; j++) {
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
      }
      const truckZ = 9 - 17 * u;
      roadVehicle(s, 'school', -1.62, 0.057, -7.86 + 14.17 * u, -90, 0.859, 0, 0, 14.17 * u);
      roadVehicle(s, 'pickup', 1.56, 0.057, truckZ, 90, 1, 0, 0, 17 * u);
      // Match z-surf continuity: the Bell case stays lashed on the Technical's rear chair rack.
      s.put('zFilm_case', 1.56, 2.108, truckZ + 1.151, 90, 0.756);
      for (const side of both) s.box(1.56, 2.388, truckZ + 1.151 + side * 0.193, 0.628, 0.022, 0.055, iron);
      s.fx('dust', 1.561, 0.172, truckZ + 1.73, 1.21, 0.688, 0, 0, 2.39);
      s.aim(0, 1.88, 1 - 2 * u, 16.4, 12, 59 - 26 * u, 48);
      break;
    }
    case 'z-surf': {
      s.water(0, 0.065, 0, 64, 56);
      s.box(0, 0.1, 2.3, 38, 0.21, 3.77, iron);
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
      s.water(0, 0.12, 0, 74, 70);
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
      s.put('unit:aurelia:skimmer', 0.55, 1.42, -7.25, 8, 1.85);
      s.put('zFilm_case', -0.45, 1.18, -6.75, 12, 0.82);
      const canopy = beat(u, 0.04, 0.34);
      for (const d of both) {
        marshal(s, d * 2.139, 1.139, 5.692, 180 + d * 27, { scale: 0.67, look: d * 22 * beat(u), tilt: -d * 5 });
        for (let i = 0; i < 7; i++) {
          const glow = beat(8 * u, i, i + 1);
          s.fx('trail', 2.728 * d, 1.136, -4.77 - i, 0.11, glow, 0, 2.35 * glow, 0, i);
          s.fx('glow', 2.728 * d, 1.242, -4.77 - i, 0.82, glow);
        }
        // Eleven-second golden roof framing the pier handoff.
        if (canopy > 0.01) s.box(2.728 * d, 3.45, -7.75, 0.12, 0.09, 6.2 * canopy, gold, 0.95 * canopy);
      }
      if (canopy > 0.01) {
        for (let k = -2; k <= 2; k++) s.box(0, 3.55, -7.75 + k * 1.25, 5.55 * canopy, 0.06, 0.14, gold, 0.88 * canopy);
      }
      s.put('campaign_plate_handover', 0, 1.142, -6.75, 0, 1.227);
      s.fx('shield', 0, 1.162, -6.95, 2.25, 0.55 * beat(u, 0.02, 0.32));
      s.fx('glow', 0, 2.45, -6.85, 5.1, 0.86 * canopy);
      s.aim(0, 2.151, 0.17, 16.89 - 2.49 * u, -61 + 22 * u, 26 + 7 * u, 45);
      s.night(0.524 - 0.452 * beat(u, 0.06, 0.31));
      break;
    }
    case 'z-small-courier': {
      s.water(0, 0.217, 0, 68, 60);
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
      // Frame the Yard entrance along the background wall visible at yaw 56.
      for (const z of [-4, 4]) frontage(s, -7.2, z, 90);
      frontage(s, 0, 8.2, 180);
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
      for (const x of [-6, 0, 6]) frontage(s, x, -9.2, 0, 0, 'campaign_tower_glassbone_arcade');
      const nod = 3 + 7 * beat(u, 0.321, 0.511) - 5 * beat(u, 0.66, 0.85);
      const turn = -4 + 7 * beat(u);
      // Keep the handset firmly in the Driver's left palm cleanly beside the ear so head turns never clip it.
      player(s, 'Driver', 0, 0.615, 0, 0, { nod, turn, left: [-0.348, 1.985, 0.108] });
      s.put('zFilm_receiver', -0.352, 2.008, 0.112, -16, 1, 5, -9);
      s.aim(0, 2.115, 0.135, 0.905 - 0.125 * u, 15 - 21 * u, 3, 46);
      break;
    }
    case 'z-tonnage': {
      desk(s);
      hall(s, -5.2);
      s.put('zFilm_scale', 0, 1, 0);
      s.put('zFilm_freightBell', -0.581, 1, 0.11, 0, 0.775);
      const pull = beat(u, 0.36, 0.84);
      // Hold the needle at full tonnage until the clerk lifts the top slip off the stack.
      s.put('zFilm_needle', 0, 1.124, 0.348, 0, 1, 0, 38 - 53 * pull);
      for (let j = 0; j < 33; j++)
        s.box(0, 1.239 + j * 0.019, 0, 0.671, 0.018, 0.453, j % 4 ? paper : metal, 0, 3 * sin(j) + 2 * u);
      const slide = 0.585 * pull;
      s.put('nineTicket', 0.05 + slide, 1.882 + 0.12 * slide, 0.081, 0, 1.28, 0, -5 * slide);
      freightHand(s, 'clerk', 0.27 + slide, 1.894 + 0.11 * slide, 0.045, -90, 0.724, 9);
      s.aim(0.11 + 0.22 * slide, 1.44, 0.09, 1.94, -15 + 21 * u, 14);
      break;
    }
    case 'z-deposit': {
      s.night(0.58);
      // Pre-flood Vesper flashback: use faction-neutral coastal arcade so historical architecture stays consistent.
      for (const x of [-6.8, 0, 6.8]) frontage(s, x, -2.9, 0, 0, 'campaign_tower_glassbone_arcade');
      s.fx('rain', 0, 0.02, -1.825, 1.612, 0.75, -0.313);
      const pay = beat(u, 0.27, 0.716),
        x = -0.22 + 0.35 * pay;
      actor(s, 'nim', -0.66, 0, 0, 84, {
        bend: 6 + 6 * pay,
        left: [x - 0.082, 1.178, 0.168],
        right: [-0.46, 0.96, -0.08],
        nod: 16 * (1 - pay),
      });
      player(s, 'Driver', 0.695, 0, 0.011, -79, { nod: 9 + 9 * pay, right: [0.305 - 0.085 * pay, 1.178, 0.178] });
      s.put('zFilm_fareTray', 0.027, 0, 0.098);
      s.put('zFilm_disk', x, 1.122, 0.173, 7, 0.489);
      s.aim(0.03, 1.38 - 0.155 * pay, 0.037, 2.26 - 0.91 * u, 4 - 15 * u, 13 + 7 * u);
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
      player(s, 'Driver', 0.431, 0.615, 0.946, 170, { turn: 21 * beat(u), bend: 4 * beat(u, 0.2, 0.85) });
      // Deterministic organic scatter clustered around the Driver's boots and open threshold.
      for (let i = 1; i <= 45; i++) {
        const h1 = Math.abs(sin(i * 12.9898 + 0.71)) % 1;
        const h2 = Math.abs(sin(i * 78.233 + 1.43)) % 1;
        const r = Math.sqrt(h1) * 0.72;
        const a = h2 * 2 * PI;
        s.put(
          'nineTicket',
          0.78 + r * cos(a) * 1.05,
          0.618 + 0.0025 * (i % 7),
          0.66 + r * sin(a) * 0.72,
          (i * 97 + h1 * 140) % 360,
          0.466
        );
      }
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
      striker(s, 8, 0, true, 0.05);
      s.aim(0, 1.48 + 1.55 * u, 6.4 - 11.4 * u, 7.6 - 1.15 * u, 2 - 4 * u, 8 - 6 * u);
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
    for (const z of [-2, 4]) frontage(s, -11.6, z, 90);
    for (const z of [-2, 4]) frontage(s, 11.6, z, -90);
  } else hall(s, -4);
  switch (s.art) {
    case 'z-receiving': {
      const run = beat(u, 0, 0.44),
        seat = beat(u, 0.421, 0.918);
      s.box(0, 0.016, -2.417, 11, 0.03, 0.238, paper, 0.16);
      striker(s, -3.053 + 1.929 * run, 1 - beat(u, 0.349, 0.462), false);
      s.put('core_socket_ring', 0, 0.162, 1.57, 180, 1.09);
      // Settle the outer bearing ring cleanly onto the inspection stand as the grain seats into its center.
      s.put('zFilm_bearing', 0, 2.07 - 0.156 * seat, 1.57);
      const center = -3.157 + 1.929 * run + 2.798 * seat;
      const coreY = 0.832 + 1.082 * seat + 0.44 * sin(PI * seat);
      core(s, 0, coreY, center, 0.34 + 0.36 * seat);
      s.fx('arc', 0, 0.472, 1.57, 0.037, sin(PI * seat), 0, coreY - 0.472, center - 1.57);
      s.fx('ripple', 0, 0.452, 1.57, 1.257, seat);
      s.aim(0, 1.28 + 0.56 * seat, -0.639 + 1.748 * seat, 6.094, 149 + 12 * u, 16 - 9 * u, 46);
      break;
    }
    case 'z-task-light':
    case 'z-turning': {
      const lit = s.art === 'z-task-light';
      const pause = lit ? 0 : beat(u, 0.12, 0.68);
      s.put('zFilm_lathe', 0, 0, 0);
      s.put('zFilm_spindle', 0, 1.428, 0, 0, 1, (lit ? 229 : 65) * t * (1 - 0.78 * pause));
      for (const d of both) {
        if (!lit)
          freightHand(
            s,
            'glove',
            d * (0.48 + 0.21 * pause),
            1.467 - 0.04 * pause,
            0.22 + 0.34 * pause,
            180 + d * 48,
            0.798,
            11
          );
        // Only dim the overhead shop lamps during z-task-light; keep them extinguished in z-turning.
        for (let j = 0; j < 5; j++)
          s.box(
            -0.231 + 0.1 * j,
            4.254,
            d * 1.91,
            0.081,
            0.085,
            1.34,
            paper,
            lit ? 1 - beat(u, 0.1 * j, 0.1 * j + 0.131) : 0
          );
      }
      if (lit) {
        s.fx('sparks', -0.52, 1.35, 0.14, 0.42, 0.88, -0.09, -0.14, 0.14);
        s.fx('glow', 0.53, 2.219, 0.004, 0.361, 0.816);
        s.aim(0, 1.591 - 0.14 * u, 0, 5.94 - 2.387 * u, 29, 16);
        s.night(0.245 + 0.751 * beat(u, 0.181, 0.54));
      } else {
        // Gleam travels along the freshly cut helix cleanly clear of the machinist's left gauntlet.
        s.fx('flash', -0.26 + 0.76 * pause, 1.495, 0.125, 0.115, 0.78);
        s.aim(-0.34 + 0.62 * u, 1.44, 0.128, 1.38 + 1.12 * pause, 37 - 24 * u, 13);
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
      for (const d of both) {
        s.box(d * 0.542, 0.188, 0, 0.172, 0.382, 1.643, red);
        s.box(d * 0.542, 0.025, 0, 0.34, 0.05, 1.82, iron);
      }
      s.fx('dust', 0.441, 0.023, 0.651, 0.886, sin(PI * settle), 0.483);
      s.aim(0.065, 0.832 + 0.091 * settle, 0, 5.438, 31 - 17 * u, 9);
      break;
    }
    case 'z-struck': {
      desk(s);
      s.put('zFilm_manifest', 0, 1, 0);
      const cross = beat(u, 0.08, 0.48),
        setDown = beat(u, 0.48, 0.62),
        key = beat(u, 0.62, 0.88);
      if (cross > 0.01) s.box(-0.464 + 0.417 * cross, 1.028, -0.302, 0.832 * cross, 0.006, 0.024, red, 0.26, 0);
      // Hold the red pencil through the strike, rest it neatly beside the clipboard, then depress key #2 (Triad).
      const penTip: V = [
        -0.464 + 0.831 * cross + 0.14 * setDown,
        1.032 + 0.025 * sin(PI * setDown) - 0.008 * setDown,
        -0.302 - 0.11 * setDown,
      ];
      const penTop: V = [
        penTip[0] + 0.045 + 0.13 * setDown,
        penTip[1] + 0.145 * (1 - setDown) + 0.014 * setDown,
        penTip[2] - 0.015 - 0.03 * setDown,
      ];
      link(s, penTip, penTop, 0.021, red);
      const press = beat(u, 0.78, 0.92);
      const handX = penTop[0] * (1 - key) + 0.78 * key;
      const handY = penTop[1] * (1 - key) + (1.105 - 0.028 * press) * key + 0.075 * sin(PI * key);
      const handZ = penTop[2] * (1 - key) + -0.212 * key;
      freightHand(s, 'clerk', handX, handY, handZ, -21, 0.656, 20);
      if (press > 0.05) s.box(0.78, 1.095 - 0.018 * press, -0.212, 0.11, 0.016, 0.045, gold, 0.82 * press);
      s.aim(-0.147 + 0.486 * u, 1.014, -0.07, 1.682 - 0.313 * u, 8, 61);
      break;
    }
    case 'z-already-up': {
      // Rising street underside viewed from below: concrete curbs, torn utility pipes and worker peering down through the grate.
      const y = 3.6 + 2.92 * beat(u);
      for (const d of both) {
        s.box(d * 2.18, y, 0, 2.58, 0.34, 4.6, iron);
        s.box(d * 1.06, y - 0.3, 0, 0.32, 0.26, 4.54, metal);
        for (let j = 0; j < 4; j++) s.box(d * (1.46 + j * 0.56), y - 0.24, -0.05, 0.11, 0.14, 4.42, metal);
        // Thin severed conduits & cables swaying softly under the lifted roadway.
        for (const k of [-0.6, 0.55]) {
          const sway = 0.22 * sin(2.1 * t + d + k);
          link(s, [d * 1.18, y - 0.24, k], [d * 1.18 + sway * 0.5, y - 1.15, k + 0.08], 0.036, rust);
          link(s, [d * 1.18 + sway * 0.5, y - 1.15, k + 0.08], [d * 1.18 + sway, y - 2.05, k - 0.04], 0.028, black);
        }
      }
      // Open drainage grate bars spaced wide enough to clearly read the worker peering down into the void.
      for (let j = -4; j <= 4; j++) s.box(j * 0.21, y, 0.22, 0.038, 0.1, 2.34, iron);
      for (const z of [-0.95, 1.38]) s.box(0, y, z, 1.85, 0.14, 0.14, metal);
      marshal(s, -0.68, y + 0.16, 0.18, 90, { pitch: 48, tilt: 10, scale: 0.66 });
      s.aim(-0.08, y - 0.18, 0.22, y - 1.15, -10, -68 + 12 * u);
      break;
    }
  }
}

function canal(s: StoryStage) {
  const { u } = s;
  if (s.art === 'z-wash' || s.art === 'z-plate-glass') {
    const wide = s.art === 'z-wash',
      height = wide ? 0.46 + 3.17 * beat(u, 0.086, 0.657) : 3.63 + 0.81 * u;
    s.water(0, 0.208, 0, 64, 56);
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
      // Framed plate-glass storefront pane: thin glowing reflections of our rising street & lamps
      // sweep upward faster across the glass without obstructing the spinning washers behind it.
      const glassZ = 1.84;
      s.box(0, height + 1.56, glassZ, 3.65, 0.07, 0.07, iron);
      s.box(0, height + 0.12, glassZ, 3.65, 0.07, 0.07, iron);
      for (const d of both) s.box(1.8 * d, height + 0.84, glassZ, 0.07, 1.37, 0.07, iron);
      // Luminous reflected street curb & passing center dashes gliding faster up the plate glass.
      const refY = height - 0.15 + 2.05 * u;
      for (let i = -3; i <= 3; i++) {
        const yDash = refY + i * 0.09;
        if (yDash > height + 0.18 && yDash < height + 1.5)
          s.box(0.5 * i, yDash, glassZ + 0.04, 0.42, 0.038, 0.016, ice, 0.78, 0, 0, 8);
      }
      for (const d of both) {
        const lampY = refY + 0.34 + d * 0.16;
        if (lampY > height + 0.22 && lampY < height + 1.48) {
          s.box(1.12 * d, lampY, glassZ + 0.04, 0.34, 0.052, 0.016, gold, 0.96, 0, 0, 8);
          s.fx('glow', 1.12 * d, lampY, glassZ + 0.06, 0.42, 0.68);
        }
      }
      s.aim(-0.28, height + 0.84, 1.72, 3.12, -32 + 18 * u, 9);
    }
    return;
  }
  const close = s.art === 'z-coat',
    burn = close ? beat(u, 0.181, 0.638) : 1;
  // Orient lamp post directly behind the coat so its overhang arm supports the coat collar from within.
  s.put('campaign_lamp_off', 0, 0, -0.511, -90, 1.42);
  s.put('zFilm_coat', 0, 2.805, 0);
  // Intact coat cloth patch burns open into the round hole of daylight during z-coat.
  if (close && burn < 0.96) {
    const patch = Math.max(0.01, 1 - burn);
    s.box(0, 2.805, 0.344, 0.21 * patch, 0.21 * patch, 0.022, [0.46, 0.19, 0.07]);
  }
  s.fx('glow', 0, 2.811, 0.395, 0.325 * burn + 0.018, 0.98 * burn);
  s.fx('flash', 0, 2.811, 0.354, 0.097 * burn + 0.015, 0.84 * burn);
  s.fx('smoke', 0.064, 2.868, 0.361, 0.164, 0.493 * sin(PI * burn), 0.051, 0.098);
  if (close) {
    freightHand(s, 'clerk', 0.551 - 0.37 * burn, 2.613 + 0.14 * burn, 0.445 - 0.065 * burn, -94, 0.789, -17);
    s.aim(0.119, 2.751, 0.329, 1.65 - 0.78 * u, 18 - 32 * u, 1);
  } else {
    s.box(3.2, 0.056, -4, 6.5, 0.11, 4.7, metal);
    for (const d of both) {
      s.box(3.2 + 3.17 * d, 0.176, -4, 0.173, 0.148, 4.876, rust);
      s.fx('spray', 3.2 + 2.81 * d, 0.236, -3, 1.293, 0.953, -d * 0.594, 0.663, 0.1, d);
    }
    // Keep the departing clinic visibly ascending into the sky above its empty foundation pad.
    const lift = beat(u, 0.04, 0.96);
    s.put('modularClinicBlock', 3.4, 1.85 + 4.85 * lift, -4.1, 7, 1.85, 4 + 4 * lift);
    s.fx('dust', 3.2, 0.25, -4, 2.2, 0.75 * (1 - 0.5 * lift), 0.15, 0.45);
    s.aim(1.75, 2.65 + 1.45 * lift, -1.85, 8.9 + 1.75 * u, -10, -2 - 11 * lift, 45);
  }
}

function roots(s: StoryStage) {
  const { u } = s;
  s.night(0.854);
  if (s.art === 'z-platforms') {
    s.water(0, 0.218, 0, 64, 56);
    for (let i = -7; i < 8; i++) {
      const x = i * 1.73,
        z = 0.131 * i * i - 2.37;
      s.box(x, 0.418, z, 1.389, 0.416, 1.572, iron);
      s.box(x, 0.648, z, 1.271, 0.049, 1.462, glass);
      // Switch individual platform lamps off inside the active camera frame on cue ("you could still turn each light off").
      const on = i < 1 || u < 0.52 + (i - 1) * 0.065;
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
    const burst = beat(u, 0.44, 0.797);
    if (burst > 0.01) s.fx('beam', 0, 0.551, 0, 0.146, 0.978 * burst, 0, 0.3 + 8 * burst, 0);
    s.fx('flash', 0, 0.714, 0, 1.614, 0.729 * beat(u, 0.38, 0.657));
    s.aim(0, 1.45, 0, 10.92 - 3.351 * u, 23 * u, 68 - 41 * u);
    return;
  }
  const white = s.art === 'z-white-run';
  // Submerged dark concrete seawall & quarry pilings instead of lit dry shopping arcades under the sea.
  s.box(0, 2.2, -7.2, 22, 5.2, 0.6, black);
  for (let p = -5; p <= 5; p++) s.box(p * 2.1, 1.8, -6.7, 0.45, 4.6, 0.65, iron);
  s.water(0, 0.099, 0, 32, 30);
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
    const step = 1 + 15 * u;
    const z = 0.75 * step - 6;
    const leadX = 1.774 * (1 - beat(step, 1, 8)) + 0.292 * cos(1.186 * step);
    const leadY = 0.632 + 0.202 * sin(1.186 * step);
    s.fx('bubbles', 0.336, 0.526, z, 1.061, 0.879, 0.141, 0.361, 0.176);
    for (const d of both) s.fx('flash', d * leadX, leadY, z, 0.26, 0.624);
    s.aim(0.11, 0.693, z, 2.35, 32 - 46 * u, 24);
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
      // Keep the blue Singularity Core spinning inside the deforming outer race for continuity with z-true.
      const flat = beat(u, 0.044, 0.857);
      core(s, 0, 1.914, 0.086, 1.15);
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
      // Keep Tack standing cleanly outside the socket pedestal rather than clipping inside it.
      tack(s, -0.35, 0, 1.62, -18 + 46 * flat, 1.157, flat);
      s.aim(0, 1.647, 0.012, 6.45 - 1.14 * u, 18 - 15 * u, 12);
      break;
    }
    case 'z-spare': {
      const drop = beat(u, 0.356, 0.694);
      const pull = beat(u, 0.088, 0.427);
      // Blue center stays live in the cradle while the empty copper spare drops from an overhead gantry rail.
      core(s, 0, 1.914, 0.086, 1.15);
      // Overhead spare-bearing rail and release clamp.
      s.box(-0.25, 4.15, 0, 3.8, 0.16, 0.24, iron);
      const bx = -0.54 + 0.54 * drop,
        by = 3.699 - 1.785 * drop;
      link(s, [bx, 4.1, 0], [bx, Math.max(by + 1.52, 3.55), 0], 0.09, metal);
      s.put('zFilm_bearing', bx, by, 0, 0, 1, 0, -55 * drop);
      // Floor-mounted trip-lever housing so Tack's lever anchors to physical hardware.
      s.box(-0.868, 0.21, 1.152, 0.24, 0.42, 0.24, iron);
      s.box(-0.868, 0.42, 1.152, 0.16, 0.06, 0.16, metal);
      tack(s, 0.22, 0, 1.38, -42, 1.193, 1 - pull, false, 0, (grip) => {
        link(s, [-0.868, 0.42, 1.152], grip, 0.075, red);
        s.box(...grip, 0.135, 0.108, 0.148, gold);
      });
      if (u > 0.61) s.fx('sparks', -0.873, 0.459, 0.878, 0.842, 1 - beat(u, 0.833, 0.963));
      s.aim(-0.23, 0.978 + 0.741 * (1 - drop), 0.664, 3.85, 11, 15);
      break;
    }
    case 'z-true': {
      s.put('zFilm_bearing', 0, 1.914, 0, 0, 1, 0, s.reduced ? 0 : 360 * beat(u, 0.004, 0.818));
      core(s, 0, 1.914, 0.086, 1.421);
      const reach = beat(u, 0.613, 0.96);
      // Grounded release-switch stanchion beside the left bearing rim so the white tab never floats in mid-air.
      s.box(-1.31, 0.92, 0.28, 0.14, 1.84, 0.14, iron);
      s.box(-1.31, 1.821, 0.28, 0.18, 0.28, 0.16, metal);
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
      // Bolted upper clamping strap anchored to left/right bearing lugs, snapping free on the right as teeth punch through.
      s.box(-0.68, 2.668, 0.22, 0.14, 0.16, 0.36, iron);
      s.box(0.54, 2.668, 0.22, 0.14, 0.16, 0.36, iron);
      link(s, [-0.66, 2.668, 0.34], [0.52, 2.68 + 1.12 * burst, 0.34], 0.056, red);
      if (burst > 0.065) {
        s.fx('sparks', 0.21, 3.281, 0.443, 1.525, burst);
        s.fx('lightning', -0.66, 2.668, 0.36, 0.042, 0.932, 1.18, 0.02 + 1.12 * burst, 0);
        s.fx('smoke', 0.264, 3.078, 0.268, 0.387, burst, 0.231);
      }
      s.aim(0.031, 3.06 + 0.215 * burst, 0.186, 2.216 + 0.941 * burst, -11, 4);
      break;
    }
    case 'z-third': {
      // Rest the shattered outer bearing solidly on the shop floor behind Tack rather than hovering.
      s.put('zFilm_bearing', -0.596, 1.14, -0.191, 0, 0.954, 42, 19);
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
      hall(s, -4.5);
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

function stars(s: StoryStage, floorY = 0.051) {
  s.night(0.536);
  s.put('zFilm_field', 0, 10, -13);
  s.put('zFilm_field', 0, floorY, 0, 0, 1, -90);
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
      s.water(0, 0.123, 0, 68, 60);
      for (let i = -2; i <= 2; i++) {
        homes(s, 4.548 * i, 0.234 + drift * 3.787, -3, 0, 0.924);
        link(s, [i * 1.94, 2.723, 2.046], [i * 1.94 - 0.221, 9.062, 2.046], 0.093, gold);
      }
      s.box(0, 3.619, 2.046, 12, 0.152, 0.272, iron);
      s.aim(0, 4.426 + 0.916 * u, -0.364, 7.755 - 1.491 * u, -2 + 9 * u, 4);
      break;
    }
    case 'z-rifts': {
      s.water(0, 0.213, 0, 72, 68);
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
      s.water(0, 0.195, 0, 74, 70);
      const height = 3.815 + 5.762 * beat(u);
      neighborhood(s, 0, height, 0, 1);
      // Shimmering ropes of seawater streaming upward into the rising rock keel, freezing into snow & crystals aloft.
      for (let i = -3; i <= 3; i++) {
        const x = i * 1.05;
        const z = 0.85 + 0.65 * cos(i * 1.4);
        const topY = height - 2.15 + 0.35 * sin(i * 2.1);
        const span = Math.max(0.5, topY - 0.2);
        const sway = 0.24 * sin(t * 2.2 + i * 1.3);
        const rise = beat(u, 0.08 + Math.abs(i) * 0.04, 0.72);
        s.fx('beam', x, 0.22, z, 0.075, 0.88 * rise, sway, span * rise, -0.15, i);
        s.fx('spray', x, 0.22, z, 1.15, 0.9, 0.18 * sin(t + i), span * 0.6, -0.15, i);
        s.fx('ripple', x, 0.214, z, 1.65, 0.75, 0, 0, 0, i);
        if (rise > 0.25) {
          s.fx('snow', x + sway * 0.6, 0.22 + span * 0.62 * rise, z, 1.35, 0.88 * rise, 0.12, 0.35, -0.18, i);
          s.fx('flash', x + sway, topY - 0.18, z, 0.22, 0.72 * rise);
        }
      }
      s.aim(0, height * 0.72, 0.152, 14.941 + 3.351 * u, -24 + 23 * u, -5 - 7 * u, 45);
      break;
    }
    case 'z-third':
      machineFailure(s);
      break;
    case 'z-peel': {
      const gap = beat(u, 0.021, 0.772),
        height = 4.12 + 3.321 * gap;
      s.water(0, 0.157, 0, 96, 92);
      s.put('building:ironbloom:yard', -4, 0.244, -6, 26, 0.867);
      s.put('zFilm_fragment', 1, height, 6 + gap, 0, 1.211);
      s.put('zFilm_car', 1, height, 1.431 + gap);
      for (const d of both) {
        // Grounded deck-edge guide rails along the peeling road slab plus overhead lift hoist cables.
        s.box(1 + 2.48 * d, height + 0.12, 6 + gap, 0.14, 0.22, 7.1, gold);
        link(s, [1 + 2.281 * d, height + 3.249, 1.312 + gap], [1 + 2.281 * d, 15, 1.312 + gap], 0.067, iron);
      }
      s.box(1, height + 3.32, 1.312 + gap, 4.9, 0.16, 0.22, gold);
      s.aim(0.31, 4.5 + u, 1.924, 19.768 - 2.73 * u, 33, 56 - 21 * u, 48);
      break;
    }
    case 'z-two-shores': {
      stars(s);
      s.night(0.32);
      s.put('zFilm_car', 0, 4, -3.014);
      s.fx('glow', 0, 6.45, -1.6, 2.2, 0.55);
      const gap = 0.195 + 0.775 * beat(u);
      for (const d of both) {
        s.put('zFilm_fragment', d * (4 + gap), 4, 1.488);
        s.box((4.123 + gap) * d, 6.673, 1.511, 3.88, 0.125, 6.394, rust);
        // Warm under-canopy work strips and support posts so both waiting groups read clearly across the starry gap.
        s.box((3.2 + gap) * d, 6.56, 1.45, 0.14, 0.06, 5.2, gold, 0.85);
        s.fx('glow', (3.15 + gap) * d, 6.1, 1.45, 2.6, 0.72);
        for (const z of [-1.2, 1.5, 4.1]) s.box((5.711 + gap) * d, 5.311, z, 0.14, 2.659, 0.14, iron);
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
      // Enclose the elevator winding shaft so exterior towers never leak on the right edge.
      s.box(3.4, 2.2, -0.83, 0.28, 7.2, 6.86, black);
      s.box(0, 2.2, -4.4, 8.8, 7.2, 0.28, iron);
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
      // Subtle vertical settle lag so the viewer feels the car's ordinary clunk onto its stops.
      const clunk = 0.075 * sin(PI * beat(u, 0.24, 0.35)) - 0.18 * (1 - stop);
      s.put('zFilm_car', 0, stop, 0);
      for (const d of both) s.put('zFilm_panel', d * (1.25 + 2.513 * open), stop, 1.53);
      frontage(s, 0, 10, 180, 1, 'monorailStation');
      s.box(0, 0.945, 7.446, 12, 0.213, 11.782, metal);
      // Uniformly oriented platform lamps centered across the station frontage.
      for (let i = -2; i <= 2; i++) {
        const lx = i * 1.65;
        s.put('campaign_lamp_service_lit', lx, 1.052, 6.123, -90, 1.42);
        s.fx('glow', lx, 1.052 + 1.91 * 1.42, 6.123 + 0.68, 0.49, 0.488);
      }
      s.aim(0, 1.469 + stop + clunk, 1.874 + open * 4.34, 2.832 + open * 2.419, 180, 3, 56);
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
      // Jagged fractured asphalt lip & rebar teeth at the drop-off edge into the stars.
      for (let k = -4; k <= 4; k++) {
        const rx = k * 0.68;
        const jut = 0.22 + 0.18 * Math.abs(sin(k * 2.1));
        s.box(rx, 5.88, -jut * 0.5, 0.52, 0.18, jut, iron, 0, 12 * sin(k), -4);
        if (k % 2 === 0)
          link(s, [rx, 5.86, 0], [rx + 0.08 * sin(k), 5.79, -0.45 - 0.2 * Math.abs(cos(k))], 0.032, rust);
      }
      for (let j = 0; j < 5; j++) s.box(0, 6.021, 0.781 + j * 2, 0.161, 0.022, 1.139, paper);
      for (const d of both) {
        link(s, [d * 2.84, 6.63, 6], [d * 2.977, 6.461, -0.466], 0.119, metal);
        // Sturdy guardrail stanchion posts anchoring the rails to the roadway deck.
        for (let p = 0; p <= 4; p++) {
          const pz = 5.8 - p * 1.45;
          const frac = (6 - pz) / 6.466;
          const px = d * (2.84 + 0.137 * frac);
          const py = 6.63 - 0.169 * frac;
          link(s, [px, 6.0, pz], [px, py, pz], 0.075, iron);
        }
      }
      s.aim(0, 6.367, 1.482 - 1.691 * u, 8.212 - 2.197 * u, 0, 16);
      break;
    }
    case 'z-vesper':
      // Hand the lens to the world camera. The Yard below is the actual
      // district, with the polar shelf and three cuts in its orbiting backdrop.
      s.night(0);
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
    s.box(0, 2.13 + 2.672 * d, -0.015, 3.347, 2.794, 0.216, iron);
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
      // Seamless coplanar starfield backdrop extensions keep distant map towers out of deep space.
      for (const d of both) s.put('zFilm_field', 38 * d, 10, -13.4);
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
      // Organic curving tapered torn Viridian root with frayed glowing tendrils feeding the seed Core.
      let prev: V = [-2.15, 5.42, 0.24];
      for (let j = 1; j <= 10; j++) {
        const f = j / 10;
        const next: V = [
          -2.15 + 2.16 * f,
          5.42 + 0.86 * f + 0.14 * sin(f * PI * 1.45),
          0.24 - 0.06 * f + 0.06 * cos(f * PI * 2),
        ];
        link(s, prev, next, 0.105 * (1 - 0.45 * f), f > 0.35 ? ice : mint, 0.66);
        if (j === 4 || j === 7)
          link(s, next, [next[0] + 0.14, next[1] - 0.16 * (j === 4 ? 1 : -1), next[2] + 0.06], 0.036, ice, 0.52);
        prev = next;
      }
      s.fx('sparks', 0.02, 6.28, 0.18, 0.36, 0.72);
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
  // Wide gingham kitchen wall coverage so outer space never leaks at the edges of Sunday's kitchen.
  if (s.art === 'z-sink') {
    // Single seamless rear gingham panel (zero coplanar overlap) abutting the left side wall cleanly.
    s.put('zFilm_gingham', 0.2, 1.341, -2.182, 0, 2.42);
    s.put('zFilm_gingham', -3.3, 1.341, 0.96, 90, 1.948);
  } else {
    s.put('zFilm_gingham', 0, 1.377, -0.731, 0, 1.68, 0, bank);
  }
  switch (s.art) {
    case 'z-drawer': {
      // Keep the drawer tucked cleanly inside the cabinet at u=0 so the egg never clips the closed top.
      const open = beat(u, 0.141, 0.711),
        z = -0.36 + 0.68 * open;
      s.box(0, 0.56, -0.58, 1.54, 1.12, 0.92, glass);
      s.put('zFilm_drawer', 0, 0, z);
      s.put('zFilm_gingham', 0, 0.937, z, 0, 0.224, -90);
      egg(s, 0, 0.996, z, 1.72);
      s.aim(0, 0.976, z + 0.08, 1.432 - 0.466 * u, -12, 39 + 21 * u);
      break;
    }
    case 'z-breakfast': {
      desk(s);
      const crack = beat(u, 0.16, 0.52);
      const fall = beat(u, 0.36, 0.65);
      const clearShells = beat(u, 0.58, 0.88);
      const shellY = 1.421 + 0.24 * clearShells;
      egg(s, 0, shellY, 0, 1.488, crack);
      for (const d of both)
        link(
          s,
          [d * 0.56, 1.657 + 0.24 * clearShells, -0.141],
          [d * (0.068 + 0.088 * crack), shellY + 0.011, 0],
          0.023,
          metal
        );
      // Yolk emerges smoothly from inside the parting eggshell halves instead of popping into midair.
      if (u > 0.24) s.put('zFilm_yolk', 0, 1.406 - 0.32 * fall * fall, 0, 0, 1.267);
      s.put('zFilm_bowl', 0, 1, 0);
      if (fall > 0.74) s.put('zFilm_white', 0, 1.065, 0, 0, beat(fall, 0.74, 1));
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
      const b = bank * deg;
      const dy = 0.424 + 0.005 * sin(2 * t);
      // Counter, bolted stanchions, and outer hoop bank rigidly together about (0, 1.01, 0)
      // while the inner rings counter-rotate and the suspended bowl holds dead level.
      const gx = -dy * sin(b);
      const gy = 1.01 + dy * cos(b);
      s.box(0, 1.01, 0, 2.54, 0.078, 1.319, glass, 0, 0, 0, bank);
      for (const d of both) {
        const bx = d * 0.327 * cos(b) - 0.035 * sin(b),
          by = 1.01 + d * 0.327 * sin(b) + 0.035 * cos(b);
        const tx = gx + d * 0.327 * cos(b),
          ty = gy + d * 0.327 * sin(b);
        link(s, [bx, by, 0], [tx, ty, 0], 0.039, rust);
        link(s, [tx, ty, 0], [gx + d * 0.285 * cos(b), gy + d * 0.285 * sin(b), 0], 0.021, gold);
      }
      s.put('zFilm_gimbal', gx, gy, 0, 0, 1.231, 82, bank);
      s.put('zFilm_gimbal', gx, gy, 0, 38 + twist, 1.087, 58);
      s.put('zFilm_gimbal', gx, gy, 0, 0, 0.923, 18 - twist);
      s.put('zFilm_bowl', gx, gy - 0.077, 0);
      s.put('zFilm_white', gx, gy - 0.012, 0);
      s.put('zFilm_yolk', gx + 0.009, gy + 0.009, 0, 0, 1.242);
      if (close) s.aim(gx + 0.124, gy - 0.072, 0, 0.574 - 0.214 * u, 17, -18 + 7 * u);
      else s.aim(gx * 0.5, gy - 0.016, 0, 1.458 - 0.184 * u, 12 - 19 * u, 34);
      break;
    }
  }
}

function trials(s: StoryStage) {
  const { u, t } = s;
  if (s.art !== 'z-invert') desk(s);
  hall(s, -3);
  switch (s.art) {
    case 'z-breakaway': {
      const buckle = beat(u, 0.373, 0.572);
      const platenY = 1.914 - 0.473 * beat(u, 0.019, 0.475) + 0.321 * beat(u, 0.588, 0.861);
      // Working hydraulic press frame, twin guide columns and telescoping piston ram driving the platen.
      s.put('zFilm_pressFrame', 0, 1, 0);
      link(s, [0, 3.05, 0], [0, platenY + 0.1, 0], 0.16, metal);
      s.box(0, platenY, 0, 1.282, 0.2, 1.034, iron);
      // Central core anchor mount on the press bed where the breakaway spring links attach cleanly.
      s.box(0, 1.055, 0, 0.28, 0.11, 0.28, metal);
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
          [0.102 * sin(a), 1.08, 0.102 * cos(a)],
          [0.14 * sin(a) + 0.621 * sin(a + PI / 4) * buckle, 1.087, 0.14 * cos(a) + 0.621 * cos(a + PI / 4) * buckle],
          0.031,
          red
        );
      }
      s.aim(0, 1.22, 0.12, 2.38 + 1.18 * buckle, -19, 20 + 18 * buckle);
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
      // Organic curving white root being dissolved tip-upward by the Covenant lining with active spore/spark consumption.
      const keep = 1 - 0.82 * shrivel;
      let prev: V = [0.32, 1.96, 0.021];
      let tip: V = prev;
      for (let k = 1; k <= 8; k++) {
        const f = (k / 8) * keep;
        const next: V = [0.32 - 0.32 * f + 0.05 * sin(f * PI * 2.6), 1.96 - 0.82 * f, 0.021 + 0.04 * cos(f * PI * 2.2)];
        link(s, prev, next, 0.072 * (1 - 0.45 * f), ice, 0.62);
        prev = next;
        tip = next;
      }
      if (shrivel > 0.05 && shrivel < 0.98) {
        s.fx('spores', tip[0], tip[1], tip[2], 0.42, 0.88);
        s.fx('sparks', tip[0], tip[1], tip[2], 0.28, 0.76 * sin(PI * shrivel));
        s.fx('flash', tip[0], tip[1], tip[2], 0.14, 0.72 * sin(PI * shrivel));
      }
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
      // Rest the smooth egg cleanly on the right stainless drainboard of the unobstructed sink.
      egg(s, 0.96, 1.012, 0.16, 1.68);
      // Anchor the unplugged power lead directly to the inverting cradle's left rim socket.
      const sock: V = [-0.452, 1.628 + 0.018 * cos(a), 0.018 * sin(a)];
      const sway = 0.072 * sin(4 * t);
      const mid: V = [-0.55 + sway * 0.45, 1.36, -0.04];
      const plug: V = [-0.59 + sway, 1.09, -0.05];
      link(s, sock, mid, 0.021, black);
      link(s, mid, plug, 0.021, black);
      s.box(plug[0], plug[1] - 0.03, plug[2], 0.074, 0.088, 0.068, black);
      for (const d of both) s.box(plug[0] + d * 0.018, plug[1] - 0.088, plug[2], 0.01, 0.035, 0.01, gold);
      s.aim(0, 1.54 - 0.071 * u, 0, 2.58, 19 + 17 * u, 17);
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
      for (const d of both) {
        s.box(2.82 * d, 2.021, 0, 2.82, 4.067, 0.131, rust);
        s.box(1.33 * d, 2.021, 0.03, 0.16, 4.08, 0.24, iron);
      }
      s.box(0, 3.85, 0.03, 3.1, 0.44, 0.26, iron);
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
      const lit = beat(progress * 5.2, i + 2, i + 2.65);
      if (lit > 0.01) {
        for (const h of [1.756, 2.772, 4.15]) {
          // Warm lit window panes and soft facade glow instead of spiky starburst stickers.
          s.box(d * 4.12, h, i * 4.611, 0.08, 0.42, 1.35, d < 0 ? gold : ice, 0.85 * lit);
          s.fx('glow', d * 3.92, h, i * 4.611, 0.92, 0.56 * lit);
        }
      }
    }
  }
}
function dollyCart(s: StoryStage, x: number, z: number, spin: number) {
  s.box(x, 0.131, z, 0.74, 0.096, 0.68, iron);
  // Four properly aligned rolling wheels (yaw 90 so wheel rims roll forward along +Z).
  for (const dx of both)
    for (const dz of both) s.put('zFilm_wheel', x + dx * 0.36, 0.118, z + dz * 0.24, 90, 0.107, 0, spin);
}
function hospital(s: StoryStage) {
  const { u, t } = s;
  s.night(0.631);
  switch (s.art) {
    case 'z-free-plans': {
      desk(s);
      for (let i = -2; i <= 2; i++) {
        homes(s, i * 4.626, 0, -7);
        const tx = i * 1.95;
        const on = beat(u, 0.137 * (i + 2), 0.137 * (i + 2) + 0.206);
        // Street-side emergency relay repeater masts lighting up sequentially inside the upper frustum.
        s.box(tx, 1.12, -4.3, 0.065, 1.8, 0.065, metal);
        s.box(tx, 2.06, -4.3, 0.14, 0.19, 0.14, red, 0.25 + 0.95 * on);
        if (on > 0.05) {
          s.fx('glow', tx, 2.08, -4.25, 0.64, 0.78 * on);
          s.fx('ripple', tx, 2.08, -4.25, 0.45 * on, 0.55 * on);
        }
      }
      s.box(0, 1.023, 0, 1.538, 0.037, 1.025, paper);
      for (let i = 0; i < 3; i++) arc(s, 0, 1.051, 0, 0.162 + 0.11 * i, 0.023, glass, 20, 0.24);
      s.fx('beam', -0.68 + 1.36 * beat(u), 1.078, -0.551, 0.026, 0.922, 0, 0, 1.107);
      s.put('traceFieldRadio', 1.216, 1.089, 0.012, -11, 0.707);
      s.aim(0.01, 1.18 + 0.34 * u, -0.45 * u, 2.38 + 1.15 * u, 17, 54 - 40 * u);
      break;
    }
    case 'z-roof': {
      // Elevated hospital rooftop parapet overlooking lower neighboring roofs below.
      s.box(0, 0.42, -3.1, 14, 0.84, 0.36, iron);
      s.box(0, 0.88, -3.1, 14.1, 0.12, 0.44, metal);
      for (let i = -2; i <= 2; i++) homes(s, i * 4.673, -2.8, -7.2);
      s.box(0, 0.382, 0, 1.082, 0.768, 0.826, iron);
      const argue = 0.176 * sin(t * 2.917);
      const x = -0.697 + argue * 0.724;
      prism(s, -1.327, 0, 0, 72, {
        left: [x, 1.267, 0.314],
        nod: 7 + 31 * argue,
        turn: -4 + 19 * argue,
        calling: argue > 0.031,
      });
      // Natural paper-slip scale & upright tilt so receipts read as documents rather than horizontal swords.
      s.put('nineTicket', x + 0.075, 1.33, 0.314, 15, 0.54, 68, 14);
      s.fx('rain', 0, 0.03, -0.614, 4.162, 0.731, -0.376);
      marshal(
        s,
        1.546,
        0,
        -0.338,
        -82,
        { scale: 0.701, right: 59 - 41 * argue, pitch: 8 - 21 * argue },
        ([gx, gy, gz]) => {
          s.put('nineTicket', gx - 0.075, gy + 0.075, gz, -15, 0.54, 68, -14);
        }
      );
      litCase(s, 0, 0.769, 0, 0.792, 1.235);
      s.aim(0.253 * cos(PI * u), 1.152, 0, 4.686 - 0.721 * u, 17 - 36 * u, 11);
      break;
    }
    case 'z-dark-side': {
      stars(s);
      s.planet(12, 7.414, -7.831, 11 * u, 10.04);
      // Distinct Ironbloom foundry slab (left) and Glassbone hospital/arcade slab (right) approaching across Vesper.
      const shift = 7.561 - 3.609 * u;
      s.put('zFilm_fragment', -shift, 6.832, -0.419, 0, 0.684);
      s.put('building:ironbloom:yard', -shift - 0.9, 6.9, -0.5, 12, 0.36);
      s.put('campaign_tower_ironbloom_block', -shift + 1.15, 6.9, -0.4, -10, 0.32);
      s.put('zFilm_fragment', shift, 9.294, -0.419, 0, 0.684);
      s.put('building:glassbone:yard', shift + 0.85, 9.36, -0.5, -14, 0.36);
      s.put('campaign_tower_glassbone_block', shift - 1.15, 9.36, -0.4, 10, 0.32);
      for (const d of both) s.fx('glow', d * shift, 8.2 + d * 1.25, 0.8, 1.25, 0.62);
      s.aim(0.24, 8.644, -1.27, 15.94 - 1.321 * u, -13, 7);
      break;
    }
    case 'z-vent': {
      frontage(s, 0, -1, 0, 0, 'modularClinicBlock');
      // Solid hospital exterior wall flanks surrounding the vent opening so no space sky leaks left.
      for (const d of both) s.box(d * 2.05, 0.75, -0.04, 2.55, 2.4, 0.18, iron);
      s.box(0, 1.52, -0.04, 1.55, 0.56, 0.18, iron);
      // Clear crawl aperture (y=0.12..0.94) with a pried-up bent slat above Tack so zero clipping occurs.
      s.box(0, 0.12, 0, 1.42, 0.08, 0.15, metal, 0, -2, 22);
      s.box(0, 0.95, 0.08, 1.42, 0.075, 0.14, metal, 0, 5, 68);
      for (const h of [1.14, 1.32]) s.box(0, h, 0, 1.44, 0.085, 0.15, metal, 0, -2, 31);
      for (const d of both) s.box(d * 0.74, 0.72, 0, 0.14, 1.42, 0.18, iron);
      const ventZ = -0.641 + 1.388 * beat(u);
      tack(s, 0.031, 0.21, ventZ, 8, 0.938, 0.093, true, 0.764);
      // Subtle spark off Tack's severed left leg mount reinforces his post-bearing 1-leg + 2-tools damage.
      if (sin(t * 9) > 0.55) s.fx('sparks', -0.18, 0.42, ventZ + 0.08, 0.14, 0.52);
      s.aim(0, 0.48, -0.24 + 0.951 * u, 1.84, -13, 4);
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
      // Post-bearing Tack (broken=true: 1 rear leg + 2 welding tools + dangling wires) with a distinct one-legged hitch.
      const limp = s.reduced ? 0 : 0.042 * Math.max(0, sin(t * 7.5));
      tack(s, -0.24, limp, z, 12, 1.277, 0.16, true, 1);
      if (sin(t * 7.5) > 0.65) s.fx('sparks', -0.44, 0.34 + limp, z + 0.06, 0.15, 0.55);
      const cart = z - 0.979;
      link(s, [-0.151, 0.165 + limp, z - 0.227], [0.126, 0.168, cart + 0.396], 0.029, rust);
      dollyCart(s, 0.198, cart, -276 * t);
      litCase(s, 0.198, 0.183, cart, 0.747, 1.224);
      s.aim(0.06, 0.48, z - 0.18, 2.95, -28 - 14 * u, 12);
      break;
    }
    case 'z-wake': {
      avenue(s, u);
      // Preserve continuity with z-heist: damaged 1-legged Tack pulls the 4-wheeled cart carrying the beacon up the avenue.
      const cz = -4.755 + 6.52 * u;
      const limp = s.reduced ? 0 : 0.036 * Math.max(0, sin(t * 7.5));
      tack(s, -0.35, 0.06 + limp, cz + 0.98, 0, 1.22, 0.14, true, 1);
      link(s, [-0.28, 0.21 + limp, cz + 0.75], [0, 0.21, cz + 0.34], 0.03, rust);
      dollyCart(s, 0, cz, -276 * t);
      litCase(s, 0, 0.24, cz, 0.96, 7);
      s.aim(0, 1.65, cz + 1.1, 10.215, -19 + 28 * u, 35);
      break;
    }
    case 'z-grounded': {
      frontage(s, 0, -2.4, 0, 0, 'modularClinicBlock');
      // Hide left-hand last-lift cliff rock with adjacent loading-dock warehouse block.
      frontage(s, -6.4, -2.2, 18, 0, 'campaign_tower_glassbone_block');
      s.box(0, 0.189, -1.334, 7, 0.387, 2.269, metal);
      const stop = beat(u, 0.415, 0.648),
        lower = beat(u, 0.649, 0.857);
      prism(s, 0.516, 0.387, -0.711, -16, {
        left: [0.067, 1.361 + 0.558 * stop, -0.117],
        nod: 14,
        turn: -7 * stop,
        calling: stop > 0.27 && lower < 0.32,
      });
      // Tack holds the Core case on his lifted rig and lowers it cleanly to the pavement on command.
      const caseY = 0.038 + 0.22 * (1 - lower);
      tack(s, -0.82, 0.08 * (1 - lower), 0.14, 47, 1.168, 0.28 * (1 - lower), true, 0, (grip) => {
        if (lower < 0.94) {
          link(s, grip, [-0.52, caseY + 0.14, 0.36], 0.032, metal);
          link(s, [-0.72, 0.26 + 0.08 * (1 - lower), 0.34], [-0.46, caseY + 0.14, 0.44], 0.03, metal);
        }
      });
      litCase(s, -0.294, caseY, 0.586, 0.841, 0.834);
      s.aim(0.053, 1.22 - 0.52 * lower, 0.114, 4.737 - 0.829 * u, 12, 4 - 4 * u);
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
