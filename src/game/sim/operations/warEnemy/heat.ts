import type { SurveyGridCoord as Cell } from '../../../campaign/types.js';
import { resolveUnitDef } from '../../../config.js';
import { CRYSTAL_VIRIDIAN } from '../../../crystalSim.js';
import type { SimBuildingState, SimUnitState } from '../../../simulation.js';
import { isEnemySleeperHiddenToViewer, isEnemyUnitConcealedToViewer } from '../../../visibilityHelpers.js';
import type { Field } from '../types.js';
import { sectorOf } from '../war/sites.js';
import { center, distance, type Column, type Command, type Point, type Report } from './state.js';

/** Read by inspection and the brood. The host keeps its queues on the team,
 * whereas a replica can have the trainer's published queue length instead. */
export function warHeat(b: SimBuildingState, sim?: Pick<Field, 'teams'>): number {
  if (b.hp <= 0 || b.packing || b.poweredOff || b.buildProgress < 1 || b.empTimer > 0) return 0;
  const ts = sim?.teams[b.team];
  if (b.type === 'factory') {
    const running = ts?.queues.vehicle.some(
      (job) => (resolveUnitDef(job.type, ts.faction)?.trainedAt ?? 'factory') === 'factory'
    );
    if (running || (b.queueLength ?? 0) > 0 || (b.trainProgress ?? 0) > 0) return 3;
  }
  if (b.type === 'power' && (!ts || ts.powerConsumed > 0)) return 2;
  return 1;
}

interface Vein {
  a: Cell;
  b: Cell;
  taps: number[];
}
const branches: readonly Cell[][] = [
  ['A5', 'A4', 'A3', 'B3', 'C2', 'D2', 'E3', 'E5'],
  ['B3', 'C3', 'D4', 'E5'],
];
const heater = -1;

function tap(sim: Field, x: number, z: number): number | undefined {
  const c = sim.crystalSim;
  const path = sim.pathfinder;
  for (let radius = 0; radius <= 8; radius++) {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== radius) continue;
        const tx = x + dx,
          tz = z + dz;
        // Match the crystal simulation's obstruction grid so its first update doesn't sever the seam.
        if (!c.canTileGrowCrystal(tx, tz, path.buildingGrid, sim.crystalObstructGrid ?? path.propGrid, true)) continue;
        const k = tz * sim.map.size + tx;
        if (c.amount[k] === 0) {
          c.amount[k] = 9;
          c.variant[k] = CRYSTAL_VIRIDIAN;
          c.growthScale[k] = 0.45;
        }
        c.roots[k] = 1;
        c.rootVariant[k] = c.variant[k];
        return k;
      }
    }
  }
}

/** Exposed growth along a buried seam, with indispensable live roots at
 * intervals. A harvested crown can regrow. Burning the root severs that arm. */
export function seedVeins(sim: Field): void {
  const rt = sim.campaignRuntime!;
  if (rt.getFlag('dw:veins')) return;
  const network: Vein[] = [];
  for (const branch of branches) {
    for (let i = 1; i < branch.length; i++) {
      const a = branch[i - 1],
        b = branch[i];
      const p = sim.map.campaign.cells[a].center,
        q = sim.map.campaign.cells[b].center;
      const steps = Math.max(3, Math.ceil(Math.hypot(p.tx - q.tx, p.tz - q.tz) / 4));
      const taps = new Set<number>();
      for (let j = 1; j < steps; j++) {
        const k = tap(
          sim,
          Math.round(p.tx + ((q.tx - p.tx) * j) / steps),
          Math.round(p.tz + ((q.tz - p.tz) * j) / steps)
        );
        if (k !== undefined) taps.add(k);
      }
      network.push({ a, b, taps: [...taps] });
    }
  }
  rt.setFlag('dw:veins', JSON.stringify(network));
  sim.crystalSim.rebuildRenderData();
}

interface Route {
  length: number;
  path: Cell[];
}

function routes(sim: Field, veins: Vein[], origin: Cell): Map<Cell, Route> {
  const paths = new Map<Cell, Route>([[origin, { length: 0, path: [] }]]);
  const pending: Cell[] = [origin];
  while (pending.length) {
    const cell = pending.shift()!;
    const current = paths.get(cell)!;
    for (const edge of veins) {
      if (edge.a !== cell && edge.b !== cell) continue;
      const to = edge.a === cell ? edge.b : edge.a;
      const length = current.length + distance(center(sim, cell), center(sim, to));
      if (length >= (paths.get(to)?.length ?? Infinity)) continue;
      paths.set(to, { length, path: [...current.path, to] });
      pending.push(to);
    }
  }
  return paths;
}

function candidates(command: Command): Report[] {
  const known = command.state.reports.filter((s) => s.heat > 0);
  if (command.sim.campaignRuntime!.getFlag('dw:heater') === true) {
    known.push({ id: heater, type: 'heater', heat: 4, ...center(command.sim, 'E3'), seen: command.now });
  }
  return known;
}

function closestFork(sim: Field, pack: Point): Cell {
  let best: Cell = 'A5';
  for (const branch of branches)
    for (const cell of branch) {
      if (distance(pack, center(sim, cell)) < distance(pack, center(sim, best))) best = cell;
    }
  return best;
}

function reachable(sim: Field, team: number, from: Point, to: Point): boolean {
  if (distance(from, to) < 8) return true;
  const options = { teamId: team, teamAlliance: sim._getAlliance(team), allowPartial: false };
  return sim.pathfinder.findPathWorld(from.x, from.z, to.x, to.z, options).length > 0;
}

/** The decision at a fork is deterministic even for equal kilowatts. We only
 * ever consider reported buildings and the explicit public heater signal. */
function choose(command: Command, pack: Point, veins: Vein[], known: Report[]) {
  const { sim, team } = command;
  const start = closestFork(sim, pack);
  const paths = routes(sim, veins, start);
  const options = known
    .flatMap((report) => {
      const end = sectorOf(sim, report.x, report.z);
      const route = paths.get(end);
      if (!route) return [];
      const length = route.length + distance(route.path.length ? center(sim, end) : pack, report);
      return [{ end, report, length, route }];
    })
    .sort((a, b) => b.report.heat - a.report.heat || a.length - b.length || a.report.id - b.report.id);
  return options.find((o) => reachable(sim, team, pack, o.report));
}

function reportToPlayer(command: Command, units: SimUnitState[], target: Report, cell: Cell): void {
  const { sim } = command;
  const fog = sim.teamFogs[0];
  if (
    !units.some((u) => !u.garrisonedIn && fog?.isWorldVisible?.(u.x, u.z) && !isEnemyUnitConcealedToViewer(u, sim, 0))
  )
    return;
  // A scouting report is the pack's memory, not the player's. Only the
  // player's own beacon can be announced without sight of its source.
  if (target.id !== heater) {
    if (!fog?.isWorldVisible?.(target.x, target.z)) return;
    const source = sim.buildingById.get(target.id);
    if (!source || source.hp <= 0 || isEnemySleeperHiddenToViewer(source, sim, 0)) return;
  }
  sim.campaignRuntime!.setFlag('dw:heat:target', cell);
}

export function huntHeat(command: Command, column: Column, units: SimUnitState[]): Point | undefined {
  const { sim } = command;
  const encoded = sim.campaignRuntime!.getFlag('dw:veins');
  if (typeof encoded !== 'string') return;
  const graph = (JSON.parse(encoded) as Vein[]).filter(
    (v) => v.taps.length > 0 && v.taps.every((i) => sim.crystalSim.roots[i] > 0.05)
  );
  const lead = units[0];
  const known = candidates(command);
  let target = known.find((r) => r.id === column.heat?.id);
  if (target && column.heat) {
    const fork = center(sim, column.heat.cell);
    const current = closestFork(sim, lead);
    const cut = !routes(sim, graph, current).has(column.heat.cell);
    if (cut || (column.heat.cell !== sectorOf(sim, target.x, target.z) && distance(lead, fork) < 8)) target = undefined;
  }
  if (!target) {
    const choice = choose(command, lead, graph, known);
    if (!choice) {
      delete column.heat;
      return;
    }
    column.heat = { id: choice.report.id, cell: choice.route.path[0] ?? choice.end };
    target = choice.report;
  }
  const cell = column.heat!.cell;
  reportToPlayer(command, units, target, sectorOf(sim, target.x, target.z));
  return sectorOf(sim, target.x, target.z) === cell ? target : center(sim, cell);
}
