/**
 * Pure map invariant & structure audit module.
 * Must remain strictly independent of src/engine, src/ui, and src/ai.
 */

import type { MapDataFields, MapGenerationMetrics } from './constants.js';
import { buildWalkableOutskirtsMask } from './landUse.js';
import {
  countPavedConnectedBases,
  distanceToPath,
  findHighwayJunctions,
  findPipelineCrossings,
  getPlaceById,
  hasAlternateRoadRoute,
  isBridgePropOnValidGraphSite,
} from './worldGraph.js';

const AUDIT_BIOME = {
  DIRT: 0,
  CONCRETE: 1,
  ASPHALT: 2,
  MARSH: 3,
  SEEP: 4,
  CLIFF: 5,
  WATER: 6,
  FORD: 7,
  RAMP: 8,
} as const;

const BRIDGE_SHAPED_PROPS = new Set(['highwayCloverleaf', 'ruinedOverpass', 'pipeBridge'] as const);

const FRONTIER_OUTPOST_PROPS = new Set(['solarConcentrator', 'radarDishArray', 'waterTankGantry', 'cyberCrateCluster']);

const OUTPOST_PAD_PROPS = new Set(['supplyHelipad', 'hologramProjectorPad', 'steamVentGrate']);

const NATURE_AND_AMBIENT_PROPS = new Set([
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'rockCrag',
  'acidIslet',
  'skyDrone',
  'cyberPineGrove',
]);

const CARDINAL_4: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

const OCTO_8: ReadonlyArray<readonly [number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export interface MapAuditReport {
  mapId: string;
  seed: number;
  isProcedural: boolean;
  size: number;
  spawnCount: number;
  districtCount: number;
  walkableConnectedSpawns: number;
  walkableConnectedDistricts: number;
  worldGraphPavedConnectedSpawns: number;
  allSpawnsConnectedByPavedLinks: boolean;
  roadJoinedBases: number;
  roadJoinedDistricts: number;
  allBasesAndDistrictsJoinedByRoad: boolean;
  realBridgesCount: number;
  bridgeSidesReachingNoPlace: number;
  bridgesShorterThan8Tiles: number;
  tunnelsCount: number;
  standaloneBridgePropsCount: number;
  bridgePropsNotOnLink: number;
  bridgePropsByType: {
    highwayCloverleaf: number;
    ruinedOverpass: number;
    pipeBridge: number;
  };
  bridgePropsNearWaterCount: number;
  severedLinksCount: number;
  severedLinksWithoutAlternateRoute: number;
  powerLinksCount: number;
  pipelineLinksCount: number;
  utilityLinksMissingPlaceCount: number;
  powerPylonsNotOnLink: number;
  totalPropsCount: number;
  outskirtsStructuresTotal: number;
  outskirtsStructuresInScene: number;
  outskirtsStructuresOnLink: number;
  outskirtsStructuresOutsideScene: number;
  outskirtsTilesTotal: number;
  outskirtsTilesEmpty: number;
  emptyOutskirtsRatio: number;
  standaloneFrontierOutpostPropsCount: number;
  frontierOutpostPropsTotal: number;
  frontierOutpostPropsOutsideDistricts: number;
  scenesCount: number;
  sceneKindsCount: number;
  sceneKinds: string[];
  roadEndsNotAtPlace: number;
  orphanAsphaltFragments: number;
  asphaltOnWaterNoStructure: number;
  edgePortalsCount: number;
  hasAtLeastTwoEdgePortals: boolean;
  settlementCount: number;
  hasSettlementLoop: boolean;
  threePlusSettlementsNoLoop: boolean;
  generationMetrics: MapGenerationMetrics;
}

function clampInt(val: number, min: number, max: number): number {
  return val < min ? min : val > max ? max : val;
}

function hasBiomeInRadius(
  biomes: Uint8Array,
  size: number,
  tx: number,
  tz: number,
  radius: number,
  targetA: number,
  targetB?: number
): boolean {
  const x0 = Math.max(0, tx - radius);
  const x1 = Math.min(size - 1, tx + radius);
  const z0 = Math.max(0, tz - radius);
  const z1 = Math.min(size - 1, tz + radius);
  for (let z = z0; z <= z1; z++) {
    const row = z * size;
    for (let x = x0; x <= x1; x++) {
      const b = biomes[row + x];
      if (b === targetA || (targetB !== undefined && b === targetB)) return true;
    }
  }
  return false;
}

function computeWalkableConnectivity(mapData: MapDataFields): {
  connectedSpawns: number;
  connectedDistricts: number;
} {
  const size = mapData.size;
  const N = size * size;
  const { spawns, biomes, walkGrid, heights } = mapData;
  const districts = mapData.urbanDistricts || [];

  if (!Array.isArray(spawns) || spawns.length === 0) {
    return { connectedSpawns: 0, connectedDistricts: 0 };
  }

  const visited = new Uint8Array(N);
  const queue = new Int32Array(N);
  const isPassable = (idx: number): boolean => {
    if (walkGrid[idx] !== 1) return false;
    const b = biomes[idx];
    return b !== AUDIT_BIOME.CLIFF && b !== AUDIT_BIOME.WATER && b !== AUDIT_BIOME.SEEP;
  };
  const canStep = (aIdx: number, bIdx: number): boolean => {
    if (biomes[aIdx] === AUDIT_BIOME.RAMP || biomes[bIdx] === AUDIT_BIOME.RAMP) return true;
    return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
  };

  let head = 0;
  let tail = 0;
  const s0 = spawns[0];
  const startIdx = clampInt(s0.tz, 0, size - 1) * size + clampInt(s0.tx, 0, size - 1);
  visited[startIdx] = 1;
  queue[tail++] = startIdx;

  while (head < tail) {
    const cur = queue[head++];
    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < 4; d++) {
      const nx = cx + CARDINAL_4[d][0];
      const nz = cz + CARDINAL_4[d][1];
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (visited[nIdx] || !isPassable(nIdx) || !canStep(cur, nIdx)) continue;
      visited[nIdx] = 1;
      queue[tail++] = nIdx;
    }
  }

  let connectedSpawns = 0;
  for (let i = 0; i < spawns.length; i++) {
    const s = spawns[i];
    const idx = clampInt(s.tz, 0, size - 1) * size + clampInt(s.tx, 0, size - 1);
    if (visited[idx]) connectedSpawns++;
  }

  let connectedDistricts = 0;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    let reached = false;
    const x0 = Math.max(0, d.cx - 6);
    const x1 = Math.min(size - 1, d.cx + 6);
    const z0 = Math.max(0, d.cz - 6);
    const z1 = Math.min(size - 1, d.cz + 6);
    for (let z = z0; z <= z1 && !reached; z++) {
      for (let x = x0; x <= x1; x++) {
        if (visited[z * size + x]) {
          reached = true;
          break;
        }
      }
    }
    if (reached) connectedDistricts++;
  }

  return { connectedSpawns, connectedDistricts };
}

function labelAsphaltComponents(
  biomes: Uint8Array,
  size: number,
  excludedMask: Uint8Array | null
): {
  compId: Int32Array;
  compSizes: number[];
} {
  const N = size * size;
  const compId = new Int32Array(N);
  compId.fill(-1);
  const compSizes: number[] = [];
  const queue = new Int32Array(N);

  for (let i = 0; i < N; i++) {
    if (biomes[i] !== AUDIT_BIOME.ASPHALT || compId[i] >= 0) continue;
    if (excludedMask && excludedMask[i]) continue;

    const cid = compSizes.length;
    let head = 0;
    let tail = 0;
    compId[i] = cid;
    queue[tail++] = i;

    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = cx + OCTO_8[d][0];
        const nz = cz + OCTO_8[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (compId[nIdx] >= 0 || biomes[nIdx] !== AUDIT_BIOME.ASPHALT) continue;
        if (excludedMask && excludedMask[nIdx]) continue;
        compId[nIdx] = cid;
        queue[tail++] = nIdx;
      }
    }
    compSizes.push(tail);
  }

  return { compId, compSizes };
}

function componentNearPoint(compId: Int32Array, size: number, cx: number, cz: number, radius: number): number[] {
  const seen = new Set<number>();
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(size - 1, Math.ceil(cx + radius));
  const z0 = Math.max(0, Math.floor(cz - radius));
  const z1 = Math.min(size - 1, Math.ceil(cz + radius));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      if ((x - cx) * (x - cx) + (z - cz) * (z - cz) > r2) continue;
      const cid = compId[z * size + x];
      if (cid >= 0) seen.add(cid);
    }
  }
  return [...seen];
}

function detectSettlementLoop(biomes: Uint8Array, size: number): boolean {
  const cellSize = 8;
  const gw = Math.ceil(size / cellSize);
  const gN = gw * gw;
  const coarse = new Uint8Array(gN);

  for (let tz = 0; tz < size; tz++) {
    const gz = Math.floor(tz / cellSize);
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      if (biomes[row + tx] === AUDIT_BIOME.ASPHALT) {
        coarse[gz * gw + Math.floor(tx / cellSize)] = 1;
      }
    }
  }

  const edges: Array<[number, number]> = [];
  for (let gz = 0; gz < gw; gz++) {
    for (let gx = 0; gx < gw; gx++) {
      const u = gz * gw + gx;
      if (!coarse[u]) continue;
      if (gx + 1 < gw && coarse[u + 1]) edges.push([u, u + 1]);
      if (gz + 1 < gw && coarse[u + gw]) edges.push([u, u + gw]);
    }
  }

  const dist = new Int16Array(gN);
  const queue = new Int32Array(gN);
  for (let e = 0; e < edges.length; e++) {
    const [u, v] = edges[e];
    dist.fill(-1);
    dist[u] = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = u;

    while (head < tail) {
      const cur = queue[head++];
      if (cur === v) break;
      const dCur = dist[cur];
      const cx = cur % gw;
      const cz = (cur - cx) / gw;
      for (let d = 0; d < 4; d++) {
        const nx = cx + CARDINAL_4[d][0];
        const nz = cz + CARDINAL_4[d][1];
        if (nx < 0 || nx >= gw || nz < 0 || nz >= gw) continue;
        const nIdx = nz * gw + nx;
        if (!coarse[nIdx]) continue;
        if ((cur === u && nIdx === v) || (cur === v && nIdx === u)) continue;
        if (dist[nIdx] >= 0) continue;
        dist[nIdx] = dCur + 1;
        queue[tail++] = nIdx;
      }
    }
    if (dist[v] >= 5) return true;
  }

  return false;
}

function countAsphaltOnWaterNoStructure(mapData: MapDataFields): number {
  const size = mapData.size;
  const N = size * size;
  const { biomes } = mapData;
  const bridges = mapData.bridges || [];
  const bridgeCovered = new Uint8Array(N);

  const markDisk = (cx: number, cz: number, r: number): void => {
    const r2 = r * r;
    const x0 = Math.max(0, Math.floor(cx - r));
    const x1 = Math.min(size - 1, Math.ceil(cx + r));
    const z0 = Math.max(0, Math.floor(cz - r));
    const z1 = Math.min(size - 1, Math.ceil(cz + r));
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2) {
          bridgeCovered[z * size + x] = 1;
        }
      }
    }
  };

  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) {
        markDisk(br.tiles[j].tx, br.tiles[j].tz, 2.5);
      }
    }
    if (br.ax !== undefined && br.az !== undefined && br.bx !== undefined && br.bz !== undefined) {
      const steps = Math.max(4, Math.ceil(Math.hypot(br.bx - br.ax, br.bz - br.az)));
      for (let s = 0; s <= steps; s++) {
        const t = s / steps;
        markDisk(br.ax + (br.bx - br.ax) * t, br.az + (br.bz - br.az) * t, 2.5);
      }
    }
  }

  const isWet = (tx: number, tz: number): boolean => {
    if (tx < 0 || tx >= size || tz < 0 || tz >= size) return false;
    const b = biomes[tz * size + tx];
    return b === AUDIT_BIOME.WATER || b === AUDIT_BIOME.SEEP;
  };

  const flagged = new Uint8Array(N);
  for (let tz = 2; tz < size - 2; tz++) {
    for (let tx = 2; tx < size - 2; tx++) {
      const idx = tz * size + tx;
      if (biomes[idx] !== AUDIT_BIOME.ASPHALT || bridgeCovered[idx]) continue;
      const wetN = isWet(tx, tz - 1) || isWet(tx, tz - 2);
      const wetS = isWet(tx, tz + 1) || isWet(tx, tz + 2);
      const wetE = isWet(tx + 1, tz) || isWet(tx + 2, tz);
      const wetW = isWet(tx - 1, tz) || isWet(tx - 2, tz);
      if ((wetN && wetS) || (wetE && wetW)) {
        flagged[idx] = 1;
      }
    }
  }

  // Count contiguous clusters of uncovered water-crossing asphalt
  let clusters = 0;
  const visited = new Uint8Array(N);
  const queue = new Int32Array(256);
  for (let i = 0; i < N; i++) {
    if (!flagged[i] || visited[i]) continue;
    clusters++;
    let head = 0;
    let tail = 0;
    visited[i] = 1;
    queue[tail++] = i;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % size;
      const cz = (cur - cx) / size;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = cx + OCTO_8[d][0];
        const nz = cz + OCTO_8[d][1];
        if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
        const nIdx = nz * size + nx;
        if (visited[nIdx] || !flagged[nIdx]) continue;
        visited[nIdx] = 1;
        if (tail < queue.length) queue[tail++] = nIdx;
      }
    }
  }
  return clusters;
}

function countRoadEndsNotAtPlace(mapData: MapDataFields): number {
  const size = mapData.size;
  const { biomes, spawns, salvageNodes } = mapData;
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const edgePortals = mapData.edgePortals || [];

  const cellSize = 6;
  const cw = Math.ceil(size / cellSize);
  const coarse = new Uint8Array(cw * cw);

  for (let tz = 0; tz < size; tz++) {
    const gz = Math.floor(tz / cellSize);
    const row = tz * size;
    for (let tx = 0; tx < size; tx++) {
      if (biomes[row + tx] === AUDIT_BIOME.ASPHALT) {
        coarse[gz * cw + Math.floor(tx / cellSize)] = 1;
      }
    }
  }

  const isNearPlace = (tx: number, tz: number): boolean => {
    for (let i = 0; i < spawns.length; i++) {
      const dx = tx - spawns[i].tx;
      const dz = tz - spawns[i].tz;
      if (dx * dx + dz * dz <= 256) return true;
    }
    for (let i = 0; i < districts.length; i++) {
      const dx = tx - districts[i].cx;
      const dz = tz - districts[i].cz;
      const r = districts[i].radius + 5;
      if (dx * dx + dz * dz <= r * r) return true;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      const dx = tx - salvageNodes[i].tx;
      const dz = tz - salvageNodes[i].tz;
      if (dx * dx + dz * dz <= 49) return true;
    }
    for (let i = 0; i < edgePortals.length; i++) {
      const dx = tx - edgePortals[i].tx;
      const dz = tz - edgePortals[i].tz;
      if (dx * dx + dz * dz <= 64) return true;
    }
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (
        (tx - tun.ax) * (tx - tun.ax) + (tz - tun.az) * (tz - tun.az) <= 64 ||
        (tx - tun.bx) * (tx - tun.bx) + (tz - tun.bz) * (tz - tun.bz) <= 64 ||
        (tx - tun.cx) * (tx - tun.cx) + (tz - tun.cz) * (tz - tun.cz) <= 64
      ) {
        return true;
      }
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if ((tx - br.tx) * (tx - br.tx) + (tz - br.tz) * (tz - br.tz) <= 64) return true;
      if (br.ax !== undefined && br.az !== undefined && (tx - br.ax) ** 2 + (tz - br.az) ** 2 <= 64) return true;
      if (br.bx !== undefined && br.bz !== undefined && (tx - br.bx) ** 2 + (tz - br.bz) ** 2 <= 64) return true;
    }
    const wgPlaces = mapData.worldGraph?.places || [];
    for (let i = 0; i < wgPlaces.length; i++) {
      const pl = wgPlaces[i];
      if (pl.kind === 'scene' && (tx - pl.tx) ** 2 + (tz - pl.tz) ** 2 <= 100) return true;
    }
    return false;
  };

  let deadEnds = 0;
  for (let gz = 0; gz < cw; gz++) {
    for (let gx = 0; gx < cw; gx++) {
      if (!coarse[gz * cw + gx]) continue;
      let nb = 0;
      for (let d = 0; d < OCTO_8.length; d++) {
        const nx = gx + OCTO_8[d][0];
        const nz = gz + OCTO_8[d][1];
        if (nx >= 0 && nx < cw && nz >= 0 && nz < cw && coarse[nz * cw + nx]) {
          nb++;
        }
      }
      if (nb <= 1) {
        const centerTx = gx * cellSize + cellSize * 0.5;
        const centerTz = gz * cellSize + cellSize * 0.5;
        if (!isNearPlace(centerTx, centerTz)) {
          deadEnds++;
        }
      }
    }
  }
  return deadEnds;
}

/**
 * Compute a pure, deterministic audit report for any generated skirmish map.
 */
export function auditMap(mapData: MapDataFields): MapAuditReport {
  const size = mapData.size;
  const tileSize = mapData.tileSize || 2;
  const spawns = mapData.spawns || [];
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const edgePortals = mapData.edgePortals || [];
  const vignettes = mapData.vignettes || [];
  const props = mapData.props || [];
  const biomes = mapData.biomes;

  // 1. Walkable connectivity
  const { connectedSpawns, connectedDistricts } = computeWalkableConnectivity(mapData);

  // 2. Road network & orphan asphalt fragments
  const fullRoad = labelAsphaltComponents(biomes, size, null);
  let primaryRoadCid = -1;
  if (fullRoad.compSizes.length > 0) {
    // Prefer largest component touching spawn 0, otherwise overall largest
    let bestSize = -1;
    if (spawns.length > 0) {
      const s0Comps = componentNearPoint(fullRoad.compId, size, spawns[0].tx, spawns[0].tz, 13);
      for (const cid of s0Comps) {
        if (fullRoad.compSizes[cid] > bestSize) {
          bestSize = fullRoad.compSizes[cid];
          primaryRoadCid = cid;
        }
      }
    }
    if (primaryRoadCid < 0) {
      for (let cid = 0; cid < fullRoad.compSizes.length; cid++) {
        if (fullRoad.compSizes[cid] > bestSize) {
          bestSize = fullRoad.compSizes[cid];
          primaryRoadCid = cid;
        }
      }
    }
  }

  let roadJoinedBases = 0;
  for (let i = 0; i < spawns.length; i++) {
    const cids = componentNearPoint(fullRoad.compId, size, spawns[i].tx, spawns[i].tz, 13);
    if (primaryRoadCid >= 0 && cids.includes(primaryRoadCid)) {
      roadJoinedBases++;
    }
  }

  let roadJoinedDistricts = 0;
  for (let i = 0; i < districts.length; i++) {
    const d = districts[i];
    const cids = componentNearPoint(fullRoad.compId, size, d.cx, d.cz, d.radius + 2);
    if (primaryRoadCid >= 0 && cids.includes(primaryRoadCid)) {
      roadJoinedDistricts++;
    }
  }

  const orphanAsphaltFragments = Math.max(0, fullRoad.compSizes.length - 1);

  // 3. Bridge metrics
  let bridgesShorterThan8Tiles = 0;
  const bridgeMask = new Uint8Array(size * size);
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const span =
      br.ax !== undefined && br.az !== undefined && br.bx !== undefined && br.bz !== undefined
        ? Math.hypot(br.bx - br.ax, br.bz - br.az)
        : br.length;
    if (br.length < 8 || span < 8) {
      bridgesShorterThan8Tiles++;
    }
    if (Array.isArray(br.tiles)) {
      for (let j = 0; j < br.tiles.length; j++) {
        const t = br.tiles[j];
        if (t.tx >= 0 && t.tx < size && t.tz >= 0 && t.tz < size) {
          bridgeMask[t.tz * size + t.tx] = 1;
        }
      }
    }
  }

  let bridgeSidesReachingNoPlace = 0;
  if (bridges.length > 0) {
    const nonBridgeRoad = labelAsphaltComponents(biomes, size, bridgeMask);
    const numComps = nonBridgeRoad.compSizes.length;
    const compReachesPlace = new Uint8Array(numComps);
    for (let i = 0; i < spawns.length; i++) {
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, spawns[i].tx, spawns[i].tz, 13)) {
        compReachesPlace[cid] = 1;
      }
    }
    for (let i = 0; i < districts.length; i++) {
      const d = districts[i];
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, d.cx, d.cz, d.radius + 2)) {
        compReachesPlace[cid] = 1;
      }
    }
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, ep.tx, ep.tz, 8)) {
        compReachesPlace[cid] = 1;
      }
    }
    const wgPlaces = mapData.worldGraph?.places || [];
    for (let i = 0; i < wgPlaces.length; i++) {
      const pl = wgPlaces[i];
      if (pl.kind !== 'portal' && pl.kind !== 'scene') continue;
      for (const cid of componentNearPoint(nonBridgeRoad.compId, size, pl.tx, pl.tz, 8)) {
        compReachesPlace[cid] = 1;
      }
    }

    // Build road-component adjacency across bridges so multi-span stepping-stone causeways propagate place reachability
    const brEnds: Array<{ aComps: number[]; bComps: number[] }> = new Array(bridges.length);
    const compAdj: Array<Array<{ toComp: number; bridgeIdx: number }>> = Array.from({ length: numComps }, () => []);
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      const ax = br.ax ?? br.tx;
      const az = br.az ?? br.tz;
      const bx = br.bx ?? br.tx;
      const bz = br.bz ?? br.tz;
      const aComps = componentNearPoint(nonBridgeRoad.compId, size, ax, az, 4);
      const bComps = componentNearPoint(nonBridgeRoad.compId, size, bx, bz, 4);
      brEnds[i] = { aComps, bComps };
      for (let ai = 0; ai < aComps.length; ai++) {
        for (let bi = 0; bi < bComps.length; bi++) {
          const ca = aComps[ai];
          const cb = bComps[bi];
          if (ca !== cb) {
            compAdj[ca].push({ toComp: cb, bridgeIdx: i });
            compAdj[cb].push({ toComp: ca, bridgeIdx: i });
          }
        }
      }
    }

    const canReachPlaceWithoutBridge = (startComps: number[], blockedBridgeIdx: number): boolean => {
      if (startComps.length === 0) return false;
      const seen = new Uint8Array(numComps);
      const q: number[] = [];
      for (let i = 0; i < startComps.length; i++) {
        const c = startComps[i];
        if (compReachesPlace[c] === 1) return true;
        if (!seen[c]) {
          seen[c] = 1;
          q.push(c);
        }
      }
      let qh = 0;
      while (qh < q.length) {
        const u = q[qh++];
        const edges = compAdj[u];
        for (let k = 0; k < edges.length; k++) {
          const e = edges[k];
          if (e.bridgeIdx === blockedBridgeIdx || seen[e.toComp]) continue;
          if (compReachesPlace[e.toComp] === 1) return true;
          seen[e.toComp] = 1;
          q.push(e.toComp);
        }
      }
      return false;
    };

    for (let i = 0; i < bridges.length; i++) {
      const { aComps, bComps } = brEnds[i];
      if (!canReachPlaceWithoutBridge(aComps, i)) {
        bridgeSidesReachingNoPlace++;
      }
      if (!canReachPlaceWithoutBridge(bComps, i)) {
        bridgeSidesReachingNoPlace++;
      }
    }
  }

  // 4. Props, bridge-shaped props, scenes, outskirts & frontier outpost clustering
  const bridgePropsByType = {
    highwayCloverleaf: 0,
    ruinedOverpass: 0,
    pipeBridge: 0,
  };
  let standaloneBridgePropsCount = 0;
  let bridgePropsNotOnLink = 0;
  let bridgePropsNearWaterCount = 0;
  let powerPylonsNotOnLink = 0;

  const LINK_DRESSED_STAGES = new Set([
    'network_utility',
    'network_bridges',
    'network_dressing',
    'district_skirt',
    'highway_dressing',
  ]);
  let outskirtsStructuresTotal = 0;
  let outskirtsStructuresInScene = 0;
  let outskirtsStructuresOnLink = 0;
  let outskirtsStructuresOutsideScene = 0;
  let frontierOutpostPropsTotal = 0;
  let frontierOutpostPropsOutsideDistricts = 0;
  let standaloneFrontierOutpostPropsCount = 0;

  const sceneSites = mapData.sceneSites || [];
  const scenePropIds = new Set<number>();
  for (let i = 0; i < sceneSites.length; i++) {
    const pIds = sceneSites[i].propIds;
    if (Array.isArray(pIds)) {
      for (let j = 0; j < pIds.length; j++) scenePropIds.add(pIds[j]);
    }
  }

  interface IndexedProp {
    id: number | undefined;
    stage: string | undefined;
    type: string;
    tx: number;
    tz: number;
    x: number;
    z: number;
    inDistrict: boolean;
  }

  const indexedProps: IndexedProp[] = new Array(props.length);
  for (let i = 0; i < props.length; i++) {
    const p = props[i];
    const tx = clampInt(Math.floor(p.x / tileSize), 0, size - 1);
    const tz = clampInt(Math.floor(p.z / tileSize), 0, size - 1);
    let inDistrict = false;
    for (let di = 0; di < districts.length; di++) {
      const d = districts[di];
      const r = d.radius + 2;
      if ((tx - d.cx) * (tx - d.cx) + (tz - d.cz) * (tz - d.cz) <= r * r) {
        inDistrict = true;
        break;
      }
    }
    indexedProps[i] = { id: p.id, stage: p.stage, type: p.type, tx, tz, x: p.x, z: p.z, inDistrict };
  }

  const vignetteR2 = 10 * tileSize * (10 * tileSize);
  const isInsideAnyScene = (ip: IndexedProp): boolean => {
    if (ip.id !== undefined && scenePropIds.has(ip.id)) return true;
    for (let i = 0; i < sceneSites.length; i++) {
      const s = sceneSites[i];
      if ((ip.x - s.x) * (ip.x - s.x) + (ip.z - s.z) * (ip.z - s.z) <= vignetteR2) return true;
    }
    for (let i = 0; i < vignettes.length; i++) {
      const v = vignettes[i];
      if ((ip.x - v.cx) * (ip.x - v.cx) + (ip.z - v.cz) * (ip.z - v.cz) <= vignetteR2) return true;
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if ((ip.tx - br.tx) * (ip.tx - br.tx) + (ip.tz - br.tz) * (ip.tz - br.tz) <= 64) return true;
      if (br.ax !== undefined && br.az !== undefined && (ip.tx - br.ax) ** 2 + (ip.tz - br.az) ** 2 <= 49) return true;
      if (br.bx !== undefined && br.bz !== undefined && (ip.tx - br.bx) ** 2 + (ip.tz - br.bz) ** 2 <= 49) return true;
    }
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (
        (ip.tx - tun.cx) ** 2 + (ip.tz - tun.cz) ** 2 <= 64 ||
        (ip.tx - tun.ax) ** 2 + (ip.tz - tun.az) ** 2 <= 49 ||
        (ip.tx - tun.bx) ** 2 + (ip.tz - tun.bz) ** 2 <= 49
      ) {
        return true;
      }
    }
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      if ((ip.tx - ep.tx) ** 2 + (ip.tz - ep.tz) ** 2 <= 64) return true;
    }
    return false;
  };

  const cachedJunctions = mapData.worldGraph ? findHighwayJunctions(mapData.worldGraph) : [];
  const cachedPipeCrossings = mapData.worldGraph ? findPipelineCrossings(mapData.worldGraph, biomes, size) : [];
  const cachedSiteData = { junctions: cachedJunctions, pipeCrossings: cachedPipeCrossings };
  const powerLinks = (mapData.worldGraph?.links || []).filter((l) => l.cls === 'power');
  const maxDistWorld = 6.0 * tileSize;
  const maxDistWorldSq = maxDistWorld * maxDistWorld;
  const nearVigDistSq = 6.5 * tileSize * (6.5 * tileSize);

  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];

    if (BRIDGE_SHAPED_PROPS.has(ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge')) {
      const bType = ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge';
      bridgePropsByType[bType]++;
      if (!isBridgePropOnValidGraphSite(mapData.worldGraph, biomes, size, bType, ip.tx, ip.tz, cachedSiteData)) {
        standaloneBridgePropsCount++;
        bridgePropsNotOnLink++;
      }
      if (hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.WATER, AUDIT_BIOME.SEEP)) {
        bridgePropsNearWaterCount++;
      }
    }

    if (ip.type === 'utilityPowerPylon') {
      let onPowerLink = false;
      for (let li = 0; li < powerLinks.length; li++) {
        if (distanceToPath(ip.tx, ip.tz, powerLinks[li].path) <= 5.5) {
          onPowerLink = true;
          break;
        }
      }
      if (!onPowerLink) powerPylonsNotOnLink++;
    }

    if (FRONTIER_OUTPOST_PROPS.has(ip.type)) {
      frontierOutpostPropsTotal++;
      if (!ip.inDistrict) {
        frontierOutpostPropsOutsideDistricts++;
        // Check if clustered around a pad (>=1 sibling outpost prop + pad prop or concrete tile) OR inside a multi-prop vignette scene
        let siblingOutpostCount = 0;
        let hasPadProp = false;
        let otherBuiltCount = 0;
        for (let j = 0; j < indexedProps.length; j++) {
          if (i === j) continue;
          const other = indexedProps[j];
          const dx = other.x - ip.x;
          if (dx > maxDistWorld || dx < -maxDistWorld) continue;
          const dz = other.z - ip.z;
          if (dz > maxDistWorld || dz < -maxDistWorld) continue;
          if (dx * dx + dz * dz > maxDistWorldSq) continue;
          if (FRONTIER_OUTPOST_PROPS.has(other.type)) siblingOutpostCount++;
          if (OUTPOST_PAD_PROPS.has(other.type)) hasPadProp = true;
          if (!NATURE_AND_AMBIENT_PROPS.has(other.type)) otherBuiltCount++;
        }
        const hasConcretePad = hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.CONCRETE);
        const nearScene =
          (ip.id !== undefined && scenePropIds.has(ip.id)) ||
          sceneSites.some((s) => (ip.x - s.x) * (ip.x - s.x) + (ip.z - s.z) * (ip.z - s.z) <= nearVigDistSq);
        const nearVignette =
          nearScene ||
          vignettes.some((v) => (ip.x - v.cx) * (ip.x - v.cx) + (ip.z - v.cz) * (ip.z - v.cz) <= nearVigDistSq);
        const isClusteredAroundPad = siblingOutpostCount >= 1 && (hasPadProp || hasConcretePad);
        const isInMultiPropScene = nearVignette && otherBuiltCount >= 1;
        if (!isClusteredAroundPad && !isInMultiPropScene) {
          standaloneFrontierOutpostPropsCount++;
        }
      }
    }

    if (!ip.inDistrict && !NATURE_AND_AMBIENT_PROPS.has(ip.type)) {
      outskirtsStructuresTotal++;
      if (isInsideAnyScene(ip)) {
        outskirtsStructuresInScene++;
      } else if (ip.stage && LINK_DRESSED_STAGES.has(ip.stage)) {
        outskirtsStructuresOnLink++;
      } else {
        outskirtsStructuresOutsideScene++;
      }
    }
  }

  const sceneKindsSet = new Set<string>();
  for (let i = 0; i < sceneSites.length; i++) {
    sceneKindsSet.add(sceneSites[i].kitId);
  }

  // Empty outskirts ratio: walkable outskirts tiles free of props & paved scene pads (#54)
  const outskirtsMask = buildWalkableOutskirtsMask(mapData);
  const outskirtsOccupied = new Uint8Array(size * size);
  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];
    if (ip.tx < 0 || ip.tx >= size || ip.tz < 0 || ip.tz >= size) continue;
    const idx = ip.tz * size + ip.tx;
    if (outskirtsMask[idx] === 1) outskirtsOccupied[idx] = 1;
  }
  for (let idx = 0; idx < outskirtsMask.length; idx++) {
    if (outskirtsMask[idx] === 1 && biomes[idx] === AUDIT_BIOME.CONCRETE) {
      outskirtsOccupied[idx] = 1;
    }
  }
  let outskirtsTilesTotal = 0;
  let outskirtsTilesEmpty = 0;
  for (let idx = 0; idx < outskirtsMask.length; idx++) {
    if (outskirtsMask[idx] === 1) {
      outskirtsTilesTotal++;
      if (outskirtsOccupied[idx] === 0) outskirtsTilesEmpty++;
    }
  }
  const emptyOutskirtsRatio =
    outskirtsTilesTotal > 0 ? Math.round((outskirtsTilesEmpty / outskirtsTilesTotal) * 10000) / 10000 : 1;
  for (let i = 0; i < vignettes.length; i++) {
    sceneKindsSet.add(vignettes[i].kind);
  }
  const sceneKinds = [...sceneKindsSet].sort();

  const roadEndsNotAtPlace = countRoadEndsNotAtPlace(mapData);
  const asphaltOnWaterNoStructure = countAsphaltOnWaterNoStructure(mapData);
  const settlementCount = spawns.length + districts.length;
  const hasSettlementLoop = detectSettlementLoop(biomes, size);

  const gm = mapData.generationMetrics;
  const generationMetrics: MapGenerationMetrics = gm
    ? { ...gm }
    : {
        generationMs: 0,
        routerNodeExpansions: 0,
        placementAttempts: 0,
        propsPlaced: props.length,
      };

  let severedLinksCount = 0;
  let severedLinksWithoutAlternateRoute = 0;
  let powerLinksCount = 0;
  let pipelineLinksCount = 0;
  let utilityLinksMissingPlaceCount = 0;
  if (mapData.worldGraph && Array.isArray(mapData.worldGraph.links)) {
    for (let i = 0; i < mapData.worldGraph.links.length; i++) {
      const link = mapData.worldGraph.links[i];
      if (link.cls === 'power' || link.cls === 'pipeline') {
        if (link.cls === 'power') powerLinksCount++;
        else pipelineLinksCount++;
        if (!getPlaceById(mapData.worldGraph, link.from) || !getPlaceById(mapData.worldGraph, link.to)) {
          utilityLinksMissingPlaceCount++;
        }
      }
      if (link.state !== 'severed') continue;
      severedLinksCount++;
      if (!hasAlternateRoadRoute(mapData.worldGraph, link.id, link.from, link.to)) {
        severedLinksWithoutAlternateRoute++;
      }
    }
  }

  const { connectedBases: worldGraphPavedConnectedSpawns, totalBases } = countPavedConnectedBases(mapData.worldGraph);
  const allSpawnsConnectedByPavedLinks =
    totalBases === spawns.length && worldGraphPavedConnectedSpawns === spawns.length;

  return {
    mapId: mapData.id,
    seed: mapData.seed,
    isProcedural: !!mapData.isProcedural,
    size,
    spawnCount: spawns.length,
    districtCount: districts.length,
    walkableConnectedSpawns: connectedSpawns,
    walkableConnectedDistricts: connectedDistricts,
    worldGraphPavedConnectedSpawns,
    allSpawnsConnectedByPavedLinks,
    roadJoinedBases,
    roadJoinedDistricts,
    allBasesAndDistrictsJoinedByRoad: roadJoinedBases === spawns.length && roadJoinedDistricts === districts.length,
    realBridgesCount: bridges.length,
    bridgeSidesReachingNoPlace,
    bridgesShorterThan8Tiles,
    tunnelsCount: tunnels.length,
    standaloneBridgePropsCount,
    bridgePropsNotOnLink,
    bridgePropsByType,
    bridgePropsNearWaterCount,
    severedLinksCount,
    severedLinksWithoutAlternateRoute,
    powerLinksCount,
    pipelineLinksCount,
    utilityLinksMissingPlaceCount,
    powerPylonsNotOnLink,
    totalPropsCount: props.length,
    outskirtsStructuresTotal,
    outskirtsStructuresInScene,
    outskirtsStructuresOnLink,
    outskirtsStructuresOutsideScene,
    outskirtsTilesTotal,
    outskirtsTilesEmpty,
    emptyOutskirtsRatio,
    standaloneFrontierOutpostPropsCount,
    frontierOutpostPropsTotal,
    frontierOutpostPropsOutsideDistricts,
    scenesCount: Math.max(sceneSites.length, vignettes.length),
    sceneKindsCount: sceneKinds.length,
    sceneKinds,
    roadEndsNotAtPlace,
    orphanAsphaltFragments,
    asphaltOnWaterNoStructure,
    edgePortalsCount: edgePortals.length,
    hasAtLeastTwoEdgePortals: edgePortals.length >= 2,
    settlementCount,
    hasSettlementLoop,
    threePlusSettlementsNoLoop: settlementCount >= 3 && !hasSettlementLoop,
    generationMetrics,
  };
}
