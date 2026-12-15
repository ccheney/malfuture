import { WORLD_SIZE, clamp } from '../../engine/math.js';
import type { Simulation, SimUnitState } from '../simulation.js';
import type { UnitState } from '../types.js';

export function isSupportVehicle(type: string): boolean {
  return type === 'logistics' || type === 'leviathan';
}

type SupportOrder = NonNullable<UnitState['supportOrder']>;

export function readSupportOrder(raw: unknown): SupportOrder | undefined {
  if (!raw || typeof raw !== 'object') return;
  const { escortIds, x, z } = raw as Partial<SupportOrder>;
  if (
    !Array.isArray(escortIds) ||
    !escortIds.every(Number.isSafeInteger) ||
    typeof x !== 'number' ||
    !Number.isFinite(x) ||
    typeof z !== 'number' ||
    !Number.isFinite(z)
  )
    return;
  return { escortIds: escortIds.slice(), x, z };
}

/** Fixed rear offset from the column's centroid, so it does not flip as units overshoot the goal. */
export function supportFormation(units: SimUnitState[], x: number, z: number, queued: boolean) {
  const assignments = new Map<number, SupportOrder>();
  const supports = units.filter((u) => isSupportVehicle(u.type) && u.stance !== 'hold');
  if (!supports.length) return assignments;
  const line = units.filter((u) => u.weapon && !u.flying);
  if (!line.length) return assignments;
  const start = (u: SimUnitState) => (queued ? (u.waypoints.at(-1) ?? u.moveGoal ?? u) : u);
  const dx = x - line.reduce((sum, u) => sum + start(u).x, 0) / line.length;
  const dz = z - line.reduce((sum, u) => sum + start(u).z, 0) / line.length;
  const length = Math.hypot(dx, dz) || 1;
  const escortIds = line.map((u) => u.id);
  for (let i = 0; i < supports.length; i++) {
    const depth = supports[i].type === 'leviathan' ? 8 : 4;
    const lateral = (i - (supports.length - 1) * 0.5) * 2;
    assignments.set(supports[i].id, {
      escortIds,
      x: (-depth * dx - lateral * dz) / length,
      z: (-depth * dz + lateral * dx) / length,
    });
  }
  return assignments;
}

/** Follow the actual firing line, including stops. Never path beyond a broken formation. */
export function stepSupportOrder(sim: Simulation, u: SimUnitState, dt: number): void {
  const order = u.supportOrder!;
  let x = 0,
    z = 0,
    n = 0,
    advancing = false,
    nextLeg = 0;
  for (const id of order.escortIds) {
    const peer = sim.unitById.get(id);
    if (!peer || peer.hp <= 0 || peer.team !== u.team || !peer.weapon || peer.garrisonedIn) continue;
    x += peer.x;
    z += peer.z;
    n++;
    if (peer.waypoints.length < u.waypoints.length) nextLeg++;
    if (peer.state === 'ATTACK_MOVE' || peer.state === 'ATTACKING' || peer._engagedTargetId != null) advancing = true;
  }
  // Move with the majority on a queued turn, even if the previous leg ended in combat.
  if (nextLeg > n / 2 && u.waypoints[0]?.supportOrder) {
    sim._advanceWaypointOrPatrol(u);
    u.path = [];
    u.moveGoal = null;
    return;
  }
  if (n) {
    x = clamp(x / n + order.x, 1.5, WORLD_SIZE - 1.5);
    z = clamp(z / n + order.z, 1.5, WORLD_SIZE - 1.5);
    if (Math.hypot(x - u.x, z - u.z) > 1.25) {
      if (
        !u.moveGoal ||
        (sim.tick % 4 === 0 && Math.hypot(x - u.moveGoal.x, z - u.moveGoal.z) > 0.75) ||
        (!u.path.length && sim.tick % 20 === 0)
      ) {
        u.moveGoal = { x, z };
        u.path = sim._computePathForUnit(u, x, z);
        if (u.stance === 'guard') u.guardAnchor = { x, z };
      }
      if (u.path.length) {
        sim._followPath(u, dt);
        return;
      }
    }
  }
  u.vx = u.vz = 0;
  u.path = [];
  if (!advancing) {
    u.supportOrder = undefined;
    u.moveGoal = null;
    u.attackMove = false;
    sim._advanceWaypointOrPatrol(u);
  }
}
