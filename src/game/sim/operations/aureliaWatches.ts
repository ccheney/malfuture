import { WATCHES } from '../../campaign/runtime/fieldRules.js';
import type { SurveyGridCoord as Coord } from '../../campaign/types.js';
import { attach, detach, stepWatch } from '../campaignFieldOps.js';
import { operationalSapper } from '../structureRepair.js';
import { train, dock } from './rail.js';
import { spawnCrew } from './encounter.js';
import type { OperationContext as Shift, OperationGoals } from './types.js';

type Mark = readonly [Coord, string];

const grid = ({ sim }: Shift) => sim.teams[0].powerProduced > 0 && !sim.teams[0].lowPower;
const elapsed = (c: Shift) => c.state.counters['hold_ms:' + c.def.id] ?? 0;
const guard = (c: Shift, at: Coord) => c.crew(at, 12).some((u) => !u.flying);
const seconds = (ms: number) => Math.ceil(ms / 1000) + ' s';

function posts(c: Shift) {
  return WATCHES[c.engine.scenarioId].posts.map((at): Mark => [
    at,
    c.engine.getFlag('guard:' + at) ? 'Guarded' : 'Hold here',
  ]);
}

// Use the same guarded durations and raid thresholds as the rest of the
// campaign. An interrupted transmission or a blocked lift pauses the clock.
function watch(c: Shift, running: boolean, raid: (index: number) => void) {
  const { sim, engine, state, def } = c;
  const stations = WATCHES[engine.scenarioId].posts;
  return stepWatch(
    sim,
    state,
    def,
    running ? c.dt : 0,
    (p) => stations.some((at) => sim.map.campaign.cells[at].worldCenter === p && c.hostile(at, 14)),
    (_target, index) => raid(index)
  );
}

// Unopposed collectors and outages consume stored warmth. Restoring power
// and clearing each socket refills its own heat reserve.
function nursery(c: Shift) {
  const { sim, engine, state, guide } = c;
  if (!engine.getFlag('nursery:shift')) {
    const trained = sim.units.filter(
      (u) =>
        u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && u.type === 'droid' && !state.flags['nursery:cart:' + u.id]
    ).length;
    if (trained < 2) {
      guide(
        'Train two Enforcers at the Security Chassis Bay before the creditors arrive.',
        trained + ' / 2 Enforcers',
        [['C4', 'Train Enforcers']]
      );
      return false;
    }
    engine.setFlag('nursery:shift', true);
  }
  const power = grid(c);
  const done = watch(c, power, (n) => {
    const wave = engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout'];
    if (!n) spawnCrew(sim, 1, 'A3', wave, 'B2');
    else spawnCrew(sim, 1, 'E3', wave, 'D2');
  });
  const reserve = 75000 + (Object.values(state.sideJobs).some((job) => job.status === 'completed') ? 15000 : 0);
  let cold = 0;
  for (const at of ['B2', 'D2'] as const) {
    const key = 'nursery:drain:' + at;
    const previous = state.counters[key] ?? 0;
    const drain = !power || (c.hostile(at, 12) && !guard(c, at));
    const next = Math.max(0, previous + Math.round(c.dt * (drain ? 1000 : -2000)));
    if (previous !== next) engine.setCounter(key, next);
    cold = Math.max(cold, next);
    if (next >= reserve + 20000) {
      engine.setFlag('nursery:frozen', true);
      return false;
    }
  }
  if (done) {
    engine.setFlag('aurelia.m2_nursery_saved', true);
    c.say('C2', 'The waterwheel is turning. Both rooms are warm.');
    return true;
  }
  const time = seconds(65000 - elapsed(c));
  const status =
    cold >= reserve
      ? seconds(reserve + 20000 - cold) + ' heat left'
      : time + ' · ' + Math.ceil((reserve - cold) / (reserve / 5)) + ' lamps';
  guide(
    power
      ? 'Guard both glasshouses. Keep the collectors off the sockets until the wheel turns.'
      : 'The lamps are failing. Restore power to the glasshouses.',
    status,
    posts(c)
  );
  return false;
}

const services = ['Canopy local', 'High-floor patients', 'Last commuter', 'Household special', 'Unlisted'] as const;
function ringline(c: Shift) {
  const { sim, engine, state, guide } = c;
  const service = train(c);
  if (!service) return false;
  const doctrine = sim.strategy.getDoctrineBonuses?.(0)?.doctrineId;
  if (!doctrine) {
    guide('Choose Orbital Aegis Protocol or Precision Vector Strike at the Executive R&D Nexus.', 'Station closed', [
      ['C4', 'Choose a doctrine'],
    ]);
    return false;
  }
  if (!c.visited('C2')) {
    if (!guard(c, 'C2')) {
      guide('Send a ground unit to the switch at C2 to admit the five services.', 'First train waiting', [
        ['C2', 'Open the line'],
      ]);
      return false;
    }
    c.visit('C2');
    engine.setFlag('aurelia.m5_doctrine', doctrine);
    c.say('C2', 'Canopy local at the points. Both platforms are admitting passengers.');
  }
  if (!engine.getFlag('rail:lift')) {
    const side = Object.values(state.sideJobs).some((job) => job.status === 'completed');
    const auditor = c.crew('E2').some(operationalSapper);
    const ramp = (['B5', 'D5'] as const).find((at) => c.crew(at).filter((u) => u.type === 'droid').length >= 2);
    if (side || auditor || ramp) {
      engine.setFlag('rail:lift', true);
      engine.setFlag('aurelia.m5_unlisted_conversion', auditor ? 'hotel_service_freight_lift' : 'garden_bench_floor');
      c.say(ramp ?? (auditor ? 'E2' : 'E5'), 'The luggage floor is ready for the unlisted passengers.');
    }
  }
  const lift = !!engine.getFlag('rail:lift');
  const prior = elapsed(c);
  const next = Math.min(4, Math.floor(prior / 10000));
  const at = next % 2 ? 'D4' : 'B4';
  const docked = dock(c, service, at);
  const done = watch(c, docked && grid(c) && (next < 4 || lift), (n) => {
    if (!n) spawnCrew(sim, 1, 'A4', ['scout'], 'B4');
    else spawnCrew(sim, 1, 'E4', engine.difficulty === 'hard' ? ['skimmer', 'scout'] : ['skimmer'], 'D4');
  });
  const progress = done ? 50000 : prior;
  if (Math.floor(progress / 10000) > (state.counters['rail:cleared'] ?? 0)) {
    const finished = Math.floor(progress / 10000);
    engine.setCounter('rail:cleared', finished);
    c.say(
      finished % 2 ? 'B4' : 'D4',
      services[finished - 1] +
        ' clear. ' +
        (finished === 5 ? 'Everybody is upstairs.' : services[finished] + ' coming in.')
    );
  }
  if (done) {
    engine.setFlag('aurelia.m5_all_five_trains_cleared', true);
    engine.setFlag('aurelia.m5_unlisted_passengers_evacuated', true);
    return true;
  }
  // An unguarded timetable can wait in the loop. Only an actual hostile
  // occupation of a platform can strand a service long enough to lose it.
  const occupied = (['B4', 'D4'] as const).some((at) => c.hostile(at, 12) && !guard(c, at));
  const delayed = occupied ? (state.counters['rail:delay'] ?? 0) + Math.round(c.dt * 1000) : 0;
  if (delayed !== (state.counters['rail:delay'] ?? 0)) engine.setCounter('rail:delay', delayed);
  const margin = engine.difficulty === 'gentle' ? 75000 : 45000;
  if (delayed >= margin) engine.setFlag('rail:lost', true);
  const pins = posts(c);
  const stop = !docked
    ? 'arriving'
    : next === 4 && !lift
      ? 'lift closed'
      : !grid(c) || !pins.every(([post]) => engine.getFlag('guard:' + post))
        ? 'waiting'
        : 'unloading';
  pins[next % 2] = [at, services[next] + ' · ' + stop];
  if (!lift) pins.push(['B5', 'Two Enforcers'], ['D5', 'Two Enforcers'], ['E2', 'Auditor · hotel lift']);
  const order = !grid(c)
    ? 'Restore power to the receiving office.'
    : occupied
      ? 'Drive the creditors off the platforms before the white reaches the train.'
      : lift
        ? 'Keep Blue and Amber clear while both lifts unload the trains.'
        : 'Guard Blue and Amber. For Unlisted, send an Auditor to E2 or two Enforcers to either lift.';
  guide(order, occupied ? seconds(margin - delayed) + ' to clear' : next + '/5 · ' + services[next], pins);
  return false;
}

function assembly(c: Shift) {
  const { sim, engine, state, guide } = c;
  const spire = sim.buildings.find((b) => b.type === 'wonder' && b.team === 0 && b.hp > 0 && (b.wonderStage ?? 0) >= 3);
  if (!spire) {
    guide('Restore the three stages of the Sovereign Spire to resume the vote.', 'Off air', []);
    return false;
  }
  if (!c.visited('E3')) {
    if (engine.getFlag('cargo:dropped')) {
      guide('Pick up the vote roll where the courier fell.', 'Courier lost', []);
      return false;
    }
    let runner = sim.unitById.get(Number(engine.getFlag('cargo:unit')));
    if (!runner) {
      runner = c.crew('C3').find((u) => !u.flying);
      if (runner) {
        attach(sim, runner, 'Vote roll');
        c.say('C3', 'The roll is sealed. Take it to the broadcast court.');
      }
    }
    if (!runner || !c.crew('E3').includes(runner)) {
      if (runner)
        guide('Take the courier carrying the roll to the broadcast court.', 'Roll sealed', [
          ['E3', 'Deliver vote roll'],
        ]);
      else
        guide('Collect the vote roll at the sundial with a ground unit.', 'Vote pending', [
          ['C3', 'Collect vote roll'],
        ]);
      return false;
    }
    detach(sim, runner.id);
    c.visit('E3');
  }
  const power = grid(c) && !spire.poweredOff && (spire.empTimer ?? 0) <= 1.5;
  const done = watch(c, power, (n) => {
    if (!n) {
      spawnCrew(sim, 1, 'A5', ['droid'], 'B4');
      spawnCrew(sim, 1, 'D1', ['dropship'], 'D2');
      c.say('D2', 'A hired barge is approaching the charge hall. Cover the landing with Fusiliers.');
      spawnCrew(sim, 1, 'D1', engine.difficulty === 'hard' ? ['droid', 'droid'] : ['droid'], 'D2');
    } else spawnCrew(sim, 1, 'E4', ['scout'], 'D4');
  });
  const stolen = (['B4', 'D4'] as const).some((at) => !guard(c, at) && c.hostile(at, 12));
  const loss = state.counters['vote:theft'] ?? 0;
  const theft = stolen ? loss + Math.round(c.dt * 1000) : loss;
  if (theft !== loss) engine.setCounter('vote:theft', theft);
  const trays = 3 - Math.floor(theft / 15000);
  if (trays <= 0) engine.setFlag('vote:lost', true);
  if (done) {
    engine.setFlag('aurelia.m7_surviving_trays', trays);
    engine.setFlag('aurelia.m7_broadcast3_cleared', true);
    c.say('E3', 'The last precinct heard the vote.');
    return true;
  }
  guide(
    power
      ? 'Hold both nurseries and the charge hall until the vote is heard.'
      : 'Restore power to the Sovereign Spire. The vote will resume.',
    seconds(45000 - elapsed(c)) + ' · ' + trays + ' trays',
    posts(c)
  );
  return false;
}

function cradles(c: Shift) {
  const { sim, engine, state, guide } = c;
  const anchor = c.crew('C4', 12).some((u) => u.type === 'leviathan');
  const brake = c.crew('E5').some(operationalSapper);
  if (!c.visited('C2')) {
    if (!c.crew('C2').some(operationalSapper)) {
      const active = sim.units.some((u) => !u.dead && u.team === 0 && operationalSapper(u));
      guide(
        active
          ? 'Have a Hostile Auditor file both signatures at the cancellation desk.'
          : 'Train another Hostile Auditor to file the signatures at C2.',
        'Two signatures',
        [['C2', 'Auditor · cancel departure']]
      );
      return false;
    }
    c.visit('C2');
    c.say('C2', 'The clerk has both seals. Keep the cradle on the ground.');
  }
  const done = watch(c, anchor || brake, () => {
    spawnCrew(sim, 1, 'D5', ['scout', 'droid'], 'C4');
    spawnCrew(sim, 1, 'E4', engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout'], 'E2');
  });
  const pulling = !brake && !guard(c, 'E2') && c.hostile('E2', 12);
  const tension = state.counters['cradle:tow'] ?? 0;
  const pulled = Math.max(0, tension + Math.round(c.dt * (pulling ? 1000 : -1000)));
  if (pulled !== tension) engine.setCounter('cradle:tow', pulled);
  if (pulled >= 60000) engine.setFlag('cradle:lost', true);
  if (done) {
    engine.setFlag('aurelia.m8_cradle_saved', true);
    engine.setFlag('aurelia.m8_both_signatures_broadcast', true);
    c.say('E2', 'Departure canceled. The order and June’s photograph are on every terminal.');
    return true;
  }
  const pins = posts(c);
  if (!anchor) pins.push(['E5', 'Auditor · brake winch']);
  guide(
    anchor || brake
      ? 'Hold the main ramp and last cradle against the towing party.'
      : 'Send an Auditor to E5 to brake the winch or hold C4 with a Sovereign Dreadnought. Guard the cradle at E2.',
    pulling ? seconds(60000 - pulled) + ' to stop tow' : seconds(32000 - elapsed(c)) + ' to cancel',
    pins
  );
  return false;
}

export const aureliaWatches: OperationGoals = {
  'aurelia-02:defend-nursery': {
    title: 'Train the first shift and keep both glasshouses warm through two raids.',
    step: nursery,
  },
  'aurelia-05:unload-five-trains': {
    title: 'Evacuate five services and open the luggage lift for Unlisted.',
    step: ringline,
  },
  'aurelia-07:hold-nursery-run': { title: 'Deliver the roll and hold the nursery through the vote.', step: assembly },
  'aurelia-08:protect-cradles': {
    title: 'Cancel the departure and stop the receivers towing the last cradle.',
    step: cradles,
  },
};
