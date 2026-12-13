import { MAP_SIZE } from '../../engine/math.js';

// Position, scale, yaw, phase, variant and object ID.
export const CRYSTAL_INSTANCE_STRIDE = 8;
export const MAX_CRYSTAL_INSTANCES = MAP_SIZE * MAP_SIZE;

/** Size for ordinary matches first. Dense maps can still fill every tile. */
export function createCrystalStream(requiredRows = 0): Float32Array {
  let capacity = 1024;
  while (capacity < requiredRows && capacity < MAX_CRYSTAL_INSTANCES) capacity *= 2;
  return new Float32Array(Math.min(capacity, MAX_CRYSTAL_INSTANCES) * CRYSTAL_INSTANCE_STRIDE);
}
