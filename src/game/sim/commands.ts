/**
 * Unit command issuance (move, patrol, attack, harvest, salvage, stop), rally points, and MCV pack/deploy.
 */

import { TILE_SIZE, MAP_SIZE, WORLD_SIZE, clamp } from '../../engine/math.js';
import { BUILDINGS, UNITS } from '../config.js';
import { BIOME } from '../mapGen.js';
import type { SimBuildingState, SimScrapField, SimUnitState, SimWaypoint, Simulation } from '../simulation.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../visibilityHelpers.js';
import { HARV_STATE, SALVAGER_STATE } from './harvesters.js';

export const VALID_STANCES = new Set(['aggressive', 'guard', 'hold']);

export type QueuedWaypointKind = 'move' | 'attack' | 'harvest' | 'salvage' | 'returnCargo';

export interface ExtendedWaypoint extends SimWaypoint {
  kind?: QueuedWaypointKind;
  targetId?: number | string | null;
  tx?: number;
  tz?: number;
  scrapFieldId?: number | null;
  refineryId?: number | null;
}

export const BUSY_QUEUE_STATES = new Set<string>([
  'MOVING',
  'ATTACK_MOVE',
  'ATTACKING',
  'ATTACK_PROP',
  'ENGINEER_ACTION',
  HARV_STATE.MOVE_TO_CRYSTAL,
  HARV_STATE.HARVESTING,
  HARV_STATE.RETURN_REFINERY,
  HARV_STATE.UNLOADING,
  SALVAGER_STATE.MOVE_TO_SCRAP,
  SALVAGER_STATE.GATHER_SCRAP,
  SALVAGER_STATE.RETURN_SMELTER,
  SALVAGER_STATE.UNLOAD_SCRAP,
]);

function isUnitBusyForQueue(u: SimUnitState): boolean {
  return BUSY_QUEUE_STATES.has(u.state) || (Array.isArray(u.waypoints) && u.waypoints.length > 0);
}

export function serializeWaypoints(
  waypoints: ReadonlyArray<SimWaypoint> | null | undefined,
  roundCoord = false
): Array<Record<string, unknown>> | undefined {
  if (!Array.isArray(waypoints) || waypoints.length === 0) return undefined;
  const r2 = (n: number): number => (roundCoord ? Math.round(n * 100) / 100 : n);
  const out: Array<Record<string, unknown>> = [];
  for (let i = 0; i < waypoints.length; i++) {
    const wp = waypoints[i] as ExtendedWaypoint | undefined;
    if (!wp || !Number.isFinite(wp.x) || !Number.isFinite(wp.z)) continue;
    const item: Record<string, unknown> = { x: r2(wp.x), z: r2(wp.z) };
    if (wp.attackMove) item.attackMove = true;
    if (wp.kind && wp.kind !== 'move') item.kind = wp.kind;
    if (wp.targetId != null) item.targetId = wp.targetId;
    if (typeof wp.tx === 'number' && Number.isFinite(wp.tx)) item.tx = wp.tx;
    if (typeof wp.tz === 'number' && Number.isFinite(wp.tz)) item.tz = wp.tz;
    if (wp.scrapFieldId != null) item.scrapFieldId = wp.scrapFieldId;
    if (wp.refineryId != null) item.refineryId = wp.refineryId;
    out.push(item);
  }
  return out.length > 0 ? out : undefined;
}

export function restoreWaypoints(raw: unknown): ExtendedWaypoint[] {
  if (!Array.isArray(raw)) return [];
  const out: ExtendedWaypoint[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i] as Record<string, unknown> | null | undefined;
    if (
      !item ||
      typeof item.x !== 'number' ||
      !Number.isFinite(item.x) ||
      typeof item.z !== 'number' ||
      !Number.isFinite(item.z)
    ) {
      continue;
    }
    const wp: ExtendedWaypoint = {
      x: item.x,
      z: item.z,
      attackMove: Boolean(item.attackMove),
    };
    if (
      item.kind === 'move' ||
      item.kind === 'attack' ||
      item.kind === 'harvest' ||
      item.kind === 'salvage' ||
      item.kind === 'returnCargo'
    ) {
      wp.kind = item.kind;
    }
    if (typeof item.targetId === 'number' || typeof item.targetId === 'string') {
      wp.targetId = item.targetId;
    }
    if (typeof item.tx === 'number' && Number.isFinite(item.tx)) wp.tx = item.tx;
    if (typeof item.tz === 'number' && Number.isFinite(item.tz)) wp.tz = item.tz;
    if (typeof item.scrapFieldId === 'number' && Number.isFinite(item.scrapFieldId)) {
      wp.scrapFieldId = item.scrapFieldId;
    }
    if (typeof item.refineryId === 'number' && Number.isFinite(item.refineryId)) {
      wp.refineryId = item.refineryId;
    }
    out.push(wp);
  }
  return out;
}

export const commandsMethods = {
  _computePathForUnit(this: Simulation, u: SimUnitState, tx: number, tz: number): Array<{ x: number; z: number }> {
    if (u.flying) {
      u.pathBlocked = false;
      u.pathBlockedReason = undefined;
      return [{ x: tx, z: tz }];
    }
    const movementClass = u.movementClass || (u.maglev ? 'hover' : 'ground');
    const path = this.pathfinder.findPathWorld(u.x, u.z, tx, tz, {
      teamAlliance: this._getAlliance(u.team),
      teamId: u.team,
      movementClass,
    });
    if (path.length > 0) {
      u.pathBlocked = false;
      u.pathBlockedReason = undefined;
      return path;
    }
    if (Math.hypot(tx - u.x, tz - u.z) > 1.5) {
      u.pathBlocked = true;
      u.pathBlockedReason = 'no_path';
    }
    return [{ x: tx, z: tz }];
  },

  setUnitStance(this: Simulation, unitIds: number | number[], stance: string): boolean {
    if (!VALID_STANCES.has(stance)) return false;
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    let changed = false;
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 ? cand : undefined;
      if (!u) continue;
      u.stance = stance;
      if (stance === 'guard') {
        u.guardAnchor = { x: u.x, z: u.z };
      } else {
        u.guardAnchor = null;
        if (stance === 'hold' && u.attackTargetId && u.weapon) {
          const tgt = this.findEntityById(u.attackTargetId);
          if (tgt) {
            const targetRadius = tgt.kind === 'building' ? Math.max(tgt.w ?? 1, tgt.h ?? 1) * 0.8 : tgt.radius || 0.5;
            if (Math.hypot(tgt.x - u.x, tgt.z - u.z) > this._getEffectiveRange(u.team, u.weapon, u) + targetRadius) {
              u.attackTargetId = null;
              u.path = [];
            }
          }
        }
      }
      changed = true;
    }
    return changed;
  },

  issueMove(
    this: Simulation,
    unitIds: number | number[],
    wx: number,
    wz: number,
    options: { attackMove?: boolean; queue?: boolean } = {}
  ): void {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return;
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const attackMove = !!options.attackMove;
    const queue = !!options.queue;
    const gx = clamp(wx, 1.0, WORLD_SIZE - 1.0);
    const gz = clamp(wz, 1.0, WORLD_SIZE - 1.0);

    const unitsToOrder: SimUnitState[] = [];
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      if (cand && cand.hp > 0) unitsToOrder.push(cand);
    }
    if (unitsToOrder.length === 0) return;

    const cols = Math.ceil(Math.sqrt(unitsToOrder.length));
    const spacing = 1.9;

    for (let i = 0; i < unitsToOrder.length; i++) {
      const u = unitsToOrder[i];
      const row = Math.floor(i / cols);
      const col = i % cols;
      const offX = (col - (cols - 1) * 0.5) * spacing;
      const offZ = (row - (Math.ceil(unitsToOrder.length / cols) - 1) * 0.5) * spacing;
      const tx = clamp(gx + offX, 1.5, WORLD_SIZE - 1.5);
      const tz = clamp(gz + offZ, 1.5, WORLD_SIZE - 1.5);

      const isBusy = isUnitBusyForQueue(u);
      if (queue && isBusy) {
        const wp: ExtendedWaypoint = { x: tx, z: tz, attackMove, kind: 'move' };
        u.waypoints.push(wp);
        u.patrolPoints = [];
      } else {
        u.waypoints = [];
        u.patrolPoints = [];
        u.engineerTargetId = null;
        u.attackPropId = null;
        u.path = this._computePathForUnit(u, tx, tz);
        u.moveGoal = { x: tx, z: tz };
        u.attackMove = attackMove;
        u.attackTargetId = null;
        u._engagedTargetId = null;
        u.state = attackMove ? 'ATTACK_MOVE' : 'MOVING';
        u.guardAnchor = u.stance === 'guard' ? { x: tx, z: tz } : null;
        u.stuckTimer = 0;
      }
    }
  },

  issuePatrol(
    this: Simulation,
    unitIds: number | number[],
    ax: number,
    az: number,
    bx?: number,
    bz?: number,
    options: { queue?: boolean } = {}
  ): void {
    if (!Number.isFinite(ax) || !Number.isFinite(az)) return;
    if ((bx !== undefined || bz !== undefined) && (!Number.isFinite(bx) || !Number.isFinite(bz))) return;
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const hasTwoPoints = bx !== undefined && bz !== undefined;
    const queue = Boolean(options?.queue);
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 ? cand : undefined;
      if (!u || u.type === 'harvester' || u.isSalvager || u.type === 'salvager') continue;
      const p0x = clamp(hasTwoPoints ? ax : u.x, 1.5, WORLD_SIZE - 1.5);
      const p0z = clamp(hasTwoPoints ? az : u.z, 1.5, WORLD_SIZE - 1.5);
      const p1x = clamp(hasTwoPoints ? bx : ax, 1.5, WORLD_SIZE - 1.5);
      const p1z = clamp(hasTwoPoints ? bz : az, 1.5, WORLD_SIZE - 1.5);

      if (queue && u.patrolPoints && u.patrolPoints.length >= 2) {
        u.patrolPoints.push({ x: p1x, z: p1z });
        continue;
      }

      const isMoving = isUnitBusyForQueue(u);
      if (queue && isMoving) {
        u.waypoints = u.waypoints || [];
        const anchor = u.waypoints.length > 0 ? u.waypoints[u.waypoints.length - 1] : u.moveGoal || { x: u.x, z: u.z };
        u.patrolPoints = [
          { x: clamp(anchor.x, 1.5, WORLD_SIZE - 1.5), z: clamp(anchor.z, 1.5, WORLD_SIZE - 1.5) },
          { x: p1x, z: p1z },
        ];
        u.patrolIndex = 0;
        continue;
      }

      u.waypoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.patrolPoints = [
        { x: p0x, z: p0z },
        { x: p1x, z: p1z },
      ];
      u.patrolIndex = Math.hypot(u.x - p0x, u.z - p0z) < 1.5 ? 1 : 0;
      const goal = u.patrolPoints[u.patrolIndex];
      u.moveGoal = { x: goal.x, z: goal.z };
      u.path = this._computePathForUnit(u, goal.x, goal.z);
      u.attackMove = true;
      u.state = 'ATTACK_MOVE';
      u.stuckTimer = 0;
    }
  },

  issueEngineerAction(
    this: Simulation,
    unitIds: number | number[],
    targetBuildingId: number | string,
    options: { queue?: boolean } = {}
  ): boolean {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    const candTgt = typeof targetBuildingId === 'number' ? this.buildingById.get(targetBuildingId) : undefined;
    const target = candTgt && candTgt.hp > 0 ? candTgt : undefined;
    if (!target) return false;

    let assigned = false;
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 && (cand.isEngineer || cand.type === 'engineer') ? cand : undefined;
      if (!u) continue;
      if (this.isEnemyTeam(u.team, target.team) && isEnemySleeperHiddenToViewer(target, this, u.team, false)) {
        continue;
      }
      if (queue && isUnitBusyForQueue(u)) {
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: target.x,
          z: target.z,
          attackMove: false,
          kind: 'attack',
          targetId: target.id,
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        assigned = true;
        continue;
      }
      u.engineerTargetId = target.id;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.waypoints = [];
      u.patrolPoints = [];
      u.moveGoal = { x: target.x, z: target.z };
      u.path = this._computePathForUnit(u, target.x, target.z);
      u.state = 'ENGINEER_ACTION';
      u.stuckTimer = 0;
      assigned = true;
    }
    return assigned;
  },

  issueAttack(
    this: Simulation,
    unitIds: number | number[],
    targetId: number | string,
    options: { queue?: boolean } = {}
  ): void {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    const target = this.findEntityById(targetId);
    if (!target || target.hp <= 0) return;

    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 ? cand : undefined;
      if (!u) continue;
      if (u.isEngineer && target.kind === 'building') {
        this.issueEngineerAction([u.id], target.id, { queue });
        continue;
      }
      if (!u.weapon) continue;
      if (target.flying && !u.weapon.canHitAir) continue;
      if (typeof target.team === 'number' && this.isEnemyTeam(u.team, target.team)) {
        const concealed =
          target.kind === 'unit'
            ? isEnemyUnitConcealedToViewer(target, this, u.team, false)
            : target.kind === 'building'
              ? isEnemySleeperHiddenToViewer(target, this, u.team, false)
              : false;
        if (concealed) continue;
      }

      if (queue && isUnitBusyForQueue(u)) {
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: target.x,
          z: target.z,
          attackMove: false,
          kind: 'attack',
          targetId: target.id,
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        continue;
      }

      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackPropId = null;
      u.attackTargetId = target.id;
      u.attackMove = false;
      u.state = 'ATTACKING';
      u.path = this._computePathForUnit(u, target.x, target.z);
    }
  },

  issueHarvest(
    this: Simulation,
    unitIds: number | number[],
    tx: number,
    tz: number,
    options: { queue?: boolean } = {}
  ): void {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 && cand.type === 'harvester' ? cand : undefined;
      if (!u) continue;
      const isBusy = isUnitBusyForQueue(u);
      if (queue && isBusy && this._isHarvestableCrystalTile(tx, tz)) {
        const w = this.map.tileToWorld(tx, tz);
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: w.x,
          z: w.z,
          attackMove: false,
          kind: 'harvest',
          tx,
          tz,
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        continue;
      }
      u.waypoints = [];
      u.patrolPoints = [];
      if (this._isHarvestableCrystalTile(tx, tz)) {
        u.targetCrystal = { tx, tz };
        const w = this.map.tileToWorld(tx, tz);
        u.path = this.pathfinder.findPathWorld(u.x, u.z, w.x, w.z, {
          teamAlliance: this._getAlliance(u.team),
          teamId: u.team,
        });
        u.state = HARV_STATE.MOVE_TO_CRYSTAL;
      } else {
        u.state = HARV_STATE.SEEK_CRYSTAL;
      }
    }
  },

  issueReturnCargo(
    this: Simulation,
    unitIds: number | number[],
    refineryId: number | null = null,
    options: { queue?: boolean } = {}
  ): void {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    const candExplicitRef = refineryId != null ? this.buildingById.get(refineryId) : undefined;
    const explicitRef =
      candExplicitRef && candExplicitRef.hp > 0 && candExplicitRef.type === 'refinery' ? candExplicitRef : null;
    for (let i = 0; i < ids.length; i++) {
      const candU = this.unitById.get(ids[i]);
      const u =
        candU && candU.hp > 0 && (candU.type === 'harvester' || candU.type === 'salvager' || candU.isSalvager)
          ? candU
          : undefined;
      if (!u) continue;
      if (u.type === 'salvager' || u.isSalvager) {
        this.issueReturnScrap([u.id], refineryId, options);
        continue;
      }
      if (queue && isUnitBusyForQueue(u)) {
        const ref = explicitRef && explicitRef.team === u.team ? explicitRef : this._findNearestRefinery(u);
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: ref ? ref.x : u.x,
          z: ref ? ref.z : u.z,
          attackMove: false,
          kind: 'returnCargo',
          refineryId: explicitRef && explicitRef.team === u.team ? explicitRef.id : (ref?.id ?? null),
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        continue;
      }
      u.waypoints = [];
      u.patrolPoints = [];
      u.targetRefineryId = explicitRef && explicitRef.team === u.team ? explicitRef.id : null;
      u.state = HARV_STATE.RETURN_REFINERY;
      u.path = [];
    }
  },

  issueSalvage(
    this: Simulation,
    unitIds: number | number[],
    scrapFieldIdOrTx: number | null,
    tz: number | null = null,
    options: { queue?: boolean } = {}
  ): boolean {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    let targetField: SimScrapField | null = null;
    if (tz == null && scrapFieldIdOrTx != null) {
      const cand = this.scrapFieldById.get(scrapFieldIdOrTx);
      targetField = cand && cand.amount > 0 ? cand : null;
    }
    if (
      !targetField &&
      scrapFieldIdOrTx != null &&
      tz != null &&
      Number.isFinite(scrapFieldIdOrTx) &&
      Number.isFinite(tz)
    ) {
      const w = this.map.tileToWorld(scrapFieldIdOrTx, tz);
      let bestDist = 12.0;
      for (let i = 0; i < (this.scrapFields || []).length; i++) {
        const sf = this.scrapFields[i];
        if (!sf || sf.amount <= 0) continue;
        const d = Math.hypot(sf.x - w.x, sf.z - w.z);
        if (d < bestDist) {
          bestDist = d;
          targetField = sf;
        }
      }
    }
    let ordered = false;
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 && (cand.type === 'salvager' || cand.isSalvager) ? cand : undefined;
      if (!u) continue;
      const isBusy = isUnitBusyForQueue(u);
      if (queue && isBusy && targetField) {
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: targetField.x,
          z: targetField.z,
          attackMove: false,
          kind: 'salvage',
          scrapFieldId: targetField.id,
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        ordered = true;
        continue;
      }
      u.waypoints = [];
      u.patrolPoints = [];
      if (targetField) {
        u.targetScrapId = targetField.id;
        u.path = this._computePathForUnit(u, targetField.x, targetField.z);
        u.state = SALVAGER_STATE.MOVE_TO_SCRAP;
        u.stuckTimer = 0;
      } else {
        u.targetScrapId = null;
        u.state = SALVAGER_STATE.SEEK_SCRAP;
      }
      ordered = true;
    }
    return ordered;
  },

  issueReturnScrap(
    this: Simulation,
    unitIds: number | number[],
    buildingId: number | null = null,
    options: { queue?: boolean } = {}
  ): boolean {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    const queue = Boolean(options?.queue);
    const candExplicitDrop = buildingId != null ? this.buildingById.get(buildingId) : undefined;
    const explicitDrop =
      candExplicitDrop &&
      candExplicitDrop.hp > 0 &&
      (candExplicitDrop.type === 'extractor' || candExplicitDrop.type === 'yard')
        ? candExplicitDrop
        : null;
    let ordered = false;
    for (let i = 0; i < ids.length; i++) {
      const candU = this.unitById.get(ids[i]);
      const u = candU && candU.hp > 0 && (candU.type === 'salvager' || candU.isSalvager) ? candU : undefined;
      if (!u) continue;
      if (queue && isUnitBusyForQueue(u)) {
        const drop = explicitDrop && explicitDrop.team === u.team ? explicitDrop : this._findNearestAlloyDropoff(u);
        u.waypoints = u.waypoints || [];
        const wp: ExtendedWaypoint = {
          x: drop ? drop.x : u.x,
          z: drop ? drop.z : u.z,
          attackMove: false,
          kind: 'returnCargo',
          refineryId: explicitDrop && explicitDrop.team === u.team ? explicitDrop.id : (drop?.id ?? null),
        };
        u.waypoints.push(wp);
        u.patrolPoints = [];
        ordered = true;
        continue;
      }
      u.waypoints = [];
      u.patrolPoints = [];
      u.targetSmelterId = explicitDrop && explicitDrop.team === u.team ? explicitDrop.id : null;
      u.state = SALVAGER_STATE.RETURN_SMELTER;
      u.path = [];
      ordered = true;
    }
    return ordered;
  },

  issueStop(this: Simulation, unitIds: number | number[]): void {
    const ids = Array.isArray(unitIds) ? unitIds : [unitIds];
    for (let i = 0; i < ids.length; i++) {
      const cand = this.unitById.get(ids[i]);
      const u = cand && cand.hp > 0 ? cand : undefined;
      if (!u) continue;
      u.path = [];
      u.waypoints = [];
      u.patrolPoints = [];
      u.engineerTargetId = null;
      u.attackTargetId = null;
      u.attackPropId = null;
      u.attackMove = false;
      u.moveGoal = null;
      u.guardAnchor = u.stance === 'guard' ? { x: u.x, z: u.z } : null;
      u.state =
        u.type === 'harvester'
          ? HARV_STATE.SEEK_CRYSTAL
          : u.type === 'salvager' || u.isSalvager
            ? SALVAGER_STATE.SEEK_SCRAP
            : 'IDLE';
    }
  },

  setRallyPoint(this: Simulation, buildingId: number, wx: number, wz: number): boolean {
    if (!Number.isFinite(wx) || !Number.isFinite(wz)) return false;
    const cand = this.buildingById.get(buildingId);
    const b = cand && cand.hp > 0 ? cand : undefined;
    if (!b) return false;
    const pt = {
      x: clamp(wx, 1.5, WORLD_SIZE - 1.5),
      z: clamp(wz, 1.5, WORLD_SIZE - 1.5),
    };
    b.rallyPoint = { ...pt };
    b.rallyCustomized = true;
    for (let i = 0; i < this.buildings.length; i++) {
      const other = this.buildings[i];
      if (!other || other.id === b.id || other.hp <= 0 || other.team !== b.team || other.type !== b.type) continue;
      if (!other.rallyCustomized) {
        other.rallyPoint = { ...pt };
      }
    }
    return true;
  },

  startPackYard(this: Simulation, team: number, buildingId: number): boolean {
    if (this.tacticalGauntlet?.active) return false;
    const cand = this.buildingById.get(buildingId);
    const b = cand && cand.team === team && cand.type === 'yard' && cand.hp > 0 ? cand : undefined;
    if (!b || (b.buildProgress ?? 1.0) < 1.0) return false;
    if (b.packing) {
      b.packing = false;
      b.packProgress = 0;
      b.buildAnim = 1.0;
      return true;
    }
    if ((b.upgradingTier || 0) > 0) {
      this.cancelYardUpgrade(team, b.id);
    }
    b.packing = true;
    b.packProgress = 0;
    b.packDuration = this.nomadic?.active ? this.nomadic.getPackDurationSec() : 3.0;
    if (team === (this.localTeam ?? 0)) {
      this.popups.push({
        text: 'PACKING TO MCV...',
        x: b.x,
        y: b.y + 3.2,
        z: b.z,
        team,
        color: '#3ef7ff',
        life: 1.4,
        maxLife: 1.4,
      });
    }
    return true;
  },

  cancelPackYard(this: Simulation, team: number, buildingId: number): boolean {
    const cand = this.buildingById.get(buildingId);
    const b = cand && cand.team === team && cand.type === 'yard' && cand.hp > 0 ? cand : undefined;
    if (!b || !b.packing) return false;
    b.packing = false;
    b.packProgress = 0;
    b.buildAnim = 1.0;
    return true;
  },

  canDeployMcvAt(this: Simulation, team: number, tx: number, tz: number, ignoreUnitId: number | null = null): boolean {
    const def = BUILDINGS.yard;
    if (
      !def ||
      !Number.isInteger(tx) ||
      !Number.isInteger(tz) ||
      !this.map.inBounds(tx, tz) ||
      !this.map.inBounds(tx + def.w - 1, tz + def.h - 1)
    ) {
      return false;
    }
    const apronGrid = this._ensureExitApronGrid();
    const salvageNodes = this.map.salvageNodes || [];
    for (let dz = 0; dz < def.h; dz++) {
      for (let dx = 0; dx < def.w; dx++) {
        const cx = tx + dx;
        const cz = tz + dz;
        const idx = cz * MAP_SIZE + cx;
        const biome = this.map.biomes[idx];
        const hasGate = this.pathfinder.gateTeamGrid ? this.pathfinder.gateTeamGrid[idx] >= 0 : false;
        if (this.pathfinder.buildingGrid[idx] !== 0 || hasGate) return false;
        if (apronGrid[idx] !== 0) return false;
        if (biome === BIOME.SEEP || biome === BIOME.WATER) return false;
        if (biome === BIOME.CLIFF && this.map.walkGrid[idx] === 0 && this.pathfinder.propGrid[idx] === 0) return false;
        for (let s = 0; s < salvageNodes.length; s++) {
          const sn = salvageNodes[s];
          if (Math.abs(cx - sn.tx) <= 1 && Math.abs(cz - sn.tz) <= 1) return false;
        }
      }
    }
    const minX = tx * TILE_SIZE;
    const maxX = (tx + def.w) * TILE_SIZE;
    const minZ = tz * TILE_SIZE;
    const maxZ = (tz + def.h) * TILE_SIZE;
    for (let i = 0; i < this.units.length; i++) {
      const u = this.units[i];
      if (!u || u.hp <= 0 || u.flying || u.id === ignoreUnitId) continue;
      if (
        this.isEnemyTeam(team, u.team) &&
        u.x >= minX - u.radius &&
        u.x <= maxX + u.radius &&
        u.z >= minZ - u.radius &&
        u.z <= maxZ + u.radius
      ) {
        return false;
      }
    }
    return true;
  },

  deployMcv(this: Simulation, team: number, unitId: number): SimBuildingState | null {
    if (this.tacticalGauntlet?.active) return null;
    const uIdx = this.units.findIndex(
      (u) => u && u.id === unitId && u.team === team && u.hp > 0 && (u.type === 'mcv' || UNITS[u.type]?.isMcv)
    );
    if (uIdx < 0) return null;
    const u = this.units[uIdx];
    if (this.nomadic?.active && !this.nomadic.canDeployMcv(team)) {
      if (team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: `MAX YARDS (${this.nomadic.config.maxYardCount}) REACHED!`,
          x: u.x,
          y: u.y + 2.6,
          z: u.z,
          team,
          color: '#ff6b4a',
          life: 1.5,
          maxLife: 1.5,
        });
      }
      return null;
    }
    const yardDef = BUILDINGS.yard || { w: 4, h: 4 };
    const yw = yardDef.w || 4;
    const yh = yardDef.h || 4;
    const baseTx = Math.round(u.x / TILE_SIZE - yw * 0.5);
    const baseTz = Math.round(u.z / TILE_SIZE - yh * 0.5);
    const candidates: Array<[number, number, number]> = [];
    for (let dz = -4; dz <= 4; dz++) {
      for (let dx = -4; dx <= 4; dx++) {
        candidates.push([dx, dz, dx * dx + dz * dz]);
      }
    }
    candidates.sort((a, b) => a[2] - b[2] || Math.abs(a[0]) - Math.abs(b[0]) || Math.abs(a[1]) - Math.abs(b[1]));
    let spot: { tx: number; tz: number } | null = null;
    for (let i = 0; i < candidates.length; i++) {
      const candTx = baseTx + candidates[i][0];
      const candTz = baseTz + candidates[i][1];
      if (this.canDeployMcvAt(team, candTx, candTz, u.id)) {
        spot = { tx: candTx, tz: candTz };
        break;
      }
    }
    if (!spot) {
      if (team === (this.localTeam ?? 0)) {
        this.popups.push({
          text: `CLEAR ${yw}x${yh} GROUND TO DEPLOY!`,
          x: u.x,
          y: u.y + 2.6,
          z: u.z,
          team,
          color: '#ff6b4a',
          life: 1.5,
          maxLife: 1.5,
        });
      }
      return null;
    }

    const hpRatio = clamp(u.hp / Math.max(1, u.maxHp), 0.1, 1.0);
    const preservedTier = clamp(u.yardTier || 1, 1, 4);
    u._deadHandled = true;
    this.units.splice(uIdx, 1);
    this.unitById.delete(u.id);

    const deployDuration = this.nomadic?.active ? this.nomadic.getDeployDurationSec() : 2.5;
    const yard = this.placeBuilding(team, 'yard', spot.tx, spot.tz, {
      free: true,
      instant: false,
      ignoreInfluence: true,
      buildDuration: deployDuration,
      yardTier: preservedTier,
    });
    if (!yard) return null;
    yard.maxHp = Math.max(1, yard.maxHp);
    yard.hp = Math.max(25, Math.round(yard.maxHp * 0.15 * hpRatio));
    yard._deployHpRatio = hpRatio;

    if (team === (this.localTeam ?? 0)) {
      this.popups.push({
        text: 'YARD DEPLOYING!',
        x: yard.x,
        y: yard.y + 3.2,
        z: yard.z,
        team,
        color: '#8bff54',
        life: 1.6,
        maxLife: 1.6,
      });
    }
    this._selectionSwaps.push({ team, oldId: unitId, newId: yard.id });
    this._recordNetEvent({ k: 'selSwap', team, oldId: unitId, newId: yard.id });
    this.recalculateEconomy();
    if (team === (this.localTeam ?? 0)) this._rebuildInfluenceField();
    return yard;
  },
};
