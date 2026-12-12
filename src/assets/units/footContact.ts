import { VERTEX_STRIDE } from '../../engine/meshBuilder.js';

export const MAX_SWING = 0.48;
const STEPS = 24;

/** Sample the true support point of the sole around the hinge once at load.
 * A wide insect foot can change contact from heel to claw in a single step. */
export function buildFootContact(v: Float32Array): Float32Array {
  const samples = new Float32Array(STEPS + 1);
  for (let i = 0; i <= STEPS; i++) {
    const angle = ((i * 2) / STEPS - 1) * MAX_SWING;
    const c = Math.cos(angle),
      s = Math.sin(angle);
    let y = Infinity;
    for (let j = 0; j < v.length; j += VERTEX_STRIDE) y = Math.min(y, v[j + 1] * c - v[j + 2] * s);
    samples[i] = y;
  }
  return samples;
}

export function contactLift(samples: Float32Array, angle: number): number {
  const x = (angle / MAX_SWING + 1) * STEPS * 0.5;
  const i = Math.min(STEPS - 1, Math.max(0, Math.floor(x)));
  return samples[STEPS / 2] - (samples[i] + (samples[i + 1] - samples[i]) * (x - i));
}
