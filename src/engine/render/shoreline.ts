import { BIOME, hash2D } from '../../game/map/constants.js';
import { TILE_SIZE } from '../math.js';

/** Stable across camera changes and replay seeks. The mesh carries this
 * direction so separate water bodies share the same prevailing wind. */
export function waterWind(seed: number) {
  const angle = 2 * Math.PI * hash2D(0, 0, seed);
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

/** Offset a shared vertex into a rounded bay or back from a projecting point.
 * Both banks of a one-cell channel retain their centres and a visible inlet.
 * Shared depth/ford values prevent cracks where a crossing meets deep water. */
export function shoreCorner(biomes: ArrayLike<number>, size: number, x: number, z: number, seed: number) {
  let dx = 0,
    dz = 0,
    wet = 0,
    fords = 0;
  for (let j = -1; j <= 0; j++)
    for (let i = -1; i <= 0; i++) {
      if (x + i < 0 || z + j < 0 || x + i >= size || z + j >= size) continue;
      const b = biomes[(z + j) * size + x + i];
      if (b !== BIOME.WATER && b !== BIOME.FORD) continue;
      wet++;
      if (b === BIOME.FORD) fords++;
      dx += i * 2 + 1;
      dz += j * 2 + 1;
    }
  const jitter = hash2D(x, z, seed) - 0.5;
  const scale = wet === 3 ? -0.21 : wet === 1 ? 0.245 : 0.041;
  const amount = (scale + 0.09 * jitter) * TILE_SIZE;
  const ford = wet ? fords / wet : 0;
  return { x: x === 0 || x === size ? 0 : dx * amount, z: z === 0 || z === size ? 0 : dz * amount, ford, wet, dx, dz };
}
