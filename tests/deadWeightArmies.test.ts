import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { OPERATIONS } from '../src/game/campaign/deadWeight/book.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import {
  callWarReserve,
  deployWarEnemies,
  orderWarGroup,
  stepWarEnemies,
  warHeat,
} from '../src/game/sim/operations/warEnemy/index.js';
import { startingGroups } from '../src/game/sim/operations/warEnemy/forces.js';
import { warFronts } from '../src/game/sim/operations/warEnemy/orders.js';
import { loadArmy, members, type Command } from '../src/game/sim/operations/warEnemy/state.js';
import { scout } from '../src/game/sim/operations/warEnemy/intel.js';
import { direct } from '../src/game/sim/operations/warEnemy/command.js';
import { huntHeat } from '../src/game/sim/operations/warEnemy/heat.js';
import { maintainBase } from '../src/game/sim/operations/warEnemy/supply.js';
import { recoverWreck } from '../src/game/sim/operations/warEnemy/tactics.js';
import { stealTheFactory } from '../src/game/sim/operations/war/scrap/migration.js';
import { advance, battle } from './deadWeightArmiesSupport.js';

function commander(b: ReturnType<typeof battle>, team = 1): Command {
  const { sim, op } = b;
  return {
    sim,
    op,
    team,
    front: warFronts(op)[team - 1],
    now: b.now,
    sites: b.sites,
    state: loadArmy(sim, team)!,
    visible: [],
  };
}

test('all 45 deployments are real hostile armies with distinct formations and working field bases', () => {
  let armies = 0;
  for (const op of OPERATIONS) {
    const b = battle(op.code);
    const { sim } = b;
    const ids = new Set<number>();
    const initial = [sim.units.length, sim.buildings.length];
    deployWarEnemies(sim, op);
    assert.deepEqual([sim.units.length, sim.buildings.length], initial, 'deployment must be idempotent');
    for (const [i, front] of warFronts(op).entries()) {
      armies++;
      const team = i + 1;
      const ts = sim.teams[team];
      const state = loadArmy(sim, team)!;
      assert.equal(ts.faction, front.faction);
      for (let j = 0; j < team; j++) assert.ok(sim.isEnemyTeam(j, team), op.code + ' truce');
      assert.equal(!!state.works, front.production);
      if (front.production) {
        assert.notEqual(op.mode, 'Detachment');
        assert.equal(sim.buildingById.get(state.works)?.type, 'factory');
        assert.equal(sim.buildingById.get(state.yard)?.type, 'yard');
        assert.ok(ts.credits > 0 && ts.alloy > 0 && !ts.lowPower, op.code + ' underpowered camp');
        for (const type of ['harvester', 'salvager'])
          assert.ok(sim.units.some((u) => u.type === type && u.team === team));
      }
      for (const [j, group] of startingGroups(op, front).entries()) {
        const deployed = members(sim, team, state.columns[j]);
        assert.deepEqual(
          deployed.map((u) => u.type),
          group.troops
        );
        for (const unit of deployed) {
          assert.ok(!ids.has(unit.id));
          ids.add(unit.id);
          assert.ok(!b.sites.some((s) => s.kind === 'unit' && s.id === unit.id));
          assert.ok(
            sim.pathfinder.isWorldWalkable(unit.x, unit.z, { teamId: team, teamAlliance: sim._getAlliance(team) }),
            op.code + ' stranded ' + unit.type
          );
        }
      }
    }
  }
  assert.equal(OPERATIONS.length, 45);
  assert.equal(armies, 66);
}, 60000);

test('I1 holds fire through the range shot, then commits a single interruptible reserve', () => {
  const b = battle('I1');
  const { sim } = b;
  advance(b, 6);
  assert.equal(b.flag('engaged'), undefined);
  assert.equal(b.flag('army:time'), undefined);
  b.strike('lead');
  advance(b, 2);
  assert.equal(b.flag('engaged'), true);
  assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'skimmer').length, 0);
  advance(b, 2);
  assert.equal(sim.units.filter((u) => u.team === 1 && u.type === 'skimmer').length, 2);
  assert.equal(callWarReserve(sim, 1, 'D4'), false);
  const wiped = battle('I1');
  wiped.strike('lead');
  wiped.strike('rear');
  advance(wiped, 5);
  assert.equal(wiped.flag('win'), true);
  assert.ok(!loadArmy(wiped.sim, 1)?.reserveUsed);
});

test('production consumes real funds, fields a paid vehicle, and stays gone after losing the only garage', () => {
  const b = battle('I2');
  const { sim } = b,
    ts = sim.teams[1];
  const works = b.building('garage')!;
  assert.equal(works.id, loadArmy(sim, 1)?.works);
  assert.equal(sim.buildings.filter((s) => s.type === 'factory' && s.team === 1).length, 1);
  const opening = sim.nextEntityId;
  const credits = ts.credits;
  stepWarEnemies(sim, b.op, 30);
  assert.ok(ts.credits < credits);
  assert.equal(ts.queues.vehicle[0]?.type, 'scout');
  advance(b, 11);
  const scout = sim.units.find((u) => u.id >= opening && u.team === 1 && u.type === 'scout')!;
  assert.ok(scout);
  assert.ok(loadArmy(sim, 1)?.columns.some((g) => g.ids.includes(scout.id)));
  advance(b, 3);
  assert.equal(ts.queues.vehicle.length, 1);
  const spent = loadArmy(sim, 1)!.purchase;
  b.strike(works);
  stepWarEnemies(sim, b.op, 1);
  assert.equal(ts.queues.vehicle.length, 0);
  assert.equal(loadArmy(sim, 1)?.stopped, true);
  stepWarEnemies(sim, b.op, 90);
  assert.equal(loadArmy(sim, 1)?.purchase, spent);
});

test('a poor or disabled field base cannot buy troops, even on Hard', () => {
  const b = battle('I2', 'hard');
  const ts = b.sim.teams[1];
  ts.credits = ts.alloy = 0;
  stepWarEnemies(b.sim, b.op, 45);
  assert.equal(loadArmy(b.sim, 1)?.purchase, 0);
  ts.credits = 2000;
  ts.alloy = 800;
  b.building('garage')!.poweredOff = true;
  stepWarEnemies(b.sim, b.op, 15);
  assert.equal(ts.queues.vehicle.length, 0);
  b.building('garage')!.poweredOff = false;
  stepWarEnemies(b.sim, b.op, 1);
  assert.ok(ts.queues.vehicle.length);
  b.set('halt:1', true);
  stepWarEnemies(b.sim, b.op, 0.05);
  assert.equal(ts.queues.vehicle.length, 0);
});

test('difficulty separates troop commitments without changing the starting hulls', () => {
  const levels = (['gentle', 'standard', 'hard'] as const).map((difficulty) => {
    const b = battle('C7', difficulty);
    const state = loadArmy(b.sim, 2)!;
    const line = state.columns.find((g) => g.role === 'line')!;
    return { at: line.ready, hulls: members(b.sim, 2, line).map((u) => [u.type, u.hp, u.maxHp]) };
  });
  assert.ok(levels[0].at > levels[1].at && levels[1].at > levels[2].at);
  assert.deepEqual(levels[0].hulls, levels[2].hulls);
});

test('C9 starts a four-way firefight with 47 bodies, two factories and two finite raiders', () => {
  const b = battle('C9');
  const { sim } = b;
  assert.deepEqual(
    [1, 2, 3, 4].map((t) => loadArmy(sim, t)!.columns.flatMap((c) => c.ids).length),
    [14, 16, 8, 9]
  );
  let rivalFire = false;
  for (let i = 0; i < 20; i++) {
    advance(b, 0.5);
    for (const u of sim.units) {
      if (!u.team || !u.attackTargetId) continue;
      const target = sim.findEntityById(u.attackTargetId);
      if (target?.team && target.team !== u.team) rivalFire = true;
    }
  }
  assert.ok(rivalFire);
  advance(b, 23);
  assert.deepEqual(
    [1, 2, 3, 4].map((t) => loadArmy(sim, t)!.purchase > 0),
    [true, true, false, false]
  );
}, 20000);

test('a general counterattack leaves the Core carrier and recovery crew free until both are released', () => {
  const b = battle('C9');
  orderWarGroup(b.sim, 1, 'A5', 'attack');
  const command = commander(b);
  const line = command.state.columns.find((c) => c.ids.length > 2)!;
  const [runner, carrier, sentry] = members(b.sim, 1, line);
  b.set('recovery:1', runner.id);
  carrier.hasRelicId = b.n('original');
  b.send([runner.id, carrier.id], 'C1');
  const goal = structuredClone(runner.moveGoal);
  const delivery = structuredClone(carrier.moveGoal);
  direct(command, line);
  assert.deepEqual(runner.moveGoal, goal);
  assert.deepEqual(carrier.moveGoal, delivery);
  assert.ok(sentry.moveGoal);
  b.set('recovery:1', 0);
  carrier.hasRelicId = null;
  orderWarGroup(b.sim, 1, 'B4', 'attack');
  const released = commander(b);
  direct(
    released,
    released.state.columns.find((c) => c.ids.includes(carrier.id))!
  );
  assert.notDeepEqual(runner.moveGoal, goal);
  assert.notDeepEqual(carrier.moveGoal, delivery);
});

test('scouting respects each hostile seat, including concealed targets and hidden building changes', () => {
  const b = battle('C9');
  const c = commander(b);
  const asset = b.sim.buildingById.get(loadArmy(b.sim, 2)!.works)!;
  const victim = b.sim.units.find((u) => u.team === 2 && u.type === 'tank')!;
  const fog = b.sim.teamFogs[1];
  fog.grid.fill(0);
  scout(c);
  assert.equal(c.visible.length, 0);
  assert.equal(c.state.reports.length, 0);
  victim.concealed = true;
  fog.grid.fill(2);
  scout(c);
  assert.ok(c.visible.includes(asset) && !c.visible.includes(victim));
  const original = c.state.reports.find((r) => r.id === asset.id)!;
  victim.exposedTimer = 2;
  scout(c);
  assert.ok(c.visible.includes(victim));
  fog.grid.fill(1);
  asset.packing = true;
  scout(c);
  assert.equal(c.state.reports.find((r) => r.id === asset.id)?.heat, original.heat);
  assert.equal(c.visible.length, 0);
  b.strike(asset);
  scout(c);
  assert.ok(
    c.state.reports.some((r) => r.id === asset.id),
    'a hidden loss cannot update a scouting report'
  );
  fog.grid.fill(2);
  scout(c);
  assert.ok(!c.state.reports.some((r) => r.id === asset.id));
});

test('R5 follows the hottest reachable signal and forgets a branch when the live roots are cut', () => {
  const b = battle('R5');
  const { sim } = b,
    garage = b.building('garage')!;
  const c = commander(b),
    pack = c.state.columns[0];
  const units = members(sim, 1, pack);
  garage.packing = true;
  assert.equal(warHeat(garage, sim), 0);
  garage.packing = false;
  assert.equal(warHeat(garage, sim), sim.teams[0].queues.vehicle.length ? 3 : 1);
  const power = b.buildings.find((v) => v.team === 0 && v.type === 'power')!;
  assert.equal(warHeat(power, sim), 2);
  b.set('heater', true);
  sim.teamFogs[0].grid.fill(0);
  const next = huntHeat(c, pack, units);
  assert.deepEqual(next, b.at('A4'));
  assert.equal(b.flag('heat:target') || '', '');
  sim.teamFogs[0].grid.fill(2);
  for (const u of units) u.concealed = true;
  huntHeat(c, pack, units);
  assert.equal(b.flag('heat:target') || '', '', 'the player cannot see the intentions of a concealed pack');
  units[0].exposedTimer = 2;
  huntHeat(c, pack, units);
  assert.equal(b.flag('heat:target'), 'E3');
  const veins = JSON.parse(String(b.flag('veins'))) as Array<{ a: string; b: string; taps: number[] }>;
  const broken = veins.find((v) => v.a === 'A5' && v.b === 'A4')!;
  assert.ok(broken.taps.length);
  sim.crystalSim.roots[broken.taps[0]] = 0;
  assert.equal(huntHeat(c, pack, units), undefined);
});

test('R5 raid waits until Glassbone sees the relocated garage, even when Chitin has already found it', () => {
  const b = battle('R5', 'hard');
  const garage = b.post('garage', 'C2', 'Rolling Garage', 0, 'factory', 'support');
  const glass = b.sim.teamFogs[2];
  b.sim.teamFogs[1].grid.fill(2);
  glass.grid.fill(1);
  const orders = loadArmy(b.sim, 2)!.columns;
  stealTheFactory.step(b);
  assert.equal(b.flag('once:redeploy'), undefined);
  assert.deepEqual(loadArmy(b.sim, 2)!.columns, orders);
  glass.grid[garage.tz * b.sim.map.size + garage.tx] = 2;
  stealTheFactory.step(b);
  assert.equal(b.flag('once:redeploy'), true);
  for (const column of loadArmy(b.sim, 2)!.columns) {
    assert.equal(column.diverted, 'attack');
    assert.deepEqual(column.route, [b.cell(garage)]);
  }
});

test('a captured gun cannot serve as a friendly fallback for a packing Rustborn yard', () => {
  const b = battle('I2');
  const c = commander(b);
  c.now = 130;
  b.sim.teams[1].credits = b.sim.teams[1].alloy = 0;
  b.seize('gun1');
  b.seize('gun2');
  b.sim.teamFogs[1].grid.fill(0);
  maintainBase(c);
  assert.equal(c.state.relocate, undefined);
  b.seize('gun2', 1);
  maintainBase(c);
  assert.deepEqual(c.state.relocate, b.at('D2'));
});

test('an unseen tow cannot steer a rival away from visible scrap or duplicate its physical hook', () => {
  const b = battle('I3');
  const c = commander(b);
  const rig = b.units.find((u) => u.team === 1 && u.type === 'towrig')!;
  const rival = b.spawn(0, 'A1', ['towrig'])[0];
  const fog = b.sim.teamFogs[1];
  fog.grid.fill(0);
  b.sim._pushWreckage(rig.x + 11, rig.z);
  const wreck = b.sim.wreckage.at(-1)!;
  const tile = b.sim.map.worldToTile(wreck.x, wreck.z);
  rival.towingTargetKind = 'wreck';
  rival.towingTargetId = wreck.id;
  scout(c);
  assert.equal(recoverWreck(c, rig), false);
  fog.grid[tile.tz * b.sim.map.size + tile.tx] = 2;
  scout(c);
  assert.ok(!c.visible.includes(rival));
  assert.equal(recoverWreck(c, rig), true);
  assert.ok(rig.moveGoal);
  rig.x = wreck.x;
  assert.equal(recoverWreck(c, rig), true);
  assert.notEqual(rig.towingTargetId, wreck.id);
  fog.grid.fill(2);
  scout(c);
  assert.ok(c.visible.includes(rival));
  assert.equal(recoverWreck(c, rig), false);
});

test('orders and economic state round-trip in raw saves and binary guest snapshots', () => {
  const b = battle('C7');
  const { sim } = b;
  advance(b, 2);
  orderWarGroup(sim, 2, 'C4', 'withdraw');
  const saved = JSON.stringify(sim.serializeState());
  const restored = battle('C7').sim;
  assert.ok(restored.restoreState(JSON.parse(saved)));
  const guest = battle('C7', 'standard', true).sim;
  const network = decodeBinarySnapshot(encodeBinarySnapshot(sim.packNetSnapshot(0))!)!;
  assert.ok(guest.applyNetSnapshot(network));
  for (const remote of [restored, guest]) {
    for (const i of [1, 2]) {
      assert.deepEqual(loadArmy(remote, i), loadArmy(sim, i));
      assert.equal(remote.teams[i].faction, sim.teams[i].faction);
    }
  }
  const before = loadArmy(guest, 2);
  stepWarEnemies(guest, b.op, 17);
  assert.deepEqual(loadArmy(guest, 2), before);
});
