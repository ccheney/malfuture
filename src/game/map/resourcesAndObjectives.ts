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
import { addLink, addPlace, findPlaceNear, getPlaceById, type Place, type WorldGraph } from './worldGraph.js';
import { computeSpawnWalkableDistanceFields, FIELD_DIST_UNREACHABLE } from './fields.js';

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

export interface RebalanceSalvageOptions {
  salvageNodes: SalvageNode[];
  spawns: readonly SpawnPoint[];
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  seepNodes?: readonly SeepNode[];
  starterClusters?: readonly TilePoint[];
  urbanDistricts?: ReadonlyArray<{ cx: number; cz: number; radius: number }>;
  worldGraph?: WorldGraph | null;
  autoBridges?: ReadonlyArray<readonly [number, number, number, number, number?]>;
  gridSize?: number;
}

/**
 * Rebalance Salvage Relays onto contested ground (path distance difference between the two
 * nearest spawns <= 15%, stand-off >= 18 tiles from all spawns) once connectivity & bridges exist.
 */
export function rebalanceContestedSalvageNodes({
  salvageNodes,
  spawns,
  biomes,
  heights,
  walkGrid,
  seepNodes = [],
  starterClusters = [],
  urbanDistricts = [],
  worldGraph = null,
  autoBridges = [],
  gridSize = MAP_SIZE,
}: RebalanceSalvageOptions): void {
  if (!Array.isArray(salvageNodes) || salvageNodes.length === 0 || spawns.length < 2) return;

  const pCount = spawns.length;
  const spawnPathDists = computeSpawnWalkableDistanceFields(spawns, gridSize, biomes, heights, walkGrid);
  const cx = gridSize * 0.5;
  const cz = gridSize * 0.5;

  const isPadSafe = (tx: number, tz: number, strictPad: boolean): boolean => {
    if (tx < 8 || tx > gridSize - 9 || tz < 8 || tz > gridSize - 9) return false;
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
    if (minDistToSpawns(tx, tz, spawns) < 18.5) return false;

    const cH = heights[cIdx];
    if (strictPad) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const nx = tx + dx;
          const nz = tz + dz;
          if (nx < 3 || nx >= gridSize - 3 || nz < 3 || nz >= gridSize - 3) return false;
          const nIdx = nz * gridSize + nx;
          const nb = biomes[nIdx];
          if (nb === BIOME.ASPHALT) return false;
          if (Math.abs(dx) <= 1 && Math.abs(dz) <= 1) {
            if (walkGrid[nIdx] !== 1) return false;
            if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.CLIFF) return false;
            if (Math.abs(heights[nIdx] - cH) > 0.9) return false;
          }
        }
      }
    } else {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const nx = tx + dx;
          const nz = tz + dz;
          if (nx < 3 || nx >= gridSize - 3 || nz < 3 || nz >= gridSize - 3) return false;
          const nIdx = nz * gridSize + nx;
          const nb = biomes[nIdx];
          if (nb === BIOME.WATER || nb === BIOME.SEEP || nb === BIOME.CLIFF) {
            if (dx === 0 || dz === 0) return false;
          }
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
    return true;
  };

  interface RelayCand {
    tx: number;
    tz: number;
    idx: number;
    contestedDiff: number;
  }

  const collect = (stride: number, districtPad: number, strictPad: boolean, maxDiff: number): RelayCand[] => {
    const out: RelayCand[] = [];
    for (let tz = 8; tz < gridSize - 8; tz += stride) {
      for (let tx = 8; tx < gridSize - 8; tx += stride) {
        if (!isPadSafe(tx, tz, strictPad)) continue;
        if (districtPad >= 0) {
          let inDistrict = false;
          for (let di = 0; di < urbanDistricts.length; di++) {
            const d = urbanDistricts[di];
            if (Math.hypot(tx - d.cx, tz - d.cz) <= d.radius + districtPad) {
              inDistrict = true;
              break;
            }
          }
          if (inDistrict) continue;
        }
        const idx = tz * gridSize + tx;
        let d0 = FIELD_DIST_UNREACHABLE;
        let d1 = FIELD_DIST_UNREACHABLE;
        let unreachable = false;
        for (let s = 0; s < pCount; s++) {
          const d = spawnPathDists[s][idx];
          if (d >= FIELD_DIST_UNREACHABLE || d < 18.5) {
            unreachable = true;
            break;
          }
          if (d < d0) {
            d1 = d0;
            d0 = d;
          } else if (d < d1) {
            d1 = d;
          }
        }
        if (unreachable || d1 >= FIELD_DIST_UNREACHABLE) continue;
        const contestedDiff = (d1 - d0) / Math.max(1, (d0 + d1) * 0.5);
        if (contestedDiff > maxDiff) continue;
        out.push({ tx, tz, idx, contestedDiff });
      }
    }
    return out;
  };

  let chosen: RelayCand[] = [];
  const targetCount = salvageNodes.length;
  const passConfigs: ReadonlyArray<{
    stride: number;
    districtPad: number;
    strictPad: boolean;
    maxDiff: number;
    peerDists: readonly number[];
  }> = [
    { stride: 2, districtPad: 4.5, strictPad: true, maxDiff: 0.08, peerDists: [24, 16] },
    { stride: 2, districtPad: 2.5, strictPad: true, maxDiff: 0.11, peerDists: [22, 14] },
    { stride: 1, districtPad: 1.5, strictPad: false, maxDiff: 0.12, peerDists: [16, 11, 7.5] },
    { stride: 1, districtPad: 0.0, strictPad: false, maxDiff: 0.135, peerDists: [11, 7.5, 5.0] },
    { stride: 1, districtPad: -1, strictPad: false, maxDiff: 0.135, peerDists: [8, 5.5, 3.5] },
  ];

  for (let pi = 0; pi < passConfigs.length && chosen.length < targetCount; pi++) {
    const cfg = passConfigs[pi];
    const cands = collect(cfg.stride, cfg.districtPad, cfg.strictPad, cfg.maxDiff);
    if (cands.length === 0) continue;

    for (let pdi = 0; pdi < cfg.peerDists.length && chosen.length < targetCount; pdi++) {
      const peerSq = cfg.peerDists[pdi] * cfg.peerDists[pdi];
      const attempt: RelayCand[] = [];
      for (let slot = 0; slot < targetCount; slot++) {
        let best: RelayCand | null = null;
        let bestScore = -Infinity;
        for (let ci = 0; ci < cands.length; ci++) {
          const c = cands[ci];
          let minSq = Infinity;
          for (let k = 0; k < attempt.length; k++) {
            const sq = (c.tx - attempt[k].tx) ** 2 + (c.tz - attempt[k].tz) ** 2;
            if (sq < minSq) minSq = sq;
          }
          if (attempt.length > 0 && minSq < peerSq) continue;
          const distScore =
            attempt.length === 0 ? Math.min(3600, (c.tx - cx) ** 2 + (c.tz - cz) ** 2) : Math.min(3600, minSq);
          const score = distScore - c.contestedDiff * 2400;
          if (score > bestScore) {
            bestScore = score;
            best = c;
          }
        }
        if (!best) break;
        attempt.push(best);
      }
      if (attempt.length > chosen.length) {
        chosen = attempt;
      }
      if (chosen.length >= targetCount) break;
    }
  }

  for (let i = 0; i < Math.min(chosen.length, salvageNodes.length); i++) {
    salvageNodes[i].tx = chosen[i].tx;
    salvageNodes[i].tz = chosen[i].tz;
    if (worldGraph) {
      const label = `Salvage Relay ${i + 1}`;
      const place = worldGraph.places.find((p) => p.kind === 'resource' && p.name === label);
      if (place) {
        place.tx = chosen[i].tx;
        place.tz = chosen[i].tz;
        for (let li = 0; li < worldGraph.links.length; li++) {
          const link = worldGraph.links[li];
          if (link.cls !== 'track') continue;
          if (link.to === place.id) {
            const fromPlace = getPlaceById(worldGraph, link.from);
            link.path = [
              [fromPlace ? fromPlace.tx : chosen[i].tx, fromPlace ? fromPlace.tz : chosen[i].tz],
              [chosen[i].tx, chosen[i].tz],
            ];
            link.crossings = [];
          } else if (link.from === place.id) {
            const toPlace = getPlaceById(worldGraph, link.to);
            link.path = [
              [chosen[i].tx, chosen[i].tz],
              [toPlace ? toPlace.tx : chosen[i].tx, toPlace ? toPlace.tz : chosen[i].tz],
            ];
            link.crossings = [];
          }
        }
      }
    }
  }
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
  contestedCount = 4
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

  const scrapBias = map.mapTheme?.zoneMix?.scrap_wastes ?? 1.0;
  const contestedScrapReserve = scrapBias >= 1.35 ? 3600 : scrapBias <= 0.8 ? 2900 : 3200;

  // 2. 4-6 contested mid-map salvage yards (theme-tuned Alloy reserve, stratified spread)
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
    reserveScrapSpot(scattered[i].tx, scattered[i].tz, contestedScrapReserve, false);
  }
  // Ensure at least 4 contested scrap yards even on constrained island maps
  let contestedNow = scrapFields.filter((s) => !s.isStarter).length;
  for (let attempt = 0; attempt < 160 && contestedNow < 4; attempt++) {
    const tx = rng.int(16, MAP_SIZE - 17);
    const tz = rng.int(16, MAP_SIZE - 17);
    if (minDistToSpawns(tx, tz, spawns) < 22) continue;
    if (!isTileClearForScrap(tx, tz, 1)) continue;
    reserveScrapSpot(tx, tz, contestedScrapReserve, false);
    contestedNow++;
  }

  map.scrapFields = scrapFields;

  if (map.worldGraph) {
    const settlementPlaces: Place[] = [];
    for (let i = 0; i < map.worldGraph.places.length; i++) {
      const p = map.worldGraph.places[i];
      if (p.kind === 'base' || p.kind === 'district') settlementPlaces.push(p);
    }
    for (let i = 0; i < scrapFields.length; i++) {
      const sf = scrapFields[i];
      if (sf.isStarter) continue;
      if (findPlaceNear(map.worldGraph, 'resource', sf.tx, sf.tz, 6)) continue;
      const resPlace = addPlace(map.worldGraph, 'resource', sf.tx, sf.tz, `Scrap Yard ${sf.id}`);
      if (settlementPlaces.length > 0) {
        let nearest = settlementPlaces[0];
        let bestD = Infinity;
        for (let hi = 0; hi < settlementPlaces.length; hi++) {
          const d = Math.hypot(settlementPlaces[hi].tx - sf.tx, settlementPlaces[hi].tz - sf.tz);
          if (d < bestD) {
            bestD = d;
            nearest = settlementPlaces[hi];
          }
        }
        addLink(
          map.worldGraph,
          'track',
          nearest.id,
          resPlace.id,
          [
            [nearest.tx, nearest.tz],
            [resPlace.tx, resPlace.tz],
          ],
          [],
          'intact'
        );
      }
    }
  }

  return scrapFields;
}
