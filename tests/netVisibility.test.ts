import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import type { NetSnapshot } from '../src/game/types.js';
import { Simulation, type SimulationSlot } from '../src/game/simulation.js';
import { NetSession } from '../src/net/netSync.js';
import { reconstructFullNetSnapshot, type NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { encodeBinarySnapshot, decodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { placeNearSpawn } from './helpers.js';
import { asSimLike, must } from './simBatchHelpers.js';

function setup(alliances = [1, 2]) {
  const slots: SimulationSlot[] = alliances.map((allianceTeam, i) => ({
    name: 'Commander ' + i,
    allianceTeam,
    isHuman: true,
    faction: 'ironbloom',
    difficulty: 'normal',
    colorIndex: i,
  }));
  const opts = { slots, mapId: slots.length === 2 ? 'rustbasin' : 'quadrant_megaplex', seed: 1337, enableAI: false };
  const sim = new Simulation(opts);
  const guest = new Simulation({ ...opts, localTeam: 1, isNetClient: true });
  const packets = new Map<string, NetDeltaSnapshot>();
  const ids = [...alliances.slice(1).map((_, i) => 'g' + (i + 1)), 'stranger'];
  const host = new NetSession({
    room: {
      getPeers: () => ids.map((peerId) => ({ peerId, callsign: peerId })),
      getRttMs: () => 10,
      send: () => true,
      sendToHost: () => false,
      broadcast: () => 0,
      unorderedSnapshots: true,
      sendSnapshotGroup(peers, snap) {
        const bytes = must(encodeBinarySnapshot(snap));
        for (const id of peers) packets.set(id, must(decodeBinarySnapshot(bytes)) as NetDeltaSnapshot);
        return { delivered: peers, bytes: bytes.length };
      },
    },
  });
  host.role = 'host';
  host.inMatch = true;
  for (let i = 1; i < alliances.length; i++) host._peerToSlot.set('g' + i, i);
  const send = () => {
    packets.clear();
    host.broadcastSnapshot(asSimLike(sim), { force: true, now: 1000 + sim.tick * 50 });
    assert.equal(packets.has('stranger'), false);
    return must(packets.get('g1'));
  };
  const ack = () => {
    for (const [id, p] of packets) host._handleGuestSnapAck(id, { netSeq: p.netSeq, eventSeq: p.eventSeq });
  };
  return { sim, guest, host, packets, send, ack };
}

test('the authoritative world stays complete while player packets omit hidden movement, targets, orders and production', () => {
  const { sim, guest, send, ack, host } = setup();
  const enemy = must(sim.units.find((u) => u.team === 0));
  const ours = must(sim.units.find((u) => u.team === 1));
  const fog = sim.getTeamFog(1);
  const found = (s: NetDeltaSnapshot) => s.units.find((r) => r[0] === enemy.id);
  const hidden = sim.units.filter((u) => u.team === 0 && !fog.isWorldVisible?.(u.x, u.z));
  assert.equal(hidden.length, 4);
  ours.attackTargetId = enemy.id;
  ours.moveGoal = { x: enemy.x, z: enemy.z };
  sim._recordNetEvent({ k: 'fx', fx: { x: enemy.x, z: enemy.z, type: 'explosion' } });
  const first = send() as NetSnapshot;
  assert.ok(first.units.every((r) => r[2] === 1));
  assert.equal(first.events?.length, 0);
  assert.equal(first.units.find((r) => r[0] === ours.id)?.[28], null);
  for (const key of [
    'credits',
    'alloy',
    'research',
    'queues',
    'stats',
    'powerCooldowns',
    'powerProduced',
    'powerConsumed',
  ])
    assert.equal(key in first.teams[0], false, key);
  assert.ok(first.teams[1].queues);
  assert.ok(found(sim.packNetSnapshot()));
  assert.equal(found(sim.packNetSnapshot(0, null, null, 1)), undefined);
  assert.ok(guest.applyNetSnapshot(first));
  assert.equal(guest.unitById.has(enemy.id), false);
  ack();
  const reveal = () => fog.revealCircle(enemy.x / 2, enemy.z / 2, 3);
  reveal();
  enemy.concealed = true;
  assert.equal(found(send()), undefined);
  enemy.concealed = false;
  enemy.stealthed = true;
  assert.equal(found(send()), undefined);
  enemy.stealthed = false;
  enemy.moveGoal = { x: 211, z: 232 };
  const visible = send();
  assert.equal(visible.baseNetSeq, first.netSeq, 'loss cannot advance the baseline');
  const row = must(found(visible));
  assert.equal(row[1], enemy.type);
  assert.equal(row[27], null);
  const visibleFull = reconstructFullNetSnapshot(first, visible);
  assert.ok(guest.applyNetSnapshot(visibleFull));
  const before = guest.stats[0].unitsBuilt;
  ack();
  fog.grid.fill(0);
  const lost = send();
  assert.ok(lost.removedUnits?.includes(enemy.id));
  const lostFull = reconstructFullNetSnapshot(visibleFull, lost);
  assert.ok(guest.applyNetSnapshot(lostFull));
  assert.equal(guest.unitById.has(enemy.id), false);
  assert.equal(guest._recentLosses.length, 0);
  ack();
  enemy.x += 4;
  reveal();
  const returned = send();
  assert.equal(must(found(returned))[1], enemy.type, 'reacquisition sends a full row');
  guest.applyNetSnapshot(reconstructFullNetSnapshot(lostFull, returned));
  assert.equal(guest.stats[0].unitsBuilt, before);
  assert.ok(Math.abs(must(guest.unitById.get(enemy.id)).x - enemy.x) < 0.01);
  host.room.onPeerJoined?.({ peerId: 'g1', callsign: 'g1' });
  const rejoin = send();
  assert.ok(!rejoin.delta);
  assert.equal(
    rejoin.events?.some((e) => e.k === 'fx'),
    false,
    'rejoin cannot recover effects hidden at birth'
  );
  assert.ok(sim.units.includes(enemy));
});

test('acknowledging the same sequence cannot mix alliance baselines or expose an armed sleeper', () => {
  const { sim, packets, send, ack } = setup([1, 2, 3, 2]);
  const b = must(placeNearSpawn(sim, 0, 'sleeper', { free: true, instant: true }));
  for (let i = 0; i < 46; i++) sim.sleepers.update(1);
  assert.equal(b.sleeperState, 'armed');
  const enemy = must(sim.units.find((u) => u.team === 0));
  sim.getTeamFog(1).revealCircle(enemy.x / 2, enemy.z / 2, 3);
  sim.getTeamFog(1).revealCircle(b.x / 2, b.z / 2, 3);
  const a = send();
  assert.deepEqual(a, packets.get('g3'));
  assert.ok(a.units.some((r) => r[0] === enemy.id));
  assert.ok(!a.buildings.some((r) => r[0] === b.id));
  assert.ok(!must(packets.get('g2')).units.some((r) => r[0] === enemy.id));
  ack();
  enemy.x += 0.25;
  const d = send();
  assert.equal(d.baseNetSeq, a.netSeq);
  assert.equal(packets.get('g2')?.baseNetSeq, a.netSeq);
  assert.ok(d.units.some((r) => r[0] === enemy.id));
  assert.ok(!must(packets.get('g2')).units.some((r) => r[0] === enemy.id));
  sim.teams[1].defeated = true;
  assert.equal(send().teams[0]?.credits, undefined);
  sim.teams[3].defeated = true;
  const observing = send();
  assert.equal(observing.delta, undefined);
  assert.equal(observing.teams[0].credits, sim.teams[0].credits);
  assert.ok(observing.units.some((r) => r[0] === enemy.id));
});
