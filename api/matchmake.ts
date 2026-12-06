import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  PqcError,
  exportPublicBundle,
  isNativePqcSupported,
  loadOrCreateServerKeyring,
  openPqcRequestEnvelope,
  sealPqcResponseEnvelope,
  signPqcResponsePayload,
  validateDsaPublicKey,
  validateKemPublicKey,
  verifyHostPqcAuth,
} from './_pqc.js';
import type {
  PqcDsaAlgorithm,
  PqcKemAlgorithm,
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

export interface MatchmakerRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export type MatchmakerResponse = ServerResponse;

export interface RoomPqcInfo {
  kemAlg?: PqcKemAlgorithm;
  kemPublicKey?: string;
  dsaAlg?: PqcDsaAlgorithm;
  dsaPublicKey?: string;
}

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
  hostKemPublicKey?: string;
  hostKemAlg?: PqcKemAlgorithm;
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
  pqc?: RoomPqcInfo;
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

function sanitizeText(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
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
  const out: PublicRoomRecord = {
    code: room.code,
    hostName: room.hostName,
    players: room.players,
    maxPlayers: room.maxPlayers,
    mapId: room.mapId,
    mapName: room.mapName,
    gameMode: sanitizeText(room.gameMode, 32, 'skirmish'),
    createdAt: room.createdAt,
  };
  if (room.hostKemPublicKey || room.hostPqcPublicKey) {
    const pqc: RoomPqcInfo = {};
    if (room.hostKemPublicKey) {
      pqc.kemAlg = room.hostKemAlg;
      pqc.kemPublicKey = room.hostKemPublicKey;
    }
    if (room.hostPqcPublicKey) {
      pqc.dsaAlg = room.hostPqcAlg;
      pqc.dsaPublicKey = room.hostPqcPublicKey;
    }
    out.pqc = pqc;
  }
  return out;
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
  const baseUrl = String(url || '').replace(/\/+$/, '');

  async function redisCmd(args: unknown[]): Promise<unknown> {
    const resp = await fetch(baseUrl, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(args),
    });
    if (!resp.ok) {
      throw new Error(`Upstash HTTP ${resp.status}`);
    }
    const data = (await resp.json()) as { error?: string; result?: unknown } | null;
    if (data && data.error) {
      throw new Error(`Upstash error: ${data.error}`);
    }
    return data ? data.result : null;
  }

  async function redisPipeline(commands: unknown[][]): Promise<unknown[]> {
    const resp = await fetch(`${baseUrl}/pipeline`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(commands),
    });
    if (!resp.ok) {
      throw new Error(`Upstash pipeline HTTP ${resp.status}`);
    }
    const results = (await resp.json()) as Array<{ result?: unknown; error?: string } | null>;
    if (!Array.isArray(results) || results.length !== commands.length) {
      throw new Error('Upstash pipeline returned malformed result array');
    }
    return results.map((r) => {
      if (r && r.error) {
        throw new Error(`Upstash error: ${r.error}`);
      }
      return r ? r.result : null;
    });
  }

  return {
    async listRooms(): Promise<RoomRecord[]> {
      const members = await redisCmd(['SMEMBERS', INDEX_KEY]);
      if (!Array.isArray(members) || members.length === 0) return [];
      const codes = members.slice(0, 60).map((m) => String(m));
      const keys = codes.map((c) => roomKey(c));
      const values = await redisCmd(['MGET', ...keys]);
      const valid: RoomRecord[] = [];
      const staleCodes: string[] = [];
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
      if (staleCodes.length > 0) {
        await redisCmd(['SREM', INDEX_KEY, ...staleCodes]).catch(() => {});
      }
      return valid;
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

function sendJson(res: MatchmakerResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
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

  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      const err: HttpError = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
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
  hostKemPublicKey?: string;
  hostKemAlg?: PqcKemAlgorithm;
} {
  let hostPqcPublicKey = existing?.hostPqcPublicKey;
  let hostPqcAlg = existing?.hostPqcAlg;
  let hostKemPublicKey = existing?.hostKemPublicKey;
  let hostKemAlg = existing?.hostKemAlg;

  if (body.hostPqcPublicKey !== undefined && body.hostPqcPublicKey !== null && body.hostPqcPublicKey !== '') {
    const validated = validateDsaPublicKey(body.hostPqcPublicKey, body.hostPqcAlg ?? existing?.hostPqcAlg);
    hostPqcPublicKey = validated.publicKey;
    hostPqcAlg = validated.alg;
  }

  if (body.hostKemPublicKey !== undefined && body.hostKemPublicKey !== null && body.hostKemPublicKey !== '') {
    const validated = validateKemPublicKey(body.hostKemPublicKey, body.hostKemAlg ?? existing?.hostKemAlg);
    hostKemPublicKey = validated.publicKey;
    hostKemAlg = validated.alg;
  }

  return {
    ...(hostPqcPublicKey ? { hostPqcPublicKey, hostPqcAlg } : {}),
    ...(hostKemPublicKey ? { hostKemPublicKey, hostKemAlg } : {}),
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
      return { statusCode: 503, payload: { ok: false, error: 'Could not allocate unique room code' } };
    }

    const hostSecret = generateHostSecret();
    const maxPlayers = desiredPlayers > 0 ? desiredPlayers : clampInt(body.defaultPlayers, 2, 6, 2);
    const record: RoomRecord = {
      code,
      hostSecret,
      hostName: sanitizeText(body.callsign, MAX_HOST_NAME_LEN, 'Commander'),
      players: 1,
      maxPlayers,
      mapId: sanitizeText(body.mapId, 32, 'rustbasin'),
      mapName: sanitizeText(body.mapName, 40, 'Rustbasin Gulch'),
      gameMode: sanitizeText(body.gameMode, 32, 'skirmish'),
      createdAt: ctx.now(),
      ...pqcKeys,
    };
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
      return { statusCode: 400, payload: { ok: false, error: 'Invalid roomCode' } };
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
    if (players >= maxPlayers) {
      await store.deleteRoom(code);
      return { statusCode: 200, payload: { ok: true, listed: false, reason: 'full' } };
    }

    const hostSecret = existing ? existing.hostSecret : generateHostSecret();
    const record: RoomRecord = {
      code,
      hostSecret,
      hostName: sanitizeText(body.hostName || body.callsign, MAX_HOST_NAME_LEN, existing?.hostName || 'Commander'),
      players,
      maxPlayers,
      mapId: sanitizeText(body.mapId, 32, existing?.mapId || 'rustbasin'),
      mapName: sanitizeText(body.mapName, 40, existing?.mapName || 'Rustbasin Gulch'),
      gameMode: sanitizeText(body.gameMode, 32, existing?.gameMode || 'skirmish'),
      createdAt: existing?.createdAt || ctx.now(),
      ...pqcKeys,
    };
    await store.putRoom(record, ctx.ttlSec);
    return {
      statusCode: 200,
      payload: {
        ok: true,
        listed: true,
        roomCode: code,
        hostSecret,
        room: sanitizePublicRoom(record),
      },
    };
  }

  if (action === 'heartbeat') {
    const code = normalizeRoomCode(body.roomCode);
    if (!ROOM_CODE_RE.test(code)) {
      return { statusCode: 400, payload: { ok: false, error: 'Invalid roomCode or hostSecret' } };
    }

    const existing = await store.getRoom(code);
    const authRes = await authorizeHostAction({
      action: 'heartbeat',
      code,
      body,
      existing,
      consumeNonce: ctx.consumeNonce,
      nowMs: ctx.now(),
    });
    const pqcKeys = extractRoomPqcKeys(body, existing);
    if (authRes.hostPqcPublicKey && !pqcKeys.hostPqcPublicKey) {
      pqcKeys.hostPqcPublicKey = authRes.hostPqcPublicKey;
      pqcKeys.hostPqcAlg = authRes.hostPqcAlg;
    }

    const maxPlayers = clampInt(body.maxPlayers, 2, 6, existing?.maxPlayers || 2);
    const players = clampInt(body.players, 0, 6, existing?.players ?? 1);
    if (players >= maxPlayers) {
      await store.deleteRoom(code);
      return { statusCode: 200, payload: { ok: true, listed: false, reason: 'full' } };
    }

    const secret = String(body.hostSecret || '');
    const record: RoomRecord = {
      code,
      hostSecret: existing ? existing.hostSecret : HOST_SECRET_RE.test(secret) ? secret : generateHostSecret(),
      hostName: sanitizeText(body.hostName || body.callsign, MAX_HOST_NAME_LEN, existing?.hostName || 'Commander'),
      players,
      maxPlayers,
      mapId: sanitizeText(body.mapId, 32, existing?.mapId || 'rustbasin'),
      mapName: sanitizeText(body.mapName, 40, existing?.mapName || 'Rustbasin Gulch'),
      gameMode: sanitizeText(body.gameMode, 32, existing?.gameMode || 'skirmish'),
      createdAt: existing?.createdAt || ctx.now(),
      ...pqcKeys,
    };
    await store.putRoom(record, ctx.ttlSec);
    return {
      statusCode: 200,
      payload: {
        ok: true,
        listed: true,
        room: sanitizePublicRoom(record),
      },
    };
  }

  if (action === 'close') {
    const code = normalizeRoomCode(body.roomCode);
    if (!ROOM_CODE_RE.test(code)) {
      return { statusCode: 400, payload: { ok: false, error: 'Invalid roomCode or hostSecret' } };
    }
    const existing = await store.getRoom(code);
    await authorizeHostAction({
      action: 'close',
      code,
      body,
      existing,
      consumeNonce: ctx.consumeNonce,
      nowMs: ctx.now(),
    });
    await store.deleteRoom(code);
    return { statusCode: 200, payload: { ok: true, listed: false } };
  }

  return { statusCode: 400, payload: { ok: false, error: `Unknown action: ${action}` } };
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
    const method = String(req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Cache-Control', 'no-store');
      res.end();
      return;
    }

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
      sendJson(res, 405, { ok: false, error: 'Method not allowed' });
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
      sendJson(res, 503, { ok: false, error: 'Matchmaker not configured' });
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

      sendJson(res, result.statusCode, result.payload);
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
