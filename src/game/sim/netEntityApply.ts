/** Apply guest rosters in two hot loops, preserving entity identity and packet order. */
import { TILE_SIZE, clamp } from '../../engine/math.js';
import {
  BASE_ALLOY_STORAGE,
  BUILDINGS,
  RECOIL_DECAY,
  RECOIL_KICK,
  UNIT_FIRE_REVEAL_SEC,
  resolveBuildingDef,
} from '../config.js';
import type { NetSnapshot } from '../types.js';
import type { SimBuildingState, SimUnitState, Simulation } from '../simulation.js';
import { guestVisibleSince } from './netVisibility.js';
import { restoreWaypoints } from './commands.js';
import { applySupportState, type SupportState } from './supportState.js';
import { applyChitinForm } from './factionMechanics.js';
import { restoreAirlift, type AirliftState } from './airlift.js';
import type { NetBuildingInterpFields } from './netCommands.js';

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

function sightBonus(team: Simulation['teams'][number] | undefined): number {
  return (team?.research.has('upg_sensors') ? 3 : 0) + (team?.research.has('upg_sat_optics') ? 4 : 0);
}

/** Refresh derived fields once per change, without replaying host research events or fog updates. */
export function refreshGuestResearch(sim: Simulation, unitTeams: number, sightTeams: number): void {
  for (const u of sim.units) {
    if (!(unitTeams & (1 << u.team))) continue;
    // The ordinary stat calculation also heals an increase in maximum HP.
    // The host has already included all damage and healing in the packet.
    const { hp, maxHp } = u;
    sim._recalcUnitStats(u);
    u.hp = hp;
    u.maxHp = maxHp;
  }
  if (!sightTeams) return;
  for (const b of sim.buildings) {
    if (!(sightTeams & (1 << b.team))) continue;
    const team = sim.teams[b.team];
    const def = resolveBuildingDef(b.type, team?.faction);
    if (def) b.sight = def.sight + sightBonus(team);
  }
}

export function reconcileGuestUnits(sim: Simulation, snap: NetSnapshot, localTeam: number): SimUnitState[] | undefined {
  if (!Array.isArray(snap.units)) return;
  const roster = changedRoster(sim.units, snap.units);
  let sappers: SimUnitState[] | undefined;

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
    let u = roster ? roster.byId.get(id) : sim.units[i];
    if (u) {
      if (u.type !== type && sim.teams[team]?.faction === 'chitin') {
        applyChitinForm(u, type, sim.teams[team].research);
      }
      if (hp < u.hp) {
        u.hitFlash = 1.0;
        if (u.team === localTeam && sim._simInitialized) {
          sim.pushAlertPing('unit_attack', u.x, u.z, 'UNIT UNDER ATTACK', 'unit_under_attack', 5.5, {
            textKey: 'alert.unitUnderAttack',
          });
        }
      }
    } else {
      u = sim.spawnUnit(team, type, x, z, yaw) ?? undefined;
      if (u) {
        // A row reappearing after an airlift is not a newly trained unit. The host already
        // included any actual production in its stats before reconciliation.
        if (sim.stats[team]) sim.stats[team].unitsBuilt--;
        if (snap.netSeq) guestVisibleSince.set(u, snap.netSeq);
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
      if (u.isEngineer || type === 'engineer') {
        u.engineerTargetId = null;
        if (state === 'ENGINEER_ACTION' && moveGoal) (sappers ??= []).push(u);
      }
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
      applySupportState(u, ufm?.support as SupportState | undefined);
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
    for (let i = sim.units.length - 1; i >= 0; i--) {
      if (!roster.seen.has(sim.units[i].id)) {
        sim.units.splice(i, 1);
      }
    }
  }
  return sappers;
}

/**
 * Direct and queued Sapper orders keep the exact building center as their move goal.
 * Resolve only friendly repairs after this snapshot's roster and diplomacy changes.
 * This keeps target IDs off the shared wire and distinguishes adjacent buildings.
 */
export function resolveGuestRepairTargets(sim: Simulation, sappers: SimUnitState[]): void {
  for (const u of sappers) {
    const goal = u.moveGoal;
    if (!goal || !sim.isAllyTeam(sim.localTeam, u.team)) continue;
    for (const b of sim.buildings) {
      if (b.x !== goal.x || b.z !== goal.z || b.hp <= 0) continue;
      if (sim.isAllyTeam(sim.localTeam, b.team) && sim.isAllyTeam(u.team, b.team)) u.engineerTargetId = b.id;
      break;
    }
  }
}

/** Return whether this roster changed the local building influence field. */
export function reconcileGuestBuildings(sim: Simulation, snap: NetSnapshot, localTeam: number): boolean {
  if (!Array.isArray(snap.buildings)) return false;
  let buildingsChanged = false;
  let localInfluenceChanged = false;
  const roster = changedRoster(sim.buildings, snap.buildings);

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
    const existing = (roster ? roster.byId.get(id) : sim.buildings[i]) as
      | (SimBuildingState & NetBuildingInterpFields)
      | undefined;
    if (existing) {
      if (hp < existing.hp) {
        existing.hitFlash = 1.0;
        if (existing.team === localTeam && sim._simInitialized) {
          // Same yard rule as the host path in combatDamage.ts: ping and toast, no second voice line
          sim.pushAlertPing('attack', existing.x, existing.z, 'BASE UNDER ATTACK', 'under_attack', undefined, {
            voiced: existing.type !== 'yard',
            textKey: 'alert.baseUnderAttackPing',
          });
        }
      }
      if (existing.team !== team) {
        if (existing.team === sim.localTeam || team === sim.localTeam) {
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
      existing.packDuration = sim.nomadic?.active ? sim.nomadic.getPackDurationSec() : 3.0;
      if (row.length > 21) {
        existing.rallyPoint =
          typeof rallyX === 'number' && Number.isFinite(rallyX) && typeof rallyZ === 'number' && Number.isFinite(rallyZ)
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
          sim.teams[team]
        );
      }
      if (wasConstructing && buildProgress >= 1.0 && team === sim.localTeam) {
        localInfluenceChanged = true;
        if (sim._simInitialized) {
          sim._emitAudioEvent({
            kind: 'build_complete',
            faction: sim._getTeamFactionId(team),
            wx: existing.x,
            wz: existing.z,
          });
          sim._emitAudioEvent({
            kind: 'announce',
            cue: 'construction_complete',
            faction: sim._getTeamFactionId(team),
            wx: existing.x,
            wz: existing.z,
            label: 'CONSTRUCTION COMPLETE',
          });
        }
      }
    } else {
      const ts = sim.teams[team];
      const def = resolveBuildingDef(type, ts?.faction) ?? BUILDINGS[type];
      if (!def) continue;
      const wx = (tx + def.w * 0.5) * TILE_SIZE;
      const wz = (tz + def.h * 0.5) * TILE_SIZE;
      const wy = sim.map.getHeightAtWorld(wx, wz);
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
        sight: def.sight + sightBonus(ts),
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
        allianceTeam: sim._getAlliance(team),
        droneMax: droneMax ?? (def.droneMax || 0),
        droneReserve: droneReserve ?? (def.droneMax || 0),
        droneDeployed: 0,
        repairing,
        selfRepairActive,
        packing,
        packProgress,
        packDuration: sim.nomadic?.active ? sim.nomadic.getPackDurationSec() : 3.0,
        unloading: false,
        sparkTimer: 0,
        animPhase: (id * 0.73) % (Math.PI * 2),
        rallyPoint:
          typeof rallyX === 'number' && Number.isFinite(rallyX) && typeof rallyZ === 'number' && Number.isFinite(rallyZ)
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
      sim.buildings.push(created);
      roster?.byId.set(id, created);
      buildingsChanged = true;
      if (team === sim.localTeam && buildProgress >= 1.0) localInfluenceChanged = true;
    }
  }

  if (roster) {
    for (let i = sim.buildings.length - 1; i >= 0; i--) {
      if (!roster.seen.has(sim.buildings[i].id)) {
        if (sim.buildings[i].team === sim.localTeam) localInfluenceChanged = true;
        sim.buildings.splice(i, 1);
        buildingsChanged = true;
      }
    }
  }

  if (buildingsChanged) {
    sim.pathfinder.updateBuildingObstacles(sim.buildings, sim.teams);
    sim._updateWallConnections();
  }

  return localInfluenceChanged;
}
