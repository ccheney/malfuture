'use strict';

const crypto = require('node:crypto');

const ROOM_PREFIX = 'MALF-';
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const ROOM_CODE_RE = new RegExp(`^MALF-[${ROOM_ALPHABET}]{4}$`);
const HOST_SECRET_RE = /^[0-9a-f]{32}$/;
const DEFAULT_TTL_SEC = 45;
const INDEX_KEY = 'mm:index';
const ROOM_KEY_PREFIX = 'mm:room:';

function roomKey(code) {
  return `${ROOM_KEY_PREFIX}${code}`;
}

function sanitizeText(raw, maxLen, fallback = '') {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

function clampInt(raw, min, max, fallback) {
  const n = Math.floor(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function normalizeRoomCode(raw) {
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

function generateRoomCode() {
  const bytes = crypto.randomBytes(4);
  let suffix = '';
  for (let i = 0; i < 4; i++) {
    suffix += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return `${ROOM_PREFIX}${suffix}`;
}

function generateHostSecret() {
  return crypto.randomBytes(16).toString('hex');
}

function secretsEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

function sanitizePublicRoom(room) {
  return {
    code: room.code,
    hostName: room.hostName,
    players: room.players,
    maxPlayers: room.maxPlayers,
    mapId: room.mapId,
    mapName: room.mapName,
    createdAt: room.createdAt,
  };
}

function createMemoryStore() {
  const rooms = new Map(); // code -> { record, expiresAt }

  function purgeExpired(now = Date.now()) {
    for (const [code, entry] of rooms.entries()) {
      if (now >= entry.expiresAt) {
        rooms.delete(code);
      }
    }
  }

  return {
    async listRooms() {
      purgeExpired();
      const out = [];
      for (const entry of rooms.values()) {
        out.push({ ...entry.record });
      }
      return out;
    },
    async getRoom(code) {
      purgeExpired();
      const entry = rooms.get(code);
      return entry ? { ...entry.record } : null;
    },
    async putRoom(room, ttlSec = DEFAULT_TTL_SEC) {
      purgeExpired();
      const ttlMs = Math.max(1, Number(ttlSec) || DEFAULT_TTL_SEC) * 1000;
      rooms.set(room.code, {
        record: { ...room },
        expiresAt: Date.now() + ttlMs,
      });
    },
    async deleteRoom(code) {
      rooms.delete(code);
    },
  };
}

function createUpstashStore(url, token) {
  const baseUrl = String(url || '').replace(/\/+$/, '');

  async function redisCmd(args) {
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
    const data = await resp.json();
    if (data && data.error) {
      throw new Error(`Upstash error: ${data.error}`);
    }
    return data ? data.result : null;
  }

  async function redisPipeline(commands) {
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
    const results = await resp.json();
    return Array.isArray(results) ? results.map((r) => (r ? r.result : null)) : [];
  }

  return {
    async listRooms() {
      const members = await redisCmd(['SMEMBERS', INDEX_KEY]);
      if (!Array.isArray(members) || members.length === 0) return [];
      const codes = members.slice(0, 60);
      const keys = codes.map((c) => roomKey(c));
      const values = await redisCmd(['MGET', ...keys]);
      const valid = [];
      const staleCodes = [];
      for (let i = 0; i < codes.length; i++) {
        const raw = Array.isArray(values) ? values[i] : null;
        if (!raw) {
          staleCodes.push(codes[i]);
          continue;
        }
        try {
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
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
    async getRoom(code) {
      const raw = await redisCmd(['GET', roomKey(code)]);
      if (!raw) return null;
      try {
        return typeof raw === 'string' ? JSON.parse(raw) : raw;
      } catch {
        return null;
      }
    },
    async putRoom(room, ttlSec = DEFAULT_TTL_SEC) {
      const ttl = Math.max(1, Math.floor(Number(ttlSec) || DEFAULT_TTL_SEC));
      await redisPipeline([
        ['SET', roomKey(room.code), JSON.stringify(room), 'EX', ttl],
        ['SADD', INDEX_KEY, room.code],
      ]);
    },
    async deleteRoom(code) {
      await redisPipeline([
        ['DEL', roomKey(code)],
        ['SREM', INDEX_KEY, code],
      ]);
    },
  };
}

function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body !== undefined && req.body !== null) {
    if (typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
      return req.body;
    }
    const text = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : String(req.body);
    if (!text.trim()) return {};
    return JSON.parse(text);
  }
  const chunks = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > 16384) {
      const err = new Error('Payload too large');
      err.statusCode = 413;
      throw err;
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function sortOpenRooms(rooms) {
  return [...rooms]
    .filter((r) => r && Number(r.players) < Number(r.maxPlayers))
    .sort((a, b) => {
      const pd = Number(b.players) - Number(a.players);
      if (pd !== 0) return pd;
      return Number(a.createdAt || 0) - Number(b.createdAt || 0);
    });
}

function createMatchmakerHandler(opts = {}) {
  const ttlSec = Math.max(1, Math.floor(Number(opts.ttlSec) || DEFAULT_TTL_SEC));
  let defaultStore = opts.store || null;

  function resolveStore() {
    if (defaultStore) return defaultStore;
    const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
    const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
    if (!url || !token) return null;
    defaultStore = createUpstashStore(url, token);
    return defaultStore;
  }

  return async function matchmakeHandler(req, res) {
    const method = String(req.method || 'GET').toUpperCase();
    if (method === 'OPTIONS') {
      res.statusCode = 204;
      res.setHeader('Cache-Control', 'no-store');
      res.end();
      return;
    }

    const store = resolveStore();
    if (!store) {
      return sendJson(res, 503, { ok: false, error: 'Matchmaker not configured' });
    }

    let body = {};
    if (method === 'POST') {
      try {
        body = await readBody(req);
      } catch (err) {
        return sendJson(res, err?.statusCode || 400, { ok: false, error: 'Invalid JSON body' });
      }
    } else if (method !== 'GET') {
      return sendJson(res, 405, { ok: false, error: 'Method not allowed' });
    }

    const action = method === 'GET' ? 'list' : sanitizeText(body.action || 'list', 24, 'list').toLowerCase();

    try {
      if (action === 'list') {
        const rooms = sortOpenRooms(await store.listRooms()).map(sanitizePublicRoom);
        return sendJson(res, 200, { ok: true, rooms });
      }

      if (action === 'quickmatch') {
        const rawDesired = Number(body.desiredPlayers);
        const desiredPlayers = Number.isFinite(rawDesired) && rawDesired >= 2 && rawDesired <= 6
          ? Math.floor(rawDesired)
          : 0;
        const excludeList = Array.isArray(body.exclude) ? body.exclude.slice(0, 10) : [];
        const excludeSet = new Set(excludeList.map(normalizeRoomCode).filter((c) => ROOM_CODE_RE.test(c)));

        const openRooms = sortOpenRooms(await store.listRooms()).filter((r) => {
          if (excludeSet.has(r.code)) return false;
          if (desiredPlayers > 0 && Number(r.maxPlayers) !== desiredPlayers) return false;
          return true;
        });

        if (openRooms.length > 0) {
          const best = openRooms[0];
          return sendJson(res, 200, {
            ok: true,
            mode: 'join',
            roomCode: best.code,
            room: sanitizePublicRoom(best),
          });
        }

        // No open match found — create a new public room for this player as Host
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
          return sendJson(res, 503, { ok: false, error: 'Could not allocate unique room code' });
        }

        const hostSecret = generateHostSecret();
        const maxPlayers = desiredPlayers > 0 ? desiredPlayers : clampInt(body.defaultPlayers, 2, 6, 2);
        const record = {
          code,
          hostSecret,
          hostName: sanitizeText(body.callsign, 20, 'Commander'),
          players: 1,
          maxPlayers,
          mapId: sanitizeText(body.mapId, 32, 'rustbasin'),
          mapName: sanitizeText(body.mapName, 40, 'Rustbasin Gulch'),
          createdAt: Date.now(),
        };
        await store.putRoom(record, ttlSec);

        return sendJson(res, 200, {
          ok: true,
          mode: 'host',
          roomCode: code,
          hostSecret,
          room: sanitizePublicRoom(record),
        });
      }

      if (action === 'register') {
        const code = normalizeRoomCode(body.roomCode);
        if (!ROOM_CODE_RE.test(code)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid roomCode' });
        }
        const existing = await store.getRoom(code);
        if (existing) {
          if (!secretsEqual(String(body.hostSecret || ''), existing.hostSecret)) {
            return sendJson(res, 403, { ok: false, error: 'Forbidden' });
          }
        }

        const maxPlayers = clampInt(body.maxPlayers, 2, 6, 2);
        const players = clampInt(body.players, 1, 6, 1);
        if (players >= maxPlayers) {
          await store.deleteRoom(code);
          return sendJson(res, 200, { ok: true, listed: false, reason: 'full' });
        }

        const hostSecret = existing ? existing.hostSecret : generateHostSecret();
        const record = {
          code,
          hostSecret,
          hostName: sanitizeText(body.hostName || body.callsign, 20, existing?.hostName || 'Commander'),
          players,
          maxPlayers,
          mapId: sanitizeText(body.mapId, 32, existing?.mapId || 'rustbasin'),
          mapName: sanitizeText(body.mapName, 40, existing?.mapName || 'Rustbasin Gulch'),
          createdAt: existing?.createdAt || Date.now(),
        };
        await store.putRoom(record, ttlSec);
        return sendJson(res, 200, {
          ok: true,
          listed: true,
          roomCode: code,
          hostSecret,
          room: sanitizePublicRoom(record),
        });
      }

      if (action === 'heartbeat') {
        const code = normalizeRoomCode(body.roomCode);
        const secret = String(body.hostSecret || '');
        if (!ROOM_CODE_RE.test(code) || !HOST_SECRET_RE.test(secret)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid roomCode or hostSecret' });
        }

        const existing = await store.getRoom(code);
        if (existing && !secretsEqual(secret, existing.hostSecret)) {
          return sendJson(res, 403, { ok: false, error: 'Forbidden' });
        }

        const maxPlayers = clampInt(body.maxPlayers, 2, 6, existing?.maxPlayers || 2);
        const players = clampInt(body.players, 1, 6, existing?.players || 1);
        if (players >= maxPlayers) {
          await store.deleteRoom(code);
          return sendJson(res, 200, { ok: true, listed: false, reason: 'full' });
        }

        const record = {
          code,
          hostSecret: existing ? existing.hostSecret : secret,
          hostName: sanitizeText(body.hostName || body.callsign, 20, existing?.hostName || 'Commander'),
          players,
          maxPlayers,
          mapId: sanitizeText(body.mapId, 32, existing?.mapId || 'rustbasin'),
          mapName: sanitizeText(body.mapName, 40, existing?.mapName || 'Rustbasin Gulch'),
          createdAt: existing?.createdAt || Date.now(),
        };
        await store.putRoom(record, ttlSec);
        return sendJson(res, 200, {
          ok: true,
          listed: true,
          room: sanitizePublicRoom(record),
        });
      }

      if (action === 'close') {
        const code = normalizeRoomCode(body.roomCode);
        const secret = String(body.hostSecret || '');
        if (!ROOM_CODE_RE.test(code) || !HOST_SECRET_RE.test(secret)) {
          return sendJson(res, 400, { ok: false, error: 'Invalid roomCode or hostSecret' });
        }
        const existing = await store.getRoom(code);
        if (existing && !secretsEqual(secret, existing.hostSecret)) {
          return sendJson(res, 403, { ok: false, error: 'Forbidden' });
        }
        await store.deleteRoom(code);
        return sendJson(res, 200, { ok: true, listed: false });
      }

      return sendJson(res, 400, { ok: false, error: `Unknown action: ${action}` });
    } catch (err) {
      return sendJson(res, 500, { ok: false, error: err?.message || 'Matchmaker error' });
    }
  };
}

const defaultHandler = createMatchmakerHandler();
defaultHandler.createMatchmakerHandler = createMatchmakerHandler;
defaultHandler.createMemoryStore = createMemoryStore;
defaultHandler.createUpstashStore = createUpstashStore;

module.exports = defaultHandler;
