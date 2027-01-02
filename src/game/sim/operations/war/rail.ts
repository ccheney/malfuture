import { impact, inFlight, launch, watchFire } from './ordnance.js';
import { isEnemyUnitConcealedToViewer } from '../../../visibilityHelpers.js';
import { distance, percent, seconds, type Battle, type Cell, type OperationScript } from './battle.js';
import { outpost } from './deployment.js';
import { orderWarGroup } from '../warEnemy/index.js';

function railway(b: Battle, track: readonly Cell[]) {
  const carriage = b.unit('car');
  for (let i = 1; i < track.length; i++) {
    const a = b.at(track[i - 1]),
      d = b.at(track[i]);
    const length = distance(a, d);
    const onTrack =
      carriage &&
      (carriage.team === 0 || b.visible(carriage)) &&
      distance(carriage, a) + distance(carriage, d) < length + 4;
    b.fx('rail', a, d, 4, onTrack ? distance(carriage, a) / length : 0, !!onTrack);
  }
}
function shell(b: Battle, key: string, from: Cell, to: Cell, delay: number) {
  const left = b.clock(key, delay);
  if (left < 7) {
    b.fx('strike', from, to, 14, 1 - left / 7);
    b.pin(to, 'Salvo ' + seconds(left), 'primary', true);
  }
  if (left > 0) return;
  b.blast(to, 16, 750);
  b.cue('rail');
  b.reset(key, delay);
}

// Ironbloom intercepts a train. Killing the chassis starts a contested
// copy at the actual wreck. A missed pass exposes the Works to another shot.
export const blackCar: OperationScript = {
  deploy(b) {
    b.health(b.pawn('car', 'A2', 'Black car', 1, 'logistics'), 2800);
    b.pawn('twin', 'C1', 'Black car', 1, 'logistics');
    b.pawn('cannon', 'A2', 'Train gun', 1, 'siege');
    b.post('bridge', 'A2', 'Viaduct', 1, 'wallgate', 'hazard');
    b.post('reader', 'B3', 'Field reader', 0, 'radar', 'support');
    b.post('works', 'C5', 'Rail works', 0, 'factory', 'support');
    b.post('dynamo', 'C5', 'Dynamo', 0, 'power', 'support');
    b.scan('A2', 16, 14);
  },
  step(b) {
    railway(b, ['A2', 'B3', 'C4', 'E5']);
    railway(b, ['C1', 'E2', 'E5']);
    const car = b.unit('car'),
      gun = b.unit('cannon');
    if (car) {
      b.set('lastX', car.x);
      b.set('lastZ', car.z);
      if (b.visible(car) && b.once('sag'))
        b.say(car, 'The rail sagged under the south car. That’s our target.', 'rail');
    }
    if (b.unit('twin')) b.travel('twin', ['E2', 'E5', 'C1']);
    if (!b.flag('stopped')) {
      const bridge = b.get('bridge');
      if (
        bridge &&
        b.action(
          'drop-viaduct',
          'Demolish viaduct',
          'A2',
          b.troops('A2', 22).length > 0,
          'Demolition party absent',
          'A2'
        )
      ) {
        watchFire(b, bridge, bridge, 1);
        impact(b, bridge);
        b.strike(bridge);
      }
      if (!b.get('bridge') || !car) {
        b.set('wreck', true);
        b.set('stopped', true);
        b.strike('car');
        b.strike('cannon');
      } else {
        const spur = b.troops('E5', 22).some((u) => !u.flying);
        if (
          !b.flag('trap') &&
          b.action('lock-spur', 'Lock the spur', 'E5', spur || b.ready('reader', 17), 'Switch or reader contested')
        ) {
          b.set('trap', true);
          b.say('E5', 'The switch is set to bring the gun onto the spur.', 'rail');
        }
        const end = b.travel('car', ['B3', 'C4', 'E5'], false, 12);
        if (gun && distance(car, gun) > 8 && b.every('gun', 2, 0)) b.send(gun.id, car);
        if (end && b.flag('trap')) {
          b.set('stopped', true);
          b.sim.issueStop(car.id);
        } else if (end) {
          b.set('route:car', 0);
          b.say('C5', 'We missed the train and its gun has our range.', 'volley');
        }
        if (gun) shell(b, 'salvo', b.visible(gun) ? b.cell(gun) : 'A2', 'C5', 40);
        if (!gun && b.troops(car, 16).length) b.set('stopped', true);
      }
    }
    if (!gun || b.flag('stopped')) {
      if (b.once('crew')) {
        orderWarGroup(b.sim, 1, b.cell(car ?? b.at('B3')), 'attack');
        b.say('B3', 'Erasure crew off the train.', 'static');
        b.save(1);
      }
      const place = car ?? { x: b.n('lastX', b.at('A2').x), z: b.n('lastZ', b.at('A2').z) };
      const destroyed = !car || b.flag('wreck');
      const crew = b.troops(place, 16).filter((u) => !u.flying);
      const copying = crew.length > 0;
      // Trapping the train or cutting its viaduct exposes the recorder.
      // A plain artillery kill leaves the car sealed. Assault engineers can
      // open it intact, or infantry can breach it under counterattack.
      const breached = b.flag('trap') || !b.get('bridge') || b.flag('breached');
      const specialist = crew.some((u) => u.isEngineer);
      if (
        !breached &&
        !specialist &&
        b.action('force-lock', 'Force the lock', b.cell(place), copying, 'Hold ground at the car')
      ) {
        b.set('breached', true);
        b.cue('breach');
      }
      const accessible = !!(breached || specialist || b.flag('breached'));
      const duration = destroyed ? 12 : 6;
      const erasing = b.enemy(place, 16).some((u) => u.type === 'engineer');
      const erase = b.hold('erase', erasing && !copying, 27, 1);
      const copy = b.hold('copy', copying && accessible && !erasing, duration, 0.5);
      if (erase >= 27) return b.fail('The erasure crew wiped the firing record from the black car.');
      if (copy >= duration) {
        if (!destroyed && gun) {
          b.strike(gun);
          b.spawn(0, b.cell(place), ['siege']);
        }
        b.result('gun', !destroyed);
        return b.win(destroyed ? 'B' : 'A');
      }
      if (destroyed || !gun || b.flag('stopped')) {
        b.pin(b.cell(place), destroyed ? 'Copy wreck' : 'Board car', 'primary', erasing, place);
        b.fx('load', place, undefined, 14, copy / duration);
        b.show(
          destroyed ? 'Copy the record at the wreck' : 'Board the loaded car',
          'Copy ' + seconds(copy) + ' / ' + duration + 's',
          erasing ? 'Erasure crew on the record.' : 'Glassbone is counterattacking.',
          accessible ? '' : 'Send an engineer or cover the crew while they copy the record.'
        );
        return;
      }
    }
    b.targets('cannon', 'car');
    b.pin('E5', 'Spur');
    b.mark('reader');
    b.show(
      'Silence the train and take the firing record',
      b.flag('trap') ? 'Spur locked' : 'South rail loaded',
      'Train gun ranges C5.',
      'Use A2 to drop the viaduct or B3 to switch the train onto the spur.'
    );
  },
};

const guns = ['westGun', 'eastGun'];
const identified = 'Twin identified. Seize or destroy the rail guns.';
const tracking = 'Battery tracking the record.';
const baited = 'They took the twin and need time to reload.';
const crossing: Cell[] = ['E3', 'D4', 'C4', 'B4', 'C5'];
// A lit gauge can distinguish the two carriages only when the observer
// sees the crossing sink. The two batteries otherwise use the first
// engine through the track circuit, including the empty twin.
function crossingSpotter(b: Battle) {
  const tower = b.building('tower');
  const lit =
    tower?.team === 1 && !tower.poweredOff && tower.empTimer <= 0 && !b.sim.teams[1]?.lowPower && !b.flag('dark');
  if (lit && b.every('track-scan', 2, 0)) b.scan('D4', 2.5, 8, 1);
  const contact = ['twin', 'car'].filter((key) => b.flag('sent:' + key) && b.unit(key) && !b.near(key, 'C5', 12));
  for (const key of contact) {
    const car = b.unit(key)!;
    const onScale = distance(car, b.at('D4')) < 11 || distance(car, b.at('C4')) < 11;
    if (onScale && b.once('scale:' + key)) {
      b.set('crossing:' + key, b.sim.tick);
      b.say(
        car,
        key === 'car' ? 'The bridge sagged under the loaded car.' : 'The twin crossed without bending the rail.',
        'rail'
      );
    }
    if (
      onScale &&
      lit &&
      !b.flag('seen:' + key) &&
      b.sim.teamFogs[1]?.isWorldVisible?.(car.x, car.z) &&
      !isEnemyUnitConcealedToViewer(car, b.sim, 1)
    ) {
      b.set('seen:' + key, true);
      if (key === 'twin' && guns.some((k) => b.owns(k, 1))) b.say(car, identified);
    }
  }
  return contact
    .filter((k) => b.flag('crossing:' + k) && (!b.flag('seen:' + k) || k === 'car'))
    .sort((a, c) => b.n('crossing:' + a) - b.n('crossing:' + c))[0];
}
function battery(b: Battle, key: string, victim: string | undefined) {
  const gun = b.get(key);
  if (!gun || gun.team !== 1) return;
  const cooldown = b.clock('reload:' + key, 0);
  if (cooldown > 0) return;
  const target = b.flag('shot:' + key);
  if (!target) {
    if (!victim) return;
    b.set('shot:' + key, victim);
    b.reset('wind:' + key, 9);
    b.set('fired', true);
    b.say('C4', victim === 'car' ? tracking : baited, 'load');
    return;
  }
  const unit = b.unit(String(target)),
    left = b.clock('wind:' + key, 9);
  if (unit) b.fx('strike', gun, unit, 10, 1 - left / 9);
  if (left <= 0 || !unit) {
    if (unit && key === 'westGun' && target === 'twin' && !b.flag('sent:car')) b.radio('G4');
    if (unit) b.strike(unit, 1550);
    b.cue('rail');
    b.set('shot:' + key, '');
    b.reset('reload:' + key, 52);
  }
}

export const lastTrain: OperationScript = {
  deploy(b) {
    b.health(b.pawn('car', 'E3', 'Black car', 0, 'logistics', 'protect'), 3000);
    b.health(b.pawn('twin', 'E3', 'Empty twin', 0, 'logistics', 'support'), 1750);
    b.pawn('engine', 'E3', 'Locomotive', 0, 'mcv', 'support');
    b.pawn('second', 'E3', 'Reserve engine', 0, 'mcv', 'support');
    b.post('westGun', 'A1', 'West battery', 1, 'artillery');
    b.post('eastGun', 'B2', 'East battery', 1, 'artillery');
    b.post('tower', 'C3', 'Track observer', 1, 'radar');
    b.post('archive', 'C1', 'Archive yard', 1, 'yard', 'prize', 2);
    b.post('switch', 'C4', 'Rail switch', 0, 'wallgate', 'protect');
    b.scan('C3', 9);
  },
  step(b) {
    const car = b.unit('car');
    if (!car) return b.fail('The firing record burned in the black car.');
    railway(b, crossing);
    const twin = b.unit('twin');
    const motor = b.unit('engine') || b.unit('second') || b.unit('spare');
    // A decoy that survived its run is still a working locomotive.
    // Bring it back to the stalled record before restarting the crossing.
    const relief = !motor && twin;
    if (relief && !b.flag('hitched')) {
      if (b.once('relief')) b.say('E3', 'Twin recalled to pull the black car.', 'rail');
      if (distance(relief, car) <= 13) b.set('hitched', true);
      else if (b.every('rescue', 2, 0)) b.send(relief.id, car);
    }
    const hasEngine = !!motor || (!!relief && !!b.flag('hitched'));
    const switches = b.owns('switch') || b.secure('C4', 16);
    if (b.owns('archive') && b.once('works')) {
      outpost(b, 'C1');
      b.set('halt:1', true);
    }
    if (!hasEngine && !relief) {
      if (
        !b.get('archive') ||
        (!b.owns('archive') && !b.units.some((u) => u.team === 0 && u.type === 'engineer' && u.hp > 0))
      )
        return b.fail('We lost both engines and couldn’t build another at the archive yard.');
      if (
        b.action(
          'engine',
          'Refit spare engine',
          'C1',
          b.owns('archive') && b.player.credits >= 350,
          'Captured yard · 350 Vitrix'
        )
      ) {
        b.player.credits -= 350;
        b.pawn('spare', 'C1', 'Emergency engine', 0, 'mcv', 'support');
      }
    }
    if (!b.flag('sent:car') && !b.flag('sent:twin')) b.save(1, switches && b.now > 1);
    if (
      !b.flag('dark') &&
      !b.disabled('tower') &&
      b.troops('C4', 15).length &&
      b.action('dark', 'Cut track lights', 'C4', switches)
    ) {
      b.set('dark', true);
      b.cue('static');
    }
    if (
      twin &&
      !relief &&
      !b.flag('sent:twin') &&
      b.action('twin', 'Send the empty twin', 'E3', switches && hasEngine, 'Switch or engine lost')
    ) {
      b.set('sent:twin', true);
      b.cue('rail');
    }
    if (
      !b.flag('sent:car') &&
      b.action('record', 'Release black car', 'E3', hasEngine && switches, 'Switch or engine lost')
    ) {
      b.set('sent:car', true);
      b.cue('rail');
    }
    for (const k of guns) {
      if (b.owns(k)) {
        const other = guns.find((g) => !b.disabled(g));
        if (
          other &&
          !inFlight(b, 'fire-battery') &&
          b.action(
            'fire-battery',
            'Fire captured battery',
            k === 'westGun' ? 'A1' : 'B2',
            true,
            undefined,
            other === 'westGun' ? 'A1' : 'B2'
          )
        ) {
          launch(b, 'fire-battery', b.get(k)!, b.get(other)!, 2, { site: other });
        }
      }
    }
    if (relief) {
      if (b.flag('hitched') && distance(relief, car) > 7 && b.every('haul', 1, 0)) b.send(relief.id, car);
    } else if (b.flag('sent:twin')) b.travel('twin', crossing.slice(1));
    const moving = b.flag('sent:car') && hasEngine && switches;
    if (moving) {
      b.set('coupled', true);
      if (b.travel('car', crossing.slice(1), false, 12)) {
        const captured = guns.some((k) => b.owns(k));
        b.result('gun', captured);
        return b.win(captured ? 'B' : 'A');
      }
    } else if (b.flag('coupled')) {
      b.set('coupled', false);
      b.sim.issueStop(car.id);
    }
    for (const [i, k] of ['engine', 'second', 'spare'].entries()) {
      const train = i === 1 && b.flag('sent:twin') ? twin : car;
      const u = b.unit(k);
      if (u && train && distance(u, train) > 9 && b.every('follow:' + k, 2, 0)) b.send(u.id, train);
    }
    const victim = crossingSpotter(b);
    for (const k of guns) battery(b, k, victim);
    if (!b.get('car')) return b.fail('A rail battery destroyed the firing record.');
    // A blackout cannot erase a sighting or redirect a committed salvo.
    // If the batteries split their fire, show the danger to the record first.
    const hostile = guns.filter((k) => b.owns(k, 1));
    const reload = Math.min(...hostile.map((k) => b.n('clock:reload:' + k)));
    const target = ['car', 'twin'].find((key) => hostile.some((k) => b.flag('shot:' + k) === key));
    const aiming = hostile.filter((k) => target && b.flag('shot:' + k) === target);
    const impact = Math.min(...aiming.map((k) => b.n('clock:wind:' + k)));
    let status = !hostile.length ? 'Guns clear' : reload > 0 ? 'Reload ' + seconds(reload) : 'Guns loaded';
    let threat = '';
    if (target) {
      status = 'Salvo in ' + seconds(impact);
      threat = target === 'car' ? tracking : baited;
    } else if (hostile.length && !reload) {
      if (b.flag('seen:twin')) threat = identified;
      else if (b.disabled('tower') || b.flag('dark'))
        threat = 'With the observer down, the guns will fire on the first engine across.';
      else threat = 'The observer can tell which train is loaded.';
    }
    b.mark('car', true);
    b.pin('C5', 'Exit', 'extract');
    b.targets('tower', ...guns);
    b.show(
      'Get the firing record through the west exit',
      'Car ' + percent(car) + ' · ' + status,
      threat,
      switches
        ? 'A captured battery fires across the line.'
        : 'Ironbloom took the switch and now controls the crossing.'
    );
  },
};
