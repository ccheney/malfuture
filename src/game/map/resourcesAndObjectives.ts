/**
 * Finite AoE4 crystal veins, sector scattering, Salvage Relay spreading, and scrap field population.
 */

import { MAP_SIZE, clamp, smoothstep, type SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  minDistToSpawns,
  getSpawnZoneBounds,
  isInsideSpawnBuildZone,
  type TilePoint,
  type SpawnPoint,
  type SeepNode,
  type SalvageNode,
  type CrystalTile,
  type ScrapFieldSpec,
  type GameMapLike,
} from './constants.js';
import { computeSpawnWalkCostFields } from './fields.js';
import { addTrackLink } from './trackRouter.js';
import { addPlace, districtRadiusByPlaceId, findPlaceNear } from './worldGraph.js';
import {
  collectContestedCandidates,
  contestedFootprintDiffAt,
  CONTESTED_MAX_DIFF,
  CONTESTED_SITE_HEADROOM,
  CONTESTED_STANDOFF,
  pickContestedFromTiers,
} from './contestedAnchors.js';

export interface ScatterAvoidPoint extends TilePoint {
  r?: number;
}

export interface ScatterSectorOptions {
  rng: SeededRNG;
  count: number;
  spawns: readonly SpawnPoint[];
  walkGrid: Uint8Array;
  biomes: Uint8Array;
  heights: Float32Array;
  avoidPoints?: readonly ScatterAvoidPoint[];
  existingPoints?: readonly ScatterAvoidPoint[];
  minPeerDist?: number;
  minSpawnDist?: number;
  allowRareFringe?: boolean;
  rareUsedRef?: { used: boolean } | null;
  requireFlat?: boolean;
  avoidAsphalt?: boolean;
  avoidMarsh?: boolean;
  usedCrystalSet?: Set<number> | null;
  gridSize?: number;
}

export interface SpreadSalvageOptions {
  rng: SeededRNG;
  spawns: readonly SpawnPoint[];
  walkGrid: Uint8Array;
  biomes: Uint8Array;
  heights: Float32Array;
  seepNodes?: readonly SeepNode[];
  starterClusters?: readonly TilePoint[];
  minPeerDist?: number;
  minSpawnDist?: number;
  gridSize?: number;
}

export interface SeedClusterOptions {
  targetTiles?: number;
  starfireCore?: number;
}

type SectorRegion =
  | { kind: 'wedge'; ang0: number; angSpan: number; rMin: number; rMax: number }
  | { kind: 'box'; x0: number; x1: number; z0: number; z1: number };

export function scatterSectorPoints({
  rng,
  count,
  spawns,
  walkGrid,
  biomes,
  heights,
  avoidPoints = [],
  existingPoints = [],
  minPeerDist = 34,
  minSpawnDist = 27,
  allowRareFringe = false,
  rareUsedRef = null,
  requireFlat = false,
  avoidAsphalt = false,
  avoidMarsh = true,
  usedCrystalSet = null,
  gridSize = MAP_SIZE,
}: ScatterSectorOptions): TilePoint[] {
  const results: TilePoint[] = [];
  if (count <= 0) return results;
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;
  const margin = Math.max(12, Math.round(gridSize * 0.075));
  const usable = gridSize - margin * 2;
  const rotOffset = rng.range(0, Math.PI * 2);

  // Build spatial sectors (angular sectors for <=4 points, shuffled 3x3 grid for >=5)
  const sectors: SectorRegion[] = [];
  if (count <= 4) {
    for (let i = 0; i < count; i++) {
      const ang0 = rotOffset + (i / count) * Math.PI * 2;
      const angSpan = (Math.PI * 2) / count;
      sectors.push({ kind: 'wedge', ang0, angSpan, rMin: gridSize * 0.16, rMax: gridSize * 0.42 });
    }
  } else {
    const cells: Array<Extract<SectorRegion, { kind: 'box' }>> = [];
    const cols = 3;
    const rows = 3;
    for (let gz = 0; gz < rows; gz++) {
      for (let gx = 0; gx < cols; gx++) {
        cells.push({
          kind: 'box',
          x0: margin + Math.floor((gx * usable) / cols),
          x1: margin + Math.floor(((gx + 1) * usable) / cols),
          z0: margin + Math.floor((gz * usable) / rows),
          z1: margin + Math.floor(((gz + 1) * usable) / rows),
        });
      }
    }
    for (let i = cells.length - 1; i > 0; i--) {
      const j = rng.int(0, i);
      const tmp = cells[i];
      cells[i] = cells[j];
      cells[j] = tmp;
    }
    for (let i = 0; i < count; i++) {
      sectors.push(cells[i % cells.length]);
    }
  }

  const isFlat = (tx: number, tz: number): boolean => {
    let minH = Infinity;
    let maxH = -Infinity;
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) return false;
        const nIdx = nz * gridSize + nx;
        if (walkGrid[nIdx] !== 1) return false;
        const h = heights[nIdx];
        if (h < minH) minH = h;
        if (h > maxH) maxH = h;
      }
    }
    return maxH - minH <= 0.55;
  };

  const evalCandidate = (
    tx: number,
    tz: number,
    effPeerDist: number,
    effSpawnDist: number,
    strictFlags: boolean
  ): number => {
    if (tx < margin || tx >= gridSize - margin || tz < margin || tz >= gridSize - margin) return -1;
    const idx = tz * gridSize + tx;
    if (walkGrid[idx] !== 1) return -1;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return -1;
    if (usedCrystalSet && usedCrystalSet.has(idx)) return -1;
    const b = biomes[idx];
    if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.CLIFF || b === BIOME.FORD || b === BIOME.RAMP) return -1;
    if (strictFlags && avoidMarsh && b === BIOME.MARSH) return -1;
    if (strictFlags && avoidAsphalt && b === BIOME.ASPHALT) return -1;
    if (strictFlags && requireFlat && !isFlat(tx, tz)) return -1;

    const dSpawn = minDistToSpawns(tx, tz, spawns);
    if (dSpawn < effSpawnDist) return -1;

    for (let i = 0; i < avoidPoints.length; i++) {
      const ap = avoidPoints[i];
      if (!ap) continue;
      if (Math.hypot(tx - ap.tx, tz - ap.tz) < (ap.r ?? 5.5)) return -1;
    }

    let minPeer = Infinity;
    for (let i = 0; i < results.length; i++) {
      const d = Math.hypot(tx - results[i].tx, tz - results[i].tz);
      if (d < effPeerDist) return -1;
      if (d < minPeer) minPeer = d;
    }
    for (let i = 0; i < existingPoints.length; i++) {
      const ep = existingPoints[i];
      const d = Math.hypot(tx - ep.tx, tz - ep.tz);
      if (d < Math.max(effPeerDist * 0.5, ep.r ?? 12)) return -1;
      if (d < minPeer) minPeer = d;
    }
    if (!Number.isFinite(minPeer)) minPeer = 64;
    const dCenter = Math.hypot(tx - cx, tz - cz);
    const centerPenalty = dCenter < 12 ? (12 - dCenter) * 0.8 : 0;
    return minPeer + Math.min(dSpawn, 52) * 0.18 - centerPenalty;
  };

  for (let sIdx = 0; sIdx < sectors.length; sIdx++) {
    const sec = sectors[sIdx];
    const rollRareFringe =
      allowRareFringe &&
      rareUsedRef &&
      !rareUsedRef.used &&
      sIdx === sectors.length - 1 &&
      spawns.length > 0 &&
      rng.next() < 0.1;

    let bestPt: TilePoint | null = null;
    if (rollRareFringe) {
      const sp = spawns[rng.int(0, spawns.length - 1)];
      for (let attempt = 0; attempt < 36; attempt++) {
        const ang = rng.range(0, Math.PI * 2);
        const rad = rng.range(19.5, 25.0);
        const tx = clamp(Math.round(sp.tx + Math.cos(ang) * rad), margin, gridSize - margin - 1);
        const tz = clamp(Math.round(sp.tz + Math.sin(ang) * rad), margin, gridSize - margin - 1);
        const score = evalCandidate(tx, tz, Math.min(minPeerDist, 22), 19.0, true);
        if (score >= 0) {
          bestPt = { tx, tz };
          rareUsedRef.used = true;
          break;
        }
      }
    }

    if (!bestPt) {
      const passes = [
        { secOnly: true, peer: minPeerDist, spawn: minSpawnDist, strict: true, samples: 48 },
        { secOnly: true, peer: minPeerDist * 0.72, spawn: minSpawnDist, strict: false, samples: 40 },
        {
          secOnly: false,
          peer: minPeerDist * 0.65,
          spawn: Math.max(19, minSpawnDist * 0.85),
          strict: false,
          samples: 64,
        },
        { secOnly: false, peer: 14, spawn: 16, strict: false, samples: 64 },
      ];
      for (let p = 0; p < passes.length && !bestPt; p++) {
        const pass = passes[p];
        let bestScore = -1;
        for (let k = 0; k < pass.samples; k++) {
          let tx: number;
          let tz: number;
          if (pass.secOnly && sec.kind === 'wedge') {
            const ang = sec.ang0 + rng.range(0.08, 0.92) * sec.angSpan;
            const rad = rng.range(sec.rMin, sec.rMax);
            tx = clamp(Math.round(cx + Math.cos(ang) * rad), margin, gridSize - margin - 1);
            tz = clamp(Math.round(cz + Math.sin(ang) * rad), margin, gridSize - margin - 1);
          } else if (pass.secOnly && sec.kind === 'box') {
            tx = rng.int(sec.x0, sec.x1);
            tz = rng.int(sec.z0, sec.z1);
          } else {
            tx = rng.int(margin, gridSize - margin - 1);
            tz = rng.int(margin, gridSize - margin - 1);
          }
          const score = evalCandidate(tx, tz, pass.peer, pass.spawn, pass.strict);
          if (score > bestScore) {
            bestScore = score;
            bestPt = { tx, tz };
          }
        }
      }
    }

    if (bestPt) {
      results.push(bestPt);
    }
  }
  return results;
}

export function spreadSalvageNodes(
  salvageNodes: SalvageNode[],
  {
    rng,
    spawns,
    walkGrid,
    biomes,
    heights,
    seepNodes = [],
    starterClusters = [],
    minPeerDist = 36,
    minSpawnDist = 32,
    gridSize = MAP_SIZE,
  }: SpreadSalvageOptions
): void {
  if (!Array.isArray(salvageNodes) || salvageNodes.length === 0) return;
  const avoidPoints = [
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 6.0 })),
    ...starterClusters.map((c) => ({ tx: c.tx, tz: c.tz, r: 15.0 })),
  ];
  const pts = scatterSectorPoints({
    rng,
    count: salvageNodes.length,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints,
    minPeerDist,
    minSpawnDist,
    requireFlat: false,
    avoidAsphalt: false,
    avoidMarsh: true,
    gridSize,
  });
  for (let i = 0; i < Math.min(pts.length, salvageNodes.length); i++) {
    salvageNodes[i].tx = pts[i].tx;
    salvageNodes[i].tz = pts[i].tz;
  }
}

export interface ContestedSalvageOptions {
  salvageNodes: SalvageNode[];
  spawns: readonly SpawnPoint[];
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  seepNodes?: readonly SeepNode[];
  starterClusters?: readonly TilePoint[];
  urbanDistricts?: ReadonlyArray<{ cx: number; cz: number; radius: number }>;
  autoBridges?: ReadonlyArray<readonly [number, number, number, number, number?]>;
  gridSize?: number;
  /** Relay indices to pick again; the others stay and space the picks as fixed points. Default: all. */
  repick?: readonly number[];
  /**
   * Tiles a re-pick must keep more than `RELAY_RETRY_CLEARANCE` tiles from: where the relays being
   * picked again stood before, so a relay whose own roads push it out of the band does not swing
   * back to an earlier tile that did the same.
   */
  avoid?: readonly TilePoint[];
  /** Optional precomputed per-spawn walk cost fields from `relaysOutsideContestedBandWithCosts`. */
  spawnCosts?: readonly Int32Array[];
}

/** Distance in tiles a re-picked relay keeps from the tiles in `ContestedSalvageOptions.avoid`. */
export const RELAY_RETRY_CLEARANCE = 4;

/**
 * Move the Salvage Relays onto contested ground (#64), the first picks of the contested pick list
 * (`contestedAnchors.ts`). Runs on the terrain of a dry run of the road stage, before the road
 * network registers the relays, so the network is planned around their final tiles. A relay keeps
 * its tile when the band has no candidate for it.
 */
export function placeContestedSalvageNodes({
  salvageNodes,
  spawns,
  biomes,
  heights,
  walkGrid,
  seepNodes = [],
  starterClusters = [],
  urbanDistricts = [],
  autoBridges = [],
  gridSize = MAP_SIZE,
  repick,
  avoid = [],
  spawnCosts: precomputedSpawnCosts,
}: ContestedSalvageOptions): void {
  if (!Array.isArray(salvageNodes) || salvageNodes.length === 0 || spawns.length < 2) return;
  const spawnCosts =
    precomputedSpawnCosts && precomputedSpawnCosts.length === spawns.length
      ? precomputedSpawnCosts
      : computeSpawnWalkCostFields(spawns, gridSize, biomes, heights, walkGrid);
  const slots = repick ? [...repick] : salvageNodes.map((_, i) => i);
  const fixed = salvageNodes.filter((_, i) => !slots.includes(i));

  // A relay pad is a flat 3x3 of concrete with no asphalt within 2 tiles, clear of seeps, starter
  // crystals, bridge spans and district cores.
  const isPadSafe = (tx: number, tz: number, strictPad: boolean): boolean => {
    if (tx < 8 || tx > gridSize - 9 || tz < 8 || tz > gridSize - 9) return false;
    for (let i = 0; i < avoid.length; i++) {
      if (Math.hypot(tx - avoid[i].tx, tz - avoid[i].tz) <= RELAY_RETRY_CLEARANCE) return false;
    }
    const cIdx = tz * gridSize + tx;
    if (walkGrid[cIdx] !== 1) return false;
    const cb = biomes[cIdx];
    if (
      cb === BIOME.WATER ||
      cb === BIOME.SEEP ||
      cb === BIOME.CLIFF ||
      cb === BIOME.FORD ||
      cb === BIOME.RAMP ||
      cb === BIOME.ASPHALT ||
      cb === BIOME.CONCRETE
    ) {
      return false;
    }
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    if (minDistToSpawns(tx, tz, spawns) < CONTESTED_STANDOFF) return false;
    const cH = heights[cIdx];
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = tx + dx;
        const nz = tz + dz;
        const nIdx = nz * gridSize + nx;
        const nb = biomes[nIdx];
        if (strictPad && nb === BIOME.ASPHALT) return false;
        if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
          if (walkGrid[nIdx] !== 1) return false;
          if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.CLIFF) return false;
          if (strictPad && Math.abs(heights[nIdx] - cH) > 0.9) return false;
        }
      }
    }
    const minSeepDist = strictPad ? 6.5 : 4.2;
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) < minSeepDist) return false;
    }
    for (let i = 0; i < starterClusters.length; i++) {
      if (Math.hypot(tx - starterClusters[i].tx, tz - starterClusters[i].tz) < 7.0) return false;
    }
    for (let i = 0; i < autoBridges.length; i++) {
      const [ax, az, bx, bz] = autoBridges[i];
      const dx = bx - ax;
      const dz = bz - az;
      const l2 = dx * dx + dz * dz;
      const t = l2 < 1e-6 ? 0 : clamp(((tx - ax) * dx + (tz - az) * dz) / l2, 0, 1);
      if (Math.hypot(tx - (ax + dx * t), tz - (az + dz * t)) < (strictPad ? 5.5 : 3.2)) return false;
    }
    if (strictPad) {
      for (let i = 0; i < urbanDistricts.length; i++) {
        const d = urbanDistricts[i];
        if (Math.hypot(tx - d.cx, tz - d.cz) <= d.radius + 1.5) return false;
      }
    }
    return true;
  };

  const band = { maxDiff: CONTESTED_MAX_DIFF - CONTESTED_SITE_HEADROOM };
  const { picks } = pickContestedFromTiers(
    [
      () => collectContestedCandidates(gridSize, spawnCosts, (tx, tz) => isPadSafe(tx, tz, true), band),
      () => collectContestedCandidates(gridSize, spawnCosts, (tx, tz) => isPadSafe(tx, tz, false), band),
    ],
    slots.length,
    fixed
  );
  for (let i = 0; i < picks.length; i++) {
    salvageNodes[slots[i]].tx = picks[i].tx;
    salvageNodes[slots[i]].tz = picks[i].tz;
  }
}

/**
 * Times the relays pushed out of the contested band by the final road stage are picked again, each
 * followed by another road stage. A relay's own pad and roads can move the band under it, and on a
 * few maps one round settles a relay while moving another.
 */
export const RELAY_REPICK_ROUNDS = 3;

/** The terrain grids the road stage changes. */
export interface RoadProbeTerrain {
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  moisture: Float32Array;
}

/** A copy of `terrain`; the returned function puts it back. */
export function snapshotRoadTerrain(terrain: RoadProbeTerrain): () => void {
  const saved = {
    biomes: terrain.biomes.slice(),
    heights: terrain.heights.slice(),
    walkGrid: terrain.walkGrid.slice(),
    buildGrid: terrain.buildGrid.slice(),
    moisture: terrain.moisture.slice(),
  };
  return () => {
    terrain.biomes.set(saved.biomes);
    terrain.heights.set(saved.heights);
    terrain.walkGrid.set(saved.walkGrid);
    terrain.buildGrid.set(saved.buildGrid);
    terrain.moisture.set(saved.moisture);
  };
}

/**
 * Same as `relaysOutsideContestedBand`, also returning the computed per-spawn walk cost fields so a
 * subsequent `placeContestedSalvageNodes` re-pick on the same terrain can reuse them directly.
 */
export function relaysOutsideContestedBandWithCosts(
  salvageNodes: readonly SalvageNode[],
  spawns: readonly SpawnPoint[],
  terrain: Pick<RoadProbeTerrain, 'biomes' | 'heights' | 'walkGrid'>,
  gridSize = MAP_SIZE
): { outside: number[]; costs: Int32Array[] | null } {
  if (spawns.length < 2) return { outside: [], costs: null };
  const costs = computeSpawnWalkCostFields(spawns, gridSize, terrain.biomes, terrain.heights, terrain.walkGrid);
  const outside: number[] = [];
  for (let i = 0; i < salvageNodes.length; i++) {
    const { tx, tz } = salvageNodes[i];
    if (contestedFootprintDiffAt(costs, gridSize, tx, tz, 2) > CONTESTED_MAX_DIFF) outside.push(i);
  }
  return { outside, costs };
}

/**
 * Indices of the relays that are outside the contested band (#64) on the current terrain, measured
 * from the open tiles around each (`contestedFootprintDiffAt`).
 */
export function relaysOutsideContestedBand(
  salvageNodes: readonly SalvageNode[],
  spawns: readonly SpawnPoint[],
  terrain: Pick<RoadProbeTerrain, 'biomes' | 'heights' | 'walkGrid'>,
  gridSize = MAP_SIZE
): number[] {
  return relaysOutsideContestedBandWithCosts(salvageNodes, spawns, terrain, gridSize).outside;
}

export function seedCluster(
  crystals: CrystalTile[],
  usedSet: Set<number>,
  map: GameMapLike,
  cx: number,
  cz: number,
  radius: number,
  variant: number,
  baseAmount: number,
  rng: SeededRNG,
  opts: SeedClusterOptions = {}
): number {
  const targetTiles =
    opts.targetTiles !== undefined && Number.isFinite(opts.targetTiles)
      ? Math.max(1, Math.round(opts.targetTiles))
      : null;
  const starfireCore =
    opts.starfireCore !== undefined && Number.isFinite(opts.starfireCore)
      ? Math.max(0, Math.round(opts.starfireCore))
      : 0;
  const searchRadius = targetTiles ? Math.max(radius, 3.6) : radius;
  const minX = Math.max(2, Math.floor(cx - searchRadius));
  const maxX = Math.min(MAP_SIZE - 3, Math.ceil(cx + searchRadius));
  const minZ = Math.max(2, Math.floor(cz - searchRadius));
  const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(cz + searchRadius));

  if (targetTiles) {
    const candidates: Array<{ tx: number; tz: number; idx: number; d: number; sortKey: number }> = [];
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        if (usedSet.has(idx)) continue;
        if (map.walkGrid[idx] !== 1) continue;
        const b = map.biomes[idx];
        if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
          continue;
        const d = Math.hypot(tx - cx, tz - cz);
        if (d > searchRadius) continue;
        candidates.push({ tx, tz, idx, d, sortKey: d + rng.range(-0.35, 0.35) });
      }
    }
    candidates.sort((a, b) => a.sortKey - b.sortKey);
    const chosen = candidates.slice(0, targetTiles);
    for (let i = 0; i < chosen.length; i++) {
      const c = chosen[i];
      usedSet.add(c.idx);
      const tileVar = i < starfireCore ? 3 : variant;
      const falloff = 1 - Math.min(1, c.d / (searchRadius + 0.5));
      const amt = Math.round(clamp(baseAmount * (0.82 + 0.24 * falloff + rng.range(-0.08, 0.12)), 48, 96));
      crystals.push({ tx: c.tx, tz: c.tz, amount: amt, variant: tileVar });
    }
    return chosen.length;
  }

  let count = 0;
  for (let tz = minZ; tz <= maxZ; tz++) {
    for (let tx = minX; tx <= maxX; tx++) {
      const idx = tz * MAP_SIZE + tx;
      if (usedSet.has(idx)) continue;
      if (map.walkGrid[idx] !== 1) continue;
      const b = map.biomes[idx];
      if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP)
        continue;
      const d = Math.hypot(tx - cx, tz - cz);
      if (d > radius) continue;
      const prob = smoothstep(radius + 0.3, 0.3, d);
      if (rng.next() < prob * 0.85) {
        usedSet.add(idx);
        const tileVar = count < starfireCore && d <= 1.25 ? 3 : variant;
        const amt = Math.round(
          clamp(baseAmount * (0.45 + 0.55 * (1 - d / (radius + 0.5)) + rng.range(-0.15, 0.2)), 18, 95)
        );
        crystals.push({ tx, tz, amount: amt, variant: tileVar });
        count++;
      }
    }
  }
  return count;
}

export function populateScrapFields(
  map: GameMapLike,
  spawns: readonly SpawnPoint[],
  starterClusters: readonly TilePoint[],
  seepNodes: readonly SeepNode[],
  salvageNodes: readonly SalvageNode[],
  usedSet: Set<number>,
  rng: SeededRNG,
  contestedCount = 4,
  trackCounter: { expansions: number } = { expansions: 0 }
): ScrapFieldSpec[] {
  const { biomes, heights, walkGrid, buildGrid } = map;
  const scrapFields: ScrapFieldSpec[] = [];
  let nextId = 1;

  const isTileClearForScrap = (tx: number, tz: number, minClearRadius = 2): boolean => {
    if (tx < 6 || tx >= MAP_SIZE - 6 || tz < 6 || tz >= MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    if (
      b === BIOME.CONCRETE ||
      b === BIOME.ASPHALT ||
      b === BIOME.WATER ||
      b === BIOME.SEEP ||
      b === BIOME.CLIFF ||
      b === BIOME.FORD ||
      b === BIOME.RAMP
    ) {
      return false;
    }
    if (usedSet.has(idx)) return false;
    for (let i = 0; i < spawns.length; i++) {
      const sb = getSpawnZoneBounds(spawns[i]);
      if (tx >= sb.minX - 1 && tx <= sb.maxX + 1 && tz >= sb.minZ - 1 && tz <= sb.maxZ + 1) {
        return false;
      }
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) < 5.5) return false;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) < 6.0) return false;
    }
    for (let i = 0; i < starterClusters.length; i++) {
      if (Math.hypot(tx - starterClusters[i].tx, tz - starterClusters[i].tz) < 6.5) return false;
    }
    for (let i = 0; i < scrapFields.length; i++) {
      if (Math.hypot(tx - scrapFields[i].tx, tz - scrapFields[i].tz) < 8.0) return false;
    }
    for (let dz = -minClearRadius; dz <= minClearRadius; dz++) {
      for (let dx = -minClearRadius; dx <= minClearRadius; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 2 || ntx >= MAP_SIZE - 2 || ntz < 2 || ntz >= MAP_SIZE - 2) return false;
        const nIdx = ntz * MAP_SIZE + ntx;
        if (usedSet.has(nIdx)) return false;
        const nb = biomes[nIdx];
        if (nb === BIOME.WATER || nb === BIOME.SEEP) return false;
      }
    }
    return true;
  };

  const reserveScrapSpot = (tx: number, tz: number, amount: number, isStarter: boolean): void => {
    for (let dz = -1; dz <= 1; dz++) {
      for (let dx = -1; dx <= 1; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx < 2 || ntx >= MAP_SIZE - 2 || ntz < 2 || ntz >= MAP_SIZE - 2) continue;
        const nIdx = ntz * MAP_SIZE + ntx;
        if (biomes[nIdx] === BIOME.CLIFF || biomes[nIdx] === BIOME.SEEP || biomes[nIdx] === BIOME.WATER) {
          biomes[nIdx] = BIOME.DIRT;
          heights[nIdx] = Math.max(0.12, heights[tz * MAP_SIZE + tx] || 0.16);
        }
        walkGrid[nIdx] = 1;
        if (!isInsideSpawnBuildZone(ntx, ntz, spawns)) {
          buildGrid[nIdx] = 0;
        }
      }
    }
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const ntx = tx + dx;
        const ntz = tz + dz;
        if (ntx >= 0 && ntx < MAP_SIZE && ntz >= 0 && ntz < MAP_SIZE) {
          usedSet.add(ntz * MAP_SIZE + ntx);
        }
      }
    }
    const w = map.tileToWorld(tx, tz);
    scrapFields.push({
      id: nextId++,
      tx,
      tz,
      x: w.x,
      y: map.getHeightAtWorld(w.x, w.z),
      z: w.z,
      amount,
      maxAmount: amount,
      isStarter,
    });
  };

  // 1. Starter scrap deposit per spawn (1400 Alloy, close to base pad)
  const cxMid = MAP_SIZE * 0.5;
  const czMid = MAP_SIZE * 0.5;
  for (let i = 0; i < spawns.length; i++) {
    const sp = spawns[i];
    const cl = starterClusters[i];
    const baseAng = cl
      ? Math.atan2(cl.tz - sp.tz, cl.tx - sp.tx) + Math.PI * 0.65
      : Math.atan2(czMid - sp.tz, cxMid - sp.tx) - Math.PI * 0.55;
    let chosen: TilePoint | null = null;
    for (let r = 12; r <= 22 && !chosen; r++) {
      for (let step = 0; step < 16 && !chosen; step++) {
        const angOff = (step % 2 === 0 ? 1 : -1) * Math.ceil(step / 2) * 0.22;
        const ang = baseAng + angOff;
        const tx = clamp(Math.round(sp.tx + Math.cos(ang) * r), 6, MAP_SIZE - 7);
        const tz = clamp(Math.round(sp.tz + Math.sin(ang) * r), 6, MAP_SIZE - 7);
        if (isTileClearForScrap(tx, tz, 1)) {
          chosen = { tx, tz };
        }
      }
    }
    if (!chosen) {
      for (let r = 12; r <= 24 && !chosen; r++) {
        for (let dz = -r; dz <= r && !chosen; dz += 2) {
          for (let dx = -r; dx <= r && !chosen; dx += 2) {
            const tx = clamp(sp.tx + dx, 6, MAP_SIZE - 7);
            const tz = clamp(sp.tz + dz, 6, MAP_SIZE - 7);
            if (isTileClearForScrap(tx, tz, 0)) chosen = { tx, tz };
          }
        }
      }
    }
    if (chosen) {
      reserveScrapSpot(chosen.tx, chosen.tz, 1400, true);
    }
  }

  // 2. 4-6 contested mid-map salvage yards (3200 Alloy each, stratified spread)
  const targetContested = clamp(Math.round(contestedCount), 4, 6);
  const avoidPoints = [
    ...seepNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.0 })),
    ...salvageNodes.map((n) => ({ tx: n.tx, tz: n.tz, r: 7.0 })),
    ...starterClusters.map((c) => ({ tx: c.tx, tz: c.tz, r: 10.0 })),
    ...scrapFields.map((sf) => ({ tx: sf.tx, tz: sf.tz, r: 14.0 })),
  ];
  const scattered = scatterSectorPoints({
    rng,
    count: targetContested,
    spawns,
    walkGrid,
    biomes,
    heights,
    avoidPoints,
    minPeerDist: 30,
    minSpawnDist: 24,
    requireFlat: false,
    avoidAsphalt: true,
    avoidMarsh: true,
    usedCrystalSet: usedSet,
    gridSize: MAP_SIZE,
  });
  for (let i = 0; i < scattered.length; i++) {
    reserveScrapSpot(scattered[i].tx, scattered[i].tz, 3200, false);
  }
  // Ensure at least 4 contested scrap yards even on constrained island maps
  let contestedNow = scrapFields.filter((s) => !s.isStarter).length;
  for (let attempt = 0; attempt < 160 && contestedNow < 4; attempt++) {
    const tx = rng.int(16, MAP_SIZE - 17);
    const tz = rng.int(16, MAP_SIZE - 17);
    if (minDistToSpawns(tx, tz, spawns) < 22) continue;
    if (!isTileClearForScrap(tx, tz, 1)) continue;
    reserveScrapSpot(tx, tz, 3200, false);
    contestedNow++;
  }

  map.scrapFields = scrapFields;

  // Each contested scrap yard becomes a resource place with a routed track from the road network
  // (trackRouter: walkable land and existing fords only; it paints nothing).
  const graph = map.worldGraph;
  if (graph) {
    const radii = districtRadiusByPlaceId(graph, map.urbanDistricts || []);
    const terrain = { biomes, walkGrid, gridSize: MAP_SIZE };
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (sf.isStarter) continue;
      if (findPlaceNear(graph, 'resource', sf.tx, sf.tz, 6)) continue;
      const resPlace = addPlace(graph, 'resource', sf.tx, sf.tz, `Scrap Yard ${sf.id}`);
      addTrackLink(graph, terrain, resPlace.id, radii, trackCounter);
    }
  }

  return scrapFields;
}
