// Column-major parent-to-child transforms. Pose evaluation never advances a
// clock, so a cut, replay or backward seek can sample the exact same instant.
import { Mat4 } from '../math.js';
export type XYZ = [number, number, number];
export function joint(parent: Float32Array | null, [x, y, z]: XYZ, [rx, ry, rz]: XYZ = [0, 0, 0], scale = 1) {
  const local = Mat4.fromTRS(Mat4.create(), x, y, z, rx, ry, rz, scale, scale, scale);
  return parent ? Mat4.multiply(local, parent, local) : local;
}
export function position(m: Float32Array): XYZ {
  return [m[12], m[13], m[14]];
}
export function interpolate(a: XYZ, b: XYZ, u: number): XYZ {
  return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u];
}

export interface Expression {
  jaw: number;
  blink: number;
  gaze: number;
  anger: number;
  shock: number;
  round: number;
}
export interface ArmPose {
  shoulder: XYZ;
  elbow: XYZ;
  wrist: XYZ;
  curl: number;
  point: number;
}
export interface ActingPose extends Expression {
  x: number;
  yaw: number;
  spine: XYZ;
  head: XYZ;
  sway: number;
  hands: [ArmPose, ArmPose];
  feet: [number, number];
  lift: [number, number];
  breath: number;
}
