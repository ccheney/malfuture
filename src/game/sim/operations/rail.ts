import type { SurveyGridCoord } from '../../campaign/types.js';
import type { WorldMechanics, MaglevTrain } from '../../worldMechanics.js';
import type { Field, OperationContext as Shift } from './types.js';

// Starting forces are placed just before WorldMechanics reads the map.
// Keep the loop on the public streets, clear of the player's build area.
// There are no skirmish revenue stations on these runs.
const routes: Readonly<Record<string, readonly SurveyGridCoord[]>> = {
  'ironbloom-04': ['B3', 'B1', 'C1', 'D1', 'D3', 'D4', 'C4', 'B4'],
  'glassbone-04': ['B3', 'E3', 'E5', 'B5'],
  'glassbone-07': ['A2', 'E2', 'E4', 'A4'],
  'aurelia-05': ['C2', 'B3', 'B5', 'D5', 'D3'],
};
export function setRailRoute(sim: Field) {
  const corners = routes[sim.campaignRuntime!.scenarioId];
  if (!corners) return;
  sim.map.maglevRoute = corners.map((at) => ({
    ...sim.map.campaign.cells[at].center,
    ...sim.map.campaign.cells[at].worldCenter,
  }));
}

export function train(c: Shift) {
  const world = c.sim.worldMechanics as unknown as WorldMechanics;
  // A checkpoint from before the line opened restores an empty freight route.
  if (!world.maglev.active) {
    setRailRoute(c.sim);
    world._initMaglev();
  }
  const service = world.maglev.train;
  if (service.state === 'derailed' || service.hp <= 0) {
    if (c.engine.definition.commandId === 'glassbone')
      c.engine.setFlag(c.engine.scenarioId === 'glassbone-04' ? 'gb04:derailed' : 'gb07:derailed', true);
    else c.engine.setFlag('rail:lost', true);
    return;
  }
  return service;
}

// The last carriage, not the lead engine, must be alongside the door.
export function dock(c: Shift, service: MaglevTrain, at: SurveyGridCoord) {
  const car = service.cars?.at(-1);
  const door = c.sim.map.campaign.cells[at].worldCenter;
  if (!car || Math.hypot(car.x - door.x, car.z - door.z) > 1.5) return false;
  service.state = 'docked';
  service.dockedStationId = at;
  service.dockTimer = 2 * c.dt;
  service.speed = 0;
  return true;
}
