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
    // Cardinal neighbours in a fixed order: +x, -x, +z, -z.
    if (cx + 1 < size && dist[cur + 1] === FIELD_DIST_UNREACHABLE) {
      dist[cur + 1] = nextD;
      queue[tail++] = cur + 1;
    }
    if (cx > 0 && dist[cur - 1] === FIELD_DIST_UNREACHABLE) {
      dist[cur - 1] = nextD;
      queue[tail++] = cur - 1;
    }
    if (cur + size < N && dist[cur + size] === FIELD_DIST_UNREACHABLE) {
      dist[cur + size] = nextD;
      queue[tail++] = cur + size;
    }
    if (cur >= size && dist[cur - size] === FIELD_DIST_UNREACHABLE) {
      dist[cur - size] = nextD;
      queue[tail++] = cur - size;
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

const _octileDeltasCache = new Map<number, Int32Array>();

/** Octile neighbour offsets in `OCTO_WEIGHTED` order, as tile-index deltas for a `size`-wide grid. */
function octileIndexDeltas(size: number): Int32Array {
  let cached = _octileDeltasCache.get(size);
  if (!cached) {
    cached = new Int32Array(OCTO_WEIGHTED.length);
    for (let d = 0; d < OCTO_WEIGHTED.length; d++) cached[d] = OCTO_WEIGHTED[d][1] * size + OCTO_WEIGHTED[d][0];
    _octileDeltasCache.set(size, cached);
  }
  return cached;
}

/**
 * Per-tile bit mask of the octile moves a unit may take on bare terrain: bit `d` is set when the step to
 * neighbour `OCTO_WEIGHTED[d]` stays on the grid, lands on walkable terrain within the climb limit, and
 * (for a diagonal) both tiles it cuts past are walkable and climbable from the start tile. Built once per
 * map and shared by every spawn search, so the searches read one byte per tile instead of re-testing.
 */
export function buildTerrainStepMask(
  size: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array
): Uint8Array {
  const N = size * size;
  const walk = new Uint8Array(N);
  const ramp = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const b = biomes[i];
    walk[i] = walkGrid[i] === 1 && b !== BIOME.CLIFF && b !== BIOME.WATER && b !== BIOME.SEEP ? 1 : 0;
    ramp[i] = b === BIOME.RAMP ? 1 : 0;
  }
  const deltas = octileIndexDeltas(size);
  const mask = new Uint8Array(N);
  // `canStepTerrain`, inlined: either tile a ramp, or a height step of at most 1.45.
  const stepOk = (a: number, n: number): boolean =>
    walk[n] === 1 && (ramp[a] === 1 || ramp[n] === 1 || Math.abs(heights[a] - heights[n]) <= 1.45);
  for (let tz = 0; tz < size; tz++) {
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      const cur = row + tx;
      // Axis neighbours in OCTO_WEIGHTED order: +x = bit 0, -x = 1, +z = 2, -z = 3.
      const px = tx + 1 < size && stepOk(cur, cur + 1);
      const mx = tx > 0 && stepOk(cur, cur - 1);
      const pz = tz + 1 < size && stepOk(cur, cur + size);
      const mz = tz > 0 && stepOk(cur, cur - size);
      let bits = (px ? 1 : 0) | (mx ? 2 : 0) | (pz ? 4 : 0) | (mz ? 8 : 0);
      // Diagonals (bits 4-7: (+1,+1), (-1,+1), (+1,-1), (-1,-1)) need both tiles they cut past.
      if (px && pz && stepOk(cur, cur + deltas[4])) bits |= 16;
      if (mx && pz && stepOk(cur, cur + deltas[5])) bits |= 32;
      if (px && mz && stepOk(cur, cur + deltas[6])) bits |= 64;
      if (mx && mz && stepOk(cur, cur + deltas[7])) bits |= 128;
      mask[cur] = bits;
    }
  }
  return mask;
}

const _dialHeads = new Int32Array(8);
const _dialTails = new Int32Array(8);
let _dialBuckets: Int32Array[] | null = null;
const _spawnResultsByFields = new WeakMap<MapFields, readonly SpawnPathResult[]>();

/**
 * Octile Dijkstra (integer 5 / 7 weights, Dial buckets) from `startIdx` over `stepMask`. Returns raw
 * costs (`RAW_COST_INF` where unreached) and the parent tree. Ties settle in push order, which depends
 * only on the grid, so the tree is deterministic.
 */
export const RAW_COST_INF = 0x3fffffff;
export function octileCostField(
  size: number,
  stepMask: Uint8Array,
  startIdx: number,
  rawCost: Int32Array,
  parent: Int32Array | null
): void {
  rawCost.fill(RAW_COST_INF);
  if (parent) parent.fill(-1);
  if (startIdx < 0) return;
  const deltas = octileIndexDeltas(size);
  // 8 circular buckets (largest edge 7 < 8), each a growable typed array emptied when its cost is done.
  if (!_dialBuckets) {
    _dialBuckets = [];
    for (let b = 0; b < 8; b++) _dialBuckets.push(new Int32Array(1024));
  }
  const buckets = _dialBuckets;
  const heads = _dialHeads;
  const tails = _dialTails;
  heads.fill(0);
  tails.fill(0);
  rawCost[startIdx] = 0;
  buckets[0][tails[0]++] = startIdx;
  let active = 1;
  let curCost = 0;
  while (active > 0) {
    let slot = curCost & 7;
    while (heads[slot] >= tails[slot]) {
      heads[slot] = 0;
      tails[slot] = 0;
      curCost++;
      slot = curCost & 7;
    }
    const cur = buckets[slot][heads[slot]++];
    active--;
    if (rawCost[cur] !== curCost) continue;
    const bits = stepMask[cur];
    if (bits === 0) continue;
    for (let d = 0; d < 8; d++) {
      if ((bits & (1 << d)) === 0) continue;
      const nIdx = cur + deltas[d];
      const nextCost = curCost + (d < 4 ? 5 : 7);
      if (nextCost < rawCost[nIdx]) {
        rawCost[nIdx] = nextCost;
        if (parent) parent[nIdx] = cur;
        const ns = nextCost & 7;
        let q = buckets[ns];
        if (tails[ns] >= q.length) {
          const grown = new Int32Array(q.length * 2);
          grown.set(q);
          buckets[ns] = q = grown;
        }
        q[tails[ns]++] = nIdx;
        active++;
      }
    }
  }
}

function computeSpawnWalkableField(
  startTx: number,
  startTz: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  stepMask: Uint8Array,
  rawCost: Int32Array
): SpawnPathResult {
  const N = size * size;
  const distances = new Uint16Array(N);
  distances.fill(FIELD_DIST_UNREACHABLE);
  const parent = new Int32Array(N);
  const startIdx = findNearestWalkableTile(startTx, startTz, size, biomes, walkGrid, 8);
  octileCostField(size, stepMask, startIdx, rawCost, parent);
  if (startIdx < 0) return { startIdx: -1, distances, parent };
  for (let i = 0; i < N; i++) {
    const c = rawCost[i];
    if (c < RAW_COST_INF) {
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

/** Seed every tile under a road-class link of the world graph. */
function pushRoadLinkSeeds(mapData: MapDataFields, out: number[]): void {
  const size = mapData.size;
  const wgLinks = mapData.worldGraph?.links || [];
  for (let li = 0; li < wgLinks.length; li++) {
    const link = wgLinks[li];
    if (!ROAD_LINK_CLASSES.has(link.cls) || link.path.length === 0) continue;
    for (let pi = 0; pi < link.path.length; pi++) {
      const [ax, az] = link.path[pi];
      if (pi + 1 < link.path.length) {
        const [bx, bz] = link.path[pi + 1];
        rasterizeSegmentTiles(ax, az, bx, bz, size, out);
      } else {
        out.push(clampInt(Math.round(az), 0, size - 1) * size + clampInt(Math.round(ax), 0, size - 1));
      }
    }
  }
}

/**
 * Recompute `fields.distToRoad` after later stages paint asphalt or add road links (scene spurs).
 * The other fields are left as they were.
 */
export function refreshRoadDistanceField(mapData: MapDataFields, fields: MapFields): void {
  const N = mapData.size * mapData.size;
  const seeds: number[] = [];
  for (let i = 0; i < N; i++) if (mapData.biomes[i] === BIOME.ASPHALT) seeds.push(i);
  pushRoadLinkSeeds(mapData, seeds);
  fields.distToRoad = computeBfsDistanceField(mapData.size, seeds);
}

/**
 * One octile walk-cost field per spawn (5 per straight step, 7 per diagonal; `RAW_COST_INF` where a
 * spawn cannot walk), on the same steps as `computeSpawnWalkableField`. The anchor picks read these, so
 * they measure a path the way the audit does.
 */
export function computeSpawnWalkCostFields(
  spawns: ReadonlyArray<{ tx: number; tz: number }>,
  size: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array
): Int32Array[] {
  const out: Int32Array[] = [];
  const stepMask = buildTerrainStepMask(size, biomes, heights, walkGrid);
  for (let i = 0; i < spawns.length; i++) {
    const rawCost = new Int32Array(size * size);
    const parent = new Int32Array(size * size);
    const startIdx = findNearestWalkableTile(spawns[i].tx, spawns[i].tz, size, biomes, walkGrid, 8);
    octileCostField(size, stepMask, startIdx, rawCost, parent);
    if (startIdx < 0) rawCost.fill(RAW_COST_INF);
    out.push(rawCost);
  }
  return out;
}

/** Whole-tile walk distances from a cost field, as `computeSpawnWalkableField` gives them. */
export function costFieldToTiles(rawCost: Int32Array): Uint16Array {
  const distances = new Uint16Array(rawCost.length);
  distances.fill(FIELD_DIST_UNREACHABLE);
  for (let i = 0; i < rawCost.length; i++) {
    const c = rawCost[i];
    if (c < RAW_COST_INF) {
      const tiles = Math.floor((c + 2) / 5);
      distances[i] = tiles < FIELD_DIST_UNREACHABLE ? tiles : FIELD_DIST_UNREACHABLE - 1;
    }
  }
  return distances;
}

/** One walk-distance field per spawn (computeSpawnWalkableField), for audits and anchor picks. */
export function computeSpawnWalkableDistanceFields(
  spawns: ReadonlyArray<{ tx: number; tz: number }>,
  size: number,
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array
): Uint16Array[] {
  return computeSpawnWalkCostFields(spawns, size, biomes, heights, walkGrid).map(costFieldToTiles);
}

/**
 * Compute all shared terrain fields and movement lanes once per generated map.
 */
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
  pushRoadLinkSeeds(mapData, roadSeeds);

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
  const stepMask = buildTerrainStepMask(size, biomes, heights, walkGrid);
  const rawCost = new Int32Array(N);
  for (let si = 0; si < spawns.length; si++) {
    const res = computeSpawnWalkableField(spawns[si].tx, spawns[si].tz, size, biomes, walkGrid, stepMask, rawCost);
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

  const anchorLanes = markKeptWalkPaths(mapData, spawnResults, salvageNodes);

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

  const fieldsOut: MapFields = {
    size,
    slope,
    distToWater,
    distToCliff,
    distToRoad,
    distToDistrict,
    spawnPathDistances,
    lanes,
    ...(mapData.mapTheme?.zoneMix ? { zoneMix: { ...mapData.mapTheme.zoneMix } } : {}),
    anchorLanes,
  };
  _spawnResultsByFields.set(fieldsOut, spawnResults);
  return fieldsOut;
}

/**
 * Kept-clear walk paths (#64, #19) on the map's walk grid with `blocked` tiles taken out: the walk grid
 * the prop stage sees once the network and scene props stand, so the path kept clear is the route
 * units take around them. See `markKeptWalkPaths`.
 */
export function computeKeptWalkPaths(mapData: MapDataFields, blocked: Uint8Array): Uint8Array {
  const size = mapData.size;
  const N = size * size;
  const salvageNodes = (mapData.salvageNodes || [])
    .map((n) => ({ tx: clampInt(Math.round(n.tx), 0, size - 1), tz: clampInt(Math.round(n.tz), 0, size - 1) }))
    .sort((a, b) => a.tz * size + a.tx - (b.tz * size + b.tx));

  const mapExt = mapData as MapDataFields & { fields?: MapFields; _fieldsWalkDirty?: boolean };
  const cachedResults =
    !mapExt._fieldsWalkDirty && mapExt.fields ? _spawnResultsByFields.get(mapExt.fields) : undefined;
  if (cachedResults && cachedResults.length === (mapData.spawns || []).length) {
    let anyBlocked = false;
    for (let i = 0; i < N; i++) {
      if (blocked[i] && mapData.walkGrid[i]) {
        anyBlocked = true;
        break;
      }
    }
    if (!anyBlocked) {
      return markKeptWalkPaths(mapData, cachedResults, salvageNodes);
    }
  }

  const walk = new Uint8Array(mapData.walkGrid);
  for (let i = 0; i < N; i++) if (blocked[i]) walk[i] = 0;
  const stepMask = buildTerrainStepMask(size, mapData.biomes, mapData.heights, walk);
  const rawCost = new Int32Array(N);
  const spawnResults = (mapData.spawns || []).map((sp) =>
    computeSpawnWalkableField(sp.tx, sp.tz, size, mapData.biomes, walk, stepMask, rawCost)
  );
  return markKeptWalkPaths({ ...mapData, walkGrid: walk }, spawnResults, salvageNodes);
}

/**
 * From each new rule anchor and each salvage relay, follow the walk path to its nearest spawns (one for
 * a mirrored landmark, two otherwise) and mark the whole path, roads and lane cores included, at radius
 * 1. District buildings stay off these paths and move to the nearest free tile beside them
 * (`urbanProps`), so the contested walks stay even without the radius-2 `lanes` mask, which no longer
 * turns district buildings away.
 */
function markKeptWalkPaths(
  mapData: MapDataFields,
  spawnResults: ReadonlyArray<SpawnPathResult>,
  salvageNodes: ReadonlyArray<{ tx: number; tz: number }>
): Uint8Array {
  const size = mapData.size;
  const N = size * size;
  const { biomes, walkGrid } = mapData;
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

  const anchorLaneCore = new Uint8Array(N);
  const laneAnchors = [...objectiveAnchors, ...salvageNodes.map((n) => ({ ...n, spawnLimit: 2 }))];
  for (let k = 0; k < laneAnchors.length; k++) {
    const anchor = laneAnchors[k];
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
      markWalkPath(spawnResults[item.si], item.goalIdx, anchorLaneCore);
    }
  }
  return widenMask(anchorLaneCore, size, 1);
}

/** Walk the path from `goalIdx` back to the spawn in `res` and put every tile of it into `out`. */
function markWalkPath(res: SpawnPathResult, goalIdx: number, out: Uint8Array): void {
  if (res.startIdx < 0 || goalIdx < 0) return;
  if (goalIdx !== res.startIdx && res.parent[goalIdx] < 0) return;
  let cur = goalIdx;
  let guard = res.parent.length;
  while (cur >= 0 && guard-- > 0) {
    out[cur] = 1;
    if (cur === res.startIdx) return;
    cur = res.parent[cur];
  }
}

/** `core` widened by a disc of `radius` tiles. */
function widenMask(core: Uint8Array, size: number, radius: number): Uint8Array {
  const out = new Uint8Array(core.length);
  const r2 = radius * radius;
  for (let tz = 0; tz < size; tz++) {
    for (let tx = 0; tx < size; tx++) {
      if (!core[tz * size + tx]) continue;
      for (let nz = Math.max(0, tz - radius); nz <= Math.min(size - 1, tz + radius); nz++) {
        for (let nx = Math.max(0, tx - radius); nx <= Math.min(size - 1, tx + radius); nx++) {
          if ((nx - tx) * (nx - tx) + (nz - tz) * (nz - tz) <= r2) out[nz * size + nx] = 1;
        }
      }
    }
  }
  return out;
}
