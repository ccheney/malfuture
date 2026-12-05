/**
 * Pure map invariant & structure audit module.
 * Must remain strictly independent of src/engine, src/ui, and src/ai.
 */

import { WAVE6_PASSABLE_PROP_TYPES } from '../../assets/cityPropsWave6.js';
import { WAVE7_PASSABLE_PROP_TYPES } from '../../assets/cityPropsWave7.js';
import type { MapDataFields, MapGenerationMetrics } from './constants.js';
import { coverFieldWalkSpread, nearestCoverFieldWalkPerSpawn } from './coverFields.js';
import { buildWalkableOutskirtsMask } from './landUse.js';
import { buildLinkLaneClearanceMask } from './networkDressing.js';
import { DEFAULT_SCENE_KITS } from './sceneKits/index.js';
import {
  ROAD_LINK_CLASSES,
  countPavedConnectedBases,
  distanceToPath,
  findHighwayJunctions,
  findPipelineCrossings,
  getPlaceById,
  hasAlternateRoadRoute,
  isBridgePropOnValidGraphSite,
  type Link,
  type Place,
  type WorldGraph,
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
  'deadTree',
  'stumpCluster',
  'boulderField',
  'rockSpire',
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
  'scavengerDroneFlock',
  'dustDevilVortex',
  'ashMothSwarm',
]);

const NON_BLOCKING_AMBIENT_PROPS = new Set([
  'treeCluster',
  'bushMoss',
  'sporeFern',
  'rockCrag',
  'acidIslet',
  'skyDrone',
  'reedBed',
  'dryGrassTuft',
  'thornScrub',
  'marshFungus',
  'scavengerDroneFlock',
  'dustDevilVortex',
  'ashMothSwarm',
]);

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

const WALK_INF = 0x3fffffff;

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

export type RuleAnchorKind =
  | 'techLandmark'
  | 'garrison'
  | 'salvageRelay'
  | 'cache'
  | 'vault'
  | 'relic'
  | 'stealthPark'
  | 'waystation'
  | 'choke'
  | 'cryoLeak';

export interface AnchorFairnessEntry {
  kind: RuleAnchorKind;
  id: string;
  subType?: string;
  tx: number;
  tz: number;
  spawnDistances: number[];
  nearestSpawnIndex: number;
  nearestSpawnDistance: number;
  secondNearestSpawnDistance: number;
  contestedDiffRatio: number;
  allSpawnsSpreadRatio: number;
}

export interface AnchorKindFairnessSummary {
  count: number;
  nearestSpawnDistancesByPlayer: number[];
  mirroredSpreadRatio: number;
  maxContestedDiffRatio: number;
  avgContestedDiffRatio: number;
}

export interface AnchorFairnessReport {
  totalRuleAnchors: number;
  unreachableAnchorsCount: number;
  newRuleAnchorsCount: number;
  newRuleAnchorsCap: number;
  substationCount: number;
  watchPostCount: number;
  fortifiedRuinCount: number;
  cryoPumpCount: number;
  substationMirroredSpreadRatio: number;
  watchPostMirroredSpreadRatio: number;
  maxNewMirroredSpreadRatio: number;
  maxUniqueLandmarkContestedDiffRatio: number;
  maxFortifiedRuinContestedDiffRatio: number;
  maxRelayContestedDiffRatio: number;
  maxContestedSetDiffRatio: number;
  minAnchorSpawnDistance: number;
  anchorsWithin18TilesCount: number;
  maxTechLandmarkContestedDiffRatio: number;
  avgTechLandmarkContestedDiffRatio: number;
  maxMirroredSpreadRatio: number;
  maxContestedDiffRatio: number;
  byKind: Record<RuleAnchorKind, AnchorKindFairnessSummary>;
  techLandmarks: AnchorFairnessEntry[];
  anchors: AnchorFairnessEntry[];
}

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
  cutCrossingsDisconnectingSpawnsCount: number;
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
  scenicScenesCount: number;
  ruleScenesCount: number;
  kitsAvailableCount: number;
  sceneKindsCount: number;
  sceneKinds: string[];
  roadServedScenesCount: number;
  roadServedScenesMissingSpurCount: number;
  spawnToSpawnPathDeltaRatio: number;
  linkLaneBlockingViolationsCount: number;
  anchorFairness: AnchorFairnessReport;
  roadEndsNotAtPlace: number;
  orphanAsphaltFragments: number;
  asphaltOnWaterNoStructure: number;
  edgePortalsCount: number;
  hasAtLeastTwoEdgePortals: boolean;
  settlementCount: number;
  hasSettlementLoop: boolean;
  threePlusSettlementsNoLoop: boolean;
  signTruth: SignTruthReport;
  coverFieldsCount: number;
  coverFieldsWithin18TilesCount: number;
  coverFieldsRuleOverlapCount: number;
  coverFieldsMinSpawnDistance: number;
  /** Per spawn, walk distance in tiles to its nearest cover field (#112); `Infinity` when none is reachable. */
  coverFieldsNearestWalkPerSpawn: number[];
  /** `(max - min) / mean` of `coverFieldsNearestWalkPerSpawn`; 0 with no field or fewer than two spawns. */
  coverFieldsWalkSpread: number;
  generationMetrics: MapGenerationMetrics;
}

export type WayfindingSignKind = 'destination' | 'gateway' | 'crossing' | 'portal' | 'hazard' | 'closed_road';

export interface WayfindingSignDestination {
  placeName: string;
  placeId?: number;
  distanceTiles: number;
}

export interface WayfindingSignSpec {
  id: string;
  kind: WayfindingSignKind;
  tx: number;
  tz: number;
  propType?: string;
  destinations?: WayfindingSignDestination[];
  hazardKind?: string;
  hazardId?: string | number;
  closedLinkId?: number;
}

export interface SignTruthReport {
  totalSigns: number;
  destinationSignsCount: number;
  unreachableOrMissingDestinationCount: number;
  distanceMismatchCount: number;
  maxDistanceErrorTiles: number;
  hazardsTotal: number;
  hazardsWithWarningSignCount: number;
  hazardsMissingWarningSignCount: number;
  hazardWarningCoverageRatio: number;
  closedRoadSignsCount: number;
  violations: string[];
  passed: boolean;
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

function isBlockingAuditPropType(type: string): boolean {
  return (
    !WAVE6_PASSABLE_PROP_TYPES.has(type) &&
    !WAVE7_PASSABLE_PROP_TYPES.has(type) &&
    !NON_BLOCKING_AMBIENT_PROPS.has(type)
  );
}

function isWalkableAuditTile(biomes: Uint8Array, walkGrid: Uint8Array, idx: number): boolean {
  if (walkGrid[idx] !== 1) return false;
  const b = biomes[idx];
  return b !== AUDIT_BIOME.CLIFF && b !== AUDIT_BIOME.WATER && b !== AUDIT_BIOME.SEEP;
}

function canStepAuditTile(biomes: Uint8Array, heights: Float32Array, aIdx: number, bIdx: number): boolean {
  if (biomes[aIdx] === AUDIT_BIOME.RAMP || biomes[bIdx] === AUDIT_BIOME.RAMP) return true;
  return Math.abs(heights[aIdx] - heights[bIdx]) <= 1.45;
}

function findNearestWalkableAuditTile(
  tx: number,
  tz: number,
  size: number,
  biomes: Uint8Array,
  walkGrid: Uint8Array,
  blockedProps: Uint8Array | null
): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const cIdx = cz * size + cx;
  if (isWalkableAuditTile(biomes, walkGrid, cIdx) && (!blockedProps || !blockedProps[cIdx])) return cIdx;
  let best = -1;
  let bestR2 = Infinity;
  for (let dz = -6; dz <= 6; dz++) {
    const nz = cz + dz;
    if (nz < 0 || nz >= size) continue;
    for (let dx = -6; dx <= 6; dx++) {
      const nx = cx + dx;
      if (nx < 0 || nx >= size) continue;
      const idx = nz * size + nx;
      if (!isWalkableAuditTile(biomes, walkGrid, idx) || (blockedProps && blockedProps[idx])) continue;
      const r2 = dx * dx + dz * dz;
      if (r2 < bestR2 || (r2 === bestR2 && idx < best)) {
        bestR2 = r2;
        best = idx;
      }
    }
  }
  return best;
}

function computeSpawnWalkCosts(
  mapData: MapDataFields,
  startTx: number,
  startTz: number,
  blockedProps: Uint8Array | null
): { startIdx: number; costs: Int32Array } {
  const size = mapData.size;
  const N = size * size;
  const { biomes, heights, walkGrid } = mapData;
  const costs = new Int32Array(N);
  costs.fill(WALK_INF);

  const startIdx = findNearestWalkableAuditTile(startTx, startTz, size, biomes, walkGrid, blockedProps);
  if (startIdx < 0) return { startIdx: -1, costs };

  costs[startIdx] = 0;
  const buckets: number[][] = [[], [], [], [], [], [], [], []];
  buckets[0].push(startIdx);
  let active = 1;
  let curCost = 0;
  let head = 0;

  while (active > 0) {
    let slot = curCost & 7;
    while (head >= buckets[slot].length) {
      buckets[slot].length = 0;
      head = 0;
      curCost++;
      slot = curCost & 7;
    }
    const cur = buckets[slot][head++];
    active--;
    if (costs[cur] !== curCost) continue;

    const cx = cur % size;
    const cz = (cur - cx) / size;
    for (let d = 0; d < OCTO_WEIGHTED.length; d++) {
      const [ox, oz, w] = OCTO_WEIGHTED[d];
      const nx = cx + ox;
      const nz = cz + oz;
      if (nx < 0 || nx >= size || nz < 0 || nz >= size) continue;
      const nIdx = nz * size + nx;
      if (!isWalkableAuditTile(biomes, walkGrid, nIdx) || (blockedProps && blockedProps[nIdx])) continue;
      if (!canStepAuditTile(biomes, heights, cur, nIdx)) continue;
      if (d >= 4) {
        const axIdx = cz * size + nx;
        const azIdx = nz * size + cx;
        if (
          !isWalkableAuditTile(biomes, walkGrid, axIdx) ||
          (blockedProps && blockedProps[axIdx]) ||
          !canStepAuditTile(biomes, heights, cur, axIdx) ||
          !isWalkableAuditTile(biomes, walkGrid, azIdx) ||
          (blockedProps && blockedProps[azIdx]) ||
          !canStepAuditTile(biomes, heights, cur, azIdx)
        ) {
          continue;
        }
      }
      const nextCost = curCost + w;
      if (nextCost < costs[nIdx]) {
        costs[nIdx] = nextCost;
        buckets[nextCost & 7].push(nIdx);
        active++;
      }
    }
  }

  return { startIdx, costs };
}

function measureAnchorWalkDist(costs: Int32Array, size: number, tx: number, tz: number): number {
  const cx = clampInt(Math.round(tx), 0, size - 1);
  const cz = clampInt(Math.round(tz), 0, size - 1);
  const cVal = costs[cz * size + cx];
  if (cVal < WALK_INF) return Math.round((cVal / 5) * 100) / 100;

  for (const radius of [2, 4]) {
    let best = WALK_INF;
    const r2 = radius * radius;
    for (let dz = -radius; dz <= radius; dz++) {
      const nz = cz + dz;
      if (nz < 0 || nz >= size) continue;
      for (let dx = -radius; dx <= radius; dx++) {
        if (dx * dx + dz * dz > r2) continue;
        const nx = cx + dx;
        if (nx < 0 || nx >= size) continue;
        const val = costs[nz * size + nx];
        if (val < best) best = val;
      }
    }
    if (best < WALK_INF) return Math.round((best / 5) * 100) / 100;
  }
  return Infinity;
}

function buildAnchorFairnessReport(
  mapData: MapDataFields,
  spawnFields: ReadonlyArray<{ startIdx: number; costs: Int32Array }>
): AnchorFairnessReport {
  const size = mapData.size;
  const spawnCount = spawnFields.length;
  const kinds: RuleAnchorKind[] = [
    'techLandmark',
    'garrison',
    'salvageRelay',
    'cache',
    'vault',
    'relic',
    'stealthPark',
    'waystation',
    'choke',
    'cryoLeak',
  ];

  const rawAnchors: Array<{ kind: RuleAnchorKind; id: string; subType?: string; tx: number; tz: number }> = [];
  for (let i = 0; i < (mapData.techLandmarks || []).length; i++) {
    const a = mapData.techLandmarks![i];
    rawAnchors.push({
      kind: 'techLandmark',
      id: a.id || `techLandmark_${i}`,
      subType: a.type || a.kind,
      tx: a.tx,
      tz: a.tz,
    });
  }
  for (let i = 0; i < (mapData.garrisons || []).length; i++) {
    const a = mapData.garrisons![i];
    rawAnchors.push({ kind: 'garrison', id: a.id || `garrison_${i}`, subType: a.type, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.salvageNodes || []).length; i++) {
    const a = mapData.salvageNodes[i];
    rawAnchors.push({ kind: 'salvageRelay', id: `relay_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.cacheSpawns || []).length; i++) {
    const a = mapData.cacheSpawns![i];
    rawAnchors.push({ kind: 'cache', id: a.id || `cache_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.vaultSpawns || []).length; i++) {
    const a = mapData.vaultSpawns![i];
    rawAnchors.push({ kind: 'vault', id: a.id || `vault_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.relicSpawns || []).length; i++) {
    const a = mapData.relicSpawns![i];
    rawAnchors.push({ kind: 'relic', id: a.id || `relic_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.stealthParks || []).length; i++) {
    const a = mapData.stealthParks![i];
    rawAnchors.push({ kind: 'stealthPark', id: a.id || `stealth_park_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.waystations || []).length; i++) {
    const a = mapData.waystations![i];
    rawAnchors.push({ kind: 'waystation', id: a.id || `waystation_${i}`, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.collapsibleChokes || []).length; i++) {
    const a = mapData.collapsibleChokes![i];
    rawAnchors.push({ kind: 'choke', id: a.id || `choke_${i}`, subType: a.type, tx: a.tx, tz: a.tz });
  }
  for (let i = 0; i < (mapData.cryoLeaks || []).length; i++) {
    const a = mapData.cryoLeaks![i];
    rawAnchors.push({
      kind: 'cryoLeak',
      id: a.id || `cryo_leak_${i}`,
      subType: 'cryo_pump_station',
      tx: a.pumpTx ?? a.tx,
      tz: a.pumpTz ?? a.tz,
    });
  }

  let unreachableAnchorsCount = 0;
  const anchors: AnchorFairnessEntry[] = rawAnchors.map((raw) => {
    const spawnDistances = spawnFields.map((sf) => measureAnchorWalkDist(sf.costs, size, raw.tx, raw.tz));
    let nearestIdx = 0;
    let d0 = Infinity;
    let d1 = Infinity;
    let dMax = 0;
    let sum = 0;
    let finiteCount = 0;

    for (let si = 0; si < spawnDistances.length; si++) {
      const d = spawnDistances[si];
      if (!Number.isFinite(d)) {
        unreachableAnchorsCount++;
        continue;
      }
      finiteCount++;
      sum += d;
      if (d > dMax) dMax = d;
      if (d < d0) {
        d1 = d0;
        d0 = d;
        nearestIdx = si;
      } else if (d < d1) {
        d1 = d;
      }
    }

    const contestedDiffRatio =
      spawnDistances.length < 2
        ? 0
        : Number.isFinite(d0) && Number.isFinite(d1)
          ? Math.round(((d1 - d0) / Math.max(1, (d0 + d1) * 0.5)) * 10000) / 10000
          : 1;
    const mean = finiteCount > 0 ? sum / finiteCount : 0;
    const allSpawnsSpreadRatio =
      spawnDistances.length < 2
        ? 0
        : finiteCount === spawnDistances.length && mean > 0
          ? Math.round(((dMax - d0) / Math.max(1, mean)) * 10000) / 10000
          : 1;

    return {
      kind: raw.kind,
      id: raw.id,
      ...(raw.subType ? { subType: raw.subType } : {}),
      tx: raw.tx,
      tz: raw.tz,
      spawnDistances,
      nearestSpawnIndex: nearestIdx,
      nearestSpawnDistance: d0,
      secondNearestSpawnDistance: d1,
      contestedDiffRatio,
      allSpawnsSpreadRatio,
    };
  });

  const byKind = {} as Record<RuleAnchorKind, AnchorKindFairnessSummary>;
  let maxMirroredSpreadRatio = 0;
  let maxContestedDiffRatio = 0;

  for (const kind of kinds) {
    const entries = anchors.filter((a) => a.kind === kind);
    const nearestByPlayer: number[] = new Array(spawnCount).fill(Infinity);
    let maxContested = 0;
    let sumContested = 0;

    for (let ei = 0; ei < entries.length; ei++) {
      const e = entries[ei];
      if (e.contestedDiffRatio > maxContested) maxContested = e.contestedDiffRatio;
      sumContested += e.contestedDiffRatio;
      for (let si = 0; si < spawnCount; si++) {
        const d = e.spawnDistances[si];
        if (d < nearestByPlayer[si]) nearestByPlayer[si] = d;
      }
    }

    let mirroredSpreadRatio = 0;
    if (entries.length > 0 && spawnCount >= 2) {
      const allFinite = nearestByPlayer.every((d) => Number.isFinite(d));
      if (!allFinite) {
        mirroredSpreadRatio = 1;
      } else {
        let minP = Infinity;
        let maxP = 0;
        let sumP = 0;
        for (let si = 0; si < spawnCount; si++) {
          const d = nearestByPlayer[si];
          if (d < minP) minP = d;
          if (d > maxP) maxP = d;
          sumP += d;
        }
        const meanP = sumP / spawnCount;
        mirroredSpreadRatio = Math.round(((maxP - minP) / Math.max(1, meanP)) * 10000) / 10000;
      }
    }

    const avgContestedDiffRatio = entries.length > 0 ? Math.round((sumContested / entries.length) * 10000) / 10000 : 0;
    if (mirroredSpreadRatio > maxMirroredSpreadRatio) maxMirroredSpreadRatio = mirroredSpreadRatio;
    if (maxContested > maxContestedDiffRatio) maxContestedDiffRatio = maxContested;

    byKind[kind] = {
      count: entries.length,
      nearestSpawnDistancesByPlayer: nearestByPlayer,
      mirroredSpreadRatio,
      maxContestedDiffRatio: maxContested,
      avgContestedDiffRatio,
    };
  }

  const techLandmarks = anchors.filter((a) => a.kind === 'techLandmark');
  const maxTechLandmarkContestedDiffRatio = byKind.techLandmark.maxContestedDiffRatio;
  const avgTechLandmarkContestedDiffRatio = byKind.techLandmark.avgContestedDiffRatio;

  const computeMirroredSpread = (entries: ReadonlyArray<AnchorFairnessEntry>): number => {
    if (entries.length === 0 || spawnCount < 2) return 0;
    const nearestByPlayer: number[] = new Array(spawnCount).fill(Infinity);
    for (let ei = 0; ei < entries.length; ei++) {
      for (let si = 0; si < spawnCount; si++) {
        const d = entries[ei].spawnDistances[si];
        if (d < nearestByPlayer[si]) nearestByPlayer[si] = d;
      }
    }
    if (!nearestByPlayer.every((d) => Number.isFinite(d))) return 1;
    let minP = Infinity;
    let maxP = 0;
    let sumP = 0;
    for (let si = 0; si < spawnCount; si++) {
      const d = nearestByPlayer[si];
      if (d < minP) minP = d;
      if (d > maxP) maxP = d;
      sumP += d;
    }
    const meanP = sumP / spawnCount;
    return Math.round(((maxP - minP) / Math.max(1, meanP)) * 10000) / 10000;
  };

  const substations = techLandmarks.filter((a) => a.subType === 'substation');
  const watchPosts = techLandmarks.filter((a) => a.subType === 'watch_post');
  const uniqueLandmarks = techLandmarks.filter((a) => a.subType !== 'substation' && a.subType !== 'watch_post');
  const fortifiedRuins = anchors.filter((a) => a.kind === 'garrison' && a.subType === 'fortified_ruin');
  const relays = anchors.filter((a) => a.kind === 'salvageRelay');
  const cryoPumps = anchors.filter((a) => a.kind === 'cryoLeak');

  const substationCount = substations.length;
  const watchPostCount = watchPosts.length;
  const fortifiedRuinCount = fortifiedRuins.length;
  const cryoPumpCount = cryoPumps.length;
  const newRuleAnchorsCount = substationCount + watchPostCount + fortifiedRuinCount + cryoPumpCount;
  const newRuleAnchorsCap = 2 * spawnCount + 4;

  const substationMirroredSpreadRatio = computeMirroredSpread(substations);
  const watchPostMirroredSpreadRatio = computeMirroredSpread(watchPosts);
  const maxNewMirroredSpreadRatio = Math.max(substationMirroredSpreadRatio, watchPostMirroredSpreadRatio);

  const maxOf = (entries: ReadonlyArray<AnchorFairnessEntry>): number => {
    let m = 0;
    for (let i = 0; i < entries.length; i++) {
      if (entries[i].contestedDiffRatio > m) m = entries[i].contestedDiffRatio;
    }
    return m;
  };
  const maxUniqueLandmarkContestedDiffRatio = maxOf(uniqueLandmarks);
  const maxFortifiedRuinContestedDiffRatio = maxOf(fortifiedRuins);
  const maxRelayContestedDiffRatio = maxOf(relays);
  const maxContestedSetDiffRatio = Math.max(
    maxUniqueLandmarkContestedDiffRatio,
    maxFortifiedRuinContestedDiffRatio,
    maxRelayContestedDiffRatio
  );

  const spawns = mapData.spawns || [];
  let minAnchorSpawnDistance = anchors.length > 0 ? Infinity : 0;
  let anchorsWithin18TilesCount = 0;
  for (let i = 0; i < anchors.length; i++) {
    const a = anchors[i];
    let minEuclid = Infinity;
    for (let si = 0; si < spawns.length; si++) {
      const d = Math.hypot(a.tx - spawns[si].tx, a.tz - spawns[si].tz);
      if (d < minEuclid) minEuclid = d;
    }
    const effDist = Math.min(a.nearestSpawnDistance, minEuclid);
    if (effDist < minAnchorSpawnDistance) minAnchorSpawnDistance = Math.round(effDist * 100) / 100;
    if (effDist < 18) anchorsWithin18TilesCount++;
  }

  return {
    totalRuleAnchors: anchors.length,
    unreachableAnchorsCount,
    newRuleAnchorsCount,
    newRuleAnchorsCap,
    substationCount,
    watchPostCount,
    fortifiedRuinCount,
    cryoPumpCount,
    substationMirroredSpreadRatio,
    watchPostMirroredSpreadRatio,
    maxNewMirroredSpreadRatio,
    maxUniqueLandmarkContestedDiffRatio,
    maxFortifiedRuinContestedDiffRatio,
    maxRelayContestedDiffRatio,
    maxContestedSetDiffRatio,
    minAnchorSpawnDistance,
    anchorsWithin18TilesCount,
    maxTechLandmarkContestedDiffRatio,
    avgTechLandmarkContestedDiffRatio,
    maxMirroredSpreadRatio,
    maxContestedDiffRatio,
    byKind,
    techLandmarks,
    anchors,
  };
}

const HAZARD_PERIMETER_SIGN_PROPS = new Set<string>([
  'jerseyBarrierRun',
  'checkpointBarricade',
  'concreteRetainingWall',
  'pipelineJunctionValve',
  'cantileverSignMast',
  'crosswalkSignalArch',
  'chevronPostRow',
]);

const CAUSEWAY_HOST_SIGN_PROPS = new Set<string>([
  'neonLanternArch',
  'highwayGantrySpan',
  'causewayCulvert',
  'roofedTunnelPortal',
]);

const DESTINATION_SIGN_PROPS = new Set<string>(['highwayGantrySpan', 'cantileverSignMast', 'highwayTollBooth']);

function computePolylineLengthTiles(path: ReadonlyArray<readonly [number, number]>): number {
  let len = 0;
  for (let i = 0; i < path.length - 1; i++) {
    len += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  }
  return len;
}

function projectPointAlongPolyline(
  tx: number,
  tz: number,
  path: ReadonlyArray<readonly [number, number]>
): { distFromStart: number; distToEnd: number; perpDist: number } {
  if (path.length === 0) return { distFromStart: 0, distToEnd: 0, perpDist: Infinity };
  if (path.length === 1) {
    const d = Math.hypot(tx - path[0][0], tz - path[0][1]);
    return { distFromStart: 0, distToEnd: 0, perpDist: d };
  }
  const totalLen = computePolylineLengthTiles(path);
  let accum = 0;
  let bestPerp = Infinity;
  let bestAlong = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 1e-6) continue;
    const rawT = ((tx - ax) * dx + (tz - az) * dz) / (segLen * segLen);
    const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
    const px = ax + dx * t;
    const pz = az + dz * t;
    const perp = Math.hypot(tx - px, tz - pz);
    if (perp < bestPerp) {
      bestPerp = perp;
      bestAlong = accum + t * segLen;
    }
    accum += segLen;
  }
  return {
    distFromStart: bestAlong,
    distToEnd: Math.max(0, totalLen - bestAlong),
    perpDist: bestPerp,
  };
}

type RoadAdjMap = Map<number, Array<{ to: number; weight: number }>>;

function buildIntactRoadAdjacency(graph: WorldGraph): RoadAdjMap {
  const adj: RoadAdjMap = new Map();
  for (let i = 0; i < graph.links.length; i++) {
    const l = graph.links[i];
    if (!l || l.state !== 'intact' || !ROAD_LINK_CLASSES.has(l.cls)) continue;
    const w = computePolylineLengthTiles(l.path);
    let aList = adj.get(l.from);
    if (!aList) {
      aList = [];
      adj.set(l.from, aList);
    }
    aList.push({ to: l.to, weight: w });
    if (l.to !== l.from) {
      let bList = adj.get(l.to);
      if (!bList) {
        bList = [];
        adj.set(l.to, bList);
      }
      bList.push({ to: l.from, weight: w });
    }
  }
  return adj;
}

function computeRoadDistancesFromPlace(adj: RoadAdjMap, startPlaceId: number): Map<number, number> {
  const dist = new Map<number, number>();
  dist.set(startPlaceId, 0);
  if (!adj.has(startPlaceId)) return dist;
  const visited = new Set<number>();
  const pq: Array<{ id: number; d: number }> = [{ id: startPlaceId, d: 0 }];

  while (pq.length > 0) {
    let minIdx = 0;
    for (let i = 1; i < pq.length; i++) {
      if (pq[i].d < pq[minIdx].d) minIdx = i;
    }
    const cur = pq.splice(minIdx, 1)[0];
    if (visited.has(cur.id)) continue;
    visited.add(cur.id);
    const edges = adj.get(cur.id);
    if (!edges) continue;
    for (let i = 0; i < edges.length; i++) {
      const e = edges[i];
      const nd = cur.d + e.weight;
      const prev = dist.get(e.to);
      if (prev === undefined || nd < prev) {
        dist.set(e.to, nd);
        pq.push({ id: e.to, d: nd });
      }
    }
  }

  return dist;
}

function findNearestIntactRoadLink(
  intactRoadLinks: ReadonlyArray<Link>,
  tx: number,
  tz: number,
  maxDist = 6.5
): { link: Link; distFromStart: number; distToEnd: number; perpDist: number } | null {
  let bestLink: Link | null = null;
  let bestProj = { distFromStart: 0, distToEnd: 0, perpDist: maxDist };
  for (let i = 0; i < intactRoadLinks.length; i++) {
    const link = intactRoadLinks[i];
    const proj = projectPointAlongPolyline(tx, tz, link.path);
    if (proj.perpDist <= bestProj.perpDist) {
      bestProj = proj;
      bestLink = link;
    }
  }
  return bestLink ? { link: bestLink, ...bestProj } : null;
}

interface RoadGraphQueryCtx {
  graph: WorldGraph;
  adj: RoadAdjMap;
  intactRoadLinks: Link[];
  distCache: Map<number, Map<number, number>>;
}

function createRoadGraphQueryCtx(graph: WorldGraph): RoadGraphQueryCtx {
  return {
    graph,
    adj: buildIntactRoadAdjacency(graph),
    intactRoadLinks: graph.links.filter((l) =>
      Boolean(l && l.state === 'intact' && ROAD_LINK_CLASSES.has(l.cls) && l.path.length >= 2)
    ),
    distCache: new Map<number, Map<number, number>>(),
  };
}

function getCachedRoadDists(ctx: RoadGraphQueryCtx, pid: number): Map<number, number> {
  let cached = ctx.distCache.get(pid);
  if (!cached) {
    cached = computeRoadDistancesFromPlace(ctx.adj, pid);
    ctx.distCache.set(pid, cached);
  }
  return cached;
}

interface SignRoadAnchor {
  nearPlaceDists: Map<number, number> | null;
  fromDists: Map<number, number> | null;
  distFromStart: number;
  toDists: Map<number, number> | null;
  distToEnd: number;
}

function resolveSignRoadAnchor(ctx: RoadGraphQueryCtx, signTx: number, signTz: number): SignRoadAnchor {
  let nearPlace: Place | null = null;
  let nearPlaceDist = 3.0;
  for (let i = 0; i < ctx.graph.places.length; i++) {
    const p = ctx.graph.places[i];
    if (!ctx.adj.has(p.id)) continue;
    const d = Math.hypot(p.tx - signTx, p.tz - signTz);
    if (d <= nearPlaceDist) {
      nearPlaceDist = d;
      nearPlace = p;
    }
  }
  const roadHit = findNearestIntactRoadLink(ctx.intactRoadLinks, signTx, signTz, 7.5);
  return {
    nearPlaceDists: nearPlace ? getCachedRoadDists(ctx, nearPlace.id) : null,
    fromDists: roadHit ? getCachedRoadDists(ctx, roadHit.link.from) : null,
    distFromStart: roadHit ? roadHit.distFromStart : 0,
    toDists: roadHit ? getCachedRoadDists(ctx, roadHit.link.to) : null,
    distToEnd: roadHit ? roadHit.distToEnd : 0,
  };
}

function getAnchoredSignToPlaceDistance(anchor: SignRoadAnchor, targetPlaceId: number): number {
  let bestDist = Infinity;
  if (anchor.nearPlaceDists) {
    const d = anchor.nearPlaceDists.get(targetPlaceId);
    if (d !== undefined) bestDist = Math.min(bestDist, d);
  }
  if (anchor.fromDists) {
    const dFrom = anchor.fromDists.get(targetPlaceId);
    if (dFrom !== undefined) bestDist = Math.min(bestDist, anchor.distFromStart + dFrom);
  }
  if (anchor.toDists) {
    const dTo = anchor.toDists.get(targetPlaceId);
    if (dTo !== undefined) bestDist = Math.min(bestDist, anchor.distToEnd + dTo);
  }
  return bestDist;
}

interface HazardAnchorSpec {
  id: string;
  kind: string;
  tx: number;
  tz: number;
}

function collectMapHazards(mapData: MapDataFields): HazardAnchorSpec[] {
  const hazards: HazardAnchorSpec[] = [];
  const geoVents = mapData.geoVents || [];
  for (let i = 0; i < geoVents.length; i++) {
    const gv = geoVents[i];
    hazards.push({ id: String(gv.id ?? `geo_vent_${i}`), kind: 'heat', tx: gv.tx, tz: gv.tz });
  }
  const cryoLeaks = mapData.cryoLeaks || [];
  for (let i = 0; i < cryoLeaks.length; i++) {
    const cl = cryoLeaks[i];
    hazards.push({
      id: String(cl.id ?? `cryo_leak_${i}`),
      kind: 'cryo',
      tx: cl.pumpTx ?? cl.tx,
      tz: cl.pumpTz ?? cl.tz,
    });
  }
  const transformers = mapData.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const st = transformers[i];
    hazards.push({ id: String(st.id ?? `transformer_${i}`), kind: 'emp', tx: st.tx, tz: st.tz });
  }
  const stealthParks = mapData.stealthParks || [];
  for (let i = 0; i < stealthParks.length; i++) {
    const sp = stealthParks[i];
    hazards.push({ id: String(sp.id ?? `stealth_park_${i}`), kind: 'stealth', tx: sp.tx, tz: sp.tz });
  }
  const chokes = mapData.collapsibleChokes || [];
  for (let i = 0; i < chokes.length; i++) {
    const ch = chokes[i];
    hazards.push({ id: String(ch.id ?? `choke_${i}`), kind: 'choke', tx: ch.tx, tz: ch.tz });
  }
  const sites = mapData.sceneSites || [];
  for (let i = 0; i < sites.length; i++) {
    const s = sites[i];
    if (!s || !s.hazardKind) continue;
    if (hazards.some((h) => h.kind === s.hazardKind && Math.hypot(h.tx - s.tx, h.tz - s.tz) <= 5.0)) continue;
    hazards.push({ id: String(s.anchorId ?? s.id), kind: s.hazardKind, tx: s.tx, tz: s.tz });
  }
  return hazards;
}

/**
 * Derive canonical worldGraph wayfinding sign data purely from `MapDataFields`
 * (`worldGraph`, `props`, `sceneSites`, and hazard anchors) with zero engine/UI/AI imports.
 */
export function deriveWayfindingSigns(mapData: MapDataFields): WayfindingSignSpec[] {
  const signs: WayfindingSignSpec[] = [];
  const graph = mapData.worldGraph;
  const tileSize = mapData.tileSize || 2;
  const props = mapData.props || [];

  if (graph && Array.isArray(graph.places) && Array.isArray(graph.links)) {
    const queryCtx = createRoadGraphQueryCtx(graph);
    const namedDestinations = graph.places.filter(
      (p) =>
        p &&
        typeof p.name === 'string' &&
        p.name.trim().length > 0 &&
        (p.kind === 'district' || p.kind === 'base' || p.kind === 'portal' || p.kind === 'scene')
    );

    let destIdx = 0;
    for (let i = 0; i < props.length; i++) {
      const pr = props[i];
      if (!pr || !DESTINATION_SIGN_PROPS.has(pr.type)) continue;
      const stx = Math.round(pr.x / tileSize);
      const stz = Math.round(pr.z / tileSize);

      const nearSevered = graph.links.find(
        (l) => l.state === 'severed' && l.path.length >= 2 && distanceToPath(stx, stz, l.path) <= 6.5
      );
      if (nearSevered) {
        signs.push({
          id: `sign_closed_${nearSevered.id}_${destIdx++}`,
          kind: 'closed_road',
          tx: stx,
          tz: stz,
          propType: pr.type,
          closedLinkId: nearSevered.id,
        });
        continue;
      }

      const roadHit = findNearestIntactRoadLink(queryCtx.intactRoadLinks, stx, stz, 7.5);
      if (!roadHit) continue;

      const anchor = resolveSignRoadAnchor(queryCtx, stx, stz);
      const reachable: Array<{ place: Place; dist: number }> = [];
      for (let pi = 0; pi < namedDestinations.length; pi++) {
        const destPlace = namedDestinations[pi];
        const dist = getAnchoredSignToPlaceDistance(anchor, destPlace.id);
        if (!Number.isFinite(dist) || dist < 4.0) continue;
        reachable.push({ place: destPlace, dist });
      }
      reachable.sort((a, b) => a.dist - b.dist || a.place.id - b.place.id);
      if (reachable.length > 0) {
        const picked = reachable.slice(0, 2).map((r) => ({
          placeName: r.place.name,
          placeId: r.place.id,
          distanceTiles: Math.round(r.dist),
        }));
        signs.push({
          id: `sign_dest_${pr.id ?? destIdx}`,
          kind: 'destination',
          tx: stx,
          tz: stz,
          propType: pr.type,
          destinations: picked,
        });
        destIdx++;
      }
    }

    for (let i = 0; i < graph.links.length; i++) {
      const l = graph.links[i];
      if (l.state !== 'severed' || l.path.length < 2) continue;
      if (signs.some((s) => s.kind === 'closed_road' && s.closedLinkId === l.id)) continue;
      const mid = l.path[Math.floor(l.path.length / 2)];
      signs.push({
        id: `sign_closed_${l.id}`,
        kind: 'closed_road',
        tx: mid[0],
        tz: mid[1],
        closedLinkId: l.id,
      });
    }
  }

  const hazards = collectMapHazards(mapData);
  const maxHazardSignDistSq = 8 * tileSize * (8 * tileSize);
  for (let hi = 0; hi < hazards.length; hi++) {
    const hz = hazards[hi];
    const hwx = (hz.tx + 0.5) * tileSize;
    const hwz = (hz.tz + 0.5) * tileSize;
    const warningProp =
      props.find((pr) => {
        if (!pr || !HAZARD_PERIMETER_SIGN_PROPS.has(pr.type)) return false;
        const dx = pr.x - hwx;
        const dz = pr.z - hwz;
        return dx * dx + dz * dz <= maxHazardSignDistSq;
      }) ||
      props.find((pr) => {
        if (!pr || !CAUSEWAY_HOST_SIGN_PROPS.has(pr.type)) return false;
        const dx = pr.x - hwx;
        const dz = pr.z - hwz;
        return dx * dx + dz * dz <= maxHazardSignDistSq;
      });
    if (warningProp) {
      signs.push({
        id: `sign_hazard_${hz.kind}_${hz.id}`,
        kind: 'hazard',
        tx: Math.round(warningProp.x / tileSize),
        tz: Math.round(warningProp.z / tileSize),
        propType: warningProp.type,
        hazardKind: hz.kind,
        hazardId: hz.id,
      });
    }
  }

  return signs;
}

/**
 * Audit canonical worldGraph wayfinding sign truth:
 * - 0 destination signs naming an unreachable or missing place
 * - All destination sign distances match worldGraph path length within 1 tile
 * - 100% of hazards have a perimeter warning sign
 */
export function auditSignTruth(
  mapData: MapDataFields,
  customSigns?: ReadonlyArray<WayfindingSignSpec>
): SignTruthReport {
  const graph = mapData.worldGraph;
  const signs: ReadonlyArray<WayfindingSignSpec> =
    customSigns ??
    (mapData as MapDataFields & { wayfindingSigns?: WayfindingSignSpec[] }).wayfindingSigns ??
    deriveWayfindingSigns(mapData);

  const placeById = new Map<number, Place>();
  const placeByName = new Map<string, Place>();
  if (graph && Array.isArray(graph.places)) {
    for (let i = 0; i < graph.places.length; i++) {
      const p = graph.places[i];
      if (!p) continue;
      placeById.set(p.id, p);
      if (typeof p.name === 'string' && p.name.trim()) {
        placeByName.set(p.name.trim().toLowerCase(), p);
      }
    }
  }

  const queryCtx = graph ? createRoadGraphQueryCtx(graph) : null;
  const violations: string[] = [];
  let destinationSignsCount = 0;
  let unreachableOrMissingDestinationCount = 0;
  let distanceMismatchCount = 0;
  let maxDistanceErrorTiles = 0;
  let closedRoadSignsCount = 0;

  for (let i = 0; i < signs.length; i++) {
    const sign = signs[i];
    if (!sign) continue;
    if (sign.kind === 'closed_road') {
      closedRoadSignsCount++;
      continue;
    }
    if (sign.kind !== 'destination' && (!sign.destinations || sign.destinations.length === 0)) continue;

    destinationSignsCount++;
    const dests = sign.destinations || [];
    const signAnchor = queryCtx ? resolveSignRoadAnchor(queryCtx, sign.tx, sign.tz) : null;
    for (let di = 0; di < dests.length; di++) {
      const d = dests[di];
      const nameKey = typeof d.placeName === 'string' ? d.placeName.trim().toLowerCase() : '';
      const placeByNameMatch = nameKey ? placeByName.get(nameKey) : undefined;
      const placeByIdMatch = d.placeId !== undefined ? placeById.get(d.placeId) : undefined;
      const target =
        placeByNameMatch && (d.placeId === undefined || placeByNameMatch.id === d.placeId)
          ? placeByNameMatch
          : !nameKey
            ? placeByIdMatch
            : undefined;

      if (!target || !signAnchor) {
        unreachableOrMissingDestinationCount++;
        violations.push(`sign ${sign.id}: missing place "${d.placeName}"`);
        continue;
      }

      const expectedDist = getAnchoredSignToPlaceDistance(signAnchor, target.id);
      if (!Number.isFinite(expectedDist)) {
        unreachableOrMissingDestinationCount++;
        violations.push(`sign ${sign.id}: unreachable place "${d.placeName}" (id=${target.id})`);
        continue;
      }

      const err = Math.abs(d.distanceTiles - expectedDist);
      if (err > maxDistanceErrorTiles) maxDistanceErrorTiles = Math.round(err * 1000) / 1000;
      if (err > 1.0) {
        distanceMismatchCount++;
        violations.push(
          `sign ${sign.id}: distance mismatch to "${d.placeName}" (signed=${d.distanceTiles}, graph=${expectedDist.toFixed(2)})`
        );
      }
    }
  }

  const hazards = collectMapHazards(mapData);
  const hazardSigns = signs.filter((s) => s.kind === 'hazard');
  let hazardsWithWarningSignCount = 0;
  for (let hi = 0; hi < hazards.length; hi++) {
    const hz = hazards[hi];
    const matched = hazardSigns.some(
      (hs) =>
        (hs.hazardId !== undefined && String(hs.hazardId) === hz.id && (!hs.hazardKind || hs.hazardKind === hz.kind)) ||
        Math.hypot(hs.tx - hz.tx, hs.tz - hz.tz) <= 8.5
    );
    if (matched) {
      hazardsWithWarningSignCount++;
    } else {
      violations.push(`hazard ${hz.kind}:${hz.id} at (${hz.tx},${hz.tz}) missing perimeter warning sign`);
    }
  }

  const hazardsTotal = hazards.length;
  const hazardsMissingWarningSignCount = hazardsTotal - hazardsWithWarningSignCount;
  const hazardWarningCoverageRatio =
    hazardsTotal > 0 ? Math.round((hazardsWithWarningSignCount / hazardsTotal) * 10000) / 10000 : 1;

  const passed =
    unreachableOrMissingDestinationCount === 0 && distanceMismatchCount === 0 && hazardsMissingWarningSignCount === 0;

  return {
    totalSigns: signs.length,
    destinationSignsCount,
    unreachableOrMissingDestinationCount,
    distanceMismatchCount,
    maxDistanceErrorTiles,
    hazardsTotal,
    hazardsWithWarningSignCount,
    hazardsMissingWarningSignCount,
    hazardWarningCoverageRatio,
    closedRoadSignsCount,
    violations,
    passed,
  };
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

  const N = size * size;
  const sceneBlockedProps = new Uint8Array(N);
  const allBlockedProps = new Uint8Array(N);
  const linkLaneMask = buildLinkLaneClearanceMask(mapData as Parameters<typeof buildLinkLaneClearanceMask>[0]);
  let linkLaneBlockingViolationsCount = 0;

  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];
    if (isBlockingAuditPropType(ip.type)) {
      const idx = ip.tz * size + ip.tx;
      allBlockedProps[idx] = 1;
      if (ip.stage?.startsWith('scene_')) {
        sceneBlockedProps[idx] = 1;
      }
      if (linkLaneMask[idx]) {
        linkLaneBlockingViolationsCount++;
      }
    }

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

  const scenicScenesCount = sceneSites.filter((s) => (!s.rule && !s.hazardKind) || s.access !== 'none').length;
  const ruleScenesCount = sceneSites.filter(
    (s) => (Boolean(s.rule) || Boolean(s.hazardKind)) && s.access === 'none'
  ).length;
  let roadServedScenesCount = 0;
  let roadServedScenesMissingSpurCount = 0;
  const linksById = new Map((mapData.worldGraph?.links || []).map((l) => [l.id, l]));
  const placesById = new Map((mapData.worldGraph?.places || []).map((p) => [p.id, p]));
  for (let i = 0; i < sceneSites.length; i++) {
    const site = sceneSites[i];
    if (site.access === 'none') continue;
    roadServedScenesCount++;
    const pl = site.placeId !== null && site.placeId !== undefined ? placesById.get(site.placeId) : undefined;
    const lnk = site.spurLinkId !== null && site.spurLinkId !== undefined ? linksById.get(site.spurLinkId) : undefined;
    const validPlace = Boolean(pl && pl.kind === 'scene');
    const validLink = Boolean(
      lnk &&
      lnk.cls === site.access &&
      lnk.path.length >= 1 &&
      placesById.has(lnk.from) &&
      placesById.has(lnk.to) &&
      (lnk.from === site.placeId || lnk.to === site.placeId)
    );
    if (!validPlace || !validLink) {
      roadServedScenesMissingSpurCount++;
    }
  }

  // Spawn-to-spawn path delta after scenes & anchor fairness walkable path distances
  let spawnToSpawnPathDeltaRatio = 0;
  const baseSpawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, null));
  const sceneSpawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, sceneBlockedProps));
  const allPropSpawnFields = spawns.map((s) => computeSpawnWalkCosts(mapData, s.tx, s.tz, allBlockedProps));
  if (spawns.length >= 2) {
    for (let i = 0; i < spawns.length - 1; i++) {
      for (let j = i + 1; j < spawns.length; j++) {
        const dstIdx = sceneSpawnFields[j].startIdx >= 0 ? sceneSpawnFields[j].startIdx : baseSpawnFields[j].startIdx;
        if (dstIdx < 0) continue;
        const baseCost = baseSpawnFields[i].costs[dstIdx];
        const sceneCost = sceneSpawnFields[i].costs[dstIdx];
        if (baseCost >= WALK_INF) continue;
        if (sceneCost >= WALK_INF) {
          spawnToSpawnPathDeltaRatio = Infinity;
          break;
        }
        if (baseCost > 0) {
          const delta = Math.max(0, sceneCost / baseCost - 1);
          if (delta > spawnToSpawnPathDeltaRatio) spawnToSpawnPathDeltaRatio = delta;
        }
      }
      if (!Number.isFinite(spawnToSpawnPathDeltaRatio)) break;
    }
    if (Number.isFinite(spawnToSpawnPathDeltaRatio)) {
      spawnToSpawnPathDeltaRatio = Math.round(spawnToSpawnPathDeltaRatio * 100000) / 100000;
    }
  }
  const anchorFairness = buildAnchorFairnessReport(mapData, allPropSpawnFields);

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

  let cutCrossingsDisconnectingSpawnsCount = 0;
  if (allSpawnsConnectedByPavedLinks && mapData.worldGraph && Array.isArray(mapData.worldGraph.links)) {
    const chokes = mapData.collapsibleChokes || [];
    for (let i = 0; i < mapData.worldGraph.links.length; i++) {
      const link = mapData.worldGraph.links[i];
      if (!link || link.state !== 'intact') continue;
      if (link.cls !== 'highway' && link.cls !== 'arterial') continue;
      const hasCutCrossing =
        link.crossings.some(
          (cr) => cr.kind === 'bridge' || cr.kind === 'causeway' || cr.kind === 'viaduct' || cr.kind === 'tunnel'
        ) || chokes.some((ch) => distanceToPath(ch.tx, ch.tz, link.path) <= 4.5);
      if (!hasCutCrossing) continue;
      link.state = 'severed';
      const { connectedBases } = countPavedConnectedBases(mapData.worldGraph);
      link.state = 'intact';
      if (connectedBases < totalBases) cutCrossingsDisconnectingSpawnsCount++;
    }
  }

  const signTruth = auditSignTruth(mapData);

  const coverFields = mapData.coverFields || [];
  const siteById = new Map(sceneSites.map((s) => [s.id, s]));
  let coverFieldsWithin18TilesCount = 0;
  let coverFieldsRuleOverlapCount = 0;
  let coverFieldsMinSpawnDistance = coverFields.length > 0 ? Infinity : 0;
  for (let i = 0; i < coverFields.length; i++) {
    const cf = coverFields[i];
    if (!cf) continue;
    let minSp = Infinity;
    for (let si = 0; si < spawns.length; si++) {
      const d = Math.hypot(cf.tx - spawns[si].tx, cf.tz - spawns[si].tz);
      if (d < minSp) minSp = d;
    }
    if (minSp < coverFieldsMinSpawnDistance) coverFieldsMinSpawnDistance = Math.round(minSp * 100) / 100;
    if (minSp < 18) coverFieldsWithin18TilesCount++;

    const hostSite = siteById.get(cf.siteId);
    const hasRuleOrHazardSite = Boolean(
      hostSite &&
      (hostSite.rule ||
        hostSite.hazardKind ||
        hostSite.kitId.startsWith('rule_') ||
        hostSite.kitId.startsWith('hazard_'))
    );
    const overlapsRuleAnchor = anchorFairness.anchors.some((a) => Math.hypot(a.tx - cf.tx, a.tz - cf.tz) < 5.0);
    if (hasRuleOrHazardSite || overlapsRuleAnchor) {
      coverFieldsRuleOverlapCount++;
    }
  }
  // Fairness row (#112, #64): each spawn's walk to its nearest field, on the same prop-aware walk
  // costs as the rule anchor fairness report
  const coverWalk = coverFields.map((cf) =>
    allPropSpawnFields.map((sf) => measureAnchorWalkDist(sf.costs, mapData.size, cf.tx, cf.tz))
  );
  const coverFieldsNearestWalkPerSpawn = nearestCoverFieldWalkPerSpawn(
    coverWalk,
    coverFields.map((_, i) => i),
    spawns.length
  );
  const coverFieldsWalkSpread =
    coverFields.length > 0 ? Math.round(coverFieldWalkSpread(coverFieldsNearestWalkPerSpawn) * 10000) / 10000 : 0;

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
    cutCrossingsDisconnectingSpawnsCount,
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
    scenicScenesCount,
    ruleScenesCount,
    kitsAvailableCount: DEFAULT_SCENE_KITS.length,
    sceneKindsCount: sceneKinds.length,
    sceneKinds,
    roadServedScenesCount,
    roadServedScenesMissingSpurCount,
    spawnToSpawnPathDeltaRatio,
    linkLaneBlockingViolationsCount,
    anchorFairness,
    roadEndsNotAtPlace,
    orphanAsphaltFragments,
    asphaltOnWaterNoStructure,
    edgePortalsCount: edgePortals.length,
    hasAtLeastTwoEdgePortals: edgePortals.length >= 2,
    settlementCount,
    hasSettlementLoop,
    threePlusSettlementsNoLoop: settlementCount >= 3 && !hasSettlementLoop,
    signTruth,
    coverFieldsCount: coverFields.length,
    coverFieldsWithin18TilesCount,
    coverFieldsRuleOverlapCount,
    coverFieldsMinSpawnDistance,
    coverFieldsNearestWalkPerSpawn,
    coverFieldsWalkSpread,
    generationMetrics,
  };
}
