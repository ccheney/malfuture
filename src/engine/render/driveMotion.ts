import { SIM_DT } from '../../game/config.js';
import { angleDiff, clamp, lerp } from '../math.js';

export interface UnitMotionState {
  lastX: number;
  lastZ: number;
  lastTick: number | null;
  accumDt: number;
  trackX: number;
  trackZ: number;
  vx: number;
  vz: number;
  prevVx?: number;
  prevVz?: number;
  speed: number;
  wakeVisible?: boolean;
  wakeMoving?: boolean;
  yaw: number;
  angularVel: number;
  smoothedAccel: number;
  accel: number;
  driveSpeed: number;
  pitch: number;
}

/**
 * Measure velocity from consecutive simulation samples. Hold the target
 * through the entire interval, letting the suspension respond every frame.
 * The previous implementation treated frames between ticks as deceleration.
 */
export function updateDriveMotion(
  state: UnitMotionState,
  tick: number | null,
  x: number,
  z: number,
  heading: number,
  visible: boolean,
  dt: number,
  suspensionBlend: number,
  steeringBlend: number
) {
  if (!visible) {
    state.wakeMoving = false;
    state.wakeVisible = false;
  }
  if (dt <= 0.0001) return;
  state.accumDt += dt;
  const dx = x - state.lastX,
    dz = z - state.lastZ;
  const elapsed =
    tick != null && state.lastTick != null
      ? (tick - state.lastTick) * SIM_DT
      : dx || dz || state.accumDt >= SIM_DT
        ? state.accumDt
        : 0;
  if (elapsed !== 0) {
    const reset = elapsed < 0 || elapsed > 0.35 || dx * dx + dz * dz > 100 || !state.wakeVisible || !visible;
    state.lastTick = tick;
    state.lastX = x;
    state.lastZ = z;
    state.accumDt = 0;
    state.prevVx = state.vx;
    state.prevVz = state.vz;
    state.vx = reset ? 0 : dx / elapsed;
    state.vz = reset ? 0 : dz / elapsed;
    state.speed = Math.hypot(state.vx, state.vz);
    state.wakeMoving = state.speed > 0.01;
    state.wakeVisible = visible;
    if (reset) {
      state.trackX = x;
      state.trackZ = z;
      state.yaw = heading;
      state.accel = state.smoothedAccel = state.angularVel = state.pitch = state.driveSpeed = 0;
    } else {
      const along = (state.vx - state.prevVx) * Math.sin(heading) + (state.vz - state.prevVz) * Math.cos(heading);
      state.accel = clamp(along / elapsed, -28, 28);
    }
  }
  const turn = clamp(angleDiff(state.yaw, heading) / dt, -6, 6);
  state.angularVel = lerp(state.angularVel, turn, steeringBlend);
  state.yaw = heading;
  state.driveSpeed = lerp(state.driveSpeed, state.speed, suspensionBlend);
  state.smoothedAccel = lerp(state.smoothedAccel, state.accel, suspensionBlend);
  state.pitch = lerp(state.pitch, clamp(-state.smoothedAccel * 0.018, -0.14, 0.14), steeringBlend);
}
