import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { CORE_DELAY_SECONDS, coreDelayOffer } from '../src/game/coreDelay.js';
import { PlaybackController, ReplayManager } from '../src/game/replayManager.js';
import { Simulation } from '../src/game/simulation.js';
import type { NetSnapshot } from '../src/game/types.js';
import { SUPPORTED_COMMANDS } from '../src/net/netSync.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { placeNearSpawn } from './helpers.js';
import { makeMonolithSim, makeMonolithSlots } from './modeBatchHelpers.js';
import {
  asReplaySim,
  asSimLike,
  computeCheckpointHash,
  createDirectHostGuestLobby,
  createReplayRustbasinOpts,
  must,
  relicsOf,
  strat,
  worldMech,
} from './simBatchHelpers.js';

const cmd = 'sacrificeCore';

function connected() {
  const { hostSession: host, guestSession: guest, hostRoom } = createDirectHostGuestLobby();
  host.inMatch = guest.inMatch = true;
  // Use the wire codec so snapshots cannot share objects with the host.
  const send = hostRoom.broadcast;
  hostRoom.broadcast = (frame) => {
    const bytes = must(encodeBinarySnapshot(frame.snap as NetSnapshot));
    send({ ...frame, snap: must(decodeBinarySnapshot(bytes)) });
    return 1;
  };
  assert.equal(guest.localTeam, 1);
  return { host, guest };
}

test('guest Core orders accept only exact, clock-specific identifiers and bind the sender to its seat', async () => {
  assert.ok(SUPPORTED_COMMANDS.has(cmd));
  const { host, guest } = connected();
  const received: unknown[] = [];
  host.onCommand = (team, name, payload) => {
    received.push([team, name, payload]);
    return true;
  };
  const wonder = { kind: 'wonder', targetTeam: 0, buildingId: 23, coreId: 9 };
  for (const payload of [
    {},
    { ...wonder, team: 0 },
    { ...wonder, seconds: 999 },
    { ...wonder, kind: 'constructor' },
    { ...wonder, targetTeam: -1 },
    { ...wonder, targetTeam: '0' },
    { ...wonder, buildingId: 0 },
    { ...wonder, kind: 'relic', buildingId: 0 },
    { ...wonder, kind: 'sacred' },
    { ...wonder, coreId: 0 },
    { ...wonder, coreId: 1.5 },
    { ...wonder, coreId: Number.MAX_SAFE_INTEGER + 1 },
  ]) {
    assert.equal((await guest.sendCommandAwaitAck(cmd, payload)).status, 'rejected');
  }
  host._handleGuestCommand('spectator', { cmd, payload: wonder });
  assert.deepEqual(received, []);
  const orders = [wonder, ...['sacred', 'siege_clock'].map((kind) => ({ ...wonder, kind, buildingId: 0 }))];
  for (const order of orders) assert.equal((await guest.sendCommandAwaitAck(cmd, order)).status, 'applied');
  assert.deepEqual(
    received,
    orders.map((order) => [1, cmd, order])
  );
});

function bank(sim: Simulation) {
  const yard = must(sim.buildings.find((b) => b.type === 'yard' && b.team === 1));
  for (const core of sim.relics.relics.slice(0, 2)) {
    Object.assign(core, { socketTeam: 1, socketBuildingId: yard.id, exposed: true, x: yard.x, z: yard.z });
  }
}

function match(isNetClient = false) {
  const sim = new Simulation({
    ...createReplayRustbasinOpts(),
    localTeam: isNetClient ? 1 : 0,
    isNetClient,
    slots: ['ironbloom', 'chitin'].map((faction, i) => ({ faction, isHuman: true, allianceTeam: i + 1 })),
  });
  if (!isNetClient) {
    const { id: buildingId } = must(placeNearSpawn(sim, 0, 'wonder'));
    Object.assign(sim.teams[0], { credits: 30000, alloy: 8000 });
    for (let stage = 2; stage <= 3; stage++) assert.ok(sim.executeNetCommand(0, 'advanceWonder', { buildingId }));
    bank(sim);
  }
  return sim;
}

function livePair(sim: Simulation, client: Simulation) {
  const { host, guest } = connected();
  guest.onSnapshot = (snap) => assert.ok(client.applyNetSnapshot(snap));
  host.onCommand = (team, name, payload) => sim.executeNetCommand(team, name, payload);
  const sync = () => assert.ok(host.broadcastSnapshot(asSimLike(sim), { force: true }));
  sync();
  return { host, guest, sync };
}

test('a guest Core sacrifice reaches the host once, updates its next delta, and replays on the same tick', async () => {
  const sim = match();
  const client = match(true);
  const { host, guest, sync } = livePair(sim, client);
  const clock = strat(sim).wonderVictory;
  const original = clock.timeLeft;
  const order = must(coreDelayOffer(client, 1, 'wonder')?.payload);
  assert.equal(sim.getNetCommandFailureReason(1, cmd, order), null);
  assert.ok(sim.getNetCommandFailureReason(0, cmd, order));
  assert.equal(client.executeNetCommand(1, cmd, order), false, 'a guest cannot spend locally');
  const recorder = new ReplayManager();
  recorder.startRecording(createReplayRustbasinOpts());
  host.onCommand = (team, name, payload) => {
    recorder.recordCommand(sim.tick, team, name, payload);
    return sim.executeNetCommand(team, name, payload);
  };
  const retry = { requestId: 'core-guest-1' };
  assert.equal((await guest.sendCommandAwaitAck(cmd, order, retry)).status, 'applied');
  assert.equal((await guest.sendCommandAwaitAck(cmd, order, retry)).deduplicated, true);
  assert.equal(recorder.getCommandCount(), 1);
  assert.equal((await guest.sendCommandAwaitAck(cmd, order)).status, 'rejected', 'stale Core id cannot spend a second');
  assert.equal(clock.timeLeft, original + CORE_DELAY_SECONDS);
  assert.equal(strat(client).wonderVictory.timeLeft, original);
  assert.equal(relicsOf(sim).getTeamCoreCount(1), 1);
  sim.step();
  sync();
  assert.equal(host.stats.deltasSent, 1);
  assert.equal(strat(client).wonderVictory.timeLeft, Math.round(clock.timeLeft * 10) / 10);
  assert.equal(relicsOf(client).sacrifices[1], 1);
  assert.equal(relicsOf(client).replenishAt, relicsOf(sim).replenishAt);
  assert.equal(relicsOf(client).getTeamCoreCount(1), 1);
  assert.notEqual(coreDelayOffer(client, 1, 'wonder')?.payload?.coreId, order.coreId);

  const bytes = await recorder.exportReplayBytes(recorder.stopRecording(sim.tick));
  const replay = await recorder.importReplayData(bytes);
  const copy = match();
  const player = new PlaybackController(replay, { sim: asReplaySim(copy) });
  player.seekToTick(sim.tick);
  assert.equal(strat(copy).wonderVictory.timeLeft, clock.timeLeft);
  assert.equal(relicsOf(copy).sacrifices[1], 1);
  const hash = computeCheckpointHash(sim);
  assert.equal(computeCheckpointHash(copy), hash);
  strat(copy).wonderVictory.timeLeft -= CORE_DELAY_SECONDS;
  assert.notEqual(computeCheckpointHash(copy), hash);
  strat(copy).wonderVictory.timeLeft = clock.timeLeft;
  relicsOf(copy).replenishAt += 1;
  assert.notEqual(computeCheckpointHash(copy), hash);
  relicsOf(copy).replenishAt = relicsOf(sim).replenishAt;
  relicsOf(copy).sacrifices[1]++;
  assert.notEqual(computeCheckpointHash(copy), hash);
});

test('the guest can single out a Sacred Resonator countdown without delaying a simultaneous Wonder', async () => {
  const sim = match();
  const client = match(true);
  Object.assign(worldMech(sim).sacredVictory, { active: true, team: 0, alliance: 1, timeLeft: 23 });
  const { guest, sync } = livePair(sim, client);
  const order = must(coreDelayOffer(client, 1, 'sacred')?.payload);
  const original = strat(sim).wonderVictory.timeLeft;
  assert.equal(sim.executeNetCommand(1, cmd, { ...order, kind: 'relic' }), false);
  assert.equal((await guest.sendCommandAwaitAck(cmd, order)).status, 'applied');
  sync();
  assert.equal(strat(client).wonderVictory.timeLeft, original);
  assert.equal(worldMech(client).sacredVictory.timeLeft, 23 + CORE_DELAY_SECONDS);
});

test('a Monolith attacker can extend the relief clock through the guest command channel', async () => {
  const slots = makeMonolithSlots(1, 1).map((slot) => ({ ...slot, isHuman: true }));
  const sim = makeMonolithSim({ slots, localTeam: 0 });
  const client = makeMonolithSim({ slots, localTeam: 1, isNetClient: true });
  bank(sim);
  const { guest, sync } = livePair(sim, client);
  const order = must(coreDelayOffer(client, 1, 'siege_clock')?.payload);
  const before = must(client.monolithSiege).clockRemainingSec;
  assert.equal((await guest.sendCommandAwaitAck(cmd, order)).status, 'applied');
  sync();
  assert.equal(must(client.monolithSiege).clockRemainingSec, before + CORE_DELAY_SECONDS);
  assert.equal(client.relics.sacrifices[1], 1);
});
