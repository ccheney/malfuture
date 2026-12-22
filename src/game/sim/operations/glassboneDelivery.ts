import type { SurveyGridCoord as Coord } from '../../campaign/types.js';
import { attach, detach } from '../campaignFieldOps.js';
import { spawnCrew } from './encounter.js';
import type { OperationContext as Shift, OperationGoals } from './types.js';

export const ground = (c: Shift, at: Coord) =>
  c.crew(at).filter((u) => !u.flying && u.boardTargetId == null && !(u.empTimer > 0));

// followCargo owns all drops and recoveries, including restored saves. Always
// check the live holder, never the first friendly unit through a checkpoint.
function carrier(c: Shift) {
  const unit = c.sim.unitById.get(Number(c.engine.getFlag('cargo:unit')));
  if (!unit || unit.dead || unit.hp <= 0 || unit.team !== 0 || unit.isDecoy) return;
  if (c.state.counters['gb:unclaimed']) {
    c.engine.setCounter('gb:unclaimed', 0);
    c.engine.setFlag(
      c.engine.scenarioId === 'glassbone-06'
        ? 'glassbone.m6.floating_lens_recovered'
        : 'glassbone.m9.threshold_recovery_verified',
      true
    );
  }
  return unit;
}

function hold(c: Shift, key: string, ready: boolean) {
  const previous = c.state.counters[key] ?? 0;
  const ms = ready ? previous + Math.round(c.dt * 1000) : 0;
  if (ms !== previous) c.engine.setCounter(key, ms);
  return ms;
}

// A single collector races the rescue crew. Only its exit is public. While
// the parcel is in transit we remove the recovery pin, so it cannot track an
// enemy through fog. Intercepting it creates a fresh drop at the last fix.
function repossession(c: Shift, exit: 'E5' | 'D1') {
  const { sim, engine: e } = c;
  const lens = exit === 'E5';
  const name = lens ? 'Pell’s lens' : 'the Bell';
  const location = sim.map.campaign.cells[exit].worldCenter;
  const agent = Number(e.getFlag('gb:collector'));
  const unit = sim.unitById.get(agent);
  const alive = unit && unit.team === 1 && !unit.dead && unit.hp > 0;
  if (e.getFlag('gb:confiscated')) {
    if (alive) {
      unit.stealthed = false;
      unit.exposedTimer = Math.max(unit.exposedTimer ?? 0, 2 * c.dt);
      e.setFlag('cargo:x', unit.x);
      e.setFlag('cargo:z', unit.z);
      const arrived = Math.hypot(unit.x - location.x, unit.z - location.z) < 8;
      const ms = hold(c, 'gb:customs', arrived && !ground(c, exit).length);
      if (ms >= 10000) e.setFlag(lens ? 'gb06:seized' : 'gb09:seized', true);
      c.guide(
        'Intercept the collector carrying ' + name + '. Hold the exit to block the transfer.',
        ms > 0 ? Math.ceil((10000 - ms) / 1000) + 's to stop them' : 'Seized',
        [[exit, 'Block exit']]
      );
      return;
    }
    e.setFlag('gb:confiscated', false);
    e.setFlag('cargo:dropped', true);
    c.say(exit, 'The collector is down. Recover ' + name + '.');
  }
  const x = Number(e.getFlag('cargo:x')),
    z = Number(e.getFlag('cargo:z'));
  const ms = hold(c, 'gb:unclaimed', true);
  if (!agent && ms >= 15000) {
    const [runner] = spawnCrew(sim, 1, exit, [lens ? 'skimmer' : 'engineer']);
    if (runner) {
      e.setFlag('gb:collector', runner.id);
      sim.issueMove(runner.id, x, z);
      c.say(exit, 'Index dispatched a collector. Get to ' + name + ' first.');
    }
  }
  if (alive && Math.hypot(unit.x - x, unit.z - z) <= 5.5) {
    e.setFlag('gb:confiscated', true);
    e.setFlag('cargo:dropped', false);
    sim.issueMove(unit.id, location.x, location.z);
    c.say(exit, 'Index has ' + name + '. Block the exit at ' + exit + '.');
    return;
  }
  if (alive && unit.state === 'IDLE') sim.issueMove(unit.id, x, z);
  c.guide(
    lens ? 'Recover Pell’s lens from the water.' : 'Send a spare Gyro-Node to recover the Bell.',
    !agent
      ? 'Collector in ' + Math.ceil(Math.max(0, 15000 - ms) / 1000) + 's'
      : alive
        ? 'Collector coming'
        : 'Recover cargo',
    []
  );
}

function well(c: Shift) {
  const { engine: e, sim } = c;
  const lens = carrier(c);
  if (!lens) {
    hold(c, 'gb06:photo', false);
    repossession(c, 'E5');
    return false;
  }
  if (!e.getFlag('gb06:launch')) {
    e.setFlag('gb06:launch', true);
    spawnCrew(sim, 1, 'E4', e.difficulty === 'hard' ? ['skimmer', 'skimmer'] : ['skimmer'], 'E1');
    c.say('E2', 'Index has launched seizure boats. Keep Pell behind the escort.');
  }
  if (!c.visited('E2')) {
    if (!ground(c, 'E2').includes(lens)) {
      c.guide('Bring Pell’s lens up the tile ramp.', 'Lens aboard', [['E2', 'Tile ramp']]);
      return false;
    }
    c.visit('E2');
  }

  if (!c.visited('E1')) {
    const atWell = ground(c, 'E1').includes(lens);
    const contested = atWell && c.hostile('E1');
    const ms = hold(
      c,
      'gb06:photo',
      atWell && !contested && lens.state === 'IDLE' && Math.hypot(lens.vx, lens.vz) < 0.2
    );
    if (ms < 5000) {
      c.guide(
        contested
          ? 'Clear the seizure boats from the well.'
          : 'Stop Pell at the dry well for a steady picture of the lift.',
        Math.floor(ms / 1000) + '/5s in focus',
        [['E1', contested ? 'Clear well' : 'Photograph lift']]
      );
      return false;
    }
    c.visit('E1');
    e.setFlag('glassbone.m6.photo_recovered', true);
    c.say('E1', 'The lift’s empty. Get the lens back to the dock.');
    spawnCrew(sim, 1, 'E5', ['skimmer'], 'A3');
  }
  const back = ground(c, 'A3').includes(lens);
  if (back && !c.hostile('A3')) {
    detach(sim, lens.id);
    c.visit('A3');
    c.say('A3', 'Pell is home. Put her through to the public line.');
    return true;
  }
  c.guide('Escort Pell back to the dock and clear the police launch.', 'Print aboard', [
    ['A3', back ? 'Clear dock' : 'Bring Pell home'],
  ]);
  return false;
}

function lift(c: Shift) {
  const tech = ground(c, 'A4').find((u) => u.type === 'engineer');
  if (!tech) {
    c.guide('Take a Gyro-Node to the freight desk to lift the Bell.', '', [['A4', 'Gyro-Node']]);
    return false;
  }
  attach(c.sim, tech, 'Singularity Core');
  c.visit('A4');
  c.say('A4', 'Thirty-one kilos. They can see the beacon. Keep the carrier covered.');
  return true;
}

function bearer(c: Shift) {
  const unit = carrier(c);
  if (!unit) {
    repossession(c, 'D1');
    return;
  }
  unit.stealthed = false;
  unit.exposedTimer = Math.max(unit.exposedTimer ?? 0, 2 * c.dt);
  return unit;
}

const bolts = [
  ['B3', 'B4'],
  ['C3', 'C4'],
  ['D3', 'D4'],
] as const;
function shutters(c: Shift) {
  const { sim, engine: e } = c;
  const unit = bearer(c);
  if (!unit) return false;
  // Save progress by sill as well as bolt. Older checkpoints recorded a
  // visit to the bolt only, sometimes before the carrier had left A4.
  const index = bolts.findIndex(([, sill]) => !c.visited(sill));
  if (index < 0) return true;
  const [bolt, sill] = bolts[index];
  const wing = ground(c, bolt).some((u) => u !== unit);
  const contested = wing && c.hostile(bolt);
  const atDoor = ground(c, sill).includes(unit);
  const cut = index === 2 && ground(c, 'D2').some((u) => u !== unit && u.type === 'engineer') && !c.hostile('D2');
  if (index === 2 && wing && !contested && !e.getFlag('gb09:reverse')) {
    e.setFlag('gb09:reverse', true);
    c.say('D3', 'The last motor runs backwards. Pull your crew off the switch.');
  }
  const armed = !!e.getFlag('gb09:reverse');
  const open = index === 2 ? cut || (armed && !c.crew(bolt).some((u) => !u.flying)) : wing && !contested;
  if (open && atDoor && !c.hostile(sill)) {
    c.visit(bolt);
    c.visit(sill);
    if (index === 1) {
      spawnCrew(sim, 1, 'C1', ['scout'], 'A1');
      spawnCrew(sim, 1, 'C5', ['droid'], e.difficulty === 'gentle' ? 'A1' : 'D4');
      c.say('C4', 'Two receiver teams on the line. Keep the yard and the Bell covered.');
    } else
      c.say(
        sill,
        index === 0 ? 'First shutter wedged open. The crew can move.' : 'Last shutter clear. The plate is ready.'
      );
    return index === 2;
  }
  const action = open
    ? 'Bring the Bell through the open shutter and clear the drying hall.'
    : index === 2
      ? armed
        ? 'Withdraw everyone from D3 or cut the motor with a second Gyro-Node at D2.'
        : 'Trip the last bolt at D3 and withdraw, or cut power with a second Gyro-Node at D2.'
      : 'Clear the bolt and leave a separate crew on it while the carrier crosses the hall.';
  c.guide(action, index + '/3 halls', [
    [bolt, contested ? 'Clear bolt' : index === 2 ? (armed ? 'Withdraw' : 'Trip bolt') : 'Hold bolt'],
    [sill, atDoor ? 'Secure hall' : 'Bring the Bell'],
    ...(index === 2 && !open ? [['D2', 'Cut power'] as const] : []),
  ]);
  return false;
}

function receipt(c: Shift) {
  const { sim, engine: e } = c;
  const unit = bearer(c);
  const atPlate = ground(c, 'E4');
  const ready = !!unit && atPlate.includes(unit) && !c.hostile('E4');
  // Wait for the receiving party at the filter. A courier driving through
  // the box cannot sign for both sides. The receiver is a real allied unit.
  let mantis = sim.unitById.get(Number(e.getFlag('gb09:mantis')));
  if (ready && (!mantis || mantis.dead || mantis.hp <= 0)) {
    [mantis] = spawnCrew(sim, 0, 'E5', ['droid'], 'E4');
    if (mantis) {
      e.setFlag('gb09:mantis', mantis.id);
      e.setFlag('campaign:named_unit:' + mantis.id, 'MANTIS STALKER');
      c.say('E4', 'Keep the weight on the plate. The Stalker is coming up from the mine.');
    }
  }
  if (mantis) {
    // Keep the visible ally out of the Collective's optical cloak.
    mantis.stealthed = false;
    mantis.exposedTimer = Math.max(mantis.exposedTimer ?? 0, 2 * c.dt);
  }
  const signed = ready && !!mantis && atPlate.includes(mantis) && unit.state === 'IDLE' && mantis.state === 'IDLE';
  const ms = hold(c, 'gb09:signature', signed);
  if (ms >= 3000 && unit && mantis) {
    detach(sim, unit.id);
    e.setAttachedParcel('carrier_' + mantis.id, 'Singularity Core');
    c.visit('E4');
    c.say('E4', 'Pell, I saw the Stalker take it. The weight is off the plate.');
    return true;
  }
  if (unit)
    c.guide(
      ready
        ? 'Keep the Gyro-Node and the Mantis Stalker on the plate until the weight transfers.'
        : 'Clear the filter plate and set the Bell down for the Mantis Stalker.',
      Math.floor(ms / 1000) + '/3s receipt',
      [['E4', ready ? 'Take receipt' : 'Set down Bell']]
    );
  return false;
}
export const glassboneDeliveries: OperationGoals = {
  'glassbone-06:escort-pell-well': { title: 'Photograph the lift and bring Pell home', step: well },
  'glassbone-09:lift-core': { title: 'Lift the Bell with a Gyro-Node', step: lift },
  'glassbone-09:open-shutters': { title: 'Carry the Bell through all three drying halls', step: shutters },
  'glassbone-09:handoff-filter-plate': { title: 'Witness the handover to the Mantis Stalker', step: receipt },
};
