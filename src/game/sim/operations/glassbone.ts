import { SURVEY_GRID_COORDS, type SurveyGridCoord as Coord } from '../../campaign/types.js';
import type { SimUnitState as Unit } from '../../simulation.js';
import { attach } from '../campaignFieldOps.js';
import type { OperationContext as Shift, OperationGoals } from './types.js';

type Marker = readonly [Coord, string];
const node = (u: Unit) => u.type === 'engineer';
const ground = (c: Shift, at: Coord) =>
  c.crew(at).filter((u) => !u.flying && u.boardTargetId == null && !(u.empTimer > 0));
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

// Each rack has independent custody. A lost load returns to the copyist
// under its original receipt, so a bad crossing can never drain the treasury.
const racks = ['gb03:first', 'gb03:second'];
function auction(c: Shift) {
  const { engine: e, sim } = c;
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
  if (lift && pickup && !c.hostile('D1')) {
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
    ['D1', 'Intercept'],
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

// A printable strip lasts one circuit. The west crew opens the fence for
// the contact exposure. Once printed, they can leave their post to escort it.
const print = 'gb04:print';
const exposure = 'gb04:exposure';
const circuit = 'gb04:circuit';
function records(c: Shift) {
  const { engine: e, dt, state } = c;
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
  if (tech && crew && !c.hostile('D3')) {
    progress += Math.round(dt * 1000);
    e.setCounter(exposure, progress);
    if (progress >= 12000) {
      assign(c, print, tech, 'Contact print');
      e.setCounter(circuit, sideJobDone(c) ? 75000 : 55000);
      c.visit('D3');
      c.say('D3', 'The print is dry. Clear the tracks before the train comes round.');
    }
  }
  const markers: Marker[] = [['D3', tech ? 'Keep Records clear' : 'Dock Gyro-Node']];
  if (!crew) markers.push(['B4', 'Lift fence']);
  c.guide(
    crew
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
    u.category === 'vehicle' && !branches.some(([at]) => e.getFlag(witnessKey(at)) === u.id);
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
    const cut = crew.some(node) || crew.length >= 2;
    const car = ground(c, a).find(available) ?? ground(c, b).find(available);
    if (cut && car && !c.hostile(at)) {
      assign(c, key, car, color + ' witness');
      travelling++;
      c.say(at, color + ' disconnected. Take its witness to the receiving door.');
    } else {
      const interest = Number(!!car) + Number(crew.length > 0) * 2;
      if (interest <= priority) continue;
      priority = interest;
      options.length = 0;
      options.push([at, color + (cut ? ' crew' : ' switch')], [a, color + ' caller'], [b, color + ' caller']);
    }
  }
  if (saved === 3) return true;
  const metric = saved + '/3 witnesses';
  if (travelling) options.unshift(['A5', 'Deliver witnesses']);
  c.guide(
    travelling
      ? 'Bring marked witnesses to A5. Other cars can still collect callers.'
      : 'Pair a Gyro-Node or two units at a switch with a vehicle at either matching caller.',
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
function signalBoxes(c: Shift) {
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
  if (!markers.length) {
    for (const [at] of signals) c.visit(at);
    return true;
  }
  c.guide(
    'Hold all three signals at once. Each needs a Gyro-Node or two droids on foot.',
    3 - markers.length + '/3 held',
    markers
  );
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
  const first = lit(a, left),
    second = lit(b, right);
  if (first && second) {
    c.visit(left);
    c.visit(right);
    c.say(
      right,
      upper ? 'Both upper flights lit. The circuit holds.' : 'All four flights lit. Pell can reach the freight office.'
    );
    return !upper;
  }
  c.guide(
    'Put a Gyro-Node at one lamp. Send Pell, her Street Eye or a second Node to the other.',
    upper ? '0/4 lights' : '2/4 lights',
    [
      [left, first ? 'Hold lamp' : 'Connect lamp'],
      [right, second ? 'Hold lamp' : 'Connect lamp'],
    ]
  );
  return false;
}

function freightOffice(c: Shift) {
  const guest = pell(c);
  if (!guest) return false;
  const office = ground(c, 'C3');
  const tech = office.some(node);
  if (tech && office.includes(guest)) {
    c.visit('C3');
    c.say('C3', 'The last door is open. Pell goes in alone.');
    return true;
  }
  c.guide(
    tech
      ? 'Keep the Gyro-Node at the office and bring Pell through the door.'
      : 'Escort Pell to the freight office with a Gyro-Node. Both must be inside.',
    Number(tech) + Number(office.includes(guest)) + '/2 inside',
    [['C3', tech ? 'Bring Pell' : 'Dock Gyro-Node']]
  );
  return false;
}

export const glassboneGoals: OperationGoals = {
  'glassbone-03:recover-two-rib-loads': { title: 'Bring two rib racks to the hospital', step: auction },
  'glassbone-04:dock-node-records': { title: 'Print the archive slip and clear the tracks', step: records },
  'glassbone-05:isolate-branches': { title: 'Rescue a witness from each branch', step: isolate },
  'glassbone-06:trace-submerged-eyes': { title: 'Read the three drowned street eyes', step: soundings },
  'glassbone-07:capture-signal-boxes': { title: 'Divert the recovery train', step: signalBoxes },
  'glassbone-08:restore-stair-lights': { title: 'Light both stair circuits', step: stairLights },
  'glassbone-08:open-freight-office': { title: 'Open the freight office with Pell', step: freightOffice },
};
