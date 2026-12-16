import { MAP_SIZE } from '../../src/engine/math.js';
import type { SurveyGridCoord as Coord } from '../../src/game/campaign/types.js';
import type { Pilot, Pilots } from './pilot.js';

function squad({ sim }: Pilot) {
  return sim.units.filter(
    (u) =>
      u.team === 0 &&
      !u.dead &&
      u.hp > 0 &&
      !u.isDecoy &&
      !u.isBroodling &&
      !u.garrisonedIn &&
      !u.flying &&
      !['harvester', 'salvager'].includes(u.type) &&
      !sim.legends.special(u.id)
  );
}
function send(p: Pilot, c: Coord, ids: number[]) {
  const { x, z } = p.map.campaign.cells[c].worldCenter;
  p.sim.issueMove(ids, x, z);
}
function capture(p: Pilot) {
  const { sim, move, wait } = p;
  const mite = () => squad(p).find((u) => u.type === 'engineer');
  if (!mite()) {
    sim.queueProduction(0, 'droid', 'engineer');
    if (!wait(() => !!mite(), 600)) return;
  }
  const e = sim.campaignRuntime!;
  const captured = (c: Coord) => e.getFlag('obj:' + p.def.id + ':coord:' + c) === true;
  const escorts = squad(p).filter((u) => u.type !== 'engineer');
  if (escorts.length < 2) {
    sim.queueProduction(0, 'droid', 'droid');
    return;
  }
  const [vent, ...west] = escorts;
  send(p, 'B2', [vent.id]);
  send(
    p,
    'A2',
    west.map((u) => u.id)
  );
  for (const c of ['C4', 'A2', 'E2'] as const) {
    const u = mite();
    if (!u) return;
    if (captured(c)) continue;
    move(c, [u.id], false);
    wait(() => captured(c), 340);
  }
}

function escort(p: Pilot) {
  const e = p.sim.campaignRuntime!;
  const carrier = () => Number(e.getFlag('cargo:unit'));
  if (!carrier()) {
    const stalker = squad(p).find((u) => u.type === 'droid');
    if (!stalker) {
      p.sim.queueProduction(0, 'droid', 'droid');
      p.wait(() => squad(p).some((u) => u.type === 'droid'));
      return;
    }
    if (e.getFlag('cargo:dropped')) {
      p.sim.issueMove(stalker.id, Number(e.getFlag('cargo:x')), Number(e.getFlag('cargo:z')));
    } else p.move('C3', [stalker.id], false);
    if (!p.wait(() => !!carrier())) return;
  }
  const escort = squad(p).filter((u) => u.id !== carrier());
  p.move(
    'C2',
    escort.map((u) => u.id),
    false
  );
  p.move('C1', [carrier()], false);
}

function feed(p: Pilot) {
  const { sim, def } = p;
  const e = sim.campaignRuntime!;
  if (sim.units.filter((u) => u.team === 0 && u.type === 'harvester').length < 2)
    sim.queueProduction(0, 'vehicle', 'harvester');
  for (let i = 0; i < 4; i++) sim.queueProduction(0, 'droid', 'droid');
  const posts = ['C3', 'B2', 'D2', 'C4'] as const;
  const guards = new Map<number, Coord>();
  p.wait(() => {
    if (e.getFlag('obj:' + def.id + ':done')) return true;
    if (sim.tick % 45 === 0) {
      const team = squad(p);
      for (const u of team) {
        let c = guards.get(u.id);
        if (!c) {
          const count = (post: Coord) => team.filter((g) => guards.get(g.id) === post).length;
          c = posts.reduce((a, b) => (count(a) <= count(b) ? a : b));
          guards.set(u.id, c);
        }
        const { x, z } = p.map.campaign.cells[c].worldCenter;
        if (Math.hypot(u.x - x, u.z - z) > 9) send(p, c, [u.id]);
      }
    }
    return false;
  }, 4200);
}

function crossing(p: Pilot) {
  const { sim, move, wait } = p;
  const e = sim.campaignRuntime!;
  const carrier = Number(e.getFlag('cargo:unit'));
  const crew = squad(p).filter((u) => u.id !== carrier);
  if (!crew.length) return;
  send(
    p,
    'C2',
    crew.slice(0, 1).map((u) => u.id)
  );
  move(
    'B2',
    crew.slice(1).map((u) => u.id),
    false
  );
  const grazer = () => sim.units.find((u) => u.team === 0 && u.type === 'harvester' && u.hp > 0);
  if (!grazer()) {
    sim.queueProduction(0, 'vehicle', 'harvester');
    if (!wait(() => !!grazer())) return;
  }
  const tile = Number(e.getFlag('ch09:root:B2'));
  if (sim.crystalSim.amount[tile] > 0) {
    const worker = grazer()!;
    if (worker.cargo > 0) {
      sim.issueReturnCargo(worker.id);
      if (!wait(() => worker.cargo === 0)) return;
    }
    sim.issueHarvest(worker.id, tile % MAP_SIZE, Math.floor(tile / MAP_SIZE));
    if (!wait(() => sim.crystalSim.amount[tile] === 0)) return;
  }
  move('B2', [carrier], false);
}

export const chitinPilots: Pilots = {
  'chitin-04:capture-fans': capture,
  'chitin-04:reach-wet-harness': escort,
  'chitin-05:complete-three-molts': feed,
  'chitin-09:graze-dry-path': crossing,
};
