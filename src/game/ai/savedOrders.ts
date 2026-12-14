import { AICommander } from '../ai.js';
import type { Simulation } from '../simulation.js';

// Stance and target already travel with a unit, including to network guests.
// A local save also needs the issuing commander's bookkeeping so that it
// can release its own temporary orders. Guests never run these commanders.
export type SavedCommanderOrder =
  | { team: number; unitId: number; role: 'interceptor'; carrierId: number; relicId: number }
  | { team: number; unitId: number; role: 'veil'; startedAt: number };

export function saveCommanderOrders(sim: Simulation): SavedCommanderOrder[] | undefined {
  const result: SavedCommanderOrder[] = [];
  for (const ai of sim.aiControllers) {
    if (!(ai instanceof AICommander)) continue;
    const { team, squads } = ai;
    for (const [unitId, order] of squads.relicAssignments) {
      if (order.role !== 'interceptor') continue;
      const u = sim.unitById.get(unitId);
      if (u && u.hp > 0 && u.team === team && u.attackTargetId === order.carrierId)
        result.push({ team, unitId, ...order });
    }
    for (const [unitId, startedAt] of squads._factionTacticsState.cloakStageStartedAt) {
      const u = sim.unitById.get(unitId);
      if (u && u.hp > 0 && u.team === team && u.stance === 'hold')
        result.push({ team, unitId, role: 'veil', startedAt });
    }
  }
  return result.length ? result : undefined;
}

export function restoreCommanderOrders(sim: Simulation, orders?: SavedCommanderOrder[]): void {
  if (!Array.isArray(orders)) return;
  for (const order of orders) {
    if (!order) continue;
    const u = sim.unitById.get(order.unitId);
    if (!u || u.hp <= 0 || u.team !== order.team || sim.teams[u.team]?.isHuman) continue;
    const ai = sim.aiControllers.find((c) => c.team === u.team);
    if (!(ai instanceof AICommander)) continue;
    if (
      order.role === 'interceptor' &&
      u.attackTargetId === order.carrierId &&
      Number.isInteger(order.carrierId) &&
      Number.isInteger(order.relicId)
    ) {
      ai.squads.relicAssignments.set(u.id, { role: order.role, carrierId: order.carrierId, relicId: order.relicId });
    } else if (order.role === 'veil' && u.stance === 'hold' && Number.isFinite(order.startedAt)) {
      ai.squads._factionTacticsState.cloakStageStartedAt.set(u.id, Math.min(sim.time, order.startedAt));
    }
  }
}
