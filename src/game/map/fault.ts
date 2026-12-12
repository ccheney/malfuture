import { MAP_SIZE, smoothstep } from '../../engine/math.js';
import { hash2D, normalizeSeed, valueNoise2D } from './constants.js';

type FaultMap = { id?: string; seed?: number };

/**
 * Nearest wall of a tilted fault block in tile coordinates (first tile centre at 0.5, 0.5).
 * Positive on the uplifted side. Shared with the terrain material so the strata follow the grade.
 */
export function createFaultSampler(map: FaultMap): (tx: number, tz: number) => number {
  const seed = (map.seed ?? 0) ^ normalizeSeed(map.id);
  const angle = hash2D(1, 0, seed) * Math.PI;
  const nx = Math.cos(angle);
  const nz = Math.sin(angle);
  const halfWidth = 15 + hash2D(2, 0, seed) * 23;
  const polarity = hash2D(3, 0, seed) < 0.5 ? -1 : 1;
  return (tx, tz) => {
    const x = tx - MAP_SIZE * 0.5;
    const z = tz - MAP_SIZE * 0.5;
    const along = z * nx - x * nz;
    const across = x * nx + z * nz;
    // Long bends and short fractured edges. Offset each face independently so they
    // splay and narrow without crossing or producing a seam down the middle.
    const meander = (valueNoise2D(along / 43, 0, seed) - 0.5) * 21;
    const face = across + meander;
    const side = face < 0 ? 1 : 2;
    const erosion =
      (valueNoise2D(along / 13, side, seed) - 0.5) * 6 + (valueNoise2D(along / 4, side, seed + 1) - 0.5) * 1.8;
    return polarity * (Math.abs(face) - halfWidth + erosion * smoothstep(0, 9, Math.abs(face)));
  };
}
