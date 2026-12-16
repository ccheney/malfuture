import { TILE_SIZE } from '../../../engine/math.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import { operationalSapper } from '../structureRepair.js';
import { blockBay, launchSchool, schoolGoals } from './rustbornSchool.js';
import { districtGoals, leasedLab } from './rustbornDistrict.js';
import { spawnCrew } from './encounter.js';
import { addWreck, driver, nameDriver, near, surveyCar, touristRoad } from './rustbornRoad.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

type Marker = [SurveyGridCoord, string];

// One vehicle can always make the ford. The shortcut needs either another
// machine drawing the collector away or Sunday's paid-off lunch diversion.
function meetNine({ sim, engine, state, crew, guide, visit, say }: OperationContext) {
  if (!state.flags['garage:repaired']) {
    guide('Bring the wreck and the Technical back to the garage.', undefined, [['A4', 'Garage']]);
    return false;
  }
  const vehicles = (coord: SurveyGridCoord) => crew(coord).filter((u) => u.type === 'towrig' || u.type === 'scout');
  if (!state.flags['rb01:crossing']) {
    const distracted =
      engine.difficulty === 'gentle' || state.sideJobs['rustborn-01:side:bad-change']?.status === 'completed';
    const decoy = vehicles('B2')[0];
    // Draw the existing picket off the toll camp. Never replace it if
    // the crew already cleared the camp on its trip to the wreck.
    if (decoy && !distracted && !state.flags['rb01:lure']) {
      const camp = sim.map.campaign.cells.C2.worldCenter;
      const barrel = sim.map.campaign.cells.B2.worldCenter;
      const picket = sim.units.find(
        (u) =>
          u.team !== 0 &&
          sim.isEnemyTeam(0, u.team) &&
          !u.dead &&
          u.hp > 0 &&
          Math.hypot(u.x - camp.x, u.z - camp.z) < 10
      );
      if (picket) sim.issueMove(picket.id, barrel.x, barrel.z, { attackMove: true });
      engine.setFlag('rb01:lure', true);
    }
    const ford = vehicles('A2').length > 0;
    const bridge = vehicles('D2').some((u) => distracted || (decoy && u.id !== decoy.id));
    if (!ford && !bridge) {
      const markers: Marker[] = [
        ['A2', 'West ford'],
        ['D2', 'East bridge'],
      ];
      if (!distracted && !decoy) markers.push(['B2', 'Draw the collector']);
      guide(
        distracted
          ? 'The toll gang is at lunch. Take either crossing.'
          : decoy
            ? 'Stay at the barrel and send the other vehicle across the east bridge.'
            : 'Take the west ford, or draw the gang to the scrap barrel while the other vehicle crosses east.',
        undefined,
        markers
      );
      return false;
    }
    engine.setFlag('rb01:crossing', ford ? 'ford' : 'bridge');
    say(
      ford ? 'A2' : 'D2',
      ford ? 'Across the ford. The Nine is coming.' : 'The collector missed us. Make for the tram stop.'
    );
  }

  // The driver will take another rubbing if a vehicle goes down on the
  // final stretch. The survivor never has to repeat the garage sequence.
  let id = Number(state.flags['rb01:rubbing'] ?? 0);
  const holder = sim.unitById.get(id);
  if (id && (!holder || holder.dead || holder.hp <= 0 || holder.team !== 0)) {
    engine.setAttachedParcel('carrier_' + id, null);
    engine.setFlag('rb01:rubbing', 0);
    id = 0;
    say('D1', 'The rubbing is gone. The driver has another sheet.');
  }
  if (!id) {
    const driver = vehicles('D1')[0];
    if (!driver) {
      guide('Meet the driver at the tram stop for a rubbing of the bell.', undefined, [['D1', 'Tram stop']]);
      return false;
    }
    id = driver.id;
    engine.setFlag('rb01:rubbing', id);
    engine.setAttachedParcel('carrier_' + id, 'Bell rubbing');
    visit('D1');
  }
  if (!vehicles('E1').some((u) => u.id === id)) {
    const driver = sim.unitById.get(id)?.type === 'towrig' ? 'Tow-Rig' : 'Technical';
    guide('Take the bell rubbing through the Nine cut in the ' + driver + '.', 'Bell rubbing aboard', [
      ['E1', 'Nine cut'],
    ]);
    return false;
  }
  engine.setAttachedParcel('carrier_' + id, null);
  engine.setFlag('rb01:rubbing', 0);
  visit('E1');
  return true;
}

const target = 12;
// Each tag belongs to a particular lot. Positive values are the carrying
// unit, zero is available at source and -1 is permanently certified.
const lots = [
  ['A2', 'River wrecks', 3, 2],
  ['D5', 'Twisted bus', 1, 3],
  ['B3', 'Cut sheet', 1, 2],
  ['D3', 'Paint oven', 1, 2],
  ['D4', 'Fence bundles', 3, 1],
] as const;
const manifest = lots.map(([coord, label, count, weight]) => ({
  coord,
  label,
  weight,
  tags: Array.from({ length: count }, (_, i) => 'rb03:tag:' + coord + ':' + i),
}));

function labelCarrier({ engine }: OperationContext, id: number, tonnes: number) {
  const nameKey = 'campaign:named_unit:' + id;
  const oldName = 'rb03:previous:' + id;
  if (tonnes) {
    const label = tonnes + ' t salvage';
    engine.setFlag(oldName, String(engine.getFlag(nameKey) ?? ''));
    engine.setFlag(nameKey, label.toUpperCase());
    engine.setAttachedParcel('carrier_' + id, label);
  } else {
    engine.setFlag(nameKey, String(engine.getFlag(oldName) ?? ''));
    engine.setAttachedParcel('carrier_' + id, null);
  }
}

function contractWeight(ctx: OperationContext) {
  const { sim, engine, state, crew, hostile, guide, say, visit } = ctx;
  const atScales = crew('C4');
  const contested = atScales.length > 0 && hostile('C4');
  const laden = new Set<number>();
  const released = new Set<number>();
  let weighed = state.counters['rb03:weighed'] ?? 0;
  let delivered = 0,
    inTransit = 0;

  // Unload only the actual tag holder. Returning the tag to its source
  // on loss keeps the contract possible without duplicating any material.
  for (const { coord, weight, tags } of manifest) {
    let lost = 0;
    for (const tag of tags) {
      const id = Number(state.flags[tag] ?? 0);
      if (id <= 0) continue;
      const u = sim.unitById.get(id);
      if (!u || u.team !== 0 || u.hp <= 0 || u.dead) {
        engine.setFlag(tag, 0);
        released.add(id);
        lost += weight;
      } else if (!contested && atScales.some((v) => v.id === id)) {
        engine.setFlag(tag, -1);
        released.add(id);
        delivered += weight;
      } else {
        laden.add(id);
        inTransit += weight;
      }
    }
    if (lost) say(coord, lost + ' t back on the lot. Send another crew.');
  }
  for (const id of released) labelCarrier(ctx, id, 0);
  if (delivered) {
    if (weighed < 6 && weighed + delivered >= 6 && weighed + delivered < target) {
      spawnCrew(sim, 1, 'D1', engine.difficulty === 'hard' ? ['scout', 'scout'] : ['scout'], 'C4');
      say('C4', 'Incoming from the footbridge. Keep the scales clear.');
    }
    weighed += delivered;
    engine.setCounter('rb03:weighed', weighed);
    visit('C4');
    // The buyer withholds ten Alloy per tonne in bridge duty. Bast's
    // corrected ledger halves the duty. The crew keeps ordinary salvage.
    const honest = state.sideJobs['rustborn-03:side:playing-our-weight']?.status === 'completed';
    const earned = sim.depositAlloy(0, delivered * (honest ? 25 : 20), { silent: true });
    say(
      'C4',
      delivered + ' t certified · ' + weighed + ' t total' + (earned >= 1 ? ' · +' + Math.floor(earned) + ' Alloy' : '')
    );
    if (weighed >= target) {
      for (const id of laden) labelCarrier(ctx, id, 0);
      for (const { tags } of manifest)
        for (const tag of tags) if (Number(engine.getFlag(tag)) > 0) engine.setFlag(tag, 0);
      return true;
    }
  }

  const markers: Marker[] = [];
  for (const { coord, label, weight, tags } of manifest) {
    const free = tags.filter((tag) => !engine.getFlag(tag));
    if (!free.length) continue;
    const workers = crew(coord).filter(
      (u) => !laden.has(u.id) && (u.type === 'towrig' || u.type === 'droid' || u.type === 'scout')
    );
    // A single heavy rig can winch a whole row. Other crews can divide
    // the work between them or take the lots one at a time.
    let picked = 0;
    const rig = workers.find((u) => u.type === 'towrig');
    for (const worker of rig ? [rig] : workers) {
      const batch = free.splice(0, rig ? free.length : 1);
      if (!batch.length) break;
      for (const tag of batch) engine.setFlag(tag, worker.id);
      laden.add(worker.id);
      const tonnes = batch.length * weight;
      labelCarrier(ctx, worker.id, tonnes);
      picked += tonnes;
    }
    if (picked) {
      inTransit += picked;
      say(coord, label + ' · ' + picked + ' t tagged for the gate scales');
    }
    if (free.length) markers.push([coord, label + ' · ' + free.length * weight + ' t']);
  }
  if (inTransit) markers.unshift(['C4', contested ? 'Clear the scales' : 'Weigh salvage']);
  const metric = weighed + '/' + target + ' t weighed · ' + inTransit + ' t aboard';
  const line =
    contested && inTransit
      ? 'Drive the company off the gate scales.'
      : inTransit
        ? 'Bring the crews carrying tags to the gate scales. The union keeps its mold.'
        : 'A Technical or Gunner takes one tag. A Tow-Rig takes the whole lot. Weigh tags at the gate.';
  guide(line, metric, markers);
  return false;
}

function captureDrums(ctx: OperationContext) {
  const { sim, engine, state, guide, visit, say } = ctx;
  if (!state.flags['rb04:ping']) {
    const radar =
      !sim.teams[0].lowPower &&
      sim.buildings.some(
        (b) =>
          b.team === 0 &&
          b.type === 'radar' &&
          b.hp > 0 &&
          (b.buildProgress ?? 1) >= 1 &&
          !b.poweredOff &&
          (b.empTimer ?? 0) <= 1.5
      );
    const bluff = sim.map.campaign.cells.B4.worldCenter;
    const ping =
      radar &&
      sim.reconZones.some(
        (zone) =>
          zone.team === 0 &&
          zone.life > 0 &&
          Math.hypot(zone.x - bluff.x, zone.z - bluff.z) <= zone.radiusTiles * TILE_SIZE
      );
    if (!ping) {
      guide(
        radar
          ? 'Use Scrap-Dish Ping over the bluff to locate the booth controls.'
          : sim.teams[0].lowPower
            ? 'Restore power for the Rig-Mast Dish Tower.'
            : 'Bring a Rig-Mast Dish Tower online at the works.',
        undefined,
        radar ? [['B4', 'Ping the bluff']] : [['A4', 'Rig-Mast Dish Tower']]
      );
      return false;
    }
    visit('B4');
    engine.setFlag('rb04:ping', true);
    say('B4', 'Both booths are empty. Take the drums together.');
  }
  return drums(ctx);
}
function drums({ engine, state, guide, crew, hostile, visit, say }: OperationContext, crossing = false) {
  const markers: Marker[] = [];
  let blocked = false;
  for (const coord of ['B3', 'D3'] as const) {
    const operators = crew(coord).filter(
      (u) => !state.flags['rb04:house:' + u.id] && u.boardTargetId == null && (u.empTimer ?? 0) <= 1.5
    );
    const staffed =
      operators.some((u) => operationalSapper(u) || u.type === 'towrig') ||
      operators.filter((u) => u.type === 'droid').length >= 2;
    const contested = staffed && hostile(coord);
    const secured = staffed && !contested;
    const key = 'rb04:' + coord;
    if (secured !== Boolean(state.flags[key])) engine.setFlag(key, secured);
    if (!secured) markers.push([coord, contested ? 'Clear the booth' : coord === 'B3' ? 'West drum' : 'East drum']);
    if (contested) blocked = true;
  }
  if (markers.length) {
    guide(
      blocked
        ? 'Keep the operators in place and clear the contested booth.'
        : 'Staff both drums together. Each needs a Wrench-Rat, a Tow-Rig or two Gunners.',
      2 - markers.length + '/2 drums held',
      markers
    );
    return false;
  }
  if (crossing) return true;
  visit('B3');
  visit('D3');
  say('C3', 'Both drums locked. The span is level for Sunday’s houses.');
  return true;
}

function crossSpan(ctx: OperationContext) {
  const { sim, engine, state, guide, crew, visit, say } = ctx;
  const count = state.counters['rb04:lots'] ?? 0;
  const key = 'rb04:lot:' + count;
  let house = driver(sim, key);
  if (!house && state.flags[key]) {
    engine.setFlag('rb04:house_lost', true);
    return false;
  }
  if (!drums(ctx, true)) {
    if (house?.moveGoal) sim.issueStop(house.id);
    return false;
  }
  if (!house) {
    if (!crew('C3').some((u) => u.category === 'vehicle' && !state.flags['rb04:house:' + u.id])) {
      guide('Keep both drums staffed. Send a pace vehicle onto the free span to call the houses.', count + '/3 lots', [
        ['C3', 'Pace vehicle'],
      ]);
      return false;
    }
    [house] = spawnCrew(sim, 0, 'A3', ['towrig']);
    if (!house) return false;
    nameDriver(sim, key, house, count === 2 ? 'Sunday' : 'House lot ' + (count + 1));
    engine.setFlag('rb04:house:' + house.id, true);
    say('A3', 'Lot ' + (count + 1) + ' on the road. Keep the lift drums down.');
    if (count === 1) spawnCrew(sim, 1, 'B2', ['scout'], 'B3');
    if (count === 2 && engine.difficulty !== 'gentle') spawnCrew(sim, 1, 'E2', ['scout'], 'D3');
  }
  if (near(sim, house, 'C3')) {
    if (!engine.getFlag(key + ':mid')) engine.setFlag(key + ':mid', true);
    visit('C3');
  }
  const dest = engine.getFlag(key + ':mid') ? 'E1' : 'C3';
  const reached = dest === 'E1' && near(sim, house, dest);
  if (reached) {
    engine.setCounter('rb04:lots', count + 1);
    say(
      'E1',
      count === 2 ? 'Sunday’s across. The kitchen door is open.' : 'Another row of kitchen lights on the far bank.'
    );
    if (count === 2) visit('E1');
    return count === 2;
  }
  const p = sim.map.campaign.cells[dest].worldCenter;
  if (house.state === 'IDLE' || !house.moveGoal || Math.hypot(house.moveGoal.x - p.x, house.moveGoal.z - p.z) > 10)
    sim.issueMove(house.id, p.x, p.z);
  guide('Keep both drums down for all three lots. Defend the crews as the houses cross.', count + '/3 lots', [
    ['B3', 'West drum'],
    ['D3', 'East drum'],
    [dest, 'House lot ' + (count + 1)],
  ]);
  return false;
}

export function rustbornSetup(sim: Field) {
  const engine = sim.campaignRuntime!;
  switch (engine.scenarioId) {
    case 'rustborn-08':
      spawnCrew(sim, 0, 'B4', ['mcv']);
      launchSchool(sim);
      break;
    case 'rustborn-09':
      blockBay(sim);
      break;
    case 'rustborn-05':
      leasedLab(sim);
      break;
    case 'rustborn-06': {
      const school = sim.units.find((u) => u.team === 0 && u.type === 'towrig');
      const [kitchen] = spawnCrew(sim, 0, 'E3', ['towrig', 'droid']);
      if (school) nameDriver(sim, 'rb06:school', school, 'School');
      if (kitchen) nameDriver(sim, 'rb06:sunday', kitchen, 'Sunday');
      break;
    }
    case 'rustborn-07':
      spawnCrew(sim, 0, 'A5', ['scout', 'scout', 'towrig']);
      break;
    case 'rustborn-01':
      addWreck(sim, 'rb01:wreck', 'D4');
      spawnCrew(sim, 1, 'C2', ['droid']);
      break;
    case 'rustborn-03':
      spawnCrew(sim, 1, 'D1', ['droid']);
      break;
    case 'rustborn-04':
      spawnCrew(sim, 1, 'D2', ['droid']);
      break;
  }
  // Idle automated Tow-Rigs would otherwise leave their posts to fetch
  // wrecks or return to the Yard partway through an occupied crossing.
  if (['rustborn-04', 'rustborn-07'].includes(engine.scenarioId))
    sim.setUnitStance(
      sim.units.filter((u) => u.team === 0 && u.type === 'towrig').map((u) => u.id),
      'hold'
    );
}

export const rustbornGoals: OperationGoals = {
  ...districtGoals,
  ...schoolGoals,
  'rustborn-01:tow-survey-wreck': {
    title: 'Hook the survey wreck with the Tow-Rig. Bring both vehicles back to the garage.',
    step: surveyCar,
  },
  'rustborn-02:escort-three-trucks': {
    title: 'Open the road, guide three paying trucks to the gate and recover the town sign.',
    step: touristRoad,
  },
  'rustborn-04:cross-town-free-span': {
    title: 'Hold both drums while the three lots of houses cross.',
    step: crossSpan,
  },
  'rustborn-01:meet-number-nine': {
    title: 'Slip past the toll gang and take the driver’s bell rubbing through the Nine cut.',
    step: meetNine,
  },
  'rustborn-03:make-contract-weight': {
    title: 'Weigh twelve tonnes of tagged salvage at the gate scales.',
    step: contractWeight,
  },
  'rustborn-04:capture-span-drums': {
    title: 'Ping the bluff and take both lifting drums together.',
    step: captureDrums,
  },
};
