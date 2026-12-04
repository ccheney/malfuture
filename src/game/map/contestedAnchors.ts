/**
 * Contested rule anchors (#64): the salvage relays, the fortified ruins and the four unique tech
 * landmarks share one pick list.
 *
 * A candidate is a tile whose walk distances from the two nearest spawns differ by at most
 * `CONTESTED_MAX_DIFF` and that every spawn reaches from at least `CONTESTED_STANDOFF` tiles away.
 * Picks are farthest-point over the whole band: each pick is the candidate farthest from every
 * anchor already picked (and every fixed point), so the set spreads over every contested area the
 * map has before two anchors share one. The relays are picked first, before the road network names
 * them; the ruins and landmarks continue the same list later, with the relays as fixed points.
 *
 * The spacing floor starts at `CONTESTED_FLOOR_START` tiles and steps down one tile at a time to
 * `CONTESTED_FLOOR_MIN` on maps whose band cannot hold the whole set; the floor a map met is
 * recorded on the map (`contestedAnchorFloor`) and reported by the audit. A map whose site rules
 * leave too few tiles even for `CONTESTED_FLOOR_MIN` records the gap it reached, rounded down.
 */

import { RAW_COST_INF } from './fields.js';
import type { TilePoint } from './constants.js';

/** Largest walk-distance difference between the two nearest spawns, as a ratio of their mean. */
export const CONTESTED_MAX_DIFF = 0.15;
/**
 * Headroom every contested anchor keeps under `CONTESTED_MAX_DIFF` when it is picked. The picks come
 * before the bridges, the network's utility sites and the props, and a pylon or valve beside the path
 * can add a tile or two to one spawn's walk (measured without headroom: at most 0.007 over the row on
 * the 21 presets). On the 200-seed sweep a few landmarks still end up to 0.008 over the row: props
 * placed later block their walk, and raising this to 0.02 did not bring them under it.
 */
export const CONTESTED_SITE_HEADROOM = 0.01;
/** Smallest walk distance from any spawn to a contested anchor, in tiles. */
export const CONTESTED_STANDOFF = 18.5;
/** Spacing floor between two contested anchors, in tiles, before any step-down. */
export const CONTESTED_FLOOR_START = 12;
/** The floor never steps below this many tiles. */
export const CONTESTED_FLOOR_MIN = 8;

export interface ContestedCandidate {
  tx: number;
  tz: number;
  /** Walk-distance difference between the two nearest spawns, as a ratio of their mean. */
  diff: number;
}

/** Walk cost of one straight step in a cost field (`computeSpawnWalkCostFields`). */
const COST_PER_TILE = 5;

/**
 * Walk-distance difference between the two nearest spawns at `idx`, as a ratio of their mean, and the
 * nearest spawn's walk distance in tiles, from per-spawn cost fields (`computeSpawnWalkCostFields`),
 * measured as the audit measures it. `diff` is 1 and `minWalk` Infinity when a spawn cannot reach it.
 */
export function contestedDiffAt(spawnCosts: readonly Int32Array[], idx: number): { diff: number; minWalk: number } {
  let c0 = RAW_COST_INF;
  let c1 = RAW_COST_INF;
  for (let s = 0; s < spawnCosts.length; s++) {
    const c = spawnCosts[s][idx];
    if (c >= RAW_COST_INF) return { diff: 1, minWalk: Infinity };
    if (c < c0) {
      c1 = c0;
      c0 = c;
    } else if (c < c1) {
      c1 = c;
    }
  }
  const d0 = c0 / COST_PER_TILE;
  if (spawnCosts.length < 2) return { diff: 0, minWalk: d0 };
  const d1 = c1 / COST_PER_TILE;
  return { diff: (d1 - d0) / Math.max(1, (d0 + d1) * 0.5), minWalk: d0 };
}

/**
 * `contestedDiffAt` with each spawn's distance taken as its nearest tile within `radius` of `idx`: an
 * anchor's own tile is blocked once it stands there, and the audit then measures each spawn to the
 * nearest open tile beside it.
 */
export function contestedFootprintDiffAt(
  spawnCosts: readonly Int32Array[],
  size: number,
  tx: number,
  tz: number,
  radius: number
): number {
  if (spawnCosts.length < 2) return 0;
  const r2 = radius * radius;
  let c0 = RAW_COST_INF;
  let c1 = RAW_COST_INF;
  for (let s = 0; s < spawnCosts.length; s++) {
    const field = spawnCosts[s];
    let c = RAW_COST_INF;
    for (let dz = -radius; dz <= radius; dz++) {
      const z = tz + dz;
      if (z < 0 || z >= size) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        const x = tx + dx;
        if (x < 0 || x >= size || dx * dx + dz * dz > r2) continue;
        const v = field[z * size + x];
        if (v < c) c = v;
      }
    }
    if (c >= RAW_COST_INF) return 1;
    if (c < c0) {
      c1 = c0;
      c0 = c;
    } else if (c < c1) {
      c1 = c;
    }
  }
  const d0 = c0 / COST_PER_TILE;
  const d1 = c1 / COST_PER_TILE;
  return (d1 - d0) / Math.max(1, (d0 + d1) * 0.5);
}

/**
 * Every tile in the contested band that `accept` allows, scanned row by row at `stride`, at least
 * `margin` tiles from the map edge. A tile is in the band when it is, and when it still is measured
 * from the open tiles around it (`contestedFootprintDiffAt`, radius 2, as the audit measures it).
 */
export function collectContestedCandidates(
  size: number,
  spawnCosts: readonly Int32Array[],
  accept: (tx: number, tz: number) => boolean,
  options: { stride?: number; margin?: number; maxDiff?: number; standoff?: number } = {}
): ContestedCandidate[] {
  const stride = Math.max(1, options.stride ?? 1);
  const margin = options.margin ?? 8;
  const maxDiff = options.maxDiff ?? CONTESTED_MAX_DIFF;
  const standoff = options.standoff ?? CONTESTED_STANDOFF;
  const out: ContestedCandidate[] = [];
  for (let tz = margin; tz < size - margin; tz += stride) {
    for (let tx = margin; tx < size - margin; tx += stride) {
      const { diff, minWalk } = contestedDiffAt(spawnCosts, tz * size + tx);
      if (diff > maxDiff || minWalk < standoff || !Number.isFinite(minWalk)) continue;
      if (contestedFootprintDiffAt(spawnCosts, size, tx, tz, 2) > maxDiff) continue;
      if (!accept(tx, tz)) continue;
      out.push({ tx, tz, diff });
    }
  }
  return out;
}

/**
 * Farthest-point picks from `cands`: `count` points, each the candidate farthest from every fixed
 * point and earlier pick (ties: smaller difference, then scan order). With no fixed point and no
 * pick yet, the first pick is the candidate with the smallest difference. `minGap` is the smallest
 * distance from a pick to a fixed point or an earlier pick (Infinity when there is none).
 */
export function pickContestedPoints(
  cands: readonly ContestedCandidate[],
  count: number,
  fixed: readonly TilePoint[] = []
): { picks: ContestedCandidate[]; minGap: number } {
  const picks: ContestedCandidate[] = [];
  let minGap = Infinity;
  if (cands.length === 0 || count <= 0) return { picks, minGap };
  const nearestSq = new Float64Array(cands.length).fill(Infinity);
  const taken = new Uint8Array(cands.length);
  const absorb = (p: TilePoint): void => {
    for (let i = 0; i < cands.length; i++) {
      const sq = (cands[i].tx - p.tx) ** 2 + (cands[i].tz - p.tz) ** 2;
      if (sq < nearestSq[i]) nearestSq[i] = sq;
    }
  };
  for (let i = 0; i < fixed.length; i++) absorb(fixed[i]);
  for (let slot = 0; slot < count; slot++) {
    let best = -1;
    for (let i = 0; i < cands.length; i++) {
      if (taken[i]) continue;
      if (best < 0) {
        best = i;
        continue;
      }
      const a = nearestSq[i];
      const b = nearestSq[best];
      if (a > b || (a === b && cands[i].diff < cands[best].diff)) best = i;
    }
    if (best < 0) break;
    if (nearestSq[best] < Infinity) minGap = Math.min(minGap, Math.sqrt(nearestSq[best]));
    taken[best] = 1;
    picks.push(cands[best]);
    absorb(cands[best]);
  }
  return { picks, minGap };
}

/**
 * Picks from the first candidate tier that holds the whole set at least `CONTESTED_FLOOR_MIN` tiles
 * apart. A tier is a stricter or looser site rule over the same band; the strict one can have plenty
 * of candidates bunched in one corner, so the choice goes by the spacing the picks reach, not by how
 * many candidates there are. When no tier reaches the floor, the strictest tier that places every
 * point wins (a looser site rule buys no floor there, and its sites can sit where later stages move
 * the band); with none complete, the one placing the most. Tiers are built only when reached.
 */
export function pickContestedFromTiers(
  tiers: ReadonlyArray<() => ContestedCandidate[]>,
  count: number,
  fixed: readonly TilePoint[] = []
): { picks: ContestedCandidate[]; minGap: number } {
  let best: { picks: ContestedCandidate[]; minGap: number } | null = null;
  for (let t = 0; t < tiers.length; t++) {
    const res = pickContestedPoints(tiers[t](), count, fixed);
    if (res.picks.length >= count && res.minGap >= CONTESTED_FLOOR_MIN) return res;
    if (!best || res.picks.length > best.picks.length) best = res;
  }
  return best ?? { picks: [], minGap: Infinity };
}

/**
 * The spacing floor a set with smallest pairwise gap `minGap` meets: `CONTESTED_FLOOR_START`,
 * stepped down one tile at a time while the gap is below it. Under `CONTESTED_FLOOR_MIN` the map did
 * not meet the minimum, and the gap rounded down is recorded so the audit row reads true.
 */
export function contestedFloorFor(minGap: number): number {
  if (!(minGap < CONTESTED_FLOOR_START)) return CONTESTED_FLOOR_START;
  return Math.floor(minGap);
}

/** Smallest pairwise distance in `points` (Infinity for fewer than two). */
export function smallestPairGap(points: readonly TilePoint[]): number {
  let m = Infinity;
  for (let i = 0; i < points.length; i++) {
    for (let j = i + 1; j < points.length; j++) {
      const d = Math.hypot(points[i].tx - points[j].tx, points[i].tz - points[j].tz);
      if (d < m) m = d;
    }
  }
  return m;
}
