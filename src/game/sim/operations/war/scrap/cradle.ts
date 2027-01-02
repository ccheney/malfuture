import { launch } from '../ordnance.js';
import { armed, distance, seconds, type Battle, type OperationScript } from '../battle.js';
import { friendly, lastLocation, saveLocation, towAt, works } from './equipment.js';

/** The satellite commits to coordinates. Once the warning lands the player
 * has time to move. A column outside the orbiting spotters' vision is safe. */
function orbitalPass(b: Battle) {
  if (b.disabled('port')) return;
  if (b.flag('marked')) {
    const mark = lastLocation(b, 'mark', 'C1');
    const time = b.deadline('strike', 8);
    b.fx('strike', 'C4', mark, 16, 1 - time / 11);
    b.pin(b.cell(mark), 'Impact ' + seconds(time), 'primary', true, mark);
    if (time <= 0) {
      b.blast(mark, 17, 1050);
      b.say(mark, 'The booster’s return exposed the catch terrace.', 'rail');
      b.set('marked', false);
      b.reset('exposed', 12);
      b.reset('pass', 29);
      b.add('passNumber', 1);
    }
    return;
  }
  if (b.clock('pass', 21) > 0) return;
  const known = b.units.filter((u) => u.team === 0 && armed(u) && b.sim.teamFogs?.[1]?.isWorldVisible?.(u.x, u.z));
  const guns = known.filter((u) => u.type === 'siege');
  const targets = guns.length ? guns : known;
  const actor = targets.length ? targets[b.n('passNumber') % targets.length] : undefined;
  // A fired salvo is its own signal. Unseen, silent formations stay hidden.
  const source = actor ?? (b.flag('trace') ? lastLocation(b, 'trace', 'C1') : undefined);
  if (!source) {
    b.reset('exposed', 8);
    b.reset('pass', 24);
    b.say('C4', 'The booster is on final approach and we still have no clear shot.', 'flight');
    return;
  }
  b.set('trace', false);
  b.set('marked', true);
  b.reset('strike', 8);
  saveLocation(b, 'mark', source);
  b.say(source, 'Clear the blast circle! They’ve locked on from orbit.', 'flight');
}

export const shootTheCatch: OperationScript = {
  deploy(b) {
    const port = b.health(b.post('port', 'C4', 'Starshield Port', 1, 'launchpad'), 4900);
    b.post('dome', 'C4', 'Catch shield', 1, 'aegis_dome', 'hazard');
    b.post('cradle', 'C4', 'Booster cradle', 1, 'silo', 'prize');
    b.post('power', 'D2', 'Spotter circuit', 1, 'power', 'hazard');
    b.spawn(0, 'E3', ['siege', 'scout']);
    b.scan(port, 12);
    b.scan('D2', 10);
  },
  step(b) {
    const port = b.building('port');
    const center = port ?? b.at('C4');
    const guns = friendly(b, 'siege');
    const deck = guns.find((u) => distance(u, b.at('C1')) <= 28);
    const west = deck && guns.find((u) => distance(deck, u) > 39 && u.x < deck.x - 12);
    const cut = b.disabled('power');
    if (!cut) {
      const bike = b.troops('D2', 23).some((u) => u.type === 'scout');
      if (b.action('short', 'Short spotter circuit', 'D2', bike, 'Technical on the blind shoulder')) {
        b.strike('power');
        b.set('blind', true);
        b.reset('exposed', 19);
        b.say('D2', 'Their spotters have lost sight of the catch.', 'static');
        b.save(1);
      }
      b.mark('power');
    } else if (!b.flag('blind')) {
      b.set('blind', true);
      b.reset('exposed', 19);
      b.save(1);
    }
    orbitalPass(b);
    if (port?.team === 1) {
      const dome = b.building('dome');
      const left = b.clock('exposed', 0);
      // The port has a personal Aegis and a separate area dome. Without a
      // real outage the dome would keep absorbing salvos in the open window.
      if (dome?.team === 1 && (cut || left)) dome.empTimer = Math.max(dome.empTimer ?? 0, 1.6);
      const covered =
        !cut && !!dome && dome.team === 1 && !dome.poweredOff && !dome.lowPower && dome.empTimer <= 1.5 && !left;
      port.shieldHp = covered ? Math.max(port.shieldHp ?? 0, 1200) : 0;
      if (covered && b.visible(port)) b.fx('shield', port, undefined, 17, 1, true);
      if (
        covered &&
        b.action('split', 'Draw the shield west', 'C1', !!west, 'One Thunderhead at C1, another 40 m west') &&
        west
      ) {
        launch(b, 'split', west, center, 1.3, undefined, true);
        port.shieldHp = 0;
        // Later collateral damage on the shoulder cannot rewrite a split
        // attack after the battery has already turned the shield.
        b.set('split', true);
        b.reset('exposed', 13);
        b.set('trace', true);
        saveLocation(b, 'trace', west);
        b.say('C1', 'Fire the high gun while the dome turns west.', 'rail');
        b.radio('R6', 'C1');
        b.save(1);
      }
      const waits = b.clock('salvo', 0);
      if (
        b.action(
          'salvo',
          'High-square barrage',
          'C1',
          !!deck && !waits,
          waits ? 'Reload ' + seconds(waits) : 'Thunderhead at C1',
          'C4'
        ) &&
        deck
      ) {
        launch(b, 'salvo', deck, center, 2.3, {
          site: 'port',
          damage: covered ? 550 : 1920,
          message: covered ? 'Shield swallowed it.' : 'Direct hit on the port.',
        });
        b.reset('salvo', 6);
        b.set('trace', true);
        saveLocation(b, 'trace', deck);
        b.scan(center, 6);
      }
      b.pin('C1', 'High square', 'secondary');
      b.targets('port', 'dome');
      if (
        !guns.length &&
        !works(b, 'factory').length &&
        !works(b, 'yard').length &&
        !friendly(b, 'mcv').length &&
        !b.troops(center, 27).some(armed)
      )
        return b.fail('We lost the guns, the assault force and the factory that could replace them.');
      b.show(
        'Destroy the orbital port and take its booster cradle.',
        (covered ? 'Dome online' : cut ? 'Spotter circuit cut' : 'Open ' + seconds(left)) +
          ' · ' +
          guns.length +
          ' Thunderheads',
        b.flag('marked') ? 'Orbital lock on the marked position.' : 'Booster return exposes the catch terrace.',
        'Split fire from the west and C1, or break the D2 circuit with a Technical.'
      );
      return;
    }
    if (b.once('burning')) {
      b.set('halt:1', true);
      b.scan('C4', 14);
      b.save(2);
      b.say('C4', 'Now that the port is down, take the cradle or strip its frame.', 'breach');
    }
    const cradle = b.building('cradle');
    const anchor = cradle ?? b.at('C4');
    const held = b.secure(anchor, 20, 1);
    const winch = !!towAt(b, anchor);
    const duration = winch ? 3 : 8;
    const progress = b.hold('cradle', held, duration, 0.75);
    if (b.owns('cradle') || progress >= duration) return b.win(b.flag('blind') && !b.flag('split') ? 'B' : 'A');
    b.pin('C4', cradle ? 'Secure cradle' : 'Strip wreck', 'extract', true, anchor);
    b.show(
      'Clear the catch terrace so we can recover the cradle.',
      'Cradle ' + Math.floor((progress * 100) / duration) + '%',
      'The port has stopped launching.',
      'Tow-Rigs can pull the frame free in three seconds.'
    );
  },
};
