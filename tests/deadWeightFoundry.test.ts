import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { advance, battle, order, construct, force } from './deadWeightArmiesSupport.js';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { isArmyUnit } from '../src/game/tacticalGauntletSystem.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import { resolveUnitDef } from '../src/game/config.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';

function radioCalls(b: ReturnType<typeof battle>) {
  return readFieldLog(b.sim.campaignRuntime!)
    .filter((entry) => entry.voice)
    .map((entry) => [entry.cell, entry.voice]);
}

test('Punch In leaves a quiet range after the demonstration. The first kill breaks the lock and forces a second attack.', () => {
  const b = battle('I1');
  advance(b, 6);
  assert.equal(b.get('roof'), undefined);
  assert.match(fieldReport(b.rt)!.threat, /flattened/);
  assert.ok(fieldReport(b.rt)!.pins.some((p) => p.cell === 'A3' && p.label === 'Boiler'));
  assert.equal(b.flag('engaged'), undefined);
  b.strike('lead');
  advance(b);
  assert.equal(b.flag('saved'), 1);
  assert.equal(b.unit('rear')!.hp, 650);
  assert.ok(b.n('clock:lock') > 55);
  advance(b, 9);
  assert.equal(b.cell(b.unit('rear')!), 'E4');
  assert.ok(b.n('clock:lock') < 48);
  assert.equal(b.flag('win'), undefined);
  assert.deepEqual(radioCalls(b), [['C4', 'dw-command-I1-rockets']]);
});

test('I1 Venn warns when the beam switches to the bunker before either crawler falls', () => {
  const b = battle('I1');
  advance(b, 4);
  b.strike('lead', 50);
  advance(b, 0.25);
  assert.ok(b.flag('engaged'));
  assert.deepEqual(radioCalls(b), []);
  advance(b, 0.5);
  b.strike('lead');
  advance(b);
  assert.deepEqual(radioCalls(b), [
    ['B4', 'dw-command-I1-bunker'],
    ['C4', 'dw-command-I1-rockets'],
  ]);
});

test('The bunker must survive the last volley. Two simultaneous kills count even if the last Striker dies.', () => {
  for (const bunker of [false, true]) {
    const b = battle('I1');
    advance(b, 1);
    b.strike('lead');
    b.strike('rear');
    for (const unit of force(b)) b.strike(unit);
    if (!bunker) b.strike('bunker');
    advance(b);
    assert.equal(!!b.flag('win'), bunker);
    assert.equal(!!b.flag('lost'), !bunker);
    if (!bunker) assert.match(String(b.flag('reason')), /bunker collapsed/);
    else assert.equal(b.flag('result:I1:press'), true);
  }
});

test('a concealed mobile actor cannot move a survey pin or expose its position through field effects', () => {
  const b = battle('I1');
  advance(b, 1);
  const crawler = b.unit('lead')!;
  assert.equal(b.visible(crawler), true);
  crawler.stealthed = true;
  crawler.firingRevealTimer = 0;
  crawler.exposedTimer = 0;
  assert.equal(b.visible(crawler), false);
  b.mark('lead');
  b.fx('laser', crawler, 'B4');
  b.fx('tow', 'C2', crawler);
  assert.equal(b.visuals.length, 0);
  assert.equal(b.pins[0].x, undefined);
  assert.equal(b.pins[0].cell, 'E2');
  crawler.firingRevealTimer = 1;
  b.fx('laser', crawler, 'B4');
  assert.equal(b.visuals.length, 1);
});

test('Hot Metal buys a real 550 / 2,000 / 900 opening whether or not the press survived', () => {
  for (const survived of [true, false]) {
    const b = battle('I2', 'standard', false, warSeed('ironbloom-02'), { 'dw:result:I1:press': survived });
    assert.equal(!!b.unit('loan'), survived);
    assert.equal(b.player.credits, 3990);
    for (const balance of [3440, 1440, 540]) {
      construct(b);
      assert.equal(b.player.credits, balance);
      if (balance > 540) advance(b, 15);
    }
    const bay = b.buildings.find((s) => s.team === 0 && s.type === 'droidbay');
    assert.equal(bay?.buildProgress, 0);
    assert.equal(b.player.readyBuilding, null);
  }
});

test('Hot Metal can melt the west bed after a total rout, or cast from west alone if east fell', () => {
  const b = battle('I2');
  advance(b, 0.5);
  for (const u of force(b)) b.strike(u);
  b.strike('yard');
  b.player.credits = 0;
  advance(b);
  assert.equal(!!b.flag('lost'), false);
  assert.ok(fieldReport(b.rt)?.actions.some((a) => a.id === 'melt-bed' && a.available));
  order(b, 'melt-bed');
  assert.equal(b.get('west'), undefined);
  const tank = b.units.find((u) => u.team === 0 && u.hp > 0 && u.type === 'tank')!;
  assert.ok(tank && tank.hp >= resolveUnitDef('tank', 'ironbloom')!.hp);
  b.strike(tank);
  advance(b);
  assert.match(String(b.flag('reason')), /no second bed/);
  const lone = battle('I2');
  lone.strike('east');
  lone.strike('west-rig');
  advance(lone);
  assert.equal(fieldReport(lone.rt)?.opportunity, 'West bed needs a turbine.');
  construct(lone);
  advance(lone, 41);
  assert.ok(lone.n('pours') >= 1);
  assert.equal(lone.flag('once:reroute'), true);
  const east = battle('I2');
  east.strike('west');
  construct(east);
  advance(east, 15);
  assert.equal(fieldReport(east.rt)?.opportunity, 'The surviving bed is online.');
});

test('Hot Metal warns of both stolen hulls, tracks visible thieves and honors a rescue after power loss', () => {
  const b = battle('I2', 'standard', false, warSeed('ironbloom-02'), undefined, true);
  const thieves = () => fieldReport(b.rt)!.pins.filter((p) => p.label === 'Hull thief' && p.urgent);
  construct(b);
  advance(b, 2);
  construct(b, ['power', 'power']);
  advance(b, 23);
  assert.equal(fieldReport(b.rt)?.threat, 'West tow returning to C1');
  assert.equal(thieves().length, 1);
  advance(b, 5);
  const report = fieldReport(b.rt)!;
  assert.equal(report.threat, 'West tow returning to C1 · East tow returning to C1');
  assert.ok(!report.pins.some((p) => p.label.includes('pouring')));
  assert.equal(thieves().length, 0);
  b.scan('C2', 4, 80);
  advance(b, 0.2);
  assert.equal(thieves().length, 2);
  assert.ok(thieves().every((p) => p.x !== undefined && p.z !== undefined));

  for (const p of b.buildings) if (p.team === 0 && p.type === 'power') p.poweredOff = true;
  const tanks = () => b.units.filter((u) => u.team === 0 && u.type === 'tank' && u.hp > 0).length;
  const before = tanks();
  b.strike('west-rig');
  advance(b, 0.15);
  assert.equal(tanks(), before + 1);
  assert.equal(fieldReport(b.rt)?.threat, 'East tow returning to C1');
  assert.equal(thieves().length, 1);
  advance(b);
  assert.equal(tanks(), before + 1);
});

test('Tack reports the first tow when it hooks a tank, once across a reload and a second tow', () => {
  const b = battle('I2', 'standard', false, warSeed('ironbloom-02'), undefined, true);
  construct(b);
  advance(b, 2);
  construct(b, ['power', 'power']);
  assert.deepEqual(radioCalls(b), []);
  advance(b, 23);
  assert.ok(b.flag('hook:west') && !b.flag('hook:east'));
  const reloaded = battle('I2');
  assert.ok(reloaded.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  for (const sample of [b, reloaded]) {
    advance(sample, 5);
    assert.ok(sample.flag('hook:east'));
    assert.deepEqual(radioCalls(sample), [['B3', 'dw-command-I2']]);
  }
});

test('I3 Tack waits for a magnet pulse that actually catches armor', () => {
  const b = battle('I3', 'standard', false, warSeed('ironbloom-03'));
  const tank = force(b).find((u) => u.type === 'tank')!;
  const magnet = b.building('magnet')!;
  advance(b, 10.75);
  assert.deepEqual(radioCalls(b), []);
  Object.assign(tank, { x: magnet.x + 18, z: magnet.z });
  advance(b, 0.6);
  assert.deepEqual(radioCalls(b), [['C3', 'dw-command-I3']]);
});

test('I6 Tack only reports a visible, wounded Titan when a working belt restores its shell', () => {
  const b = battle('I6', 'standard', false, warSeed('ironbloom-06'));
  const titan = b.unit('titan')!;
  b.scan(titan, 2);
  advance(b, 1.5);
  assert.ok(b.visible(titan) && titan.hp === titan.maxHp && titan.overshield);
  assert.deepEqual(radioCalls(b), []);

  b.strike('titan', 500);
  advance(b, 3);
  assert.ok(!b.visible(titan) && titan.hp < titan.maxHp && titan.overshield);
  assert.deepEqual(radioCalls(b), []);

  b.scan(titan, 16);
  for (const belt of ['left', 'right']) b.building(belt)!.poweredOff = true;
  advance(b, 4);
  assert.ok(b.visible(titan));
  assert.equal(titan.overshield ?? 0, 0);
  assert.deepEqual(radioCalls(b), []);
  b.building('left')!.poweredOff = false;
  advance(b, 3);
  assert.ok(titan.overshield);
  assert.deepEqual(radioCalls(b), [[undefined, 'dw-command-I6']]);
  advance(b, 6.5);
  assert.deepEqual(radioCalls(b), [[undefined, 'dw-command-I6']]);
});

test('I7 Venn needs sight of the barge, the Chitin attacker and the Aurelia infantry it targets', () => {
  for (const scenario of ['hidden barge', 'hidden attacker', 'hidden infantry', 'tank target']) {
    const b = battle('I7', 'standard', false, warSeed('ironbloom-07'));
    const barge = b.unit('barge')!;
    const attacker = b.units.find((u) => u.team === 2 && u.type === 'rocket')!;
    const infantry = b.units.find((u) => u.team === 1 && u.type === 'rocket')!;
    const target = scenario === 'tank target' ? b.units.find((u) => u.team === 1 && u.type === 'tank')! : infantry;
    // Keep the two combatants in weapons range but outside each other's small recon circles.
    Object.assign(infantry, { x: attacker.x + 12, z: attacker.z });
    if (target !== infantry) Object.assign(target, { x: infantry.x, z: infantry.z + 4 });
    if (scenario !== 'hidden barge') b.scan(barge);
    if (scenario !== 'hidden attacker') b.scan(attacker, 8, 2);
    if (scenario !== 'hidden infantry') b.scan(infantry, 8, 2);
    advance(b, 0.2);
    b.sim.issueAttack([attacker.id], target.id);
    advance(b, 0.2);
    assert.equal(attacker.attackTargetId, target.id);
    assert.equal(b.visible(barge), scenario !== 'hidden barge');
    assert.equal(b.visible(attacker), scenario !== 'hidden attacker');
    assert.equal(b.visible(target), scenario !== 'hidden infantry');
    assert.deepEqual(radioCalls(b), [], scenario);

    b.scan(barge);
    b.scan(attacker);
    if (target !== infantry) b.sim.issueAttack([attacker.id], infantry.id);
    advance(b, 0.2);
    assert.deepEqual(radioCalls(b), [[undefined, 'dw-command-I7']], scenario);
  }
});

test('I8 redirects the attack to Venn’s cab if the battery falls before his rescue', () => {
  const b = battle('I8', 'standard', false, warSeed('ironbloom-08'));
  for (const key of ['gun0', 'gun1', 'gun2', 'wall']) b.strike(key);
  advance(b, 0.25);
  assert.ok(!b.ended);
  const report = fieldReport(b.rt)!;
  assert.equal(report.task, 'Decide Venn’s fate at C2');
  assert.ok(report.actions.some((a) => a.id === 'magazine' && a.available));
  assert.ok(report.actions.some((a) => a.id === 'free-venn'));
  order(b, 'magazine');
  assert.ok(b.get('cab') && !b.ended);
  advance(b, 2.2);
  assert.ok(b.flag('win'));
  assert.equal(b.flag('plan:I8'), 'B');
});

test('I8 May reports the west spotter only when her rescued mill crew takes it out', () => {
  for (const saved of [true, false, undefined]) {
    const flags = saved === undefined ? undefined : { 'dw:result:I5:shelter': saved };
    const b = battle('I8', 'standard', false, warSeed('ironbloom-08'), flags);
    advance(b, 0.25);
    assert.equal(!!b.unit('eye0'), !saved);
    assert.deepEqual(radioCalls(b), saved ? [['B3', 'dw-command-I8-west']] : []);
  }
  const late = battle('I8', 'standard', false, warSeed('ironbloom-08'), { 'dw:result:I5:shelter': true });
  late.strike('eye0');
  advance(late);
  assert.deepEqual(radioCalls(late), []);
});

test('I9 Venn checks in with the reserve battery only if he survived the cab', () => {
  for (const saved of [true, false, undefined]) {
    const flags = saved === undefined ? undefined : { 'dw:result:I8:venn': saved };
    const b = battle('I9', 'standard', false, warSeed('ironbloom-09'), flags);
    advance(b, 0.25);
    const guns = b.units.filter((u) => u.team === 0 && u.type === 'siege' && b.cell(u) === 'B1');
    assert.equal(guns.length, saved ? 2 : 0);
    assert.equal(!!b.get('breach'), saved !== false);
    assert.deepEqual(radioCalls(b), saved ? [['B1', 'dw-command-I9']] : []);
  }
});

test('Second Shift needs pursuit after both drops. Crosswind cannot win it for a parked column.', () => {
  const b = battle('I7', 'hard', false, warSeed('ironbloom-07'), undefined, true);
  advance(b, 1);
  b.send(
    b.units.filter((u) => u.team === 0 && isArmyUnit(u, b.sim.gameMode)).map((u) => u.id),
    b.get('kiln1')!,
    true
  );
  advance(b, 96);
  assert.ok(!b.ended);
  assert.ok(b.flag('once:drop:D4') && b.flag('once:drop:B4'));
  assert.ok(b.flag('once:withdraw'));
  assert.ok(b.unit('barge'));
  assert.equal(b.cell(b.unit('barge')!), 'D1');
  const pin = fieldReport(b.rt)!.pins.find((p) => p.urgent && p.cell === 'D1');
  assert.ok(pin);
  if (!b.visible(b.unit('barge')!)) {
    assert.equal(pin.x, undefined);
    assert.equal(pin.z, undefined);
    assert.match(fieldReport(b.rt)!.threat, /Gate 47 to D1/);
  }
}, 20_000);

test('G4 at the weighbridge distinguishes the decoy only with a live observer', () => {
  for (const dark of [false, true]) {
    const b = battle('G4', 'standard', false, warSeed('glassbone-04'));
    advance(b, 0.4);
    if (dark) order(b, 'dark');
    order(b, 'twin');
    advance(b, 10);
    assert.equal(!!b.flag('seen:twin'), !dark);
    assert.ok(b.flag('crossing:twin'));
    for (const key of ['westGun', 'eastGun']) assert.equal(b.flag('shot:' + key), dark ? 'twin' : undefined);
    if (dark) {
      const report = fieldReport(b.rt)!;
      assert.ok(!report.actions.some((a) => a.id === 'dark'));
      assert.match(report.threat, /took the twin/);
      assert.match(report.metric, /Salvo in [1-9]s/);
    }
    order(b, 'record');
    advance(b, 11);
    if (!dark) assert.equal(b.flag('shot:westGun'), 'car');
    advance(b, 25);
    assert.equal(!!b.flag('win'), dark);
    assert.equal(!!b.flag('lost'), !dark);
  }
});

test('G4 a late blackout cannot fool an observer who already identified the twin', () => {
  const b = battle('G4', 'standard', false, warSeed('glassbone-04'), undefined, true);
  advance(b, 0.4);
  order(b, 'twin');
  advance(b, 10);
  assert.equal(b.flag('seen:twin'), true);
  order(b, 'dark');
  advance(b, 0.2);
  assert.match(fieldReport(b.rt)!.threat, /Twin identified/);
  assert.ok(readFieldLog(b.rt).some((entry) => entry.message.startsWith('Twin identified')));
  order(b, 'record');
  advance(b, 11);
  const report = fieldReport(b.rt)!;
  assert.equal(b.flag('shot:westGun'), 'car');
  assert.equal(report.threat, 'Battery tracking the record.');
  assert.ok(report.metric.endsWith('Salvo in ' + Math.ceil(b.n('clock:wind:westGun')) + 's'));
  b.strike('westGun');
  b.strike('eastGun');
  advance(b);
  assert.match(fieldReport(b.rt)!.metric, /Guns clear/);
  assert.doesNotMatch(fieldReport(b.rt)!.threat, /tracking|identified/);
});

test('a surviving twin can come back for the black car even after the yard is lost', () => {
  const b = battle('G4');
  advance(b, 1);
  b.strike('westGun');
  b.strike('eastGun');
  order(b, 'twin');
  advance(b, 8);
  b.strike('engine');
  b.strike('second');
  b.strike('archive');
  advance(b, 15);
  assert.equal(b.flag('hitched'), true);
  assert.equal(!!b.flag('lost'), false);
  order(b, 'record');
  advance(b, 45);
  assert.equal(b.flag('win'), true);
});

test('A9 loses an attached flagship before either coupler breaks. Only the emergency clamp can free the transports.', () => {
  for (const late of [true, false]) {
    const b = battle('A9');
    advance(b, 0.5);
    if (!late) b.strike('flagship');
    b.strike('coupler1');
    b.strike('coupler2');
    advance(b);
    if (late) b.strike('flagship');
    advance(b);
    assert.equal(!!b.flag('detached'), late);
    if (!late) {
      assert.ok(fieldReport(b.rt)!.pins.some((p) => p.label === 'Ballast ramp'));
      b.seize('pad');
      advance(b);
      assert.equal(b.flag('ballast'), true);
    }
    assert.ok(!fieldReport(b.rt)!.threat.includes('Emergency clamp'));
  }
});

test('A9 a live gun feed is required to range the shore, including after an EMP', () => {
  const b = battle('A9');
  advance(b, 0.5);
  const feed = b.building('feed')!;
  const before = b.n('clock:rail:coast');
  assert.ok(before > 0);
  feed.empTimer = 2;
  advance(b, 1);
  assert.equal(b.n('clock:rail:coast'), before);
  b.seize('feed');
  advance(b, 2);
  assert.equal(b.n('clock:rail:coast'), before);
});

test('older impacts, an occupied foundation, corrosion and a fresh shell shield survive a checkpoint and guest sync', () => {
  const b = battle('C7');
  const target = b.building('west')!;
  advance(b, 0.25);
  b.sim.createCrater(target.x, target.z, 4, 0.8);
  for (let i = 0; i < 255; i++) b.sim.createCrater(103.295, 101.252, 2.52, 0.35);
  assert.equal(b.sim._craterHistory?.length, 240);
  target.corrosionStacks = 2;
  target.corrosionTimer = 4.45;
  const unit = force(b)[0];
  b.sim.caches.grantOvershield(unit, 123, 2);
  const saved = battle('C7'),
    guest = battle('C7', 'standard', true);
  assert.ok(saved.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  const packet = decodeBinarySnapshot(encodeBinarySnapshot(b.sim.packNetSnapshot(0))!)!;
  assert.ok(guest.sim.applyNetSnapshot(packet));
  for (const copy of [saved, guest]) {
    assert.deepEqual(copy.sim.map.craterDepth, b.sim.map.craterDepth);
    assert.deepEqual(copy.sim.map.cornerHeights, b.sim.map.cornerHeights);
    const structure = copy.sim.buildingById.get(target.id);
    assert.equal(structure?.corrosionStacks, 2);
    assert.ok(Math.abs((structure?.corrosionTimer ?? 0) - 4.45) < 0.0001);
    assert.equal(copy.sim.unitById.get(unit.id)?.overshieldTimer, 2);
  }
  for (const copy of [b, saved]) {
    advance(copy, 2.1);
    assert.equal(copy.sim.unitById.get(unit.id)?.overshield, 0);
    assert.ok(copy.sim.buildingById.get(target.id)!.corrosionTimer! < 2.4);
  }
});

test('Four Bridges fires from the captured mill, then destroys E5 on impact even across a save', () => {
  const b = battle('I5', 'standard', false, warSeed('ironbloom-05'));
  b.seize('mill');
  const gun = b.get('mill')!;
  for (const defender of b.enemy(gun, 25)) b.strike(defender);
  advance(b, 0.1);
  const command = fieldReport(b.rt)?.actions.find((a) => a.id === 'bombard');
  assert.equal(command?.cell, 'D3');
  assert.equal(command?.target, 'E5');
  assert.ok(command?.available);
  const target = b.get('landing')!;
  const hp = target.hp;
  order(b, 'bombard');
  assert.ok(b.sim.effects.some((fx) => fx.type === 'muzzle' && Math.hypot(fx.x - gun.x, fx.z - gun.z) < 2));
  assert.equal(b.sim.executeNetCommand(0, 'campaign_field_order', { order: 'bombard' }), false);
  advance(b, 1.5);
  const [shell] = JSON.parse(String(b.flag('visuals')));
  assert.equal(shell.kind, 'shell');
  assert.equal(shell.x, gun.x);
  assert.equal(shell.tz, target.z);
  assert.ok(Math.abs(shell.progress - 0.5) < 0.001);
  assert.ok(!b.ended && b.visible(target));
  assert.equal(target.hp, hp);
  const save = JSON.parse(JSON.stringify(b.sim.serializeState()));
  const copy = battle('I5', 'standard', false, warSeed('ironbloom-05'));
  assert.ok(copy.sim.restoreState(save));
  const guest = battle('I5', 'standard', true, warSeed('ironbloom-05'));
  const packet = encodeBinarySnapshot(b.sim.packNetSnapshot(0));
  assert.ok(packet);
  const snap = decodeBinarySnapshot(packet);
  assert.ok(snap && guest.sim.applyNetSnapshot(snap));
  assert.equal(guest.flag('rounds'), b.flag('rounds'));
  assert.equal(guest.flag('fireView'), b.flag('fireView'));
  for (const field of [b, copy]) {
    advance(field, 1.4);
    assert.equal(field.get('landing')?.hp, hp);
    assert.ok(!field.ended);
    advance(field, 0.2);
    assert.ok(!field.get('landing'));
    assert.ok(field.flag('win'));
    assert.equal(field.flag('rounds'), '');
    assert.ok(
      field.sim.effects.some((fx) => fx.type === 'explosion' && Math.hypot(fx.x - target.x, fx.z - target.z) < 1)
    );
    assert.ok(field.visible(target));
  }
});
