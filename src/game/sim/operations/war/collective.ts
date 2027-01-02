import { armed, distance, percent, seconds, type Battle, type Cell, type OperationScript } from './battle.js';
import { grow, scorch, aliveBed, erupt } from './brood/colony.js';
import { lastTrain } from './rail.js';
import { isEnemyUnitConcealedToViewer } from '../../../visibilityHelpers.js';

const theVoice: OperationScript = {
  deploy(b) {
    b.health(b.post('long', 'A1', 'Long gun', 1, 'artillery'), 1040);
    // The stair battery enfilades the runner's escape route. Charging the
    // kiosk and the long gun alone leaves the eastern battery in action.
    b.health(b.post('cross', 'D2', 'Crossfire', 1, 'turret'), 860);
    b.post('light', 'A2', 'Power kiosk', 1, 'power', 'hazard');
    b.pawn('spotter', 'C3', 'Switch runner', 1, 'scout');
    b.scan('C3', 12);
  },
  step(b) {
    const dark = b.disabled('light'),
      runner = b.unit('spotter'),
      guns = ['long', 'cross'],
      dead = b.count(guns);
    if (dead === 2) return b.win(dark ? 'B' : 'A');
    if (!b.units.some((u) => u.team === 0 && armed(u)))
      return b.fail('We silenced ' + dead + ' of 2 guns before losing our last skimmer.');
    const calling = runner && !dark && !b.disabled('long') && !b.flag('call');
    if (calling && b.elapsed > 13 && b.visible(runner)) b.radio('G1');
    if (calling && b.elapsed > 13 && b.travel('spotter', ['D3', 'E3']) && b.once('call')) {
      b.set('call', true);
      b.say('E3', 'The scout reached the switch and called in fire on the stair.', 'volley');
    }
    if (b.flag('call') && !b.flag('collapsed')) {
      const left = b.clock('stair', 9);
      b.fx('strike', 'A1', 'E3', 22, 1 - left / 9);
      b.pin('E3', 'Strike ' + seconds(left), 'primary', true);
      if (left <= 0) {
        b.blast('E3', 22, 620);
        b.cue('hit');
        b.set('collapsed', true);
        for (let i = 0; i < 5; i++) b.post('rubble' + i, 'E3', 'Fallen stair', 1, 'wall', 'hazard');
      }
    }
    for (const k of guns) {
      const gun = b.building(k);
      if (!gun || gun.team === 0) continue;
      const wheels = b.troops(gun, Math.max(25, (gun.weapon?.range ?? 0) + 5)).filter((u) => u.type === 'scout');
      const bait = wheels.find(
        (u) =>
          !b.flag('turn:' + k + ':' + u.id) &&
          b.troops(u, 11).length === 1 &&
          b.sim.teamFogs[1]?.isWorldVisible?.(u.x, u.z) &&
          !isEnemyUnitConcealedToViewer(u, b.sim, 1)
      );
      if (dark) gun.empTimer = Math.max(gun.empTimer, 0.5);
      else {
        if (bait && b.n('clock:traverse:' + k) <= 0) {
          b.set('turn:' + k + ':' + bait.id, true);
          b.set('lure:' + k, bait.id);
          b.reset('traverse:' + k, b.hard ? 7 : 10);
          b.say(bait, 'The gun has turned away, leaving the rear stair clear.', 'static');
        }
        const delay = b.clock('traverse:' + k, 0);
        if (delay > 0) {
          gun.cooldown = Math.max(gun.cooldown, delay);
          const tracked = wheels.find((u) => u.id === b.n('lure:' + k));
          if (tracked) b.fx('laser', gun, tracked, 4, 0.6);
          b.pin(b.cell(gun), 'Turning ' + seconds(delay), 'primary', true);
        }
      }
      if (b.every('flash:' + k, 17, 6)) b.scan(gun, 2, 5);
    }
    if (dead === 1 || dark) b.save(1);
    b.targets(...guns, 'light');
    if (calling && !b.flag('call')) b.mark('spotter');
    b.show(
      'Silence the Ironbloom gun team',
      dead + '/2 guns · ' + (dark ? 'Lights out' : 'Kiosk live'),
      b.flag('collapsed')
        ? 'The rear stair took a direct hit.'
        : b.flag('call')
          ? 'The scout reached the switch and called in fire on the stair.'
          : calling
            ? 'A scout is running for the E3 switch.'
            : 'No call from the yard.',
      dark ? 'With the kiosk down, aim at the last muzzle flash.' : 'Send one bike ahead to turn a gun.'
    );
  },
};

const rootFeeds = [
  ['low', 'A3', 'B3'],
  ['high', 'D2', 'D3'],
] as const;
const surgery: OperationScript = {
  deploy(b) {
    b.health(b.post('vault', 'C3', 'Memory vault', 0, 'silo', 'protect'), 4700);
    for (const [k, c, amp] of rootFeeds) {
      const feed = b.health(b.post(k, c, 'Root feeder', 1, 'power'), 2600);
      grow(b, feed, 12);
      b.post('amp-' + k, amp, 'Amplifier', 0, 'turret', 'protect');
    }
    b.pawn('siphon', 'C5', 'Siphon-Barge', 0, 'harvester', 'support', false);
  },
  step(b) {
    if (!b.owns('vault')) return b.fail('The vault floor gave way under the memory stacks.');
    const down = b.count(['low', 'high']);
    if (down === 2) return b.win(b.flag('mined') ? 'A' : 'B');
    if (down) b.save(1);
    for (const [k, c, amp] of rootFeeds) {
      if (!b.owns('amp-' + k)) b.radio('G2', amp);
      if (b.disabled(k)) continue;
      const feed = b.get(k)!;
      const organic = aliveBed(b, feed, 10);
      const siphon = b.units.find((u) => u.team === 0 && u.type === 'harvester' && u.hp > 0 && distance(u, feed) < 19);
      if (siphon && organic && b.every('mine:' + k, 2, 0)) {
        const spent = scorch(b, feed, 12);
        b.player.credits = Math.min(b.player.storageCap, b.player.credits + spent * 28);
        b.set('mined', true);
        b.say(c, 'Stripping the seam exposed the feeding sac.', 'water');
      }
      const dry = b.enemy(amp, 24).some((u) => armed(u) && !aliveBed(b, u, 4));
      if (!organic || dry) {
        if (b.once('open:' + k)) {
          feed.hp = Math.min(feed.hp, 610);
          b.say(c, 'Feed exposed.', 'breach');
        }
      }
      if (b.flag('once:open:' + k)) b.fx('warning', c, undefined, 11, 0.6);
      if (b.elapsed > 45 && b.every('push:' + k, 32, 8)) {
        const target = b.get('amp-' + k) ?? b.get('vault')!;
        const force = b.spawn(1, c, ['droid', 'droid', 'rocket']);
        b.send(
          force.map((u) => u.id),
          target,
          true
        );
      }
      if (b.elapsed > 58 && b.get('amp-' + k) && b.enemy(amp, 14).length >= 2 && b.every('roots:' + k, 5, 1)) {
        grow(b, amp, 6);
        b.strike('amp-' + k, 180);
      }
      if (!b.owns('amp-' + k)) erupt(b, 'vault-' + k, 1, amp, ['droid', 'droid', 'tank'], 'C3', 12);
      b.mark(k);
    }
    b.mark('vault');
    b.show(
      'Cut the two root feeds',
      down + '/2 cut · Vault ' + percent(b.get('vault')),
      'Loss of an amplifier opens a burrow.',
      'Strip the seams with Siphon-Barges or lure the pack onto dry steps to expose the feeders.'
    );
  },
};

const rackRoutes: Cell[][] = [
  ['C3', 'C1', 'E1'],
  ['C1', 'D1', 'E1'],
  ['D3', 'E3', 'E1'],
];

function ambushSpotted(b: Battle, cell: Cell): boolean {
  return b
    .troops(cell, 15)
    .some(
      (u) =>
        armed(u) &&
        !u.flying &&
        b.sim.teamFogs[1]?.isWorldVisible?.(u.x, u.z) &&
        !isEnemyUnitConcealedToViewer(u, b.sim, 1)
    );
}

const auction: OperationScript = {
  deploy(b) {
    for (const [i, lane] of rackRoutes.entries())
      b.pawn('lot' + i, lane[0], 'Voice rack ' + (i + 1), 1, 'logistics', 'prize');
    b.post('smelt', 'E1', 'Smelter', 1, 'extractor');
    b.post('lift', 'C1', 'Freight lift', 1, 'power', 'hazard');
  },
  step(b) {
    const price = 1350;
    // Opening reserves can pay for troops. The buyer wants fresh Vitrix
    // before the auction opens, so the first barge must reach a seam.
    const mined = b.sim.stats[0].harvested > 0;
    if (
      !b.flag('bought') &&
      b.unit('lot0') &&
      !b.flag('done0') &&
      b.action(
        'bid',
        'Buy rack · ' + price + ' Vitrix',
        'C3',
        mined && b.player.credits >= price,
        mined ? 'Bid short' : 'Harvest Vitrix to open the bidding'
      )
    ) {
      b.player.credits -= price;
      b.set('bought', true);
      b.set('done0', true);
      b.add('banked', 1);
      b.strike('lot0');
      b.spawn(1, 'C3', ['tank']);
      b.say('C3', 'The rack is ours, but the sale paid for their tank at C3.', 'tow');
      b.radio('G3', 'C3');
    }
    // The sale moves if the lift buyer goes silent. A successful raid at
    // C1 sends the lead driver around the east block, away from that ambush.
    if (
      b.unit('lot0') &&
      !b.flag('once:diversion') &&
      !b.disabled('lift') &&
      (!b.unit('lot1') || ambushSpotted(b, 'C1')) &&
      b.once('diversion')
    ) {
      b.set('route:lot0', 0);
      b.say('D3', 'Tows are diverting to D3.', 'tow');
    }
    for (const [i, lane] of rackRoutes.entries()) {
      if (b.flag('done' + i)) continue;
      const k = 'lot' + i,
        truck = b.unit(k);
      if (truck) {
        b.set('lotX' + i, truck.x);
        b.set('lotZ' + i, truck.z);
      }
      const p = truck ?? { x: b.n('lotX' + i, b.at(lane[0]).x), z: b.n('lotZ' + i, b.at(lane[0]).z) };
      const free = b.secure(p, 15);
      const secondsToBank = truck ? 5 : 9;
      const held = b.hold('heist' + i, free, secondsToBank, 0.65);
      if (held >= secondsToBank) {
        b.set('done' + i, true);
        b.add('banked', 1);
        if (truck) {
          b.strike(truck);
          b.spawn(0, b.cell(p), ['scout']);
        }
        b.say(b.cell(p), 'Voice rack secured.', 'static');
        continue;
      }
      if (held > 0) b.fx('load', p, undefined, 12, held / secondsToBank);
      const detour = i === 0 && b.flag('once:diversion');
      const split = b.disabled('lift') && i < 2 && !detour;
      // A sale draws the next driver into the tank's field of fire.
      // Destroying the lift also stops a truck already under way.
      const sold = b.flag('bought') && i === 1;
      const route: Cell[] = detour ? ['D3', 'E3', 'E1'] : sold ? ['C3', 'C1', 'E1'] : lane;
      const intercepted = sold && truck && b.near(k, 'C3', 8) && ambushSpotted(b, 'C3');
      const stopped = split || free || intercepted;
      if (truck && stopped && truck.moveGoal) b.sim.issueStop(truck.id);
      if (truck && !stopped && (sold || b.elapsed > 45 + i * 27) && b.travel(k, route, false, sold ? 8 : 13)) {
        const time = b.hold('fire' + i, !b.disabled('smelt'), 22);
        if (time >= 22) {
          b.set('done' + i, true);
          b.add('melted', 1);
          b.strike(truck);
          b.cue('burn');
          continue;
        }
      }
      if (truck) b.mark(k);
      else if (b.visible(p) || b.flag('found' + i)) {
        b.set('found' + i, true);
        b.pin(b.cell(p), 'Dropped rack', 'primary', false, p);
      } else b.pin(lane[0], 'Rack route');
    }
    if (b.n('melted') >= 2) return b.fail('Once they melted the second rack, we couldn’t reconstruct the recording.');
    if (b.n('banked') >= 2) return b.win(b.flag('bought') ? 'A' : 'B');
    if (b.n('banked')) b.save(1);
    if (b.flag('once:diversion') && !b.flag('done0')) b.pin('D3', 'Rack route', 'primary', true);
    if (b.flag('bought') && !b.flag('done1') && !b.disabled('lift')) b.pin('C3', 'Rack route', 'primary', true);
    b.targets('lift', 'smelt');
    b.show(
      'Recover two voice racks',
      b.n('banked') + '/2 banked · ' + b.n('melted') + ' burned',
      b.disabled('smelt') ? 'The racks survived the blast at the smelter.' : 'Rustborn is moving the auction north.',
      'Our crews unload a captured truck in 5s but need 9s to strip a wreck.'
    );
  },
};
export const collective: Record<string, OperationScript> = { G1: theVoice, G2: surgery, G3: auction, G4: lastTrain };
