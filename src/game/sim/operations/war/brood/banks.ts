import { armed, distanceToLine, live, seconds, type Battle, type OperationScript } from '../battle.js';
import { grow, scorch } from './colony.js';

const banks = [
  { home: 'A4', front: 'B2', pump: 'B1', key: 'west', name: 'West', owner: 1 },
  { home: 'E4', front: 'D2', pump: 'D1', key: 'east', name: 'East', owner: 2 },
] as const;
type Bank = (typeof banks)[number];

function nest(b: Battle, side: Bank) {
  return b.buildings.find((x) => x.team === 0 && x.hp > 0 && x.type === 'yard' && b.cell(x) === side.home);
}

function sprout(b: Battle, side: Bank, pipe: boolean): void {
  if (nest(b, side) || !pipe || b.flag('used:' + side.key)) return;
  const action = 'germinate:' + side.key;
  if (!b.flag(action)) {
    const available = b.player.alloy >= 150 && !b.enemy(side.home, 14).some(armed);
    if (
      !b.action(
        'restore-' + side.key,
        'Regrow ' + side.home + ' · 150 Alloy',
        side.home,
        available,
        'Clear the bank and reserve 150 Alloy'
      )
    )
      return;
    b.player.alloy -= 150;
    b.set(action, true);
  }
  const progress = b.hold(action, !b.enemy(side.home, 14).some(armed), 9, 1);
  b.fx('burrow', side.home, undefined, 12, progress / 9);
  if (progress >= 9) {
    b.set('used:' + side.key, true);
    b.post('restored:' + side.key, side.home, 'Regrown nexus', 0, 'yard', 'protect', 2);
    grow(b, side.home, 7);
    b.say(side.home, side.name + ' nest breathing again.', 'burrow');
  }
}

function breach(b: Battle, side: Bank): void {
  const done = 'breach:' + side.key;
  const pipe = b.disabled(side.key);
  if (pipe) b.set('halt:' + side.owner, true);
  if (!b.flag(done)) {
    // A frontal breach needs a pack. A flanking attack that already destroyed
    // the pump can instead grow a mouth in its exposed pipe with one survivor.
    const through = pipe && b.secure(side.pump, 19);
    const progress = b.hold(side.key, through || b.secure(side.front, 17, 2), 4, 1);
    const at = through ? side.pump : side.front;
    b.pin(at, side.name + ' breach', 'primary', progress > 0);
    if (progress > 0) b.fx('burrow', at, undefined, 11, progress / 4);
    if (progress >= 4) {
      grow(b, at, 11);
      b.set(done, true);
      b.say(at, side.name + ' mouth open.', 'burrow');
    }
  }
  if (pipe) {
    if (b.once('pipe:' + side.key)) {
      b.save(1);
      b.say(side.pump, 'The broken pipe reaches the opposite bank.', 'breach');
      b.radio('C7', side.pump);
      grow(b, side.pump, 10);
    }
  } else b.mark(side.key);
}

function frost(b: Battle): void {
  // A repeated freeze makes a fast crossing risky without stranding a force
  // forever. The flow of either broken pump keeps that crossing thawed.
  const phase = b.elapsed % 33;
  if (phase <= 16) return;
  b.fx('flood', 'C2', 'C5', 11, (phase - 16) / 17, phase >= 23);
  if (phase < 23) return;
  const a = b.at('C2'),
    d = b.at('C5');
  if (b.every('ice', 2.4, 0)) {
    for (const u of b.units) {
      if (live(u) && u.team !== 1 && !u.flying && !u.garrisonedIn && distanceToLine(u, a, d) < 11) {
        u.empTimer = Math.max(u.empTimer, 1.5);
      }
    }
  }
}

function sterilize(b: Battle): void {
  if (b.disabled('east')) return;
  const left = b.clock('fire', 28);
  const at = 'D2';
  if (left <= 6 && b.visible(b.at(at))) {
    b.fx('strike', at, undefined, 14, 1 - left / 6);
    if (!b.flag('burn')) {
      b.say(at, 'The east pump is venting fire.', 'load');
      b.set('burn', true);
    }
  }
  if (left > 0) return;
  b.reset('fire', 30);
  b.set('burn', false);
  scorch(b, at, 14);
  b.blast(at, 14, 320, 2);
}

function district(b: Battle): void {
  const hero = b.sim.legends.get(0);
  if (!hero) return;
  const guest = b.sim.legends.unit(hero.id);
  if (!guest || guest.hp <= 0) return;
  const order = { action: 2 };
  if (b.action('district', 'Living District', b.cell(guest), b.sim.legends.canAct(0, order), 'Tik is still recovering'))
    b.sim.legends.act(0, order);
}

export const stomachs: OperationScript = {
  deploy(b) {
    b.post('second', 'E4', 'East nest', 0, 'yard', 'protect', 2);
    b.post('eastBay', 'E4', 'East nursery', 0, 'droidbay', 'support');
    b.spawn(0, 'E4', ['tank', 'droid', 'droid', 'droid', 'rocket', 'rocket']);
    for (const side of banks) {
      b.post(side.key, side.pump, side.name + ' pump', side.owner, 'factory');
      grow(b, side.home, 10);
    }
  },
  step(b) {
    const remaining =
      b.buildings.some((x) => x.team === 0 && x.type === 'yard' && x.hp > 0) ||
      b.units.some((u) => u.team === 0 && u.type === 'mcv' && live(u));
    if (!remaining) {
      b.fail('Both nests fell and no Matriarch survived to regrow them.');
      return;
    }
    district(b);
    sterilize(b);
    for (const side of banks) breach(b, side);
    const down = b.count(['west', 'east']);
    if (!down) frost(b);
    const mouths = banks.filter((side) => b.flag('breach:' + side.key)).length;
    if (down === 2 && mouths === 2) {
      b.win(b.flag('bypass') ? 'B' : 'A');
      return;
    }
    if (down === 1) {
      const opened = b.disabled('west') ? banks[0] : banks[1];
      const next = opened === banks[0] ? banks[1] : banks[0];
      if (
        !b.flag('bypass') &&
        b.action('pipe', 'Open the flooded pipe', opened.pump, b.player.alloy >= 85, 'The clutch needs 85 Alloy')
      ) {
        b.set('bypass', true);
        b.player.alloy -= 85;
        b.save(2);
        b.spawn(0, next.front, ['tank', 'droid', 'droid', 'droid', 'rocket']);
        grow(b, next.front, 9);
        b.say(next.front, 'Fresh jaws in the flooded pipe.', 'burrow');
      }
    }
    for (const side of banks) sprout(b, side, down > 0);
    const warning = down
      ? 'Water from the pipe keeps the channel open.'
      : b.elapsed % 33 > 23
        ? 'Mid-channel frozen'
        : 'Channel freezes in ' + seconds(23 - (b.elapsed % 33));
    b.show(
      'Grow both breaches and destroy the pumps',
      mouths + '/2 mouths · ' + down + '/2 pumps down',
      warning,
      'A Matriarch can regrow a dead nest'
    );
  },
};
