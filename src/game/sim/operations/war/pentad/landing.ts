import { armed, distance, distanceToLine, percent, seconds, type Cell, type Battle } from '../battle.js';
import { orderWarGroup } from '../../warEnemy/index.js';
import { conduitAttack, vault } from './custody.js';
import { finalBattle, seizeControl } from './transfer.js';

function hot(b: Battle, key: string) {
  const gun = b.building(key);
  return gun?.team === 1 && !gun.poweredOff && gun.empTimer <= 0 && !b.sim.teams[1].lowPower;
}
function coastalFire(b: Battle, k: string, from: Cell, to: Cell, frequency: number) {
  if (!hot(b, k) || !hot(b, 'feed')) return;
  const left = b.clock('rail:' + k, frequency);
  if (left <= 10) {
    b.fx('laser', from, to, 11, 1 - left / 10, left < 1);
    b.pin(to, 'Battery ' + seconds(left), 'primary', true);
  }
  if (left > 0) return;
  const a = b.at(from),
    d = b.at(to);
  for (const u of b.units) {
    if (u.team === 1 || u.hp <= 0 || distanceToLine(u, a, d) > 13) continue;
    b.strike(u, u.flying ? 530 : 420);
  }
  // The firing corridor makes no distinction between brood and Directorate.
  b.cue('rail');
  b.reset('rail:' + k, frequency);
}

export const landTheFleet = finalBattle({
  deploy(b) {
    vault(b, 'D3', 1, ['A5', 'D4']);
    b.post('range', 'A3', 'Range house', 1, 'radar', 'prize');
    b.post('feed', 'B4', 'Gun feed', 1, 'power', 'hazard');
    b.post('coast', 'A5', 'Shore gun', 1, 'artillery');
    b.post('gate', 'C2', 'Gate battery', 1, 'artillery');
    b.health(b.pawn('flagship', 'E1', 'Flagship', 0, 'dropship', 'protect'), 4600);
    b.post('coupler1', 'E2', 'Fore coupler', 1, 'wallgate', 'hazard');
    b.post('coupler2', 'E2', 'Aft coupler', 1, 'wallgate', 'hazard');
    const bonus = b.past('A8', 'engines') ? 1000 : 0;
    b.health(b.pawn('flight1', 'E4', 'Transport One', 0, 'dropship', 'protect'), 2100 + bonus);
    b.health(b.pawn('flight2', 'E5', 'Transport Two', 0, 'dropship', 'protect'), 2100 + bonus);
    b.post('pad', 'C2', 'Ballast ramp', 1, 'wallgate', 'prize');
    b.spawn(0, 'D5', ['rocket', 'rocket', 'engineer']);
  },
  step(b, c) {
    const ships = ['flight1', 'flight2'];
    const landed = ships.filter((k) => b.flag('landed:' + k)).length;
    const available = ships.filter((k) => b.unit(k) || b.flag('landed:' + k)).length;
    if (!available) b.fail('Both transport groups went down over the shallows.');
    coastalFire(b, 'coast', 'A5', 'D4', 36);
    coastalFire(b, 'gate', 'C2', 'E4', 48);
    const house = seizeControl(b, 'range', 'A3', 'Range house');
    const ship = b.unit('flagship');
    const couplers = b.count(['coupler1', 'coupler2']);
    if (ship && couplers === 2 && b.once('detached')) {
      b.set('detached', true);
      b.say('E2', 'Both couplers are open, but the range house still controls the brake.', 'breach');
      b.radio('A9', 'E2');
    }
    if (ship && (!b.flag('detached') || b.flag('choice') !== 'B'))
      b.fx('tow', ship, 'E2', 8, b.flag('detached') ? 0.3 : 0.8, true);
    if (!ship && !b.flag('detached') && seizeControl(b, 'pad', 'C2', 'Emergency clamp')) b.set('ballast', true);
    conduitAttack(b, 'gallery', b.elapsed > 29, 'D4', ['tank', 'rocket', 'rocket', 'droid', 'droid'], 'D3', 14);
    conduitAttack(
      b,
      'house',
      b.elapsed > 75 && b.enemy('D4', 40).some((u) => u.team === 2),
      'A3',
      ['tank', 'droid', 'droid'],
      'A3',
      12
    );
    if (!landed && !b.flag('run')) {
      if (b.action('descent', 'Send transports', 'C2', available > 0)) b.set('run', true);
    }
    for (const [i, k] of ships.entries()) {
      const transport = b.unit(k);
      if (!transport || b.flag('landed:' + k)) continue;
      const run = b.flag('run') || b.flag('transfer');
      if (run && b.travel(k, i === 0 ? ['D3', 'C2'] : ['D4', 'C2'], false, 13)) {
        b.set('landed:' + k, true);
        b.say('C2', 'The transport has landed and opened its ramp.', 'flight');
        b.spawn(0, 'C2', ['tank', 'tank', 'engineer', 'rocket', 'rocket']);
        b.sim.issueStop(transport.id);
      }
      if (run) b.mark(k, true);
    }
    // The brake holds a detached but living flagship until a deliberate
    // release. A stray hit can expose plan B without taking A away.
    const preserve = house && !!ship;
    const sacrifice = !!b.flag('detached') || !!b.flag('ballast');
    if (ship) b.targets('coupler1', 'coupler2');
    b.targets('feed');
    if (!landed) b.pin('C2', 'Landing', 'extract');
    return {
      A: {
        label: 'Land flagship',
        impact: 'A5',
        cell: 'A3',
        condition: preserve,
        reason: ship ? 'Take range house' : 'Flagship lost',
        cost: 'Saving the flagship will cost 213 lives at Triad.',
      },
      B: {
        label: 'Cut flagship loose',
        impact: 'D4',
        cell: 'E2',
        condition: sacrifice,
        reason: ship ? 'Break both couplers' : 'Recover clamp at C2',
        cost: 'Drop the flagship into the trench to spare Triad.',
      },
      launch: landed > 0,
      pressure:
        c.owner > 0
          ? 'Cut the powered return line.'
          : !ship && !sacrifice
            ? 'We’ve lost the flagship. Take the emergency clamp at C2.'
            : hot(b, 'feed') && (hot(b, 'coast') || hot(b, 'gate'))
              ? 'The guns covering D4 and E4 both draw power from B4.'
              : 'With the guns offline, the landing approach is clear.',
      metric: landed + ' down · ' + available + ' groups · Flagship ' + percent(ship),
    };
  },
  counter(b, plan) {
    orderWarGroup(b.sim, 1, 'C2', 'attack');
    orderWarGroup(b.sim, 2, plan === 'A' ? 'A3' : 'E2', 'attack');
  },
  resolve(b, plan) {
    if (plan === 'A') {
      b.blast('A5', 36, 8000, 0);
      b.strike('gate');
      b.strike('feed');
    } else {
      b.strike('flagship');
      b.blast('D4', 32, 8200, 0);
    }
  },
});

export const grandTheftOrbit = finalBattle({
  deploy(b) {
    vault(b, 'C1', 1, ['A1', 'C5']);
    b.health(b.pawn('cradle', 'C3', 'Booster cradle', 0, 'logistics', 'protect'), 5600);
    b.post('moor1', 'A1', 'Mooring', 1, 'turret');
    b.post('moor2', 'B1', 'Mooring', 1, 'turret');
    b.post('toll1', 'B2', 'Toll anchor', 1, 'power');
    b.post('toll2', 'D2', 'Toll anchor', 1, 'power');
    b.post('toll3', 'C4', 'Toll anchor', 1, 'power');
    b.post('collar', 'C1', 'Landing collar', 1, 'wallgate', 'prize');
  },
  step(b, c) {
    const rigs = b.units.filter(
      (u) => u.team === 0 && u.hp > 0 && !u.isDecoy && (u.type === 'towrig' || u.type === 'leviathan')
    );
    const load = b.unit('cradle');
    const reclaimWindow = b.gentle ? 58 : b.hard ? 34 : 42;
    const moors = b.count(['moor1', 'moor2']),
      tolls = b.count(['toll1', 'toll2', 'toll3']);
    let locked = false;
    if (!load) b.fail('The brood consumed the booster cradle.');
    else {
      const id = b.n('haul'),
        rig = rigs.find((u) => u.id === id);
      const free = rigs.find((u) => distance(load, u) < 18);
      if (!rig && id !== 0) {
        b.set('haul', 0);
        b.send(load.id, 'C3');
        b.say('C3', 'The cable snapped and the cradle is rolling into the passing bay.', 'tow');
      }
      if (rig) {
        b.fx('tow', rig, load, 5, 0.9, true);
        if (distance(load, rig) > 6 && b.every('follow', 1, 0)) b.send(load.id, rig);
        if (b.action('throw', 'Release tow', b.cell(rig))) {
          b.set('haul', 0);
          b.sim.issueStop(load.id);
        }
      } else if (
        b.action('hitch', 'Attach salvage cable', b.cell(load), !!free, 'Tow-Rig or War-Rig within 18 m') &&
        free
      ) {
        b.set('haul', free.id);
        b.cue('tow');
        b.radio('R9', b.cell(load));
        b.save(1);
      }
      const collar = seizeControl(b, 'collar', 'C1', 'Landing collar');
      locked = collar && b.near('cradle', 'C1', 22) && !!rig && distance(rig, load) < 22;
      if (locked && !b.flag('bite')) {
        b.set('bite', true);
        b.say('C1', 'The collar locked and lifted the drive wheels off the road.', 'load');
      }
      if (!rigs.length && !b.buildings.some((x) => x.team === 0 && x.hp > 0 && ['yard', 'factory'].includes(x.type)))
        b.fail('We lost the last tractor and had no machine shop to build another.');
      const thieves = b.enemy(load, 11).filter((x) => x.team === 1 && armed(x));
      const claim = b.hold('reclaim', !!thieves.length && !b.troops(load, 16).some(armed), reclaimWindow, 1);
      if (claim > 0 && !b.flag('boarding')) {
        b.set('boarding', true);
        b.say(load, 'Drive the Aurelia boarding party off the cradle.', 'tow');
      } else if (!claim && b.flag('boarding')) {
        b.set('boarding', false);
        b.say(load, 'Boarding party clear.', 'static');
      }
      if (claim >= reclaimWindow) b.fail('Aurelia recovered the cradle.');
      if (claim > 0) b.fx('warning', load, undefined, 12, claim / reclaimWindow);
      b.mark('cradle', claim > 0 || load.hp < load.maxHp / 2);
    }
    conduitAttack(b, 'back', b.elapsed > 34 && !b.owns('yard'), 'E4', ['tank', 'tank', 'rocket', 'rocket'], 'C3', 11);
    conduitAttack(b, 'bay', b.elapsed > 62, 'C3', ['tank', 'droid', 'droid', 'droid'], 'C1', 16);
    const warRig = rigs.find((u) => u.type === 'leviathan' && distance(u, b.at('C1')) < 26);
    if (
      !rigs.some((u) => u.type === 'leviathan') &&
      locked &&
      b.action(
        'rebuild-rig',
        'Weld rig from toll scrap',
        'C1',
        tolls > 0 && !b.flag('spare'),
        'One broken anchor required'
      )
    ) {
      b.set('spare', true);
      b.spawn(0, 'C1', ['leviathan']);
    }
    b.targets('moor1', 'moor2', 'toll1', 'toll2', 'toll3');
    return {
      A: {
        label: 'Steal the foundry',
        impact: 'C5',
        cell: 'C1',
        condition: locked && moors === 2 && !!warRig,
        reason: !locked ? 'Cradle at collar' : moors < 2 ? 'Break moorings' : 'War-Rig at C1',
        cost: 'Seize the foundry to deploy armor at C1.',
      },
      B: {
        label: 'Bridge the chasm',
        impact: 'A1',
        cell: 'C1',
        condition: locked && tolls === 3,
        reason: !locked ? 'Cradle at collar' : 'Break toll anchors',
        cost: 'Sacrifice the cradle to bridge the chasm.',
      },
      pressure:
        b.n('hold:reclaim') > 0
          ? 'Aurelia reclaim in ' + seconds(reclaimWindow - b.n('hold:reclaim'))
          : locked
            ? 'Cradle locked at the landing collar.'
            : load && !b.n('haul') && b.elapsed < 25
              ? 'Defend the cradle at ' + b.cell(load) + '.'
              : c.owner === 0
                ? 'Tow the cradle to C1.'
                : 'The collar and the Core are both at C1.',
      metric: moors + '/2 moorings · ' + tolls + '/3 anchors',
    };
  },
  counter(b) {
    orderWarGroup(b.sim, 1, 'C1', 'attack');
    orderWarGroup(b.sim, 2, 'C1', 'attack');
  },
  resolve(b, plan) {
    if (plan === 'A') {
      b.blast('C5', 34, 6600, 0);
      b.spawn(0, 'C1', ['tank', 'tank', 'siege']);
    } else {
      b.strike('cradle');
      b.blast('A1', 27, 7400, 0);
      b.blast('C4', 22, 4400, 0);
    }
  },
});
