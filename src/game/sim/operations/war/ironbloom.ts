import { inFlight, launch, shootSite } from './ordnance.js';
import { armed, live, percent, seconds, type Battle, type Cell, type OperationScript } from './battle.js';
import { belt, erupt, grow, scorch, titan } from './brood/colony.js';
import { orderWarGroup } from '../warEnemy/index.js';
import { punchIn, hotMetal } from './foundry.js';
import { blackCar } from './rail.js';

const paidInFull: OperationScript = {
  deploy(b) {
    b.post('span', 'B3', 'Cart bridge', 1, 'wallgate', 'hazard');
    b.post('magnet', 'C3', 'Scrap magnet', 1, 'emptower');
    b.post('shears', 'B5', 'Shears', 1, 'factory');
    for (const [i, c] of (['B3', 'C3', 'D3'] as const).entries())
      b.pawn('hook' + i, c, 'Die tow ' + (i + 1), 1, 'towrig');
  },
  step(b) {
    const cut = b.disabled('span'),
      magnet = b.get('magnet');
    if (b.n('melted') >= 3) return b.fail('The third die went through the shears.');
    if (b.disabled('shears')) return b.win(cut ? 'A' : 'B');
    if (!cut) shootSite(b, 'cart', 'Blow the cart bridge', 'B3', 'span', 22, 'No gun on the span');
    if (cut && b.once('cut')) {
      b.strike('hook0');
      b.say('B3', 'The rigs are heading east now that the cart road is cut.', 'breach');
      for (let i = 0; i < 4; i++) b.post('debris' + i, 'B3', 'Wreckage', 0, 'wall', 'hazard');
      b.save(1);
    }
    if (!b.disabled('magnet') && magnet && b.every('pull', 8, 3)) {
      const heavy = b.troops(magnet, 28).filter((u) => !u.flying && ['tank', 'siege', 'flamer'].includes(u.type));
      if (heavy.length) {
        b.send(
          heavy.map((u) => u.id),
          magnet
        );
        b.say('C3', 'Magnet dragging the armor.', 'tow');
        b.radio('I3', 'C3');
      }
    }
    if (magnet && magnet.team !== 0) b.fx('tow', 'C3', undefined, 28, 1 - b.n('clock:period:pull') / 8);
    let hooked = 0;
    for (let i = 0; i < 3; i++) {
      const k = 'hook' + i,
        u = b.unit(k);
      if (!u || b.flag('melt:' + k)) continue;
      if (b.elapsed < (i + 1) * 23) continue;
      hooked++;
      if (b.once('pull:' + k)) {
        b.say(b.cell(u), 'They’ve hooked a die and sent a Technical around our flank.', 'tow');
        const scout = b.spawn(1, 'C5', ['scout'])[0];
        if (scout) b.send(scout.id, 'B1', true);
      }
      const route: Cell[] = cut ? ['D4', 'C5', 'B5'] : ['B3', 'B4', 'B5'];
      if (b.travel(k, route, false, 14)) {
        const time = b.hold('cut:' + k, true, 9);
        b.fx('heat', u, undefined, 6, time / 9);
        if (time >= 9) {
          b.set('melt:' + k, true);
          b.add('melted', 1);
          b.strike(u);
          b.cue('forge');
          if (b.n('melted') >= 3) return b.fail('The third die went through the shears.');
        }
      } else if (b.visible(u)) b.mark(k, true);
    }
    if (b.disabled('magnet')) b.save(1);
    b.targets('shears', 'magnet', 'span');
    b.show(
      'Capture or destroy the shears at B5',
      b.n('melted') + '/3 dies melted · ' + hooked + ' on tow',
      b.disabled('magnet')
        ? 'Heavy armor can use the road now that the magnet is off.'
        : 'The magnet drags armor off course every eight seconds.',
      cut ? 'Tows are diverting to D4.' : 'Cut the bridge or send scouts to C3.'
    );
  },
};

function shotAt(b: Battle, key: string, from: Cell, to: Cell, duration: number, amount: number) {
  const left = b.clock(key, duration);
  if (left <= 8) b.fx('strike', from, to, 18, 1 - left / 8);
  if (left <= 0) {
    b.blast(to, 18, amount);
    b.cue('volley');
    b.reset(key, duration);
  }
  return left;
}

const fourBridges: OperationScript = {
  deploy(b) {
    b.post('station', 'D1', 'Powerhouse', 1, 'power', 'prize');
    b.post('mill', 'D3', 'Rolling mill', 1, 'artillery', 'prize');
    b.post('roof', 'C3', 'Roof foundation', 0, 'wallgate', 'protect');
    b.post('shelter', 'C4', 'Shift shelter', 0, 'wallgate', 'protect');
    b.post('weight', 'B4', 'Counterweight', 1, 'wallgate', 'hazard');
    b.post('landing', 'E5', 'Beachhead', 1, 'factory');
    b.post('screen', 'C3', 'Lift bridge', 1, 'wallgate', 'hazard');
  },
  step(b) {
    if (inFlight(b, 'bombard')) {
      b.mark('landing', true);
      return b.show('Shell the beachhead', 'E5 · Salvo');
    }
    if (!b.get('mill') && !b.owns('roof'))
      return b.fail('Without the mill or the last foundation, we couldn’t rebuild the battery.');
    shootSite(b, 'drop-deck', 'Drop deck · crush shelter', 'B4', 'weight', 24, 'No shot on the counterweight');
    if (!b.get('weight') && b.once('deck')) {
      b.strike('shelter');
      b.strike('screen');
      b.blast('D3', 18, 470, 0);
      b.say('C4', 'The bridge crushed the shelter, clearing a path for our tanks.', 'hit');
      b.spawn(0, 'C4', ['tank', 'tank']);
    }
    if (
      !b.disabled('station') &&
      b.get('weight') &&
      b.troops('C3', 26).some((u) => u.type === 'tank') &&
      b.once('bridge')
    ) {
      for (let i = 0; i < 6; i++) b.post('bar' + i, 'C3', 'Raised deck', 1, 'wall');
      b.spawn(1, 'C4', ['skimmer', 'skimmer']).forEach((u) => b.send(u.id, 'A3', true));
      b.say('C3', 'The bridge is up, but their skimmers are crossing the pool.', 'water');
    }
    if (b.disabled('station') || !b.get('weight')) {
      if (b.once('restored')) {
        for (let i = 0; i < 6; i++) b.strike('bar' + i);
        b.strike('screen');
        b.save(1);
      }
      if (!b.disabled('mill') && b.ready('mill', 18)) b.seize('mill');
    }
    if (!b.get('mill') && b.get('roof')) {
      if (
        b.action('rebuild', 'Rebuild roof battery', 'C3', b.ready('roof', 19), 'Ground crew and clear roof required')
      ) {
        b.post('mill', 'C3', 'Roof battery', 0, 'artillery', 'support');
        b.cue('forge');
      }
    }
    if (b.owns('mill')) {
      b.save(2);
      b.mark('landing', true);
      const target = b.get('landing'),
        gun = b.get('mill')!;
      if (
        target &&
        target.team !== 0 &&
        b.action(
          'bombard',
          'Shell the beachhead',
          b.cell(gun),
          !b.enemy(gun, 14).some(armed),
          'Battery under assault',
          'E5'
        )
      ) {
        launch(b, 'bombard', gun, target, 3, { site: 'landing' });
        return b.show('Shell the beachhead', 'E5 · Salvo');
      }
      if (b.disabled('landing')) {
        const saved = b.owns('shelter');
        b.result('shelter', saved);
        return b.win(saved ? 'A' : 'B');
      }
    }
    if (!b.owns('mill')) b.targets('station', 'landing');
    b.mark('mill');
    if (!b.get('mill')) b.mark('roof');
    b.show(
      b.owns('mill') ? 'Shell the beachhead · E5' : 'Take the mill or refit the roof',
      b.owns('shelter') ? 'Shift shelter intact' : 'Shelter crushed',
      b.owns('mill') ? 'Mill crews can range E5.' : 'Aurelia controls the rolling mill.',
      b.owns('mill') ? '' : 'Take the powerhouse to stop the motors or shoot the counterweight to drop the bridge.'
    );
  },
};

const weightOfAShip: OperationScript = {
  deploy(b) {
    b.health(b.post('scale', 'C2', 'North Scale', 0, 'wallgate', 'protect'), 4500);
    for (const [key, name, cell, stand] of [
      ['left', 'West', 'B3', 'B2'],
      ['right', 'East', 'D3', 'D2'],
    ] as const) {
      const loader = b.post(key, cell, name + ' loader', 1, 'power');
      grow(b, loader, 12);
      b.pawn('gun-' + key, stand, name + ' Rail-Howitzer', 0, 'siege', 'support');
    }
    b.pawn('titan', 'C4', 'Hive-Titan', 1, 'leviathan');
    grow(b, 'C4', 13);
  },
  step(b) {
    if (!b.owns('scale')) return b.fail('North Scale fell to the brood.');
    const beast = b.unit('titan');
    const cuts = b.count(['left', 'right']);
    const reversed = b.owns('left') || b.owns('right');
    if (!beast && cuts === 2) {
      b.result('dry', reversed);
      return b.win(reversed ? 'B' : 'A');
    }
    let feeds = 0;
    for (const [key, cell, stand] of [
      ['left', 'B3', 'B2'],
      ['right', 'D3', 'D2'],
    ] as const) {
      if (belt(b, key, 'C4', 1)) feeds++;
      if (b.disabled(key)) continue;
      const piece = b.troops(stand, 20).find((u) => !u.flying && ['siege', 'railgun'].includes(u.type));
      const staffed = !!piece;
      if (staffed && b.every('survey:' + key, 2, 0)) b.scan(cell, 2.25, 8);
      const reload = b.clock('shell:' + key, 0);
      if (
        b.action(
          'shell-' + key,
          'Fire ' + (key === 'left' ? 'west' : 'east') + ' terrace',
          stand,
          staffed && reload <= 0,
          staffed ? 'Reload ' + seconds(reload) : 'Rail-Howitzer off terrace',
          cell
        )
      ) {
        b.reset('shell:' + key, 13);
        b.reset('flight:' + key, 2.5);
        b.set('firing:' + key, true);
        launch(b, 'shell-' + key, piece!, b.get(key) ?? cell, 2.5);
      }
      if (b.flag('firing:' + key)) {
        const left = b.clock('flight:' + key, 2.5);

        if (left <= 0) {
          b.set('firing:' + key, false);
          b.set('fired:' + key, true);
          b.strike(key, 1150);
          for (const u of b.enemy(cell, 14)) b.strike(u, 340);
          b.cue('hit');
        }
      }
      b.pin(stand, staffed ? 'Guns on line' : 'Terrace', 'secondary');
    }
    titan(b, 'titan', feeds);
    if (cuts > 0) {
      b.save(1);
      if (cuts === 1 && b.once('retreat')) {
        const west = b.disabled('left');
        if (beast) b.send(beast.id, west ? 'D3' : 'B3');
        if (reversed) orderWarGroup(b.sim, 1, west ? 'B3' : 'D3', 'attack');
        else b.set('flank', west ? 'B2' : 'D2');
        b.say(
          'C2',
          reversed
            ? 'A patrol is following the belt back to its source.'
            : 'They broke through behind the terrace when the belt snapped.',
          'breach'
        );
      }
    }
    const flank = b.flag('flank');
    if (flank === 'B2' || flank === 'D2') erupt(b, 'quarry', 1, flank, ['droid', 'droid', 'droid', 'tank'], 'C2', 15);
    if (cuts === 2 && beast && b.once('charge')) {
      b.send(beast.id, 'C2');
      b.scan('C4', 12);
    }
    b.targets('left', 'right', 'titan');
    b.mark('scale');
    b.show(
      'Disable both loaders and kill the Hive-Titan',
      cuts + '/2 feeds cut · Scale ' + percent(b.get('scale')),
      beast && b.visible(beast)
        ? 'Hive-Titan ' + percent(beast) + ' · escort aura active'
        : beast
          ? 'We’ve lost sight of the Titan, but the crystal still heals the pack.'
          : 'Titan dead.',
      reversed ? 'Keep the loader running in reverse until the battle ends.' : 'A Spider can reverse an intact loader.'
    );
  },
};

const secondShift: OperationScript = {
  deploy(b) {
    b.post('kiln1', 'D4', 'East kiln', 0, 'silo', 'protect');
    b.post('kiln2', 'B4', 'West kiln', 0, 'silo', 'protect');
    for (const c of ['D4', 'B4'] as const) b.spawn(0, c, ['rocket', 'rocket', 'droid', 'droid'], true);
    b.post('port', 'E3', 'Heliport', 1, 'helipad', 'prize');
    b.health(b.pawn('barge', 'E1', 'Command barge', 1, 'dropship'), 4800);
    if (b.past('I6', 'dry')) {
      scorch(b, 'D4', 34);
      b.spawn(0, 'D4', ['rocket', 'rocket', 'rocket']);
    }
  },
  step(b) {
    const air = b.unit('barge'),
      port = b.owns('port');
    if (!b.owns('kiln1') && !b.owns('kiln2')) return b.fail('The brood overran the foundry when both kilns fell.');
    if (!air) return b.win(b.flag('flanked') ? 'B' : 'A');
    if (port && b.once('port')) {
      b.set('flanked', true);
      b.spawn(0, 'E3', ['interceptor', 'interceptor', 'interceptor']);
      b.say('E3', 'Interceptors airborne behind the barge.', 'flight');
      b.save(2);
    }
    // The sortie has one crew per kiln. Once both are away the barge
    // directs the battle from the north, clear of its own launch complex.
    // Report the intercepted route, never an unseen aircraft's position.
    const atRally = b.travel('barge', ['E3', 'D4', 'B4', 'A1', 'D1']);
    const withdrawing = b.n('route:barge') >= 3;
    const intercept = 'Barge withdrawing through Gate 47 to D1.';
    if (withdrawing && b.once('withdraw')) b.say('D1', intercept, 'flight');
    if (atRally && b.once('sweep')) b.scan('D1', 10);
    for (const [cell, key] of [
      ['D4', 'kiln1'],
      ['B4', 'kiln2'],
    ] as const) {
      if (b.near('barge', cell, 20) && b.once('drop:' + cell)) {
        const team = b.spawn(1, cell, ['droid', 'droid', 'rocket', 'rocket']);
        if (b.get(key))
          b.sim.issueAttack(
            team.map((u) => u.id),
            b.get(key)!.id
          );
        b.say(cell, 'Strike crew on the kiln.', 'flight');
        b.save(1);
      }
      if (b.elapsed > (cell === 'D4' ? 57 : 93) && !(cell === 'D4' && b.past('I6', 'dry')))
        erupt(b, 'kiln:' + cell, 2, cell, ['tank', 'droid', 'droid', 'droid'], 'C5');
    }
    if (!b.radioSent('I7') && b.visible(air)) {
      for (const attacker of b.units) {
        if (
          attacker.team !== 2 ||
          !live(attacker) ||
          typeof attacker.attackTargetId !== 'number' ||
          !b.visible(attacker)
        )
          continue;
        const target = b.sim.unitById.get(attacker.attackTargetId);
        if (target?.team === 1 && ['droid', 'rocket'].includes(target.type) && live(target) && b.visible(target)) {
          b.radio('I7');
          break;
        }
      }
    }
    if (withdrawing && !b.visible(air)) b.pin('D1', 'Return line', 'primary', true);
    else b.mark('barge', true);
    b.mark('port');
    b.mark('kiln1');
    b.mark('kiln2');
    b.show(
      'Destroy the command barge',
      Number(b.owns('kiln1')) + Number(b.owns('kiln2')) + ' kilns held',
      b.visible(air) ? 'Barge ' + percent(air) : withdrawing ? intercept : 'Aurelia is circling the kilns.',
      port ? 'Heliport seized.' : 'The heliport can launch an interception.'
    );
  },
};

const capturedGuns: OperationScript = {
  deploy(b) {
    for (const [i, cell] of (['B3', 'C3', 'E3'] as const).entries()) {
      b.post('gun' + i, cell, 'False battery ' + (i + 1), 1, 'artillery');
      b.pawn('eye' + i, cell, 'Ranging truck', 1, 'logistics');
    }
    // An attack move through the battery must not decide Venn's fate.
    const cab = b.post('cab', 'C2', 'Venn’s cab', 1, 'silo', 'prize');
    b.set('manual:' + cab.id, true);
    b.post('wall', 'D3', 'West wall', 1, 'wallgate');
    b.post('shop', 'A3', 'Repair yard', 0, 'repairbay', 'protect');
    b.pawn('breach', 'A3', 'Breach engine', 0, 'tank', 'support', false);
    if (b.past('I5', 'shelter')) b.set('rescuedCrew', true);
  },
  step(b) {
    const guns = ['gun0', 'gun1', 'gun2'],
      n = b.count(guns);
    if (
      !b.get('breach') &&
      !b.owns('shop') &&
      !b.units.some((u) => u.team === 0 && u.hp > 0 && ['railgun', 'siege', 'tank'].includes(u.type))
    )
      return b.fail('We lost the last vehicle that could breach the wall and the yard that could replace it.');
    if (b.flag('rescuedCrew') && b.once('crew')) {
      const west = b.get('eye0');
      b.strike('eye0');
      if (west && !b.get('eye0') && !b.flag('resolution')) {
        b.say('B3', 'Shelter crew cut the west spotter.', 'static');
        b.radio('I8West', 'B3');
      }
    }
    const eyes = ['eye0', 'eye1', 'eye2'];
    for (const [i, c] of (['B3', 'C3', 'E3'] as const).entries()) {
      if (!b.disabled(guns[i]) && b.get(eyes[i])) shotAt(b, 'gun:' + i, c, 'A3', 75 + i * 17, 490);
    }
    const cab = b.building('cab');
    if (!b.flag('resolution') && !inFlight(b, 'magazine')) {
      if (
        !cab ||
        b.action(
          'magazine',
          'Hit magazine · lose Venn',
          'C2',
          b.troops('C2', 30).some(armed) || n >= 2,
          'No ranging solution',
          'C2'
        )
      ) {
        if (cab) {
          const gun = b.troops(cab, 30).find(armed) ?? b.get('breach') ?? b.get('shop') ?? 'A3';
          launch(b, 'magazine', gun, cab, 2.1, { site: 'cab' });
        } else {
          b.set('resolution', 'dead');
          b.strike('gun1');
          b.strike('wall');
          b.cue('breach');
        }
      } else if (
        b.owns('cab') ||
        b.action(
          'free-venn',
          'Pry open the cab',
          'C2',
          b.count(eyes) >= 2 && b.ready('cab', 17),
          b.count(eyes) < 2 ? 'Disable two spotters' : 'Secure the cab'
        )
      ) {
        b.set('resolution', 'saved');
        b.seize('cab');
        b.spawn(0, 'C2', ['siege']);
        b.say('C2', 'Venn got out and his reserve battery is on the line.', 'rail');
      }
    }
    if (n >= 1) b.save(1);
    if (n === 3 && b.disabled('wall') && b.flag('resolution')) {
      const saved = b.flag('resolution') === 'saved';
      b.result('venn', saved);
      return b.win(saved ? 'A' : 'B');
    }
    b.targets(...guns, 'wall');
    if (!b.flag('resolution')) {
      b.mark('cab');
      b.targets(...eyes);
    }
    b.show(
      n === 3 && b.disabled('wall')
        ? 'Decide Venn’s fate at C2'
        : 'Capture or destroy all three guns and breach the wall',
      n + '/3 guns · ' + (b.disabled('wall') ? 'West wall open' : 'West wall held'),
      b.flag('resolution') === 'saved'
        ? 'Venn recovered.'
        : b.flag('resolution')
          ? 'Cab destroyed.'
          : 'Venn is in the ranging cab.',
      'Each spotter you take out stops its gun from shelling the yard.'
    );
  },
};

export const foundry: Record<string, OperationScript> = {
  I1: punchIn,
  I2: hotMetal,
  I3: paidInFull,
  I4: blackCar,
  I5: fourBridges,
  I6: weightOfAShip,
  I7: secondShift,
  I8: capturedGuns,
};
