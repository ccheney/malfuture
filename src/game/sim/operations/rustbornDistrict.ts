import type { SimBuildingState, SimUnitState } from '../../simulation.js';
import { placeObjective, spawnCrew } from './encounter.js';
import { driver, near, nameDriver, type Marker } from './rustbornRoad.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

const complete = (b: SimBuildingState) => b.team === 0 && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !b.packing;
const train = (u: SimUnitState) => u.team === 0 && !u.dead && u.hp > 0 && u.type === 'mcv' && !u.packedBuildingType;
const yardKey = 'rb05:original';

export function leasedLab(sim: Field) {
  const yard = sim.buildings.find((b) => b.type === 'yard' && complete(b));
  if (!yard) return;
  sim.campaignRuntime!.setFlag(yardKey, yard.id);
  // The lease supplies the first lab at camp. The expedition pays
  // for the permanent one at the oasis from its own starting stock.
  placeObjective(sim, 0, 'tech', 'A3');
}

// A Yard and its packed chassis have separate IDs. Keep custody across
// their actual transitions, even on a checkpoint between the two moves.
// Factory and Barracks trailers also use MCV models and never qualify.
function convoyYard({ sim, state, engine }: OperationContext) {
  const id = Number(state.flags[yardKey] ?? 0);
  let yard = sim.buildings.find((b) => b.team === 0 && b.type === 'yard' && b.hp > 0 && (!id || b.id === id));
  let rig = sim.units.find((u) => train(u) && u.id === id);
  if (!yard && !rig) {
    const x = Number(state.flags['rb05:x']),
      z = Number(state.flags['rb05:z']);
    if (state.flags['rb05:packed']) {
      yard = sim.buildings.find(
        (b) =>
          b.team === 0 &&
          b.type === 'yard' &&
          b.hp > 0 &&
          (b.buildProgress ?? 1) < 1 &&
          Math.hypot(b.x - x, b.z - z) <= 15
      );
    } else if (state.flags['rb05:packing'] || !id) {
      rig = sim.units.find((u) => train(u) && (!id || Math.hypot(u.x - x, u.z - z) < 7));
    }
  }
  const owner = yard ?? rig;
  if (!owner) {
    engine.setFlag('rb05:yard_lost', true);
    return {};
  }
  if (owner.id !== id) {
    engine.setFlag(yardKey, owner.id);
    if (rig) nameDriver(sim, yardKey, rig, 'Sunday · Land-Train');
  }
  if (state.flags['rb05:x'] !== owner.x) engine.setFlag('rb05:x', owner.x);
  if (state.flags['rb05:z'] !== owner.z) engine.setFlag('rb05:z', owner.z);
  if (!!state.flags['rb05:packed'] !== !!rig) engine.setFlag('rb05:packed', !!rig);
  if (!!state.flags['rb05:packing'] !== !!yard?.packing) engine.setFlag('rb05:packing', !!yard?.packing);
  return { yard, rig };
}

function leaveCamp(ctx: OperationContext) {
  const { sim, guide, say } = ctx;
  const { rig } = convoyYard(ctx);
  const doctrine = sim.strategy.getDoctrineBonuses?.(0)?.doctrineId;
  if (!doctrine) {
    const leased = sim.buildings.some((b) => complete(b) && b.type === 'tech');
    guide(
      leased
        ? 'Choose Scrap Fortress or Diesel War Convoy at the leased Skunkworks.'
        : 'Restore the Wasteland Skunkworks for a convoy doctrine.',
      undefined,
      [['A3', 'Choose a doctrine']]
    );
    return false;
  }
  if (!rig) {
    guide('Pack the original Convoy Rig-Citadel. Sunday’s survey is bolted to its floor.', undefined, [
      ['A3', 'Pack the Yard'],
    ]);
    return false;
  }

  say('C2', 'The map needs a flat table. Unpack at the saddle.');
  spawnCrew(sim, 1, 'B5', ['scout'], 'C2');
  return true;
}

function oasis(ctx: OperationContext) {
  const { sim, state, engine, visit, guide, say } = ctx;
  const { yard, rig } = convoyYard(ctx);
  const saddle = state.flags['rb05:saddle'];
  const dest = saddle ? 'E2' : 'C2';
  if (!yard || !near(sim, yard, dest, 20) || !complete(yard)) {
    guide(
      rig
        ? 'Deploy Sunday’s Land-Train at the ' + (saddle ? 'oasis.' : 'saddle.')
        : yard && near(sim, yard, dest, 20)
          ? 'Finish deploying the Yard.'
          : 'Pack the original Yard for the next leg.',
      saddle ? '1/2 camps' : '0/2 camps',
      [[dest, saddle ? 'Oasis · Yard' : 'Saddle · Yard']]
    );
    return false;
  }
  if (!saddle) {
    visit('C2');
    engine.setFlag('rb05:saddle', true);
    say('C2', 'First strip flat. Pack the same Yard again for the oasis.');
    spawnCrew(sim, 1, 'E1', engine.difficulty === 'hard' ? ['scout', 'tank'] : ['scout'], 'E2');
    return false;
  }
  visit('E2');
  const lab = sim.buildings.find((b) => b.type === 'tech' && complete(b) && near(sim, b, 'E2', 32));
  if (!lab || sim.teams[0].lowPower || lab.poweredOff || (lab.empTimer ?? 0) > 0) {
    guide(
      lab ? 'Restore power to the oasis Skunkworks.' : 'Build a Wasteland Skunkworks beside the Yard at the oasis.',
      '2/2 camps',
      [['E2', 'Oasis · Skunkworks']]
    );
    return false;
  }
  say('E2', 'The pencil is still. That little square is ours.');
  return true;
}

function pencilTest(ctx: OperationContext) {
  const { sim, engine, state, crew, hostile, visit, visited, guide, say, dt } = ctx;
  const first = ctx.def.id.endsWith('test-sun-square');
  if (first && !state.flags['rb06:disconnect']) {
    if (!crew('B4').some((u) => u.type === 'droid')) {
      guide('Send a Gunner to open the freight switch before the first pencil test.', undefined, [
        ['B4', 'Gunner · disconnect'],
      ]);
      return false;
    }
    engine.setFlag('rb06:disconnect', true);
    say('B4', 'Switch open. Sunday and the school can weigh in together.');
  }
  // A replacement rig can take either load if its original driver is lost.
  const sunday = driver(sim, 'rb06:sunday');
  const school = driver(sim, 'rb06:school');
  const carriesSunday = (u: SimUnitState) => u.type === 'towrig' && u !== school && (!sunday || sunday === u);
  const west = !visited('A3') && (visited('C1') || crew('A3').some(carriesSunday));
  const square = first ? 'C3' : west ? 'A3' : 'C1';
  const below = crew('B5').find((u) => u.type === 'towrig' && u !== sunday && (!school || school === u));
  const above = crew(square).find(carriesSunday);
  if (above && below) {
    if (!school) nameDriver(sim, 'rb06:school', below, 'School');
    if (!sunday) nameDriver(sim, 'rb06:sunday', above, 'Sunday');
  }
  if (!first && !visited('A3') && !visited('C1')) {
    const other = 'rb06:strip:' + (west ? 'C1' : 'A3');
    if (state.counters[other]) engine.setCounter(other, 0);
  }
  const howitzer = crew(square, 24).some((u) => u.type === 'siege' && (u.empTimer ?? 0) <= 1.5);
  const contested = (above && hostile(square, 13)) || (below && hostile('B5', 13));
  const key = 'rb06:strip:' + square;
  if (!first && above && !state.flags[key]) {
    engine.setFlag(key, true);
    spawnCrew(
      sim,
      1,
      square === 'C1' ? 'B1' : 'B2',
      engine.difficulty === 'hard' ? ['scout', 'tank'] : ['scout'],
      square
    );
  }
  const limit = first ? 15000 : 13000;
  const elapsed = above && below && howitzer && !contested ? (state.counters[key] ?? 0) + Math.round(dt * 1000) : 0;
  if (elapsed !== (state.counters[key] ?? 0)) engine.setCounter(key, elapsed);
  if (elapsed >= limit) {
    visit(square);
    visit('B5');
    say(square, 'Straight line. Pin the strip to Sunday’s chart.');
    return first || (visited('C1') && visited('A3'));
  }
  const markers: Marker[] = [
    ['B5', school ? 'School' : 'School · Tow-Rig'],
    [square, sunday ? 'Sunday' : 'Sunday · Tow-Rig'],
  ];
  if (!first && !above && !visited('A3') && !visited('C1')) markers.push(['A3', 'West · alternate']);
  guide(
    contested
      ? 'Clear both scales for a clean pencil trace.'
      : !sunday || !school
        ? 'Bring another Tow-Rig to replace the lost driver. Cover the square with a Thunderhead Howitzer.'
        : 'Park the school on the valley scale and Sunday on the square. Cover Sunday with a Thunderhead Howitzer.',
    (first ? 'Sun' : square === 'C1' ? 'High' : 'West') +
      ' · ' +
      Math.ceil((limit - elapsed) / 1000) +
      ' s' +
      (howitzer ? '' : ' · Need Howitzer'),
    markers
  );
  return false;
}

function landfall({ sim, guide, visit, say }: OperationContext) {
  const island = sim.buildings.some((b) => b.type === 'yard' && complete(b) && near(sim, b, 'C3', 22));
  if (!island) {
    guide(
      sim.buildings.some((b) => b.team === 0 && b.hp > 0 && b.type === 'yard' && near(sim, b, 'C3', 22))
        ? 'Finish deploying the Yard at the Registry.'
        : sim.units.some(train)
          ? 'Deploy the spare Nomad Land-Train on the Registry island.'
          : 'Build another Nomad Land-Train at the Garage and deploy it on the Registry island.',
      undefined,
      [['C3', 'Deploy Land-Train']]
    );
    return false;
  }
  visit('C3');
  say('C3', 'The registry is open. Five toll plates, five vehicles.');
  return true;
}

const plates = ['C1', 'A2', 'E2', 'B5', 'D5'] as const;
function streetNumber(ctx: OperationContext) {
  const { sim, engine, state, crew, guide, hostile, say, dt } = ctx;
  if (!sim.buildings.some((b) => b.type === 'yard' && complete(b) && near(sim, b, 'C3', 22))) return landfall(ctx);
  const missing: Marker[] = [];
  const staffed = plates.filter((c) => {
    const vehicle = crew(c, 12).some(
      (u) => u.category === 'vehicle' && !u.flying && u.boardTargetId == null && !u.packedBuildingType
    );
    const live = vehicle && !hostile(c, 13);
    if (!live) missing.push([c, vehicle ? 'Clear the plate' : 'Park a vehicle']);
    if (live !== !!state.flags['guard:' + c]) engine.setFlag('guard:' + c, live);
    return live;
  });
  if (staffed.length >= 3 && !state.flags['rb07:truck']) {
    engine.setFlag('rb07:truck', true);
    spawnCrew(sim, 1, 'E4', ['scout'], 'D5');
    say('D5', 'Collector coming up the salt road.');
  }
  if (staffed.length >= 4 && !state.flags['rb07:skimmer']) {
    engine.setFlag('rb07:skimmer', true);
    spawnCrew(sim, 1, 'E3', engine.difficulty === 'hard' ? ['skimmer', 'scout'] : ['skimmer'], 'E2');
    say('E2', 'A skimmer is heading for the coal plate.');
  }
  const timer = 'hold_ms:' + ctx.def.id;
  const previous = state.counters[timer] ?? 0;
  const current = missing.length ? Math.floor(previous / 5000) * 5000 : previous + Math.round(dt * 1000);
  if (previous !== current) engine.setCounter(timer, current);
  if (current >= 8000) {
    say('C3', 'The street number is through. Sunday has an address.');
    return true;
  }
  if (!missing.length) missing.push(['C3', 'Registry']);
  guide(
    'Keep a vehicle on each of the five plates together while the clerk prints the address.',
    staffed.length + '/5 wheels · ' + Math.ceil((8000 - current) / 1000) + ' s',
    missing
  );
  return false;
}

export const districtGoals: OperationGoals = {
  'rustborn-05:choose-doctrine-pack': { title: 'Choose a doctrine and pack Sunday’s Yard.', step: leaveCamp },
  'rustborn-05:rebuild-at-oasis': {
    title: 'Deploy at the saddle, then move the Yard to the oasis and run the Skunkworks.',
    step: oasis,
  },
  'rustborn-06:test-sun-square': {
    title: 'Open the freight switch and weigh the school and Sunday together.',
    step: pencilTest,
  },
  'rustborn-06:verify-high-and-west': {
    title: 'Repeat the paired test at High and West under Howitzer cover.',
    step: pencilTest,
  },
  'rustborn-07:claim-middle-island': {
    title: 'Deploy the spare Land-Train at the middle island registry.',
    step: landfall,
  },
  'rustborn-07:hold-five-plates': {
    title: 'Keep all five plates occupied by vehicles until the address is printed.',
    step: streetNumber,
  },
};
