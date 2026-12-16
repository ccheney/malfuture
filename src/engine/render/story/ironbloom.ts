import { localModelId } from '../../../game/map/campaign/districtPlans.js';
import { pell } from './glassbone.js';
import { kiteSwing } from './prologue.js';
import type { StoryStage } from './stage.js';

const rad = Math.PI / 180;
const sides = [-1, 1];
const iron = [0.15, 0.186, 0.204],
  steel = [0.423, 0.49, 0.502],
  dark = [0.059, 0.071, 0.093],
  copper = [0.682, 0.304, 0.127],
  brass = [0.838, 0.539, 0.194],
  flame = [1, 0.325, 0.049],
  ivory = [0.923, 0.867, 0.701],
  mint = [0.192, 0.946, 0.783],
  red = [0.619, 0.105, 0.032],
  green = [0.055, 0.318, 0.239];

function cue(t: number, start = 0, end = 1) {
  const u = Math.max(0, Math.min(1, (t - start) / (end - start)));
  return u * u * (3 - 2 * u);
}

type Grip = (point: Point) => void;
function actor(s: StoryStage, x: number, y: number, z: number, yaw: number, scale: number, grip?: Grip) {
  const c = Math.cos(yaw * rad) * scale,
    d = Math.sin(yaw * rad) * scale;
  return (model: string, dx = 0, dy = 0, dz = 0, turn = 0, pitch = 0, roll = 0, size = 1, contact?: Point) => {
    const ox = x + c * dx + d * dz,
      oy = y + dy * scale,
      oz = z + c * dz - d * dx;
    const heading = yaw + turn,
      k = scale * size;
    s.put(
      model.includes(':') || model.startsWith('campaign_') ? model : 'ibFilm_' + model,
      ox,
      oy,
      oz,
      heading,
      k,
      pitch,
      roll
    );
    if (!contact || !grip) return;
    // Follow the renderer's Y-X-Z rotation order at the actual finger,
    // so a prop stays in the hand through turns, leans and wrist motion.
    const [i, j, h] = contact;
    const a = roll * rad,
      b = pitch * rad,
      f = heading * rad;
    const horizontal = i * Math.cos(a) - j * Math.sin(a),
      vertical = i * Math.sin(a) + j * Math.cos(a);
    const forward = vertical * Math.sin(b) + h * Math.cos(b);
    grip([
      ox + k * (horizontal * Math.cos(f) + forward * Math.sin(f)),
      oy + k * (vertical * Math.cos(b) - h * Math.sin(b)),
      oz + k * (forward * Math.cos(f) - horizontal * Math.sin(f)),
    ]);
  };
}

/** Shared with the other side of the quarry link and the fracture sequence.
 * The origin is the surface under the feet. After the bearing lets go the
 * only support left is the rear foot and the two soldering irons. */
export function tack(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  yaw = 0,
  scale = 1,
  wave = 0,
  broken = false,
  stride = 0,
  grip?: Grip
) {
  const unit = 'unit:ironbloom:engineer:';
  const part = actor(s, x, y, z, yaw, scale * 0.816, grip);
  const step = s.time * 14,
    rock = broken ? 9 : 1.6 * Math.sin(s.time * 3),
    bank = broken ? -7 : stride * 2.8 * Math.cos(step);
  // This rig has a body pivot at ground level. Rotate about the welding
  // drum instead and transform each socket so the cables stay attached.
  const cs = Math.cos(rock * rad),
    sn = Math.sin(rock * rad),
    cb = Math.cos(bank * rad),
    sb = Math.sin(bank * rad);
  const settle = broken ? 0.283 : 0.38 + 0.006 * Math.sin(s.time * 5);
  const pivot = (i: number, h: number, j: number): [number, number, number] => {
    const dy = h - 0.38,
      a = sb * i + cb * dy;
    return [cb * i - sb * dy, settle + cs * a - sn * j, cs * j + sn * a];
  };
  part(unit + 'body', ...pivot(0, 0, 0), 0, rock, bank);
  part(unit + 'beacon', ...pivot(0, 0.617, -0.028), s.reduced ? 0 : s.t * 132, rock, bank);
  for (const side of sides) {
    const suffix = side < 0 ? 'L' : 'R';
    for (const end of sides) {
      const anchor = pivot(0.188 * side, 0.38, 0.136 * end);
      if (broken && (end > 0 || side < 0)) {
        part('wires', ...anchor, (side < 0 ? 180 : 0) + 35 - side * end * 35, 0, -8, 1.52);
        continue;
      }
      const stepPhase = side * end,
        lift = stride * Math.max(0, Math.cos(step) * stepPhase);
      // Abduct the surviving rear leg. In the walk cycle the stance
      // pair stay planted while the diagonal pair clear the surface.
      part(
        unit + (end > 0 ? 'leg' : 'legRear') + suffix,
        ...anchor,
        stride * 13 * Math.sin(step) * stepPhase,
        broken ? 23.4 : 0,
        side * lift * 16
      );
    }
    const motion = side > 0 ? wave : 0;
    part(
      unit + 'tool' + suffix,
      ...pivot(0.166 * side, 0.41, 0.225),
      side * (6 + motion * 16) + motion * 13 * Math.cos(s.t * 7),
      broken ? 22 - side * 2.7 : -motion * (58 + 10 * Math.sin(s.t * 9)) + 3 * Math.sin(s.time * 4 + side),
      0,
      1,
      side === 1 && grip ? [-0.053, -0.087, 0.494] : undefined
    );
  }
}

type Pose = {
  scale?: number;
  pitch?: number;
  look?: number;
  left?: number;
  right?: number;
  stride?: number;
  tilt?: number;
  ceiling?: number;
};
export function marshal(s: StoryStage, x: number, y: number, z: number, yaw = 0, pose: Pose = {}, grip?: Grip) {
  const { scale = 1, pitch = 0, look = 0, left = 0, right = 0, stride = 0, tilt = 0 } = pose;
  const step = s.time * 5.3,
    walk = stride * Math.sin(step),
    bob = 0.013 * Math.sin(s.time * 2.6) + 0.038 * stride * Math.abs(walk);
  const part = actor(s, x, y, z, yaw, scale, grip);
  const unit = 'legend:ironbloom:first:';
  part(unit + 'body', 0, bob, 0, 0, 0, tilt);
  part(
    unit + 'workerHead',
    -2.5 * tilt * rad,
    2.5 + bob,
    0.055,
    look + 1.5 * Math.sin(s.t * 1.91),
    pitch + Math.sin(s.t * 3),
    tilt
  );
  for (const side of sides) {
    const limb = side < 0 ? 'L' : 'R';
    const lift = side < 0 ? left : right;
    // Raise the shoulder bearing before the gauntlet passes the visor.
    const clearance = cue(lift, 21, 85);
    const shoulder = 2.072 + bob + side * tilt * rad * 0.79;
    const roll = tilt + side * (2 + 4 * clearance);
    let swing = -lift + side * walk * 17 + 1.8 * Math.cos(s.time * 2.4);
    if (pose.ceiling !== undefined) {
      // The outer edge of the thumb is the highest point on the raised
      // native glove. Keep both thumbs touching even as the yoke tilts.
      const reach = 1.181 * Math.cos(rad * roll) + side * 0.084 * Math.sin(rad * roll);
      const contact = (pose.ceiling - y) / scale - shoulder;
      const angle = Math.atan2(reach, 0.514) + Math.asin(Math.min(1, contact / Math.hypot(reach, 0.514)));
      swing += (-angle / rad - swing) * (1 - cue(contact, 1.224, 1.283));
    }
    part(
      unit + 'workerArm' + limb,
      side * (0.837 + 0.081 * clearance) - 2.07 * tilt * rad,
      shoulder,
      0,
      0,
      swing,
      roll,
      1,
      side === 1 && grip ? [0.068, -1.115, 0.442] : undefined
    );
    const gait = -side * walk * 22;
    const sole = 1.079 * Math.cos(gait * rad) + Math.sin(gait * rad) * (gait > 0 ? 0.437 : -0.297);
    part(unit + 'leg' + limb, side * 0.222, sole + stride * 0.079 * Math.max(0, side * Math.cos(step)), 0, 0, gait);
  }
}

type Point = [number, number, number];
type ChairPose = Pose & { leftContact?: Point; rightContact?: Point };
function venn(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  yaw = 0,
  pose: ChairPose = {},
  key = false,
  phone?: number
) {
  const { scale = 1, pitch = 0, look = 0, left = 0, right = 0, stride = 0, tilt = 0 } = pose;
  const step = s.time * 7,
    walk = stride * Math.sin(step),
    bob = 0.01 * Math.sin(s.time * 3) + stride * 0.04 * Math.abs(walk);
  const part = actor(s, x, y, z, yaw, scale);
  part('venn', 0, bob);
  part('mask', 0, 1.644 + bob, 0.045, look + 2.2 * Math.cos(s.time * 1.68), pitch + 2 * Math.sin(s.t * 3), tilt);
  for (const side of sides) {
    const lift = side < 0 ? left : right;
    const target = side < 0 ? pose.leftContact : pose.rightContact;
    const h = 1.318 + bob,
      base = side * 0.452;
    if (side > 0 && phone !== undefined) part('phoneArm', base, h, 0, 0, phone * 86);
    else {
      // Solve the elbow in the vertical plane containing the shoulder
      // and fingertip. Never stretch a limb to chase an unreachable mark.
      const upper = 0.355,
        lower = Math.hypot(0.566, 0.169);
      const bend = Math.atan2(0.169, 0.566);
      let turn = side * 6,
        a = rad * (lift - side * walk * 28),
        b = a + rad * 4;
      if (target) {
        const dx = (target[0] - x) / scale,
          dz = (target[2] - z) / scale;
        const i = dx * Math.cos(yaw * rad) - dz * Math.sin(yaw * rad) - base;
        const j = dx * Math.sin(yaw * rad) + dz * Math.cos(yaw * rad);
        const dy = (target[1] - y) / scale - h,
          plan = Math.hypot(i, j);
        const reach = Math.min(upper + lower, Math.max(lower - upper, Math.hypot(plan, dy)));
        const angle = Math.atan2(plan, -dy);
        const flex = (one: number, two: number) =>
          Math.acos(Math.max(-1, Math.min(1, (one * one + reach * reach - two * two) / (2 * one * reach))));
        turn = Math.atan2(i, j) / rad;
        a = angle + (dy > 0 ? 1 : -1) * flex(upper, lower);
        b = angle - (dy > 0 ? 1 : -1) * flex(lower, upper) - bend;
      }
      const elbow = upper * Math.sin(a),
        ix = Math.sin(turn * rad),
        iz = Math.cos(turn * rad);
      part('sleeve', base, h, 0, turn, -a / rad);
      part('forearm', base + ix * elbow, h - upper * Math.cos(a), iz * elbow, turn, -b / rad);
      if (side > 0 && key) {
        const forward = elbow + 0.509 * Math.sin(b + bend);
        part(
          'key',
          base + ix * forward,
          h - upper * Math.cos(a) - 0.509 * Math.cos(b + bend),
          iz * forward,
          0,
          21 * walk,
          5 * Math.sin(step)
        );
      }
    }
    const swing = -side * walk * 31;
    const sole = 0.69 * Math.cos(swing * rad) + Math.sin(swing * rad) * (swing > 0 ? 0.195 : -0.085);
    part('spindle', side * 0.156, sole + stride * 0.072 * Math.max(0, side * Math.cos(step)), 0, 0, swing);
  }
}

// Continue inserts beyond the frame with the stock telescoping linkage.
// The wrist is 0.57 units behind the knuckles. A visible operator takes
// precedence over an off-camera shoulder.
function reach(s: StoryStage, origin: Point, yaw: number, pitch: number, size: number, socket?: Point, tool = false) {
  const a = yaw * rad,
    b = pitch * rad;
  const vx = Math.sin(a) * Math.cos(b),
    vy = -Math.sin(b),
    vz = Math.cos(a) * Math.cos(b);
  const back = (tool ? -0.021 : 0.57) * size;
  const [x, y, z] = origin;
  const start: Point = [x - vx * back, y - vy * back, z - vz * back];
  const length = (s.art === 'rail-watch' ? 5.42 : s.art === 'z-bench-set' ? 4.16 : 3.1) * size;
  const port = socket ?? [x - vx * length, y - vy * length, z - vz * length];
  const dx = port[0] - start[0],
    dy = port[1] - start[1],
    dz = port[2] - start[2];
  const distance = Math.hypot(dx, dy, dz);
  if (distance < 0.036) return;
  const segments = Math.max(1, Math.round(distance / (size * 0.79)));
  for (let i = 0; i < segments; i++) {
    s.put(
      'bcFilm_forearm',
      start[0] + (dx * i) / segments,
      start[1] + (dy * i) / segments,
      start[2] + (dz * i) / segments,
      Math.atan2(dx, dz) / rad,
      (1.067 * distance) / segments,
      -Math.atan2(dy, Math.hypot(dx, dz)) / rad
    );
  }
}
function prop(s: StoryStage, id: string, x = 0, y = 0, z = 0, yaw = 0, r = 1, pitch = 0, roll = 0, socket?: Point) {
  s.put('ibFilm_' + id, x, y, z, yaw, r, pitch, roll);
  if (id === 'glove' || id === 'clerk' || id === 'fitter') reach(s, [x, y, z], yaw, pitch, r, socket);
}
function weldTool(
  s: StoryStage,
  x: number,
  y: number,
  z: number,
  yaw: number,
  scale: number,
  pitch: number,
  left = false
) {
  s.put('unit:ironbloom:engineer:' + (left ? 'toolL' : 'toolR'), x, y, z, yaw, scale, pitch);
  reach(s, [x, y, z], yaw, pitch, scale * 0.69, undefined, true);
}
function site(id: string) {
  return localModelId('ironbloom', false, id);
}
function bearing(s: StoryStage, x: number, y: number, z: number, yaw: number, r: number, roll = 0) {
  s.put('zFilm_bearing', x, y, z, yaw, r / 1.5, 0, roll);
  prop(s, 'marks', x, y, z, yaw, r, 0, roll);
}
function plate(s: StoryStage, x = 0, z = 0) {
  s.put(localModelId('ironbloom', true, 'plates'), x, -0.028, z);
}
function paySlip(s: StoryStage, x: number, y: number, z: number, yaw = 0, scale = 1, tip = 0) {
  s.put(site('punchedSlip'), x, y, z, yaw + 90, 0.184 * scale, 0, tip);
}
function timeRack(s: StoryStage, x: number, z: number, r = 1) {
  s.put(localModelId('ironbloom', true, 'rack'), x, -0.15 * r, z - 1.51 * r, 0, r);
}
function road(s: StoryStage, x: number, y: number, z: number, count: number, scale: number, yaw = 0) {
  for (let i = 0; i < count; i++) {
    const d = (i - (count - 1) / 2) * 2.2 * scale;
    s.put('bridge_span_solid', x + Math.sin(yaw * rad) * d, y - 0.49 * scale, z + Math.cos(yaw * rad) * d, yaw, scale);
  }
}
function home(s: StoryStage, id: string, x: number, z: number, r = 1, yaw = 0) {
  s.put(localModelId('ironbloom', true, id), x, 0, z, yaw, r);
}
function outside(s: StoryStage, gate = false) {
  home(s, 'kiln', -13, -9, 1.1, 24);
  home(s, 'casting', 12, -11, 1.1, -29);
  home(s, gate ? 'threshold' : 'crane', 0, -11);
  home(s, 'lamp', -4.2, -5);
  home(s, 'spools', 5, -3);
  for (const d of sides) {
    home(s, 'lodging', d * 17, 3, 1.35, -d * 88);
    home(s, 'press', d * 7, -17, 1.36);
  }
}
function office(s: StoryStage) {
  timeRack(s, 0, -4);
  home(s, 'booth', 6.571, -4.921, 0.858, -21);
  s.put(site('ballotCounter'), -6.841, 0, -4.917, 24, 0.922);
  prop(s, 'clock', 0, 2.74, -3.5, 0, 1.78);
  s.put(site('readers'), -4.259, 0, -0.319, 79, 0.701);
  prop(s, 'desk');
}
function sparks(s: StoryStage, x: number, y: number, z: number, r = 1) {
  if (s.reduced) return;
  s.fx('sparks', x, y, z, r, 0.93, 0, r * 0.41, 0.04);
  s.fx('glow', x, y, z, 0.34 * r, 0.85);
}
function vapor(s: StoryStage, x: number, y: number, z: number, r = 1) {
  if (!s.reduced) s.fx('steam', x, y, z, 0.58 * r, 0.88, r * 0.43, r * 0.93, 0);
}
function book(s: StoryStage) {
  prop(s, 'ledger', 0, 1, 0);
  prop(s, 'page', -0.359, 1.104, 0);
  prop(s, 'blank', 0.359, 1.104, 0);
  prop(s, 'badge', 0.629, 1.191, 0.222, 0, 0.374, -90);
}
function proxy(s: StoryStage, x: number, y: number, z: number, r: number, p = 1) {
  const violet = [0.235, 0.048, 0.341];
  const stem = cue(p, 0, 0.36),
    fork = cue(p, 0.36, 0.65),
    last = cue(p, 0.65, 0.97);
  if (stem > 0) s.box(x, y, z + 0.095 * r * (1 - stem), 0.023 * r, 0.005, 0.19 * r * stem, violet);
  for (const d of sides) {
    const a = d < 0 ? fork : last;
    if (a > 0) s.box(x + d * 0.041 * r * a, y, z - 0.028 * r * a, 0.022 * r, 0.005, 0.216 * r * a, violet, 0, -d * 22);
  }
}
function chalk(s: StoryStage, x: number, z: number, progress = 1) {
  if (progress === 1) {
    s.put(site('firstSteps'), x, 0, z, 0, 0.482);
    return;
  }
  for (const d of sides) {
    const f = cue(progress, d < 0 ? 0 : 0.51, d < 0 ? 0.49 : 1);
    if (!f) continue;
    const cx = x + d * 0.292;
    for (const a of sides) {
      s.box(cx + a * 0.239, 0.018, z + 0.365 * (1 - f), 0.024, 0.014, 0.73 * f, ivory, 0.16);
      s.box(cx, 0.018, z + a * 0.355, 0.46 * f, 0.014, 0.024, ivory, 0.16);
    }
    for (let i = -1; i <= 1; i++) s.box(cx + 0.119 * i, 0.019, z + 0.224, 0.053 * f, 0.011, 0.206, ivory, 0.09);
  }
}

function prologue(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.41);
  switch (s.art) {
    case 'p-sella':
    case 'west-wheel':
    case 'furnace-crane': {
      const retired = s.art === 'furnace-crane',
        lift = s.art === 'west-wheel';
      const x = retired ? -1.85 : lift ? 0.41 + 0.31 * m : -4.65 + 5.06 * cue(u, 0.12, 0.93);
      const gap = lift ? 0.133 * cue(u, 0.11, 0.87) : 0;
      outside(s);
      for (let i = -1; i <= 1; i++) plate(s, i * 8.22, 0);
      for (const d of sides) s.box(0, 0.2, d * 0.21, 25, 0.085, 0.113, brass, 0.22);
      s.fx('beam', x - 1.242, 0.192, 0, 0.041, 0.62, 2.484, 0, 0);
      if (lift) s.fx('glow', x, 0.243 + gap / 2, 0.414, 0.46, 8 * gap);
      for (let i = 0; i < 3; i++) {
        prop(s, 'wheel', x - i * 3.73, 1.983 + (i === 0 ? gap : 0), 0, 0, 1.74, 0, -x * 33);
        s.box(x - i * 3.73, 4.96, -0.523, 1.04, 6.1, 0.821, red);
      }
      s.box(x - 3.52, 3.455, -0.024, 10.68, 0.596, 1.064, brass);
      s.box(x - 2.12, 8.14, -0.37, 12.43, 0.89, 1.02, red);
      prop(s, 'hook', x + 2.94, retired ? 3.17 - 2.13 * m : 4.72, -0.29, 0, 1.12, 0, 3 * Math.sin(t));
      if (retired) {
        venn(s, 2.87, 0, 1.53, -62, { pitch: 19 * m });
        s.aim(0.17, 1.62, 0.74, 8.48 - m * 1.35, -22 + 9 * m, 0);
      } else if (lift) s.aim(x, 0.29, 0.23, 2.14 - 0.473 * m, -15 + 11 * m, 0, 28);
      else s.aim(-2.29 + 2.8 * m, 1.44 - 0.65 * m, 0, 7.31 - 2.94 * m, -42 + 23 * m, -5);
      return;
    }
    case 'p-west': {
      outside(s);
      home(s, 'threshold', 0, -1.1, 1.24);
      for (const d of sides) {
        prop(s, 'door', d * (2.13 + 2 * m), 0, -0.39, 0, 1.23);
        for (let i = 0; i < 3; i++) s.put('unit:ironbloom:harvester', 3.14 * d, 0, 6.31 + i * 3.7 - 3.7 * m, 180, 0.87);
      }
      s.aim(0, 6.96 + m * 1.45, 0.154, 27.1 - 5.49 * m, -5 + 10 * m, -9);
      return;
    }
    case 'p-transfer': {
      const f = cue(u, 0.21, 0.8);
      timeRack(s, 0, -3);
      marshal(s, 0, 0, 0, 180, { pitch: 24 - f * 18, look: 12 * cue(u, 0.8, 1) });
      s.box(0, 2.22, 0.428, 0.52, 0.098, 0.16, dark);
      prop(s, 'badge', 0, 2.656 - 0.347 * f, 0.623 - 0.155 * f, 0, 0.79);
      for (const d of sides) prop(s, 'fitter', d * 0.343, 2.661 - 0.348 * f, 0.594 - 0.128 * f, -d * 94, 0.872, 6);
      s.aim(0, 2.423, 0.461, 2.67 - m * 1.01, -29 + 41 * m, 16, 32);
      return;
    }
    case 'first-door': {
      outside(s, true);
      const move = cue(u, 0.17, 0.683),
        z = -4 + move * 2.78;
      marshal(s, 0, 0, z, 8, {
        pitch: 12 + m * 23,
        left: 23 * move,
        right: 42 * (1 - move),
        stride: 0.94 * Math.sin(move * Math.PI),
        tilt: 4 * Math.sin(t * 1.5),
      });
      s.aim(0.41 - 0.53 * m, 2.55 - 1.32 * m, z, 11.8 - 5.25 * m, 19 * m, -7 + 10 * m);
      return;
    }
    case '01': {
      outside(s);
      const mark = cue(u, 0.19, 0.58),
        retreat = cue(u, 0.54, 0.95),
        reach = cue(u, 0.76, 1);
      marshal(s, -0.25, 0, -0.772 + 0.3 * reach, 0, {
        pitch: 33 - 22 * reach,
        stride: 0.69 * Math.sin(reach * Math.PI),
      });
      chalk(s, -0.25, 0.239, mark);
      venn(s, 1.3 + 1.99 * retreat, 0, 0.463 + 1.88 * retreat, -89 - 41 * retreat, {
        pitch: 27 * (1 - retreat),
        leftContact: mark > 0 && mark < 1 ? [1.139, 0.453, 0.074] : undefined,
        left: 6 + 72 * reach,
        right: 6 + 72 * reach,
        stride: Math.sin(retreat * Math.PI),
      });
      if (mark > 0 && mark < 1) {
        const x = -0.538 + 0.581 * cue(mark, 0.454, 0.577);
        const dx = 1.139 - x;
        s.box(
          x + dx / 2,
          0.226,
          0.074,
          0.031,
          Math.hypot(dx, 0.368),
          0.031,
          brass,
          0,
          0,
          0,
          -Math.atan2(dx, 0.368) / rad
        );
        s.box(x, 0.052, 0.074, 0.067, 0.118, 0.063, ivory);
      }
      s.aim(
        0.029 + 1.28 * m,
        1.258 + 0.214 * retreat,
        0.221,
        5.313 + 2.246 * retreat,
        14 + 12 * m,
        4 - 6 * retreat,
        43
      );
      return;
    }
    case 'p-roll':
    case 'roll-blank': {
      const blank = s.art === 'roll-blank';
      office(s);
      book(s);
      prop(s, 'pencil', 0.31, 1.204, 0.329, -12, 1.13, 90, 86);
      prop(s, 'stamp', 0.94, 1, -0.269);
      venn(s, 0, 0, -1.25, 9, {
        pitch: 21 + 7 * m,
        leftContact: [-0.552, 1.245, -0.453],
        rightContact: [0.573, 1.243, -0.462],
      });
      if (blank) {
        const f = cue(u, 0, 0.42);
        prop(s, 'page', 0.36 * Math.cos(Math.PI * f), 1.204 + 0.362 * Math.sin(Math.PI * f), 0, 0, 1, 0, 180 * f);
        s.aim(0.23 + 0.149 * m, 1.18, 0.122 + 0.086 * m, 1.487 - 0.55 * m, -17 + 23 * m, 57 + 16 * m);
      } else {
        for (const d of sides) prop(s, 'glove', d * (0.893 - 0.244 * m), 1.303, 0.37 - 0.24 * m, 180 + d * 16, 1.19, 7);
        s.aim(0, 1.72 - 0.553 * m, -0.67 + 0.663 * m, 3.65 - 1.48 * m, 29 - 21 * m, 21 + 24 * m);
      }
    }
  }
}

function coach(s: StoryStage, may: boolean, x: number, y: number, z: number, blink = 0) {
  s.put('campaign_bus_' + (may ? 'may' : 'brother'), x, y, z);
  if (s.art === 'shift-answer') s.box(x, y + 2.303, z + 2.079, 1.127, 0.293, 0.013, dark);
  if (blink > 0.08)
    for (const d of sides) {
      s.box(x + d * 0.276, y + 2.3, z + 2.101, 0.361, 0.219, 0.022, may ? [1, 0.632, 0.065] : mint, 1.6 * blink);
    }
  for (const d of sides) {
    s.box(x + 1.137 * d, y + 1.731, z + 1.54, 0.232, 0.413, 0.078, dark);
    s.box(x + 1.136 * d, y + 1.731, z + 1.587, 0.171, 0.345, 0.023, steel);
    s.box(x + d * 1.037, y + 1.91, z + 1.54, 0.352, 0.048, 0.053, iron);
  }
}
function buses(s: StoryStage) {
  const { t, u } = s,
    m = cue(u);
  outside(s, true);
  switch (s.art) {
    case 'p-yard':
    case 'blocks': {
      s.box(0, 0.011, 2, 14, 0.018, 16, [0.671, 0.473, 0.288]);
      for (let row = 0; row < 4; row++) {
        const z = 6.493 - row * 3.559;
        s.put(site('doubleTrack'), -4.114, 0.009, z, 0, 0.839);
        if (row < 2) s.put(site('singleTrack'), 1.862, 0.011, z, 0, 0.839);
      }
      s.put(site('paradeStop'), -1.37, 0, -7.83, 0, 0.905);
      s.fx('dust', 0.19, 0.207, 0.171, 1.306, 0.44, 0.541, 0.113, 0.332);
      coach(s, false, 1.85, 0.31, -0.942);
      coach(s, true, -4.12, 0, -6.509);
      for (const d of sides) {
        s.box(1.84 + d * 0.758, 0.398, 0.147, 0.419, 0.796, 0.571, red);
        s.put('unit:rustborn:engineer', 1.79 + d * (1.76 + 0.161 * Math.sin(t * 3)), 0, 0.698, -d * 76, 0.83);
      }
      for (let i = 0; i < 4; i++)
        for (const offset of [-0.09, 0.09])
          s.box(2.773, 2.021, -2.063 + 0.78 * i + offset, 0.021, 0.056, 0.079, mint, 0.77);
      sparks(s, 2.872, 0.841, 0.263, 0.6);
      if (s.art === 'blocks') s.aim(2.471, 1.041, 0.391 - m * 0.57, 4.329, -59 - 24 * m, 2);
      else s.aim(-0.534, 0.552, 3.46 - 4.73 * m, 14 - 2.18 * m, -21 + 27 * m, 49 - 17 * m);
      return;
    }
    case 'p-mirror': {
      const back = cue(u, 0.23, 0.83);
      coach(s, false, -0.22, 0, 0);
      coach(s, true, 3.33, 0, 3.563 - 5.6 * back);
      marshal(s, 5.355, 0, 1.864, -106, { left: 92 + 28 * Math.sin(t * 4) });
      s.aim(1.953, 1.653, 2.36 - 1.251 * back, 5.486 - 1.551 * m, 8 - 23 * m, 4, 42);
      return;
    }
    case 'shift-answer':
    case 'p-scale': {
      const through = s.art === 'p-scale',
        z = through ? -5.3 + 6.8 * u : 0;
      const signal = (f: number) =>
        Math.max(0, Math.sin(Math.PI * cue(u, f, f + 0.107)), Math.sin(Math.PI * cue(u, f + 0.142, f + 0.249)));
      for (let i = -1; i <= 1; i++) plate(s, 0, i * 3.881);
      coach(s, true, -1.369, 0.157, z, through ? 0 : signal(0.121));
      coach(s, false, 1.369, 0.157, z, through ? 0 : signal(0.603));
      if (through) s.aim(0, 1, z, 11.1, 11 - 18 * m, 39);
      else s.aim(-0.773 + 1.546 * m, 2.116, 1.644, 5.247, -12 + 24 * m, 4, 31);
      return;
    }
    case '03':
    case 'recognized': {
      const close = s.art === 'recognized',
        walk = close ? 1 : cue(u, 0, 0.54);
      plate(s);
      coach(s, false, -1.833, 0, -4.562);
      marshal(s, 0.903, 0.168, 0, -48, { pitch: 19 + 16 * walk, look: -17 + 19 * m, tilt: close ? -3 * m : 0 });
      tack(
        s,
        -1.229 + 0.786 * walk,
        0.167,
        -1.787 + 2.06 * walk,
        38 + 29 * m,
        1,
        close ? 0 : cue(u, 0.71, 0.86),
        false,
        Math.sin(Math.PI * walk)
      );
      if (close) s.aim(0.638, 2.391, 0.321, 3.561 - 1.191 * m, 39 + 13 * m, -17, 31);
      else s.aim(-0.758 + 0.405 * m, 0.483, -0.736 + 1.063 * walk, 2.31 - 0.461 * m, -6 - 23 * m, 3, 36);
    }
  }
}

// In the home visits we start over the actual district. The next cut follows
// a single object through the yard, office or hall at machine height.
function hat(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.32);
  switch (s.art) {
    case 'hat-baggage': {
      if (u < 0.285) {
        s.establish(58 - 37 * u, 31 - 28 * u, 31);
        return;
      }
      outside(s);
      const x = 5 - 10 * u;
      home(s, 'tractor', x, 0, 0.726);
      for (let i = 1; i < 4; i++) home(s, 'cart', x + 4.8 * i, 0, 0.722);
      // Em's hat is already on the tractor. Track it all the way to the rack.
      s.aim(x - 0.806, 2.551, 0, 5.231 - 2.179 * cue(u, 0.284, 1), 31 - 19 * m, -4 + 16 * m);
      return;
    }
    case 'hat-holes':
    case 'three-claims': {
      office(s);
      const close = s.art === 'hat-holes',
        h = close ? cue(u, 0.23, 0.73) * 0.121 : 0;
      prop(s, 'cap', 0, 1 + h, 0, 0, 1.2, -48 * h);
      if (close) {
        prop(s, 'clerk', 0.234, 1.031 + h, 0.437, -114, 0.78);
        s.aim(0, 1.155 + h, 0.226, 1.042 - m * 0.331, -34 + 45 * m, 14, 32);
      } else {
        for (const d of sides)
          prop(
            s,
            d < 0 ? 'clerk' : 'fitter',
            d * (0.91 - 0.423 * cue(u, 0.179, 0.831)),
            1.184,
            0.162,
            -d * 106,
            d < 0 ? 0.917 : 1.226
          );
        prop(s, 'glove', 0, 1.422 - 0.117 * m, -0.751 + 0.398 * m, 0, 1.28, 21);
        s.aim(0, 1.189, 0, 1.68 + 0.37 * m, 19 - 28 * m, 34 - 14 * m);
      }
      return;
    }
    case 'hat-waiting': {
      outside(s);
      const z = -5.3 + 4.55 * u;
      s.put('unit:ironbloom:engineer', -0.217, 0, z, 4, 1.53);
      prop(s, 'cap', 0.53, 0.42 + 0.046 * Math.sin(6 * t), z + 0.326, 18, 1.5, 19);
      for (const d of sides) {
        s.box(1.521 * d, 1.525, 2, 0.238, 3.05, 0.211, brass);
        prop(s, 'seat', d * 1.241, 0, 2.661, 180, 1.43);
      }
      s.box(0, 2.914, 2, 3, 0.33, 0.32, brass);
      s.box(0, 0.09, 2.823, 4.34, 0.171, 1.82, iron);
      s.aim(0, 1.014, 0.344, 6.494 - 1.022 * m, -6 + 7 * m, 3);
    }
  }
}
function officeClock(s: StoryStage) {
  const { u } = s,
    m = cue(u);
  if (s.art === 'clock-grate' && u < 0.28) {
    s.establish(45 + 38 * u, -37 + 18 * u, 26);
    return;
  }
  office(s);
  s.night(0.442);
  const wedged = s.art === 'clock-prop';
  const y = wedged ? 1.636 - 0.42 * m : 1.32;
  if (s.art !== 'proxy') {
    s.put('campaign_door_shutter_closed', 0, y - 0.071, -0.438, 0, 1.79);
  }
  switch (s.art) {
    case 'clock-grate':
      prop(s, 'clock', 0.888, 2.09, -0.076);
      prop(s, 'timePress', -0.461, 1.49, -0.067);
      for (let i = 0; i < 20; i++) {
        const f = (i * 0.05 + s.t * 0.18) % 1;
        paySlip(
          s,
          -0.46 + Math.sin(i * 1.7) * 0.459 * f,
          1.406 - 0.361 * cue(f, 0, 0.32) - 0.998 * cue(f, 0.613, 0.92),
          0.148 + 1.351 * f,
          25 * Math.sin(i),
          1,
          33 + 25 * Math.sin(9 * f)
        );
      }
      for (let i = 0; i < 17; i++)
        paySlip(s, -1.62 + 0.156 * i, 0.018 + i * 0.003, 1.644 + 0.342 * Math.sin(5 * i), i * 29, 1.121);
      s.aim(-0.49, 1.082 + 0.413 * m, 0.26, 4.361 - 0.976 * m, -14 + 25 * m, 10 - 17 * m);
      return;
    case 'clock-prop': {
      const z = 0.36 - 0.57 * cue(u, 0.097, 0.56);
      prop(s, 'wedge', 0, 1.006, z);
      prop(s, 'clerk', -0.208, 1.171, z, -272, 0.79, 14);
      s.aim(0, 1.181, z, 1.481 - m * 0.38, -19, 12 + 4 * m);
      return;
    }
    case 'last-stub': {
      const z = -0.333 + 0.78 * cue(u, 0.055, 0.86);
      paySlip(s, 0, 1.006, z, 2);
      prop(s, 'clerk', -0.136, 1.094, z - 0.17, 7, 0.77, 4, 0, [2.419, 1.237, -1.612]);
      prop(s, 'glove', 0.177, 1.137, 0.846 - 0.219 * m, 184);
      s.aim(0, 1.064, 0.091 + m * 0.208, 1.406, -29 + 13 * m, 13 + 21 * m);
      return;
    }
    case 'proxy': {
      const a = cue(u, 0.102, 0.672);
      s.box(0, 1.014, 0, 0.41, 0.02, 0.298, ivory);
      for (let i = -2; i <= 2; i++) s.box(-0.172, 1.025, i * 0.048, 0.014, 0.002, 0.022, green);
      proxy(s, 0, 1.027, 0, 0.811, a);
      const x = a < 0.36 ? 0 : a < 0.65 ? -0.067 * cue(a, 0.36, 0.65) : 0.067 * cue(a, 0.65, 1),
        z = 0.082 - 0.089 * cue(a, 0, 0.36) - 0.095 * Math.sin(Math.PI * cue(a, 0.36, 1) * 2) ** 2;
      prop(s, 'pencil', x, 1.029, z, 0, 1.28, 0, -29);
      prop(s, 'clerk', x + 0.21, 1.15, z, -88, 0.692);
      prop(s, 'stamp', -0.313, 1, 0.017);
      s.aim(-0.018, 1.04, 0, 1.063 - 0.401 * m, 8 + 8 * m, 51 + 18 * m);
    }
  }
}

function benches(s: StoryStage, fall: number, empty = false) {
  timeRack(s, 0, -6);
  for (const d of sides) {
    s.put(site('raisedHand'), d * 5.294, 0, -6.614, -14 * d, 0.976);
    home(s, 'lamp', d * 3.514, -3.259, 1.119);
  }
  prop(s, 'clock', 0, 3.83, -5.64, 0, 2.33);
  for (const d of sides)
    for (let row = 0; row < 4; row++)
      for (let col = 0; col < 4; col++) {
        const x = d * (1.176 + 0.791 * col),
          z = 0.133 + row * 0.963;
        prop(s, 'seat', x, 0, z, 180);
        const angle =
          (empty || d < 0 ? cue(fall, 0.029 * row + 0.037 * col, 0.33 + 0.093 * row + 0.044 * col) : 0) * 87;
        prop(s, 'cushion', x, 0.488, z, 180, 1, angle - 87);
      }
  s.box(0, 0.192, -3, 6.18, 0.384, 2.842, iron);
  s.box(0, 0.388, -2.899, 5.911, 0.032, 2.151, brass);
  s.box(0.316, 0.993, -2.616, 0.047, 1.191, 0.047, steel);
  s.box(0.316, 1.672, -2.616, 0.144, 0.218, 0.139, dark);
}
function concert(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.49);
  switch (s.art) {
    case 'kiln-instrument':
      outside(s);
      s.put(localModelId('ironbloom', true, 'kiln'), -0.517, -1.874, -1.03, 0, 0.446);
      tack(s, 0.573, 0, 0.378, -77, 1.21, 0, false, 0, ([x, y, z]) => {
        prop(s, 'mallet', x, y, z, -63, 1.164, 0, 26 + 25 * Math.sin(t * 9));
      });
      if (Math.sin(t * 9) > 0.695) s.fx('dust', -0.439, 0.586, -0.082, 0.216, 0.737, 0.01, 0.177, 0.039);
      s.aim(0.158 - m * 0.194, 0.473, 0.198, 2.49 + 0.434 * m, 27 - 19 * m, 12);
      return;
    case 'kettle':
      office(s);
      prop(s, 'clock', 0.557, 1.699, -0.594, 0, 0.91);
      s.fx('glow', 0, 1.024, 0, 0.244, 0.654);
      prop(s, 'kettle', 0, 1.018 + 0.002 * Math.sin(32 * t), 0);
      vapor(s, 0.338, 1.389, 0.004, 0.708);
      s.aim(0.122, 1.311, 0, 1.28 + 0.45 * m, -9 + 17 * m, 9);
      return;
    case 'cart-circuit': {
      // Descend from the real time office into the percussion court. Follow
      // the empty car along the near curve with the bandstand behind it.
      s.night(0.118);
      if (u < 0.244) {
        s.establish(52 - 34 * u, -28 + 34 * u, 33);
        return;
      }
      const travel = (u - 0.244) / 0.756,
        bend = -1.13 + 2.39 * travel;
      const x = 4.68 * Math.sin(bend),
        z = 4.68 * Math.cos(bend);
      home(s, 'kiln', -9.81, -6.27, 0.927, 29);
      home(s, 'casting', 8.87, -7.851, 0.875, -37);
      home(s, 'lodging', -0.781, -12, 1.14);
      prop(s, 'track');
      s.put(site('percussionClub'), 0, 0, 0, 0, 0.463);
      for (const d of sides) {
        home(s, 'lamp', d * 7.15, -0.74, 1.04);
        s.put('campaign_lamp_service_lit', d * 2.656, 0, 1.335, 0, 0.86);
        s.fx('glow', d * 1.688, 1.772, 0.628, 0.421, 0.422 + 0.327 * Math.cos(t * 7 + d), 0, 0, 0, d + 1);
      }
      const attachment = actor(s, x, -0.059, z, bend / rad, 0.621);
      attachment('cartHopper');
      for (const side of sides)
        for (const axle of sides) {
          const run = (bend + 1.13) * (4.68 + side * 0.676);
          attachment(
            'cartWheel',
            axle * 1.49,
            0.91,
            side * 1.11,
            side < 0 ? 180 : 0,
            0,
            (-side * run) / (0.621 * 0.61) / rad
          );
        }
      attachment('campaign_lamp_service_lit', 2.755, 2.584, 0, 90, 0, 0, 0.499);
      const lampX = x + 1.711 * Math.cos(bend) - 0.149 * Math.sin(bend),
        lampZ = z - 1.711 * Math.sin(bend) - 0.149 * Math.cos(bend);
      s.fx('glow', lampX, 2.148, lampZ, 0.382, 0.91);
      s.fx('trail', lampX, 2.148, lampZ, 0.077, 0.731, -0.61 * Math.cos(bend), 0, 0.61 * Math.sin(bend));
      s.fx('dust', x - 0.867 * Math.cos(bend), 0.116, z + 0.866 * Math.sin(bend), 0.382, 0.634, -0.47, 0.161, 0.24);
      s.aim(x * 0.889, 1.259, z - 0.434, 6.789 + 0.61 * travel, -bend * 29 - 6, 25 - 12 * travel, 39);
      return;
    }
    case 'benches':
      benches(s, cue(u, 0.42, 0.91));
      prop(s, 'fitterHand', 0, 0.404, -3.079, 12 * Math.sin(t * 5), 0.976);
      s.aim(-0.655, 0.898, -0.732, 6.133, -12 + 14 * m, 10 - 13 * m);
      return;
    case 'music-roll':
      office(s);
      tack(s, -0.488, 1, 0, 62, 0.941);
      prop(s, 'reel', 0.427, 1.29, -0.105, 0, 0.97, 0, -214 * m);
      for (let i = 0; i < 5; i++) paySlip(s, 0.223, 1.023 + ((i * 0.075 + t * 0.115) % 0.38), 0.106, 0, 0.677, 90);
      s.aim(0.044, 1.294, 0, 2.106 - 0.411 * m, -9 + 24 * m, 12);
  }
}

function spare(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  const archive = s.art === 'kite-film' || s.art === 'film-return';
  s.night(archive ? 0.593 : 0.394);
  if (archive) {
    const close = s.art === 'film-return';
    // The reel reverses. The framing of the projection becomes the frame
    // of the film on the cut to the gap under the swing.
    const frame = close ? 3.037 - 2.37 * cue(u, 0, 0.85) : Math.min(t, 3.037);
    const rock = 0.448 * Math.sin(frame * 2.141);
    s.box(0, 3.5, -8, 17, 9, 0.256, [0.734, 0.39, 0.155], 0.272);
    s.put('campaign_door_shutter_open', 0, 0, -5.861, 0, 2.136);
    s.put('orchardHouse', -3.671, 0, -5.706, 19, 1.25);
    s.put('civicHedge', 2.947, 0, -4.583, -12, 1.302);
    s.put('woodRidgeOak', 4.227, 0, -6.214, 37, 0.94);
    s.box(0, 1.741, -6.821, 3.42, 3.478, 0.047, dark);
    for (const d of sides) s.put('groveClover', 2.751 * d, 0, -3.433, 62 * d, 1.18);
    prop(s, 'mold', 0, 0.141, -5.456, 0, 1.378);
    for (const side of sides) s.box(side * 4.111, 2.663, 0, 0.81, 5.41, 0.274, dark);
    kiteSwing(s, 0, 0, -1.919, rock);
    s.fx('glow', 0.66, 1.099, -5.036, 0.563, 0.452);
    s.fx('dust', -0.621, 1.107, -3.563, 0.583, 0.437, 0.173, 0.237, 0.056);
    for (const h of [0.11, 4.501]) s.box(0, h, 0, 8.865, 0.32, 0.247, dark);
    if (close) {
      s.aim(0, 1.393 - 0.803 * m, -1.819, 4.847 - 2.848 * m, -9 + 9 * m, 7 - 10 * m, 34);
    } else {
      venn(s, 1.643, 0, 2.371, -146, { leftContact: [2.161, 1.269, 2.413], look: -6 + 22 * m });
      prop(s, 'projector', 2.677, 0, 2.049);
      for (const d of sides) prop(s, 'reel', 2.677 + d * 0.484, 1.932, 2.394, 0, 1.204, 0, 627 * cue(u, 0, 0.451));
      s.fx('dust', 1.359, 1.977, 1.027, 0.293, 0.429, 0.084, 0.461, -0.232);
      s.fx('glow', 2.667, 1.279, 1.281, 0.283, 0.743);
      s.aim(0.685, 1.956, 0.492, 8.423 - 0.781 * m, 7 - 17 * m, 8);
    }
    return;
  }
  outside(s);
  if (s.art === 'hot-beds') {
    for (const d of sides) {
      s.put(site('splitPattern'), d * 4.327, 0, -0.352, 0, 0.79);
      prop(s, 'mold', d * 4.327, 1.643 + 0.286 * m, -0.171, 0, 2.014, 90, -90 * d);
      prop(s, 'hook', d * (2.737 + 0.184 * m), 3.089 + 0.284 * m, 0);
      s.fx('fire', d * 4.317, 1.035, 0.034, 1.339, 0.762, 0, 0.629, 0, 3 + d);
      sparks(s, d * 3.084, 1.234, 0.149, 1.269);
    }
    s.aim(0, 1.797, 0, 14.813 - 2.1 * m, -15 + 12 * m, 32 + 9 * m, 46);
  } else if (s.art === 'inside-names') {
    bearing(s, 0, 1.531, 0, 0, 1.34, 14 * m);
    venn(s, 0.093, 0, -0.713, -12 + 35 * m, { pitch: 8 + 22 * m, tilt: 6 });
    s.aim(-0.254 + 0.688 * m, 1.542, 0, 5.192 - m * 1.919, 7 - 15 * m, 3);
  } else if (s.art === 'twelve-more') {
    plate(s);
    bearing(s, -0.522, -1.118, 0, 0, 1.64);
    tack(s, -0.533, 0.672, 0.012, 26, 1, cue(u, 0.215, 0.367) * (1 - cue(u, 0.542, 0.75)));
    venn(s, 0.927, 0, -1.11, -39, { pitch: 3 + 28 * m, look: -22 * m });
    s.aim(-0.353 + 0.627 * m, 1.089 + 0.143 * m, 0, 3.282 + m * 0.719, 14 - 11 * m, 3);
  }
}
function channel(s: StoryStage, wave = 0) {
  s.water(0, 0.08, 0, 46, 36, 0, wave);
}
function salvage(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  switch (s.art) {
    case 'contractor-yard':
    case 'acid-channel':
    case 'mold-on-chain': {
      if (s.art === 'acid-channel' && u < 0.29) {
        s.establish(77 - 38 * u, 37 - 21 * u, 33);
        return;
      }
      channel(s);
      for (const d of sides) {
        s.put('acidSluiceGate', 0, 0, d * 13.2, d === 1 ? 180 : 0, 2.14);
        s.put('acidIslet', d * 3.722, 0.11, 6.63 * d, 13 * d, 1.15);
        s.fx('mist', d * 2, 0.22, d * 4.445, 2.84, 0.5, 0.28, 0.14, -0.76);
      }
      for (const side of sides) {
        s.box(side * 11, 0.606, 0, 12, 1.213, 29, iron);
        s.box(side * 5.15, 1.238, 0, 0.18, 0.065, 29, brass);
      }
      road(s, 0, 1.23, 0, 6, 0.791, 90);
      for (const side of sides) {
        s.put('bridgePierColumn', side * 3.224, 0, 0, 0, 0.38);
        s.put('scrapPileLarge', -12.32, 1.213, side * 6.11, 73 * side, 1.71);
      }
      s.put(localModelId('ironbloom', true, 'booth'), 8, 1.213, -4, 0, 0.907);
      s.put(localModelId('ironbloom', true, 'crane'), -10, 1.213, -7);
      const moving = s.art === 'mold-on-chain',
        x = moving ? -4.62 + 9.137 * u : -6.45;
      s.put('unit:rustborn:towrig', x, 1.235, 0, 90, 1.17);
      if (moving) {
        prop(s, 'mold', x - 1, 1.992, 0, 0, 1.359);
        for (const d of sides) s.box(x - 1 + d * 0.877, 2.537, 0.39, 0.085, 1.718, 0.074, dark, 0, 0, 0, -d * 19);
        s.aim(x - 0.452, 2.231, 0, 6.217, -38 + 33 * m, 15);
      } else {
        prop(s, 'mold', -9.35, 1.213, 3, 0, 3.3);
        for (let i = 0; i < 4; i++)
          s.put('unit:rustborn:engineer', -11 + i * 1.103, 1.226, 3.271 + 0.137 * Math.cos(i * 5 + t), 11 * i, 1.33);
        if (s.art === 'acid-channel') s.aim(0, 0.359, 0, 22.56 + 4.29 * m, -31 + 25 * m, 44);
        else s.aim(-9.37, 2.862, 2.726, 8.67 - 1.25 * m, -24 + 13 * m, 3);
      }
      return;
    }
    case 'tack-pay':
    case 'door-dues': {
      const pay = s.art === 'tack-pay';
      office(s);
      book(s);
      const x = pay ? 0.222 - 0.478 * cue(u, 0.17, 0.63) : -0.244;
      paySlip(s, x, 1.213, 0.089, 4);
      for (let i = 0; i < 6; i++) s.box(0.492, 1.199 + 0.028 * i, 0.211, 0.089, 0.025, 0.109, brass, 0, 15 * i);
      if (pay) {
        tack(s, x - 0.461, 1.183, 0, 78, 0.863);
        s.aim(-0.083 - 0.341 * m, 1.318, 0.062, 2.337 - 0.711 * m, -8 + 28 * m, 21 + 11 * m);
      } else {
        prop(s, 'badge', -0.234, 1.245, 0.077, 0, 0.623, -90);
        prop(s, 'stamp', 0.223, 1.189, 0);
        prop(s, 'fitter', -0.657 + 0.132 * m, 1.303, 0, 83, 0.778);
        s.aim(-0.103, 1.227, 0.075, 1.431 - 0.372 * m, -11 + 9 * m, 32 + 29 * m);
      }
    }
  }
}

function call(s: StoryStage, hang: boolean) {
  const m = hang ? cue(s.u, 0.392, 0.832) : 0;
  timeRack(s, 0, -2.77);
  prop(s, 'desk', 0, 0, 0.893);
  for (let i = 0; i < 6; i++)
    s.box(-2.5 + i, 2.672, -2.498, 0.413, 2.047, 0.047, i < s.u * 6 && hang ? dark : mint, 0.22);
  venn(s, 0, 0, -0.237, 0, { pitch: 5 + 19 * m, tilt: -9 * (1 - m) }, false, m);
  prop(
    s,
    'phone',
    0.425,
    1.381 + 0.348 * Math.cos(86 * m * rad) - 0.351 * Math.sin(86 * m * rad),
    0.124 + 0.109 * Math.sin(m * Math.PI),
    176,
    0.943,
    0,
    89 * m
  );
  if (hang) s.aim(0.131, 1.638, 0, 3.442 + 0.637 * m, 29 - 14 * m, 9);
  else s.aim(0.067, 1.799, 0.104, 1.63 - 0.319 * cue(s.u), -17 + 16 * cue(s.u), 2, 32);
}
function station(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.758);
  if (s.art === 'roof-venn') {
    call(s, false);
    return;
  }
  s.put('rail_waystation', -10, 0, -10.28, 90, 1.4);
  s.put('railContactFrame', 8.16, 0, -4.923, 90, 1.479);
  s.box(0, 0.067, -1.549, 31, 0.132, 0.33, brass, 0.137);
  for (const d of sides) s.box(0, 0.077, -3.81 + 0.68 * d, 31, 0.147, 0.081, steel);
  const nose = -18 + ((t * 6.93) % 31.6);
  for (let i = 0; i < 5; i++)
    s.put(i === 0 ? 'maglev_train' : 'maglev_car', -18 + ((nose + 49.6 - i * 6.32) % 31.6), 0, -4.739, 90, 1.69);
  s.fx('trail', nose + 2.187, 0.271, -3.501, 0.071, 0.774, -3.3, 0, 0);
  const rail = s.art === 'rail-watch',
    gap = rail ? 1.269 * cue(u, 0.118, 0.476) : 1.21;
  for (const d of sides) prop(s, 'rail', d * (2.082 + gap), 0, 0.98);
  if (rail) {
    for (const d of sides) prop(s, 'fitter', d * (0.139 + gap), 1.293, 1.176, -d * 146, 0.917, 13);
    const pass = cue(u, 0.451, 0.937);
    pell(s, 0, 0, -0.917 + 3.145 * pass, -8, {
      bank: 13 * Math.sin(pass * Math.PI),
      fan: 0.2,
      walk: 3 * pass,
      scale: 0.704,
    });
    s.aim(0, 1.114, 0.581 + 1.62 * pass, 5.612 - 2.035 * m, -12 + 14 * m, 12);
  } else if (s.art === '04' || s.art === 'impossible-load') {
    const close = s.art === 'impossible-load',
      exchange = close ? 1 : cue(u, 0.12, 0.612);
    s.box(0, 0.142, 0, 2.98, 0.284, 0.713, iron);
    s.box(0, 0.291, 0, 2.79, 0.019, 0.674, steel);
    pell(s, -0.934, 0.305, 0.103, 42, { scale: 0.822, bank: -7, nod: 19 + 8 * m });
    tack(s, 0.831, 0.301, 0, -76);
    for (const side of sides) paySlip(s, side * (0.421 - 0.217 * exchange), 0.308, 0.135, -side * 12, 0.87);
    if (close) {
      prop(s, 'clerk', -0.394, 0.442, 0.199, 95, 0.758, 17);
      prop(s, 'die', 0.235, 0.317, 0.106, 0, 0.43);
      s.aim(0, 0.33, 0.173, 1.154 - 0.176 * m, 166 + 17 * m, 57 + 16 * m);
    } else s.aim(-0.071, 0.911, 0, 4.218 - 1.034 * m, 17 - 21 * m, 42 - 16 * m);
  } else {
    // The welder's own unlit tool lies on the safety stripes. Tack and
    // Forty-Seven pause on opposite sides of the order they will refuse.
    const order = s.art === 'weld-order';
    s.put(site('heatStripe'), -0.871, 0, -0.255, 90, 0.697);
    s.put('coiledHose', -1.419, 0, -0.073, 18, 0.727);
    s.put('unit:ironbloom:engineer:toolR', -0.99, 0.221, 0.129, 66, 1.595, 0, 3);
    if (order) {
      s.night(0.194);
      const pause = cue(u, 0.105, 0.628);
      tack(s, -0.579, 0, -1.119 + 0.502 * pause, 15 - 29 * m, 1.24, 0, false, Math.sin(pause * Math.PI));
      marshal(s, 0.728, 0, 0.654, 196, { pitch: 31, look: 14 * m });
      s.put('campaign_lamp_service_lit', -1.728, 0, 0.761, -24, 0.723);
      s.fx('glow', -1.698, 1.164, 0.766, 0.454, 0.71);
      s.aim(-0.756 + 0.271 * m, 0.242 + 0.093 * m, -0.117, 2.522 - 0.333 * m, -4 + 19 * m, 15 - 7 * m, 35);
    } else if (s.art === 'through') {
      const walk = cue(u, 0.3, 1);
      marshal(s, 0, 0, 2.478 - 3.091 * walk, 185 - 69 * Math.sin(walk * Math.PI), {
        stride: Math.sin(walk * Math.PI),
        look: 27 - 25 * m,
      });
      for (let i = 0; i < 3; i++)
        prop(s, ['shopHand', 'shopHand', 'fitterHand'][i], -3.773 + i * 1.199, 0, -1.05, 8 * i, 1.019);
      s.aim(0, 1.44, 1.038, 7.192 - 1.389 * m, 19 - 16 * m, 16);
    }
  }
}

function approaches(s: StoryStage, streets: boolean) {
  const { u } = s,
    m = cue(u);
  s.night(streets ? 0.612 : 0.349);
  if (!streets) {
    channel(s);
    for (let i = -2; i <= 2; i++) {
      const x = i * 6 + 2.7;
      s.fx('steam', x, 0.16, 4.94, 1.4, 0.67, 0.7, 0.96, 0, i + 6);
      s.fx('fire', x, 0.12, 4.95, 0.91, 0.64, 0, 0.61, 0, i + 17);
    }
  }
  for (let j = -1; j <= 1; j++) {
    const x = j * 8,
      stop = cue(u, 0.121 + 0.073 * j, 0.619 + 0.071 * j);
    s.put(localModelId('ironbloom', true, streets ? 'press' : 'kiln'), x, 0, -10, 0, 0.624);
    road(s, x, 0.872, 0, 7, 1.02);
    s.put('securityBarrierArm', x + 5.03 * (1 - stop), 0.871, -2, 0, 1.919);
    s.fx('glow', x + 5.03 * (1 - stop) + 1.823, 3.174, -2, 0.43, 0.65 + 0.12 * Math.sin(s.t * 7), 0, 0, 0, j + 1);
    if (streets)
      for (let i = 0; i < 5; i++) {
        const z = i * 1.587 + 3.41 - 3.489 * m;
        s.put('unit:ironbloom:engineer', x - 3.246, 0, z, 180, 0.795);
        s.fx('glow', x - 3.237, 0.553, z, 0.283, 0.758);
      }
    else s.put('unit:ironbloom:empwalker', x, 0.87, -3.371, 0, 0.897);
  }
  if (streets) s.aim(0, 1.433, -2.616, 25.936 - 3.492 * m, 21 - 18 * m, 36 - 9 * m);
  else s.aim(0, 1.879, -1.105, 20.067 + 3.646 * m, 4 - 11 * m, 14 + 9 * m);
}

function mill(s: StoryStage) {
  const m = cue(s.u);
  switch (s.art) {
    case 'wall-crew':
      approaches(s, false);
      return;
    case 'rollers':
      s.put(localModelId('ironbloom', false, 'rollingStand'), 0, 0, -6, 0, 1.183);
      prop(s, 'mold', 0, 2.116, 2.298 - 4.361 * m, 0, 1.461, 0, 180);
      s.box(0, 0.18, 2.291 - 4.361 * m, 5.564, 0.348, 1.261, iron);
      for (const d of sides) {
        prop(s, 'door', d * (2.621 + 1.878 * m), 0, 5.629);
        s.fx('steam', d * 2.631, 0.79, -2.315, 1.152, 0.687, 0.1, 1.23, 0.3, 1 + d);
      }
      s.aim(0, 2.317, -0.62, 15.113 - m * 5.533, -2 + 6 * m, 11 - 6 * m);
      return;
    case 'entry-dues': {
      const push = cue(s.u, 0, 0.549);
      timeRack(s, 0, -1);
      s.put(site('readers'), 0.893, 0, -0.844, 0, 0.569);
      s.box(0, 1.031, 0.03, 0.541, 0.119, 0.098, dark);
      s.box(0, 1.031, 0.083, 0.476, 0.053, 0.029, push > 0.87 ? mint : flame, 1);
      paySlip(s, 0, 1.024, 0.481 - 0.362 * push);
      prop(s, 'glove', 0.089, 1.124, 0.664 - 0.363 * push, 180);
      s.fx('glow', 0, 1.031, 0.112, 0.15, 0.321 + 0.43 * push);
      s.aim(0.095, 1.084, 0.196, 1.499 + 0.328 * m, 24 - 14 * m, 16);
      return;
    }
    case 'lost-vote':
      benches(s, 1, true);
      venn(s, 0, 0.404, -3.029, 0, { right: 42 * m, tilt: -7 * m });
      for (const d of sides)
        for (let i = 0; i < 27; i++) {
          const on = i < Math.min(26 + (d > 0 ? 1 : 0), s.u * 59);
          s.box(
            d * (2.057 + 0.579 * (i % 3)),
            1.119 + 0.4 * Math.floor(i / 3),
            -5.555,
            0.464,
            0.281,
            0.081,
            on ? flame : dark,
            on ? 0.85 : 0
          );
        }
      s.aim(0, 2.483, -3.624, 12.261 - 2.707 * m, -11 + 13 * m, 13 - 8 * m);
      return;
    case 'stolen-mark':
      office(s);
      book(s);
      proxy(s, 0.375, 1.188, 0.222, 0.871);
      for (const side of sides)
        prop(s, 'glove', side * (0.906 - 0.219 * cue(s.u, 0, 0.361)), 1.297, 0.312, 180 + 12 * side);
      s.aim(0.074 + 0.364 * m, 1.178, 0.189, 1.927 - 1.187 * m, 28 - 21 * m, 44 + 29 * m);
      return;
    case 'tutored':
      timeRack(s, 0, -2.89);
      marshal(s, -0.624, 0, 0, 28, { pitch: 18, look: 17 + 14 * m, scale: 0.843 });
      venn(s, 0.937, 0.431, 0.163, -54, {
        pitch: 4,
        tilt: 2 + 10 * m,
        leftContact: [0.204 - 0.123 * m, 2.26 - 0.22 * m, -0.309],
      });
      s.box(0.967, 0.215, 0.162, 1.021, 0.431, 0.92, iron);
      s.aim(0.144 + 0.356 * m, 2.069, 0.047, 3.153 - 1.321 * m, 3 + 18 * m, 8, 35);
  }
}

function block(s: StoryStage, height: number) {
  plate(s);
  prop(s, 'block', 0, height, 0);
  for (const d of sides) s.box(1.031 * d, height + 4.39, 0, 0.071, 6.052, 0.082, iron);
  prop(s, 'hook', 0, height + 1.983, -0.46);
}
function nursery(s: StoryStage, evac: boolean) {
  const { u, t } = s;
  s.night(0.594);
  const y = (evac ? 1.87 : 2.03) - 0.153 * cue(u, 0.31, 0.817);
  s.box(0, y + 0.477, -2.1, 15, 0.95, 8.103, iron);
  s.box(0, 0.039, 0, 14, 0.074, 12, [0.069, 0.187, 0.159]);
  for (let i = -4; i <= 4; i++) {
    s.put('basaltPillows', i * 1.51, -0.052, -4.433, 23 * i, 1.711);
    s.put('frontierRootBurrow', i * 1.623, -0.239, -3.32, 9 * i, 0.347);
    s.box(i * 1.56, 0.121, -1.253, 0.111, 0.127, 6.459, mint, 0.43, 9 * i);
    if (!s.reduced)
      s.fx(
        'dust',
        0.482 * i,
        y - 0.062,
        0.8 * Math.cos(2 * i),
        0.47,
        0.42 + 0.427 * cue(u, 0.19, 0.69),
        0,
        -1.253,
        0,
        i + 7
      );
  }
  for (let i = 0; i < 6; i++) {
    s.put(
      'ccFilm_egg',
      0.64 * (i % 3) - 0.653,
      0.467,
      -1.248 - Math.floor(i / 3) * 0.752,
      40 * i,
      0.632,
      0,
      9 * Math.sin(t * 6 + i)
    );
    if (evac) {
      const f = cue(u, i * 0.047, 0.768 + i * 0.037);
      s.put(
        'ccFilm_brood',
        ((i % 3) - 1) * 0.856 + f * 1.341,
        0.088 + 0.041 * Math.abs(Math.sin(14 * t)),
        0.15 - Math.floor(i / 3) * 0.981 + f * 4.13,
        14 + 9 * Math.sin(t * 4 + i),
        0.635,
        0,
        7 * Math.sin(i + 14 * t)
      );
    }
  }
  if (evac) s.aim(0.461 + 0.691 * u, 0.551, 3.746 * u, 3.368, -31 + 24 * u, 4);
  else s.aim(-0.33 + 0.568 * u, 1.037, -1.449, 3.937, 19 - 15 * u, 4);
}
function quarry(s: StoryStage) {
  const { u } = s,
    m = cue(u);
  switch (s.art) {
    case 'block-down': {
      outside(s);
      const lower = cue(u, 0.24, 0.925);
      block(s, 2.614 - 2.441 * lower);
      s.box(2.427, 0.601, 1.344, 1.421, 1.201, 1.107, steel);
      tack(s, 2.669, 1.201, 1.401, -68, 1.174);
      s.box(2.1, 1.441, 1.462, 0.059, 0.57, 0.076, brass, 0, 0, 0, -36 + 69 * lower);
      s.aim(0.8, 1.868, 0.201, 7.519 - 1.644 * m, -27 + 16 * m, 3);
      return;
    }
    case 'ceiling':
      nursery(s, false);
      return;
    case 'clear-rock':
      nursery(s, true);
      return;
    case 'whistle': {
      const f = cue(u, 0.298, 0.844);
      timeRack(s, 0, -2.677);
      prop(s, 'hook', -0.372, 2.11 - 1.136 * f, 0);
      prop(s, 'wheel', -0.926, 2.239, -0.151, 0, 0.568, 0, 156 * f);
      s.box(0.427, 1.456, 0, 0.161, 1.143, 0.158, brass);
      s.box(0.427, 1.977, 0, 0.229, 0.116, 0.21, iron);
      vapor(s, 0.473, 2.015, 0, 1.103);
      s.aim(-0.081, 1.993 - 0.535 * f, 0, 2.815, 18 + 9 * m, 10);
      return;
    }
    case 'cut-root':
    case 'root-part': {
      const sever = s.art === 'root-part',
        release = sever ? cue(u, 0.224, 0.681) : 0;
      channel(s, sever ? 0.72 + u * 0.28 : 0.17 + u * 0.21);
      for (const d of sides) s.put('campaign_quarry_loader', 7.11 * d, 0, -4.862, -27 * d, 1.046);
      block(s, 2.514 - 2.343 * cue(release, 0.247, 1));
      for (const side of sides) {
        s.put('damSegment', side * 5.12, 0, -1.963, 0, 1.379);
        prop(
          s,
          'root',
          side * (0.006 + release * 0.947),
          0.827 + 0.352 * release,
          1.794,
          side < 0 ? 180 : 0,
          1,
          0,
          -7 * release
        );
        for (let i = 0; i < 4; i++) {
          const x = side * (1.938 + i * 0.241);
          s.fx('spray', x, 3.162, -1.049, 0.989, 0.872, 0, -3.05, 0.76, 11 + i + 7 * side);
          s.fx('spray', x, 0.151, -0.422, 0.829, 0.611, 0, 0.54, 0.27, 32 + i);
        }
        s.fx('mist', 2.348 * side, 0.352, -0.417, 1.336, 0.64, 0, 0.184, 0.325);
        s.fx('ripple', 2.348 * side, 0.116, -0.417, 1.21, 0.88);
        s.put('unit:ironbloom:engineer', side * (1.713 - m * 0.847), 0.164, 2.533, -side * 107, 0.945);
      }
      if (sever && u < 0.563) {
        sparks(s, 0, 1.075, 2.1, 1.581);
        for (const side of sides)
          s.fx('arc', side * 0.864, 0.583, 2.159, 0.069, 0.833, -side * 0.828, 0.474, -0.117, side + 4);
      }
      s.aim(0, 1.366 - release * 0.559, 1.617, sever ? 4.759 + 2.211 * m : 9.576 - 2.59 * m, -29 + 17 * m, 16);
      return;
    }
    case 'wave-scale': {
      outside(s);
      block(s, 1.763);
      const climb = cue(u, 0.158, 0.438);
      tack(
        s,
        0,
        2.51 + 0.554 * climb,
        1.63 - 0.526 * climb,
        0,
        1.231,
        cue(u, 0.437, 0.553) * (1 - cue(u, 0.91, 1)),
        false,
        Math.sin(climb * Math.PI)
      );
      s.aim(0, 2.92 + 0.516 * climb, 1.259, 3.781 - 1.849 * m, -18 + 23 * m, -9, 38);
      return;
    }
    case 'scale-figures': {
      office(s);
      for (let i = -1; i <= 1; i++) {
        s.box(0.617 * i, 1.274, -0.481, 0.583, 0.547, 0.318, dark);
        s.box(0.617 * i, 1.279, -0.315, 0.477, 0.424, 0.021, green, 0.291);
        s.put('ccFilm_egg', 0.617 * i, 1.271, -0.292, 0, 0.209);
      }
      const count = (u * 2) % 1;
      for (let i = 0; i < 40; i++) {
        const x = ((i % 20) - 9.5) * 0.062;
        s.box(x, 1.031, 0.089 + 0.201 * Math.floor(i / 20) + (i < 40 * u ? 0.052 : 0), 0.052, 0.058, 0.063, brass);
      }
      weldTool(s, 0.587 - count * 1.174, 1.223, 0.627, 180, 1.221, 1);
      s.aim(0, 1.176, 0.033, 1.943, -15 + 27 * m, 29 + 18 * m);
      return;
    }
    case 'toolbag': {
      office(s);
      bearing(s, 0.724, 1.627, -0.43, -23, 0.55);
      tack(s, -0.38, 1, -0.026, 40);
      s.put('canvasPanniers', 0.398, 1.046, 0.322, 0, 0.344);
      for (let i = 0; i < 2; i++) prop(s, 'key', 0.264 + i * 0.128, 1.298, 0.299, 0, 0.55, -88);
      prop(s, 'mallet', 0.022 + 0.381 * m, 1.265 + 0.207 * Math.sin(m * Math.PI), 0.519, 0, 0.856, -82 * m);
      s.aim(0.116, 1.338, 0.126, 2.344, -23 + 27 * m, 44 + 11 * m);
    }
  }
}

function recall(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  switch (s.art) {
    case 'pentad-order':
      s.night(0.628);
      call(s, true);
      return;
    case 'closed-streets':
      approaches(s, true);
      return;
    case 'stamping': {
      plate(s);
      marshal(s, 0, 0.172, 0, 0, { pitch: 34 });
      for (let i = -13; i <= 13; i++) s.box(0.112 * i, 0.171, 0, 0.034, 0.015, 2.799, dark);
      const beat = Math.max(0, Math.sin(t * 8.6));
      for (const d of sides) s.fx('dust', d * 0.354, 0.196, 0.342, 0.273, 0.991 * beat, d * 0.052, 0.211, 0, 2 + d);
      s.aim(0.193 - 0.275 * m, 0.324, 0.333, 1.95 + 0.209 * m, 5 - 11 * m, 67 - 21 * m);
      return;
    }
    case '05': {
      const lift = cue(u, 0.234, 0.548);
      outside(s);
      for (let i = -3; i <= 3; i++) {
        const rise = cue(u, 0.538 + i * 0.029, 0.887 + i * 0.029);
        home(s, 'press', i * 3.129, -3.857, 0.261);
        s.put(site('raisedHand'), i * 3.129, -1.207 + rise * 1.186, -2.581, 0, 0.487);
      }
      marshal(s, 0, 0, 0, -22, { right: 15 + 156 * lift, left: 9, pitch: 12 - 23 * lift, look: 13 * m });
      s.aim(0.168, 1.965 + 0.255 * lift, 0, 4.963 + 1.636 * m, 26 - 41 * m, -11);
      return;
    }
    case 'fleeing': {
      outside(s, true);
      for (const d of sides) prop(s, 'door', 1.731 * d, 0, -10.9);
      for (let i = -2; i <= 2; i++) plate(s, 0, i * 3.834);
      const z = 3.317 - 9.728 * u;
      venn(s, 0, 0.167, z, 172, { stride: 1, look: 32 * Math.sin(u * 4) }, true);
      s.aim(0, 1.518 + m, z, 4.819 + 5.13 * m, -31 + 26 * m, -3);
    }
  }
}
function gate(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  outside(s);
  home(s, 'threshold', 0, -4.311, 1.22);
  if (s.art === 'chalk-road') {
    for (let i = -3; i <= 3; i++) s.put(site('chalkMile'), 2.736 * i, 0, 0.012, 90, 0.567);
    marshal(s, -0.881, 0, 1.119, 171, { pitch: 13 + 22 * m, look: -6 });
    chalk(s, 0.351, 0.618);
    s.aim(-0.176 + 0.562 * m, 0.477, 0.711, 5.821 - 3.067 * m, -22 + 18 * m, 43 + 23 * m);
    return;
  }
  if (s.art === '06') {
    const fall = cue(u, 0.098, 0.378),
      brace = cue(u, 0.19, 0.36);
    const h = 5.77 - 2.511 * fall + 0.019 * (1 + Math.sin(t * 7)) * Math.exp(-5 * Math.max(0, u - 0.37)) * fall;
    for (const d of sides) prop(s, 'door', 1.722 * d, h, 0, 0, 1);
    marshal(s, 0, 0, -0.481, -1, {
      ceiling: h,
      left: 14 + 118 * brace,
      right: 7 + 125 * brace,
      pitch: -23 + 37 * m,
      tilt: 0.926 * Math.sin(t * 3.277) * fall,
    });
    if (u < 0.371) {
      sparks(s, -2.903, h, 0.311);
      sparks(s, 2.903, h, 0.312);
    }
    s.aim(0, 2.731 - 0.896 * fall, 0.181, 10.214 - 4.099 * m, 27 - 47 * m, -5);
    return;
  }
  for (const side of sides) prop(s, 'door', side * 2.069, 0, -1.882, 0, 1.201);
  s.box(0, 4.842, -0.877, 10.731, 0.497, 0.564, red);
  for (let i = -4; i <= 4; i++) s.box(i * 1.037, 4.845, -0.578, 0.097, 0.431, 0.053, brass);
  if (s.art === 'cab-vigil') {
    const cab = 1.21;
    s.put(site('instructorCab'), 1.36 * cab, 0, -3.263, 0, cab);
    venn(s, 0, 6.567 * cab, -0.727, 7, { pitch: 14 + 12 * m, left: 76 + 11 * m, tilt: -6 * m });
    s.aim(0, 8.922, -0.511, 9.031 - 5.113 * m, -23 + 18 * m, -17 + 14 * m);
  } else if (s.art === 'lock-rod') {
    for (let i = 0; i < 4; i++) s.put('pipelineStraight', 3.419, 0, 0.73 + 3.03 * i, 90, 1.01);
    s.put('unit:ironbloom:engineer', 2.216, 0, 1.566 + 2.243 * (1 - m), 159, 1.047);
    s.put('pipelineJunctionValve', 3.421, 0, -1.172, 0, 0.93);
    vapor(s, 3.422, 0.676, 1.132, 1.41);
    s.aim(2.48 + 0.744 * m, 4.318 - 2.198 * m, -0.727 + 1.142 * m, 8.555, -27 + 21 * m, 5 + 13 * m);
  }
}
function striker(s: StoryStage, x: number, y: number, z: number, yaw: number, r: number, carrying = true) {
  // The relay carrier trades its ordinary load for the Core.
  const step = s.time * 12;
  const chassis = actor(s, x, y, z, yaw, r),
    unit = 'unit:ironbloom:droid:';
  const spring = 0.026 * Math.abs(Math.sin(step));
  chassis(unit + 'body', 0, spring);
  chassis(unit + 'mast', 0, 0.43 + spring, -0.38, 0, 7 * Math.sin(step));
  for (const side of sides)
    for (const end of sides) {
      const stride = side * end,
        front = end > 0;
      const sweep = 13 * Math.sin(step) * stride;
      const rise = 0.087 * Math.max(0, Math.cos(step) * stride);
      chassis(
        unit + (front ? 'leg' : 'legRear') + (side > 0 ? 'R' : 'L'),
        side * 0.191,
        0.434 + rise,
        front ? 0.23 : -0.245,
        0,
        sweep
      );
    }
  if (carrying) s.put('singularity_core', x, y + (0.614 + spring) * r, z, yaw, 0.418 * r);
}
function pier(s: StoryStage) {
  const { u } = s,
    m = cue(u);
  channel(s);
  s.put('harborBeaconLighthouse', -12.76, 0, -6.25, 25, 1.38);
  road(s, 0, 1.081, -3.418, 5, 1.365);
  for (const side of sides) {
    s.put('floatingChannelBuoy', side * 6.332, 0.087, 3.315 * side, 0, 0.91, 0, 2.4 * Math.sin(s.time * 1.5));
    s.fx('ripple', side * 6.332, 0.136, 3.315 * side, 1.2, 0.432);
  }
  s.put(s.art === 'gold-pier' ? 'campaign_plate_handover' : 'campaign_plate_idle', 0, 1.08, 0, 0, 1.02);
  if (s.art === 'gold-pier') {
    const h = 0.031 + 4.793 * Math.sin(m * Math.PI);
    s.fx('beam', 0, 1.157, 0, 0.097, 1.47, 0, h, 0);
    s.fx('flash', 0, 1.464, 0, 1.731, Math.sin(m * Math.PI));
    s.put('singularity_core', 0, 1.251, 0, s.time * 31, 0.612);
    s.aim(0, 1.568, 0, 17.32 - 5.273 * m, -51 + 12 * m, 22);
  } else {
    const carry = cue(u, 0.079, 0.451),
      run = cue(u, 0.435, 1);
    striker(s, 0, 1.197 - 0.111 * run, -1.021 + 0.998 * carry + 2.86 * run, 49 - 49 * carry, 1.466, false);
    s.put('singularity_core', 0, 1.251 + 0.833 * carry - 0.099 * run, 2.86 * run, s.time * 31, 0.612);
    s.aim(0, 1.926, 0.089 + run * 2.46, 5.127 - m * 1.189, -31 + 14 * m, 19 - 12 * m);
  }
}
function crossing(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.349);
  switch (s.art) {
    case 'both-sides':
      outside(s);
      for (let i = -2; i <= 2; i++)
        for (let j = 0; j < 3; j++) s.put('unit:aurelia:tank', 3 * i, 0, 1.03 + 6.882 * u - 4.371 * j, 0, 1.036);
      for (const d of sides) prop(s, 'door', d * 5.516, 0, 9.061, 0, 1.356);
      s.aim(0, 1.041, 0.53 + 4.28 * m, 17.047 - 4.339 * m, -12 + 17 * m, 29 - 13 * m);
      return;
    case 'hinge-crew':
      timeRack(s, 0, -1.476);
      marshal(s, 0, 0, -0.633, 0, { left: 27, right: 27, pitch: 16 });
      for (let i = -1; i <= 1; i++) s.put(site('catchPin'), 1.83 * i, 1.029, 0.146, 0, 0.701);
      for (const d of sides)
        for (let i = 0; i < 4; i++) {
          const push = cue(u, i * 0.095, i * 0.095 + 0.474);
          prop(
            s,
            ['fitter', 'glove', 'clerk', 'fitter'][i],
            d * (0.237 + i * 0.436),
            2.049 - 0.196 * push,
            0.758 - 0.389 * push,
            180 + d * (19 + 6 * i),
            0.964,
            6
          );
        }
      s.aim(0.119 - 0.233 * m, 1.973, 0.336, 3.839 + 0.79 * m, 8 - 14 * m, 37 - 9 * m);
      return;
    case 'gold-pier':
    case 'striker-bell':
      pier(s);
      return;
    case 'bridge-fall':
    case 'crossing': {
      const army = s.art === 'crossing',
        fall = army ? 1 : cue(u, 0.235, 0.721);
      channel(s);
      for (const d of sides) {
        road(s, 0, 2.775, d * 9.003, 3, 1.667);
        for (const side of sides) s.put('viaductPier', side * 3.45, 0, d * 5.15, 0, 0.703);
        prop(s, 'door', 1.733 * d, 2.525, -3.501, 0, 1, 90 * fall);
        if (!army) s.fx('dust', 0, 2.768, 3.504 * d, 1.69, Math.sin(Math.PI * fall) * 0.812, 0, 0.471, 0, d + 1);
      }
      if (army) {
        for (let i = 0; i < 6; i++)
          s.put('unit:ironbloom:' + (i % 2 ? 'tank' : 'harvester'), 0, 2.776, 13.11 - i * 4.3 - 7.719 * u, 180, 1.37);
        s.aim(0, 2.486, -1.108 + 1.839 * m, 12.13, 76 - 15 * m, 8);
      } else {
        const run = cue(u, 0.694, 1);
        striker(s, 0, 2.772, 4.539 - 5.126 * run, 180, 1.112);
        s.aim(0, 4.182 - 1.641 * fall, 0, 15.832 - 2.74 * m, 69 - 27 * m, 17);
      }
      return;
    }
    case 'tack-names':
      outside(s);
      bearing(s, 0, 1.795, 0, 0, 1.711, 7 * m);
      tack(s, -0.729 + 0.888 * m, 0.334, 0, 12, 1.373, 0.085 + 0.083 * Math.cos(t * 4), false, 0.671);
      for (let i = -1; i <= 1; i++) s.put(site('weighLine'), i * 4.713, 0, -2.041 + 2.828 * m, 90, 0.971);
      s.aim(0, 1.316 - 0.642 * m, 0, 5.177 - 2.612 * m, -9 + 16 * m, 4);
  }
}

function landing(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  s.night(0.46);
  home(s, 'freight', 0, -11.429, 1.002);
  s.put('zFilm_car', 0, 0, -3.199);
  switch (s.art) {
    case 'z-sunday-best':
      for (let i = -1; i <= 1; i++) {
        prop(s, 'cutter', 1.256 * i, 0, -Math.abs(i), 6 * i + 4 * m);
        prop(s, 'die', 1.256 * i - 0.412, 0.37, -Math.abs(i) + 0.061);
      }
      s.aim(0.184 - 0.414 * m, 1.269 - 0.318 * m, 0.243, 1.813 + 1.04 * m, -21 + 33 * m, 10, 34);
      return;
    case 'z-travel-shop':
      prop(s, 'forge');
      prop(s, 'canopy', 0, 2.371, -0.206);
      s.put('unit:ironbloom:engineer', -1.978 + 0.262 * m, 0, 0.347, 99, 1.289);
      prop(s, 'cutter', 1.93, 0, 0.243, -84);
      sparks(s, -0.552, 1.159, 0.201, 0.554);
      s.aim(0, 1.136, 0, 6.331 - 2.347 * m, -39 + 29 * m, 21 - 13 * m);
      return;
    case 'z-counteroffer':
      prop(s, 'desk');
      prop(s, 'die', -0.36, 1, 0);
      prop(s, 'fitterHand', 0.517, 0, -1.143, -7 + 9 * m, 1.236, 3 * m);
      prop(s, 'fitter', 0.094, 1.287 + 0.124 * m, -0.114, -8, 1.053, -8, 165, [0.213, 1.299, -1.009]);
      s.fx('glow', -0.478, 1.161, 0.181, 0.079, 0.287);
      s.aim(0.079 + 0.103 * m, 1.422 + 0.245 * m, -0.403, 2.523 - 0.467 * m, 24 + 8 * m, 9);
      return;
    case 'z-pass-hot': {
      const offer = cue(u, 0.068, 0.522),
        close = cue(u, 0.507, 1);
      for (const d of sides) {
        prop(s, 'cutter', 1.194 * d, 0.059, -2.383);
        s.put('zFilm_panel', d * (3.528 - 2.091 * close), 0, -1.377);
        prop(s, 'rivet', 1.194 * d - 0.427, 0.776, -2.257, 0, 1.051, 86);
      }
      prop(s, 'glove', 0.102, 1.113, -1.591, -27, 1.082, -14, 178, [0.821, 1.338, -2.351]);
      const z = -0.744 - 0.684 * offer + 0.717 * close;
      prop(s, 'fitter', -0.417, 1.271, z + 0.365, 144);
      for (const side of sides) s.box(-0.184, 1.263 + side * 0.04, z + 0.153, 0.024, 0.028, 0.717, dark, 0, 142);
      prop(s, 'rivet', 0, 1.248 - 0.019 * close, -0.744 - 0.684 * offer, 0, 0.931, 0, 89);
      s.fx('glow', 0, 1.247, -0.744 - 0.684 * offer, 0.218, 0.72);
      s.aim(0, 1.203, -1.438, 1.869 - 0.493 * offer + 1.483 * close, 12 - 13 * m, 8);
      return;
    }
    case 'z-another-lift':
      prop(s, 'forge', 0, 0, 2.012);
      prop(s, 'canopy', 0.316 * m, 2.374 + 2.801 * m, 2.011, 17 * m, 1, 0, 29 * m);
      for (const d of sides) {
        s.put('unit:ironbloom:engineer', 1.917 * d, 0, 1.954, -d * 87, 1.281);
        s.box(d * 1.043, 0.194 + 1.877 * m, 3.216, 0.13, 4.201, 0.148, red, 0, 0, 0, d * 83 * (1 - m));
      }
      s.aim(0, 0.927, 1.656, 6.312 + 10.997 * m, -29 + 23 * m, 38 + 27 * m);
      return;
    case 'z-late-clamp': {
      prop(s, 'desk');
      prop(s, 'clamp', 0, 1.465, 0.059);
      prop(s, 'die', 0, 1, -0.088);
      weldTool(s, 0.337, 1.351, 0.106, -90, 0.659, 0, true);
      const strike = Math.abs(Math.cos(t * 4.01));
      prop(s, 'mallet', -0.314, 1.696 + 0.197 * strike, 0.059, 0, 1.091, 0, -87 + 19 * strike);
      prop(s, 'fitter', -0.408, 1.739 + 0.197 * strike, 0.067, 91, 0.894, 3, 23);
      if (strike < 0.195) sparks(s, 0.132, 1.647, 0, 0.556);
      for (let i = -5; i <= 5; i++) s.box(i * 0.285, 1.53, -1.184, 0.057, 3.071, 0.079, iron);
      s.aim(0, 1.491, 0, 1.459 + 0.277 * m, 21 - 38 * m, 7, 33);
      return;
    }
    case 'z-chalk-link': {
      prop(s, 'desk');
      s.put('traceFieldRadio', 0.933, 1.087, -0.239, -24, 0.689);
      s.box(0, 1.019, 0, 1.517, 0.027, 1.02, dark);
      for (let i = 0; i < 32; i++) {
        const a = (i * Math.PI) / 16;
        s.box(-0.307 + 0.246 * Math.sin(a), 1.037, 0.246 * Math.cos(a), 0.053, 0.007, 0.008, ivory, 0.13, a / rad);
      }
      for (const d of sides) {
        s.box(0.376, 1.037, 0.289 * d, 0.339, 0.006, 0.012, ivory, 0.074);
        s.box(0.209, 1.037, 0.208 * d, 0.013, 0.007, 0.166, ivory);
        s.box(0.273, 1.037, 0.123 * d, 0.139, 0.008, 0.011, ivory);
      }
      s.box(0.337, 1.037, -0.123 + 0.123 * m, 0.012, 0.009, 0.013 + 0.229 * m, ivory);
      prop(s, 'glove', 0.534, 1.137, -0.119 + m * 0.246, -88, 0.943);
      s.box(0.339, 1.123, -0.125 + m * 0.246, 0.031, 0.176, 0.031, ivory, 0, 0, 0, -16);
      s.aim(-0.089 + 0.311 * m, 1.061, 0, 2.427 - m * 0.922, -19 + 21 * m, 68);
    }
  }
}

function hull(s: StoryStage) {
  for (let i = -3; i <= 3; i++) prop(s, 'ribs', 0, 3.094, 1.764 * i);
  for (let i = -3; i <= 3; i++) {
    s.box(0, 0.314, 1.687 * i, 3.294, 0.374, 1.681, iron);
    s.box(0, 0.542, 1.687 * i, 0.984, 0.082, 1.688, steel);
    for (const d of sides) s.box(1.338 * d, 0.535, 1.687 * i, 0.081, 0.074, 1.646, copper);
  }
  for (const side of sides)
    prop(s, 'hook', side * 1.631, 1.52, -2.718, 0, 0.491, 0, side * 7 * Math.sin(1.75 * s.time));
  s.fx('glow', -1.157, 1.02, -3.531, 0.186, 0.277 + 0.241 * Math.abs(Math.sin(s.t * 15)));
  for (const d of sides) for (let i = -6; i <= 6; i++) s.box(d * 0.544, 0.554, 0.862 * i, 0.056, 0.099, 0.079, brass);
  s.put('traceFieldRadio', -0.912, 0.638, -3.267, 11, 1.046);
}
function crewList(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  switch (s.art) {
    case 'z-hull':
    case 'z-new-bay': {
      const lost = s.art === 'z-new-bay';
      hull(s);
      if (lost) {
        prop(s, 'reel', 0, 0.812, -1.79 + 1.441 * m, 90, 0.863, 0, 242 * m);
        s.aim(0.171, 1.559, -0.671, 7.398 - 2.31 * m, 15 - 19 * m, 13);
      } else s.aim(0.236 - 0.827 * m, 1.053 - 0.227 * m, -0.43 - 2.22 * m, 4.719 - 1.824 * m, -9 + 17 * m, 11 + 7 * m);
      return;
    }
    case 'z-dictation':
    case 'z-bench-set': {
      const focusRadio = s.art === 'z-bench-set';
      office(s);
      s.put('traceFieldRadio', 0.089, 1.095, -0.248, 7, 0.652);
      for (const d of sides) {
        prop(s, 'page', 0.746 * d, 1, 0, 3 * d, 1.113);
        prop(s, d > 0 ? 'glove' : 'clerk', 0.944 * d, 1.201, -0.194 + 0.459 * m, -d * 83, 1.093);
      }
      s.fx('glow', -0.059, 1.343, -0.437, 0.106, 0.361 + 0.228 * Math.cos(12 * t));
      if (focusRadio) s.aim(-0.244 + 0.267 * m, 1.217, -0.146, 1.905 - 0.931 * m, -39 + 22 * m, 11);
      else s.aim(0.208 - 0.451 * m, 1.136, 0, 2.197 + 0.318 * m, 13 - 14 * m, 49 + 17 * m);
      return;
    }
    case 'z-scaffold': {
      outside(s);
      s.box(0, 3, 0, 7, 0.148, 0.19, steel);
      for (const d of sides) s.box(d * 2.36, 2.083, 0, 0.174, 4.166, 0.192, copper);
      for (let i = -3; i <= 3; i++) {
        const x = 0.552 * i;
        s.box(x, 2.746, 0, 0.022, 0.492, 0.022, brass);
        prop(
          s,
          ['key', 'mallet', 'reel', 'die', 'clamp', 'employeeTag', 'stamp'][i + 3],
          x,
          2.511,
          0,
          27 * Math.sin(t * 2.351 + i),
          i === -2 ? 0.663 : 0.49,
          0,
          i === -2 ? 180 : 0
        );
      }
      s.put('unit:ironbloom:engineer', 1.512, 3.079, 0, -84 + 21 * m, 0.713);
      s.aim(-0.681 + 1.478 * m, 2.791, 0, 2.418 + 0.428 * m, -33 + 14 * m, -12);
      return;
    }
    case 'z-two-men':
    case 'z-face-check': {
      office(s);
      book(s);
      if (s.art === 'z-two-men') {
        for (const d of sides)
          prop(s, 'photo', 0.126 * d + 0.217 * d * (1 - m), 1.209 + 0.026 * d, 0.027 * d, 14 * d, 1.228);
        s.box(0.156 + 0.217 * (1 - m), 1.283, -0.057, 0.164, 0.012, 0.032, dark, 0, 14);
        s.box(0.151 + 0.217 * (1 - m), 1.282, -0.094, 0.113, 0.011, 0.059, dark, 0, 14);
        s.aim(0, 1.209, 0, 1.861 - 0.921 * m, 16 - 13 * m, 67 + 18 * m);
      } else {
        for (let i = -4; i <= 4; i++) {
          prop(s, 'token', 0.124 * i, 1.23, -0.054, 0, 0.179, 0, 11 * i);
          s.box(0.124 * i, 1.231, -0.033, 0.056, 0.013, 0.019, dark, 0, 0, 0, (i % 3) * 32);
        }
        prop(s, 'pencil', -0.416 + 0.527 * m, 1.194, 0.027, 0, 1.64, 53);
        prop(s, 'clerk', -0.411 + 0.527 * m, 1.361, 0.395, 176, 0.733, 13);
        s.aim(-0.333 + 0.565 * m, 1.224, 0, 1.19 - 0.241 * m, -51 + 33 * m, 17);
      }
      return;
    }
    case 'z-pay-book':
      timeRack(s, 0, -0.837, 0.753);
      for (let i = -2; i <= 2; i++)
        for (let j = -1; j <= 2; j++) {
          if (!i && !j) continue;
          s.box(i * 1.252, 1.33 + j * 0.591, -0.33, 1.201, 0.547, 0.964, red);
          s.box(i * 1.252, 1.33 + j * 0.591, 0.16, 0.381, 0.092, 0.087, brass);
        }
      for (let i = 0; i < 2; i++) prop(s, 'page', 0, 1.048 + i * 0.137, 0.077, 0, 1.609);
      for (const d of sides) prop(s, 'employeeTag', d * 0.694, 1.344, 0.211, 0, 0.469, 0, d * 8 * Math.sin(t * 2.331));
      s.aim(0, 1.267, 0.163, 2.469 - 0.556 * m, -9 + 21 * m, 7);
      return;
    case 'z-no-chair':
      benches(s, cue(u, 0.127, 0.688), true);
      prop(s, 'seat', -0.314, 0.405, -3.469, 0, 1.367);
      prop(s, 'cushion', -0.314, 1.073, -3.469, 0, 1.367);
      s.box(-0.857, 1.277, -3.527, 0.032, 1.749, 0.032, brass);
      s.box(-0.857, 2.154, -3.527, 0.614, 0.135, 0.222, green);
      s.aim(-0.211, 1.309, -2.861, 12.713 - 5.189 * m, 13 - 11 * m, 21 - 16 * m);
      return;
    case 'z-last-in-line':
    case 'z-spelling': {
      const close = s.art === 'z-spelling';
      office(s);
      const x = close ? 0.497 : 0.697;
      if (!close)
        for (let i = 0; i < 5; i++)
          prop(
            s,
            ['shopHand', 'fitterHand', 'shopHand'][i % 3],
            1.243 + i * 0.961,
            0,
            -2.394 + i * 0.61,
            -47 + 8 * Math.cos(t + i),
            0.952
          );
      const z = close ? -1.283 : -2.872 + 1.589 * m;
      venn(s, x, 0, z, -3, {
        look: -17,
        pitch: 15 + 23 * m,
        leftContact: [x - 0.484, 1.202 + 0.092 * (1 - m), z + 0.711 + 0.096 * m],
        stride: close ? 0 : Math.sin(m * Math.PI),
        tilt: -7 * m,
      });
      tack(s, -0.536, 1, -0.071, 19, 1.159, 0, true);
      paySlip(s, x - 0.484, 1.173 + 0.092 * (1 - m), z + 0.815 + 0.096 * m, 0, 0.73, -16);
      if (close) s.aim(-0.03, 1.522, -0.421, 2.318 - 0.281 * m, -31 + 19 * m, 8);
      else s.aim(0.908 - 0.774 * m, 1.409, -1.204 + 0.823 * m, 5.492 - 2.192 * m, -31 + 48 * m, 9);
    }
  }
}

function engraving(s: StoryStage) {
  const { u, t } = s,
    m = cue(u);
  const overhead = s.art === 'z-steady',
    struck = s.art === 'z-imprint' || s.art === 'z-give-street';
  office(s);
  s.box(0, 1.042, 0.144, 3.56, 0.084, 0.313, steel);
  const x = struck ? -0.72 + 1.308 * m : -0.134;
  for (const d of sides) prop(s, 'glove', d * (1.378 - 0.183 * cue(u, 0, 0.357)), 1.223, 0.156, -d * 61, 1.359, 11);
  tack(s, x, 1.083, -0.447, 0, 1.221, 0, true, 0, ([tx, ty, tz]) => {
    if (!struck) return;
    s.box(tx, ty + 0.097 + 0.013 * Math.cos(t * 25), tz, 0.042, 0.192, 0.042, iron);
    if (u < 0.927) sparks(s, tx, ty + 0.018, tz, 0.256);
  });
  if (struck) {
    for (let i = 0; i < 22; i++)
      if (m > i / 22) s.box(-0.721 + i * 0.058, 1.089, 0.213, 0.036, 0.007, 0.097, flame, 0.837, 9 * Math.sin(2 * i));
  }
  if (overhead) s.aim(0, 1.156, 0, 2.481 - 0.602 * m, 5 - 15 * m, 72 + 12 * m);
  else if (s.art === 'z-imprint') s.aim(x, 1.198, 0.161, 1.434 - 0.399 * m, -29 + 16 * m, 26);
  else s.aim(x, 1.25, -0.131, 2.472 - 0.644 * m, 16 - 31 * m, struck ? 27 : 9);
}
function name(s: StoryStage) {
  const m = cue(s.u);
  switch (s.art) {
    case 'z-phase-out':
      marshal(s, 0, 0, 0, 0, { pitch: 24, look: 2 + 9 * m });
      weldTool(s, -0.163, 1.821 + 0.167 * m, 0.981, 180, 1.061, -14);
      s.aim(-0.202, 2.043, 0.449, 1.228 - 0.484 * m, -9 + 14 * m, 3, 34);
      return;
    case 'z-numbers':
      office(s);
      for (const d of sides) {
        prop(s, 'boltTray', d * 0.312, 1.009, 0);
        for (let i = -2; i <= 2; i++)
          for (let j = -1; j <= 1; j++) {
            const x = d * 0.312 + i * 0.102,
              z = j * 0.143;
            prop(s, 'letter', x, 1.101, z);
            s.box(x, 1.159, z, 0.009, 0.004, 0.077, brass, 0, 15 * i);
            s.box(x, 1.159, z + j * 0.026, 0.043, 0.004, 0.009, brass, 0, -8 * i);
          }
      }
      prop(s, 'badge', -0.071, 1.064, 0.364, 0, 0.679, -90);
      weldTool(s, -0.373 + 0.668 * m, 1.307, -0.384, 0, 1.144, 11);
      s.aim(-0.219 + 0.33 * m, 1.124, 0.027, 1.469, 21 - 13 * m, 53);
      return;
    case 'z-extra-hand':
    case 'z-waiters': {
      const outsideGate = s.art === 'z-waiters';
      outside(s, true);
      for (let i = -3; i <= 3; i++)
        for (let j = 0; j < 3; j++) {
          const x = 1.066 * i + 0.358 * j,
            z = -1.056 - j * 0.743 + 0.573 * m;
          prop(
            s,
            ['shopHand', 'fitterHand', 'shopHand'][(i + j + 3) % 3],
            x,
            0,
            z,
            9 * Math.sin(i + j + s.t),
            0.922 + 0.052 * j,
            -4 * m
          );
          if (!j) prop(s, 'die', x - 0.37, 0, 0.392, 0, 0.924);
        }
      const salute = cue(s.u, 0.292, 0.773),
        angle = -7 - 76 * salute;
      const elbowZ = -0.845 + 0.573 * m;
      prop(
        s,
        'glove',
        0.351,
        1.112 - 0.845 * Math.sin(angle * rad),
        elbowZ + 0.845 * Math.cos(angle * rad),
        0,
        0.927,
        angle,
        0,
        [0.306, 1.009, elbowZ - 0.087]
      );
      if (outsideGate) {
        for (const d of sides) prop(s, 'rail', d * 2.053, 0, 0.882);
        s.aim(0.37, 0.941, -0.428, 6.71, 101 - 18 * m, 10);
      } else {
        for (const d of sides) s.box(0, 1.721 + d * 1.279, 1.986, 9, 1.549, 0.24, iron);
        s.aim(0, 1.547, -0.688, 6.211 - 1.07 * m, 3 - 9 * m, 4);
      }
      return;
    }
    case 'z-braced':
    case 'z-steady':
    case 'z-give-street':
    case 'z-imprint':
      engraving(s);
  }
}
export function ironbloom(s: StoryStage) {
  switch (s.id) {
    case 'ironbloom-prologue':
      return prologue(s);
    case 'ironbloom-01':
      return buses(s);
    case 'ironbloom-visit-1':
      return hat(s);
    case 'ironbloom-02':
      return spare(s);
    case 'ironbloom-03':
      return salvage(s);
    case 'ironbloom-04':
      return station(s);
    case 'ironbloom-visit-2':
      return officeClock(s);
    case 'ironbloom-05':
      return mill(s);
    case 'ironbloom-06':
      return quarry(s);
    case 'ironbloom-07':
      return recall(s);
    case 'ironbloom-visit-3':
      return concert(s);
    case 'ironbloom-08':
      return gate(s);
    case 'ironbloom-09':
      return crossing(s);
    case 'landing-ironbloom':
    case 'lift-ironbloom-0':
    case 'lift-ironbloom-1':
      return landing(s);
    case 'after-ironbloom':
    case 'after-ironbloom-lost':
      s.night(0.339);
      if (
        [
          'z-phase-out',
          'z-numbers',
          'z-extra-hand',
          'z-waiters',
          'z-braced',
          'z-steady',
          'z-give-street',
          'z-imprint',
        ].includes(s.art)
      )
        name(s);
      else crewList(s);
  }
}
