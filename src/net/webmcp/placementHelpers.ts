/**
 * Building placement candidate search and pending-footprint reservation helpers
 * for WebMCP (`src/net/webmcp/placementHelpers.ts`).
 *
 * Uses the simulation's exact `canPlaceBuilding` checks plus short-lived client-side
 * reservations so chained `place_building` calls and multi-candidate `find_placement`
 * queries near an anchor never collide on the same tile.
 */

import { TILE_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS } from '../../game/config.js';
import type { WebMcpSimLike } from '../webmcp.js';

export interface PendingPlacementFootprint {
  tx: number;
  tz: number;
  w: number;
  h: number;
  hasExitApron: boolean;
  expiresAt: number;
  type: string;
}

export interface PlacementCandidate {
  tx: number;
  tz: number;
  x: number;
  z: number;
  distTiles: number;
}

export const PENDING_PLACEMENT_TTL_MS = 4_000;
export const DEFAULT_PLACEMENT_MAX_RADIUS = 24;
export const MAX_PLACEMENT_RADIUS = 32;
export const MAX_PLACEMENT_RESULTS = 8;

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

export function footprintsConflict(
  ax: number,
  az: number,
  aw: number,
  ah: number,
  aExit: boolean,
  bx: number,
  bz: number,
  bw: number,
  bh: number,
  bExit: boolean
): boolean {
  const aMaxZ = az + ah + (aExit ? 1 : 0);
  const bMaxZ = bz + bh + (bExit ? 1 : 0);
  return ax < bx + bw && ax + aw > bx && az < bMaxZ && aMaxZ > bz;
}

export interface PlacementSearchOptions {
  near?: { x?: number; z?: number; tx?: number; tz?: number } | null;
  reserved?: readonly PendingPlacementFootprint[];
  maxRadius?: number;
}

export function resolveBuildingExitApron(sim: WebMcpSimLike, type: string): boolean {
  const def = BUILDINGS[type];
  return typeof (sim as { hasExitApron?: (t: string) => boolean }).hasExitApron === 'function'
    ? Boolean((sim as { hasExitApron: (t: string) => boolean }).hasExitApron(type))
    : Boolean(def?.trains || type === 'refinery' || type === 'smelter');
}

/**
 * Finds up to `maxResults` valid building tiles near `near` (world `{ x, z }` or tile `{ tx, tz }`)
 * or near the team's Construction Yard when `near` is omitted, bounded by `maxRadius` tiles.
 */
export function findValidBuildingPlacements(
  sim: WebMcpSimLike | null | undefined,
  team: number,
  type: string,
  opts: PlacementSearchOptions & { maxResults?: number } = {}
): PlacementCandidate[] {
  if (!sim || typeof sim.canPlaceBuilding !== 'function') return [];
  const def = BUILDINGS[type];
  const w = def?.w ?? 2;
  const h = def?.h ?? 2;
  const hasExitApron = resolveBuildingExitApron(sim, type);

  let baseTx: number | null = null;
  let baseTz: number | null = null;
  const near = opts.near;
  if (near && typeof near === 'object') {
    if (
      typeof near.tx === 'number' &&
      Number.isFinite(near.tx) &&
      typeof near.tz === 'number' &&
      Number.isFinite(near.tz)
    ) {
      baseTx = Math.floor(near.tx);
      baseTz = Math.floor(near.tz);
    } else if (
      typeof near.x === 'number' &&
      Number.isFinite(near.x) &&
      typeof near.z === 'number' &&
      Number.isFinite(near.z)
    ) {
      baseTx = Math.floor(near.x / TILE_SIZE);
      baseTz = Math.floor(near.z / TILE_SIZE);
    }
  }
  if (baseTx === null || baseTz === null) {
    const anchor =
      (sim.buildings || []).find((b) => b && b.team === team && b.hp > 0 && b.type === 'yard') ||
      (sim.buildings || []).find((b) => b && b.team === team && b.hp > 0);
    if (!anchor) return [];
    baseTx = Math.floor(anchor.tx ?? anchor.x / TILE_SIZE);
    baseTz = Math.floor(anchor.tz ?? anchor.z / TILE_SIZE);
  }

  const reserved = opts.reserved || [];
  const collidesReserved = (tx: number, tz: number): boolean => {
    for (let i = 0; i < reserved.length; i++) {
      const r = reserved[i];
      if (footprintsConflict(tx, tz, w, h, hasExitApron, r.tx, r.tz, r.w, r.h, r.hasExitApron)) {
        return true;
      }
    }
    return false;
  };

  const maxRadius = clamp(
    Math.floor(
      typeof opts.maxRadius === 'number' && Number.isFinite(opts.maxRadius)
        ? opts.maxRadius
        : DEFAULT_PLACEMENT_MAX_RADIUS
    ),
    1,
    MAX_PLACEMENT_RADIUS
  );
  const maxResults = clamp(
    Math.floor(typeof opts.maxResults === 'number' && Number.isFinite(opts.maxResults) ? opts.maxResults : 1),
    1,
    MAX_PLACEMENT_RESULTS
  );

  const minR = near ? 0 : 2;
  const results: PlacementCandidate[] = [];
  const seen = new Set<string>();

  for (let r = minR; r <= maxRadius; r++) {
    const ringHits: PlacementCandidate[] = [];
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (r > 0 && Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        const key = `${tx},${tz}`;
        if (seen.has(key)) continue;
        if (collidesReserved(tx, tz)) continue;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          seen.add(key);
          ringHits.push({
            tx,
            tz,
            x: round1((tx + w * 0.5) * TILE_SIZE),
            z: round1((tz + h * 0.5) * TILE_SIZE),
            distTiles: round1(Math.hypot(dx, dz)),
          });
        }
      }
    }
    if (ringHits.length > 1) {
      ringHits.sort((a, b) => a.distTiles - b.distTiles || a.tx - b.tx || a.tz - b.tz);
    }
    for (let i = 0; i < ringHits.length; i++) {
      results.push(ringHits[i]);
      if (results.length >= maxResults) return results;
    }
  }
  return results;
}

export function findValidBuildingPlacement(
  sim: WebMcpSimLike | null | undefined,
  team: number,
  type: string,
  opts: PlacementSearchOptions = {}
): { tx: number; tz: number } | null {
  const hits = findValidBuildingPlacements(sim, team, type, { ...opts, maxResults: 1 });
  return hits.length > 0 ? { tx: hits[0].tx, tz: hits[0].tz } : null;
}
