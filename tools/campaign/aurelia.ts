import { UNITS } from '../../src/game/config.js';
import type { Pilot, Pilots } from './pilot.js';

function squad({ sim }: Pilot, type: string) {
  return sim.units
    .filter(
      (u) =>
        u.team === 0 &&
        u.hp > 0 &&
        !u.dead &&
        !u.garrisonedIn &&
        !u.isDecoy &&
        u.type === type &&
        !sim.legends.special(u.id)
    )
    .map((u) => u.id);
}

function recruit(p: Pilot, type: string) {
  const category = UNITS[type].category;
  if (squad(p, type).length) return true;
  if (!p.wait(() => p.sim.canQueueProduction(0, category, type))) return false;
  return p.sim.queueProduction(0, category, type) && p.wait(() => squad(p, type).length > 0);
}

function complete(p: Pilot) {
  return p.sim.campaignRuntime!.getState().objectives[p.def.id].status === 'completed';
}

function reserve(p: Pilot) {
  const cars = squad(p, 'scout');
  const crew = squad(p, 'droid');
  p.move('A2', cars, false);
  p.move('A1', cars, false);
  p.move('B2', cars, false);
  p.move('C1', crew, false);
  if (!p.wait(() => complete(p), 1200) && crew.length >= 3) p.move('C3', crew.slice(1), false);
}

function intercept(p: Pilot) {
  const { sim, map } = p;
  // Send the Auditor and the faster skimmer to the second toll in parallel.
  if (!recruit(p, 'engineer') || !recruit(p, 'skimmer')) return;
  const { x, z } = map.campaign.cells.C3.worldCenter;
  sim.issueMove(squad(p, 'engineer'), x, z);
  p.move('C3', squad(p, 'skimmer'), false);
  p.wait(() => complete(p), 1800);
}

function survey(p: Pilot) {
  const { sim } = p;
  const pad = sim.buildings.find((b) => b.team === 0 && b.hp > 0 && b.type === 'launchpad');
  if (!pad) return;
  if (pad.rocketStage === 'empty') sim.launchpadAction(0, pad.id, 'build_rocket');
  if (pad.rocketStage === 'building_rocket') p.wait(() => pad.rocketStage === 'rocket_ready');
  if (pad.rocketStage === 'rocket_ready' && !pad.flightCount) sim.launchpadAction(0, pad.id, 'build_sat');
  if (pad.rocketStage === 'building_sat') p.wait(() => pad.rocketStage === 'ready_to_launch');
  if (pad.rocketStage === 'ready_to_launch') sim.launchpadAction(0, pad.id, 'launch');
  if (!recruit(p, 'droid')) return;
  p.move('C3', squad(p, 'droid'), false);
  p.wait(() => complete(p), 2200);
}

function ferry(p: Pilot) {
  const { sim, map, wait, move } = p;
  const ids = squad(p, 'engineer');
  const ship = sim.unitById.get(squad(p, 'dropship')[0]);
  if (!ids.length) return;
  const side = Object.values(sim.campaignRuntime!.getState().sideJobs).some((j) => j.status === 'completed');
  if (!side && ship && sim.loadDropship(0, ids, ship.id)) {
    wait(() => (ship.passengerCount ?? 0) === ids.length, 160);
    const throat = map.campaign.cells.B4.worldCenter;
    const bearing = Math.atan2(throat.x - ship.x, throat.z - 5 - ship.z);
    // Land inside the first leg's flight circle. A blocked bay leaves the
    // crew aboard, so try the next landing site with the original range.
    const origin = ship.liftOrigin;
    if (origin)
      for (const angle of [0, 0.3, -0.3, 0.6, -0.6]) {
        const x = origin.x + 32 * Math.sin(bearing + angle),
          z = origin.z + 32 * Math.cos(bearing + angle);
        if (sim.unloadDropship(0, ship.id, x, z)) wait(() => !ship.dropTarget, 350);
        if (!ship.passengerCount) break;
      }
  }
  if (!side && ids.some((id) => !sim.campaignRuntime!.getFlag('flight:' + id))) move('D4', squad(p, 'scout'), false);
  move('C1', [ids[0]], false);
  move('E3', [ids[1] ?? ids[0]], false);
}

function lights(p: Pilot) {
  const { sim, move, wait } = p;
  if (!recruit(p, 'engineer')) return;
  const june = sim.legends.get(0);
  const [west, east] = squad(p, 'skimmer');
  if (june?.id && west && east) {
    move('B3', [west], false);
    move('B3', [june.id], false);
    wait(() => sim.legends.canAct(0, { action: 2 }), 100);
    sim.legends.act(0, { action: 2 });
    wait(() => !june.photo, 150);
  }
  const auditor = squad(p, 'engineer');
  if (!sim.campaignRuntime!.getFlag('obj:' + p.def.id + ':coord:B3')) move('B3', [west, ...auditor], false);
  move('A4', [east], false);
  move('A4', auditor, false);
}

export const aureliaPilots: Pilots = {
  'aurelia-03:fill-six-cells': reserve,
  'aurelia-04:impound-deed-office': intercept,
  'aurelia-06:survey-three-squares': survey,
  'aurelia-08:ferry-auditors': ferry,
  'aurelia-09:restore-shore-projectors': lights,
};
