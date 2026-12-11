import { test } from 'vite-plus/test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync, gunzipSync } from 'node:zlib';
import {
  createMemoryStore,
  createUpstashStore,
  DEFAULT_REPLAY_TTL_SEC,
  MAX_REPLAY_COMMANDS,
  sanitizeMetaText,
  extractReplayMeta,
  validateReplayV2Payload,
  type ReplayMeta,
  type ReplayStore,
} from '../api/_replayStore.js';
import { createReplaysHandler, rateLimitKeyForIp, type ReplaysRequest, type ReplaysResponse } from '../api/replays.js';
import { createReplayPageHandler } from '../api/replay-page.js';
import { createReplayOgHandler } from '../api/replay-og.js';
import { invokeApiHandler, makeMockApiRes, must, type InvokeApiOptions } from './simBatchHelpers.js';

function invoke<Req, Res>(handler: (req: Req, res: Res) => unknown, opts: InvokeApiOptions = {}) {
  return invokeApiHandler(handler, { url: '/api/replays', ...opts });
}

function createReplayHandlers(adminToken = 'adm') {
  const store = createMemoryStore();
  const replays = createReplaysHandler({ store, adminToken });
  const page = createReplayPageHandler({ store, baseUrl: 'https://malfuture.com' });
  const og = createReplayOgHandler({ store });
  return { store, replays, page, og };
}

function makeSampleReplayV2(overrides = {}) {
  return {
    format: 'malfreplay',
    v: 2,
    mapgenVersion: 3,
    tickRate: 20,
    createdAt: 1733245000000,
    totalTicks: 2400,
    header: {
      title: 'Alpha & <script> vs Beta — Rustbasin',
      simVersion: '2.0.0',
      mapId: 'rustbasin',
      seed: 1337,
      mapgenVersion: 3,
      dayNightEnabled: true,
      weatherEnabled: true,
      teams: [
        {
          id: 0,
          name: 'Alpha<Tag>',
          faction: 'ironbloom',
          allianceTeam: 1,
          colorIndex: 0,
          isHuman: true,
        },
        {
          id: 1,
          name: 'BetaCommander',
          faction: 'glassbone',
          allianceTeam: 2,
          colorIndex: 1,
          isHuman: true,
        },
      ],
    },
    commands: [
      {
        tick: 10,
        seq: 0,
        team: 0,
        cmd: 'placeBuilding',
        payload: { type: 'power', tx: 10, tz: 10 },
      },
    ],
    summary: { winner: 1, winningTeams: [0], durationSec: 120 },
    ...overrides,
  };
}

test('Replay API uploads binary & JSON v2 payloads, extracts metadata, serves downloads cached for less than their lifetime & honors 90-day TTL', async () => {
  let nowMs = 1_700_000_000_000;
  const store = createMemoryStore(() => nowMs);
  const replays = createReplaysHandler({
    store,
    now: () => nowMs,
    baseUrl: 'https://malfuture.com',
  });

  const sample = makeSampleReplayV2();
  const gz = gzipSync(Buffer.from(JSON.stringify(sample), 'utf8'));

  // 1. JSON base64 upload
  const postJson = await invoke(replays, {
    method: 'POST',
    url: '/api/replays',
    body: { blob: gz.toString('base64'), title: 'Grand Final <Bo3>' },
  });
  assert.equal(postJson.statusCode, 201);
  const created = postJson.json();
  assert.equal(created.ok, true);
  assert.ok(created.id.length >= 8);
  assert.equal(created.url, `https://malfuture.com/r/${created.id}`);
  assert.equal(created.expiresAt, nowMs + DEFAULT_REPLAY_TTL_SEC * 1000);
  assert.equal(created.meta.title, 'Grand Final <Bo3>');
  assert.equal(created.meta.teams[0].isWinner, true);
  assert.equal(created.meta.teams[1].isWinner, undefined, 'only teams in the winning alliance are marked');
  assert.equal(created.meta.winner, 1, 'meta.winner is the winning alliance id');

  // 2. Binary gzipped upload
  const postBin = await invoke(replays, {
    method: 'POST',
    url: '/api/replays',
    headers: { 'content-type': 'application/gzip', 'x-replay-title': 'Binary Match' },
    rawStream: gz,
  });
  assert.equal(postBin.statusCode, 201);
  assert.equal(postBin.json().meta.title, 'Binary Match');

  // 3. GET raw binary: cached, but never as immutable, since the record expires
  const getBlob = await invoke(replays, { method: 'GET', url: `/api/replays?id=${created.id}` });
  assert.equal(getBlob.statusCode, 200);
  assert.equal(getBlob.getHeader('content-type'), 'application/gzip');
  const blobCacheControl = must(getBlob.getHeader('cache-control'));
  assert.doesNotMatch(blobCacheControl, /immutable/);
  const maxAges = [...blobCacheControl.matchAll(/max-age=(\d+)/g)].map((m) => Number(m[1]));
  assert.ok(maxAges.length > 0 && maxAges.every((a) => a < DEFAULT_REPLAY_TTL_SEC), 'no cache outlives the replay');
  const decoded = JSON.parse(gunzipSync(getBlob.buffer).toString('utf8'));
  assert.equal(decoded.v, 2);

  // 4. GET metadata JSON
  const getMeta = await invoke(replays, {
    method: 'GET',
    url: `/api/replays?id=${created.id}&meta=1`,
  });
  assert.equal(getMeta.statusCode, 200);
  assert.equal(getMeta.json().meta.mapId, 'rustbasin');

  // 5. Expires cleanly after 90-day TTL
  nowMs += DEFAULT_REPLAY_TTL_SEC * 1000 + 1000;
  const expired = await invoke(replays, { method: 'GET', url: `/api/replays?id=${created.id}` });
  assert.equal(expired.statusCode, 404);
});

test('Replay API rejects v1 payloads, gzip bombs, oversized blobs, rate limits, and enforces REPLAY_ADMIN_TOKEN', async () => {
  let nowMs = 1_700_000_000_000;
  const store = createMemoryStore(() => nowMs);
  const replays = createReplaysHandler({
    store,
    adminToken: 'super-secret-admin',
    now: () => nowMs,
    rateLimitMax: 4,
  });

  // 1. Reject v1 replay
  const v1Gz = gzipSync(Buffer.from(JSON.stringify(makeSampleReplayV2({ v: 1 })), 'utf8'));
  const resV1 = await invoke(replays, { method: 'POST', rawStream: v1Gz });
  assert.equal(resV1.statusCode, 400);

  // 2. Reject gzip bomb (>4 MB decompressed)
  const bomb = gzipSync(Buffer.alloc(4 * 1024 * 1024 + 4096, 0x41));
  assert.ok(bomb.length < 512 * 1024, 'Highly compressible 4MB+ bomb still fits under 512KB compressed');
  const resBomb = await invoke(replays, { method: 'POST', rawStream: bomb });
  assert.equal(resBomb.statusCode, 413);
  assert.equal(resBomb.json().code, 'GZIP_BOMB');

  // 3. Unauthorized permanent/vanity request -> 403
  const v2Gz = gzipSync(Buffer.from(JSON.stringify(makeSampleReplayV2()), 'utf8'));
  const unauthPerm = await invoke(replays, {
    method: 'POST',
    body: { blob: v2Gz.toString('base64'), permanent: true, slug: 'worlds-final-1' },
  });
  assert.equal(unauthPerm.statusCode, 403);

  // 4. Rate limit enforcement (4th upload allowed above, 5th from same IP -> 429)
  // Note: v1, bomb, and unauthPerm already consumed 3 rate limit checks; 4th succeeds, 5th hits 429!
  const authPerm = await invoke(replays, {
    method: 'POST',
    headers: { authorization: 'Bearer super-secret-admin' },
    body: { blob: v2Gz.toString('base64'), permanent: true, slug: 'worlds-final-1' },
  });
  assert.equal(authPerm.statusCode, 201);
  assert.equal(authPerm.json().expiresAt, null);
  assert.equal(authPerm.json().id, 'worlds-final-1');

  const rateLimited = await invoke(replays, {
    method: 'POST',
    headers: { authorization: 'Bearer super-secret-admin' },
    body: { blob: v2Gz.toString('base64') },
  });
  assert.equal(rateLimited.statusCode, 429);

  // 5. Vanity slug conflict -> 409 from fresh IP
  const conflict = await invoke(replays, {
    method: 'POST',
    headers: { 'x-forwarded-for': '203.0.113.99', authorization: 'Bearer super-secret-admin' },
    body: { blob: v2Gz.toString('base64'), slug: 'worlds-final-1' },
  });
  assert.equal(conflict.statusCode, 409);

  // 6. Permanent replay stays alive past 90-day TTL
  nowMs += DEFAULT_REPLAY_TTL_SEC * 2000;
  const stillThere = await invoke(replays, {
    method: 'GET',
    url: '/api/replays?id=worlds-final-1&meta=1',
  });
  assert.equal(stillThere.statusCode, 200);
});

test('Replay share landing (/r/:id) & OG card endpoint generate escaped OG/Twitter tags and valid 1200x630 PNG/SVG', async () => {
  const { replays, page, og } = createReplayHandlers();

  const v2Gz = makeGz(makeSampleReplayV2());
  await invoke(replays, {
    method: 'POST',
    headers: { authorization: 'Bearer adm' },
    body: { blob: v2Gz.toString('base64'), slug: 'card-test-1' },
  });

  // Crawlers and browsers get the same body (one cacheable response): escaped OG/Twitter
  // tags plus a script-only redirect to /?replay=<id>; no user-agent branch, no meta refresh.
  const botRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1',
    headers: { 'user-agent': 'Twitterbot/1.0' },
  });
  assert.equal(botRes.statusCode, 200);
  assert.match(botRes.text, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(botRes.text, /https:\/\/malfuture\.com\/api\/replay-og\?id=card-test-1/);
  assert.doesNotMatch(botRes.text, /<Tag>/, 'Callsigns must be HTML-escaped');
  assert.doesNotMatch(botRes.text, /http-equiv="refresh"/i, 'No meta refresh for crawlers to follow');
  assert.match(must(botRes.getHeader('cache-control')), /s-maxage=300/);

  const browserRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1',
    headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' },
  });
  assert.equal(browserRes.statusCode, 200);
  assert.match(browserRes.text, /window\.location\.replace\("\/\?replay=card-test-1"\)/);
  assert.equal(browserRes.text, botRes.text, 'Crawler and browser bodies must be identical');
  assert.equal(browserRes.getHeader('vary'), 'Accept-Language');

  // Localized replay landing via Accept-Language & ?lang=
  const jaRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1',
    headers: { 'accept-language': 'ja-JP,ja;q=0.9,en;q=0.5' },
  });
  assert.equal(jaRes.statusCode, 200);
  assert.match(jaRes.text, /<html lang="ja">/);
  assert.match(jaRes.text, /og:locale" content="ja_JP"/);
  assert.match(jaRes.text, /api\/replay-og\?id=card-test-1&amp;lang=ja/);
  assert.equal(jaRes.getHeader('vary'), 'Accept-Language');

  const koOverrideRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1&lang=ko',
    headers: { 'accept-language': 'de-DE,de;q=0.9' },
  });
  assert.equal(koOverrideRes.statusCode, 200);
  assert.match(koOverrideRes.text, /<html lang="ko">/);
  assert.match(koOverrideRes.text, /og:locale" content="ko_KR"/);
  assert.match(koOverrideRes.text, /api\/replay-og\?id=card-test-1&amp;lang=ko/);

  // 404 HTML for unknown ID
  const missingRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=nonexistent-99',
  });
  assert.equal(missingRes.statusCode, 404);

  // OG raster PNG endpoint returns valid 1200x630 PNG across all 7 launch locales
  for (const loc of ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja']) {
    const pngRes = await invoke(og, {
      method: 'GET',
      url: `/api/replay-og?id=card-test-1&lang=${loc}`,
    });
    assert.equal(pngRes.statusCode, 200, `PNG 200 for ${loc}`);
    assert.equal(pngRes.getHeader('content-type'), 'image/png');
    assert.equal(pngRes.getHeader('vary'), 'Accept-Language');
    const png = pngRes.buffer;
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
    assert.equal(png.readUInt32BE(16), 1200);
    assert.equal(png.readUInt32BE(20), 630);
    assert.ok(png.length > 5000, `Localized PNG for ${loc} must have rendered glyph content`);
  }

  // Optional SVG preview
  const svgRes = await invoke(og, {
    method: 'GET',
    url: '/api/replay-og?id=card-test-1&format=svg',
  });
  assert.equal(svgRes.statusCode, 200);
  assert.match(must(svgRes.getHeader('content-type')), /image\/svg\+xml/);
  assert.match(svgRes.text, /WATCH IN OBSERVER MODE/);

  // Missing OG returns 404
  const ogMissing = await invoke(og, { method: 'GET', url: '/api/replay-og?id=missing-1' });
  assert.equal(ogMissing.statusCode, 404);
});

function makeGz(replay: unknown): Buffer {
  return gzipSync(Buffer.from(JSON.stringify(replay), 'utf8'));
}

function postSampleReplay(store: ReplayStore) {
  const replays = createReplaysHandler({ store });
  return invoke(replays, {
    method: 'POST',
    body: { blob: makeGz(makeSampleReplayV2()).toString('base64') },
  });
}

/** Stub fetch that answers Upstash REST calls from a per-command table; records every call. */
function stubUpstashFetch(answer: (cmd: unknown[]) => unknown) {
  const calls: Array<{ url: string; body: unknown[] }> = [];
  const fetchFn: typeof globalThis.fetch = async (url, init = {}) => {
    const body = JSON.parse(String(init.body ?? '[]')) as unknown[];
    calls.push({ url: String(url), body });
    const isPipeline = String(url).endsWith('/pipeline');
    const payload = isPipeline ? (body as unknown[][]).map((cmd) => answer(cmd)) : answer(body);
    return new Response(JSON.stringify(payload), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  };
  return { calls, fetchFn };
}

async function withFetch<T>(fetchFn: typeof globalThis.fetch, fn: () => Promise<T>): Promise<T> {
  const orig = globalThis.fetch;
  globalThis.fetch = fetchFn;
  try {
    return await fn();
  } finally {
    globalThis.fetch = orig;
  }
}

test('Upstash pipeline item errors fail the call: a failed SET refuses the publish and a rate-limit error is not an allowance', async () => {
  // Upstash answers a pipeline with HTTP 200 and one { result } or { error } per command.
  const setFails = stubUpstashFetch((cmd) => {
    if (cmd[0] === 'SET') return { error: 'OOM command not allowed when used memory > maxmemory' };
    if (cmd[0] === 'INCR') return { result: 1 };
    if (cmd[0] === 'EXPIRE') return { result: 1 };
    if (cmd[0] === 'EXISTS') return { result: 0 };
    return { result: null };
  });
  await withFetch(setFails.fetchFn, async () => {
    const store = createUpstashStore('https://redis.example.test', 'stub-token');
    await assert.rejects(() => store.putReplay('abc123', { id: 'abc123' } as ReplayMeta, 'AAAA', 60), /OOM/);
    const res = await postSampleReplay(store);
    assert.equal(res.statusCode, 503, 'A failed SET must not answer 201 with a dead link');
    assert.equal(res.json().code, 'STORE_UNAVAILABLE');
    assert.equal(res.getHeader('cache-control'), 'no-store');
  });

  // The rate-limit counter uses INCR then EXPIRE ... NX in one pipeline.
  // EXISTS answers 0, so an upload that got past the limit would find a free id and be stored:
  // only the rate-limit refusal can answer STORE_UNAVAILABLE here.
  const rlFails = stubUpstashFetch((cmd) => {
    if (cmd[0] === 'INCR') return { error: 'WRONGTYPE Operation against a key holding the wrong kind of value' };
    if (cmd[0] === 'EXISTS') return { result: 0 };
    return { result: cmd[0] === 'SET' ? 'OK' : 1 };
  });
  await withFetch(rlFails.fetchFn, async () => {
    const store = createUpstashStore('https://redis.example.test', 'stub-token');
    await assert.rejects(() => store.checkRateLimit('203.0.113.1', 20, 3600), /WRONGTYPE/);
    const res = await postSampleReplay(store);
    assert.equal(res.statusCode, 503, 'Rate-limit store failure must refuse the upload, not fail open');
    assert.equal(res.json().code, 'STORE_UNAVAILABLE');
    assert.ok(!rlFails.calls.some((c) => Array.isArray(c.body[0]) && c.body[0][0] === 'SET'), 'Nothing stored');
    const pipeline = must(rlFails.calls.filter((c) => c.url.endsWith('/pipeline')).at(-1));
    assert.deepEqual(pipeline.body[1], ['EXPIRE', 'rp:rl:203.0.113.10', 3600, 'NX']);
  });

  // A non-array pipeline answer (for example a whole-request error object) is an error too.
  const notArray = async () =>
    new Response(JSON.stringify({ error: 'ERR max request size exceeded' }), { status: 200 });
  await withFetch(notArray, async () => {
    const store = createUpstashStore('https://redis.example.test', 'stub-token');
    await assert.rejects(() => store.checkRateLimit('203.0.113.1', 20, 3600));
    await assert.rejects(() => store.putReplay('abc123', { id: 'abc123' } as ReplayMeta, 'AAAA', null));
  });

  // Happy path still works and counts.
  const ok = stubUpstashFetch((cmd) => (cmd[0] === 'INCR' ? { result: 3 } : { result: cmd[0] === 'SET' ? 'OK' : 1 }));
  await withFetch(ok.fetchFn, async () => {
    const store = createUpstashStore('https://redis.example.test', 'stub-token');
    assert.deepEqual(await store.checkRateLimit('203.0.113.1', 2, 3600), {
      allowed: false,
      count: 3,
    });
    await store.putReplay('abc123', { id: 'abc123' } as ReplayMeta, 'AAAA', 60);
  });
});

test('Share page and card: prototype-key map ids and factions, store outages, and no-store on every error answer', async () => {
  const { replays, page, og } = createReplayHandlers();

  for (const key of ['constructor', '__proto__', 'toString']) {
    const replay = makeSampleReplayV2();
    replay.header.mapId = key;
    replay.header.teams = replay.header.teams.map((t) => ({ ...t, faction: key }));
    const slug = `proto-${key.replace(/_/g, 'u')}`;
    const up = await invoke(replays, {
      method: 'POST',
      headers: { authorization: 'Bearer adm', 'x-forwarded-for': `198.51.100.${slug.length}` },
      body: { blob: makeGz(replay).toString('base64'), slug },
    });
    assert.equal(up.statusCode, 201, `${key} upload`);
    assert.equal(typeof up.json<{ meta: { mapName: unknown } }>().meta.mapName, 'string');

    const pageRes = await invoke(page, { method: 'GET', url: `/api/replay-page?id=${slug}` });
    assert.equal(pageRes.statusCode, 200, `${key} page`);
    const pngRes = await invoke(og, { method: 'GET', url: `/api/replay-og?id=${slug}` });
    assert.equal(pngRes.statusCode, 200, `${key} card`);
    assert.equal(pngRes.getHeader('content-type'), 'image/png');
    const svgRes = await invoke(og, { method: 'GET', url: `/api/replay-og?id=${slug}&format=svg` });
    assert.equal(svgRes.statusCode, 200, `${key} svg`);
  }

  // A stored record with a non-string mapName (written by an older build) still renders.
  const legacyStore = createMemoryStore();
  await legacyStore.putReplay(
    'legacy-1',
    { id: 'legacy-1', title: 'Old', mapId: 'x', mapName: 42, teams: [{}] } as unknown as ReplayMeta,
    'AA',
    60
  );
  const legacyPage = await invoke(createReplayPageHandler({ store: legacyStore }), {
    method: 'GET',
    url: '/api/replay-page?id=legacy-1',
  });
  assert.equal(legacyPage.statusCode, 200);

  // Store outage: a plain "unavailable" answer, never cached.
  const brokenStore = {
    ...createMemoryStore(),
    async getMeta() {
      throw new Error('upstream down');
    },
  };
  const outagePage = await invoke(createReplayPageHandler({ store: brokenStore }), {
    method: 'GET',
    url: '/api/replay-page?id=abc123',
  });
  assert.equal(outagePage.statusCode, 503);
  assert.match(outagePage.text, /Unavailable/);
  assert.equal(outagePage.getHeader('cache-control'), 'no-store');
  const outageCard = await invoke(createReplayOgHandler({ store: brokenStore }), {
    method: 'GET',
    url: '/api/replay-og?id=abc123',
  });
  assert.equal(outageCard.statusCode, 503);
  assert.equal(outageCard.getHeader('cache-control'), 'no-store');

  // Every non-200 answer from page and card is no-store.
  const errorCases: Array<[(req: any, res: any) => Promise<void>, string, number]> = [
    [page, '/api/replay-page?id=..', 404],
    [page, '/api/replay-page?id=missing-404', 404],
    [og, '/api/replay-og?id=..', 400],
    [og, '/api/replay-og?id=missing-404', 404],
  ];
  for (const [handler, url, status] of errorCases) {
    const res = await invoke(handler, { method: 'GET', url });
    assert.equal(res.statusCode, status, url);
    assert.equal(res.getHeader('cache-control'), 'no-store', url);
  }
});

test('Replay API: 503 when unconfigured, malformed JSON is 400, non-ASCII admin tokens are refused cleanly, and payload bounds', async () => {
  const savedEnv: Record<string, string | undefined> = {};
  for (const k of ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN', 'KV_REST_API_URL', 'KV_REST_API_TOKEN']) {
    savedEnv[k] = process.env[k];
    delete process.env[k];
  }
  try {
    const unconfigured = createReplaysHandler();
    const res503 = await invoke(unconfigured, {
      method: 'GET',
      url: '/api/replays?id=abc123&meta=1',
    });
    assert.equal(res503.statusCode, 503);
    assert.equal(res503.getHeader('cache-control'), 'no-store');
    const page503 = await invoke(createReplayPageHandler(), {
      method: 'GET',
      url: '/api/replay-page?id=abc123',
    });
    assert.equal(page503.statusCode, 503);
    assert.equal(page503.getHeader('cache-control'), 'no-store');
    const og503 = await invoke(createReplayOgHandler(), {
      method: 'GET',
      url: '/api/replay-og?id=abc123',
    });
    assert.equal(og503.statusCode, 503);
    assert.equal(og503.getHeader('cache-control'), 'no-store');
  } finally {
    for (const [k, v] of Object.entries(savedEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }

  const store = createMemoryStore();
  const replays = createReplaysHandler({ store, adminToken: 'admin-token', rateLimitMax: 1000 });

  const malformed = await invoke(replays, { method: 'POST', body: '{"blob": "abc' });
  assert.equal(malformed.statusCode, 400);
  assert.equal(malformed.json().code, 'INVALID_JSON');
  assert.equal(malformed.getHeader('cache-control'), 'no-store');

  // The platform parses JSON lazily: reading req.body throws on a malformed body.
  const lazyReq = Readable.from([]);
  Object.assign(lazyReq, {
    method: 'POST',
    url: '/api/replays',
    headers: { 'content-type': 'application/json' },
    socket: { remoteAddress: '203.0.113.10' },
  });
  Object.defineProperty(lazyReq, 'body', {
    get() {
      throw new SyntaxError('Unexpected end of JSON input');
    },
  });
  const lazyRes = makeMockApiRes();
  await replays(lazyReq as unknown as ReplaysRequest, lazyRes as unknown as ReplaysResponse);
  assert.equal(lazyRes.statusCode, 400, "a body that fails to parse is the client's error");
  assert.equal(lazyRes.json().code, 'INVALID_JSON');
  assert.equal(lazyRes.getHeader('cache-control'), 'no-store');

  // Same JavaScript string length as the real token, but multi-byte in UTF-8.
  const gz = makeGz(makeSampleReplayV2()).toString('base64');
  const nonAscii = 'ädmin-token';
  assert.equal(nonAscii.length, 'admin-token'.length);
  const badToken = await invoke(replays, {
    method: 'POST',
    headers: { 'x-replay-admin-token': nonAscii },
    body: { blob: gz, permanent: true },
  });
  assert.equal(badToken.statusCode, 403);
  const goodToken = await invoke(replays, {
    method: 'POST',
    headers: { 'x-replay-admin-token': 'admin-token' },
    body: { blob: gz, permanent: true },
  });
  assert.equal(goodToken.statusCode, 201);

  const post = (replay: unknown) =>
    invoke(replays, { method: 'POST', body: { blob: makeGz(replay).toString('base64') } });
  const oneTeam = makeSampleReplayV2();
  oneTeam.header.teams = oneTeam.header.teams.slice(0, 1);
  assert.equal((await post(oneTeam)).statusCode, 400);
  const makeTeams = (count: number) =>
    Array.from({ length: count }, (_, i) => ({
      id: i,
      name: `P${i}`,
      faction: 'ironbloom',
      allianceTeam: i + 1,
      colorIndex: i,
      isHuman: true,
    }));
  const sevenTeams = makeSampleReplayV2();
  sevenTeams.header.teams = makeTeams(7);
  assert.equal((await post(sevenTeams)).statusCode, 400);
  const sixTeams = makeSampleReplayV2();
  sixTeams.header.teams = makeTeams(6);
  assert.equal((await post(sixTeams)).statusCode, 201);
  const numericName = makeSampleReplayV2();
  (numericName.header.teams[0] as unknown as { name: unknown }).name = 12345;
  assert.equal((await post(numericName)).statusCode, 400);
  const objectFaction = makeSampleReplayV2();
  (objectFaction.header.teams[1] as unknown as { faction: unknown }).faction = { evil: true };
  assert.equal((await post(objectFaction)).statusCode, 400);
  const arrayTitle = makeSampleReplayV2();
  (arrayTitle.header as unknown as { title: unknown }).title = ['x'];
  assert.equal((await post(arrayTitle)).statusCode, 400);
  const numericSim = makeSampleReplayV2();
  (numericSim.header as unknown as { simVersion: unknown }).simVersion = 2;
  assert.equal((await post(numericSim)).statusCode, 400);
  const tooMany = makeSampleReplayV2({ commands: new Array(MAX_REPLAY_COMMANDS + 1).fill(0) });
  const tooManyRes = await post(tooMany);
  assert.equal(tooManyRes.statusCode, 413);
  assert.equal(tooManyRes.json().code, 'TOO_MANY_COMMANDS');
});

test('Replay upload rate limit keys IPv6 on the /64, prefers the platform address header, and metadata text drops control and bidi marks', async () => {
  assert.equal(rateLimitKeyForIp('2001:db8:abcd:12:1::5'), '2001:db8:abcd:12::/64');
  assert.equal(rateLimitKeyForIp('2001:0db8:abcd:0012:ffff:ffff:ffff:ffff'), '2001:db8:abcd:12::/64');
  assert.equal(rateLimitKeyForIp('[2001:db8::1]'), '2001:db8:0:0::/64');
  assert.equal(rateLimitKeyForIp('fe80::1%eth0'), 'fe80:0:0:0::/64');
  assert.equal(rateLimitKeyForIp('::ffff:203.0.113.7'), '203.0.113.7');
  assert.equal(rateLimitKeyForIp('203.0.113.7'), '203.0.113.7');

  const store = createMemoryStore();
  const replays = createReplaysHandler({ store, rateLimitMax: 2 });
  const gz = makeGz(makeSampleReplayV2()).toString('base64');
  const fromV6 = (addr: string, extra: Record<string, string> = {}) =>
    invoke(replays, {
      method: 'POST',
      headers: { 'x-real-ip': addr, ...extra },
      body: { blob: gz },
    });
  assert.equal((await fromV6('2001:db8:1:2::a')).statusCode, 201);
  assert.equal((await fromV6('2001:db8:1:2::b')).statusCode, 201);
  assert.equal((await fromV6('2001:db8:1:2:ffff::c')).statusCode, 429, 'Same /64 shares one budget');
  // A spoofed first x-forwarded-for hop does not escape the platform-reported address.
  const spoofed = await fromV6('2001:db8:1:2::d', {
    'x-forwarded-for': '198.51.100.200, 10.0.0.1',
  });
  assert.equal(spoofed.statusCode, 429);
  assert.equal((await fromV6('2001:db8:1:3::a')).statusCode, 201, 'Another /64 has its own budget');

  assert.equal(sanitizeMetaText('Alpha\u202Egnp.exe\u0007\u0000 Beta\u2066x\u2069', 40), 'Alphagnp.exe Betax');
  assert.equal(sanitizeMetaText('a\u200eb\u200fc\u0085d\u007f', 40), 'abcd');
  assert.equal(sanitizeMetaText('\u202e\u202e', 40, 'fallback'), 'fallback');
});

test('Replay API: store read failures answer 503, and the share card reads an empty winner list like the client', async () => {
  const down = createMemoryStore();
  for (const k of ['getMeta', 'getBlob', 'exists'] as const) {
    down[k] = async () => {
      throw new Error('ECONNRESET');
    };
  }
  const replays = createReplaysHandler({ store: down, rateLimitMax: 1000 });
  for (const url of ['/api/replays?id=abc123&meta=1', '/api/replays?id=abc123']) {
    const res = await invoke(replays, { method: 'GET', url });
    assert.equal(res.statusCode, 503, url);
    assert.equal(res.json().code, 'STORE_UNAVAILABLE', url);
    assert.equal(res.getHeader('cache-control'), 'no-store', url);
  }
  const upload = await invoke(replays, {
    method: 'POST',
    body: { blob: makeGz(makeSampleReplayV2()).toString('base64') },
  });
  assert.equal(upload.statusCode, 503, 'an id check that cannot reach the store is an outage');
  assert.equal(upload.json().code, 'STORE_UNAVAILABLE');

  // An empty or unknown-only winningTeams list falls back to the winning alliance, as the client does.
  const { validateAndNormalizeReplay } = await import('../src/game/replayManager.js');
  const { MAPGEN_VERSION } = await import('../src/game/mapGen.js');
  for (const winningTeams of [[], [9]]) {
    const raw = makeSampleReplayV2({
      mapgenVersion: MAPGEN_VERSION,
      summary: { winner: 2, winningTeams, durationSec: 120 },
    });
    raw.header.mapgenVersion = MAPGEN_VERSION;
    const meta = extractReplayMeta('abc123', validateReplayV2Payload(raw), 100, {
      createdAt: 0,
      ttlSec: null,
    });
    const client = must(validateAndNormalizeReplay(raw).summary);
    assert.deepEqual(client.winningTeams, [1]);
    assert.deepEqual(
      meta.teams.filter((t) => t.isWinner).map((t) => t.id),
      client.winningTeams,
      `card and client agree for winningTeams ${JSON.stringify(winningTeams)}`
    );
  }
});
