import { localModelId } from '../../../game/map/campaign/districtPlans.js';
import { mantis, tik } from './chitin.js';
import { tack } from './ironbloom.js';
import type { StoryStage } from './stage.js';

const home = (id: string) => localModelId('glassbone', true, id);
const site = (id: string) => localModelId('glassbone', false, id);
const { sin, cos } = Math;
type Point = readonly [number, number, number];
const cyan: Point = [0.12, 0.97, 1],
  violet: Point = [0.64, 0.36, 1],
  gold: Point = [1, 0.66, 0.19],
  paper: Point = [0.98, 0.89, 0.71],
  scarlet: Point = [1, 0.121, 0.06],
  navy: Point = [0.073, 0.112, 0.161],
  steel: Point = [0.36, 0.46, 0.52],
  jade: Point = [0.06, 0.57, 0.38];
const sides = [-1, 1],
  rad = Math.PI / 180;
function blend(a: number, b: number, t: number) {
  return a + (b - a) * t;
}
function ease(x: number, a = 0, b = 1) {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
function move(a: Point, b: Point, t: number): Point {
  return [blend(a[0], b[0], t), blend(a[1], b[1], t), blend(a[2], b[2], t)];
}
function local(x: number, y: number, z: number, yaw: number, scale = 1) {
  const si = Math.sin(rad * yaw) * scale,
    co = Math.cos(rad * yaw) * scale;
  return (a: number, b: number, c: number): Point => [x + a * co + c * si, y + b * scale, z + c * co - a * si];
}
function model(s: StoryStage, key: string, x: number, y: number, z: number, yaw = 0, scale = 1, pitch = 0, roll = 0) {
  s.put('gbFilm_' + key, x, y, z, yaw, scale, pitch, roll);
}
function span(s: StoryStage, a: Point, b: Point, material: string | Point, width = 0.016, glow = 0.56) {
  const dx = b[0] - a[0],
    dz = b[2] - a[2];
  const horizontal = Math.hypot(dx, dz);
  const rise = b[1] - a[1],
    len = Math.hypot(horizontal, rise);
  if (len < 0.001) return;
  const yaw = Math.atan2(dx, dz) / rad,
    pitch = -Math.atan2(rise, horizontal) / rad;
  if (typeof material === 'string')
    s.put(material.startsWith('bcFilm_') ? material : 'gbFilm_' + material, ...a, yaw, len, pitch);
  else s.box(...move(a, b, 0.5), width, width, len, material, glow, yaw, pitch);
}

type Role = 'prism' | 'runner' | 'asta' | 'saffron' | 'index' | 'teacher' | 'rill' | 'child';
interface Pose {
  // Targets are fingertips in stage coordinates. At yaw 0, left is screen left.
  left?: Point;
  right?: Point;
  walk?: number;
  turn?: number;
  nod?: number;
  scale?: number;
  seated?: number;
  clamped?: boolean;
  calling?: boolean;
  point?: boolean;
  handset?: boolean;
  fan?: number;
  signal?: number;
  bank?: number;
  steady?: boolean;
}
function arm(
  s: StoryStage,
  side: number,
  base: Point,
  target: Point,
  yaw: number,
  k: number,
  material: string,
  point = false,
  hinge?: Point,
  answering = false
) {
  // Use a two-segment linkage. Rest elbows hang below the wrist, then straighten
  // as the hand reaches across the desk. Keep the palm on the prop while nodding.
  const dx = target[0] - base[0],
    dy = target[1] - base[1],
    dz = target[2] - base[2];
  const azimuth = answering ? yaw + 32 : Math.atan2(dx, dz) / rad;
  const tilt = answering
    ? 184
    : point
      ? 0
      : Math.min(hinge ? 7 : 123, (Math.atan2(Math.hypot(dx, dz), -dy) / rad) * 0.81);
  const wrist = local(...target, azimuth, k)(0, 0.18 * Math.cos(tilt * rad), -0.18 * Math.sin(tilt * rad));
  // Project the outward/downward bend onto the plane bisecting the reach.
  const a = wrist[0] - base[0],
    b = wrist[1] - base[1],
    c = wrist[2] - base[2];
  const lengthSq = Math.max(0.0001, a * a + b * b + c * c);
  // Keep the elbow outside the shoulder as the wrist turns inward. A
  // rearward pole would cut through the relay housing or the shoulder mirror.
  const bend = local(0, 0, 0, yaw)(side * 0.94, -0.52, 0.24);
  const dot = (a * bend[0] + b * bend[1] + c * bend[2]) / lengthSq;
  const px = bend[0] - a * dot,
    py = bend[1] - b * dot,
    pz = bend[2] - c * dot;
  const flex =
    Math.sqrt(Math.max(0, 0.326 * 0.326 * k * k - lengthSq * 0.25)) / Math.max(0.001, Math.hypot(px, py, pz));
  const elbow: Point = hinge ?? [
    base[0] + a * 0.5 + px * flex,
    base[1] + b * 0.5 + py * flex,
    base[2] + c * 0.5 + pz * flex,
  ];
  span(s, base, elbow, material);
  span(s, elbow, wrist, material === 'sleeve' ? 'sleeve' : 'piston');
  model(
    s,
    point
      ? 'indexFinger'
      : material === 'sleeve'
        ? 'roseHand'
        : material === 'blueArm'
          ? 'blueHand'
          : material === 'brace'
            ? 'glove'
            : 'hand',
    ...target,
    point ? yaw : azimuth,
    k,
    -tilt
  );
}
const insertLengths: Readonly<Record<string, number>> = {
  signature: 2,
  'touch-glass': 1,
  'card-back': 2,
  'map-sea': 3,
  'shoe-box': 7,
  'dog-move': 4,
  'focus-card': 1,
  'last-sign': 5,
  'z-odd-street': 6,
  'z-eighteen': 6,
  'z-carbon': 3,
};
// A first-person insert still needs a continuous wrist, cuff and sleeve. The
// anchor is outside the moving frame, or on the patient's actual elbow.
function insertHand(
  s: StoryStage,
  material: 'hand' | 'roseHand' | 'lavender',
  tip: Point,
  anchor: Point,
  yaw: number,
  pitch: number,
  k = 1
) {
  const wrist = local(...tip, yaw, k)(0, 0.184 * cos(pitch * rad), 0.184 * sin(pitch * rad));
  // Keep the number of sleeve sections fixed as the grip moves. Only their
  // extension changes, so the cuffs never pop in or disappear mid-shot.
  const segments = insertLengths[s.art] ?? 2;
  for (let j = 0; j < segments; j++)
    span(
      s,
      move(anchor, wrist, j / segments),
      move(anchor, wrist, (j + 1) / segments),
      material === 'roseHand' ? 'sleeve' : material === 'lavender' ? 'piston' : 'leg'
    );
  model(s, material, ...tip, yaw, k, pitch);
}
function person(s: StoryStage, who: Role, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  const k = p.scale ?? 1,
    step = ((p.walk ?? 0) * Math.PI) / (0.58 * k);
  const stride = p.walk === undefined ? 0 : Math.cos(step),
    bob = p.walk === undefined ? 0 : 0.034 * Math.abs(Math.cos(step));
  const sit = p.seated ?? 0;
  const at = local(x, y + (bob - sit * 0.399) * k, z, yaw, k);
  model(s, who, ...at(0, 0, 0), yaw, k);
  const look = yaw + (p.turn ?? 0),
    head = at(0.017 * stride, 1.634, 0.022);
  model(s, who + 'Head', ...head, look, k, (p.nod ?? 0) + 2 * Math.sin(s.time * 2 + x), -stride * 3);
  if (p.clamped || p.calling) {
    const jaw = local(...head, look, k);
    if (p.clamped) model(s, 'clasp', ...jaw(0, -0.073, 0.158), look, k);
    else
      s.box(
        ...jaw(0, -0.089, 0.123),
        0.135 * k,
        (0.016 + 0.056 * Math.abs(Math.sin(s.time * 14))) * k,
        0.021 * k,
        cyan,
        0.85,
        look
      );
  }
  for (const d of sides) {
    const hip = at(d * 0.105, 0.934, 0);
    // Travel in metres keeps the planted foot stationary as the body passes it.
    const cycle = step / Math.PI + (d < 0 ? 1 : 0);
    const phase = cycle - 2 * Math.floor(cycle / 2);
    const rise = p.walk === undefined || phase < 1 ? 0 : -Math.sin(Math.PI * phase) * 0.136;
    const forward = p.walk === undefined ? 0 : 0.58 * (phase < 1 ? 0.5 - phase : ease(phase, 1, 2) - 0.5);
    const foot = local(x, y, z, yaw, k)(d * 0.133, 0.091 + rise, blend(forward, 0.65, sit));
    const knee = at(d * 0.132, blend(0.529 + 0.53 * rise, 0.852, sit), blend(0.112 + forward * 0.5 + rise, 0.396, sit));
    const leg = who === 'prism' && d > 0 ? 'brace' : 'leg';
    span(s, hip, knee, leg);
    span(s, knee, foot, leg);
    model(s, 'shoe', ...foot, yaw, k);
    const restSway = p.walk === undefined && !s.reduced ? 0.014 * Math.sin(s.time * 1.45 + x + d) : 0;
    const hand =
      (d < 0 ? p.left : p.right) ??
      at(0.275 * d + restSway, blend(0.71, 0.84, sit), blend(0.085 - forward * 0.82, 0.334, sit));
    arm(
      s,
      d,
      at(0.283 * d, 1.379, 0.078),
      hand,
      yaw,
      k,
      who === 'teacher' ? 'sleeve' : who === 'saffron' ? 'brace' : 'piston',
      p.point,
      undefined,
      d < 0 && p.handset
    );
  }
}
export function prism(s: StoryStage, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  person(s, 'prism', x, y, z, yaw, p);
}
export function pell(s: StoryStage, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  const k = p.scale ?? 1;
  const turn = p.turn ?? 0,
    bank = p.bank ?? 0;
  const lift = y + (p.steady || s.reduced ? 0 : 0.047 * k * Math.sin(2.41 * s.time));
  const anchor = local(x, lift, z, yaw, k);
  const root = anchor(0, -0.046, -0.202);
  const scale = 0.755 * k;
  // The complete Legend can bank and turn in flight. Keep the link and wrists
  // independent when a hand has to meet another actor or land on a moving key.
  const articulating = !!(p.left || p.right || p.signal !== undefined || s.art === 'private');
  if (!articulating) {
    s.put('legend:glassbone', ...root, yaw + turn * 0.64, scale, (p.nod ?? 0) * 0.38, bank);
    return;
  }
  const theta = bank * rad,
    pose = local(...root, yaw, scale);
  const at = (a: number, h: number, c: number) =>
    pose(a * Math.cos(theta) - h * Math.sin(theta), a * Math.sin(theta) + h * Math.cos(theta), c);
  model(s, 'shell', ...root, yaw, scale, 0, bank);
  model(s, 'visor', ...at(0, 1.57, 0.21), yaw + turn, scale, (p.nod ?? 0) + Math.sin(s.time * 2.31) * 2, bank);
  const lamps = p.signal ?? 5;
  for (let i = 0; i < lamps; i++) model(s, 'relay' + [0, -1, 1, -2, 2][i], ...root, yaw, scale, 0, bank);
  for (const d of sides) {
    for (let i = 0; i < 3; i++) {
      const fold = (1 - (p.fan ?? 1)) * (23 + 19 * i);
      const flap = s.reduced ? 0 : Math.sin(s.time * 2 + i) * 1.4;
      model(s, 'fin' + d + '_' + i, ...at(0.297 * d, 0.692, -0.096 * i), yaw, scale, 0, bank + d * (fold + flap));
    }
    const grasp = d < 0 ? p.left : p.right;
    const hand = grasp ?? at(d * 0.592, 0.533, 0.817);
    // Telescoping rails on either side of the relay carry the elbow past
    // the brass rim. The forearm can then cross in front of it to play a key.
    const height = (hand[1] - root[1]) / scale;
    const reach = (d * ((hand[0] - root[0]) * cos(yaw * rad) - (hand[2] - root[2]) * sin(yaw * rad))) / scale;
    const cross = ease(-reach, -0.233, 0.147);
    const elbow =
      grasp && s.art === 'held-hand'
        ? undefined
        : grasp
          ? at(
              d * (0.606 - 0.177 * cross + 0.244 * ease(reach, 0.716, 1.453)),
              1.056 + 0.43 * Math.max(0, height - 0.685),
              0.979 + 0.051 * cross
            )
          : at(d * 0.923, 1.021, 0.613);
    arm(s, d, at(0.493 * d, 1.241, 0.421), hand, yaw, k, 'blueArm', p.point, elbow);
  }
}

// The same vehicles, fixtures and storefronts have different scales on the
// strategic map. The five lights travel only on the bike carrying the dose.
function bike(s: StoryStage, x: number, y: number, z: number, yaw: number, yellow = false, loaded = false, roll = 0) {
  const id = 'campaign_bike_' + (yellow ? 'yellow' : 'blue') + '_' + (loaded ? 5 : 0);
  s.put(id, x, y + 0.006, z, yaw, 0.614, 0, roll);
}
function desk(s: StoryStage, x = 0, y = 0, z = 0, k = 1) {
  s.put('bcFilm_office', x, y, z, 0, 0.9 * k);
}
function lamp(s: StoryStage, x: number, z: number, intensity = 0.62) {
  s.put('campaign_lamp_service_lit', x, 0, z, 0, 1.766);
  s.fx('glow', x + 0.846, 3.422, z, 0.764, intensity);
}
const courierRoles: readonly Role[] = ['runner', 'rill', 'asta', 'runner', 'saffron'];
function queue(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  turn = 0,
  opts: { vote?: number; nod?: number; count?: number; spacing?: number; offset?: number } = {}
) {
  const count = opts.count ?? 5;
  const spacing = opts.spacing ?? 0.84;
  const half = (count - 1) / 2;
  const off = opts.offset ?? 0;
  for (let i = 0; i < count; i++) {
    const idx = i - half;
    const rx = x + spacing * idx;
    const rz = z + (i % 2 ? 0.14 : -0.12) + 0.05 * sin(i * 1.7 + off);
    const who = courierRoles[(i + off) % courierRoles.length];
    const scale = 0.91 + ((i * 7 + off * 3) % 5) * 0.025;
    const yaw = turn - 3.5 * idx + 2.2 * sin(s.time * 0.781 + i + off);
    const vote = opts.vote !== undefined ? ease(opts.vote, 0.08 + 0.04 * i, 0.44 + 0.04 * i) : undefined;
    const localAt = local(rx, y, rz, yaw, scale);
    const sway = s.reduced ? 0 : 0.012 * sin(s.time * 1.4 + i + off);
    const pose: Pose = {
      scale,
      nod: (opts.nod ?? 4) + 2.5 * sin(s.time * 1.1 + i + off),
      turn: 5 * sin(s.time * 0.65 + i * 1.3 + off),
      left: localAt(-0.24 + sway, 0.61, 0.09),
      right:
        vote !== undefined ? localAt(0.36, 0.78 + 1.24 * vote, 0.24 + 0.14 * vote) : localAt(0.24 - sway, 0.61, 0.09),
    };
    person(s, who, rx, y, rz, yaw, pose);
  }
}
function city(s: StoryStage, indoors = false) {
  if (s.art === 'search-horizon') {
    // The launch towers have stood empty since the evacuation.
    for (const d of sides) {
      s.launch(d * 3.72, 0, -12.8, 1.227, -1, 'empty');
      s.put('ninePier', d * 4.444, 0, -10, 2, 0.482);
    }
  } else {
    model(s, 'ward', 0, 0, 0);
    s.put('campaign_tower_glassbone_tower3', -10, 0, -13, 18, 0.9);
    s.put('campaign_tower_glassbone_block', 11, 0, -12, -25, 1.21);
    if (s.id === 'glassbone-01') s.put(site('saintOrra'), 0, 0, -14, 0, 0.934);
    else if (s.id === 'glassbone-03') s.put(site('bidHall'), 0, 0, -14, 0, 0.89);
    else if (s.id === 'glassbone-04') s.put(site('ghostRailway'), 0, 0, -14);
    else if (s.id === 'glassbone-07') s.put(site('washSiding'), 0, 0, -14);
    else if (s.id === 'glassbone-visit-2') s.put(home('piano'), 0, 0, -14);
    else s.put(home('terraces'), 0, 0, -14, 0, 0.92);
  }
  if (indoors) {
    model(s, 'window', 0, 0, -2.9);
    if (s.art !== 'search-horizon') model(s, 'mailWall', 0, 0, -3.129);
  }
  // Keep rain beyond window sills, and leave the flooded depths to the pool.
  if (s.art !== 'lit-turns')
    s.fx('rain', 0, 0, indoors ? -8.467 : -6.799, indoors ? 5.412 : 7.284, s.reduced ? 0.18 : 0.433, 0.433, 0, 0.14);
}
function lightPath(
  s: StoryStage,
  a: Point,
  b: Point,
  size: number,
  strength: number,
  kind: 'beam' | 'arc' = 'beam',
  seed = 0
) {
  s.fx(kind, ...a, size, strength, b[0] - a[0], b[1] - a[1], b[2] - a[2], seed);
}
function doors(s: StoryStage, z: number, gap: number, green = false, x = 0) {
  for (const d of sides) {
    model(s, green ? 'green' : 'steel', x + d * (0.747 + gap), 0, z);
    model(s, 'glassWall', x + d * 3.61, 1.53, z - 0.219);
  }
  s.box(x, 2.994, z, 3.197, 0.146, 0.191, green ? jade : steel, 0.4);
}
function coins(s: StoryStage, x: number, z: number) {
  for (let j = 0; j < 6; j++)
    model(s, 'coin', x + (j > 3 ? 0.143 : 0), 0.905 + (j % 4) * 0.024, z + (j > 3 ? 0.061 : 0));
}
function prologue(s: StoryStage) {
  const u = ease(s.u),
    t = s.time;
  city(s, s.index >= 2);
  switch (s.art) {
    case '07': {
      s.put(home('westSteps'), 0, 0, -5.134, 0, 1.02);
      prism(s, 0.658, 0.705, -1.244, -43, { seated: 1, left: [0.022, 1.469, -1.048], turn: -21 * u });
      pell(s, -1.16 + 0.56 * u, 0.82, -0.876, 63, {
        right: move([-0.82, 1.24, -0.74], [0.041, 1.463, -1.041], u),
        bank: -7 * u,
        nod: 14,
        fan: 0.72,
      });
      if (u > 0.35) s.fx('flash', 0.03, 1.466, -1.044, 0.085, 0.22 + 0.52 * ease(u, 0.35, 0.92));
      s.aim(-0.2 + 0.2 * u, 1.508, -1.011, 5.44 - 2.41 * u, 23 - 27 * u, 2 + 11 * u);
      break;
    }
    case 'borrowed-limp': {
      const run = ease(t, 10.3, 14.0),
        z = 2.15 - 5.15 * run;
      s.put(home('westSteps'), 0, 0, -5.134, 0, 1.02);
      const y = Math.max(0, 0.14 - z * 0.52);
      const limp = 13 * Math.pow(Math.max(0, sin(t * 3.6)), 2) * (1 - run);
      prism(s, 0.817, 2.288, -4.061, 16, { turn: -19 - 28 * u });
      pell(s, -0.34, y + 0.28 + 0.16 * Math.abs(sin(run * 15)), z, 178, {
        bank: limp,
        turn: -8,
      });
      s.aim(-0.16, 1.26 + y * 0.68, z - 0.85, 4.18 + 0.65 * u, 42 - 24 * u, 13);
      break;
    }
    case 'bill': {
      desk(s);
      coins(s, -0.641, 0.213);
      const give = ease(s.u, 0.071, 0.511);
      pell(s, 0.537, 0.634, -0.889, -28, { left: [0.083, 1.144, -0.228], nod: 12 + 9 * sin(t * 2) });
      // The invoice takes a continuous path over the edge of the table.
      const end = 0.47 + 0.968 * give;
      const height = (q: number) => 1.146 - 0.188 * q + 0.056 * sin(q * 11 + t * 2);
      for (let i = 0; i < 20; i++) {
        const q = (i + 0.5) / 20,
          dx = end / 20,
          dy = height(q - 0.025) - height(q + 0.025);
        s.box(
          0.087 - q * end,
          height(q) + (i % 2) * 0.0014,
          -0.223 + 0.379 * q,
          Math.hypot(dx, dy) + 0.004,
          0.012,
          0.239,
          paper,
          0.153,
          0,
          0,
          Math.atan2(dy, dx) / rad
        );
      }
      s.aim(0.101 - 0.438 * give, 1.316, -0.343, 4.098 - 1.18 * u, 15 - 35 * u, 7 + 12 * u);
      break;
    }
    case 'return-goods': {
      desk(s);
      s.put('core_socket_ring', 0, 0.946, 0, -23, 0.293);
      s.fx('dust', -0.093, 0.923, 0.068, 0.29, 0.32, 0.113);
      // Ground the claim receipt on a brass desk spindle beside the Core rather than a ceiling wire.
      s.box(0.59, 0.916, 0.05, 0.13, 0.022, 0.13, gold);
      span(s, [0.59, 0.922, 0.05], [0.59, 1.19, 0.05], steel, 0.011);
      model(s, 'receipt', 0.59, 1.06 + 0.014 * sin(t * 2), 0.055, 10, 0.52, -16, -4 * sin(t * 2));
      s.aim(0.118, 0.959, 0, 1.646 - 0.28 * u, -32 + 27 * u, 42 + 17 * u);
      break;
    }
    case 'search-horizon': {
      s.water(0, 0.093, -10.5, 31, 14);
      s.fx('mist', -0.621, 0.121, -9.55, 4.83, 0.54, 1.4, 0.14);
      s.fx('steam', -3.628, 0.126, -10.381, 2.213, 0.66, 0.483);
      pell(s, 0.651, 0.9, -1.822, 161, { turn: 31 * u, fan: 0.73 + 0.28 * u });
      s.aim(-0.191, 2.02, -4.491, 7.65 - 1.3 * u, -13 + 23 * u, 5);
      break;
    }
    case 'signature': {
      desk(s);
      model(s, 'receipt', 0, 0.924, 0, -13, 1, -90);
      insertHand(s, 'hand', [0.138, 0.934, 0.052], [0.82, 1.21, -0.24], -62, -64);
      s.fx('flash', -0.075, 0.961, 0.081 - 0.136 * u, 0.053, 0.41 + 0.34 * pulse(u, 0.526, 0.162));
      s.aim(-0.041, 0.949, 0.025, 0.556 - 0.089 * u, -11, 66 + 12 * u);
      break;
    }
  }
}
function bedside(s: StoryStage, z = 0) {
  model(s, 'monitors', 0, 0, z - 1.922);
  const phase = s.time % 1.21;
  s.box(-0.576, 1.396, z - 1.577, 0.031, 0.061 + 0.146 * pulse(phase, 0.627, 0.103), 0.014, cyan, 0.798);
  model(s, 'tile', 0, 0, z);
  model(s, 'bed', 0, 0, z);
  for (const i of [-3, -1, 1, 3]) s.box(i * 0.409, 3.626, z, 0.312, 0.044, 1.527, cyan, 0.751);
  s.put(site('chair'), 1.86, 0, z, -43, 0.7);
}
function hospital(s: StoryStage) {
  if (s.art === 'runner-bed' && s.t < 2.332) {
    // The establishing landmark on this map is the dispensary by the sky lift.
    s.establish(42 - 6 * s.t, 22 - 7 * s.t, 35);
    return;
  }
  const u = ease(s.u);
  city(s, [0, 4, 5].includes(s.index));
  switch (s.art) {
    case 'runner-bed':
      bedside(s);
      s.aim(-0.477, 1.369 - 0.411 * u, 0, 5.661 - 3.383 * u, -28 + 41 * u, 3 + 23 * u);
      break;
    case 'saddle-dose':
      bike(s, 0, 0, 0, 0, true, true);
      s.fx('glow', 0.01, 1.208, -0.588, 0.324, 0.57);
      s.aim(0.041, 1.141, -0.567, 1.872 - 0.831 * u, -52 + 29 * u, 52 + 21 * u);
      break;
    case 'avenue-crack':
      for (const d of sides) {
        s.box(5.92 * d, 0.563, 0, 9, 1.136, 20, steel);
        s.box(3 * d, 1.142, 0, 0.098, 0.021, 20, gold);
        for (let i = -5; i <= 5; i++)
          s.box(1.29 * d, 0.812, i * 1.648, 1 + 0.439 * sin(i * 3 + d), 0.667, 1.588, navy, 0, 13 * i, 21, -9 * d);
      }
      s.water(0, 0.091, 0, 3, 20);
      s.fx('steam', 0.71, 0.563, -2.406, 1.262, 0.34, -0.62);
      bike(s, 2.23, 1.151, 3.049 - 3 * u, 176, true, true);
      s.aim(0, 0.693, 2.066 - 4.352 * u, 11.93 - 1.957 * u, 17 - 11 * u, 74);
      break;
    case 'flash-turn': {
      const x = -5 + 10 * u,
        blink = Math.pow(0.5 + 0.5 * sin(s.t * 9), 3);
      // Full elevated parking viaduct spanning across the alley with parapet rail and support columns.
      s.box(-0.5, 3.069, -1.437, 16.5, 0.38, 3.842, steel);
      s.box(-0.5, 3.55, 0.44, 16.5, 0.62, 0.16, navy);
      s.box(-0.5, 3.88, 0.44, 16.5, 0.06, 0.2, cyan, 0.35);
      for (const px of [-6.4, -1.4, 3.6]) s.box(px, 1.5, -1.442, 0.78, 3, 2, navy);
      pell(s, -1.281, 3.45, 0.223, 28, { nod: 33, turn: 19 * u });
      bike(s, x, 0, 2.617 - 1.183 * u, 100, true, true, 8 * sin(s.u * 6));
      s.water(0, 0.082, 2.141, 17, 4.347);
      s.fx('spray', x - 0.641, 0.083, 2.757 - u, 0.229, 0.6, -0.245);
      const light = local(-1.281, 3.45, 0.223, 28 + 12 * u)(0, 1.039, 0.474);
      lightPath(s, light, [x + 1.211, 0.103, 2.401 - u], 0.026 + 0.092 * blink, 0.18 + 0.78 * blink);
      s.fx('flash', x + 1.211, 0.139, 2.401 - u, 0.34, 0.14 + 0.62 * blink);
      s.aim(x * 0.54, 2.298, 0.993, 9.42 - 1.562 * u, 28 - 45 * u, 16 - 14 * u);
      break;
    }
    case 'touch-glass': {
      bedside(s);
      const close = ease(s.u, 0.245, 0.795);
      const hand = move([0.54, 1.24, 0.87], [0.105, 1.055, 0.635], close);
      prism(s, 0.874, 0, 1.004, -109, { right: hand, nod: 25 });
      insertHand(s, 'lavender', [0.098, 1.045, 0.625], [-0.24, 1.032, 0.442], 51, -87, 0.9);
      if (close > 0.82) s.fx('flash', 0.106, 1.072, 0.65, 0.104, 4.782 * (close - 0.82));
      s.aim(0.14, 1.068, 0.62, 2.34 - 1.54 * u, 31 - 16 * u, 19 + 14 * u);
      break;
    }
    case 'green-memory': {
      const z = -1.491 + 2.781 * u;
      doors(s, 0, 0.38 + 1.32 * ease(s.u, 0.02, 0.56), true);
      pell(s, 0, 0.362, z, 0, {
        fan: 0.22 + 0.28 * ease(s.u, 0.45, 1),
        steady: true,
        left: [-0.24, 1.011, z + 0.695],
        right: [0.24, 1.011, z + 0.695],
      });
      s.put('singularity_core', 0, 0.755, z + 0.764, -11 + 22 * u, 0.38);
      s.fx('glow', 0, 1.117, z + 0.834, 0.241, 0.34);
      s.aim(0, 1.177, z + 0.08, 4.187 - 1.066 * u, 6, 3);
      break;
    }
    case 'green-question': {
      const turn = ease(s.u, 0.438, 0.852);
      prism(s, -0.903, 0, 0, 56 + 112 * turn, { turn: -29 + 28 * turn });
      pell(s, 0.879, 0.324, 0.006, -51 - 122 * turn, { turn: -21 * turn });
      s.aim(0, 1.17, 0, 4.642 - 1.032 * u, -17 + 29 * u, 6);
      break;
    }
    case 'clear-doors': {
      bedside(s, -4.061);
      // Enclose Saint Orra's entrance with glass lobby walls and overhead canopy so Bed 12 sits inside the hospital.
      s.box(0, 3.44, 0, 11.4, 0.34, 0.44, steel);
      s.box(0, 3.24, 0.21, 11.2, 0.05, 0.05, cyan, 0.55);
      for (const d of sides) {
        s.box(1.834 * d, 1.678, 0, 0.154, 3.344, 0.24, steel);
        model(s, 'glassWall', 3.92 * d, 1.62, 0);
      }
      for (let j = 0; j < 4; j++) {
        const a = rad * (j * 90 + 13 + 58 * u),
          x = 1.49 * sin(a),
          z = 1.49 * cos(a);
        s.box(x, 1.567, z, 0.031, 3.116, 0.049, cyan, 0.377);
        for (const y of [0.063, 3.081]) span(s, [0, y, 0], [x, y, z], steel, 0.053);
      }
      s.aim(-0.23, 0.969, -3.73, 10.487 - 5.232 * u, -10 + 11 * u, 6);
      break;
    }
  }
}
function boardinghouse(s: StoryStage) {
  const u = ease(s.u);
  if (s.art === 'detour') {
    city(s);
    s.put(home('westSteps'), 0, 0, -5.31, 0, 1.02);
    lamp(s, -2.4, -0.8, 0.55);
    const z = 0.45 - u * 3.2;
    prism(s, 0.521, Math.max(0, 0.08 - 0.525 * z), z, 179, { walk: -z, turn: 20 * (1 - u) });
    s.aim(0.15, 1.24 + u * 0.78, z - 0.4, 4.85 + 1.2 * u, -24 + 10 * u, 8 + 4 * u);
    return;
  }
  city(s);
  if (s.art === 'letter-hire') {
    const pass = ease(s.u, 0.22, 0.78);
    const envPos = move([-0.24, 0.85, 0.12], [0.12, 0.93, 0.06], pass);
    prism(s, 0.76, 0, 0.019, -62, { left: [envPos[0] + 0.1, envPos[1] + 0.01, envPos[2] - 0.02], nod: 24 });
    for (const d of sides)
      person(s, d > 0 ? 'child' : 'runner', -0.68, 0, 0.36 * d, 64, {
        scale: 0.618,
        right: d > 0 ? [envPos[0] - 0.08, envPos[1] - 0.01, envPos[2] + 0.02] : [-0.36, 0.76, -0.18],
      });
    model(s, 'envelope', envPos[0], envPos[1], envPos[2], 23, 0.86, -24);
    s.aim(-0.08, 0.98, 0.04, 4.15 - 1.55 * u, 21 - 36 * u, 2 + 7 * u);
    return;
  }
  if (s.art === 'fold-ear') {
    desk(s);
    const size = 0.238 + 0.377 * u;
    person(s, 'child', 0, 0.171, -0.663, 0, {
      scale: 0.682,
      nod: 24,
      left: [-0.17 - 0.15 * u, 0.96, -0.04 + 0.035 * sin(u * 9)],
      right: [0.18 + 0.15 * u, 0.96, -0.05 - 0.035 * sin(u * 9)],
    });
    s.box(0, 0.921, 0, 0.678 - 0.298 * u, 0.011, 0.521 - 0.166 * u, paper);
    model(s, 'ear', 0, 0.927, -0.064, 0, size, -90, 17);
    s.box(0.428, 0.926, 0, 0.063, 0.014, 0.566, scarlet);
    s.aim(0, 1.009, -0.042, 1.661 - 0.341 * u, -12, 43 + 22 * u);
    return;
  }
  const drop = s.art === 'drop-ear';
  const topHand: Point = [0.019, 3.054 + 0.098 + 1.12 * 0.678, 0.315];
  for (const floor of [0, 1]) {
    const y = 0.62 + floor * 2.434;
    s.box(0, y, -1.127, 6, 0.188, 2.827, steel);
    model(s, 'window', 0, y, -0.101, 0, 0.566);
    person(s, floor ? 'child' : 'runner', floor ? 0.364 : -0.38, y + 0.098, floor ? -0.14 : -0.341, floor ? -18 : 18, {
      scale: 0.678,
      nod: floor ? 24 : -25,
      left: floor ? topHand : undefined,
      right: floor ? undefined : [0.019, y + 0.88, 0.131],
    });
  }
  if (drop) {
    const y = 3.35 - 1.68 * u;
    model(s, 'ear', 0, y, 0.345, 13, 0.896, 0, 11 * sin(s.t * 3));
    span(s, topHand, [0, y + 0.371, 0.345], scarlet, 0.043);
    s.aim(0, y + 0.18, 0.18, 3.55, -21 + 12 * u, 3);
    return;
  }
  s.aim(0, 2.25, -0.099, 6.45 - 1.05 * u, 14 - 24 * u, 2 + 4 * u);
}

function loading(s: StoryStage, x: number, z: number, full = true) {
  model(s, 'cart', x, 0, z);
  if (full) s.put('campaign_site_memoryRack', x, 0.475, z, 0, 0.47);
}
function pulse(t: number, at: number, width: number) {
  return 1 - ease(Math.abs(t - at), 0, width);
}
function windowTap(s: StoryStage, withBottle: boolean, silent = true) {
  const t = s.t,
    dt = withBottle ? t % 1.48 : t % 0.62;
  const tap = withBottle
    ? pulse(dt, 0.29, 0.186) + pulse(dt, 0.716, 0.137) + pulse(dt, 1.018, 0.169)
    : pulse(dt, 0.271, 0.211);
  const tip: Point = [0.241, 1.009 + 0.031 * sin(t * 2), 0.378 + (withBottle ? 0.136 : 0.192) * tap];
  person(s, 'rill', 0, 0, 0, 12, {
    scale: 0.797,
    clamped: silent,
    calling: !silent,
    turn: -15 + 14 * sin(t * 2),
    right: silent ? tip : [0.19, 0.73 + 0.08 * Math.abs(sin(t * 4.5)), 0.14],
    point: silent,
  });
  model(s, 'window', 0, 0.016, 0.594, 0, 0.65);
  // Symmetric glass doorway stiles and transom framing Rill cleanly from both +X and -X camera angles.
  for (const sx of [-0.82, 1.02]) {
    s.box(sx, 0.95, 0.594, 0.056, 1.84, 0.056, steel);
    s.box(sx - Math.sign(sx) * 0.034, 0.95, 0.598, 0.012, 1.76, 0.008, cyan, 0.38);
  }
  s.box(0.1, 1.84, 0.594, 1.9, 0.052, 0.056, steel);
  if (withBottle) model(s, 'bottle', tip[0] + 0.045, tip[1] - 0.115, tip[2], 0, 0.82);
  if (silent)
    for (let j = 0; j < 4; j++)
      s.fx('flash', 0.231 + 0.061 * j, 1.137 + 0.023 * sin(j), 0.596, 0.024, 0.121 + 0.495 * tap);
}
function pharmacy(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  s.night(0.888);
  city(s);
  switch (s.art) {
    case 'frozen': {
      model(s, 'pharmacy', 0, 0, -2.189);
      desk(s);
      const withdraw = ease(s.u, 0.315, 0.552);
      pell(s, 0.221, 0.635, -0.873, -16, {
        left: [-0.271, 1.167 + 0.212 * withdraw, -0.018 - 0.451 * withdraw],
        nod: 21,
      });
      s.put(site('contactBox'), -0.246, 0.92, 0.014, 0, 0.279);
      s.box(-0.246, 1.164, 0.014, 0.294, 0.018, 0.041, scarlet, 0.64);
      s.fx('glow', -0.246, 1.197, 0.014, 0.178, 0.344 + 0.541 * withdraw);
      s.aim(-0.178, 1.219, -0.271, 2.634 - 1.03 * u, 45 - 21 * u, 27 - 16 * u);
      break;
    }
    case 'night-bikes':
      s.water(0, 0.082, 0, 21, 4.643);
      s.put('latePharmacy', 0.541, 0, -5.651, 0, 3.192);
      s.put('campaign_tower_glassbone_corner', -14, 0, -2, 32, 1.15);
      // Two courier bikes share ONE five-window cold case (carried by the yellow bike).
      for (const d of sides) {
        const x = -8 + 15 * s.u + d * 0.961;
        bike(s, x, 0, d * 1.14, 90, d > 0, d > 0);
        s.fx('trail', x - 2.22, 0.719, d * 1.14, 0.048, 0.65, 1.399, 0.023);
        s.fx('spray', x - 0.731, 0.106, d * 1.14, 0.154, 0.513, -0.394);
      }
      s.aim(-3.8 + 7.6 * s.u, 0.9, -0.2, 5.65, -42 + 18 * u, 9);
      break;
    case '08':
    case 'mirror-return': {
      const second = s.art === 'mirror-return',
        progress = second ? u : ease(s.u, 0, 0.647);
      const x = -2.224 + 3.694 * progress;
      model(s, 'window', 0, 0, -0.271);
      // Clear cyan glass reflection trim along the storefront mullions separates real Pell from her mirror image.
      for (const mx of [-2.65, 0, 2.65]) s.box(mx, 2.28, -0.25, 0.045, 3.4, 0.03, cyan, 0.36);
      model(s, 'pharmacy', 0, 0, -3.746);
      pell(s, x, 0.582, 1.32, 67, { turn: 21 * u, bank: 6 * sin(s.t * 2) });
      pell(s, -x, 0.668, -1.72, -66, { bank: 4 });
      s.fx('hologram', -x, 0.487, -1.3, 1.55, 0.62);
      // Matched yellow + blue bike pair sharing ONE cold case.
      if (second) for (const d of sides) bike(s, 4.481 - 8 * s.u + d * 1.15, 0, 3.348 + d * 0.738, -93, d > 0, d > 0);
      s.aim(
        0.36 * x,
        second ? 1.094 : 1.326,
        second ? 1.441 : 0.1,
        second ? 7.448 : 6.45 - 1.05 * u,
        second ? 19 : -19 + 27 * u,
        second ? 14 : 8
      );
      break;
    }
    case 'watch-window':
      s.put('campaign_site_dispensary', 0, 0, -4, 0, 1.175);
      for (let j = -3; j <= 3; j++) bike(s, j * 1.578, 0, 1 + 0.267 * cos(j * 2), 180 + 7 * j, j % 2 === 0);
      loading(s, 5, 3 - 4 * u, false);
      s.aim(1.852 * u, 0.874, -0.297, 11.74, 18 - 19 * u, 54 - 21 * u);
      break;
    case 'cart-bay':
      doors(s, -1.193, 1.326);
      loading(s, 0, -4.581 + 5.181 * u, false);
      s.aim(0.057, 0.767, -1.782 + 2.38 * u, 5.552 - 1.928 * u, -17, 12);
      break;
    case 'glass-rack': {
      const z = -1.55 + 2.78 * s.u;
      doors(s, -2.116, 1.64);
      s.put('campaign_site_memoryRack', 0, 0.392 + 0.038 * sin(t * 6), z, 0, 0.509);
      for (const d of sides)
        person(s, 'index', 1.416 * d, 0, z - 0.156, -d * 68, {
          walk: z,
          left: [0.813 * d, 1.013 + 0.038 * sin(t * 6), z - 0.307 * d],
          right: [0.813 * d, 1.013 + 0.038 * sin(t * 6), z + 0.307 * d],
        });
      s.aim(0, 1.218, z, 4.77 + u, 12 + 19 * u, 8);
      break;
    }
    case 'jaw-seal':
      model(s, 'pharmacy', 0, 0, -2.578);
      person(s, 'rill', 0, 0, 0, 12, {
        clamped: true,
        scale: 0.81,
        right: move([0.298, 0.708, 0.234], [0.161, 1.249, 0.232], ease(s.u, 0.123, 0.544)),
        turn: 7 * sin(t * 3),
      });
      s.aim(0.039, 1.219, 0.129, 2.294 - 1.497 * u, -23 + 39 * u, 3);
      break;
    case '09':
      windowTap(s, true);
      s.aim(0.154, 1.127, 0.324, 1.861 - 0.425 * u, 41 - 22 * u, 7);
      break;
    case 'hush-money':
    case 'jaw-key': {
      const close = s.art === 'jaw-key',
        z = close ? 0.227 : -0.19 + 0.417 * ease(s.u, 0.221, 0.712);
      desk(s);
      model(s, 'pharmacy', 0, 0, -2.187);
      for (let j = 0; j < 4; j++) model(s, 'money', -0.132, 0.916 + 0.029 * j, z, j * 6);
      model(s, 'jawKey', 0.29, 0.904, 0.179, -25);
      model(s, 'bottle', 0.613, 0.906, -0.106);
      person(s, 'index', 0.061, 0, -0.733, 6, {
        left: [-0.125, 1.019, z - 0.093],
        right: [0.374, 0.989 + 0.042 * sin(t * 3), -0.123 + 0.184 * (close ? u : 0)],
      });
      if (close) s.aim(0.298, 0.962, 0.139, 1.016 - 0.372 * u, -19 + 38 * u, 32 - 16 * u);
      else s.aim(-0.069, 0.961, z, 1.761 - 0.491 * u, 9, 62);
      break;
    }
  }
}
function train(s: StoryStage, x: number, z: number, y = 0) {
  // Let the engine lead the same two armoured freight cars used in a match.
  const direction = s.art === 'two-loads' ? -1 : 1;
  for (const lane of [-1, 0, 1]) s.put('nineRails', lane * 10, y, z);
  s.put('maglev_train', x + direction * 7.162, y + 0.117, z, direction * 90, 1.768);
  for (let j = 0; j < 2; j++) {
    const at = x - direction * j * 6.849;
    s.put('maglev_car', at, y + 0.117, z, direction * 90, 1.768);
    if (s.id !== 'glassbone-04') for (const d of sides) s.put(site('ribCrate'), at + d * 1.52, y + 2.584, z, 0, 0.926);
  }
}
function archive(s: StoryStage) {
  for (let i = -2; i <= 2; i++) s.put('campaign_site_memoryRack', 3.082 * i, 0, -2.513, 0, 0.789);
}
function remembered(s: StoryStage, x: number, z: number, k = 1) {
  for (const d of sides) model(s, 'green', x + d * 0.748 * k, 0, z, 0, k);
  s.put(home('fish'), x + 3.29 * k, 0, z, 0, 0.473 * k);
  s.put(home('dog'), x + 3.147 * k, 0.031 * k, z + 1.1 * k, 0, 0.317 * k);
}
function phone(s: StoryStage, dispatch: boolean) {
  const u = ease(s.u),
    h = dispatch ? 1 : ease(s.u, 0.028, 0.298);
  const receiver: Point = [-0.359, 1.03 + 0.433 * h, 0.309 - 0.173 * h];
  model(s, 'callbox', -0.62, 0, -0.12, 24);
  person(s, dispatch ? 'runner' : 'prism', 0, 0, 0, 13, {
    handset: true,
    left: receiver,
    turn: -13 * h,
    nod: 8 * sin(s.time * 1.21),
  });
  s.put('auFilm_phone', ...receiver, 54, 1.125, 13, -9);
  model(s, 'cord', receiver[0] - 0.034, receiver[1] - 0.218, receiver[2] - 0.027);
  span(s, [receiver[0] - 0.034, receiver[1] - 0.68, receiver[2] - 0.027], [-0.56, 1.16, 0.02], navy, 0.015, 0);
  for (let j = 0; j < 5; j++)
    s.box(
      receiver[0] - 0.08 + j * 0.036,
      receiver[1] - 0.035,
      receiver[2] + 0.07,
      0.016,
      0.02 + Math.abs(sin(s.time * 9 + j)) * 0.058,
      0.012,
      dispatch ? gold : cyan,
      0.74
    );
  s.aim(-0.136, 1.406, 0.062, dispatch ? 2.091 - 0.523 * u : 2.66 - 1.413 * u, -33 + 42 * u, 4);
}
function index(s: StoryStage) {
  const u = ease(s.u);
  city(s, ['kept-ribs', 'licensed'].includes(s.art));
  switch (s.art) {
    case 'index-cart': {
      const z = -2.682 + 3.073 * u;
      loading(s, 0, z);
      person(s, 'index', 1.371, 0, z, 29, { walk: z, turn: -19 * u });
      for (const d of sides) span(s, [0, 2.332, -0.772], [0.831 * d, 3.509, -0.772], cyan, 0.198);
      span(s, [-0.817, 3.477, -0.772], [0.817, 3.477, -0.772], cyan, 0.189);
      s.aim(0.488, 1.663, z, 5.627 - 1.091 * u, 48 - 28 * u, 4);
      break;
    }
    case 'kept-ribs':
      archive(s);
      s.box(-0.057, 0.32, 0, 0.34, 0.64, 0.34, steel);
      s.box(-0.057, 0.65, 0, 0.24, 0.045, 0.24, gold);
      model(s, 'rib', -0.057, 0.675, 0, 57 * u);
      person(s, 'asta', 0.74, 0, 0.022, -53, { left: [0.07, 1.12 + 0.16 * u, 0.04], nod: 15 - 23 * u });
      s.aim(0.232, 1.354, 0.043, 3.417 - 1.784 * u, -41 + 27 * u, 8);
      break;
    case 'empty-ribs':
      train(s, -3.361 + 4 * u, -1.057);
      s.aim(0.673 + 2 * u, 1.624, 0.442, 8.061 - 3.791 * u, -61 + 43 * u, 9);
      break;
    case 'own-voice':
      phone(s, false);
      break;
    case 'licensed':
      desk(s);
      coins(s, 0.36, 0.136);
      prism(s, -0.341, 0, -0.743, 31, { left: [-0.374 + 0.399 * u, 1.164, 0.015] });
      s.put('bcFilm_mic', -0.374 + 0.399 * u, 0.907, 0.085, -22, 0.91);
      s.aim(-0.096, 1.15, 0.045, 2.166 - 0.689 * u, 21 + 28 * u, 12);
      break;
    case 'two-loads':
      train(s, -17 * u, -4.188);
      for (const d of sides) loading(s, d * 1.473, 0);
      s.aim(0.236, 1.133, -0.687, 7.749, -29 + 18 * u, 19);
      break;
    case 'in-rib':
      remembered(s, -2.388, -5.09);
      model(s, 'rib', -0.211, 0.683, 0.192, -29 + 66 * u);
      s.fx('hologram', -0.154, 0.713, 0.216, 1.133, 0.46);
      prism(s, -0.743, 0, -0.173, 48, { right: [-0.216, 0.724, 0.219], nod: 14 - 7 * u });
      s.aim(-0.008, 1.273, 0.033, 2.299 - 0.578 * u, 12 - 22 * u, 3);
      break;
    case 'door-row':
      for (let j = -1; j <= 1; j++) remembered(s, j * 6.533, -1.517);
      s.aim(-1.769 + 5.618 * u, 1.021, -0.461, 6.236 - 2.387 * u, 32 - 11 * u, 12);
      break;
  }
}
function card(s: StoryStage, x: number, y: number, z: number, price: boolean, turn = 0, scale = 1) {
  model(s, 'cardStock', x, y, z, turn, scale);
  if (price) model(s, 'price', ...local(x, y, z, turn, scale)(0, 0, 0.008), turn, scale);
}
function ringline(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'one-witness':
      lamp(s, -3.72, -6.37);
      // Grounded railway track running beside Pell instead of floating mid-air bars.
      for (const lane of [-1, 0, 1]) s.put('nineRails', -1.2 + lane * 6.2, 0.01, -3.1 - lane * 7.8, 38);
      pell(s, 1.32, 1.036, 0.267, -121, { right: [0.694, 2.004 + 0.167 * u, 0.092], turn: 22 * u });
      s.aim(0.292 - 1.289 * u, 1.85, -0.78, 5.659 + 1.207 * u, 21 + 11 * u, 10);
      break;
    case 'freight-scale':
      train(s, -3, -4.337);
      s.box(0, 4.086 - 1.669 * u, -2.526, 13, 3.21, 0.191, steel);
      s.put('campaign_site_weighbridge', 0, 0, 0, 0, 0.688);
      s.aim(0, 0.94, 0.051, 5.65 - 1.15 * u, 24 - 12 * u, 8);
      break;
    case 'under-train':
      train(s, -11 + 12 * u, -1.943, 2.1);
      s.box(0, 1.98, -1.943, 24, 0.16, 2.6, steel);
      for (const d of sides)
        for (let j = 0; j < 6; j++) s.box((2.15 + j * 0.32) * d, 1.039, 1.279, 0.084, 2.071, 0.092, navy);
      bike(s, -0.961 + 1.379 * u, 0, -4.243 + 5.74 * s.u, 12);
      person(s, 'saffron', -1.42, 0, 0.95, 105, {
        right: [-0.92 + 0.181 * sin(s.t * 5), 1.853 + 0.061 * cos(s.t * 5), 1.34],
        turn: 18 * u,
      });
      s.aim(-0.22, 1.24, -0.356, 5.65 - 0.9 * u, 10, 6);
      break;
    case '10': {
      const receive = ease(s.u, 0.107, 0.412),
        give = ease(s.u, 0.463, 0.708);
      tack(s, -0.793, 0, 0, 63, 2.26, 0.334);
      pell(s, 0.644, 0.217, 0.049, -67, { left: [0.023, 0.759, 0.113], nod: 17 });
      model(s, 'receipt', 0.162 - 0.527 * receive, 0.681, 0.159, 0, 0.721, -64);
      s.fx('glow', -0.384, 0.64, 0.206, 0.131, 0.31 + pulse(s.u, 0.459, 0.133) * 0.63);
      model(s, 'receipt', -0.282 + 0.372 * give, 0.786 + 0.092 * give, 0.231, 13, 1, -24);
      model(s, 'gauge', -0.612, 1.453, -0.984);
      s.box(-0.54, 1.539, -0.808, 0.018, 0.279, 0.023, navy, 0, 0, 0, -33);
      s.aim(-0.033, 0.901, 0.114, 3.713 - 1.762 * u, 21 - 34 * u, 9);
      break;
    }
    case 'zero-weight':
      model(s, 'gauge', 0, 1.421, 0);
      s.box(-0.152, 1.426 + 0.009 * sin(s.t * 11) * (1 - u), 0.168, 0.303, 0.022, 0.026, navy);
      s.aim(-0.02, 1.441, 0.159, 1.568 - 0.541 * u, -19 + 12 * u, 4);
      break;
    case 'wheel-card': {
      remembered(s, -1.537, -3.382);
      s.water(-0.731, 0.089, 0.167, 4.9, 1.951, -5);
      s.fx('ripple', -0.637, 0.113, 0.321, 0.167 + 0.121 * u, 0.52);
      bike(s, 0.447, 0, 0, -62);
      const arrive = ease(s.u, 0.287, 0.908);
      model(
        s,
        'cardStock',
        -1.961 + 1.44 * arrive,
        0.135 + 0.174 * sin(arrive * Math.PI),
        0.49,
        arrive * 278,
        0.935,
        -90 + 32 * arrive
      );
      s.aim(-0.59, 0.374, 0.327, 2.484 - 0.911 * u, 14, 13);
      break;
    }
    case 'card-back': {
      const turn = 180 * (1 - ease(s.u, 0.321, 0.707));
      model(s, 'cardStock', 0, 1.272, 0, 0, 1, turn);
      for (const d of sides)
        insertHand(s, 'hand', [d * 0.229, 1.266, 0.009], [d * 0.738, 0.604, 0.38], 143 * d, 127, 0.873);
      s.aim(0, 1.258, 0, 1.212 - 0.519 * u, 8, 7);
      break;
    }
  }
}
function memorial(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  if (s.art === 'steps-check') {
    const houses = ['westSteps', 'recordSteps', 'eastSteps', 'canalSteps'];
    houses.forEach((clue, i) => s.put(home(clue), (i - 1.5) * 5.054, 0, -4.568, 0, 0.733));
    prism(s, 0.142, 0, 0.036, 169, { turn: 56 - 109 * u, right: [-0.396, 1.161, -0.312] });
    model(s, 'receipt', -0.446, 1.237, -0.329, 21, 1, -25);
    s.aim(0.329, 1.399, -1.309, 16.462 - 8.437 * u, -16 + 31 * u, 24 - 17 * u);
    return;
  }
  if (s.art === 'south-lamp') {
    lamp(s, -0.699, 0.12, 0.25 + 1.1 * u);
    model(s, 'stair', 0.48, 0, -2.25);
    s.fx('glow', 0.134, 0.096, 0.122, 0.72 + 1.55 * u, 0.44);
    s.aim(0.05, 1.65, -0.4, 6.2 + 2.4 * u, -16 + 10 * u, 6 + 4 * u);
    return;
  }
  const closing = s.art === 'shut-lid',
    opening = s.art === 'steps-open';
  const angle = (i: number) =>
    -68 * (opening ? ease(s.u, 0.041 * i, 0.363 + 0.041 * i) : closing ? 1 - ease(s.u, 0.192, 0.814) : 1);
  for (let i = 0; i < 12; i++) {
    model(s, 'tread', 0, 0.228 * (i + 1), -0.419 * i, 0, 1, angle(i));
    model(s, 'plaque', 0, 0.228 * (i + 1), -0.419 * i);
  }
  if (opening) {
    s.aim(0, 0.518 + 0.671 * u, -1.337, 5.106 - 1.85 * u, 38 - 14 * u, 24);
    return;
  }
  if (closing) {
    const a = angle(1) * rad;
    pell(s, 0.521, 0.118, 0.568, -133, {
      left: [0.127, 0.474 - 0.339 * sin(a), -0.414 + 0.339 * cos(a)],
      nod: 27,
      fan: 0.673,
    });
    s.aim(0.137, 0.621, -0.131, 2.764 - 1.533 * u, 53, 14 + 11 * u);
    return;
  }
  s.aim(-0.367 + 0.37 * u, 0.399, -0.184, 1.24 - 0.791 * u, -24 + 13 * u, 46 + 19 * u);
}
function blackout(s: StoryStage) {
  const u = ease(s.u);
  city(s, s.index === 0 || s.index >= 4);
  switch (s.art) {
    case 'index-branch':
    case 'gone-voice': {
      const cut = s.art === 'gone-voice',
        reach = cut ? 1 : u;
      if (!cut) {
        desk(s);
        person(s, 'index', 0.348, 0, -0.863, -17, { left: [0.073, 1.024 + 0.546 * reach, -0.146], nod: 11 });
      } else {
        for (let j = -2; j <= 2; j++) bike(s, 2.279 * j, 0, -3.197, j * 11 + 13 * u, j % 2 === 0);
        prism(s, 1.507, 0, -1.566, -34, { turn: 21 * u });
      }
      for (let i = -5; i <= 5; i++) {
        const a: Point = [0.071, 1.031 + 0.544 * reach, -0.145],
          b: Point = [i * 0.189, 0.961, 0.217];
        const dark = cut && u > (i + 5) * 0.069;
        const p = move(a, b, 0.51);
        lightPath(s, a, p, 0.007, 0.784, 'arc', i + 5);
        if (dark) {
          span(s, [p[0] + i * 0.041, p[1] - 0.195, p[2]], b, steel, 0.008, 0);
          s.fx('sparks', ...p, 0.096, pulse(u, (i + 5) * 0.069, 0.064), 0, 0, 0.015, i + 5);
        } else lightPath(s, p, b, 0.009, 0.821, 'arc', i + 5);
      }
      if (cut) s.aim(0.088 + 0.523 * u, 1.202, -0.293, 2.043 + 1.61 * u, -13, 7);
      else s.aim(0.084, 1.248, -0.189, 2.99 - 1.022 * u, 27 - 24 * u, 12);
      break;
    }
    case 'cinema':
      s.put(home('projector'), 0, 0, -5.63, 0, 0.846);
      bike(s, -3.98 + 4.55 * u, 0, 0.681, 84 - 128 * u, true);
      s.aim(-2.67 + 3.217 * u, 1.176, -0.058, 6.72 - 2.61 * u, 21, 9);
      break;
    case 'wait-light':
      lamp(s, -1.327, -0.55);
      prism(s, -0.408, 0, -0.454, 46, { turn: -33 + 53 * u });
      bike(s, 5.309 - 4.437 * u, 0, -5.182 + 4.652 * u, -41, true);
      s.aim(0.671, 1.439, -0.716, 6.91 - 1.749 * u, -23 + 19 * u, 5);
      break;
    case '11': {
      s.night(0.623 - 0.419 * u);
      // Animated dispatch board placed cleanly in front of mailWall; lamps go dark until ONE cyan lamp remains.
      const bx = -0.58,
        by = -0.15,
        bz = -2.35,
        bk = 0.88;
      model(s, 'board', bx, by, bz, 0, bk);
      const remaining = Math.max(1, Math.round(7 * (1 - ease(s.u, 0.04, 0.68))));
      const slots: readonly (readonly [number, number])[] = [
        [-1, 1],
        [-2, 2],
        [2, 2],
        [0, 0],
        [3, 1],
        [-3, 1],
        [1, 0],
      ];
      for (let i = 0; i < remaining; i++) {
        const [col, row] = slots[i];
        const lx = bx + col * 0.54 * bk,
          ly = by + (1.24 + row * 0.7) * bk;
        s.box(lx, ly, bz + 0.21, 0.22, 0.22, 0.04, i === 0 ? cyan : gold, i === 0 ? 1.15 : 0.78);
        if (i === 0) s.fx('glow', lx, ly, bz + 0.27, 0.44, 0.72);
      }
      pell(s, 0.041, 0.361, 0, 11, { signal: Math.max(1, Math.ceil(5 - u * 4.6)), bank: -4, nod: 15 * u });
      s.aim(0.091, 1.079 - 0.183 * u, 0.296, 3.624 - 2.341 * u, -27 + 19 * u, 6);
      break;
    }
    case 'confession':
      s.night(0.224);
      prism(s, 0.887, 0, -0.147, -52, { turn: -25 * u, nod: 8 });
      pell(s, -0.755, 0.321, 0.181, 34, { signal: 1, nod: 18 - 23 * u, fan: 0.562 + 0.25 * u, turn: 31 * u });
      s.aim(-0.132 - 0.37 * u, 1.457, 0.055, 3.969 - 1.812 * u, -18 + 33 * u, 4);
      break;
  }
}
function pool(s: StoryStage) {
  s.put('ninePool', 0, -0.524, 0, 90);
  for (let j = -2; j <= 2; j++) {
    s.put('nineTiles', j * 4, 0, -5.922);
    s.box(j * 4, 4.502, -6.151, 4, 3.42, 0.072, [0.034, 0.178, 0.247], 0.078);
  }
  for (const d of sides) {
    model(s, 'tile', 0, 0, d * 4.277);
    s.put(site('lockers'), d * 5.801, 0, -4.719, -d * 62, 0.67);
  }
  model(s, 'tile', 0, 0.003, 0);
  // During the plunge the lens is below the surface. On the deck the
  // waterline is at the couriers' toes, leaving the dry side of the tile visible.
  if (s.art === 'wet-runners') {
    // Enclose left bathhouse wall behind the pool deck so no bare sky void shows above the curb.
    s.box(-7.2, 2.6, -1.6, 0.22, 5.4, 14, [0.045, 0.135, 0.195], 0.06);
    s.water(0, 0.081, 2.719, 7.986, 5.208);
    s.fx('ripple', -0.219, 0.098, 0.617, 0.482, 0.553);
  } else {
    // The whole bathhouse is under the harbor here, including the deck.
    s.water(0, 5.834, 0, 56, 56);
    s.fx('mist', -0.329, 0.053, -1.381, 2.56, 0.233, 0.174);
    s.fx('bubbles', 1.627, 0.031, -2.612, 3.32, 0.62, 0.15);
  }
}
// Use Nim's hearing costume, with a natural buoyant underwater descent so her
// arms lift gently against water drag and her knees bend and trail organically.
function descent(s: StoryStage, u: number) {
  const t = s.time,
    yaw = -20 + 36 * u,
    lean = 22 - 24 * u,
    sway = s.reduced ? 0 : 6.5 * sin(t * 1.45);
  const hip = 1.2 + 2.72 * (1 - u);
  const at = local(0.014 + (s.reduced ? 0 : 0.06 * sin(t * 1.2)), hip, 0, yaw);
  s.put('bcFilm_nimBody', ...at(0, 0, 0), yaw, 1, lean, sway);
  s.put(
    'bcFilm_nimHead',
    ...at(0, 0.626 * cos(lean * rad), 0.626 * sin(lean * rad)),
    yaw + (s.reduced ? 0 : 10 * sin(s.t * 1.3)),
    1,
    lean - 14 * u,
    -7 * u + sway * 0.6
  );
  for (const d of sides) {
    // Soft trailing alternating leg bend as water buoys Nim during descent.
    const phase = s.reduced ? d * 0.4 : t * 2.15 + (d > 0 ? 0 : 1.7);
    const kick = 0.19 * sin(phase);
    const bend = 0.18 + 0.08 * cos(phase);
    const knee = at(0.155 * d, -0.34 + 0.05 * u, bend + kick * 0.65);
    const toe = at(0.175 * d, -0.68 + 0.08 * u + 0.05 * cos(phase), -0.18 + kick * 1.35);
    span(s, at(0.111 * d, 0, 0), knee, 'bcFilm_humanThigh');
    span(s, knee, toe, 'bcFilm_humanCalf');
    s.put('bcFilm_boot', ...toe, yaw, 1, 44 + kick * 75, d * 6);
    // Water drag lifts elbows and forearms gracefully outward and upward through the plunge.
    const drift = s.reduced ? 0 : sin(t * 1.85 + d * 1.2);
    const lift = ease(u, 0.05, 0.92);
    const shoulder = at(0.201 * d, 0.413 * cos(lean * rad), 0.413 * sin(lean * rad));
    const elbow = at(d * (0.39 + 0.09 * lift), 0.21 + 0.24 * lift + 0.055 * drift, 0.08 - 0.07 * drift);
    const hand = at(
      d * (0.54 + 0.15 * lift),
      0.12 + 0.46 * lift + 0.095 * (s.reduced ? 0 : sin(t * 2.1 + d * 1.4)),
      0.18 - 0.09 * drift
    );
    span(s, shoulder, elbow, 'bcFilm_nimArm');
    span(s, elbow, hand, 'bcFilm_nimForearm');
    s.put(
      d > 0 ? 'bcFilm_skinHandR' : 'bcFilm_skinHand',
      ...hand,
      yaw + d * 18,
      1,
      -18 - 28 * lift,
      d * (28 + 26 * lift)
    );
  }
  // Multi-stream rising bubbles trailing off Nim's shoulders, cap and descent wake.
  const rise = Math.max(0.5, 5.81 - hip - 0.35);
  s.fx('bubbles', 0.18, hip + 0.48, 0.16, rise, 0.94, 0.065);
  s.fx('bubbles', -0.22, hip + 0.24, -0.08, rise * 0.92, 0.72, 0.048, 0, 0, 3);
  s.fx('bubbles', 0.04, hip - 0.15, 0.22, rise * 0.85, 0.58, 0.042, 0, 0, 7);
}
function baths(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  s.night(0.43);
  if (s.art === 'map-sea' || s.art === 'lit-turns') city(s, s.art === 'map-sea');
  if (s.art === 'map-sea') {
    desk(s);
    model(s, 'waterfront', 0, 0.922, 0);
    const start: Point = [-0.662, 0.943, -0.217],
      bend: Point = [-0.011, 0.943, -0.051],
      end: Point = [0.676, 0.943, 0.391];
    const a = ease(s.u, 0.02, 0.46),
      b = ease(s.u, 0.452, 0.877);
    const tip = b > 0 ? move(bend, end, b) : move(start, bend, a);
    span(s, start, move(start, bend, a), navy, 0.027, 0);
    span(s, bend, move(bend, end, b), gold, 0.027);
    s.put('ibFilm_pencil', ...tip, 0, 1.184, -5, -19);
    insertHand(s, 'hand', [tip[0] + 0.046, 1.065, tip[2] - 0.023], [tip[0] + 0.27, 1.594, -1.23], -9, -58);
    s.aim(tip[0] * 0.563, 0.961, 0, 1.762, 11 - 15 * u, 68);
    return;
  }
  if (s.art === 'lit-turns') {
    s.night(0.68);
    s.water(0, 4.217, 0, 52, 48);
    s.fx('mist', -1.814, 0.131, -1.957, 4.2, 0.72, 0.575);
    s.put('campaign_tower_glassbone_corner', 4, 0, -6, -46, 0.662);
    s.put('campaign_tower_glassbone_block', -1.2, 0, -14.5, 8, 1.32);
    for (let j = 0; j < 15; j++) {
      const a = j * 0.124;
      const x = -5 + 5 * cos(a),
        z = 3 - 5 * sin(a);
      s.put(site('tideEye'), x, 0.207, z, 0, 0.121);
      s.fx('flash', x, 0.392, z, 0.096, 0.513 + 0.251 * sin(j - t * 3));
      if (j)
        span(
          s,
          [-5 + 5 * cos(a - 0.124), 0.231, 3 - 5 * sin(a - 0.124)],
          [-5 + 5 * cos(a), 0.231, 3 - 5 * sin(a)],
          steel,
          0.11,
          0
        );
    }
    s.fx('bubbles', -0.495, 0.041, 0.137, 2.118, 0.61);
    s.aim(-0.375 - 2.751 * u, 0.566, 1.233 - 2.337 * u, 4.107, -14 + 43 * u, 16);
    return;
  }
  pool(s);
  switch (s.art) {
    case 'groove':
      for (let i = -9; i < 9; i++)
        span(s, [sin(i * 0.31), 0.039, i * 0.39], [sin((i + 1) * 0.31), 0.039, (i + 1) * 0.39], navy, 0.083, 0);
      doors(s, -3.492, 0);
      s.aim(0.453 - 0.991 * u, 0.019, 1.721 - 3.509 * u, 4.473 - 1.076 * u, -16, 78);
      break;
    case 'certificate':
    case 'city-seal': {
      const macro = s.art === 'city-seal',
        h = 0.326 + 0.029 * sin(s.time * 1.492);
      model(s, 'certificate', 0, h, 0, 0, 1, -90);
      s.fx('bubbles', -0.234, h, 0.137, 0.888, 0.623);
      if (macro) s.aim(0.181, h + 0.023, 0.065, 0.577 - 0.327 * u, -6 + 11 * u, 73);
      else s.aim(-0.13 + 0.17 * u, h, 0, 2.387 - 1.345 * u, 33, 23 + 28 * u);
      break;
    }
    case 'private':
      pell(s, 0.542, 0.441, 0, -51, { fan: 0.223 + 0.943 * u, bank: 8, nod: 12 - 16 * u });
      lightPath(s, [0.217, 1.581, 0.124], [-3.482, 1.329, 1.42], 0.009 + 0.066 * u, u);
      s.fx('bubbles', -0.343, 0.161, 0.237, 1.71, 0.911);
      s.aim(0.19, 1.382, 0.109, 3.923 - 0.761 * u, -21 + 34 * u, 7);
      break;
    case 'wet-runners':
      for (let j = 0; j < 3; j++)
        queue(s, j % 2 ? 0.34 : -0.18, 0, -1.35 - j * 0.92, 6, { count: 4, spacing: 0.92, nod: 15, offset: j * 2 });
      prism(s, 0.219, 0, -0.308, 23, { nod: 17 * u });
      s.aim(-1.202 + 1.932 * u, 1.06, -0.88, 6.2 - 1.38 * u, -48 + 26 * u, 8);
      break;
    case 'nim-under':
      descent(s, u);
      s.fx('ripple', 0, 5.789, 0, 1.953 + 0.981 * u, 0.89);
      s.aim(0.047, 3.98 - 2.756 * u, 0, 3.594, -11, -26 + 12 * u);
      break;
    case 'held-hand': {
      const close = ease(s.u, 0.04, 0.52);
      prism(s, -0.71, 0, 0, 73, { right: [-0.058, 1.105, 0.212], nod: 14 });
      pell(s, 0.76, 0.38, -0.02, -73, { left: [0.24 - 0.252 * close, 1.122, 0.224], nod: 18, fan: 0.68 });
      s.fx('bubbles', -0.035, 1.155, 0.245, 0.85, 0.84);
      // Frame tightly on the clasped hands and both connected forearms rather than Tactician's knees.
      s.aim(-0.03, 1.135, 0.215, 0.72 + 0.34 * u, -10 + 22 * u, 7 + 3 * u);
      break;
    }
  }
}
function recovery(s: StoryStage) {
  const u = ease(s.u);
  city(s, ['directions', 'clean-stack', 'miner-thanks'].includes(s.art));
  switch (s.art) {
    case 'directions':
    case 'forget': {
      const outside = s.art === 'forget',
        y = 1.113 + 0.312 * ease(s.u, 0.184, 0.512);
      if (outside) train(s, -11 + 12 * u, -4);
      else {
        desk(s);
        model(s, 'window', 0, 0, -1.881);
      }
      const x = outside ? 1.143 : 0.086,
        z = outside ? 0 : -0.796;
      person(s, 'asta', x, 0, z, outside ? -52 : 13, { left: [x - 0.252, y, z + 0.389], turn: 19 - 28 * u });
      s.put('ibFilm_key', x - 0.243, y + 0.02, z + 0.399, 24 * sin(s.t * 2), 0.496);
      if (outside) s.aim(0.194, 1.433, -0.916, 4.963 - 1.294 * u, -13, 8);
      else s.aim(-0.071, 1.451, -0.468, 2.719 - 1.437 * u, 16 - 34 * u, 7);
      break;
    }
    case 'vacant':
      for (const d of sides) s.put('campaign_tower_glassbone_block2', 6.13 * d, 0, -5.217, -21 * d);
      s.put(home('postbox'), 1.542, 0, -5, 0, 0.56);
      s.box(0, 0.148, -5, 1.773, 0.294, 0.581, steel);
      prism(s, -1.778, 0, 0.271, 127, { left: [-1.184, 1.272 + 0.181 * u, -0.132], turn: 28 * u });
      s.aim(-0.113, 1.321, -1.962, 7.915 - 2.79 * u, 23 - 28 * u, 7);
      break;
    case 'gone-street':
      for (let i = -2; i <= 2; i++) {
        const vanish = ease(s.u, 0.146 * (i + 2), 0.373 + 0.146 * (i + 2));
        if (vanish < 1) s.put(home('fish'), i * 3.331, 0, -2, 0, 0.482 * (1 - vanish));
        if (vanish > 0) s.fx('hologram', 3.331 * i, vanish * 1.673, -1.89, 2.153, 1 - vanish, 0, 0.65, 0, i + 2);
      }
      s.aim(-1.962 + 4.191 * u, 1.443, -1.181, 11.961, -33 + 25 * u, 28 - 13 * u);
      break;
    case 'clean-stack':
      archive(s);
      person(s, 'index', 0.311, 0, -0.981, -26, { left: [-0.272, 1.137 + 0.484 * u, -0.641], turn: -13 * u });
      model(s, 'rib', -0.422, 0.526 + 0.451 * u, -0.591, 36 - 48 * u);
      s.aim(-0.152, 1.193 + 0.376 * u, -0.751, 3.66 - 0.913 * u, 23, 14);
      break;
    case 'keep-years':
      train(s, 1.141, -3.226);
      queue(s, -1.95, 0, -0.78, 8, { count: 3, spacing: 0.84, vote: s.u, offset: 1 });
      queue(s, 2.15, 0, -0.78, -8, { count: 3, spacing: 0.84, vote: s.u, offset: 3 });
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.904;
        person(s, i === 0 ? 'prism' : i % 2 ? 'runner' : 'asta', x, 0, 0.477, i * 9, {
          right: [x + 0.421, 0.756 + 1.311 * ease(s.u, 0.069 * i + 0.136, 0.493 + i * 0.074), 0.806],
        });
      }
      s.aim(0, 1.231, 0.114, 6.151 - 0.819 * u, -16 + 23 * u, 4);
      break;
    case 'message':
      for (const d of sides) s.put(site('chair'), 0.794 * d, 0, -0.192, d * 4, 0.741);
      model(s, 'spool', 0.067, 0.128, 0, 27, 1, 0, 18 * u);
      s.aim(0.099, 0.203, -0.042, 2.181 - 1.536 * u, 21, 8);
      break;
    case 'miner-thanks':
      desk(s);
      model(s, 'spool', -0.263, 1.022, 0.144, 0, 1, 0, s.t * 119);
      pell(s, 0.391, 0.603, -1.233, -33, { nod: 14 + 17 * u, turn: -14 * u, fan: 0.671 });
      for (let j = -2; j <= 2; j++)
        s.box(
          -0.256 + j * 0.041,
          1.211,
          0.191,
          0.019,
          0.037 + 0.131 * Math.abs(sin(s.time * 15 + j)),
          0.019,
          violet,
          0.662
        );
      s.aim(-0.056, 1.318, -0.133, 2.792 - 0.553 * u, 18 - 21 * u, 8);
      break;
  }
}
// The same striped awning appears in both prints and the two projections.
function photograph(s: StoryStage, x: number, y: number, z: number, k: number) {
  model(s, 'snapshot', x, y, z, 0, k);
}
function outing(s: StoryStage) {
  const u = ease(s.u);
  city(s, true);
  if (s.art === 'shoe-box' || s.art === 'dog-move') {
    desk(s);
    if (s.art === 'shoe-box') {
      model(s, 'shoebox', 0, 0.901, 0);
      for (let j = 0; j < 4; j++) photograph(s, -0.032 + 0.032 * j, 0.93 + j * 0.067, 0, 0.644);
      photograph(s, 0.321 + 0.384 * u, 1.243 - 0.341 * u, 0.07, 0.619);
      insertHand(s, 'roseHand', [0.513 + 0.384 * u, 1.269 - 0.341 * u, 0.09], [3.271, 1.713, -0.666], -67, -65);
      s.aim(0.127 + 0.378 * u, 1.088, 0.021, 1.846 - 0.637 * u, 17, 38 + 22 * u);
      return;
    }
    for (const d of sides) photograph(s, 0.496 * d, 0.908, 0, 0.97);
    const x = -0.471 + 0.977 * ease(s.u, 0.128, 0.789),
      y = 1.036 + 0.181 * sin(u * Math.PI);
    s.put(home('dog'), x, y, 0.196, 0, 0.087, -86);
    insertHand(s, 'roseHand', [x, y + 0.031, 0.141], [x - 0.07, 1.642, -1.372], 0, -38);
    s.aim(x * 0.51, 1.017, 0.156, 1.818 - 0.692 * u, -8 + 13 * u, 69);
    return;
  }
  const fork = s.art === 'fork-walk',
    project = s.art === 'projected',
    walk = s.art === 'dog-paper';
  s.box(0, 2.332, -2.548, 11, 4.658, 0.102, steel);
  s.put('hologramProjectorPad', -2.186, 0, 0.82, 172, 0.562);
  if (s.art === 'last-commute') s.fx('glow', -2.186, 0.38, 0.82, 0.45, 0.25 + 0.55 * u);
  if (project) {
    prism(s, -2.834, 0, 0.892, 68, { right: [-2.216, 0.833 + 0.351 * sin(u * Math.PI), 0.841], nod: 22 });
    model(s, 'receipt', -2.209, 0.888 + 0.346 * sin(u * Math.PI), 0.812, 17, 0.716);
    lightPath(s, [-2.186, 0.366, 0.82], [0.68, 1.871, -2.461], 0.041, 0.518);
  }
  if (walk || project || fork) {
    for (const d of fork ? sides : [0]) {
      const x = d * 2.646 + (project ? 1.907 * (1 - u) : 0);
      s.fx('hologram', x, 0.123, -1.689, 3.246, 0.714, 0, 0, 0, d + 1);
      s.put(home('fish'), x, 0.106, -1.469, 0, 0.427);
      if (d <= 0) s.put(home('dog'), x + 0.376, 0.114, -0.218, 0, 0.281);
    }
  }
  if (!project) {
    const x = walk ? -1.42 + 4.0 * s.u : 0;
    const zWalk = walk ? 0.24 : -0.586;
    person(s, 'asta', x, 0, zWalk, walk ? 90 : 167, {
      walk: walk ? x : undefined,
      turn: fork ? 34 - 77 * u : 7,
      right: [x + 0.378, 1.122, zWalk - 0.12],
    });
    model(s, 'newsprint', x + 0.423, 1.159, zWalk - 0.12, 15, 1, 12, 8);
    if (walk) lamp(s, 2.617, -1.311);
  }
  if (fork) s.aim(0, 1.708, -1.563, 8.719 - 0.798 * u, 14 - 28 * u, 11);
  else if (project) s.aim(-1.228, 1.496, -0.54, 6.263 - 1.341 * u, -31 + 27 * u, 27);
  else if (walk) s.aim(-1.05 + 3.05 * u, 1.15, -0.35, 4.95, -15, 9);
  else s.aim(-0.762, 1.129, -0.438, 6.5 - 2.35 * u, -22 + 8 * u, 13);
}
function freightOffice(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  city(s, s.art !== 'focus-card');
  switch (s.art) {
    case 'tik-locker':
    case '12': {
      const waiting = s.art === '12';
      doors(s, -4.346, 0);
      model(s, 'stair', 0, 0, -1.481, 180);
      for (const d of sides) s.put(site('lockers'), d * (2.57 + (waiting ? 1 : u)), 1.93, 1.829, -d * 82, 0.411);
      if (waiting) {
        const z = 2.811 - 5.181 * u,
          h = 0.21 + Math.max(0, (z + 1.689) * 0.533);
        pell(s, -0.29, h, z, 179, { turn: -99 * pulse(s.u, 0.284, 0.241), fan: 0.44, nod: 7 });
        s.aim(-0.243, h + 0.946, z - 0.213, 4.677, -27 + 24 * u, 29);
      } else {
        tik(s, -0.38, 2.86, 2.94, -138, 0.613, { nod: u * 0.37, reach: 0.829, curl: u, look: 23 * u });
        s.aim(-0.163, 3.12, 2.68, 4.978 - 1.447 * u, -39 + 23 * u, 29);
      }
      break;
    }
    case 'focus-card':
      card(s, 0, 1.193, 0, s.u > 0.489);
      insertHand(s, 'hand', [0.197, 1.111, 0.013], [0.539, 0.526, 0.249], 32, 146, 0.892);
      s.fx('flash', -0.239 + 0.477 * u, 1.193, 0.023, 0.071, 0.422);
      s.aim(0, 1.193, 0, 0.814 - 0.248 * u, 17 - 14 * u, 9);
      break;
    case 'prices':
      model(s, 'steel', 0, 0, -0.2);
      prism(s, -0.603, 0, 0.64, 143, { right: [-0.145, 1.07, 0.174], nod: 17 });
      card(s, -0.055, 1.055, 0.138, true, -16, 0.72);
      s.fx('glow', 0.038, 1.262, -0.052, 0.166, 0.261 + 0.427 * Math.abs(sin(8 * t)));
      s.aim(-0.121, 1.143, 0.112, 1.48 - 0.66 * u, -51 + 14 * u, 6);
      break;
    case 'let-in': {
      desk(s, 0, 0, -2.357);
      const opening = ease(s.u, 0.058, 0.639),
        step = ease(s.u, 0.392, 0.91);
      doors(s, 0, 1.411 * opening);
      // Let go of the inner handle once the leaves are moving, before Pell
      // enters the opening. Her fins follow the relay through the threshold.
      const release = ease(s.u, 0.314, 0.582),
        z = -0.943 + 1.146 * step;
      pell(s, -0.146 + 0.182 * step, 0.389, z, 11 * step, {
        turn: 18 - 39 * u,
        right: [blend(0.169 + 1.411 * opening, 0.526, release), 1.117, blend(-0.191, z + 0.411, release)],
        fan: 0.36 + 0.38 * step,
      });
      s.aim(0.19, 1.375, 0.088, 4.429 - 1.341 * u, -29 + 18 * u, 9);
      break;
    }
    case 'turning':
      desk(s, 0, 0, -0.941);
      s.box(0, 0.026, 0.155, 1.121, 0.047, 0.834, navy);
      // Wire clerk's basket frame suspended beneath the desk above the pool of grease.
      for (let i = -4; i <= 4; i++) s.box(i * 0.094, 0.72, -0.349, 0.016, 0.36, 0.018, steel);
      for (const yBar of [0.54, 0.68, 0.86]) s.box(0, yBar, -0.349, 0.78, 0.018, 0.02, steel);
      for (const d of sides) {
        s.box(d * 0.39, 0.72, -0.5, 0.018, 0.36, 0.32, steel);
        s.box(0, 0.54, -0.349 - 0.14 * (d + 1), 0.78, 0.016, 0.018, steel);
      }
      s.put('singularity_core', 0, -0.008, 0.137, 29 * t, 0.38);
      s.fx('glow', 0, 0.331, 0.194, 0.344, 0.353);
      s.aim(0.061, 0.347, 0.118, 2.044 - 1.212 * u, -39 + 52 * u, 7);
      break;
  }
}
function receiver(s: StoryStage, h: number) {
  s.put('campaign_site_rootArch', 0, 0, -1.649, 0, 1.14);
  for (const d of sides) s.fx('spores', 2.091 * d, 0.176, -1.194, 1.46, 0.52, 0, 0.24, 0, d + 1);
  const y = h / 0.861;
  const close = s.art === 'case-claws' ? ease(s.u, 0.074, 0.774) : 1;
  const width = 0.878 - 0.401 * close;
  mantis(s, 0, 0, -1.143, 0, 0.861, {
    hands: [
      [-width, y, 1.304],
      [width, y, 1.304],
    ],
    nod: 0.173 + 0.183 * close,
  });
  s.put('zFilm_case', 0, h - 0.184, 0);
}
function signalRoad(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'city-signal': {
      const lift = ease(s.u, 0.103, 0.551),
        y = 0.521 + 0.492 * lift;
      s.put('zFilm_case', 0, y, 0);
      desk(s, 0, -0.379);
      prism(s, 0, 0, -0.769, 0, {
        left: [-0.491, y + 0.146, -0.183],
        right: [0.491, y + 0.146, -0.183],
        nod: 24 - 31 * lift,
      });
      for (let j = -3; j <= 3; j++) {
        if (j === 0) continue;
        const h = 2.157 + 0.564 * cos(j * 3),
          a = ease(s.u, 0.164 + Math.abs(j) * 0.085, 0.38 + Math.abs(j) * 0.14);
        s.put('campaign_site_streetEye', j * 2.85, 0, -4.612 - Math.abs(j) * 0.55, 0, h / 3.69);
        if (a > 0 && a < 1) {
          s.fx('ripple', j * 2.85, h, -4.612 - Math.abs(j) * 0.55, 1.45 * a + 0.02, 1 - a);
          s.fx('flash', j * 2.85, h, -4.328 - Math.abs(j) * 0.55, 0.62, 1 - a);
        }
      }
      s.aim(0, 1.18 + 0.82 * u, -0.6 * u, 3.1 + 6.4 * u, -12 + 24 * u, 9 + 14 * u);
      break;
    }
    case 'open-doors': {
      const z = -5.748 + 8.186 * s.u;
      let reach = 0.226;
      for (let j = 0; j < 4; j++) {
        const at = -5 + 2.317 * j;
        doors(s, at, 1.32 * ease(z, at - 1.65, at - 0.55));
        reach += 0.522 * pulse(z, at - 0.623, 0.685);
        s.box(0, 0.023, at, 2.472, 0.033, 0.058, cyan, 0.274);
      }
      pell(s, 0, 0.46, z, 0, { left: [-reach, 1.195, z + 0.36], right: [reach, 1.195, z + 0.36], fan: 0.38 });
      s.aim(0, 1.336, z, 3.611, 174 + 11 * u, 9);
      break;
    }
    case 'case-claws':
    case 'book-transfer': {
      const book = s.art === 'book-transfer',
        h = 0.923 + (book ? 0.681 * u : 0);
      receiver(s, h);
      const release = book ? 0.154 * ease(s.u, 0.189, 0.761) : 0;
      prism(s, -0.749, 0, 0.389, 91, {
        left: [-0.245, 0.838 - release, 0.463],
        right: [-0.471, 0.831 - release, 0.05],
        nod: 13 - 18 * u,
      });
      if (book) {
        pell(s, 1.331, 0.469, 0.186, -39, { left: [0.74, 1.18, 0.54], nod: 16 });
        model(s, 'receipt', 0.69, 1.19, 0.57, -12, 0.98, -70);
        s.aim(0.411, 1.18, 0.218, 4.412 - 1.217 * u, -13, 18);
      } else s.aim(0.016, 0.944, -0.097, 3.334 - 1.517 * u, 19 + 16 * u, 21);
      break;
    }
    case 'last-sign': {
      desk(s);
      pell(s, 0.274, 0.572, -1.276, -15, { nod: 26 - 10 * u });
      s.put('ibFilm_ledger', -0.353, 0.901, 0, 0, 0.776);
      const pen = (q: number): Point => [-0.265 + 0.432 * q, 0.987, 0.048 + 0.068 * sin(q * 9)];
      const progress = ease(s.u, 0.147, 0.794);
      for (let j = 0; j < 17; j++)
        if (progress > j / 17) span(s, pen(j / 17), pen(Math.min(progress, (j + 1) / 17)), navy, 0.012, 0);
      const tip = pen(progress);
      s.put('ibFilm_pencil', ...tip, 0, 1.182, 21, -35);
      insertHand(s, 'hand', [tip[0] + 0.063, 1.069, tip[2] + 0.036], [1.512, 1.137, 1.446], -125, -80);
      s.aim(0.031, 1.12 + 0.22 * u, -0.14, 1.65 + 0.55 * u, -15, 24 - 11 * u);
      break;
    }
  }
}
function chart(s: StoryStage, blank: boolean) {
  desk(s);
  model(s, 'chartBase', 0, 0.921, 0);
  for (let j = -3; j <= 3; j++) {
    s.box(0.304 * j, 0.942, 0, 0.009, 0.005, 1.067, steel);
    s.box(0, 0.942, 0.146 * j, 2.431, 0.005, 0.009, steel);
  }
  if (blank) s.box(0, 0.948, 0, 0.576, 0.011, 0.543, paper, 1.091);
}
function lift(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'z-asta':
      for (const d of sides)
        for (let i = 0; i < 4; i++) s.put('campaign_site_memoryRack', 2.116 * d, 0, -i * 2.064, -d * 90, 0.533);
      s.put(site('saintOrra'), 0, 0, -9.11, 0, 0.484);
      person(s, 'asta', -0.373, 0, -2.212, -9, { turn: 38 - 49 * u, left: [-0.673, 0.981, -1.88] });
      span(s, [-0.671, 0.99, -1.885], [-0.723, 0.02, -1.774], navy, 0.041, 0);
      s.aim(0.041, 1.11, -2.57, 6.94 - 3.738 * u, -4 + 5 * u, 7);
      break;
    case 'z-new-office':
      chart(s, true);
      for (const d of sides)
        person(s, d < 0 ? 'runner' : 'saffron', d * 0.639, 0, -0.922, -d * 36, {
          nod: 14 + 11 * u,
          right: [0.451 * d, 1.156, -0.241],
        });
      s.aim(0.036, 1.153, -0.143, 3.644 - 2.381 * u, 19 - 21 * u, 21 + 34 * u);
      break;
    case 'z-your-square':
      chart(s, true);
      person(s, 'asta', -0.593, 0, -0.921, 47, { right: [-0.136, 1.092, -0.306], turn: 17 * u });
      person(s, 'runner', 0.646, 0, -0.943, -39, { left: [0.551 - 0.406 * u, 1.141, -0.18], nod: 11 });
      span(s, [0.577 - 0.406 * u, 1.165, -0.176], [0.266 - 0.406 * u, 1.086, -0.212], gold, 0.024);
      s.aim(-0.077, 1.302, -0.341, 3.477 - 1.519 * u, 21 - 36 * u, 12);
      break;
    case 'z-fruit-shop': {
      s.put('alleyFruitArcade', 0.341, 0, -2.126, 0, 2.061);
      s.fx('hologram', 0.341, 0.071, -1.288, 3.642, 0.583);
      s.put('hologramProjectorPad', -2.849, 0, 1.738, 133, 0.573);
      const trio: readonly (readonly [Role, number, number])[] = [
        ['asta', 0.95, 0.12],
        ['runner', 1.02, -0.06],
        ['asta', 0.92, 0.22],
      ];
      for (let i = -1; i <= 1; i++) {
        const [who, scale, dz] = trio[i + 1];
        person(s, who, i * 0.92 - 0.5, 0, 0.79 + dz, 147 + i * 14, {
          scale,
          turn: 12 * sin(i * 1.4 + s.t),
          nod: -10 * u + 3 * i,
        });
      }
      s.aim(0.032, 1.666, -0.241, 6.831 - 1.486 * u, 42 - 27 * u, 17);
      break;
    }
    case 'z-price-check':
      phone(s, true);
      break;
    case 'z-odd-street':
    case 'z-eighteen': {
      const correction = s.art === 'z-eighteen';
      chart(s, false);
      const x = correction ? 0.217 - 0.711 * u : -0.754 + 1.283 * u;
      const z = correction ? 0.183 - 0.49 * u : -0.437;
      for (let j = 0; j < 8; j++) {
        const at = -0.784 + j * 0.177;
        if (correction || at < x) s.box(at, 0.953, -0.421, 0.116, 0.014, 0.064, navy);
      }
      if (correction) s.box(x, 0.959, z, 0.148, 0.019, 0.088, violet, 0.461);
      s.put('ibFilm_pencil', x, 0.963, z, 0, 1.214, -11, 24);
      insertHand(s, 'hand', [x - 0.062, 1.081, z - 0.027], [x - 0.765, 2.584, -1.991], 19, -55);
      s.aim(
        x * 0.588,
        0.994,
        z,
        correction ? 1.536 - 0.541 * u : 2.431 - 1.162 * u,
        correction ? -19 : 42,
        correction ? 61 : 14 + 13 * u
      );
      break;
    }
    case 'z-stamp-racks':
    case 'z-stamp-chart': {
      const racks = s.art === 'z-stamp-racks',
        z = -1.721 + 5.6 * ease(s.u, 0, 0.54);
      s.put('zFilm_car', 0, 0, -1.817);
      if (racks) {
        model(s, 'cart', -1.479, 0.045, z + 1.021, 0, 0.716);
        s.put('campaign_site_memoryRack', -1.479, 0.39, z + 1.021, 0, 0.343);
      }
      person(s, racks ? 'asta' : 'runner', racks ? -1.518 : -1.022, 0.058, z, 5, {
        walk: z,
        right: racks ? undefined : [-0.79, 1.08, z + 0.17],
      });
      if (!racks)
        for (let i = -1; i <= 1; i++) span(s, [-0.79, 1.798, z], [-0.813 + i * 0.09, 0.287, z + 0.397], steel, 0.04, 0);
      // Drive the rubber stamp squarely onto the receipt seal (x=0.161) while Pell's other hand steadies the right edge.
      const down = pulse(s.u, 0.771, 0.166),
        y = 1.24 - 0.246 * down;
      pell(s, 0.486, 0.592, -0.714, -16, {
        steady: true,
        nod: 14 + 11 * down,
        left: [0.162, y + 0.145, -0.112],
        right: [0.415, 1.006, -0.115],
      });
      desk(s, 1.034, 0.172, 0, 0.9);
      model(s, 'receipt', 0.257, 0.989, -0.112, 0, 1, -90);
      s.put('ibFilm_stamp', 0.162, y, -0.112, 0, 0.821);
      s.aim(
        -0.357 + 0.6 * u,
        1.223 - 0.18 * u,
        -0.135,
        5.163 - 3.95 * ease(s.u, 0.213, 0.71),
        racks ? -19 : 17,
        13 + 22 * u
      );
      break;
    }
  }
}

// Note and damper times match keyboard() in tools/master-campaign-bells.py.
// White keys use integer offsets from C5. The first miss, Bb5, is a black key.
function lessonClock(s: StoryStage) {
  return s.time - (s.id === 'after-glassbone' ? 43.13 : 44.209);
}
function pressure(t: number, start: number, held: number) {
  return ease(t, start - 0.067, start) * (1 - ease(t, start + held, start + held + 0.104));
}
function practice(s: StoryStage, keysY: number) {
  const t = s.time,
    attempt = lessonClock(s);
  const notes = [
    [0, pressure(t, 16.12, 1.04)],
    [4, pressure(t, 17.53, 1.66)],
    [5.5, pressure(attempt, 0, 0.5)],
    [8, pressure(attempt, 3.08, 0.32)],
    [7, pressure(attempt, 5.27, 1.49)],
  ];
  const chime = t < 22.4,
    linked = t >= 22.4 && t < 26.594;
  model(s, 'keyboard', 0, keysY, 0.593);
  for (const [key, down] of notes) {
    const black = key === 5.5;
    model(
      s,
      black ? 'ebony' : 'ivory',
      (key - 6.5) * 0.064,
      keysY + (black ? 0.09 : 0.051) - down * 0.027,
      0.593 - (black ? 0.054 : 0)
    );
  }
  // Pivot the fingertip onto each next key during the pause, not on its attack.
  const solo = 5.5 + 2.5 * ease(attempt, 1.927, 2.972) - ease(attempt, 3.877, 5.139);
  const note = chime ? 4 * ease(t, 17.218, 17.481) : linked ? 3.297 + 2.861 * sin(t * 6) : solo;
  const black = chime || linked ? 0 : 1 - ease(attempt, 1.857, 2.481);
  const strike = Math.max(...notes.map((entry) => entry[1]));
  const rise = linked ? 0.025 + 0.024 * sin(17 * t) : 0.086 * (1 - strike);
  const off = ease(t, 26.476, 27.674) * (1 - ease(attempt, -1.028, -0.138));
  const finger: Point = [
    (note - 6.5) * 0.064 + 0.0155,
    keysY + 0.077 + 0.034 * black + rise - 0.027 * strike + 0.175 * off,
    0.681 - 0.122 * black - 0.17 * off,
  ];
  const stay = ease(t, 33.546, 34.786) * (1 - ease(t, 38.316, 39.344)),
    switchOff = pulse(t, 39.216, 0.598);
  const stand = ease(t, 33.34, 34.39) * (1 - ease(t, 36.531, 38.007));
  const sleeve: Point = [0.76, 0.83 + 0.23 * stand, 0.16];
  const rightIdle: Point = [0.34, keysY + 0.115 + 0.165 * off, 0.64 - 0.15 * off];
  const risePell = keysY - 0.248;
  const right = move(
    move(rightIdle, [sleeve[0] - 0.04, sleeve[1], sleeve[2] + 0.03], stay),
    [0.141, risePell + 0.588, 0.452],
    switchOff
  );
  pell(s, 0, risePell, 0, 0, {
    steady: true,
    left: finger,
    right,
    point: true,
    nod: 18 - 13 * off - 11 * ease(attempt, 5.253, 6.446),
    turn: 41 * stay,
    fan: 0.45 + 0.18 * ease(attempt, 5.319, 6.066),
    signal: t > 39.28 ? 0 : 5,
  });
  person(s, 'teacher', 1.24, 0, -0.261, -44, { seated: 1 - 0.712 * stand, left: sleeve, nod: 21, turn: 17 * stay });
  s.put(site('streetCase'), 1.24, 0, -0.261, -44, 0.371);
  s.put(site('streetCase'), 1.24, 0.216, -0.261, -44, 0.371);
  // Pell folds two blue supports out of the bottom of the shell to form her lap.
  for (const d of sides) {
    span(s, [0.116 * d, risePell + 0.178, 0.022], [0.223 * d, risePell + 0.116, 0.62], 'blueArm');
    s.box(0.223 * d, risePell + 0.173, 0.616, 0.093, 0.062, 0.159, steel);
  }
  // Recessed link switch mounted flush on the brass relay housing face (z=0.421).
  s.box(0.141, risePell + 0.588, 0.419, 0.072, 0.118, 0.022, steel);
  s.box(0.141, risePell + 0.588, 0.432, 0.032, 0.068, 0.028, navy, 0, 0, 0, t > 39.28 ? -28 : 24);
  if (linked) {
    for (const d of sides) {
      const tip = d < 0 ? finger : right;
      lightPath(s, [d * 0.126, risePell + 0.611, 0.459], tip, 0.011, 0.962, 'arc', d + 1);
      lightPath(s, [d * 1.249, 1.979, -1.493], tip, 0.012, 0.774);
    }
  }
}
function tutor(s: StoryStage, ferry: boolean) {
  model(s, 'gangway', 0, 0, 0);
  const d = s.t * 0.614,
    z = 1.67 - d;
  if (ferry) s.put('zFilm_car', 0, 0, -4.747);
  else s.put(site('saintOrra'), 0, 0, -10.91, 0, 0.676);
  const bob = 0.026 * Math.abs(cos((d * Math.PI) / 0.58));
  person(s, 'teacher', 0, 0.067, z, 180, { walk: d, turn: 21 * sin(s.t) });
  model(s, 'portable', 0, 1.292 + bob, z + 0.276, 0, 1, 90, -7);
  // Dual shoulder harness straps visibly carrying the portable keyboard on her back.
  for (const side of sides) {
    span(s, [side * 0.22, 1.44 + bob, z + 0.24], [side * 0.19, 1.47 + bob, z - 0.06], navy, 0.044, 0);
    span(s, [side * 0.22, 1.04 + bob, z + 0.24], [side * 0.19, 1.47 + bob, z - 0.06], navy, 0.038, 0);
  }
  s.aim(0, 1.251, z, 4.724 - 2.412 * ease(s.u), ferry ? 26 : -17, 12);
}
function fee(s: StoryStage) {
  const u = ease(s.u),
    carbon = s.art === 'z-carbon';
  const amount = ease(s.u, 0.227, 0.834);
  const x = carbon ? 0.44 - 0.44 * amount : 0.62 - 0.42 * amount;
  // Frame both Tactician and Teacher clearly in both branches with matching scaled cards.
  card(s, -0.17, 1.16, 0.09, true, 0, 0.82);
  card(s, x - 0.17, carbon ? 1.19 : 1.38, 0.13, true, 0, 0.82);
  person(s, 'teacher', 0.761, 0, -0.194, -31, { left: [x + 0.025, carbon ? 1.18 : 1.35, 0.14], nod: 17 });
  prism(s, -0.783, 0, -0.108, 33, { right: [-0.33, 1.15, 0.115], nod: 14 });
  if (!carbon) {
    s.aim(0.02, 1.29, 0.02, 3.65 - 2.45 * u, 14 - 12 * u, 7);
  } else {
    s.aim(-0.04 + 0.08 * (1 - amount), 1.2, 0.06, 2.95 - 1.78 * u, -24 + 20 * u, 6);
  }
}
function lesson(s: StoryStage) {
  const u = ease(s.u),
    tryTime = lessonClock(s);
  s.night(0.658);
  city(s, s.index !== 0 && !['z-listeners', 'z-chime'].includes(s.art));
  if (s.art === 'z-ferry-lesson' || s.art === 'z-keys-arrive') {
    tutor(s, s.art === 'z-ferry-lesson');
    return;
  }
  if (s.art === 'z-fee' || s.art === 'z-carbon') {
    fee(s);
    return;
  }
  if (s.art === 'z-out-loud' || s.art === 'z-count-glass') {
    if (tryTime < -0.167) {
      const silent = s.art === 'z-count-glass';
      if (!silent && s.time < 39.737) {
        practice(s, 0.299);
        s.aim(0.179, 0.616, 0.421, 1.066 - 0.216 * u, -28, 7);
        return;
      }
      windowTap(s, false, silent);
      s.aim(0.141, 1.118, 0.224, silent ? 1.687 - 0.461 * u : 2.921 - 0.738 * u, silent ? -47 : 24, 8);
      return;
    }
  }
  for (const d of sides)
    for (let j = 0; j < 2; j++) {
      s.put(site('chair'), d * 1.752, 0, -0.719 - j * 1.397, 0, 0.815);
      for (let i = 0; i < 3; i++)
        s.put(site('streetCase'), d * 1.752, 0.671 + i * 0.283, -0.719 - j * 1.397, i * 7, 0.47);
    }
  const listeners = s.art === 'z-listeners' || s.art === 'z-chime';
  if (listeners) {
    s.box(0, 0.24, -3.597, 8, 0.498, 1, steel);
    model(s, 'window', 0, 0, -2.9, 0, 1.48);
    for (const d of sides) {
      queue(s, 2.42 * d, 0.497, -3.62, -d * 10, { count: 3, spacing: 0.9, nod: 8 * u, offset: d > 0 ? 2 : 0 });
      const rx = 0.52 * d,
        rz = -3.36 + (d > 0 ? 0.06 : -0.06),
        ryaw = -11 * d;
      const at = local(rx, 0.497, rz, ryaw, 1);
      person(s, 'runner', rx, 0.497, rz, ryaw, {
        turn: -19 * d * u,
        nod: 23 * u,
        left: at(-0.24, 0.61, 0.09),
        right: at(0.24, 0.61, 0.09),
      });
    }
  }
  if (listeners && s.time > 19.77) {
    // Cut outside to show the queue recognise the tune after the G damps.
    const recognition = ease(s.time, 19.77, 22.827);
    s.aim(-0.37 + 0.71 * recognition, 1.836, -3.511, 3.658 - 0.479 * recognition, s.art === 'z-chime' ? -19 : 24, 3);
    return;
  }
  const y = 0.299 + 0.281 * (1 - ease(s.time, 11.1, 14.967));
  practice(s, y);
  switch (s.art) {
    case 'z-on-knees':
      s.aim(0.123, 0.922 - 0.276 * u, 0.259, 4.747 - 2.312 * u, -21 + 29 * u, 13 + 11 * u);
      break;
    case 'z-tile':
      s.aim(0, 0.858, 0.267, 5.074 - 2.579 * u, 17, 73 - 44 * u);
      break;
    case 'z-listeners':
    case 'z-chime': {
      const crowd = ease(s.time, 16.1, 19.77);
      s.aim(
        -0.218 + 0.235 * crowd,
        0.458 + 0.161 * crowd,
        0.562 - 0.198 * crowd,
        1.461 + 0.578 * crowd,
        s.art === 'z-chime' ? 19 : -21,
        14 - 9 * crowd
      );
      break;
    }
    case 'z-through-her':
      s.aim(0.029, 0.598, 0.421, 1.706 - 0.703 * u, 29 - 42 * u, 9);
      break;
    case 'z-finish-it':
    case 'z-off-keys': {
      const raised = ease(s.time, 26.446, 28.293);
      s.aim(0.034, 0.49 + 0.396 * raised, 0.461, 1.596 + 0.407 * raised, 26 + 34 * raised, 34 - 29 * raised);
      break;
    }
    case 'z-hold-sleeve':
    case 'z-stay': {
      const switchOff = ease(s.time, 37.941, 39.241);
      const grip = ease(s.time, 33.217, 35.249);
      // Pull camera back ~30% and angle front-right so Pell's forearm stays clear of the lens during the sleeve catch.
      s.aim(
        0.52 - 0.35 * switchOff,
        0.94 - 0.14 * ease(s.time, 36.531, 38.004) - 0.18 * switchOff,
        0.18 + 0.24 * switchOff,
        2.78 - 1.08 * grip - 0.42 * switchOff,
        -14 + 26 * u,
        13 - 4 * switchOff
      );
      break;
    }
    case 'z-try':
    case 'z-right-note':
    case 'z-out-loud':
    case 'z-count-glass': {
      const linger = ease(tryTime, 5.667, 7.723),
        profile = s.id === 'after-glassbone-silent';
      s.aim(
        0.036,
        0.416 + 0.391 * linger,
        0.632 - 0.332 * linger,
        (profile ? 1.48 : 0.78) + 1.45 * linger,
        profile ? 28 - 14 * linger : -16 + 31 * linger,
        profile ? 31 - 15 * linger : 24 - 12 * linger
      );
      break;
    }
  }
}

export function glassbone(s: StoryStage) {
  s.night(0.514);
  switch (s.id) {
    case 'glassbone-prologue':
      prologue(s);
      break;
    case 'glassbone-01':
      hospital(s);
      break;
    case 'glassbone-visit-1':
      boardinghouse(s);
      break;
    case 'glassbone-02':
      pharmacy(s);
      break;
    case 'glassbone-03':
      index(s);
      break;
    case 'glassbone-04':
      ringline(s);
      break;
    case 'glassbone-visit-2':
      memorial(s);
      break;
    case 'glassbone-05':
      blackout(s);
      break;
    case 'glassbone-06':
      baths(s);
      break;
    case 'glassbone-07':
      recovery(s);
      break;
    case 'glassbone-visit-3':
      outing(s);
      break;
    case 'glassbone-08':
      freightOffice(s);
      break;
    case 'glassbone-09':
      signalRoad(s);
      break;
    case 'landing-glassbone':
    case 'lift-glassbone-0':
    case 'lift-glassbone-1':
      lift(s);
      break;
    case 'after-glassbone':
    case 'after-glassbone-silent':
      lesson(s);
      break;
  }
}
