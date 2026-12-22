import type { SurveyGridCoord as Coord } from '../../campaign/types.js';
import type { SimUnitState as Unit } from '../../simulation.js';
import { detach } from '../campaignFieldOps.js';
import { placeObjective, spawnCrew } from './encounter.js';
import type { OperationContext as Field, OperationGoals } from './types.js';

type Marker = [Coord, string];
type Rescue = readonly [from: Coord, to: Coord, name: string];
const armed = (u: Unit) => !u.flying && !u.isBroodling && !!u.weapon;
const mite = (u: Unit) => u.type === 'engineer';
const stepMs = (f: Field) => Math.round(f.dt * 1000);

// Each litter travels with one identifiable leader. Multiple litters may travel
// simultaneously. Losing a leader returns only that litter to its own board.
// Old saves used one generic parcel for an entire tour of the pickup sites.
function rescue(f: Field, routes: readonly Rescue[], choose: (from: Coord, crew: Unit[]) => Unit | undefined) {
  const { sim, engine } = f;
  const old = Number(engine.getFlag('cargo:unit'));
  if (old) detach(sim, old);
  if (engine.getFlag('cargo:dropped')) engine.setFlag('cargo:dropped', false);
  const markers: Marker[] = [];
  let saved = 0,
    moving = 0;
  for (const [from, to, name] of routes) {
    const key = 'litter:' + from;
    if (engine.getFlag(key + ':safe')) {
      saved++;
      continue;
    }
    const id = Number(engine.getFlag(key));
    const leader = sim.unitById.get(id);
    if (id) {
      const lost = !leader || leader.team !== 0 || leader.hp <= 0 || leader.dead;
      if (!lost && !(f.crew(to, 13, true).includes(leader) && !f.hostile(to, 11))) {
        markers.push([to, 'Bring ' + name]);
        moving++;
        continue;
      }
      engine.setAttachedParcel('carrier_' + id, null);
      engine.setFlag('campaign:named_unit:' + id, String(engine.getFlag(key + ':previous') ?? ''));
      engine.setFlag(key, 0);
      engine.setFlag('litter:busy:' + id, false);
      if (!lost) {
        engine.setFlag(key + ':safe', true);
        f.visit(from);
        saved++;
        f.say(to, name + ' safe.');
        continue;
      }
      f.say(from, 'Escort lost. ' + name + ' waiting back at ' + from + '.');
    }
    const available = f
      .crew(from, 12, true)
      .filter(
        (u) => !u.isBroodling && !u.flying && !sim.legends.special(u.id) && !engine.getFlag('litter:busy:' + u.id)
      );
    const next = choose(from, available);
    if (!next || f.hostile(from, 10)) {
      markers.push([from, next ? 'Clear the road' : name]);
      continue;
    }
    engine.setFlag(key, next.id);
    engine.setFlag('litter:busy:' + next.id, true);
    engine.setFlag(key + ':previous', String(engine.getFlag('campaign:named_unit:' + next.id) ?? ''));
    engine.setFlag('campaign:named_unit:' + next.id, name.toUpperCase() + ' · ' + to);
    engine.setAttachedParcel('carrier_' + next.id, name);
    f.say(from, name + ' following. Bring this escort to ' + to + '.');
    markers.push([to, 'Bring ' + name]);
    moving++;
  }
  return { saved, moving, markers };
}

const clutches: Rescue[] = [
  ['A2', 'B5', 'First clutch'],
  ['C3', 'B5', 'Second clutch'],
  ['E3', 'B5', 'Third clutch'],
];
function milkTeeth(f: Field) {
  const { sim, engine } = f;
  const { saved, moving, markers } = rescue(f, clutches, (_, crew) => crew.find((u) => u.type === 'scout'));
  if ((saved || moving) && !engine.getFlag('ch03:column')) {
    engine.setFlag('ch03:column', true);
    spawnCrew(sim, 1, 'C1', ['harvester', 'droid', 'droid', 'scout'], 'C3');
    f.say('C1', 'The harvesters are coming back down the middle fan.');
  }
  if (saved >= 2) {
    if (!moving && f.crew('E1').some(armed)) {
      engine.setFlag('chitin.m3_clutches_saved', saved);
      f.say('E1', 'The fourth bed is white. Tik has found the thread.');
      return true;
    }
    markers.push(['E1', 'White bed']);
  }
  const skimmer = sim.units.some((u) => u.team === 0 && !u.dead && u.hp > 0 && !u.isDecoy && u.type === 'scout');
  f.guide(
    saved >= 2
      ? moving
        ? 'Bring the last Skimmer home to B5 before visiting the white bed.'
        : saved === 3
          ? 'Send a guard up to the white bed at E1.'
          : 'Send a guard up to the white bed at E1. The last living clutch can still come home.'
      : !skimmer
        ? 'Train a Locust Skimmer at the Ribcage Bio-Forge.'
        : moving
          ? 'Bring each loaded Skimmer home to B5. Drive the harvesters off occupied beds.'
          : 'Send a Locust Skimmer to a living clutch. Bring at least two home to B5.',
    saved + '/3 home',
    markers
  );
  return false;
}

const column = ['scout', 'scout', 'engineer', 'engineer', 'engineer'];
function repel(f: Field) {
  const { sim, engine } = f;
  if (!engine.getFlag('ch06:approach')) {
    engine.setFlag('ch06:approach', true);
    const hut = placeObjective(sim, 1, 'radar', 'A1');
    engine.setFlag('ch06:desk', hut?.id ?? 0);
    const units = spawnCrew(sim, 1, 'B1', column, 'C2');
    for (const u of units) engine.setFlag('ch06:column:' + u.id, true);
    f.say('C2', 'First whistle. The surveyors are coming down the ford.');
  }
  const crew = sim.units.filter((u) => !u.dead && u.hp > 0 && u.team === 1 && engine.getFlag('ch06:column:' + u.id));
  if (!engine.getFlag('ch06:withdrawing')) {
    const hutRadar = sim.buildingById.get(Number(engine.getFlag('ch06:desk')));
    const desk = hutRadar?.team === 0 && hutRadar.hp > 0;
    if (!desk && crew.length > column.length / 2) {
      const deskAvailable = hutRadar && hutRadar.hp > 0;
      const markers: Marker[] = [['C2', 'Repel column']];
      if (deskAvailable) markers.push(['A1', 'Capture survey radar']);
      f.guide(
        deskAvailable
          ? 'Repel the Ironbloom column at C2 or capture its radar at A1 with a Weaver Mite.'
          : 'Repel the Ironbloom column at the brace camp.',
        'Brace camp',
        markers
      );
      return false;
    }
    engine.setFlag('ch06:withdrawing', true);
    const hut = sim.map.campaign.cells.A1.worldCenter;
    for (const u of crew) sim.issueMove(u.id, hut.x, hut.z);
    f.say('C2', desk ? 'The desk called them back. Secure the camp.' : 'The surveyors are falling back to their hut.');
  }
  if (!f.crew('C2').some(armed) || f.hostile('C2', 12)) {
    f.guide('Secure the brace camp with an armed ground unit.', 'Column withdrawing', [['C2', 'Secure camp']]);
    return false;
  }
  f.say('C2', 'Second whistle. The salt shelf is slipping. Take the wards to high limestone.');
  return true;
}

const wards: Rescue[] = [
  ['A2', 'E5', 'Warm ward'],
  ['C3', 'E5', 'Shared ward'],
  ['C4', 'E5', 'Small ward'],
];
function evacuate(f: Field) {
  const { engine, sim } = f;
  const { saved, moving, markers } = rescue(f, wards, (from, crew) => {
    const group = crew.filter(armed);
    const key = 'ch06:awake:' + from;
    if (!engine.getFlag(key) && crew.some(mite)) engine.setFlag(key, true);
    const grazer = engine.getFlag(key) && crew.find((u) => u.type === 'harvester');
    return grazer || (group.length >= 4 ? group[0] : undefined);
  });
  const previous = f.state.counters['ch06:evacuation'] ?? 0;
  const limit = engine.difficulty === 'gentle' ? 360000 : 300000;
  let elapsed = previous;
  if (moving || previous) {
    elapsed += stepMs(f);
    engine.setCounter('ch06:evacuation', elapsed);
    if (previous < 90000 && elapsed >= 90000) {
      f.say('B4', 'The blue channel is rising. Keep the ferry trail clear.');
      if (engine.difficulty === 'hard') spawnCrew(sim, 1, 'D1', ['droid', 'droid'], 'D3');
    }
    if (previous < limit - 120000 && elapsed >= limit - 120000)
      f.say('D3', 'Two minutes left. Keep the ferry trail open for the last wards.');
    if (elapsed >= limit && saved < 3) engine.setFlag('ch06:flooded', true);
  }
  if (saved === 3) {
    f.say('E5', 'All three wards safe. The little welding spider is waving both arms.');
    return true;
  }
  f.guide(
    moving
      ? 'Bring the marked escorts to E5. Each remaining ward needs four fighters or a Mite and Grazer.'
      : 'Gather four fighters at a ward, or wake it with a Mite and send a Grazer. The tide starts at first pickup.',
    saved + '/3 safe · ' + Math.ceil((limit - elapsed) / 1000) + ' s',
    markers
  );
  return false;
}

const gangs: Rescue[] = [
  ['A3', 'A5', 'West gang'],
  ['E3', 'E5', 'East gang'],
  ['C3', 'C5', 'Middle gang'],
];
function evacuationBoards(f: Field) {
  const { engine, sim } = f;
  const { saved, moving, markers } = rescue(f, gangs, (from, crew) => {
    if (from !== 'C3') return crew.find(armed);
    if (!engine.getFlag('litter:A3:safe') || !engine.getFlag('litter:E3:safe')) return;
    // The Hive-Titan carries no gun of its own; its size alone gets the gang down the road.
    const titan = crew.find((u) => u.type === 'leviathan');
    const guards = crew.filter(armed);
    return titan ?? (guards.length >= 4 ? guards[0] : undefined);
  });
  for (const [from, gate] of [
    ['A3', 'A4'],
    ['E3', 'E4'],
  ] as const) {
    if (!engine.getFlag('litter:' + from) || engine.getFlag('ch08:escorts:' + gate)) continue;
    engine.setFlag('ch08:escorts:' + gate, true);
    spawnCrew(sim, 1, from === 'A3' ? 'B3' : 'D3', ['droid', 'droid', 'rocket'], gate);
    f.say(gate, 'Long Mother’s escorts are heading for the gate.');
  }
  if (saved === 3) return true;
  f.guide(
    saved === 2
      ? moving
        ? 'Escort the last eight workers down the middle road to C5.'
        : 'Bring a Hive-Titan or four ground fighters to C3 for the middle gang.'
      : 'Escort the west gang from A3 to A5 and the east gang from E3 to E5. Clear each gate for its workers.',
    saved * 8 + '/24 safe',
    markers.filter(([c]) => c !== 'C3' || saved === 2)
  );
  return false;
}

function galleries(f: Field) {
  const { sim, engine } = f;
  const markers: Marker[] = [];
  const gates = ['A4', 'E4'] as const;
  for (const gate of gates) {
    if (f.visited(gate)) continue;
    const crew = f.crew(gate);
    const braced = crew.some((u) => u.type === 'siege') || crew.filter(mite).length >= 2;
    if (!braced || f.hostile(gate, 12)) markers.push([gate, 'Brace · Mortar or 2 Mites']);
    else {
      f.visit(gate);
      f.say(gate, 'The gallery is down. Keep the middle road clear.');
    }
  }
  if (markers.length) {
    f.guide(
      'Bring a Spore-Mortar or two Weaver Mites to each outer gate to pull the braces.',
      2 - markers.length + '/2 closed',
      markers
    );
    return false;
  }
  const key = 'ch08:hold';
  const elapsed = f.state.counters[key] ?? 0;
  if (!engine.getFlag('ch08:finalGuard')) {
    for (const [from, gate] of [
      ['A3', 'A4'],
      ['E3', 'E4'],
    ] as const)
      spawnCrew(sim, 1, from, engine.difficulty === 'gentle' ? ['tank'] : ['tank', 'tank'], gate);
    f.say('C4', 'The last guards are coming to lift the braces.');
    engine.setFlag('ch08:finalGuard', true);
  }
  for (const gate of gates)
    if (!f.crew(gate, 14).some(armed) || f.hostile(gate, 12)) markers.push([gate, 'Defend brace']);
  if (elapsed < 60000 || markers.length) {
    if (!markers.length) engine.setCounter(key, elapsed + stepMs(f));
    f.guide(
      'Keep an armed guard at both braces and drive back Long Mother’s guards.',
      Math.max(0, Math.ceil((60000 - elapsed) / 1000)) + ' s',
      markers.length
        ? markers
        : [
            ['A4', 'Guard brace'],
            ['E4', 'Guard brace'],
          ]
    );
    return false;
  }
  if (f.crew('C4', 13, true).some((u) => !u.flying)) {
    f.guide('Withdraw the last ground crew from C4 so Long Mother can enter.', 'Middle road occupied', [
      ['C4', 'Clear the road'],
    ]);
    return false;
  }
  f.say('C4', 'The middle road is open. She’s coming through.');
  return true;
}

export const chitinRescues: OperationGoals = {
  'chitin-03:evacuate-clutches': { title: 'Bring the living clutches home', step: milkTeeth },
  'chitin-06:repel-survey-column': { title: 'Drive the survey column back from the brace camp', step: repel },
  'chitin-06:evacuate-three-wards': { title: 'Evacuate three wards to high limestone', step: evacuate },
  'chitin-08:evacuate-work-gangs': {
    title: 'Escort all three work gangs through the mine mouths',
    step: evacuationBoards,
  },
  'chitin-08:collapse-side-galleries': {
    title: 'Close both side galleries and leave the middle open',
    step: galleries,
  },
};
