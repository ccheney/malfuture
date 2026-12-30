import { SIM_DT } from '../../game/config.js';
import { lerp, lerpAngle } from '../math.js';
import type { RenderEntityData, RenderSimulationLike } from './programsAndBuffers.js';

type ViewOwner = { ignoreFog?: boolean };
interface Sample {
  time: number;
  attachment?: string | number | null;
  fromX: number;
  fromY: number;
  fromZ: number;
  toX: number;
  toY: number;
  toZ: number;
  x: number;
  y: number;
  z: number;
}

// Some motion, such as a turret's aim or a formation's target, has no prior
// pose in the simulation. Retain only adjacent visible samples for each view.
interface View {
  scene: RenderSimulationLike;
  viewer: number;
  ignoreFog?: boolean;
  joints: WeakMap<object, JointHistory>;
  time: number;
  samples: WeakMap<object, Sample>;
  angles: WeakMap<object, { time: number; from: number; to: number }>;
}

const views = new WeakMap<ViewOwner, View>();

function viewOf(ctx: ViewOwner, scene: RenderSimulationLike) {
  const time = scene.time ?? (scene.tick ?? 0) * SIM_DT;
  const viewer = scene.localTeam ?? scene.playerTeam ?? 0;
  let view = views.get(ctx);
  if (!view || view.scene !== scene || view.viewer !== viewer || view.ignoreFog !== ctx.ignoreFog || time < view.time) {
    view = {
      scene,
      viewer,
      ignoreFog: ctx.ignoreFog,
      time,
      samples: new WeakMap(),
      angles: new WeakMap(),
      joints: new WeakMap(),
    };
    views.set(ctx, view);
  }
  view.time = time;
  return view;
}

function adjacent(time: number, previous: number) {
  return time > previous && time - previous <= SIM_DT * 1.5;
}

export function forgetPose(ctx: ViewOwner, actor: object) {
  const view = views.get(ctx);
  view?.samples.delete(actor);
  view?.angles.delete(actor);
  view?.joints.delete(actor);
}

export function interpolateAngle(
  ctx: ViewOwner,
  scene: RenderSimulationLike,
  actor: object,
  alpha: number,
  yaw: number
): number {
  const { angles, time } = viewOf(ctx, scene);
  const p = angles.get(actor);
  if (!p) {
    angles.set(actor, { time, from: yaw, to: yaw });
    return yaw;
  }
  if (p.time !== time || p.to !== yaw) {
    p.from = adjacent(time, p.time) ? p.to : yaw;
    p.to = yaw;
    p.time = time;
  }
  return lerpAngle(p.from, p.to, alpha);
}

export function sampleVector(
  ctx: ViewOwner,
  scene: RenderSimulationLike,
  actor: object,
  alpha: number,
  x: number,
  y: number,
  z: number,
  attachment?: string | number | null
) {
  const { samples, time } = viewOf(ctx, scene);
  let p = samples.get(actor);
  if (!p || p.attachment !== attachment) {
    p = { time, attachment, fromX: x, fromY: y, fromZ: z, toX: x, toY: y, toZ: z, x, y, z };
    samples.set(actor, p);
    return p;
  }
  // A seek or a skipped tick cannot supply a reliable prior sample. Repeated
  // passes at the same timestamp must not advance this pair.
  if (p.time !== time || p.toX !== x || p.toY !== y || p.toZ !== z) {
    const next = adjacent(time, p.time);
    p.fromX = next ? p.toX : x;
    p.fromY = next ? p.toY : y;
    p.fromZ = next ? p.toZ : z;
    p.toX = x;
    p.toY = y;
    p.toZ = z;
    p.time = time;
  }
  p.x = lerp(p.fromX, x, alpha);
  p.y = lerp(p.fromY, y, alpha);
  p.z = lerp(p.fromZ, z, alpha);
  return p;
}

const unitChannels = ['turretYaw', 'recoil', 'hitFlash', 'roll', 'windRoll', 'walkPhase'] as const;
const buildingChannels = [
  'turretYaw',
  'recoil',
  'hitFlash',
  'gateOpen',
  'buildProgress',
  'rocketProgress',
  'catchCarriageY',
  'catchArmClose',
] as const;
export type JointPose = Pick<RenderEntityData, (typeof unitChannels)[number] | (typeof buildingChannels)[number]>;

interface JointHistory {
  time: number;
  from: JointPose;
  to: JointPose;
  pose: JointPose;
}

/** Sample once before the shadow and mesh passes. The caller retains the
 * original actor for identity, visibility, orders and gameplay queries. */
export function sampleJoints(
  ctx: ViewOwner,
  scene: RenderSimulationLike,
  actor: RenderEntityData,
  building: boolean,
  alpha: number
): JointPose {
  const { time, joints } = viewOf(ctx, scene);
  const channels = building ? buildingChannels : unitChannels;
  let history = joints.get(actor);
  if (!history) {
    history = { time, from: {}, to: {}, pose: {} };
    joints.set(actor, history);
    for (const key of channels) history.from[key] = actor[key];
  } else if (history.time !== time) {
    const valid = adjacent(time, history.time);
    for (const key of channels) history.from[key] = valid ? history.to[key] : actor[key];
    history.time = time;
  }
  const { from, to, pose } = history;
  for (const key of channels) {
    const end = actor[key];
    const start = from[key];
    to[key] = end;
    if (start == null || end == null || alpha === 1 || start === end) pose[key] = end;
    else if (key === 'rocketProgress' && end < start) pose[key] = end;
    else if (key === 'turretYaw' || key === 'walkPhase') pose[key] = lerpAngle(start, end, alpha);
    // Preserve the instant of impact, then ease the mechanism back between ticks.
    else if ((key === 'recoil' || key === 'hitFlash') && end > start) pose[key] = end;
    else pose[key] = lerp(start, end, alpha);
  }
  return pose;
}
