import { launch } from '../ordnance.js';
import { LINES } from '../../../../campaign/deadWeight/lines.js';
import { isEnemyUnitConcealedToViewer } from '../../../../visibilityHelpers.js';
import { orderWarGroup } from '../../warEnemy/command.js';
import { armed, distance, live, seconds, type Battle, type OperationScript } from '../battle.js';
import { grow } from './colony.js';

const motors = ['bore', 'cutter'] as const;
const vents = [
  { key: 'west', cell: 'B4', ledge: 'A3', exit: 'A5', ramp: 'A4' },
  { key: 'east', cell: 'D4', ledge: 'E3', exit: 'E5', ramp: 'E4' },
] as const;
type Motor = (typeof motors)[number];
type Side = (typeof vents)[number];

function call(b: Battle, side: Side): void {
  if (b.flag('lure') || b.flag('alarm') || !b.owns(side.key)) return;
  if (!b.action('call-' + side.key, 'Recall at ' + side.cell, side.cell)) return;
  b.set('lure', side.key);
  b.say(side.cell, LINES.C8);
  b.scan('C2', 18, 17);
  b.scan(side.cell, 25);
  orderWarGroup(b.sim, 2, side.cell, 'attack');
  if (b.owns('winch', 1)) orderWarGroup(b.sim, 1, 'C2', 'attack');
}

function flee(b: Battle, key: Motor): void {
  const u = b.unit(key);
  if (!u) return;
  const exits = vents.filter((v) => !b.disabled('brace-' + v.key));
  // Demolishing both shoulders buys a brace-breaking delay. The hulls are
  // drills, so burying a road can never win this battle by itself.
  if (!exits.length) {
    if (!b.flag('alarm')) b.set('alarm', true);
    if (b.clock('clear:' + key, 17) > 0) {
      if (b.once('jam:' + key)) b.sim.issueStop(u.id);
      return;
    }
    exits.push(...vents);
  }
  const side =
    exits.find((v) => v.key === b.flag('exit:' + key)) ??
    exits.sort((a, c) => distance(u, b.at(a.exit)) - distance(u, b.at(c.exit)))[0];
  if (side.key !== b.flag('exit:' + key)) {
    b.set('exit:' + key, side.key);
    b.set('route:' + key, 0);
  }
  if (b.travel(key, [side.ramp, side.exit], false, 8)) b.fail('An enemy drill sealed the passage to the surface.');
}

function drive(b: Battle, key: Motor): void {
  const u = b.unit(key);
  if (!u) return;
  for (const v of vents)
    if (distance(u, b.at(v.exit)) <= 8) {
      b.fail('A working engine reached the ' + v.key + ' exit.');
      return;
    }
  if (b.flag('alarm') || b.flag('escaped:' + key)) {
    flee(b, key);
    return;
  }
  const iron = key === 'bore';
  const called = vents.find((v) => v.key === b.flag('lure'));
  const launched = b.deadline('start:' + key, iron ? 14 : 10) <= 0;
  if (!launched) return;
  const delay = called ? 12 : 6;
  if (!b.flag('market:' + key)) {
    if (!b.travel(key, [iron ? 'B2' : 'D2', 'C2'], false, 10)) return;
    b.set('market:' + key, true);
    b.set('route:' + key, 0);
    b.sim.issueStop(u.id);
    if (b.visible(u)) b.say('C2', iron ? 'Ironbloom bore in the market.' : 'Rustborn cutter in the market.', 'load');
  }
  if (b.clock('pause:' + key, delay) > 0) return;
  if (called && b.owns(called.key) && !b.travel(key, [called.cell], false, 11)) return;
  b.set('escaped:' + key, true);
}

function hijack(b: Battle): void {
  const rig = b.unit('winch'),
    drill = b.unit('bore');
  if (!rig || !drill || drill.team === rig.team) return;
  const seen = b.sim.teamFogs[rig.team]?.isWorldVisible?.(drill.x, drill.z);
  if (!seen || distance(rig, drill) > 7) b.set('hold:clamp', 0);
  if (!seen) {
    b.travel('winch', ['D2', 'C2'], false, 9);
    return;
  }
  if (distance(rig, drill) > 7) {
    if (b.every('follow', 1, 0.05)) b.send(rig.id, drill);
    return;
  }
  if (b.visible(rig) && b.visible(drill)) b.fx('tow', rig, drill, 2, b.n('hold:clamp') / 4, true);
  if (b.hold('clamp', rig.empTimer <= 0, 4) < 4) return;
  b.sim.issueStop([rig.id, drill.id]);
  drill.team = rig.team;
  b.set('escaped:bore', true);
  b.set('route:bore', 0);
  if (b.visible(drill)) b.say(drill, 'The tow crews have the drill and can still cut us off.', 'tow');
}

function counterfire(b: Battle): void {
  const gun = b.units.find((u) => u.team === 2 && u.type === 'siege' && live(u));
  if (!gun) return;
  if (!b.flag('ranged') && b.clock('reply', 12) <= 0) {
    const target = b.units.find(
      (u) =>
        u.team === 0 &&
        u.type === 'siege' &&
        live(u) &&
        b.sim.teamFogs[2]?.isWorldVisible?.(u.x, u.z) &&
        !isEnemyUnitConcealedToViewer(u, b.sim, 2)
    );
    if (!target) return;
    b.set('ranged', true);
    b.set('replyX', target.x);
    b.set('replyZ', target.z);
    b.say(target, 'Iron guns found the mortar ledge.', 'volley');
    b.reset('flight', 5);
  }
  if (!b.flag('ranged')) return;
  const point = { x: b.n('replyX'), z: b.n('replyZ') };
  const remain = b.clock('flight', 5);
  b.fx('strike', point, undefined, 10, 1 - remain / 5);
  if (remain > 0) return;
  b.set('ranged', false);
  b.reset('reply', 22);
  b.blast(point, 10, 490, 2);
}

function volley(b: Battle): void {
  const firing = b.flag('salvo');
  if (firing) {
    const time = b.clock('impact', 2.5);
    const position = { x: b.n('markX'), z: b.n('markZ') };
    b.fx('strike', position, undefined, 23, 1 - time / 2.5);
    if (time > 0) return;
    const power = b.n('shells') * 870;
    b.blast(position, 23, power, 0);
    b.set('salvo', false);
    b.cue('hit');
    return;
  }
  const mortar = b.units.filter((u) => u.team === 0 && u.type === 'siege' && live(u) && !u.garrisonedIn && !u.empTimer);
  const tube = vents.find((v) => b.owns(v.key) && !b.flag('spent:' + v.key));
  if (!tube || !mortar.length) return;
  const left = b.clock('battery', 0);
  for (const side of vents) {
    if (side.key === b.flag('lure') && b.owns(side.key) && !b.flag('alarm') && b.every('echo', 10))
      b.scan('C2', 11, 16);
    if (b.troops(side.ledge, 17).some(armed) && b.every('spot:' + side.key, 2, 0)) b.scan('C2', 2.5, 15);
  }
  const targets = motors.map((key) => b.unit(key)).filter((u) => !!u && b.visible(u) && distance(b.at('C2'), u) < 23);
  if (
    !b.action(
      'salvo',
      'Fire on market · ' + targets.length + ' in range',
      b.cell(mortar[0]),
      left === 0 && targets.length > 0,
      left ? 'Reload ' + seconds(left) : 'A live engine must be sighted in the market',
      'C2'
    )
  )
    return;
  const position = b.at('C2');
  b.set('markX', position.x);
  b.set('markZ', position.z);
  b.set('alarm', true);
  b.set('spent:' + tube.key, true);
  b.set('salvo', true);
  b.set('shells', Math.min(3, mortar.length));
  b.reset('impact', 2.5);
  b.reset('battery', 17);
  launch(b, 'salvo', mortar[0], position, 2.5);
}

export const entrance: OperationScript = {
  deploy(b) {
    b.health(b.pawn('bore', 'A1', 'Ironbloom bore', 2, 'mcv'), 2500);
    b.health(b.pawn('cutter', 'E1', 'Rustborn cutter', 1, 'mcv'), 2500);
    b.pawn('winch', 'E1', 'Cutting-head winch', 1, 'towrig', 'support');
    for (const side of vents) {
      b.post(side.key, side.cell, 'Echo vent', 0, 'relay_pylon', 'support');
      b.post('brace-' + side.key, side.ramp, 'Exit brace', side.key === 'west' ? 2 : 1, 'wall', 'support');
      grow(b, side.cell, 8);
    }
    b.scan('A1', 7);
    b.scan('E1', 7);
  },
  step(b) {
    const dead = motors.filter((key) => !b.unit(key)).length;
    if (dead === 2) {
      b.win(b.flag('lure') || b.n('shells') ? 'A' : 'B');
      return;
    }
    if (!b.flag('alarm')) {
      for (const side of vents) call(b, side);
      const attacked = motors.some((key) => {
        const motor = b.unit(key);
        return (
          motor &&
          motor.hp < motor.maxHp &&
          b.units.some(
            (u) => u.team === 0 && live(u) && (u.attackTargetId === motor.id || u._engagedTargetId === motor.id)
          )
        );
      });
      if (attacked || dead) b.set('alarm', true);
    }
    if (!b.flag('alarm') && !b.flag('lure') && b.elapsed >= 2) b.save(1);
    if (dead) b.save(2);
    volley(b);
    counterfire(b);
    hijack(b);
    for (const key of motors) {
      drive(b, key);
      const motor = b.unit(key);
      if (motor) b.mark(key, true, b.visible(motor) && motor.team === 1 && key === 'bore' ? 'Stolen bore' : undefined);
    }
    for (const v of vents) b.pin(v.exit, v.key === 'west' ? 'Tow exit' : 'Bore exit', 'secondary');
    b.show(
      'Destroy both engines before they break out',
      dead + '/2 motors dead',
      b.flag('alarm') ? 'Both engines can drill alone' : 'Rustborn wants the bore intact',
      b.flag('lure') ? 'A broken brace forces a detour' : 'Tik can call the crews into the market'
    );
  },
};
