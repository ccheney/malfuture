/**
 * Shared prop placement helpers for the map prop stages: the placement context, surface rules,
 * the link-core clearance mask, ambient emitter and catenary anchors, and the concrete pad stamp.
 *
 * These lived in `vignettes.ts` until the 12 vignette kinds became scene kit records (#49); the
 * file holds no scene recipes. Strictly independent of src/engine, src/ui, and src/ai.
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
  WAVE7_CRASHED_HULK_PARTS,
  WAVE7_PASSABLE_PROP_TYPES,
} from '../../assets/cityPropsWave7.js';

const DEFAULT_GRID_SIZE = 192;

function clampInt(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export const WAVE6_PROP_TYPES = new Set<string>(Object.keys(WAVE6_CITY_PROP_STATS));
export const WAVE7_PROP_TYPES = new Set<string>(Object.keys(WAVE7_CITY_PROP_STATS));

/** Ambient and natural props units walk through; the audit and the kept-clear paths treat them as open. */
export const NON_BLOCKING_AMBIENT_PROPS = new Set([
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

export const PASSABLE_OVERHEAD_PROPS = new Set<string>([...WAVE6_PASSABLE_PROP_TYPES, ...WAVE7_PASSABLE_PROP_TYPES]);

/** Whether a prop of `type` blocks the tile it stands on for walking (the audit's rule). */
export function isWalkBlockingProp(type: string): boolean {
  return !PASSABLE_OVERHEAD_PROPS.has(type) && !NON_BLOCKING_AMBIENT_PROPS.has(type);
}

/**
 * Blocking footprints wider than one tile (#66, #75): the simulation blocks an n x n square of tiles
 * centred on the prop (`propsAndCraters.ts`). The scene composer checks and reserves the same tiles, and
 * the kept-clear paths and the audit block them, so the generator and the simulation agree.
 */
const WIDE_FOOTPRINTS = new Map<string, number>([
  ...Object.entries(WAVE7_CITY_PROP_STATS)
    .filter(([, st]) => st.footprint >= 2 && !st.passable)
    .map(([type, st]): [string, number] => [type, Math.round(st.footprint)]),
  ...WAVE7_CRASHED_HULK_PARTS.map((type): [string, number] => [type, 3]),
]);

/** Footprint side in tiles of a blocking map prop: 1 unless listed in `WIDE_FOOTPRINTS`. */
export function blockingFootprintSize(type: string): number {
  return WIDE_FOOTPRINTS.get(type) ?? 1;
}

/**
 * Tile indices a blocking prop of `type` at tile `(tx, tz)` (standing at the tile centre) blocks, in
 * bounds only: the simulation's n x n square, whose first tile is `floor(t + 1 - n / 2)`.
 */
export function blockingFootprintTiles(type: string, tx: number, tz: number, size: number): number[] {
  const n = blockingFootprintSize(type);
  if (n <= 1) return tx >= 0 && tx < size && tz >= 0 && tz < size ? [tz * size + tx] : [];
  const o = Math.floor(1 - n / 2);
  const out: number[] = [];
  for (let dz = 0; dz < n; dz++) {
    for (let dx = 0; dx < n; dx++) {
      const cx = tx + o + dx;
      const cz = tz + o + dz;
      if (cx >= 0 && cx < size && cz >= 0 && cz < size) out.push(cz * size + cx);
    }
  }
  return out;
}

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
  /**
   * Kept-clear walk paths (#19, #64, `fields.anchorLanes`) the stage keeps blocking props off. Set by
   * the stages that run after the district props (skirts, highway dressing), so they do not close the
   * route the district stages left open.
   */
  keptPaths?: Uint8Array;
  maxPropCap: number;
  stats?: { placementAttempts: number };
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

/** Most catenary spans a map holds; the renderer sizes its catenary vertex budget from this. */
export const CATENARY_LINK_CAP = 512;
/** Most pipe catenary spans a map holds, within `CATENARY_LINK_CAP`. */
export const CATENARY_PIPE_CAP = 96;

export function pushCatenaryLink(
  map: GameMapLike,
  p0: { x: number; y: number; z: number },
  p1: { x: number; y: number; z: number },
  sag = 1.0,
  kind: 'power' | 'pipe' | 'neon' = 'power'
): void {
  const { catenaryLinks } = ensureVignetteArrays(map);
  if (kind === 'pipe') {
    let pipeCount = 0;
    for (let i = 0; i < catenaryLinks.length; i++) {
      if (catenaryLinks[i].kind === 'pipe') pipeCount++;
    }
    if (pipeCount >= CATENARY_PIPE_CAP) return;
  }
  if (catenaryLinks.length >= CATENARY_LINK_CAP) return;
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

export function isNearBridgeOrSalvage(map: GameMapLike, tx: number, tz: number, pad = 2.6): boolean {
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
    // Passable crossing hardware (#71) may stand on a bridge deck tile; never on another prop.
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
    if (!isPassable && ctx.keptPaths?.[idx]) return false;
    if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.2)) return false;
    return true;
  }

  // 'land'
  if (b !== BIOME.DIRT && b !== BIOME.MARSH) return false;
  if (map.walkGrid[idx] !== 1) return false;
  if (!isPassable && linkCoreMask[idx]) return false;
  if (!isPassable && !options.allowOnLane && map.fields?.lanes?.[idx]) return false;
  if (!isPassable && ctx.keptPaths?.[idx]) return false;
  if (!isPassable && crystalBuildingClearance[idx]) return false;
  if (!isPassable && isNearProtectedTerrain(map, tx, tz, 2)) return false;
  if (!options.allowNearBridge && isNearBridgeOrSalvage(map, tx, tz, 2.5)) return false;
  if (!isPassable && !hasWalkableBreathingRoom(map, occupied, tx, tz, 4)) return false;
  return true;
}

/**
 * Stamp a flat concrete pad of `(2 * halfSpan + 1)^2` tiles centred on `(cx, cz)`: concrete biome,
 * one height, walkable, not buildable. Shared by frontier outpost clusters and scene pads so they
 * stay identical. Callers validate the site first; tiles are added to `occupied` when it is given.
 */
export function stampConcretePad(
  map: GameMapLike,
  cx: number,
  cz: number,
  halfSpan: number,
  flatH: number,
  occupied: Set<number> | null = null
): void {
  const gridSize = map.size || DEFAULT_GRID_SIZE;
  const { biomes, heights, walkGrid, buildGrid } = map;
  for (let dz = -halfSpan; dz <= halfSpan; dz++) {
    for (let dx = -halfSpan; dx <= halfSpan; dx++) {
      const idx = (cz + dz) * gridSize + (cx + dx);
      biomes[idx] = BIOME.CONCRETE;
      heights[idx] = flatH;
      walkGrid[idx] = 1;
      buildGrid[idx] = 0;
      if (occupied) occupied.add(idx);
    }
  }
}

export function getWorldBoundsCheck(wx: number, wz: number, worldSize = 384): boolean {
  return wx >= 2.0 && wx <= worldSize - 2.0 && wz >= 2.0 && wz <= worldSize - 2.0;
}
