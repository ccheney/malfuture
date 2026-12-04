/**
 * District-first inter-city highway routing, terrain-cost A* pathing,
 * automatic water-crossing bridge detection, cliff-bore tunnel portals,
 * district-scoped street grids, and dead-end road stub cleanup.
 */

import { MAP_SIZE, TILE_SIZE, clamp, SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  isInsideSpawnBuildZone,
  type MapBridge,
  type MapEdgePortal,
  type MapTunnel,
  type SalvageNode,
  type SeepNode,
  type SpawnPoint,
  type TilePoint,
  type UrbanDistrict,
} from './constants.js';
import {
  chooseCrossingKind,
  inspectPolylineAndStampCrossings,
  precomputeCrossingCandidates,
  segmentTouchesObstacle,
  type CrossingCandidate,
} from './crossings.js';
import {
  addLink,
  addPlace,
  countPavedConnectedBases,
  createWorldGraph,
  distanceToPath,
  findPlaceNear,
  isWithinPlaceReach,
  polylineCumulative,
  projectOntoPolyline,
  registerBaseAndDistrictPlaces,
  attachRoadEnd as attachSharedRoadEnd,
  type Crossing,
  type LinkClass,
  type Place,
  type WorldGraph,
} from './worldGraph.js';
import { cleanAsphaltArtifacts } from './roadsAndUrban.js';
import { adoptPresetRoads } from './presetRoadAdoption.js';

export interface HighwayRouterInput {
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  moisture?: Float32Array;
  spawns: readonly SpawnPoint[];
  districts: readonly UrbanDistrict[];
  seepNodes: readonly SeepNode[];
  salvageNodes: readonly SalvageNode[];
  starterClusters?: readonly TilePoint[];
  roadHeight?: number | null;
  gridSize?: number;
  seed?: number;
  worldGraph?: WorldGraph;
  explicitBridges?: Array<[number, number, number, number, number?]>;
  presetRoads?: Array<Array<[number, number]>>;
  explicitVaults?: ReadonlyArray<readonly [number, number, ...Array<number | string>]>;
}

export interface HighwayRouterResult {
  autoBridges: Array<[number, number, number, number, number]>;
  tunnels: MapTunnel[];
  edgePortals: MapEdgePortal[];
  highwayPolylines: Array<Array<[number, number]>>;
  worldGraph: WorldGraph;
  /** Coarse cells expanded routing inter-settlement roads (the Phase 0 meaning of this counter). */
  routerNodeExpansions: number;
  /** Coarse cells expanded routing portal roads and bridgehead connectors (new in Phase 1). */
  networkNodeExpansions: number;
  /** Coarse cells expanded routing power and pipeline links (new in Phase 1). */
  utilityNodeExpansions: number;
}

interface HubNode {
  tx: number;
  tz: number;
  isSpawn: boolean;
}

interface PlannedGraphEdge {
  fromIdx: number;
  toIdx: number;
  cls: LinkClass;
}

const CARDINAL: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const OCTO_INT: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 100],
  [-1, 0, 100],
  [0, 1, 100],
  [0, -1, 100],
  [1, 1, 141],
  [1, -1, 141],
  [-1, 1, 141],
  [-1, -1, 141],
];

const DETOUR_RATIO_THRESHOLD = 1.55;

function shortestGraphDist(
  adj: ReadonlyArray<ReadonlyArray<{ to: number; w: number }>>,
  src: number,
  dst: number
): number {
  const n = adj.length;
  const dist = new Float64Array(n);
  dist.fill(Infinity);
  const visited = new Uint8Array(n);
  dist[src] = 0;

  for (let step = 0; step < n; step++) {
    let u = -1;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      if (!visited[i] && dist[i] < best) {
        best = dist[i];
        u = i;
      }
    }
    if (u < 0 || u === dst) break;
    visited[u] = 1;
    const list = adj[u];
    for (let k = 0; k < list.length; k++) {
      const e = list[k];
      const nd = dist[u] + e.w;
      if (nd < dist[e.to]) dist[e.to] = nd;
    }
  }
  return dist[dst];
}

function pointNearSegment2D(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number,
  maxPerpDist: number
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) return false;
  const t = ((px - ax) * dx + (pz - az) * dz) / lenSq;
  if (t <= 0.08 || t >= 0.92) return false;
  const projX = ax + dx * t;
  const projZ = az + dz * t;
  return Math.hypot(px - projX, pz - projZ) <= maxPerpDist;
}

function planDistrictRoadEdges(nodes: readonly HubNode[]): PlannedGraphEdge[] {
  if (nodes.length < 2) return [];

  const n = nodes.length;
  const distMat = new Float64Array(n * n);
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const d = Math.hypot(nodes[i].tx - nodes[j].tx, nodes[i].tz - nodes[j].tz);
      distMat[i * n + j] = d;
      distMat[j * n + i] = d;
    }
  }

  // 1. Prim's MST spanning tree (highway backbone)
  const inTree = new Uint8Array(n);
  inTree[0] = 1;
  const edges: PlannedGraphEdge[] = [];
  const edgeSet = new Set<string>();
  const adj: Array<Array<{ to: number; w: number }>> = Array.from({ length: n }, () => []);

  const addEdge = (a: number, b: number, cls: LinkClass): void => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push({ fromIdx: lo, toIdx: hi, cls });
    const w = distMat[lo * n + hi];
    adj[lo].push({ to: hi, w });
    adj[hi].push({ to: lo, w });
  };

  for (let step = 1; step < n; step++) {
    let bestU = -1;
    let bestV = -1;
    let bestD = Infinity;
    for (let u = 0; u < n; u++) {
      if (!inTree[u]) continue;
      for (let v = 0; v < n; v++) {
        if (inTree[v]) continue;
        const d = distMat[u * n + v];
        if (d < bestD) {
          bestD = d;
          bestU = u;
          bestV = v;
        }
      }
    }
    if (bestU >= 0 && bestV >= 0) {
      inTree[bestV] = 1;
      addEdge(bestU, bestV, 'highway');
    }
  }

  // 2. Detour-ratio loops: add proximity arterial chords whenever network distance exceeds 1.55x direct distance
  const candidates: Array<{ u: number; v: number; d: number }> = [];
  for (let u = 0; u < n; u++) {
    for (let v = u + 1; v < n; v++) {
      if (edgeSet.has(`${u}:${v}`)) continue;
      const d = distMat[u * n + v];
      if (d < 20 || d > 150) continue;
      candidates.push({ u, v, d });
    }
  }
  candidates.sort((a, b) => a.d - b.d || a.u - b.u || a.v - b.v);

  let loopCount = 0;
  for (let i = 0; i < candidates.length; i++) {
    const { u, v, d } = candidates[i];
    if (edgeSet.has(`${u}:${v}`)) continue;

    // Avoid chords that pass right through another hub center
    let passesThroughHub = false;
    for (let w = 0; w < n; w++) {
      if (w === u || w === v) continue;
      if (pointNearSegment2D(nodes[w].tx, nodes[w].tz, nodes[u].tx, nodes[u].tz, nodes[v].tx, nodes[v].tz, 11)) {
        passesThroughHub = true;
        break;
      }
    }
    if (passesThroughHub) continue;

    const netD = shortestGraphDist(adj, u, v);
    if (netD > d * DETOUR_RATIO_THRESHOLD) {
      addEdge(u, v, 'arterial');
      loopCount++;
    }
  }

  // 3. Guarantee at least one loop chord whenever 3+ settlements exist
  if (n >= 3 && loopCount === 0 && candidates.length > 0) {
    let bestCand: { u: number; v: number; ratio: number } | null = null;
    for (let i = 0; i < candidates.length; i++) {
      const { u, v, d } = candidates[i];
      if (edgeSet.has(`${u}:${v}`)) continue;
      const netD = shortestGraphDist(adj, u, v);
      const ratio = netD / Math.max(1, d);
      if (!bestCand || ratio > bestCand.ratio) {
        bestCand = { u, v, ratio };
      }
    }
    if (bestCand) {
      addEdge(bestCand.u, bestCand.v, 'arterial');
    }
  }

  return edges;
}

/**
 * Build an MST + Gabriel-style flanking chord graph connecting all urban districts and spawns
 * so every city links cleanly to at least two neighbors when possible.
 */
export function planDistrictRoadGraph(
  districts: readonly UrbanDistrict[],
  spawns: readonly SpawnPoint[]
): Array<[HubNode, HubNode]> {
  const nodes: HubNode[] = [];
  for (let i = 0; i < spawns.length; i++) {
    nodes.push({ tx: spawns[i].tx, tz: spawns[i].tz, isSpawn: true });
  }
  for (let i = 0; i < districts.length; i++) {
    nodes.push({ tx: districts[i].cx, tz: districts[i].cz, isSpawn: false });
  }
  return planDistrictRoadEdges(nodes).map((e) => [nodes[e.fromIdx], nodes[e.toIdx]]);
}

/**
 * Coarse-to-fine terrain-cost A* highway router.
 * Prefers flat ground and existing roads, crosses water/seep at narrow necks (recording autoBridges),
 * bores through narrow cliff ridges (recording MapTunnel entries), and routes around resource pockets.
 */
export function routeInterCityHighways(input: HighwayRouterInput): HighwayRouterResult {
  const {
    biomes,
    heights,
    walkGrid,
    buildGrid,
    moisture,
    spawns,
    districts,
    seepNodes,
    salvageNodes,
    starterClusters = [],
    roadHeight = null,
    gridSize = MAP_SIZE,
    seed = 1337,
    explicitBridges = [],
    presetRoads = [],
    explicitVaults = [],
  } = input;

  const routerRng = new SeededRNG(((seed >>> 0) ^ 0x2c9277b5) >>> 0);
  const autoBridges: Array<[number, number, number, number, number]> = [];
  const tunnels: MapTunnel[] = [];
  const highwayPolylines: Array<Array<[number, number]>> = [];
  const worldGraph = input.worldGraph || createWorldGraph();
  const { basePlaces, districtPlaces } = registerBaseAndDistrictPlaces(worldGraph, spawns, districts);
  const hubPlaces: Place[] = [...basePlaces, ...districtPlaces];
  const scenePlaces: Place[] = [];
  for (let i = 0; i < explicitVaults.length; i++) {
    const [vx, vz] = explicitVaults[i];
    const rvx = Math.round(vx);
    const rvz = Math.round(vz);
    if (!findPlaceNear(worldGraph, null, rvx, rvz, 6)) {
      scenePlaces.push(addPlace(worldGraph, 'scene', rvx, rvz, `Vault Site ${i + 1}`));
    }
  }
  const hubNodes: HubNode[] = hubPlaces.map((p) => ({
    tx: p.tx,
    tz: p.tz,
    isSpawn: p.kind === 'base',
  }));
  let routerNodeExpansions = 0;
  let networkNodeExpansions = 0;
  let utilityNodeExpansions = 0;
  // Which counter coarse-search expansions go to: set at the start of each routing step.
  let searchCategory: 'road' | 'network' | 'utility' = 'road';

  // Coarse 4x4 planning grid (48x48 for MAP_SIZE=192)
  const cellStep = 4;
  const cw = Math.ceil(gridSize / cellStep);
  const cN = cw * cw;

  // Precompute keepout mask on fine grid so highways skirt resource nodes cleanly
  const fineKeepout = new Uint8Array(gridSize * gridSize);
  const markKeepout = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(gridSize - 1, Math.ceil(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r));
    const z1 = Math.min(gridSize - 1, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) ** 2 + (z - cz) ** 2 <= r2) fineKeepout[z * gridSize + x] = 1;
      }
    }
  };
  for (let i = 0; i < seepNodes.length; i++) markKeepout(seepNodes[i].tx, seepNodes[i].tz, 6.2);
  for (let i = 0; i < starterClusters.length; i++) markKeepout(starterClusters[i].tx, starterClusters[i].tz, 6.5);
  for (let i = 0; i < salvageNodes.length; i++) markKeepout(salvageNodes[i].tx, salvageNodes[i].tz, 3.8);

  const gScore = new Int32Array(cN);
  const fScore = new Int32Array(cN);
  const cameFrom = new Int32Array(cN);
  const cameCrossing: Array<CrossingCandidate | null> = new Array(cN).fill(null);
  const state = new Uint8Array(cN); // 0=unvisited, 1=open, 2=closed

  type PathMode = 'highway' | 'arterial' | 'portal' | 'track' | 'power' | 'pipeline';

  const crossingCandidateCache = new Map<string, Map<number, CrossingCandidate[]>>();
  const getCrossingCandidates = (mode: PathMode, maxBridgeSpan: number): Map<number, CrossingCandidate[]> => {
    if (mode === 'power' || mode === 'pipeline') return new Map();
    const key = `${mode}:${maxBridgeSpan}`;
    let cached = crossingCandidateCache.get(key);
    if (!cached) {
      cached = precomputeCrossingCandidates({
        biomes,
        heights,
        walkGrid,
        fineKeepout,
        spawns,
        gridSize,
        cellStep,
        cw,
        mode,
        maxBridgeSpan,
      });
      crossingCandidateCache.set(key, cached);
    }
    return cached;
  };

  // Utility lines skirt district footprints (they end at the district edge, #45), pipelines avoid
  // crossing roads where they can (each crossing needs a pipe bridge), and a pipeline keeps off the
  // coarse cells a power line already takes, so the two never trace one corridor.
  const fineDistrict = new Uint8Array(gridSize * gridSize);
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const r2 = d.radius * d.radius;
    for (
      let z = Math.max(0, Math.floor(d.cz - d.radius));
      z <= Math.min(gridSize - 1, Math.ceil(d.cz + d.radius));
      z++
    ) {
      for (
        let x = Math.max(0, Math.floor(d.cx - d.radius));
        x <= Math.min(gridSize - 1, Math.ceil(d.cx + d.radius));
        x++
      ) {
        if ((x - d.cx) ** 2 + (z - d.cz) ** 2 <= r2) fineDistrict[z * gridSize + x] = 1;
      }
    }
  }
  const powerCells = new Uint8Array(cN);
  const UTILITY_DISTRICT_COST: Readonly<Partial<Record<PathMode, number>>> = { power: 260, pipeline: 420 };
  const PIPELINE_ON_POWER_COST = 140;
  const baseCellCost = (
    gx: number,
    gz: number,
    mode: PathMode
  ): { cost: number; isWater: boolean; isCliff: boolean } => {
    const tx = clamp(gx * cellStep + 2, 2, gridSize - 3);
    const tz = clamp(gz * cellStep + 2, 2, gridSize - 3);
    const idx = tz * gridSize + tx;
    const b = biomes[idx];
    if (fineKeepout[idx]) {
      return {
        cost: mode === 'track' ? 200 : mode === 'power' ? 240 : mode === 'pipeline' ? 260 : 3200,
        isWater: false,
        isCliff: false,
      };
    }
    if (b === BIOME.ASPHALT) {
      if (mode === 'power') return { cost: 190, isWater: false, isCliff: false };
      if (mode === 'pipeline') return { cost: 900, isWater: false, isCliff: false };
      // Loop arterials should actually create a bypass instead of tracing a 1.5x+ MST detour on existing asphalt
      return { cost: mode === 'arterial' ? 95 : 25, isWater: false, isCliff: false };
    }
    if (b === BIOME.WATER || b === BIOME.SEEP) {
      return {
        cost:
          mode === 'power' ? 260 : mode === 'pipeline' ? 480 : mode === 'track' ? 2600 : mode === 'portal' ? 1800 : 550,
        isWater: true,
        isCliff: false,
      };
    }
    if (b === BIOME.CLIFF) {
      return {
        cost:
          mode === 'power'
            ? 320
            : mode === 'pipeline'
              ? 2200
              : mode === 'track'
                ? 2600
                : mode === 'portal'
                  ? 1800
                  : 750,
        isWater: false,
        isCliff: true,
      };
    }
    if (b === BIOME.MARSH)
      return { cost: mode === 'power' ? 130 : mode === 'pipeline' ? 150 : 220, isWater: false, isCliff: false };
    if (b === BIOME.FORD)
      return { cost: mode === 'power' ? 140 : mode === 'pipeline' ? 220 : 150, isWater: false, isCliff: false };
    return { cost: 100, isWater: false, isCliff: false };
  };

  const sampleCellCost = (
    gx: number,
    gz: number,
    mode: PathMode
  ): { cost: number; isWater: boolean; isCliff: boolean } => {
    const info = baseCellCost(gx, gz, mode);
    if (mode !== 'power' && mode !== 'pipeline') return info;
    const tx = clamp(gx * cellStep + 2, 2, gridSize - 3);
    const tz = clamp(gz * cellStep + 2, 2, gridSize - 3);
    let extra = fineDistrict[tz * gridSize + tx] ? (UTILITY_DISTRICT_COST[mode] ?? 0) : 0;
    if (mode === 'pipeline' && powerCells[gz * cw + gx]) extra += PIPELINE_ON_POWER_COST;
    return extra > 0 ? { cost: info.cost + extra, isWater: info.isWater, isCliff: info.isCliff } : info;
  };

  const snapDryCoarseCell = (gx: number, gz: number, mode: PathMode): [number, number] => {
    const info0 = sampleCellCost(gx, gz, mode);
    if (!info0.isWater && !info0.isCliff) return [gx, gz];
    let bestX = gx;
    let bestZ = gz;
    let bestD2 = Infinity;
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const nx = clamp(gx + dx, 1, cw - 2);
        const nz = clamp(gz + dz, 1, cw - 2);
        const info = sampleCellCost(nx, nz, mode);
        if (info.isWater || info.isCliff) continue;
        const d2 = dx * dx + dz * dz;
        if (d2 < bestD2) {
          bestD2 = d2;
          bestX = nx;
          bestZ = nz;
        }
      }
    }
    return [bestX, bestZ];
  };

  const runCoarseSearch = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    mode: PathMode,
    maxBridgeSpan: number
  ): Array<[number, number]> | null => {
    const rawSx = clamp(Math.floor(ax / cellStep), 1, cw - 2);
    const rawSz = clamp(Math.floor(az / cellStep), 1, cw - 2);
    const rawEx = clamp(Math.floor(bx / cellStep), 1, cw - 2);
    const rawEz = clamp(Math.floor(bz / cellStep), 1, cw - 2);
    const isUtilityMode = mode === 'power' || mode === 'pipeline';
    const [sx, sz] = isUtilityMode ? [rawSx, rawSz] : snapDryCoarseCell(rawSx, rawSz, mode);
    const [ex, ez] = mode === 'track' || isUtilityMode ? [rawEx, rawEz] : snapDryCoarseCell(rawEx, rawEz, mode);

    const INF = 0x3fffffff;
    gScore.fill(INF);
    fScore.fill(INF);
    cameFrom.fill(-1);
    cameCrossing.fill(null);
    state.fill(0);

    const crossingMap = getCrossingCandidates(mode, maxBridgeSpan);

    const octileHeuristic = (gx: number, gz: number): number => {
      const dx = Math.abs(ex - gx);
      const dz = Math.abs(ez - gz);
      const hi = dx > dz ? dx : dz;
      const lo = dx > dz ? dz : dx;
      return hi * 100 + lo * 41;
    };

    const startIdx = sz * cw + sx;
    const goalIdx = ez * cw + ex;
    gScore[startIdx] = 0;
    fScore[startIdx] = octileHeuristic(sx, sz);
    state[startIdx] = 1;
    const heap: number[] = [startIdx];

    const lessThan = (a: number, b: number): boolean => fScore[a] < fScore[b] || (fScore[a] === fScore[b] && a < b);

    const pushHeap = (node: number): void => {
      heap.push(node);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!lessThan(heap[i], heap[p])) break;
        const tmp = heap[p];
        heap[p] = heap[i];
        heap[i] = tmp;
        i = p;
      }
    };

    const popHeap = (): number => {
      const top = heap[0];
      const last = heap.pop()!;
      if (heap.length > 0) {
        heap[0] = last;
        let i = 0;
        while (true) {
          let smallest = i;
          const l = i * 2 + 1;
          const r = i * 2 + 2;
          if (l < heap.length && lessThan(heap[l], heap[smallest])) smallest = l;
          if (r < heap.length && lessThan(heap[r], heap[smallest])) smallest = r;
          if (smallest === i) break;
          const tmp = heap[i];
          heap[i] = heap[smallest];
          heap[smallest] = tmp;
          i = smallest;
        }
      }
      return top;
    };

    while (heap.length > 0) {
      const cur = popHeap();
      if (searchCategory === 'road') routerNodeExpansions++;
      else if (searchCategory === 'network') networkNodeExpansions++;
      else utilityNodeExpansions++;
      if (cur === goalIdx) {
        const rev: Array<[number, number]> = [[bx, bz]];
        let trace = cur;
        while (trace >= 0 && trace !== startIdx) {
          const cross = cameCrossing[trace];
          if (cross) {
            rev.push([cross.bx, cross.bz]);
            rev.push([cross.ax, cross.az]);
            trace = cameFrom[trace];
          } else {
            trace = cameFrom[trace];
            if (trace >= 0 && trace !== startIdx) {
              const tx = clamp((trace % cw) * cellStep + 2, 4, gridSize - 5);
              const tz = clamp(Math.floor(trace / cw) * cellStep + 2, 4, gridSize - 5);
              rev.push([tx, tz]);
            }
          }
        }
        rev.push([ax, az]);
        rev.reverse();
        return rev;
      }
      state[cur] = 2;
      const cx = cur % cw;
      const cz = Math.floor(cur / cw);
      const cTx = clamp(cx * cellStep + 2, 2, gridSize - 3);
      const cTz = clamp(cz * cellStep + 2, 2, gridSize - 3);
      const ch = heights[cTz * gridSize + cTx];

      // 1. Standard 1-cell moves strictly on non-obstacle tiles (never step into water/cliff except track goal)
      for (let d = 0; d < OCTO_INT.length; d++) {
        const [ox, oz, stepDist] = OCTO_INT[d];
        const nx = cx + ox;
        const nz = cz + oz;
        if (nx < 1 || nx >= cw - 1 || nz < 1 || nz >= cw - 1) continue;
        const nIdx = nz * cw + nx;
        if (state[nIdx] === 2) continue;

        const info = sampleCellCost(nx, nz, mode);
        const isTrackGoal = mode === 'track' && nIdx === goalIdx;
        if (!isUtilityMode && (info.isWater || info.isCliff) && !isTrackGoal) continue;

        const nTx = clamp(nx * cellStep + 2, 2, gridSize - 3);
        const nTz = clamp(nz * cellStep + 2, 2, gridSize - 3);
        if (
          !isUtilityMode &&
          !isTrackGoal &&
          mode !== 'track' &&
          segmentTouchesObstacle(cTx, cTz, nTx, nTz, biomes, gridSize)
        ) {
          continue;
        }

        const nh = heights[nTz * gridSize + nTx];
        const slopePen =
          mode === 'power'
            ? Math.round(Math.max(0, Math.abs(nh - ch) - 0.5) * 140)
            : mode === 'pipeline'
              ? Math.round(Math.max(0, Math.abs(nh - ch) - 0.35) * 420)
              : !info.isWater && !info.isCliff
                ? Math.round(Math.max(0, Math.abs(nh - ch) - 0.35) * 600)
                : 0;
        const tentG = gScore[cur] + Math.round((stepDist * info.cost) / 100) + slopePen;
        if (tentG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          cameCrossing[nIdx] = null;
          gScore[nIdx] = tentG;
          fScore[nIdx] = tentG + octileHeuristic(nx, nz);
          if (state[nIdx] === 0) {
            state[nIdx] = 1;
            pushHeap(nIdx);
          }
        }
      }

      // 2. Precomputed crossing arcs from bank/cliff cells in 8 directions
      const cands: CrossingCandidate[] | undefined = crossingMap.get(cur);
      if (cands) {
        for (let ci = 0; ci < cands.length; ci++) {
          const cand: CrossingCandidate = cands[ci];
          const nIdx = cand.toCell;
          if (state[nIdx] === 2) continue;
          const tentG = gScore[cur] + cand.arcCost;
          if (tentG < gScore[nIdx]) {
            cameFrom[nIdx] = cur;
            cameCrossing[nIdx] = cand;
            gScore[nIdx] = tentG;
            const nx = nIdx % cw;
            const nz = Math.floor(nIdx / cw);
            fScore[nIdx] = tentG + octileHeuristic(nx, nz);
            if (state[nIdx] === 0) {
              state[nIdx] = 1;
              pushHeap(nIdx);
            }
          }
        }
      }
    }
    return null;
  };

  const findCoarsePath = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    mode: PathMode = 'highway'
  ): Array<[number, number]> | null => {
    const first = runCoarseSearch(ax, az, bx, bz, mode, 36);
    if (first) return first;
    return runCoarseSearch(ax, az, bx, bz, mode, mode === 'portal' ? 44 : 52);
  };

  // Smooth jagged 4-tile steps by removing redundant collinear/near-collinear waypoints when clear of obstacles
  const simplifyPolyline = (pts: Array<[number, number]>): Array<[number, number]> => {
    if (pts.length <= 2) return pts;
    const out: Array<[number, number]> = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, pz] = out[out.length - 1];
      const [cx, cz] = pts[i];
      const [nx, nz] = pts[i + 1];
      const dx1 = cx - px;
      const dz1 = cz - pz;
      const dx2 = nx - cx;
      const dz2 = nz - cz;
      const cross = Math.abs(dx1 * dz2 - dz1 * dx2);
      const d = Math.hypot(cx - px, cz - pz);
      const keepForObstacle =
        segmentTouchesObstacle(px, pz, cx, cz, biomes, gridSize) ||
        segmentTouchesObstacle(cx, cz, nx, nz, biomes, gridSize) ||
        segmentTouchesObstacle(px, pz, nx, nz, biomes, gridSize);
      if (keepForObstacle || cross > 1.5 || d >= 10) {
        out.push([cx, cz]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  };

  const seenBridgeMidpoints: Array<{ ax: number; az: number; bx: number; bz: number; mx: number; mz: number }> = [];
  const seenTunnelMidpoints: Array<{ x: number; z: number }> = [];

  const inspectAndPaintRoad = (
    pts: ReadonlyArray<readonly [number, number]>,
    options: {
      linkClass: PathMode;
      allowBridges: boolean;
      allowTunnels: boolean;
      allowFords?: boolean;
      paintAsphalt: boolean;
      halfWidth?: number;
    }
  ): { crossings: Crossing[]; rejected: boolean } => {
    return inspectPolylineAndStampCrossings({
      pts,
      linkClass: options.linkClass,
      allowBridges: options.allowBridges,
      allowTunnels: options.allowTunnels,
      allowFords: options.allowFords ?? true,
      paintAsphalt: options.paintAsphalt,
      halfWidth: options.halfWidth ?? 1.45,
      biomes,
      heights,
      walkGrid,
      buildGrid,
      moisture,
      spawns,
      fineKeepout,
      roadHeight,
      gridSize,
      tileSize: TILE_SIZE,
      seenBridgeMidpoints,
      seenTunnelMidpoints,
      autoBridges,
      tunnels,
    });
  };

  // 0. Adopt explicit preset bridges and hand-painted preset roads into worldGraph first
  const districtRadiusById = new Map<number, number>();
  for (let i = 0; i < districtPlaces.length; i++) {
    if (districts[i]) districtRadiusById.set(districtPlaces[i].id, districts[i].radius);
  }
  const requiredBridgeCrossings: Crossing[] = [];
  for (let i = 0; i < explicitBridges.length; i++) {
    const [ax, az, bx, bz, hw] = explicitBridges[i];
    const rAx = clamp(Math.round(ax), 2, gridSize - 3);
    const rAz = clamp(Math.round(az), 2, gridSize - 3);
    const rBx = clamp(Math.round(bx), 2, gridSize - 3);
    const rBz = clamp(Math.round(bz), 2, gridSize - 3);
    const span = Math.hypot(rBx - rAx, rBz - rAz);
    if (span < 4) continue;
    const mx = (rAx + rBx) * 0.5;
    const mz = (rAz + rBz) * 0.5;
    seenBridgeMidpoints.push({ ax: rAx, az: rAz, bx: rBx, bz: rBz, mx, mz });
    autoBridges.push([ax, az, bx, bz, hw ?? 1.6]);
    // The crossing kind follows the same rule as every routed crossing (chooseCrossingKind).
    let obstacleTiles = 0;
    let seepTiles = 0;
    const steps = Math.max(1, Math.ceil(span));
    for (let k = 0; k <= steps; k++) {
      const tx = Math.round(rAx + ((rBx - rAx) * k) / steps);
      const tz = Math.round(rAz + ((rBz - rAz) * k) / steps);
      const b = biomes[tz * gridSize + tx];
      if (b === BIOME.WATER || b === BIOME.SEEP) obstacleTiles++;
      if (b === BIOME.SEEP) seepTiles++;
    }
    requiredBridgeCrossings.push({
      kind: chooseCrossingKind({
        obstacleKind: 'water',
        spanTiles: span,
        obstacleTiles,
        seepTiles,
        linkClass: 'highway',
      }),
      a: [rAx, rAz],
      b: [rBx, rBz],
    });
  }

  const adoptedPolylines: Array<Array<[number, number]>> = [];
  for (let ri = 0; ri < presetRoads.length; ri++) {
    const rawPoly = presetRoads[ri];
    if (!Array.isArray(rawPoly) || rawPoly.length < 2) continue;
    const pts: Array<[number, number]> = [];
    for (let k = 0; k < rawPoly.length; k++) {
      const x = clamp(Math.round(rawPoly[k][0]), 2, gridSize - 3);
      const z = clamp(Math.round(rawPoly[k][1]), 2, gridSize - 3);
      const last = pts[pts.length - 1];
      if (!last || last[0] !== x || last[1] !== z) pts.push([x, z]);
    }
    if (pts.length < 2) continue;
    highwayPolylines.push(pts);
    adoptedPolylines.push(pts);
  }
  const { matchedCrossings: matchedRequiredIdx } = adoptPresetRoads({
    graph: worldGraph,
    polylines: adoptedPolylines,
    places: [...hubPlaces, ...scenePlaces],
    districtRadiusById,
    requiredCrossings: requiredBridgeCrossings,
  });

  // A required preset bridge that no preset road carries joins the graph at its two bridgeheads (a
  // place in reach, or a junction). ensureBridgeEndpointsConnected (step 4) routes any bridgehead that
  // does not reach the road network, so the span is a crossing on a routed link rather than a
  // straight line to a place its path never reaches.
  const unmatchedBridgeheads: Place[] = [];
  const bridgeheadPlace = (x: number, z: number, name: string): Place => {
    for (let i = 0; i < hubPlaces.length; i++) {
      const pl = hubPlaces[i];
      if (isWithinPlaceReach(pl, x, z, districtRadiusById.get(pl.id))) return pl;
    }
    return findPlaceNear(worldGraph, 'junction', x, z, 1.5) || addPlace(worldGraph, 'junction', x, z, name);
  };
  for (let bi = 0; bi < requiredBridgeCrossings.length; bi++) {
    if (matchedRequiredIdx.has(bi)) continue;
    const cr = requiredBridgeCrossings[bi];
    const pA = bridgeheadPlace(cr.a[0], cr.a[1], `Bridgehead A ${bi + 1}`);
    let pB = bridgeheadPlace(cr.b[0], cr.b[1], `Bridgehead B ${bi + 1}`);
    if (pA.id === pB.id) {
      // Both banks lie within one place's reach: the far bank gets its own junction, so the span is
      // still a link (and a built bridge) rather than a self link.
      pB =
        findPlaceNear(worldGraph, 'junction', cr.b[0], cr.b[1], 1.5) ||
        addPlace(worldGraph, 'junction', cr.b[0], cr.b[1], `Bridgehead B ${bi + 1}`);
      if (pA.id === pB.id) continue;
    }
    addLink(worldGraph, 'highway', pA.id, pB.id, [cr.a, cr.b], [cr], 'intact');
    if (pA.kind === 'junction') unmatchedBridgeheads.push(pA);
    if (pB.kind === 'junction') unmatchedBridgeheads.push(pB);
  }

  (globalThis as any).__dbg0 = {
    req: JSON.stringify(requiredBridgeCrossings),
    matched: [...matchedRequiredIdx],
    links: worldGraph.links.map(
      (l) => `${l.id}:${l.from}->${l.to} cr=${JSON.stringify(l.crossings)} p=${JSON.stringify(l.path)}`
    ),
  }; // DBG
  // Helper: trace whether two hubs are already connected by existing BIOME.ASPHALT roads on the coarse grid
  const findExistingAsphaltPath = (ax: number, az: number, bx: number, bz: number): Array<[number, number]> | null => {
    const sx = clamp(Math.floor(ax / cellStep), 1, cw - 2);
    const sz = clamp(Math.floor(az / cellStep), 1, cw - 2);
    const ex = clamp(Math.floor(bx / cellStep), 1, cw - 2);
    const ez = clamp(Math.floor(bz / cellStep), 1, cw - 2);
    const startIdx = sz * cw + sx;
    const goalIdx = ez * cw + ex;

    const isAsphaltCell = (gx: number, gz: number): boolean => {
      if (gx === sx && gz === sz) return true;
      if (gx === ex && gz === ez) return true;
      const x0 = Math.max(0, gx * cellStep);
      const x1 = Math.min(gridSize - 1, gx * cellStep + cellStep - 1);
      const z0 = Math.max(0, gz * cellStep);
      const z1 = Math.min(gridSize - 1, gz * cellStep + cellStep - 1);
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          const b = biomes[z * gridSize + x];
          if (b === BIOME.ASPHALT || b === BIOME.CONCRETE) return true;
        }
      }
      return false;
    };

    const INF = 0x3fffffff;
    gScore.fill(INF);
    cameFrom.fill(-1);
    state.fill(0);
    gScore[startIdx] = 0;
    state[startIdx] = 1;
    const q: number[] = [startIdx];
    let qHead = 0;

    while (qHead < q.length) {
      const cur = q[qHead++];
      if (cur === goalIdx) {
        const rev: Array<[number, number]> = [[bx, bz]];
        let tr = cameFrom[cur];
        while (tr >= 0 && tr !== startIdx) {
          rev.push([
            clamp((tr % cw) * cellStep + 2, 4, gridSize - 5),
            clamp(Math.floor(tr / cw) * cellStep + 2, 4, gridSize - 5),
          ]);
          tr = cameFrom[tr];
        }
        rev.push([ax, az]);
        rev.reverse();
        return rev;
      }
      const cx = cur % cw;
      const cz = Math.floor(cur / cw);
      for (let d = 0; d < OCTO_INT.length; d++) {
        const [ox, oz, stepDist] = OCTO_INT[d];
        const nx = cx + ox;
        const nz = cz + oz;
        if (nx < 1 || nx >= cw - 1 || nz < 1 || nz >= cw - 1) continue;
        const nIdx = nz * cw + nx;
        if (state[nIdx] !== 0) continue;
        if (!isAsphaltCell(nx, nz)) continue;
        // Never step directly over water/cliff without asphalt
        const cTx = clamp(cx * cellStep + 2, 2, gridSize - 3);
        const cTz = clamp(cz * cellStep + 2, 2, gridSize - 3);
        const nTx = clamp(nx * cellStep + 2, 2, gridSize - 3);
        const nTz = clamp(nz * cellStep + 2, 2, gridSize - 3);
        if (biomes[nTz * gridSize + nTx] === BIOME.WATER || biomes[nTz * gridSize + nTx] === BIOME.SEEP) continue;
        if (biomes[cTz * gridSize + cTx] === BIOME.WATER || biomes[cTz * gridSize + cTx] === BIOME.SEEP) continue;
        state[nIdx] = 1;
        cameFrom[nIdx] = cur;
        gScore[nIdx] = gScore[cur] + stepDist;
        q.push(nIdx);
      }
    }
    return null;
  };

  // Place for a road end at (x, z): a place whose reach covers the point, else a junction where the
  // point meets a paved link (splitting that link), else a new junction. A link that ends at the
  // returned place therefore always ends within its reach.
  const attachRoadEnd = (x: number, z: number, name: string): Place =>
    attachSharedRoadEnd(worldGraph, x, z, districtRadiusById, name);

  // 1. Inter-settlement MST + detour-ratio arterial loop links (only route what is missing!)
  const plannedEdges = planDistrictRoadEdges(hubNodes);
  for (let p = 0; p < plannedEdges.length; p++) {
    const edge = plannedEdges[p];
    const a = hubPlaces[edge.fromIdx];
    const b = hubPlaces[edge.toIdx];
    const directDist = Math.hypot(b.tx - a.tx, b.tz - a.tz);

    // If preset roads already connect this pair cleanly on BIOME.ASPHALT, adopt without flattening/re-painting
    if (presetRoads.length > 0) {
      const existingPath = findExistingAsphaltPath(a.tx, a.tz, b.tx, b.tz);
      if (existingPath && existingPath.length >= 2) {
        let pathLen = 0;
        for (let i = 0; i < existingPath.length - 1; i++) {
          pathLen += Math.hypot(
            existingPath[i + 1][0] - existingPath[i][0],
            existingPath[i + 1][1] - existingPath[i][1]
          );
        }
        const maxRatio = edge.cls === 'arterial' ? 1.55 : 2.35;
        if (pathLen <= directDist * maxRatio + 14) {
          const alreadyLinked = worldGraph.links.some(
            (l) =>
              (l.cls === 'highway' || l.cls === 'arterial') &&
              ((l.from === a.id && l.to === b.id) || (l.from === b.id && l.to === a.id))
          );
          if (!alreadyLinked) {
            addLink(worldGraph, edge.cls, a.id, b.id, simplifyPolyline(existingPath), [], 'intact');
          }
          continue;
        }
      }
    }

    const pathMode: PathMode = edge.cls === 'arterial' ? 'arterial' : 'highway';
    const rawPath = findCoarsePath(a.tx, a.tz, b.tx, b.tz, pathMode);
    if (!rawPath || rawPath.length < 2) continue;
    const pts = simplifyPolyline(rawPath);
    const stamped = inspectAndPaintRoad(pts, {
      linkClass: pathMode,
      allowBridges: true,
      allowTunnels: true,
      paintAsphalt: true,
      halfWidth: edge.cls === 'arterial' ? 1.25 : 1.45,
    });
    if (stamped.rejected) continue;
    highwayPolylines.push(pts);
    addLink(worldGraph, edge.cls, a.id, b.id, pts, stamped.crossings, 'intact');
  }

  // 1b. Hub-connectivity fallback: guarantee all bases & districts form one connected paved component in worldGraph
  if (hubPlaces.length >= 2) {
    const hubIdSet = new Set<number>(hubPlaces.map((p) => p.id));
    const computeHubComponents = (): Map<number, number> => {
      const adj = new Map<number, number[]>();
      for (let i = 0; i < worldGraph.links.length; i++) {
        const l = worldGraph.links[i];
        if (l.state !== 'intact') continue;
        if (l.cls !== 'highway' && l.cls !== 'arterial') continue;
        if (!hubIdSet.has(l.from) || !hubIdSet.has(l.to)) continue;
        let aList = adj.get(l.from);
        if (!aList) {
          aList = [];
          adj.set(l.from, aList);
        }
        aList.push(l.to);
        if (l.to !== l.from) {
          let bList = adj.get(l.to);
          if (!bList) {
            bList = [];
            adj.set(l.to, bList);
          }
          bList.push(l.from);
        }
      }
      const compOf = new Map<number, number>();
      let cid = 0;
      for (let i = 0; i < hubPlaces.length; i++) {
        const startId = hubPlaces[i].id;
        if (compOf.has(startId)) continue;
        const q: number[] = [startId];
        compOf.set(startId, cid);
        let qh = 0;
        while (qh < q.length) {
          const u = q[qh++];
          const nbs = adj.get(u);
          if (!nbs) continue;
          for (let ni = 0; ni < nbs.length; ni++) {
            const v = nbs[ni];
            if (!compOf.has(v)) {
              compOf.set(v, cid);
              q.push(v);
            }
          }
        }
        cid++;
      }
      return compOf;
    };

    for (let retry = 0; retry < hubPlaces.length; retry++) {
      const compOf = computeHubComponents();
      const rootComp = compOf.get(hubPlaces[0].id) ?? 0;
      const disconnected = hubPlaces.filter((p) => compOf.get(p.id) !== rootComp);
      if (disconnected.length === 0) break;
      const connected = hubPlaces.filter((p) => compOf.get(p.id) === rootComp);
      const pairs: Array<{ a: Place; b: Place; d2: number }> = [];
      for (let ci = 0; ci < connected.length; ci++) {
        const ca = connected[ci];
        for (let di = 0; di < disconnected.length; di++) {
          const db = disconnected[di];
          const dx = db.tx - ca.tx;
          const dz = db.tz - ca.tz;
          pairs.push({ a: ca, b: db, d2: dx * dx + dz * dz });
        }
      }
      pairs.sort((p1, p2) => p1.d2 - p2.d2 || p1.a.id - p2.a.id || p1.b.id - p2.b.id);
      let linkedAny = false;
      for (let pi = 0; pi < pairs.length && pi < 8; pi++) {
        const { a, b } = pairs[pi];
        const rawPath = findCoarsePath(a.tx, a.tz, b.tx, b.tz, 'highway');
        if (!rawPath || rawPath.length < 2) continue;
        const pts = simplifyPolyline(rawPath);
        const stamped = inspectAndPaintRoad(pts, {
          linkClass: 'highway',
          allowBridges: true,
          allowTunnels: true,
          allowFords: true,
          paintAsphalt: true,
          halfWidth: 1.45,
        });
        if (stamped.rejected) continue;
        highwayPolylines.push(pts);
        addLink(worldGraph, 'highway', a.id, b.id, pts, stamped.crossings, 'intact');
        linkedAny = true;
        break;
      }
      if (!linkedAny) break;
    }

    // 1c. Redundant crossing bypass: ensure no single destroyable crossing disconnects any two bases
    const hubIdSet2 = new Set<number>(hubPlaces.map((p) => p.id));
    const computeComponentsExcluding = (excludedLinkId: number): Map<number, number> => {
      const adj = new Map<number, number[]>();
      for (let i = 0; i < worldGraph.links.length; i++) {
        const l = worldGraph.links[i];
        if (l.id === excludedLinkId || l.state !== 'intact') continue;
        if (l.cls !== 'highway' && l.cls !== 'arterial') continue;
        if (!hubIdSet2.has(l.from) || !hubIdSet2.has(l.to)) continue;
        let aList = adj.get(l.from);
        if (!aList) {
          aList = [];
          adj.set(l.from, aList);
        }
        aList.push(l.to);
        if (l.to !== l.from) {
          let bList = adj.get(l.to);
          if (!bList) {
            bList = [];
            adj.set(l.to, bList);
          }
          bList.push(l.from);
        }
      }
      const compOf = new Map<number, number>();
      let cid = 0;
      for (let i = 0; i < hubPlaces.length; i++) {
        const startId = hubPlaces[i].id;
        if (compOf.has(startId)) continue;
        const q: number[] = [startId];
        compOf.set(startId, cid);
        let qh = 0;
        while (qh < q.length) {
          const u = q[qh++];
          const nbs = adj.get(u);
          if (!nbs) continue;
          for (let ni = 0; ni < nbs.length; ni++) {
            const v = nbs[ni];
            if (!compOf.has(v)) {
              compOf.set(v, cid);
              q.push(v);
            }
          }
        }
        cid++;
      }
      return compOf;
    };

    const initialLinkCount = worldGraph.links.length;
    for (let li = 0; li < initialLinkCount; li++) {
      const link = worldGraph.links[li];
      if (!link || link.state !== 'intact') continue;
      if (link.cls !== 'highway' && link.cls !== 'arterial') continue;
      const hasCutCrossing = link.crossings.some(
        (cr) => cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct' || cr.kind === 'tunnel'
      );
      if (!hasCutCrossing) continue;
      link.state = 'severed';
      const cutCheck = countPavedConnectedBases(worldGraph);
      link.state = 'intact';
      if (cutCheck.connectedBases >= cutCheck.totalBases) continue;

      // Temporarily discourage routing right back over this crossing's corridor
      const maskedTiles: number[] = [];
      for (let ci = 0; ci < link.crossings.length; ci++) {
        const cr = link.crossings[ci];
        const mx = Math.round((cr.a[0] + cr.b[0]) * 0.5);
        const mz = Math.round((cr.a[1] + cr.b[1]) * 0.5);
        const rad = 7;
        for (let dz = -rad; dz <= rad; dz++) {
          const tz = mz + dz;
          if (tz < 2 || tz >= gridSize - 2) continue;
          for (let dx = -rad; dx <= rad; dx++) {
            const tx = mx + dx;
            if (tx < 2 || tx >= gridSize - 2) continue;
            if (dx * dx + dz * dz > rad * rad) continue;
            const idx = tz * gridSize + tx;
            if (!fineKeepout[idx]) {
              fineKeepout[idx] = 1;
              maskedTiles.push(idx);
            }
          }
        }
      }

      const compOf = computeComponentsExcluding(link.id);
      const bypassPairs: Array<{ a: Place; b: Place; sameEndpoints: number; d2: number }> = [];
      for (let i = 0; i < hubPlaces.length; i++) {
        const a = hubPlaces[i];
        const ca = compOf.get(a.id);
        for (let j = i + 1; j < hubPlaces.length; j++) {
          const b = hubPlaces[j];
          if (ca === compOf.get(b.id)) continue;
          const sameEndpoints =
            (a.id === link.from && b.id === link.to) || (a.id === link.to && b.id === link.from) ? 1 : 0;
          const dx = b.tx - a.tx;
          const dz = b.tz - a.tz;
          bypassPairs.push({ a, b, sameEndpoints, d2: dx * dx + dz * dz });
        }
      }
      bypassPairs.sort(
        (p1, p2) => p1.sameEndpoints - p2.sameEndpoints || p1.d2 - p2.d2 || p1.a.id - p2.a.id || p1.b.id - p2.b.id
      );

      for (let pi = 0; pi < bypassPairs.length && pi < 10; pi++) {
        const { a, b } = bypassPairs[pi];
        const rawPath = findCoarsePath(a.tx, a.tz, b.tx, b.tz, 'arterial');
        if (!rawPath || rawPath.length < 2) continue;
        const pts = simplifyPolyline(rawPath);
        const stamped = inspectAndPaintRoad(pts, {
          linkClass: 'arterial',
          allowBridges: true,
          allowTunnels: true,
          allowFords: true,
          paintAsphalt: true,
          halfWidth: 1.25,
        });
        if (stamped.rejected) continue;
        highwayPolylines.push(pts);
        addLink(worldGraph, 'arterial', a.id, b.id, pts, stamped.crossings, 'intact');
        break;
      }

      for (let mi = 0; mi < maskedTiles.length; mi++) {
        fineKeepout[maskedTiles[mi]] = 0;
      }
    }
  }

  // 2. Map-edge portals: preserve valid pre-painted edge portals and route 2..4 perimeter portals
  searchCategory = 'network';
  const edgePad = 5;
  const portalLabels = ['SECTOR 01 EXPRESSWAY', 'SECTOR 05 FREIGHTWAY', 'OUTER BELTWAY NORTH', 'MEGAPLEX ARTERIAL'];
  const existingPortals = detectMapEdgePortals(biomes, walkGrid, gridSize).slice(0, 4);
  const edgePortals: MapEdgePortal[] = [];
  const portalOwnerIds = new Set<number>();

  // A highway that leaves the map runs on to the last paintable tile (1 or gridSize - 2) along the
  // edge normal, three tiles wide, stopping early at water, seep, cliff, concrete or a spawn build
  // zone. Returns the new road end; the portal place moves there.
  const extendPortalToEdge = (
    tx: number,
    tz: number,
    inDx: number,
    inDz: number,
    setHeight: (idx: number) => void
  ): [number, number] => {
    let endTx = tx;
    let endTz = tz;
    for (;;) {
      const nx = endTx - inDx;
      const nz = endTz - inDz;
      if (nx < 1 || nx > gridSize - 2 || nz < 1 || nz > gridSize - 2) break;
      let clear = true;
      for (let w = -1; w <= 1 && clear; w++) {
        const sx = nx + (inDx === 0 ? w : 0);
        const sz = nz + (inDz === 0 ? w : 0);
        if (sx < 1 || sx > gridSize - 2 || sz < 1 || sz > gridSize - 2) continue;
        const sb = biomes[sz * gridSize + sx];
        if (
          sb === BIOME.WATER ||
          sb === BIOME.SEEP ||
          sb === BIOME.CLIFF ||
          sb === BIOME.CONCRETE ||
          isInsideSpawnBuildZone(sx, sz, spawns)
        ) {
          clear = false;
        }
      }
      if (!clear) break;
      for (let w = -1; w <= 1; w++) {
        const sx = nx + (inDx === 0 ? w : 0);
        const sz = nz + (inDz === 0 ? w : 0);
        if (sx < 1 || sx > gridSize - 2 || sz < 1 || sz > gridSize - 2) continue;
        const sIdx = sz * gridSize + sx;
        biomes[sIdx] = BIOME.ASPHALT;
        setHeight(sIdx);
        walkGrid[sIdx] = 1;
        buildGrid[sIdx] = 1;
      }
      endTx = nx;
      endTz = nz;
    }
    return [endTx, endTz];
  };

  for (let i = 0; i < existingPortals.length; i++) {
    const found = existingPortals[i];
    if (isInsideSpawnBuildZone(found.tx, found.tz, spawns)) continue;
    // Pre-painted portal roads also run on to the edge; joins and routes still use the detected tile.
    const ox = found.tx;
    const oz = found.tz;
    const toEdge = [oz, gridSize - 1 - oz, ox, gridSize - 1 - ox];
    const side = toEdge.indexOf(Math.min(...toEdge));
    const inDx = side === 2 ? 1 : side === 3 ? -1 : 0;
    const inDz = side === 0 ? 1 : side === 1 ? -1 : 0;
    const roadH = heights[oz * gridSize + ox];
    const [ex, ez] = extendPortalToEdge(ox, oz, inDx, inDz, (idx) => {
      heights[idx] = roadH;
    });
    const tail: Array<[number, number]> = ex !== ox || ez !== oz ? [[ex, ez]] : [];
    const ep: MapEdgePortal = { ...found, tx: ex, tz: ez, x: (ex + 0.5) * TILE_SIZE, z: (ez + 0.5) * TILE_SIZE };
    edgePortals.push(ep);
    if (hubPlaces.length === 0) {
      addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label || ep.id);
    } else {
      let nearest = hubPlaces[0];
      let bestD = Infinity;
      for (let hi = 0; hi < hubPlaces.length; hi++) {
        const d = Math.hypot(hubPlaces[hi].tx - ep.tx, hubPlaces[hi].tz - ep.tz);
        if (d < bestD) {
          bestD = d;
          nearest = hubPlaces[hi];
        }
      }
      portalOwnerIds.add(nearest.id);
      let nearbyLink: (typeof worldGraph.links)[number] | null = null;
      for (let li = 0; li < worldGraph.links.length; li++) {
        if (distanceToPath(ox, oz, worldGraph.links[li].path) <= 6) {
          nearbyLink = worldGraph.links[li];
          break;
        }
      }
      if (nearbyLink) {
        // The portal sits on an existing road: join it where that road passes, on its own short
        // stretch. The join place is chosen before the portal exists, so it is never the portal.
        const cum = polylineCumulative(nearbyLink.path);
        const proj = projectOntoPolyline(nearbyLink.path, cum, ox, oz);
        const joinPlace = attachRoadEnd(proj.x, proj.z, `Portal Junction ${worldGraph.places.length + 1}`);
        const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label || ep.id);
        const jx = Math.round(proj.x);
        const jz = Math.round(proj.z);
        const start: [number, number] = jx === ox && jz === oz ? [joinPlace.tx, joinPlace.tz] : [jx, jz];
        const joinPath: Array<[number, number]> = [start, [ox, oz], ...tail];
        addLink(worldGraph, 'highway', joinPlace.id, portalPlace.id, joinPath, [], 'intact');
      } else {
        const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label || ep.id);
        const rawP = findCoarsePath(nearest.tx, nearest.tz, ox, oz, 'portal');
        const pPts =
          rawP && rawP.length >= 2
            ? simplifyPolyline(rawP)
            : [[nearest.tx, nearest.tz] as [number, number], [ox, oz] as [number, number]];
        const stamped = inspectAndPaintRoad(pPts, {
          linkClass: 'portal',
          allowBridges: true,
          allowTunnels: true,
          paintAsphalt: !!rawP,
          halfWidth: 1.35,
        });
        addLink(worldGraph, 'highway', nearest.id, portalPlace.id, [...pPts, ...tail], stamped.crossings, 'intact');
      }
    }
  }

  const targetPortalCount = Math.min(4, Math.max(2, hubPlaces.length >= 4 ? 4 : 3));
  if (edgePortals.length < targetPortalCount && hubPlaces.length > 0) {
    type EdgeSide = 'N' | 'S' | 'W' | 'E';
    interface PortalCandidate {
      tx: number;
      tz: number;
      yaw: number;
      side: EdgeSide;
      inDx: number;
      inDz: number;
      tileIdx: number;
      dryScore: number;
      hub: Place;
      hubDist: number;
    }

    const sideUsed = new Set<EdgeSide>();
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      if (ep.tz <= edgePad + 1) sideUsed.add('N');
      else if (ep.tz >= gridSize - 1 - edgePad - 1) sideUsed.add('S');
      else if (ep.tx <= edgePad + 1) sideUsed.add('W');
      else if (ep.tx >= gridSize - 1 - edgePad - 1) sideUsed.add('E');
    }

    const dryCandidates: PortalCandidate[] = [];
    const coastalCandidates: PortalCandidate[] = [];
    const edgeSpecs: ReadonlyArray<{ side: EdgeSide; yaw: number; inDx: number; inDz: number }> = [
      { side: 'N', yaw: 0, inDx: 0, inDz: 1 },
      { side: 'S', yaw: Math.PI, inDx: 0, inDz: -1 },
      { side: 'W', yaw: Math.PI * 0.5, inDx: 1, inDz: 0 },
      { side: 'E', yaw: -Math.PI * 0.5, inDx: -1, inDz: 0 },
    ];

    for (let es = 0; es < edgeSpecs.length; es++) {
      const spec = edgeSpecs[es];
      for (let t = 16; t <= gridSize - 17; t += 4) {
        const tx = spec.side === 'W' ? edgePad : spec.side === 'E' ? gridSize - 1 - edgePad : t;
        const tz = spec.side === 'N' ? edgePad : spec.side === 'S' ? gridSize - 1 - edgePad : t;
        if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
        let minSpawnD = Infinity;
        for (let si = 0; si < spawns.length; si++) {
          const sd = Math.hypot(tx - spawns[si].tx, tz - spawns[si].tz);
          if (sd < minSpawnD) minSpawnD = sd;
        }
        if (minSpawnD < 15) continue;

        let dryTiles = 0;
        let wetTiles = 0;
        let asphaltBonus = 0;
        let padHasObstacle = false;
        for (let dz = -2; dz <= 2 && !padHasObstacle; dz++) {
          for (let dx = -2; dx <= 2; dx++) {
            const px = clamp(tx + dx, 1, gridSize - 2);
            const pz = clamp(tz + dz, 1, gridSize - 2);
            const pb = biomes[pz * gridSize + px];
            if (pb === BIOME.WATER || pb === BIOME.SEEP || pb === BIOME.CLIFF) {
              padHasObstacle = true;
              break;
            }
          }
        }
        for (let step = 0; step <= 6; step++) {
          const sx = clamp(tx + spec.inDx * step, 2, gridSize - 3);
          const sz = clamp(tz + spec.inDz * step, 2, gridSize - 3);
          const sb = biomes[sz * gridSize + sx];
          const sw = walkGrid[sz * gridSize + sx];
          if (sb === BIOME.ASPHALT && sw === 1) {
            dryTiles++;
            asphaltBonus += 12;
          } else if (sb !== BIOME.WATER && sb !== BIOME.SEEP && sb !== BIOME.CLIFF && sw === 1) {
            dryTiles++;
          } else {
            wetTiles++;
          }
        }
        const centerBias = Math.max(0, 48 - Math.abs(t - gridSize * 0.5));
        const dryScore = dryTiles * 35 - wetTiles * 55 + asphaltBonus + centerBias;

        let bestHub = hubPlaces[0];
        let bestHubDist = Infinity;
        for (let hi = 0; hi < hubPlaces.length; hi++) {
          const hp = hubPlaces[hi];
          const d = Math.hypot(hp.tx - tx, hp.tz - tz);
          const ownerPenalty = portalOwnerIds.has(hp.id) ? 18 : 0;
          if (d + ownerPenalty < bestHubDist) {
            bestHubDist = d + ownerPenalty;
            bestHub = hp;
          }
        }

        const cand: PortalCandidate = {
          tx,
          tz,
          yaw: spec.yaw,
          side: spec.side,
          inDx: spec.inDx,
          inDz: spec.inDz,
          tileIdx: tz * gridSize + tx,
          dryScore,
          hub: bestHub,
          hubDist: Math.hypot(bestHub.tx - tx, bestHub.tz - tz),
        };
        if (padHasObstacle) {
          coastalCandidates.push(cand);
        } else {
          dryCandidates.push(cand);
        }
      }
    }

    // Sort deterministically by tile index before scoring
    dryCandidates.sort((a, b) => a.tileIdx - b.tileIdx);
    coastalCandidates.sort((a, b) => a.tileIdx - b.tileIdx);

    const maxPortalAttempts = 18;
    let attempts = 0;
    while (edgePortals.length < targetPortalCount && attempts < maxPortalAttempts) {
      attempts++;
      const minPortalSpacing = edgePortals.length < 2 && attempts > 6 ? 20 : 32;
      const pool = dryCandidates.length > 0 ? dryCandidates : coastalCandidates;
      if (pool.length === 0) break;

      let bestCand: PortalCandidate | null = null;
      let bestPoolIdx = -1;
      let bestTotalScore = -Infinity;

      for (let i = 0; i < pool.length; i++) {
        const c = pool[i];
        let tooClose = false;
        for (let pi = 0; pi < edgePortals.length; pi++) {
          if (Math.hypot(c.tx - edgePortals[pi].tx, c.tz - edgePortals[pi].tz) < minPortalSpacing) {
            tooClose = true;
            break;
          }
        }
        if (tooClose) continue;
        // On first pass per target, strongly prefer unused map sides
        const sideBonus = !sideUsed.has(c.side) ? 260 : 0;
        const distPenalty = c.hubDist * 1.6;
        const jitter = routerRng.range(-1.5, 1.5);
        const total = c.dryScore + sideBonus - distPenalty + jitter;
        if (total > bestTotalScore) {
          bestTotalScore = total;
          bestCand = c;
          bestPoolIdx = i;
        }
      }

      if (!bestCand) {
        if (pool === dryCandidates && coastalCandidates.length > 0) {
          dryCandidates.length = 0;
          continue;
        }
        break;
      }

      const portalLandH = Math.max(roadHeight ?? 0.16, 0.16);
      const savedApron: Array<{ idx: number; b: number; h: number; w: number; bd: number }> = [];
      if (pool === coastalCandidates) {
        for (let dz = -4; dz <= 4; dz++) {
          for (let dx = -4; dx <= 4; dx++) {
            if (dx * dx + dz * dz > 18) continue;
            const ptx = clamp(bestCand.tx + dx, 1, gridSize - 2);
            const ptz = clamp(bestCand.tz + dz, 1, gridSize - 2);
            if (isInsideSpawnBuildZone(ptx, ptz, spawns)) continue;
            const pIdx = ptz * gridSize + ptx;
            if (biomes[pIdx] === BIOME.WATER || biomes[pIdx] === BIOME.SEEP || biomes[pIdx] === BIOME.CLIFF) {
              savedApron.push({
                idx: pIdx,
                b: biomes[pIdx],
                h: heights[pIdx],
                w: walkGrid[pIdx],
                bd: buildGrid[pIdx],
              });
              biomes[pIdx] = BIOME.DIRT;
              heights[pIdx] = portalLandH;
              walkGrid[pIdx] = 1;
              buildGrid[pIdx] = 0;
            }
          }
        }
        // The cached crossing candidates only go stale when the apron repaints a tile.
        if (savedApron.length > 0) crossingCandidateCache.clear();
      }

      const rawPortalPath = findCoarsePath(bestCand.hub.tx, bestCand.hub.tz, bestCand.tx, bestCand.tz, 'portal');
      const restoreApron = (): void => {
        for (let ai = 0; ai < savedApron.length; ai++) {
          const s = savedApron[ai];
          biomes[s.idx] = s.b;
          heights[s.idx] = s.h;
          walkGrid[s.idx] = s.w;
          buildGrid[s.idx] = s.bd;
        }
        if (savedApron.length > 0) crossingCandidateCache.clear();
      };
      if (!rawPortalPath || rawPortalPath.length < 2) {
        restoreApron();
        pool.splice(bestPoolIdx, 1);
        continue;
      }
      const portalPts = simplifyPolyline(rawPortalPath);
      const portalStamped = inspectAndPaintRoad(portalPts, {
        linkClass: 'portal',
        allowBridges: true,
        allowTunnels: true,
        paintAsphalt: true,
        halfWidth: 1.45,
      });
      if (portalStamped.rejected) {
        restoreApron();
        pool.splice(bestPoolIdx, 1);
        continue;
      }
      sideUsed.add(bestCand.side);
      portalOwnerIds.add(bestCand.hub.id);
      highwayPolylines.push(portalPts);
      const portalCrossings = portalStamped.crossings;

      // Ensure a dry walkable asphalt landing right at the edge portal without paving water/cliff
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          const ptx = clamp(bestCand.tx + dx, 2, gridSize - 3);
          const ptz = clamp(bestCand.tz + dz, 2, gridSize - 3);
          if (isInsideSpawnBuildZone(ptx, ptz, spawns)) continue;
          const pIdx = ptz * gridSize + ptx;
          const curB = biomes[pIdx];
          if (curB === BIOME.WATER || curB === BIOME.SEEP || curB === BIOME.CLIFF || curB === BIOME.CONCRETE) continue;
          biomes[pIdx] = BIOME.ASPHALT;
          heights[pIdx] = Math.max(heights[pIdx], portalLandH);
          walkGrid[pIdx] = 1;
          buildGrid[pIdx] = 1;
        }
      }

      const [endTx, endTz] = extendPortalToEdge(bestCand.tx, bestCand.tz, bestCand.inDx, bestCand.inDz, (idx) => {
        heights[idx] = Math.max(heights[idx], portalLandH);
      });
      const portalPath: Array<[number, number]> = portalPts.slice();
      if (endTx !== bestCand.tx || endTz !== bestCand.tz) portalPath.push([endTx, endTz]);

      const label = portalLabels[edgePortals.length % portalLabels.length];
      const ep: MapEdgePortal = {
        id: `edge_portal_${edgePortals.length}`,
        tx: endTx,
        tz: endTz,
        x: (endTx + 0.5) * TILE_SIZE,
        z: (endTz + 0.5) * TILE_SIZE,
        yaw: bestCand.yaw,
        label,
      };
      edgePortals.push(ep);
      const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label);
      addLink(worldGraph, 'highway', bestCand.hub.id, portalPlace.id, portalPath, portalCrossings, 'intact');
    }
  }

  // 3. Register resource places (salvage relays + seep clusters). Their 'track' links are routed in
  // the road stage (trackRouter), once the road terrain is final.
  const seepResourcePlaces: Array<{ place: Place; isVoltaic: boolean }> = [];
  const salvageResourcePlaces: Place[] = [];
  if (hubPlaces.length > 0) {
    const resourceSpecs: Array<{ tx: number; tz: number; name: string; kind: 'salvage' | 'seep'; isVoltaic: boolean }> =
      [];
    for (let i = 0; i < salvageNodes.length; i++) {
      resourceSpecs.push({
        tx: salvageNodes[i].tx,
        tz: salvageNodes[i].tz,
        name: `Salvage Relay ${i + 1}`,
        kind: 'salvage',
        isVoltaic: false,
      });
    }
    for (let i = 0; i < seepNodes.length; i++) {
      const isVoltaic = (seepNodes[i].variant ?? 0) >= 2;
      resourceSpecs.push({
        tx: seepNodes[i].tx,
        tz: seepNodes[i].tz,
        name: isVoltaic ? `Starfire Cluster ${i + 1}` : `Vitrix Vein ${i + 1}`,
        kind: 'seep',
        isVoltaic,
      });
    }

    for (let i = 0; i < resourceSpecs.length; i++) {
      const rs = resourceSpecs[i];
      const resPlace = addPlace(worldGraph, 'resource', rs.tx, rs.tz, rs.name);
      if (rs.kind === 'seep') seepResourcePlaces.push({ place: resPlace, isVoltaic: rs.isVoltaic });
      else salvageResourcePlaces.push(resPlace);
    }
  }

  // 4. Ensure every bridge crossing side reaches a place (link dangling bridgeheads or drop cleanly)
  const ensureBridgeEndpointsConnected = (): void => {
    if (autoBridges.length === 0) return;

    const placePositions: Array<{ id: number; tx: number; tz: number; radius: number }> = [];
    for (let i = 0; i < worldGraph.places.length; i++) {
      const p = worldGraph.places[i];
      if (p.kind === 'base') placePositions.push({ id: p.id, tx: p.tx, tz: p.tz, radius: 13 });
      else if (p.kind === 'district') {
        const d = districts.find((dd) => Math.hypot(dd.cx - p.tx, dd.cz - p.tz) <= 3);
        placePositions.push({ id: p.id, tx: p.tx, tz: p.tz, radius: (d?.radius ?? 14) + 2 });
      } else if (p.kind === 'portal' || p.kind === 'scene') {
        placePositions.push({ id: p.id, tx: p.tx, tz: p.tz, radius: 8 });
      }
    }

    const computeRoadConnectivity = (
      excludeBridgeIdx: number
    ): { compId: Int32Array; compReachesPlace: Uint8Array; mask: Uint8Array } => {
      const N = gridSize * gridSize;
      const mask = new Uint8Array(N);
      if (excludeBridgeIdx >= 0) {
        const [bAx, bAz, bBx, bBz, bHw] = autoBridges[excludeBridgeIdx];
        const span = Math.hypot(bBx - bAx, bBz - bAz) || 1;
        const hw = (bHw ?? 1.5) + 0.5;
        const minX = clamp(Math.floor(Math.min(bAx, bBx) - hw - 1), 0, gridSize - 1);
        const maxX = clamp(Math.ceil(Math.max(bAx, bBx) + hw + 1), 0, gridSize - 1);
        const minZ = clamp(Math.floor(Math.min(bAz, bBz) - hw - 1), 0, gridSize - 1);
        const maxZ = clamp(Math.ceil(Math.max(bAz, bBz) + hw + 1), 0, gridSize - 1);
        for (let tz = minZ; tz <= maxZ; tz++) {
          for (let tx = minX; tx <= maxX; tx++) {
            const dx = bBx - bAx;
            const dz = bBz - bAz;
            const t = clamp(((tx - bAx) * dx + (tz - bAz) * dz) / (span * span), 0, 1);
            // Mask interior span (leave 1.5-tile anchor endpoints unmasked)
            if (t * span > 1.5 && (1 - t) * span > 1.5) {
              const px = bAx + dx * t;
              const pz = bAz + dz * t;
              if (Math.hypot(tx - px, tz - pz) <= hw) {
                mask[tz * gridSize + tx] = 1;
              }
            }
          }
        }
      }

      const compId = new Int32Array(N).fill(-1);
      const compSizes: number[] = [];
      const q = new Int32Array(N);
      for (let i = 0; i < N; i++) {
        if (biomes[i] !== BIOME.ASPHALT || compId[i] >= 0 || mask[i]) continue;
        const cid = compSizes.length;
        let head = 0;
        let tail = 0;
        compId[i] = cid;
        q[tail++] = i;
        while (head < tail) {
          const cur = q[head++];
          const cx = cur % gridSize;
          const cz = (cur - cx) / gridSize;
          for (let d = 0; d < OCTO_INT.length; d++) {
            const nx = cx + OCTO_INT[d][0];
            const nz = cz + OCTO_INT[d][1];
            if (nx < 0 || nx >= gridSize || nz < 0 || nz >= gridSize) continue;
            const nIdx = nz * gridSize + nx;
            if (compId[nIdx] >= 0 || biomes[nIdx] !== BIOME.ASPHALT || mask[nIdx]) continue;
            compId[nIdx] = cid;
            q[tail++] = nIdx;
          }
        }
        compSizes.push(tail);
      }

      const compReachesPlace = new Uint8Array(compSizes.length);
      for (let pi = 0; pi < placePositions.length; pi++) {
        const pl = placePositions[pi];
        const r2 = pl.radius * pl.radius;
        const x0 = Math.max(0, Math.floor(pl.tx - pl.radius));
        const x1 = Math.min(gridSize - 1, Math.ceil(pl.tx + pl.radius));
        const z0 = Math.max(0, Math.floor(pl.tz - pl.radius));
        const z1 = Math.min(gridSize - 1, Math.ceil(pl.tz + pl.radius));
        for (let z = z0; z <= z1; z++) {
          for (let x = x0; x <= x1; x++) {
            if ((x - pl.tx) ** 2 + (z - pl.tz) ** 2 > r2) continue;
            const cid = compId[z * gridSize + x];
            if (cid >= 0) compReachesPlace[cid] = 1;
          }
        }
      }
      return { compId, compReachesPlace, mask };
    };

    // A connector tile must take paint from inspectAndPaintRoad (which skips obstacles, marsh,
    // concrete and tiles pinched between wet tiles), or the painted connector would have gaps.
    const isWetTile = (x: number, z: number): boolean => {
      if (x < 0 || x >= gridSize || z < 0 || z >= gridSize) return false;
      const b = biomes[z * gridSize + x];
      return b === BIOME.WATER || b === BIOME.SEEP;
    };
    const isConnectorPaintable = (x: number, z: number): boolean => {
      const b = biomes[z * gridSize + x];
      if (b !== BIOME.DIRT && b !== BIOME.ASPHALT && b !== BIOME.RAMP) return false;
      const wetN = isWetTile(x, z - 1) || isWetTile(x, z - 2);
      const wetS = isWetTile(x, z + 1) || isWetTile(x, z + 2);
      const wetE = isWetTile(x + 1, z) || isWetTile(x + 2, z);
      const wetW = isWetTile(x - 1, z) || isWetTile(x - 2, z);
      return !((wetN && wetS) || (wetE && wetW));
    };

    // Shortest walk over paintable land (8-neighbour BFS, fixed neighbour order) from a bridge end to
    // the nearest road tile whose component reaches a place without crossing the bridge being checked.
    // Water, seep, marsh and the bridge span itself are impassable (a cliff may be tunnelled), so the
    // connector never re-crosses the obstacle the bridge spans. Returns null when the far bank holds
    // no such road.
    const dryLandConnector = (
      compId: Int32Array,
      compReachesPlace: Uint8Array,
      mask: Uint8Array,
      sx: number,
      sz: number
    ): Array<[number, number]> | null => {
      const N = gridSize * gridSize;
      const startX = clamp(Math.round(sx), 1, gridSize - 2);
      const startZ = clamp(Math.round(sz), 1, gridSize - 2);
      const start = startZ * gridSize + startX;
      const prev = new Int32Array(N).fill(-1);
      const q = new Int32Array(N);
      let head = 0;
      let tail = 0;
      prev[start] = start;
      q[tail++] = start;
      let goal = -1;
      while (head < tail) {
        const cur = q[head++];
        const cx = cur % gridSize;
        const cz = (cur - cx) / gridSize;
        const cid = compId[cur];
        if (cur !== start && cid >= 0 && compReachesPlace[cid] === 1 && !isInsideSpawnBuildZone(cx, cz, spawns)) {
          goal = cur;
          break;
        }
        for (let d = 0; d < OCTO_INT.length; d++) {
          const nx = cx + OCTO_INT[d][0];
          const nz = cz + OCTO_INT[d][1];
          if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) continue;
          const nIdx = nz * gridSize + nx;
          if (prev[nIdx] >= 0 || mask[nIdx]) continue;
          if (!isConnectorPaintable(nx, nz) && biomes[nIdx] !== BIOME.CLIFF) continue;
          prev[nIdx] = cur;
          q[tail++] = nIdx;
        }
      }
      if (goal < 0) return null;
      const gx = goal % gridSize;
      const gz = (goal - gx) / gridSize;
      // Prefer the coarse highway route to that tile (it can tunnel through a cliff) when it stays
      // off water, seep and marsh; otherwise keep the walk itself.
      const coarse = findCoarsePath(startX, startZ, gx, gz, 'highway');
      if (coarse && coarse.length >= 2) {
        const simplified = simplifyPolyline(coarse);
        let dry = true;
        for (let k = 0; k < simplified.length - 1 && dry; k++) {
          const [x0, z0] = simplified[k];
          const [x1, z1] = simplified[k + 1];
          const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) * 2));
          for (let t = 0; t <= steps; t++) {
            const b =
              biomes[Math.round(z0 + ((z1 - z0) * t) / steps) * gridSize + Math.round(x0 + ((x1 - x0) * t) / steps)];
            if (b === BIOME.WATER || b === BIOME.SEEP || b === BIOME.MARSH) {
              dry = false;
              break;
            }
          }
        }
        if (dry) return simplified;
      }
      const raw: Array<[number, number]> = [];
      for (let cur = goal; ; cur = prev[cur]) {
        raw.push([cur % gridSize, Math.floor(cur / gridSize)]);
        if (cur === start) break;
      }
      raw.reverse();
      if (raw.length < 2) return null;
      // Keep every turn (only collinear runs merge), so the painted line never cuts a corner across
      // a tile the walk avoided.
      const pts: Array<[number, number]> = [raw[0]];
      for (let i = 1; i < raw.length - 1; i++) {
        const dx0 = raw[i][0] - raw[i - 1][0];
        const dz0 = raw[i][1] - raw[i - 1][1];
        const dx1 = raw[i + 1][0] - raw[i][0];
        const dz1 = raw[i + 1][1] - raw[i][1];
        if (dx0 !== dx1 || dz0 !== dz1) pts.push(raw[i]);
      }
      pts.push(raw[raw.length - 1]);
      return pts;
    };

    const sideReachesPlace = (compId: Int32Array, compReachesPlace: Uint8Array, sx: number, sz: number): boolean => {
      const x0 = Math.max(0, Math.floor(sx - 4));
      const x1 = Math.min(gridSize - 1, Math.ceil(sx + 4));
      const z0 = Math.max(0, Math.floor(sz - 4));
      const z1 = Math.min(gridSize - 1, Math.ceil(sz + 4));
      for (let z = z0; z <= z1; z++) {
        for (let x = x0; x <= x1; x++) {
          if ((x - sx) ** 2 + (z - sz) ** 2 > 16) continue;
          const cid = compId[z * gridSize + x];
          if (cid >= 0 && compReachesPlace[cid] === 1) return true;
        }
      }
      return false;
    };

    for (let bi = 0; bi < autoBridges.length; bi++) {
      const [ax, az, bx, bz] = autoBridges[bi];
      const { compId, compReachesPlace, mask } = computeRoadConnectivity(bi);
      const ends: Array<[number, number]> = [];
      if (!sideReachesPlace(compId, compReachesPlace, ax, az)) ends.push([ax, az]);
      if (!sideReachesPlace(compId, compReachesPlace, bx, bz)) ends.push([bx, bz]);
      for (let ei = 0; ei < ends.length; ei++) {
        const [ex, ez] = ends[ei];
        const connPts = dryLandConnector(compId, compReachesPlace, mask, ex, ez);
        if (!connPts) continue;
        const stamped = inspectAndPaintRoad(connPts, {
          linkClass: 'highway',
          allowBridges: false,
          allowTunnels: true,
          allowFords: false,
          paintAsphalt: true,
          halfWidth: 1.25,
        });
        if (!stamped.rejected) {
          const startPt = connPts[0];
          const endPt = connPts[connPts.length - 1];
          const fromPl = attachRoadEnd(startPt[0], startPt[1], `Bridgehead ${worldGraph.places.length + 1}`);
          const toPl = attachRoadEnd(endPt[0], endPt[1], `Road Link ${worldGraph.places.length + 1}`);
          if (fromPl.id !== toPl.id) {
            addLink(worldGraph, 'highway', fromPl.id, toPl.id, connPts, stamped.crossings, 'intact');
          }
        }
      }
    }
  };
  ensureBridgeEndpointsConnected();

  // 5. Route 'power' and 'pipeline' utility links between bases, districts, and resource/utility nodes (#45)
  searchCategory = 'utility';
  const simplifyUtilityPolyline = (pts: Array<[number, number]>): Array<[number, number]> => {
    if (pts.length <= 2) return pts;
    const out: Array<[number, number]> = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      const [px, pz] = out[out.length - 1];
      const [cx, cz] = pts[i];
      const [nx, nz] = pts[i + 1];
      const dx1 = cx - px;
      const dz1 = cz - pz;
      const dx2 = nx - cx;
      const dz2 = nz - cz;
      const cross = Math.abs(dx1 * dz2 - dz1 * dx2);
      const d = Math.hypot(cx - px, cz - pz);
      if (cross > 1.2 || d >= 14) {
        out.push([cx, cz]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  };

  const markPowerCells = (pts: ReadonlyArray<readonly [number, number]>): void => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[i + 1];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az)));
      for (let k = 0; k <= steps; k++) {
        const gx = clamp(Math.round((ax + ((bx - ax) * k) / steps - 2) / cellStep), 0, cw - 1);
        const gz = clamp(Math.round((az + ((bz - az) * k) / steps - 2) / cellStep), 0, cw - 1);
        powerCells[gz * cw + gx] = 1;
      }
    }
  };

  const routeMstUtilityLinks = (nodes: Place[], cls: 'power' | 'pipeline'): void => {
    if (nodes.length < 2) return;
    const n = nodes.length;
    const inTree = new Uint8Array(n);
    inTree[0] = 1;
    const edgeSeen = new Set<string>();
    for (let step = 1; step < n; step++) {
      let bestU = -1;
      let bestV = -1;
      let bestD2 = Infinity;
      for (let u = 0; u < n; u++) {
        if (!inTree[u]) continue;
        for (let v = 0; v < n; v++) {
          if (inTree[v]) continue;
          const dx = nodes[v].tx - nodes[u].tx;
          const dz = nodes[v].tz - nodes[u].tz;
          const d2 = dx * dx + dz * dz;
          if (d2 < bestD2) {
            bestD2 = d2;
            bestU = u;
            bestV = v;
          }
        }
      }
      if (bestU < 0 || bestV < 0) break;
      inTree[bestV] = 1;
      const a = nodes[bestU];
      const b = nodes[bestV];
      const lo = Math.min(a.id, b.id);
      const hi = Math.max(a.id, b.id);
      const key = `${cls}:${lo}:${hi}`;
      if (edgeSeen.has(key) || a.id === b.id) continue;
      edgeSeen.add(key);
      const rawPath = runCoarseSearch(a.tx, a.tz, b.tx, b.tz, cls, 36);
      const pts =
        rawPath && rawPath.length >= 2
          ? simplifyUtilityPolyline(rawPath)
          : [[a.tx, a.tz] as [number, number], [b.tx, b.tz] as [number, number]];
      addLink(worldGraph, cls, a.id, b.id, pts, [], 'intact');
      if (cls === 'power') markPowerCells(pts);
    }
  };

  // 5a. Power network: connect bases, districts, and voltaic resource clusters
  const powerSeenIds = new Set<number>();
  const powerNodes: Place[] = [];
  const pushPowerNode = (pl: Place): void => {
    if (powerSeenIds.has(pl.id)) return;
    powerSeenIds.add(pl.id);
    powerNodes.push(pl);
  };
  for (const pl of basePlaces) pushPowerNode(pl);
  for (const pl of districtPlaces) pushPowerNode(pl);
  const voltaicNodes = seepResourcePlaces.filter((s) => s.isVoltaic).map((s) => s.place);
  const powerResourceFeeders = (voltaicNodes.length > 0 ? voltaicNodes : seepResourcePlaces.map((s) => s.place)).slice(
    0,
    3
  );
  for (const pl of powerResourceFeeders) pushPowerNode(pl);
  routeMstUtilityLinks(powerNodes, 'power');

  // 5b. Pipeline network: connect industrial districts, base hubs, and extraction/acid resource nodes
  const industrialHubs: Place[] = [];
  for (let i = 0; i < districtPlaces.length; i++) {
    if (districts[i]?.kind === 'industrial_hub') industrialHubs.push(districtPlaces[i]);
  }
  const industryTargets =
    industrialHubs.length > 0 ? industrialHubs : districtPlaces.length > 0 ? districtPlaces.slice(0, 2) : basePlaces;

  const pipeBackboneSeen = new Set<number>();
  const pipeBackbone: Place[] = [];
  for (const pl of industryTargets) {
    if (!pipeBackboneSeen.has(pl.id)) {
      pipeBackboneSeen.add(pl.id);
      pipeBackbone.push(pl);
    }
  }
  for (const pl of basePlaces.slice(0, 2)) {
    if (!pipeBackboneSeen.has(pl.id)) {
      pipeBackboneSeen.add(pl.id);
      pipeBackbone.push(pl);
    }
  }
  routeMstUtilityLinks(pipeBackbone, 'pipeline');

  const acidNodes = seepResourcePlaces.filter((s) => !s.isVoltaic).map((s) => s.place);
  const pipeFeeders: Place[] = [
    ...(acidNodes.length > 0 ? acidNodes : seepResourcePlaces.map((s) => s.place)).slice(0, 3),
    ...salvageResourcePlaces.slice(0, 2),
  ];
  const pipeTargets = industryTargets.length > 0 ? industryTargets : pipeBackbone;
  const pipeEdgeSeen = new Set<string>();
  for (let i = 0; i < pipeFeeders.length && pipeTargets.length > 0; i++) {
    const src = pipeFeeders[i];
    let nearestTarget = pipeTargets[0];
    let bestD2 = Infinity;
    for (let ti = 0; ti < pipeTargets.length; ti++) {
      const t = pipeTargets[ti];
      if (t.id === src.id) continue;
      const d2 = (t.tx - src.tx) ** 2 + (t.tz - src.tz) ** 2;
      if (d2 < bestD2) {
        bestD2 = d2;
        nearestTarget = t;
      }
    }
    if (nearestTarget.id === src.id) continue;
    const lo = Math.min(src.id, nearestTarget.id);
    const hi = Math.max(src.id, nearestTarget.id);
    const key = `pipeline:${lo}:${hi}`;
    if (pipeEdgeSeen.has(key)) continue;
    pipeEdgeSeen.add(key);
    const rawPipe = runCoarseSearch(src.tx, src.tz, nearestTarget.tx, nearestTarget.tz, 'pipeline', 36);
    const pipePts =
      rawPipe && rawPipe.length >= 2
        ? simplifyUtilityPolyline(rawPipe)
        : [[src.tx, src.tz] as [number, number], [nearestTarget.tx, nearestTarget.tz] as [number, number]];
    addLink(worldGraph, 'pipeline', src.id, nearestTarget.id, pipePts, [], 'intact');
  }

  return {
    autoBridges,
    tunnels,
    edgePortals,
    highwayPolylines,
    worldGraph,
    routerNodeExpansions,
    networkNodeExpansions,
    utilityNodeExpansions,
  };
}

/**
 * Paint cohesive 2-tile orthogonal avenues strictly scoped inside each UrbanDistrict footprint,
 * replacing blind map-wide orthogonal stripes that dead-ended against rivers and cliffs.
 */
export function paintDistrictStreetGrids(
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  spawns: readonly SpawnPoint[],
  districts: readonly UrbanDistrict[],
  seepNodes: readonly SeepNode[],
  salvageNodes: readonly SalvageNode[],
  starterClusters: readonly TilePoint[] = [],
  preserveElevation = false,
  gridSize = MAP_SIZE
): void {
  const canPaintStreet = (tx: number, tz: number): boolean => {
    if (tx < 4 || tx >= gridSize - 4 || tz < 4 || tz >= gridSize - 4) return false;
    const idx = tz * gridSize + tx;
    const b = biomes[idx];
    if (b !== BIOME.DIRT || walkGrid[idx] !== 1) return false;
    if (isInsideSpawnBuildZone(tx, tz, spawns)) return false;
    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 12.0) return false;
    }
    for (let i = 0; i < starterClusters.length; i++) {
      if (Math.hypot(tx - starterClusters[i].tx, tz - starterClusters[i].tz) <= 8.0) return false;
    }
    for (let i = 0; i < seepNodes.length; i++) {
      if (Math.hypot(tx - seepNodes[i].tx, tz - seepNodes[i].tz) <= 6.5) return false;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 3.8) return false;
    }
    return true;
  };

  for (let di = 0; di < districts.length; di++) {
    const d = districts[di];
    const r = d.radius + 2;
    const r2 = r * r;
    const spacing = d.kind === 'megacity_core' ? 10 : 12;

    // Paint N/S and E/W 2-tile avenues centered on the district hub
    for (let off = -spacing; off <= spacing; off += spacing) {
      const roadX = d.cx + off;
      for (let dz = -r; dz <= r; dz++) {
        const tz = d.cz + dz;
        for (let w = 0; w <= 1; w++) {
          const tx = roadX + w;
          if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 > r2) continue;
          if (!canPaintStreet(tx, tz)) continue;
          const idx = tz * gridSize + tx;
          biomes[idx] = BIOME.ASPHALT;
          if (!preserveElevation) heights[idx] = Math.max(0.08, heights[idx]);
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }

      const roadZ = d.cz + off;
      for (let dx = -r; dx <= r; dx++) {
        const tx = d.cx + dx;
        for (let w = 0; w <= 1; w++) {
          const tz = roadZ + w;
          if ((tx - d.cx) ** 2 + (tz - d.cz) ** 2 > r2) continue;
          if (!canPaintStreet(tx, tz)) continue;
          const idx = tz * gridSize + tx;
          biomes[idx] = BIOME.ASPHALT;
          if (!preserveElevation) heights[idx] = Math.max(0.08, heights[idx]);
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }
    }
  }
}

/**
 * Remove tiny isolated 1-3 tile asphalt islands/stubs left behind after keepout carving.
 */
export function pruneDeadEndRoadStubs(
  biomes: Uint8Array,
  walkGrid: Uint8Array | null,
  gridSize = MAP_SIZE,
  protectedMask: Uint8Array | null = null
): void {
  const N = gridSize * gridSize;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(256);

  for (let i = 0; i < N; i++) {
    if (visited[i] || biomes[i] !== BIOME.ASPHALT) continue;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;
    const comp: number[] = [i];

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % gridSize;
      const cz = (cur - cx) / gridSize;
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL[d][0];
        const nz = cz + CARDINAL[d][1];
        if (nx < 0 || nx >= gridSize || nz < 0 || nz >= gridSize) continue;
        const nIdx = nz * gridSize + nx;
        if (visited[nIdx] || biomes[nIdx] !== BIOME.ASPHALT) continue;
        visited[nIdx] = 1;
        if (comp.length < 16) {
          comp.push(nIdx);
          if (tail < queue.length) queue[tail++] = nIdx;
        } else {
          // Component is large enough to be a real road; stop tracking
          tail = head;
          break;
        }
      }
    }

    if (comp.length <= 4) {
      for (let k = 0; k < comp.length; k++) {
        const idx = comp[k];
        if (protectedMask && protectedMask[idx]) continue;
        if (!walkGrid || walkGrid[idx] === 1) {
          biomes[idx] = BIOME.DIRT;
        }
      }
    }
  }
}

export interface RoadCleanupContext {
  biomes: Uint8Array;
  heights: Float32Array;
  walkGrid: Uint8Array;
  buildGrid: Uint8Array;
  spawns: readonly SpawnPoint[];
  districts: readonly UrbanDistrict[];
  salvageNodes: readonly SalvageNode[];
  starterClusters?: readonly TilePoint[];
  seepNodes?: readonly SeepNode[];
  edgePortals?: readonly MapEdgePortal[];
  tunnels?: readonly MapTunnel[];
  bridges?: readonly MapBridge[];
  worldGraph?: WorldGraph;
  preserveElevation?: boolean;
  gridSize?: number;
}

const OCTO_DIRS: ReadonlyArray<readonly [number, number]> = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

function labelAsphalt8(
  biomes: Uint8Array,
  gridSize: number,
  excludeMask: Uint8Array | null = null
): { compId: Int32Array; compSizes: number[]; compTiles: number[][] } {
  const N = gridSize * gridSize;
  const compId = new Int32Array(N).fill(-1);
  const compSizes: number[] = [];
  const compTiles: number[][] = [];
  const q = new Int32Array(N);

  for (let i = 0; i < N; i++) {
    if (biomes[i] !== BIOME.ASPHALT || compId[i] >= 0 || (excludeMask && excludeMask[i])) continue;
    const cid = compSizes.length;
    let head = 0;
    let tail = 0;
    q[tail++] = i;
    compId[i] = cid;
    const tiles: number[] = [];
    while (head < tail) {
      const cur = q[head++];
      tiles.push(cur);
      const cx = cur % gridSize;
      const cz = (cur - cx) / gridSize;
      for (let d = 0; d < OCTO_DIRS.length; d++) {
        const nx = cx + OCTO_DIRS[d][0];
        const nz = cz + OCTO_DIRS[d][1];
        if (nx < 0 || nx >= gridSize || nz < 0 || nz >= gridSize) continue;
        const nIdx = nz * gridSize + nx;
        if (compId[nIdx] >= 0 || biomes[nIdx] !== BIOME.ASPHALT || (excludeMask && excludeMask[nIdx])) continue;
        compId[nIdx] = cid;
        q[tail++] = nIdx;
      }
    }
    compSizes.push(tiles.length);
    compTiles.push(tiles);
  }
  return { compId, compSizes, compTiles };
}

function findPrimaryRoadCid(
  compId: Int32Array,
  compSizes: readonly number[],
  spawns: readonly SpawnPoint[],
  gridSize: number
): number {
  if (compSizes.length === 0) return -1;
  let primaryCid = -1;
  let bestSize = -1;
  if (spawns.length > 0) {
    const sx = spawns[0].tx;
    const sz = spawns[0].tz;
    const r2 = 13 * 13;
    for (let z = Math.max(0, sz - 13); z <= Math.min(gridSize - 1, sz + 13); z++) {
      for (let x = Math.max(0, sx - 13); x <= Math.min(gridSize - 1, sx + 13); x++) {
        if ((x - sx) * (x - sx) + (z - sz) * (z - sz) > r2) continue;
        const cid = compId[z * gridSize + x];
        if (cid >= 0 && compSizes[cid] > bestSize) {
          bestSize = compSizes[cid];
          primaryCid = cid;
        }
      }
    }
  }
  if (primaryCid < 0) {
    for (let cid = 0; cid < compSizes.length; cid++) {
      if (compSizes[cid] > bestSize) {
        bestSize = compSizes[cid];
        primaryCid = cid;
      }
    }
  }
  return primaryCid;
}

function buildBlockedRoadPaintMask(
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  spawns: readonly SpawnPoint[],
  starterClusters: readonly TilePoint[],
  seepNodes: readonly SeepNode[],
  salvageNodes: readonly SalvageNode[],
  gridSize: number
): Uint8Array {
  const N = gridSize * gridSize;
  const blocked = new Uint8Array(N);
  const isWet = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= gridSize || tz < 0 || tz >= gridSize) return false;
    const b = biomes[tz * gridSize + tx];
    return b === BIOME.WATER || b === BIOME.SEEP;
  };
  for (let tz = 0; tz < gridSize; tz++) {
    for (let tx = 0; tx < gridSize; tx++) {
      const i = tz * gridSize + tx;
      const b = biomes[i];
      if (walkGrid[i] !== 1 || (b !== BIOME.DIRT && b !== BIOME.ASPHALT) || heights[i] < -0.02) {
        blocked[i] = 1;
        continue;
      }
      if (b !== BIOME.ASPHALT) {
        const wetN = isWet(tx, tz - 1) || isWet(tx, tz - 2);
        const wetS = isWet(tx, tz + 1) || isWet(tx, tz + 2);
        const wetE = isWet(tx + 1, tz) || isWet(tx + 2, tz);
        const wetW = isWet(tx - 1, tz) || isWet(tx - 2, tz);
        if ((wetN && wetS) || (wetE && wetW)) {
          blocked[i] = 1;
        }
      }
    }
  }
  const blockDisk = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(gridSize - 1, Math.ceil(cz + r)); z++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(gridSize - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2) {
          blocked[z * gridSize + x] = 1;
        }
      }
    }
  };
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    for (let z = Math.max(0, s.tz - 7); z <= Math.min(gridSize - 1, s.tz + 7); z++) {
      for (let x = Math.max(0, s.tx - 7); x <= Math.min(gridSize - 1, s.tx + 7); x++) {
        blocked[z * gridSize + x] = 1;
      }
    }
  }
  for (let i = 0; i < starterClusters.length; i++) blockDisk(starterClusters[i].tx, starterClusters[i].tz, 4.2);
  for (let i = 0; i < seepNodes.length; i++) blockDisk(seepNodes[i].tx, seepNodes[i].tz, 3.2);
  for (let i = 0; i < salvageNodes.length; i++) blockDisk(salvageNodes[i].tx, salvageNodes[i].tz, 2.2);
  return blocked;
}

function paintApronPath(
  pathIndices: readonly number[],
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  blocked: Uint8Array,
  preserveElevation: boolean,
  gridSize: number
): void {
  const halfWidth = 1.05;
  const r2 = halfWidth * halfWidth;
  const rad = Math.ceil(halfWidth);
  for (let p = 0; p < pathIndices.length; p++) {
    const idx = pathIndices[p];
    const cx = idx % gridSize;
    const cz = (idx - cx) / gridSize;
    for (let dz = -rad; dz <= rad; dz++) {
      const tz = cz + dz;
      if (tz < 2 || tz >= gridSize - 2) continue;
      for (let dx = -rad; dx <= rad; dx++) {
        const tx = cx + dx;
        if (tx < 2 || tx >= gridSize - 2) continue;
        if (dx * dx + dz * dz > r2) continue;
        const nIdx = tz * gridSize + tx;
        if (blocked[nIdx] || walkGrid[nIdx] !== 1) continue;
        const b = biomes[nIdx];
        if (b !== BIOME.DIRT && b !== BIOME.ASPHALT) continue;
        biomes[nIdx] = BIOME.ASPHALT;
        if (!preserveElevation) heights[nIdx] = Math.max(0.08, heights[nIdx]);
        walkGrid[nIdx] = 1;
        buildGrid[nIdx] = 1;
      }
    }
  }
}

function findShortestWalkableLink(
  starts: readonly number[],
  isGoalTile: (idx: number) => boolean,
  blocked: Uint8Array,
  biomes: Uint8Array,
  heights: Float32Array,
  maxSteps: number,
  gridSize: number,
  bounds?: { minX: number; maxX: number; minZ: number; maxZ: number },
  maxStepDh = 0.6
): number[] | null {
  if (starts.length === 0) return null;
  const N = gridSize * gridSize;
  const dist = new Int16Array(N).fill(-1);
  const parent = new Int32Array(N).fill(-1);
  const q: number[] = [];

  for (let i = 0; i < starts.length; i++) {
    const s = starts[i];
    if (dist[s] >= 0) continue;
    dist[s] = 0;
    q.push(s);
  }

  let goal = -1;
  let head = 0;
  while (head < q.length) {
    const cur = q[head++];
    const dCur = dist[cur];
    if (dCur > 0 && isGoalTile(cur)) {
      goal = cur;
      break;
    }
    if (dCur >= maxSteps) continue;
    const cx = cur % gridSize;
    const cz = (cur - cx) / gridSize;
    const hCur = heights[cur];
    for (let d = 0; d < OCTO_DIRS.length; d++) {
      const nx = cx + OCTO_DIRS[d][0];
      const nz = cz + OCTO_DIRS[d][1];
      if (nx < 2 || nx >= gridSize - 2 || nz < 2 || nz >= gridSize - 2) continue;
      if (bounds && (nx < bounds.minX || nx > bounds.maxX || nz < bounds.minZ || nz > bounds.maxZ)) continue;
      const nIdx = nz * gridSize + nx;
      if (dist[nIdx] >= 0) continue;
      const b = biomes[nIdx];
      if (b !== BIOME.ASPHALT && (blocked[nIdx] || b !== BIOME.DIRT)) continue;
      if (maxStepDh > 0 && Math.abs(heights[nIdx] - hCur) > maxStepDh) continue;
      dist[nIdx] = dCur + 1;
      parent[nIdx] = cur;
      q.push(nIdx);
    }
  }

  if (goal < 0) return null;
  const path: number[] = [];
  let cur = goal;
  while (cur >= 0) {
    path.push(cur);
    cur = parent[cur];
  }
  path.reverse();
  return path;
}

/**
 * Connect every base pad (`CONCRETE` +-7) cleanly to arriving highways with a short
 * perimeter apron lane (`+-8..9`) and walkable apron links so bases never isolate
 * road halves or stop 3 tiles short of concrete.
 */
export function connectBasePadsToRoads(
  biomes: Uint8Array,
  heights: Float32Array,
  walkGrid: Uint8Array,
  buildGrid: Uint8Array,
  spawns: readonly SpawnPoint[],
  preserveElevation = false,
  gridSize = MAP_SIZE,
  starterClusters: readonly TilePoint[] = [],
  seepNodes: readonly SeepNode[] = [],
  salvageNodes: readonly SalvageNode[] = []
): void {
  const blocked = buildBlockedRoadPaintMask(
    biomes,
    heights,
    walkGrid,
    spawns,
    starterClusters,
    seepNodes,
    salvageNodes,
    gridSize
  );

  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const apronTiles: number[] = [];
    for (let dz = -9; dz <= 9; dz++) {
      const tz = s.tz + dz;
      if (tz < 2 || tz >= gridSize - 2) continue;
      for (let dx = -9; dx <= 9; dx++) {
        const tx = s.tx + dx;
        if (tx < 2 || tx >= gridSize - 2) continue;
        const dCheb = Math.max(Math.abs(dx), Math.abs(dz));
        if (dCheb !== 8 && dCheb !== 9) continue;
        const idx = tz * gridSize + tx;
        if (blocked[idx] || walkGrid[idx] !== 1) continue;
        const b = biomes[idx];
        if (b !== BIOME.DIRT && b !== BIOME.ASPHALT) continue;
        biomes[idx] = BIOME.ASPHALT;
        if (!preserveElevation) heights[idx] = Math.max(0.08, heights[idx]);
        walkGrid[idx] = 1;
        buildGrid[idx] = 1;
        apronTiles.push(idx);
      }
    }
    if (apronTiles.length === 0) continue;

    // Connect any distinct ASPHALT component within 28 tiles of this spawn directly to its apron lane.
    const { compId } = labelAsphalt8(biomes, gridSize);
    const apronCids = new Set<number>();
    for (let k = 0; k < apronTiles.length; k++) {
      const cid = compId[apronTiles[k]];
      if (cid >= 0) apronCids.add(cid);
    }

    const nearbyCids = new Set<number>();
    const maxR = 28;
    const r2 = maxR * maxR;
    for (let z = Math.max(2, s.tz - maxR); z <= Math.min(gridSize - 3, s.tz + maxR); z++) {
      for (let x = Math.max(2, s.tx - maxR); x <= Math.min(gridSize - 3, s.tx + maxR); x++) {
        if ((x - s.tx) * (x - s.tx) + (z - s.tz) * (z - s.tz) > r2) continue;
        const cid = compId[z * gridSize + x];
        if (cid >= 0 && !apronCids.has(cid)) {
          nearbyCids.add(cid);
        }
      }
    }

    const sortedCids = [...nearbyCids].sort((a, b) => a - b);
    const bounds = {
      minX: Math.max(2, s.tx - 32),
      maxX: Math.min(gridSize - 3, s.tx + 32),
      minZ: Math.max(2, s.tz - 32),
      maxZ: Math.min(gridSize - 3, s.tz + 32),
    };
    for (let c = 0; c < sortedCids.length; c++) {
      const targetCid = sortedCids[c];
      const path =
        findShortestWalkableLink(
          apronTiles,
          (idx) => compId[idx] === targetCid,
          blocked,
          biomes,
          heights,
          34,
          gridSize,
          bounds,
          0.6
        ) ??
        findShortestWalkableLink(
          apronTiles,
          (idx) => compId[idx] === targetCid,
          blocked,
          biomes,
          heights,
          34,
          gridSize,
          bounds,
          0
        );
      if (path) {
        paintApronPath(path, biomes, heights, walkGrid, buildGrid, blocked, preserveElevation, gridSize);
      }
    }

    // Link cardinal side road exits (10..15 tiles out) directly across base-edge ramps onto the apron
    // so multi-exit bases (e.g. rustbasin plateaus) never leave a dirt gap on a narrow exit ramp.
    const exitBounds = {
      minX: Math.max(2, s.tx - 16),
      maxX: Math.min(gridSize - 3, s.tx + 16),
      minZ: Math.max(2, s.tz - 16),
      maxZ: Math.min(gridSize - 3, s.tz + 16),
    };
    const dirs: ReadonlyArray<[number, number]> = [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ];
    for (let dir = 0; dir < dirs.length; dir++) {
      const [ux, uz] = dirs[dir];
      const localApron: number[] = [];
      for (let k = 0; k < apronTiles.length; k++) {
        const idx = apronTiles[k];
        const dx = (idx % gridSize) - s.tx;
        const dz = (idx - (idx % gridSize)) / gridSize - s.tz;
        if (dx * ux + dz * uz >= 7 && Math.abs(dx * -uz + dz * ux) <= 5) {
          localApron.push(idx);
        }
      }
      if (localApron.length === 0) continue;
      const targetIdxSet = new Set<number>();
      for (let d = 10; d <= 15; d++) {
        for (let off = -5; off <= 5; off++) {
          const tx = s.tx + ux * d - uz * off;
          const tz = s.tz + uz * d + ux * off;
          if (tx < 2 || tx >= gridSize - 2 || tz < 2 || tz >= gridSize - 2) continue;
          const idx = tz * gridSize + tx;
          if (biomes[idx] === BIOME.ASPHALT) targetIdxSet.add(idx);
        }
      }
      if (targetIdxSet.size === 0) continue;
      const connectedLocally = findShortestWalkableLink(
        localApron,
        (idx) => targetIdxSet.has(idx),
        blocked,
        biomes,
        heights,
        10,
        gridSize,
        exitBounds,
        0.6
      );
      if (connectedLocally) {
        let hasDirtStep = false;
        for (let p = 0; p < connectedLocally.length; p++) {
          if (biomes[connectedLocally[p]] !== BIOME.ASPHALT) {
            hasDirtStep = true;
            break;
          }
        }
        if (hasDirtStep) {
          paintApronPath(connectedLocally, biomes, heights, walkGrid, buildGrid, blocked, preserveElevation, gridSize);
        }
      }
    }
  }
}

/**
 * Reconcile all disconnected orphan asphalt islands and unexplained coarse road dead-ends:
 * 1) Reconnect place-bound / substantial asphalt islands on walkable land, else revert leftover islands to DIRT.
 * 2) Extend dead-ends that stop just short of a place/road, or peel unexplained dead-end branches back to their last junction.
 */
export function reconcileRoadEndsAndFragments(ctx: RoadCleanupContext): void {
  const gridSize = ctx.gridSize ?? MAP_SIZE;
  const {
    biomes,
    heights,
    walkGrid,
    buildGrid,
    spawns,
    districts,
    salvageNodes,
    starterClusters = [],
    seepNodes = [],
    edgePortals = [],
    tunnels = [],
    bridges = [],
    worldGraph,
    preserveElevation = false,
  } = ctx;

  const N = gridSize * gridSize;
  const blocked = buildBlockedRoadPaintMask(
    biomes,
    heights,
    walkGrid,
    spawns,
    starterClusters,
    seepNodes,
    salvageNodes,
    gridSize
  );

  // Collect crossing endpoints (bridges, viaducts, tunnels) from worldGraph + tunnels
  const crossingPts: Array<{ tx: number; tz: number }> = [];
  const protectedMask = new Uint8Array(N);
  const markProtected = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(gridSize - 1, Math.ceil(cz + r)); z++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(gridSize - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2) {
          protectedMask[z * gridSize + x] = 1;
        }
      }
    }
  };

  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    for (let z = Math.max(0, s.tz - 9); z <= Math.min(gridSize - 1, s.tz + 9); z++) {
      for (let x = Math.max(0, s.tx - 9); x <= Math.min(gridSize - 1, s.tx + 9); x++) {
        protectedMask[z * gridSize + x] = 1;
      }
    }
  }
  for (let i = 0; i < tunnels.length; i++) {
    const t = tunnels[i];
    crossingPts.push({ tx: t.ax, tz: t.az }, { tx: t.bx, tz: t.bz }, { tx: t.cx, tz: t.cz });
    markProtected(t.cx, t.cz, 4);
  }
  for (let i = 0; i < edgePortals.length; i++) {
    markProtected(edgePortals[i].tx, edgePortals[i].tz, 2.0);
  }
  const bridgeCovered = new Uint8Array(N);
  const markBridgeCov = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(gridSize - 1, Math.ceil(cz + r)); z++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(gridSize - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2) {
          bridgeCovered[z * gridSize + x] = 1;
          protectedMask[z * gridSize + x] = 1;
        }
      }
    }
  };
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    crossingPts.push({ tx: br.tx, tz: br.tz });
    if (br.ax !== undefined && br.az !== undefined) crossingPts.push({ tx: br.ax, tz: br.az });
    if (br.bx !== undefined && br.bz !== undefined) crossingPts.push({ tx: br.bx, tz: br.bz });
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) markBridgeCov(br.tiles[j].tx, br.tiles[j].tz, 2.5);
    }
    if (br.ax !== undefined && br.az !== undefined && br.bx !== undefined && br.bz !== undefined) {
      const steps = Math.max(4, Math.ceil(Math.hypot(br.bx - br.ax, br.bz - br.az)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        markBridgeCov(br.ax + (br.bx - br.ax) * t, br.az + (br.bz - br.az) * t, 2.5);
      }
    }
  }
  if (worldGraph) {
    for (let i = 0; i < worldGraph.links.length; i++) {
      const link = worldGraph.links[i];
      for (let j = 0; j < link.crossings.length; j++) {
        const cr = link.crossings[j];
        if (cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct' || cr.kind === 'tunnel') {
          const ax = cr.a[0];
          const az = cr.a[1];
          const bx = cr.b[0];
          const bz = cr.b[1];
          crossingPts.push({ tx: ax, tz: az }, { tx: bx, tz: bz });
          const steps = Math.max(4, Math.ceil(Math.hypot(bx - ax, bz - az) * 1.5));
          for (let s = 0; s <= steps; s++) {
            const frac = s / steps;
            const px = ax + (bx - ax) * frac;
            const pz = az + (bz - az) * frac;
            markProtected(px, pz, 2.5);
            if (bridges.length === 0 && (cr.kind === 'bridge' || cr.kind === 'causeway')) {
              markBridgeCov(px, pz, 2.5);
            }
          }
        }
      }
    }
  }

  // Never leave bare ASPHALT pinched between WATER/SEEP outside bridge decks.
  const isWetTile = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= gridSize || tz < 0 || tz >= gridSize) return false;
    const b = biomes[tz * gridSize + tx];
    return b === BIOME.WATER || b === BIOME.SEEP;
  };
  for (let tz = 2; tz < gridSize - 2; tz++) {
    for (let tx = 2; tx < gridSize - 2; tx++) {
      const idx = tz * gridSize + tx;
      if (biomes[idx] !== BIOME.ASPHALT || bridgeCovered[idx] || walkGrid[idx] !== 1) continue;
      const wetN = isWetTile(tx, tz - 1) || isWetTile(tx, tz - 2);
      const wetS = isWetTile(tx, tz + 1) || isWetTile(tx, tz + 2);
      const wetE = isWetTile(tx + 1, tz) || isWetTile(tx + 2, tz);
      const wetW = isWetTile(tx - 1, tz) || isWetTile(tx - 2, tz);
      if ((wetN && wetS) || (wetE && wetW)) {
        biomes[idx] = BIOME.DIRT;
      }
    }
  }

  const isNearPlace = (tx: number, tz: number, margin = 0): boolean => {
    for (let i = 0; i < spawns.length; i++) {
      if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 16 + margin) return true;
    }
    for (let i = 0; i < districts.length; i++) {
      if (Math.hypot(tx - districts[i].cx, tz - districts[i].cz) <= districts[i].radius + 5 + margin) return true;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 7 + margin) return true;
    }
    for (let i = 0; i < edgePortals.length; i++) {
      if (Math.hypot(tx - edgePortals[i].tx, tz - edgePortals[i].tz) <= 8 + margin) return true;
    }
    for (let i = 0; i < crossingPts.length; i++) {
      if (Math.hypot(tx - crossingPts[i].tx, tz - crossingPts[i].tz) <= 8 + margin) return true;
    }
    return false;
  };

  for (let outer = 0; outer < 6; outer++) {
    // Pass 1: Iteratively peel unexplained coarse 6x6 road dead-ends back to their last junction or valid place.
    const cellSize = 6;
    const cw = Math.ceil(gridSize / cellSize);
    for (let iter = 0; iter < 24; iter++) {
      const coarse = new Uint8Array(cw * cw);
      for (let tz = 0; tz < gridSize; tz++) {
        const gz = Math.floor(tz / cellSize);
        const row = tz * gridSize;
        for (let tx = 0; tx < gridSize; tx++) {
          if (biomes[row + tx] === BIOME.ASPHALT) {
            coarse[gz * cw + Math.floor(tx / cellSize)] = 1;
          }
        }
      }

      const deadCells: Array<{ gx: number; gz: number }> = [];
      for (let gz = 0; gz < cw; gz++) {
        for (let gx = 0; gx < cw; gx++) {
          if (!coarse[gz * cw + gx]) continue;
          let nb = 0;
          for (let d = 0; d < OCTO_DIRS.length; d++) {
            const nx = gx + OCTO_DIRS[d][0];
            const nz = gz + OCTO_DIRS[d][1];
            if (nx >= 0 && nx < cw && nz >= 0 && nz < cw && coarse[nz * cw + nx]) nb++;
          }
          if (nb <= 1) {
            const centerTx = gx * cellSize + cellSize * 0.5;
            const centerTz = gz * cellSize + cellSize * 0.5;
            if (!isNearPlace(centerTx, centerTz, 0)) {
              deadCells.push({ gx, gz });
            }
          }
        }
      }

      if (deadCells.length === 0) break;

      let trimmedAny = false;
      for (let dc = 0; dc < deadCells.length; dc++) {
        const { gx, gz } = deadCells[dc];
        const x0 = gx * cellSize;
        const x1 = Math.min(gridSize, x0 + cellSize);
        const z0 = gz * cellSize;
        const z1 = Math.min(gridSize, z0 + cellSize);
        for (let tz = z0; tz < z1; tz++) {
          for (let tx = x0; tx < x1; tx++) {
            const idx = tz * gridSize + tx;
            if (biomes[idx] !== BIOME.ASPHALT || protectedMask[idx]) continue;
            if (walkGrid[idx] === 1) {
              biomes[idx] = BIOME.DIRT;
              trimmedAny = true;
            }
          }
        }
      }
      if (!trimmedAny) break;
    }

    cleanAsphaltArtifacts(biomes, walkGrid, gridSize, protectedMask);
    pruneDeadEndRoadStubs(biomes, walkGrid, gridSize, protectedMask);

    let healedBridgeSide = false;
    if (bridges.length > 0) {
      // Heal short walkable breaks on bridge approaches after trimming so neither bridge side is stranded.
      const nonBridge = labelAsphalt8(biomes, gridSize, bridgeCovered);
      if (nonBridge.compSizes.length > 1) {
        const reachesPlace = new Uint8Array(nonBridge.compSizes.length);
        const markCidsNear = (cx: number, cz: number, r: number): void => {
          const r2 = r * r;
          for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(gridSize - 1, Math.ceil(cz + r)); z++) {
            for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(gridSize - 1, Math.ceil(cx + r)); x++) {
              if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > r2) continue;
              const cid = nonBridge.compId[z * gridSize + x];
              if (cid >= 0) reachesPlace[cid] = 1;
            }
          }
        };
        for (let i = 0; i < spawns.length; i++) markCidsNear(spawns[i].tx, spawns[i].tz, 13);
        for (let i = 0; i < districts.length; i++)
          markCidsNear(districts[i].cx, districts[i].cz, districts[i].radius + 2);
        for (let i = 0; i < edgePortals.length; i++) markCidsNear(edgePortals[i].tx, edgePortals[i].tz, 6);
        for (let i = 0; i < tunnels.length; i++) {
          markCidsNear(tunnels[i].ax, tunnels[i].az, 6);
          markCidsNear(tunnels[i].bx, tunnels[i].bz, 6);
        }
        if (worldGraph) {
          for (let i = 0; i < worldGraph.places.length; i++) {
            const p = worldGraph.places[i];
            if (p.kind === 'portal' || p.kind === 'scene') markCidsNear(p.tx, p.tz, 6);
          }
        }
        for (let cid = 0; cid < nonBridge.compSizes.length; cid++) {
          if (reachesPlace[cid]) continue;
          const path =
            findShortestWalkableLink(
              nonBridge.compTiles[cid],
              (idx) => {
                const tCid = nonBridge.compId[idx];
                return tCid >= 0 && reachesPlace[tCid] === 1;
              },
              blocked,
              biomes,
              heights,
              20,
              gridSize
            ) ??
            findShortestWalkableLink(
              nonBridge.compTiles[cid],
              (idx) => {
                const tCid = nonBridge.compId[idx];
                return tCid >= 0 && reachesPlace[tCid] === 1;
              },
              blocked,
              biomes,
              heights,
              20,
              gridSize,
              undefined,
              0
            );
          if (path) {
            paintApronPath(path, biomes, heights, walkGrid, buildGrid, blocked, preserveElevation, gridSize);
            reachesPlace[cid] = 1;
            healedBridgeSide = true;
          }
        }
      }
    }

    // Pass 2: Reconnect important secondary ASPHALT components, then clear remaining orphans.
    const labeled = labelAsphalt8(biomes, gridSize);
    const primaryCid = findPrimaryRoadCid(labeled.compId, labeled.compSizes, spawns, gridSize);
    let clearedOrphan = false;
    if (primaryCid >= 0 && labeled.compSizes.length > 1) {
      const mergedCids = new Uint8Array(labeled.compSizes.length);
      mergedCids[primaryCid] = 1;
      const order = labeled.compSizes
        .map((sz, cid) => ({ sz, cid }))
        .filter((e) => e.cid !== primaryCid)
        .sort((a, b) => b.sz - a.sz || a.cid - b.cid);

      for (let k = 0; k < order.length; k++) {
        const { sz, cid } = order[k];
        const tiles = labeled.compTiles[cid];
        const nearPlace = tiles.some((idx) => {
          const tx = idx % gridSize;
          const tz = (idx - tx) / gridSize;
          return isNearPlace(tx, tz, -1);
        });
        if (!nearPlace && sz < 24) continue;

        const path =
          findShortestWalkableLink(
            tiles,
            (idx) => {
              const tCid = labeled.compId[idx];
              return tCid >= 0 && mergedCids[tCid] === 1;
            },
            blocked,
            biomes,
            heights,
            28,
            gridSize
          ) ??
          findShortestWalkableLink(
            tiles,
            (idx) => {
              const tCid = labeled.compId[idx];
              return tCid >= 0 && mergedCids[tCid] === 1;
            },
            blocked,
            biomes,
            heights,
            28,
            gridSize,
            undefined,
            0
          );
        if (path) {
          paintApronPath(path, biomes, heights, walkGrid, buildGrid, blocked, preserveElevation, gridSize);
          mergedCids[cid] = 1;
        }
      }

      // Remove any still-disconnected ASPHALT fragments so orphanAsphaltFragments drops cleanly to 0.
      const afterRelink = labelAsphalt8(biomes, gridSize);
      const keepCid = findPrimaryRoadCid(afterRelink.compId, afterRelink.compSizes, spawns, gridSize);
      for (let cid = 0; cid < afterRelink.compTiles.length; cid++) {
        if (cid === keepCid) continue;
        const tiles = afterRelink.compTiles[cid];
        for (let t = 0; t < tiles.length; t++) {
          const idx = tiles[t];
          if (walkGrid[idx] === 1) {
            biomes[idx] = BIOME.DIRT;
            clearedOrphan = true;
          }
        }
      }
    }

    if (!clearedOrphan && !healedBridgeSide) {
      const compCount =
        labeled.compSizes.length <= 1 ? labeled.compSizes.length : labelAsphalt8(biomes, gridSize).compSizes.length;
      if (compCount <= 1) {
        let remainingEnds = 0;
        const cw2 = Math.ceil(gridSize / 6);
        const c2 = new Uint8Array(cw2 * cw2);
        for (let tz = 0; tz < gridSize; tz++) {
          const gz = Math.floor(tz / 6);
          for (let tx = 0; tx < gridSize; tx++) {
            if (biomes[tz * gridSize + tx] === BIOME.ASPHALT) c2[gz * cw2 + Math.floor(tx / 6)] = 1;
          }
        }
        for (let gz = 0; gz < cw2 && remainingEnds === 0; gz++) {
          for (let gx = 0; gx < cw2 && remainingEnds === 0; gx++) {
            if (!c2[gz * cw2 + gx]) continue;
            let nb = 0;
            for (let d = 0; d < OCTO_DIRS.length; d++) {
              const nx = gx + OCTO_DIRS[d][0];
              const nz = gz + OCTO_DIRS[d][1];
              if (nx >= 0 && nx < cw2 && nz >= 0 && nz < cw2 && c2[nz * cw2 + nx]) nb++;
            }
            if (nb <= 1 && !isNearPlace(gx * 6 + 3, gz * 6 + 3, 0)) {
              remainingEnds++;
            }
          }
        }
        if (remainingEnds === 0) break;
      }
    }
  }
}

/**
 * Detect perimeter highway exits near map borders so Phase 2 can frame them with
 * sector-edge blast tunnel portals and ambient traffic can enter/exit cleanly.
 */
export function detectMapEdgePortals(biomes: Uint8Array, walkGrid: Uint8Array, gridSize = MAP_SIZE): MapEdgePortal[] {
  const portals: MapEdgePortal[] = [];
  const edgePad = 5;
  const labels = ['SECTOR 01 EXPRESSWAY', 'SECTOR 05 FREIGHTWAY', 'OUTER BELTWAY NORTH', 'MEGAPLEX ARTERIAL'];

  const tryPush = (tx: number, tz: number, yaw: number): void => {
    const idx = tz * gridSize + tx;
    if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) return;
    for (let i = 0; i < portals.length; i++) {
      if (Math.hypot(portals[i].tx - tx, portals[i].tz - tz) < 18) return;
    }
    portals.push({
      id: `edge_portal_${portals.length}`,
      tx,
      tz,
      x: (tx + 0.5) * TILE_SIZE,
      z: (tz + 0.5) * TILE_SIZE,
      yaw,
      label: labels[portals.length % labels.length],
    });
  };

  for (let t = edgePad; t < gridSize - edgePad; t++) {
    tryPush(t, edgePad, 0);
    tryPush(t, gridSize - 1 - edgePad, Math.PI);
    tryPush(edgePad, t, Math.PI * 0.5);
    tryPush(gridSize - 1 - edgePad, t, -Math.PI * 0.5);
  }
  return portals;
}
