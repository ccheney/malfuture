import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { readFieldLog } from '../src/game/campaign/deadWeight/dispatchLog.js';
import { fieldReport } from '../src/game/campaign/deadWeight/fieldOrders.js';
import { warSeed } from '../src/game/campaign/deadWeight/scenario.js';
import { SIM_DT } from '../src/game/config.js';
import type { SimUnitState } from '../src/game/simulation.js';
import { spawnScrapCrate, type FactionMechanicsSimLike } from '../src/game/sim/factionMechanics.js';
import { Battle, distance, type Cell } from '../src/game/sim/operations/war/battle.js';
import { friendly, works } from '../src/game/sim/operations/war/scrap/equipment.js';
import { trailer } from '../src/game/sim/operations/war/scrap/workshop.js';
import { scrap } from '../src/game/sim/operations/war/scrap/index.js';
import { stepWarEnemies, warHeat } from '../src/game/sim/operations/warEnemy/index.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { workshopSelection } from '../src/ui/warWorkshopSelection.js';
import { advance, battle, order, runTrial } from './deadWeightArmiesSupport.js';

function start(code: string) {
  const b = battle(code);
  advance(b, 0.2);
  return b;
}
// Exercise short, specific battlefield situations without depending on the
// army pilot's attack timing. The full campaigns also have two live pilots.
function tick(b: Battle, dt = SIM_DT) {
  const view = new Battle(b.sim, b.op, dt);
  scrap[b.op.code].step(view);
  view.finish();
}
function send(b: Battle, type: string, cell: Cell, index = 0) {
  const actor = friendly(b, type)[index];
  assert.ok(actor, type);
  Object.assign(actor, b.at(cell));
  return actor;
}
function can(b: Battle, order: string) {
  return !!fieldReport(b.rt)?.actions.some((a) => a.id === order && a.available);
}
function calls(b: Battle) {
  return readFieldLog(b.rt)
    .filter((entry) => entry.voice)
    .map((entry) => [entry.voice, entry.cell]);
}
function victory(b: Battle, plan: 'A' | 'B') {
  assert.equal(b.flag('lost'), undefined);
  assert.equal(b.flag('win'), true, b.op.code);
  assert.equal(b.past(b.op.code), plan);
}

test('R1 an attack move kills the forward escort without ordering demolition. The surviving driver bypasses D2.', () => {
  let countdown = '';
  const b = runTrial('R1', {
    timeout: 90,
    orders(b, t) {
      if (!b.flag('detour')) countdown = fieldReport(b.rt)?.threat ?? '';
      if (t === 1)
        b.send(
          b.units.filter((u) => u.team === 0).map((u) => u.id),
          b.get('bridge')!,
          true
        );
    },
  });
  assert.ok(b.get('bridge') && !b.get('armor'));
  assert.equal(b.flag('detour'), true);
  assert.equal(countdown, 'Convoy departs in 1s');
  assert.ok(!b.flag('scuttled') && !can(b, 'cut-east'));
  assert.equal(b.flag('lost'), true);
  assert.match(String(b.flag('reason')), /escaped the gulch/);
}, 20000);

test('R1. Bait fixes the impact before the Technical moves. A truck can block the road, or the bridge can fall.', () => {
  const a = start('R1');
  const scout = send(a, 'scout', 'D3');
  send(a, 'towrig', 'D3');
  tick(a, 4);
  tick(a);
  assert.ok(a.flag('baited'));
  assert.deepEqual(calls(a), [['dw-command-R1', 'D3']]);
  const aim = a.n('paint:x');
  send(a, 'scout', 'B3');
  assert.notEqual(aim, scout.x);
  assert.ok(can(a, 'hook-tail'));
  order(a, 'hook-tail');
  assert.ok(!a.unit('tail'));
  assert.ok(a.flag('blocked'));
  assert.equal(a.n('paint:x'), aim);
  for (const u of a.units) if (u.team !== 0 && u.hp > 0) a.strike(u);
  a.strike(friendly(a, 'towrig')[0]);
  send(a, 'tank', 'D4');
  tick(a, 7);
  victory(a, 'A');
  assert.equal(a.unit('captured')?.team, 0);
  const b = start('R1');
  send(b, 'scout', 'D2');
  tick(b);
  order(b, 'cut-east');
  assert.ok(b.get('bridge') && !can(b, 'cut-east'));
  advance(b, 1.1);
  assert.ok(!b.get('bridge'));
  assert.ok(b.flag('scuttled'));
  for (const u of b.units) if (u.team !== 0 && u.hp > 0) b.strike(u);
  send(b, 'towrig', 'D4');
  tick(b, 3);
  victory(b, 'B');
  const lost = start('R1');
  lost.strike('winch');
  lost.strike(friendly(lost, 'towrig')[0]);
  tick(lost);
  assert.ok(lost.flag('lost'));
});

test('R2. The triple hook adds risk and yield. A snapped cable drops the load. Cargo and smelting progress survive save and network round trips.', () => {
  const b = start('R2');
  b.sim.depositAlloy(0, 500, { silent: true });
  order(b, 'plate');
  assert.equal(b.n('smelted'), 0);
  for (const [cell, load] of [
    ['B2', 122],
    ['D2', 275],
    ['E3', 458],
  ] as const) {
    send(b, 'towrig', cell);
    tick(b);
    order(b, 'link');
    assert.equal(b.n('load'), load);
  }
  assert.ok(b.flag('chained'));
  const sim = b.sim;
  const saved = JSON.parse(JSON.stringify(sim.serializeState()));
  const restored = battle('R2');
  assert.ok(restored.sim.restoreState(saved));
  const guest = battle('R2', 'standard', true);
  assert.ok(guest.sim.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(sim.packNetSnapshot(0))!)!));
  for (const other of [restored, guest]) {
    assert.equal(other.n('load'), 458);
    assert.equal(other.n('loaded'), b.n('loaded'));
    assert.equal(other.n('chain'), 3);
  }
  const before = sim.scrapFields.reduce((total, p) => total + p.amount, 0);
  b.strike(friendly(b, 'towrig')[0]);
  tick(b);
  assert.equal(b.n('load'), 0);
  assert.ok(sim.scrapFields.reduce((total, p) => total + p.amount, 0) >= before + 458);
  const rig = friendly(restored, 'towrig')[0],
    plant = restored.building('smelter')!;
  assert.deepEqual(calls(restored), []);
  Object.assign(rig, { x: plant.x, z: plant.z });
  tick(restored);
  assert.deepEqual(calls(restored), [['dw-command-R2', undefined]]);
  assert.equal(restored.n('load'), 0);
  assert.equal(restored.n('smelted'), 0);
  assert.ok(restored.player.rawScrap >= 458);
  advance(restored, 1);
  const melted = restored.n('smelted');
  assert.ok(melted > 0 && melted < 100);
  restored.player.alloy = 0;
  assert.equal(restored.n('smelted'), melted);
  restored.strike('yard');
  tick(restored);
  assert.ok(restored.flag('lost'));
});

test('R2. Scrap upgrades preserve a fitted Technical across both saves and binary snapshots', () => {
  const b = start('R2');
  b.player.alloy = 70;
  advance(b);
  order(b, 'plate');
  const truck = friendly(b, 'scout').find((u) => u.maxHp === 1100);
  assert.ok(truck);
  const guest = battle('R2', 'standard', true).sim;
  for (const upgraded of [1265, 1430]) {
    const resumed = battle('R2');
    assert.ok(resumed.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
    assert.ok(guest.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(b.sim.packNetSnapshot(0))!)!));
    assert.equal(guest.unitById.get(truck.id)?._baseMaxHp, 1100);
    for (const game of [b, resumed]) {
      const u: SimUnitState = game.sim.unitById.get(truck.id)!;
      spawnScrapCrate(game.sim as unknown as FactionMechanicsSimLike, u.x, u.z);
      advance(game);
      assert.equal(u.maxHp, upgraded);
      assert.equal(u.hp, upgraded);
    }
  }
});

test('R3. A melted die arms the shears. Dredging remains viable after losing the main works and the original die.', () => {
  const a = start('R3');
  send(a, 'towrig', 'B1');
  send(a, 'tank', 'B1');
  tick(a);
  order(a, 'steal-span');
  tick(a, 4);
  assert.ok(a.owns('bridge'));
  assert.equal(a.flag('halt:1'), true);
  const b = start('R3');
  b.strike('shears');
  const guns = works(b, 'turret').length;
  send(b, 'tank', 'B5');
  assert.deepEqual(calls(b), []);
  for (const index of [0, 1, 2]) {
    b.strike('die' + index);
    tick(b);
    assert.deepEqual(calls(b), [['dw-command-R3', undefined]]);
    assert.ok(can(b, 'pour-' + index));
    order(b, 'pour-' + index);
    tick(b, 12);
    assert.equal(works(b, 'turret').length, guns + index + 1);
  }
  victory(b, 'A');
  a.strike('shears');
  a.strike('spare');
  tick(a);
  assert.ok(a.flag('lost'));
});

test('R4. A deployed workshop draws the carrier. A shore-party theft needs physical contact before escape and a real recapture breaks the cable.', () => {
  const b = start('R4');
  b.post('shop', 'A4', 'Garage', 0, 'factory');
  tick(b);
  assert.ok(!b.flag('bait'));
  const initial = b.n('site:garage');
  order(b, 'fold');
  assert.ok(b.building('garage')?.packing);
  advance(b, 4);
  const truck = trailer(b)!;
  assert.ok(truck);
  assert.equal(b.building('garage'), undefined);
  assert.deepEqual(workshopSelection(b.sim, [initial]), [truck.id]);
  order(b, 'unfold');
  const shop = b.building('garage')!;
  assert.ok(shop);
  assert.notEqual(shop.id, initial);
  assert.deepEqual(workshopSelection(b.sim, [truck.id]), [shop.id]);
  assert.equal(trailer(b), undefined);
  assert.ok(b.flag('bait'));
  assert.ok(b.unit('ship')?.overshield);
  for (const u of b.troops(shop, 22)) Object.assign(u, b.at('B2'));
  b.seize('garage', 1);
  tick(b);
  assert.ok(b.flag('stolen'));
  assert.deepEqual(calls(b), [['dw-command-R4', undefined]]);
  assert.equal(b.flag('tethered'), undefined);
  assert.equal(b.flag('clock:escape'), undefined);
  const carrier = b.unit('ship')!;
  Object.assign(carrier, { x: shop.x, z: shop.z });
  tick(b);
  assert.ok(b.flag('tethered'));
  assert.ok(b.n('clock:escape') > 0);
  send(b, 'engineer', b.cell(shop));
  tick(b);
  assert.ok(b.owns('garage'));
  assert.equal(b.flag('stolen'), false);
  b.strike('ship');
  b.strike('cordon');
  tick(b);
  victory(b, 'A');
});

test('R4. Blowing the intake removes its power before production resumes even without a checkpoint', () => {
  const b = start('R4');
  const intake = b.building('intake')!;
  const enemy = b.sim.teams[intake.team];
  const power = enemy.powerProduced;
  b.strike(intake);
  b.finish();
  assert.ok(!b.sim.buildingById.has(intake.id));
  assert.ok(enemy.powerProduced < power);
  const restored = battle('R4');
  assert.ok(restored.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  assert.equal(restored.sim.teams[intake.team].powerProduced, enemy.powerProduced);
});

test('R5. Sunday calls the diversion once, only after the pack following the heater is spotted.', () => {
  const b = start('R5');
  order(b, 'broadcast-heat');
  const observe = (dt = 0.5) => {
    stepWarEnemies(b.sim, b.op, dt);
    tick(b);
    return calls(b);
  };
  const fog = b.sim.teamFogs[0];
  const pack = b.units.filter((u) => u.team === 1);
  fog.grid.fill(0);
  assert.deepEqual(observe(23), []); // First pack has received its orders.
  fog.grid.fill(2);
  for (const unit of pack) unit.concealed = true;
  assert.deepEqual(observe(), []);
  const spotPack = () => {
    fog.grid.fill(2);
    pack[0].exposedTimer = 2;
    assert.deepEqual(observe(), [['dw-command-R5', 'E3']]);
    assert.equal(b.flag('heat:target'), 'E3');
  };
  spotPack();
  advance(b, 7); // Outlast the log's six-second duplicate filter.
  spotPack();
});

test('R5. Cold trailers retain an actual production job. Heat can instead draw a hostile pack to a battery-powered replacement shop.', () => {
  const a = start('R5');
  const initial = a.building('garage')!;
  assert.equal(warHeat(initial, a.sim), 3);
  const job = a.player.queues.vehicle[0]!;
  assert.equal(job.type, 'tank');
  assert.ok(job.progress > job.buildTime * 0.5);
  order(a, 'fold');
  assert.equal(warHeat(initial, a.sim), 0);
  advance(a, 4);
  assert.ok(trailer(a));
  assert.ok(!a.building('garage'));
  assert.equal(a.player.queues.vehicle[0]?.type, 'tank');
  order(a, 'unfold');
  assert.ok(a.owns('garage'));
  assert.equal(a.flag('unfolded'), 1);
  for (const key of ['barricade', 'bank', 'clamp']) a.strike(key);
  tick(a);
  victory(a, 'A');
  assert.equal(a.past('R5', 'garage'), true);
  const b = start('R5');
  order(b, 'broadcast-heat');
  assert.equal(b.flag('heater'), true);
  const rig = send(b, 'towrig', 'E3');
  assert.ok(distance(rig, b.get('ridge')!) < 19);
  tick(b);
  order(b, 'take-factory');
  assert.ok(b.owns('ridge'));
  assert.equal(b.flag('heater'), false);
  b.strike('yard');
  b.strike('garage');
  const tanks = friendly(b, 'tank').length;
  tick(b);
  order(b, 'battery');
  tick(b, 5);
  assert.equal(friendly(b, 'tank').length, tanks + 1);
  tick(b, 5);
  assert.equal(friendly(b, 'tank').length, tanks + 1);
  assert.ok(!can(b, 'battery'));
  b.strike('ridge');
  for (const key of ['barricade', 'bank', 'clamp']) b.strike(key);
  tick(b);
  victory(b, 'B');
  assert.equal(b.past('R5', 'garage'), false);
});

test('R5. The last engineer can take the ridge battery and rebuild a fighting force.', () => {
  const b = start('R5');
  const engineer = b.spawn(0, 'E3', ['engineer'])[0]!;
  const ridge = b.building('ridge')!;
  engineer.x = ridge.x - 4;
  engineer.z = ridge.z;
  for (const actor of [...b.units, ...b.buildings]) if (actor.team === 0 && actor !== engineer) b.strike(actor);
  advance(b, 0.15);
  assert.ok(!b.flag('lost'));
  assert.ok(can(b, 'take-factory'));
  order(b, 'take-factory');
  assert.ok(b.owns('ridge'));
  tick(b);
  order(b, 'battery');
  tick(b, 5);
  assert.equal(friendly(b, 'tank').length, 1);

  b.strike(engineer);
  b.strike('ridge');
  b.strike(friendly(b, 'tank')[0]);
  tick(b);
  assert.equal(b.flag('lost'), true);
});

test('R4–5. Selection follows only the local Garage through both conversions, never another command, a replacement or a captured shop.', () => {
  const b = start('R5');
  const garage = b.building('garage')!.id;
  const yard = works(b, 'yard')[0].id;
  const selected = [garage, yard];
  order(b, 'fold');
  assert.equal(workshopSelection(b.sim, selected), selected);
  advance(b, 4);
  const truck = trailer(b)!.id;
  const moving = workshopSelection(b.sim, selected);
  assert.deepEqual(moving, [truck, yard]);
  assert.deepEqual(selected, [garage, yard]);
  assert.deepEqual(workshopSelection(b.sim, []), []);
  assert.deepEqual(workshopSelection(b.sim, [yard]), [yard]);
  const before = b.sim.localTeam;
  b.sim.localTeam = -1;
  assert.equal(workshopSelection(b.sim, selected), selected);
  b.sim.localTeam = before;
  order(b, 'unfold');
  const deployed = b.building('garage')!.id;
  assert.deepEqual(workshopSelection(b.sim, moving), [deployed, yard]);
  assert.deepEqual(workshopSelection(b.sim, selected), [deployed, yard]);
  const restored = battle('R5');
  assert.ok(restored.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  const guest = battle('R5', 'standard', true);
  assert.ok(guest.sim.applyNetSnapshot(decodeBinarySnapshot(encodeBinarySnapshot(b.sim.packNetSnapshot(0))!)!));
  for (const other of [restored, guest]) {
    assert.equal(other.n('workshop:' + garage), truck);
    assert.equal(other.n('workshop:' + truck), deployed);
  }
  b.seize('garage', 2);
  assert.deepEqual(workshopSelection(b.sim, moving), [yard]);
  const other = start('A5');
  other.set('workshop:' + garage, deployed);
  assert.equal(workshopSelection(other.sim, selected), selected);
});

test('R6. A direct barrage is swallowed. Splitting the battery opens both layers of Aegis. Spotter damage later cannot take away a successful feint.', () => {
  const b = start('R6');
  const port = b.building('port')!;
  b.spawn(0, 'B1', ['siege']);
  send(b, 'siege', 'C1');
  send(b, 'siege', 'B1', 1);
  tick(b);
  const initial = port.hp;
  order(b, 'salvo');
  advance(b, 2.4);
  assert.equal(port.hp, initial);
  tick(b, 7);
  order(b, 'split');
  assert.deepEqual(calls(b), [['dw-command-R6', 'C1']]);
  assert.equal(port.shieldHp, 0);
  assert.ok(can(b, 'salvo'));
  order(b, 'salvo');
  assert.equal(port.hp, initial);
  advance(b, 2.4);
  assert.ok(port.hp < initial - 1600);
  b.strike('power');
  b.strike('port');
  b.seize('cradle');
  tick(b);
  victory(b, 'A');
  const alternate = start('R6');
  send(alternate, 'scout', 'D2');
  tick(alternate);
  order(alternate, 'short');
  assert.ok(alternate.flag('blind'));
  alternate.strike('port');
  alternate.seize('cradle');
  tick(alternate);
  victory(alternate, 'B');
});

test('R7. The theft call waits for the tow and never tracks the fleeing truck through fog.', () => {
  const b = start('R7');
  const lock = b.building('case')!;
  const thief = b.enemy('E2', 30).find((u) => !u.flying)!;
  Object.assign(thief, { x: lock.x, z: lock.z });
  tick(b, 9);
  assert.equal(b.n('hold:seize'), 0);
  for (const u of b.troops(lock, 19)) Object.assign(u, b.at('C3'));
  tick(b, 8);
  assert.deepEqual(calls(b), []);
  tick(b, 1);
  const runner = b.unit('runner')!;
  assert.equal(runner.team, thief.team);
  assert.deepEqual(calls(b), [['dw-command-R7', 'A5']]);
  b.sim.teamFogs[0].grid.fill(0);
  Object.assign(runner, b.at('B2'));
  tick(b);
  assert.ok(!fieldReport(b.rt)!.pins.some((pin) => pin.cell === 'B2'));
  assert.deepEqual(calls(b), [['dw-command-R7', 'A5']]);
});

test('R7. The wing survives the opening crosswind and can reach C1 with a single flight order.', () => {
  const b = battle('R7', 'standard', false, warSeed('rustborn-07'), undefined, true);
  b.spawn(0, 'B5', ['gunship', 'gunship', 'interceptor']);
  advance(b, 15);
  assert.equal(b.sim.weather.type, 'windstorm');
  const wing = [...friendly(b, 'gunship'), ...friendly(b, 'interceptor')];
  assert.equal(wing.length, 3);
  b.send(
    wing.map((u) => u.id),
    'C1'
  );
  for (let second = 0; second < 45 && !can(b, 'bomb-north'); second++) advance(b, 1);
  assert.ok(can(b, 'bomb-north'));
  order(b, 'bomb-north');
  advance(b, 3);
  assert.equal(b.flag('hit:north'), true);
  assert.ok(b.get('high') && b.get('low'));
}, 20000);

test('R7. Span demolition yields a real gun. The intact crossing lets a gunship commit a single depot strike and survive its own air raid.', () => {
  const a = start('R7');
  send(a, 'tank', 'C2');
  const winch = a.spawn(0, 'C2', ['towrig'])[0];
  tick(a);
  order(a, 'drop-high');
  assert.ok(!a.disabled('high') && !can(a, 'drop-high'));
  advance(a, 1.1);
  assert.ok(a.disabled('high'));
  assert.ok(!can(a, 'bomb-north'));
  assert.ok(winch.hp > 0);
  const guns = works(a, 'turret').length;
  order(a, 'salvage-high');
  assert.equal(works(a, 'turret').length, guns + 1);
  for (const k of ['east', 'north']) a.strike(k);
  tick(a);
  victory(a, 'A');
  const b = start('R7');
  const depot = b.building('north')!;
  assert.ok(!can(b, 'bomb-north'));
  b.spawn(0, 'A5', ['gunship']);
  const ship = send(b, 'gunship', 'C1');
  advance(b, 0.2);
  assert.ok(can(b, 'bomb-north'));
  const startHp = depot.hp;
  order(b, 'bomb-north');
  assert.equal(depot.hp, startHp);
  Object.assign(ship, b.at('A5'));
  tick(b, 3);
  assert.ok(depot.hp < startHp - 1500);
  assert.ok(depot.empTimer > 0);
  tick(b);
  assert.ok(!can(b, 'bomb-north'));
  for (const key of ['east', 'north']) b.strike(key);
  tick(b);
  victory(b, 'B');
});

test('R8. Main-axle repair can survive a War-Rig loss. A real tractor picks up the ram, persists through reload and punches through the gate.', () => {
  const b = start('R8');
  for (const u of b.enemy('C3', 38)) b.strike(u);
  send(b, 'towrig', 'C3');
  send(b, 'tank', 'C3');
  tick(b, 14);
  const ram = b.unit('ram')!;
  assert.ok(ram);
  assert.equal(ram.type, 'leviathan');
  assert.ok(!ram.weapon);
  assert.deepEqual(calls(b), []);
  b.strike(ram);
  tick(b);
  assert.ok(b.flag('loose'));
  assert.deepEqual(calls(b), [['dw-command-R8', undefined]]);
  const tractor = send(b, 'towrig', 'C3');
  tick(b, 5);
  assert.equal(b.unit('ram')!.id, tractor.id);
  const restored = battle('R8');
  assert.ok(restored.sim.restoreState(JSON.parse(JSON.stringify(b.sim.serializeState()))));
  const hauler = restored.unit('ram')!;
  assert.equal(hauler.id, tractor.id);
  advance(b, 7);
  b.strike('ram');
  tick(b);
  assert.ok(b.flag('loose'));
  assert.deepEqual(calls(b), [['dw-command-R8', undefined]]);
  assert.deepEqual(calls(restored), calls(b));
  const door = restored.building('door')!;
  Object.assign(hauler, { x: door.x - 7, z: door.z });
  tick(restored);
  order(restored, 'ram-door');
  tick(restored, 2);
  victory(restored, 'A');
  assert.equal(restored.past('R8', 'carrier'), 'towrig');
  const spare = start('R8');
  spare.strike('chassis');
  order(spare, 'strip');
  tick(spare);
  order(spare, 'strip');
  tick(spare);
  const alloy = spare.player.alloy;
  order(spare, 'buy-ram');
  assert.ok(spare.player.alloy <= alloy - 189);
  tick(spare, 8);
  assert.ok(spare.flag('shopRoute'));
  spare.strike('ram');
  for (const u of friendly(spare, 'towrig')) spare.strike(u);
  // The last two tractors went down within Coil's recovery radius.
  tick(spare);
  assert.ok(!spare.flag('lost'));
  spare.strike(spare.sim.unitById.get(spare.sim.legends.get(0)!.id));
  tick(spare);
  assert.ok(spare.flag('lost'));
});

test('R8. With no Yard, Coil can still restore an escort. Salvaging the last usable wreck prevents the rescue.', () => {
  for (const salvaged of [false, true]) {
    const b = start('R8');
    assert.equal(b.sim.getPopUsage(0).cap, 0);
    b.strike('shop');
    for (const unit of friendly(b, 'towrig')) b.strike(unit);
    advance(b, 0.2);
    const coil = b.sim.legends.get(0)!;
    assert.ok(!b.flag('lost'));
    assert.ok(b.sim.executeNetCommand(0, 'legend', { action: 2 }));
    assert.equal(coil.channel?.kind, 'garage');
    const pile = b.sim.scrapFields.find((f) => f.id === coil.channel?.target)!;
    const alloy = b.player.alloy;
    if (salvaged) pile.amount = 0;
    advance(b, 13);
    assert.equal(friendly(b, 'towrig').length, salvaged ? 0 : 1);
    assert.equal(Boolean(b.flag('lost')), salvaged);
    assert.equal(pile.amount, 0);
    if (!salvaged) assert.ok(b.player.alloy < alloy - 80);
  }
});

test('R8. Packing a paid workshop via the regular inspector pauses the spare chassis and follows the trailer.', () => {
  const b = start('R8');
  b.strike('chassis');
  order(b, 'strip');
  advance(b, 0.2);
  order(b, 'strip');
  advance(b, 0.2);
  order(b, 'buy-ram');
  advance(b, 1);
  const workshop = b.n('site:shop');
  const remaining = b.n('clock:assembly');
  assert.ok(b.sim.executeNetCommand(0, 'packFacility', { buildingId: workshop }));
  advance(b, 5);
  const truck = trailer(b)!;
  assert.deepEqual(workshopSelection(b.sim, [workshop]), [truck.id]);
  assert.equal(b.n('clock:assembly'), remaining);
  assert.ok(!b.flag('lost'));
  assert.ok(b.sim.executeNetCommand(0, 'deployTrailer', { unitId: truck.id }));
  advance(b, 0.2);
  const reassembled = b.n('site:shop');
  assert.notEqual(reassembled, workshop);
  assert.deepEqual(workshopSelection(b.sim, [truck.id]), [reassembled]);
  assert.ok(b.n('clock:assembly') < remaining);
  advance(b, 8);
  assert.ok(b.flag('shopRoute'));
  assert.ok(b.unit('ram'));
});
