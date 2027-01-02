import { impact, watchFire } from '../ordnance.js';
import { workshopSuccessor } from '../../../../campaign/deadWeight/workshop.js';
import { armed, combatant, distance, live, percent, type Battle, type Cell, type OperationScript } from '../battle.js';
import { bind, drop, friendly, lastLocation, nearest, saveLocation, scatter, towAt } from './equipment.js';
import { orderWarGroup } from '../../warEnemy/index.js';
import { erupt } from '../brood/colony.js';

function assemble(b: Battle, cell: Cell, spare = false) {
  const rig = b.health(b.pawn('ram', cell, 'Rust-Crown War-Rig', 0, 'leviathan', 'protect', false), 4900);
  b.set('built', true);
  b.set('shopRoute', spare);
  b.set('carrier', rig.id);
  saveLocation(b, 'ram', rig);
  b.say(rig, 'Clear a path to the door now that the axle is locked.', 'forge');
  b.save(2);
  orderWarGroup(b.sim, 2, 'E1', 'defend');
}

// A fallen tractor is still a viable carrier while Coil can rebuild it.
// On activation the ability enters cooldown before its channel completes.
function recoverable(b: Battle, type: 'towrig' | 'tank') {
  const coil = b.sim.legends.get(0);
  if (!coil?.id || coil.faction !== 'rustborn') return false;
  return coil.wrecks.some((wreck) => {
    if (wreck.type !== type || wreck.cost > b.player.alloy || wreck.until <= b.now) return false;
    const underway = coil.channel?.kind === 'garage' && coil.channel.target === wreck.pile;
    if (!underway && coil.ready[2] >= wreck.until) return false;
    return b.sim.scrapFields.some((p) => p.id === wreck.pile && p.amount > 0 && p.amount >= wreck.amount);
  });
}

/** A hand-fitted field axle or a second chassis bought by stripping the column.
 * Neither route manufactures a permanent command core, factory plan or weapon. */
function repair(b: Battle) {
  // The normal inspector can pack Sunday's workshop. Paid assembly pauses
  // in transit, then resumes at its actual destination on redeployment.
  const site = b.n('site:shop');
  const id = workshopSuccessor(b.rt, site);
  const facility = b.sim.buildingById.get(id);
  const workshop = facility?.team === 0 && facility.hp > 0 ? facility : undefined;
  if (workshop && id !== site) bind(b, 'shop', 'Road workshop', workshop, 'protect');
  const mobile = b.sim.unitById.get(id);
  const folded = mobile?.team === 0 && live(mobile);
  if (folded) b.pin(b.cell(mobile), 'Workshop folded', 'secondary', false, mobile);
  const shell = b.building('chassis');
  if (shell) {
    const secure = b.secure(shell, 23, 2);
    const nearby = !!towAt(b, shell, 25);
    const active = secure && nearby;
    const progress = b.hold('axle', active, 14, 0.3);
    const crawlers = ['stripper', 'picker'].map((k) => b.unit(k)).filter((c) => c && distance(c, shell) < 19);
    if (crawlers.length) b.strike(shell, crawlers.length * 45 * b.dt);
    b.fx('tow', shell, towAt(b, shell, 25), 5, progress / 14, active);
    b.mark('chassis', crawlers.length > 0, active ? 'Fitting axle' : 'Hold wreck');
    if (progress >= 14 && shell.hp > 0) {
      b.strike(shell);
      assemble(b, 'C3');
      return;
    }
    if (active && b.once('mount')) {
      b.save(1);
      b.say('C3', 'Keep the crawlers off the axle.', 'tow');
    }
  }
  if (workshop && !workshop.packing) {
    const at = b.cell(workshop);
    const donor = nearest(
      workshop,
      friendly(b, 'tank').filter((u) => distance(u, workshop) < 29)
    );
    const paid = b.n('parts') >= 2;
    if (!paid && b.action('strip', 'Strip Brawler · +120 Alloy', at, !!donor, 'A Brawler within 29 m') && donor) {
      b.strike(donor);
      b.sim.depositAlloy(0, 120, { silent: true });
      b.add('parts', 1);
      b.say(at, 'Another wheelset for the spare chassis.', 'forge');
    }
    const enough = b.player.alloy >= 190;
    if (
      paid &&
      !b.flag('assembling') &&
      b.action('buy-ram', 'Fit spare chassis · 190 Alloy', at, enough, '190 Alloy required')
    ) {
      b.player.alloy -= 190;
      b.set('assembling', true);
      b.save(1);
    }
    if (b.flag('assembling')) {
      const remaining = b.clock('assembly', 8);
      b.fx('load', workshop, undefined, 10, 1 - remaining / 8, true);
      if (remaining <= 0) {
        assemble(b, at, true);
        return;
      }
    }
    b.mark('shop', false, b.flag('assembling') ? 'Fitting spare chassis' : 'Workshop');
  }
  const tractors = friendly(b, 'towrig').length;
  const crew = b.units.filter((u) => u.team === 0 && !u.flying && combatant(u) && !b.sim.legends.special(u.id)).length;
  const fieldPossible = !!shell && (tractors ? crew >= 2 : crew > 0 && recoverable(b, 'towrig'));
  const donorCount = b.n('parts') + friendly(b, 'tank').length;
  const backupPossible =
    (workshop || folded) && (donorCount >= 2 || b.flag('assembling') || (donorCount === 1 && recoverable(b, 'tank')));
  if (!fieldPossible && !backupPossible)
    return b.fail('We lost both chassis before the ram could break through the mine door.');
  b.targets('stripper', 'picker');
  b.show(
    'Hold the wreck with a Tow-Rig and escort or fit the spare at the shop.',
    'Axle ' + Math.round((b.n('hold:axle') * 100) / 14) + '% · Spare ' + b.n('parts') + '/2 wheelsets',
    shell
      ? 'Crawlers strip the field chassis.'
      : 'We’ve lost the chassis. Protect the workshop so we can build a spare.',
    folded
      ? 'Unfold the Garage on clear ground.'
      : 'Coil can rebuild a lost escort. To fit the spare, strip two Brawlers and spend 190 Alloy.'
  );
}

function rescue(b: Battle) {
  if (!b.flag('loose')) {
    b.set('loose', true);
    b.set('charging', false);
    b.set('hold:strike', 0);
    b.set('hold:recover-ram', 0);
    b.set('hold:crush-ram', 0);
    const crash = lastLocation(b, 'ram', 'C3');
    scatter(b, crash, 120);
    b.say(crash, 'Send a tractor to recover the ram from the wreck.', 'hit');
    b.radio('R8');
  }
  const spot = lastLocation(b, 'ram', 'C3');
  const tractor = towAt(b, spot, 20);
  const enemies = b.enemy(spot, 18).some(armed);
  const loss = b.hold('crush-ram', enemies && !b.troops(spot, 18).some(armed), 20, 1);
  if (loss === 20) return b.fail('The brood tore the salvage ram apart.');
  const alive = friendly(b, 'towrig').length;
  if (!alive && !recoverable(b, 'towrig'))
    return b.fail('The ram survived, but we lost the last tractor that could tow it.');
  const lift = b.hold('recover-ram', !!tractor, 5, 1);
  b.pin(b.cell(spot), 'Recover ram', 'extract', true, spot);
  if (tractor) b.fx('tow', tractor, spot, 7, lift / 5, true);
  if (tractor && lift >= 5) {
    bind(b, 'ram', 'Salvage ram', tractor, 'protect');
    b.set('carrier', tractor.id);
    b.set('loose', false);
    b.say(tractor, 'The tractor can still ram the door without the rig.', 'tow');
  }
  b.show(
    'Recover the dropped salvage ram with a Tow-Rig.',
    Math.round(lift * 20) + '% hooked',
    loss ? 'Ram under attack.' : '',
    alive ? 'Deny the wreck to both armies.' : 'Good as New'
  );
}

function breach(b: Battle) {
  const rig = b.unit('ram');
  if (!rig || !live(rig)) return rescue(b);
  saveLocation(b, 'ram', rig);
  const door = b.building('door');
  const target = door ?? b.at('E1');
  const gap = distance(rig, target);
  if (!b.flag('charging') && b.action('ram-door', 'Commit ram', b.cell(rig), gap < 34, 'Carrier within 34 m', 'E1')) {
    b.set('charging', true);
    b.send(rig.id, target);
    b.save(3, rig.hp > 470);
    b.say(target, 'Brace for impact as we hit the crossbar!', 'tow');
  }
  if (b.flag('charging')) {
    if (gap > 40) b.set('charging', false);
    else {
      if (gap > 10 && b.every('ram:drive', 2, 1)) b.send(rig.id, target);
      const contact = b.hold('strike', gap <= 12, 2);
      if (contact > 0 && contact <= b.dt) watchFire(b, rig, target, 2);
      b.fx('tow', rig, target, 7, contact / 2, true);
      if (contact >= 2) {
        impact(b, target);
        b.strike('door');
        b.blast(target, 21, 1800, 0);
        b.say(target, 'Mine door off its hinges.', 'breach');
        b.result('carrier', rig.type);
        return b.win(b.flag('shopRoute') ? 'B' : 'A');
      }
    }
  }
  b.mark('ram');
  b.pin('E1', 'Mine door', 'extract', true, target);
  b.show(
    'Drive the salvage ram through the mine door.',
    'Hull ' + percent(rig) + ' · ' + Math.round(gap) + ' m to the hinge',
    'The ram has no siege gun, so keep its escorts between it and the guns.',
    'Start the charge within 34 m. If the ram drops, a surviving tractor can tow it.'
  );
}

export const buildAMonster: OperationScript = {
  deploy(b) {
    b.health(b.post('shop', 'B4', 'Road workshop', 0, 'factory', 'protect'), 3500);
    b.post('spares', 'B4', 'Wheel stock', 0, 'alloysilo', 'support');
    b.post('dynamo', 'B4', 'Workshop dynamo', 0, 'power', 'support');
    b.health(b.post('chassis', 'C3', 'Broken chassis', 0, 'silo', 'prize'), 4900);
    b.health(b.post('door', 'E1', 'Mine door', 2, 'wallgate', 'target'), 32000);
    b.pawn('stripper', 'E4', 'Axle cutter', 2, 'logistics');
    b.pawn('picker', 'E4', 'Scrap crawler', 2, 'logistics');
    b.post('pit', 'D2', 'Gun nest', 2, 'turret');
    b.scan('C3', 17);
    b.scan('E4', 10);
    drop(b, 'C3', 220);
  },
  step(b) {
    if (!b.flag('built')) {
      if (b.clock('approach', 16) <= 0) b.travel('stripper', ['C3'], false, 13);
      if (b.clock('second', 36) <= 0) b.travel('picker', ['C3'], false, 13);
      repair(b);
      return;
    }
    if (b.near('ram', 'D2', 47) || b.flag('mouth:flank'))
      erupt(b, 'flank', 1, 'D2', ['rocket', 'rocket', 'droid', 'droid'], 'E1', 10);
    breach(b);
  },
};
