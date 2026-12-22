import { MAP_SIZE, TILE_SIZE } from '../../../engine/math.js';
import { WATCHES } from '../../campaign/runtime/fieldRules.js';
import type { SurveyGridCoord } from '../../campaign/types.js';
import type { SimBuildingState, SimFog } from '../../simulation.js';
import { placeObjective, spawnCrew } from './encounter.js';
import type { Field, OperationContext, OperationGoals } from './types.js';

type Pin = readonly [SurveyGridCoord, string];
const sites = [
  { cell: 'B3', terrace: 'B2', name: 'West', key: 'ib06:west-loader' },
  { cell: 'D3', terrace: 'D2', name: 'East', key: 'ib06:east-loader' },
] as const;

// The map labels are public survey positions, fixed at deployment. They
// never follow an unseen enemy. A staging point has to accommodate a vehicle
// outside normal range but within the deployed Rail-Howitzer's reach.
function terrace(sim: Field, b: SimBuildingState) {
  for (const dz of [-25, -26, -24, -27, -23]) {
    for (const dx of [0, -2, 2, -4, 4, -6, 6]) {
      const tx = Math.floor((b.x + dx) / TILE_SIZE),
        tz = Math.floor((b.z + dz) / TILE_SIZE);
      const x = (tx + 0.5) * TILE_SIZE,
        z = (tz + 0.5) * TILE_SIZE;
      if (Math.hypot(x - b.x, z - b.z) > 27.5) continue;
      if (sim.map.walkGrid[tz * MAP_SIZE + tx] === 1) return { x, z };
    }
  }
  return { x: b.x, z: b.z - 25 };
}

function putLoader(sim: Field, site: (typeof sites)[number]) {
  const engine = sim.campaignRuntime!;
  if (engine.getFlag(site.key)) return;
  const loader = placeObjective(sim, 1, 'power', site.cell);
  if (!loader) return;
  engine.setFlag(site.key, loader.id);
  const stand = terrace(sim, loader);
  for (const [c, p] of [
    [site.cell, loader],
    [site.terrace, stand],
  ] as const) {
    engine.setFlag('ib06:site:' + c + ':x', p.x);
    engine.setFlag('ib06:site:' + c + ':z', p.z);
  }
}
export function quarrySetup(sim: Field) {
  const e = sim.campaignRuntime!;
  for (const site of sites) {
    putLoader(sim, site);
    const guns = spawnCrew(sim, 0, site.terrace, ['siege']);
    for (const gun of guns) {
      sim.setUnitStance(gun.id, 'hold');
      e.setFlag('campaign:named_unit:' + gun.id, site.name.toUpperCase() + ' · RAIL-HOWITZER');
    }
    spawnCrew(sim, 1, site.cell, e.difficulty === 'hard' ? ['droid', 'droid', 'rocket'] : ['droid', 'droid']);
  }
  spawnCrew(sim, 0, 'C2', ['engineer', 'rocket']);
}

// Survey cameras grant the crew ordinary local sight while the terrace is
// staffed. They don't count as a player radar sweep or create a scan flare.
function staffed(sim: Field, site: (typeof sites)[number]) {
  const e = sim.campaignRuntime!;
  const x = Number(e.getFlag('ib06:site:' + site.terrace + ':x'));
  const z = Number(e.getFlag('ib06:site:' + site.terrace + ':z'));
  return sim.units.some(
    (u) =>
      u.team === 0 &&
      !u.flying &&
      !u.garrisonedIn &&
      u.hp > 0 &&
      !u.dead &&
      !u.isDecoy &&
      Math.hypot(u.x - x, u.z - z) <= 6
  );
}
export function revealQuarryCameras(sim: Field, fog: SimFog) {
  const e = sim.campaignRuntime!;
  for (const site of sites) {
    const loader = sim.buildingById.get(Number(e.getFlag(site.key)));
    if (loader && loader.hp > 0 && loader.team === 1 && staffed(sim, site)) {
      fog.revealCircle(loader.x / TILE_SIZE, loader.z / TILE_SIZE, 7);
    }
  }
}

function loaders(c: OperationContext) {
  const { sim, engine, guide } = c;
  let cleared = 0;
  const markers: Pin[] = [];
  for (const site of sites) {
    if (c.visited(site.cell)) {
      cleared++;
      continue;
    }
    putLoader(sim, site);
    const id = Number(engine.getFlag(site.key));
    const b = sim.buildingById.get(id);
    // An absent initial spawn is never a kill. A destroyed building can be
    // removed from the index before our step. Capture also stops the machinery.
    if (id && (!b || b.hp <= 0 || b.team === 0)) {
      c.visit(site.cell);
      cleared++;
      c.say(site.cell, site.name + (b?.team === 0 ? ' controls seized.' : ' loader down.'));
      continue;
    }
    if (!staffed(sim, site)) {
      markers.push([site.terrace, site.name + ' terrace']);
    } else if (!engine.getFlag(site.key + ':seen')) {
      engine.setFlag(site.key + ':seen', true);
      c.say(site.cell, site.name + ' camera online. Loader in sight.');
    }
    markers.push([site.cell, 'Disable']);
  }
  if (cleared < 2) {
    const gun = sim.units.some((u) => u.team === 0 && u.type === 'siege' && u.hp > 0 && !u.dead);
    guide(
      gun
        ? 'Disable both loaders. A unit on either terrace brings its survey camera online.'
        : 'Attack the surviving loaders or send a Spider to seize their controls.',
      cleared + '/2 disabled',
      markers
    );
    return false;
  }
  // Both wagons wait uphill until the spillway opens. Record identity before
  // the falling-water checkpoint so replacement vehicles cannot impersonate them.
  if (!engine.getFlag('ib06:cutters')) {
    const wagons = spawnCrew(sim, 0, 'B2', ['towrig', 'towrig']);
    if (!wagons.length) return false;
    for (const [i, w] of wagons.entries()) {
      engine.setFlag('ib06:cutter:' + i, w.id);
      engine.setFlag('campaign:named_unit:' + w.id, i ? 'RESERVE CUTTER' : 'LEAD CUTTER');
      sim.setUnitStance(w.id, 'hold');
    }
    engine.setFlag('ib06:cutters', true);
    c.say('B2', 'The spillway is open. Two cutter wagons are waiting at the yard.');
  }
  return true;
}

function cut(c: OperationContext) {
  const { sim, engine, state } = c;
  const wagons = [0, 1]
    .map((i) => sim.unitById.get(Number(engine.getFlag('ib06:cutter:' + i))))
    .filter((u) => u && !u.dead && u.hp > 0 && u.team === 0);
  if (!wagons.length) {
    engine.setFlag('ib06:cutters_lost', true);
    return false;
  }
  const north = c.crew('C2', 12).some((u) => !u.flying && u.weapon);
  const south = c.crew('C4', 13).some((u) => wagons.includes(u));
  const pins: Pin[] = [
    ['C2', north ? 'Hold scale' : 'Post escort'],
    ['C4', south ? 'Cover cutter' : 'Send cutter'],
  ];
  if (!north || !south) {
    if (!south && !engine.getFlag('ib06:arrived')) pins.push(['B2', 'Cutter wagons']);
    c.guide(
      !north
        ? 'Keep an armed escort at North scale. Take a marked cutter wagon to the spillway.'
        : 'Move either marked cutter wagon to the spillway. Leave a guard on North scale.',
      wagons.length + '/2 wagons',
      pins
    );
    return false;
  }
  if (!engine.getFlag('ib06:arrived')) {
    engine.setFlag('ib06:arrived', true);
    spawnCrew(sim, 1, 'B4', engine.difficulty === 'hard' ? ['tank', 'droid', 'droid'] : ['tank', 'droid'], 'C4');
    c.say('B4', 'Second whistle. A Crusher is coming around the west bank.');
  }
  const clock = 'hold_ms:' + c.def.id,
    elapsed = state.counters[clock] ?? 0;
  if (elapsed >= 6500 && !engine.getFlag('ib06:second') && engine.difficulty !== 'gentle') {
    engine.setFlag('ib06:second', true);
    const reply = Object.values(state.sideJobs).some((j) => j.status === 'completed');
    if (!reply)
      spawnCrew(sim, 1, 'D4', engine.difficulty === 'hard' ? ['rocket', 'rocket', 'droid'] : ['rocket', 'droid'], 'C4');
    c.say(
      'D4',
      reply
        ? 'The colony read the strip. The eastern clutch turned back.'
        : 'Stingers on the silt track. Cover the cutter.'
    );
  }
  const blocked = c.hostile('C2', 12) || c.hostile('C4', 14);
  const next = blocked ? elapsed : elapsed + Math.round(c.dt * 1000);
  const total = WATCHES['ironbloom-06'].seconds * 1000;
  if (!blocked) engine.setCounter(clock, next);
  if (next >= total) {
    c.say('C2', 'The needles are moving separately. Tack is waving us clear.');
    return true;
  }
  c.guide(
    blocked
      ? 'Drive the Covenant off the scales so cutting can resume.'
      : 'Guard North scale and the working cutter until the needles separate.',
    Math.ceil((total - next) / 1000) + ' s left',
    pins
  );
  return false;
}
export const quarryGoals: OperationGoals = {
  'ironbloom-06:clear-loaders': {
    title: 'Destroy the two overhead loaders with Rail-Howitzers or seize the controls with Spiders.',
    step: loaders,
  },
  'ironbloom-06:guard-cutters': { title: 'Guard North scale and escort a cutter wagon to the spillway.', step: cut },
};
