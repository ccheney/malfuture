/**
 * District-first inter-city highway routing, terrain-cost A* pathing,
 * automatic water-crossing bridge detection, cliff-bore tunnel portals,
 * district-scoped street grids, and dead-end road stub cleanup.
 */

import { MAP_SIZE, TILE_SIZE, clamp, SeededRNG } from '../../engine/math.js';
import {
  BIOME,
  isInsideSpawnBuildZone,
  type MapEdgePortal,
  type MapTunnel,
  type SalvageNode,
  type SeepNode,
  type SpawnPoint,
  type TilePoint,
  type UrbanDistrict,
} from './constants.js';
import {
  inspectPolylineAndStampCrossings,
  precomputeCrossingCandidates,
  segmentTouchesObstacle,
  type CrossingCandidate,
} from './crossings.js';
import {
  addLink,
  addPlace,
  createWorldGraph,
  distanceToPath,
  registerBaseAndDistrictPlaces,
  type Crossing,
  type LinkClass,
  type Place,
  type WorldGraph,
} from './worldGraph.js';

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
}

export interface HighwayRouterResult {
  autoBridges: Array<[number, number, number, number, number]>;
  tunnels: MapTunnel[];
  edgePortals: MapEdgePortal[];
  highwayPolylines: Array<Array<[number, number]>>;
  worldGraph: WorldGraph;
  routerNodeExpansions: number;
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
  } = input;

  const routerRng = new SeededRNG(((seed >>> 0) ^ 0x2c9277b5) >>> 0);
  const autoBridges: Array<[number, number, number, number, number]> = [];
  const tunnels: MapTunnel[] = [];
  const highwayPolylines: Array<Array<[number, number]>> = [];
  const worldGraph = input.worldGraph || createWorldGraph();
  const { basePlaces, districtPlaces } = registerBaseAndDistrictPlaces(worldGraph, spawns, districts);
  const hubPlaces: Place[] = [...basePlaces, ...districtPlaces];
  const hubNodes: HubNode[] = hubPlaces.map((p) => ({
    tx: p.tx,
    tz: p.tz,
    isSpawn: p.kind === 'base',
  }));
  let routerNodeExpansions = 0;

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

  type PathMode = 'highway' | 'arterial' | 'portal' | 'track';

  const crossingCandidateCache = new Map<string, Map<number, CrossingCandidate[]>>();
  const getCrossingCandidates = (mode: PathMode, maxBridgeSpan: number): Map<number, CrossingCandidate[]> => {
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

  const sampleCellCost = (
    gx: number,
    gz: number,
    mode: PathMode
  ): { cost: number; isWater: boolean; isCliff: boolean } => {
    const tx = clamp(gx * cellStep + 2, 2, gridSize - 3);
    const tz = clamp(gz * cellStep + 2, 2, gridSize - 3);
    const idx = tz * gridSize + tx;
    const b = biomes[idx];
    if (fineKeepout[idx]) {
      return { cost: mode === 'track' ? 200 : 3200, isWater: false, isCliff: false };
    }
    if (b === BIOME.ASPHALT) {
      // Loop arterials should actually create a bypass instead of tracing a 1.5x+ MST detour on existing asphalt
      return { cost: mode === 'arterial' ? 95 : 25, isWater: false, isCliff: false };
    }
    if (b === BIOME.WATER || b === BIOME.SEEP) {
      return { cost: mode === 'track' ? 2600 : mode === 'portal' ? 1800 : 550, isWater: true, isCliff: false };
    }
    if (b === BIOME.CLIFF) {
      return { cost: mode === 'track' ? 2600 : mode === 'portal' ? 1800 : 750, isWater: false, isCliff: true };
    }
    if (b === BIOME.MARSH) return { cost: 220, isWater: false, isCliff: false };
    if (b === BIOME.FORD) return { cost: 150, isWater: false, isCliff: false };
    return { cost: 100, isWater: false, isCliff: false };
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
    const [sx, sz] = snapDryCoarseCell(rawSx, rawSz, mode);
    const [ex, ez] = mode === 'track' ? [rawEx, rawEz] : snapDryCoarseCell(rawEx, rawEz, mode);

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
      routerNodeExpansions++;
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
        if ((info.isWater || info.isCliff) && !isTrackGoal) continue;

        const nTx = clamp(nx * cellStep + 2, 2, gridSize - 3);
        const nTz = clamp(nz * cellStep + 2, 2, gridSize - 3);
        if (!isTrackGoal && mode !== 'track' && segmentTouchesObstacle(cTx, cTz, nTx, nTz, biomes, gridSize)) {
          continue;
        }

        const nh = heights[nTz * gridSize + nTx];
        const slopePen = !info.isWater && !info.isCliff ? Math.round(Math.max(0, Math.abs(nh - ch) - 0.35) * 600) : 0;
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

  // 1. Inter-settlement MST + detour-ratio arterial loop links
  const plannedEdges = planDistrictRoadEdges(hubNodes);
  for (let p = 0; p < plannedEdges.length; p++) {
    const edge = plannedEdges[p];
    const a = hubPlaces[edge.fromIdx];
    const b = hubPlaces[edge.toIdx];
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

  // 2. Map-edge portals: preserve valid pre-painted edge portals and route 2..4 perimeter portals
  const edgePad = 5;
  const portalLabels = ['SECTOR 01 EXPRESSWAY', 'SECTOR 05 FREIGHTWAY', 'OUTER BELTWAY NORTH', 'MEGAPLEX ARTERIAL'];
  const existingPortals = detectMapEdgePortals(biomes, walkGrid, gridSize).slice(0, 4);
  const edgePortals: MapEdgePortal[] = [];
  const portalOwnerIds = new Set<number>();

  for (let i = 0; i < existingPortals.length; i++) {
    const ep = existingPortals[i];
    if (isInsideSpawnBuildZone(ep.tx, ep.tz, spawns)) continue;
    const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label || ep.id);
    edgePortals.push(ep);
    if (hubPlaces.length > 0) {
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
      let hasNearbyLink = false;
      for (let li = 0; li < worldGraph.links.length; li++) {
        if (distanceToPath(ep.tx, ep.tz, worldGraph.links[li].path) <= 6) {
          hasNearbyLink = true;
          break;
        }
      }
      if (!hasNearbyLink) {
        const rawP = findCoarsePath(nearest.tx, nearest.tz, ep.tx, ep.tz, 'portal');
        const pPts =
          rawP && rawP.length >= 2
            ? simplifyPolyline(rawP)
            : [[nearest.tx, nearest.tz] as [number, number], [ep.tx, ep.tz] as [number, number]];
        const stamped = inspectAndPaintRoad(pPts, {
          linkClass: 'portal',
          allowBridges: true,
          allowTunnels: true,
          paintAsphalt: !!rawP,
          halfWidth: 1.35,
        });
        addLink(worldGraph, 'highway', nearest.id, portalPlace.id, pPts, stamped.crossings, 'intact');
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
        crossingCandidateCache.clear();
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

      const label = portalLabels[edgePortals.length % portalLabels.length];
      const ep: MapEdgePortal = {
        id: `edge_portal_${edgePortals.length}`,
        tx: bestCand.tx,
        tz: bestCand.tz,
        x: (bestCand.tx + 0.5) * TILE_SIZE,
        z: (bestCand.tz + 0.5) * TILE_SIZE,
        yaw: bestCand.yaw,
        label,
      };
      edgePortals.push(ep);
      const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label);
      addLink(worldGraph, 'highway', bestCand.hub.id, portalPlace.id, portalPts, portalCrossings, 'intact');
    }
  }

  // 3. Register resource places (salvage relays + seep clusters) and route non-paving 'track' links (Decision 4)
  if (hubPlaces.length > 0) {
    const resourceSpecs: Array<{ tx: number; tz: number; name: string }> = [];
    for (let i = 0; i < salvageNodes.length; i++) {
      resourceSpecs.push({ tx: salvageNodes[i].tx, tz: salvageNodes[i].tz, name: `Salvage Relay ${i + 1}` });
    }
    for (let i = 0; i < seepNodes.length; i++) {
      const isVoltaic = (seepNodes[i].variant ?? 0) >= 2;
      resourceSpecs.push({
        tx: seepNodes[i].tx,
        tz: seepNodes[i].tz,
        name: isVoltaic ? `Starfire Cluster ${i + 1}` : `Vitrix Vein ${i + 1}`,
      });
    }

    for (let i = 0; i < resourceSpecs.length; i++) {
      const rs = resourceSpecs[i];
      const resPlace = addPlace(worldGraph, 'resource', rs.tx, rs.tz, rs.name);
      let nearestHub = hubPlaces[0];
      let bestD = Infinity;
      for (let hi = 0; hi < hubPlaces.length; hi++) {
        const d = Math.hypot(hubPlaces[hi].tx - rs.tx, hubPlaces[hi].tz - rs.tz);
        if (d < bestD) {
          bestD = d;
          nearestHub = hubPlaces[hi];
        }
      }
      const rawTrack = findCoarsePath(nearestHub.tx, nearestHub.tz, resPlace.tx, resPlace.tz, 'track');
      const trackPts =
        rawTrack && rawTrack.length >= 2
          ? simplifyPolyline(rawTrack)
          : [[nearestHub.tx, nearestHub.tz] as [number, number], [resPlace.tx, resPlace.tz] as [number, number]];
      const trackStamped = inspectAndPaintRoad(trackPts, {
        linkClass: 'track',
        allowBridges: false,
        allowTunnels: false,
        paintAsphalt: false,
      });
      addLink(worldGraph, 'track', nearestHub.id, resPlace.id, trackPts, trackStamped.crossings, 'intact');
    }
  }

  return {
    autoBridges,
    tunnels,
    edgePortals,
    highwayPolylines,
    worldGraph,
    routerNodeExpansions,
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
export function pruneDeadEndRoadStubs(biomes: Uint8Array, walkGrid: Uint8Array | null, gridSize = MAP_SIZE): void {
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
        if (!walkGrid || walkGrid[idx] === 1) {
          biomes[idx] = BIOME.DIRT;
        }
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
