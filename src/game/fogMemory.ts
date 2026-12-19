/**
 * Fog-of-War last-seen state memory for map rule objects and world mechanics.
 *
 * When a rule object (tech landmark, garrison, waystation, sacred site, salvage
 * relay, bridge/causeway/viaduct, collapsible choke/tunnel, cryo pump/leak,
 * geothermal vent, street transformer, vault, or cache) is visible (`>= FOG_VISIBLE`), its state and owner are
 * recorded per `(sim, team)`. While explored under fog (`=== FOG_EXPLORED`),
 * renderers, minimap, and inspector read the last-seen state instead of live
 * state captured out of sight; with no record yet they read the object's
 * generation-time state (unowned, intact), never the live one (#61). The memory
 * is saved with the match (`exportFogMemory` / `importFogMemory`).
 */

import { MAP_SIZE, TILE_SIZE, clamp } from '../engine/math.js';
import { BUILDINGS } from './config.js';
import { FOG_EXPLORED, FOG_VISIBLE } from './fogOfWar.js';
import {
  isEnemySleeperHiddenToViewer,
  type VisibilityBuildingLike,
  type VisibilitySimLike,
} from './visibilityHelpers.js';

export interface FogGridLike {
  size?: number;
  grid?: ArrayLike<number> | null;
}

export interface RememberedOwnerState {
  owner: number;
  captureTeam: number;
  captureProgress: number;
}

export interface RememberedGarrisonState extends RememberedOwnerState {
  occupantsCount: number;
  destroyed: boolean;
  hp: number;
}

export interface RememberedBridgeState {
  state: string;
  holoTeam: number;
  hp: number;
  holoTimer: number;
}

export interface RememberedChokeState {
  state: string;
  hp: number;
  debrisHp: number;
  clearTimer: number;
}

export interface RememberedCryoLeakState {
  sealed: boolean;
  sealProgress: number;
}

export interface RememberedGeoVentState {
  /** Suppressed or tapped by a building: the vent no longer vents heat. */
  suppressed: boolean;
}

export interface RememberedTransformerState {
  destroyed: boolean;
  hp: number;
}

export interface RememberedScrapFieldState {
  amount: number;
  depleted: boolean;
}

export interface RememberedCrashedHulkState {
  x: number;
  z: number;
  hp: number;
  scrapped: boolean;
  salvaged: boolean;
}

export interface RememberedVaultState {
  state: string;
  unlocked: boolean;
  cracked: boolean;
  opened: boolean;
  owner: number;
  hackTeam: number;
  hackProgress: number;
}

export interface RememberedCacheState {
  collected: boolean;
  open: boolean;
  owner: number;
}

export interface RememberedBuildingState {
  id: number;
  team: number;
  type: string;
  faction?: string;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  turretYaw: number;
  buildProgress: number;
  yardTier: number;
  wallTier: number;
  wallMask: number;
  gateOpen: number;
  wonderStage: number;
  sleeperState?: string;
}

export interface FogBuildingFootprintLike {
  type?: string;
  tx?: number;
  tz?: number;
  w?: number;
  h?: number;
  x?: number;
  z?: number;
  wx?: number;
  wz?: number;
}

export interface FogBuildingLike extends FogBuildingFootprintLike {
  id?: number;
  team?: number;
  faction?: string;
  y?: number;
  wy?: number;
  yaw?: number;
  turretYaw?: number;
  hp?: number;
  dead?: boolean;
  built?: boolean;
  buildProgress?: number;
  yardTier?: number;
  wallTier?: number;
  wallMask?: number;
  gateOpen?: number;
  wonderStage?: number;
  stage?: number;
  stealthed?: boolean;
  sleeperState?: string;
  state?: string;
}

export interface VisibleEnemyBuildingEntry<T extends FogBuildingLike = FogBuildingLike> {
  building: T | RememberedBuildingState;
  isGhost: boolean;
}

type TeamMemoryBucket = Map<string, unknown>;
const SIM_MEMORY = new WeakMap<object, Map<number, TeamMemoryBucket>>();

function getBucket(sim: unknown, team: number, create = true): TeamMemoryBucket | null {
  if (!sim || typeof sim !== 'object') return null;
  let teamMap = SIM_MEMORY.get(sim);
  if (!teamMap) {
    if (!create) return null;
    teamMap = new Map();
    SIM_MEMORY.set(sim, teamMap);
  }
  const t = Number.isFinite(team) ? team : 0;
  let bucket = teamMap.get(t);
  if (!bucket) {
    if (!create) return null;
    bucket = new Map();
    teamMap.set(t, bucket);
  }
  return bucket;
}

export function clearFogMemory(sim: unknown): void {
  if (!sim || typeof sim !== 'object') return;
  SIM_MEMORY.delete(sim);
}

/** Saved form of the fog memory: per team, its `[key, record]` pairs in insertion order. */
export type FogMemorySnapshot = Array<[number, Array<[string, unknown]>]>;

/** The fog memory of every team in `sim`, as plain data for a save (#61). */
export function exportFogMemory(sim: unknown): FogMemorySnapshot {
  if (!sim || typeof sim !== 'object') return [];
  const teamMap = SIM_MEMORY.get(sim);
  if (!teamMap) return [];
  const out: FogMemorySnapshot = [];
  for (const [team, bucket] of teamMap) {
    out.push([team, [...bucket].map(([key, rec]): [string, unknown] => [key, { ...(rec as object) }])]);
  }
  return out;
}

/** Replace the fog memory of `sim` with a saved `exportFogMemory` snapshot. */
export function importFogMemory(sim: unknown, data: unknown): void {
  if (!sim || typeof sim !== 'object') return;
  SIM_MEMORY.delete(sim);
  if (!Array.isArray(data)) return;
  for (const entry of data) {
    if (!Array.isArray(entry) || !Array.isArray(entry[1])) continue;
    const bucket = getBucket(sim, Number(entry[0]), true);
    if (!bucket) continue;
    for (const pair of entry[1]) {
      if (Array.isArray(pair) && typeof pair[0] === 'string' && pair[1] && typeof pair[1] === 'object') {
        bucket.set(pair[0], { ...(pair[1] as object) });
      }
    }
  }
}

interface ResolvedGrid {
  data: ArrayLike<number>;
  size: number;
}

function resolveGrid(fog: unknown): ResolvedGrid | null {
  if (!fog || typeof fog !== 'object') return null;
  const f = fog as FogGridLike & Partial<ResolvedGrid> & ArrayLike<number>;
  if (f.grid && typeof f.grid.length === 'number' && f.grid.length > 0) {
    const size = typeof f.size === 'number' && f.size > 0 ? f.size : Math.round(Math.sqrt(f.grid.length)) || MAP_SIZE;
    return { data: f.grid, size };
  }
  if (f.data && typeof f.data.length === 'number' && f.data.length > 0) {
    const size = typeof f.size === 'number' && f.size > 0 ? f.size : Math.round(Math.sqrt(f.data.length)) || MAP_SIZE;
    return { data: f.data, size };
  }
  if (typeof f.length === 'number' && f.length > 0) {
    const size = Math.round(Math.sqrt(f.length)) || MAP_SIZE;
    return { data: f, size };
  }
  return null;
}

function getRawEffectiveFog(sim: unknown, team: number, fogOverride?: unknown): unknown {
  if (fogOverride) return fogOverride;
  if (team < 0) return null;
  const s = sim as {
    localTeam?: number;
    fog?: unknown;
    getTeamFog?: (t: number) => unknown;
  } | null;
  if (!s) return null;
  const lt = s.localTeam ?? 0;
  if (team !== lt && typeof s.getTeamFog === 'function') {
    const tf = s.getTeamFog(team);
    if (tf) return tf;
  }
  if (s.fog) return s.fog;
  if (typeof s.getTeamFog === 'function') {
    return s.getTeamFog(team);
  }
  return null;
}

function getEffectiveFog(sim: unknown, team: number, fogOverride?: unknown): ResolvedGrid | null {
  return resolveGrid(getRawEffectiveFog(sim, team, fogOverride));
}

function tileFogAt(grid: ResolvedGrid | null, worldX: number, worldZ: number): number {
  if (!grid) return FOG_VISIBLE;
  const tx = clamp(Math.floor(worldX / TILE_SIZE), 0, grid.size - 1);
  const tz = clamp(Math.floor(worldZ / TILE_SIZE), 0, grid.size - 1);
  return grid.data[tz * grid.size + tx] ?? 0;
}

// Missing endpoints do not grant vision at the map origin.
function pointVisible(grid: ResolvedGrid, x?: number, z?: number): boolean {
  return typeof x === 'number' && typeof z === 'number' && tileFogAt(grid, x, z) >= FOG_VISIBLE;
}

interface FogMethodLike {
  isFootprintVisible?: (tx: number, tz: number, w?: number, h?: number) => boolean;
  isFootprintExplored?: (tx: number, tz: number, w?: number, h?: number) => boolean;
  isVisible?: (tx: number, tz: number) => boolean;
  isExplored?: (tx: number, tz: number) => boolean;
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
}

function resolveFootprintDims(b: FogBuildingFootprintLike): {
  hasTiles: boolean;
  tx: number;
  tz: number;
  w: number;
  h: number;
  wx?: number;
  wz?: number;
} {
  const def = b.type ? BUILDINGS[b.type] : undefined;
  const w = Math.max(1, Math.floor(typeof b.w === 'number' && Number.isFinite(b.w) ? b.w : (def?.w ?? 1)));
  const h = Math.max(1, Math.floor(typeof b.h === 'number' && Number.isFinite(b.h) ? b.h : (def?.h ?? 1)));
  const hasTiles =
    typeof b.tx === 'number' && Number.isFinite(b.tx) && typeof b.tz === 'number' && Number.isFinite(b.tz);
  const wx =
    typeof b.x === 'number' && Number.isFinite(b.x)
      ? b.x
      : typeof b.wx === 'number' && Number.isFinite(b.wx)
        ? b.wx
        : undefined;
  const wz =
    typeof b.z === 'number' && Number.isFinite(b.z)
      ? b.z
      : typeof b.wz === 'number' && Number.isFinite(b.wz)
        ? b.wz
        : undefined;
  return { hasTiles, tx: hasTiles ? Math.floor(b.tx!) : 0, tz: hasTiles ? Math.floor(b.tz!) : 0, w, h, wx, wz };
}

function checkMethodFootprint(
  dims: ReturnType<typeof resolveFootprintDims>,
  fnFootprint?: (tx: number, tz: number, w: number, h: number) => boolean,
  fnTile?: (tx: number, tz: number) => boolean,
  fnWorld?: (wx: number, wz: number) => boolean
): boolean | null {
  if (dims.hasTiles && typeof fnFootprint === 'function') {
    return Boolean(fnFootprint(dims.tx, dims.tz, dims.w, dims.h));
  }
  if (dims.hasTiles && typeof fnTile === 'function') {
    for (let dz = 0; dz < dims.h; dz++) {
      for (let dx = 0; dx < dims.w; dx++) {
        if (fnTile(dims.tx + dx, dims.tz + dz)) return true;
      }
    }
    return false;
  }
  if (typeof fnWorld === 'function') {
    if (dims.hasTiles) {
      for (let dz = 0; dz < dims.h; dz++) {
        for (let dx = 0; dx < dims.w; dx++) {
          if (fnWorld((dims.tx + dx + 0.5) * TILE_SIZE, (dims.tz + dz + 0.5) * TILE_SIZE)) return true;
        }
      }
      return false;
    }
    return typeof dims.wx === 'number' && typeof dims.wz === 'number' && Boolean(fnWorld(dims.wx, dims.wz));
  }
  return null;
}

function isLiveBuildingRecord(b: FogBuildingLike | null | undefined): b is FogBuildingLike {
  return Boolean(b && !b.dead && !(typeof b.hp === 'number' && b.hp <= 0));
}

function checkBuildingFootprintFog(
  fog: unknown,
  b: FogBuildingFootprintLike | null | undefined,
  threshold: number
): boolean {
  if (!b) return false;
  if (!fog) return true;
  const dims = resolveFootprintDims(b);
  const grid = resolveGrid(fog);
  if (grid) {
    if (dims.hasTiles) {
      const minX = Math.max(0, dims.tx);
      const maxX = Math.min(grid.size - 1, dims.tx + dims.w - 1);
      const minZ = Math.max(0, dims.tz);
      const maxZ = Math.min(grid.size - 1, dims.tz + dims.h - 1);
      for (let z = minZ; z <= maxZ; z++) {
        const row = z * grid.size;
        for (let x = minX; x <= maxX; x++) {
          if ((grid.data[row + x] ?? 0) >= threshold) return true;
        }
      }
      return false;
    }
    return typeof dims.wx === 'number' && typeof dims.wz === 'number' && tileFogAt(grid, dims.wx, dims.wz) >= threshold;
  }
  if (typeof fog === 'object') {
    const fm = fog as FogMethodLike;
    if (threshold >= FOG_VISIBLE) {
      const visRes = checkMethodFootprint(
        dims,
        fm.isFootprintVisible?.bind(fm),
        fm.isVisible?.bind(fm),
        fm.isWorldVisible?.bind(fm)
      );
      if (visRes !== null) return visRes;
    }
    const expRes = checkMethodFootprint(
      dims,
      fm.isFootprintExplored?.bind(fm),
      fm.isExplored?.bind(fm),
      fm.isWorldExplored?.bind(fm)
    );
    if (expRes !== null) return expRes;
    return true;
  }
  return true;
}

/** Returns true if any tile in the building footprint has `>= FOG_VISIBLE` (falls back to world point if `tx/tz` missing). */
export function buildingFootprintVisible(fog: unknown, b: FogBuildingFootprintLike | null | undefined): boolean {
  return checkBuildingFootprintFog(fog, b, FOG_VISIBLE);
}

/** Returns true if any tile in the building footprint has `>= FOG_EXPLORED` (falls back to world point if `tx/tz` missing). */
export function buildingFootprintExplored(fog: unknown, b: FogBuildingFootprintLike | null | undefined): boolean {
  return checkBuildingFootprintFog(fog, b, FOG_EXPLORED);
}

function isFriendlyBuildingTeam(sim: unknown, viewerTeam: number, buildingTeam: number | undefined): boolean {
  if (viewerTeam < 0) return true;
  const bTeam = buildingTeam ?? -1;
  if (bTeam === viewerTeam) return true;
  const s = sim as {
    isAllyTeam?: (a: number, b: number) => boolean;
    teams?: Array<{ allianceTeam?: number | null } | null | undefined>;
  } | null;
  if (typeof s?.isAllyTeam === 'function') {
    return Boolean(s.isAllyTeam(viewerTeam, bTeam));
  }
  const a = s?.teams?.[viewerTeam]?.allianceTeam;
  const b = s?.teams?.[bTeam]?.allianceTeam;
  return a != null && b != null && a === b;
}

function isHiddenEnemySleeper(sim: unknown, b: FogBuildingLike, viewerTeam: number): boolean {
  if (b.type !== 'sleeper') return false;
  if (isFriendlyBuildingTeam(sim, viewerTeam, b.team)) return false;
  return isEnemySleeperHiddenToViewer(
    b as unknown as VisibilityBuildingLike,
    sim as VisibilitySimLike | null | undefined,
    viewerTeam,
    false
  );
}

function snapshotRememberedBuilding(sim: unknown, b: FogBuildingLike): RememberedBuildingState {
  const bType = b.type ?? 'power';
  const def = BUILDINGS[bType];
  const w = Math.max(1, Math.floor(typeof b.w === 'number' && Number.isFinite(b.w) ? b.w : (def?.w ?? 2)));
  const h = Math.max(1, Math.floor(typeof b.h === 'number' && Number.isFinite(b.h) ? b.h : (def?.h ?? 2)));
  const tx =
    typeof b.tx === 'number' && Number.isFinite(b.tx)
      ? Math.floor(b.tx)
      : Math.floor((b.x ?? b.wx ?? 0) / TILE_SIZE - w * 0.5);
  const tz =
    typeof b.tz === 'number' && Number.isFinite(b.tz)
      ? Math.floor(b.tz)
      : Math.floor((b.z ?? b.wz ?? 0) / TILE_SIZE - h * 0.5);
  const x =
    typeof b.x === 'number' && Number.isFinite(b.x)
      ? b.x
      : typeof b.wx === 'number' && Number.isFinite(b.wx)
        ? b.wx
        : (tx + w * 0.5) * TILE_SIZE;
  const z =
    typeof b.z === 'number' && Number.isFinite(b.z)
      ? b.z
      : typeof b.wz === 'number' && Number.isFinite(b.wz)
        ? b.wz
        : (tz + h * 0.5) * TILE_SIZE;
  const s = sim as {
    map?: { getHeightAtWorld?: (wx: number, wz: number) => number; getHeightAt?: (wx: number, wz: number) => number };
    strategy?: { wonderStages?: Record<number, number> };
    teams?: Array<{ faction?: string } | null | undefined>;
  } | null;
  const y =
    typeof b.y === 'number' && Number.isFinite(b.y)
      ? b.y
      : typeof b.wy === 'number' && Number.isFinite(b.wy)
        ? b.wy
        : (s?.map?.getHeightAtWorld?.(x, z) ?? s?.map?.getHeightAt?.(x, z) ?? 0);
  const id = typeof b.id === 'number' && Number.isFinite(b.id) ? b.id : 0;
  const bTeam = typeof b.team === 'number' && Number.isFinite(b.team) ? b.team : 0;
  const buildProgress =
    typeof b.buildProgress === 'number' && Number.isFinite(b.buildProgress)
      ? clamp(b.buildProgress, 0, 1)
      : b.built === false
        ? 0.5
        : 1;
  const wonderStage =
    bType === 'wonder'
      ? (s?.strategy?.wonderStages?.[id] ?? b.wonderStage ?? b.stage ?? 1)
      : (b.wonderStage ?? b.stage ?? 1);
  const faction = b.faction || s?.teams?.[bTeam]?.faction;
  return {
    id,
    team: bTeam,
    type: bType,
    ...(faction ? { faction } : {}),
    tx,
    tz,
    w,
    h,
    x,
    y,
    z,
    ...(typeof b.yaw === 'number' && Number.isFinite(b.yaw) ? { yaw: b.yaw } : {}),
    turretYaw: typeof b.turretYaw === 'number' && Number.isFinite(b.turretYaw) ? b.turretYaw : (b.yaw ?? 0),
    buildProgress,
    yardTier: typeof b.yardTier === 'number' && Number.isFinite(b.yardTier) ? b.yardTier : 1,
    wallTier: typeof b.wallTier === 'number' && Number.isFinite(b.wallTier) ? b.wallTier : 1,
    wallMask: typeof b.wallMask === 'number' && Number.isFinite(b.wallMask) ? b.wallMask : 0,
    gateOpen: typeof b.gateOpen === 'number' && Number.isFinite(b.gateOpen) ? clamp(b.gateOpen, 0, 1) : 0,
    wonderStage: typeof wonderStage === 'number' && Number.isFinite(wonderStage) ? wonderStage : 1,
    ...(bType === 'sleeper' && b.sleeperState ? { sleeperState: b.sleeperState } : {}),
  };
}

/**
 * Pure read-only query returning remembered enemy building ghosts for `team`:
 * entries previously scouted in `bucket`, currently on `FOG_EXPLORED` (not `FOG_VISIBLE`),
 * and hostile to `team`. Never mutates `SIM_MEMORY`.
 */
export function getRememberedEnemyBuildings(sim: unknown, team = 0, fogOverride?: unknown): RememberedBuildingState[] {
  if (!sim || typeof sim !== 'object' || team < 0) return [];
  const bucket = getBucket(sim, team, false);
  if (!bucket || bucket.size === 0) return [];
  const rawFog = getRawEffectiveFog(sim, team, fogOverride);
  if (!rawFog) return [];
  const out: RememberedBuildingState[] = [];
  for (const [key, val] of bucket) {
    if (!key.startsWith('bldg:')) continue;
    const rec = val as RememberedBuildingState | undefined;
    if (!rec || typeof rec.id !== 'number') continue;
    if (isFriendlyBuildingTeam(sim, team, rec.team)) continue;
    if (buildingFootprintVisible(rawFog, rec)) continue;
    if (!buildingFootprintExplored(rawFog, rec)) continue;
    out.push(rec);
  }
  return out;
}

/**
 * Pure read-only lookup for a single remembered enemy building ghost by `id`.
 * Returns `null` if the building is currently live-visible, unexplored, friendly, or not remembered.
 * Never mutates `SIM_MEMORY`.
 */
export function getRememberedEnemyBuildingById(
  sim: unknown,
  id: number,
  team = 0,
  fogOverride?: unknown
): RememberedBuildingState | null {
  if (!sim || typeof sim !== 'object' || team < 0 || !Number.isFinite(id)) return null;
  const bucket = getBucket(sim, team, false);
  if (!bucket || bucket.size === 0) return null;
  const rec = bucket.get(`bldg:${id}`) as RememberedBuildingState | undefined;
  if (!rec || typeof rec.id !== 'number') return null;
  if (isFriendlyBuildingTeam(sim, team, rec.team)) return null;
  const rawFog = getRawEffectiveFog(sim, team, fogOverride);
  if (!rawFog) return null;
  if (buildingFootprintVisible(rawFog, rec)) return null;
  if (!buildingFootprintExplored(rawFog, rec)) return null;
  return rec;
}

/**
 * Pure read-only render list of enemy buildings for `team`:
 *  - When `ignoreFog` or `team < 0` or no fog grid: all live enemy buildings (`isGhost: false`).
 *  - Otherwise: live enemy buildings whose footprint is `FOG_VISIBLE` (skipping hidden sleepers),
 *    plus frozen `RememberedBuildingState` ghosts (`isGhost: true`) on `FOG_EXPLORED` tiles.
 * Never mutates `SIM_MEMORY`.
 */
export function getVisibleEnemyBuildingRenderList<T extends FogBuildingLike = FogBuildingLike>(
  sim: unknown,
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): Array<VisibleEnemyBuildingEntry<T>> {
  if (!sim || typeof sim !== 'object') return [];
  const s = sim as { buildings?: T[] };
  const buildings = Array.isArray(s.buildings) ? s.buildings : [];
  const rawFog = ignoreFog || team < 0 ? null : getRawEffectiveFog(sim, team, fogOverride);
  const out: Array<VisibleEnemyBuildingEntry<T>> = [];
  let liveIds: Set<number> | null = null;

  for (let i = 0; i < buildings.length; i++) {
    const b = buildings[i];
    if (!isLiveBuildingRecord(b)) continue;
    if (team >= 0 && isFriendlyBuildingTeam(sim, team, b.team)) continue;
    if (!ignoreFog && team >= 0 && isHiddenEnemySleeper(sim, b, team)) continue;
    if (!rawFog || buildingFootprintVisible(rawFog, b)) {
      out.push({ building: b, isGhost: false });
      if (typeof b.id === 'number') (liveIds ??= new Set()).add(b.id);
    }
  }

  if (rawFog && team >= 0) {
    const ghosts = getRememberedEnemyBuildings(sim, team, rawFog);
    for (let i = 0; i < ghosts.length; i++) {
      const g = ghosts[i];
      if (liveIds?.has(g.id)) continue;
      out.push({ building: g, isGhost: true });
    }
  }

  return out;
}

/**
 * Pure read-only check: true if `b` is friendly/allied, live-visible (and not a hidden sleeper),
 * or remembered as a fog ghost on explored tiles. Never mutates `SIM_MEMORY`.
 */
export function isEnemyBuildingVisibleOrRemembered(
  sim: unknown,
  b: FogBuildingLike | null | undefined,
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): boolean {
  if (!b || b.dead || (typeof b.hp === 'number' && b.hp <= 0)) return false;
  if (ignoreFog || team < 0 || isFriendlyBuildingTeam(sim, team, b.team)) return true;
  if (isHiddenEnemySleeper(sim, b, team)) return false;
  const rawFog = getRawEffectiveFog(sim, team, fogOverride);
  if (!rawFog) return true;
  if (buildingFootprintVisible(rawFog, b)) return true;
  if (typeof b.id !== 'number' || !Number.isFinite(b.id)) return false;
  return getRememberedEnemyBuildingById(sim, b.id, team, rawFog) !== null;
}

interface Segment {
  x?: number;
  z?: number;
  x1?: number;
  z1?: number;
  x2?: number;
  z2?: number;
}

function segmentVisible(grid: ResolvedGrid, obj: Segment, wx?: number, wz?: number): boolean {
  return (
    pointVisible(grid, wx ?? obj.x, wz ?? obj.z) ||
    pointVisible(grid, obj.x1, obj.z1) ||
    pointVisible(grid, obj.x2, obj.z2)
  );
}

function bridgeVisible(grid: ResolvedGrid, br: Segment & { span?: ReadonlyArray<{ x: number; z: number }> }): boolean {
  if (segmentVisible(grid, br)) return true;
  const span = br.span;
  if (Array.isArray(span)) {
    for (let i = 0; i < span.length; i++) {
      const p = span[i];
      if (pointVisible(grid, p?.x, p?.z)) return true;
    }
  }
  return false;
}

function leakVisible(grid: ResolvedGrid, cl: { x?: number; z?: number; pumpX?: number; pumpZ?: number }): boolean {
  return pointVisible(grid, cl.x, cl.z) || pointVisible(grid, cl.pumpX, cl.pumpZ);
}

function entityKey(
  prefix: string,
  obj: { id?: string | number; x?: number; z?: number },
  wx?: number,
  wz?: number
): string {
  if (obj.id !== undefined && obj.id !== null) return `${prefix}:${String(obj.id)}`;
  const rx = Math.round((wx ?? obj.x ?? 0) * 10);
  const rz = Math.round((wz ?? obj.z ?? 0) * 10);
  return `${prefix}:${rx},${rz}`;
}

function readRememberedAt<T, E extends { id?: string | number; x?: number; z?: number }>(
  sim: unknown,
  prefix: string,
  entity: E,
  readLive: (obj: E) => T,
  fallback: () => T,
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): T {
  const key = entityKey(prefix, entity, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? entity.x ?? 0, wz ?? entity.z ?? 0);
  if (vis >= FOG_VISIBLE) {
    const live = readLive(entity);
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as T | undefined;
  return saved ?? fallback();
}

function defaultOwnerState(): RememberedOwnerState {
  return { owner: -1, captureTeam: -1, captureProgress: 0 };
}

function readLandmarkLive(lm: {
  owner?: number;
  team?: number;
  captureTeam?: number;
  capturing?: number;
  captureProgress?: number;
}): RememberedOwnerState {
  return {
    owner: lm.owner ?? lm.team ?? -1,
    captureTeam: lm.captureTeam ?? lm.capturing ?? -1,
    captureProgress: lm.captureProgress ?? 0,
  };
}

export function getRememberedTechLandmark(
  sim: unknown,
  lm: {
    id?: string | number;
    x?: number;
    z?: number;
    owner?: number;
    team?: number;
    captureTeam?: number;
    capturing?: number;
    captureProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedOwnerState {
  return readRememberedAt(
    sim,
    'landmark',
    lm,
    readLandmarkLive,
    defaultOwnerState,
    team,
    ignoreFog,
    fogOverride,
    wx,
    wz
  );
}

function readGarrisonLive(g: {
  owner?: number;
  occupants?: unknown[];
  garrisonCount?: number;
  destroyed?: boolean;
  hp?: number;
  maxHp?: number;
  captureTeam?: number;
  captureProgress?: number;
}): RememberedGarrisonState {
  const occ = Array.isArray(g.occupants) ? g.occupants.length : (g.garrisonCount ?? 0);
  const destroyed = Boolean(g.destroyed || (typeof g.hp === 'number' && g.hp <= 0));
  return {
    owner: g.owner ?? -1,
    occupantsCount: occ,
    destroyed,
    hp: destroyed ? 0 : (g.hp ?? g.maxHp ?? 1200),
    captureTeam: g.captureTeam ?? -1,
    captureProgress: g.captureProgress ?? 0,
  };
}

export function getRememberedGarrison(
  sim: unknown,
  g: {
    id?: string | number;
    x?: number;
    z?: number;
    owner?: number;
    occupants?: unknown[];
    garrisonCount?: number;
    destroyed?: boolean;
    hp?: number;
    maxHp?: number;
    captureTeam?: number;
    captureProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedGarrisonState {
  return readRememberedAt(
    sim,
    'garrison',
    g,
    readGarrisonLive,
    () => ({
      owner: -1,
      occupantsCount: 0,
      destroyed: false,
      hp: g.maxHp ?? g.hp ?? 1200,
      captureTeam: -1,
      captureProgress: 0,
    }),
    team,
    ignoreFog,
    fogOverride,
    wx,
    wz
  );
}

function readWaystationLive(ws: {
  owner?: number;
  captureTeam?: number;
  captureProgress?: number;
}): RememberedOwnerState {
  return {
    owner: ws.owner ?? -1,
    captureTeam: ws.captureTeam ?? -1,
    captureProgress: ws.captureProgress ?? 0,
  };
}

export function getRememberedWaystation(
  sim: unknown,
  ws: {
    id?: string | number;
    x?: number;
    z?: number;
    owner?: number;
    captureTeam?: number;
    captureProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedOwnerState {
  return readRememberedAt(
    sim,
    'waystation',
    ws,
    readWaystationLive,
    defaultOwnerState,
    team,
    ignoreFog,
    fogOverride,
    wx,
    wz
  );
}

export function getRememberedSacredSite(
  sim: unknown,
  s: {
    id?: string | number;
    x?: number;
    z?: number;
    owner?: number;
    team?: number;
    captureTeam?: number;
    captureProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedOwnerState {
  return readRememberedAt(
    sim,
    'sacred',
    s,
    (obj) => ({
      owner: obj.owner ?? obj.team ?? -1,
      captureTeam: obj.captureTeam ?? -1,
      captureProgress: obj.captureProgress ?? 0,
    }),
    defaultOwnerState,
    team,
    ignoreFog,
    fogOverride,
    wx,
    wz
  );
}

export function getRememberedSalvageNode(
  sim: unknown,
  sn: {
    id?: string | number;
    x?: number;
    z?: number;
    owner?: number;
    captureTeam?: number;
    captureProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): RememberedOwnerState {
  return readRememberedAt(sim, 'relay', sn, readWaystationLive, defaultOwnerState, team, ignoreFog, fogOverride);
}

export function getRememberedBridge(
  sim: unknown,
  br: Segment & {
    id?: string | number;
    span?: ReadonlyArray<{ x: number; z: number }>;
    state?: string;
    holoTeam?: number;
    holoTimer?: number;
    hp?: number;
    maxHp?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): RememberedBridgeState {
  const key = entityKey('bridge', br);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  if (!grid || bridgeVisible(grid, br)) {
    const live: RememberedBridgeState = {
      state: br.state ?? 'intact',
      holoTeam: br.holoTeam ?? -1,
      hp: br.hp ?? br.maxHp ?? 0,
      holoTimer: br.holoTimer ?? 0,
    };
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedBridgeState | undefined;
  if (saved) return saved;
  return { state: 'intact', holoTeam: -1, hp: br.maxHp ?? br.hp ?? 0, holoTimer: 0 };
}

/** An interpolated unit may ask for its surface between simulation ticks.
 * Drawing it must not introduce a new observation into a replay or save. */
export function bridgeStateForDrawing(
  sim: unknown,
  bridge: Parameters<typeof getRememberedBridge>[1],
  team: number
): string {
  const fog = getEffectiveFog(sim, team);
  if (!fog || bridgeVisible(fog, bridge)) return bridge.state ?? 'intact';
  const saved = getBucket(sim, team, false)?.get(entityKey('bridge', bridge)) as RememberedBridgeState | undefined;
  return saved?.state ?? 'intact';
}

export function getRememberedChoke(
  sim: unknown,
  ch: Segment & {
    id?: string | number;
    state?: string;
    hp?: number;
    maxHp?: number;
    debrisHp?: number;
    debrisMaxHp?: number;
    clearTimer?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedChokeState {
  const key = entityKey('choke', ch, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  if (!grid || segmentVisible(grid, ch, wx, wz)) {
    const live: RememberedChokeState = {
      state: ch.state ?? 'intact',
      hp: ch.hp ?? ch.maxHp ?? 0,
      debrisHp: ch.debrisHp ?? ch.debrisMaxHp ?? 350,
      clearTimer: ch.clearTimer ?? 0,
    };
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedChokeState | undefined;
  if (saved) return saved;
  return { state: 'intact', hp: ch.maxHp ?? ch.hp ?? 0, debrisHp: ch.debrisMaxHp ?? 350, clearTimer: 0 };
}

export function getRememberedCryoLeak(
  sim: unknown,
  cl: {
    id?: string | number;
    x?: number;
    z?: number;
    pumpX?: number;
    pumpZ?: number;
    sealed?: boolean;
    sealProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): RememberedCryoLeakState {
  const key = entityKey('cryo', cl);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  if (!grid || leakVisible(grid, cl)) {
    const live: RememberedCryoLeakState = {
      sealed: Boolean(cl.sealed),
      sealProgress: cl.sealProgress ?? 0,
    };
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedCryoLeakState | undefined;
  if (saved) return saved;
  return { sealed: false, sealProgress: 0 };
}

export function getRememberedGeoVent(
  sim: unknown,
  gv: { id?: string | number; x?: number; z?: number; suppressed?: boolean; tappedBuildingId?: unknown },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedGeoVentState {
  const key = entityKey('geo', gv, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? gv.x ?? 0, wz ?? gv.z ?? 0);
  const live: RememberedGeoVentState = {
    suppressed: Boolean(gv.suppressed || (gv.tappedBuildingId !== undefined && gv.tappedBuildingId !== null)),
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedGeoVentState | undefined;
  if (saved) return saved;
  return { suppressed: false };
}

export function getRememberedTransformer(
  sim: unknown,
  st: { id?: string | number; x?: number; z?: number; destroyed?: boolean; hp?: number; maxHp?: number },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedTransformerState {
  const key = entityKey('xfmr', st, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? st.x ?? 0, wz ?? st.z ?? 0);
  const destroyed = Boolean(st.destroyed || (typeof st.hp === 'number' && st.hp <= 0));
  const live: RememberedTransformerState = {
    destroyed,
    hp: destroyed ? 0 : (st.hp ?? st.maxHp ?? 220),
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedTransformerState | undefined;
  if (saved) return saved;
  return { destroyed: false, hp: st.maxHp ?? st.hp ?? 220 };
}

export function getRememberedVault(
  sim: unknown,
  v: {
    id?: string | number;
    x?: number;
    z?: number;
    state?: string;
    unlocked?: boolean;
    cracked?: boolean;
    opened?: boolean;
    owner?: number;
    hackTeam?: number;
    hackProgress?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedVaultState {
  const key = entityKey('vault', v, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? v.x ?? 0, wz ?? v.z ?? 0);
  const live: RememberedVaultState = {
    state: v.state ?? (v.opened ? 'opened' : v.cracked ? 'cracked' : 'locked'),
    unlocked: Boolean(v.unlocked),
    cracked: Boolean(v.cracked),
    opened: Boolean(v.opened),
    owner: v.owner ?? -1,
    hackTeam: v.hackTeam ?? -1,
    hackProgress: v.hackProgress ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedVaultState | undefined;
  if (saved) return saved;
  return {
    state: 'locked',
    unlocked: false,
    cracked: false,
    opened: false,
    owner: -1,
    hackTeam: -1,
    hackProgress: 0,
  };
}

export function getRememberedCache(
  sim: unknown,
  c: {
    id?: string | number;
    x?: number;
    z?: number;
    collected?: boolean;
    open?: boolean;
    owner?: number;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown,
  wx?: number,
  wz?: number
): RememberedCacheState {
  const key = entityKey('cache', c, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? c.x ?? 0, wz ?? c.z ?? 0);
  const live: RememberedCacheState = {
    collected: Boolean(c.collected),
    open: Boolean(c.open),
    owner: c.owner ?? -1,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedCacheState | undefined;
  if (saved) return saved;
  return { collected: false, open: false, owner: -1 };
}

export function getRememberedScrapField(
  sim: unknown,
  sf: {
    id?: string | number;
    x?: number;
    z?: number;
    amount?: number;
    maxAmount?: number;
    depleted?: boolean;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): RememberedScrapFieldState {
  const key = entityKey('scrap', sf);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, sf.x ?? 0, sf.z ?? 0);
  const amt = sf.amount ?? sf.maxAmount ?? 0;
  const depleted = Boolean(sf.depleted || amt <= 0);
  const live: RememberedScrapFieldState = {
    amount: depleted ? 0 : amt,
    depleted,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedScrapFieldState | undefined;
  if (saved) return saved;
  const initialAmt = sf.maxAmount ?? amt;
  return { amount: initialAmt, depleted: initialAmt <= 0 };
}

export function getRememberedCrashedHulk(
  sim: unknown,
  hulk: {
    id?: string | number;
    x?: number;
    z?: number;
    wx?: number;
    wz?: number;
    hp?: number;
    scrapped?: boolean;
    salvaged?: boolean;
  },
  team = 0,
  ignoreFog = false,
  fogOverride?: unknown
): RememberedCrashedHulkState {
  const key = entityKey('crashed_hulk', hulk);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const liveX = hulk.x ?? hulk.wx ?? 0;
  const liveZ = hulk.z ?? hulk.wz ?? 0;
  const liveHp = hulk.hp ?? 500;
  const live: RememberedCrashedHulkState = {
    x: liveX,
    z: liveZ,
    hp: liveHp,
    scrapped: Boolean(hulk.scrapped),
    salvaged: Boolean(hulk.salvaged),
  };
  if (ignoreFog || !grid) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedCrashedHulkState | undefined;
  const liveVis = tileFogAt(grid, liveX, liveZ) >= FOG_VISIBLE;
  const savedVis = saved ? tileFogAt(grid, saved.x, saved.z) >= FOG_VISIBLE : false;
  if (liveVis || savedVis) {
    bucket?.set(key, live);
    return live;
  }
  if (saved) return saved;
  return { x: liveX, z: liveZ, hp: liveHp, scrapped: false, salvaged: false };
}

/**
 * Snapshots all currently visible rule objects & world mechanics for `team`
 * so subsequent out-of-sight state changes remain masked under Fog of War.
 */
export function syncFogMemory(sim: unknown, team = 0, fogOverride?: unknown): void {
  if (!sim || typeof sim !== 'object') return;
  const s = sim as {
    buildings?: FogBuildingLike[];
    worldMechanics?: {
      techLandmarks?: Array<Parameters<typeof getRememberedTechLandmark>[1]>;
      garrisons?: Array<Parameters<typeof getRememberedGarrison>[1]>;
      maglev?: { waystations?: Array<Parameters<typeof getRememberedWaystation>[1]> };
      sacredSites?: Array<Parameters<typeof getRememberedSacredSite>[1]>;
      bridges?: Array<Parameters<typeof getRememberedBridge>[1]>;
      collapsibleChokes?: Array<Parameters<typeof getRememberedChoke>[1]>;
    };
    salvageNodes?: Array<Parameters<typeof getRememberedSalvageNode>[1]>;
    scrapFields?: Array<Parameters<typeof getRememberedScrapField>[1]>;
    disasters?: {
      crashedHulks?: Array<Parameters<typeof getRememberedCrashedHulk>[1]>;
    };
    hazards?: {
      cryoLeaks?: Array<Parameters<typeof getRememberedCryoLeak>[1]>;
      geoVents?: Array<Parameters<typeof getRememberedGeoVent>[1]>;
      streetTransformers?: Array<Parameters<typeof getRememberedTransformer>[1]>;
    };
    caches?: {
      vaults?: Array<Parameters<typeof getRememberedVault>[1]>;
      caches?: Array<Parameters<typeof getRememberedCache>[1]>;
    };
  };
  const grid = getEffectiveFog(sim, team, fogOverride);
  if (!grid) return;

  // Only call a reader after its complete visibility test passes. The
  // reader can then record live state without resolving the grid again.
  const alreadyVisible = true;
  const wm = s.worldMechanics;
  if (wm) {
    const lms = wm.techLandmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm && tileFogAt(grid, lm.x ?? 0, lm.z ?? 0) >= FOG_VISIBLE) {
        getRememberedTechLandmark(sim, lm, team, alreadyVisible);
      }
    }
    const gs = wm.garrisons || [];
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i];
      if (g && tileFogAt(grid, g.x ?? 0, g.z ?? 0) >= FOG_VISIBLE) {
        getRememberedGarrison(sim, g, team, alreadyVisible);
      }
    }
    const wss = wm.maglev?.waystations || [];
    for (let i = 0; i < wss.length; i++) {
      const ws = wss[i];
      if (ws && tileFogAt(grid, ws.x ?? 0, ws.z ?? 0) >= FOG_VISIBLE) {
        getRememberedWaystation(sim, ws, team, alreadyVisible);
      }
    }
    const srs = wm.sacredSites || [];
    for (let i = 0; i < srs.length; i++) {
      const sr = srs[i];
      if (sr && tileFogAt(grid, sr.x ?? 0, sr.z ?? 0) >= FOG_VISIBLE) {
        getRememberedSacredSite(sim, sr, team, alreadyVisible);
      }
    }
    const brs = wm.bridges || [];
    for (let i = 0; i < brs.length; i++) {
      const br = brs[i];
      if (br && bridgeVisible(grid, br)) {
        getRememberedBridge(sim, br, team, alreadyVisible);
      }
    }
    const chs = wm.collapsibleChokes || [];
    for (let i = 0; i < chs.length; i++) {
      const ch = chs[i];
      if (ch && segmentVisible(grid, ch)) {
        getRememberedChoke(sim, ch, team, alreadyVisible);
      }
    }
  }

  const relays = s.salvageNodes || [];
  for (let i = 0; i < relays.length; i++) {
    const sn = relays[i];
    if (sn && tileFogAt(grid, sn.x ?? 0, sn.z ?? 0) >= FOG_VISIBLE) {
      getRememberedSalvageNode(sim, sn, team, alreadyVisible);
    }
  }

  const leaks = s.hazards?.cryoLeaks || [];
  for (let i = 0; i < leaks.length; i++) {
    const cl = leaks[i];
    if (cl && leakVisible(grid, cl)) {
      getRememberedCryoLeak(sim, cl, team, alreadyVisible);
    }
  }

  const vents = s.hazards?.geoVents || [];
  for (let i = 0; i < vents.length; i++) {
    const gv = vents[i];
    if (gv && tileFogAt(grid, gv.x ?? 0, gv.z ?? 0) >= FOG_VISIBLE) getRememberedGeoVent(sim, gv, team, alreadyVisible);
  }

  const transformers = s.hazards?.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const st = transformers[i];
    if (st && tileFogAt(grid, st.x ?? 0, st.z ?? 0) >= FOG_VISIBLE) {
      getRememberedTransformer(sim, st, team, alreadyVisible);
    }
  }

  const vaults = s.caches?.vaults || [];
  for (let i = 0; i < vaults.length; i++) {
    const v = vaults[i];
    if (v && tileFogAt(grid, v.x ?? 0, v.z ?? 0) >= FOG_VISIBLE) {
      getRememberedVault(sim, v, team, alreadyVisible);
    }
  }

  const caches = s.caches?.caches || [];
  for (let i = 0; i < caches.length; i++) {
    const c = caches[i];
    if (c && tileFogAt(grid, c.x ?? 0, c.z ?? 0) >= FOG_VISIBLE) {
      getRememberedCache(sim, c, team, alreadyVisible);
    }
  }

  const scraps = s.scrapFields || [];
  for (let i = 0; i < scraps.length; i++) {
    const sf = scraps[i];
    if (sf && tileFogAt(grid, sf.x ?? 0, sf.z ?? 0) >= FOG_VISIBLE) {
      getRememberedScrapField(sim, sf, team, alreadyVisible);
    }
  }

  const hulks = s.disasters?.crashedHulks || [];
  for (let i = 0; i < hulks.length; i++) {
    const h = hulks[i];
    if (!h) continue;
    const hx = h.x ?? h.wx ?? 0;
    const hz = h.z ?? h.wz ?? 0;
    if (tileFogAt(grid, hx, hz) >= FOG_VISIBLE) {
      getRememberedCrashedHulk(sim, h, team, alreadyVisible);
    }
  }

  const buildings = s.buildings;
  if (Array.isArray(buildings)) {
    let liveVisibleEnemyIds: Set<number> | null = null;
    let friendlyLiveIds: Set<number> | null = null;
    let bldgBucket: TeamMemoryBucket | null = null;

    for (let i = 0; i < buildings.length; i++) {
      const b = buildings[i];
      if (!isLiveBuildingRecord(b)) continue;
      if (typeof b.id !== 'number' || !Number.isFinite(b.id)) continue;
      if (isFriendlyBuildingTeam(sim, team, b.team)) {
        (friendlyLiveIds ??= new Set()).add(b.id);
        continue;
      }
      if (isHiddenEnemySleeper(sim, b, team)) continue;
      if (!buildingFootprintVisible(grid, b)) continue;
      (liveVisibleEnemyIds ??= new Set()).add(b.id);
      bldgBucket ??= getBucket(sim, team, true);
      bldgBucket?.set(`bldg:${b.id}`, snapshotRememberedBuilding(sim, b));
    }

    const existingBucket = bldgBucket ?? getBucket(sim, team, false);
    if (existingBucket && existingBucket.size > 0) {
      for (const [key, val] of existingBucket) {
        if (!key.startsWith('bldg:')) continue;
        const rec = val as RememberedBuildingState | undefined;
        if (!rec || typeof rec.id !== 'number') {
          existingBucket.delete(key);
          continue;
        }
        if (liveVisibleEnemyIds?.has(rec.id)) continue;
        if (
          friendlyLiveIds?.has(rec.id) ||
          isFriendlyBuildingTeam(sim, team, rec.team) ||
          buildingFootprintVisible(grid, rec)
        ) {
          existingBucket.delete(key);
        }
      }
    }
  }
}
