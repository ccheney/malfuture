import { test, vi } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  createMemorySignalStore,
  createSignalHandler,
  createUpstashSignalStore,
  validateDataChannelSdp,
  type SignalRequest,
  type SignalResponse,
  type SignalStore,
} from '../api/signal.js';
import { createUpstashClient } from '../api/_http.js';
import { DEFAULT_TRACKERS, P2PRoom, generatePeerId, generateRoomCode } from '../src/net/p2p.js';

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

/** Paired RTCPeerConnection/DataChannel stubs that open once the guest applies the host's answer. */
function createMockPeerConnections() {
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
        send(data: string) {
          if (dc._peer && dc._peer.readyState === 'open') {
            dc._peer.onmessage?.({ data });
          }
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
          pc.ondatachannel?.({ channel: hostDc });
        }
        return { type: 'answer', sdp: `${VALID_DC_SDP}\r\na=malf-tag:${remoteOfferTag}` };
      },
      close() {},
    };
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

/** Just enough of the Upstash REST API for the signal store. */
function createFakeUpstash(): typeof fetch {
  const strings = new Map<string, string>();
  const hashes = new Map<string, Map<string, string>>();
  const run = (cmd: string[]): unknown => {
    const [name, key, ...args] = cmd;
    const hash = hashes.get(key) ?? new Map<string, string>();
    switch (name) {
      case 'GET':
        return strings.get(key) ?? null;
      case 'SET':
        strings.set(key, args[0]);
        return 'OK';
      case 'INCR':
        strings.set(key, String(Number(strings.get(key) || 0) + 1));
        return Number(strings.get(key));
      case 'EXPIRE':
        return 1;
      case 'DEL':
        strings.delete(key);
        hashes.delete(key);
        return 1;
      case 'HSET':
        hashes.set(key, hash.set(args[0], args[1]));
        return 1;
      case 'HDEL':
        return args.filter((field) => hash.delete(field)).length;
      case 'HKEYS':
        return [...hash.keys()];
      case 'HGETALL':
        return [...hash].flat();
      default:
        throw new Error(`Unexpected command ${name}`);
    }
  };
  return (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body));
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
      assert.deepEqual(await store.readOffers(info.roomCode, []), [], 'Every offer was acknowledged');
    } finally {
      host.close();
      guest.close();
      vi.useRealTimers();
    }
  });
}
