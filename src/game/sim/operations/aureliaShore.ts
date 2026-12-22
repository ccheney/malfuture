import { attach, cargoStop, detach } from '../campaignFieldOps.js';
import { setRailRoute } from './rail.js';
import { placeObjective, spawnCrew } from './encounter.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

// The ordinary escort keeps custody of Soma through both legs and handles
// recovery at the actual wreck position. The pier bell buys a quiet boarding.
function shoreParty(c: OperationContext) {
  const { sim, engine, def, crew, say, dt, state } = c;
  if (!engine.getFlag('shore:raiders') && crew('C4').some((u) => u.type === 'scout')) {
    const dinner = engine.difficulty === 'gentle' || engine.getFlag('shore:bell');
    engine.setFlag('shore:raiders', true);
    if (!dinner) {
      spawnCrew(sim, 1, 'E3', ['scout', 'scout'], 'C4');
      say('C4', 'Two salvage crews have claims on the carts. Ring the dinner bell at the empty pier.');
    }
  }
  const bell = crew('D3').some((u) => u.type === 'scout');
  if (!engine.getFlag('shore:withdrawn') && (bell || c.visited('C4'))) {
    engine.setFlag('shore:withdrawn', true);
    if (bell) engine.setFlag('shore:bell', true);
    const ramp = sim.map.campaign.cells.E3.worldCenter;
    const raiders = sim.units.filter((u) => u.team === 1 && u.hp > 0 && !u.dead);
    if (raiders.length)
      sim.issueMove(
        raiders.map((u) => u.id),
        ramp.x,
        ramp.z
      );
    if (bell) say('D3', 'The salvage crews have gone to dinner. The last span is clear.');
  }
  return cargoStop(sim, state, def, def.targetCoords!, dt);
}

function truck(c: OperationContext) {
  const { engine, sim } = c;
  const bearer = c.crew('E4').find((u) => u.type === 'skimmer' && !sim.legends.special(u.id));
  if (!bearer) {
    c.guide('Keep both lights staffed. Bring a Valkyrie Skimmer to the truck.', '04:46', [
      ['E4', 'Skimmer · take the Bell'],
    ]);
    return false;
  }
  attach(sim, bearer, 'Singularity Core');
  c.visit('E4');
  engine.setFlag('aurelia.m9_bell_received_0446', true);
  spawnCrew(sim, 1, 'E1', engine.difficulty === 'hard' ? ['scout', 'scout'] : ['scout'], 'B3');
  c.say('E4', 'The Bell is aboard. Orris has sent the fleet. Head for the apron light.');
  return true;
}

const lights = ['B3', 'A4'] as const;

// Only the final leg is timed. The skimmer can wait at the apron for the
// next pulse if the run is missed or a guard has to be replaced.
function crossing(c: OperationContext) {
  const { engine, sim, state, crew, guide, say } = c;
  const id = Number(engine.getFlag('cargo:unit'));
  const bearer = sim.unitById.get(id);
  const missing = lights.filter((coord) => !crew(coord).some((u) => u.id !== id && !u.flying));
  const ms = Math.round(c.dt * 1000);
  let pulse = state.counters['shore:pulse'] ?? 0;
  let cooling = state.counters['shore:cooling'] ?? 0;
  const loaded = bearer && !bearer.dead && bearer.hp > 0 && bearer.type === 'skimmer' && !bearer.garrisonedIn;
  if (pulse > 0) {
    pulse = loaded && !missing.length && engine.getFlag('shore:runner') === id ? Math.max(0, pulse - ms) : 0;
    engine.setCounter('shore:pulse', pulse);
    if (!pulse) {
      cooling = 25000;
      engine.setCounter('shore:cooling', cooling);
      say('B3', 'The roof has closed. Regroup at the apron for the next surge.');
    }
  } else if (cooling) {
    cooling = Math.max(0, cooling - ms);
    engine.setCounter('shore:cooling', cooling);
  }
  if (!loaded) {
    guide('Send another Valkyrie Skimmer to recover the floating Bell.', 'Bell dropped', []);
    return false;
  }
  if (missing.length) {
    guide(
      'Post a ground escort at each light. The bearer has to leave for the pier.',
      2 - missing.length + ' / 2 guards',
      missing.map((coord) => [coord, 'Leave a guard'])
    );
    return false;
  }
  if (!pulse && !cooling && crew('B3').includes(bearer)) {
    if (!engine.getFlag('shore:runner')) spawnCrew(sim, 1, 'A1', ['scout'], 'A3');
    else engine.setFlag('aurelia.m9_missed_surge_recovered', true);
    engine.setFlag('shore:runner', id);
    pulse = 11000;
    engine.setCounter('shore:pulse', pulse);
    say('B3', 'Eleven seconds of gold. Take the Bell to the Striker.');
  }
  if (!pulse) {
    guide(
      'Bring the loaded Skimmer to the apron light at B3. The surge starts there.',
      cooling ? Math.ceil(cooling / 1000) + ' s to recharge' : 'Roof ready',
      [['B3', 'Start the crossing']]
    );
    return false;
  }
  // The overlapping projectors replenish personal shields on the covered
  // stretch only. A skimmer taking a detour gets no protection elsewhere.
  const { B3, A3 } = sim.map.campaign.cells;
  if (
    Math.abs(bearer.z - A3.worldCenter.z) <= 12 &&
    bearer.x >= A3.worldCenter.x - 11 &&
    bearer.x <= B3.worldCenter.x + 11
  )
    bearer.shieldHp = bearer.maxShieldHp;
  if (!crew('A3').includes(bearer)) {
    guide('Cross to A3 with the loaded Skimmer before the roof closes.', Math.ceil(pulse / 1000) + ' s of gold', [
      ['A3', 'Striker · hand over the Bell'],
    ]);
    return false;
  }
  c.visit('A3');
  detach(sim, id);
  engine.setFlag('aurelia.m9_eleven_seconds_crossed', true);
  engine.setFlag('aurelia.m9_bell_handed_to_ironbloom_0455', true);
  say('A3', '04:55. The Striker has the Bell.');
  return true;
}

export function aureliaSetup(sim: Field) {
  const e = sim.campaignRuntime!;
  switch (e.scenarioId) {
    case 'aurelia-02':
      for (const unit of sim.units)
        if (unit.team === 0 && unit.type === 'droid') e.setFlag('nursery:cart:' + unit.id, true);
      break;
    case 'aurelia-04':
      spawnCrew(sim, 1, 'E2', e.difficulty === 'gentle' ? ['scout'] : ['scout', 'scout']);
      break;
    case 'aurelia-05':
      setRailRoute(sim);
      break;
    case 'aurelia-07':
      // The Spire installments can exhaust the treasury. Two of Fen's
      // Fusiliers can cover the barge before the next harvest comes in.
      spawnCrew(sim, 0, 'C5', ['rocket', 'rocket']);
      break;
    case 'aurelia-08':
      for (const at of ['C1', 'E3'] as const) {
        const office = placeObjective(sim, 1, 'radar', at);
        e.setFlag('office:' + at, office?.id ?? 0);
      }
      // The air escort is part of the last sortie, along with the two barges.
      spawnCrew(sim, 0, 'B3', ['interceptor', 'interceptor']);
      break;
  }
}

export const shoreGoals: OperationGoals = {
  'aurelia-01:recover-shore-party': {
    title: 'Keep a Coupe beside the survey carts, then escort Soma to the freight shed.',
    step: shoreParty,
  },
  'aurelia-09:take-core-from-truck': { title: 'Collect the Bell from the truck on a Valkyrie Skimmer.', step: truck },
  'aurelia-09:cross-eleven-seconds': {
    title: 'Cross from the apron light to the Striker under eleven seconds of cover.',
    step: crossing,
  },
};
