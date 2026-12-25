import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { createMatchmakerHandler, createMemoryStore, createUpstashStore } from '../api/matchmake.js';
import {
  exportPublicBundle,
  loadOrCreateServerKeyring,
  openPqcResponseEnvelope,
  sealPqcRequestEnvelope,
  signHostPqcAuth,
  toBase64Url,
  verifyPqcResponsePayloadSignature,
  verifyPublicBundleSignature,
} from '../api/_pqc.js';
import { MatchmakerClient } from '../src/net/matchmaker.js';
import { decapsulateFromPeer, encapsulateForPeer, generateHostKemKeyPair } from '../src/net/pqc.js';
import { invokeApiHandler, type InvokeApiOptions, must } from './simBatchHelpers.js';

type MatchmakerHandler = ReturnType<typeof createMatchmakerHandler>;

async function invokeHandler(handler: MatchmakerHandler, opts: InvokeApiOptions = {}) {
  const res = await invokeApiHandler(handler, opts);
  return { status: res.statusCode, headers: res, data: res.json<any>(), text: res.text };
}

function makeHandlerFetch(handler: MatchmakerHandler): typeof globalThis.fetch {
  return async (input, init = {}) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
    const method = (init.method || 'GET').toUpperCase();
    const parsedUrl = new URL(urlStr, 'https://malfuture.test');
    const body = typeof init.body === 'string' && init.body.length > 0 ? JSON.parse(init.body) : undefined;
    const out = await invokeHandler(handler, {
      method,
      url: `${parsedUrl.pathname}${parsedUrl.search}`,
      body,
    });
    return new Response(out.text, {
      status: out.status,
      headers: { 'Content-Type': 'application/json' },
    });
  };
}

async function withCapturedMatchmakerFetch(
  handler: MatchmakerHandler,
  fn: (sentBodies: Array<Record<string, unknown>>) => Promise<void>
): Promise<void> {
  const sentBodies: Array<Record<string, unknown>> = [];
  const origFetch = globalThis.fetch;
  const handlerFetch = makeHandlerFetch(handler);
  globalThis.fetch = (url, init = {}) => {
    if (typeof init.body === 'string' && init.body) {
      sentBodies.push(JSON.parse(init.body) as Record<string, unknown>);
    }
    return handlerFetch(url, init);
  };
  try {
    await fn(sentBodies);
  } finally {
    globalThis.fetch = origFetch;
  }
}

test('Core matchmaker API parity: HTTP verbs, 503 unconfigured, listing order, quickmatch, register/heartbeat/close & memory TTL', async () => {
  let fakeNow = 1_700_000_000_000;
  const unconfigured = createMatchmakerHandler({ store: null });
  const optRes = await invokeHandler(unconfigured, { method: 'OPTIONS' });
  assert.equal(optRes.status, 204);

  const putRes = await invokeHandler(unconfigured, { method: 'PUT' });
  assert.equal(putRes.status, 405);

  const noStoreRes = await invokeHandler(unconfigured, { method: 'GET' });
  assert.equal(noStoreRes.status, 503);

  const store = createMemoryStore(() => fakeNow);
  const handler = createMatchmakerHandler({ store, ttlSec: 30, now: () => fakeNow });

  // Quickmatch creates first room when none exist
  const q1 = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'quickmatch',
      callsign: 'Alpha',
      desiredPlayers: 4,
      mapId: 'hex_crossing',
      mapName: 'Hex Crossing',
    },
  });
  assert.equal(q1.status, 200);
  assert.equal(q1.data.ok, true);
  assert.equal(q1.data.mode, 'host');
  assert.match(q1.data.roomCode, /^MALF-[A-Z2-9]{4}$/);
  assert.match(q1.data.hostSecret, /^[0-9a-f]{32}$/);

  // Register a second room with more players so sorting puts it first
  const r2 = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-2233',
      hostName: 'Bravo',
      players: 2,
      maxPlayers: 4,
      mapId: 'rustbasin',
      mapName: 'Rustbasin Gulch',
    },
  });
  assert.equal(r2.status, 200);
  assert.equal(r2.data.listed, true);

  // List sorts higher player count first and redacts hostSecret
  const listRes = await invokeHandler(handler, { method: 'GET' });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.rooms.length, 2);
  assert.equal(listRes.data.rooms[0].code, 'MALF-2233');
  assert.equal(listRes.data.rooms[1].code, q1.data.roomCode);
  assert.equal(listRes.data.rooms[0].hostSecret, undefined);

  // Quickmatch join filters by exclude and desiredPlayers
  const qJoin = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'quickmatch', desiredPlayers: 4, exclude: ['MALF-2233'] },
  });
  assert.equal(qJoin.status, 200);
  assert.equal(qJoin.data.mode, 'join');
  assert.equal(qJoin.data.roomCode, q1.data.roomCode);

  // Wrong hostSecret rejected on heartbeat
  const badHb = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-2233',
      hostSecret: '0'.repeat(32),
      players: 3,
      maxPlayers: 4,
    },
  });
  assert.equal(badHb.status, 403);

  // Heartbeat with players >= maxPlayers unlists the room
  const fullHb = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-2233',
      hostSecret: r2.data.hostSecret,
      players: 4,
      maxPlayers: 4,
    },
  });
  assert.equal(fullHb.status, 200);
  assert.equal(fullHb.data.listed, false);
  assert.equal(fullHb.data.reason, 'full');

  // Close room with valid hostSecret
  const closeRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'close', roomCode: q1.data.roomCode, hostSecret: q1.data.hostSecret },
  });
  assert.equal(closeRes.status, 200);
  assert.equal(closeRes.data.listed, false);

  // TTL expiration on memory store
  await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-7788',
      hostName: 'TTLHost',
      players: 1,
      maxPlayers: 2,
    },
  });
  fakeNow += 31_000;
  const afterTtl = await invokeHandler(handler, { method: 'GET' });
  assert.equal(afterTtl.data.rooms.length, 0);
});

test('Only the plain room list may be kept by the CDN, for 3 seconds and never in the browser', async () => {
  const noStore = 'no-store, no-cache, must-revalidate';
  const handler = createMatchmakerHandler({ store: createMemoryStore() });
  const cacheControl = async (opts: InvokeApiOptions, status = 200, target = handler) => {
    const res = await invokeHandler(target, opts);
    assert.equal(res.status, status, JSON.stringify(opts));
    assert.equal(res.headers.getHeader('cdn-cache-control'), undefined);
    assert.equal(res.headers.getHeader('vercel-cdn-cache-control'), undefined);
    return res.headers.getHeader('cache-control');
  };

  assert.equal(await cacheControl({}), 'public, max-age=0, s-maxage=3', 'empty list');
  const hosted = await invokeHandler(handler, { method: 'POST', body: { action: 'quickmatch' } });
  assert.equal(hosted.data.mode, 'host');
  assert.equal(hosted.headers.getHeader('cache-control'), noStore, 'the reply with the host secret');
  assert.equal(await cacheControl({}), 'public, max-age=0, s-maxage=3', 'list with a room');

  const uncached: InvokeApiOptions[] = [
    { url: '/api/matchmake?pqc=1' },
    { url: '/api/matchmake?sign=1' },
    { url: '/api/matchmake?other=1' },
    { query: { sign: '1' } },
    { headers: { authorization: 'Bearer x' } },
    { headers: { 'content-length': '2' }, rawStream: '{}' },
    { method: 'POST', body: { action: 'list' } },
    { method: 'POST', body: { action: 'quickmatch' } },
    { method: 'POST', body: { action: 'pqc' } },
  ];
  for (const opts of uncached) assert.equal(await cacheControl(opts), noStore, JSON.stringify(opts));
  assert.equal(await cacheControl({ method: 'POST', body: { action: 'nothing' } }, 400), noStore);
  assert.equal(await cacheControl({ method: 'HEAD' }, 405), noStore);
  assert.equal(await cacheControl({}, 503, createMatchmakerHandler({ store: null })), noStore);

  const broken = createMemoryStore();
  broken.listRooms = async () => {
    throw new Error('Upstash HTTP 500');
  };
  assert.equal(await cacheControl({}, 500, createMatchmakerHandler({ store: broken })), noStore, 'store failure');
});

test('Upstash store executes expected Redis REST commands including NX nonce consumption', async () => {
  const calls: Array<{ url: string; body: unknown }> = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    const body = JSON.parse(String(init?.body ?? 'null'));
    calls.push({ url: String(url), body });
    if (String(url).endsWith('/pipeline')) {
      return new Response(JSON.stringify((body as unknown[]).map(() => ({ result: 'OK' }))), { status: 200 });
    }
    if (body[0] === 'SET' && body.includes('NX')) {
      const seen = calls.filter((c) => Array.isArray(c.body) && c.body[0] === 'SET' && c.body[1] === body[1]);
      return new Response(JSON.stringify({ result: seen.length === 1 ? 'OK' : null }), {
        status: 200,
      });
    }
    if (body[0] === 'SMEMBERS') {
      return new Response(JSON.stringify({ result: ['MALF-AAAA'] }), { status: 200 });
    }
    if (body[0] === 'MGET') {
      return new Response(
        JSON.stringify({
          result: [
            JSON.stringify({
              code: 'MALF-AAAA',
              hostName: 'UpstashHost',
              players: 1,
              maxPlayers: 2,
            }),
          ],
        }),
        { status: 200 }
      );
    }
    return new Response(JSON.stringify({ result: null }), { status: 200 });
  };

  try {
    const store = createUpstashStore('https://upstash.example.com/', 'tok-123');
    await store.putRoom({
      code: 'MALF-AAAA',
      hostSecret: 'a'.repeat(32),
      hostName: 'UpstashHost',
      players: 1,
      maxPlayers: 2,
      mapId: 'rustbasin',
      mapName: 'Rustbasin Gulch',
      createdAt: 100,
    });
    const rooms = await store.listRooms();
    assert.equal(rooms.length, 1);
    assert.equal(rooms[0].code, 'MALF-AAAA');

    assert.equal(await must(store.consumeNonce)('MALF-AAAA:nonce1', 240), true);
    assert.equal(await must(store.consumeNonce)('MALF-AAAA:nonce1', 240), false);
    assert.ok(calls.some((c) => Array.isArray(c.body) && c.body[0] === 'SET' && c.body.includes('NX')));
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('Upstash listing pages past expired codes, stays bounded, and prunes them so Quick Match joins a live room', async () => {
  const live = new Set<string>();
  let index: string[] = [];
  let calls: string[][] = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_url, init) => {
    const cmd = JSON.parse(String(init?.body)) as string[];
    calls.push(cmd);
    let result: unknown = null;
    if (cmd[0] === 'SMEMBERS') result = index;
    if (cmd[0] === 'MGET') {
      result = cmd.slice(1).map((key) => {
        const code = key.replace('mm:room:', '');
        return live.has(code) ? JSON.stringify({ code, hostName: 'Host', players: 1, maxPlayers: 2 }) : null;
      });
    }
    if (cmd[0] === 'SREM') {
      const gone = new Set(cmd.slice(2));
      index = index.filter((code) => !gone.has(code));
    }
    return new Response(JSON.stringify({ result }), { status: 200 });
  };
  const count = (name: string) => calls.filter((c) => c[0] === name).length;
  const codes = (prefix: string, n: number) => Array.from({ length: n }, (_, i) => `${prefix}-${i}`);

  try {
    const store = createUpstashStore('https://upstash.example.com/', 'tok-123');
    const handler = createMatchmakerHandler({ store });

    // One live room behind 150 expired codes
    live.add('MALF-LVVE');
    index = [...codes('OLD', 150), 'MALF-LVVE'];
    const joined = await invokeHandler(handler, { method: 'POST', body: { action: 'quickmatch' } });
    assert.equal(joined.data.mode, 'join');
    assert.equal(joined.data.roomCode, 'MALF-LVVE');
    assert.equal(count('MGET'), 3);
    assert.equal(count('SREM'), 1);
    assert.deepEqual(index, ['MALF-LVVE']);

    // A huge backlog reads at most 600 codes per listing and shrinks each time
    calls = [];
    index = codes('OLD', 2000);
    assert.equal((await store.listRooms()).length, 0);
    assert.equal(count('MGET'), 10);
    assert.equal(index.length, 1400);

    // With enough live rooms one page is all it reads
    calls = [];
    index = codes('NEW', 200);
    for (const code of index) live.add(code);
    assert.equal((await store.listRooms()).length, 60);
    assert.equal(count('MGET'), 1);
    assert.equal(count('SREM'), 0);

    // A partly expired first page does not raise the 60-room cap
    index = ['OLD-0', ...codes('NEW', 200)];
    assert.equal((await store.listRooms()).length, 60);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('PQC discovery, PKCS8 deterministic keyring persistence, signed plaintext responses & pqc:false fallback', async () => {
  // Static PKCS8 keyring persistence produces deterministic keyId
  const kem = crypto.generateKeyPairSync('ml-kem-768');
  const x25519 = crypto.generateKeyPairSync('x25519');
  const dsa = crypto.generateKeyPairSync('ml-dsa-65');
  const opts = {
    kemPrivateKey: kem.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    x25519PrivateKey: x25519.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
    dsaPrivateKey: dsa.privateKey.export({ type: 'pkcs8', format: 'der' }).toString('base64url'),
  };
  const kr1 = loadOrCreateServerKeyring(opts);
  const kr2 = loadOrCreateServerKeyring(opts);
  assert.equal(kr1.ephemeral, false);
  assert.equal(kr1.keyId, kr2.keyId);

  const handler = createMatchmakerHandler({ store: createMemoryStore(), pqc: kr1 });

  // Discovery works via GET ?pqc=1 and POST { action: 'pqc' } even without store
  const noStoreHandler = createMatchmakerHandler({ store: null, pqc: kr1 });
  const discGet = await invokeHandler(noStoreHandler, {
    method: 'GET',
    url: '/api/matchmake?pqc=1',
  });
  assert.equal(discGet.status, 200);
  assert.equal(discGet.data.pqc.supported, true);
  assert.equal(discGet.data.pqc.keyId, kr1.keyId);
  assert.equal(discGet.data.pqc.kem.alg, 'ML-KEM-768');
  assert.equal(discGet.data.pqc.hybridKem.alg, 'X25519-ML-KEM-768');
  assert.equal(discGet.data.pqc.dsa.alg, 'ML-DSA-65');
  assert.equal(verifyPublicBundleSignature(discGet.data.pqc), true);

  const discPost = await invokeHandler(noStoreHandler, { method: 'POST', body: { action: 'pqc' } });
  assert.equal(discPost.status, 200);
  assert.equal(discPost.data.pqc.keyId, kr1.keyId);
  assert.equal(verifyPublicBundleSignature(discPost.data.pqc), true);

  // Signed plaintext GET ?sign=1 and POST sign:true
  const signedGet = await invokeHandler(handler, { method: 'GET', url: '/api/matchmake?sign=1' });
  assert.equal(signedGet.status, 200);
  const { pqcSignature: getSig, ...getPayload } = signedGet.data;
  assert.ok(getSig);
  assert.equal(verifyPqcResponsePayloadSignature(discGet.data.pqc, getPayload, getSig), true);

  const signedPost = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'list', sign: true },
  });
  const { pqcSignature: postSig, ...postPayload } = signedPost.data;
  assert.equal(verifyPqcResponsePayloadSignature(discGet.data.pqc, postPayload, postSig), true);

  // pqc: false gracefully disables PQC
  const disabledHandler = createMatchmakerHandler({ store: createMemoryStore(), pqc: false });
  const disabledDisc = await invokeHandler(disabledHandler, {
    method: 'GET',
    url: '/api/matchmake?pqc=1',
  });
  assert.equal(disabledDisc.status, 200);
  assert.equal(disabledDisc.data.pqc.supported, false);

  const disabledEnv = await invokeHandler(disabledHandler, {
    method: 'POST',
    body: { action: 'pqc_envelope', pqc: {} },
  });
  assert.equal(disabledEnv.status, 501);
  assert.equal(disabledEnv.data.code, 'PQC_UNAVAILABLE');
});

test('PQC envelopes: hybrid X25519-ML-KEM-768 and pure ML-KEM-768 round-trips, tamper rejection, 409 rotation & 64KiB limit', async () => {
  const keyring = loadOrCreateServerKeyring();
  const bundle = exportPublicBundle(keyring);
  const handler = createMatchmakerHandler({ store: createMemoryStore(), pqc: keyring });

  for (const preferHybrid of [true, false]) {
    const { envelope, session } = sealPqcRequestEnvelope(
      bundle,
      {
        action: 'quickmatch',
        callsign: preferHybrid ? 'HybridHost' : 'PureKemHost',
        desiredPlayers: 2,
      },
      { preferHybrid }
    );
    assert.equal(envelope.alg, preferHybrid ? 'X25519-ML-KEM-768' : 'ML-KEM-768');

    const res = await invokeHandler(handler, {
      method: 'POST',
      body: { action: 'pqc_envelope', pqc: envelope },
    });
    assert.equal(res.status, 200);
    assert.equal(res.data.ok, true);
    const decrypted = openPqcResponseEnvelope(bundle, session, res.data.pqc);
    assert.equal(decrypted.ok, true);
    assert.match(String(decrypted.roomCode), /^MALF-[A-Z2-9]{4}$/);
  }

  // Tampered tag rejected
  const tampered = sealPqcRequestEnvelope(bundle, { action: 'list' }).envelope;
  tampered.tag = toBase64Url(crypto.randomBytes(16));
  const tamperedRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'pqc_envelope', pqc: tampered },
  });
  assert.equal(tamperedRes.status, 400);
  assert.equal(tamperedRes.data.code, 'PQC_DECRYPT_FAILED');

  // Tampered response signature rejected by client openPqcResponseEnvelope
  const { envelope: listEnv, session: listSess } = sealPqcRequestEnvelope(bundle, {
    action: 'list',
  });
  const listRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'pqc_envelope', pqc: listEnv },
  });
  const badRespEnv = { ...listRes.data.pqc, signature: toBase64Url(crypto.randomBytes(3309)) };
  assert.throws(() => openPqcResponseEnvelope(bundle, listSess, badRespEnv), /Invalid PQC response signature/);

  // Stale keyId -> 409 PQC_KEY_ROTATED
  const rotatedEnv = sealPqcRequestEnvelope(bundle, { action: 'list' }).envelope;
  rotatedEnv.keyId = '0000000000000000';
  const rotatedRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'pqc_envelope', pqc: rotatedEnv },
  });
  assert.equal(rotatedRes.status, 409);
  assert.equal(rotatedRes.data.code, 'PQC_KEY_ROTATED');

  // Nested pqc_envelope rejected
  const nested = sealPqcRequestEnvelope(bundle, { action: 'pqc_envelope', pqc: {} }).envelope;
  const nestedRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'pqc_envelope', pqc: nested },
  });
  assert.equal(nestedRes.status, 400);
  assert.equal(nestedRes.data.code, 'PQC_NESTED_ENVELOPE');

  // > 64 KiB stream body rejected with 413
  const oversized = JSON.stringify({ action: 'list', pad: 'x'.repeat(70_000) });
  const bigRes = await invokeHandler(handler, { method: 'POST', rawStreamBody: oversized });
  assert.equal(bigRes.status, 413);
});

test('ML-DSA host auth: registration with a signing key, rooms listed without it, signed heartbeat/close, tamper/stale/replay rejection', async () => {
  let fakeNow = 1_700_000_000_000;
  const handler = createMatchmakerHandler({
    store: createMemoryStore(() => fakeNow),
    now: () => fakeNow,
  });

  const hostDsa = crypto.generateKeyPairSync('ml-dsa-65');
  const otherDsa = crypto.generateKeyPairSync('ml-dsa-65');

  const hostPqcPublicKey = toBase64Url(hostDsa.publicKey.export({ type: 'spki', format: 'der' }));

  const regRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-PQ99',
      hostName: 'QuantumHost',
      players: 1,
      maxPlayers: 4,
      hostPqcPublicKey,
      hostPqcAlg: 'ML-DSA-65',
    },
  });
  assert.equal(regRes.status, 200);
  const publicRoom = {
    code: 'MALF-PQ99',
    hostName: 'QuantumHost',
    players: 1,
    maxPlayers: 4,
    mapId: 'rustbasin',
    mapName: 'Rustbasin Gulch',
    gameMode: 'skirmish',
    createdAt: fakeNow,
  };
  assert.deepEqual(regRes.data.room, publicRoom);

  // Neither the polled list nor Quick Match sends the multi-kilobyte signing key
  for (const req of [
    { method: 'GET', url: '/api/matchmake' },
    { method: 'GET', url: '/api/matchmake?sign=1' },
    { method: 'POST', body: { action: 'list' } },
  ]) {
    const listRes = await invokeHandler(handler, req);
    assert.deepEqual(listRes.data.rooms, [publicRoom]);
  }
  const joinRes = await invokeHandler(handler, { method: 'POST', body: { action: 'quickmatch' } });
  assert.equal(joinRes.data.mode, 'join');
  assert.deepEqual(joinRes.data.room, publicRoom);

  // Signed heartbeat WITHOUT hostSecret succeeds
  const hbAuth = signHostPqcAuth(
    hostDsa.privateKey,
    'ML-DSA-65',
    'heartbeat',
    'MALF-PQ99',
    fakeNow,
    'nonce-heartbeat-0001'
  );
  const hbRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-PQ99',
      players: 2,
      maxPlayers: 4,
      pqcAuth: hbAuth,
    },
  });
  assert.equal(hbRes.status, 200);
  assert.equal(hbRes.data.room.players, 2);

  // Replay of exact same nonce rejected with 403
  const replayRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-PQ99',
      players: 3,
      maxPlayers: 4,
      pqcAuth: hbAuth,
    },
  });
  assert.equal(replayRes.status, 403);
  assert.equal(replayRes.data.code, 'PQC_AUTH_REPLAY');

  // Wrong signing key rejected with 403
  const wrongAuth = signHostPqcAuth(
    otherDsa.privateKey,
    'ML-DSA-65',
    'heartbeat',
    'MALF-PQ99',
    fakeNow,
    'nonce-wrong-key-0002'
  );
  const wrongRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-PQ99',
      players: 3,
      maxPlayers: 4,
      pqcAuth: wrongAuth,
    },
  });
  assert.equal(wrongRes.status, 403);

  // Stale timestamp (> 120s) rejected with 403
  const staleAuth = signHostPqcAuth(
    hostDsa.privateKey,
    'ML-DSA-65',
    'heartbeat',
    'MALF-PQ99',
    fakeNow - 130_000,
    'nonce-stale-time-0003'
  );
  const staleRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-PQ99',
      players: 3,
      maxPlayers: 4,
      pqcAuth: staleAuth,
    },
  });
  assert.equal(staleRes.status, 403);
  assert.equal(staleRes.data.code, 'PQC_AUTH_STALE');

  // Signed close WITHOUT hostSecret succeeds
  const closeAuth = signHostPqcAuth(
    hostDsa.privateKey,
    'ML-DSA-65',
    'close',
    'MALF-PQ99',
    fakeNow,
    'nonce-close-000004'
  );
  const closeRes = await invokeHandler(handler, {
    method: 'POST',
    body: { action: 'close', roomCode: 'MALF-PQ99', pqcAuth: closeAuth },
  });
  assert.equal(closeRes.status, 200);
  assert.equal(closeRes.data.listed, false);
});

test('End-to-end MatchmakerClient (WebCrypto) <-> api/matchmake.ts (Node crypto): required PQC lifecycle, rotation recovery, legacy mode & peer ML-KEM', async () => {
  const store = createMemoryStore();
  let activeKeyring = loadOrCreateServerKeyring();
  let activeHandler = createMatchmakerHandler({ store, pqc: activeKeyring });

  const origFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => makeHandlerFetch(activeHandler)(url, init);

  try {
    const client = new MatchmakerClient({
      endpoint: 'https://malfuture.test/api/matchmake',
      heartbeatIntervalMs: 60_000,
      pqcMode: 'required',
    });

    const qRes = await client.quickMatch({
      callsign: 'WebCryptoHost',
      desiredPlayers: 4,
      mapId: 'neon_undercity',
      mapName: 'Neon Undercity',
    });
    assert.equal(qRes.ok, true);
    assert.equal(qRes.mode, 'host');
    const state = client.getState();
    assert.equal(state.pqcActive, true);
    assert.equal(state.pqcAlg, 'X25519-ML-KEM-768');
    assert.equal(state.pqcKeyId, activeKeyring.keyId);
    const stored = await store.getRoom(String(qRes.roomCode));
    assert.equal(stored?.hostPqcPublicKey, client.getHostPqcIdentity()?.publicKey);

    // Peer-to-peer ML-KEM encapsulation -> host decapsulation round-trip
    const hostKem = await generateHostKemKeyPair('ML-KEM-768');
    const peerEnc = await encapsulateForPeer(hostKem.publicKey, 'ML-KEM-768');
    const hostDecap = await decapsulateFromPeer(hostKem.privateKey, peerEnc.ciphertext, 'ML-KEM-768');
    assert.equal(Buffer.from(peerEnc.sharedKey).equals(Buffer.from(hostDecap)), true);

    // Encrypted listRooms in required mode
    const listed = await client.listRooms();
    assert.equal(listed.ok, true);
    assert.equal(listed.rooms.length, 1);
    assert.equal(listed.rooms[0].code, qRes.roomCode);

    // Simulate server key rotation -> client detects 409 PQC_KEY_ROTATED, refreshes bundle, and succeeds transparently
    activeKeyring = loadOrCreateServerKeyring();
    activeHandler = createMatchmakerHandler({ store, pqc: activeKeyring });

    const hbRes = await client._sendHeartbeat();
    assert.equal(hbRes?.ok, true);
    assert.equal(client.getState().pqcKeyId, activeKeyring.keyId);

    // Close room cleanly
    await client.closeRoom();
    const afterClose = await client.listRooms();
    assert.equal(afterClose.rooms.length, 0);

    // Legacy client with pqcMode: 'off' works seamlessly against the same server
    const legacy = new MatchmakerClient({
      endpoint: 'https://malfuture.test/api/matchmake',
      heartbeatIntervalMs: 60_000,
      pqcMode: 'off',
    });
    const legHost = await legacy.quickMatch({ callsign: 'LegacyHost', desiredPlayers: 2 });
    assert.equal(legHost.ok, true);
    assert.equal(legHost.mode, 'host');
    assert.equal(legacy.getState().pqcActive, false);
    await legacy.closeRoom();
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('MatchmakerClient sends the host signing key and no other key when it hosts and on each heartbeat', async () => {
  const handler = createMatchmakerHandler({ store: createMemoryStore(), pqc: false });
  await withCapturedMatchmakerFetch(handler, async (sentBodies) => {
    const client = new MatchmakerClient({ heartbeatIntervalMs: 60_000 });
    await client.quickMatch({ callsign: 'KeyHost', desiredPlayers: 2 });
    assert.equal((await client._sendHeartbeat())?.listed, true);
    assert.deepEqual(
      sentBodies.map((b) => b.action),
      ['quickmatch', 'heartbeat']
    );
    for (const body of sentBodies) {
      assert.deepEqual(
        Object.keys(body).filter((k) => k.endsWith('PublicKey')),
        ['hostPqcPublicKey']
      );
    }
    await client.closeRoom();
  });
});

test('Matchmaker allows players: 0 for Spectator Host open lobbies on register and heartbeat', async () => {
  const store = createMemoryStore();
  const handler = createMatchmakerHandler({ store });

  const regRes = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-SP23',
      hostName: 'Shoutcaster',
      players: 0,
      maxPlayers: 6,
      mapId: 'rustbasin',
      mapName: 'Rustbasin Gulch',
    },
  });
  assert.equal(regRes.status, 200);
  assert.equal(regRes.data.ok, true);
  assert.equal(regRes.data.listed, true);
  assert.equal(regRes.data.room.players, 0);
  assert.equal(regRes.data.room.maxPlayers, 6);

  const listRes = await invokeHandler(handler, { method: 'GET' });
  assert.equal(listRes.status, 200);
  assert.equal(listRes.data.rooms.length, 1);
  assert.equal(listRes.data.rooms[0].players, 0);

  const hbZero = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-SP23',
      hostSecret: regRes.data.hostSecret,
      players: 0,
      maxPlayers: 6,
    },
  });
  assert.equal(hbZero.status, 200);
  assert.equal(hbZero.data.listed, true);
  assert.equal(hbZero.data.room.players, 0);

  const hbFull = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-SP23',
      hostSecret: regRes.data.hostSecret,
      players: 6,
      maxPlayers: 6,
    },
  });
  assert.equal(hbFull.status, 200);
  assert.equal(hbFull.data.listed, false);
  assert.equal(hbFull.data.reason, 'full');
});

test('MatchmakerClient publishes and syncs a spectator host with 0 players, listed as 0/N, and keeps a 28-character host name', async () => {
  const store = createMemoryStore();
  const handler = createMatchmakerHandler({ store });
  const hostName = 'Shoutcaster-Of-The-Neon-Mono'; // 28 characters
  assert.equal(hostName.length, 28);
  await withCapturedMatchmakerFetch(handler, async (sentBodies) => {
    const client = new MatchmakerClient({
      endpoint: 'https://malfuture.test/api/matchmake',
      heartbeatIntervalMs: 60_000,
      pqcMode: 'off',
    });
    const reg = await client.publishRoom({
      roomCode: 'MALF-SP45',
      hostName,
      players: 0,
      maxPlayers: 4,
      mapId: 'rustbasin',
      mapName: 'Rustbasin Gulch',
    });
    assert.equal(reg.ok, true);
    assert.equal(reg.listed, true);
    const registerBody = must(sentBodies.find((b) => b.action === 'register'));
    assert.equal(registerBody.players, 0, 'Client sends 0, not Math.max(1, players)');
    const regRoom = must(reg.room);
    assert.equal(regRoom.players, 0);
    assert.equal(regRoom.hostName, hostName);

    const listed = await client.listRooms();
    assert.equal(listed.rooms.length, 1);
    assert.equal(listed.rooms[0].players, 0);
    assert.equal(listed.rooms[0].maxPlayers, 4);
    assert.equal(listed.rooms[0].hostName, hostName);

    // A guest joins, then leaves: syncRoom must send 0 again.
    await client.syncRoom({ players: 1, maxPlayers: 4 });
    assert.equal((await client.listRooms()).rooms[0].players, 1);
    await client.syncRoom({ players: 0, maxPlayers: 4 });
    const hb = must(sentBodies.filter((b) => b.action === 'heartbeat').at(-1));
    assert.equal(hb.players, 0);
    assert.equal((await client.listRooms()).rooms[0].players, 0);
    await client.closeRoom();
  });
});

test('Matchmaker gameMode field: quickmatch, register, heartbeat, sanitisation, missing-field Skirmish default & client payload', async () => {
  const store = createMemoryStore();
  const handler = createMatchmakerHandler({ store });

  // 1. Older room record without gameMode defaults to 'skirmish' when listed
  await store.putRoom({
    code: 'MALF-OLD2',
    hostSecret: 'b'.repeat(32),
    hostName: 'LegacyHost',
    players: 1,
    maxPlayers: 4,
    mapId: 'rustbasin',
    mapName: 'Rustbasin Gulch',
    createdAt: 1_700_000_000_000,
  });

  // 2. Register with explicit gameMode and dirty whitespace/newline input -> sanitised like mapName
  const regSiege = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-SG23',
      hostName: 'SiegeHost',
      players: 1,
      maxPlayers: 4,
      mapId: 'bastion_caldera',
      mapName: 'Bastion Caldera',
      gameMode: '  siege_protocol\n\t  ',
    },
  });
  assert.equal(regSiege.status, 200);
  assert.equal(regSiege.data.room.gameMode, 'siege_protocol');

  // 3. Overlong gameMode is truncated to 32 chars and blank defaults to 'skirmish'
  const regLong = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-LN23',
      hostName: 'LongHost',
      players: 1,
      maxPlayers: 2,
      gameMode: 'mode_' + 'x'.repeat(50),
    },
  });
  assert.equal(regLong.data.room.gameMode.length, 32);

  const regBlank = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'register',
      roomCode: 'MALF-BL23',
      hostName: 'BlankHost',
      players: 1,
      maxPlayers: 2,
      gameMode: '   \n\t  ',
    },
  });
  assert.equal(regBlank.data.room.gameMode, 'skirmish');

  // 4. Heartbeat preserves existing gameMode if omitted and updates it when supplied
  const hbKeep = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'heartbeat',
      roomCode: 'MALF-SG23',
      hostSecret: regSiege.data.hostSecret,
      players: 2,
      maxPlayers: 4,
    },
  });
  assert.equal(hbKeep.data.room.gameMode, 'siege_protocol');

  // 5. List returns gameMode on every room, defaulting legacy room to 'skirmish'
  const listRes = await invokeHandler(handler, { method: 'GET' });
  assert.equal(listRes.status, 200);
  const byCode = new Map<string, { code: string; gameMode?: string }>(
    (listRes.data.rooms as Array<{ code: string; gameMode?: string }>).map((r) => [r.code, r])
  );
  assert.equal(must(byCode.get('MALF-OLD2')).gameMode, 'skirmish');
  assert.equal(must(byCode.get('MALF-SG23')).gameMode, 'siege_protocol');
  assert.equal(must(byCode.get('MALF-BL23')).gameMode, 'skirmish');

  // 6. QuickMatch filters by gameMode and stores gameMode when creating a new room
  const qmNomad = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'quickmatch',
      callsign: 'NomadHost',
      desiredPlayers: 4,
      mapId: 'caravan_wastes',
      mapName: 'Caravan Wastes',
      gameMode: 'nomadic_mcv',
    },
  });
  assert.equal(qmNomad.status, 200);
  assert.equal(qmNomad.data.mode, 'host', 'does not join Skirmish or Siege rooms when looking for nomadic_mcv');
  assert.equal(qmNomad.data.room.gameMode, 'nomadic_mcv');

  const qmJoinNomad = await invokeHandler(handler, {
    method: 'POST',
    body: {
      action: 'quickmatch',
      callsign: 'NomadGuest',
      desiredPlayers: 4,
      gameMode: 'nomadic_mcv',
    },
  });
  assert.equal(qmJoinNomad.data.mode, 'join');
  assert.equal(qmJoinNomad.data.roomCode, qmNomad.data.roomCode);
  assert.equal(qmJoinNomad.data.room.gameMode, 'nomadic_mcv');

  // 7. MatchmakerClient sends gameMode on quickMatch, publishRoom, and syncRoom
  await withCapturedMatchmakerFetch(handler, async (sentBodies) => {
    const client = new MatchmakerClient({
      endpoint: 'https://malfuture.test/api/matchmake',
      heartbeatIntervalMs: 60_000,
      pqcMode: 'off',
    });
    const pub = await client.publishRoom({
      roomCode: 'MALF-DM23',
      hostName: 'DoomHost',
      players: 1,
      maxPlayers: 4,
      mapId: 'neon_undercity',
      mapName: 'Neon Undercity',
      gameMode: 'superweapon_race',
    });
    assert.equal(must(pub.room).gameMode, 'superweapon_race');
    assert.equal(must(sentBodies.find((b) => b.action === 'register')).gameMode, 'superweapon_race');

    await client.syncRoom({ players: 2, maxPlayers: 4 });
    const hbBody = must(sentBodies.filter((b) => b.action === 'heartbeat').at(-1));
    assert.equal(hbBody.gameMode, 'superweapon_race');
    await client.closeRoom();

    const qmClient = await client.quickMatch({
      callsign: 'GauntletHost',
      desiredPlayers: 2,
      mapId: 'gauntlet_blackout',
      mapName: 'Operation Blackout',
      gameMode: 'tactical_gauntlet',
    });
    assert.equal(qmClient.mode, 'host');
    assert.equal(must(qmClient.room).gameMode, 'tactical_gauntlet');
    assert.equal(must(sentBodies.filter((b) => b.action === 'quickmatch').at(-1)).gameMode, 'tactical_gauntlet');
    await client.closeRoom();
  });
});
