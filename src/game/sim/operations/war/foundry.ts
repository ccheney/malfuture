import { resolveBuildingDef, resolveUnitDef } from '../../../config.js';
import { callWarReserve } from '../warEnemy/index.js';
import {
  armed,
  distance,
  distanceToLine,
  live,
  percent,
  seconds,
  type Battle,
  type Cell,
  type OperationScript,
} from './battle.js';
import { spawnSiteBuilding } from './sites.js';

// The empty scale absorbs the first shot. Neither a wandering escort nor
// a player who races the camera can turn this demonstration into a casualty.
export const punchIn: OperationScript = {
  deploy(b) {
    b.health(b.pawn('lead', 'E2', 'Targeting crawler', 1, 'logistics'), 980);
    b.health(b.pawn('rear', 'D4', 'Targeting crawler', 1, 'logistics'), 1040);
    b.health(b.post('bunker', 'B4', 'Shift bunker', 0, 'wallgate', 'protect'), 3100);
    b.health(b.post('press', 'C4', 'Die press', 0, 'wallgate', 'support'), 1800);
    b.post('hopper', 'C3', 'Hopper gantry', 1, 'wallgate', 'hazard');
    b.post('roof', 'D2', 'Vacant scale', 1, 'wall', 'hazard');
    b.scan('E2', 15, 13);
    b.scan('D2', 12, 10);
  },
  step(b) {
    const a = b.unit('lead'),
      d = b.unit('rear'),
      shelter = b.building('bunker');
    const kills = Number(!a) + Number(!d);
    if (!shelter || shelter.team !== 0)
      return b.fail('We destroyed ' + kills + ' of 2 crawlers before the shift bunker collapsed.');
    if (kills === 2) {
      const intact = b.owns('press') && !!b.get('hopper');
      b.result('press', intact);
      return b.win(intact ? 'B' : 'A');
    }
    const gun = b.units.some((u) => u.team === 0 && armed(u));
    if (!gun)
      return b.fail(
        kills
          ? 'When we lost our last gun, the surviving crawler still had ' + percent(a ?? d) + ' hull.'
          : 'We lost our last gun while both targeting crawlers were still active.'
      );
    const roof = b.building('roof');
    if (a && roof && b.now < 4.5) b.fx('laser', a, roof, 5, b.now / 4.5);
    else if (roof && b.once('roof')) {
      b.strike(roof);
      b.say('D2', 'Their ranging shot flattened the scale house.', 'hit');
    }
    const playerMoved = b.units.some((u) => u.team === 0 && armed(u) && distance(u, b.at('B1')) > 14);
    if ((playerMoved || kills || (a && a.hp < a.maxHp) || (d && d.hp < d.maxHp)) && b.once('commit')) {
      b.set('engaged', true);
      b.scan('D4', 9);
      b.say('B4', 'The second ship is lining up a strike on the shift bunker.', 'load');
    }
    const hopper = b.get('hopper');
    if (
      hopper &&
      b.action('drop-hopper', 'Drop hopper · lose press', 'C3', b.troops('C3', 27).some(armed), 'Gun within 27 m')
    )
      b.strike(hopper);
    if (!b.get('hopper') && b.once('crash')) {
      b.strike('press');
      for (const unit of b.units)
        if (unit.team === 1 && armed(unit) && distanceToLine(unit, b.at('D2'), b.at('C4')) < 34) b.strike(unit);
      for (let i = 0; i < 4; i++) spawnSiteBuilding(b.sim, 0, 'C3', 'wall', 1, i);
      b.say('C3', 'The hopper came down on the press.', 'breach');
    }
    if (kills === 1 && b.once('pit')) {
      const survivor = (a ?? d)!;
      survivor.hp = Math.min(survivor.hp, 650);
      b.spawn(0, 'C4', ['rocket', 'rocket']);
      b.radio('I1Rockets', 'C4');
      const bay = a ? 'D4' : 'E4';
      b.scan(bay, 60, 10);
      b.say(bay, 'The pit crew got out, but skimmers are closing on the exposed vent.', 'flight');
      b.reset('lock', 56);
      b.set('retreat', true);
      b.save(1, gun && shelter.hp > 350);
    }
    if (kills && b.clock('reserve', 3) <= 0 && b.once('scramble')) callWarReserve(b.sim, 1, 'D4');
    if (a && b.flag('engaged') && !kills) b.travel('lead', ['D2', 'C3'], false, 16);
    if (kills) b.travel(a ? 'lead' : 'rear', [a ? 'D4' : 'E4'], false, 5);
    const painter = a ?? d!;
    const range = b.gentle ? 134 : b.hard ? 88 : 110;
    const firing = !!b.flag('engaged') && b.now > 4.5;
    const left = b.clock('lock', range, firing);
    if (firing) {
      b.fx('laser', painter, shelter, 8, 1 - left / range, left < 10);
      if (left < 30 && b.once('lock:' + kills))
        b.say('B4', 'A tank in the beam can break their lock on the bunker.', 'load');
      const block = b.units.find(
        (u) => live(u) && u.team === 0 && u.type === 'tank' && distanceToLine(u, painter, shelter) < 5.5
      );
      if (!kills && !block) b.radio('I1Bunker', 'B4');
      if (block && b.clock('interrupt', 0) <= 0) {
        b.reset('interrupt', 10);
        b.reset('lock', Math.min(range, left + 23));
        b.strike(block, 95);
        b.say(block, 'Range lock broken.', 'static');
      }
      if (left <= 0 && !block) {
        b.strike(shelter);
        return b.fail('We destroyed ' + kills + ' of 2 targeting crawlers before Aurelia landed the second ship.');
      }
    }
    b.targets('lead', 'rear');
    b.mark('bunker', left < 26);
    if (hopper) {
      b.mark('hopper', false, 'Drop hopper');
      b.pin('A3', 'Boiler', 'secondary');
    }
    b.show(
      'Destroy both targeting crawlers',
      kills + '/2 down · Bunker ' + percent(shelter),
      firing
        ? 'Landing in ' + seconds(left) + ' · Tanks break the beam'
        : b.now < 4.5
          ? 'The first shot is aimed at the empty scale house.'
          : 'Their ranging shot flattened the scale house.',
      hopper
        ? 'Drop the hopper at C3 to crush the escort or take the route through A3 to save the press.'
        : 'The wreck blocks their line of fire, but it buried the press.'
    );
  },
};

const beds = ['west', 'east'] as const;
function casting(b: Battle, k: (typeof beds)[number], cell: Cell, powered: boolean) {
  const bed = b.building(k);
  const online = bed?.team === 0 && powered;
  const rigKey = k + '-rig',
    rig = b.unit(rigKey),
    garage = b.building('garage');
  const linked = rig && garage?.team === 1 && !b.flag('stolen:' + k);
  if (online && linked && !b.flag('hook:' + k)) {
    if (b.travel(rigKey, [bed], false, 11)) {
      b.set('hook:' + k, true);
      b.set('route:' + rigKey, 0);
      b.say(cell, 'Cut the tow cable before they reach the garage.', 'tow');
      b.radio('I2', cell);
    }
  }
  // After the hook lands, the rig carries the hull. A blackout on the
  // original bed cannot strand the tow or prevent a rescue.
  if (b.flag('hook:' + k) && !b.flag('stolen:' + k)) {
    if (linked) {
      b.fx('tow', rig, undefined, 5, 0.8, true);
      if (!b.travel(rigKey, [garage], false, 13)) return;
      const tank = b.spawn(1, 'C1', ['tank'])[0];
      if (tank) b.send(tank.id, 'C4', true);
      b.say('C1', 'A stolen hull is coming back plated.', 'forge');
    } else {
      b.spawn(0, cell, ['tank']);
      b.say(cell, 'Cutting the tow freed our hull.', 'tow');
    }
    b.set('stolen:' + k, true);
  }
  if (!online || (!b.flag('hook:' + k) && linked && distance(rig, bed) < 22)) return;
  // A defended bed can replace a casualty while a refinery opening
  // is still paying for the first infantry screen.
  if (b.every('pour:' + k, 44, 26)) {
    b.spawn(0, cell, ['tank']);
    b.add('pours', 1);
    b.say(cell, 'Fighting hull off the bed.', 'forge');
    if (b.n('pours') === 1) b.save(1);
  }
}

function emergencyPower(b: Battle) {
  if (
    b.units.some(
      (u) => u.team === 0 && live(u) && (armed(u) || u.type === 'engineer' || u.type === 'mcv' || u.passengers?.length)
    )
  )
    return;
  const controlled = b.buildings.filter((s) => s.team === 0 && s.hp > 0);
  const count = (type: string) => controlled.some((s) => s.type === type);
  if (count('power')) return;
  const rebuild = b.owns('yard') || count('droidbay') || count('factory');
  if (
    rebuild &&
    (count('extractor') ||
      (count('refinery') && b.units.some((u) => u.team === 0 && u.hp > 0 && u.type === 'harvester')))
  )
    return;
  if (Object.values(b.player.queues).some((q) => q.length)) return;
  // Do not call a rout while a sale, repair, refinery buffer or queued
  // generator could pay for the rescue. The two beds themselves are
  // indispensable and never count as spendable cash.
  if (
    rebuild &&
    ((b.player.rawVtx > 0 && count('refinery')) ||
      controlled.some((s) => !['silo', 'yard', 'droidbay'].includes(s.type)))
  )
    return;
  const power = b.sim.getEffectiveCost(0, resolveBuildingDef('power', b.player.faction)!.cost, 'building');
  const infantry = b.sim.getEffectiveCost(0, resolveUnitDef('droid', b.player.faction)!.cost, 'unit');
  if ((b.owns('yard') && b.player.credits >= power) || (count('droidbay') && b.player.credits >= infantry)) return;
  if (b.owns('west') && b.owns('east')) {
    if (b.action('melt-bed', 'Melt west bed for a tank', 'B3')) {
      b.strike('west');
      b.spawn(0, 'B3', ['tank']);
      b.say('B3', 'That was the last pour from the west bed.', 'forge');
    }
    return;
  }
  b.fail('We lost the guns and the power, with no second bed left to melt down.');
}

export const hotMetal: OperationScript = {
  deploy(b) {
    b.health(b.post('west', 'B3', 'West bed', 0, 'silo', 'protect'), 3500);
    b.health(b.post('east', 'D3', 'East bed', 0, 'silo', 'protect'), 3500);
    b.post('garage', 'C1', 'North garage', 1, 'factory');
    b.health(b.post('gun1', 'B2', 'West road gun', 1, 'turret'), 1050);
    b.health(b.post('gun2', 'D2', 'East road gun', 1, 'turret'), 1050);
    b.pawn('east-rig', 'C1', 'Hull thief', 1, 'towrig');
    b.pawn('west-rig', 'B1', 'Span raider', 1, 'towrig');
  },
  step(b) {
    const alive = beds.filter((k) => b.owns(k)).length;
    if (!alive) return b.fail('Losing both casting beds put the foundry out of action.');
    const n = b.count(['garage', 'gun1', 'gun2']);
    const turbines = b.buildings.filter(
      (x) => x.team === 0 && x.type === 'power' && x.hp > 0 && x.buildProgress >= 1 && !x.poweredOff
    ).length;
    const open = turbines >= 2 && alive === 2;
    if (open) b.set('both', true);
    if (b.disabled('garage')) b.set('halt:1', true);
    if (n === 3) return b.win(b.flag('both') ? 'B' : 'A');
    const westLive = turbines >= 2 || (turbines === 1 && !b.owns('east'));
    if (turbines === 1 && !b.owns('east') && b.once('reroute'))
      b.say('B3', 'We’re shifting power west after losing the east bed.', 'forge');
    casting(b, 'east', 'D3', turbines >= 1);
    casting(b, 'west', 'B3', westLive);
    emergencyPower(b);
    if (b.n('pours') > 0 && !b.disabled('garage')) {
      const thief = b.unit('west-rig');
      const power = b.buildings.find((x) => x.team === 0 && x.type === 'power' && x.hp > 0);
      if (thief && power && !b.flag('hook:west') && !b.flag('theft')) {
        if (b.every('abduct', 4, 0)) b.send(thief.id, power);
        const t = b.hold('abduct', distance(thief, power) < 11, 9);
        if (t > 0) b.fx('tow', thief, power, 4, t / 9);
        if (t >= 9) {
          b.strike(power);
          b.set('theft', true);
          b.say('C4', 'Turbine pulled off its mounts.', 'tow');
        }
      }
    }
    if (n >= 1) b.save(2);
    b.targets('garage', 'gun1', 'gun2');
    const warnings: string[] = [];
    for (const k of beds) {
      if (b.flag('hook:' + k) && !b.flag('stolen:' + k)) {
        warnings.push(k === 'west' ? 'West tow returning to C1' : 'East tow returning to C1');
        const rig = b.unit(k + '-rig');
        if (rig && b.visible(rig)) b.mark(k + '-rig', true, 'Hull thief');
        if (b.owns(k)) b.mark(k);
      } else if (b.owns(k))
        b.mark(
          k,
          false,
          (k === 'west' ? 'West' : 'East') + ((k === 'west' ? westLive : turbines >= 1) ? ' · pouring' : ' · cold')
        );
    }
    b.show(
      'Destroy the north garage and both road guns',
      n + '/3 down · ' + alive + ' beds · ' + b.n('pours') + ' cast',
      warnings.join(' · ') || (b.disabled('garage') ? '' : 'The garage plates stolen hulls.'),
      turbines === 0
        ? b.owns('east')
          ? 'East bed needs a turbine.'
          : 'West bed needs a turbine.'
        : alive === 1
          ? 'The surviving bed is online.'
          : !westLive
            ? 'A second turbine feeds the west bed.'
            : 'Two span feeds online.'
    );
  },
};
