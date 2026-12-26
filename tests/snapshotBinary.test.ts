import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vite-plus/test';
import { Simulation } from '../src/game/simulation.js';
import { MAPGEN_VERSION, type NetSnapshot } from '../src/game/types.js';
import { reconstructFullNetSnapshot } from '../src/game/sim/netCommands.js';
import {
  P2PRoom,
  CHANNEL_MAX_BUFFERED_BYTES,
  SNAPSHOT_BACKPRESSURE_BYTES,
  type DataChannelLike,
  type PeerConnectionLike,
} from '../src/net/p2p.js';
import { decodeBinarySnapshot, encodeBinarySnapshot } from '../src/net/snapshotBinary.js';
import { SnapshotAssembler, snapshotFrames } from '../src/net/snapshotFrames.js';
import { FIELD_NAMES, STRING_VALUES } from '../src/net/snapshotSymbols.js';
import { must } from './simBatchHelpers.js';

function fixture(): NetSnapshot {
  return {
    mapgenVersion: MAPGEN_VERSION,
    tick: 50,
    time: 2.5,
    winner: null,
    gameOver: false,
    netSeq: 0xffffffff,
    serverTime: 1740000000012,
    teams: [],
    buildings: [],
    units: [[1, 'harvester', undefined, false, true, null, '', '😺', '\uFEFFbog', 'Дрон', '风', 'IDLE']],
    events: [
      {
        kind: 'unknown',
        invisible: undefined,
        '🇺🇦': '無線',
        many: Object.fromEntries(Array.from({ length: 40 }, (_, i) => ['a' + i, i])),
      },
    ],
  };
}

test('v1 snapshot symbols stay stable and encode exact JSON numeric and string semantics', () => {
  const digest = createHash('sha256')
    .update(JSON.stringify([FIELD_NAMES, STRING_VALUES]))
    .digest('hex');
  assert.equal(digest, '221636c3db10dd8f7896b8caf72850e4a3ed4003f22c81f1b7c0187fa65bb8fa');
  const input = fixture();
  input.units.push([
    -2147483649,
    -2147483648,
    -32769,
    -32768,
    -1,
    -0,
    0,
    63,
    127,
    128,
    32767,
    32768,
    2147483647,
    2147483648,
    -163.84,
    491.51,
    491.52,
    1.005,
    Math.PI,
    Number.MIN_VALUE,
    Number.MAX_VALUE,
    NaN,
    Infinity,
    -Infinity,
  ]);
  input.units.push(Array.from({ length: 310 }, (_, i) => i / 100));
  const bytes = must(encodeBinarySnapshot(input));
  assert.equal(JSON.stringify(decodeBinarySnapshot(bytes)), JSON.stringify(input));
  const keep = bytes.slice();
  const other = fixture();
  other.units.push(['x'.repeat(36000)]);
  assert.ok(encodeBinarySnapshot(other));
  assert.deepEqual(bytes, keep);
  const raw = { ...input, units: [['\ud800', '水'.repeat(30000)]] };
  assert.deepEqual(decodeBinarySnapshot(must(encodeBinarySnapshot(raw))), JSON.parse(JSON.stringify(raw)));
  const cycle: unknown[] = [];
  cycle.push(cycle);
  assert.equal(encodeBinarySnapshot({ ...input, units: [cycle] }), null);
});

function numericSnapshot(row: unknown[]): NetSnapshot {
  return {
    tick: 1,
    time: 0,
    winner: null,
    gameOver: false,
    teams: [],
    buildings: [],
    units: [row],
  };
}

test('mixed numeric rows retain their V1 tags, widths and little-endian bytes', () => {
  const snapshot = numericSnapshot([127, -1, -2, 128, 32768, -163.84, 0.25, 491.51, 0.125]);
  const bytes = must(encodeBinarySnapshot(snapshot));
  const tail = new Uint8Array(
    [
      [129, 137], // one row, nine columns
      [127, 203], // small integer, minus one
      [200, 254, 255, 200, 128, 0], // two signed shorts
      [199, 0, 128, 0, 0], // signed integer
      [201, 0, 0, 201, 25, 64, 201, 255, 255], // biased hundredths
      [202, 0, 0, 0, 0, 0, 0, 192, 63], // float64
    ].flat()
  );
  assert.deepEqual(bytes.slice(-tail.length), tail);
  assert.deepEqual(decodeBinarySnapshot(bytes), snapshot);
});

test('compact numeric tags respect the depth limit and the packet view', () => {
  for (const [value, width] of [
    [1, 1],
    [-2, 3],
    [1.25, 3],
  ]) {
    // Root, unit list and row place the first number at depth three.
    let row: unknown[] = [value];
    for (let depth = 3; depth < 48; depth++) row = [row];
    const snapshot = numericSnapshot(row);
    const bytes = must(encodeBinarySnapshot(snapshot));
    const storage = new Uint8Array(bytes.length + 5);
    storage.set(bytes, 3);
    assert.deepEqual(decodeBinarySnapshot(storage.subarray(3, 3 + bytes.length)), snapshot);
    assert.equal(decodeBinarySnapshot(storage.subarray(3, 3 + bytes.length - 1)), null);

    // Add a one-element list just before the last value on the wire.
    const start = bytes.length - width;
    storage.set(bytes.subarray(start), 4 + start);
    storage[3 + start] = 129;
    assert.equal(decodeBinarySnapshot(storage.subarray(3, 4 + bytes.length)), null);
    assert.equal(encodeBinarySnapshot(numericSnapshot([row])), null);
  }
});

test('short escaped keys handle collisions and fall back to Unicode without aliasing earlier packets', () => {
  const snap = fixture();
  const first = 'a-01-z';
  const second = 'a-02-z';
  const values = ['', 'a\0z', 'a'.repeat(64), 'a'.repeat(65), 'ascii then 水', 'a\ud800', '😀'];
  const prior = [];
  for (let i = 0; i < values.length; i++) {
    const value = values[i];
    const row = { [first]: value, [second]: i, ['abc' + value]: value, ['Д' + i]: first };
    snap.units = [[i, 'scout', row]];
    const decoded = must(decodeBinarySnapshot(must(encodeBinarySnapshot(snap))));
    prior.push(decoded.units);
    assert.deepEqual(decoded.units, snap.units);
  }
  assert.deepEqual(prior[0], [[0, 'scout', { [first]: '', [second]: 0, abc: '', Д0: first }]]);
});

test('binary keyframes and nonconsecutive deltas preserve reconstructed snapshots', () => {
  const sim = new Simulation({ mapId: 'rustbasin', seed: 95, enableAI: false });
  const base = sim.packNetSnapshot();
  base.netSeq = 11;
  const roundTrip = (snap: NetSnapshot) => must(decodeBinarySnapshot(must(encodeBinarySnapshot(snap))));
  const wireBase = roundTrip(base);
  assert.deepEqual(wireBase, JSON.parse(JSON.stringify(base)));
  for (let i = 0; i < 25; i++) sim.step();
  const delta = sim.packNetSnapshot(base.eventSeq, base);
  const rebuilt = reconstructFullNetSnapshot(wireBase, roundTrip(delta));
  assert.deepEqual(rebuilt, reconstructFullNetSnapshot(wireBase, JSON.parse(JSON.stringify(delta))));
});

test('partial, oversize, malformed and unknown frames cannot complete a snapshot', () => {
  const reader = new SnapshotAssembler();
  const payload = must(encodeBinarySnapshot({ ...fixture(), units: [['x'.repeat(51000)]] }));
  const frames = must(snapshotFrames(payload));
  assert.equal(frames.length, 4);
  assert.equal(snapshotFrames(new Uint8Array(CHANNEL_MAX_BUFFERED_BYTES)), null);
  assert.equal(reader.push(frames[0].buffer), null);
  assert.equal(reader.push(frames[2].buffer), null);
  assert.equal(reader.push(frames[3].buffer), null);
  assert.equal(reader.push(frames[0].buffer, 2), null);
  const corrupt = frames[0].slice();
  new DataView(corrupt.buffer).setUint32(4, 0xffffffff);
  assert.equal(reader.push(corrupt.buffer), null);
  assert.equal(reader.push(frames[0].buffer.slice(0, 8)), null);
  const received = frames.map((f) => reader.push(f.buffer));
  assert.deepEqual(received.at(-1), payload);
  assert.ok(received.slice(0, -1).every((v) => v === null));
  assert.equal(decodeBinarySnapshot(payload.subarray(0, payload.length - 1)), null);
  assert.equal(decodeBinarySnapshot(Uint8Array.of(160, 0)), null);
  assert.equal(
    decodeBinarySnapshot(Uint8Array.of(161, 255, 9, 0, ...new TextEncoder().encode('__proto__'), 192)),
    null
  );
});

/** Text that does not pack, so the message stays large. */
function noise(length: number): string {
  let seed = 1;
  return Array.from({ length }, () => {
    seed = Math.imul(seed, 48271) & 0x7fffffff;
    return String.fromCharCode(33 + ((seed >> 8) % 94));
  }).join('');
}

function channel(room: P2PRoom, id: string, role: 'host' | 'guest') {
  const writes: Array<string | ArrayBuffer> = [];
  const dc: DataChannelLike = {
    readyState: 'open',
    binaryType: 'blob',
    bufferedAmount: 0,
    send: (data) => writes.push(data),
    close: () => {},
    onmessage: null,
    onerror: null,
    onopen: null,
    onclose: null,
  };
  const peer = room._registerPeer(id, { pc: {} as PeerConnectionLike, dc, role, callsign: id, transport: 'manual' });
  room._attachDataChannel(peer, dc);
  const hello = JSON.parse(writes[0] as string);
  writes.length = 0;
  return { peer, dc, writes, hello };
}

test('binary-only rooms refuse incompatible formats before gameplay', () => {
  const errors: Error[] = [];
  const host = new P2PRoom({ onError: (err) => errors.push(err) });
  host.role = 'host';
  for (const snapshotCodec of [undefined, 3, 99]) {
    const peer = channel(host, 'guest', 'guest');
    peer.dc.onmessage?.({ data: JSON.stringify({ __p2p: 'hello', snapshotCodec }) });
    assert.equal(host.getPeers().length, 0);
  }
  assert.equal(errors.length, 3);
});

test('binary-only rooms reject guest snapshot input and respect whole-snapshot backpressure', () => {
  let inbound = 0;
  const host = new P2PRoom({ onMessage: () => inbound++ });
  host.role = 'host';
  const modern = channel(host, 'modern', 'guest');
  const ids = ['modern'];
  const snap = fixture();
  assert.equal(modern.dc.binaryType, 'arraybuffer');
  assert.equal(modern.hello.snapshotCodec, 5);
  assert.deepEqual(host.sendSnapshotGroup(ids, snap).delivered, ids);
  const binary = modern.writes[0];
  assert.ok(binary instanceof ArrayBuffer);
  modern.dc.onmessage?.({ data: binary });
  assert.equal(inbound, 0);
  const guest = new P2PRoom({
    onMessage: (_, msg) => {
      inbound++;
      assert.deepEqual(msg, { t: 'snap', snap: JSON.parse(JSON.stringify(snap)) });
    },
  });
  guest.role = 'guest';
  guest.hostPeerId = 'authority';
  const remote = channel(guest, 'authority', 'host');
  remote.dc.onmessage?.({ data: binary });
  assert.equal(inbound, 0);
  remote.dc.onmessage?.({ data: JSON.stringify(modern.hello) });
  remote.dc.onmessage?.({ data: binary });
  assert.equal(inbound, 1);

  modern.writes.length = 0;
  const big = { ...snap, units: [[noise(58000)]] };
  modern.dc.bufferedAmount = SNAPSHOT_BACKPRESSURE_BYTES;
  assert.deepEqual(
    host.sendSnapshotGroup(['modern'], big, { maxBufferedBytes: SNAPSHOT_BACKPRESSURE_BYTES }).delivered,
    []
  );
  modern.dc.bufferedAmount = CHANNEL_MAX_BUFFERED_BYTES - 20000;
  assert.deepEqual(host.sendSnapshotGroup(['modern'], big).delivered, []);
  assert.equal(modern.writes.length, 0);
  modern.dc.bufferedAmount = 0;
  assert.deepEqual(host.sendSnapshotGroup(['modern'], big).delivered, ['modern']);
  assert.equal(modern.writes.length, 4);
  assert.equal(host.sendSnapshotGroup(ids, { ...snap, units: [['x'.repeat(CHANNEL_MAX_BUFFERED_BYTES)]] }).bytes, 0);
});

test('snapshots use explicit per-peer compression dictionaries and recover from packet loss', () => {
  const host = new P2PRoom({});
  host.role = 'host';
  const received = new Map<string, unknown[]>();
  const links = ['a', 'b'].map((id) => {
    const out = channel(host, id, 'guest');
    const got: unknown[] = [];
    received.set(id, got);
    const room = new P2PRoom({ onMessage: (_, msg) => got.push((msg as { snap: unknown }).snap) });
    room.role = 'guest';
    room.hostPeerId = 'authority';
    const { dc } = channel(room, 'authority', 'host');
    dc.onmessage?.({ data: JSON.stringify(out.hello) });
    const pump = (damage = false) => {
      for (const data of out.writes.splice(0)) {
        if (damage) new Uint8Array(data as ArrayBuffer)[17] ^= 1;
        dc.onmessage?.({ data });
      }
    };
    return { ...out, id, pump };
  });
  const [a, b] = links;
  const delta = (netSeq: number): NetSnapshot =>
    ({ ...fixture(), netSeq, baseNetSeq: netSeq >= 6 ? 6 : 1, delta: true }) as NetSnapshot;
  const plain = (snap: NetSnapshot): unknown => JSON.parse(JSON.stringify(snap));

  const first = host.sendSnapshotGroup(['a', 'b'], delta(1));
  const second = host.sendSnapshotGroup(['a'], delta(2));
  assert.ok(second.bytes < first.bytes / 3, `${second.bytes} of ${first.bytes} bytes`);
  // b missed one. Both peers can still decode against acknowledged snapshot one.
  host.sendSnapshotGroup(['a', 'b'], delta(3));
  for (const link of links) link.pump();
  assert.deepEqual(received.get('a'), [1, 2, 3].map(delta).map(plain));
  assert.deepEqual(received.get('b'), [1, 3].map(delta).map(plain));

  // A send that fails halfway must not become something the next snapshot refers to.
  const { send } = a.dc;
  let left = 1;
  a.dc.send = (data) => {
    if (left-- === 0) throw new Error('closed');
    send(data);
  };
  assert.deepEqual(host.sendSnapshotGroup(['a'], { ...delta(4), units: [[noise(40000)]] }).delivered, []);
  a.dc.send = send;
  host.sendSnapshotGroup(['a'], delta(5));
  a.pump();
  assert.deepEqual(received.get('a')?.at(-1), plain(delta(5)));

  host.sendSnapshotGroup(['b'], delta(4));
  b.pump(true);
  host.sendSnapshotGroup(['b'], delta(5));
  b.pump();
  assert.deepEqual(received.get('b')?.slice(-2), [null, plain(delta(5))]);
  host.sendSnapshotGroup(['b'], { ...fixture(), netSeq: 6 });
  host.sendSnapshotGroup(['b'], delta(7));
  b.pump();
  assert.deepEqual(received.get('b')?.slice(-2), [plain({ ...fixture(), netSeq: 6 }), plain(delta(7))]);

  // A replaced connection starts afresh on both sides.
  assert.ok(b.peer.lastSnapshot);
  host._attachDataChannel(b.peer, b.dc);
  assert.equal(b.peer.lastSnapshot, undefined);
});

test('a dedicated unreliable channel reassembles interleaved out-of-order snapshots without blocking control', () => {
  const host = new P2PRoom();
  host.role = 'host';
  const sender = channel(host, 'remote', 'guest');
  sender.dc.label = 'malfuture';
  const frames: Array<string | ArrayBuffer> = [];
  sender.peer.pc.createDataChannel = (label, opts) => {
    assert.equal(label, 'malfuture-snap');
    assert.deepEqual(opts, { ordered: false, maxRetransmits: 0 });
    return { ...sender.dc, label, send: (data) => frames.push(data) };
  };
  const received: number[] = [];
  const guest = new P2PRoom({ onMessage: (_, msg) => received.push((msg as { snap: NetSnapshot }).snap.netSeq!) });
  guest.role = 'guest';
  guest.hostPeerId = 'host';
  const receiver = channel(guest, 'host', 'host');
  sender.dc.onmessage?.({ data: JSON.stringify(receiver.hello) });
  receiver.dc.onmessage?.({ data: JSON.stringify(sender.hello) });
  const rx = { ...receiver.dc, label: 'malfuture-snap' };
  receiver.peer.pc.ondatachannel?.({ channel: rx });
  const send = (netSeq: number) => {
    host.sendSnapshotGroup(['remote'], { ...fixture(), netSeq, units: [[noise(53000)]] });
    return frames.splice(0);
  };
  const lost = send(1);
  const newer = send(2);
  assert.ok(lost.length > 2);
  assert.equal(sender.writes.length, 0);
  host.send('remote', { t: 'cmd_ack' });
  host.send('remote', { t: 'replay_chunk' });
  assert.equal(sender.writes.length, 2);
  for (const data of [lost[0], newer[2], ...newer.reverse()]) rx.onmessage?.({ data });
  assert.deepEqual(received, [2]);
  host.close();
  guest.close();
});
