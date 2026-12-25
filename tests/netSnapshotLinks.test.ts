import assert from 'node:assert/strict';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { MAPGEN_VERSION, type NetSnapshot } from '../src/game/types.js';
import type { NetDeltaSnapshot } from '../src/game/sim/netCommands.js';
import { NetSession, type NetRoomLike } from '../src/net/netSync.js';
import { SNAPSHOT_BACKPRESSURE_BYTES, type SendFrameOptions } from '../src/net/p2p.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { asSimLike, must } from './simBatchHelpers.js';

// Host and guest sessions over model links: ordered and reliable like the data channel, with the real
// codec, a byte budget per tick, one-way latency and the host's send-buffer limit.
const TICK_MS = 50;

type Packet = Record<string, unknown> | Uint8Array;

class Link {
  buffered = 0;
  private queue: Array<{ bytes: number; packet: Packet }> = [];
  private inFlight: Array<{ at: number; packet: Packet }> = [];
  /** The browser reports a full send buffer. */
  full = false;
  bytesPerTick: number;
  latencyTicks: number;
  constructor(bytesPerTick: number, latencyTicks: number) {
    this.bytesPerTick = bytesPerTick;
    this.latencyTicks = latencyTicks;
  }

  push(packet: Packet): void {
    const bytes = packet instanceof Uint8Array ? packet.length : 100;
    this.queue.push({ bytes, packet });
    this.buffered += bytes;
  }

  /** Drain one tick of budget and return the packets that arrive now, in order. */
  tick(now: number): Packet[] {
    let budget = this.bytesPerTick;
    while (this.queue.length && budget > 0) {
      const head = this.queue[0];
      const sent = Math.min(budget, head.bytes);
      head.bytes -= sent;
      budget -= sent;
      this.buffered -= sent;
      if (head.bytes === 0)
        this.inFlight.push({ at: now + this.latencyTicks, packet: must(this.queue.shift()).packet });
    }
    const arrived: Packet[] = [];
    while (this.inFlight.length && this.inFlight[0].at <= now) arrived.push(must(this.inFlight.shift()).packet);
    return arrived;
  }
}

interface Guest {
  id: string;
  net: NetSession;
  down: Link;
  up: Link;
  /** Every snapshot the session handed to the game, with its number. */
  applied: Array<{ netSeq: number; snap: NetSnapshot }>;
  frames: NetDeltaSnapshot[];
  refusals: number;
}

function makeRig(sim: Simulation, ids: string[], bytesPerTick = Infinity, latencyTicks = 1) {
  const guests = new Map<string, Guest>();
  let encodes = 0;
  const send = (id: string, packet: Packet) => {
    must(guests.get(id)).down.push(packet);
    return true;
  };
  const hostRoom: NetRoomLike = {
    localPeerId: 'host',
    getPeers: () => [...guests.keys()].map((peerId) => ({ peerId, callsign: peerId })),
    getRttMs: () => 20,
    send: (id, msg) => send(id, structuredClone(msg)),
    broadcast: (msg) => {
      for (const id of guests.keys()) send(id, structuredClone(msg));
      return guests.size;
    },
    sendToHost: () => false,
    getPeerBufferedAmount: (id) => guests.get(id)?.down.buffered ?? 0,
    isPeerBackpressured: (id, limit = SNAPSHOT_BACKPRESSURE_BYTES) => {
      const { full, buffered } = must(guests.get(id)).down;
      return full || buffered >= limit;
    },
    sendSnapshotGroup: (peers: string[], snap: NetSnapshot, opts?: SendFrameOptions) => {
      const bytes = must(encodeBinarySnapshot(snap));
      encodes++;
      const delivered = peers.filter((id) => {
        const { buffered } = must(guests.get(id)).down;
        if (buffered > 0 && buffered >= (opts?.maxBufferedBytes ?? Infinity)) return false;
        return send(id, bytes);
      });
      return { delivered, bytes: bytes.length };
    },
  };
  const host = new NetSession({ room: hostRoom, callsign: 'Host' });
  host.role = 'host';
  host.inMatch = true;
  host.mapgenVersion = sim.map.mapgenVersion ?? MAPGEN_VERSION;

  const join = (id: string) => {
    const guest: Guest = {
      id,
      down: new Link(bytesPerTick, latencyTicks),
      up: new Link(Infinity, latencyTicks),
      applied: [],
      frames: [],
      refusals: 0,
      net: null as unknown as NetSession,
    };
    guest.net = new NetSession({
      callsign: id,
      room: {
        getPeers: () => [{ peerId: 'host', callsign: 'Host' }],
        getRttMs: () => 20,
        send: () => true,
        broadcast: () => 0,
        sendToHost: (msg) => {
          if (msg.needKeyframe) guest.refusals++;
          guest.up.push(structuredClone(msg));
          return true;
        },
      },
      onSnapshot: (snap) => guest.applied.push({ netSeq: must(snap.netSeq), snap }),
    });
    guest.net.role = 'guest';
    guest.net.inMatch = true;
    guest.net._introStartAnnounced = true;
    guest.net.mapgenVersion = host.mapgenVersion;
    guests.set(id, guest);
    hostRoom.onPeerJoined?.({ peerId: id, callsign: id });
    return guest;
  };
  for (const id of ids) join(id);

  let now = 0;
  const deliver = () => {
    now++;
    for (const g of guests.values()) {
      for (const packet of g.down.tick(now)) {
        const msg = packet instanceof Uint8Array ? { t: 'snap', snap: must(decodeBinarySnapshot(packet)) } : packet;
        if (packet instanceof Uint8Array) g.frames.push((msg as { snap: NetDeltaSnapshot }).snap);
        g.net.room.onMessage?.('host', msg);
      }
      for (const msg of g.up.tick(now)) hostRoom.onMessage?.(g.id, msg as Record<string, unknown>);
    }
  };
  return {
    host,
    guests,
    join,
    encodes: () => encodes,
    /** One host frame: broadcast on the usual clock, then move the links. */
    frame: () => {
      host.broadcastSnapshot(asSimLike(sim), { now: 100_000 + now * TICK_MS });
      deliver();
    },
    drain: () => {
      for (let i = 0; i < 20_000 && [...guests.values()].some((g) => g.down.buffered > 0); i++) deliver();
      for (let i = 0; i < 100; i++) deliver();
    },
  };
}

/** What the wire makes of a value: absent for undefined, null for NaN. */
const wire = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Everything in a snapshot but its envelope and events, comparable between a rebuilt and a fresh one. */
function stateOf(snap: NetSnapshot): Record<string, unknown> {
  const out = wire(snap) as unknown as Record<string, unknown>;
  for (const key of ['netSeq', 'serverTime', 'eventSeq', 'events', 'eventsAfter', 'world']) delete out[key];
  for (const [key, value] of Object.entries(out)) if (value === null) delete out[key];
  return out;
}

function busySim(): Simulation {
  return new Simulation({ mapId: 'quadrant_megaplex', difficulty: 'brutal', enableAI: true });
}

test('a guest skipped by its full send buffer resumes with a delta on the snapshot it was last sent', () => {
  const sim = busySim();
  const rig = makeRig(sim, ['fast', 'slow'], 8000, 3);
  const slow = must(rig.guests.get('slow'));
  const fresh = new Map<number, NetSnapshot>();
  for (let t = 0; t < 900; t++) {
    slow.down.full = t > 100 && t % 100 < 30;
    sim.step(0.05);
    const before = rig.host._snapshotSeq;
    rig.frame();
    if (rig.host._snapshotSeq > before) fresh.set(before + 1, wire(sim.packNetSnapshot(sim._netEventSeq)));
  }
  rig.drain();
  assert.equal(slow.refusals, 0, 'a guest that was only slow never has to refuse a delta');
  assert.ok(slow.applied.length < must(rig.guests.get('fast')).applied.length - 80, 'the slow guest was skipped');
  assert.ok(
    slow.frames.slice(20).every((f) => f.delta),
    'and needed no keyframe'
  );
  for (const g of rig.guests.values()) {
    for (const { netSeq, snap } of g.applied) {
      assert.deepEqual(stateOf(snap), stateOf(must(fresh.get(netSeq))));
    }
    assert.equal(must(g.applied.at(-1)).netSeq, rig.host._snapshotSeq);
  }
  assert.ok(rig.host._hostSnapshotHistory.size <= 3, 'the host keeps one baseline per guest and the newest snapshot');
});

test('a guest that joins late gets the current mode clocks, not those of the last change', () => {
  const sim = new Simulation({ mapId: 'rustbasin', gameMode: 'superweapon_race', enableAI: false });
  const rig = makeRig(sim, ['g1']);
  const play = () => {
    for (let t = 0; t < 100; t++) {
      sim.step(0.05);
      rig.frame();
    }
  };
  play();
  const late = rig.join('g2');
  play();
  const first = must(late.frames[0]) as unknown as { time: number; doomsday: { elapsedSec: number } };
  assert.ok(Math.abs(first.doomsday.elapsedSec - first.time) < 0.2, `${first.doomsday.elapsedSec} at ${first.time}`);
});

test('guests on one baseline share one encoding', () => {
  const sim = busySim();
  const rig = makeRig(sim, ['a', 'b', 'c', 'd', 'e']);
  for (let t = 0; t < 40; t++) {
    sim.step(0.05);
    rig.frame();
  }
  const encodes = rig.encodes();
  const sent = rig.host._snapshotSeq;
  for (let t = 0; t < 40; t++) {
    sim.step(0.05);
    rig.frame();
  }
  assert.equal(rig.encodes() - encodes, rig.host._snapshotSeq - sent);
});
