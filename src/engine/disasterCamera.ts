/**
 * Disaster camera takeover (render-side only). A disaster cinematic in the sim (`disasters.cinematic`)
 * freezes the world and locks every command. Siege Protocol fires its wave-synced Dreadnought Fall
 * with `skipCinematic`, so the world keeps running there; this module still takes the camera for
 * that crash's impact phase, so the player watches the hulk fall and hit. The focus comes only from
 * the fields `DisasterSystem.packNet` sends, so guests and replays see the same shot, and nothing
 * here writes sim state.
 */

import { snapCameraFocus } from './cameraPath.js';
import { freighterPose, ORBITAL_CRASH_FALL_EASE } from './render/cataclysmMotion.js';
import { snapshotDelay, type RenderClock } from './render/motion.js';

/** Height the camera holds while it watches an orbital crash (the sim's orbital cinematic height). */
export const ORBITAL_CRASH_CAMERA_HEIGHT = 74;
/** Corridor fraction the camera looks at when the hulk enters the atmosphere (sim: `_enterOrbitalImpactPhase`). */
export const ORBITAL_CRASH_TRACK_START = 0.45;
/** Ease the sim applies to the hulk's fall progress before it tracks it (sim: `Math.pow(rawProg, 1.35)`). */
export { ORBITAL_CRASH_FALL_EASE };
/** Rate the takeover's goal follows the focus, per second. */
const TAKEOVER_TRACK_RATE = 6.5;
/** Rate the camera follows the takeover's goal, per second. */
const TAKEOVER_FOLLOW_RATE = 10.0;
/** The sim keeps cinematic focus this far inside the world edge. */
const FOCUS_EDGE_MARGIN = 12;

interface DisasterCinematicLike {
  active?: boolean;
  timeLeft?: number;
  type?: string;
  kind?: string;
  label?: string;
  title?: string;
  subtitle?: string;
  focusX: number;
  focusZ: number;
  targetHeight?: number;
}

interface CorridorPointLike {
  x: number;
  z: number;
}

interface ActiveDisasterLike {
  type?: string;
  label?: string;
  phase?: string;
  timeLeft?: number;
  wx?: number;
  wz?: number;
  corridorStart?: CorridorPointLike | null;
  corridorEnd?: CorridorPointLike | null;
  freighterPos?: { progress?: number; x?: number; y?: number; z?: number } | null;
}

export interface DisasterSystemCameraLike {
  sim?: RenderClock;
  cinematic?: DisasterCinematicLike | null;
  activeDisaster?: ActiveDisasterLike | null;
}

export interface DisasterCameraTakeover {
  /** `cinematic`: the sim's hard lock (world frozen, commands locked). `camera`: only the camera is taken. */
  mode: 'cinematic' | 'camera';
  kind: string;
  label: string;
  subtitle: string;
  focusX: number;
  focusZ: number;
  targetHeight: number;
  flight?: ActiveDisasterLike['freighterPos'];
}

function clampNum(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function lerpNum(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Where the camera looks during an orbital crash's impact phase: along the reentry corridor while
 * the hulk falls (the same track the sim's orbital cinematic follows), then on the crater once the
 * hulk is down (`freighterPos` is cleared at touchdown).
 */
const _orbitalFocusScratch = { x: 0, z: 0 };
const _orbitalEndFallback = { x: 0, z: 0 };
const _orbitalFocusArg = {
  wx: 0,
  wz: 0,
  corridorStart: undefined,
  corridorEnd: undefined,
  freighterPos: undefined,
} as ActiveDisasterLike & { wx: number; wz: number };

export function orbitalCrashCameraFocus(
  d: ActiveDisasterLike & { wx: number; wz: number },
  out: { x: number; z: number } = { x: 0, z: 0 }
): { x: number; z: number } {
  const start = d.corridorStart;
  const fp = d.freighterPos;
  if (!start || !fp) {
    out.x = d.wx;
    out.z = d.wz;
    return out;
  }
  let end = d.corridorEnd;
  if (!end) {
    _orbitalEndFallback.x = d.wx;
    _orbitalEndFallback.z = d.wz;
    end = _orbitalEndFallback;
  }
  const rawProg = clampNum(Number.isFinite(fp.progress) ? (fp.progress as number) : 0, 0, 1);
  const fallProgress = Math.pow(rawProg, ORBITAL_CRASH_FALL_EASE);
  const trackFrac = clampNum(ORBITAL_CRASH_TRACK_START + (1 - ORBITAL_CRASH_TRACK_START) * fallProgress, 0, 1);
  out.x = lerpNum(start.x, end.x, trackFrac);
  out.z = lerpNum(start.z, end.z, trackFrac);
  return out;
}

/**
 * The camera takeover for this frame, or null. The sim's own cinematic wins; otherwise a Dreadnought
 * Fall in its impact phase takes the camera without locking commands. Nothing takes the camera once
 * the match is over.
 */
export function resolveDisasterCameraTakeover(
  disasters: DisasterSystemCameraLike | null | undefined,
  opts: { gameOver?: boolean; worldSize?: number; alpha?: number } = {},
  out?: DisasterCameraTakeover
): DisasterCameraTakeover | null {
  if (!disasters || opts.gameOver) return null;
  const cin = disasters.cinematic;
  if (cin && cin.active && (cin.timeLeft ?? 0) > 0) {
    const res = out ?? ({} as DisasterCameraTakeover);
    res.flight = freighterPose(disasters.activeDisaster?.freighterPos, snapshotDelay(disasters.sim, opts.alpha));
    res.mode = 'cinematic';
    res.kind = cin.type || cin.kind || 'orbital_crash';
    res.label = cin.label || cin.title || '';
    res.subtitle = cin.subtitle || '';
    res.focusX = cin.focusX;
    res.focusZ = cin.focusZ;
    res.targetHeight = cin.targetHeight || ORBITAL_CRASH_CAMERA_HEIGHT;
    return res;
  }
  const d = disasters.activeDisaster;
  if (!d || d.type !== 'orbital_crash' || d.phase !== 'impact' || !((d.timeLeft ?? 0) > 0)) return null;
  const wx = d.wx;
  const wz = d.wz;
  if (typeof wx !== 'number' || typeof wz !== 'number' || !Number.isFinite(wx) || !Number.isFinite(wz)) return null;
  _orbitalFocusArg.wx = wx;
  _orbitalFocusArg.wz = wz;
  _orbitalFocusArg.corridorStart = d.corridorStart;
  _orbitalFocusArg.corridorEnd = d.corridorEnd;
  _orbitalFocusArg.freighterPos = freighterPose(d.freighterPos, snapshotDelay(disasters.sim, opts.alpha));
  const focus = orbitalCrashCameraFocus(_orbitalFocusArg, _orbitalFocusScratch);
  const worldSize = opts.worldSize;
  const lo = FOCUS_EDGE_MARGIN;
  const hi = Number.isFinite(worldSize) ? (worldSize as number) - FOCUS_EDGE_MARGIN : Infinity;
  const res = out ?? ({} as DisasterCameraTakeover);
  res.flight = _orbitalFocusArg.freighterPos;
  res.mode = 'camera';
  res.kind = 'orbital_crash';
  res.label = d.label || 'DREADNOUGHT FALL';
  res.subtitle = 'ORBITAL DREADNOUGHT ENTERING ATMOSPHERE — CAMERA LOCKED';
  res.focusX = clampNum(focus.x, lo, hi);
  res.focusZ = clampNum(focus.z, lo, hi);
  res.targetHeight = ORBITAL_CRASH_CAMERA_HEIGHT;
  return res;
}

/** The pose a takeover holds the camera at, smoothed toward the focus. */
export interface DisasterCameraPose {
  elevation: number;
  goalX: number;
  goalZ: number;
  goalHeight: number;
  x: number;
  z: number;
  height: number;
  yaw: number;
}

/** The camera fields a takeover drives. `RTSCamera` satisfies it. */
export interface DisasterTakeoverCamera {
  focusElevation?: number;
  readonly reducedMotion?: boolean;
  targetX: number;
  targetZ: number;
  goalTargetX: number;
  goalTargetZ: number;
  height: number;
  goalHeight: number;
  goalYaw: number;
  minHeight: number;
  maxHeight: number;
  worldMin: number;
  worldMax: number;
}

/** Start a takeover from where the camera is now. */
export function beginDisasterCameraPose(camera: DisasterTakeoverCamera): DisasterCameraPose {
  return {
    elevation: camera.focusElevation ?? 0,
    goalX: camera.goalTargetX,
    goalZ: camera.goalTargetZ,
    goalHeight: camera.goalHeight,
    x: camera.targetX,
    z: camera.targetZ,
    height: camera.height,
    yaw: camera.goalYaw,
  };
}

/**
 * Move the pose toward the takeover's focus by `dt` seconds (when `running`), then write it to the
 * camera. The write happens every frame, paused or not, so pans, zooms, turns and jumps made during
 * the takeover never move the view off the crash.
 */
export function stepDisasterCameraPose(
  pose: DisasterCameraPose,
  takeover: DisasterCameraTakeover,
  camera: DisasterTakeoverCamera,
  dt: number,
  running: boolean
): void {
  if (running && dt > 0) {
    const trackBlend = clampNum(1 - Math.exp(-dt * TAKEOVER_TRACK_RATE), 0, 1);
    const followBlend = clampNum(1 - Math.exp(-dt * TAKEOVER_FOLLOW_RATE), 0, 1);
    // Follow the actual reentry altitude. A ground-only camera looks under
    // the hull until the last second, especially when facing up the corridor.
    const flight = camera.reducedMotion ? null : takeover.flight;
    const altitude = flight?.y ?? 0;
    pose.elevation += ((Number.isFinite(altitude) ? altitude : 0) - pose.elevation) * followBlend;
    const gx = clampNum(flight?.x ?? takeover.focusX, camera.worldMin, camera.worldMax);
    const gz = clampNum(flight?.z ?? takeover.focusZ, camera.worldMin, camera.worldMax);
    const gh = clampNum(flight ? 100 : takeover.targetHeight, camera.minHeight, camera.maxHeight);
    pose.goalX += (gx - pose.goalX) * trackBlend;
    pose.goalZ += (gz - pose.goalZ) * trackBlend;
    pose.goalHeight += (gh - pose.goalHeight) * trackBlend;
    pose.x += (pose.goalX - pose.x) * followBlend;
    pose.z += (pose.goalZ - pose.z) * followBlend;
    pose.height += (pose.goalHeight - pose.height) * followBlend;
  }
  camera.focusElevation = pose.elevation;
  snapCameraFocus(camera, pose.x, pose.z, pose.height);
  // Heading is held at the goal it had when the takeover began; the camera eases onto it as usual.
  camera.goalYaw = pose.yaw;
}
