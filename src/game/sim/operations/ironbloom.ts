import { TILE_SIZE } from '../../../engine/math.js';
import { WATCHES } from '../../campaign/runtime/fieldRules.js';
import { attach, cargoStop, detach, stepWatch } from '../campaignFieldOps.js';
import { placeObjective, spawnCrew } from './encounter.js';
import { dock, setRailRoute, train } from './rail.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import type { SimBuildingState, SimUnitState } from '../../simulation.js';
import { operationalSapper } from '../structureRepair.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

type Marker = readonly [SurveyGridCoord, string];
const armed = (u: SimUnitState) => !u.flying && !!u.weapon && (u.empTimer ?? 0) <= 1.5 && u.boardTargetId == null;
const online = (b: SimBuildingState) =>
  b.team === 0 && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !b.poweredOff && (b.empTimer ?? 0) <= 1.5;
const hasSpider = (sim: Field) => sim.units.some((u) => u.team === 0 && !u.dead && operationalSapper(u));

const plantKey = 'ib05:plant';
const friendly = (u: SimUnitState) => u.team === 0 && u.hp > 0 && !u.dead && !u.isDecoy;

export function ironbloomSetup(sim: Field) {
  const engine = sim.campaignRuntime!;
  const hard = engine.difficulty === 'hard';
  switch (engine.scenarioId) {
    case 'ironbloom-03':
      siteOffice(sim);
      spawnCrew(sim, 1, 'D4', engine.difficulty === 'gentle' ? ['scout'] : ['scout', 'droid', 'droid']);
      break;
    case 'ironbloom-04':
      setRailRoute(sim);
      // Only the armed escort contests the two platforms. The couriers are not targets.
      spawnCrew(sim, 1, 'B3', hard ? ['scout', 'droid'] : ['scout']);
      spawnCrew(sim, 1, 'D3', hard ? ['scout', 'droid'] : ['droid']);
      break;
    case 'ironbloom-05':
      engine.setFlag(plantKey, sitePlant(sim));
      spawnCrew(sim, 1, 'D3', hard ? ['droid', 'droid', 'scout'] : ['droid', 'droid']);
      break;
    case 'ironbloom-07':
      spawnCrew(sim, 1, 'C1', hard ? ['scout', 'droid'] : ['droid']);
      spawnCrew(sim, 1, 'D3', ['droid']);
      break;
    case 'ironbloom-08':
      markCutters(sim);
      spawnCrew(sim, 0, 'A3', ['engineer', 'rocket', 'rocket']);
      spawnCrew(sim, 1, 'B3', ['scout', 'droid']);
      spawnCrew(sim, 1, 'C3', hard ? ['tank', 'rocket'] : ['tank']);
      spawnCrew(sim, 1, 'E3', ['scout', 'scout']);
      break;
    case 'ironbloom-09':
      spawnCrew(sim, 0, 'D4', ['engineer', 'droid', 'droid', 'droid', 'droid']);
      spawnCrew(sim, 1, 'A3', ['droid'], 'B2');
      spawnCrew(sim, 1, 'E3', hard ? ['droid', 'scout'] : ['droid'], 'D2');
      break;
  }
}

// The scale office stores metal beside the weighbridge. Record its identity
// once, so a sold or ruined office cannot be replaced by building a new vault.
function siteOffice(sim: Field) {
  const engine = sim.campaignRuntime!;
  if (engine.getFlag('ib03:office') === undefined)
    engine.setFlag('ib03:office', placeObjective(sim, 0, 'alloysilo', 'C3')?.id ?? 0);
}

function defendOffice(c: OperationContext) {
  const { sim, engine, state, def } = c;
  if (engine.getFlag('ib03:office_lost')) return false;
  siteOffice(sim);
  const office = sim.buildingById.get(Number(engine.getFlag('ib03:office')));
  if (!office || office.hp <= 0 || office.team !== 0) {
    engine.setFlag('ib03:office_lost', true);
    engine.setFlag('ironbloom.bast_office_intact', false);
    engine.setFlag('ironbloom.ledger_source', 'tack_pay_slip');
    c.say('C3', 'Bast got out. Tack has his pay slip. Bring the mold home.');
    return false;
  }
  const raid = () => {
    if (engine.getFlag('ib03:collection')) return;
    engine.setFlag('ib03:collection', true);
    const cars = spawnCrew(sim, 1, 'E2', engine.difficulty === 'hard' ? ['scout', 'scout'] : ['scout'], 'C3');
    sim.issueAttack(
      cars.map((u) => u.id),
      office.id
    );
  };
  // Taking the mold first still brings the creditors onto Bast's apron.
  if (engine.getFlag('cargo:unit')) raid();
  const defended = stepWatch(sim, state, def, c.dt, () => !c.crew('C3', 12).some(armed) || c.hostile('C3', 15), raid);
  if (defended) {
    engine.setFlag('ironbloom.bast_office_intact', true);
    engine.setFlag('ironbloom.ledger_source', 'bast_ledger');
    c.say('C3', 'Bast has the pay ledgers. The office is braced.');
  }
  return defended;
}

function recoverMold(c: OperationContext) {
  const { sim, engine } = c;
  if (!c.visited('D4') && !engine.getFlag('cargo:unit') && !engine.getFlag('cargo:dropped')) {
    const arrived = c.crew('D4').some(armed);
    if (!arrived || c.hostile('D4', 14)) {
      c.guide('Clear the Nomad crew from the mold shed and send in a ground escort.', '', [['D4', 'Secure mold shed']]);
      return false;
    }
    spawnCrew(sim, 1, 'A5', engine.difficulty === 'hard' ? ['droid', 'scout'] : ['droid'], 'B3');
  }
  const dropped = engine.getFlag('cargo:dropped');
  c.guide(
    dropped ? 'Recover the half-mold where it fell.' : 'Bring the half-mold back across the acid to the Yard.',
    '',
    dropped ? [] : [['B1', 'Unload half-mold']]
  );
  return cargoStop(sim, c.state, c.def, ['D4', 'B1'], c.dt);
}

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

function waitAtWest(c: OperationContext) {
  const service = train(c);
  if (!service) return false;
  dock(c, service, 'B3');
  return true;
}

function scanEscort(c: OperationContext) {
  if (!waitAtWest(c)) return false;
  const { sim } = c;
  if (sim.teams[0].lowPower || !sim.buildings.some((b) => b.type === 'radar' && online(b))) {
    c.guide('Bring the Steel Radar-Array online at the works.', '', [['C5', 'Steel Radar-Array']]);
    return false;
  }
  for (const [, platform, name] of stations) {
    const p = sim.map.campaign.cells[platform].worldCenter;
    const swept = sim.reconZones.some(
      (z) => z.team === 0 && z.life > 0 && Math.hypot(p.x - z.x, p.z - z.z) <= z.radiusTiles * TILE_SIZE
    );
    if (!swept && !c.crew(platform).some(armed)) continue;
    c.say(platform, name + ' checked. Leave the white couriers alone.');
    return true;
  }
  c.guide('Sweep either platform with Thermal Grid-Sweep or scout it with an armed ground unit.', '', [
    ['B3', 'Sweep West'],
    ['D3', 'Sweep Bond'],
  ]);
  return false;
}

function restorePoints(c: OperationContext) {
  if (!waitAtWest(c)) return false;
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

// Dispatch holds the freight at West until both pickets report in.
// The watch pauses for a contested station and the train waits at the
// next platform. Both the full guarded time and a physical lap are required.
function freightCircuit(c: OperationContext) {
  const { sim, state, def, engine } = c;
  const service = train(c);
  if (!service) return false;
  const done = stepWatch(
    sim,
    state,
    def,
    c.dt,
    (p) =>
      stations.some(
        ([, at]) => sim.map.campaign.cells[at].worldCenter === p && (!c.crew(at, 12).some(armed) || c.hostile(at, 14))
      ),
    () => spawnCrew(sim, 1, 'D1', engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout'], 'B3')
  );
  const ready = stations.every(([, at]) => engine.getFlag('guard:' + at));
  const stop = c.visited('D3') ? 'B3' : 'D3';
  if (!ready && !c.visited('D3')) dock(c, service, 'B3');
  if (dock(c, service, stop) && ready && !c.visited(stop)) {
    c.visit(stop);
    if (stop === 'D3') {
      service.dockTimer = 2.5;
      c.say(stop, 'The books are safe at Bond. Keep West open for the return.');
    }
  }
  if (done && c.visited('B3')) {
    c.say('B3', 'The last car is in. The night crew has the gap open.');
    return true;
  }
  const left = WATCHES['ironbloom-04'].seconds - Math.floor((state.counters['hold_ms:' + def.id] ?? 0) / 1000);
  c.guide(
    'Keep armed pickets at both stops until the freight returns from Bond.',
    left > 0 ? left + ' s' : 'Train returning',
    stations.map(([, at, name]) => [at, name + (engine.getFlag('guard:' + at) ? ' · guarded' : ' · armed picket')])
  );
  return false;
}

// A zero ID means the site was ruined or could not be built on an old map.
function sitePlant(sim: Field) {
  return placeObjective(sim, 1, 'power', 'D1')?.id ?? 0;
}

function loanLab(c: OperationContext) {
  const { sim, engine } = c;
  if (engine.getFlag('ib05:loan') !== undefined || !c.crew('E4').some(armed) || c.hostile('E4', 12)) return;
  const lab = placeObjective(sim, 0, 'tech', 'E4');
  engine.setFlag('ib05:loan', lab?.id ?? 0);
  if (lab) c.say('E4', 'The committee has opened its Metallurgy Lab to us.');
}

function takePowerHouse(c: OperationContext) {
  const { engine, sim } = c;
  loanLab(c);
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

// The night worker rides the chosen escort from the dormitory to the mill.
// A drop remains recoverable through the standard cargo system.
function escortWorker(c: OperationContext) {
  const { sim, engine } = c;
  loanLab(c);
  const plant = sim.buildingById.get(Number(engine.getFlag(plantKey)));
  if (!engine.getFlag('ib05:emergency_feed') && (!plant || !online(plant))) {
    if (plant && plant.hp > 0 && plant.team === 0) {
      c.guide('Restart the power house to run the rollers.', '', [['D1', 'Restart turbine']]);
      return false;
    }
    takePowerHouse(c);
    return false;
  }
  if (sim.teams[0].lowPower) {
    c.guide('Restore grid power for the rolling mill.', '', [['A3', 'Restore power']]);
    return false;
  }
  if (!sim.strategy.getDoctrineBonuses?.(0)?.doctrineId) {
    const lab = sim.buildings.find((b) => b.type === 'tech' && online(b));
    const canBorrow = engine.getFlag('ib05:loan') === undefined;
    const site = lab && lab.id === engine.getFlag('ib05:loan') ? 'E4' : 'A3';
    c.guide(
      lab
        ? 'Choose Bastion Foundry or Armored Spearhead at the Metallurgy Lab.'
        : canBorrow
          ? 'Send an armed guard to borrow the lab at E4 or build a Metallurgy Lab.'
          : 'Bring a Metallurgy Lab online to choose a doctrine.',
      '',
      lab
        ? [[site, 'Choose doctrine']]
        : canBorrow
          ? [
              ['E4', 'Guard · borrow lab'],
              ['A3', 'Build lab'],
            ]
          : [['A3', 'Metallurgy Lab']]
    );
    return false;
  }
  if (!engine.getFlag('cargo:unit')) {
    if (engine.getFlag('cargo:dropped')) {
      c.guide('Recover the night worker at the drop.', '', []);
      return false;
    }
    const escort = c.crew('A2').find(armed);
    if (!escort) {
      c.guide('Meet the night worker with an armed ground escort at the dormitory.', '', [['A2', 'Night worker']]);
      return false;
    }
    attach(sim, escort, 'Mill worker');
    c.say('A2', 'The night shift is aboard. The rollers are running.');
  }
  const worker = c.crew('D3').some((u) => u.id === engine.getFlag('cargo:unit'));
  if (worker && !c.hostile('D3', 14)) {
    c.visit('D3');
    detach(sim, Number(engine.getFlag('cargo:unit')));
    c.say('D3', 'One card punched. The floor is open for the vote.');
    return true;
  }
  c.guide('Clear the mill floor and bring the night worker onto it.', 'Worker aboard', [['D3', 'Mill floor']]);
  return false;
}

const precincts = [
  ['A3', 'B3', 'Hands'],
  ['D4', 'D3', 'Fire'],
  ['D5', 'C1', 'Cranes'],
] as const;

// A Stanchion can keep extending build influence after losing its upstream
// neighbour. Follow only the unbroken, powered line from the citadel.
function powerHalls(c: OperationContext) {
  const { sim } = c;
  const yard = sim.buildings.find((b) => b.type === 'yard' && online(b));
  if (!yard || sim.teams[0].lowPower) {
    c.guide('Restore power at the citadel for the session lamps.', '', [['C5', 'Restore grid']]);
    return false;
  }
  const sources = sim.getInfluenceSources(0);
  const relays = sources.filter((s) => 'sourceType' in s && s.sourceType === 'relay_pylon');
  const connected = new Set(sources.filter((s) => s.x === yard.x && s.z === yard.z));
  for (const station of connected) {
    for (const p of relays) {
      if (Math.hypot(p.x - station.x, p.z - station.z) <= station.radiusWorld) connected.add(p);
    }
  }
  const missing: Marker[] = [];
  for (const coord of ['C4', 'C3'] as const) {
    const p = sim.map.campaign.cells[coord].worldCenter;
    if (!relays.some((r) => connected.has(r) && Math.hypot(p.x - r.x, p.z - r.z) <= r.radiusWorld))
      missing.push([coord, 'Extend power here']);
  }
  if (!missing.length) return true;
  c.guide(
    'Chain powered Stanchions from the Yard. Bring C4 and C3 within their 16-tile reach.',
    2 - missing.length + ' / 2 junctions',
    missing
  );
  return false;
}

function holdQuorum(c: OperationContext) {
  const { sim, engine, state, def } = c;
  if (!powerHalls(c)) return false;
  const markers: Marker[] = [];
  let seated = 0;
  for (const [shelter, hall, name] of precincts) {
    // A lost escort returns its passengers to their own awning. An escort
    // cannot collect another party before handing the first one over.
    if (!c.visited(hall)) {
      const key = 'ib07:escort:' + hall;
      const assigned = engine.getFlag(key);
      let escort = sim.units.find((u) => friendly(u) && u.id === assigned);
      if (!escort) {
        if (assigned) {
          engine.setFlag(key, 0);
          engine.setFlag('campaign:named_unit:' + assigned, '');
          c.say(shelter, name + ' lost their escort. Pick them up at the shelter.');
        }
        escort = c
          .crew(shelter)
          .find((u) => armed(u) && !precincts.some(([, h]) => engine.getFlag('ib07:escort:' + h) === u.id));
        if (escort) {
          engine.setFlag(key, escort.id);
          engine.setFlag('campaign:named_unit:' + escort.id, name.toUpperCase() + ' DELEGATES');
          c.say(shelter, name + ' delegates aboard. Take them to ' + hall + '.');
        }
      }
      if (!escort) {
        markers.push([shelter, name + ' · collect delegates']);
        continue;
      }
      if (!c.crew(hall).includes(escort) || c.hostile(hall, 14)) {
        markers.push([hall, name + ' · seat delegates']);
        continue;
      }
      c.visit(hall);
      engine.setFlag(key, 0);
      engine.setFlag('campaign:named_unit:' + escort.id, '');
      c.say(hall, name + ' is seated. Keep an armed guard at the door.');
    }
    seated++;
    const held = c.crew(hall, 12).some(armed) && !c.hostile(hall, 14);
    if (held !== !!state.flags['guard:' + hall]) engine.setFlag('guard:' + hall, held);
    if (!held) markers.push([hall, name + ' · guard']);
  }
  if (markers.length) {
    c.guide(
      seated < 3
        ? 'Collect each delegation with an armed ground unit. Take it to its hall and keep a guard there.'
        : 'Keep an armed ground unit at each hall and drive off Venn’s guards.',
      seated + ' / 3 seated',
      markers
    );
    return false;
  }
  const watch = WATCHES['ironbloom-07'];
  const key = 'hold_ms:' + def.id;
  const before = state.counters[key] ?? 0;
  const elapsed = before + Math.round(c.dt * 1000);
  engine.setCounter(key, elapsed);
  if (before < watch.raids[0] * 1000 && elapsed >= watch.raids[0] * 1000) {
    spawnCrew(sim, 1, 'E1', engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout'], 'C1');
    c.say('C1', 'The guard ramp is open. Security is headed for Cranes.');
  }
  c.guide(
    'Hold all three halls through the count.',
    Math.ceil(watch.seconds - elapsed / 1000) + ' s',
    precincts.map(([, h, name]) => [h, name + ' · guarded'])
  );
  return elapsed >= watch.seconds * 1000;
}

// The starter Cybertruck carries one cutter. Give old saves made before
// carts had identities exactly one set as well. Newly trained trucks have no cutter.
function markCutters(sim: Field) {
  const engine = sim.campaignRuntime!;
  if (engine.getFlag('ib08:carts')) return;
  const truck = sim.units.find((u) => friendly(u) && u.type === 'scout');
  const carts = spawnCrew(sim, 0, 'A4', truck ? ['scout', 'scout'] : ['scout', 'scout', 'scout']);
  if (truck) carts.unshift(truck);
  for (const cart of carts) {
    engine.setFlag('ib08:cutter:' + cart.id, true);
    engine.setFlag('campaign:named_unit:' + cart.id, 'CUTTER CART');
  }
  engine.setFlag('ib08:carts', true);
}

function cutRod(c: OperationContext) {
  const { sim, engine, state } = c;
  markCutters(sim);
  const isCart = (u: SimUnitState) => !!engine.getFlag('ib08:cutter:' + u.id);
  if (!sim.units.some((u) => friendly(u) && isCart(u))) {
    engine.setFlag('ib08:cutters_lost', true);
    return false;
  }
  const last = c.def.id === 'ironbloom-08:shear-third-rod';
  const rod = last ? 'E3' : c.visited('B3') ? 'C3' : 'B3';
  if (last && !engine.getFlag('ib08:secured') && c.crew('E2', 9).some(operationalSapper) && !c.hostile('E2', 12)) {
    engine.setFlag('ib08:secured', true);
    c.visit('E2');
    c.say('E2', 'The Spider has the old cab. Venn is coming with us.');
  }
  const safe = engine.getFlag('ib08:secured') === true;
  const carts = c.crew(rod, 9).filter((u) => isCart(u) && u.state === 'IDLE' && armed(u));
  const key = 'ib08:cut:' + rod;
  const previous = state.flags[key];
  const cart = carts.find((u) => u.id === previous) ?? carts[0];
  const id = cart && !c.hostile(rod, 14) ? cart.id : 0;
  if (id !== previous) {
    engine.setFlag(key, id);
    if (last && id && !safe) c.say(rod, 'Venn is still inside. Move the cutter off the mark to stop the cut.');
  }
  const time = id ? (id === previous ? (state.counters[key] ?? 0) : 0) + Math.round(c.dt * 1000) : 0;
  if (time !== (state.counters[key] ?? 0)) engine.setCounter(key, time);
  if (time >= 12000) {
    c.visit(rod);
    if (last) {
      engine.setFlag('ironbloom.venn_alive', safe);
      c.say(rod, safe ? 'The third rod is free. Venn is safe.' : 'The cab went down with the rod. Venn is gone.');
      return true;
    }
    c.say(rod, rod === 'B3' ? 'First rod free. Next cut at C3.' : 'Second rod free. Venn is still in the old cab.');
    return rod === 'C3';
  }
  const pins: Marker[] = [[rod, 'Park cutter · 12 s']];
  let order = 'Clear the rod. Park a marked cutter there for twelve uninterrupted seconds.';
  if (last && !safe) {
    pins.push(['E2', 'Spider · save Venn']);
    order = 'A Spider at E2 can save Venn. Cutting E3 with him still in the cab will kill him.';
    if (!hasSpider(sim)) pins.push(['A3', 'Train a Spider']);
  } else if (last) order = 'Venn is safe. Clear the last rod and park a cutter at E3 for twelve seconds.';
  c.guide(order, rod + ' · ' + Math.ceil((12000 - time) / 1000) + ' s', pins);
  return false;
}

function lowerGate(c: OperationContext) {
  const { sim, engine } = c;
  const carrier = engine.getFlag('cargo:unit');
  if (!carrier) {
    if (engine.getFlag('cargo:dropped')) {
      c.guide('Bring a K-9 Striker to recover the Bell.', '', []);
    } else {
      c.guide('Send a K-9 Striker to the pier plate for the Bell.', '', [['E5', 'K-9 · take Bell']]);
      // A legacy midway checkpoint can retain a visited pier but lack a carrier.
      if (c.visited('E5')) {
        const replacement = c.crew('E5').find((u) => u.type === 'droid' && !sim.legends.special(u.id));
        if (replacement) attach(sim, replacement, 'Singularity Core');
      } else cargoStop(sim, c.state, c.def, ['E5'], c.dt);
    }
    return false;
  }
  const pins: Marker[] = [];
  for (const hinge of ['B2', 'D2'] as const) {
    if (!c.crew(hinge, 12).some((u) => !u.flying && u.id !== carrier) || c.hostile(hinge, 14))
      pins.push([hinge, 'Hold pedal']);
  }
  if (!c.crew('C2').some((u) => u.id === carrier)) pins.push(['C2', 'Bell · gate cab']);
  if (pins.length) {
    c.guide(
      'Keep a ground unit on each hinge pedal. Bring the Bell to the gate cab to lower the leaf.',
      'Bell aboard',
      pins
    );
    return false;
  }
  c.visit('C2');
  sendReceivers(c);
  c.say('C2', 'The leaf is down. A seizure car is coming along the ticket road.');
  return true;
}

function sendReceivers(c: OperationContext) {
  if (c.engine.getFlag('ib09:receivers')) return;
  c.engine.setFlag('ib09:receivers', true);
  const detail =
    c.engine.difficulty === 'gentle'
      ? ['scout']
      : c.engine.difficulty === 'hard'
        ? ['scout', 'scout', 'droid']
        : ['scout', 'droid'];
  spawnCrew(c.sim, 1, 'D1', detail, 'C1');
}

function escortBell(c: OperationContext) {
  sendReceivers(c);
  const bearer = c.engine.getFlag('cargo:unit');
  if (!bearer && c.engine.getFlag('cargo:dropped')) {
    c.guide('Recover the Bell with a K-9 Striker before heading for the white line.', '', []);
    return false;
  }
  const party = c.crew('C1', 12);
  if (!party.some((u) => armed(u) && u.id !== bearer) || c.hostile('C1', 14)) {
    c.guide('Clear the receivers from the white line. Leave an armed ground escort there for the Striker.', '', [
      ['C1', 'Guard the line'],
    ]);
    return false;
  }
  c.guide('Bring the Striker carrying the Bell to the white line.', '', [['C1', 'Bring the Bell']]);
  return cargoStop(c.sim, c.state, c.def, ['C1'], c.dt);
}

export const ironbloomGoals: OperationGoals = {
  'ironbloom-03:preserve-weigh-office': {
    title: 'Guard Bast’s weigh office with an armed ground unit',
    step: defendOffice,
  },
  'ironbloom-03:recover-half-mold': {
    title: 'Secure the mold shed and escort the half-mold back to the Yard',
    step: recoverMold,
  },
  'ironbloom-04:scan-escort': { title: 'Build the Steel Radar-Array and sweep or scout a platform', step: scanEscort },
  'ironbloom-04:capture-freight-offices': {
    title: 'Restore both freight offices with Spiders and armed pickets',
    step: restorePoints,
  },
  'ironbloom-04:hold-full-circuit': {
    title: 'Guard both platforms through a full maglev circuit',
    step: freightCircuit,
  },
  'ironbloom-05:capture-power-house': {
    title: 'Capture the east power house and secure a mill approach',
    step: takePowerHouse,
  },
  'ironbloom-05:escort-mill-workers': {
    title: 'Choose a doctrine and escort a night worker to the mill floor',
    step: escortWorker,
  },
  'ironbloom-07:power-halls': {
    title: 'Power the session lamps with a Stanchion chain up Pole Avenue',
    step: powerHalls,
  },
  'ironbloom-07:hold-quorum': {
    title: 'Escort the three delegations and guard the halls through the count',
    step: holdQuorum,
  },
  'ironbloom-08:shear-first-two-rods': {
    title: 'Clear the first two rods and park a cutter at each for twelve seconds',
    step: cutRod,
  },
  'ironbloom-08:shear-third-rod': {
    title: 'Free the last rod. A Spider can rescue Venn at the old cab before the cut.',
    step: cutRod,
  },
  'ironbloom-09:take-bell-and-drop-leaf': {
    title: 'Take the Bell on a K-9 Striker and lower the leaf with both hinge pedals',
    step: lowerGate,
  },
  'ironbloom-09:escort-striker-yard': {
    title: 'Escort the Striker to the white line outside the Joint Yard',
    step: escortBell,
  },
};
