/**
 * Network client snapshot application and entity reconciliation.
 */

import { TILE_SIZE, clamp } from '../../engine/math.js';
import {
  BASE_ALLOY_STORAGE,
  BUILDINGS,
  RECOIL_DECAY,
  RECOIL_KICK,
  REPAIR_CONFIG,
  UNIT_FIRE_REVEAL_SEC,
  resolveBuildingDef,
  normalizeMonolithSiegeConfig,
  normalizeNomadicConfig,
  normalizeSuperweaponRaceConfig,
  normalizeGauntletConfig,
  normalizeGameModeId,
  normalizeSiegeConfig,
} from '../config.js';
import { MUTATOR_DEFAULTS } from '../expansionConfig.js';
import { MAPGEN_VERSION, type NetSnapshot } from '../types.js';
import { MonolithSiegeSystem } from '../monolithSiegeSystem.js';
import { WaveSurvivalSystem } from '../waveSurvivalSystem.js';
import { NomadicSystem } from '../nomadicSystem.js';
import { SuperweaponModeSystem } from '../superweaponMode.js';
import { TacticalGauntletSystem } from '../tacticalGauntletSystem.js';
import type {
  SimActiveSwarm,
  SimBuildingState,
  SimBusAudioEvent,
  SimEffect,
  SimNetEvent,
  SimProjectile,
  SimReconZone,
  SimRepairDrone,
  SimScrapField,
  SimUnitRepairDrone,
  SimWaveSurvivalSystem,
  Simulation,
} from '../simulation.js';
import { MAX_RUBBLE_PILES, MAX_WRECKAGE } from './propsAndCraters.js';
import { restoreWaypoints } from './commands.js';
import { restoreAirlift, type AirliftState } from './airlift.js';
import { recordAlertPingEntry } from './economy.js';
import { restoreLaunchingRocket } from './buildingsAndPowers.js';
import {
  getSimNetInterpState,
  type NetBuildingInterpFields,
  type NetDeltaSnapshot,
  type NetFactionSnapshotFields,
} from './netCommands.js';
import type { CraterMineEntry, PhotonicLinkEntry, ScrapCrateEntry, SlagPoolEntry } from './factionMechanics.js';

// For a stable, unique sequence each row already identifies its live
// object by position. Only allocate reconciliation maps for roster edits.
function changedRoster<T extends { id: number }>(current: T[], rows: unknown[][]) {
  if (current.length === rows.length) {
    let i = 0;
    let previous = -1;
    for (; i < current.length; i++) {
      const id = current[i].id;
      if (!(id > previous) || id !== rows[i][0]) break;
      previous = id;
    }
    if (i === current.length) return null;
  }
  const byId = new Map<number, T>();
  for (let i = 0; i < current.length; i++) byId.set(current[i].id, current[i]);
  return { byId, seen: new Set<number>() };
}

interface FactionNetApplyHost {
  slagPools?: SlagPoolEntry[];
  photonicLinks?: PhotonicLinkEntry[];
  scrapCrates?: ScrapCrateEntry[];
  craterMines?: CraterMineEntry[];
}

/**
 * A guest's own queue entry shown before the host confirms it (#172). Presentation only: it lives in
 * the guest's copy of the queue, never in saves, snapshots or replays, and is not counted as
 * population or as a queue entry by tools that report the authoritative queue.
 */
export interface OptimisticQueueEntry {
  id?: string;
  type: string;
  progress: number;
  buildTime: number;
  _optCreatedAt?: number;
  _optBaseCount?: number;
  _optCost?: number;
  _optAlloy?: number;
  /** Names the entry so a host refusal can remove it. */
  _optId?: number;
}

/** A pending entry lasts this long without a host confirmation or answer (older hosts never answer). */
export const OPTIMISTIC_QUEUE_TTL_MS = 1500;

let nextOptimisticId = 0;

/** True for a guest's pending (not yet confirmed) queue entry. */
export function isOptimisticQueueEntry(entry: unknown): boolean {
  return Boolean(entry) && (entry as OptimisticQueueEntry)._optCreatedAt !== undefined;
}

const queueKey = (entry: { id?: string; type?: string }): string => entry.type || entry.id || '';

/**
 * Guest: add a pending entry to `queue`. It stays until the host's queue holds more entries of its
 * type than the queue held when it was added (pending ones included, so quick repeat clicks each wait
 * for their own confirmation), until the host refuses it, or until it times out.
 */
export function pushOptimisticQueueEntry(
  queue: OptimisticQueueEntry[],
  entry: { id?: string; type: string; progress: number; buildTime: number },
  { nowMs, cost = 0, alloy = 0 }: { nowMs: number; cost?: number; alloy?: number }
): OptimisticQueueEntry {
  const key = queueKey(entry);
  let base = 0;
  for (let i = 0; i < queue.length; i++) if (queueKey(queue[i]) === key) base++;
  const pending: OptimisticQueueEntry = {
    ...entry,
    _optCreatedAt: nowMs,
    _optBaseCount: base,
    _optCost: cost,
    _optAlloy: alloy,
    _optId: ++nextOptimisticId,
  };
  queue.push(pending);
  return pending;
}

/**
 * Guest: remove the pending entry `optId` (the host refused it). Later pending entries of the same
 * type move down one place so they are confirmed by the right host entry. False when it is gone.
 */
export function dropOptimisticQueueEntry(
  queues: Record<string, OptimisticQueueEntry[] | undefined> | null | undefined,
  optId: number
): boolean {
  if (!queues) return false;
  for (const name of Object.keys(queues)) {
    const q = queues[name];
    if (!Array.isArray(q)) continue;
    const idx = q.findIndex((e) => e && e._optId === optId);
    if (idx < 0) continue;
    const [removed] = q.splice(idx, 1);
    const key = queueKey(removed);
    const removedBase = removed._optBaseCount ?? 0;
    for (let i = idx; i < q.length; i++) {
      const e = q[i];
      if (isOptimisticQueueEntry(e) && queueKey(e) === key && (e._optBaseCount ?? 0) > removedBase) {
        e._optBaseCount = (e._optBaseCount ?? 0) - 1;
      }
    }
    return true;
  }
  return false;
}

/**
 * Rebuild a guest queue from the host's, keeping pending entries the host has not confirmed yet.
 * `nowMs` is the caller's clock (the net layer); without it pending entries do not time out here.
 */
function mergeIncomingQueue(
  prevQueue: OptimisticQueueEntry[] | undefined,
  incomingRaw: Array<{ id?: string; type: string; progress: number; buildTime: number }>,
  completedResearch: Set<string> | undefined,
  nowMs: number | undefined
): Array<{ id?: string; type: string; progress: number; buildTime: number }> {
  const incoming = incomingRaw.map((q) => ({ ...q }));
  if (!Array.isArray(prevQueue) || prevQueue.length === 0) return incoming;
  let hasOptimistic = false;
  for (let i = 0; i < prevQueue.length; i++) {
    if (isOptimisticQueueEntry(prevQueue[i])) {
      hasOptimistic = true;
      break;
    }
  }
  if (!hasOptimistic) return incoming;
  const timed = typeof nowMs === 'number' && Number.isFinite(nowMs);
  const incomingCounts = new Map<string, number>();
  for (let i = 0; i < incoming.length; i++) {
    const key = queueKey(incoming[i]);
    incomingCounts.set(key, (incomingCounts.get(key) || 0) + 1);
  }
  for (let i = 0; i < prevQueue.length; i++) {
    const opt = prevQueue[i];
    if (opt._optCreatedAt === undefined) continue;
    if (timed && (nowMs as number) - opt._optCreatedAt >= OPTIMISTIC_QUEUE_TTL_MS) continue;
    if (completedResearch && completedResearch.has(opt.id || opt.type)) continue;
    if ((incomingCounts.get(queueKey(opt)) || 0) <= (opt._optBaseCount ?? 0)) {
      incoming.push({ ...opt });
    }
  }
  return incoming;
}

function deriveGuestProcessingActive(
  type: string,
  poweredOff: boolean,
  packing: boolean,
  buildProgress: number,
  ts: Simulation['teams'][number] | undefined
): boolean {
  if (poweredOff || packing || buildProgress < 1.0 || !ts) return false;
  if (type === 'refinery') {
    return (ts.rawVtx ?? 0) > 0.01 && ts.credits < ts.storageCap;
  }
  if (type === 'extractor') {
    return (ts.rawScrap ?? 0) > 0.01 && (ts.alloy ?? 0) < (ts.alloyStorageCap || BASE_ALLOY_STORAGE);
  }
  return false;
}

export const netSnapshotApplyMethods = {
  /**
   * Guest: apply a full host snapshot. `nowMs` is the caller's wall clock (main / net layer), used only
   * to time out the guest's pending queue entries; the sim itself never reads the clock.
   */
  applyNetSnapshot(this: Simulation, snap: NetSnapshot, nowMs?: number): boolean {
    if (!snap || typeof snap !== 'object') return false;
    // NetSession refuses a mismatched host at hello, lobby state and match start, and disconnects
    // on the first mismatched snapshot. This is a quiet backstop: refuse like any other invalid input.
    const expectedMapgen = this.map?.mapgenVersion ?? MAPGEN_VERSION;
    if (snap.mapgenVersion !== expectedMapgen) return false;

    // NetSession rebuilds every delta into a full snapshot (`reconstructFullNetSnapshot`) before it
    // reaches the sim; a raw delta here would be read as a full snapshot and drop every entity it omits.
    if ((snap as NetDeltaSnapshot).delta) return false;

    if (Number.isFinite(snap.time)) {
      const interp = getSimNetInterpState(this);
      interp.targetTime = snap.time;
      interp.hasTargetTime = true;
      if (
        !interp.smoothingActive ||
        snap.gameOver ||
        Math.abs(snap.time - this.time) > 0.5 ||
        (this.time === 0 && snap.time > 0)
      ) {
        this.time = snap.time;
      }
    }
    if (Number.isFinite(snap.tick)) this.tick = snap.tick;
    if (typeof snap.startingCredits === 'number' && Number.isFinite(snap.startingCredits)) {
      this.startingCredits = Math.round(snap.startingCredits);
    }
    if (snap.winner !== undefined) this.winner = snap.winner;
    if (snap.winningTeam !== undefined) this.winningTeam = snap.winningTeam;
    if (snap.winningAlliance !== undefined) this.winningAlliance = snap.winningAlliance;
    if (snap.gameOver !== undefined) this.gameOver = Boolean(snap.gameOver);

    if (snap.gameMode !== undefined) {
      this.gameMode = normalizeGameModeId(snap.gameMode);
    }
    if (snap.nomadicConfig !== undefined) {
      this.nomadicConfig = this.gameMode === 'nomadic_mcv' ? normalizeNomadicConfig(snap.nomadicConfig) : null;
    } else if (this.gameMode === 'nomadic_mcv' && !this.nomadicConfig) {
      this.nomadicConfig = normalizeNomadicConfig(null);
    } else if (this.gameMode !== 'nomadic_mcv') {
      this.nomadicConfig = null;
    }
    if (this.gameMode === 'nomadic_mcv') {
      if (!this.nomadic) {
        this.nomadic = new NomadicSystem(this, { skipInit: true });
      }
      if (snap.nomadic) {
        this.nomadic.applyNet(snap.nomadic);
      }
    } else {
      this.nomadic = null;
    }
    if (snap.superweaponConfig !== undefined) {
      this.superweaponConfig =
        this.gameMode === 'superweapon_race' ? normalizeSuperweaponRaceConfig(snap.superweaponConfig) : null;
    } else if (this.gameMode === 'superweapon_race' && !this.superweaponConfig) {
      this.superweaponConfig = normalizeSuperweaponRaceConfig(null);
    } else if (this.gameMode !== 'superweapon_race') {
      this.superweaponConfig = null;
    }
    if (this.gameMode === 'superweapon_race') {
      if (!this.doomsday) {
        this.doomsday = new SuperweaponModeSystem(this, { skipInit: true });
      }
      if (snap.doomsday) {
        this.doomsday.applyNet(snap.doomsday);
      }
    } else {
      this.doomsday = null;
    }
    if (snap.gauntletConfig !== undefined) {
      this.gauntletConfig = this.gameMode === 'tactical_gauntlet' ? normalizeGauntletConfig(snap.gauntletConfig) : null;
    } else if (this.gameMode === 'tactical_gauntlet' && !this.gauntletConfig) {
      this.gauntletConfig = normalizeGauntletConfig(null);
    } else if (this.gameMode !== 'tactical_gauntlet') {
      this.gauntletConfig = null;
    }
    if (this.gameMode === 'tactical_gauntlet') {
      if (!this.tacticalGauntlet) {
        this.tacticalGauntlet = new TacticalGauntletSystem(this, { skipInit: true });
      }
      if (snap.tacticalGauntlet) {
        this.tacticalGauntlet.applyNet(snap.tacticalGauntlet);
      }
    } else {
      this.tacticalGauntlet = null;
    }

    // 1. Sync team state & stats
    const lt = this.localTeam ?? 0;
    if (Array.isArray(snap.teams)) {
      for (let i = 0; i < snap.teams.length; i++) {
        const st = snap.teams[i] as Partial<NetSnapshot['teams'][number]> | null | undefined;
        const ts = this.teams[i];
        if (!ts || !st) continue;
        const prevLow = Boolean(ts.lowPower);
        if (typeof st.name === 'string' && st.name) ts.name = st.name;
        if (st.credits !== undefined) ts.credits = st.credits;
        if (st.alloy !== undefined) ts.alloy = st.alloy;
        if (st.alloyIncome !== undefined) ts.alloyIncome = st.alloyIncome;
        if (st.alloyDrain !== undefined) ts.alloyDrain = st.alloyDrain;
        else ts.alloyDrain = 0;
        if (st.vtxRelayIncome !== undefined) ts.vtxRelayIncome = st.vtxRelayIncome;
        else ts.vtxRelayIncome = 0;
        if (st.storageCap !== undefined) ts.storageCap = st.storageCap;
        if (st.alloyStorageCap !== undefined) ts.alloyStorageCap = st.alloyStorageCap;
        else if (!ts.alloyStorageCap) ts.alloyStorageCap = BASE_ALLOY_STORAGE;
        if (st.rawVtx !== undefined) ts.rawVtx = st.rawVtx;
        if (st.rawVtxCap !== undefined) ts.rawVtxCap = st.rawVtxCap;
        if (st.vtxProcessCap !== undefined) ts.vtxProcessCap = st.vtxProcessCap;
        if (st.vtxProcessRate !== undefined) ts.vtxProcessRate = st.vtxProcessRate;
        if (st.vtxPurityMult !== undefined) ts.vtxPurityMult = st.vtxPurityMult;
        if (st.rawScrap !== undefined) ts.rawScrap = st.rawScrap;
        if (st.rawScrapCap !== undefined) ts.rawScrapCap = st.rawScrapCap;
        if (st.scrapProcessCap !== undefined) ts.scrapProcessCap = st.scrapProcessCap;
        if (st.scrapProcessRate !== undefined) ts.scrapProcessRate = st.scrapProcessRate;
        if (st.scrapPurityMult !== undefined) ts.scrapPurityMult = st.scrapPurityMult;
        if (st.powerProduced !== undefined) ts.powerProduced = st.powerProduced;
        if (st.powerConsumed !== undefined) ts.powerConsumed = st.powerConsumed;
        if (st.lowPower !== undefined) {
          ts.lowPower = Boolean(st.lowPower);
          ts.powerFactor = ts.lowPower ? 0.5 : 1.0;
        }
        if (i === lt && this._simInitialized) {
          if (ts.lowPower && (!prevLow || this.time - (this._announceCooldowns.low_power ?? -999) >= 32.0)) {
            this._announceCooldowns.low_power = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'low_power',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'LOW POWER',
            });
          }
          if (ts.credits >= ts.storageCap && this.time - (this._announceCooldowns.silos_full ?? -999) >= 30.0) {
            this._announceCooldowns.silos_full = this.time;
            this._emitAudioEvent({
              kind: 'announce',
              cue: 'silos_full',
              faction: this._getTeamFactionId(lt),
              wx: 0,
              wz: 0,
              label: 'SILOS NEEDED',
            });
          }
        }
        if (st.readyBuilding !== undefined) ts.readyBuilding = st.readyBuilding || null;
        if (st.defeated !== undefined) ts.defeated = Boolean(st.defeated);
        if (st.surrendered !== undefined) ts.surrendered = Boolean(st.surrendered);
        if (st.allianceTeam !== undefined && st.allianceTeam !== ts.allianceTeam) {
          ts.allianceTeam = st.allianceTeam;
          this._rebuildDiplomacyMatrices();
        }
        if (st.isWaveDirector !== undefined) ts.isWaveDirector = Boolean(st.isWaveDirector);
        if (st.siegeRole !== undefined) ts.siegeRole = st.siegeRole;
        if (st.isHuman !== undefined) {
          ts.isHuman = Boolean(st.isHuman);
          ts.isAI = !ts.isHuman && !ts.isWaveDirector;
        } else if (st.isWaveDirector !== undefined && ts.isWaveDirector) {
          ts.isAI = false;
        }
        if (Array.isArray(st.research)) {
          ts.research = new Set(st.research);
        }
        if (st.queues) {
          ts.queues = {
            building:
              st.queues.building !== undefined
                ? mergeIncomingQueue(
                    ts.queues?.building as OptimisticQueueEntry[],
                    st.queues.building,
                    undefined,
                    nowMs
                  )
                : ts.queues.building,
            droid:
              st.queues.droid !== undefined
                ? mergeIncomingQueue(ts.queues?.droid as OptimisticQueueEntry[], st.queues.droid, undefined, nowMs)
                : ts.queues.droid,
            vehicle:
              st.queues.vehicle !== undefined
                ? mergeIncomingQueue(ts.queues?.vehicle as OptimisticQueueEntry[], st.queues.vehicle, undefined, nowMs)
                : ts.queues.vehicle,
            research:
              st.queues.research !== undefined
                ? mergeIncomingQueue(
                    ts.queues?.research as OptimisticQueueEntry[],
                    st.queues.research,
                    ts.research,
                    nowMs
                  )
                : ts.queues.research,
          };
        }
        if (st.powerCooldowns) {
          if (st.powerCooldowns.recon_sweep !== undefined) {
            ts.powerCooldowns.recon_sweep = st.powerCooldowns.recon_sweep || 0;
          }
          if (st.powerCooldowns.emp_shockwave !== undefined) {
            ts.powerCooldowns.emp_shockwave = st.powerCooldowns.emp_shockwave || 0;
          }
          if (st.powerCooldowns.catalyst_strike !== undefined) {
            ts.powerCooldowns.catalyst_strike = st.powerCooldowns.catalyst_strike || 0;
          }
        }
        if (st.stats && this.stats[i]) {
          Object.assign(this.stats[i], st.stats);
        }
      }
    }

    // 2. Reconcile units by ID (updating interpolation targets)
    if (Array.isArray(snap.units)) {
      const roster = changedRoster(this.units, snap.units);

      for (let i = 0; i < snap.units.length; i++) {
        const row = snap.units[i];
        const id = row[0] as number;

        const type = row[1] as string;
        const team = row[2] as number;
        const x = row[3] as number;
        const y = row[4] as number;
        const z = row[5] as number;
        const yaw = row[6] as number;
        const hp = row[7] as number;
        const maxHp = row[8] as number;
        const state = row[9] as string;
        const cargo = (row[10] as number) || 0;
        const kills = (row[11] as number) || 0;
        const turretYaw = (row[12] as number | undefined) ?? yaw;
        const vetRank = (row[13] as number) || 0;
        const empTimer = (row[14] as number) || 0;
        const droneReserve = row[15] as number | undefined;
        const droneMax = row[16] as number | undefined;
        const selfRepairActive = Boolean(row[17]);
        const waypoints = restoreWaypoints(row[18]);
        const selfRepairDrones = row[19] as number | undefined;
        const selfRepairDronesMax = row[20] as number | undefined;
        const overshield = (row[21] as number | undefined) ?? 0;
        const overshieldTimer = (row[22] as number | undefined) ?? 0;
        const towingTargetId = (row[23] as number | null | undefined) ?? null;
        const towingTargetKind = (row[24] as string | null | undefined) ?? null;
        const unitYardTier = row.length > 25 && typeof row[25] === 'number' ? row[25] : undefined;
        const stance = row.length > 26 && typeof row[26] === 'string' ? row[26] : undefined;
        const rawMoveGoal = row.length > 27 ? row[27] : undefined;
        const moveGoal =
          Array.isArray(rawMoveGoal) && typeof rawMoveGoal[0] === 'number' && typeof rawMoveGoal[1] === 'number'
            ? { x: rawMoveGoal[0], z: rawMoveGoal[1] }
            : rawMoveGoal === null
              ? null
              : undefined;
        const attackTargetId = row.length > 28 ? (row[28] as number | null) : undefined;
        const engagedTargetId = row.length > 29 ? (row[29] as number | null) : undefined;
        const pathBlockedCode = row.length > 30 && typeof row[30] === 'number' ? row[30] : undefined;
        const lastArrivedTick = row.length > 31 && typeof row[31] === 'number' ? row[31] : undefined;
        const rawHarvestAnchor = row.length > 32 ? row[32] : undefined;
        const harvestAnchor =
          Array.isArray(rawHarvestAnchor) &&
          typeof rawHarvestAnchor[0] === 'number' &&
          typeof rawHarvestAnchor[1] === 'number'
            ? { tx: rawHarvestAnchor[0], tz: rawHarvestAnchor[1] }
            : rawHarvestAnchor === null
              ? null
              : undefined;

        roster?.seen.add(id);
        let u = roster ? roster.byId.get(id) : this.units[i];
        if (u) {
          if (hp < u.hp) {
            u.hitFlash = 1.0;
            if (u.team === lt && this._simInitialized) {
              this.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack', 5.5, {
                textKey: 'alert.unitUnderAttack',
              });
            }
          }
        } else {
          u = this.spawnUnit(team, type, x, z, yaw) ?? undefined;
          if (u) {
            // A row reappearing after an airlift is not a newly trained unit. The host already
            // included any actual production in its stats before reconciliation.
            if (snap.teams?.[team]?.stats) this.stats[team].unitsBuilt--;
            u.id = id;
            u.x = x;
            u.y = y;
            u.z = z;
            u.prevX = x;
            u.prevZ = z;
            u.yaw = yaw;
            u.prevYaw = yaw;
            u.turretYaw = turretYaw;
            roster?.byId.set(id, u);
          }
        }
        if (u) {
          u.hp = hp;
          u.maxHp = maxHp;
          u.state = state;
          u.cargo = cargo;
          u.kills = kills;
          u.vetRank = vetRank;
          u.empTimer = empTimer;
          u.selfRepairActive = selfRepairActive;
          u.waypoints = waypoints;
          if (droneReserve !== undefined) u.droneReserve = droneReserve;
          if (droneMax !== undefined) u.droneMax = droneMax;
          if (selfRepairDrones !== undefined) u.selfRepairDrones = selfRepairDrones;
          if (selfRepairDronesMax !== undefined) u.selfRepairDronesMax = selfRepairDronesMax;
          if (row.length > 21) {
            u.overshield = overshield;
            u.overshieldTimer = overshieldTimer;
            u.towingTargetId = towingTargetId;
            u.towingTargetKind = towingTargetKind;
          }
          if (unitYardTier !== undefined) {
            u.yardTier = unitYardTier;
          }
          if (stance !== undefined) u.stance = stance;
          if (moveGoal !== undefined) u.moveGoal = moveGoal;
          if (attackTargetId !== undefined) u.attackTargetId = attackTargetId;
          if (engagedTargetId !== undefined) u._engagedTargetId = engagedTargetId;
          if (pathBlockedCode !== undefined) {
            u.pathBlocked = pathBlockedCode > 0;
            u.pathBlockedReason = pathBlockedCode === 2 ? 'no_path' : pathBlockedCode === 1 ? 'blocked' : undefined;
          }
          if (lastArrivedTick !== undefined && lastArrivedTick >= 0) {
            u._lastArrivedTick = lastArrivedTick;
          }
          if (harvestAnchor !== undefined) {
            u.harvestAnchor = harvestAnchor;
          }
          const ufm =
            row.length > 33 && row[33] && typeof row[33] === 'object' && !Array.isArray(row[33])
              ? (row[33] as Record<string, unknown>)
              : null;
          if (u.type === 'dropship' || u.boardTargetId != null || row[34]) {
            restoreAirlift(u, row[34] as AirliftState | undefined);
          }
          if (typeof ufm?.pc === 'number') u.popCost = ufm.pc;
          if (ufm) {
            u.maxShieldHp = typeof ufm.msh === 'number' ? ufm.msh : 0;
            u.shieldHp = typeof ufm.sh === 'number' ? ufm.sh : 0;
            u.shieldRegenDelay = typeof ufm.srd === 'number' ? ufm.srd : 0;
            u.takingRad = Boolean(ufm.rad);
            u.scrapTier = typeof ufm.st === 'number' ? ufm.st : 0;
            u.corrosionStacks = typeof ufm.cs === 'number' ? ufm.cs : 0;
            u.corrosionTimer = typeof ufm.ct === 'number' ? ufm.ct : 0;
            u.anchored = Boolean(ufm.an);
            u.anchorTarget = ufm.at !== undefined ? Boolean(ufm.at) : Boolean(ufm.an);
            u.anchorProgress = typeof ufm.ap === 'number' ? ufm.ap : 0;
            u.cloaked = Boolean(ufm.cl);
            u.stealthed = Boolean(ufm.sl);
            u.cloakTimer = typeof ufm.clk === 'number' ? ufm.clk : 0;
            // Shots reset the replicated reveal countdown. Reconstruct a kick
            // on its rising edge only, so repeated snapshots cannot replay it.
            const reveal = typeof ufm.fr === 'number' ? ufm.fr : 0;
            if (reveal > (u.firingRevealTimer ?? 0) && reveal <= UNIT_FIRE_REVEAL_SEC) {
              u.recoil = RECOIL_KICK * Math.exp((reveal - UNIT_FIRE_REVEAL_SEC) * RECOIL_DECAY);
            }
            u.firingRevealTimer = reveal;
            u.exposedTimer = typeof ufm.ex === 'number' ? ufm.ex : 0;
            u.leapCooldown = typeof ufm.lc === 'number' ? ufm.lc : 0;
            u.harpoonCooldown = typeof ufm.hc === 'number' ? ufm.hc : 0;
            u.harpoonedTimer = typeof ufm.ht === 'number' ? ufm.ht : 0;
            u.harpoonedById = typeof ufm.hb === 'number' ? ufm.hb : null;
            u.bountyTimer = typeof ufm.bt === 'number' ? ufm.bt : 0;
            u.thermalMarkTimer = typeof ufm.tm === 'number' ? ufm.tm : 0;
            u.preyMarkTimer = typeof ufm.pm === 'number' ? ufm.pm : 0;
            u.burnTimer = typeof ufm.br === 'number' ? ufm.br : 0;
            u.burnDps = typeof ufm.bd === 'number' ? ufm.bd : 0;
            u.morphTargetType = typeof ufm.mt === 'string' ? ufm.mt : null;
            u.morphProgress = typeof ufm.mp === 'number' ? ufm.mp : 0;
            u.packedBuildingType = ufm.pb === 'factory' || ufm.pb === 'droidbay' ? ufm.pb : null;
            u.mirageDecoyCooldown = typeof ufm.mdc === 'number' ? ufm.mdc : 0;
            u.isDecoy = Boolean(ufm.dc);
            u.decoyTimer = typeof ufm.dt === 'number' ? ufm.dt : 0;
            u.decoyOwnerId = typeof ufm.do === 'number' ? ufm.do : null;
            u.isBroodling = Boolean(ufm.brdl);
            u.broodlingTimer = typeof ufm.brdt === 'number' ? ufm.brdt : 0;
            if (ufm.cw !== undefined) u.canCrossWater = Boolean(ufm.cw);
            u.vetXp = typeof ufm.vxp === 'number' ? ufm.vxp : 0;
          } else {
            u.maxShieldHp = 0;
            u.shieldHp = 0;
            u.shieldRegenDelay = 0;
            u.takingRad = false;
            u.scrapTier = 0;
            u.corrosionStacks = 0;
            u.corrosionTimer = 0;
            u.anchored = false;
            u.anchorTarget = false;
            u.anchorProgress = 0;
            u.cloaked = false;
            u.stealthed = false;
            u.cloakTimer = 0;
            u.firingRevealTimer = 0;
            u.exposedTimer = 0;
            u.leapCooldown = 0;
            u.harpoonCooldown = 0;
            u.harpoonedTimer = 0;
            u.harpoonedById = null;
            u.bountyTimer = 0;
            u.thermalMarkTimer = 0;
            u.preyMarkTimer = 0;
            u.burnTimer = 0;
            u.burnDps = 0;
            u.morphTargetType = null;
            u.morphProgress = 0;
            u.packedBuildingType = null;
            u.mirageDecoyCooldown = 0;
            u.isDecoy = false;
            u.decoyTimer = 0;
            u.decoyOwnerId = null;
            u.isBroodling = false;
            u.broodlingTimer = 0;
            u.vetXp = 0;
          }
          u._netX = x;
          u._netY = y;
          u._netZ = z;
          u._netYaw = yaw;
          u._netTurretYaw = turretYaw;
        }
      }

      if (roster) {
        for (let i = this.units.length - 1; i >= 0; i--) {
          if (!roster.seen.has(this.units[i].id)) {
            this.units.splice(i, 1);
          }
        }
      }
    }

    // 3. Reconcile buildings by ID
    let buildingsChanged = false;
    let localInfluenceChanged = false;
    if (Array.isArray(snap.buildings)) {
      const roster = changedRoster(this.buildings, snap.buildings);

      for (let i = 0; i < snap.buildings.length; i++) {
        const row = snap.buildings[i];
        const id = row[0] as number;

        const type = row[1] as string;
        const team = row[2] as number;
        const tx = row[3] as number;
        const tz = row[4] as number;
        const hp = row[5] as number;
        const maxHp = row[6] as number;
        const buildProgress = (row[7] as number | undefined) ?? 1.0;
        const turretYaw = (row[8] as number | undefined) ?? 0;
        const trainProgress = (row[9] as number | undefined) ?? 0;
        const queueLength = (row[10] as number | undefined) ?? 0;
        const poweredOff = Boolean(row[11]);
        const repairing = Boolean(row[12]);
        const droneReserve = row[13] as number | undefined;
        const droneMax = row[14] as number | undefined;
        const wallTier = (row[15] as number) || 1;
        const wallMask = (row[16] as number) || 0;
        const gateOpen = (row[17] as number) || 0;
        const selfRepairActive = Boolean(row[18]);
        const packing = Boolean(row[19]);
        const packProgress = (row[20] as number) || 0;
        const rallyX = row[21] as number | null | undefined;
        const rallyZ = row[22] as number | null | undefined;
        const yardTier = (row[23] as number) || 1;
        const upgradingTier = (row[24] as number) || 0;
        const upgradeProgress = (row[25] as number) || 0;
        const rocketStage = typeof row[26] === 'string' ? row[26] : undefined;
        const rocketProgress = (row[27] as number | undefined) || 0;
        const flightCount = (row[28] as number | undefined) || 0;
        const catchCarriageY = row[29] as number | undefined;
        const catchArmClose = type === 'launchpad' ? (row[30] as number | undefined) : undefined;
        const missionPhase = type === 'launchpad' ? (row[31] as string | undefined) || '' : '';
        const bfmRaw = type === 'launchpad' ? (row.length > 32 ? row[32] : null) : row.length > 28 ? row[28] : null;
        const bfm =
          bfmRaw && typeof bfmRaw === 'object' && !Array.isArray(bfmRaw) ? (bfmRaw as Record<string, unknown>) : null;
        const furnaceStacks = typeof bfm?.fs === 'number' ? bfm.fs : 0;
        const harmonicTier = typeof bfm?.ht === 'number' ? bfm.ht : 0;
        const siphonPower = typeof bfm?.sp === 'number' ? bfm.sp : 0;
        const freezeTimer = typeof bfm?.ft === 'number' ? bfm.ft : 0;
        const armorFractureTimer = typeof bfm?.af === 'number' ? bfm.af : 0;

        roster?.seen.add(id);
        const existing = (roster ? roster.byId.get(id) : this.buildings[i]) as
          | (SimBuildingState & NetBuildingInterpFields)
          | undefined;
        if (existing) {
          if (hp < existing.hp) {
            existing.hitFlash = 1.0;
            if (existing.team === lt && this._simInitialized) {
              // Same yard rule as the host path in combatDamage.ts: ping and toast, no second voice line
              this.pushAlertPing('attack', existing.x, existing.z, 'BASE UNDER ATTACK', 'under_attack', undefined, {
                voiced: existing.type !== 'yard',
                textKey: 'alert.baseUnderAttackPing',
              });
            }
          }
          if (existing.team !== team) {
            if (existing.team === this.localTeam || team === this.localTeam) {
              localInfluenceChanged = true;
            }
            existing.team = team;
            buildingsChanged = true;
          }
          const wasConstructing = (existing.buildProgress ?? 1.0) < 1.0;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.constructing = buildProgress < 1.0;
          existing.buildAnim = packing ? clamp(1.0 - packProgress * 0.72, 0.28, 1.0) : buildProgress;
          existing.buildProgress = buildProgress;
          existing._netTurretYaw = turretYaw;
          existing.trainProgress = trainProgress;
          existing.queueLength = queueLength;
          existing.poweredOff = poweredOff;
          existing.repairing = repairing;
          existing.selfRepairActive = selfRepairActive;
          existing.packing = packing;
          existing.packProgress = packProgress;
          existing.packDuration = this.nomadic?.active ? this.nomadic.getPackDurationSec() : 3.0;
          if (row.length > 21) {
            existing.rallyPoint =
              typeof rallyX === 'number' &&
              Number.isFinite(rallyX) &&
              typeof rallyZ === 'number' &&
              Number.isFinite(rallyZ)
                ? { x: rallyX, z: rallyZ }
                : null;
          }
          existing.wallTier = wallTier;
          existing.wallMask = wallMask;
          existing._netGateOpen = gateOpen;
          existing.yardTier = yardTier;
          existing.upgradingTier = upgradingTier;
          existing.upgradeProgress = upgradeProgress;
          if (rocketStage !== undefined) existing.rocketStage = rocketStage;
          existing.rocketProgress = rocketProgress;
          if (row.length > 28 && existing.type === 'launchpad') {
            existing.flightCount = flightCount;
            if (typeof catchCarriageY === 'number' && Number.isFinite(catchCarriageY)) {
              existing._netCatchCarriageY = catchCarriageY;
            }
            if (typeof catchArmClose === 'number' && Number.isFinite(catchArmClose)) {
              existing._netCatchArmClose = catchArmClose;
            }
            existing.missionPhase = missionPhase as SimBuildingState['missionPhase'];
          }
          if (droneReserve !== undefined) existing.droneReserve = droneReserve;
          if (droneMax !== undefined) existing.droneMax = droneMax;
          existing.furnaceStacks = furnaceStacks;
          existing.harmonicTier = harmonicTier;
          existing.siphonPower = siphonPower;
          existing.freezeTimer = freezeTimer;
          existing.armorFractureTimer = armorFractureTimer;
          if (type === 'refinery' || type === 'extractor') {
            existing.processingActive = deriveGuestProcessingActive(
              type,
              poweredOff,
              packing,
              buildProgress,
              this.teams[team]
            );
          }
          if (wasConstructing && buildProgress >= 1.0 && team === this.localTeam) {
            localInfluenceChanged = true;
            if (this._simInitialized) {
              this._emitAudioEvent({
                kind: 'build_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
              });
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: this._getTeamFactionId(team),
                wx: existing.x,
                wz: existing.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
        } else {
          const ts = this.teams[team];
          const def = resolveBuildingDef(type, ts?.faction) ?? BUILDINGS[type];
          if (!def) continue;
          const wx = (tx + def.w * 0.5) * TILE_SIZE;
          const wz = (tz + def.h * 0.5) * TILE_SIZE;
          const wy = this.map.getHeightAtWorld(wx, wz);
          const sightBonus = (ts?.research?.has('upg_sensors') ? 3 : 0) + (ts?.research?.has('upg_sat_optics') ? 4 : 0);
          const created: SimBuildingState & NetBuildingInterpFields = {
            id,
            kind: 'building',
            type,
            team,
            tx,
            tz,
            w: def.w,
            h: def.h,
            x: wx,
            y: wy,
            z: wz,
            hp,
            maxHp,
            sight: def.sight + sightBonus,
            weapon: def.weapon ? { ...def.weapon } : null,
            requiresPower: !!def.requiresPower,
            poweredOff,
            turretYaw,
            _netTurretYaw: turretYaw,
            cooldown: 0,
            recoil: 0,
            charge: 0,
            hitFlash: 0,
            empTimer: 0,
            kills: 0,
            constructing: buildProgress < 1.0,
            buildDuration: def.buildTime || 6,
            buildAnim: packing ? clamp(1.0 - packProgress * 0.72, 0.28, 1.0) : buildProgress,
            buildProgress,
            trainProgress,
            queueLength,
            wallTier,
            wallMask,
            gateOpen,
            _netGateOpen: gateOpen,
            yardTier,
            upgradingTier,
            upgradeProgress,
            rocketStage: rocketStage || (type === 'launchpad' ? 'empty' : undefined),
            rocketProgress,
            flightCount: type === 'launchpad' ? flightCount : undefined,
            catchCarriageY: type === 'launchpad' ? (catchCarriageY ?? 2.2) : undefined,
            _netCatchCarriageY: type === 'launchpad' ? (catchCarriageY ?? 2.2) : undefined,
            catchArmClose: type === 'launchpad' ? (catchArmClose ?? 0.25) : undefined,
            _netCatchArmClose: type === 'launchpad' ? (catchArmClose ?? 0.25) : undefined,
            missionPhase: type === 'launchpad' ? (missionPhase as SimBuildingState['missionPhase']) : undefined,
            allianceTeam: this._getAlliance(team),
            droneMax: droneMax ?? (def.droneMax || 0),
            droneReserve: droneReserve ?? (def.droneMax || 0),
            droneDeployed: 0,
            repairing,
            selfRepairActive,
            packing,
            packProgress,
            packDuration: this.nomadic?.active ? this.nomadic.getPackDurationSec() : 3.0,
            unloading: false,
            sparkTimer: 0,
            animPhase: (id * 0.73) % (Math.PI * 2),
            rallyPoint:
              typeof rallyX === 'number' &&
              Number.isFinite(rallyX) &&
              typeof rallyZ === 'number' &&
              Number.isFinite(rallyZ)
                ? { x: rallyX, z: rallyZ }
                : null,
            furnaceStacks,
            harmonicTier,
            siphonPower,
            freezeTimer,
            armorFractureTimer,
            ...(type === 'refinery' || type === 'extractor'
              ? { processingActive: deriveGuestProcessingActive(type, poweredOff, packing, buildProgress, ts) }
              : {}),
          };
          this.buildings.push(created);
          roster?.byId.set(id, created);
          buildingsChanged = true;
          if (team === this.localTeam && buildProgress >= 1.0) localInfluenceChanged = true;
        }
      }

      if (roster) {
        for (let i = this.buildings.length - 1; i >= 0; i--) {
          if (!roster.seen.has(this.buildings[i].id)) {
            if (this.buildings[i].team === this.localTeam) localInfluenceChanged = true;
            this.buildings.splice(i, 1);
            buildingsChanged = true;
          }
        }
      }
    }

    if (buildingsChanged) {
      this.pathfinder.updateBuildingObstacles(this.buildings, this.teams);
      this._updateWallConnections();
    }
    this._rebuildEntityIndexMaps();

    // 3b. Reconcile live returning drone swarms by ID
    if (Array.isArray(snap.activeSwarms)) {
      const existingSwarms = new Map<number, SimActiveSwarm>();
      for (let i = 0; i < this.activeSwarms.length; i++) {
        existingSwarms.set(this.activeSwarms[i].id, this.activeSwarms[i]);
      }
      const nextSwarms: SimActiveSwarm[] = [];
      for (let i = 0; i < snap.activeSwarms.length; i++) {
        const row = snap.activeSwarms[i];
        const id = row[0] as number;
        const team = row[1] as number;
        const faction = (row[2] as string) || 'ironbloom';
        const x = row[3] as number;
        const y = row[4] as number;
        const z = row[5] as number;
        const targetX = row[6] as number;
        const targetZ = row[7] as number;
        const count = row[8] as number;
        const maxCount = row[9] as number;
        const phase = (row[10] as string) || 'outbound';
        const launcherId = (row[11] as number | null | undefined) ?? null;

        let swarm = existingSwarms.get(id);
        if (swarm) {
          swarm.team = team;
          swarm.faction = faction;
          swarm.targetX = targetX;
          swarm.targetZ = targetZ;
          swarm.count = count;
          swarm.maxCount = maxCount;
          swarm.phase = phase;
          swarm.launcherId = launcherId;
          swarm._netX = x;
          swarm._netY = y;
          swarm._netZ = z;
        } else {
          swarm = {
            id,
            team,
            faction,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            targetX,
            targetZ,
            count,
            maxCount,
            phase,
            launcherId,
            projectile: 'swarm',
            timer: 0,
            weaveSeed: (id * 1.73) % (Math.PI * 2),
            _netX: x,
            _netY: y,
            _netZ: z,
          };
          existingSwarms.set(id, swarm);
        }
        swarm.timer = Number(row[12] ?? 0);
        swarm.launchX = Number(row[13] ?? x);
        swarm.launchY = Number(row[14] ?? y);
        swarm.launchZ = Number(row[15] ?? z);
        swarm.targetY = Number(row[16] ?? y);
        swarm.launcherIsBuilding = Boolean(row[17]);
        swarm.attackDuration = Number(row[18] ?? 0.65);
        nextSwarms.push(swarm);
      }
      this.activeSwarms = nextSwarms;
    }

    // 3c. Reconcile active repair drones by ID
    if (Array.isArray(snap.repairDrones)) {
      const existingDrones = new Map<number, SimRepairDrone>();
      for (let i = 0; i < this.repairDrones.length; i++) {
        existingDrones.set(this.repairDrones[i].id, this.repairDrones[i]);
      }
      const nextDrones: SimRepairDrone[] = [];
      for (let i = 0; i < snap.repairDrones.length; i++) {
        const row = snap.repairDrones[i];
        const id = row[0] as number;
        const team = row[1] as number;
        const depotId = row[2] as number;
        const x = row[3] as number;
        const y = row[4] as number;
        const z = row[5] as number;
        const yaw = (row[6] as number | undefined) ?? 0;
        const hp = row[7] as number;
        const maxHp = row[8] as number;
        const phase = (row[9] as string) || 'outbound';
        const beamActive = Boolean(row[10]);
        const beamX = (row[11] as number | undefined) ?? x;
        const beamY = (row[12] as number | undefined) ?? y;
        const beamZ = (row[13] as number | undefined) ?? z;
        const existing = existingDrones.get(id);
        if (existing) {
          existing.team = team;
          existing.depotId = depotId;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.phase = phase;
          existing.beamActive = beamActive;
          existing.beamX = beamX;
          existing.beamY = beamY;
          existing.beamZ = beamZ;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          existing._netYaw = yaw;
          nextDrones.push(existing);
        } else {
          const created: SimRepairDrone = {
            id,
            kind: 'repair_drone',
            team,
            depotId,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            yaw,
            hp,
            maxHp,
            radius: 0.45,
            flying: true,
            phase,
            beamActive,
            beamX,
            beamY,
            beamZ,
            hitFlash: 0,
            _netX: x,
            _netY: y,
            _netZ: z,
            _netYaw: yaw,
          };
          existingDrones.set(id, created);
          nextDrones.push(created);
        }
      }
      this.repairDrones = nextDrones;
    }

    // 3d. Reconcile active unit self-repair micro-drones by ID
    if (Array.isArray(snap.unitRepairDrones)) {
      const existingMicro = new Map<number, SimUnitRepairDrone>();
      for (let i = 0; i < this.unitRepairDrones.length; i++) {
        existingMicro.set(this.unitRepairDrones[i].id, this.unitRepairDrones[i]);
      }
      const nextMicro: SimUnitRepairDrone[] = [];
      for (let i = 0; i < snap.unitRepairDrones.length; i++) {
        const row = snap.unitRepairDrones[i];
        const id = row[0] as number;
        const team = row[1] as number;
        const ownerUnitId = row[2] as number;
        const slotIndex = (row[3] as number | undefined) ?? 0;
        const slotCount = (row[4] as number | undefined) ?? 1;
        const x = row[5] as number;
        const y = row[6] as number;
        const z = row[7] as number;
        const yaw = (row[8] as number | undefined) ?? 0;
        const hp = row[9] as number;
        const maxHp = row[10] as number;
        const phase = ((row[11] as string) || 'darting') as SimUnitRepairDrone['phase'];
        const beamActive = Boolean(row[12]);
        const beamX = (row[13] as number | undefined) ?? x;
        const beamY = (row[14] as number | undefined) ?? y;
        const beamZ = (row[15] as number | undefined) ?? z;
        const orbitSeed = (row[16] as number | undefined) ?? 0;
        const existing = existingMicro.get(id);
        if (existing) {
          existing.team = team;
          existing.ownerUnitId = ownerUnitId;
          existing.slotIndex = slotIndex;
          existing.slotCount = slotCount;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.phase = phase;
          existing.beamActive = beamActive;
          existing.beamX = beamX;
          existing.beamY = beamY;
          existing.beamZ = beamZ;
          existing.orbitSeed = orbitSeed;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          existing._netYaw = yaw;
          nextMicro.push(existing);
        } else {
          const created: SimUnitRepairDrone = {
            id,
            kind: 'unit_repair_drone',
            team,
            ownerUnitId,
            slotIndex,
            slotCount,
            x,
            y,
            z,
            prevX: x,
            prevY: y,
            prevZ: z,
            yaw,
            hp,
            maxHp,
            radius: REPAIR_CONFIG.unitMicroDroneRadius || 0.22,
            flying: true,
            hitFlash: 0,
            empTimer: 0,
            phase,
            phaseTimer: 0.8,
            orbitSeed,
            targetOffX: 0,
            targetOffY: 0.6,
            targetOffZ: 0,
            weldOffX: 0,
            weldOffY: 0.3,
            weldOffZ: 0,
            beamActive,
            beamX,
            beamY,
            beamZ,
            _netX: x,
            _netY: y,
            _netZ: z,
            _netYaw: yaw,
          };
          existingMicro.set(id, created);
          nextMicro.push(created);
        }
      }
      this.unitRepairDrones = nextMicro;
    }

    // 4. Sync Salvage Relays, Orbital Satellite & Recon Zones
    if (Array.isArray(snap.salvageNodes)) {
      // Salvage nodes are fixed map objects that both sides build from the seed, so the guest only syncs
      // ownership here. A node missing from the snapshot is not removed: the index fallback below matches
      // nodes by position when ids differ, so a removal pass could drop the wrong node.
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const row = snap.salvageNodes[i];
        const sn = this.salvageNodes.find((n) => n.id === row[0]) || this.salvageNodes[i];
        if (!sn) continue;
        const nextOwner = row[1] as number;
        if (sn.owner !== nextOwner) {
          if (sn.owner === this.localTeam || nextOwner === this.localTeam) {
            localInfluenceChanged = true;
          }
          sn.owner = nextOwner;
        }
        sn.captureTeam = row[2] as number;
        sn.captureProgress = row[3] as number;
      }
    }
    if (Array.isArray(snap.scrapFields)) {
      const nextScrap: SimScrapField[] = [];
      let maxScrapId = this._nextScrapFieldId || 1;
      for (let i = 0; i < snap.scrapFields.length; i++) {
        const row = snap.scrapFields[i];
        const sf: SimScrapField = {
          id: row[0] as number,
          tx: row[1] as number,
          tz: row[2] as number,
          x: row[3] as number,
          y: row[4] as number,
          z: row[5] as number,
          amount: row[6] as number,
          maxAmount: row[7] as number,
          isStarter: Boolean(row[8]),
          isWreckagePile: Boolean(row[9]),
          ...(typeof row[10] === 'number' ? { hulkPieceId: row[10] } : {}),
        };
        nextScrap.push(sf);
        if ((sf.id || 0) >= maxScrapId) maxScrapId = sf.id + 1;
      }
      this.scrapFields = nextScrap;
      this._nextScrapFieldId = maxScrapId;
      if (this.scrapFieldById) {
        this.scrapFieldById.clear();
        for (let i = 0; i < nextScrap.length; i++) {
          this.scrapFieldById.set(nextScrap[i].id, nextScrap[i]);
        }
      }
    }

    if (localInfluenceChanged) {
      this._rebuildInfluenceField();
    }

    if (snap.crystals) {
      this.crystalSim?.applyNet?.(snap.crystals);
    }

    if (Array.isArray(snap.orbitalSats) && this.orbitalSats) {
      for (let t = 0; t < snap.orbitalSats.length; t++) {
        const srcSat = snap.orbitalSats[t];
        const dstSat = this.orbitalSats[t];
        if (!srcSat || !dstSat) continue;
        dstSat.active = Boolean(srcSat.active);
        if (typeof srcSat.x === 'number') dstSat.x = srcSat.x;
        if (typeof srcSat.z === 'number') dstSat.z = srcSat.z;
        if (typeof srcSat.startX === 'number' && Number.isFinite(srcSat.startX)) dstSat.startX = srcSat.startX;
        if (typeof srcSat.startZ === 'number' && Number.isFinite(srcSat.startZ)) dstSat.startZ = srcSat.startZ;
        if (typeof srcSat.endX === 'number' && Number.isFinite(srcSat.endX)) dstSat.endX = srcSat.endX;
        if (typeof srcSat.endZ === 'number' && Number.isFinite(srcSat.endZ)) dstSat.endZ = srcSat.endZ;
        if (typeof srcSat.progress === 'number' && Number.isFinite(srcSat.progress)) dstSat.progress = srcSat.progress;
        if (typeof srcSat.passIndex === 'number' && Number.isFinite(srcSat.passIndex))
          dstSat.passIndex = srcSat.passIndex;
        if (typeof srcSat.gapTimer === 'number' && Number.isFinite(srcSat.gapTimer)) dstSat.gapTimer = srcSat.gapTimer;
        if (typeof srcSat.radiusTiles === 'number' && Number.isFinite(srcSat.radiusTiles)) {
          dstSat.radiusTiles = srcSat.radiusTiles;
        }
        if (typeof srcSat.passesRemaining === 'number' && Number.isFinite(srcSat.passesRemaining)) {
          dstSat.passesRemaining = srcSat.passesRemaining;
        }
        if (typeof srcSat.maxPasses === 'number' && Number.isFinite(srcSat.maxPasses)) {
          dstSat.maxPasses = srcSat.maxPasses;
        }
        if (typeof srcSat.satCount === 'number' && Number.isFinite(srcSat.satCount)) {
          dstSat.satCount = srcSat.satCount;
        }
        if (Array.isArray(srcSat.launchingRockets)) {
          dstSat.launchingRockets = (srcSat.launchingRockets as Array<Record<string, unknown>>).map((r) =>
            restoreLaunchingRocket(
              r,
              this.buildings.find((b) => b && b.id === Number(r.buildingId || 0) && b.type === 'launchpad')
            )
          );
        }
        if (Array.isArray(srcSat.burnupSats)) {
          dstSat.burnupSats = (srcSat.burnupSats as Array<Record<string, unknown>>).map((b) => ({
            id: Number(b.id || 0),
            x: Number(b.x || 0),
            y: Number(b.y || 0),
            z: Number(b.z || 0),
            vx: Number(b.vx || 0),
            vy: Number(b.vy || 0),
            vz: Number(b.vz || 0),
            age: Number(b.age || 0),
            duration: Number(b.duration || 4.5),
            seed: Number(b.seed || 0),
          }));
        }
      }
      this.orbitalSat = this.orbitalSats[lt] || this.orbitalSats[0] || this.orbitalSat;
    } else if (snap.orbitalSat && this.orbitalSat && lt === 0) {
      this.orbitalSat.active = Boolean(snap.orbitalSat.active);
      if (typeof snap.orbitalSat.x === 'number') this.orbitalSat.x = snap.orbitalSat.x;
      if (typeof snap.orbitalSat.z === 'number') this.orbitalSat.z = snap.orbitalSat.z;
      if (typeof snap.orbitalSat.progress === 'number') this.orbitalSat.progress = snap.orbitalSat.progress;
    }

    if (snap.dayNight && this.dayNight) {
      if (snap.dayNight.enabled !== undefined) this.dayNight.enabled = Boolean(snap.dayNight.enabled);
      if (Number.isFinite(snap.dayNight.timeOfDay)) this.dayNight.timeOfDay = snap.dayNight.timeOfDay;
      if (snap.dayNight.cycleDurationSec !== undefined && Number.isFinite(snap.dayNight.cycleDurationSec)) {
        this.dayNight.cycleDurationSec = snap.dayNight.cycleDurationSec;
      }
      if (snap.dayNight.forceNight !== undefined) this.dayNight.forceNight = Boolean(snap.dayNight.forceNight);
    }
    if (snap.weather && this.weather) {
      Object.assign(this.weather, snap.weather);
    }
    if (snap.mutators && typeof snap.mutators === 'object') {
      this.mutators = { ...MUTATOR_DEFAULTS, ...snap.mutators };
    }
    if (snap.siegeConfig !== undefined) {
      this.siegeConfig =
        this.gameMode === 'siege_protocol'
          ? normalizeSiegeConfig(snap.siegeConfig)
          : snap.siegeConfig
            ? normalizeSiegeConfig(snap.siegeConfig)
            : null;
    } else if (this.gameMode === 'siege_protocol' && !this.siegeConfig) {
      this.siegeConfig = normalizeSiegeConfig(null);
    } else if (this.gameMode !== 'siege_protocol') {
      this.siegeConfig = null;
    }
    if (snap.monolithSiegeConfig !== undefined) {
      this.monolithSiegeConfig =
        this.gameMode === 'monolith_siege' ? normalizeMonolithSiegeConfig(snap.monolithSiegeConfig) : null;
    } else if (this.gameMode === 'monolith_siege' && !this.monolithSiegeConfig) {
      this.monolithSiegeConfig = normalizeMonolithSiegeConfig(null);
    } else if (this.gameMode !== 'monolith_siege') {
      this.monolithSiegeConfig = null;
    }
    if (this.gameMode === 'monolith_siege') {
      if (!this.monolithSiege) {
        this.monolithSiege = new MonolithSiegeSystem(this, { skipBootstrap: true });
      }
      if (snap.monolithSiege) {
        this.monolithSiege.applyNet(snap.monolithSiege);
      }
    } else {
      this.monolithSiege = null;
    }
    if (this.gameMode === 'siege_protocol') {
      if (!this.waveSurvival) {
        this.waveSurvival = new WaveSurvivalSystem(
          this as unknown as ConstructorParameters<typeof WaveSurvivalSystem>[0]
        ) as unknown as SimWaveSurvivalSystem;
      }
      if (snap.waveSurvival) {
        this.waveSurvival.applyNet?.(snap.waveSurvival);
      }
    } else {
      this.waveSurvival = null;
    }
    if (snap.sleepers) this.sleepers?.applyNet?.(snap.sleepers);
    if (snap.hazards) this.hazards?.applyNet?.(snap.hazards);
    if (snap.strategy) this.strategy?.applyNet?.(snap.strategy);
    if (this.tacticalGauntlet?.active) this.tacticalGauntlet.syncBuildingBlackoutFlags?.();
    if (this.doomsday?.active) {
      for (let i = 0; i < this.buildings.length; i++) {
        const b = this.buildings[i];
        if (!b || b.hp <= 0 || b.type !== 'superweapon' || (b.buildProgress ?? 1) < 1) continue;
        const rec = this.doomsday.launchers.get(b.id);
        const ts = this.teams[b.team];
        const online = Boolean(ts && !ts.lowPower && !b.poweredOff && (b.empTimer || 0) <= 1.5);
        if (!online) {
          b.charge = 0;
        } else if (rec) {
          b.charge = rec.fullCooldown > 0 ? Math.max(0, Math.min(1, 1 - rec.cooldownRemaining / rec.fullCooldown)) : 1;
        }
      }
    }

    this.structuralBreakups = (snap.structuralBreakups ?? []).map((b) => ({ ...b }));
    if (Array.isArray(snap.reconZones)) {
      this.reconZones = snap.reconZones.map((rz) => ({ ...(rz as unknown as SimReconZone) }));
    }
    {
      const extSnap = snap as NetSnapshot & NetFactionSnapshotFields;
      const fSim = this as unknown as FactionNetApplyHost;
      const mapTimedZone = <T extends object>(
        raw: unknown[][] | undefined,
        existing: T[] | undefined,
        defaultRadius: number,
        extra: (r: unknown[]) => Partial<T>
      ): T[] | undefined => {
        if (Array.isArray(raw)) {
          return raw.map((r) => ({
            id: Number(r[0] ?? 0),
            team: Number(r[1] ?? -1),
            x: Number(r[2] ?? 0),
            z: Number(r[3] ?? 0),
            radius: Number(r[4] ?? defaultRadius),
            ...extra(r),
          })) as unknown as T[];
        }
        return Array.isArray(existing) ? [] : existing;
      };
      fSim.slagPools = mapTimedZone(extSnap.slagPools, fSim.slagPools, 3.5, (r) => ({
        life: Number(r[5] ?? 0),
        maxLife: Number(r[6] ?? 6),
        dps: Number(r[7] ?? 14),
        slowMult: Number(r[8] ?? 0.75),
      }));
      if (Array.isArray(extSnap.photonicLinks)) {
        fSim.photonicLinks = extSnap.photonicLinks.map((r) => ({
          team: Number(r[0] ?? -1),
          fromId: Number(r[1] ?? 0),
          toId: Number(r[2] ?? 0),
          x0: Number(r[3] ?? 0),
          y0: Number(r[4] ?? 0),
          z0: Number(r[5] ?? 0),
          x1: Number(r[6] ?? 0),
          y1: Number(r[7] ?? 0),
          z1: Number(r[8] ?? 0),
          tier: Number(r[9] ?? 1),
        }));
      } else if (Array.isArray(fSim.photonicLinks)) {
        fSim.photonicLinks = [];
      }
      if (Array.isArray(extSnap.scrapCrates)) {
        fSim.scrapCrates = extSnap.scrapCrates.map((r) => ({
          id: Number(r[0] ?? 0),
          x: Number(r[1] ?? 0),
          y: Number(r[2] ?? 0),
          z: Number(r[3] ?? 0),
          amount: Number(r[4] ?? 1),
          life: Number(r[5] ?? 0),
          maxLife: Number(r[6] ?? 60),
        }));
      } else if (Array.isArray(fSim.scrapCrates)) {
        fSim.scrapCrates = [];
      }
      fSim.craterMines = mapTimedZone(extSnap.craterMines, fSim.craterMines, 2.5, (r) => ({
        damage: Number(r[5] ?? 75),
        life: Number(r[6] ?? 0),
        maxLife: Number(r[7] ?? 45),
      }));
    }
    if (snap.victoryReason !== undefined) this.victoryReason = snap.victoryReason;
    if (snap.relics) this.relics?.applyNet?.(snap.relics);
    if (snap.caches) this.caches?.applyNet?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.applyNet?.(snap.worldMechanics);
    if (snap.disasters) this.disasters?.applyNet?.(snap.disasters);

    // 5. Replay incremental combat / destruction / terrain events (deduplicated by seq)
    if (Array.isArray(snap.events)) {
      for (let i = 0; i < snap.events.length; i++) {
        const ev = snap.events[i] as SimNetEvent | undefined;
        if (!ev || (ev.seq != null && ev.seq <= this._lastAppliedEventSeq)) continue;
        if (ev.seq != null) this._lastAppliedEventSeq = ev.seq;

        if (ev.k === 'fx' && ev.fx) {
          this.pushEffect({ ...(ev.fx as SimEffect) });
        } else if (ev.k === 'beam') {
          const x0 = ev.x0 ?? 0;
          const y0 = ev.y0 ?? 0;
          const z0 = ev.z0 ?? 0;
          const x1 = ev.x1 ?? 0;
          const y1 = ev.y1 ?? 0;
          const z1 = ev.z1 ?? 0;
          this.beams.push({
            kind: ev.kind || 'rail',
            x0,
            y0,
            z0,
            x1,
            y1,
            z1,
            team: ev.team ?? 0,
            life: ev.life || 0.3,
            maxLife: ev.maxLife || ev.life || 0.3,
          });
          this.pushEffect({
            type: 'muzzle',
            x: x0,
            y: y0,
            z: z0,
            yaw: Math.atan2(x1 - x0, z1 - z0),
            projectile: ev.kind || 'rail',
            life: 0.12,
            maxLife: 0.12,
          });
        } else if (ev.k === 'proj') {
          const pKind = ev.kind || 'tracer';
          const x0 = ev.x0 ?? 0;
          const y0 = ev.y0 ?? 0.8;
          const z0 = ev.z0 ?? 0;
          const x1 = ev.x1 ?? x0;
          const y1 = ev.y1 ?? y0;
          const z1 = ev.z1 ?? z0;
          const dur = Math.max(0.05, ev.dur ?? 0.2);
          const dist = Math.hypot(x1 - x0, z1 - z0) || 1;
          const projEntry: SimProjectile = {
            type: pKind,
            projectile: pKind,
            attackerType: ev.attackerType,
            team: ev.team ?? 0,
            attackerId: 0,
            fromPurge: false,
            interceptable: pKind === 'missile',
            targetId: ev.tid ?? null,
            targetPropId: null,
            x: x0,
            y: y0,
            z: z0,
            prevX: x0,
            prevY: y0,
            prevZ: z0,
            startX: x0,
            startY: y0,
            startZ: z0,
            tx: x1,
            ty: y1,
            tz: z1,
            speed: dist / dur,
            progress: 0,
            duration: dur,
            damage: 0,
            splash: ev.r ?? 0,
            empDuration: 0,
            canHitAir: false,
            bonusVsAir: 1.0,
            bonusVsVehicle: 1.0,
            bonusVsDroid: 1.0,
            bonusVsBuilding: 1.0,
          };
          this.projectiles.push(projEntry);
          if (this.projectiles.length > 256) this.projectiles.shift();
          this.pushEffect({
            type: 'muzzle',
            sourceUnitId: ev.id,
            team: ev.team,
            x: x0,
            y: y0,
            z: z0,
            yaw: Math.atan2(x1 - x0, z1 - z0),
            projectile: ev.attackerType ?? pKind,
            life: 0.12,
            maxLife: 0.12,
          });
        } else if (ev.k === 'aud' && ev.aud) {
          const rawAud = ev.aud;
          const aud: SimBusAudioEvent = { ...rawAud };
          if (aud.kind === 'announce') {
            aud.faction = this._getTeamFactionId(lt);
            if (typeof aud.team === 'number') {
              const isEnemy = this.isEnemyTeam(lt, aud.team);
              if (aud.cue === 'enemy_relic' || aud.cue === 'relic_picked_up') {
                aud.cue = isEnemy ? 'enemy_relic' : 'relic_picked_up';
                aud.label = isEnemy ? 'ENEMY SEIZED SINGULARITY CORE' : 'SINGULARITY CORE RECOVERED';
              } else if (aud.cue === 'enemy_relic_socketed' || aud.cue === 'relic_secured') {
                aud.cue = isEnemy ? 'enemy_relic_socketed' : 'relic_secured';
                aud.label = isEnemy ? 'ENEMY SOCKETED SINGULARITY CORE' : 'SINGULARITY CORE SOCKETED';
              }
            }
            if (aud.pingKind && typeof aud.wx === 'number' && typeof aud.wz === 'number') {
              const pingDuration = aud.pingKind === 'orbital_warning' || aud.pingKind === 'ion_storm' ? 8.0 : 5.5;
              const ping = {
                id: this._nextAlertPingId++,
                kind: aud.pingKind,
                x: aud.wx,
                z: aud.wz,
                label: aud.label || String(aud.pingKind).toUpperCase(),
                ...(aud.textKey ? { textKey: aud.textKey } : {}),
                ...(aud.textParams ? { textParams: { ...aud.textParams } } : {}),
                cue: aud.cue || null,
                age: 0,
                life: pingDuration,
                maxLife: pingDuration,
                duration: pingDuration,
                time: this.time,
              };
              recordAlertPingEntry(this, ping);
            }
            this._emitAudioEvent(aud);
          } else if (
            aud.kind === 'power' &&
            (aud.cue === 'recon' || aud.cue === 'recon_sweep' || aud.powerId === 'recon_sweep')
          ) {
            if (aud.team === undefined || this.isAllyTeam(lt, aud.team)) {
              this._emitAudioEvent(aud);
            }
          } else if (aud.kind === 'build_start') {
            const visible =
              aud.team !== undefined
                ? this.isAllyTeam(lt, aud.team) ||
                  (typeof aud.wx === 'number' &&
                    typeof aud.wz === 'number' &&
                    this.fog?.isWorldVisible?.(aud.wx, aud.wz))
                : true;
            if (visible) this._emitAudioEvent(aud);
          } else {
            this._emitAudioEvent(aud);
          }
        } else if (ev.k === 'prop') {
          const prop = ev.propId != null ? this._propById.get(ev.propId) : undefined;
          if (prop && prop.state === 'intact') {
            if (ev.instant) {
              prop.state = 'destroyed';
              prop.hp = 0;
              prop.scale = 0.0;
              prop.blocksPath = false;
              this.pathfinder.clearPropTiles(prop.blockedTiles);
              this._unlockDemolishedTiles(prop.blockedTiles);
              this._crystalObstructDirty = true;
              this.propsVersion++;
              this.propsDirty = true;
            } else {
              prop.state = 'collapsing';
              prop.hp = 0;
              prop.collapseProgress = 0;
              this._collapsingProps.push(prop);
              this._crystalObstructDirty = true;
              this.propsVersion++;
              this._alertCivilians(prop.x, prop.z, 20);
            }
          }
        } else if (ev.k === 'removeWreck') {
          if (ev.id != null) {
            for (let wi = this.wreckage.length - 1; wi >= 0; wi--) {
              if (this.wreckage[wi]?.id === ev.id) {
                this.wreckage.splice(wi, 1);
                this.wreckageVersion++;
              }
            }
          }
        } else if (ev.k === 'crater') {
          this.createCrater(ev.wx ?? 0, ev.wz ?? 0, ev.radius, ev.depth);
        } else if (ev.k === 'clearCrystal') {
          this.clearCrystalsInArea(ev.tx ?? 0, ev.tz ?? 0, ev.w ?? 1, ev.h ?? 1);
        } else if (ev.k === 'flat') {
          const evTx = ev.tx ?? 0;
          const evTz = ev.tz ?? 0;
          const evW = ev.w ?? 1;
          const evH = ev.h ?? 1;
          if (typeof this.map.flattenCraterArea === 'function') {
            const fb = this.map.flattenCraterArea(evTx, evTz, evW, evH);
            if (fb) {
              this._mergeTerrainDirtyBounds(
                (fb.minTx ?? evTx) - 1,
                (fb.maxTx ?? evTx + evW) + 1,
                (fb.minTz ?? evTz) - 1,
                (fb.maxTz ?? evTz + evH) + 1
              );
            }
          }
          const cMinX = (evTx - 0.4) * TILE_SIZE;
          const cMaxX = (evTx + evW + 0.4) * TILE_SIZE;
          const cMinZ = (evTz - 0.4) * TILE_SIZE;
          const cMaxZ = (evTz + evH + 0.4) * TILE_SIZE;
          for (let ri = this.rubblePiles.length - 1; ri >= 0; ri--) {
            const r = this.rubblePiles[ri];
            if (r.x >= cMinX && r.x <= cMaxX && r.z >= cMinZ && r.z <= cMaxZ) {
              this.rubblePiles.splice(ri, 1);
              this.rubbleVersion++;
            }
          }
          for (let wi = this.wreckage.length - 1; wi >= 0; wi--) {
            const w = this.wreckage[wi];
            if (w.x >= cMinX && w.x <= cMaxX && w.z >= cMinZ && w.z <= cMaxZ) {
              this.wreckage.splice(wi, 1);
              this.wreckageVersion++;
            }
          }
        } else if (ev.k === 'rubble') {
          const id = ev.id ?? 0;
          const rx = ev.x ?? 0;
          const rz = ev.z ?? 0;
          if (!this.rubblePiles.some((r) => r.id === id)) {
            this.rubblePiles.push({
              id,
              x: rx,
              y: this.map.getHeightAtWorld(rx, rz),
              z: rz,
              yaw: ev.yaw ?? 0,
              scale: ev.scale ?? 1,
              kind: 'building',
              bornAt: this.time,
              smokeUntil: this.time + 26,
              tx: ev.tx ?? 0,
              tz: ev.tz ?? 0,
            });
            if (this.rubblePiles.length > MAX_RUBBLE_PILES) this.rubblePiles.shift();
            this.rubbleVersion++;
          }
        } else if (ev.k === 'wreck') {
          const id = ev.id ?? 0;
          const wx = ev.x ?? 0;
          const wz = ev.z ?? 0;
          if (!this.wreckage.some((w) => w.id === id)) {
            this.wreckage.push({
              id,
              x: wx,
              y: this.map.getHeightAtWorld(wx, wz),
              z: wz,
              yaw: ev.yaw ?? 0,
              scale: ev.scale ?? 1,
              colorStyle: ev.colorStyle ?? 0,
              bornAt: this.time,
              smokeUntil: this.time + 18,
            });
            if (this.wreckage.length > MAX_WRECKAGE) this.wreckage.shift();
            this.wreckageVersion++;
          }
        } else if (ev.k === 'selSwap') {
          if (ev.team !== undefined && ev.oldId !== undefined && ev.newId !== undefined) {
            this._selectionSwaps.push({ team: ev.team, oldId: ev.oldId, newId: ev.newId });
          }
        } else if (ev.k === 'loss') {
          const lossKind = ev.kind === 'building' ? 'building' : 'unit';
          const lossId = typeof ev.id === 'number' ? ev.id : 0;
          const lossTeam = typeof ev.team === 'number' ? ev.team : -1;
          if (lossId > 0 && lossTeam >= 0) {
            this._recentLosses.push({
              kind: lossKind,
              id: lossId,
              type: typeof ev.type === 'string' ? ev.type : 'unknown',
              team: lossTeam,
              x: typeof ev.x === 'number' ? ev.x : 0,
              z: typeof ev.z === 'number' ? ev.z : 0,
              killerTeam: typeof ev.killerTeam === 'number' ? ev.killerTeam : null,
              tick: typeof ev.tick === 'number' ? ev.tick : this.tick,
            });
            if (this._recentLosses.length > 128) {
              this._recentLosses.shift();
            }
          }
        }
      }
    }

    this._ensureCrystalObstructGrid();
    this._rebuildEntityIndexMaps();
    this._rebuildDiplomacyMatrices();
    this._rebuildUnitSpatialGrid();
    this._updateFog();
    return true;
  },
};
