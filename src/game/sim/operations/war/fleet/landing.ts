import { armed, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { powerUp } from '../deployment.js';
import type { WarActor } from '../sites.js';

const batteries = ['southGun', 'northGun'];
const lanes = ['ramp', 'pier', 'launch'];

/** A flashed ranging volley takes out one section, never the whole pier.
 * A scout on the far ramp can walk that shot back into the guns. */
function rangeShot(b: Battle) {
  const left = b.deadline('volley', 34);
  const shot = b.n('volley');
  const aim = lanes.find((k) => b.owns(k)) ?? 'launch';
  const victim = b.building(aim);
  const gun = batteries.find((k) => !b.disabled(k));
  const origin = gun && b.get(gun);
  if (!victim || !origin) return;
  if (left < 9) {
    if (b.once('call:' + shot))
      b.say(victim, 'Incoming at ' + (aim === 'launch' ? 'the launch' : aim) + '. Scout the rear rail.', 'rail');
    b.fx('strike', origin, victim, 8, 1 - left / 9);
    b.mark(aim, true, 'Impact ' + seconds(left));
  }
  if (left > 0) return;
  if (b.flag('bypass')) {
    b.strike(origin, 632);
    b.say(b.cell(origin), 'We’ve turned their guns on their own line.', 'hit');
  } else {
    b.blast(victim, 8, 219);
    b.strike(victim);
    if (aim === 'pier') b.radio('A1');
    if (aim === 'ramp') {
      const guard = b.spawn(1, 'B4', ['droid', 'rocket']);
      b.send(
        guard.map((u) => u.id),
        'B5',
        true
      );
    }
    b.say(
      victim,
      aim === 'pier'
        ? 'They took out the pier gun and are lining up on the launch.'
        : 'They’ve hit the ramp and zeroed in on us.',
      'hit'
    );
  }
  b.add('volley', 1);
  b.reset('volley', b.hard ? 23 : b.gentle ? 38 : 29);
}

export const landing: OperationScript = {
  deploy(b) {
    b.health(b.post('launch', 'B5', 'Assault launch', 0, 'wallgate', 'protect'), 2650);
    b.post('ramp', 'B4', 'Near ramp', 0, 'wallgate', 'support');
    b.post('pier', 'D2', 'Pier gun', 0, 'turret', 'protect');
    b.post('cell', 'B5', 'Launch turbine', 0, 'power', 'support');
    for (const k of batteries) b.health(b.post(k, k === 'southGun' ? 'C1' : 'D1', 'Foundry gun', 1, 'artillery'), 1040);
    powerUp(b, 'C1', 1);
    b.scan('C1', 16, 14);
    b.scan('D2', 12);
  },
  step(b) {
    if (!b.owns('launch')) return b.fail('The assault launch went down with Second Company aboard.');
    const down = b.count(batteries);
    if (down === 2) {
      const intact = b.owns('pier');
      b.result('pier', intact);
      const source = intact ? 'D2' : 'B5';
      b.spawn(0, source, ['tank', 'droid', 'droid', 'rocket']);
      b.say(source, 'Second company ashore.', 'flight');
      return b.win(b.flag('bypass') || (b.flag('feint') && !b.flag('water')) ? 'A' : 'B');
    }
    if (down === 1)
      b.save(
        1,
        b.units.some((u) => armed(u) && u.team === 0)
      );
    const scouts = b.troops('B4', 16).some((u) => u.type === 'scout');
    if (scouts && !b.flag('feint')) {
      b.set('feint', true);
      const screen = b.troops('C1', 23, 1).filter(armed);
      if (screen.length)
        b.send(
          screen.map((u) => u.id),
          'B4',
          true
        );
      b.say('B4', 'The guard is heading south. Go through B1 to get behind the guns.', 'static');
      b.scan('B1', 14);
    }
    if (b.flag('feint') && !b.flag('bypass') && b.troops('B1', 18).some((u) => u.type === 'scout')) {
      b.set('bypass', true);
      const spotter = b.buildings.find((p) => p.team === 1 && p.hp > 0 && p.type === 'power');
      if (spotter) b.strike(spotter);
      b.say('B1', 'We’ve taken the rear sight, so their next shot goes back at them.', 'static');
    }
    if (!b.flag('water') && b.troops('D2', 17).some((u) => u.type === 'skimmer')) {
      b.set('water', true);
      b.scan('C1', 24);
      for (const key of batteries) {
        const gun = b.building(key);
        if (gun) {
          gun.empTimer = Math.max(gun.empTimer, 15);
          b.strike(gun, 186);
        }
      }
      b.say('D2', 'Our skimmers knocked out the firing circuits. Hit the guns in the next fifteen seconds!', 'water');
    }
    rangeShot(b);
    b.targets(...batteries);
    b.mark('launch');
    if (!b.flag('water')) b.pin('D2', 'Skimmer lane', 'secondary');
    if (!b.flag('bypass')) b.pin(b.flag('feint') ? 'B1' : 'B4', b.flag('feint') ? 'Rear sight' : 'Feint', 'secondary');
    b.show(
      'Silence the foundry guns',
      down + '/2 down · Launch ' + percent(b.get('launch')),
      'Next salvo ' + seconds(b.n('clock:volley')) + ' · Pier ' + percent(b.get('pier')),
      b.flag('bypass')
        ? 'Their guns are ranging on each other.'
        : 'Draw the guard to B4 with an Outrider or send skimmers through D2.'
    );
  },
};

const collectors = ['west', 'east'] as const;
function power(b: Battle, a: WarActor | undefined, off: boolean) {
  if (!a || !('tx' in a) || a.team !== 0 || !!a.poweredOff === off) return;
  a.poweredOff = off;
  b.sim.recalculateEconomy();
}

function redirect(b: Battle, defending: boolean) {
  b.set('grid', defending ? 'hold' : 'rush');
  for (const key of collectors) {
    const collector = b.building(key);
    power(b, b.get(key + 'Gun'), !defending);
    if (defending && collector?.team === 0) {
      collector.hp = Math.min(collector.maxHp, collector.hp + 310);
      power(b, collector, false);
      for (const guard of b.troops(collector, 24).filter(armed)) {
        b.sim.caches.grantOvershield(guard, guard.type === 'tank' ? 330 : 90, 42);
      }
    }
  }
  for (const a of b.buildings)
    if (a.hp > 0 && a.team === 0 && ['factory', 'droidbay'].includes(a.type)) power(b, a, defending);
  if (!defending) {
    const reserve = b.spawn(0, 'C4', ['tank', 'scout', 'rocket', 'rocket']);
    b.send(
      reserve.map((u) => u.id),
      'D2',
      true
    );
  }
  b.say(
    'C4',
    defending
      ? 'We’ve shut down production to reinforce the collectors.'
      : 'We’ve cut power to the guns to send reinforcements east.',
    'load'
  );
  b.reset('shift', 34);
}

export const brownout: OperationScript = {
  deploy(b) {
    for (const key of collectors) {
      const cell = key === 'west' ? 'B2' : 'D2';
      b.health(b.post(key, cell, key === 'west' ? 'West collector' : 'East collector', 0, 'power', 'protect'), 1840);
      b.post(key + 'Gun', cell, 'Outer gun', 0, 'turret', 'support');
    }
    b.health(b.post('raiders', 'E1', 'Raid factory', 1, 'factory'), 2420);
    b.pawn('siphon', 'C1', 'Drain truck', 1, 'logistics');
    b.scan('E1', 13, 12);
  },
  step(b) {
    if (!collectors.some((key) => b.owns(key))) return b.fail('Losing both collector housings cut power to the tugs.');
    const left = b.clock('shift', 0);
    const cooldown = 'Switching in ' + seconds(left);
    if (b.flag('grid') !== 'hold' && b.action('harden', 'Harden collectors', 'B2', !left, cooldown)) redirect(b, true);
    if (b.flag('grid') !== 'rush' && b.action('relief', 'Cut guns · call armor', 'D2', !left, cooldown))
      redirect(b, false);
    const guard = b.flag('grid') === 'hold',
      rush = b.flag('grid') === 'rush';
    if (guard)
      for (const a of b.buildings)
        if (a.team === 0 && a.hp > 0 && ['factory', 'droidbay'].includes(a.type)) power(b, a, true);
    // A powered drain steals one circuit while the armed column raids the other.
    const lane = collectors[b.n('cycle') % 2];
    const truck = b.unit('siphon');
    const victim = b.building(lane);
    const siphon = b.clock('draw', 21);
    if (truck && victim && victim.team === 0) {
      if (b.visible(truck) || siphon <= 0) b.radio('A2');
      if (b.visible(truck)) b.fx('jam', truck, victim, 8, 1 - siphon / 21);
      if (siphon <= 0) {
        if (!guard) power(b, victim, true);
        if (!rush) b.strike(victim, guard ? 111 : 282);
        b.say(
          victim,
          guard
            ? 'Surge stopped at the collector.'
            : rush
              ? 'They tapped an empty line and came up dry.'
              : 'Send a ground crew to restart the collector.',
          'static'
        );
      }
    }
    if (siphon <= 0) {
      b.add('cycle', 1);
      b.reset('draw', 27);
      const opposite: Cell = lane === 'west' ? 'D2' : 'B2';
      const raiders = b.troops('E1', 19, 1).filter(armed).slice(0, 3);
      if (raiders.length)
        b.send(
          raiders.map((u) => u.id),
          opposite,
          true
        );
    }
    let online = 0;
    for (const k of collectors) {
      const a = b.building(k);
      if (a?.team !== 0) continue;
      if (a.poweredOff) {
        const repaired = b.hold('relight:' + k, b.secure(a, 13), 3, 0.5);
        if (repaired >= 3) {
          power(b, a, false);
          b.set('hold:relight:' + k, 0);
          b.say(a, 'Collector relit.', 'forge');
        }
      }
      if (!a.poweredOff && !(a.empTimer > 0)) online++;
      if (guard) b.fx('shield', a, undefined, 7, 1, true);
      b.mark(k, !!a.poweredOff, a.poweredOff ? 'Relight ' + k : undefined);
    }
    if (online && b.disabled('raiders')) return b.win(rush ? 'B' : 'A');
    if (!truck || b.disabled('raiders')) b.save(1, online > 0);
    b.targets('raiders', 'siphon');
    const drain = truck ? ' · ' + lane + ' drain ' + seconds(siphon) : ' · Drain truck gone';
    b.show(
      online ? 'Break the raid factory' : 'Relight a collector',
      online + '/2 online' + drain,
      !online
        ? 'A ground crew can reset a tripped collector.'
        : guard
          ? 'Gun line live · Production suspended'
          : rush
            ? 'Armor released · Guns offline'
            : 'Power feeds both flanks.',
      'Use B2 to reinforce the housings or D2 to power the counterattack.'
    );
  },
};
