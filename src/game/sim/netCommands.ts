/**
 * Authoritative multiplayer net command execution, snapshot packing, and client interpolation step.
 */

import { clamp, lerp, lerpAngle } from '../../engine/math.js';
import { SIM_DT, BASE_ALLOY_STORAGE, BUILDINGS, UNITS } from '../config.js';
import { MAPGEN_VERSION, type CommandFailure, type NetCommandName, type NetSnapshot } from '../types.js';
import type { SimBuildingState, SimNetEvent, Simulation } from '../simulation.js';
import { serializeWaypoints } from './commands.js';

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
        const tx = Number(p.tx);
        const tz = Number(p.tz);
        if (!Number.isFinite(tx) || !Number.isFinite(tz)) return { code: 'BLOCKED_TERRAIN' };
        if (!this.buildings.some((b) => b.team === team && b.hp > 0)) return null;
        const placement = this.getPlacementFailureReason(team, type, tx, tz);
        return placement ? { code: placement } : null;
      }
      case 'tradeMarket': {
        const amt = Number(p.amount ?? p.vtxOrAlloyAmount ?? 100);
        const action = typeof p.action === 'string' && p.action ? p.action : 'buy_alloy';
        return this.strategy?.getTradeFailureReason?.(team, action, amt) ?? null;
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
        const u = this.units.find((item) => item && item.id === id && item.hp > 0 && item.team === team);
        if (u) out.push(u.id);
      }
      return out;
    };

    const ownBuilding = (buildingId: unknown): SimBuildingState | null => {
      if (buildingId == null) return null;
      return this.buildings.find((b) => b && b.id === buildingId && b.hp > 0 && b.team === team) || null;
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
          const ax = typeof p.ax === 'number' ? p.ax : wx;
          const az = typeof p.az === 'number' ? p.az : wz;
          const bx = typeof p.bx === 'number' ? p.bx : undefined;
          const bz = typeof p.bz === 'number' ? p.bz : undefined;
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
          !Number.isFinite(tx) ||
          typeof tz !== 'number' ||
          !Number.isFinite(tz)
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
          const u = this.units.find((item) => item.id === ids[i]);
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
          const u = this.units.find((item) => item.id === ids[i]);
          if (u && this.worldMechanics.enterGarrison(u, sp.id)) anyImmediate = true;
        }
        if (!anyImmediate) {
          this.issueMove(ids, sp.x, sp.z, { attackMove: false });
          for (let i = 0; i < ids.length; i++) {
            const u = this.units.find((item) => item.id === ids[i]);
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
          const u = this.units.find((item) => item.id === ids[i]);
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
          const u = this.units.find((item) => item.id === ids[i]);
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
        const rig = this.units.find((u) => ids.includes(u.id) && (u.type === 'towrig' || UNITS[u.type]?.isTowRig));
        if (!rig || !this.strategy) return false;
        return Boolean(this.strategy.towTarget(rig, p.targetId));
      }

      case 'sabotageFactory': {
        const ids = ownUnitIds(p.unitIds ?? p.ids ?? (p.sapperId != null ? [p.sapperId] : []));
        const sapper = this.units.find((u) => ids.includes(u.id) && (u.type === 'engineer' || u.isEngineer));
        const bTarget = this.buildings.find((b) => b && b.id === (p.buildingId ?? p.targetId));
        if (!sapper || !bTarget || !this.strategy) return false;
        return Boolean(this.strategy.sabotageFactory(sapper, bTarget));
      }

      default:
        return false;
    }
  },

  packNetSnapshot(this: Simulation, lastEventSeq = 0): NetSnapshot {
    const r1 = (n: number | undefined): number => Math.round((n || 0) * 10) / 10;
    const r2 = (n: number | undefined): number => Math.round((n || 0) * 100) / 100;

    const teams = this.teams.map((t, idx) => ({
      id: t.id,
      faction: t.faction,
      colorIndex: t.colorIndex,
      allianceTeam: t.allianceTeam,
      isHuman: Boolean(t.isHuman),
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
      if ((ev.seq ?? 0) > lastEventSeq) events.push(ev);
    }

    return {
      mapgenVersion: this.map?.mapgenVersion ?? MAPGEN_VERSION,
      eventSeq: this._netEventSeq,
      tick: this.tick,
      time: r2(this.time),
      winner: this.winner,
      gameOver: Boolean(this.gameOver),
      teams,
      units,
      buildings,
      activeSwarms,
      repairDrones,
      unitRepairDrones,
      salvageNodes,
      scrapFields,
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
      victoryReason: this.victoryReason || null,
      relics: this.relics?.packNet?.() || null,
      caches: this.caches?.packNet?.() || null,
      worldMechanics: this.worldMechanics?.packNet?.() || null,
      disasters: this.disasters?.packNet?.() || null,
      sleepers: this.sleepers?.packNet?.() || null,
      hazards: this.hazards?.packNet?.() || null,
      strategy: this.strategy?.packNet?.() || null,
      events,
    };
  },

  stepNetClient(this: Simulation, dt = SIM_DT): void {
    const stepDt = typeof dt === 'number' && Number.isFinite(dt) && dt > 0 ? Math.min(dt, 0.1) : SIM_DT;
    const alpha = Math.min(1.0, stepDt * 14.0);

    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u) continue;
      u.prevX = u.x;
      u.prevZ = u.z;
      u.prevYaw = u.yaw;
      if (u._netX !== undefined && Number.isFinite(u._netX) && u._netZ !== undefined && Number.isFinite(u._netZ)) {
        const dx = u._netX - u.x;
        const dz = u._netZ - u.z;
        if (dx * dx + dz * dz > 100) {
          u.x = u._netX;
          u.z = u._netZ;
        } else {
          u.x += dx * alpha;
          u.z += dz * alpha;
        }
        u.y = lerp(u.y, u._netY ?? u.y, alpha);
        u.yaw = lerpAngle(u.yaw, u._netYaw ?? u.yaw, alpha);
        u.turretYaw = lerpAngle(u.turretYaw, u._netTurretYaw ?? u.yaw, alpha);
        const moved = Math.hypot(u.x - u.prevX, u.z - u.prevZ);
        u.walkPhase += moved * 2.2;
      }
      u.hitFlash = Math.max(0, (u.hitFlash || 0) - stepDt * 6);
    }

    for (let i = 0; i < this.buildings.length; i++) {
      const b = this.buildings[i];
      if (!b) continue;
      b.animPhase = (b.animPhase || 0) + stepDt;
      b.hitFlash = Math.max(0, (b.hitFlash || 0) - stepDt * 6);
    }

    for (let i = 0; i < this.activeSwarms.length; i++) {
      const s = this.activeSwarms[i];
      if (!s) continue;
      s.prevX = s.x;
      s.prevY = s.y;
      s.prevZ = s.z;
      s.timer = (s.timer || 0) + stepDt;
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
