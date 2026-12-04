/**
 * Graph-driven link dressing & bridge-shaped prop placement (#44, #45).
 * Strictly independent of src/engine, src/ui, and src/ai.
 */

import {
  BIOME,
  isInsideSpawnBuildZone,
  minDistToSpawns,
  type AmbientEmitterAnchor,
  type CatenaryLink,
  type GameMapLike,
  type MapProp,
  type MapVignetteAnchor,
} from './constants.js';
import {
  WAVE6_CITY_PROP_STATS,
  WAVE6_COLORED_PROP_TYPES,
  WAVE6_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave6.js';
import {
  WAVE7_CITY_PROP_STATS,
  WAVE7_COLORED_PROP_TYPES,
  WAVE7_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave7.js';

const DEFAULT_GRID_SIZE = 192;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
import {
  addPlace,
  findArterialJunctions,
  findDistrictHighwayEntries,
  findHighwayJunctions,
  findPipelineCrossings,
  findPowerCrossings,
  findSeverableRoadLinks,
  type Link,
  type PipelineCrossing,
} from './worldGraph.js';

export const WAVE6_PROP_TYPES = new Set<string>(Object.keys(WAVE6_CITY_PROP_STATS));
export const WAVE7_PROP_TYPES = new Set<string>(Object.keys(WAVE7_CITY_PROP_STATS));

export const PASSABLE_OVERHEAD_PROPS = new Set<string>([...WAVE6_PASSABLE_PROP_TYPES, ...WAVE7_PASSABLE_PROP_TYPES]);

export const COLORED_WAVE6_PROP_TYPES = new Set<string>(WAVE6_COLORED_PROP_TYPES);
export const COLORED_WAVE7_PROP_TYPES = new Set<string>(WAVE7_COLORED_PROP_TYPES);

export interface SeededRngLike {
  next(): number;
  range(min: number, max: number): number;
  int(min: number, max: number): number;
}

export interface VignettePlacementContext {
  map: GameMapLike;
  rng: SeededRngLike;
  occupied: Set<number>;
  usedCrystals: Set<number>;
  propTileMap: Uint8Array;
  crystalBuildingClearance: Uint8Array;
  districtTileIndex: Int16Array;
  reservedClearSet?: Set<number>;
  linkCoreMask?: Uint8Array;
  maxPropCap: number;
  stats?: { placementAttempts: number };
  pipeCrossings?: PipelineCrossing[];
  farEnough: (type: string | null, tx: number, tz: number, minDist: number) => boolean;
  registerProp: (
    type: string,
    tx: number,
    tz: number,
    scaleMin: number,
    scaleMax: number,
    yawOverride?: number | null,
    jitter?: number,
    stageOverride?: string
  ) => MapProp | null;
}

export const GATEWAY_SIGN_MOUNT_TYPES = new Set<string>([
  'highwayGantrySpan',
  'cantileverSignMast',
  'holoBillboard',
  'neonBillboardStack',
  'neonSign',
  'sectorEdgeBlastPortal',
]);

export interface LinkCoreMaskOptions {
  /** Skip links whose state is `'severed'` (used for intact lane clearance checks). */
  excludeSevered?: boolean;
  /** Link IDs to exclude from the mask (e.g. a severed link being bridged by ruinedOverpass). */
  excludeLinkIds?: ReadonlySet<number>;
  /** Trim this many tiles from the `'scene'` Place end of a spur link where the road meets the scene pad. */
  trimSceneTerminusRadius?: number;
}

/**
 * Build a tile mask covering `BIOME.ASPHALT` and the lane cores of all `highway`, `arterial`,
 * `track`, and `maglev` links so blocking props never obstruct any link corridor.
 */
export function buildLinkCoreMask(map: GameMapLike, options: LinkCoreMaskOptions = {}): Uint8Array {
  const size = map.size || DEFAULT_GRID_SIZE;
  const mask = new Uint8Array(size * size);
  const { biomes } = map;
  for (let i = 0; i < mask.length; i++) {
    if (biomes[i] === BIOME.ASPHALT) mask[i] = 1;
  }

  const stampSegment = (ax: number, az: number, bx: number, bz: number, r: number): void => {
    const r2 = r * r;
    const dx = bx - ax;
    const dz = bz - az;
    const lenSq = dx * dx + dz * dz;
    const x0 = clampInt(Math.floor(Math.min(ax, bx) - r), 0, size - 1);
    const x1 = clampInt(Math.ceil(Math.max(ax, bx) + r), 0, size - 1);
    const z0 = clampInt(Math.floor(Math.min(az, bz) - r), 0, size - 1);
    const z1 = clampInt(Math.ceil(Math.max(az, bz) + r), 0, size - 1);
    for (let tz = z0; tz <= z1; tz++) {
      const row = tz * size;
      for (let tx = x0; tx <= x1; tx++) {
        let d2: number;
        if (lenSq < 1e-6) {
          d2 = (tx - ax) * (tx - ax) + (tz - az) * (tz - az);
        } else {
          const rawT = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
          const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
          const px = ax + dx * t;
          const pz = az + dz * t;
          d2 = (tx - px) * (tx - px) + (tz - pz) * (tz - pz);
        }
        if (d2 <= r2) mask[row + tx] = 1;
      }
    }
  };

  const placesById = new Map((map.worldGraph?.places || []).map((p) => [p.id, p]));
  const trimR = options.trimSceneTerminusRadius ?? 0;
  const trimRSq = trimR * trimR;
  const links = map.worldGraph?.links || [];
  for (let li = 0; li < links.length; li++) {
    const l = links[li];
    if (l.path.length < 2) continue;
    if (options.excludeSevered && l.state === 'severed') continue;
    if (options.excludeLinkIds && options.excludeLinkIds.has(l.id)) continue;
    let r = 0;
    if (l.cls === 'highway') r = 1.5;
    else if (l.cls === 'arterial') r = 1.15;
    else if (l.cls === 'track') r = 0.95;
    else if (l.cls === 'maglev') r = 1.05;
    if (r <= 0) continue;

    const fromPlace = trimR > 0 ? placesById.get(l.from) : undefined;
    const toPlace = trimR > 0 ? placesById.get(l.to) : undefined;
    const startPt = l.path[0];
    const endPt = l.path[l.path.length - 1];
    const trimFrom = Boolean(
      trimR > 0 &&
      fromPlace?.kind === 'scene' &&
      (startPt[0] - fromPlace.tx) ** 2 + (startPt[1] - fromPlace.tz) ** 2 <= 2.25
    );
    const trimTo = Boolean(
      trimR > 0 && toPlace?.kind === 'scene' && (endPt[0] - toPlace.tx) ** 2 + (endPt[1] - toPlace.tz) ** 2 <= 2.25
    );

    for (let s = 0; s < l.path.length - 1; s++) {
      const ax = l.path[s][0];
      const az = l.path[s][1];
      const bx = l.path[s + 1][0];
      const bz = l.path[s + 1][1];
      if (!trimFrom && !trimTo) {
        stampSegment(ax, az, bx, bz, r);
        continue;
      }
      // Stamp segment while keeping the inner scene pad/apron around the scene Place clear
      const r2 = r * r;
      const dx = bx - ax;
      const dz = bz - az;
      const lenSq = dx * dx + dz * dz;
      const x0 = clampInt(Math.floor(Math.min(ax, bx) - r), 0, size - 1);
      const x1 = clampInt(Math.ceil(Math.max(ax, bx) + r), 0, size - 1);
      const z0 = clampInt(Math.floor(Math.min(az, bz) - r), 0, size - 1);
      const z1 = clampInt(Math.ceil(Math.max(az, bz) + r), 0, size - 1);
      for (let tz = z0; tz <= z1; tz++) {
        const row = tz * size;
        for (let tx = x0; tx <= x1; tx++) {
          if (trimFrom && fromPlace && (tx - fromPlace.tx) ** 2 + (tz - fromPlace.tz) ** 2 <= trimRSq) continue;
          if (trimTo && toPlace && (tx - toPlace.tx) ** 2 + (tz - toPlace.tz) ** 2 <= trimRSq) continue;
          let d2: number;
          if (lenSq < 1e-6) {
            d2 = (tx - ax) * (tx - ax) + (tz - az) * (tz - az);
          } else {
            const rawT = ((tx - ax) * dx + (tz - az) * dz) / lenSq;
            const t = rawT < 0 ? 0 : rawT > 1 ? 1 : rawT;
            const px = ax + dx * t;
            const pz = az + dz * t;
            d2 = (tx - px) * (tx - px) + (tz - pz) * (tz - pz);
          }
          if (d2 <= r2) mask[row + tx] = 1;
        }
      }
    }
  }

  return mask;
}

/**
 * Build the intact link-lane clearance mask covering `BIOME.ASPHALT` and all intact
 * `highway`, `arterial`, `track`, and `maglev` corridors (excluding severed links and
 * the inner pad terminus where a spur meets its scene anchor).
 */
export function buildLinkLaneClearanceMask(map: GameMapLike): Uint8Array {
  return buildLinkCoreMask(map, { excludeSevered: true, trimSceneTerminusRadius: 2.25 });
}

export type PlacementSurface = 'land' | 'asphalt_overhead' | 'concrete_floor' | 'water' | 'water_or_seep' | 'bank';

export function ensureVignetteArrays(map: GameMapLike): {
  ambientEmitters: AmbientEmitterAnchor[];
  catenaryLinks: CatenaryLink[];
  vignettes: MapVignetteAnchor[];
} {
  if (!Array.isArray(map.ambientEmitters)) map.ambientEmitters = [];
  if (!Array.isArray(map.catenaryLinks)) map.catenaryLinks = [];
  if (!Array.isArray(map.vignettes)) map.vignettes = [];
  return {
    ambientEmitters: map.ambientEmitters,
    catenaryLinks: map.catenaryLinks,
    vignettes: map.vignettes,
  };
}

export function pushAmbientEmitter(
  map: GameMapLike,
  x: number,
  z: number,
  kind: AmbientEmitterAnchor['kind'],
  intensity = 0.9,
  color?: string
): void {
  const { ambientEmitters } = ensureVignetteArrays(map);
  if (ambientEmitters.length >= 160) return;
  for (let i = 0; i < ambientEmitters.length; i++) {
    const e = ambientEmitters[i];
    if (e.kind === kind && Math.hypot(e.x - x, e.z - z) < 3.0) return;
  }
  ambientEmitters.push(color ? { x, z, kind, intensity, color } : { x, z, kind, intensity });
}

export function pushCatenaryLink(
  map: GameMapLike,
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  sag = 1.0,
  kind: 'power' | 'pipe' | 'neon' = 'power'
): void {
  const { catenaryLinks } = ensureVignetteArrays(map);
  if (kind !== 'power' && kind !== 'neon') {
    let pipeCount = 0;
    for (let i = 0; i < catenaryLinks.length; i++) {
      if (catenaryLinks[i].kind === 'pipe') pipeCount++;
    }
    if (pipeCount >= 96) return;
  }
  if (catenaryLinks.length >= 512) return;
  catenaryLinks.push({
    x0: p0.x,
    y0: p0.y,
    z0: p0.z,
    x1: p1.x,
    y1: p1.y,
    z1: p1.z,
    sag,
    kind,
  });
}

function isNearProtectedTerrain(map: GameMapLike, tx: number, tz: number, checkR = 2): boolean {
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const { biomes } = map;
  for (let dz = -checkR; dz <= checkR; dz++) {
    const nz = tz + dz;
    if (nz < 0 || nz >= gridSize) continue;
    for (let dx = -checkR; dx <= checkR; dx++) {
      const nx = tx + dx;
      if (nx < 0 || nx >= gridSize) continue;
      const b = biomes[nz * gridSize + nx];
      if (b === BIOME.RAMP || b === BIOME.FORD) return true;
    }
  }
  return false;
}

function isNearBridgeOrSalvage(map: GameMapLike, tx: number, tz: number, pad = 2.6): boolean {
  const salvages = map.salvageNodes || [];
  for (let i = 0; i < salvages.length; i++) {
    if (Math.hypot(tx - salvages[i].tx, tz - salvages[i].tz) <= pad + 1.2) return true;
  }
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) <= pad) return true;
    if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) <= pad) return true;
    if (Math.hypot(tx - br.kioskTx, tz - br.kioskTz) <= 2.2) return true;
  }
  return false;
}

function hasWalkableBreathingRoom(
  map: GameMapLike,
  occupied: Set<number>,
  tx: number,
  tz: number,
  minOpen = 4
): boolean {
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  let open = 0;
  for (let dz = -1; dz <= 1; dz++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dz === 0) continue;
      const nx = tx + dx;
      const nz = tz + dz;
      if (nx < 1 || nx >= gridSize - 1 || nz < 1 || nz >= gridSize - 1) continue;
      const idx = nz * gridSize + nx;
      if (map.walkGrid[idx] === 1 && !occupied.has(idx)) open++;
    }
  }
  return open >= minOpen;
}

export function canPlaceOnSurface(
  ctx: VignettePlacementContext,
  type: string,
  tx: number,
  tz: number,
  surface: PlacementSurface,
  options: {
    minSpawnDist?: number;
    allowNearDistrict?: boolean;
    allowNearBridge?: boolean;
    allowOnBridgeDeck?: boolean;
    allowOnLane?: boolean;
  } = {}
): boolean {
  if (ctx.stats) ctx.stats.placementAttempts++;
  const { map, occupied, propTileMap, usedCrystals, crystalBuildingClearance, reservedClearSet } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  if (map.props.length >= ctx.maxPropCap) return false;
  if (tx < 2 || tx >= gridSize - 2 || tz < 2 || tz >= gridSize - 2) return false;
  const idx = tz * gridSize + tx;
  const isPassable = PASSABLE_OVERHEAD_PROPS.has(type);
  if (options.allowOnBridgeDeck && isPassable) {
    if (propTileMap[idx] === 1 || usedCrystals.has(idx)) return false;
  } else {
    if (occupied.has(idx) || usedCrystals.has(idx)) return false;
    if (reservedClearSet && reservedClearSet.has(idx)) return false;
  }
  if (isInsideSpawnBuildZone(tx, tz, map.spawns)) return false;
  const minSpawn = options.minSpawnDist ?? 15.0;
  if (minDistToSpawns(tx, tz, map.spawns) < minSpawn) return false;

  const b = map.biomes[idx];
  const linkCoreMask = ctx.linkCoreMask ?? (ctx.linkCoreMask = buildLinkCoreMask(map));

  if (surface === 'asphalt_overhead') {
    if (!isPassable && type !== 'sectorEdgeBlastPortal') return false;
    if (type === 'tunnelPortalArch' || type === 'roofedTunnelPortal' || type === 'tunnelRoofVentDeck') {
      return (b === BIOME.ASPHALT || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
    }
    return b === BIOME.ASPHALT && map.walkGrid[idx] === 1;
  }

  if (surface === 'concrete_floor') {
    if (!isPassable) return false;
    return (b === BIOME.CONCRETE || b === BIOME.DIRT) && map.walkGrid[idx] === 1;
  }

  if (surface === 'water') {
    if (!isPassable && linkCoreMask[idx]) return false;
    return b === BIOME.WATER;
  }

  if (surface === 'water_or_seep') {
    if (!isPassable && linkCoreMask[idx]) return false;
    return b === BIOME.WATER || b === BIOME.SEEP;
  }

  if (surface === 'bank') {
    if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
    if (map.walkGrid[idx] !== 1) return false;
    if (!isPassable && linkCoreMask[idx]) return false;
    if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.2)) return false;
    return true;
  }

  // 'land'
  if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
  if (map.walkGrid[idx] !== 1) return false;
  if (!isPassable && linkCoreMask[idx]) return false;
  if (!isPassable && !options.allowOnLane && map.fields?.lanes?.[idx]) return false;
  if (!isPassable && crystalBuildingClearance[idx]) return false;
  if (!isPassable && isNearProtectedTerrain(map, tx, tz, 2)) return false;
  if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.5)) return false;
  if (!isPassable && !hasWalkableBreathingRoom(map, occupied, tx, tz, 4)) return false;
  return true;
}

function tryPlaceDressingProp(
  ctx: VignettePlacementContext,
  type: string,
  tx: number,
  tz: number,
  surface: PlacementSurface,
  scaleMin: number,
  scaleMax: number,
  yaw: number | null,
  options: {
    minSpawnDist?: number;
    allowNearBridge?: boolean;
    allowOnBridgeDeck?: boolean;
    allowOnLane?: boolean;
    jitter?: number;
    minPeerDist?: number;
    stage?: string;
  } = {}
): MapProp | null {
  const rx = Math.round(tx);
  const rz = Math.round(tz);
  if (!canPlaceOnSurface(ctx, type, rx, rz, surface, options)) return null;
  if (options.minPeerDist && !ctx.farEnough(type, rx, rz, options.minPeerDist)) return null;
  return ctx.registerProp(type, rx, rz, scaleMin, scaleMax, yaw, options.jitter ?? 0.08, options.stage);
}

function computeRoadYaw(biomes: Uint8Array, gridSize: number, tx: number, tz: number): number {
  const isRoad = (x: number, z: number): boolean =>
    x >= 0 && x < gridSize && z >= 0 && z < gridSize && biomes[z * gridSize + x] === BIOME.ASPHALT;
  let sx = 0;
  let sz = 0;
  for (let dz = -2; dz <= 2; dz++) {
    for (let dx = -2; dx <= 2; dx++) {
      if (dx === 0 && dz === 0) continue;
      if (!isRoad(tx + dx, tz + dz)) continue;
      const dot = dx + dz * 0.001 >= 0 ? 1 : -1;
      sx += dx * dot;
      sz += dz * dot;
    }
  }
  if (Math.hypot(sx, sz) < 0.1) return 0;
  return Math.atan2(sx, sz);
}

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

function computePolylineMidpoint(path: ReadonlyArray<readonly [number, number]>): {
  tx: number;
  tz: number;
  yaw: number;
} {
  if (path.length === 0) return { tx: 0, tz: 0, yaw: 0 };
  if (path.length === 1) return { tx: Math.round(path[0][0]), tz: Math.round(path[0][1]), yaw: 0 };

  let totalLen = 0;
  for (let i = 0; i < path.length - 1; i++) {
    totalLen += Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]);
  }
  const target = totalLen * 0.5;
  let accum = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const segLen = Math.hypot(bx - ax, bz - az);
    if (accum + segLen >= target && segLen > 1e-4) {
      const f = (target - accum) / segLen;
      return {
        tx: Math.round(ax + (bx - ax) * f),
        tz: Math.round(az + (bz - az) * f),
        yaw: Math.atan2(bx - ax, bz - az),
      };
    }
    accum += segLen;
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  return {
    tx: Math.round(last[0]),
    tz: Math.round(last[1]),
    yaw: Math.atan2(last[0] - prev[0], last[1] - prev[1]),
  };
}

export function isNearMajorRoadStructure(map: GameMapLike, tx: number, tz: number, minDist = 10): boolean {
  const bridges = map.bridges || [];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    if (Math.hypot(tx - br.tx, tz - br.tz) < minDist) return true;
    if (br.ax !== undefined && br.az !== undefined && Math.hypot(tx - br.ax, tz - br.az) < minDist) return true;
    if (br.bx !== undefined && br.bz !== undefined && Math.hypot(tx - br.bx, tz - br.bz) < minDist) return true;
  }
  const viaducts = map.viaducts || [];
  for (let i = 0; i < viaducts.length; i++) {
    const v = viaducts[i];
    if (Math.hypot(tx - v.tx, tz - v.tz) < minDist) return true;
  }
  const tunnels = map.tunnels || [];
  for (let i = 0; i < tunnels.length; i++) {
    const t = tunnels[i];
    if (
      Math.hypot(tx - t.cx, tz - t.cz) < minDist ||
      Math.hypot(tx - t.ax, tz - t.az) < minDist ||
      Math.hypot(tx - t.bx, tz - t.bz) < minDist
    ) {
      return true;
    }
  }
  const portals = map.edgePortals || [];
  for (let i = 0; i < portals.length; i++) {
    if (Math.hypot(tx - portals[i].tx, tz - portals[i].tz) < minDist) return true;
  }
  const salvages = map.salvageNodes || [];
  for (let i = 0; i < salvages.length; i++) {
    if (Math.hypot(tx - salvages[i].tx, tz - salvages[i].tz) < minDist) return true;
  }
  return false;
}

export function verifyRoadNetworkAndLoopIntact(map: GameMapLike, excludedIndices: ReadonlySet<number>): boolean {
  const size = map.size || DEFAULT_GRID_SIZE;
  const N = size * size;
  const { biomes, spawns } = map;
  const districts = map.urbanDistricts || [];

  const isAsphalt = (idx: number): boolean => biomes[idx] === BIOME.ASPHALT && !excludedIndices.has(idx);

  // 1. Verify single connected asphalt component touching all spawns & districts
  const compId = new Int32Array(N).fill(-1);
  const compSizes: number[] = [];
  const queue = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    if (!isAsphalt(i) || compId[i] >= 0) continue;
    const cid = compSizes.length;
    if (cid >= 1) {
      // Any second asphalt fragment created by severing disqualifies this cut
      return false;
    }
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
        if (compId[nIdx] >= 0 || !isAsphalt(nIdx)) continue;
        compId[nIdx] = cid;
        queue[tail++] = nIdx;
      }
    }
    compSizes.push(tail);
  }
  if (compSizes.length !== 1) return false;

  const touchesRoadNear = (cx: number, cz: number, r: number): boolean => {
    const r2 = r * r;
    for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(size - 1, Math.ceil(cz + r)); z++) {
      for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(size - 1, Math.ceil(cx + r)); x++) {
        if ((x - cx) * (x - cx) + (z - cz) * (z - cz) <= r2 && compId[z * size + x] === 0) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < spawns.length; i++) {
    if (!touchesRoadNear(spawns[i].tx, spawns[i].tz, 13)) return false;
  }
  for (let i = 0; i < districts.length; i++) {
    if (!touchesRoadNear(districts[i].cx, districts[i].cz, districts[i].radius + 2)) return false;
  }

  // 2. If >= 3 settlements exist, verify coarse 8x8 settlement loop still holds
  if (spawns.length + districts.length >= 3) {
    const cellSize = 8;
    const gw = Math.ceil(size / cellSize);
    const gN = gw * gw;
    const coarse = new Uint8Array(gN);
    for (let tz = 0; tz < size; tz++) {
      const gz = Math.floor(tz / cellSize);
      const row = tz * size;
      for (let tx = 0; tx < size; tx++) {
        if (isAsphalt(row + tx)) coarse[gz * gw + Math.floor(tx / cellSize)] = 1;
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
    const q2 = new Int32Array(gN);
    let hasLoop = false;
    for (let e = 0; e < edges.length && !hasLoop; e++) {
      const [u, v] = edges[e];
      dist.fill(-1);
      dist[u] = 0;
      let head = 0;
      let tail = 0;
      q2[tail++] = u;
      while (head < tail) {
        const cur = q2[head++];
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
          q2[tail++] = nIdx;
        }
      }
      if (dist[v] >= 5) hasLoop = true;
    }
    if (!hasLoop) return false;
  }

  return true;
}

function buildSpiralOffsets(maxRadius: number): Array<[number, number]> {
  const offsets: Array<[number, number]> = [];
  for (let dz = -maxRadius; dz <= maxRadius; dz++) {
    for (let dx = -maxRadius; dx <= maxRadius; dx++) {
      if (dx * dx + dz * dz <= maxRadius * maxRadius) {
        offsets.push([dx, dz]);
      }
    }
  }
  offsets.sort((a, b) => a[0] * a[0] + a[1] * a[1] - (b[0] * b[0] + b[1] * b[1]) || a[1] - b[1] || a[0] - b[0]);
  return offsets;
}

const OFFSETS_R3 = buildSpiralOffsets(3);
const OFFSETS_R4 = buildSpiralOffsets(4);

function placeSeveredOverpassScene(ctx: VignettePlacementContext): { tx: number; tz: number } | null {
  const { map, occupied, usedCrystals, crystalBuildingClearance, districtTileIndex, reservedClearSet } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return null;

  const existingSevered = graph.links.filter((l) => l.state === 'severed');
  const candidates: Link[] = existingSevered.length > 0 ? existingSevered.slice(0, 1) : findSeverableRoadLinks(graph);

  for (let i = 0; i < candidates.length; i++) {
    const link = candidates[i];
    const { tx: mx, tz: mz, yaw } = computePolylineMidpoint(link.path);
    if (mx < 8 || mx >= gridSize - 9 || mz < 8 || mz >= gridSize - 9) continue;
    const midIdx = mz * gridSize + mx;
    if (isInsideSpawnBuildZone(mx, mz, map.spawns)) continue;
    if (minDistToSpawns(mx, mz, map.spawns) < 24) continue;
    if (districtTileIndex[midIdx] >= 0) continue;
    if (isNearMajorRoadStructure(map, mx, mz, 10)) continue;
    if (
      (map.vignettes || []).some(
        (v) => Math.hypot(v.cx - (mx + 0.5) * map.tileSize, v.cz - (mz + 0.5) * map.tileSize) < 14 * map.tileSize
      )
    )
      continue;
    if (usedCrystals.has(midIdx) || crystalBuildingClearance[midIdx] || occupied.has(midIdx)) continue;
    if (reservedClearSet && reservedClearSet.has(midIdx)) continue;

    // Ensure midpoint sits near non-obstacle active road tiles and far from water/cliff/concrete
    let nearAsphalt = false;
    let nearBadBiome = false;
    for (let dz = -2; dz <= 2 && !nearBadBiome; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        const b = map.biomes[(mz + dz) * gridSize + (mx + dx)];
        if (b === BIOME.ASPHALT) nearAsphalt = true;
        if (
          b === BIOME.WATER ||
          b === BIOME.SEEP ||
          b === BIOME.CLIFF ||
          b === BIOME.RAMP ||
          b === BIOME.FORD ||
          b === BIOME.CONCRETE
        ) {
          nearBadBiome = true;
          break;
        }
      }
    }
    if (!nearAsphalt || nearBadBiome) continue;

    // Collect asphalt tiles in a small collapse gap (r <= 1.65) around the severed overpass center
    const cutTiles = new Set<number>();
    for (let dz = -2; dz <= 2; dz++) {
      for (let dx = -2; dx <= 2; dx++) {
        if (dx * dx + dz * dz > 2.75) continue;
        const ntx = mx + dx;
        const ntz = mz + dz;
        if (ntx < 3 || ntx >= gridSize - 3 || ntz < 3 || ntz >= gridSize - 3) continue;
        const nIdx = ntz * gridSize + ntx;
        if (map.biomes[nIdx] === BIOME.ASPHALT && map.walkGrid[nIdx] === 1) {
          cutTiles.add(nIdx);
        }
      }
    }

    if (cutTiles.size > 0 && !verifyRoadNetworkAndLoopIntact(map, cutTiles)) {
      continue;
    }

    // Commit collapse gap and mark link severed
    link.state = 'severed';
    for (const cIdx of cutTiles) {
      map.biomes[cIdx] = BIOME.DIRT;
      map.buildGrid[cIdx] = 0;
    }

    if (!canPlaceOnSurface(ctx, 'ruinedOverpass', mx, mz, 'land', { minSpawnDist: 20 })) {
      // Restore cut tiles if center couldn't place cleanly
      for (const cIdx of cutTiles) {
        map.biomes[cIdx] = BIOME.ASPHALT;
        map.buildGrid[cIdx] = 1;
      }
      if (existingSevered.length === 0) link.state = 'intact';
      continue;
    }

    const overpass = ctx.registerProp('ruinedOverpass', mx, mz, 1.0, 1.14, yaw, 0.04);
    if (!overpass) {
      for (const cIdx of cutTiles) {
        map.biomes[cIdx] = BIOME.ASPHALT;
        map.buildGrid[cIdx] = 1;
      }
      if (existingSevered.length === 0) link.state = 'intact';
      continue;
    }

    addPlace(graph, 'scene', mx, mz, 'Severed Overpass');

    // Place barriers & detour cues on dry shoulders flanking the collapsed span
    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const tryShoulder = (type: string, tx: number, tz: number, propYaw: number): MapProp | null => {
      const rx = clampInt(Math.round(tx), 3, gridSize - 4);
      const rz = clampInt(Math.round(tz), 3, gridSize - 4);
      if (!canPlaceOnSurface(ctx, type, rx, rz, 'land', { minSpawnDist: 18 })) return null;
      return ctx.registerProp(type, rx, rz, 0.94, 1.08, propYaw, 0.05);
    };

    tryShoulder('checkpointBarricade', mx + px * 2.1 + fx * 1.9, mz + pz * 2.1 + fz * 1.9, yaw);
    tryShoulder('checkpointBarricade', mx - px * 2.1 - fx * 1.9, mz - pz * 2.1 - fz * 1.9, yaw + Math.PI);
    tryShoulder('jerseyBarrierRun', mx - px * 2.0 + fx * 1.6, mz - pz * 2.0 + fz * 1.6, yaw);
    tryShoulder('jerseyBarrierRun', mx + px * 2.0 - fx * 1.6, mz + pz * 2.0 - fz * 1.6, yaw);
    tryShoulder('cantileverSignMast', mx + px * 2.6 + fx * 3.4, mz + pz * 2.6 + fz * 3.4, yaw);

    const { vignettes } = ensureVignetteArrays(map);
    const w = map.tileToWorld(mx, mz);
    vignettes.push({ kind: 'severed_overpass', name: 'Severed Overpass', cx: w.x, cz: w.z, yaw });
    pushAmbientEmitter(map, overpass.x, overpass.z, 'flare', 0.85, '#ff5c28');
    return { tx: mx, tz: mz };
  }

  return null;
}

/**
 * Place the 3 bridge-shaped props (`ruinedOverpass`, `highwayCloverleaf`, `pipeBridge`)
 * strictly from `worldGraph` links/junctions/crossings (#44).
 */
export function placeGraphBridgeProps(ctx: VignettePlacementContext): void {
  const { map, districtTileIndex } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;

  const existingSeveredSite = (map.sceneSites || []).find((s) => s.kitId === 'severed_overpass');
  const hasSeveredOrComposer = Array.isArray(map.sceneSites) && map.sceneSites.length > 0;

  // 1. ruinedOverpass: <= 1 severed-link scene where an alternate road route stays intact
  const severedSite = existingSeveredSite
    ? { tx: existingSeveredSite.tx, tz: existingSeveredSite.tz }
    : hasSeveredOrComposer
      ? null
      : placeSeveredOverpassScene(ctx);

  // 2. highwayCloverleaf: ONLY at junctions of two highway links (unless composed via highway_interchange kit)
  const hasInterchangeKit =
    hasSeveredOrComposer && (map.sceneSites || []).some((s) => s.kitId === 'highway_interchange');
  const junctions = hasInterchangeKit ? [] : findHighwayJunctions(graph, { minHubDist: 12, minSpacing: 22 });
  let cloverleafCount = 0;
  for (let ji = 0; ji < junctions.length && cloverleafCount < 3 && map.props.length < ctx.maxPropCap; ji++) {
    const j = junctions[ji];
    if (j.tx < 6 || j.tx >= gridSize - 6 || j.tz < 6 || j.tz >= gridSize - 6) continue;
    if (minDistToSpawns(j.tx, j.tz, map.spawns) < 20) continue;
    if (districtTileIndex[j.tz * gridSize + j.tx] >= 0) continue;
    if (isNearMajorRoadStructure(map, j.tx, j.tz, 8)) continue;
    if (severedSite && Math.hypot(j.tx - severedSite.tx, j.tz - severedSite.tz) < 16) continue;

    for (let oi = 0; oi < OFFSETS_R4.length; oi++) {
      const [ox, oz] = OFFSETS_R4[oi];
      const candX = j.tx + ox;
      const candZ = j.tz + oz;
      if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
      if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
      if (!canPlaceOnSurface(ctx, 'highwayCloverleaf', candX, candZ, 'land', { minSpawnDist: 18 })) continue;
      if (!ctx.farEnough('highwayCloverleaf', candX, candZ, 24)) continue;
      if (ctx.registerProp('highwayCloverleaf', candX, candZ, 0.98, 1.14, j.yaw, 0.04)) {
        cloverleafCount++;
        break;
      }
    }
  }

  // 3. pipeBridge: ONLY where a pipeline link crosses a road or water
  const pipeCrossings = findPipelineCrossings(graph, map.biomes, gridSize);
  ctx.pipeCrossings = pipeCrossings;
  for (let pi = 0; pi < pipeCrossings.length && map.props.length < ctx.maxPropCap; pi++) {
    const pc = pipeCrossings[pi];
    const offsets = pc.kind === 'water' ? OFFSETS_R4 : OFFSETS_R3;
    for (let oi = 0; oi < offsets.length; oi++) {
      const [ox, oz] = offsets[oi];
      const candX = pc.tx + ox;
      const candZ = pc.tz + oz;
      if (candX < 3 || candX >= gridSize - 3 || candZ < 3 || candZ >= gridSize - 3) continue;
      const surface = pc.kind === 'water' ? 'bank' : 'land';
      if (
        !canPlaceOnSurface(ctx, 'pipeBridge', candX, candZ, surface, {
          minSpawnDist: 16,
          allowNearBridge: true,
        })
      ) {
        continue;
      }
      if (!ctx.farEnough('pipeBridge', candX, candZ, 8.0)) continue;
      if (ctx.registerProp('pipeBridge', candX, candZ, 0.96, 1.1, pc.yaw, 0.04)) {
        break;
      }
    }
  }
}

interface SampledUtilityNode {
  tx: number;
  tz: number;
  yaw: number;
  isBend: boolean;
}

function sampleLinkBendsAndSpacing(
  path: ReadonlyArray<readonly [number, number]>,
  spacing: number
): SampledUtilityNode[] {
  if (path.length < 2) return [];
  const out: SampledUtilityNode[] = [];
  let sinceLast = spacing;
  for (let i = 0; i < path.length - 1; i++) {
    const [ax, az] = path[i];
    const [bx, bz] = path[i + 1];
    const dx = bx - ax;
    const dz = bz - az;
    const segLen = Math.hypot(dx, dz);
    if (segLen < 0.5) continue;
    const yaw = Math.atan2(dx, dz);

    let isBend = false;
    if (i > 0) {
      const [px, pz] = path[i - 1];
      const pdx = ax - px;
      const pdz = az - pz;
      const plen = Math.hypot(pdx, pdz);
      if (plen > 0.5) {
        const dot = (pdx * dx + pdz * dz) / (plen * segLen);
        if (dot < 0.94) isBend = true;
      }
    }

    if (isBend || i === 0) {
      out.push({ tx: Math.round(ax), tz: Math.round(az), yaw, isBend });
      sinceLast = 0;
    }

    let d = spacing - sinceLast;
    while (d < segLen - 1.5) {
      const t = d / segLen;
      out.push({
        tx: Math.round(ax + dx * t),
        tz: Math.round(az + dz * t),
        yaw,
        isBend: false,
      });
      d += spacing;
    }
    sinceLast = segLen - (d - spacing);
  }
  const last = path[path.length - 1];
  const prev = path[path.length - 2];
  out.push({
    tx: Math.round(last[0]),
    tz: Math.round(last[1]),
    yaw: Math.atan2(last[0] - prev[0], last[1] - prev[1]),
    isBend: false,
  });
  return out;
}

/**
 * Dress worldGraph `power` and `pipeline` links (#45):
 * - `power`: place `utilityPowerPylon` at bends & fixed spacing, plus `CatenaryLink` spans across all links
 * - `pipeline`: place `pipelineSegmentRun` (and occasional `pipelineJunctionValve` at bends), keeping `pipeBridge` crossings clear.
 */
export function placeUtilityLinkDressing(ctx: VignettePlacementContext): void {
  const { map, districtTileIndex } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;
  if (!graph) return;

  const placedPylons: MapProp[] = [];
  const findNearestExistingPylon = (wx: number, wz: number, maxDist: number): MapProp | null => {
    let best: MapProp | null = null;
    let bestD = maxDist;
    for (let i = 0; i < placedPylons.length; i++) {
      const d = Math.hypot(placedPylons[i].x - wx, placedPylons[i].z - wz);
      if (d <= bestD) {
        bestD = d;
        best = placedPylons[i];
      }
    }
    return best;
  };

  // 1. Power links: pylons at bends & fixed 10-tile spacing + catenary spans + crossing strobes
  const powerLinks = graph.links.filter((l) => l.cls === 'power' && l.path.length >= 2);
  for (let li = 0; li < powerLinks.length && map.props.length < ctx.maxPropCap; li++) {
    const link = powerLinks[li];
    const samples = sampleLinkBendsAndSpacing(link.path, 10);
    let prevPylon: MapProp | null = null;

    for (let si = 0; si < samples.length && map.props.length < ctx.maxPropCap; si++) {
      const s = samples[si];
      const sw = map.tileToWorld(s.tx, s.tz);
      let pylon = findNearestExistingPylon(sw.x, sw.z, 13.0);

      if (!pylon) {
        for (const allowOnLane of [false, true]) {
          for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
            const [ox, oz] = OFFSETS_R3[oi];
            const candX = s.tx + ox;
            const candZ = s.tz + oz;
            if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
            if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
            if (
              !canPlaceOnSurface(ctx, 'utilityPowerPylon', candX, candZ, 'land', {
                minSpawnDist: 16,
                allowOnLane,
              })
            ) {
              continue;
            }
            if (!ctx.farEnough('utilityPowerPylon', candX, candZ, 8.0)) continue;
            pylon = ctx.registerProp('utilityPowerPylon', candX, candZ, 0.98, 1.12, s.yaw, 0.04, 'network_utility');
            if (pylon) {
              placedPylons.push(pylon);
              break;
            }
          }
          if (pylon) break;
        }
      }

      if (pylon) {
        if (prevPylon && prevPylon !== pylon) {
          const span = Math.hypot(pylon.x - prevPylon.x, pylon.z - prevPylon.z);
          if (span >= 6 && span <= 48) {
            pushCatenaryLink(
              map,
              { x: prevPylon.x, y: prevPylon.y + 4.1 * prevPylon.scale, z: prevPylon.z },
              { x: pylon.x, y: pylon.y + 4.1 * pylon.scale, z: pylon.z },
              clampInt(Math.round(span * 8) / 100, 0.65, 1.9),
              'power'
            );
          }
        }
        prevPylon = pylon;
      }
    }
  }

  // Power crossing aircraft-warning strobes at road/water/maglev crossings
  const powerCrossings = findPowerCrossings(graph, map.biomes, gridSize, 10);
  for (let pci = 0; pci < powerCrossings.length; pci++) {
    const pc = powerCrossings[pci];
    const cw = map.tileToWorld(pc.tx, pc.tz);
    const pylon = findNearestExistingPylon(cw.x, cw.z, 18.0);
    if (pylon) {
      pushAmbientEmitter(map, pylon.x, pylon.z, 'flare', 0.9, '#ff3b30');
    } else {
      pushAmbientEmitter(map, cw.x, cw.z, 'flare', 0.85, '#ff3b30');
    }
  }

  // 2. Pipeline links: pipe segments, valve lights, pump houses, and pipeBridge crossings
  const pipeCrossings = ctx.pipeCrossings ?? findPipelineCrossings(graph, map.biomes, gridSize);
  const nearPipeCrossing = (tx: number, tz: number): boolean => {
    for (let i = 0; i < pipeCrossings.length; i++) {
      const dx = tx - pipeCrossings[i].tx;
      const dz = tz - pipeCrossings[i].tz;
      if (dx * dx + dz * dz < 12.25) return true;
    }
    return false;
  };

  const pipeLinks = graph.links.filter((l) => l.cls === 'pipeline' && l.path.length >= 2);
  let pumpHouseCount = 0;
  for (let li = 0; li < pipeLinks.length && map.props.length < ctx.maxPropCap; li++) {
    const link = pipeLinks[li];
    const samples = sampleLinkBendsAndSpacing(link.path, 7.5);
    for (let si = 0; si < samples.length && map.props.length < ctx.maxPropCap; si++) {
      const s = samples[si];
      if (nearPipeCrossing(s.tx, s.tz)) continue;
      // pipelineSegmentRun geometry runs along local X -> rotate by +PI/2 so it aligns with link tangent
      const pipeYaw = s.isBend ? s.yaw : s.yaw + Math.PI * 0.5;
      const tryType =
        s.isBend && si % 2 === 1 && ctx.farEnough('pipelineJunctionValve', s.tx, s.tz, 16)
          ? 'pipelineJunctionValve'
          : 'pipelineSegmentRun';

      let placedPipeProp: MapProp | null = null;
      for (const allowOnLane of [false, true]) {
        for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
          const [ox, oz] = OFFSETS_R3[oi];
          const candX = s.tx + ox;
          const candZ = s.tz + oz;
          if (candX < 4 || candX >= gridSize - 4 || candZ < 4 || candZ >= gridSize - 4) continue;
          if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
          if (nearPipeCrossing(candX, candZ)) continue;
          if (!canPlaceOnSurface(ctx, tryType, candX, candZ, 'land', { minSpawnDist: 17, allowOnLane })) continue;
          if (!ctx.farEnough(tryType, candX, candZ, tryType === 'pipelineJunctionValve' ? 16 : 6.0)) continue;
          placedPipeProp = ctx.registerProp(tryType, candX, candZ, 0.96, 1.08, pipeYaw, 0.04, 'network_utility');
          if (placedPipeProp) break;
        }
        if (placedPipeProp) break;
      }

      if (placedPipeProp && tryType === 'pipelineJunctionValve') {
        pushAmbientEmitter(map, placedPipeProp.x, placedPipeProp.z, 'flare', 0.72, '#ff7a28');
      }

      // Periodic off-lane pump house cluster along pipeline links
      if (
        pumpHouseCount < 3 &&
        si > 0 &&
        si < samples.length - 1 &&
        si % 4 === 2 &&
        ctx.farEnough('storageTankCluster', s.tx, s.tz, 36.0)
      ) {
        let pumpTank: MapProp | null = null;
        for (let oi = 0; oi < OFFSETS_R3.length; oi++) {
          const [ox, oz] = OFFSETS_R3[oi];
          const candX = s.tx + ox;
          const candZ = s.tz + oz;
          if (candX < 5 || candX >= gridSize - 5 || candZ < 5 || candZ >= gridSize - 5) continue;
          if (districtTileIndex[candZ * gridSize + candX] >= 0) continue;
          if (nearPipeCrossing(candX, candZ)) continue;
          const tankType = pumpHouseCount % 2 === 0 ? 'storageTankCluster' : 'freightSiloRow';
          if (!canPlaceOnSurface(ctx, tankType, candX, candZ, 'land', { minSpawnDist: 18 })) continue;
          if (!ctx.farEnough(null, candX, candZ, 3.2)) continue;
          pumpTank = ctx.registerProp(tankType, candX, candZ, 0.96, 1.08, s.yaw, 0.04, 'network_utility');
          if (pumpTank) {
            pumpHouseCount++;
            pushAmbientEmitter(map, pumpTank.x, pumpTank.z, 'steam', 0.8, '#8ef5ff');
            const px = Math.cos(s.yaw);
            const pz = -Math.sin(s.yaw);
            const vx = Math.round(candX + px * 2);
            const vz = Math.round(candZ + pz * 2);
            const valve = tryPlaceDressingProp(ctx, 'pipelineJunctionValve', vx, vz, 'land', 0.95, 1.06, s.yaw, {
              minSpawnDist: 18,
              stage: 'network_utility',
            });
            if (valve) {
              pushAmbientEmitter(map, valve.x, valve.z, 'flare', 0.75, '#ff7a28');
              pushCatenaryLink(
                map,
                { x: pumpTank.x, y: pumpTank.y + 2.0, z: pumpTank.z },
                { x: valve.x, y: valve.y + 1.5, z: valve.z },
                0.45,
                'pipe'
              );
            }
            const gx = Math.round(candX - px * 2);
            const gz = Math.round(candZ - pz * 2);
            tryPlaceDressingProp(ctx, 'steamVentGrate', gx, gz, 'land', 0.95, 1.05, s.yaw, {
              minSpawnDist: 18,
              stage: 'network_utility',
            });
            break;
          }
        }
      }
    }
  }
}

/**
 * Compose each urban district's outward perimeter skirt (car parks, depots, outward-facing billboards)
 * and place a gateway sign mount at EVERY `highway` link entry to a district (#52).
 */
export function placeDistrictSkirtsAndGateways(ctx: VignettePlacementContext): void {
  const { map, rng, occupied } = ctx;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const districts = map.urbanDistricts || [];
  if (districts.length === 0) return;

  // 1. Gateway sign mount at EVERY highway link entry to a district
  const entries = findDistrictHighwayEntries(map.worldGraph, districts);
  const hasSignageMountNear = (tx: number, tz: number, radiusTiles: number): boolean => {
    const w = map.tileToWorld(tx, tz);
    const rWorldSq = radiusTiles * (map.tileSize || 2) * (radiusTiles * (map.tileSize || 2));
    for (let i = 0; i < map.props.length; i++) {
      const p = map.props[i];
      if (!GATEWAY_SIGN_MOUNT_TYPES.has(p.type)) continue;
      const dx = p.x - w.x;
      const dz = p.z - w.z;
      if (dx * dx + dz * dz <= rWorldSq) return true;
    }
    return false;
  };

  for (let ei = 0; ei < entries.length && map.props.length < ctx.maxPropCap; ei++) {
    const entry = entries[ei];
    if (hasSignageMountNear(entry.tx, entry.tz, 4.2)) continue;

    const fx = Math.sin(entry.yaw);
    const fz = Math.cos(entry.yaw);
    const px = Math.cos(entry.yaw);
    const pz = -Math.sin(entry.yaw);

    let placed: MapProp | null = null;
    for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5]) {
      for (const lat of [0, 1, -1]) {
        const cx = clampInt(Math.round(entry.tx + fx * step + px * lat), 2, gridSize - 3);
        const cz = clampInt(Math.round(entry.tz + fz * step + pz * lat), 2, gridSize - 3);
        placed = tryPlaceDressingProp(ctx, 'highwayGantrySpan', cx, cz, 'asphalt_overhead', 0.98, 1.1, entry.yaw, {
          minSpawnDist: 6.0,
          allowNearBridge: true,
          minPeerDist: 2.5,
          stage: 'highway_dressing',
        });
        if (placed) break;
      }
      if (placed) break;
    }

    if (!placed) {
      for (const step of [0, 1, -1, 2, -2, 3, -3, 4, -4]) {
        for (const side of [1, -1]) {
          for (const lat of [2, 3, 4]) {
            const cx = clampInt(Math.round(entry.tx + fx * step + px * side * lat), 2, gridSize - 3);
            const cz = clampInt(Math.round(entry.tz + fz * step + pz * side * lat), 2, gridSize - 3);
            placed = tryPlaceDressingProp(ctx, 'cantileverSignMast', cx, cz, 'land', 0.96, 1.1, entry.yaw, {
              minSpawnDist: 6.0,
              allowNearBridge: true,
              allowOnLane: true,
              minPeerDist: 2.5,
              stage: 'highway_dressing',
            });
            if (placed) break;
          }
          if (placed) break;
        }
        if (placed) break;
      }
    }

    // Final fallback when a highway curves immediately at a bridge/scene footprint around the entry point
    if (!placed) {
      for (let rad = 1; rad <= 5 && !placed; rad++) {
        for (let dz = -rad; dz <= rad && !placed; dz++) {
          for (let dx = -rad; dx <= rad && !placed; dx++) {
            if (Math.max(Math.abs(dx), Math.abs(dz)) !== rad) continue;
            const cx = clampInt(entry.tx + dx, 2, gridSize - 3);
            const cz = clampInt(entry.tz + dz, 2, gridSize - 3);
            placed =
              tryPlaceDressingProp(ctx, 'highwayGantrySpan', cx, cz, 'asphalt_overhead', 0.98, 1.1, entry.yaw, {
                minSpawnDist: 6.0,
                allowNearBridge: true,
                minPeerDist: 2.0,
                stage: 'highway_dressing',
              }) ??
              tryPlaceDressingProp(ctx, 'cantileverSignMast', cx, cz, 'land', 0.96, 1.1, entry.yaw, {
                minSpawnDist: 6.0,
                allowNearBridge: true,
                allowOnLane: true,
                minPeerDist: 2.0,
                stage: 'highway_dressing',
              });
          }
        }
      }
    }
  }

  // 2. Outward perimeter skirts around each district (car parks, depots, outward billboards)
  const linkCoreMask = ctx.linkCoreMask ?? (ctx.linkCoreMask = buildLinkCoreMask(map));
  const sectorCount = 12;
  const twoPi = Math.PI * 2;
  const { biomes } = map;

  for (let di = 0; di < districts.length && map.props.length < ctx.maxPropCap; di++) {
    const d = districts[di];
    const rMin = d.radius + 0.25;
    const rMax = d.radius + 1.8;
    const rMin2 = rMin * rMin;
    const rMax2 = rMax * rMax;

    const sectorBuckets: Array<Array<{ tx: number; tz: number; adjRoad: boolean; outYaw: number }>> = Array.from(
      { length: sectorCount },
      () => []
    );

    const x0 = clampInt(Math.floor(d.cx - rMax), 3, gridSize - 4);
    const x1 = clampInt(Math.ceil(d.cx + rMax), 3, gridSize - 4);
    const z0 = clampInt(Math.floor(d.cz - rMax), 3, gridSize - 4);
    const z1 = clampInt(Math.ceil(d.cz + rMax), 3, gridSize - 4);

    for (let tz = z0; tz <= z1; tz++) {
      for (let tx = x0; tx <= x1; tx++) {
        const dx = tx - d.cx;
        const dz = tz - d.cz;
        const d2 = dx * dx + dz * dz;
        if (d2 < rMin2 || d2 > rMax2) continue;
        const idx = tz * gridSize + tx;
        if (occupied.has(idx) || linkCoreMask[idx]) continue;
        if (biomes[idx] !== BIOME.DIRT && biomes[idx] !== BIOME.MARSH) continue;
        const outYaw = Math.atan2(dx, dz);
        const normAng = ((outYaw % twoPi) + twoPi) % twoPi;
        const secIdx = Math.min(sectorCount - 1, Math.floor((normAng / twoPi) * sectorCount));
        let adjRoad = false;
        for (let k = 0; k < CARDINAL_4.length; k++) {
          const nx = tx + CARDINAL_4[k][0];
          const nz = tz + CARDINAL_4[k][1];
          if (nx >= 0 && nx < gridSize && nz >= 0 && nz < gridSize && biomes[nz * gridSize + nx] === BIOME.ASPHALT) {
            adjRoad = true;
            break;
          }
        }
        sectorBuckets[secIdx].push({ tx, tz, adjRoad, outYaw });
      }
    }

    const depotPool =
      d.kind === 'industrial_hub'
        ? ['cargoContainerYard', 'freightSiloRow', 'cyberCrateCluster', 'storageTankCluster']
        : d.kind === 'bio_civic'
          ? ['solarMarketCanopy', 'waterTankGantry', 'vendingKioskRow', 'cyberCrateCluster']
          : ['transitHubPavilion', 'vendingKioskRow', 'cyberCrateCluster', 'fuelCanopyBay'];

    let skirtPlaced = 0;
    const skirtTarget = 10;
    for (let si = 0; si < sectorCount && skirtPlaced < skirtTarget && map.props.length < ctx.maxPropCap; si++) {
      const cands = sectorBuckets[si];
      if (cands.length === 0) continue;
      // Prefer road-adjacent tiles for car parks & billboards
      cands.sort((a, b) => Number(b.adjRoad) - Number(a.adjRoad) || a.tz * gridSize + a.tx - (b.tz * gridSize + b.tx));

      const mode = si % 3; // 0 = car park, 1 = outward-facing billboard, 2 = depot
      for (let ci = 0; ci < cands.length; ci++) {
        const c = cands[ci];
        let prop: MapProp | null = null;
        if (mode === 0) {
          prop = tryPlaceDressingProp(ctx, 'parkedCar', c.tx, c.tz, 'land', 0.94, 1.12, c.outYaw + Math.PI * 0.5, {
            minSpawnDist: 11.5,
            minPeerDist: 2.8,
            stage: 'district_skirt',
          });
          if (prop) {
            // Pair car park with a second car or curb streetLamp nearby
            const alt = cands.find((o) => o !== c && Math.hypot(o.tx - c.tx, o.tz - c.tz) >= 1.5);
            if (alt) {
              const buddy = rng.next() < 0.6 ? 'parkedCar' : 'streetLamp';
              if (
                tryPlaceDressingProp(ctx, buddy, alt.tx, alt.tz, 'land', 0.92, 1.1, c.outYaw, {
                  minSpawnDist: 11.5,
                  minPeerDist: 2.5,
                  stage: 'district_skirt',
                })
              ) {
                skirtPlaced++;
              }
            }
          }
        } else if (mode === 1) {
          const bbType = si % 6 === 1 ? 'holoBillboard' : si % 6 === 4 ? 'neonBillboardStack' : 'neonSign';
          prop = tryPlaceDressingProp(ctx, bbType, c.tx, c.tz, 'land', 0.95, 1.14, c.outYaw, {
            minSpawnDist: 11.5,
            minPeerDist: 4.5,
            stage: 'district_skirt',
          });
        } else {
          const depType = depotPool[(si + di) % depotPool.length];
          prop = tryPlaceDressingProp(ctx, depType, c.tx, c.tz, 'land', 0.94, 1.12, c.outYaw, {
            minSpawnDist: 11.5,
            minPeerDist: 4.0,
            stage: 'district_skirt',
          });
        }
        if (prop) {
          skirtPlaced++;
          break;
        }
      }
    }
  }
}

/**
 * Dress major highways, arterial junctions, tracks, maglev routes, and bridges by worldGraph link class (#52).
 */
export function populateHighwayAndBridgeDressing(ctx: VignettePlacementContext): void {
  const { map, rng, districtTileIndex } = ctx;
  const { biomes, walkGrid } = map;
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const graph = map.worldGraph;

  // 1. Bridgehead Abutments, Suspension Pylons, Channel Pier Columns, Viaducts & Causeways (#52, #71)
  const bridges = [
    ...(Array.isArray(map.bridges) ? map.bridges : []),
    ...(Array.isArray(map.viaducts) ? map.viaducts : []),
  ];
  for (let i = 0; i < bridges.length; i++) {
    const br = bridges[i];
    const ax = br.ax ?? br.tx;
    const az = br.az ?? br.tz;
    const bx = br.bx ?? br.tx;
    const bz = br.bz ?? br.tz;
    const yaw = br.yaw ?? Math.atan2(bx - ax, bz - az);
    const px = Math.cos(yaw);
    const pz = -Math.sin(yaw);

    const fx = Math.sin(yaw);
    const fz = Math.cos(yaw);
    const mx = (ax + bx) * 0.5;
    const mz = (az + bz) * 0.5;
    const p1x = ax + (bx - ax) * 0.35;
    const p1z = az + (bz - az) * 0.35;
    const p2x = ax + (bx - ax) * 0.65;
    const p2z = az + (bz - az) * 0.65;

    if (br.kind === 'viaduct') {
      for (const [dx, dz] of [
        [mx, mz],
        [p1x, p1z],
        [p2x, p2z],
      ]) {
        tryPlaceDressingProp(ctx, 'viaductDeck', dx, dz, 'asphalt_overhead', 0.98, 1.04, yaw, {
          minSpawnDist: 10.0,
          allowNearBridge: true,
          allowOnBridgeDeck: true,
          minPeerDist: 2.8,
          jitter: 0,
          stage: 'highway_dressing',
        });
      }
      for (const [sx, sz] of [
        [mx + px * 2.4, mz + pz * 2.4],
        [mx - px * 2.4, mz - pz * 2.4],
        [p1x + px * 2.4, p1z + pz * 2.4],
        [p2x - px * 2.4, p2z - pz * 2.4],
      ]) {
        if (
          !tryPlaceDressingProp(ctx, 'viaductPier', sx, sz, 'bank', 0.96, 1.08, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 3.5,
            stage: 'highway_dressing',
          })
        ) {
          tryPlaceDressingProp(ctx, 'viaductPier', sx, sz, 'water_or_seep', 0.96, 1.08, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 3.5,
            stage: 'highway_dressing',
          });
        }
      }
      for (const [rx, rz] of [
        [ax - fx * 1.5, az - fz * 1.5],
        [bx + fx * 1.5, bz + fz * 1.5],
      ]) {
        tryPlaceDressingProp(ctx, 'interchangeRamp', rx, rz, 'asphalt_overhead', 0.96, 1.04, yaw, {
          minSpawnDist: 10.0,
          allowNearBridge: true,
          allowOnBridgeDeck: true,
          minPeerDist: 4.0,
          jitter: 0,
          stage: 'highway_dressing',
        });
      }
      for (const [ex, ez, dir] of [
        [ax, az, -1],
        [bx, bz, 1],
      ]) {
        for (const side of [1, -1]) {
          tryPlaceDressingProp(
            ctx,
            'reflectorPostRow',
            ex + px * side * 2.1 + fx * dir * 1.5,
            ez + pz * side * 2.1 + fz * dir * 1.5,
            'land',
            0.96,
            1.04,
            yaw,
            {
              minSpawnDist: 10.0,
              allowNearBridge: true,
              minPeerDist: 3.5,
              stage: 'highway_dressing',
            }
          );
        }
      }
      continue;
    }

    if (br.kind === 'causeway') {
      for (const [cx, cz] of [
        [mx, mz],
        [p1x, p1z],
        [p2x, p2z],
      ]) {
        if (
          !tryPlaceDressingProp(ctx, 'causewayCulvert', cx, cz, 'asphalt_overhead', 0.98, 1.04, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            allowOnBridgeDeck: true,
            minPeerDist: 3.5,
            jitter: 0,
            stage: 'highway_dressing',
          })
        ) {
          tryPlaceDressingProp(ctx, 'causewayCulvert', cx, cz, 'water_or_seep', 0.98, 1.04, yaw, {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            allowOnBridgeDeck: true,
            minPeerDist: 3.5,
            jitter: 0,
            stage: 'highway_dressing',
          });
        }
      }
    }

    for (const [ex, ez, dir] of [
      [ax, az, -1],
      [bx, bz, 1],
    ]) {
      for (const side of [1, -1]) {
        let placedAbutment = false;
        for (const back of [0, 1, 2, -1]) {
          for (const lat of [2.4, 3.2]) {
            if (
              tryPlaceDressingProp(
                ctx,
                'bridgeAbutmentWall',
                ex + px * side * lat + fx * dir * back,
                ez + pz * side * lat + fz * dir * back,
                'bank',
                0.96,
                1.1,
                yaw,
                {
                  allowNearBridge: true,
                  minPeerDist: 3.5,
                  stage: 'highway_dressing',
                }
              )
            ) {
              placedAbutment = true;
              break;
            }
          }
          if (placedAbutment) break;
        }
        tryPlaceDressingProp(
          ctx,
          'reflectorPostRow',
          ex + px * side * 2.1 + fx * dir * 2.5,
          ez + pz * side * 2.1 + fz * dir * 2.5,
          'land',
          0.95,
          1.05,
          yaw,
          {
            minSpawnDist: 10.0,
            allowNearBridge: true,
            minPeerDist: 4.0,
            stage: 'highway_dressing',
          }
        );
      }
    }

    if (br.kind === 'causeway') continue;

    for (const [sx, sz] of [
      [p1x + px * 2.5, p1z + pz * 2.5],
      [p2x - px * 2.5, p2z - pz * 2.5],
    ]) {
      if (
        !tryPlaceDressingProp(ctx, 'bridgeSuspensionPylon', sx, sz, 'bank', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
          stage: 'highway_dressing',
        })
      ) {
        tryPlaceDressingProp(ctx, 'bridgeSuspensionPylon', sx, sz, 'water_or_seep', 0.98, 1.12, yaw, {
          allowNearBridge: true,
          minPeerDist: 4.0,
          stage: 'highway_dressing',
        });
      }
    }
    if (
      !tryPlaceDressingProp(ctx, 'bridgePierColumn', mx + px * 2.2, mz + pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      })
    ) {
      tryPlaceDressingProp(ctx, 'bridgePierColumn', mx + px * 2.2, mz + pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      });
    }
    if (
      !tryPlaceDressingProp(ctx, 'bridgePierColumn', mx - px * 2.2, mz - pz * 2.2, 'water_or_seep', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      })
    ) {
      tryPlaceDressingProp(ctx, 'bridgePierColumn', mx - px * 2.2, mz - pz * 2.2, 'bank', 0.96, 1.1, yaw, {
        allowNearBridge: true,
        minPeerDist: 3.5,
        stage: 'highway_dressing',
      });
    }
  }

  // 2. Highway Link Dressing (light pylons, gantry signs, barriers along worldGraph 'highway' links only)
  const hwLinks = graph
    ? graph.links.filter((l) => l.cls === 'highway' && l.state === 'intact' && l.path.length >= 2)
    : [];
  const hwShoulderSamples: Array<[number, number, number]> = [];
  const hwOverheadSamples: Array<[number, number, number]> = [];

  if (hwLinks.length > 0) {
    for (let li = 0; li < hwLinks.length; li++) {
      const samples = sampleLinkBendsAndSpacing(hwLinks[li].path, 5.0);
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        if (s.tx < 6 || s.tx >= gridSize - 6 || s.tz < 6 || s.tz >= gridSize - 6) continue;
        if (isInsideSpawnBuildZone(s.tx, s.tz, map.spawns)) continue;
        if (minDistToSpawns(s.tx, s.tz, map.spawns) < 16) continue;
        if (isNearBridgeOrSalvage(map, s.tx, s.tz, 4.0)) continue;
        if (districtTileIndex[s.tz * gridSize + s.tx] >= 0) continue;

        const idx = s.tz * gridSize + s.tx;
        if (biomes[idx] === BIOME.ASPHALT && walkGrid[idx] === 1) {
          hwOverheadSamples.push([s.tx, s.tz, s.yaw]);
        }
        const px = Math.cos(s.yaw);
        const pz = -Math.sin(s.yaw);
        const side = (s.tx + s.tz + si) % 2 === 0 ? 1 : -1;
        const stx = Math.round(s.tx + px * side * 2.2);
        const stz = Math.round(s.tz + pz * side * 2.2);
        if (stx >= 3 && stx < gridSize - 3 && stz >= 3 && stz < gridSize - 3) {
          hwShoulderSamples.push([stx, stz, s.yaw]);
        }
      }
    }
  } else {
    // Fallback when no worldGraph links are present
    for (let tz = 8; tz < gridSize - 8; tz += 3) {
      for (let tx = 8; tx < gridSize - 8; tx += 3) {
        const idx = tz * gridSize + tx;
        if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
        if (isInsideSpawnBuildZone(tx, tz, map.spawns)) continue;
        if (minDistToSpawns(tx, tz, map.spawns) < 16) continue;
        if (isNearBridgeOrSalvage(map, tx, tz, 4.0)) continue;
        const yaw = computeRoadYaw(biomes, gridSize, tx, tz);
        if (districtTileIndex[idx] < 0) hwOverheadSamples.push([tx, tz, yaw]);
        const px = Math.cos(yaw);
        const pz = -Math.sin(yaw);
        const side = (tx + tz) % 2 === 0 ? 1 : -1;
        const stx = Math.round(tx + px * side * 2.0);
        const stz = Math.round(tz + pz * side * 2.0);
        if (stx >= 3 && stx < gridSize - 3 && stz >= 3 && stz < gridSize - 3) {
          hwShoulderSamples.push([stx, stz, yaw]);
        }
      }
    }
  }

  let lightCount = 0;
  let guardrailCount = 0;
  let soundWallCount = 0;
  let signMastCount = 0;
  let barrierCount = 0;
  let reflectorCount = 0;
  for (let i = 0; i < hwShoulderSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = hwShoulderSamples[i];
    if (districtTileIndex[tz * gridSize + tx] >= 0) continue;
    const roll = rng.next();
    if (lightCount < 32 && roll < 0.3) {
      if (
        tryPlaceDressingProp(ctx, 'highwayLightPylon', tx, tz, 'land', 0.96, 1.1, yaw + Math.PI * 0.5, {
          minPeerDist: 14.0,
          stage: 'highway_dressing',
        })
      ) {
        lightCount++;
      }
    } else if (guardrailCount < 22 && roll < 0.48) {
      if (
        tryPlaceDressingProp(ctx, 'roadsideGuardrail', tx, tz, 'land', 0.95, 1.08, yaw, {
          minPeerDist: 12.0,
          stage: 'highway_dressing',
        })
      ) {
        guardrailCount++;
      }
    } else if (reflectorCount < 14 && roll < 0.62) {
      if (
        tryPlaceDressingProp(ctx, 'reflectorPostRow', tx, tz, 'land', 0.95, 1.05, yaw, {
          minPeerDist: 14.0,
          stage: 'highway_dressing',
        })
      ) {
        reflectorCount++;
      }
    } else if (soundWallCount < 16 && roll < 0.76) {
      if (
        tryPlaceDressingProp(ctx, 'highwaySoundWall', tx, tz, 'land', 0.96, 1.1, yaw, {
          minPeerDist: 15.0,
          stage: 'highway_dressing',
        })
      ) {
        soundWallCount++;
      }
    } else if (signMastCount < 14 && roll < 0.88) {
      if (
        tryPlaceDressingProp(ctx, 'cantileverSignMast', tx, tz, 'land', 0.98, 1.12, yaw, {
          minPeerDist: 22.0,
          stage: 'highway_dressing',
        })
      ) {
        signMastCount++;
      }
    } else if (barrierCount < 16) {
      if (
        tryPlaceDressingProp(ctx, 'jerseyBarrierRun', tx, tz, 'land', 0.94, 1.06, yaw, {
          minPeerDist: 16.0,
          stage: 'highway_dressing',
        })
      ) {
        barrierCount++;
      }
    }
  }

  let gantryCount = 0;
  let lanternCount = 0;
  let rampCount = 0;
  for (let i = 0; i < hwOverheadSamples.length && map.props.length < ctx.maxPropCap; i++) {
    const [tx, tz, yaw] = hwOverheadSamples[i];
    if (gantryCount < 10) {
      if (
        tryPlaceDressingProp(ctx, 'highwayGantrySpan', tx, tz, 'asphalt_overhead', 1.0, 1.12, yaw, {
          minPeerDist: 26.0,
          stage: 'highway_dressing',
        })
      ) {
        gantryCount++;
      }
    } else if (lanternCount < 8 && (lanternCount < 3 || rng.next() < 0.35)) {
      if (
        tryPlaceDressingProp(ctx, 'neonLanternArch', tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
          minPeerDist: 22.0,
          stage: 'highway_dressing',
        })
      ) {
        lanternCount++;
      }
    } else if (rampCount < 4) {
      if (
        tryPlaceDressingProp(ctx, 'interchangeRamp', tx, tz, 'asphalt_overhead', 0.98, 1.04, yaw, {
          minPeerDist: 28.0,
          jitter: 0,
          stage: 'highway_dressing',
        })
      ) {
        rampCount++;
      }
    }
  }

  // 3. District interior street overhead arches (crosswalk & lantern arches inside urbanDistricts)
  let crosswalkCount = 0;
  let distLanternCount = 0;
  for (let di = 0; di < (map.urbanDistricts || []).length && map.props.length < ctx.maxPropCap; di++) {
    const d = map.urbanDistricts[di];
    const x0 = clampInt(d.cx - d.radius, 4, gridSize - 5);
    const x1 = clampInt(d.cx + d.radius, 4, gridSize - 5);
    const z0 = clampInt(d.cz - d.radius, 4, gridSize - 5);
    const z1 = clampInt(d.cz + d.radius, 4, gridSize - 5);
    for (let tz = z0; tz <= z1; tz += 4) {
      for (let tx = x0; tx <= x1; tx += 4) {
        const idx = tz * gridSize + tx;
        if (districtTileIndex[idx] !== di) continue;
        if (biomes[idx] !== BIOME.ASPHALT || walkGrid[idx] !== 1) continue;
        if (isInsideSpawnBuildZone(tx, tz, map.spawns) || minDistToSpawns(tx, tz, map.spawns) < 14) continue;
        const yaw = computeRoadYaw(biomes, gridSize, tx, tz);
        if (d.kind === 'bio_civic' && distLanternCount < 10) {
          if (
            tryPlaceDressingProp(ctx, 'neonLanternArch', tx, tz, 'asphalt_overhead', 0.98, 1.1, yaw, {
              minPeerDist: 18.0,
              stage: 'highway_dressing',
            })
          ) {
            distLanternCount++;
          }
        } else if (crosswalkCount < 12) {
          if (
            tryPlaceDressingProp(ctx, 'crosswalkSignalArch', tx, tz, 'asphalt_overhead', 0.98, 1.08, yaw, {
              minPeerDist: 18.0,
              stage: 'highway_dressing',
            })
          ) {
            crosswalkCount++;
          }
        }
      }
    }
  }

  // 4. Arterial links: lamps & signs at junctions ONLY (#52)
  if (graph) {
    const artJunctions = findArterialJunctions(graph, map.urbanDistricts || [], 12);
    for (let ji = 0; ji < artJunctions.length && map.props.length < ctx.maxPropCap; ji++) {
      const j = artJunctions[ji];
      if (j.tx < 5 || j.tx >= gridSize - 5 || j.tz < 5 || j.tz >= gridSize - 5) continue;
      if (isInsideSpawnBuildZone(j.tx, j.tz, map.spawns) || minDistToSpawns(j.tx, j.tz, map.spawns) < 15) continue;
      const px = Math.cos(j.yaw);
      const pz = -Math.sin(j.yaw);

      let placedLamp = false;
      for (const side of [1, -1]) {
        for (const lat of [2, 3]) {
          const lx = clampInt(Math.round(j.tx + px * side * lat), 3, gridSize - 4);
          const lz = clampInt(Math.round(j.tz + pz * side * lat), 3, gridSize - 4);
          if (
            tryPlaceDressingProp(ctx, 'streetLamp', lx, lz, 'land', 0.94, 1.08, j.yaw, {
              minSpawnDist: 14.0,
              minPeerDist: 8.0,
              stage: 'network_dressing',
            })
          ) {
            placedLamp = true;
            break;
          }
        }
        if (placedLamp) break;
      }

      const signType = ji % 2 === 0 ? 'cantileverSignMast' : 'neonSign';
      let placedSign = false;
      for (const side of [-1, 1]) {
        for (const lat of [2, 3]) {
          const sx = clampInt(Math.round(j.tx + px * side * lat), 3, gridSize - 4);
          const sz = clampInt(Math.round(j.tz + pz * side * lat), 3, gridSize - 4);
          if (
            tryPlaceDressingProp(ctx, signType, sx, sz, 'land', 0.95, 1.08, j.yaw, {
              minSpawnDist: 14.0,
              minPeerDist: 12.0,
              stage: 'network_dressing',
            })
          ) {
            placedSign = true;
            break;
          }
        }
        if (placedSign) break;
      }
    }

    // 5. Track links: passable/render-safe marker posts (never change walkable or buildable tiles!)
    const trackLinks = graph.links.filter((l) => l.cls === 'track' && l.path.length >= 2);
    if (!Array.isArray(map.trackMarkers)) map.trackMarkers = [];
    for (let li = 0; li < trackLinks.length; li++) {
      const samples = sampleLinkBendsAndSpacing(trackLinks[li].path, 9.0);
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        const px = Math.cos(s.yaw);
        const pz = -Math.sin(s.yaw);
        const side = si % 2 === 0 ? 1 : -1;
        const mtx = clampInt(Math.round(s.tx + px * side * 1.15), 2, gridSize - 3);
        const mtz = clampInt(Math.round(s.tz + pz * side * 1.15), 2, gridSize - 3);
        const mIdx = mtz * gridSize + mtx;
        if (districtTileIndex[mIdx] >= 0) continue;
        if (isInsideSpawnBuildZone(mtx, mtz, map.spawns)) continue;
        const b = biomes[mIdx];
        if (b !== BIOME.DIRT && b !== BIOME.MARSH) continue;
        const mw = map.tileToWorld(mtx, mtz);
        if (map.trackMarkers.some((m) => (m.tx - mtx) ** 2 + (m.tz - mtz) ** 2 < 25)) continue;
        map.trackMarkers.push({
          x: mw.x,
          y: map.getHeightAtWorld(mw.x, mw.z),
          z: mw.z,
          yaw: s.yaw,
          tx: mtx,
          tz: mtz,
        });
      }
    }

    // 6. Maglev links: elevated catenary & roadside signal masts
    const maglevLinks = graph.links.filter((l) => l.cls === 'maglev' && l.path.length >= 2);
    for (let li = 0; li < maglevLinks.length && map.props.length < ctx.maxPropCap; li++) {
      const samples = sampleLinkBendsAndSpacing(maglevLinks[li].path, 11.0);
      let prevAnchor: { x: number; y: number; z: number } | null = null;
      for (let si = 0; si < samples.length; si++) {
        const s = samples[si];
        const px = Math.cos(s.yaw);
        const pz = -Math.sin(s.yaw);
        let mast: MapProp | null = null;
        if (
          s.tx >= 4 &&
          s.tx < gridSize - 4 &&
          s.tz >= 4 &&
          s.tz < gridSize - 4 &&
          districtTileIndex[s.tz * gridSize + s.tx] < 0 &&
          !isNearBridgeOrSalvage(map, s.tx, s.tz, 4.5)
        ) {
          for (const side of [1, -1]) {
            for (const lat of [2, 3]) {
              const mx = clampInt(Math.round(s.tx + px * side * lat), 4, gridSize - 5);
              const mz = clampInt(Math.round(s.tz + pz * side * lat), 4, gridSize - 5);
              mast = tryPlaceDressingProp(ctx, 'cantileverSignMast', mx, mz, 'land', 0.94, 1.06, s.yaw, {
                minSpawnDist: 16.0,
                minPeerDist: 16.0,
                stage: 'network_dressing',
              });
              if (mast) break;
            }
            if (mast) break;
          }
        }
        const curAnchor = mast
          ? { x: mast.x, y: mast.y + 3.2 * mast.scale, z: mast.z }
          : (() => {
              const w = map.tileToWorld(s.tx, s.tz);
              return { x: w.x, y: map.getHeightAtWorld(w.x, w.z) + 3.8, z: w.z };
            })();
        if (prevAnchor) {
          const span = Math.hypot(curAnchor.x - prevAnchor.x, curAnchor.z - prevAnchor.z);
          if (span >= 6 && span <= 44) {
            pushCatenaryLink(map, prevAnchor, curAnchor, 0.45, 'neon');
          }
        }
        prevAnchor = curAnchor;
      }
    }
  }
}

export function getWorldBoundsCheck(wx: number, wz: number, worldSize = 384): boolean {
  return wx >= 2.0 && wx <= worldSize - 2.0 && wz >= 2.0 && wz <= worldSize - 2.0;
}
