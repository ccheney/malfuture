import { clamp, lerp, smoothstep } from '../math.js';

// The map is the moving frame of reference. Only Vesper and the cut edge
// move in it, so every road, unit, shadow and fog sample stays registered.
const lifts = new WeakMap<object, number>();

export function setPentadLift(renderer: object, lift: number | null): void {
  if (lift === null || !Number.isFinite(lift)) lifts.delete(renderer);
  else lifts.set(renderer, clamp(lift, 0, 1));
}

export interface PentadLift {
  progress: number;
  weight: number;
}

export function pentadLiftPose(renderer: object, eyeY: number): PentadLift | null {
  const progress = lifts.get(renderer);
  if (progress === undefined) return null;
  // Only the inbound leg hands back to the ordinary orbit. A low camera
  // during the opening conversation must keep the district on the ground.
  const weight = lerp(1, smoothstep(105, 225, eyeY), smoothstep(0.85, 1, progress));
  return weight > 0 ? { progress, weight } : null;
}

type Point = [number, number, number];

export function liftedHomeworldOrigin(orbit: Point, width: number, radius: number, lift: PentadLift): Point {
  const { progress, weight } = lift;
  // Clear the 27-unit keel first, then pick up lateral speed into orbit.
  // The sphere keeps its true radius all the way out to the wide shot.
  const drift = Math.pow(progress, 1.35);
  return [
    lerp(orbit[0], width / 2 + 1980 * drift, weight),
    lerp(orbit[1], -radius - 37 - 2050 * progress, weight),
    lerp(orbit[2], width / 2 - 1070 * drift, weight),
  ];
}
