import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { Battle, type Cell } from '../src/game/sim/operations/war/battle.js';
import { fleet } from '../src/game/sim/operations/war/fleet/index.js';
import { battle as deployField } from '../tools/deadWeightTrial.js';
import { playSecond } from '../tools/deadWeightMuster.js';
import { advance, battle, order } from './deadWeightArmiesSupport.js';

// Resolve long mission-specific timers in isolation. Formation, construction,
// weapon, economy, flight and command tests below use the actual Simulation.
function tick(b: Battle, dt = 0.05) {
  const view = new Battle(b.sim, b.op, dt);
  fleet[b.op.code].step(view);
  view.finish();
}
function deploy(code: string) {
  const b = battle(code);
  advance(b, 0.15);
  return b;
}
function available(b: Battle, id: string) {
  return !!fieldReport(b.rt)?.actions.some((action) => action.id === id && action.available);
}
function plan(b: Battle, expected: 'A' | 'B') {
  assert.equal(b.flag('lost'), undefined, b.op.code + ' ' + b.flag('reason'));
  assert.equal(b.flag('win'), true, b.op.code);
  assert.equal(b.past(b.op.code), expected, b.op.code);
}
function wipe(b: Battle, ...keys: string[]) {
  for (const key of keys) {
    assert.ok(b.get(key), key);
    b.strike(key);
  }
}
function move(b: Battle, type: string, to: Cell) {
  const u = b.units.find((a) => a.team === 0 && a.type === type && a.hp > 0)!;
  assert.ok(u, type);
  Object.assign(u, b.at(to));
  return u;
}

test('A1. A rear spotter reverses a real salvo. A skimmer can instead disrupt the guns at the pier.', () => {
  const b = deploy('A1');
  move(b, 'scout', 'B4');
  tick(b);
  assert.ok(b.flag('feint'));
  move(b, 'scout', 'B1');
  const hp = b.get('southGun')!.hp;
  tick(b, 35);
  assert.ok(b.flag('bypass'));
  assert.ok((b.get('southGun')?.hp ?? 0) < hp);
  assert.ok(b.get('ramp'));
  wipe(b, 'northGun');
  if (b.get('southGun')) b.strike('southGun');
  tick(b);
  plan(b, 'A');
  assert.equal(b.past('A1', 'pier'), true);

  const sea = deploy('A1');
  move(sea, 'skimmer', 'D2');
  tick(sea);
  assert.ok((sea.building('northGun')?.empTimer ?? 0) > 10);
  tick(sea, 36);
  tick(sea, 31);
  assert.ok(!sea.get('ramp') && !sea.get('pier') && sea.get('launch'));
  wipe(sea, 'southGun', 'northGun');
  tick(sea);
  plan(sea, 'B');
  assert.equal(sea.past('A1', 'pier'), false);

  const lost = deploy('A1');
  wipe(lost, 'launch');
  tick(lost);
  assert.ok(lost.flag('lost'));
});

test('A2. Housings, guns and industry switch on the same power grid. A lost collector is survivable.', () => {
  const b = deploy('A2');
  const factory = b.post('works', 'C4', 'Works', 0, 'droidbay');
  order(b, 'harden');
  assert.ok(factory.poweredOff);
  const west = b.get('west')!;
  tick(b, 22);
  assert.equal(b.n('cycle'), 1);
  assert.ok(west.hp > 0);
  assert.ok(!b.building('west')!.poweredOff);
  assert.ok(!available(b, 'relief'));
  wipe(b, 'west', 'raiders');
  tick(b);
  plan(b, 'A');

  const rush = deploy('A2');
  const previous = rush.units.length;
  order(rush, 'relief');
  assert.ok(rush.building('westGun')!.poweredOff);
  assert.ok(rush.units.length > previous);
  wipe(rush, 'raiders');
  tick(rush);
  plan(rush, 'B');
  const lost = deploy('A2');
  wipe(lost, 'east', 'west');
  tick(lost);
  assert.ok(lost.flag('lost'));
});

for (const [cell, action, expected] of [
  ['C3', 'scorch-roots', 'A'],
  ['E3', 'rupture', 'B'],
] as const) {
  test('A3. A real intake and armed escort charge the bank via ' + cell, () => {
    const b = deploy('A3');
    const orderId = 'draw-' + cell.toLowerCase();
    assert.ok(available(b, orderId));
    order(b, orderId);
    assert.ok(b.units.some((u) => u.type === 'harvester' && u.moveGoal));
    const rig = move(b, 'harvester', cell);
    move(b, 'tank', cell);
    for (let i = 0; i < 19 && !available(b, action); i++) tick(b, 1.3);
    assert.ok(b.n('draw:' + cell) > 0);
    assert.ok(available(b, action));
    if (cell === 'E3') Object.assign(rig, b.at('C2'));
    order(b, action);
    assert.ok(!available(b, action) && !available(b, 'fire-bank'));
    advance(b, 1.1);
    assert.ok(b.n('charge') >= 144);
    assert.ok(rig.hp > 0, 'departing rig survives');
    wipe(b, 'middleTank');
    assert.ok(available(b, 'fire-bank'));
    order(b, 'fire-bank');
    tick(b, 12);
    plan(b, expected);
  });
}

test('A4. A stopped workshop is boarded. A wreck can still be recovered if the troops keep its lathe.', () => {
  for (const salvage of [false, true]) {
    const b = deploy('A4');
    const opening = new Set(b.units.map((u) => u.id));
    if (salvage) {
      wipe(b, 'yardship');
      tick(b);
      assert.ok(b.unit('lathe'));
      move(b, 'tank', 'C4');
    } else {
      wipe(b, 'motor');
      move(b, 'engineer', 'C4');
    }
    tick(b, 7);
    assert.equal(b.flag('taken'), true);
    assert.ok(b.buildings.some((a) => a.team === 0 && a.hp > 0 && a.type === 'factory'));
    const reinforcements = b.units.filter((u) => u.team === 0 && !opening.has(u.id) && u.hp > 0 && u.weapon);
    assert.deepEqual(reinforcements.map((u) => u.type).sort(), ['siege', 'skimmer', 'skimmer']);
    assert.ok(
      reinforcements.every((u) => !u.moveGoal),
      'the commander chooses when to attack the flotilla'
    );
    wipe(b, 'tug', 'breaker', 'cruiser');
    tick(b);
    plan(b, salvage ? 'B' : 'A');
  }
  const lost = deploy('A4');
  wipe(lost, 'yardship');
  tick(lost);
  wipe(lost, 'lathe');
  for (const u of lost.units) if (u.team === 0 && u.type === 'engineer') lost.strike(u);
  tick(lost);
  assert.ok(lost.flag('lost'));
});

test('A5. One shot per live platform. The sealed loop instead shields the assault column.', () => {
  for (const route of ['loop', 'single']) {
    const b = deploy('A5');
    order(b, route);
    const car = b.unit('cannon')!;
    Object.assign(car, b.at('B4'));
    tick(b);
    tick(b);
    assert.equal(b.n('shots'), 1);
    assert.ok(b.building('platform')!.empTimer > 0);
    assert.ok(available(b, 'salvo'));
    order(b, 'salvo');
    assert.ok(b.get('west'));
    if (route === 'single') {
      wipe(b, 'west');
      car.empTimer = 5;
    }
    advance(b, 3.5);
    assert.ok(b.get('gate'), 'the round stays on its original target');
    assert.equal(b.n('shots'), 0);
    assert.ok(!b.get('west'));
    Object.assign(car, b.at('D2'));
    tick(b, 1);
    if (route === 'loop') {
      assert.equal(b.n('shots'), 1);
      assert.ok(b.building('loop')!.empTimer > 0);
    } else {
      assert.equal(b.n('shots'), 0);
      assert.ok(b.units.some((u) => u.team === 0 && u.type === 'tank' && Number(u.overshield) > 0));
    }
    wipe(b, 'cannon');
    tick(b);
    assert.ok(!b.ended);
    for (const key of ['east', 'gate']) b.strike(key);
    tick(b);
    plan(b, route === 'loop' ? 'A' : 'B');
  }
});

for (const divert of [true, false]) {
  test('A6. Native Starshield flight and ' + (divert ? 'a diverted return' : 'a shielded catch'), () => {
    const b = deployField('A6');
    assert.ok(!b.building('port') && !available(b, 'orbital-launch'));
    const stages = new Set();
    for (let t = 1; t < 180; t++) {
      advance(b, 1);
      const stage = b.building('port')?.rocketStage;
      if (stage) stages.add(stage);
      if (
        available(b, 'orbital-launch') &&
        (divert || b.buildings.some((v) => v.team === 0 && v.type === 'aegis_dome' && v.buildProgress >= 1))
      )
        break;
      playSecond(b, { timeout: 0, orders() {} }, t);
    }
    assert.ok(stages.has('building_rocket') && stages.has('building_sat') && stages.has('ready_to_launch'));
    const pad = b.building('port')!;
    assert.ok(b.flag('staging'));
    order(b, 'orbital-launch');
    advance(b, 0.2);
    assert.equal(pad.rocketStage, 'launching');
    assert.ok(!b.flag('staging'));
    assert.ok(available(b, 'divert'));
    if (divert) order(b, 'divert');
    advance(b, 13.6);
    assert.ok(b.flag('sight') && b.flag('returned'));
    assert.equal(b.past('A6', 'catch'), !divert);
    if (divert) {
      assert.equal(pad.rocketStage, 'empty');
      assert.equal(b.sim.orbitalSats[0].launchingRockets.length, 0);
      assert.ok(!available(b, 'counterfire'));
      wipe(b, 'ridge');
    } else {
      assert.ok(available(b, 'counterfire'));
      order(b, 'counterfire');
      assert.ok(b.get('ridge'));
      advance(b, 2.1);
      assert.ok(!b.get('ridge'));
    }
    wipe(b, 'valley');
    tick(b);
    plan(b, divert ? 'B' : 'A');
  });
}

test('A7 June warns of a salvo aimed at the Spire, and stays quiet if the decoy takes the shot', () => {
  for (const decoy of [true, false]) {
    const b = deploy('A7');
    order(b, 'raise-dial');
    b.buildings.find((a) => a.type === 'wonder' && a.team === 0)!.buildProgress = 1;
    b.sim.recalculateEconomy();
    tick(b);
    if (decoy) order(b, 'light-mast');
    assert.ok(!b.radioSent('A7'));
    b.reset('rain', 8);
    tick(b);
    assert.equal(!!b.radioSent('A7'), !decoy);
  }
});

test('A7. Spire sections spend resources. Power loss pauses the charge. A first-stage beam can starve the battery.', () => {
  for (const direct of [true, false]) {
    const b = deploy('A7');
    const initial = b.player.credits;
    order(b, 'raise-dial');
    const tower = b.buildings.find((a) => a.type === 'wonder' && a.team === 0)!;
    assert.ok(tower && tower.buildProgress < 1 && b.player.credits < initial);
    tower.buildProgress = 1;
    b.sim.recalculateEconomy();
    tick(b, 5);
    const stored = b.n('hold:beam');
    assert.ok(stored > 0);
    tower.poweredOff = true;
    tick(b, 3);
    assert.equal(b.n('hold:beam'), stored);
    tower.poweredOff = false;
    tick(b, 10);
    if (direct) {
      // Let the dial's survey of B2 reach the fog map before targeting the convoy.
      advance(b, 0.4);
      assert.ok(b.visible(b.get('column')!));
      order(b, 'cut-supply');
      assert.ok(b.get('column'));
      advance(b, 1.45);
      assert.ok(!b.get('column'));
    } else {
      order(b, 'light-mast');
      assert.ok(!b.building('mast')?.poweredOff);
    }
    tick(b);
    assert.ok(available(b, 'advance'));
    order(b, 'advance');
    assert.equal(tower.wonderStage, 2);
    tick(b, 29);
    order(b, 'advance');
    tick(b, 12);
    assert.equal(tower.wonderStage, 3);
    if (!available(b, 'lance')) {
      b.post('morePower', 'C5', 'Grid', 0, 'power');
      b.sim.recalculateEconomy();
      tick(b, 12);
    }
    order(b, 'lance');
    tick(b, 7);
    plan(b, direct ? 'B' : 'A');
    assert.ok(b.disabled('guns') && b.disabled('clutch'));
  }
  const lost = deploy('A7');
  wipe(lost, 'hall');
  tick(lost);
  assert.ok(lost.flag('lost'));
});

test('A8. Boarding teams retrieve the order, save the reserve engines, or lift a wrecked flight recorder.', () => {
  const b = deploy('A8');
  move(b, 'dropship', 'E5');
  tick(b);
  wipe(b, 'shear');
  order(b, 'drop-e5');
  tick(b, 5);
  assert.ok(b.owns('motors'));
  move(b, 'engineer', 'C1');
  wipe(b, 'antenna');
  tick(b, 7);
  plan(b, 'B');
  assert.equal(b.past('A8', 'engines'), true);

  const rescue = deploy('A8');
  move(rescue, 'droid', 'C1');
  tick(rescue);
  order(rescue, 'false-report');
  wipe(rescue, 'office');
  tick(rescue);
  assert.ok(rescue.get('shunter'));
  wipe(rescue, 'shunter');
  move(rescue, 'droid', 'C5');
  tick(rescue, 4);
  plan(rescue, 'A');
  assert.equal(rescue.past('A8', 'engines'), false);
});
