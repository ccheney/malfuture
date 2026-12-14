import { BUILDINGS, UNITS } from '../config.js';
import { FACTION_MECHANICS_CONSTANTS } from '../sim/factionMechanics.js';
import type { AICommander } from '../ai.js';
import type { Simulation, SimUnitState } from '../simulation.js';
import type { VisibleEnemyLike } from './squadCommander.js';
import { isAllyTeamFor, isEnemyTeamFor } from './aiHelpers.js';
import { assaultPower } from './baseAssault.js';
import { openingAt } from './battleOpenings.js';
import type { AICrisisState } from './crisisResponse.js';
import type { AIPerceptionSnapshot, AISimulationLike, AITeamState, AIUnitState } from './perception.js';

type Snapshot = Partial<AIPerceptionSnapshot> | null | undefined;
type Point = { x: number; z: number };

/** Use the actual firing envelope, including optics, siege deployment,
 * weather and the building footprint. A forced attack from far away
 * prevents firing on the approach. */
export function canFocusObjective(
  sim: AISimulationLike,
  unit: AIUnitState,
  site: VisibleEnemyLike,
  deployed = false
): boolean {
  if (!unit.weapon || unit.weapon.airOnly) return false;
  const distance = Math.hypot(unit.x - site.x, unit.z - site.z);
  if (distance > 52 || distance < (unit.weapon.minRange ?? 0)) return false;
  const def = BUILDINGS[site.type];
  const radius = 0.8 * Math.max(def?.w ?? 1, def?.h ?? 1);
  // The tactical pool contains live units. Isolated tests can provide an
  // abbreviated unit and omit the simulation's range resolver.
  const reach = sim._getEffectiveRange?.(unit.team, unit.weapon, unit as SimUnitState) ?? unit.weapon.range;
  if (deployed) {
    const anchored = unit.anchored ? 1 : FACTION_MECHANICS_CONSTANTS.ironbloom.siegeAnchorRangeMult;
    return distance <= reach * anchored + radius;
  }
  return distance <= reach + radius + (unit.anchored ? 0 : 1.5);
}

/** A public clock lets independent commanders aim for the same arrival
 * window. Each estimates travel from its own column and current sightings.
 * The second attack leaves time to fight, even across a large map. */
export function planTimedAssault(
  sim: AISimulationLike,
  team: number,
  ts: AITeamState,
  crisis: AICrisisState,
  snap: Snapshot,
  ready: readonly AIUnitState[],
  targetSize: number,
  sinceWave: number,
  marching: number,
  redirect: boolean
): boolean {
  const goal = crisis.targetPos;
  if (!goal || !ready.length) return false;
  const distance = (p: Point) => Math.hypot(goal.x - p.x, goal.z - p.z);
  const arrivals: number[] = [];
  let siege = 0;
  for (const u of ready) {
    const speed = Math.max(1, u.speed || UNITS[u.type]?.speed || 4);
    arrivals.push((Math.max(0, distance(u) - 16) * (u.flying ? 1 : 1.25)) / speed);
    if (u.type === 'siege' || u.type === 'railgun' || u.type === 'leviathan') siege++;
  }
  arrivals.sort((a, b) => a - b);
  // Allow for a slow artillery line without letting an isolated straggler
  // decide when everybody leaves. Avoid ordering the same survivors again.
  const eta = arrivals[Math.floor(arrivals.length * 0.75)] + 5;
  const slack = crisis.timeLeft - eta;
  const power = assaultPower(ready);
  if (slack <= 30) {
    // A single nearby survivor may be enough to finish the structure. Distant
    // reinforcements still leave together while they can catch the first group.
    if (slack <= 5)
      return arrivals[0] < crisis.timeLeft && (ready.length >= 3 || crisis.timeLeft < 24 || arrivals[0] < 10);
    return (redirect || sinceWave >= 10) && (ready.length >= 4 || (ready.length >= 2 && power >= 6));
  }

  const target = crisis.targetBuildingId == null ? null : snap?.knownEnemyBuildings?.get(crisis.targetBuildingId);
  let defenses = 0;
  let defenders = 0;
  let otherAttackers = 0;
  for (const b of snap?.knownEnemyBuildings?.values() ?? []) {
    if (b.constructing || b.poweredOff || b.empDisabled || b.type === 'sam' || distance(b) > 44) continue;
    if ((b.isDefense || b.type === 'aegis_dome') && isAllyTeamFor(sim, crisis.enemyTeam, b.team)) defenses++;
  }
  for (const u of snap?.knownEnemyUnits?.values() ?? []) {
    if (u.isDecoy || !UNITS[u.type]?.weapon || distance(u) > 40 || (sim.time ?? 0) - u.lastSeen > 6) continue;
    if (isAllyTeamFor(sim, crisis.enemyTeam, u.team)) defenders += u.threatValue;
    else if (isEnemyTeamFor(sim, crisis.enemyTeam, u.team) && snap?.fog?.isWorldVisible?.(u.x, u.z)) otherAttackers++;
  }
  const weak = target && target.hpEst < target.maxHp * 0.55;
  const opening = (weak || otherAttackers >= 4) && eta <= 40;
  const enough = Math.max(8, Math.min(24, Math.ceil(targetSize * 0.7 + defenses + defenders * 0.22)));
  const column = ready.length >= enough || (ready.length >= 7 && power >= enough * 2);
  // A rival's assault may already be over. Take the opening before the
  // defender replaces the screen, even if the structure itself is intact.
  const gap = openingAt(snap, crisis.enemyTeam, goal);
  if (gap && eta <= 30 && ready.length >= 5 && power >= Math.max(8, gap.remaining, defenders + 3 * defenses))
    return true;
  if (redirect && (column || ready.length >= 8) && (eta > 90 || slack < 100 || arrivals[0] < 12)) return true;
  if (sinceWave < 20 && marching > 0) return false;
  if (opening && (column || (ready.length >= 4 && power >= 7))) return true;

  // A factory finishing a strider shortly, or enough processing to buy one,
  // is worth a short wait at a well-defended site. Never wait on empty stores.
  const incoming = ts.queues?.vehicle?.some(
    (item) =>
      (item.type === 'siege' || item.type === 'railgun' || item.type === 'leviathan') &&
      item.buildTime - item.progress <= Math.min(18, slack - 30)
  );
  const canTrain =
    !ts.lowPower &&
    (ts.credits ?? 0) + 15 * ((ts.vtxProcessRate ?? 0) + (ts.vtxRelayIncome ?? 0)) >= UNITS.siege.cost &&
    (ts.alloy ?? 0) + 15 * (ts.alloyIncome ?? 0) >= (UNITS.siege.alloyCost ?? 0) &&
    snap?.myBuildings?.some((b) => b.type === 'factory' && b.hp > 0 && !b.poweredOff && (b.buildProgress ?? 1) >= 1);
  const holdForSiege = !siege && defenses >= 2 && (incoming || (slack > 85 && canTrain));

  const duration =
    crisis.kind === 'wonder'
      ? (sim.strategy?.wonderVictory?.duration ?? 240)
      : (sim.relics?.ascendance?.duration ?? 300);
  const multipleRivals = sim.teams?.some(
    (seat, i) =>
      i !== team && !seat.defeated && isEnemyTeamFor(sim, team, i) && isEnemyTeamFor(sim, crisis.enemyTeam, i)
  );
  const arrivalWindow = duration - (multipleRivals ? 115 : 85);
  if (slack > arrivalWindow && (multipleRivals || !column || siege < 2)) return false;
  if (holdForSiege && slack > Math.max(40, arrivalWindow - 18)) return false;
  if (column) return true;
  if (marching > 0 && sinceWave < 44) return false;
  // Newly trained units collect into a second group before reinforcing. A
  // cash-starved commander with no factory should still join the attack.
  const imminent = slack <= 50;
  return (
    ready.length >= (imminent ? 4 : 6) &&
    (imminent || (!incoming && !canTrain) || power >= enough || slack < arrivalWindow - 22)
  );
}

/**
 * Keep a moving screen just ahead of its own artillery, using only existing
 * orders. The commander's throttle can only reduce movement speed. It is
 * released under fire, on the final approach or when time is running out.
 */
export function columnSpeed(
  sim: Pick<Simulation, 'aiControllers' | 'teams' | 'strategy' | 'relics' | 'unitById'>,
  u: SimUnitState
): number {
  if (
    u.state !== 'MOVING' ||
    !u.waypoints?.length ||
    !u.moveGoal ||
    u.hasRelicId != null ||
    !(sim.strategy?.wonderVictory?.active || sim.relics?.ascendance?.active) ||
    sim.teams[u.team]?.isHuman !== false
  )
    return u.speed;
  const ai = sim.aiControllers?.find((candidate) => candidate.team === u.team) as AICommander | undefined;
  const mission = ai?.lastGoal?.crisisState;
  const target = mission?.targetPos;
  const ids = ai?.squads?.lastWaveIds;
  if (!mission || !target || !ids?.has(u.id) || (u.hitFlash ?? 0) > 0 || !Number.isFinite(mission.timeLeft))
    return u.speed;
  const clock =
    mission.kind === 'wonder' ? sim.strategy?.wonderVictory : mission.kind === 'relic' ? sim.relics?.ascendance : null;
  const end = u.waypoints.at(-1)!;
  if (!clock?.active || clock.team !== mission.enemyTeam || Math.hypot(target.x - end.x, target.z - end.z) > 18)
    return u.speed;
  const x = target.x - u.x,
    z = target.z - u.z;
  const d = Math.hypot(x, z);
  if (d < 46 || mission.timeLeft < d / 3 + 32) return u.speed;
  let cap = u.speed;
  for (const id of ids) {
    const v = sim.unitById.get(id);
    if (
      !v ||
      v.team !== u.team ||
      v.speed >= cap ||
      v.flying ||
      v.state !== 'MOVING' ||
      !v.moveGoal ||
      v.hp <= 0 ||
      v.hasRelicId != null ||
      !v.waypoints?.length ||
      v.stuckTimer > 0.5 ||
      (v.type !== 'siege' && v.type !== 'railgun' && v.type !== 'leviathan' && v.type !== 'tank')
    )
      continue;
    const dx = u.x - v.x,
      dz = u.z - v.z;
    if (
      dx * dx + dz * dz > 24 * 24 ||
      x * dx + z * dz < d * 6 ||
      Math.abs(u.moveGoal.x - v.moveGoal.x) > 14 ||
      Math.abs(u.moveGoal.z - v.moveGoal.z) > 14
    )
      continue;
    cap = v.speed;
  }
  return cap;
}

/** Concentrate a battery on a visible emplacement blocking its path.
 * A move alone would have the artillery drive past within point blank
 * range while firing at the nearest infantry. Queue the original route
 * behind the attack so the column moves on as soon as the breach opens. */
export function clearApproach(
  sim: AISimulationLike,
  mission: AICrisisState,
  unit: AIUnitState,
  buildings: readonly VisibleEnemyLike[]
): boolean {
  const target = mission.targetPos;
  if (
    !target ||
    !sim.issueAttack ||
    !sim.issueMove ||
    !unit.weapon ||
    unit.weapon.airOnly ||
    unit.hasRelicId != null ||
    unit.boardTargetId != null ||
    unit.flying
  )
    return false;
  const remaining = Math.hypot(target.x - unit.x, target.z - unit.z);
  if (remaining < 43 || mission.timeLeft < remaining / 3.5 + 25) return false;
  const end = unit.waypoints?.at(-1) ?? unit.moveGoal;
  if (!end || Math.hypot(end.x - target.x, end.z - target.z) > 18) return false;
  if (unit.attackTargetId != null) return !!unit.waypoints?.length;
  const range = unit.weapon.range;
  const artillery = unit.type === 'siege' || unit.type === 'railgun' || unit.type === 'leviathan';
  const reach = range + (artillery ? 6 : 4);
  let best: VisibleEnemyLike | undefined;
  let score = Infinity;
  for (const b of buildings) {
    if ((b.hp ?? 1) <= 0 || b.team == null || !isAllyTeamFor(sim, mission.enemyTeam, b.team)) continue;
    const gun = b.weapon ?? BUILDINGS[b.type]?.weapon;
    if (!gun || gun.airOnly) continue;
    const d = Math.hypot(b.x - unit.x, b.z - unit.z);
    if (d > reach || d < (unit.weapon.minRange ?? 0)) continue;
    const forward = ((b.x - unit.x) * (target.x - unit.x) + (b.z - unit.z) * (target.z - unit.z)) / remaining;
    if (forward < -2) continue;
    const weight = d - 0.4 * forward - (b.type === 'artillery' || b.type === 'obelisk' ? 9 : 0);
    if (weight < score) {
      best = b;
      score = weight;
    }
  }
  if (!best) return false;
  const resume = unit.moveGoal;
  const approach =
    unit.state === 'MOVING' && resume && unit.waypoints?.length ? [resume, ...unit.waypoints.slice(0, -1)] : [];
  const ids = [unit.id];
  sim.issueAttack(ids, best.id);
  for (const waypoint of approach) sim.issueMove(ids, waypoint.x, waypoint.z, { queue: true, attackMove: false });
  sim.issueMove(ids, end.x, end.z, { queue: true, attackMove: false });
  return true;
}
