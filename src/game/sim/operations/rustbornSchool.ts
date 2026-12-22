import { TRACTOR_COUNT_RULES } from '../../campaign/narrative/continuity.js';
import { cargoStop, detach } from '../campaignFieldOps.js';
import { spawnCrew } from './encounter.js';
import { addWreck, driver, nameDriver, near, type Marker } from './rustbornRoad.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

function barricade({ sim, engine, guide, visit, say }: OperationContext) {
  const living = schoolTractors(sim);
  if (!living.length) return false;
  // A crossbar on the downhill road, not three scattered panels or
  // three walls next to the original Yard. Upgrading a panel is fine.
  const walls = sim.buildings.filter(
    (b) =>
      b.team === 0 &&
      b.hp > 0 &&
      (b.buildProgress ?? 1) >= 1 &&
      ['wall', 'wallgate', 'wallturret'].includes(b.type) &&
      near(sim, b, 'C4', 18)
  );
  let width = 0;
  for (const w of walls) {
    let run = 1;
    while (run < 3 && walls.some((b) => b.tz === w.tz && b.tx === w.tx + run)) run++;
    width = Math.max(width, run);
  }
  if (width < 3) {
    guide(
      'Build three Scrap-Plate Bulwarks side by side across the cheap lane. Deploy the spare Land-Train nearby to extend the Yard.',
      width + '/3 panels',
      [['C4', 'East–west wall']]
    );
    return false;
  }
  if (!living.some((u) => near(sim, u, 'C3'))) {
    guide('Bring the school tractors from the first turnout to the junction.', undefined, [
      ['B1', 'School tractors'],
      ['C3', 'Turn the school'],
    ]);
    return false;
  }
  visit('C4');
  visit('C3');
  // Wear on the descent can be mended by Coil or a field crew at the junction.
  for (const [n, u] of living.entries()) u.hp = Math.min(u.hp, Math.round(u.maxHp * (0.45 + 0.05 * n)));
  spawnCrew(sim, 1, 'D3', engine.difficulty === 'hard' ? ['tank', 'scout', 'scout'] : ['tank', 'scout']);
  say('C3', 'Turned uphill. Coil can patch the tractors before the climb.');
  return true;
}

const tractors = Array.from({ length: TRACTOR_COUNT_RULES.max }, (_, i) => 'rb08:tractor:' + i);
export function launchSchool(sim: Field) {
  const group = spawnCrew(
    sim,
    0,
    'B1',
    tractors.map(() => 'towrig')
  );
  for (const [n, u] of group.entries()) {
    nameDriver(sim, tractors[n], u, 'School tractor ' + (n + 1));
  }
}

function schoolTractors(sim: Field) {
  const engine = sim.campaignRuntime!;
  if (!engine.getFlag(tractors[0])) launchSchool(sim); // A previous checkpoint may predate individual tractors.
  const living = tractors.flatMap((key) => {
    const tractor = driver(sim, key);
    return tractor ? [tractor] : [];
  });
  if (!living.length) engine.setFlag('rb08:school_lost', true);
  else if (engine.getFlag('rb08:lead') !== living[0].id) engine.setFlag('rb08:lead', living[0].id);
  return living;
}

function uphill({ sim, state, engine, crew, guide, visit, visited, hostile, say }: OperationContext) {
  const living = schoolTractors(sim);
  if (!living.length) return false;
  if (!visited('D3')) {
    const guard = crew('D3');
    const heavy = guard.some((u) => u.type === 'leviathan') || guard.filter((u) => u.type === 'tank').length >= 2;
    if (!heavy || hostile('D3')) {
      guide(
        'Clear the climbing lane with two Brawlers, then hold it with them or the Rust-Crown War-Rig.',
        living.length + '/9 tractors',
        [['D3', 'Clear the lane']]
      );
      return false;
    }
    visit('D3');
    spawnCrew(sim, 1, 'E4', engine.difficulty === 'gentle' ? ['scout'] : ['scout', 'scout'], 'D3');
    spawnCrew(sim, 1, 'D2', ['droid', 'droid'], 'E1');
    say('D3', 'The lane is open. Bring the school through before the collectors return.');
  }
  let climbed = 0,
    arrived = 0;
  for (const u of living) {
    const key = 'rb08:climb:' + u.id;
    if (!state.flags[key] && near(sim, u, 'D3', 16)) engine.setFlag(key, true);
    if (engine.getFlag(key)) {
      climbed++;
      if (near(sim, u, 'E1', 18)) arrived++;
    }
  }
  const clear = arrived > 0 && !hostile('E1', 15);
  const signal = crew('D2', 10).some((u) => u.type === 'scout' || u.type === 'leviathan' || u.type === 'tank');
  if (clear && (arrived === living.length || signal)) {
    engine.setFlag('rustborn.surviving_tractors', arrived);
    visit('E1');
    say(
      'E1',
      arrived +
        ' tractors at the mine. ' +
        TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(arrived) +
        ' seconds at the bend tomorrow.'
    );
    return true;
  }
  const markers: Marker[] = [['E1', 'Mine door']];
  if (clear) markers.push(['D2', 'Leave with this group']);
  if (climbed < living.length) markers.unshift(['D3', 'School tractors']);
  guide(
    clear
      ? 'Each tractor here buys time tomorrow. Bring the rest or send a Technical or heavy escort to the upper toll to leave now.'
      : 'Drive the school tractors through the climbing lane to the mine. Keep at least one running and clear the collectors.',
    arrived + ' at mine · ' + living.length + ' running',
    markers
  );
  return false;
}

const wrecks = ['rb09:bus', 'rb09:trailer'];
export function blockBay(sim: Field) {
  addWreck(sim, wrecks[0], 'C3', -3, 1, 1.8);
  addWreck(sim, wrecks[1], 'C3', 3, -1, 1.6);
  spawnCrew(sim, 1, 'D2', ['scout']);
}

function clearBay({ sim, engine, crew, visit, visited, hostile, guide, say }: OperationContext) {
  if (!engine.getFlag(wrecks[0])) blockBay(sim);
  if (!visited('D2') && crew('D2').length && !hostile('D2')) visit('D2');
  const rigs = crew('C3', 13).filter((u) => u.type === 'towrig');
  let cleared = 0,
    hooked = 0;
  for (const key of wrecks) {
    const id = Number(engine.getFlag(key));
    const w = sim.wreckage.find((w) => w.id === id);
    if (!w || !near(sim, w, 'C3', 13)) {
      if (!engine.getFlag(key + ':moved')) {
        engine.setFlag(key + ':moved', true);
        say('C3', key === wrecks[0] ? 'The bus is out. The mine crew is still down there.' : 'The trailer is clear.');
      }
      cleared++;
      continue;
    }
    const held = sim.units.some((u) => u.hp > 0 && u.towingTargetKind === 'wreck' && u.towingTargetId === id);
    if (held || rigs.some((rig) => sim.strategy.towTarget(rig, { kind: 'wreck', id }))) hooked++;
  }
  const markers: Marker[] = [];
  if (!visited('D2')) markers.push(['D2', 'Scout the hairpin']);
  if (cleared < 2) markers.push(['C3', 'Tow the wrecks']);
  else {
    visit('C3');
    if (rigs.length && hostile('C3')) markers.push(['C3', 'Clear the bay']);
  }
  if (!markers.length) return true;
  if (hooked) markers.push(['E4', 'Tow to the Yard']);
  guide(
    hooked
      ? 'Pull the hooked wrecks out of the bay. Return them to the Yard for salvage.'
      : 'Scout the hairpin. Drive Tow-Rigs up to the bus and trailer and pull both wrecks clear.',
    cleared + '/2 clear · ' + hooked + ' hooked',
    markers
  );
  return false;
}

function atPlate(sim: Field, plate: 'A5' | 'A1') {
  const incoming = plate === 'A5';
  const key = incoming ? 'rb09:mantis' : 'rb09:valkyrie';
  if (!driver(sim, key)) {
    const [courier] = spawnCrew(sim, 0, plate, [incoming ? 'droid' : 'skimmer']);
    if (!courier) return false;
    nameDriver(sim, key, courier, incoming ? 'Mantis Stalker' : 'Valkyrie Skimmer');
    sim.setUnitStance(courier.id, 'hold');
  }
  const actor = driver(sim, key);
  if (!actor) return false;
  if (near(sim, actor, plate)) return true;
  const p = sim.map.campaign.cells[plate].worldCenter;
  if (!actor.moveGoal || Math.hypot(actor.moveGoal.x - p.x, actor.moveGoal.z - p.z) > 5)
    sim.issueMove(actor.id, p.x, p.z);
  return false;
}

function takeBell({ sim, state, def, dt, guide }: OperationContext) {
  const ready = atPlate(sim, 'A5');
  guide('Bring a Dune-Ripper Technical to the Stalker at the mine plate.', undefined, [
    ['A5', 'Technical · take Bell'],
  ]);
  return ready && cargoStop(sim, state, def, ['A5'], dt);
}

function tideRun(ctx: OperationContext) {
  const { sim, engine, state, guide, say, crew, visit, def, dt } = ctx;
  const key = 'rb09:school';
  if (!engine.getFlag(key)) {
    const [school] = spawnCrew(sim, 0, 'D1', ['towrig']);
    if (!school) return false;
    nameDriver(sim, key, school, 'School');
    const tractors = Number(state.flags['rustborn.surviving_tractors'] ?? 1);
    const seconds = TRACTOR_COUNT_RULES.computeCrossingWindowSeconds(tractors);
    engine.setFlag('rb09:deadline', sim.time + seconds);
    say('C3', 'School coming down. The bend is clear for ' + seconds + ' seconds.');
  }
  const school = driver(sim, key);
  if (!school) {
    engine.setFlag('rb09:school_lost', true);
    return false;
  }
  const loaded = driver(sim, 'cargo:unit');
  if (loaded && loaded.type !== 'scout') {
    // Prior checkpoints allowed an arbitrary ground unit to carry the Core.
    detach(sim, loaded.id);
    engine.setFlag('cargo:dropped', true);
  }
  const passed = engine.getFlag('rb09:passed');
  const dest = passed ? 'A5' : 'C3';
  const p = sim.map.campaign.cells[dest].worldCenter;
  const there = near(sim, school, dest, 13);
  if (
    !there &&
    (school.state === 'IDLE' || !school.moveGoal || Math.hypot(p.x - school.moveGoal.x, p.z - school.moveGoal.z) > 10)
  )
    sim.issueMove(school.id, p.x, p.z);
  const carrying = !!loaded && loaded.type === 'scout';
  if (!passed) {
    const left = Math.ceil(Number(engine.getFlag('rb09:deadline')) - sim.time);
    if (left <= -30) {
      engine.setFlag('rb09:missed_pass', true);
      return false;
    }
    if (there && carrying && crew('C3', 13).includes(loaded)) {
      engine.setFlag('rb09:passed', true);
      visit('C3');
      spawnCrew(sim, 1, 'E2', engine.difficulty === 'gentle' ? ['scout'] : ['tank', 'towrig'], 'B1');
      say('C3', 'School through. The miners are waiting. The company is making one last run.');
    }
    guide(
      carrying
        ? 'Pull the loaded Technical into the passing bay and wait for the school.'
        : 'Recover the Bell in another Technical and meet the school at the bay.',
      left > 0 ? left + ' s to the bend' : 'Emergency brake · ' + (30 + left) + ' s',
      [['C3', 'Meet the school']]
    );
    return false;
  }
  const waiting = atPlate(sim, 'A1');
  if (!carrying) {
    guide('Recover the Bell with a spare Technical. The Skimmer is waiting at the tide plate.', undefined, []);
    return false;
  }
  if (!there) {
    guide('Cover the school on its way to the mine. Take the loaded Technical to the tide plate.', undefined, [
      ['A5', 'Collect the miners'],
      ['A1', 'Tide plate'],
    ]);
    return false;
  }
  if (!state.flags['rb09:rescued']) {
    engine.setFlag('rb09:rescued', true);
    say('A5', 'All the miners are aboard.');
  }
  guide('Take the Bell to the waiting Skimmer at the tide plate.', 'Miners aboard', [['A1', 'Tide plate']]);
  return waiting && crew('A1').includes(loaded) && cargoStop(sim, state, def, ['A1'], dt);
}

export const schoolGoals: OperationGoals = {
  'rustborn-08:barricade-cheap-lane': {
    title: 'Close the cheap lane with a line of three Bulwarks. Turn the school uphill.',
    step: barricade,
  },
  'rustborn-08:escort-school-mine': {
    title: 'Clear the climbing lane and bring the school tractors to the mine.',
    step: uphill,
  },
  'rustborn-09:clear-passing-bay': {
    title: 'Scout the hairpin and tow the bus and trailer out of the passing bay.',
    step: clearBay,
  },
  'rustborn-09:take-bell-mine-plate': {
    title: 'Take the Bell from the Mantis Stalker in a Dune-Ripper Technical.',
    step: takeBell,
  },
  'rustborn-09:deliver-tide-plate': {
    title: 'Pass the descending school, rescue the miners and bring the Bell to the tide plate.',
    step: tideRun,
  },
};
