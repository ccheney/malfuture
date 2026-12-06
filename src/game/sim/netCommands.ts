/**
 * Authoritative multiplayer net command execution, snapshot packing, and client interpolation step.
 */

import { clamp, lerp, lerpAngle } from '../../engine/math.js';
import { SIM_DT, BASE_ALLOY_STORAGE, BUILDINGS, UNITS, normalizeGauntletConfig } from '../config.js';
import {
  MAPGEN_VERSION,
  type CommandFailure,
  type NetCommandName,
  type NetCrystalSnapshot,
  type NetSnapshot,
  type NetTeamSnapshot,
} from '../types.js';
import type { SimBuildingState, SimNetEvent, SimUnitState, Simulation } from '../simulation.js';
import { serializeWaypoints } from './commands.js';

export interface NetCrystalDelta {
  version: number;
  tiles: unknown[][];
  removedTiles?: number[];
  seepReserves?: number[];
}

export interface NetDeltaSnapshot extends Omit<NetSnapshot, 'crystals'> {
  delta?: boolean;
  baseNetSeq?: number;
  removedUnits?: number[];
  removedBuildings?: number[];
  removedSwarms?: number[];
  removedRepairDrones?: number[];
  removedUnitRepairDrones?: number[];
  removedScrapFields?: number[];
  removedSalvageNodes?: number[];
  crystals?: NetCrystalSnapshot | NetCrystalDelta | null;
}

export interface BufferedNetSnapshot {
  snap: NetSnapshot;
  arrivalMs: number;
  simTime: number;
  serverTime: number;
  netSeq: number;
  /**
   * Seconds the guest plays behind the newest snapshot, from the smoothed gap between arrivals and
   * its spread (set by NetSession). Without it the lead falls back to the last snapshot gap.
   */
  playoutLead?: number;
}

export interface NetBuildingInterpFields {
  _netTurretYaw?: number;
  _netGateOpen?: number;
  _netCatchCarriageY?: number;
  _netCatchArmClose?: number;
}

interface SimNetInterpState {
  smoothingActive: boolean;
  targetTime: number;
  hasTargetTime: boolean;
}

const simNetInterpMap = new WeakMap<Simulation, SimNetInterpState>();

export function getSimNetInterpState(sim: Simulation): SimNetInterpState {
  let state = simNetInterpMap.get(sim);
  if (!state) {
    state = { smoothingActive: false, targetTime: 0, hasTargetTime: false };
    simNetInterpMap.set(sim, state);
  }
  return state;
}

interface SnapshotEntityIndex {
  units: Map<number, unknown[]>;
  buildings: Map<number, unknown[]>;
  activeSwarms: Map<number, unknown[]>;
  repairDrones: Map<number, unknown[]>;
  unitRepairDrones: Map<number, unknown[]>;
}

const snapshotIndexCache = new WeakMap<NetSnapshot, SnapshotEntityIndex>();

interface NetVersionedSubsystem {
  _netVer?: number;
  packNet?: () => Record<string, unknown> | null;
}

const subsystemPackVersionMap = new WeakMap<object, { sys: NetVersionedSubsystem; ver: number }>();

function packVersionedSubsystem(sys: NetVersionedSubsystem | null | undefined): Record<string, unknown> | null {
  const packed = sys?.packNet?.() || null;
  if (packed && typeof packed === 'object' && sys && typeof sys._netVer === 'number') {
    subsystemPackVersionMap.set(packed, { sys, ver: sys._netVer });
  }
  return packed;
}

function indexRowsById(rows: unknown[][] | undefined): Map<number, unknown[]> {
  const map = new Map<number, unknown[]>();
  if (!Array.isArray(rows)) return map;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (Array.isArray(row) && typeof row[0] === 'number' && !Array.isArray(row[1])) {
      map.set(row[0], row);
    }
  }
  return map;
}

function getSnapshotIndex(snap: NetSnapshot): SnapshotEntityIndex {
  let idx = snapshotIndexCache.get(snap);
  if (!idx) {
    idx = {
      units: indexRowsById(snap.units),
      buildings: indexRowsById(snap.buildings),
      activeSwarms: indexRowsById(snap.activeSwarms),
      repairDrones: indexRowsById(snap.repairDrones),
      unitRepairDrones: indexRowsById(snap.unitRepairDrones),
    };
    snapshotIndexCache.set(snap, idx);
  }
  return idx;
}

export function deepEqualJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null || b == null) return a === b;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object') return false;
  if (Array.isArray(a)) {
    if (!Array.isArray(b) || a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (!deepEqualJson(a[i], b[i])) return false;
    }
    return true;
  }
  if (Array.isArray(b)) return false;
  const objA = a as Record<string, unknown>;
  const objB = b as Record<string, unknown>;
  const keysA = Object.keys(objA);
  const keysB = Object.keys(objB);
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i++) {
    const k = keysA[i];
    if (!Object.prototype.hasOwnProperty.call(objB, k)) return false;
    if (!deepEqualJson(objA[k], objB[k])) return false;
  }
  return true;
}

function diffEntityRows(
  rows: unknown[][],
  baseRows: unknown[][] | undefined
): { entries: unknown[][]; removed: number[] } {
  const baseById = new Map<number, unknown[]>();
  if (Array.isArray(baseRows)) {
    for (let i = 0; i < baseRows.length; i++) {
      const brow = baseRows[i];
      if (Array.isArray(brow) && typeof brow[0] === 'number') {
        baseById.set(brow[0], brow);
      }
    }
  }
  const seenIds = new Set<number>();
  const entries: unknown[][] = [];

  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const id = row[0] as number;
    seenIds.add(id);
    const base = baseById.get(id);
    if (!base) {
      entries.push(row);
      continue;
    }
    const patch: unknown[] = [];
    const maxLen = Math.max(row.length, base.length);
    for (let col = 1; col < maxLen; col++) {
      const curVal = row[col];
      const baseVal = base[col];
      const equal =
        typeof curVal === 'object' || typeof baseVal === 'object' ? deepEqualJson(curVal, baseVal) : curVal === baseVal;
      if (!equal) {
        patch.push(col, curVal);
      }
    }
    if (patch.length > 0) {
      entries.push([id, patch]);
    }
  }

  const removed: number[] = [];
  for (const baseId of baseById.keys()) {
    if (!seenIds.has(baseId)) {
      removed.push(baseId);
    }
  }
  return { entries, removed };
}

function diffTeams(teams: NetTeamSnapshot[], baseTeams: NetTeamSnapshot[] | undefined): NetTeamSnapshot[] {
  const out: NetTeamSnapshot[] = [];
  for (let i = 0; i < teams.length; i++) {
    const t = teams[i];
    const bt = baseTeams?.[i];
    if (!bt) {
      out.push(t);
      continue;
    }
    const patch: Record<string, unknown> = {};
    let changed = false;

    const scalarKeys: Array<keyof NetTeamSnapshot> = [
      'name',
      'faction',
      'colorIndex',
      'allianceTeam',
      'isHuman',
      'isWaveDirector',
      'siegeRole',
      'defeated',
      'surrendered',
      'credits',
      'alloy',
      'alloyIncome',
      'alloyDrain',
      'vtxRelayIncome',
      'storageCap',
      'alloyStorageCap',
      'powerProduced',
      'powerConsumed',
      'lowPower',
      'readyBuilding',
    ];
    for (let k = 0; k < scalarKeys.length; k++) {
      const key = scalarKeys[k];
      if (t[key] !== bt[key]) {
        patch[key] = t[key];
        changed = true;
      }
    }
    if (!deepEqualJson(t.research, bt.research)) {
      patch.research = t.research;
      changed = true;
    }
    const queuePatch: Record<string, unknown> = {};
    let queuesChanged = false;
    const queueKeys: Array<keyof NetTeamSnapshot['queues']> = ['building', 'droid', 'vehicle', 'research'];
    for (let k = 0; k < queueKeys.length; k++) {
      const qk = queueKeys[k];
      if (!deepEqualJson(t.queues[qk], bt.queues?.[qk])) {
        queuePatch[qk] = t.queues[qk];
        queuesChanged = true;
      }
    }
    if (queuesChanged) {
      patch.queues = queuePatch;
      changed = true;
    }
    if (!deepEqualJson(t.powerCooldowns, bt.powerCooldowns)) {
      patch.powerCooldowns = t.powerCooldowns;
      changed = true;
    }
    if (!deepEqualJson(t.stats, bt.stats)) {
      const statsPatch: Record<string, unknown> = {};
      const sObj = t.stats || {};
      const bStats = bt.stats || {};
      for (const sk of Object.keys(sObj)) {
        if (!deepEqualJson(sObj[sk], bStats[sk])) {
          statsPatch[sk] = sObj[sk];
        }
      }
      patch.stats = statsPatch;
      changed = true;
    }

    if (changed) {
      patch.id = t.id;
      out.push(patch as unknown as NetTeamSnapshot);
    } else {
      out.push(null as unknown as NetTeamSnapshot);
    }
  }
  return out;
}

function reconstructEntityRows(
  baseRows: unknown[][] | undefined,
  deltaRows: unknown[][] | undefined,
  removedIds: number[] | undefined
): unknown[][] {
  const byId = new Map<number, unknown[]>();
  if (Array.isArray(baseRows)) {
    for (let i = 0; i < baseRows.length; i++) {
      const r = baseRows[i];
      if (Array.isArray(r) && typeof r[0] === 'number') {
        byId.set(r[0], r);
      }
    }
  }
  if (Array.isArray(removedIds)) {
    for (let i = 0; i < removedIds.length; i++) {
      byId.delete(removedIds[i]);
    }
  }
  if (Array.isArray(deltaRows)) {
    for (let i = 0; i < deltaRows.length; i++) {
      const entry = deltaRows[i];
      if (!Array.isArray(entry) || typeof entry[0] !== 'number') continue;
      const id = entry[0];
      if (Array.isArray(entry[1])) {
        const base = byId.get(id);
        if (!base) continue;
        const nextRow = base.slice();
        const patch = entry[1] as unknown[];
        for (let p = 0; p + 1 < patch.length; p += 2) {
          nextRow[patch[p] as number] = patch[p + 1];
        }
        byId.set(id, nextRow);
      } else {
        byId.set(id, entry);
      }
    }
  }
  return Array.from(byId.values());
}

/**
 * Reconstruct a complete `NetSnapshot` from an acknowledged baseline keyframe/full snapshot
 * and an incoming `NetDeltaSnapshot` without mutating either input.
 */
export function reconstructFullNetSnapshot(baseSnap: NetSnapshot, deltaSnap: NetDeltaSnapshot): NetSnapshot {
  if (!deltaSnap || !deltaSnap.delta) return deltaSnap as NetSnapshot;
  const baseTeams = Array.isArray(baseSnap.teams) ? baseSnap.teams : [];
  const deltaTeams = Array.isArray(deltaSnap.teams) ? deltaSnap.teams : [];
  const teamCount = Math.max(baseTeams.length, deltaTeams.length);
  const teams: NetTeamSnapshot[] = [];
  for (let i = 0; i < teamCount; i++) {
    const bt = baseTeams[i];
    const dt = deltaTeams[i] as
      | (Partial<NetTeamSnapshot> & { queues?: Partial<NetTeamSnapshot['queues']> })
      | null
      | undefined;
    if (!dt) {
      if (bt) teams.push(bt);
    } else if (!bt) {
      teams.push(dt as NetTeamSnapshot);
    } else {
      teams.push({
        ...bt,
        ...dt,
        queues: dt.queues
          ? {
              building: dt.queues.building ?? bt.queues.building,
              droid: dt.queues.droid ?? bt.queues.droid,
              vehicle: dt.queues.vehicle ?? bt.queues.vehicle,
              research: dt.queues.research ?? bt.queues.research,
            }
          : bt.queues,
        stats: dt.stats ? { ...bt.stats, ...dt.stats } : bt.stats,
      });
    }
  }

  let crystals: NetCrystalSnapshot | null | undefined = baseSnap.crystals;
  if (deltaSnap.crystals !== undefined) {
    const dc = deltaSnap.crystals as NetCrystalDelta | null;
    const bc = baseSnap.crystals;
    if (!dc || !bc || !Array.isArray(bc.tiles)) {
      crystals = deltaSnap.crystals as NetCrystalSnapshot | null;
    } else {
      const tiles = reconstructEntityRows(bc.tiles, dc.tiles, dc.removedTiles) as number[][];
      tiles.sort((a, b) => a[0] - b[0]);
      crystals = {
        version: dc.version ?? bc.version,
        tiles,
        seepReserves: dc.seepReserves !== undefined ? dc.seepReserves : bc.seepReserves,
      };
    }
  }

  return {
    mapgenVersion: deltaSnap.mapgenVersion ?? baseSnap.mapgenVersion,
    netSeq: deltaSnap.netSeq,
    serverTime: deltaSnap.serverTime,
    eventSeq: deltaSnap.eventSeq,
    tick: deltaSnap.tick,
    time: deltaSnap.time,
    startingCredits: deltaSnap.startingCredits !== undefined ? deltaSnap.startingCredits : baseSnap.startingCredits,
    winner: deltaSnap.winner !== undefined ? deltaSnap.winner : baseSnap.winner,
    winningTeam: deltaSnap.winningTeam !== undefined ? deltaSnap.winningTeam : baseSnap.winningTeam,
    winningAlliance: deltaSnap.winningAlliance !== undefined ? deltaSnap.winningAlliance : baseSnap.winningAlliance,
    gameOver: deltaSnap.gameOver !== undefined ? deltaSnap.gameOver : baseSnap.gameOver,
    teams,
    units: reconstructEntityRows(baseSnap.units, deltaSnap.units, deltaSnap.removedUnits),
    buildings: reconstructEntityRows(baseSnap.buildings, deltaSnap.buildings, deltaSnap.removedBuildings),
    activeSwarms: reconstructEntityRows(baseSnap.activeSwarms, deltaSnap.activeSwarms, deltaSnap.removedSwarms),
    repairDrones: reconstructEntityRows(baseSnap.repairDrones, deltaSnap.repairDrones, deltaSnap.removedRepairDrones),
    unitRepairDrones: reconstructEntityRows(
      baseSnap.unitRepairDrones,
      deltaSnap.unitRepairDrones,
      deltaSnap.removedUnitRepairDrones
    ),
    salvageNodes: reconstructEntityRows(baseSnap.salvageNodes, deltaSnap.salvageNodes, deltaSnap.removedSalvageNodes),
    scrapFields: reconstructEntityRows(baseSnap.scrapFields, deltaSnap.scrapFields, deltaSnap.removedScrapFields),
    crystals,
    orbitalSats: deltaSnap.orbitalSats !== undefined ? deltaSnap.orbitalSats : baseSnap.orbitalSats,
    orbitalSat: deltaSnap.orbitalSat !== undefined ? deltaSnap.orbitalSat : baseSnap.orbitalSat,
    reconZones: deltaSnap.reconZones !== undefined ? deltaSnap.reconZones : baseSnap.reconZones,
    dayNight: deltaSnap.dayNight !== undefined ? deltaSnap.dayNight : baseSnap.dayNight,
    weather: deltaSnap.weather !== undefined ? deltaSnap.weather : baseSnap.weather,
    mutators: deltaSnap.mutators !== undefined ? deltaSnap.mutators : baseSnap.mutators,
    gameMode: deltaSnap.gameMode !== undefined ? deltaSnap.gameMode : baseSnap.gameMode,
    siegeConfig: deltaSnap.siegeConfig !== undefined ? deltaSnap.siegeConfig : baseSnap.siegeConfig,
    monolithSiegeConfig:
      deltaSnap.monolithSiegeConfig !== undefined ? deltaSnap.monolithSiegeConfig : baseSnap.monolithSiegeConfig,
    monolithSiege: deltaSnap.monolithSiege !== undefined ? deltaSnap.monolithSiege : baseSnap.monolithSiege,
    nomadicConfig: deltaSnap.nomadicConfig !== undefined ? deltaSnap.nomadicConfig : baseSnap.nomadicConfig,
    nomadic: deltaSnap.nomadic !== undefined ? deltaSnap.nomadic : baseSnap.nomadic,
    superweaponConfig:
      deltaSnap.superweaponConfig !== undefined ? deltaSnap.superweaponConfig : baseSnap.superweaponConfig,
    doomsday: deltaSnap.doomsday !== undefined ? deltaSnap.doomsday : baseSnap.doomsday,
    gauntletConfig: deltaSnap.gauntletConfig !== undefined ? deltaSnap.gauntletConfig : baseSnap.gauntletConfig,
    tacticalGauntlet: deltaSnap.tacticalGauntlet !== undefined ? deltaSnap.tacticalGauntlet : baseSnap.tacticalGauntlet,
    victoryReason: deltaSnap.victoryReason !== undefined ? deltaSnap.victoryReason : baseSnap.victoryReason,
    relics: deltaSnap.relics !== undefined ? deltaSnap.relics : baseSnap.relics,
    caches: deltaSnap.caches !== undefined ? deltaSnap.caches : baseSnap.caches,
    worldMechanics: deltaSnap.worldMechanics !== undefined ? deltaSnap.worldMechanics : baseSnap.worldMechanics,
    disasters: deltaSnap.disasters !== undefined ? deltaSnap.disasters : baseSnap.disasters,
    sleepers: deltaSnap.sleepers !== undefined ? deltaSnap.sleepers : baseSnap.sleepers,
    hazards: deltaSnap.hazards !== undefined ? deltaSnap.hazards : baseSnap.hazards,
    strategy: deltaSnap.strategy !== undefined ? deltaSnap.strategy : baseSnap.strategy,
    waveSurvival: deltaSnap.waveSurvival !== undefined ? deltaSnap.waveSurvival : baseSnap.waveSurvival,
    events: deltaSnap.events || [],
  };
}

export const netCommandsMethods = {
  /**
   * Why `executeNetCommand(team, cmd, payload)` would refuse (or just refused), from read-only checks on
   * the sender's own team: production, research, direct placement and market trades. Null when no
   * check applies or none fails. Used for WebMCP pre-checks and the host's `cmd_ack` reason (#167).
   */
  getNetCommandFailureReason(
    this: Simulation,
    team: number,
    cmd: NetCommandName | string,
    payload: Record<string, unknown> = {}
  ): CommandFailure | null {
    if (team === undefined || team === null || team < 0 || team >= this.teams.length) return { code: 'REJECTED' };
    if (this.teams[team]?.defeated) return { code: 'TEAM_DEFEATED' };
    const p = payload && typeof payload === 'object' ? payload : {};
    switch (cmd) {
      case 'trainUnit': {
        const type = p.type ?? p.unitType;
        if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
        const category = (typeof p.category === 'string' && p.category) || UNITS[type]?.category || 'vehicle';
        return this.getProductionFailureReason(team, category, type);
      }
      case 'queueBuilding': {
        const type = p.type ?? p.buildingType;
        if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
        return this.getProductionFailureReason(team, 'building', type);
      }
      case 'research': {
        if (p.cancel) return null;
        const researchId = p.researchId ?? p.id ?? p.type;
        if (typeof researchId !== 'string' || !researchId) return { code: 'UNKNOWN_TYPE' };
        return this.getResearchFailureReason(team, researchId);
      }
      case 'placeBuilding': {
        const type = p.type ?? p.buildingType;
        if (typeof type !== 'string' || !type) return { code: 'UNKNOWN_TYPE' };
        const cost = this.getBuildCostFailureReason(team, type);
        if (cost) return cost;
        if (typeof p.tx !== 'number' || typeof p.tz !== 'number') return { code: 'BLOCKED_TERRAIN' };
        const tx = p.tx;
        const tz = p.tz;
        if (!Number.isInteger(tx) || !Number.isInteger(tz)) return { code: 'BLOCKED_TERRAIN' };
        const hasTeamBuilding = this.buildings.some((b) => b.team === team && b.hp > 0);
        const placement = this.getPlacementFailureReason(team, type, tx, tz, { ignoreInfluence: !hasTeamBuilding });
        return placement ? { code: placement } : null;
      }
      case 'tradeMarket': {
        const amt = Number(p.amount ?? p.vtxOrAlloyAmount ?? 100);
        const action = typeof p.action === 'string' && p.action ? p.action : 'buy_alloy';
        return this.strategy?.getTradeFailureReason?.(team, action, amt) ?? null;
      }
      case 'deployMcv': {
        if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
        if (this.nomadic?.active && !this.nomadic.canDeployMcv(team)) {
          return {
            code: 'YARD_CAP',
            have: this.nomadic.getTeamYardCount(team),
            need: this.nomadic.config.maxYardCount,
          };
        }
        return null;
      }
      case 'packYard': {
        if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
        const bId = p.buildingId ?? p.id;
        if (bId != null) {
          const b = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
          if (!b || b.hp <= 0 || b.team !== team || b.type !== 'yard') return { code: 'BUILDING_NOT_FOUND' };
        }
        return null;
      }
      case 'upgradeYard': {
        if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
        const bId = p.buildingId ?? p.id;
        const yard =
          (typeof bId === 'number' ? this.buildingById.get(bId) : undefined) ||
          this.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0);
        if (!yard || yard.hp <= 0 || yard.team !== team || yard.type !== 'yard') {
          return { code: 'BUILDING_NOT_FOUND' };
        }
        if ((yard.yardTier || 1) >= 4) return { code: 'ALREADY_MAX_TIER' };
        if (yard.upgradingTier) return { code: 'ALREADY_QUEUED' };
        return null;
      }
      case 'move': {
        const rawIds = p.unitIds ?? p.ids;
        const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
        const hasOwn = arr.some((id) => {
          const u = typeof id === 'number' ? this.unitById.get(id) : undefined;
          return Boolean(u && u.hp > 0 && u.team === team);
        });
        if (!hasOwn) return { code: 'NOT_YOUR_UNIT' };
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (typeof wx !== 'number' || !Number.isFinite(wx) || typeof wz !== 'number' || !Number.isFinite(wz)) {
          return { code: 'INVALID_COORDS' };
        }
        return null;
      }
      case 'stop':
      case 'setStance':
      case 'pickupRelic':
      case 'dropRelic':
      case 'garrison': {
        const rawIds = p.unitIds ?? p.ids;
        const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
        const hasOwn = arr.some((id) => {
          const u = typeof id === 'number' ? this.unitById.get(id) : undefined;
          return Boolean(u && u.hp > 0 && u.team === team);
        });
        if (!hasOwn) return { code: 'NOT_YOUR_UNIT' };
        return null;
      }
      case 'attackTarget': {
        const rawIds = p.unitIds ?? p.ids;
        const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
        const hasOwn = arr.some((id) => {
          const u = typeof id === 'number' ? this.unitById.get(id) : undefined;
          return Boolean(u && u.hp > 0 && u.team === team);
        });
        if (!hasOwn) return { code: 'NOT_YOUR_UNIT' };
        const targetId = p.targetId ?? p.id;
        if (typeof targetId !== 'number' && typeof targetId !== 'string') return { code: 'NO_TARGET' };
        return null;
      }
      case 'sellBuilding':
      case 'repairBuilding': {
        const bId = p.buildingId ?? p.id;
        const b = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
        if (!b || b.hp <= 0 || b.team !== team) return { code: 'BUILDING_NOT_FOUND' };
        return null;
      }
      case 'setRally': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (typeof wx !== 'number' || !Number.isFinite(wx) || typeof wz !== 'number' || !Number.isFinite(wz)) {
          return { code: 'INVALID_COORDS' };
        }
        const ids =
          Array.isArray(p.buildingIds) && p.buildingIds.length > 0
            ? p.buildingIds
            : p.buildingId != null || p.id != null
              ? [p.buildingId ?? p.id]
              : [];
        const hasOwn = ids.some((id) => {
          const b = typeof id === 'number' ? this.buildingById.get(id) : undefined;
          return Boolean(b && b.hp > 0 && b.team === team);
        });
        if (!hasOwn) return { code: 'BUILDING_NOT_FOUND' };
        return null;
      }
      default:
        return null;
    }
  },

  executeNetCommand(
    this: Simulation,
    team: number,
    cmd: NetCommandName | string,
    payload: Record<string, unknown> = {}
  ): boolean {
    if (team === undefined || team === null || team < 0 || team >= this.teams.length) return false;
    if (this.teams[team]?.defeated) return false;
    const p = payload && typeof payload === 'object' ? payload : {};

    const ownUnitIds = (rawIds: unknown): number[] => {
      const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
      const out: number[] = [];
      for (let i = 0; i < arr.length; i++) {
        const id = arr[i];
        const u = typeof id === 'number' ? this.unitById.get(id) : undefined;
        if (u && u.hp > 0 && u.team === team) out.push(u.id);
      }
      return out;
    };

    const ownBuilding = (buildingId: unknown): SimBuildingState | null => {
      if (typeof buildingId !== 'number') return null;
      const b = this.buildingById.get(buildingId);
      return b && b.hp > 0 && b.team === team ? b : null;
    };

    switch (cmd) {
      case 'move': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (
          ids.length === 0 ||
          typeof wx !== 'number' ||
          !Number.isFinite(wx) ||
          typeof wz !== 'number' ||
          !Number.isFinite(wz)
        ) {
          return false;
        }
        if (p.patrol) {
          if (
            (p.ax !== undefined && p.ax !== null && !(typeof p.ax === 'number' && Number.isFinite(p.ax))) ||
            (p.az !== undefined && p.az !== null && !(typeof p.az === 'number' && Number.isFinite(p.az))) ||
            (p.bx !== undefined && p.bx !== null && !(typeof p.bx === 'number' && Number.isFinite(p.bx))) ||
            (p.bz !== undefined && p.bz !== null && !(typeof p.bz === 'number' && Number.isFinite(p.bz)))
          ) {
            return false;
          }
          const ax = typeof p.ax === 'number' ? p.ax : wx;
          const az = typeof p.az === 'number' ? p.az : wz;
          const bx = typeof p.bx === 'number' ? p.bx : undefined;
          const bz = typeof p.bz === 'number' ? p.bz : undefined;
          if ((bx !== undefined) !== (bz !== undefined)) return false;
          this.issuePatrol(ids, ax, az, bx, bz, { queue: Boolean(p.queue) });
        } else {
          this.issueMove(ids, wx, wz, { attackMove: Boolean(p.attackMove), queue: Boolean(p.queue) });
        }
        return true;
      }

      case 'attackTarget': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const targetId = p.targetId ?? p.id;
        if (ids.length === 0 || (typeof targetId !== 'number' && typeof targetId !== 'string')) return false;
        this.issueAttack(ids, targetId, { queue: Boolean(p.queue) });
        return true;
      }

      case 'attackProp': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const propId = p.propId ?? p.id;
        if (ids.length === 0 || typeof propId !== 'number') return false;
        return this.issueAttackProp(ids, propId);
      }

      case 'stop': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        this.issueStop(ids);
        return true;
      }

      case 'harvest': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        const queue = Boolean(p.queue);
        if (p.returnCargo || p.refineryId != null) {
          const ref = p.refineryId != null ? ownBuilding(p.refineryId) : null;
          this.issueReturnCargo(ids, ref ? ref.id : null, { queue });
          return true;
        }
        let tx = p.tx;
        let tz = p.tz;
        if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
          const wx = p.x ?? p.wx;
          const wz = p.z ?? p.wz;
          if (typeof wx === 'number' && Number.isFinite(wx) && typeof wz === 'number' && Number.isFinite(wz)) {
            const tile = this.map.worldToTile(wx, wz);
            tx = tile.tx;
            tz = tile.tz;
          }
        }
        if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
          return false;
        }
        this.issueHarvest(ids, tx, tz, { queue });
        return true;
      }

      case 'placeBuilding': {
        const type = p.type ?? p.buildingType;
        const tx = p.tx;
        const tz = p.tz;
        if (
          typeof type !== 'string' ||
          !type ||
          typeof tx !== 'number' ||
          !Number.isInteger(tx) ||
          typeof tz !== 'number' ||
          !Number.isInteger(tz)
        ) {
          return false;
        }
        return Boolean(this.placeBuilding(team, type, tx, tz));
      }

      case 'queueBuilding': {
        const type = p.type ?? p.buildingType;
        if (typeof type !== 'string' || !type) return false;
        return this.queueProduction(team, 'building', type);
      }

      case 'cancelBuild': {
        const index = typeof p.index === 'number' ? p.index : 0;
        return this.cancelProduction(team, 'building', index);
      }

      case 'cancelConstruction': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        return this.cancelConstruction(team, b.id);
      }

      case 'trainUnit': {
        const type = p.type ?? p.unitType;
        if (typeof type !== 'string' || !type) return false;
        const category = (typeof p.category === 'string' && p.category) || UNITS[type]?.category || 'vehicle';
        return this.queueProduction(team, category, type);
      }

      case 'cancelTrain': {
        const typeStr = typeof p.type === 'string' ? p.type : '';
        const category =
          (typeof p.category === 'string' && p.category) || (typeStr ? UNITS[typeStr]?.category : null) || 'droid';
        const index = typeof p.index === 'number' ? p.index : 0;
        return this.cancelProduction(team, category, index);
      }

      case 'research': {
        if (p.cancel) {
          const index = typeof p.index === 'number' ? p.index : 0;
          return this.cancelResearch(team, index);
        }
        const researchId = p.researchId ?? p.id ?? p.type;
        if (typeof researchId !== 'string' || !researchId) return false;
        return this.queueResearch(team, researchId);
      }

      case 'usePower': {
        const powerId = p.powerId ?? p.id ?? p.type;
        const wx = Number(p.x ?? p.wx);
        const wz = Number(p.z ?? p.wz);
        if (typeof powerId !== 'string' || !powerId) return false;
        return this.castPower(team, powerId, wx, wz);
      }

      case 'setRally': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (typeof wx !== 'number' || !Number.isFinite(wx) || typeof wz !== 'number' || !Number.isFinite(wz)) {
          return false;
        }
        const ids =
          Array.isArray(p.buildingIds) && p.buildingIds.length > 0
            ? p.buildingIds
            : p.buildingId != null || p.id != null
              ? [p.buildingId ?? p.id]
              : [];
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          const b = ownBuilding(ids[i]);
          if (b && this.setRallyPoint(b.id, wx, wz)) {
            any = true;
          }
        }
        return any;
      }

      case 'packYard': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || b.type !== 'yard') return false;
        return this.startPackYard(team, b.id);
      }

      case 'deployMcv': {
        const ids = ownUnitIds(p.unitIds ?? (p.unitId != null || p.id != null ? [p.unitId ?? p.id] : []));
        if (ids.length === 0) return false;
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          if (this.deployMcv(team, ids[i])) any = true;
        }
        return any;
      }

      case 'upgradeYard': {
        const b =
          ownBuilding(p.buildingId ?? p.id) ||
          this.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0);
        if (!b || b.type !== 'yard') return false;
        return this.upgradeYard(team, b.id);
      }

      case 'cancelYardUpgrade': {
        const b =
          ownBuilding(p.buildingId ?? p.id) ||
          this.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0);
        if (!b || b.type !== 'yard') return false;
        return this.cancelYardUpgrade(team, b.id);
      }

      case 'launchpadAction': {
        const bId = (p.buildingId ?? p.id) as number | null | undefined;
        const action = p.action as 'build_rocket' | 'build_sat' | 'launch';
        if (action !== 'build_rocket' && action !== 'build_sat' && action !== 'launch') return false;
        return this.launchpadAction(team, bId, action);
      }

      case 'salvage': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0) return false;
        const queue = Boolean(p.queue);
        if (p.returnCargo || p.buildingId != null) {
          const drop = p.buildingId != null ? ownBuilding(p.buildingId) : null;
          return this.issueReturnScrap(ids, drop ? drop.id : null, { queue });
        }
        const fieldId = p.scrapFieldId ?? p.id;
        if (typeof fieldId === 'number') {
          return this.issueSalvage(ids, fieldId, null, { queue });
        }
        let tx = p.tx;
        let tz = p.tz;
        if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
          const wx = p.x ?? p.wx;
          const wz = p.z ?? p.wz;
          if (typeof wx === 'number' && Number.isFinite(wx) && typeof wz === 'number' && Number.isFinite(wz)) {
            const tile = this.map.worldToTile(wx, wz);
            tx = tile.tx;
            tz = tile.tz;
          }
        }
        if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
          return false;
        }
        return this.issueSalvage(ids, tx, tz, { queue });
      }

      case 'surrender': {
        return this.surrenderTeam(team);
      }

      case 'aiTakeover': {
        // Host-only: not in the guest command list, so only the host's own sim or a replay runs it.
        return this.enableAIForTeam(team, typeof p.difficulty === 'string' ? p.difficulty : 'normal');
      }

      case 'humanReclaim': {
        // Host-only: not in the guest command list, so only the host's own sim or a replay runs it.
        return this.disableAIForTeam(team);
      }

      case 'sellBuilding': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        return this.sellBuilding(team, b.id);
      }

      case 'repairBuilding': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b) return false;
        if (p.togglePower) {
          this.toggleBuildingPower(team, b.id);
          return true;
        }
        this.repairBuilding(team, b.id);
        return true;
      }

      case 'setStance': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || typeof p.stance !== 'string' || !p.stance) return false;
        return this.setUnitStance(ids, p.stance);
      }

      case 'pickupRelic': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.relics) return false;
        const r = this.relics.relics?.find(
          (item) =>
            item &&
            (p.relicId == null || item.id === p.relicId) &&
            item.carrierId === null &&
            item.socketBuildingId === null
        );
        if (!r) return false;
        this.issueMove(ids, r.x, r.z, { attackMove: false });
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (u) this.relics.tryPickup(u, r.id);
        }
        return true;
      }

      case 'dropRelic': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (!this.relics) return false;
        let dropped = false;
        for (let i = 0; i < ids.length; i++) {
          if (this.relics.dropFromCarrier(ids[i], 'manual')) dropped = true;
        }
        return dropped;
      }

      case 'garrison': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.worldMechanics) return false;
        const sp = this.worldMechanics.garrisons?.find(
          (g) => g && !g.destroyed && (p.strongpointId == null || g.id === p.strongpointId)
        );
        if (!sp) return false;
        let anyImmediate = false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (u && this.worldMechanics.enterGarrison(u, sp.id)) anyImmediate = true;
        }
        if (!anyImmediate) {
          this.issueMove(ids, sp.x, sp.z, { attackMove: false });
          for (let i = 0; i < ids.length; i++) {
            const u = this.unitById.get(ids[i]);
            if (u) u._pendingGarrisonId = sp.id;
          }
        }
        return true;
      }

      case 'ungarrison': {
        const spId = p.strongpointId ?? p.id;
        if ((typeof spId !== 'number' && typeof spId !== 'string') || !this.worldMechanics) return false;
        const out = this.worldMechanics.ejectGarrison(team, spId);
        return Array.isArray(out) && out.length > 0;
      }

      case 'hackBridge': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || !this.worldMechanics) return false;
        const br = this.worldMechanics.bridges?.find(
          (b) => b && b.state === 'destroyed' && (p.bridgeId == null || b.id === p.bridgeId)
        );
        if (!br) return false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (!u) continue;
          if (!this.worldMechanics.hackBridge(u, br.id)) {
            this.issueMove([u.id], br.kioskX ?? br.x, br.kioskZ ?? br.z, { attackMove: false });
          }
        }
        return true;
      }

      case 'captureLandmark': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        // A capture names its landmark; without an id it used to take the first landmark on the map.
        if (ids.length === 0 || !this.worldMechanics || p.landmarkId == null) return false;
        const lm = this.worldMechanics.techLandmarks?.find((l) => l && l.id === p.landmarkId);
        if (!lm) return false;
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (!u) continue;
          if (!this.worldMechanics.captureLandmark(u, lm.id)) {
            this.issueMove([u.id], lm.x, lm.z, { attackMove: false });
          }
        }
        return true;
      }

      case 'triggerDropPod': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (
          typeof wx !== 'number' ||
          !Number.isFinite(wx) ||
          typeof wz !== 'number' ||
          !Number.isFinite(wz) ||
          !this.worldMechanics
        ) {
          return false;
        }
        return Boolean(this.worldMechanics.triggerDropPod(team, wx, wz));
      }

      case 'triggerDropBunker': {
        const wx = p.x ?? p.wx;
        const wz = p.z ?? p.wz;
        if (
          typeof wx !== 'number' ||
          !Number.isFinite(wx) ||
          typeof wz !== 'number' ||
          !Number.isFinite(wz) ||
          !this.relics
        ) {
          return false;
        }
        return Boolean(this.relics.triggerDropBunker(team, wx, wz));
      }

      case 'triggerDisaster': {
        if (this.isNetClient) return false;
        const typeStr = typeof p.type === 'string' && p.type ? p.type : 'orbital_crash';
        return Boolean(this.disasters?.triggerDisaster?.(typeStr, p));
      }

      case 'springSleeper': {
        const sId = p.sleeperId ?? p.buildingId ?? p.id;
        return Boolean(this.sleepers?.springSleeper?.(team, sId));
      }

      case 'setDirective': {
        return Boolean(this.strategy?.activateDirective?.(team, p.edictId ?? p.directiveId ?? p.id));
      }

      case 'chooseDoctrine': {
        return Boolean(this.strategy?.chooseDoctrine?.(team, p.doctrineId ?? p.id));
      }

      case 'tradeMarket': {
        const amt = Number(p.amount ?? p.vtxOrAlloyAmount ?? 100);
        return Boolean(this.strategy?.tradeMarket?.(team, p.action || 'buy_alloy', amt));
      }

      case 'triggerLockdown': {
        const bId = p.buildingId ?? p.id;
        return Boolean(this.strategy?.triggerLockdown?.(team, bId));
      }

      // Diplomacy and bounties are for human players only: StrategySystem rejects any command where
      // the sender or the target is an AI team, or the match turned the diplomacy rule off. A command
      // payload cannot skip the stance cooldown.
      case 'setDiplomacy': {
        return Boolean(this.strategy?.setDiplomacy?.(team, p.targetTeam, p.stance));
      }

      case 'postBounty': {
        return Boolean(this.strategy?.postBounty?.(team, p.targetTeam, p.amount ?? 300));
      }

      case 'advanceWonder': {
        const wId = p.buildingId ?? p.id;
        return Boolean(this.strategy?.advanceWonder?.(team, wId));
      }

      case 'towTarget': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.rigId != null ? [p.rigId] : []));
        let rig: SimUnitState | undefined;
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (u && (u.type === 'towrig' || UNITS[u.type]?.isTowRig)) {
            rig = u;
            break;
          }
        }
        if (!rig || !this.strategy) return false;
        return Boolean(this.strategy.towTarget(rig, p.targetId));
      }

      case 'sabotageFactory': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.sapperId != null ? [p.sapperId] : []));
        let sapper: SimUnitState | undefined;
        for (let i = 0; i < ids.length; i++) {
          const u = this.unitById.get(ids[i]);
          if (u && (u.type === 'engineer' || u.isEngineer)) {
            sapper = u;
            break;
          }
        }
        const bId = p.buildingId ?? p.targetId;
        const bTarget = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
        if (!sapper || !bTarget || !this.strategy) return false;
        return Boolean(this.strategy.sabotageFactory(sapper, bTarget));
      }

      case 'continueSiegeEndless': {
        if (this.isNetClient || this.gameMode !== 'siege_protocol') return false;
        const ts = this.teams?.[team];
        if (!ts || ts.isWaveDirector || ts.defeated) return false;
        return Boolean(this.continueSiegeEndless?.());
      }

      default:
        return false;
    }
  },

  packNetSnapshot(this: Simulation, lastEventSeq: number | boolean = 0, baseline?: NetSnapshot | null): NetSnapshot {
    const minEventSeq = typeof lastEventSeq === 'number' && Number.isFinite(lastEventSeq) ? lastEventSeq : 0;
    const r1 = (n: number | undefined): number => Math.round((n || 0) * 10) / 10;
    const r2 = (n: number | undefined): number => Math.round((n || 0) * 100) / 100;

    const teams = this.teams.map((t, idx) => ({
      id: t.id,
      ...(t.name ? { name: t.name } : {}),
      faction: t.faction,
      colorIndex: t.colorIndex,
      allianceTeam: t.allianceTeam,
      isHuman: Boolean(t.isHuman),
      isWaveDirector: Boolean(t.isWaveDirector),
      ...(t.siegeRole ? { siegeRole: t.siegeRole } : {}),
      defeated: Boolean(t.defeated),
      surrendered: Boolean(t.surrendered),
      credits: Math.round(t.credits),
      alloy: Math.round(t.alloy),
      alloyIncome: r1(t.alloyIncome),
      alloyDrain: r1(t.alloyDrain),
      vtxRelayIncome: r1(t.vtxRelayIncome),
      storageCap: t.storageCap,
      alloyStorageCap: t.alloyStorageCap || BASE_ALLOY_STORAGE,
      powerProduced: t.powerProduced,
      powerConsumed: t.powerConsumed,
      lowPower: Boolean(t.lowPower),
      readyBuilding: t.readyBuilding || null,
      research: Array.from(t.research || []),
      queues: {
        building: (t.queues?.building || []).map((q) => ({
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
        droid: (t.queues?.droid || []).map((q) => ({ type: q.type, progress: r2(q.progress), buildTime: q.buildTime })),
        vehicle: (t.queues?.vehicle || []).map((q) => ({
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
        research: (t.queues?.research || []).map((q) => ({
          id: q.id,
          type: q.type,
          progress: r2(q.progress),
          buildTime: q.buildTime,
        })),
      },
      powerCooldowns: {
        recon_sweep: r1(t.powerCooldowns?.recon_sweep),
        emp_shockwave: r1(t.powerCooldowns?.emp_shockwave),
        catalyst_strike: r1(t.powerCooldowns?.catalyst_strike),
      },
      stats: { ...(this.stats[idx] || {}) },
    }));

    const units: unknown[][] = [];
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0) continue;
      const wps = serializeWaypoints(u.waypoints, true);
      const row: unknown[] = [
        u.id,
        u.type,
        u.team,
        r2(u.x),
        r2(u.y),
        r2(u.z),
        r2(u.yaw),
        Math.round(u.hp),
        Math.round(u.maxHp),
        u.state,
        Math.round(u.cargo || 0),
        u.kills || 0,
        r2(u.turretYaw ?? u.yaw),
        u.vetRank || 0,
        r1(u.empTimer || 0),
        Math.round(u.droneReserve || 0),
        u.droneMax || 0,
        u.selfRepairActive ? 1 : 0,
        wps || null,
        u.selfRepairDrones ?? 0,
        u.selfRepairDronesMax ?? 0,
        Math.round((u.overshield as number) || 0),
        r1((u.overshieldTimer as number) || 0),
        u.towingTargetId ?? null,
        u.towingTargetKind ?? null,
        u.type === 'mcv' || UNITS[u.type]?.isMcv ? u.yardTier || 1 : null,
        u.stance || 'aggressive',
        u.moveGoal ? [r1(u.moveGoal.x), r1(u.moveGoal.z)] : null,
        typeof u.attackTargetId === 'number' ? u.attackTargetId : null,
        typeof u._engagedTargetId === 'number' ? u._engagedTargetId : null,
        u.pathBlocked ? (u.pathBlockedReason === 'no_path' ? 2 : 1) : (u.stuckTimer || 0) >= 1.5 ? 1 : 0,
        u._lastArrivedTick ?? -1,
      ];
      units.push(row);
    }

    const buildings: unknown[][] = [];
    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b || b.hp <= 0) continue;
      const def = BUILDINGS[b.type];
      let trainProg = 0;
      let qLen = 0;
      if (def?.trains) {
        const q = this.teams[b.team]?.queues?.[def.trains];
        if (q && q.length > 0) {
          if (def.trains === 'vehicle') {
            let first: (typeof q)[number] | null = null;
            for (let qi = 0; qi < q.length; qi++) {
              const item = q[qi];
              const trainer = UNITS[item.type]?.trainer || 'factory';
              if (trainer === b.type) {
                if (!first) first = item;
                qLen++;
              }
            }
            if (first) {
              trainProg = first.buildTime > 0 ? clamp(first.progress / first.buildTime, 0, 1) : 0;
            }
          } else {
            qLen = q.length;
            trainProg = q[0].buildTime > 0 ? clamp(q[0].progress / q[0].buildTime, 0, 1) : 0;
          }
        }
      }
      buildings.push([
        b.id,
        b.type,
        b.team,
        b.tx,
        b.tz,
        Math.round(b.hp),
        Math.round(b.maxHp),
        r2(b.buildProgress ?? b.buildAnim ?? 1.0),
        r2(b.turretYaw ?? 0),
        r2(trainProg),
        qLen,
        b.poweredOff ? 1 : 0,
        b.repairing ? 1 : 0,
        Math.round(b.droneReserve || 0),
        b.droneMax || 0,
        b.wallTier || 1,
        b.wallMask || 0,
        Math.round((b.gateOpen || 0) * 100) / 100,
        b.selfRepairActive ? 1 : 0,
        b.packing ? 1 : 0,
        r2(b.packProgress || 0),
        b.rallyPoint ? r2(b.rallyPoint.x) : null,
        b.rallyPoint ? r2(b.rallyPoint.z) : null,
        b.yardTier || 1,
        b.upgradingTier || 0,
        r2(b.upgradeProgress || 0),
        b.rocketStage || '',
        r2(b.rocketProgress || 0),
        // Launchpad-only tail: flight count, Mechazilla carriage & arms, mission phase
        ...(b.type === 'launchpad'
          ? [b.flightCount || 0, r2(b.catchCarriageY ?? 2.2), r2(b.catchArmClose ?? 0.25), b.missionPhase || '']
          : []),
      ]);
    }

    const activeSwarms: unknown[][] = [];
    for (let i = 0; i < this.activeSwarms.length; i++) {
      const s = this.activeSwarms[i];
      if (!s) continue;
      activeSwarms.push([
        s.id,
        s.team,
        s.faction || 'ironbloom',
        r2(s.x),
        r2(s.y),
        r2(s.z),
        r2(s.targetX),
        r2(s.targetZ),
        s.count,
        s.maxCount,
        s.phase,
        s.launcherId ?? null,
      ]);
    }

    const repairDrones: unknown[][] = [];
    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0) continue;
      repairDrones.push([
        d.id,
        d.team,
        d.depotId,
        r2(d.x),
        r2(d.y),
        r2(d.z),
        r2(d.yaw),
        Math.round(d.hp),
        Math.round(d.maxHp),
        d.phase,
        d.beamActive ? 1 : 0,
        r2(d.beamX),
        r2(d.beamY),
        r2(d.beamZ),
      ]);
    }

    const unitRepairDrones: unknown[][] = [];
    for (let i = 0; i < this.unitRepairDrones.length; i++) {
      const d = this.unitRepairDrones[i];
      if (!d || d.hp <= 0) continue;
      unitRepairDrones.push([
        d.id,
        d.team,
        d.ownerUnitId,
        d.slotIndex,
        d.slotCount,
        r2(d.x),
        r2(d.y),
        r2(d.z),
        r2(d.yaw),
        Math.round(d.hp),
        Math.round(d.maxHp),
        d.phase,
        d.beamActive ? 1 : 0,
        r2(d.beamX),
        r2(d.beamY),
        r2(d.beamZ),
        r2(d.orbitSeed),
      ]);
    }

    const salvageNodes = this.salvageNodes.map((n) => [n.id, n.owner, n.captureTeam, r2(n.captureProgress)]);
    const scrapFields = (this.scrapFields || []).map((sf) => [
      sf.id,
      sf.tx,
      sf.tz,
      r2(sf.x),
      r2(sf.y),
      r2(sf.z),
      Math.round(sf.amount || 0),
      Math.round(sf.maxAmount || 0),
      sf.isStarter ? 1 : 0,
      sf.isWreckagePile ? 1 : 0,
    ]);
    const orbitalSats = (this.orbitalSats || []).map((sat, ti) => ({
      team: sat.team ?? ti,
      active: Boolean(sat.active),
      passesRemaining: sat.passesRemaining ?? 0,
      maxPasses: sat.maxPasses ?? 2,
      satCount: sat.satCount ?? 5,
      x: r1(sat.x),
      z: r1(sat.z),
      startX: r1(sat.startX),
      startZ: r1(sat.startZ),
      endX: r1(sat.endX),
      endZ: r1(sat.endZ),
      progress: r2(sat.progress),
      passIndex: sat.passIndex ?? 0,
      gapTimer: r1(sat.gapTimer ?? 0),
      radiusTiles: sat.radiusTiles ?? 22,
      launchingRockets: (sat.launchingRockets || []).map((r) => ({
        id: r.id,
        buildingId: r.buildingId,
        team: r.team,
        x: r1(r.x),
        baseY: r1(r.baseY),
        y: r1(r.y),
        z: r1(r.z),
        padX: r1(r.padX),
        padY: r1(r.padY),
        padZ: r1(r.padZ),
        dirX: r2(r.dirX),
        dirZ: r2(r.dirZ),
        age: r2(r.age),
        duration: r1(r.duration),
        phase: r.phase,
        satsDeployed: Boolean(r.satsDeployed),
        padDestroyed: Boolean(r.padDestroyed),
        stageSepFired: Boolean(r.stageSepFired),
        boosterCatchFired: Boolean(r.boosterCatchFired),
        shipFlipFired: Boolean(r.shipFlipFired),
        shipCatchFired: Boolean(r.shipCatchFired),
        booster: r.booster
          ? {
              x: r2(r.booster.x),
              y: r2(r.booster.y),
              z: r2(r.booster.z),
              yaw: r2(r.booster.yaw),
              pitch: r2(r.booster.pitch),
              roll: r2(r.booster.roll),
              throttle: r2(r.booster.throttle),
              flameKind: r.booster.flameKind,
              caught: Boolean(r.booster.caught),
              crashed: Boolean(r.booster.crashed),
              visible: Boolean(r.booster.visible),
            }
          : undefined,
        ship: r.ship
          ? {
              x: r2(r.ship.x),
              y: r2(r.ship.y),
              z: r2(r.ship.z),
              yaw: r2(r.ship.yaw),
              pitch: r2(r.ship.pitch),
              roll: r2(r.ship.roll),
              throttle: r2(r.ship.throttle),
              flameKind: r.ship.flameKind,
              caught: Boolean(r.ship.caught),
              crashed: Boolean(r.ship.crashed),
              visible: Boolean(r.ship.visible),
            }
          : undefined,
      })),
      burnupSats: (sat.burnupSats || []).map((b) => ({
        id: b.id,
        x: r1(b.x),
        y: r1(b.y),
        z: r1(b.z),
        vx: r1(b.vx),
        vy: r1(b.vy),
        vz: r1(b.vz),
        age: r2(b.age),
        duration: r1(b.duration),
        seed: b.seed,
      })),
    }));
    const orbitalSat =
      orbitalSats[0] ||
      (this.orbitalSat
        ? {
            active: Boolean(this.orbitalSat.active),
            passesRemaining: this.orbitalSat.passesRemaining ?? 0,
            x: r1(this.orbitalSat.x),
            z: r1(this.orbitalSat.z),
            progress: r2(this.orbitalSat.progress),
            radiusTiles: this.orbitalSat.radiusTiles,
          }
        : null);
    const reconZones = this.reconZones.map((rz) => ({
      team: rz.team,
      x: r1(rz.x),
      z: r1(rz.z),
      tx: rz.tx,
      tz: rz.tz,
      radiusTiles: rz.radiusTiles,
      life: r1(rz.life),
      maxLife: rz.maxLife,
    }));

    const events: SimNetEvent[] = [];
    for (let i = 0; i < this._netEvents.length; i++) {
      const ev = this._netEvents[i];
      if ((ev.seq ?? 0) > minEventSeq) events.push(ev);
    }

    const crystals = this.crystalSim?.packNet?.() || null;

    const mapgenVersion = this.map?.mapgenVersion ?? MAPGEN_VERSION;
    const validBaseline =
      baseline &&
      typeof baseline === 'object' &&
      !(baseline as NetDeltaSnapshot).delta &&
      baseline.mapgenVersion === mapgenVersion;

    if (!validBaseline) {
      const fullSnap: NetSnapshot = {
        mapgenVersion,
        eventSeq: this._netEventSeq,
        tick: this.tick,
        time: r2(this.time),
        startingCredits: this.startingCredits,
        winner: this.winner,
        winningTeam: this.winningTeam ?? null,
        winningAlliance: this.winningAlliance ?? null,
        gameOver: Boolean(this.gameOver),
        teams,
        units,
        buildings,
        activeSwarms,
        repairDrones,
        unitRepairDrones,
        salvageNodes,
        scrapFields,
        crystals,
        orbitalSats,
        orbitalSat,
        reconZones,
        dayNight: this.dayNight
          ? {
              enabled: this.dayNight.enabled,
              timeOfDay: r2(this.dayNight.timeOfDay),
              cycleDurationSec: this.dayNight.cycleDurationSec,
              forceNight: Boolean(this.dayNight.forceNight),
            }
          : null,
        weather: this.weather ? { ...this.weather } : null,
        mutators: this.mutators ? { ...this.mutators } : null,
        gameMode: this.gameMode || 'skirmish',
        siegeConfig: this.siegeConfig ? { ...this.siegeConfig } : null,
        monolithSiegeConfig: this.monolithSiegeConfig ? { ...this.monolithSiegeConfig } : null,
        monolithSiege: packVersionedSubsystem(this.monolithSiege as NetVersionedSubsystem),
        nomadicConfig: this.nomadicConfig ? { ...this.nomadicConfig } : null,
        nomadic: packVersionedSubsystem(this.nomadic as NetVersionedSubsystem),
        superweaponConfig: this.superweaponConfig ? { ...this.superweaponConfig } : null,
        doomsday: packVersionedSubsystem(this.doomsday as NetVersionedSubsystem),
        gauntletConfig: this.gauntletConfig ? normalizeGauntletConfig(this.gauntletConfig) : null,
        tacticalGauntlet: packVersionedSubsystem(this.tacticalGauntlet as NetVersionedSubsystem),
        victoryReason: this.victoryReason || null,
        relics: packVersionedSubsystem(this.relics as NetVersionedSubsystem),
        caches: packVersionedSubsystem(this.caches as NetVersionedSubsystem),
        worldMechanics: packVersionedSubsystem(this.worldMechanics as NetVersionedSubsystem),
        disasters: packVersionedSubsystem(this.disasters as NetVersionedSubsystem),
        sleepers: packVersionedSubsystem(this.sleepers as NetVersionedSubsystem),
        hazards: packVersionedSubsystem(this.hazards as NetVersionedSubsystem),
        strategy: packVersionedSubsystem(this.strategy as NetVersionedSubsystem),
        waveSurvival: this.waveSurvival ? packVersionedSubsystem(this.waveSurvival as NetVersionedSubsystem) : null,
        events,
      };
      return fullSnap;
    }

    const dayNightSnap = this.dayNight
      ? {
          enabled: this.dayNight.enabled,
          timeOfDay: r2(this.dayNight.timeOfDay),
          cycleDurationSec: this.dayNight.cycleDurationSec,
          forceNight: Boolean(this.dayNight.forceNight),
        }
      : null;
    const weatherSnap = this.weather ? { ...this.weather } : null;
    const mutatorsSnap = this.mutators ? { ...this.mutators } : null;
    const gameModeSnap = this.gameMode || 'skirmish';
    const siegeConfigSnap = this.siegeConfig ? { ...this.siegeConfig } : null;
    const monolithSiegeConfigSnap = this.monolithSiegeConfig ? { ...this.monolithSiegeConfig } : null;
    const nomadicConfigSnap = this.nomadicConfig ? { ...this.nomadicConfig } : null;
    const superweaponConfigSnap = this.superweaponConfig ? { ...this.superweaponConfig } : null;
    const gauntletConfigSnap = this.gauntletConfig ? normalizeGauntletConfig(this.gauntletConfig) : null;
    const victoryReasonSnap = this.victoryReason || null;

    const unitDiff = diffEntityRows(units, baseline.units);
    const bldDiff = diffEntityRows(buildings, baseline.buildings);
    const swarmDiff = diffEntityRows(activeSwarms, baseline.activeSwarms);
    const rdDiff = diffEntityRows(repairDrones, baseline.repairDrones);
    const urdDiff = diffEntityRows(unitRepairDrones, baseline.unitRepairDrones);
    const salvageDiff = diffEntityRows(salvageNodes, baseline.salvageNodes);
    const scrapDiff = diffEntityRows(scrapFields, baseline.scrapFields);

    const deltaSnap: NetDeltaSnapshot = {
      mapgenVersion,
      delta: true,
      baseNetSeq: baseline.netSeq ?? 0,
      eventSeq: this._netEventSeq,
      tick: this.tick,
      time: r2(this.time),
      winner: this.winner,
      winningTeam: this.winningTeam ?? null,
      winningAlliance: this.winningAlliance ?? null,
      gameOver: Boolean(this.gameOver),
      teams: diffTeams(teams, baseline.teams),
      units: unitDiff.entries,
      buildings: bldDiff.entries,
      activeSwarms: swarmDiff.entries,
      repairDrones: rdDiff.entries,
      unitRepairDrones: urdDiff.entries,
      salvageNodes: salvageDiff.entries,
      scrapFields: scrapDiff.entries,
      events,
    };

    if (unitDiff.removed.length > 0) deltaSnap.removedUnits = unitDiff.removed;
    if (bldDiff.removed.length > 0) deltaSnap.removedBuildings = bldDiff.removed;
    if (swarmDiff.removed.length > 0) deltaSnap.removedSwarms = swarmDiff.removed;
    if (rdDiff.removed.length > 0) deltaSnap.removedRepairDrones = rdDiff.removed;
    if (urdDiff.removed.length > 0) deltaSnap.removedUnitRepairDrones = urdDiff.removed;
    if (scrapDiff.removed.length > 0) deltaSnap.removedScrapFields = scrapDiff.removed;
    if (salvageDiff.removed.length > 0) deltaSnap.removedSalvageNodes = salvageDiff.removed;

    if (crystals && (!baseline.crystals || !Array.isArray(baseline.crystals.tiles))) {
      deltaSnap.crystals = crystals;
    } else if (
      crystals &&
      baseline.crystals &&
      (crystals.version !== baseline.crystals.version ||
        !deepEqualJson(crystals.seepReserves, baseline.crystals.seepReserves))
    ) {
      const crystalDiff = diffEntityRows(crystals.tiles, baseline.crystals.tiles);
      const cDelta: NetCrystalDelta = {
        version: crystals.version,
        tiles: crystalDiff.entries,
      };
      if (crystalDiff.removed.length > 0) cDelta.removedTiles = crystalDiff.removed;
      if (!deepEqualJson(crystals.seepReserves, baseline.crystals.seepReserves)) {
        cDelta.seepReserves = crystals.seepReserves;
      }
      deltaSnap.crystals = cDelta;
    }

    if (!deepEqualJson(orbitalSats, baseline.orbitalSats)) deltaSnap.orbitalSats = orbitalSats;
    if (!deepEqualJson(orbitalSat, baseline.orbitalSat)) deltaSnap.orbitalSat = orbitalSat;
    if (!deepEqualJson(reconZones, baseline.reconZones)) deltaSnap.reconZones = reconZones;
    if (!deepEqualJson(dayNightSnap, baseline.dayNight)) deltaSnap.dayNight = dayNightSnap;
    if (!deepEqualJson(weatherSnap, baseline.weather)) deltaSnap.weather = weatherSnap;
    if (!deepEqualJson(mutatorsSnap, baseline.mutators)) deltaSnap.mutators = mutatorsSnap;
    if (gameModeSnap !== (baseline.gameMode || 'skirmish')) deltaSnap.gameMode = gameModeSnap;
    if (!deepEqualJson(siegeConfigSnap, baseline.siegeConfig ?? null)) deltaSnap.siegeConfig = siegeConfigSnap;
    if (!deepEqualJson(monolithSiegeConfigSnap, baseline.monolithSiegeConfig ?? null)) {
      deltaSnap.monolithSiegeConfig = monolithSiegeConfigSnap;
    }
    if (!deepEqualJson(nomadicConfigSnap, baseline.nomadicConfig ?? null)) {
      deltaSnap.nomadicConfig = nomadicConfigSnap;
    }
    if (!deepEqualJson(superweaponConfigSnap, baseline.superweaponConfig ?? null)) {
      deltaSnap.superweaponConfig = superweaponConfigSnap;
    }
    if (!deepEqualJson(gauntletConfigSnap, baseline.gauntletConfig ?? null)) {
      deltaSnap.gauntletConfig = gauntletConfigSnap;
    }
    if (victoryReasonSnap !== baseline.victoryReason) deltaSnap.victoryReason = victoryReasonSnap;

    const diffVersionedSubsystem = (
      sys: NetVersionedSubsystem | null | undefined,
      baseVal: Record<string, unknown> | null | undefined
    ): Record<string, unknown> | null | undefined => {
      const tag = baseVal && typeof baseVal === 'object' ? subsystemPackVersionMap.get(baseVal) : undefined;
      if (tag && tag.sys === sys && typeof sys?._netVer === 'number' && tag.ver === sys._netVer) {
        return undefined;
      }
      const curVal = packVersionedSubsystem(sys);
      if (!deepEqualJson(curVal, baseVal)) return curVal;
      return undefined;
    };

    const relicsDelta = diffVersionedSubsystem(this.relics as NetVersionedSubsystem, baseline.relics);
    if (relicsDelta !== undefined) deltaSnap.relics = relicsDelta;
    const cachesDelta = diffVersionedSubsystem(this.caches as NetVersionedSubsystem, baseline.caches);
    if (cachesDelta !== undefined) deltaSnap.caches = cachesDelta;
    const worldMechDelta = diffVersionedSubsystem(
      this.worldMechanics as NetVersionedSubsystem,
      baseline.worldMechanics
    );
    if (worldMechDelta !== undefined) deltaSnap.worldMechanics = worldMechDelta;
    const disastersDelta = diffVersionedSubsystem(this.disasters as NetVersionedSubsystem, baseline.disasters);
    if (disastersDelta !== undefined) deltaSnap.disasters = disastersDelta;
    const sleepersDelta = diffVersionedSubsystem(this.sleepers as NetVersionedSubsystem, baseline.sleepers);
    if (sleepersDelta !== undefined) deltaSnap.sleepers = sleepersDelta;
    const hazardsDelta = diffVersionedSubsystem(this.hazards as NetVersionedSubsystem, baseline.hazards);
    if (hazardsDelta !== undefined) deltaSnap.hazards = hazardsDelta;
    const strategyDelta = diffVersionedSubsystem(this.strategy as NetVersionedSubsystem, baseline.strategy);
    if (strategyDelta !== undefined) deltaSnap.strategy = strategyDelta;
    const monolithSiegeDelta = diffVersionedSubsystem(
      this.monolithSiege as NetVersionedSubsystem,
      baseline.monolithSiege
    );
    if (monolithSiegeDelta !== undefined) deltaSnap.monolithSiege = monolithSiegeDelta;
    if (this.waveSurvival) {
      const waveDelta = diffVersionedSubsystem(this.waveSurvival as NetVersionedSubsystem, baseline.waveSurvival);
      if (waveDelta !== undefined) deltaSnap.waveSurvival = waveDelta;
    } else if (baseline.waveSurvival) {
      deltaSnap.waveSurvival = null;
    }
    const nomadicDelta = diffVersionedSubsystem(this.nomadic as NetVersionedSubsystem, baseline.nomadic);
    if (nomadicDelta !== undefined) deltaSnap.nomadic = nomadicDelta;
    const doomsdayDelta = diffVersionedSubsystem(this.doomsday as NetVersionedSubsystem, baseline.doomsday);
    if (doomsdayDelta !== undefined) deltaSnap.doomsday = doomsdayDelta;
    const gauntletDelta = diffVersionedSubsystem(
      this.tacticalGauntlet as NetVersionedSubsystem,
      baseline.tacticalGauntlet
    );
    if (gauntletDelta !== undefined) deltaSnap.tacticalGauntlet = gauntletDelta;

    return deltaSnap as unknown as NetSnapshot;
  },

  stepNetClient(this: Simulation, dt = SIM_DT, snapshotBuffer?: readonly BufferedNetSnapshot[]): void {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : SIM_DT;
    const interpState = getSimNetInterpState(this);
    interpState.smoothingActive = true;

    let idx0: SnapshotEntityIndex | null = null;
    let idx1: SnapshotEntityIndex | null = null;
    let bufferFrac = 1;
    let hasJitterPair = false;

    if (Array.isArray(snapshotBuffer) && snapshotBuffer.length >= 2) {
      const oldest = snapshotBuffer[0];
      const latest = snapshotBuffer[snapshotBuffer.length - 1];
      if (latest.simTime > oldest.simTime) {
        const prevLatest = snapshotBuffer[snapshotBuffer.length - 2];
        const lead =
          typeof latest.playoutLead === 'number' && Number.isFinite(latest.playoutLead)
            ? clamp(latest.playoutLead, 0.04, 0.3)
            : clamp(latest.simTime - prevLatest.simTime, 0.04, 0.16);
        const playoutLead = Math.min(lead, latest.simTime - oldest.simTime);
        const idealTime = latest.simTime - playoutLead;
        const err = idealTime - this.time;
        if (Math.abs(err) > 0.5 || this.time < oldest.simTime || this.time > latest.simTime) {
          this.time = clamp(idealTime, oldest.simTime, latest.simTime);
        } else {
          // Gentle drift toward the ideal lag, and a soft brake in the last half-lead before the
          // newest snapshot so a late one slows the clock instead of stopping it.
          const headroom = latest.simTime - this.time;
          const brake = playoutLead > 0 ? clamp(headroom / (0.5 * playoutLead), 0.2, 1.0) : 1.0;
          const rate = clamp(1.0 + err * 2.0, 0.8, 1.25) * brake;
          this.time = clamp(this.time + stepDt * rate, oldest.simTime, latest.simTime);
        }
      } else {
        this.time = latest.simTime;
      }

      let s0 = snapshotBuffer[0];
      let s1 = snapshotBuffer[1];
      for (let i = 0; i < snapshotBuffer.length - 1; i++) {
        const a = snapshotBuffer[i];
        const b = snapshotBuffer[i + 1];
        s0 = a;
        s1 = b;
        if (this.time <= b.simTime) break;
      }
      const span = s1.simTime - s0.simTime;
      bufferFrac = span > 1e-6 ? clamp((this.time - s0.simTime) / span, 0, 1) : 1;
      idx0 = getSnapshotIndex(s0.snap);
      idx1 = getSnapshotIndex(s1.snap);
      hasJitterPair = true;
    } else if (interpState.hasTargetTime) {
      const diff = interpState.targetTime - this.time;
      if (Math.abs(diff) > 0.5) {
        this.time = interpState.targetTime;
      } else if (diff > 0) {
        this.time = Math.min(interpState.targetTime, this.time + stepDt);
      }
    }

    const alpha = Math.min(1.0, stepDt * (hasJitterPair ? 24.0 : 14.0));

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      u.prevYaw = u.yaw;
      if (hasJitterPair && idx0 && idx1) {
        const r0 = idx0.units.get(u.id);
        const r1 = idx1.units.get(u.id);
        if (r0 && r1) {
          const x0 = r0[3] as number;
          const y0 = r0[4] as number;
          const z0 = r0[5] as number;
          const yaw0 = r0[6] as number;
          const tyaw0 = (r0[12] as number | undefined) ?? yaw0;
          const x1 = r1[3] as number;
          const y1 = r1[4] as number;
          const z1 = r1[5] as number;
          const yaw1 = r1[6] as number;
          const tyaw1 = (r1[12] as number | undefined) ?? yaw1;
          const jdx = x1 - x0;
          const jdz = z1 - z0;
          if (jdx * jdx + jdz * jdz > 100) {
            u._netX = x1;
            u._netY = y1;
            u._netZ = z1;
            u._netYaw = yaw1;
            u._netTurretYaw = tyaw1;
          } else {
            u._netX = lerp(x0, x1, bufferFrac);
            u._netY = lerp(y0, y1, bufferFrac);
            u._netZ = lerp(z0, z1, bufferFrac);
            u._netYaw = lerpAngle(yaw0, yaw1, bufferFrac);
            u._netTurretYaw = lerpAngle(tyaw0, tyaw1, bufferFrac);
          }
        }
      }
      if (u._netX !== undefined && Number.isFinite(u._netX) && u._netZ !== undefined && Number.isFinite(u._netZ)) {
        const dx = u._netX - u.x;
        const dz = u._netZ - u.z;
        if (dx * dx + dz * dz > 100) {
          u.x = u._netX;
          u.z = u._netZ;
          u.y = u._netY ?? u.y;
          u.yaw = u._netYaw ?? u.yaw;
          u.turretYaw = u._netTurretYaw ?? u.yaw;
          u.prevX = u.x;
          u.prevZ = u.z;
          u.prevYaw = u.yaw;
        } else {
          u.x += dx * alpha;
          u.z += dz * alpha;
          u.y = lerp(u.y, u._netY ?? u.y, alpha);
          u.yaw = lerpAngle(u.yaw, u._netYaw ?? u.yaw, alpha);
          u.turretYaw = lerpAngle(u.turretYaw, u._netTurretYaw ?? u.yaw, alpha);
          const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
          u.walkPhase += moved * 2.2;
        }
      }
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i] as (SimBuildingState & NetBuildingInterpFields) | undefined;
      if (!b) continue;
      b.animPhase = (b.animPhase || 0) + stepDt;
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - stepDt * 6);
      if (hasJitterPair && idx0 && idx1) {
        const r0 = idx0.buildings.get(b.id);
        const r1 = idx1.buildings.get(b.id);
        if (r0 && r1) {
          const ty0 = (r0[8] as number | undefined) ?? 0;
          const ty1 = (r1[8] as number | undefined) ?? 0;
          b._netTurretYaw = lerpAngle(ty0, ty1, bufferFrac);
          const go0 = (r0[17] as number | undefined) ?? 0;
          const go1 = (r1[17] as number | undefined) ?? 0;
          b._netGateOpen = lerp(go0, go1, bufferFrac);
          if (b.type === 'launchpad') {
            if (typeof r0[29] === 'number' && typeof r1[29] === 'number') {
              b._netCatchCarriageY = lerp(r0[29], r1[29], bufferFrac);
            }
            if (typeof r0[30] === 'number' && typeof r1[30] === 'number') {
              b._netCatchArmClose = lerp(r0[30], r1[30], bufferFrac);
            }
          }
        }
      }
      if (b._netTurretYaw !== undefined && Number.isFinite(b._netTurretYaw)) {
        b.turretYaw = lerpAngle(b.turretYaw ?? b._netTurretYaw, b._netTurretYaw, alpha);
      }
      if (b._netGateOpen !== undefined && Number.isFinite(b._netGateOpen)) {
        b.gateOpen = lerp(b.gateOpen ?? b._netGateOpen, b._netGateOpen, alpha);
      }
      if (b._netCatchCarriageY !== undefined && Number.isFinite(b._netCatchCarriageY)) {
        b.catchCarriageY = lerp(b.catchCarriageY ?? b._netCatchCarriageY, b._netCatchCarriageY, alpha);
      }
      if (b._netCatchArmClose !== undefined && Number.isFinite(b._netCatchArmClose)) {
        b.catchArmClose = lerp(b.catchArmClose ?? b._netCatchArmClose, b._netCatchArmClose, alpha);
      }
    }

    for (let i = 0; i < this.activeSwarms.length; i++) {
      const s = this.activeSwarms[i];
      if (!s) continue;
      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;
      s.timer = (s.timer || 0) + stepDt;
      if (hasJitterPair && idx0 && idx1) {
        const r0 = idx0.activeSwarms.get(s.id);
        const r1 = idx1.activeSwarms.get(s.id);
        if (r0 && r1) {
          s._netX = lerp(r0[3] as number, r1[3] as number, bufferFrac);
          s._netY = lerp(r0[4] as number, r1[4] as number, bufferFrac);
          s._netZ = lerp(r0[5] as number, r1[5] as number, bufferFrac);
        }
      }
      if (s._netX !== undefined && Number.isFinite(s._netX) && s._netZ !== undefined && Number.isFinite(s._netZ)) {
        s.x = lerp(s.x, s._netX, alpha);
        s.y = lerp(s.y, s._netY ?? s.y, alpha);
        s.z = lerp(s.z, s._netZ, alpha);
      }
    }

    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d) continue;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevZ = d.z;
      d.hitFlash = Math.max(0, (d.hitFlash || 0) - stepDt * 6);
      if (hasJitterPair && idx0 && idx1) {
        const r0 = idx0.repairDrones.get(d.id);
        const r1 = idx1.repairDrones.get(d.id);
        if (r0 && r1) {
          d._netX = lerp(r0[3] as number, r1[3] as number, bufferFrac);
          d._netY = lerp(r0[4] as number, r1[4] as number, bufferFrac);
          d._netZ = lerp(r0[5] as number, r1[5] as number, bufferFrac);
          d._netYaw = lerpAngle((r0[6] as number | undefined) ?? 0, (r1[6] as number | undefined) ?? 0, bufferFrac);
        }
      }
      if (d._netX !== undefined && Number.isFinite(d._netX) && d._netZ !== undefined && Number.isFinite(d._netZ)) {
        d.x = lerp(d.x, d._netX, alpha);
        d.y = lerp(d.y, d._netY ?? d.y, alpha);
        d.z = lerp(d.z, d._netZ, alpha);
        d.yaw = lerpAngle(d.yaw || 0, d._netYaw ?? d.yaw ?? 0, alpha);
      }
    }

    for (let i = 0; i < this.unitRepairDrones.length; i++) {
      const d = this.unitRepairDrones[i];
      if (!d) continue;
      d.prevX = d.x;
      d.prevY = d.y;
      d.prevZ = d.z;
      d.hitFlash = Math.max(0, (d.hitFlash || 0) - stepDt * 6);
      if (hasJitterPair && idx0 && idx1) {
        const r0 = idx0.unitRepairDrones.get(d.id);
        const r1 = idx1.unitRepairDrones.get(d.id);
        if (r0 && r1) {
          d._netX = lerp(r0[5] as number, r1[5] as number, bufferFrac);
          d._netY = lerp(r0[6] as number, r1[6] as number, bufferFrac);
          d._netZ = lerp(r0[7] as number, r1[7] as number, bufferFrac);
          d._netYaw = lerpAngle((r0[8] as number | undefined) ?? 0, (r1[8] as number | undefined) ?? 0, bufferFrac);
        }
      }
      if (d._netX !== undefined && Number.isFinite(d._netX) && d._netZ !== undefined && Number.isFinite(d._netZ)) {
        d.x = lerp(d.x, d._netX, alpha);
        d.y = lerp(d.y, d._netY ?? d.y, alpha);
        d.z = lerp(d.z, d._netZ, alpha);
        d.yaw = lerpAngle(d.yaw || 0, d._netYaw ?? d.yaw ?? 0, alpha);
      }
    }

    this._updateCollapsingProps(stepDt);
    this._updateAmbientCity(stepDt);
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);

    this._netFogAccum = (this._netFogAccum || 0) + stepDt;
    if (this._netFogAccum >= 0.1) {
      this._netFogAccum = 0;
      this._updateFog();
      this._checkLocalAlerts();
    }
  },
};
