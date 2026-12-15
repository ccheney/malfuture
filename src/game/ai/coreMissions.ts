/** Singularity Core movement. All orders go through the same commands as a player. */
import { isSupportVehicle } from '../sim/supportOrders.js';
import { CORE_SOCKET_DISTANCE } from '../sim/commandCore.js';
import { UNITS } from '../config.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';
import { isEnemyTeamFor } from './aiHelpers.js';
import type {
  AIBuildingState,
  AIPerceptionSnapshot,
  AISimulationLike,
  AIUnitState,
  KnownEnemyBuilding,
  KnownRelic,
} from './perception.js';

function accountedCores(
  sim: AISimulationLike,
  snap: Partial<AIPerceptionSnapshot> | null | undefined
): readonly KnownRelic[] | null {
  if (
    (sim.gameMode && sim.gameMode !== 'skirmish') ||
    sim.mutators?.relicVictory === false ||
    sim.mutators?.relics === false
  )
    return null;
  const cores = snap?.knownRelics?.length ? snap.knownRelics : snap?.exposedRelics;
  const total = sim.relics?.ascendance?.totalCores ?? cores?.length ?? 0;
  return cores && total >= 3 && cores.length === total ? cores : null;
}

/** Ascendance needs every core socketed by the same permanent alliance.
 * A public beacon supplies a position, but identifying a vault requires scouting. */
export function finalCoreBeacon(
  sim: AISimulationLike,
  team: number,
  snap: Partial<AIPerceptionSnapshot> | null | undefined
): KnownRelic | null {
  const cores = accountedCores(sim, snap);
  if (!cores) return null;
  const alliance = sim.teams?.[team]?.allianceTeam ?? team;
  let remaining: KnownRelic | null = null;
  let held = 0;
  for (const core of cores) {
    if (core.socketBuildingId == null || core.socketTeam < 0) return null;
    const owner = core.socketTeam;
    if ((sim.teams?.[owner]?.allianceTeam ?? owner) === alliance) {
      held++;
      continue;
    }
    if (
      !isEnemyTeamFor(sim, team, owner) ||
      (remaining && (remaining.socketBuildingId !== core.socketBuildingId || remaining.socketTeam !== owner))
    )
      return null;
    remaining = core;
  }
  return held > 0 ? remaining : null;
}

export function finalCoreVault(
  sim: AISimulationLike,
  team: number,
  snap: Partial<AIPerceptionSnapshot> | null | undefined
): KnownEnemyBuilding | null {
  if (!snap?.knownEnemyBuildings?.size) return null;
  const signal = finalCoreBeacon(sim, team, snap);
  if (signal?.socketBuildingId == null) return null;
  const vault = snap.knownEnemyBuildings.get(signal.socketBuildingId);
  return vault && vault.team === signal.socketTeam && (vault.type === 'yard' || vault.type === 'tech') ? vault : null;
}

/** Only risk retiring the flagship when that very transaction starts
 * Ascendance. A rival holding one other Core keeps our hull in the field. */
export function returnFinalCommandCore(
  sim: AISimulationLike,
  unit: AIUnitState,
  buildings: readonly AIBuildingState[],
  snap: Partial<AIPerceptionSnapshot> | null | undefined
): boolean {
  if (unit.type !== 'leviathan' || unit.hasRelicId == null) return false;
  const cores = accountedCores(sim, snap);
  if (!cores) return false;
  const alliance = sim.teams?.[unit.team]?.allianceTeam ?? unit.team;
  for (const core of cores) {
    if (core.id === unit.hasRelicId) continue;
    if (
      core.socketBuildingId == null ||
      core.socketTeam < 0 ||
      (sim.teams?.[core.socketTeam]?.allianceTeam ?? core.socketTeam) !== alliance
    )
      return false;
  }
  const vaults = buildings.filter(
    (b) =>
      b.team === unit.team &&
      b.hp > 0 &&
      !b.packing &&
      (b.buildProgress ?? 1) >= 1 &&
      (b.type === 'yard' || b.type === 'tech')
  );
  if (!vaults.length) return false;
  vaults.sort((a, b) => getBuildingEdgeDist(unit.x, unit.z, a) - getBuildingEdgeDist(unit.x, unit.z, b));
  const nearest = vaults[0];
  if (getBuildingEdgeDist(unit.x, unit.z, nearest) <= CORE_SOCKET_DISTANCE)
    return !!sim.executeNetCommand?.(unit.team, 'decommissionLeviathan', { unitId: unit.id });
  if (
    unit.state !== 'MOVING' ||
    !unit.moveGoal ||
    getBuildingEdgeDist(unit.moveGoal.x, unit.moveGoal.z, nearest) > CORE_SOCKET_DISTANCE
  ) {
    deliverCore(sim, unit, vaults, undefined);
  }
  return true;
}

/** When one or two cores are still loose, a second runner can finish the set. */
export function canCompleteSet(sim: AISimulationLike, team: number, snap: Partial<AIPerceptionSnapshot>): boolean {
  const cores = accountedCores(sim, snap);
  if (!cores) return false;
  const alliance = sim.teams?.[team]?.allianceTeam ?? team;
  let loose = 0;
  for (const r of cores) {
    const owner = r.socketBuildingId != null ? r.socketTeam : r.carrierTeam;
    if (owner < 0) loose++;
    else if ((sim.teams?.[owner]?.allianceTeam ?? owner) !== alliance) return false;
  }
  return loose > 0 && loose <= 2;
}

export type RelicAssignment =
  | { role: 'collector'; relicId: number; assignedAt: number; goal?: Point | null }
  | { role: 'escort'; relicId: number; carrierId: number }
  | { role: 'interceptor'; relicId: number; carrierId: number }
  | { role: 'return'; relicId: number; retryAt: number; goal?: Point | null };

type Point = { x: number; z: number };

function distance(from: Point, to: Point): number {
  return Math.hypot(from.x - to.x, from.z - to.z);
}

function pickupRange(unit: AIUnitState): number {
  return unit.type === 'engineer' || unit.isEngineer ? 3 * 1.35 : 3;
}

function hasRoute(unit: AIUnitState): boolean {
  return !unit.pathBlocked || ('path' in unit && Array.isArray(unit.path) && unit.path.length > 0);
}

// Failed paths belong to this unit and this core. A blocked ground runner
// must not monopolize an objective that a hover unit can reach.
export class CoreRunHistory {
  // Replay keyframes clone Maps and recreate units. Track each core's
  // cooldowns by stable unit ID so a rewind preserves outstanding retries.
  private readonly retries = new Map<number, Map<number, number>>();

  canTry(unit: AIUnitState, core: KnownRelic, now: number): boolean {
    return (this.retries.get(core.id)?.get(unit.id) ?? 0) <= now || distance(unit, core) <= pickupRange(unit);
  }

  active(
    unit: AIUnitState,
    core: KnownRelic,
    order: Extract<RelicAssignment, { role: 'collector' }>,
    now: number
  ): boolean {
    if (order.goal && unit.moveGoal !== order.goal) return false;
    const radius = pickupRange(unit);
    if (distance(unit, core) <= radius) return now - order.assignedAt <= 125;
    // The pathfinder can clip the route to the far bank or the outside
    // of an obstacle. A partial route is useful if it ends in pickup range.
    if (
      unit.state === 'MOVING' &&
      now - order.assignedAt <= 125 &&
      hasRoute(unit) &&
      (!unit.moveGoal || distance(unit.moveGoal, core) <= radius)
    )
      return true;
    const retryAt = this.retries.get(core.id) ?? new Map<number, number>();
    for (const [id, until] of retryAt) if (until <= now) retryAt.delete(id);
    retryAt.set(unit.id, now + 10);
    this.retries.set(core.id, retryAt);
    return false;
  }
}

/** A pickup can happen on any passing ground unit, including one with a queued attack. */
export function deliverCore(
  sim: AISimulationLike,
  unit: AIUnitState,
  buildings: readonly AIBuildingState[],
  prior: RelicAssignment | undefined
): RelicAssignment {
  const relicId = unit.hasRelicId!;
  const now = sim.time ?? 0;
  const returning = prior?.role === 'return' && prior.relicId === relicId;
  if (returning && prior.retryAt > now) return prior;

  let fallback: AIBuildingState | undefined;
  const vaults: AIBuildingState[] = [];
  for (const b of buildings) {
    if (b.team !== unit.team || b.hp <= 0) continue;
    fallback ??= b;
    if (b.type !== 'yard' && b.type !== 'tech') continue;
    if ((b.buildProgress ?? 1) < 1 || b.packing) continue;
    // A move to a building ends outside its blocked footprint. Use the same
    // edge distance as RelicSystem.trySocket to recognize a valid route.
    if (
      returning &&
      unit.state === 'MOVING' &&
      unit.moveGoal &&
      !unit.waypoints?.length &&
      hasRoute(unit) &&
      getBuildingEdgeDist(unit.moveGoal.x, unit.moveGoal.z, b) <= CORE_SOCKET_DISTANCE
    )
      return prior;
    vaults.push(b);
  }
  if (unit.anchored || unit.anchorTarget) {
    if (!sim.executeNetCommand?.(unit.team, 'toggleAnchor', { unitIds: [unit.id] })) {
      sim.toggleSiegeAnchor?.(unit.team, [unit.id]);
    }
  }

  const ids = [unit.id];
  vaults.sort((a, b) => getBuildingEdgeDist(unit.x, unit.z, a) - getBuildingEdgeDist(unit.x, unit.z, b));
  for (const vault of vaults) {
    // Always replace the first order after pickup, even if it is a plain move.
    // That also clears attack waypoints, patrols, and pending engineer orders.
    sim.issueMove?.(ids, vault.x, vault.z, { attackMove: false });
    const goal = unit.moveGoal;
    if (hasRoute(unit) && (!goal || getBuildingEdgeDist(goal.x, goal.z, vault) <= CORE_SOCKET_DISTANCE)) {
      return { role: 'return', relicId, retryAt: now, goal };
    }
  }

  // A nomadic yard may be packed, or the only lab destroyed. Stay by the
  // current camp and retry periodically instead of marching on the enemy.
  if (!vaults.length) {
    const camp = sim.units?.find((u) => u.team === unit.team && u.hp > 0 && u.type === 'mcv') ?? fallback;
    if (camp && distance(camp, unit) > 8) sim.issueMove?.(ids, camp.x, camp.z, { attackMove: false });
    else if (unit.state !== 'IDLE') sim.executeNetCommand?.(unit.team, 'stop', { unitIds: ids });
  }
  return { role: 'return', relicId, retryAt: now + 2, goal: unit.moveGoal };
}

/** Prefer a fast route to a loose core, including a new drop after an interception. */
export function chooseCoreRun(
  relics: readonly KnownRelic[],
  units: readonly AIUnitState[],
  available: (unit: AIUnitState, nearby: boolean, core: KnownRelic) => boolean,
  localOnly: boolean
): { collector: AIUnitState; relic: KnownRelic } | null {
  let best: { collector: AIUnitState; relic: KnownRelic } | null = null;
  let bestTime = Infinity;
  for (const relic of relics) {
    for (const u of units) {
      if (
        u.hp <= 0 ||
        u.flying ||
        UNITS[u.type]?.flying ||
        u.isDecoy ||
        u.isBroodling ||
        u.anchored ||
        u.anchorTarget ||
        u.morphing ||
        u.state === 'ENGINEER_ACTION' ||
        u.hasRelicId != null ||
        u.garrisonedIn ||
        u.boardTargetId != null ||
        (u.empTimer ?? 0) > 1.5 ||
        u.type === 'harvester' ||
        u.type === 'salvager' ||
        u.type === 'mcv' ||
        u.isMcv ||
        isSupportVehicle(u.type) ||
        u.type === 'towrig'
      )
        continue;
      const d = distance(u, relic);
      const nearby = d <= 26;
      if ((!nearby && localOnly) || !available(u, nearby, relic)) continue;
      const radius = pickupRange(u);
      const seconds = Math.max(0, d - radius) / Math.max(1, u.speed ?? UNITS[u.type]?.speed ?? 4);
      if (seconds >= bestTime) continue;
      bestTime = seconds;
      best = { collector: u, relic };
    }
  }
  return best;
}
