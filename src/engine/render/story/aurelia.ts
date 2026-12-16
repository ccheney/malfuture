import type { StoryStage } from './stage.js';
import { localModelId } from '../../../game/map/campaign/districtPlans.js';

type V = [number, number, number];
type Player = 'director' | 'founder' | 'fen' | 'orris' | 'child' | 'soma' | 'june';
type Acting = {
  size?: number;
  look?: number;
  nod?: number;
  tilt?: number;
  lean?: number;
  step?: number;
  face?: string;
  left?: V;
  right?: V;
  mic?: number;
};
const faces = { director: 'hood', founder: 'veil', fen: 'shade', orris: 'alone', child: 'mask', soma: 'cap' };
const rad = Math.PI / 180,
  sides = [-1, 1];
const gold: V = [0.967, 0.654, 0.225],
  bronze: V = [0.552, 0.27, 0.097],
  black: V = [0.028, 0.039, 0.066],
  navy: V = [0.058, 0.106, 0.182],
  steel: V = [0.426, 0.495, 0.514],
  ivory: V = [0.943, 0.913, 0.821],
  azure: V = [0.189, 0.63, 0.975],
  amber: V = [1, 0.805, 0.423],
  red: V = [0.726, 0.092, 0.045],
  green: V = [0.115, 0.564, 0.343],
  olive: V = [0.246, 0.315, 0.121],
  wine: V = [0.46, 0.048, 0.089],
  paper: V = [1, 0.925, 0.731],
  sea: V = [0.039, 0.193, 0.285];
const sleeves: Record<Player, V> = {
  director: navy,
  founder: black,
  fen: olive,
  orris: black,
  child: ivory,
  soma: ivory,
  june: ivory,
};
const smooth = (x: number, a = 0, b = 1) => {
  const f = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return f * f * (3 - 2 * f);
};

export class Take {
  readonly stage: StoryStage;
  readonly u: number;
  readonly e: number;
  readonly t: number;
  readonly beat: number;
  constructor(stage: StoryStage) {
    this.stage = stage;
    this.u = stage.reduced ? 0.56 : stage.u;
    this.e = smooth(this.u);
    this.t = stage.reduced ? 1 : stage.t;
    this.beat = Math.sin(2.68 * this.t);
  }
  put(key: string, x = 0, y = 0, z = 0, yaw = 0, k = 1, pitch = 0, roll = 0) {
    this.stage.put('auFilm_' + key, x, y, z, yaw, k, pitch, roll);
  }
  set(key: string, x: number, y: number, z: number, k = 1, yaw = 0, home = false) {
    this.stage.put(localModelId('aurelia', home, key), x, y, z, yaw, k);
  }
  line(a: V, b: V, w: number, color: V, l = 0) {
    const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const d = Math.hypot(dx, dy, dz);
    if (d > 0.0001)
      this.stage.box(
        a[0] + dx * 0.5,
        a[1] + dy * 0.5,
        a[2] + dz * 0.5,
        w,
        w,
        d,
        color,
        l,
        Math.atan2(dx, dz) / rad,
        -Math.asin(dy / d) / rad
      );
  }
  // All gesture targets are in the actor's own frame. The gloves can pass
  // a prop between actors while the gaze and elbows follow independent arcs.
  actor(role: Player, x: number, y: number, z: number, yaw = 0, p: Acting = {}) {
    const june = role === 'june',
      k = p.size ?? 1,
      step = p.step ?? 0;
    const c = k * Math.cos(yaw * rad),
      h = k * Math.sin(yaw * rad),
      a = rad * (p.lean ?? 0);
    const bob = (june ? 0.028 * this.beat : 0.011 * Math.abs(step)) * k;
    const place = (dx: number, dy: number, dz: number): V => [
      x + c * dx + h * dz,
      y + bob + dy * k,
      z + c * dz - h * dx,
    ];
    const spine = (height: number, dz = 0, dx = 0): V =>
      place(dx, height * Math.cos(a) - dz * Math.sin(a), height * Math.sin(a) + dz * Math.cos(a));
    this.put(role, x, y + bob, z, yaw, k, p.lean);
    if (!june) {
      this.put(
        p.face ?? faces[role],
        ...spine(1.78),
        yaw + (p.look ?? 0) + 1.44 * this.beat,
        k,
        (p.nod ?? 0) + (p.lean ?? 0) + 1.08 * Math.sin(this.t * 3.9),
        p.tilt ?? 0
      );
      if (role === 'director')
        this.stage.box(...spine(1.39, 0.265), 0.019 * k, 0.031 * k, 0.012 * k, amber, p.mic ?? 0.81, yaw, p.lean);
    }
    for (const d of sides) {
      const shoulder = spine(june ? 0.683 : 1.398, june ? 0.046 : 0, 0.301 * d);
      const target = (d < 0 ? p.left : p.right) ?? [
        d * 0.38,
        (june ? 0.287 : 0.855) + 0.014 * this.beat,
        (june ? 0.342 : 0.186) - d * step * 0.31,
      ];
      const wrist = place(...target);
      const elbow = place(
        target[0] / 2 + 0.246 * d,
        0.5 * (target[1] + (june ? 0.663 : 1.397)) - 0.103,
        target[2] * 0.35 - 0.059
      );
      this.line(shoulder, elbow, k * 0.126, sleeves[role]);
      this.line(elbow, wrist, k * 0.084, june || role === 'fen' ? steel : sleeves[role]);
      this.put('joint', ...elbow, yaw, k);
      this.put(
        role === 'director' ? 'glove' : role === 'fen' ? 'claw' : 'hand',
        ...wrist,
        yaw,
        k,
        target[1] > 1.56 ? -62 : target[1] < 0.91 && !june ? 59 : 12
      );
      if (role === 'fen') {
        const ankle = place(0.137 * d, 0.091 + Math.max(0, -step * d) * 0.107, step * d * 0.311);
        const knee = place(0.134 * d, 0.426, 0.113 + 0.187 * step * d);
        this.line(place(0.139 * d, 0.832, 0), knee, k * 0.188, olive);
        this.line(knee, ankle, k * 0.139, olive);
        this.put('boot', ...ankle, yaw, k, step * d * 13);
      }
    }
  }
  stageRoom(orbit = false) {
    this.put('office');
    if (orbit) {
      this.stage.night(0.59);
      this.put('planet', 2.9 - this.e, 2.44, -13, -8 + this.u * 7, 5, 0, -15);
    } else this.put('arcade', 1.9, 0, -4.68);
  }
  desktop(orbit = false) {
    this.stageRoom(orbit);
    this.put('desk');
    this.put('lamp', -1.21, 1, -0.146);
  }
  weather(x = 0, z = 0) {
    const drop = (this.t * 1.22) % 1;
    for (let i = 0; i < 2; i++) this.put('rain', x + 0.47 * drop, 6 * (i - drop), z, 0);
  }
  water(h = 0.036) {
    this.stage.box(0, h - 0.076, 0, 46, 0.152, 37, sea);
    for (let j = -12; j <= 12; j++) {
      const k = 0.5 * j + this.t * 0.83;
      this.stage.box(
        8 * Math.sin(j * 9) + Math.cos(k) * 0.487,
        h + 0.006,
        j * 1.31,
        2.5 + 0.9 * Math.cos(k),
        0.012,
        0.093,
        j % 2 ? azure : steel,
        0.12,
        -6
      );
    }
  }
  glasshouse(dark = false) {
    this.put('dome');
    for (const d of sides) {
      this.stage.box(2.269 * d, 0.441, -0.25, 1.371, 0.867, 12, navy);
      this.stage.box(2.269 * d, 0.899, -0.25, 1.404, 0.051, 12, gold);
      for (let i = -6; i <= 6; i++) this.put(dark ? 'dormant' : 'pot', 2.21 * d, 0.925, i * 0.797, 0, 1.42);
    }
  }
  crowd(x: number, z: number, n: number, yaw = 0) {
    for (let i = 0; i < n; i++) {
      const dx = x + (i - (n - 1) * 0.5) * 0.54,
        scale = 0.594 + 0.105 * (i % 3);
      this.put('child', dx, 0, z, yaw, scale);
      this.put(i % 3 ? 'mask' : 'socket', dx, 1.78 * scale, z, yaw + 14 * Math.sin(this.t + i * 0.81), scale);
    }
  }
  cable(a: V, b: V, sag = 0.104) {
    let last = a;
    for (let i = 1; i <= 9; i++) {
      const f = i / 9,
        p: V = [
          a[0] * (1 - f) + b[0] * f,
          a[1] * (1 - f) + b[1] * f - 4 * f * (1 - f) * sag,
          a[2] * (1 - f) + b[2] * f,
        ];
      this.line(last, p, 0.017, black);
      last = p;
    }
  }
  signature(x: number, z: number, y = 1.016) {
    let point: V = [x - 0.115, y, z];
    for (let j = 1; j <= 17; j++) {
      const a = j * 0.743,
        next: V = [x - 0.115 + j * 0.013 + 0.036 * Math.sin(a), y, z + 0.031 * Math.sin(a * 1.3)];
      this.line(point, next, 0.006, navy);
      point = next;
    }
  }
}

function firstMorning(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  switch (s.art) {
    case 'a-rehearsal':
    case 'a-wind': {
      const wind = s.art === 'a-wind';
      s.night(0.32);
      f.put('planet', 2.81, 3.03, -11, 12 * u, 4.14);
      f.put('dome');
      for (const d of sides)
        for (let i = 0; i < 5; i++) f.set('citrus', d * (2.45 + i * 0.18), 0, 2.38 - i * 1.43, 0.69, 0, true);
      const theta = Math.sin(1.92 * t) * 0.34;
      for (const d of sides)
        f.line(
          [-0.91 + 0.412 * d, 4.65, -0.4],
          [-0.91 + 0.412 * d, 0.774 + 3.876 * (1 - Math.cos(theta)), -0.4 + 3.876 * Math.sin(theta)],
          0.024,
          gold
        );
      s.box(
        -0.91,
        0.774 + 3.876 * (1 - Math.cos(theta)),
        -0.4 + 3.876 * Math.sin(theta),
        0.975,
        0.066,
        0.473,
        bronze,
        0,
        0,
        -theta / rad
      );
      for (let i = 0; i < 15; i++)
        s.box(
          -4 + ((i * 0.73 + t * 1.69) % 8),
          1.1 + 0.831 * Math.sin(i * 4 + t),
          Math.cos(i * 6) * 1.91,
          0.108,
          0.017,
          0.052,
          gold,
          0.12,
          t * 55 + i * 28,
          0,
          45 * beat
        );
      if (wind) {
        f.actor('director', 0.531, 0, -0.42, -15, {
          left: [-0.44, 0.91 + 1.065 * e, 0.32],
          look: -24 + 11 * e,
          nod: -7,
        });
        s.aim(0.049 + 0.32 * e, 1.151, -0.435, 4.93 - u * 0.91, 11 - 7 * u, 7);
      } else {
        f.actor('founder', 0.3, 0, 0.11, 15, {
          right: [0.643, 1.32 + 0.337 * beat, 0.365],
          left: [-0.29, 1.12, 0.387],
          nod: -6 + 7 * beat,
        });
        s.aim(0.348, 1.33, 0, 4.987 - 0.721 * u, -27 + 17 * u, -6);
      }
      break;
    }
    case 'a-gale-voice':
    case 'a-voice': {
      const goodbye = s.art === 'a-voice';
      f.stageRoom(!goodbye);
      const q = goodbye ? smooth(u, 0.22, 0.69) : 1 - e;
      f.actor('director', 0, 0, 0, 0, {
        left: [-0.088 - q * 0.188, 1.406 + 0.11 * q, 0.326],
        nod: (goodbye ? 16 : -8) * e,
        look: 6 - 11 * u,
        mic: 0.074 + (goodbye ? 1 - q : e) * 0.97,
      });
      if (goodbye) {
        f.weather(0, -3);
        s.night(0.38);
      }
      s.aim(
        0,
        goodbye ? 1.46 : 1.586,
        0.179,
        goodbye ? 1.162 - 0.539 * u : 1.37 - 0.203 * u,
        goodbye ? 26 - 8 * u : -25 + 5 * u,
        7
      );
      break;
    }
    case '19':
    case 'a-rain':
    case 'z-shared':
    case 'z-before': {
      const rain = s.art === 'a-rain',
        memory = s.art.startsWith('z'),
        lift = s.art === 'z-before';
      f.stageRoom(true);
      f.actor('orris', 0, 0, 0, 0, {
        face: 'split',
        look: rain ? -14 + 21 * e : 17 - 26 * e,
        nod: memory ? 11 + 5 * e : 6 + 3 * beat,
      });
      if (rain)
        for (let i = 0; i < 7; i++)
          s.box(-0.72 + 0.184 * i, 1.866, -0.451, 0.021, 0.5 + 0.387 * beat, 0.015, azure, 0.47, 0, 0, -12);
      if (lift) for (const d of sides) s.box(d * (1.26 + 0.41 * e), 1.434, -0.681, 2.429, 3, 0.136, bronze);
      if (s.art === 'z-shared') for (const d of sides) s.box(0, 1.78 + 0.25 * d, 0.643, 1.819, 0.112, 0.061, navy);
      s.aim(
        0,
        1.754,
        0.02,
        rain ? 1.014 - 0.162 * u : memory ? 1.264 - 0.27 * u : 1.782 - 0.431 * u,
        rain ? -32 - 12 * u : lift ? -26 + 32 * u : -15 + 14 * u,
        lift ? 19 : 3
      );
      break;
    }
    case 'a-last-cell': {
      f.stageRoom(true);
      for (let i = -3; i <= 3; i++) s.box(i * 0.179, 1.41, -0.215, 0.02, 0.747, 0.481, navy);
      for (const d of sides) s.box(0, 1.41 + d * 0.321, -0.211, 1.107, 0.025, 0.494, gold);
      s.box(0, 1.41, 0.31 * e, 0.135, 0.223, 0.029, navy);
      s.box(0, 1.431, 0.019 + 0.31 * e, 0.073, 0.06, 0.011, azure, 0.85);
      for (let i = -2; i <= 2; i++) {
        s.box(i * 0.019, 1.38, 0.018 + 0.31 * e, 0.006, 0.046, 0.007, amber, 0.27);
        s.box(i * 0.019, 1.485, 0.018 + 0.31 * e, 0.007, 0.032, 0.011, azure, 0.47);
      }
      for (const d of sides) s.box(d * 0.063, 1.41, 0.026 + 0.31 * e, 0.009, 0.228, 0.032, gold);
      f.put('glove', 0.041, 1.307, 0.153 + 0.31 * e, 174, 1, 0, 49);
      s.aim(0.037, 1.408, 0.29 * e, 0.779, -24 + 11 * e, 8);
      break;
    }
    case 'a-parachute': {
      s.night(0.53);
      const y = 10 - 3.73 * u;
      f.put('lectern', 0, y, 0, 11 + 9 * u, 1, 0, beat * 5);
      f.put('chute', 0, y, 0, 11 + 9 * u, 1, 0, beat * 5);
      s.aim(0, y + 2.46, 0, 8.797 - u * 0.446, 26 - 16 * u, -31, 43);
      break;
    }
    case 'a-hymn':
      s.night(0.65);
      f.water(0.176);
      s.box(0, 0.093, 0, 4.618, 0.204, 3.727, bronze);
      f.put('lectern', 0, 0.036, 0, -12, 1, 0, 11);
      for (let j = 0; j < 9; j++)
        s.box(
          1.22 + 0.36 * Math.sin(j),
          0.269 + j * 0.013,
          -0.42 + 0.073 * j,
          0.82,
          0.131,
          0.44,
          red,
          0,
          j * 33,
          0,
          j * 4
        );
      for (let j = 0; j < 3; j++) f.put('ripple', -0.14, 0.205, 0, 0, 0.427 + ((j * 0.451 + t * 0.44) % 1.35));
      f.set('gateClock', -4, 0, -9, 0.68);
      s.aim(0.14, 0.663, 0, 2.941 - 0.369 * u, 27 - 22 * u, 8);
      break;
    case 'a-first-drop':
      s.night(0.56);
      f.weather();
      f.set('gateClock', -5, 0, -9, 0.63);
      f.actor('director', 0, 0, 0, -9, { left: [-0.28, 1.614 + 0.219 * e, 0.268], nod: 8 - 39 * e });
      f.put('ripple', 0.136, 1.8 - 0.416 * e, 0.643, 0, 0.048, 90);
      s.aim(0, 1.547 + 0.19 * e, 0, 1.842 - 0.214 * u, -32 + 8 * u, -12);
      break;
    case 'a-road-ends':
      s.night(0.52);
      f.water();
      f.weather();
      s.box(-6, 0.63, 0, 12, 1.13, 5.72, steel);
      for (let i = -4; i <= 4; i++)
        f.line([-0.24, 1.059, 0.591 * i], [0.53 + 0.231 * Math.sin(i), 0.769, 0.59 * i], 0.061, bronze);
      f.put('wagon', -2.293 + 1.213 * e, 1.2, 0, 90, 1, 3 * e);
      f.set('gateClock', 7, 0, -12, 0.421);
      s.aim(-1.21 + e * 0.686, 1.634, 0, 6.29 - u, -38 + 15 * u, 3);
      break;
    case 'a-wakes':
      s.night(0.5);
      f.set('gateClock', -3.1, 0, -15, 0.453);
      f.set('pilotBoat', 6.932, 0.023, -11.471, 0.537, -14);
      f.water();
      f.weather();
      for (const d of sides) {
        const x = d * (2.46 + u),
          z = -2.9 - 6 * u;
        s.put('unit:aurelia:scout', x, 0.052 + 0.038 * beat, z, 180, 2.43);
        for (const b of sides)
          f.line([x + b * 0.54, 0.065, z + 0.91], [x + b * 1.392, 0.065, z + 7], 0.118, ivory, 0.37);
        s.box(d * 2.38, 1.69, 2.51, 0.168, 2.45, 0.257, navy, 0, 0, 0, d * 19);
      }
      s.box(0, 0.839, 2.418, 5.16, 0.441, 0.624, black);
      f.line([0.812, 1.044, 2.438], [-1.244, 1.371 + beat * 0.19, 2.44], 0.041, black);
      s.aim(0, 1.048, -2.41, 8.91, 1.71 * beat, 7, 42);
      break;
    case 'a-authority':
      s.night(0.38);
      f.set('gateClock', 0, 0, -4, 0.581);
      f.actor('soma', 0, 0, 0, -16, { left: [-0.197, 1.206, 0.419], nod: 16 * e });
      f.put('form', -0.441, 1.239, 0.921 - 0.462 * e, 0, 1, -15);
      f.put('glove', -0.502, 1.267, 1.199 - 0.462 * e, 180);
      f.put('fan', -1.148, 1.346, 0.417, 0, 0.694, 0, 39 * e);
      s.aim(-0.271, 1.442, 0.269, 2.39 - 0.472 * u, 18, 9 + 9 * u);
      break;
    case '20': {
      s.night(0.43);
      f.water(0.132);
      f.set('gateClock', -6, 0, -7, 0.74);
      for (let i = -1; i <= 1; i++) s.put('nineRails', i * 10, 0.136, -2.5);
      s.put('nineTram', -5.5 + 6 * u, 0.284, -2.5, 0, 0.63);
      for (let i = 0; i < 14; i++) {
        const white = smooth(u, 0.032 * i, 0.032 * i + 0.279);
        s.box(-7 + i * 0.767, 0.287, -1.58, 0.782, 0.298, 0.263, white > 0.41 ? ivory : green, 0.361);
        if (white > 0.03) f.put('burst', -7 + i * 0.767, 0.35, -1.58, 0, white * 0.531);
      }
      f.actor('june', 2.86, 0.392, 1.47, 203, { right: [0.26, 0.738, 0.351] });
      s.aim(-1.39 + u * 1.32, 1.25, -1.04, 10.82 - 1.101 * u, 23 - 6 * u, 16);
      break;
    }
  }
}

function visits(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  if (s.index === 0 && t < Math.min(1.1, 0.24 * s.duration) && !s.reduced) {
    const angle = s.id.endsWith('1') ? -21 : s.id.endsWith('2') ? 44 : 129;
    s.establish(47 - 3 * t, angle + t * 5, 24);
    return;
  }
  f.put('arcade', 1.9, 0, -4.88);
  s.night(s.id.endsWith('1') ? 0.29 : 0.58);
  const broom = (x: number, y: number, z: number, yaw: number) => {
    s.put('bcFilm_sweeper', x, y, z, yaw);
    f.put('broom', x + 0.51 * Math.sin(yaw * rad), y + 0.022, z + 0.51 * Math.cos(yaw * rad), yaw);
  };
  switch (s.art) {
    case 'a-room-service': {
      const x = -2.6 + 3.3 * e;
      f.set('revolving', -3, 0, -2.64, 0.51, 0, true);
      s.box(0, 0.019, 0, 13, 0.037, 3.4, navy);
      for (const d of sides) {
        s.box(0, 0.054, 1.38 * d, 13, 0.031, 0.076, gold);
        for (const a of sides) {
          f.line([x + 0.61 * d, 0.136, 0.306 * a], [x + 0.61 * d, 0.913, 0.306 * a], 0.046, bronze);
          f.put('joint', x + 0.61 * d, 0.104, 0.306 * a, 90, 1.12, 0, -180 * t);
        }
      }
      s.box(x, 0.179, 0, 1.35, 0.067, 0.785, bronze);
      s.box(x, 0.912, 0, 1.385, 0.072, 0.804, gold);
      for (let i = 0; i < 4; i++) {
        const dx = x + ((i % 2) - 0.5) * 0.604,
          dz = i < 2 ? 0.194 : -0.194;
        f.put('egg', dx, 0.953, dz);
        f.put('ripple', dx, 1.122 + ((t * 0.18 + i * 0.098) % 0.21), dz, 0, 0.047 + 0.01 * beat);
      }
      f.actor('soma', x - 0.971, 0, 0, 90, { right: [0.27, 1, 0.357], left: [-0.27, 1, 0.357] });
      s.aim(x + 0.162, 0.915, 0, 4.174 - 0.616 * u, -29 + 16 * u, 16);
      break;
    }
    case 'a-last-plate':
      f.put('chair');
      f.put('egg', 0, 0.481 + 0.192 * (1 - e), 0.051);
      f.put('claw', 0.272 + 0.249 * e, 0.512 + 0.143 * (1 - e), 0.119, -90);
      f.line([0.272 + 0.249 * e, 0.512 + 0.143 * (1 - e), 0.119], [1.43, 0.559 + 0.188 * (1 - e), 0.044], 0.078, steel);
      s.aim(0, 0.587, 0.035, 1.902 - 0.364 * u, -13 + 14 * u, 19);
      break;
    case 'a-felt':
      f.put('chair');
      f.actor('june', 0.712, 0.362, -0.145, -31, { left: [-0.049, 0.319 + 0.083 * e, 0.658], lean: 9 });
      s.box(0.314, 0.626, 0.365, 0.094, 0.04, 0.021, gold);
      s.box(0.314, 0.647 + 0.077 * e, 0.389, 0.112, 0.076, 0.037, green, 0, 38 * e);
      s.aim(0.351, 0.671 + 0.424 * e, 0.29, 0.539 + 1.243 * e, -31 + 8 * u, 2);
      break;
    case 'a-stairs': {
      f.put('stairs', 0, 0, 0.967);
      const step = u * 5;
      f.put(
        'chair',
        0,
        0.194 + 0.18 * step + 0.077 * Math.abs(Math.sin(step * Math.PI)),
        0.92 - 0.326 * step,
        180,
        1,
        -9 * Math.sin(step * Math.PI)
      );
      f.actor('founder', 0.641, 1.44, -1.289, 0, { nod: 18, left: [-0.432, 1.165, 0.544] });
      s.aim(0.024, 1.083 + 0.718 * e, 0.68 - 1.35 * e, 3.16, 62, 11);
      break;
    }
    case 'a-blotter':
      f.put('desk');
      f.put('egg', -0.379, 1.01, 0.032);
      s.box(-0.214, 1.045, 0.109, 0.221, 0.013, 0.081, gold);
      s.box(0.117, 1.096, 0, 0.519, 0.014, 0.364, [1, 0.549, 0.454]);
      for (const d of sides) f.signature(0.127, 0.071 * d, 1.106);
      f.put('claw', 0.457 + 0.147 * e, 1.101, 0.017, -90);
      s.aim(0.016 + 0.11 * e, 1.105, 0, 0.768 - 0.163 * u, 12, 47 + 11 * e);
      break;
    case 'a-car-pool':
      s.put('bcFilm_limo', -2.08, 0, 0.14, 69);
      f.actor('june', 1.71, 0.418, 0.161, 131 - 17 * e);
      s.box(3, 1, -3, 5, 2, 2, navy);
      for (const d of sides) s.box(3 + 1.39 * d, 3.33, -3, 0.321, 2.727, 0.267, gold);
      broom(3, 2, -3.64 + 0.314 * e, 0);
      s.aim(0.084 + 1.778 * e, 1.388 + 0.547 * e, -0.587, 9.1 - 2.142 * u, -18 + 8 * u, 9);
      break;
    case 'a-carpet':
      f.water();
      for (let i = -16; i <= 16; i++) s.box(0, 0.158, i * 0.342, 8, 0.129, 0.22, steel);
      f.set('tractors', 0, 0.222, -3 + 6 * u, 0.723, 0, true);
      s.box(0, 0.276, -4.61 + 3 * u, 3.499, 0.05, 3.26 + 6 * u, wine);
      for (const d of sides) s.box(d * 1.511, 0.316, -4.61 + 3 * u, 0.124, 0.019, 3.26 + 6 * u, gold);
      s.aim(0, 0.724, -2.742 + 4.78 * u, 7.155, 0, 79);
      break;
    case 'a-too-wide':
      s.put('bcFilm_limo', 0.636, 0, 0, 90);
      s.box(0.212, 0.852, 1.041, 1.443, 0.994, 0.049, black);
      s.box(1.373, 0.878, 1.656, 1.495, 0.781, 0.087, ivory, 0, -54);
      s.box(1.373, 1.275, 1.656, 1.495, 0.046, 0.091, gold, 0, -54);
      broom(0, 0, 2.48 - 0.816 * e + 0.156 * smooth(u, 0.8, 1), 180);
      s.aim(0.1, 0.645, 1.181, 5.748 - u, -35 + 22 * u, 21);
      break;
    case 'a-windows': {
      const z = -3 + 5 * u;
      s.put('bcFilm_limo', 0, 0, z);
      s.put('bcFilm_sweeper', 0, 0.736, z - 0.839);
      f.put('broom', 0, 1.148 + 0.084 * e, z - 0.329, 0, 1.19);
      for (const d of sides) s.box(d * 0.149, 1.171, z - 0.329, 0.056, 0.336, 0.079, steel);
      for (const d of sides) s.box(2.51 * d, 0.031, 0, 0.083, 0.018, 26, gold);
      s.aim(0, 1.041, z + 0.921, 6.833, -17 + 13 * u, 3);
      break;
    }
    case 'a-recognition':
      s.put('bcFilm_limo', -0.911, 0, -2.31, 90);
      f.actor('director', -0.859, 0, 0, 77, { lean: 11 + 9 * e, nod: 17 + 3 * beat, left: [-0.316, 1.048, 0.429] });
      broom(0.746, 0, 0.026, -86);
      s.aim(0.003, 1.096, 0.023, 2.949 - 0.414 * u, 18 - 17 * u, 11);
      break;
    case 'a-portico':
      f.actor('soma', -1.41, 0, -0.117, 34, { right: [0.581, 1.651 + 0.201 * beat, 0.296] });
      s.put('unit:aurelia:scout', 0.317 + 5 * u, 0.013, 1.389 - 3 * u, 121, 2.15);
      f.weather(0, -1);
      s.aim(-0.342 + 2.085 * u, 1.046, -0.3, 5.32 + u * 0.437, 16, 13);
      break;
    case 'a-day-night':
      s.box(0, 0.31, -0.53, 2.53, 0.617, 1.31, navy);
      s.box(0, 0.679, -0.53, 2.49, 0.154, 1.26, ivory);
      f.actor('child', 0, 0.219, 0.137, 9, { size: 0.632, nod: 17 - 22 * e });
      f.set('profiles', -0.845, 0, -0.921, 0.682, 19, true);
      s.night(0.14 + 0.74 * u);
      s.aim(-0.247, 1.239, -0.128, 2.978 - 0.521 * u, -17 + 22 * u, 6);
      break;
    case 'a-paid':
      f.put('stairs', 1, 0, -2);
      f.actor('child', 0, 0, 0, 0, {
        size: 0.687,
        left: [-0.241, 1.196, 0.406],
        right: [0.235, 1.196, 0.411],
        nod: 17,
      });
      f.put('form', 0, 0.864, 0.351, 0, 0.733);
      for (const d of sides) {
        f.put('joint', d * 0.075, 0.892 + 0.114 * (1 - e), 0.372, 0, 0.736, 0, 90);
      }
      s.aim(0, 0.887 + 0.144 * e, 0.297, 0.943 + 0.258 * e, -14, 34 - 14 * e);
      break;
    case 'a-nameplate':
      f.put('chair', 0.037 * beat, 0, 0);
      s.box(0.326 + 0.037 * beat, 0.614, 0.343 + 0.14 * e, 0.08, 0.051, 0.019, gold, 0.138, 0, 0, -7 * e);
      f.put('hand', 0.275, 0.641, 0.682 - 0.117 * e, 180, 0.746);
      s.aim(0.317, 0.611, 0.408, 0.591 - 0.138 * u, -33 + 9 * u, 7);
      break;
    case 'a-dawn':
      s.night(0.59 - 0.421 * e);
      for (const d of sides)
        f.actor('child', 0.213 * d, 0, 0, d * 22, { size: 0.696, look: 17 * d * (1 - e), nod: 7 * beat * d });
      s.box(0, 0.743, 0.371, 2.216, 0.657, 0.156, navy);
      s.box(0, 1.075, 0.371, 2.301, 0.055, 0.171, gold);
      s.aim(0.02, 1.239, 0.04, 1.212 - 0.149 * e, 21 - 17 * u, 3);
      break;
    case 'a-smile':
      f.desktop();
      f.actor('june', 0, 0.754, -0.671, 0, { lean: 7, left: [-0.196, 0.536, 0.521], right: [0.196, 0.536, 0.521] });
      for (const d of sides) {
        s.box(d * 0.091, 1.274, -0.074, 0.181, 0.173, 0.021, paper, 0, d * e * 19);
        s.box(d * 0.039, 1.235, -0.056, 0.077, 0.007, 0.01, navy, 0, 0, 0, 17 * e * d);
        s.box(d * 0.056, 1.291, -0.056, 0.031, 0.01, 0.011, black);
      }
      s.aim(0.016, 1.397 - 0.094 * u, -0.146, 1.519 - 0.436 * e, 19, 11);
      break;
    case 'a-corridor':
      f.put('dome');
      f.crowd(-0.521, -3, 6);
      f.actor('soma', 0, 0, 0, 0, {
        face: 'socket',
        nod: 5 + 8 * e,
        left: [-0.227, 1.773 - 0.076 * e, 0.106 + 0.372 * e],
        right: [0.227, 1.773 - 0.076 * e, 0.106 + 0.372 * e],
      });
      f.put('mask', 0, 1.78 - 0.078 * e, 0.072 + 0.419 * e, -17 * e);
      s.aim(0.036, 1.69, 0.272, 1.437 + 0.287 * u, 40 + 17 * u, 4);
      break;
  }
}

function nursery(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  if (s.art !== 'a-shifts' && s.art !== 'a-sprout') f.glasshouse(s.art !== 'a-nine-days');
  s.night(0.84);
  switch (s.art) {
    case 'a-blackout':
      for (let i = -2; i <= 2; i++) {
        const p = smooth(u, 0.08 * (i + 2), 0.18 + 0.08 * (i + 2));
        s.box(0, 4.318, i * 2, 0.671, 0.109, 0.61, p > 0.82 ? navy : amber, 1 - p);
      }
      s.night(0.15 + 0.836 * e);
      for (const d of sides)
        for (let i = 0; i < 5; i++)
          s.box(
            2.19 * d,
            2.365,
            -i * 1.311,
            0.466,
            0.051,
            0.194,
            azure,
            0.88 * (1 - smooth(u, 0.06 * i, 0.08 * i + 0.244))
          );
      s.aim(0, 2.017 - 0.391 * e, 0, 7.371 - u, 14 - 15 * u, 3);
      break;
    case 'a-fen': {
      const z = -3 + 5.6 * u;
      f.actor('fen', 0, 0.048 * Math.abs(Math.sin(t * 8)), z, 0, { step: Math.sin(t * 8), lean: 7 });
      for (let i = 0; i < 4; i++) f.put('ripple', i % 2 ? 0.14 : -0.14, 0.042, z - 0.374 * i, 0, 0.136 + i * 0.092);
      s.aim(0.013, 1.017, z, 3.608, 28 + 8 * u, 4);
      break;
    }
    case 'a-fountains':
      s.box(0.53, 0.481, 0, 1.179, 0.952, 1.111, steel);
      f.actor('fen', -0.77, 0, 0, 63, { lean: 6, right: [0.341, 1.514 - 0.442 * e, 0.546], nod: 24 });
      f.put('fan', -0.178, 1.273, 0.018, 0, 0.309, 0, 157 * e);
      for (let i = 0; i < 13; i++) {
        const p = (t * 0.937 + i / 13) % 1;
        s.box(0.271 + p * 0.629, 0.98 + 4 * p * (1 - p) * (1 - e), 0, 0.03, 0.11, 0.036, azure, 0.28);
      }
      s.aim(0.028, 1.316, 0.133, 2.163 - 0.419 * u, -17, 12);
      break;
    case 'a-sprout':
    case 'z-knuckle': {
      const birth = s.art === 'z-knuckle';
      s.night(birth ? 0.28 : 0.549);
      f.put('pot', 0, 0.931, 0);
      f.put('desk', 0, -0.07, 0);
      f.put('claw', 0, 1.044 + 0.116 * e, 0.073, -6, 0.649, -79, -8 * beat);
      for (const d of sides)
        s.box(d * (0.024 + 0.048 * e), 1.119 + 0.02 * beat, 0.084, 0.033, 0.021, 0.029, bronze, 0, 37 * d);
      if (birth) f.put('satellite', -0.263, 1.498, -0.144, 57, 0.461, 44);
      s.aim(
        0.01,
        1.181 + 0.048 * e,
        0.054,
        birth ? 0.549 - 0.162 * u : 0.481 - 0.169 * u,
        birth ? -21 : 27 - 13 * u,
        15
      );
      break;
    }
    case 'a-shifts':
      f.stageRoom(true);
      f.crowd(1.925, -1.129, 5);
      for (const d of sides)
        f.actor('child', d * 0.438, 0, 0, d * -59, {
          face: 'socket',
          size: 0.68,
          nod: 7 * e,
          right: [0.17, 1.495, 0.454],
        });
      f.put('mask', -0.214 + 0.428 * e, 1.045 + 0.095 * Math.sin(u * Math.PI), 0.22, 22 - 39 * e, 0.68);
      s.aim(0.064, 1.126, 0, 2.45 - 0.177 * u, -29 + 16 * u, 7);
      break;
    case 'a-nine-days':
      f.actor('june', 0.815, 0.584, 0, -51 - 14 * e);
      f.actor('fen', -0.691, 0, 0, 33, {
        nod: 23 - 48 * e,
        right: [0.184, 1.051, 0.281],
        left: [-0.144, 1.057, 0.321],
      });
      f.put('pot', -0.494, 1.117, 0.31);
      s.aim(0, 1.367, 0.033, 3.107 - 0.26 * u, -11 + 9 * u, 4);
      break;
    case 'a-one-tray':
      f.put('desk', 0, -0.26, 1.659);
      for (let i = -3; i <= 3; i++) f.put('pot', i * 0.357, 0.74, 1.707);
      f.actor('director', 0.681, 0, -0.194 - 3.619 * u, 171, { look: 24 * (1 - e) });
      for (const d of sides) f.set('sunwell', d * 5.7, 0, -11, 0.774);
      s.aim(0.071, 0.94 + 0.443 * u, 0.621 - 1.26 * u, 4.525, 13 - 6 * u, 11);
      break;
  }
}

export function aurelia(s: StoryStage) {
  const f = new Take(s);
  if (s.id.startsWith('aurelia-visit-')) return visits(f);
  if (s.id === 'aurelia-02' || s.art === 'z-knuckle') return nursery(f);
  if (
    s.id === 'aurelia-prologue' ||
    s.id === 'aurelia-01' ||
    s.art === 'a-voice' ||
    s.art === 'z-shared' ||
    s.art === 'z-before'
  )
    return firstMorning(f);
  if (s.id === 'aurelia-03' || s.id === 'aurelia-04' || s.art === 'a-invoice') return accounts(f);
  if (s.id === 'aurelia-05' || s.id === 'aurelia-06') return surveys(f);
  if (s.id === 'aurelia-07' || s.id === 'aurelia-08') return hearings(f);
  if (s.id === 'aurelia-09') return tide(f);
  if (s.id.startsWith('after-')) return claims(f);
  landing(f);
}

function accounts(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  switch (s.art) {
    case 'a-tonnes':
    case 'a-backwards':
    case 'a-roots': {
      const view = s.art === 'a-backwards',
        low = s.art === 'a-roots';
      for (const d of sides)
        for (let i = -2; i <= 2; i++) {
          s.box(4 * i, 0.053, 3.3 * d, 3.5, 0.087, 1.72, olive);
          for (let j = -2; j <= 2; j++)
            s.box(
              4 * i + 0.306 * j,
              0.71,
              3.381 * d,
              0.281,
              1.847 - 0.352 * Math.abs(j),
              0.506,
              green,
              0.267,
              24,
              0,
              j * 24
            );
        }
      for (let i = -1; i <= 1; i++)
        s.put('unit:aurelia:harvester', i * 5.8 + 5 * u - 2.5, 0.12 + 0.044 * beat, -1.019, 90, 1.65);
      for (let i = -4; i <= 4; i++)
        f.put(
          'beetle',
          i * 0.959 + 0.747 - 1.45 * u,
          0.016 + 0.014 * Math.sin(t * 14 + i),
          1.62 + 0.102 * Math.cos(i),
          -90,
          1,
          0,
          4 * Math.sin(t * 13 + i)
        );
      if (view) {
        f.actor('june', 1.473, 1.443, 2.437, -93 - 57 * e);
        s.aim(0.694 - 0.695 * u, 1.143, 0.912, 4.815, -39 + 15 * u, 24);
      } else if (low) s.aim(0.682 - 1.386 * u, 0.257, 1.627, 1.391 - 0.201 * u, 28, 8);
      else {
        f.put('fan', 0, 3.637, 1.647, 0, 1.231, 0, 121 * e);
        s.aim(-1.1 + 2 * e, 1.37, 0, 12.59 - 1.87 * u, 26 + 11 * u, 42);
      }
      break;
    }
    case 'a-foot':
      f.put('beetle', 0, 0, 0, -39);
      f.put('claw', 0.039, 0.396, 0.145 + 0.111 * e, 27, 0.538, 31 - 44 * e);
      f.put('satellite', -0.475, 0.511, 0.117, 97, 0.317, 11);
      s.aim(0.057, 0.421, 0.148 + 0.081 * e, 0.468 - 0.193 * u, -9 + 23 * e, 9);
      break;
    case 'a-salvage':
      s.night(0.47);
      f.set('reefer', 0, 1.1 + 2.62 * e, 0, 0.836, -14);
      s.box(0, 4.27 + 0.739 * u, 0, 2.381, 0.482, 1.337, gold);
      for (const d of sides)
        f.line([d * 1.647, 1.831 + 2.62 * e, 0.669], [d * 0.912, 4.22 + 0.739 * u, 0.557], 0.048, steel);
      s.put('unit:aurelia:scout', -4 + 8 * u, 5.37, -2.9, 90, 2.391);
      for (let i = 0; i < 13; i++)
        f.put('ripple', 1.738 * Math.sin(i), 5.11, 2.341 * Math.cos(i), 0, 0.25 + ((u + i * 0.19) % 1) * 1.33);
      s.aim(0, 2.431 + 0.807 * u, 0, 7.63 - 1.497 * u, 37 - 15 * u, -12);
      break;
    case 'a-ruling':
    case 'a-passengers': {
      const late = s.art === 'a-passengers';
      f.desktop();
      s.box(0, 1.011, 0, 1.093, 0.022, 0.682, paper);
      for (let i = -5; i <= 5; i++) s.box(-0.291, 1.025, 0.051 * i, 0.351, 0.004, 0.006, steel);
      const draw = late ? 1 : Math.max(0.01, e);
      s.box(0, 1.029, -0.294 + 0.294 * draw, 0.008, 0.006, 0.588 * draw, navy);
      if (late) {
        f.put('beetle', 0.216, 1.031, -0.068, -128, 0.151);
        f.line([0.326, 1.036 + 0.118 * e, 0.179], [0.458, 1.187 + 0.108 * e, 0.316], 0.015, gold);
        for (let j = 0; j < 4; j++) s.box(0.129 + 0.038 * j, 1.027, 0.136, 0.006, 0.005, 0.075, navy);
        f.line([0.305, 1.031, 0.103], [0.347, 1.031, 0.079], 0.011, black);
        f.line([0.347, 1.031, 0.079], [0.329, 1.031, 0.147], 0.011, black);
        s.box(0.326, 1.031, 0.179, 0.014, 0.006, 0.014, black);
        s.aim(0.211, 1.029, 0.047, 0.627 - 0.081 * u, -4, 81);
      } else {
        f.actor('june', -0.109, 0.641, -0.687, 0, {
          left: [-0.029, 0.497, 0.353],
          right: [0.152, 0.447, 0.397 + 0.361 * e],
        });
        s.box(-0.068, 1.046, 0, 0.112, 0.026, 0.699, gold);
        f.line([0, 1.04, -0.291 + 0.584 * e], [0.04, 1.199, -0.291 + 0.462 * e], 0.019, bronze);
        s.aim(-0.086, 1.289, -0.162, 2.303 - 0.48 * u, 27, 31);
      }
      break;
    }
    case 'a-moving-town':
    case 'a-free': {
      const last = s.art === 'a-free';
      f.water();
      s.box(0, 0.843, 0, 43, 1.643, 5.976, steel);
      for (const d of sides) for (let i = -2; i <= 2; i++) s.box(i * 6, 1.712, d * 2.373, 5.57, 0.049, 0.147, gold);
      const x = 8 * u - 4;
      if (last) {
        s.put('campaign_road_house', x, 1.67, 0, 0, 0.463);
        f.line([x - 3, 2.931, 1], [x - 6, 0.166, 3.256], 0.157, paper);
        s.aim(x, 3.037, 0, 8.651, 21 + 16 * u, 11);
      } else {
        for (let i = -2; i <= 2; i++)
          s.put(
            i === 0 ? 'rbFilm_sunday' : i % 2 ? 'campaign_road_house' : 'campaign_road_school',
            x + 7.44 * i,
            1.675,
            0,
            0,
            i === 0 ? 1 : 0.377
          );
        s.aim(-0.924 + 1.81 * u, 2.449, 0, 21.1 - u * 2.461, -19 + 14 * u, 36);
      }
      break;
    }
    case 'a-deeds':
      f.set('deedPress', -1.5 + 2.44 * u, 0, 0, 0.813);
      f.actor('soma', -2 + 2.44 * u, 0, 2.453, 143, { left: [-0.175, 1.482, 0.57], step: Math.sin(t * 7) });
      s.aim(-1.47 + 2.44 * u, 1.66, 1.337, 5.877 - 1.13 * u, 18, 9);
      break;
    case 'a-payments':
    case 'a-invoice': {
      const bill = s.art === 'a-invoice';
      if (bill) s.night(0.727);
      f.desktop();
      s.box(0, 1.288, -0.369, 0.881, 0.58, 0.351, bronze);
      s.box(0, 1.191, -0.169, 0.734, 0.12, 0.051, black);
      for (let j = -3; j <= 3; j++)
        s.box(j * 0.073, 1.269 + 0.031 * Math.sin(28 * t + j), -0.125, 0.048, 0.158, 0.065, gold);
      const z = -0.327 + 0.591 * e;
      f.put('form', 0, 1.009, z);
      for (let i = 0; i < 6; i++) f.put('joint', 0.03 * (i % 2), 1.045, z + 0.16 - 0.056 * i, 0, 0.243, 0, 90);
      if (!bill)
        for (let i = 0; i < 8; i++)
          s.box(
            0.017 * Math.sin(i + t),
            1.028 - 0.071 * i,
            0.421 + 0.088 * i,
            0.362,
            0.014,
            0.14,
            paper,
            0,
            34 + 15 * Math.cos(i + t)
          );
      s.aim(0, 1.119, 0.027 + 0.126 * e, bill ? 1.79 - 0.431 * u : 0.971 + 0.29 * u, bill ? -32 : 19, bill ? 39 : 21);
      break;
    }
    case 'a-twice':
      f.desktop();
      for (let i = -2; i <= 2; i++) {
        const x = i * 0.341;
        f.put('form', x, 1.024 + 0.011 * i, 0, 9 * i, i === 0 ? 1.371 : 0.927);
        f.put('stamp', x, 1.039 + 0.011 * i, 0.067);
      }
      f.put('joint', 0.602, 1.139 + 0.199 * (1 - e), 0.083, 0, 1, 0, 90);
      s.aim(-0.198 + 0.462 * u, 1.082, 0, 1.297, -9, 71);
      break;
    case 'a-gale-signs':
    case '21': {
      const reading = s.art === '21',
        touch = smooth(u, 0.19, 0.623);
      f.desktop();
      for (const d of sides) {
        f.put('form', d * 0.214, 1.003, 0);
        f.signature(d * 0.214, 0.143);
      }
      f.actor('director', 0.21, 0, -0.57, 0, {
        left: [-0.405 + 0.417 * e, 1.076, 0.604],
        right: [0.232, 1.113, 0.379],
        look: reading ? -32 * touch : 4,
        nod: 20 - 12 * touch,
        mic: reading ? 1 - touch : 0.948,
      });
      if (reading) {
        f.actor('june', -0.566, 0.616, -0.359, 0, {
          right: [0.38 + 0.377 * touch, 0.647 + 0.131 * touch, 0.059],
          left: [-0.282, 0.404, 0.467],
        });
        s.aim(-0.153, 1.424, -0.3, 2.838 - 0.334 * u, 16 - 19 * u, 8);
      } else s.aim(-0.069 + 0.185 * e, 1.039, 0.104, 1.062 - 0.234 * u, 16, 58 - 9 * u);
      break;
    }
  }
}

function surveys(f: Take) {
  const { stage: s, u, e, beat } = f;
  switch (s.art) {
    case 'a-ringline':
      s.night(0.76);
      f.water();
      f.set('pentad', 0, 0.1, 0, 0.837);
      for (let j = 0; j < 5; j++) {
        const a = j * 72;
        for (let k = 0; k < 3; k++) {
          const r = 7.349 + j * 0.557 + k * 2.711 - 3.821 * u;
          f.set('reefer', Math.sin(a * rad) * r, 0.74, Math.cos(a * rad) * r, 0.408, a + 90);
        }
      }
      f.set('blueGate', -4.913, 0.3, 0.39, 0.62);
      f.set('amberGate', 4.913, 0.3, 0.39, 0.62);
      s.aim(0, 1.273, 0, 28.91 - 4.215 * u, 7 + 19 * u, 64);
      break;
    case 'a-registered':
      f.set('blueGate', -2.314, 0, -4.482, 0.641);
      f.crowd(-1.801, -1.867, 7);
      s.box(-1.814, 0.781, -1.232, 4.22, 0.076, 0.075, red, 0.349);
      s.box(0.543, 1.271, 0, 1.049, 1.211, 0.169, bronze);
      s.box(0.543, 1.271, 0.091, 0.949, 1.123, 0.055, black);
      f.put('alone', 0.562, 1.329, 0.204, -19 + 31 * e, 1.56, 7);
      f.put('desk', 0, -0.19, 0.667);
      f.put('form', 0.1, 0.823, 0.74);
      s.aim(0.19 + 0.198 * u, 1.237, 0.108, 2.681 - 0.615 * u, 18, 9);
      break;
    case 'a-last-train':
      s.night(0.58);
      for (let i = -1; i <= 1; i++) s.put('nineRails', 0, 0, 10 * i, 90);
      for (let i = 0; i < 12; i++) {
        const z = -9 + 9.5 * u - i * 0.879;
        for (const d of sides)
          f.put('burst', d * (0.437 + Math.sin(i) * 0.381), 0.038, z, 17 * i, 0.61 + 0.265 * Math.cos(i));
      }
      s.aim(0, 0.841, -4.74 + 3 * e, 7.643, 9 - 11 * u, 15);
      break;
    case 'a-luggage':
      s.night(0.584);
      s.box(0, 1.231, -0.764, 3, 2.417, 0.214, wine);
      s.box(0, 2.033, -0.073, 3, 0.094, 1.043, bronze);
      for (let i = -2; i <= 2; i++) s.box(0.54 * i, 2.24, 0, 0.459, 0.357, 0.535, i % 2 ? bronze : navy);
      f.actor('soma', 0.106, 0, -0.26, 3, { face: 'socket', left: [-0.317, 1.074, 0.429], nod: 21 * e });
      f.actor('child', -0.157, 0, 0.086, 11, { size: 0.627, nod: -18 + 17 * e });
      for (const d of sides) s.box((0.948 - 0.349 * e) * d, 1.201, 0.611, 0.929, 2.414, 0.104, navy);
      s.aim(0, 1.165, 0.083, 2.678 - 0.718 * u, -5 + 8 * e, 3);
      break;
    case 'a-doors':
      f.set('liner', 0, 0.831, -1.86, 1.17);
      for (let i = 0; i < 3; i++) s.box(0.661 + i * 0.721, 1.021, -0.041, 0.697, 2.036, 0.109, navy, 0, 14, 0, -7);
      f.actor('orris', -0.664, -0.394, 0.458, 69, {
        lean: 19,
        nod: 19,
        right: [0.232, 0.77, 0.523],
        left: [-0.129, 1.128, 0.518],
      });
      f.line([-0.071, 0.376, 0.402], [0.213, 0.339, 0.041], 0.028, steel);
      s.box(0.352, 0.311, 0.041, 0.306, 0.312, 0.091, bronze);
      s.box(-0.067, 0.366, 0.419, 0.102, 0.112, 0.247, red, 0, -39, 0, 521 * u);
      s.aim(-0.188, 0.774 - 0.263 * e, 0.417, 2.437 - 1.227 * u, -22, 21);
      break;
    case 'a-boundaries':
      f.desktop();
      s.box(0, 1.016, 0.011, 1.621, 0.021, 0.907, paper);
      for (let j = -2; j <= 2; j++) {
        const x = j * 0.291;
        for (const d of sides) {
          s.box(x + d * 0.101, 1.031, 0.075, 0.012, 0.009, 0.212, green);
          s.box(x, 1.031, 0.075 + d * 0.104, 0.202, 0.009, 0.009, green);
        }
      }
      f.actor('june', 0, 0.793, -0.623, 0, { right: [-0.167 + 0.597 * e, 0.306, 0.611], left: [-0.379, 0.309, 0.329] });
      f.put('satellite', 1.151, 1.081, 0.241, 30, 0.529);
      s.aim(-0.117 + 0.281 * u, 1.211, -0.02, 2.323 - 0.443 * u, 26, 36);
      break;
    case 'a-blind-spot':
      s.box(0, 0.921, -0.663, 13, 1.842, 0.625, ivory);
      for (let j = -3; j <= 3; j++) {
        f.put('satellite', j * 1.643, 2.032, -0.628, -19 + 24 * e, 0.664, 16);
        s.box(j * 1.643, 0.219, 1.238, 1.294, 0.489, 1.373, ivory);
      }
      for (const d of sides) {
        s.box(0, 0.08, -4.047 + 2.013 * d, 4, 0.101, 0.049, gold, 0.7);
        s.box(2 * d, 0.08, -4.047, 0.049, 0.101, 4, gold, 0.7);
      }
      s.aim(-1.124 + 2.361 * u, 1.279, -0.773, 7.613, 58 - 11 * u, 29);
      break;
    case 'a-five-eyes':
      s.night(0.83);
      f.put('planet', 0, -3.6, -13, -17 + 3 * u, 7.1, 0, 11);
      for (let i = -2; i <= 2; i++)
        f.put(
          'satellite',
          i * (1.673 + 0.694 * e),
          2.421 + 0.431 * i + 0.21 * u,
          -1.6 * i - 1.82 * u,
          19 - 12 * e,
          1,
          9 * beat,
          i * 8 + 11 * u
        );
      s.aim(-0.624 + 0.617 * u, 2.352, 0, 7.87 - 0.721 * u, 7 + 13 * u, 3);
      break;
    case 'a-first-pass':
    case 'a-second-pass': {
      const second = s.art === 'a-second-pass';
      s.box(0, 0.057, 0, 25, 0.087, 19, second ? bronze : steel);
      for (const d of sides) {
        s.box(d * 5, 0.115, 0, 0.254, 0.034, 10.23, black);
        s.box(0, 0.115, 5 * d, 10.24, 0.034, 0.251, black);
        for (const k of sides) s.box(5 * d, 0.276, 5 * k, 0.174, 0.394, 0.172, gold);
      }
      if (second) for (let i = -1; i <= 1; i++) s.put('nineRails', 10 * i, 0.102, -6.923);
      s.put('rbFilm_sunday', second ? -0.129 + 0.197 * e : 0, 0.11, 0, second ? 16 : -7, 0.584);
      s.box(0, 0.16, -5.1 + 10.2 * u, 10.2, 0.01, 0.025, azure, 0.485);
      for (let j = 0; j < 3; j++)
        f.put('ripple', 1.27, 1.974 + 0.697 * ((u + 0.332 * j) % 1), -0.731, 0, 0.075 + 0.133 * ((u + 0.332 * j) % 1));
      s.aim(
        second ? -1 + u : 0.311 * u,
        1.076,
        0,
        second ? 14.6 - 4.23 * u : 18.2 - 2.59 * u,
        second ? 31 - 7 * u : -7,
        second ? 36 : 86
      );
      break;
    }
    case '22':
      f.desktop();
      f.actor('june', -0.814, 0.507, 0.792, 141 - 21 * e);
      for (const d of sides) {
        s.box(d * 0.664, 1.631, -0.183, 1.323, 1.203, 0.098, gold);
        s.box(d * 0.664, 1.631, -0.11, 1.246, 1.111, 0.074, navy);
        s.put('rbFilm_sunday', d * 0.669, 1.288, 0.159, 7 * d, 0.139 + 0.048 * e);
      }
      s.aim(0.163, 1.676, 0.133, 2.949 - 0.591 * u, -14, 8);
      break;
    case '23':
      s.put('rbFilm_sunday', 0, 0, -1.67);
      f.actor('june', 1.502 - 0.669 * e, 0.543, 0.721, -127 + 14 * e);
      f.put('desk', -0.781, -0.12, 0.76);
      for (const d of sides) f.put('egg', -0.814 + 0.529 * d, 0.88, 0.77);
      f.put('form', -0.842, 0.879, 0.911, -16);
      s.aim(-0.041, 1.376, 0.172, 4.987 - 0.521 * u, -24 + 8 * u, 11);
      break;
  }
}

function votes(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  switch (s.art) {
    case 'a-menu':
      f.desktop();
      f.actor('orris', 0, 0, -0.62, 0, {
        nod: 27,
        lean: 9,
        right: [0.08 + 0.141 * e, 1.207, 0.529],
        left: [-0.211, 1.128, 0.468],
      });
      f.put('form', 0.044, 1.015, 0.044, 0, 1.259);
      f.line([0.081 + 0.141 * e, 1.213, -0.086], [-0.014 + 0.121 * e, 1.041, 0.078 + 0.051 * beat], 0.017, bronze);
      s.aim(0.041, 1.35, -0.081, 1.839 - 0.361 * u, 37, 22);
      break;
    case 'a-seating':
      f.put('ripple', 0, 0.058, 0, 0, 5.762);
      for (let i = 0; i < 24; i++) {
        const a = i * 15 * rad;
        f.put('pot', 4.237 * Math.sin(a), 0.041, 4.237 * Math.cos(a), 0, 1.813);
        s.box(5.159 * Math.sin(a), 0.421, 5.159 * Math.cos(a), 0.634, 0.861, 0.531, ivory, 0, 15 * i);
      }
      s.box(0, 5, 0, 0.144, 10, 0.144, amber, 0.81);
      for (let j = -2; j <= 2; j++)
        for (let k = -2; k <= 2; k++) if (k !== 0 || j !== 0) f.put('pot', j * 1.08, 0.031, k * 1.08, 0, 1.768);
      for (let i = 0; i < 3; i++)
        f.put('ripple', 0, 0.071 + ((u + i * 0.333) % 1) * 0.781, 0, 0.05, 1.227 + 0.121 * beat);
      s.aim(0, 0.667, 0, 14.702 - 2.231 * u, 19 + 17 * u, 57);
      break;
    case 'a-draw':
      f.put('dome');
      f.actor('orris', 0, 0, 0, 0, {
        left: [-0.117 - 0.259 * e, 1.348, 0.387],
        right: [0.117 + 0.259 * e, 1.348, 0.387],
        nod: 17,
      });
      for (const d of sides)
        s.box((0.088 + 0.258 * e) * d, 1.362, 0.488, 0.171, 0.281, 0.029, paper, 0, 0, 0, d * e * 13);
      for (let j = 0; j < 14; j++)
        s.box(
          0.661 * Math.sin(j),
          0.325 + ((j * 0.771 + 1.987 - ((t * 0.647) % 1)) % 1),
          0.371 + 0.231 * Math.cos(j),
          0.117,
          0.124,
          0.008,
          paper,
          0,
          t * 97 + j * 17,
          j * 55
        );
      s.aim(0, 1.379 - 0.333 * e, 0.426, 1.517 + 0.354 * u, 13, -11);
      break;
    case 'a-paper-bird':
      f.actor('orris', 0, 0, 0, 0, {
        nod: 21,
        look: 12,
        right: [0.341 - 0.069 * e, 1.474 - 0.13 * e, 0.384 - 0.15 * e],
      });
      f.put('bird', 0.207 - 0.096 * e, 1.467 - 0.169 * e, 0.461 - 0.211 * e, -42, 1.079, 11, -8);
      s.aim(0.164, 1.446 - 0.083 * e, 0.216, 0.901 - 0.17 * u, 17, 11);
      break;
    case 'a-mast':
      for (const d of sides) f.set('sunwell', 5.23 * d, 0, -6, 0.631);
      s.box(0, 3.244, -4, 1.417, 6.482, 1.443, ivory);
      s.box(0, 6.514, -4, 1.644, 0.206, 1.553, gold);
      s.box(1.529 * (1 - e), 9.629 - 1.512 * e, -4, 0.794, 3, 0.816, ivory);
      s.box(1.529 * (1 - e), 11.311 - 1.512 * e, -4, 0.31, 0.443, 0.307, amber, 0.874);
      for (const d of sides) {
        f.line([2.072 * d, 0.143, -3.583], [0.72 * d, 5.662, -3.583], 0.227, gold);
        s.box(d * 0.437, 3.256, -3.254, 0.067, 6.39, 0.074, amber, 0.753);
        s.box(d * 0.247 + 1.529 * (1 - e), 9.629 - 1.512 * e, -3.551, 0.058, 2.751, 0.057, gold);
      }
      for (let i = 0; i < 5; i++) s.box(0, 0.777 + i * 0.956, -4, 1.726, 0.106, 1.626, bronze);
      s.box(5.019, 5.917, -4.851, 0.283, 11.82, 0.368, navy);
      s.box(3.491, 11.766, -4.573, 7.31, 0.359, 0.689, bronze);
      f.line([1.529 * (1 - e), 11.651, -4.373], [1.529 * (1 - e), 11.411 - 1.512 * e, -4], 0.055, steel);
      f.actor('june', 2, 0.418, 1.479, 201, { left: [-0.149, 0.391, 0.517] });
      s.aim(0.827, 4.374 + 0.721 * e, -3.144, 14.1 + u, 23, -11, 46);
      break;
    case 'a-silent':
      s.box(0, 3.073, -1.1, 7.214, 4.212, 0.172, gold);
      s.box(0, 3.073, -0.994, 7, 4, 0.089, ivory, 0.284);
      s.put('rbFilm_sunday', 0, 1.617, -0.269, 5, 0.767);
      for (const d of sides) f.put('fan', d * 4.249, 3.127, -1.007, 0, 0.62);
      for (let i = -2; i <= 2; i++)
        s.box(0.196 * i, 3.015, 0.913, 0.158, 0.048 + 0.142 * Math.abs(Math.sin(11 * t + i)), 0.041, amber, 0.74);
      f.crowd(0, 2.1, 13, 180);
      s.aim(0, 2.77, 0, 7.639 - 1.08 * u, 13 - 7 * u, 4);
      break;
    case 'a-vote':
      f.put('dome');
      f.actor('orris', 0, 0, 0, 0, { face: 'split', nod: 15, look: -23 * e, right: [0.188, 1.233, 0.293] });
      f.put('form', 0.165, 1.155, 0.369, -15, 1, 72);
      for (let i = -5; i <= 5; i++)
        s.box(
          0.48 * i,
          1.873,
          -1.617,
          0.169,
          0.563,
          0.117,
          i + 5 <= 11 * u ? green : navy,
          0.183 + 0.631 * smooth(u, (i + 5) / 12, (i + 6) / 12)
        );
      s.aim(0.033, 1.417, 0.179, 3.533 - 0.921 * u, -19 + 11 * u, 7);
      break;
    case 'a-receivers':
      f.desktop();
      f.actor('orris', -0.836, 0, -0.533, 41, { right: [0.226, 1.188, 0.588], nod: 16 });
      s.box(-0.32 + 0.62 * e, 1.168, 0, 0.611, 0.163, 0.498, ivory);
      f.put('form', -0.32 + 0.62 * e, 1.253, 0.01);
      f.put('stamp', -0.271 + 0.62 * e, 1.277, 0.079);
      for (const d of sides) {
        f.put('claw', 0.503 + 0.29 * (1 - e), 1.133, d * 0.16, -91);
        f.line([1.402, 1.179, d * 0.209], [0.503 + 0.29 * (1 - e), 1.133, d * 0.16], 0.08, steel);
      }
      s.aim(-0.171 + 0.283 * u, 1.242, 0.064, 1.697 - 0.277 * u, 24, 28);
      break;
    case 'a-salute':
    case 'a-half': {
      const offer = s.art === 'a-half';
      f.put('arcade', 1.9, 0, -9.7);
      for (let j = -2; j <= 2; j++)
        f.put('delta', j * 2.119 + 2.82 * e, 3.51 + Math.abs(j) * 0.218, -7 + 4 * u, 32 * e, 0.786, 2 * beat, -34 * e);
      if (offer) {
        f.put('porcelain', -0.119, 1.481 + 0.141 * e, 0.043 + 0.135 * e, -16 + 17 * u, 1.632);
        f.put('hand', 0.011, 1.086 + 0.141 * e, 0.098 + 0.135 * e, 11, 1.598);
        s.aim(0.133, 1.61, 0.044, 1.671 - 0.25 * u, -9, -11);
      } else {
        for (const d of sides) s.put('unit:aurelia:scout', 2.84 * d, 0.013, -2 + 1.87 * u, 31 * d * e, 1.97);
        for (let j = 0; j < 29; j++)
          s.box(
            4.1 * Math.sin(j * 5),
            (j * 0.819 + 7 - ((t * 0.679) % 5)) % 5,
            Math.cos(j) * 2,
            0.071,
            0.137,
            0.011,
            gold,
            0.174,
            71 * t + j * 9,
            43 * j
          );
        s.aim(0.157, 2.648, -1.623, 8.464, 9 - 8 * u, -11);
      }
      break;
    }
  }
}

function hearings(f: Take) {
  const { stage: s, u, e, beat } = f;
  if (s.id === 'aurelia-07' || s.art === 'a-half') return votes(f);
  switch (s.art) {
    case 'a-cradles':
      f.set('cradle', 0, 0, -1, 0.817);
      for (const d of sides) {
        f.line([d * 2.14, 1.669 + 2.61 * e, 2.214], [d * 0.629, 6.21 + 2.61 * e, 2.215], 0.052, bronze);
        s.box(7.81 * d, 0.078, -1, 4.441, 0.136, 3.783, navy);
      }
      s.put('unit:aurelia:skimmer', 0, 6.146 + 2.61 * e, 2.214, -37, 1.781);
      s.box(0, 1.594 + 2.61 * e, 2.21, 4.4, 0.526, 1.651, gold);
      s.aim(0.14, 3.111 + 1.541 * e, 0.56, 13.104 - 1.921 * u, -36 + 19 * u, 17);
      break;
    case 'a-collateral':
      f.desktop();
      s.box(0, 1.489, 0, 0.063, 0.936, 0.08, bronze);
      s.box(0, 1.752, 0, 1.626, 0.046, 0.046, gold, 0, 0, 0, 6 - 12 * e);
      for (const d of sides) {
        const height = 1.237 + 0.082 * d * (1 - 2 * e);
        s.box(0.635 * d, height, 0, 0.691, 0.026, 0.555, gold);
        for (const b of sides)
          f.line([0.635 * d, height + 0.503, 0], [0.635 * d + b * 0.309, height, 0], 0.012, bronze);
        if (d === 1)
          for (let i = 0; i < 4; i++)
            f.put('mask', 0.636, height + 0.089 + i * 0.077 + (i === 3 ? 0.28 * (1 - e) : 0), 0, i * 9, 0.597, -90);
      }
      s.aim(0.421, 1.428, 0.056, 1.774 - 0.381 * e, 17, 18);
      break;
    case 'a-order':
      f.desktop();
      f.put('form', 0, 1.006, 0, 0, 1.38);
      for (const d of sides) {
        f.signature(0, 0.126 + 0.05 * d, 1.026);
        f.put('ripple', 0.124 * d * (1 - e), 1.116, 0.115 + d * 0.053, 0, 0.096);
        f.line([d * 0.641, 1.412, -0.411], [0.124 * d * (1 - e), 1.116, 0.115 + 0.053 * d], 0.024, bronze);
      }
      for (let i = 0; i < 3; i++) s.box(-0.095, 1.025, -0.212 + i * 0.022, 0.112, 0.006, 0.011, azure);
      s.aim(0, 1.077, 0.061, 0.929 - 0.364 * e, 11, 59 + 14 * u);
      break;
    case 'a-inspector':
      f.desktop();
      f.put('form', 0, 1.01, 0, 0, 1.641);
      s.box(-0.049, 1.029, -0.084, 0.327, 0.016, 0.284, navy);
      f.put('soma', -0.049, 1.072, 0.045, 0, 0.124, -90);
      f.put('cap', -0.049, 1.072, -0.176, 0, 0.124, -90);
      s.box(0, 1.041, 0.158, 0.287, 0.013, 0.03, red);
      f.line([0.281, 1.039, 0.131], [0.49, 1.197 - 0.111 * e, 0.39], 0.023, gold);
      s.aim(-0.047, 1.046, -0.044, 0.764 - 0.246 * u, -8, 65);
      break;
    case 'a-nature':
      f.desktop();
      f.weather(0, -3);
      f.put('form', 0, 1.007, 0, 0, 1.344);
      f.put('fan', 0.094, 1.221, -0.251, 0, 0.173, 0, 27 * beat);
      for (let i = 0; i < 6; i++) f.put('burst', -0.31 + 0.094 * i, 1.024, 0.071, 17 * i, 0.125);
      s.aim(0.011, 1.121, 0.014, 0.858 - 0.107 * u, 29 - 21 * u, 33);
      break;
    case 'a-evidence':
      f.desktop();
      f.put('photo', -0.212, 1.006, 0.033);
      f.put('form', 0.283, 1.005 + 0.158 * (1 - smooth(u, 0, 0.42)), 0.039);
      for (const d of sides) f.signature(0.282, 0.167 + d * 0.032, 1.018 + 0.158 * (1 - smooth(u, 0, 0.42)));
      f.put('glove', 0.423 + 0.137 * e, 1.094 + 0.173 * (1 - e), 0.097, -96);
      s.box(0, 1.061, -0.298 + 0.591 * smooth(u, 0.401, 1), 1.107, 0.014, 0.022, azure, 0.99);
      s.aim(-0.077 + 0.13 * u, 1.037, 0.034, 1.072 - 0.117 * u, -7, 62);
      break;
    case 'a-report':
      s.night(0.671);
      f.weather();
      for (let i = -3; i <= 3; i++) {
        const x = 1.42 * i;
        s.box(x, 0.772, -0.2, 1.154, 1.591, 0.569, navy);
        s.box(x, 1.251, 0.109, 1.119, 0.634, 0.119, gold);
        s.box(x, 1.251, 0.171, 1.029, 0.528, 0.041, black);
        f.put('photo', x - 0.181, 1.26, 0.204, 0, 1, 90);
        f.put('form', x + 0.31, 1.251, 0.204, 0, 0.878, 90);
        s.box(x, 0.65, 0.146, 0.49, 0.045, 0.039, azure, 0.28 + 0.47 * smooth(u, 0.1 * i, 0.1 * i + 0.2));
      }
      s.aim(-1.243 + 2.176 * u, 1.132, 0, 2.994, -42 + 6 * u, 11);
      break;
    case '24': {
      const lean = 6 + 14 * e;
      f.desktop();
      f.actor('director', 0, 0, -0.763, 0, {
        lean,
        nod: 6,
        mic: 0,
        right: [0.371, 1.054, 0.432],
        left: [-0.381, 1.066, 0.443],
      });
      f.line([0, 1.005, 0.104], [0, 1.377, 0.024], 0.031, steel);
      f.put('joint', 0, 1.399, 0.03, 0, 1.172);
      f.weather(0.07, -3);
      s.aim(0.012, 1.497, -0.106, 1.974 - 0.391 * u, 54 - 7 * u, 7);
      break;
    }
  }
}

function tide(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  s.night(0.476);
  if (s.art !== 'a-offer' && s.art !== 'a-view') f.water();
  switch (s.art) {
    case 'a-break':
      s.box(-5, 0.508, 0, 9, 0.968, 3.646, steel);
      for (let j = -2; j <= 2; j++)
        s.box(
          0.321,
          0.917 - e * (0.491 + 0.12 * j),
          0.671 * j,
          1.943,
          0.374,
          0.659,
          steel,
          0,
          3 * j,
          7 * j,
          -e * (27 + 5 * j)
        );
      s.put('rbFilm_pickup', -2.543 + 1.672 * e, 1 - 0.223 * e, -0.17, 0, 0.886, 0, -14 * e);
      s.put('rbFilm_skimmer', -3.471 + 4.282 * u, 0.254 - 0.149 * e, 2.609, 0, 0.643);
      s.aim(-0.914 + u, 1.281, 1, 7.964 - 0.719 * u, -34 + 16 * u, 17);
      break;
    case 'a-bell': {
      const z = -3.6 + 7 * u;
      s.put('rbFilm_skimmer', 0, 0.025 + 0.051 * beat, z, -90, 0.713);
      s.box(-1.031, 0.754 + 0.051 * beat, z - 0.233, 0.963, 0.151, 1.053, bronze);
      s.put('zFilm_case', -1.118, 0.834 + 0.051 * beat, z - 0.213, 0, 0.819);
      for (const d of sides) {
        f.line([1.21 * d, 0.091, z - 0.81], [2.497 * d, 0.073, z - 7.84], 0.172, ivory, 0.39);
        for (let j = -3; j <= 3; j++) s.box(4.509 * d, 0.316, j * 3, 0.276, 0.52, 0.314, red, 0.264);
      }
      s.aim(-0.699, 0.875, z, 4.489 - 0.697 * u, 31 + 18 * u, 14);
      break;
    }
    case 'a-roof':
      s.box(0, 0.157, 0, 8, 0.314, 29, navy);
      for (let j = -2; j <= 2; j++) f.set('shelter', 0, 0.329, 3.527 * j, 0.507);
      for (const d of sides) f.put('fan', 3.853 * d, 2.47, 9.067, 0, 0.746, 0, t * 232 * d);
      f.crowd(0, 2.978, 9);
      f.crowd(0.316, -0.83, 7);
      s.aim(0, 1.978, 4 - 3.314 * e, 10.579 - 0.921 * u, -9 + 11 * u, 4);
      break;
    case 'a-reflection':
    case 'a-hole':
    case 'a-bird': {
      const bird = s.art === 'a-bird',
        wide = s.art === 'a-reflection';
      s.box(0, 0.146, 0, 7.51, 0.308, 8, navy);
      if (!wide) f.put('nest', 0, 0.305, 0);
      for (const d of sides) f.set('shelter', 0, 0.305, d * 2.871, 0.483);
      if (wide) {
        s.put('rbFilm_skimmer', -0.916 + 0.949 * u, 0, -1.811, 0, 1.362);
        f.put('nest', -0.714 + 1.293 * u, 1.468, 0.029, -12, 0.378, 0, 5);
        s.aim(0.047, 1.581, -0.174, 3.101 - 0.741 * u, 12 - 16 * u, 7);
        break;
      }
      if (bird) {
        const pop = smooth(u, 0.084, 0.541);
        if (pop > 0.06)
          f.put('gull', 0, 1.177 + 0.053 * pop, 0.317 + 0.191 * pop, 9 + 43 * smooth(u, 0.53, 0.91), pop, 11 * beat);
        s.put('zFilm_striker', 1.892 - 1.216 * e, 0.317, -0.459, -64, 0.657);
        s.put('zFilm_case', 0.843, 0.339 + 0.391 * smooth(u, 0.65, 1), -0.317, 0, 0.48);
      }
      s.aim(
        bird ? 0.029 + 0.511 * smooth(u, 0.653, 0.987) : 0,
        bird ? 1.218 - 0.331 * smooth(u, 0.653, 0.987) : 1.218,
        bird ? 0.441 - 0.458 * smooth(u, 0.653, 0.987) : 0.266,
        bird ? 0.681 - 0.103 * e + 1.692 * smooth(u, 0.653, 0.987) : 1.343 - 0.549 * u,
        bird ? 15 - 36 * smooth(u, 0.653, 0.987) : 7,
        bird ? 9 + 7 * smooth(u, 0.653, 0.987) : 7
      );
      break;
    }
    case 'a-offer':
      s.box(0, 2.154, -2, 16, 5, 0.151, black);
      f.put('desk', 0, 0, 0.283);
      f.actor('orris', 0, 0, -0.468, 0, { left: [-0.228, 1.589, 0.091], tilt: 3 + 7 * e, nod: 6 * beat });
      f.put('phone', -0.233, 1.663, -0.369, 76);
      f.cable([-0.212, 1.531, -0.358], [-0.856, 1.041, 0.328]);
      f.put('chair', 1.029, 0, 1.64, 193);
      s.aim(-0.291, 1.556, -0.17, 2.936 - 0.514 * u, 18, 6);
      break;
    case 'a-view':
      f.stageRoom();
      s.box(0, 1.539, -11, 32, 3, 0.273, gold, 0.207);
      f.actor('june', 0, 0.45, 0, 5 + 114 * e);
      f.put('phone', -0.546, 1.188, 0.229, 76);
      f.cable([-0.519, 1.037, 0.232], [-1.68, 0.349, 0.978]);
      s.aim(0.121 + 0.426 * e, 1.323, 0, 2.981 + 0.391 * u, -31 + 13 * u, 5);
      break;
  }
}

// The two lifts leave opposite halves of the nursery in the claims office.
// The same desk, phone and chair remain in place in both versions.
function landing(f: Take) {
  const { stage: s, u, e, beat } = f;
  switch (s.art) {
    case 'z-pots':
      f.glasshouse();
      for (const d of sides) {
        f.actor('fen', 0.592 * d, 0, 0.379 * d, -19 * d, { right: [0.259, 1.35 - 0.384 * e, 0.256], nod: 16 * e });
        f.line(
          [0.846 * d, 1.31 - 0.339 * e, 0.369 * d + 0.291],
          [0.995 * d, 1.678 - 0.339 * e, 0.368 * d + 0.264],
          0.032,
          bronze
        );
        for (let j = -4; j <= 4; j++) f.put('pot', 1.167 * d, 0.026, j * 0.618, 0, 1.326);
      }
      s.aim(0.813 - 0.547 * u, 0.612 + 0.27 * u, 0.36, 3.416 - 0.669 * u, 18, 4);
      break;
    case 'z-how-tall':
      f.glasshouse();
      f.actor('child', 0.491, 0, -0.618, -26, { size: 0.591, face: 'socket', nod: -11 * e });
      f.actor('child', -0.27, 0, 0, 0, { size: 0.669, right: [0.358, 1.024 + 0.854 * e, 0.364], nod: 7 - 31 * e });
      f.put('pot', -0.022, 0.701 + 0.574 * e, 0.31, 0, 0.832);
      s.aim(-0.087, 1.01 + 0.196 * e, 0.087, 2.503 - 0.384 * u, 14, 2);
      break;
    case 'z-sun-room':
      f.put('dome');
      f.actor('fen', 0, 0, 0, -11, { right: [0.527, 1.329 + 0.616 * e, 0.383], nod: -17 * e, look: 21 + 11 * u });
      f.put('pot', -0.731, 0.013, -0.614, 0, 1.45);
      s.aim(0.087, 1.419 + 0.129 * e, 0, 2.587 - 0.291 * u, -21, -14);
      break;
    case 'z-open-morning':
      f.glasshouse();
      f.put('chair', 0.381, 0, -1.16);
      f.actor('june', 0.921, 0.65, 0.011, -74 + 13 * e);
      f.actor('fen', -0.824, 0, 0, 57, {
        right: [0.181 + 0.468 * e, 1.435, 0.346],
        left: [-0.181 - 0.469 * e, 1.429, 0.346],
        nod: 7 * beat,
      });
      s.aim(0, 1.441, 0, 3.56 - 0.29 * u, -11 + 14 * u, 8);
      break;
    case 'z-tagged':
      f.stageRoom(true);
      f.put('chair', 1.777, 0, -4.409, -14);
      for (let i = -5; i <= 5; i++) {
        const x = i * 0.382;
        f.put('pot', x, 1.406, -5.531);
        s.box(x + 0.083, 1.512, -5.389, 0.101, 0.121, 0.016, bronze, 0, 21 * Math.sin(f.t * 4 + i), 0, 8 + 14 * beat);
      }
      s.aim(-1.218 + 2.347 * u, 1.597, -5.41, 1.434, 43, 13);
      break;
    case 'z-without-chin':
      s.night(0.704);
      f.put('booth');
      f.put('chinless', 0.114, 1.19 + 0.251 * e, 0.061, 11 - 19 * u, 1.04, 12 * beat);
      f.put('phone', -0.146, 1.32, 0.306, 48, 0.818);
      s.aim(0.031, 1.317, 0.164, 1.233 - 0.411 * u, -14 + 16 * u, 1);
      break;
    case 'z-blink': {
      f.put('arcade', 1.9, 0, -3);
      f.actor('june', 0.486, 0.389, -0.18, -42, { left: [-0.264, 0.69, 0.326] });
      f.actor('child', -0.485, 0, 0.171, 39, { size: 0.669, nod: 6 * beat });
      const blink = Math.pow(Math.max(0, Math.cos(11 * u)), 9);
      if (blink > 0.064) s.box(0.309, 1.389 + 0.028 * beat, 0.012, 0.147, 0.059 * blink, 0.039, black, 0, -42);
      for (const d of sides) {
        const k = smooth(u, 0.28 + 0.19 * d, 0.41 + 0.19 * d) * (1 - smooth(u, 0.51 + 0.19 * d, 0.65 + 0.19 * d));
        if (k > 0.01)
          s.box(-0.418 + 0.043 * d, 1.201, 0.258 - 0.036 * d, 0.084, 0.037 * k, 0.031, black, 0, 39 + d * 17);
      }
      s.aim(-0.128, 1.192, 0, 2.23 - 0.165 * e, 14 + 22 * u, 6);
      break;
    }
  }
}

function call(f: Take) {
  const { stage: s, u, e, beat } = f;
  const grief = s.art === 'z-hush' || s.art === 'z-passers',
    pause = s.art === 'z-hush',
    words = s.art === 'z-word-rain';
  s.night(0.647);
  f.put('arcade', 1.9, 0, -4.397);
  f.put('booth');
  f.actor('orris', 0, 0.088, 0, 0, {
    nod: grief ? 5 - 4 * u : 9 + 4 * beat,
    look: words ? -18 + 7 * e : 14 - 21 * e,
    left: [-0.235, 1.649, 0.136],
    right: [0.212, 1.313, 0.242],
  });
  f.put('phone', -0.215, 1.784, 0.121, 89);
  f.put('bird', 0.12, 1.401, 0.319, -42, 0.933, 11);
  f.cable([-0.223, 1.634, 0.116], [-0.431, 1.165, 0.499]);
  if (grief) {
    for (const d of sides)
      for (let i = -2; i <= 2; i++) {
        const x = d * (((i * 1.753 + u * 4.14 + 10) % 8) - 4);
        f.put('child', x, 0, -1.875 + 0.451 * d, d * 90, 0.774);
        f.put('mask', x, 1.384, -1.875 + 0.451 * d, d * 90, 0.774, beat * 8);
        s.box(x - 0.521 * d, 0.304, -1.875 + 0.451 * d, 0.349, 0.606, 0.397, bronze);
      }
    if (pause) s.aim(0.078, 1.37, 0.147, 1.171 + 0.252 * u, -17, 13);
    else s.aim(-0.157 + 0.387 * u, 1.248, 0.018, 5.106 - 0.453 * e, 9, 7);
  } else if (words) {
    f.weather(0, -1.7);
    s.aim(-0.068, 1.796, 0.102, 1.052 - 0.179 * u, -4 + 12 * u, 1);
  } else if (s.art === 'z-kite-line') {
    f.put('joint', -0.53, 1.273 + 0.424 * e, 0.793, 0, 0.392, 0, 89);
    f.put('hand', -0.54, 1.274 + 0.424 * e, 0.939, 181, 1);
    s.aim(-0.261, 1.667, 0.46, 1.562 - 0.229 * u, 18 - 11 * u, 12);
  } else s.aim(-0.083, 1.362, 0, 4.49 - 1.106 * u, -24 + 9 * u, 4);
}

function downpour(f: Take) {
  const { stage: s, u, e, t } = f;
  const light = s.art === 'z-watch-lights' || s.art === 'z-lower-streets',
    low = s.art === 'z-lower-streets',
    bay = s.art === 'z-showers';
  s.night(light ? 0.513 + 0.363 * e : bay ? 0.59 : 0.143);
  if (light) {
    for (let i = -3; i <= 3; i++)
      for (const d of sides) {
        const x = 3.631 * d,
          z = i * 2.467;
        s.box(x, 1.366, z, 2.473, 2.764, 2.164, navy);
        for (let j = 0; j < 3; j++) {
          const k = smooth(u, 0.052 * (i + 3) + j * 0.179, 0.173 + 0.052 * (i + 3) + j * 0.179);
          s.box(2.389 * d, 0.636 + 0.771 * j, z, 0.043, 0.331, 1.691, k > 0.2 ? amber : steel, 0.859 * k);
          s.box(x, 0.636 + 0.771 * j, z + 1.11, 1.846, 0.339, 0.043, k > 0.2 ? amber : steel, 0.859 * k);
        }
        s.box(
          1.98 * d,
          0.074,
          z,
          0.243,
          0.081,
          1.49,
          gold,
          0.933 * smooth(u, 0.063 * (i + 3), 0.157 + 0.063 * (i + 3))
        );
      }
    f.put('office', 0, 3.729, -8.61, 180, 0.644);
    f.actor('june', 0.52, 4.659, -5.684, 9, { size: 0.731, left: [-0.413, 0.733, 0.189] });
    f.put('phone', 0.263, 5.244, -5.501, 84, 0.61);
    if (low) s.aim(0.416, 1.55, -2.876 + 1.672 * u, 14.974, -12 + 6 * u, 53);
    else s.aim(0.117, 3.913 + 0.619 * e, -5.53, 10.633 - 2.234 * u, 4, -5);
    return;
  }
  f.water();
  for (let i = 0; i < 11; i++) {
    const a = i * 0.231,
      x = -7.6 * Math.cos(a),
      z = -7.6 * Math.sin(a);
    s.box(x, 0.149, z, 1.783, 0.304, 2.673, steel, 0, -a / rad - 90);
    s.box(x, 0.417, z, 0.163, 0.282, 0.162, amber, 0.68);
  }
  for (let i = 0; i < 21; i++) {
    const x = 2.812 * Math.sin(i * 3.314) + 2.81 - 4.12 * u,
      z = -2.277 + 2.616 * Math.cos(i * 4.432);
    f.put('ripple', x, 0.057, z, 0, 0.09 + ((i * 0.347 + t * 0.52) % 1) * 0.431);
  }
  f.weather(2.41 - 4.12 * u, -2.69);
  for (const d of sides)
    f.line(
      [3.471 + 1.112 * d, 0.092, 1.173 - 1.613 * u],
      [5.873 + 1.112 * d, 0.092, 5.319 - 1.614 * u],
      0.075,
      ivory,
      0.332
    );
  if (bay) s.aim(1.36 - 2.4 * u, 0.058, -1.232, 14.083, -16, 32);
  else s.aim(0.161, 0, -2.174, 20.891 - 4.517 * u, 17 - 11 * u, 75);
}

function claims(f: Take) {
  const { stage: s, u, e, t, beat } = f;
  switch (s.art) {
    case 'z-kite-booth':
    case 'z-kite-line':
    case 'z-word-rain':
    case 'z-hush':
    case 'z-passers':
      return call(f);
    case 'z-rainfall':
    case 'z-showers':
    case 'z-watch-lights':
    case 'z-lower-streets':
      return downpour(f);
    case 'z-overhang':
      s.night(0.37);
      s.box(0, 1.749, -8, 23, 3.46, 13, navy);
      f.put('office', 0, 4.304, -0.971, 180);
      for (const d of sides) f.line([d * 4, 1.09, -2], [4 * d, 4.25, 4.518], 0.21, gold);
      for (let j = -6; j <= 6; j++) f.put('pot', j * 0.581, 5.71, 4.571, 0, 1.374);
      f.actor('june', 2.616 - 0.981 * e, 5.851, 3.781, -18);
      s.aim(0.811, 5.276, 1.729, 16.166 - 1.542 * u, 23 - 9 * u, -9);
      break;
    case 'z-kept-room':
      f.stageRoom(true);
      f.put('chair', 1.947, 0, -4.65, -17);
      f.actor('june', 0.016, 0.356, 1.015 - 4.857 * e, 164 + 8 * e);
      for (const d of sides) s.box(d * (1.682 + e), 1.898, 2.222, 2.656, 3.801, 0.137, navy);
      s.aim(0.284, 1.623, -0.313 - 2.32 * u, 6.74, 7 - 7 * u, 9);
      break;
    case 'z-sea-line':
    case 'z-blue-hour': {
      const blue = s.art === 'z-blue-hour';
      s.night(blue ? 0.721 : 0.337);
      f.put('office');
      f.put('planet', 2.714 - 3.84 * u, 1.47 + 1.931 * u, -13, -13 + 6 * u, 6.543, 0, 24);
      f.put('pot', 0.687, 1.405, -5.591, 0, 1.501);
      if (blue) f.put('chair', 1.617, 0, -4.87, -61);
      s.aim(1.326 - 0.641 * u, blue ? 2.118 : 2.813, -5.696, blue ? 3.421 : 2.62 - 0.631 * u, blue ? -34 : 9, 7);
      break;
    }
    case 'z-seed-call':
      f.desktop(true);
      f.actor('june', -0.878, 0.586, -0.644, 31, { right: [0.301, 0.664, 0.413] });
      f.actor('fen', 0.547, 0, -0.499, -11, {
        nod: 9 * beat,
        left: [-0.323, 1.011 + 0.251 * e, 0.391],
        right: [0.29, 1.011 + 0.251 * e, 0.396],
      });
      f.put('phone', -0.249, 1.421, -0.217, 78);
      s.box(0.489, 1.079 + 0.251 * e, -0.013, 0.943, 0.054, 0.426, bronze);
      for (let i = -1; i <= 1; i++) f.put('pot', 0.481 + 0.297 * i, 1.107 + 0.25 * e, 0);
      s.aim(0.037, 1.468, 0, 3.146 - 0.391 * u, 12, 13);
      break;
    case 'z-list':
      f.desktop(true);
      f.put('form', 0, 1.003, 0, 0, 1.134);
      f.put('phone', -0.38, 1.081, 0.015, 0, 1, -88);
      f.cable([-0.379, 1.075, -0.198], [-0.624, 1.079, 0.247], 0.038);
      f.put('hand', 0.136, 1.189, -0.15 + 0.262 * e, -13);
      f.line([0.171, 1.253, -0.144 + 0.262 * e], [0.073, 1.018, -0.078 + 0.269 * e], 0.018, gold);
      s.box(-0.072, 1.021, -0.064, 0.089, 0.013, 0.089, azure, 0, 45);
      f.line([-0.072, 1.021, -0.012], [-0.028, 1.027, 0.09], 0.006, navy);
      s.aim(-0.052, 1.054, -0.048 + 0.158 * e, 0.763 - 0.119 * u, -14, 56);
      break;
    case 'z-hands':
      f.desktop(true);
      f.actor('fen', 0, 0, -0.674, 0, { nod: 23, left: [-0.214, 1.398, 0.407], right: [0.361, 1.168, 0.423] });
      for (let i = -2; i <= 2; i++) {
        f.put('pot', 0.338 * i, 1, 0.076);
        f.put('claw', 0.338 * i, 1.201 + 0.034 * Math.sin(i + t), 0.132, 0, 0.561, -73);
      }
      f.put('form', 0, 1.111, -0.412, 0, 0.571, 79);
      s.aim(-0.166 + 0.243 * u, 1.383, 0, 2.24 - 0.259 * u, 19, 17);
      break;
    case 'z-listen-in':
      f.stageRoom(true);
      f.actor('june', 0, 0.344, -0.447, 0, { left: [-0.216, 0.741, 0.494] });
      f.put('phone', -0.133, 1.098, 0.149, 46);
      for (let j = -2; j <= 2; j++)
        f.actor('child', 0.463 * j, 0, 0.741 - 0.146 * Math.abs(j), 182 + 34 * j, {
          size: 0.594,
          face: j === 0 ? 'socket' : 'mask',
          nod: -6 - 11 * e,
        });
      s.aim(-0.11, 1.182, 0.159, 2.965 - 0.227 * u, 29, 24);
      break;
    case 'z-door-marks':
    case 'z-recognized':
    case 'z-taller': {
      const tall = s.art === 'z-taller',
        known = s.art === 'z-recognized';
      s.box(0, 1.571, -0.474, 6, 3.131, 0.264, navy);
      s.box(0.21, 1.548, -0.317, 0.219, 3.043, 0.09, ivory);
      for (let i = 0; i < 12; i++)
        s.box(0.224, 1.02 + 0.043 * i, -0.259, 0.095 + 0.03 * (i % 3), 0.011, 0.014, i % 2 ? bronze : azure);
      if (!known)
        f.actor('child', -0.016, 0, 0.036, 33, { size: 0.636, nod: -9 - 27 * e, right: [0.257, 1.514, 0.187] });
      if (!tall) {
        f.actor('june', 0.811, 0.53, 0.133, -29 - 29 * e, {
          right: [0.256, 0.61, 0.431],
          left: [-0.534, 0.841, 0.073],
          lean: known ? 9 - 9 * e : 5,
        });
        f.line([0.231, 1.521, -0.246], [0.431, 1.421 + 0.119 * e, -0.026], 0.023, gold);
      }
      if (known) f.put('phone', 0.636, 1.409, 0.372, 77);
      if (tall) f.put('phone', 0.184, 1.073, 0.071, -41, 0.793);
      s.aim(
        known ? 0.744 : 0.14,
        known ? 1.473 : 1.18 + 0.158 * e,
        0,
        tall ? 1.393 : known ? 1.68 - 0.294 * u : 1.443,
        known ? 29 : 11,
        7
      );
      break;
    }
    case 'z-paper':
    case 'z-file': {
      const file = s.art === 'z-file';
      f.desktop(true);
      f.actor('june', 0, 0.734, -0.711, 0, { right: [0.251, 0.481, 0.521], left: [-0.316, 0.786, 0.245] });
      f.put('phone', -0.313, 1.593, -0.431, 82);
      if (file) f.put('ripple', 0, 1.011, 0, 0, 0.527);
      f.put('form', 0.354 - 0.316 * e, 1.033 + 0.152 * (1 - e), -0.238 + 0.279 * e, -21 * (1 - e), 1.168, 18 * (1 - e));
      s.aim(0.147, 1.167, -0.079, file ? 1.937 - 0.484 * u : 1.671, -19, file ? 68 : 23);
      break;
    }
    case 'z-lost-world': {
      s.night(0.798);
      f.put('planet', 0.019, 2.368, -4, -16 + 8 * u, 2.316);
      const scar: V = [0.123, 2.987, -1.739];
      f.line(scar, [-0.61, 3.818, -2.284], 0.054, amber, 0.792);
      f.line(scar, [0.948, 3.559, -2.191], 0.041, amber, 0.735);
      f.line(scar, [0.014, 2.041, -1.681], 0.037, amber, 0.637);
      f.put('bird', -0.438, 1.271, 0.261, 42, 1.346);
      s.box(0, 1.2, 0.281, 3.582, 0.141, 0.697, navy);
      for (const d of sides) s.box(d * 1.081, 2.512, 0.259, 0.137, 2.606, 0.114, bronze);
      s.aim(-0.131, 1.913 + 0.16 * e, -0.116, 2.607 - 0.334 * u, -6, 2);
      break;
    }
    case 'z-owner':
    case 'z-unclaimed': {
      const other = s.art === 'z-unclaimed';
      f.put('desk');
      f.put('form', 0, 1.005, 0, 0, 1.217);
      const tip: V = [0.04 + 0.174 * e, 1.027 + 0.117 * e, 0.178];
      f.line(tip, [tip[0] + 0.085, tip[1] + 0.184, 0.051], 0.012, black);
      f.line([tip[0] + 0.014, tip[1] + 0.029, 0.16], [tip[0] + 0.148, tip[1] + 0.32, -0.043], 0.024, gold);
      s.aim(0.016, 1.03, 0.169, 0.366 + 0.117 * e, other ? -26 : 12, other ? 33 : 65);
      break;
    }
    case 'z-see':
    case 'z-turn': {
      const outside = s.art === 'z-see';
      f.desktop(true);
      f.put('chair', 1.674, 0, -4.73, -38);
      f.actor('june', 0.046, 0.456, -1.119, 7 + 139 * e, { left: [-0.371, 0.654, 0.329] });
      f.put('phone', -0.238 + 0.741 * e, 1.225, -0.807 - 0.451 * e, 72 + 88 * e);
      f.cable([-0.238 + 0.741 * e, 1.071, -0.807 - 0.451 * e], [-0.993, 1.031, 0.023], 0.073 + 0.098 * e);
      if (outside) s.aim(0.14, 1.32, -1.247, 5.439, -171, 4, 18);
      else s.aim(0.101 + 0.546 * e, 1.301, -1.283, 3.063 + 0.491 * u, 33, 14);
      break;
    }
    case 'z-long-cord':
    case 'z-green-seat': {
      const top = s.art === 'z-green-seat';
      f.desktop(true);
      f.put('chair', 1.681, 0, -4.538, 15);
      const x = 0.354 + 1.306 * e,
        z = -1.439 - 3.047 * e;
      f.actor('june', x, 0.657 - 0.189 * e, z, 39 - 17 * e, { size: 0.673, left: [-0.354, 0.673, 0.239] });
      f.put('phone', x - 0.183, 1.219 - 0.182 * e, z + 0.189, 91, 0.809);
      f.cable([0.647, 1.049, -0.349], [x - 0.191, 1.074 - 0.174 * e, z + 0.187], 0.84 - 0.526 * e);
      if (top) s.aim(1.218, 0.611, -3.412, 6.532 - 1.029 * e, 18, 74);
      else s.aim(0.993 + 0.243 * u, 0.673, -3.612, 4.53 - 0.731 * u, -36, 6);
      break;
    }
    case 'z-first-rain':
      s.night(0.538);
      f.weather();
      f.put('stairs', 0, 0, 1.338);
      f.put('delta', 0, 2.436, -4.667, 0, 2.724);
      for (let i = 0; i < 6; i++)
        if (u > 0.149 * i) s.box(i % 2 ? 0.138 : -0.138, 0.019, 1.719 + 0.347 * i, 0.116, 0.032, 0.236, navy);
      s.aim(0, 0.541, 1.396 + 0.961 * u, 4.225, -17, 8);
      break;
  }
}
