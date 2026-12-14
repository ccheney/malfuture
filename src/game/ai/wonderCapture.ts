import { UNITS } from '../config.js';
import { isEnemyTeamFor } from './aiHelpers.js';
import { marchingToObjective, type Passage } from './countdownPassage.js';
import type { AICrisisState } from './crisisResponse.js';
import type { AIBuildingState, AISimulationLike, AITeamState, AIUnitState } from './perception.js';
import type { VisibleEnemyLike } from './squadCommander.js';

type Point = { x: number; z: number };
type Assault = Passage & { targetBuildingId: number };
type Attempt = { targetId: number; runnerId?: number; goal?: Point | null; committed?: boolean };

// A production order and its subsequent mission share one allowance per
// active Wonder. Keep this bookkeeping private to the local commander.
const attempts = new WeakMap<AITeamState, Attempt>();
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.z - b.z);

/** A cached goal can outlive the clock or be overtaken by an earlier win. */
export function wonderAssault(sim: AISimulationLike, team: number, goal?: AICrisisState | null): Assault | null {
  const clock = sim.strategy?.wonderVictory;
  if (
    sim.gameMode !== 'skirmish' ||
    sim.mutators?.wonders === false ||
    !clock?.active ||
    goal?.kind !== 'wonder' ||
    goal.stage === 'none' ||
    !goal.targetPos ||
    !Number.isFinite(goal.timeLeft) ||
    goal.timeLeft <= 0 ||
    clock.team !== goal.enemyTeam ||
    !isEnemyTeamFor(sim, team, clock.team) ||
    clock.buildingId == null ||
    (goal.targetBuildingId != null && clock.buildingId !== goal.targetBuildingId)
  )
    return null;
  const seconds = clock.timeLeft ?? goal.timeLeft;
  const relic = sim.relics?.ascendance,
    sacred = sim.worldMechanics?.sacredVictory;
  if (
    !(seconds > 0) ||
    !Number.isFinite(seconds) ||
    (sim.mutators?.relicVictory !== false && relic?.active && (relic.timeLeft ?? Infinity) <= seconds) ||
    (sim.mutators?.sacredVictory !== false && sacred?.active && (sacred.timeLeft ?? Infinity) < seconds)
  )
    return null;
  return { ...goal, targetPos: goal.targetPos, targetBuildingId: clock.buildingId, timeLeft: seconds };
}

function escort(u: AIUnitState, team: number): boolean {
  return (
    u.team === team &&
    u.hp > 0 &&
    !u.isDecoy &&
    !u.garrisonedIn &&
    u.boardTargetId == null &&
    !u.morphing &&
    !u.flying &&
    !u.isBroodling &&
    u.type !== 'towrig' &&
    u.hasRelicId == null &&
    !!u.weapon &&
    !u.weapon.airOnly &&
    (u.empTimer ?? 0) <= 1.5
  );
}

/** Existing troops assembling near the yard or already marching count.
 * Queued units and scattered scouts cannot escort a Sapper. */
export function canPrepareSapper(
  ts: AITeamState,
  team: number,
  assault: Assault,
  units: readonly AIUnitState[],
  buildings: readonly AIBuildingState[]
): boolean {
  if (attempts.get(ts)?.targetId === assault.targetBuildingId || ts.lowPower) return false;
  const yard = buildings.find((b) => b.team === team && b.type === 'yard' && b.hp > 0 && !b.packing);
  let gathering = 0,
    advancing = 0;
  for (const u of units) {
    if (!escort(u, team)) continue;
    if (marchingToObjective(u, assault) || distance(u, assault.targetPos) < 40) advancing++;
    else if (yard && !u.anchored && !u.anchorTarget && distance(u, yard) < 44) gathering++;
    if (advancing >= 4 || gathering >= 5) return true;
  }
  return false;
}

export function noteSapperOrder(ts: AITeamState, buildingId: number): void {
  attempts.set(ts, { targetId: buildingId });
}

/** Follow nearby friendly troops until the breach is in sight. Direct
 * capture orders require a visible, still-hostile Wonder. */
export function sendWonderSapper(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  sappers: AIUnitState[],
  units: AIUnitState[],
  visible: readonly VisibleEnemyLike[],
  crisis?: AICrisisState | null
): AIUnitState | undefined {
  const assault = wonderAssault(sim, team, crisis);
  const prior = attempts.get(ts);
  if (prior && prior.targetId !== assault?.targetBuildingId) {
    const runner = sappers.find((u) => u.id === prior.runnerId);
    if (
      runner &&
      !runner.waypoints?.length &&
      ((prior.committed && runner.state === 'ENGINEER_ACTION' && runner.engineerTargetId === prior.targetId) ||
        (prior.goal && runner.moveGoal === prior.goal && runner.state === 'MOVING'))
    )
      sim.executeNetCommand?.(team, 'stop', { unitIds: [runner.id] });
  }
  if (!assault) return;
  const id = assault.targetBuildingId;
  const task: Attempt = prior?.targetId === id ? prior : { targetId: id };
  const site = visible.find(
    (b) => b.id === id && b.team === assault.enemyTeam && b.type === 'wonder' && (b.hp ?? 0) > 0
  );
  const target = site ?? assault.targetPos;
  let runner: AIUnitState | undefined;
  let best = Infinity;
  for (const u of sappers) {
    if (
      u.team !== team ||
      u.hp <= 0 ||
      u.isDecoy ||
      u.morphing ||
      u.hasRelicId != null ||
      u.garrisonedIn ||
      u.boardTargetId != null
    )
      continue;
    if (u.state === 'ENGINEER_ACTION') {
      if (u.engineerTargetId !== id) continue;
      if (!task.committed) attempts.set(ts, { targetId: id, runnerId: u.id, committed: true });
      return u;
    }
    if (task.runnerId != null && task.runnerId !== u.id) continue;
    const d = distance(u, target);
    if (d < best) {
      best = d;
      runner = u;
    }
  }
  if (
    !runner ||
    task.committed ||
    Math.max(0, best - 5) / Math.max(1, runner.speed ?? UNITS.engineer.speed) > assault.timeLeft
  )
    return;
  let supporting = 0;
  let atSite = 0;
  let lead: AIUnitState | undefined;
  let leadDistance = Infinity;
  for (const u of units) {
    if (!escort(u, team) || distance(u, runner) > 42) continue;
    const d = distance(u, target);
    if (d <= 38) atSite++;
    else if (!marchingToObjective(u, assault)) continue;
    supporting++;
    if (d < leadDistance) {
      lead = u;
      leadDistance = d;
    }
  }
  if (!lead || supporting < 3) {
    if (task.goal && runner.state === 'MOVING' && runner.moveGoal === task.goal && !runner.waypoints?.length) {
      sim.executeNetCommand?.(team, 'stop', { unitIds: [runner.id] });
      task.goal = null;
    }
    return runner;
  }
  task.runnerId = runner.id;
  attempts.set(ts, task);
  if (site && best <= 40 && atSite >= 3) {
    if (sim.issueEngineerAction?.([runner.id], site.id)) task.committed = true;
  } else if (leadDistance < best) {
    // An escort taking a detour may temporarily fall behind the Sapper.
    // Wait for the column instead of turning back toward the base.
    if (
      distance(runner, lead) > 6 &&
      (runner.state !== 'MOVING' || !runner.moveGoal || distance(runner.moveGoal, lead) > 8)
    ) {
      sim.issueMove?.([runner.id], lead.x, lead.z, { attackMove: false });
      task.goal = runner.moveGoal;
    }
  }
  return runner;
}
