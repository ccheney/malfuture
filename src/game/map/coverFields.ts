/**
 * Cover field fairness (#112).
 *
 * A cover field stays on a map only where the map's fields are fair to every player:
 * each spawn's walk distance to its nearest field must sit inside the 15% band used for
 * contested objectives (#64). Everything here is pure: callers pass spawn walk distances in.
 */

import { computeSpawnWalkableDistanceFields, FIELD_DIST_UNREACHABLE } from './fields.js';

/** Largest allowed spread of nearest-field walk distances between spawns. */
export const COVER_FIELD_FAIRNESS_TOLERANCE = 0.15;

/**
 * For every spawn, the walk distance to its nearest field among `fieldIndices`.
 * `walkDist[f][s]` is the walk distance from spawn `s` to field `f` (`Infinity` when unreachable).
 */
export function nearestCoverFieldWalkPerSpawn(
  walkDist: ReadonlyArray<ReadonlyArray<number>>,
  fieldIndices: ReadonlyArray<number>,
  spawnCount: number
): number[] {
  const nearest = new Array<number>(spawnCount).fill(Infinity);
  for (let i = 0; i < fieldIndices.length; i++) {
    const row = walkDist[fieldIndices[i]];
    if (!row) continue;
    for (let s = 0; s < spawnCount; s++) {
      const d = row[s];
      if (Number.isFinite(d) && d < nearest[s]) nearest[s] = d;
    }
  }
  return nearest;
}

/**
 * Spread of nearest-field walk distances between spawns: `(max - min) / mean`.
 * `0` with fewer than two spawns, `Infinity` when any spawn cannot reach a field.
 */
export function coverFieldWalkSpread(nearestPerSpawn: ReadonlyArray<number>): number {
  if (nearestPerSpawn.length < 2) return 0;
  let min = Infinity;
  let max = 0;
  let sum = 0;
  for (let s = 0; s < nearestPerSpawn.length; s++) {
    const d = nearestPerSpawn[s];
    if (!Number.isFinite(d)) return Infinity;
    if (d < min) min = d;
    if (d > max) max = d;
    sum += d;
  }
  return (max - min) / Math.max(1, sum / nearestPerSpawn.length);
}

/**
 * Picks the cover fields that may stay on a map.
 *
 * `groups` lists field indices that were placed together (one per player); a lone field is a
 * group of one. Groups are tried largest first, then in the given order, and a group is kept
 * only if the kept set stays within `tolerance`. A group that would make the map unfair is
 * dropped whole. Returns the kept field indices in ascending order.
 */
export function selectFairCoverFields(
  walkDist: ReadonlyArray<ReadonlyArray<number>>,
  groups: ReadonlyArray<ReadonlyArray<number>>,
  spawnCount: number,
  tolerance = COVER_FIELD_FAIRNESS_TOLERANCE
): number[] {
  const order = groups.map((g, i) => ({ g, i })).filter((e) => e.g.length > 0);
  order.sort((a, b) => b.g.length - a.g.length || a.i - b.i);
  const kept: number[] = [];
  for (let k = 0; k < order.length; k++) {
    const trial = kept.concat(order[k].g);
    const spread = coverFieldWalkSpread(nearestCoverFieldWalkPerSpawn(walkDist, trial, spawnCount));
    if (spread <= tolerance + 1e-9) kept.push(...order[k].g);
  }
  return kept.sort((a, b) => a - b);
}

/**
 * Groups cover fields one per player, for `selectFairCoverFields`. Each group takes, for spawn 0, a
 * free field at walk d, and for every other spawn the free field whose walk from that spawn is
 * closest to d; of all such groups the one whose spawns' nearest-field walks are most even is taken
 * first, then the next from the fields left. Fields left over become groups of one, in index order.
 * Pure and deterministic.
 */
export function groupCoverFieldsBySpawn(
  walkDist: ReadonlyArray<ReadonlyArray<number>>,
  spawnCount: number
): number[][] {
  const groups: number[][] = [];
  const used = new Set<number>();
  const walk = (f: number, s: number): number => {
    const d = walkDist[f]?.[s];
    return d !== undefined && Number.isFinite(d) ? d : Infinity;
  };
  while (spawnCount >= 2 && walkDist.length - used.size >= spawnCount) {
    let bestGroup: number[] | null = null;
    let bestSpread = Infinity;
    for (let f0 = 0; f0 < walkDist.length; f0++) {
      if (used.has(f0)) continue;
      const d = walk(f0, 0);
      if (!Number.isFinite(d)) continue;
      const group = [f0];
      for (let s = 1; s < spawnCount; s++) {
        let pick = -1;
        let gap = Infinity;
        for (let f = 0; f < walkDist.length; f++) {
          if (used.has(f) || group.includes(f)) continue;
          const g = Math.abs(walk(f, s) - d);
          if (g < gap) {
            gap = g;
            pick = f;
          }
        }
        if (pick < 0) break;
        group.push(pick);
      }
      if (group.length < spawnCount) continue;
      const spread = coverFieldWalkSpread(nearestCoverFieldWalkPerSpawn(walkDist, group, spawnCount));
      if (spread < bestSpread) {
        bestSpread = spread;
        bestGroup = group;
      }
    }
    if (!bestGroup) break;
    for (const f of bestGroup) used.add(f);
    groups.push(bestGroup);
  }
  for (let f = 0; f < walkDist.length; f++) if (!used.has(f)) groups.push([f]);
  return groups;
}

/**
 * Walk distance in tiles from a spawn distance field to tile (tx, tz). A field centre can sit on a
 * blocked ruin tile, so the nearest reachable tile within 2 and then 4 tiles is used.
 */
export function sampleSpawnWalkDistance(field: Uint16Array, size: number, tx: number, tz: number): number {
  const cx = Math.min(size - 1, Math.max(0, Math.round(tx)));
  const cz = Math.min(size - 1, Math.max(0, Math.round(tz)));
  const centre = field[cz * size + cx];
  if (centre !== FIELD_DIST_UNREACHABLE) return centre;
  for (const radius of [2, 4]) {
    let best = FIELD_DIST_UNREACHABLE;
    for (let dz = -radius; dz <= radius; dz++) {
      const nz = cz + dz;
      if (nz < 0 || nz >= size) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dz * dz > radius * radius) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= size) continue;
        const v = field[nz * size + nx];
        if (v < best) best = v;
      }
    }
    if (best !== FIELD_DIST_UNREACHABLE) return best;
  }
  return Infinity;
}

/**
 * `walkDist[f][s]`: walk distance in tiles from spawn `s` to the centre of field host `f`, on the
 * same spawn walk fields that place rule anchors.
 */
export function measureCoverFieldWalkDistances(
  map: {
    size: number;
    spawns: ReadonlyArray<{ tx: number; tz: number }>;
    biomes: Uint8Array;
    heights: Float32Array;
    walkGrid: Uint8Array;
    fields?: { spawnPathDistances?: Uint16Array[] };
    _fieldsWalkDirty?: boolean;
  },
  hosts: ReadonlyArray<{ tx: number; tz: number }>
): number[][] {
  if (hosts.length === 0 || map.spawns.length === 0) return hosts.map(() => []);
  const spawnFields =
    !map._fieldsWalkDirty &&
    map.fields?.spawnPathDistances &&
    map.fields.spawnPathDistances.length === map.spawns.length
      ? map.fields.spawnPathDistances
      : computeSpawnWalkableDistanceFields(map.spawns, map.size, map.biomes, map.heights, map.walkGrid);
  return hosts.map((h) => spawnFields.map((f) => sampleSpawnWalkDistance(f, map.size, h.tx, h.tz)));
}
