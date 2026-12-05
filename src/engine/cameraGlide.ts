/**
 * Scripted camera glides: the opening swoop from mid-map onto the player's Construction Yard, and
 * the short return after a disaster cinematic. The glide writes the camera's position and goal
 * every frame, so pans, zooms and jumps made while it runs are overwritten.
 */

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
 * heading, so Q/E cannot turn the view mid-glide. Returns true once the glide has finished.
 */
export function stepCameraGlide(glide: CameraGlideState, camera: GlideCamera, dt: number): boolean {
  glide.elapsed += Math.max(0, Number.isFinite(dt) ? dt : 0);
  const rawT = Math.min(1, Math.max(0, glide.elapsed / glide.duration));
  const easeT = easeInOutCubic(rawT);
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
