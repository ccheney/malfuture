import assert from 'node:assert/strict';
import { test, vi } from 'vite-plus/test';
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
  /** The network path is gone, but neither side knows yet. */
  dead = false;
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
    if (this.dead) return [];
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
  /** Snapshots that arrive unreadable. */
  damaged: (snap: NetDeltaSnapshot) => boolean;
  sim: Simulation | null;
}

function makeRig(sim: Simulation, ids: string[], bytesPerTick = Infinity, latencyTicks = 1) {
  const guests = new Map<string, Guest>();
  let encodes = 0;
  let now = 0;
  const send = (id: string, packet: Packet) => {
    must(guests.get(id)).down.push(packet);
    return true;
  };
  const hostRoom: NetRoomLike = {
    localPeerId: 'host',
    isObserver: () => true,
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
  // As main.ts does.
  host.onPeerResumedInGame = () => {
    host.broadcastSnapshot(asSimLike(sim), { force: true, now: 100_000 + now * TICK_MS });
  };

  const join = (id: string) => {
    const guest: Guest = {
      id,
      down: new Link(bytesPerTick, latencyTicks),
      up: new Link(Infinity, latencyTicks),
      applied: [],
      frames: [],
      refusals: 0,
      damaged: () => false,
      sim: null,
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
      onSnapshot: (snap) => {
        guest.applied.push({ netSeq: must(snap.netSeq), snap });
        if (guest.sim) assert.equal(guest.sim.applyNetSnapshot(snap), true);
      },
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

  const deliver = () => {
    now++;
    for (const g of guests.values()) {
      for (const packet of g.down.tick(now)) {
        if (packet instanceof Uint8Array) {
          const snap = must(decodeBinarySnapshot(packet)) as NetDeltaSnapshot;
          g.frames.push(snap);
          g.net.room.onMessage?.('host', { t: 'snap', snap: g.damaged(snap) ? null : snap });
        } else g.net.room.onMessage?.('host', packet);
      }
      for (const msg of g.up.tick(now)) hostRoom.onMessage?.(g.id, msg as Record<string, unknown>);
    }
  };
  return {
    host,
    guests,
    join,
    encodes: () => encodes,
    /** The guest's path dies. */
    cut: (id: string) => {
      const g = must(guests.get(id));
      g.down.dead = g.up.dead = true;
    },
    /** It moves to a new connection. Its messages, old acks too, are sent again there. Snapshots are not. */
    move: (id: string, full = false) => {
      const g = must(guests.get(id));
      g.down = new Link(bytesPerTick, latencyTicks);
      g.down.full = full;
      g.up.dead = false;
      hostRoom.onPeerResumed?.(id);
    },
    deliver,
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

type Lasting = ReturnType<typeof lastingState>;

/** Everything on the map and in the records that snapshots only describe through events. */
function lastingState(sim: Simulation) {
  const { cornerHeights, craterDepth } = sim.map;
  return {
    corners: must(cornerHeights).slice(),
    scorch: must(craterDepth).slice(),
    props: sim.destructibleProps.map((p) => (p.state === 'intact' ? 0 : 1)),
    craters: sim.craters.map((c) => ({ ...c })),
    rubble: sim.rubblePiles.map((r) => ({ ...r })),
    wreckage: sim.wreckage.map((w) => ({ ...w })),
    losses: sim._recentLosses.map((l) => ({ ...l })),
  };
}

/** Compare with a tolerance for the values the wire rounds. */
function assertClose(actual: Lasting, expected: Lasting, tolerance: number): void {
  assert.deepEqual(actual.props, expected.props);
  assert.deepEqual(actual.losses, expected.losses);
  for (const key of ['corners', 'scorch'] as const) {
    let worst = 0;
    for (let i = 0; i < expected[key].length; i++) {
      worst = Math.max(worst, Math.abs(actual[key][i] - expected[key][i]));
    }
    assert.ok(worst <= tolerance, `${key} differ by ${worst}`);
  }
  for (const key of ['craters', 'rubble', 'wreckage'] as const) {
    assert.equal(actual[key].length, expected[key].length, key);
    expected[key].forEach((row, i) => {
      for (const [field, value] of Object.entries(row)) {
        const got = (actual[key][i] as unknown as Record<string, unknown>)[field];
        if (typeof value === 'number') assert.ok(Math.abs(Number(got) - value) <= 0.06, `${key} ${i} ${field}`);
        else assert.equal(got, value);
      }
    });
  }
}

const guestSim = () => new Simulation({ mapId: 'quadrant_megaplex', isNetClient: true, enableAI: false, localTeam: 1 });

/** A match with far more shooting than the host's history of recent events holds. */
function bombard(sim: Simulation, t: number, craters = t % 3 === 0 ? 1 : 0): void {
  for (let i = 0; i < 12; i++) {
    sim.pushEffect({ type: 'explosion', x: 50 + i, z: 50, y: 0, life: 1, maxLife: 1 });
  }
  for (let i = 0; i < craters; i++) sim.createCrater(40 + ((t * 7 + i * 31) % 110), 40 + ((t * 13) % 110), 3, 0.8);
  const prop = t % 5 === 0 ? sim.destructibleProps.find((p) => p.state === 'intact' && p.propId! % 3 === 0) : null;
  if (prop) sim._collapseProp(prop);
  if (t % 40 === 0) sim._pushWreckage(60 + (t % 50), 60, 1, 0);
}

for (const [name, stalled] of [
  ['a few seconds', 80],
  ['most of a minute', 1000],
] as const) {
  test(`a guest that missed ${name} of heavy fighting has the same map as one that missed nothing`, () => {
    const sim = busySim();
    const rig = makeRig(sim, ['steady', 'stalled']);
    const steady = must(rig.guests.get('steady'));
    const late = must(rig.guests.get('stalled'));
    steady.sim = guestSim();
    late.sim = guestSim();
    for (let t = 0; t < stalled + 200; t++) {
      late.down.full = t > 100 && t < 100 + stalled;
      if (stalled < 100 || t < stalled) bombard(sim, t, stalled > 100 ? 5 : undefined);
      sim.step(0.05);
      rig.frame();
    }
    rig.drain();
    assert.equal(late.refusals, 0, 'missed events never cost a keyframe');
    assert.ok(late.frames.slice(20).every((f) => f.delta));
    const resumed = must(late.frames.find((f) => f.tick > 100 + stalled));
    const kinds = new Set((resumed.events ?? []).map((e) => e.k));
    if (stalled < 100) {
      assert.ok(kinds.has('crater') && kinds.has('prop'), 'craters and props it missed are in the next update');
      assert.equal(resumed.world, undefined);
      const craters = must(resumed.events).filter((e) => e.k === 'crater').length;
      const fx = must(resumed.events).filter((e) => e.k === 'fx').length;
      assert.ok(fx < craters * 20, `effects older than half a second are dropped (${fx})`);
      assert.deepEqual(lastingState(late.sim), lastingState(steady.sim));
    } else {
      assert.ok(resumed.world, 'the host no longer keeps those events and sends the state instead');
      assertClose(lastingState(late.sim), lastingState(sim), 0.0051);
    }
  });
}

test('a guest that rejoins with a new game gets the craters, ruins and destroyed props of the whole match', () => {
  const sim = busySim();
  const rig = makeRig(sim, ['steady', 'leaver']);
  must(rig.guests.get('steady')).sim = guestSim();
  must(rig.guests.get('leaver')).sim = guestSim();
  for (let t = 0; t < 700; t++) {
    if (t === 600) {
      const back = rig.join('leaver');
      back.sim = guestSim();
    }
    bombard(sim, t);
    sim.step(0.05);
    rig.frame();
  }
  rig.drain();
  const back = must(rig.guests.get('leaver'));
  assert.equal(back.refusals, 0);
  assert.deepEqual(lastingState(must(back.sim)), lastingState(must(must(rig.guests.get('steady')).sim)));
  assert.ok(must(back.sim).destructibleProps.filter((p) => p.state !== 'intact').length > 50);
});

test('the state sent in place of old events rebuilds the map to within a centimetre, and damaged input cannot break it', () => {
  const sim = busySim();
  for (let t = 0; t < 900; t++) {
    bombard(sim, t, 5);
    sim.step(0.05);
  }
  const snap = sim.packNetSnapshot(0);
  assert.ok(snap.world, 'a guest from the start needs the state');
  const bytes = must(encodeBinarySnapshot(snap));
  assert.ok(bytes.length < 200_000, `state and snapshot stay small (${bytes.length})`);
  const received = must(decodeBinarySnapshot(bytes));
  received.events = [];
  const guest = guestSim();
  // Marks of an earlier visit to the match are replaced, not added to.
  guest.createCrater(90, 90, 4, 1);
  assert.equal(guest.applyNetSnapshot(received), true);
  assertClose(lastingState(guest), lastingState(sim), 0.0051);
  assert.equal(sim.packNetSnapshot(sim._netEventSeq).world, undefined, 'a guest that kept up does not');

  const bad = [null, 7, 'x', {}, [null], [[-1, 5]], [[1e9, 5]], [[0.5, 3]], [['a', null]], [[0, 1e308, null, 'z']]];
  for (const value of bad) {
    const damaged: Record<string, unknown> = {};
    for (const key of Object.keys(must(snap.world))) damaged[key] = value;
    assert.equal(guest.applyNetSnapshot({ ...received, world: damaged as unknown as NetSnapshot['world'] }), true);
    assert.ok(must(guest.map.cornerHeights).every(Number.isFinite));
    assert.ok(must(guest.map.craterDepth).every((v) => v >= 0 && v <= 1));
  }
});

test('a guest that cannot read a snapshot asks for a full one and goes on', () => {
  const sim = busySim();
  const rig = makeRig(sim, ['g1']);
  const guest = must(rig.guests.get('g1'));
  const play = (frames: number) => {
    for (let i = 0; i < frames; i++) {
      sim.step(0.05);
      rig.frame();
    }
  };
  play(20);
  // What P2PRoom reports for a message it could not unpack.
  guest.net.room.onMessage?.('host', { t: 'snap', snap: null });
  guest.net.room.onMessage?.('host', { t: 'snap', snap: null });
  assert.equal(guest.refusals, 1, 'one request, not one per message');
  const before = guest.applied.length;
  play(20);
  rig.drain();
  assert.ok(guest.applied.length > before + 5);
  assert.equal(guest.net._guestAwaitingKeyframe, false);
  assert.deepEqual(
    stateOf(must(guest.applied.at(-1)).snap),
    stateOf(must(rig.host._hostSnapshotHistory.get(must(guest.applied.at(-1)).netSeq)))
  );
});

test('a guest whose full snapshot is lost gets another one', () => {
  // With new events the host would see at once that the snapshot on its way does not cover the gap.
  const sim = new Simulation({ mapId: 'rustbasin', enableAI: false });
  const rig = makeRig(sim, ['g1'], Infinity, 6);
  const guest = must(rig.guests.get('g1'));
  let clock = 0;
  const wall = vi.spyOn(Date, 'now').mockImplementation(() => 100_000 + clock * TICK_MS);
  try {
    // The host repeats full snapshots until one is acknowledged. The first arrives, the later ones do not.
    let lost = 0;
    guest.damaged = (snap) => !snap.delta && snap.netSeq! > 1 && lost++ < 10;
    for (; clock < 100; clock++) {
      sim.step(0.05);
      rig.frame();
    }
    assert.ok(lost > 1);
    assert.ok(must(guest.applied.at(-1)).netSeq > rig.host._snapshotSeq - 10, 'updates go on');
  } finally {
    wall.mockRestore();
  }
});

for (const state of ['running', 'paused', 'over'] as const) {
  test(`a guest that moves to a new connection has the host's game, with the match ${state}`, () => {
    const sim = busySim();
    const rig = makeRig(sim, ['steady', 'mover'], Infinity, 3);
    const steady = must(rig.guests.get('steady'));
    const mover = must(rig.guests.get('mover'));
    steady.sim = guestSim();
    mover.sim = guestSim();
    const play = (from: number, to: number) => {
      for (let t = from; t < to; t++) {
        bombard(sim, t);
        sim.step(0.05);
        rig.frame();
      }
    };
    play(0, 200);
    rig.cut('mover');
    play(200, 245);
    if (state === 'over') {
      sim.gameOver = true;
      rig.frame();
      assert.equal(rig.host._finalSnapshotSent, true);
    }
    const seen = mover.frames.length;
    const lost = rig.host._snapshotSeq - must(mover.applied.at(-1)).netSeq;
    assert.ok(lost > 10, `${lost} snapshots lost`);
    // While the messages sent again fill the buffer, the old acks arrive before a snapshot can go out.
    rig.move('mover', state === 'running');
    // A paused or finished match has no more frames.
    if (state === 'running') {
      play(245, 255);
      mover.down.full = false;
      play(255, 300);
    }
    rig.drain();

    const frames = mover.frames.slice(seen);
    assert.ok(!frames[0].delta, 'starts from a full snapshot');
    assert.ok(
      must(frames[0].events).some((e) => e.k === 'crater'),
      'with the events lost in the move'
    );
    assert.equal(mover.refusals, 0, 'no delta builds on a lost snapshot');
    if (state === 'running') assert.ok(must(frames.at(-1)).delta, 'and goes on with deltas');
    assert.deepEqual(lastingState(must(mover.sim)), lastingState(must(steady.sim)));
    const last = must(mover.applied.at(-1));
    assert.equal(last.netSeq, rig.host._snapshotSeq);
    assert.deepEqual(stateOf(last.snap), stateOf(sim.packNetSnapshot(0)));
    assert.equal(must(mover.sim).gameOver, state === 'over');
  });
}

test('an unacknowledged packet cannot become an unordered delta or event baseline', () => {
  const sim = busySim();
  const rig = makeRig(sim, ['player']);
  rig.host.room.unorderedSnapshots = true;
  const guest = must(rig.guests.get('player'));
  const send = (now: number) => rig.host.broadcastSnapshot(asSimLike(sim), { force: true, now });
  send(1000);
  rig.drain();
  assert.equal(guest.applied.length, 1);
  sim.step();
  const first = guest.applied[0];
  sim._netEvents.push({ k: 'crater', x: 5, z: 8, seq: ++sim._netEventSeq });
  send(1100);
  guest.down = new Link(Infinity, 1); // Drop every fragment of this datagram.
  sim.step();
  send(1200);
  rig.drain();
  const next = must(guest.frames.at(-1));
  assert.equal(next.baseNetSeq, first.netSeq);
  assert.equal(next.eventsAfter, first.snap.eventSeq);
  assert.ok(next.events?.some((event) => event.k === 'crater'));
  assert.equal(guest.refusals, 0);
});
