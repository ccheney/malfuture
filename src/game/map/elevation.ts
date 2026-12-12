/**
 * Elevate the finished map after route and pad planning, before any props sample the ground.
 * Every change is an offset from the authored surface. Roads can climb with the surrounding
 * hills, but water, raised crossings and starting areas stay at their original heights.
 */
import { smoothstep } from '../../engine/math.js';
import { BIOME, valueNoise2D, type GameMapLike, type TilePoint } from './constants.js';
import { createFaultSampler } from './fault.js';
import { computeSlopeField } from './fields.js';
import { maglevBlocksTile } from './maglevClearance.js';
import { syncMapCornerHeights } from './roadStage.js';

// Limit the new grade along all eight directions, including diagonals tested by pathfinding.
// A pair can only lose uplift, so these forward and backward passes converge to the least
// adjustment that keeps the existing steps (including impassable drops) on the same side of 1.45.
function gradeSlopes(heights: Float32Array, lift: Float64Array, grade: Float32Array, size: number): void {
  // Edges are visited from their eastern or southern endpoint. Revisit only
  // endpoints touched by the last lowering, especially on long paved approaches.
  const active = new Uint8Array(lift.length + size + 1).fill(1);
  let changed = false;
  const lower = (i: number, amount: number): void => {
    lift[i] = amount;
    active[i] = active[i + 1] = active[i + size - 1] = active[i + size] = active[i + size + 1] = 1;
    changed = true;
  };
  const constrain = (a: number, b: number, distance: number): void => {
    const margin = Math.abs(1.45 - Math.abs(heights[a] - heights[b]));
    // Even the same offset on both ends can round a Float32 pair across the step threshold.
    if (margin < 0.00001) {
      if (lift[a]) lower(a, 0);
      if (lift[b]) lower(b, 0);
      return;
    }
    if (lift[a] === lift[b]) return;
    // A flat pad rises as one slab. Outside its perimeter the neighbouring slope takes over.
    const slope = grade[a] && grade[b] ? Math.min(grade[a], grade[b]) : grade[a] + grade[b];
    const limit = Math.min(slope * distance, margin - 0.00001);
    if (lift[a] > lift[b] + limit) {
      lower(a, lift[b] + limit);
    } else if (lift[b] > lift[a] + limit) {
      lower(b, lift[a] + limit);
    }
  };
  let direction = 1;
  do {
    changed = false;
    for (let n = 0; n < lift.length; n++) {
      const i = direction > 0 ? n : lift.length - n - 1;
      if (!active[i]) continue;
      active[i] = 0;
      const x = i % size;
      if (x > 0) constrain(i, i - 1, 1);
      if (i < size) continue;
      constrain(i, i - size, 1);
      if (x > 0) constrain(i, i - size - 1, Math.SQRT2);
      if (x < size - 1) constrain(i, i - size + 1, Math.SQRT2);
    }
    direction = -direction;
  } while (changed);
}

export function applyTerrainElevation(map: GameMapLike): void {
  const { size, seed, biomes, heights } = map;
  const lift = new Float64Array(heights.length);
  const grade = new Float32Array(heights.length);
  const fault = createFaultSampler(map);
  const geology = map.mapTheme?.naturalSet;
  const strength = geology === 'highland' || geology === 'volcanic' ? 1.15 : geology === 'marsh' ? 0.8 : 1;
  const clearSquare = (field: Float32Array | Float64Array, x: number, z: number, r: number): void => {
    for (let tz = Math.max(0, z - r); tz <= Math.min(size - 1, z + r); tz++) {
      const row = tz * size;
      field.fill(0, row + Math.max(0, x - r), row + Math.min(size, x + r + 1));
    }
  };

  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const i = z * size + x;
      const biome = biomes[i];
      if (biome === BIOME.CONCRETE) grade[i] = 0;
      else if (maglevBlocksTile(map.maglevRoute, i)) grade[i] = 0.09;
      else if (biome === BIOME.ASPHALT || map.fields?.distToDistrict[i] === 0) grade[i] = 0.14;
      else grade[i] = biome === BIOME.CLIFF ? 0.85 : 0.46;
      // Retain the defensive tiers and the four symmetric Vitrix corner plateaus.
      if ((map.siege || map.survival || map.gauntlet || map.id === 'vitrix_basin') && heights[i] >= 1.1) continue;
      let nearestSq = Infinity;
      for (const sp of map.spawns) {
        nearestSq = Math.min(nearestSq, (x - sp.tx) ** 2 + (z - sp.tz) ** 2);
      }
      if (nearestSq <= 16 ** 2) continue;
      const approach = smoothstep(16, 36, Math.sqrt(nearestSq));
      const distance = fault(x + 0.5, z + 0.5);
      const rock = valueNoise2D(x / 35, z / 35, seed + 803) * 0.8 + valueNoise2D(x / 13, z / 13, seed + 872) * 0.2;
      // Two broad benches, a deeply eroded foot and a short scarp that dips away
      // much more gradually on the far side of the uplifted block.
      const shelves = 1.45 * smoothstep(0.25, 0.45, rock) + 1.8 * smoothstep(0.56, 0.72, rock);
      const foot = smoothstep(-16, -3, distance) * (1 - smoothstep(-3, 6, distance));
      const block = smoothstep(-3, 3, distance) * (1 - smoothstep(3, 39, distance));
      lift[i] = approach * strength * ((shelves + rock * 0.5) * (1 - 0.75 * foot) + (2.7 + rock) * block);
    }
  }
  // Pin the tile apron too. The four incident tiles contribute to each mesh corner.
  for (let i = 0; i < biomes.length; i++) {
    const b = biomes[i];
    if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.FORD || b === BIOME.RAMP) {
      clearSquare(lift, i % size, Math.floor(i / size), 1);
    }
  }
  for (const span of [...(map.bridges ?? []), ...(map.viaducts ?? []), ...(map.tunnels ?? [])]) {
    for (const tile of span.tiles) clearSquare(lift, tile.tx, tile.tz, 1);
  }
  const levelPad = (tile: TilePoint, radius: number): void => clearSquare(grade, tile.tx, tile.tz, radius);
  for (const station of map.waystations ?? []) levelPad(station, 3);
  for (const tower of map.techLandmarks ?? []) levelPad(tower, 2);
  for (const garrison of map.garrisons ?? []) levelPad(garrison, 2);
  for (const site of map.sceneSites ?? []) {
    if (site.padRadius) levelPad(site, Math.ceil(site.padRadius));
  }
  gradeSlopes(heights, lift, grade, size);
  for (let i = 0; i < heights.length; i++) heights[i] += lift[i];
  syncMapCornerHeights(map, heights);
  if (map.fields) map.fields.slope = computeSlopeField(heights, size);
  for (const field of map.scrapFields ?? []) field.y = map.getHeightAtWorld(field.x, field.z);
}
