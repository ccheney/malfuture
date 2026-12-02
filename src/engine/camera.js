/**
 * RTS Perspective Camera for POSTFLESH.
 * Classic ~48 deg pitch, 45 deg yaw, 34 deg FOV, Q/E +/-20 deg yaw nudge,
 * R reset, clamped [0, 160] target, clamped [22..58] height, exponential damping.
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
} from './math.js';

export const CAMERA_DEFAULTS = {
  pitchDeg: 48,
  yawDeg: 45,
  yawNudgeMaxDeg: 20,
  fovDeg: 34,
  minHeight: 22,
  maxHeight: 58,
  defaultHeight: 38,
  near: 1.0,
  far: 240.0,
  damping: 14.0,
};

const DEG2RAD = Math.PI / 180;

export class RTSCamera {
  constructor(options = {}) {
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
    const initH = clamp(
      options.height ?? CAMERA_DEFAULTS.defaultHeight,
      this.minHeight,
      this.maxHeight,
    );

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

    this.updateMatrices();
  }

  setAspect(width, height) {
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
  panBy(dx, dz, worldSpace = false) {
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
  panWorld(dwx, dwz) {
    this.panBy(dwx, dwz, true);
  }

  /**
   * Zoom camera height by delta (positive zooms out, negative zooms in).
   */
  zoomBy(delta) {
    this.goalHeight = clamp(this.goalHeight + delta, this.minHeight, this.maxHeight);
  }

  /**
   * Nudge yaw around default 45 deg, clamped within +/-20 deg.
   */
  nudgeYaw(deltaRad) {
    const minYaw = this.defaultYaw - this.yawNudgeMax;
    const maxYaw = this.defaultYaw + this.yawNudgeMax;
    this.goalYaw = clamp(this.goalYaw + deltaRad, minYaw, maxYaw);
  }

  /**
   * Smoothly (or immediately) reset yaw back to default 45 deg.
   */
  resetYaw(immediate = false) {
    this.goalYaw = this.defaultYaw;
    if (immediate) {
      this.yaw = this.defaultYaw;
      this.updateMatrices();
    }
  }

  /**
   * Jump camera target to world (wx, wz). Pass immediate=true to snap without damping.
   */
  jumpTo(wx, wz, immediate = false) {
    this.goalTargetX = clamp(wx, this.worldMin, this.worldMax);
    this.goalTargetZ = clamp(wz, this.worldMin, this.worldMax);
    if (immediate) {
      this.targetX = this.goalTargetX;
      this.targetZ = this.goalTargetZ;
      this.updateMatrices();
    }
  }

  /**
   * Advance exponential damping and recompute matrices.
   */
  update(dt) {
    const t = 1 - Math.exp(-this.damping * Math.max(0, dt));
    this.targetX = clamp(lerp(this.targetX, this.goalTargetX, t), this.worldMin, this.worldMax);
    this.targetZ = clamp(lerp(this.targetZ, this.goalTargetZ, t), this.worldMin, this.worldMax);
    this.height = clamp(lerp(this.height, this.goalHeight, t), this.minHeight, this.maxHeight);
    this.yaw = lerpAngle(this.yaw, this.goalYaw, t);
    this.updateMatrices();
  }

  updateMatrices() {
    const horizDist = this.height / Math.tan(this.pitch);
    const sinY = Math.sin(this.yaw);
    const cosY = Math.cos(this.yaw);

    // At yaw=45 deg, eye sits SW of target looking NE (+X East, -Z North)
    this.target[0] = this.targetX;
    this.target[1] = 0;
    this.target[2] = this.targetZ;

    this.eye[0] = this.targetX - sinY * horizDist;
    this.eye[1] = this.height;
    this.eye[2] = this.targetZ + cosY * horizDist;

    Mat4.lookAt(this.view, this.eye, this.target, this.up);
    Mat4.perspective(this.proj, this.fovRad, this.aspect, this.near, this.far);
    Mat4.multiply(this.viewProj, this.proj, this.view);
    Mat4.invert(this.invViewProj, this.viewProj);
  }

  /**
   * Unproject screen pixel coordinates (sx, sy) onto horizontal ground plane y=planeY.
   * Returns [wx, wy, wz] or null if ray does not hit plane.
   */
  screenToWorld(sx, sy, width, height, planeY = 0) {
    if (width <= 0 || height <= 0) return null;
    this.setAspect(width, height);
    const ndcX = (sx / width) * 2 - 1;
    const ndcY = 1 - (sy / height) * 2;
    const ray = unprojectRay(ndcX, ndcY, this.invViewProj);
    return rayIntersectsPlane(ray, planeY);
  }

  /**
   * Project world (wx, wy, wz) to pixel coordinates { x, y, ndcZ, visible }.
   */
  worldToScreen(wx, wy, wz, width, height) {
    if (width <= 0 || height <= 0) return null;
    this.setAspect(width, height);
    return projectToScreen(wx, wy, wz, this.viewProj, width, height);
  }

  /**
   * Return 4 [wx, wz] points representing the viewport frustum projected onto y=planeY
   * in corner order [topLeft, topRight, bottomRight, bottomLeft] for minimap rendering.
   */
  getFrustumGroundQuad(planeY = 0) {
    const corners = [
      [-1, 1],
      [1, 1],
      [1, -1],
      [-1, -1],
    ];
    return corners.map(([ndcX, ndcY]) => {
      const ray = unprojectRay(ndcX, ndcY, this.invViewProj);
      const hit = rayIntersectsPlane(ray, planeY);
      if (hit) {
        return [hit[0], hit[2]];
      }
      // Safe fallback if ray is nearly parallel to horizon
      return [
        this.targetX + ray.dx * 80,
        this.targetZ + ray.dz * 80,
      ];
    });
  }
}

export { RTSCamera as Camera };
