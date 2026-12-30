// The CLI and Chrome pilots submit the same orders. This module has no
// game startup, filesystem or test framework imports.
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { type Battle, distance, live, type Cell } from '../src/game/sim/operations/war/battle.js';

export const force = (b: Battle) =>
  b.units.filter((u) => u.team === 0 && live(u) && (u.weapon || u.type === 'leviathan' || u.isEngineer));

export function act(b: Battle, id: string) {
  const action = fieldReport(b.rt)?.actions.find((a) => a.id === id);
  if (!action?.available || b.flag('issued')) return false;
  if (!b.sim.executeNetCommand(0, 'campaign_field_order', { order: id })) throw new Error('Order rejected ' + id);
  return true;
}

/** Play through normal orders on a live map. No killing enemies in the
 * fixture, teleporting the player, or raising the player's spending limit. */
export function march(
  b: Battle,
  cell: Cell | { x: number; z: number },
  targets: string[] = [],
  attack = false,
  squad = force(b)
) {
  const mark = targets.map((key) => b.get(key)).find((actor) => actor && actor.team !== 0);
  const goal = b.at(cell);
  const shoot: number[] = [],
    move: number[] = [];
  for (const u of squad) {
    if (mark && b.visible(mark) && u.weapon) {
      if (u.attackTargetId !== mark.id) shoot.push(u.id);
    } else if (
      distance(u, goal) >= 9 &&
      !u.anchored &&
      (!u.moveGoal || distance(u.moveGoal, goal) > 12 || u.state === 'IDLE')
    ) {
      move.push(u.id);
    }
  }
  if (shoot.length) b.sim.issueAttack(shoot, mark!.id, { requireSight: true });
  if (move.length) b.send(move, goal, attack);
}

export function construct(b: Battle, plan = ['power', 'refinery', 'droidbay']) {
  const owned = b.buildings.filter((u) => u.team === 0);
  const need = plan.find(
    (type, index) =>
      owned.filter((u) => u.type === type).length <= plan.slice(0, index).filter((x) => x === type).length
  );
  const base = owned[0];
  if (!need || !base) return;
  const c = b.sim.map.worldToTile(base.x, base.z);
  for (let dx = -9; dx < 10; dx++)
    for (let dz = -8; dz < 9; dz++) {
      const tx = c.tx + dx,
        tz = c.tz + dz;
      if (b.sim.canPlaceBuilding(0, need, tx, tz) && b.sim.placeBuilding(0, need, tx, tz)) return;
    }
}

/** Send a real engineer. Until the building is spotted the only order
 * available to this squad is a move towards the published survey cell. */
export function capture(b: Battle, key: string, cell: Cell, squad = force(b).filter((u) => u.isEngineer)) {
  const asset = b.building(key);
  if (!asset || asset.team === 0 || !squad.length) return;
  if (!b.visible(asset)) march(b, cell, [], false, squad);
  else
    for (const engineer of squad) {
      if (engineer.engineerTargetId !== asset.id) b.sim.issueEngineerAction(engineer.id, asset.id);
    }
}

export function train(b: Battle, category: 'droid' | 'vehicle', types: string[]) {
  if (b.player.queues[category].length) return;
  const item = types.find((type) => b.sim.canQueueProduction(0, category, type));
  if (item && !b.sim.queueProduction(0, category, item)) throw new Error('Production rejected ' + item);
}

export type Orders = (battle: Battle, time: number) => void;
export interface Trial {
  timeout: number;
  orders: Orders;
}
