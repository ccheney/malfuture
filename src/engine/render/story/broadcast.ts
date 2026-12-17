import { Take } from './aurelia.js';
import { roadVehicle, workshop } from './rustborn.js';
import { player } from './prologue.js';
import type { StoryStage } from './stage.js';
import { marshal } from './ironbloom.js';
import { prism, pell } from './glassbone.js';
import { oracle } from './chitin.js';

type V = [number, number, number];
const ink: V = [0.053, 0.072, 0.104],
  gun: V = [0.158, 0.212, 0.255],
  steel: V = [0.446, 0.545, 0.577],
  gold: V = [0.924, 0.569, 0.194],
  copper: V = [0.68, 0.293, 0.122],
  cream: V = [0.939, 0.899, 0.765],
  turquoise: V = [0.053, 0.402, 0.403],
  amber: V = [1, 0.636, 0.17],
  blue: V = [0.214, 0.431, 0.607],
  cyan: V = [0.089, 0.845, 1],
  red: V = [0.859, 0.106, 0.046],
  cocoa: V = [0.441, 0.21, 0.111],
  root: V = [0.383, 1, 0.289],
  paper: V = [0.977, 0.929, 0.805],
  surf: V = [0.538, 0.927, 1],
  sea: V = [0.06, 0.204, 0.305],
  plum: V = [0.448, 0.089, 0.208],
  white: V = [1, 0.975, 0.895];
const rad = Math.PI / 180,
  sides = [-1, 1];
function ease(t: number, a = 0, b = 1) {
  const f = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return f * f * (3 - 2 * f);
}
function pulse(t: number, mid: number, half: number) {
  return ease(half - Math.abs(t - mid), 0, half);
}
function place(x: number, y: number, z: number, yaw: number, dx: number, dy: number, dz: number): V {
  const c = Math.cos(rad * yaw),
    h = Math.sin(rad * yaw);
  return [x + c * dx + h * dz, y + dy, z - h * dx + c * dz];
}
function rod(s: StoryStage, a: V, b: V, width: number, color: V, glow = 0) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2],
    length = Math.hypot(x, y, z);
  if (length < 0.001) return;
  s.box(
    a[0] + x / 2,
    a[1] + y / 2,
    a[2] + z / 2,
    width,
    width,
    length,
    color,
    glow,
    Math.atan2(x, z) / rad,
    -Math.atan2(y, Math.hypot(x, z)) / rad
  );
}

function lead(s: StoryStage, a: V, b: V, sag: number) {
  let prev = a;
  for (let i = 1; i <= 12; i++) {
    const f = i / 12;
    const next: V = [
      a[0] + (b[0] - a[0]) * f,
      a[1] + (b[1] - a[1]) * f - 4 * f * (1 - f) * sag,
      a[2] + (b[2] - a[2]) * f,
    ];
    rod(s, prev, next, 0.021, ink);
    prev = next;
  }
}
function bone(s: StoryStage, id: string, a: V, b: V) {
  const dx = b[0] - a[0],
    dy = b[1] - a[1],
    dz = b[2] - a[2],
    span = Math.hypot(dx, dy, dz);
  if (span < 0.001) return;
  prop(s, id, ...a, Math.atan2(dx, dz) / rad, span, -Math.atan2(dy, Math.hypot(dx, dz)) / rad);
}
type Role = 'nim' | 'ila' | 'dispatch' | 'salvager' | 'clerk' | 'singer' | 'porter' | 'inspector';
type Pose = {
  bend?: number;
  look?: number;
  nod?: number;
  stride?: number;
  crouch?: number;
  left?: V;
  right?: V;
  tilt?: number;
  point?: boolean;
};

// Solve in the torso's own frame. Each elbow bends towards an outboard
// pole so leaning over a bench never sends the forearm through the ribs.
function reach(
  s: StoryStage,
  role: Role,
  human: boolean,
  d: number,
  local: (x: number, y: number, z: number) => V,
  target: V,
  point: boolean,
  yaw: number
) {
  const sx = d * (human ? 0.23 : 0.272),
    sy = human ? 0.408 : 0.448;
  const tx = target[0],
    ty = target[1],
    tz = target[2];
  const radius = human ? 0.257 : 0.309;
  // Hands crossing the body's midline must pass in front of the chest.
  const f = Math.max(0, Math.min(1, (radius + 0.038 - Math.abs(tx)) * 14));
  const clear = ease(ty, -0.238, -0.101) * (1 - ease(ty, 0.799, 0.898)) * f;
  const forward = tz + clear * Math.max(0, 0.276 + 0.056 * ease(ty, 0.451, 0.611) - tz);
  const dx = tx - sx,
    dy = ty - sy,
    dz = forward;
  const length = Math.max(0.001, Math.hypot(dx, dy, dz));
  const ux = dx / length,
    uy = dy / length,
    uz = dz / length;
  const outward = d * (human ? 0.58 : 0.86),
    down = -0.763,
    back = -0.619;
  const direct = ux * outward + uy * down + uz * back;
  const px = outward - ux * direct,
    py = down - uy * direct,
    pz = back - uz * direct;
  // The final 9 cm are the hand. Human wrists stay within reach. The
  // municipal actors have longer sliding piston sleeves at full extension.
  const max = human ? 0.765 : 0.853;
  const span = Math.min(length, max),
    flex =
      Math.sqrt(Math.max(0, (human ? 0.384 : 0.407) ** 2 - span * span * 0.25)) /
      Math.max(0.001, Math.hypot(px, py, pz));
  const ex = d * Math.max(radius + (human ? -0.015 : 0.014), d * (sx + ux * span * 0.464 + px * flex));
  const ey = sy + uy * span * 0.464 + py * flex;
  const ez = Math.max(uz * span * 0.464 + pz * flex, 0.262 - 0.457 * ease(d * tx, 0.091, 0.227));
  const shoulder = local(sx, sy, 0),
    elbow = local(ex, ey, ez);
  const hand = local(sx + ux * span, sy + uy * span, uz * span);
  const vx = hand[0] - elbow[0],
    vy = hand[1] - elbow[1],
    vz = hand[2] - elbow[2];
  const dist = Math.max(0.093, Math.hypot(vx, vy, vz));
  const wrist: V = [hand[0] - (0.089 * vx) / dist, hand[1] - (0.089 * vy) / dist, hand[2] - (0.089 * vz) / dist];
  bone(s, role + 'Arm', shoulder, elbow);
  prop(s, role === 'ila' ? 'skinElbow' : role === 'nim' ? 'nimElbow' : 'joint', ...elbow, yaw);
  bone(s, human ? role + 'Forearm' : 'forearm', elbow, wrist);
  const grip = human ? 'skinHand' : point ? 'point' : 'hand';
  prop(
    s,
    grip + (d > 0 ? 'R' : ''),
    ...hand,
    Math.atan2(vx, vz) / rad,
    1,
    90 - Math.atan2(vy, Math.hypot(vx, vz)) / rad,
    42 * d
  );
  if (role === 'ila' && d > 0) {
    const mid = local((sx + ex) / 2, (sy + ey) / 2, ez / 2);
    const vx = elbow[0] - shoulder[0],
      vy = elbow[1] - shoulder[1],
      vz = elbow[2] - shoulder[2];
    prop(s, 'band', ...mid, Math.atan2(vx, vz) / rad, 1, -Math.atan2(vy, Math.hypot(vx, vz)) / rad);
  }
  return hand;
}
// Pose about the hips. Pin the feet to the ground and solve knees from the
// moving pelvis so that standing, kneeling and leaning use the same outfit.
export function actor(s: StoryStage, role: Role, x: number, y: number, z: number, yaw = 0, p: Pose = {}) {
  const human = role === 'nim' || role === 'ila',
    step = p.stride ?? 0,
    crouch = p.crouch ?? 0;
  const lean = (p.bend ?? 0) + Math.sin(2.6 * s.time + z) * 0.8;
  const hip = y + 0.92 - 0.48 * crouch - 0.043 * step * step;
  const local = (dx: number, dy: number, dz: number): V =>
    place(
      x,
      hip,
      z,
      yaw,
      dx,
      dy * Math.cos(lean * rad) - dz * Math.sin(lean * rad),
      dz * Math.cos(lean * rad) + dy * Math.sin(lean * rad)
    );
  const shell = role === 'nim' && s.art === 'w-film' ? 'diver' : role;
  s.put('bcFilm_' + shell + 'Body', x, hip, z, yaw, 1, lean);
  s.put(
    'bcFilm_' + shell + 'Head',
    ...local(0, human ? 0.626 : 0.732, 0),
    yaw + (p.look ?? 0),
    1,
    lean + (p.nod ?? 0),
    p.tilt ?? 0
  );
  const hands: V[] = [];
  for (const d of sides) {
    const pelvis = local(d * 0.118, 0, 0);
    const rise = 0.128 * Math.max(0, -d * step) * (1 - Math.abs(step)) * 4;
    const ankle = place(x, y, z, yaw, 0.139 * d, 0.114 + rise, d * step * 0.277 + crouch * 0.197);
    const gap = Math.hypot(hip - ankle[1], d * step * 0.277 + crouch * 0.197);
    const knee = place(
      x,
      (hip + ankle[1]) / 2,
      z,
      yaw,
      0.137 * d,
      0,
      Math.sqrt(Math.max(0, 0.413 ** 2 - (gap / 2) ** 2)) + 0.137 * d * step
    );

    const suit = human ? 'human' : 'worker';
    bone(s, suit + 'Thigh', pelvis, knee);
    prop(s, human ? 'knee' : 'joint', ...knee, yaw, 1.123);
    bone(s, suit + 'Calf', knee, ankle);
    s.put('bcFilm_boot', ...ankle, yaw, 1, step * d * 7);
    const target = d < 0 ? p.left : p.right;
    let grip: V = [d * 0.345, -0.223, -d * step * 0.247 + 0.091];
    if (target) {
      const [tx, ty, tz] = place(0, 0, 0, -yaw, target[0] - x, target[1] - hip, target[2] - z);
      grip = [
        tx,
        ty * Math.cos(lean * rad) + tz * Math.sin(lean * rad),
        tz * Math.cos(lean * rad) - ty * Math.sin(lean * rad),
      ];
    }
    hands.push(reach(s, role, human, d, local, grip, p.point ?? false, yaw));
  }
  return hands;
}
function sweep(s: StoryStage, x: number, z: number, yaw: number, y = 0, tilt = 0, look = 0, spin = 1) {
  const brush = place(x, y, z, yaw, 0, 0.015, 0.51);
  s.put('bcFilm_drive', x, y, z, yaw, 1, tilt);
  s.put('auFilm_sweeper', x, y, z, yaw + look, 1, tilt);
  s.put('bcFilm_brush', ...brush, yaw + spin * 237 * s.time);
}

function prop(s: StoryStage, key: string, x = 0, y = 0, z = 0, yaw = 0, size = 1, pitch = 0, roll = 0) {
  s.put('bcFilm_' + key, x, y, z, yaw, size, pitch, roll);
}

function rain(s: StoryStage) {
  s.fx('rain', 0, 0, -1, 5.5, 0.79, -0.34, -1, 0);
}
function lamp(s: StoryStage, x = 0, y = 0, z = 0, k = 1, lit = true) {
  // Offset the cantilever to place its bulb on the acting mark.
  const size = 1.347 * k;
  s.put(lit ? 'campaign_lamp_service_lit' : 'campaign_lamp_off', x - size * (lit ? 0.48 : 0.36), y, z, 0, size);
  if (lit && k > 0.5) s.fx('glow', x, y + 1.942 * size, z, 0.373 * size, 0.482);
}
function railing(s: StoryStage, x: number, y: number, z: number) {
  for (const d of sides) s.put('campaign_detail_harbor_rail', x + d, y, z, 0, 1.007);
}
function arcade(s: StoryStage, z = -7) {
  for (let i = -3; i <= 3; i++) prop(s, 'arcade', i * 4.65, 0, z);
}
function room(s: StoryStage) {
  prop(s, 'board');
  for (const d of sides)
    for (let i = -1; i <= 1; i++) {
      prop(s, 'counter', d * 1.344, 0, 2 * i, -90 * d);
      prop(s, 'gingham', d * 1.612, 0, 2 * i, -90 * d);
    }
  for (const d of sides) {
    s.box(d * 1.177, 1.23, -2.743, 0.947, 2.41, 0.221, turquoise);
    s.box(d * 0.723, 1.167, -2.607, 0.063, 2.29, 0.123, gold);
  }
  s.box(0, 2.436, -2.72, 3.281, 0.389, 0.287, turquoise);
  s.box(0, 2.619, 0, 3.334, 0.13, 6, gun);
  for (const z of [-2, 0, 2]) s.box(0, 2.536, z, 0.339, 0.049, 0.189, cream, 0.64);
}
function switchPanel(s: StoryStage, x: number, y: number, z: number, on: number) {
  prop(s, 'contact', x, y, z);
  prop(s, 'switch', x, y, z + 0.049, 48 - 96 * on);
}
function meter(s: StoryStage, x: number, y: number, z: number, angle: number) {
  prop(s, 'meter', x, y, z);
  rod(
    s,
    [x, y, z + 0.098],
    [x + 0.156 * Math.sin(angle * rad), y + 0.156 * Math.cos(angle * rad), z + 0.098],
    0.014,
    red
  );
}
function clinic(s: StoryStage) {
  const { art, t, u } = s,
    v = ease(u);
  s.night(0.627 - 0.066 * s.index);
  switch (art) {
    case 'w-test-plate': {
      s.water(0, 0.171, 0, 44, 35);
      s.put('ninePier', 0, 0, 0);
      s.put('campaign_plate_armed', 0, 0.611, 0, 0, 1.19);
      for (const d of sides) {
        s.box(d * 0.71, 0.626, 0, 0.129, 0.056, 6, steel);
        s.box(d * 1.787, 2.613, 0, 0.17, 5.222, 0.228, gun);
      }
      // The fortieth light is the clinic itself.
      for (let i = 0; i < 39; i++) {
        const x = ((i % 13) - 6) * 1.54,
          z = -5 - Math.floor(i / 13) * 3.81;
        lamp(s, x, 0.181, z, 0.46);
        if (i % 3 === 1) s.fx('ripple', x, 0.178, z, 0.493, 0.408, 0, 0, 0, i);
      }
      const fall = ease(u, 0.278, 0.68),
        y = 2.473 - fall * 1.257 + 0.133 * ease(u, 0.89),
        x = 0.217 * (1 - fall) * Math.cos(t * 1.86);
      prop(s, 'shippingMass', x, y, 0);
      for (const d of sides)
        for (const e of sides) rod(s, [x + d * 0.432, y + 0.461, 0.421 * e], [x, y + 1.677, 0], 0.059, steel);
      rod(s, [x, y + 1.64, 0], [0, 6, 0], 0.047, ink);
      s.aim(0, 1.593 - v * 0.214, 0, 6.32 - v * 2.278, 12 - 16 * v, 27 - 21 * v);
      break;
    }
    case 'w-straightedge': {
      room(s);
      const y = 0.071 + 0.412 * (1 - ease(u, 0.086, 0.641));
      s.box(0, y, -0.159, 1.309, 0.021, 0.079, steel);
      for (let j = -10; j <= 10; j++)
        s.box(j * 0.057, y + 0.011, -0.137, 0.006, 0.004, j % 5 === 0 ? 0.053 : 0.024, ink);
      // Hinged brass wall mount bolted onto the right counter fascia, lowering the ruler.
      s.box(0.985, 0.51, -0.19, 0.06, 0.14, 0.14, gun);
      prop(s, 'pin', 0.955, 0.51, -0.19, 90, 0.85);
      const elbow: V = [0.74, 0.44 + 0.09 * (1 - ease(u, 0.086, 0.641)), -0.175];
      rod(s, [0.955, 0.51, -0.19], elbow, 0.044, gold);
      prop(s, 'pin', ...elbow, 0, 0.72);
      rod(s, elbow, [0.516, y + 0.022, -0.172], 0.038, copper);
      prop(s, 'pin', 0.516, y + 0.022, -0.172, 0, 0.52);
      // Articulated brass pencil carriage sliding the yellow pencil along the ruler.
      const px = 0.544 - 1.084 * ease(u, 0.571, 0.925);
      const pMount: V = [0.89, 0.14, 0.12],
        pJoint: V = [0.35 + px * 0.45, 0.19, 0.04];
      s.box(0.96, 0.14, 0.12, 0.06, 0.1, 0.1, gun);
      rod(s, pMount, pJoint, 0.022, gold);
      prop(s, 'pin', ...pJoint, 0, 0.52);
      rod(s, pJoint, [px - 0.05, 0.088, -0.075], 0.018, copper);
      prop(s, 'yellow', px, 0.077, -0.094, -5, 1, 0, 2);
      s.aim(0.141 - 0.247 * v, 0.109 + 0.36 * (1 - v), -0.148, 2.443 - 1.457 * v, -21 + 31 * v, 17 + 32 * v);
      break;
    }
    case 'w-wakeful': {
      lamp(s, 1.384, 0, -3.082);
      const [keeperLeft] = actor(s, 'porter', 0.72, 0, -3.016, 22, {
        left: [0.46, 1.62, -2.88],
        look: -12 - 25 * v,
      });
      s.put('ibFilm_phone', keeperLeft[0], keeperLeft[1], keeperLeft[2], 32, 0.52, -12, 18);
      // Clinic bed with headboard and tilted pillow placed behind the reclining patient.
      s.box(0.08, 0.32, 0.14, 2.42, 0.56, 1.08, cream);
      s.box(0.38, 0.66, 0.14, 1.72, 0.18, 1.04, copper);
      s.box(-1.12, 0.88, 0.14, 0.12, 1.12, 1.12, gun);
      s.box(-0.96, 0.86, 0.14, 0.24, 0.48, 0.94, white, 0, 0, -18);
      actor(s, 'clerk', -0.62, -0.16, 0.14, 72, {
        crouch: 0.68,
        tilt: 12,
        bend: -12,
        right: [-0.26, 1.24 + 0.32 * ease(u, 0.24, 0.58), -0.12],
      });
      s.box(0, 0.633, -0.951, 5.334, 1.25, 0.145, gun);
      for (const d of sides) s.box(d * 1.477, 2.123, -0.957, 0.177, 2.049, 0.212, steel);
      rain(s);
      s.aim(-0.42, 1.44, 0.05, 2.18 - 0.331 * v, -9 + 17 * v, -2);
      break;
    }
    case 'w-switch-out': {
      const x = 0.123 * v,
        y = 1.123 - 0.087 * v;
      s.box(-0.41, 1.143, -0.312, 1.104, 2.43, 0.172, turquoise);
      // Align empty recessed wall socket directly behind switch origin.
      s.box(-0.02, 1.123, -0.221, 0.16, 0.19, 0.024, ink);
      for (const d of sides) prop(s, 'pin', -0.02 + d * 0.06, 1.123 + d * 0.078, -0.208, 0, 0.206);

      lamp(s, 0.997, 0, -2.846);
      actor(s, 'porter', 0.678, 0, 0.262, -127, { nod: 21, bend: 7, right: [x + 0.098, y - 0.036, -0.014] });
      switchPanel(s, x, y, 0, v);
      for (const d of sides) {
        rod(s, [x + 0.044 * d, y + 0.115, 0], [x + 0.072 * d, y + 0.178, -0.032], 0.011, copper);
        rod(s, [x + 0.072 * d, y + 0.178, -0.032], [x + 0.045 * d, y + 0.195, -0.072], 0.011, copper);
      }
      s.aim(x, y + 0.015, 0, 0.843 - 0.231 * v, 10 + 2 * v, -9);
      break;
    }
    case 'w-scale-visit': {
      const y = 0.047 + 0.712 * (1 - ease(u, 0.241, 0.64));
      arcade(s);
      s.put('campaign_plate_idle', 0.526, 0.024, 0, 0, 0.355);
      // Low iron manifold rail & brass conduit linking the six dial gauges to the scale plate.
      s.box(-1.41, 0.09, -0.05, 3.16, 0.18, 0.18, gun);
      rod(s, [-2.75, 0.08, 0.04], [0.22, 0.06, 0.02], 0.028, gold);
      for (let i = 0; i < 6; i++) {
        const mx = -0.078 - i * 0.531;
        s.box(mx, 0.18, -0.03, 0.07, 0.16, 0.07, gun);
        meter(s, mx, 0.325, 0, i === 0 ? -52 + 98 * ease(u, 0.645, 0.726) + 6 * pulse(u, 0.775, 0.084) : -52);
      }
      prop(s, 'calibration', 0.538, y, 0);
      actor(s, 'salvager', 0.897, 0, -0.551, -13, {
        bend: 16 + 27 * v,
        nod: 19,
        crouch: 0.464 * ease(u, 0.211, 0.636),
        left: [0.538, y + 0.404, 0],
      });
      s.aim(-0.826 + 1.106 * v, 0.796, 0, 3.608 - 0.714 * v, 33 - 28 * v, 17);
      break;
    }
    case 'w-coat': {
      arcade(s);
      const cover = ease(u, 0.226, 0.665);
      // Use the compact baffle lamp body with a dimming bulb & glow so the brown coat wraps cleanly over the hood without any halo ring piercing through it.
      const lampScale = 1.347;
      s.put('campaign_lamp_off', -lampScale * 0.36, 0, 0, 0, lampScale);
      s.box(0, 2.47, 0, 0.28, 0.13, 0.28, white, 1.15 * (1 - 0.88 * cover));
      s.fx('glow', 0, 2.47, 0, 0.54, 0.68 * (1 - 0.88 * cover));
      for (const d of sides) rod(s, [-0.95 + 0.259 * d, 0, 0.51], [-0.95 + 0.259 * d, 1.233, 0], 0.078, steel);
      for (let i = 0; i <= 5; i++) s.box(-0.95, 0.242 * i, 0.511 - 0.102 * i, 0.632, 0.032, 0.139, steel);
      const x = -0.36 * (1 - cover),
        y = 2.44 + 0.26 * cover + 0.2 * Math.sin(cover * Math.PI);
      const [lHand, rHand] = actor(s, 'inspector', -0.82, 1.211, 0.167, 74, {
        bend: 22 * cover,
        nod: -14,
        right: [x - 0.18, y + 0.06, 0.24],
        left: [x - 0.18, y + 0.06, 0.02],
      });
      const cx = (lHand[0] + rHand[0]) * 0.5 + 0.18 + 0.06 * cover,
        cy = (lHand[1] + rHand[1]) * 0.5 - 0.08 + 0.06 * cover,
        cz = (lHand[2] + rHand[2]) * 0.5 - 0.06 * cover;
      s.put('zFilm_coat', cx, cy, cz, 0, 1.0, 6 * cover, 3 * Math.sin(t));
      prop(s, 'lapels', cx, cy, cz, 0, 1.0, 6 * cover, 3 * Math.sin(t));
      s.aim(-0.263, 2.24, 0, 4.404 - 0.518 * v, -26 + 29 * v, -11);
      break;
    }
  }
}

// Separate field-rig pivots let seated delegates stand and raise one hand.
// In particular, a vote replaces the right tool instead of adding a third arm.
function delegate(
  s: StoryStage,
  index: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  stand = 1,
  vote?: number
) {
  const court = index % 3 !== 1;
  const rig = court ? 'unit:aurelia:engineer:' : 'unit:rustborn:engineer:';
  const k = (court ? 1.733 : 1.827) + 0.031 * (index % 3);
  const hip = court ? 0.391 : 0.311,
    torso = court ? 0.45 : 0.31;
  const sit = 1 - stand,
    h = y - 0.169 * sit;
  const local = (dx: number, dy: number, dz: number) => place(x, h, z, yaw, k * dx, k * dy, k * dz);
  s.put(rig + 'body', x, h, z, yaw, k);
  s.put(rig + 'torso', ...local(0, torso, 0), yaw, k, 5 * sit);
  for (const side of sides) {
    const limb = side === 1 ? 'R' : 'L';
    s.put(rig + 'leg' + limb, ...local(side * (court ? 0.06 : 0.07), hip, 0), yaw, k, -sit * 41);
    const mount = local(side * 0.168, court ? 0.506 : 0.501, 0.053);
    if (side < 0 || vote === undefined) s.put(rig + 'tool' + limb, ...mount, yaw, k, 24 + sit * 5);
    else {
      const arm = local(0.191, 0.477 + 0.192 * vote, 0.236 - 0.131 * vote);
      const hand = local(0.185, 0.571 + vote * 0.307, 0.359 - 0.272 * vote);
      bone(s, 'inspectorArm', mount, arm);
      prop(s, 'joint', ...arm, yaw);
      bone(s, 'forearm', arm, hand);
      prop(s, 'handR', ...hand, yaw, 1.136, 0);
    }
  }
}

function bells(s: StoryStage, strike = 0) {
  arcade(s);
  s.box(0, 6.087, -3.532, 16.934, 0.242, 0.379, gun);
  for (let j = -2; j <= 2; j++) {
    const a = j === 0 ? strike : 0;
    prop(s, 'bell', 3.201 * j, 5.988, -3.532, 0, 1, 0, -0.174 * a);
    prop(s, 'clapper', 3.201 * j, 5.988, -3.532, 0, 1, 0, a);
  }
}
function booth(s: StoryStage) {
  s.put('campaign_shop_base_ironbloom_booth', -1.543, 0, -0.729, 0, 0.472);
  s.put('campaign_detail_base_ironbloom_tickets', -1.216, 1.023, 0.836, 0, 0.143);
  s.box(-1.145, 0.911, 0.876, 1.177, 0.122, 0.285, gold);
  for (const d of sides) s.box(-1.148 + 0.477 * d, 0.469, 0.88, 0.089, 0.928, 0.119, gun);
  s.put('frontierHaulTruck', 1.19, 0, -0.824, 0, 2);
  prop(s, 'glovebox', 1.19, 0, 0);
}
function note(s: StoryStage, x: number, y: number, z: number, strength: number, phase = 0) {
  if (strength < 0.01) return;
  for (let i = -2; i <= 2; i++)
    s.box(
      x + i * 0.038,
      y,
      z,
      0.013,
      0.019 + 0.047 * Math.abs(Math.sin(s.time * 8 + phase + i * 0.54)) * strength,
      0.018,
      amber,
      0.53 + 0.48 * strength
    );
}
function resonator(s: StoryStage) {
  const { u, t, art, time } = s,
    v = ease(u);
  s.night(0.448);
  switch (art) {
    case 'w-resonator': {
      // Wide harbor water extending far beyond the lens so no pond edge is ever visible.
      s.water(0, 0.096, -12, 180, 160);
      for (let i = -3; i <= 3; i++) s.put('ninePier', 10 * i, 0, 12.5);
      // Distant harbor lights and pier silhouettes across the dark basin.
      for (let i = -4; i <= 4; i++) {
        const bx = i * 9.5,
          bz = -16 - (Math.abs(i) % 3) * 7.5;
        lamp(s, bx, 0.12, bz, 0.55);
        if (i % 2 === 0) s.fx('ripple', bx, 0.11, bz + 1.4, 0.85, 0.42, 0, 0, 0, i + 9);
      }
      // Resonator Spire central shaft & spiral railway climbing to the lookout deck.
      s.box(0, 2.35, 1.528, 2.2, 4.7, 2.2, gun);
      for (let i = 0; i < 46; i++) {
        const a = i * 0.173;
        s.box(
          3.01 * Math.cos(a),
          0.706 + i * 0.099,
          3.014 * Math.sin(a) + 1.529,
          1.038,
          0.108,
          0.582,
          i % 4 === 0 ? gold : gun,
          0,
          -a / rad
        );
        if (i % 3 === 0)
          s.box(
            3.452 * Math.cos(a),
            0.811 + i * 0.099,
            3.459 * Math.sin(a) + 1.529,
            0.065,
            0.083,
            0.165,
            amber,
            0.7,
            -a / rad
          );
      }
      s.box(0, 4.51, 1.528, 6.4, 0.28, 4.4, steel);
      s.box(0, 4.68, 1.528, 6.55, 0.06, 4.55, gold);
      s.put('campaign_site_deedBooth', 0, 4.719, 1.479, 0, 0.616);
      // Curved bronze spire ribs & overhead circular bell gantry supporting all five bells.
      const ringZ = -2.75,
        ringR = 6.88;
      for (let i = -3; i <= 3; i++) {
        const a = i * 0.457;
        const top: V = [ringR * Math.sin(a), 9.26, ringR * Math.cos(a) + ringZ];
        const mid: V = [ringR * 1.08 * Math.sin(a), 6.95, ringR * 1.08 * Math.cos(a) + ringZ];
        const base: V = [ringR * 0.94 * Math.sin(a), 0.12, ringR * 0.94 * Math.cos(a) + ringZ];
        rod(s, base, mid, 0.22, gun);
        rod(s, mid, top, 0.18, copper);
        rod(s, top, [0, 10.6, ringZ], 0.14, gold);
        if (i < 3) {
          const b = (i + 1) * 0.457;
          const nextTop: V = [ringR * Math.sin(b), 9.26, ringR * Math.cos(b) + ringZ];
          rod(s, top, nextTop, 0.2, copper);
          rod(
            s,
            [ringR * Math.sin(a), 8.92, ringR * Math.cos(a) + ringZ],
            [ringR * Math.sin(b), 8.92, ringR * Math.cos(b) + ringZ],
            0.11,
            gold
          );
        }
        if (Math.abs(i) <= 2) {
          prop(s, 'bell', ringR * Math.sin(a), 9.18, ringR * Math.cos(a) + ringZ);
          prop(s, 'clapper', ringR * Math.sin(a), 9.18, ringR * Math.cos(a) + ringZ);
        }
      }
      s.box(0, 10.62, ringZ, 0.72, 0.42, 0.72, gold);
      s.aim(0, 6.2 + 0.6 * v, 0.2, 16.2 - 3.6 * v, 18 - 24 * v, 26 - 14 * v, 46);
      break;
    }
    case 'w-bargain': {
      bells(s);
      booth(s);
      const x = -0.718 - ease(u, 0.351, 0.622) * 0.272,
        y = 1.028 + 0.241 * ease(u, 0.408, 0.734);
      const [salvagerLeft] = actor(s, 'salvager', -0.31, 0, 1.624, -117, {
        look: 11 + 31 * pulse(u, 0.74, 0.21),
        left: [x + 0.042, y - 0.021, 1.106],
        bend: 9,
      });
      actor(s, 'clerk', -1.221, 0, 0.422, 21, { look: 25 * v, right: [-0.932, 1.172, 0.987], tilt: -11 * v });
      for (let i = 0; i < 3; i++)
        prop(
          s,
          'coin',
          salvagerLeft[0] - 0.014 * i,
          salvagerLeft[1] + 0.02 + 0.01 * i,
          salvagerLeft[2] - 0.015,
          17 * i
        );
      s.aim(-0.253 - 0.55 * v, 1.231, 0.968, 5.67 - 3.091 * v, 7 + 34 * v, 8);
      break;
    }
    case 'w-glovebox': {
      booth(s);
      const reply = ease(t, 1.815, 2.262);
      prop(s, 'passenger', 1.19, 1.274, 1.539, -23 * reply, 1, -13 * reply, 4 * Math.sin(t * 3));
      s.aim(1.141, 1.415, 1.556, 1.224 - 0.637 * v, 30 - 24 * v, 13);
      break;
    }
    case 'w-bends': {
      bells(s);
      booth(s);
      prop(s, 'passenger', 1.19, 1.274, 1.539, -10 - 21 * v);
      const lean = ease(u, 0.04, 0.406);
      actor(s, 'clerk', 0.292, 0, 1.944, 108, {
        bend: 9 + 22 * lean,
        nod: -13 * lean,
        tilt: 21 * lean,
        right: [0.784, 1.226, 1.581],
      });
      s.aim(0.893, 1.429, 1.612, 1.815 - 0.395 * v, -10 + 16 * v, 12);
      break;
    }
    case 'w-standing': {
      const since = time - 3.24;
      bells(s, 34 * Math.cos(since * 3.274) * Math.exp(-0.697 * Math.abs(since)) * ease(since, -0.474, 0));
      for (let i = -7; i <= 7; i++) {
        const x = i * 0.944,
          z = i * i * 0.025;
        const rise = ease(since, -0.028 + 0.054 * Math.abs(i), 0.623 + 0.056 * Math.abs(i));
        prop(s, 'seat', x, 0, z - 0.118, -i * 3);
        if (Math.abs(i) < 3)
          actor(s, i === 0 ? 'singer' : i % 2 ? 'inspector' : 'porter', x, 0, z + 0.087, -i * 3, {
            crouch: 1 - rise,
            nod: -32 * rise,
            tilt: i,
          });
        else delegate(s, i + 9, x, 0, z + 0.141, -i * 3, rise);
      }
      s.aim(-1.039 + 2.923 * v, 0.717 + 0.646 * v, 0, 5.144 + 1.117 * v, -56 + 32 * v, 1 - 5 * v, 45);
      break;
    }
    case 'w-rooftop': {
      bells(s);
      booth(s);
      // Lift clear above the orange visor lip first, then arc over and settle flush onto the roof pad.
      const up = ease(u, 0.06, 0.5),
        across = ease(u, 0.48, 0.86),
        settle = ease(u, 0.78, 0.98);
      const x = 1.19 - 0.167 * across,
        y = 1.274 + 0.94 * up + 0.1 * Math.sin(Math.PI * across) - 0.178 * settle,
        z = 1.539 - 0.638 * across;
      prop(s, 'passenger', x, y, z, -23 * across, 1, 0, -5 * Math.sin(Math.PI * up));
      const sx = 0.58,
        sz = 1.96,
        turn = Math.atan2(x - sx, z - sz) / rad;
      actor(s, 'salvager', sx, 0.68, sz, turn, {
        left: place(x, y, z, turn, -0.096, 0.11, 0.01),
        right: place(x, y, z, turn, 0.096, 0.11, 0.01),
        bend: 22 - 12 * up + 10 * across,
        crouch: 0.56 * (1 - up),
        nod: 8 - 30 * up,
      });
      s.put('campaign_detail_harbor_supply', 0.56, 0, 1.98, 0, 0.72);
      s.aim(1.003, y + 0.099, z, 2.25 - 0.28 * v, -36 - 10 * v, 20 - 10 * v);
      break;
    }
    case 'w-listen': {
      bells(s);
      booth(s);
      const direct = ease(t, 1.361, 2.091),
        p: V = [1.654, 2.176 + 0.347 * direct, 1.157];
      prop(s, 'passenger', 1.023, 2.036, 0.901, -21 + 34 * direct, 1, -17 * direct);
      s.put('campaign_detail_harbor_supply', 2.55, 0, 1.514, 0, 0.74);
      actor(s, 'salvager', 2.465, 0.69, 1.52, -132, { bend: 18, nod: -21 * direct, right: p, point: true });
      s.aim(1.397, 2.225 + 0.102 * direct, 0.966, 1.211 + 0.438 * direct, 7 - 9 * v, 5 - 12 * v, 43);
      break;
    }
    case 'w-missing': {
      bells(s);
      booth(s);
      const shrug = pulse(u, 0.507, 0.443);
      actor(s, 'salvager', 0.142, 0, 2.001, 19, {
        tilt: 14 * shrug,
        nod: -16,
        left: [-0.276, 1.004 + 0.404 * shrug, 2.403],
        right: [0.702, 1.004 + 0.401 * shrug, 2.177],
      });
      s.aim(0.147, 1.426, 2.042, 2.384 - 0.523 * v, -25 + 8 * v, 15);
      break;
    }
    case 'w-then':
    case 'w-third': {
      const launch = art === 'w-then';
      s.night(0.218);
      s.water(0, 0.14, -14, 170, 150);
      for (let i = 0; i < 3; i++) s.put('ninePier', 2.143, 0, -5.912 + i * 5.953);
      for (const x of [-11, -7]) {
        s.put('sacred_resonator', x, 0.114, -9, 0, 1.479);
        for (const d of sides) rod(s, [x + 0.865 * d, 4.951, -9], [x + 0.864 * d, 6.742, -9], 0.112, gold);
        prop(s, 'bell', x, 6.742, -9, 0, 0.634);
        prop(s, 'clapper', x, 6.742, -9, 0, 0.634, 0, 17 * Math.sin(5 * t));
      }
      s.launch(2.361, 0.603, -6.731, 2.03, 0, 'parked');
      s.put('core_socket_ring', 0, 0.651, 1.984, 180, 0.447);
      s.put('singularity_core', 0, 0.718, 1.984, 4 + 77 * v, 0.494);
      s.fx('glow', 0, 1.182, 1.984, 0.266, 0.38 + 0.421 * v);
      s.fx('ripple', 0, 0.789, 1.984, 0.871, 0.413);
      if (launch) s.aim(0, 6.039, -4.834, 22.427 - 3.275 * v, 21 - 18 * v, 14 - 7 * v, 45);
      else s.aim(0, 1.149, 1.956, 2.263 - 1.02 * v, -36 + 34 * v, 10);
      break;
    }
    case 'w-second': {
      const elapsed = time - 12.59;
      const ring = ease(elapsed, -0.487, 0) * Math.cos(elapsed * 3.28) * Math.exp(-0.962 * Math.abs(elapsed));
      bells(s, 37 * ring);
      s.aim(0, 4.763, -3.532, 3.869 - 1.674 * v, -15 + 23 * v, -47 - 34 * v, 55);
      break;
    }
    case 'w-wait': {
      booth(s);
      const answer = ease(u, 0.69, 0.834);
      prop(s, 'passenger', 1.023, 2.036, 0.901, 9 - 24 * answer, 1, -11 + 14 * answer, -6 * answer);
      s.aim(1.023, 2.184, 0.953, 0.815 - 0.245 * v, 4 + 19 * v, 7);
      break;
    }
    case 'w-correction': {
      bells(s);
      s.put('campaign_shop_base_ironbloom_booth', -2.942, 0, -2.32, 0, 0.472);
      const hum = ease(time, 21.381, 21.848),
        correct = ease(time, 23.214, 23.808);
      actor(s, 'salvager', -0.62, 0, 0.04, 14, { tilt: -7 * hum, look: 16 * correct });
      actor(s, 'singer', 0.58, 0, -0.02, -16, {
        tilt: 8 * correct,
        look: -12 * correct + 6 * correct * Math.sin(t * 7),
        left: [0.24, 1.2 + 0.54 * correct, 0.34],
        point: true,
      });
      note(s, -0.58, 1.577, 0.24, hum * (1 - correct));
      note(s, 0.54, 1.581, 0.24, ease(time, 23.28, 23.358), 2);
      s.aim(-0.24 + 0.465 * v, 1.581, 0.08, 2.48 - 0.345 * v, 10 - 24 * v, -7);
      break;
    }
    case 'w-chorus': {
      bells(s);
      booth(s);
      prop(s, 'passenger', 1.023, 2.036, 0.901, -17 + 39 * v);
      const voices: Role[] = ['singer', 'salvager', 'porter', 'inspector', 'clerk', 'porter'];
      for (let i = 0; i < voices.length; i++) {
        const a = (i - 2.5) * 0.42,
          join = ease(t, 0.071 + i * 0.321, 0.65 + i * 0.329);
        const x = 1.12 + 2.04 * Math.sin(a),
          z = 1.18 + 1.52 * Math.cos(a);
        actor(s, voices[i], x, 0, z, 180 + a / rad, {
          nod: -16 * join + 2 * Math.sin(t * 5 + i),
          tilt: join * 9 * Math.sin(t * 1.25 + i),
          right: place(x, 1.024 + 0.312 * join, z, 180 + a / rad, 0.316, 0, 0.232),
        });
        note(s, x - 0.214 * Math.sin(a), 1.568, z - 0.217 * Math.cos(a), join, i);
      }
      s.aim(1.022, 1.31, 1.417, 5.541 + 1.484 * v, 24 - 35 * v, 44 + 17 * v);
      break;
    }
    case 'w-disk': {
      // Extreme dawn macro under the Number Nine: amber dawn shaft through a rusted floor hole,
      // steel bogie axle & flanged wheel beside it, wet ramp planks & rails below.
      s.night(0.24);
      const fall = ease(u, 0.08, 0.94),
        flutter = Math.sin(Math.PI * fall),
        x = 0.068 * Math.sin(fall * 7.6) * flutter,
        z = 0.024 * Math.cos(fall * 5.2) * flutter;
      // Overhead dark iron tram underfloor framing the rusted hole at (0, 1.04, 0).
      for (const d of sides) {
        s.box(d * 0.56, 1.05, 0, 1.02, 0.09, 2.2, gun);
        s.box(0, 1.05, d * 0.56, 0.12, 0.09, 1.02, gun);
        // Rusted iron lip around the drain hole.
        s.box(d * 0.056, 1.01, 0, 0.018, 0.024, 0.125, copper);
        s.box(0, 1.01, d * 0.056, 0.125, 0.024, 0.018, copper);
        // Longitudinal chassis girders under the tram body.
        s.box(d * 0.44, 0.94, 0, 0.08, 0.14, 2.2, ink);
        // Steel tram rails on the wet ramp below.
        s.box(d * 0.44, 0.085, 0, 0.055, 0.075, 2.6, steel);
      }
      // Warm golden dawn light through the rusted floor hole (no harsh cyan beam).
      s.box(0, 1.11, 0, 0.13, 0.012, 0.13, amber, 1.2);
      s.fx('glow', 0, 1.04, 0, 0.16, 0.68);
      // Wet timber ramp planks over the flooded harbor basin (water seated cleanly below plank tops).
      for (let j = -9; j <= 9; j++) {
        s.box(0, 0.036, j * 0.18, 2.4, 0.046, 0.152, j % 2 ? cocoa : gun);
      }
      s.water(0, 0.038, 0, 16, 16);
      // Steel bogie axle, suspension spring, and flanged tram wheel behind/beside the fall path.
      rod(s, [-0.52, 0.36, -0.32], [0.52, 0.36, -0.32], 0.072, steel);
      for (const d of sides) {
        s.box(d * 0.42, 0.36, -0.32, 0.09, 0.56, 0.56, ink);
        s.box(d * 0.42, 0.36, -0.32, 0.095, 0.42, 0.42, gun, 0, 0, 0, 45);
        s.box(d * 0.415, 0.36, -0.32, 0.105, 0.18, 0.18, steel);
        // Bogie sideframe beam & coil damper.
        s.box(d * 0.48, 0.48, -0.14, 0.06, 0.11, 0.85, gun);
        s.box(d * 0.48, 0.72, -0.32, 0.08, 0.36, 0.08, copper);
      }
      // Gently tumbling matte cream ticket chad settling flush onto the wet timber plank.
      const y = 0.94 - 0.874 * fall;
      prop(
        s,
        'disk',
        x,
        y,
        z,
        t * 96,
        1.4,
        (24 + 32 * Math.sin(t * 2.6)) * (1 - 0.9 * ease(fall, 0.72, 1)),
        22 * Math.cos(t * 2.9) * (1 - 0.9 * ease(fall, 0.72, 1))
      );
      s.fx('glow', x, y + 0.015, z - 0.02, 0.075, 0.34 * (1 - 0.55 * fall));
      s.aim(x * 0.5, y - 0.02, z * 0.5, 0.52 + 0.16 * flutter, 16 + 10 * v, -16 + 36 * v, 38);
      break;
    }
  }
}

function viaduct(s: StoryStage, clean = false) {
  s.night(0.603);
  // The crossing remains out of service. One gap in the guard rail
  // opens onto the bottom step of the medicine route.
  for (let j = -4; j <= 4; j++) {
    s.put('viaductDeck', j * 3.6, 0.011, 0, 90);
    if (s.art !== 'w-stairs' || Math.abs(j) > 1) railing(s, j * 3.6, 0.057, -2.317);
  }
  for (const d of sides) {
    s.put('bridgeDeltaPylon', d * 9.36, 0, -3.124, 90, 1.461);
    s.put('alleySignalWalkup', d * 11.9, 0, -11.7, 15 * d, 1.612);
  }
  lamp(s, -0.267, 0.055, -0.612);
  prop(s, 'schedule', -0.195, 1.761, -0.599);
  s.box(-0.901, 1.18, -0.431, 0.279, 0.424, 0.24, gun);
  s.box(-0.912, 1.19, -0.299, 0.164, 0.223, 0.041, amber, 0.42);
  if (clean) {
    s.box(0.209, 0.062, 0.218, 1.922, 0.015, 1.205, cream, 0.19);
    for (let i = 0; i < 6; i++) s.box(-0.483 + 0.188 * i, 0.073, 0.412, 0.024, 0.005, 0.541, white, 0.37, 29);
  }
  rain(s);
}
function staircase(s: StoryStage) {
  for (let i = 0; i < 9; i++) {
    const d = i % 2 === 0 ? 1 : -1;
    for (let k = 0; k < 9; k++) {
      const x = 1.163 + d * (k - 4) * 0.526;
      s.box(x, 0.208 + i * 2.116 + k * 0.235, -3.923, 0.563, 0.137, 1.294, steel);
      s.box(x, 0.225 + i * 2.116 + k * 0.235, -3.261, 0.528, 0.043, 0.019, amber, 0.212);
    }
    rod(s, [1.163 - 2.432 * d, 1.031 + i * 2.116, -3.256], [1.163 + 2.467 * d, 3.193 + i * 2.116, -3.256], 0.049, gold);
    s.box(1.163 + 2.814 * d, 2.117 + 2.116 * i, -3.973, 0.934, 0.171, 1.356, gun);
  }
  for (const d of sides) s.box(1.163 + 2.917 * d, 9.562, -4.506, 0.348, 19.124, 0.348, gun);
  for (let i = -4; i <= 4; i++) s.put('viaductDeck', 3.6 * i, 19.117, -4.48, 90);
  const x = 15 - 30 * ease(s.u, 0.408, 0.915);
  s.put('campaign_bike_blue_0', x, 19.183, -2.962, -90, 1.266);
  s.fx('trail', x + 0.33, 19.731, -2.966, 0.078, 0.774, 2.641, 0, 0);
}
function exchange(s: StoryStage) {
  prop(s, 'office');
  for (let i = -2; i <= 2; i++) for (let j = 0; j < 2; j++) prop(s, 'recorder', 1.665 * i, j * 1.34, -1.653);
  prop(s, 'mic', -0.905, 1, 0.236);
  s.box(0, 0.952, -0.246, 2.921, 0.042, 0.058, copper);
  s.put('campaign_hall_chapter_glassbone_switchboard', 0, 0, -4.782, 0, 0.651);
}
function sweeperCall(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u);
  s.night(0.473);
  switch (art) {
    case 'w-truce': {
      lamp(s, 0, 0, -0.58);
      // Low angled iron badge console sitting cleanly in front of the lamp post.
      s.box(0, 0.12, 0.26, 2.38, 0.22, 0.34, gun);
      s.box(0, 0.235, 0.28, 2.42, 0.03, 0.38, steel);
      for (let j = -2; j <= 2; j++) {
        prop(s, 'meter', j * 0.465, 0.41, 0.24, 0, 0.824);
        s.box(
          j * 0.465,
          0.424,
          0.339,
          0.108,
          0.108,
          0.032,
          [gold, cyan, root, cream, copper][j + 2],
          0.343,
          0,
          0,
          45 + j * 22
        );
      }
      for (let j = -2; j <= 2; j++) {
        roadVehicle(s, 'pickup', 6.47 * j + 7.532 * u, 0, -2.394, 0, 0.857);
        roadVehicle(s, 'tow', 6.47 * j - 7.532 * u, 0, -5.658, 180, 0.592);
      }
      s.aim(-0.129, 0.962 - 0.506 * v, 0.12, 4.036 - 1.36 * v, 34 - 48 * v, 27 - 14 * v);
      break;
    }
    case 'w-white-lamp': {
      arcade(s);
      lamp(s, -0.537, 0, -0.173);
      s.fx('glow', -0.579, 0.033, -0.183, 0.677, 0.339);
      const halt = ease(u, 0.025, 0.709);
      const grip = place(-0.519, 0.774, 0, 129, 0.385, 0, 0.104);
      actor(s, 'porter', -0.519, 0, 0, 129, { look: -26 + 16 * halt, right: grip });
      s.put('nineCase', grip[0], grip[1] - 0.376, grip[2], 39, 0.785);
      const busX = 10.741 - 8.364 * halt,
        door = ease(u, 0.731, 0.993);
      s.put('campaign_bus_may', busX, 0, -1.414, -74, 1.146);
      s.put('nineDoor', ...place(busX, 0, -1.414, -74, 1.128, -0.067, 1.461 - 0.669 * door), 16, 0.857);
      if (door > 0.042) s.fx('glow', ...place(busX, 0, -1.414, -74, 1.124, 1.327, 1.462), 0.652, 0.51 * door);
      s.aim(0.543 + 0.336 * v, 1.163, 0, 7.218 - 2.691 * v, 25 - 15 * v, 13);
      break;
    }
    case 'w-fares': {
      prop(s, 'office', 0, 0, 0);
      for (let j = -4; j <= 4; j++) delegate(s, j + 6, j * 0.947, 0, -1.708, 6 * Math.sin(t + j));
      // Full doorway shutter frame: left and right jambs plus overhead shutter housing.
      for (const d of sides) s.box(d * 1.12, 1.88, -0.42, 0.192, 2.04, 0.221, cocoa);
      s.box(0, 2.94, -0.42, 2.46, 0.26, 0.26, gun);
      const drop = ease(u, 0.282, 0.951);
      for (let j = 0; j < 10; j++) s.box(0, 2.802 + j * 0.174 - 1.681 * drop, -0.448, 2.16, 0.166, 0.119, gun);
      const x = 1.038 - 0.27 * v,
        y = 1.826 - 0.378 * v;
      prop(s, 'meter', x, y, -0.264 + 0.273 * v, 0, 0.594);
      actor(s, 'clerk', 1.717, 0.238, 0.334, -115, {
        left: [x + 0.117, y, -0.218 + 0.273 * v],
        bend: 10,
        look: 5,
        nod: 9 * v,
      });
      s.aim(0.361 + 0.217 * v, 1.684 - 0.241 * v, 0, 2.885 - 0.771 * v, 9 - 12 * v, 1);
      break;
    }
    case 'w-viaduct': {
      viaduct(s);
      sweep(s, 0.541 - 0.361 * v, 0.498, -67, 0.064, 0, -31 * v);
      for (const d of sides) {
        s.box(d * 6.26, 2.172, -1.794, 0.116, 4.347, 0.116, gun);
        for (let i = 0; i < 3; i++)
          rod(
            s,
            [d * 6.26, 4.276, -1.794],
            [d * (3.13 + 0.427 * i), 3.096 + 0.259 * i + 0.053 * Math.sin(t), -1.524],
            0.032,
            ink
          );
      }
      s.aim(0, 0.978, 0, 17.754 - 10.941 * v, 62 - 29 * v, 45 - 23 * v, 39);
      break;
    }
    case 'w-interval': {
      viaduct(s);
      sweep(s, 0.416, 0.369, -142, 0.068, -4 * v, -18 * v, 0);
      s.aim(0.037, 1.071 + 0.171 * v, -0.172, 2.427 - 0.347 * v, 13 - 12 * v, 6 - 7 * v, 54);
      break;
    }
    case 'w-closed': {
      viaduct(s);
      for (const d of sides) s.put('checkpointBarricade', d * 1.583, 0.061, 1.645, 0, 0.736);
      sweep(s, 0.083, 0.195, -42 + 18 * v, 0.079, -3 * v, 16 * pulse(u, 0.737, 0.162), 0);
      s.aim(-0.251, 0.691, 0, 4.777 - 2.166 * v, 7 - 9 * v, 4);
      break;
    }
    case 'w-service':
    case 'w-crossing':
    case 'w-floors': {
      const map = art === 'w-service',
        edge = art === 'w-floors';
      exchange(s);
      const x = map ? -0.421 + 0.439 * v : 0.097 + 0.058 * v;
      const lift = edge ? ease(u, 0.085, 0.752) : 0;
      const y = 1.007 + 0.297 * lift;
      prop(s, 'clockwork', 0, y, 0, 0, 1, -3 * lift);
      actor(s, 'dispatch', edge ? 0 : 0.256, 0, -0.657, edge ? 0 : -2, {
        nod: 24 - 9 * lift,
        bend: 19 - 13 * lift,
        left: edge ? [-0.575, y + 0.066, 0] : [x + 0.041, 1.464, 0.099],
        right: [0.562, y + 0.067, 0.03],
      });
      if (!edge) rod(s, [x + 0.114, 1.504, 0.166], [x, 1.285, 0.037], 0.018, steel);
      if (map) s.aim(0.107, 1.35, 0, 2.812 - 0.69 * v, -35 + 32 * v, 28);
      else if (edge) s.aim(0, y + 0.124, 0, 1.641 - 0.563 * v, 13 - 17 * v, 61 - 55 * v);
      else s.aim(0.149, 1.293, 0.066, 0.652 - 0.173 * v, 18 - 12 * v, 8 - 7 * v, 34);
      break;
    }
    case 'w-stairs': {
      viaduct(s);
      staircase(s);
      sweep(s, -0.132, 1.156, 160, 0.077, -3 * v, 0, 0);
      s.aim(0.116, 1.446 + 9.381 * v, -1, 5.84 + 5.862 * v, -8 + 7 * v, 2 - 39 * v, 63);
      break;
    }
  }
}

const circuitColors = [copper, cyan, root, gold, red];
// Each office recuts the same call. The shot key preserves that office’s
// point of view in replay, even when a different command is now selected.
const circuits = {
  'w-i-connect': 0,
  'w-g-connect': 1,
  'w-c-connect': 2,
  'w-a-connect': 3,
  'w-r-connect': 4,
  'w-i-clean': 0,
  'w-g-clean': 1,
  'w-c-clean': 2,
  'w-a-clean': 3,
  'w-r-clean': 4,
  'w-i-lines': 0,
  'w-g-lines': 1,
  'w-c-lines': 2,
  'w-a-lines': 3,
  'w-r-lines': 4,
  'w-i-marshal': 0,
  'w-g-marshal': 1,
  'w-c-marshal': 2,
  'w-a-marshal': 3,
  'w-r-marshal': 4,
  'w-i-jack': 0,
  'w-g-jack': 1,
  'w-c-jack': 2,
  'w-a-jack': 3,
  'w-r-jack': 4,
  'w-i-director': 0,
  'w-g-director': 1,
  'w-c-director': 2,
  'w-a-director': 3,
  'w-r-director': 4,
  'w-i-oracle': 0,
  'w-g-oracle': 1,
  'w-c-oracle': 2,
  'w-a-oracle': 3,
  'w-r-oracle': 4,
  'w-i-prism': 0,
  'w-g-prism': 1,
  'w-c-prism': 2,
  'w-a-prism': 3,
  'w-r-prism': 4,
  'w-i-dispatch': 0,
  'w-g-dispatch': 1,
  'w-c-dispatch': 2,
  'w-a-dispatch': 3,
  'w-r-dispatch': 4,
} as const;
function display(s: StoryStage, x: number, y: number, z: number, k: number, travel = 0) {
  // A true miniature behind a phosphor mask. No picture texture or capture.
  s.box(x, y, z, k * 1.87, k * 1.213, 0.137 * k, ink);
  s.box(x, y, z + 0.089 * k, k * 1.665, k * 1.064, 0.075 * k, sea, 0.218);
  s.box(x, y - 0.331 * k, z + 0.184 * k, 1.421 * k, 0.09 * k, 0.14 * k, steel);
  lamp(s, x - 0.391 * k, y - 0.289 * k, z + 0.181 * k, 0.271 * k);
  s.put('auFilm_sweeper', x + travel * k, y - 0.286 * k, z + 0.202 * k, -20, 0.458 * k);
  prop(s, 'drive', x + travel * k, y - 0.286 * k, z + 0.202 * k, -20, 0.458 * k);
  prop(s, 'brush', x + (travel - 0.078) * k, y - 0.279 * k, z + 0.422 * k, s.time * 193, 0.458 * k);
  s.box(x, y + k * (0.507 - ((s.time * 0.38) % 1)), z + 0.485 * k, k * 1.645, 0.009 * k, 0.011 * k, cyan, 0.433);
}
function connect(s: StoryStage, i: number) {
  exchange(s);
  const { t, u } = s,
    v = ease(u);
  const socketZ = i === 0 ? 0.04 : i === 4 ? -0.48 : 0.367;
  for (let j = 0; j < 5; j++) {
    const x = (j - 2) * (i === 4 ? 0.29 : 0.217);
    prop(s, 'socket', x, 1.005, socketZ);
    if (j === i || t > 1.96 + j * 0.352) s.fx('glow', x, 1.046, socketZ, 0.076, 0.69);
  }
  if (i === 0) {
    const y = 1.049 + 0.423 * (1 - ease(u, 0.13, 0.431));
    const [, grip] = actor(s, 'dispatch', -0.784, 0, -0.711, 7, {
      bend: 19 + 4 * v,
      nod: 12,
      right: [-0.434, y + 0.063, socketZ],
    });
    prop(s, 'jack', grip[0], grip[1] - 0.063, grip[2]);
    lead(s, [grip[0], grip[1] + 0.117, grip[2]], [-0.708, 1.857, -1.448], 0.192);
    display(s, 0.314, 1.265, -0.066, 0.368);
    s.aim(-0.403 + 0.643 * v, 1.249, 0.176, 1.609 - 0.527 * v, -28 + 17 * v, 37 - 24 * v);
  } else if (i === 1) {
    actor(s, 'dispatch', -0.685, 0, 0.843, 161, { nod: 12, look: -19 * v });
    display(s, 0.069, 1.664, -0.181, 0.742, 0.162);
    for (let j = -2; j <= 2; j++)
      s.box(0.074 + 0.145 * j, 1.124, 0, 0.069, 0.049, 0.051, cyan, ease(t, 1.183 + 0.286 * j, 1.573 + 0.286 * j));
    s.aim(-0.216 + 0.318 * v, 1.613, 0.221, 2.084 - 0.588 * v, 12 - 9 * v, 7);
  } else if (i === 2) {
    const x = 2.124 - 2.44 * ease(u, 0.064, 0.792);
    rod(s, [-3, 2.361, 0], [4, 2.361, 0], 0.024, steel);
    s.box(x, 2.271, 0, 0.123, 0.198, 0.084, gold);
    display(s, x, 1.918, 0, 0.493);
    // Brass pull handle under the left lower edge of the sliding monitor.
    const handleX = x - 0.18;
    rod(s, [handleX, 1.62, 0], [handleX, 1.48, 0], 0.018, gold);
    s.box(handleX, 1.47, 0, 0.08, 0.026, 0.04, copper);
    actor(s, 'dispatch', -0.671, 0, -0.732, 22, {
      nod: -11,
      look: 13 - 36 * v,
      right: [Math.max(-0.5, Math.min(-0.14, handleX)), 1.46 + 0.02 * v, -0.02],
    });
    s.aim(x, 1.874, 0, 2.642 - 1.372 * v, 15 - 18 * v, -14);
  } else if (i === 3) {
    const y = 2.72 - 0.953 * ease(u, 0.138, 0.601);
    display(s, 0.271, y, -0.253, 0.892);
    const pull: V = [-0.54, 1.839 - 0.687 * ease(u, 0.138, 0.601), -0.057];
    rod(s, [-0.504, y - 0.391, -0.083], pull, 0.015, steel);
    actor(s, 'dispatch', -0.947, 0, -0.719, 16, { right: pull, nod: -18 + 21 * v, bend: 6 * v });
    for (let j = -2; j <= 2; j++) s.put('ibFilm_phone', j * 0.274, 1.083, 0.481, 0, 0.376);
    s.aim(0.111, y - 0.186, 0, 3.329 - 1.51 * v, 19 - 18 * v, 4);
  } else {
    const z = 0.104 + 0.329 * v;
    prop(s, 'printer', 0, 1, -0.236);
    // Five cloth-wrapped phone leads radiating cleanly from the back sockets out toward desk corners.
    for (let j = 0; j < 5; j++) {
      const sx = (j - 2) * 0.29;
      rod(s, [sx, 1.025, socketZ], [sx * 2.1, 1.018, socketZ - 0.42], 0.016, circuitColors[j]);
    }
    const [, grip] = actor(s, 'dispatch', 0.808, 0, 0.794, -127, {
      bend: 17,
      nod: 14,
      right: [0.228, 1.136, z + 0.116],
    });
    prop(s, 'print', grip[0] - 0.219, grip[1] - 0.021, grip[2] - 0.112);
    s.put('auFilm_sweeper', grip[0] - 0.208, grip[1] - 0.008, grip[2] - 0.084, 0, 0.135, -88);
    s.aim(0, 1.081, z, 1.364 - 0.358 * v, -12 + 32 * v, 65 + 18 * v);
  }
}
function clean(s: StoryStage, i: number) {
  viaduct(s, true);
  const { u, t } = s,
    v = ease(u);
  const x = [-0.805 + 1.344 * v, -0.367 + 0.637 * v, -0.642 + 0.994 * v, 1.009 - 1.341 * v, 0.136][i];
  const z = [-0.081, -0.19 + 0.407 * v, 0.024, 0.389, -0.313 + 0.509 * v][i];
  const yaw = [65, 21, 48, -91 + 67 * pulse(u, 0.874, 0.312), -5][i];
  sweep(s, x, z, yaw, 0.079, 0.722 * Math.sin(t * 3), 2 * Math.cos(t));
  const [a, , b] = place(x, 0, z, yaw, 0, 0, 0.51);
  if (i === 0) s.aim(0.184, 0.132, 0.124, 4.027 - 1.382 * v, 11 - 25 * v, 78);
  if (i === 1) {
    // Keep the road puddle stationary on the wet viaduct as the sweeper works up to it.
    s.water(0.14, 0.074, 0.64, 0.72, 0.58);
    s.fx('ripple', 0.14, 0.079, 0.64, 0.173, 0.476);
    s.aim(a, 0.238, b, 1.899 - 0.498 * v, -39 + 22 * v, 4);
  }
  if (i === 2) {
    s.put('rockCrag', a + 0.137 + 0.354 * ease(u, 0.43, 0.69), 0.077, b + 0.133, t * 29, 0.062);
    s.aim(a, 0.202, b, 1.234 - 0.512 * v, -49 + 7 * v, -3);
  }
  if (i === 3) {
    railing(s, -0.652, 0.06, 2.386);
    s.aim(0.212, 0.357, 0, 5.119 - 1.642 * v, 35 - 7 * v, 39);
  }
  if (i === 4) s.aim(a, 0.348, b - 0.153, 1.376 + 0.256 * v, 16 - 33 * v, -3);
}
function relayLines(s: StoryStage, i: number) {
  const { t, u } = s,
    v = ease(u);
  if (i === 0) {
    s.put('campaign_hall_chapter_glassbone_switchboard', 0, 0, -6.334, 0, 0.948);
    s.put('synthBroadcastSpire', -1.98, 0, -1.916, 0, 1.133);
    for (let j = 0; j < 5; j++) {
      const y = 0.678 + j * 1.358;
      s.put('campaign_detail_rail_store', 0, y - 0.609, 0, 0, 0.75);
      s.box(0, y, 1.032, 2.956, 1.176, 0.117, gun);
      for (let k = -2; k <= 2; k++)
        s.box(k * 0.551, y, 1.096, 0.479, 0.854, 0.067, t > j * 0.603 ? amber : ink, t > j * 0.603 ? 0.976 : 0);
      rod(s, [1.434, y, 0], [6, y - 1.521, -2.79], 0.058, ink);
    }
    s.aim(0, 2.523 + 2.066 * v, 0, 9.89 - 2.131 * v, -32 + 18 * v, -12);
  } else if (i === 1) {
    for (let j = 0; j < 5; j++) {
      const z = -3.36 + j * 1.714;
      if (j % 2 === 0) s.put('viaductDeck', 0, 3.994, z);
      rod(s, [-4, 3.671, z], [4, 3.671, z], 0.249, gun);
      for (let k = -1; k <= 2; k++) rod(s, [k * 0.282, 3.556, z], [k * 0.282, 3.556, z - 1.717], 0.038, steel);
      s.box(0.119, 3.447, z, 0.939, 0.036, 0.062, amber, t > (4 - j) * 0.655 ? 0.99 : 0.091);
    }
    s.aim(0, 3.356, 2.211 - 4.457 * v, 4.588, 18 - 18 * v, -18);
  } else if (i === 2) {
    s.put('campaign_site_clutch', 0, -0.363, 0, 0, 0.673);
    s.fx('spores', 0, 0.473, 0, 1.242, 0.559, 0, 0.656, 0);
    for (let j = 0; j < 4; j++) {
      const a = (j * Math.PI) / 2;
      const x = 2.215 * Math.cos(a),
        z = 2.215 * Math.sin(a);
      rod(s, [x, 3.26, z], [x, 0.42, z], 0.066, circuitColors[j], 0.6);
      rod(s, [x, 0.42, z], [0, 0.512, 0], 0.069, root, 0.139);
      if (t > 0.548 * j) s.fx('trail', x, 0.443, z, 0.051, 0.706, -x, 0.094, -z, j);
    }
    prop(s, 'mic', 0, 0.836 + 0.031 * Math.sin(14 * t), 0, 0, 1.544);
    s.aim(0, 0.647, 0, 6.607 - 3.479 * v, 57 * v, 71 - 23 * v);
  } else if (i === 3) {
    s.water(0, 0.127, -12, 160, 140);
    for (let j = 0; j < 4; j++) {
      const x = -8.163 + j * 5.899,
        z = -5.131 + 3.04 * Math.sin(j);
      s.put('ninePier', x, 0, z, 0, 0.372);
      s.put('synthBroadcastSpire', x, 0.281, z, 0, 0.396);
      if (t > j * 0.548) s.fx('glow', x, 3.537, z, 0.477, 1.16);
      s.fx('ripple', x, 0.136, z + 1.868, 0.924, 0.527, 0, 0, 0, j);
    }
    s.aim(-1.096 + 2.703 * v, 1.768, -4.734, 15.633, 16 - 21 * v, 12);
  } else {
    prop(s, 'recorder');
    for (let j = -2; j <= 2; j++) {
      rod(s, [j * 0.297 - 0.049, 0.653, 0.238], [j * 0.148, 0.057, 0.831], 0.035, circuitColors[j + 2]);
      s.box(
        j * 0.297,
        0.937,
        0.252,
        0.055,
        0.056,
        0.065,
        circuitColors[j + 2],
        ease(t, 0.512 * (j + 2), 0.512 * (j + 2) + 0.212)
      );
    }
    rain(s);
    s.aim(-0.461 + 0.889 * v, 0.781, 0.207, 1.227 + 0.431 * v, -37 + 18 * v, 9);
  }
}

function unionLine(s: StoryStage, i: number) {
  const { u, t } = s,
    v = ease(u);
  arcade(s, -3.681);
  // Keep meter cabinet clear to Marshal's left so the gesturing fist never clips the dial.
  const lampX = i === 1 ? -1.42 : -1.62;
  s.box(-1.56, 0.628, 0.48, 0.849, 1.254, 0.751, cocoa);
  meter(s, lampX, 1.507, 0.64, t * 366);
  prop(s, 'seat', -2.35, 0, -1.327, 27, 1.156);
  s.box(0, 3.463, 0, 6.114, 0.291, 1.35, gun);
  marshal(
    s,
    0,
    0,
    0,
    -11,
    {
      pitch: 14 - 10 * v,
      right: 84 + 8 * v,
      left: 16 + 24 * v,
      look: -21 * ease(u, 0.411, 0.735),
      tilt: 3 * pulse(u, 0.689, 0.258),
    },
    ([x, y, z]) => s.put('ibFilm_phone', x - 0.065, y - 0.117, z + 0.061, 161, 0.88, -7, 9)
  );
  if (i === 0) s.aim(-0.42, 1.731, 0.242, 5.47 - 1.986 * v, 23 - 36 * v, 5);
  if (i === 1) {
    s.box(-1.46, 1.288, 1.22, 0.548, 0.013, 0.525, cream);
    s.aim(-0.741, 1.673 + 0.349 * v, 0.619, 3.12, 38 - 22 * v, -7);
  }
  if (i === 2) {
    for (const d of sides) lamp(s, 2.25 * d, 0, 0.881, 1.05);
    prop(s, 'mic', -0.68, 2.52 + 0.025 * Math.sin(t * 9), 0.78, 0, 0.92, 0, 180);
    rod(s, [-0.68, 2.52, 0.78], [-0.68, 3.36, 0.78], 0.028, ink);
    s.aim(0, 2.081, 0.647, 4.386 - 0.623 * v, -16 + 22 * v, -11);
  }
  if (i === 3) {
    lamp(s, 1.903, 0, -0.323);
    s.box(-0.074, 1.01, 1.818, 4.915, 0.225, 0.275, copper);
    s.aim(-0.641 - 0.533 * v, 1.834, 0, 5.15, 8 - 20 * v, 1);
  }
  if (i === 4) {
    for (let j = -2; j <= 2; j++) {
      s.box(j * 0.53, 1.139, 1.423, 0.399, 0.2, 0.366, gun);
      s.box(j * 0.53, 1.075, 1.618, 0.386, 0.031, 0.231, copper);
    }
    s.box(0, 0.523, 1.43, 3.464, 1.063, 0.816, gun);
    s.aim(-0.367 + 0.309 * v, 1.509 + 0.433 * v, 0.906, 3.698, 23 - 23 * v, 5);
  }
}
function jackLine(s: StoryStage, i: number) {
  const { t, u } = s,
    v = ease(u),
    rig = workshop(s);
  const wave = 12 * Math.sin(6 * t),
    turn = -24 + 33 * v;
  if (i === 2) {
    // Support tow truck on grounded steel jack stands with Scrapjack resting cleanly on the rolling creeper.
    roadVehicle(s, 'tow', 0, 0.28, -2.55, 0, 0.68);
    for (const d of sides) {
      s.box(d * 0.85, 0.14, -1.55, 0.26, 0.28, 0.26, copper);
      s.box(d * 0.85, 0.14, -3.55, 0.26, 0.28, 0.26, copper);
    }
    s.box(0, 0.075, 0.68, 1.38, 0.075, 2.55, steel);
    for (const d of sides) for (const e of sides) s.box(d * 0.58, 0.032, 0.68 + e * 1.05, 0.08, 0.064, 0.14, ink);
    const grip: V = [0.72, 0.94 - 0.08 * v, 0.18 + 0.12 * v];
    rig.actor('jack', 0, 0.33, 1.98, 0, { pitch: -90, right: grip, nod: 24, turn });
    prop(s, 'bill', grip[0] - 0.02, grip[1] + 0.09, grip[2] + 0.04, 68, 1.263, 0, 8 - 18 * v);
    s.aim(0.067, 0.68, -0.05, 3.65, -62 - 16 * v, 14);
    return;
  }
  roadVehicle(s, 'tow', -2.773, 0, -1.396, -54, 0.659);
  s.put('securityBarrierArm', 2.172, 0, 0.013, -29, 0.874);
  s.put('expressLaneGantry', -0.098, 0, -2.94, 0, 1.512);
  const height = i === 1 ? 49 + 46 * v : 72 + wave;
  const grip: V = [0.726, 1.666 - 0.739 * Math.cos(height * rad), 0.764 * Math.sin(height * rad) + 0.088];
  rig.actor('jack', 0, 0, 0, 0, {
    right: grip,
    left: i === 1 ? -96 * v : -26,
    turn,
    nod: i === 1 ? 16 - 33 * v : 11 - 9 * v,
  });
  prop(s, 'bill', grip[0] - 0.184, grip[1] - 0.046, grip[2] + 0.039, 0, 1.358, 0, wave);
  if (i === 0) s.aim(0.014, 1.302, 0.311, 4.809 - 0.694 * v, 14 - 29 * v, 2);
  if (i === 1) s.aim(0.57, 1.748 + 0.426 * v, 0, 5.427 - 0.947 * v, -32 + 23 * v, -7);
  if (i === 3) {
    prop(s, 'office', 0, 0, 1.161);
    s.box(0.123, 1.036, 1.215, 0.747, 0.063, 0.268, cream);
    prop(s, 'mic', -0.153, 1, 0.893);
    s.aim(0.266, 1.415, 0.634, 3.137 - 0.237 * v, -23 + 17 * v, 19);
  }
  if (i === 4) {
    for (const d of sides) s.box(1.34 * d, 1.791, 1.22, 0.096, 1.482, 0.137, copper);
    s.box(0, 1.025, 1.22, 2.78, 0.42, 0.194, copper);
    s.box(0, 2.563, 1.22, 2.78, 0.204, 0.294, copper);
    s.aim(0.175, 1.812, 0.536, 2.842 - 0.424 * v, 9 + 9 * v, 1);
  }
}
function directorLine(s: StoryStage, i: number) {
  const { u, t } = s,
    v = ease(u);
  const show = i === 3,
    flip = i === 4;
  const x = 0.398 - 0.247 * v,
    y = flip ? 1.19 - 0.095 * v : 1.103 + (show ? 0.643 : 0.312) * v,
    z = 0.512 + v * 0.159;
  const a = new Take(s);
  if (show) a.stageRoom(true);
  else {
    for (let k = -4; k <= 4; k++)
      for (let j = 0; j < 6; j++) {
        const tx = k * 0.574,
          ty = j * 0.413 + 0.222;
        s.box(tx, ty, -1, 0.563, 0.404, 0.566, cream);
        s.box(tx, ty, -0.687, 0.179, 0.063, 0.072, gold);
      }
  }
  a.actor('director', 0, 0, 0, 0, {
    nod: 26 - 21 * v,
    look: 14 - 21 * v,
    right: [x + 0.18, y + (flip ? 0.04 : 0), z],
    left: show ? [x - 0.18, y, z] : [-0.363, 1.09, 0.441],
    mic: 0.771 + 0.209 * Math.sin(t * 13),
  });
  prop(s, 'office', 0, 0, 0.977);
  prop(s, 'bill', x, y, z, 11 - 23 * v, 1.151, flip ? 78 * v : 11 - 9 * v, -9 + 18 * v);
  if (i === 0) {
    s.box(0.57, 1.014, 0.716, 0.438, 0.057, 0.392, ink);
    s.aim(0.152, 1.311, 0.33, 2.883 - 1.192 * v, 31 - 15 * v, 4);
  }
  if (i === 1) {
    s.box(0.538, 1.054, 1.175, 0.117, 0.108, 0.109, blue, 0.093, 11);
    s.aim(x * 0.5, 1.46, z * 0.7, 2.15 - 0.48 * v, -11 + 19 * v, 36 - 18 * v);
  }
  if (i === 2) {
    s.box(0, 1.029, 1.019, 0.73, 0.061, 0.514, cocoa);
    s.box(0.163, 1.077, 1.015, 0.353, 0.039, 0.492, paper);
    s.aim(0.018, 1.319, 0.671, 1.944 + 0.266 * v, 29 + 9 * v, 32 - 24 * v);
  }
  if (i === 3) s.aim(x, y + 0.094, z, 2.478 - 0.916 * v, -34 + 14 * v, 3);
  if (i === 4) {
    s.box(x, 1.022, z + 0.006, 0.539, 0.014, 0.341, cyan, 0.261);
    s.aim(0.124, 1.38 - 0.11 * v, 0.62, 1.98 - 0.56 * v, -28 + 18 * v, 6 + 14 * v);
  }
}
function oracleLine(s: StoryStage, i: number) {
  const { u, t } = s,
    v = ease(u);
  for (const d of sides) {
    s.box(d * 3.015, 1.583, -1.421, 0.451, 3.183, 6.167, steel);
    s.box(d * 2.688, 0.232, -0.886, 0.121, 0.112, 6.422, root, 0.349 + 0.091 * Math.cos(t * 3));
  }
  s.box(0, 3.354, -1.694, 6.34, 0.445, 6.173, gun);
  s.put('campaign_site_rootArch', 0, 0, -4.87, 0, 0.876);
  for (const d of sides) {
    s.put('spMossyLimestoneCrag', d * 2.373, 0, -1.674, 17 * d, 0.904);
    s.put('rockCrag', d * 2.489, 0, -0.216, 13 * d, 0.535);
    s.fx('spores', d * 2.122, 0.191, -1.239, 1.117, 0.498, 0.13 * d, 0.517, 0, d + 2);
  }
  s.box(0, 3.117, -1.463, 3.664, 0.097, 0.265, root, 0.471);
  const tilt = i === 1 ? 33 : i === 3 ? -14 : 0;
  oracle(s, 0, 0, -0.334, tilt, 1, { reach: v, nod: pulse(u, 0.37, 0.284) * 0.44, look: 14 - 27 * v });
  if (i === 0) {
    for (const d of sides) s.box(d * 1.419, 1.019, 2, 0.224, 2.077, 0.297, gun);
    s.aim(0, 1.591, 0, 6.786 - 0.913 * v, -9 + 17 * v, 4);
  }
  if (i === 1) s.aim(0, 1.574, 0.112, 5.714 - 0.615 * v, -31 + 11 * v, 7);
  if (i === 2) {
    prop(s, 'brush', 0, 1.04, 1.78, t * 24, 1.328, 59);
    s.fx('hologram', 0, 1.06, 1.78, 0.43, 0.792);
    s.aim(0, 1.32, 0.853, 4.92 - 0.419 * v, 21 - 26 * v, 20);
  }
  if (i === 3) {
    prop(s, 'brush', -0.45, 0.035, 1.42, 0, 1.274);
    s.aim(-0.323, 0.82, 0.938, 4.35 - 0.846 * v, -21 + 17 * v, 34);
  }
  if (i === 4) {
    const gateY = 0.562 + 0.473 * v;
    for (let j = -4; j <= 4; j++) s.box(j * 0.481, gateY, 1.664, 0.077, 1.143, 0.091, gold);
    // Top and bottom gate rails framing the rising bars.
    for (const dy of [-0.57, 0.57]) s.box(0, gateY + dy, 1.664, 4.05, 0.11, 0.13, gun);
    s.aim(0.204, 1.321, 0.544, 5.741 - 0.732 * v, -24 + 17 * v, 10);
  }
}
function prismLine(s: StoryStage, i: number) {
  const { u } = s,
    v = ease(u);
  arcade(s);
  rain(s);
  const y = i === 1 ? 0.419 : 0;
  // Wall-mounted public call-box on the concrete column with a naturally sagging cord.
  s.box(-1.284, 1.072 + y * 0.5, -0.101, 0.274, 2.171 + y, 0.442, gun);
  s.box(-1.12, 1.64 + y, 0.04, 0.16, 0.34, 0.22, steel);
  s.box(-1.03, 1.68 + y, 0.04, 0.04, 0.1, 0.1, amber, 0.55);
  // Grounded platform clock column with sturdy base & collar clearly separated from Prism's hand.
  const clockX = i === 1 ? 1.82 : 1.613,
    clockZ = i === 1 ? -1.08 : -1.21;
  meter(s, clockX, 1.621, clockZ, 14);
  s.box(clockX, 0.72, clockZ, 0.14, 1.44, 0.14, steel);
  s.box(clockX, 0.06, clockZ, 0.34, 0.12, 0.34, gun);
  s.box(clockX, 1.42, clockZ, 0.22, 0.08, 0.22, gun);
  const hand: V = [-0.336, 1.542 + y - (i === 3 ? 0.244 : 0.113) * v, 0.241];
  prism(s, 0, y, 0, 0, {
    turn: i === 0 ? 27 * v : -16 * v,
    nod: i === 4 ? 33 * v : 9,
    left: hand,
    right: [0.321, y + 1.187 - 0.303 * v, 0.274],
  });
  s.put('ibFilm_phone', ...hand, 0, 0.72, 7, 8);
  lead(s, [-1.08, 1.52 + y, 0.06], [hand[0], hand[1] - 0.06, hand[2]], 0.34);
  if (i === 0) s.aim(0.431, 1.201, 0, 4.191 - 0.396 * v, -29 + 15 * v, 8);
  if (i === 1) {
    for (let j = 0; j < 6; j++) s.box(0, 0.078 * j, -0.487 * j + 0.263, 4.327, 0.144, 0.486, steel);
    s.box(0, 0.278, 0, 1.471, 0.284, 1.376, gun);
    s.aim(0, 1.389, 0, 4.917 - 1.117 * v, 45 - 24 * v, 13);
  }
  if (i === 2) {
    // Grounded steel lectern supporting the cream tally ledger.
    s.box(0.494, 0.48, 0.62, 0.1, 0.96, 0.1, steel);
    s.box(0.494, 0.04, 0.62, 0.42, 0.08, 0.38, gun);
    s.box(0.494, 1.035, 0.686, 0.488, 0.588, 0.134, cream);
    for (let j = -2; j <= 2; j++) s.box(0.494, 1.031 + j * 0.083, 0.758, 0.411, 0.009, 0.012, blue);
    s.aim(0.214, 1.312, 0.269, 2.986 - 0.409 * v, 31 - 19 * v, 3);
  }
  if (i === 3) s.aim(0, 1.567, 0.048, 1.971 - 0.391 * v, 34 - 14 * v, -5);
  if (i === 4) {
    prop(s, 'recorder', 0.756, 0, 0.527, 0, 0.421);
    s.aim(0.207, 1.427 - 0.176 * v, 0.146, 3.546 - 0.575 * v, 35 - 16 * v, 21);
  }
}
function dispatchLine(s: StoryStage, i: number) {
  const { u } = s,
    v = ease(u);
  exchange(s);
  const y = 1.029 + (i === 2 ? 0.316 * v : 0.024 * Math.sin(v * Math.PI));
  const x = -0.117 - 0.327 * v;
  const handY = i === 4 ? 1.15 + 0.09 * v : y + 0.087;
  actor(s, 'dispatch', 0, 0, -0.666, 0, { left: [x, handY, 0.14], nod: 18 + 16 * v, bend: 16, point: true });
  s.box(0, 1.019, 0.273, 1.612, 0.026, 0.197, paper);
  for (let j = -8; j <= 8; j++) s.box(0.088 * j, 1.038, 0.245, 0.046, 0.006, 0.044, ink);
  for (let j = 0; j < 7; j++)
    s.box(0.446, 1.044 + 0.015 * j, -0.116, 0.318, 0.014, 0.257, j % 2 ? gold : paper, 0, 6 * Math.cos(j));
  if (i === 0) s.aim(x, 1.086, 0.197, 1.287 - 0.369 * v, 11 - 18 * v, 52);
  if (i === 1) s.aim(-0.021, 1.317, -0.264, 2.706 - 0.241 * v, -32 + 11 * v, 15);
  if (i === 2) {
    s.box(x, y, 0.168, 0.251, 0.122, 0.017, paper);
    s.box(x - 0.072, y, 0.176, 0.027, 0.049, 0.016, ink);
    s.aim(x, 1.173 + 0.232 * v, 0.114, 1.182, 14 - 12 * v, -5);
  }
  if (i === 3) {
    // Overhead brass switchboard rail & desk plug sockets anchoring the five hanging call cords.
    s.box(0, 1.98, 0.36, 2.1, 0.06, 0.08, gold);
    for (let j = -2; j <= 2; j++) {
      const cx = j * 0.393;
      prop(s, 'socket', cx, 1.005, 0.44);
      rod(s, [cx, 1.96, 0.36], [cx, 1.045, 0.44], 0.02, j % 2 ? blue : red);
    }
    s.aim(-0.107, 1.34, 0.147, 2.28 - 0.327 * v, 17 + 17 * v, 16);
  }
  if (i === 4) {
    s.box(-0.072, 1.062, 0.028, 0.638, 0.037, 0.325, cream, 0, -12, 0, 2 + 14 * v);
    s.aim(-0.181, 1.167, 0, 1.683 - 0.361 * v, -27 + 27 * v, 44);
  }
}
function circuit(s: StoryStage, i: number) {
  s.night(0.346);
  switch (s.art.slice(4)) {
    case 'connect':
      connect(s, i);
      break;
    case 'clean':
      clean(s, i);
      break;
    case 'lines':
      relayLines(s, i);
      break;
    case 'marshal':
      unionLine(s, i);
      break;
    case 'jack':
      jackLine(s, i);
      break;
    case 'director':
      directorLine(s, i);
      break;
    case 'oracle':
      oracleLine(s, i);
      break;
    case 'prism':
      prismLine(s, i);
      break;
    case 'dispatch':
      dispatchLine(s, i);
      break;
  }
}

function june(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u);
  s.night(0.527);
  if (art === 'w-monitor') {
    exchange(s);
    display(s, 0, 1.744, 0, 1.19, -0.205 + 0.462 * v);
    s.aim(0, 1.614, 0.267, 2.235 - 0.713 * v, -8 + 7 * v, 2);
    return;
  }
  if (art === 'w-your-face') {
    viaduct(s, true);
    sweep(s, 0.116, 0.036, -19, 0.082, -2.7 * v, 19 * v, 0.02);
    s.aim(0.1, 0.519, 0.213, 1.634 - 0.762 * v, 8 - 10 * v, 1);
    return;
  }
  const look = art === 'w-sideways',
    leaned = art === 'w-lean';
  const f = leaned ? ease(u, 0.068, 0.449) : look ? 1 : 0;
  const nod = 4.687 * Math.sin(t * 2.17) * v;
  prop(s, 'office');
  // Dark orbital backdrop and side shields seal ground towers completely out of the high orbital window.
  s.box(0, 4.2, -12.6, 76, 24, 0.4, ink);
  for (const d of sides) s.box(d * 24, 4.2, -4, 0.4, 24, 24, ink);
  s.planet(-2.15, 2.72, -8.8, 28 + 10 * v, 2.75, -66, 16);
  for (let j = -1; j <= 1; j++) prop(s, 'arcade', j * 4.677, 0, -4.019);
  prop(s, 'mic', 0.248, 1.007, 0.499);
  s.box(0, 1.036, 0, 0.219, 0.086, 0.243, gold);
  rod(s, [0, 1.077, 0], [0.079 * f, 1.436, 0.203 * f], 0.083, copper);
  s.put(
    look ? 'auFilm_waking' : 'auFilm_split',
    f * 0.079,
    1.557 - 0.027 * f,
    0.203 * f,
    look ? -21 * v : 14 - 7 * f,
    1.283,
    nod + 10 * f,
    look ? -11 * pulse(u, 0.337, 0.321) : 0
  );
  if (look) s.aim(0.105, 1.536, 0.351, 0.782 + 0.106 * v, -11 + 27 * v, 2, 34);
  else if (leaned) s.aim(0.157, 1.471, 0.209, 1.711 - 0.55 * v, -55 + 11 * v, 5);
  else s.aim(0, 1.492, 0, 3.281 - 1.476 * v, 11 - 22 * v, 7);
}

function audience(s: StoryStage, z: number, rows: number, vote = false) {
  for (let j = 0; j < rows; j++)
    for (let i = -4; i <= 4; i++) {
      if (!vote && Math.abs(i) < 2) continue;
      const x = i * 0.952 + 0.068 * (j % 2),
        depth = z - j * 1.092;
      const lift = vote ? ease(s.u, 0.288 + j * 0.04 + i * 0.017, 0.577 + j * 0.04 + i * 0.017) : 0;
      delegate(s, i + 6 + j, x, 0, depth, 5 * Math.sin(s.time + i + j), 1, vote ? lift : undefined);
    }
}
function hearingDesk(s: StoryStage) {
  bells(s);
  prop(s, 'office', 0, 0, 0.941);
  prop(s, 'mic', -0.446, 1.01, 0.574, 0, 1.251);
  for (let j = -3; j <= 3; j++) prop(s, 'seat', j * 1.28, 0, -2.581);
}
function washhouse(s: StoryStage, close: boolean) {
  const v = ease(s.u);
  room(s);
  for (const d of sides) {
    s.box(0.508 * d, 0.603, -2.174, 0.976, 1.108, 0.862, cream);
    prop(s, 'meter', d * 0.508, 0.608, -1.726, 0, 1.477);
    s.box(0.509 * d, 1.013, -1.727, 0.537, 0.041, 0.058, gun);
  }
  prop(s, 'chair', 0, 0.051, -1.249);
  // Rest the sleeping porter's hands across the suitcase perched cleanly on his lap.
  actor(s, 'porter', 0, 0.055, -1.21, 2, {
    crouch: 0.92,
    bend: 10,
    nod: 27 + 3 * Math.sin(s.t * 2),
    tilt: 17,
    left: [-0.21, 0.88, -0.78],
    right: [0.21, 0.88, -0.78],
  });
  s.box(0, 0.78, -0.78, 0.42, 0.28, 0.24, cocoa);
  for (const d of sides) s.box(0.117 * d, 0.782, -0.773, 0.036, 0.296, 0.249, gold);
  if (close) s.aim(0, 0.78 + 0.38 * v, -0.92, 1.709 - 0.373 * v, 18 - 28 * v, 7);
  else s.aim(0, 1.109, -1.167, 3.927 - 1.775 * v, -9 + 16 * v, 14);
}
function committee(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u),
    a = new Take(s);
  s.night(0.243);
  switch (art) {
    case 'w-seating':
    case 'w-fold': {
      const fold = art === 'w-fold',
        open = ease(u, 0.119, 0.723);
      hearingDesk(s);
      a.actor('orris', 0, 0, 0, 0, {
        face: 'split',
        nod: 17 - 12 * v,
        right: [0.318, 1.071 + 0.229 * open, 0.492],
        left: [-0.33, 1.074 + 0.224 * open, 0.506],
      });
      prop(s, 'island', 0, 1.059 + 0.248 * open, 0.501, 0, 0.819, 76 * open);
      if (fold) s.aim(0.111, 1.318 + 0.183 * v, 0.435, 1.578 + 0.412 * v, -32 + 18 * v, 25 - 17 * v);
      else s.aim(0, 1.445, 0.44, 3.526 - 1.169 * v, 21 - 32 * v, 5);
      break;
    }
    case 'w-freight-doors':
    case 'w-arrival': {
      const close = art === 'w-arrival',
        door = ease(u, 0.019, 0.398),
        enter = ease(u, 0.188, 0.964);
      const x = -7.506 + 7.331 * enter;
      arcade(s, -5.838);
      // Frame the freight doorway with full flanking assembly wall bulkheads, piers and an overhead lintel beam.
      s.box(-3.72, 5.56, 0, 0.56, 0.92, 20.8, gun);
      s.box(-3.72, 5.12, 0, 0.58, 0.1, 11.4, gold);
      for (const d of sides) {
        s.box(-3.72, 2.56, d * 5.65, 0.54, 5.2, 0.64, gun);
        s.box(-3.78, 2.8, d * 8.15, 0.56, 5.65, 4.6, steel);
        s.box(-3.72, 0.18, d * 8.15, 0.64, 0.36, 4.66, gun);
        const z = d * (1.469 + 2.443 * door);
        s.box(-3.703, 2.559, z, 0.341, 5.118, 2.923, copper);
        s.box(-3.498, 2.549, z, 0.107, 4.571, 2.618, gun);
        s.box(-3.471, 2.487, z - d * 1.281, 0.127, 4.855, 0.069, gold);
      }
      workshop(s).sunday(x, 0.036, -0.23, 7.331 * enter);
      for (let j = 0; j < 4; j++) delegate(s, j, 4.794, 0, j * 1.059 - 1.545, -61 - 28 * v);
      // Keep the arrival camera inside the hall clear of the sliding freight door leaf.
      if (close) s.aim(Math.max(-1.6, x + 2.65), 1.18, 0.55, 3.6 + 0.95 * v, 24 - 18 * v, 9);
      else s.aim(-2.806 + 2.273 * v, 1.582, 0, 12.438 - 2.306 * v, -47 + 16 * v, 24);
      break;
    }
    case 'w-ground': {
      hearingDesk(s);
      prop(s, 'island', 0, 1.021, 0.829, -12);
      a.actor('orris', 0.138, 0, 0, 0, {
        face: 'split',
        lean: 10,
        nod: 23,
        right: [0.178 - 0.179 * v, 1.135, 0.639],
        left: [-0.431, 1.116, 0.551],
      });
      s.aim(0, 1.047, 0.832, 1.386 - 0.493 * v, -23 + 19 * v, 55 + 8 * v);
      break;
    }

    case 'w-boundary': {
      // A survey of the one liftable lot. Track along the cut before
      // craning up to show why the adjacent streets cannot come too.
      s.night(0.317);
      s.water(0, 0.164, 0, 25, 22);
      for (const d of sides) {
        s.put('ninePier', 9.549 * d, 0, 0, 90, 1.593);
        s.put('ninePier', 0, 0, 8.321 * d, 0, 1.118);
        s.put('campaign_site_ringCrane', d * 8.419, 0.929, -1.595, -90 * d, 0.896);
        s.put('campaign_hall_base_ironbloom_press', d * 10.736, 0.764, -7.674, 0, 0.785);
        s.put('containerStack', d * 6.458, 0.706, -6.318, 18 * d, 1.026);
        s.put('cargoContainerYard', d * 8.17, 1.031, 4.922, -90 * d, 1.361);
        s.put('campaign_ground_base_ironbloom_plates', 0, 0.669, d * 6.536, 0, 1.66);
        for (let j = -1; j <= 1; j++) {
          s.put('jerseyBarrierRun', d * 4.979, 0.987, j * 2.551, 90, 0.822);
          s.put('jerseyBarrierRun', j * 2.659, 0.697, d * 5.183, 0, 0.907);
        }
        for (const e of sides) {
          lamp(s, 3.737 * d, 0.743, 3.731 * e, 0.494);
          s.fx('mist', d * 4.437, 0.241, e * 3.871, 1.831, 0.459, 0.229, 0.092, 0.118, d + e * 2);
        }
      }
      // Narrow relief slabs cap a real strip of moving water on all sides.
      // Keep the middle clear for Orris's translucent nursery model.
      for (const d of sides) s.put('ninePier', d * 1.791, 0.069, 0, 90, 0.658);
      s.box(0, 0.522, 0, 7.776, 0.392, 7.783, steel);
      for (const d of sides)
        for (let i = -1; i <= 1; i++) {
          s.put('campaign_ground_rail_hatch', d * 3.437, 0.689, 2.29 * i, 90, 0.749);
          s.put('campaign_ground_rail_hatch', 2.294 * i, 0.689, d * 3.431, 0, 0.749);
        }
      for (const d of sides) {
        s.box(0, 0.741, 3.014 * d, 6.089, 0.027, 0.076, gold);
        s.box(3.014 * d, 0.742, 0, 0.076, 0.03, 6.064, gold);
      }
      s.put('campaign_paint_loading_bay', 0, 0.732, 0, 0, 2.239);
      const reveal = ease(u, 0.219, 0.735);
      if (reveal > 0.01) {
        s.put('campaign_site_glasshouse', 0, 0.813, 0, 0, 0.772 * reveal);
        s.fx('hologram', 0, 0.782, 0, 2.854 * reveal, 0.686);
      }
      for (const d of sides) s.fx('beam', -3.713, 0.911, 3.707 * d, 0.036, 0.705, 7.434 * v, 0, 0);
      s.aim(0, 0.697 + 0.693 * v, -0.181, 14.28 + 5.023 * v, 26 - 21 * v, 41 + 25 * v, 48);
      break;
    }
    case 'w-nursery':
    case 'w-sapling': {
      const close = art === 'w-sapling';
      a.glasshouse();
      for (const side of sides)
        for (let row = -5; row <= 4; row++) {
          const charge = 0.5 + 0.5 * Math.cos(t * 2.156 - row * 0.63);
          s.box(side * 1.592, 0.935, row * 0.797, 0.037, 0.03, 0.173, cyan, 0.18 + charge * 0.79);
        }
      // A gardener at the bench carries the calipers in both hands.
      let leftW: V = [1.55, 1.44, 0.45],
        rightW: V = [1.62, 1.36, 0.45];
      a.actor('fen', 1.104, 0, 0.794, 127, {
        nod: 14,
        lean: 9,
        left: [-0.244, 1.46, 0.62],
        right: [0.263, 1.37, 0.6],
        receiver: (w) => (leftW = w),
        rightGrip: (w) => (rightW = w),
      });
      if (close) {
        const pivot: V = [1.96, 1.41, 0.18];
        rod(s, leftW, pivot, 0.026, copper);
        rod(s, rightW, pivot, 0.026, copper);
        for (const d of sides) rod(s, pivot, [2.24 + d * (0.24 - 0.1 * v), 1.36, 0.02 + d * 0.04], 0.024, gold);
        prop(s, 'pin', ...pivot);
        s.aim(2.054, 1.36, 0.12, 1.91 - 0.493 * v, -43 + 16 * v, 23);
      } else s.aim(0.307 * v, 1.296, 0.327 - 2.281 * v, 6.331 - 1.084 * v, 3 - 11 * v, 7, 53);
      break;
    }
    case 'w-count':
    case 'w-lots': {
      hearingDesk(s);
      prop(s, 'lots', 0, 1.011, 0.898, 180);
      const drop = ease(u, 0.226, 0.719);
      const y = 1.049 + 0.127 * (1 - drop);
      let leftW: V = [-0.276, y, 0.507];
      a.actor('orris', 0, 0, 0, 0, {
        face: 'split',
        nod: 24 + 6 * v,
        left: [-0.276, y + 0.025, 0.507],
        right: [0.407, 1.114, 0.409],
        receiver: (w) => (leftW = w),
      });
      const tile: V = drop > 0.92 ? [-0.276, 1.049, 0.507] : [leftW[0], Math.max(1.049, leftW[1] - 0.025), leftW[2]];
      s.box(tile[0], tile[1], tile[2], 0.018, 0.014, 0.018, white);
      if (art === 'w-count') s.aim(-0.209 * v, 1.118, 0.887 - 0.283 * v, 1.62 - 0.811 * v, 14 - 36 * v, 74);
      else s.aim(0, 1.189 + 0.206 * v, 0.736, 1.374 + 0.464 * v, 14 - 16 * v, 6 - 5 * v);
      break;
    }
    case 'w-madam':
    case 'w-six-hundred': {
      hearingDesk(s);
      const pile = art === 'w-six-hundred';
      a.actor('orris', 0, 0, 0, 0, {
        face: 'split',
        nod: 6 * Math.sin(t * 2),
        lean: 6 * v,
        left: [-0.391, 1.144, 0.499],
        right: [0.347, 1.038, 0.581],
      });
      if (pile)
        for (let i = 0; i < 17; i++)
          s.box(
            Math.sin(i) * 0.162,
            1.023 + i * 0.014,
            0.708 + Math.cos(i) * 0.127,
            0.197,
            0.011,
            0.096,
            paper,
            0,
            27 * i
          );
      s.aim(
        0,
        1.546,
        0.161,
        pile ? 3.093 - 1.278 * v : 1.92 - 0.474 * v,
        pile ? -7 + 12 * v : 27 - 27 * v,
        pile ? 3 : -4
      );
      break;
    }
    case 'w-washhouse':
      washhouse(s, false);
      break;
    case 'w-stowaway':
      washhouse(s, true);
      break;
    case 'w-invitation':
    case 'w-today': {
      const invite = art === 'w-invitation';
      arcade(s);
      workshop(s).sunday(0.51, 0.041, -3.634);
      a.actor('orris', -0.774, 0.619, 1.227, 166, { face: 'split', nod: 5 + 7 * v, look: -8 * v });
      for (let j = 0; j < 4; j++) s.box(-0.446, 0.087 + j * 0.149, 0.191 + j * 0.347, 3.974, 0.156, 0.37, cocoa);
      if (invite) {
        const open = ease(u, 0.476, 0.901);
        const hinge = 2.197,
          turn = open * 84;
        s.box(1.914, 1.739, -2.368, 0.565, 1.471, 0.046, cream, 0.62);
        s.put(
          'nineDoor',
          hinge - 0.281 * Math.cos(turn * rad),
          0.573,
          -2.309 + 0.281 * Math.sin(turn * rad),
          turn,
          0.712
        );
        if (open > 0.042) s.fx('glow', 1.869, 1.816, -2.139, 0.703, open * 0.537);
        s.aim(0.68 + 0.996 * v, 1.818, -2.072, 6.597 - 2.783 * v, -15 + 31 * v, 11);
      } else s.aim(-0.184, 1.915, -1.324, 7.774 - 1.171 * v, 19 - 21 * v, 23);
      break;
    }
  }
}

function signal(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u);
  if (art === 'w-speaking') {
    bells(s);
    workshop(s).sunday();
    s.box(-0.722, 1.828, 1.299, 0.412, 0.045, 0.042 + 0.026 * Math.sin(t * 18), copper);
    for (let j = -4; j <= 4; j++)
      s.box(-0.722 + 0.041 * j, 1.829, 1.338, 0.014, 0.039 + 0.032 * Math.sin(t * 14 + j), 0.026, amber, 0.767);
    s.aim(-0.722, 1.921, 1.291, 2.311 - 1.493 * v, -17 + 17 * v, 0);
  } else if (art === 'w-quiet') {
    new Take(s).glasshouse();
    prop(s, 'office');
    prop(s, 'receiver', 0, 1.44, 0);
    // Keep the miniature broadcast truck inset inside the CRT glass plane.
    workshop(s).sunday(-0.12, 1.26, 0.26, 0, 0.105);
    const d = ease(u, 0, 0.241);
    s.box(0.511, 1.38, 0.297, 0.194, 0.071, 0.038, paper);
    rod(s, [0.511, 1.363, 0.323], [0.573 - 0.143 * d, 1.411, 0.326], 0.013, ink);
    // Place Fen closer to the receiver so his right claw rests directly on the brass tuning dial.
    new Take(s).actor('fen', 1.06, 0, 0.72, -134, {
      nod: 13,
      lean: 10,
      right: [0.22, 1.56, 0.64 + 0.05 * Math.sin(v * Math.PI)],
    });
    s.aim(0.242, 1.494, 0.294, 2.401 - 0.993 * v, 11 - 9 * v, 11);
  } else if (art === 'w-spire-lock') {
    s.night(0.572);
    const lower = ease(u, 0.078, 0.624),
      clamp = ease(u, 0.581, 0.714);
    s.put('campaign_site_uplink', 0, 0, 0, 0, 1.014);
    for (const d of sides) {
      s.put('campaign_site_glasshouse', d * 8, 0, -4, 0, 1.01);
      s.put('campaign_site_heliostat', d * 6.7, 0, 4.36, 21 * d, 0.816);
    }

    prop(s, 'aerial', 0, 8.717 - 3.476 * lower, 0);
    for (let i = 0; i < 3; i++) {
      const a = (i * 2 * Math.PI) / 3;
      const x = Math.sin(a),
        z = Math.cos(a),
        r = 1.524 - 1.027 * clamp;
      // Radial steel clamp rails and brackets connecting each locking jaw to the uplink collar.
      rod(s, [x * 2.15, 5.182, z * 2.15], [x * r, 5.182, z * r], 0.14, steel);
      rod(s, [x * 2.15, 5.182, z * 2.15], [x * 1.45, 4.15, z * 1.45], 0.14, gun);
      s.box(x * r, 5.182, z * r, 0.301, 0.464, 0.581, gold, 0, a / rad);
      if (u > 0.531 && u < 0.861)
        s.fx('arc', x * r, 5.309, z * r, 0.043, 1, -x * r, 0.28 + 0.336 * Math.cos(t * 19 + i), -z * r, i);
    }
    s.aim(0, 7.761 - 1.674 * v, 0, 15.557 - 6.051 * v, 35 - 21 * v, -11);
  }
}
function tiled(s: StoryStage, y = 0.182) {
  prop(s, 'baths', 0, y, 0);
  for (let i = -1; i <= 1; i++) prop(s, 'poolFloor', 0, y, -2.001 + 6 * i);
}
function loading(s: StoryStage, x: number, y: number, z: number) {
  prop(s, 'trolley', x, y, z);
  s.put('singularity_core', x, y + 0.067, z, 38 + 11 * Math.cos(s.t), 0.445);
}
function emergency(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u);
  s.night(art === 'w-empty-dock' ? 0.31 : 0.34);
  s.water(0, 0.144, -8, 120, 100);
  s.put('ninePier', 0, 0, 0);
  // Pre-evacuation municipal dock always uses a neutral industrial steel gantry rather than a post-flood faction pad.
  s.put('building:ironbloom:launchpad', 3.49, 0.509, -8.362, 0, 1.528);
  s.put('ninePier', 3.382, 0, -7.071, 0, 0.854);
  if (art === 'w-empty-dock') {
    // The arrival is years later, with no surviving launch vehicle on the pad.
    // Warm amber dock lamps illuminate the arriving family, coats and properly aligned suitcases.
    s.put('nineTram', -3.08, 0.609, 1.297, 0, 0.756);
    lamp(s, 0.55, 0.61, 1.45, 0.92);
    lamp(s, 4.75, 0.61, 0.35, 0.92);
    s.fx('glow', 3.49, 2.4, -7.8, 2.6, 0.52);
    const family: readonly ['Porter' | 'Daughter', number, number, boolean][] = [
      ['Porter', 1.48, 1.05, true],
      ['Daughter', 2.42, 0.62, false],
      ['Porter', 3.32, 0.98, true],
    ];
    for (const [role, x, z0, carries] of family) {
      const z = z0 - 1.02 * v;
      const grip = place(x, 0.608, z, 164, 0.35, 0.84, 0.04);
      player(s, role, x, 0.608, z, 164, {
        stride: 5.902 * v,
        nod: -9 * v,
        right: carries ? grip : undefined,
      });
      // Orient nineCase edge-on along the walking axis (164 - 90 = 74 deg) so it clears coat & legs.
      if (carries) s.put('nineCase', grip[0], grip[1] - 0.412, grip[2], 74, 0.82);
    }
    s.aim(2.38, 2.18 + 0.62 * v, -1.72, 9.6 - 0.88 * v, 10 - 18 * v, 12);
    return;
  }
  railing(s, 0, 0.612, 0.542);
  const reply = art === 'w-form',
    hour = art === 'w-hour',
    x = reply ? 0.08 : 0;
  const reach = ease(u, 0.071, 0.536),
    y = 2.04 + 0.06 * reach;
  actor(s, 'ila', x, 0.607, 0, 0, {
    left: hour ? [-0.21, 2.02, 0.16] : [x - 0.25, 1.91 + 0.06 * reach, 0.29],
    right: [x + 0.34, 1.49, 0.51],
    nod: 8 - 7 * reach,
    look: reply ? -22 + 38 * ease(u, 0.424, 0.688) : -14 - 5 * v,
  });
  if (hour) {
    // Mount hour dial & red launch indicator lamp on a solid steel console bulkhead behind the rail.
    s.box(0.62, 1.46, -0.04, 0.58, 1.72, 0.14, gun);
    s.box(0.62, 2.35, -0.03, 0.62, 0.1, 0.22, steel);
    meter(s, 0.62, 2.06, 0.05, 8 + 48 * v);
    s.put('ibFilm_phone', -0.2, 2.12, 0.14, 28, 0.44, -14, 12);
    s.box(0.62, 2.462, 0.06, 0.21, 0.125, 0.08, red, 0.04 + 1.38 * ease(u, 0.619, 0.724));
    s.aim(0.149, 2.165, 0.068, 1.929 - 0.537 * v, -19 + 12 * v, 5);
  } else {
    prop(s, 'mic', x - 0.25, y - 0.22, 0.3, 0, 0.62, 4, -8);
    lead(s, [x - 0.25, y - 0.22, 0.3], [-0.569, 1.04, 0.42], 0.14);
    if (reply) {
      const signed = 0.018 * Math.sin(t * 3);
      actor(s, 'porter', 1.02, 0.611, 1.16, -124, {
        left: [0.5, 1.84, 0.76],
        right: [0.54, 1.91 + signed, 0.9],
        bend: 8,
        nod: 18,
      });
      s.put('auFilm_form', 0.44, 1.86, 0.8, -16, 0.82, 66);
      prop(s, 'yellow', 0.49, 1.89 + signed, 0.87, 132, 0.72, 0, -24);
      s.aim(0.14, 2.08, 0.36, 1.72, 16 - 24 * v, 17);
    } else s.aim(-0.052, 2.104, 0.11, 2.24 - 1.206 * v, -37 + 22 * v, 3);
  }
}
function testimony(s: StoryStage) {
  const { u, t, art } = s,
    v = ease(u);
  s.night(0.291);
  switch (art) {
    case 'w-testimony': {
      bells(s);
      for (let j = 0; j < 5; j++) s.box(0, 0.087 + j * 0.168, -0.395 - j * 0.431, 3.717, 0.176, 0.45, cocoa);
      const y = 0.782 * (1 - v),
        z = -1.977 + 2.528 * v;
      new Take(s).actor('orris', 0, y, z, 9, { face: 'split', step: Math.sin(v * 15), nod: 14 - 15 * v, look: 22 * v });
      if (u > 0.412) s.fx('beam', 0.159, y + 1.785, z + 0.109, 0.069, 0.818, 3.228, 1.772 - y, 1.774);
      s.aim(0.196, 1.822 - 0.422 * v, z, 5.034 - 1.493 * v, 12 - 22 * v, 3);
      break;
    }
    case 'w-red-again': {
      s.put('nineCabin', 0, 0, 0);
      s.put('nineMirror', 3.977, 1.97, -0.827, -3);
      s.put('nineCap', 4.156, 2.285, -0.776, 62, 1, 0, -21 + 4 * Math.sin(t * 2));
      s.aim(4.023, 2.258, -0.761, 0.994 - 0.366 * v, -9 + 17 * v, 7);
      break;
    }
    case 'w-film': {
      s.night(0.14);
      tiled(s);
      s.water(0, 0.548, 0, 6.892, 14.158);
      s.fx('ripple', -0.694, 0.556, -0.841, 0.704, 0.224);
      for (const z of [-4.5, 0.5]) s.fx('glow', 0, 5.4, z, 1.6, 0.46);
      s.box(1.611, 2.392, -0.171, 3.16, 0.076, 0.702, cream);
      s.box(2.881, 1.433, -0.176, 0.163, 2.321, 0.532, steel);
      const bend = ease(u, 0.231, 0.828);
      actor(s, 'nim', 0.326, 2.431, -0.161, -87, {
        bend: 22 + 47 * bend,
        crouch: 0.253 * bend,
        nod: -18,
        left: [-0.006, 3.219 - 0.696 * bend, -0.411],
        right: [-0.024, 3.219 - 0.696 * bend, 0.106],
      });
      s.aim(0, 2.94, -0.105, 5.736 - 2.362 * v, 12 + 13 * v, 5);
      break;
    }
    case 'w-night-shift': {
      tiled(s);
      s.box(0, 1.429, -0.572, 3.762, 2.873, 0.164, cream);
      for (let i = -5; i <= 5; i++) {
        s.box(i * 0.277, 1.429, -0.482, 0.013, 2.814, 0.012, steel);
        s.box(0, 1.429 + i * 0.277, -0.482, 3.77, 0.013, 0.012, steel);
      }
      for (const d of sides) {
        prop(s, 'pin', d * 0.204, 1.726, -0.442);
        s.box(d * 0.204, 1.726, -0.384, 0.042, 0.044, 0.232, gold);
        rod(s, [-0.204, 1.741, -0.301], [-0.199 + d * 0.089, 1.466, -0.281], 0.016, ink);
        prop(s, 'goggles', -0.199 + d * 0.084, 1.41, -0.283);
        rod(s, [0.204, 1.751, -0.319], [0.205 + d * 0.073, 1.509, -0.309], 0.014, gold);
      }
      prop(s, 'lantern', 0.205, 1.423, -0.304, 9 * Math.sin(t));
      s.fx('glow', 0.205, 1.423, -0.304, 0.181, 0.52);
      s.aim(0.038 - 0.114 * v, 1.495, -0.279, 1.183 - 0.372 * v, -27 + 24 * v, 7);
      break;
    }
    case 'w-engineers': {
      s.night(0.14);
      prop(s, 'office', 0, 0, 1.077);
      s.fx('glow', 0, 2.15, 0.95, 0.9, 0.48);
      s.put('campaign_site_signalBox', 0, 0, -4.242, 0, 0.887);
      for (const d of sides) {
        s.put('campaign_detail_harbor_terminal', 1.639 * d, 0, -0.572, -34 * d);
        s.put('campaign_detail_harbor_supply', 1.569 * d, 0, -1.59, 0, 0.792);
      }
      // Unroll the survey chart cleanly along the left half of the desk clear of the brass center marker.
      const z = 0.66 + 0.34 * v;
      prop(s, 'island', 0.12, 1.027, 0.941, 0, 1.32);
      prop(s, 'mapRoll', -0.56, 1.082, z, 0, 0.92, 187 * v);
      actor(s, 'nim', -0.58, 0, 0.32, 14, {
        bend: 20,
        nod: 16,
        left: [-0.82, 1.155, z - 0.02],
        right: [-0.31, 1.155, z - 0.02],
      });
      actor(s, 'ila', 0.56, 0, 0.22, -16, {
        bend: 20 + 7 * v,
        nod: 7 + 4 * v,
        left: [0.24, 1.105, 0.84],
        right: [0.68, 1.09, 0.72],
      });
      s.aim(0.027, 1.314, 0.667, 3.204 - 0.773 * v, 18 - 32 * v, 21);
      break;
    }
    case 'w-perimeter': {
      s.box(0, 0.591, 0, 7.318, 1.198, 6.986, steel);
      for (const d of sides) {
        s.box(5.917 * d, 0.583, 0, 3.316, 1.184, 11.99, gun);
        s.box(0, 0.583, 5.695 * d, 8.563, 1.18, 3.26, gun);
      }
      for (let i = -1; i <= 1; i++)
        for (const d of sides) {
          s.put(i === 0 ? 'orchardHouse' : 'rowHouses', i * 2.202, 1.348, 1.47 * d, d < 0 ? 0 : 180, 0.921);
        }
      s.put('unit:ironbloom:salvager', -2.762 + 4.968 * v, 1.187, 4.881, 90, 1.017);
      s.box(-1.994 + 2.442 * v, 1.179, 3.798, 4.906 * (1 - v) + 0.013, 0.131, 0.741, steel);
      s.aim(0, 0.928, 0, 17.51, 18 - 26 * v, 51 + 26 * v);
      break;
    }
    case 'w-cut':
    case 'w-live-root': {
      s.night(0.16);
      const live = art === 'w-live-root',
        cut = live ? 0 : ease(u, 0.467, 0.648);
      s.box(0, 0.608, -0.846, 8.346, 1.216, 0.743, steel);
      // Keep both severed root halves clearly visible in frame above the subtitle bar after the snip.
      for (const d of sides) {
        const tipX = 0.14 * d * cut,
          tipY = 0.366 - 0.068 * cut;
        rod(s, [1.913 * d, 0.366, 0.373], [tipX, tipY, 0.373], 0.024, root, 0.82 + 0.16 * Math.sin(t * 8));
        if (!live && cut > 0.25) s.fx('glow', tipX, tipY, 0.373, 0.065, 0.68 * cut);
      }
      const x = live ? 0.104 - 0.181 * v : -0.065;
      const spread = 0.072 - 0.036 * cut;
      actor(s, 'nim', 0.16, 0, -0.22, -8, {
        crouch: 0.94,
        bend: 42 + 18 * v,
        nod: -22,
        right: live ? [x + 0.38, 0.34, 0.26] : [spread + 0.03, 0.545, 0.362],
        left: live ? [x, 0.451, 0.346] : [-spread - 0.03, 0.545, 0.362],
      });
      if (live) {
        for (let i = -4; i <= 4; i++) {
          s.box(i * 0.72, 1.21, -0.799, 0.067, 0.091, 0.547, gun);
          player(s, i % 2 ? 'Porter' : 'Daughter', i * 0.712, 1.226, -0.783, 5 * i);
        }
        s.aim(0, 0.717 - 0.225 * v, 0.241, 2.381 - 0.992 * v, -18 + 27 * v, 12);
      } else {
        for (const d of sides) {
          const hinge: V = [0, 0.449, 0.373];
          const handle: V = [-d * spread, 0.545, 0.366];
          rod(s, handle, hinge, 0.022, d === 1 ? copper : gun);
          rod(s, hinge, [d * (0.062 - 0.06 * cut), 0.322, 0.387], 0.019, steel);
        }
        prop(s, 'pin', 0, 0.447, 0.373, 0, 0.394);
        s.aim(0, 0.36, 0.391, 0.96 - 0.22 * v, 24 - 16 * v, 6);
      }
      break;
    }
    case 'w-empty-dock':
    case 'w-ila':
    case 'w-form':
    case 'w-hour':
      emergency(s);
      break;
    case 'w-animals': {
      s.night(0.16);
      tiled(s);
      // Warm yellow emergency lamps illuminating the bathhouse hall arches.
      for (const zLamp of [-7.5, -3.5, 0.5]) {
        for (const d of sides) {
          s.box(d * 3.45, 3.65, zLamp, 0.14, 0.12, 0.28, amber, 0.95);
          s.fx('glow', d * 3.2, 3.45, zLamp, 1.25, 0.55);
        }
      }
      for (let j = 0; j < 4; j++)
        for (const d of sides) {
          const z = -j * 1.828 - 3.653 + 4.088 * v,
            x = d * 0.732;
          if (j === 0 && d === 1) {
            const h = 0.859 + 0.013 * Math.cos(v * 42);
            player(s, 'Girl', x, 0.183, z, 0, {
              stride: v * 21,
              left: [x - 0.195, h + 0.02, z + 0.245],
              right: [x + 0.195, h + 0.02, z + 0.245],
            });
            prop(s, 'carrier', x, h, z + 0.255);
          } else if (j === 0)
            player(s, 'Mother', x, 0.183, z, 0, { stride: v * 21, right: [-0.448, 1.096, z + 0.173] });
          else player(s, d === 1 ? 'Porter' : j % 2 ? 'Daughter' : 'Mother', x, 0.183, z, 0, { stride: v * 21 + j });
        }
      const z = -2.781 + 4.088 * v;
      prop(s, 'dog', -0.341, 0.184, z);
      lead(s, [-0.341, 0.66, z + 0.215], [-0.448, 1.096, z - 0.699], 0.08);
      for (const d of sides)
        for (const e of sides) {
          const swing = 0.095 * Math.sin(26 * u) * e * d;
          rod(
            s,
            [-0.341 + 0.078 * d, 0.48, z + 0.165 * e],
            [-0.341 + 0.078 * d, 0.21, z + 0.165 * e + swing],
            0.044,
            cocoa
          );
          s.box(-0.341 + 0.078 * d, 0.2, z + 0.185 * e + swing, 0.052, 0.032, 0.068, cocoa);
        }
      s.aim(0, 1.013, z - 1.242, 5.506 - 1.123 * v, 19 - 20 * v, 11);
      break;
    }
    default:
      deepEnd(s);
      break;
  }
}

function deepEnd(s: StoryStage) {
  const { art, u, t } = s,
    v = ease(u);
  s.night(0.511);
  switch (art) {
    case 'w-depot': {
      s.water(0, 0.24, 0, 44, 35);
      for (let i = -2; i <= 2; i++) {
        s.put('ninePier', i * 2.72, 1.196, -0.884, 0, 0.271);
        s.put('viaductPier', i * 2.736, 0.118, -0.957, 0, 0.434);
        s.put(i % 2 ? 'containerStack' : 'cargoContainerYard', i * 2.726, 1.404, -0.899, 0, 0.868);
        rod(s, [0, 0.246, 0.197], [i * 2.736, 1.137, -0.615], 0.058, root, 0.643 + 0.279 * Math.cos(t * 4 + i));
      }
      rod(s, [-3, 0.261, 6.461], [0, 0.247, 0.187], 0.047, root, 0.983);
      s.aim(-1.257 + 2.814 * v, 1.142, 0.126, 5.765 - 1.176 * v, 21 - 32 * v, 2);
      break;
    }
    case 'w-linked': {
      prop(s, 'office');
      for (const d of sides) {
        prop(s, 'island', 0.536 * d, 1.022, 0.227, 12 * d, 0.594);
        meter(s, 0.587 * d, 1.306, -0.218, -56 + 109 * ease(u, 0.249, 0.747));
      }
      for (let j = -2; j <= 2; j++) s.box(j * 0.111, 1.071, 0.169 + 0.061 * Math.cos(j), 0.089, 0.136, 0.074, steel);
      rod(s, [-0.526, 1.112, 0.325], [0.523, 1.112, 0.325], 0.017, root, 0.342 + v);
      s.aim(0, 1.147, 0.123, 2.207 - 0.333 * v, -18 + 18 * v, 51 - 26 * v);
      break;
    }
    case 'w-lowering': {
      s.night(0.22);
      tiled(s);
      s.fx('glow', 0, 4.4, -0.8, 1.8, 0.52);
      s.box(0, 0.721, -1.837, 7.114, 1.067, 1.663, cream);
      const h = 1.24 - 1.04 * ease(u, 0.073, 0.843);
      loading(s, 0, h, -0.14);
      const feed = 0.068 * Math.sin(t * 4.18),
        left: V = [-0.24, 2.26 + feed - 0.34 * v, -0.76],
        right: V = [0.24, 2.26 - feed - 0.34 * v, -0.76];
      actor(s, 'nim', 0.08, 1.257, -1.36, -6, {
        bend: 18 + 18 * v,
        nod: 14,
        crouch: v * 0.56,
        left,
        right,
      });
      // Two canvas/gold lowering straps paid out cleanly to the trolley's top handle bar clear of the deck edge.
      for (const d of sides) rod(s, d < 0 ? left : right, [d * 0.25, h + 0.852, -0.466], 0.026, gold);
      if (u > 0.67) s.water(0, 0.187 + 0.128 * ease(u, 0.671, 1), 0, 7.18, 12);
      s.aim(0.019, h + 0.872, -0.589, 4.924 - 0.616 * v, 41 - 21 * v, 25);
      break;
    }
    case 'w-reverse': {
      prop(s, 'office');
      s.put('campaign_detail_harbor_terminal', 0, 0, -1.287, 0, 1.481);
      for (let j = -5; j <= 5; j++) {
        prop(s, 'controlKey', j * 0.193, 1.006, 0.172);
        s.box(j * 0.193, 1.133, 0.016, 0.074, 0.018, 0.046, v > 0.5 ? ink : cyan, 0.669 * (1 - v));
      }
      const level = 0.546 + 0.826 * v;
      s.water(0, level, 0, 12.4, 8, 0, ease(u, 0.083, 0.791));
      s.fx('mist', -0.066, 1.656, -0.422, 1.098, 0.742, 0, -0.146, 0.525);
      for (let i = -1; i <= 1; i++) {
        const x = -0.318 + i * 0.416;
        s.fx('spray', x, 1.912, -0.535, 0.648, 0.94, 0.13, -0.34, 0.792, i + 2);
        s.fx('bubbles', x, level - 0.344, 0.172, 0.361, 0.813, 0, 0.326, 0.155, i + 1);
      }
      s.aim(-0.261 + 0.297 * v, 1.363 + 0.095 * v, 0, 2.826 - 0.724 * v, 21 - 39 * v, 14);
      break;
    }
    case 'w-roofs': {
      s.night(0.28);
      s.water(0, 2.424 + 0.216 * v, -2, 80, 38, 0, ease(u, 0.028, 0.851));
      for (const side of sides) s.fx('spray', side * 3.04, 2.575, 1.287, 1.28, 0.77, 0, 0.433, 0.414, side + 1);
      // Two trams end-to-end along the swimming hall windows keep both rescue patches completely clear of pantographs.
      s.put('nineTram', -5.5, 0.478, 0, 180, 0.96);
      s.put('nineTram', 5.5, 0.478, 0, 0, 0.96);
      // High swimming-hall windows aligned cleanly behind both climbing pairs, with warm floodlight glow.
      for (const wx of [-4.2, -2.2, -0.1, 2.0, 4.0]) {
        s.box(wx, 4.92, -1.85, 0.22, 2.06, 0.42, gun);
      }
      s.box(0, 2.0, -1.85, 11.4, 3.96, 0.52, steel);
      s.box(0, 5.99, -1.81, 11.4, 0.34, 0.54, turquoise);
      for (const gx of [-1.15, 0.95]) s.fx('glow', gx, 5.18, -2.22, 1.12, 0.42);
      const rightShoulder = (
        roleK: number,
        px: number,
        py: number,
        pz: number,
        yaw: number,
        bendDeg: number,
        step: number,
        walkGain: number
      ): V => {
        const bend = bendDeg * rad,
          twist = (yaw + 4 * Math.sin(step) * walkGain) * rad;
        const bob = walkGain * (0.026 * Math.cos(step * 2) - 0.053) - 0.253 * Math.sin(bend);
        const lh = bob + 0.919 + 0.434 * Math.cos(bend),
          lf = 0.434 * Math.sin(bend);
        return [
          px + roleK * (0.226 * Math.cos(twist) + lf * Math.sin(twist)),
          py + roleK * lh,
          pz + roleK * (lf * Math.cos(twist) - 0.226 * Math.sin(twist)),
        ];
      };
      // Both pairs stay in 3/4 view with shared right-hand clasp strictly within both actors' arm reach for all u in [0,1].
      const pairs = [
        {
          k: ease(u, 0.05, 0.78),
          helper: 'Driver' as const,
          climber: 'Daughter' as const,
          kH: 0.974,
          kC: 0.975,
          xH: -0.68,
          zH0: -1.14,
          dzH: 0.68,
          yawH: -136,
          bendH: 14,
          xC: -1.26,
          zC0: -1.64,
          dzC: 0.78,
          yawC: 28,
          blend: 0.43,
          dip: 0.14,
          fwd: 0.05,
        },
        {
          k: ease(u, 0.18, 0.92),
          helper: 'Porter' as const,
          climber: 'Girl' as const,
          kH: 1,
          kC: 0.624,
          xH: 1.38,
          zH0: -1.16,
          dzH: 0.6,
          yawH: -132,
          bendH: 22,
          xC: 0.84,
          zC0: -1.64,
          dzC: 0.7,
          yawC: 32,
          blend: 0.36,
          dip: 0.08,
          fwd: 0.06,
        },
      ];
      for (const p of pairs) {
        const walk = Math.sin(Math.PI * p.k);
        const zH = p.zH0 + p.dzH * p.k,
          bendH = p.bendH + 5 * walk,
          strideH = -p.k * 5.0;
        const yC = 3.96 - 0.372 * ease(p.k, 0.18, 0.54),
          zC = p.zC0 + p.dzC * p.k,
          bendC = 6 * walk,
          strideC = p.k * 6.4;
        const sH = rightShoulder(p.kH, p.xH, 3.588, zH, p.yawH, bendH, strideH, walk * 0.65);
        const sC = rightShoulder(p.kC, p.xC, yC, zC, p.yawC, bendC, strideC, walk * 0.72);
        const grip: V = [
          sC[0] + (sH[0] - sC[0]) * p.blend,
          sC[1] + (sH[1] - sC[1]) * p.blend - p.dip,
          sC[2] + (sH[2] - sC[2]) * p.blend + p.fwd,
        ];
        player(s, p.helper, p.xH, 3.588, zH, p.yawH, {
          right: grip,
          nod: p.climber === 'Girl' ? 18 : 8,
          bend: bendH,
          turn: 14,
          stride: strideH,
          gain: walk * 0.65,
        });
        player(s, p.climber, p.xC, yC, zC, p.yawC, {
          right: grip,
          turn: -10,
          bend: bendC,
          nod: p.climber === 'Girl' ? -14 : 8,
          stride: strideC,
          gain: walk * 0.72,
        });
      }
      s.aim(-0.08 + 0.38 * v, 4.34, -0.88, 7.6 - 1.55 * v, 14 - 14 * v, 14);
      break;
    }
    case 'w-witness':
    case 'w-false': {
      tiled(s);
      s.water(0, 0.684, -2.605, 7.311, 15.118);
      const write = art === 'w-false',
        pen = ease(u, 0.082, 0.634);
      const x = write ? 0.023 + 0.124 * pen : 0.051;
      const tip = write ? 0.794 + 0.042 * Math.sin(pen * 6.28) : 0.796;
      const grip: V = [x + 0.093, 1.391, tip + 0.043];
      pell(s, 0, 0.72, 0, -9, {
        bank: 3 * Math.sin(t * 2),
        nod: 11 + 8 * v,
        turn: write ? 0 : 16 - 24 * v,
        left: [-0.262, 1.216, 0.823],
        right: grip,
      });
      s.put('ibFilm_ledger', 0, 1.211, 0.834, 0, 0.399);
      for (const d of sides) s.put('auFilm_form', 0.153 * d, 1.255, 0.836, 0, 0.563);
      s.put('ibFilm_pencil', x, 1.265, tip, 0, 0.989, 17, -35);

      for (const d of sides) {
        const z = -7.445 + 2.126 * v;
        const hand: V = [d * 0.501, 1.223, z + 0.233];
        player(s, 'Father', d * 0.764, 0.19, z, 0, {
          stride: 11 * v,
          left: d === 1 ? hand : undefined,
          right: d === -1 ? hand : undefined,
        });
        prop(s, 'lantern', hand[0], hand[1] - 0.232, hand[2]);
        s.fx('glow', hand[0], hand[1] - 0.232, hand[2], 0.215, 0.754);
      }
      if (write) {
        for (const d of sides) s.box(0.074 + 0.043 * d, 1.271, 0.797, 0.067, 0.006, 0.104, turquoise);
        s.box(0.074, 1.274, 0.721, 0.15, 0.008, 0.019, turquoise);
        s.put('nineCap', -0.384, 0.696 + 0.061 * Math.cos(t * 4), -0.128, 18, 1, 0, 19 * Math.sin(t * 3));
        s.aim(0.042, 1.262, 0.814, 0.711 - 0.127 * v, 8 - 16 * v, 48 + 24 * v);
      } else s.aim(0, 1.499, 0.329, 4.418 - 1.023 * v, 31 - 24 * v, 9);
      break;
    }
    case 'w-review': {
      bells(s);
      s.box(0, 2.931, -1.327, 7.291, 4.198, 0.091, gun);
      s.box(0, 2.931, -1.269, 7.094, 4.017, 0.046, sea, 0.373 + 0.067 * Math.sin(28 * t));
      prop(s, 'poolFloor', 0, 2.924, -1.123, 0, 0.621, 76);
      const rate = 1 - (1 - v) ** 3;
      s.fx('beam', -2.489, 4.772 - 3.661 * rate, -0.539, 0.025, 0.521, 4.978, 0, 0);
      audience(s, 0.8, 2);
      new Take(s).actor('orris', -1.699, 0.523, 1.124, 144, { face: 'split', look: 15 + 12 * v, nod: -14 });
      s.aim(-0.712, 2.521, -0.248, 5.492 - 0.816 * v, 24 - 18 * v, 5, 46);
      break;
    }
    case 'w-sideways-floor': {
      prop(s, 'baths', 0, 1.422, 0);
      prop(s, 'poolFloor', 0, 1.422, -5.994);
      prop(s, 'poolFloor', 7.096 * ease(u, 0.04, 0.933), 1.422, 0);
      s.box(0, 0.083, 0, 6.964, 0.161, 6.099, ink);
      for (let i = 0; i < 9; i++) {
        s.box(-1.544, 0.226 + 0.127 * i, 1.431 - 0.349 * i, 1.794, 0.126, 0.351, copper);
        s.box(-1.544, 0.231 + 0.127 * i, 1.609 - 0.349 * i, 1.751, 0.035, 0.016, amber, 0.968);
      }
      for (const d of sides) s.box(-1.542 + 0.956 * d, 0.777, -0.126, 0.107, 1.163, 3.45, steel);
      for (let i = 0; i < 9; i++)
        s.fx('spray', -3.375 + v * 2.136, 0.413, -2.432 + i * 0.549, 0.436, 0.492, -0.31, -0.369, 0.046, i);
      s.aim(-0.577 - 0.437 * v, 1.202, 0, 7.426 - 1.471 * v, -11 + 19 * v, 43 + 31 * v, 46);
      break;
    }
    case 'w-escape': {
      s.night(0.24);
      tiled(s);
      for (let i = 0; i < 8; i++) {
        s.box(0.975, 0.311 + 0.175 * i, 0.629 - 0.421 * i, 1.455, 0.191, 0.445, steel);
        s.box(0.989, 0.352 + 0.175 * i, 0.848 - 0.421 * i, 1.385, 0.033, 0.02, gold);
        s.box(-2.135 + i * 0.288, 2.279, -2.675, 0.033, 0.187, 0.115, amber);
      }
      s.box(0.956, 2.834, -2.963, 1.591, 2.611, 0.066, amber, 0.812);
      s.fx('glow', 0.96, 2.6, -2.6, 1.8, 0.62);
      loading(s, -0.493, 0.188, -0.331);
      actor(s, 'nim', 0.957, 0.406 + 1.225 * v, 0.64 - 2.95 * v, 174, {
        stride: Math.sin(v * 19),
        bend: 8,
        look: -38 * pulse(u, 0.339, 0.302),
      });
      for (let i = -1; i <= 1; i++) s.fx('spray', -1.344, 0.277, 0.701 * i, 0.398, 0.525, -0.451, 0.22, 0.091, i + 4);
      s.aim(0.061 + 0.431 * v, 1.194 + 0.711 * v, -0.371, 5.746 - 0.967 * v, 18 - 22 * v, 12);
      break;
    }
  }
}

function taps(s: StoryStage, height: number, linked = false, heel = true) {
  prop(s, 'yellow', -0.408, 0.097 + height, 0.041, 22, 1.292, 0, height * 105);
  prop(s, 'bluePencil', 0.418, 0.097 + (linked ? height : 0), 0.072, 157, 1.292, 0, linked ? -109 * height : 0);
  prop(s, 'chart');
  s.put('campaign_site_glasshouse', -0.419, 0.076, -0.334, 8, 0.041);
  s.put('campaign_site_uplink', -0.684, 0.073, -0.324, 0, 0.027);
  s.put('campaign_hall_base_ironbloom_press', 0.425, 0.076, -0.277, -7, 0.028);
  s.put('campaign_site_ringCrane', 0.693, 0.076, -0.265, 23, 0.038);
  for (const d of sides) {
    for (let i = 0; i < 3; i++) s.put('rowHouses', d * (0.214 + 0.125 * i), 0.076, -0.504, 8 * d, 0.042);
  }
  if (heel) {
    new Take(s).actor('orris', -0.435, 0.062, -0.198, -87, {
      face: 'split',
      nod: 26,
      step: height * 11,
      lean: height * 36,
    });
  }
  if (height > 0.004) s.fx('dust', -0.399, 0.088, 0.04, 0.092, 0.416, 0.033, height, 0);
}
function porcelain(s: StoryStage) {
  const { art, u } = s,
    v = ease(u),
    a = new Take(s);
  room(s);
  s.night(0.297);
  switch (art) {
    case 'w-kitchen': {
      s.night(0.737 - 0.524 * ease(u, 0.113, 0.362));
      a.actor('orris', 0, 0.061, -2.918 + 1.972 * v, 0, {
        face: 'split',
        lean: 9 * pulse(u, 0.301, 0.287),
        nod: 7 + 21 * v,
        step: Math.sin(v * 13),
      });
      taps(s, 0, false, false);
      s.aim(0, 1.054 - 0.434 * v, -1.009 + 0.47 * v, 3.867 - 0.694 * v, 3 - 6 * v, 7 + 7 * v, 46);
      break;
    }
    case 'w-pair': {
      taps(s, 0, false, false);
      // Sunday lifts her pointer clear of the two district landmarks.
      const arm: V = [-0.742 - 0.162 * v, 0.274 + 0.148 * v, -0.182];
      rod(s, [-1.046, 0.339, -0.309], arm, 0.029, copper);
      prop(s, 'pin', ...arm, 0, 0.729);
      rod(s, arm, [arm[0] + 0.129, arm[1] - 0.039, -0.243], 0.024, gold);
      s.aim(-0.372 + 0.747 * v, 0.09, -0.091, 0.801 + 0.552 * Math.sin(v * Math.PI), -12 + 25 * v, 46 - 17 * v, 44);
      break;
    }
    case 'w-heel': {
      const hit = pulse(u, 0.798, 0.137);
      taps(s, hit * 0.086);
      s.aim(-0.442, 0.206, -0.052, 0.864 - 0.164 * v, -34 + 15 * v, 7);
      break;
    }
    case 'w-first-tap': {
      const gap = 0.159 * pulse(u, 0.379, 0.332) + 0.033 * pulse(u, 0.775, 0.113);
      taps(s, gap, false, false);
      s.aim(-0.411 + 0.596 * v, 0.119 + 0.467 * gap, 0.05, 0.617 + 0.511 * v, 59 - 19 * v, 9, 43);
      break;
    }
    case 'w-switch': {
      const turn = ease(u, 0.181, 0.424);
      prop(s, 'cabinet', -0.243, 0.321, -0.101);
      switchPanel(s, -0.066, 0.341, 0.044, turn);
      const contact = place(-0.066, 0.341, 0.093, 48 - 96 * turn, 0, 0, 0.111);
      rod(s, [-0.486, 0.452, 0.026], [-0.486, 0.452, 0.127], 0.043, steel);
      prop(s, 'pin', -0.486, 0.452, 0.127);
      rod(s, [-0.486, 0.452, 0.127], [-0.308, 0.341 + 0.097 * turn, 0.207], 0.032, copper);
      rod(s, [-0.308, 0.341 + 0.097 * turn, 0.207], contact, 0.025, gold);
      prop(s, 'pin', -0.308, 0.341 + 0.097 * turn, 0.207, 0, 0.884);
      prop(s, 'pin', ...contact, 0, 0.652);
      s.aim(-0.111, 0.339, 0.087, 0.749 - 0.171 * v, -28 + 31 * v, 7);
      break;
    }
    case 'w-both': {
      const jump = 0.182 * pulse(u, 0.291, 0.26) + 0.059 * pulse(u, 0.623, 0.108);
      taps(s, jump, true, false);
      a.actor('orris', 0, 0.06, -1.251, 0, {
        face: 'split',
        lean: 9 + 27 * v,
        nod: 23 + 5 * v,
        left: [-0.343, 0.69, 0.675],
        right: [0.349, 0.685, 0.645],
      });
      s.aim(0, 0.473 + 0.314 * v, 0, 2.197 + 0.572 * v, -8 + 13 * v, -6 - 3 * v, 44);
      break;
    }
    case 'w-age': {
      a.actor('orris', 0.279, 0.058, -0.531, -29, { face: 'split', lean: 26, nod: 9, look: -24 + 9 * v });
      for (const h of [1.424, 1.776]) rod(s, [-1.634, h, 0], [-0.623, h, 0], 0.056, copper);
      prop(s, 'cabinet', -0.487, 1.617, 0);
      switchPanel(s, -0.329, 1.595, 0.131, 1);
      s.aim(-0.137, 1.644, 0.189, 1.326 - 0.364 * v, 26 - 21 * v, 9);
      break;
    }
    case 'w-try': {
      const off = ease(u, 0.029, 0.16);
      const tapsAt = pulse(u, 0.393, 0.096) + pulse(u, 0.606, 0.096) + pulse(u, 0.803, 0.096);
      // Set the switch cupboard cleanly behind the floor chart so miniature Helios landmarks remain clear.
      prop(s, 'cabinet', -0.521, 0.333, -0.74);
      switchPanel(s, -0.447, 0.255, -0.602, 1 - off);
      const pullAway = ease(u, 0.14, 0.36);
      const contact = place(-0.447, 0.255, -0.553, 48 - 96 * (1 - off), 0, 0, 0.111);
      const tip: V = [contact[0] - 0.12 * pullAway, contact[1] + 0.04 * pullAway, contact[2] + 0.04 * pullAway];
      rod(s, [-0.82, 0.36, -0.59], [-0.66, 0.3 + 0.05 * (1 - off), -0.47], 0.024, copper);
      rod(s, [-0.66, 0.3 + 0.05 * (1 - off), -0.47], tip, 0.018, gold);
      prop(s, 'pin', -0.66, 0.3 + 0.05 * (1 - off), -0.47, 0, 0.62);
      taps(s, 0.146 * tapsAt, false, false);
      s.aim(-0.455 + 0.369 * v, 0.242 - 0.114 * v, -0.18, 0.94 + 0.534 * v, -26 + 17 * v, 14);
      break;
    }
    case 'w-forty': {
      a.actor('orris', 0, 0.057, -0.654, 2, { face: 'split', lean: 11, nod: 27 - 27 * v, look: 10 - 22 * v });
      prop(s, 'gingham', 0, 0, -1.663);
      s.aim(0, 1.813, -0.313, 1.408 - 0.477 * v, -12 + 17 * v, -8);
      break;
    }
    case 'w-pulse': {
      // A single contact at a time. The first opens, lifts, closes.
      for (let row = 0; row < 4; row++)
        for (let j = 0; j < 10; j++) {
          const x = (j - 4.5) * 0.121,
            z = 0.119 - row * 0.142;
          const start = j === 3 ? 0.061 : j === 4 ? 0.757 : 2;
          const lift = ease(u, start, start + 0.06) * (1 - ease(u, start + 0.239, start + 0.312));
          prop(s, 'relay', x, 0.06, z);
          if (row === 0) {
            rod(s, [x, 0.091, z - 0.023], [x, 0.116 + 0.09 * lift, z - 0.023], 0.011, steel);
            prop(s, 'bulb', x, 0.127 + 0.09 * lift, z - 0.023);
            if (lift > 0.03) s.fx('glow', x, 0.145 + 0.09 * lift, z - 0.023, 0.048, lift);
            rod(s, [x - 0.021, 0.096, z], [x + 0.023, 0.092 + lift * 0.052, z], 0.013, gold);
          }
        }
      s.aim(-0.216 + 0.228 * v, 0.155, 0.035, 0.514 + 0.257 * v, 32 - 19 * v, 12, 39);
      break;
    }
  }
}
function vote(s: StoryStage) {
  const { art, t, u } = s,
    v = ease(u),
    a = new Take(s);
  s.night(0.211);
  room(s);
  switch (art) {
    case 'w-swear': {
      a.actor('orris', 0, 0.058, -0.841, 0, {
        face: 'split',
        lean: 8 + 6 * v,
        nod: 4 - 9 * v,
        right: [0.387, 1.049 + 0.283 * pulse(u, 0.373, 0.363), 0.493],
      });
      s.aim(0, 1.579, -0.461, 2.174 - 0.602 * v, 13 - 17 * v, 6);
      break;
    }
    case 'w-which-seat': {
      a.actor('orris', -0.433, 0.06, -0.176, 149, { face: 'split', look: 9 * v, nod: 4 });
      // Suspend Sunday's menu board from overhead brass ceiling hangers.
      for (const d of sides) rod(s, [0.103 + d * 0.28, 1.96, -1.29], [0.103 + d * 0.28, 2.6, -1.29], 0.026, gold);
      prop(s, 'menu', 0.103, 1.678, -1.289);
      s.box(0.109, 1.584, -1.106, 0.408, 0.026 + 0.047 * Math.abs(Math.sin(12 * t)), 0.031, amber, 0.625);
      s.aim(-0.061, 1.694, -0.997, 1.979 - 0.716 * v, -17 + 8 * v, 2);
      break;
    }
    case 'w-bird': {
      const lift = ease(u, 0.145, 0.512),
        arm = ease(u, 0.511, 0.916);
      const x = 0.144 + 0.237 * arm,
        y = 1.358 + lift * 0.169 - 0.168 * arm,
        z = 0.211 + 0.356 * arm;
      let rightW: V = [x, y, z];
      a.actor('orris', 0, 0.061, 0, 0, {
        face: 'split',
        nod: 19,
        right: [x, y - 0.08, z],
        rightGrip: (w) => (rightW = w),
      });
      s.put('auFilm_bird', rightW[0], rightW[1] + 0.09, rightW[2] + 0.03, 42 - 24 * v, 1, 6 - 23 * v, -18 + 24 * v);
      s.aim(rightW[0], rightW[1] + 0.06, rightW[2], 0.88 - 0.163 * v, -22 + 32 * v, 9, 35);
      break;
    }
    case 'w-number': {
      const smooth = ease(u, 0.079, 0.466);
      s.box(0, 1.038, -0.351, 0.335, 2.019, 0.119, turquoise);
      for (const d of sides) {
        s.box(0.151 * d, 1.054, -0.285, 0.013, 2.024, 0.019, copper);
        prop(s, 'pin', 0.124 * d, 1.372 + d * 0.092, -0.286, 0, 0.306);
      }
      prop(s, 'ticket', 0, 1.361, -0.284, 0, 1, 0, 13);
      if (smooth < 0.982) s.put('auFilm_bird', 0.011, 1.379, -0.213, 11, 1 - smooth, 32, 14);
      const wrist = place(0, 0, 0, 129, 0.125 + 0.105 * smooth - 0.584, 1.344, -0.155 - 0.146);
      a.actor('orris', 0.584, 0.061, 0.146, -129, { face: 'split', nod: 16, right: wrist });
      s.aim(0.014, 1.363, -0.255, 0.539 - 0.19 * v, 19 - 14 * v, 5, 33);
      break;
    }
    case 'w-stay': {
      prop(s, 'chair', -0.33, 0.061, -0.569);
      let rightW: V = [0.531, 0.751, -0.498];
      a.actor('orris', 0.304, 0.062, -0.784, -13, {
        face: 'split',
        lean: 7 + 13 * v,
        nod: 19 * v,
        left: [-0.388, 1.002, 0.168],
        right: [0.34, 0.76, 0.24],
        rightGrip: (w) => (rightW = w),
      });
      prop(s, 'ticket', rightW[0], rightW[1] - 0.055, rightW[2] + 0.035, -16, 1, 12, 13 + 9 * Math.sin(t * 2));
      s.aim(0.077, 1.249 - 0.147 * v, -0.499, 2.976 - 0.648 * v, 12 - 17 * v, 4);
      break;
    }
    case 'w-vote': {
      const pull = ease(u, 0.021, 0.218),
        sit = ease(u, 0.191, 0.453);
      const z = -0.221 + 0.484 * pull;
      prop(s, 'chair', -0.417, 0.062, z + 0.18, 162);
      a.actor('orris', -0.436, 0.061 - 0.26 * sit, z - 0.08, 159, {
        face: 'split',
        lean: 8 - 4 * sit,
        nod: 4,
        look: 16 * v,
      });
      // Mount Sunday's menu board on brass brackets to the right counter wall.
      rod(s, [0.89, 1.56, -0.849], [0.89, 2.6, -0.849], 0.026, gold);
      prop(s, 'menu', 0.89, 1.288, -0.849, -63);
      arcade(s, -10.56);
      audience(s, -4.674, 4, true);
      s.aim(-0.165, 1.204 + 0.161 * v, -1.468, 3.467 - 1.431 * v, -12 + 12 * v, 3, 46);
      break;
    }
  }
}

function scratch(s: StoryStage, inside: boolean) {
  const v = ease(s.u);
  prop(s, 'limo');
  const z = inside ? -2.651 : -2.709;
  for (let i = -5; i <= 5; i++) {
    const left: V = [-0.82, 1.197 + 0.011 * i, z],
      mid: V = [0.057 + i * 0.021, 1.323 + i * 0.012, z],
      right: V = [0.817, 1.497 + i * 0.012, z];
    rod(s, left, mid, 0.009, i % 3 ? steel : white, 0.377);
    rod(s, mid, right, 0.008, i % 3 ? cream : surf, 0.346);
    const sweep = inside ? 1 - v : v,
      a = sweep < 0.5 ? left : mid,
      b = sweep < 0.5 ? mid : right;
    const along = 2 * sweep - (sweep < 0.5 ? 0 : 1);
    s.box(
      a[0] + along * (b[0] - a[0]),
      a[1] + along * (b[1] - a[1]),
      z + (inside ? 0.006 : -0.006),
      0.045,
      0.009,
      0.005,
      white,
      0.916,
      0,
      0,
      9
    );
  }
  if (inside) {
    rod(s, [-0.273, 1.39, -2.338], [0.043, 1.416, -2.275], 0.016, copper);
    rod(s, [-0.251, 1.413, -2.352], [0.076, 1.421, -2.303], 0.013, steel);
    s.aim(0.091 - 0.254 * v, 1.398, -2.635, 1.243 - 0.218 * v, -12 + 21 * v, 4, 40);
  } else {
    for (let j = 0; j < 5; j++) s.box(3.171 + 0.361 * j, 0.117 + j * 0.174, -0.556, 0.396, 0.268, 11.51, copper);
    arcade(s, -9.057);
    s.aim(0, 1.304 + 0.071 * v, -1.482 - 1.212 * v, 6.892 - 5.29 * v, 126 + 48 * v, 19 - 18 * v, 39);
  }
}
function carpet(s: StoryStage, z: number) {
  s.box(0, 0.033, 0, 3.527, 0.066, 17.261, [0.424, 0.054, 0.091]);
  for (const d of sides) s.box(d * 1.598, 0.071, 0, 0.062, 0.012, 17.206, gold);
  for (let j = 0; j < 3; j++)
    s.box(j * 0.033 - 0.032, 0.073, (z - 7.507) / 2, 0.021, 0.013, 7.507 + z, [0.977, 0.432, 0.215], 0.351);
  for (const d of sides) {
    s.box(d * 2.499, 1.778, -4.241, 0.246, 3.553, 0.224, copper);
    s.box(d * 3.494, 1.778, -4.241, 1.696, 3.541, 0.152, gun);
    s.box(d * 3.457, 1.778, -4.116, 1.506, 3.131, 0.104, gold);
  }
  s.box(0, 3.583, -4.198, 9, 0.255, 0.391, gold);
}
function limousine(s: StoryStage) {
  const { art, u } = s,
    v = ease(u),
    a = new Take(s);
  s.night(0.111);
  switch (art) {
    case 'w-scratched':
    case 'w-window':
      scratch(s, art === 'w-window');
      break;
    case 'w-stripe':
    case 'w-exit': {
      const top = art === 'w-stripe';
      const z = -1.181 + 1.309 * v;
      carpet(s, z + 0.438);
      sweep(s, 0, z, 0, 0.076);
      a.actor('orris', 0.84 + 0.42 * pulse(u, 0.514, 0.497), 0.078, -1.616 + 2.417 * v, 5 - 18 * v, {
        face: 'split',
        step: Math.sin(v * 15),
        lean: 3,
        nod: 17 + 16 * v,
        look: -29 * v,
      });
      if (top) s.aim(0.196, 0.447, z, 5.927 - 1.054 * v, -16 + 24 * v, 78 - 20 * v);
      else s.aim(0.276, 1.018, z, 4.513 - 0.514 * v, -49 + 22 * v, 13);
      break;
    }
    case 'w-wire':
    case 'w-broom': {
      const z = -0.216 + 0.387 * v;
      carpet(s, z + 0.514);
      sweep(s, 0, z, 0, 0.071, 0, 0, 0.676);
      if (art === 'w-wire') {
        // Keep carpet pile tufts fixed on the rug so the sweeping brush works across them naturally.
        for (let row = 0; row < 3; row++)
          for (let i = -7; i <= 7; i++)
            s.box(i * 0.067, 0.078, 0.44 + row * 0.24 + 0.036 * Math.cos(i + row), 0.011, 0.024, 0.012, plum, 0, 0, 15);
        s.aim(0, 0.138, z + 0.505, 0.734 + 0.181 * v, 36 - 54 * v, 6, 37);
      } else {
        // Stationary grounded brass stanchion posts & rail along the left edge of the red carpet.
        for (const pz of [-0.9, 0, 0.9]) {
          s.box(-1.52, 0.082, pz, 0.16, 0.032, 0.16, gun);
          s.box(-1.52, 0.34, pz, 0.048, 0.52, 0.048, gold);
        }
        s.box(-1.52, 0.56, 0, 0.04, 0.04, 1.88, gold);
        s.aim(-0.109, 0.352, z + 0.346, 1.748 - 0.726 * v, -54 + 37 * v, 9);
      }
      break;
    }
    case 'w-how':
    case 'w-ride': {
      const low = art === 'w-ride';
      carpet(s, 0.308);
      prop(s, 'limo', 0, 0, -6.238, 90);
      const lean = 9 + 19 * ease(u, 0.043, 0.463);
      const x = low ? 0 : 0.918;
      if (!low) sweep(s, -0.623, 0.102, 57, 0.076, -3 * v, 9 * v, 0);
      a.actor('orris', x, 0.063, -0.413, low ? 0 : -59, {
        face: 'split',
        nod: 26 - 9 * v,
        lean,
        left: [-0.363, 0.803, 0.579],
        right: [0.345, 0.833, 0.545],
      });
      if (low) s.aim(0, 1.507, 0.387, 1.717 - 0.432 * v, 8 - 16 * v, -29);
      else s.aim(0, 1.077 - 0.131 * v, 0.141, 3.756 - 0.921 * v, -9 + 12 * v, 6);
      break;
    }
    case 'w-clear': {
      const z = -2.104 + 4.526 * v;
      carpet(s, z + 0.495);
      for (const d of sides)
        for (let j = -3; j <= 3; j++) {
          const sidestep = ease(z, j - 1.574, j - 0.236);
          delegate(s, j + 3, d * (1.159 + 0.437 * sidestep), 0.072, j, -82 * d + 11 * v);
        }
      sweep(s, 0, z, 0, 0.078, 0, -18 + 19 * v);
      s.aim(0, 0.611, z, 2.364 + 0.541 * v, 6 - 12 * v, 7);
      break;
    }
  }
}

// Reduced motion keeps an authored pose per cut, including a legible hold
// on the single/double pencil demonstration. Forward draws to the real stage.
function held(s: StoryStage): StoryStage {
  const u = s.art === 'w-both' ? 0.291 : s.art === 'w-first-tap' ? 0.379 : 0.604;
  return {
    art: s.art,
    id: s.id,
    index: s.index,
    count: s.count,
    command: s.command,
    tractors: s.tractors,
    line: s.line,
    duration: s.duration,
    time: s.time - s.t + s.duration * u,
    t: s.duration * u,
    u,
    reduced: true,
    put: s.put.bind(s),
    box: s.box.bind(s),
    water: s.water.bind(s),
    fx: s.fx.bind(s),
    launch: s.launch.bind(s),
    aim: s.aim.bind(s),
    night: s.night.bind(s),
    orbit: s.orbit.bind(s),
    planet: s.planet.bind(s),
    establish: s.establish.bind(s),
  };
}

export function broadcast(stage: StoryStage) {
  const s = stage.reduced ? held(stage) : stage;
  if (s.id === 'clinic') clinic(s);
  else if (s.id.startsWith('b1-')) resonator(s);
  else if (s.art in circuits) circuit(s, circuits[s.art as keyof typeof circuits]);
  else if (s.id.startsWith('b2-05-')) june(s);
  else if (s.id.startsWith('b2-')) sweeperCall(s);
  else if (s.id.startsWith('b3-01-')) committee(s);
  else if (s.id.startsWith('b3-02-')) signal(s);
  else if (s.id.startsWith('b3-03-')) testimony(s);
  else if (s.id.startsWith('b3-04-')) porcelain(s);
  else if (s.id.startsWith('b3-05-')) vote(s);
  else limousine(s);
}
