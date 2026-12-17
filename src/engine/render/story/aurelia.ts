import { roadVehicle } from './rustborn.js';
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
  receiver?: (wrist: V) => void;
  rightGrip?: (wrist: V) => void;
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
  wine: V = [0.46, 0.048, 0.089],
  paper: V = [1, 0.925, 0.731];
const sleeves: Record<Player, string> = {
  director: 'navy',
  founder: 'black',
  fen: 'olive',
  orris: 'black',
  child: 'white',
  soma: 'white',
  june: 'june',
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
  private atDesk = false;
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
  // Arm links are cast around +Z. Place the proximal bearing exactly at
  // the previous link's end even as the piston changes length.
  link(key: string, a: V, b: V) {
    const [x, y, z] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(x, y, z);
    if (length > 0.0001) this.put(key, ...a, Math.atan2(x, z) / rad, length, -Math.asin(y / length) / rad);
  }
  // A macro insert still has an elbow and a sleeve continuing past the
  // edge of the composition. The pinched object follows the fingertips.
  insert(hand: 'glove' | 'claw' | 'hand', wrist: V, yaw: number, edge: V, k = 1, roll = 0) {
    const elbow: V = [
      wrist[0] + (edge[0] - wrist[0]) * 0.424,
      wrist[1] + (edge[1] - wrist[1]) * 0.36,
      wrist[2] + (edge[2] - wrist[2]) * 0.424,
    ];
    const sleeve = hand === 'glove' ? 'navy' : hand === 'claw' ? 'white' : 'june';
    this.link(sleeve + 'Upper', edge, elbow);
    this.put('elbow', ...elbow, yaw, k);
    this.link(sleeve + 'Lower', elbow, wrist);
    this.put('elbow', ...wrist, yaw, 0.605 * k);
    this.put(hand, ...wrist, yaw, k, 0, roll);
  }
  actor(role: Player, x: number, y: number, z: number, yaw = 0, p: Acting = {}) {
    const june = role === 'june',
      k = p.size ?? 1,
      step = p.step ?? 0;
    const c = k * Math.cos(yaw * rad),
      h = k * Math.sin(yaw * rad),
      lean = rad * (p.lean ?? 0);
    const bob = (june ? 0.028 * this.beat : 0.011 * Math.abs(step)) * k;
    const place = (dx: number, dy: number, dz: number): V => [
      x + c * dx + h * dz,
      y + bob + dy * k,
      z + c * dz - h * dx,
    ];
    const spine = (height: number, dz = 0, dx = 0): V =>
      place(dx, height * Math.cos(lean) - dz * Math.sin(lean), height * Math.sin(lean) + dz * Math.cos(lean));
    const nod = (p.nod ?? 0) + (p.lean ?? 0) + 1.08 * Math.sin(this.t * 3.9);
    const look = yaw + (p.look ?? 0) + 1.44 * this.beat;
    if (june) {
      const origin = spine(-0.08);
      if (!p.left && !p.right && !p.look && !p.nod) {
        this.stage.put('legend:aurelia', ...origin, yaw, 0.526 * k, p.lean, p.tilt);
        return;
      }
      this.put('juneHull', ...origin, yaw, 0.526 * k, p.lean);
      this.put('juneHead', ...spine(1.82 * 0.526 - 0.08), look, 0.526 * k, nod, p.tilt);
    } else {
      this.put(role, x, y + bob, z, yaw, k, p.lean);
      this.put(p.face ?? faces[role], ...spine(1.78), look, k, nod, p.tilt);
      if (role === 'director' && (p.mic ?? 1) > 0.01)
        this.stage.fx('glow', ...spine(1.39, 0.269), 0.043 * k, p.mic ?? 0.81);
    }
    for (const d of sides) {
      const shoulderY = june ? 0.621 : 1.397;
      const shoulderX = d * (june ? 0.361 : 0.343);
      const shoulderZ = june ? 0.118 : 0.035;
      const shoulder = spine(shoulderY, shoulderZ, shoulderX);
      const goal = (d < 0 ? p.left : p.right) ?? [
        d * (june ? 0.445 : 0.379),
        (june ? 0.249 : 0.864) + 0.014 * this.beat,
        (june ? 0.382 : 0.198) - d * step * 0.31,
      ];
      // Solve each elbow in the leaning torso frame. Keep wrists, the
      // thumb and the elbow outside the coat and the wide rim of June's skirt.
      const wx = goal[0];
      const wy = goal[1] * Math.cos(lean) + goal[2] * Math.sin(lean);
      const wz = goal[2] * Math.cos(lean) - goal[1] * Math.sin(lean);
      const reach = wx * d;
      const front = june ? (wy < 0.46 ? 0.459 : 0.335) : wy > 1.5 ? 0.283 : 0.326;
      const clear = june ? 0.418 : 0.321;
      const sideClearance = june ? 0.157 : -0.194;
      const depth = Math.max(wz, front + (sideClearance - front) * smooth(reach, clear - 0.094, clear + 0.083));
      const wrist = spine(wy, depth, wx);
      if (this.atDesk && wrist[2] > -0.77) wrist[1] = Math.max(wrist[1], 1.102);
      if (d < 0) p.receiver?.(wrist);
      else p.rightGrip?.(wrist);
      // The elbow always folds away from the chest, including when the
      // hand crosses the centre line. Keep clearance for the crown fins.
      const ax = wx - shoulderX,
        ay = wy - shoulderY,
        az = depth - shoulderZ;
      const len = Math.hypot(ax, ay, az);
      const lift = Math.sqrt(Math.max(0.004, 0.335 ** 2 - 0.25 * len * len));
      const dot = (ax * d * 0.62 - ay * 0.76 - az * 0.12) / (len * len + 0.00001);
      const bx = d * 0.62 - ax * dot,
        by = -0.76 - ay * dot,
        bz = -0.12 - az * dot;
      const bend = lift / Math.max(0.1, Math.hypot(bx, by, bz));
      const ex = d * Math.max(june ? 0.441 : 0.37, (shoulderX + 0.5 * ax + bx * bend) * d);
      const ey = shoulderY + 0.5 * ay + by * bend;
      const ez = Math.max(june ? 0.148 : -0.11, shoulderZ + 0.5 * az + bz * bend);
      const elbow = spine(ey, ez, ex);
      if (this.atDesk && elbow[2] > -0.736) elbow[1] = Math.max(elbow[1], 1.107);
      this.put('elbow', ...shoulder, yaw, k);
      this.link(sleeves[role] + 'Upper', shoulder, elbow);
      this.link(sleeves[role] + 'Lower', elbow, wrist);
      this.put('elbow', ...elbow, yaw, k * 0.835);
      this.put(
        role === 'director' || role === 'soma' ? 'glove' : role === 'fen' ? 'claw' : 'hand',
        ...wrist,
        yaw + (Math.atan2(wx - ex, Math.max(0.155, depth - ez)) * 0.47) / rad,
        k,
        goal[1] > 1.56 ? -62 : goal[1] < 0.91 && !june ? 59 : 12
      );
      if (role === 'fen') {
        const ankle = place(0.137 * d, 0.091 + Math.max(0, -step * d) * 0.107, step * d * 0.311);
        const knee = place(0.134 * d, 0.426, 0.113 + 0.187 * step * d);
        this.link('oliveUpper', spine(0.738, 0, 0.139 * d), knee);
        this.link('oliveLower', knee, ankle);
        this.put('elbow', ...knee, yaw, k);
        this.put('boot', ...ankle, yaw, k, step * d * 13);
      }
    }
  }
  arcade(z: number) {
    for (const i of [-1, 0, 1]) this.set('arcade', 7.92 * i, 0, z - 1.73, 0.664, 0, true);
  }
  stageRoom(orbit = false) {
    this.put('office');
    // June's desk and the shared mask face the same optical board, with
    // its missing strip visible only after the mobile shell has left Kite.
    this.set(this.stage.id.startsWith('after-') ? 'board' : 'picture', -4.688, 0.017, -4.45, 0.347, 12, true);
    this.set('citrus', 4.647, 0, -4.771, 0.829, -7, true);
    if (orbit) {
      this.stage.night(0.59);
      this.stage.planet(2.9 - this.e, 2.44, -13, -8 + this.u * 7, 5, 0, -15);
    } else this.arcade(-4.68);
  }
  desktop(orbit = false) {
    this.atDesk = true;
    this.stageRoom(orbit);
    this.put('desk');
    this.stage.put('campaign_lamp_service_lit', -1.21, 1, -0.146, 13, 0.263);
  }
  weather(x = 0, z = 0) {
    this.stage.fx('rain', x, 0, z, 5.7, 0.92, 0.71, 0, -0.35);
  }
  water(h = 0.08, wave = 0) {
    this.stage.water(0, h, 0, 46, 37, 0, wave);
  }
  wake(x: number, y: number, z: number, length: number, w: number, seed = 0) {
    for (const d of sides) {
      this.stage.fx('trail', x + d * w, y, z, 0.099, 0.873, d * w, 0, length, seed + d + 1);
      this.stage.fx('spray', x + d * w, y, z, 0.336, 0.769, d * 0.329, 0.46, 1.95, seed + d + 4);
    }
  }
  glasshouse(dark = false) {
    this.put('dome');
    this.set('sunwell', 0, 0, -11.66, 0.851);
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
      s.planet(2.81, 3.03, -11, 12 * u, 4.14);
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
      s.fx('dust', -1.733, 1.48, -0.726, 1.963, 0.65, 3.04, 0.224, -0.43, 7);
      s.fx('spores', -0.935, 1.342, -0.38, 1.07, 0.74, 2.161, 0.636, -0.307, 14);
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
        s.fx('rain', 0, 0, -11.5, 5.0, 0.92, 0.71, 0, -0.35);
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
      f.insert('glove', [0.041, 1.342, 0.153 + 0.31 * e], 174, [0.631, 1.074, 0.736 + 0.31 * e], 1, 49);
      s.aim(0.037, 1.408, 0.29 * e, 0.779, -24 + 11 * e, 8);
      break;
    }
    case 'a-parachute': {
      s.night(0.53);
      const y = 10 - 3.73 * u;
      f.put('lectern', 0, y, 0, 11 + 9 * u, 1, 0, beat * 5);
      f.put('chute', 0, y, 0, 11 + 9 * u, 1, 0, beat * 5);
      s.put('harborBeaconLighthouse', -5.009, 0, -5.413, 0, 2.229);
      s.fx('mist', -0.39, y - 0.587, -4.61, 1.216, 0.263, 1.203, 0.213, -0.399);
      s.aim(0, y + 2.46, 0, 8.797 - u * 0.446, 26 - 16 * u, -31, 43);
      break;
    }
    case 'a-hymn':
      s.night(0.65);
      f.water(0.176);
      s.put('harborQuayWall', 0, -0.981, -0.695, 0, 0.786);
      f.put('lectern', 0, 0.193, 0, -12, 1, 0, 11);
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
      s.fx('ripple', -0.14, 0.202, 0, 0.872 + 0.483 * ((t * 0.517) % 1), 0.921);
      s.fx('mist', 0.376, 0.23, -2.116, 1.371, 0.47, 0.409, 0.086, 0.064);
      f.set('gateClock', -4, 0, -9, 0.68);
      s.aim(0.14, 0.884, 0, 3.17 - 0.295 * u, 27 - 22 * u, 8);
      break;
    case 'a-first-drop':
      s.night(0.56);
      f.weather();
      f.set('gateClock', -5, 0, -9, 0.63);
      f.actor('director', 0, 0, 0, -9, { left: [-0.28, 1.614 + 0.219 * e, 0.268], nod: 8 - 39 * e });
      s.fx('spray', 0.136, 1.83 - 0.416 * e, 0.643, 0.041, 0.671, 0, -0.183, 0);
      s.aim(0, 1.547 + 0.19 * e, 0, 1.842 - 0.214 * u, -32 + 8 * u, -12);
      break;
    case 'a-road-ends':
      s.night(0.52);
      f.water();
      f.weather();
      for (let i = 0; i < 6; i++) s.put('bridge_span_solid', -1.1 - i * 2.2, 0.71, 0, 90);
      s.put('bridgePierColumn', -2.471, -2.149, 0);
      s.put('campaign_sign_warning_shutter', -4.212, 1.2, -1.84, 71);
      s.fx('spray', 0.141, 0.103, -0.082, 0.673, 0.583, -0.238, 0.676, 0.059);
      for (let i = -4; i <= 4; i++)
        f.line([-0.24, 1.059, 0.591 * i], [0.53 + 0.231 * Math.sin(i), 0.769, 0.59 * i], 0.061, bronze);
      roadVehicle(s, 'suv', -2.293 + 1.213 * e, 1.2, 0, 0, 0.938, 0, -3 * e);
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
        f.wake(x, 0.119, z + 0.89, 6.72, 0.638, d * 13 + 24);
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
      f.insert('glove', [-0.502, 1.267, 1.199 - 0.462 * e], 180, [-1.5, 0.828, 1.827 - 0.462 * e]);
      f.put('fan', -1.148, 1.346, 0.417, 0, 0.694, 0, 39 * e);
      s.aim(-0.271, 1.442, 0.269, 2.39 - 0.472 * u, 18, 9 + 9 * u);
      break;
    case '20': {
      s.night(0.43);
      f.water(0.132, 0.297);
      f.set('gateClock', -6, 0, -7, 0.74);
      for (let i = -1; i <= 1; i++) s.put('nineRails', i * 10, 0.136, -2.5);
      s.put('nineTram', -5.5 + 6 * u, 0.284, -2.5, 0, 0.63);
      for (let i = 0; i < 14; i++) {
        const white = smooth(u, 0.032 * i, 0.032 * i + 0.279);
        const x = -7 + i * 0.767;
        if (white > 0.03) {
          f.set('whiteClutch', x, 0.146, -1.58, white * 0.462, 15 * i);
          s.fx('spray', x, 0.249, -1.58, 0.294, 0.668, 0.257, 0.401, 0.169, 24 + i);
        } else s.put('viridian', x, 0.105, -1.58, 0, 0.249);
      }
      if (u > 0.819 && u < 0.912) s.fx('flash', 2.686, 1.171, 1.196, 0.494, 1 - 11 * Math.abs(0.867 - u));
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
  f.arcade(-4.88);
  s.night(s.id.endsWith('1') ? 0.29 : 0.58);
  const broom = (x: number, y: number, z: number, yaw: number) => {
    f.put('sweeper', x, y, z, yaw, 1.119);
    f.put('broom', x + 0.51 * Math.sin(yaw * rad), y + 0.022, z + 0.51 * Math.cos(yaw * rad), yaw);
  };
  switch (s.art) {
    case 'a-room-service': {
      const x = -2.6 + 3.3 * e;
      f.set('revolving', -4.7, 0, -4.7, 0.51, 0, true);
      f.set('suites', 3.64, 0, -10.1, 0.791, 0, true);
      for (let j = -1; j <= 1; j++) f.set('runner', j * 4.923, -0.031, 0, 0.581, 90, true);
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
        s.fx('steam', dx, 1.085, dz, 0.109, 0.572, 0.03, 0.245, 0, 17 + i);
      }
      f.actor('soma', x - 0.971, 0, 0, 90, { right: [0.27, 1, 0.357], left: [-0.27, 1, 0.357] });
      s.aim(x + 0.162, 0.915, 0, 4.174 - 0.616 * u, -29 + 16 * u, 16);
      break;
    }
    case 'a-last-plate': {
      const lift = smooth(u, 0.72, 0.86);
      const pull = smooth(u, 0.76, 1);
      f.put('chair');
      f.put('egg', 0, 0.342 + 0.332 * (1 - e), 0.051);
      // Enter through the open front of the chair, then lift clear above and ahead of the right armrest before withdrawing.
      f.insert('claw', [0.14 + 0.48 * pull, 0.43 + 0.332 * (1 - e) + 0.35 * lift, 0.28 + 0.28 * pull], -135, [
        0.92 + 0.56 * pull,
        0.88 + 0.22 * (1 - e) + 0.14 * lift,
        1.36 - 0.32 * pull,
      ]);
      s.aim(0, 0.587, 0.035, 1.98 - 0.364 * u, -13 + 14 * u, 19);
      break;
    }
    case 'a-felt':
      f.put('chair');
      f.actor('june', 1.031, 0.477, 0.116, -45, { left: [-0.234, 0.274 + 0.078 * e, 0.623], lean: 6 });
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
      f.actor('founder', 0.871, 1.44, -1.289, 0, { nod: 18, left: [-0.432, 1.165, 0.544] });
      s.aim(0.18, 1.42 + 0.74 * e, 0.55 - 1.25 * e, 3.96, 56, 12);
      break;
    }
    case 'a-blotter':
      f.put('desk');
      f.put('egg', -0.379, 1.01, 0.032);
      s.box(-0.214, 1.045, 0.109, 0.221, 0.013, 0.081, gold);
      s.box(0.117, 1.096, 0, 0.519, 0.014, 0.364, [1, 0.549, 0.454]);
      for (const d of sides) f.signature(0.127, 0.071 * d, 1.106);
      // Keep the cleaner's forearm thick and visibly continuous all the way off the right edge.
      f.insert('claw', [0.42 + 0.024 * e, 1.132, 0.018], -90, [1.66, 1.49, -0.07]);
      s.aim(0.04 + 0.11 * e, 1.105, 0, 0.79 - 0.16 * u, 12, 47 + 11 * e);
      break;
    case 'a-car-pool':
      s.put('bcFilm_limo', -2.08, 0, 0.14, 69);
      f.actor('june', 1.71, 0.418, 0.161, 131 - 17 * e);
      s.put('campaign_site_skyLift', 3, 0, -8.81, 0, 1.032);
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
      f.put('sweeper', 0, 0.736, z - 0.839, 0, 1.119);
      // Wide broom extends unmistakably through both lowered side windows.
      f.put('broom', 0, 1.18 + 0.04 * e, z - 0.34, 0, 1.38);
      for (const d of sides) s.box(d * 0.149, 1.22, z - 0.34, 0.056, 0.336, 0.079, steel);
      for (let j = -1; j <= 1; j++) f.set('viaduct', 0, -4.867, j * 10.809, 0.94, 90, true);
      s.aim(0, 1.12, z + 0.28, 6.85, -34 + 16 * u, 16);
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
        f.put('coin', d * 0.075, 0.891 + 0.114 * (1 - e), 0.372, 0, 0.883, 90);
      }
      s.aim(0, 0.887 + 0.144 * e, 0.297, 0.943 + 0.258 * e, -14, 34 - 14 * e);
      break;
    case 'a-nameplate':
      f.put('chair', 0.037 * beat, 0, 0);
      // Lift the brass nameplate cleanly forward off the front armrest cap with full arm clearance.
      s.box(0.379 + 0.037 * beat, 0.565, 0.402 + 0.15 * e, 0.08, 0.051, 0.018, gold, 0.138, 0, 0, -7 * e);
      f.insert('hand', [0.379 + 0.037 * beat, 0.59, 0.535 + 0.15 * e], 180, [0.36, 0.62, 1.24 + 0.15 * e], 0.746);
      s.aim(0.36, 0.585, 0.45, 0.64 - 0.13 * u, -28 + 9 * u, 8);
      break;
    case 'a-dawn':
      s.night(0.59 - 0.421 * e);
      for (const d of sides)
        f.actor('child', 0.282 * d, 0, 0, d * 22, { size: 0.696, look: 17 * d * (1 - e), nod: 7 * beat * d });
      s.box(0, 0.743, 0.371, 2.216, 0.657, 0.156, navy);
      s.box(0, 1.075, 0.371, 2.301, 0.055, 0.171, gold);
      s.aim(0.02, 1.239, 0.04, 1.212 - 0.149 * e, 21 - 17 * u, 3);
      break;
    case 'a-smile':
      f.desktop();
      f.actor('june', 0, 0.754, -1.086, 0, { lean: 7, left: [-0.196, 0.536, 0.817], right: [0.196, 0.536, 0.817] });
      for (const d of sides) {
        s.box(d * 0.091, 1.274, -0.136, 0.181, 0.173, 0.021, paper, 0, d * e * 19);
        s.box(d * 0.039, 1.235, -0.118, 0.077, 0.007, 0.01, navy, 0, 0, 0, 17 * e * d);
        s.box(d * 0.056, 1.291, -0.118, 0.031, 0.01, 0.011, black);
      }
      s.aim(0.016, 1.397 - 0.094 * u, -0.146, 1.519 - 0.436 * e, 19, 11);
      break;
    case 'a-corridor':
      f.put('dome');
      f.crowd(-0.521, -3, 6);
      f.actor('soma', 0, 0, 0, 0, {
        face: 'socket',
        nod: 5 + 8 * e,
        left: [-0.32, 1.773 - 0.076 * e, 0.106 + 0.372 * e],
        right: [0.32, 1.773 - 0.076 * e, 0.106 + 0.372 * e],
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
      s.water(0, 0.048, 0, 3.08, 12);
      s.fx('spray', 0.129, 0.058, z, 0.281, 0.731, -0.321, 0.39, -0.593);
      for (let i = 0; i < 4; i++)
        s.fx('ripple', i % 2 ? 0.14 : -0.14, 0.052, z - 0.374 * i, 0.138 + i * 0.089, 0.659, 0, 0, 0, i);
      s.aim(0.013, 1.017, z, 3.608, 28 + 8 * u, 4);
      break;
    }
    case 'a-fountains': {
      const flow = 1 - smooth(u, 0.12, 0.9);
      f.set('fountain', 0.774, 0.051, -0.251, 0.361, 0, true);
      f.actor('fen', -0.77, 0, 0, 63, { lean: 6, right: [0.341, 1.48 - 0.36 * e, 0.546], nod: 24 });
      // Grounded bronze valve stand and supply pipe linking the handwheel to the fountain.
      f.line([-0.178, 0, -0.055], [-0.178, 1.273, -0.055], 0.068, bronze);
      f.line([-0.178, 0.24, -0.055], [0.774, 0.24, -0.251], 0.052, bronze);
      f.put('fan', -0.178, 1.273, 0.018, 0, 0.309, 0, 157 * e);
      s.water(0, 0.053, 0, 2.99, 7.997);
      if (flow > 0.02) {
        s.box(0.774, 0.75 + 0.55 * flow, -0.251, 0.11 * flow, 1.1 * flow, 0.11 * flow, azure, 0.75 * flow);
        s.fx('spray', 0.737, 1.419, -0.241, 0.557, flow, 0.231, 1.356 * flow, 0.084);
        s.fx('ripple', 0.787, 0.064, 0.262, 0.532, flow);
      }
      s.aim(0.028, 1.316, 0.133, 2.163 - 0.419 * u, -17, 12);
      break;
    }
    case 'a-sprout':
    case 'z-knuckle': {
      const birth = s.art === 'z-knuckle';
      s.night(birth ? 0.28 : 0.549);
      f.put('pot', 0, 0.931, 0);
      f.put('desk', 0, -0.07, 0);
      for (const d of sides) f.set('seedTray', 0.613 * d, 0.941, -0.21, 0.299, -12 * d);
      f.link('whiteLower', [0, 1.011, 0.042], [0, 1.044 + 0.116 * e, 0.073]);
      f.put('claw', 0, 1.044 + 0.116 * e, 0.073, -6, 0.649, -79, -8 * beat);
      for (const d of sides)
        s.box(d * (0.024 + 0.048 * e), 1.119 + 0.02 * beat, 0.084, 0.033, 0.021, 0.029, bronze, 0, 37 * d);
      s.fx('glow', 0.013, 1.186 + 0.098 * e, 0.079, 0.059, 0.426);
      s.fx('spores', 0.03, 1.176, 0, 0.119, 0.5, 0.016, 0.06, 0);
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
          right: [0.174, 1.267 + 0.104 * Math.sin(u * Math.PI), 0.435],
        });
      f.put('mask', -0.148 + 0.296 * e, 1.055 + 0.068 * Math.sin(u * Math.PI), 0.237, 22 - 39 * e, 0.68);
      s.aim(0.064, 1.126, 0, 2.45 - 0.177 * u, -29 + 16 * u, 7);
      break;
    case 'a-nine-days':
      f.set('seedCart', -0.42, 0, -3.418, 0.549);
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
      s.launch(-1.376, 0, -9.96, 1.084, 0, 'parked');
      for (let i = -3; i <= 3; i++) f.put('pot', i * 0.357, 0.74, 1.707);
      f.actor('director', 0.681, 0, -0.194 - 3.619 * u, 171, { look: 24 * (1 - e) });
      for (const d of sides) f.set('sunwell', d * 10.48, 0, -11, 0.774);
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
          s.put('viridian', 4 * i, 0.035, 3.711 * d, 27 * i, 1.585);
          s.put('viridian', 4 * i + 1.379, 0.02, 3.176 * d, -32 * i, 0.921);
        }
      f.set('reserve', -2, 0, -9, 0.649);
      s.fx('dust', 3.821 * u - 2, 0.367, -1, 1.074, 0.51, -2, 0.138, 0.276);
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
        // Grounded roadside weigh-bridge gantry well clear of the passing harvesters.
        for (const d of sides) f.line([d * 1.4, 0, -3.1], [d * 1.4, 2.7, -3.1], 0.14, bronze);
        f.line([-1.4, 2.7, -3.1], [1.4, 2.7, -3.1], 0.12, gold);
        f.put('fan', 0, 2.7, -2.95, 0, 1.05, 0, 121 * e);
        s.aim(-1.1 + 2 * e, 1.37, 0, 12.59 - 1.87 * u, 26 + 11 * u, 42);
      }
      break;
    }
    case 'a-foot':
      f.put('beetle', 0, 0, 0, -39);
      s.put('viridian', 0.171, 0, -0.534, -32, 0.681);
      f.link('whiteLower', [0.02, 0.435, 0.06], [0.07, 0.432, 0.155 + 0.115 * e]);
      f.put('claw', 0.07, 0.432, 0.155 + 0.115 * e, 18, 0.52, 26 - 38 * e);
      f.put('satellite', -0.475, 0.511, 0.117, 97, 0.317, 11);
      s.aim(0.065, 0.44, 0.15 + 0.08 * e, 0.49 - 0.18 * u, -6 + 20 * e, 12);
      break;
    case 'a-salvage': {
      // Frame above the harbor surface as the salvage reefer breaks up through the waves.
      const liftY = -1.35 + 2.65 * e;
      s.night(0.47);
      f.set('reefer', 0, liftY, 0, 0.836, -14);
      s.box(0, 3.65 + 1.05 * e, 0, 2.381, 0.482, 1.337, gold);
      for (const d of sides) {
        f.line([d * 1.647, liftY + 0.78, 0.669], [d * 0.912, 3.6 + 1.05 * e, 0.557], 0.048, steel);
        f.line([d * 0.62, 3.85 + 1.05 * e, 0], [d * 0.62, 12, 0], 0.055, steel);
      }
      s.put('unit:aurelia:scout', -4.2 + 8.4 * u, 2.95, -4.6, 90, 2.15);
      s.water(0, 0.42, 0, 96, 86, 0, 0.14);
      for (const d of sides) {
        s.fx('spray', d * 1.55, 0.46, 0.32, 0.62, 0.88, d * 0.42, 0.95, 0.18, d + 3);
        s.fx('ripple', 1.574 * d, 0.44, -0.35, 1.85, 0.76);
      }
      s.aim(0, 1.45 + 0.65 * e, 0, 8.6 - 1.3 * u, 34 - 14 * u, 16);
      break;
    }
    case 'a-ruling':
    case 'a-passengers': {
      const late = s.art === 'a-passengers';
      f.desktop();
      f.put('ledger', 0, 1, 0);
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
        f.actor('june', -0.109, 0.709, -1.084, 0, {
          left: [-0.029, 0.497, 0.664],
          right: [0.152, 0.447, 0.77 + 0.341 * e],
        });
        f.put('ruler', -0.068, 1.046, 0);
        f.link('nib', [0, 1.04, -0.291 + 0.584 * e], [0.045, 1.244, -0.318 + 0.422 * e]);
        s.aim(-0.086, 1.371, -0.331, 2.567 - 0.37 * u, 27, 26);
      }
      break;
    }
    case 'a-moving-town':
    case 'a-free': {
      const last = s.art === 'a-free';
      f.water();
      for (let j = -9; j <= 9; j++) s.put('bridge_span_solid', j * 2.2, 1.18, 0, 90);
      for (let j = -2; j <= 2; j++) s.put('bridgePierColumn', j * 7.34, -1.72, 0);
      const x = 8 * u - 4;
      if (last) {
        s.put('campaign_road_house', x, 1.671, 0, 90, 1.782);
        f.line([x - 3, 2.931, 1], [x - 6, 0.166, 3.256], 0.157, paper);
        s.aim(x, 3.037, 0, 8.651, 21 + 16 * u, 11);
      } else {
        for (let i = -2; i <= 2; i++) {
          const tx = x + 7.44 * i;
          if (i === 0) roadVehicle(s, 'sunday', tx, 1.674, 0);
          else s.put(i % 2 ? 'campaign_road_house' : 'campaign_road_school', tx, 1.675, 0, 90, i % 2 ? 1.841 : 1.531);
        }
        s.aim(-0.924 + 1.81 * u, 2.449, 0, 21.1 - u * 2.461, -19 + 14 * u, 36);
      }
      break;
    }
    case 'a-deeds':
      f.set('deedPress', -1.5 + 2.44 * u, 0, 0, 0.813);
      s.put('highwayTollBooth', 4.83, 0, -1.283, 90, 1.433);
      f.actor('soma', -2 + 2.44 * u, 0, 2.453, 143, { left: [-0.175, 1.482, 0.57], step: Math.sin(t * 7) });
      s.aim(-1.47 + 2.44 * u, 1.66, 1.337, 5.877 - 1.13 * u, 18, 9);
      break;
    case 'a-payments':
    case 'a-invoice': {
      const bill = s.art === 'a-invoice';
      if (bill) s.night(0.727);
      f.desktop();
      f.put('printer', 0, 1.288, -0.369);

      for (let j = -3; j <= 3; j++)
        s.box(j * 0.073, 1.269 + 0.031 * Math.sin(28 * t + j), -0.125, 0.048, 0.158, 0.065, gold);
      const z = -0.327 + 0.591 * e;
      f.put('form', 0, 1.009, z);
      for (let i = 0; i < 6; i++) f.put('coin', 0.03 * (i % 2), 1.033, z + 0.16 - 0.056 * i, 0, 0.243, 90);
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
      f.put('coin', 0.602, 1.07 + 0.199 * (1 - e), 0.083, 0, 1, 90);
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
      f.actor('director', 0.21, 0, -0.969, 0, {
        left: reading ? [-0.235, 1.233, 0.374] : [-0.405 + 0.417 * e, 1.106, 0.913],
        right: [0.232, 1.113, 0.379],
        look: reading ? -32 * touch : 4,
        nod: 20 - 12 * touch,
        mic: reading ? 1 - touch : 0.948,
      });
      if (reading) {
        // June reaches cleanly across to switch off the Director's brass throat microphone.
        f.actor('june', -0.44, 0.98, -0.7, 24, {
          size: 0.783,
          right: [0.28 + 0.38 * touch, 0.34 + 0.18 * touch, 0.36 + 0.02 * touch],
          left: [-0.282, 0.404, 0.44],
        });
        s.aim(-0.1, 1.424, -0.38, 2.838 - 0.334 * u, 16 - 19 * u, 8);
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
          s.put(
            k === 0 ? 'maglev_train' : 'maglev_car',
            Math.sin(a * rad) * r,
            0.422,
            Math.cos(a * rad) * r,
            180 + a,
            0.601
          );
          if (k === 0)
            s.fx(
              'trail',
              Math.sin(a * rad) * r,
              0.441,
              Math.cos(a * rad) * r,
              0.063,
              0.616,
              Math.sin(a * rad) * 5.872,
              0,
              Math.cos(a * rad) * 5.872,
              j
            );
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
          f.set('whiteClutch', d * (0.437 + Math.sin(i) * 0.381), 0.091, z, 0.61 + 0.265 * Math.cos(i), 17 * i);
      }
      s.fx('mist', 0, 0.393, -9 + 9.5 * u, 1.25, 0.697, 0.056, 0.33, 1.127);
      s.put('railContactFrame', 0, 0.063, -10, 0, 1.052);
      s.aim(0, 0.841, -4.74 + 3 * e, 7.643, 9 - 11 * u, 15);
      break;
    case 'a-luggage':
      s.night(0.584);
      s.box(0, 1.231, -0.764, 3, 2.417, 0.214, wine);
      s.box(0, 2.033, -0.073, 3, 0.094, 1.043, bronze);
      for (let i = -1; i <= 1; i++) f.set('cases', i * 0.878, 2.079, 0, 0.348, 7 * i);
      f.actor('soma', 0.083, 0, -0.377, 3, { face: 'socket', left: [-0.514, 0.897, 0.491], nod: 21 * e });
      f.actor('child', -0.122, 0, 0.161, 11, { size: 0.627, nod: -18 + 17 * e });
      for (const d of sides) s.box((0.948 - 0.349 * e) * d, 1.201, 0.611, 0.929, 2.414, 0.104, navy);
      s.aim(0, 1.165, 0.083, 2.678 - 0.718 * u, -5 + 8 * e, 3);
      break;
    case 'a-doors': {
      const hingePos: V = [0.34, 1.12, 0.06];
      s.put('maglev_car', 0, 0, -1.527, 90, 1.64);
      for (let i = 0; i < 3; i++) s.box(0.661 + i * 0.721, 1.021, -0.041, 0.697, 2.036, 0.109, navy, 0, 14, 0, -7);
      s.box(hingePos[0] + 0.12, hingePos[1], hingePos[2] - 0.02, 0.24, 0.26, 0.08, bronze);
      f.actor('orris', -0.46, 0, 0.34, 62, {
        lean: 12,
        nod: 22,
        right: [0.16, 1.06, 0.52],
        left: [-0.24, 1.24, 0.44],
        rightGrip: ([hx, hy, hz]) => {
          const aimYaw = Math.atan2(hingePos[0] - hx, hingePos[2] - hz) / rad;
          f.put('driver', hx, hy, hz, aimYaw, 1, 0, 521 * u);
          f.line([hx, hy, hz], hingePos, 0.024, steel);
        },
      });
      s.aim(-0.08, 1.32 - 0.12 * e, 0.22, 2.38 - 0.55 * u, -18, 12);
      break;
    }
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
      f.actor('june', 0, 0.793, -1.081, 0, { right: [-0.167 + 0.597 * e, 0.332, 0.975], left: [-0.379, 0.309, 0.329] });
      f.put('satellite', 1.151, 1.081, 0.241, 30, 0.529);
      s.aim(-0.1 + 0.26 * u, 1.29, -0.02, 2.52 - 0.42 * u, 26, 35);
      break;
    case 'a-blind-spot':
      for (let j = -4; j <= 4; j++) s.put('building:aurelia:wall', j * 1.524, 0, -0.651, 0, 0.748);
      f.set('weatherMirror', 1, 0, -10.6, 0.634);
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
      s.night(0.9);
      s.put('orbital_freighter', 5.38 + 1.3 * u, 6.2, -8.5, -33, 0.312, 9, -14);
      s.fx('trail', 6.51, 6.13, -10.67, 0.054, 0.581, 0.93, 0.046, -1.305);
      for (let i = -2; i <= 2; i++)
        f.put(
          'satellite',
          i * (1.673 + 0.694 * e),
          4.1 + 0.431 * i + 0.55 * u,
          -1.6 * i - 1.82 * u,
          19 - 12 * e,
          1,
          9 * beat,
          i * 8 + 11 * u
        );
      s.aim(-0.624 + 0.617 * u, 4.35, 0, 8.1 - 0.72 * u, 7 + 13 * u, -14);
      break;
    case 'a-first-pass':
    case 'a-second-pass': {
      const second = s.art === 'a-second-pass';
      f.set('surveyPins', 0, -0.518, 0, 1.791);
      if (second) s.put('rail_waystation', -8.057, 0.117, -5.337, 0, 0.961);
      for (const d of sides) {
        s.box(d * 5, 0.115, 0, 0.254, 0.034, 10.23, black);
        s.box(0, 0.115, 5 * d, 10.24, 0.034, 0.251, black);
      }
      if (second) for (let i = -1; i <= 1; i++) s.put('nineRails', 10 * i, 0.102, -6.923);
      roadVehicle(s, 'sunday', second ? -0.129 + 0.197 * e : 0, 0.11, 0, second ? 16 : -7, 0.584);
      s.fx('beam', -5.1, 0.162, -5.1 + 10.2 * u, 0.022, 0.483, 10.2, 0, 0, 5);
      s.fx('steam', 1.633, 2.851, -0.563, 0.326, 0.491, 0.324, 0.75, 0.176, 23);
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
      f.actor('june', -0.814, 0.599, 1.597, 141 - 21 * e);
      for (const d of sides) {
        s.box(d * 0.72, 1.631, -0.183, 1.38, 1.203, 0.098, gold);
        s.box(d * 0.72, 1.631, -0.11, 1.3, 1.111, 0.074, navy);
        roadVehicle(s, 'sunday', d * 0.72, 1.32, 0.04, 7 * d, 0.108 + 0.018 * e);
      }
      s.aim(0.12, 1.66, 0.04, 2.95 - 0.82 * u, -14, 8);
      break;
    case '23':
      roadVehicle(s, 'sunday', 0, 0, -1.67);
      f.actor('june', 1.762 - 0.288 * e, 0.731, 1.379, -127 + 14 * e);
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
      f.actor('orris', 0, 0, -0.979, 0, {
        nod: 27,
        lean: 9,
        right: [0.08 + 0.141 * e, 1.207, 0.812],
        left: [-0.211, 1.128, 0.468],
      });
      f.put('form', 0.044, 1.015, 0.044, 0, 1.259);
      f.link('nib', [-0.014 + 0.121 * e, 1.041, 0.078 + 0.051 * beat], [0.094 + 0.141 * e, 1.277, -0.17]);
      s.aim(0.041, 1.412, -0.241, 2.18 - 0.295 * u, 37, 19);
      break;
    case 'a-seating':
      s.launch(0, 0, -7.28, 0.955, 0, 'empty');
      s.put('supplyHelipad', 0, 0, 0, 0, 3.352);
      for (let i = 0; i < 24; i++) {
        const a = i * 15 * rad;
        f.put('pot', 4.237 * Math.sin(a), 0.638, 4.237 * Math.cos(a), 0, 1.813);
        f.set('benches', 5.613 * Math.sin(a), 0.017, 5.613 * Math.cos(a), 0.387, 15 * i);
      }
      for (let j = -2; j <= 2; j++)
        for (let k = -2; k <= 2; k++) if (k !== 0 || j !== 0) f.set('seedTray', j * 1.246, 0.643, k * 0.921, 0.446);
      s.fx('beam', 0, 0.667, 0, 0.129, 0.882 + 0.109 * beat, 0, 11.5, 0);
      s.fx('glow', 0, 0.703, 0, 0.862, 0.72);
      s.aim(0, 1.269, -1.517, 18.103 - 2.231 * u, 19 + 17 * u, 57);
      break;
    case 'a-draw':
      f.set('ballot', -0.82, 0, -2.731, 0.592);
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
    case 'a-paper-bird': {
      const tuck = smooth(u, 0.42, 0.92);
      f.set('ballot', -0.903, 0, -1.817, 0.413);
      f.actor('orris', 0, 0, 0, 0, {
        nod: 21,
        look: 10,
        right: [0.24 - 0.07 * e, 1.46 - 0.14 * e, 0.4 - 0.08 * e],
        rightGrip: ([hx, hy, hz]) => {
          const bx = hx * (1 - tuck) + 0.145 * tuck;
          const by = (hy - 0.02) * (1 - tuck) + 1.295 * tuck;
          const bz = (hz + 0.07) * (1 - tuck) + 0.215 * tuck;
          f.put('bird', bx, by, bz, -38, 0.96, 12, -8);
        },
      });
      s.aim(0.11, 1.49 - 0.06 * e, 0.18, 1.26 - 0.18 * u, 16, 9);
      break;
    }
    case 'a-mast': {
      // The last section follows the working hoist. Its crown settles
      // exactly on the wonder's tier-two register before power returns.
      const high = 2.268 * (1 - smooth(u, 0.06, 0.837)),
        side = 1.521 * (1 - smooth(u, 0, 0.561));
      for (const d of sides) f.set('sunwell', 8.52 * d, 0, -7, 0.609);
      s.put('building:aurelia:wonder:body', 0, 0, -4);
      s.put('building:aurelia:wonder:tier2', 0, 0, -4);
      s.put('building:aurelia:wonder:tier3', side, high, -4);
      s.put('building:aurelia:wonder:crownRing', side, high + 9.45, -4, t * 28);
      s.put('building:aurelia:wonder:apexCore', side, high + 9.13, -4, 26 * t);
      s.put('gantryCrane', 6.108, 0, -9.156, 90, 4.124);
      f.line([side, 13.738, -4], [side, high + 10.773, -4], 0.044, steel);
      if (u > 0.76) s.fx('glow', 0, 9.171, -3.986, 1.428, smooth(u, 0.76, 0.92));
      f.actor('june', 2, 0.418, 1.479, 201, { left: [-0.149, 0.391, 0.517] });
      s.aim(0.627, 5.16 + 0.44 * e, -2.947, 16.6 + u, 18, -9, 47);
      break;
    }
    case 'a-silent':
      f.set('bulbs', 0, 0.062, 0.41, 0.829);
      s.fx('hologram', 0, 1.132, 0.35, 2.361, 0.43);
      s.box(0, 3.073, -1.1, 7.214, 4.212, 0.172, gold);
      s.box(0, 3.073, -0.994, 7, 4, 0.089, ivory, 0.284);
      roadVehicle(s, 'sunday', 0, 1.617, -0.269, 5, 0.767);
      for (const d of sides) f.put('fan', d * 4.249, 3.127, -1.007, 0, 0.62);
      for (let i = -2; i <= 2; i++)
        s.box(0.196 * i, 3.015, 0.913, 0.158, 0.048 + 0.142 * Math.abs(Math.sin(11 * t + i)), 0.041, amber, 0.74);
      f.crowd(0, 2.1, 13, 180);
      s.aim(0, 2.77, 0, 7.639 - 1.08 * u, 13 - 7 * u, 4);
      break;
    case 'a-vote':
      f.set('dial', 0, 0, -6.261, 0.685);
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
      f.actor('orris', -0.836, 0, -0.936, 19, {
        right: [0.226 + 0.241 * e, 1.188, 0.86],
        left: [-0.4, 1.202, 0.353],
        nod: 16,
      });
      s.box(-0.32 + 0.62 * e, 1.168, 0, 0.611, 0.163, 0.498, ivory);
      f.put('form', -0.32 + 0.62 * e, 1.253, 0.01);
      for (let j = 0; j < 5; j++)
        s.box(-0.32 + 0.62 * e, 1.109 + 0.026 * j, 0.001, 0.616, 0.003, 0.502, j === 2 ? bronze : steel);
      f.put('stamp', -0.271 + 0.62 * e, 1.277, 0.079);
      for (const d of sides) {
        f.insert('claw', [0.135 + 0.62 * e, 1.182, d * 0.16], -91, [1.441 + 0.26 * e, 1.982, d * 0.29]);
      }
      s.aim(-0.171 + 0.283 * u, 1.242, 0.064, 1.59 - 0.227 * u, 18, 24);
      break;
    case 'a-salute':
    case 'a-half': {
      const offer = s.art === 'a-half';
      f.arcade(-9.7);
      for (let j = -2; j <= 2; j++)
        s.put(
          'unit:aurelia:interceptor',
          j * 2.119 + 2.82 * e,
          3.19 + Math.abs(j) * 0.218,
          -7 + 4 * u,
          32 * e,
          0.786,
          2 * beat,
          -34 * e
        );
      if (offer) {
        f.put('porcelain', -0.119, 1.481 + 0.141 * e, 0.043 + 0.135 * e, -16 + 17 * u, 1.632);
        f.insert('hand', [0.011, 1.086 + 0.141 * e, 0.021 + 0.135 * e], 11, [0.426, 0.036, 0.103], 1.598);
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
        f.put('bezel', 0.124 * d * (1 - e), 1.116, 0.115 + d * 0.053, 0, 0.096);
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
      // Keep rain strictly outside the office glass (z = -5.8).
      s.fx('rain', 0, 0, -11.5, 5.0, 0.92, 0.71, 0, -0.35);
      f.put('form', 0, 1.007, 0, 0, 1.344);
      f.put('fan', 0.094, 1.221, -0.251, 0, 0.173, 0, 27 * beat);
      for (let i = 0; i < 6; i++) f.set('whiteClutch', -0.289 + 0.097 * i, 1.024, 0.071, 0.077, 17 * i);
      s.aim(0.011, 1.121, 0.014, 0.858 - 0.107 * u, 29 - 21 * u, 33);
      break;
    case 'a-evidence':
      f.desktop();
      f.put('photo', -0.212, 1.006, 0.033);
      f.put('form', 0.283, 1.005 + 0.158 * (1 - smooth(u, 0, 0.42)), 0.039);
      for (const d of sides) f.signature(0.282, 0.167 + d * 0.032, 1.018 + 0.158 * (1 - smooth(u, 0, 0.42)));
      f.insert(
        'glove',
        [0.514 + 0.237 * smooth(u, 0.474, 0.88), 1.063 + 0.16 * (1 - smooth(u, 0, 0.42)), 0.097],
        -96,
        [1.41, 1.408, -0.075]
      );
      s.fx('beam', -0.552, 1.073, -0.298 + 0.591 * smooth(u, 0.401, 1), 0.016, 0.92, 1.104, 0, 0);
      s.aim(-0.077 + 0.13 * u, 1.037, 0.034, 1.072 - 0.117 * u, -7, 62);
      break;
    case 'a-report':
      s.night(0.671);
      f.weather();
      for (let i = -3; i <= 3; i++) {
        const x = 1.42 * i;
        s.put('campaign_detail_harbor_terminal', x, 0, -0.294, 0, 1.069);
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
      f.actor('director', 0, 0, -1.258, 0, {
        lean,
        nod: 6 + 4 * e,
        mic: 0,
        right: [0.34, 1.11, 0.78],
        left: [-0.34, 1.11, 0.78],
      });

      f.put('microphone', 0, 1.399, 0.03, 0, 1.172);
      // Keep the rain strictly outside the office glass (z = -5.8).
      s.fx('rain', 0.07, 0, -11.5, 5.0, 0.92, 0.71, 0, -0.35);
      s.aim(0.012, 1.497, -0.316, 2.131 - 0.391 * u, 54 - 7 * u, 7);
      break;
    }
  }
}

function tide(f: Take) {
  const { stage: s, u, e, beat } = f;
  s.night(0.476);
  if (s.art !== 'a-offer' && s.art !== 'a-view') f.water(0.093, s.art === 'a-break' ? 0.347 : 0.089);
  switch (s.art) {
    case 'a-break':
      for (let j = 0; j < 6; j++) s.put('bridge_span_solid', -1.928 - 2.2 * j, 0.498, 0, 90);
      s.put('bridge_span_solid', 0.272, 0.503 - 0.776 * e, 0, 90, 1, 37 * e, -6 * e);
      s.fx('dust', -0.567, 0.671, 0.657, 0.633, 0.781, 0.662, -0.227, 0.253);
      s.fx('spray', 0.39, 0.095, 1.277, 0.919, e, 0.309, 0.985, 0.511);
      roadVehicle(s, 'pickup', -2.543 + 1.672 * e, 1 - 0.223 * e, -0.17, 0, 0.886, 0, -14 * e, 1.672 * e);
      roadVehicle(s, 'skimmer', -3.471 + 4.282 * u, 0.254 - 0.149 * e, 3.787, 0, 0.643);
      s.aim(-0.914 + u, 1.321, 1.927, 9.641 - 0.647 * u, -34 + 16 * u, 19);
      break;
    case 'a-bell': {
      const z = -3.6 + 7 * u;
      roadVehicle(s, 'skimmer', 0, 0.025 + 0.051 * beat, z, -90, 0.713);
      s.box(-1.411, 1.067 + 0.051 * beat, z - 0.233, 0.963, 0.151, 1.053, bronze);
      s.put('zFilm_case', -1.421, 1.145 + 0.051 * beat, z - 0.213, 0, 0.819);
      f.wake(0, 0.14, z - 1.142, -6.811, 1.191);
      for (const d of sides)
        for (let j = -3; j <= 3; j++) s.put('floatingChannelBuoy', 4.51 * d, 0.123, j * 3, 0, 0.497);
      s.aim(-0.789, 1.111, z, 5.371 - 0.571 * u, 31 + 18 * u, 14);
      break;
    }
    case 'a-roof':
      for (let j = -3; j <= 3; j++) s.put('bridge_span_solid', 0, -0.238, j * 2.546, 0, 1.156);
      for (const d of sides) {
        s.put('building:aurelia:aegis_dome', d * 4.119, 0.196, 5.78, 0, 0.62);
        s.put('aurelia_aegis_pod', d * 3.311, 0.327, 3.471, 0, 0.512);
        s.fx('shield', 0, 0.318, d * 2.981, 5.778, 0.83);
        // Eleven seconds of overlapping gold over the public pier.
        s.fx('glow', d * 3.311, 1.45, 3.471, 1.85, 0.92);
        s.fx('glow', d * 2.1, 3.7, d * 1.4, 2.9, 0.76);
      }
      s.fx('glow', 0, 4.4, 1.2, 3.6, 0.82);
      s.fx('glow', 0, 3.9, -2.4, 3.4, 0.78);
      for (let k = -2; k <= 2; k++) {
        const z = k * 2.4;
        for (let i = 0; i < 8; i++) {
          const a0 = (i / 8) * Math.PI,
            a1 = ((i + 1) / 8) * Math.PI;
          f.line(
            [4.5 * Math.cos(a0), 0.5 + 4.2 * Math.sin(a0), z],
            [4.5 * Math.cos(a1), 0.5 + 4.2 * Math.sin(a1), z],
            0.055,
            amber,
            0.88
          );
        }
      }
      s.fx('mist', 0, 0.429, -6.093, 2.481, 0.298, 0.215, 0.218, 0);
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
      f.set('shelter', 0, 0.305, -2.989, 0.468);
      s.fx('shield', 0, 0.315, -0.614, 3.516, 0.676 + 0.092 * beat);
      if (wide) {
        roadVehicle(s, 'skimmer', -0.916 + 0.949 * u, 0, -2.686, 0, 1.131);
        f.put('nest', -0.714 + 1.293 * u, 1.468, 0.029, -12, 0.378, 0, 5);
        s.aim(0.047, 1.581, -0.174, 3.101 - 0.741 * u, 12 - 16 * u, 7);
        break;
      }
      if (bird) {
        const pop = smooth(u, 0.084, 0.541);
        if (pop > 0.04)
          // Peek cleanly forward out of the cut round hole (y=1.518) without piercing the wooden perch below.
          f.put('gull', 0, 1.525, 0.04 + 0.17 * pop, 8 + 38 * smooth(u, 0.53, 0.91), 0.62, 8 * beat);
        s.put('unit:ironbloom:droid', 1.892 - 1.216 * e, 0.317, -0.459, -64, 0.841);
        s.put('zFilm_case', 0.843, 0.339 + 0.391 * smooth(u, 0.65, 1), -0.317, 0, 0.48);
      }
      s.aim(
        bird ? 0.029 + 0.511 * smooth(u, 0.653, 0.987) : 0,
        bird ? 1.516 - 0.568 * smooth(u, 0.653, 0.987) : 1.516,
        bird ? 0.233 - 0.239 * smooth(u, 0.653, 0.987) : 0.118,
        bird ? 0.681 - 0.103 * e + 1.692 * smooth(u, 0.653, 0.987) : 1.343 - 0.549 * u,
        bird ? 15 - 36 * smooth(u, 0.653, 0.987) : 7,
        bird ? 9 + 7 * smooth(u, 0.653, 0.987) : 7
      );
      break;
    }
    case 'a-offer':
      s.box(0, 2.154, -2, 16, 5, 0.151, black);
      f.put('desk', 0, 0, 0.283);
      f.set('bulbs', 1.218, 1.011, 0.192, 0.214);
      f.actor('orris', 0, 0, -0.611, 0, {
        left: [-0.29, 1.594, 0.204],
        right: [0.349, 1.124, 0.376],
        tilt: 3 + 7 * e,
        nod: 6 * beat,
      });
      f.put('phone', -0.233, 1.663, -0.369, 76);
      f.cable([-0.212, 1.531, -0.358], [-0.856, 1.041, 0.328]);
      f.put('chair', 1.029, 0, 1.64, 193);
      s.aim(-0.291, 1.556, -0.17, 2.936 - 0.514 * u, 18, 6);
      break;
    case 'a-view':
      f.stageRoom();
      s.water(0, 0.462, -11, 30, 9);
      s.fx('mist', 1.37, 0.813, -8.359, 1.792, 0.57, -1.736, 0.076, 0);
      f.actor('june', 0, 0.45, 0, 5 + 114 * e, {
        left: [-0.452, 0.632, 0.351],
        receiver: ([x, y, z]) => {
          f.put('phone', x, y + 0.036, z + 0.057, 76 + 114 * e, 0.842);
          f.cable([x, y - 0.12, z + 0.058], [-1.68, 0.349, 0.978]);
        },
      });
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
      f.put('dome');
      s.put('campaign_site_skyLift', 0, 0, -7.467, 0, 1.065);
      for (const d of sides) f.set('seedCart', d * 2.431, 0.034, -1.181, 0.51, 90);
      for (const d of sides) {
        f.actor('fen', 0.592 * d, 0, 0.379 * d, -19 * d, {
          right: [0.259, 1.35 - 0.384 * e, 0.256],
          nod: 16 * e,
          rightGrip: ([x, y, z]) => f.put('fork', x, y, z + 0.061, -16 * d, 0.968, 8, 18 * d),
        });
        for (let j = -4; j <= 4; j++) f.put('pot', 1.167 * d, 0.026, j * 0.618, 0, 1.326);
      }
      s.aim(0.813 - 0.547 * u, 0.612 + 0.27 * u, 0.36, 3.416 - 0.669 * u, 18, 4);
      break;
    case 'z-how-tall':
      f.glasshouse();
      f.actor('child', 0.68, 0, -0.42, -32, { size: 0.591, face: 'socket', nod: -11 * e });
      f.actor('child', -0.27, 0, 0, 6, {
        size: 0.669,
        right: [0.358, 1.024 + 0.854 * e, 0.364],
        nod: 7 - 31 * e,
        rightGrip: ([x, y, z]) => f.put('pot', x, y - 0.019, z + 0.061, 0, 0.832),
      });
      s.aim(-0.04, 1.01 + 0.196 * e, 0.087, 2.55 - 0.384 * u, 6, 2);
      break;
    case 'z-sun-room':
      f.put('dome');
      s.put('orbitalLiftAnchor', 0, 0, -5.68, 16, 2.168);
      s.fx('glow', 1.4, 3.681, -3, 0.669, 0.712);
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
      f.arcade(-3.672);
      s.night(0.704);
      f.put('booth');
      f.actor('child', 0.114, 0.102 + 0.218 * e, 0.064, 0, {
        face: 'chinless',
        look: 11 - 19 * u,
        size: 0.631,
        nod: 9 * beat,
        left: [-0.369, 1.797, 0.255],
      });
      f.put('phone', -0.123, 1.3 + 0.218 * e, 0.241, 48, 0.714);
      s.aim(0.031, 1.317, 0.164, 1.233 - 0.411 * u, -14 + 16 * u, 1);
      break;
    case 'z-blink': {
      f.arcade(-3);
      f.actor('june', 0.486, 0.389, -0.18, -42, { left: [-0.264, 0.69, 0.326] });
      f.actor('child', -0.485, 0, 0.171, 39, { size: 0.669, nod: 6 * beat });
      const blink = Math.pow(Math.max(0, Math.cos(11 * u)), 9);
      if (blink > 0.064) s.box(0.33, 1.286 + 0.028 * beat, -0.007, 0.162, 0.037 * blink, 0.035, black, 0, -42);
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
    words = s.art === 'z-word-rain',
    token = s.art === 'z-kite-line';
  s.night(0.647);
  f.arcade(-4.397);
  f.put('booth');
  if (token) {
    // Orris holds the receiver to his warm gold ear (-X) while his open +X hand
    // brings the coin cleanly up to the side escutcheon. Wrist and fingertips stay
    // visibly outside the cabinet; only the gold token crosses the slot face.
    const approach = smooth(u, 0.05, 0.5);
    const feed = smooth(u, 0.52, 0.86);
    const withdraw = smooth(u, 0.85, 1);
    const handX = 0.22 * (1 - approach) - 0.008 * feed + 0.048 * withdraw;
    const handY = 1.24 + 0.294 * approach - 0.025 * withdraw;
    const handZ = 0.44 + 0.105 * approach + 0.008 * feed - 0.03 * withdraw;
    f.actor('orris', 0.12, 0.088, -0.02, -24, {
      nod: 8 + 3 * beat,
      look: -6 + 10 * e,
      left: [-0.25, 1.645, 0.17],
      right: [handX, handY, handZ],
      receiver: ([rx, ry, rz]) => {
        f.put('phone', rx - 0.045, ry + 0.075, rz + 0.01, 66, 0.92);
        f.cable([rx - 0.045, ry - 0.075, rz + 0.01], [-0.431, 1.165, 0.499], 0.16);
      },
      rightGrip: ([hx, hy, hz]) => {
        const startX = hx - 0.108;
        const startY = hy - 0.018;
        const startZ = hz + 0.104;
        const cx = startX * (1 - feed) + -0.358 * feed;
        const cy = startY * (1 - feed) + 1.587 * feed;
        const cz = startZ * (1 - feed) + 0.588 * feed;
        f.put('coin', cx, cy, cz, 0, 0.62, 0, 0);
      },
    });
    f.put('bird', 0.21, 1.401, 0.27, -64, 0.92, 11);
    s.aim(-0.14, 1.62, 0.42, 1.58 - 0.18 * u, -18 - 8 * u, 9);
    return;
  }
  f.actor('orris', 0, 0.088, 0, 0, {
    nod: grief ? 5 - 4 * u : 9 + 4 * beat,
    look: words ? -18 + 7 * e : 14 - 21 * e,
    left: [-0.236, 1.648, 0.183],
    right: [0.212, 1.313, 0.242],
  });
  f.put('phone', -0.245, 1.788, 0.216, 89);
  f.put('bird', 0.12, 1.401, 0.319, -42, 0.933, 11);
  f.cable([-0.245, 1.634, 0.216], [-0.431, 1.165, 0.499]);
  if (grief) {
    for (const d of sides)
      for (let i = -2; i <= 2; i++) {
        const x = d * (((i * 1.753 + u * 4.14 + 10) % 8) - 4);
        f.put('child', x, 0, -1.875 + 0.451 * d, d * 90, 0.774);
        f.put('mask', x, 1.384, -1.875 + 0.451 * d, d * 90, 0.774, beat * 8);
        s.box(x - 0.521 * d, 0.304, -1.875 + 0.451 * d, 0.349, 0.606, 0.397, bronze);
      }
    if (pause) s.aim(0.03, 1.6, 0.12, 1.68 + 0.22 * u, -16, 8);
    else s.aim(-0.157 + 0.387 * u, 1.248, 0.018, 5.106 - 0.453 * e, 9, 7);
  } else if (words) {
    // Keep atmospheric rain strictly behind the public phone booth (back wall z = -0.77).
    s.fx('rain', 0, 0, -6.7, 5.5, 0.92, 0.71, 0, -0.35);
    s.aim(-0.068, 1.796, 0.102, 1.052 - 0.179 * u, -4 + 12 * u, 1);
  } else s.aim(-0.083, 1.362, 0, 4.49 - 1.106 * u, -24 + 9 * u, 4);
}

function downpour(f: Take) {
  const { stage: s, u, e } = f;
  const light = s.art === 'z-watch-lights' || s.art === 'z-lower-streets',
    low = s.art === 'z-lower-streets',
    bay = s.art === 'z-showers';
  s.night(light ? 0.513 + 0.363 * e : bay ? 0.59 : 0.143);
  if (light) {
    for (let i = -3; i <= 3; i++)
      for (const d of sides) {
        const x = 3.631 * d,
          z = i * 2.467;
        s.put(i % 2 ? 'campaign_tower_aurelia_block' : 'campaign_tower_aurelia_block3', x, 0, z, -d * 90, 0.306);
        const on = smooth(u, 0.061 * (i + 3), 0.291 + 0.062 * (i + 3));
        s.put('spArtNouveauLamp', 2.03 * d, 0, z, -d * 90, 0.646);
        if (on > 0) {
          s.fx('glow', 1.843 * d, 1.321, z, 0.588, on);
          s.fx('glow', 2.491 * d, 1.679, z, 0.294, on);
        }
      }
    f.put('office', 0, 3.729, -8.61, 180, 0.644);
    f.actor('june', 0.52, 4.659, -5.684, 9, { size: 0.731, left: [-0.413, 0.733, 0.189] });
    f.put('phone', 0.263, 5.244, -5.501, 84, 0.61);
    if (low) s.aim(0.416, 1.55, -2.876 + 1.672 * u, 14.974, -12 + 6 * u, 53);
    else s.aim(0.117, 3.913 + 0.619 * e, -5.53, 10.633 - 2.234 * u, 4, -5);
    return;
  }
  s.water(0, 0.08, -8, 124, 114, 0, 0);
  for (let i = 0; i < 11; i++) {
    const a = i * 0.231,
      x = -7.6 * Math.cos(a),
      z = -7.6 * Math.sin(a);
    s.put('harborQuayWall', x, -0.511, z, -a / rad - 90, 0.631);
    s.put('dockLight', x, 0.442, z, -a / rad - 90, 0.429);
    s.fx('glow', x, 1.177, z, 0.162, 0.827);
  }
  s.put('harborBeaconLighthouse', -7.61, 0.077, -2.064, 11, 0.826);
  s.put('automatedDockCrane', -3.092, 0.411, -7.916, 19, 0.682);
  for (let i = 0; i < 9; i++) {
    const x = 2.812 * Math.sin(i * 3.314) + 2.81 - 4.12 * u,
      z = -2.277 + 2.616 * Math.cos(i * 4.432);
    s.fx('ripple', x, 0.097, z, 0.656, 0.619, 0, 0, 0, i);
  }
  f.weather(2.41 - 4.12 * u, -2.69);
  s.fx('mist', 2.514 - 4.102 * u, 1.037, -2.773, 2.54, 0.66, -1.845, 0.446, 0.021);
  for (const d of sides)
    s.fx('trail', 3.471 + 1.112 * d, 0.142, 1.173 - 1.613 * u, 0.061, 0.671, 2.402, 0, 4.147, d + 3);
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
      for (const d of sides) s.box(d * (2.831 + 1.941 * e), 1.898, 2.222, 2.656, 3.801, 0.137, navy);
      s.aim(0.284, 1.481, -0.013 - 2.52 * u, 5.973, 4 - 4 * u, 7);
      break;
    case 'z-sea-line':
    case 'z-blue-hour': {
      const blue = s.art === 'z-blue-hour';
      s.night(blue ? 0.721 : 0.337);
      f.put('office');
      f.set('citrus', 2.179, 0, -4.973, 0.571, 0, true);
      s.planet(2.714 - 3.84 * u, 1.47 + 1.931 * u, -13, -13 + 6 * u, 6.543, 0, 24);
      f.put('pot', 0.687, 1.405, -5.591, 0, 1.501);
      if (blue) f.put('chair', 1.617, 0, -4.87, -61);
      s.aim(1.326 - 0.641 * u, blue ? 2.118 : 2.813, -5.696, blue ? 3.421 : 2.62 - 0.631 * u, blue ? -34 : 9, 7);
      break;
    }
    case 'z-seed-call':
      f.desktop(true);
      f.actor('june', -0.878, 0.684, -1.117, 24, { right: [0.301, 0.674, 0.802], left: [-0.354, 0.481, 0.31] });
      f.actor('fen', 0.547, 0, -0.863, -11, {
        nod: 9 * beat,
        left: [-0.323, 1.128 + 0.238 * e, 0.725],
        right: [0.29, 1.128 + 0.238 * e, 0.725],
      });
      f.put('phone', -0.277, 1.398 + 0.028 * beat, -0.379, 78);
      s.box(0.489, 1.079 + 0.251 * e, -0.013, 0.943, 0.054, 0.426, bronze);
      for (let i = -1; i <= 1; i++) f.put('pot', 0.481 + 0.297 * i, 1.107 + 0.25 * e, 0);
      s.aim(0.037, 1.468, 0, 3.146 - 0.391 * u, 12, 13);
      break;
    case 'z-list':
      f.desktop(true);
      f.put('form', 0, 1.003, 0, 0, 1.134);
      f.put('phone', -0.38, 1.081, 0.015, 0, 1, -88);
      f.cable([-0.379, 1.075, -0.198], [-0.624, 1.079, 0.247], 0.038);
      f.insert('hand', [0.136, 1.189, -0.19 + 0.262 * e], -13, [0.778, 1.51, -0.492 + 0.262 * e]);
      f.link('nib', [0.073, 1.018, -0.078 + 0.269 * e], [0.205, 1.338, -0.17 + 0.262 * e]);
      // Flat handwritten wish entries and checkmarks flush on the parchment page.
      for (let i = 0; i < 4; i++) {
        const w = smooth(u, 0.12 * i, 0.12 * i + 0.24);
        if (w > 0.02) {
          const z = -0.115 + i * 0.068;
          s.box(-0.118, 1.011, z, 0.014, 0.002, 0.014, azure);
          s.box(-0.088 + 0.065 * w, 1.011, z, 0.13 * w, 0.002, 0.007, navy);
        }
      }
      s.aim(-0.052, 1.054, -0.048 + 0.158 * e, 0.763 - 0.119 * u, -14, 56);
      break;
    case 'z-hands':
      f.desktop(true);
      f.actor('fen', 0, 0, -0.868, 0, { nod: 23, left: [-0.214, 1.398, 0.407], right: [0.361, 1.168, 0.423] });
      for (let i = -2; i <= 2; i++) {
        f.put('pot', 0.338 * i, 1, 0.076);
        f.link('whiteLower', [0.338 * i, 1.095, 0.089], [0.338 * i, 1.201 + 0.034 * Math.sin(i + t), 0.132]);
        f.put('claw', 0.338 * i, 1.201 + 0.034 * Math.sin(i + t), 0.132, 0, 0.561, -73);
      }
      f.put('form', 0, 1.111, -0.412, 0, 0.571, 79);
      s.aim(-0.166 + 0.243 * u, 1.383, 0, 2.24 - 0.259 * u, 19, 17);
      break;
    case 'z-listen-in':
      f.stageRoom(true);
      f.actor('june', 0, 0.344, -0.447, 0, { left: [-0.216, 0.741, 0.494] });
      f.put('phone', -0.196, 1.114 + 0.028 * beat, 0.143, 46);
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
      f.set('calendar', -0.697, 0.366, -0.219, 0.432);
      const tall = s.art === 'z-taller',
        known = s.art === 'z-recognized';
      s.box(0, 1.571, -0.474, 6, 3.131, 0.264, navy);
      s.box(0.21, 1.548, -0.317, 0.219, 3.043, 0.09, ivory);
      for (let i = 0; i < 12; i++)
        s.box(0.224, 1.02 + 0.043 * i, -0.259, 0.095 + 0.03 * (i % 3), 0.011, 0.014, i % 2 ? bronze : azure);
      if (!known)
        f.actor('child', -0.122, 0, 0.056, 33, {
          size: 0.636,
          nod: -9 - 27 * e,
          right: [0.257, 1.514, 0.187],
          rightGrip: ([x, y, z]) => {
            if (tall) f.put('phone', x, y + 0.038, z + 0.038, -41, 0.793);
          },
        });
      if (!tall) {
        f.actor('june', 0.811, 0.53, 0.133, -29 - 29 * e, {
          right: [0.256, 0.61, 0.431],
          left: [-0.534, 0.841, 0.073],
          rightGrip: ([x, y, z]) => {
            if (known) f.put('phone', x, y + 0.041, z + 0.038, -69, 0.848);
          },
          receiver: ([x, y, z]) => f.link('nib', [0.231, 1.521, -0.246], [x, y, z + 0.054]),
          lean: known ? 9 - 9 * e : 5,
        });
      }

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
      f.actor('june', 0, 0.734, -1.076, 0, {
        right: [0.286 - 0.113 * e, 0.499 - 0.156 * e, 0.792 + 0.134 * e],
        left: [-0.316, 0.786, 0.245],
        receiver: ([x, y, z]) => f.put('phone', x, y + 0.024, z + 0.062, 82),
      });

      if (file) f.put('bezel', 0, 1.011, 0, 0, 0.527);
      f.put('form', 0.354 - 0.316 * e, 1.033 + 0.152 * (1 - e), -0.238 + 0.279 * e, -21 * (1 - e), 1.168, 18 * (1 - e));
      s.aim(0.147, 1.167, -0.079, file ? 1.937 - 0.484 * u : 1.671, -19, file ? 68 : 23);
      break;
    }
    case 'z-lost-world': {
      s.night(0.8);
      // Frame post-Fracture Vesper cleanly inside the central claims office window bay with
      // hand-painted sea-line continuity and starry dark space around the full rim.
      f.put('office');
      s.planet(2.45, 3.06, -14.5, -14 + 8 * u, 3.35, -6, 16);
      s.put('orbital_freighter', 4.1 - 1.35 * u, 4.15, -10.5, -26, 0.09, -13);
      s.aim(1.6, 3.02 + 0.08 * e, -5.7, 4.25 - 0.4 * u, 9 - 4 * u, 1);
      break;
    }
    case 'z-owner':
    case 'z-unclaimed': {
      const other = s.art === 'z-unclaimed';
      f.put('desk');
      f.set('deed', -0.47, 1.001, -0.094, 0.128, 17);
      f.put('form', 0, 1.005, 0, 0, 1.217);
      const tip: V = [0.04 + 0.174 * e, 1.027 + 0.117 * e, 0.178];
      f.link('nib', tip, [tip[0] + 0.148, tip[1] + 0.32, -0.043]);
      f.insert('hand', [tip[0] + 0.21, tip[1] + 0.226, -0.048], -51, [0.811, 1.566, -0.374], 0.692);
      s.aim(0.016, 1.03, 0.169, 0.366 + 0.117 * e, other ? -26 : 12, other ? 33 : 65);
      break;
    }
    case 'z-see':
    case 'z-turn': {
      const outside = s.art === 'z-see';
      f.desktop(true);
      f.put('chair', 1.674, 0, -4.73, -38);
      const yaw = 7 + 139 * e;
      f.actor('june', 0.046, 0.462, -1.513, yaw, {
        left: [-0.367, 0.689, 0.333],
        receiver: ([x, y, z]) => {
          f.put('phone', x, y + 0.096, z + 0.036, yaw + 72, 0.794);
          f.cable([x, y - 0.064, z + 0.046], [-0.993, 1.031, 0.023], 0.073 + 0.098 * e);
        },
      });
      if (outside) s.aim(0.14, 1.32, -1.247, 5.439, -171, 4, 18);
      else s.aim(0.101 + 0.546 * e, 1.301, -1.283, 3.063 + 0.491 * u, 33, 14);
      break;
    }
    case 'z-long-cord':
    case 'z-green-seat': {
      const top = s.art === 'z-green-seat';
      f.desktop(true);
      f.put('chair', 1.681, 0, -4.538, 15, 1.12);
      // Glide cleanly across the open floor to a point directly in front of the green chair,
      // then back straight into the open seat with generous clearance from armrests and backrest.
      const across = smooth(u, 0, 0.56);
      const seat = smooth(u, 0.56, 0.96);
      const x = 0.35 + 1.56 * across - 0.18 * seat;
      const y = 0.76 - 0.1 * seat;
      const z = -1.44 - 1.68 * across - 1.16 * seat;
      const yaw = 38 - 23 * seat;
      f.actor('june', x, y, z, yaw, {
        size: 0.54,
        left: [-0.354, 0.673, 0.258],
        right: [0.389, 0.503, 0.348],
        receiver: ([hx, hy, hz]) => {
          f.put('phone', hx, hy + 0.063, hz + 0.032, yaw + 76, 0.67);
          f.cable([0.647, 1.049, -0.349], [hx, hy - 0.075, hz + 0.041], 0.72 - 0.45 * e);
        },
      });
      if (top) s.aim(1.25, 0.611, -3.45, 6.532 - 1.029 * e, 18, 74);
      else s.aim(1.18 + 0.26 * u, 0.78, -3.65, 4.4 - 0.65 * u, 12, 7);
      break;
    }
    case 'z-first-rain':
      s.night(0.538);
      f.weather();
      f.put('stairs', 0, 0, 1.338);
      s.launch(0.426, 0, -6.253, 1.138, 0, 'parked');
      s.water(0, 0.017, 1.91, 4.782, 4.158);
      s.fx('ripple', 0.13, 0.033, 2.956, 0.431, 0.581);
      s.fx('mist', -0.382, 0.117, -1.811, 1.311, 0.565);
      for (let i = 0; i < 6; i++)
        if (u > 0.149 * i) s.box(i % 2 ? 0.138 : -0.138, 0.019, 1.719 + 0.347 * i, 0.116, 0.032, 0.236, navy);
      s.aim(0, 2.018 - 1.342 * e, -0.985 + 2.697 * e, 7.14 - 2.39 * e, -17, 3 + 7 * e);
      break;
  }
}
