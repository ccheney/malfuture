import { localModelId } from '../../../game/map/campaign/districtPlans.js';
import type { StoryStage } from './stage.js';
import { tack } from './ironbloom.js';

type Point = [number, number, number];
type Pose = {
  walk?: number;
  nod?: number;
  reach?: number;
  look?: number;
  hide?: number;
  curl?: number;
  limp?: number;
  bite?: number;
  close?: number;
  hands?: [Point, Point];
};
const rad = Math.PI / 180;
const sides = [-1, 1] as const;
const { sin, cos } = Math;
const key = (id: string) => 'ccFilm_' + id;
const home = (id: string) => localModelId('chitin', true, id);
const site = (id: string) => localModelId('chitin', false, id);
// Under reduced motion, hold the most informative pose for the duration
// of each cut. Keep the original recording and subtitle clock intact.
const sceneClock = (s: StoryStage) => (s.reduced ? 0 : s.time);
const heldFrame: Record<string, number> = {
  'c-snip': 0.543,
  'c-name': 0.534,
  'c-tap': 0.595,
  'c-effort': 0.916,
  'c-promise': 0.927,
  '16': 0.932,
  'c-order': 0.927,
  '18': 0.869,
  'z-lost-tik': 0.372,
  'z-skin': 0.977,
  'z-mail': 0.896,
  'z-drawn-hands': 0.46,
  'z-hesitate': 0.276,
  'z-reverse': 0.864,
};
function mark(s: StoryStage) {
  if (!s.reduced) return s;
  const u = heldFrame[s.art] ?? 0.684;
  return { art: s.art, t: s.duration * u, u };
}
const smooth = (t: number, a = 0, b = 1) => {
  const f = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return f * f * (3 - 2 * f);
};
const pulse = (t: number, center: number, radius: number) => 1 - smooth(Math.abs(center - t), 0, radius);
function rig(x: number, y: number, z: number, yaw: number, r: number) {
  const c = cos(yaw * rad) * r,
    d = sin(yaw * rad) * r;
  return (i: number, j: number, k: number): Point => [x + i * c + k * d, y + j * r, z + k * c - i * d];
}
// The anchor and the tip of each bone are explicit. Actors can plant
// feet on different levels and grasp things independent of head motion.
function axis([ax, ay, az]: Point, [bx, by, bz]: Point) {
  const dx = bx - ax,
    dy = by - ay,
    dz = bz - az;
  const run = Math.hypot(dx, dz);
  return { yaw: Math.atan2(dx, dz) / rad, pitch: -Math.atan2(dy, run) / rad, length: Math.hypot(dy, run) };
}
function bone(s: StoryStage, id: string, a: Point, b: Point) {
  const { yaw, pitch, length } = axis(a, b);
  if (length > 0.002) s.put(key(id), ...a, yaw, length, pitch);
}

function beetle(s: StoryStage, big: boolean, x: number, y: number, z: number, yaw: number, r: number, pose: Pose) {
  const { walk = 0, nod = 0, reach = 0, look = 0, hide = 0, curl = 0, limp = 0, bite = 0, close = 0, hands } = pose;
  const at = rig(x, y, z, yaw, r),
    clock = sceneClock(s);
  const phase = clock * 7.2 + x * 0.47,
    breath = sin(clock * 2.1 + x) * 0.026,
    hip = 0.97 + breath + walk * 0.048 * sin(phase * 2) - 0.4 * hide - 0.13 * nod;
  s.put(key(big ? 'oracle' : 'mantis'), ...at(0, hip, 0), yaw, r, nod * 9, walk * 3 * cos(phase));
  const neck = hip + 0.2 - nod * 0.44,
    chin = 0.67 + 0.09 * nod;
  const [hx, hy, hz] = at(0, neck, chin);
  const h = r * (big ? 1.32 : 1),
    head = rig(hx, hy, hz, yaw + look, h);
  s.put(key(big ? 'queen' : 'mask'), hx, hy, hz, yaw + look, h, 8 * nod, breath * 74);
  for (const d of sides) {
    const blink = Math.max(close, pulse((clock + x * 0.1) % 5, 3.64, 0.133));
    if (blink < 0.92)
      s.put(
        key('citron'),
        ...head(d * 0.218, 0.05 - 0.062 * nod, 0.266),
        yaw + look + 21 * d,
        (1 - blink) * h,
        0,
        16 * d
      );
    s.put(
      key('feeler'),
      ...head(d * 0.13, 0.21, -0.017),
      yaw + look,
      h * (big ? 1.32 : 1),
      14 * nod - 9 * hide + 6 * sin(clock * 3 + d),
      -d * (19 + 6 * sin(clock * 2 - d) + 16 * hide)
    );
    bone(s, 'claw', head(d * 0.158, -0.077, 0.26), head(d * (0.16 - 0.154 * bite), -0.238 + 0.09 * bite, 0.5));
    for (let j = -1; j <= 1; j++) {
      const t = phase + Math.PI * (j + (d === 1 ? 1 : 0));
      const up = Math.max(0, sin(t)) * 0.22 * walk,
        lift = j === 1 && d === 1 ? curl : 0;
      const knuckle = at(
        d * (0.91 - 0.43 * hide),
        1.19 + up * 0.61 - 0.41 * hide + 0.02 * cos(t),
        j * 0.64 + 0.08 * cos(t) * walk
      );
      const toe = at(
        d * (1.21 - 0.87 * lift - 0.77 * hide),
        up + lift * 0.68 + (j === 1 ? limp * 0.1 : 0),
        j * (0.954 - 0.41 * hide) + 0.245 * cos(t) * walk + (j === 1 ? -0.37 * limp : 0)
      );
      bone(s, 'femur', at(d * 0.28, hip - 0.01, j * 0.31), knuckle);
      bone(s, 'tibia', knuckle, toe);
    }
    const hand = hands?.[d === 1 ? 1 : 0] ?? [
      d * (0.19 - reach * 0.065) + curl * 0.255,
      0.72 + reach * 0.2 - 0.72 * nod + 0.216 * hide,
      1.09 + 0.46 * reach - 0.12 * hide,
    ];
    const elbow = at(d * (0.44 - reach * 0.08), hip - 0.34 + 0.17 * reach - 0.279 * nod, 0.69 + 0.22 * reach);
    bone(s, 'femur', at(d * 0.23, hip, 0.33), elbow);
    bone(s, 'claw', elbow, at(...hand));
  }
}

export function mantis(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, pose: Pose = {}) {
  beetle(s, false, x, y, z, yaw, scale, pose);
}
export function oracle(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, pose: Pose = {}) {
  beetle(s, true, x, y, z, yaw, 1.77 * scale, pose);
}

// Long Mother is a chain, tail to crown. The wake-up bend propagates
// from the neck down the plates while the last four stay on the salt.
function mother(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  yaw: number,
  r: number,
  up: number,
  open = 1,
  curl = 0
) {
  const clock = sceneClock(s);
  const at = rig(x, y, z, yaw, r);
  for (let i = 0; i < 12; i++) {
    const n = Math.max(0, 1 - i / 5),
      bend = up * n * n;
    // Integrate each shortening link along the tangent. Rotating the
    // whole tail about a common pivot opens gaps between adjacent plates.
    let back = 0,
      side = 0;
    for (let link = 1; link <= i; link++) {
      const angle = Math.max(0, link - 5) * 0.827 * curl;
      const length = 1.414 * (1 - Math.max(0, link - 5) * 0.086);
      back += length * cos(angle);
      side += length * sin(angle);
    }
    side += 0.136 * sin(clock * 1.4 + i * 0.54);
    const bendAngle = Math.max(0, i - 4.5) * 0.827 * curl;
    s.put(
      key('scale'),
      ...at(side, 1.25 + 4.79 * bend - 0.093 * Math.max(0, i - 7), -back),
      yaw - bendAngle / rad,
      r * (1 - Math.max(0, i - 5) * 0.085),
      -48 * n * up
    );
  }
  const height = 1.43 + 5.69 * up + 0.06 * sin(clock * 1.53);
  const [hx, hy, hz] = at(0, height, 0.72);
  const turn = yaw + 4 * sin(clock * 0.9);
  const h = rig(hx, hy, hz, turn, r);
  s.put(key('mother'), hx, hy, hz, turn, r, -6 * up);
  s.put(key('fan'), ...h(0, 0.41, -0.39), turn, r, -21 + 8 * sin(clock * 1.28), 3 * sin(clock));
  for (const d of sides)
    if (open > 0.018) s.put(key('eye'), ...h(d * 0.79, 0.06 * up, 1.085), turn + 33 * d, r * open, -12 * up);
}
function grub(s: StoryStage, x: number, y: number, z: number, yaw = 0, r = 1, reach = 0, old = false) {
  const wobble = sin(sceneClock(s) * 4.1 + x);
  const at = rig(x, y, z, yaw, r);
  s.put(key(old ? 'aunt' : 'brood'), x, y + Math.abs(wobble) * r * 0.019, z, yaw, r, -3 * reach, 2 * wobble);
  for (const d of sides) bone(s, 'whiteLeg', at(d * 0.22, 0.18, 0.33), at(d * 0.162, 0.27 + reach * 0.36, 0.796));
}

const slate = [0.184, 0.176, 0.252],
  black = [0.052, 0.048, 0.085],
  chalk = [0.751, 0.704, 0.581],
  brass = [0.72, 0.426, 0.11],
  gold = [1, 0.62, 0.135],
  sap = [0.56, 0.966, 0.204],
  teal = [0.08, 0.343, 0.384],
  jade = [0.123, 0.331, 0.166],
  blue = [0.299, 0.879, 1];
function line(s: StoryStage, a: Point, b: Point, color: number[], w = 0.025, glow = 0) {
  const { yaw, pitch, length } = axis(a, b);
  if (length > 0.001)
    s.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, w, length, color, glow, yaw, pitch);
}
function trickle(s: StoryStage, x: number, y: number, z: number, w: number, fall: number, n = 11, dust = false) {
  for (let j = 0; j < n; j++) {
    const t = (j * 0.381 + sceneClock(s) * (0.83 + 0.08 * cos(j))) % 1;
    s.box(
      x + w * sin(2.39 * j) * 0.5,
      y - t * t * fall,
      z + w * 0.174 * cos(5 * j),
      0.019,
      dust ? 0.023 : 0.09,
      0.022,
      dust ? chalk : blue,
      0.24
    );
  }
}
function steam(s: StoryStage, x: number, z: number, scale: number) {
  for (let j = 0; j < 6; j++) {
    const t = (j * 0.213 + sceneClock(s) * 0.39) % 1;
    s.put(key('drop'), x + sin(5 * t) * 0.13 * scale, (0.13 + t * 1.6) * scale, z, 0, (1 - t) * 0.159 * scale);
  }
}
function pool(s: StoryStage, z: number) {
  s.box(0, 0.014, z, 35, 0.048, 9.9, teal);
  for (let i = 0; i < 21; i++) {
    const x = 13.7 * sin(5.2 * i) + 0.4 * sin(sceneClock(s) + i);
    s.box(x, 0.041, z + 4.4 * cos(i * 1.6), 1.9 + sin(i + sceneClock(s)), 0.005, 0.049, blue, 0.32, 9 * cos(i * 4));
  }
}
function wetCave(s: StoryStage) {
  s.night(0.63);
  s.put(home('vault'), 0, 0, -8, 0, 0.84);
  for (const d of sides) {
    s.put(key('stone'), d * 5.76, 0, -3, 33 * d, 1.54);
    s.put(home('lamp'), d * 3.37, 0, -2.7, 3, 0.61);
    s.put(key('bed'), d * 4.26, 0, -1, 22 * d, 1.32);
  }
  s.put(key('arch'), 0, 0, -2.58, 0, 0.914);
}
function valley(s: StoryStage) {
  for (const d of sides)
    for (let i = -2; i < 3; i++) {
      const x = d * (7.6 + 1.33 * cos(i));
      s.put(key('stone'), x * 1.49, 0, 4 * i, i * 44, 2.18 + 0.38 * cos(i * 3));
      s.put(key('bed'), x, 0, 4 * i, i * 43, 2.2);
      s.put(home('bloom'), x * d * 0.36 + x, 0, 4 * i, 4 * i, 0.84);
    }
}
function nursery(s: StoryStage, rows = 2) {
  s.put(home('berths'), -5, 0, -9, 44, 0.61);
  s.put(home('hearth'), 6, 0, -9, -28, 0.67);
  for (let j = 0; j < rows; j++)
    for (let i = -2; i <= 2; i++) {
      const x = i * 2.22 + (j % 2) * 0.53,
        z = -1.48 - j * 1.73;
      s.put(key('bed'), x, 0, z, 17 * i, 0.89);
      s.put(key('egg'), x - 0.418, 0.497, z, 0, 0.67, 0, -13);
      grub(s, x + 0.144, 0.117, z, -7 * i, 0.82, 0.5 + 0.499 * sin(2 * sceneClock(s) + i));
    }
}
function gallery(s: StoryStage) {
  s.night(0.72);
  s.box(0, 3.12, -4.23, 37, 6.36, 0.39, slate);
  for (let i = -4; i <= 4; i++) {
    s.box(3.92 * i, 3, -3.91, 0.17, 6.5, 0.27, black);
    s.box(3.92 * i, 4.52, -3.75, 1.87, 0.076, 0.13, blue, 0.62);
    s.box(3.92 * i, 0.25, -3.66, 3.88, 0.53, 0.71, black);
  }
  s.box(0, 2.69, -3.64, 36, 0.191, 0.185, brass);
}
function hooks(s: StoryStage, loaded = false) {
  gallery(s);
  for (let i = -20; i < 20; i++) {
    const x = i * 0.759;
    s.put(key('hook'), x, 1.51, -3.48);
    if (loaded) {
      s.put(key('hood'), x, 1.29, -3.34, 0, 1.36);
      line(s, [x, 0.84, -3.01], [x - 0.28, 0.12, -2.73], black, 0.095);
    }
  }
}
// The spoon rotates at its bowl. Return the actual position just below
// the finial so a different pair of hands can guide it in each memory.
function spoon(s: StoryStage, x: number, y: number, z: number, yaw: number, r: number, pitch: number): Point {
  s.put(key('spoon'), x, y, z, yaw, r, pitch);
  const a = pitch * rad;
  return rig(x, y, z, yaw, r)(0, 0.071 * cos(a) - 0.877 * sin(a), 0.071 * sin(a) + 0.877 * cos(a));
}
function tick(s: StoryStage, x: number, y: number, z: number, r: number, beat: number) {
  const { t } = mark(s);
  const hit = pulse(t, beat, 0.231),
    wait = pulse(t, beat - 0.38, 0.36);
  s.put(key('cup'), x, y, z, 0, r);
  const handle = spoon(s, x, y + r * (0.274 + 0.134 * wait - 0.101 * hit), z, 135, r, -64 + 8 * wait - 8 * hit);
  const since = t - beat;
  if (since >= 0 && since < 0.63) s.put(key('ripple'), x, y + 0.168 * r, z, 0, r * (0.12 + 0.409 * since));
  return handle;
}
function caldera(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-rain':
      s.night(0.7);
      s.put(home('vault'), 0, 0, -7);
      nursery(s, 4);
      oracle(s, 0, 0, 1.74, 19, 1, { nod: 0.42 - f, look: -11 * f, bite: 0.46 + 0.43 * sin(t * 2.1) });
      trickle(s, 0, 6.2, 2.61, 13, 6.2, 43);
      s.put(key('drop'), 0.82, 5.5 - 3.1 * f, 3.56, 0, 0.107);
      s.aim(0, 1.34 + 0.74 * f, 1, 11.1 - 4 * f, -27 + 14 * f, 16 - 10 * f);
      return;
    case 'c-closed':
      wetCave(s);
      mantis(s, 0, 0, -1.86, 8, 0.94, {
        hide: 0.23 + 0.31 * f,
        bite: 1,
        look: 9 * sin(t * 1.34),
        hands: [
          [0.064, 0.801 - 0.107 * f, 1.196],
          [-0.071, 0.753 - 0.107 * f, 1.164],
        ],
      });
      s.aim(0, 0.963, -1.76, 5.2 - 2.27 * f, 9, 12);
      return;
    case 'c-chin':
      wetCave(s);
      mantis(s, 0, 0, 0, 39, 1, { nod: -0.34 * f, look: -21 * f });
      bone(s, 'claw', [2.08, 0.67, 1.13], [0.716, 0.69 + 0.29 * f, 0.696]);
      s.aim(0.522, 0.939 + 0.233 * f, 0.762, 2.46 - 0.91 * f, -3 - 16 * f, 21 - 24 * f, 31);
      return;
    case 'c-snip': {
      wetCave(s);
      const cut = smooth(t, 2.14, 2.29),
        growth = smooth(t, 0.13, 1.61);
      mantis(s, 0, 0, 0, 0, 1, { bite: cut });
      for (const d of sides) {
        const root: Point = [0.073 * d, 0.91 - 0.839 * cut, 0.954 + cut * 0.21];
        bone(s, 'whiteLeg', root, [
          d * (0.073 + 0.093 * growth),
          root[1] + growth * (0.061 - 0.074 * cut),
          root[2] + growth * 0.26,
        ]);
      }
      s.aim(0, 0.937 - 0.689 * cut, 0.982, 1.437, -38 + 11 * f, 6, 29);
      return;
    }
    case 'c-laugh':
      wetCave(s);
      oracle(s, 0, 0, 0.16, 13, 1, {
        nod: 0.18 - 0.61 * smooth(u, 0.41, 0.73) + 0.065 * sin(t * 14),
        reach: f,
        look: 16 * f,
      });
      bone(s, 'claw', [-1.66, 0.33, 3.68], [-0.73, 0.83 + 0.25 * sin(t * 2), 2.38]);
      s.aim(0, 1.57 + 0.43 * f, 0.47, 5.65 + 0.81 * f, 8, 4);
      return;
    case 'c-mothers':
      wetCave(s);
      for (const d of sides)
        for (let i = 0; i < 2; i++)
          oracle(s, d * (4.3 + 1.38 * i), 0, 1.28 + 3.91 * i, -d * (62 + 36 * i), 0.83, { look: d * 8 * sin(t) });
      oracle(s, 0, 0, 1, 0, 1, { look: -38 * smooth(t, 3.19, 5.6), nod: 0.41 * f });
      s.aim(0, 1.44, 1.5, 14.1 - 3.4 * f, 21 - 23 * f, 29 - 16 * f);
      return;
    case 'c-bare':
      valley(s);
      s.box(0, 0.027, 0, 6.1, 0.054, 30, chalk);
      s.put(site('surveySock'), -2.76, 0.032, 4.2, -12);
      s.put(site('springCave'), 0, 0, -12, 0, 0.8);
      s.aim(0, 0, 2.74 - 4.9 * f, 23.7, -24 + 12 * f, 48 - 11 * f);
      return;
    case 'c-limp':
      valley(s);
      s.box(0, 0.021, 0, 5.92, 0.041, 25, chalk);
      for (let j = 0; j < 2; j++) {
        mantis(s, 0.59 * j, 0.043, 3.78 * f - 3.19 * j, 0, 1.08, { walk: 0.62, limp: 0.85 });
        for (const d of sides)
          s.box(d * 1.29 + 0.59 * j, 0.045, -2.76 + 3.78 * f - 3.19 * j, 0.084, 0.005, 5.47, slate);
      }
      s.aim(0.13, 0.75, 3.51 * f, 6.2, 21, 7);
      return;
    case 'c-knit': {
      const step = smooth(t, 0.39, 2.5),
        heal = smooth(t, 2.28, 4.7);
      s.put(key('bed'), 0, 0, 0, 0, 1.48);
      const foot: Point = [0, 0.584 - 0.46 * step, -0.49 + 0.8 * step];
      bone(s, 'tibia', [0.26, 1.988, -0.487], foot);
      for (let j = 0; j < 6; j++) {
        const a = j * 1.83;
        line(
          s,
          [0.44 * cos(a), 0.131, 0.31 + 0.51 * sin(a)],
          [0.12 * cos(a) + 0.076, 0.138 + heal * (0.29 + 0.07 * j), 0.152 + 0.12 * sin(a)],
          sap,
          0.031,
          0.79
        );
      }
      s.aim(0, 0.437, 0.181, 2.27 - 0.65 * heal, 29 - 22 * f, 6);
      return;
    }
    case '13':
    case 'c-unsaid':
      wetCave(s);
      if (art === '13') {
        mantis(s, 0, 0, -2.41, 21, 0.747, { look: 28 * sin(u * 3.7), hide: 0.26 });
        s.put(key('stone'), -3.43, 0, -2.1, 37, 1.22);
        s.put(key('stone'), 3, 0, -2.4, -19, 1.13);
        s.aim(0, 1.23, -2.11, 10.9 - 6.68 * f, 19 - 23 * f, 9);
      } else {
        oracle(s, 2.34, 0, 0, -54, 0.98, { nod: 0.53 * f });
        mantis(s, -1, 0, 1.26, 103, 0.741, { look: -24 * f, nod: -0.31 * f });
        s.aim(0.22, 1.15, 0.61, 5.23 - 0.67 * f, -3, 7);
      }
      return;
    case 'c-name':
      wetCave(s);
      tick(s, 0, 0, 0, 1.67, 3.61);
      mantis(s, 0, 0, -1.45, 11, 0.95, { reach: 1, nod: 0.09 + 0.09 * pulse(t, 3.61, 0.44) });
      s.put(key('radio'), 1.27, 0, -0.59, -26);
      s.aim(0.36 * f, 0.59 + 0.19 * f, -0.38, 3.34 + 0.132 * f, 11 - 27 * f, 66 - 43 * smooth(t, 3.82, 6.6));
      return;
  }
}

function shore(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-tide':
      s.night(0.347);
      s.put(site('fareOrgan'), -9, 0, -4, 9, 0.87);
      pool(s, 2.95);
      for (let i = 0; i < 4; i++) {
        s.put(
          'unit:chitin:harvester',
          -5 + 4.27 * i,
          0.043 * Math.abs(sin(4 * t + i)),
          7 * u - 3 - i,
          14,
          2.74,
          0,
          3 * sin(t * 2 + i)
        );
        grub(s, -3 + 1.21 * i, 0, -4.43, 4, 0.94, 0.29 + 0.25 * cos(t + i));
      }
      s.aim(0, 1.63, 0.52, 14.6 - 1.4 * f, -24 + 31 * f, 4 + 15 * f);
      return;
    case 'c-lure':
      pool(s, -5);
      s.put(site('saltPump'), -7, 0, -5.12, 22, 0.74);
      mantis(s, -2.63 - u, 0, 0.63, 72, 1, { reach: f, nod: -0.14 * f });
      s.put(key('shoot'), -1.56 - 0.51 * f, 0.76 + 0.146 * f, 1.06, 35, 1.11, 0, -44);
      s.put('unit:chitin:harvester', 3.12 - f, 0, -0.79, -23 - 38 * f, 2.69, 4 * sin(t * 2.4));
      trickle(s, 1.37, 1.42, 0.661, 2.19, 1.39);
      s.aim(-0.55, 1.14, 0.17, 7.94 - 1.59 * f, 14, 6, 37);
      return;
    case 'c-prints':
      valley(s);
      for (let i = 0; i < 6; i++) {
        const z = 5.68 - 2.48 * i;
        s.put(key('bed'), 0.4 * cos(i * 3), 0, z, 0, 0.844);
        s.put(key('shoot'), -0.15, 0.07, z, 0, 0.13 + smooth(t, i * 0.42, 3 + i * 0.39));
        if (i < 4) grub(s, 0.34 * cos(i * 3), 0.109, z - 2.6 + 1.7 * f, 4, 0.81, 0.27 + 0.23 * sin(t * 3 + i));
      }
      s.put('unit:chitin:harvester', 0, 0, 8.26 + u, 4, 2.41);
      s.aim(0, 0.517, 0.26, 10.4 - 3.24 * f, -26, 54 - 22 * f);
      return;
    case 'c-slip':
      for (const d of sides) s.put(key('door'), d * (5.33 - 2.85 * smooth(u, 0.17, 0.94)), 0, -1);
      s.put(site('saltPump'), 0, 0, -9, 0, 0.74);
      mantis(s, 0, 0, -3.92 + 7.66 * u, 0, 0.73, { walk: 1, hide: 0.42 * pulse(t, 1.71, 0.44) });
      bone(s, 'claw', [6, 4, 0.41], [2.8 - 2.74 * f, 2.28, -0.47]);
      s.aim(0.26, 1.43, 0.09 + 1.22 * f, 6.64, 11, 7);
      return;
    case 'c-hooks':
      hooks(s);
      mantis(s, 12.16 + 1.94 * f, 0, -2.29, 29, 0.926, { walk: 1 - f, look: -26 * f, nod: -0.15 * f });
      s.aim(12.17 + 1.93 * f, 1.66, -2.56, 4.68 - 1.34 * f, -51, 4);
      return;
    case 'c-gone':
      gallery(s);
      oracle(s, -1.84, 0, 0.12, 41, 0.93, { nod: 0.63 * f, look: -21 * f });
      s.put(key('door'), 2.46, 0.96, -2.81, 0, 0.78);
      s.box(2.462, 0.483, -3.118, 3.791, 0.966, 0.16, black);
      s.box(2.462, 0.949, -2.762, 3.79, 0.041, 0.34, brass);
      s.put(site('chinless'), 2, 0, -0.76, 0, 0.49);
      trickle(s, 2, 1.11, -2.35, 0.06, 1, 5);
      s.aim(0.38 + 0.76 * f, 1.15 - 0.634 * f, -0.31, 6.99 - 0.81 * f, -22, 12);
      return;
  }
}

function fracture(s: StoryStage, amount: number, sun = false) {
  const y = 0.834,
    z = 0.931;
  for (let i = 0; i < 5; i++) {
    const a = 1.14 * i + 0.47,
      r = amount * (i === 3 ? 0.342 : 0.231);
    const end: Point = [r * cos(a), y + r * sin(a), z - 0.093 * r];
    line(s, [0, y, z], end, sun ? gold : black, 0.017, sun ? 1 : 0);
    line(
      s,
      end,
      [end[0] + r * 0.48 * cos(a + 0.71), end[1] + r * 0.46 * sin(a + 0.71), end[2] - 0.024],
      sun ? chalk : black,
      0.013,
      sun ? 0.74 : 0
    );
  }
  bone(s, 'whiteLeg', [0, y, z - 0.023], [0.076 * amount, y + 0.081 * amount, z + 0.291 * amount]);
}
function cut(s: StoryStage, progress: number, height: number, color: number[]) {
  const gap = 0.32 * progress;
  for (const d of sides) {
    const p: Point = [d * (0.003 + gap), height - progress * 0.083, 0];
    line(s, [d * 3, height + 0.121, -0.25], p, color, 0.04, 0.64);
    s.put(key('glow'), ...p, 0, 0.056 - 0.046 * progress);
  }
}
function clutch(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  if (art === 'c-basin' || art === 'c-trail') {
    valley(s);
    const x = art === 'c-trail' ? 0 : -2.21,
      z = 10 * u - 4.94;
    for (let i = 0; i < 3; i++) {
      const lane = x + 3.71 * i,
        vehicle = z - i * 3.14;
      s.put('unit:aurelia:harvester', lane, 0.31 + 0.097 * sin(3 * t + i), vehicle, 0, 1.92);
      s.box(lane, 0.044, vehicle / 2 - 6, 0.29, 0.023, vehicle + 12, black);
      for (let j = 0; j < 7; j++) s.put(key('shoot'), lane, 0.03, vehicle + j * 0.84 + 0.5, 0, 0.96);
      line(s, [lane, 0.076, vehicle + 0.18], [lane, 0.076, vehicle + 5.91], sap, 0.084, 0.59);
    }
    if (art === 'c-basin') s.aim(0, 1.37, z - 1, 16.99 - 3.11 * f, 14, 25);
    else s.aim(0, 0.27, z - 1.98, 6.7 - 1.54 * f, 35, 82);
    return;
  }
  s.night(0.546);
  switch (art) {
    case 'c-white':
      s.put(key('arch'), 0, 0, 1, 0, 0.79);
      for (let i = 0; i < 6; i++)
        s.put(key('egg'), -1.36 + 0.894 * (i % 3), 0.49, -0.98 * Math.floor(i / 3), 0, 0.8, 0, 8 * sin(i));
      s.put(key('egg'), 1.52, 0.623, 0);
      s.aim(0.21, 0.58, 0, 6.41 - 1.82 * f, 6, 28);
      return;
    case 'c-tooth':
    case 'c-fracture':
    case 'c-every-dawn': {
      const repeat = art === 'c-fracture',
        dawn = art === 'c-every-dawn';
      if (!repeat) s.put(key('egg'), 0, 1.232, 0, 0, 2);
      if (repeat) {
        s.put(key('citron'), 0, 1, -0.716, 0, 12);
        s.put(key('egg'), 0, 0.876, 0.543, 0, 0.778);
      }
      // Pull back to the same tooth on the second opening.
      fracture(s, repeat ? smooth((t * 0.511) % 1, 0.05, 0.73) : smooth(u, 0.04, 0.73), dawn);
      if (dawn) s.aim(0, 0.822, 0.936, 0.687 + 0.62 * f, 12, 2, 34);
      else if (repeat) s.aim(0, 0.971, 0.843, 3.99 - 2.16 * f, -8, 9, 39);
      else s.aim(0, 0.819, 0.984, 1.67 - 0.62 * f, 30 - 23 * f, 16);
      return;
    }
    case '14': {
      const bite = smooth(t, 2.22, 2.54);
      mantis(s, 0, 0, -0.927, 0, 0.87, { bite, nod: 0.53 * f });
      s.put(key('egg'), -1.458, 0.871, 0, 0, 1.4);
      cut(s, bite, 0.654, sap);
      s.aim(-0.51, 0.683, 0.03, 3.797 - 1.544 * f, -14, 15);
      return;
    }
    case 'c-silence':
      cut(s, 0.53 + 0.47 * f, 0.089, jade);
      s.aim(0, 0.089, 0, 1.94 - 0.49 * f, 12, 29, 29);
      return;
    case 'c-summons':
      s.put(key('arch'), 0, 0, -3);
      mantis(s, 0, 0, -2.74, -69 + 116 * f, 0.71);
      oracle(s, 3.4, 0, 1.126, -131, 0.88, { nod: -0.13 * f });
      line(s, [0, 0.065, -2.6], [2.11, 0.078, 0.281], sap, 0.04);
      s.put(key('moon'), 2.11 * f, 0.091, -2.6 + 2.88 * f, 0, 0.108);
      s.aim(0.99, 1.53, -0.39, 8.74, 15, 39 - 13 * f);
  }
}

function sunrise(s: StoryStage, y: number) {
  s.box(0, 6, -12, 45, 19, 0.12, [0.073, 0.146, 0.465], 0.16);
  s.put(key('moon'), 0, y, -10.5, 0, 1.76);
  for (let j = 0; j < 9; j++) {
    const a = 0.16 + 0.345 * j;
    line(s, [0, y, -10.6], [5.37 * cos(a), y + 5.37 * sin(a), -10.6], gold, 0.03, 0.5);
  }
}
function mine(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-descent':
      hooks(s);
      s.put(site('coinFan'), -4.57, 0, -0.84, 19, 0.71);
      oracle(s, 2, 0, 0, -24, 0.93, { nod: 0.42 * f });
      s.put(key('moon'), 0.394, 3.91 - 3.78 * f, -2.29, 0, 0.091);
      s.aim(0.276, 2.51 - 1.44 * f, -1.22, 7.11, 23 - 12 * f, 57 - 31 * f);
      return;
    case '15':
    case 'c-wet': {
      const wet = art === 'c-wet';
      hooks(s, true);
      const lean = wet ? 1 : smooth(t, 3.08, 7.11);
      mantis(s, 0, 0, -1.23 - 0.95 * lean, 166 + 14 * lean, 0.823, { nod: -0.39 * lean, walk: 0.48 * (1 - lean) });
      trickle(s, 0, 1.11, -2.94, 0.31, 1, 5);
      if (wet) {
        for (const d of sides) s.put(key('moon'), d * 0.119, 1.324, -3.025, 0, 0.047);
        s.aim(0, 1.228, -2.91, 2.08 - 0.44 * f, 37 - 16 * f, 6);
      } else s.aim(-1.13 + 1.12 * f, 1.23, -2.56, 7.95 - 4.07 * f, 51 - 23 * f, 13);
      return;
    }
    case 'c-air':
    case 'c-drill': {
      const drill = art === 'c-drill',
        raise = drill ? smooth(t, 0.33, 2.57) : 0;
      gallery(s);
      for (const d of sides)
        for (let j = 0; j < 20; j++) {
          const x = d * (1.81 + 0.776 * (j % 10)),
            z = -1.59 * Math.floor(j / 10);
          s.put(key('miner'), x, 0, z, -d * 29);
          s.put(key('hood'), x, 1.514, z, -d * (42 + 29 * raise), 1, -33 * raise);
          line(s, [x - d * 0.149, 1.226, z + 0.219], [x * 0.762, 0.073, z + 0.758], black, 0.087);
          line(s, [x * 0.762, 0.073, z + 0.758], [0, 0.121, 1.04], brass, 0.059, 0.27);
          if (!drill) s.put(key('glow'), x * 0.762 * f, 0.163, 1.04 + f * (z - 0.28), 0, 0.069);
        }
      if (drill) {
        s.put(key('drill'), 0, 5.58 - 3.14 * raise, 0, 347 * t);
        for (const d of sides) s.box(1.43 * d, 3.95, 0, 1.63, 0.12, 1.762, slate);
        trickle(s, 0, 4.21, 0, 3.8, 4.21, 32, true);
        s.put(key('moon'), 0, 4.32, -0.54, 0, 0.652 * raise + 0.12);
        s.aim(0, 2.13 + 0.495 * raise, 0, 8.119, -23 + 27 * f, 5 - 19 * f);
      } else s.aim(-0.51 + 1.07 * f, 0.707, -0.74, 6.746 + 2.68 * f, -29 + 26 * f, 9);
      return;
    }
    case 'c-fleck':
      sunrise(s, 1.63 + 0.76 * f);
      s.box(-3.41, 5.66, -8.9, 0.094, 0.189, 0.091, chalk, 0.97, 0, 0, -27);
      s.box(0, 0.64, -8.65, 16, 1.662, 0.18, black);
      s.aim(0, 3.32 + 0.56 * f, -10, 10.01, 0, 0);
      return;
    case 'c-promise':
      gallery(s);
      for (const d of sides) {
        s.put(key('stone'), 2.35 * d, 0, -0.49, 0, 1.064);
        s.put(key('miner'), d * 0.842, 0.44 + 0.44 * d, 0, -d * 77);
        s.put(key('hood'), d * 0.842, 1.957 + 0.44 * d, 0, -d * 77, 1, 21 * d);
        s.put(key(d === 1 ? 'left' : 'right'), d * (0.211 - 0.17 * f), 1.86 + d * 0.087, 0.329, 0, 1.47, 0, d * 118);
        line(s, [d * 0.688, 1.561 + 0.44 * d, 0.11], [0, 0.71, 0.571], black, 0.061);
      }
      s.aim(0, 1.92, 0.23, 3.574 - 1.48 * f, -17, 27);
      return;
    case 'c-palms':
    case 'c-strap': {
      const strap = art === 'c-strap';
      s.put(key('basin'), 0, 0, 0);
      for (const d of sides) {
        const grip = strap ? d * sin(5 * t) : 0;
        s.put(
          key(d < 0 ? 'left' : 'right'),
          d * (strap ? 0.137 : 0.217),
          1.57 + 0.134 * grip - (strap ? 0 : 0.27 * (1 - f)),
          d * 0.031,
          d * 13,
          1.36,
          -23,
          d * (strap ? 52 : -7 - 22 * f)
        );
      }
      if (strap) {
        s.box(0, 1.24, -0.037, 0.083, 2.478, 0.021, brass);
        s.put(key('plate'), 0, 1.038 - 0.466 * f, -0.065, 0, 0.176, 90);
      }
      s.aim(
        0,
        (strap ? 1.293 : 1.487) + 0.09 * f,
        -0.063,
        (strap ? 1.513 : 1.079) + 0.18 * f,
        strap ? 23 : -3,
        strap ? 39 : 12 + 9 * f,
        38
      );
      return;
    }
    case 'c-nim':
      s.put(key('basin'), 0, 0, 0);
      s.put(key('nim'), 0, 1.564, 0, 49 - 23 * f, 1, 12 + 8 * f);
      s.aim(0, 1.559, 0, 1.07 - 0.29 * f, 8, 3, 32);
      return;
    case 'c-deep':
    case 'c-chip': {
      const chip = art === 'c-chip';
      s.put(key('basin'), 0, 0, 0);
      sunrise(s, 5.89 + 0.712 * f);
      s.put(key('enamel'), 0, 1.414, -1.603, 0, 0.961, 119);
      s.aim(
        chip ? -0.581 * f : 0,
        chip ? 1.442 + 0.399 * f : 1.468,
        -1.68,
        chip ? 2.31 - 1.432 * f : 1.947,
        0,
        -27,
        chip ? 34 : 48
      );
      return;
    }
    case 'c-lift':
      hooks(s);
      s.put(key('plate'), 0, 0, 0);
      mother(s, -0.83, 0.232, 0.34, -79, 0.139, 0.426, 1, 0.73);
      for (let j = 0; j < 30; j++) {
        const a = (j * Math.PI) / 15;
        line(
          s,
          [4 * cos(a), 0.076, 4 * sin(a)],
          [0.778 * cos(a), 0.34, 0.778 * sin(a)],
          gold,
          0.026,
          0.48 + 0.371 * sin(t * 4 + j)
        );
      }
      s.aim(0, 0.537, 0.04, 7.26 - 2.81 * f, 21 - 36 * f, 29 + 22 * f);
      return;
    case 'c-first':
      gallery(s);
      s.put(key('plate'), 0, 0, 0);
      mantis(s, 0, 0.232, 0, 14, 0.931, { hide: f, close: smooth(t, 4.42, 6.1), bite: f });
      s.aim(0, 1.017 - 0.422 * f, 0, 6.78 - 2.86 * f, -26 + 39 * f, 41 - 19 * f);
  }
}

function brine(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  valley(s);
  switch (art) {
    case 'c-brine':
      s.box(0, 0.032, 0, 11.2, 0.062, 10, chalk);
      for (let i = 0; i < 3; i++) {
        const x = 4.67 * sin(i * 2.09),
          z = 4.09 * cos(i * 2.09);
        s.put(key('bed'), x, 0.064, z);
        steam(s, x, z, 1.563);
      }
      mother(s, -3, 0.067, 0, -81, 0.627, 0, 0, 0.81);
      s.aim(0, 0.776, 0, 14.726 - 3.12 * f, 8 + 17 * f, 71);
      return;
    case 'c-molt':
      for (let i = -6; i < 7; i++) s.put(key('scale'), i * 1.482, 1.142, -1, 90, 0.977 + 0.083 * sin(i));
      for (let i = 0; i < 3; i++) s.put(site('saltSkid'), 0, 0, 2.69 + i * 2.657 - 0.74 * f, 90, 0.847);
      s.aim(-1.92 + 3.446 * f, 1.744, 0.111, 13.617, -34, 13);
      return;
    case 'c-left':
      s.put(key('scale'), -2.27, 3.912, -1, 0, 2.35);
      s.put(key('foot'), 0, 0.301, 0, 0, 1.637, 0, -4 * f);
      s.put(key('foot'), 1.71, 0.059, 0.842, 0, 0.294, 0, -17 * f);
      oracle(s, 3.579, 0, -0.12, -38, 0.697, { nod: 0.191 * f });
      s.aim(0.37 + 0.871 * f, 1.118, 0.229, 5.838 - 1.629 * f, 15, 12);
      return;
    case 'c-mimic':
    case 'c-effort': {
      const effort = art === 'c-effort',
        grab = effort ? 0.91 : 0.638 * f;
      if (effort) mother(s, 0.481, 0, -3.649, -13, 1.67, 0, smooth(t, 3.1, 4.867));
      else s.put(key('foot'), -1.001, 0.334, -2.07, 5, 2.12);
      mantis(s, 0, 0, 0, effort ? 13 : -36, 1, {
        curl: grab,
        nod: 0.23 * grab,
        look: 21 * grab,
        hands: effort
          ? [
              [0.328, 0.56, 0.962],
              [0.462, 0.61, 1],
            ]
          : undefined,
      });
      s.aim(0.19, effort ? 1.207 + 0.824 * f : 0.921, 0.236, effort ? 4.789 : 3.711, -17 + 17 * f, 8);
      return;
    }
    case 'c-wake':
      for (let i = -6; i < 7; i++)
        if (i !== 0) grub(s, i * 0.93, 0, 0.22 * cos(i), 0, 1.1, 0.54 + 0.24 * sin(t * 2 + i));
      mother(s, 4.76, 0, 1.47, -57, 1.301, 0.19 * f);
      s.aim(1.114 - 1.031 * f, 1.273, 0.271, 9.58, 19, 16 + 13 * f);
      return;
    case 'c-mouth':
      s.night(0.568 + 0.273 * f);
      s.put(key('mouth'), 0, 2.36, -2.84, 0, 0.971 + 0.037 * sin(t * 2));
      mantis(s, 0, 0, 0.81 - 0.512 * f, 180, 0.774, { hide: 0.188 * sin(t * 6) + 0.21 });
      s.aim(0, 1.524 + 0.371 * f, -1.291, 6.69 - 1.91 * f, -17 + 17 * f, 5);
  }
}

function quarry(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-slate':
    case 'c-second': {
      const first = art === 'c-slate',
        height = 1.13 + (first ? 0.21 : 0) - 0.193 * smooth(u, 0.24, 0.46);
      for (const d of sides) {
        grub(s, d * 0.864, 0, -0.25, -d * 33, 1.134, 0.66);
        s.box(2.114 * d, height * 0.5, -0.464, 0.212, height, 0.218, brass, 0, 0, 0, d * 9 * f);
      }
      if (first) grub(s, 0, 0, 0, 5, 0.91, 0.72 * f);
      else s.put(key('egg'), 0, 0.436, 0, 0, 0.71);
      s.box(0, height + 0.336, -0.744, 7.46, 0.672, 4.24, slate);
      trickle(s, 0, height, 0.11, 3.42, height, 21, true);
      s.aim(0, 0.73, 0, 2.43 - 0.42 * f, first ? 11 : -26, first ? 2 : -6);
      return;
    }
    case 'c-ford':
      pool(s, -2.77);
      s.put(site('gangBooth'), 5.83, 0, -6.45, -21, 0.79);
      for (let j = 0; j < 5; j++) {
        s.put('unit:ironbloom:droid', 3.16 + j * 1.24, 0.067, -4.13 + j * 0.53, -79, 2.48);
        s.put('unit:chitin:droid', -5.84 + 5.87 * f - j, 0.029, -3 + j * 1.26, 72, 2.23, 5 * sin(t * 9 + j));
      }
      steam(s, 5.45, -6.339, 1.49 + smooth(t, 3.26, 4.36));
      s.aim(-1.35 + 2.66 * f, 1.12, -2, 12.781, -4 + 16 * f, 11);
      return;
    case 'c-camera':
      s.put(site('auctionBalance'), 0, 0, -3.61, 0, 0.677);
      s.put(key('signal'), 0, 2.57, 0);
      s.box(0.511, 2.827, 0.78, 0.113, 0.081, 0.081, [1, 0.07, 0.01], 0.02 + smooth(t, 0.41, 0.59));
      s.aim(0, 2.463, 0.741, 3.341 - 1.286 * f, 21 - 11 * f, -13);
      return;
    case 'c-wave':
      s.put('ibFilm_block', 0, 0, 0);
      tack(s, 0, 1.301, 0, 14, 1.438, smooth(t, 2.81, 4.136));
      for (const d of sides) {
        s.put(key('stone'), d * 4.381, 0, -3.482, 29 * d, 2.636);
        line(s, [d * 1.41, 1.18, -1.42], [d * 1.32, 7, -1.42], black, 0.053);
      }
      s.aim(0, 1.682, 0, 4.481 - 1.94 * f, -18 + 19 * f, 11);
      return;
    case '16': {
      s.put('ibFilm_block', 0, 0, 0);
      for (let j = 0; j < 5; j++) {
        const x = -3.418 + (j % 2) * 0.77,
          z = -2.181 + Math.floor(j / 2) * 1.162;
        s.put(key('egg'), x, 0.49, z, 0, 0.768);
      }
      mantis(s, 2.49, 0, -0.167, -61, 1.14, { reach: f, look: -18 * f });
      const p = smooth(t, 3.51, 7.162) * 4;
      let x = 0,
        z = 0;
      for (let i = 0; i <= Math.min(3, Math.floor(p)); i++) {
        const dx = i === 0 ? 1 : i === 2 ? -1 : 0,
          dz = i === 1 ? 1 : i === 3 ? -1 : 0;
        const a = i === 0 || i === 3 ? -0.781 : 0.781,
          b = i < 2 ? -0.781 : 0.781;
        x = a + dx * 1.562 * Math.min(1, p - i);
        z = b + dz * 1.562 * Math.min(1, p - i);
        line(s, [a, 1.322, b], [x, 1.322, z], blue, 0.045, 1);
      }
      line(s, [2.141, 2.221, -1.76], [x, 2.473, z], brass, 0.212);
      line(s, [x, 2.473, z], [x, 1.342, z], gold, 0.083);
      s.aim(-1.286 + 1.333 * f, 1.187, 0, 7.48 - 1.612 * f, 34, 45);
      return;
    }
    case 'c-root': {
      pool(s, 0);
      const gap = smooth(t, 2.512, 3.49);
      for (const d of sides) {
        line(s, [d * 6, 0.33, 0], [d * (0.042 + gap), 0.334, 0], jade, 0.636);
        s.put('unit:ironbloom:engineer', d * (2.41 - 1.83 * f), 0.065, d * (2.331 - 1.346 * f), d * -137, 1.93);
        trickle(s, d * 0.68, 0.532, 0, 1.44, 0.452, 9);
      }
      cut(s, gap, 0.717, sap);
      s.aim(0, 0.412, 0, 8.292 - 2.673 * f, -13 + 26 * f, 77);
      return;
    }
    case 'c-room':
      pool(s, -5);
      s.box(0, 0.117, 0, 6.63, 0.214, 5.28, chalk);
      oracle(s, 0, 0.232, 0, 12, 1, { nod: 0.32 - 0.37 * f, look: -26 * f });
      trickle(s, 0, 5.45, 0.23, 4.91, 5.21, 18, true);
      s.aim(0, 1.49, 0, 7.132 + 4.14 * f, 28, 38 + 25 * f);
  }
}

function filter(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-order':
      s.put(key('arch'), 0, 0, -2.191, 0, 1.23);
      for (let j = -8; j <= 8; j++) {
        const x = j * 0.416;
        line(
          s,
          [x, 5.9, -2.139],
          [x + 0.239 * sin(t + j), 5.16 * (1 - smooth(t, 3.412, 6.1)) + 0.09, -2.014],
          jade,
          0.35
        );
        s.put(key('egg'), x, 0.175, 0.414, 0, 0.28);
      }
      s.put(key('moon'), 2.904, 0.493, 0.409, 0, 0.123);
      s.aim(1.714 - 1.333 * f, 0.512 + 1.524 * f, -0.15, 4.731 + 3.023 * f, -41 + 19 * f, 19);
      return;
    case 'c-proposal':
      pool(s, 0);
      mother(s, -1.13, 0.041, -1.29, -91, 0.463, 0.34, 1, 0.81);
      s.put('zFilm_bell', 0, 1.97 - 0.617 * f, 0.376, 110 * t, 2.216, 64);
      s.aim(0, 1.271, 0, 5.484, -21 + 24 * f, 12);
      return;
    case 'c-two':
      s.put(site('speakingFork'), 0, 0, -7, 0, 0.914);
      for (const d of sides) {
        s.put(home('cradle'), 5.21 * d, 0, 0, -d * 39, 0.84);
        s.put(key('moon'), 5.21 * d, 1.617, 0, 0, 0.087 + 0.38 * (d === 1 ? f : 1));
      }
      line(s, [-5, 0.386, 0], [5, 0.366, 0], sap, 0.086, 0.64);
      s.aim(0, 1.32, 0, 14.223, 11 - 18 * f, 61 - 13 * f);
      return;
    case 'c-fork':
      s.put(site('speakingFork'), 0, 0, -5.599, 0, 0.672);
      s.put(key('stone'), 0, -0.772, -1.439, 12, 0.716);
      mantis(s, 0, 0.42, -0.88, 0, 0.856, { nod: 0.54 * f, bite: smooth(t, 2.1, 2.36) });
      cut(s, smooth(t, 2.21, 2.86), 1.015, sap);
      s.put(key('glow'), 0, 1.036 - 0.928 * smooth(t, 2.49, 3.69), 0, 0, 0.045);
      s.aim(0, 1.31, 0, 4.271 - 1.842 * f, 11, -8);
      return;
    case '17': {
      sunrise(s, 2.61);
      const turn = smooth(t, 2.706, 5.97);
      s.put(key('hood'), -2.44, 1.538, -2.35, 24, 2.38);
      mantis(s, 0, 0, 0.511 * f, 0, 1, { look: 67 * turn, nod: -0.071 + 0.221 * f, walk: 0.17 });
      s.aim(0.294 * turn, 1.207, 0.297 + 0.599 * f, 4.77 - 2.223 * f, 14 - 29 * f, 11);
      return;
    }
    case 'c-directions':
      s.put(key('basin'), 0, 0, -1);
      s.box(0, 1.162, -0.729, 3.741, 2.32, 0.321, teal);
      for (let i = 0; i < 4; i++) s.box(-1.28 + i * 0.247, 1.973, -0.55, 0.14, 0.034, 0.042, black);
      s.put('legend:glassbone', 2.361, 0.43 + 0.137 * sin(t * 2), -0.27, -47, 0.74);
      const x = -0.54 + 0.806 * smooth(u, 0.17, 0.49),
        y = 1.446 - 0.721 * smooth(u, 0.49, 0.841);
      line(s, [-0.54, 1.446, -0.551], [x, 1.446, -0.551], blue, 0.042);
      line(s, [x, 1.446, -0.551], [x, y, -0.551], blue, 0.042);
      mantis(s, -1.029, 0, 0.971, 118, 0.964, { reach: f });
      bone(s, 'claw', [-0.827, 0.828, 0.117], [x, y, -0.536]);
      s.aim(0.324, 1.096, 0.148, 5.886 - 1.251 * f, -31 + 19 * f, 18);
      return;
    case 'c-answer':
      hooks(s, true);
      mantis(s, -0.84, 0, 0, 66, 0.813, { nod: 0.19 - 0.32 * f, bite: 0.43 * sin(5 * t) });
      s.put(site('listeningBud'), 2.914, 0, -1.601, -39, 0.781);
      s.put(key('moon'), 2.37 - 1.896 * smooth(t, 0.47, 3.614), 1.041, 0.397, 0, 0.063);
      s.aim(0.67 - 0.76 * f, 1.141, 0, 5.892 - 2.371 * f, -18, 7);
  }
}

function visits(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  // Begin each visit on the occupied home map, then move among its rooms.
  if (s.index === 0 && t < 1.72) {
    s.establish(48 - 4 * t, art === 'c-uphill' ? -25 : art === 'c-letter' ? 14 : 33, 27 + t);
    return;
  }
  wetCave(s);
  switch (art) {
    case 'c-uphill': {
      const r = smooth(t, 3.278, 6.28);
      s.box(0, 0.51, 0, 6, 0.09, 1.82, slate, 0, 0, 0, 9);
      s.put(key('egg'), -1.76 + 3.42 * r, 0.784 + 0.532 * r, 0, 0, 0.831, 0, -414 * r);
      grub(s, -2.61 + 3.224 * r, 0.2 + 0.491 * r, 0.189, 82, 0.757, 0.79);
      s.put(home('pump'), 4.81, 0, -4.81, 0, 0.471);
      s.aim(-0.91 + 1.63 * r, 0.992, 0, 5.67 - 0.675 * f, -14, 9);
      return;
    }
    case 'c-wall':
    case 'c-spoons': {
      const spoons = art === 'c-spoons';
      s.put(home('hole'), 0, 0, 0, 0, 0.371);
      grub(s, 0, 0.931, -0.38, 0, 1.11, 0.71);
      if (spoons) {
        for (let j = -4; j <= 4; j++)
          s.put(
            key('spoon'),
            j * 0.157,
            1.338 + 0.316 * f,
            0.47 + 0.511 * f,
            -28 + j * 7,
            0.966,
            -31 + 2 * sin(t * 6 + j)
          );
      } else {
        s.put(key('egg'), 0.31, 1.168, 0.861 - 0.589 * f, 0, 0.487, 61 * f);
        s.put(key('cup'), -0.428, 0.901, 0.15, 0, 0.738);
      }
      s.aim(0, 1.451, 0.148, spoons ? 3.64 - 0.692 * f : 4.336 - 1.36 * f, 9 - 8 * f, 9);
      return;
    }
    case 'c-moon': {
      const a = smooth(t, 0.256, 3.27) * 1.89;
      s.put(key('bed'), 0, 0, 0);
      s.put(key('orb'), 0, 0.721, 0);
      s.put(
        key('orb'),
        0,
        1.277 + 0.843 * sin(a) + 0.554 * cos(a),
        -0.843 + 0.843 * cos(a) - 0.554 * sin(a),
        0,
        1,
        180 - a / rad
      );
      s.put(key('blanket'), 0, 1.298, 0, 0, 0.519);
      s.aim(0, 1.283, -0.166, 5.492 - 1.457 * f, -22 + 37 * f, 23 + 9 * f);
      return;
    }
    case 'c-letter':
      s.put(home('post'), -1.26, 0, -2.754, 0, 0.77);
      s.put(home('mite'), 1.34 - 0.613 * f, 0, 0.389, 0, 0.769, 0, 4 * sin(t * 3));
      s.put(key('mail'), 1.34 - 0.613 * f, 1.496 + 0.094 * sin(t * 2), 0.981, -7, 1, 54);
      s.aim(0.019, 1.431, 0.19, 7.98 - 3.611 * f, 19, 17);
      return;
    case 'c-tastes':
      s.put(home('laundry'), 0, 0, -4.243, 0, 0.581);
      line(s, [-3, 2.161, 0], [3, 2.161, 0], chalk);
      for (const j of [-1, 0, 1]) {
        const y = 1.22 + (j === 1 ? 0.274 * f : 0);
        line(s, [j, 2.16, 0], [j, y, 0], brass);
        s.put(key(j === 1 ? 'egg' : j === 0 ? 'peel' : 'moon'), j, y, 0, 0, j === 1 ? 0.36 : j === 0 ? 1 : 0.203);
        trickle(s, j, y, 0, 0.129, y, 4);
      }
      mantis(s, 2.11, 0, 0.14, -74, 1.043, { reach: f, nod: -0.492 * f });
      s.aim(0.449, 1.37, 0.03, 4.641 - 0.612 * f, 16, 9);
      return;
    case 'c-reply':
      s.put(key('mail'), 0, 0.061, 0, 0, 1.32);
      s.put(key('plate'), 0, 0.113, 0, 0, 0.078);
      for (let i = 0; i < 15; i++)
        s.put(key('egg'), 0.241 * cos(i * 0.456), 0.154, 0.247 * sin(i * 0.456) + i * 0.049 * f, 0, 0.061);
      s.aim(0, 0.116, 0, 1.51 - 0.35 * f, 17, 41 + 28 * f);
      return;
    case 'c-fraud':
      pool(s, -2);
      s.put(key('bed'), 0, 0.06, 0.41, 31, 1.342);
      s.put(key('snail'), -0.51 + 0.458 * f, 0.169, -0.017, 27, 0.891, 0, 3 * sin(t));
      for (let i = 0; i < 6; i++)
        s.put(
          key('mail'),
          0.481 * cos(i * 2.8) + 0.326,
          0.2 + i * 0.047,
          0.69 + 0.64 * sin(i * 3.17) - 0.51 * f,
          i * 23,
          0.735
        );
      s.aim(0, 0.791, 0, 6.11 - 2.714 * f, 5 - 26 * f, 13);
      return;
    case 'c-dinner':
      mantis(s, 0, 0, -1.143, 0, 1.18, { reach: 0.62, look: 24 * sin(t * 2) });
      s.put(key('peel'), -0.394, 0, 0.38);
      s.put(key('shoot'), 0.72, 0, 0.281);
      s.put(key('moon'), 0, 0.157, 0.116, 0, 0.184 + 0.025 * sin(t * 13));
      for (const d of sides) {
        for (const z of [-0.41, 0.571]) s.put(key('cup'), d * 1.097, 0, z, 0, 0.918);
        s.put(key('plate'), d * 0.573, 0.798 + 0.164 * d * sin(t * 3), 0, 0, 0.186, 0, d * 33);
      }
      s.aim(0, 0.657, -0.12, 4.771, 18 - 16 * f, 47);
      return;
    case 'c-dish':
      s.put(key('plate'), 0, 0, 0, 0, 0.361);
      s.put(key('peel'), 0, 0.114, 0, 0, 0.794);
      grub(s, 0, 0.11, -1.081 + 0.329 * f, 0, 1.476, 0.5 + 0.453 * sin(t * 3), true);
      s.aim(0, 0.528, -0.213, 3.491 - 0.389 * f, 27, 11);
      return;
    case 'c-tap': {
      const handle = tick(s, 0, 0, 0, 1, 2.79);
      bone(s, 'whiteLeg', [0.26, 0.47, -0.148], handle);
      grub(s, 0, 0.082, -0.789, -4, 1.29, 0.839 - 0.49 * pulse(t, 2.79, 0.29));
      s.aim(0, 0.591, 0, 2.251 - 0.47 * f, -24 + 18 * f, 31);
      return;
    }
    case 'c-grandmother':
      s.put(home('hole'), 2.15, 0, -2.827, 0, 0.32);
      grub(s, 2.286, 0, -1.824, -28, 0.89, 0.99);
      grub(s, -2.231 + 3.494 * f, 0.02, 1.362 - 1.82 * f + 0.64 * sin(3 * f), 52 + 72 * f, 1.17, 0.12, true);
      s.aim(-0.336 + 0.891 * f, 0.749, 0.147, 6.26 - 1.277 * f, -24, 13);
  }
}

function alone(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-return':
      valley(s);
      pool(s, -7.18);
      mother(s, -1.415 - 3.07 * f, 0, -1.851, -78, 1.169, 0.74, 1, 0.41);
      s.aim(0, 3.411, 0, 17.77 - 1.53 * f, 31 - 16 * f, 11);
      return;
    case 'c-many':
      mother(s, -3.67, 0, 0, -91, 1.361, 0.48);
      for (let j = 0; j < 17; j++) {
        const z = 2.443 - 0.348 * f;
        s.put(key('moon'), -4 + j * 0.669, 1.483 + 0.861 * cos(j * 1.46), z, 0, 0.064 + 0.041 * sin(j + t * 4));
      }
      s.aim(3.31 - 4.83 * f, 2.133, 1.531, 8.941, 7, 21, 37);
      return;
    case 'c-call':
      mother(s, 1.324, 0, -6.783, -49, 0.917, 0.67 + 0.041 * sin(t * 3));
      oracle(s, -1.588, 0, 0, 17, 0.941, { close: smooth(t, 1.421, 2.583), nod: -0.14 * f });
      s.aim(-0.388 - 0.38 * f, 2.299, 0, 9.434 - 2.347 * f, -8, 5);
      return;
    case 'c-galleries':
      for (let i = -1; i <= 1; i++) {
        s.put(key('arch'), i * 6.3, 0, -2.63);
        if (i === 0) continue;
        const shut = smooth(t, 1.89, 3.629);
        s.put('unit:chitin:droid', i * (6.1 - 1.282 * f), 0, -2 + 5.6 * f, -i * 12, 2.22);
        for (let j = -1; j < 2; j++) s.put(key('stone'), i * 6.3 + j * 1.634, 5.131 * (1 - shut), -2.38, j * 93, 1.64);
        trickle(s, i * 6.31, 3.737, -1.351, 5.836, 3.7, 17, true);
      }
      s.aim(0, 1.697, -2.433, 17.958 - 3.694 * f, 8, 14);
      return;
    case 'c-step':
      s.put(site('paleBand'), 0, 0, 0, 90, 1.41);
      s.put(key('scale'), -1.13, 3.689 - 0.947 * f, -0.926, 0, 1.772);
      s.put(
        key('foot'),
        0,
        1.892 - 1.689 * smooth(t, 0.297, 2.28) + 0.131 * pulse(t, 2.71, 0.238),
        1.132 + 0.579 * f,
        0,
        1.372,
        0,
        -11 + 11 * f
      );
      cut(s, 1, 0.118, jade);
      s.aim(-0.671, 1.622, 1.221, 7.455, 21 - 12 * f, 9);
      return;
    case '18':
      s.night(0.861);
      s.put(key('arch'), -3.421, 0, -4.162, 0, 1.156);
      mother(s, 2.817, 0, -0.671, -61, 0.836, 0.679 - 0.516 * f);
      mantis(s, -6.02 + 5.23 * smooth(t, 1.94, 5.86), 0, 0.917, 91, 0.793, {
        walk: pulse(t, 3.866, 2.043),
        nod: -0.26 * f,
      });
      s.aim(-1.22 + 1.217 * f, 2.227 - 1.013 * f, 0, 14.217 - 6.829 * f, 4 - 18 * f, 12);
      return;
    case 'c-pairs':
      s.box(0, 2.61, -1, 22, 5.293, 0.32, chalk);
      for (let i = -8; i <= 8; i++) {
        const x = i * 1.165;
        for (const d of sides)
          line(
            s,
            [x + 0.146 * d, 0.79, -0.82],
            [x + 0.096 * d, 1.387 - 0.24 * d + 0.076 * cos(i), -0.82],
            slate,
            d === 1 ? 0.033 : 0.108
          );
      }
      trickle(s, 0, 1.32, -0.714, 9.21, 1.32, 18, true);
      s.aim(-1.71 + 3.477 * f, 1.163, -0.774, 4.129, 43 - 13 * f, 12);
  }
}

function carrier(s: StoryStage, x: number, z: number, yaw: number) {
  mantis(s, x, 0, z, yaw, 1, { walk: 0.73, reach: 1, nod: 0.31 });
  s.put('zFilm_case', ...rig(x, 0, z, yaw, 1)(0, 0.473 + 0.044 * sin(sceneClock(s) * 7), 1.553), yaw);
}
function crossing(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-bell':
    case 'c-bite':
    case 'c-curb': {
      const second = art === 'c-bite',
        third = art === 'c-curb';
      const bite = third ? 1 - smooth(u, 0.43, 0.618) : second ? smooth(u, 0.253, 0.341) : 0;
      s.put(site('washChoir'), -4, 0, -9, 0, 0.828);
      for (let i = -2; i <= 2; i++) {
        s.put(key('bed'), i * 2.2, 0, -2.12, 0, 1.321);
        mantis(s, i * 2.01, 0.136, -2.37, -22 + 21 * f, 0.718, { bite, look: 13 * f });
      }
      if (!second) carrier(s, third ? 1.26 + 2.12 * f : -1.781 + 1.91 * f, 0.828, 73);
      if (third) s.box(4.871, 0.031, 1, 4.97, 0.059, 3.829, chalk);
      if (second) s.aim(0, 0.938, -1.819, 3.096 - 0.557 * f, -49, 9, 26);
      else if (third) s.aim(2.163 + 1.417 * f, 0.939, 0.557, 6.147, -17, 9);
      else s.aim(0.14, 1.036, 0.196, 8.121 - 1.271 * f, -27 + 22 * f, 17);
      return;
    }
    case 'c-feed':
      s.put(key('bed'), 0, 0, 0);
      s.put(key('shoot'), 0, 0.097, 0, 0, 0.239 + f);
      bone(s, 'claw', [-1.483, 1.674, -0.195], [-0.136, 1.211, 0]);
      s.put(key('glow'), -0.116, 1.321 - (t % 1) * 1.132, 0, 0, 0.043);
      grub(s, 1.726 - 0.79 * f, 0.103, 0.17, -62, 0.776, 0.33);
      s.aim(0.169, 0.622, 0.09, 3.477, -14 + 16 * f, 13);
      return;
    case 'c-strip':
      valley(s);
      for (let i = -2; i <= 2; i++) {
        const x = i * 2.65,
          z = -4.331 + 7.16 * f - cos(i);
        s.put('unit:chitin:harvester', x, 0.061, z, 0, 1.563, 4 * sin(6 * t + i));
        for (let j = 0; j < 4; j++) s.put(key('bed'), x, 0, z + j * 1.95 + 1.312, 0, 1.07);
      }
      s.aim(0, 0, 0, 16.338 - 1.946 * f, 9, 78);
      return;
    case 'c-shelter':
      s.put(key('foot'), -0.315, 5.546, -0.187, 0, 1.846, 0, 171 + 8 * f);
      s.put(key('scale'), -4.921, 2.978, -1.239, -24, 1.957);
      carrier(s, -2.362 + 3.876 * f, 1.113, 82);
      s.aim(-0.43 + 0.684 * f, 2.078, 0, 9.42, -9, 9);
      return;
    case 'c-sky':
      mother(s, 0, 0, 0, -11, 1, 0.58 + 0.15 * f);
      s.aim(0.639, 4.841 + 0.864 * f, 1.428, 3.983 - 1.22 * f, -21, -17, 35);
      return;
    case 'c-last-link':
      s.night(0.54 + 0.361 * f);
      mantis(s, 0, 0, -1.098, 0, 0.846, { reach: 0.591, hide: 0.36 * f, nod: 0.327 * f });
      cut(s, f, 0.616, f < 0.58 ? sap : jade);
      s.aim(0, 0.813, 0, 2.523 + 1.414 * f, 7, 12);
      return;
    case 'c-feet':
      carrier(s, 2.22 * u - 1.13, 0, 90);
      s.aim(2.22 * u - 1.13, 0.369, 0.689, 2.734, 16, 4, 26);
      return;
    case 'c-diesel':
      s.put(key('plate'), 0, 0, 0, 0, 0.695);
      s.put('zFilm_case', 0, 0.162, 0);
      s.box(0, 1.071, -3, 8.73, 2.12, 3.109, slate);
      s.put('rbFilm_pickup', -1.419 + 0.038 * sin(t * 39) * f, 2.154, -2.821, 0, 1.221, 0, 0.72 * sin(t * 27) * f);
      s.aim(0, 0.743 + 1.779 * f, -0.226, 3.608, -16, -7);
  }
}

function landing(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'z-folded-foot':
      s.box(0, 0.107, 0, 13.96, 0.234, 6.81, brass);
      for (const d of sides) s.box(0, 0.431, 3.447 * d, 14, 0.616, 0.189, slate);
      mother(s, -4.67, 0.247, -1.292, -89, 0.901, 0.129, 1, 0.567);
      s.put(key('foot'), 4.482, 0.41, 1.193, 0, 0.94, 0, -6 * f);
      s.aim(0.88 + 0.91 * f, 1.156, 0, 15.673 - 3.473 * f, 11 - 11 * f, 63);
      return;
    case 'z-warm-berth':
      nursery(s, 4);
      for (let i = -1; i < 2; i++) s.put(key('arch'), 5.16 * i, 0, -0.41, 0, 0.81);
      steam(s, 2.73, 0.37, 1.67);
      s.aim(0, 1.573, -2.2, 13.726 - 4.166 * f, 19 - 23 * f, 21);
      return;
    case 'z-crowd':
      nursery(s, 2);
      for (let i = -3; i < 4; i++)
        grub(s, i * 0.985, 0, 0, 0, 1, smooth(t, 0.243 * Math.abs(i), 1.339 + 0.26 * Math.abs(i)));
      bone(s, 'claw', [1.056, 1.503, 1.834], [0.051, 1.047 - 0.376 * f, 0.722]);
      s.aim(0.077, 0.673, 0.412, 4.851 - 2.374 * f, 41, 12);
      return;
    case 'z-lost-tik':
      nursery(s);
      mantis(s, 0, 0, 0, 13, 0.827, { look: 21 * f });
      for (const d of sides) {
        const mist = smooth(t, 2.47, 4.51);
        grub(s, d * (1.07 - 0.642 * mist), 0, 1.431, 4, 1.418, 0.79);
        if (mist > 0) steam(s, d * 0.24, 0.91, 1.91 * mist);
      }
      s.aim(0, 0.966, 0, 3.953 + 1.771 * f, 4 - 6 * f, 3);
      return;
    case 'z-fish-eye':
      s.night(0.58);
      mother(s, 1.513, 0, -1.402, -44, 1.224, 0.281, smooth(t, 0.33, 2.264));
      s.put(key('stone'), 1.88, 0, 0, 0, 1.025);
      for (let i = -2; i <= 2; i++) s.put(key('ripple'), -0.816, 3.589, 0, i * 17, 0.811, 90 + i * 6);
      for (let j = 0; j < 13; j++) {
        const a = t * 0.996 + j * 2.62;
        s.put(
          key('fish'),
          -0.816 + 0.573 * sin(a),
          3.591 + 0.329 * sin(j * 3.411),
          0.491 * cos(a),
          90 + a / rad,
          0.383
        );
      }
      s.aim(0.668 - 0.88 * f, 3.614, 0, 5.577, 8 - 17 * f, 5);
      return;
    case 'z-solo':
      s.night(0.93);
      s.put(home('berths'), -10, 0, -12, 12, 0.761);
      s.put(site('listeningBud'), 3, 0, -3.86, 0, 1.36);
      mother(s, 2.09, 0, 0, -58, 0.864, 0.68 + 0.103 * f, 1, 0.861);
      for (let i = 0; i < 39; i++)
        s.put(key('drop'), 19 * cos(i * 5.54), 8 + 4 * sin(i * 0.91), -16, 0, 0.033 + 0.02 * sin(t + i));
      s.aim(0, 3.198, 0, 15.824 + 2.129 * f, 11, 3);
      return;
    case 'z-wait-next':
      for (const d of sides) s.put(key('door'), 2.493 * d, 0, -1.61);
      s.put(key('blanket'), 0, 0, -0.241);
      grub(s, 0, 0.144, 0.177, 166, 0.92, 0.47 * f);
      s.put(key('radio'), -1.852, 0, -0.434, 41, 0.933);
      s.aim(-0.21, 0.88, 0, 6.142 - 2.621 * f, 18, 14);
      return;
    case 'z-rattle':
      nursery(s);
      line(s, [-5, 1.91, 0], [5, 1.91, 0], brass, 0.05);
      for (let i = -11; i <= 11; i++) {
        const a = (i % 2 ? 1 : -1) * sin(t * 14) * 0.109 * smooth(t, 0.089, 0.937);
        s.put(key('spoon'), i * 0.338 + a, 0.942, 0, 90, 1, -90 - 57 * a);
      }
      s.aim(-0.861 + 1.542 * f, 1.16, -0.139, 2.461, -38, 11);
  }
}

// Follow the embossed marks into the memory and back out to the reader.
// The two letters share the kitchen. The family across the gap changes.
function letter(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u),
    other = s.id === 'after-chitin-nursery';
  const second = other ? 'bench' : 'eggs';
  wetCave(s);
  s.box(0, 0.028, 0, 6.72, 0.051, 4.47, [0.313, 0.205, 0.168]);
  const cups = (place: number) => {
    for (const d of sides)
      for (const j of sides) {
        const x = 1.809 * d,
          z = 1.037 * j;
        s.put(key('cup'), x + d * place * 0.79, 0.128 + 0.117 * sin(place * Math.PI), z - 0.67 * place, 16 * d, 0.526);
      }
  };
  switch (art) {
    case 'z-skin':
    case 'z-mail': {
      const folded = 1 - smooth(t, 1.94, 5.724);
      if (other) {
        s.put(home('mite'), -2.691 - 0.98 * f, 0, 0.259, 81, 0.71);
        s.put(key('mail'), -1.531 * folded, 0.149 + 0.553 * folded, 0, 0, 0.71, 33 * folded);
      }
      s.put(key('table'), -0.938 * folded, 0.108, 0, 0, 1 - 0.66 * folded, 0, 4 * folded);
      if (folded > 0.11)
        for (let i = 0; i < 8; i++)
          s.box(
            -0.938 * folded + (i - 3.5) * 0.188,
            0.14 + folded * 0.093,
            0,
            0.251,
            0.021,
            0.89,
            [0.849, 0.661, 0.34],
            0,
            0,
            0,
            42 * folded * (i % 2 ? 1 : -1)
          );
      cups(1 - smooth(t, 4.49, 7.242));
      s.aim(-0.561 + 0.56 * f, 0.289, 0, 6.139 - 1.467 * f, other ? -27 : 23, other ? 21 + 29 * f : 57);
      return;
    }
    case 'z-drawn-hands':
    case 'z-drawing':
      s.put(key('table'), 0, 0.104, 0);
      cups(0);
      s.aim(-0.137 - 0.538 * f, 0.132, 0.02 + 0.317 * f, 3.824 - 2.327 * f, other ? 5 : -8, 64 + 23 * f);
      return;
    case 'z-old-nim':
    case 'z-years':
      s.box(0, 1.468, -0.69, 2.072, 1.471, 0.117, teal, 0.31);
      for (const d of sides) {
        s.box(0, 1.433 + d * 0.634, -0.571, 2.12, 0.088, 0.133, brass);
        s.box(d * 0.731, 1.468, -0.618, 0.044, 1.387, 0.113, brass);
      }
      s.put(key('elder'), 0, 1.448, 0, other ? 47 - 13 * f : -22 + 27 * f, 1.57, 8 + 7 * f);
      s.put(key('hook'), -0.53, 1.379, -0.54, 0, 0.559);
      s.put(key('enamel'), -0.529, 1.27, -0.428, 0, 0.122, 90);
      s.aim(-0.035, 1.439, 0.023, 1.857 - 0.633 * f, other ? 13 : -7, 6, 36);
      return;
    case 'z-first-spoon':
    case 'z-lesson': {
      const rise = smooth(t, 1.261, 4.286);
      s.put(key('plate'), 0, 0, 0, 0, 0.561);
      mother(s, 0.311, 0.123, -0.396, -26, 0.083, 0.693, 1, 0.695);
      s.put(key('cup'), -0.216, 0.121, 0, 0, 0.578);
      const [hx, hy, hz] = spoon(s, -0.196, 0.221 + rise * 0.092, 0, 129, 0.679, -33 - 17 * rise);
      for (const d of sides) bone(s, 'whiteLeg', [0.267 + d * 0.077, 0.438, -0.301], [hx + d * 0.024, hy, hz]);
      if (other) s.put(key('right'), hx - 0.092, hy + 0.069, hz, 0, 1.126, 4, -116 + 19 * f);
      s.aim(0.137, 0.482, -0.097, 2.021 - 0.574 * f, other ? -23 : 27, 12);
      return;
    }
    case 'z-tap-name':
    case 'z-cup-note': {
      const handle = tick(s, 0, 0, 0, 1, 2.173);
      bone(s, 'whiteLeg', [0.349, 0.742, -0.557], handle);
      mother(s, 0.412, 0, -0.733, -41, 0.138, 0.73);
      s.aim(0, 0.28 + 0.217 * f, 0, 1.892 + 0.782 * f, other ? 2 : -24, 75 - 33 * f);
      return;
    }
    case 'z-hollow':
      s.put(key('cup'), 0, 0, 0);
      s.put(key('spoon'), -0.416, 0.639, 0, 91, 1.094);
      s.put(key('moon'), 0, 1.037, -6.133, 0, 1.139);
      s.aim(0, 0.463, 0, 2.146 + 1.628 * f, -26 + 28 * f, 14);
      return;
    case 'z-underleaf':
    case 'z-bench-window': {
      const a = 1.491 * smooth(t, 0.04, other ? 2.033 : 3.061);
      s.put(key(second), 0, 0.077, 0);
      s.put(key('table'), 0, 0.117 + 1.2 * sin(a), 1.2 * (cos(a) - 1), 0, 1, -a / rad);
      bone(s, 'claw', [2.23, 1.96, 1.747], [1.69, 0.186 + 2.36 * sin(a), 2.36 * cos(a) - 1.2]);
      s.aim(0, 0.274, 0, 4.379 - 0.63 * f, other ? -14 : 11, 46 + 21 * f);
      return;
    }
    case 'z-twelve':
    case 'z-squeeze':
      s.put(key(second), 0, 0.085, 0);
      s.aim(-0.746 + 1.425 * f, 0.13, 0.16, 2.537, other ? -8 : 7, 79 + 6 * f);
      return;
    case 'z-hesitate':
    case 'z-reverse': {
      const turn = Math.PI * smooth(t, 2.689, 5.848);
      oracle(s, 0, 0, -1.882, 4, 0.9, { reach: 0.57, nod: 0.216 * f });
      s.put(
        key(turn > Math.PI / 2 ? 'note' : second),
        0,
        0.28 + 1.176 * sin(turn),
        0.714,
        0,
        0.73,
        (turn > Math.PI / 2 ? 180 : 0) - turn / rad
      );
      line(s, [-3.24, 0.116, 0.391], [-1.034, 0.743, 0.389], jade, 0.074);
      s.put(key('glow'), -1.037, 0.743, 0.389, 0, 0.096 + 0.03 * sin(t * 3));
      bone(s, 'claw', [-0.74, 1.12, -0.41], [-0.61 - 0.301 * pulse(t, 2, 1.884), 0.71, 0.28]);
      s.aim(-0.279, 0.943, 0.501, 5.349 - 1.3 * f, other ? 19 : -21, 31 + 12 * f);
      return;
    }
    case 'z-dedicated':
    case 'z-private':
      s.put(key('note'), 0, 0.094, 0);
      bone(s, 'claw', [2.179, 0.331, 0.624], [1.29 + 0.572 * f, 0.273, 0.861 - 0.227 * f]);
      s.aim(1.326, 0.132, 0.832, 1.281 - 0.337 * f, other ? 5 : -17, other ? 82 : 42);
      return;
    case 'z-keep':
    case 'z-folds': {
      const fold = smooth(t, 0.418, 2.42),
        lift = smooth(t, 2.11, 4.26);
      const angle = fold * 1.431,
        stride = 0.304 * cos(angle),
        y = 0.133 + 0.558 * lift,
        z = 1.879 - 1.174 * lift;
      for (let i = 0; i < 6; i++) {
        const sign = i % 2 ? -1 : 1;
        s.box(
          (i - 2.5) * stride,
          y + 0.152 * sin(angle),
          z,
          0.304,
          0.018,
          0.668,
          [0.881, 0.615, 0.314],
          0,
          0,
          0,
          (sign * angle) / rad
        );
        s.box(
          (i - 2.5) * stride,
          y + 0.152 * sin(angle) + 0.011,
          z + 0.272,
          0.304,
          0.019,
          0.021,
          brass,
          0,
          0,
          0,
          (sign * angle) / rad
        );
      }
      const hand = (d: number): Point => [(d * 2.92 * stride) / 1.45, (y + 0.05) / 1.45, (z + 0.31) / 1.45];
      oracle(s, 0, 0, -0.31, 0, 0.821, { nod: 0.374 - 0.226 * lift, hide: 0.112 * lift, hands: [hand(-1), hand(1)] });
      line(s, [-3.184, 0.171, 1.187], [-1.728, 0.194, 1.651], jade, 0.046);
      for (let i = 0; i < 4; i++) s.put(key('cup'), 1.41 + i * 0.351, 0.063, 1.692, 8, 0.341);
      s.aim(
        0.061,
        0.471 + 0.468 * lift,
        1.474 - 0.557 * lift,
        other ? 3.159 : 4.128 + 1.21 * f,
        other ? 5 : -22,
        other ? 48 - 22 * f : 18
      );
    }
  }
}

export function chitin(s: StoryStage) {
  if (!s.reduced && s.t < 1.24) {
    if (s.art === 'c-bare') return s.establish(52 - 6 * s.t, -18 + 4 * s.t, 38);
    if (s.art === 'c-basin') return s.establish(45 - 5 * s.t, 24, 30 - 3 * s.t);
    if (s.art === 'c-brine') return s.establish(56 - 4 * s.t, -34, 43 - 2 * s.t);
  }
  switch (s.id) {
    case 'chitin-prologue':
    case 'chitin-01':
      return caldera(s);
    case 'chitin-visit-1':
    case 'chitin-visit-2':
    case 'chitin-visit-3':
      return visits(s);
    case 'chitin-02':
      return shore(s);
    case 'chitin-03':
      return clutch(s);
    case 'chitin-04':
      return mine(s);
    case 'chitin-05':
      return brine(s);
    case 'chitin-06':
      return quarry(s);
    case 'chitin-07':
      return filter(s);
    case 'chitin-08':
      return alone(s);
    case 'chitin-09':
      return crossing(s);
    case 'landing-chitin':
    case 'lift-chitin-0':
    case 'lift-chitin-1':
      return landing(s);
    case 'after-chitin':
    case 'after-chitin-nursery':
      return letter(s);
  }
}
