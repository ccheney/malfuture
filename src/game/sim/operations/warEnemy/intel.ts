import { buildingFootprintVisible } from '../../../fogMemory.js';
import type { SimBuildingState, SimUnitState } from '../../../simulation.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../../../visibilityHelpers.js';
import { canDirectAttack } from '../../targetRules.js';
import { sectorOf } from '../war/sites.js';
import { warHeat } from './heat.js';
import { center, distance, type Column, type Command, type Contact, type Point, type Report } from './state.js';

/**
 * Remote units are considered only through this command's own sight. A report
 * stores last seen coordinates. Losing sight can sustain a raid on a district
 * but cannot guide a shot, track a moving base or reveal a concealed unit.
 */
export function scout(command: Command): void {
  const { sim, team, state, now, visible } = command;
  // Only reports survive a sight change. Never retain a pointer to a unit
  // that left sight, was concealed, or boarded a transport between sweeps.
  visible.length = 0;
  const fog = sim.teamFogs[team];
  if (!fog) return;
  for (const u of sim.units) {
    if (u.hp <= 0 || u.dead || u.garrisonedIn || !sim.isEnemyTeam(team, u.team)) continue;
    if (fog.isWorldVisible?.(u.x, u.z) && !isEnemyUnitConcealedToViewer(u, sim, team)) visible.push(u);
  }
  const reports = new Map<number, Report>();
  for (const report of state.reports) {
    if (!fog.isWorldVisible?.(report.x, report.z)) reports.set(report.id, report);
  }
  for (const b of sim.buildings) {
    if (b.hp <= 0 || !sim.isEnemyTeam(team, b.team) || !buildingFootprintVisible(fog, b)) continue;
    if (isEnemySleeperHiddenToViewer(b, sim, team)) continue;
    visible.push(b);
    if (b.type === 'wall' || b.type === 'wallgate') continue;
    reports.set(b.id, { id: b.id, type: b.type, seen: now, x: b.x, z: b.z, heat: warHeat(b, sim) });
  }
  state.reports = [...reports.values()].sort((a, b) => b.seen - a.seen || a.id - b.id).slice(0, 24);
}

const economic = new Set(['harvester', 'salvager', 'extractor', 'refinery', 'power', 'mcv', 'trailer']);
const defenses = new Set(['artillery', 'railgun', 'siege', 'turret', 'rocket', 'sam', 'emptower', 'obelisk']);
const grid = new Set(['power', 'relay_pylon', 'aegis_dome', 'radar']);
const equipment = new Set(['factory', 'droidbay', 'yard', 'tech', 'helipad', 'repairbay']);

function priority(command: Command, column: Column, contact: Contact): number {
  const { op, sim, front, sites } = command;
  const site = sites.find((s) => s.id === contact.id && s.kind === contact.kind);
  // Critical defenses, exposed support, and enemy objectives are distinct.
  // The two hostile teams may inadvertently solve a secondary objective.
  let value = 0;
  if (site?.role === 'protect') value = 40;
  if (site?.role === 'target') value = 24;
  if (site?.role === 'support') value = 14;
  if (site?.role === 'hazard' || site?.role === 'prize') value = -42;
  const type = contact.type;
  if (column.role === 'battery' && contact.kind === 'building') value += 24;
  if (column.role === 'flank' && economic.has(type)) value += 26;
  if (column.role === 'wing' && contact.kind === 'unit' && contact.flying) value += 42;
  // Sidearms do not make a support Legend a priority gun emplacement.
  if (contact.weapon) value += sim.legends.owner(contact.id) ? 4 : 10;
  if (contact.kind === 'unit' && contact.isEngineer) value += 16;
  switch (front.faction) {
    case 'ironbloom':
      if (defenses.has(type)) value += 25;
      if (op.code === 'G4' && site?.cell === 'C4') value += 36;
      if (op.code === 'C9' && sectorOf(sim, contact.x, contact.z) === 'D2' && grid.has(type)) value += 45;
      break;
    case 'aurelia':
      if (grid.has(type) || type === 'siege') value += 24;
      if (op.code === 'C9' && sim.teams[contact.team].faction === 'rustborn') value += 20;
      break;
    case 'glassbone':
      if (economic.has(type)) value += 35;
      if (op.code === 'R5' && (type === 'factory' || type.includes('trailer'))) value += 46;
      if (op.code === 'C9' && (type === 'siege' || type === 'scout')) value += 35;
      break;
    case 'rustborn':
      if (contact.kind === 'unit' && contact.category === 'vehicle') value += 18;
      if (type === 'towrig' || type === 'salvager') value += 24;
      break;
    case 'chitin': {
      const tile = sim.map.worldToTile(contact.x, contact.z);
      const i = tile.tz * sim.map.size + tile.tx;
      if (sim.crystalSim.roots[i] > 0.1 || sim.crystalSim.amount[i] > 0) value += 24;
      if (contact.kind === 'building') value += warHeat(contact, sim) * 9;
      if (op.code === 'R5' && column.heat?.id === contact.id) value += 50;
      break;
    }
  }
  return value;
}

export function intercept(command: Command, column: Column, unit: SimUnitState): Contact | undefined {
  const { sim, visible } = command;
  const guarding = column.role === 'guard' && !column.diverted;
  const radius = guarding ? 22 : column.role === 'battery' ? 31 : unit.flying ? 42 : 27;
  let best: Contact | undefined;
  let score = -Infinity;
  for (const contact of visible) {
    const range = distance(unit, contact);
    if (range > radius || !canDirectAttack(sim, unit, contact)) continue;
    if (guarding && distance(center(sim, column.home), contact) > 25) continue;
    const stay = unit.attackTargetId === contact.id ? 7 : 0;
    const value = priority(command, column, contact) + stay - range * 1.45;
    if (value > score || (value === score && contact.id < best!.id)) {
      score = value;
      best = contact;
    }
  }
  return best;
}

export function seize(command: Command, unit: SimUnitState): SimBuildingState | undefined {
  const { sim, team, sites } = command;
  const hard = sim.campaignRuntime!.difficulty === 'hard';
  let best: SimBuildingState | undefined,
    score = -Infinity;
  for (const b of command.visible) {
    if (b.kind !== 'building' || b.packing || b.type === 'wall' || b.type === 'wallgate') continue;
    const range = distance(unit, b);
    const retake = sites.some((s) => s.kind === 'building' && s.id === b.id && s.team === team);
    if (range > (retake || hard ? 58 : 32)) continue;
    const value =
      (retake ? 65 : 0) +
      (equipment.has(b.type) || b.weapon ? 23 : 0) +
      (b.id === unit.engineerTargetId ? 10 : 0) -
      range;
    if (value > score) {
      best = b;
      score = value;
    }
  }
  if (best) return best;
  return sim.buildings.find(
    (b) =>
      b.team === team &&
      b.hp > 0 &&
      b.hp < b.maxHp * 0.68 &&
      distance(unit, b) < 18 &&
      (b.weapon || equipment.has(b.type))
  );
}

export function raid(command: Command, column: Column, from: Point): Point | undefined {
  const { state, front, sim } = command;
  const flank = column.role === 'flank' || column.role === 'probe';
  const hard = sim.campaignRuntime!.difficulty === 'hard';
  const reports = state.reports;
  if (front.faction === 'glassbone' || flank) {
    const soft = reports.find((r) => economic.has(r.type));
    if (soft && (!state.ambush || distance(soft, state.ambush) > 18)) return soft;
  }
  if (hard && column.role === 'claim') {
    const oldWorks = reports.find((r) => command.sites.some((site) => site.team === command.team && site.id === r.id));
    if (oldWorks) return oldWorks;
  }
  if (column.leg < column.route.length) return;
  const known = reports.filter((r) => distance(from, r) > 8);
  return known.find((r) => equipment.has(r.type)) ?? known[0];
}
