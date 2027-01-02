import { armed, distance, seconds, type Battle } from '../battle.js';
import { aliveBed, grow, scorch } from '../brood/colony.js';
import { orderWarGroup } from '../../warEnemy/index.js';
import { vault } from './custody.js';
import { finalBattle, seizeControl } from './transfer.js';

// A film cannot decide which of the four armies survives the opening.
// Every shot below comes from a living gun and can be interrupted.
function openingClash(b: Battle) {
  const pylon = b.building('shield'),
    spot = b.building('spot');
  const guns = b.units.filter((u) => u.team === 2 && u.type === 'siege' && armed(u) && u.empTimer <= 0);
  const wreck = b.units.find((u) => u.team === 4 && u.type === 'towrig' && armed(u) && distance(u, b.at('C2')) < 30);
  const tank = b.units.find((u) => u.team === 1 && u.type === 'tank' && armed(u) && distance(u, b.at('C2')) < 30);
  if (wreck && tank && b.elapsed < 5) {
    b.fx('tow', wreck, tank, 3, b.elapsed / 5);
    if (b.once('hook')) b.send(tank.id, 'C1');
    if (guns[0] && b.elapsed > 2 && b.once('ambush')) {
      b.fx('strike', guns[0], wreck, 5, 1, true);
      b.sim.damageUnit(wreck, 1850, guns[0]);
      b.cue('hit');
    }
  }
  if (!spot || spot.team !== 2 || !guns.length) return '';
  // The scout located the spotter above the western seam. Using that
  // route to kill it now costs the brood its best approach for healing.
  const fed = aliveBed(b, 'B3', 11);
  if (b.action('blind-west', 'Burn B3 to kill the C2 spotter', 'B3', fed, 'Vein exhausted')) {
    scorch(b, 'B3', 14);
    b.strike(spot);
    b.scan('C2', 4);
    b.say('C2', 'Without their spotter, the west guns can’t aim.', 'breach');
    return '';
  }
  if (spot.empTimer > 0 || spot.poweredOff) return '';
  const ranging = pylon?.team === 1;
  const cell = ranging ? 'D2' : 'C3';
  const target = ranging ? pylon : b.at(cell);
  // Each new target receives a complete warning, even when a rival
  // destroys the pylon with a shell already in the air.
  if (b.flag('batteryTarget') !== cell) {
    b.set('batteryTarget', cell);
    b.reset('heavy', ranging ? 16 : 13);
    if (!ranging) {
      b.say('C3', 'West guns shifting to the socket.', 'rail');
      b.radio('C9', 'C3');
    }
  }
  const left = b.clock('heavy', 16);
  if (left <= 8) {
    b.fx('strike', guns[0], target, 16, 1 - left / 8);
    b.fx('warning', target, undefined, 16, 1 - left / 8, true);
    b.pin(cell, (ranging ? 'Pylon ' : 'Salvo ') + seconds(left), 'primary', true);
  }
  if (left <= 0) {
    // The battery fires on the surveyed square, never a hidden bearer.
    // An evacuated socket or a flanking brood takes no unit damage.
    if (ranging) b.strike(pylon, 1400 * guns.length, guns[0]);
    for (const u of b.units) {
      if (u.team === 2 || u.hp <= 0 || u.flying || u.garrisonedIn || distance(u, target) > 16) continue;
      b.sim.damageUnit(u, 160 * guns.length, guns[0]);
    }
    b.reset('heavy', 22);
    b.cue('volley');
  }
  return ranging ? 'West guns targeting the shield pylon.' : 'West guns targeting the socket.';
}

export const underPentad = finalBattle({
  deploy(b) {
    vault(b, 'C3', 1, ['E1', 'A1', 'C1', 'E5']);
    // A single reconnaissance pulse outlives the forward scout, long enough
    // to see the artillery ambush. Neither the vault nor a flank is revealed.
    b.scan('C2', 10, 11);
    b.health(b.post('shield', 'D2', 'Shield pylon', 1, 'power', 'support'), 1630);
    b.post('spot', 'C2', 'West spotter', 2, 'radar');
    b.post('clamps', 'E3', 'Fleet clamps', 1, 'relay_pylon', 'prize');
    b.post('west', 'B3', 'West heat sink', 2, 'power');
    b.post('east', 'D3', 'East heat sink', 1, 'power');
    b.post('tap', 'C4', 'Deep tap', 2, 'wallgate', 'prize');
    grow(b, 'C4', 15);
    grow(b, 'B3', 11);
    grow(b, 'A4', 13);
  },
  step(b, c) {
    const battery = openingClash(b);
    if (b.owns('yard')) b.mark('yard');
    const pylon = b.building('shield');
    const shield = pylon?.team === 1 && !pylon.poweredOff && pylon.empTimer <= 0 && !b.sim.teams[1].lowPower;
    const clamps = b.building('clamps');
    if (clamps?.team === 1) {
      if (!shield) {
        clamps.shieldHp = 0;
        clamps.shieldRegenDelay = 1;
      } else if (b.every('pylon', 1, 0)) clamps.shieldHp = 540;
    }
    const infest = seizeControl(b, 'clamps', 'E3', 'Clamps', 9, !clamps);
    const sinks = b.count(['west', 'east']);
    if (sinks > 0) {
      for (const [k, cell] of [
        ['west', 'B3'],
        ['east', 'D3'],
      ] as const) {
        if (b.disabled(k) && b.once('crack:' + k)) {
          b.blast(cell, 12, 420, 0);
          grow(b, cell, 13);
          b.say(cell, 'A new root bed is growing through the broken heat sink.', 'breach');
        }
      }
    }
    const tapped = seizeControl(b, 'tap', 'C4', 'Deep tap', 7);
    b.targets('west', 'east');
    if (
      !b.owns('yard') &&
      !b.units.some((u) => u.team === 0 && armed(u)) &&
      !b.buildings.some((x) => x.team === 0 && x.hp > 0 && ['droidbay', 'factory'].includes(x.type))
    )
      b.fail('The last brood chamber went cold.');
    return {
      A: {
        label: 'Seed the flagship',
        cell: 'E3',
        condition: infest,
        reason: clamps ? 'Infest clamps' : 'Anchor wreck with Mite',
        cost: 'Send the brood aboard the flagship through the clamps.',
      },
      B: {
        label: 'Rupture the vein',
        cell: 'C4',
        condition: tapped && sinks === 2,
        reason: sinks < 2 ? 'Break both heat sinks' : 'Take the tap',
        cost: 'Blast all four enemy junctions.',
      },
      pressure:
        battery ||
        (c.owner === 0 || infest
          ? 'Every live junction can power a hostile purge.'
          : shield
            ? 'D2 protects the clamps.'
            : 'Losing the pylon exposed the clamps.'),
      metric: sinks + '/2 sinks · ' + (infest ? 'Clamps infested' : 'Clamps contested'),
    };
  },
  counter(b, plan) {
    for (let i = 1; i <= 4; i++) orderWarGroup(b.sim, i, i % 2 === 0 ? 'C3' : plan === 'A' ? 'E3' : 'C4', 'attack');
  },
  resolve(b, plan) {
    if (plan === 'A') {
      grow(b, 'E3', 29);
      b.spawn(0, 'E3', ['droid', 'droid', 'droid', 'droid', 'tank']);
      b.strike('shield');
      b.strike('link1');
    } else {
      for (const cell of ['C4', 'D3', 'B3', 'C1', 'A1', 'E1', 'E5'] as const) {
        scorch(b, cell, 30);
        b.blast(cell, 28, 4800, 0);
      }
    }
  },
});
