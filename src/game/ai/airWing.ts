/** Air cover and short reinforcement flights using the same visible contacts and orders as the ground squads. */
import { DROPSHIP_RANGE } from '../sim/airliftRules.js';
import type { AIFogLike, AISimulationLike, AIUnitState } from './perception.js';
import type { VisibleEnemyLike } from './squadCommander.js';

interface Point {
  x: number;
  z: number;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.z - b.z);
}

interface AirOrders {
  sim: AISimulationLike;
  team: number;
  home: Point;
  units: AIUnitState[];
  visible: { units: VisibleEnemyLike[]; buildings: VisibleEnemyLike[] };
  fog: AIFogLike | null;
  isReserved: (id: number) => boolean;
}

// Reinforce a friendly front only. An empty ship never scouts for targets or reads hidden defenses.
function landingZone(orders: AirOrders, ship: AIUnitState): Point | undefined {
  const { units, visible, fog, sim, home } = orders;
  const origin = ship.liftOrigin ?? ship;
  let best: Point | undefined;
  let score = 0;
  for (const ally of units) {
    if (ally.flying || !ally.weapon || ally.hp <= 0 || ally.boardTargetId != null) continue;
    const d = distance(origin, ally);
    if (d < 15 || d > DROPSHIP_RANGE - 2 || distance(home, ally) < 15) continue;
    if (!ally.attackTargetId && ally.state !== 'ATTACK_MOVE' && !visible.units.some((e) => distance(e, ally) < 15))
      continue;
    // Approach the friendly side of the engagement, just behind the allied line.
    const x = ally.x + ((origin.x - ally.x) * 3) / d;
    const z = ally.z + ((origin.z - ally.z) * 3) / d;
    if (!fog?.isWorldVisible?.(x, z) || !sim.pathfinder?.isWorldWalkable?.(x, z, { movementClass: 'ground' })) continue;
    if (visible.buildings.some((b) => b.type === 'sam' && Math.hypot(b.x - x, b.z - z) <= (b.weapon?.range ?? 19) + 2))
      continue;
    const priority = (ally.attackTargetId ? 50 : 0) + d;
    if (priority > score) {
      score = priority;
      best = { x, z };
    }
  }
  return best;
}

function runShuttle(orders: AirOrders, ship: AIUnitState): void {
  const { sim, team, units, home, isReserved } = orders;
  if (ship.dropTarget || ship.state !== 'IDLE' || units.some((u) => u.boardTargetId === ship.id)) return;
  const returnTo = units.find((u) => u.type === 'rocket' && u.state === 'IDLE' && distance(u, home) < 16) ?? home;
  if (ship.passengerCount) {
    // If the front has moved away, recover the troops at their original pickup instead.
    const target = (!ship.pathBlocked && landingZone(orders, ship)) || ship.liftOrigin || ship;
    sim.executeNetCommand?.(team, 'unloadDropship', { dropshipId: ship.id, x: target.x, z: target.z });
    return;
  }
  if (distance(ship, returnTo) > 14) {
    sim.issueMove?.([ship.id], returnTo.x, returnTo.z, { attackMove: false });
    return;
  }
  if (ship.liftCooldown || ship.hp < ship.maxHp * 0.55 || !landingZone(orders, ship)) return;
  const squad = units.filter(
    (u) =>
      (u.type === 'rocket' || u.type === 'droid' || u.type === 'purge') &&
      u.state === 'IDLE' &&
      u.hasRelicId == null &&
      !u.isDecoy &&
      !u.isBroodling &&
      !isReserved(u.id) &&
      distance(u, ship) <= 14
  );
  if (squad.length >= 2)
    sim.executeNetCommand?.(team, 'loadDropship', { dropshipId: ship.id, unitIds: squad.map((u) => u.id) });
}

export function directAirWing(orders: AirOrders): void {
  const { sim, units, visible, home, isReserved } = orders;
  const escort = units.find((u) => u.type === 'dropship' && u.passengerCount) ?? home;
  for (const u of units) {
    if ((u.type !== 'interceptor' && u.type !== 'dropship') || u.hp <= 0 || (u.empTimer ?? 0) > 0 || isReserved(u.id))
      continue;
    if (u.type === 'dropship') {
      runShuttle(orders, u);
      continue;
    }
    if (u.state !== 'IDLE') continue;
    let best: VisibleEnemyLike | undefined;
    let bestScore = Infinity;
    for (const target of visible.units) {
      if (!target.flying || target.isDecoy || !orders.fog?.isWorldVisible?.(target.x, target.z)) continue;
      const d = distance(u, target);
      if (d > 35) continue;
      const score = d - (target.type === 'dropship' ? 10 : 0);
      if (score < bestScore) {
        best = target;
        bestScore = score;
      }
    }
    if (best) sim.issueAttack?.([u.id], best.id);
    else if (distance(u, escort) > 10) sim.issueMove?.([u.id], escort.x, escort.z, { attackMove: true });
  }
}
