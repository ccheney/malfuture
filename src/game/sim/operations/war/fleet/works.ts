import { impact, inFlight, shootGround, watchFire } from '../ordnance.js';
import { CRYSTAL_VOLTAIC } from '../../../../crystalSim.js';
import { armed, distance, live, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { erupt, grow, scorch, takeOre } from '../brood/colony.js';
import { outpost } from '../deployment.js';

const tanks = ['westTank', 'middleTank', 'eastTank'];
const seams = ['C3', 'E3'] as const;
const fill = 144;

// Brake cells are charged from real mining sites. Harvesters left on normal
// orders may work either line. An explicit draw sends a rig to a chosen face.
function cut(b: Battle, cell: (typeof seams)[number]) {
  const rich = cell === 'E3',
    center = b.at(cell);
  const rigs = b.units.filter((u) => u.team === 0 && live(u) && u.type === 'harvester');
  const nearby = rigs.filter((u) => distance(center, u) < 19);
  const available = !b.flag('vented:' + cell) && !b.flag('purged:' + cell);
  const crew = nearby.length;
  if (
    available &&
    !crew &&
    b.action(
      'draw-' + cell.toLowerCase(),
      rich ? 'Tap rich shelf' : 'Mine the gate',
      cell,
      rigs.length > 0,
      'Harvester required'
    )
  ) {
    const rig = rigs.sort((a, d) => distance(a, center) - distance(d, center))[0];
    b.send(rig.id, center);
    b.say(
      cell,
      rich
        ? 'This shelf is rich, but pull back as soon as the tanks leak.'
        : 'Watch for roots under the cutters as the gate intake opens.',
      'forge'
    );
  }
  if (
    crew &&
    available &&
    (b.n('charge') < fill || b.n('draw:' + cell) < (rich ? 48 : 90)) &&
    b.every('drill:' + cell, 1.25, 0.34)
  ) {
    const ore = takeOre(b, cell, 15, 6 * Math.min(3, crew));
    if (ore) {
      b.add('charge', ore * (rich ? 2 : 1));
      b.add('draw:' + cell, ore);
      if (b.once('roots:' + cell)) {
        b.scan(cell, 14);
        if (!rich) b.radio('A3', cell);
        b.say(
          cell,
          rich
            ? 'The tanks started leaking when we stripped the top layer.'
            : 'The roots are exposed for the Centurions to burn.',
          'breach'
        );
      }
    } else if (b.every('pressure:' + cell, 9, 0)) grow(b, cell, 12, rich ? CRYSTAL_VOLTAIC : undefined);
  }
  if (!available) return;
  b.pin(cell, rich ? 'Volatile shelf' : 'Root intake', 'secondary');
  if (!b.n('draw:' + cell)) return;
  erupt(b, 'roots:' + cell, 1, cell, ['droid', 'droid', 'droid', 'rocket'], 'C1', rich ? 11 : 16);
  if (rich) {
    const hissing = b.n('draw:' + cell) >= 48;
    const left = b.clock('leak', 19, hissing);
    b.fx('heat', cell, undefined, 17, 1 - left / 19, hissing);
    if (hissing) {
      b.pin(cell, 'Flashover ' + seconds(left), 'primary', left <= 7);
      const hazard = shootGround(b, 'rupture', 'Fire on leaks', cell, 24, 'A gun within 24 m');
      if (hazard || (!left && !inFlight(b, 'rupture'))) {
        b.blast(cell, 17, 2040);
        scorch(b, cell, 19);
        b.set('vented:' + cell, true);
        // A clean shot captures the last pressure. A delayed flashover
        // strips a reservoir, leaving the centre intake as a fallback.
        if (hazard) b.add('charge', 54);
        else b.strike('eastTank');
        b.say(
          cell,
          hazard ? 'The shelf is burning, but we saved the pressure.' : 'Flashover took the east tank.',
          'burn'
        );
      }
    }
  } else {
    const exposed = b.n('draw:' + cell) >= 90;
    b.fx('burrow', cell, undefined, 12, b.n('draw:' + cell) / 90);
    if (
      shootGround(
        b,
        'scorch-roots',
        'Scorch roots',
        cell,
        24,
        exposed ? 'Gun crew needed' : 'Intake still covered',
        exposed
      )
    ) {
      for (const a of b.enemy(cell, 19)) b.strike(a, 1020);
      scorch(b, cell, 17);
      b.set('purged:' + cell, true);
      b.add('charge', 54);
      b.say(cell, 'Burning the last row primed the brake circuit.', 'burn');
    }
  }
}

export const scorchedEarth: OperationScript = {
  deploy(b) {
    const cells: Cell[] = ['B3', 'C1', 'D3'];
    for (const [i, key] of tanks.entries())
      b.health(b.post(key, cells[i], 'Brake tank ' + (i + 1), 0, 'silo', 'protect'), 1750);
    b.pawn('rig', 'C2', 'Intake harvester', 0, 'harvester', 'support', false);
    grow(b, 'C3', 12);
    grow(b, 'E3', 13, CRYSTAL_VOLTAIC);
    b.scan('C3', 14);
  },
  step(b) {
    for (const cell of seams) cut(b, cell);
    const intact = tanks.filter((key) => b.owns(key));
    if (!intact.length) return b.fail('We lost brake pressure when all three reservoirs ruptured.');
    const n = b.n('charge'),
      done = n >= fill;
    if (n >= 63) b.save(1, intact.length > 1);
    if (!b.flag('burn') && b.every('break-line', 47, 14)) {
      const source = b.spawn(1, 'C4', ['droid', 'droid', 'droid', 'tank']);
      b.send(
        source.map((u) => u.id),
        b.get(intact[0])!,
        true
      );
      b.say('C4', 'Cutters coming up under the bank.', 'breach');
    }
    const full = done && (!!b.flag('purged:C3') || !!b.flag('vented:E3'));
    if (
      full &&
      !b.flag('burn') &&
      b.action('fire-bank', 'Fire sterilizers', 'C1', !b.player.lowPower, 'Restore power', 'C3')
    ) {
      b.set('burn', true);
      b.save(2);
      b.say('C1', 'Keep the bank intact while the brakes fire.', 'burn');
    }
    for (const key of intact) {
      const tank = b.get(key)!;
      b.fx('load', tank, undefined, 5, n / fill, !!b.flag('burn'));
      b.mark(key, tank.hp < tank.maxHp * 0.36);
    }
    if (b.flag('burn')) {
      const time = b.clock('firing', 11, !b.player.lowPower);
      if (time <= 3) {
        const gun = b.get(intact[0])!;
        for (const cell of seams) {
          if (b.once('burn:' + cell)) b.scan(cell, 7, 7);
          b.fx('shell', gun, cell, 9, 1 - time / 3, true);
        }
        if (b.once('fireBank')) {
          watchFire(b, gun, b.at('C3'), 3);
          b.cue('volley');
        }
      }
      if (time <= 0) {
        for (const cell of seams) {
          impact(b, cell, 14);
          scorch(b, cell, 22);
          b.blast(cell, 22, 1600, 0);
        }
        return b.win(b.flag('vented:E3') ? 'B' : 'A');
      }
      return b.show(
        'Hold the brake circuit',
        seconds(time) + ' · ' + intact.length + '/3 tanks',
        b.player.lowPower ? 'No power to the sterilizers.' : 'Pressure dropping at the outlet.'
      );
    }
    b.show(
      full ? 'Fire the basin sterilizers' : done ? 'Purge the intake' : 'Charge the brake bank',
      Math.floor(100 * Math.min(1, n / fill)) + '% · ' + intact.length + '/3 tanks',
      b.n('draw:E3') >= 48 && !b.flag('vented:E3')
        ? 'E3 flashover in ' + seconds(b.n('clock:leak'))
        : 'A spare tank can carry the charge.',
      'Mine C3 and scorch the roots, or withdraw from E3 before shooting the leaks.'
    );
  },
};

const barges = ['tug', 'breaker', 'cruiser'];
const stops: Cell[] = ['C4', 'A3', 'B4', 'C4'];
function commission(b: Battle, cell: Cell, salvaged: boolean) {
  b.set('taken', true);
  b.set('salvage', salvaged);
  b.strike('yardship');
  b.strike('lathe');
  outpost(b, cell);
  // With June in the boarding party, an automatic attack on A3 can sink
  // the entire flotilla. Leave the new guns under the commander's orders.
  b.spawn(0, cell, ['siege', 'skimmer', 'skimmer']);
  b.say(
    cell,
    salvaged
      ? 'The lathe is back in service and the first guns are on the bank.'
      : 'We’ve taken the yard and turned the launch rails around.',
    'forge'
  );
  b.scan('A3', 20);
  b.save(1);
}

function boarding(b: Battle) {
  const yard = b.unit('yardship');
  if (yard) {
    const cell = b.cell(yard);
    b.set('berth', cell);
    const stopped = b.disabled('motor') || yard.hp < yard.maxHp * 0.41;
    const next = b.n('stop') % stops.length;
    if (stopped && b.once('pinned')) {
      b.sim.issueStop(yard.id);
      b.say(b.visible(yard) ? cell : 'C4', 'We’ve pinned the workshop and the deck is opening.', 'load');
    }
    const arrived = stopped || b.travel('yardship', [stops[next]], false, 12);
    const stay = b.clock('service', 16, arrived);
    if (!stopped && arrived && !stay) {
      b.add('stop', 1);
      b.set('route:yardship', 0);
      b.reset('service', 16);
    }
    const auditors = b.troops(yard, 14).filter((u) => u.type === 'engineer');
    if (arrived && auditors.length && b.visible(yard)) b.radio('A4', cell);
    const progress = b.hold('board', arrived && auditors.length > 0, 4, 0.6);
    if (progress >= 4) return commission(b, cell, false);
    b.targets('motor');
    b.mark('yardship', arrived, arrived ? 'Workshop open' : 'Moving yard');
    if (b.visible(yard)) b.fx('tow', yard, undefined, 14, progress / 4, arrived);
    if (!auditors.length && !b.units.some((u) => u.team === 0 && u.type === 'engineer' && live(u)))
      b.pin('C4', 'Salvage the hull', 'secondary');
    b.show(
      'Board the moving yard',
      percent(yard) + ' · Boarding ' + Math.floor(25 * progress) + '%',
      stopped
        ? 'Workshop pinned.'
        : arrived
          ? 'Service deck open for ' + seconds(stay)
          : 'Track the workshop to its next stop now that it’s packed up.',
      'Send an Auditor aboard when the yard opens. If it sinks, salvage the lathe.'
    );
  } else {
    const cell = (b.flag('berth') || 'C4') as Cell;
    if (b.once('lathe')) {
      b.health(b.pawn('lathe', cell, 'Portable lathe', 0, 'logistics', 'protect'), 1630);
      b.say(cell, 'Keep the recovery crews away from the lathe on the bank.', 'hit');
    }
    const tool = b.unit('lathe');
    const engineer = b.units.find((u) => u.team === 0 && u.type === 'engineer' && live(u));
    if (!tool && !engineer)
      return b.fail('Without the last Auditor or the portable lathe, we couldn’t recover the workshop.');
    const post = tool ?? b.at(cell);
    const salvage = b.troops(post, 14).filter((u) => u.id !== tool?.id && !u.flying);
    const working = salvage.some((u) => u.type === 'engineer') || (!!tool && salvage.some(armed));
    const left = 6 - b.hold('recover', working, 6, 0.5);
    if (left <= 0) return commission(b, b.cell(post), true);
    if (tool) b.mark('lathe', true);
    else b.pin(cell, 'Tool chest', 'primary', true);
    b.show(
      'Recover the workshop',
      seconds(left) + ' · ' + (tool ? 'Lathe intact' : 'Lathe lost'),
      'Rustborn is trying to strip the bank.',
      tool ? 'Guard the lathe with a ground crew.' : 'An Auditor can rebuild the lathe at the wreck.'
    );
  }
}

export const prizeLaw: OperationScript = {
  deploy(b) {
    b.health(b.pawn('yardship', 'C4', 'Folding workshop', 1, 'mcv'), 2300);
    b.health(b.post('motor', 'D4', 'Bridge motor', 1, 'power'), 1260);
    b.set('berth', 'C4');
    for (const [i, key] of barges.entries())
      b.health(b.pawn(key, i === 2 ? 'B4' : 'A3', 'Salvage barge', 1, i === 1 ? 'siege' : 'skimmer'), 1120);
    b.scan('C4', 16);
    b.scan('D4', 11);
  },
  step(b) {
    if (!b.flag('taken')) return boarding(b);
    const lost = b.count(barges);
    if (lost === barges.length) return b.win(b.flag('salvage') ? 'B' : 'A');
    b.targets(...barges);
    if (lost) b.save(2);
    b.show(
      'Sink the salvage flotilla',
      lost + '/3 barges sunk',
      'Boarding crews mass at A3.',
      'The stolen works can build more skimmers.'
    );
  },
};
