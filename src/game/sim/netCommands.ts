/**
 * Authoritative multiplayer net command execution, snapshot packing, and client interpolation step.
 */

import { clamp, lerp, lerpAngle } from '../../engine/math.js';
import {
  SIM_DT,
  BASE_ALLOY_STORAGE,
  BUILDINGS,
  FACILITY_TIERS,
  RECOIL_DECAY,
  UNITS,
  normalizeGauntletConfig,
} from '../config.js';
import { coreDelayAllowed, executeCoreDelay } from '../coreDelay.js';
import { canDecommissionLeviathan } from './commandCore.js';
import { canTargetHeavyDrone } from './logisticsTriage.js';
import { copySupportState, droneStatus } from './supportState.js';
import { availableWonderSapper } from './structureRepair.js';
import {
  MAPGEN_VERSION,
  type CommandFailure,
  type FacilityType,
  type NetCommandName,
  type NetCrystalSnapshot,
  type NetSnapshot,
  type NetTeamSnapshot,
} from '../types.js';
import type { SimBuildingState, SimNetEvent, SimUnitState, Simulation } from '../simulation.js';
import { serializeWaypoints } from './commands.js';
import { packAirlift } from './airlift.js';
import { inDropshipRange, readyToLoad } from './airliftRules.js';
import { advanceProjectileTrajectory } from './weaponsAndProjectiles.js';
import {
  deployRustbornTrailer,
  fireRustbornHarpoon,
  packRustbornFacility,
  startChitinMorph,
  toggleSiegeAnchor,
  type CraterMineEntry,
  type FactionBuildingLike,
  type FactionMechanicsSimLike,
  type FactionUnitLike,
  type PhotonicLinkEntry,
  type ScrapCrateEntry,
  type SlagPoolEntry,
} from './factionMechanics.js';
import { packModeConfigFields, snapshotUnitPrevPose, stepSingleDronePrevAndFlash } from './simHelpers.js';
import { getCampaignNetCommandFailureReason, type CampaignRosterSimLike } from '../campaign/chapterRoster.js';
import {
  CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID,
  CAMPAIGN_NET_COMMANDS,
  captureSimCampaignState,
  findCampaignLiftOption,
  sanitizeCampaignCommandPayload,
  type CampaignCheckpointSimLike,
  type CampaignNetCommandName,
  type SerializedCampaignSimState,
} from '../campaign/checkpoints.js';
import { CAMPAIGN_ENDING_ID } from '../campaign/types.js';
import type { CampaignSideJobAbandonReason } from '../campaign/runtime/types.js';

interface FactionNetSimHost {
  slagPools?: SlagPoolEntry[];
  photonicLinks?: PhotonicLinkEntry[];
  scrapCrates?: ScrapCrateEntry[];
  craterMines?: CraterMineEntry[];
  toggleSiegeAnchor?: (team: number, unitIds: number | readonly number[]) => boolean;
  startChitinMorph?: (team: number, unitIds: number | readonly number[], morphType: string) => boolean;
  packRustbornFacility?: (team: number, buildingId: number) => boolean;
  deployRustbornTrailer?: (team: number, unitId: number) => FactionBuildingLike | null;
  fireRustbornHarpoon?: (rig: FactionUnitLike, targetUnit: FactionUnitLike) => boolean;
}

export interface NetFactionSnapshotFields {
  slagPools?: unknown[][];
  photonicLinks?: unknown[][];
  scrapCrates?: unknown[][];
  craterMines?: unknown[][];
}

export interface NetCampaignSnapshotFields {
  campaign?: SerializedCampaignSimState | null;
}

function isCampaignRetryOrRestartCommand(cmd: string): boolean {
  return cmd === 'campaign_retry_checkpoint' || cmd === 'campaign_restart_mission';
}

function getCampaignScenarioCommandFailure(
  sim: Simulation,
  team: number,
  cmd: string,
  p: Record<string, unknown>
): CommandFailure | null {
  if (!CAMPAIGN_NET_COMMANDS.has(cmd)) return null;
  if (sim.gameMode !== 'skirmish') return { code: 'REJECTED' };
  const rt = sim.campaignRuntime;
  if (!rt || team !== rt.playerTeam) return { code: 'REJECTED' };
  const sanitized = sanitizeCampaignCommandPayload(cmd as CampaignNetCommandName, p);
  if (!sanitized.ok) return { code: sanitized.reason as CommandFailure['code'] };
  const sp = sanitized.payload;
  const state = rt.getState();

  const lookupSideJob = (sideJobId: string) =>
    Object.prototype.hasOwnProperty.call(state.sideJobs, sideJobId) ? state.sideJobs[sideJobId] : undefined;

  switch (cmd as CampaignNetCommandName) {
    case 'campaign_accept_side_job': {
      const sj = lookupSideJob(sp.sideJobId as string);
      if (!sj) return { code: 'UNKNOWN_TYPE' };
      if (sj.status !== 'available') return { code: 'REJECTED' };
      if (typeof sp.unitId === 'number') {
        const u = sim.unitById.get(sp.unitId);
        if (!u || u.hp <= 0 || u.team !== team) return { code: 'NOT_YOUR_UNIT' };
      }
      return null;
    }
    case 'campaign_abandon_side_job': {
      const sj = lookupSideJob(sp.sideJobId as string);
      if (!sj) return { code: 'UNKNOWN_TYPE' };
      if (sj.status !== 'active') return { code: 'REJECTED' };
      return null;
    }
    case 'campaign_retry_checkpoint': {
      if (sim.isNetClient) return { code: 'REJECTED' };
      if (state.committedIrreversibleEventIds.includes(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID)) {
        return { code: 'REJECTED' };
      }
      const targetId = (sp.checkpointId as string | undefined) ?? state.latestCheckpointId;
      if (!targetId || !state.checkpoints.some((cp) => cp.checkpointId === targetId)) {
        return { code: 'REJECTED' };
      }
      return null;
    }
    case 'campaign_restart_mission': {
      return sim.isNetClient ? { code: 'REJECTED' } : null;
    }
    case 'campaign_set_briefing_pause':
      return null;
    case 'campaign_select_lift_choice': {
      const optionId = sp.optionId as string;
      if (!findCampaignLiftOption(rt.definition.commandId, optionId)) {
        return { code: 'UNKNOWN_TYPE' };
      }
      if (state.flags.lift_choice_committed === true) {
        return { code: 'REJECTED' };
      }
      return null;
    }
  }
}

const VALID_MORPH_TARGETS: ReadonlySet<string> = new Set(['purge', 'siege', 'railgun']);

function hasOwnLivingUnit(sim: Simulation, team: number, rawIds: unknown): boolean {
  const arr = Array.isArray(rawIds) ? rawIds : rawIds != null ? [rawIds] : [];
  return arr.some((id) => {
    const u = typeof id === 'number' ? sim.unitById.get(id) : undefined;
    return Boolean(u && u.hp > 0 && u.team === team);
  });
}

function selectOwnTowRig(
  sim: Simulation,
  ids: number[],
  prefer: (u: SimUnitState) => boolean
): SimUnitState | undefined {
  let fallback: SimUnitState | undefined;
  for (let i = 0; i < ids.length; i++) {
    const u = sim.unitById.get(ids[i]);
    if (!u || !(u.type === 'towrig' || UNITS[u.type]?.isTowRig)) continue;
    if (prefer(u)) return u;
    fallback ??= u;
  }
  return fallback;
}

function extractFiniteCoords(p: Record<string, unknown>): { wx: number; wz: number } | null {
  const wx = p.x ?? p.wx;
  const wz = p.z ?? p.wz;
  if (typeof wx !== 'number' || !Number.isFinite(wx) || typeof wz !== 'number' || !Number.isFinite(wz)) {
    return null;
  }
  return { wx, wz };
}

function extractBuildingIds(p: Record<string, unknown>): unknown[] {
  return Array.isArray(p.buildingIds) && p.buildingIds.length > 0
    ? p.buildingIds
    : p.buildingId != null || p.id != null
      ? [p.buildingId ?? p.id]
      : [];
}

function resolvePayloadTile(sim: Simulation, p: Record<string, unknown>): { tx: number; tz: number } | null {
  let tx = p.tx;
  let tz = p.tz;
  if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
    const coords = extractFiniteCoords(p);
    if (coords) {
      const tile = sim.map.worldToTile(coords.wx, coords.wz);
      tx = tile.tx;
      tz = tile.tz;
    }
  }
  if (typeof tx !== 'number' || !Number.isFinite(tx) || typeof tz !== 'number' || !Number.isFinite(tz)) {
    return null;
  }
  return { tx, tz };
}

function findOwnFacilityBuilding(sim: Simulation, team: number, rawId: unknown): SimBuildingState | null {
  const b = typeof rawId === 'number' ? sim.buildingById.get(rawId) : undefined;
  return b && b.hp > 0 && b.team === team && (b.type === 'refinery' || b.type === 'extractor') ? b : null;
}

function findTeamYardBuilding(
  sim: Simulation,
  team: number,
  ownBuilding: (id: unknown) => SimBuildingState | null,
  id: unknown
): SimBuildingState | null {
  const b =
    ownBuilding(id) ||
    sim.buildings.find((item) => item && item.team === team && item.type === 'yard' && item.hp > 0) ||
    null;
  return b && b.type === 'yard' ? b : null;
}

function packCommonRepairDroneFields(
  d: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    hp: number;
    maxHp: number;
    phase: string;
    beamActive: boolean;
    beamX: number;
    beamY: number;
    beamZ: number;
  },
  r2: (n: number) => number
): unknown[] {
  return [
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
  ];
}

interface InterpolatableDrone {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw?: number;
  prevX?: number;
  prevY?: number;
  prevZ?: number;
  hitFlash?: number;
  _netX?: number;
  _netY?: number;
  _netZ?: number;
  _netYaw?: number;
}

function interpolateDroneList(
  drones: InterpolatableDrone[],
  map0: Map<number, unknown[]> | undefined,
  map1: Map<number, unknown[]> | undefined,
  xCol: number,
  hasJitterPair: boolean,
  bufferFrac: number,
  stepDt: number,
  alpha: number
): void {
  for (let i = 0; i < drones.length; i++) {
    const d = drones[i];
    if (!d) continue;
    stepSingleDronePrevAndFlash(d, stepDt);
    if (hasJitterPair && map0 && map1) {
      const r0 = map0.get(d.id);
      const r1 = map1.get(d.id);
      if (r0 && r1) {
        d._netX = lerp(r0[xCol] as number, r1[xCol] as number, bufferFrac);
        d._netY = lerp(r0[xCol + 1] as number, r1[xCol + 1] as number, bufferFrac);
        d._netZ = lerp(r0[xCol + 2] as number, r1[xCol + 2] as number, bufferFrac);
        d._netYaw = lerpAngle(
          (r0[xCol + 3] as number | undefined) ?? 0,
          (r1[xCol + 3] as number | undefined) ?? 0,
          bufferFrac
        );
      }
    }
    if (d._netX !== undefined && Number.isFinite(d._netX) && d._netZ !== undefined && Number.isFinite(d._netZ)) {
      d.x = lerp(d.x, d._netX, alpha);
      d.y = lerp(d.y, d._netY ?? d.y, alpha);
      d.z = lerp(d.z, d._netZ, alpha);
      d.yaw = lerpAngle(d.yaw || 0, d._netYaw ?? d.yaw ?? 0, alpha);
    }
  }
}

export interface NetCrystalDelta {
  version: number;
  tiles: unknown[][];
  removedTiles?: number[];
  seepReserves?: number[];
}

export interface NetDeltaSnapshot
  extends Omit<NetSnapshot, 'crystals'>, NetFactionSnapshotFields, NetCampaignSnapshotFields {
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

// Interpolation visits each unit in two snapshots on every guest frame.
// Common IDs are dense. Keep the array bounded by the actual roster and
// preserve Map semantics for sparse or noncanonical numeric IDs.
class SnapshotUnitIndex {
  private readonly rows: unknown[][] = [];
  private readonly overflow?: Map<number, unknown[]>;

  constructor(units: unknown[][] | undefined) {
    if (!Array.isArray(units)) return;
    const limit = units.length * 4 + 64;
    for (let i = 0; i < units.length; i++) {
      const row = units[i];
      if (!Array.isArray(row) || typeof row[0] !== 'number' || Array.isArray(row[1])) continue;
      const id = row[0];
      if (Number.isInteger(id) && id >= 0 && id < limit) this.rows[id] = row;
      else (this.overflow ??= new Map()).set(id, row);
    }
  }

  get(id: number): unknown[] | undefined {
    return this.rows[id] ?? this.overflow?.get(id);
  }
}

interface SnapshotEntityIndex {
  units: SnapshotUnitIndex;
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
      units: new SnapshotUnitIndex(snap.units),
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

function unacknowledgedEvents(history: SimNetEvent[], after: number): SimNetEvent[] {
  // Events are appended in sequence order. Script setup can discard events
  // without rewinding the sequence, so count actual entries across gaps.
  let start = history.length;
  if (start && (history[0].seq ?? 0) > after) return history.slice();
  while (start > 0 && (history[start - 1].seq ?? 0) > after) start--;
  return history.slice(start);
}

function diffEntityRows(
  rows: unknown[][],
  baseRows: unknown[][] | undefined
): { entries: unknown[][]; removed: number[] } {
  const entries: unknown[][] = [];
  const removed: number[] = [];
  // Most snapshots only change columns. Index the remaining IDs lazily on the
  // first insertion, removal or reorder. Deleting matches also tracks removals.
  let unmatched: Map<number, unknown[]> | undefined;
  const previous = Array.isArray(baseRows) ? baseRows : [];
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const id = row[0] as number;
    let base = previous[i];
    if (unmatched || base?.[0] !== id) {
      if (!unmatched) {
        unmatched = new Map();
        for (let j = i; j < previous.length; j++) {
          const prev = previous[j];
          if (Array.isArray(prev) && typeof prev[0] === 'number') unmatched.set(prev[0], prev);
        }
      }
      const match = unmatched.get(id);
      if (!match) {
        entries.push(row);
        continue;
      }
      unmatched.delete(id);
      base = match;
    }
    if (row === base) continue;
    let patch: unknown[] | undefined;
    const maxLen = Math.max(row.length, base.length);
    for (let col = 1; col < maxLen; col++) {
      const curVal = row[col];
      const baseVal = base[col];
      if (curVal === baseVal) continue;
      if (curVal !== null && typeof curVal === 'object' && deepEqualJson(curVal, baseVal)) continue;
      (patch ??= []).push(col, curVal);
    }
    if (patch) {
      entries.push([id, patch]);
    }
  }

  if (unmatched) {
    for (const id of unmatched.keys()) removed.push(id);
  } else {
    for (let j = rows.length; j < previous.length; j++) {
      const id = previous[j]?.[0];
      if (typeof id === 'number') removed.push(id);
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
      'upkeepPerMinute',
      'upkeepShortfallSec',
      'vtxRelayIncome',
      'storageCap',
      'alloyStorageCap',
      'rawVtx',
      'rawVtxCap',
      'vtxProcessCap',
      'vtxProcessRate',
      'vtxPurityMult',
      'rawScrap',
      'rawScrapCap',
      'scrapProcessCap',
      'scrapProcessRate',
      'scrapPurityMult',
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

function patchRow(base: unknown[], patch: unknown[], trimTail?: (row: unknown[]) => void): unknown[] {
  const next = base.slice();
  for (let p = 0; p + 1 < patch.length; p += 2) next[patch[p] as number] = patch[p + 1];
  trimTail?.(next);
  return next;
}

// Stable entity IDs and crystal tile indices are usually increasing.
// Walk those patches alongside their baseline without building an ID map.
// Entity spawns normally follow the last ID. Crystal insertions instead
// need numeric sorting, so keep the general path for tile roster changes.
function patchOrderedRows(
  base: unknown[][],
  changes: unknown[][],
  removed: number[] | undefined,
  trimTail?: (row: unknown[]) => void,
  tileOrder = false
): unknown[][] | undefined {
  const dropping = removed?.length ?? 0;
  if (dropping && (tileOrder || !Array.isArray(removed))) return;
  const out = tileOrder && !changes.length ? base : base.slice();
  let cursor = 0;
  let nextId = changes[0]?.[0];
  let dropped = 0;
  let prev = -1;
  for (let i = 0; i < base.length; i++) {
    const row = base[i];
    if (!Array.isArray(row) || typeof row[0] !== 'number' || !(row[0] > prev)) return;
    prev = row[0];
    if (dropped < dropping && removed![dropped] === prev) {
      dropped++;
      continue;
    }
    if (nextId !== prev) {
      if (dropped) out[i - dropped] = row;
      continue;
    }
    const change = changes[cursor];
    if (!Array.isArray(change) || !Array.isArray(change[1])) return;
    out[i - dropped] = patchRow(row, change[1], trimTail);
    nextId = changes[++cursor]?.[0];
  }
  if (dropped !== dropping || (tileOrder && cursor < changes.length)) return;
  if (dropped) out.length -= dropped;
  for (; cursor < changes.length; cursor++) {
    const change = changes[cursor];
    if (!Array.isArray(change) || Array.isArray(change[1]) || typeof change[0] !== 'number' || !(change[0] > prev))
      return;
    prev = change[0];
    out.push(change);
  }
  return out;
}

function reconstructEntityRows(
  baseRows: unknown[][] | undefined,
  deltaRows: unknown[][] | undefined,
  removedIds: number[] | undefined,
  trimTail?: (row: unknown[]) => void,
  tileOrder = false
): unknown[][] {
  if (Array.isArray(baseRows) && Array.isArray(deltaRows)) {
    const patched = patchOrderedRows(baseRows, deltaRows, removedIds, trimTail, tileOrder);
    if (patched) return patched;
  }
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
        byId.set(id, patchRow(base, entry[1], trimTail));
      } else {
        byId.set(id, entry);
      }
    }
  }
  // Crystal tiles use numeric order even after insertions. Entity lists
  // instead preserve survivor order and append new IDs.
  const rows = Array.from(byId.values());
  if (tileOrder) rows.sort((a, b) => (a[0] as number) - (b[0] as number));
  return rows;
}

function trimUnitOptionalTail(row: unknown[]): void {
  while (row.length > 33 && row[row.length - 1] == null) {
    row.pop();
  }
}

function trimBuildingOptionalTail(row: unknown[]): void {
  const baseLen = row[1] === 'launchpad' ? 32 : 28;
  if (row.length === baseLen + 1 && row[baseLen] == null) {
    row.pop();
  }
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
      const tiles = reconstructEntityRows(bc.tiles, dc.tiles, dc.removedTiles, undefined, true) as number[][];
      crystals = {
        version: dc.version ?? bc.version,
        tiles,
        seepReserves: dc.seepReserves !== undefined ? dc.seepReserves : bc.seepReserves,
      };
    }
  }

  const baseExt = baseSnap as NetSnapshot & NetFactionSnapshotFields & NetCampaignSnapshotFields;
  const fullRebuilt: NetSnapshot & NetFactionSnapshotFields & NetCampaignSnapshotFields = {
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
    units: reconstructEntityRows(baseSnap.units, deltaSnap.units, deltaSnap.removedUnits, trimUnitOptionalTail),
    buildings: reconstructEntityRows(
      baseSnap.buildings,
      deltaSnap.buildings,
      deltaSnap.removedBuildings,
      trimBuildingOptionalTail
    ),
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
    structuralBreakups: deltaSnap.structuralBreakups ?? baseSnap.structuralBreakups,
    reconZones: deltaSnap.reconZones !== undefined ? deltaSnap.reconZones : baseSnap.reconZones,
    visionReveals: deltaSnap.visionReveals !== undefined ? deltaSnap.visionReveals : baseSnap.visionReveals,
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
    legends: deltaSnap.legends !== undefined ? deltaSnap.legends : baseSnap.legends,
    relics: deltaSnap.relics !== undefined ? deltaSnap.relics : baseSnap.relics,
    caches: deltaSnap.caches !== undefined ? deltaSnap.caches : baseSnap.caches,
    worldMechanics: deltaSnap.worldMechanics !== undefined ? deltaSnap.worldMechanics : baseSnap.worldMechanics,
    disasters: deltaSnap.disasters !== undefined ? deltaSnap.disasters : baseSnap.disasters,
    sleepers: deltaSnap.sleepers !== undefined ? deltaSnap.sleepers : baseSnap.sleepers,
    hazards: deltaSnap.hazards !== undefined ? deltaSnap.hazards : baseSnap.hazards,
    strategy: deltaSnap.strategy !== undefined ? deltaSnap.strategy : baseSnap.strategy,
    waveSurvival: deltaSnap.waveSurvival !== undefined ? deltaSnap.waveSurvival : baseSnap.waveSurvival,
    ...(deltaSnap.slagPools !== undefined
      ? { slagPools: deltaSnap.slagPools }
      : baseExt.slagPools !== undefined
        ? { slagPools: baseExt.slagPools }
        : {}),
    ...(deltaSnap.photonicLinks !== undefined
      ? { photonicLinks: deltaSnap.photonicLinks }
      : baseExt.photonicLinks !== undefined
        ? { photonicLinks: baseExt.photonicLinks }
        : {}),
    ...(deltaSnap.scrapCrates !== undefined
      ? { scrapCrates: deltaSnap.scrapCrates }
      : baseExt.scrapCrates !== undefined
        ? { scrapCrates: baseExt.scrapCrates }
        : {}),
    ...(deltaSnap.craterMines !== undefined
      ? { craterMines: deltaSnap.craterMines }
      : baseExt.craterMines !== undefined
        ? { craterMines: baseExt.craterMines }
        : {}),
    ...(deltaSnap.campaign !== undefined
      ? deltaSnap.campaign !== null
        ? { campaign: deltaSnap.campaign }
        : {}
      : baseExt.campaign !== undefined
        ? { campaign: baseExt.campaign }
        : {}),
    events: deltaSnap.events || [],
  };
  return fullRebuilt;
}

const r1 = (n: number | undefined): number => Math.round((n || 0) * 10) / 10;
const r2 = (n: number | undefined): number => Math.round((n || 0) * 100) / 100;

function packUnitStatus(u: SimUnitState, defaultPopCost: number | undefined): Record<string, unknown> | null {
  let fields: Record<string, unknown> | null = null;
  const support = copySupportState(u);
  if (support) (fields ??= {}).support = support;
  if ((u.maxShieldHp ?? 0) > 0) {
    (fields ??= {}).sh = r1(u.shieldHp ?? 0);
    fields.msh = r1(u.maxShieldHp);
  }
  if ((u.shieldRegenDelay ?? 0) > 0) (fields ??= {}).srd = r1(u.shieldRegenDelay);
  if (u.takingRad) (fields ??= {}).rad = 1;
  if ((u.scrapTier ?? 0) > 0) (fields ??= {}).st = u.scrapTier;
  if ((u.corrosionStacks ?? 0) > 0) (fields ??= {}).cs = u.corrosionStacks;
  if ((u.corrosionTimer ?? 0) > 0) (fields ??= {}).ct = r1(u.corrosionTimer);
  if (u.anchored) (fields ??= {}).an = 1;
  if (u.anchorTarget) (fields ??= {}).at = 1;
  if ((u.anchorProgress ?? 0) > 0) (fields ??= {}).ap = r2(u.anchorProgress);
  if (u.cloaked) (fields ??= {}).cl = 1;
  if (u.stealthed) (fields ??= {}).sl = 1;
  if ((u.cloakTimer ?? 0) > 0) (fields ??= {}).clk = r1(u.cloakTimer);
  if ((u.firingRevealTimer ?? 0) > 0) (fields ??= {}).fr = r1(u.firingRevealTimer);
  if ((u.exposedTimer ?? 0) > 0) (fields ??= {}).ex = r1(u.exposedTimer);
  if ((u.leapCooldown ?? 0) > 0) (fields ??= {}).lc = r1(u.leapCooldown);
  if ((u.harpoonCooldown ?? 0) > 0) (fields ??= {}).hc = r1(u.harpoonCooldown);
  if ((u.harpoonedTimer ?? 0) > 0) (fields ??= {}).ht = r1(u.harpoonedTimer);
  if (typeof u.harpoonedById === 'number' && Number.isFinite(u.harpoonedById)) (fields ??= {}).hb = u.harpoonedById;
  if ((u.bountyTimer ?? 0) > 0) (fields ??= {}).bt = r1(u.bountyTimer);
  if ((u.thermalMarkTimer ?? 0) > 0) (fields ??= {}).tm = r1(u.thermalMarkTimer);
  if ((u.preyMarkTimer ?? 0) > 0) (fields ??= {}).pm = r1(u.preyMarkTimer);
  if ((u.burnTimer ?? 0) > 0) (fields ??= {}).br = r1(u.burnTimer);
  if ((u.burnDps ?? 0) > 0) (fields ??= {}).bd = r1(u.burnDps);
  if (typeof u.morphTargetType === 'string' && u.morphTargetType) (fields ??= {}).mt = u.morphTargetType;
  if ((u.morphProgress ?? 0) > 0) (fields ??= {}).mp = r2(u.morphProgress);
  if (typeof u.packedBuildingType === 'string' && u.packedBuildingType) (fields ??= {}).pb = u.packedBuildingType;
  if ((u.mirageDecoyCooldown ?? 0) > 0) (fields ??= {}).mdc = r1(u.mirageDecoyCooldown);
  if (u.isDecoy) (fields ??= {}).dc = 1;
  if ((u.decoyTimer ?? 0) > 0) (fields ??= {}).dt = r1(u.decoyTimer);
  if (typeof u.decoyOwnerId === 'number' && Number.isFinite(u.decoyOwnerId)) (fields ??= {}).do = u.decoyOwnerId;
  if (u.isBroodling) (fields ??= {}).brdl = 1;
  if ((u.broodlingTimer ?? 0) > 0) (fields ??= {}).brdt = r1(u.broodlingTimer);
  if (u.canCrossWater) (fields ??= {}).cw = 1;
  if ((u.vetXp ?? 0) > 0) (fields ??= {}).vxp = Math.round(u.vetXp ?? 0);
  if (u.popCost != null && u.popCost !== defaultPopCost) (fields ??= {}).pc = u.popCost;
  return fields;
}

function packUnitRows(live: SimUnitState[]): unknown[][] {
  const units: unknown[][] = [];
  for (let i = 0; i < live.length; i++) {
    const u = live[i];
    if (!u || u.hp <= 0) continue;
    const wps = serializeWaypoints(u.waypoints, true);
    const def = UNITS[u.type];
    const fields = packUnitStatus(u, def?.popCost);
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
      u.type === 'mcv' || def?.isMcv ? u.yardTier || 1 : null,
      u.stance || 'aggressive',
      u.moveGoal ? [r1(u.moveGoal.x), r1(u.moveGoal.z)] : null,
      typeof u.attackTargetId === 'number' ? u.attackTargetId : null,
      typeof u._engagedTargetId === 'number' ? u._engagedTargetId : null,
      u.pathBlocked ? (u.pathBlockedReason === 'no_path' ? 2 : 1) : (u.stuckTimer || 0) >= 1.5 ? 1 : 0,
      u._lastArrivedTick ?? -1,
      u.harvestAnchor ? [u.harvestAnchor.tx, u.harvestAnchor.tz] : null,
      // Reserve column 33 in the literal. Airlift always occupies 34,
      // including the case with a null status between the two.
      fields,
    ];
    const airlift = u.type === 'dropship' || u.boardTargetId != null ? packAirlift(u) : undefined;
    if (airlift) row.push(airlift);
    else if (!fields) row.pop();
    units.push(row);
  }

  return units;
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
    const p = payload && typeof payload === 'object' ? payload : {};
    if (CAMPAIGN_NET_COMMANDS.has(cmd)) {
      if (this.teams[team]?.defeated && !isCampaignRetryOrRestartCommand(cmd)) return { code: 'TEAM_DEFEATED' };
      return getCampaignScenarioCommandFailure(this, team, cmd, p);
    }
    if (this.teams[team]?.defeated) return { code: 'TEAM_DEFEATED' };
    const campaignFail = getCampaignNetCommandFailureReason(this as unknown as CampaignRosterSimLike, team, cmd, p);
    if (campaignFail) return campaignFail;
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
      case 'upgradeSilo': {
        if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
        const bId = p.buildingId ?? p.id;
        const silo = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
        if (!silo || silo.hp <= 0 || silo.team !== team || (silo.type !== 'silo' && silo.type !== 'alloysilo')) {
          return { code: 'BUILDING_NOT_FOUND' };
        }
        if ((silo.yardTier || 1) >= 2) return { code: 'ALREADY_MAX_TIER' };
        if (silo.upgradingTier) return { code: 'ALREADY_QUEUED' };
        return null;
      }
      case 'upgradeFacility': {
        if (this.tacticalGauntlet?.active) return { code: 'ZERO_BASE_MODE' };
        const fac = findOwnFacilityBuilding(this, team, p.buildingId ?? p.id);
        if (!fac || (fac.buildProgress ?? 1.0) < 1.0 || fac.packing) {
          return { code: 'BUILDING_NOT_FOUND' };
        }
        const curTier = clamp(fac.yardTier || 1, 1, 3);
        if (curTier >= 3) return { code: 'ALREADY_MAX_TIER' };
        if (fac.upgradingTier) return { code: 'ALREADY_QUEUED' };
        const spec = FACILITY_TIERS[fac.type as FacilityType][curTier + 1];
        if (!spec) return { code: 'ALREADY_MAX_TIER' };
        if (!this.hasPrereqs(team, spec.prereq)) {
          return { code: 'MISSING_PREREQ', missing: this._missingPrereqs(team, spec.prereq) };
        }
        return this._fundsFailure(team, spec.cost, spec.alloyCost);
      }
      case 'cancelFacilityUpgrade': {
        const fac = findOwnFacilityBuilding(this, team, p.buildingId ?? p.id);
        if (!fac) return { code: 'BUILDING_NOT_FOUND' };
        if (!(fac.upgradingTier > 0)) return { code: 'REJECTED' };
        return null;
      }
      case 'move': {
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids)) return { code: 'NOT_YOUR_UNIT' };
        if (!extractFiniteCoords(p)) return { code: 'INVALID_COORDS' };
        return null;
      }
      case 'loadDropship':
      case 'unloadDropship': {
        const ship = typeof p.dropshipId === 'number' ? this.unitById.get(p.dropshipId) : undefined;
        if (!ship || ship.hp <= 0 || ship.team !== team || ship.type !== 'dropship') return { code: 'NOT_YOUR_UNIT' };
        if (cmd === 'loadDropship') {
          if (!hasOwnLivingUnit(this, team, p.unitIds)) return { code: 'NOT_YOUR_UNIT' };
          if (!readyToLoad(ship)) return { code: 'REJECTED' };
        } else {
          const point = extractFiniteCoords(p);
          if (!point || !inDropshipRange(ship, point.wx, point.wz)) return { code: 'INVALID_COORDS' };
          if (!ship.passengerCount || ship.empTimer > 0) return { code: 'REJECTED' };
        }
        return null;
      }
      case 'decommissionLeviathan':
        return typeof p.unitId === 'number' && canDecommissionLeviathan(this, team, p.unitId)
          ? null
          : { code: 'REJECTED' };
      case 'legend':
        return this.legends.canAct(team, p) ? null : { code: 'REJECTED' };
      case 'sacrificeCore':
        return coreDelayAllowed(this, team, p) ? null : { code: 'REJECTED' };
      case 'stop':
      case 'setStance':
      case 'pickupRelic':
      case 'dropRelic':
      case 'garrison': {
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids)) return { code: 'NOT_YOUR_UNIT' };
        return null;
      }
      case 'attackTarget': {
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids)) return { code: 'NOT_YOUR_UNIT' };
        const targetId = p.targetId ?? p.id;
        if (typeof targetId !== 'number' && typeof targetId !== 'string') return { code: 'NO_TARGET' };
        return null;
      }
      case 'sellBuilding':
      case 'repairBuilding': {
        const bId = p.buildingId ?? p.id;
        const b = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
        if (!b || b.hp <= 0 || b.team !== team) return { code: 'BUILDING_NOT_FOUND' };
        if (cmd === 'repairBuilding' && !p.togglePower && b.type === 'wonder' && !availableWonderSapper(this, team, b))
          return { code: 'REJECTED' };
        return null;
      }
      case 'setRally': {
        if (!extractFiniteCoords(p)) return { code: 'INVALID_COORDS' };
        const ids = extractBuildingIds(p);
        const hasOwn = ids.some((id) => {
          const b = typeof id === 'number' ? this.buildingById.get(id) : undefined;
          return Boolean(b && b.hp > 0 && b.team === team);
        });
        if (!hasOwn) return { code: 'BUILDING_NOT_FOUND' };
        return null;
      }
      case 'toggleAnchor': {
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids ?? p.unitId ?? p.id)) return { code: 'NOT_YOUR_UNIT' };
        return null;
      }
      case 'morphUnit': {
        const morphType = p.morphType ?? p.targetType ?? p.type;
        if (typeof morphType !== 'string' || !VALID_MORPH_TARGETS.has(morphType)) return { code: 'UNKNOWN_TYPE' };
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids ?? p.unitId ?? p.id)) return { code: 'NOT_YOUR_UNIT' };
        return null;
      }
      case 'packFacility': {
        const bId = p.buildingId ?? p.id;
        const b = typeof bId === 'number' ? this.buildingById.get(bId) : undefined;
        if (!b || b.hp <= 0 || b.team !== team || (b.type !== 'factory' && b.type !== 'droidbay')) {
          return { code: 'BUILDING_NOT_FOUND' };
        }
        return null;
      }
      case 'deployTrailer': {
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids ?? p.unitId ?? p.id)) return { code: 'NOT_YOUR_UNIT' };
        return null;
      }
      case 'harpoonTarget': {
        if (typeof p.targetId !== 'number' || !Number.isFinite(p.targetId)) return { code: 'NO_TARGET' };
        if (!hasOwnLivingUnit(this, team, p.unitIds ?? p.ids ?? p.rigId ?? p.unitId)) {
          return { code: 'NOT_YOUR_UNIT' };
        }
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
    if (this.teams[team]?.defeated && !(this.campaignRuntime && isCampaignRetryOrRestartCommand(cmd))) return false;
    const p = payload && typeof payload === 'object' ? payload : {};
    if (getCampaignNetCommandFailureReason(this as unknown as CampaignRosterSimLike, team, cmd, p) !== null) {
      return false;
    }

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
          if (
            !ids.some((id) => {
              const u = this.unitById.get(id)!;
              return inDropshipRange(u, ax, az) && (bx == null || bz == null || inDropshipRange(u, bx, bz));
            })
          )
            return false;
          this.issuePatrol(ids, ax, az, bx, bz, { queue: Boolean(p.queue) });
        } else {
          if (!ids.some((id) => inDropshipRange(this.unitById.get(id)!, wx, wz))) return false;
          this.issueMove(ids, wx, wz, { attackMove: Boolean(p.attackMove), queue: Boolean(p.queue) });
        }
        return true;
      }

      case 'attackTarget': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        const targetId = p.targetId ?? p.id;
        if (ids.length === 0 || (typeof targetId !== 'number' && typeof targetId !== 'string')) return false;
        const drone = typeof targetId === 'number' ? this.repairDroneById.get(targetId) : null;
        if (
          drone?.ownerUnitId != null &&
          (!canTargetHeavyDrone(this, team, drone) || !ids.some((id) => this.unitById.get(id)?.weapon?.canHitAir))
        )
          return false;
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
        const tile = resolvePayloadTile(this, p);
        if (!tile) return false;
        this.issueHarvest(ids, tile.tx, tile.tz, { queue });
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
        const coords = extractFiniteCoords(p);
        if (!coords) return false;
        const ids = extractBuildingIds(p);
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          const b = ownBuilding(ids[i]);
          if (b && this.setRallyPoint(b.id, coords.wx, coords.wz)) {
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
        const b = findTeamYardBuilding(this, team, ownBuilding, p.buildingId ?? p.id);
        if (!b) return false;
        return this.upgradeYard(team, b.id);
      }

      case 'cancelYardUpgrade': {
        const b = findTeamYardBuilding(this, team, ownBuilding, p.buildingId ?? p.id);
        if (!b) return false;
        return this.cancelYardUpgrade(team, b.id);
      }

      case 'upgradeSilo': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || (b.type !== 'silo' && b.type !== 'alloysilo')) return false;
        return this.upgradeSilo(team, b.id);
      }

      case 'cancelSiloUpgrade': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || (b.type !== 'silo' && b.type !== 'alloysilo')) return false;
        return this.cancelSiloUpgrade(team, b.id);
      }

      case 'upgradeFacility': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || (b.type !== 'refinery' && b.type !== 'extractor')) return false;
        return this.upgradeFacility(team, b.id);
      }

      case 'cancelFacilityUpgrade': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || (b.type !== 'refinery' && b.type !== 'extractor')) return false;
        return this.cancelFacilityUpgrade(team, b.id);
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
        const tile = resolvePayloadTile(this, p);
        if (!tile) return false;
        return this.issueSalvage(ids, tile.tx, tile.tz, { queue });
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
        const repairing = this.repairBuilding(team, b.id);
        return b.type !== 'wonder' || repairing;
      }

      case 'setStance': {
        const ids = ownUnitIds(p.unitIds ?? p.ids);
        if (ids.length === 0 || typeof p.stance !== 'string' || !p.stance) return false;
        return this.setUnitStance(ids, p.stance);
      }

      case 'pickupRelic': {
        const ids = ownUnitIds(p.unitIds ?? p.ids).filter((id) => {
          const type = this.unitById.get(id)?.type;
          return type !== 'logistics' && type !== 'leviathan';
        });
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
          if (this.unitById.get(ids[i])?.type !== 'leviathan' && this.relics.dropFromCarrier(ids[i], 'manual'))
            dropped = true;
        }
        return dropped;
      }

      case 'decommissionLeviathan':
        return (
          typeof p.unitId === 'number' && Number.isSafeInteger(p.unitId) && this.decommissionLeviathan(team, p.unitId)
        );
      case 'legend':
        return this.legends.act(team, p);
      case 'sacrificeCore':
        return executeCoreDelay(this, team, p);

      case 'loadDropship':
        return typeof p.dropshipId === 'number' && this.loadDropship(team, ownUnitIds(p.unitIds), p.dropshipId);

      case 'unloadDropship': {
        const point = extractFiniteCoords(p);
        return (
          typeof p.dropshipId === 'number' && !!point && this.unloadDropship(team, p.dropshipId, point.wx, point.wz)
        );
      }

      case 'garrison': {
        const ids = ownUnitIds(p.unitIds ?? p.ids).filter((id) => !this.legends.special(id));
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
        const coords = extractFiniteCoords(p);
        if (!coords || !this.worldMechanics) return false;
        return Boolean(this.worldMechanics.triggerDropPod(team, coords.wx, coords.wz));
      }

      case 'triggerDropBunker': {
        const coords = extractFiniteCoords(p);
        if (!coords || !this.relics) return false;
        return Boolean(this.relics.triggerDropBunker(team, coords.wx, coords.wz));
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
        // targetId is validated as a finite numeric id; the kind is optional.
        const targetId = p.targetId;
        if (typeof targetId !== 'number' || !Number.isFinite(targetId)) return false;
        const kind =
          p.targetKind === 'unit' || p.targetKind === 'wreck' || p.targetKind === 'hulk' ? p.targetKind : undefined;
        const rig = selectOwnTowRig(
          this,
          ownUnitIds(p.unitIds ?? p.ids ?? (p.rigId != null ? [p.rigId] : [])),
          (u) => u.towingTargetId == null
        );
        if (!rig || !this.strategy) return false;
        if (this.strategy.towTarget(rig, kind ? { id: targetId, kind } : targetId)) return true;
        // Out of tow range: human teams' rigs drive over to a target the team can see and latch on arrival.
        return Boolean(this.strategy.orderTowFetch?.(rig, { id: targetId, kind }));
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

      case 'toggleAnchor': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.unitId != null || p.id != null ? [p.unitId ?? p.id] : []));
        if (ids.length === 0) return false;
        const host = this as unknown as FactionNetSimHost;
        if (typeof host.toggleSiegeAnchor === 'function') {
          return Boolean(host.toggleSiegeAnchor(team, ids));
        }
        return toggleSiegeAnchor(this as unknown as FactionMechanicsSimLike, team, ids);
      }

      case 'morphUnit': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.unitId != null || p.id != null ? [p.unitId ?? p.id] : []));
        const morphType = p.morphType ?? p.targetType ?? p.type;
        if (ids.length === 0 || typeof morphType !== 'string' || !VALID_MORPH_TARGETS.has(morphType)) return false;
        const host = this as unknown as FactionNetSimHost;
        if (typeof host.startChitinMorph === 'function') {
          return Boolean(host.startChitinMorph(team, ids, morphType));
        }
        return startChitinMorph(this as unknown as FactionMechanicsSimLike, team, ids, morphType);
      }

      case 'packFacility': {
        const b = ownBuilding(p.buildingId ?? p.id);
        if (!b || (b.type !== 'factory' && b.type !== 'droidbay')) return false;
        const host = this as unknown as FactionNetSimHost;
        if (typeof host.packRustbornFacility === 'function') {
          return Boolean(host.packRustbornFacility(team, b.id));
        }
        return packRustbornFacility(this as unknown as FactionMechanicsSimLike, team, b.id);
      }

      case 'deployTrailer': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.unitId != null || p.id != null ? [p.unitId ?? p.id] : []));
        if (ids.length === 0) return false;
        const host = this as unknown as FactionNetSimHost;
        let any = false;
        for (let i = 0; i < ids.length; i++) {
          const deployed =
            typeof host.deployRustbornTrailer === 'function'
              ? host.deployRustbornTrailer(team, ids[i])
              : deployRustbornTrailer(this as unknown as FactionMechanicsSimLike, team, ids[i]);
          if (deployed) any = true;
        }
        return any;
      }

      case 'harpoonTarget': {
        const targetId = p.targetId;
        if (typeof targetId !== 'number' || !Number.isFinite(targetId)) return false;
        const targetUnit = this.unitById.get(targetId);
        if (!targetUnit || targetUnit.hp <= 0 || !this.isEnemyTeam(team, targetUnit.team)) return false;
        const rig = selectOwnTowRig(
          this,
          ownUnitIds(p.unitIds ?? p.ids ?? (p.rigId != null ? [p.rigId] : p.unitId != null ? [p.unitId] : [])),
          (u) => (u.harpoonCooldown ?? 0) <= 0
        );
        if (!rig) return false;
        const strat = this.strategy as { harpoonTarget?: (rigUnit: SimUnitState, target: number) => boolean } | null;
        if (typeof strat?.harpoonTarget === 'function') {
          return Boolean(strat.harpoonTarget(rig, targetId));
        }
        const host = this as unknown as FactionNetSimHost;
        if (typeof host.fireRustbornHarpoon === 'function') {
          return Boolean(
            host.fireRustbornHarpoon(rig as unknown as FactionUnitLike, targetUnit as unknown as FactionUnitLike)
          );
        }
        return fireRustbornHarpoon(
          this as unknown as FactionMechanicsSimLike,
          rig as unknown as FactionUnitLike,
          targetUnit as unknown as FactionUnitLike
        );
      }

      case 'campaign_accept_side_job': {
        const rt = this.campaignRuntime;
        if (this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        const sanitized = sanitizeCampaignCommandPayload('campaign_accept_side_job', p);
        if (!sanitized.ok) return false;
        const sideJobId = sanitized.payload.sideJobId as string;
        const unitId = sanitized.payload.unitId as number | undefined;
        if (unitId !== undefined) {
          const u = this.unitById.get(unitId);
          if (!u || u.hp <= 0 || u.team !== team) return false;
        }
        return rt.acceptSideJob(sideJobId, unitId);
      }

      case 'campaign_abandon_side_job': {
        const rt = this.campaignRuntime;
        if (this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        const sanitized = sanitizeCampaignCommandPayload('campaign_abandon_side_job', p);
        if (!sanitized.ok) return false;
        return rt.abandonSideJob(
          sanitized.payload.sideJobId as string,
          sanitized.payload.reason as CampaignSideJobAbandonReason
        );
      }

      case 'campaign_retry_checkpoint': {
        const rt = this.campaignRuntime;
        if (this.isNetClient || this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        const sanitized = sanitizeCampaignCommandPayload('campaign_retry_checkpoint', p);
        if (!sanitized.ok) return false;
        if (rt.getState().committedIrreversibleEventIds.includes(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID)) return false;
        const ok = rt.retryFromCheckpoint(sanitized.payload.checkpointId as string | undefined, this);
        if (ok && this.teams[team]) {
          this.teams[team].defeated = false;
          this.teams[team].surrendered = false;
        }
        return ok;
      }

      case 'campaign_restart_mission': {
        const rt = this.campaignRuntime;
        if (this.isNetClient || this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        rt.cleanRestart({ clearPaidRewards: false }, this);
        if (this.teams[team]) {
          this.teams[team].defeated = false;
          this.teams[team].surrendered = false;
        }
        return true;
      }

      case 'campaign_set_briefing_pause': {
        const rt = this.campaignRuntime;
        if (this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        const sanitized = sanitizeCampaignCommandPayload('campaign_set_briefing_pause', p);
        if (!sanitized.ok) return false;
        rt.setBriefingPaused(sanitized.payload.paused as boolean, sanitized.payload.reason as string);
        return true;
      }

      case 'campaign_select_lift_choice': {
        const rt = this.campaignRuntime;
        if (this.gameMode !== 'skirmish' || !rt || team !== rt.playerTeam) return false;
        const sanitized = sanitizeCampaignCommandPayload('campaign_select_lift_choice', p);
        if (!sanitized.ok) return false;
        const optionId = sanitized.payload.optionId as string;
        const resolved = findCampaignLiftOption(rt.definition.commandId, optionId);
        if (!resolved) return false;
        if (rt.getState().flags.lift_choice_committed === true) return false;
        rt.setFlag('chosen_lift_option_id', resolved.optionId);
        if (sanitized.payload.commit === true) {
          rt.setFlag('lift_choice_committed', true);
          rt.commitIrreversibleEvent(CAMPAIGN_LAST_LIFT_DOCKED_EVENT_ID);
          rt.bus.publish(
            'order.lift_selected',
            {
              endingId: CAMPAIGN_ENDING_ID,
              commandId: rt.definition.commandId,
              optionId: resolved.optionId,
              roadName: resolved.roadName,
            },
            { simTick: rt.simTick, simSec: rt.simSec }
          );
        }
        return true;
      }

      default:
        return false;
    }
  },

  packNetSnapshot(this: Simulation, lastEventSeq: number | boolean = 0, baseline?: NetSnapshot | null): NetSnapshot {
    const minEventSeq = typeof lastEventSeq === 'number' && Number.isFinite(lastEventSeq) ? lastEventSeq : 0;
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
      upkeepPerMinute: t.upkeepPerMinute,
      upkeepShortfallSec: t.upkeepShortfallSec,
      vtxRelayIncome: r1(t.vtxRelayIncome),
      storageCap: t.storageCap,
      alloyStorageCap: t.alloyStorageCap || BASE_ALLOY_STORAGE,
      rawVtx: r1(t.rawVtx),
      rawVtxCap: Math.round(t.rawVtxCap || 0),
      vtxProcessCap: r1(t.vtxProcessCap),
      vtxProcessRate: r1(t.vtxProcessRate),
      vtxPurityMult: r2(t.vtxPurityMult ?? 1.0),
      rawScrap: r1(t.rawScrap),
      rawScrapCap: Math.round(t.rawScrapCap || 0),
      scrapProcessCap: r1(t.scrapProcessCap),
      scrapProcessRate: r1(t.scrapProcessRate),
      scrapPurityMult: r2(t.scrapPurityMult ?? 1.0),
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
          ...(q.commandCoreId != null ? { commandCoreId: q.commandCoreId, cost: q.cost, alloyCost: q.alloyCost } : {}),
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

    const units = packUnitRows(this.units);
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
      const bRow: unknown[] = [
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
      ];
      if (b.type === 'launchpad') {
        bRow.push(b.flightCount || 0, r2(b.catchCarriageY ?? 2.2), r2(b.catchArmClose ?? 0.25), b.missionPhase || '');
      }
      // Faction status follows the optional launchpad columns at index 28 or 32.
      let bfm: Record<string, unknown> | undefined;
      if ((b.furnaceStacks ?? 0) > 0) (bfm ??= {}).fs = b.furnaceStacks;
      if ((b.harmonicTier ?? 0) > 0) (bfm ??= {}).ht = b.harmonicTier;
      if ((b.siphonPower ?? 0) > 0) (bfm ??= {}).sp = Math.round(b.siphonPower ?? 0);
      if ((b.freezeTimer ?? 0) > 0) (bfm ??= {}).ft = r1(b.freezeTimer);
      if ((b.armorFractureTimer ?? 0) > 0) (bfm ??= {}).af = r1(b.armorFractureTimer);
      if (bfm) bRow.push(bfm);
      buildings.push(bRow);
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
        r2(s.timer),
        r2(s.launchX ?? s.x),
        r2(s.launchY ?? s.y),
        r2(s.launchZ ?? s.z),
        r2(s.targetY ?? s.y),
        s.launcherIsBuilding ? 1 : 0,
        r2(s.attackDuration ?? 0.65),
      ]);
    }

    const repairDrones: unknown[][] = [];
    for (let i = 0; i < this.repairDrones.length; i++) {
      const d = this.repairDrones[i];
      if (!d || d.hp <= 0) continue;
      const row = [d.id, d.team, d.depotId, ...packCommonRepairDroneFields(d, r2)];
      if (d.ownerUnitId != null || d.recentHullDamage?.length || d.empTimer) {
        row[7] = d.hp;
        row.push(droneStatus(d));
      }
      repairDrones.push(row);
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
        ...packCommonRepairDroneFields(d, r2),
        r2(d.orbitSeed),
        ...(d.recentHullDamage?.length ? [d.recentHullDamage.slice()] : []),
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
      ...(sf.hulkPieceId != null ? [sf.hulkPieceId] : []),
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
    const structuralBreakups = this.structuralBreakups.map((b) => ({ ...b }));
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
    const visionReveals = (this.visionReveals || []).map((vr) => ({
      team: vr.team,
      x: r1(vr.x),
      z: r1(vr.z),
      radiusTiles: vr.radiusTiles,
      timer: r1(vr.timer),
      ...(vr.kind ? { kind: vr.kind } : {}),
    }));

    const events = unacknowledgedEvents(this._netEvents, minEventSeq);

    const fSim = this as unknown as FactionNetSimHost;
    const slagPools: unknown[][] = Array.isArray(fSim.slagPools)
      ? fSim.slagPools.map((sp) => [
          sp.id,
          sp.team,
          r2(sp.x),
          r2(sp.z),
          r2(sp.radius),
          r1(sp.life),
          r1(sp.maxLife),
          r1(sp.dps),
          r2(sp.slowMult),
        ])
      : [];
    const photonicLinks: unknown[][] = Array.isArray(fSim.photonicLinks)
      ? fSim.photonicLinks.map((pl) => [
          pl.team,
          pl.fromId,
          pl.toId,
          r2(pl.x0),
          r2(pl.y0),
          r2(pl.z0),
          r2(pl.x1),
          r2(pl.y1),
          r2(pl.z1),
          pl.tier,
        ])
      : [];
    const scrapCrates: unknown[][] = Array.isArray(fSim.scrapCrates)
      ? fSim.scrapCrates.map((sc) => [
          sc.id,
          r2(sc.x),
          r2(sc.y),
          r2(sc.z),
          Math.round(sc.amount),
          r1(sc.life),
          r1(sc.maxLife),
        ])
      : [];
    const craterMines: unknown[][] = Array.isArray(fSim.craterMines)
      ? fSim.craterMines.map((cm) => [
          cm.id,
          cm.team,
          r2(cm.x),
          r2(cm.z),
          r2(cm.radius),
          Math.round(cm.damage),
          r1(cm.life),
          r1(cm.maxLife),
        ])
      : [];

    const mapgenVersion = this.map?.mapgenVersion ?? MAPGEN_VERSION;
    const campaign = captureSimCampaignState(this as unknown as CampaignCheckpointSimLike, { includeLogs: false });
    const validBaseline =
      baseline &&
      typeof baseline === 'object' &&
      !(baseline as NetDeltaSnapshot).delta &&
      baseline.mapgenVersion === mapgenVersion;
    const crystals = this.crystalSim?.packNet?.(validBaseline ? baseline.crystals?.tiles : undefined) || null;

    if (!validBaseline) {
      const fullSnap: NetSnapshot & NetFactionSnapshotFields & NetCampaignSnapshotFields = {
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
        structuralBreakups,
        reconZones,
        visionReveals,
        dayNight: this.dayNight
          ? {
              enabled: this.dayNight.enabled,
              timeOfDay: r2(this.dayNight.timeOfDay),
              cycleDurationSec: this.dayNight.cycleDurationSec,
              forceNight: Boolean(this.dayNight.forceNight),
            }
          : null,
        weather: this.weather ? { ...this.weather } : null,
        ...packModeConfigFields(this),
        monolithSiege: packVersionedSubsystem(this.monolithSiege as NetVersionedSubsystem),
        nomadic: packVersionedSubsystem(this.nomadic as NetVersionedSubsystem),
        doomsday: packVersionedSubsystem(this.doomsday as NetVersionedSubsystem),
        tacticalGauntlet: packVersionedSubsystem(this.tacticalGauntlet as NetVersionedSubsystem),
        legends: this.legends.serialize(),
        relics: packVersionedSubsystem(this.relics as NetVersionedSubsystem),
        caches: packVersionedSubsystem(this.caches as NetVersionedSubsystem),
        worldMechanics: packVersionedSubsystem(this.worldMechanics as NetVersionedSubsystem),
        disasters: packVersionedSubsystem(this.disasters as NetVersionedSubsystem),
        sleepers: packVersionedSubsystem(this.sleepers as NetVersionedSubsystem),
        hazards: packVersionedSubsystem(this.hazards as NetVersionedSubsystem),
        strategy: packVersionedSubsystem(this.strategy as NetVersionedSubsystem),
        waveSurvival: this.waveSurvival ? packVersionedSubsystem(this.waveSurvival as NetVersionedSubsystem) : null,
        slagPools,
        photonicLinks,
        scrapCrates,
        craterMines,
        ...(campaign ? { campaign } : {}),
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
    if (!deepEqualJson(structuralBreakups, baseline.structuralBreakups))
      deltaSnap.structuralBreakups = structuralBreakups;
    if (!deepEqualJson(reconZones, baseline.reconZones)) deltaSnap.reconZones = reconZones;
    if (!deepEqualJson(visionReveals, baseline.visionReveals ?? [])) deltaSnap.visionReveals = visionReveals;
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

    if (this.legends.active || baseline.legends) deltaSnap.legends = this.legends.serialize();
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

    const baseExt = baseline as NetSnapshot & NetFactionSnapshotFields & NetCampaignSnapshotFields;
    if (!deepEqualJson(slagPools, baseExt.slagPools ?? [])) deltaSnap.slagPools = slagPools;
    if (!deepEqualJson(photonicLinks, baseExt.photonicLinks ?? [])) deltaSnap.photonicLinks = photonicLinks;
    if (!deepEqualJson(scrapCrates, baseExt.scrapCrates ?? [])) deltaSnap.scrapCrates = scrapCrates;
    if (!deepEqualJson(craterMines, baseExt.craterMines ?? [])) deltaSnap.craterMines = craterMines;
    if (!deepEqualJson(campaign, baseExt.campaign ?? null)) deltaSnap.campaign = campaign;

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
    const recoilDecay = Math.exp(-stepDt * RECOIL_DECAY);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      snapshotUnitPrevPose(u);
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
      u.recoil *= recoilDecay;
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

    interpolateDroneList(
      this.repairDrones,
      idx0?.repairDrones,
      idx1?.repairDrones,
      3,
      hasJitterPair,
      bufferFrac,
      stepDt,
      alpha
    );
    interpolateDroneList(
      this.unitRepairDrones,
      idx0?.unitRepairDrones,
      idx1?.unitRepairDrones,
      5,
      hasJitterPair,
      bufferFrac,
      stepDt,
      alpha
    );

    // Advance client-side visual projectiles synced via `proj` net events (purely visual, no damage)
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!p) continue;
      p.prevX = p.x;
      p.prevY = p.y;
      p.prevZ = p.z;
      advanceProjectileTrajectory(this, p, stepDt);
      if (p.progress >= 1.0) {
        if (p.type !== 'artillery' && p.type !== 'mortar' && p.type !== 'shell' && p.type !== 'missile') {
          this.pushEffect({
            type:
              p.type === 'emp'
                ? 'emp_zap'
                : p.type === 'chem'
                  ? 'chem_splash'
                  : p.type === 'flame'
                    ? 'flame_burst'
                    : 'impact',
            toxic: p.type === 'chem',
            projectile: p.attackerType,
            team: p.team,
            x: p.tx,
            y: p.ty ?? this.map.getHeightAtWorld(p.tx, p.tz) + 0.4,
            z: p.tz,
            radius: Math.max(0.8, p.splash || 0.8),
            life: 0.25,
            maxLife: 0.25,
          });
        }
        this.projectiles.splice(i, 1);
      }
    }

    this._updateCollapsingProps(stepDt);
    this._updateAmbientCity(stepDt);
    this._updateVisualQueues(stepDt);
    this._updateAlertPings(stepDt);
    this._decayVisionReveals(stepDt);

    this._netFogAccum = (this._netFogAccum || 0) + stepDt;
    if (this._netFogAccum >= 0.1) {
      this._netFogAccum = 0;
      this._updateFog();
      this._checkLocalAlerts();
    }
  },
};
