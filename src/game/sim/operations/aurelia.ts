import { TILE_SIZE } from '../../../engine/math.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import { getStarshieldPositions } from '../buildingsAndPowers.js';
import { absorbPersonalShield } from '../factionMechanics.js';
import { aureliaWatches } from './aureliaWatches.js';
import { shoreGoals } from './aureliaShore.js';
import { placeObjective, spawnCrew } from './encounter.js';
import { operationalSapper } from '../structureRepair.js';
import type { OperationContext, OperationGoals } from './types.js';

type Mark = readonly [SurveyGridCoord, string];

function sideJobDone({ state }: OperationContext) {
  return Object.values(state.sideJobs).some((job) => job.status === 'completed');
}

// The reserve can buy a shortfall in a single transaction. No automatic
// withdrawals while the player is recovering liners or paying for the yard.
const cellPrice = 120;
function fillReserve(c: OperationContext) {
  const { engine, sim, state, crew, guide, say, visit } = c;
  const bank = sim.teams[0];
  const atReserve = crew('C1');
  const divers = crew('A2').some((u) => u.type === 'scout');
  if (divers && !state.flags['reserve:wrecks']) {
    engine.setFlag('reserve:wrecks', true);
    visit('A2');
    say('A2', 'The Coupe flattened the water. Two battery liners are on their way.');
  }
  const job = sideJobDone(c);
  const liners = (divers || state.flags['reserve:wrecks'] ? 2 : 0) + (job ? 2 : 0);
  if (state.counters['reserve:cells'] !== liners) engine.setCounter('reserve:cells', liners);
  const price = (6 - liners) * cellPrice;
  const stripBed = crew('C3').length >= 2;
  const paid = atReserve.length >= 2 && bank.credits >= price;
  // Paying for the shortfall recalls the convoy without a fight. Sending
  // it through the bed instead means holding the gate against the brood.
  if (atReserve.length && !paid && stripBed && !state.flags['reserve:released']) {
    engine.setFlag('reserve:released', true);
    spawnCrew(sim, 1, 'C4', engine.difficulty === 'hard' ? ['droid', 'droid', 'droid'] : ['droid', 'droid'], 'C3');
    say('C3', 'The brood is carrying its young. Hold the gate or recall the convoy at the reserve.');
  }
  const hold =
    atReserve.length && stripBed && !c.hostile('C3', 14)
      ? (state.counters['reserve:gate'] ?? 0) + Math.round(c.dt * 1000)
      : 0;
  if (hold !== (state.counters['reserve:gate'] ?? 0)) engine.setCounter('reserve:gate', hold);
  if (atReserve.length && (paid || hold >= 15000)) {
    if (paid) bank.credits -= price;
    engine.setFlag('aurelia.m3_last_garden_standing', paid);
    engine.setFlag('aurelia.m3_early_recall', paid);
    engine.setFlag('aurelia.m3_reserve_cells_filled', 6);
    engine.setCounter('reserve:cells', 6);
    visit('C1');
    say(
      'C1',
      paid
        ? 'Six cells charged. Recall the convoy. The last garden stands.'
        : 'Six cells charged. The convoy took the last garden.'
    );
    return true;
  }
  const marks: Mark[] = [
    ['C1', 'Reserve · two to pay'],
    ['C3', 'Two to strip last garden'],
  ];
  if (!engine.getFlag('reserve:wrecks')) marks.push(['A2', 'Coupe · two liners']);
  if (!job) {
    const returning = Object.values(state.sideJobs).some((j) => j.status === 'active');
    marks.push(returning ? ['B2', 'Return the serials'] : ['A1', 'Flooded yard · two liners']);
  }
  guide(
    'Post two at C1 to spend ' + price + ' Vitrix. Liners cut the bill. One at C1 and two at C3 strip the last garden.',
    hold ? Math.ceil((15000 - hold) / 1000) + ' s to load' : liners + ' / 6 cells',
    marks
  );
  return false;
}

// The printing office makes a circuit until intercepted. A single skimmer
// holds it at the pier. The ground crew can divert it to the last booth
// instead, keeping the Auditor off the exposed toll islands.
const tolls = ['A3', 'C3', 'E3', 'E4'] as const;
const stopMs = 45000;
function printDeed(c: OperationContext, coord: SurveyGridCoord) {
  const { sim, state, engine, guide } = c;
  const press = engine.getFlag('deed:press');
  if (press && (sim.buildingById.get(Number(press))?.hp ?? 0) <= 0) {
    engine.setFlag('deed:lost', true);
    return false;
  }
  const crew = c.crew(coord).some((u) => !u.flying);
  const hostile = c.hostile(coord, 14);
  const duration = Math.round(c.dt * 1000);
  const previous = state.counters['deed:print'] ?? 0;
  const progress = previous + (crew && !hostile ? duration : 0);
  if (progress !== previous) engine.setCounter('deed:print', progress);
  const lost = !crew && hostile ? (state.counters['deed:theft'] ?? 0) + duration : 0;
  if (lost !== (state.counters['deed:theft'] ?? 0)) engine.setCounter('deed:theft', lost);
  if (lost >= 30000) engine.setFlag('deed:lost', true);
  if (previous < 5000 && progress >= 5000) {
    const from = coord === 'A3' ? 'A4' : coord === 'C3' ? 'C4' : 'E5';
    spawnCrew(sim, 1, from, engine.difficulty === 'hard' ? ['scout', 'scout'] : ['scout'], coord);
    c.say(coord, 'The road company wants the plates back. Keep the printing office covered.');
  }
  if (progress >= 90000) {
    engine.setFlag('aurelia.m4_deed_office_printed', true);
    c.say(coord, 'One coin. Gale signed for both sides. Sunday is across.');
    return true;
  }
  guide(
    lost
      ? 'Drive the road company off the plates.'
      : press
        ? 'Guard the deed vault while Sunday crosses the free span.'
        : 'Guard the printing office while Sunday crosses the free span.',
    lost ? Math.ceil((30000 - lost) / 1000) + ' s until seizure' : Math.ceil((90000 - progress) / 1000) + ' s to print',
    [[coord, 'Guard printing office']]
  );
  return false;
}

function visitedToll(c: OperationContext) {
  if (c.visited('E2')) return true;
  if ((c.crew('E2').some((u) => !u.flying) && !c.hostile('E2')) || c.crew('D2').some(operationalSapper)) {
    c.visit('E2');
    c.say('E2', 'Tollhouse open. The printing office is calling at four booths.');
    return true;
  }
  c.guide('Clear the tollhouse at E2 or send an Auditor to the petition window at D2.', 'Tollhouse closed', [
    ['E2', 'Clear tollhouse'],
    ['D2', 'Auditor · petition'],
  ]);
  return false;
}

function impound(c: OperationContext) {
  const { engine, state, crew, guide, visit, say } = c;
  const printing = state.flags['deed:printing'];
  if (typeof printing === 'string') return printDeed(c, printing as SurveyGridCoord);
  if (!visitedToll(c)) return false;
  const elapsed = state.counters['deed:route_ms'] ?? 0;
  const stop = Math.floor(elapsed / stopMs) % tolls.length;
  const diverted = crew('C4').filter((u) => !u.flying && u.type !== 'engineer').length >= 2;
  const coord = diverted ? 'E4' : tolls[stop];
  const party = crew(coord);
  const held = diverted || party.some((u) => u.type === 'skimmer');
  const manifest = sideJobDone(c);
  const p = c.sim.map.campaign.cells[coord].worldCenter;
  const scanned = c.sim.reconZones.some(
    (z) => z.team === 0 && z.life > 0 && Math.hypot(p.x - z.x, p.z - z.z) <= z.radiusTiles * TILE_SIZE
  );
  const auditor = party.some(operationalSapper);
  if (state.flags['deed:stop'] !== coord) engine.setFlag('deed:stop', coord);
  if (held !== Boolean(state.flags['deed:held'])) {
    engine.setFlag('deed:held', held);
    if (held) say(coord, 'The paper is still running. Bring the Auditor aboard.');
  }
  if ((held || manifest || scanned) && auditor) {
    visit(coord);
    if (diverted) visit('C4');
    engine.setFlag('aurelia.m4_deed_stop_boarded', tolls.indexOf(coord) + 1);
    engine.setFlag('aurelia.m4_cold_store_drain_photo', manifest);
    engine.setFlag('deed:printing', coord);
    const vault = placeObjective(c.sim, 0, 'silo', coord);
    if (vault) engine.setFlag('deed:press', vault.id);
    say(coord, 'The Auditor is aboard. Guard the certified copy.');
    return printDeed(c, coord);
  }
  if (!held) engine.setCounter('deed:route_ms', elapsed + Math.round(c.dt * 1000));
  const next = tolls[(stop + 1) % tolls.length];
  const text = held
    ? 'Keep the trailer stopped. Send a Hostile Auditor to ' + coord + '.'
    : scanned
      ? 'The scan found the marigold balcony. Board at ' + coord + ' with an Auditor before the scan fades.'
      : manifest
        ? 'The cold-room manifest identifies the printer. Board it with an Auditor at ' +
          coord +
          ' or intercept it at ' +
          next +
          '.'
        : 'Stop the printer with a Skimmer or scan it. Board with an Auditor. Two guards at C4 divert it to E4.';
  const marks: Mark[] = [
    [coord, held ? 'Board with Auditor' : 'Printer · ' + Math.ceil((stopMs - (elapsed % stopMs)) / 1000) + 's'],
  ];
  if (!held) marks.push([next, 'Next toll']);
  if (!manifest || diverted) marks.push(['C4', diverted ? 'Keep both guards' : 'Divert to E4']);
  guide(text, held ? 'Trailer stopped' : 'Toll ' + (stop + 1) + ' / 4', marks);
  return false;
}

// Skirmish sweeps alternate between the player flanks. Calibrate the
// current pass over the requested survey line, leaving future orbits and
// their timing alone. Active endpoints and progress survive a checkpoint.
const squares = ['C3', 'C1', 'A3'] as const;
function survey(c: OperationContext) {
  const { sim, engine, state, visited, crew, visit, guide, say } = c;
  const sat = sim.orbitalSats[0];
  const cells = sim.map.campaign.cells;
  const pads = sim.buildings.filter((b) => b.team === 0 && b.hp > 0 && b.type === 'launchpad' && b.buildProgress >= 1);
  const recovered = !!state.flags['aurelia.m6_starshield_recovered'] || pads.some((p) => (p.flightCount ?? 0) > 0);
  if (recovered && !state.flags['aurelia.m6_starshield_recovered']) {
    engine.setFlag('aurelia.m6_starshield_recovered', true);
    say('C4', 'Both stages back on the mount.');
  }
  const mount = pads[0];
  if (
    mount &&
    !state.flags['survey:objection'] &&
    ['building_sat', 'ready_to_launch'].includes(mount.rocketStage ?? '')
  ) {
    engine.setFlag('survey:objection', true);
    const force = spawnCrew(sim, 1, 'C2', engine.difficulty === 'hard' ? ['scout', 'droid'] : ['scout']);
    for (const unit of force) sim.issueMove(unit.id, mount.x, mount.z, { attackMove: true });
    say('C4', 'The appraisers are contesting the launch. Protect the mount.');
  }
  if (mount && !state.flags['survey:launch'] && sat.launchingRockets.length) {
    engine.setFlag('survey:launch', true);
    if (engine.difficulty !== 'gentle') {
      const power = sim.buildings.find((b) => b.team === 0 && b.hp > 0 && b.type === 'power') ?? mount;
      const force = spawnCrew(sim, 1, 'A5', ['droid', 'droid']);
      for (const unit of force) sim.issueMove(unit.id, power.x, power.z, { attackMove: true });
      say('A5', 'The freight shed party is heading for the power feed.');
    }
  }
  const photographed = new Set(squares.filter(visited));
  if (sideJobDone(c) && !photographed.has('A3')) {
    visit('A3');
    photographed.add('A3');
    say('A3', 'The storm worker’s negative shows the west ditch.');
  }
  if (sat.active && photographed.size < squares.length) {
    if (state.flags['survey:pass'] !== sat.passIndex) {
      const target = photographed.has('C1') && photographed.has('C3') ? 'A3' : 'C3';
      const x = cells[target].worldCenter.x;
      sat.startX = sat.endX = sat.x = x;
      engine.setFlag('survey:pass', sat.passIndex);
    }
    const radius = TILE_SIZE * (sim.teams[0].research.has('upg_sat_optics') ? 26 : Math.round(sat.radiusTiles * 0.85));
    const nodes = getStarshieldPositions(sat);
    for (const coord of squares) {
      const p = cells[coord].worldCenter;
      if (photographed.has(coord) || !nodes.some((node) => Math.hypot(p.x - node.x, p.z - node.z) <= radius)) continue;
      visit(coord);
      photographed.add(coord);
      say(coord, cells[coord].name + ' on film.');
    }
  }
  if (!state.flags['survey:pin']) {
    const coord = squares.find(
      (at) => photographed.has(at) && crew(at).some((u) => u.category === 'droid' && !u.flying)
    );
    if (coord) {
      engine.setFlag('survey:pin', coord);
      say(coord, 'A witness on the ground. The square is occupied.');
    }
  }
  const pinned = engine.getFlag('survey:pin');
  if (recovered && pinned && photographed.size === 3) {
    engine.setFlag('aurelia.m6_three_squares_verified', true);
    return true;
  }
  const pad = pads[0];
  const marks: Mark[] = [];
  for (const coord of squares) {
    if (!photographed.has(coord)) marks.push([coord, 'Awaiting photograph']);
    else if (!pinned) marks.push([coord, 'Verify on foot']);
  }
  const mission = sat.active || sat.passesRemaining || sat.launchingRockets.length;
  const flight = !recovered || photographed.size < 3;
  let text = 'Send an Enforcer or Auditor to any photographed square to verify a boundary pin.';
  if (flight && !mission) {
    const stage = pad?.rocketStage;
    text = !pad
      ? 'Rebuild the Starshield Port for the survey.'
      : stage === 'empty'
        ? 'Assemble the rocket at the Starshield Port.'
        : stage === 'rocket_ready'
          ? 'Load the five satellites at the Starshield Port.'
          : stage === 'ready_to_launch'
            ? 'Launch the Starshields. Keep the port intact for both catches.'
            : 'The port is preparing the flight. Train an Enforcer to verify a square.';
  } else if (flight) {
    text = pinned
      ? 'Keep the port safe as the satellites photograph the remaining squares.'
      : 'Protect the port. Station an Enforcer or Auditor on a square as the satellites pass.';
  }
  guide(text, photographed.size + ' / 3 photos · ' + (pinned ? 'Pin verified' : 'No witness'), marks);
  return false;
}

// The clearance follows the passenger. An empty flight or an immediate
// disembarkation at the takeoff point earns no stamp.
function ferry(c: OperationContext) {
  const { sim, engine, crew, visited, visit, say, guide } = c;
  let aboard = false;
  for (const ship of sim.units) {
    if (
      ship.team !== 0 ||
      ship.dead ||
      ship.hp <= 0 ||
      ship.type !== 'dropship' ||
      !ship.liftOrigin ||
      !ship.passengers
    )
      continue;
    aboard ||= ship.passengers.some((p) => p.type === 'engineer');
    if (Math.hypot(ship.x - ship.liftOrigin.x, ship.z - ship.liftOrigin.z) < 8 * TILE_SIZE) continue;
    for (const p of ship.passengers)
      if (p.type === 'engineer' && !engine.getFlag('flight:' + p.id)) engine.setFlag('flight:' + p.id, true);
  }
  const bridge = crew('D4').some((u) => !u.flying && u.type !== 'engineer');
  const pass = sideJobDone(c);
  const marks: Mark[] = [];
  let papers = false;
  for (const coord of ['C1', 'E3'] as const) {
    if (visited(coord)) continue;
    // The normal capture command transfers the building and consumes the
    // Auditor. Record an air clearance before that unit leaves the field.
    const key = 'office:' + coord;
    const id = engine.getFlag(key);
    const office = sim.buildingById.get(Number(id));
    const clerk = crew(coord, 24).find((u) => operationalSapper(u) && engine.getFlag('flight:' + u.id));
    if (clerk && !engine.getFlag(key + ':air')) engine.setFlag(key + ':air', true);
    const byAir = Boolean(engine.getFlag(key + ':air'));
    let signed = !!office && office.hp > 0 && office.team === 0 && (byAir || bridge || pass);
    if (id !== undefined && (!office || office.hp <= 0)) {
      // A gunship or the player's own escort may have destroyed the spire.
      // The local duplicate requires a fresh, cleared clerk in person.
      const archive = coord === 'C1' ? 'B1' : 'D3';
      signed = crew(archive).some((u) => operationalSapper(u) && (bridge || pass || engine.getFlag('flight:' + u.id)));
      if (!signed) {
        papers = true;
        marks.push([archive, 'Auditor · backup record']);
        continue;
      }
    } else if (id === undefined) {
      // Older checkpoints predate the capturable office footprints.
      signed = crew(coord).some((u) => operationalSapper(u) && (bridge || pass || engine.getFlag('flight:' + u.id)));
    }
    if (!signed) {
      marks.push([
        coord,
        office?.team === 0 ? 'Staff lift for clearance' : 'Auditor · ' + sim.map.campaign.cells[coord].name,
      ]);
      continue;
    }
    visit(coord);
    if (!engine.getFlag('aurelia.m8_capture_order'))
      engine.setFlag('aurelia.m8_capture_order', coord === 'C1' ? 'fleet_then_record' : 'record_then_fleet');
    if (!byAir) engine.setFlag('aurelia.m8_grounded_stair_fallback_used', true);
    say(coord, coord === 'C1' ? 'Fleet signature secured.' : 'Record released the original.');
  }
  if (!marks.length) return true;
  const count = 2 - marks.length;
  if (!pass) marks.push(['D4', bridge ? 'Keep the lift staffed' : 'Staff the lift']);
  const staffed = sim.units.some((u) => u.team === 0 && !u.dead && operationalSapper(u));
  guide(
    aboard
      ? 'Fly at least eight tiles from takeoff. Unload the Auditors on clear ground and send them into the offices.'
      : !staffed
        ? 'Train a replacement Hostile Auditor at the Security Chassis Bay.'
        : papers
          ? 'Office lost. Bring an Auditor to the backup record by air, lift or portrait pass.'
          : pass
            ? 'The pass opens both stairs. Capture each office’s Telemetry Spire with an Auditor.'
            : bridge
              ? 'Keep the lift staffed. Capture each office’s Telemetry Spire with an Auditor.'
              : 'Fly Auditors eight tiles by Halo Barge or staff D4. Capture both Telemetry Spires with the Auditors.',
    count + ' / 2 signatures',
    marks
  );
  return false;
}

// Charge the municipal projectors from the escort's actual Aegis reserve.
// June can photograph a crew in place of an Auditor and the normal six-second
// exposure then restores shields to units that stayed in the frame.
function projectors(c: OperationContext) {
  const { sim, engine, crew, visit, visited, guide, say } = c;
  const photo = sim.legends.get(0)?.photo;
  const marks: Mark[] = [];
  let lit = 0;
  for (const coord of ['B3', 'A4'] as const) {
    const party = crew(coord).filter((u) => !u.flying);
    let charged = visited(coord);
    if (!charged) {
      const p = sim.map.campaign.cells[coord].worldCenter;
      const framed = photo && Math.hypot(photo.x - p.x, photo.z - p.z) <= 12;
      const auditor = party.some(operationalSapper);
      const donor = party.find(
        (u) =>
          !sim.legends.special(u.id) &&
          !operationalSapper(u) &&
          (u.maxShieldHp ?? 0) > 0 &&
          (u.shieldHp ?? 0) >= (u.maxShieldHp ?? 0) * 0.5 &&
          (auditor || (framed && photo.shields.some(([id]) => u.id === id)))
      );
      if (donor) {
        absorbPersonalShield(donor, donor.maxShieldHp! * 0.5);
        visit(coord);
        charged = true;
        if (!auditor) engine.setFlag('shore:photograph', true);
        say(coord, 'Projector charged. Leave a guard here until the beams meet.');
      }
    }
    if (charged && party.length) lit++;
    else marks.push([coord, charged ? 'Leave a guard' : 'Charge projector']);
  }
  if (lit === 2) return true;
  guide(
    'Use June’s 05:17 Photograph or an Auditor beside an escort with at least half its shield. Guard both lights.',
    lit + ' / 2 lights',
    marks
  );
  return false;
}

export const aureliaGoals: OperationGoals = {
  ...aureliaWatches,
  ...shoreGoals,
  'aurelia-03:fill-six-cells': {
    title: 'Fill six cells without stripping the last garden, or release the convoy.',
    step: fillReserve,
  },
  'aurelia-04:impound-deed-office': {
    title: 'Open the tollhouse, board the deed trailer with an Auditor and guard the print.',
    step: impound,
  },
  'aurelia-06:survey-three-squares': {
    title: 'Fly a Starshield survey and verify a photographed square on foot.',
    step: survey,
  },
  'aurelia-08:ferry-auditors': { title: 'Get Auditor signatures from Fleet and Record.', step: ferry },
  'aurelia-09:restore-shore-projectors': {
    title: 'Power and staff both shore projectors with the escort’s shields.',
    step: projectors,
  },
};
