import type { SimUnitState } from '../../../simulation.js';
import { toggleSiegeAnchor, type FactionMechanicsSimLike } from '../../factionMechanics.js';
import { center, distance, members, type Column, type Command, type Contact, type Point } from './state.js';

function stepTowards(from: Point, to: Point, amount: number): Point {
  const fraction = Math.min(1, amount / Math.max(1, distance(from, to)));
  return { x: from.x + (to.x - from.x) * fraction, z: from.z + (to.z - from.z) * fraction };
}

function move(command: Command, unit: SimUnitState, p: Point): void {
  if (unit.moveGoal && distance(unit.moveGoal, p) < 2.5 && unit.state === 'MOVING') return;
  command.sim.issueMove(unit.id, p.x, p.z);
}

// Exploit existing Vitrix regeneration. Only the ordinary simulation can
// restore armor, and it must find a live tile and pay Alloy for each tick.
function green(command: Command, unit: SimUnitState): Point | undefined {
  const { sim, team } = command;
  if (sim.teams[team].alloy <= 0) return;
  const fog = sim.teamFogs[team];
  const { tx, tz } = sim.map.worldToTile(unit.x, unit.z);
  const options = { teamId: team, teamAlliance: sim._getAlliance(team) };
  let best: Point | undefined,
    bestRange = 31;
  for (let x = tx - 15; x <= tx + 15; x++) {
    for (let z = tz - 15; z <= tz + 15; z++) {
      if (!sim.map.inBounds(x, z)) continue;
      const i = z * sim.map.size + x;
      if (sim.crystalSim.roots[i] <= 0.15 && !sim.crystalSim.amount[i]) continue;
      const point = sim.map.tileToWorld(x, z);
      const range = distance(unit, point);
      if (
        range >= bestRange ||
        !fog?.isWorldVisible?.(point.x, point.z) ||
        !sim.pathfinder.isTileWalkable(x, z, options)
      )
        continue;
      best = point;
      bestRange = range;
    }
  }
  return best;
}

function screen(command: Command, unit: SimUnitState): Point | undefined {
  const { sim, team, front } = command;
  const base = center(sim, front.origin);
  let best: Point = base;
  for (const b of sim.buildings) {
    if (b.team !== team || b.hp <= 0 || (!b.weapon && b.type !== 'aegis_dome')) continue;
    if (distance(b, unit) < distance(best, unit)) best = b;
  }
  if (distance(unit, best) > 9) return stepTowards(unit, best, 17);
}

export function recover(command: Command, unit: SimUnitState): boolean {
  const { front, state, sim, now } = command;
  if (!unit.weapon || (front.faction !== 'aurelia' && front.faction !== 'chitin' && front.faction !== 'ironbloom'))
    return false;
  const wounded = unit.hp < unit.maxHp * 0.5;
  const exhausted = (unit.maxShieldHp ?? 0) > 0 && (unit.shieldHp ?? 0) < (unit.maxShieldHp ?? 0) * 0.12;
  const rest = state.resting?.[unit.id];
  if (rest) {
    if (now > rest.until + 28) {
      delete state.resting![unit.id];
      return false;
    }
    if (now > rest.until || (!exhausted && unit.hp > unit.maxHp * 0.8)) return false;
    if (distance(unit, rest) > 1) move(command, unit, rest);
    else if (unit.stance !== 'hold') sim.setUnitStance(unit.id, 'hold');
    return true;
  }
  if (!wounded && !exhausted) return false;
  if (front.faction === 'ironbloom' && unit.category !== 'vehicle') return false;
  const rally = front.faction === 'chitin' ? green(command, unit) : screen(command, unit);
  if (!rally) return false;
  const resting = (state.resting ??= {});
  resting[unit.id] = { ...rally, until: now + (front.faction === 'chitin' ? 15 : 8) };
  move(command, unit, rally);
  return true;
}

/** Once the pickets are engaged they break contact. The response marks a
 * stationary danger area for the fast column, not a tracked enemy unit. */
export function probe(command: Command, column: Column, units: SimUnitState[]): boolean {
  const { front, visible, state, sim, now } = command;
  if (column.role !== 'probe' || column.probed || !units.length) return false;
  const lead = units[0];
  const first = visible.find((t) => distance(t, lead) < 21 && (t.weapon || t.type === 'radar'));
  if (!first) return false;
  column.probed = true;
  state.ambush = { x: first.x, z: first.z };
  if (front.faction !== 'glassbone') return false;
  column.regroup = now + 9;
  const fallback = stepTowards(lead, center(sim, front.origin), 23);
  sim.issueMove(
    units.map((u) => u.id),
    fallback.x,
    fallback.z
  );
  if (sim.campaignRuntime!.difficulty === 'hard') {
    const strike = state.columns.find((g) => g.role === 'flank' && g.ready > now);
    if (strike) strike.ready = Math.min(strike.ready, now + 8);
  }
  return true;
}

export function anchor(command: Command, unit: SimUnitState, target?: Contact): void {
  if (command.front.faction !== 'ironbloom' || unit.type !== 'siege') return;
  const range = target && distance(unit, target);
  const deploy = range !== undefined && range >= 8 && range <= (unit.weapon?.range ?? 0) + 3;
  if (deploy !== Boolean(unit.anchored || unit.anchorTarget)) {
    toggleSiegeAnchor(command.sim as unknown as FactionMechanicsSimLike, command.team, unit.id);
  }
}

function destination(command: Command, from: Point): Point {
  const { sim, team, front } = command;
  const depots = sim.buildings.filter(
    (b) =>
      b.team === team &&
      b.hp > 0 &&
      !b.packing &&
      (b.type === 'yard' || b.type === 'refinery' || b.type === 'extractor')
  );
  return depots.sort((a, b) => distance(from, a) - distance(from, b))[0] ?? center(sim, front.origin);
}

/** Real winch range, cooldown, travel, and refinery hand-in. No direct payouts. */
export function recoverWreck(command: Command, rig: SimUnitState): boolean {
  const { sim, team, state, visible } = command;
  if (rig.towingTargetId != null) {
    move(command, rig, destination(command, rig));
    return true;
  }
  const hooked = visible.find(
    (t) => t.kind === 'unit' && t.category === 'vehicle' && !t.flying && distance(t, rig) < 7.5
  );
  if (hooked && sim.strategy?.towTarget(rig, { kind: 'unit', id: hooked.id })) {
    move(command, rig, destination(command, rig));
    return true;
  }
  const fog = sim.teamFogs[team];
  let range = 29;
  let wreck: (Point & { id: number }) | undefined;
  let occupied = false;
  for (const item of sim.wreckage) {
    const d = distance(item, rig);
    if (d >= range || !fog?.isWorldVisible?.(item.x, item.z)) continue;
    const tow = sim.units.find((u) => u.hp > 0 && u.towingTargetKind === 'wreck' && u.towingTargetId === item.id);
    if (tow && (tow.team === team || visible.includes(tow))) continue;
    range = d;
    wreck = item;
    occupied = !!tow;
  }
  if (!wreck) return false;
  // An unseen rig cannot influence route selection. Its physical hook can
  // still prevent two owners claiming the same wreck on arrival.
  if (!occupied && sim.strategy?.towTarget(rig, { kind: 'wreck', id: wreck.id })) {
    state.salvaged = true;
    move(command, rig, destination(command, rig));
  } else move(command, rig, wreck);
  return true;
}

function ally(command: Command, role: string, from: Point): SimUnitState | undefined {
  const { sim, team, state, now } = command;
  const units = state.columns.flatMap((g) => (g.role === role && g.ready <= now ? members(sim, team, g) : []));
  return units.sort((a, b) => distance(from, a) - distance(from, b))[0];
}

/** Infantry screen a moving gun line. Cover a winch in motion, or escort the
 * slow armor with the fast wing if the sky is clear. */
export function escort(command: Command, column: Column, unit: SimUnitState): Point | undefined {
  const { front, sim } = command;
  if (front.faction === 'ironbloom' && column.role === 'battery') {
    const line = ally(command, 'line', unit);
    if (line) return stepTowards(line, center(sim, front.origin), 10);
  }
  if (front.faction === 'rustborn' && column.role === 'line') {
    const tow = ally(command, 'tow', unit);
    if (tow && tow.towingTargetId != null && distance(tow, unit) < 44) return tow;
  }
  if (front.faction === 'aurelia' && unit.type === 'interceptor') {
    const gunship = members(sim, command.team, column).find((u) => u.type === 'gunship');
    const escort = gunship ?? ally(command, 'line', unit);
    if (escort) return escort;
  }
}
