/**
 * RTS Perspective Camera for MALFUTURE.
 * Classic ~48 deg pitch, 45 deg yaw, 34 deg FOV, Q/E +/-20 deg yaw nudge,
 * R reset, clamped [0, WORLD_SIZE] target, clamped [20..102] height, exponential damping.
 */

import {
  WORLD_SIZE,
  clamp,
  lerp,
  lerpAngle,
  Mat4,
  unprojectRay,
  rayIntersectsPlane,
  projectToScreen,
  type ScreenProjection,
} from './math.js';
import { prefersReducedMotion } from '../ui/introSettings.js';

export interface CameraOptions {
  pitchDeg?: number;
  yawDeg?: number;
  yawNudgeMaxDeg?: number;
  fovDeg?: number;
  minHeight?: number;
  maxHeight?: number;
  near?: number;
  far?: number;
  damping?: number;
  targetX?: number;
  targetZ?: number;
  height?: number;
  aspect?: number;
  reducedMotion?: boolean;
}

export const CAMERA_DEFAULTS = {
  pitchDeg: 48,
  yawDeg: 45,
  yawNudgeMaxDeg: 20,
  fovDeg: 34,
  minHeight: 20,
  maxHeight: 102,
  defaultHeight: 48,
  near: 1.0,
  far: 480.0,
  damping: 14.0,
};

const FRUSTUM_NDC_CORNERS: readonly [number, number][] = [
  [-1, 1],
  [1, 1],
  [1, -1],
  [-1, -1],
];

const DEG2RAD = Math.PI / 180;

/** Screen-space reach of impact feel: full strength inside this NDC box, nothing past SHAKE_NDC_OUTER. */
export const SHAKE_NDC_INNER = 0.7;
export const SHAKE_NDC_OUTER = 1.15;

/**
 * How strongly an impact at a world point should shake the camera or flash the screen, from 0 to 1.
 * Measured in screen space (the larger of |ndc.x| and |ndc.y|), so the reach follows the camera height:
 * a blast just off screen at the lowest zoom gives 0, and one on screen at the highest zoom keeps full strength.
 * Points behind the camera give 0. Render-only; never read by the simulation.
 */
export function impactScreenFalloff(
  viewProj: ArrayLike<number> | null | undefined,
  wx: number,
  wy: number,
  wz: number
): number {
  if (!viewProj || viewProj.length < 16 || !Number.isFinite(wx) || !Number.isFinite(wz)) return 0;
  const y = Number.isFinite(wy) ? wy : 0;
  const cx = viewProj[0] * wx + viewProj[4] * y + viewProj[8] * wz + viewProj[12];
  const cy = viewProj[1] * wx + viewProj[5] * y + viewProj[9] * wz + viewProj[13];
  const cw = viewProj[3] * wx + viewProj[7] * y + viewProj[11] * wz + viewProj[15];
  if (!(cw > 1e-4)) return 0;
  const r = Math.max(Math.abs(cx / cw), Math.abs(cy / cw));
  const u = clamp((SHAKE_NDC_OUTER - r) / (SHAKE_NDC_OUTER - SHAKE_NDC_INNER), 0, 1);
  return u * u * (3 - 2 * u);
}

export class RTSCamera {
  pitch: number;
  defaultYaw: number;
  yawNudgeMax: number;
  fovRad: number;
  minHeight: number;
  maxHeight: number;
  near: number;
  far: number;
  damping: number;
  worldMin: number;
  worldMax: number;
  targetX: number;
  targetZ: number;
  height: number;
  /** Render-only altitude of a cinematic focal point. RTS controls normally target ground level. */
  focusElevation = 0;
  yaw: number;
  goalTargetX: number;
  goalTargetZ: number;
  goalHeight: number;
  goalYaw: number;
  aspect: number;
  eye: Float32Array;
  target: Float32Array;
  up: Float32Array;
  view: Float32Array;
  proj: Float32Array;
  viewProj: Float32Array;
  invViewProj: Float32Array;
  steadyInvViewProj: Float32Array;
  private _steadyView: Float32Array;
  private _steadyViewProj: Float32Array;
  private _steadyEye: Float32Array;
  private _steadyTarget: Float32Array;
  private _steadyUp: Float32Array;
  private _shake: number;
  private _shakeTime: number;
  private _reducedMotion: boolean;

  constructor(options: CameraOptions = {}) {
    this.pitch = (options.pitchDeg ?? CAMERA_DEFAULTS.pitchDeg) * DEG2RAD;
    this.defaultYaw = (options.yawDeg ?? CAMERA_DEFAULTS.yawDeg) * DEG2RAD;
    this.yawNudgeMax = (options.yawNudgeMaxDeg ?? CAMERA_DEFAULTS.yawNudgeMaxDeg) * DEG2RAD;
    this.fovRad = (options.fovDeg ?? CAMERA_DEFAULTS.fovDeg) * DEG2RAD;

    this.minHeight = options.minHeight ?? CAMERA_DEFAULTS.minHeight;
    this.maxHeight = options.maxHeight ?? CAMERA_DEFAULTS.maxHeight;
    this.near = options.near ?? CAMERA_DEFAULTS.near;
    this.far = options.far ?? CAMERA_DEFAULTS.far;
    this.damping = options.damping ?? CAMERA_DEFAULTS.damping;
    this.worldMin = 0;
    this.worldMax = WORLD_SIZE;

    const initX = clamp(options.targetX ?? WORLD_SIZE * 0.5, this.worldMin, this.worldMax);
    const initZ = clamp(options.targetZ ?? WORLD_SIZE * 0.5, this.worldMin, this.worldMax);
    const initH = clamp(options.height ?? CAMERA_DEFAULTS.defaultHeight, this.minHeight, this.maxHeight);

    this.targetX = initX;
    this.targetZ = initZ;
    this.height = initH;
    this.yaw = this.defaultYaw;

    this.goalTargetX = initX;
    this.goalTargetZ = initZ;
    this.goalHeight = initH;
    this.goalYaw = this.defaultYaw;

    this.aspect = options.aspect ?? 16 / 9;
    this.eye = new Float32Array(3);
    this.target = new Float32Array([initX, 0, initZ]);
    this.up = new Float32Array([0, 1, 0]);

    this.view = Mat4.create();
    this.proj = Mat4.create();
    this.viewProj = Mat4.create();
    this.invViewProj = Mat4.create();
    this.steadyInvViewProj = Mat4.create();
    this._steadyView = Mat4.create();
    this._steadyViewProj = Mat4.create();
    this._steadyEye = new Float32Array(3);
    this._steadyTarget = new Float32Array([initX, 0, initZ]);
    this._steadyUp = new Float32Array([0, 1, 0]);

    this._shake = 0;
    this._shakeTime = 0;
    this._reducedMotion = options.reducedMotion !== undefined ? Boolean(options.reducedMotion) : prefersReducedMotion();

    this.updateMatrices();
  }

  get reducedMotion(): boolean {
    return this._reducedMotion;
  }

  /**
   * Toggle reduced-motion mode. When enabled, camera shake clamps to 0 and glides snap cleanly.
   */
  setReducedMotion(enabled: boolean): void {
    this._reducedMotion = Boolean(enabled);
    if (this._reducedMotion) {
      this._shake = 0;
      this._shakeTime = 0;
      this.updateMatrices();
    }
  }

  /**
   * Add transient impact camera shake (clamped <= 1.0) for heavy blasts & building collapses.
   * When world coordinates (worldX, worldZ) are provided, scales by impactScreenFalloff, so blasts off screen
   * add nothing at any camera height.
   */
  addShake(amount: number, worldX?: number, worldZ?: number, worldY = 0): void {
    if (this._reducedMotion) {
      this._shake = 0;
      return;
    }
    let amt = Number(amount) || 0;
    if (amt <= 0) return;
    if (
      typeof worldX === 'number' &&
      typeof worldZ === 'number' &&
      Number.isFinite(worldX) &&
      Number.isFinite(worldZ)
    ) {
      const atten = impactScreenFalloff(this.viewProj, worldX, worldY, worldZ);
      if (atten <= 0) return;
      amt *= atten;
    }
    this._shake = clamp(this._shake + amt, 0, 1.0);
  }

  setAspect(width: number, height: number): void {
    const safeH = Math.max(1, height);
    const nextAspect = Math.max(0.1, width / safeH);
    if (Math.abs(nextAspect - this.aspect) > 1e-5) {
      this.aspect = nextAspect;
      this.updateMatrices();
    }
  }

  /**
   * Pan camera in camera-aligned horizontal plane (dx = screen right, dz = screen down/back),
   * or directly in world XZ if worldSpace=true.
   */
  panBy(dx: number, dz: number, worldSpace = false): void {
    if (worldSpace) {
      this.goalTargetX = clamp(this.goalTargetX + dx, this.worldMin, this.worldMax);
      this.goalTargetZ = clamp(this.goalTargetZ + dz, this.worldMin, this.worldMax);
      return;
    }

    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);
    // Screen right = (cosY, 0, sinY); Screen down (-forward) = (-sinY, 0, cosY)
    const wx = dx * cosY - dz * sinY;
    const wz = dx * sinY + dz * cosY;

    this.goalTargetX = clamp(this.goalTargetX + wx, this.worldMin, this.worldMax);
    this.goalTargetZ = clamp(this.goalTargetZ + wz, this.worldMin, this.worldMax);
  }

  /**
   * Pan directly in world XZ coordinates.
   */
  panWorld(dwx: number, dwz: number): void {
    this.panBy(dwx, dwz, true);
  }

  /**
   * Zoom camera height proportionally with current goalHeight (positive zooms out, negative zooms in).
   */
  zoomBy(delta: number): void {
    if (!Number.isFinite(delta) || delta === 0) return;
    const baseH = Math.max(this.minHeight, this.goalHeight);
    const factor = Math.exp(clamp(delta / CAMERA_DEFAULTS.defaultHeight, -2.5, 2.5));
    this.goalHeight = clamp(baseH * factor, this.minHeight, this.maxHeight);
  }

  /**
   * Nudge yaw around default 45 deg, clamped within +/-20 deg.
   */
  nudgeYaw(deltaRad: number): void {
    const minYaw = this.defaultYaw - this.yawNudgeMax;
    const maxYaw = this.defaultYaw + this.yawNudgeMax;
    this.goalYaw = clamp(this.goalYaw + deltaRad, minYaw, maxYaw);
  }

  /**
   * Smoothly (or immediately) reset yaw back to default 45 deg.
   */
  resetYaw(immediate = false): void {
    this.goalYaw = this.defaultYaw;
    if (immediate) {
      this.yaw = this.defaultYaw;
      this.updateMatrices();
    }
  }

  /**
   * Jump camera target to world (wx, wz). Pass immediate=true to snap without damping.
   */
  jumpTo(wx: number, wz: number, immediate = false): void {
    this.goalTargetX = clamp(wx, this.worldMin, this.worldMax);
    this.goalTargetZ = clamp(wz, this.worldMin, this.worldMax);
    if (immediate) {
      this.targetX = this.goalTargetX;
      this.targetZ = this.goalTargetZ;
      this.updateMatrices();
    }
  }

  /**
   * Advance exponential damping, decay camera shake, and recompute matrices.
   */
  update(dt: number): void {
    const safeDt = Math.max(0, dt);
    const t = 1 - Math.exp(-this.damping * safeDt);
    this.targetX = clamp(lerp(this.targetX, this.goalTargetX, t), this.worldMin, this.worldMax);
    this.targetZ = clamp(lerp(this.targetZ, this.goalTargetZ, t), this.worldMin, this.worldMax);
    this.height = clamp(lerp(this.height, this.goalHeight, t), this.minHeight, this.maxHeight);
    this.yaw = lerpAngle(this.yaw, this.goalYaw, t);

    if (this._shake > 0.0005) {
      this._shakeTime += safeDt;
      this._shake *= Math.exp(-7.5 * safeDt);
      if (this._shake < 0.001) this._shake = 0;
    }

    this.updateMatrices();
  }

  updateMatrices(): void {
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    let sx = 0;
    let sy = 0;
    let sz = 0;
    let pitchKick = 0;
    let rollKick = 0;
    if (!this._reducedMotion && this._shake > 0.0005) {
      const trauma = this._shake * this._shake;
      const amp = trauma * 0.52 * (this.height / CAMERA_DEFAULTS.defaultHeight);
      const st = this._shakeTime;
      sx = (Math.sin(st * 67.3) + 0.5 * Math.cos(st * 113.7)) * amp;
      sy = Math.sin(st * 83.1 + 1.3) * 0.45 * amp;
      sz = (Math.cos(st * 71.9 + 0.7) + 0.5 * Math.sin(st * 127.3)) * amp;
      if (this._shake > 0.25) {
        pitchKick = Math.sin(st * 53.9 + 0.4) * trauma * 0.016;
        rollKick = Math.cos(st * 47.3 + 1.1) * trauma * 0.015;
      }
    }

    // Home districts allow a higher overview. Ease the lens down a few
    // degrees beyond the normal zoom limit to keep the map rim out of frame.
    const viewPitch = this.pitch + clamp((this.height - CAMERA_DEFAULTS.maxHeight) / 43, 0, 1) * 4.5 * DEG2RAD;
    const effPitch = clamp(viewPitch + pitchKick, 0.25, 1.45);
    const camDist = this.height / Math.sin(viewPitch);
    const horizDist = pitchKick !== 0 ? camDist * Math.cos(effPitch) : this.height / Math.tan(viewPitch);
    const eyeY = pitchKick !== 0 ? camDist * Math.sin(effPitch) : this.height;

    if (rollKick !== 0) {
      const sr = Math.sin(rollKick);
      this.up[0] = cosY * sr;
      this.up[1] = Math.cos(rollKick);
      this.up[2] = sinY * sr;
    } else {
      this.up[0] = 0;
      this.up[1] = 1;
      this.up[2] = 0;
    }

    // At yaw=45 deg, eye sits SW of target looking NE (+X East, -Z North)
    this.target[0] = this.targetX + sx;
    this.target[1] = this.focusElevation + sy;
    this.target[2] = this.targetZ + sz;

    this.eye[0] = this.targetX - sinY * horizDist + sx;
    this.eye[1] = this.focusElevation + eyeY + sy;
    this.eye[2] = this.targetZ + cosY * horizDist + sz;

    Mat4.lookAt(this.view, this.eye, this.target, this.up);
    Mat4.perspective(this.proj, this.fovRad, this.aspect, this.near, this.far);
    Mat4.multiply(this.viewProj, this.proj, this.view);
    Mat4.invert(this.invViewProj, this.viewProj);

    if (sx === 0 && sy === 0 && sz === 0 && pitchKick === 0 && rollKick === 0) {
      this.steadyInvViewProj.set(this.invViewProj);
    } else {
      const steadyHoriz = this.height / Math.tan(viewPitch);
      this._steadyTarget[0] = this.targetX;
      this._steadyTarget[1] = this.focusElevation;
      this._steadyTarget[2] = this.targetZ;
      this._steadyEye[0] = this.targetX - sinY * steadyHoriz;
      this._steadyEye[1] = this.focusElevation + this.height;
      this._steadyEye[2] = this.targetZ + cosY * steadyHoriz;
      Mat4.lookAt(this._steadyView, this._steadyEye, this._steadyTarget, this._steadyUp);
      Mat4.multiply(this._steadyViewProj, this.proj, this._steadyView);
      Mat4.invert(this.steadyInvViewProj, this._steadyViewProj);
    }
  }

  /**
   * Unproject screen pixel coordinates (sx, sy) onto horizontal ground plane y=planeY.
   * Returns [wx, wy, wz] or null if ray does not hit plane.
   */
  screenToWorld(sx: number, sy: number, width: number, height: number, planeY = 0): [number, number, number] | null {
    if (width <= 0 || height <= 0) return null;
    this.setAspect(width, height);
    const ndcX = (sx / width) * 2 - 1;
    const ndcY = 1 - (sy / height) * 2;
    const ray = unprojectRay(ndcX, ndcY, this.steadyInvViewProj);
    return rayIntersectsPlane(ray, planeY);
  }

  /**
   * Project world (wx, wy, wz) to pixel coordinates { x, y, ndcZ, visible }.
   */
  worldToScreen(wx: number, wy: number, wz: number, width: number, height: number): ScreenProjection | null {
    if (width <= 0 || height <= 0) return null;
    this.setAspect(width, height);
    return projectToScreen(wx, wy, wz, this.viewProj, width, height);
  }

  private _frustumQuad: Array<[number, number]> = [
    [0, 0],
    [0, 0],
    [0, 0],
    [0, 0],
  ];

  /**
   * Return 4 [wx, wz] points representing the viewport frustum projected onto y=planeY
   * in corner order [topLeft, topRight, bottomRight, bottomLeft] for minimap rendering.
   */
  getFrustumGroundQuad(planeY = 0): Array<[number, number]> {
    const m = this.steadyInvViewProj;
    const ndcCoords: readonly [number, number][] = FRUSTUM_NDC_CORNERS;
    for (let i = 0; i < 4; i++) {
      const ndcX = ndcCoords[i][0];
      const ndcY = ndcCoords[i][1];
      const nw = m[3] * ndcX + m[7] * ndcY - m[11] + m[15] || 1;
      const ox = (m[0] * ndcX + m[4] * ndcY - m[8] + m[12]) / nw;
      const oy = (m[1] * ndcX + m[5] * ndcY - m[9] + m[13]) / nw;
      const oz = (m[2] * ndcX + m[6] * ndcY - m[10] + m[14]) / nw;

      const fw = m[3] * ndcX + m[7] * ndcY + m[11] + m[15] || 1;
      const fx = (m[0] * ndcX + m[4] * ndcY + m[8] + m[12]) / fw;
      const fy = (m[1] * ndcX + m[5] * ndcY + m[9] + m[13]) / fw;
      const fz = (m[2] * ndcX + m[6] * ndcY + m[10] + m[14]) / fw;

      const rx = fx - ox;
      const ry = fy - oy;
      const rz = fz - oz;
      const len = Math.hypot(rx, ry, rz) || 1;
      const dx = rx / len;
      const dy = ry / len;
      const dz = rz / len;

      const out = this._frustumQuad[i];
      if (Math.abs(dy) >= 1e-5) {
        const t = (planeY - oy) / dy;
        if (t >= 0) {
          out[0] = ox + dx * t;
          out[1] = oz + dz * t;
          continue;
        }
      }
      out[0] = this.targetX + dx * 80;
      out[1] = this.targetZ + dz * 80;
    }
    return this._frustumQuad;
  }
}

export { RTSCamera as Camera };
