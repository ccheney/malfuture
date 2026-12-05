import { test } from 'vitest';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createMemoryStore, DEFAULT_REPLAY_TTL_SEC } from '../api/_replayStore.ts';
import { createReplaysHandler } from '../api/replays.ts';
import { createReplayPageHandler } from '../api/replay-page.ts';
import { createReplayOgHandler } from '../api/replay-og.ts';

function makeMockRes() {
  const headers = new Map();
  const chunks = [];
  return {
    statusCode: 200,
    setHeader(k, v) {
      headers.set(String(k).toLowerCase(), String(v));
    },
    getHeader(k) {
      return headers.get(String(k).toLowerCase());
    },
    end(chunk) {
      if (chunk !== undefined && chunk !== null) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), 'utf8'));
      }
    },
    get buffer() {
      return Buffer.concat(chunks);
    },
    get text() {
      return this.buffer.toString('utf8');
    },
    json() {
      return this.text ? JSON.parse(this.text) : null;
    },
  };
}

async function invoke(handler, { method = 'GET', url = '/api/replays', headers = {}, body, rawStream, query } = {}) {
  const req = rawStream !== undefined ? Readable.from([rawStream]) : Readable.from([]);
  req.method = method;
  req.url = url;
  req.headers = headers;
  req.socket = { remoteAddress: headers['x-forwarded-for'] || '203.0.113.10' };
  if (body !== undefined) req.body = body;
  if (query !== undefined) req.query = query;
  const res = makeMockRes();
  await handler(req, res);
  return res;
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
        { id: 0, name: 'Alpha<Tag>', faction: 'ironbloom', allianceTeam: 1, colorIndex: 0, isHuman: true },
        { id: 1, name: 'BetaCommander', faction: 'glassbone', allianceTeam: 2, colorIndex: 1, isHuman: true },
      ],
    },
    commands: [{ tick: 10, seq: 0, team: 0, cmd: 'placeBuilding', payload: { type: 'power', tx: 10, tz: 10 } }],
    summary: { winner: 0, durationSec: 120 },
    ...overrides,
  };
}

test('Replay API uploads binary & JSON v2 payloads, extracts metadata, serves immutable downloads & honors 90-day TTL', async () => {
  let nowMs = 1_700_000_000_000;
  const store = createMemoryStore(() => nowMs);
  const replays = createReplaysHandler({ store, now: () => nowMs, baseUrl: 'https://malfuture.com' });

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

  // 2. Binary gzipped upload
  const postBin = await invoke(replays, {
    method: 'POST',
    url: '/api/replays',
    headers: { 'content-type': 'application/gzip', 'x-replay-title': 'Binary Match' },
    rawStream: gz,
  });
  assert.equal(postBin.statusCode, 201);
  assert.equal(postBin.json().meta.title, 'Binary Match');

  // 3. GET raw binary with immutable cache-control
  const getBlob = await invoke(replays, { method: 'GET', url: `/api/replays?id=${created.id}` });
  assert.equal(getBlob.statusCode, 200);
  assert.equal(getBlob.getHeader('content-type'), 'application/gzip');
  assert.match(getBlob.getHeader('cache-control'), /immutable/);
  const decoded = JSON.parse(gunzipSync(getBlob.buffer).toString('utf8'));
  assert.equal(decoded.v, 2);

  // 4. GET metadata JSON
  const getMeta = await invoke(replays, { method: 'GET', url: `/api/replays?id=${created.id}&meta=1` });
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
  const stillThere = await invoke(replays, { method: 'GET', url: '/api/replays?id=worlds-final-1&meta=1' });
  assert.equal(stillThere.statusCode, 200);
});

test('Replay share landing (/r/:id) & OG card endpoint generate escaped OG/Twitter tags and valid 1200x630 PNG/SVG', async () => {
  const store = createMemoryStore();
  const replays = createReplaysHandler({ store, adminToken: 'adm' });
  const page = createReplayPageHandler({ store, baseUrl: 'https://malfuture.com' });
  const og = createReplayOgHandler({ store });

  const v2Gz = gzipSync(Buffer.from(JSON.stringify(makeSampleReplayV2()), 'utf8'));
  await invoke(replays, {
    method: 'POST',
    headers: { authorization: 'Bearer adm' },
    body: { blob: v2Gz.toString('base64'), slug: 'card-test-1' },
  });

  // Crawler gets static HTML with escaped OG & Twitter summary_large_image tags
  const botRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1',
    headers: { 'user-agent': 'Twitterbot/1.0' },
  });
  assert.equal(botRes.statusCode, 200);
  assert.match(botRes.text, /<meta name="twitter:card" content="summary_large_image">/);
  assert.match(botRes.text, /https:\/\/malfuture\.com\/api\/replay-og\?id=card-test-1/);
  assert.doesNotMatch(botRes.text, /<script>window\.location\.replace/, 'Crawlers must not get JS redirect');
  assert.doesNotMatch(botRes.text, /<Tag>/, 'Callsigns must be HTML-escaped');

  // Interactive browser gets redirect to /?replay=<id>
  const browserRes = await invoke(page, {
    method: 'GET',
    url: '/api/replay-page?id=card-test-1',
    headers: { 'user-agent': 'Mozilla/5.0 Chrome/131.0' },
  });
  assert.equal(browserRes.statusCode, 200);
  assert.match(browserRes.text, /\?replay=card-test-1/);

  // 404 HTML for unknown ID
  const missingRes = await invoke(page, { method: 'GET', url: '/api/replay-page?id=nonexistent-99' });
  assert.equal(missingRes.statusCode, 404);

  // OG raster PNG endpoint returns valid 1200x630 PNG
  const pngRes = await invoke(og, { method: 'GET', url: '/api/replay-og?id=card-test-1' });
  assert.equal(pngRes.statusCode, 200);
  assert.equal(pngRes.getHeader('content-type'), 'image/png');
  const png = pngRes.buffer;
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  assert.equal(png.subarray(12, 16).toString('ascii'), 'IHDR');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);

  // Optional SVG preview
  const svgRes = await invoke(og, { method: 'GET', url: '/api/replay-og?id=card-test-1&format=svg' });
  assert.equal(svgRes.statusCode, 200);
  assert.match(svgRes.getHeader('content-type'), /image\/svg\+xml/);
  assert.match(svgRes.text, /WATCH IN OBSERVER MODE/);

  // Missing OG returns 404
  const ogMissing = await invoke(og, { method: 'GET', url: '/api/replay-og?id=missing-1' });
  assert.equal(ogMissing.statusCode, 404);
});
