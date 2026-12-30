import { applyPropStates, destroyPropNow } from './propState.js';
import { applyFields, teamCooldowns } from './fieldSchema.js';
/**
 * Network client snapshot application and entity reconciliation.
 */

import { publishPropChange } from './propChanges.js';
import { TILE_SIZE, MAP_SIZE } from '../../engine/math.js';
import { applyDroneStatus } from './supportState.js';
import {
  BASE_ALLOY_STORAGE,
  REPAIR_CONFIG,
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
import { applyNetWorldState } from './netWorldSync.js';
import { MAX_RUBBLE_PILES, MAX_WRECKAGE } from './propsAndCraters.js';
import {
  reconcileGuestUnits,
  reconcileGuestBuildings,
  refreshGuestResearch,
  resolveGuestRepairTargets,
} from './netEntityApply.js';
import { campaignRivalTeam, recordAlertPingEntry, restoreTeamUpkeep } from './economy.js';
import { restoreLaunchingRocket } from './buildingsAndPowers.js';
import {
  getSimNetInterpState,
  type NetCampaignSnapshotFields,
  type NetDeltaSnapshot,
  type NetFactionSnapshotFields,
} from './netCommands.js';
import { shouldEnterDefeatedObserver } from '../observerGate.js';
import type { CraterMineEntry, PhotonicLinkEntry, ScrapCrateEntry, SlagPoolEntry } from './factionMechanics.js';
import { restoreCampaignTerrain } from '../campaign/deadWeight/terrain.js';
import { applySimCampaignState, type CampaignCheckpointSimLike } from '../campaign/checkpoints.js';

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
    if (snap.nextDebrisId && Number.isSafeInteger(snap.nextDebrisId) && snap.nextDebrisId > 0) {
      this._debrisSeq = snap.nextDebrisId;
    }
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
    const campaignSnap = (snap as NetSnapshot & NetCampaignSnapshotFields).campaign;
    const lt = this.localTeam ?? 0;
    let unitResearchChanged = 0;
    let sightResearchChanged = 0;
    if (Array.isArray(snap.teams)) {
      for (let i = 0; i < snap.teams.length; i++) {
        const st = snap.teams[i] as Partial<NetSnapshot['teams'][number]> | null | undefined;
        const ts = this.teams[i];
        if (!ts || !st) continue;
        const prevLow = Boolean(ts.lowPower);
        const rival = campaignSnap?.runtime?.flags['dw:revision']
          ? undefined
          : campaignRivalTeam(i, campaignSnap?.runtime?.scenarioId);
        if (rival) Object.assign(ts, rival);
        else if (typeof st.name === 'string' && st.name) ts.name = st.name;
        if (st.credits !== undefined) ts.credits = st.credits;
        if (st.alloy !== undefined) ts.alloy = st.alloy;
        if (st.alloyIncome !== undefined) ts.alloyIncome = st.alloyIncome;
        if (st.alloyDrain !== undefined) ts.alloyDrain = st.alloyDrain;
        else ts.alloyDrain = 0;
        restoreTeamUpkeep(ts, st);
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
        if (st.readyBuilding !== undefined) ts.readyBuilding = st.readyBuilding || null;
        if (st.defeated !== undefined) ts.defeated = Boolean(st.defeated);
        if (st.surrendered !== undefined) ts.surrendered = Boolean(st.surrendered);
        if (i === lt && this._simInitialized && !ts.defeated) {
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
          const previous = ts.research;
          const next = new Set(st.research);
          const sightChanged =
            previous.has('upg_sensors') !== next.has('upg_sensors') ||
            previous.has('upg_sat_optics') !== next.has('upg_sat_optics');
          if (sightChanged) sightResearchChanged |= 1 << i;
          if (
            sightChanged ||
            previous.has('upg_harv_boost') !== next.has('upg_harv_boost') ||
            previous.has('upg_rad_shield') !== next.has('upg_rad_shield') ||
            previous.has('upg_armor_hp') !== next.has('upg_armor_hp')
          ) {
            unitResearchChanged |= 1 << i;
          }
          ts.research = next;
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
        if (st.powerCooldowns) applyFields(teamCooldowns, ts.powerCooldowns, st.powerCooldowns);
        if (st.stats && this.stats[i]) {
          Object.assign(this.stats[i], st.stats);
        }
      }
    }

    // 2–3. Reconcile both rosters before looking up drones and salvage.
    const sappers = reconcileGuestUnits(this, snap, lt);
    let localInfluenceChanged = reconcileGuestBuildings(this, snap, lt);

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
        applyDroneStatus(nextDrones[nextDrones.length - 1], row[14]);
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
        nextMicro[nextMicro.length - 1].recentHullDamage = (row[17] as number[] | undefined)?.slice();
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
    }

    // All five rosters are current. Build the ID maps and count drones on
    // their new owners before influence, sleepers and strategy read them.
    this._rebuildEntityIndexMaps();
    if (localInfluenceChanged) {
      // Invalidate guest source and district tint caches on receipt, even
      // when multiple snapshots arrive between frames.
      this._influenceVersion++;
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
      const prevExploredMap = Boolean(this.mutators?.exploredMap);
      this.mutators = { ...MUTATOR_DEFAULTS, ...snap.mutators };
      if (this.mutators.exploredMap && !prevExploredMap) {
        this.fog?.revealAllExplored?.();
        if (Array.isArray(this.teamFogs)) {
          for (let ti = 0; ti < this.teamFogs.length; ti++) {
            this.teamFogs[ti]?.revealAllExplored?.();
          }
        }
      }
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
    if (Array.isArray(snap.visionReveals)) {
      this.visionReveals = snap.visionReveals.map((vr) => ({ ...vr }));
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
    if (snap.legends !== undefined) this.legends.restore(snap.legends);
    if (snap.relics) this.relics?.applyNet?.(snap.relics);
    if (snap.caches) this.caches?.applyNet?.(snap.caches);
    if (snap.worldMechanics) this.worldMechanics?.applyNet?.(snap.worldMechanics);
    if (snap.disasters) this.disasters?.applyNet?.(snap.disasters);
    if (campaignSnap) {
      applySimCampaignState(this as unknown as CampaignCheckpointSimLike, campaignSnap, { isNetClient: true });
    }

    if (snap.world) {
      applyNetWorldState(this, snap.world);
    }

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
            hostileTeams: ev.hostileTeams,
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
            if (
              aud.team === undefined ||
              lt < 0 ||
              shouldEnterDefeatedObserver(this) ||
              this.isAllyTeam(lt, aud.team)
            ) {
              this._emitAudioEvent(aud);
            }
          } else if (aud.kind === 'build_start') {
            const visible =
              aud.team !== undefined
                ? lt < 0 ||
                  shouldEnterDefeatedObserver(this) ||
                  this.isAllyTeam(lt, aud.team) ||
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
              destroyPropNow(this, prop);
            } else {
              prop.state = 'collapsing';
              prop.hp = 0;
              prop.collapseProgress = 0;
              this._collapsingProps.push(prop);
              this._crystalObstructDirty = true;
              publishPropChange(this, prop);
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
          this.createCrater(ev.wx ?? 0, ev.wz ?? 0, ev.radius, ev.depth, ev.time);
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
              bornAt: ev.time ?? this.time,
              smokeUntil: (ev.time ?? this.time) + 26,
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
              bornAt: ev.time ?? this.time,
              smokeUntil: (ev.time ?? this.time) + 18,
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

    // The exact field wins over the limited list of rounded impact events.
    if (restoreCampaignTerrain(this.map, campaignSnap?.terrain)) {
      this._mergeTerrainDirtyBounds(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
      this.crystalSim?.invalidateWorldHeights?.(0, MAP_SIZE - 1, 0, MAP_SIZE - 1);
      this.pathfinder?.invalidateReachabilityCache?.();
    }
    if (snap.propStates) applyPropStates(this, snap.propStates, true);
    this._ensureCrystalObstructGrid();
    this._rebuildDiplomacyMatrices();
    if (sappers) resolveGuestRepairTargets(this, sappers);
    this._rebuildUnitSpatialGrid();
    if (unitResearchChanged) refreshGuestResearch(this, unitResearchChanged, sightResearchChanged);
    this._updateFog();
    return true;
  },
};
