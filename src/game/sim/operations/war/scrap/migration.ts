import { buildingFootprintVisible } from '../../../../fogMemory.js';
import { armed, distance, live, type Battle, type Cell, type OperationScript } from '../battle.js';
import { grow, scorch } from '../brood/colony.js';
import { orderWarGroup, warHeat } from '../../warEnemy/index.js';
import { shootGround } from '../ordnance.js';
import { friendly, recoveredShop, works } from './equipment.js';
import { relocate, trailer } from './workshop.js';

const blockade = ['bank', 'barricade'] as const;
function signal(b: Battle) {
  const mouth = b.building('mouth');
  if (!mouth || mouth.team !== 1) {
    if (b.once('sealed')) {
      b.set('mouthSealed', true);
      b.set('heater', false);
      scorch(b, 'A5', 18);
      b.say('A5', 'The entrance is sealed, but the packs above ground are still hunting.', 'breach');
    }
    return;
  }
  b.mark('mouth');
  if (b.visible(mouth)) b.fx('burrow', mouth, undefined, 12, 0.75, true);
  const furnace = b.building('garage');
  if (!b.flag('burned') && furnace?.team === 0 && !furnace.packing) {
    const on = !furnace.poweredOff && furnace.empTimer <= 0;
    if (b.action('broadcast-heat', 'Vent furnace into ridge', 'E3', on, 'Power the Garage')) {
      b.set('heater', true);
      b.set('burned', true);
      b.say('E3', 'Glassbone can hear the movement under the ridge too.', 'burrow');
      b.save(1);
    }
  }
  if (b.flag('heater')) {
    if (!furnace || furnace.team !== 0 || furnace.packing || furnace.poweredOff || !b.get('ridge')) {
      b.set('heater', false);
      b.say('E3', 'With the furnace cold, the pack will turn at the next fork.', 'static');
    } else {
      b.fx('heat', furnace, 'E3', 10, 0.75, true);
      b.pin('E3', 'Heat signal', 'secondary');
    }
  }
  if (!b.flag('cut') && shootGround(b, 'cut-seam', 'Cut saddle vein', 'C2', 20, 'Guns on saddle')) {
    b.set('cut', true);
    scorch(b, 'C2', 25);
    b.say('C2', 'We cut the vein at the saddle, but it still runs through the canyon.', 'burn');
  }
  const target = b.flag('heat:target');
  if (target === 'E3' && b.flag('heater')) b.radio('R5', 'E3');
  if (typeof target === 'string' && /^[ABCDE][1-5]$/.test(target))
    b.pin(target as Cell, 'Pack target', 'primary', true);
}

function plant(b: Battle) {
  const ridge = b.building('ridge');
  if (!ridge) return;
  if (ridge.team !== 0) {
    const rig = b.troops(ridge, 19).some((u) => u.type === 'engineer' || u.type === 'towrig');
    const allowed = rig || b.secure(ridge, 19, 2);
    if (b.action('take-factory', 'Steal ridge factory', 'E3', allowed, 'Tow crew or two units on a clear floor')) {
      b.seize('ridge');
      b.set('heater', false);
      b.say('E3', 'Keep moving while the battery finishes one last tank.', 'forge');
    }
    b.mark('ridge', false, 'Ridge factory');
  }
  if (b.owns('ridge')) {
    if (b.once('ridge')) {
      b.set('stole', true);
      b.set('heater', false);
      orderWarGroup(b.sim, 2, 'E3', 'attack');
      b.save(2);
    }
    if (!b.flag('battery') && b.action('battery', 'Spend battery · Brawler', 'E3')) {
      b.set('battery', true);
      b.reset('battery', 5);
    }
    if (b.flag('battery') && !b.flag('discharged')) {
      const remaining = b.clock('battery', 5);
      b.fx('load', ridge, undefined, 8, 1 - remaining / 5, true);
      if (remaining <= 0) {
        b.spawn(0, 'E3', ['tank']);
        b.set('discharged', true);
        b.say('E3', 'That Brawler used the last of our battery power.', 'forge');
      }
    }
  }
}

export const stealTheFactory: OperationScript = {
  deploy(b) {
    b.health(b.post('mouth', 'A5', 'Burrow mouth', 1, 'silo'), 1650);
    grow(b, 'A5', 9);
    b.health(b.post('ridge', 'E3', 'Oasis shop', 2, 'factory', 'prize'), 3100);
    b.health(b.post('clamp', 'E5', 'Clamp works', 2, 'factory'), 3350);
    b.post('bank', 'E4', 'East battery', 2, 'turret');
    b.post('barricade', 'D4', 'Canyon clamp', 2, 'wallturret');
    b.scan('B3', 9);
    b.scan('E3', 10);
    b.scan('A5', 9);
  },
  step(b) {
    // The half-built Brawler is an ordinary, paid job. It increases real heat,
    // can be cancelled, and stalls when the factory folds.
    if (!b.flag('started') && b.elapsed < 4 && b.sim.queueProduction(0, 'vehicle', 'tank')) {
      const first = b.player.queues.vehicle[0];
      if (first) first.progress = first.buildTime * 0.5;
      b.set('started', true);
    }
    const garage = recoveredShop(b, 'garage', 'Rolling Garage');
    if (garage && garage.id === b.n('site:ridge')) b.set('stole', true);
    if (
      garage &&
      distance(garage, b.at('A3')) > 45 &&
      b.sim.teamFogs[2] &&
      buildingFootprintVisible(b.sim.teamFogs[2], garage) &&
      b.once('redeploy')
    ) {
      b.save(2);
      orderWarGroup(b.sim, 2, b.cell(garage), 'attack');
      b.say(garage, 'A prism flight spotted our generators.', 'flight');
    }
    relocate(b, garage);
    signal(b);
    plant(b);
    if (b.disabled('clamp')) b.set('halt:2', true);
    const cleared = b.count(blockade);
    if (cleared === 2) b.save(3);
    if (cleared === 2 && b.disabled('clamp')) {
      const retained = !!trailer(b) || works(b, 'factory').length > 0;
      b.result('garage', retained);
      return b.win(b.flag('stole') || b.flag('burned') ? 'B' : 'A');
    }
    b.targets('bank', 'barricade', 'clamp');
    const heat = garage ? warHeat(garage, b.sim) : 0;
    const production =
      !!trailer(b) || !!garage || works(b, 'yard').length || works(b, 'droidbay').length || friendly(b, 'mcv').length;
    // An engineer can still take the ridge battery or capture the last gun.
    if (!production && !b.units.some((u) => u.team === 0 && (armed(u) || (live(u) && u.type === 'engineer'))))
      return b.fail('We lost the last of our assault force and have nowhere to train replacements.');
    const hot = b.flag('heater');
    b.show(
      'Break the eastern blockade and capture or destroy the clamp works.',
      cleared +
        '/2 road guns · ' +
        (b.disabled('clamp') ? 'Works disabled' : 'Clamp active') +
        ' · ' +
        (trailer(b) ? 'Folded' : hot ? 'Heat 4' : garage ? 'Heat ' + heat : 'Garage lost'),
      b.flag('mouthSealed')
        ? 'The packs above ground are still hunting despite the sealed burrow.'
        : hot
          ? 'The signal is live. Clear the ridge factory before the brood gets there.'
          : 'The pack follows the heat from active plants, but folded trailers run cold.',
      'Take the long route through C2 or the shortcut through D4. Capture the oasis shop to finish a tank without a Yard.'
    );
  },
};
