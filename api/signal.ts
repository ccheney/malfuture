/**
 * First-Party Locked-Down WebRTC Signaling API for MALFUTURE (`api/signal.ts`).
 *
 * Replaces third-party public WebTorrent trackers with a deterministic, Host-Star
 * signaling mailbox backed by Upstash Redis on Vercel.
 *
 * Lockdowns ("no funny business"):
 *  1. Strict Origin & Fetch Metadata enforcement (`https://malfuture.com` only in prod,
 *     `Sec-Fetch-Site: same-origin`, custom `X-Malfuture-Signal: 1` header, zero wildcard CORS).
 *  2. Strictly MALFUTURE room codes (`MALF-XXXX`) and peer IDs (`-MF0100-...`).
 *  3. Host-must-exist & 32-hex `hostSecret` timing-safe auth (guests cannot create rooms
 *     or hijack an active host; max 6 pending offers per room).
 *  4. DataChannel-only SDP inspection (<= 12 KB, requires `m=application`, rejects `m=audio`/`m=video`).
 *  5. Per-IP sliding-window rate limits + short TTLs (rooms 5m, offers/answers 60s). A poll with the right
 *     `hostSecret` is not counted: it costs the store one read, as much as counting it would.
 */

import crypto from 'node:crypto';
import { signalAuthAction } from '../src/net/pqcShared.js';
import { PqcError, validateDsaPublicKey, verifyHostPqcAuth } from './_pqc.js';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createUpstashClient, handleOptionsPreflight, readStreamBuffer, resolveUpstashEnv } from './_http.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = new RegExp(`^MALF-[${ROOM_ALPHABET}]{4}$`);
const PEER_ID_RE = /^-MF0100-[A-Za-z0-9]{12}$/;
const HOST_SECRET_RE = /^[0-9a-f]{32}$/;
const OFFER_ID_RE = /^[A-Za-z0-9:_-]{4,40}$/;

export const SIGNAL_ROOM_TTL_SEC = 300; // 5 minutes without host heartbeat
/** A poll writes the room again only when the last write is this old, so a silent host is gone after 4 to 5 minutes. */
export const SIGNAL_ROOM_REFRESH_SEC = 60;
export const SIGNAL_OFFER_TTL_SEC = 60;
export const SIGNAL_ANSWER_TTL_SEC = 60;
export const SIGNAL_MAX_BODY_BYTES = 20_480;
export const SIGNAL_MAX_SDP_BYTES = 12_288;
export const SIGNAL_MAX_PEERS = 6;
export const SIGNAL_RATE_LIMIT_MAX = 1200; // requests / 60s per IP (comfortably handles host + 6 local/NAT players)
export const SIGNAL_HOST_RATE_LIMIT_MAX = 30; // new rooms / 60s per IP
export const SIGNAL_RATE_WINDOW_SEC = 60;
/** How long a server instance refuses an address over the limit without asking the store again. */
const RATE_REFUSAL_MS = 5000;
/**
 * When the host of a lobby with a free seat asks again. The guest asks every 150 ms (before: 750 ms, with a
 * host that asked every second), so a join takes no longer on average.
 */
export const SIGNAL_LOBBY_POLL_MS = 1300;
/** Right after an offer: friends often arrive together. */
export const SIGNAL_LOBBY_BUSY_POLL_MS = 1000;
/** The host's page has been hidden for a while and nobody came. */
export const SIGNAL_LOBBY_HIDDEN_POLL_MS = 3000;
export const SIGNAL_LOBBY_HIDDEN_AFTER_SEC = 300;
/** Shorter than the client's own request timeout, so a hung store call still gets an answer. */
export const SIGNAL_STORE_TIMEOUT_MS = 3000;

const ALLOWED_PROD_ORIGINS = new Set(['https://malfuture.com']);
const LOCALHOST_ORIGIN_RE = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/i;
const VERCEL_PREVIEW_ORIGIN_RE = /^https:\/\/malfuture-[a-z0-9-]+-chris-cheneys-projects\.vercel\.app$/i;

export interface SignalRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export type SignalResponse = ServerResponse;

export interface SignalRoomRecord {
  hostPqcPublicKey?: string;
  roomCode: string;
  hostPeerId: string;
  hostSecret: string;
  maxPeers: number;
  createdAt: number;
  updatedAt: number;
}

export interface SignalOfferRecord {
  peerId: string;
  offerId: string;
  sdp: string;
  createdAt: number;
}

export interface SignalAnswerRecord {
  hostPeerId: string;
  offerId: string;
  sdp: string;
  createdAt: number;
}

/** Names one delivered offer. A newer offer from the same peer has another offerId. */
export type SignalOfferRef = Pick<SignalOfferRecord, 'peerId' | 'offerId'>;

export interface SignalStore {
  /** Signature freshness and nonce expiry must use one clock across server instances. */
  authTimeMs: () => Promise<number>;
  consumeNonce: (key: string, ttl: number) => Promise<boolean>;
  getRoom: (roomCode: string) => Promise<SignalRoomRecord | null>;
  putRoom: (room: SignalRoomRecord, ttlSec: number) => Promise<void>;
  deleteRoom: (roomCode: string) => Promise<void>;
  putOffer: (roomCode: string, offer: SignalOfferRecord, maxOffers: number, ttlSec: number) => Promise<'ok' | 'full'>;
  /** The room with its waiting offers. Reading deletes nothing: an offer stays until the host names it. */
  readRoom: (roomCode: string) => Promise<{ room: SignalRoomRecord; offers: SignalOfferRecord[] } | null>;
  dropOffers: (roomCode: string, offers: SignalOfferRef[]) => Promise<void>;
  putAnswer: (roomCode: string, toPeerId: string, answer: SignalAnswerRecord, ttlSec: number) => Promise<void>;
  /** The answer stays until its TTL, so the guest can ask again if the reply is lost. */
  getAnswer: (roomCode: string, peerId: string, offerId: string) => Promise<SignalAnswerRecord | null>;
  checkRateLimit: (key: string, max: number, windowSec: number) => Promise<boolean>;
}

export interface SignalHandlerOptions {
  store?: SignalStore | null;
  now?: () => number;
  allowedOrigins?: ReadonlySet<string>;
  allowLocalhost?: boolean;
  allowVercelPreviews?: boolean;
  requireHeader?: boolean;
}

export type SignalHandler = ((req: SignalRequest, res: SignalResponse) => Promise<void>) & {
  createSignalHandler?: typeof createSignalHandler;
  createMemorySignalStore?: typeof createMemorySignalStore;
  createUpstashSignalStore?: typeof createUpstashSignalStore;
};

interface HttpError extends Error {
  statusCode?: number;
}

function sendJson(res: SignalResponse, statusCode: number, payload: Record<string, unknown>): void {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.end(body);
}

function sendUpdateRequired(res: SignalResponse): void {
  sendJson(res, 426, { ok: false, error: 'Reload to update the game', code: 'UPDATE_REQUIRED' });
}

function secretsEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function clampMaxPeers(raw: unknown): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return SIGNAL_MAX_PEERS;
  return Math.max(1, Math.min(SIGNAL_MAX_PEERS, n));
}

function getHeader(req: IncomingMessage, name: string): string {
  const val = req.headers?.[name.toLowerCase()];
  if (Array.isArray(val)) return String(val[0] || '').trim();
  return typeof val === 'string' ? val.trim() : '';
}

function hashClientIp(req: IncomingMessage): string {
  const fwd = getHeader(req, 'x-forwarded-for');
  const rawIp =
    (fwd ? fwd.split(',')[0].trim() : '') || getHeader(req, 'x-real-ip') || req.socket?.remoteAddress || 'unknown';
  return crypto.createHash('sha256').update(`malf-sig:${rawIp}`).digest('hex').slice(0, 20);
}

/**
 * Strict DataChannel-only WebRTC SDP validator.
 * Rejects oversized SDPs, non-SDP junk, and any `m=audio` / `m=video` media lines.
 */
export function validateDataChannelSdp(raw: unknown): { ok: true; sdp: string } | { ok: false; error: string } {
  if (typeof raw !== 'string') return { ok: false, error: 'Missing SDP string' };
  const trimmed = raw.trim();
  if (trimmed.length < 40) return { ok: false, error: 'SDP too short' };
  if (Buffer.byteLength(trimmed, 'utf8') > SIGNAL_MAX_SDP_BYTES) {
    return { ok: false, error: `SDP exceeds ${SIGNAL_MAX_SDP_BYTES} byte limit` };
  }
  if (!trimmed.startsWith('v=0')) return { ok: false, error: 'Invalid SDP header' };
  if (/(^|\r?\n)m=(audio|video)\b/i.test(trimmed)) {
    return { ok: false, error: 'Audio/video media SDPs are prohibited; DataChannel only' };
  }
  if (!/(^|\r?\n)m=application\b/i.test(trimmed)) {
    return { ok: false, error: 'SDP must declare a WebRTC DataChannel (m=application)' };
  }
  if (!/(^|\r?\n)a=ice-ufrag:/i.test(trimmed) || !/(^|\r?\n)a=fingerprint:/i.test(trimmed)) {
    return { ok: false, error: 'SDP missing ICE/DTLS attributes' };
  }
  // Chrome WebRTC (RFC 4566) strictly requires CRLF line endings including a trailing \r\n.
  const sdp = `${trimmed.replace(/\r?\n/g, '\r\n')}\r\n`;
  return { ok: true, sdp };
}

/**
 * Enforces strict same-origin browser policy locked to MALFUTURE.
 */
export function verifySignalOrigin(
  req: IncomingMessage,
  opts: {
    allowedOrigins: ReadonlySet<string>;
    allowLocalhost: boolean;
    allowVercelPreviews: boolean;
    requireHeader: boolean;
  }
): { ok: true } | { ok: false; error: string } {
  if (opts.requireHeader && getHeader(req, 'x-malfuture-signal') !== '1') {
    return { ok: false, error: 'Missing required MALFUTURE signal header' };
  }
  const fetchSite = getHeader(req, 'sec-fetch-site').toLowerCase();
  if (fetchSite && fetchSite !== 'same-origin' && fetchSite !== 'none') {
    return { ok: false, error: `Cross-site request blocked (${fetchSite})` };
  }
  const origin = getHeader(req, 'origin');
  if (!origin) {
    return { ok: false, error: 'Missing Origin header' };
  }
  if (opts.allowedOrigins.has(origin)) return { ok: true };
  if (opts.allowLocalhost && LOCALHOST_ORIGIN_RE.test(origin)) return { ok: true };
  if (opts.allowVercelPreviews && VERCEL_PREVIEW_ORIGIN_RE.test(origin)) return { ok: true };
  return { ok: false, error: `Origin "${origin}" is not authorized` };
}

export function createMemorySignalStore(nowFn: () => number = Date.now): SignalStore {
  const rooms = new Map<string, { data: SignalRoomRecord; exp: number }>();
  const offers = new Map<string, { map: Map<string, SignalOfferRecord>; exp: number }>();
  const answers = new Map<string, { data: SignalAnswerRecord; exp: number }>();
  const rateLimits = new Map<string, { count: number; exp: number }>();
  const nonces = new Map<string, number>();

  return {
    async authTimeMs() {
      return nowFn();
    },
    async consumeNonce(key, ttl) {
      const now = nowFn();
      for (const [nonce, expiry] of nonces) if (expiry <= now) nonces.delete(nonce);
      if (nonces.has(key)) return false;
      nonces.set(key, now + ttl * 1000);
      return true;
    },
    async getRoom(roomCode) {
      const e = rooms.get(roomCode);
      if (!e || nowFn() >= e.exp) {
        rooms.delete(roomCode);
        return null;
      }
      return { ...e.data };
    },
    async putRoom(room, ttlSec) {
      rooms.set(room.roomCode, { data: { ...room }, exp: nowFn() + Math.max(1, ttlSec) * 1000 });
    },
    async deleteRoom(roomCode) {
      rooms.delete(roomCode);
      offers.delete(roomCode);
    },
    async putOffer(roomCode, offer, maxOffers, ttlSec) {
      const now = nowFn();
      let bucket = offers.get(roomCode);
      if (!bucket || now >= bucket.exp) {
        bucket = { map: new Map(), exp: now + ttlSec * 1000 };
        offers.set(roomCode, bucket);
      }
      if (!bucket.map.has(offer.peerId) && bucket.map.size >= maxOffers) {
        return 'full';
      }
      bucket.map.set(offer.peerId, { ...offer });
      bucket.exp = now + Math.max(1, ttlSec) * 1000;
      return 'ok';
    },
    async readRoom(roomCode) {
      const room = await this.getRoom(roomCode);
      const bucket = offers.get(roomCode);
      return room && { room, offers: bucket && nowFn() < bucket.exp ? [...bucket.map.values()] : [] };
    },
    async dropOffers(roomCode, refs) {
      const waiting = offers.get(roomCode)?.map;
      for (const { peerId, offerId } of refs) {
        if (waiting?.get(peerId)?.offerId === offerId) waiting.delete(peerId);
      }
    },
    async putAnswer(roomCode, toPeerId, answer, ttlSec) {
      const key = `${roomCode}:${toPeerId}:${answer.offerId}`;
      answers.set(key, { data: { ...answer }, exp: nowFn() + Math.max(1, ttlSec) * 1000 });
    },
    async getAnswer(roomCode, peerId, offerId) {
      const key = `${roomCode}:${peerId}:${offerId}`;
      const e = answers.get(key);
      if (!e || nowFn() >= e.exp) {
        answers.delete(key);
        return null;
      }
      return { ...e.data };
    },
    async checkRateLimit(key, max, windowSec) {
      const now = nowFn();
      const e = rateLimits.get(key);
      if (!e || now >= e.exp) {
        rateLimits.set(key, { count: 1, exp: now + Math.max(1, windowSec) * 1000 });
        return true;
      }
      e.count += 1;
      return e.count <= max;
    },
  };
}

/** Upstash returns HGETALL as `[field, value, ...]`; an object is accepted too. */
function parseHash(raw: unknown): Map<string, unknown> {
  const hash = new Map<string, unknown>();
  const pairs = Array.isArray(raw)
    ? raw.flatMap((field, i) => (i % 2 === 0 ? [[field, raw[i + 1]]] : []))
    : Object.entries(raw && typeof raw === 'object' ? raw : {});
  for (const [field, value] of pairs) {
    try {
      hash.set(String(field), JSON.parse(String(value)));
    } catch {}
  }
  return hash;
}

export function createUpstashSignalStore(url: string, token: string): SignalStore {
  const { redisCmd, redisPipeline, redisTogether } = createUpstashClient(url, token, {
    pipelineErrorPrefix: 'Upstash signal pipeline error',
    timeoutMs: SIGNAL_STORE_TIMEOUT_MS,
  });
  // One hash holds the room and its offers, so a host poll is a single command.
  const lobbyKey = (code: string) => `sig:lobby:${code}`;
  const ROOM_FIELD = 'room';
  // One hash field per offer, so an acknowledgement can never delete a newer offer from the same peer.
  const offerField = (ref: SignalOfferRef) => `${ref.peerId}:${ref.offerId}`;
  // One key per offer, so a late answer to an old offer cannot hide the answer to the new one.
  const ansKey = (code: string, peerId: string, offerId: string) => `sig:ans:${code}:${peerId}:${offerId}`;
  const rlKey = (k: string) => `sig:rl:${k}`;

  /** Offers past their time are left out and deleted, because the hash lives as long as the room. */
  async function readLobby(roomCode: string) {
    const key = lobbyKey(roomCode);
    const hash = parseHash(await redisCmd(['HGETALL', key]));
    const room = (hash.get(ROOM_FIELD) as SignalRoomRecord | undefined) ?? null;
    hash.delete(ROOM_FIELD);
    const offers = [...hash.values()] as SignalOfferRecord[];
    const oldest = Date.now() - SIGNAL_OFFER_TTL_SEC * 1000;
    const expired = offers.filter((o) => o.createdAt <= oldest);
    if (expired.length > 0) await redisCmd(['HDEL', key, ...expired.map(offerField)]);
    return { room, offers: offers.filter((o) => o.createdAt > oldest) };
  }

  return {
    async authTimeMs() {
      const result = await redisCmd(['TIME']);
      if (!Array.isArray(result) || result.length !== 2) throw new Error('Missing signal store time');
      const seconds = Number(result[0]);
      const micros = Number(result[1]);
      if (
        !Number.isSafeInteger(seconds) ||
        seconds <= 0 ||
        !Number.isInteger(micros) ||
        micros < 0 ||
        micros >= 1_000_000
      )
        throw new Error('Invalid signal store time');
      return seconds * 1000 + Math.floor(micros / 1000);
    },
    async consumeNonce(key, ttl) {
      return (await redisCmd(['SET', 'sig:nonce:' + key, '1', 'EX', String(ttl), 'NX'])) === 'OK';
    },
    async getRoom(roomCode) {
      const raw = await redisTogether(['HGET', lobbyKey(roomCode), ROOM_FIELD]);
      if (typeof raw !== 'string' || !raw) return null;
      try {
        return JSON.parse(raw) as SignalRoomRecord;
      } catch {
        return null;
      }
    },
    async putRoom(room, ttlSec) {
      const key = lobbyKey(room.roomCode);
      await redisPipeline([
        ['HSET', key, ROOM_FIELD, JSON.stringify(room)],
        ['EXPIRE', key, String(Math.max(1, Math.round(ttlSec)))],
      ]);
    },
    async deleteRoom(roomCode) {
      await redisCmd(['DEL', lobbyKey(roomCode)]);
    },
    async putOffer(roomCode, offer, maxOffers, ttlSec) {
      const key = lobbyKey(roomCode);
      const { offers } = await readLobby(roomCode);
      const peers = new Set(offers.map((o) => o.peerId));
      if (!peers.has(offer.peerId) && peers.size >= maxOffers) {
        return 'full';
      }
      const replaced = offers.filter((o) => o.peerId === offer.peerId && o.offerId !== offer.offerId);
      await redisPipeline([
        ...(replaced.length > 0 ? [['HDEL', key, ...replaced.map(offerField)]] : []),
        // Stamped with the clock that readLobby compares it to.
        ['HSET', key, offerField(offer), JSON.stringify({ ...offer, createdAt: Date.now() })],
        // Only the host keeps the room alive. This counts when the room went away in the meantime.
        ['EXPIRE', key, String(Math.max(1, Math.round(ttlSec))), 'NX'],
      ]);
      return 'ok';
    },
    async readRoom(roomCode) {
      const { room, offers } = await readLobby(roomCode);
      return room && { room, offers };
    },
    async dropOffers(roomCode, refs) {
      await redisCmd(['HDEL', lobbyKey(roomCode), ...refs.map(offerField)]);
    },
    async putAnswer(roomCode, toPeerId, answer, ttlSec) {
      await redisCmd([
        'SET',
        ansKey(roomCode, toPeerId, answer.offerId),
        JSON.stringify(answer),
        'EX',
        String(Math.max(1, Math.round(ttlSec))),
      ]);
    },
    async getAnswer(roomCode, peerId, offerId) {
      const raw = await redisTogether(['GET', ansKey(roomCode, peerId, offerId)]);
      if (typeof raw !== 'string' || !raw) return null;
      try {
        return JSON.parse(raw) as SignalAnswerRecord;
      } catch {
        return null;
      }
    },
    async checkRateLimit(key, max, windowSec) {
      // A new key for every window: a lost EXPIRE then leaves a small key behind, but never a lasting ban.
      const rKey = rlKey(`${key}:${Math.floor(Date.now() / (Math.max(1, windowSec) * 1000))}`);
      const count = Number((await redisTogether(['INCR', rKey])) || 0);
      if (count <= 2) {
        await redisCmd(['EXPIRE', rKey, String(Math.max(1, Math.round(windowSec)))]);
      }
      return count <= max;
    },
  };
}

function parseOfferAcks(raw: unknown[]): SignalOfferRef[] {
  const acks: SignalOfferRef[] = [];
  for (const item of raw.slice(0, SIGNAL_MAX_PEERS * 2)) {
    const { peerId, offerId } = (item || {}) as { peerId?: unknown; offerId?: unknown };
    if (typeof peerId !== 'string' || typeof offerId !== 'string') continue;
    if (PEER_ID_RE.test(peerId) && OFFER_ID_RE.test(offerId)) acks.push({ peerId, offerId });
  }
  return acks;
}

async function readJsonBody(req: SignalRequest): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object' && !Array.isArray(req.body)) {
    return req.body as Record<string, unknown>;
  }
  const buf = await readStreamBuffer(req, SIGNAL_MAX_BODY_BYTES, () => {
    const err = new Error(`Request body exceeds ${SIGNAL_MAX_BODY_BYTES} bytes`) as HttpError;
    err.statusCode = 413;
    return err;
  });
  if (buf.length === 0) return {};
  const parsed = JSON.parse(buf.toString('utf8'));
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Expected JSON object');
  }
  return parsed as Record<string, unknown>;
}

export function createSignalHandler(opts: SignalHandlerOptions = {}): SignalHandler {
  const now = typeof opts.now === 'function' ? opts.now : Date.now;
  const isProd = process.env.VERCEL_ENV === 'production';
  const originPolicy = {
    allowedOrigins: opts.allowedOrigins ?? ALLOWED_PROD_ORIGINS,
    allowLocalhost: opts.allowLocalhost ?? !isProd,
    allowVercelPreviews: opts.allowVercelPreviews ?? process.env.VERCEL_ENV === 'preview',
    requireHeader: opts.requireHeader !== false,
  };

  /** Addresses the store has just found over the limit. */
  const refusedUntil = new Map<string, number>();
  async function isAllowed(store: SignalStore, ipHash: string): Promise<boolean> {
    if (await store.checkRateLimit(`ip:${ipHash}`, SIGNAL_RATE_LIMIT_MAX, SIGNAL_RATE_WINDOW_SEC)) return true;
    if (refusedUntil.size >= 1000) refusedUntil.clear();
    refusedUntil.set(ipHash, now() + RATE_REFUSAL_MS);
    return false;
  }

  let defaultStore: SignalStore | null = opts.store ?? null;
  function resolveStore(): SignalStore | null {
    if (defaultStore) return defaultStore;
    const env = resolveUpstashEnv();
    if (!env) return null;
    defaultStore = createUpstashSignalStore(env.url, env.token);
    return defaultStore;
  }

  function requireAuthorizedHostRoom(
    room: SignalRoomRecord | null | undefined,
    hostSecret: string,
    res: SignalResponse
  ): SignalRoomRecord | null {
    if (!HOST_SECRET_RE.test(hostSecret)) {
      sendJson(res, 403, { ok: false, error: 'Invalid hostSecret', code: 'INVALID_HOST_SECRET' });
      return null;
    }
    if (!room || !secretsEqual(hostSecret, room.hostSecret)) {
      sendJson(res, 403, { ok: false, error: 'Unauthorized or expired room', code: 'UNAUTHORIZED_ROOM' });
      return null;
    }
    return room;
  }

  const handler: SignalHandler = async function signalHandler(req, res): Promise<void> {
    if (handleOptionsPreflight(req, res)) return;
    if (String(req.method || 'GET').toUpperCase() !== 'POST') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed; use POST', code: 'METHOD_NOT_ALLOWED' });
      return;
    }

    const originCheck = verifySignalOrigin(req, originPolicy);
    if (!originCheck.ok) {
      sendJson(res, 403, { ok: false, error: originCheck.error, code: 'FORBIDDEN_ORIGIN' });
      return;
    }

    const store = resolveStore();
    if (!store) {
      sendJson(res, 503, { ok: false, error: 'Signaling store not configured', code: 'SIGNAL_NOT_CONFIGURED' });
      return;
    }

    try {
      const ipHash = hashClientIp(req);
      const refuse = () => sendJson(res, 429, { ok: false, error: 'Rate limit exceeded', code: 'RATE_LIMITED' });
      if ((refusedUntil.get(ipHash) ?? 0) > now()) return refuse();

      let body: Record<string, unknown>;
      try {
        body = await readJsonBody(req);
      } catch (err) {
        const httpErr = err as HttpError | null;
        sendJson(res, httpErr?.statusCode || 400, { ok: false, error: httpErr?.message || 'Invalid JSON body' });
        return;
      }

      const action = typeof body.action === 'string' ? body.action.trim().toLowerCase() : '';
      const roomCode = typeof body.roomCode === 'string' ? body.roomCode.trim().toUpperCase() : '';
      if (!ROOM_CODE_RE.test(roomCode)) {
        sendJson(res, 400, {
          ok: false,
          error: 'Invalid MALFUTURE roomCode (expected MALF-XXXX)',
          code: 'INVALID_ROOM_CODE',
        });
        return;
      }

      let knownRoom: SignalRoomRecord | null = null;
      let knownAnswer: SignalAnswerRecord | null = null;
      if (action !== 'poll') {
        const [peerId, offerId] = [body.peerId, body.offerId].map((id) => (typeof id === 'string' ? id.trim() : ''));
        const wantsAnswer = action === 'poll_answer' && PEER_ID_RE.test(peerId) && OFFER_ID_RE.test(offerId);
        // Asked together, so the reads travel with the rate limit check.
        const [allowed, room, answer] = await Promise.all([
          isAllowed(store, ipHash),
          store.getRoom(roomCode),
          wantsAnswer ? store.getAnswer(roomCode, peerId, offerId) : null,
        ]);
        if (!allowed) return refuse();
        knownRoom = room;
        knownAnswer = answer;
      }

      const verifyHost = async (key?: string) => {
        if (!key) return; // Legacy WebCrypto hosts use the existing random secret over HTTPS.
        await verifyHostPqcAuth({
          auth: body.pqcAuth,
          action: signalAuthAction(body),
          roomCode,
          expectedPublicKey: key,
          expectedAlg: 'ML-DSA-65',
          consumeNonce: (nonce, ttl) => store.consumeNonce(nonce, ttl),
          nowMs: await store.authTimeMs(),
        });
      };

      if (action === 'host') {
        const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
        if (!PEER_ID_RE.test(peerId)) {
          sendJson(res, 400, { ok: false, error: 'Invalid MALFUTURE peerId' });
          return;
        }
        // The host picks its secret, so it can register again when a reply is lost.
        const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
        if (!HOST_SECRET_RE.test(hostSecret)) {
          sendUpdateRequired(res);
          return;
        }
        const maxPeers = clampMaxPeers(body.maxPeers);
        const existing = knownRoom;
        if (existing) {
          if (!secretsEqual(hostSecret, existing.hostSecret)) {
            sendJson(res, 409, { ok: false, error: 'Room code already hosted by another peer', code: 'ROOM_TAKEN' });
            return;
          }
          if (existing.hostPqcPublicKey !== body.hostPqcPublicKey) {
            throw new PqcError('Room signing identity changed', 403, 'PQC_KEY_MISMATCH');
          }
          await verifyHost(existing.hostPqcPublicKey);
          const updated: SignalRoomRecord = {
            ...existing,
            hostPeerId: peerId,
            maxPeers,
            updatedAt: now(),
          };
          await store.putRoom(updated, SIGNAL_ROOM_TTL_SEC);
          sendJson(res, 200, { ok: true, roomCode, maxPeers, ttlSec: SIGNAL_ROOM_TTL_SEC });
          return;
        }
        const hostAllowed = await store.checkRateLimit(
          `host:${ipHash}`,
          SIGNAL_HOST_RATE_LIMIT_MAX,
          SIGNAL_RATE_WINDOW_SEC
        );
        if (!hostAllowed) {
          sendJson(res, 429, { ok: false, error: 'Too many rooms created from this IP', code: 'RATE_LIMITED' });
          return;
        }
        const hostPqcPublicKey =
          body.hostPqcPublicKey !== undefined || body.pqcAuth !== undefined
            ? validateDsaPublicKey(body.hostPqcPublicKey, 'ML-DSA-65').publicKey
            : undefined;
        await verifyHost(hostPqcPublicKey);
        const ts = now();
        await store.putRoom(
          { roomCode, hostPeerId: peerId, hostSecret, hostPqcPublicKey, maxPeers, createdAt: ts, updatedAt: ts },
          SIGNAL_ROOM_TTL_SEC
        );
        sendJson(res, 200, { ok: true, roomCode, maxPeers, ttlSec: SIGNAL_ROOM_TTL_SEC });
        return;
      }

      if (action === 'poll') {
        // An older host names no offers, so it would get the same ones on every poll.
        if (!Array.isArray(body.ackOffers)) {
          sendUpdateRequired(res);
          return;
        }
        const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
        const lobby = await store.readRoom(roomCode);
        const authorized = secretsEqual(hostSecret, lobby?.room.hostSecret);
        if (!authorized && !(await isAllowed(store, ipHash))) return refuse();
        const room = requireAuthorizedHostRoom(lobby?.room, hostSecret, res);
        if (!room || !lobby) return;
        await verifyHost(room.hostPqcPublicKey);
        const nextMax = body.maxPeers !== undefined ? clampMaxPeers(body.maxPeers) : room.maxPeers;
        if (nextMax !== room.maxPeers || Math.abs(now() - room.updatedAt) >= SIGNAL_ROOM_REFRESH_SEC * 1000) {
          await store.putRoom({ ...room, maxPeers: nextMax, updatedAt: now() }, SIGNAL_ROOM_TTL_SEC);
        }
        const acks = parseOfferAcks(body.ackOffers);
        const isAcked = (o: SignalOfferRef) => acks.some((a) => a.peerId === o.peerId && a.offerId === o.offerId);
        const acked = lobby.offers.filter(isAcked);
        if (acked.length > 0) await store.dropOffers(roomCode, acked);
        const offers = lobby.offers.filter((o) => !isAcked(o));
        const hidden = Number(body.hiddenSec) >= SIGNAL_LOBBY_HIDDEN_AFTER_SEC;
        const quietPollMs = hidden ? SIGNAL_LOBBY_HIDDEN_POLL_MS : SIGNAL_LOBBY_POLL_MS;
        const lobbyPollMs = offers.length > 0 ? SIGNAL_LOBBY_BUSY_POLL_MS : quietPollMs;
        sendJson(res, 200, { ok: true, roomCode, offers, lobbyPollMs });
        return;
      }

      if (action === 'answer') {
        const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
        const toPeerId = typeof body.toPeerId === 'string' ? body.toPeerId.trim() : '';
        const offerId = typeof body.offerId === 'string' ? body.offerId.trim() : '';
        if (!PEER_ID_RE.test(toPeerId) || !OFFER_ID_RE.test(offerId)) {
          sendJson(res, 400, { ok: false, error: 'Invalid answer parameters' });
          return;
        }
        const room = requireAuthorizedHostRoom(knownRoom, hostSecret, res);
        if (!room) return;
        await verifyHost(room.hostPqcPublicKey);
        const ansObj = body.answer as { type?: unknown; sdp?: unknown } | null;
        if (!ansObj || ansObj.type !== 'answer') {
          sendJson(res, 400, { ok: false, error: 'Expected WebRTC answer object' });
          return;
        }
        const sdpCheck = validateDataChannelSdp(ansObj.sdp);
        if (!sdpCheck.ok) {
          sendJson(res, 400, { ok: false, error: sdpCheck.error });
          return;
        }
        await store.putAnswer(
          roomCode,
          toPeerId,
          { hostPeerId: room.hostPeerId, offerId, sdp: sdpCheck.sdp, createdAt: now() },
          SIGNAL_ANSWER_TTL_SEC
        );
        sendJson(res, 200, { ok: true });
        return;
      }

      if (action === 'offer') {
        const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
        const offerId = typeof body.offerId === 'string' ? body.offerId.trim() : '';
        if (!PEER_ID_RE.test(peerId) || !OFFER_ID_RE.test(offerId)) {
          sendJson(res, 400, { ok: false, error: 'Invalid guest offer parameters' });
          return;
        }
        const room = knownRoom;
        if (!room) {
          sendJson(res, 404, { ok: false, error: 'Room not found or expired', code: 'ROOM_NOT_FOUND' });
          return;
        }
        if (peerId === room.hostPeerId) {
          sendJson(res, 400, { ok: false, error: 'Host cannot submit guest offer' });
          return;
        }
        const offerObj = body.offer as { type?: unknown; sdp?: unknown } | null;
        if (!offerObj || offerObj.type !== 'offer') {
          sendJson(res, 400, { ok: false, error: 'Expected WebRTC offer object' });
          return;
        }
        const sdpCheck = validateDataChannelSdp(offerObj.sdp);
        if (!sdpCheck.ok) {
          sendJson(res, 400, { ok: false, error: sdpCheck.error });
          return;
        }
        const putRes = await store.putOffer(
          roomCode,
          { peerId, offerId, sdp: sdpCheck.sdp, createdAt: now() },
          Math.max(SIGNAL_MAX_PEERS, room.maxPeers),
          SIGNAL_OFFER_TTL_SEC
        );
        if (putRes === 'full') {
          sendJson(res, 429, { ok: false, error: 'Room signaling queue is full', code: 'ROOM_BUSY' });
          return;
        }
        sendJson(res, 200, { ok: true, hostPeerId: room.hostPeerId });
        return;
      }

      if (action === 'poll_answer') {
        const peerId = typeof body.peerId === 'string' ? body.peerId.trim() : '';
        const offerId = typeof body.offerId === 'string' ? body.offerId.trim() : '';
        if (!PEER_ID_RE.test(peerId) || !OFFER_ID_RE.test(offerId)) {
          sendJson(res, 400, { ok: false, error: 'Invalid poll_answer parameters' });
          return;
        }
        const ans = knownAnswer;
        if (ans) {
          sendJson(res, 200, {
            ok: true,
            hostPeerId: ans.hostPeerId,
            offerId: ans.offerId,
            answer: { type: 'answer', sdp: ans.sdp },
          });
          return;
        }
        sendJson(res, 200, { ok: true, answer: null, roomActive: Boolean(knownRoom) });
        return;
      }

      if (action === 'close') {
        const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
        const room = requireAuthorizedHostRoom(knownRoom, hostSecret, res);
        if (!room) return;
        await verifyHost(room.hostPqcPublicKey);
        await store.deleteRoom(roomCode);
        sendJson(res, 200, { ok: true });
        return;
      }

      sendJson(res, 400, { ok: false, error: `Unknown signal action "${action}"` });
    } catch (err) {
      if (err instanceof PqcError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Signaling error';
      sendJson(res, 500, { ok: false, error: msg });
    }
  };

  handler.createSignalHandler = createSignalHandler;
  handler.createMemorySignalStore = createMemorySignalStore;
  handler.createUpstashSignalStore = createUpstashSignalStore;
  return handler;
}

const defaultHandler = createSignalHandler();
export default defaultHandler;
