/**
 * WebMCP (`document.modelContext`) Bridge (`src/net/webmcp.js`).
 *
 * Exposes MALFUTURE's Fog-of-War-safe tactical intel (7 read-only tools) and
 * validated command pipeline (6 co-pilot action tools) via W3C WebMCP
 * `document.modelContext.registerTool` (with `provideContext` fallback and
 * per-tool `AbortController` lifecycle cleanup).
 *
 * Zero runtime dependencies; completely safe no-op when `document.modelContext`
 * is unavailable.
 */

import type { BuildingState, SimulationLike, UnitState } from '../game/types.js';
import { TILE_SIZE, MAP_SIZE } from '../engine/math.js';
import {
  BUILDINGS,
  BUILDING_ORDER,
  UNITS,
  UNIT_ORDER,
  RESEARCH,
  RESEARCH_ORDER,
  POWERS,
  MAPS,
} from '../game/config.js';
import { CRYSTAL_NONE, CRYSTAL_VIRIDIAN, CRYSTAL_VOLTAIC, CRYSTAL_STARFIRE } from '../game/crystalSim.js';
import { SUPPORTED_COMMANDS } from './netSync.js';

export const WEBMCP_READONLY_TOOL_NAMES = Object.freeze([
  'get_match_status',
  'get_economy_status',
  'get_visible_units',
  'get_visible_buildings',
  'get_visible_enemies',
  'get_map_objectives',
  'get_tech_and_build_options',
] as const);

export const WEBMCP_ACTION_TOOL_NAMES = Object.freeze([
  'train_unit',
  'place_building',
  'issue_unit_order',
  'research_tech',
  'sell_building',
  'trigger_superweapon',
] as const);

export const WEBMCP_TOOL_NAMES = Object.freeze([...WEBMCP_READONLY_TOOL_NAMES, ...WEBMCP_ACTION_TOOL_NAMES]);

export interface FogViewLike {
  isVisible?: (tx: number, tz: number) => boolean;
  isWorldVisible?: (wx: number, wz: number) => boolean;
  isExplored?: (tx: number, tz: number) => boolean;
  isWorldExplored?: (wx: number, wz: number) => boolean;
}

export interface WebMcpSimLike extends Omit<
  SimulationLike,
  'fog' | 'getTeamFog' | 'map' | 'disasters' | 'worldMechanics'
> {
  fog?: FogViewLike | null;
  teamFogs?: Array<FogViewLike | null>;
  getTeamFog?: (team: number) => FogViewLike | null;
  isEnemyTeam?: (teamA: number, teamB: number) => boolean;
  map?: {
    id?: string;
    name?: string;
    width?: number;
    size?: number;
    craterDepth?: Float32Array;
    worldToTile?: (wx: number, wz: number) => { tx: number; tz: number };
    getHeightAtWorld?: (wx: number, wz: number) => number;
    geoVents?: Array<Record<string, unknown>>;
  };
  crystalSim?: {
    amount?: ArrayLike<number>;
    variant?: ArrayLike<number>;
  } | null;
  alerts?: Array<{
    team?: number | null;
    type?: string;
    text?: string;
    label?: string;
    x: number;
    z: number;
  }>;
  mutators?: Record<string, unknown>;
  victoryReason?: string | null;
  disasters?: {
    activeDisaster?: { type?: string } | null;
    getSortieRangeMult?: (entity: UnitState | BuildingState) => number;
    getUnitSpeedMult?: (unit: UnitState) => number;
    crashedHulks?: Array<Record<string, unknown>>;
    [key: string]: unknown;
  } | null;
  worldMechanics?: {
    sacredSites?: Array<Record<string, unknown>>;
    techLandmarks?: Array<{ id: number; type?: string; x: number; z: number; owner?: number }>;
    garrisons?: Array<{
      id: number;
      type?: string;
      x: number;
      z: number;
      owner?: number;
      destroyed?: boolean;
      occupants?: unknown[];
    }>;
    bridges?: Array<{ id: number; state?: string; x: number; z: number }>;
    sacredResonators?: Array<{ id: number; x: number; z: number; owner?: number }>;
    resonators?: Array<{ id: number; x: number; z: number; owner?: number }>;
    [key: string]: unknown;
  } | null;
  getPopUsage?: (team: number) => { used: number; queued: number; cap: number };
  getEffectiveCost?: (team: number, base: number) => number;
  hasPrereqs?: (team: number, reqs: string[]) => boolean;
  canQueueProduction?: (team: number, category: string, id: string) => boolean;
  canQueueResearch?: (team: number, id: string) => boolean;
}

export interface VisibleUnitSummary {
  id: number;
  type: string;
  team: number;
  isOwn: boolean;
  category: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  state: string;
  stance: string;
  isIdle: boolean;
  cargo: number;
  cargoCapacity: number;
  hasRelicId: number | null;
}

export interface VisibleEnemyUnitSummary {
  id: number;
  type: string;
  team: number;
  category: string;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  state: string;
}

export interface VisibleBuildingSummary {
  id: number;
  type: string;
  team: number;
  isOwn: boolean;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  constructing: boolean;
  buildProgress: number;
  poweredOff: boolean;
  yardTier: number;
  rallyPoint: { x: number; z: number } | null;
}

export interface VisibleEnemyBuildingSummary {
  id: number;
  type: string;
  team: number;
  tx: number;
  tz: number;
  w: number;
  h: number;
  x: number;
  z: number;
  hp: number;
  maxHp: number;
  constructing: boolean;
}

export interface VisibleSnapshot {
  localTeam: number;
  time: number;
  tick: number;
  mapId: string;
  gameOver: boolean;
  winner: number | null;
  victoryReason: string | null;
  ownUnits: VisibleUnitSummary[];
  ownBuildings: VisibleBuildingSummary[];
  visibleEnemies: {
    units: VisibleEnemyUnitSummary[];
    buildings: VisibleEnemyBuildingSummary[];
  };
  visibleCrystals: Array<{ tx: number; tz: number; x: number; z: number; amount: number; variant: string }>;
  visibleRelics: Array<{
    id: number;
    x: number;
    z: number;
    carrierId: number | null;
    socketBuildingId: number | null;
    ownerTeam: number | null;
  }>;
  visibleCaches: Array<{ id: unknown; kind: unknown; x: number; z: number; isDropPod: boolean }>;
  visibleVaults: Array<{ id: unknown; x: number; z: number; hp: number }>;
  visibleObjectives: {
    salvageNodes: Array<{
      id: number;
      tx: number | undefined;
      tz: number | undefined;
      x: number;
      z: number;
      owner: number;
    }>;
    scrapFields: Array<{ id: number; x: number; z: number; amount: number }>;
    techLandmarks: Array<{ id: number; type: string | undefined; x: number; z: number; owner: number }>;
    bridges: Array<{ id: number; state: string | undefined; x: number; z: number }>;
    garrisons: Array<{ id: number; type: string | undefined; x: number; z: number; owner: number; occupants: number }>;
    sacredResonators: Array<{ id: number; x: number; z: number; owner: number }>;
  };
}

interface JsonSchemaPropertyLike {
  type?: string;
  enum?: string[];
  minimum?: number;
  maximum?: number;
  items?: { type?: string };
  description?: string;
}

interface JsonSchemaLike {
  type?: string;
  properties?: Record<string, JsonSchemaPropertyLike>;
  required?: string[];
  additionalProperties?: boolean;
  [key: string]: unknown;
}

export interface WebMcpToolDefinitionLike {
  name: string;
  description: string;
  inputSchema: JsonSchemaLike;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    consequentialHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  execute: (args: Record<string, unknown>, client?: unknown) => Promise<string> | string;
}

export interface ModelContextBridgeLike {
  registerTool?: (def: WebMcpToolDefinitionLike, opts?: { signal?: AbortSignal }) => unknown;
  unregisterTool?: (name: string) => void;
  provideContext?: (ctx: { tools: WebMcpToolDefinitionLike[] }) => void;
  clearContext?: () => void;
}

export interface WebMcpBridgeOptions {
  modelContext?: ModelContextBridgeLike | null;
  getSim?: () => WebMcpSimLike | null;
  sim?: WebMcpSimLike | null;
  getLocalTeam?: () => number;
  dispatchCommand?: (cmd: string, payload: Record<string, unknown>) => boolean;
  isPaused?: () => boolean;
  paused?: boolean;
  isOnline?: () => boolean;
  onAction?: (info: { cmd: string; payload: Record<string, unknown>; summary: string; remote: boolean }) => void;
  enabled?: boolean;
}

interface RunCommandResult {
  ok: boolean;
  error?: string;
  remote?: boolean;
  cmd?: string;
  payload?: Record<string, unknown>;
}

function getFogForTeam(sim: WebMcpSimLike | null | undefined, localTeam: number): FogViewLike | null {
  if (!sim) return null;
  if (localTeam === (sim.localTeam ?? 0)) {
    return sim.fog || null;
  }
  if (typeof sim.getTeamFog === 'function') {
    return sim.getTeamFog(localTeam) || null;
  }
  return sim.teamFogs?.[localTeam] || sim.fog || null;
}

export function isTileVisible(
  sim: WebMcpSimLike | null | undefined,
  tx: number,
  tz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !Number.isFinite(tx) || !Number.isFinite(tz)) return false;
  if (typeof fog.isVisible === 'function') {
    return Boolean(fog.isVisible(Math.floor(tx), Math.floor(tz)));
  }
  return false;
}

export function isWorldPositionVisible(
  sim: WebMcpSimLike | null | undefined,
  wx: number,
  wz: number,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !Number.isFinite(wx) || !Number.isFinite(wz)) return false;
  if (typeof fog.isWorldVisible === 'function') {
    return Boolean(fog.isWorldVisible(wx, wz));
  }
  if (typeof fog.isVisible === 'function') {
    const tx = Math.floor(wx / TILE_SIZE);
    const tz = Math.floor(wz / TILE_SIZE);
    return Boolean(fog.isVisible(tx, tz));
  }
  return false;
}

export function isBuildingFootprintVisible(
  sim: WebMcpSimLike | null | undefined,
  building: BuildingState | null | undefined,
  localTeam: number = sim?.localTeam ?? 0
): boolean {
  const fog = getFogForTeam(sim, localTeam);
  if (!fog || !building) return false;
  if (Number.isFinite(building.tx) && Number.isFinite(building.tz)) {
    const w = Math.max(1, Math.floor(building.w || 1));
    const h = Math.max(1, Math.floor(building.h || 1));
    for (let dz = 0; dz < h; dz++) {
      for (let dx = 0; dx < w; dx++) {
        if (fog.isVisible?.(building.tx + dx, building.tz + dz)) {
          return true;
        }
      }
    }
    return false;
  }
  return isWorldPositionVisible(sim, building.x, building.z, localTeam);
}

function isAllyOrOwn(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number,
  team: number | null | undefined
): boolean {
  if (team === localTeam) return true;
  if (team == null || team < 0) return false;
  if (typeof sim?.isAllyTeam === 'function') {
    return Boolean(sim.isAllyTeam(localTeam, team));
  }
  const a = sim?.teams?.[localTeam]?.allianceTeam;
  const b = sim?.teams?.[team]?.allianceTeam;
  return a != null && b != null && a === b;
}

function isEnemy(sim: WebMcpSimLike | null | undefined, localTeam: number, team: number | null | undefined): boolean {
  if (team == null || team < 0 || team === localTeam) return false;
  if (typeof sim?.isEnemyTeam === 'function') {
    return Boolean(sim.isEnemyTeam(localTeam, team));
  }
  return !isAllyOrOwn(sim, localTeam, team);
}

function isUnitIdle(u: UnitState | null | undefined): boolean {
  const st = String(u?.state || '').toUpperCase();
  return !st || st === 'IDLE';
}

function crystalVariantName(variant: number): string {
  if (variant === CRYSTAL_VIRIDIAN) return 'viridian';
  if (variant === CRYSTAL_VOLTAIC) return 'voltaic';
  if (variant === CRYSTAL_STARFIRE) return 'starfire';
  return 'unknown';
}

function round1(n: unknown): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/**
 * Pure zero-cheat Fog-of-War snapshot builder for `localTeam`.
 * Never exposes fogged enemy units, buildings, crystals, caches, vaults, or relics.
 */
export function buildVisibleSnapshot(
  sim: WebMcpSimLike | null | undefined,
  localTeam: number = sim?.localTeam ?? 0,
  opts: { maxCrystals?: number } = {}
): VisibleSnapshot | null {
  if (!sim) return null;
  const maxCrystals = Math.max(1, Math.min(500, Number(opts.maxCrystals) || 120));
  const ownUnits: VisibleUnitSummary[] = [];
  const ownBuildings: VisibleBuildingSummary[] = [];
  const visibleEnemyUnits: VisibleEnemyUnitSummary[] = [];
  const visibleEnemyBuildings: VisibleEnemyBuildingSummary[] = [];
  const visibleUnitIds = new Set<number>();

  for (const u of sim.units || []) {
    if (!u || u.hp <= 0) continue;
    if (isAllyOrOwn(sim, localTeam, u.team)) {
      visibleUnitIds.add(u.id);
      ownUnits.push({
        id: u.id,
        type: u.type,
        team: u.team,
        isOwn: u.team === localTeam,
        category: u.category || UNITS[u.type]?.category || 'vehicle',
        x: round1(u.x),
        z: round1(u.z),
        hp: Math.round(u.hp),
        maxHp: Math.round(u.maxHp || u.hp),
        state: u.state || 'IDLE',
        stance: u.stance || 'aggressive',
        isIdle: isUnitIdle(u),
        cargo: u.cargo ? Math.round(u.cargo) : 0,
        cargoCapacity: u.cargoCapacity || u.cargoCap || 0,
        hasRelicId: u.hasRelicId ?? null,
      });
    } else if (isEnemy(sim, localTeam, u.team)) {
      if (u.cloaked || u.stealthed) continue;
      if (!isWorldPositionVisible(sim, u.x, u.z, localTeam)) continue;
      visibleUnitIds.add(u.id);
      visibleEnemyUnits.push({
        id: u.id,
        type: u.type,
        team: u.team,
        category: u.category || UNITS[u.type]?.category || 'vehicle',
        x: round1(u.x),
        z: round1(u.z),
        hp: Math.round(u.hp),
        maxHp: Math.round(u.maxHp || u.hp),
        state: u.state || 'IDLE',
      });
    }
  }

  for (const b of sim.buildings || []) {
    if (!b || b.hp <= 0) continue;
    if (isAllyOrOwn(sim, localTeam, b.team)) {
      ownBuildings.push({
        id: b.id,
        type: b.type,
        team: b.team,
        isOwn: b.team === localTeam,
        tx: b.tx,
        tz: b.tz,
        w: b.w,
        h: b.h,
        x: round1(b.x),
        z: round1(b.z),
        hp: Math.round(b.hp),
        maxHp: Math.round(b.maxHp || b.hp),
        constructing: Boolean(b.constructing || (b.buildProgress ?? 1) < 1),
        buildProgress: round1(b.buildProgress ?? 1),
        poweredOff: Boolean(b.poweredOff),
        yardTier: b.yardTier || 1,
        rallyPoint: b.rallyPoint ? { x: round1(b.rallyPoint.x), z: round1(b.rallyPoint.z) } : null,
      });
    } else if (isEnemy(sim, localTeam, b.team)) {
      if (b.stealthed || (b.type === 'sleeper' && b.state === 'armed')) continue;
      if (!isBuildingFootprintVisible(sim, b, localTeam)) continue;
      visibleEnemyBuildings.push({
        id: b.id,
        type: b.type,
        team: b.team,
        tx: b.tx,
        tz: b.tz,
        w: b.w,
        h: b.h,
        x: round1(b.x),
        z: round1(b.z),
        hp: Math.round(b.hp),
        maxHp: Math.round(b.maxHp || b.hp),
        constructing: Boolean(b.constructing || (b.buildProgress ?? 1) < 1),
      });
    }
  }

  const visibleCrystals: VisibleSnapshot['visibleCrystals'] = [];
  const cs = sim.crystalSim;
  if (cs && cs.amount && cs.variant) {
    const size = sim.map?.size || MAP_SIZE;
    for (let tz = 0; tz < size; tz++) {
      for (let tx = 0; tx < size; tx++) {
        const idx = tz * size + tx;
        const amt = cs.amount[idx];
        const variant = cs.variant[idx];
        if (!amt || amt <= 0 || !variant || variant === CRYSTAL_NONE) continue;
        if (!isTileVisible(sim, tx, tz, localTeam)) continue;
        visibleCrystals.push({
          tx,
          tz,
          x: round1((tx + 0.5) * TILE_SIZE),
          z: round1((tz + 0.5) * TILE_SIZE),
          amount: amt,
          variant: crystalVariantName(variant),
        });
      }
    }
    if (visibleCrystals.length > maxCrystals) {
      visibleCrystals.sort((a, b) => b.amount - a.amount);
      visibleCrystals.length = maxCrystals;
    }
  }

  const visibleRelics: VisibleSnapshot['visibleRelics'] = [];
  for (const r of sim.relics?.relics || []) {
    if (!r) continue;
    const carriedByVisible = r.carrierId != null && visibleUnitIds.has(r.carrierId);
    if (!carriedByVisible && !isWorldPositionVisible(sim, r.x, r.z, localTeam)) continue;
    visibleRelics.push({
      id: r.id,
      x: round1(r.x),
      z: round1(r.z),
      carrierId: r.carrierId ?? null,
      socketBuildingId: r.socketBuildingId ?? null,
      ownerTeam: typeof r.ownerTeam === 'number' ? r.ownerTeam : null,
    });
  }

  const visibleCaches: VisibleSnapshot['visibleCaches'] = [];
  for (const c of sim.caches?.caches || []) {
    if (!c || c.collected || c.isDecoy) continue;
    const cx = Number(c.x);
    const cz = Number(c.z);
    if (!isWorldPositionVisible(sim, cx, cz, localTeam)) continue;
    visibleCaches.push({
      id: c.id,
      kind: c.kind || 'cache',
      x: round1(cx),
      z: round1(cz),
      isDropPod: Boolean(c.isDropPod),
    });
  }

  const visibleVaults: VisibleSnapshot['visibleVaults'] = [];
  for (const v of sim.caches?.vaults || []) {
    if (!v || v.opened) continue;
    const vx = Number(v.x);
    const vz = Number(v.z);
    if (!isWorldPositionVisible(sim, vx, vz, localTeam)) continue;
    visibleVaults.push({
      id: v.id,
      x: round1(vx),
      z: round1(vz),
      hp: Math.round(Number(v.hp ?? 0)),
    });
  }

  const visibleSalvageNodes: VisibleSnapshot['visibleObjectives']['salvageNodes'] = [];
  for (const sn of sim.salvageNodes || []) {
    if (!sn) continue;
    const snTx = (sn as { tx?: number }).tx;
    const snTz = (sn as { tz?: number }).tz;
    const ownOrAlly = isAllyOrOwn(sim, localTeam, sn.owner);
    const vis =
      ownOrAlly ||
      (snTx != null && snTz != null && isTileVisible(sim, snTx, snTz, localTeam)) ||
      isWorldPositionVisible(sim, sn.x, sn.z, localTeam);
    if (!vis) continue;
    visibleSalvageNodes.push({
      id: sn.id,
      tx: snTx,
      tz: snTz,
      x: round1(sn.x),
      z: round1(sn.z),
      owner: sn.owner ?? -1,
    });
  }

  const visibleScrapFields: VisibleSnapshot['visibleObjectives']['scrapFields'] = [];
  for (const sf of sim.scrapFields || []) {
    if (!sf || (sf.amount ?? 0) <= 0) continue;
    if (!isWorldPositionVisible(sim, sf.x, sf.z, localTeam)) continue;
    visibleScrapFields.push({
      id: sf.id,
      x: round1(sf.x),
      z: round1(sf.z),
      amount: Math.round(sf.amount ?? 0),
    });
  }

  const visibleLandmarks: VisibleSnapshot['visibleObjectives']['techLandmarks'] = [];
  for (const lm of sim.worldMechanics?.techLandmarks || []) {
    if (!lm) continue;
    if (!isAllyOrOwn(sim, localTeam, lm.owner) && !isWorldPositionVisible(sim, lm.x, lm.z, localTeam)) continue;
    visibleLandmarks.push({
      id: lm.id,
      type: lm.type,
      x: round1(lm.x),
      z: round1(lm.z),
      owner: lm.owner ?? -1,
    });
  }

  const visibleBridges: VisibleSnapshot['visibleObjectives']['bridges'] = [];
  for (const br of sim.worldMechanics?.bridges || []) {
    if (!br) continue;
    if (!isWorldPositionVisible(sim, br.x, br.z, localTeam)) continue;
    visibleBridges.push({
      id: br.id,
      state: br.state,
      x: round1(br.x),
      z: round1(br.z),
    });
  }

  const visibleGarrisons: VisibleSnapshot['visibleObjectives']['garrisons'] = [];
  for (const g of sim.worldMechanics?.garrisons || []) {
    if (!g || g.destroyed) continue;
    if (!isAllyOrOwn(sim, localTeam, g.owner) && !isWorldPositionVisible(sim, g.x, g.z, localTeam)) continue;
    visibleGarrisons.push({
      id: g.id,
      type: g.type,
      x: round1(g.x),
      z: round1(g.z),
      owner: g.owner ?? -1,
      occupants: Array.isArray(g.occupants) ? g.occupants.length : 0,
    });
  }

  const visibleSacredResonators: VisibleSnapshot['visibleObjectives']['sacredResonators'] = [];
  for (const sr of sim.worldMechanics?.sacredResonators || sim.worldMechanics?.resonators || []) {
    if (!sr) continue;
    if (!isAllyOrOwn(sim, localTeam, sr.owner) && !isWorldPositionVisible(sim, sr.x, sr.z, localTeam)) continue;
    visibleSacredResonators.push({
      id: sr.id,
      x: round1(sr.x),
      z: round1(sr.z),
      owner: sr.owner ?? -1,
    });
  }

  return {
    localTeam,
    time: round1(sim.time),
    tick: sim.tick ?? 0,
    mapId: sim.map?.id || 'unknown',
    gameOver: Boolean(sim.gameOver),
    winner: sim.winner ?? null,
    victoryReason: sim.victoryReason ?? null,
    ownUnits,
    ownBuildings,
    visibleEnemies: {
      units: visibleEnemyUnits,
      buildings: visibleEnemyBuildings,
    },
    visibleCrystals,
    visibleRelics,
    visibleCaches,
    visibleVaults,
    visibleObjectives: {
      salvageNodes: visibleSalvageNodes,
      scrapFields: visibleScrapFields,
      techLandmarks: visibleLandmarks,
      bridges: visibleBridges,
      garrisons: visibleGarrisons,
      sacredResonators: visibleSacredResonators,
    },
  };
}

function validateSchemaInput(
  schema: JsonSchemaLike | undefined,
  rawInput: unknown
): { valid: boolean; error: string | null; data: Record<string, unknown> } {
  const input = rawInput === undefined || rawInput === null ? {} : rawInput;
  if (typeof input !== 'object' || Array.isArray(input)) {
    return { valid: false, error: 'Tool input must be a JSON object', data: {} };
  }
  const inputObj = input as Record<string, unknown>;
  const props = schema?.properties || {};
  const required = Array.isArray(schema?.required) ? schema.required : [];

  for (const reqKey of required) {
    if (inputObj[reqKey] === undefined || inputObj[reqKey] === null) {
      return { valid: false, error: `Missing required parameter: ${reqKey}`, data: inputObj };
    }
  }

  if (schema?.additionalProperties === false) {
    for (const key of Object.keys(inputObj)) {
      if (!(key in props)) {
        return { valid: false, error: `Unexpected parameter: ${key}`, data: inputObj };
      }
    }
  }

  for (const [key, propSchema] of Object.entries(props)) {
    const val = inputObj[key];
    if (val === undefined) continue;
    const expectedType = propSchema.type;

    if (expectedType === 'string') {
      if (typeof val !== 'string') {
        return { valid: false, error: `Parameter "${key}" must be a string`, data: inputObj };
      }
      if (Array.isArray(propSchema.enum) && !propSchema.enum.includes(val)) {
        return {
          valid: false,
          error: `Parameter "${key}" must be one of: ${propSchema.enum.join(', ')}`,
          data: inputObj,
        };
      }
    } else if (expectedType === 'integer') {
      if (typeof val !== 'number' || !Number.isInteger(val)) {
        return { valid: false, error: `Parameter "${key}" must be an integer`, data: inputObj };
      }
      if (propSchema.minimum !== undefined && val < propSchema.minimum) {
        return { valid: false, error: `Parameter "${key}" must be >= ${propSchema.minimum}`, data: inputObj };
      }
      if (propSchema.maximum !== undefined && val > propSchema.maximum) {
        return { valid: false, error: `Parameter "${key}" must be <= ${propSchema.maximum}`, data: inputObj };
      }
    } else if (expectedType === 'number') {
      if (typeof val !== 'number' || !Number.isFinite(val)) {
        return { valid: false, error: `Parameter "${key}" must be a finite number`, data: inputObj };
      }
    } else if (expectedType === 'boolean') {
      if (typeof val !== 'boolean') {
        return { valid: false, error: `Parameter "${key}" must be a boolean`, data: inputObj };
      }
    } else if (expectedType === 'array') {
      if (!Array.isArray(val)) {
        return { valid: false, error: `Parameter "${key}" must be an array`, data: inputObj };
      }
      if (propSchema.items?.type === 'integer') {
        for (const item of val) {
          if (typeof item !== 'number' || !Number.isInteger(item)) {
            return { valid: false, error: `All items in "${key}" must be integers`, data: inputObj };
          }
        }
      }
    }
  }

  return { valid: true, error: null, data: inputObj };
}

function findValidBuildingPlacement(
  sim: WebMcpSimLike | null | undefined,
  team: number,
  type: string
): { tx: number; tz: number } | null {
  if (!sim || typeof sim.canPlaceBuilding !== 'function') return null;
  const anchor =
    (sim.buildings || []).find((b) => b && b.team === team && b.hp > 0 && b.type === 'yard') ||
    (sim.buildings || []).find((b) => b && b.team === team && b.hp > 0);
  if (!anchor) return null;

  const baseTx = Math.floor(anchor.tx ?? anchor.x / TILE_SIZE);
  const baseTz = Math.floor(anchor.tz ?? anchor.z / TILE_SIZE);

  for (let r = 2; r <= 20; r++) {
    for (let dz = -r; dz <= r; dz++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.abs(dx) !== r && Math.abs(dz) !== r) continue;
        const tx = baseTx + dx;
        const tz = baseTz + dz;
        if (sim.canPlaceBuilding(team, type, tx, tz)) {
          return { tx, tz };
        }
      }
    }
  }
  return null;
}

export class WebMcpBridge {
  private _modelContext: ModelContextBridgeLike | null;
  private _getSim: () => WebMcpSimLike | null;
  private _getLocalTeam: () => number;
  private _dispatchCommand: ((cmd: string, payload: Record<string, unknown>) => boolean) | null;
  private _isPaused: () => boolean;
  private _isOnline: () => boolean;
  private _onAction: (info: {
    cmd: string;
    payload: Record<string, unknown>;
    summary: string;
    remote: boolean;
  }) => void;
  private _enabled: boolean;
  private _toolControllers: AbortController[];
  private _toolDisposables: Array<() => void>;
  private _usedProvideContext: boolean;
  private _registered: boolean;
  private _active: boolean;
  private _registeredNames: string[];

  constructor(opts: WebMcpBridgeOptions = {}) {
    this._modelContext = opts.modelContext ?? null;
    this._getSim = typeof opts.getSim === 'function' ? opts.getSim : () => opts.sim ?? null;
    this._getLocalTeam =
      typeof opts.getLocalTeam === 'function' ? opts.getLocalTeam : () => this._getSim()?.localTeam ?? 0;
    this._dispatchCommand = typeof opts.dispatchCommand === 'function' ? opts.dispatchCommand : null;
    this._isPaused = typeof opts.isPaused === 'function' ? opts.isPaused : () => Boolean(opts.paused);
    this._isOnline = typeof opts.isOnline === 'function' ? opts.isOnline : () => false;
    this._onAction = typeof opts.onAction === 'function' ? opts.onAction : () => {};
    this._enabled = opts.enabled !== false;

    this._toolControllers = [];
    this._toolDisposables = [];
    this._usedProvideContext = false;
    this._registered = false;
    this._active = false;
    this._registeredNames = [];
  }

  _getModelContext(): ModelContextBridgeLike | null {
    if (this._modelContext) return this._modelContext;
    if (typeof globalThis.document !== 'undefined' && globalThis.document?.modelContext) {
      return globalThis.document.modelContext as ModelContextBridgeLike;
    }
    return null;
  }

  isSupported(): boolean {
    const mc = this._getModelContext();
    return Boolean(mc && (typeof mc.registerTool === 'function' || typeof mc.provideContext === 'function'));
  }

  isEnabled(): boolean {
    return this._enabled;
  }

  isRegistered(): boolean {
    return this._registered;
  }

  getRegisteredToolNames(): string[] {
    return [...this._registeredNames];
  }

  setEnabled(enabled: boolean): boolean {
    this._enabled = Boolean(enabled);
    if (!this._enabled) {
      this.unregisterAll();
    } else if (this._active) {
      this.registerAll();
    }
    return this._enabled;
  }

  /**
   * Synchronize WebMCP tool registration across match start, restart, lobby, and modal states.
   */
  syncMatchState({ inMatch = false, modalOpen = false }: { inMatch?: boolean; modalOpen?: boolean } = {}): boolean {
    this._active = Boolean(inMatch) && !modalOpen;
    if (this._active && this._enabled) {
      return this.registerAll();
    }
    this.unregisterAll();
    return false;
  }

  /**
   * Register all 13 structured tools with per-tool `AbortController` cleanup.
   */
  registerAll(): boolean {
    this.unregisterAll();
    if (!this._enabled) return false;

    const mc = this._getModelContext();
    if (!mc) return false;

    const tools = this.buildTools();
    try {
      if (typeof mc.registerTool === 'function') {
        for (const tool of tools) {
          const controller = new AbortController();
          this._toolControllers.push(controller);
          const disposable = mc.registerTool(tool, { signal: controller.signal });
          if (
            disposable &&
            typeof disposable === 'object' &&
            'unregister' in disposable &&
            typeof (disposable as { unregister?: unknown }).unregister === 'function'
          ) {
            const unreg = (disposable as { unregister: () => void }).unregister.bind(disposable);
            this._toolDisposables.push(unreg);
          } else if (typeof disposable === 'function') {
            this._toolDisposables.push(disposable as () => void);
          }
        }
        this._usedProvideContext = false;
        this._registered = true;
        this._registeredNames = tools.map((t) => t.name);
        return true;
      }

      if (typeof mc.provideContext === 'function') {
        mc.provideContext({ tools });
        this._usedProvideContext = true;
        this._registered = true;
        this._registeredNames = tools.map((t) => t.name);
        return true;
      }
    } catch {
      this.unregisterAll();
    }

    return false;
  }

  unregisterAll(): void {
    const mc = this._getModelContext();

    for (const controller of this._toolControllers) {
      try {
        controller.abort();
      } catch {}
    }
    this._toolControllers = [];

    for (const dispose of this._toolDisposables) {
      try {
        dispose();
      } catch {}
    }
    this._toolDisposables = [];

    if (this._usedProvideContext && mc && typeof mc.clearContext === 'function') {
      try {
        mc.clearContext();
      } catch {}
    }
    if (this._registered && mc && typeof mc.unregisterTool === 'function') {
      for (const name of this._registeredNames) {
        try {
          mc.unregisterTool(name);
        } catch {}
      }
    }

    this._usedProvideContext = false;
    this._registered = false;
    this._registeredNames = [];
  }

  destroy(): void {
    this._active = false;
    this.unregisterAll();
  }

  _runCommand(cmd: string, payload: Record<string, unknown>, actionSummary: string): RunCommandResult {
    if (!SUPPORTED_COMMANDS.has(cmd)) {
      return { ok: false, error: `Unsupported command "${cmd}"` };
    }
    if (this._isPaused()) {
      return { ok: false, error: 'Cannot execute command while match is paused' };
    }
    const sim = this._getSim();
    if (!sim) {
      return { ok: false, error: 'No active match simulation' };
    }
    if (sim.gameOver) {
      return { ok: false, error: 'Match is already over' };
    }

    const localTeam = this._getLocalTeam();
    if (typeof this._dispatchCommand === 'function') {
      const handledRemotely = Boolean(this._dispatchCommand(cmd, payload));
      if (handledRemotely) {
        try {
          this._onAction({ cmd, payload, summary: actionSummary, remote: true });
        } catch {}
        return { ok: true, remote: true, cmd, payload };
      }
    }

    if (typeof sim.executeNetCommand !== 'function') {
      return { ok: false, error: 'Simulation executeNetCommand is unavailable' };
    }
    const executed = Boolean(sim.executeNetCommand(localTeam, cmd, payload));
    if (!executed) {
      return {
        ok: false,
        error: `Command "${cmd}" failed simulation validation (check funds, prerequisites, or target)`,
      };
    }

    try {
      this._onAction({ cmd, payload, summary: actionSummary, remote: false });
    } catch {}
    return { ok: true, remote: false, cmd, payload };
  }

  _wrapTool<TInput extends Record<string, unknown> = Record<string, unknown>>(
    def: Omit<WebMcpToolDefinitionLike, 'execute'>,
    handler: (input: TInput) => unknown | Promise<unknown>
  ): WebMcpToolDefinitionLike {
    return {
      ...def,
      execute: async (rawInput: Record<string, unknown>) => {
        const validation = validateSchemaInput(def.inputSchema, rawInput);
        if (!validation.valid) {
          return JSON.stringify({ ok: false, error: validation.error });
        }
        try {
          const result = await handler(validation.data as TInput);
          return JSON.stringify(result);
        } catch (err) {
          return JSON.stringify({
            ok: false,
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    };
  }

  buildTools(): WebMcpToolDefinitionLike[] {
    const requireActiveSim = () => {
      const sim = this._getSim();
      if (!sim) throw new Error('No active match simulation');
      return { sim, localTeam: this._getLocalTeam() };
    };

    // 1. get_match_status
    const getMatchStatus = this._wrapTool(
      {
        name: 'get_match_status',
        description:
          'Get current match status, map metadata, local team/faction, pause/victory state, and local alerts.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        const mapId = sim.map?.id || 'unknown';
        const mapMeta = MAPS[mapId];
        const ownAlerts = (sim.alerts || [])
          .filter(
            (a) => a && (a.team == null || a.team === localTeam || isWorldPositionVisible(sim, a.x, a.z, localTeam))
          )
          .slice(-8)
          .map((a) => ({
            type: a.type || 'alert',
            text: a.text || a.label || '',
            x: round1(a.x),
            z: round1(a.z),
          }));

        return {
          ok: true,
          mapId,
          mapName: mapMeta?.name || sim.map?.name || mapId,
          mode: this._isOnline() ? 'multiplayer' : 'skirmish',
          paused: Boolean(this._isPaused()),
          gameOver: Boolean(sim.gameOver),
          winner: sim.winner ?? null,
          victoryReason: sim.victoryReason ?? null,
          timeSec: round1(sim.time),
          tick: sim.tick ?? 0,
          localTeam,
          faction: ts?.faction || 'ironbloom',
          allianceTeam: ts?.allianceTeam ?? localTeam + 1,
          mutators: sim.mutators || {},
          activeDisaster: sim.disasters?.activeDisaster?.type || null,
          alerts: ownAlerts,
          teams: (sim.teams || []).map((t) => ({
            id: t.id,
            faction: t.faction,
            allianceTeam: t.allianceTeam,
            defeated: Boolean(t.defeated),
            isHuman: Boolean(t.isHuman),
          })),
        };
      }
    );

    // 2. get_economy_status
    const getEconomyStatus = this._wrapTool(
      {
        name: 'get_economy_status',
        description: 'Get local team Vitrix credits, Alloy, power balance, population cap, Yard tier, and queues.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        if (!ts) throw new Error(`Invalid local team ${localTeam}`);
        const pop = typeof sim.getPopUsage === 'function' ? sim.getPopUsage(localTeam) : { used: 0, queued: 0, cap: 0 };
        const yard = (sim.buildings || []).find((b) => b && b.team === localTeam && b.hp > 0 && b.type === 'yard');

        return {
          ok: true,
          localTeam,
          credits: Math.floor(ts.credits ?? 0),
          alloy: Math.floor(ts.alloy ?? 0),
          storageCap: ts.storageCap ?? 0,
          alloyStorageCap: ts.alloyStorageCap ?? 0,
          alloyIncome: round1(ts.alloyIncome),
          alloyDrain: round1(ts.alloyDrain),
          vtxRelayIncome: round1(ts.vtxRelayIncome),
          powerProduced: ts.powerProduced ?? 0,
          powerConsumed: ts.powerConsumed ?? 0,
          lowPower: Boolean(ts.lowPower),
          powerFactor: ts.powerFactor ?? 1.0,
          popUsed: pop.used ?? 0,
          popQueued: pop.queued ?? 0,
          popCap: pop.cap ?? 0,
          yardTier: yard?.yardTier ?? 1,
          readyBuilding: ts.readyBuilding ?? null,
          queues: {
            building: (ts.queues?.building || []).map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            droid: (ts.queues?.droid || []).map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            vehicle: (ts.queues?.vehicle || []).map((q) => ({
              type: q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
            research: (ts.queues?.research || []).map((q) => ({
              id: q.id || q.type,
              progress: round1(q.progress),
              buildTime: q.buildTime,
            })),
          },
        };
      }
    );

    // 3. get_visible_units
    const getVisibleUnits = this._wrapTool(
      {
        name: 'get_visible_units',
        description: 'List friendly and allied units with health, position, state, stance, and idle flags.',
        inputSchema: {
          type: 'object',
          properties: {
            category: { type: 'string', enum: ['all', 'combat', 'worker', 'droid', 'vehicle'] },
            idleOnly: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { category?: string; idleOnly?: boolean }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        const cat = input.category || 'all';
        const idleOnly = Boolean(input.idleOnly);

        const units = snap.ownUnits.filter((u) => {
          if (idleOnly && !u.isIdle) return false;
          if (cat === 'worker') return u.type === 'harvester' || u.type === 'salvager';
          if (cat === 'combat') return u.type !== 'harvester' && u.type !== 'salvager' && u.type !== 'mcv';
          if (cat === 'droid' || cat === 'vehicle') return u.category === cat;
          return true;
        });

        return {
          ok: true,
          localTeam,
          count: units.length,
          idleCount: units.filter((u) => u.isIdle).length,
          units,
        };
      }
    );

    // 4. get_visible_buildings
    const getVisibleBuildings = this._wrapTool(
      {
        name: 'get_visible_buildings',
        description:
          'List friendly (and optionally allied) structures with HP, footprint, build progress, and rally points.',
        inputSchema: {
          type: 'object',
          properties: {
            includeAllies: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { includeAllies?: boolean }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        const includeAllies = input.includeAllies !== false;
        const buildings = includeAllies ? snap.ownBuildings : snap.ownBuildings.filter((b) => b.isOwn);
        return {
          ok: true,
          localTeam,
          count: buildings.length,
          buildings,
        };
      }
    );

    // 5. get_visible_enemies
    const getVisibleEnemies = this._wrapTool(
      {
        name: 'get_visible_enemies',
        description: 'List ONLY enemy units and structures currently revealed inside local Fog of War (zero-cheat).',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam);
        if (!snap) throw new Error('No active match simulation');
        return {
          ok: true,
          localTeam,
          unitCount: snap.visibleEnemies.units.length,
          buildingCount: snap.visibleEnemies.buildings.length,
          units: snap.visibleEnemies.units,
          buildings: snap.visibleEnemies.buildings,
        };
      }
    );

    // 6. get_map_objectives
    const getMapObjectives = this._wrapTool(
      {
        name: 'get_map_objectives',
        description:
          'List Fog-of-War visible Vitrix crystals, Singularity Cores, caches, vaults, salvage relays, and map objectives.',
        inputSchema: {
          type: 'object',
          properties: {
            maxCrystals: { type: 'integer', minimum: 1, maximum: 500 },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: true },
      },
      (input: { maxCrystals?: number }) => {
        const { sim, localTeam } = requireActiveSim();
        const snap = buildVisibleSnapshot(sim, localTeam, { maxCrystals: input.maxCrystals });
        if (!snap) throw new Error('No active match simulation');
        return {
          ok: true,
          localTeam,
          crystals: snap.visibleCrystals,
          relics: snap.visibleRelics,
          caches: snap.visibleCaches,
          vaults: snap.visibleVaults,
          ...snap.visibleObjectives,
        };
      }
    );

    // 7. get_tech_and_build_options
    const getTechAndBuildOptions = this._wrapTool(
      {
        name: 'get_tech_and_build_options',
        description:
          'List buildable structures, trainable units, available research upgrades, and commander powers for the local team.',
        inputSchema: { type: 'object', properties: {}, additionalProperties: false },
        annotations: { readOnlyHint: true },
      },
      () => {
        const { sim, localTeam } = requireActiveSim();
        const ts = sim.teams?.[localTeam];
        if (!ts) throw new Error(`Invalid local team ${localTeam}`);
        const getCost = (base: number): number =>
          typeof sim.getEffectiveCost === 'function' ? sim.getEffectiveCost(localTeam, base) : base;
        const hasPrereqs = (reqs: string[]): boolean =>
          typeof sim.hasPrereqs === 'function' ? Boolean(sim.hasPrereqs(localTeam, reqs)) : true;

        const buildings = BUILDING_ORDER.map((id) => BUILDINGS[id])
          .filter((def) => def && def.buildable)
          .map((def) => {
            const cost = getCost(def.cost);
            const alloyCost = getCost(def.alloyCost || 0);
            const prereqsMet = hasPrereqs(def.prereq);
            const affordable = ts.credits >= cost && (ts.alloy ?? 0) >= alloyCost;
            return {
              id: def.id,
              name: def.name,
              w: def.w,
              h: def.h,
              cost,
              alloyCost,
              power: def.power,
              prereq: def.prereq || [],
              prereqsMet,
              affordable,
              canQueue: prereqsMet && affordable,
            };
          });

        const units = UNIT_ORDER.map((id) => UNITS[id])
          .filter(Boolean)
          .map((def) => {
            const cost = getCost(def.cost);
            const alloyCost = getCost(def.alloyCost || 0);
            const prereqsMet = hasPrereqs(def.prereq);
            const canQueue =
              typeof sim.canQueueProduction === 'function'
                ? Boolean(sim.canQueueProduction(localTeam, def.category, def.id))
                : prereqsMet && ts.credits >= cost && (ts.alloy ?? 0) >= alloyCost;
            return {
              id: def.id,
              name: def.name,
              category: def.category,
              cost,
              alloyCost,
              popCost: def.popCost ?? 1,
              prereq: def.prereq || [],
              prereqsMet,
              canQueue,
            };
          });

        const research = RESEARCH_ORDER.map((id) => RESEARCH[id])
          .filter(Boolean)
          .map((def) => ({
            id: def.id,
            name: def.name,
            cost: def.cost,
            alloyCost: def.alloyCost || 0,
            prereq: def.prereq || [],
            completed: Boolean(ts.research?.has?.(def.id)),
            canQueue:
              typeof sim.canQueueResearch === 'function' ? Boolean(sim.canQueueResearch(localTeam, def.id)) : false,
          }));

        const powers = Object.values(POWERS).map((p) => {
          const prereqsMet = hasPrereqs(p.prereq);
          const cooldownRemaining = round1(ts.powerCooldowns?.[p.id] || 0);
          return {
            id: p.id,
            name: p.name,
            prereq: p.prereq || [],
            prereqsMet,
            cooldownRemaining,
            ready: prereqsMet && cooldownRemaining <= 0 && (p.id !== 'catalyst_strike' || !ts.lowPower),
          };
        });

        return {
          ok: true,
          localTeam,
          faction: ts.faction,
          completedResearch: Array.from(ts.research || []),
          buildings,
          units,
          research,
          powers,
        };
      }
    );

    // 8. train_unit
    const trainUnit = this._wrapTool(
      {
        name: 'train_unit',
        description: 'Queue unit production on local production structures via dispatchCommand("trainUnit").',
        inputSchema: {
          type: 'object',
          properties: {
            type: { type: 'string', description: 'Unit type id (e.g. droid, rocket, harvester, tank, gunship)' },
            count: { type: 'integer', minimum: 1, maximum: 10 },
          },
          required: ['type'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { type: string; count?: number }) => {
        const def = UNITS[input.type];
        if (!def) {
          return { ok: false, error: `Unknown unit type "${input.type}"` };
        }
        const count = input.count ?? 1;
        let queued = 0;
        let remote = false;
        let lastErr: string | null = null;
        for (let i = 0; i < count; i++) {
          const res = this._runCommand('trainUnit', { type: def.id, category: def.category }, `Train ${def.name}`);
          if (!res.ok) {
            lastErr = res.error ?? null;
            break;
          }
          queued++;
          remote = Boolean(res.remote);
        }
        if (queued === 0) {
          return { ok: false, error: lastErr || `Unable to train "${def.id}"` };
        }
        return { ok: true, remote, type: def.id, queued };
      }
    );

    // 9. place_building
    const placeBuilding = this._wrapTool(
      {
        name: 'place_building',
        description: 'Place a structure at (tx, tz) or auto-place near base via dispatchCommand("placeBuilding").',
        inputSchema: {
          type: 'object',
          properties: {
            type: {
              type: 'string',
              description: 'Building type id (e.g. power, refinery, droidbay, factory, turret, radar, tech)',
            },
            tx: { type: 'integer' },
            tz: { type: 'integer' },
            autoPlaceNearBase: { type: 'boolean' },
          },
          required: ['type'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { type: string; tx?: number; tz?: number; autoPlaceNearBase?: boolean }) => {
        const def = BUILDINGS[input.type];
        if (!def || !def.buildable) {
          return { ok: false, error: `Unknown or unbuildable structure type "${input.type}"` };
        }
        const { sim, localTeam } = requireActiveSim();

        let tx = input.tx;
        let tz = input.tz;
        if (typeof tx !== 'number' || !Number.isInteger(tx) || typeof tz !== 'number' || !Number.isInteger(tz)) {
          if (input.autoPlaceNearBase === false) {
            return { ok: false, error: 'Missing tile coordinates (tx, tz) or autoPlaceNearBase: true' };
          }
          const spot = findValidBuildingPlacement(sim, localTeam, def.id);
          if (!spot) {
            return { ok: false, error: `No valid placement tile found near base for "${def.id}"` };
          }
          tx = spot.tx;
          tz = spot.tz;
        } else if (typeof sim.getPlacementFailureReason === 'function') {
          const reason = sim.getPlacementFailureReason(localTeam, def.id, tx, tz);
          if (reason) {
            return { ok: false, error: `Cannot place "${def.id}" at (${tx}, ${tz}): ${reason}` };
          }
        }

        const res = this._runCommand('placeBuilding', { type: def.id, tx, tz }, `Place ${def.name} (${tx},${tz})`);
        if (!res.ok) return res;
        return { ok: true, remote: res.remote, type: def.id, tx, tz };
      }
    );

    // 10. issue_unit_order
    const issueUnitOrder = this._wrapTool(
      {
        name: 'issue_unit_order',
        description:
          'Issue tactical orders (move, attackMove, patrol, stop, attackTarget, harvest, salvage, setStance) to owned units.',
        inputSchema: {
          type: 'object',
          properties: {
            unitIds: { type: 'array', items: { type: 'integer' } },
            order: {
              type: 'string',
              enum: ['move', 'attackMove', 'patrol', 'stop', 'attackTarget', 'harvest', 'salvage', 'setStance'],
            },
            x: { type: 'number' },
            z: { type: 'number' },
            tx: { type: 'integer' },
            tz: { type: 'integer' },
            targetId: { type: 'integer' },
            stance: { type: 'string', enum: ['aggressive', 'guard', 'hold'] },
            queue: { type: 'boolean' },
          },
          required: ['unitIds', 'order'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: {
        unitIds: number[];
        order: string;
        x?: number;
        z?: number;
        tx?: number;
        tz?: number;
        targetId?: number;
        stance?: string;
        queue?: boolean;
      }) => {
        if (!input.unitIds.length) {
          return { ok: false, error: 'unitIds must contain at least one unit ID' };
        }
        const { sim, localTeam } = requireActiveSim();
        const ownIds = input.unitIds.filter((id) =>
          (sim.units || []).some((u) => u && u.id === id && u.hp > 0 && u.team === localTeam)
        );
        if (ownIds.length === 0) {
          return { ok: false, error: 'No alive local-team units matched unitIds' };
        }

        let cmd: string;
        let payload: Record<string, unknown>;
        switch (input.order) {
          case 'move':
          case 'attackMove': {
            if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) {
              return { ok: false, error: `Order "${input.order}" requires finite x and z coordinates` };
            }
            cmd = 'move';
            payload = {
              unitIds: ownIds,
              x: input.x,
              z: input.z,
              attackMove: input.order === 'attackMove',
              queue: Boolean(input.queue),
            };
            break;
          }
          case 'patrol': {
            if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) {
              return { ok: false, error: 'Order "patrol" requires finite x and z coordinates' };
            }
            cmd = 'move';
            payload = { unitIds: ownIds, x: input.x, z: input.z, patrol: true };
            break;
          }
          case 'stop': {
            cmd = 'stop';
            payload = { unitIds: ownIds };
            break;
          }
          case 'attackTarget': {
            if (!Number.isInteger(input.targetId)) {
              return { ok: false, error: 'Order "attackTarget" requires integer targetId' };
            }
            const target =
              (sim.units || []).find((u) => u && u.id === input.targetId && u.hp > 0) ||
              (sim.buildings || []).find((b) => b && b.id === input.targetId && b.hp > 0);
            if (!target) {
              return { ok: false, error: `Target entity ${input.targetId} not found` };
            }
            const visible =
              target.kind === 'building'
                ? isBuildingFootprintVisible(sim, target, localTeam)
                : !target.cloaked && !target.stealthed && isWorldPositionVisible(sim, target.x, target.z, localTeam);
            if (isEnemy(sim, localTeam, target.team) && !visible) {
              return { ok: false, error: `Target entity ${input.targetId} is hidden in Fog of War` };
            }
            cmd = 'attackTarget';
            payload = { unitIds: ownIds, targetId: input.targetId };
            break;
          }
          case 'harvest': {
            if (
              (!Number.isInteger(input.tx) || !Number.isInteger(input.tz)) &&
              (!Number.isFinite(input.x) || !Number.isFinite(input.z))
            ) {
              return { ok: false, error: 'Order "harvest" requires (tx, tz) or (x, z)' };
            }
            cmd = 'harvest';
            payload = { unitIds: ownIds, tx: input.tx, tz: input.tz, x: input.x, z: input.z };
            break;
          }
          case 'salvage': {
            cmd = 'salvage';
            payload = { unitIds: ownIds, tx: input.tx, tz: input.tz, x: input.x, z: input.z };
            break;
          }
          case 'setStance': {
            if (!input.stance) {
              return { ok: false, error: 'Order "setStance" requires stance (aggressive | guard | hold)' };
            }
            cmd = 'setStance';
            payload = { unitIds: ownIds, stance: input.stance };
            break;
          }
          default:
            return { ok: false, error: `Unsupported order "${input.order}"` };
        }

        const res = this._runCommand(cmd, payload, `${input.order} (${ownIds.length} units)`);
        if (!res.ok) return res;
        return { ok: true, remote: res.remote, order: input.order, unitCount: ownIds.length };
      }
    );

    // 11. research_tech
    const researchTech = this._wrapTool(
      {
        name: 'research_tech',
        description: 'Queue a research upgrade via dispatchCommand("research").',
        inputSchema: {
          type: 'object',
          properties: {
            id: { type: 'string', description: 'Research upgrade id (e.g. upg_harv_boost, upg_armor_hp)' },
          },
          required: ['id'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false },
      },
      (input: { id: string }) => {
        const def = RESEARCH[input.id];
        if (!def) {
          return { ok: false, error: `Unknown research id "${input.id}"` };
        }
        const res = this._runCommand('research', { researchId: def.id, id: def.id }, `Research ${def.name}`);
        if (!res.ok) return res;
        return { ok: true, remote: res.remote, id: def.id };
      }
    );

    // 12. sell_building (consequentialHint: true)
    const sellBuilding = this._wrapTool(
      {
        name: 'sell_building',
        description: 'Sell an owned structure for a partial refund (irreversible).',
        inputSchema: {
          type: 'object',
          properties: {
            buildingId: { type: 'integer', description: 'Owned building entity ID to sell' },
          },
          required: ['buildingId'],
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      (input: { buildingId: number }) => {
        const res = this._runCommand(
          'sellBuilding',
          { buildingId: input.buildingId },
          `Sell building #${input.buildingId}`
        );
        if (!res.ok) return res;
        return { ok: true, remote: res.remote, buildingId: input.buildingId };
      }
    );

    // 13. trigger_superweapon (consequentialHint: true; also handles surrender)
    const triggerSuperweapon = this._wrapTool(
      {
        name: 'trigger_superweapon',
        description:
          'Trigger a high-impact commander power (catalyst_strike, emp_shockwave, recon_sweep) at (x, z), or surrender the match.',
        inputSchema: {
          type: 'object',
          properties: {
            powerId: {
              type: 'string',
              enum: ['catalyst_strike', 'emp_shockwave', 'recon_sweep', 'surrender'],
            },
            x: { type: 'number' },
            z: { type: 'number' },
            surrender: { type: 'boolean' },
          },
          additionalProperties: false,
        },
        annotations: { readOnlyHint: false, consequentialHint: true },
      },
      (input: { powerId?: string; x?: number; z?: number; surrender?: boolean }) => {
        if (input.surrender === true || input.powerId === 'surrender') {
          const res = this._runCommand('surrender', {}, 'Surrender match');
          if (!res.ok) return res;
          return { ok: true, remote: res.remote, action: 'surrender' };
        }

        const powerId = input.powerId || 'catalyst_strike';
        const def = POWERS[powerId];
        if (!def) {
          return { ok: false, error: `Unknown commander power "${powerId}"` };
        }
        if (!Number.isFinite(input.x) || !Number.isFinite(input.z)) {
          return { ok: false, error: `Power "${powerId}" requires finite x and z target coordinates` };
        }
        const res = this._runCommand(
          'usePower',
          { powerId, x: input.x, z: input.z },
          `Trigger ${def.name} (${round1(input.x)}, ${round1(input.z)})`
        );
        if (!res.ok) return res;
        return { ok: true, remote: res.remote, powerId, x: input.x, z: input.z };
      }
    );

    return [
      getMatchStatus,
      getEconomyStatus,
      getVisibleUnits,
      getVisibleBuildings,
      getVisibleEnemies,
      getMapObjectives,
      getTechAndBuildOptions,
      trainUnit,
      placeBuilding,
      issueUnitOrder,
      researchTech,
      sellBuilding,
      triggerSuperweapon,
    ];
  }
}
