import { TILE_SIZE } from '../../../engine/math.js';
import { SURVEY_GRID_COORDS, type SurveyGridCoord as Coord } from '../../campaign/types.js';
import type { SimUnitState as Unit } from '../../simulation.js';
import { attach, cargoStop, detach } from '../campaignFieldOps.js';
import { WATCHES } from '../../campaign/runtime/fieldRules.js';
import { spawnCrew, spawnDetachmentFormation } from './encounter.js';
import { dock, setRailRoute, train } from './rail.js';
import { glassboneDeliveries, ground } from './glassboneDelivery.js';
import type { Field, OperationContext as Shift, OperationGoals } from './types.js';

type Marker = readonly [Coord, string];
const node = (u: Unit) => u.type === 'engineer';
const sideJobDone = (c: Shift) => Object.values(c.state.sideJobs).some((s) => s.status === 'completed');

function operator(c: Shift, key: string) {
  const u = c.sim.unitById.get(Number(c.engine.getFlag(key)));
  return u && u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy ? u : undefined;
}

// Give the real courier a visible label for the duration of its assignment.
// Store the original callsign in the mission snapshot, including across a retry.
function assign(c: Shift, key: string, unit: Unit, label: string, parcel = true) {
  const id = 'campaign:named_unit:' + unit.id;
  c.engine.setFlag(key, unit.id);
  c.engine.setFlag(key + ':name', String(c.engine.getFlag(id) ?? ''));
  c.engine.setFlag(id, label.toUpperCase());
  if (parcel) c.engine.setAttachedParcel('carrier_' + unit.id, label);
}

function release(c: Shift, key: string) {
  const id = c.engine.getFlag(key);
  if (id) {
    c.engine.setAttachedParcel('carrier_' + id, null);
    c.engine.setFlag('campaign:named_unit:' + id, String(c.engine.getFlag(key + ':name') ?? ''));
    c.engine.setFlag(key, 0);
  }
}

export function glassboneSetup(sim: Field) {
  const e = sim.campaignRuntime!;
  switch (e.scenarioId) {
    case 'glassbone-01':
      if (e.difficulty !== 'gentle') {
        // The eastern curb is outside the bikes' automatic pursuit radius
        // at the ramen sign. They can stop there without chasing a marshal.
        if (!sim.teams[1]) break;
        const stop = sim.map.campaign.cells.C2.worldCenter;
        const marshals = spawnDetachmentFormation(sim, 1, ['engineer', 'engineer'], stop.x + 6, stop.z, 0, {
          holdPosition: true,
        });
        for (const [index, marshal] of marshals.entries()) e.setFlag('gb01:marshal:' + index, marshal.id);
      }
      break;
    case 'glassbone-04':
    case 'glassbone-07':
      setRailRoute(sim);
      break;
    case 'glassbone-05':
      spawnCrew(sim, 1, 'A1', ['droid', 'droid']);
      spawnCrew(sim, 1, 'D1', ['scout']);
      spawnCrew(sim, 1, 'E5', ['droid']);
      break;
    case 'glassbone-09':
      for (const bolt of ['B3', 'C3', 'D3'] as const) spawnCrew(sim, 1, bolt, ['droid']);
      if (e.difficulty === 'hard') spawnCrew(sim, 1, 'D2', ['scout']);
      break;
  }
}

// Stopping both bikes beneath the ramen sign passes the packet once.
// Driving through on a longer order, or idling after a save, cannot swap it back.
function exchange(c: Shift, courier: Unit) {
  const pair = ground(c, 'B2').filter((u) => u.type === 'scout' && u.state === 'IDLE');
  const spare = pair.find((u) => u !== courier);
  const key = 'gb01:exchange';
  const elapsed = c.state.counters[key] ?? 0;
  if (!spare || !pair.includes(courier)) {
    if (elapsed) c.engine.setCounter(key, 0);
    return;
  }
  if (elapsed >= 2000) return;
  const time = elapsed + Math.round(c.dt * 1000);
  c.engine.setCounter(key, time);
  if (time >= 2000) {
    detach(c.sim, courier.id);
    attach(c.sim, spare, 'Medicine');
    c.say('B2', 'Packet transferred. The other bike has the seal.');
  }
}

// A moving carrier at Old Stop draws a seal check. The ambulance
// lane bypasses both unarmed marshals. They cannot inspect a spare bike.
function nightIntake(c: Shift) {
  const { sim, engine: e, state } = c;
  const key = 'gb01:inspection';
  const courier = operator(c, 'cargo:unit');
  const remaining = state.counters[key];
  let check = Math.max(0, (remaining ?? 0) - Math.round(c.dt * 1000));
  if (
    remaining === undefined &&
    courier &&
    courier.state !== 'IDLE' &&
    [0, 1].some((index) => {
      const marshal = sim.unitById.get(Number(e.getFlag('gb01:marshal:' + index)));
      return marshal && !marshal.dead && marshal.hp > 0 && Math.hypot(marshal.x - courier.x, marshal.z - courier.z) < 9;
    })
  ) {
    check = 12000;
    c.say('C2', 'District marshals are checking the seal. The night clerk will wait twelve seconds.');
  }
  if (check || remaining > 0) e.setCounter(key, check);
  const seconds = Math.max(0, 150 - Math.floor((state.counters['gb:lamp_ms'] ?? 0) / 1000));
  const lamps = Math.ceil(seconds / 30) + '/5 · ' + seconds + 's';
  if (e.getFlag('cargo:dropped')) {
    c.guide('Recover the medicine from the street.', lamps, []);
    return false;
  }
  if (courier) exchange(c, courier);
  const both = operator(c, 'bike:blue') && operator(c, 'bike:yellow');
  c.guide(
    check
      ? 'Bring the medicine to the intake. Seal check ends in ' + Math.ceil(check / 1000) + 's.'
      : both
        ? 'Take the medicine to the night intake. Park both bikes at B2 for two seconds to swap carriers.'
        : 'Bring the medicine to the night intake.',
    lamps,
    [['D1', 'Night intake']]
  );
  return !check && cargoStop(sim, state, c.def, ['D1'], c.dt);
}

function pharmacies(c: Shift) {
  const { sim, engine: e, state } = c;
  const watch = WATCHES['glassbone-02'];
  const markers: Marker[] = [];
  const staffed: Coord[] = [];
  for (const at of watch.posts) {
    const staff = ground(c, at).filter((u) => u.type === 'droid').length;
    const contested = staff > 0 && c.hostile(at, 14);
    const open = staff >= 2 && !contested;
    if (open) staffed.push(at);
    const key = 'guard:' + at;
    if (open !== Boolean(state.flags[key])) e.setFlag(key, open);
    markers.push([at, open ? 'Open' : contested ? 'Clear collectors' : staff ? 'One more Skimmer' : 'Two Skimmers']);
  }
  const key = 'hold_ms:' + c.def.id;
  const previous = state.counters[key] ?? 0;
  const running = staffed.length >= watch.needed;
  const elapsed = previous + (running ? Math.round(c.dt * 1000) : 0);
  if (state.counters['watch:staffed'] !== staffed.length) e.setCounter('watch:staffed', staffed.length);
  if (running) {
    e.setCounter(key, elapsed);
    for (const [i, at] of watch.raids.entries()) {
      if (previous >= at * 1000 || elapsed < at * 1000) continue;
      const post = staffed[i % staffed.length];
      const wave =
        i && e.difficulty === 'hard' ? ['scout', 'droid'] : e.difficulty === 'gentle' ? ['droid'] : ['droid', 'droid'];
      spawnCrew(sim, 1, i ? 'E4' : 'E2', wave, post);
      c.say(post, 'Index sent collectors. Keep the counter open.');
    }
  }
  c.guide(
    running
      ? 'Keep two Shard Skimmers at each open counter until dawn.'
      : 'Train Shard Skimmers. Leave a pair at each of two pharmacies. The bike carries messages.',
    running ? Math.ceil(watch.seconds - elapsed / 1000) + 's to dawn' : staffed.length + '/2 open',
    markers
  );
  return running && elapsed >= watch.seconds * 1000;
}

function doctrine(c: Shift) {
  const { sim, engine } = c;
  const lab = sim.buildings.some(
    (b) => b.team === 0 && b.type === 'tech' && b.hp > 0 && b.buildProgress >= 1 && !b.poweredOff
  );
  const choice = sim.strategy.getDoctrineBonuses?.(0)?.doctrineId;
  if (lab && choice) {
    engine.setFlag('glassbone.m5.doctrine', choice);
    c.say('C3', 'The lab is listening. Bring a witness back from each line.');
    return true;
  }
  c.guide(
    lab
      ? 'Choose Phantom Raiders or Prism Capacitor Grid at the lab.'
      : 'Bring the Refraction Synthesis Lab online at Dispatch.',
    '',
    [['C3', lab ? 'Choose doctrine' : 'Build lab']]
  );
  return false;
}

// Each rack has independent custody. A lost load returns to the copyist
// under its original receipt, so a bad crossing can never drain the treasury.
const racks = ['gb03:first', 'gb03:second'];
function auction(c: Shift) {
  const { engine: e, sim } = c;
  if (!e.getFlag('gb03:convoy')) {
    e.setFlag('gb03:convoy', true);
    const escort = spawnCrew(sim, 1, 'E3', e.difficulty === 'hard' ? ['tank', 'droid'] : ['scout', 'droid'], 'D1');
    for (const [i, u] of escort.entries()) e.setFlag('gb03:escort:' + i, u.id);
    c.say('D1', 'Index is sending an escort to the sale station. Intercept the racks there or register a bid.');
  }
  const siding = ground(c, 'B1');
  const team = sim.teams[0];
  const loaded = (u: Unit) => racks.some((key) => e.getFlag(key) === u.id);
  for (const key of racks) {
    if (!e.getFlag(key)) continue;
    const courier = operator(c, key);
    if (!courier) {
      release(c, key);
      e.setFlag(key + ':receipt', true);
      c.say('A3', 'The copyist has the receipt. Any courier can collect the replacement.');
    } else if (siding.includes(courier)) {
      release(c, key);
      e.setFlag(key + ':home', true);
      c.say('B1', 'The ward has signed for a rack.');
    }
  }
  const done = racks.filter((key) => e.getFlag(key + ':home')).length;
  if (done === 2) {
    release(c, 'gb03:bidder');
    return true;
  }
  const free = racks.filter((key) => !e.getFlag(key + ':home') && !e.getFlag(key));
  const metric = done + '/2 at hospital';
  if (!free.length) {
    c.guide('Bring the marked racks to the hospital siding.', metric, [['B1', 'Unload racks']]);
    return false;
  }

  const collect = (key: string, u: Unit, at: Coord) => {
    if (e.getFlag('gb03:bidder') === u.id) release(c, 'gb03:bidder');
    assign(c, key, u, 'Rib rack');
    c.visit(at);
    c.say(at, 'Rack aboard. The hospital takes deliveries at B1.');
  };
  const replacement = free.find((key) => e.getFlag(key + ':receipt'));
  if (replacement) {
    const runner = ground(c, 'A3').find((u) => !loaded(u));
    if (runner) collect(replacement, runner, 'A3');
    c.guide('Collect the insured rack at the copyist and take it to B1.', metric, [
      ['A3', 'Replacement rack'],
      ['B1', 'Hospital'],
    ]);
    return false;
  }

  // One post blocks the freight lift while a different crew intercepts the
  // outbound racks. A single remaining courier can always bid instead.
  const lift = ground(c, 'C1').length && !c.hostile('C1');
  const pickup = ground(c, 'D1').find((u) => !loaded(u));
  const inbound = [0, 1].some((i) => {
    const u = sim.unitById.get(Number(e.getFlag('gb03:escort:' + i)));
    return u && u.hp > 0 && !u.dead && u.team === 1 && u.state !== 'IDLE' && u.moveGoal;
  });
  if (lift && pickup && !inbound && !c.hostile('D1')) {
    collect(free[0], pickup, 'D1');
    return false;
  }
  let bidder = operator(c, 'gb03:bidder');
  if (!bidder) {
    bidder = ground(c, 'C3').find((u) => !loaded(u) && u.state === 'IDLE');
    if (bidder) {
      assign(c, 'gb03:bidder', bidder, 'Bidder', false);
      c.say('C3', 'Bidder registered. Bank takes 900 Vitrix. Customs takes 220 Alloy.');
    }
  }
  const markers: Marker[] = [
    ['C1', 'Block lift'],
    ['D1', pickup ? 'Clear escorts' : 'Intercept'],
  ];
  let text = 'Park a bidder at C3 or hold C1 while another courier takes a rack at D1.';
  if (bidder) {
    // Passing through a counter on a longer move cannot spend the player's funds.
    const bank = ground(c, 'B3').includes(bidder);
    const customs = ground(c, 'D3').includes(bidder);
    const account = bank ? 'credits' : 'alloy';
    const price = bank ? 900 : 220;
    const enough = team[account] >= price;
    if ((bank || customs) && bidder.state === 'IDLE' && enough) {
      team[account] -= price;
      collect(free[0], bidder, bank ? 'B3' : 'D3');
      return false;
    }
    markers.unshift(['B3', '900 Vitrix'], ['D3', '220 Alloy']);
    text =
      (bank || customs) && !enough
        ? 'Short of funds. Try the other counter or split crews between C1 and D1.'
        : 'Park the bidder at B3 for 900 Vitrix or D3 for 220 Alloy. C1 and D1 can intercept for free.';
  } else markers.unshift(['C3', 'Register bidder']);
  if (free.length + done < 2) markers.unshift(['B1', 'Unload rack']);
  c.guide(text, metric, markers);
  return false;
}

function findArchive(c: Shift) {
  if (!train(c)) return false;
  const { sim, engine } = c;
  const radar = sim.buildings.some(
    (b) => b.team === 0 && b.type === 'radar' && b.hp > 0 && b.buildProgress >= 1 && !b.poweredOff
  );
  if (!radar) {
    c.guide('Bring a Telemetry Needle-Spire online to pick out the archive car.', '', [['A1', 'Build radar']]);
    return false;
  }
  const office = sim.map.campaign.cells.D3.worldCenter;
  const scan = sim.reconZones.some(
    (area) =>
      area.team === 0 &&
      area.life > 0 &&
      Math.hypot(area.x - office.x, area.z - office.z) <= TILE_SIZE * area.radiusTiles
  );
  // After a missed sweep a parked bike can read the same stamp from the bend.
  const cooldown = Math.ceil(sim.teams[0].powerCooldowns.recon_sweep);
  const bike = cooldown > 0 && c.crew('E3').some((u) => u.type === 'scout' && u.state === 'IDLE' && !u.empTimer);
  if (scan || bike) {
    engine.setFlag('gb04:source', scan ? 'scan' : 'bike');
    c.visit('D3');
    c.say('D3', 'A broken circle on the glass. Records can hold that car for a print.');
    return true;
  }
  if (cooldown > 0)
    c.guide(
      'Park a Delta-Bike at the north bend or scan Records again when the spire recharges.',
      cooldown + 's to scan',
      [
        ['E3', 'Station bike'],
        ['D3', 'Scan Records'],
      ]
    );
  else
    c.guide('Sweep Records with Optical Refraction Scan to identify the archive car.', 'Spire online', [
      ['D3', 'Scan Records'],
    ]);
  return false;
}

// A printable strip lasts one circuit. The west crew opens the fence for
// the contact exposure. Once printed, they can leave their post to escort it.
const print = 'gb04:print';
const exposure = 'gb04:exposure';
const circuit = 'gb04:circuit';
function records(c: Shift) {
  const { engine: e, dt, state } = c;
  const service = train(c);
  if (!service) return false;
  const inside = ground(c, 'D3'),
    west = ground(c, 'B4');
  const sheet = operator(c, print);
  if (e.getFlag(print)) {
    const remaining = (state.counters[circuit] ?? 0) - Math.round(dt * 1000);
    if (!sheet || remaining <= 0) {
      release(c, print);
      e.setCounter(exposure, 0);
      c.say(
        'D3',
        sheet
          ? 'The confirming lap voided the print. The next pass is ours.'
          : 'Print lost. Send another Gyro-Node to Records.'
      );
      return false;
    }
    // Dispatch holds the train at West stop until the return leg is due.
    // The projectionist extends the same stop rather than adding a phantom lap.
    if (remaining > 14000) dock(c, service, 'C5');
    e.setCounter(circuit, remaining);
    if (!c.crew('D3').some((u) => !u.flying) && (west.includes(sheet) || ground(c, 'B5').includes(sheet))) {
      c.visit(west.includes(sheet) ? 'B4' : 'B5');
      release(c, print);
      c.say('B4', 'Contact print clear. Thirty-one kilos, going down.');
      return true;
    }
    const markers: Marker[] = [
      ['B4', 'West gap'],
      ['B5', 'Conveyor'],
    ];
    if (inside.length) markers.push(['D3', 'Clear tracks']);
    c.guide(
      'Withdraw everyone from Records. Get the marked Gyro-Node to B4 or B5 before the train returns.',
      Math.ceil(remaining / 1000) + 's to next lap',
      markers
    );
    return false;
  }
  const tech = inside.find(node);
  const crew = !!west.length || sideJobDone(c);
  let progress = state.counters[exposure] ?? 0;
  const ready = tech && crew && !c.hostile('D3');
  const alongside = ready && dock(c, service, 'D3');
  if (progress && !alongside) {
    progress = 0;
    e.setCounter(exposure, 0);
  }
  if (alongside) {
    progress += Math.round(dt * 1000);
    e.setCounter(exposure, progress);
    if (progress >= 12000) {
      assign(c, print, tech, 'Contact print');
      if (!e.getFlag('gb04:pursuit')) {
        spawnCrew(c.sim, 1, 'E2', ['scout'], 'D3');
        e.setFlag('gb04:pursuit', true);
      }
      e.setCounter(circuit, sideJobDone(c) ? 75000 : 55000);
      c.visit('D3');
      c.say('D3', 'The print is dry. Clear the tracks before the train comes round.');
    }
  }
  const markers: Marker[] = [['D3', tech ? 'Keep Records clear' : 'Dock Gyro-Node']];
  if (!crew) markers.push(['B4', 'Lift fence']);
  c.guide(
    ready && !alongside
      ? 'Keep the Gyro-Node in Records until the archive car comes round.'
      : crew
        ? 'Hold a Gyro-Node inside Records for the contact print.'
        : 'Train a Gyro-Node for Records. A second crew at B4 or a Ghost Railway ticket opens the fence.',
    Math.floor(progress / 1000) + '/12s contact',
    markers
  );
  return false;
}

const branches = [
  ['B2', 'Violet', 'A2', 'A1'],
  ['D2', 'Gold', 'C1', 'E2'],
  ['E3', 'Silver', 'E4', 'E5'],
] as const;
const witnessKey = (coord: Coord) => 'gb05:witness:' + coord;

// Each line has two possible callers. Save one voice before disconnecting
// the branch. A vehicle carrying testimony cannot answer two lines at once.
function isolate(c: Shift) {
  const { engine: e } = c;
  const door = ground(c, 'A5');
  const available = (u: Unit) =>
    u.category === 'vehicle' && u.state === 'IDLE' && !branches.some(([at]) => e.getFlag(witnessKey(at)) === u.id);
  const options: Marker[] = [];
  let priority = -1;
  let saved = 0,
    travelling = 0;
  for (const [at, color, a, b] of branches) {
    const key = witnessKey(at);
    if (c.visited(at)) {
      saved++;
      continue;
    }
    const courier = operator(c, key);
    if (courier) {
      if (door.includes(courier)) {
        release(c, key);
        c.visit(at);
        saved++;
        c.say('A5', color + ' heard at dispatch. The courier can answer another call.');
      } else travelling++;
      continue;
    }
    if (e.getFlag(key)) {
      release(c, key);
      c.say(at, color + ' lost contact. A second caller is still on the line.');
    }
    const crew = ground(c, at);
    const blocked = crew.length > 0 && c.hostile(at);
    const manual = !blocked && crew.filter((u) => u.weapon).length >= 2;
    const timer = key + ':manual';
    const previous = c.state.counters[timer] ?? 0;
    const ms = manual ? Math.min(15000, previous + Math.round(c.dt * 1000)) : 0;
    if (ms !== previous) e.setCounter(timer, ms);
    const cut = !blocked && (crew.some(node) || ms >= 15000);
    const car = [a, b].flatMap((spot) => {
      const arrivals = ground(c, spot).filter(available);
      return arrivals.length && !c.hostile(spot) ? arrivals : [];
    })[0];
    if (cut && car) {
      assign(c, key, car, color + ' witness');
      travelling++;
      c.say(at, color + ' disconnected. Take its witness to the receiving door.');
    } else {
      const interest = Number(!!car) + Number(crew.length > 0) * 2;
      if (interest <= priority) continue;
      priority = interest;
      options.length = 0;
      const label = blocked
        ? 'Clear switch'
        : manual && !cut
          ? Math.ceil((15000 - ms) / 1000) + 's to cut'
          : color + (cut ? ' crew' : ' switch');
      options.push([at, label], [a, color + ' caller'], [b, color + ' caller']);
    }
  }
  if (saved === 3) return true;
  const metric = saved + '/3 witnesses';
  if (travelling) options.unshift(['A5', 'Deliver witnesses']);
  c.guide(
    travelling
      ? 'Bring marked witnesses to A5. Other cars can still collect callers.'
      : 'Park a vehicle at either caller. Hold the switch with a Gyro-Node or two armed units for 15s.',
    metric,
    options
  );
  return false;
}

// The water shows two identical doors. A separate observer casts a shadow
// across each pair so the Dart can read the mark. The diver's contact sheet
// identifies the counterfeits on its own.
const eyes = [
  ['B5', 'B4', 'Front gardens'],
  ['C3', 'C4', 'Corner shop'],
  ['E2', 'D2', 'Hot bath'],
] as const;
function soundings(c: Shift) {
  const index = eyes.findIndex(([post]) => !c.visited(post));
  if (index === -1) return true;
  const [post, eye, address] = eyes[index];
  const dart = ground(c, eye).find((u) => u.type === 'skimmer');
  const film = sideJobDone(c);
  const observer = ground(c, post).length > 0;
  if (dart && (observer || film)) {
    c.visit(post);
    c.say(
      eye,
      address +
        ' confirmed. ' +
        ['Weeds in the paint.', 'Look behind the shop window.', 'The score runs under the rail.'][index]
    );
    if (index === eyes.length - 1) {
      attach(c.sim, dart, 'Pell');
      return true;
    }
    return false;
  }
  const markers: Marker[] = [[eye, 'Sound with Dart']];
  if (!film) markers.push([post, observer ? 'Keep watch' : 'Station observer']);
  const hull = c.sim.units.some((u) => u.team === 0 && u.type === 'skimmer' && u.hp > 0 && !u.dead && !u.isDecoy);
  c.guide(
    !hull
      ? 'Launch a replacement Refraction Dart from the Gull-Wing Hangar.'
      : film
        ? 'Use the diver’s print to read the eye with a Refraction Dart.'
        : 'Station a ground unit at ' + post + ' while a Refraction Dart reads the eye at ' + eye + '.',
    index + '/3 eyes',
    markers
  );
  return false;
}

// The switches spring back when abandoned. One specialist can work a
// signal alone. Two infantry can work its handles manually, freeing the Node.
const signals = [
  ['B4', 'South'],
  ['E2', 'East'],
  ['B1', 'High'],
] as const;
function missingSignals(c: Shift) {
  const markers: Marker[] = [];
  for (const [at, name] of signals) {
    const foot = ground(c, at).filter((u) => u.category === 'droid');
    const contested = foot.length > 0 && c.hostile(at);
    const held = !contested && (foot.some(node) || foot.length >= 2);
    const key = 'gb07:signal:' + at;
    if (held !== !!c.engine.getFlag(key)) {
      c.engine.setFlag(key, held);
      c.say(at, name + ' signal ' + (held ? 'set. Keep the crew in place.' : 'released. The line is straight again.'));
    }
    if (!held) markers.push([at, contested ? 'Clear signal' : foot.length ? 'One more droid' : name + ' signal']);
  }
  return markers;
}
function signalBoxes(c: Shift) {
  if (!train(c)) return false;
  const markers = missingSignals(c);
  if (!markers.length) {
    for (const [at] of signals) c.visit(at);
    spawnCrew(c.sim, 1, 'E5', c.engine.difficulty === 'gentle' ? ['droid'] : ['droid', 'rocket'], 'C3');
    c.say('C3', 'Index sent a platoon from the company yard. Secure the turntable. Keep fire off the train.');
    return true;
  }
  c.guide(
    'Hold all three signals at once. Each needs a Gyro-Node or two droids on foot.',
    3 - markers.length + '/3 held',
    markers
  );
  return false;
}

function turntable(c: Shift) {
  const service = train(c);
  if (!service) return false;
  const { engine: e, state } = c;
  if (!c.visited('C2')) {
    const key = 'hold_ms:' + c.def.id;
    const missing = missingSignals(c);
    const held = !missing.length && ground(c, 'C3').length > 0 && !c.hostile('C3');
    const before = state.counters[key] ?? 0;
    const elapsed = held ? Math.min(20000, before + Math.round(c.dt * 1000)) : 0;
    if (elapsed !== before) e.setCounter(key, elapsed);
    const remaining = (state.counters['gb07:time'] ?? 180000) - Math.round(c.dt * 1000);
    e.setCounter('gb07:time', remaining);
    if (elapsed < 20000) {
      if (remaining <= 0) e.setFlag('gb07:departed', true);
      c.guide(
        missing.length
          ? 'Restore each signal with a Gyro-Node or two droids. Keep them there until the train stops.'
          : 'Keep the three signals set. Hold the turntable clear for twenty seconds.',
        Math.floor(elapsed / 1000) + '/20s · ' + Math.ceil(remaining / 1000) + 's left',
        [...missing, ['C3', 'Hold turntable']]
      );
      return false;
    }
    if (!dock(c, service, 'C2')) {
      c.guide('Keep the turntable clear until the rear car reaches the wash siding.', 'Train diverted', [
        ['C3', 'Hold turntable'],
        ['C2', 'Wash siding'],
      ]);
      return false;
    }
    c.visit('C3');
    c.visit('C2');
    c.say('C2', 'The brushes have stopped. Send a Gyro-Node into the black car.');
  }
  dock(c, service, 'C2');
  const tech = ground(c, 'C2').some(node);
  if (tech && !c.hostile('C2')) {
    c.say(
      'C2',
      e.getFlag('glassbone.m2.rill_released')
        ? 'Rill knows the seal. The message is for Pell.'
        : 'The runners vouch for the clerk. The message is for Pell.'
    );
    return true;
  }
  c.guide('Keep the rear car intact. Bring a Gyro-Node to the wash siding to read the seal.', 'Train stopped', [
    ['C2', tech ? 'Clear siding' : 'Board rear car'],
  ]);
  return false;
}

// The real inspection chassis changes ID after field repair. Its Legend
// owns the wreck position and eight-second repair, never the old unit tag.
function pell(c: Shift) {
  const { engine: e, sim } = c;
  const nodes = sim.units.some(
    (u) =>
      u.team === 0 && !u.isDecoy && !u.dead && u.hp > 0 && (node(u) || u.passengers?.some((p) => p.type === 'engineer'))
  );
  if (!nodes) {
    e.setFlag('campaign:all_friendly_lost', true);
    return;
  }
  const legend = sim.legends.get(0);
  if (!legend) return;
  const actor = sim.legends.unit(legend.id);
  if (!actor || actor.dead || actor.hp <= 0 || actor.team !== 0) {
    const distance = (at: Coord) => {
      const p = sim.map.campaign.cells[at].worldCenter;
      return Math.hypot(p.x - legend.x, p.z - legend.z);
    };
    const near = SURVEY_GRID_COORDS.reduce((a, b) => (distance(a) < distance(b) ? a : b));
    c.guide(
      'Bring a Gyro-Node beside Pell’s disabled chassis and stay for repairs.',
      Math.floor(legend.repair) + '/8s repair',
      [[near, 'Pell down']]
    );
    return;
  }
  if (e.getFlag('legend:inspection') !== actor.id) {
    e.setFlag('legend:inspection', actor.id);
    e.setFlag('campaign:named_unit:' + actor.id, 'PELL');
  }
  return actor;
}

// Each pair is one circuit. A lone surviving Node can still finish with
// Pell working the other lamp. Two Nodes let her stay behind cover.
function stairLights(c: Shift) {
  const guest = pell(c);
  if (!guest) return false;
  const upper = !c.visited('B2') || !c.visited('D2');
  const [left, right]: [Coord, Coord] = upper ? ['B2', 'D2'] : ['B4', 'D4'];
  // Only Pell's installed Street Eye can reflect a lamp. Moving echoes
  // from False Delivery cannot turn the switches or replace the engineer.
  const mirror = c.sim.legends.unit(c.sim.legends.get(0)!.sensor);
  const reflected = (at: Coord) => {
    const p = c.sim.map.campaign.cells[at].worldCenter;
    return !!mirror && mirror.hp > 0 && !mirror.dead && Math.hypot(mirror.x - p.x, mirror.z - p.z) <= 10.5;
  };
  const a = ground(c, left),
    b = ground(c, right);
  const wired = a.some(node) || b.some(node);
  const lit = (crew: Unit[], at: Coord) => crew.some(node) || (wired && (crew.includes(guest) || reflected(at)));
  const guarded = b.length && c.hostile(right, 12);
  const first = lit(a, left),
    second = !guarded && lit(b, right);
  if (first && second) {
    c.visit(left);
    c.visit(right);
    if (upper)
      spawnCrew(
        c.sim,
        1,
        'E4',
        c.engine.difficulty === 'hard' ? ['droid', 'droid', 'droid', 'droid'] : ['droid', 'droid'],
        'D4'
      );
    c.say(
      right,
      upper ? 'Both upper flights lit. The circuit holds.' : 'All four flights lit. Pell can reach the freight office.'
    );
    return !upper;
  }
  c.guide(
    guarded
      ? 'Clear the claim guards from the landing before connecting both lamps.'
      : 'Put a Gyro-Node at one lamp. Send Pell, her Street Eyes mirror or a second Node to the other.',
    upper ? '0/4 lights' : '2/4 lights',
    [
      [left, first ? 'Hold lamp' : 'Connect lamp'],
      [right, guarded ? 'Clear guards' : second ? 'Hold lamp' : 'Connect lamp'],
    ]
  );
  return false;
}

function freightOffice(c: Shift) {
  const guest = pell(c);
  if (!guest) return false;
  const office = ground(c, 'C3');
  const tech = office.some(node);
  const together = tech && office.includes(guest);
  if (together && !c.hostile('C3')) {
    c.visit('C3');
    c.say('C3', 'The last door is open. Pell goes in alone.');
    return true;
  }
  c.guide(
    together
      ? 'Drive the guards out of the freight office.'
      : tech
        ? 'Keep the Gyro-Node at the office and bring Pell through the door.'
        : 'Escort Pell to the freight office with a Gyro-Node. Both must be inside.',
    Number(tech) + Number(office.includes(guest)) + '/2 inside',
    [['C3', together ? 'Clear guards' : tech ? 'Bring Pell' : 'Dock Gyro-Node']]
  );
  return false;
}

export const glassboneGoals: OperationGoals = {
  ...glassboneDeliveries,
  'glassbone-01:deliver-medicine': { title: 'Deliver the medicine to the night intake', step: nightIntake },
  'glassbone-02:keep-pharmacies-open': { title: 'Staff two pharmacies with pairs of Shard Skimmers', step: pharmacies },
  'glassbone-04:scan-archive-car': { title: 'Build a Telemetry Needle-Spire and scan Records', step: findArchive },
  'glassbone-05:lab-and-doctrine': { title: 'Open the lab and choose a doctrine', step: doctrine },
  'glassbone-07:stop-black-car': { title: 'Hold the turntable and board the black car', step: turntable },
  'glassbone-03:recover-two-rib-loads': { title: 'Bring two rib racks to the hospital', step: auction },
  'glassbone-04:dock-node-records': { title: 'Print the archive slip and clear the tracks', step: records },
  'glassbone-05:isolate-branches': { title: 'Rescue a witness from each branch', step: isolate },
  'glassbone-06:trace-submerged-eyes': { title: 'Read the three drowned street eyes', step: soundings },
  'glassbone-07:capture-signal-boxes': { title: 'Divert the recovery train', step: signalBoxes },
  'glassbone-08:restore-stair-lights': { title: 'Light both stair circuits', step: stairLights },
  'glassbone-08:open-freight-office': { title: 'Open the freight office with Pell', step: freightOffice },
};
