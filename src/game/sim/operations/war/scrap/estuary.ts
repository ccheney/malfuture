import { armed, distance, type Battle, type Cell, type OperationScript } from '../battle.js';
import { drop, friendly, lastLocation, saveLocation, towAt } from './equipment.js';
import { orderWarGroup } from '../../warEnemy/index.js';
import { spawnSiteBuilding } from '../sites.js';
import { spawnDetachmentFormation } from '../../encounter.js';

const spans = [
  ['high', 'C2'],
  ['low', 'D4'],
] as const;

/** The air wing has one shaped load for each depot. Dropping it requires a
 * surviving gunship on station. The wing can leave once the bomb is loose.
 * Breaking a span cuts off further ordnance from the far bank. */
function airRaid(b: Battle) {
  for (const [key, cell, team] of [
    ['north', 'C1', 2],
    ['east', 'E2', 1],
  ] as const) {
    const depot = b.building(key);
    if (!depot || depot.team === 0 || b.flag('hit:' + key)) continue;
    const drop = 'drop:' + key;
    if (!b.flag(drop)) {
      if (b.disabled('high') || b.disabled('low')) continue;
      const wing = friendly(b, 'gunship').find((u) => distance(u, depot) < 24);
      const ready = !!wing && b.visible(depot);
      if (!b.action('bomb-' + key, 'Bomb ' + cell + ' depot', cell, ready, 'Gunship in sight of depot within 24 m'))
        continue;
      b.set(drop, true);
      b.fx('strike', wing!, depot, 6, 1, true);
      b.say(cell, 'The bombing run sent their armor back to base.', 'flight');
      orderWarGroup(b.sim, team, cell, 'defend');
    }
    const left = b.clock(drop, 3);
    b.fx('warning', cell, undefined, 12, 1 - left / 3);
    if (left) continue;
    b.set('hit:' + key, true);
    b.strike(depot, 2250);
    if (depot.hp > 0) depot.empTimer = Math.max(24, depot.empTimer ?? 0);
    b.fx('blast', cell, undefined, 12, 1, true);
    b.cue('breach');
    b.save(1);
  }
}

function bridges(b: Battle) {
  for (const [key, cell] of spans) {
    if (!b.disabled(key)) {
      const crew = b.troops(cell, 25).some(armed);
      if (b.action('drop-' + key, 'Blow ' + cell, cell, crew, 'Demolition crew within 25 m')) b.strike(key);
      b.mark(key);
    }
    if (!b.disabled(key)) continue;
    if (b.once('cut:' + key)) {
      b.blast(cell, 18, 1650, 0);
      drop(b, cell, 240);
      for (let i = 0; i < 5; i++) spawnSiteBuilding(b.sim, 0, cell, 'wall', 1, i);
      if (key === 'high') {
        orderWarGroup(b.sim, 2, 'D4', 'attack');
        orderWarGroup(b.sim, 1, 'D4', 'defend');
      } else orderWarGroup(b.sim, 1, 'C2', 'attack');
      b.say(cell, 'Our tow crews can build a gun from the fallen span.', 'breach');
      b.save(1);
    }
    const heap = b.sim.scrapFields.find((f) => f.amount >= 85 && distance(f, b.at(cell)) < 23);
    if (heap && !b.flag('gun:' + key)) {
      if (b.action('salvage-' + key, 'Forge span gun', cell, !!towAt(b, cell), 'Tow-Rig at broken span')) {
        heap.amount -= 85;
        b.set('gun:' + key, true);
        spawnSiteBuilding(b.sim, 0, cell, 'turret', 1, 8);
        b.cue('forge');
      }
      b.pin(cell, 'Bridge steel', 'secondary');
    }
  }
}

function custody(b: Battle) {
  const runner = b.unit('runner');
  if (runner) {
    const team = runner.team;
    const depot = team === 1 ? 'east' : 'north';
    const retreat: Cell = team === 1 ? 'E2' : 'C1';
    const via: Cell = team === 1 || b.disabled('high') ? 'D4' : 'C2';
    saveLocation(b, 'case', runner);
    if (b.visible(runner)) b.mark('runner', true, 'Stolen cradle');
    else b.pin(retreat, 'Intercept escape', 'primary', true);
    if (b.travel('runner', [via, retreat], false, 18)) {
      if (!b.disabled(depot)) b.fail('Enemy crews towed the cradle to their depot.');
      else b.strike(runner);
    }
    return;
  }
  if (b.flag('stolen')) {
    const crate = lastLocation(b, 'case', 'A5');
    const guarded = b.troops(crate, 22).some(armed) || !!towAt(b, crate);
    b.pin(b.cell(crate), 'Recover cradle', 'extract', true, crate);
    const t = b.hold('retrieve', guarded, 3, 1);
    if (t === 3) {
      b.set('stolen', false);
      b.set('returned', true);
      b.say(crate, 'Cradle back on the line.', 'tow');
    }
    return;
  }
  if (b.flag('returned')) return;
  const caseSite = b.building('case');
  const point = caseSite ?? b.at('A5');
  const protection = b.troops(point, 19).some(armed);
  const thief = b
    .enemy(point, 18)
    .find((u) => !u.flying && ((u.team === 1 && !b.disabled('east')) || (u.team === 2 && !b.disabled('north'))));
  const exposed = !!thief && !protection;
  const progress = b.hold('seize', exposed, 9, 3);
  if (progress > 0) b.pin('A5', 'Theft ' + Math.floor((progress * 100) / 9) + '%', 'primary', true);
  else b.pin('A5', 'Cradle', 'secondary');
  if (thief && progress === 9) {
    b.set('stolen', true);
    b.strike('case');
    const truck = b.health(b.pawn('runner', 'A5', 'Stolen cradle', thief.team, 'logistics', 'prize', false), 1550);
    saveLocation(b, 'case', truck);
    b.say('A5', 'Stop the tow before they get the cradle to the depot.', 'tow');
    b.radio('R7', 'A5');
  }
}

export const fiveBridges: OperationScript = {
  deploy(b) {
    b.health(b.post('east', 'E2', 'Glassbone depot', 1, 'factory'), 3150);
    b.health(b.post('north', 'C1', 'Ironbloom depot', 2, 'factory'), 3350);
    b.post('high', 'C2', 'High span', 2, 'wallgate', 'hazard');
    b.post('low', 'D4', 'South span', 1, 'wallgate', 'hazard');
    b.health(b.post('case', 'A5', 'Cradle lock', 0, 'silo', 'protect'), 2700);
    // Launch over the open northeast bank of A5. In the default crosswind
    // a launch between the extractor and the radar crashes into the base
    // before the player can read the depot orders.
    const bank = b.at('A5');
    spawnDetachmentFormation(b.sim, 0, ['gunship', 'gunship', 'interceptor'], bank.x + 12, bank.z - 15, 0);
    b.scan('D4', 9);
    b.scan('C2', 10);
  },
  step(b) {
    bridges(b);
    airRaid(b);
    custody(b);
    if (b.ended) return;
    const east = b.disabled('east'),
      north = b.disabled('north');
    if (east && b.once('east')) {
      b.set('halt:1', true);
      orderWarGroup(b.sim, 1, 'D4', 'withdraw');
      b.save(2);
    }
    if (north && b.once('north')) {
      b.set('halt:2', true);
      orderWarGroup(b.sim, 2, 'C2', 'withdraw');
      b.save(2);
    }
    if (east && north && !b.flag('stolen')) return b.win(b.disabled('high') || b.disabled('low') ? 'A' : 'B');
    b.targets('east', 'north');
    const air = friendly(b, 'gunship').length;
    b.show(
      'Cut off both armies by capturing or destroying their last depots.',
      Number(east) + Number(north) + '/2 depots · ' + air + ' gunships',
      b.flag('stolen')
        ? 'Intercept the rival tow before it hooks the loose cradle.'
        : 'Guard the cradle at A5 because stranded troops can still attack.',
      b.disabled('high') || b.disabled('low')
        ? 'The broken spans yield steel for guns.'
        : 'Drop the high span to funnel both columns into D4 or keep both spans intact for one airstrike on each depot.'
    );
  },
};
