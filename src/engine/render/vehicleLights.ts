import { clamp } from '../math.js';

/** The center bar and both stop lamps are dark in motion. Hysteresis keeps
 * intermittent position samples at rest from repeatedly starting the wipe. */
export interface VehicleLights {
  stopped: boolean;
  bar: number;
  brake: number;
}

export function vehicleLights(speed: number): VehicleLights {
  const stopped = speed < 0.18;
  return { stopped, bar: stopped ? 1 : 0, brake: stopped ? 1 : 0 };
}

export function advanceLights(lights: VehicleLights, speed: number, dt: number, reduced: boolean): void {
  lights.stopped = speed < (lights.stopped ? 0.25 : 0.105);
  if (dt < 0 || dt > 0.35 || reduced) {
    lights.bar = lights.brake = lights.stopped ? 1 : 0;
  } else if (dt > 0) {
    lights.brake = clamp(lights.brake + dt * (lights.stopped ? 16 : -11), 0, 1);
    lights.bar = clamp(lights.bar + dt * (lights.stopped ? 1.85 : -2.15), 0, 1);
  }
}
