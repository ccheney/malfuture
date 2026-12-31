import { distanceToLine, percent, seconds, type Battle, type Cell, type OperationScript } from '../battle.js';
import { belt, between, grow, scorch, titan } from './colony.js';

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
  if (!b.flag('bridge')) {
    // The brood has to have mined a load. Opening reserves alone cannot pay.
    const mined = b.sim.stats[0].harvested >= 30;
    if (
      b.action(
        'bridge',
        'Feed the bridge · 30 VTX',
        'A4',
        mined && b.player.credits >= 30,
        mined ? 'The nest needs 30 VTX' : 'A Grazer must collect the first load'
      )
    ) {
      b.player.credits -= 30;
      b.set('bridge', true);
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
  } else b.pin('A4', 'Living bridge', 'secondary');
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
    let feeds = 0;
    for (const line of belts) {
      if (belt(b, line.id, 'C4', 0)) feeds++;
      cannon(b, line);
      if (!b.owns(line.id) || !b.unit('gun-' + line.id)) b.save(1);
    }
    titan(b, 'titan', feeds);
    channel(b);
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
    else b.pin('E1', 'Dry canal', 'secondary');
    const reversed = belts.find((x) => b.owns(x.id, 1));
    b.show(
      'Destroy North Scale',
      feeds + '/2 feeds · Nest ' + percent(b.get('nest')),
      !feeds
        ? 'Flood reaches the nest in ' + seconds(left)
        : reversed
          ? reversed.side + ' belt running backward'
          : 'Rail guns ranging the loaders',
      b.unit('titan') ? 'The Titan hardens its escort on living ground' : 'The canal stays open without the Titan'
    );
  },
};
