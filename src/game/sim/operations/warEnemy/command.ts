import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import type { SimUnitState } from '../../../simulation.js';
import type { Field } from '../types.js';
import { march } from './deployment.js';
import { huntHeat } from './heat.js';
import { intercept, raid, seize } from './intel.js';
import { anchor, escort, probe, recover, recoverWreck } from './tactics.js';
import {
  center,
  commandTime,
  distance,
  loadArmy,
  members,
  saveArmy,
  type Column,
  type Command,
  type Point,
  type WarOrder,
} from './state.js';

function reroute(column: Column, target: Cell, behavior: WarOrder): void {
  column.diverted = behavior;
  column.leg = 0;
  column.route = [target];
  delete column.protectedId;
  delete column.regroup;
  delete column.next;
  delete column.heat;
  delete column.lastPosition;
}

/** A mission can change a commander's plan, never acquire its named actors. */
export function orderWarGroup(sim: Field, team: number, target: Cell, behavior: WarOrder): void {
  if (sim.isNetClient || team <= 0) return;
  const state = loadArmy(sim, team);
  if (!state) return;
  const now = commandTime(sim);
  for (const column of state.columns) {
    reroute(column, target, behavior);
    column.ready = now;
  }
  saveArmy(sim, team, state);
}

function reinforcement(command: Command, column: Column): void {
  const { op, sim, now } = command;
  if (
    op.code === 'R5' &&
    command.front.faction === 'chitin' &&
    !column.next &&
    sim.campaignRuntime!.getFlag('dw:mouthSealed') === true &&
    !column.diverted
  ) {
    column.role = 'guard';
    column.route = [column.home];
    column.ready = now;
    return;
  }
  // The guns are autonomous site actors. The first committed round draws
  // the train guards out of the works, leaving the production line exposed.
  if (op.code === 'G4' && column.home === 'C1' && !column.diverted && column.ready > now) {
    if (sim.campaignRuntime!.getFlag('dw:fired') === true || command.state.stopped) {
      column.ready = now;
      reroute(column, 'C4', 'attack');
    } else {
      column.ready = Math.max(column.ready, 90);
    }
  }
}

function breakGuard(command: Command, column: Column): void {
  const { sim, team, front } = command;
  const id = column.protectedId;
  if (!id) return;
  const post = sim.buildingById.get(id) ?? sim.unitById.get(id);
  if (post?.team === team && post.hp > 0) return;
  delete column.protectedId;
  // A captured site can be retaken at its last known location. Otherwise a
  // surviving picket falls back to the closest actual gun or field base.
  if (sim.campaignRuntime!.difficulty === 'hard' && command.visible.some((t) => t.id === id)) {
    column.role = 'line';
    column.route = [column.home];
    column.leg = 0;
    return;
  }
  const from = center(sim, column.home);
  const defenses = sim.buildings.filter(
    (b) => b.team === team && b.hp > 0 && (b.weapon || b.id === command.state.works)
  );
  const base = defenses.sort((a, b) => distance(from, a) - distance(from, b))[0];
  const fallback = base && command.sites.find((s) => s.kind === 'building' && s.id === base.id);
  if (base) {
    reroute(column, fallback?.cell ?? front.origin, 'withdraw');
    column.protectedId = base.id;
  } else {
    column.role = 'line';
    column.route = march(front, 'line', column.home);
    column.leg = 0;
  }
}

function advance(command: Command, column: Column, from: Point): Point {
  const { sim, front, op } = command;
  if (column.diverted) {
    const cell = column.route[0];
    const goal = center(sim, cell);
    if (distance(goal, from) > 8) return goal;
    if (column.diverted === 'attack') {
      if (column.role === 'guard') column.role = 'line';
    } else {
      column.home = cell;
      column.role = 'guard';
    }
    delete column.diverted;
  }
  if (column.role === 'guard') return center(sim, column.home);
  if (op.code === 'R5' && front.faction === 'chitin') {
    const heat = huntHeat(command, column, members(sim, command.team, column));
    if (heat) return heat;
  }
  const route = column.route;
  while (column.leg < route.length && distance(from, center(sim, route[column.leg])) < 9) column.leg++;
  const reported = raid(command, column, from);
  if (reported) return { x: reported.x, z: reported.z };
  return center(sim, route[Math.min(column.leg, route.length - 1)]);
}

function bypass(command: Command, column: Column, unit: SimUnitState, goal: Point): Point {
  const { sim, team, now, front } = command;
  if (
    !column.lastPosition ||
    distance(column.lastPosition, unit) > 4 ||
    distance(unit, goal) < 10 ||
    unit.attackTargetId != null
  ) {
    column.lastPosition = { x: unit.x, z: unit.z };
    column.lastProgress = now;
    return goal;
  }
  if (now - (column.lastProgress ?? 0) < 10 || unit.flying || column.role === 'guard') return goal;
  column.lastProgress = now;
  const options = {
    teamId: team,
    teamAlliance: sim._getAlliance(team),
    movementClass: unit.movementClass,
    allowPartial: false,
  };
  if (sim.pathfinder.findPathWorld(unit.x, unit.z, goal.x, goal.z, options).length) {
    delete column.next;
    return goal;
  }
  delete column.heat;
  for (const cell of [front.flank, ...front.advance]) {
    const point = center(sim, cell);
    if (distance(point, unit) < 12 || distance(point, goal) < 5) continue;
    if (!sim.pathfinder.findPathWorld(unit.x, unit.z, point.x, point.z, options).length) continue;
    column.route.splice(column.leg, 0, cell);
    return point;
  }
  return center(sim, front.origin);
}

function assault(command: Command, column: Column, unit: SimUnitState): boolean {
  const { sim, front } = command;
  if (column.diverted === 'withdraw') {
    anchor(command, unit);
    return false;
  }
  if (recover(command, unit)) {
    anchor(command, unit);
    return true;
  }
  if (unit.isEngineer) {
    const post = seize(command, unit);
    if (!post) return false;
    return unit.engineerTargetId === post.id || sim.issueEngineerAction(unit.id, post.id);
  }
  if (unit.type === 'towrig' && recoverWreck(command, unit)) return true;
  const target = intercept(command, column, unit);
  anchor(command, unit, target);
  if (!target) return false;
  // A committed pack can fight through a screen but won't pursue another
  // machine off the vein before the next fork.
  if (
    front.faction === 'chitin' &&
    column.heat &&
    target.id !== column.heat.id &&
    distance(target, unit) > (unit.weapon?.range ?? 0) + 2
  )
    return false;
  if (unit.attackTargetId === target.id) return true;
  return sim.issueAttack(unit.id, target.id, { requireSight: true }) > 0;
}

function patrol(command: Command, column: Column, unit: SimUnitState, goal: Point): void {
  const { sim } = command;
  if (unit.state !== 'IDLE' || !unit.weapon || unit.type === 'siege') return;
  if (unit.id !== column.ids[0] && column.role === 'guard') return;
  const dx = column.home[0] === 'E' ? -6 : 6;
  const dz = column.home[1] === '5' ? -5 : 5;
  const a = { x: goal.x + dx, z: goal.z - dz };
  const b = { x: goal.x - dx, z: goal.z + dz };
  sim.issuePatrol(unit.id, a.x, a.z, b.x, b.z);
}

export function direct(command: Command, column: Column): void {
  const { sim, now, team } = command;
  const surviving = members(sim, team, column);
  if (surviving.length !== column.ids.length) column.ids = surviving.map((u) => u.id);
  // The Core bearer and the soldier dispatched to pick it up are controlled
  // by the beacon objective until the prize is dropped or the order expires.
  const recovery = sim.campaignRuntime!.getFlag('dw:recovery:' + team);
  const units = surviving.filter((u) => u.hasRelicId == null && u.id !== recovery);
  if (!units.length) return;
  reinforcement(command, column);
  if (column.ready > now || (column.regroup ?? 0) > now) return;
  if (column.role === 'guard' && !column.diverted) breakGuard(command, column);
  if (!column.diverted && probe(command, column, units)) return;
  const lead = units[0];
  const goal = bypass(command, column, lead, advance(command, column, lead));
  const change = !column.next || distance(goal, column.next) > 3;
  const ids: number[] = [];
  for (const unit of units) {
    if (unit.garrisonedIn || unit.empTimer > 0) continue;
    if (unit.stance === 'hold') sim.setUnitStance(unit.id, 'guard');
    if (assault(command, column, unit)) continue;
    const follow = column.diverted ? undefined : escort(command, column, unit);
    if (follow) {
      if (distance(follow, unit) > 7 && (!unit.moveGoal || distance(follow, unit.moveGoal) > 6))
        sim.issueMove(unit.id, follow.x, follow.z, { attackMove: true });
      continue;
    }
    if (distance(goal, unit) < 8) {
      patrol(command, column, unit, goal);
      continue;
    }
    if (change || unit.state === 'IDLE' || unit.state === 'ATTACKING' || !unit.moveGoal) ids.push(unit.id);
  }
  column.next = { x: goal.x, z: goal.z };
  if (ids.length) sim.issueMove(ids, goal.x, goal.z, { attackMove: column.diverted !== 'withdraw' });
}
