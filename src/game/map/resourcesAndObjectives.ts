/**
 * Finite AoE4 crystal veins, sector scattering, Salvage Relay spreading, and scrap field population.
 */

import { MAP_SIZE, clamp, smoothstep, SeededRNG } from '../../engine/math.js';
import { CRYSTAL_CONFIG } from '../config.js';
import {
  BIOME,
  isFlat3x3Tile,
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
  STARTER_SCRAP_ALLOY,
  CONTESTED_SCRAP_ALLOY,
} from './constants.js';
import { buildTerrainStepMask, computeSpawnWalkCostFields } from './fields.js';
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

export interface GradientCrystalPocketsOptions {
  map: GameMapLike;
  spawns: readonly SpawnPoint[];
  starterClusters: readonly TilePoint[];
  seepNodes: readonly SeepNode[];
  salvageNodes: readonly SalvageNode[];
  scrapFields: readonly ScrapFieldSpec[];
  usedSet: Set<number>;
}

function isStandardSkirmishGradientMap(map: GameMapLike): boolean {
  if (!map || !Array.isArray(map.spawns) || map.spawns.length < 2) return false;
  if (map.survival || map.siege || map.gauntlet || map.id === 'nomad_badlands') return false;
  return true;
}

function isBlockedResourceBiome(biome: number): boolean {
  return (
    biome === BIOME.CONCRETE ||
    biome === BIOME.ASPHALT ||
    biome === BIOME.WATER ||
    biome === BIOME.SEEP ||
    biome === BIOME.CLIFF ||
    biome === BIOME.FORD ||
    biome === BIOME.RAMP
  );
}

function getClampedTileBounds(
  px: number,
  pz: number,
  radius: number,
  pad = 6
): { minX: number; maxX: number; minZ: number; maxZ: number } {
  return {
    minX: Math.max(pad, Math.floor(px - radius)),
    maxX: Math.min(MAP_SIZE - pad - 1, Math.ceil(px + radius)),
    minZ: Math.max(pad, Math.floor(pz - radius)),
    maxZ: Math.min(MAP_SIZE - pad - 1, Math.ceil(pz + radius)),
  };
}

function commitSortedCrystalCandidates(
  candidates: Array<{ tx: number; tz: number; idx: number; d: number; sortKey: number }>,
  crystals: CrystalTile[],
  usedSet: Set<number>,
  targetTiles: number,
  starfireCore: number,
  variant: number,
  baseAmount: number,
  radius: number,
  rng: SeededRNG,
  falloffWeight: number,
  minFrac: number,
  jitterMax: number
): number {
  if (candidates.length === 0) return 0;
  candidates.sort((a, b) => a.sortKey - b.sortKey);
  const chosen = candidates.slice(0, targetTiles);
  for (let i = 0; i < chosen.length; i++) {
    const c = chosen[i];
    usedSet.add(c.idx);
    const tileVar = i < starfireCore ? 3 : variant;
    const tileMax = tileVar === 1 ? CRYSTAL_CONFIG.viridianMaxAmount : CRYSTAL_CONFIG.maxAmount;
    const falloff = 1 - Math.min(1, c.d / (radius + 0.5));
    const amt = Math.round(
      clamp(
        baseAmount * (0.82 + falloffWeight * falloff + rng.range(-0.08, jitterMax)),
        Math.round(tileMax * minFrac),
        Math.round(tileMax * 0.96)
      )
    );
    crystals.push({ tx: c.tx, tz: c.tz, amount: amt, variant: tileVar });
  }
  return chosen.length;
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

  const isFlat = (tx: number, tz: number): boolean => isFlat3x3Tile(tx, tz, heights, walkGrid, gridSize, 0.55);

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

  const forEachValidCrystalTile = (
    maxDist: number,
    visit: (tx: number, tz: number, idx: number, d: number) => void
  ): void => {
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const idx = tz * MAP_SIZE + tx;
        if (usedSet.has(idx) || map.walkGrid[idx] !== 1) continue;
        const b = map.biomes[idx];
        if (b === BIOME.CONCRETE || b === BIOME.ASPHALT || b === BIOME.WATER || b === BIOME.FORD || b === BIOME.RAMP) {
          continue;
        }
        const d = Math.hypot(tx - cx, tz - cz);
        if (d <= maxDist) visit(tx, tz, idx, d);
      }
    }
  };

  if (targetTiles) {
    const candidates: Array<{ tx: number; tz: number; idx: number; d: number; sortKey: number }> = [];
    forEachValidCrystalTile(searchRadius, (tx, tz, idx, d) => {
      candidates.push({ tx, tz, idx, d, sortKey: d + rng.range(-0.35, 0.35) });
    });
    return commitSortedCrystalCandidates(
      candidates,
      crystals,
      usedSet,
      targetTiles,
      starfireCore,
      variant,
      baseAmount,
      searchRadius,
      rng,
      0.24,
      0.48,
      0.12
    );
  }

  let count = 0;
  forEachValidCrystalTile(radius, (tx, tz, idx, d) => {
    const prob = smoothstep(radius + 0.3, 0.3, d);
    if (rng.next() < prob * 0.85) {
      usedSet.add(idx);
      const tileVar = count < starfireCore && d <= 1.25 ? 3 : variant;
      const tileMax = tileVar === 1 ? CRYSTAL_CONFIG.viridianMaxAmount : CRYSTAL_CONFIG.maxAmount;
      const amt = Math.round(
        clamp(
          baseAmount * (0.45 + 0.55 * (1 - d / (radius + 0.5)) + rng.range(-0.15, 0.2)),
          Math.round(tileMax * 0.18),
          Math.round(tileMax * 0.95)
        )
      );
      crystals.push({ tx, tz, amount: amt, variant: tileVar });
      count++;
    }
  });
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
    if (walkGrid[idx] !== 1 || isBlockedResourceBiome(biomes[idx]) || usedSet.has(idx)) return false;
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

  // 1. Starter scrap deposit per spawn (uses STARTER_SCRAP_ALLOY / CONTESTED_SCRAP_ALLOY constants)
  const starterScrapAmount = STARTER_SCRAP_ALLOY;
  const contestedScrapAmount = CONTESTED_SCRAP_ALLOY;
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
      reserveScrapSpot(chosen.tx, chosen.tz, starterScrapAmount, true);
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
    reserveScrapSpot(scattered[i].tx, scattered[i].tz, contestedScrapAmount, false);
  }
  // Ensure at least 4 contested scrap yards even on constrained island maps
  let contestedNow = scrapFields.filter((s) => !s.isStarter).length;
  for (let attempt = 0; attempt < 160 && contestedNow < 4; attempt++) {
    const tx = rng.int(16, MAP_SIZE - 17);
    const tz = rng.int(16, MAP_SIZE - 17);
    if (minDistToSpawns(tx, tz, spawns) < 22) continue;
    if (!isTileClearForScrap(tx, tz, 1)) continue;
    reserveScrapSpot(tx, tz, contestedScrapAmount, false);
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

  // Populate 3-zone radial gradient crystal pockets AFTER scrap yards & tracks so RNG and tracks are 100% unchanged.
  populateGradientCrystalPockets({
    map,
    spawns,
    starterClusters,
    seepNodes,
    salvageNodes,
    scrapFields,
    usedSet,
  });

  return scrapFields;
}

function buildReachableFromSpawnsMask(
  spawns: readonly SpawnPoint[],
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  size: number
): Uint8Array {
  const N = size * size;
  const reachable = new Uint8Array(N);
  if (spawns.length === 0) return reachable;
  const stepMask = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const deltas = [1, -1, size, -size, size + 1, size - 1, -size + 1, -size - 1];
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  // Find a walkable start tile near spawn 0 (all spawns are mutually connected via ensureMapConnectivity).
  const s0 = spawns[0];
  let startIdx = -1;
  for (let r = 0; r <= 8 && startIdx < 0; r++) {
    for (let dz = -r; dz <= r && startIdx < 0; dz++) {
      for (let dx = -r; dx <= r && startIdx < 0; dx++) {
        const tx = s0.tx + dx;
        const tz = s0.tz + dz;
        if (tx < 0 || tz < 0 || tx >= size || tz >= size) continue;
        const idx = tz * size + tx;
        const b = biomes[idx];
        if (walkGrid[idx] === 1 && b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP) {
          startIdx = idx;
        }
      }
    }
  }
  if (startIdx < 0) return reachable;

  reachable[startIdx] = 1;
  queue[tail++] = startIdx;
  while (head < tail) {
    const cur = queue[head++];
    const bits = stepMask[cur];
    for (let d = 0; d < 8; d++) {
      if ((bits & (1 << d)) === 0) continue;
      const next = cur + deltas[d];
      if (reachable[next] === 0) {
        reachable[next] = 1;
        queue[tail++] = next;
      }
    }
  }
  return reachable;
}

/**
 * Populates a deterministic, radially fair 3-zone crystal pocket gradient on standard skirmish maps:
 * 1. Base / Outer Ring: small Voltaic (+ 1 rare Starfire) accent pocket near each spawn's natural flank.
 * 2. Mid-Map Ring: symmetric medium Voltaic + Starfire pockets across mid-map flank sectors.
 * 3. Map Center: guarantees a grand Voltaic + Starfire core field if center lacks high-value crystals.
 */
export function populateGradientCrystalPockets({
  map,
  spawns,
  starterClusters,
  seepNodes,
  salvageNodes,
  scrapFields,
  usedSet,
}: GradientCrystalPocketsOptions): number {
  if (!isStandardSkirmishGradientMap(map)) return 0;
  const crystals = map.initialCrystals;
  if (!Array.isArray(crystals)) return 0;

  const { biomes, heights, walkGrid } = map;
  const cx = MAP_SIZE * 0.5;
  const cz = MAP_SIZE * 0.5;
  const avgSpawnR = spawns.reduce((acc, s) => acc + Math.hypot(s.tx - cx, s.tz - cz), 0) / Math.max(1, spawns.length);
  const midOuterLimit = Math.max(64, avgSpawnR * 0.74);
  const pocketRng = new SeededRNG((((map.seed ?? 1337) as number) ^ 0x5c7a3b19) >>> 0);

  const resTier = map.proceduralConfig?.resources ?? 'standard';
  const baseVoltaic = resTier === 'scarce' ? 2 : resTier === 'abundant' || resTier === 'rich' ? 3 : 2;
  const baseStarfire = resTier === 'scarce' ? 0 : 1;
  const baseTiles = baseVoltaic + baseStarfire;
  const midTiles = resTier === 'scarce' ? 4 : resTier === 'abundant' ? 8 : resTier === 'rich' ? 7 : 6;
  const midStarfire = resTier === 'scarce' ? 1 : resTier === 'abundant' ? 3 : 2;
  const centerFallbackTiles = resTier === 'scarce' ? 10 : resTier === 'abundant' ? 18 : resTier === 'rich' ? 16 : 14;
  const centerFallbackStarfire = resTier === 'scarce' ? 4 : resTier === 'abundant' ? 7 : resTier === 'rich' ? 6 : 5;

  const reachable = buildReachableFromSpawnsMask(spawns, biomes, heights, walkGrid, MAP_SIZE);

  // Build fast avoid lists from structural features already placed before this stage.
  const structureKeepouts: Array<{ tx: number; tz: number; r: number }> = [];
  for (const s of salvageNodes) structureKeepouts.push({ tx: s.tx, tz: s.tz, r: 6.5 });
  for (const sf of scrapFields) structureKeepouts.push({ tx: sf.tx, tz: sf.tz, r: 5.5 });
  for (const br of map.bridges || []) {
    structureKeepouts.push({ tx: br.tx, tz: br.tz, r: 5.5 });
    if (br.ax !== undefined && br.az !== undefined) structureKeepouts.push({ tx: br.ax, tz: br.az, r: 4.5 });
    if (br.bx !== undefined && br.bz !== undefined) structureKeepouts.push({ tx: br.bx, tz: br.bz, r: 4.5 });
  }
  for (const v of map.viaducts || []) structureKeepouts.push({ tx: v.tx, tz: v.tz, r: 5.5 });
  for (const t of map.tunnels || []) {
    structureKeepouts.push({ tx: t.cx, tz: t.cz, r: 5.5 });
    structureKeepouts.push({ tx: t.ax, tz: t.az, r: 4.5 });
    structureKeepouts.push({ tx: t.bx, tz: t.bz, r: 4.5 });
  }
  for (const ep of map.edgePortals || []) structureKeepouts.push({ tx: ep.tx, tz: ep.tz, r: 6.0 });
  for (const d of map.urbanDistricts || []) {
    structureKeepouts.push({ tx: d.cx, tz: d.cz, r: Math.max(4.5, d.radius * 0.65) });
  }

  const isInsidePaddedSpawnZone = (tx: number, tz: number): boolean => {
    for (let i = 0; i < spawns.length; i++) {
      const s = spawns[i];
      if (Math.abs(tx - s.tx) <= 11 && Math.abs(tz - s.tz) <= 11) return true;
    }
    return false;
  };

  const isValidPocketTile = (tx: number, tz: number, checkStructures = true): boolean => {
    if (tx < 6 || tx >= MAP_SIZE - 6 || tz < 6 || tz >= MAP_SIZE - 6) return false;
    const idx = tz * MAP_SIZE + tx;
    if (walkGrid[idx] !== 1 || reachable[idx] !== 1 || usedSet.has(idx)) return false;
    if (isBlockedResourceBiome(biomes[idx])) return false;
    if (isInsidePaddedSpawnZone(tx, tz)) return false;
    if (checkStructures) {
      for (let i = 0; i < structureKeepouts.length; i++) {
        const k = structureKeepouts[i];
        if (Math.hypot(tx - k.tx, tz - k.tz) < k.r) return false;
      }
    }
    return true;
  };

  // Build pre-existing keepout masks (matching urbanProps.ts / utilityPlanning.ts / sceneComposer.ts)
  // so expanding existing center seepNode clusters stays strictly inside their existing keepout footprint.
  const N = MAP_SIZE * MAP_SIZE;
  const existingOcc = new Uint8Array(N);
  const existingClr = new Uint8Array(N);
  const existingRko = new Uint8Array(N);
  const existingLand = new Uint8Array(N);
  const stampKeepoutDisk = (arr: Uint8Array, ox: number, oz: number, r2: number, r: number): void => {
    for (let dz = -r; dz <= r; dz++) {
      const z = oz + dz;
      if (z < 0 || z >= MAP_SIZE) continue;
      for (let dx = -r; dx <= r; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const x = ox + dx;
        if (x >= 0 && x < MAP_SIZE) arr[z * MAP_SIZE + x] = 1;
      }
    }
  };
  for (let i = 0; i < seepNodes.length; i++) {
    const s = seepNodes[i];
    stampKeepoutDisk(existingOcc, s.tx, s.tz, 9, 3);
    stampKeepoutDisk(existingClr, s.tx, s.tz, 16, 4);
    stampKeepoutDisk(existingRko, s.tx, s.tz, 25, 5);
    stampKeepoutDisk(existingLand, s.tx, s.tz, 25, 5);
  }
  for (let i = 0; i < crystals.length; i++) {
    const c = crystals[i];
    stampKeepoutDisk(existingOcc, c.tx, c.tz, 2, 2);
    stampKeepoutDisk(existingClr, c.tx, c.tz, 5, 2);
    stampKeepoutDisk(existingRko, c.tx, c.tz, 9, 3);
    stampKeepoutDisk(existingLand, c.tx, c.tz, 16, 4);
  }
  const fitsInsideExistingKeepout = (tx: number, tz: number): boolean => {
    for (let dz = -4; dz <= 4; dz++) {
      const z = tz + dz;
      if (z < 0 || z >= MAP_SIZE) return false;
      for (let dx = -4; dx <= 4; dx++) {
        const d2 = dx * dx + dz * dz;
        if (d2 > 16) continue;
        const x = tx + dx;
        if (x < 0 || x >= MAP_SIZE) return false;
        const idx = z * MAP_SIZE + x;
        if (d2 <= 2 && existingOcc[idx] === 0) return false;
        if (d2 <= 5 && existingClr[idx] === 0) return false;
        if (d2 <= 9 && existingRko[idx] === 0) return false;
        if (existingLand[idx] === 0) return false;
      }
    }
    return true;
  };

  // --- STEP 0: Re-grade existing seepNode clusters radially (Center > Mid > Outer) without shifting anchors ---
  // Preserving each cluster's northernmost (min tileIdx) anchor and keeping added tiles within <= 6.0 tiles
  // of that anchor ensures `extractCrystalClusterAnchors` & `fields.lanes` stay 100% invariant.
  if (seepNodes.length > 0 && crystals.length > 0) {
    const indicesBySeep: number[][] = seepNodes.map(() => []);
    for (let ci = 0; ci < crystals.length; ci++) {
      const c = crystals[ci];
      if ((c.variant ?? 1) < 2) continue;
      let bestSi = -1;
      let bestD = 5.6;
      for (let si = 0; si < seepNodes.length; si++) {
        const d = Math.hypot(c.tx - seepNodes[si].tx, c.tz - seepNodes[si].tz);
        if (d < bestD) {
          bestD = d;
          bestSi = si;
        }
      }
      if (bestSi >= 0) indicesBySeep[bestSi].push(ci);
    }

    const toAppend: CrystalTile[] = [];
    const tileMax = CRYSTAL_CONFIG.maxAmount;
    const viridianMax = CRYSTAL_CONFIG.viridianMaxAmount;

    const gradeSeepMembers = (
      memberIndices: readonly number[],
      highValCount: number,
      starGoal: number,
      coreVariant: number,
      starMinFrac: number,
      viridianBase: number,
      viridianMinFrac: number,
      viridianMaxFrac: number
    ): void => {
      for (let k = 0; k < memberIndices.length; k++) {
        const ct = crystals[memberIndices[k]];
        if (k < starGoal) {
          ct.variant = 3;
          ct.amount = Math.max(ct.amount, Math.round(tileMax * starMinFrac));
        } else if (k < highValCount) {
          ct.variant = coreVariant;
        } else {
          ct.variant = 1;
          ct.amount = Math.round(
            clamp(viridianBase + pocketRng.range(-40, 60), viridianMax * viridianMinFrac, viridianMax * viridianMaxFrac)
          );
        }
      }
    };

    for (let si = 0; si < seepNodes.length; si++) {
      const node = seepNodes[si];
      const memberIndices = indicesBySeep[si];
      if (memberIndices.length === 0) continue;
      // Identify the northernmost (min tileIdx) tile so the cluster's lane anchor never shifts.
      let anchorCi = memberIndices[0];
      let anchorTileIdx = crystals[anchorCi].tz * MAP_SIZE + crystals[anchorCi].tx;
      for (let k = 1; k < memberIndices.length; k++) {
        const ci = memberIndices[k];
        const tIdx = crystals[ci].tz * MAP_SIZE + crystals[ci].tx;
        if (tIdx < anchorTileIdx) {
          anchorTileIdx = tIdx;
          anchorCi = ci;
        }
      }
      const anchorTx = crystals[anchorCi].tx;
      const anchorTz = crystals[anchorCi].tz;

      memberIndices.sort((a, b) => {
        const da = Math.hypot(crystals[a].tx - node.tx, crystals[a].tz - node.tz);
        const db = Math.hypot(crystals[b].tx - node.tx, crystals[b].tz - node.tz);
        return da - db;
      });
      const dCenter = Math.hypot(node.tx - cx, node.tz - cz);
      const isPureStarfireNode = (node.variant ?? 0) >= 3;

      if (dCenter < 34) {
        // Center: biggest, richest grand prize (promote 5 innermost tiles to Starfire + add up to 4 tight tiles
        // packed inside radius <= 2.65 so the seepNode's existing utility/scene keepout is preserved).
        const starGoal = isPureStarfireNode ? memberIndices.length : Math.min(memberIndices.length, 5);
        for (let k = 0; k < starGoal; k++) {
          const ct = crystals[memberIndices[k]];
          ct.variant = 3;
          ct.amount = Math.max(ct.amount, Math.round(tileMax * 0.88));
        }
        const expandCount = resTier === 'scarce' ? 2 : resTier === 'abundant' ? 5 : 4;
        const expandRadius = 2.65;
        const minX = Math.max(6, Math.floor(node.tx - expandRadius));
        const maxX = Math.min(MAP_SIZE - 7, Math.ceil(node.tx + expandRadius));
        const minZ = Math.max(6, Math.floor(node.tz - expandRadius));
        const maxZ = Math.min(MAP_SIZE - 7, Math.ceil(node.tz + expandRadius));
        const extraCands: Array<{ tx: number; tz: number; idx: number; d: number }> = [];
        for (let tz = minZ; tz <= maxZ; tz++) {
          for (let tx = minX; tx <= maxX; tx++) {
            const idx = tz * MAP_SIZE + tx;
            if (idx <= anchorTileIdx) continue;
            const dAnchor = Math.hypot(tx - anchorTx, tz - anchorTz);
            if (dAnchor > 5.85) continue;
            const d = Math.hypot(tx - node.tx, tz - node.tz);
            if (d <= expandRadius && isValidPocketTile(tx, tz, false) && fitsInsideExistingKeepout(tx, tz)) {
              extraCands.push({ tx, tz, idx, d });
            }
          }
        }
        extraCands.sort((a, b) => a.d - b.d);
        const picked = extraCands.slice(0, expandCount);
        for (const p of picked) {
          usedSet.add(p.idx);
          toAppend.push({
            tx: p.tx,
            tz: p.tz,
            amount: Math.round(clamp(84 + pocketRng.range(-6, 10), tileMax * 0.58, tileMax * 0.96)),
            variant: isPureStarfireNode ? 3 : 2,
          });
        }
      } else if (dCenter <= midOuterLimit) {
        // Mid-Map: medium-rich contested clusters (promote 3 innermost tiles to Starfire, Voltaic core, Viridian rim)
        const highValCount = resTier === 'scarce' ? 10 : resTier === 'abundant' ? 16 : 13;
        const starGoal = isPureStarfireNode
          ? memberIndices.length
          : Math.min(highValCount, resTier === 'scarce' ? 2 : 3);
        gradeSeepMembers(memberIndices, highValCount, starGoal, isPureStarfireNode ? 3 : 2, 0.82, 540, 0.45, 0.85);
      } else {
        // Outer Ring: compact Voltaic + 1 Starfire core rimmed with Viridian (preserves tile keepout & anchors)
        const highValCount = resTier === 'scarce' ? 5 : resTier === 'abundant' ? 8 : 7;
        const starGoal = isPureStarfireNode ? Math.min(highValCount, 3) : Math.min(highValCount, 1);
        gradeSeepMembers(memberIndices, highValCount, starGoal, 2, 0.78, 560, 0.48, 0.88);
      }
    }

    for (const c of toAppend) crystals.push(c);
  }

  const countValidPocketTiles = (px: number, pz: number, radius: number): number => {
    const { minX, maxX, minZ, maxZ } = getClampedTileBounds(px, pz, radius, 6);
    let count = 0;
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        if (Math.hypot(tx - px, tz - pz) <= radius && isValidPocketTile(tx, tz)) {
          count++;
        }
      }
    }
    return count;
  };

  // Distance to nearest asphalt tile within a local window (used to nestle mid-map pockets near existing lanes).
  const isNearRoadCorridor = (px: number, pz: number, maxDist = 9): boolean => {
    const minX = Math.max(2, Math.floor(px - maxDist));
    const maxX = Math.min(MAP_SIZE - 3, Math.ceil(px + maxDist));
    const minZ = Math.max(2, Math.floor(pz - maxDist));
    const maxZ = Math.min(MAP_SIZE - 3, Math.ceil(pz + maxDist));
    const r2 = maxDist * maxDist;
    for (let tz = minZ; tz <= maxZ; tz++) {
      const dz = tz - pz;
      const row = tz * MAP_SIZE;
      for (let tx = minX; tx <= maxX; tx++) {
        const dx = tx - px;
        if (dx * dx + dz * dz <= r2 && biomes[row + tx] === BIOME.ASPHALT) {
          return true;
        }
      }
    }
    return false;
  };

  const placedCenters: TilePoint[] = [];
  let totalAdded = 0;

  const isCenterClear = (px: number, pz: number, minSeepDist: number, minPeerDist: number): boolean => {
    if (px < 8 || px >= MAP_SIZE - 8 || pz < 8 || pz >= MAP_SIZE - 8) return false;
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(px - seepNodes[i].tx, pz - seepNodes[i].tz) < minSeepDist) return false;
    }
    for (let i = 0; i < placedCenters.length; i++) {
      if (Math.hypot(px - placedCenters[i].tx, pz - placedCenters[i].tz) < minPeerDist) return false;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(px - salvageNodes[i].tx, pz - salvageNodes[i].tz) < 7.5) return false;
    }
    for (let i = 0; i < scrapFields.length; i++) {
      if (Math.hypot(px - scrapFields[i].tx, pz - scrapFields[i].tz) < 6.5) return false;
    }
    return true;
  };

  const stampPocket = (
    px: number,
    pz: number,
    radius: number,
    targetTiles: number,
    starfireCore: number,
    baseAmount: number
  ): number => {
    const { minX, maxX, minZ, maxZ } = getClampedTileBounds(px, pz, radius, 6);
    const candidates: Array<{ tx: number; tz: number; idx: number; d: number; sortKey: number }> = [];
    for (let tz = minZ; tz <= maxZ; tz++) {
      for (let tx = minX; tx <= maxX; tx++) {
        const d = Math.hypot(tx - px, tz - pz);
        if (d > radius || !isValidPocketTile(tx, tz)) continue;
        candidates.push({ tx, tz, idx: tz * MAP_SIZE + tx, d, sortKey: d + pocketRng.range(-0.25, 0.25) });
      }
    }
    const placed = commitSortedCrystalCandidates(
      candidates,
      crystals,
      usedSet,
      targetTiles,
      starfireCore,
      2,
      baseAmount,
      radius,
      pocketRng,
      0.22,
      0.52,
      0.1
    );
    if (placed === 0) return 0;
    placedCenters.push({ tx: Math.round(px), tz: Math.round(pz) });
    totalAdded += placed;
    return placed;
  };

  // --- ZONE 1: Base / Outer Ring Accent Pockets (symmetric per spawn, embedded on outer edge of starter field) ---
  // Keeps total starting Viridian reserve intact (redistributing Viridian yield across remaining starter tiles)
  // while embedding a small, shimmering accent pocket (2-3 Voltaic + 1 rare Starfire) on the forward-facing outer
  // edge of each spawn's starting field with zero keepout/prop-path regression.
  for (let i = 0; i < spawns.length; i++) {
    const sp = spawns[i];
    let existingNear = 0;
    for (let ci = 0; ci < crystals.length; ci++) {
      const c = crystals[ci];
      if ((c.variant ?? 1) >= 2 && Math.hypot(c.tx - sp.tx, c.tz - sp.tz) <= 24) {
        existingNear++;
      }
    }
    if (existingNear >= 3) continue;

    const starter = starterClusters[i];
    if (!starter) continue;

    const starterIndices: number[] = [];
    for (let ci = 0; ci < crystals.length; ci++) {
      const c = crystals[ci];
      if ((c.variant ?? 1) !== 1) continue;
      if (Math.hypot(c.tx - starter.tx, c.tz - starter.tz) <= 5.5) {
        starterIndices.push(ci);
      }
    }
    if (starterIndices.length < baseTiles + 4) continue;

    const dx = cx - sp.tx;
    const dz = cz - sp.tz;
    const len = Math.hypot(dx, dz) || 1;
    const ux = dx / len;
    const uz = dz / len;

    // Sort starter tiles so the forward-outer edge facing toward the map center comes first.
    starterIndices.sort((a, b) => {
      const ca = crystals[a];
      const cb = crystals[b];
      const scoreA =
        (ca.tx - starter.tx) * ux +
        (ca.tz - starter.tz) * uz +
        Math.hypot(ca.tx - starter.tx, ca.tz - starter.tz) * 0.45;
      const scoreB =
        (cb.tx - starter.tx) * ux +
        (cb.tz - starter.tz) * uz +
        Math.hypot(cb.tx - starter.tx, cb.tz - starter.tz) * 0.45;
      return scoreB - scoreA;
    });

    // Pick a tight cluster of `baseTiles` on that forward-outer edge so the accent pocket reads cleanly together.
    const edgeSeed = crystals[starterIndices[0]];
    const accentPool = [...starterIndices].sort(
      (a, b) =>
        Math.hypot(crystals[a].tx - edgeSeed.tx, crystals[a].tz - edgeSeed.tz) -
        Math.hypot(crystals[b].tx - edgeSeed.tx, crystals[b].tz - edgeSeed.tz)
    );
    const accentIndices = new Set(accentPool.slice(0, baseTiles));
    const accentList = accentPool.slice(0, baseTiles);

    let displacedViridian = 0;
    const tileMax = CRYSTAL_CONFIG.maxAmount;
    for (let k = 0; k < accentList.length; k++) {
      const ct = crystals[accentList[k]];
      displacedViridian += ct.amount;
      ct.variant = k < baseStarfire ? 3 : 2;
      ct.amount = Math.round(clamp(78 + pocketRng.range(-6, 10), tileMax * 0.55, tileMax * 0.96));
    }

    // Preserve total starting Viridian reserve across the remaining Viridian starter tiles.
    const remainingViridian = starterIndices.filter((idx) => !accentIndices.has(idx));
    if (remainingViridian.length > 0 && displacedViridian > 0) {
      const bonusPerTile = Math.round(displacedViridian / remainingViridian.length);
      const maxViridian = Math.round(CRYSTAL_CONFIG.viridianMaxAmount * 0.96);
      for (const idx of remainingViridian) {
        crystals[idx].amount = Math.min(maxViridian, crystals[idx].amount + bonusPerTile);
      }
    }
    placedCenters.push({ tx: edgeSeed.tx, tz: edgeSeed.tz });
  }

  // --- ZONE 2: Mid-Map Ring Pockets (flanking contested mid-map Salvage Relays / Scrap Yards, or bisectors) ---
  // Contested Salvage Relays are already proven walk-fair (<= 15% diff) across all spawns, already connected
  // by `fields.lanes`, and already carry `resourceKeepout` — so flanking them with medium Voltaic + Starfire
  // pockets rewards mid-map control without displacing scenic sites, cover fields, or Wave 7 rule landmarks!
  let existingMidHighVal = 0;
  for (let ci = 0; ci < crystals.length; ci++) {
    const c = crystals[ci];
    if ((c.variant ?? 1) < 2) continue;
    const d = Math.hypot(c.tx - cx, c.tz - cz);
    if (d >= 30 && d <= midOuterLimit) existingMidHighVal++;
  }

  const spawnAngles = spawns.map((s) => Math.atan2(s.tz - cz, s.tx - cx)).sort((a, b) => a - b);
  const bisectorAngles: number[] = [];
  for (let i = 0; i < spawnAngles.length; i++) {
    const a0 = spawnAngles[i];
    const a1 = i + 1 < spawnAngles.length ? spawnAngles[i + 1] : spawnAngles[0] + Math.PI * 2;
    bisectorAngles.push(a0 + (a1 - a0) * 0.5);
  }

  const midTargetThreshold = spawns.length * 8;
  if (existingMidHighVal < midTargetThreshold) {
    // Anchor-flanking pocket stamper: places `midTiles` tightly clustered outside an anchor's 5x5 clear zone
    // (dist 3.0..5.2 from anchor, respecting biomes, walkGrid, reachability, bridges/tunnels, and spawn zones).
    const stampAnchorFlankPocket = (ax: number, az: number): number => {
      const candidates: Array<{ tx: number; tz: number; idx: number; d: number; score: number }> = [];
      const minX = Math.max(6, Math.floor(ax - 5));
      const maxX = Math.min(MAP_SIZE - 7, Math.ceil(ax + 5));
      const minZ = Math.max(6, Math.floor(az - 5));
      const maxZ = Math.min(MAP_SIZE - 7, Math.ceil(az + 5));
      const dirX = cx - ax;
      const dirZ = cz - az;
      const dirLen = Math.hypot(dirX, dirZ) || 1;
      const ux = dirX / dirLen;
      const uz = dirZ / dirLen;
      for (let tz = minZ; tz <= maxZ; tz++) {
        for (let tx = minX; tx <= maxX; tx++) {
          const d = Math.hypot(tx - ax, tz - az);
          if (d < 2.9 || d > 4.6) continue;
          const idx = tz * MAP_SIZE + tx;
          if (walkGrid[idx] !== 1 || reachable[idx] !== 1 || usedSet.has(idx)) continue;
          if (isBlockedResourceBiome(biomes[idx])) continue;
          if (isInsidePaddedSpawnZone(tx, tz)) continue;
          if (minDistToSpawns(tx, tz, spawns) < 22) continue;
          // Keep clear of bridges, viaducts, tunnels, edge portals, and other scrap/salvage anchors
          let blocked = false;
          for (let i = 0; i < structureKeepouts.length; i++) {
            const k = structureKeepouts[i];
            if (Math.hypot(k.tx - ax, k.tz - az) < 1.5) continue;
            if (Math.hypot(tx - k.tx, tz - k.tz) < k.r) {
              blocked = true;
              break;
            }
          }
          if (blocked) continue;
          const align = (tx - ax) * ux + (tz - az) * uz;
          candidates.push({ tx, tz, idx, d, score: -d * 1.4 + align * 0.2 });
        }
      }
      if (candidates.length < midTiles) return 0;
      candidates.sort((a, b) => b.score - a.score);
      const seedTile = candidates[0];
      candidates.sort(
        (a, b) =>
          Math.hypot(a.tx - seedTile.tx, a.tz - seedTile.tz) - Math.hypot(b.tx - seedTile.tx, b.tz - seedTile.tz)
      );
      const chosen = candidates.slice(0, midTiles);
      const tileMax = CRYSTAL_CONFIG.maxAmount;
      for (let k = 0; k < chosen.length; k++) {
        const c = chosen[k];
        usedSet.add(c.idx);
        const tileVar = k < midStarfire ? 3 : 2;
        const amt = Math.round(clamp(82 + pocketRng.range(-6, 10), tileMax * 0.55, tileMax * 0.96));
        crystals.push({ tx: c.tx, tz: c.tz, amount: amt, variant: tileVar });
      }
      placedCenters.push({ tx: seedTile.tx, tz: seedTile.tz });
      totalAdded += chosen.length;
      return chosen.length;
    };

    // Helper: keep mid-map crystal pockets clear of crowded urban district edges so nearby
    // road-served rule landmarks (cryo pump stations, substations) and cover fields stay unobstructed.
    const isClearOfDistrictEdge = (tx: number, tz: number, margin = 4.5): boolean => {
      const districts = map.urbanDistricts || [];
      for (let i = 0; i < districts.length; i++) {
        const d = districts[i];
        if (Math.hypot(tx - d.cx, tz - d.cz) < d.radius + margin) return false;
      }
      return true;
    };

    // Priority 1: Flank contested mid-map Scrap Yards (already routed resource hubs with zero landmark/power conflicts).
    const maxMidPockets = Math.max(2, Math.min(6, spawns.length));
    let midPocketsPlaced = 0;
    const midAnchors: TilePoint[] = [];
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (sf.isStarter) continue;
      const dC = Math.hypot(sf.tx - cx, sf.tz - cz);
      if (dC < 24 || dC > 70) continue;
      if (minDistToSpawns(sf.tx, sf.tz, spawns) < 22) continue;
      if (!isFlat3x3Tile(sf.tx, sf.tz, heights, walkGrid, MAP_SIZE, 0.22)) continue;
      if (seepNodes.some((n) => Math.hypot(n.tx - sf.tx, n.tz - sf.tz) < 9.5)) continue;
      midAnchors.push({ tx: sf.tx, tz: sf.tz });
    }
    // Priority 2: Supplement with contested mid-map Salvage Relays only until at least 2 mid anchors exist.
    for (let i = 0; i < salvageNodes.length && midAnchors.length < 2; i++) {
      const s = salvageNodes[i];
      const dC = Math.hypot(s.tx - cx, s.tz - cz);
      if (dC < 28 || dC > 62) continue;
      if (minDistToSpawns(s.tx, s.tz, spawns) < 22) continue;
      if (!isClearOfDistrictEdge(s.tx, s.tz, 4.5)) continue;
      if (seepNodes.some((n) => Math.hypot(n.tx - s.tx, n.tz - s.tz) < 9.5)) continue;
      if (midAnchors.some((a) => Math.hypot(a.tx - s.tx, a.tz - s.tz) < 12.0)) continue;
      midAnchors.push({ tx: s.tx, tz: s.tz });
    }

    for (let i = 0; i < midAnchors.length && midPocketsPlaced < maxMidPockets; i++) {
      if (stampAnchorFlankPocket(midAnchors[i].tx, midAnchors[i].tz) > 0) {
        midPocketsPlaced++;
      }
    }

    // Priority 3: Fallback symmetric bisector pockets only if map has < 2 anchor-flank mid pockets.
    if (midPocketsPlaced < 2) {
      const midRadii = [42, 38, 46, 35, 50];
      const midDeltaDegs = [0, 8, -8, 16, -16, 24, -24];
      for (let gi = 0; gi < bisectorAngles.length && midPocketsPlaced < maxMidPockets; gi++) {
        let found: TilePoint | null = null;
        for (let ri = 0; ri < midRadii.length && !found; ri++) {
          const r = midRadii[ri];
          for (let di = 0; di < midDeltaDegs.length && !found; di++) {
            const ang = bisectorAngles[gi] + (midDeltaDegs[di] * Math.PI) / 180;
            const tx = Math.round(cx + Math.cos(ang) * r);
            const tz = Math.round(cz + Math.sin(ang) * r);
            const dC = Math.hypot(tx - cx, tz - cz);
            if (dC < 33 || dC > 50) continue;
            if (minDistToSpawns(tx, tz, spawns) < 23) continue;
            if (!isClearOfDistrictEdge(tx, tz, 4.5)) continue;
            if (!isFlat3x3Tile(tx, tz, heights, walkGrid, MAP_SIZE, 0.48)) continue;
            if (!isCenterClear(tx, tz, 11.0, 14.0)) continue;
            if (isNearRoadCorridor(tx, tz, 5.5)) continue;
            if (countValidPocketTiles(tx, tz, 1.85) >= midTiles) found = { tx, tz };
          }
        }
        if (found) {
          stampPocket(found.tx, found.tz, 1.85, midTiles, midStarfire, 82);
          midPocketsPlaced++;
        }
      }
    }
  }

  // --- ZONE 3: Map Center Grand Crystal Field Guarantee ---
  let centerHighVal = 0;
  for (let ci = 0; ci < crystals.length; ci++) {
    const c = crystals[ci];
    if ((c.variant ?? 1) >= 2 && Math.hypot(c.tx - cx, c.tz - cz) <= 32) {
      centerHighVal++;
    }
  }
  if (centerHighVal < 12) {
    const minNeeded = Math.max(8, centerFallbackTiles - 4);
    let singleCenter: TilePoint | null = null;
    const centerRings = [0, 5, 9, 13];
    for (let ri = 0; ri < centerRings.length && !singleCenter; ri++) {
      const r = centerRings[ri];
      const steps = r === 0 ? 1 : 8;
      for (let si = 0; si < steps && !singleCenter; si++) {
        const ang = (si / steps) * Math.PI * 2;
        const tx = Math.round(cx + Math.cos(ang) * r);
        const tz = Math.round(cz + Math.sin(ang) * r);
        if (minDistToSpawns(tx, tz, spawns) < 22) continue;
        if (!isCenterClear(tx, tz, 8.0, 10.0)) continue;
        if (countValidPocketTiles(tx, tz, 3.8) >= minNeeded) {
          singleCenter = { tx, tz };
        }
      }
    }
    if (singleCenter) {
      stampPocket(singleCenter.tx, singleCenter.tz, 3.9, centerFallbackTiles, centerFallbackStarfire, 88);
    } else {
      const pairTiles = Math.max(6, Math.round(centerFallbackTiles * 0.65));
      const pairStar = Math.max(2, Math.round(centerFallbackStarfire * 0.6));
      const baseAng = bisectorAngles[0] ?? 0;
      const pairDeltaDegs = [0, 9, -9, 18, -18, 27, -27];
      let pairPts: [TilePoint, TilePoint] | null = null;
      for (let r = 14; r <= 27 && !pairPts; r += 3) {
        for (let di = 0; di < pairDeltaDegs.length && !pairPts; di++) {
          const ang = baseAng + (pairDeltaDegs[di] * Math.PI) / 180;
          const ax = Math.round(cx + Math.cos(ang) * r);
          const az = Math.round(cz + Math.sin(ang) * r);
          const bx = Math.round(cx - Math.cos(ang) * r);
          const bz = Math.round(cz - Math.sin(ang) * r);
          if (
            minDistToSpawns(ax, az, spawns) >= 22 &&
            minDistToSpawns(bx, bz, spawns) >= 22 &&
            isCenterClear(ax, az, 8.0, 10.0) &&
            isCenterClear(bx, bz, 8.0, 10.0) &&
            countValidPocketTiles(ax, az, 3.2) >= pairTiles &&
            countValidPocketTiles(bx, bz, 3.2) >= pairTiles
          ) {
            pairPts = [
              { tx: ax, tz: az },
              { tx: bx, tz: bz },
            ];
          }
        }
      }
      if (pairPts) {
        stampPocket(pairPts[0].tx, pairPts[0].tz, 3.3, pairTiles, pairStar, 86);
        stampPocket(pairPts[1].tx, pairPts[1].tz, 3.3, pairTiles, pairStar, 86);
      }
    }
  }

  return totalAdded;
}
