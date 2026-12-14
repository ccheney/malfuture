import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';
import { clamp, smoothstep } from '../../engine/math.js';
import { joint, type XYZ } from '../../engine/animation/rig.js';
import { Sculpt, paint } from './sculpt.js';
import { Figure, peach, dark, wrap, tan, steel, red } from './echoShape.js';
import { echoHead, drawFace, type FaceRegions } from './echoHead.js';
import { torso, cargo, belt, boots } from './echo.js';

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

// Bind every moving surface once. Rigid pieces share the same draw path as
// other multipart game assets. Only the face and weight-bearing legs deform.
export function buildEchoRig() {
  const regions: FaceRegions = { skinEnd: 0, eyes: [], irises: [], brows: [], lips: 0 };
  const face = drawFace(regions);
  const hair = new Sculpt().merge(echoHead(true), -4, -1219, -11);
  // Undo the illustration's lean so the head joint controls the eyeline.
  const unrolled = new Sculpt().merge(hair, { rot: [0, 0, -0.49] });
  const crown = new Sculpt().merge(unrolled, { rot: [0, 0.57, 0] });
  // Close the crown behind the headset in the reverse shot.
  crown.oval(paint('30314c'), [0, 28, -16], 79, 73, 74);
  const top = new Figure(),
    legs = new Figure();
  torso(top);
  cargo(legs);
  belt(legs);
  boots(legs);
  // Centre the spine over the pelvis for the neutral stance.
  const tv = top._verts;
  for (let i = 0; i < tv.length; i += VERTEX_STRIDE) tv[i] -= 86 * smoothstep(760, 1050, tv[i + 1]);
  const pieces: Record<string, Sculpt> = { face, crown, top, legs };
  for (const side of [-1, 1]) {
    const upper = new Sculpt(),
      lower = new Sculpt(),
      hand = new Sculpt();
    upper.loft(peach, [
      [-211, 17, 17],
      [-198, 25, 25],
      [-164, 23, 24],
      [-85, 32, 32],
      [-30, 42, 43],
      [0, 42, 45],
      [24, 33, 34],
      [36, 18, 18],
      [39, 4, 4],
    ]);
    if (side === 1) {
      for (let i = 0; i < 4; i++) {
        const y = -116 + i * 13;
        upper.loft(i % 2 ? wrap : paint('b55c75'), [
          [y, 34 + i * 2, 35 + i * 2, 0, 0, -3],
          [y + 16, 36 + i * 2, 37 + i * 2, 0, 0, 4],
        ]);
      }
      upper.panel(steel, [36, -31, 21], [17, 22, 6], 0.24, 0.95);
      upper.panel(red, [39, -30, 22], [9, 10, 5], 0.24, 0.95);
    }
    lower.loft(peach, [
      [-204, 18, 18],
      [-154, 21, 22],
      [-61, 31, 32],
      [-14, 27, 28],
      [6, 24, 24],
      [21, 16, 16],
      [25, 4, 4],
    ]);
    for (let j = 0; j < 3; j++) {
      const y = -190 + j * 16;
      lower.loft(j === 1 ? wrap : paint('76415d'), [
        [y, 26, 26, 0, 0, -3],
        [y + 18, 27, 27, 0, 0, 3],
      ]);
    }
    lower.loft(dark, [
      [-204, 25, 25],
      [-186, 26, 26],
    ]);
    lower.panel(tan, [side * 24, -195, 0], [7, 18, 24]);
    lower.panel(steel, [side * 28, -195, 0], [4, 11, 13]);
    hand.loft(dark, [
      [-71, 13, 32],
      [-61, 21, 40],
      [-32, 23, 36],
      [0, 19, 23],
      [7, 15, 19],
    ]);
    hand.line(peach, 10, [-side * 12, -19, 23], [-side * 22, -40, 45], [-side * 29, -57, 50]);
    hand.oval(peach, [-side * 29, -57, 50], 10, 10, 10);
    pieces['upper' + side] = upper;
    pieces['lower' + side] = lower;
    pieces['palm' + side] = hand;
    for (let i = 0; i < 4; i++) {
      const digit = new Sculpt(),
        tip = new Sculpt();
      const l = [27, 31, 29, 23][i];
      digit.loft(
        peach,
        [
          [-l - 4, 6, 6],
          [-l, 8, 8],
          [-4, 9, 9],
          [4, 7, 7],
        ],
        12
      );
      tip.loft(
        peach,
        [
          [-l - 2, 3, 3],
          [-l + 1, 6, 6],
          [-l + 6, 7, 7],
          [-3, 8, 8],
          [4, 6, 6],
        ],
        12
      );
      tip.panel(red, [side * 6.8, -l + 8, 0], [2, 10, 8]);
      pieces['knuckle' + side + i] = digit;
      pieces['tip' + side + i] = tip;
    }
  }
  return { meshes: Object.fromEntries(Object.entries(pieces).map(([k, b]) => [k, b.build()])), regions };
}

const scale = 8 / 1342;
export function echoJoints(p: ActingPose) {
  const root = joint(null, [p.x, -4, 0], [0, p.yaw, 0], scale);
  const legs = joint(root, [45, 0, 0]);
  const chest = joint(root, [0, 773 + p.breath, 0], p.spine);
  const top = joint(chest, [45, -773, 0]);
  const neck = joint(chest, [0, 355, 0], p.head);
  const face = joint(neck, [0, 91, 11]);
  const bones: Record<string, Float32Array> = { legs, top, face, crown: joint(face, [0, 0, 0], [0, 0, p.sway]) };
  for (const s of [-1, 1]) {
    const arm = p.hands[s === 1 ? 1 : 0];
    const shoulder = joint(chest, [s * 104, 267, 0], arm.shoulder);
    const elbow = joint(shoulder, [0, -195, 0], arm.elbow);
    const wrist = joint(elbow, [0, -199, 0], arm.wrist);
    bones['upper' + s] = shoulder;
    bones['lower' + s] = elbow;
    bones['palm' + s] = wrist;
    for (let i = 0; i < 4; i++) {
      const curl = arm.curl * (i === 0 ? 1 - arm.point : 1);
      const digit = joint(wrist, [0, -60, 27 - i * 18], [(1.5 - i) * 0.09 * (1 - curl), 0, -s * curl * 1.3]);
      bones['knuckle' + s + i] = digit;
      bones['tip' + s + i] = joint(digit, [0, -[27, 31, 29, 23][i], 0], [0, 0, -s * curl * 1.55]);
    }
  }
  return bones;
}

export function poseFace(rest: Float32Array, out: Float32Array, r: FaceRegions, p: Expression) {
  out.set(rest);
  for (let n = 0; n < r.skinEnd; n++) {
    const i = n * VERTEX_STRIDE;
    const w = 1 - smoothstep(-80, -32, rest[i + 1]);
    out[i + 1] -= p.jaw * w * 11;
    out[i + 2] -= p.jaw * w * 2;
  }
  for (const [a, b] of r.eyes) {
    for (let i = a * VERTEX_STRIDE; i < b * VERTEX_STRIDE; i += VERTEX_STRIDE) {
      const y = rest[i + 1],
        x = Math.abs(rest[i]);
      const lid = (x - 29) * 0.12 - 3;
      const aperture = (1 - p.blink * 0.96) * (1 + p.shock * 0.45 - p.anger * 0.14);
      out[i + 1] = lid + (y - lid) * aperture;
      out[i + 2] -= p.blink * (y < 3 ? 1.35 : 0);
    }
  }
  for (const [a, b] of r.irises) {
    for (let i = a * VERTEX_STRIDE; i < b * VERTEX_STRIDE; i += VERTEX_STRIDE) {
      // Track the partner across the cheek's curvature.
      const shift = p.gaze * (1 - p.blink);
      out[i] += shift;
      out[i + 2] -= (shift * rest[i]) / 61;
    }
  }
  for (const [a, b] of r.brows) {
    for (let i = a * VERTEX_STRIDE; i < b * VERTEX_STRIDE; i += VERTEX_STRIDE) {
      const d = (Math.abs(rest[i]) - 32) / 22;
      out[i + 1] += p.anger * (d * 6 - 3.5) + p.shock * (7 - 5 * d);
      out[i + 2] += p.shock * 3;
    }
  }
  for (let i = r.lips * VERTEX_STRIDE; i < rest.length; i += VERTEX_STRIDE) {
    const x = rest[i],
      y = rest[i + 1];
    const a = Math.abs(x) / 20;
    const opening = 0.15 + p.jaw * 1.38;
    out[i] = x * (1 - p.round * 0.46 + p.anger * 0.15);
    out[i + 1] = -47 + (y + 45) * opening - 7 * p.jaw - (p.anger * 6 + p.shock * 2) * a * a;
    out[i + 2] = 73 - out[i] * out[i] * 0.012 + p.round * 2;
  }
}

export function poseLegs(rest: Float32Array, out: Float32Array, p: ActingPose) {
  out.set(rest);
  for (let i = 0; i < rest.length; i += VERTEX_STRIDE) {
    const x = rest[i] + 45,
      y = rest[i + 1];
    const foot = x < 0 ? 0 : 1;
    const weight = 1 - smoothstep(140, 712, y);
    const knee = Math.sin(Math.PI * weight);
    // Express the planted contact in the rotated root's local space.
    const stride = p.feet[foot] * Math.sign(p.yaw);
    out[i] += Math.cos(p.yaw) * stride * weight;
    out[i + 1] += p.lift[foot] * weight + p.breath * (1 - weight);
    out[i + 2] +=
      Math.sin(p.yaw) * stride * weight + knee * (p.lift[foot] * 1.3 + clamp(Math.abs(stride) * 0.14, 0, 22));
  }
}
