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
import { FOG_VISIBLE } from './fogOfWar.js';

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

function getEffectiveFog(sim: unknown, team: number, fogOverride?: unknown): ResolvedGrid | null {
  if (fogOverride) return resolveGrid(fogOverride);
  const s = sim as {
    localTeam?: number;
    fog?: unknown;
    getTeamFog?: (t: number) => unknown;
  } | null;
  if (!s) return null;
  const lt = s.localTeam ?? 0;
  if (team !== lt && typeof s.getTeamFog === 'function') {
    const tf = s.getTeamFog(team);
    if (tf) return resolveGrid(tf);
  }
  if (s.fog) return resolveGrid(s.fog);
  if (typeof s.getTeamFog === 'function') {
    return resolveGrid(s.getTeamFog(team));
  }
  return null;
}

function tileFogAt(grid: ResolvedGrid | null, worldX: number, worldZ: number): number {
  if (!grid) return FOG_VISIBLE;
  const tx = clamp(Math.floor(worldX / TILE_SIZE), 0, grid.size - 1);
  const tz = clamp(Math.floor(worldZ / TILE_SIZE), 0, grid.size - 1);
  return grid.data[tz * grid.size + tx] ?? 0;
}

function maxFogAcrossPoints(grid: ResolvedGrid | null, points: ReadonlyArray<{ x?: number; z?: number }>): number {
  if (!grid) return FOG_VISIBLE;
  let best = 0;
  for (let i = 0; i < points.length; i++) {
    const pt = points[i];
    if (typeof pt?.x !== 'number' || typeof pt?.z !== 'number') continue;
    const v = tileFogAt(grid, pt.x, pt.z);
    if (v > best) best = v;
    if (best >= FOG_VISIBLE) return best;
  }
  return best;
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
  const key = entityKey('landmark', lm, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? lm.x ?? 0, wz ?? lm.z ?? 0);
  const live = readLandmarkLive(lm);
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedOwnerState | undefined;
  if (saved) return saved;
  return { owner: -1, captureTeam: -1, captureProgress: 0 };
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
  const key = entityKey('garrison', g, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? g.x ?? 0, wz ?? g.z ?? 0);
  const live = readGarrisonLive(g);
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedGarrisonState | undefined;
  if (saved) return saved;
  return {
    owner: -1,
    occupantsCount: 0,
    destroyed: false,
    hp: g.maxHp ?? g.hp ?? 1200,
    captureTeam: -1,
    captureProgress: 0,
  };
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
  const key = entityKey('waystation', ws, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? ws.x ?? 0, wz ?? ws.z ?? 0);
  const live = readWaystationLive(ws);
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedOwnerState | undefined;
  if (saved) return saved;
  return { owner: -1, captureTeam: -1, captureProgress: 0 };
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
  const key = entityKey('sacred', s, wx, wz);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, wx ?? s.x ?? 0, wz ?? s.z ?? 0);
  const live: RememberedOwnerState = {
    owner: s.owner ?? s.team ?? -1,
    captureTeam: s.captureTeam ?? -1,
    captureProgress: s.captureProgress ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedOwnerState | undefined;
  if (saved) return saved;
  return { owner: -1, captureTeam: -1, captureProgress: 0 };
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
  const key = entityKey('relay', sn);
  const bucket = getBucket(sim, team, true);
  const grid = ignoreFog ? null : getEffectiveFog(sim, team, fogOverride);
  const vis = ignoreFog || !grid ? FOG_VISIBLE : tileFogAt(grid, sn.x ?? 0, sn.z ?? 0);
  const live: RememberedOwnerState = {
    owner: sn.owner ?? -1,
    captureTeam: sn.captureTeam ?? -1,
    captureProgress: sn.captureProgress ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedOwnerState | undefined;
  if (saved) return saved;
  return { owner: -1, captureTeam: -1, captureProgress: 0 };
}

function bridgeVisibility(
  grid: ResolvedGrid | null,
  br: {
    x?: number;
    z?: number;
    x1?: number;
    z1?: number;
    x2?: number;
    z2?: number;
    span?: ReadonlyArray<{ x: number; z: number }>;
  }
): number {
  if (!grid) return FOG_VISIBLE;
  const pts: Array<{ x?: number; z?: number }> = [
    { x: br.x, z: br.z },
    { x: br.x1, z: br.z1 },
    { x: br.x2, z: br.z2 },
  ];
  if (Array.isArray(br.span)) {
    for (let i = 0; i < br.span.length; i++) pts.push(br.span[i]);
  }
  return maxFogAcrossPoints(grid, pts);
}

export function getRememberedBridge(
  sim: unknown,
  br: {
    id?: string | number;
    x?: number;
    z?: number;
    x1?: number;
    z1?: number;
    x2?: number;
    z2?: number;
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
  const vis = ignoreFog || !grid ? FOG_VISIBLE : bridgeVisibility(grid, br);
  const live: RememberedBridgeState = {
    state: br.state ?? 'intact',
    holoTeam: br.holoTeam ?? -1,
    hp: br.hp ?? br.maxHp ?? 0,
    holoTimer: br.holoTimer ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
    bucket?.set(key, live);
    return live;
  }
  const saved = bucket?.get(key) as RememberedBridgeState | undefined;
  if (saved) return saved;
  return { state: 'intact', holoTeam: -1, hp: br.maxHp ?? br.hp ?? 0, holoTimer: 0 };
}

export function getRememberedChoke(
  sim: unknown,
  ch: {
    id?: string | number;
    x?: number;
    z?: number;
    x1?: number;
    z1?: number;
    x2?: number;
    z2?: number;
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
  const vis =
    ignoreFog || !grid
      ? FOG_VISIBLE
      : maxFogAcrossPoints(grid, [
          { x: wx ?? ch.x, z: wz ?? ch.z },
          { x: ch.x1, z: ch.z1 },
          { x: ch.x2, z: ch.z2 },
        ]);
  const live: RememberedChokeState = {
    state: ch.state ?? 'intact',
    hp: ch.hp ?? ch.maxHp ?? 0,
    debrisHp: ch.debrisHp ?? ch.debrisMaxHp ?? 350,
    clearTimer: ch.clearTimer ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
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
  const vis =
    ignoreFog || !grid
      ? FOG_VISIBLE
      : maxFogAcrossPoints(grid, [
          { x: cl.x, z: cl.z },
          { x: cl.pumpX, z: cl.pumpZ },
        ]);
  const live: RememberedCryoLeakState = {
    sealed: Boolean(cl.sealed),
    sealProgress: cl.sealProgress ?? 0,
  };
  if (vis >= FOG_VISIBLE) {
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

  const wm = s.worldMechanics;
  if (wm) {
    const lms = wm.techLandmarks || [];
    for (let i = 0; i < lms.length; i++) {
      const lm = lms[i];
      if (lm && tileFogAt(grid, lm.x ?? 0, lm.z ?? 0) >= FOG_VISIBLE) {
        getRememberedTechLandmark(sim, lm, team, false, grid);
      }
    }
    const gs = wm.garrisons || [];
    for (let i = 0; i < gs.length; i++) {
      const g = gs[i];
      if (g && tileFogAt(grid, g.x ?? 0, g.z ?? 0) >= FOG_VISIBLE) {
        getRememberedGarrison(sim, g, team, false, grid);
      }
    }
    const wss = wm.maglev?.waystations || [];
    for (let i = 0; i < wss.length; i++) {
      const ws = wss[i];
      if (ws && tileFogAt(grid, ws.x ?? 0, ws.z ?? 0) >= FOG_VISIBLE) {
        getRememberedWaystation(sim, ws, team, false, grid);
      }
    }
    const srs = wm.sacredSites || [];
    for (let i = 0; i < srs.length; i++) {
      const sr = srs[i];
      if (sr && tileFogAt(grid, sr.x ?? 0, sr.z ?? 0) >= FOG_VISIBLE) {
        getRememberedSacredSite(sim, sr, team, false, grid);
      }
    }
    const brs = wm.bridges || [];
    for (let i = 0; i < brs.length; i++) {
      const br = brs[i];
      if (br && bridgeVisibility(grid, br) >= FOG_VISIBLE) {
        getRememberedBridge(sim, br, team, false, grid);
      }
    }
    const chs = wm.collapsibleChokes || [];
    for (let i = 0; i < chs.length; i++) {
      const ch = chs[i];
      if (
        ch &&
        maxFogAcrossPoints(grid, [
          { x: ch.x, z: ch.z },
          { x: ch.x1, z: ch.z1 },
          { x: ch.x2, z: ch.z2 },
        ]) >= FOG_VISIBLE
      ) {
        getRememberedChoke(sim, ch, team, false, grid);
      }
    }
  }

  const relays = s.salvageNodes || [];
  for (let i = 0; i < relays.length; i++) {
    const sn = relays[i];
    if (sn && tileFogAt(grid, sn.x ?? 0, sn.z ?? 0) >= FOG_VISIBLE) {
      getRememberedSalvageNode(sim, sn, team, false, grid);
    }
  }

  const leaks = s.hazards?.cryoLeaks || [];
  for (let i = 0; i < leaks.length; i++) {
    const cl = leaks[i];
    if (
      cl &&
      maxFogAcrossPoints(grid, [
        { x: cl.x, z: cl.z },
        { x: cl.pumpX, z: cl.pumpZ },
      ]) >= FOG_VISIBLE
    ) {
      getRememberedCryoLeak(sim, cl, team, false, grid);
    }
  }

  const vents = s.hazards?.geoVents || [];
  for (let i = 0; i < vents.length; i++) {
    const gv = vents[i];
    if (gv && tileFogAt(grid, gv.x ?? 0, gv.z ?? 0) >= FOG_VISIBLE) getRememberedGeoVent(sim, gv, team, false, grid);
  }

  const transformers = s.hazards?.streetTransformers || [];
  for (let i = 0; i < transformers.length; i++) {
    const st = transformers[i];
    if (st && tileFogAt(grid, st.x ?? 0, st.z ?? 0) >= FOG_VISIBLE) {
      getRememberedTransformer(sim, st, team, false, grid);
    }
  }

  const vaults = s.caches?.vaults || [];
  for (let i = 0; i < vaults.length; i++) {
    const v = vaults[i];
    if (v && tileFogAt(grid, v.x ?? 0, v.z ?? 0) >= FOG_VISIBLE) {
      getRememberedVault(sim, v, team, false, grid);
    }
  }

  const caches = s.caches?.caches || [];
  for (let i = 0; i < caches.length; i++) {
    const c = caches[i];
    if (c && tileFogAt(grid, c.x ?? 0, c.z ?? 0) >= FOG_VISIBLE) {
      getRememberedCache(sim, c, team, false, grid);
    }
  }

  const scraps = s.scrapFields || [];
  for (let i = 0; i < scraps.length; i++) {
    const sf = scraps[i];
    if (sf && tileFogAt(grid, sf.x ?? 0, sf.z ?? 0) >= FOG_VISIBLE) {
      getRememberedScrapField(sim, sf, team, false, grid);
    }
  }

  const hulks = s.disasters?.crashedHulks || [];
  for (let i = 0; i < hulks.length; i++) {
    const h = hulks[i];
    if (!h) continue;
    const hx = h.x ?? h.wx ?? 0;
    const hz = h.z ?? h.wz ?? 0;
    if (tileFogAt(grid, hx, hz) >= FOG_VISIBLE) {
      getRememberedCrashedHulk(sim, h, team, false, grid);
    }
  }
}
