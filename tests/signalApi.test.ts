import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  createMemorySignalStore,
  createSignalHandler,
  createUpstashSignalStore,
  SIGNAL_RATE_LIMIT_MAX,
  validateDataChannelSdp,
  type SignalRequest,
  type SignalResponse,
  type SignalStore,
} from '../api/signal.js';
import { createUpstashClient } from '../api/_http.js';
import { PeerLink, SilenceMeter } from '../src/net/peerLink.js';
import { DEFAULT_TRACKERS, P2PRoom, generatePeerId, generateRoomCode } from '../src/net/p2p.js';
import { snapshotFrames } from '../src/net/snapshotFrames.js';

// The virtual-clock transport fixtures model browsers without ML-DSA. Native
// crypto jobs run on a real worker pool outside the fake timer scheduler.
vi.mock(import('../src/net/pqc.js'), async (original) => ({
  ...(await original()),
  detectWebCryptoPqcSupport: vi.fn(async () => ({
    supported: false,
    mlDsa65: false,
    mlKem768: false,
    x25519: false,
    hybridKem: false,
  })),
}));

const VALID_DC_SDP = [
  'v=0',
  'o=- 123456 2 IN IP4 127.0.0.1',
  's=-',
  't=0 0',
  'm=application 9 UDP/DTLS/SCTP webrtc-datachannel',
  'c=IN IP4 0.0.0.0',
  'a=ice-ufrag:abcd',
  'a=ice-pwd:1234567890abcdef12345678',
  'a=fingerprint:sha-256 AA:BB:CC:DD',
  'a=setup:actpass',
  'a=sctp-port:5000',
].join('\r\n');

async function invokeSignal(
  handler: ReturnType<typeof createSignalHandler>,
  body: Record<string, unknown>,
  headers: Record<string, string> = {}
): Promise<{ status: number; json: Record<string, unknown> }> {
  const req = {
    method: 'POST',
    headers: {
      origin: 'https://malfuture.com',
      'sec-fetch-site': 'same-origin',
      'x-malfuture-signal': '1',
      'x-forwarded-for': '203.0.113.10',
      ...headers,
    },
    body,
    socket: { remoteAddress: '203.0.113.10' },
  } as unknown as SignalRequest;

  let statusCode = 200;
  let raw = '';
  const res = {
    set statusCode(v: number) {
      statusCode = v;
    },
    get statusCode() {
      return statusCode;
    },
    setHeader() {},
    end(chunk?: string) {
      if (typeof chunk === 'string') raw += chunk;
    },
  } as unknown as SignalResponse;

  await handler(req, res);
  return { status: statusCode, json: raw ? (JSON.parse(raw) as Record<string, unknown>) : {} };
}

test('DEFAULT_TRACKERS drops third-party WebTorrent trackers completely', () => {
  assert.equal(DEFAULT_TRACKERS.length, 0);
});

test('api/signal enforces Origin, Fetch Metadata, header, roomCode, peerId, and DataChannel-only SDP lockdowns', async () => {
  const store = createMemorySignalStore();
  const handler = createSignalHandler({ store, allowLocalhost: false, allowVercelPreviews: false });
  const roomCode = generateRoomCode();
  const hostPeer = generatePeerId();
  const guestPeer = generatePeerId();

  // 1. Origin / header / Fetch Metadata lockdowns
  assert.equal(
    (await invokeSignal(handler, { action: 'host', roomCode, peerId: hostPeer }, { origin: 'https://evil.example' }))
      .status,
    403,
    'Third-party origin rejected'
  );
  assert.equal(
    (await invokeSignal(handler, { action: 'host', roomCode, peerId: hostPeer }, { origin: '' })).status,
    403,
    'Missing origin rejected'
  );
  assert.equal(
    (await invokeSignal(handler, { action: 'host', roomCode, peerId: hostPeer }, { 'x-malfuture-signal': '' })).status,
    403,
    'Missing custom signal header rejected'
  );
  assert.equal(
    (await invokeSignal(handler, { action: 'host', roomCode, peerId: hostPeer }, { 'sec-fetch-site': 'cross-site' }))
      .status,
    403,
    'Cross-site fetch rejected'
  );

  // 2. Non-MALFUTURE roomCode / peerId rejected
  assert.equal(
    (await invokeSignal(handler, { action: 'host', roomCode: 'BITTORRENT-HASH', peerId: hostPeer })).status,
    400
  );
  assert.equal((await invokeSignal(handler, { action: 'host', roomCode, peerId: 'generic-peer' })).status, 400);

  // 3. Guest cannot submit offer to unregistered room
  const noRoom = await invokeSignal(handler, {
    action: 'offer',
    roomCode,
    peerId: guestPeer,
    offerId: 'S:test1234',
    offer: { type: 'offer', sdp: VALID_DC_SDP },
  });
  assert.equal(noRoom.status, 404);

  // 4. Host registers room; hijack without secret is rejected (409)
  const hostSecret = 'ab'.repeat(16);
  const hosted = { action: 'host', roomCode, peerId: hostPeer, maxPeers: 6 };
  const hostRes = await invokeSignal(handler, { ...hosted, hostSecret });
  assert.equal(hostRes.status, 200);

  const hijackRes = await invokeSignal(handler, {
    ...hosted,
    peerId: generatePeerId(),
    hostSecret: 'cd'.repeat(16),
  });
  assert.equal(hijackRes.status, 409, 'Room hijacking without hostSecret blocked');

  // 5. Audio/Video SDPs rejected; DataChannel-only SDP accepted & preserves RFC 4566 trailing \r\n
  const validSdpCheck = validateDataChannelSdp(VALID_DC_SDP);
  assert.equal(validSdpCheck.ok, true);
  if (validSdpCheck.ok) {
    assert.equal(validSdpCheck.sdp.endsWith('\r\n'), true, 'Chrome WebRTC requires trailing CRLF on SDP');
  }
  const videoSdp = `${VALID_DC_SDP}\r\nm=video 9 UDP/TLS/RTP/SAVPF 96\r\n`;
  assert.equal(validateDataChannelSdp(videoSdp).ok, false);
  const badOffer = await invokeSignal(handler, {
    action: 'offer',
    roomCode,
    peerId: guestPeer,
    offerId: 'S:video1234',
    offer: { type: 'offer', sdp: videoSdp },
  });
  assert.equal(badOffer.status, 400, 'Video SDP rejected');

  // 6. Cap at 6 distinct pending guest offers; 7th gets 429 ROOM_BUSY
  for (let i = 0; i < 6; i++) {
    const r = await invokeSignal(handler, {
      action: 'offer',
      roomCode,
      peerId: generatePeerId(),
      offerId: `S:offer${i}aaaa`,
      offer: { type: 'offer', sdp: VALID_DC_SDP },
    });
    assert.equal(r.status, 200, `Guest offer #${i + 1} accepted`);
  }
  const seventh = await invokeSignal(handler, {
    action: 'offer',
    roomCode,
    peerId: generatePeerId(),
    offerId: 'S:offer7aaaa',
    offer: { type: 'offer', sdp: VALID_DC_SDP },
  });
  assert.equal(seventh.status, 429, '7th pending guest offer rejected');

  // 7. Unauthorized poll fails (403); authorized Host reads all 6 offers
  assert.equal(
    (await invokeSignal(handler, { action: 'poll', roomCode, hostSecret: '0'.repeat(32), ackOffers: [] })).status,
    403
  );
  const drained = await invokeSignal(handler, { action: 'poll', roomCode, hostSecret, ackOffers: [] });
  assert.equal(drained.status, 200);
  assert.equal((drained.json.offers as unknown[]).length, 6);

  // 8. Host posts answer -> guest can read it again if the reply was lost
  const firstOffer = (drained.json.offers as Array<{ peerId: string; offerId: string }>)[0];
  const ansPost = await invokeSignal(handler, {
    action: 'answer',
    roomCode,
    hostSecret,
    toPeerId: firstOffer.peerId,
    offerId: firstOffer.offerId,
    answer: { type: 'answer', sdp: VALID_DC_SDP },
  });
  assert.equal(ansPost.status, 200);

  const take1 = await invokeSignal(handler, {
    action: 'poll_answer',
    roomCode,
    peerId: firstOffer.peerId,
    offerId: firstOffer.offerId,
  });
  assert.equal(take1.status, 200);
  assert.equal((take1.json.answer as { type: string }).type, 'answer');
  assert.equal(take1.json.hostPeerId, hostPeer);

  const take2 = await invokeSignal(handler, {
    action: 'poll_answer',
    roomCode,
    peerId: firstOffer.peerId,
    offerId: firstOffer.offerId,
  });
  assert.deepEqual(take2.json, take1.json, 'A lost answer reply can be asked for again');
  const otherOffer = await invokeSignal(handler, {
    action: 'poll_answer',
    roomCode,
    peerId: firstOffer.peerId,
    offerId: 'S:notmine123',
  });
  assert.equal(otherOffer.json.answer, null, 'The answer belongs to one offer');
});

type SignalFault = (action: string, json: Record<string, unknown>) => boolean;

/** Mock fetch routed to the api/signal handler. `loseReply` drops a reply after the server handled the request. */
function createSignalFetch(handler: ReturnType<typeof createSignalHandler>, loseReply?: SignalFault): typeof fetch {
  return (async (_url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const hdrs = (init?.headers || {}) as Record<string, string>;
    const { status, json } = await invokeSignal(handler, body, hdrs);
    if (loseReply?.(String(body.action), json)) throw new TypeError('Failed to fetch');
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => json,
    } as unknown as Response;
  }) as unknown as typeof fetch;
}

/** One network path between a guest and the host. While `dead`, it holds the messages back. */
interface MockPath {
  dead: boolean;
  held: Array<() => void>;
}

function setPathDead(path: MockPath, dead: boolean): void {
  path.dead = dead;
  if (!dead) for (const deliver of path.held.splice(0)) deliver();
}

/** Paired RTCPeerConnection/DataChannel stubs that open once the guest applies the host's answer. */
function createMockPeerConnections(paths: MockPath[] = [], live = new Set<unknown>()) {
  interface MockDc {
    onopen: (() => void) | null;
    onmessage: ((ev: { data: string }) => void) | null;
    readyState: string;
    send: (d: string) => void;
    close: () => void;
  }
  const offerRegistry = new Map<string, { guestDc: MockDc; peerDc?: MockDc }>();
  let seq = 0;

  const makeMockPC = () => {
    let localSdp = '';
    let remoteOfferTag = '';
    let createdDc: ReturnType<typeof makeDc> | null = null;
    const makeDc = () => {
      const dc = {
        readyState: 'connecting',
        onopen: null as (() => void) | null,
        onmessage: null as ((ev: { data: string }) => void) | null,
        onclose: null as (() => void) | null,
        onerror: null as (() => void) | null,
        _peer: null as unknown as { readyState: string; onmessage: ((ev: { data: string }) => void) | null },
        _path: { dead: false, held: [] } as MockPath,
        send(data: string) {
          const deliver = () => {
            if (dc._peer && dc._peer.readyState === 'open') dc._peer.onmessage?.({ data });
          };
          if (dc._path.dead) dc._path.held.push(deliver);
          else deliver();
        },
        close() {
          dc.readyState = 'closed';
        },
      };
      return dc;
    };

    const pc = {
      iceGatheringState: 'complete',
      connectionState: 'connected',
      localDescription: null as { type: string; sdp: string } | null,
      ondatachannel: null as ((ev: { channel: ReturnType<typeof makeDc> }) => void) | null,
      onicecandidate: null,
      onconnectionstatechange: null,
      oniceconnectionstatechange: null,
      createDataChannel() {
        createdDc = makeDc();
        return createdDc;
      },
      async createOffer() {
        const tag = `G${++seq}`;
        localSdp = `${VALID_DC_SDP}\r\na=malf-tag:${tag}`;
        if (createdDc) offerRegistry.set(tag, { guestDc: createdDc });
        return { type: 'offer', sdp: localSdp };
      },
      async setLocalDescription(desc: { type: string; sdp: string }) {
        pc.localDescription = desc;
      },
      async setRemoteDescription(desc: { type: string; sdp: string }) {
        const m = desc.sdp.match(/a=malf-tag:(G\d+)/);
        if (m) remoteOfferTag = m[1];
        if (desc.type === 'answer' && m) {
          const pair = offerRegistry.get(m[1]);
          if (pair && pair.peerDc) {
            pair.guestDc.readyState = 'open';
            pair.peerDc.readyState = 'open';
            pair.guestDc.onopen?.();
            pair.peerDc.onopen?.();
          }
        }
      },
      async createAnswer() {
        const hostDc = makeDc();
        const pair = offerRegistry.get(remoteOfferTag);
        if (pair) {
          pair.peerDc = hostDc;
          (pair.guestDc as ReturnType<typeof makeDc>)._peer = hostDc;
          hostDc._peer = pair.guestDc;
          hostDc._path = (pair.guestDc as ReturnType<typeof makeDc>)._path;
          paths.push(hostDc._path);
          pc.ondatachannel?.({ channel: hostDc });
        }
        return { type: 'answer', sdp: `${VALID_DC_SDP}\r\na=malf-tag:${remoteOfferTag}` };
      },
      close() {
        live.delete(pc);
      },
    };
    live.add(pc);
    return pc;
  };
  return makeMockPC;
}

test('P2PRoom connects 6 simultaneous guests to 1 Host cleanly via first-party /api/signal', async () => {
  const store = createMemorySignalStore();
  const handler = createSignalHandler({ store, allowLocalhost: false, allowVercelPreviews: false });

  const mockSignalFetch = createSignalFetch(handler);
  const makeMockPC = createMockPeerConnections();

  const host = new P2PRoom({
    maxPeers: 6,
    enableBroadcastChannel: false,
    enableTrackers: false,
    enableSignal: true,
    signalFetch: mockSignalFetch,
    createPeerConnection: makeMockPC as never,
  });
  const joinedOnHost: string[] = [];
  host.onPeerJoined = (p) => joinedOnHost.push(p.peerId);

  const info = await host.hostRoom('ObserverHost');
  assert.ok(info, 'hostRoom must return room info');
  const guests: P2PRoom[] = [];
  const guestConnected: boolean[] = [];

  for (let i = 0; i < 6; i++) {
    const g = new P2PRoom({
      enableBroadcastChannel: false,
      enableTrackers: false,
      enableSignal: true,
      signalFetch: mockSignalFetch,
      createPeerConnection: makeMockPC as never,
    });
    g.onPeerJoined = () => guestConnected.push(true);
    guests.push(g);
  }

  // All 6 guests join simultaneously!
  await Promise.all(guests.map((g, i) => g.joinRoom(info.roomCode, `Bot-${i + 1}`)));

  const deadline = Date.now() + 5000;
  while (Date.now() < deadline && (joinedOnHost.length < 6 || guestConnected.length < 6)) {
    await new Promise((r) => setTimeout(r, 50));
  }

  try {
    assert.equal(joinedOnHost.length, 6, 'Host must connect all 6 simultaneous guests');
    assert.equal(guestConnected.length, 6, 'All 6 guests must open DataChannel to Host');
    assert.equal(host.getStatus().trackerConnectedCount, 1, 'Host reports active signal link');
  } finally {
    host.close();
    for (const g of guests) g.close();
  }
});

/** Just enough of the Upstash REST API for the signal store. `log` gets every command, one list per request. */
function createFakeUpstash(log: string[][] = []): typeof fetch {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const expiry = new Map<string, number>();
  const forget = (key: string) => {
    strings.delete(key);
    hashes.delete(key);
    expiry.delete(key);
  };
  const run = (cmd: string[]): unknown => {
    const [name, key, ...args] = cmd;
    if (Date.now() >= (expiry.get(key) ?? Infinity)) forget(key);
    const hash = hashes.get(key) ?? new Map<string, string>();
    switch (name) {
      case 'TIME': {
        const now = Date.now();
        return [String(Math.floor(now / 1000)), String((now % 1000) * 1000)];
      }
      case 'GET':
        return strings.get(key) ?? null;
      case 'SET':
        if (args.includes('NX') && strings.has(key)) return null;
        strings.set(key, args[0]);
        expiry.set(key, Date.now() + Number(args[2]) * 1000);
        return 'OK';
      case 'INCR':
        strings.set(key, String(Number(strings.get(key) || 0) + 1));
        return Number(strings.get(key));
      case 'EXPIRE':
        if (args[1] === 'NX' && expiry.has(key)) return 0;
        expiry.set(key, Date.now() + Number(args[0]) * 1000);
        return 1;
      case 'DEL':
        forget(key);
        return 1;
      case 'HSET':
        hashes.set(key, hash.set(args[0], args[1]));
        return 1;
      case 'HDEL':
        return args.filter((field) => hash.delete(field)).length;
      case 'HGET':
        return hash.get(args[0]) ?? null;
      case 'HGETALL':
        return [...hash].flat();
      default:
        throw new Error(`Unexpected command ${name}`);
    }
  };
  return (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
    log.push((url.endsWith('/pipeline') ? body : [body]).map((cmd: string[]) => cmd[0]));
    const reply = url.endsWith('/pipeline')
      ? body.map((cmd: string[]) => ({ result: run(cmd) }))
      : { result: run(body) };
    return new Response(JSON.stringify(reply));
  }) as unknown as typeof fetch;
}

const STORES: Array<[string, () => SignalStore]> = [
  ['memory', () => createMemorySignalStore()],
  ['Upstash', () => createUpstashSignalStore('https://store.example', 'token')],
];

for (const [name, createStore] of STORES) {
  test(`${name} store keeps an offer until the host names it, and only then`, async () => {
    vi.stubGlobal('fetch', createFakeUpstash());
    try {
      const handler = createSignalHandler({ store: createStore() });
      const roomCode = generateRoomCode();
      const guest = generatePeerId();
      const hostSecret = 'ab'.repeat(16);
      const hosted = { action: 'host', roomCode, peerId: generatePeerId(), hostSecret };
      assert.equal((await invokeSignal(handler, hosted)).status, 200);
      assert.equal((await invokeSignal(handler, hosted)).status, 200, 'The host can register again');
      const stolen = await invokeSignal(handler, { ...hosted, hostSecret: 'cd'.repeat(16) });
      assert.equal(stolen.status, 409, 'Another secret cannot take the room');

      const offer = (offerId: string, peerId = guest) =>
        invokeSignal(handler, {
          action: 'offer',
          roomCode,
          peerId,
          offerId,
          offer: { type: 'offer', sdp: VALID_DC_SDP },
        });
      const poll = async (ackOffers: unknown[]) => {
        const { json } = await invokeSignal(handler, { action: 'poll', roomCode, hostSecret, ackOffers });
        return (json.offers as Array<{ offerId: string }>).map((o) => o.offerId);
      };
      const ack = (offerId: string) => [{ peerId: guest, offerId }];

      await offer('S:first');
      assert.deepEqual(await poll([]), ['S:first']);
      assert.deepEqual(await poll([null, 7, { peerId: guest }]), ['S:first'], 'Repeated until named');

      // A newer offer lands between the poll and its acknowledgement.
      await offer('S:second');
      assert.deepEqual(await poll(ack('S:first')), ['S:second'], 'The newer offer survives');
      assert.deepEqual(await poll(ack('S:second')), []);
      assert.deepEqual(await poll([]), [], 'A named offer is gone');

      // Offers waiting for an acknowledgement count once per peer towards the cap.
      for (let i = 0; i < 6; i++) await offer(`S:cap${i}aa`, i === 0 ? guest : generatePeerId());
      assert.equal((await offer('S:capagain')).status, 200, 'A peer may replace its own offer');
      assert.equal((await offer('S:cap7aaa', generatePeerId())).status, 429);
      assert.equal((await poll(ack('S:capagain'))).length, 5);
      assert.equal((await offer('S:cap7aaa', generatePeerId())).status, 200, 'Acknowledging makes room');

      await invokeSignal(handler, { action: 'close', roomCode, hostSecret });
      await invokeSignal(handler, hosted);
      assert.deepEqual(await poll([]), [], 'Closing the room drops its offers');

      const answered = { action: 'answer', roomCode, hostSecret, toPeerId: guest, offerId: 'S:mine' };
      await invokeSignal(handler, { ...answered, answer: { type: 'answer', sdp: VALID_DC_SDP } });
      const read = async (offerId: string) =>
        (await invokeSignal(handler, { action: 'poll_answer', roomCode, peerId: guest, offerId })).json.answer;
      assert.equal(await read('S:other'), null);
      assert.ok(await read('S:mine'));
      assert.ok(await read('S:mine'), 'A lost answer reply can be asked for again');
    } finally {
      vi.unstubAllGlobals();
    }
  });
}

for (const [name, createStore] of STORES) {
  test(`${name} store: polls keep a room open, offers pass after a minute, and a guest cannot revive a room`, async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', createFakeUpstash());
    try {
      const store = createStore();
      const handler = createSignalHandler({ store });
      const room = { roomCode: generateRoomCode(), hostSecret: 'ab'.repeat(16) };
      const poll = () => invokeSignal(handler, { action: 'poll', ...room, ackOffers: [] });
      const offer = (peerId = generatePeerId()) =>
        invokeSignal(handler, {
          action: 'offer',
          roomCode: room.roomCode,
          peerId,
          offerId: 'S:late',
          offer: { type: 'offer', sdp: VALID_DC_SDP },
        });
      await invokeSignal(handler, { action: 'host', ...room, peerId: generatePeerId() });
      for (let i = 0; i < 60; i++) {
        await vi.advanceTimersByTimeAsync(20_000);
        assert.equal((await poll()).status, 200, `open after ${(i + 1) * 20} s`);
      }

      for (let i = 0; i < 6; i++) await offer();
      assert.equal((await offer()).status, 429);
      await vi.advanceTimersByTimeAsync(61_000);
      assert.equal((await offer()).status, 200, 'old offers do not fill the room');
      assert.equal(((await poll()).json.offers as unknown[]).length, 1);

      // The host is gone. Its guest goes on asking.
      const guest = generatePeerId();
      for (let i = 0; i < 12; i++) {
        await vi.advanceTimersByTimeAsync(25_000);
        await offer(guest);
      }
      assert.equal((await offer(guest)).status, 404);
      const record = { peerId: guest, offerId: 'S:race', sdp: VALID_DC_SDP, createdAt: Date.now() };
      await store.putOffer(room.roomCode, record, 6, 60);
      assert.equal(await store.readRoom(room.roomCode), null, 'an offer alone makes no room');
    } finally {
      vi.unstubAllGlobals();
      vi.useRealTimers();
    }
  });
}

test('an open lobby costs one store command per poll and one short write a minute', async () => {
  vi.useFakeTimers();
  const log: string[][] = [];
  vi.stubGlobal('fetch', createFakeUpstash(log));
  const signalFetch = createSignalFetch(createSignalHandler({ store: STORES[1][1]() }));
  const host = new P2PRoom({ enableBroadcastChannel: false, enableTrackers: false, enableSignal: true, signalFetch });
  const commandsIn = async (ms: number) => {
    log.length = 0;
    await vi.advanceTimersByTimeAsync(ms);
    return log.flat().length;
  };
  try {
    await host.hostRoom('Host');
    await commandsIn(5000);
    const visible = await commandsIn(600_000);
    assert.ok(visible >= 460 && visible <= 485, `${visible} commands in 10 minutes`);
    assert.ok(log.every((trip) => ['HGETALL', 'HSET EXPIRE'].includes(trip.join(' '))));

    vi.stubGlobal('document', { hidden: true });
    const stillFast = await commandsIn(290_000);
    assert.ok(stillFast >= 220, 'a host who has just switched to a chat window is found as fast');
    await commandsIn(20_000);
    const hidden = await commandsIn(600_000);
    assert.ok(hidden >= 195 && hidden <= 225, `${hidden} commands in 10 hidden minutes`);
    vi.stubGlobal('document', { hidden: false });
    await commandsIn(5000);
    assert.ok((await commandsIn(60_000)) >= 45, 'fast again once the page is back');
  } finally {
    host.close();
    vi.unstubAllGlobals();
    vi.useRealTimers();
  }
});

test('a guest never waits longer than before, whenever it comes', async () => {
  vi.useFakeTimers();
  const signalFetch = createSignalFetch(createSignalHandler({ store: createMemorySignalStore() }));
  const opts = { enableBroadcastChannel: false, enableTrackers: false, enableSignal: true, signalFetch };
  const createPeerConnection = createMockPeerConnections() as never;
  const waits: number[] = [];
  try {
    for (let i = 0; i < 30; i++) {
      const host = new P2PRoom({ ...opts, createPeerConnection });
      const guest = new P2PRoom({ ...opts, createPeerConnection });
      const info = await host.hostRoom('Host');
      assert.ok(info);
      await vi.advanceTimersByTimeAsync(4000 + i * 50);
      const askedAt = Date.now();
      let joinedAt = 0;
      guest.onPeerJoined = () => (joinedAt = Date.now());
      await guest.joinRoom(info.roomCode, 'Guest');
      while (!joinedAt && Date.now() - askedAt < 5000) await vi.advanceTimersByTimeAsync(10);
      waits.push(joinedAt - askedAt);
      host.close();
      guest.close();
    }
    // Before: up to 1000 ms for the host and 750 ms for the guest.
    assert.ok(Math.max(...waits) <= 1800, `${Math.max(...waits)} ms`);
    assert.ok(waits.reduce((a, b) => a + b) / waits.length <= 1000, `${waits}`);
  } finally {
    vi.useRealTimers();
  }
});

test('a guest whose question got no reply asks again after 2 s, not after the 8 s timeout', async () => {
  const server = createSignalFetch(createSignalHandler({ store: createMemorySignalStore() }));
  let hung = 0;
  const signalFetch = ((url: string, init: RequestInit) => {
    const { action } = JSON.parse(String(init.body));
    return action === 'poll_answer' && ++hung === 1 ? new Promise(() => {}) : server(url, init);
  }) as unknown as typeof fetch;
  const createPeerConnection = createMockPeerConnections() as never;
  const opts = { enableBroadcastChannel: false, enableTrackers: false, enableSignal: true, signalFetch };
  const host = new P2PRoom({ ...opts, createPeerConnection });
  const guest = new P2PRoom({ ...opts, createPeerConnection });
  let joined = 0;
  guest.onPeerJoined = () => joined++;
  vi.useFakeTimers();
  try {
    const info = await host.hostRoom('Host');
    assert.ok(info);
    await guest.joinRoom(info.roomCode, 'Guest');
    await vi.advanceTimersByTimeAsync(3000);
    assert.equal(joined, 1);
    await vi.advanceTimersByTimeAsync(20_000);
    assert.equal(joined, 1);
  } finally {
    host.close();
    guest.close();
    vi.useRealTimers();
  }
});

test('polls with the right secret are not counted; guesses are, and then cost the store nothing', async () => {
  const log: string[][] = [];
  vi.stubGlobal('fetch', createFakeUpstash(log));
  try {
    const handler = createSignalHandler({ store: STORES[1][1]() });
    const room = { roomCode: generateRoomCode(), hostSecret: 'ab'.repeat(16) };
    const poll = (hostSecret: string, ip: string) =>
      invokeSignal(handler, { action: 'poll', ...room, hostSecret, ackOffers: [] }, { 'x-forwarded-for': ip });
    await invokeSignal(handler, { action: 'host', ...room, peerId: generatePeerId() });
    for (let i = 0; i < SIGNAL_RATE_LIMIT_MAX + 10; i++)
      assert.equal((await poll(room.hostSecret, '10.0.0.1')).status, 200);
    const guess = () => poll('cd'.repeat(16), '10.0.0.2');
    for (let i = 0; i < SIGNAL_RATE_LIMIT_MAX; i++) assert.equal((await guess()).status, 403);
    assert.equal((await guess()).status, 429);
    log.length = 0;
    assert.equal((await guess()).status, 429);
    assert.equal(log.length, 0);
    assert.equal((await poll(room.hostSecret, '10.0.0.1')).status, 200, 'others are not affected');
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a v1.9.2 host is told to update and never gets an offer twice', async () => {
  const handler = createSignalHandler({ store: createMemorySignalStore() });
  const roomCode = generateRoomCode();
  const hostSecret = 'ab'.repeat(16);
  const oldHost = await invokeSignal(handler, { action: 'host', roomCode, peerId: generatePeerId() });
  assert.deepEqual([oldHost.status, oldHost.json.code], [426, 'UPDATE_REQUIRED']);
  // Its room may already be open when the new server goes live.
  await invokeSignal(handler, { action: 'host', roomCode, peerId: generatePeerId(), hostSecret });
  const oldPoll = await invokeSignal(handler, { action: 'poll', roomCode, hostSecret });
  assert.deepEqual([oldPoll.status, oldPoll.json.code], [426, 'UPDATE_REQUIRED']);
});

test('api/signal answers 500 when the rate-limit check fails', async () => {
  const store = createMemorySignalStore();
  store.checkRateLimit = async () => {
    throw new Error('store down');
  };
  const res = await invokeSignal(createSignalHandler({ store }), { action: 'host', roomCode: generateRoomCode() });
  assert.equal(res.status, 500);
});

test('a store call that never answers fails after its timeout', async () => {
  vi.stubGlobal('fetch', (_url: string, init: RequestInit) => {
    const { signal } = init;
    if (!signal) throw new Error('This request could wait forever');
    return new Promise((_resolve, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason));
    });
  });
  try {
    const client = createUpstashClient('https://store.example', 'token', { timeoutMs: 20 });
    await assert.rejects(client.redisCmd(['GET', 'k']), { name: 'TimeoutError' });
    await assert.rejects(client.redisPipeline([['GET', 'k']]), { name: 'TimeoutError' });
  } finally {
    vi.unstubAllGlobals();
  }
});

test('a signalling request that never answers ends after 8 s, even if fetch ignores the abort', async () => {
  vi.useFakeTimers();
  try {
    const room = new P2PRoom({ signalFetch: (() => new Promise(() => {})) as unknown as typeof fetch });
    let result: unknown = 'waiting';
    void room._signalPost({ action: 'poll' }).then((r) => (result = r));
    await vi.advanceTimersByTimeAsync(7900);
    assert.equal(result, 'waiting');
    await vi.advanceTimersByTimeAsync(200);
    assert.equal(result, null);
  } finally {
    vi.useRealTimers();
  }
});

test('a host answers a repeated offer once', async () => {
  const signalFetch = createSignalFetch(createSignalHandler({ store: createMemorySignalStore() }));
  const makePeerConnection = createMockPeerConnections();
  let hostConnections = 0;
  const opts = { enableBroadcastChannel: false, enableTrackers: false, enableSignal: true, signalFetch };
  const host = new P2PRoom({
    ...opts,
    createPeerConnection: (() => {
      hostConnections++;
      return makePeerConnection();
    }) as never,
  });
  const guest = new P2PRoom({ ...opts, createPeerConnection: makePeerConnection as never });
  vi.useFakeTimers();
  try {
    const info = await host.hostRoom('Host');
    assert.ok(info);
    await guest.joinRoom(info.roomCode, 'Guest');
    await vi.advanceTimersByTimeAsync(100);
    // Two overlapping polls both read the offer before either acknowledges it.
    host.setMaxPeers(2);
    host.setMaxPeers(6);
    host.setMaxPeers(2);
    host.setMaxPeers(6);
    await vi.advanceTimersByTimeAsync(3000);
    assert.equal(hostConnections, 1);
    assert.equal(host.getStatus().peerCount, guest.getStatus().peerCount);
  } finally {
    host.close();
    guest.close();
    vi.useRealTimers();
  }
});

const LOST_MESSAGES: Array<[string, SignalFault]> = [
  ['host registration reply', (action) => action === 'host'],
  ['host poll reply', (action, json) => action === 'poll' && (json.offers as unknown[])?.length > 0],
  ['host answer request', (action) => action === 'answer request'],
  ['host answer reply', (action) => action === 'answer'],
  ['guest offer reply', (action) => action === 'offer'],
  ['guest poll reply', (action, json) => action === 'poll_answer' && Boolean(json.answer)],
];

for (const [name, matches] of LOST_MESSAGES) {
  test(`a guest still joins, once, when a ${name} is lost`, async () => {
    let lost = 0;
    const store = createMemorySignalStore();
    const server = createSignalFetch(createSignalHandler({ store }), (action, json) => {
      return lost === 0 && matches(action, json) && ++lost > 0;
    });
    const signalFetch = (async (url: string, init: RequestInit) => {
      const { action } = JSON.parse(String(init.body));
      if (lost === 0 && matches(`${action} request`, {}) && ++lost > 0) throw new TypeError('Failed to fetch');
      return server(url, init);
    }) as unknown as typeof fetch;
    const opts = {
      enableBroadcastChannel: false,
      enableTrackers: false,
      enableSignal: true,
      signalFetch,
      createPeerConnection: createMockPeerConnections() as never,
    };
    const host = new P2PRoom(opts);
    const guest = new P2PRoom(opts);
    const events: string[] = [];
    host.onPeerJoined = () => events.push('joined');
    host.onPeerLeft = () => events.push('left');
    vi.useFakeTimers();
    try {
      const info = await host.hostRoom('Host');
      assert.ok(info);
      await guest.joinRoom(info.roomCode, 'Guest');
      await vi.advanceTimersByTimeAsync(7000);
      assert.equal(lost, 1);
      assert.deepEqual(events, ['joined']);
      assert.deepEqual((await store.readRoom(info.roomCode))?.offers, [], 'Every offer was acknowledged');
    } finally {
      host.close();
      guest.close();
      vi.useRealTimers();
    }
  });
}

const HELD_MESSAGE = { t: 'cmd', n: 0 };

/** A running match over the mock signalling server and mock connections, on a fake clock. */
async function startMatch(
  guestCount: number,
  opts: { offline?: (action: string) => boolean; pingIntervalMs?: number } = {}
) {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  const calls: Record<string, number> = {};
  const paths: MockPath[] = [];
  const live = new Set<unknown>();
  const signalFetch = createSignalFetch(createSignalHandler({ store: createMemorySignalStore() }), (action) => {
    calls[action] = (calls[action] || 0) + 1;
    return opts.offline?.(action) ?? false;
  });
  const createPeerConnection = createMockPeerConnections(paths, live) as never;
  const makeRoom = () =>
    new P2PRoom({
      enableBroadcastChannel: false,
      enableTrackers: false,
      enableSignal: true,
      pingIntervalMs: opts.pingIntervalMs,
      signalFetch,
      createPeerConnection,
    });
  const run = async (ms: number) => {
    for (let t = 0; t < ms; t += 50) {
      await vi.advanceTimersByTimeAsync(50);
      await new Promise((resolve) => setImmediate(resolve));
    }
  };

  const host = makeRoom();
  const events: string[] = [];
  const received: Array<[string, unknown]> = [];
  host.onPeerJoined = (p) => events.push(`joined ${p.callsign}`);
  host.onPeerLeft = (_id, reason) => events.push(`left ${reason}`);
  host.onPeerResumed = () => events.push('resumed');
  host.onMessage = (id, msg) => received.push([id, (msg as { n: number }).n]);
  const info = await host.hostRoom('Host');
  assert.ok(info);
  const guests = Array.from({ length: guestCount }, makeRoom);
  const gaveUp: string[] = [];
  for (const g of guests) g.onPeerLeft = (_id, reason) => gaveUp.push(String(reason));
  for (const g of guests) await g.joinRoom(info.roomCode, 'Guest');
  await run(4000);
  assert.equal(host.getPeers().length, guestCount);
  host.setInMatch(true, guestCount);
  for (const g of guests) g.setInMatch(true);
  events.length = 0;
  return {
    host,
    guests,
    gaveUp,
    paths,
    live,
    calls,
    events,
    received,
    run,
    makeRoom,
    roomCode: info.roomCode,
    end() {
      for (const room of [host, ...guests]) room.close();
      vi.useRealTimers();
    },
  };
}

test('A dead path is replaced in seconds: the guests keep their seats and no message is lost or repeated', async () => {
  for (const count of [1, 5]) {
    const m = await startMatch(count);
    try {
      await m.run(3000);
      const toGuest: unknown[][] = m.guests.map(() => []);
      m.guests.forEach((g, i) => (g.onMessage = (_id, msg) => toGuest[i].push((msg as { n: number }).n)));
      for (const path of m.paths.slice()) setPathDead(path, true);
      for (let n = 1; n <= 14; n++) {
        for (const g of m.guests) assert.equal(g.sendToHost({ ...HELD_MESSAGE, n }), true);
        // Message 3 needs several chunks.
        m.host.broadcast({ ...HELD_MESSAGE, n, pad: 'x'.repeat(n === 3 ? 40_000 : 0) });
        await m.run(500);
      }
      const all = Array.from({ length: 14 }, (_, i) => i + 1);
      assert.deepEqual(m.events, Array(count).fill('resumed'), 'nobody left and nobody joined again');
      for (const [i, g] of m.guests.entries()) {
        assert.deepEqual(
          m.received.filter(([id]) => id === g.localPeerId).map(([, n]) => n),
          all
        );
        assert.deepEqual(toGuest[i], all);
        assert.equal(g.isReconnecting(), false);
      }
      assert.equal(m.host.getPeers().length, count);
      assert.equal(m.live.size, count * 2, 'the old connections are closed');
      assert.equal(m.calls.offer, count * 2, 'one new offer per guest');
    } finally {
      m.end();
    }
  }
});

test('Snapshots on a replacement connection refer to nothing sent on the old one', async () => {
  const m = await startMatch(1);
  try {
    const [guest] = m.guests;
    const id = guest.localPeerId;
    const peerOf = (room: P2PRoom) =>
      [
        ...(
          room as unknown as { _peers: Map<string, Parameters<P2PRoom['_handleChannelMessage']>[0]> }
        )._peers.values(),
      ][0];
    const got: unknown[] = [];
    guest.onMessage = (_id, msg) => got.push((msg as { snap: { tick: number } | null }).snap?.tick);
    // The second needs several frames. The path dies after the first of them.
    const pad = Array.from({ length: 9000 }, (_, i) => Math.sin(i));
    const snapshot = (tick: number) =>
      ({
        delta: true,
        tick,
        time: tick,
        units: [pad.slice(0, tick === 2 ? 9000 : 500)],
        teams: [],
        buildings: [],
      }) as never;
    const send = (tick: number) => assert.deepEqual(m.host.sendSnapshotGroup([id], snapshot(tick)).delivered, [id]);
    send(1);
    await m.run(100);
    assert.deepEqual(got, [1]);
    const old = peerOf(guest);
    const partial = snapshotFrames(new Uint8Array(40_000))!;
    guest._handleChannelMessage(old, partial[0].buffer);
    setPathDead(m.paths[0], true);
    send(2);
    while (!m.events.includes('resumed')) await m.run(50);
    const now = peerOf(guest);
    assert.notEqual(now, old);
    assert.equal(peerOf(m.host).lastSnapshot, undefined);
    assert.equal(now.lastSnapshot, undefined);
    // The rest of the interrupted snapshot completes nothing here.
    guest._handleChannelMessage(now, partial[1].buffer);
    guest._handleChannelMessage(now, partial[2].buffer);
    send(3);
    send(4);
    await m.run(100);
    assert.deepEqual(got, [1, 3, 4]);
  } finally {
    m.end();
  }
});

test('A path that comes back before the replacement opens is kept, and the replacement leaves nothing behind', async () => {
  const m = await startMatch(1);
  try {
    setPathDead(m.paths[0], true);
    m.guests[0].sendToHost({ ...HELD_MESSAGE, n: 1 });
    while (!m.calls.offer || m.calls.offer < 2) await m.run(50);
    setPathDead(m.paths[0], false);
    await m.run(20_000);
    assert.deepEqual(m.events, []);
    assert.deepEqual(m.received, [[m.guests[0].localPeerId, 1]]);
    assert.equal(m.live.size, 2);
    const offers = m.calls.offer;
    await m.run(20_000);
    assert.equal(m.calls.offer, offers, 'no more offers on a healthy path');
  } finally {
    m.end();
  }
});

test('A guest that cannot reach signalling keeps its old connection and tries again', async () => {
  let offline = false;
  const m = await startMatch(1, { offline: () => offline });
  try {
    offline = true;
    setPathDead(m.paths[0], true);
    await m.run(9000);
    assert.deepEqual(m.events, []);
    assert.equal(m.guests[0].isReconnecting(), false);
    offline = false;
    await m.run(6000);
    assert.deepEqual(m.events, ['resumed']);
    assert.equal(m.live.size, 2);
  } finally {
    m.end();
  }
});

test('A channel reported open twice keeps its link', async () => {
  const m = await startMatch(1);
  try {
    const { _peers } = m.host as unknown as { _peers: Map<string, { dc: { onopen: () => void } }> };
    m.guests[0].sendToHost({ ...HELD_MESSAGE, n: 1 });
    m.host.broadcast({ ...HELD_MESSAGE, n: 1 });
    for (const peer of _peers.values()) peer.dc.onopen();
    setPathDead(m.paths[0], true);
    await m.run(8000);
    assert.deepEqual(m.events, ['resumed']);
  } finally {
    m.end();
  }
});

test('A guest that cannot fetch the answer to its offer keeps the offer', async () => {
  let pollsFail = false;
  const m = await startMatch(1, { offline: (action) => pollsFail && action === 'poll_answer' });
  try {
    setPathDead(m.paths[0], true);
    pollsFail = true;
    await m.run(17_000);
    assert.equal(m.calls.offer, 2);
    pollsFail = false;
    await m.run(2000);
    assert.deepEqual(m.events, ['resumed']);
    assert.equal(m.calls.offer, 2, 'the answer was there all along');
  } finally {
    m.end();
  }
});

test('A host that stalls while a guest moves over still reads what the guest said on the new connection', async () => {
  const m = await startMatch(1);
  try {
    const accept = vi.spyOn(m.host, '_acceptReplacement');
    const heard: Array<() => void> = [];
    accept.mockImplementation((...args) => void heard.push(() => m.host._acceptReplacement(...args)));
    setPathDead(m.paths[0], true);
    while (heard.length === 0) await m.run(50);
    // The host's page stops for 16 s with the guest's hello waiting. Its timers can run first after that.
    accept.mockRestore();
    vi.setSystemTime(Date.now() + 16_000);
    m.host._watchPeers();
    heard[0]();
    await m.run(3000);
    assert.deepEqual(m.events, ['resumed']);
    assert.equal(m.guests[0].getPeers().length, 1);
  } finally {
    m.end();
  }
});

test('A new connection that closes before the host said a word is not a refusal', async () => {
  const m = await startMatch(1);
  try {
    const [guest] = m.guests;
    const hostId = m.host.localPeerId;
    // The host hears nothing on the first new connection, which then closes.
    let first: unknown;
    const accept = vi.spyOn(m.host, '_acceptReplacement').mockImplementation((peer, raw) => {
      if (!first) setTimeout(() => guest._removePeer(hostId, 'channel_closed'), 200);
      first ??= peer;
      if (peer === first) return;
      accept.mockRestore();
      m.host._acceptReplacement(peer, raw);
    });
    setPathDead(m.paths[0], true);
    guest._removePeer(hostId, 'pc_failed');
    await m.run(10_000);
    assert.equal(m.calls.offer, 3);
    assert.equal(m.gaveUp.length, 0);
    assert.deepEqual(m.events, ['resumed']);
  } finally {
    m.end();
  }
});

test('A guest that gives up while it is moving over stops knocking on the room', async () => {
  let offline = false;
  const m = await startMatch(1, { offline: () => offline });
  try {
    const [guest] = m.guests;
    const refuse = () => {
      m.host._removePeer(guest.localPeerId, 'match_in_progress');
      guest._removePeer(m.host.localPeerId, 'channel_error');
    };
    refuse();
    m.host.onPeerJoined = () => setPathDead(m.paths[1], true);
    while (!m.calls.offer || m.calls.offer < 3) await m.run(50);
    offline = true;
    refuse();
    assert.equal(m.gaveUp.length, 1);
    await m.run(40_000);
    assert.equal(m.calls.offer, 3);
    assert.equal(guest.getPeers().length, 0);
  } finally {
    m.end();
  }
});

test('A guest whose new connection is being set up at the time limit does not give up on it', async () => {
  let offline = false;
  const m = await startMatch(1, { offline: () => offline });
  try {
    const [guest] = m.guests;
    offline = true;
    setPathDead(m.paths[0], true);
    guest._removePeer(m.host.localPeerId, 'pc_failed');
    await m.run(20_000);
    offline = false;
    const attach = vi.spyOn(guest, '_attachDataChannel').mockImplementation((peer, dc) => {
      if (peer) peer.dc = dc ?? null;
      attach.mockRestore();
      setTimeout(() => guest._attachDataChannel(peer, dc), 6000); // a slow handshake
    });
    await m.run(15_000);
    assert.equal(m.gaveUp.length, 0);
    assert.deepEqual(m.events, ['resumed']);
  } finally {
    m.end();
  }
});

test('A stranger who copies the peer id of a connected guest does not get the seat', async () => {
  const m = await startMatch(1);
  const thief = m.makeRoom();
  try {
    await thief.joinRoom(m.roomCode, 'Thief', { peerId: m.guests[0].localPeerId });
    (thief as unknown as { _hostLink: PeerLink })._hostLink = new PeerLink('a guess');
    // The server hands an answer to whoever names the peer id, so the thief gets as far as an open channel.
    await m.run(25_000);
    assert.ok(m.paths.length > 1);
    assert.deepEqual(m.events, []);
    m.guests[0].sendToHost({ ...HELD_MESSAGE, n: 7 });
    assert.deepEqual(m.received, [[m.guests[0].localPeerId, 7]]);
  } finally {
    thief.close();
    m.end();
  }
});

test('A guest whose seat is gone joins again instead of resuming', async () => {
  const m = await startMatch(1);
  try {
    let joined = 0;
    m.guests[0].onPeerJoined = () => joined++;
    setPathDead(m.paths[0], true);
    (m.host as unknown as { _removePeer: (id: string, reason: string) => void })._removePeer(
      m.guests[0].localPeerId,
      'timeout'
    );
    await m.run(6000);
    assert.deepEqual(m.events, ['left timeout', 'joined Guest']);
    assert.equal(joined, 1, 'the session introduces itself to the host again');
    m.guests[0].sendToHost({ ...HELD_MESSAGE, n: 1 });
    assert.deepEqual(m.received, [[m.guests[0].localPeerId, 1]]);
  } finally {
    m.end();
  }
});

test('A guest that the host keeps refusing gives up instead of reconnecting for ever', async () => {
  const m = await startMatch(1);
  try {
    const [guest] = m.guests;
    let gaveUp = 0;
    guest.onPeerLeft = () => gaveUp++;
    const host = m.host as unknown as { _removePeer: (id: string, reason: string) => void };
    const channelLost = guest as unknown as { _removePeer: (id: string, reason: string) => void };
    // Closing a channel drops what is still in it, so on a slow link the goodbye never arrives.
    const refuse = () => {
      host._removePeer(guest.localPeerId, 'match_in_progress');
      channelLost._removePeer(m.host.localPeerId, 'channel_error');
    };
    m.host.onPeerJoined = () => setTimeout(refuse, 500);
    refuse();
    await m.run(60_000);
    assert.equal(gaveUp, 1);
    assert.equal(guest.isReconnecting(), false);
    assert.equal(m.calls.offer, 2, 'one try after the first refusal');
  } finally {
    m.end();
  }
});

test('A guest whose host restarted leaves the old link behind, and gives up when the new host refuses it', async () => {
  for (const refuses of [false, true]) {
    const m = await startMatch(1);
    const next = m.makeRoom();
    try {
      const [guest] = m.guests;
      const events: string[] = [];
      guest.onPeerJoined = () => events.push('joined');
      guest.onPeerLeft = () => events.push('gave up');
      const guestRoom = guest as unknown as { _removePeer: (id: string, reason: string) => void };
      const nextRoom = next as unknown as { _removePeer: (id: string, reason: string) => void };
      const oldHostId = m.host.localPeerId;
      // The host's page dies: no goodbye gets through, and it opens the same room again.
      setPathDead(m.paths[0], true);
      m.host.close();
      await next.hostRoom('Host', { roomCode: m.roomCode });
      next.onPeerJoined = (peer) => {
        // The session answers a guest it lets in, and the first refusals of a slow link get lost.
        if (!refuses) next.send(peer.peerId, { t: 'lobby_state' });
        else
          setTimeout(() => {
            nextRoom._removePeer(peer.peerId, 'match_in_progress');
            guestRoom._removePeer(next.localPeerId, 'channel_error');
          }, 500);
      };
      await m.run(16_000);
      assert.deepEqual(
        guest.getPeers().map((p) => p.peerId),
        [oldHostId],
        'the old connection stays until the browser gives up on it'
      );
      guestRoom._removePeer(oldHostId, 'pc_failed');
      await m.run(40_000);
      assert.deepEqual(events, refuses ? ['joined', 'gave up'] : ['joined']);
      assert.deepEqual(
        guest.getPeers().map((p) => p.peerId),
        refuses ? [] : [next.localPeerId]
      );
      assert.equal(guest.isReconnecting(), false);
    } finally {
      next.close();
      m.end();
    }
  }
});

test('A stranger whose refusal got lost hears it again within seconds, though the host polls slowly', async () => {
  const m = await startMatch(1);
  const stranger = m.makeRoom();
  try {
    let refusedAt = 0;
    let gaveUpAt = 0;
    stranger.onPeerLeft = () => (gaveUpAt = Date.now());
    const internals = (room: P2PRoom) => room as unknown as { _removePeer: (id: string, reason: string) => void };
    m.host.onPeerJoined = () =>
      setTimeout(() => {
        refusedAt ||= Date.now();
        internals(m.host)._removePeer(stranger.localPeerId, 'match_in_progress');
        internals(stranger)._removePeer(m.host.localPeerId, 'channel_error');
      }, 500);
    await stranger.joinRoom(m.roomCode, 'Stranger');
    await m.run(40_000);
    assert.ok(refusedAt && gaveUpAt, 'refused, and gave up');
    assert.ok(gaveUpAt - refusedAt < 6000, `${gaveUpAt - refusedAt} ms`);
    assert.equal(m.host.getPeers().length, 1, 'the seated guest is untouched');
  } finally {
    stranger.close();
    m.end();
  }
});

test('The host polls slowly while every seat of this match is healthy, and fast for a minute after a loss', async () => {
  const m = await startMatch(1, { pingIntervalMs: 5000 });
  const pollsIn = async (ms: number) => {
    const before = m.calls.poll;
    await m.run(ms);
    return m.calls.poll - before;
  };
  try {
    await m.run(1000);
    assert.equal(await pollsIn(200_000), 10, 'a match with only pings on the wire stays quiet');
    assert.equal(m.calls.offer, 1);
    m.guests[0].close();
    await m.run(1000);
    const fast = await pollsIn(50_000);
    assert.ok(fast >= 45 && fast <= 50, `${fast} polls in 50 s`);
    await m.run(15_000);
    const slow = await pollsIn(40_000);
    assert.ok(slow >= 9 && slow <= 10, `${slow} polls in 40 s`);
  } finally {
    m.end();
  }
});

test('Silence counts only while the page runs', () => {
  const meter = new SilenceMeter();
  meter.tick(1, 500);
  meter.tick(1, 60_000);
  assert.equal(meter.silent, false, 'one late timer is not a silent peer');
  assert.equal(meter.tick(2, 500), false);
  const probes = [500, 500, 500, 500].map((ms) => meter.tick(2, ms));
  assert.deepEqual(probes, [false, true, false, false]);
  assert.equal(meter.silent, true);
  meter.tick(3, 500);
  assert.equal(meter.silent, false);
});

test('A link accepts only a count that fits what was sent', () => {
  const link = new PeerLink('key');
  for (const frame of ['a', 'b', 'c']) link.push(frame);
  assert.equal(link.ack(1), true);
  assert.deepEqual(link.pending(), ['b', 'c']);
  for (const bad of [0, 4, 1.5, '2', undefined]) assert.equal(link.ack(bad), false);
  assert.deepEqual(link.pending(), ['b', 'c']);
  assert.equal(link.ack(3), true);
  assert.deepEqual(link.pending(), []);
});

test('A link that holds more than a new connection can take no longer goes on', () => {
  const link = new PeerLink('key');
  link.push('x'.repeat(400_000));
  assert.equal(link.ack(0), true);
  link.push('x'.repeat(400_000));
  assert.equal(link.ack(0), false);
  assert.equal(link.ack(1), true, 'the other side got the first one');
});

test('signal pins a host key, signs SDP and consumes each signed mutation only once', async () => {
  const { isNativePqcSupported, signHostPqcAuth } = await import('../api/_pqc.js');
  if (!isNativePqcSupported()) return;
  const { generateKeyPairSync } = await import('node:crypto');
  const { signalAuthAction } = await import('../src/net/pqcShared.js');
  const key = generateKeyPairSync('ml-dsa-65');
  const hostPqcPublicKey = key.publicKey.export({ format: 'der', type: 'spki' }).toString('base64url');
  const store = createMemorySignalStore();
  const handler = createSignalHandler({ store });
  const roomCode = generateRoomCode();
  const base = { roomCode, hostSecret: 'f'.repeat(32) };
  const signed = (body: Record<string, unknown>, at = Date.now()) => ({
    ...body,
    pqcAuth: signHostPqcAuth(key.privateKey, 'ML-DSA-65', signalAuthAction(body), roomCode, at),
  });
  const host = { ...base, hostPqcPublicKey, action: 'host', peerId: generatePeerId() };
  assert.equal((await invokeSignal(handler, host)).status, 403);
  const register = signed(host);
  assert.equal((await invokeSignal(handler, register)).status, 200);
  assert.equal((await invokeSignal(handler, register)).json.code, 'PQC_AUTH_REPLAY');
  assert.equal((await invokeSignal(handler, { ...host, hostPqcPublicKey: undefined })).status, 403);
  const poll = { ...base, action: 'poll', ackOffers: [] };
  assert.equal((await invokeSignal(handler, poll)).status, 403);
  const skewed = createSignalHandler({ store, now: () => Date.now() - 300_000 });
  const fresh = signed(poll);
  assert.equal((await invokeSignal(skewed, fresh)).status, 200);
  assert.equal((await invokeSignal(handler, fresh)).json.code, 'PQC_AUTH_REPLAY');
  assert.equal((await invokeSignal(skewed, signed(poll, Date.now() - 300_000))).json.code, 'PQC_AUTH_STALE');
  const answer = signed({
    ...base,
    action: 'answer',
    toPeerId: generatePeerId(),
    offerId: 'offer1',
    answer: { type: 'answer', sdp: VALID_DC_SDP },
  });
  assert.equal((await invokeSignal(handler, { ...answer, toPeerId: generatePeerId() })).status, 403);
  assert.equal(
    (await invokeSignal(handler, { ...answer, answer: { type: 'answer', sdp: VALID_DC_SDP + 'x' } })).status,
    403
  );
  assert.equal((await invokeSignal(handler, answer)).status, 200);
  const close = { ...base, action: 'close' };
  assert.equal((await invokeSignal(handler, close)).status, 403);
  assert.equal((await invokeSignal(handler, signed(close))).status, 200);
});

test('per-peer chunk buffers reject excess open IDs and oversized incomplete messages', () => {
  const room = new P2PRoom();
  const peer = { peerId: 'guest' } as Parameters<P2PRoom['_handleChannelMessage']>[0];
  const disconnect = vi.spyOn(room, 'disconnectPeer').mockReturnValue(true);
  const chunk = (id: number, idx: number, data: string) =>
    room._handleChannelMessage(peer, { __p2p: 'chunk', id, idx, total: 99, data });
  for (let i = 1; i <= 8; i++) chunk(i, 0, 'X');
  assert.equal(disconnect.mock.calls.length, 0);
  chunk(9, 0, 'X');
  assert.equal(disconnect.mock.calls.length, 1);
  assert.equal(room['_chunkBuffers'].size, 8);
  for (let i = 1; i <= 32; i++) chunk(1, i, 'a'.repeat(16384));
  assert.equal(disconnect.mock.calls.length, 2);
  disconnect.mockRestore();
  room.close();
});

test('WebCrypto room host signs registration and distinct seat claims when supported', async () => {
  const pqc = await vi.importActual<typeof import('../src/net/pqc.js')>('../src/net/pqc.js');
  const caps = await pqc.detectWebCryptoPqcSupport();
  if (!caps.mlDsa65) return;
  const { detectWebCryptoPqcSupport } = await import('../src/net/pqc.js');
  vi.mocked(detectWebCryptoPqcSupport).mockResolvedValueOnce(caps);
  const store = createMemorySignalStore();
  const signalFetch = createSignalFetch(createSignalHandler({ store }));
  const host = new P2PRoom({ enableBroadcastChannel: false, enableTrackers: false, enableSignal: true, signalFetch });
  try {
    const info = await host.hostRoom('Host');
    assert.ok(info);
    assert.ok(host.seatProof(0));
    assert.notEqual(host.seatProof(0), host.seatProof(1));
    await vi.waitFor(async () => assert.ok((await store.getRoom(info.roomCode))?.hostPqcPublicKey));
  } finally {
    host.close();
  }
});
