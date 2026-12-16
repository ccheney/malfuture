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
      0.11 + 0.142 * lift - (p.seat ? 0.056 : 0),
      p.seat ? 0.439 : 0.341 * (lift > 0 ? reach : (walk * d * 2 * Math.asin(sin(step))) / PI),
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
  const follow = art === 'w-boarding' ? ease(u, 0.42, 1) : 0;
  player(s, 'Mother', motherX + 0.146 * follow, 0.762, z + 0.225 - 1.378 * follow, 90 + 90 * follow, {
    stride: motherX * 4.605 + 6.12 * follow,
    gain: halt + sin(follow * PI),
    nod: grab ? 24 * pull : 1,
    bend: grab ? 16 * sin(PI * ease(u, 0, 0.536)) : 0,
    right: catchHood ? [x - 0.249 - 0.282 * (1 - ease(u, 0, 0.196)), 1.848, z + 0.107] : undefined,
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
  if (start) s.aim(x + 2.315, 2.017, 0.748, 10.982 - 3.34 * v, 17 - 21 * v, 7 - 2 * v, 49);
  if (chase) s.aim(x + 0.21, 1.526, 1.743, 2.197 - 0.318 * v, -31 - 12 * v, 9, 46);
  if (grab) s.aim(x - 0.194, 1.781, 1.889, 2.112 - 0.516 * v, 9 + 13 * v, 7, 42);
  if (brake) {
    if (u < 0.424) s.aim(px - 0.33, 2.089, -0.124, 1.231, 2 + 23 * v, 4, 51);
    else s.aim(4.662 + 0.294 * tram, 1.992, 1.543, 10.456 - 3 * v, -34, 11, 49);
  }
  if (art === 'w-boarding') {
    port(s, 1.017, -13.88, 1.225);
    // Begin on the orbital terminal silhouetted between towers. Tilt to
    // platform level only after the car has reversed and the leaves part.
    const down = ease(v, 0.21, 0.904);
    s.aim(3.04, 4.494 - 2.827 * down, 1.089, 11.758 - 7.628 * down, -5 - 8 * down, -6 + 12 * down, 54);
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
  s.put('nineFather', -0.869, 0.614, -0.353, 32, 0.932);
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
  const boyX = audience ? 0.798 + 0.593 * u : chair ? 1.391 + 1.231 * u : 2.622;
  player(s, 'Boy', boyX, 0.614, -0.118, 90, {
    stride: boyX * 5.121,
    gain: chair || audience ? 0.82 : 0,
    nod: answer ? -21 + 5 * sin(7 * s.t) : 9,
    turn: answer ? 7 : chair ? 0 : 42,
  });
  player(s, 'Mother', 0.554, 0.615, 0.358, 91, { nod: 11, turn: 32 * sin(u * PI) });
  const lower = chair ? ease(u, 0.03, 0.881) : audience ? 0 : 1;
  const chairY = 1.913 - 1.293 * lower;
  s.put('nineChair', -0.237, chairY, 0.471, 62, 0.876, 0, 11 * (1 - lower));
  player(s, 'Porter', -0.296, 0.615, -0.117, 8, {
    nod: -17 + 43 * lower,
    bend: lower * 24,
    left: [-0.432, chairY + 0.407 + 0.369 * lower, 0.316],
    right: [-0.113, chairY + 0.341 + 0.316 * lower, 0.323],
  });
  const hook = mirror ? ease(u, 0.045, 0.756) : 0;
  const cap: Point = [2.856 + 1.094 * hook, 1.113 + 0.904 * hook + 0.296 * sin(PI * hook), -0.91 - 0.027 * hook];
  s.put('nineCap', ...cap, hook * 63, 1, 0, -19 * hook);
  s.put('nineMirror', 3.977, 1.97, -0.827, 165);
  s.box(3.977, 2.605, -0.827, 0.035, 0.446, 0.041, ochre);
  s.box(3.975, 1.997, -0.893, 0.034, 0.034, 0.149, ochre);
  const talk = answer ? ease(u, 0, 0.43) : 0;
  const reach = mirror ? 1 - ease(hook, 0, 0.418) : 0;
  player(s, 'Driver', 3.468 + 0.121 * hook, 0.614, -0.268, mirror ? -112 - 78 * hook : -94, {
    turn: 12 - 24 * talk,
    nod: 18 + 7 * talk + 17 * reach + 3 * sin(s.t * 4),
    bend: 54 * reach + (mirror ? 9 : talk * 12),
    left: mirror
      ? [cap[0], cap[1] + 0.07, cap[2] + 0.073 + 0.246 * ease(u, 0.759, 0.951)]
      : [3.065 - 0.109 * talk, 1.584 + 0.249 * talk, -0.514],
  });
  if (audience) s.aim(0.842, 1.593, 0.022, 1.658 + 0.296 * v, -87 + 7 * v, 5, 56);
  if (chair) s.aim(-0.051, 1.861 - 0.441 * v, 0.166, 2.017 - 0.247 * v, 82 + 12 * v, 4, 56);
  if (art === 'nine-empty-seat') s.aim(2.831, 1.187 + 0.039 * v, -0.896, 0.814 - 0.24 * v, -24, 22 - 9 * v, 37);
  if (answer) s.aim(2.981, 1.872, -0.248, 1.447 + 0.046 * v, 3 + 7 * v, 5, 49);
  if (mirror)
    s.aim(
      2.981 + 0.964 * hook,
      1.221 + 0.889 * hook + 0.177 * sin(PI * hook),
      -0.774,
      0.553 + 0.174 * hook,
      197 - 21 * v,
      21 - 10 * v,
      56
    );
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
  s.put('nineSwimmer', -5.726, 2.928, 0, 90, 1, 1.53 * sin(t * 1.412));
  const progress = swell ? Math.min(1, 0.338 + 0.762 * u) : 0;
  s.water(0, 0.74, 0, 8.05, 20.1, 90, progress);
  // The two lane ropes ride the same moving crest as the water vertices.
  const level = (x: number) => 0.774 + storyCrestHeight(progress, x, 8.05, 20.1);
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
  if (swell && u > 0.669) {
    const crash = ease(u, 0.669, 0.81) * (1 - ease(u, 0.9, 1));
    for (const d of [-1, 0, 1]) s.fx('spray', 9.57, 0.84, d * 2.16, 1.46, crash, -1.1, 0.75, 0.1, d + 2);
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
  s.put('nineCap', hookX, 4.67, hookZ, heading);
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
    s.aim(-5.779, 3.476, 3.814, 19.731 - 4 * v, 28 - 21 * v, 19 - 12 * v, 48);
  }
  if (board) s.aim(-5.433, 3.304, 0, 4.357 - 0.156 * v, -23 + 7 * v, 14, 49);
  if (face) s.aim(boyX, 4.753, 5.561, 0.571 - 0.02 * v, 166 + 18 * v, 0, 57);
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
  if (swell) s.aim(20.1 * (progress - 0.5), 1.113, 0.044, 6.3 - 1.63 * v, 64 - 33 * v, 16 - 8 * v, 46);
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
  player(s, 'Father', x - 0.707, height, z - 0.092, yaw, {
    stride: steps * 0.653,
    gain: steps ? 0.78 : 0,
    turn: hand * 23,
    nod: -14 + 18 * hand,
  });
  s.put('nineCase', x - 1.123, height + 0.213, z - 0.088, 0, 0.829);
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
  s.night(school ? 0.075 : depot ? 0.294 : 0.611);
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
      const dx = x + 2.871 * sin(t * 0.941 + i),
        y = 1.691 + 0.523 * cos(t * 1.889 + i);
      s.box(dx, y, -1.576, 1.38, 1.264, 1.316, ochre);
      s.box(dx, y, -1.573, 1.453, 0.099, 1.369, dark);
      rod(s, [dx, y + 0.548, -1.576], [x, 6.91, -1.576], 0.064, dark);
    }
    s.aim(-3.721 + 6.113 * v, 3.854, -1.481, 12.977, 40 - 13 * v, 9, 48);
  } else if (depot) {
    for (let j = -1; j <= 1; j++) {
      for (let k = -1; k <= 1; k++) {
        const dx = 7.881 * k + 4.333 * u - 1.754;
        const x = dx * cos(j * 0.153);
        s.put(
          j === 0 && k === 0 ? 'campaign_bus_brother' : 'campaign_bus_may',
          x,
          0.612,
          4.112 * j + 0.015 * x * x,
          90 - 1.614 * x,
          1.311
        );
      }
    }
    s.aim(1.06 + v, 1.112, -0.982, 19.991, 31 - 21 * v, 48 - 17 * v, 48);
  } else if (school) {
    s.put('habBlock', -8.745, 0, -5.284, 0, 2.194);
    may(s, 1.792, -2.12, 1.694);
    player(s, 'Daughter', -1.881, 0.613, 2.394, 129, { right: [-1.652, 2.015, 2.02], wave: true });
    for (let k = 0; k < 2; k++) {
      const p = ease(u, k * 0.237, 0.772 + k * 0.219);
      const x = -1.464 + p * 1.756,
        z = 1.21 - k * 0.584 - p * 2.059,
        y = 0.613 + 0.421 * ease(p, 0.71, 1);
      player(s, k ? 'Girl' : 'Boy', x, y, z, 141, { stride: p * 11 });
      s.put('nineCase', x - 0.084, y + 0.495, z + 0.111, -38, 0.578);
    }
    s.aim(0.291, 2.147, -0.258, 7.963 - 1.449 * v, 37, 6, 44);
  } else if (watch || ride) {
    // Reverse angle in the open front vestibule, looking down the steps.
    const move = ride ? ease(u, 0.046, 0.654) : 0;
    for (const d of side) {
      s.box(1.516 * d, 2.271, 0, 0.193, 3.582, 3.079, ochre);
      s.box(d * 1.533, 2.354, 1.453, 0.079, 2.586, 0.121, dark);
    }
    for (let k = 0; k < 4; k++) s.box(0, 0.668 + 0.187 * k, -0.713 + 0.482 * k, 3.364, 0.189, 0.491, gray);
    if (watch) {
      s.box(0, 1.89, 1.449, 3.316, 0.727, 0.318, ochre);
      s.box(0, 2.35, 1.449, 0.082, 2.844, 0.097, dark);
      rod(s, [0.142, 2.237, 1.392], [1.213, 2.61 + 0.299 * sin(t * 5), 1.397], 0.067, dark);
    }
    girlAndFather(
      s,
      0.546,
      -3.112 + 3.759 * move,
      0,
      watch ? 1 : 0.378,
      0.621 + 0.735 * ease(move, 0.54, 1),
      move * 17
    );
    s.aim(
      0.067,
      1.62 + 0.275 * move,
      -2.434 + 2.118 * move,
      watch ? 5.708 : 5.044 - 1.161 * v,
      watch ? -9.842 : 8,
      watch ? 15.48 : 12.05,
      41
    );
  } else {
    may(s, 0, -2.463 - 4.3 * (wave ? 1 - ease(u, 0, 0.879) : 0), 1.651, !wave);
    girlAndFather(s, -0.671, 3.121, 177, 1);
    if (wave) s.aim(-0.56, 2.062, 1.27, 7.098 - 0.509 * v, -21 + 6 * v, 3, 47);
    if (art === 'nine-may') s.aim(0, 4.232, 0.989, 4.481 - 1.947 * v, 13 - 11 * v, -9, 36);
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
    for (const d of side) s.fx('spray', crest, water + 1.29, d * 2, 1.48, 0.9, -1.8, 0.72, 0.1, d + 1);
    s.aim(1.435 + 2.3 * v, 1.574 + 1.503 * v, 0, 10.219, 69 + 11 * v, 5, 45);
  } else if (art === 'p-deep' || art === 'w-stripes') {
    const deep = art === 'p-deep';
    s.night(deep ? 0.782 : 0.413);
    sea(s, 0.082, 0, 49, 37);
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
    s.fx('bubbles', 4.68, 2.604, 3.866, 1.76, 0.87, 0.21, 5.9, 0.3, 2);
    s.fx('bubbles', 2.13, 1.12, 2.92, 1.18, 0.62, -0.47, 4.25, 0.65, 3);
    if (deep) s.aim(1.332 + 2.145 * v, 1.68, 2.816, 15.942 - 5.29 * v, -39 + 23 * v, 18, 39);
    else s.aim(2.421 - 2.33 * v, 0.583, -2.714, 19.458 + 2.781 * v, 17 - 8 * v, 75 + 9 * v, 39);
  } else if (art === 'w-gate') {
    sea(s, 1.038, 0);
    docks(s);
    gate(s, ease(u));
    s.aim(0, 1.794, 0, 13.713 - 3.563 * v, 12 - 16 * v, 38 - 16 * v, 43);
  } else if (art === 'w-headlights') {
    const y = 3.486 - 3.009 * ease(u, 0.044, 0.944);
    sea(s, y, 0, 46, 28);
    rails(s);
    const x = -5.812 + 5.231 * ease(u, 0, 0.921);
    s.put('nineTram', x, 0.153, 0);
    for (const d of side) {
      s.fx('glow', x + 5.934, Math.max(y + 0.041, 1.04), d * 0.744, 0.58, 1);
      s.fx('spray', x + 4.625, y, d * 1.49, 0.78, 0.92, -0.62, 0.8, d * 0.45, d + 1);
    }
    s.aim(x + 4.36, 1.701 + 0.391 * (1 - v), 0, 9.054 - 2.048 * v, -79, 51 - 27 * v, 46);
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
    carriage(s, 0, 0, ease(u, 0, 0.341));
    docks(s);
    const flow = ease(u, 0.02, 0.441);
    const leaf = ease(u, 0, 0.341);
    const sill = 0.981 - 0.343 * ease(u, 0.09, 1);
    const pool = 0.176 + 0.13 * flow;
    s.water(0, sill, 0, 9.47, 2.58);
    s.water(0, pool, 1.36, 31, 17, 0, 0.47 + 0.45 * flow);
    if (leaf > 0) s.water(0.8, pool, 2.09, 1.568 * leaf, 1.72, 0, 0, sill - pool);
    for (const d of [-1, 0, 1]) {
      s.fx('spray', 0.8 + d * 0.66, pool + 0.096, 2.085, 0.862, flow * (1 - 0.66 * u), d * 0.46, 0.06, 1.141, d + 1);
      s.fx('mist', 0.8 + d * 0.63, pool + 0.03, 2.25, 0.65, flow * 0.58, d * 0.12, 0, 1.88, d + 1);
    }
    s.aim(0.802, 1.141 - 0.43 * v, 1.513 + 0.475 * v, 5.153 - 1.568 * v, 29 - 9 * v, 14, 38);
  } else {
    const sync = art === 'w-synced',
      ticket = art === 'nine-ticket';
    s.box(0, 0.764, 0, 4, 1.497, 2.412, dark);
    s.put('ninePunch', 0, 1.516, 0);
    s.put('nineFeed', 0, 1.954, 0.192, 0, 1, t * 162);
    const signal = ease(u, 0.473, 0.771);
    if (sync) {
      docks(s);
      s.box(-0.736, 1.671, -5.871, 0.279, 3.314, 0.271, gray);
      dial(s, -0.736, 3.745, -5.871, 1.561, 0.767);
      dial(s, -0.232, 1.706, 0.259, 0.19, -3.48 + 4.247 * signal);
      s.box(0.243, 1.711, 0.237, 0.051, 0.046, 0.037, signal > 0.5 ? jade : dark, signal);
      s.aim(-0.143, 2.171 - 0.236 * v, 0.002, 1.545, 28 - 13 * v, -5, 49);
    } else if (ticket) {
      s.put('nineTicket', 0, 1.899, 0.073 + 0.357 * ease(u, 0.027, 0.618));
      s.put('nineTicketHead', 0, 1.974 + 0.113 * ease(u, 0.632, 0.785), 0.266);
      s.aim(-0.011, 1.912, 0.369 + 0.058 * v, 0.724 - 0.245 * v, 8 - 24 * v, 28 + 16 * v, 39);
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
      left: [x + 0.161, 2.604, z + 0.097],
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
  if (swing) s.aim(-0.193, y + 0.473, z, 3.512 - 0.804 * v, -27 - 23 * v, 5 + 3 * v, 43);
  else s.aim(0, rise + 0.24, 0, 23.1 + 2.412 * v, 27 - 19 * v, 23 - 30 * v, 42);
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
    rod(s, [0.829, 0.979, -0.479], [0.22, 0.981, 0.029], 0.02, red);
    for (let i = 0; i < 8; i++)
      if (u > 0.073 * (i + 1)) s.box(-0.117 + i * 0.05, 0.988, 0.035, 0.016, 0.009, 0.017, glow, 1);
    s.aim(-0.051 + 0.223 * v, 0.984, 0.041, 0.851 - 0.119 * v, 6 + 13 * v, 62, 37);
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
    const hammer = 4.262 + 0.194 * (strike(0) + strike(0.736));
    rod(s, [4.103, 3.239, 0.555], [hammer, 3.463, 0.555], 0.031, gray);
    s.box(hammer, 3.46, 0.555, 0.072, 0.096, 0.084, ochre);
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
    for (let i = 0; i < 9; i++) {
      const x = 0.212 * sin(i * 3.171) + 0.05 * sin(t * 2 + i);
      const y = 1.726 + 0.091 * sin(i);
      rod(s, [0, 1.498, 0.519], [x, y, 0.451], 0.009, jade);
      s.box(x, y, 0.456, 0.065, 0.054, 0.051, salt, 0.137, 22, 23, 14 * i);
    }
    s.aim(0, 1.666, 0.591, 1.077 + 1.316 * v, 13 - 29 * v, 7, 37);
  } else if (art === 'p-work') {
    sea(s);
    docks(s);
    s.box(0, 4.744, 1.069, 4.642, 0.414, 3.924, dark);
    s.box(0, 5.549, 0.015, 3.437, 0.275, 0.961, ochre);
    s.put('automatedDockCrane', -1.72, 0.05, -5.65, 31, 2);
    for (const d of side) s.box(1.296 * d, 6.351, -0.19, 0.092, 2.811, 0.162, gray, 0, 0, 0, 5 * d);
    const tilt = 19 * sin(t * 1.4);
    s.put('nineLever', 0.489, 5.661, 0.098, 0, 1, 0, tilt);
    player(s, 'Signal', 0.235, 4.952, -0.354, 5, {
      nod: 13,
      turn: -22 + 16 * v,
      bend: 9,
      right: [0.489 - 0.406 * sin(tilt * rad), 5.661 + 0.406 * cos(tilt * rad), 0.089],
    });
    s.aim(0.217, 6.24, 0, 2.356, 17 - 25 * v, 8, 42);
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
  if (!frozen) s.box(0, h - 0.093, 0, 1.223, 0.184, 1.032, gray);
  const y = h + 0.217 * (plug ? 1 - ease(u, 0.091, 0.578) : 0);
  player(s, 'Signal', 0, h, 0, 0, {
    left: [-0.414 - 0.223 * sin(pose * PI), h + 0.823 + 0.792 * pose, 0.194],
    wave: true,
  });
  rod(s, [0.154, h + 0.433, 0], [0.421, y + 0.135, 0.248], 0.063, dark);
  s.box(0.421, y + 0.075, 0.248, 0.177, 0.153, 0.169, jade, 0.657);
  const white = art === 'p-signal' ? ease(u, 0.29, 1) : plug ? 0 : 1;
  for (let i = -3; i <= 3; i++) {
    mineral(s, i * 0.213, h - 0.113, 0.219, white > 0.427 + i * 0.114, 0.545);
    if (white > 0.5 + i * 0.099) mineral(s, -0.421, h + 0.817 + i * 0.137, 0.178, true, 0.331);
  }
  s.box(0.155, h + 1.291, 0.171, 0.195, 0.279, 0.106, dark);
  for (let k = 0; k < 5; k++) {
    s.box(0.159, h + 1.194 + 0.021 * k, 0.233, 0.135, 0.009, 0.011, gray);
    s.box(0.094 + 0.023 * k, h + 1.364, 0.231, 0.016, 0.023 + 0.007 * k, 0.018, k < 3 ? glow : gray, 0.716);
  }
  if (plug) s.aim(0.327, h + 0.169, 0.173, 1.223 - 0.325 * v, -22, 16, 34);
  if (art === 'p-signal') s.aim(-0.156, h + 1.278, 0, 3.877 - 1.752 * v, 31 - 11 * v, 6 - 12 * v, 38);
  if (art === 'w-syllable') s.aim(0.152, h + 1.296, 0.207, 0.612 - 0.083 * v, -16 + 18 * v, 1, 36);
  if (frozen) s.aim(0.077, h + 0.301, 0.191, 2.091 - 0.29 * v, 27 - 35 * v, -39, 45);
}

function survey(s: StoryStage) {
  const { art, u } = s,
    v = motion(s);
  if (art === 'w-twelve') {
    s.put('unit:rustborn:scout', -2.811, 0.002, -2.916, 26, 1.82);
    sea(s, 0.111, -11.831, 48, 17);
    docks(s);
    for (let j = 0; j < 3; j++) {
      const a = (j * 2 * PI) / 3;
      rod(s, [0, 1.317, 0], [0.612 * cos(a), 0, 0.612 * sin(a)], 0.073, ochre);
    }
    s.box(0, 1.471, 0, 0.49, 0.322, 0.466, dark);
    s.box(0, 1.473, 0.241, 0.208, 0.297, 0.024, red);
    for (let k = 0; k < 12; k++)
      if (k < 11 || u > 0.574) s.box(0.021, 1.353 + 0.021 * k, 0.259, k % 4 ? 0.063 : 0.114, 0.008, 0.012, dark);
    player(s, 'Signal', 0.619, 0.14, 0.542, -89, {
      nod: 13,
      turn: 8,
      left: [0.183 + 0.126 * ease(u, 0.529, 0.714), 1.624, 0.313],
    });
    s.aim(0, 1.475, 0.221, 3.041 - 2.294 * ease(v), 21 - 13 * v, 8, 32);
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
    s.put('core_socket_ring', 0, 0.048, 0, 0, 0.554);
    s.box(0, 0.691, 0, 3.159, 0.145, 3.153, dark);
    for (let j = -5; j <= 5; j++) {
      s.box(j * 0.268, 0.77, 0, 0.011, 0.011, 3.073, gray);
      s.box(0, 0.77, j * 0.268, 3.073, 0.011, 0.011, gray);
    }
    const markers = [ochre, [0.194, 0.617, 1], [0.831, 0.199, 0.944], glow, red];
    for (let j = 0; j < 5; j++) {
      const a = j * 1.257;
      const x = 1.148 * sin(a),
        z = 1.153 * cos(a);
      s.box(x, 0.768, z, 0.448, 0.019, 0.428, gray);
      s.box(x, 1.174 + 0.919 * (1 - ease(u, 0.117 * j, 0.117 * j + 0.317)), z, 0.089, 0.819, 0.087, markers[j], 0.913);
      s.box(1.376 - 1.41 * u, 0.786, (j - 2) * 0.591, 0.045, 0.027, 0.612, salt, 0.437);
    }
    s.aim(0, 0.978, 0, 5 + 0.58 * v, 17 - 21 * v, 61 - 18 * v, 41);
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
