import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { coreDelayOffer } from '../src/game/coreDelay.js';
import { PlaybackController, ReplayManager } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import { canDecommissionLeviathan, commandCoreOffer } from '../src/game/sim/commandCore.js';
import { placeNearSpawn } from './helpers.js';
import {
  asReplaySim,
  computeCheckpointHash,
  connectGuestSimulation,
  must,
  relicsOf,
  worldMech,
} from './simBatchHelpers.js';

const options = { mapId: 'rustbasin', seed: 31781, enableAI: false, playerFaction: 'ironbloom' };

function factory(relics = true, owner = 0) {
  const sim = new Simulation({ ...options, mutators: { relics } });
  const team = sim.teams[owner];
  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === owner));
  for (const type of ['power', 'factory', 'factory']) must(placeNearSpawn(sim, owner, type));
  const lab = must(placeNearSpawn(sim, owner, 'tech'));
  const store = relicsOf(sim);
  const bank = (index: number, socket = yard) => {
    const core = must(store.relics[index]);
    Object.assign(core, { socketTeam: owner, socketBuildingId: socket.id, exposed: true, x: socket.x, z: socket.z });
    return core;
  };
  team.credits = 60000;
  team.alloy = 30000;
  return { sim, team, lab, yard, store, bank, order: () => sim.queueProduction(owner, 'vehicle', 'leviathan') };
}

function deploy(sim: Simulation) {
  sim._updateProduction(300);
  return must(sim.units.find((u) => u.type === 'leviathan'));
}

test('one vault Core reserves one job across factories without losing its bonuses or allowing a sacrifice', () => {
  const { sim, team, store, bank, order } = factory();
  const funds = [team.credits, team.alloy];
  assert.equal(order(), false);
  const core = bank(0);
  assert.ok(order());
  assert.equal(team.queues.vehicle[0].commandCoreId, core.id);
  assert.equal(store.getTeamBonuses(0).coreCount, 1);
  assert.equal(order(), false);
  assert.equal(store.sacrificeCore(0, core.id), false);
  Object.assign(worldMech(sim).sacredVictory, { active: true, timeLeft: 120, team: 1 });
  assert.equal(coreDelayOffer(sim, 0, 'sacred')?.payload, null);
  const other = bank(1);
  assert.equal(coreDelayOffer(sim, 0, 'sacred')?.payload?.coreId, other.id);
  assert.ok(order());
  assert.equal(team.queues.vehicle[1].commandCoreId, other.id);
  assert.equal(sim.cancelProduction(0, 'vehicle', 0), true);
  assert.equal(commandCoreOffer(sim, 0).coreId, core.id);
  assert.equal(sim.cancelProduction(0, 'vehicle', 0), true);
  assert.deepEqual([team.credits, team.alloy], funds);
});

test('heist, vault destruction and sale refund only their own reserved job exactly once', () => {
  const { sim, team, lab, yard, store, bank, order } = factory();
  const first = bank(0);
  const second = bank(1, lab);
  const funds = [team.credits, team.alloy];
  assert.ok(order() && order());
  const spy = must(sim.spawnUnit(1, 'engineer', yard.x + 4, yard.z));
  spy.x = yard.x + 4;
  spy.z = yard.z;
  assert.equal(store.infiltrateSocket(spy, yard).length, 1);
  assert.equal(first.carrierId, spy.id);
  assert.deepEqual(
    team.queues.vehicle.map((q) => q.commandCoreId),
    [second.id]
  );
  assert.equal(store.infiltrateSocket(spy, yard).length, 0);
  assert.ok(sim.sellBuilding(0, lab.id));
  assert.ok(team.credits > funds[0]);
  assert.equal(team.alloy, funds[1]);
  assert.equal(team.queues.vehicle.length, 0);
  assert.equal(second.socketBuildingId, null);
  const replacement = must(placeNearSpawn(sim, 0, 'tech'));
  bank(2, replacement);
  const before = team.credits;
  assert.ok(order());
  sim.killBuilding(replacement);
  assert.equal(team.queues.vehicle.length, 0);
  assert.equal(team.credits, before);
});

test('installing a Core breaks Ascendance, keeps full speed and never auto-sockets or drops on command', () => {
  const { sim, team, yard, store, bank, order } = factory();
  store.relics.forEach((_, i) => bank(i));
  store.update(0.05);
  assert.equal(commandCoreOffer(sim, 0).ascendance, true);
  assert.ok(order());
  const id = team.queues.vehicle[0].commandCoreId;
  const unit = deploy(sim);
  assert.equal(store.ascendance.active, false);
  assert.equal(store.getTeamCoreCount(0), store.relics.length - 1);
  assert.equal(unit.hasRelicId, id);
  assert.equal(unit.relicSpeedMult, 1);
  assert.equal(store.dropFromCarrier(unit, 'manual'), null);
  assert.equal(store.trySocket(unit, yard), null);
  unit.x = yard.x + 4;
  unit.z = yard.z;
  store.update(0.05);
  assert.equal(unit.hasRelicId, id);
  const enemy = must(sim.spawnUnit(1, 'tank', unit.x + 1, unit.z));
  enemy.x = unit.x + 1;
  enemy.z = unit.z;
  const before = [enemy.hp, enemy.x, enemy.z];
  sim.killUnit(unit);
  const core = must(store.relics.find((r) => r.id === id));
  assert.equal(core.carrierId, null);
  assert.equal(core.socketBuildingId, null);
  assert.equal(core.exposed, true);
  assert.deepEqual([enemy.hp, enemy.x, enemy.z], before);
});

test('the public Core position does not grant sight of a command vehicle or its escort', () => {
  const { sim, bank, order } = factory(true, 1);
  const core = bank(0);
  assert.ok(order());
  const ship = deploy(sim);
  const escort = must(sim.spawnUnit(1, 'tank', ship.x + 2, ship.z));
  escort.x = ship.x + 2;
  escort.z = ship.z;
  sim._updateFog();
  assert.equal(core.carrierId, ship.id);
  assert.equal(core.exposed, true);
  assert.equal(sim.fog.isWorldVisible!(ship.x, ship.z), false);
  assert.equal(sim.fog.isWorldVisible!(escort.x, escort.z), false);
  const scout = must(sim.spawnUnit(0, 'scout', ship.x + 6, ship.z));
  scout.x = ship.x + 6;
  scout.z = ship.z;
  sim._updateFog();
  assert.equal(sim.fog.isWorldVisible!(ship.x, ship.z), true);
});

test('a Core pays the entire population cost while queued and after deployment, even after a capacity loss', () => {
  const { sim, bank, order, team } = factory();
  const before = sim.getPopUsage(0);
  const filler = must(sim.units.find((u) => u.team === 0));
  filler.popCost = (filler.popCost ?? 1) + before.cap - before.used;
  bank(0);
  assert.equal(sim.getPopUsage(0).used, before.cap);
  assert.ok(order());
  assert.equal(sim.getPopUsage(0).queued, 0);
  assert.equal(team.queues.vehicle.length, 1);
  filler.popCost += 1;
  const ship = deploy(sim);
  assert.equal(ship.popCost, 0);
  assert.equal(sim.getPopUsage(0).used, before.cap + 1);
  assert.equal(sim.getProductionFailureReason(0, 'vehicle', 'tank')?.code, 'POP_CAP');
  sim.killUnit(ship);
  assert.equal(sim.getPopUsage(0).used, before.cap + 1);
});

test('a Core-free match uses sealed reactor pricing and a sealed hull cannot acquire or drop a Core', () => {
  const { sim, team, store, order } = factory(false);
  assert.equal(commandCoreOffer(sim, 0).coreId, 0);
  team.credits = 15999;
  assert.equal(order(), false);
  team.credits = 16000;
  team.alloy = 4500;
  assert.ok(order());
  assert.equal(team.queues.vehicle[0].commandCoreId, 0);
  assert.equal(sim.getPopUsage(0).queued, 12);
  assert.deepEqual([team.credits, team.alloy], [0, 0]);
  const unit = deploy(sim);
  assert.equal(unit.hasRelicId, undefined);
  assert.equal(unit.popCost, 12);
  assert.equal(sim.decommissionLeviathan(0, unit.id), false);
  sim.killUnit(unit);
  assert.equal(store.relics.length, 0);
  const enabled = factory();
  enabled.store.relics.length = 0;
  assert.equal(enabled.order(), false);
  const empty = must(enabled.sim.spawnUnit(0, 'leviathan', 37, 37));
  const loose = must(enabled.store.spawnRelicAt(empty.x, empty.z, { expose: true }));
  assert.equal(enabled.store.tryPickup(empty, loose.id), null);
});

test('only the owner may decommission beside a completed socket, with no loss credit, salvage or refund', () => {
  const { sim, team, yard, bank, order } = factory();
  const core = bank(0);
  assert.ok(order());
  const unit = deploy(sim);
  const funds = [team.credits, team.alloy];
  unit.x = 190;
  unit.z = 190;
  assert.equal(canDecommissionLeviathan(sim, 0, unit.id), false);
  assert.equal(sim.decommissionLeviathan(0, unit.id), false);
  unit.x = yard.x + 4;
  unit.z = yard.z;
  assert.equal(sim.decommissionLeviathan(1, unit.id), false);
  assert.equal(canDecommissionLeviathan(sim, 0, unit.id), true);
  const stats = JSON.stringify(sim.stats);
  assert.ok(sim.decommissionLeviathan(0, unit.id));
  assert.equal(sim.decommissionLeviathan(0, unit.id), false);
  assert.equal(sim.unitById.has(unit.id), false);
  assert.equal(sim.units.includes(unit), false);
  assert.equal(core.socketBuildingId, yard.id);
  assert.equal(JSON.stringify(sim.stats), stats);
  assert.deepEqual([team.credits, team.alloy], funds);
});

test('reserved and installed Cores survive saves and binary guest snapshots', () => {
  const { sim, bank, order } = factory(true, 1);
  const core = bank(0);
  assert.ok(order());
  const restore = () => {
    const copy = new Simulation(options);
    assert.ok(copy.restoreState(JSON.parse(JSON.stringify(sim.serializeState()))));
    return copy;
  };
  const client = new Simulation({ ...options, localTeam: 1, isNetClient: true });
  const { sync } = connectGuestSimulation(sim, client);
  for (const clone of [restore(), client]) {
    assert.equal(clone.teams[1].queues.vehicle[0].commandCoreId, core.id, clone === client ? 'guest' : 'save');
    assert.equal(clone.getPopUsage(1).queued, 0);
    assert.equal(commandCoreOffer(clone, 1).coreId, null);
  }
  const unit = deploy(sim);
  sim.step();
  sync();
  for (const clone of [restore(), client]) {
    const copy = must(clone.unitById.get(unit.id));
    assert.equal(copy.hasRelicId, core.id);
    assert.equal(copy.popCost, 0);
    assert.equal(copy.relicSpeedMult, 1);
    assert.ok(Math.abs(copy.speed - unit.speed) < 0.01);
    assert.equal(relicsOf(clone).getTeamCoreCount(1), 0);
  }
});

test('guest retirement checks the sender, a live hull, and its nearest owned socket again on the host', async () => {
  const { sim, yard, bank, order } = factory(true, 1);
  const core = bank(0);
  assert.ok(order());
  const unit = deploy(sim);
  unit.x = yard.x + 4;
  unit.z = yard.z;
  const client = new Simulation({ ...options, localTeam: 1, isNetClient: true });
  const { host, guest, sync } = connectGuestSimulation(sim, client);
  const command = 'decommissionLeviathan';
  const payload = { unitId: unit.id };
  assert.ok(canDecommissionLeviathan(client, 1, unit.id));
  assert.equal(client.executeNetCommand(1, command, payload), false);
  assert.equal(sim.executeNetCommand(0, command, payload), false);
  const seen: unknown[] = [];
  host.onCommand = (team, cmd, data) => {
    seen.push([team, cmd, data]);
    return sim.executeNetCommand(team, cmd, data);
  };
  for (const unitId of [0, -1, 1.5, null, String(unit.id), Number.MAX_SAFE_INTEGER + 1]) {
    assert.equal((await guest.sendCommandAwaitAck(command, { unitId })).status, 'rejected');
  }
  host._handleGuestCommand('spectator', { cmd: command, payload });
  assert.deepEqual(seen, []);
  unit.x = 190;
  unit.z = 190;
  assert.equal(
    (await guest.sendCommandAwaitAck(command, { ...payload, team: 0, buildingId: yard.id })).status,
    'rejected'
  );
  assert.deepEqual(seen, [[1, command, payload]]);
  assert.equal(core.carrierId, unit.id);
  unit.x = yard.x + 4;
  unit.z = yard.z;
  const recorder = new ReplayManager();
  recorder.startRecording(options);
  const checkpoint = sim.serializeState();
  host.onCommand = (team, cmd, data) => {
    if (!sim.executeNetCommand(team, cmd, data)) return false;
    recorder.recordCommand(sim.tick, team, cmd, data);
    return true;
  };
  const request = { requestId: 'retire-ship' };
  assert.equal((await guest.sendCommandAwaitAck(command, payload, request)).status, 'applied');
  assert.equal((await guest.sendCommandAwaitAck(command, payload, request)).deduplicated, true);
  assert.equal((await guest.sendCommandAwaitAck(command, payload)).status, 'rejected');
  sim.step();
  sync();
  assert.equal(core.socketBuildingId, yard.id);
  assert.equal(client.unitById.has(unit.id), false);
  assert.equal(relicsOf(client).getTeamCoreCount(1), 1);

  assert.equal(recorder.getCommandCount(), 1);
  const bytes = await recorder.exportReplayBytes(recorder.stopRecording(sim.tick));
  const copy = new Simulation(options);
  assert.ok(copy.restoreState(checkpoint));
  const playback = new PlaybackController(await recorder.importReplayData(bytes), { sim: asReplaySim(copy) });
  playback.seekToTick(sim.tick);
  assert.equal(copy.unitById.has(unit.id), false);
  assert.equal(relicsOf(copy).getTeamCoreCount(1), 1);
  assert.equal(computeCheckpointHash(copy), computeCheckpointHash(sim));
});

test('an old unreserved command order refunds its original price without taking an available Core', () => {
  const { sim, team, store, bank } = factory();
  bank(0);
  const before = [team.credits, team.alloy];
  team.queues.vehicle.push({ type: 'leviathan', cost: 3200, alloyCost: 850, progress: 26, buildTime: 28 });
  for (const b of sim.buildings) if (b.type === 'factory') b.poweredOff = true;
  sim._updateProduction(10);
  sim._updateProduction(10);
  assert.equal(team.queues.vehicle.length, 0);
  assert.equal(store.getTeamCoreCount(0), 1);
  assert.deepEqual([team.credits, team.alloy], [before[0] + 3200, before[1] + 850]);
  assert.equal(
    sim.units.some((u) => u.type === 'leviathan'),
    false
  );
});
