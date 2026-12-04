/**
 * Pure deterministic shared terrain fields & tactical lane computation (#47).
 * Strictly independent of src/engine, src/ui, and src/ai.
 * Uses zero transcendental maths and sorts all seeds/candidates by tile index.
 */

import type { MapFields } from '../types.js';
import { BIOME, type MapDataFields } from './constants.js';
import { ROAD_LINK_CLASSES } from './worldGraph.js';

export type { MapFields };

export const FIELD_DIST_UNREACHABLE = 0xffff;
const LANE_WIDEN_RADIUS = 2;
const LANE_WIDEN_RADIUS_SQ = 5; // r ~ 2.24 tiles -> 5-tile wide corridor

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

// Octile moves with integer 5 / 7 weights (7/5 = 1.40 vs sqrt(2) = 1.414)
const OCTO_WEIGHTED: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 5],
  [-1, 0, 5],
  [0, 1, 5],
  [0, -1, 5],
  [1, 1, 7],
  [-1, 1, 7],
  [1, -1, 7],
  [-1, -1, 7],
];

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function sortUniqueTileIndices(indices: number[]): number[] {
  if (indices.length <= 1) return indices;
  indices.sort((a, b) => a - b);
  let write = 1;
  for (let i = 1; i < indices.length; i++) {
    if (indices[i] !== indices[write - 1]) {
      indices[write++] = indices[i];
    }
  }
  indices.length = write;
  return indices;
}

function computeSlopeField(heights: Float32Array, size: number): Float32Array {
  const N = size * size;
  const slope = new Float32Array(N);
  for (let tz = 0; tz < size; tz++) {
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      const idx = row + tx;
      const h = heights[idx];
      let maxDh = 0;
      if (tx + 1 < size) {
        const d = Math.abs(heights[idx + 1] - h);
        if (d > maxDh) maxDh = d;
      }
      if (tx - 1 >= 0) {
        const d = Math.abs(heights[idx - 1] - h);
        if (d > maxDh) maxDh = d;
      }
      if (tz + 1 < size) {
        const d = Math.abs(heights[idx + size] - h);
        if (d > maxDh) maxDh = d;
      }
      if (tz - 1 >= 0) {
        const d = Math.abs(heights[idx - size] - h);
        if (d > maxDh) maxDh = d;
      }
      // Quantize to exact 1/64 binary increments for strict float32 determinism
      slope[idx] = Math.round(maxDh * 64) / 64;
    }
  }
  return slope;
}

function computeBfsDistanceField(size: number, rawSeeds: number[]): Uint16Array {
  const N = size * size;
  const dist = new Uint16Array(N);
  dist.fill(FIELD_DIST_UNREACHABLE);
  if (rawSeeds.length === 0) return dist;

  const seeds = sortUniqueTileIndices(rawSeeds);
  const queue = new Int32Array(N);
  let head = 0;
  let tail = 0;

  for (let i = 0; i < seeds.length; i++) {
    const idx = seeds[i];
    if (idx >= 0 && idx < N && dist[idx] === FIELD_DIST_UNREACHABLE) {
      dist[idx] = 0;
      queue[tail++] = idx;
    }
  }

  while (head < tail) {
    const cur = queue[head++];
    const nextD = dist[cur] + 1;
    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_4[d][0];
      const nz = cz + CARDINAL_4[d][1];
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (dist[nIdx] !== FIELD_DIST_UNREACHABLE) continue;
      dist[nIdx] = nextD;
      queue[tail++] = nIdx;
    }
  }

  return dist;
}

function rasterizeSegmentTiles(ax: number, az: number, bx: number, bz: number, size: number, out: number[]): void {
  let x0 = clampInt(Math.round(ax), 0, size - 1);
  let z0 = clampInt(Math.round(az), 0, size - 1);
  const x1 = clampInt(Math.round(bx), 0, size - 1);
  const z1 = clampInt(Math.round(bz), 0, size - 1);
  const dx = Math.abs(x1 - x0);
  const sx = x0 < x1 ? 1 : -1;
  const dz = -Math.abs(z1 - z0);
  const sz = z0 < z1 ? 1 : -1;
  let err = dx + dz;

  while (true) {
    out.push(z0 * size + x0);
    if (x0 === x1 && z0 === z1) break;
    const e2 = 2 * err;
    if (e2 >= dz) {
      err += dz;
      x0 += sx;
    }
    if (e2 <= dx) {
      err += dx;
      z0 += sz;
    }
  }
}

function isWalkableTerrainTile(biomes: Uint8Array, walkGrid: Uint8Array, idx: number): boolean {
  if (walkGrid[idx] !== 1) return false;
  const b = biomes[idx];
  return b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP;
}

function canStepTerrain(biomes: Uint8Array, heights: Float32Array, aIdx: number, bIdx: number): boolean {
  if (biomes[aIdx] === BIOME.RAMP || biomes[bIdx] === BIOME.RAMP) return true;
  return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
}

function findNearestWalkableTile(
  tx: number,
  tz: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  maxRadius = 6
): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const centerIdx = cz * size + cx;
  if (isWalkableTerrainTile(biomes, walkGrid, centerIdx)) return centerIdx;

  let bestIdx = -1;
  let bestR2 = Infinity;
  for (let dz = -maxRadius; dz <= maxRadius; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      const r2 = dx * dx + dz * dz;
      if (r2 > maxRadius * maxRadius) continue;
      const idx = nz * size + nx;
      if (!isWalkableTerrainTile(biomes, walkGrid, idx)) continue;
      if (r2 < bestR2 || (r2 === bestR2 && idx < bestIdx)) {
        bestR2 = r2;
        bestIdx = idx;
      }
    }
  }
  return bestIdx;
}

interface SpawnPathResult {
  startIdx: number;
  distances: Uint16Array;
  parent: Int32Array;
}

function computeSpawnWalkableField(
  startTx: number,
  startTz: number,
  size: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array
): SpawnPathResult {
  const N = size * size;
  const distances = new Uint16Array(N);
  distances.fill(FIELD_DIST_UNREACHABLE);
  const parent = new Int32Array(N);
  parent.fill(-1);

  const startIdx = findNearestWalkableTile(startTx, startTz, size, biomes, walkGrid, 8);
  if (startIdx < 0) {
    return { startIdx: -1, distances, parent };
  }

  const INF = 0x3fffffff;
  const rawCost = new Int32Array(N);
  rawCost.fill(INF);
  rawCost[startIdx] = 0;

  // 8-slot circular Dial bucket queue (max edge cost = 7 < 8)
  const buckets: number[][] = [[], [], [], [], [], [], [], []];
  buckets[0].push(startIdx);
  let active = 1;
  let curCost = 0;
  let curBucketHead = 0;

  while (active > 0) {
    let slot = curCost & 7;
    while (curBucketHead >= buckets[slot].length) {
      buckets[slot].length = 0;
      curBucketHead = 0;
      curCost++;
      slot = curCost & 7;
    }

    const cur = buckets[slot][curBucketHead++];
    active--;
    if (rawCost[cur] !== curCost) continue;

    const cx = cur % size;
    const cz = (cur - cx) / size;

    for (let d = 0; d < OCTO_WEIGHTED.length; d++) {
      const [ox, oz, w] = OCTO_WEIGHTED[d];
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (!isWalkableTerrainTile(biomes, walkGrid, nIdx)) continue;
      if (!canStepTerrain(biomes, heights, cur, nIdx)) continue;

      if (d >= 4) {
        const axIdx = cz * size + nx;
        const azIdx = nz * size + cx;
        if (
          !isWalkableTerrainTile(biomes, walkGrid, axIdx) ||
          !canStepTerrain(biomes, heights, cur, axIdx) ||
          !isWalkableTerrainTile(biomes, walkGrid, azIdx) ||
          !canStepTerrain(biomes, heights, cur, azIdx)
        ) {
          continue;
        }
      }

      const nextCost = curCost + w;
      if (nextCost < rawCost[nIdx]) {
        rawCost[nIdx] = nextCost;
        parent[nIdx] = cur;
        buckets[nextCost & 7].push(nIdx);
        active++;
      }
    }
  }

  for (let i = 0; i < N; i++) {
    const c = rawCost[i];
    if (c < INF) {
      const tiles = Math.floor((c + 2) / 5);
      distances[i] = tiles < FIELD_DIST_UNREACHABLE ? tiles : FIELD_DIST_UNREACHABLE - 1;
    }
  }

  return { startIdx, distances, parent };
}

function markShortestPath(parent: Int32Array, startIdx: number, goalIdx: number, coreMask: Uint8Array): void {
  if (startIdx < 0 || goalIdx < 0) return;
  if (goalIdx !== startIdx && parent[goalIdx] < 0) return;

  let cur = goalIdx;
  let guard = parent.length;
  while (cur >= 0 && guard-- > 0) {
    coreMask[cur] = 1;
    if (cur === startIdx) break;
    cur = parent[cur];
  }
}

function pickClosestWalkableTarget(
  tx: number,
  tz: number,
  radius: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  distances: Uint16Array
): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const centerIdx = cz * size + cx;
  if (isWalkableTerrainTile(biomes, walkGrid, centerIdx) && distances[centerIdx] < FIELD_DIST_UNREACHABLE) {
    return centerIdx;
  }

  let bestIdx = -1;
  let bestDist = FIELD_DIST_UNREACHABLE;
  const r2Max = radius * radius;
  for (let dz = -radius; dz <= radius; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -radius; dx <= radius; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      if (dx * dx + dz * dz > r2Max) continue;
      const idx = nz * size + nx;
      if (!isWalkableTerrainTile(biomes, walkGrid, idx)) continue;
      const d = distances[idx];
      if (d < bestDist || (d === bestDist && d < FIELD_DIST_UNREACHABLE && (bestIdx < 0 || idx < bestIdx))) {
        bestDist = d;
        bestIdx = idx;
      }
    }
  }
  return bestIdx;
}

function extractCrystalClusterAnchors(
  crystals: ReadonlyArray<{ tx: number; tz: number }>,
  size: number
): Array<{ tx: number; tz: number; tileIdx: number }> {
  if (crystals.length === 0) return [];
  const sorted = crystals
    .map((c) => {
      const tx = clampInt(Math.round(c.tx), 0, size - 1);
      const tz = clampInt(Math.round(c.tz), 0, size - 1);
      return { tx, tz, tileIdx: tz * size + tx };
    })
    .sort((a, b) => a.tileIdx - b.tileIdx);

  const anchors: Array<{ tx: number; tz: number; tileIdx: number }> = [];
  for (let i = 0; i < sorted.length; i++) {
    const c = sorted[i];
    let covered = false;
    for (let j = 0; j < anchors.length; j++) {
      const dx = c.tx - anchors[j].tx;
      const dz = c.tz - anchors[j].tz;
      if (dx * dx + dz * dz <= 36) {
        covered = true;
        break;
      }
    }
    if (!covered) {
      anchors.push(c);
    }
  }
  return anchors;
}

/**
 * Compute all shared terrain fields and movement lanes once per generated map.
 */
export function computeSpawnWalkableDistanceFields(
  spawns: ReadonlyArray<{ tx: number; tz: number }>,
  size: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array
): Uint16Array[] {
  const out: Uint16Array[] = [];
  for (let i = 0; i < spawns.length; i++) {
    out.push(computeSpawnWalkableField(spawns[i].tx, spawns[i].tz, size, biomes, heights, walkGrid).distances);
  }
  return out;
}

export function computeMapFields(mapData: MapDataFields): MapFields {
  const size = mapData.size;
  const N = size * size;
  const { biomes, heights, walkGrid } = mapData;

  const slope = computeSlopeField(heights, size);

  const waterSeeds: number[] = [];
  const cliffSeeds: number[] = [];
  const roadSeeds: number[] = [];
  for (let i = 0; i < N; i++) {
    const b = biomes[i];
    if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.FORD) waterSeeds.push(i);
    if (b === BIOME.CLIFF) cliffSeeds.push(i);
    if (b === BIOME.ASPHALT) roadSeeds.push(i);
  }

  const wgLinks = mapData.worldGraph?.links || [];
  for (let li = 0; li < wgLinks.length; li++) {
    const link = wgLinks[li];
    if (!ROAD_LINK_CLASSES.has(link.cls) || link.path.length === 0) continue;
    for (let pi = 0; pi < link.path.length; pi++) {
      const [ax, az] = link.path[pi];
      if (pi + 1 < link.path.length) {
        const [bx, bz] = link.path[pi + 1];
        rasterizeSegmentTiles(ax, az, bx, bz, size, roadSeeds);
      } else {
        roadSeeds.push(clampInt(Math.round(az), 0, size - 1) * size + clampInt(Math.round(ax), 0, size - 1));
      }
    }
  }

  const districtSeeds: number[] = [];
  const districts = mapData.urbanDistricts || [];
  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const r = Math.max(0, Math.round(d.radius));
    const r2 = r * r;
    const x0 = clampInt(Math.floor(d.cx - r), 0, size - 1);
    const x1 = clampInt(Math.ceil(d.cx + r), 0, size - 1);
    const z0 = clampInt(Math.floor(d.cz - r), 0, size - 1);
    const z1 = clampInt(Math.ceil(d.cz + r), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        if ((tx - d.cx) * (tx - d.cx) + (tz - d.cz) * (tz - d.cz) <= r2) {
          districtSeeds.push(tz * size + tx);
        }
      }
    }
  }

  const distToWater = computeBfsDistanceField(size, waterSeeds);
  const distToCliff = computeBfsDistanceField(size, cliffSeeds);
  const distToRoad = computeBfsDistanceField(size, roadSeeds);
  const distToDistrict = computeBfsDistanceField(size, districtSeeds);

  const spawns = mapData.spawns || [];
  const spawnResults: SpawnPathResult[] = new Array(spawns.length);
  const spawnPathDistances: Uint16Array[] = new Array(spawns.length);
  for (let si = 0; si < spawns.length; si++) {
    const res = computeSpawnWalkableField(spawns[si].tx, spawns[si].tz, size, biomes, heights, walkGrid);
    spawnResults[si] = res;
    spawnPathDistances[si] = res.distances;
  }

  const laneCore = new Uint8Array(N);

  // 1. Shortest paths between every spawn pair
  for (let i = 0; i < spawns.length; i++) {
    const src = spawnResults[i];
    for (let j = i + 1; j < spawns.length; j++) {
      const dst = spawnResults[j];
      markShortestPath(src.parent, src.startIdx, dst.startIdx, laneCore);
    }
  }

  // 2. Shortest paths from spawns to salvage nodes, seep nodes, and crystal fields
  const salvageNodes = [...(mapData.salvageNodes || [])]
    .map((n) => ({
      tx: clampInt(Math.round(n.tx), 0, size - 1),
      tz: clampInt(Math.round(n.tz), 0, size - 1),
    }))
    .sort((a, b) => a.tz * size + a.tx - (b.tz * size + b.tx));

  const seepNodes = [...(mapData.seepNodes || [])]
    .map((n) => ({
      tx: clampInt(Math.round(n.tx), 0, size - 1),
      tz: clampInt(Math.round(n.tz), 0, size - 1),
    }))
    .sort((a, b) => a.tz * size + a.tx - (b.tz * size + b.tx));

  const crystalAnchors = extractCrystalClusterAnchors(mapData.initialCrystals || [], size);

  const objectiveAnchors: Array<{ tx: number; tz: number; spawnLimit: number }> = [];
  for (const lm of mapData.techLandmarks || []) {
    if (Number.isFinite(lm.tx) && Number.isFinite(lm.tz)) {
      const mirrored = lm.type === 'substation' || lm.type === 'watch_post';
      objectiveAnchors.push({
        tx: clampInt(Math.round(lm.tx), 0, size - 1),
        tz: clampInt(Math.round(lm.tz), 0, size - 1),
        spawnLimit: mirrored ? 1 : 2,
      });
    }
  }
  for (const g of mapData.garrisons || []) {
    if (g.type === 'fortified_ruin' && Number.isFinite(g.tx) && Number.isFinite(g.tz)) {
      objectiveAnchors.push({
        tx: clampInt(Math.round(g.tx), 0, size - 1),
        tz: clampInt(Math.round(g.tz), 0, size - 1),
        spawnLimit: 2,
      });
    }
  }
  objectiveAnchors.sort((a, b) => a.tz * size + a.tx - (b.tz * size + b.tx));

  for (let si = 0; si < spawnResults.length; si++) {
    const res = spawnResults[si];
    if (res.startIdx < 0) continue;

    for (let k = 0; k < salvageNodes.length; k++) {
      const goalIdx = pickClosestWalkableTarget(
        salvageNodes[k].tx,
        salvageNodes[k].tz,
        4,
        size,
        biomes,
        walkGrid,
        res.distances
      );
      markShortestPath(res.parent, res.startIdx, goalIdx, laneCore);
    }

    for (let k = 0; k < seepNodes.length; k++) {
      const goalIdx = pickClosestWalkableTarget(
        seepNodes[k].tx,
        seepNodes[k].tz,
        5,
        size,
        biomes,
        walkGrid,
        res.distances
      );
      markShortestPath(res.parent, res.startIdx, goalIdx, laneCore);
    }

    for (let k = 0; k < crystalAnchors.length; k++) {
      const goalIdx = pickClosestWalkableTarget(
        crystalAnchors[k].tx,
        crystalAnchors[k].tz,
        4,
        size,
        biomes,
        walkGrid,
        res.distances
      );
      markShortestPath(res.parent, res.startIdx, goalIdx, laneCore);
    }
  }

  for (let k = 0; k < objectiveAnchors.length; k++) {
    const anchor = objectiveAnchors[k];
    const rankedSpawns: Array<{ si: number; goalIdx: number; dist: number }> = [];
    for (let si = 0; si < spawnResults.length; si++) {
      const res = spawnResults[si];
      if (res.startIdx < 0) continue;
      const goalIdx = pickClosestWalkableTarget(anchor.tx, anchor.tz, 4, size, biomes, walkGrid, res.distances);
      if (goalIdx >= 0 && res.distances[goalIdx] < FIELD_DIST_UNREACHABLE) {
        rankedSpawns.push({ si, goalIdx, dist: res.distances[goalIdx] });
      }
    }
    rankedSpawns.sort((a, b) => a.dist - b.dist || a.si - b.si);
    for (let r = 0; r < Math.min(anchor.spawnLimit, rankedSpawns.length); r++) {
      const item = rankedSpawns[r];
      const res = spawnResults[item.si];
      markShortestPath(res.parent, res.startIdx, item.goalIdx, laneCore);
    }
  }

  // Widen lane corridors by radius 2 so lanes stay clear of blocking decoration
  const lanes = new Uint8Array(N);
  for (let tz = 0; tz < size; tz++) {
    for (let tx = 0; tx < size; tx++) {
      if (!laneCore[tz * size + tx]) continue;
      const z0 = Math.max(0, tz - LANE_WIDEN_RADIUS);
      const z1 = Math.min(size - 1, tz + LANE_WIDEN_RADIUS);
      const x0 = Math.max(0, tx - LANE_WIDEN_RADIUS);
      const x1 = Math.min(size - 1, tx + LANE_WIDEN_RADIUS);
      for (let nz = z0; nz <= z1; nz++) {
        const dz = nz - tz;
        const row = nz * size;
        for (let nx = x0; nx <= x1; nx++) {
          const dx = nx - tx;
          if (dx * dx + dz * dz <= LANE_WIDEN_RADIUS_SQ) {
            lanes[row + nx] = 1;
          }
        }
      }
    }
  }

  return {
    size,
    slope,
    distToWater,
    distToCliff,
    distToRoad,
    distToDistrict,
    spawnPathDistances,
    lanes,
    ...(mapData.mapTheme?.zoneMix ? { zoneMix: { ...mapData.mapTheme.zoneMix } } : {}),
  };
}
