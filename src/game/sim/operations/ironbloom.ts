import type { SurveyGridCoord } from '../../campaign/types.js';
import { BUILDINGS } from '../../config.js';
import type { SimBuildingState, SimUnitState } from '../../simulation.js';
import { forEachFootprintTile } from '../simHelpers.js';
import { operationalSapper } from '../structureRepair.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

type Marker = readonly [SurveyGridCoord, string];
const armed = (u: SimUnitState) => !u.flying && !!u.weapon && (u.empTimer ?? 0) <= 1.5 && u.boardTargetId == null;
const online = (b: SimBuildingState) =>
  b.team === 0 && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !b.poweredOff && (b.empTimer ?? 0) <= 1.5;
const hasSpider = (sim: Field) => sim.units.some((u) => u.team === 0 && !u.dead && operationalSapper(u));

function trainingOrder(sim: Field) {
  if (!sim.buildings.some((b) => b.type === 'droidbay' && online(b)))
    return 'Restore the UGV Assembly Bunker to train an Arc-Welder.';
  if (!sim.buildings.some((b) => b.type === 'radar' && online(b)))
    return 'Restore the Steel Radar-Array to train an Arc-Welder.';
  return 'Train an Arc-Welder Spider at the UGV Assembly Bunker.';
}

// Each office has its own motor upstairs and its own picket on the pavement.
// A repaired motor stays wired. One Spider can service both in either order.
const stations = [
  ['B2', 'B3', 'West'],
  ['E3', 'D3', 'Bond'],
] as const;

function restorePoints(c: OperationContext) {
  const { sim } = c;
  const radar = !sim.teams[0].lowPower && sim.buildings.some((b) => b.type === 'radar' && online(b));
  const markers: Marker[] = [];
  let lit = stations.filter(([office]) => c.visited(office)).length;
  for (const [office, platform, name] of stations) {
    if (c.visited(office)) continue;
    const welder = c.crew(office).some(operationalSapper);
    const picket = c.crew(platform).some(armed);
    const deskClear = welder && !c.hostile(office, 11);
    const stopClear = picket && !c.hostile(platform, 12);
    if (radar && deskClear && stopClear) {
      c.visit(office);
      lit++;
      c.say(
        office,
        name + (lit === 1 ? ' office lit. The public timetable is back.' : ' office lit. Freight is coming in at West.')
      );
      continue;
    }
    if (!deskClear) markers.push([office, welder ? 'Clear the office' : name + ' · Spider']);
    if (!stopClear) markers.push([platform, picket ? 'Clear the stop' : name + ' · armed picket']);
  }
  if (lit === stations.length) return true;
  let order =
    lit === 0
      ? 'Pair a Spider at either office with an armed ground unit at its stop.'
      : 'The first motor stays wired. Pair a Spider and a picket at the other station.';
  if (sim.teams[0].lowPower) {
    markers.unshift(['C5', 'Restore grid power']);
    order = 'Restore grid power for the Steel Radar-Array.';
  } else if (!hasSpider(sim)) {
    markers.unshift(['C5', 'Train a Spider']);
    order = trainingOrder(sim);
  } else if (!radar) {
    markers.unshift(['C5', 'Restore radar']);
    order = 'Bring the Steel Radar-Array back online to switch the points.';
  }
  c.guide(order, lit + ' / 2 offices', markers);
  return false;
}

const plantKey = 'ib05:plant';

// D1 is an industrial court, distinct from the skirmish outpost at E1.
// Install its capturable plant once on buildable ground off the bridge.
// An ID of zero records a ruined site, including on older crowded maps.
function sitePlant(sim: Field) {
  const { tx, tz } = sim.map.campaign.cells.D1.center;
  const { w, h } = BUILDINGS.power;
  if (!sim.teams[1]) return 0;
  const options = { free: true, instant: true, ignoreInfluence: true };
  for (let r = 2; r <= 5; r++) {
    for (let dz = -r; dz <= r; dz++)
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
        const x = tx + dx - Math.floor(w / 2),
          z = tz + dz - Math.floor(h / 2);
        const blocked = forEachFootprintTile(
          sim.map,
          x,
          z,
          w,
          h,
          (_x, _z, tile) => !sim.map.buildGrid[tile] || !sim.map.walkGrid[tile]
        );
        if (blocked || !sim.canPlaceBuilding(1, 'power', x, z, options)) continue;
        const plant = sim.placeBuilding(1, 'power', x, z, options);
        if (plant) return plant.id;
      }
  }
  return 0;
}

function takePowerHouse(c: OperationContext) {
  const { engine, sim } = c;
  if (engine.getFlag(plantKey) === undefined) engine.setFlag(plantKey, sitePlant(sim));
  const plant = sim.buildingById.get(Number(engine.getFlag(plantKey)));
  const lost = !plant || plant.hp <= 0;
  const captured = !lost && plant.team === 0;
  const markers: Marker[] = [];
  const power = sim.teams[0].powerProduced > 0 && !sim.teams[0].lowPower;
  if (!captured && !hasSpider(sim)) {
    c.guide(trainingOrder(sim), 'Spider needed', [['A3', 'Train a Spider']]);
    return false;
  }
  // A wreck cannot be captured. The committee can feed the rollers from its
  // loan lab if a second crew keeps the link while a Spider splices the cable.
  if (lost) {
    const splice = c.crew('D1').some(operationalSapper) && !c.hostile('D1', 12);
    const lab = c.crew('E4').some(armed) && !c.hostile('E4', 12);
    if (!splice) markers.push(['D1', 'Spider · splice cable']);
    if (!lab) markers.push(['E4', 'Guard the loan lab']);
    if (!power) markers.push(['A3', 'Restore power']);
    if (!splice || !lab || !power) {
      c.guide(
        power
          ? 'Plant lost. Hold the loan lab with an armed unit and send a Spider to D1.'
          : 'Restore grid power for the loan lab.',
        'Emergency feed',
        markers
      );
      return false;
    }
    engine.setFlag('ib05:emergency_feed', true);
    c.say('E4', 'The loan lab is feeding the rollers. The night shift can cross.');
  } else {
    // Sending the Spider into the actual building transfers ownership and
    // adds power through the standard engineer action. Walking past cannot.
    const upper = c.crew('C1').some((u) => armed(u) && u.category === 'vehicle') && !c.hostile('C1', 12);
    const stair = c.crew('D4').some((u) => armed(u) && u.category === 'droid') && !c.hostile('D4', 12);
    if (!captured) markers.push(['D1', 'Spider · capture plant']);
    else if (!online(plant)) markers.push(['D1', 'Restart turbine']);
    else if (!power) markers.push(['A3', 'Restore grid']);
    if (!upper && !stair) markers.push(['C1', 'Vehicle · high road'], ['D4', 'Droid · orange stair']);
    if (markers.length) {
      const order = !captured
        ? 'Send an Arc-Welder Spider into the D1 power house. Keep guns off the plant.'
        : !online(plant) || !power
          ? 'Restore power to run the rollers.'
          : 'Guard the high road with an armed vehicle or the orange stair with an armed droid.';
      c.guide(
        order,
        captured ? 'Plant captured' : upper ? 'High road held' : stair ? 'Stair held' : 'Plant intact',
        markers
      );
      return false;
    }
    engine.setFlag('ironbloom.m05_approach_route', upper ? 'upper_high_road_ramp' : 'employee_orange_stair');
    c.say('D1', upper ? 'The high road is open. The mill has power.' : 'The orange stair is open. The mill has power.');
  }
  c.visit('D1');
  return true;
}

export const ironbloomGoals: OperationGoals = {
  'ironbloom-04:capture-freight-offices': {
    title: 'Restore both freight offices with Spiders and armed pickets',
    step: restorePoints,
  },
  'ironbloom-05:capture-power-house': {
    title: 'Capture the east power house and secure a mill approach',
    step: takePowerHouse,
  },
};
