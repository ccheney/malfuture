import { resolveUnitDef } from '../../../config.js';
import type { CampaignCommandId } from '../../../campaign/types.js';
import type { SimUnitState } from '../../../simulation.js';
import type { Field } from '../types.js';
import { march } from './deployment.js';
import type { Role, Soldier } from './forces.js';
import { center, distance, members, type Command } from './state.js';

// These are purchases made in order when affordable. They still require
// working trainers and prerequisites. Cutting alloy favors lighter units.
const purchases: Record<CampaignCommandId, readonly Soldier[]> = {
  ironbloom: ['tank', 'droid', 'rocket', 'scout', 'droid', 'siege', 'engineer'],
  glassbone: ['scout', 'droid', 'scout', 'rocket', 'empwalker', 'engineer', 'droid'],
  chitin: ['droid', 'droid', 'tank', 'rocket', 'droid', 'swarmer', 'flamer'],
  aurelia: ['skimmer', 'droid', 'rocket', 'interceptor', 'tank', 'engineer', 'gunship'],
  rustborn: ['scout', 'towrig', 'droid', 'tank', 'flamer', 'rocket', 'empwalker'],
};

export function stopWork(sim: Field, team: number): void {
  for (const category of ['droid', 'vehicle'] as const) {
    const queue = sim.teams[team].queues[category];
    for (let idx = queue.length - 1; idx >= 0; idx--) sim.cancelProduction(team, category, idx);
  }
}

function rank(type: string, command: Command): Role {
  if (type === 'engineer') return 'claim';
  if (type === 'towrig') return 'tow';
  if (type === 'siege' || type === 'railgun') return 'battery';
  if (type === 'interceptor' || type === 'gunship') return 'wing';
  if (type === 'scout' || type === 'skimmer') return command.state.ambush ? 'flank' : 'probe';
  return 'line';
}

/** Claim only the units from our own paid order. Never redirect a mission
 * actor, a rescued prisoner or another faction's captured vehicle. */
function collect(command: Command): void {
  const { sim, team, state, front, sites, now } = command;
  const request = state.recruiting;
  if (!request) return;
  const ts = sim.teams[team];
  if (ts.queues.vehicle.length || ts.queues.droid.length) return;
  const trainer = sim.buildingById.get(request.trainer);
  delete state.recruiting;
  if (!trainer) return;
  const batch = sim.units.filter(
    (u) =>
      u.team === team &&
      u.hp > 0 &&
      u.id >= request.before &&
      u.type === request.type &&
      distance(u, trainer) <= 24 &&
      !sites.some((site) => site.kind === 'unit' && site.id === u.id)
  );
  if (!batch.length) return;
  const role = rank(request.type, command);
  const assembling = state.columns.find(
    (g) => g.role === role && g.ready > now && g.home === front.origin && g.ids.length < 4
  );
  const ids = batch.map((u) => u.id);
  if (assembling) {
    assembling.ids.push(...ids);
  } else {
    const ready = now + (role === 'line' ? 27 : role === 'battery' ? 10 : 3);
    state.columns.push({ ids, role, home: front.origin, ready, route: march(front, role, front.origin), leg: 0 });
  }
  sim.setUnitStance(ids, 'guard');
}

function choose(command: Command, army: SimUnitState[]): string[] {
  const { sim, team, state, op, front, visible } = command;
  // The north garage only supplies vehicles. Stolen rigs are unique actors.
  if (op.code === 'I2') return ['scout', 'tank'];
  const line = purchases[front.faction];
  const next = state.purchase % line.length;
  const list: string[] = [...line.slice(next), ...line.slice(0, next)];
  if (visible.some((c) => c.kind === 'unit' && c.flying) && !army.some((u) => u.type === 'rocket'))
    list.unshift('rocket');
  if (sim.campaignRuntime!.difficulty === 'hard') {
    if (army.some((u) => u.type === 'siege') && !army.some((u) => u.type === 'scout')) list.unshift('scout');
    if (visible.some((c) => c.kind === 'building' && c.type === 'factory') && !army.some((u) => u.type === 'engineer'))
      list.unshift('engineer');
  }
  // Restore one lost hauler, but only if a depot survives, and only at the
  // normal vehicle cost. The refinery still has to process each load.
  if (
    !sim.units.some((u) => u.team === team && u.hp > 0 && u.type === 'harvester') &&
    sim.buildings.some((b) => b.team === team && b.hp > 0 && b.type === 'refinery')
  )
    list.unshift('harvester');
  return list.filter((type) => type !== 'towrig' || !army.some((u) => u.type === 'towrig'));
}

function purchase(command: Command): void {
  const { sim, state, team, now, op, front } = command;
  const ts = sim.teams[team];
  const difficulty = sim.campaignRuntime!.difficulty;
  // Coil opens with a pair of outriders. The same garage then has
  // to plate stolen hulls. Leave room to defend the first turbine
  // and replace losses before the next paid vehicle reaches the span.
  const gap =
    op.code === 'I2' && state.purchase >= 2
      ? difficulty === 'gentle'
        ? 40
        : difficulty === 'hard'
          ? 24
          : 32
      : difficulty === 'gentle'
        ? 21
        : difficulty === 'hard'
          ? 9
          : 13;
  if (now < 30 || now - state.lastQueue < gap || state.recruiting || ts.queues.droid.length || ts.queues.vehicle.length)
    return;
  const army = state.columns.flatMap((g) => members(sim, team, g));
  if (army.length >= 10 + op.index * 2) return;
  for (const type of new Set(choose(command, army))) {
    const def = resolveUnitDef(type, front.faction);
    if (!def || !sim.canQueueProduction(team, def.category, type)) continue;
    const factory = def.trainedAt ?? (def.category === 'droid' ? 'droidbay' : 'factory');
    const trainer = sim.getOnlineTrainers(team, factory)[0];
    if (!trainer || !sim.queueProduction(team, def.category, type)) continue;
    if (type !== 'harvester') state.recruiting = { type, trainer: trainer.id, before: sim.nextEntityId };
    state.purchase++;
    state.lastQueue = now;
    break;
  }
}

// A denied recovery yard can physically move towards its one surviving work.
// The construction vehicle is exposed. A destroyed vehicle cannot redeploy.
function fold(command: Command): boolean {
  const { sim, team, state, front, now, sites } = command;
  const yard = sim.buildingById.get(state.yard);
  if (state.relocate) {
    if (yard?.packing && yard.team === team && yard.hp > 0) return true;
    const mcv = sim.units.find((u) => u.team === team && u.hp > 0 && u.type === 'mcv' && u.id >= state.convoy!);
    if (!mcv) return false;
    if (distance(mcv, state.relocate) > 7) {
      if (mcv.state === 'IDLE' || !mcv.moveGoal) sim.issueMove(mcv.id, state.relocate.x, state.relocate.z);
    } else {
      const deployed = sim.deployMcv(team, mcv.id);
      if (deployed) {
        state.yard = deployed.id;
        delete state.relocate;
      }
    }
    return true;
  }
  if (
    front.faction !== 'rustborn' ||
    state.salvaged ||
    state.convoy ||
    now < 115 ||
    !yard ||
    yard.hp <= 0 ||
    yard.team !== team ||
    sites.some((s) => s.kind === 'building' && s.id === yard.id)
  )
    return false;
  const recovering = state.columns.some((g) => g.role === 'tow' && members(sim, team, g).length);
  if (recovering || sim.teams[team].alloy > 175) return false;
  const fallback = sites.find((s) => {
    if (s.team !== team || s.cell === front.origin || s.kind !== 'building' || s.role !== 'target') return false;
    // A site's original garrison is fixed in the orders. A captured site no
    // longer belongs to us and cannot report its condition as a fallback.
    const site = sim.buildingById.get(s.id);
    return site?.team === team && site.hp > 0;
  });
  if (!fallback || !sim.startPackYard(team, yard.id)) return false;
  state.relocate = center(sim, fallback.cell);
  state.convoy = sim.nextEntityId;
  return true;
}

export function maintainBase(command: Command): void {
  const { sim, team, state, front } = command;
  if (!front.production || state.stopped) return;
  collect(command);
  const works = sim.buildingById.get(state.works);
  const yard = sim.buildingById.get(state.yard);
  const operating = works?.team === team && works.hp > 0 && sim.campaignRuntime!.getFlag('dw:halt:' + team) !== true;
  if (operating && fold(command)) return;
  if (!operating || !yard || yard.hp <= 0 || yard.team !== team) {
    state.stopped = true;
    delete state.recruiting;
    stopWork(sim, team);
    return;
  }
  purchase(command);
}
