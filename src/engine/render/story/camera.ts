import { clamp, Mat4 } from '../../math.js';
import type { RenderCameraLike } from '../../renderer.js';
import type { Lens } from './compose.js';

const rad = Math.PI / 180;

// The tactical camera cannot look up at launch towers or focus on the
// punch marks of a ticket. This camera has its own optics and never
// changes the player's aim, height limits, input or saved camera pose.
export class StoryCamera implements RenderCameraLike {
  readonly eye = new Float32Array(3);
  readonly target = new Float32Array(3);
  readonly view = Mat4.create();
  readonly proj = Mat4.create();
  readonly viewProj = Mat4.create();
  readonly invViewProj = Mat4.create();
  targetX = 0;
  targetZ = 0;
  height = 0;
  private fov = 40 * rad;
  private near = 0.05;
  private far = 540;
  private orbital = false;

  lookAt(aim: Lens, x: number, y: number, z: number, orbital = false) {
    const yaw = aim.yaw * rad;
    const pitch = clamp(aim.pitch, -89.95, 89.95) * rad;
    const distance = Math.max(0.05, aim.distance);
    this.fov = clamp(aim.fov, 5, 115) * rad;
    this.orbital = orbital;
    this.near = orbital ? 1 : clamp(distance * 0.003, 0.015, 0.7);
    this.far = orbital ? 2500 : Math.max(510, distance + 380);
    this.targetX = this.target[0] = x + aim.x;
    this.target[1] = y + aim.y;
    this.targetZ = this.target[2] = z + aim.z;
    this.eye[0] = this.targetX - Math.sin(yaw) * distance * Math.cos(pitch);
    this.eye[1] = this.target[1] + distance * Math.sin(pitch);
    // The broad-phase prop culler measures from the ground. Measuring
    // from a tower's crown clips the streets behind it as the lens pans.
    this.height = Math.max(0.1, this.eye[1]);
    this.eye[2] = this.targetZ + Math.cos(yaw) * distance * Math.cos(pitch);
    Mat4.lookAt(this.view, this.eye, this.target, [0, 1, 0]);
  }

  setAspect(w: number, h: number) {
    const aspect = w / Math.max(h, 1);
    const framing = Math.max(1, (this.orbital ? 16 / 9 : 1.6) / Math.max(0.6, aspect));
    Mat4.perspective(this.proj, 2 * Math.atan(Math.tan(this.fov / 2) * framing), aspect, this.near, this.far);
    Mat4.multiply(this.viewProj, this.proj, this.view);
    Mat4.invert(this.invViewProj, this.viewProj);
  }
}
