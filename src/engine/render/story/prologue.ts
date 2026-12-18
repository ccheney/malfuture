import { launchPose } from './launch.js';
import { storyCrestHeight } from './water.js';
import type { StoryStage } from './stage.js';

type Point = [number, number, number];
const { sin, cos, PI } = Math;
const rad = PI / 180;
const dark = [0.053, 0.096, 0.146],
  gray = [0.281, 0.38, 0.441],
  ochre = [0.97, 0.553, 0.177],
  glow = [1, 0.788, 0.29],
  salt = [0.859, 0.98, 0.948],
  jade = [0.184, 0.979, 0.619],
  marine = [0.033, 0.248, 0.307],
  red = [0.961, 0.137, 0.052];
const side = [-1, 1];
function ease(u: number, a = 0, b = 1) {
  const p = Math.min(1, Math.max(0, (u - a) / (b - a)));
  return p * p * (3 - 2 * p);
}
function motion(s: StoryStage) {
  return s.reduced ? 0.5 : s.u;
}

function rod(s: StoryStage, a: Point, b: Point, width: number, color: number[], emission = 0) {
  const x = b[0] - a[0],
    y = b[1] - a[1],
    z = b[2] - a[2];
  s.box(
    a[0] + x / 2,
    a[1] + y / 2,
    a[2] + z / 2,
    width,
    width,
    Math.hypot(x, y, z),
    color,
    emission,
    Math.atan2(x, z) / rad,
    -Math.atan2(y, Math.hypot(x, z)) / rad
  );
}

const statures = {
  Boy: 0.659,
  Mother: 0.978,
  Girl: 0.624,
  Father: 1.03,
  Porter: 1,
  Driver: 0.974,
  Signal: 1,
  Daughter: 0.975,
};
type Pose = {
  scale?: number;
  gain?: number;
  stride?: number;
  turn?: number;
  nod?: number;
  bend?: number;
  left?: Point;
  right?: Point;
  seat?: boolean;
  wave?: boolean;
  pivot?: number;
  offer?: number;
};

// Two-link chains solve from the moving wrist and planted ankle back to the
// shoulder and hip. Bend each elbow behind the wrist, each knee ahead of the toe.
function chain(s: StoryStage, name: string, a: Point, b: Point, span: number, yaw: number, arm: boolean, out = 0) {
  const dx = a[0] - b[0],
    dy = a[1] - b[1],
    dz = a[2] - b[2];
  const dist = Math.hypot(dx, dy, dz) || 0.001,
    sign = arm ? -0.32 : 1;
  const nx = sin(yaw * rad) * sign + cos(yaw * rad) * out,
    nz = cos(yaw * rad) * sign - sin(yaw * rad) * out,
    ny = arm ? -0.93 : 0;
  const project = (dx * nx + dy * ny + dz * nz) / (dist * dist);
  const x = nx - project * dx,
    y = ny - project * dy,
    z = nz - project * dz;
  const offset = Math.sqrt(Math.max(0, span * span - (dist * dist) / 4)) / (Math.hypot(x, y, z) || 1);
  const middle: Point = [b[0] + dx / 2 + x * offset, b[1] + dy / 2 + y * offset, b[2] + dz / 2 + z * offset];
  const place = (from: Point, to: Point) => {
    const vx = to[0] - from[0],
      vy = to[1] - from[1],
      vz = to[2] - from[2];
    s.put(name, ...from, Math.atan2(vx, vz) / rad, Math.hypot(vx, vy, vz), Math.atan2(Math.hypot(vx, vz), vy) / rad);
  };
  place(b, middle);
  place(middle, a);
}

export function player(
  s: StoryStage,
  role: keyof typeof statures,
  x: number,
  y: number,
  z: number,
  yaw: number,
  p: Pose = {}
) {
  const n = 'nine' + role,
    k = statures[role] * (p.scale ?? 1),
    step = p.stride ?? 0,
    walk = p.gain ?? (p.stride == null ? 0 : 1);
  const bend = (p.bend ?? 0) * rad;
  const pivot = p.pivot ?? 0;
  const twist = yaw + 4 * sin(step) * walk;
  const bob =
    walk * (0.026 * cos(step * 2) - 0.053) +
    (p.seat ? -0.432 : 0) -
    0.253 * sin(bend) -
    0.033 * sin(2 * PI * pivot) ** 2;
  const at = (l: number, h: number, f: number, heading = yaw): Point => [
    x + k * (l * cos(heading * rad) + f * sin(heading * rad)),
    y + k * h,
    z + k * (f * cos(heading * rad) - l * sin(heading * rad)),
  ];
  // Use the same hip pivot and twist for the coat, shoulder sockets and
  // gesture. A wrist keyed in world space is reserved for a physical prop.
  const torso = (l: number, h: number, f = 0) =>
    at(l, bob + 0.919 + (h - 0.919) * cos(bend) - f * sin(bend), (h - 0.919) * sin(bend) + f * cos(bend), twist);
  s.put(n + 'Body', ...torso(0, 0), twist, k, bend / rad);
  s.put(n + 'Head', ...torso(0, 1.478), yaw + (p.turn ?? 0), k, (p.nod ?? 0) + 1.31 * sin(s.time * 3.76));
  for (const d of side) {
    const reach = walk * d * sin(step);
    // Each foot takes a short step around the planted heel in turn.
    const phase = Math.max(0, Math.min(1, 2 * pivot - (d > 0 ? 1 : 0)));
    const lift = Math.max(0, d * cos(step)) * walk + 0.48 * sin(PI * phase);
    const footYaw = yaw - 26 * sin(PI * phase) * d;
    const foot = at(
      d * 0.113,
      0.11 + 0.118 * lift - (p.seat ? 0.056 : 0),
      p.seat ? 0.439 : 0.268 * (lift > 0 ? reach : (walk * d * 2 * Math.asin(sin(step))) / PI),
      footYaw
    );
    chain(s, 'nineLeg', at(d * 0.113, 0.919 + bob, 0), foot, 0.414 * k, footYaw, false);
    s.put('nineBoot', ...foot, footYaw, k, 12 * lift);
    const target = (d < 0 ? p.left : p.right) ?? (p.seat ? torso(d * 0.205, 0.989, 0.362) : undefined);
    const offer = d < 0 ? p.offer : undefined;
    const shoulder = torso(d * 0.226, 1.353);
    let wrist: Point;
    if (offer !== undefined) {
      wrist = torso(-0.334 - 0.068 * sin(PI * offer), 0.951 + 0.36 * offer, 0.243 + 0.181 * offer);
    } else if (target) {
      // Limit reaches from the socket. When an actor bends, grazes a prop
      // or changes direction the sleeve must never grow to cover the gap.
      const dx = target[0] - shoulder[0],
        dy = target[1] - shoulder[1],
        dz = target[2] - shoulder[2];
      const reachFactor = Math.min(1, (0.607 * k) / (Math.hypot(dx, dy, dz) || 1));
      wrist = [shoulder[0] + dx * reachFactor, shoulder[1] + dy * reachFactor, shoulder[2] + dz * reachFactor];
    } else {
      wrist = torso(d * 0.316, 0.767 + 0.093 * Math.abs(reach), 0.048 - 0.283 * reach);
    }
    chain(s, n + 'Arm', shoulder, wrist, 0.304 * k, twist, true, d * 1.12);
    const palm = d < 0 ? n + 'Hand' : role === 'Driver' || role === 'Signal' ? 'nineFarClaw' : 'nineFarPalm';
    const pitch = offer !== undefined ? -38 - 49 * offer : p.wave && target ? 172 : target ? -68 : 0;
    s.put(
      palm,
      ...wrist,
      target || offer !== undefined ? twist : twist - d * 77,
      k,
      pitch,
      offer === undefined ? 0 : -66 * offer
    );
  }
}

function sea(s: StoryStage, y = 0.12, z = -7, width = 54, depth = 31) {
  s.water(0, y, z, width, depth);
}

function docks(s: StoryStage, travel = 0) {
  for (const d of side) {
    s.put('automatedDockCrane', d * 13.33 - travel, 0.12, -12, 24 * d, 1.666);
    s.put('megaTower', d * 19.2 - travel, 0, -17.3, 18, 1.426);
    s.put('habBlock', d * 8.747 - travel, 0.03, -18.37, 0, 1.312);
    s.put('harborQuayWall', d * 11.2 - travel, 0.023, -11.33, 0, 2);
  }
}
function rails(s: StoryStage, y = 0, z = 0) {
  for (let i = -2; i <= 2; i++) s.put('nineRails', i * 10, y, z);
}
function port(s: StoryStage, x: number, z: number, scale: number) {
  s.launch(x, 0.13, z, scale * 2.03, 0, 'parked');
}

function platform(s: StoryStage) {
  sea(s, 0.071);
  docks(s);
  rails(s);
  for (let i = 0; i < 3; i++) s.put('ninePier', -0.694 - i * 10, 0.162, 4.517);
  for (let k = -2; k < 1; k++) {
    s.put('streetLamp', k * 9 - 4.08, 0.079, -2.621, 180, 1.63);
    s.box(k * 9 - 6.61, 0.781, 1.623, 8.383, 0.044, 0.086, glow, 0.482);
  }
  s.box(4.057, 0.772, 4.66, 0.084, 0.024, 5.616, red);
  s.box(4.2, 1.189, 5.293, 0.071, 0.894, 0.069, gray);
  s.box(4.2, 1.615, 5.293, 0.082, 0.085, 3.711, ochre);
}
function carriage(s: StoryStage, x: number, y: number, open = 0, z = 0) {
  s.put('nineCabin', x, y, z);
  for (const d of side) s.put('nineDoor', x + 0.8 + d * (0.397 + 0.808 * open), y, z + 1.425);
}

function departure(s: StoryStage) {
  const { art, t, u } = s,
    v = motion(s);
  platform(s);
  const start = art === 'nine-platform',
    chase = art === 'nine-running',
    grab = art === 'nine-hood',
    brake = art === 'nine-brake';
  const pull = ease(u, 0.15, 0.413);
  const tram = start
    ? -14.2 + 8.6 * u * u
    : chase
      ? -5.6 + 9.621 * u
      : grab
        ? 4.021 + 2.218 * ease(u, 0, 0.862)
        : brake
          ? 6.239 + 6.928 * ease(u, 0, 0.429) - 10.477 * ease(u, 0.461, 0.969)
          : 2.69;
  const x = start
    ? -18.1 + 11.914 * u
    : chase
      ? -6.186 + 9.59 * u
      : grab
        ? 3.404 + 0.386 * ease(u, 0, 0.184) - 0.298 * pull
        : 3.492;
  const board = art === 'w-boarding' ? ease(u, 0.248, 0.854) : 0;
  const halt = grab ? 1 - pull : start || chase ? 1 : 0;
  const motherX = x - (start ? 1.46 : chase ? 1.46 - 0.539 * u : grab ? 0.921 - 0.401 * pull : 0.442);
  const z = start ? 3.212 - 1.38 * ease(u) : 1.832;
  const catchHood = grab;
  carriage(s, tram, 0.15, art === 'w-boarding' ? ease(u, 0, 0.259) : 0);
  const knock = 0.5 - 0.5 * cos(10.3 * t);
  player(s, 'Boy', x, 0.762, z - 1.67 * board, 90 + 90 * board, {
    stride: (x + 18.1) * 6.728 + board * 11.198,
    gain: halt + sin(board * PI),
    turn: chase ? 12 + 21 * knock : grab ? -29 * pull : -9,
    nod: -8,
    right: chase ? [x + 0.248, 1.657 + 0.111 * knock, 1.585 - 0.174 * knock] : undefined,
    wave: chase,
  });
  const follow = art === 'w-boarding' ? ease(u, 0.38, 0.96) : 0;
  // Guide the mother cleanly into the center of the open tram doorway (tram + 0.8 = 3.49)
  // so her coat and shoulder clear the sliding door leaf cleanly.
  const boardMotherX = art === 'w-boarding' ? motherX + (3.44 - motherX) * ease(u, 0.25, 0.65) : motherX;
  player(s, 'Mother', boardMotherX, 0.762, z + 0.225 - 1.48 * follow, 90 + 90 * follow, {
    stride: motherX * 4.605 + 6.12 * follow,
    gain: halt + sin(follow * PI),
    nod: grab ? 18 * pull : 1,
    bend: grab ? 12 * sin(PI * ease(u, 0, 0.536)) : 0,
    right: catchHood ? [x - 0.155 - 0.28 * (1 - ease(u, 0, 0.196)), 1.81, z + 0.04] : undefined,
  });
  const lever = brake ? ease(u, 0.073, 0.351) : 0;
  const tilt = (lever * 60 - 30) * rad;
  const px = tram + 4.812;
  s.put('nineLever', px, 1.581, 0.029, 0, 1, 0, tilt / rad);
  player(s, 'Driver', tram + 4.395, 0.762, -0.245, 90, {
    turn: brake ? -54 * ease(u, 0.22, 0.577) : 2,
    nod: 13,
    bend: 11 * (1 - lever),
    left: [px - 0.406 * sin(tilt), 1.581 + 0.406 * cos(tilt), 0.016],
  });
  if (start) {
    s.aim(x + 2.315, 2.017, 0.748, 10.982 - 3.34 * v, 17 - 21 * v, 7 - 2 * v, 49);
  }
  if (chase) s.aim(x + 0.21, 1.526, 1.743, 2.197 - 0.318 * v, -31 - 12 * v, 9, 46);
  if (grab) {
    // Frame both mother's head and the boy's hood with the red platform-end rail visible ahead,
    // keeping her catching arm clearly readable from the front-quarter rather than behind her back.
    s.aim(x - 0.04, 1.88, 1.86, 2.75 - 0.32 * v, -38 - 10 * v, 8, 46);
  }
  if (brake) {
    if (u < 0.424) s.aim(px - 0.33, 2.089, -0.124, 1.231, 2 + 23 * v, 4, 51);
    else s.aim(4.662 + 0.294 * tram, 1.992, 1.543, 10.456 - 3 * v, -34, 11, 49);
  }
  if (art === 'w-boarding') {
    port(s, 1.017, -13.88, 1.225);
    // Elevated lit boarding bridge & embarking passengers crossing toward the parked Starship.
    s.box(-2.9, 3.85, -13.88, 7.6, 0.28, 1.1, gray);
    s.box(-2.9, 4.45, -13.34, 7.6, 0.14, 0.08, glow, 0.72);
    for (let p = 0; p < 6; p++) {
      const pxWalk = -5.8 + p * 0.92 + u * 1.1;
      s.put(p % 2 ? 'nineDaughter' : 'nineFather', pxWalk, 3.98, -13.88, 90, 0.72);
    }
    // Begin on the orbital terminal and boarding queue silhouetted between towers. Tilt to
    // platform level as the car reverses and the doors open cleanly.
    const down = ease(v, 0.26, 0.92);
    s.aim(2.96, 4.65 - 2.98 * down, 1.089, 12.1 - 7.7 * down, -5 - 6 * down, -5 + 11 * down, 54);
  }
}

function passengers(s: StoryStage) {
  for (let i = 0; i < 7; i++) {
    const x = -4.63 + (i % 4) * 0.86,
      z = i < 4 ? -0.936 : 0.936;
    player(s, i % 3 === 0 ? 'Porter' : i % 3 === 1 ? 'Daughter' : 'Father', x, 0.674, z, i < 4 ? 0 : 180, {
      seat: true,
      turn: 8 * sin(i * 3 + s.time * 0.46),
      nod: 6 + 3 * cos(i * s.time * 0.18),
    });
    if (i % 2 === 0) s.put('nineCase', x, 2.435, z * 1.167, 0, 0.752);
  }
  s.put('nineCase', 1.903, 0.613, 0.324, 74);
  s.put('nineFather', -1.85, 0.614, -0.353, 32, 0.932);
}

function inside(s: StoryStage) {
  const { art, u } = s,
    v = motion(s);
  const audience = art === 'nine-evacuation',
    chair = art === 'nine-chair';
  const answer = art === 'of-01-red-bathing-cap',
    mirror = art === 'nine-mirror';
  s.put('nineTram', 0, 0, 0);
  passengers(s);
  sea(s);
  const travel = (s.time - 23.906) * 0.709;
  docks(s, travel);
  if (audience || chair) port(s, 3.112 - travel, -15.644, 1.21);
  // Keep the boy's yellow hood visible inside the tram while the chair is offered.
  const boyX = audience ? 0.798 + 0.593 * u : chair ? 0.96 + 0.14 * u : 2.52;
  player(s, 'Boy', boyX, 0.614, chair ? -0.58 : -0.118, chair ? -62 : 90, {
    stride: boyX * 5.121,
    gain: audience ? 0.82 : chair ? 0.22 : 0,
    nod: answer ? -21 + 5 * sin(7 * s.t) : 9,
    turn: answer ? 7 : chair ? -18 : 42,
  });
  player(s, 'Mother', chair ? 0.58 : 0.554, 0.615, chair ? -0.26 : 0.358, chair ? -36 : 91, {
    nod: 11,
    turn: chair ? -12 : 32 * sin(u * PI),
  });
  // During nine-evacuation keep the kitchen chair stowed cleanly on the overhead rack;
  // in nine-chair lower it within Porter's exact arm reach so both hands lock firmly onto the chair rails.
  const lower = chair ? ease(u, 0.08, 0.86) : audience ? 0 : 1;
  const chairX = audience ? -0.95 : -0.02 + 0.12 * lower;
  const chairY = audience ? 2.42 : 1.9 - 1.285 * lower;
  const chairZ = audience ? 0.92 : 0.34 - 0.04 * lower;
  s.put('nineChair', chairX, chairY, chairZ, 62, 0.876, 0, audience ? 0 : 10 * (1 - lower));
  player(s, 'Porter', audience ? -0.92 : -0.28, 0.615, audience ? -0.22 : 0.02, audience ? 82 : 42, {
    nod: audience ? 4 : -14 + 34 * lower,
    bend: audience ? 0 : lower * 24,
    left: audience ? undefined : [chairX - 0.14, chairY + 0.38 + 0.34 * lower, chairZ + 0.1],
    right: audience ? undefined : [chairX + 0.14, chairY + 0.38 + 0.34 * lower, chairZ - 0.1],
  });
  const mirrorX = 4.24,
    mirrorY = 2.22,
    mirrorZ = -0.82;
  const hook = mirror ? ease(u, 0.08, 0.76) : 0;
  // Arc the cap outside the driver's torso and drape it prominently over the upper rim of the raised mirror
  // (rearview glass sits at mirrorY + 0.291, top rim at mirrorY + 0.40).
  const cap: Point = [
    2.856 + (mirrorX - 0.08 - 2.856) * hook,
    1.113 + (mirrorY + 0.36 - 1.113) * hook + 0.18 * sin(PI * hook),
    -0.91 + (mirrorZ + 0.055 + 0.91) * hook - 0.1 * sin(PI * hook),
  ];
  s.put('nineCap', ...cap, hook * 52, 1.04, 22 * hook, -18 * hook);
  s.put('nineMirror', mirrorX, mirrorY, mirrorZ, 165);
  s.box(mirrorX, mirrorY + 0.48, mirrorZ, 0.035, 0.34, 0.041, ochre);
  s.box(mirrorX, mirrorY + 0.025, mirrorZ - 0.066, 0.034, 0.034, 0.149, ochre);
  const talk = answer ? ease(u, 0, 0.43) : 0;
  const reach = mirror ? 1 - ease(hook, 0, 0.42) : 0;
  // Driver faces the seat first (-98 deg) then pivots smoothly toward the mirror (-158 deg)
  // keeping his left arm outside his coat throughout the lift and release.
  const driverYaw = mirror ? -98 - 62 * hook : -94;
  player(s, 'Driver', 3.468 + 0.24 * hook, 0.614, -0.268, driverYaw, {
    turn: 12 - 24 * talk,
    nod: 16 + 7 * talk + 14 * reach - 14 * ease(u, 0.55, 0.85) + 3 * sin(s.t * 4),
    bend: 38 * reach + (mirror ? 6 : talk * 12),
    left: mirror
      ? [cap[0] + 0.04 * hook, cap[1] - 0.04 - 0.24 * ease(u, 0.78, 0.98), cap[2] + 0.12 + 0.14 * ease(u, 0.78, 0.98)]
      : [3.065 - 0.109 * talk, 1.584 + 0.249 * talk, -0.514],
  });
  if (audience) s.aim(0.842, 1.593, 0.022, 1.658 + 0.296 * v, -87 + 7 * v, 5, 56);
  if (chair) {
    // Keep the camera completely inside the tram cabin (|z| < 0.8, clear of the exterior hull wall,
    // window mullions, and brass pole at x=2.143) so the lowering chair, Porter, Mother, and Boy all read clearly.
    s.aim(0.14, 1.56 - 0.36 * v, 0.14, 1.78 - 0.14 * v, -70 - 8 * v, 8 - 3 * v, 56);
  }
  if (art === 'nine-empty-seat') s.aim(2.831, 1.187 + 0.039 * v, -0.896, 0.814 - 0.24 * v, -24, 22 - 9 * v, 37);
  if (answer) s.aim(2.981, 1.872, -0.248, 1.48 + 0.05 * v, 8 + 7 * v, 5, 49);
  if (mirror) {
    // Frame from the clear cabin side (+Z/+X) looking across the driver's left arm toward the seat and raised mirror —
    // zero camera-inside-driver clipping, keeping the red bathing cap prominently visible on the mirror rim.
    s.aim(3.12 + 0.96 * hook, 1.38 + 1.06 * hook, -0.68, 1.68 - 0.28 * hook, 18 - 28 * v, 8 - 5 * v, 52);
  }
}

function baths(s: StoryStage) {
  const { art, u, t } = s,
    v = motion(s);
  const approach = art === 'nine-long-way',
    board = art === 'w-board',
    face = art === 'w-nose',
    launch = art === 'w-launch';
  const bend = art === 'w-past';
  const tram = approach
    ? -13 + 4.7 * u
    : board
      ? -8.3 + 1.568 * u
      : face
        ? -6.732 + 2.3 * u
        : launch
          ? -4.432 + 3.247 * u
          : !bend
            ? -1.185 + 9.185 * u
            : 8 + 12 * u;
  const track = 2.43;
  const theta = (Math.sign(tram) * Math.max(0, Math.abs(tram) - 11)) / 15;
  const heading = theta / rad;
  const carX = theta === 0 ? tram : 11 * Math.sign(tram) + 15 * sin(theta);
  const carZ = 6.655 + 15 * (cos(theta) - 1);
  const onBoard = (x: number, z: number) =>
    [carX + x * cos(theta) + z * sin(theta), carZ + z * cos(theta) - x * sin(theta)] as const;
  const [boyX, boyZ] = onBoard(2.524, -0.998);
  const [driverX, driverZ] = onBoard(4.311, -0.165);
  const [hookX, hookZ] = onBoard(3.977, -0.827);
  const swell = art === 'w-wave';
  s.put('ninePool', 0, 0, 0);
  s.put('nineBoard', 0, 0, 0);
  // Keep Nim's heels planted solidly on the diving board edge with a subtle board bounce.
  s.put('nineSwimmer', -5.726, 2.928 + 0.008 * sin(t * 2.1), 0, 90, 1, 0);
  const progress = swell ? Math.min(1, 0.338 + 0.762 * u) : 0;
  s.water(0, 0.74, 0, 8.05, 20.1, 90, progress);
  // The two lane ropes ride atop the moving breaking crest.
  const level = (x: number) => 0.828 + storyCrestHeight(progress, x, 8.05, 20.1);
  for (let k = 0; k < 40; k++) {
    const x = -10 + k * 0.5;
    const lo = level(x),
      hi = level(x + 0.5);
    for (const d of side) {
      const z = d * 2.272;
      s.put(k % 6 < 3 ? 'poolWhite' : 'poolAmber', x + 0.25, (lo + hi) / 2, z, 0, 1, 0, Math.atan2(hi - lo, 0.5) / rad);
      rod(s, [x, lo, z], [x + 0.5, hi, z], 0.014, gray);
    }
  }
  if (swell) {
    const crestX = 20.1 * (progress - 0.5);
    const crestH = storyCrestHeight(progress, crestX, 8.05, 20.1);
    if (crestH > 0.22) {
      // Frothy breaking-lip spray riding the advancing wave crest across the pool.
      for (const d of [-1.25, -0.45, 0.45, 1.25]) {
        s.fx(
          'spray',
          crestX + 0.24,
          0.76 + crestH * 0.88,
          d * 2.1,
          0.78,
          Math.min(0.76, crestH * 0.8),
          1.35,
          0.9,
          d * 0.12,
          d + 11
        );
      }
    }
    if (u > 0.46) {
      // Full-width crashing wall breaker as the wave slams into the tiled end wall (x = 10.0).
      const crash = ease(u, 0.46, 0.72) * (1 - ease(u, 0.9, 1));
      for (const d of [-1.5, -0.75, 0, 0.75, 1.5]) {
        s.fx('spray', 9.64, 1.0, d * 2.2, 1.55, crash * 0.92, -2.0, 2.45, d * 0.24, d + 4);
        s.fx('spray', 9.84, 1.42, d * 2.0, 1.15, crash * 0.86, -1.35, 1.95, d * 0.18, d + 15);
        s.fx('mist', 9.78, 1.12, d * 2.0, 1.18, crash * 0.52, -1.0, 0.75, 0, d + 9);
      }
      s.fx('ripple', 9.1, 0.82, 0, 2.6, crash * 0.48, 0, 0, 0, 5);
    }
  }
  for (let k = -3; k <= 3; k++) s.put('nineTiles', k * 4, 0, 4.793);
  s.put('nineViaduct', 0, track, 6.655);
  s.put('nineTram', carX, track + 0.15, carZ, heading);
  const atGlass = (dx: number): Point => {
    const [x, z] = onBoard(2.524 + dx, -1.36);
    return [x, 4.603, z];
  };
  player(s, 'Boy', boyX, 3.685, boyZ, 180 + heading, {
    nod: launch ? -12 - 11 * u : 5,
    left: atGlass(0.119),
    right: atGlass(-0.103),
    wave: true,
  });
  player(s, 'Driver', driverX, 3.193, driverZ, 90 + heading, { turn: 38 });
  s.put('nineCap', hookX, 4.91, hookZ, heading, 1, 18, -12);
  s.put('nineMirror', hookX, 4.55, hookZ, heading - 3);
  if (approach || bend) {
    for (let j = 0; j < 5; j++) {
      const [x, z] = onBoard(-4.57 + 0.821 * j, 0.254 * cos(j * 2.611));
      s.put(j % 2 ? 'ninePorter' : 'nineDaughter', x, 3.196, z, 82 + heading, 0.914 + 0.069 * cos(j));
    }
  }
  docks(s);
  sea(s, 0.112, -14, 52, 15);
  if (!swell && !bend && !launch) port(s, -0.429, -14.769, 1.083);
  if (approach) {
    for (let j = 0; j < 10; j++) s.box(2.963 - j * 0.479, 0.17 + j * 0.248, 9.584, 0.506, 0.311, 2.307, gray);
    s.aim(-5.779, 3.476, 3.814, 19.731 - 4 * v, 28 - 21 * v, 24 - 11 * v, 48);
  }
  if (board) s.aim(-5.433, 3.304, 0, 4.357 - 0.156 * v, -23 + 7 * v, 14, 49);
  if (face) s.aim(boyX, 4.753, 5.561, 0.571 - 0.02 * v, 172 + 10 * v, 0, 56);
  if (launch) {
    // The launchpad and both stages share the gameplay flight clock.
    // The camera tilts from the tram window to track the real acceleration.
    const site = { x: -0.429, y: 0.13, z: -14.769, scale: 2.2, age: v * 3.84, mode: 'flight' as const };
    s.launch(site.x, site.y, site.z, site.scale, site.age, site.mode);
    const { booster, ship } = launchPose(site).rocket;
    const shake = s.reduced ? 0 : 0.033 * sin(t * 44.3) * Math.exp(-28 * (u - 0.635) ** 2);
    const y = (booster.y + ship.y) * 0.5 + 2.98 + shake;
    // The elevated power poles sit just outside the glass. Keep the
    // optical centre clear of them as the moving tram rounds the bend.
    const rise = y - 4.333,
      depth = 3.66 - booster.z;
    const x = (booster.x + ship.x) * 0.5;
    s.aim(x, y, booster.z, Math.hypot(depth, rise), -15, -Math.atan2(rise, depth) / rad, 57 - 23 * v);
  }
  if (swell) s.aim(Math.min(7.85, 20.1 * (progress - 0.5)), 1.18, 0.044, 6.4 - 1.35 * v, 64 - 35 * v, 15 - 6 * v, 46);
  if (bend) s.aim(5.782 + 4.169 * v, 4.679, 4.956, 8.516, 184 + 12 * v, -15, 40);
}

function girlAndFather(s: StoryStage, x: number, z: number, yaw: number, hand: number, height = 0.618, steps = 0) {
  player(s, 'Girl', x, height, z, yaw, {
    stride: steps,
    gain: steps ? 0.754 : 0,
    nod: -26,
    [yaw > 90 ? 'left' : 'right']: [
      x + 0.256 + 0.093 * sin(s.t * 8.281) * hand,
      height + 0.521 + 0.583 * hand,
      z + (yaw > 90 ? -1 : 1) * 0.179 * hand,
    ],
    wave: true,
  });
  const fx = x - 0.707,
    fz = z - 0.092;
  const carry = steps > 0;
  // Attach the suitcase cleanly to the father's left hand when walking so it never floats detached,
  // keeping his forearm clearly outside his coat torso across the full walk twist.
  const lx = fx - 0.39 * cos(yaw * rad) + 0.08 * sin(yaw * rad);
  const lz = fz + 0.39 * sin(yaw * rad) + 0.08 * cos(yaw * rad);
  const ly = height + (carry ? 0.78 + 0.03 * sin(steps * 1.3) : 0.75);
  player(s, 'Father', fx, height, fz, yaw, {
    stride: steps * 0.653,
    gain: steps ? 0.78 : 0,
    turn: hand * 23,
    nod: -14 + 18 * hand,
    left: carry ? [lx, ly, lz] : undefined,
  });
  s.put('nineCase', carry ? lx : fx - 0.44, carry ? ly - 0.42 : height, carry ? lz : fz + 0.02, yaw, 0.829);
}

function may(s: StoryStage, x: number, z: number, scale: number, answer = false) {
  s.put('campaign_bus_may', x, 0.616, z, 0, scale);
  if (!answer) return;
  const { t, u } = s,
    k = scale;
  // Mask the parked route board with the actual moving blind and two lamps.
  s.box(x, 0.616 + 2.297 * k, z + 2.17 * k, 1.572 * k, 0.368 * k, 0.04 * k, dark);
  const blink = 1 - ease(u, 0.775, 0.809) + ease(u, 0.838, 0.882);
  if (u < 0.261) {
    for (let i = 0; i < 8; i++)
      s.box(
        x + (i - 3.5) * 0.113 * k,
        0.616 + (2.292 + 0.117 * ease(u, 0.11, 0.26)) * k,
        z + 2.195 * k,
        0.053 * k,
        0.184 * k,
        0.024 * k,
        glow,
        0.828
      );
  } else {
    const h = 0.012 + 0.132 * blink * ease(u, 0.278, 0.385);
    for (const d of side)
      s.box(
        x + d * 0.324 * k,
        0.616 + (2.295 + 0.008 * sin(t * 2.734)) * k,
        z + 2.195 * k,
        0.257 * k,
        h * k,
        0.041 * k,
        glow,
        1.34
      );
  }
}

function quay(s: StoryStage) {
  const { art, t, u } = s,
    v = motion(s);
  const last = art === 'p-ship',
    wave = art === 'p-wave',
    watch = art === 'p-watch',
    ride = art === 'p-ride',
    school = art === 'p-school';
  const depot = art === 'p-depot';
  s.night(school ? 0.03 : depot ? 0.28 : last ? 0.82 : wave || watch ? 0.3 : 0.5);
  sea(s);
  docks(s);
  for (let k = -1; k <= 1; k++) for (let j = 0; j < 3; j++) s.put('ninePier', k * 10, 0, 5.964 - j * 6);
  if (last) {
    // Years later the last flight clears the harbor. The stack separates
    // at the same instant as the launch in a playable match.
    const site = { x: 1.35, y: 0.13, z: -14.7, scale: 1.74, age: 1.37 + 5.59 * v, mode: 'flight' as const };
    s.launch(site.x, site.y, site.z, site.scale, site.age, site.mode);
    for (let i = 0; i < 8; i++) {
      const x = i * 1.43 - 6.4;
      s.put(i % 2 ? 'nineDaughter' : 'nineFather', x, 0.618, -2.944 + sin(8 * i), 167 + 4 * i);
      s.put('nineCase', x + 0.529, 0.62, -2.958 + sin(8 * i), 11 * i);
    }
    girlAndFather(s, -1.759, 2.114, 167, 0);
    const ship = launchPose(site).rocket.ship;
    const focus = ease(v, 0.04, 0.63);
    const dx = ship.x * focus,
      dz = -2.913 + (ship.z + 2.913) * focus;
    const height = 4.29 + (ship.y - 3.8) * focus;
    const distance = 9.51 - dz;
    s.aim(
      dx,
      height,
      dz,
      Math.hypot(distance, height - 2.17),
      1,
      -Math.atan2(height - 2.17, distance) / rad,
      67 - 14 * focus
    );
  } else if (art === 'p-cranes') {
    for (let i = -1; i <= 1; i++) {
      const x = i * 7.566;
      s.put('gantryCrane', x, 0.616, -2.421, 0, 2.059);
      const dx = x + 2.4 * sin(t * 0.941 + i),
        y = 1.691 + 0.523 * cos(t * 1.889 + i);
      s.box(dx, y, -1.576, 1.38, 1.264, 1.316, ochre);
      s.box(dx, y, -1.573, 1.453, 0.099, 1.369, dark);
      // Trolley travels along the gantry girder directly above the hoist cable.
      s.box(dx, 6.82, -1.576, 0.64, 0.24, 0.48, dark);
      rod(s, [dx, y + 0.548, -1.576], [dx, 6.82, -1.576], 0.056, dark);
    }
    s.aim(-3.721 + 6.113 * v, 3.854, -1.481, 12.977, 40 - 13 * v, 9, 48);
  } else if (depot) {
    // Extend concrete depot apron cleanly beneath all departing bus lanes so no wheels overhang water.
    for (let k = -2; k <= 2; k++) for (let j = -1; j <= 1; j++) s.put('ninePier', k * 10, 0, j * 6);
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const dx = 9.4 * k + 4.333 * u - 1.754;
        const x = dx * cos(j * 0.12);
        s.put(
          j === 0 && k === 0 ? 'campaign_bus_brother' : 'campaign_bus_may',
          x,
          0.612,
          4.6 * j + 0.012 * x * x,
          90 - 1.4 * x,
          1.311
        );
      }
    }
    s.aim(1.06 + v, 1.112, -0.982, 20.5, 31 - 21 * v, 48 - 17 * v, 48);
  } else if (school) {
    s.put('habBlock', -8.745, 0, -5.284, 0, 2.194);
    // Angle May so her open front-side boarding bay welcomes the children cleanly.
    s.put('campaign_bus_may', 1.85, 0.616, -2.05, -26, 1.694);
    s.box(0.55, 1.52, -0.58, 0.26, 1.78, 1.05, glow, 0.28, -26);
    player(s, 'Daughter', -1.881, 0.613, 2.394, 129, { right: [-1.652, 2.015, 2.02], wave: true });
    for (let k = 0; k < 2; k++) {
      const p = ease(u, k * 0.22, 0.72 + k * 0.22);
      const x = -1.464 + p * 1.82,
        z = 1.21 - k * 0.584 - p * 1.62,
        y = 0.613 + 0.34 * ease(p, 0.76, 1);
      player(s, k ? 'Girl' : 'Boy', x, y, z, 134, { stride: p * 11 });
      // Seat school pack snugly against each child's back.
      s.put('nineCase', x - 0.16, y + 0.56, z + 0.14, 134, 0.44);
    }
    s.aim(0.291, 2.147, -0.258, 8.2 - 1.3 * v, 34, 7, 44);
  } else if (watch || ride) {
    // Reverse angle in May's open front vestibule with framed doorway, brass grab rails, and exterior wiper on side glass.
    const move = ride ? ease(u, 0.046, 0.654) : 0;
    for (const d of side) {
      s.box(1.516 * d, 2.271, 0, 0.193, 3.582, 3.079, ochre);
      s.box(d * 1.48, 2.354, 1.453, 0.11, 2.64, 0.14, dark);
      s.box(d * 1.24, 1.68, -0.25, 0.045, 1.65, 0.045, glow, 0.18);
    }
    s.box(0, 3.68, 0.2, 3.24, 0.26, 2.9, dark);
    for (let k = 0; k < 4; k++) s.box(0, 0.668 + 0.187 * k, -0.713 + 0.482 * k, 3.364, 0.189, 0.491, gray);
    if (watch) {
      // Low dash sill and slim wiper blade resting along the right windshield bay, clear of the father and girl.
      s.box(0, 0.96, 1.45, 3.24, 0.42, 0.28, ochre);
      s.box(0.95, 2.35, 1.45, 0.06, 2.64, 0.08, dark);
      rod(s, [0.98, 1.22, 1.5], [1.46, 2.08 + 0.22 * sin(t * 4.4), 1.5], 0.022, dark);
    }
    girlAndFather(s, 0.546, -3.112 + 3.48 * move, 0, watch ? 1 : 0.378, 0.621 + 0.71 * ease(move, 0.56, 1), move * 17);
    s.aim(
      0.067,
      1.74 + 0.34 * move,
      -2.434 + 1.92 * move,
      watch ? 5.65 : 5.35 - 1.05 * v,
      watch ? -8 : 7,
      watch ? 13 : 10.5,
      43
    );
  } else {
    // Give May a slightly offset passing lane and warm headlights illuminating the girl waving in red.
    if (wave) {
      s.put('campaign_bus_may', 1.35, 0.616, -2.55 - 4.2 * (1 - ease(u, 0, 0.879)), -12, 1.651);
      girlAndFather(s, -0.82, 3.121, 152, 1);
      s.aim(-0.22, 2.04, 1.05, 7.25 - 0.5 * v, -28 + 8 * v, 4, 47);
    } else {
      may(s, 0, -2.463, 1.651, true);
      girlAndFather(s, -0.671, 3.121, 177, 1);
      if (art === 'nine-may') s.aim(0, 4.35, 0.989, 4.05 - 1.45 * v, 11 - 10 * v, -6, 36);
    }
  }
}

function gate(s: StoryStage, open: number) {
  for (const d of side) {
    const a = open * 37;
    s.put('nineGate', d * (12 - 6 * cos(a * rad)), 0, -6 * sin(a * rad), d * a);
    s.fx('mist', d * 2.26 * open, 0.893, -1.023, 1.66, 0.7, d * 1.3, 0.56, 0.4, d + 1);
  }
}

function returnOfNine(s: StoryStage) {
  const { art, u, t } = s,
    v = motion(s);
  if (art === 'w-flood') {
    s.night(0.663);
    rails(s);
    s.put('nineTunnel', 0, 0, 0);
    for (let j = 0; j < 9; j++) s.put('nineArch', j * 3.04 - 10.126, 0, 0);
    s.put('nineTram', -1.523 + 4.933 * ease(u, 0, 0.79), 0.149, 0);
    const water = 0.087 + 3.513 * ease(u, 0.264, 1);
    const crest = 11 - 13 * u;
    s.water(0, water, 0, 12, 40, -90, (20 - crest) / 40);
    for (const d of [-1, 0, 1]) {
      s.fx('spray', crest, water + 1.25, d * 2.1, 1.95, 0.96, -2.2, 0.95, d * 0.2, d + 1);
      s.fx('mist', crest + 0.8, water + 0.9, d * 1.9, 1.75, 0.72, -1.5, 0.4, 0, d + 4);
    }
    s.aim(1.435 + 2.3 * v, 1.574 + 1.503 * v, 0, 10.219, 69 + 11 * v, 5, 45);
  } else if (art === 'p-deep' || art === 'w-stripes') {
    const deep = art === 'p-deep';
    s.night(deep ? 0.782 : 0.34);
    // Place the harbor surface above the camera eye in both p-deep (eye y~4.4) and w-stripes
    // (overhead eye y~20) so submergedLens() tints the scene underwater while the camera looks
    // cleanly down at the white lane stripes on the sunken municipal pool floor.
    sea(s, deep ? 8.6 : 28, 0, 72, 62);
    for (let i = 0; i < 17; i++) {
      const x = i * 1.697 - 14.631,
        z = -8.291 - 0.736 * cos(i * 2.184);
      s.put('rockSpire', x, 0, z, i * 18, 0.441 + 0.121 * sin(i));
      for (const d of side) {
        const dx = d * 0.124 * sin(2.871 * t + i);
        rod(s, [x, 0.042, z + 1], [x + dx, 0.845 + 0.312 * cos(i), z + 1.228 * d], 0.032, marine);
      }
    }
    s.put('ninePool', 0, 0, -3.614);
    rails(s, 0, 3.341);
    s.put('nineTram', 2.978, 0.181, 3.341, 0, 1, 0, -1.67);
    s.fx('bubbles', 4.68, 2.604, 3.866, 2.1, 0.92, 0.21, 5.9, 0.3, 2);
    s.fx('bubbles', 2.13, 1.12, 2.92, 1.5, 0.78, -0.47, 4.25, 0.65, 3);
    s.fx('bubbles', -1.2, 0.85, -3.2, 1.6, 0.55, 0.18, 3.8, -0.2, 5);
    if (deep) s.aim(1.332 + 2.145 * v, 1.75, 2.816, 14.2 - 4.2 * v, -39 + 21 * v, 11, 39);
    else s.aim(2.1 - 1.9 * v, 0.62, -1.65, 18.8 + 2.4 * v, 14 - 8 * v, 72 + 8 * v, 42);
  } else if (art === 'w-gate') {
    sea(s, 1.038, 0, 68, 52);
    docks(s);
    gate(s, ease(u));
    const rush = ease(u, 0.12, 0.78);
    for (const d of [-1, 0, 1]) s.fx('spray', d * 1.4, 1.18, 0.6, 1.45, rush * 0.82, d * 0.35, 0.45, 2.4, d + 6);
    s.aim(0, 1.794, 0, 13.713 - 3.563 * v, 12 - 16 * v, 38 - 16 * v, 43);
  } else if (art === 'w-headlights') {
    const y = 3.486 - 3.009 * ease(u, 0.044, 0.944);
    sea(s, y, 0, 76, 58);
    rails(s);
    const x = -5.812 + 5.231 * ease(u, 0, 0.921);
    s.put('nineTram', x, 0.153, 0);
    // Foreground pier edge with watching dock crew seeing the headlights rise through the water.
    s.put('ninePier', 8.2, 0, 4.8);
    s.put('ninePorter', 5.2, 0.62, 3.4, -128, 0.95);
    s.put('nineFather', 6.1, 0.62, 2.3, -116, 0.96);
    for (const d of side) {
      s.fx('glow', x + 5.934, Math.max(y + 0.06, 1.04), d * 0.744, 0.56, 0.85);
      s.fx('spray', x + 4.4, y + 0.08, d * 1.45, 1.25, 0.96, -0.75, 0.95, d * 0.65, d + 1);
      s.fx('mist', x + 3.2, y + 0.15, d * 1.25, 1.15, 0.74, -0.9, 0.3, d * 0.45, d + 5);
    }
    s.aim(x + 4.36, 1.701 + 0.391 * (1 - v), 0.25, 9.2 - 2.0 * v, -74, 46 - 24 * v, 46);
  } else quay(s);
}

function dial(s: StoryStage, x: number, y: number, z: number, k: number, a: number) {
  s.put('nineDial', x, y, z, 0, k);
  for (const r of [0.264, 0.376]) {
    const dir = r > 0.3 ? a : -1.413 + a / 12;
    rod(s, [x, y, z + 0.14 * k], [x + r * k * sin(dir), y + r * k * cos(dir), z + 0.14 * k], k * 0.036, dark);
  }
}

function freight(s: StoryStage) {
  const { art, u, t } = s,
    v = motion(s);
  if (art === 'w-anyone') {
    carriage(s, 0, 0);
    sea(s, 0.982, 0);
    docks(s);
    const back = ease(u, 0.059, 0.734);
    player(s, 'Driver', 3.372, 0.614, -0.117, 90 - 180 * back, {
      turn: -33 * sin(PI * back),
      nod: 8 * back,
      pivot: back,
      offer: ease(u, 0.26, 0.8),
    });
    s.aim(3.172, 1.816, -0.077, 6.432 - 3.896 * v, 89 + 1.004 * v, 0, 34);
  } else if (art === 'w-surge') {
    const leaf = ease(u, 0, 0.28);
    carriage(s, 0, 0, leaf);
    docks(s);
    const flow = ease(u, 0.03, 0.36);
    const sill = 0.981 - 0.343 * ease(u, 0.09, 1);
    const pool = 0.176 + 0.15 * flow;
    s.water(0, sill, 0, 9.47, 2.58);
    // Keep the outer harbor basin calm before the doors open, then build an outward surge clear of the tram side.
    s.water(0, pool, 4.4, 36, 18, 0, flow > 0.04 ? 0.16 + 0.56 * flow : 0);
    if (leaf > 0.08) s.water(0.8, pool, 1.88, 1.48 * leaf, 1.45, 0, 0, sill - pool);
    // Billowing frothy water plumes and droplets right at the sill lip and plunge boil line (z ~ 1.98..2.22).
    if (leaf > 0.08 && flow > 0.02) {
      for (const d of [-1.1, -0.55, 0, 0.55, 1.1]) {
        s.fx(
          'spray',
          0.8 + d * 0.56 * leaf,
          sill - 0.12,
          1.56,
          0.68,
          flow * (1 - 0.32 * u),
          d * 0.42,
          0.48,
          1.45,
          d + 3
        );
        s.fx(
          'spray',
          0.8 + d * 0.74 * leaf,
          pool + 0.12,
          2.04,
          0.96,
          flow * (1 - 0.26 * u),
          d * 0.62,
          1.25,
          1.55,
          d + 8
        );
        s.fx('mist', 0.8 + d * 0.68 * leaf, pool + 0.1, 2.18, 0.82, flow * 0.38, d * 0.3, 0.35, 1.65, d + 12);
      }
      s.fx('ripple', 0.8, pool + 0.04, 2.22, 2.0, flow * 0.34, 0, 0, 0, 4);
    }
    s.aim(0.802, 1.22 - 0.34 * v, 1.42 + 0.35 * v, 5.45 - 1.35 * v, 27 - 8 * v, 15, 38);
  } else {
    const sync = art === 'w-synced',
      ticket = art === 'nine-ticket';
    // Keep the ticket punch housed inside the Number Nine cab interior across w-roll, w-synced, and nine-ticket
    // so it never teleports onto a bare outdoor box.
    s.put('nineCabin', -3.6, -0.45, 0.65);
    s.box(0, 0.764, 0, 1.55, 1.497, 1.15, dark);
    s.put('ninePunch', 0, 1.516, 0);
    s.put('nineFeed', 0, 1.954, 0.192, 0, 1, t * 162);
    const signal = ease(u, 0.42, 0.76);
    if (sync) {
      docks(s);
      sea(s, 0.12, -10, 56, 26);
      s.put('ninePier', -1.0, 0, -5.8);
      s.box(-0.736, 1.671, -5.871, 0.279, 3.314, 0.271, gray);
      dial(s, -0.736, 3.745, -5.871, 1.561, 0.767);
      dial(s, -0.232, 1.706, 0.259, 0.19, -3.48 + 4.247 * signal);
      s.box(0.243, 1.711, 0.237, 0.051, 0.046, 0.037, signal > 0.5 ? jade : dark, signal);
      // Subtle wireless sync pulse linking the station clock to the tram's ticket punch as the hands lock in.
      const pulse = ease(u, 0.38, 0.56) * (1 - ease(u, 0.72, 0.9));
      if (pulse > 0.01) {
        s.fx('arc', -0.736, 3.745, -5.7, 0.04, pulse * 0.65, 0.979, -2.034, 5.937, 3);
        s.fx('glow', 0.243, 1.711, 0.26, 0.16, pulse * 0.9);
      }
      s.aim(-0.143, 2.12 - 0.18 * v, 0.002, 1.62, 24 - 11 * v, -4, 48);
    } else if (ticket) {
      // Punch down first, lift the orange punch bar cleanly clear of the slot, THEN slide the punched ticket out!
      const lift = ease(u, 0.09, 0.24);
      const slide = ease(u, 0.2, 0.78);
      s.put('nineTicket', 0, 1.899, 0.073 + 0.357 * slide);
      s.put('nineTicketHead', 0, 1.974 + 0.118 * lift, 0.266);
      s.aim(-0.011, 1.912, 0.369 + 0.058 * v, 0.76 - 0.24 * v, 8 - 22 * v, 28 + 16 * v, 39);
    } else if (art === 'w-roll') {
      s.put('ninePaperTail', -0.06, 2.034, 0.167, 0, 1, 13 + 9 * sin(t * 9.09));
      s.aim(-0.067 + 0.117 * v, 2.004, 0.153, 0.614 - 0.131 * v, -14 + 23 * v, 0, 38);
    }
  }
}

function turnout(s: StoryStage) {
  const { u, art } = s,
    v = motion(s);
  const fleet = [
    ['unit:aurelia:skimmer', 1.48, 0.13],
    ['campaign_bike_blue_0', 1.14, 0],
    ['unit:ironbloom:towrig', 1.81, 0],
    ['unit:rustborn:scout', 2.38, 0],
    ['unit:chitin:scout', 1.82, 0.17],
  ] as const;
  sea(s);
  docks(s);
  for (let j = -1; j <= 1; j++) s.put('ninePier', j * 10, 0, 0);
  if (art === 'w-vehicles')
    for (let k = 0; k < fleet.length; k++) {
      const x = (k - 2) * 3.271;
      const [model, scale, lift] = fleet[k];
      s.put(model, x, 0.617 + lift + (k === 0 ? 0.06 * sin(3.48 * s.t) : 0), 0.02 * x * x, -3 * x, scale);
    }
  if (art === 'w-vehicles') {
    // Looking back out of the very doorway where the boy boarded.
    s.put('nineCabin', 0.834, 0.025, 12.612, 180);
    for (const d of side) s.put('nineDoor', d * 1.212, 0.025, 11.187, 180);
    s.aim(0, 1.442, 0, 12.124 - 0.197 * v, 0, 2.6, 47);
  } else if (art === 'w-rubbing') {
    // A separate insert on the rubbing desk, away from the bike's bars.
    s.put('nineDesk', -3.309, 2.45, -0.711);
    s.put('nineTicket', -3.309, 2.479, -0.711, 11);
    const x = -3.5 + 0.396 * u;
    const z = -0.704 + 0.043 * sin(s.t * 21);
    s.put('ninePencil', x, 2.485, z, 49.7, 1, 47.8);
    player(s, 'Signal', -2.735 + 0.281 * u, 1.376, -0.376, -91, {
      turn: 14,
      nod: 36,
      bend: 17,
      left: [x + 0.185, 2.632, z + 0.09],
    });
    s.aim(-3.322 - 0.131 * v, 2.494, -0.706, 0.688 - 0.346 * ease(v, 0.41, 1), -4 + 23 * v, 48 + 18 * v, 39);
  }
}

// Both Venn's archive and the launch memory share the same branch,
// seat and pendulum. Wrist points lie on the ropes even at the apex.
export function kiteSwing(s: StoryStage, x: number, floor: number, pivotZ: number, angle: number, scale = 1) {
  const y = floor + (3.486 - 2.452 * cos(angle)) * scale;
  const z = pivotZ + 2.452 * scale * sin(angle);
  s.put('kiteRainTree', x, floor, pivotZ, 0, scale);
  s.put('kiteSeat', x, y, z, 0, scale);
  for (const d of side) s.put('kiteRope', x + d * 0.316 * scale, y, z, 0, scale, -angle / rad);
  const grip = (d: number): Point => [
    x + d * 0.316 * scale,
    y + 0.424 * scale * cos(angle),
    z - 0.424 * scale * sin(angle),
  ];
  player(s, 'Girl', x, y - 0.209 * scale, z, 0, {
    scale,
    seat: true,
    nod: 14 * sin(angle),
    left: grip(-1),
    right: grip(1),
  });
  return { x, y, z };
}

function kite(s: StoryStage) {
  const { art, u, t } = s,
    v = motion(s);
  const swing = art === 'w-swing';
  const rise = swing ? 11 + 2 * u : 0.938 + 8.606 * u * u;
  sea(s);
  docks(s);
  // Kite is the first unbroken district to lift. The later fracture
  // exposes this same crust with buried utility lines hanging below it.
  s.put('zFilm_fragment', 0, rise, 0, 0, 2);
  s.box(0, rise, 0, 15.95, 0.083, 11.97, [0.233, 0.38, 0.221]);
  const row = ['orchardHouse', 'rowHouses', 'courtyardVilla', 'orchardHouse', 'skyGardenTerrace'];
  for (let k = -2; k <= 2; k++) {
    const x = k * 2.924;
    s.put(row[k + 2], x, rise + 0.062, -3.675, k * 3, 1.217);
    s.put('civicHedge', x + 1.103, rise + 0.061, -1.373, 90, 0.961);
    s.put(k % 2 ? 'spBlossomTree' : 'treeCluster', x - 0.864, rise + 0.052, -1.492, k * 47, 0.887);
    s.box(x, rise + 0.05, -1.595, 0.756, 0.024, 1.651, gray);
    if (!swing) {
      const f = (t * 0.481 + k * 1.255 + 6) % 1;
      s.put('rockCrag', k * 2.72, rise - 0.912 - 8.124 * f * f, 5.508, f * 170, 0.137 + 0.11 * cos(k), f * 125);
      s.fx('dust', x, rise - 0.31, 5.679, 1.63, 1 - v * 0.63, 0, -1.421, 0.433, k + 2);
      if (k % 2 === 0) s.fx('sparks', x, rise - 0.861, 5.451, 0.757, 1 - v, 0, -1.1, 0.258, k + 2);
    }
  }
  s.box(0, rise + 0.053, -0.252, 15.965, 0.029, 1.357, gray);
  for (const d of side) {
    s.put('spPergolaBench', d * 4.917, rise + 0.06, 0.978, 180, 1.154);
    s.put('spArtNouveauLamp', d * 6.76, rise + 0.037, 0.621, 180, 1.286);
    s.put('spTerracedPlanter', d * 6.227, rise + 0.042, 4.601, 0, 1.26);
    for (let i = 0; i < 7; i++)
      s.put('plumeGrass', d * (1.869 + 0.612 * i), rise + 0.04, 4.976 + sin(i) * 0.213, i * 33, 0.862);
  }
  for (let j = -12; j <= 12; j++) s.box(j * 0.539, rise + 0.508, 5.736, 0.234, 1, 0.114, salt);
  s.box(0, rise + 0.651, 5.669, 13.54, 0.108, 0.109, salt);
  const { y, z } = kiteSwing(s, 0, rise, 1.719, 0.558 * sin(t * 2.001));
  if (swing) {
    s.aim(0.05, y + 0.45, z, 3.65 - 0.65 * v, -18 - 14 * v, 5 + 3 * v, 43);
  } else s.aim(0, rise + 0.24, 0, 23.1 + 2.412 * v, 27 - 19 * v, 23 - 30 * v, 42);
}

function stamps(s: StoryStage) {
  const { art, u } = s,
    v = motion(s);
  s.box(0, 0.472, 0, 7, 0.914, 3.964, gray);
  if (art === 'w-stamped') {
    const hit = ease(u, 0.421, 0.529);
    const open = 1 - hit + ease(u, 0.571, 0.736);
    const reveal = ease(v, 0.606, 0.932);
    s.put('singularity_core', 0.864, 0.935, -0.868, s.t * 6, 1.386);
    for (const d of side) {
      s.put('ibFilm_block', d * 6.47, 0.024, -7.93, d * 12, 1.51);
      s.put('building:ironbloom:factory', d * 6.42, 0.02, -4.18, 0, 1.19);
      s.put('habBlock', d * 3.9, 0, -12.48, 18, 2.33);
      s.put('streetLamp', d * 2.146, 0.94, -1.591, 180, 1.12);
    }
    s.put('ninePress', 0, 1.41, 0.821);
    s.put('kiteCase', 0, 1.41, 0.821);
    s.put('nineDie', 0, 1.41 + 0.33 * open, 0.821);
    if (hit >= 1) s.put('nineSeal', 0, 1.411, 0.821);
    s.fx('sparks', 0.005, 1.431, 0.947, 0.302, ease(u, 0.514, 0.529) * (1 - ease(u, 0.53, 0.6)), 0.216, 0.051, 0.177);
    // The operator is outside the insert. Follow the stamp directly from
    // the crosshead to the matching freight mark, visible once it lifts.
    const frame = ease(v, 0.053, 0.43);
    s.aim(
      0.33 * (1 - frame),
      1.571 + 0.81 * (1 - frame) - 0.163 * reveal,
      0.534 - 0.96 * (1 - frame) + 0.302 * reveal,
      2.727 + 2.035 * (1 - frame) - 0.918 * v - 1.289 * reveal,
      -49 + 32 * frame + 26 * v,
      15 + 23 * reveal,
      42
    );
  } else if (art === 'w-address') {
    s.put('ninePunch', 0.922, 0.94, -0.491, -27);
    s.box(0, 0.945, 0, 1.807, 0.026, 1.314, [0.771, 0.612, 0.354]);
    for (let i = -3; i <= 3; i++) {
      s.box(i * 0.214, 0.962, 0, 0.015, 0.007, 1.278, gray);
      s.box(0, 0.961, 0.151 * i, 1.754, 0.008, 0.013, gray);
    }
    s.put('nineTicket', 0, 0.978, 0, 0, 1.22);
    // Resting drafting pencil beside the ticket and warm backlight gleaming cleanly through each punched hole in turn.
    s.put('ninePencil', 0.34, 0.992, -0.18, 34, 1.05, 86);
    for (let i = 0; i < 8; i++) {
      if (u > 0.075 * (i + 1)) {
        const hx = -0.117 + i * 0.05;
        s.fx('glow', hx, 0.992, 0.035, 0.042, 0.85);
      }
    }
    s.aim(-0.04 + 0.18 * v, 0.984, 0.035, 0.82 - 0.11 * v, 4 + 10 * v, 62, 37);
  }
}

function answer(s: StoryStage) {
  const { art, t } = s,
    v = motion(s);
  if (art === 'w-carry' || (art === 'w-vesper' && t < 3.148)) {
    docks(s);
    sea(s);
    s.put('nineTram', 0, 0, 0);
    s.put('megaTower', 2.245, 0, -6.819, 14, 1.542);
    s.put('megaTower', 8.216, 0, -5.831, 19, 1.379);
    for (let i = 0; i < 9; i++) {
      const x = 3.678 + 0.651 * i + t * 0.754;
      for (const d of side)
        rod(
          s,
          [x, 6.418 + 0.169 * i, -4.369 - i * 0.22],
          [x + 0.194 * d, 6.419 + 0.169 * i + 0.116 * sin(t * 12 + i), -4.368 - i * 0.22],
          0.035,
          dark
        );
    }
    const bellTime = s.time - 7.611;
    const strike = (offset: number) => Math.exp(-62 * (bellTime - offset) ** 2);
    const swingAct = Math.min(1, strike(0) + strike(0.736));
    // Stationary roof bracket + striker hammer cocked at +18 deg and swinging to -7.5 deg
    // so its gold mallet face strikes the bronze bell sound bow squarely at (4.471, 3.419, 0.558).
    s.box(4.202, 3.246, 0.558, 0.088, 0.056, 0.078, dark);
    s.put('nineBellHammer', 4.202, 3.258, 0.558, 0, 1, 0, 18 - 25.5 * swingAct);
    const pan = art === 'w-carry' ? v : 1;
    s.aim(4.514, 3.567, 0.521, 1.123 + 0.424 * pan, 22 - 21 * pan, -7 - 4 * pan, 37);
  } else if (art === 'w-vesper') {
    // Keep the planet whole. The campaign's orbital map is a later era.
    s.night(1);
    s.put('zFilm_field', 0, 30, -12, 0, 0.75);
    const pull = ease(v, 0.452, 1);
    s.planet(0, 30, 0, -14 + 9 * pull, 4.906, 23, -11);
    s.aim(0, 32.428 - 3.04 * pull, 0, 9.687 + 8.93 * pull, 0, 3, 42);
  }
}

function mineral(s: StoryStage, x: number, y: number, z: number, white: boolean, k: number) {
  s.put(white ? 'voltaic' : 'viridian', x, y, z, x * 103, k * (white ? 0.35 : 0.395));
  if (white) s.fx('glow', x, y + k * 0.33, z, 0.29 * k, 0.64);
}

function whiteLine(s: StoryStage) {
  const { art, u, t } = s,
    v = motion(s);
  if (art === 'w-drain') {
    const water = 2.339 - 1.661 * u;
    sea(s, water, 0, 52, 45);
    docks(s);
    gate(s, 0.723 + 0.248 * u);
    for (const d of side) {
      s.fx('mist', d * 2.15, water, 1.2, 2.04, 0.83, d * 0.28, 0.14, 4.6, d + 1);
      s.fx('spray', d * 2.24, water, 0, 1.6, 0.75, d * 0.6, 0.12, 3.25, d + 1);
    }
    s.aim(0, 1.323, 0, 23.459 - 4.731 * v, 27 - 24 * v, 68 - 15 * v, 42);
  } else if (art === 'w-vein') {
    rails(s);
    s.put('nineTram', 5.684 + 1.81 * u, 0.154, 0);
    for (let i = 0; i < 24; i++) mineral(s, i * 0.335 - 4.26, 0.043, 1.406, i < 2 + 20 * u, 0.561);
    s.aim(-2.939 + 5.989 * v, 0.371, 1.382, 3.222, 36 - 24 * v, 10, 39);
  } else if (art === 'w-human') {
    sea(s);
    docks(s);
    s.put('ninePier', 0, 0, 3.097);
    s.box(0, 1.334, 0.503, 9.272, 0.099, 0.133, ochre);
    for (const d of side) s.box(d * 1.425, 0.969, 0.5, 0.059, 0.771, 0.07, gray);
    s.put('nineBell', 0, 1.631, 0.512, 0, 1.014, 180);
    s.put('nineBellFlowers', 0, 1.56, 0.51, 3 * sin(t * 1.6), 1.05, 0, 2.5 * sin(t * 2.1));
    s.aim(0, 1.69, 0.591, 1.05 + 1.25 * v, 13 - 26 * v, 9, 37);
  } else if (art === 'p-work') {
    sea(s);
    docks(s);
    s.box(0, 4.744, 1.069, 4.642, 0.414, 3.924, dark);
    s.box(0, 5.549, 0.015, 3.437, 0.275, 0.961, ochre);
    s.box(0.18, 5.71, 0.12, 1.2, 0.05, 0.34, glow, 0.45);
    s.put('automatedDockCrane', -1.72, 0.05, -5.65, 31, 2);
    for (const d of side) s.box(1.296 * d, 6.351, -0.19, 0.092, 2.811, 0.162, gray, 0, 0, 0, 5 * d);
    const tilt = 19 * sin(t * 1.4);
    s.put('nineLever', 0.489, 5.661, 0.098, 0, 1, 0, tilt);
    player(s, 'Signal', 0.235, 4.952, -0.354, 5, {
      nod: 10,
      turn: -16 + 16 * v,
      bend: 9,
      right: [0.489 - 0.406 * sin(tilt * rad), 5.661 + 0.406 * cos(tilt * rad), 0.089],
    });
    s.aim(0.217, 6.26, 0, 2.25, 14 - 22 * v, 6, 42);
  } else if (art === 'w-glass-veins') {
    for (const d of side) s.put('rockSpire', d * 3.413, 0, -2.32, 12, 2.169);
    for (let i = 0; i < 13; i++) s.put('viridian', 2.891 * cos(i), 0.059, 1.42 * sin(i) - 1.306, i * 38, 0.764);
    s.put('unit:glassbone:engineer', 0, 0.116, 0, 18 - 21 * u, 2.131);
    for (const d of side)
      for (let i = 0; i < 4; i++) {
        rod(
          s,
          [d * 0.417, 0.474 + 0.175 * i, 0.213],
          [d * 0.086, 0.603 + 0.181 * i, 0.724],
          0.041,
          jade,
          0.349 + 0.315 * sin(t * 3)
        );
      }
    s.aim(0, 1.219 - 0.72 * v, 0.191, 3.585 + 1.441 * v, 26 - 37 * v, 9, 41);
  }
}

function signalman(s: StoryStage) {
  const { art, u } = s,
    v = motion(s);
  const plug = art === 'w-contact',
    frozen = art === 'w-thought';
  const pose = art === 'p-signal' ? ease(u, 0.033, 0.517) : plug ? 0 : 1;
  const h = frozen ? 1.897 : 0.172;
  docks(s);
  for (let j = -4; j <= 4; j++) {
    s.box(j * 0.549, h - 0.154, -2.77, 0.294, 0.018, 2.848, salt);
    if (frozen) s.box(j * 0.147, h - 0.026, 0, 0.08, 0.05, 1.706, gray);
  }
  if (frozen) {
    // Structural steel deck side beams and support girders so the bridge grate never floats in empty sky.
    for (const d of side) {
      s.box(0, h - 0.055, d * 0.92, 2.2, 0.14, 0.16, dark);
      s.box(d * 0.85, h - 0.06, 0, 0.14, 0.16, 1.9, gray);
      s.box(d * 0.95, h - 1.1, d * 0.9, 0.22, 2.1, 0.22, dark);
    }
  }
  if (!frozen) s.box(0, h - 0.093, 0, 1.223, 0.184, 1.032, gray);
  const y = h + 0.217 * (plug ? 1 - ease(u, 0.091, 0.578) : 0);
  const handPos: Point = [-0.414 - 0.223 * sin(pose * PI), h + 0.823 + 0.792 * pose, 0.194];
  player(s, 'Signal', 0, h, 0, 0, {
    left: handPos,
    wave: true,
  });
  rod(s, [0.154, h + 0.433, 0], [0.421, y + 0.135, 0.248], 0.063, dark);
  s.put('ninePowerPlug', 0.421, y + 0.03, 0.248, 0, 1.15);
  if (plug && u > 0.52)
    s.fx('sparks', 0.421, h + 0.03, 0.248, 0.42, ease(u, 0.52, 0.68) * (1 - ease(u, 0.82, 1)), 0, 0.2, 0.15);
  const white = art === 'p-signal' ? ease(u, 0.29, 1) : plug ? 0 : 1;
  // Anchor creeping white crystal encrustations directly along the Signalman's actual leg, coat flank,
  // shoulder socket, and raised left arm so no crystal ever floats detached in empty air.
  const bodyAnchors: Point[] = [
    [-0.12, h + 0.16, 0.04],
    [-0.13, h + 0.48, 0.05],
    [-0.17, h + 0.82, 0.07],
    [-0.21, h + 1.12, 0.06],
    [-0.23, h + 1.35, 0.04],
    [
      -0.23 + (handPos[0] + 0.23) * 0.48,
      h + 1.35 + (handPos[1] - (h + 1.35)) * 0.48 - 0.05,
      0.04 + (handPos[2] - 0.04) * 0.48,
    ],
    [
      -0.23 + (handPos[0] + 0.23) * 0.84,
      h + 1.35 + (handPos[1] - (h + 1.35)) * 0.84,
      0.04 + (handPos[2] - 0.04) * 0.84,
    ],
  ];
  for (let i = -3; i <= 3; i++) {
    mineral(s, i * 0.213, h - 0.113, 0.219, white > 0.427 + i * 0.114, 0.545);
    if (white > 0.42 + (i + 3) * 0.085) {
      const [cx, cy, cz] = bodyAnchors[i + 3];
      mineral(s, cx, cy, cz, true, 0.28);
    }
  }
  s.put('nineRadioBox', 0.155, h + 1.291, 0.165, 0, 1);
  for (let k = 0; k < 5; k++) {
    s.box(0.094 + 0.028 * k, h + 1.363, 0.216, 0.018, 0.022 + 0.008 * k, 0.012, k < 3 ? glow : gray, 0.85);
  }
  if (plug) s.aim(0.327, h + 0.169, 0.173, 1.223 - 0.325 * v, -22, 16, 34);
  if (art === 'p-signal') s.aim(-0.156, h + 1.278, 0, 3.877 - 1.752 * v, 31 - 11 * v, 6 - 12 * v, 38);
  if (art === 'w-syllable') s.aim(0.13, h + 1.33, 0.207, 0.78 - 0.08 * v, -14 + 16 * v, 2, 38);
  if (frozen) s.aim(0.077, h + 0.301, 0.191, 2.091 - 0.29 * v, 27 - 35 * v, -39, 45);
}

function survey(s: StoryStage) {
  const { art, u } = s,
    v = motion(s);
  if (art === 'w-twelve') {
    s.put('unit:rustborn:scout', -2.35, 0.002, -2.65, 32, 1.82);
    sea(s, 0.111, -11.831, 48, 17);
    docks(s);
    s.put('nineSurveyBoard', 0, 0, 0);
    const stroke = ease(u, 0.38, 0.72);
    for (let k = 0; k < 12; k++) {
      const w = k % 4 === 3 ? 0.145 : 0.09;
      if (k < 11) s.box(0.085, 1.365 + 0.021 * k, 0.072, w, 0.008, 0.008, salt, 0.15);
      else if (stroke > 0.04) {
        const curW = w * stroke;
        s.box(0.085 - w / 2 + curW / 2, 1.365 + 0.021 * 11, 0.072, curW, 0.009, 0.009, salt, 0.35);
      }
    }
    // Surveyor holds a real chalk stylus against the tally plate and draws the 12th mark in view,
    // lit cleanly so his face, hand, chalk, board, and survey truck all read unmistakably.
    const tipX = 0.085 - 0.072 + 0.145 * stroke;
    const tipY = 1.365 + 0.021 * 11;
    const grip: Point = [tipX + 0.055, tipY + 0.015, 0.185];
    player(s, 'Signal', 0.68, 0.14, 0.56, -72, {
      nod: 12,
      turn: -6,
      left: grip,
    });
    s.put('nineChalk', grip[0], grip[1], grip[2], -22, 1.1, 0, 0);
    s.aim(0.14, 1.5, 0.16, 2.55 - 1.48 * ease(v), 18 - 10 * v, 7, 36);
  } else if (art === 'w-pentad') {
    sea(s, 0.132, 0, 64, 54);
    s.put('core_socket_ring', 0, 0.16, 0, 0, 4.911);
    for (let i = 0; i < 5; i++) {
      const a = 72 * i;
      const x = sin(a * rad),
        z = cos(a * rad);
      s.box(x * 12, 0.451, z * 12, 2.016, 0.539, 19.295, gray, 0, a);
      for (const d of side)
        s.box(x * 12 + d * 0.601 * z, 0.761, z * 12 - d * 0.601 * x, 0.127, 0.126, 19.31, glow, 0.526, a);
      s.put('nineBell', x * 2.839, 1.248, z * 2.839, a, 6.128);
    }
    s.aim(0, 0.876, 0, 30.281 - 8.015 * v, 12 + 23 * v, 59 - 24 * v, 47);
  } else if (art === 'w-undercity') {
    s.night(0.72);
    for (let i = 0; i < 4; i++) s.put('core_socket_ring', 0, 0.261 * i, 0, i * 23, 7.635 - i * 1.337);
    for (let j = 0; j < 10; j++) {
      const a = (j * PI) / 5;
      s.put('rockSpire', 10.117 * cos(a), 0, 10.117 * sin(a), 33 * j, 1.728);
      s.box(6.355 * cos(a), 1.157, 6.355 * sin(a), 0.22, 1.353, 0.246, glow, 0.642);
    }
    s.aim(0, 0.926, 0.08, 21.647 - 5.426 * v, 41 * v, 66 - 18 * v, 44);
  } else if (art === 'w-claims') {
    s.night(0.55);
    // Illuminated Pentad war-room tactical table with central core ring, five faction district beacons,
    // and an encroaching white crystalline frontier advancing across the map grid.
    s.box(0, 0.64, 0, 3.65, 0.18, 3.65, dark);
    s.box(0, 0.75, 0, 3.42, 0.04, 3.42, [0.09, 0.14, 0.19]);
    s.put('core_socket_ring', 0, 0.78, 0, 0, 0.28);
    s.fx('glow', 0, 0.85, 0, 0.36, 0.32);
    for (let j = -5; j <= 5; j++) {
      s.box(j * 0.28, 0.774, 0, 0.011, 0.008, 3.16, gray);
      s.box(0, 0.776, j * 0.28, 3.16, 0.008, 0.011, gray);
    }
    const markers = [ochre, [0.194, 0.617, 1], [0.831, 0.199, 0.944], glow, red];
    const emblems = [
      'building:ironbloom:yard',
      'building:glassbone:yard',
      'building:chitin:yard',
      'building:aurelia:yard',
      'building:rustborn:yard',
    ];
    for (let j = 0; j < 5; j++) {
      const a = j * 1.257;
      const x = 1.12 * sin(a),
        z = 1.12 * cos(a);
      const drop = ease(u, 0.08 * j, 0.08 * j + 0.34);
      s.box(x, 0.78, z, 0.52, 0.025, 0.52, gray);
      s.box(x, 0.798, z, 0.44, 0.014, 0.44, markers[j], 0.45 * drop);
      s.put(emblems[j], x, 0.81 + 0.85 * (1 - drop), z, a / rad + 180, 0.09);
      rod(s, [x * 0.32, 0.79, z * 0.32], [x * 0.78, 0.79, z * 0.78], 0.018, markers[j], 0.6 * drop);
      s.box(1.42 - 1.38 * u, 0.816, (j - 2) * 0.591, 0.045, 0.018, 0.612, salt, 0.65);
    }
    s.aim(0, 0.95, 0, 4.75 + 0.45 * v, 17 - 21 * v, 56 - 16 * v, 41);
  }
}

export function prologue(s: StoryStage) {
  switch (s.id) {
    case 'of-01-red-bathing-cap':
      if (s.art === 'nine-long-way') baths(s);
      else if (s.index < 5) departure(s);
      else inside(s);
      break;
    case 'of-02-municipal-pool':
      baths(s);
      break;
    case 'of-03-second-circuit':
      returnOfNine(s);
      break;
    case 'of-04-anyone-for-the-baths':
      freight(s);
      break;
    case 'of-05-five-waiting-vehicles':
      if (s.art === 'w-vehicles' || s.art === 'w-rubbing') turnout(s);
      else if (s.art === 'w-kite' || s.art === 'w-swing') kite(s);
      else stamps(s);
      break;
    case 'of-06-intact-vesper-two-notes':
      answer(s);
      break;
    case 'twelve-days':
      if (s.index < 5) whiteLine(s);
      else if (s.index < 9) signalman(s);
      else survey(s);
      break;
  }
}
