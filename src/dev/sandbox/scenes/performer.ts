import { smoothstep } from '../../../engine/math.js';
import { VERTEX_STRIDE } from '../../../engine/meshBuilder.js';
import { joint, type XYZ, type ActingPose } from '../../../engine/animation/rig.js';

function hinge(parent: Float32Array, pivot: XYZ, rotation: XYZ) {
  const local = joint(parent, pivot, rotation);
  return joint(local, [-pivot[0], -pivot[1], -pivot[2]]);
}

export function actorJoints(p: ActingPose) {
  const base = joint(null, [p.x, -4, 0], [0, p.yaw, 0], 8 / 171);
  const chest = hinge(base, [0, 97, 0], p.spine);
  const head = hinge(chest, [0, 146, -1], p.head);
  const arms = p.hands.map((hand, k) => {
    const s = k ? 1 : -1;
    const [x, y, z] = hand.shoulder;
    const upper = hinge(chest, [s * 15.26, 135.21, -4.41], [x, y, z - s * 0.3]);
    const lower = hinge(upper, [s * 22.69, 111.1, -4], [hand.elbow[0] + 0.24, hand.elbow[1], hand.elbow[2] - s * 0.08]);
    const wrist = hinge(lower, [s * 32.12, 88.36, 2.15], hand.wrist);
    const curled = hinge(wrist, [s * 34.5, 81, 3], [0, 0, -s * hand.curl * 1.65]);
    return { upper, lower, wrist, curled };
  });
  return { base, chest, head, arms };
}

// Fit the rehearsal's poses to the imported, shoulder-relaxed bind mesh.
// The two UV slots in this vertex-colour preview carry the arm skin weights.
export function poseGenesis(src: Float32Array, out: Float32Array, role: string, p: ActingPose) {
  const { base, chest, head, arms } = actorJoints(p);
  out.set(src);
  for (let i = 0; i < src.length; i += VERTEX_STRIDE) {
    const x = src[i],
      ax = Math.abs(x),
      side = x > 0 ? 1 : 0;
    let y = src[i + 1],
      z = src[i + 2];
    let a = base,
      b = chest,
      u = smoothstep(88, 115, y);
    if (y > 140 && role !== 'sleeves') {
      a = chest;
      b = head;
      u = smoothstep(140, 149, y);
      if (role === 'body' && z > 6) {
        const mouth = (1 - smoothstep(2.3, 4, ax)) * (1 - smoothstep(153, 154, y));
        const bottom = 1 - smoothstep(152, 152.23, y);
        y -= p.jaw * mouth * bottom * 1.57 * smoothstep(146, 150, y);
        if (ax < 5.8 && ax > 1.1 && y > 157 && y < 161.8) {
          if (y >= 159.68) y += p.shock * 0.46 - p.anger * (4.1 - ax) * 0.22;
          else if (z > 8.25) y += (158.5 - y) * p.blink * 0.94;
        }
      }
    } else if ((role === 'body' && src[i + 6] > 0.001) || role === 'sleeves') {
      const arm = arms[side],
        upper = role === 'sleeves' ? 1 - smoothstep(130, 140, y) : src[i + 6],
        lower = role === 'sleeves' ? 1 - smoothstep(106, 117, y) : src[i + 7];
      a = chest;
      b = arm.upper;
      u = upper;
      if (lower > 0) {
        a = arm.upper;
        b = arm.lower;
        u = lower;
      }
      if (y < 92) {
        a = arm.lower;
        b = arm.wrist;
        u = 1 - smoothstep(85, 92, y);
      }
      if (y < 82) {
        a = arm.wrist;
        b = arm.curled;
        u = (1 - smoothstep(77, 82, y)) * (z > 4.3 ? 1 - p.hands[side].point : 1);
      }
    } else if (y < 90) {
      const w = 1 - smoothstep(19, 86, y);
      y += p.lift[side] * 0.125 * w;
      z += p.feet[side] * 0.105 * w;
    }
    const nx = src[i + 3],
      ny = src[i + 4],
      nz = src[i + 5];
    for (let k = 0; k < 3; k++) {
      const xx = a[k] + u * (b[k] - a[k]),
        yy = a[k + 4] + u * (b[k + 4] - a[k + 4]),
        zz = a[k + 8] + u * (b[k + 8] - a[k + 8]);
      out[i + k] = xx * x + yy * y + zz * z + a[k + 12] + u * (b[k + 12] - a[k + 12]);
      out[i + k + 3] = xx * nx + yy * ny + zz * nz;
    }
  }
}
