/** Avoid skirmishes between rival AI columns racing to stop the same public clock. */
import type { AICrisisState } from './crisisResponse.js';

type Point = { x: number; z: number };
type Clock = { active?: boolean; team?: unknown; timeLeft?: unknown };
type Seat = { isHuman?: boolean; isWaveDirector?: boolean; defeated?: boolean };
type Controller = {
  team?: number;
  lastGoal?: { crisisState?: AICrisisState };
  squads?: { lastWaveIds?: ReadonlySet<number> };
  knownEnemyBuildings?: ReadonlyMap<number, { team: number; lastSeen: number }>;
  knownEnemyUnits?: ReadonlyMap<number, { team: number; lastSeen: number }>;
};

interface PassageWorld {
  time?: number;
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
  type?: string;
  team?: number;
  state?: string;
  yaw?: number;
  vx?: number;
  vz?: number;
  hasRelicId?: number | null;
  isDecoy?: boolean;
  _engagedTargetId?: number | string | null;
  anchored?: boolean;
  firingRevealTimer?: number;
  weapon?: { airOnly?: boolean } | null;
}

export const COLUMN_NEIGHBOR_RADIUS = 12;
export const OUTPOST_RADIUS = 30;
export const YARD_PERIMETER = 22;

interface Outpost extends Point {
  type: string;
  team?: number;
  weapon?: unknown;
  cooldown?: number;
}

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
  if (unit.attackTargetId != null && unit.attackTargetId === goal.targetBuildingId) return true;
  // A battery may be clearing a forward tower with the original approach
  // still queued behind it. That is still part of the same assault.
  if (
    unit.state !== 'MOVING' &&
    unit.state !== 'ATTACK_MOVE' &&
    !(unit.state === 'ATTACKING' && unit.waypoints?.length)
  )
    return false;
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

export function rivalResponder(sim: PassageWorld, team: number, goal: Passage, other: number | undefined): boolean {
  return (
    other != null &&
    other !== team &&
    other !== goal.enemyTeam &&
    !!sim.isEnemyTeam?.(team, other) &&
    !!sim.isEnemyTeam(other, goal.enemyTeam) &&
    !!controller(sim, other)
  );
}

/** A commander with a column in the field can exercise restraint across
 * its own patrols and outposts. No access to a rival's orders is needed. */
export function pursuingWonder(sim: PassageWorld, team: number, goal: Passage): boolean {
  return goal.kind === 'wonder' && !!controller(sim, team)?.squads?.lastWaveIds?.size;
}

/** A tower on cooldown could be firing at the leader. Marchers should
 * not start a second fight just because the other outpost fired a shot. */
export function bypassOutpost(sim: PassageWorld, team: number, goal: Passage, post: Outpost): boolean {
  if (goal.kind === 'wonder') return rivalResponder(sim, team, goal, post.team);
  return (
    post.type !== 'yard' &&
    post.type !== 'wonder' &&
    (!post.weapon || (post.cooldown ?? 0) <= 0) &&
    rivalResponder(sim, team, goal, post.team)
  );
}

export function insideYard(unit: Point, b: Outpost): boolean {
  const dx = unit.x - b.x;
  const dz = unit.z - b.z;
  return b.type === 'yard' && dx * dx + dz * dz <= YARD_PERIMETER * YARD_PERIMETER;
}

export function atOutpost(unit: Point, b: Point): boolean {
  const dx = unit.x - b.x;
  const dz = unit.z - b.z;
  return dx * dx + dz * dz <= OUTPOST_RADIUS * OUTPOST_RADIUS;
}

/** Ignore uninvolved guards and workers only beside a visible outpost. */
export function quietGuard(u: Contact): boolean {
  return (
    ((u.state === 'IDLE' && !!u.weapon) || u.type === 'harvester' || u.type === 'salvager') &&
    u.hasRelicId == null &&
    u._engagedTargetId == null &&
    (u.firingRevealTimer ?? 0) <= 0 &&
    !u.isDecoy &&
    !u.anchored
  );
}

/** Call only for live, visible enemies. A defender, carrier or attacker remains a target. */
export function passingRival(
  sim: PassageWorld,
  team: number,
  goal: Passage,
  rival: Contact,
  formation?: readonly Contact[] | (() => boolean),
  guardingPost = false
): boolean {
  if (rival.hasRelicId != null || rival.isDecoy || !rivalResponder(sim, team, goal, rival.team)) return false;
  if (goal.kind === 'wonder') {
    // Harvester sniping, even well outside a base, draws a response from
    // nearby outposts. Keep the column on the clock instead.
    if (
      !guardingPost &&
      (rival.type === 'harvester' || rival.type === 'salvager' || rival.type === 'towrig' || rival.type === 'mcv')
    )
      return true;
    if (rival._engagedTargetId != null && rival._engagedTargetId === goal.targetBuildingId) return true;
    // A formation stops moving to fight its way past the Wonder owner's
    // defenses. Compare observed combat with our own recent sightings.
    if (typeof rival._engagedTargetId === 'number') {
      const observer = controller(sim, team);
      const target =
        observer?.knownEnemyBuildings?.get(rival._engagedTargetId) ??
        observer?.knownEnemyUnits?.get(rival._engagedTargetId);
      if (target && target.team === goal.enemyTeam && (sim.time ?? 0) - target.lastSeen <= 2) return true;
    }
    // A column may have to turn away from the goal or stop briefly at a
    // choke. A shot in passing does not establish who was under attack.
    // A directed attack, on the other hand, is still grounds for defense.
    if (pursuingWonder(sim, team, goal) && (movingFighter(rival) || quietGuard(rival))) return true;
    // A fast vehicle can pull ahead of its escort or disappear around a
    // bend. Real forward motion is stronger evidence than facing alone.
    if (
      movingFighter(rival) &&
      (rival.firingRevealTimer ?? 0) <= 0 &&
      rival._engagedTargetId == null &&
      (rival.vx ?? 0) ** 2 + (rival.vz ?? 0) ** 2 > 0.25 &&
      heading(goal, rival) >= 0.55
    )
      return true;
  }
  // Sentries need evidence of an advancing group, not just a single
  // vehicle headed in the same direction. Break off as soon as it fires.
  if (guardingPost && ((rival.firingRevealTimer ?? 0) > 0 || !movingFighter(rival))) return false;
  if (rival._engagedTargetId != null) return rival._engagedTargetId === goal.targetBuildingId;
  if (!movingFighter(rival)) return false;
  const forward = heading(goal, rival);
  if (!guardingPost && forward >= 0.55) return true;
  // A single tank can turn sideways to round a building while the rest
  // of the visible column advances. Do not extend this to a retreat.
  if (forward < -0.15 || !formation) return false;
  return typeof formation === 'function' ? formation() : formation.some((peer) => reinforcesPassage(goal, rival, peer));
}
