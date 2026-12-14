import { clamp, lerp, smoothstep } from '../../../engine/math.js';
import { interpolate, type XYZ } from '../../../engine/animation/rig.js';
import type { ActingPose, ArmPose } from '../../../assets/characters/echoRig.js';

export type Actor = 0 | 1;
export const cast = ['Driver', 'Lookout'] as const;
export const duration = 26;
type Gesture = 'rest' | 'point' | 'appeal' | 'chop' | 'deny' | 'self' | 'alarm' | 'stop' | 'drop';
interface Line {
  start: number;
  end: number;
  actor: Actor;
  text: string;
  gesture: Gesture;
  stress: number[];
}

// Seconds on one continuous clock. Stress offsets drive jaw accents, head
// attacks and the secondary hand; the other actor is always playing a reaction.
export const lines: Line[] = [
  {
    start: 0.62,
    end: 2.7,
    actor: 0,
    text: 'You said the gate was clear!',
    gesture: 'point',
    stress: [0.12, 0.49, 1.05, 1.72],
  },
  { start: 2.61, end: 4.06, actor: 1, text: 'It WAS clear!', gesture: 'chop', stress: [0.12, 0.56, 1.08] },
  {
    start: 4.24,
    end: 6.82,
    actor: 1,
    text: 'I waved you through. You turned back!',
    gesture: 'deny',
    stress: [0.14, 0.5, 0.95, 1.6, 2.15],
  },
  {
    start: 6.63,
    end: 8.82,
    actor: 0,
    text: 'You left three people on the ramp!',
    gesture: 'appeal',
    stress: [0.12, 0.41, 0.77, 1.09, 1.76],
  },
  {
    start: 9.09,
    end: 10.92,
    actor: 1,
    text: 'We lost Vitrix Hall!',
    gesture: 'chop',
    stress: [0.08, 0.44, 0.95, 1.47],
  },
  {
    start: 11.18,
    end: 12.57,
    actor: 0,
    text: 'I know what we lost!',
    gesture: 'self',
    stress: [0.07, 0.36, 0.69, 1.12],
  },
  { start: 13.2, end: 14.28, actor: 1, text: 'The rear bay.', gesture: 'stop', stress: [0.13, 0.45, 0.89] },
  { start: 14.95, end: 16.22, actor: 1, text: 'Did you check it?', gesture: 'point', stress: [0.1, 0.42, 0.85] },
  { start: 16.55, end: 17.61, actor: 0, text: 'Why?', gesture: 'drop', stress: [0.29] },
  {
    start: 18.18,
    end: 20.91,
    actor: 1,
    text: 'The Singularity Core might’ve been in the back.',
    gesture: 'alarm',
    stress: [0.07, 0.4, 0.79, 1.25, 1.65, 2.42],
  },
  { start: 21.57, end: 22.97, actor: 0, text: 'You signed it out!', gesture: 'point', stress: [0.13, 0.54, 1.01] },
  { start: 22.82, end: 24.32, actor: 1, text: 'You had the keys!', gesture: 'appeal', stress: [0.1, 0.49, 1.01] },
];

export const shots = [
  { at: 0, focus: 'both', distance: 21.5, height: 0.04, angle: 0.05 },
  { at: 2.54, focus: 'right', distance: 9.1, height: 2.32, angle: -0.67 },
  { at: 4.26, focus: 'both', distance: 17.3, height: 1.12, angle: -0.08 },
  { at: 6.54, focus: 'left', distance: 8.2, height: 2.38, angle: 0.69 },
  { at: 8.94, focus: 'right', distance: 7.9, height: 2.56, angle: -0.71 },
  { at: 11.09, focus: 'both', distance: 14.9, height: 1.46, angle: 0.18 },
  { at: 13.02, focus: 'right', distance: 7.25, height: 2.72, angle: -0.78 },
  { at: 16.16, focus: 'left', distance: 6.75, height: 2.81, angle: 0.74 },
  { at: 18.07, focus: 'right', distance: 7.36, height: 2.74, angle: -0.82 },
  { at: 20.53, focus: 'left', distance: 7.1, height: 2.63, angle: 0.71 },
  { at: 22.78, focus: 'both', distance: 15.2, height: 1.18, angle: 0.06 },
] as const;

export function currentLine(time: number) {
  return lines.findLast((l) => time >= l.start && time < l.end);
}

const pulse = (t: number, center: number, width: number) => 1 - smoothstep(0, width, Math.abs(t - center));
const ramp = (t: number, start: number, width: number) => smoothstep(start, start + width, t);

function hand(s: number, gesture: Gesture, emphasis: number, hit: number, t: number, active: boolean): ArmPose {
  const phase = t * 2 + s;
  const idle: ArmPose = {
    shoulder: [0.055 * Math.sin(phase), 0, s * (0.2 + 0.035 * Math.cos(phase))],
    elbow: [-0.24, 0, 0],
    wrist: [0.08, 0, 0],
    curl: 0.44,
    point: 0,
  };
  // Each key pose has an upper arm, elbow, wrist, grip and independent index.
  const goals: Record<Gesture, [XYZ, XYZ, XYZ, number, number]> = {
    rest: [idle.shoulder, idle.elbow, idle.wrist, 0.46, 0],
    point: [[-1.62 - hit * 0.21, -s * 0.26, s * 0.13], [-0.48 + 0.32 * hit, 0, 0], [-0.11, s * 0.22, -s * 0.12], 1, 1],
    chop: [[-0.7 - hit * 0.51, 0, s * 0.24], [-1.45 + hit * 0.62, 0, 0], [0.23, 0, -s * 0.15], 0.07, 0],
    appeal: [
      [-0.53 - hit * 0.22, s * 0.42, s * 0.34],
      [-1.24 + hit * 0.32, 0, 0],
      [-0.07, s * 1.24, s * 0.12],
      0.12,
      0,
    ],
    deny: [[-0.5 - hit * 0.65, s * 0.64, s * 0.64], [-1.03, 0, 0], [0.3, -s * 0.42, 0.06], 0.16, 0],
    self: [[-0.6, -s * 0.44, s * 0.18], [-1.97, 0, -s * 0.5], [-0.28, s * 0.16, -s * 0.2], 0.54, 0],
    alarm: [[-0.37, -s * 0.05, s * 0.23], [-1.06, 0, 0], [-0.18, s * 0.78, -s * 0.21], 0.25, 0],
    stop: [[-0.97, 0, s * 0.21], [-0.68, 0, 0], [-0.97, -s * 1.13, 0], 0.08, 0],
    drop: [[-0.19, 0, s * 0.37], [-0.58, 0, 0], [-0.08, s * 0.97, 0], 0.25, 0],
  };
  const [a, b, c, grip, index] = goals[gesture];
  const u = clamp(emphasis * (active ? 1 : 0.88), 0, 1);
  return {
    shoulder: interpolate(idle.shoulder, a, u),
    elbow: interpolate(idle.elbow, b, u),
    wrist: interpolate(idle.wrist, c, u),
    curl: lerp(idle.curl, grip, u),
    point: index * u,
  };
}

// Two planted contacts per stride. The pelvis travels continuously while the
// swing foot catches up, and settles before the next gesture.
function blocking(t: number, id: Actor) {
  const steps =
    id === 0
      ? [
          [0.14, 1.28],
          [6.46, 0.73],
          [14.32, -0.49],
          [21.21, 0.59],
        ]
      : [
          [2.31, 1.29],
          [8.72, 0.66],
          [12.61, -0.33],
          [22.58, 0.61],
        ];
  let travel = 0;
  const feet: [number, number] = [0, 0],
    lift: [number, number] = [0, 0];
  for (const [at, amount] of steps) {
    const root = ramp(t, at, 1.02);
    travel += amount * root;
    for (const i of [0, 1]) {
      const u = ramp(t, at + 0.48 * (i ^ id), 0.54);
      feet[i] += amount * (u - root) * (1342 / 8);
      lift[i] += Math.abs(amount) * 66 * Math.sin(Math.PI * u);
    }
  }
  return { x: (id === 0 ? -1 : 1) * (4.28 - travel), feet, lift };
}

export function act(time: number, id: Actor): ActingPose {
  const t = clamp(time, 0, duration);
  const dir = id === 0 ? 1 : -1;
  const cues = lines.filter((l) => l.actor === id && t >= l.start - 0.34 && t <= l.end + 0.55);
  const action = cues.find((l) => t < l.end + 0.08) ?? cues.at(-1);
  const local = t - (action?.start ?? 0);
  const span = action ? action.end - action.start : 0;
  const weight = (l: Line) => ramp(t, l.start - 0.34, 0.45) * (1 - ramp(t, l.end - 0.05, 0.6));
  const level = Math.max(0, ...cues.map(weight));
  const hit = action ? Math.max(...action.stress.map((s) => pulse(local, s, 0.23))) : 0;
  const speaking = action ? ramp(local, -0.08, 0.15) * (1 - ramp(local, span - 0.09, 0.18)) : 0;
  const surprise = ramp(t, id === 0 ? 18.88 : 12.48, 0.42) * (1 - ramp(t, 21.47, 0.4));
  const anger = clamp(0.53 + 0.46 * level + 0.16 * hit - 0.54 * surprise - 0.4 * ramp(t, 24.42, 1), 0, 1);
  const loud = 1 - ramp(t, 12.6, 0.36) + ramp(t, 21.09, 0.42);
  const beats = 0.5 + 0.5 * Math.sin(local * 23 + 0.8 * Math.sin(local * 13));
  const jaw = clamp(speaking * (0.08 + 0.36 * beats + 0.64 * hit) * (0.62 + 0.38 * loud) + surprise * 0.12, 0, 1);
  const blink = Math.max(
    ...(id === 0
      ? [0.2, 3.24, 6.3, 9.65, 13.3, 15.8, 20.95, 24.87]
      : [1.23, 4.04, 7.42, 10.91, 12.67, 17.71, 21.81, 25.38]
    ).map((at) => pulse(t, at, 0.108))
  );
  const listen = lines
    .filter((l) => l.actor !== id)
    .reduce((max, l) => Math.max(max, pulse(t, l.start + 0.4, 0.54)), 0);
  const shake = (pulse(t, id ? 4.24 : 3.48, 0.65) + pulse(t, id ? 11.85 : 7.33, 0.62)) * Math.sin(t * 17);
  const lookAway = (id ? pulse(t, 13.03, 0.86) : pulse(t, 20.93, 0.79)) + ramp(t, 24.53, 0.98);
  const beat = hit * (0.4 + 0.6 * loud);
  const stress = level * (0.35 + 0.65 * loud);
  const main = id === 0 ? -1 : 1;
  const hands = ([-1, 1] as const).map((s) => {
    const active = s === main;
    const result = hand(s, 'drop', listen * 0.65, 0, t, active);
    // Crossfade through interruptions; the arm never snaps back to rest
    // just because the next speaker's cue has begun.
    for (const l of cues) {
      const both = ['appeal', 'deny', 'alarm'].includes(l.gesture);
      const goal = hand(
        s,
        active || both ? l.gesture : l.gesture === 'self' ? 'self' : 'drop',
        active ? 1 : both ? 0.94 : 0.5,
        active ? beat : beat * 0.58,
        t,
        active
      );
      const u = weight(l);
      for (const k of ['shoulder', 'elbow', 'wrist'] as const) result[k] = interpolate(result[k], goal[k], u);
      result.curl = lerp(result.curl, goal.curl, u);
      result.point = lerp(result.point, goal.point, u);
    }
    return result;
  }) as [ArmPose, ArmPose];
  return {
    ...blocking(t, id),
    hands,
    anger,
    shock: surprise,
    blink,
    gaze: dir * (3.9 - 6.4 * lookAway + 0.38 * Math.sin(t * 8.7)),
    jaw,
    round: speaking * (1 - beats) * (0.4 + hit * 0.55),
    yaw: dir * 0.95,
    spine: [
      0.035 + 0.18 * stress + 0.076 * beat - 0.104 * listen - 0.11 * surprise,
      dir * (0.04 + 0.09 * stress - 0.23 * lookAway + 0.04 * Math.sin(t * 2.4 + id)),
      0.036 * Math.sin(t * 2 + id),
    ],
    head: [
      -0.05 - 0.16 * stress + 0.02 * beat + 0.08 * listen + 0.2 * lookAway + 0.043 * Math.cos(t * 5.5 + id),
      dir * (0.12 - 0.07 * stress - 0.78 * lookAway) + shake * 0.22,
      dir * (0.064 + 0.08 * Math.cos(t * 2 + id) + surprise * 0.16),
    ],
    breath: 5 * Math.sin(4 * t + id) + beat * 8 - ramp(t, 24.4, 0.72) * 10,
    sway: 0.028 * Math.sin(t * 4 + id) - 0.07 * shake + 0.044 * beat,
  };
}

export function shotAt(t: number, wide = false) {
  const shot = shots.findLast((s) => t >= s.at) ?? shots[0];
  const id = shot.focus === 'left' ? 0 : 1;
  const distance = wide ? 21 : shot.distance - (shot.focus === 'both' ? 0.26 : 0.16) * Math.min(t - shot.at, 3);
  const yaw = wide ? 0 : shot.angle;
  const target: XYZ = [
    wide || shot.focus === 'both' ? 0 : blocking(t, id).x + (id === 0 ? 0.69 : -0.69),
    wide ? 0.12 : shot.height,
    0,
  ];
  return { target, distance, pair: wide || shot.focus === 'both', yaw, pitch: wide ? 0.07 : 0.025 };
}
