import { armed, distanceToLine, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { belt, between, erupt, grow, scorch, titan } from './colony.js';

const belts = [
  { id: 'left', loader: 'B3', gun: 'C1', side: 'West' },
  { id: 'right', loader: 'D3', gun: 'D1', side: 'East' },
] as const;
type Belt = (typeof belts)[number];

function cannon(b: Battle, line: Belt): void {
  const key = 'gun-' + line.id;
  const gun = b.unit(key);
  const loader = b.building(line.id);
  if (!gun || gun.team !== 1 || !loader || loader.team !== 0) {
    b.set('ranged:' + key, false);
    return;
  }
  const locked = 'ranged:' + key;
  if (!b.flag(locked)) {
    // The survey mast can range a belt. With no mast a surviving ground
    // spotter has to walk into view. A shell is aimed at a fixed position.
    if (b.owns('mast', 1) && b.every('scope:' + key, 8, 0.2)) b.scan(line.loader, 3, 9, 1);
    const ready = b.deadline('reload:' + key, line.id === 'left' ? 1 : 10) <= 0;
    if (!ready || gun.empTimer > 0 || !b.sim.teamFogs[1]?.isWorldVisible?.(loader.x, loader.z)) return;
    b.set(locked, true);
    b.reset('shell:' + key, 4);
    b.say(loader, line.side + ' belt under the rail guns.', 'volley');
  }
  const flight = b.clock('shell:' + key, 4);
  b.fx('strike', loader, undefined, 10, 1 - flight / 4, flight <= 0);
  if (b.visible(gun)) b.fx('rail', gun, loader, 3, 1 - flight / 4);
  if (flight > 0) return;
  b.strike(loader, 690);
  for (const u of b.combatants(loader, 10)) b.strike(u, 280);
  scorch(b, loader, 8);
  b.set(locked, false);
  b.reset('reload:' + key, b.gentle ? 29 : b.hard ? 19 : 23);
  b.cue('hit');
}

function channel(b: Battle): void {
  const a = b.at('A4'),
    end = b.at('B3');
  const feed = belts.find((line) => b.owns(line.id));
  if (!b.flag('bridge') && feed) {
    // Start while the first Grazer is working. The rail guns can destroy
    // a loader before it gets home. A stale order cannot eat the other one.
    const west = feed.id === 'left';
    const mined = b.sim.stats[0].harvested > 0;
    if (
      b.action(
        west ? 'bridge' : 'bridge-east',
        west ? 'Sacrifice west loader · 30 VTX' : 'Sacrifice east loader · 30 VTX',
        'A4',
        mined && b.player.credits >= 30,
        mined ? 'The nest needs 30 VTX' : 'A Grazer must collect the first load'
      )
    ) {
      b.player.credits -= 30;
      b.strike(feed.id);
      b.set('bridge', true);
      b.set('bridge:feed', feed.id);
      b.say('A4', 'Bridge growing', 'burrow');
      b.radio('C6', 'A4');
      b.save(2);
    }
  }
  const spread = b.hold('spread', !!b.flag('bridge'), 9) / 9;
  const shore = between(a, end, spread);
  if (spread > 0 && spread < 1 && b.every('sprout', 0.4, 0)) grow(b, shore, 7);
  if (spread < 1) {
    b.fx('flood', shore, end, 9, 1 - spread, true);
    b.pin('A4', spread ? 'Bridge growing' : 'Flooded channel', 'secondary');
    if (b.every('undertow', 1)) {
      for (const u of b.units) {
        if (u.hp <= 0 || u.flying || u.canCrossWater || u.maglev || u.garrisonedIn) continue;
        if (distanceToLine(u, shore, end) < 7) b.strike(u, 42);
      }
    }
  } else {
    b.pin('A4', 'Living bridge', 'secondary');
    // The spent loader hatches one assault group on the far bank. An
    // older save with an already paid bridge never spends a loader again.
    if (b.flag('bridge:feed') && b.once('bridge:clutch')) {
      const force = b.spawn(0, 'B3', ['tank', 'tank', 'rocket', 'rocket']);
      b.say('B3', 'Clutch moving up.', 'burrow');
      b.send(
        force.map((u) => u.id),
        'C2',
        true
      );
    }
  }
}

function canal(b: Battle): void {
  // A scout can lead the clutch up the unguarded east bank. Its burrow
  // under the east howitzer is vulnerable until the hunters surface.
  if (!b.flag('mouth:canal') && !b.troops('E1', 16).some((u) => armed(u) && !u.flying)) {
    b.pin('E1', 'Dry canal', 'secondary');
    return;
  }
  const state = erupt(b, 'canal', 0, 'D1', ['tank', 'rocket', 'rocket', 'droid', 'droid'], 'C1', 2.5);
  if (state === 'emerged') b.save(1);
}

function flood(b: Battle, feeds: number): number {
  const step = b.hard ? 24 : b.gentle ? 39 : 31;
  if (!feeds && b.once('hightide')) {
    b.say('B5', 'North Scale is forcing water into the spill channel.', 'load');
  }
  if (b.disabled('sluice') && b.once('drain')) {
    b.set('tide', Math.max(0, b.n('tide') - step));
    b.say('C3', 'The water is receding through the open sluice.', 'breach');
    b.save(2);
  }
  const time = b.set('tide', Math.max(0, b.n('tide') + b.dt * (feeds ? -0.65 : 1)));
  const level = Math.min(4, Math.floor(time / step));
  const left = step * 4 - time;
  if (time > 0) {
    const reach = between(b.at('C2'), b.at('B5'), time / (step * 4));
    b.fx('flood', 'C2', reach, 7 + level * 2, time / (step * 4), true);
    if (level > 0 && b.every('washout', 3)) scorch(b, reach, 8 + level);
    if (level >= 3) b.pin('B5', 'Last nest', 'primary', true);
    if (left <= 0) b.strike('nest');
  }
  return left;
}

function install(b: Battle, line: Belt, slot: Cell): void {
  const loader = b.post(line.id, line.loader, line.side + ' loader', 0, 'power', 'protect');
  grow(b, loader, 12);
  b.pawn('gun-' + line.id, slot, line.side + ' Rail-Howitzer', 1, 'siege');
}

export const scale: OperationScript = {
  deploy(b) {
    b.post('nest', 'B5', 'Deep nest', 0, 'hive', 'protect');
    b.health(b.post('scale', 'C2', 'North Scale', 1, 'wallgate'), 4250);
    b.post('mast', 'C2', 'Survey mast', 1, 'radar', 'support');
    b.post('sluice', 'C3', 'Sluice housing', 1, 'silo', 'support');
    for (const line of belts) install(b, line, line.gun);
    b.pawn('titan', 'C4', 'Hive-Titan', 0, 'leviathan', 'support', false);
    grow(b, 'C4', 14);
    b.scan('C1', 7);
  },
  step(b) {
    channel(b);
    canal(b);
    let feeds = 0;
    for (const line of belts) {
      if (belt(b, line.id, 'C4', 0)) feeds++;
      cannon(b, line);
      if (!b.owns(line.id) || !b.unit('gun-' + line.id)) b.save(1);
    }
    titan(b, 'titan', feeds);
    const left = flood(b, feeds);
    if (!b.get('nest')) {
      b.fail('The flood reached our last deep nest before we could destroy North Scale.');
      return;
    }
    if (b.disabled('scale')) {
      b.result('titan', !!b.unit('titan'));
      b.win(b.flag('bridge') ? 'B' : 'A');
      return;
    }
    b.targets('scale', 'gun-left', 'gun-right');
    if (!feeds) b.mark('sluice', true);
    const reversed = belts.find((x) => b.owns(x.id, 1));
    b.show(
      'Destroy North Scale',
      feeds + '/2 feeds · Nest ' + percent(b.get('nest')),
      !feeds
        ? 'Flood reaches the nest in ' + seconds(left)
        : reversed
          ? reversed.side + ' belt running backward'
          : 'Rail guns ranging the loaders',
      !b.flag('mouth:canal')
        ? 'Send troops to E1 to ambush the rail guns'
        : b.unit('titan')
          ? 'The Titan hardens its escort on living ground'
          : 'The canal stays open without the Titan'
    );
  },
};
