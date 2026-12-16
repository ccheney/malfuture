import { TILE_SIZE } from '../../../engine/math.js';
import type { SurveyGridCoord as Coord } from '../../campaign/types.js';
import { CRYSTAL_VIRIDIAN, getCrystalUnitValue } from '../../crystalSim.js';
import { chitinNests, deliveryAt, friendly, load, looseCrystal, takeLoad } from './chitinNests.js';
import { chitinRescues } from './chitinRescues.js';
import { spawnCrew } from './encounter.js';
import { attach, detach } from '../campaignFieldOps.js';
import { HARV_STATE } from '../harvesters.js';
import type { Field as World, OperationContext as Field, OperationGoals } from './types.js';

type Marker = [Coord, string];
const ground = (f: Field, c: Coord) => f.crew(c).filter((u) => !u.flying && !u.isBroodling);
const held = (f: Field, c: Coord) => ground(f, c).length > 0 && !f.hostile(c, 10);
const fans = ['C4', 'A2', 'E2'] as const;

export function chitinSetup(sim: World) {
  const engine = sim.campaignRuntime!;
  switch (engine.scenarioId) {
    case 'chitin-01':
      if (engine.difficulty === 'gentle') {
        spawnCrew(sim, 1, 'C4', ['droid']);
        spawnCrew(sim, 1, 'B4', ['droid']);
      } else spawnCrew(sim, 1, 'C4', ['droid', 'droid']);
      break;
    case 'chitin-04':
      spawnCrew(sim, 1, 'A2', ['droid']);
      spawnCrew(sim, 1, 'C1', ['droid', 'droid']);
      break;
    case 'chitin-06':
      spawnCrew(sim, 0, 'A4', ['engineer', 'droid', 'droid', 'tank', 'rocket', 'rocket']);
      spawnCrew(sim, 0, 'B5', ['tank', 'tank', 'rocket', 'rocket', 'harvester']);
      break;
    case 'chitin-07':
      for (const point of ['B5', 'D5'] as const)
        spawnCrew(sim, 0, point, ['droid', 'droid', 'droid', 'droid', 'engineer', 'rocket']);
      break;
    case 'chitin-08':
      for (const ledge of ['B4', 'D4'] as const)
        spawnCrew(sim, 0, ledge, ['droid', 'droid', 'rocket', 'rocket', 'rocket', 'tank', 'engineer', 'gunship']);
      spawnCrew(sim, 0, 'C5', ['tank']);
      break;
    case 'chitin-09':
      spawnCrew(sim, 0, 'A4', ['tank', 'engineer', 'engineer', 'droid', 'droid', 'droid', 'droid']);
      spawnCrew(sim, 1, 'E3', ['droid', 'droid']);
      spawnCrew(sim, 1, 'E2', ['scout', 'droid']);
      break;
  }
}

function mend(f: Field) {
  const { engine, sim } = f;
  const wounded = sim.units.filter((u) => friendly(u) && engine.getFlag('stalker:' + u.id) && u.hp < u.maxHp);
  for (const u of wounded) if (!engine.getFlag('ch01:wound:' + u.id)) engine.setFlag('ch01:wound:' + u.id, true);
  const markers: Marker[] = [];
  for (const c of ['A3', 'E3'] as const) {
    if (!f.visited(c) && ground(f, c).some((u) => engine.getFlag('stalker:' + u.id) && u.hp >= u.maxHp)) f.visit(c);
    if (!f.visited(c)) markers.push([c, 'Living green']);
  }
  const healed = sim.units.some((u) => friendly(u) && engine.getFlag('ch01:wound:' + u.id) && u.hp >= u.maxHp);
  if (!markers.length && (healed || !wounded.length)) return true;
  if (!markers.length) markers.push(['A3', 'Mend here'], ['E3', 'Mend here']);
  f.guide('Visit both green patches with the search party. Let an injured Stalker mend completely.', '', markers);
  return false;
}

function scan(f: Field) {
  const ready = f.sim.buildings.some(
    (b) => b.team === 0 && b.type === 'radar' && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !b.poweredOff
  );
  if (
    ready &&
    f.sim.reconZones.some(
      (z) =>
        z.team === 0 &&
        fans.some((c) => {
          const p = f.sim.map.campaign.cells[c].worldCenter;
          return Math.hypot(z.x - p.x, z.z - p.z) <= z.radiusTiles * TILE_SIZE;
        })
    )
  )
    return true;
  if (!ready) f.guide('Grow a Neural Cortex-Spire and keep it powered.', '', [['B4', 'Cortex-Spire']]);
  else
    f.guide(
      'Use Pheromone Echolocation over a fan to find the covered air shafts.',
      '',
      fans.map((c) => [c, 'Scan shaft'])
    );
  return false;
}

function cathedral(f: Field) {
  const powered =
    !f.sim.teams[0].lowPower &&
    f.sim.buildings.some(
      (b) => b.team === 0 && b.type === 'tech' && b.hp > 0 && (b.buildProgress ?? 1) >= 1 && !b.poweredOff
    );
  if (powered && f.sim.strategy.getDoctrineBonuses?.(0)?.doctrineId) return true;
  f.guide(powered ? 'Choose Bio-Vitrix Symbiosis or Hyper-Brood Swarm.' : 'Grow and power the Synapse Cathedral.', '', [
    ['B5', powered ? 'Choose doctrine' : 'Cathedral'],
  ]);
  return false;
}

function takeBell(f: Field) {
  const carrier = ground(f, 'A3').find((u) => u.type === 'droid' && !f.sim.legends.special(u.id));
  if (!carrier) {
    f.guide('Bring a Mantis Stalker to the concrete plate at A3.', '', [['A3', 'Stalker · take Bell']]);
    return false;
  }
  attach(f.sim, carrier, 'Singularity Core');
  f.visit('A3');
  f.say('A3', 'The Bell is aboard. Eat a road ahead of the carrier.');
  return true;
}

function handoff(f: Field) {
  const { engine, sim } = f;
  if (!engine.getFlag('ch09:receivers')) {
    engine.setFlag('ch09:receivers', true);
    spawnCrew(sim, 1, 'D5', ['droid', 'scout'], 'D3');
    f.say('D3', 'The inspection party is coming up from the coal lift.');
  }
  const id = Number(engine.getFlag('cargo:unit'));
  if (!id) {
    f.guide('Send a Mantis Stalker to recover the Bell before heading to the mine ramp.', 'Carrier lost', []);
    return false;
  }
  if (ground(f, 'E3').some((u) => u.id === id) && !f.hostile('E3', 13)) {
    detach(sim, id);
    f.visit('E3');
    f.say('E3', 'The truck is here. The Bell is on the upper plate.');
    return true;
  }
  f.guide('Drive the receivers off the upper plate. Bring the Bell carrier to E3.', '', [
    ['E3', 'Clear ramp · deliver Bell'],
  ]);
  return false;
}

function ventilation(f: Field) {
  const { sim, engine } = f;
  const mite = sim.units.find((u) => friendly(u) && u.type === 'engineer');
  if (mite && engine.getFlag('campaign:named_unit:' + mite.id) === 'TRAPPED WEAVER MITE') {
    engine.setFlag('campaign:named_unit:' + mite.id, 'WEAVER MITE');
    f.say('B4', 'The Mite is free. The south hire desk still has our receipt.');
  }
  const vented = held(f, 'B2') || held(f, 'D2');
  const markers: Marker[] = [];
  for (const c of fans) {
    if (f.visited(c)) continue;
    const crew = ground(f, c);
    const ready = c === 'C4' || (c === 'A2' ? crew.some((u) => u.type !== 'engineer') || held(f, 'A1') : vented);
    if (ready && crew.some((u) => u.type === 'engineer') && !f.hostile(c, 10)) {
      f.visit(c);
      f.say(
        c,
        c === 'C4'
          ? 'South fan turning. Eighty-three years of change just fell out.'
          : c === 'A2'
            ? 'West shutter open. The wool gallery has air.'
            : 'East fan turning. The last dust is blowing out.'
      );
    } else markers.push([c, c === 'A2' ? 'Mite + escort' : c === 'E2' && !vented ? 'Vent first' : 'Weaver Mite']);
  }
  const remaining = markers.length;
  if (!remaining) return true;
  if (!f.visited('A2') && !held(f, 'A1')) markers.push(['A1', 'Flank west']);
  if (!f.visited('E2') && !vented) markers.push(['B2', 'Vent east'], ['D2', 'Vent east']);
  const text = !mite
    ? 'Train a Weaver Mite at the Larval Incubator.'
    : !f.visited('A2')
      ? 'Take each fan with a Weaver Mite. At A2 bring an escort or hold the A1 ramp.'
      : !f.visited('E2')
        ? 'Keep a unit on B2 or D2 to vent the dust while a Weaver Mite takes E2.'
        : 'Clear the hire desk for a Weaver Mite at C4.';
  f.guide(text, 3 - remaining + '/3 fans', markers);
  return false;
}

// Cargo custody makes Tik follow a particular escort, including the
// ordinary recovery order if that escort is lost between the two doors.
function wetHarness(f: Field) {
  const { engine, sim } = f;
  if (!engine.getFlag('cargo:unit')) {
    if (engine.getFlag('cargo:dropped')) {
      f.guide('Send a ground unit to pick up Tik at the drop.', 'Escort lost', []);
      return false;
    }
    const stalker = ground(f, 'C3').find((u) => u.type === 'droid' && !sim.legends.special(u.id));
    if (!stalker) {
      f.guide('Meet Tik with a Mantis Stalker in the fern lobby.', '', [['C3', 'Meet Tik']]);
      return false;
    }
    attach(sim, stalker, 'Tik');
    f.visit('C3');
    f.say('C3', 'Tik is aboard. The flaps spring shut when the operator leaves.');
  }
  const lift = Object.values(f.state.sideJobs).some((job) => job.status === 'completed');
  const open = held(f, 'C2') || (lift && held(f, 'B1'));
  const markers: Marker[] = [['C1', 'Wet harness']];
  if (!open) {
    markers.push(['C2', 'Hold flaps']);
    if (lift) markers.push(['B1', 'Hold lift']);
  }
  const aboard = ground(f, 'C1').some((u) => u.id === engine.getFlag('cargo:unit'));
  if (aboard && open && !f.hostile('C1', 10)) {
    f.visit('C1');
    return true;
  }
  f.guide(
    open
      ? 'Bring Tik through the open passage to C1. Clear the change room.'
      : lift
        ? 'Keep a unit at C2 or the old union lift at B1 while Tik enters C1.'
        : 'Keep a second unit at C2 to hold the flaps while Tik enters C1.',
    open ? 'Air clear' : 'Flaps shut',
    markers
  );
  return false;
}

const beds = ['B2', 'D2', 'C4'] as const;
// Each staffed bed digests a load in parallel. Three stations can
// finish a molt in one delivery. Two retain their partial feed.
const perMolt = 3 * load;
const skinReports = [
  'The first skin drifts north. A sampler is coming from Red landing.',
  'The second skin catches on the hedge. Watch the east bed.',
  'Her eyes are open. She curled the left foot under.',
];

function molts(f: Field) {
  const { engine, sim } = f;
  const active = beds.filter((c) => held(f, c));
  const heart = held(f, 'C3');
  const ready = heart && active.length >= 2;
  const previous = f.state.counters['ch05:molts'] ?? 0;
  let phase = previous;
  let growth = f.state.counters['ch05:growth'] ?? 0;
  const exhausted = sim.crystalSim.activeCrystalCount === 0 && sim.stats[0].harvested > 0;
  const reserve = load * getCrystalUnitValue(CRYSTAL_VIRIDIAN);
  if (ready) {
    const grazer =
      sim.units.find((u) => friendly(u) && u.type === 'harvester' && u.cargo > 0 && u.state === HARV_STATE.UNLOADING) ??
      active.map((c) => deliveryAt(f, c)).find(Boolean);
    let amount = grazer ? takeLoad(grazer) : 0;
    // A long campaign can exhaust the inlet before the Cathedral goes up.
    // A delivered harvest still has a use in its processed form.
    if (!amount && exhausted && sim.teams[0].credits >= reserve) {
      sim.teams[0].credits -= reserve;
      amount = load;
    }
    if (amount) {
      growth = Math.min(perMolt * 3, growth + active.length * amount);
      engine.setCounter('ch05:growth', growth);
    }
    if (growth >= (previous + 1) * perMolt) {
      phase++;
      engine.setCounter('ch05:molts', phase);
      f.say('C3', skinReports[previous]);
      if (phase === 3) return true;
      // Each attack follows a molt. No raids accrue while the beds wait.
      if (sim.teams[1]) {
        const entry = sim.map.campaign.cells[phase === 1 ? 'A2' : 'E2'].worldCenter;
        const bed = sim.map.campaign.cells[phase === 1 ? 'B2' : 'D2'].worldCenter;
        const rival = sim.spawnUnit(1, 'droid', entry.x, entry.z);
        if (rival) sim.issueMove(rival.id, bed.x, bed.z, { attackMove: true });
      }
    }
  }
  const markers: Marker[] = [['C3', heart ? 'Heart guarded' : 'Guard heart']];
  for (const c of beds) markers.push([c, active.includes(c) ? 'Feeding bed' : 'Guard bed']);
  const text = !ready
    ? 'Guard C3 and any two beds at B2, D2 or C4 together. Drive samplers off the beds.'
    : exhausted
      ? 'The inlet is bare. The beds draw ' + reserve + ' Vitrix per load from reserves.'
      : !sim.units.some((u) => friendly(u) && u.type === 'harvester')
        ? 'Train a Grazer to bring Vitrix from A5 to the Assimilator.'
        : active.length === 3
          ? 'Deliver Grazer loads to a guarded bed or the Assimilator. All three beds are feeding.'
          : 'Grazer deliveries feed the heart. Guard all three beds to finish a molt in one load.';
  const progress = ready ? Math.round(((growth % perMolt) * 100) / perMolt) + '% fed' : active.length + '/3 beds';
  f.guide(text, phase + '/3 molts · ' + progress, markers);
  return false;
}

// The nursery at B3 supplies the base. These two small, finite clots lie
// separately on the paved crossings. Loose crystal survives on concrete
// and participates in ordinary Grazer harvesting and save restoration.
const lanes = ['B2', 'C4'] as const;
function graze(f: Field) {
  const { engine } = f;
  const carrier = engine.getFlag('cargo:unit');
  const markers: Marker[] = [];
  const north = held(f, 'C2');
  const surplus = deliveryAt(f, 'B5');
  if (surplus) {
    takeLoad(surplus);
    f.say('B5', 'The train took the surplus. The Grazer can feed again.');
  }
  let open = false;
  for (const c of lanes) {
    const left = looseCrystal(f, c, 'ch09:root:' + c, c === 'B2' ? load : load * 2);
    if (left === null) continue;
    if (left > 0) {
      markers.push([c, 'Graze · ' + left]);
      continue;
    }
    if (!f.visited(c)) {
      // A blast or a rival can clear the last handful. A friendly grazer
      // still has to sweep the exposed road before the Bell can pass.
      if (!f.crew(c, 11, true).some((u) => u.type === 'harvester')) {
        markers.push([c, 'Grazer sweep']);
        continue;
      }
      f.visit(c);
      f.say(
        c,
        c === 'B2'
          ? 'The northern root is bare. Keep the gravel switch open at C2.'
          : 'The cartway is bare. The nursery still has green.'
      );
    }
    markers.push([c, 'Core crossing']);
    if (c === 'B2' && !north) {
      markers.push(['C2', 'Hold switch']);
      continue;
    }
    open = true;
    if (ground(f, c).some((u) => u.id === carrier)) return true;
  }
  const blocked = f.sim.units.some((u) => friendly(u) && u.type === 'harvester' && u.cargo >= u.cargoCapacity);
  if (blocked && !open) markers.push(['B5', 'Empty Grazer']);
  const text = !carrier
    ? 'Recover the dropped Core with a Mantis Stalker.'
    : open
      ? 'Move the Core carrier onto a grazed crossing. Leave the nursery at B3 intact.'
      : f.visited('B2')
        ? 'Hold C2 with an escort while the Core carrier crosses B2.'
        : blocked
          ? 'Return the load or empty it at B5. Graze B2 with C2 held, or graze C4 twice.'
          : 'Harvest B2 with a Grazer and hold C2, or harvest two loads at C4 for a solo crossing.';
  f.guide(text, open ? 'Bare crossing' : f.visited('B2') ? 'Switch closed' : 'Grazer needed', markers);
  return false;
}

export const chitinGoals: OperationGoals = {
  ...chitinNests,
  ...chitinRescues,
  'chitin-01:reach-warm-spring': {
    title: 'Take at least one of the original Stalkers past the survey guards to the spring.',
    step(f) {
      if (ground(f, 'C5').some((u) => f.engine.getFlag('stalker:' + u.id))) return true;
      f.guide('Get an original Stalker to the spring. Fight through the pegs or go around the guards.', '', [
        ['C5', 'Warm spring'],
      ]);
      return false;
    },
  },
  'chitin-01:heal-on-green': { title: 'Mend the injured Stalkers on living green', step: mend },
  'chitin-04:echo-shafts': { title: 'Grow a Cortex-Spire and scan the shafts', step: scan },
  'chitin-05:power-cathedral': { title: 'Power the Cathedral and choose a doctrine', step: cathedral },
  'chitin-09:take-bell-concrete': { title: 'Take the Bell with a Mantis Stalker', step: takeBell },
  'chitin-09:handoff-mine-ramp': { title: 'Deliver the Bell to the upper plate', step: handoff },
  'chitin-04:capture-fans': { title: 'Put air through all three galleries', step: ventilation },
  'chitin-04:reach-wet-harness': { title: 'Escort Tik to the wet harness', step: wetHarness },
  'chitin-05:complete-three-molts': { title: 'Feed the heart through three molts', step: molts },
  'chitin-09:graze-dry-path': { title: 'Graze a bare crossing for the Bell', step: graze },
};
