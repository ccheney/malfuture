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
 *  5. Per-IP sliding-window rate limits + short TTLs (rooms 5m, offers/answers 60s).
 */

import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createUpstashClient, handleOptionsPreflight, readStreamBuffer } from './_http.js';
import { resolveUpstashEnv } from './_replayStore.js';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = new RegExp(`^MALF-[${ROOM_ALPHABET}]{4}$`);
const PEER_ID_RE = /^-MF0100-[A-Za-z0-9]{12}$/;
const HOST_SECRET_RE = /^[0-9a-f]{32}$/;
const OFFER_ID_RE = /^[A-Za-z0-9:_-]{4,40}$/;

export const SIGNAL_ROOM_TTL_SEC = 300; // 5 minutes without host heartbeat
export const SIGNAL_OFFER_TTL_SEC = 60;
export const SIGNAL_ANSWER_TTL_SEC = 60;
export const SIGNAL_MAX_BODY_BYTES = 20_480;
export const SIGNAL_MAX_SDP_BYTES = 12_288;
export const SIGNAL_MAX_PEERS = 6;
export const SIGNAL_RATE_LIMIT_MAX = 1200; // requests / 60s per IP (comfortably handles host + 6 local/NAT players)
export const SIGNAL_HOST_RATE_LIMIT_MAX = 30; // new rooms / 60s per IP
export const SIGNAL_RATE_WINDOW_SEC = 60;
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
  getRoom: (roomCode: string) => Promise<SignalRoomRecord | null>;
  putRoom: (room: SignalRoomRecord, ttlSec: number) => Promise<void>;
  deleteRoom: (roomCode: string) => Promise<void>;
  putOffer: (roomCode: string, offer: SignalOfferRecord, maxOffers: number, ttlSec: number) => Promise<'ok' | 'full'>;
  /** Deletes only the acknowledged offers and returns the rest, which stay until acknowledged. */
  readOffers: (roomCode: string, acked: SignalOfferRef[]) => Promise<SignalOfferRecord[]>;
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

  return {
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
    async readOffers(roomCode, acked) {
      const bucket = offers.get(roomCode);
      if (!bucket || nowFn() >= bucket.exp) return [];
      for (const { peerId, offerId } of acked) {
        if (bucket.map.get(peerId)?.offerId === offerId) bucket.map.delete(peerId);
      }
      return Array.from(bucket.map.values());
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
function parseOfferHash(raw: unknown): SignalOfferRecord[] {
  const values = Array.isArray(raw)
    ? raw.filter((_, i) => i % 2 === 1)
    : raw && typeof raw === 'object'
      ? Object.values(raw as Record<string, unknown>)
      : [];
  const list: SignalOfferRecord[] = [];
  for (const val of values) {
    if (typeof val !== 'string') continue;
    try {
      list.push(JSON.parse(val) as SignalOfferRecord);
    } catch {}
  }
  return list;
}

export function createUpstashSignalStore(url: string, token: string): SignalStore {
  const { redisCmd, redisPipeline } = createUpstashClient(url, token, {
    pipelineErrorPrefix: 'Upstash signal pipeline error',
    timeoutMs: SIGNAL_STORE_TIMEOUT_MS,
  });
  const roomKey = (code: string) => `sig:room:${code}`;
  const offersKey = (code: string) => `sig:offers:${code}`;
  // One hash field per offer, so an acknowledgement can never delete a newer offer from the same peer.
  const offerField = (ref: SignalOfferRef) => `${ref.peerId}:${ref.offerId}`;
  // One key per offer, so a late answer to an old offer cannot hide the answer to the new one.
  const ansKey = (code: string, peerId: string, offerId: string) => `sig:ans:${code}:${peerId}:${offerId}`;
  const rlKey = (k: string) => `sig:rl:${k}`;

  return {
    async getRoom(roomCode) {
      const raw = await redisCmd(['GET', roomKey(roomCode)]);
      if (typeof raw !== 'string' || !raw) return null;
      try {
        return JSON.parse(raw) as SignalRoomRecord;
      } catch {
        return null;
      }
    },
    async putRoom(room, ttlSec) {
      await redisCmd([
        'SET',
        roomKey(room.roomCode),
        JSON.stringify(room),
        'EX',
        String(Math.max(1, Math.round(ttlSec))),
      ]);
    },
    async deleteRoom(roomCode) {
      await redisPipeline([
        ['DEL', roomKey(roomCode)],
        ['DEL', offersKey(roomCode)],
      ]);
    },
    async putOffer(roomCode, offer, maxOffers, ttlSec) {
      const oKey = offersKey(roomCode);
      const raw = await redisCmd(['HKEYS', oKey]);
      const fields = Array.isArray(raw) ? raw.map(String) : [];
      const peerOf = (field: string) => field.split(':', 1)[0];
      const peers = new Set(fields.map(peerOf));
      if (!peers.has(offer.peerId) && peers.size >= maxOffers) {
        return 'full';
      }
      const field = offerField(offer);
      const replaced = fields.filter((f) => f !== field && peerOf(f) === offer.peerId);
      await redisPipeline([
        ...(replaced.length > 0 ? [['HDEL', oKey, ...replaced]] : []),
        ['HSET', oKey, field, JSON.stringify(offer)],
        ['EXPIRE', oKey, String(Math.max(1, Math.round(ttlSec)))],
      ]);
      return 'ok';
    },
    async readOffers(roomCode, acked) {
      const oKey = offersKey(roomCode);
      const results = await redisPipeline([
        ...(acked.length > 0 ? [['HDEL', oKey, ...acked.map(offerField)]] : []),
        ['HGETALL', oKey],
      ]);
      return parseOfferHash(results[results.length - 1]);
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
      const raw = await redisCmd(['GET', ansKey(roomCode, peerId, offerId)]);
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
      const count = Number((await redisCmd(['INCR', rKey])) || 0);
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

  let defaultStore: SignalStore | null = opts.store ?? null;
  function resolveStore(): SignalStore | null {
    if (defaultStore) return defaultStore;
    const env = resolveUpstashEnv();
    if (!env) return null;
    defaultStore = createUpstashSignalStore(env.url, env.token);
    return defaultStore;
  }

  async function requireAuthorizedHostRoom(
    store: SignalStore,
    roomCode: string,
    hostSecret: string,
    res: SignalResponse
  ): Promise<SignalRoomRecord | null> {
    if (!HOST_SECRET_RE.test(hostSecret)) {
      sendJson(res, 403, { ok: false, error: 'Invalid hostSecret', code: 'INVALID_HOST_SECRET' });
      return null;
    }
    const room = await store.getRoom(roomCode);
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
      const allowed = await store.checkRateLimit(`ip:${ipHash}`, SIGNAL_RATE_LIMIT_MAX, SIGNAL_RATE_WINDOW_SEC);
      if (!allowed) {
        sendJson(res, 429, { ok: false, error: 'Rate limit exceeded', code: 'RATE_LIMITED' });
        return;
      }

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
        const existing = await store.getRoom(roomCode);
        if (existing) {
          if (!secretsEqual(hostSecret, existing.hostSecret)) {
            sendJson(res, 409, { ok: false, error: 'Room code already hosted by another peer', code: 'ROOM_TAKEN' });
            return;
          }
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
        const ts = now();
        await store.putRoom(
          { roomCode, hostPeerId: peerId, hostSecret, maxPeers, createdAt: ts, updatedAt: ts },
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
        const room = await requireAuthorizedHostRoom(store, roomCode, hostSecret, res);
        if (!room) return;
        const nextMax = body.maxPeers !== undefined ? clampMaxPeers(body.maxPeers) : room.maxPeers;
        await store.putRoom({ ...room, maxPeers: nextMax, updatedAt: now() }, SIGNAL_ROOM_TTL_SEC);
        const offers = await store.readOffers(roomCode, parseOfferAcks(body.ackOffers));
        sendJson(res, 200, { ok: true, roomCode, offers });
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
        const room = await requireAuthorizedHostRoom(store, roomCode, hostSecret, res);
        if (!room) return;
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
        const room = await store.getRoom(roomCode);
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
        const ans = await store.getAnswer(roomCode, peerId, offerId);
        if (ans) {
          sendJson(res, 200, {
            ok: true,
            hostPeerId: ans.hostPeerId,
            offerId: ans.offerId,
            answer: { type: 'answer', sdp: ans.sdp },
          });
          return;
        }
        const room = await store.getRoom(roomCode);
        sendJson(res, 200, { ok: true, answer: null, roomActive: Boolean(room) });
        return;
      }

      if (action === 'close') {
        const hostSecret = typeof body.hostSecret === 'string' ? body.hostSecret.trim() : '';
        const room = await requireAuthorizedHostRoom(store, roomCode, hostSecret, res);
        if (!room) return;
        await store.deleteRoom(roomCode);
        sendJson(res, 200, { ok: true });
        return;
      }

      sendJson(res, 400, { ok: false, error: `Unknown signal action "${action}"` });
    } catch (err) {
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
