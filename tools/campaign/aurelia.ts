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

function recruit(p: Pilot, type: string, count = 1) {
  const category = UNITS[type].category;
  for (let n = squad(p, type).length; n < count; n++) {
    if (!p.wait(() => p.sim.canQueueProduction(0, category, type))) return false;
    if (!p.sim.queueProduction(0, category, type) || !p.wait(() => squad(p, type).length > n)) return false;
  }
  return true;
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
  if (!recruit(p, 'engineer') || !recruit(p, 'skimmer')) return;
  const clerk = squad(p, 'engineer');
  p.move('D2', clerk, false);
  p.move('C4', squad(p, 'scout'), false);
  p.move('E4', [...squad(p, 'skimmer'), ...squad(p, 'droid')], false);
  p.move('E4', clerk, false);
  p.wait(() => complete(p), 2800);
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
  for (const [index, at] of (['C1', 'E3'] as const).entries()) {
    const office = sim.buildingById.get(Number(sim.campaignRuntime!.getFlag('office:' + at)));
    const clerk = ids[index] ?? ids[0];
    if (!office || office.hp <= 0) {
      move(index ? 'D3' : 'B1', [clerk], false);
      continue;
    }
    move(at, [clerk], false);
    if (
      wait(() => !!sim.getTeamFog(0).isWorldVisible?.(office.x, office.z), 150) &&
      sim.issueEngineerAction(clerk, office.id)
    )
      wait(() => office.team === 0 || office.hp <= 0, 300);
  }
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

function boarding(p: Pilot) {
  const cars = squad(p, 'scout');
  p.move('B4', cars, false);
  p.move('C3', cars, false);
  p.move('D3', cars, false);
  p.move('C4', cars, false);
  if (!p.wait(() => !!p.sim.campaignRuntime!.getFlag('cargo:unit'), 400)) return;
  const soma = [Number(p.sim.campaignRuntime!.getFlag('cargo:unit'))];
  p.move('B4', soma, false);
  p.move('A5', soma, false);
}

function nursery(p: Pilot) {
  if (!recruit(p, 'droid', 6)) return;
  const guards = squad(p, 'droid');
  p.move('B2', guards.slice(0, 3), false);
  p.move('D2', [...guards.slice(3), ...squad(p, 'scout')], false);
  p.wait(() => complete(p), 2600);
}

function trainService(p: Pilot) {
  p.sim.strategy.chooseDoctrine?.(0, 'aurelia_orbital_aegis');
  p.move('E2', squad(p, 'engineer'), false);
  const cars = squad(p, 'scout');
  p.move('C2', cars, false);
  const escorts = squad(p, 'skimmer');
  p.move('B4', [escorts[0], ...cars], false);
  p.move('D4', escorts.slice(1), false);
  p.wait(() => complete(p), 4500);
}

function assembly(p: Pilot) {
  const clerk = [squad(p, 'engineer')[0]];
  p.move('C3', clerk, false);
  const runner = Number(p.sim.campaignRuntime!.getFlag('cargo:unit'));
  p.move('E3', runner ? [runner] : clerk, false);
  const guards = squad(p, 'rocket');
  const tanks = squad(p, 'tank');
  p.move('D2', [...guards, ...squad(p, 'scout')], false);
  p.move('B4', tanks.slice(0, 1), false);
  p.move('D4', tanks.slice(1), false);
  p.wait(() => complete(p), 2600);
}

function cradles(p: Pilot) {
  if (!recruit(p, 'engineer', 2) || !recruit(p, 'droid', 4)) return;
  const [clerk, brake] = squad(p, 'engineer');
  p.move('C2', [clerk], false);
  p.move('E5', [brake], false);
  const guards = squad(p, 'droid');
  p.move('C4', guards.slice(0, 2), false);
  p.move('E2', [...guards.slice(2), ...squad(p, 'scout')], false);
  p.wait(() => complete(p), 2000);
}

function receive(p: Pilot) {
  p.move('E4', squad(p, 'skimmer').slice(-1), false);
}

function cross(p: Pilot) {
  const e = p.sim.campaignRuntime!;
  const id = Number(e.getFlag('cargo:unit'));
  if (!id) return;
  p.move('B3', [id], false);
  if (p.wait(() => e.getFlag('shore:runner') === id && !!e.getState().counters['shore:pulse'], 850))
    p.move('A3', [id], false);
}

export const aureliaPilots: Pilots = {
  'aurelia-01:recover-shore-party': boarding,
  'aurelia-02:defend-nursery': nursery,
  'aurelia-05:unload-five-trains': trainService,
  'aurelia-07:hold-nursery-run': assembly,
  'aurelia-08:protect-cradles': cradles,
  'aurelia-09:take-core-from-truck': receive,
  'aurelia-09:cross-eleven-seconds': cross,
  'aurelia-03:fill-six-cells': reserve,
  'aurelia-04:impound-deed-office': intercept,
  'aurelia-06:survey-three-squares': survey,
  'aurelia-08:ferry-auditors': ferry,
  'aurelia-09:restore-shore-projectors': lights,
};
