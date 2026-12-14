/** Singularity Core movement. All orders go through the same commands as a player. */
import { UNITS } from '../config.js';
import { getBuildingEdgeDist } from '../worldSystemHelpers.js';
import type { AIBuildingState, AISimulationLike, AIUnitState, KnownRelic } from './perception.js';

export type RelicAssignment =
  | { role: 'collector'; relicId: number; assignedAt: number }
  | { role: 'escort'; relicId: number; carrierId: number }
  | { role: 'interceptor'; relicId: number; carrierId: number }
  | { role: 'return'; relicId: number; retryAt: number; goal?: Point | null };

type Point = { x: number; z: number };

function distance(from: Point, to: Point): number {
  return Math.hypot(from.x - to.x, from.z - to.z);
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
      !unit.pathBlocked &&
      getBuildingEdgeDist(unit.moveGoal.x, unit.moveGoal.z, b) <= 4.5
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
    if (!unit.pathBlocked && (!goal || getBuildingEdgeDist(goal.x, goal.z, vault) <= 4.5)) {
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
  available: (unit: AIUnitState, nearby: boolean) => boolean,
  localOnly: boolean
): { collector: AIUnitState; relic: KnownRelic } | null {
  let best: { collector: AIUnitState; relic: KnownRelic } | null = null;
  let bestTime = Infinity;
  for (const relic of relics) {
    for (const u of units) {
      if (
        u.hp <= 0 ||
        u.flying ||
        u.isDecoy ||
        u.isBroodling ||
        u.anchored ||
        u.anchorTarget ||
        u.morphing ||
        u.hasRelicId != null ||
        u.garrisonedIn ||
        u.boardTargetId != null ||
        (u.empTimer ?? 0) > 1.5 ||
        u.type === 'harvester' ||
        u.type === 'salvager' ||
        u.type === 'mcv' ||
        u.isMcv ||
        u.type === 'towrig'
      )
        continue;
      const d = distance(u, relic);
      const nearby = d <= 26;
      if ((!nearby && localOnly) || !available(u, nearby)) continue;
      const radius = u.type === 'engineer' ? 4.05 : 3;
      const seconds = Math.max(0, d - radius) / Math.max(1, u.speed ?? UNITS[u.type]?.speed ?? 4);
      if (seconds >= bestTime) continue;
      bestTime = seconds;
      best = { collector: u, relic };
    }
  }
  return best;
}
