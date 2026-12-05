/**
 * Network client snapshot application and entity reconciliation.
 */

import { TILE_SIZE } from '../../engine/math.js';
import { BASE_ALLOY_STORAGE, BUILDINGS, REPAIR_CONFIG } from '../config.js';
import { MUTATOR_DEFAULTS } from '../expansionConfig.js';
import { MAPGEN_VERSION, type NetSnapshot } from '../types.js';
import type {
  SimActiveSwarm,
  SimBuildingState,
  SimEffect,
  SimNetEvent,
  SimReconZone,
  SimRepairDrone,
  SimScrapField,
  SimUnitRepairDrone,
  SimUnitState,
  Simulation,
} from '../simulation.js';
import { MAX_RUBBLE_PILES, MAX_WRECKAGE } from './propsAndCraters.js';
import { restoreWaypoints } from './commands.js';
import { restoreLaunchingRocket } from './buildingsAndPowers.js';
import { getSimNetInterpState, type NetBuildingInterpFields, type NetDeltaSnapshot } from './netCommands.js';

interface OptimisticQueueEntry {
  id?: string;
  type: string;
  progress: number;
  buildTime: number;
  _optCreatedAt?: number;
  _optBaseCount?: number;
  _optCost?: number;
  _optAlloy?: number;
}

function mergeIncomingQueue(
  prevQueue: OptimisticQueueEntry[] | undefined,
  incomingRaw: Array<{ id?: string; type: string; progress: number; buildTime: number }>,
  completedResearch?: Set<string>
): Array<{ id?: string; type: string; progress: number; buildTime: number }> {
  const incoming = incomingRaw.map((q) => ({ ...q }));
  if (!Array.isArray(prevQueue) || prevQueue.length === 0) return incoming;
  let hasOptimistic = false;
  for (let i = 0; i < prevQueue.length; i++) {
    if (prevQueue[i]?._optCreatedAt !== undefined) {
      hasOptimistic = true;
      break;
    }
  }
  if (!hasOptimistic) return incoming;
  const nowMs = Date.now();
  const incomingCounts = new Map<string, number>();
  for (let i = 0; i < incoming.length; i++) {
    const key = incoming[i].type || incoming[i].id || '';
    incomingCounts.set(key, (incomingCounts.get(key) || 0) + 1);
  }
  for (let i = 0; i < prevQueue.length; i++) {
    const opt = prevQueue[i];
    if (opt._optCreatedAt === undefined) continue;
    if (nowMs - opt._optCreatedAt >= 1500) continue;
    if (completedResearch && completedResearch.has(opt.id || opt.type)) continue;
    const key = opt.type || opt.id || '';
    if ((incomingCounts.get(key) || 0) <= (opt._optBaseCount ?? 0)) {
      incoming.push({ ...opt });
    }
  }
  return incoming;
}

export const netSnapshotApplyMethods = {
  applyNetSnapshot(this: Simulation, snap: NetSnapshot): boolean {
    if (!snap || typeof snap !== 'object') return false;
    // NetSession refuses a mismatched host at hello, lobby state and match start, and disconnects
    // on the first mismatched snapshot. This is a quiet backstop: refuse like any other invalid input.
    const expectedMapgen = this.map?.mapgenVersion ?? MAPGEN_VERSION;
    if (snap.mapgenVersion !== expectedMapgen) return false;

    const deltaSnap = snap as NetDeltaSnapshot;
    const isDelta = Boolean(deltaSnap.delta);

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
    if (snap.winner !== undefined) this.winner = snap.winner;
    if (snap.gameOver !== undefined) this.gameOver = Boolean(snap.gameOver);

    // 1. Sync team state & stats
    const lt = this.localTeam ?? 0;
    if (Array.isArray(snap.teams)) {
      for (let i = 0; i < snap.teams.length; i++) {
        const st = snap.teams[i] as Partial<NetSnapshot['teams'][number]> | null | undefined;
        const ts = this.teams[i];
        if (!ts || !st) continue;
        const prevLow = Boolean(ts.lowPower);
        if (st.credits !== undefined) ts.credits = st.credits;
        if (st.alloy !== undefined) ts.alloy = st.alloy;
        if (st.alloyIncome !== undefined) ts.alloyIncome = st.alloyIncome;
        if (st.alloyDrain !== undefined) ts.alloyDrain = st.alloyDrain;
        else if (!isDelta) ts.alloyDrain = 0;
        if (st.vtxRelayIncome !== undefined) ts.vtxRelayIncome = st.vtxRelayIncome;
        else if (!isDelta) ts.vtxRelayIncome = 0;
        if (st.storageCap !== undefined) ts.storageCap = st.storageCap;
        if (st.alloyStorageCap !== undefined) ts.alloyStorageCap = st.alloyStorageCap;
        else if (!ts.alloyStorageCap) ts.alloyStorageCap = BASE_ALLOY_STORAGE;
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
        if (st.isHuman !== undefined) {
          ts.isHuman = Boolean(st.isHuman);
          ts.isAI = !ts.isHuman;
        }
        if (Array.isArray(st.research)) {
          ts.research = new Set(st.research);
        }
        if (st.queues) {
          ts.queues = {
            building:
              st.queues.building !== undefined
                ? mergeIncomingQueue(ts.queues?.building as OptimisticQueueEntry[], st.queues.building)
                : ts.queues.building,
            droid:
              st.queues.droid !== undefined
                ? mergeIncomingQueue(ts.queues?.droid as OptimisticQueueEntry[], st.queues.droid)
                : ts.queues.droid,
            vehicle:
              st.queues.vehicle !== undefined
                ? mergeIncomingQueue(ts.queues?.vehicle as OptimisticQueueEntry[], st.queues.vehicle)
                : ts.queues.vehicle,
            research:
              st.queues.research !== undefined
                ? mergeIncomingQueue(ts.queues?.research as OptimisticQueueEntry[], st.queues.research, ts.research)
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
      const existingById = new Map<number, SimUnitState>();
      for (let i = 0; i < this.units.length; i++) {
        existingById.set(this.units[i].id, this.units[i]);
      }
      const seenUnitIds = new Set<number>();

      for (let i = 0; i < snap.units.length; i++) {
        const row = snap.units[i];
        const id = row[0] as number;
        if (isDelta && Array.isArray(row[1])) {
          const u = existingById.get(id);
          if (!u) continue;
          const patch = row[1] as unknown[];
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            switch (col) {
              case 2:
                u.team = val as number;
                break;
              case 3:
                u._netX = val as number;
                break;
              case 4:
                u._netY = val as number;
                break;
              case 5:
                u._netZ = val as number;
                break;
              case 6:
                u._netYaw = val as number;
                break;
              case 7: {
                const nextHp = val as number;
                if (nextHp < u.hp) {
                  u.hitFlash = 1.0;
                  if (u.team === lt && this._simInitialized) {
                    this.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
                  }
                }
                u.hp = nextHp;
                break;
              }
              case 8:
                u.maxHp = val as number;
                break;
              case 9:
                u.state = val as string;
                break;
              case 10:
                u.cargo = (val as number) || 0;
                break;
              case 11:
                u.kills = (val as number) || 0;
                break;
              case 12:
                u._netTurretYaw = val as number;
                break;
              case 13:
                u.vetRank = (val as number) || 0;
                break;
              case 14:
                u.empTimer = (val as number) || 0;
                break;
              case 15:
                if (val !== undefined) u.droneReserve = val as number;
                break;
              case 16:
                if (val !== undefined) u.droneMax = val as number;
                break;
              case 17:
                u.selfRepairActive = Boolean(val);
                break;
              case 18:
                u.waypoints = restoreWaypoints(val);
                break;
              case 19:
                if (val !== undefined) u.selfRepairDrones = val as number;
                break;
              case 20:
                if (val !== undefined) u.selfRepairDronesMax = val as number;
                break;
              default:
                break;
            }
          }
          continue;
        }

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

        seenUnitIds.add(id);
        let u = existingById.get(id);
        if (u) {
          if (hp < u.hp) {
            u.hitFlash = 1.0;
            if (u.team === lt && this._simInitialized) {
              this.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack');
            }
          }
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
          u._netX = x;
          u._netY = y;
          u._netZ = z;
          u._netYaw = yaw;
          u._netTurretYaw = turretYaw;
        } else {
          u = this.spawnUnit(team, type, x, z, yaw) ?? undefined;
          if (u) {
            u.id = id;
            u.x = x;
            u.y = y;
            u.z = z;
            u.prevX = x;
            u.prevZ = z;
            u.yaw = yaw;
            u.prevYaw = yaw;
            u.turretYaw = turretYaw;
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
            u._netX = x;
            u._netY = y;
            u._netZ = z;
            u._netYaw = yaw;
            u._netTurretYaw = turretYaw;
            existingById.set(id, u);
          }
        }
      }

      if (isDelta) {
        if (Array.isArray(deltaSnap.removedUnits) && deltaSnap.removedUnits.length > 0) {
          const removedSet = new Set(deltaSnap.removedUnits);
          for (let i = this.units.length - 1; i >= 0; i--) {
            if (removedSet.has(this.units[i].id)) {
              this.units.splice(i, 1);
            }
          }
        }
      } else {
        for (let i = this.units.length - 1; i >= 0; i--) {
          if (!seenUnitIds.has(this.units[i].id)) {
            this.units.splice(i, 1);
          }
        }
      }
    }

    // 3. Reconcile buildings by ID
    let buildingsChanged = false;
    let localInfluenceChanged = false;
    if (Array.isArray(snap.buildings)) {
      const existingBld = new Map<number, SimBuildingState>();
      for (let i = 0; i < this.buildings.length; i++) {
        existingBld.set(this.buildings[i].id, this.buildings[i]);
      }
      const seenBldIds = new Set<number>();

      for (let i = 0; i < snap.buildings.length; i++) {
        const row = snap.buildings[i];
        const id = row[0] as number;
        if (isDelta && Array.isArray(row[1])) {
          const existing = existingBld.get(id) as (SimBuildingState & NetBuildingInterpFields) | undefined;
          if (!existing) continue;
          const patch = row[1] as unknown[];
          const wasConstructing = (existing.buildProgress ?? 1.0) < 1.0;
          let nextBuildProg = existing.buildProgress ?? 1.0;
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            switch (col) {
              case 2: {
                const nextTeam = val as number;
                if (existing.team !== nextTeam) {
                  if (existing.team === this.localTeam || nextTeam === this.localTeam) {
                    localInfluenceChanged = true;
                  }
                  existing.team = nextTeam;
                  buildingsChanged = true;
                }
                break;
              }
              case 5: {
                const nextHp = val as number;
                if (nextHp < existing.hp) {
                  existing.hitFlash = 1.0;
                  if (existing.team === lt && this._simInitialized) {
                    this.pushAlertPing(
                      'attack',
                      existing.x,
                      existing.z,
                      'BASE UNDER ATTACK',
                      'under_attack',
                      undefined,
                      {
                        voiced: existing.type !== 'yard',
                      }
                    );
                  }
                }
                existing.hp = nextHp;
                break;
              }
              case 6:
                existing.maxHp = val as number;
                break;
              case 7:
                nextBuildProg = (val as number | undefined) ?? 1.0;
                existing.constructing = nextBuildProg < 1.0;
                existing.buildAnim = nextBuildProg;
                existing.buildProgress = nextBuildProg;
                break;
              case 8:
                existing._netTurretYaw = (val as number | undefined) ?? 0;
                break;
              case 11:
                existing.poweredOff = Boolean(val);
                break;
              case 12:
                existing.repairing = Boolean(val);
                break;
              case 13:
                if (val !== undefined) existing.droneReserve = val as number;
                break;
              case 14:
                if (val !== undefined) existing.droneMax = val as number;
                break;
              case 15:
                existing.wallTier = (val as number) || 1;
                break;
              case 16:
                existing.wallMask = (val as number) || 0;
                break;
              case 17:
                existing._netGateOpen = (val as number) || 0;
                break;
              case 18:
                existing.selfRepairActive = Boolean(val);
                break;
              case 19:
                existing.packing = Boolean(val);
                existing.packDuration = 3.0;
                break;
              case 20:
                existing.packProgress = (val as number) || 0;
                existing.packDuration = 3.0;
                break;
              case 21: {
                const rx = val as number | null | undefined;
                if (typeof rx === 'number' && Number.isFinite(rx)) {
                  existing.rallyPoint = { x: rx, z: existing.rallyPoint?.z ?? existing.z };
                } else {
                  existing.rallyPoint = null;
                }
                break;
              }
              case 22: {
                const rz = val as number | null | undefined;
                if (typeof rz === 'number' && Number.isFinite(rz)) {
                  existing.rallyPoint = { x: existing.rallyPoint?.x ?? existing.x, z: rz };
                } else {
                  existing.rallyPoint = null;
                }
                break;
              }
              case 23:
                existing.yardTier = (val as number) || 1;
                break;
              case 24:
                existing.upgradingTier = (val as number) || 0;
                break;
              case 25:
                existing.upgradeProgress = (val as number) || 0;
                break;
              case 26:
                if (val) existing.rocketStage = val as string;
                break;
              case 27:
                existing.rocketProgress = (val as number | undefined) || 0;
                break;
              case 28:
                if (existing.type === 'launchpad') existing.flightCount = (val as number | undefined) || 0;
                break;
              case 29:
                if (existing.type === 'launchpad' && typeof val === 'number' && Number.isFinite(val)) {
                  existing._netCatchCarriageY = val;
                }
                break;
              case 30:
                if (existing.type === 'launchpad' && typeof val === 'number' && Number.isFinite(val)) {
                  existing._netCatchArmClose = val;
                }
                break;
              case 31:
                if (existing.type === 'launchpad') {
                  existing.missionPhase = ((val as string | undefined) || '') as SimBuildingState['missionPhase'];
                }
                break;
              default:
                break;
            }
          }
          if (wasConstructing && nextBuildProg >= 1.0 && existing.team === this.localTeam) {
            localInfluenceChanged = true;
            if (this._simInitialized) {
              this._emitAudioEvent({
                kind: 'build_complete',
                faction: this._getTeamFactionId(existing.team),
                wx: existing.x,
                wz: existing.z,
              });
              this._emitAudioEvent({
                kind: 'announce',
                cue: 'construction_complete',
                faction: this._getTeamFactionId(existing.team),
                wx: existing.x,
                wz: existing.z,
                label: 'CONSTRUCTION COMPLETE',
              });
            }
          }
          continue;
        }

        const type = row[1] as string;
        const team = row[2] as number;
        const tx = row[3] as number;
        const tz = row[4] as number;
        const hp = row[5] as number;
        const maxHp = row[6] as number;
        const buildProgress = (row[7] as number | undefined) ?? 1.0;
        const turretYaw = (row[8] as number | undefined) ?? 0;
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
        const rocketStage = (row[26] as string | undefined) || undefined;
        const rocketProgress = (row[27] as number | undefined) || 0;
        const flightCount = (row[28] as number | undefined) || 0;
        const catchCarriageY = row[29] as number | undefined;
        const catchArmClose = row[30] as number | undefined;
        const missionPhase = (row[31] as string | undefined) || '';

        seenBldIds.add(id);
        const existing = existingBld.get(id) as (SimBuildingState & NetBuildingInterpFields) | undefined;
        if (existing) {
          if (hp < existing.hp) {
            existing.hitFlash = 1.0;
            if (existing.team === lt && this._simInitialized) {
              // Same yard rule as the host path in combatDamage.ts: ping and toast, no second voice line
              this.pushAlertPing('attack', existing.x, existing.z, 'BASE UNDER ATTACK', 'under_attack', undefined, {
                voiced: existing.type !== 'yard',
              });
            }
          }
          if (existing.team !== team) {
            if (existing.team === this.localTeam || team === this.localTeam) {
              localInfluenceChanged = true;
            }
            existing.team = team;
          }
          const wasConstructing = (existing.buildProgress ?? 1.0) < 1.0;
          existing.hp = hp;
          existing.maxHp = maxHp;
          existing.constructing = buildProgress < 1.0;
          existing.buildAnim = buildProgress;
          existing.buildProgress = buildProgress;
          existing._netTurretYaw = turretYaw;
          existing.poweredOff = poweredOff;
          existing.repairing = repairing;
          existing.selfRepairActive = selfRepairActive;
          existing.packing = packing;
          existing.packProgress = packProgress;
          existing.packDuration = 3.0;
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
          if (rocketStage) existing.rocketStage = rocketStage;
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
          const def = BUILDINGS[type];
          if (!def) continue;
          const wx = (tx + def.w * 0.5) * TILE_SIZE;
          const wz = (tz + def.h * 0.5) * TILE_SIZE;
          const wy = this.map.getHeightAtWorld(wx, wz);
          const ts = this.teams[team];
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
            buildAnim: buildProgress,
            buildProgress,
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
            packDuration: 3.0,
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
          };
          this.buildings.push(created);
          existingBld.set(id, created);
          buildingsChanged = true;
          if (team === this.localTeam && buildProgress >= 1.0) localInfluenceChanged = true;
        }
      }

      if (isDelta) {
        if (Array.isArray(deltaSnap.removedBuildings) && deltaSnap.removedBuildings.length > 0) {
          const removedSet = new Set(deltaSnap.removedBuildings);
          for (let i = this.buildings.length - 1; i >= 0; i--) {
            if (removedSet.has(this.buildings[i].id)) {
              if (this.buildings[i].team === this.localTeam) localInfluenceChanged = true;
              this.buildings.splice(i, 1);
              buildingsChanged = true;
            }
          }
        }
      } else {
        for (let i = this.buildings.length - 1; i >= 0; i--) {
          if (!seenBldIds.has(this.buildings[i].id)) {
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
        if (isDelta && Array.isArray(row[1])) {
          const existing = existingSwarms.get(id);
          if (!existing) continue;
          const patch = row[1] as unknown[];
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            if (col === 1) existing.team = val as number;
            else if (col === 2) existing.faction = (val as string) || 'ironbloom';
            else if (col === 3) existing._netX = val as number;
            else if (col === 4) existing._netY = val as number;
            else if (col === 5) existing._netZ = val as number;
            else if (col === 6) existing.targetX = val as number;
            else if (col === 7) existing.targetZ = val as number;
            else if (col === 8) existing.count = val as number;
            else if (col === 9) existing.maxCount = val as number;
            else if (col === 10) existing.phase = (val as string) || 'outbound';
            else if (col === 11) existing.launcherId = (val as number | null | undefined) ?? null;
          }
          continue;
        }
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

        const existing = existingSwarms.get(id);
        if (existing) {
          existing.team = team;
          existing.faction = faction;
          existing.targetX = targetX;
          existing.targetZ = targetZ;
          existing.count = count;
          existing.maxCount = maxCount;
          existing.phase = phase;
          existing.launcherId = launcherId;
          existing._netX = x;
          existing._netY = y;
          existing._netZ = z;
          if (!isDelta) nextSwarms.push(existing);
        } else {
          const created: SimActiveSwarm = {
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
          existingSwarms.set(id, created);
          if (isDelta) this.activeSwarms.push(created);
          else nextSwarms.push(created);
        }
      }
      if (isDelta) {
        if (Array.isArray(deltaSnap.removedSwarms) && deltaSnap.removedSwarms.length > 0) {
          const rem = new Set(deltaSnap.removedSwarms);
          this.activeSwarms = this.activeSwarms.filter((s) => !rem.has(s.id));
        }
      } else {
        this.activeSwarms = nextSwarms;
      }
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
        if (isDelta && Array.isArray(row[1])) {
          const existing = existingDrones.get(id);
          if (!existing) continue;
          const patch = row[1] as unknown[];
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            if (col === 1) existing.team = val as number;
            else if (col === 2) existing.depotId = val as number;
            else if (col === 3) existing._netX = val as number;
            else if (col === 4) existing._netY = val as number;
            else if (col === 5) existing._netZ = val as number;
            else if (col === 6) existing._netYaw = (val as number | undefined) ?? 0;
            else if (col === 7) existing.hp = val as number;
            else if (col === 8) existing.maxHp = val as number;
            else if (col === 9) existing.phase = (val as string) || 'outbound';
            else if (col === 10) existing.beamActive = Boolean(val);
            else if (col === 11) existing.beamX = (val as number | undefined) ?? existing.x;
            else if (col === 12) existing.beamY = (val as number | undefined) ?? existing.y;
            else if (col === 13) existing.beamZ = (val as number | undefined) ?? existing.z;
          }
          continue;
        }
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
          if (!isDelta) nextDrones.push(existing);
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
          if (isDelta) this.repairDrones.push(created);
          else nextDrones.push(created);
        }
      }
      if (isDelta) {
        if (Array.isArray(deltaSnap.removedRepairDrones) && deltaSnap.removedRepairDrones.length > 0) {
          const rem = new Set(deltaSnap.removedRepairDrones);
          this.repairDrones = this.repairDrones.filter((d) => !rem.has(d.id));
        }
      } else {
        this.repairDrones = nextDrones;
      }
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
        if (isDelta && Array.isArray(row[1])) {
          const existing = existingMicro.get(id);
          if (!existing) continue;
          const patch = row[1] as unknown[];
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            if (col === 1) existing.team = val as number;
            else if (col === 2) existing.ownerUnitId = val as number;
            else if (col === 3) existing.slotIndex = (val as number | undefined) ?? 0;
            else if (col === 4) existing.slotCount = (val as number | undefined) ?? 1;
            else if (col === 5) existing._netX = val as number;
            else if (col === 6) existing._netY = val as number;
            else if (col === 7) existing._netZ = val as number;
            else if (col === 8) existing._netYaw = (val as number | undefined) ?? 0;
            else if (col === 9) existing.hp = val as number;
            else if (col === 10) existing.maxHp = val as number;
            else if (col === 11) existing.phase = ((val as string) || 'darting') as SimUnitRepairDrone['phase'];
            else if (col === 12) existing.beamActive = Boolean(val);
            else if (col === 13) existing.beamX = (val as number | undefined) ?? existing.x;
            else if (col === 14) existing.beamY = (val as number | undefined) ?? existing.y;
            else if (col === 15) existing.beamZ = (val as number | undefined) ?? existing.z;
            else if (col === 16) existing.orbitSeed = (val as number | undefined) ?? 0;
          }
          continue;
        }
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
          if (!isDelta) nextMicro.push(existing);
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
          if (isDelta) this.unitRepairDrones.push(created);
          else nextMicro.push(created);
        }
      }
      if (isDelta) {
        if (Array.isArray(deltaSnap.removedUnitRepairDrones) && deltaSnap.removedUnitRepairDrones.length > 0) {
          const rem = new Set(deltaSnap.removedUnitRepairDrones);
          this.unitRepairDrones = this.unitRepairDrones.filter((d) => !rem.has(d.id));
        }
      } else {
        this.unitRepairDrones = nextMicro;
      }
    }

    // 4. Sync Salvage Relays, Orbital Satellite & Recon Zones
    if (Array.isArray(snap.salvageNodes)) {
      for (let i = 0; i < snap.salvageNodes.length; i++) {
        const row = snap.salvageNodes[i];
        const sn = this.salvageNodes.find((n) => n.id === row[0]) || (!isDelta ? this.salvageNodes[i] : undefined);
        if (!sn) continue;
        if (isDelta && Array.isArray(row[1])) {
          const patch = row[1] as unknown[];
          for (let p = 0; p + 1 < patch.length; p += 2) {
            const col = patch[p] as number;
            const val = patch[p + 1];
            if (col === 1) {
              const nextOwner = val as number;
              if (sn.owner !== nextOwner) {
                if (sn.owner === this.localTeam || nextOwner === this.localTeam) {
                  localInfluenceChanged = true;
                }
                sn.owner = nextOwner;
              }
            } else if (col === 2) {
              sn.captureTeam = val as number;
            } else if (col === 3) {
              sn.captureProgress = val as number;
            }
          }
          continue;
        }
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
      if (isDelta) {
        const existingScrap = new Map<number, SimScrapField>();
        let maxScrapId = this._nextScrapFieldId || 1;
        for (let i = 0; i < this.scrapFields.length; i++) {
          existingScrap.set(this.scrapFields[i].id, this.scrapFields[i]);
        }
        for (let i = 0; i < snap.scrapFields.length; i++) {
          const row = snap.scrapFields[i];
          const id = row[0] as number;
          if (Array.isArray(row[1])) {
            const sf = existingScrap.get(id);
            if (!sf) continue;
            const patch = row[1] as unknown[];
            for (let p = 0; p + 1 < patch.length; p += 2) {
              const col = patch[p] as number;
              const val = patch[p + 1];
              if (col === 6) sf.amount = val as number;
              else if (col === 7) sf.maxAmount = val as number;
              else if (col === 8) sf.isStarter = Boolean(val);
              else if (col === 9) sf.isWreckagePile = Boolean(val);
            }
          } else {
            const existingSf = existingScrap.get(id);
            const sf: SimScrapField = {
              id,
              tx: row[1] as number,
              tz: row[2] as number,
              x: row[3] as number,
              y: row[4] as number,
              z: row[5] as number,
              amount: row[6] as number,
              maxAmount: row[7] as number,
              isStarter: Boolean(row[8]),
              isWreckagePile: Boolean(row[9]),
            };
            if (existingSf) {
              Object.assign(existingSf, sf);
            } else {
              this.scrapFields.push(sf);
              existingScrap.set(id, sf);
            }
            if ((sf.id || 0) >= maxScrapId) maxScrapId = sf.id + 1;
          }
        }
        if (Array.isArray(deltaSnap.removedScrapFields) && deltaSnap.removedScrapFields.length > 0) {
          const rem = new Set(deltaSnap.removedScrapFields);
          this.scrapFields = this.scrapFields.filter((sf) => !rem.has(sf.id));
        }
        this._nextScrapFieldId = maxScrapId;
      } else {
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
          };
          nextScrap.push(sf);
          if ((sf.id || 0) >= maxScrapId) maxScrapId = sf.id + 1;
        }
        this.scrapFields = nextScrap;
        this._nextScrapFieldId = maxScrapId;
      }
    }

    if (localInfluenceChanged) {
      this._rebuildInfluenceField();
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
    if (snap.sleepers) this.sleepers?.applyNet?.(snap.sleepers);
    if (snap.hazards) this.hazards?.applyNet?.(snap.hazards);
    if (snap.strategy) this.strategy?.applyNet?.(snap.strategy);

    if (Array.isArray(snap.reconZones)) {
      this.reconZones = snap.reconZones.map((rz) => ({ ...(rz as unknown as SimReconZone) }));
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
          this.beams.push({
            kind: ev.kind || 'rail',
            x0: ev.x0 ?? 0,
            y0: ev.y0 ?? 0,
            z0: ev.z0 ?? 0,
            x1: ev.x1 ?? 0,
            y1: ev.y1 ?? 0,
            z1: ev.z1 ?? 0,
            team: ev.team ?? 0,
            life: ev.life || 0.3,
            maxLife: ev.maxLife || ev.life || 0.3,
          });
        } else if (ev.k === 'prop') {
          const prop = ev.propId != null ? this._propById.get(ev.propId) : undefined;
          if (prop && prop.state === 'intact') {
            prop.state = 'collapsing';
            prop.hp = 0;
            prop.collapseProgress = 0;
            this._collapsingProps.push(prop);
            this.propsVersion++;
            this._alertCivilians(prop.x, prop.z, 20);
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
        }
      }
    }

    this._rebuildEntityIndexMaps();
    this._rebuildDiplomacyMatrices();
    this._rebuildUnitSpatialGrid();
    this._updateFog();
    return true;
  },
};
