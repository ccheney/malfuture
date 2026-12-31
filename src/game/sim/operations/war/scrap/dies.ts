import { armed, distanceToLine, type Battle, type Cell, type OperationScript } from '../battle.js';
import { spawnSiteBuilding } from '../sites.js';
import { armedAt, friendly, towAt, scatter } from './equipment.js';
import { orderWarGroup } from '../../warEnemy/index.js';

const dies: readonly Cell[] = ['B1', 'C2', 'D3'];

function steel(b: Battle) {
  if (!b.disabled('bridge')) {
    const winch = towAt(b, 'B1', 24);
    const tank = b.troops('B1', 27).some((u) => u.type === 'tank');
    if (!b.flag('pulling') && b.action('steal-span', 'Hook bridge', 'B1', !!winch, 'Tow-Rig at north span')) {
      b.set('pulling', true);
      b.say('B1', 'Cover the hook! They’ve spotted the cable.', 'tow');
    }
    if (b.flag('pulling')) {
      const progress = b.hold('span', !!winch, tank ? 3.5 : 7, 1);
      if (winch) b.fx('tow', winch, 'B1', 7, progress / 7, true);
      if (progress >= (tank ? 3.5 : 7)) {
        b.seize('bridge');
        b.set('stolen', true);
        b.say('B1', 'Taking the bridge forced their armor to turn back.', 'tow');
      }
    }
    b.mark('bridge', false, 'Lift span');
  }
  if (b.disabled('bridge') && b.once('close-span')) {
    orderWarGroup(b.sim, 1, 'D3', 'withdraw');
    for (let i = 0; i < 4; i++) spawnSiteBuilding(b.sim, 0, 'B1', 'wall', 1, i);
    b.set('halt:1', true);
    b.save(1);
  }
  if (!b.flag('pulled')) {
    const magnet = b.building('magnet');
    if (!magnet) return;
    const nearby = b.troops('C2', 27).some(armed);
    if (b.action('reverse-magnet', 'Reverse magnet', 'C2', nearby || magnet.team === 0, 'Engage at the magnet')) {
      b.set('pulled', true);
      b.set('magnetUsed', true);
      b.reset('coil', 13);
      orderWarGroup(b.sim, 1, 'C2', 'attack');
      b.say('C2', 'The magnet’s reversed. Pull their rear guard into the field.', 'tow');
      b.save(1);
    }
    b.mark('magnet');
  }
  if (b.flag('pulled') && b.clock('coil', 13) > 0) {
    b.fx('heat', 'B1', 'C2', 14, b.n('clock:coil') / 13, true);
    for (const u of b.units) {
      if (u.team !== 1 || !armed(u) || u.flying || distanceToLine(u, b.at('B1'), b.at('C2')) > 28) continue;
      if (b.visible(u)) b.fx('tow', 'C2', u, 5, 1, true);
      b.strike(u, 220 * b.dt);
      if (u.hp <= 0) scatter(b, u, 72);
    }
  }
}

function pour(b: Battle, index: number, shop: Cell) {
  const cell = dies[index];
  const key = 'die' + index;
  const melt = 'melt' + index;
  if (b.flag(melt)) return;
  const die = b.get(key);
  const fallen = !die;
  const ring = fallen ? shop : cell;
  const winch = towAt(b, ring, 24);
  const hostile = b.enemy(ring, 18).some(armed);
  const free = !!die && die.team === 0;
  if (fallen && b.once('lost:' + key)) {
    b.say(shop, 'The south dredge has a line on the die that fell in the river.', 'tow');
    b.radio('R3');
  }
  const rigged = b.flag('hooked:' + key);
  if (!rigged) {
    const crew = armedAt(b, ring, 21);
    const canLift = free || !!winch || (crew && !hostile);
    if (
      b.action(
        'pour-' + index,
        (fallen ? 'Dredge ' : 'Melt ') + cell,
        ring,
        canLift,
        fallen ? 'Dredge crew at the shears' : 'Tow team or clear perimeter'
      )
    ) {
      b.set('hooked:' + key, true);
      b.say(ring, 'Keep them off the cable while it’s under tension.', 'forge');
    }
    b.pin(ring, fallen ? 'Dredge ' + cell : 'Die ' + (index + 1), 'primary', false, die);
    return;
  }
  const time = fallen ? 12 : winch ? 5 : 8;
  const secured = free || !!winch || armedAt(b, ring, 22);
  const done = b.hold('pour:' + key, secured && !hostile, time, 0.35);
  b.pin(
    ring,
    hostile ? 'Drive them back' : !secured ? 'Hold the line' : 'Pour ' + Math.round((done * 100) / time) + '%',
    'extract',
    true
  );
  b.fx('tow', ring, shop, 6, done / time, true);
  if (done < time) return;
  if (die) b.strike(die);
  b.set(melt, true);
  const count = b.add('pours', 1);
  b.sim.depositRawScrap(0, 80, { silent: true });
  const gun = spawnSiteBuilding(b.sim, 0, shop, 'turret', 1, index + 3);
  b.fx('blast', gun, undefined, 6, 1, true);
  b.say(shop, 'Pour ' + count + ' put another gun on the foundry wall.', 'forge');
  b.save(count);
}

export const repossession: OperationScript = {
  deploy(b) {
    b.post('bridge', 'B1', 'Cart bridge', 1, 'wallgate', 'hazard');
    b.post('magnet', 'C2', 'Magnet', 1, 'power', 'hazard');
    b.health(b.post('shears', 'B3', 'Rolling shears', 0, 'repairbay', 'protect'), 2200);
    b.health(b.post('spare', 'B5', 'Spare shears', 0, 'silo', 'protect'), 1500);
    for (const [index, cell] of dies.entries())
      b.health(b.post('die' + index, cell, 'Casting die', 1, 'silo', 'prize'), 1350);
    b.scan('B1', 10);
    b.scan('C2', 10);
  },
  step(b) {
    const shop = b.owns('shears') ? 'B3' : b.owns('spare') ? 'B5' : undefined;
    if (!shop) return b.fail('We melted ' + b.n('pours') + ' of 3 dies before we lost both sets of shears.');
    b.mark(shop === 'B3' ? 'shears' : 'spare');
    steel(b);
    for (let i = 0; i < dies.length; i++) pour(b, i, shop);
    if (b.n('pours') === 3) return b.win(b.flag('magnetUsed') && !b.flag('stolen') ? 'B' : 'A');
    if (!b.disabled('bridge') && b.n('reserve') < 3 && b.every('armor', 51, 18)) {
      b.add('reserve', 1);
      const tanks = b.spawn(1, 'B1', ['tank', 'tank']);
      b.send(
        tanks.map((u) => u.id),
        shop,
        true
      );
      b.say('B1', 'Anvils rolling for the shears.', 'warning');
    }
    const exposed = b.enemy(shop, 22).some(armed);
    b.show(
      'Keep a set of shears running long enough to melt three stolen dies',
      b.n('pours') + '/3 poured · ' + friendly(b, 'towrig').length + ' tow rigs',
      exposed
        ? 'The shears are under fire.'
        : b.flag('stolen')
          ? 'Bridge in Rustborn hands.'
          : 'Anvils are crossing the cart bridge.',
      'A winch is faster, but you can dredge up a destroyed die at ' + shop + '.'
    );
  },
};
