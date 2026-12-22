import { BIOME, hash2D } from '../../game/map/constants.js';

/** Stable across camera changes and replay seeks. The mesh carries this
 * direction so separate water bodies share the same prevailing wind. */
export function waterWind(seed: number) {
  const angle = 2 * Math.PI * hash2D(0, 0, seed);
  return { x: Math.cos(angle), z: Math.sin(angle) };
}

const isWater = (biome: number) => biome === BIOME.WATER || biome === BIOME.FORD;

/** Water tiles around a vertex, and the share of them that can be crossed. Neighbouring tiles read
 * the same values, which prevents cracks where a crossing meets deep water. */
export function shoreCorner(biomes: ArrayLike<number>, size: number, x: number, z: number) {
  let wet = 0,
    fords = 0;
  for (let j = z - 1; j <= z; j++)
    for (let i = x - 1; i <= x; i++) {
      if (i < 0 || j < 0 || i >= size || j >= size) continue;
      const b = biomes[j * size + i];
      if (isWater(b)) wet++;
      if (b === BIOME.FORD) fords++;
    }
  return { ford: wet ? fords / wet : 0, wet };
}

/** Which of the 3x3 tiles around a water tile are land, one bit each in row order. The shader turns
 * them into a smooth distance to the bank. Off the map counts as water: the sea runs on. */
export function landAround(biomes: ArrayLike<number>, size: number, x: number, z: number) {
  let bits = 0;
  for (let j = 0; j < 3; j++)
    for (let i = 0; i < 3; i++) {
      const tx = x + i - 1,
        tz = z + j - 1;
      if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
      if (!isWater(biomes[tz * size + tx])) bits |= 1 << (j * 3 + i);
    }
  return bits;
}
