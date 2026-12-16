import type { Pilot, Pilots } from './pilot.js';
import type { SurveyGridCoord as Coord } from '../../src/game/campaign/types.js';
import { DROPSHIP_RANGE } from '../../src/game/sim/airliftRules.js';

function units({ sim }: Pilot, type?: string) {
  return sim.units.filter((u) => u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && (!type || u.type === type));
}
function order({ sim, map }: Pilot, coord: Coord, ids: number[]) {
  const p = map.campaign.cells[coord].worldCenter;
  if (ids.length) sim.issueMove(ids, p.x, p.z);
}

function intercept(p: Pilot) {
  const guards = units(p, 'droid');
  const runner = units(p, 'scout')[0];
  if (!guards.length || !runner) return;
  // Leave one crew blocking the freight elevator. Two couriers can run the
  // same train, or the bike can come back for the second rack.
  order(p, 'C1', [guards[0].id]);
  const couriers = [runner.id, ...guards.slice(1).map((u) => u.id)];
  const e = p.sim.campaignRuntime!;
  for (const key of ['gb03:first', 'gb03:second']) {
    if (e.getFlag(key + ':home')) continue;
    if (!e.getFlag(key)) {
      p.move('D1', couriers, false);
      p.wait(() => !!e.getFlag(key), 800);
    }
    const id = Number(e.getFlag(key));
    if (id) p.move('B1', [id], false);
  }
}

function archive(p: Pilot) {
  if (!units(p, 'engineer').length) {
    if (!p.sim.queueProduction(0, 'droid', 'engineer')) return;
    if (!p.wait(() => units(p, 'engineer').length > 0)) return;
  }
  const tech = units(p, 'engineer')[0];
  const west = units(p, 'scout')[0] ?? units(p, 'droid')[0];
  if (!west) return;
  order(p, 'B4', [west.id]);
  p.move('D3', [tech.id], false);
  const e = p.sim.campaignRuntime!;
  if (p.wait(() => !!e.getFlag('gb04:print'))) p.move('B4', [tech.id], false);
}

function witnesses(p: Pilot) {
  const node = units(p, 'engineer')[0];
  if (!node) return;
  const cars = [...units(p, 'tank'), ...units(p, 'scout')];
  const pickups = [
    ['B2', 'A2'],
    ['D2', 'C1'],
    ['E3', 'E4'],
  ] as const;
  for (const [i, [, addr]] of pickups.entries()) if (cars[i]) order(p, addr, [cars[i].id]);
  const e = p.sim.campaignRuntime!;
  for (const [branch] of pickups) {
    p.move(branch, [node.id], false);
    const key = 'gb05:witness:' + branch;
    if (p.wait(() => !!e.getFlag(key), 900)) order(p, 'A5', [Number(e.getFlag(key))]);
  }
  p.wait(() => e.getState().objectives[p.def.id]?.status !== 'active');
}

function survey(p: Pilot) {
  const dart = units(p, 'skimmer')[0];
  const spotters = [...units(p, 'droid'), ...units(p, 'scout')].map((u) => u.id);
  if (!dart || !spotters.length) return;
  for (const [at, eye] of [
    ['B5', 'B4'],
    ['C3', 'C4'],
    ['E2', 'D2'],
  ] as const) {
    order(p, at, spotters);
    p.move(eye, [dart.id], false);
    p.wait(() => !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:' + at), 900);
  }
}

function signals(p: Pilot) {
  const tech = units(p, 'engineer');
  if (tech.length < 2) return;
  order(
    p,
    'B4',
    units(p, 'droid').map((u) => u.id)
  );
  order(p, 'B1', [tech[0].id]);
  p.move('E2', [tech[1].id], false);
  p.wait(() => p.sim.campaignRuntime!.getState().objectives[p.def.id]?.status !== 'active', 500);
}

function stairs(p: Pilot) {
  const tech = units(p, 'engineer');
  const guest = p.sim.legends.get(0);
  if (!tech.length || !guest?.id) return;
  order(p, 'D2', [tech[1]?.id ?? guest.id]);
  const manta = units(p, 'dropship')[0];
  const landing = p.map.campaign.cells.B2.worldCenter;
  if (
    manta &&
    Math.hypot(manta.x - landing.x, manta.z - landing.z) < DROPSHIP_RANGE &&
    p.sim.loadDropship(0, [tech[0].id], manta.id) &&
    p.wait(() => !!manta.passengerCount, 160)
  ) {
    p.sim.unloadDropship(0, manta.id, landing.x, landing.z);
    p.wait(() => !manta.passengerCount, 250);
  } else p.move('B2', [tech[0].id], false);
  if (!p.wait(() => !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:B2'))) return;
  order(p, 'D4', [guest.id]);
  p.move('B4', [tech[0].id], false);
  p.wait(() => !!p.sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:B4'));
}

function door(p: Pilot) {
  const guest = p.sim.legends.get(0);
  const tech = units(p, 'engineer')[0];
  if (!tech || !guest) return;
  if (!guest.id) {
    p.sim.issueMove(tech.id, guest.x, guest.z);
    if (!p.wait(() => !!guest.id)) return;
  }
  order(p, 'C3', [guest.id]);
  p.move('C3', [tech.id], false);
}
export const glassbonePilots: Pilots = {
  'glassbone-03:recover-two-rib-loads': intercept,
  'glassbone-04:dock-node-records': archive,
  'glassbone-05:isolate-branches': witnesses,
  'glassbone-06:trace-submerged-eyes': survey,
  'glassbone-07:capture-signal-boxes': signals,
  'glassbone-08:restore-stair-lights': stairs,
  'glassbone-08:open-freight-office': door,
};
