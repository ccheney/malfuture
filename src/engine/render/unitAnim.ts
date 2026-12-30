/** Pose a mobile rig once per visible unit, then compose its tools in parent space.
 * All timing and wheel odometry are presentation state and never touch the simulation. */
import { contactLift, MAX_SWING } from '../../assets/units/footContact.js';
import { advanceLights, vehicleLights, type VehicleLights } from './vehicleLights.js';
import { PALETTE } from '../../assets/palette.js';
import { EMP_FIRE_THRESHOLD, UNITS } from '../../game/config.js';
import { DROPSHIP_CAPACITY } from '../../game/sim/airliftRules.js';
import { angleDiff, clamp, lerp, Mat4, smoothstep } from '../math.js';
import type { UnitSecondaryMotion } from '../wave2Renderer.js';
import type { ModelPartLike, RenderEntityData } from './programsAndBuffers.js';
import { applyDefaultPartTransform } from './subRendererCommon.js';

const TAU = Math.PI * 2;
const STARFIRE = [1, 0.41, 0.19] as const;

export function cargoTint(u: RenderEntityData) {
  if (u.cargoVariant === 3 || u.cargoType === 'starfire') return STARFIRE;
  return u.cargoVariant === 2 || u.cargoType === 'voltaic' ? PALETTE.vitrix.voltaicMid : PALETTE.vitrix.viridianCore;
}

export function isCollecting(u: RenderEntityData): boolean {
  return (
    (u.empTimer ?? 0) <= 0 &&
    cargoFraction(u) < 1 &&
    (u.type === 'harvester'
      ? u.state === 'HARVESTING' || u.state === 'harvesting'
      : u.type === 'salvager' && (u.state === 'GATHER_SCRAP' || u.state === 'gather_scrap'))
  );
}

export function cargoFraction(u: RenderEntityData): number {
  const cap =
    u.type === 'salvager'
      ? u.cargoCapacity || UNITS.salvager.cargoCapacity || 32
      : u.cargoCapacity || UNITS.harvester.cargoCapacity || 35;
  return clamp((u.cargo ?? 0) / Math.max(1, cap), 0, 1);
}

export interface UnitPose {
  x: number;
  z: number;
  stamp: number;
  time: number;
  travel: number;
  gait: number;
  throttle: number;
  stride: number;
  active: number;
  work: number;
  cycle: number;
  spindle: number;
  handling: boolean;
  reduced: boolean;
  seed: number;
  heading: number;
  aim: number;
  bank: number;
  lights?: VehicleLights;
}

const views = new WeakMap<object, WeakMap<object, UnitPose>>();

export function sampleUnitPose(
  view: object,
  u: RenderEntityData,
  time: number,
  x: number,
  z: number,
  scale: number,
  speed: number,
  state: string,
  reduced: boolean,
  heading = u.yaw ?? 0,
  turretYaw = u.turretYaw ?? heading
): UnitPose {
  let states = views.get(view);
  if (!states) {
    states = new WeakMap();
    views.set(view, states);
  }
  const emp = u.empTimer ?? 0;
  const disabled = emp > 0;
  const working = (u.type === 'harvester' || u.type === 'salvager') && isCollecting(u);
  const rate = u.type === 'salvager' ? 0.76 : 1.12;
  // Auto-acquisition keeps the current order. A move order may fire without
  // retaining a target, so use the shooter's own shot timer between volleys.
  const tracking = (state === 'idle' || state === 'attack_move') && u._engagedTargetId != null;
  const fired = Math.abs(u.recoil ?? 0) > 0.015 || (u.fireFlash ?? 0) > 0 || (u.firingRevealTimer ?? 0) > 0;
  const inCombat = emp <= EMP_FIRE_THRESHOLD && (fired || tracking || state === 'attacking' || state === 'attack_prop');
  const engaged =
    inCombat ||
    (!disabled &&
      (state === 'engineer_action' || u.towingTargetId != null || (u.selfRepairActive === true && u.type !== 'scout')));
  const drive = disabled ? 0 : clamp(speed / 5.4, 0, 1);
  // An actor can first appear mid-stride, before we have observed any travel.
  const inStride = !disabled && (speed > 0.15 || u.moving === true);
  let pose = states.get(u);
  if (!pose) {
    const seed = (Number(u.id) || 0) * 2.39996;
    pose = {
      stamp: time,
      x,
      z,
      time,
      travel: 0,
      gait: u.walkPhase ?? 0,
      stride: inStride ? 1 : 0,
      throttle: drive,
      work: working ? 1 : 0,
      cycle: working ? (time * rate + seed) % 1 : 0,
      spindle: 0,
      active: engaged ? 1 : 0,
      handling: working,
      reduced,
      seed,
      heading,
      aim: 0,
      bank: 0,
      lights: u.type === 'scout' ? vehicleLights(speed) : undefined,
    };
    states.set(u, pose);
  }
  const dt = time - pose.stamp;
  if (dt > 0 && dt <= 0.35) {
    const dx = x - pose.x,
      dz = z - pose.z;
    const distance = Math.hypot(dx, dz);
    const blend = 1 - Math.exp(-dt * 12);
    const walking = inStride || (!disabled && distance > dt * 0.15);
    pose.throttle += (drive - pose.throttle) * blend;
    pose.stride += ((walking ? 1 : 0) - pose.stride) * blend;
    pose.active += ((engaged ? 1 : 0) - pose.active) * blend;
    pose.work += ((working ? 1 : 0) - pose.work) * blend;
    if (!disabled && !reduced) {
      pose.time += dt;
      if (working) pose.cycle = (pose.cycle + dt * rate) % 1;
      pose.spindle += dt * rate * pose.work;
      if (distance > 0 && distance < 2.4) {
        const sign = dx * Math.sin(heading) + dz * Math.cos(heading) < 0 ? -1 : 1;
        pose.travel += (sign * distance) / Math.max(0.05, scale);
        pose.gait += distance * 2.85;
      }
    }
  } else if (dt < 0 || dt > 0.35) {
    pose.active = engaged ? 1 : 0;
    pose.work = working ? 1 : 0;
    pose.stride = inStride ? 1 : 0;
    pose.throttle = drive;
    pose.time = time;
  }
  // Normally the cover and lift animate while aiming. A target already in
  // line can be fired on immediately, even on the first frame after a seek.
  if (reduced || (u.type === 'scout' && fired && inCombat)) pose.active = engaged ? 1 : 0;
  if (pose.lights) advanceLights(pose.lights, speed, dt, reduced);
  if (u.flying) {
    // Derive bank from the visible turn on both host and guest. Positive yaw
    // turns toward +X, so the right wing must drop. Reset after replay seeks.
    if (reduced || dt < 0 || dt > 0.35) pose.bank = 0;
    else if (dt > 0) {
      const turn = angleDiff(pose.heading, heading) / dt;
      const limit = u.type === 'interceptor' ? 0.72 : u.type === 'dropship' ? 0.22 : 0.41;
      const target = -clamp(turn * 0.38, -1, 1) * limit * pose.throttle;
      pose.bank = lerp(pose.bank, target, 1 - Math.exp(-dt * 8));
    }
  }
  pose.heading = heading;
  pose.aim = angleDiff(heading, turretYaw);
  pose.stamp = time;
  pose.x = x;
  pose.z = z;
  // Begin a fresh pickup at the lip. The load never materializes halfway to the bin.
  if (working && !pose.handling) pose.cycle = 0;
  pose.handling = working;
  pose.reduced = reduced;
  return pose;
}

export function feedVisible(role: string | undefined, pose: UnitPose): boolean {
  if (!pose.handling || pose.reduced) return false;
  if (role === 'feedStone') return pose.cycle < 0.58;
  return role === 'feedChipL' ? pose.cycle > 0.47 && pose.cycle < 0.93 : pose.cycle > 0.52 && pose.cycle < 0.985;
}

function poseFeed(out: Float32Array, base: Float32Array, local: Float32Array, part: ModelPartLike, pose: UnitPose) {
  const [edge, throat, hopper] = part.feedPath!;
  const t = pose.cycle;
  let x: number, y: number, z: number, size: number;
  if (part.role === 'feedStone') {
    const lift = smoothstep(0.08, 0.495, t);
    const crush = smoothstep(0.462, 0.58, t);
    x = lerp(edge[0], throat[0], lift);
    y = lerp(edge[1], throat[1], lift) + Math.sin(Math.PI * lift) * 0.11 - 0.035 * crush;
    z = lerp(edge[2], throat[2], lift);
    size = smoothstep(0, 0.086, t) * (1 - crush);
  } else {
    const side = part.role === 'feedChipL' ? -1 : 1;
    const f = clamp((t - (side < 0 ? 0.47 : 0.52)) / 0.46, 0, 1);
    const arc = f * (1 - f) * 4;
    x = lerp(throat[0], hopper[0], f) + side * (0.08 * arc + 0.11 * f);
    y = lerp(throat[1], hopper[1] - 0.14, f) + arc * (side < 0 ? 0.41 : 0.54);
    z = lerp(throat[2], hopper[2], f) + side * 0.09 * f;
    size = smoothstep(0, 0.13, f) * (1 - smoothstep(0.8, 1, f));
  }
  const k = Math.max(0.001, size);
  applyDefaultPartTransform(out, base, local, x, y, z, t * 9, t * -5, t * 3, 0, 0, 0, k, k, k);
}

const ORIGIN = [0, 0, 0];
/** Normalized models cache their parent references. The array lookup also handles raw preview meshes. */
export function resolvePartParent(part: ModelPartLike, parts?: ModelPartLike[] | null): ModelPartLike | null {
  if (!part.parent) return null;
  if (part._parentPart !== undefined) return part._parentPart;
  if (parts) {
    for (let i = 0; i < parts.length; i++) {
      if (parts[i].role === part.parent) return parts[i];
    }
  }
  return null;
}

export function composeUnitPart(
  out: Float32Array,
  root: Float32Array,
  local: Float32Array,
  part: ModelPartLike,
  u: RenderEntityData,
  pose: UnitPose,
  sm: UnitSecondaryMotion,
  parts?: ModelPartLike[] | null,
  depth = 0
): void {
  let base = root;
  if (part.parent && depth < 6) {
    const parent = resolvePartParent(part, parts);
    if (parent) {
      composeUnitPart(out, root, local, parent, u, pose, sm, parts, depth + 1);
      base = out;
    }
  }
  applyUnitJoint(out, base, local, part, u, pose, sm);
}

export function applyUnitJoint(
  out: Float32Array,
  base: Float32Array,
  local: Float32Array,
  part: ModelPartLike,
  u: RenderEntityData,
  pose: UnitPose,
  sm: UnitSecondaryMotion
): void {
  const r = part.role || 'body';
  if (part.feedPath) {
    poseFeed(out, base, local, part, pose);
    return;
  }
  const p = part.pivot || ORIGIN;
  const t = pose.reduced ? 0 : pose.time;
  const id = pose.seed,
    busy = pose.active,
    speed = pose.throttle;
  let rx = 0,
    ry = 0,
    rz = 0,
    tx = 0,
    ty = 0,
    tz = 0,
    sx = 1,
    sy = 1,
    sz = 1;
  switch (r) {
    case 'body':
    case 'chassis':
      if (p[0] || p[1] || p[2]) applyDefaultPartTransform(out, base, local, p[0], p[1], p[2], 0, 0, 0, 0, 0, 0);
      else out.set(base);
      return;
    case 'torso':
      // Engineers face their work with the whole chassis. Their turret yaw
      // can still point at the previous job while walking to the next one.
      if (!pose.reduced) {
        ty = Math.abs(Math.sin(pose.gait)) * 0.044 * pose.stride;
        ry = 0.075 * Math.sin(pose.gait) * pose.stride;
        rx = busy * (0.12 + 0.025 * Math.sin(t * 7.1 + id));
      }
      break;
    case 'turret':
      ry = pose.aim;
      if (part.retract) {
        const deployment = smoothstep(0.45, 0.97, busy);
        ty = -part.retract * (1 - deployment);
        ry = Math.atan2(Math.sin(ry), Math.cos(ry)) * smoothstep(0.6, 1, deployment);
      }
      break;
    case 'tailBar': {
      const lit = pose.lights?.bar ?? 0;
      sx = Math.max(0.001, smoothstep(0, 1, lit));
      if (!lit) tz = 0.03;
      break;
    }
    case 'stopLamps': {
      const lit = pose.lights?.brake ?? 1;
      sy = Math.max(0.001, lit);
      if (!lit) tz = 0.03;
      break;
    }
    case 'tonneau':
      sz = sy = 1 - 0.95 * smoothstep(0.01, 0.48, busy);
      break;
    case 'barrel':
      if (part._parentPart?.retract) sz = 0.31 + 0.69 * smoothstep(0.65, 0.99, busy);
      if (!part.parent) ry = pose.aim;
      if (!pose.reduced) {
        tz = Math.max(-0.23, sm.barrelOffsetZ * 0.65);
        rx = sm.barrelPitch;
      }
      break;
    case 'mayEyes':
    case 'mayRoof':
    case 'brotherEyes':
    case 'brotherRoof': {
      // Both boards share the scene clock. May looks across first, Brother
      // answers a beat later. Independent of camera angle and unit IDs.
      if (!pose.reduced) {
        const may = r === 'mayEyes' || r === 'mayRoof';
        const phase = (t + 5.6 - (may ? 0 : 0.61)) % 5.6;
        const glance = smoothstep(0.28, 0.78, phase) - smoothstep(1.85, 2.39, phase);
        const blink = 1 - 0.92 * (smoothstep(0.91, 1.025, phase) - smoothstep(1.09, 1.25, phase));
        tx = (may ? 0.145 : -0.145) * glance;
        if (r === 'mayRoof' || r === 'brotherRoof') ty = -0.06 * (1 - blink);
        else sy = blink;
      }
      break;
    }
    case 'workerHead':
      if (!pose.reduced) {
        ry = (1 - speed) * Math.sin(t * 0.86 + id) * 0.19;
        rx = busy * 0.15 + 0.034 * Math.sin(pose.gait) * pose.stride;
      }
      break;
    case 'workerArmL':
    case 'workerArmR':
      if (!pose.reduced)
        rx = (r === 'workerArmL' ? -1 : 1) * Math.sin(pose.gait * 1.56) * 0.26 * pose.stride - busy * 0.35;
      break;
    case 'legL':
    case 'legR':
    case 'legRearL':
    case 'legRearR': {
      const sign = r === 'legL' || r === 'legRearR' ? 1 : -1;
      const gait = pose.gait * (u.type === 'empwalker' || u.type === 'leviathan' ? 1 : 1.56);
      if (!pose.reduced) {
        const swing = Math.sin(gait) * sign * pose.stride;
        const low = u.faction === 'chitin' || p[1] < 0.34;
        rx = swing * (low ? 0.22 : MAX_SWING);
        tz = -swing * (low ? 0.078 : 0.03);
        ty = Math.max(0, -sign * Math.cos(gait)) * 0.064 * pose.stride;
        if (part.footContact) ty += contactLift(part.footContact, rx);
      }
      break;
    }
    case 'scoop':
    case 'jaw':
      if (!pose.reduced)
        rx = pose.work * (0.055 - 0.625 * (smoothstep(0.07, 0.495, pose.cycle) - smoothstep(0.585, 0.98, pose.cycle)));
      break;
    case 'cargo':
      sy = Math.max(0.035, cargoFraction(u));
      break;
    case 'payload':
      // A strip set into the roof grows outwards from its midpoint.
      sx = clamp((u.passengerCount ?? 0) / DROPSHIP_CAPACITY, 0.001, 1);
      break;
    case 'crusherL':
    case 'crusherR':
      rz = (r === 'crusherL' ? -1 : 1) * TAU * 2 * pose.spindle;
      tx = (r === 'crusherL' ? -1 : 1) * pose.work * 0.047 * Math.sin(TAU * pose.cycle);
      break;
    case 'cutter':
      rx = -TAU * 3 * pose.spindle;
      break;
    case 'crane':
      if (u.type === 'towrig') {
        rx = -busy * 0.36 + Math.sin(t * 1.6 + id) * 0.038;
        ry = Math.sin(t * 1.4 + id) * (0.09 + 0.18 * busy);
      } else {
        ry = Math.sin(TAU * pose.cycle) * 0.24 * pose.work;
        rx = pose.work * (0.16 - 0.58 * (smoothstep(0.1, 0.47, pose.cycle) - smoothstep(0.61, 0.96, pose.cycle)));
      }
      break;
    case 'jawL':
    case 'jawR':
      ry =
        (r === 'jawL' ? -1 : 1) *
        0.24 *
        (pose.work * (1 - smoothstep(0.03, 0.2, pose.cycle) + smoothstep(0.45, 0.63, pose.cycle)) + busy * 0.68);
      break;
    case 'toolL':
    case 'toolR': {
      const side = r === 'toolL' ? -1 : 1;
      rx = 0.06 + Math.sin(t * 2.5 + id) * 0.036 + busy * (0.43 + side * 0.21 * Math.sin(t * 7.1 + id));
      ry = side * (0.12 - 0.25 * busy);
      break;
    }
    case 'drill':
      rz = t * 2 + busy * Math.sin(t * 14 + id) * 1.8;
      break;
    case 'mast':
    case 'antenna':
      if (!pose.reduced) {
        rx = sm.antennaWhipX;
        rz = sm.antennaWhipZ;
        ty = sm.antennaBob;
      }
      break;
    case 'wingL':
    case 'wingR':
      rz = (r === 'wingL' ? -1 : 1) * (0.08 + (0.19 + 0.29 * speed) * Math.sin(t * 14 + id));
      break;
    case 'hindwingL':
    case 'hindwingR':
      rz = (r === 'hindwingL' ? -1 : 1) * (0.04 + (0.21 + 0.25 * speed) * Math.sin(t * 14 + id - 1.37));
      break;
    case 'rudder':
      ry = 0.07 * Math.sin(t * 3.1 + id);
      rx = 0.16 * speed + 0.085 * Math.sin(t * 4.8 + id);
      break;
    case 'sweepL':
    case 'sweepR':
      ry = (r === 'sweepL' ? -1 : 1) * (0.39 * speed - 0.064 * busy);
      break;
    case 'lift0':
    case 'lift1':
    case 'lift2':
    case 'lift3':
      rx = speed * 0.49;
      break;
    case 'sealedCore':
      ry = t * 0.57;
      ty = 0.022 * Math.sin(t * 2.3 + id);
      break;
    case 'dieL':
    case 'dieR':
      tx = (r === 'dieL' ? -1 : 1) * (u.active ? 0.071 + 0.024 * Math.sin(t * 16) : 0.012);
      break;
    case 'mirrors':
      sx = 1 + 0.073 * Math.sin(t * 4 + id);
      rz = 0.1 * Math.sin(t * 2 + id);
      break;
    case 'talons':
      sy = 1 + 0.16 * Math.sin(t * 9 + id);
      rx = u.active ? 0.15 : 0.02;
      break;
    case 'gyroL':
    case 'gyroR':
      ry = (r === 'gyroL' ? -1 : 1) * t * 2.31;
      break;
    case 'propL':
    case 'propR':
      rz = (r === 'propL' ? -1 : 1) * t * 23;
      break;
    case 'finL':
    case 'finR':
      rz = (r === 'finL' ? -1 : 1) * (0.045 * Math.sin(t * 2 + id) + 0.24 * speed + 0.13 * busy);
      break;
    case 'ventL':
    case 'ventR':
      rz = (r === 'ventL' ? -1 : 1) * (0.26 * busy + 0.2 * speed + 0.046 * Math.sin(t * 2 + id));
      break;
    case 'fan':
      ry = t * 9 + pose.travel * 2;
      break;
    case 'flywheel':
      rx = t * 3 + pose.travel * 2.4 + busy * 1.16 * Math.sin(t * 6.2);
      break;
    case 'piston':
      ty = Math.sin(t * 3 + pose.travel * 5 + id) * (0.021 + 0.083 * speed + 0.034 * busy);
      break;
    case 'core':
      sx = sy = sz = 1 + Math.sin(t * 3.2 + id) * 0.048 + busy * (0.055 + 0.042 * Math.cos(t * 8));
      break;
    case 'coil':
      rz = t * 2.5 + busy * (0.48 * Math.sin(t * 10) + 1.7);
      break;
    case 'podL':
    case 'podR':
      tx = (r === 'podL' ? -1 : 1) * busy * 0.1;
      break;
    case 'exhaust':
      sz = 0.46 + speed * 0.91 + busy * 0.21 + 0.061 * Math.sin(t * 19 + id);
      sx = sy = 0.86 + 0.14 * speed;
      break;
    case 'ring':
      ry = -t * 2.6;
      rx = Math.sin(t * 2 + id) * 0.22;
      break;
    case 'beacon':
      ry = t * 4.5;
      sx = sy = sz = 1 + 0.09 * Math.sin(t * 6 + id);
      break;
    case 'radar':
      ry = t * 2 + id;
      break;
    case 'dish':
      ry = Math.sin(t * 1.8 + id) * 1.1;
      rx = Math.sin(t * 3 + id) * 0.14;
      break;
    case 'crystal':
      ry = t * 1.6;
      ty = Math.sin(t * 3.2 + id) * 0.05;
      break;
    default:
      if (r.startsWith('rotor')) ry = t * 18 * (r === 'rotorR' || r === 'rotor1' || r === 'rotor2' ? -1 : 1);
      else if (r.startsWith('axle')) rx = pose.travel / (part.wheelRadius || p[1] || 0.23);
  }
  // Only joints at the origin can take the identity shortcut. Compose the
  // other joints here to avoid forwarding all 12 scalars across a call.
  if (p[0] === 0 && p[1] === 0 && p[2] === 0) {
    applyDefaultPartTransform(out, base, local, p[0], p[1], p[2], rx, ry, rz, tx, ty, tz, sx, sy, sz);
    return;
  }
  Mat4.fromTRS(local, p[0] + tx, p[1] + ty, p[2] + tz, rx, ry, rz, sx, sy, sz);
  Mat4.multiply(out, base, local);
}
