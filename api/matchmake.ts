import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { createUpstashClient, handleOptionsPreflight, readStreamBuffer } from './_http.js';
import { sanitizeReplayText as sanitizeText } from '../src/game/replayManager.js';
import {
  PqcError,
  exportPublicBundle,
  isNativePqcSupported,
  loadOrCreateServerKeyring,
  openPqcRequestEnvelope,
  sealPqcResponseEnvelope,
  signPqcResponsePayload,
  validateDsaPublicKey,
  verifyHostPqcAuth,
} from './_pqc.js';
import type {
  PqcDsaAlgorithm,
  PqcPublicKeyBundle,
  PqcServerKeyring,
  PqcServerKeyringOptions,
  PqcUnsupportedCapabilities,
} from './_pqc.js';

const ROOM_PREFIX = 'MALF-';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = new RegExp(`^MALF-[${ROOM_ALPHABET}]{4}$`);
const HOST_SECRET_RE = /^[0-9a-f]{32}$/;
const DEFAULT_TTL_SEC = 45;
const MAX_BODY_BYTES = 65536;
const MAX_HOST_NAME_LEN = 28; // matches the 28-character callsign limit
const INDEX_KEY = 'mm:index';
const ROOM_KEY_PREFIX = 'mm:room:';
const NONCE_KEY_PREFIX = 'mm:nonce:';
const LIST_PAGE_SIZE = 60;
// Bounds one listing to 600 index codes when many of them belong to expired rooms
const LIST_MAX_PAGES = 10;
const NO_STORE = 'no-store, no-cache, must-revalidate';
// Vercel's CDN answers the plain room list for 3 s and removes `s-maxage` before the browser sees it.
// It must be this one header: the CDN never stores a reply whose `Cache-Control` says `no-store`,
// whatever `CDN-Cache-Control` says. No `stale-while-revalidate`: somebody alone on the screen asks
// every 6 s and would then always see the list from the time before.
const PLAIN_LIST_CACHE = 'public, max-age=0, s-maxage=3';

export interface MatchmakerRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export type MatchmakerResponse = ServerResponse;

export interface RoomRecord {
  code: string;
  hostSecret: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  mapId: string;
  mapName: string;
  gameMode?: string;
  createdAt: number;
  hostPqcPublicKey?: string;
  hostPqcAlg?: PqcDsaAlgorithm;
}

export interface PublicRoomRecord {
  code: string;
  hostName: string;
  players: number;
  maxPlayers: number;
  mapId: string;
  mapName: string;
  gameMode: string;
  createdAt: number;
}

export interface MatchmakerStore {
  listRooms: () => Promise<RoomRecord[]>;
  getRoom: (code: string) => Promise<RoomRecord | null>;
  putRoom: (room: RoomRecord, ttlSec?: number) => Promise<void>;
  deleteRoom: (code: string) => Promise<void>;
  consumeNonce?: (nonceKey: string, ttlSec: number) => Promise<boolean>;
}

export interface MatchmakerHandlerOptions {
  ttlSec?: number;
  store?: MatchmakerStore | null;
  pqc?: PqcServerKeyring | PqcServerKeyringOptions | false;
  now?: () => number;
}

export type MatchmakerHandler = ((req: MatchmakerRequest, res: MatchmakerResponse) => Promise<void>) & {
  createMatchmakerHandler?: typeof createMatchmakerHandler;
  createMemoryStore?: typeof createMemoryStore;
  createUpstashStore?: typeof createUpstashStore;
  getPqcBundle?: () => PqcPublicKeyBundle | PqcUnsupportedCapabilities;
};

interface HttpError extends Error {
  statusCode?: number;
}

interface ActionResult {
  statusCode: number;
  payload: Record<string, unknown>;
}

interface ActionContext {
  ttlSec: number;
  now: () => number;
  consumeNonce: (nonceKey: string, ttlSec: number) => Promise<boolean>;
}

function roomKey(code: string): string {
  return `${ROOM_KEY_PREFIX}${code}`;
}

function clampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

export function normalizeRoomCode(raw: unknown): string {
  const cleaned = String(raw ?? '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '');
  if (!cleaned) return '';
  const m = cleaned.match(/^MALF-?([A-Z0-9]{4})$/);
  if (m) return `${ROOM_PREFIX}${m[1]}`;
  if (/^[A-Z0-9]{4}$/.test(cleaned)) return `${ROOM_PREFIX}${cleaned}`;
  return cleaned;
}

function generateRoomCode(): string {
  const bytes = crypto.randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return `${ROOM_PREFIX}${suffix}`;
}

function generateHostSecret(): string {
  return crypto.randomBytes(16).toString('hex');
}

function secretsEqual(a: unknown, b: unknown): boolean {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export function sanitizePublicRoom(room: RoomRecord): PublicRoomRecord {
  return {
    code: room.code,
    hostName: room.hostName,
    players: room.players,
    maxPlayers: room.maxPlayers,
    mapId: room.mapId,
    mapName: room.mapName,
    gameMode: sanitizeText(room.gameMode, 32, 'skirmish'),
    createdAt: room.createdAt,
  };
}

export function createMemoryStore(nowFn: () => number = Date.now): MatchmakerStore {
  const rooms = new Map<string, { record: RoomRecord; expiresAt: number }>();
  const nonces = new Map<string, number>();

  function purgeExpired(now = nowFn()): void {
    for (const [code, entry] of rooms.entries()) {
      if (now >= entry.expiresAt) {
        rooms.delete(code);
      }
    }
    for (const [nonceKey, expiresAt] of nonces.entries()) {
      if (now >= expiresAt) {
        nonces.delete(nonceKey);
      }
    }
  }

  return {
    async listRooms(): Promise<RoomRecord[]> {
      purgeExpired();
      const out: RoomRecord[] = [];
      for (const entry of rooms.values()) {
        out.push({ ...entry.record });
      }
      return out;
    },
    async getRoom(code: string): Promise<RoomRecord | null> {
      purgeExpired();
      const entry = rooms.get(code);
      return entry ? { ...entry.record } : null;
    },
    async putRoom(room: RoomRecord, ttlSec = DEFAULT_TTL_SEC): Promise<void> {
      purgeExpired();
      const ttlMs = Math.max(1, Number(ttlSec) || DEFAULT_TTL_SEC) * 1000;
      rooms.set(room.code, {
        record: { ...room },
        expiresAt: nowFn() + ttlMs,
      });
    },
    async deleteRoom(code: string): Promise<void> {
      rooms.delete(code);
    },
    async consumeNonce(nonceKey: string, ttlSec: number): Promise<boolean> {
      const now = nowFn();
      purgeExpired(now);
      if (nonces.has(nonceKey)) return false;
      const ttlMs = Math.max(1, Number(ttlSec) || 240) * 1000;
      nonces.set(nonceKey, now + ttlMs);
      return true;
    },
  };
}

export function createUpstashStore(url: string, token: string): MatchmakerStore {
  const { redisCmd, redisPipeline } = createUpstashClient(url, token, { pipelineErrorPrefix: 'Upstash error' });

  return {
    async listRooms(): Promise<RoomRecord[]> {
      const members = await redisCmd(['SMEMBERS', INDEX_KEY]);
      if (!Array.isArray(members) || members.length === 0) return [];
      const valid: RoomRecord[] = [];
      const staleCodes: string[] = [];
      for (let page = 0; page < LIST_MAX_PAGES && valid.length < LIST_PAGE_SIZE; page++) {
        const start = page * LIST_PAGE_SIZE;
        const codes = members.slice(start, start + LIST_PAGE_SIZE).map((m) => String(m));
        if (codes.length === 0) break;
        const values = await redisCmd(['MGET', ...codes.map((c) => roomKey(c))]);
        for (let i = 0; i < codes.length; i++) {
          const raw = Array.isArray(values) ? values[i] : null;
          if (!raw) {
            staleCodes.push(codes[i]);
            continue;
          }
          try {
            const parsed = (typeof raw === 'string' ? JSON.parse(raw) : raw) as RoomRecord | null;
            if (parsed && parsed.code) {
              valid.push(parsed);
            } else {
              staleCodes.push(codes[i]);
            }
          } catch {
            staleCodes.push(codes[i]);
          }
        }
      }
      if (staleCodes.length > 0) {
        await redisCmd(['SREM', INDEX_KEY, ...staleCodes]).catch(() => {});
      }
      return valid.slice(0, LIST_PAGE_SIZE);
    },
    async getRoom(code: string): Promise<RoomRecord | null> {
      const raw = await redisCmd(['GET', roomKey(code)]);
      if (!raw) return null;
      try {
        return (typeof raw === 'string' ? JSON.parse(raw) : raw) as RoomRecord;
      } catch {
        return null;
      }
    },
    async putRoom(room: RoomRecord, ttlSec = DEFAULT_TTL_SEC): Promise<void> {
      const ttl = Math.max(1, Math.floor(Number(ttlSec) || DEFAULT_TTL_SEC));
      await redisPipeline([
        ['SET', roomKey(room.code), JSON.stringify(room), 'EX', ttl],
        ['SADD', INDEX_KEY, room.code],
      ]);
    },
    async deleteRoom(code: string): Promise<void> {
      await redisPipeline([
        ['DEL', roomKey(code)],
        ['SREM', INDEX_KEY, code],
      ]);
    },
    async consumeNonce(nonceKey: string, ttlSec: number): Promise<boolean> {
      const ttl = Math.max(1, Math.floor(Number(ttlSec) || 240));
      const res = await redisCmd(['SET', `${NONCE_KEY_PREFIX}${nonceKey}`, '1', 'EX', ttl, 'NX']);
      return res === 'OK';
    },
  };
}

function sendJson(
  res: MatchmakerResponse,
  statusCode: number,
  payload: Record<string, unknown>,
  cacheControl = NO_STORE
): void {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', cacheControl);
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readBody(req: MatchmakerRequest): Promise<Record<string, unknown>> {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return Array.isArray(req.body) ? {} : (req.body as Record<string, unknown>);
    }
    const byteLen = Buffer.isBuffer(req.body) ? req.body.length : Buffer.byteLength(String(req.body), 'utf8');
    if (byteLen > MAX_BODY_BYTES) {
      const err: HttpError = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (!text.trim()) return {};
    const parsed = JSON.parse(text) as unknown;
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
  }

  const rawBuf = await readStreamBuffer(req, MAX_BODY_BYTES, () => {
    const err: HttpError = new Error('Payload too large');
    err.statusCode = 413;
    return err;
  });
  const raw = rawBuf.toString('utf8').trim();
  if (!raw) return {};
  const parsed = JSON.parse(raw) as unknown;
  return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : {};
}

function sortOpenRooms(rooms: RoomRecord[]): RoomRecord[] {
  return [...rooms]
    .filter((r) => r && Number(r.players) < Number(r.maxPlayers))
    .sort((a, b) => {
      const pd = Number(b.players) - Number(a.players);
      if (pd !== 0) return pd;
      return Number(a.createdAt || 0) - Number(b.createdAt || 0);
    });
}

/** A GET with no query, credentials or body: everybody gets the same answer. */
function isPlainListRequest(req: MatchmakerRequest): boolean {
  return (
    String(req.method || 'GET').toUpperCase() === 'GET' &&
    !req.url?.includes('?') &&
    Object.keys(req.query ?? {}).length === 0 &&
    !req.headers.authorization &&
    !Number(req.headers['content-length'])
  );
}

function getQueryFlag(req: MatchmakerRequest, name: string): boolean {
  const qVal = req.query?.[name];
  const rawFromQuery = Array.isArray(qVal) ? qVal[0] : qVal;
  if (rawFromQuery !== undefined) {
    return rawFromQuery === '1' || rawFromQuery === 'true';
  }
  if (!req.url) return false;
  try {
    const parsed = new URL(req.url, 'http://localhost');
    const val = parsed.searchParams.get(name);
    return val === '1' || val === 'true';
  } catch {
    return false;
  }
}

function extractRoomPqcKeys(
  body: Record<string, unknown>,
  existing: RoomRecord | null
): {
  hostPqcPublicKey?: string;
  hostPqcAlg?: PqcDsaAlgorithm;
} {
  let hostPqcPublicKey = existing?.hostPqcPublicKey;
  let hostPqcAlg = existing?.hostPqcAlg;

  if (body.hostPqcPublicKey !== undefined && body.hostPqcPublicKey !== null && body.hostPqcPublicKey !== '') {
    const validated = validateDsaPublicKey(body.hostPqcPublicKey, body.hostPqcAlg ?? existing?.hostPqcAlg);
    hostPqcPublicKey = validated.publicKey;
    hostPqcAlg = validated.alg;
  }

  return {
    ...(hostPqcPublicKey ? { hostPqcPublicKey, hostPqcAlg } : {}),
  };
}

async function authorizeHostAction(params: {
  action: 'register' | 'heartbeat' | 'close';
  code: string;
  body: Record<string, unknown>;
  existing: RoomRecord | null;
  consumeNonce: (nonceKey: string, ttlSec: number) => Promise<boolean>;
  nowMs: number;
}): Promise<{ hostPqcPublicKey?: string; hostPqcAlg?: PqcDsaAlgorithm }> {
  const { action, code, body, existing, consumeNonce, nowMs } = params;

  if (body.pqcAuth !== undefined && body.pqcAuth !== null) {
    let expectedPublicKey: string;
    let expectedAlg: PqcDsaAlgorithm;

    if (existing) {
      if (!existing.hostPqcPublicKey || !existing.hostPqcAlg) {
        throw new PqcError(
          'Forbidden: room was not registered with a host PQC public key',
          403,
          'PQC_AUTH_MISSING_KEY'
        );
      }
      expectedPublicKey = existing.hostPqcPublicKey;
      expectedAlg = existing.hostPqcAlg;
    } else if (action === 'close' && !body.hostPqcPublicKey) {
      const auth = body.pqcAuth as Record<string, unknown>;
      if (
        !auth ||
        typeof auth !== 'object' ||
        typeof auth.v !== 'number' ||
        typeof auth.timestamp !== 'number' ||
        typeof auth.nonce !== 'string' ||
        typeof auth.signature !== 'string'
      ) {
        throw new PqcError('Malformed PQC auth payload', 400, 'PQC_AUTH_MALFORMED');
      }
      return {};
    } else {
      const validated = validateDsaPublicKey(body.hostPqcPublicKey, body.hostPqcAlg);
      expectedPublicKey = validated.publicKey;
      expectedAlg = validated.alg;
    }

    await verifyHostPqcAuth({
      auth: body.pqcAuth,
      action,
      roomCode: code,
      expectedPublicKey,
      expectedAlg,
      consumeNonce,
      nowMs,
    });
    return { hostPqcPublicKey: expectedPublicKey, hostPqcAlg: expectedAlg };
  }

  const secret = String(body.hostSecret || '');
  if (action !== 'register' && !HOST_SECRET_RE.test(secret)) {
    throw new PqcError('Invalid roomCode or hostSecret', 400, 'INVALID_CREDENTIALS');
  }
  if (existing && !secretsEqual(secret, existing.hostSecret)) {
    throw new PqcError('Forbidden', 403, 'FORBIDDEN');
  }
  return {};
}

function isPqcKeyringInstance(raw: unknown): raw is PqcServerKeyring {
  return Boolean(
    raw &&
    typeof raw === 'object' &&
    'keyId' in raw &&
    'kemKeyPair' in raw &&
    'dsaKeyPair' in raw &&
    'x25519KeyPair' in raw
  );
}

function buildRoomRecord(
  code: string,
  hostSecret: string,
  body: Record<string, unknown>,
  existing: RoomRecord | null,
  players: number,
  maxPlayers: number,
  pqcKeys: ReturnType<typeof extractRoomPqcKeys>,
  nowMs: number
): RoomRecord {
  return {
    code,
    hostSecret,
    hostName: sanitizeText(body.hostName || body.callsign, MAX_HOST_NAME_LEN, existing?.hostName || 'Commander'),
    players,
    maxPlayers,
    mapId: sanitizeText(body.mapId, 32, existing?.mapId || 'rustbasin'),
    mapName: sanitizeText(body.mapName, 40, existing?.mapName || 'Rustbasin Gulch'),
    gameMode: sanitizeText(body.gameMode, 32, existing?.gameMode || 'skirmish'),
    createdAt: existing?.createdAt || nowMs,
    ...pqcKeys,
  };
}

async function upsertListedRoom(
  store: MatchmakerStore,
  ctx: ActionContext,
  opts: {
    code: string;
    hostSecret: string;
    body: Record<string, unknown>;
    existing: RoomRecord | null;
    players: number;
    maxPlayers: number;
    pqcKeys: ReturnType<typeof extractRoomPqcKeys>;
    includeCredentials: boolean;
  }
): Promise<ActionResult> {
  if (opts.players >= opts.maxPlayers) {
    await store.deleteRoom(opts.code);
    return { statusCode: 200, payload: { ok: true, listed: false, reason: 'full' } };
  }
  const record = buildRoomRecord(
    opts.code,
    opts.hostSecret,
    opts.body,
    opts.existing,
    opts.players,
    opts.maxPlayers,
    opts.pqcKeys,
    ctx.now()
  );
  await store.putRoom(record, ctx.ttlSec);
  return {
    statusCode: 200,
    payload: {
      ok: true,
      listed: true,
      ...(opts.includeCredentials ? { roomCode: opts.code, hostSecret: opts.hostSecret } : {}),
      room: sanitizePublicRoom(record),
    },
  };
}

async function executeAction(
  action: string,
  body: Record<string, unknown>,
  store: MatchmakerStore,
  ctx: ActionContext
): Promise<ActionResult> {
  if (action === 'list') {
    const rooms = sortOpenRooms(await store.listRooms()).map(sanitizePublicRoom);
    return { statusCode: 200, payload: { ok: true, rooms } };
  }

  if (action === 'quickmatch') {
    const rawDesired = Number(body.desiredPlayers);
    const desiredPlayers =
      Number.isFinite(rawDesired) && rawDesired >= 2 && rawDesired <= 6 ? Math.floor(rawDesired) : 0;
    const requestedGameMode = sanitizeText(body.gameMode, 32, '');
    const excludeList = Array.isArray(body.exclude) ? body.exclude.slice(0, 10) : [];
    const excludeSet = new Set(excludeList.map(normalizeRoomCode).filter((c) => ROOM_CODE_RE.test(c)));

    const openRooms = sortOpenRooms(await store.listRooms()).filter((r) => {
      if (excludeSet.has(r.code)) return false;
      if (desiredPlayers > 0 && Number(r.maxPlayers) !== desiredPlayers) return false;
      if (requestedGameMode && sanitizeText(r.gameMode, 32, 'skirmish') !== requestedGameMode) return false;
      return true;
    });

    if (openRooms.length > 0) {
      const best = openRooms[0];
      return {
        statusCode: 200,
        payload: {
          ok: true,
          mode: 'join',
          roomCode: best.code,
          room: sanitizePublicRoom(best),
        },
      };
    }

    const pqcKeys = extractRoomPqcKeys(body, null);

    let code = '';
    for (let attempt = 0; attempt < 5; attempt++) {
      const candidate = generateRoomCode();
      const existing = await store.getRoom(candidate);
      if (!existing) {
        code = candidate;
        break;
      }
    }
    if (!code) {
      return {
        statusCode: 503,
        payload: { ok: false, error: 'Could not allocate unique room code', code: 'ROOM_CODE_ALLOCATION_FAILED' },
      };
    }

    const hostSecret = generateHostSecret();
    const maxPlayers = desiredPlayers > 0 ? desiredPlayers : clampInt(body.defaultPlayers, 2, 6, 2);
    const record = buildRoomRecord(
      code,
      hostSecret,
      { ...body, hostName: undefined },
      null,
      1,
      maxPlayers,
      pqcKeys,
      ctx.now()
    );
    await store.putRoom(record, ctx.ttlSec);

    return {
      statusCode: 200,
      payload: {
        ok: true,
        mode: 'host',
        roomCode: code,
        hostSecret,
        room: sanitizePublicRoom(record),
      },
    };
  }

  if (action === 'register') {
    const code = normalizeRoomCode(body.roomCode);
    if (!ROOM_CODE_RE.test(code)) {
      return { statusCode: 400, payload: { ok: false, error: 'Invalid roomCode', code: 'INVALID_ROOM_CODE' } };
    }
    const existing = await store.getRoom(code);
    if (existing) {
      await authorizeHostAction({
        action: 'register',
        code,
        body,
        existing,
        consumeNonce: ctx.consumeNonce,
        nowMs: ctx.now(),
      });
    }

    const pqcKeys = extractRoomPqcKeys(body, existing);
    const maxPlayers = clampInt(body.maxPlayers, 2, 6, 2);
    const players = body.players !== undefined ? clampInt(body.players, 0, 6, 0) : 1;
    const hostSecret = existing ? existing.hostSecret : generateHostSecret();
    return upsertListedRoom(store, ctx, {
      code,
      hostSecret,
      body,
      existing,
      players,
      maxPlayers,
      pqcKeys,
      includeCredentials: true,
    });
  }

  if (action === 'heartbeat' || action === 'close') {
    const code = normalizeRoomCode(body.roomCode);
    if (!ROOM_CODE_RE.test(code)) {
      return {
        statusCode: 400,
        payload: { ok: false, error: 'Invalid roomCode or hostSecret', code: 'INVALID_CREDENTIALS' },
      };
    }
    const existing = await store.getRoom(code);
    const authRes = await authorizeHostAction({
      action,
      code,
      body,
      existing,
      consumeNonce: ctx.consumeNonce,
      nowMs: ctx.now(),
    });
    if (action === 'close') {
      await store.deleteRoom(code);
      return { statusCode: 200, payload: { ok: true, listed: false } };
    }

    const pqcKeys = extractRoomPqcKeys(body, existing);
    if (authRes.hostPqcPublicKey && !pqcKeys.hostPqcPublicKey) {
      pqcKeys.hostPqcPublicKey = authRes.hostPqcPublicKey;
      pqcKeys.hostPqcAlg = authRes.hostPqcAlg;
    }

    const maxPlayers = clampInt(body.maxPlayers, 2, 6, existing?.maxPlayers || 2);
    const players = clampInt(body.players, 0, 6, existing?.players ?? 1);
    const secret = String(body.hostSecret || '');
    const hostSecret = existing ? existing.hostSecret : HOST_SECRET_RE.test(secret) ? secret : generateHostSecret();
    return upsertListedRoom(store, ctx, {
      code,
      hostSecret,
      body,
      existing,
      players,
      maxPlayers,
      pqcKeys,
      includeCredentials: false,
    });
  }

  return { statusCode: 400, payload: { ok: false, error: `Unknown action: ${action}`, code: 'UNKNOWN_ACTION' } };
}

export function createMatchmakerHandler(opts: MatchmakerHandlerOptions = {}): MatchmakerHandler {
  const ttlSec = Math.max(1, Math.floor(Number(opts.ttlSec) || DEFAULT_TTL_SEC));
  const now = opts.now || Date.now;
  let defaultStore: MatchmakerStore | null = opts.store || null;
  let keyring: PqcServerKeyring | null = null;
  let cachedBundle: PqcPublicKeyBundle | null = null;
  let pqcDisabledReason = '';

  if (opts.pqc === false) {
    pqcDisabledReason = 'Post-quantum cryptography disabled by handler configuration';
  } else if (!isNativePqcSupported()) {
    pqcDisabledReason = 'Native post-quantum cryptography unavailable on this Node runtime';
  } else if (isPqcKeyringInstance(opts.pqc)) {
    keyring = opts.pqc;
  } else {
    keyring = loadOrCreateServerKeyring(opts.pqc);
  }

  const fallbackNonces = new Map<string, number>();

  function getPqcBundle(): PqcPublicKeyBundle | PqcUnsupportedCapabilities {
    if (!keyring) {
      return {
        supported: false,
        reason: pqcDisabledReason || 'Post-quantum cryptography unavailable',
      };
    }
    if (!cachedBundle) {
      cachedBundle = exportPublicBundle(keyring);
    }
    return cachedBundle;
  }

  function resolveStore(): MatchmakerStore | null {
    if (defaultStore) return defaultStore;
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
    if (!url || !token) return null;
    defaultStore = createUpstashStore(url, token);
    return defaultStore;
  }

  async function consumeNonceWithStore(store: MatchmakerStore, nonceKey: string, ttl: number): Promise<boolean> {
    if (typeof store.consumeNonce === 'function') {
      return store.consumeNonce(nonceKey, ttl);
    }
    const nowMs = now();
    for (const [k, exp] of fallbackNonces.entries()) {
      if (nowMs >= exp) fallbackNonces.delete(k);
    }
    if (fallbackNonces.has(nonceKey)) return false;
    fallbackNonces.set(nonceKey, nowMs + Math.max(1, ttl) * 1000);
    return true;
  }

  const handler: MatchmakerHandler = async function matchmakeHandler(req, res): Promise<void> {
    if (handleOptionsPreflight(req, res)) return;
    const method = String(req.method || 'GET').toUpperCase();

    let body: Record<string, unknown> = {};
    if (method === 'POST') {
      try {
        body = await readBody(req);
      } catch (err) {
        const httpErr = err as HttpError | null;
        const status = httpErr?.statusCode || 400;
        const errorMsg = status === 413 && httpErr?.message ? httpErr.message : 'Invalid JSON body';
        sendJson(res, status, { ok: false, error: errorMsg });
        return;
      }
    } else if (method !== 'GET') {
      sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
      return;
    }

    const wantPqcDiscovery = method === 'GET' && getQueryFlag(req, 'pqc');
    const action = method === 'GET' ? 'list' : sanitizeText(body.action || 'list', 24, 'list').toLowerCase();

    if (wantPqcDiscovery || action === 'pqc') {
      sendJson(res, 200, { ok: true, pqc: getPqcBundle() });
      return;
    }

    const store = resolveStore();
    if (!store) {
      sendJson(res, 503, { ok: false, error: 'Matchmaker not configured', code: 'MATCHMAKER_NOT_CONFIGURED' });
      return;
    }

    const ctx: ActionContext = {
      ttlSec,
      now,
      consumeNonce: (nonceKey, ttl) => consumeNonceWithStore(store, nonceKey, ttl),
    };

    try {
      if (action === 'pqc_envelope') {
        if (!keyring) {
          sendJson(res, 501, {
            ok: false,
            error: pqcDisabledReason || 'Post-quantum cryptography unavailable on this runtime',
            code: 'PQC_UNAVAILABLE',
          });
          return;
        }
        const { payload: innerBody, session } = openPqcRequestEnvelope(keyring, body.pqc);
        const innerAction = sanitizeText(innerBody.action || 'list', 24, 'list').toLowerCase();
        const result = await executeAction(innerAction, innerBody, store, ctx);
        const sealed = sealPqcResponseEnvelope(keyring, session, result.payload);
        sendJson(res, result.statusCode, { ok: Boolean(result.payload.ok), pqc: sealed });
        return;
      }

      const result = await executeAction(action, body, store, ctx);
      const wantSign =
        keyring !== null &&
        ((method === 'GET' && getQueryFlag(req, 'sign')) ||
          (method === 'POST' && body.sign === true && (action === 'list' || action === 'quickmatch')));

      if (wantSign && keyring) {
        const sig = signPqcResponsePayload(keyring, result.payload, now());
        sendJson(res, result.statusCode, { ...result.payload, pqcSignature: sig });
        return;
      }

      const cacheable = result.statusCode === 200 && isPlainListRequest(req);
      sendJson(res, result.statusCode, result.payload, cacheable ? PLAIN_LIST_CACHE : NO_STORE);
    } catch (err) {
      if (err instanceof PqcError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
        return;
      }
      const msg = err instanceof Error ? err.message : 'Matchmaker error';
      sendJson(res, 500, { ok: false, error: msg });
    }
  };

  handler.createMatchmakerHandler = createMatchmakerHandler;
  handler.createMemoryStore = createMemoryStore;
  handler.createUpstashStore = createUpstashStore;
  handler.getPqcBundle = getPqcBundle;

  return handler;
}

const defaultHandler = createMatchmakerHandler();

export default defaultHandler;
