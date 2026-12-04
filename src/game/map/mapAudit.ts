/**
 * Pure map invariant & structure audit module.
 * Must remain strictly independent of src/engine, src/ui, and src/ai.
 */

import type { MapDataFields, MapGenerationMetrics } from './constants.js';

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

/**
 * A base counts as reached by a road when an asphalt tile lies within this Chebyshev distance of
 * its spawn tile. Highways stop at the edge of the 21x21 spawn build zone (`getSpawnZoneBounds`,
 * ±10 tiles), so a road can arrive 10 tiles out on a side or ~14 tiles out at a corner. The reach is
 * that half-width plus a 2-tile approach, measured as a square so corners count like sides.
 */
export const BASE_ROAD_REACH = 12;

/** A district counts as reached by a road when an asphalt tile lies within `radius + 2` of its centre. */
export const DISTRICT_ROAD_MARGIN = 2;

/** A bridge or tunnel end links to the asphalt components within this many tiles of it. */
export const CROSSING_END_REACH = 4;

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

/**
 * Invariant report for one generated map. Distances are in tiles unless a field says otherwise.
 * "Asphalt" means `BIOME.ASPHALT`; an asphalt component is a set of asphalt tiles joined by
 * 8-neighbour adjacency (diagonals count). "Place" means a base (spawn) or an urban district.
 */
export interface MapAuditReport {
  /** `mapData.id`. */
  mapId: string;
  /** `mapData.seed`, the seed the map was generated from. */
  seed: number;
  /** True for `generateProceduralMap` output. */
  isProcedural: boolean;
  /** Grid edge length in tiles. */
  size: number;
  /** Number of bases (`mapData.spawns`). */
  spawnCount: number;
  /** Number of urban districts (`mapData.urbanDistricts`). */
  districtCount: number;
  /**
   * Bases reachable on foot from base 0: 4-neighbour flood fill over tiles with `walkGrid === 1`
   * that are not cliff, water or seep, stepping only where the height change is <= 1.45 or either
   * tile is a ramp. Base 0 itself counts.
   */
  walkableConnectedSpawns: number;
  /** Districts with at least one tile reached by that flood fill within 6 tiles (square) of the centre. */
  walkableConnectedDistricts: number;
  /** Bases in the main road network. See `computeRoadJoins` for the exact rule. */
  roadJoinedBases: number;
  /** Districts in the main road network. See `computeRoadJoins` for the exact rule. */
  roadJoinedDistricts: number;
  /**
   * True when every base and every district is in the main road network: an asphalt component
   * reaches each place (bases: within `BASE_ROAD_REACH` tiles, square; districts: within
   * `radius + DISTRICT_ROAD_MARGIN`), and the places link up through components, through places
   * where roads meet, and through bridges and tunnels.
   */
  allBasesAndDistrictsJoinedByRoad: boolean;
  /** Number of real bridges (`mapData.bridges`). */
  realBridgesCount: number;
  /**
   * Bridge ends whose side reaches no place: with bridge deck tiles removed, no asphalt component
   * within `CROSSING_END_REACH` tiles of that end reaches a base or district (same reach as above).
   * Counted per end, so a bridge contributes 0, 1 or 2.
   */
  bridgeSidesReachingNoPlace: number;
  /** Bridges whose `length` or end-to-end span is under 8 tiles. */
  bridgesShorterThan8Tiles: number;
  /** Number of tunnels (`mapData.tunnels`). */
  tunnelsCount: number;
  /**
   * Bridge-shaped props (`highwayCloverleaf`, `ruinedOverpass`, `pipeBridge`) anywhere on the map.
   * Phase 0 places none, so every one is standalone; enforced at 0 (#28).
   */
  standaloneBridgePropsCount: number;
  /** `standaloneBridgePropsCount` split by prop type. */
  bridgePropsByType: {
    highwayCloverleaf: number;
    ruinedOverpass: number;
    pipeBridge: number;
  };
  /** Bridge-shaped props with a water or seep tile within 4 tiles (square). */
  bridgePropsNearWaterCount: number;
  /** All props on the map. */
  totalPropsCount: number;
  /**
   * Built props in the outskirts: not nature or ambient (trees, moss, ferns, rocks, islets, sky
   * drones, pine groves) and not within `radius + 2` of any district centre.
   */
  outskirtsStructuresTotal: number;
  /**
   * Outskirts structures that belong to a scene: within 10 tiles of a vignette centre, within 8 tiles
   * of a bridge centre or 7 of a bridge end, within 8 of a tunnel centre or 7 of a tunnel end, or
   * within 8 of an edge portal.
   */
  outskirtsStructuresInScene: number;
  /** `outskirtsStructuresTotal - outskirtsStructuresInScene`. Reported, not enforced (#29). */
  outskirtsStructuresOutsideScene: number;
  /**
   * Frontier outpost props (solar concentrator, radar dish array, water tank gantry, crate cluster)
   * outside districts that stand alone. A prop is clustered when another outpost prop is within 6
   * tiles and a pad prop (helipad, hologram pad, steam grate) is within 6 tiles or a concrete tile is
   * within 4 (square); or when it is within 6.5 tiles of a vignette with another built prop within 6.
   * Enforced at 0 (#29).
   */
  standaloneFrontierOutpostPropsCount: number;
  /** All frontier outpost props, inside or outside districts. */
  frontierOutpostPropsTotal: number;
  /** Frontier outpost props not within `radius + 2` of a district centre. */
  frontierOutpostPropsOutsideDistricts: number;
  /** Number of vignette scenes (`mapData.vignettes`). */
  scenesCount: number;
  /** Number of distinct vignette kinds. */
  sceneKindsCount: number;
  /** Sorted distinct vignette kinds. */
  sceneKinds: string[];
  /**
   * Road ends that are not at a place. The map is reduced to 6x6-tile cells, a cell is road if it
   * holds any asphalt, and a road cell with at most one road neighbour (8-neighbour) is an end. An
   * end counts unless its cell centre is within 16 tiles of a base, `radius + 5` of a district, 7 of
   * a salvage node, or 8 of an edge portal, tunnel end or centre, or bridge end or centre.
   */
  roadEndsNotAtPlace: number;
  /** Asphalt components beyond the first (any size, including small pads): component count minus one. */
  orphanAsphaltFragments: number;
  /**
   * Clusters (8-neighbour) of asphalt tiles that have water or seep within 2 tiles on two opposite
   * sides (N and S, or E and W) and lie more than 2.5 tiles from any bridge tile or bridge axis.
   */
  asphaltOnWaterNoStructure: number;
  /** Number of edge portals (`mapData.edgePortals`). */
  edgePortalsCount: number;
  /** `edgePortalsCount >= 2`. */
  hasAtLeastTwoEdgePortals: boolean;
  /** `spawnCount + districtCount`. */
  settlementCount: number;
  /**
   * True when the asphalt network has a cycle: on 8x8-tile cells (a cell is road if it holds any
   * asphalt, 4-neighbour links), some link has an alternative path of 5 or more cells.
   */
  hasSettlementLoop: boolean;
  /** `settlementCount >= 3 && !hasSettlementLoop`. */
  threePlusSettlementsNoLoop: boolean;
  /** Deterministic work counters copied from `mapData.generationMetrics` (no wall-clock time). */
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

function componentNearSquare(compId: Int32Array, size: number, cx: number, cz: number, half: number): number[] {
  const seen = new Set<number>();
  const x0 = Math.max(0, Math.floor(cx - half));
  const x1 = Math.min(size - 1, Math.ceil(cx + half));
  const z0 = Math.max(0, Math.floor(cz - half));
  const z1 = Math.min(size - 1, Math.ceil(cz + half));
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) {
      const cid = compId[z * size + x];
      if (cid >= 0) seen.add(cid);
    }
  }
  return [...seen];
}

/** Asphalt components that reach a base (see `BASE_ROAD_REACH`). */
function componentsReachingBase(compId: Int32Array, size: number, tx: number, tz: number): number[] {
  return componentNearSquare(compId, size, tx, tz, BASE_ROAD_REACH);
}

/** Asphalt components that reach a district (see `DISTRICT_ROAD_MARGIN`). */
function componentsReachingDistrict(
  compId: Int32Array,
  size: number,
  d: { cx: number; cz: number; radius: number }
): number[] {
  return componentNearPoint(compId, size, d.cx, d.cz, d.radius + DISTRICT_ROAD_MARGIN);
}

/**
 * Road network graph used by the "joined by road" rows.
 *
 * Nodes are the 8-connected asphalt components, every base and every district. Edges join:
 * - a component and a base it reaches (`BASE_ROAD_REACH`);
 * - a component and a district it reaches (`DISTRICT_ROAD_MARGIN`);
 * - the components at the two ends of each bridge or tunnel (`CROSSING_END_REACH`), since a deck or
 *   bore need not be painted asphalt.
 *
 * Bases and districts are places where roads meet, so a road that ends at a base and another that
 * leaves it are joined through that base. The main network is the group holding the most places
 * (ties go to the group holding the lowest-index base). Returns, per base and per district, whether
 * it is in the main network.
 *
 * On the current generator, removing the district junctions or the crossing links changes no row on
 * the 21 presets or the procedural sweep, because roads are still painted across water. Both stay so
 * the rows remain correct once crossings are the only link over water or between road pieces.
 */
export function computeRoadJoins(mapData: MapDataFields): { basesJoined: boolean[]; districtsJoined: boolean[] } {
  const size = mapData.size;
  const spawns = mapData.spawns || [];
  const districts = mapData.urbanDistricts || [];
  const bridges = mapData.bridges || [];
  const tunnels = mapData.tunnels || [];
  const { compId, compSizes } = labelAsphaltComponents(mapData.biomes, size, null);
  const C = compSizes.length;
  const baseNode = (i: number): number => C + i;
  const districtNode = (i: number): number => C + spawns.length + i;
  const parent = new Int32Array(C + spawns.length + districts.length);
  for (let i = 0; i < parent.length; i++) parent[i] = i;
  const find = (a: number): number => {
    while (parent[a] !== a) {
      parent[a] = parent[parent[a]];
      a = parent[a];
    }
    return a;
  };
  const union = (a: number, b: number): void => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
  };

  for (let i = 0; i < spawns.length; i++) {
    for (const cid of componentsReachingBase(compId, size, spawns[i].tx, spawns[i].tz)) union(cid, baseNode(i));
  }
  for (let i = 0; i < districts.length; i++) {
    for (const cid of componentsReachingDistrict(compId, size, districts[i])) union(cid, districtNode(i));
  }
  const linkEnds = (ax: number, az: number, bx: number, bz: number): void => {
    const aComps = componentNearPoint(compId, size, ax, az, CROSSING_END_REACH);
    const bComps = componentNearPoint(compId, size, bx, bz, CROSSING_END_REACH);
    for (const a of aComps) for (const b of bComps) union(a, b);
  };
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    linkEnds(br.ax ?? br.tx, br.az ?? br.tz, br.bx ?? br.tx, br.bz ?? br.tz);
  }
  for (let i = 0; i < tunnels.length; i++) {
    linkEnds(tunnels[i].ax, tunnels[i].az, tunnels[i].bx, tunnels[i].bz);
  }

  const placeNodes: number[] = [];
  for (let i = 0; i < spawns.length; i++) placeNodes.push(baseNode(i));
  for (let i = 0; i < districts.length; i++) placeNodes.push(districtNode(i));
  const placesPerGroup = new Map<number, number>();
  for (const n of placeNodes) {
    const r = find(n);
    placesPerGroup.set(r, (placesPerGroup.get(r) || 0) + 1);
  }
  let mainGroup = -1;
  let mainCount = 0;
  for (const n of placeNodes) {
    const r = find(n);
    const count = placesPerGroup.get(r) || 0;
    if (count > mainCount) {
      mainCount = count;
      mainGroup = r;
    }
  }
  return {
    basesJoined: spawns.map((_, i) => find(baseNode(i)) === mainGroup),
    districtsJoined: districts.map((_, i) => find(districtNode(i)) === mainGroup),
  };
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
      if (Math.hypot(tx - spawns[i].tx, tz - spawns[i].tz) <= 16) return true;
    }
    for (let i = 0; i < districts.length; i++) {
      if (Math.hypot(tx - districts[i].cx, tz - districts[i].cz) <= districts[i].radius + 5) return true;
    }
    for (let i = 0; i < salvageNodes.length; i++) {
      if (Math.hypot(tx - salvageNodes[i].tx, tz - salvageNodes[i].tz) <= 7) return true;
    }
    for (let i = 0; i < edgePortals.length; i++) {
      if (Math.hypot(tx - edgePortals[i].tx, tz - edgePortals[i].tz) <= 8) return true;
    }
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (
        Math.hypot(tx - tun.ax, tz - tun.az) <= 8 ||
        Math.hypot(tx - tun.bx, tz - tun.bz) <= 8 ||
        Math.hypot(tx - tun.cx, tz - tun.cz) <= 8
      ) {
        return true;
      }
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (Math.hypot(tx - br.tx, tz - br.tz) <= 8) return true;
      if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) <= 8) return true;
      if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) <= 8) return true;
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
  const { basesJoined, districtsJoined } = computeRoadJoins(mapData);
  const roadJoinedBases = basesJoined.filter(Boolean).length;
  const roadJoinedDistricts = districtsJoined.filter(Boolean).length;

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
    const compReachesPlace = new Uint8Array(nonBridgeRoad.compSizes.length);
    for (let i = 0; i < spawns.length; i++) {
      for (const cid of componentsReachingBase(nonBridgeRoad.compId, size, spawns[i].tx, spawns[i].tz)) {
        compReachesPlace[cid] = 1;
      }
    }
    for (let i = 0; i < districts.length; i++) {
      for (const cid of componentsReachingDistrict(nonBridgeRoad.compId, size, districts[i])) {
        compReachesPlace[cid] = 1;
      }
    }

    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      const ax = br.ax ?? br.tx;
      const az = br.az ?? br.tz;
      const bx = br.bx ?? br.tx;
      const bz = br.bz ?? br.tz;
      const aComps = componentNearPoint(nonBridgeRoad.compId, size, ax, az, CROSSING_END_REACH);
      const bComps = componentNearPoint(nonBridgeRoad.compId, size, bx, bz, CROSSING_END_REACH);
      if (!aComps.some((cid) => compReachesPlace[cid] === 1)) {
        bridgeSidesReachingNoPlace++;
      }
      if (!bComps.some((cid) => compReachesPlace[cid] === 1)) {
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
  let bridgePropsNearWaterCount = 0;

  let outskirtsStructuresTotal = 0;
  let outskirtsStructuresInScene = 0;
  let outskirtsStructuresOutsideScene = 0;
  let frontierOutpostPropsTotal = 0;
  let frontierOutpostPropsOutsideDistricts = 0;
  let standaloneFrontierOutpostPropsCount = 0;

  interface IndexedProp {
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
      if (Math.hypot(tx - d.cx, tz - d.cz) <= d.radius + 2) {
        inDistrict = true;
        break;
      }
    }
    indexedProps[i] = { type: p.type, tx, tz, x: p.x, z: p.z, inDistrict };
  }

  const isInsideAnyScene = (ip: IndexedProp): boolean => {
    for (let i = 0; i < vignettes.length; i++) {
      const v = vignettes[i];
      if (Math.hypot(ip.x - v.cx, ip.z - v.cz) <= 10 * tileSize) return true;
    }
    for (let i = 0; i < bridges.length; i++) {
      const br = bridges[i];
      if (Math.hypot(ip.tx - br.tx, ip.tz - br.tz) <= 8) return true;
      if (br.ax !== undefined && br.az !== undefined && Math.hypot(ip.tx - br.ax, ip.tz - br.az) <= 7) return true;
      if (br.bx !== undefined && br.bz !== undefined && Math.hypot(ip.tx - br.bx, ip.tz - br.bz) <= 7) return true;
    }
    for (let i = 0; i < tunnels.length; i++) {
      const tun = tunnels[i];
      if (
        Math.hypot(ip.tx - tun.cx, ip.tz - tun.cz) <= 8 ||
        Math.hypot(ip.tx - tun.ax, ip.tz - tun.az) <= 7 ||
        Math.hypot(ip.tx - tun.bx, ip.tz - tun.bz) <= 7
      ) {
        return true;
      }
    }
    for (let i = 0; i < edgePortals.length; i++) {
      const ep = edgePortals[i];
      if (Math.hypot(ip.tx - ep.tx, ip.tz - ep.tz) <= 8) return true;
    }
    return false;
  };

  for (let i = 0; i < indexedProps.length; i++) {
    const ip = indexedProps[i];

    if (BRIDGE_SHAPED_PROPS.has(ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge')) {
      standaloneBridgePropsCount++;
      bridgePropsByType[ip.type as 'highwayCloverleaf' | 'ruinedOverpass' | 'pipeBridge']++;
      if (hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.WATER, AUDIT_BIOME.SEEP)) {
        bridgePropsNearWaterCount++;
      }
    }

    if (FRONTIER_OUTPOST_PROPS.has(ip.type)) {
      frontierOutpostPropsTotal++;
      if (!ip.inDistrict) {
        frontierOutpostPropsOutsideDistricts++;
        // Check if clustered around a pad (>=1 sibling outpost prop + pad prop or concrete tile) OR inside a multi-prop vignette scene
        let siblingOutpostCount = 0;
        let hasPadProp = false;
        let otherBuiltCount = 0;
        const maxDistWorld = 6.0 * tileSize;
        for (let j = 0; j < indexedProps.length; j++) {
          if (i === j) continue;
          const other = indexedProps[j];
          if (Math.hypot(other.x - ip.x, other.z - ip.z) > maxDistWorld) continue;
          if (FRONTIER_OUTPOST_PROPS.has(other.type)) siblingOutpostCount++;
          if (OUTPOST_PAD_PROPS.has(other.type)) hasPadProp = true;
          if (!NATURE_AND_AMBIENT_PROPS.has(other.type)) otherBuiltCount++;
        }
        const hasConcretePad = hasBiomeInRadius(biomes, size, ip.tx, ip.tz, 4, AUDIT_BIOME.CONCRETE);
        const nearVignette = vignettes.some((v) => Math.hypot(ip.x - v.cx, ip.z - v.cz) <= 6.5 * tileSize);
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
      } else {
        outskirtsStructuresOutsideScene++;
      }
    }
  }

  const sceneKindsSet = new Set<string>();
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
        routerNodeExpansions: 0,
        placementAttempts: 0,
        propsPlaced: props.length,
      };

  return {
    mapId: mapData.id,
    seed: mapData.seed,
    isProcedural: !!mapData.isProcedural,
    size,
    spawnCount: spawns.length,
    districtCount: districts.length,
    walkableConnectedSpawns: connectedSpawns,
    walkableConnectedDistricts: connectedDistricts,
    roadJoinedBases,
    roadJoinedDistricts,
    allBasesAndDistrictsJoinedByRoad: roadJoinedBases === spawns.length && roadJoinedDistricts === districts.length,
    realBridgesCount: bridges.length,
    bridgeSidesReachingNoPlace,
    bridgesShorterThan8Tiles,
    tunnelsCount: tunnels.length,
    standaloneBridgePropsCount,
    bridgePropsByType,
    bridgePropsNearWaterCount,
    totalPropsCount: props.length,
    outskirtsStructuresTotal,
    outskirtsStructuresInScene,
    outskirtsStructuresOutsideScene,
    standaloneFrontierOutpostPropsCount,
    frontierOutpostPropsTotal,
    frontierOutpostPropsOutsideDistricts,
    scenesCount: vignettes.length,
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
