import { armed, distance, percent, seconds, type Battle, type OperationScript } from '../battle.js';
import { armedAt, bind, friendly, recoveredShop, works } from './equipment.js';
import { relocate, trailer } from './workshop.js';

function boardingParty(b: Battle) {
  const ship = b.unit('ship');
  const lost = b.building('garage');
  if (!lost || lost.team === 0) {
    // A regular engineer recapture can happen between campaign ticks.
    if (b.flag('stolen')) {
      b.set('stolen', false);
      b.set('tethered', false);
      b.set('route:ship', 0);
      b.reset('escape', 32);
    }
    return false;
  }
  // A captured works remains a real, targetable structure until the carrier
  // leaves. A field recapture or breaking the ship's cable releases it.
  const freed = !ship || b.troops(lost, 17).some((u) => u.type === 'engineer') || b.secure(lost, 17, 2);
  if (freed) {
    b.seize('garage');
    b.say(lost, 'Workshop back in our hands.', 'tow');
    b.set('stolen', false);
    b.set('tethered', false);
    b.reset('escape', 32);
    return false;
  }
  if (!b.flag('stolen')) {
    b.set('stolen', true);
    b.say(lost, 'They’ve boarded the workshop. Take it back or sink their ship.', 'hit');
    b.radio('R4');
    b.set('route:ship', 0);
  }
  b.mark('garage', true, 'Recover shop');
  // A shore party can steal the keys while its carrier is still across
  // the harbor. Escape starts when the carrier actually reaches the quay.
  if (!b.flag('tethered')) {
    if (!b.travel('ship', [lost], false, 20)) return false;
    b.set('tethered', true);
    b.set('route:ship', 0);
  }
  const remaining = b.deadline('escape', 32);
  if (!remaining && b.travel('ship', ['C3', 'C2', 'E1'], false, 16)) return true;
  if (b.visible(ship)) b.fx('tow', ship, lost, 4, 1, true);
  return false;
}

function dock(b: Battle) {
  const ship = b.unit('ship');
  if (!ship || b.flag('stolen')) return;
  const shop = recoveredShop(b, 'garage', 'Rolling Garage');
  const drained = b.disabled('intake');
  const raised = !b.disabled('span') && !drained;
  if (shop && shop.id !== b.n('lastGarage')) {
    b.set('lastGarage', shop.id);
    b.set('bait', true);
    b.set('route:ship', 0);
    b.set('baitX', shop.x);
    b.set('baitZ', shop.z);
  }
  if (
    shop &&
    !b.flag('bait') &&
    b.action('bait', 'Broadcast workshop signal', b.cell(shop), !!shop && !shop.packing, 'Deployed Garage')
  ) {
    b.set('bait', true);
    b.set('baitX', shop.x);
    b.set('baitZ', shop.z);
    b.set('route:ship', 0);
  }
  const bait = !!b.flag('bait');
  const target = { x: b.n('baitX'), z: b.n('baitZ') };
  const docked = bait && distance(ship, target) < 22;
  if (!docked && bait) b.travel('ship', ['C2', 'C3', target], false, 18);
  if (!bait && !drained) {
    if (b.travel('ship', ['C2', 'E1'], false, 13)) b.set('route:ship', 0);
  }
  if ((drained || docked) && b.once('exposure')) {
    b.say(
      'C3',
      drained ? 'Fire from the bluff while the cordon is grounded.' : 'Stop the boarding party at the quay.',
      'water'
    );
    b.save(2);
  }
  if (raised && !docked) {
    b.sim.caches.grantOvershield(ship, 1100, 1);
    if (b.visible(ship)) b.fx('shield', ship, undefined, 12, 1, true);
  } else if (ship.overshield) ship.overshield = 0;
  if (docked && !b.flag('boarding')) {
    b.set('boarding', true);
    const cell = b.cell(ship);
    const team = b.spawn(1, cell, ['engineer', 'rocket', 'droid', 'droid']);
    b.send(
      team.map((u) => u.id),
      target,
      true
    );
    b.reset('dock', 20);
  }
  if (docked && shop && distance(shop, target) < 20) {
    const invader = b.enemy(shop, 14).some((u) => u.type === 'engineer') || b.enemy(shop, 13).filter(armed).length >= 3;
    const capture = b.hold('boarding', invader && !b.troops(shop, 13).some(armed), 5, 1);
    if (capture >= 5) {
      b.seize('garage', 1);
      b.set('hold:boarding', 0);
      return;
    }
  }
  if (docked && b.clock('dock', 20) <= 0) {
    b.set('bait', false);
    b.set('boarding', false);
    b.set('route:ship', 0);
  }
}

export const cutMeLoose: OperationScript = {
  deploy(b) {
    b.post('intake', 'C2', 'Drain intake', 1, 'power', 'hazard');
    b.post('span', 'C3', 'Lift motor', 1, 'wallgate', 'hazard');
    b.post('cordon', 'C3', 'Cordon battery', 1, 'turret');
    b.health(b.pawn('ship', 'E1', 'Auditor ship', 1, 'skimmer'), 5800);
    b.scan('C3', 15);
    b.scan('E1', 13);
  },
  step(b) {
    const garage = works(b, 'factory')[0];
    if (garage && !b.n('lastGarage')) {
      bind(b, 'garage', 'Rolling Garage', garage, 'protect');
      b.set('lastGarage', garage.id);
    }
    if (boardingParty(b)) return b.fail('The Auditor ship cleared the harbor with the workshop.');
    const shop = b.flag('stolen') ? b.building('garage') : recoveredShop(b, 'garage', 'Rolling Garage');
    const canRecover =
      shop || trailer(b) || works(b, 'factory').length || works(b, 'yard').length || friendly(b, 'mcv').length;
    if (!canRecover) return b.fail('We lost the last workshop and every yard that could replace it.');
    if (!b.flag('stolen')) relocate(b, shop);
    const intake = b.building('intake');
    if (intake && intake.team !== 0) {
      b.mark('intake');
      if (b.action('breach-intake', 'Breach intake', 'C2', armedAt(b, 'C2', 24), 'Crew on intake bluff'))
        b.strike(intake);
    }
    const drained = b.disabled('intake');
    if (drained) {
      b.fx('flood', 'C2', 'C3', 18, 1, true);
      if (b.once('drain')) {
        b.strike('span');
        b.strike('cordon', 500);
        b.say('C2', 'Opening the intake stripped the ship of its cover.', 'water');
        b.save(1);
      }
    }
    if (!b.disabled('span')) {
      b.mark('span');
      if (b.action('lower', 'Lower span', 'C3', b.secure('C3', 19), 'Hold the lift motor')) b.seize('span');
    }
    dock(b);
    if (!b.unit('ship') && b.disabled('cordon') && (b.owns('garage') || trailer(b))) return b.win(drained ? 'B' : 'A');
    b.targets('ship', 'cordon');
    const ship = b.unit('ship');
    const hull = ship && b.visible(ship) ? percent(ship) : ship ? 'At sea' : 'Sunk';
    const status = b.flag('stolen')
      ? b.flag('tethered')
        ? 'Boarded · escape in ' + seconds(b.n('clock:escape'))
        : 'Boarded · ship inbound'
      : trailer(b)
        ? 'Workshop folded'
        : shop
          ? 'Garage online'
          : 'Rebuild the Garage';
    b.show(
      'Recover the Garage and destroy the Auditor ship and its escort.',
      'Ship ' + hull + ' · ' + status,
      b.flag('stolen')
        ? 'Stop the carrier or drive the boarders out.'
        : b.flag('bait')
          ? 'Carrier closing on the broadcast.'
          : 'Raised span shields the carrier.',
      drained
        ? 'The ship is exposed.'
        : !shop
          ? 'Unfold the Garage on clear ground.'
          : 'A running workshop draws the carrier ashore, where you can drain its cover at the intake.'
    );
  },
};
