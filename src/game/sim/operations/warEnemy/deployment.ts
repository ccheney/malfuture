import type { WarOperation } from '../../../campaign/deadWeight/book.js';
import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import { placeCampBuilding, deployTroop } from '../war/formation.js';
import type { Field } from '../types.js';
import { startingGroups, type Detachment, type Role } from './forces.js';
import { seedVeins } from './heat.js';
import { warFronts, type WarFront } from './orders.js';
import { center, loadArmy, saveArmy, type ArmyState, type Column, type Point } from './state.js';
import { warSites } from '../war/sites.js';

function buildCamp(sim: Field, op: WarOperation, team: number, front: WarFront, state: ArmyState): void {
  const ts = sim.teams[team];
  // The mission may already have supplied a named workshop or a unique
  // exposed generator. It is part of the real economy and can be knocked out.
  const station = (type: string, x: number, z: number) =>
    sim.buildings.find((b) => b.team === team && b.type === type && b.hp > 0) ??
    placeCampBuilding(sim, team, type, front.origin, x, z);

  const yard = station('yard', -5, -5);
  const works = station('factory', 5, -4);
  if (!yard || !works) throw new Error(`No room for ${front.faction} in ${op.id} at ${front.origin}`);
  state.works = works.id;
  state.yard = yard.id;
  station('refinery', -5, 2);
  station('extractor', -4, 7);
  if (op.code !== 'I2') {
    station('droidbay', 5, 3);
    station('radar', 9, 0);
    if (op.index >= 5 || op.code === 'G4') station('tech', -9, -1);
    if (front.faction === 'aurelia' && op.index >= 4) station('helipad', 4, 9);
  }

  sim.recalculateEconomy();
  for (const dx of [0, 9, -9, 0]) {
    if (!ts.lowPower) break;
    if (!placeCampBuilding(sim, team, 'power', front.origin, dx, dx === 0 ? -8 : 6)) break;
  }
  const rally = center(sim, front.origin);
  for (const b of sim.buildings) {
    if (b.team === team && ['factory', 'droidbay', 'helipad'].includes(b.type))
      sim.setRallyPoint(b.id, rally.x, rally.z);
  }
  // A finite opening budget. Later jobs have to come out of cargo, wrecks
  // or captured income. No per-tick grants, refunded dead vehicles or repair.
  ts.credits = Math.min(ts.storageCap, 1000 + op.index * 340);
  ts.alloy = Math.min(ts.alloyStorageCap, 260 + op.index * 90);
}

function releaseAt(sim: Field, ready: number, team: number): number {
  if (ready === 0) return 0;
  switch (sim.campaignRuntime!.difficulty) {
    case 'gentle':
      return Math.ceil(ready * 1.35) + (team - 1) * 18;
    case 'hard':
      return Math.ceil(ready * 0.9);
    default:
      return ready;
  }
}

export function march(front: WarFront, role: Role, from: Cell): Cell[] {
  if (role === 'guard') return [from];
  const destination = front.advance[front.advance.length - 1];
  if (role === 'flank' || role === 'wing') return from === front.flank ? [destination] : [front.flank, destination];
  const index = front.advance.indexOf(from);
  return index === front.advance.length - 1 ? [destination] : front.advance.slice(index + 1);
}

function spawnGroup(sim: Field, team: number, group: Detachment, towards: Point): number[] {
  const ids: number[] = [];
  const { tx: cx, tz: cz } = sim.map.campaign.cells[group.cell].center;
  // Meeting engagements in shared districts start on different approaches.
  const offsets = [
    [0, 0],
    [2, 0],
    [-2, 0],
    [0, -3],
    [0, 3],
  ];
  const [dx, dz] = offsets[team];
  for (const type of group.troops) {
    const unit = deployTroop(sim, team, type, cx + dx, cz + dz, towards);
    if (unit) ids.push(unit.id);
  }
  if (ids.length !== group.troops.length) throw new Error(`Incomplete deployment in ${group.cell}`);
  sim.setUnitStance(ids, 'hold');
  return ids;
}

function deployArmy(sim: Field, op: WarOperation, team: number, front: WarFront): void {
  if (loadArmy(sim, team)) return;
  const state: ArmyState = {
    columns: [],
    works: 0,
    yard: 0,
    lastQueue: 0,
    purchase: 0,
    reports: [],
  };
  const ts = sim.teams[team];
  ts.credits = ts.alloy = 0;
  if (front.faction === 'chitin') ts.alloy = 120 + op.index * 24;
  if (front.production) buildCamp(sim, op, team, front, state);
  const sites = warSites(sim);
  for (const group of startingGroups(op, front)) {
    const route = march(front, group.role, group.cell);
    const ids = spawnGroup(sim, team, group, center(sim, route[0]));
    const column: Column = {
      ids,
      role: group.role,
      home: group.cell,
      ready: releaseAt(sim, group.ready, team),
      route,
      leg: 0,
    };
    if (group.role === 'guard') {
      const site =
        sites.find((s) => s.team === team && s.cell === group.cell && s.role === 'target') ??
        sites.find((s) => s.team === team && s.cell === group.cell && s.role === 'support');
      column.protectedId = site?.id ?? (group.cell === front.origin ? state.works || undefined : undefined);
    }
    state.columns.push(column);
  }
  saveArmy(sim, team, state);
}

export function deployWarEnemies(sim: Field, op: WarOperation): void {
  if (!sim.campaignRuntime || sim.isNetClient) return;
  warFronts(op).forEach((front, i) => deployArmy(sim, op, i + 1, front));
  if (op.code === 'R5') seedVeins(sim);
}

/** I1 has a single finite air manifest, released by the crawler script. */
export function callWarReserve(sim: Field, team: number, target: Cell): boolean {
  if (sim.isNetClient || sim.campaignRuntime?.scenarioId !== 'ironbloom-01' || team !== 1) return false;
  const state = loadArmy(sim, team);
  if (!state || state.reserveUsed) return false;
  const entry: Detachment = { role: 'wing', cell: 'E3', ready: 0, troops: ['skimmer', 'skimmer'] };
  const ids = spawnGroup(sim, team, entry, center(sim, target));
  state.columns.push({ ids, role: 'wing', home: entry.cell, ready: 0, route: [target], leg: 0 });
  state.reserveUsed = true;
  saveArmy(sim, team, state);
  return true;
}
