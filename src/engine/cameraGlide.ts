/**
 * Scripted camera glides: the opening swoop from mid-map onto the player's Construction Yard, and
 * the short return after a disaster cinematic. The glide writes the camera's position and goal
 * every frame, so pans, zooms and jumps made while it runs are overwritten.
 */

import { introGlideProgress } from './introTimeline.js';

export interface CameraGlideState {
  elapsed: number;
  duration: number;
  fromX: number;
  fromZ: number;
  fromHeight: number;
  toX: number;
  toZ: number;
  toHeight: number;
  /**
   * The opening glide. User input never ends it early: clicks, drags, keys, the wheel, the minimap
   * and the jump hotkeys all wait until the camera reaches the base. Only a forced cancel (loading a
   * save, a review pose) ends it.
   */
  locked: boolean;
}

/** The camera fields a glide drives. `RTSCamera` satisfies it. */
export interface GlideCamera {
  targetX: number;
  targetZ: number;
  goalTargetX: number;
  goalTargetZ: number;
  height: number;
  goalHeight: number;
  yaw: number;
  goalYaw: number;
  defaultYaw: number;
  reducedMotion?: boolean;
}

/** Seconds the opening glide takes to reach the player's base. */
export const OPENING_GLIDE_DURATION_SEC = 3.2;

/** Seconds the camera takes to return to where it was after a disaster cinematic. */
export const CINEMATIC_RETURN_GLIDE_DURATION_SEC = 0.9;

export function createCameraGlide(
  from: { x: number; z: number; height: number },
  to: { x: number; z: number; height: number },
  duration: number,
  locked: boolean
): CameraGlideState {
  return {
    elapsed: 0,
    duration: Math.max(0.001, duration),
    fromX: from.x,
    fromZ: from.z,
    fromHeight: from.height,
    toX: to.x,
    toZ: to.z,
    toHeight: to.height,
    locked,
  };
}

/** Whether a cancel request ends the glide. A locked glide ends only on a forced cancel. */
export function canCancelCameraGlide(glide: CameraGlideState | null | undefined, force = false): boolean {
  return Boolean(glide) && (force || !glide!.locked);
}

/** Whether user camera controls are held while this glide runs. */
export function isCameraGlideLocked(glide: CameraGlideState | null | undefined): boolean {
  return Boolean(glide?.locked);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Advance the glide by `dt` seconds and write the camera. A locked glide also holds the default
 * heading, so Q/E cannot turn the view mid-glide. When reduced motion is active, advancing glides
 * snap cleanly to their destination. Returns true once the glide has finished.
 */
export function stepCameraGlide(
  glide: CameraGlideState,
  camera: GlideCamera,
  dt: number,
  reducedMotion?: boolean
): boolean {
  const safeDt = Math.max(0, Number.isFinite(dt) ? dt : 0);
  const reduced = reducedMotion ?? Boolean(camera.reducedMotion);
  if (reduced && safeDt > 0) {
    glide.elapsed = glide.duration;
  } else {
    glide.elapsed += safeDt;
  }
  const rawT = Math.min(1, Math.max(0, glide.elapsed / glide.duration));
  const easeT = glide.locked ? introGlideProgress(rawT) : easeInOutCubic(rawT);
  const curX = glide.fromX + (glide.toX - glide.fromX) * easeT;
  const curZ = glide.fromZ + (glide.toZ - glide.fromZ) * easeT;
  const curH = glide.fromHeight + (glide.toHeight - glide.fromHeight) * easeT;
  camera.targetX = curX;
  camera.goalTargetX = curX;
  camera.targetZ = curZ;
  camera.goalTargetZ = curZ;
  camera.height = curH;
  camera.goalHeight = curH;
  if (glide.locked) {
    camera.yaw = camera.defaultYaw;
    camera.goalYaw = camera.defaultYaw;
  }
  return rawT >= 1;
}

/** The map fields the opening glide's start point reads. */
export interface OpeningGlideMapLike {
  urbanDistricts?: Array<{
    x?: number;
    z?: number;
    wx?: number;
    wz?: number;
    tx?: number;
    tz?: number;
    w?: number;
    h?: number;
  }>;
  bridges?: Array<{
    x?: number;
    z?: number;
    wx?: number;
    wz?: number;
    tx?: number;
    tz?: number;
    w?: number;
    h?: number;
  }>;
}

/**
 * Where the opening glide starts: 72% of the way from the map centre to the first urban district (or
 * the first bridge, or the centre itself), kept 12 units inside the map edge, at the default height
 * plus 16, capped at the camera's highest.
 */
export function resolveOpeningGlideStart(
  map: OpeningGlideMapLike | null | undefined,
  worldSize: number,
  tileSize: number,
  defaultHeight: number,
  maxHeight: number
): { x: number; z: number; height: number } {
  const focalDistrict = Array.isArray(map?.urbanDistricts) ? map!.urbanDistricts![0] : null;
  const focalBridge = Array.isArray(map?.bridges) ? map!.bridges![0] : null;
  const focal = focalDistrict || focalBridge;
  const centre = worldSize * 0.5;
  const fx =
    focal && typeof (focal.x ?? focal.wx) === 'number'
      ? Number(focal.x ?? focal.wx)
      : focal && typeof focal.tx === 'number'
        ? (focal.tx + (Number(focal.w ?? 0) * 0.5 || 0.5)) * tileSize
        : centre;
  const fz =
    focal && typeof (focal.z ?? focal.wz) === 'number'
      ? Number(focal.z ?? focal.wz)
      : focal && typeof focal.tz === 'number'
        ? (focal.tz + (Number(focal.h ?? 0) * 0.5 || 0.5)) * tileSize
        : centre;
  const clampEdge = (v: number): number => Math.min(worldSize - 12, Math.max(12, v));
  return {
    x: clampEdge(fx * 0.72 + centre * 0.28),
    z: clampEdge(fz * 0.72 + centre * 0.28),
    height: Math.min(maxHeight, defaultHeight + 16),
  };
}
