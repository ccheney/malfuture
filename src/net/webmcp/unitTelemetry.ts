/**
 * Unit role classification, movement progress, and combat target-acquisition diagnostics
 * for WebMCP (`src/net/webmcp/unitTelemetry.ts`).
 *
 * Strictly zero-cheat: `nearestVisibleEnemy` is computed exclusively from the already
 * Fog-of-War-filtered `visibleEnemyUnits` and `visibleEnemyBuildings` arrays.
 */

import { TILE_SIZE } from '../../engine/math.js';
import { UNITS } from '../../game/config.js';
import { canAttackLayer } from '../../game/sim/airCombat.js';
import { pursuitTiles } from '../../game/sim/pursuit.js';
import type { UnitDef, UnitState } from '../../game/types.js';
import type { VisibleEnemyBuildingSummary, VisibleEnemyUnitSummary, WebMcpSimLike } from '../webmcp.js';

export type CanonicalUnitRole =
  | 'harvester'
  | 'salvager'
  | 'mcv'
  | 'engineer'
  | 'scout'
  | 'infantry'
  | 'anti_air'
  | 'armor'
  | 'siege'
  | 'air'
  | 'support';

export type UnitMovementState = 'moving' | 'arrived' | 'blocked' | 'no_path' | 'engaging' | 'harvesting' | 'idle';

export type UnitCurrentOrder =
  | 'move'
  | 'attackMove'
  | 'patrol'
  | 'attackTarget'
  | 'harvest'
  | 'salvage'
  | 'engineer'
  | 'idle';

export interface NearestVisibleEnemyInfo {
  id: number;
  kind: 'unit' | 'building';
  type: string;
  dist: number;
  inWeaponRange: boolean;
  inAcquireRange: boolean;
}

export interface UnitTelemetryExtras {
  role: CanonicalUnitRole;
  vetRank: number;
  kills: number;
  currentOrder: UnitCurrentOrder;
  destination: { x: number; z: number } | null;
  movementState: UnitMovementState;
  acquiring?: boolean;
  engagedTargetId?: number | null;
  weaponRange?: number;
  acquireRange?: number;
  nearestVisibleEnemy?: NearestVisibleEnemyInfo | null;
}

function round1(n: number): number {
  return Math.round((Number(n) || 0) * 10) / 10;
}

/**
 * Classifies any unit type into a faction-neutral canonical tactical role.
 */
export function resolveUnitRole(type: string, def?: Partial<UnitDef> | null): CanonicalUnitRole {
  const d = def || UNITS[type];
  if (type === 'harvester') return 'harvester';
  if (type === 'salvager' || d?.isSalvager) return 'salvager';
  if (type === 'mcv' || d?.isMcv) return 'mcv';
  if (type === 'engineer' || d?.isEngineer) return 'engineer';
  if (d?.flying || type === 'gunship') return 'air';
  if (type === 'scout' || type === 'skimmer') return 'scout';
  if (type === 'siege' || type === 'railgun') return 'siege';
  if (type === 'leviathan' || type === 'logistics') return 'support';
  if (type === 'aa' || type === 'rocket') return 'anti_air';
  if (type === 'empwalker' || type === 'emp_walker' || type === 'aegis' || type === 'disruptor') return 'support';
  if (d?.category === 'droid') return 'infantry';
  return 'armor';
}

/**
 * Computes effective weapon range and stance-aware auto-acquire scan range, matching
 * `src/game/sim/combat.ts` (`_updateCombatUnit` step 2).
 */
export function computeUnitRanges(
  sim: WebMcpSimLike | null | undefined,
  u: UnitState
): { weaponRange: number; acquireRange: number } {
  const def = UNITS[u.type];
  const weapon = u.weapon || def?.weapon || null;
  if (!weapon) return { weaponRange: 0, acquireRange: 0 };
  const simWithRange = sim as
    | (WebMcpSimLike & { _getEffectiveRange?: (team: number, w: unknown, unit: UnitState) => number })
    | null
    | undefined;
  const effRange =
    typeof simWithRange?._getEffectiveRange === 'function'
      ? Number(simWithRange._getEffectiveRange(u.team, weapon, u)) || Number(weapon.range) || 0
      : Number(weapon.range) || 0;
  const stance = u.stance || 'aggressive';
  let acquireRange: number;
  if (stance === 'hold') {
    acquireRange = effRange;
  } else if (stance === 'guard') {
    acquireRange = effRange * 1.4;
  } else {
    const sight = Number(u.sight ?? def?.sight ?? 8);
    acquireRange = Math.max(pursuitTiles(sim?.map, { type: u.type, sight }) * TILE_SIZE, effRange + 4.0);
  }
  return { weaponRange: round1(effRange), acquireRange: round1(acquireRange) };
}

function resolveCurrentOrder(u: UnitState): UnitCurrentOrder {
  const st = String(u.state || 'IDLE').toUpperCase();
  const pat = (u as { patrolPoints?: unknown[] }).patrolPoints;
  if (Array.isArray(pat) && pat.length >= 2) return 'patrol';
  if (st === 'MOVING') return 'move';
  if (st === 'ATTACK_MOVE') return 'attackMove';
  if (st === 'ATTACKING' || st === 'ATTACK_PROP') return 'attackTarget';
  if (st === 'ENGINEER_ACTION') return 'engineer';
  if (st === 'MOVE_TO_CRYSTAL' || st === 'HARVESTING' || st === 'RETURN_REFINERY' || st === 'UNLOADING') {
    return 'harvest';
  }
  if (st === 'MOVE_TO_SCRAP' || st === 'GATHER_SCRAP' || st === 'RETURN_SMELTER' || st === 'UNLOAD_SCRAP') {
    return 'salvage';
  }
  return 'idle';
}

function resolveMovementState(
  sim: WebMcpSimLike | null | undefined,
  u: UnitState,
  engagedTargetId: number | null
): UnitMovementState {
  const st = String(u.state || 'IDLE').toUpperCase();
  if (u.pathBlocked) {
    return u.pathBlockedReason === 'no_path' ? 'no_path' : 'blocked';
  }
  if ((Number(u.stuckTimer) || 0) >= 1.5 && (st === 'MOVING' || st === 'ATTACK_MOVE' || st === 'ENGINEER_ACTION')) {
    return 'blocked';
  }
  if (engagedTargetId !== null || st === 'ATTACKING' || st === 'ATTACK_PROP') {
    return 'engaging';
  }
  if (
    st === 'HARVESTING' ||
    st === 'UNLOADING' ||
    st === 'GATHER_SCRAP' ||
    st === 'UNLOAD_SCRAP' ||
    st === 'MOVE_TO_CRYSTAL' ||
    st === 'RETURN_REFINERY' ||
    st === 'MOVE_TO_SCRAP' ||
    st === 'RETURN_SMELTER'
  ) {
    return 'harvesting';
  }
  if (st === 'MOVING' || st === 'ATTACK_MOVE' || st === 'ENGINEER_ACTION') {
    return 'moving';
  }
  const simTick = sim?.tick ?? 0;
  const lastArrived = typeof u._lastArrivedTick === 'number' ? u._lastArrivedTick : -9999;
  if (lastArrived >= 0 && simTick >= lastArrived && simTick - lastArrived <= 100) {
    return 'arrived';
  }
  return 'idle';
}

/**
 * Builds rich, zero-cheat movement and combat acquisition diagnostics for an owned unit.
 */
export function buildUnitTelemetry(
  sim: WebMcpSimLike | null | undefined,
  u: UnitState,
  visibleEnemyUnits: readonly VisibleEnemyUnitSummary[],
  visibleEnemyBuildings: readonly VisibleEnemyBuildingSummary[]
): UnitTelemetryExtras {
  const def = UNITS[u.type];
  const role = resolveUnitRole(u.type, def);
  const vetRank = Math.max(0, Math.round(Number(u.vetRank) || 0));
  const kills = Math.max(0, Math.round(Number(u.kills) || 0));
  const currentOrder = resolveCurrentOrder(u);
  const rawGoal = u.moveGoal;
  const destination =
    rawGoal && Number.isFinite(rawGoal.x) && Number.isFinite(rawGoal.z) && currentOrder !== 'idle'
      ? { x: round1(rawGoal.x), z: round1(rawGoal.z) }
      : null;

  const rawEngaged =
    typeof u._engagedTargetId === 'number'
      ? u._engagedTargetId
      : typeof u.attackTargetId === 'number'
        ? u.attackTargetId
        : null;
  // Zero-cheat: only report an engaged target id if it is currently visible (or an explicit alive target in visible enemies)
  const visibleEnemyIds = new Set<number>();
  for (let i = 0; i < visibleEnemyUnits.length; i++) visibleEnemyIds.add(visibleEnemyUnits[i].id);
  for (let i = 0; i < visibleEnemyBuildings.length; i++) visibleEnemyIds.add(visibleEnemyBuildings[i].id);
  const engagedTargetId = rawEngaged !== null && visibleEnemyIds.has(rawEngaged) ? rawEngaged : null;

  const movementState = resolveMovementState(sim, u, engagedTargetId);
  const weapon = u.weapon || def?.weapon || null;

  if (!weapon) {
    return { role, vetRank, kills, currentOrder, destination, movementState };
  }

  const { weaponRange, acquireRange } = computeUnitRanges(sim, u);

  let nearest: NearestVisibleEnemyInfo | null = null;
  let bestDist = Infinity;

  for (let i = 0; i < visibleEnemyUnits.length; i++) {
    const eu = visibleEnemyUnits[i];
    const euDef = UNITS[eu.type];
    if (!canAttackLayer(weapon, euDef?.flying)) continue;
    const d = Math.hypot(eu.x - u.x, eu.z - u.z);
    if (d < bestDist) {
      bestDist = d;
      const rad = Number(euDef?.radius ?? 0.5);
      nearest = {
        id: eu.id,
        kind: 'unit',
        type: eu.type,
        dist: round1(d),
        inWeaponRange: d <= weaponRange + rad,
        inAcquireRange: d <= acquireRange + rad,
      };
    }
  }
  for (let i = 0; !weapon.airOnly && i < visibleEnemyBuildings.length; i++) {
    const eb = visibleEnemyBuildings[i];
    const d = Math.hypot(eb.x - u.x, eb.z - u.z);
    if (d < bestDist) {
      bestDist = d;
      const bRad = Math.max(eb.w || 1, eb.h || 1) * 0.8;
      nearest = {
        id: eb.id,
        kind: 'building',
        type: eb.type,
        dist: round1(d),
        inWeaponRange: d <= weaponRange + bRad,
        inAcquireRange: d <= acquireRange + bRad,
      };
    }
  }

  const acquiring = engagedTargetId !== null || Boolean(nearest && nearest.inAcquireRange);

  return {
    role,
    vetRank,
    kills,
    currentOrder,
    destination,
    movementState,
    acquiring,
    engagedTargetId,
    weaponRange,
    acquireRange,
    nearestVisibleEnemy: nearest,
  };
}
