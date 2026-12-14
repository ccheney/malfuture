/** Avoid skirmishes between rival AI columns racing to stop the same public clock. */
import type { AICrisisState } from './crisisResponse.js';

type Point = { x: number; z: number };
type Clock = { active?: boolean; team?: unknown; timeLeft?: unknown };
type Seat = { isHuman?: boolean; isWaveDirector?: boolean; defeated?: boolean };
type Controller = { team?: number; lastGoal?: { crisisState?: AICrisisState } };

interface PassageWorld {
  gameOver?: boolean;
  isNetClient?: boolean;
  aiControllers?: readonly unknown[];
  teams?: readonly Seat[];
  mutators?: { wonders?: boolean; relicVictory?: boolean; sacredVictory?: boolean };
  strategy?: { wonderVictory?: Clock | null } | null;
  relics?: { ascendance?: Clock | null } | null;
  worldMechanics?: { sacredVictory?: Clock | null } | null;
  isEnemyTeam?: (team: number, other: number) => boolean;
}

interface Marcher {
  state?: string;
  hasRelicId?: number | null;
  attackTargetId?: number | string | null;
  moveGoal?: Point | null;
  waypoints?: readonly Point[];
}

/** Only observable motion and current combat are used for a rival. Never read its orders or waypoints. */
interface Contact extends Point {
  team?: number;
  state?: string;
  yaw?: number;
  vx?: number;
  vz?: number;
  hasRelicId?: number | null;
  isDecoy?: boolean;
  _engagedTargetId?: number | string | null;
  anchored?: boolean;
  weapon?: { airOnly?: boolean } | null;
}

export const COLUMN_NEIGHBOR_RADIUS = 12;

export type Passage = AICrisisState & { targetPos: Point };

function controller(sim: PassageWorld, team: number): Controller | undefined {
  const seat = sim.teams?.[team];
  if (!seat || seat.isHuman !== false || seat.defeated || seat.isWaveDirector) return;
  for (const ai of (sim.aiControllers ?? []) as readonly Controller[]) {
    if (ai?.team === team) return ai;
  }
}

/** Recheck the live clock. A cached strategic goal can outlast its countdown. */
export function passageObjective(sim: PassageWorld, team: number, goal?: AICrisisState | null): Passage | null {
  const wonder = sim.strategy?.wonderVictory;
  const relic = sim.relics?.ascendance;
  const sacred = sim.worldMechanics?.sacredVictory;
  if (!wonder?.active && !relic?.active && !sacred?.active) return null;
  if (sim.isNetClient || sim.gameOver || (sim.teams?.length ?? 0) < 3) return null;
  const ai = controller(sim, team);
  if (!ai) return null;
  const crisis = goal ?? ai.lastGoal?.crisisState;
  if (!crisis?.targetPos || crisis.stage === 'none' || !Number.isFinite(crisis.timeLeft) || crisis.timeLeft <= 0)
    return null;
  const clock =
    crisis.kind === 'wonder' && sim.mutators?.wonders !== false
      ? wonder
      : crisis.kind === 'relic' && sim.mutators?.relicVictory !== false
        ? relic
        : crisis.kind === 'sacred' && sim.mutators?.sacredVictory !== false
          ? sacred
          : null;
  if (!clock?.active || clock.team !== crisis.enemyTeam || !sim.isEnemyTeam?.(team, crisis.enemyTeam)) return null;
  const remaining = typeof clock.timeLeft === 'number' ? clock.timeLeft : crisis.timeLeft;
  if (!(remaining > 0) || !Number.isFinite(remaining)) return null;
  // An earlier friendly or rival win supersedes this route immediately,
  // even before the next strategic evaluation.
  const earlier = (other: Clock | null | undefined) =>
    other?.active && typeof other.timeLeft === 'number' && other.timeLeft > 0 && other.timeLeft < remaining;
  if (
    (sim.mutators?.wonders !== false && earlier(wonder)) ||
    (sim.mutators?.relicVictory !== false && earlier(relic)) ||
    (sim.mutators?.sacredVictory !== false && earlier(sacred))
  )
    return null;
  return crisis as Passage;
}

/** Verify the actor's own terminal order, including the attack queued after its approach. */
export function marchingToObjective(unit: Marcher, goal: Passage): boolean {
  if (unit.hasRelicId != null) return false;
  if (unit.attackTargetId != null) return unit.attackTargetId === goal.targetBuildingId;
  if (unit.state !== 'MOVING' && unit.state !== 'ATTACK_MOVE') return false;
  const end = unit.waypoints?.at(-1) ?? unit.moveGoal;
  if (!end) return false;
  const dx = end.x - goal.targetPos.x;
  const dz = end.z - goal.targetPos.z;
  return dx * dx + dz * dz <= 18 * 18;
}

function movingFighter(rival: Contact): boolean {
  return (
    (rival.state === 'MOVING' || rival.state === 'ATTACK_MOVE') &&
    rival.hasRelicId == null &&
    !rival.isDecoy &&
    !rival.anchored &&
    !!rival.weapon &&
    !rival.weapon.airOnly
  );
}

function heading(goal: Passage, rival: Contact): number {
  const dx = goal.targetPos.x - rival.x;
  const dz = goal.targetPos.z - rival.z;
  let vx = rival.vx ?? 0;
  let vz = rival.vz ?? 0;
  // A new order turns the unit before its first full step.
  if (vx * vx + vz * vz < 0.01) {
    if (rival.yaw == null) return -1;
    vx = Math.sin(rival.yaw);
    vz = Math.cos(rival.yaw);
  }
  const progress = dx * vx + dz * vz;
  return progress / (Math.sqrt((vx * vx + vz * vz) * (dx * dx + dz * dz)) || 1);
}

export function reinforcesPassage(goal: Passage, rival: Contact, peer: Contact): boolean {
  if (peer === rival || peer.team !== rival.team || !movingFighter(peer) || peer._engagedTargetId != null) return false;
  const dx = peer.x - rival.x;
  const dz = peer.z - rival.z;
  return dx * dx + dz * dz <= COLUMN_NEIGHBOR_RADIUS * COLUMN_NEIGHBOR_RADIUS && heading(goal, peer) >= 0.55;
}

/** Call only for live, visible enemies. A defender, carrier or attacker remains a target. */
export function passingRival(
  sim: PassageWorld,
  team: number,
  goal: Passage,
  rival: Contact,
  formation?: readonly Contact[] | (() => boolean)
): boolean {
  const other = rival.team;
  if (
    other == null ||
    other === team ||
    other === goal.enemyTeam ||
    rival.hasRelicId != null ||
    rival.isDecoy ||
    !sim.isEnemyTeam?.(other, goal.enemyTeam) ||
    !controller(sim, other)
  )
    return false;
  if (rival._engagedTargetId != null) return rival._engagedTargetId === goal.targetBuildingId;
  if (!movingFighter(rival)) return false;
  const forward = heading(goal, rival);
  if (forward >= 0.55) return true;
  // A single tank can turn sideways to round a building while the rest
  // of the visible column advances. Do not extend this to a retreat.
  if (forward < -0.15 || !formation) return false;
  return typeof formation === 'function' ? formation() : formation.some((peer) => reinforcesPassage(goal, rival, peer));
}
