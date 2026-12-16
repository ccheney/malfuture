import { localModelId } from '../../../game/map/campaign/districtPlans.js';
import { mantis } from './chitin.js';
import { tack } from './ironbloom.js';
import type { StoryStage } from './stage.js';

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
  if (typeof material === 'string') model(s, material, ...a, yaw, len, pitch);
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
  point = false
) {
  // Use a two-segment linkage. Rest elbows hang below the wrist, then straighten
  // as the hand reaches across the desk. Keep the palm on the prop while nodding.
  const dx = target[0] - base[0],
    dy = target[1] - base[1],
    dz = target[2] - base[2];
  const azimuth = Math.atan2(dx, dz) / rad;
  const tilt = point ? 0 : Math.min(123, (Math.atan2(Math.hypot(dx, dz), -dy) / rad) * 0.81);
  const wrist = local(...target, azimuth, k)(0, 0.18 * Math.cos(tilt * rad), -0.18 * Math.sin(tilt * rad));
  // Project the outward/downward bend onto the plane bisecting the reach.
  const a = wrist[0] - base[0],
    b = wrist[1] - base[1],
    c = wrist[2] - base[2];
  const lengthSq = Math.max(0.0001, a * a + b * b + c * c);
  const bend = local(0, 0, 0, yaw)(side * 0.41, -0.81, -0.48);
  const dot = (a * bend[0] + b * bend[1] + c * bend[2]) / lengthSq;
  const px = bend[0] - a * dot,
    py = bend[1] - b * dot,
    pz = bend[2] - c * dot;
  const flex =
    Math.sqrt(Math.max(0, 0.326 * 0.326 * k * k - lengthSq * 0.25)) / Math.max(0.001, Math.hypot(px, py, pz));
  const elbow: Point = [base[0] + a * 0.5 + px * flex, base[1] + b * 0.5 + py * flex, base[2] + c * 0.5 + pz * flex];
  span(s, base, elbow, material);
  span(s, elbow, wrist, material === 'sleeve' ? 'sleeve' : 'piston');
  model(
    s,
    point ? 'indexFinger' : material === 'sleeve' ? 'roseHand' : material === 'blueArm' ? 'blueHand' : 'hand',
    ...target,
    point ? yaw : azimuth,
    k,
    -tilt
  );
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
    const leg = who === 'prism' && d < 0 ? 'brace' : 'leg';
    span(s, hip, knee, leg);
    span(s, knee, foot, leg);
    model(s, 'shoe', ...foot, yaw, k);
    const hand =
      (d < 0 ? p.left : p.right) ?? at(0.31 * d, blend(0.689, 0.837, sit), blend(0.088 - forward * 0.82, 0.334, sit));
    arm(s, d, at(0.222 * d, 1.381, 0.018), hand, yaw, k, who === 'teacher' ? 'sleeve' : 'piston', p.point);
  }
}
export function prism(s: StoryStage, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  person(s, 'prism', x, y, z, yaw, p);
}
export function pell(s: StoryStage, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  const k = p.scale ?? 1,
    bank = p.bank ?? 0,
    b = bank * rad;
  const place = local(x, y + (p.steady ? 0 : 0.047 * k * Math.sin(2.41 * s.time)), z, yaw, k);
  const at = (a: number, h: number, c: number) =>
    place(a * Math.cos(b) - h * Math.sin(b), a * Math.sin(b) + h * Math.cos(b), c);
  model(s, 'pell', ...at(0, 0, 0), yaw, k, 0, bank);
  model(s, 'pearl', ...at(0, 1.265, 0.04), yaw + (p.turn ?? 0), k, (p.nod ?? 0) + Math.sin(s.time * 2.31) * 2, bank);
  const lamps = p.signal ?? 5;
  for (let j = 0; j < lamps; j++)
    s.box(
      ...at((j - 2) * 0.095, 0.539, 0.432),
      0.054 * k,
      0.104 * k,
      0.012 * k,
      lamps === 1 ? gold : cyan,
      0.97,
      yaw,
      0,
      bank
    );
  for (const d of sides) {
    for (let i = 0; i < 3; i++) {
      const angle = (p.fan ?? 1) * (17 + 20 * i) + Math.sin(s.time * 2 + i) * 2;
      model(
        s,
        'fin',
        ...at(d * (0.217 + i * 0.046), 0.741 - 0.052 * i, -0.171 - 0.119 * i),
        yaw,
        k * (1 - i * 0.051),
        -19 - i * 5,
        bank - d * angle
      );
    }
    const hand = (d < 0 ? p.left : p.right) ?? at(d * 0.273, 0.396, 0.383);
    arm(s, d, at(0.296 * d, 0.938, 0.146), hand, yaw, k, 'blueArm', p.point);
  }
}

const home = (id: string) => localModelId('glassbone', true, id);
const site = (id: string) => localModelId('glassbone', false, id);
const { sin, cos } = Math;
function city(s: StoryStage, indoors = false) {
  if (s.art === 'search-horizon') {
    // The launch towers have stood empty since the evacuation.
    for (const d of sides) {
      s.put('nineGantry', d * 3.72, 0, -12.8, d > 0 ? 182 : 4, 0.553);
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
  if (!s.reduced)
    for (const offset of [0, 2.8]) {
      const drop = (s.time * 3.73 + offset) % 5.6;
      model(s, 'rain', 0, -drop, indoors ? -3 : -0.6);
      model(s, 'rain', 0, 5.6 - drop, indoors ? -3 : -0.6);
    }
}
function doors(s: StoryStage, z: number, gap: number, green = false, x = 0) {
  for (const d of sides) {
    model(s, green ? 'green' : 'steel', x + d * (0.747 + gap), 0, z);
    s.box(x + d * 3.61, 1.53, z - 0.162, 4.17, 3.12, 0.17, navy);
  }
  s.box(x, 2.994, z, 3.197, 0.146, 0.191, green ? jade : steel, 0.4);
}
function coins(s: StoryStage, x: number, z: number) {
  for (let j = 0; j < 6; j++)
    model(s, 'coin', x + (j > 3 ? 0.143 : 0), 0.905 + (j % 4) * 0.024, z + (j > 3 ? 0.061 : 0));
}
function ring(s: StoryStage, x: number, y: number, z: number, r: number, c: Point, width = 0.015) {
  const p = (j: number): Point => [x + sin((j * Math.PI) / 10) * r, y, z + cos((j * Math.PI) / 10) * r];
  for (let j = 0; j < 20; j++) span(s, p(j), p(j + 1), c, width);
}
function prologue(s: StoryStage) {
  const u = ease(s.u),
    t = s.time;
  city(s, s.index >= 2);
  switch (s.art) {
    case '07': {
      model(s, 'stair', 0, 0, 0);
      prism(s, 0.658, 0.705, -1.244, -43, { seated: 1, left: [0.022, 1.469, -1.048], turn: -21 * u });
      pell(s, -1.661 + 0.884 * u, 0.765, -0.876, 63, {
        right: move([-1.18, 1.154, -0.725], [0.041, 1.463, -1.041], u),
        bank: -8 * u,
        nod: 14,
      });
      s.aim(-0.25 + 0.23 * u, 1.508, -1.011, 5.44 - 2.41 * u, 23 - 27 * u, 2 + 11 * u);
      break;
    }
    case 'borrowed-limp': {
      const run = ease(t, 10.3, 14.2),
        z = 2.34 - 6.81 * run;
      model(s, 'stair', 0, 0, 0);
      const y = Math.max(0, 0.18 - z * 0.533);
      prism(s, 0.817, 2.288, -4.061, 16, { turn: -19 - 28 * u });
      pell(s, -0.714, y + 0.27 + 0.11 * Math.abs(sin(run * 18)), z, 178, {
        bank: 11 * sin(t * 3) * (1 - run),
        turn: -8,
      });
      s.aim(-0.233, 1.291 + y * 0.698, z - 0.741, 4.227 + 1.083 * u, 52 - 30 * u, 11);
      break;
    }
    case 'bill': {
      model(s, 'desk', 0, 0, 0);
      coins(s, -0.641, 0.213);
      const give = ease(s.u, 0.071, 0.511);
      pell(s, 0.537, 0.461, -0.877, -28, { left: [0.083, 1.144, -0.228], nod: 12 + 9 * sin(t * 2) });
      // The invoice takes a continuous path over the edge of the table.
      const end = 0.47 + 0.968 * give;
      const height = (q: number) => 1.146 - 0.188 * q + 0.056 * sin(q * 11 + t * 2);
      for (let i = 0; i < 20; i++) {
        const q = (i + 0.5) / 20,
          dx = end / 20,
          dy = height(q - 0.025) - height(q + 0.025);
        s.box(
          0.087 - q * end,
          height(q),
          -0.223 + 0.379 * q,
          Math.hypot(dx, dy) + 0.009,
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
      model(s, 'desk', 0, 0, 0);
      ring(s, 0, 0.908, 0, 0.36, steel, 0.039);
      model(s, 'dust', 0, 0.908, 0);
      const tag: Point = [0.524 + 0.061 * sin(t * 2), 1.196, 0];
      span(s, [0.546, 1.95, -0.03], tag, steel, 0.006);
      model(s, 'receipt', ...tag, 6, 0.438, 0, -7 * sin(t * 2));
      s.aim(0.118, 0.959, 0, 1.646 - 0.28 * u, -32 + 27 * u, 42 + 17 * u);
      break;
    }
    case 'search-horizon': {
      s.box(0, 0.016, -7.42, 18, 0.021, 6.87, [0.06, 0.24, 0.31]);
      for (let i = -3; i <= 3; i++)
        s.box(i * 2, 0.036, -7.5, 0.13, 0.018, 3.43 + sin(i + t), i % 2 ? violet : cyan, 0.222);
      pell(s, 0.651, 0.548, -1.822, 161, { turn: 31 * u, fan: 0.73 + 0.28 * u });
      s.aim(-0.191, 2.144, -4.491, 7.813 - 1.338 * u, -13 + 23 * u, 6);
      break;
    }
    case 'signature': {
      model(s, 'desk', 0, 0, 0);
      model(s, 'receipt', 0, 0.924, 0, -13, 1, -90);
      model(s, 'hand', 0.186, 0.96, -0.054, 67, 1, -31);
      s.box(-0.075, 0.961, 0.081 - 0.136 * u, 0.163, 0.004, 0.007, violet, 1, -21);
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
      model(s, 'bike', 0, 0, 0);
      s.box(0.331, 0.976, -0.531, 0.232, 0.068, 0.657, navy);
      s.box(0.331, 1.021, -0.531, 0.052, 0.048, 0.305, cyan, 0.867);
      s.box(0.331, 1.024, -0.357, 0.069, 0.071, 0.063, steel);
      s.box(0.479, 1.184, -0.531, 0.042, 0.427, 0.68, navy, 0, 0, 0, -6 - 24 * u);
      s.aim(0.316, 1.024, -0.527, 1.563 - 0.674 * u, -62 + 18 * u, 55 + 19 * u);
      break;
    case 'avenue-crack':
      for (const d of sides) {
        s.box(5.92 * d, 0.563, 0, 9, 1.136, 20, steel);
        s.box(3 * d, 1.142, 0, 0.098, 0.021, 20, gold);
        for (let i = -5; i <= 5; i++)
          s.box(1.29 * d, 0.812, i * 1.648, 1 + 0.439 * sin(i * 3 + d), 0.667, 1.588, navy, 0, 13 * i, 21, -9 * d);
      }
      s.box(0, 0.021, 0, 3, 0.036, 20, navy);
      model(s, 'bike', 2.23, 1.151, 3.049 - 3 * u, 176);
      s.aim(0, 0.693, 2.066 - 4.352 * u, 11.93 - 1.957 * u, 17 - 11 * u, 74);
      break;
    case 'flash-turn': {
      const x = -5 + 10 * u,
        blink = 0.5 + 0.5 * sin(s.t * 8);
      s.box(-3, 3.069, -1.437, 6.141, 0.369, 3.842, steel);
      s.box(-4.5, 1.5, -1.442, 0.77, 3, 2, navy);
      pell(s, -1.281, 3.433, 0.223, 28, { nod: 33, turn: 19 * u });
      model(s, 'bike', x, 0, 2.617 - 1.183 * u, 100, 1, 0, 8 * sin(s.u * 6));
      span(s, [-1.006, 4.529, 0.597], [x + 1.21, 0.08, 2.401 - u], violet, 0.044 + 0.057 * blink, 0.54 + 0.7 * blink);
      s.aim(x * 0.54, 2.298, 0.993, 9.42 - 1.562 * u, 28 - 45 * u, 16 - 14 * u);
      break;
    }
    case 'touch-glass': {
      bedside(s);
      const close = ease(s.u, 0.245, 0.795);
      const hand = move([0.549, 1.208, 0.885], [0.101, 0.966, 0.639], close);
      prism(s, 0.874, 0, 1.004, -109, { right: hand, nod: 25 });
      model(s, 'lavender', 0.092, 0.969, 0.632, 51, 0.9, -87);
      if (close > 0.82) s.box(0.106, 0.991, 0.66, 0.071, 0.024, 0.026, jade, 1.391 * (close - 0.82) * 5);
      s.aim(0.18, 1.019, 0.663, 2.348 - 1.59 * u, 31 - 16 * u, 17 + 16 * u);
      break;
    }
    case 'green-memory': {
      const z = -1.491 + 2.781 * u;
      doors(s, 0, 0.156 + 0.942 * u, true);
      pell(s, 0, 0.362, z, 0, {
        fan: 0.37,
        steady: true,
        left: [-0.221, 1.011, z + 0.563],
        right: [0.221, 1.011, z + 0.563],
      });
      s.put('zFilm_bell', 0, 1.116, z + 0.56, -11 + 22 * u, 1, 90, 7 * u);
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
      for (const d of sides) s.box(1.834 * d, 1.678, 0, 0.154, 3.344, 0.24, steel);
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
  if (s.art === 'detour' && s.u < 0.49) {
    city(s);
    model(s, 'stair', 0, 0, -0.193);
    const z = 0.263 - s.u * 3.81;
    prism(s, 0.521, Math.max(0, 0.08 - 0.535 * z), z, 179, { walk: -z, turn: 24 * (1 - u) });
    s.aim(0, 1.249 + u * 0.671, z, 4.897, -26, 7);
    return;
  }
  if (s.art === 'detour') {
    s.establish(46 + 17 * u, -27 + 21 * u, 31);
    return;
  }
  city(s);
  if (s.art === 'letter-hire') {
    prism(s, 0.817, 0, 0.019, -62, { left: [0.182, 0.906, 0.029], nod: 24 });
    for (const d of sides)
      person(s, d > 0 ? 'child' : 'runner', -0.714, 0, 0.389 * d, 64, {
        scale: 0.618,
        right: [-0.271, 0.801, 0.102 * d],
      });
    model(s, 'envelope', -0.194 + 0.202 * u, 0.824 + 0.057 * u, 0.119, 23, 1.49, -28);
    s.aim(-0.126, 0.997, 0.023, 4.717 - 1.881 * u, 21 - 36 * u, 1 + 7 * u);
    return;
  }
  if (s.art === 'fold-ear') {
    model(s, 'desk', 0, 0, 0);
    const size = 0.238 + 0.377 * u;
    person(s, 'child', 0, 0.171, -0.753, 0, {
      scale: 0.682,
      nod: 24,
      left: [-0.277 + 0.136 * u, 0.972, -0.03],
      right: [0.29 - 0.111 * u, 0.971, -0.055],
    });
    s.box(0, 0.921, 0, 0.678 - 0.298 * u, 0.011, 0.521 - 0.166 * u, paper);
    model(s, 'ear', 0, 0.927, -0.064, 0, size, -90, 17);
    s.box(0.428, 0.926, 0, 0.063, 0.014, 0.566, scarlet);
    s.aim(0, 1.009, -0.042, 1.661 - 0.341 * u, -12, 43 + 22 * u);
    return;
  }
  const drop = s.art === 'drop-ear';
  for (const floor of [0, 1]) {
    const y = 0.62 + floor * 2.434;
    s.box(0, y, -1.127, 6, 0.188, 2.827, steel);
    model(s, 'window', 0, y, -0.101, 0, 0.566);
    person(s, floor ? 'child' : 'runner', floor ? 0.47 : -0.38, y + 0.098, -0.418, 0, {
      scale: 0.678,
      nod: floor ? 24 : -25,
      right: [0.019, y + 1.166, 0.167],
    });
  }
  if (drop) {
    const y = 3.591 - 1.926 * u;
    model(s, 'ear', 0, y, 0.332, 13, 0.896, 0, 11 * sin(s.t * 3));
    span(s, [0.022, 4.198, 0.171], [0, y + 0.371, 0.331], scarlet, 0.043);
    s.aim(0, y, 0.18, 3.495, -21 + 12 * u, 2);
    return;
  }
  s.aim(0, 2.91, -0.099, 6.729 - 1.121 * u, 14 - 26 * u, -14 + 7 * u);
}

function loading(s: StoryStage, x: number, z: number, full = true) {
  model(s, 'cart', x, 0, z);
  if (full) model(s, 'rack', x, 0.482, z);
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
    right: silent ? tip : [0.19, 0.73, -0.191],
    point: silent,
  });
  model(s, 'window', 0, 0.016, 0.594, 0, 0.65);
  if (withBottle) model(s, 'bottle', tip[0], tip[1] - 0.129, tip[2]);
  if (silent)
    for (let j = 0; j < 4; j++)
      s.box(0.231 + 0.061 * j, 1.137 + 0.023 * sin(j), 0.596, 0.027, 0.025, 0.008, cyan, 0.158 + 0.623 * tap);
}
function pharmacy(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  s.night(0.888);
  city(s);
  switch (s.art) {
    case 'frozen': {
      model(s, 'pharmacy', 0, 0, -2.189);
      model(s, 'desk', 0, 0, 0);
      const withdraw = ease(s.u, 0.315, 0.552);
      pell(s, 0.221, 0.273, -0.816, -16, {
        left: [-0.271, 1.004 + 0.381 * withdraw, -0.018 - 0.451 * withdraw],
        nod: 21,
      });
      s.box(-0.246, 0.971, 0.014, 0.442, 0.126, 0.318, navy);
      s.box(-0.246, 1.047, 0.014, 0.294, 0.018, 0.041, scarlet, 0.4 + withdraw);
      s.aim(-0.178, 1.219, -0.271, 2.634 - 1.03 * u, 45 - 21 * u, 27 - 16 * u);
      break;
    }
    case 'night-bikes':
      model(s, 'pharmacy', 0.541, 0, -6.294);
      for (const d of sides) {
        const x = -8 + 15 * s.u + d * 0.961;
        model(s, d < 0 ? 'bike' : 'taxi', x, 0, d * 1.14, 90);
        span(s, [x - 0.809, 0.742, d * 1.14], [x - 2.22, 0.719, d * 1.14], violet, 0.035);
      }
      s.aim(-4 + 8 * s.u, 0.876, 0, 6.237, -53 + 22 * u, 7);
      break;
    case '08':
    case 'mirror-return': {
      const second = s.art === 'mirror-return',
        progress = second ? u : ease(s.u, 0, 0.647);
      const x = -2.651 + 4.347 * progress;
      model(s, 'window', 0, 0, -0.271);
      model(s, 'pharmacy', 0, 0, -3.746);
      pell(s, x, 0.42, 0.929, 88, { turn: 65 * u, fan: 0.67 });
      pell(s, -x, 0.446, -1.248, -86, { fan: 0.67, signal: 1 });
      if (second) for (const d of sides) model(s, 'taxi', 4.481 - 8 * s.u + d, 0, 2.312 + d * 0.395, -93);
      s.aim(0.36 * x, 1.326, 0, second ? 6.371 : 6.291 - 1.096 * u, second ? 26 : -19 + 27 * u, 8);
      break;
    }
    case 'watch-window':
      model(s, 'pharmacy', 0, 0, -4);
      for (let j = -3; j <= 3; j++)
        model(s, j % 2 ? 'bike' : 'taxi', j * 1.134, 0, 1 + 0.267 * cos(j * 2), 180 + 7 * j);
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
      doors(s, -1.841, 1.58);
      model(s, 'rack', 0, 0.489 + 0.038 * sin(t * 6), z);
      for (const d of sides)
        person(s, 'index', 1.238 * d, 0, z, -d * 22, {
          walk: z,
          left: [0.928 * d, 1.093, z + 0.192],
          right: [0.928 * d, 1.101, z - 0.169],
        });
      s.aim(0, 1.218, z, 4.77 + u, 12 + 19 * u, 8);
      break;
    }
    case 'jaw-seal':
      model(s, 'pharmacy', 0, 0, -2.578);
      person(s, 'rill', 0, 0, 0, 12, {
        clamped: true,
        scale: 0.81,
        right: move([0.298, 0.708, 0.234], [0.121, 1.249, 0.181], ease(s.u, 0.123, 0.544)),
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
      model(s, 'desk', 0, 0, 0);
      model(s, 'pharmacy', 0, 0, -2.187);
      for (let j = 0; j < 4; j++)
        s.box(-0.132, 0.926 + 0.026 * j, z, 0.371, 0.024, 0.201, j % 2 ? paper : jade, 0, j * 6);
      model(s, 'jawKey', 0.29, 0.904, 0.179, -25);
      model(s, 'bottle', 0.613, 0.906, -0.106);
      person(s, 'index', 0.061, 0, -0.733, 6, {
        left: [-0.125, 0.989, z - 0.123],
        right: [0.374, 0.989 + 0.042 * sin(t * 3), -0.123 + 0.184 * (close ? u : 0)],
      });
      if (close) s.aim(0.298, 0.962, 0.139, 1.016 - 0.372 * u, -19 + 38 * u, 32 - 16 * u);
      else s.aim(-0.069, 0.961, z, 1.761 - 0.491 * u, 9, 62);
      break;
    }
  }
}
function train(s: StoryStage, x: number, z: number, y = 0) {
  for (const d of sides) s.box(0, y + 0.062, z + d * 0.965, 36, 0.131, 0.143, steel);
  for (const j of [-1, 0, 1]) model(s, 'carriage', x + 8.13 * j, y, z);
}
function archive(s: StoryStage) {
  for (let i = -2; i <= 2; i++) for (const j of [-1, 1]) model(s, 'rack', 1.953 * i, 1.486 + j * 0.736, -2.513);
}
function remembered(s: StoryStage, x: number, z: number, k = 1) {
  for (const d of sides) model(s, 'green', x + d * 0.748 * k, 0, z, 0, k);
  model(s, 'fish', x + 3.29 * k, 0, z, 0, k);
  model(s, 'dog', x + 3.147 * k, 0.03 * k, z + 1.315 * k, 0, k);
}
function phone(s: StoryStage, dispatch: boolean) {
  const u = ease(s.u),
    h = dispatch ? 1 : ease(s.u, 0.028, 0.298);
  const receiver: Point = [-0.263, 1.03 + 0.433 * h, 0.291 - 0.261 * h];
  person(s, dispatch ? 'runner' : 'prism', 0, 0, 0, 13, { left: receiver, turn: -13 * h, nod: 8 * sin(s.time * 1.21) });
  model(s, 'handset', ...receiver, 54, 1, 13, -9);
  for (let j = 0; j < 9; j++)
    s.box(-0.299 + 0.024 * sin(j * 3), receiver[1] - 0.258 - j * 0.049, 0.13, 0.052, 0.023, 0.035, steel);
  for (let j = 0; j < 5; j++)
    s.box(
      -0.347 + j * 0.041,
      receiver[1] - 0.202,
      0.24,
      0.018,
      0.022 + Math.abs(sin(s.time * 9 + j)) * 0.062,
      0.012,
      dispatch ? gold : cyan,
      0.74
    );
  s.aim(-0.136, 1.406, 0.062, dispatch ? 2.091 - 0.523 * u : 2.66 - 1.413 * u, -33 + 42 * u, 4);
}
function index(s: StoryStage) {
  const u = ease(s.u);
  city(s);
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
      model(s, 'rib', -0.057, 0.653 + 0.049 * sin(s.t * 1.84), 0, 57 * u);
      person(s, 'asta', 0.796, 0, 0.022, -53, { left: [0.207, 1.056 + 0.231 * u, 0.047], nod: 15 - 23 * u });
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
      model(s, 'desk', 0, 0, 0);
      coins(s, 0.36, 0.136);
      prism(s, -0.341, 0, -0.743, 31, { right: [-0.374 + 0.399 * u, 1.164, 0.015] });
      model(s, 'microphone', -0.374 + 0.399 * u, 0.915, 0.085, -22);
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
      model(s, 'hand', -0.216, 0.761, 0.252, 28, 1.12, -143);
      s.aim(-0.008, 1.273, 0.033, 2.299 - 0.578 * u, 12 - 22 * u, 3);
      break;
    case 'door-row':
      for (let j = -1; j <= 1; j++) remembered(s, j * 6.533, -1.517);
      s.aim(-1.769 + 5.618 * u, 1.021, -0.461, 6.236 - 2.387 * u, 32 - 11 * u, 12);
      break;
  }
}
function card(s: StoryStage, x: number, y: number, z: number, price: boolean, turn = 0) {
  s.box(x, y, z, 0.478, 0.251, 0.011, paper, 0.086, turn);
  if (price) model(s, 'price', ...local(x, y, z, turn)(0, 0, 0.008), turn);
}
function ringline(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'one-witness':
      model(s, 'lamp', -3.72, 0, -6.37);
      for (const d of sides) span(s, [1.541 + d * 0.702, 1, 0.031], [-3.38 + d * 0.702, 1, -6.23], steel, 0.123);
      pell(s, 1.32, 1.036, 0.267, -121, { left: [0.694, 2.004 + 0.167 * u, 0.092], turn: 22 * u });
      s.aim(0.292 - 1.289 * u, 2.057, -0.78, 5.659 + 1.207 * u, 21 + 11 * u, 9);
      break;
    case 'freight-scale':
      train(s, -3, -4.337);
      s.box(0, 4.086 - 1.669 * u, -2.526, 13, 3.21, 0.191, steel);
      s.box(0, 0.098, 0, 2.747, 0.152, 2.164, gold, 0.103);
      ring(s, 0, 0.189, 0, 0.751, navy, 0.068);
      s.aim(0, 0.651, 0.051, 5.181 - 1.214 * u, 26 - 12 * u, 8);
      break;
    case 'under-train':
      train(s, -11 + 12 * u, -1.943, 2.552);
      for (const d of sides)
        for (let j = 0; j < 6; j++) s.box((1.861 + j * 0.319) * d, 1.039, 1.279, 0.084, 2.071, 0.092, navy);
      model(s, 'bike', -0.961 + 1.379 * u, 0, -4.243 + 5.74 * s.u, 12);
      model(s, 'glove', -1.122 + 0.23 * sin(s.t * 5), 1.61, 1.371, 5, 1.97, 176, 16 * sin(s.t * 5));
      s.aim(-0.276, 1.096, -0.356, 5.518 - 0.908 * u, 12, 7);
      break;
    case '10': {
      const receive = ease(s.u, 0.107, 0.412),
        give = ease(s.u, 0.463, 0.708);
      tack(s, -0.793, 0, 0, 63, 2.26, 0.334);
      pell(s, 0.644, 0.217, 0.049, -67, { left: [0.023, 0.759, 0.113], nod: 17 });
      model(s, 'receipt', 0.162 - 0.527 * receive, 0.681, 0.159, 0, 0.721, -64);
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
      model(s, 'bike', 0.447, 0, 0, -62);
      const arrive = ease(s.u, 0.287, 0.908);
      s.box(
        -1.961 + 1.669 * arrive,
        0.063 + 0.174 * sin(arrive * Math.PI),
        0.469,
        0.448,
        0.019,
        0.234,
        paper,
        0.079,
        arrive * 278,
        32 * arrive
      );
      s.aim(-0.59, 0.374, 0.327, 2.484 - 0.911 * u, 14, 13);
      break;
    }
    case 'card-back': {
      const turn = 180 * (1 - ease(s.u, 0.321, 0.707));
      card(s, 0, 1.272, 0, false, turn);
      for (const d of sides)
        model(s, 'hand', d * 0.227 * cos(turn * rad), 1.199, -d * 0.227 * sin(turn * rad), turn, 0.873, 163, d * 28);
      s.aim(0, 1.258, 0, 1.212 - 0.519 * u, 8, 7);
      break;
    }
  }
}
function memorial(s: StoryStage) {
  const u = ease(s.u);
  if (s.art === 'south-lamp' && s.t > 2.54) {
    s.establish(48 + 13 * u, 31 - 9 * u, 24);
    return;
  }
  city(s);
  if (s.art === 'steps-check') {
    for (let j = -1.5; j < 2; j++) model(s, 'stair', j * 3.771, 0, -0.926);
    prism(s, 0.142, 0, 0.036, 169, { turn: 56 - 109 * u, right: [-0.396, 1.161, -0.312] });
    model(s, 'receipt', -0.446, 1.237, -0.329, 21, 1, -25);
    s.aim(0.329, 1.399, -1.309, 11.127 - 5.216 * u, -21 + 27 * u, 24 - 17 * u);
    return;
  }
  if (s.art === 'south-lamp') {
    model(s, 'lamp', -0.699, 0, 0.12);
    model(s, 'stair', 0.267, 0, -1.31);
    ring(s, -0.698, 0.034, 0.122, 1.404 * u + 0.026, gold, 0.027);
    s.aim(0.015, 1.576, 0, 7.154 - 1.663 * u, -14, 6);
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
    pell(s, 0.554, 0.118, 0.724, -133, {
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
        model(s, 'desk', 0, 0, 0);
        person(s, 'index', 0.348, 0, -0.863, -17, { left: [0.073, 1.024 + 0.546 * reach, -0.146], nod: 11 });
      } else {
        for (let j = -2; j <= 2; j++) model(s, 'bike', 2.279 * j, 0, -3.197, j * 11 + 13 * u, 0.824);
        prism(s, 1.507, 0, -1.566, -34, { turn: 21 * u });
      }
      for (let i = -5; i <= 5; i++) {
        const a: Point = [0.071, 1.031 + 0.544 * reach, -0.145],
          b: Point = [i * 0.189, 0.961, 0.217];
        const dark = cut && u > (i + 5) * 0.069;
        const p = move(a, b, 0.51);
        span(s, a, p, cyan, 0.008);
        span(s, dark ? [p[0] + i * 0.041, p[1] - 0.195, p[2]] : p, b, dark ? steel : violet, 0.011, dark ? 0 : 0.79);
      }
      if (cut) s.aim(0.088 + 0.523 * u, 1.202, -0.293, 2.043 + 1.61 * u, -13, 7);
      else s.aim(0.084, 1.248, -0.189, 2.99 - 1.022 * u, 27 - 24 * u, 12);
      break;
    }
    case 'cinema':
      s.put(home('projector'), 0, 0, -5.63, 0, 0.846);
      model(s, 'taxi', -3.98 + 4.55 * u, 0, 0.681, 84 - 128 * u);
      s.aim(-2.67 + 3.217 * u, 1.176, -0.058, 6.72 - 2.61 * u, 21, 9);
      break;
    case 'wait-light':
      model(s, 'lamp', -0.912, 0, -0.55);
      prism(s, -0.408, 0, -0.454, 46, { turn: -33 + 53 * u });
      model(s, 'taxi', 5.309 - 4.437 * u, 0, -5.182 + 4.652 * u, -41);
      s.aim(0.671, 1.439, -0.716, 6.91 - 1.749 * u, -23 + 19 * u, 5);
      break;
    case '11':
      s.night(0.623 - 0.419 * u);
      s.put(site('switchboard'), -0.627, 0, -5.831, 0, 0.636);
      pell(s, 0.041, 0.361, 0, 11, { signal: Math.max(1, Math.ceil(5 - u * 5)), bank: -4, nod: 15 * u });
      s.aim(0.091, 1.079 - 0.183 * u, 0.296, 3.624 - 2.341 * u, -27 + 19 * u, 6);
      break;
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
  for (let j = -4; j <= 4; j++) {
    const x = j * 0.781 + 0.188 * sin(j + s.time);
    s.box(x, 0.032, 0.562 * sin(j * 0.972 + s.time), 0.049, 0.013, 2.207 + 0.56 * sin(s.time + j), cyan, 0.139, j * 17);
  }
}
function bubbles(s: StoryStage, x: number, y: number, z: number) {
  if (s.reduced) return;
  for (let j = 0; j < 13; j++) {
    const rise = (j * 0.257 + s.time * 0.218) % 1.73,
      w = 0.013 + (j % 3) * 0.009;
    s.box(x + 0.079 * sin(j + rise * 6), y + rise, z + sin(j * 3) * 0.073, w, w, w, cyan, 0.488, 17 * j, 21 * j);
  }
}
// Use Nim's hearing costume, with a floating pose that lets her feet trail.
// The reflected tile stripes pass overhead before her cap clears the surface.
function descent(s: StoryStage, u: number) {
  const t = s.time,
    yaw = -23 + 41 * u,
    lean = 16 - 9 * u;
  const hip = 1.129 + 2.804 * (1 - u);
  const at = local(0.014, hip, 0, yaw);
  s.put('bcFilm_nimBody', 0.014, hip, 0, yaw, 1, lean);
  s.put(
    'bcFilm_nimHead',
    ...at(0, 0.626 * cos(lean * rad), 0.626 * sin(lean * rad)),
    yaw + 8 * sin(s.t),
    1,
    lean - 11 * u,
    -6 * u
  );
  for (const d of sides) {
    const kick = 0.114 * d * sin(t * 2.871);
    const knee = at(0.142 * d, -0.366, 0.083 + kick);
    const toe = at(0.161 * d, -0.751, -0.115 + kick * 1.411);
    span(s, at(0.111 * d, 0, 0), knee, navy, 0.143, 0);
    span(s, knee, toe, steel, 0.091, 0);
    s.put('bcFilm_boot', ...toe, yaw, 1, 29 + kick * 66);
    const elbow = at(d * 0.363, 0.144, 0.033 - kick);
    const hand = at(d * (0.477 + 0.11 * u), -0.131 + 0.098 * u, 0.102 - kick);
    span(s, at(0.201 * d, 0.413, 0.101), elbow, navy, 0.119, 0);
    span(s, elbow, hand, navy, 0.094, 0);
    s.put('bcFilm_skinHand', ...hand, yaw, 1, 4, d * 17);
  }
  bubbles(s, 0.167, hip + 0.522, 0.173);
}
function baths(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  s.night(0.43);
  if (s.art === 'map-sea' || s.art === 'lit-turns') city(s, s.art === 'map-sea');
  if (s.art === 'map-sea') {
    model(s, 'desk', 0, 0, 0);
    s.box(-0.399, 0.922, 0, 0.983, 0.019, 0.966, paper);
    s.box(0.489, 0.922, 0, 0.783, 0.019, 0.966, steel);
    for (let i = -3; i <= 3; i++) s.box(-0.379, 0.935, 0.129 * i, 0.762, 0.006, 0.007, navy);
    const start: Point = [-0.662, 0.943, -0.217],
      bend: Point = [-0.011, 0.943, -0.051],
      end: Point = [0.676, 0.943, 0.391];
    const a = ease(s.u, 0.02, 0.46),
      b = ease(s.u, 0.452, 0.877);
    const tip = b > 0 ? move(bend, end, b) : move(start, bend, a);
    span(s, start, move(start, bend, a), navy, 0.027, 0);
    span(s, bend, move(bend, end, b), gold, 0.027);
    span(s, tip, [tip[0] + 0.113, 1.26, tip[2] - 0.023], navy, 0.025, 0);
    model(s, 'hand', tip[0] + 0.061, 1.119, tip[2], 0, 1, -44);
    s.aim(tip[0] * 0.563, 0.961, 0, 1.762, 11 - 15 * u, 68);
    return;
  }
  if (s.art === 'lit-turns') {
    s.box(0, 0.132, 0, 27, 0.067, 22, [0.061, 0.192, 0.235]);
    for (const j of [-5, -3, -1, 1, 3, 5])
      s.box(j * 1.063, 0.176, -0.44, 0.052, 0.011, 5.62 + 0.75 * sin(t + j), cyan, 0.263, 24 * sin(t * 0.71 + j));
    s.put('campaign_tower_glassbone_corner', 4, 0, -6, -46, 0.662);
    for (let j = 0; j < 15; j++) {
      const a = j * 0.124;
      s.box(-5 + 5 * cos(a), 0.344, 3 - 5 * sin(a), 0.149, 0.146, 0.165, violet, 0.588 + 0.217 * sin(j - t * 4));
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
    bubbles(s, -0.495, 0.041, 0.137);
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
      bubbles(s, -0.234, h, 0.137);
      if (macro) s.aim(0.181, h + 0.023, 0.065, 0.577 - 0.327 * u, -6 + 11 * u, 73);
      else s.aim(-0.13 + 0.17 * u, h, 0, 2.387 - 1.345 * u, 33, 23 + 28 * u);
      break;
    }
    case 'private':
      pell(s, 0.542, 0.441, 0, -51, { fan: 0.223 + 0.943 * u, bank: 8, nod: 12 - 16 * u });
      span(s, [0.294, 1.697, 0.221], [-3.482, 1.329, 1.42], violet, 0.009 + 0.066 * u, u * 1.21);
      bubbles(s, -0.343, 0.161, 0.237);
      s.aim(0.19, 1.382, 0.109, 3.923 - 0.761 * u, -21 + 34 * u, 7);
      break;
    case 'wet-runners':
      for (let j = 0; j < 3; j++) model(s, 'crowd', 0, 0, -1.39 - j * 0.857);
      prism(s, 0.219, 0, -0.308, 23, { nod: 17 * u });
      s.aim(-1.202 + 1.932 * u, 1.01, -0.88, 6.321 - 1.448 * u, -53 + 28 * u, 7);
      break;
    case 'nim-under':
      descent(s, u);
      for (let j = -4; j <= 4; j++)
        s.box(j * 0.872, 5.893, 0, 0.851, 0.043, 9, cyan, 0.217 + 0.093 * sin(t * 4 + j), 0, 0, 6 * sin(j + t));

      s.aim(0.047, 3.98 - 2.756 * u, 0, 3.594, -11, -26 + 12 * u);
      break;
    case 'held-hand': {
      const close = ease(s.u, 0.027, 0.462);
      prism(s, -0.747, 0, 0, 73, { right: [-0.091, 1.042, 0.216] });
      pell(s, 0.718, 0.396, 0, -67, { left: [0.283 - 0.333 * close, 1.071, 0.218], nod: 18 });
      bubbles(s, -0.059, 1.08, 0.231);
      s.aim(-0.04, 1.053, 0.212, 0.811 + 0.559 * u, -13 + 29 * u, 18);
      break;
    }
  }
}
function recovery(s: StoryStage) {
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'directions':
    case 'forget': {
      const outside = s.art === 'forget',
        y = 1.113 + 0.312 * ease(s.u, 0.184, 0.512);
      if (outside) train(s, -11 + 12 * u, -4);
      else {
        model(s, 'desk', 0, 0, 0);
        model(s, 'window', 0, 0, -1.881);
      }
      const x = outside ? 1.143 : 0.086,
        z = outside ? 0 : -0.796;
      person(s, 'asta', x, 0, z, outside ? -52 : 13, { left: [x - 0.252, y, z + 0.389], turn: 19 - 28 * u });
      model(s, 'key', x - 0.243, y - 0.044, z + 0.399, 24 * sin(s.t * 2));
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
        if (vanish < 1) model(s, 'fish', i * 3.331, 0, -2, 0, 1 - vanish);
        if (vanish > 0)
          for (let j = -2; j <= 2; j++)
            s.box(3.331 * i + j * 0.519, vanish * (2.769 + sin(j)), -1.892, 0.061, 0.288, 0.061, cyan, 1 - vanish);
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
      model(s, 'crowd', -1.549, 0, -0.611);
      model(s, 'crowd', 1.972, 0, -0.601);
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.904;
        person(s, i === 0 ? 'prism' : i % 2 ? 'runner' : 'asta', x, 0, 0.477, i * 9, {
          right: [x + 0.378, 0.756 + 1.311 * ease(s.u, 0.069 * i + 0.136, 0.493 + i * 0.074), 0.64],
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
      model(s, 'desk', 0, 0, 0);
      model(s, 'spool', -0.263, 1.022, 0.144, 0, 1, 0, s.t * 119);
      pell(s, 0.391, 0.456, -0.571, -33, { nod: 14 + 17 * u, turn: -14 * u, fan: 0.671 });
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
  if (s.art === 'last-commute' && s.t < 2.439) {
    s.establish(58 - 12 * u, -25 + 33 * u, 35 - 8 * u);
    return;
  }
  city(s, true);
  if (s.art === 'shoe-box' || s.art === 'dog-move') {
    model(s, 'desk', 0, 0, 0);
    if (s.art === 'shoe-box') {
      for (const d of sides) {
        s.box(0.397 * d, 1.043, 0, 0.021, 0.282, 0.581, gold);
        s.box(0, 1.043, 0.281 * d, 0.803, 0.282, 0.022, gold);
      }
      for (let j = 0; j < 4; j++) photograph(s, -0.032 + 0.032 * j, 0.93 + j * 0.067, 0, 0.644);
      photograph(s, 0.321 + 0.384 * u, 1.243 - 0.341 * u, 0.07, 0.619);
      model(s, 'roseHand', 0.513 + 0.384 * u, 1.27 - 0.336 * u, 0.136, 11, 1, -41);
      s.aim(0.127 + 0.378 * u, 1.088, 0.021, 1.846 - 0.637 * u, 17, 38 + 22 * u);
      return;
    }
    for (const d of sides) photograph(s, 0.496 * d, 0.908, 0, 0.97);
    const x = -0.471 + 0.977 * ease(s.u, 0.128, 0.789),
      y = 1.036 + 0.181 * sin(u * Math.PI);
    model(s, 'dog', x, y, 0.173, 0, 0.312, -71);
    model(s, 'hand', x, y + 0.028, 0.16, 0, 1, -34);
    s.aim(x * 0.51, 1.017, 0.156, 1.818 - 0.692 * u, -8 + 13 * u, 69);
    return;
  }
  const fork = s.art === 'fork-walk',
    project = s.art === 'projected',
    walk = s.art === 'dog-paper';
  s.box(0, 2.332, -2.548, 11, 4.658, 0.102, steel);
  model(s, 'projector', -2.186, 0, 0.82, 172);
  if (project) {
    prism(s, -2.834, 0, 0.892, 68, { right: [-2.216, 0.833 + 0.351 * sin(u * Math.PI), 0.841], nod: 22 });
    model(s, 'receipt', -2.209, 0.888 + 0.346 * sin(u * Math.PI), 0.731, 17, 0.716);
    span(s, [-2.111, 0.364, 0.402], [0.68, 1.871, -2.461], gold, 0.043);
  }
  if (walk || project || fork) {
    for (const d of fork ? sides : [0]) {
      const x = d * 2.646 + (project ? 1.907 * (1 - u) : 0);
      s.box(x, 1.954, -2.421, 4.052, 3.529, 0.051, gold, 0.377);
      model(s, 'fish', x, 0.273, -2.382, 0, 0.968);
      if (d <= 0) model(s, 'dog', x + 0.336, 0.294, -1.268);
    }
  }
  if (!project) {
    const x = walk ? -2.154 + 4.726 * s.u : 0;
    person(s, 'asta', x, 0, -0.586, walk ? 81 : 167, {
      walk: walk ? x : undefined,
      turn: fork ? 34 - 77 * u : 7,
      right: [x + 0.378, 1.122, -0.713],
    });
    s.box(x + 0.423, 1.159, -0.713, 0.348, 0.288, 0.031, paper, 0, 15, 12, 8);
    if (walk) model(s, 'lamp', 2.617, 0, -1.311);
  }
  if (fork) s.aim(0, 1.708, -1.563, 8.719 - 0.798 * u, 14 - 28 * u, 11);
  else if (project) s.aim(-1.228, 1.496, -0.54, 6.263 - 1.341 * u, -31 + 27 * u, 27);
  else if (walk) s.aim(-1.497 + 3.471 * u, 1.122, -0.816, 4.423, -17, 9);
  else s.aim(-0.762, 1.129, -0.438, 6.367 - 2.27 * u, -22, 13);
}
function freightOffice(s: StoryStage) {
  const u = ease(s.u),
    t = s.t;
  city(s);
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
        pell(s, -0.29, h, z, 179, { turn: -99 * pulse(s.u, 0.284, 0.241), fan: 0.741, nod: 7 });
        s.aim(-0.243, h + 0.946, z - 0.213, 4.677, -27 + 24 * u, 29);
      } else {
        mantis(s, -0.427, 2.64, 3.237, -138, 0.613, { nod: u * 0.37, reach: 0.829, curl: u, look: 23 * u });
        s.aim(-0.163, 3.047, 2.803, 4.978 - 1.447 * u, -39 + 23 * u, 29);
      }
      break;
    }
    case 'focus-card':
      card(s, 0, 1.193, 0, s.u > 0.489);
      model(s, 'hand', 0.187, 1.145, 0.02, 11, 0.892, 151, 13);
      s.box(-0.239 + 0.477 * u, 1.193, 0.025, 0.028, 0.238, 0.011, cyan, 0.347, 0, 0, -9);
      s.aim(0, 1.193, 0, 0.814 - 0.248 * u, 17 - 14 * u, 9);
      break;
    case 'prices':
      model(s, 'steel', 0, 0, -0.2);
      prism(s, -0.603, 0, 0.64, 143, { right: [-0.136, 1.07, 0.174], nod: 17 });
      card(s, -0.041, 1.047, 0.116, true, -16);
      s.box(0.038, 1.262, -0.061, 0.412, 0.036, 0.012, gold, 0.137 + 0.431 * Math.abs(sin(8 * t)));
      s.aim(-0.121, 1.143, 0.112, 1.513 - 0.696 * u, -51 + 14 * u, 6);
      break;
    case 'let-in':
      model(s, 'desk', 0, 0, -2.357);
      doors(s, 0, 1.212 * u);
      pell(s, -0.193, 0.338, -0.611 + 0.972 * u, 27, {
        turn: 18 - 39 * u,
        right: [0.124 + 0.833 * u, 1.117, 0.164],
        fan: 0.633 + 0.313 * u,
      });
      s.aim(0.19, 1.375, 0.088, 4.429 - 1.341 * u, -29 + 18 * u, 9);
      break;
    case 'turning':
      model(s, 'desk', 0, 0, -0.582);
      s.box(0, 0.026, 0.155, 1.121, 0.047, 0.834, navy);
      for (let i = -4; i <= 4; i++) s.box(i * 0.094, 0.614, -0.349, 0.017, 0.733, 0.021, steel);
      s.put('zFilm_bell', 0, 0.353, 0.137, 26 * sin(t * 1.4), 1, 89, 11 * sin(t * 2.71));
      s.aim(0.061, 0.347, 0.118, 2.044 - 1.212 * u, -39 + 52 * u, 7);
      break;
  }
}
function receiver(s: StoryStage, h: number) {
  for (const d of sides)
    for (let j = 0; j < 6; j++) {
      const x = (2.541 + j * 0.863) * d;
      span(s, [x, 0, -1.436], [x * 0.667, 3.143, -1.217], jade, 0.121 + 0.047 * (j % 3), 0.211);
      span(s, [x * 0.667, 3.143, -1.217], [0, 3.867 + j * 0.123, -1.774], jade, 0.087, 0.247);
    }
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
  if (s.art === 'city-signal' && s.t > 3.623) {
    s.establish(42 + 12 * (s.t - 3.623), -17 + 6 * (s.t - 3.623), 29);
    return;
  }
  const u = ease(s.u);
  city(s);
  switch (s.art) {
    case 'city-signal': {
      const lift = ease(s.u, 0.103, 0.551),
        y = 0.521 + 0.492 * lift;
      s.put('zFilm_case', 0, y, 0);
      model(s, 'desk', 0, -0.379, 0);
      prism(s, 0, 0, -0.621, 0, {
        left: [-0.394, y + 0.13, 0.007],
        right: [0.394, y + 0.13, 0.007],
        nod: 24 - 31 * lift,
      });
      for (let j = -2; j <= 2; j++) {
        const h = 2.576 + 0.739 * cos(j * 3),
          a = ease(s.u, 0.239 + Math.abs(j) * 0.16, 0.603 + Math.abs(j) * 0.136);
        s.box(j * 2.782, h / 2, -3.734, 0.131, h, 0.126, steel);
        s.box(j * 2.782, h, -3.734, 0.271, 0.174, 0.271, cyan, 0.196 + a);
        if (a > 0 && a < 1) ring(s, j * 2.782, h, -3.734, 1.341 * a + 0.018, cyan, 0.019);
      }
      s.aim(0, 1.131 + 0.601 * u, 0, 3.077 + 4.861 * u, -12 + 21 * u, 9);
      break;
    }
    case 'open-doors': {
      const z = -5.748 + 8.186 * s.u;
      let reach = 0.226;
      for (let j = 0; j < 4; j++) {
        const at = -5 + 2.317 * j;
        doors(s, at, 1.216 * ease(z, at - 0.944, at + 0.037));
        reach += 0.663 * pulse(z, at - 0.244, 1.094);
        s.box(0, 0.023, at, 2.472, 0.033, 0.058, cyan, 0.274);
      }
      pell(s, 0, 0.46, z, 0, { left: [-reach, 1.195, z + 0.36], right: [reach, 1.195, z + 0.36], fan: 0.626 });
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
        left: [-0.34, 0.826 - release, 0.296],
        right: [-0.126, 0.802 - release, 0.387],
        nod: 13 - 18 * u,
      });
      if (book) {
        pell(s, 1.331, 0.469, 0.186, -39, { left: [0.714, 1.017, 0.592], nod: 16 });
        model(s, 'receipt', 0.633, 1.035, 0.677, 0, 1.182, -74);
        s.aim(0.411, 1.167, 0.218, 4.412 - 1.217 * u, -13, 18);
      } else s.aim(0.016, 0.944, -0.097, 3.334 - 1.517 * u, 19 + 16 * u, 21);
      break;
    }
    case 'last-sign': {
      model(s, 'desk', 0, 0, 0);
      pell(s, 0.274, 0.341, -0.863, -15, { nod: 31 - 11 * u });
      s.box(0, 0.947, 0, 0.929, 0.074, 0.552, paper);
      const pen = (q: number): Point => [-0.281 + 0.543 * q, 0.991, 0.048 + 0.068 * sin(q * 9)];
      const progress = ease(s.u, 0.147, 0.794);
      for (let j = 0; j < 17; j++)
        if (progress > j / 17) span(s, pen(j / 17), pen(Math.min(progress, (j + 1) / 17)), navy, 0.012, 0);
      const tip = pen(progress);
      span(s, tip, [tip[0] + 0.194, 1.251, tip[2] + 0.095], navy, 0.026, 0);
      model(s, 'hand', tip[0] + 0.057, 1.076, tip[2] + 0.041, -121, 1, -119);
      s.aim(0.031, 0.985 + 0.316 * u, -0.064, 1.461 + 0.698 * u, -15, 36 - 17 * u);
      break;
    }
  }
}
function chart(s: StoryStage, blank: boolean) {
  model(s, 'desk', 0, 0, 0);
  s.box(0, 0.921, 0, 2.711, 0.033, 1.167, blank ? navy : paper);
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
      for (const d of sides) for (let i = 0; i < 4; i++) model(s, 'rack', 1.869 * d, 0, -i * 2.03, -d * 90, 1.277);
      s.put(site('saintOrra'), 0, 0, -9.11, 0, 0.484);
      person(s, 'asta', -0.373, 0, -2.212, -9, { turn: 38 - 49 * u, left: [-0.673, 0.981, -1.88] });
      span(s, [-0.671, 0.99, -1.885], [-0.723, 0.02, -1.774], navy, 0.041, 0);
      s.aim(0.041, 1.11, -2.57, 6.94 - 3.738 * u, -4 + 5 * u, 7);
      break;
    case 'z-new-office':
      chart(s, true);
      for (const d of sides)
        person(s, d < 0 ? 'runner' : 'saffron', d * 0.639, 0, -0.777, -d * 36, {
          nod: 14 + 11 * u,
          right: [0.451 * d, 1.156, -0.241],
        });
      s.aim(0.036, 1.153, -0.143, 3.644 - 2.381 * u, 19 - 21 * u, 21 + 34 * u);
      break;
    case 'z-your-square':
      chart(s, true);
      person(s, 'asta', -0.593, 0, -0.731, 47, { right: [-0.136, 1.092, -0.306], turn: 17 * u });
      person(s, 'runner', 0.646, 0, -0.789, -39, { left: [0.551 - 0.406 * u, 1.141, -0.18], nod: 11 });
      span(s, [0.577 - 0.406 * u, 1.165, -0.176], [0.266 - 0.406 * u, 1.086, -0.212], gold, 0.024);
      s.aim(-0.077, 1.302, -0.341, 3.477 - 1.519 * u, 21 - 36 * u, 12);
      break;
    case 'z-fruit-shop':
      model(s, 'fruit', 0.341, 0, -1.911, 0, 1.277);
      model(s, 'projector', -2.849, 0, 1.738, 133);
      for (let i = -1; i <= 1; i++)
        person(s, 'asta', i * 0.838 - 0.522, 0, 0.793 + 0.134 * i, 147 + i * 11, {
          turn: 12 * sin(i + s.t),
          nod: -12 * u,
        });
      s.aim(0.032, 1.666, -0.241, 6.831 - 1.486 * u, 42 - 27 * u, 17);
      break;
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
      span(s, [x, 0.964, z], [x - 0.14, 1.272, z - 0.06], gold, 0.017);
      model(s, 'hand', x - 0.061, 1.072, z - 0.027, 18, 1, -53);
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
        z = -1.721 + 5.228 * ease(s.u, 0, 0.588);
      s.put('zFilm_car', 0, 0, -1.817);
      if (racks) {
        model(s, 'cart', -1.479, 0.045, z + 1.021, 0, 0.716);
        model(s, 'rack', -1.479, 0.39, z + 1.021, 0, 0.716);
      }
      person(s, racks ? 'asta' : 'runner', racks ? -1.518 : -1.022, 0.058, z, 5, { walk: z });
      if (!racks)
        for (let i = -1; i <= 1; i++) span(s, [-0.79, 1.798, z], [-0.813 + i * 0.09, 0.287, z + 0.397], steel, 0.04, 0);
      const down = pulse(s.u, 0.771, 0.166),
        y = 1.287 - 0.265 * down;
      pell(s, 0.753, 0.443, -0.691, -16, {
        steady: true,
        nod: 14 + 11 * down,
        left: [0.243, 1.006, -0.127],
        right: [0.379, y + 0.054, -0.078],
      });
      model(s, 'desk', 1.034, 0.172, 0, 0, 0.9);
      model(s, 'receipt', 0.257, 0.989, -0.112, 0, 1, -90);
      model(s, 'spool', 0.311, y + 0.075, -0.079, 0, 0.566, 90);
      s.aim(
        -0.357 + 0.622 * u,
        1.223 - 0.203 * u,
        -0.145,
        5.163 - 4.093 * ease(s.u, 0.213, 0.71),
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
    s.box(
      (key - 6.5) * 0.064,
      keysY + (black ? 0.09 : 0.051) - down * 0.027,
      0.593 - (black ? 0.054 : 0),
      black ? 0.039 : 0.061,
      black ? 0.042 : 0.052,
      black ? 0.141 : 0.269,
      black ? navy : paper,
      0.19 * down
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
    keysY + 0.077 + 0.034 * black + rise - 0.027 * strike + 0.241 * off,
    0.681 - 0.122 * black - 0.073 * off,
  ];
  const stay = ease(t, 33.546, 34.786) * (1 - ease(t, 38.316, 39.344)),
    switchOff = pulse(t, 39.216, 0.598);
  const stand = ease(t, 33.34, 34.39) * (1 - ease(t, 36.531, 38.007));
  const sleeve: Point = [0.588, 0.769 + 0.252 * stand, 0.179];
  const right = move(move([0.319, keysY + 0.168 + 0.246 * off, 0.647], sleeve, stay), [0.144, 0.596, 0.417], switchOff);
  const risePell = keysY - 0.248;
  pell(s, 0, risePell, 0, 0, {
    steady: true,
    left: finger,
    right,
    point: true,
    nod: 18 - 13 * off - 11 * ease(attempt, 5.253, 6.446),
    turn: 41 * stay,
    fan: 0.548 + 0.166 * ease(attempt, 5.319, 6.066),
    signal: t > 39.28 ? 0 : 5,
  });
  person(s, 'teacher', 1.086, 0, -0.261, -41, { seated: 1 - 0.712 * stand, left: sleeve, nod: 21, turn: 17 * stay });
  model(s, 'luggage', 1.086, 0.118, -0.261, -41, 0.856);
  model(s, 'luggage', 1.086, 0.31, -0.261, -41, 0.856);
  // Pell folds two blue supports out of the bottom of the shell to form her lap.
  for (const d of sides) {
    span(s, [0.116 * d, risePell + 0.25, 0.022], [0.223 * d, risePell + 0.154, 0.62], 'blueArm');
    s.box(0.223 * d, risePell + 0.178, 0.616, 0.093, 0.062, 0.159, steel);
  }
  s.box(0.141, 0.597, 0.45, 0.043, 0.113, 0.029, steel, 0, 0, 0, t > 39.28 ? -24 : 21);
  if (linked) {
    for (const d of sides) {
      const tip = d < 0 ? finger : right;
      span(s, [d * 0.149, risePell + 0.541, 0.432], tip, cyan, 0.009, 0.981);
      span(s, [d * 1.249, 1.979, -1.493], tip, violet, 0.008, 0.757);
    }
  }
}
function tutor(s: StoryStage, ferry: boolean) {
  s.box(0, 0.034, 0, 2.612, 0.082, 9.237, steel);
  const d = s.t * 0.614,
    z = 1.67 - d;
  if (ferry) s.put('zFilm_car', 0, 0, -4.747);
  else s.put(site('saintOrra'), 0, 0, -10.91, 0, 0.676);
  for (const side of sides) {
    s.box(1.34 * side, 0.403, 0, 0.099, 0.797, 9.284, steel);
    s.box(1.34 * side, 0.816, 0, 0.107, 0.042, 9.284, gold, 0.623);
  }
  person(s, 'teacher', 0, 0.067, z, 180, { walk: d, turn: 21 * sin(s.t) });
  model(s, 'portable', 0, 1.292 + 0.026 * Math.abs(cos((d * Math.PI) / 0.58)), z + 0.276, 0, 1, 90, -7);
  span(s, [-0.247, 0.912, z + 0.211], [0.236, 1.473, z + 0.201], navy, 0.057, 0);
  s.aim(0, 1.251, z, 4.724 - 2.412 * ease(s.u), ferry ? 26 : -17, 12);
}
function fee(s: StoryStage) {
  const u = ease(s.u),
    carbon = s.art === 'z-carbon';
  const amount = ease(s.u, 0.227, 0.834);
  const x = carbon ? 0.471 - 0.471 * amount : 0.681 - 0.464 * amount;
  card(s, -0.162, 1.137, 0.091, true);
  card(s, x - 0.162, carbon ? 1.168 : 1.428, 0.129, true);
  if (!carbon) {
    person(s, 'teacher', 0.761, 0, -0.194, -31, { left: [x - 0.012, 1.36, 0.165], nod: 17 });
    prism(s, -0.783, 0, -0.108, 33, { right: [-0.348, 1.132, 0.119], left: [-0.269, 1.359, 0.132], nod: 14 });
    s.aim(0.033, 1.319, 0.017, 3.891 - 2.833 * u, 14 - 12 * u, 7);
  } else {
    model(s, 'roseHand', x + 0.019, 1.113 + 0.188 * ease(s.u, 0.769, 1), 0.146, 27, 0.91, -21);
    s.box(0.017, 1.131, 0.045, 1.112, 0.429, 0.047, navy);
    s.aim(0.039 - 0.186 * u, 1.143, 0.108, 1.17 - 0.564 * u, -21 + 18 * u, 4);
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
      for (let i = 0; i < 3; i++) model(s, 'luggage', d * 1.752, 0.781 + i * 0.246, -0.719 - j * 1.397, i * 7);
    }
  const listeners = s.art === 'z-listeners' || s.art === 'z-chime';
  if (listeners) {
    s.box(0, 0.24, -3.597, 8, 0.498, 1, steel);
    model(s, 'window', 0, 0, -2.9, 0, 1.48);
    for (const d of sides) model(s, 'crowd', 2.361 * d, 0.497, -3.611, -d * 8);
    for (const d of sides) person(s, 'runner', 0.402 * d, 0.497, -3.356, -11 * d, { turn: -19 * d * u, nod: 23 * u });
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
    case 'z-stay':
      {
        const switchOff = ease(s.time, 37.941, 39.241);
        s.aim(
          0.568 - 0.372 * switchOff,
          0.973 - 0.194 * ease(s.time, 36.531, 38.004) - 0.152 * switchOff,
          0.202 + 0.217 * switchOff,
          2.491 - 1.639 * ease(s.time, 33.217, 35.249),
          -28 + 36 * u,
          16
        );
      }
      break;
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
        (profile ? 1.116 : 0.674) + 1.626 * linger,
        profile ? 47 - 19 * linger : -16 + 31 * linger,
        22 - 12 * linger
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
