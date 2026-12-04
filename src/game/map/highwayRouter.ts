/**
 * District-first inter-city highway routing, terrain-cost A* pathing,
 * automatic water-crossing bridge detection, cliff-bore tunnel portals,
 * district-scoped street grids, and dead-end road stub cleanup.
 */

import { MAP_SIZE, TILE_SIZE, clamp } from '../../engine/math.js';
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
import { paintAsphaltPolyline } from './roadsAndUrban.js';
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
  spawns: readonly SpawnPoint[];
  districts: readonly UrbanDistrict[];
  seepNodes: readonly SeepNode[];
  salvageNodes: readonly SalvageNode[];
  starterClusters?: readonly TilePoint[];
  roadHeight?: number | null;
  gridSize?: number;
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

const OCTO: ReadonlyArray<readonly [number, number, number]> = [
  [1, 0, 1.0],
  [-1, 0, 1.0],
  [0, 1, 1.0],
  [0, -1, 1.0],
  [1, 1, Math.SQRT2],
  [1, -1, Math.SQRT2],
  [-1, 1, Math.SQRT2],
  [-1, -1, Math.SQRT2],
];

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

  // Prim's MST
  const inTree = new Uint8Array(n);
  inTree[0] = 1;
  const edges: PlannedGraphEdge[] = [];
  const edgeSet = new Set<string>();
  const addEdge = (a: number, b: number, cls: LinkClass): void => {
    const lo = Math.min(a, b);
    const hi = Math.max(a, b);
    const key = `${lo}:${hi}`;
    if (edgeSet.has(key)) return;
    edgeSet.add(key);
    edges.push({ fromIdx: lo, toIdx: hi, cls });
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

  // Add up to 2 Gabriel-graph chords to create tactical highway loops without clutter
  const gabrielCandidates: Array<{ u: number; v: number; d: number }> = [];
  for (let u = 0; u < n; u++) {
    for (let v = u + 1; v < n; v++) {
      if (edgeSet.has(`${u}:${v}`)) continue;
      const d = distMat[u * n + v];
      if (d < 22 || d > 115) continue;
      const mx = (nodes[u].tx + nodes[v].tx) * 0.5;
      const mz = (nodes[u].tz + nodes[v].tz) * 0.5;
      const r2 = d * 0.5 * (d * 0.5) * 0.92;
      let clear = true;
      for (let w = 0; w < n; w++) {
        if (w === u || w === v) continue;
        const dw2 = (nodes[w].tx - mx) ** 2 + (nodes[w].tz - mz) ** 2;
        if (dw2 < r2) {
          clear = false;
          break;
        }
      }
      if (clear) gabrielCandidates.push({ u, v, d });
    }
  }
  gabrielCandidates.sort((a, b) => a.d - b.d);
  for (let i = 0; i < Math.min(2, gabrielCandidates.length); i++) {
    addEdge(gabrielCandidates[i].u, gabrielCandidates[i].v, 'arterial');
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
    spawns,
    districts,
    seepNodes,
    salvageNodes,
    starterClusters = [],
    roadHeight = null,
    gridSize = MAP_SIZE,
  } = input;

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

  const registerPortalsInGraph = (portals: readonly MapEdgePortal[]): void => {
    for (let i = 0; i < portals.length; i++) {
      const ep = portals[i];
      const portalPlace = addPlace(worldGraph, 'portal', ep.tx, ep.tz, ep.label || ep.id);
      if (hubPlaces.length === 0) continue;
      let hasNearbyLink = false;
      for (let li = 0; li < worldGraph.links.length; li++) {
        if (distanceToPath(ep.tx, ep.tz, worldGraph.links[li].path) <= 6) {
          hasNearbyLink = true;
          break;
        }
      }
      if (!hasNearbyLink) {
        let nearest = hubPlaces[0];
        let bestD = Infinity;
        for (let hi = 0; hi < hubPlaces.length; hi++) {
          const hp = hubPlaces[hi];
          const d = Math.hypot(hp.tx - ep.tx, hp.tz - ep.tz);
          if (d < bestD) {
            bestD = d;
            nearest = hp;
          }
        }
        addLink(
          worldGraph,
          'highway',
          nearest.id,
          portalPlace.id,
          [
            [nearest.tx, nearest.tz],
            [portalPlace.tx, portalPlace.tz],
          ],
          [],
          'intact'
        );
      }
    }
  };

  const plannedEdges = planDistrictRoadEdges(hubNodes);
  if (plannedEdges.length === 0) {
    const edgePortals = detectMapEdgePortals(biomes, walkGrid, gridSize);
    registerPortalsInGraph(edgePortals);
    return {
      autoBridges,
      tunnels,
      edgePortals,
      highwayPolylines,
      worldGraph,
      routerNodeExpansions,
    };
  }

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

  const gScore = new Float32Array(cN);
  const fScore = new Float32Array(cN);
  const cameFrom = new Int32Array(cN);
  const state = new Uint8Array(cN); // 0=unvisited, 1=open, 2=closed

  const sampleCellCost = (gx: number, gz: number): { cost: number; isWater: boolean; isCliff: boolean } => {
    const tx = clamp(gx * cellStep + 2, 2, gridSize - 3);
    const tz = clamp(gz * cellStep + 2, 2, gridSize - 3);
    const idx = tz * gridSize + tx;
    const b = biomes[idx];
    if (fineKeepout[idx]) return { cost: 32.0, isWater: false, isCliff: false };
    if (b === BIOME.ASPHALT) return { cost: 0.25, isWater: false, isCliff: false };
    if (b === BIOME.WATER || b === BIOME.SEEP) return { cost: 5.5, isWater: true, isCliff: false };
    if (b === BIOME.CLIFF) return { cost: 7.5, isWater: false, isCliff: true };
    if (b === BIOME.MARSH) return { cost: 2.2, isWater: false, isCliff: false };
    if (b === BIOME.FORD) return { cost: 1.5, isWater: false, isCliff: false };
    return { cost: 1.0, isWater: false, isCliff: false };
  };

  const findCoarsePath = (ax: number, az: number, bx: number, bz: number): Array<[number, number]> | null => {
    const sx = clamp(Math.floor(ax / cellStep), 1, cw - 2);
    const sz = clamp(Math.floor(az / cellStep), 1, cw - 2);
    const ex = clamp(Math.floor(bx / cellStep), 1, cw - 2);
    const ez = clamp(Math.floor(bz / cellStep), 1, cw - 2);

    gScore.fill(1e9);
    fScore.fill(1e9);
    cameFrom.fill(-1);
    state.fill(0);

    const startIdx = sz * cw + sx;
    const goalIdx = ez * cw + ex;
    gScore[startIdx] = 0;
    fScore[startIdx] = Math.hypot(ex - sx, ez - sz);
    state[startIdx] = 1;
    const heap: number[] = [startIdx];

    const pushHeap = (node: number): void => {
      heap.push(node);
      let i = heap.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (fScore[heap[p]] <= fScore[heap[i]]) break;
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
          if (l < heap.length && fScore[heap[l]] < fScore[heap[smallest]]) smallest = l;
          if (r < heap.length && fScore[heap[r]] < fScore[heap[smallest]]) smallest = r;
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
        let trace = cameFrom[cur];
        while (trace >= 0 && trace !== startIdx) {
          const tx = clamp((trace % cw) * cellStep + 2, 4, gridSize - 5);
          const tz = clamp(Math.floor(trace / cw) * cellStep + 2, 4, gridSize - 5);
          rev.push([tx, tz]);
          trace = cameFrom[trace];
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
      const prevIdx = cameFrom[cur];
      const pdx = prevIdx >= 0 ? cx - (prevIdx % cw) : 0;
      const pdz = prevIdx >= 0 ? cz - Math.floor(prevIdx / cw) : 0;

      for (let d = 0; d < OCTO.length; d++) {
        const [ox, oz, stepDist] = OCTO[d];
        const nx = cx + ox;
        const nz = cz + oz;
        if (nx < 1 || nx >= cw - 1 || nz < 1 || nz >= cw - 1) continue;
        const nIdx = nz * cw + nx;
        if (state[nIdx] === 2) continue;

        const info = sampleCellCost(nx, nz);
        const nTx = clamp(nx * cellStep + 2, 2, gridSize - 3);
        const nTz = clamp(nz * cellStep + 2, 2, gridSize - 3);
        const nh = heights[nTz * gridSize + nTx];
        const slopePen = !info.isWater && !info.isCliff ? Math.max(0, Math.abs(nh - ch) - 0.35) * 6.0 : 0;
        // Encourage straight water/cliff crossings instead of jagged diagonal meanders
        const turnPen = (info.isWater || info.isCliff) && (ox !== pdx || oz !== pdz) ? 2.5 : 0;
        const tentG = gScore[cur] + stepDist * info.cost + slopePen + turnPen;
        if (tentG < gScore[nIdx]) {
          cameFrom[nIdx] = cur;
          gScore[nIdx] = tentG;
          fScore[nIdx] = tentG + Math.hypot(ex - nx, ez - nz);
          if (state[nIdx] === 0) {
            state[nIdx] = 1;
            pushHeap(nIdx);
          }
        }
      }
    }
    return null;
  };

  // Smooth jagged 4-tile steps by removing redundant collinear/near-collinear waypoints when clear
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
      if (cross > 1.5 || d >= 10) {
        out.push([cx, cz]);
      }
    }
    out.push(pts[pts.length - 1]);
    return out;
  };

  const seenBridgeMidpoints: Array<{ x: number; z: number }> = [];
  const seenTunnelMidpoints: Array<{ x: number; z: number }> = [];

  for (let p = 0; p < plannedEdges.length; p++) {
    const edge = plannedEdges[p];
    const a = hubPlaces[edge.fromIdx];
    const b = hubPlaces[edge.toIdx];
    const rawPath = findCoarsePath(a.tx, a.tz, b.tx, b.tz);
    if (!rawPath || rawPath.length < 2) continue;
    const pts = simplifyPolyline(rawPath);
    highwayPolylines.push(pts);
    const linkCrossings: Crossing[] = [];

    // Inspect each segment along the fine tile grid for water/seep crossings & cliff ridges BEFORE painting
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s];
      const [bx, bz] = pts[s + 1];
      const segLen = Math.hypot(bx - ax, bz - az);
      if (segLen < 2) continue;
      const steps = Math.max(4, Math.ceil(segLen * 1.5));

      let inWater = false;
      let wStart: [number, number] | null = null;
      let wCount = 0;

      let inCliff = false;
      let cStart: [number, number] | null = null;
      let cCount = 0;
      let cMinH = 0.16;

      for (let k = 0; k <= steps; k++) {
        const t = k / steps;
        const tx = clamp(Math.round(ax + (bx - ax) * t), 2, gridSize - 3);
        const tz = clamp(Math.round(az + (bz - az) * t), 2, gridSize - 3);
        const idx = tz * gridSize + tx;
        const bio = biomes[idx];
        const isW = bio === BIOME.WATER || bio === BIOME.SEEP;
        const isC = bio === BIOME.CLIFF;

        if (isW) {
          if (!inWater) {
            inWater = true;
            const prevT = Math.max(0, (k - 1) / steps);
            wStart = [Math.round(ax + (bx - ax) * prevT), Math.round(az + (bz - az) * prevT)];
            wCount = 0;
          }
          wCount++;
        } else if (inWater && wStart) {
          const wEnd: [number, number] = [tx, tz];
          const span = Math.hypot(wEnd[0] - wStart[0], wEnd[1] - wStart[1]);
          if (wCount >= 3 && span >= 4.0 && span <= 28.0) {
            const mx = (wStart[0] + wEnd[0]) * 0.5;
            const mz = (wStart[1] + wEnd[1]) * 0.5;
            const dup = seenBridgeMidpoints.some((m) => Math.hypot(m.x - mx, m.z - mz) < 12.0);
            if (!dup && !isInsideSpawnBuildZone(Math.round(mx), Math.round(mz), spawns)) {
              seenBridgeMidpoints.push({ x: mx, z: mz });
              autoBridges.push([wStart[0], wStart[1], wEnd[0], wEnd[1], 1.45]);
              linkCrossings.push({
                kind: 'bridge',
                a: [wStart[0], wStart[1]],
                b: [wEnd[0], wEnd[1]],
              });
            }
          }
          inWater = false;
          wStart = null;
        }

        if (isC) {
          if (!inCliff) {
            inCliff = true;
            const prevT = Math.max(0, (k - 1) / steps);
            cStart = [Math.round(ax + (bx - ax) * prevT), Math.round(az + (bz - az) * prevT)];
            cMinH = heights[Math.round(cStart[1]) * gridSize + Math.round(cStart[0])];
            cCount = 0;
          }
          cCount++;
        } else if (inCliff && cStart) {
          const cEnd: [number, number] = [tx, tz];
          const span = Math.hypot(cEnd[0] - cStart[0], cEnd[1] - cStart[1]);
          if (cCount >= 3 && span >= 4.0 && span <= 18.0) {
            const mx = (cStart[0] + cEnd[0]) * 0.5;
            const mz = (cStart[1] + cEnd[1]) * 0.5;
            const dup = seenTunnelMidpoints.some((m) => Math.hypot(m.x - mx, m.z - mz) < 12.0);
            if (!dup && !isInsideSpawnBuildZone(Math.round(mx), Math.round(mz), spawns)) {
              seenTunnelMidpoints.push({ x: mx, z: mz });
              const yaw = Math.atan2(cEnd[0] - cStart[0], cEnd[1] - cStart[1]);
              const tTiles: TilePoint[] = [];
              const tTileSet = new Set<number>();
              const tSteps = Math.max(4, Math.ceil(span));
              for (let ti = 0; ti <= tSteps; ti++) {
                const tt = ti / tSteps;
                const ttx = clamp(Math.round(cStart[0] + (cEnd[0] - cStart[0]) * tt), 2, gridSize - 3);
                const ttz = clamp(Math.round(cStart[1] + (cEnd[1] - cStart[1]) * tt), 2, gridSize - 3);
                const tKey = ttz * gridSize + ttx;
                if (!tTileSet.has(tKey)) {
                  tTileSet.add(tKey);
                  tTiles.push({ tx: ttx, tz: ttz });
                }
              }
              const cx = clamp(Math.round(mx), 4, gridSize - 5);
              const cz = clamp(Math.round(mz), 4, gridSize - 5);
              const endH = heights[cEnd[1] * gridSize + cEnd[0]];
              const passH = clamp((cMinH + endH) * 0.5, 0.12, 0.45);
              // Carve walkable floor through cliff ridge while keeping flanking cliff walls steep
              paintAsphaltPolyline([cStart, cEnd], 1.35, biomes, heights, walkGrid, buildGrid, passH, gridSize);
              tunnels.push({
                id: `tunnel_${tunnels.length}`,
                ax: cStart[0],
                az: cStart[1],
                bx: cEnd[0],
                bz: cEnd[1],
                cx,
                cz,
                x: (cx + 0.5) * TILE_SIZE,
                z: (cz + 0.5) * TILE_SIZE,
                yaw,
                length: Math.max(4, Math.round(span)),
                tiles: tTiles,
              });
              linkCrossings.push({
                kind: 'tunnel',
                a: [cStart[0], cStart[1]],
                b: [cEnd[0], cEnd[1]],
              });
            }
          }
          inCliff = false;
          cStart = null;
        }
      }
    }

    // Paint the smoothed highway segment onto BIOME.ASPHALT, preserving existing road heights or gentle slope
    for (let s = 0; s < pts.length - 1; s++) {
      const [ax, az] = pts[s];
      const [bx, bz] = pts[s + 1];
      const ha = heights[clamp(Math.round(az), 0, gridSize - 1) * gridSize + clamp(Math.round(ax), 0, gridSize - 1)];
      const hb = heights[clamp(Math.round(bz), 0, gridSize - 1) * gridSize + clamp(Math.round(bx), 0, gridSize - 1)];
      const segMinX = Math.max(2, Math.floor(Math.min(ax, bx) - 2));
      const segMaxX = Math.min(gridSize - 3, Math.ceil(Math.max(ax, bx) + 2));
      const segMinZ = Math.max(2, Math.floor(Math.min(az, bz) - 2));
      const segMaxZ = Math.min(gridSize - 3, Math.ceil(Math.max(az, bz) + 2));
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz || 1;

      for (let tz = segMinZ; tz <= segMaxZ; tz++) {
        for (let tx = segMinX; tx <= segMaxX; tx++) {
          if (isInsideSpawnBuildZone(tx, tz, spawns)) continue;
          const idx = tz * gridSize + tx;
          if (fineKeepout[idx]) continue;
          const tProj = clamp(((tx - ax) * dx + (tz - az) * dz) / lenSq, 0, 1);
          const px = ax + dx * tProj;
          const pz = az + dz * tProj;
          if (Math.hypot(tx - px, tz - pz) > 1.45) continue;
          const curB = biomes[idx];
          if (curB === BIOME.CONCRETE) continue;
          biomes[idx] = BIOME.ASPHALT;
          const targetH =
            roadHeight !== null
              ? curB === BIOME.WATER || curB === BIOME.SEEP
                ? Math.max(roadHeight, 0.2)
                : roadHeight
              : curB === BIOME.WATER || curB === BIOME.SEEP || curB === BIOME.CLIFF
                ? Math.max(0.18, ha + (hb - ha) * tProj)
                : Math.max(0.08, ha + (hb - ha) * tProj);
          heights[idx] = targetH;
          walkGrid[idx] = 1;
          buildGrid[idx] = 1;
        }
      }
    }
    addLink(worldGraph, edge.cls, a.id, b.id, pts, linkCrossings, 'intact');
  }

  const edgePortals = detectMapEdgePortals(biomes, walkGrid, gridSize);
  registerPortalsInGraph(edgePortals);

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
