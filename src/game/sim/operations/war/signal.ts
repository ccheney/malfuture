import { launch } from './ordnance.js';
import { armed, combatant, distance, percent, seconds, type OperationScript } from './battle.js';
import { erupt, scorch } from './brood/colony.js';
import { orderWarGroup } from '../warEnemy/index.js';

const wrongVoice: OperationScript = {
  deploy(b) {
    b.post('works', 'E2', 'Duplication works', 1, 'factory');
    b.post('repeater', 'B2', 'Occupied repeater', 1, 'radar', 'prize');
    b.pawn('erase', 'E1', 'Cleanup crew', 1, 'engineer');
    b.pawn('erase2', 'D1', 'Cleanup team', 1, 'engineer');
    b.post('dispatch', 'C3', 'Dispatch', 0, 'radar', 'support');
    b.post('pits', 'D4', 'Dye-pit shield', 1, 'emptower');
  },
  step(b) {
    const works = b.get('works'),
      relay = b.owns('repeater');
    if (!b.flag('alarm')) {
      if (b.action('alarm', 'Sound a false alarm', 'B2', relay, 'Repeater under Directorate control')) {
        b.set('alarm', true);
        orderWarGroup(b.sim, 1, 'B2', 'attack');
        const tower = b.building('pits');
        if (tower) tower.poweredOff = true;
        b.say('B2', 'Rerouting the power left the dye pits exposed.', 'static');
      }
      if (
        !b.flag('bait') &&
        b.action('sing', 'Broadcast from Dispatch', 'C3', b.owns('dispatch'), 'Dispatch destroyed')
      ) {
        b.set('bait', true);
        orderWarGroup(b.sim, 1, 'C3', 'attack');
        b.say('C3', 'Their garrison took the bait.', 'static');
      }
    }
    if (
      b.past('G4', 'gun') &&
      !b.flag('lastShot') &&
      b.action('platform', 'Fire captured rail gun', 'C3', true, undefined, 'D4')
    ) {
      b.set('lastShot', true);
      launch(b, 'platform', b.get('dispatch') ?? 'C3', b.get('pits') ?? 'D4', 2, {
        site: 'pits',
        splash: 1800,
        radius: 19,
      });
    }
    const clear = b.secure(works ?? 'E2', 19);
    const master = b.owns('works') || b.hold('master', clear, 6, 0.5) >= 6;
    if (master && !b.flag('master')) {
      b.set('master', true);
      b.save(2);
      b.say('E2', 'Master reel secured.', 'static');
    }
    if (b.disabled('works')) {
      b.set('halt:1', true);
      if (b.flag('master')) return b.win(b.flag('alarm') ? 'B' : 'A');
      const crews = ['erase', 'erase2'].filter((k) => b.unit(k));
      if (b.once('fire')) {
        if (crews.length) {
          b.say('E2', 'Their cleanup crew is closing on the master reel in the wreckage.', 'burn');
          b.radio('G5', 'E2');
        } else b.say('E2', 'The wreck is still readable.');
        b.save(1);
      }
      for (const key of crews) b.travel(key, ['E2'], false, 10);
      const fire = b.hold('erase', crews.some((k) => b.near(k, 'E2', 15)) && !b.troops('E2', 19).some(armed), 42, 1);
      if (fire >= 42) return b.fail('The cleanup team burned the last copy of the original recording.');
      b.fx('heat', 'E2', undefined, 15, fire / 42);
      b.pin('E2', 'Master reel', 'primary', fire > 0);
      b.show(
        'Recover the master reel',
        seconds(b.n('hold:master')) + ' / 6s · ' + crews.length + ' cleaners',
        fire > 0 ? 'Reel burns in ' + seconds(42 - fire) : 'The wreck is still readable.'
      );
      return;
    }
    b.targets('works', 'pits');
    b.mark('repeater');
    b.show(
      'Take the master reel and destroy the works',
      b.flag('master') ? 'Master secured' : relay ? 'Repeater ours' : 'Grid live',
      b.flag('alarm') ? 'The pit defenses are dark.' : 'Aurelia tracks the loudest relay.',
      'A prism crossfire can catch the response at Dispatch.'
    );
  },
};

const underWater: OperationScript = {
  deploy(b) {
    b.health(b.post('foundation', 'A5', 'Hospital foundations', 0, 'wallgate', 'protect'), 5400);
    b.post('west', 'B2', 'West sonar', 2, 'radar');
    b.post('east', 'D2', 'East sonar', 2, 'radar');
    b.post('pier', 'E3', 'Aurelia pier', 2, 'helipad');
    b.spawn(0, 'A5', ['skimmer', 'skimmer', 'gunship', 'gunship']);
  },
  step(b) {
    if (!b.owns('foundation')) return b.fail('The hospital collapsed when the flood undermined its foundations.');
    const down = b.count(['west', 'east']);
    if (down === 2) return b.win(b.flag('diverted') ? 'B' : 'A');
    const tide = Math.floor(b.elapsed / 38) % 2;
    const live = b.disabled('east') ? 'B2' : 'D2';
    const pier = b.get('pier'),
      pack = b.units.filter((u) => u.team === 1 && armed(u) && !u.flying);
    if (!b.flag('decoy') && pier && b.action('divert', 'Echo sonar at the pier', 'E3')) {
      b.set('decoy', true);
      orderWarGroup(b.sim, 1, 'E3', 'attack');
      b.say('E3', 'Their own sonar is calling the pack to the pier.', 'water');
    }
    const among = !!pier && pack.some((u) => distance(u, pier) < 32 && b.visible(u));
    if (b.flag('decoy') && pier && pack.some((u) => distance(u, pier) < 32) && b.once('pier')) {
      b.set('diverted', true);
    }
    if (b.flag('diverted') && among && b.once('pier-visible')) {
      b.say('E3', 'The pack reached the pier.', 'water');
      b.radio('G6', 'E3');
    }
    if (down > 0) b.save(1);
    if (down > 0 && b.once('freed')) {
      const key = b.disabled('east') ? 'east' : 'west';
      b.say(key === 'east' ? 'D2' : 'B2', 'Without the sonar, the pack is tracking heat.', 'breach');
      const targets = b.buildings.filter(
        (x) =>
          x.team !== 1 &&
          x.hp > 0 &&
          ['factory', 'helipad', 'yard', 'radar'].includes(x.type) &&
          b.sim.teamFogs[1]?.isWorldVisible?.(x.x, x.z)
      );
      for (const u of pack) {
        const target = targets.sort((a, c) => distance(u, a) - distance(u, c))[0];
        if (target) b.send(u.id, target, true);
      }
      b.set('first', key);
    }
    if (b.elapsed > 54)
      erupt(b, 'sound', 1, live, ['tank', 'droid', 'droid', 'rocket'], b.flag('decoy') ? 'E3' : 'A5', 14);
    const lane = tide ? 'C3' : 'D4';
    b.fx('flood', lane, undefined, 31, (b.elapsed % 38) / 38);
    if (b.every('tide', 3, 3)) {
      for (const u of b.units)
        if (combatant(u) && !u.flying && u.type !== 'skimmer' && distance(u, b.at(lane)) <= 31) b.strike(u, 64);
    }
    b.mark('foundation');
    b.targets('west', 'east');
    b.pin(lane, 'High tide', 'secondary', true);
    b.show(
      'Sink both sonar platforms',
      down + '/2 sunk · Hospital ' + percent(b.get('foundation')),
      'Flood at ' + lane + ' · turns in ' + seconds(38 - (b.elapsed % 38)),
      b.flag('diverted') && among
        ? 'Chitin has reached the machines on Aurelia’s pier.'
        : 'Skimmers and aircraft clear the flood.'
    );
  },
};

const openChannel: OperationScript = {
  deploy(b) {
    b.post('mast', 'A1', 'Rail transmitter', 2, 'radar', 'prize');
    b.post('turn', 'C3', 'Turntable', 0, 'wallgate', 'protect');
    b.post('original', 'B2', 'Original amplifier', 2, 'power');
    b.post('copy', 'C2', 'Master amplifier', 2, 'power');
    b.pawn('rig1', 'E5', 'Copper rig', 1, 'towrig');
    b.pawn('rig2', 'D5', 'Splice rig', 1, 'towrig');
  },
  step(b) {
    const mast = b.get('mast'),
      table = b.get('turn');
    if (!mast && !table) return b.fail('Coil stripped both sites, leaving us nowhere to rebuild the transmitter.');
    for (const [key, target] of [
      ['rig1', 'turn'],
      ['rig2', 'mast'],
    ] as const) {
      const rig = b.unit(key),
        post = b.get(target);
      if (!rig || !post) continue;
      if (b.elapsed > (target === 'mast' ? 46 : 22) && b.travel(key, [post], false, 11)) {
        const t = b.hold('strip:' + key, !b.troops(post, 16).some(armed), 29, 0.6);
        b.fx('tow', rig, post, 7, t / 29);
        if (t >= 29) {
          b.strike(target);
          b.cue('tow');
        }
      }
    }
    if (!mast && table) {
      if (b.flag('channel')) {
        b.set('channel', '');
        b.set('hold:send', 0);
      }
      if (b.action('rebuild', 'Refit turntable', 'C3', b.secure(table, 18), 'Turntable contested')) {
        b.post('mast', 'C3', 'Emergency mast', 0, 'radar', 'support');
        b.cue('forge');
        b.save(1);
      }
    } else if (mast && mast.team !== 0 && b.hold('take', b.secure(mast, 18), 7, 0.8) >= 7) b.seize('mast');
    const rigs = b.count(['rig1', 'rig2']),
      amps = b.count(['original', 'copy']);
    const online = b.owns('mast') && !!mast && !b.building('mast')?.poweredOff && !b.player.lowPower;
    if (online || rigs === 2 || amps === 2) b.save(1);
    if (mast) {
      const at = b.cell(mast);
      if (!b.flag('channel')) {
        if (
          b.action(
            'uncut',
            'Send original',
            at,
            online && rigs === 2,
            rigs === 2 ? 'Powered transmitter required' : 'Copper rigs still active'
          )
        )
          b.set('channel', 'A');
        if (
          b.action(
            'forgery',
            'Transmit forgery',
            at,
            online && amps === 2,
            amps === 2 ? 'Powered transmitter required' : 'Amplifiers live'
          )
        )
          b.set('channel', 'B');
      }
      const file = b.flag('channel');
      if (file === 'A' || file === 'B') {
        if (b.action('abort', 'Break transmission', at)) {
          b.set('channel', '');
          b.set('hold:send', 0);
        } else {
          const t = b.hold('send', online && !b.enemy(mast, 14).some(armed), 14, 0.8);
          if (t === b.dt) b.radio('G7', at);
          b.fx('load', mast, undefined, 14, t / 14);
          if (t >= 14) return b.win(file);
          b.mark('mast', true);
          b.show(
            'Defend the transmitter',
            seconds(t) + ' / 14s · ' + (file === 'A' ? 'Original' : 'Forgery'),
            !online ? 'The transmitter needs power.' : 'Enemy guns interrupt the signal.'
          );
          return;
        }
      }
    }
    b.mark('mast');
    b.mark('turn');
    b.targets('rig1', 'rig2', 'original', 'copy');
    b.show(
      'Broadcast through the rail transmitter',
      rigs + '/2 rigs · ' + amps + '/2 amplifiers silenced',
      online
        ? 'Transmitter powered.'
        : mast
          ? 'The mast needs power and a crew.'
          : 'We can rebuild the mast on the turntable.',
      'The original draws fire to the Index receiver. The forgery diverts only the first salvo.'
    );
  },
};

const lastWitness: OperationScript = {
  deploy(b) {
    // Breaching the archive starts the purge. A passing demolition squad
    // should attack its guards without setting off the charge by accident.
    const archive = b.post('archive', 'C3', 'Targeting archive', 1, 'tech');
    b.set('manual:' + archive.id, true);
    b.post('valve', 'D2', 'Steam valve', 1, 'power', 'hazard');
    b.post('mirror', 'B3', 'Mirror baths', 0, 'wallgate', 'support');
    b.post('stack', 'C4', 'Vault stack', 1, 'silo', 'hazard');
    b.post('gallery', 'C2', 'Steam gallery', 1, 'silo', 'hazard');
  },
  step(b) {
    const flood = b.disabled('valve');
    if (flood && b.once('drain')) {
      scorch(b, 'D3', 38);
      b.blast('D3', 24, 540, 0);
      b.say('E3', 'Venting the steam cleared the drain.', 'water');
      b.radio('G8', 'E3');
      orderWarGroup(b.sim, 2, 'D2', 'attack');
    }
    for (const [k, c] of [
      ['stack', 'C2'],
      ['gallery', 'C4'],
    ] as const) {
      if (b.disabled(k) && !flood) erupt(b, 'steam-' + k, 2, c, ['tank', 'droid', 'droid', 'droid'], 'C3', 7);
    }
    if (b.units.some((u) => u.team === 0 && u.isDecoy && u.hp > 0 && distance(u, b.at('C3')) < 28) && b.once('echo')) {
      orderWarGroup(b.sim, 1, 'C3', 'attack');
      b.say('C3', 'They turned to follow the echoes on their scopes.', 'static');
      for (const u of b.enemy('C3', 27)) u.cooldown = Math.max(u.cooldown, 3);
    }
    if (!b.disabled('archive')) {
      b.targets('archive', 'valve');
      b.mark('mirror');
      b.pin('E3', 'Drain', 'extract');
      b.show(
        'Wreck the targeting archive',
        'Codes inside · ' + (flood ? 'Gallery flooded' : 'Steam live'),
        'A breached vault vents into the other gallery.',
        'Pell can send echoes ahead and recall the party.'
      );
      return;
    }
    if (b.once('purge')) {
      b.set('codeX', b.at('C3').x);
      b.set('codeZ', b.at('C3').z);
      b.say('C3', 'Breaching the archive lit the fuse on the purge charge.', 'burn');
      b.save(1);
    }
    const point = { x: b.n('codeX'), z: b.n('codeZ') };
    let carrier = b.sim.unitById.get(b.n('courier'));
    if (!carrier || !combatant(carrier) || carrier.team !== 0) {
      // Pell stays behind to channel Return to Sender. Leave the codes with
      // a passenger when possible, but a lone survivor can still walk out.
      const crew = b.combatants(point, 12).filter((u) => !u.flying);
      carrier = crew.find((u) => b.sim.legends.eligibleAlly(u, 0)) ?? crew[0];
      b.set('courier', carrier?.id ?? 0);
      if (carrier) b.say(carrier, 'Socket codes recovered.', 'static');
    }
    if (carrier) {
      b.set('codeX', carrier.x);
      b.set('codeZ', carrier.z);
      b.fx('core', carrier, undefined, 4, 1, true);
      if (b.owns('mirror') && distance(carrier, b.at('B3')) < 18 && !flood) return b.win('A');
      if (distance(carrier, b.at('E3')) < 17) return b.win('B');
    }
    const left = b.deadline('purge', 38);
    if (left <= 0 && b.once('fire')) {
      b.blast('C3', 36, 880);
      b.cue('burn');
    }
    if (left > 0) b.fx('blast', 'C3', undefined, 36, 1 - left / 38);
    const pos = carrier ?? point;
    b.pin(b.cell(pos), carrier ? 'Codes' : 'Dropped codes', 'primary', true, pos);
    if (b.owns('mirror') && !flood) b.mark('mirror');
    b.pin('E3', 'Drain', 'extract');
    b.show(
      'Get the socket codes out',
      carrier ? 'Codes moving' : 'Codes on the ground',
      left > 0 ? 'Archive purge in ' + seconds(left) : 'Archive purged.',
      flood || !b.owns('mirror') ? 'Drain open.' : 'Mirror baths or drain.'
    );
  },
};
export const signal: Record<string, OperationScript> = {
  G5: wrongVoice,
  G6: underWater,
  G7: openChannel,
  G8: lastWitness,
};
