import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import {
  createMemorySignalStore,
  createSignalHandler,
  validateDataChannelSdp,
  type SignalRequest,
  type SignalResponse,
} from '../api/signal.js';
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
  const hostRes = await invokeSignal(handler, { action: 'host', roomCode, peerId: hostPeer, maxPeers: 6 });
  assert.equal(hostRes.status, 200);
  const hostSecret = String(hostRes.json.hostSecret);
  assert.match(hostSecret, /^[0-9a-f]{32}$/);

  const hijackRes = await invokeSignal(handler, { action: 'host', roomCode, peerId: generatePeerId(), maxPeers: 6 });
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

  // 7. Unauthorized poll fails (403); authorized Host drains all 6 offers atomically
  assert.equal((await invokeSignal(handler, { action: 'poll', roomCode, hostSecret: '0'.repeat(32) })).status, 403);
  const drained = await invokeSignal(handler, { action: 'poll', roomCode, hostSecret });
  assert.equal(drained.status, 200);
  assert.equal((drained.json.offers as unknown[]).length, 6);

  // 8. Host posts answer -> guest retrieves once -> second poll returns null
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
  assert.equal(take2.json.answer, null, 'Answer consumed atomically');
});

test('P2PRoom connects 6 simultaneous guests to 1 Host cleanly via first-party /api/signal', async () => {
  const store = createMemorySignalStore();
  const handler = createSignalHandler({ store, allowLocalhost: false, allowVercelPreviews: false });

  // In-memory mock fetch routed directly to api/signal handler
  const mockSignalFetch = (async (_url: string, init?: RequestInit) => {
    const body = init?.body ? (JSON.parse(String(init.body)) as Record<string, unknown>) : {};
    const hdrs = (init?.headers || {}) as Record<string, string>;
    const { status, json } = await invokeSignal(handler, body, hdrs);
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => json,
    } as unknown as Response;
  }) as unknown as typeof fetch;

  // Deterministic in-memory paired RTCPeerConnection/DataChannel stub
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
