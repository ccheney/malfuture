import { keeperLimb } from '../../../assets/campaign/legends.js';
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
  foldedToe?: Point;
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
function localOf(x: number, y: number, z: number, yaw: number, r: number, [wx, wy, wz]: Point): Point {
  const dx = wx - x,
    dy = wy - y,
    dz = wz - z,
    cs = cos(yaw * rad),
    sn = sin(yaw * rad);
  return [(dx * cs - dz * sn) / r, dy / r, (dx * sn + dz * cs) / r];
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

const tikPart = (part: string) => 'legend:chitin:first:' + part;
const workerPart = (part: string) => 'unit:chitin:droid:' + part;
const origin: Point = [0, 0, 0];
const delta = (a: Point, b: Point): Point => [b[0] - a[0], b[1] - a[1], b[2] - a[2]];

// Match the rest vector to a pair of anchors. Rotation is in the renderer's
// yaw-pitch-roll order. The last two rotations undo the part's rest pose.
function reachTo(s: StoryStage, model: string, rest: Point, base: Point, tip: Point) {
  const pose = axis(base, tip),
    neutral = axis(origin, rest);
  if (pose.length < 0.003) return;
  const a = neutral.yaw * rad,
    b = (pose.pitch - neutral.pitch) * rad;
  const yaw = pose.yaw + Math.atan2(-sin(a), cos(b) * cos(a)) / rad;
  const pitch = Math.asin(sin(b) * cos(a)) / rad;
  const roll = Math.atan2(-sin(b) * sin(a), cos(b)) / rad;
  s.put(model, ...base, yaw, pose.length / neutral.length, pitch, roll);
}

// Reading claws bend outwards, leaving the eye line and the mouth clear.
// With fingers on the same object each elbow stays on its own side.
function readingArm(s: StoryStage, at: ReturnType<typeof rig>, d: number, suffix: string, hip: number, hand: Point) {
  const shoulder: Point = [d * 0.246, hip + 0.014, 0.324];
  const elbow: Point = [
    d * Math.max(0.416, 0.393 + 0.176 * (d * hand[0] - 0.17)),
    Math.min(hip - 0.116, (hip + hand[1]) * 0.5 - 0.159),
    (hand[2] + 0.324) * 0.5 - 0.058,
  ];
  const wrist = at(...elbow);
  reachTo(s, tikPart('tikArm' + suffix), [d * 0.167, -0.232, 0.328], at(...shoulder), wrist);
  reachTo(s, tikPart('tikClaw' + suffix), [-d * 0.233, 0.069, 0.464], wrist, at(...hand));
}

// Subjective inserts keep the shoulder beyond the lens, with an actual
// flexing upper segment and a rounded elbow between it and the claw.
function closeClaw(s: StoryStage, shoulder: Point, tip: Point, flex = 0.23) {
  const d = shoulder[0] < tip[0] ? -1 : 1,
    suffix = d === 1 ? 'R' : 'L';
  const wrist: Point = [
    0.29 * shoulder[0] + 0.71 * tip[0],
    0.29 * shoulder[1] + 0.71 * tip[1] + flex,
    0.29 * shoulder[2] + 0.71 * tip[2],
  ];
  reachTo(s, tikPart('tikArm' + suffix), [d * 0.167, -0.232, 0.328], shoulder, wrist);
  reachTo(s, tikPart('tikClaw' + suffix), [-d * 0.233, 0.069, 0.464], wrist, tip);
}

function sleeve(s: StoryStage, shoulder: Point, elbow: Point, wrist: Point, joint = 1.27) {
  reachTo(s, 'bcFilm_nimArm', [0, 0, 1], shoulder, elbow);
  s.put('bcFilm_knee', ...elbow, 0, joint);
  reachTo(s, 'bcFilm_nimForearm', [0, 0, 1], elbow, wrist);
}

function beetle(s: StoryStage, big: boolean, x: number, y: number, z: number, yaw: number, r: number, pose: Pose) {
  const { walk = 0, nod = 0, reach = 0, look = 0, hide = 0, curl = 0, bite = 0, close = 0, hands } = pose;
  const at = rig(x, y, z, yaw, r),
    clock = sceneClock(s);
  const phase = clock * 7.2 + x * 0.47,
    breath = sin(clock * 2.1 + x) * 0.021;
  const shift = breath + walk * 0.036 * sin(phase * 2) - 0.302 * hide - 0.078 * nod;
  const hip = 0.896 + shift;
  if (big) s.put(key('oracle'), ...at(0, 0.97 + shift, 0), yaw, r, nod * 4);
  else s.put(tikPart('body'), ...at(0, shift, 0), yaw, r);
  const neck = 1.25 + shift - 0.289 * nod,
    chin = 0.624 + 0.072 * nod;
  const [hx, hy, hz] = at(0, neck, chin);
  const h = r * (big ? 1.32 : 1),
    tilt = 19 * nod;
  const anchor = rig(hx, hy, hz, yaw + look, h);
  const head = (i: number, j: number, k: number) =>
    anchor(i, j * cos(tilt * rad) - k * sin(tilt * rad), j * sin(tilt * rad) + k * cos(tilt * rad));
  s.put(big ? key('queen') : tikPart('tikHead'), hx, hy, hz, yaw + look, h, tilt);
  for (const d of sides) {
    const suffix = d === 1 ? 'R' : 'L';
    const blink = Math.max(close, pulse((clock + x * 0.1) % 5, 3.64, 0.122));
    if (blink < 0.96)
      s.put(
        big ? key('citron') : tikPart('tikEye' + suffix),
        ...head(d * 0.206, 0.031, 0.293),
        yaw + look + (big ? 21 * d : 0),
        h * (1 - blink),
        tilt,
        big ? 16 * d : 0
      );
    s.put(
      tikPart('tikFeeler' + suffix),
      ...head(d * 0.162, 0.199, 0.006),
      yaw + look,
      h * (big ? 1.25 : 1),
      tilt - 7 * hide + 5 * sin(clock * 3 + d),
      -d * (5 * sin(clock * 2 - d) + 17 * hide)
    );
    s.put(
      tikPart('tikJaw' + suffix),
      ...head(d * 0.132, -0.124, 0.259),
      yaw + look - 14 * d * bite,
      h,
      tilt - 9 * bite
    );
    for (let j = -1; j <= 1; j++) {
      const t = phase + Math.PI * (j + (d === 1 ? 1 : 0)),
        lift = j === 1 && d === 1 ? curl : 0;
      const { hip: socket, knee, toe } = keeperLimb(d, j);
      const up = Math.max(0, sin(t)) * 0.22 * walk;
      const knuckle = at(
        knee[0] - d * (0.37 * hide + 0.135 * lift),
        knee[1] + up * 0.61 - 0.294 * hide + 0.065 * lift,
        knee[2] + 0.093 * cos(t) * walk
      );
      const footprint =
        d === -1 && j === 1 && pose.foldedToe
          ? pose.foldedToe
          : at(
              toe[0] - d * (0.856 * lift + 0.771 * hide),
              up + lift * 0.576,
              toe[2] - j * 0.467 * hide + 0.245 * cos(t) * walk
            );
      const leg = suffix + (j + 1);
      reachTo(s, tikPart('tikHip' + leg), delta(socket, knee), at(socket[0], hip, socket[2]), knuckle);
      reachTo(s, tikPart('tikLeg' + leg), delta(knee, toe), knuckle, footprint);
    }
    const hand: Point = hands?.[d === 1 ? 1 : 0] ?? [
      d * (0.18 + reach * 0.036) + curl * 0.202,
      0.747 + reach * 0.106 - 0.52 * nod - 0.263 * hide,
      1.116 + 0.419 * reach - 0.168 * hide,
    ];
    readingArm(s, at, d, suffix, hip, hand);
  }
}

export function tik(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, pose: Pose = {}) {
  beetle(s, false, x, y, z, yaw, scale, pose);
}
export function oracle(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, pose: Pose = {}) {
  beetle(s, true, x, y, z, yaw, 1.77 * scale, pose);
}

// A Stalker, unlike Tik, walks on four legs. Carrying the Bell uses the
// actual left and right sickles of the infantry unit with a fixed grip.
export function mantis(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, pose: Pose = {}) {
  const { walk = 0, nod = 0, look = 0, limp = 0, reach = 0, hands, bite = 0 } = pose;
  const k = scale * 2.422,
    at = rig(x, y, z, yaw, scale);
  const step = sceneClock(s) * 7 + x;
  const bounce = 0.025 * sin(step * 2) * walk;
  const neck = 1.162 + bounce - 0.191 * nod,
    nose = 0.545 + 0.082 * nod;
  const pitch = 12 * nod - (hands || reach ? 8 : 0);
  s.put(workerPart('body'), ...at(0, bounce, 0), yaw, k, 6 * nod, 3 * limp);
  s.put(workerPart('turret'), ...at(0, neck, nose), yaw + look, k, pitch);
  const head = rig(...at(0, neck, nose), yaw + look, k);
  s.put(
    workerPart('barrel'),
    ...head(0, -0.008 - 0.106 * sin(pitch * rad), 0.106 * cos(pitch * rad)),
    yaw + look,
    k,
    pitch + 17 * bite
  );
  for (const d of sides) {
    const suffix = d === 1 ? 'R' : 'L';
    // Each native channel contains the front foot and the diagonally
    // opposite rear foot. Pin the lower of the two to the actual floor.
    const swing = sin(step) * d * walk,
      angle = 8 * swing + 5 * limp * d,
      bank = 3 * limp;
    const bottom = (tx: number, tz: number) =>
      cos(angle * rad) * (0.29 * cos(bank * rad) - tx * sin(bank * rad)) + tz * sin(angle * rad);
    const ground = Math.max(bottom(d * 0.42, 0.27), bottom(-d * 0.39, -0.43));
    s.put(
      workerPart('leg' + suffix),
      ...at(0, 2.422 * ground + 0.073 * Math.max(0, swing), -0.0727),
      yaw,
      k,
      angle,
      bank
    );
    const base = at(d * 0.194, 0.896 + bounce - 0.082 * nod, 0.315);
    if (!reach && !hands) {
      s.put(workerPart('jaw' + suffix), ...base, yaw - d * 11 * bite, k, 5 * nod + 17 * bite + 3 * swing);
      continue;
    }
    const target: Point = hands?.[d === 1 ? 1 : 0] ?? [d * 0.3945, 0.918 - 0.719 * nod, 1.55];
    reachTo(s, workerPart('jaw' + suffix), [d * 0.09, -0.221, 0.46], base, at(...target));
  }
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
  return h;
}
function grub(s: StoryStage, x: number, y: number, z: number, yaw = 0, r = 1, reach = 0, old = false, grip?: Point) {
  const wobble = sin(sceneClock(s) * 4.1 + x);
  const at = rig(x, y, z, yaw, r);
  s.put(key(old ? 'aunt' : 'brood'), x, y + Math.abs(wobble) * r * 0.019, z, yaw, r, -3 * reach, 2 * wobble);
  for (const d of sides)
    bone(s, 'whiteLeg', at(d * 0.22, 0.18, 0.33), grip && d === 1 ? grip : at(d * 0.162, 0.27 + reach * 0.36, 0.796));
}

const slate = [0.184, 0.176, 0.252],
  black = [0.052, 0.048, 0.085],
  chalk = [0.751, 0.704, 0.581],
  brass = [0.72, 0.426, 0.11],
  gold = [1, 0.62, 0.135],
  sap = [0.56, 0.966, 0.204],
  jade = [0.123, 0.331, 0.166],
  blue = [0.299, 0.879, 1];
function line(s: StoryStage, a: Point, b: Point, color: number[], w = 0.025, glow = 0) {
  const { yaw, pitch, length } = axis(a, b);
  if (length > 0.001)
    s.box((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2, w, w, length, color, glow, yaw, pitch);
}

function drip(s: StoryStage, x: number, y: number, z: number) {
  s.fx('spray', x, y, z, 0.125, 0.81, 0, -y, 0, 0.56 + x);
  s.fx('ripple', x, 0.082, z, 0.092 + 0.137 * (sceneClock(s) % 1), 0.69);
}
function marsh(s: StoryStage, x: number, y: number, z: number, yaw = 0, r = 1) {
  s.put(site('broodScoop'), x, y - 0.42 * r, z, yaw, r);
}
function arch(s: StoryStage, x: number, z: number, scale = 1) {
  s.put(home('vault'), x, 0, z - 1.648 * scale, 0, scale * 0.5);
}
function tin(s: StoryStage, x: number, y: number, z: number, yaw = 0, r = 1) {
  s.put(key('vessel'), x, y + 0.024 * r, z, yaw, r * 0.463);
}
function wetCave(s: StoryStage) {
  s.night(0.63);
  s.put(home('vault'), 0, 0, -8, 0, 0.84);
  for (const d of sides) {
    s.put('spMossyLimestoneCrag', d * 5.76, 0, -3, 33 * d, 2.683);
    s.put(home('lamp'), d * 3.37, 0, -2.7, 3, 0.61);
    marsh(s, d * 4.26, 0, -1, 22 * d, 1.32);
  }
  arch(s, 0, -2.58, 0.914);
}
function valley(s: StoryStage) {
  for (const d of sides)
    for (let i = -2; i < 3; i++) {
      const x = d * (7.6 + 1.33 * cos(i));
      s.put('basaltPillows', x * 1.49, 0, 4 * i, i * 44, 4.22 + 0.52 * cos(i * 3));
      marsh(s, x, 0, 4 * i, i * 43, 2.2);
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
      marsh(s, x, 0, z, 17 * i, 0.89);
      s.put(key('egg'), x - 0.418, 0.497, z, 0, 0.67, 0, -13);
      grub(s, x + 0.144, 0.117, z, -7 * i, 0.82, 0.5 + 0.499 * sin(2 * sceneClock(s) + i));
    }
}
function gallery(s: StoryStage) {
  s.night(0.72);
  s.put(site('coinFan'), 2.741, 2.16, -4.87, 0, 0.91);
  s.put(site('steamTins'), -2.597, 0, -2.44);
  s.box(0, 3.12, -4.23, 37, 6.36, 0.39, slate);
  for (const d of sides) s.box(d * 18.5, 3.12, 3.5, 0.39, 6.36, 16, slate);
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
  tin(s, x, y, z, 0, r);
  const handle = spoon(s, x, y + r * (0.274 + 0.134 * wait - 0.101 * hit), z, 135, r, -64 + 8 * wait - 8 * hit);
  const since = t - beat;
  if (since >= 0 && since < 0.63) s.fx('ripple', x, y + 0.147 * r, z, r * (0.079 + 0.38 * since), 1 - since / 0.63);
  return handle;
}
function caldera(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-rain':
      s.night(0.7);
      s.put(home('vault'), 0, 0, -7);
      s.put('frontierBroodBeds', 3.83, 0, -4.633, 12, 1.47);
      nursery(s, 4);
      oracle(s, 0, 0, 1.74, 19, 1, { nod: 0.42 - f, look: -11 * f, bite: 0.46 + 0.43 * sin(t * 2.1) });
      s.fx('rain', 0, 0, 1.7, 6.2, 0.98, -0.21);
      s.fx('rain', 0.4, 0.4, 3.2, 4.8, 0.95, -0.18, 0, 0, 1.7);
      s.water(0, 0.08, 3.49, 17.5, 2.68);
      s.fx('mist', 0, 0.14, 3.55, 2.6, 0.48);
      s.fx('spray', 0.82, 5.5 - 3.1 * f, 3.56, 0.193, 0.77, 0, -0.463);
      for (let i = -2; i <= 2; i++)
        s.fx(
          'ripple',
          i * 1.45 + 0.35,
          0.086,
          3.2 + 0.55 * sin(i * 2.1),
          0.34 + 0.16 * sin(t * 4.2 + i),
          0.72,
          0,
          0,
          0,
          i
        );
      s.aim(0, 1.34 + 0.74 * f, 1, 11.1 - 4 * f, -27 + 14 * f, 16 - 10 * f);
      return;
    case 'c-closed':
      wetCave(s);
      tik(s, 0, 0, -1.86, 8, 0.94, {
        hide: 0.23 + 0.31 * f,
        bite: 1,
        look: 9 * sin(t * 1.34),
        hands: [
          [-0.013, 0.849 - 0.107 * f, 1.196],
          [0.021, 0.771 - 0.107 * f, 1.164],
        ],
      });
      s.aim(0, 0.963, -1.76, 5.2 - 2.27 * f, 9, 12);
      return;
    case 'c-chin':
      wetCave(s);
      tik(s, 0, 0, 0, 39, 1, { nod: -0.34 * f, look: -21 * f });
      closeClaw(s, [3.74, 1.219, 1.625], [0.562, 0.964 + 0.174 * f, 0.844], -0.274);
      s.aim(0.522, 0.939 + 0.233 * f, 0.762, 2.46 - 0.91 * f, -3 - 16 * f, 21 - 24 * f, 31);
      return;
    case 'c-snip': {
      wetCave(s);
      const cut = smooth(t, 2.14, 2.29),
        growth = smooth(t, 0.13, 1.61),
        open = smooth(t, 1.68, 2.08) * (1 - cut);
      tik(s, 0, 0, 0, 0, 1, { bite: cut - 0.55 * open, nod: 0.08 * cut });
      for (const d of sides) {
        const root: Point = [0.073 * d, 0.91 - 0.839 * cut, 0.954 + cut * 0.21];
        bone(s, 'whiteLeg', root, [
          d * (0.073 + 0.093 * growth),
          root[1] + growth * (0.061 - 0.074 * cut),
          root[2] + growth * 0.26,
        ]);
      }
      if (growth > 0.02 && cut < 0.85) {
        s.fx('spores', 0, 0.92, 1.04, 0.24, 0.65 * (1 - cut) * growth);
        s.fx('glow', 0, 0.92, 1.04, 0.26, 0.45 * (1 - cut) * pulse(t, 1.1, 0.95));
      }
      s.aim(0, 1.07 - 0.81 * cut, 0.982, 1.78 - 0.16 * cut, -36 + 11 * f, 5, 31);
      return;
    }
    case 'c-laugh':
      wetCave(s);
      oracle(s, 0, 0, 0.16, 13, 1, {
        nod: 0.18 - 0.61 * smooth(u, 0.41, 0.73) + 0.065 * sin(t * 14),
        reach: f,
        look: 16 * f,
      });
      tik(s, -1.48, 0, 3.12, 142, 0.84, {
        look: 13 * f,
        nod: -0.176,
        hands: [
          [-0.189, 0.652, 1.01],
          [0.189, 1.061 + 0.156 * sin(2 * t), 1.467],
        ],
      });
      s.aim(-0.08, 1.44 + 0.36 * f, 0.68, 6.25 + 0.72 * f, 7, 5);
      return;
    case 'c-mothers':
      wetCave(s);
      for (const d of sides)
        for (let i = 0; i < 2; i++)
          oracle(s, d * (4.95 + 1.55 * i), 0, 0.95 + 3.85 * i, -d * (60 + 34 * i), 0.82, { look: d * 8 * sin(t) });
      oracle(s, 0, 0, 1, 0, 1, { look: -38 * smooth(t, 3.19, 5.6), nod: 0.41 * f });
      s.aim(0, 1.44, 1.5, 14.8 - 3.2 * f, 21 - 23 * f, 29 - 16 * f);
      return;
    case 'c-bare':
      valley(s);
      s.box(0, 0.027, 0, 6.1, 0.054, 30, chalk);
      s.put(site('surveySock'), -2.76, 0.032, 4.2, -12);
      for (const d of sides) {
        s.water(d * 5.68, 0.08, -5.14, 4.8, 7.24);
        s.fx('mist', d * 5.68, 0.141, -5.14, 2.31, 0.62);
      }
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
      marsh(s, 0, 0, 0, 0, 1.48);
      for (const d of sides) {
        marsh(s, d * 2.55, 0, -2.25, d * 24, 1.35);
        s.put('basaltPillows', d * 4.4, 0, -4.6, d * 32, 2.4);
      }
      const foot: Point = [0, 0.584 - 0.46 * step, -0.49 + 0.8 * step];
      mantis(s, foot[0] - 1.68, foot[1], foot[2] - 0.96, 0, 4 / 2.422, { limp: 0.054 * (1 - step) });
      s.fx('spores', foot[0], foot[1] + 0.06, foot[2], 0.54, heal * 0.95);
      if (heal > 0.05) s.fx('glow', foot[0], foot[1] + 0.08, foot[2], 0.42, 0.72 * heal);
      s.fx('dust', foot[0], foot[1], foot[2], 0.32, step * (1 - heal));
      if (heal > 0.01) {
        for (let j = 0; j < 7; j++) {
          const a = j * 0.9 + 0.3,
            r0 = 0.54 - 0.08 * (j % 2);
          const root: Point = [r0 * cos(a), 0.125, 0.24 + r0 * sin(a)];
          const mid: Point = [
            root[0] * (1 - 0.62 * heal) + foot[0] * 0.62 * heal,
            0.13 + heal * (0.14 + 0.04 * (j % 3)),
            root[2] * (1 - 0.62 * heal) + foot[2] * 0.62 * heal,
          ];
          const tip: Point = [
            foot[0] + 0.07 * cos(a),
            foot[1] + heal * (0.18 + 0.06 * (j % 3)),
            foot[2] + 0.07 * sin(a),
          ];
          line(s, root, mid, sap, 0.015, 0.78 * heal);
          line(s, mid, tip, sap, 0.012, 0.92 * heal);
        }
      }
      s.aim(0, 0.437, 0.181, 2.27 - 0.65 * heal, 29 - 22 * f, 6);
      return;
    }
    case '13':
    case 'c-unsaid':
      wetCave(s);
      if (art === '13') {
        tik(s, 0, 0, -2.41, 21, 0.747, { look: 28 * sin(u * 3.7), hide: 0.26 });
        s.put('spMossyLimestoneCrag', -3.43, 0, -2.1, 37, 2.22);
        s.put('rockCrag', 3, 0, -2.4, -19, 2.17);
        s.aim(0, 1.23, -2.11, 10.9 - 6.68 * f, 19 - 23 * f, 9);
      } else {
        oracle(s, 2.12, 0, 0.26, -59, 0.96, { nod: 0.48 * f });
        tik(s, -1.16, 0, 1.18, 96, 0.741, { look: -24 * f, nod: -0.31 * f });
        s.aim(0.18, 1.15, 0.64, 5.42 - 0.65 * f, -3, 7);
      }
      return;
    case 'c-name': {
      wetCave(s);
      const [hx, hy, hz] = tick(s, 0, 0, 0, 1.224, 3.61);
      const hitGlow = pulse(t, 3.61, 0.28);
      if (hitGlow > 0.02) s.fx('glow', 0, 0.24, 0, 0.46, 0.85 * hitGlow);
      tik(s, -0.187, 0, -1.47, 0, 1, {
        nod: 0.09 + 0.09 * pulse(t, 3.61, 0.44),
        hands: [
          [-0.41, 0.62, 1.32],
          [hx + 0.187, hy, hz + 1.47],
        ],
      });
      s.put('traceFieldRadio', 1.699, 0, -0.624, -26, 1.434);
      s.aim(0.36 * f, 0.59 + 0.19 * f, -0.38, 3.34 + 0.132 * f, 11 - 27 * f, 66 - 43 * smooth(t, 3.82, 6.6));
      return;
    }
  }
}

function shore(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-tide':
      s.night(0.347);
      s.put(site('fareOrgan'), -9, 0, -4, 9, 0.87);
      s.water(0, 0.14, 2.95, 35, 9.9, 0, u);
      s.put(site('tideGauge'), -6.17, 0, -2.149, 0, 1.185);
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
        if (7 * u > 0.96 + i) s.fx('spray', -5 + 4.27 * i, 0.169, 7 * u - 2.5 - i, 0.683, 0.621, 0, 0, -0.51, i);
      }
      s.aim(0, 1.63, 0.52, 14.6 - 1.4 * f, -24 + 31 * f, 4 + 15 * f);
      return;
    case 'c-lure': {
      s.water(0, 0.14, -5, 35, 9.9, 0, 1 - u);
      s.put(site('saltPump'), -7, 0, -5.12, 22, 0.74);
      const grip: Point = [-0.069, 0.782 + 0.163 * f, 1.091 + 0.456 * f];
      mantis(s, -2.63 - u, 0, 0.63, 72, 1, { nod: -0.14 * f, hands: [grip, [0.23, 0.77, 1.17]] });
      s.put('sporeFern', ...rig(-2.63 - u, 0, 0.63, 72, 1)(...grip), 35, 1.11, 0, -44);
      s.put('unit:chitin:harvester', 3.12 - f, 0, -0.79, -23 - 38 * f, 2.69, 4 * sin(t * 2.4));
      s.fx('spray', 1.37, 1.414, 0.271, 0.64, 0.83, 0, -1.39);
      s.fx('ripple', 1.266, 0.156, -0.69, 0.72 + 0.594 * f);
      s.aim(-0.55, 1.14, 0.17, 7.94 - 1.59 * f, 14, 6, 37);
      return;
    }
    case 'c-prints':
      valley(s);
      for (let i = 0; i < 6; i++) {
        const z = 5.68 - 2.48 * i;
        marsh(s, 0.4 * cos(i * 3), 0, z, 0, 0.844);
        s.put('sporeFern', -0.15, 0.07, z, 0, 0.13 + smooth(t, i * 0.42, 3 + i * 0.39));
        if (i < 4) grub(s, 0.34 * cos(i * 3), 0.109, z - 2.6 + 1.7 * f, 4, 0.81, 0.27 + 0.23 * sin(t * 3 + i));
      }
      s.put('unit:chitin:harvester', 0, 0, 8.26 + u, 4, 2.41);
      s.aim(0, 0.517, 0.26, 10.4 - 3.24 * f, -26, 54 - 22 * f);
      return;
    case 'c-slip':
      for (const d of sides)
        s.put('campaign_door_shutter_closed', d * (5.33 - 2.85 * smooth(u, 0.17, 0.94)), 0, -1.44, 0, 2.606);
      s.put(site('saltPump'), 0, 0, -9, 0, 0.74);
      tik(s, 0, 0, -4.15 + 6.95 * u, 0, 0.73, { walk: 1, hide: 0.42 * pulse(t, 1.71, 0.44) });
      const handle = 2.917 - 2.85 * smooth(u, 0.17, 0.94);
      s.put(key('pull'), handle, 2.28, -0.506);
      closeClaw(s, [handle + 4.131, 5.73, 1.28], [handle, 2.28, -0.386], 0.19);
      s.aim(0.26, 1.22, 0.09 + 1.15 * f, 7.12, 11, 7);
      return;
    case 'c-hooks':
      hooks(s);
      tik(s, 12.16 + 1.94 * f, 0, -2.29, 29, 0.926, { walk: 1 - f, look: -26 * f, nod: -0.15 * f });
      s.aim(12.17 + 1.93 * f, 1.48, -2.56, 5.18 - 1.18 * f, -51, 5);
      return;
    case 'c-gone':
      gallery(s);
      oracle(s, -1.84, 0, 0.12, 41, 0.93, { nod: 0.63 * f, look: -21 * f });
      s.put('campaign_door_shutter_latch', 2.46, 0.96, -2.81, 0, 1.88);
      s.box(2.462, 0.483, -3.118, 3.791, 0.966, 0.16, black);
      s.box(2.462, 0.949, -2.762, 3.79, 0.041, 0.34, brass);
      s.put(site('chinless'), 2, 0, -0.76, 0, 0.49);
      s.water(2, 0.08, -2.31, 1.68, 1.41);
      drip(s, 2, 1.11, -2.35);
      s.aim(0.38 + 0.76 * f, 1.15 - 0.634 * f, -0.31, 6.99 - 0.81 * f, -22, 12);
      return;
  }
}

function fracture(s: StoryStage, amount: number, sun = false, cy = 0.834, cz = 0.931, scale = 1) {
  for (let i = 0; i < 5; i++) {
    const a = 1.14 * i + 0.47,
      r = amount * scale * (i === 3 ? 0.342 : 0.231);
    const end: Point = [r * cos(a), cy + r * sin(a), cz - 0.093 * r];
    line(s, [0, cy, cz], end, sun ? gold : black, 0.017 * Math.max(0.65, scale), sun ? 1 : 0);
    line(
      s,
      end,
      [end[0] + r * 0.48 * cos(a + 0.71), end[1] + r * 0.46 * sin(a + 0.71), end[2] - 0.024 * scale],
      sun ? chalk : black,
      0.013 * Math.max(0.65, scale),
      sun ? 0.74 : 0
    );
  }
  bone(
    s,
    'whiteLeg',
    [0, cy, cz - 0.023 * scale],
    [0.076 * amount * scale, cy + 0.081 * amount * scale, cz + 0.291 * amount * scale]
  );
}
function cut(s: StoryStage, progress: number, height: number, color: number[], width = 0.022) {
  const gap = 0.32 * progress;
  for (const d of sides) {
    const p: Point = [d * (0.003 + gap), height - progress * 0.115, 0];
    const mid: Point = [d * (1.25 + 0.2 * gap), height + 0.055 - progress * 0.04, -0.11];
    line(s, [d * 3, height + 0.121, -0.25], mid, color, width, 0.68);
    line(s, mid, p, color, width * 0.86, 0.76);
    s.fx('spores', ...p, 0.121, 0.826 * (1 - progress), d * 0.139, 0.088);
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
      s.box(lane, 0.044, vehicle / 2 - 6, 0.34, 0.023, vehicle + 12, black);
      for (let j = 0; j < 7; j++) s.put('sporeFern', lane, 0.03, vehicle + j * 0.84 + 0.5, 0, 0.96);
      line(s, [lane, 0.076, vehicle + 0.18], [lane, 0.076, vehicle + 6.4], sap, 0.095, 0.74);
      if (art === 'c-trail' && i === 0) {
        s.fx('spores', lane, 0.14, vehicle + 0.36, 0.36, 0.78, 0, 0.25, -0.35);
        s.fx('dust', lane, 0.12, vehicle - 0.35, 0.44, 0.56);
      }
    }
    if (art === 'c-basin') s.aim(0, 1.37, z - 1, 16.99 - 3.11 * f, 14, 25);
    else s.aim(0, 0.27, z + 1.05, 8.2 - 1.55 * f, 32, 72);
    return;
  }
  s.night(0.546);
  switch (art) {
    case 'c-white':
      arch(s, 0, 1, 0.79);
      s.put(site('toothCarousel'), 1.73, 0, -6.81, -25, 0.68);
      for (let i = 0; i < 6; i++)
        s.put(key('egg'), -1.36 + 0.894 * (i % 3), 0.49, -0.98 * Math.floor(i / 3), 0, 0.8, 0, 8 * sin(i));
      s.put(key('egg'), 1.52, 0.623, 0);
      s.aim(0.21, 0.58, 0, 6.41 - 1.82 * f, 6, 28);
      return;
    case 'c-tooth':
    case 'c-fracture':
    case 'c-every-dawn': {
      s.put(site('toothCarousel'), -1.41, 0, -4.329, 0, 0.486);
      const repeat = art === 'c-fracture',
        dawn = art === 'c-every-dawn';
      if (!repeat) s.put(key('egg'), 0, 1.232, 0, 0, 2);
      if (repeat) {
        s.put(key('citron'), 0, 0.96, -0.716, 0, 12.6);
        s.put(key('queen'), -0.35, 0.32, -5.85, 0, 15.5);
        s.put(key('egg'), 0, 0.876, 0.543, 0, 0.778);
      }
      // Pull back to the same tooth on the second opening.
      if (repeat) fracture(s, smooth((t * 0.511) % 1, 0.05, 0.73), false, 0.876, 0.924, 0.44);
      else fracture(s, smooth(u, 0.04, 0.73), dawn);
      if (dawn) s.aim(0, 0.822, 0.936, 0.687 + 0.62 * f, 12, 2, 34);
      else if (repeat) s.aim(0, 0.94, 0.843, 3.65 - 1.75 * f, -5, 8, 38);
      else s.aim(0, 0.819, 0.984, 1.67 - 0.62 * f, 30 - 23 * f, 16);
      return;
    }
    case '14': {
      const bite = smooth(t, 2.22, 2.54);
      tik(s, 0, 0, -0.927, 0, 0.87, { bite, nod: 0.53 * f });
      s.put(key('egg'), -1.458, 0.871, 0, 0, 1.4);
      cut(s, bite, 0.654, sap, 0.015);
      const snap = pulse(t, 2.38, 0.25);
      if (snap > 0.02) s.fx('glow', 0, 0.654, 0, 0.28, 0.75 * snap);
      s.aim(-0.51, 0.683, 0.03, 3.797 - 1.544 * f, -14, 15);
      return;
    }
    case 'c-silence':
      s.put(site('toothPrint'), 0, 0, -1.009, -15, 0.314);
      cut(s, 0.53 + 0.47 * f, 0.089, jade, 0.015);
      s.aim(0, 0.089, 0, 1.94 - 0.49 * f, 12, 29, 29);
      return;
    case 'c-summons':
      s.put(site('springCave'), 0, -0.596, -5.164, 0, 0.787);
      tik(s, 0, 0, -2.74, -69 + 116 * f, 0.71);
      oracle(s, 3.4, 0, 1.126, -131, 0.88, { nod: -0.13 * f });
      line(s, [0, 0.065, -2.6], [2.11, 0.078, 0.281], sap, 0.04);
      s.fx('glow', 2.11 * f, 0.12, -2.6 + 2.88 * f, 0.337);
      s.aim(0.99, 1.53, -0.39, 8.74, 15, 39 - 13 * f);
  }
}

// Nim swims in the municipal pool whose floor returns at the hearing.
function bathHall(s: StoryStage) {
  s.put('bcFilm_baths', 0, 0, -0.12);
  for (const z of [-6, 0, 6]) s.put('bcFilm_poolFloor', 0, 0.016, z);
  for (const d of sides) s.put('spPergolaBench', d * 2.842, 0.021, -3.47, -d * 90, 0.987);
}
function sunrise(s: StoryStage, y: number) {
  s.box(0, 6, -12, 45, 19, 0.12, [0.073, 0.146, 0.465], 0.16);
  s.put(key('moon'), 0, y, -10.5, 0, 1.76);
  s.fx('glow', 0, y, -9.2, 2.39, 0.681);
  for (let j = 0; j < 9; j++) {
    const a = 0.16 + 0.345 * j;
    s.fx('trail', 0, y, -10.6, 0.059, 0.51, 5.37 * cos(a), 5.37 * sin(a), 0);
  }
}
// The helpers at the breach wear the same suit as Nim. The extended
// forearm ends at the cuff of the grasping hand, leaving both shoulder
// sockets occupied exactly once as the lower miner climbs.
function rescue(s: StoryStage, d: number, grip: number) {
  const x = d * 0.701,
    hip = 1.219 + d * 0.372,
    yaw = -d * 77;
  const at = rig(x, hip, 0, yaw, 1);
  s.put('bcFilm_nimBody', x, hip, 0, yaw);
  s.put(key('hood'), ...at(0, 0.63, 0), yaw, 1, 21 * d);
  for (const side of sides) {
    const knee = at(side * 0.121, -0.367, 0.136);
    const foot = at(side * 0.14, -0.751, -0.061);
    const leg = at(side * 0.127, 0, 0);
    reachTo(s, 'bcFilm_humanThigh', [0, 0, 1], leg, knee);
    reachTo(s, 'bcFilm_humanCalf', [0, 0, 1], knee, foot);
    s.put('bcFilm_boot', ...foot, yaw);
  }
  const upper = at(-d * 0.201, 0.421, 0);
  const lower = at(-d * 0.257, 0.171, 0.143);
  reachTo(s, 'bcFilm_nimArm', [0, 0, 1], upper, lower);
  reachTo(s, 'bcFilm_nimForearm', [0, 0, 1], lower, at(-d * 0.261, 0.027, 0.317));
  s.put(d === 1 ? 'bcFilm_skinHand' : 'bcFilm_skinHandR', ...at(-d * 0.261, -0.016, 0.381), yaw, 1, 128);
  const handX = d * (0.172 - 0.131 * grip),
    handY = 1.637 + 0.055 * d;
  const roll = d === 1 ? 121 : -59;
  s.put(key(d === 1 ? 'left' : 'right'), handX, handY, 0.324, 0, 1.124, 0, roll);
  const elbow: Point = [handX + 0.488 * sin(roll * rad), handY - 0.488 * cos(roll * rad), 0.324];
  reachTo(s, 'bcFilm_nimArm', [0, 0, 1], at(d * 0.202, 0.421, 0), elbow);
  s.put('bcFilm_knee', ...elbow, yaw);
  line(s, at(0, 0.41, 0.184), [0, 0.71, 0.571], black, 0.061);
}
function mine(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-descent':
      hooks(s);
      s.put(site('ventShadow'), -1.831, 0, 0.22, 30, 1.132);
      s.put(site('coinFan'), -4.57, 0, -0.84, 19, 0.71);
      oracle(s, 2, 0, 0, -24, 0.93, { nod: 0.42 * f });
      s.fx('glow', 0.394, 3.91 - 3.78 * f, -2.29, 0.341);
      s.aim(0.276, 2.51 - 1.44 * f, -1.22, 7.11, 23 - 12 * f, 57 - 31 * f);
      return;
    case '15':
    case 'c-wet': {
      const wet = art === 'c-wet';
      hooks(s, true);
      const lean = wet ? 1 : smooth(t, 3.08, 7.11);
      tik(s, 0, 0, -1.23 - 0.72 * lean, 166 + 14 * lean, 0.823, { nod: -0.28 * lean, walk: 0.48 * (1 - lean) });
      s.water(0, 0.08, -2.822, 1.08, 1.328);
      drip(s, 0, 1.21, -3.08);
      if (wet) {
        for (const d of sides) s.fx('glow', d * 0.119, 1.324, -3.025, 0.145);
        s.fx('spray', 0, 1.18, -3.06, 0.16, 0.85, 0, -1.05);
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
          if (!drill && j % 4 === 0)
            s.fx('spores', x * 0.762 * f, 0.163, 1.04 + f * (z - 0.28), 0.294, 0.873, 0, 0.042, 0, j * 0.52);
        }
      if (drill) {
        s.put(key('drill'), 0, 5.58 - 3.14 * raise, 0, 347 * t);
        for (const d of sides) s.box(1.43 * d, 3.95, 0, 1.63, 0.12, 1.762, slate);
        s.fx('dust', 0, 3.94, 0, 1.417, 0.74 * raise, 0, -2.27);
        s.fx('sparks', 0, 3.944, 0.12, 1.143, pulse(t, 1.784, 1.34), 0, -1.863);
        s.fx('flash', 0, 4.28, -0.437, 1.665, raise * 0.83);
        s.aim(0, 2.13 + 0.495 * raise, 0, 8.119, -23 + 27 * f, 5 - 19 * f);
      } else s.aim(-0.51 + 1.07 * f, 0.707, -0.74, 6.746 + 2.68 * f, -29 + 26 * f, 9);
      return;
    }
    case 'c-fleck':
      sunrise(s, 1.63 + 0.76 * f);
      s.box(-3.41, 5.66, -8.9, 0.094, 0.189, 0.091, chalk, 0.97, 0, 0, -27);
      s.box(0, 0.602, -8.65, 16, 1.453, 0.18, black);
      for (const d of sides) s.put('signalBaths', d * 4.796, 0, -8.516, 0, 0.741);
      s.aim(0, 3.32 + 0.56 * f, -10, 10.01, 0, 0);
      return;
    case 'c-promise':
      gallery(s);
      for (const d of sides) {
        s.put('rockCrag', 2.54 * d, 0, -0.49, 0, 1.936);
        rescue(s, d, f);
      }
      s.aim(0, 1.92, 0.23, 3.574 - 1.48 * f, -17, 27);
      return;
    case 'c-palms':
    case 'c-strap': {
      const strap = art === 'c-strap';
      bathHall(s);
      s.water(0, 0.08, -1.02, 5.19, 12.842);
      s.fx('ripple', 0, 0.096, 0, 0.476 + 0.142 * sin(t * 4), 0.682);
      for (const d of sides) {
        if (strap) {
          // Each hand carries the load for half the cycle. The returning
          // thumb moves outboard before closing on the webbing above it.
          const phase = 3.67 * t + (d * Math.PI) / 2;
          const h = 1.623 + 0.147 * cos(phase),
            open = Math.max(0, -sin(phase));
          const x = d * (0.142 * open * open);
          s.put(key(d < 0 ? 'claspL' : 'claspR'), x, h, 0, 0, 1);
          sleeve(s, [d * 0.938, 0.836, 0.821], [d * 0.437, h - 0.145, 0.258], [x + d * 0.119, h, 0]);
        } else {
          const roll = -d * (7 + 22 * f),
            y = 1.57 - 0.27 * (1 - f);
          const palm = rig(d * 0.217, y, d * 0.031, d * 13, 1.36);
          s.put(key(d < 0 ? 'left' : 'right'), ...palm(0, 0, 0), d * 13, 1.36, -23, roll);
          const end = palm(
            0.427 * sin(roll * rad),
            -0.427 * cos(roll * rad) * cos(-23 * rad),
            -0.427 * cos(roll * rad) * sin(-23 * rad)
          );
          reachTo(s, 'bcFilm_nimArm', [0, 0, 1], [d * 0.443, 0.705, 0.927], end);
          s.put('bcFilm_knee', ...end, 0, 1.31);
        }
      }
      if (strap) {
        const weight = 0.827 - 0.384 * f;
        s.put(key('webbing'), 0, weight, 0);
        s.put(key('weight'), 0, weight, 0);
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
      bathHall(s);
      s.water(2.684, 0.088, 0, 4.74, 13.774);
      s.put('bcFilm_nimBody', 0, 0.938, 0, 42);
      for (const d of sides) {
        const at = rig(0, 0, 0, 42, 1);
        sleeve(s, at(0.204 * d, 1.358, 0), at(0.287 * d, 1.036, 0), at(0.226 * d, 0.798, 0.186));
        s.put(d === 1 ? 'bcFilm_skinHandR' : 'bcFilm_skinHand', ...at(0.226 * d, 0.726, 0.24), 42, 1, 139);
      }
      s.put('bcFilm_nimHead', 0, 1.564, 0, 49 - 23 * f, 1, 12 + 8 * f);
      s.aim(0, 1.559, 0, 1.07 - 0.29 * f, 8, 3, 32);
      return;
    case 'c-deep':
    case 'c-chip': {
      const chip = art === 'c-chip';
      s.put(key('basin'), 0, 0, 0);
      for (const d of sides) s.put('roadsideGuardrail', 3.295 * d, 4.368, -7.602, 0, 1.242);
      sunrise(s, 5.89 + 0.712 * f);
      s.water(0, 0.08, -0.61, 19.647, 13.417);
      for (const d of sides) s.fx('bubbles', d * 0.734, 0.166, -1.561, 1.83, 0.84, d * 0.15, 0.74, 0.2, 1.34 + d);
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
      s.put('campaign_plate_idle', 0, 0, 0, 0, 2.109);
      mother(s, -0.83, 0.232, 0.34, -79, 0.139, 0.426, 1, 0.73);
      for (let j = 0; j < 30; j++) {
        const a = (j * Math.PI) / 15;
        s.fx(
          'trail',
          4 * cos(a),
          0.076,
          4 * sin(a),
          0.043,
          0.48 + 0.371 * sin(t * 4 + j),
          -3.222 * cos(a),
          0.264,
          -3.222 * sin(a),
          j
        );
      }
      s.aim(0, 0.537, 0.04, 7.26 - 2.81 * f, 21 - 36 * f, 29 + 22 * f);
      return;
    case 'c-first':
      gallery(s);
      s.put('campaign_plate_idle', 0, 0, 0, 0, 2.109);
      tik(s, 0, 0.232, 0, 14, 0.931, { hide: f, close: smooth(t, 4.42, 6.1), bite: f });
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
      s.water(0, 0.093, 0, 11.12, 9.96);
      for (let i = 0; i < 3; i++) {
        const x = 4.67 * sin(i * 2.09),
          z = 4.09 * cos(i * 2.09);
        marsh(s, x, 0.064, z);
        s.fx('steam', x, 0.318, z, 1.563, 0.716);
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
      s.put(site('sleepingHeart'), -1.816, 0, -6.749, 0, 1.137);
      s.put(key('foot'), 0, 0.301, 0, 0, 1.637, 0, -4 * f);
      oracle(s, 3.35, 0, -0.08, -42, 0.72, {
        nod: 0.191 * f,
        foldedToe: [1.54 + 0.064 * f, 0.36 + 0.06 * f, 0.76],
      });
      s.aim(0.45 + 0.78 * f, 1.08, 0.229, 5.75 - 1.55 * f, 15, 12);
      return;
    case 'c-mimic':
    case 'c-effort': {
      const effort = art === 'c-effort',
        grab = effort ? 0.91 : 0.638 * f,
        rise = smooth(t, 2.35, 4.75);
      if (effort) mother(s, 0.481, 0, -3.649, -13, 1.67, 0, smooth(t, 3.1, 4.867));
      else s.put(key('foot'), -1.001, 0.334, -2.07, 5, 2.12);
      tik(s, 0, 0, 0, effort ? 13 : -36, 1, {
        curl: grab,
        nod: 0.23 * grab,
        look: 21 * grab,
        hands: effort
          ? [
              [0.523, 0.544, 1.032],
              [0.575, 0.612, 1.013],
            ]
          : undefined,
      });
      s.aim(0.19, effort ? 0.84 + 1.14 * rise : 0.921, 0.236, effort ? 5.18 - 0.18 * rise : 3.711, -17 + 17 * f, 8);
      return;
    }
    case 'c-wake':
      for (const d of sides) {
        s.put('basaltPillows', d * 7.2, 0, -13.5, d * 24, 4.4);
        s.put(home('berths'), d * 4.5, 0, -16, d * 18, 0.68);
      }
      for (let i = -6; i < 7; i++)
        if (i !== 0) grub(s, i * 0.93, 0, 0.22 * cos(i), 0, 1.1, 0.54 + 0.24 * sin(t * 2 + i));
      mother(s, 4.76, 0, 1.47, -57, 1.301, 0.19 * f);
      s.aim(1.114 - 1.031 * f, 1.273, 0.271, 9.58, 19, 16 + 13 * f);
      return;
    case 'c-mouth':
      s.night(0.568 + 0.273 * f);
      s.put(key('scale'), -5.0, 2.3, -7.2, -22, 2.05);
      s.put(key('scale'), 5.0, 2.25, -7.2, 22, 2.05);
      s.put(key('scale'), 0, 2.8, -9.8, 0, 2.15);
      s.put(key('mouth'), 0, 2.36, -2.84, 0, 0.971 + 0.037 * sin(t * 2));
      tik(s, 0, 0, 0.81 - 0.512 * f, 180, 0.774, { hide: 0.188 * sin(t * 6) + 0.21 });
      s.aim(0, 1.26 + 0.42 * f, -1.291, 6.92 - 1.72 * f, -17 + 17 * f, 6);
  }
}

function quarry(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-slate':
    case 'c-second': {
      s.put(home('cradle'), 0, 0, -3.925, 0, 0.588);
      const first = art === 'c-slate',
        height = 1.13 + (first ? 0.21 : 0) - 0.193 * smooth(u, 0.24, 0.46);
      for (const d of sides) {
        grub(s, d * 0.864, 0, -0.25, -d * 33, 1.134, 0.66);
        s.box(2.114 * d, height * 0.5, -0.464, 0.212, height, 0.218, brass, 0, 0, 0, d * 9 * f);
      }
      if (first) grub(s, 0, 0, 0, 5, 0.91, 0.72 * f);
      else s.put(key('egg'), 0, 0.436, 0, 0, 0.71);
      s.put(key('ceiling'), 0, height, -0.744);
      s.fx('dust', 0, height, 0.454, 1.167, pulse(u, 0.54, 0.44), 0, -height);
      s.aim(0, 0.73, 0, 2.43 - 0.42 * f, first ? 11 : -26, first ? 2 : -6);
      return;
    }
    case 'c-ford':
      s.water(0, 0.148, -2.77, 32.5, 9.98, 0, u);
      s.put(site('eelRack'), -7.254, 0, -6.941);
      s.put(site('gangBooth'), 5.83, 0, -6.45, -21, 0.79);
      for (let j = 0; j < 5; j++) {
        s.put('unit:ironbloom:droid', 3.16 + j * 1.24, 0.067, -4.13 + j * 0.53, -79, 2.48);
        s.put('unit:chitin:droid', -5.84 + 5.87 * f - j, 0.029, -3 + j * 1.26, 72, 2.23, 5 * sin(t * 9 + j));
      }
      s.fx('steam', 5.45, 1.98, -6.339, 1.91, pulse(t, 3.66, 1.343));
      s.fx('spray', -5.84 + 5.87 * f, 0.161, 0.25, 0.83, 0.773, -0.921);
      s.aim(-1.35 + 2.66 * f, 1.12, -2, 12.781, -4 + 16 * f, 11);
      return;
    case 'c-camera':
      s.put(site('auctionBalance'), 0, 0, -3.61, 0, 0.677);
      s.put(key('signal'), 0, 2.57, 0);
      s.put('railContactFrame', 0, 0, -0.953, 0, 0.633);
      s.fx('glow', 0.511, 2.827, 0.78, 0.312, smooth(t, 0.41, 0.59));
      s.aim(0, 2.463, 0.741, 3.341 - 1.286 * f, 21 - 11 * f, -13);
      return;
    case 'c-wave':
      s.put('ibFilm_block', 0, 0, 0);
      tack(s, 0, 1.301, 0, 14, 1.438, smooth(t, 2.81, 4.136));
      for (const d of sides) {
        s.put('rockCrag', d * 5.07, 0, -3.482, 29 * d, 4.362);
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
      const p = smooth(t, 3.51, 7.162) * 4;
      let x = -0.781,
        z = -0.781;
      for (let i = 0; i <= Math.min(3, Math.floor(p)); i++) {
        const dx = i === 0 ? 1 : i === 2 ? -1 : 0,
          dz = i === 1 ? 1 : i === 3 ? -1 : 0;
        const a = i === 0 || i === 3 ? -0.781 : 0.781,
          b = i < 2 ? -0.781 : 0.781;
        x = a + dx * 1.562 * Math.min(1, p - i);
        z = b + dz * 1.562 * Math.min(1, p - i);
        if (Math.hypot(x - a, z - b) > 0.002) s.fx('beam', a, 1.322, b, 0.036, 0.948, x - a, 0, z - b);
      }
      // Grounded gantry post on the back-left corner clears Tik's head and feelers cleanly;
      // a linked brass tiller lets Tik's right claw physically guide the stylus.
      line(s, [-1.52, 0, -1.52], [-1.52, 2.38, -1.52], slate, 0.22);
      s.box(-1.52, 2.38, -1.52, 0.34, 0.22, 0.34, brass);
      line(s, [-1.52, 2.38, -1.52], [x, 2.38, z], brass, 0.14);
      line(s, [x, 2.38, z], [x, 1.342, z], gold, 0.072);
      const grip: Point = [1.22 + 0.36 * x, 1.44, -0.06 + 0.36 * z];
      line(s, [x, 1.82, z], grip, brass, 0.068);
      s.box(grip[0], grip[1], grip[2], 0.13, 0.13, 0.13, gold, 0.35);
      const tx = 2.46,
        tz = 0.08,
        tyaw = -84,
        ts = 1.1;
      tik(s, tx, 0, tz, tyaw, ts, {
        look: -14 + 18 * (z / 0.781),
        nod: 0.08,
        hands: [localOf(tx, 0, tz, tyaw, ts, [1.34, 1.33, 0.46]), localOf(tx, 0, tz, tyaw, ts, grip)],
      });
      s.fx('sparks', x, 1.387, z, 0.227, p > 0 && p < 4 ? 0.96 : 0);
      s.aim(-1.2 + 1.32 * f, 1.187, 0, 7.65 - 1.55 * f, 34, 44);
      return;
    }
    case 'c-root': {
      s.water(0, 0.15, 0, 22.16, 10.6, 0, u);
      const gap = smooth(t, 2.512, 3.49);
      for (const d of sides) {
        s.put('ibFilm_root', d * (0.043 + gap), 0.505, 0, d < 0 ? 180 : 0, 1.39);
        s.put('unit:ironbloom:engineer', d * (2.41 - 1.83 * f), 0.065, d * (2.331 - 1.346 * f), d * -137, 1.93);
        s.fx('spray', d * 0.427, 0.487, 0, 0.889, 0.82, d * 0.688, 0, 0, d * 3.47);
        s.fx('sparks', d * 0.147, 0.761, 0, 0.414, pulse(t, 2.79, 0.933));
        if (gap < 0.78) {
          line(
            s,
            [d * (0.04 + gap), 0.52, -0.05 * d],
            [d * (0.01 + 0.35 * gap), 0.54 - 0.06 * gap, 0.04 * d],
            sap,
            0.022,
            0.72 * (1 - gap)
          );
          s.fx('spores', d * (0.04 + gap), 0.54, 0, 0.18, 0.82 * (1 - gap), d * 0.22, 0.12);
        }
      }
      s.aim(0, 0.412, 0, 8.292 - 2.673 * f, -13 + 26 * f, 77);
      return;
    }
    case 'c-room':
      s.water(0, 0.116, 0, 28.37, 14.78);
      s.box(0, 0.117, 0, 6.63, 0.214, 5.28, chalk);
      oracle(s, 0, 0.232, 0, 12, 1, { nod: 0.32 - 0.37 * f, look: -26 * f });
      s.fx('dust', 0, 4.36, 0.214, 1.62, 0.316, 0, -3.933);
      s.aim(0, 1.49, 0, 7.132 + 4.14 * f, 28, 38 + 25 * f);
  }
}

function filter(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'c-order':
      arch(s, 0, -2.191, 1.23);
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
      s.fx('glow', 2.904, 0.359, 0.409, 0.243, 0.94);
      s.aim(1.714 - 1.333 * f, 0.512 + 1.524 * f, -0.15, 4.731 + 3.023 * f, -41 + 19 * f, 19);
      return;
    case 'c-proposal':
      s.water(0, 0.126, 0, 14.73, 10.08);
      s.fx('hologram', 0, 0.561, 0.376, 1.24, 0.7);
      mother(s, -1.13, 0.041, -1.29, -91, 0.463, 0.34, 1, 0.81);
      s.put('singularity_core', 0, 1.17 - 0.617 * f, 0.376, 110 * t, 0.84);
      s.fx('glow', 0, 1.97 - 0.617 * f, 0.376, 0.663, 0.5);
      s.aim(0, 1.271, 0, 5.484, -21 + 24 * f, 12);
      return;
    case 'c-two':
      s.put(site('speakingFork'), 0, 0, -7, 0, 0.914);
      for (const d of sides) {
        s.put(home('cradle'), 5.21 * d, 0, 0, -d * 39, 0.84);
        s.fx('glow', 5.21 * d, 1.93, 0, 1.042, d === 1 ? f : 1);
      }
      line(s, [-5, 0.386, 0], [5, 0.366, 0], sap, 0.086, 0.64);
      s.aim(0, 1.32, 0, 14.223, 11 - 18 * f, 61 - 13 * f);
      return;
    case 'c-fork':
      s.put(site('speakingFork'), 0, 0, -5.599, 0, 0.672);
      s.put('basaltPillows', 0, -0.536, -1.199, 12, 1.261);
      tik(s, 0, 0.42, -0.88, 0, 0.856, { nod: 0.54 * f, bite: smooth(t, 2.1, 2.36) });
      cut(s, smooth(t, 2.21, 2.86), 1.015, sap, 0.022);
      s.fx('spores', 0, 1.036 - 0.928 * smooth(t, 2.49, 3.69), 0, 0.136, pulse(t, 3.09, 1.314));
      s.aim(0, 1.31, 0, 4.271 - 1.842 * f, 11, -8);
      return;
    case '17': {
      sunrise(s, 2.61);
      const turn = smooth(t, 2.706, 5.97);
      s.put(site('changeRail'), -7.363, 0, -2.56, 12, 0.791);
      tik(s, 0, 0, 0.511 * f, 0, 1, {
        look: 67 * turn,
        nod: -0.071 + 0.221 * f,
        walk: 0.17 + 0.32 * sin(turn * Math.PI),
      });
      s.aim(0.294 * turn, 1.207, 0.297 + 0.599 * f, 4.77 - 2.223 * f, 14 - 29 * f, 11);
      return;
    }
    case 'c-directions':
      bathHall(s);
      s.water(0, 0.073, 0.48, 12.34, 6.458);
      s.put(key('locker'), 0, 0, -0.736);
      s.put('legend:glassbone', 2.361, 0.43 + 0.137 * sin(t * 2), -0.27, -47, 0.74);
      const x = -0.54 + 0.806 * smooth(u, 0.17, 0.49),
        y = 1.446 - 0.721 * smooth(u, 0.49, 0.841);
      line(s, [-0.54, 1.446, -0.551], [x, 1.446, -0.551], blue, 0.042);
      line(s, [x, 1.446, -0.551], [x, y, -0.551], blue, 0.042);
      // Draw with the near claw, maintaining contact with the enamel.
      const angle = 149 * rad,
        dx = x + 0.757,
        dz = -1.322;
      tik(s, -0.757, 0, 0.786, 149, 0.964, {
        look: 14 - 15 * f,
        hands: [
          [(dx * cos(angle) - dz * sin(angle)) / 0.964, y / 0.964, (dx * sin(angle) + dz * cos(angle)) / 0.964],
          [0.214, 0.732, 1.129],
        ],
      });
      s.aim(0.324, 1.096, 0.148, 5.886 - 1.251 * f, -31 + 19 * f, 18);
      return;
    case 'c-answer':
      hooks(s, true);
      tik(s, -0.84, 0, 0, 66, 0.813, { nod: 0.19 - 0.32 * f, bite: 0.43 * sin(5 * t) });
      s.put(site('listeningBud'), 2.914, 0, -1.601, -39, 0.781);
      s.fx('glow', 2.37 - 1.896 * smooth(t, 0.47, 3.614), 1.041, 0.397, 0.217);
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
      s.put(key('ramp'), 0, 0.51, 0, 0, 1, 0, 9);
      s.put(key('egg'), -1.76 + 3.42 * r, 0.784 + 0.532 * r, 0, 0, 0.831, 0, -414 * r);
      grub(s, -2.61 + 3.224 * r, 0.2 + 0.491 * r, 0.189, 82, 0.757, 0.79);
      s.put(home('egg'), -3.641, 0, -0.971, 0, 0.634);
      s.put(home('pump'), 4.81, 0, -4.81, 0, 0.471);
      s.aim(-0.91 + 1.63 * r, 0.992, 0, 5.67 - 0.675 * f, -14, 9);
      return;
    }
    case 'c-wall':
    case 'c-spoons': {
      const spoons = art === 'c-spoons';
      s.put(home('hole'), 0, 0, 0, 0, 0.371);
      s.put(home('spoons'), -1.291, 0, -2.251, 0, 0.74);
      if (spoons) {
        const hold: Point = [0.055, 1.23 + 0.08 * f, 0.34 + 0.12 * f];
        grub(s, 0, 0.931, -0.38, 0, 1.11, 0.71, false, hold);
        // Fan the bowls out neatly inside the circular opening from the child's cupped grip.
        for (let j = -3; j <= 3; j++) {
          const yaw = 172 - j * 6.2,
            pitch = 22 + 4 * sin(t * 6 + j),
            r = 0.62;
          const dy = r * (0.071 * cos(pitch * rad) - 0.716 * sin(pitch * rad));
          const dz = r * (0.071 * sin(pitch * rad) + 0.716 * cos(pitch * rad));
          s.put(
            key('spoon'),
            hold[0] - sin(yaw * rad) * dz,
            hold[1] - dy,
            hold[2] - cos(yaw * rad) * dz,
            yaw,
            r,
            pitch
          );
        }
      } else {
        s.put(key('egg'), 0.31, 1.168, 0.861 - 0.589 * f, 0, 0.487, 61 * f);
        grub(s, 0, 0.931, -0.38, 0, 1.11, 0.71, false, [0.349, 1.407, 0.861 - 0.589 * f]);
        tin(s, -0.428, 0.901, 0.15, 0, 0.738);
      }
      s.aim(0, 1.451, 0.148, spoons ? 3.64 - 0.692 * f : 4.336 - 1.36 * f, 9 - 8 * f, 9);
      return;
    }
    case 'c-moon': {
      const a = smooth(t, 0.256, 3.27) * 1.89;
      marsh(s, 0, 0, 0);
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
      s.put(key('hinge'), 0, 1.274, -0.843);
      s.aim(0, 1.283, -0.166, 5.492 - 1.457 * f, -22 + 37 * f, 23 + 9 * f);
      return;
    }
    case 'c-letter': {
      s.water(-2.33, 0.08, -4.863, 15.919, 6.309, 0, u);
      s.put(home('post'), -1.26, 0, -2.754, 0, 0.77);
      s.put(home('mite'), 1.34 - 0.613 * f, 0, 0.389, 0, 0.769, 0, 4 * sin(t * 3));
      const postalX = 1.34 - 0.613 * f;
      const postalY = 1.496 + 0.094 * sin(t * 2);
      s.put(key('mail'), postalX, postalY, 0.981, -7, 1, 54);
      for (const d of sides)
        bone(
          s,
          'whiteLeg',
          [postalX + 0.163 * d, 0.863, 0.939],
          [postalX + 0.344 * d, postalY - 0.172, 0.863 + 0.041 * d]
        );
      s.aim(0.019, 1.431, 0.19, 7.98 - 3.611 * f, 19, 17);
      return;
    }
    case 'c-tastes':
      s.put(home('laundry'), 0, 0, -4.243, 0, 0.581);
      line(s, [-3, 2.161, 0], [3, 2.161, 0], chalk);
      for (const j of [-1, 0, 1]) {
        const y = 1.22 + (j === 1 ? 0.274 * f : 0);
        line(s, [j, 2.16, 0], [j, y, 0], brass);
        s.put(key(j === 1 ? 'egg' : j === 0 ? 'peel' : 'moon'), j, y, 0, 0, j === 1 ? 0.36 : j === 0 ? 1 : 0.203);
        drip(s, j, y, 0);
      }
      tik(s, 2.321, 0, 0.256, -91, 1.043, {
        nod: -0.492 * f,
        hands: [
          [-0.201, (1.147 + 0.274 * f) / 1.043, 1.157],
          [0.219, 0.892, 1.15],
        ],
      });
      s.aim(0.449, 1.37, 0.03, 4.641 - 0.612 * f, 16, 9);
      return;
    case 'c-reply':
      s.put(key('mail'), 0, 0.061, 0, 0, 1.32);
      s.water(0, 0.084, 0, 2.11, 1.49);
      s.fx('ripple', 0, 0.088, 0, 0.389 + 0.06 * sin(t * 4), 0.729);
      s.put(key('dish'), 0, 0.113, 0, 0, 0.078);
      for (let i = 0; i < 15; i++)
        s.put(key('egg'), 0.241 * cos(i * 0.456), 0.154, 0.247 * sin(i * 0.456) + i * 0.049 * f, 0, 0.061);
      s.aim(0, 0.116, 0, 1.51 - 0.35 * f, 17, 41 + 28 * f);
      return;
    case 'c-fraud':
      s.water(0, 0.113, -2, 13.53, 8.153);
      s.fx('ripple', 0.302, 0.119, 0.217, 1.358 + 0.189 * sin(t * 3), 0.548);
      marsh(s, 0, 0.06, 0.41, 31, 1.342);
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
    case 'c-dinner': {
      const lid = (d: number): Point => [(d * 0.573) / 1.18, (0.835 + 0.164 * d * sin(t * 3)) / 1.18, 1.143 / 1.18];
      mantis(s, 0, 0, -1.143, 0, 1.18, { look: 24 * sin(t * 2), hands: [lid(-1), lid(1)] });
      s.put(key('peel'), -0.394, 0, 0.38);
      s.put('sporeFern', 0.72, 0, 0.281);
      s.fx('fire', 0, 0.116, 0.116, 0.47, 0.847);
      for (const d of sides) {
        for (const z of [-0.41, 0.571]) tin(s, d * 1.097, 0, z, 0, 0.918);
        s.put(key('dish'), d * 0.573, 0.798 + 0.164 * d * sin(t * 3), 0, 0, 0.186, 0, d * 33);
      }
      s.aim(0, 0.657, -0.12, 4.771, 18 - 16 * f, 47);
      return;
    }
    case 'c-dish':
      s.put(key('dish'), 0, 0, 0, 0, 0.361);
      s.put(key('peel'), 0, 0.114, 0, 0, 0.794);
      grub(s, 0, 0.11, -1.081 + 0.329 * f, 0, 1.476, 0.5 + 0.453 * sin(t * 3), true);
      s.aim(0, 0.528, -0.213, 3.491 - 0.389 * f, 27, 11);
      return;
    case 'c-tap': {
      const handle = tick(s, 0, 0, 0, 1, 2.79);
      grub(s, 0, 0.082, -1.013, -4, 1.29, 0.839 - 0.49 * pulse(t, 2.79, 0.29), false, handle);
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
      for (const d of sides) {
        s.water(d * 6.41, 0.08, -7.18, 10.31, 7.153);
        s.fx('mist', d * 6.41, 0.132, -7.153, 2.19, 0.574);
      }
      mother(s, -1.415 - 3.07 * f, 0, -1.851, -78, 1.169, 0.74, 1, 0.41);
      s.aim(0, 3.411, 0, 17.77 - 1.53 * f, 31 - 16 * f, 11);
      return;
    case 'c-many':
      s.put(site('curlingFoot'), -7.11, 0, -3.923, 19, 0.672);
      mother(s, -3.67, 0, 0, -91, 1.361, 0.48);
      for (let j = 0; j < 17; j++) {
        const z = 2.443 - 0.348 * f;
        s.fx('glow', -4 + j * 0.669, 1.483 + 0.861 * cos(j * 1.46), z, 0.276, 0.647 + 0.316 * sin(j + t * 4));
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
        arch(s, i * 6.3, -2.63);
        if (i === 0) continue;
        const shut = smooth(t, 1.89, 3.629);
        s.put('unit:chitin:droid', i * (6.1 - 1.282 * f), 0, -2 + 5.6 * f, -i * 12, 2.22);
        for (let j = -1; j < 2; j++) s.put('rockCrag', i * 6.3 + j * 1.634, 5.131 * (1 - shut), -2.38, j * 93, 2.77);
        s.fx('dust', i * 6.31, 0.82, -1.351, 2.88, shut * 0.843, 0, 0.892, 0.73, i + 1);
      }
      s.aim(0, 1.697, -2.433, 17.958 - 3.694 * f, 8, 14);
      return;
    case 'c-step':
      s.put(site('paleBand'), 0, 0, 0, 90, 1.41);
      s.put(site('curlingFoot'), -0.617, 0, -3.91, 4, 0.718);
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
      arch(s, -3.421, -4.162, 1.156);
      mother(s, 2.817, 0, -0.671, -61, 0.836, 0.679 - 0.516 * f);
      tik(s, -6.02 + 5.23 * smooth(t, 1.94, 5.86), 0, 0.917, 91, 0.793, {
        walk: pulse(t, 3.866, 2.043),
        nod: -0.26 * f,
      });
      s.aim(-1.22 + 1.217 * f, 2.227 - 1.013 * f, 0, 14.217 - 6.829 * f, 4 - 18 * f, 12);
      return;
    case 'c-pairs':
      for (const d of sides) s.put(site('chalkStack'), d * 1.862, 0, -0.363, d * 23, 0.541);
      s.box(0, 2.61, -1, 22, 5.293, 0.32, chalk);
      // Subtle chalk stone courses so the wall reads as quarried mine rock.
      for (let r = 0; r < 5; r++) s.box(0, 0.42 + r * 0.58, -0.837, 22, 0.014, 0.006, [0.58, 0.54, 0.44]);
      // Dozens of paired claw scratches across the wall: one broader Long Mother mark beside one fine Tik mark.
      for (let row = 0; row < 3; row++) {
        for (let i = -7; i <= 7; i++) {
          const seed = row * 17 + i * 3.1;
          const x = i * 0.52 + 0.16 * sin(seed * 1.7) + (row % 2) * 0.22;
          const y0 = 0.56 + row * 0.54 + 0.14 * cos(seed * 2.3);
          const len = 0.22 + 0.07 * sin(seed * 1.3);
          const lean = 0.032 * sin(seed * 2.1);
          line(s, [x - 0.042, y0, -0.831], [x - 0.042 + lean, y0 + len, -0.831], slate, 0.022);
          line(s, [x + 0.036, y0 + 0.02, -0.831], [x + 0.036 + lean * 0.7, y0 + len * 0.68, -0.831], black, 0.01);
        }
      }
      s.fx('dust', -1.677 + 3.46 * f, 1.322, -0.699, 0.48, 0.481, 0, -1.278);
      s.aim(-1.71 + 3.477 * f, 1.24, -0.774, 3.85, 36 - 14 * f, 10);
  }
}

function carrier(s: StoryStage, x: number, z: number, yaw: number) {
  const height = 0.473 + 0.044 * sin(sceneClock(s) * 7);
  mantis(s, x, 0, z, yaw, 1, {
    walk: 0.73,
    reach: 1,
    nod: 0.31,
    hands: [
      [-0.3945, height + 0.186, 1.553],
      [0.3945, height + 0.186, 1.553],
    ],
  });
  s.put('zFilm_case', ...rig(x, 0, z, yaw, 1)(0, height, 1.553), yaw);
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
        marsh(s, i * 2.2, 0, -2.12, 0, 1.321);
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
      marsh(s, 0, 0, 0);
      s.put('sporeFern', 0, 0.097, 0, 0, 0.239 + f);
      closeClaw(s, [-4.915, 2.431, -0.481], [-0.136, 1.211 - 0.066 * sin(t * 3), 0], 0.28);
      s.fx('spores', -0.116, 1.221, 0, 0.182, 0.8, 0, -1.29);
      grub(s, 1.726 - 0.79 * f, 0.103, 0.17, -62, 0.776, 0.33);
      s.aim(0.169, 0.622, 0.09, 3.477, -14 + 16 * f, 13);
      return;
    case 'c-strip':
      valley(s);
      for (let i = -2; i <= 2; i++) {
        const x = i * 2.65,
          z = -4.331 + 7.16 * f - cos(i);
        s.put('unit:chitin:harvester', x, 0.061, z, 0, 1.563, 4 * sin(6 * t + i));
        for (let j = 0; j < 4; j++) marsh(s, x, 0, z + j * 1.95 + 1.312, 0, 1.07);
      }
      s.aim(0, 0, 0, 16.338 - 1.946 * f, 9, 78);
      return;
    case 'c-shelter':
      s.put(key('foot'), -0.315, 5.546, -0.187, 0, 1.846, 0, 171 + 8 * f);
      s.put(key('scale'), -4.921, 2.978, -1.239, -24, 1.957);
      s.put(key('scale'), -2.928, 4.74, -1.162, -43, 1.682);
      s.put(key('scale'), -0.191, 5.643, -1.134, -69, 1.546);
      s.put(key('scale'), 2.163, 5.079, -1.041, -82, 1.316);
      carrier(s, -2.362 + 3.876 * f, 1.113, 82);
      s.aim(-0.43 + 0.684 * f, 2.078, 0, 9.42, -9, 9);
      return;
    case 'c-sky':
      s.put('tunnelPortalArch', 0, 0, -5.314, 0, 2.226);
      mother(s, 0, 0, 0, -11, 1, 0.58 + 0.15 * f);
      s.aim(0.639, 4.841 + 0.864 * f, 1.428, 3.983 - 1.22 * f, -21, -17, 35);
      return;
    case 'c-last-link':
      s.night(0.54 + 0.361 * f);
      tik(s, 0, 0, -1.098, 0, 0.846, { reach: 0.591, hide: 0.36 * f, nod: 0.327 * f, bite: smooth(u, 0.12, 0.38) });
      cut(s, f, 0.616, f < 0.58 ? sap : jade, 0.02);
      s.aim(0, 0.813, 0, 2.523 + 1.414 * f, 7, 12);
      return;
    case 'c-feet':
      carrier(s, 2.22 * u - 1.13, 0, 90);
      s.aim(2.22 * u - 1.13, 0.369, 0.689, 2.734, 16, 4, 26);
      return;
    case 'c-diesel':
      s.put('campaign_plate_idle', 0, 0, 0, 0, 1.469);
      s.put('zFilm_case', 0, 0.162, 0);
      s.box(0, 1.071, -3, 8.73, 2.12, 3.109, slate);
      s.fx('smoke', -3.444, 2.467, -1.758, 0.714, smooth(t, 0.326, 1.159), -0.922, 0.747);
      s.put(
        'unit:rustborn:scout',
        -1.419 + 0.038 * sin(t * 39) * f,
        2.154,
        -2.821,
        90,
        3.907,
        0,
        0.72 * sin(t * 27) * f
      );
      s.aim(0, 0.743 + 1.779 * f, -0.226, 3.608, -16, -7);
  }
}

function landing(s: StoryStage) {
  const { art, t, u } = mark(s),
    f = smooth(u);
  switch (art) {
    case 'z-folded-foot':
      for (const d of sides) {
        s.put('orbitalLiftAnchor', 8.331 * d, 0, -2.781, 0, 0.821);
        s.put('campaign_paint_loading_bay', d * 4.121, 0.224, 0, 0, 1.963);
      }
      s.box(0, 0.107, 0, 13.96, 0.234, 6.81, brass);
      for (const d of sides) s.box(0, 0.431, 3.447 * d, 14, 0.616, 0.189, slate);
      mother(s, -3.35, 0.247, -1.08, -89, 0.79, 0.129, 1, 0.567);
      s.put(key('foot'), 4.28, 0.39, 1.08, 0, 0.86, 0, -6 * f);
      s.aim(0.58 + 0.72 * f, 1.156, 0, 15.673 - 3.473 * f, 11 - 11 * f, 63);
      return;
    case 'z-warm-berth':
      nursery(s, 4);
      for (let i = -1; i < 2; i++) arch(s, 5.16 * i, -0.41, 0.81);
      s.fx('steam', 2.73, 0.13, 0.37, 1.67, 0.53);
      s.aim(0, 1.573, -2.2, 13.726 - 4.166 * f, 19 - 23 * f, 21);
      return;
    case 'z-crowd':
      nursery(s, 2);
      for (let i = -3; i < 4; i++)
        grub(s, i * 0.985, 0, 0, 0, 1, smooth(t, 0.243 * Math.abs(i), 1.339 + 0.26 * Math.abs(i)));
      closeClaw(s, [2.769, 2.918, 3.819], [0.162, 1.047 - 0.426 * f, 0.796], 0.17);
      s.aim(0.077, 0.673, 0.412, 4.851 - 2.374 * f, 41, 12);
      return;
    case 'z-lost-tik':
      nursery(s);
      tik(s, 0, 0, 0, 13, 0.827, { look: 21 * f });
      for (const d of sides) {
        const mist = smooth(t, 2.47, 4.51);
        grub(s, d * (1.07 - 0.642 * mist), 0, 1.431, 4, 1.418, 0.79);
        s.fx('steam', d * 0.24, 0.291, 0.91, 1.412, mist, 0.31 * d, 0.694, 0.114, 0.184 * d);
      }
      s.aim(0, 0.966, 0, 3.953 + 1.771 * f, 4 - 6 * f, 3);
      return;
    case 'z-fish-eye':
      s.night(0.58);
      mother(s, 1.513, 0, -1.402, -44, 1.224, 0.281, smooth(t, 0.33, 2.264));
      s.put('basaltPillows', 1.88, 0, 0, 0, 1.821);
      // Full spherical ball of water with open shimmering meniscus so the silver fish shine visibly inside.
      s.put(key('waterOrb'), -0.82, 3.38, 0, t * 14, 0.94, t * 6);
      s.fx('glow', -0.82, 3.38, 0, 1.48, 0.48);
      s.fx('bubbles', -0.82, 2.86, 0, 1.05, 0.78);
      for (let j = 0; j < 13; j++) {
        const a = t * 1.12 + j * 2.62;
        const radOrbit = 0.38 + 0.26 * (j % 3) * 0.5;
        s.put(
          key('fish'),
          -0.82 + radOrbit * sin(a),
          3.38 + 0.44 * sin(j * 3.411 + t * 0.7),
          radOrbit * cos(a),
          90 + a / rad,
          0.46
        );
      }
      s.aim(0.56 - 0.88 * f, 3.52, 0, 5.42, 8 - 17 * f, 5);
      return;
    case 'z-solo':
      s.night(0.93);
      s.put(home('berths'), -10, 0, -12, 12, 0.761);
      s.put(site('listeningBud'), 3, 0, -3.86, 0, 1.36);
      mother(s, 2.09, 0, 0, -58, 0.864, 0.68 + 0.14 * f + 0.035 * sin(t * 2.1), 1, 0.861);
      // A solitary luminous tune of single-part motes drifting across the starry gap toward the berths.
      for (let k = 0; k < 6; k++) {
        const p = (t * 0.22 + k / 6) % 1;
        const sx = 0.6 - 10.2 * p,
          sy = 4.6 + 1.15 * sin(p * Math.PI) + 0.22 * sin(p * 12 + t * 2),
          sz = -0.8 - 10.6 * p;
        s.fx('glow', sx, sy, sz, 0.36 * (1 - 0.45 * p), 0.72 * sin(p * Math.PI));
        if (k % 2 === 0) s.fx('spores', sx, sy, sz, 0.44, 0.64 * sin(p * Math.PI));
      }
      for (let i = 0; i < 39; i++)
        s.fx('glow', 19 * cos(i * 5.54), 8 + 4 * sin(i * 0.91), -16, 0.102, 0.676 + 0.237 * sin(t + i));
      s.aim(0, 3.198, 0, 15.824 + 2.129 * f, 11, 3);
      return;
    case 'z-wait-next':
      for (const d of sides) s.put('campaign_door_shutter_closed', 2.493 * d, 0, -2.274, 0, 2.604);
      s.put(key('blanket'), 0, 0, -0.241);
      grub(s, 0, 0.144, 0.177, 166, 0.92, 0.47 * f);
      s.put('traceFieldRadio', -1.476, 0, -0.481, 28, 1.524);
      s.aim(-0.21, 0.88, 0, 6.142 - 2.621 * f, 18, 14);
      return;
    case 'z-rattle':
      nursery(s);
      line(s, [-5, 1.88, 0.36], [5, 1.88, 0.36], brass, 0.044);
      for (let i = -11; i <= 11; i++) {
        const angle = -90 - 5.963 * (i % 2 ? 1 : -1) * sin(t * 14) * smooth(t, 0.089, 0.937);
        const r = 0.76;
        const suspended = r * (0.078 * cos(angle * rad) - 0.983 * sin(angle * rad));
        const lateral = r * (0.078 * sin(angle * rad) + 0.983 * cos(angle * rad));
        s.put(key('spoon'), i * 0.338 - lateral, 1.88 - suspended, 0.36, 90, r, angle);
      }
      s.aim(-0.861 + 1.542 * f, 1.24, 0.05, 2.86, -34, 10);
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
  s.put(key('readingTable'), 0, 0, 0);
  const cups = (place: number) => {
    for (const d of sides)
      for (const j of sides) {
        const x = 1.809 * d,
          z = 1.037 * j;
        tin(s, x + d * place * 0.79, 0.128 + 0.117 * sin(place * Math.PI), z - 0.67 * place, 16 * d, 0.526);
      }
  };
  switch (art) {
    case 'z-skin':
    case 'z-mail': {
      const folded = 1 - smooth(t, 1.94, 5.724);
      if (other) {
        // Postman stands atop the reading table clear of the cups and sets the envelope in front of itself before turning aside.
        const settle = smooth(t, 0.35, 2.2);
        const turnAway = smooth(t, 2.3, 6.2);
        s.put(home('mite'), -2.86 - 0.22 * turnAway, 0.053, -0.68 - 0.12 * turnAway, 78 - 34 * turnAway, 0.54);
        s.put(
          key('mail'),
          -2.42 + 0.24 * (1 - settle),
          0.076 + 0.28 * (1 - settle),
          -0.56 + 0.08 * (1 - settle),
          18 * settle,
          0.48,
          26 * (1 - settle)
        );
      }
      s.put(key('table'), -0.938 * folded, 0.108, 0, 0, 1 - 0.66 * folded, 0, 4 * folded);
      if (folded > 0.02) {
        const tuck = smooth(folded, 0.02, 0.28);
        for (let i = 0; i < 8; i++)
          s.put(
            key('fold'),
            -0.938 * folded + (i - 3.5) * 0.212,
            0.102 + tuck * (0.038 + folded * 0.093),
            0,
            0,
            0.91 * tuck,
            0,
            42 * folded * (i % 2 ? 1 : -1)
          );
      }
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
      s.night(0.26);
      s.put(key('casement'), 0, 1.468, -0.69);
      s.fx('glow', 0.22, 1.62, -0.52, 1.65, 0.42);
      s.put('bcFilm_nimBody', 0, 0.601, -0.024, 0, 1.387);
      for (const d of sides) {
        sleeve(s, [0.276 * d, 1.161, -0.008], [0.419 * d, 0.784, 0.129], [0.364 * d, 0.517, 0.411]);
        s.put(d > 0 ? 'bcFilm_skinHandR' : 'bcFilm_skinHand', 0.363 * d, 0.473, 0.495, 0, 1.14, 123);
      }
      s.put(key('elder'), 0, 1.448, 0, other ? 47 - 13 * f : -22 + 27 * f, 1.57, 8 + 7 * f);
      s.put(key('hook'), -0.53, 1.379, -0.54, 0, 0.559);
      s.put(key('enamel'), -0.529, 1.27, -0.428, 0, 0.122, 90);
      s.aim(-0.035, 1.439, 0.023, 1.857 - 0.633 * f, other ? 13 : -7, 6, 36);
      return;
    case 'z-first-spoon':
    case 'z-lesson': {
      s.night(0.32);
      const rise = smooth(t, 1.261, 4.286);
      s.put(key('dish'), 0, 0, 0, 0, 0.561);
      const infant = mother(s, 0.311, 0.123, -0.396, -26, 0.083, 0.693, 1, 0.695);
      tin(s, -0.216, 0.121, 0, 0, 0.578);
      const [hx, hy, hz] = spoon(s, -0.196, 0.221 + rise * 0.092, 0, 129, 0.679, -33 - 17 * rise);
      for (const d of sides) bone(s, 'whiteLeg', infant(d * 0.623, -0.694, 0.24), [hx + d * 0.017, hy, hz]);
      if (other) {
        // Gentle clothed elder arm entering from seated left shoulder off-frame to a resting elbow, clear of the cup and upper-left window.
        const incline = 26 - 14 * rise;
        s.put(key('claspR'), hx, hy, hz, 158, 0.68, incline, -12);
        const wrist: Point = [hx - 0.092, hy - 0.019, hz - 0.03];
        const elbow: Point = [-0.54, 0.36 + 0.08 * rise, -0.44];
        const shoulder: Point = [-2.05, 0.42 + 0.04 * rise, -0.22];
        reachTo(s, key('elderUpper'), [0, 0, 1], shoulder, elbow);
        s.put(key('elderElbow'), ...elbow, 0, 1);
        reachTo(s, key('elderSleeve'), [0, 0, 1], elbow, wrist);
      }
      s.aim(0.08, 0.45, -0.097, 1.94 - 0.48 * f, other ? -16 : 27, other ? 15 : 12);
      return;
    }
    case 'z-tap-name':
    case 'z-cup-note': {
      s.night(0.34);
      const handle = tick(s, 0, 0, 0, 0.88, 2.173);
      const infant = mother(s, 0.33, 0.05, -0.56, -34, 0.15, 0.76, 1, 0.65);
      for (const d of sides)
        bone(s, 'whiteLeg', infant(d * 0.62, -0.54, 0.48), [handle[0] + d * 0.022, handle[1] - 0.02, handle[2]]);
      s.aim(0.04, 0.32 + 0.19 * f, -0.08, 1.92 + 0.68 * f, other ? 6 : -22, 72 - 31 * f);
      return;
    }
    case 'z-hollow':
      tin(s, 0, 0, 0);
      s.put(key('spoon'), -0.416, 0.639, 0, 91, 1.094);
      s.put(site('springCave'), -0.202, -0.568, -5.469, 0, 0.57);
      s.fx('glow', 0, 1.037, -4.553, 1.347, 0.672);
      s.aim(0, 0.463, 0, 2.146 + 1.628 * f, -26 + 28 * f, 14);
      return;
    case 'z-underleaf':
    case 'z-bench-window': {
      // Smooth physical page lift of the solid double-sided upper drawing to reveal the second drawing underneath.
      const p = smooth(t, 0.14, other ? 2.4 : 3.25);
      const a = 1.48 * p;
      const clear = smooth(p, 0.62, 1);
      s.put(key(second), 0, 0.077, 0);
      s.put(key('table'), 0, 0.162 + 1.21 * sin(a) + 0.56 * clear, 1.21 * (cos(a) - 1) - 0.85 * clear, 0, 1, -a / rad);
      closeClaw(
        s,
        [4.28, 1.92 + 0.52 * sin(a) + 0.4 * clear, 0.96],
        [1.64, 0.184 + 2.38 * sin(a) + 0.56 * clear, 2.38 * cos(a) - 1.21 - 0.85 * clear],
        0.28
      );
      s.aim(0, 0.274, 0, 4.52 - 0.64 * f, other ? -12 : 10, 44 + 22 * f);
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
      const sheetY = 0.28 + 1.12 * sin(turn);
      const oz = -2.28,
        or = 1.77 * 0.85;
      // Keep Oracle behind the turning sheet: left claw reaches outboard to the green link,
      // right claw holds the outer right edge of the sheet cleanly without clipping.
      oracle(s, 0, 0, oz, 0, 0.85, {
        nod: 0.216 * f,
        hands: [
          localOf(0, 0, oz, 0, or, [-1.66 - 0.24 * pulse(t, 2, 1.884), 0.74, 0.39]),
          localOf(0, 0, oz, 0, or, [1.53, sheetY, 0.74]),
        ],
      });
      s.put(
        key(turn > Math.PI / 2 ? 'note' : second),
        0,
        sheetY,
        0.74,
        0,
        0.73,
        (turn > Math.PI / 2 ? 180 : 0) - turn / rad
      );
      line(s, [-3.32, 0.116, 0.391], [-1.72, 0.743, 0.389], jade, 0.068);
      s.fx('spores', -1.72, 0.743, 0.389, 0.193, 0.796 + 0.134 * sin(t * 3));

      s.aim(-0.22, 0.943, 0.45, 5.65 - 1.35 * f, other ? 18 : -19, 31 + 12 * f);
      return;
    }
    case 'z-dedicated':
    case 'z-private':
      s.put(key('note'), 0, 0.094, 0);
      closeClaw(s, [3.14, 0.632, 0.481], [1.29 + 0.572 * f, 0.172, 0.861 - 0.227 * f], 0.076);
      s.aim(1.326, 0.132, 0.832, 1.281 - 0.337 * f, other ? 5 : -17, other ? 82 : 42);
      return;
    case 'z-keep':
    case 'z-folds': {
      const fold = smooth(t, 0.36, 2.38),
        lift = smooth(t, 2.15, 4.26);
      // Cap accordion fold angle and stagger leaves slightly so the warm shed-skin packet never collapses into a flickering black sliver.
      const angle = fold * 0.94,
        stride = 0.304 * cos(angle),
        y = 0.133 + 0.54 * lift,
        z = 1.88 - 1.14 * lift;
      for (let i = 0; i < 6; i++) {
        const sign = i % 2 ? -1 : 1;
        s.put(
          key('fold'),
          (i - 2.5) * stride,
          y + 0.152 * sin(angle),
          z + i * 0.008 * fold,
          0,
          1,
          0,
          (sign * angle) / rad
        );
      }
      const edgeX = 2.5 * stride + 0.17;
      const hand = (d: number): Point => [
        (d * edgeX) / 1.453,
        (y + 0.152 * sin(angle) + 0.04) / 1.453,
        (z + 0.31) / 1.453,
      ];
      oracle(s, 0, 0, -0.31, 0, 0.821, { nod: 0.374 - 0.226 * lift, hide: 0.112 * lift, hands: [hand(-1), hand(1)] });
      line(s, [-3.184, 0.171, 1.187], [-1.728, 0.194, 1.651], jade, 0.046);
      for (let i = 0; i < 4; i++) tin(s, 1.41 + i * 0.351, 0.063, 1.692, 8, 0.341);
      s.aim(
        0.061,
        0.471 + 0.468 * lift,
        1.474 - 0.557 * lift,
        other ? 3.25 : 4.18 + 1.18 * f,
        other ? 5 : -22,
        other ? 46 - 20 * f : 18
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
