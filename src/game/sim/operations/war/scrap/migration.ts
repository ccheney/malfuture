import { buildingFootprintVisible } from '../../../../fogMemory.js';
import { armed, distance, live, type Battle, type Cell, type OperationScript } from '../battle.js';
import { grow, scorch } from '../brood/colony.js';
import { orderWarGroup, warHeat } from '../../warEnemy/index.js';
import { armedAt, friendly, recoveredShop, works } from './equipment.js';
import { relocate, trailer } from './workshop.js';

const blockade = ['bank', 'barricade'] as const;
function signal(b: Battle) {
  const mouth = b.building('mouth');
  if (!mouth || mouth.team !== 1) {
    if (b.once('sealed')) {
      b.set('mouthSealed', true);
      b.set('heater', false);
      scorch(b, 'A5', 18);
      b.say('A5', 'Mouth sealed. The packs above ground are still hunting.', 'breach');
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
      b.say('E3', 'Heat running under the ridge. Glassbone can hear it too.', 'burrow');
      b.save(1);
    }
  }
  if (b.flag('heater')) {
    if (!furnace || furnace.team !== 0 || furnace.packing || furnace.poweredOff || !b.get('ridge')) {
      b.set('heater', false);
      b.say('E3', 'Furnace cold. The pack will turn at the next fork.', 'static');
    } else {
      b.fx('heat', furnace, 'E3', 10, 0.75, true);
      b.pin('E3', 'Heat signal', 'secondary');
    }
  }
  if (!b.flag('cut') && b.action('cut-seam', 'Cut saddle vein', 'C2', armedAt(b, 'C2', 20), 'Guns on saddle')) {
    b.set('cut', true);
    scorch(b, 'C2', 25);
    b.say('C2', 'Saddle cold. The canyon is still connected.', 'burn');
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
      b.say('E3', 'Keep moving. The battery can finish one tank.', 'forge');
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
        b.say('E3', 'Battery spent. One Brawler out.', 'forge');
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
    if (!b.flag('started') && b.now < 4 && b.sim.queueProduction(0, 'vehicle', 'tank')) {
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
      return b.fail('No attackers or usable production sites remain.');
    const hot = b.flag('heater');
    b.show(
      'Break the east blockade. Capture or wreck the clamp works.',
      cleared +
        '/2 road guns · ' +
        (b.disabled('clamp') ? 'Works disabled' : 'Clamp active') +
        ' · ' +
        (trailer(b) ? 'Folded' : hot ? 'Heat 4' : garage ? 'Heat ' + heat : 'Garage lost'),
      b.flag('mouthSealed')
        ? 'Burrow sealed. Surviving packs hunt above ground.'
        : hot
          ? 'Ridge signal live. Clear the factory before the brood reaches it.'
          : 'Loaded plants draw the pack. Folded trailers run cold.',
      'Long sand through C2. Short road through D4. A captured oasis shop can finish a tank without a Yard.'
    );
  },
};
