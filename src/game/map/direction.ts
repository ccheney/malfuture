/**
 * Direction helpers for placement code (#47: no transcendental maths in a placement decision).
 *
 * Placement turns a direction into tile offsets and rounds them, so a last-bit difference between
 * JavaScript engines in `Math.sin`, `Math.cos`, `Math.atan2` or `Math.hypot` could move a prop by a
 * tile on one peer. These helpers use only `+ - * /` and `Math.round`, which every engine computes
 * exactly alike. A yaw is kept only as the stored render angle.
 */

export const PI = 3.141592653589793;
export const PI_4 = 0.7853981633974483;
const TWO_PI = 6.283185307179586;
const HALF_PI = 1.5707963267948966;

/**
 * Square root by Newton steps (arithmetic only). The input is first scaled by powers of four into
 * [0.25, 4] (exact in binary floating point), where six steps converge to full precision.
 */
export function sqrtApprox(x: number): number {
  if (x <= 0) return 0;
  let y = x;
  let scale = 1;
  while (y > 4) {
    y *= 0.25;
    scale *= 2;
  }
  while (y < 0.25) {
    y *= 4;
    scale *= 0.5;
  }
  let g = 0.5 * (1 + y);
  for (let i = 0; i < 6; i++) g = 0.5 * (g + y / g);
  return g * scale;
}

/** Approximation of `atan2(fx, fz)` by arithmetic only. Use it for a stored render angle or a bucket. */
export function vectorToYaw(fx: number, fz: number): number {
  if (fx === 0 && fz === 0) return 0;
  const ax = fx < 0 ? -fx : fx;
  const az = fz < 0 ? -fz : fz;
  let base: number;
  if (az >= ax) {
    const u = ax / az;
    base = u * (PI_4 + 0.273 * (1 - u));
  } else {
    const u = az / ax;
    base = PI * 0.5 - u * (PI_4 + 0.273 * (1 - u));
  }
  return fz >= 0 ? (fx >= 0 ? base : -base) : fx >= 0 ? PI - base : -PI + base;
}

/** Unit vector along `(dx, dz)`, or `[0, 1]` for a zero vector. */
export function unitDir(dx: number, dz: number): [number, number] {
  const len = sqrtApprox(dx * dx + dz * dz);
  return len > 1e-9 ? [dx / len, dz / len] : [0, 1];
}

/**
 * Forward vector `[sin(yaw), cos(yaw)]` of a stored yaw, by range reduction and Taylor polynomials
 * (error below 1e-7). For yaws that come from older stages without a direction vector.
 */
export function yawToDir(yaw: number): [number, number] {
  let x = yaw - TWO_PI * Math.round(yaw / TWO_PI);
  let cosSign = 1;
  if (x > HALF_PI) {
    x = PI - x;
    cosSign = -1;
  } else if (x < -HALF_PI) {
    x = -PI - x;
    cosSign = -1;
  }
  const x2 = x * x;
  const s = x * (1 - (x2 / 6) * (1 - (x2 / 20) * (1 - (x2 / 42) * (1 - (x2 / 72) * (1 - x2 / 110)))));
  const c = 1 - (x2 / 2) * (1 - (x2 / 12) * (1 - (x2 / 30) * (1 - (x2 / 56) * (1 - (x2 / 90) * (1 - x2 / 132)))));
  return [s, cosSign * c];
}
