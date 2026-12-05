import { createGunzip } from 'node:zlib';

export const DEFAULT_REPLAY_TTL_SEC = 7_776_000; // 90 days
export const MAX_COMPRESSED_BYTES = 512 * 1024; // 512 KB
export const MAX_DECOMPRESSED_BYTES = 4 * 1024 * 1024; // 4 MB
export const RATE_LIMIT_MAX = 20;
export const RATE_LIMIT_WINDOW_SEC = 3600;
export const REPLAY_ID_RE = /^[a-zA-Z0-9_-]{3,40}$/;
export const MIN_REPLAY_TEAMS = 2;
export const MAX_REPLAY_TEAMS = 6;
export const MAX_REPLAY_COMMANDS = 200_000;

export interface ReplayMetaTeam {
  id: number;
  name: string;
  faction: string;
  allianceTeam: number;
  colorIndex: number;
  isHuman: boolean;
  isWinner?: boolean;
}

export interface ReplayMeta {
  id: string;
  title: string;
  mapId: string;
  mapName: string;
  simVersion: string;
  durationSec: number;
  totalTicks: number;
  winner: number | null;
  victoryReason: string | null;
  teams: ReplayMetaTeam[];
  compressedBytes: number;
  createdAt: number;
  expiresAt: number | null;
  permanent: boolean;
}

export interface ReplayStore {
  putReplay: (id: string, meta: ReplayMeta, blobBase64: string, ttlSec: number | null) => Promise<void>;
  getMeta: (id: string) => Promise<ReplayMeta | null>;
  getBlob: (id: string) => Promise<string | null>;
  exists: (id: string) => Promise<boolean>;
  checkRateLimit: (ip: string, maxRequests: number, windowSec: number) => Promise<{ allowed: boolean; count: number }>;
}

export class ReplayHttpError extends Error {
  statusCode: number;
  code: string;

  constructor(message: string, statusCode = 400, code = 'BAD_REQUEST') {
    super(message);
    this.name = 'ReplayHttpError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

const META_PREFIX = 'rp:meta:';
const BLOB_PREFIX = 'rp:blob:';
const RL_PREFIX = 'rp:rl:';

const MAP_NAME_LOOKUP: Readonly<Record<string, string>> = {
  rustbasin: 'Rustbasin Gulch',
  cinder_ridge: 'Cinder Ridge',
  monolith_gate: 'Monolith Gate',
  vitrix_spires: 'Vitrix Spires',
  glass_trench: 'Glass Trench',
  ashen_causeway: 'Ashen Causeway',
  neon_crossroads: 'Neon Crossroads',
  slag_foundry: 'Slag Foundry',
  shattered_causeway: 'Shattered Causeway',
  orbital_graveyard: 'Orbital Graveyard',
  blackout_sector: 'Blackout Sector',
  quadrant_megaplex: 'Quadrant Megaplex',
  procedural: 'Procedural Sector',
};

/**
 * Own-property lookup on a constant table. A user string such as `constructor`,
 * `__proto__` or `toString` must not resolve to an Object.prototype member.
 */
export function lookupOwn(table: Readonly<Record<string, string>>, key: unknown): string | undefined {
  if (typeof key !== 'string' || !Object.hasOwn(table, key)) return undefined;
  const v = table[key];
  return typeof v === 'string' ? v : undefined;
}

// C0/C1 controls plus the bidirectional embedding, override and isolate marks.
// oxlint-disable-next-line no-control-regex -- matching control characters is the point
const CONTROL_AND_BIDI_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;

export function sanitizeMetaText(raw: unknown, maxLen: number, fallback = ''): string {
  const s = String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(CONTROL_AND_BIDI_RE, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return s || fallback;
}

/**
 * Coerce a stored meta record into the shape the share page and card expect, so a record
 * written by an older build, or edited by hand, cannot make either of them throw.
 */
export function coerceReplayMeta(raw: unknown): ReplayMeta | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const m = raw as Record<string, unknown>;
  const id = typeof m.id === 'string' ? m.id : '';
  if (!REPLAY_ID_RE.test(id)) return null;
  const mapId = sanitizeMetaText(typeof m.mapId === 'string' ? m.mapId : '', 40, 'rustbasin');
  const finiteOr = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
  const teams = (Array.isArray(m.teams) ? m.teams : []).slice(0, MAX_REPLAY_TEAMS).map((rt, idx) => {
    const t = (rt && typeof rt === 'object' ? rt : {}) as Record<string, unknown>;
    const tid = Number.isInteger(t.id) ? (t.id as number) : idx;
    return {
      id: tid,
      name: sanitizeMetaText(typeof t.name === 'string' ? t.name : '', 28, `Commander ${tid + 1}`),
      faction: sanitizeMetaText(typeof t.faction === 'string' ? t.faction : '', 24, 'ironbloom'),
      allianceTeam: Number.isInteger(t.allianceTeam) ? (t.allianceTeam as number) : tid + 1,
      colorIndex: Number.isInteger(t.colorIndex) ? (t.colorIndex as number) : tid,
      isHuman: Boolean(t.isHuman),
      ...(t.isWinner === true ? { isWinner: true } : {}),
    };
  });
  return {
    id,
    title: sanitizeMetaText(typeof m.title === 'string' ? m.title : '', 80, 'MALFUTURE Replay'),
    mapId,
    mapName: sanitizeMetaText(
      typeof m.mapName === 'string' ? m.mapName : lookupOwn(MAP_NAME_LOOKUP, mapId) || mapId,
      40,
      mapId
    ),
    simVersion: sanitizeMetaText(typeof m.simVersion === 'string' ? m.simVersion : '', 32, '2.1.0'),
    durationSec: Math.max(0, finiteOr(m.durationSec, 0)),
    totalTicks: Math.max(0, finiteOr(m.totalTicks, 0)),
    winner: Number.isInteger(m.winner) ? (m.winner as number) : null,
    victoryReason: typeof m.victoryReason === 'string' ? sanitizeMetaText(m.victoryReason, 64) : null,
    teams,
    compressedBytes: Math.max(0, finiteOr(m.compressedBytes, 0)),
    createdAt: finiteOr(m.createdAt, 0),
    expiresAt: typeof m.expiresAt === 'number' && Number.isFinite(m.expiresAt) ? m.expiresAt : null,
    permanent: m.permanent === true,
  };
}

export function resolveUpstashEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  if (!url || !token) return null;
  return { url, token };
}

export function createMemoryStore(nowFn: () => number = Date.now): ReplayStore {
  const metas = new Map<string, { meta: ReplayMeta; expiresAt: number | null }>();
  const blobs = new Map<string, { blob: string; expiresAt: number | null }>();
  const rateLimits = new Map<string, { count: number; expiresAt: number }>();

  function purgeExpired(id?: string): void {
    const now = nowFn();
    if (id !== undefined) {
      const m = metas.get(id);
      if (m && m.expiresAt !== null && now >= m.expiresAt) metas.delete(id);
      const b = blobs.get(id);
      if (b && b.expiresAt !== null && now >= b.expiresAt) blobs.delete(id);
      return;
    }
    for (const [k, v] of metas.entries()) {
      if (v.expiresAt !== null && now >= v.expiresAt) metas.delete(k);
    }
    for (const [k, v] of blobs.entries()) {
      if (v.expiresAt !== null && now >= v.expiresAt) blobs.delete(k);
    }
    for (const [k, v] of rateLimits.entries()) {
      if (now >= v.expiresAt) rateLimits.delete(k);
    }
  }

  return {
    async putReplay(id: string, meta: ReplayMeta, blobBase64: string, ttlSec: number | null): Promise<void> {
      const expiresAt = ttlSec === null ? null : nowFn() + Math.max(1, ttlSec) * 1000;
      metas.set(id, { meta: structuredClone(meta), expiresAt });
      blobs.set(id, { blob: blobBase64, expiresAt });
    },
    async getMeta(id: string): Promise<ReplayMeta | null> {
      purgeExpired(id);
      const entry = metas.get(id);
      return entry ? structuredClone(entry.meta) : null;
    },
    async getBlob(id: string): Promise<string | null> {
      purgeExpired(id);
      const entry = blobs.get(id);
      return entry ? entry.blob : null;
    },
    async exists(id: string): Promise<boolean> {
      purgeExpired(id);
      return metas.has(id);
    },
    async checkRateLimit(
      ip: string,
      maxRequests: number,
      windowSec: number
    ): Promise<{ allowed: boolean; count: number }> {
      purgeExpired();
      const now = nowFn();
      const entry = rateLimits.get(ip);
      if (!entry) {
        rateLimits.set(ip, { count: 1, expiresAt: now + Math.max(1, windowSec) * 1000 });
        return { allowed: true, count: 1 };
      }
      entry.count += 1;
      return { allowed: entry.count <= maxRequests, count: entry.count };
    },
  };
}

export function createUpstashStore(url: string, token: string): ReplayStore {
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
    // Upstash answers a pipeline with one `{ result }` or `{ error }` item per command,
    // in order, and with HTTP 200 even when a command failed. Any error fails the call.
    const results = (await resp.json()) as unknown;
    if (!Array.isArray(results) || results.length !== commands.length) {
      throw new Error('Upstash pipeline returned an unexpected response');
    }
    return results.map((r, i) => {
      if (!r || typeof r !== 'object') {
        throw new Error(`Upstash pipeline item ${i} is malformed`);
      }
      const item = r as { result?: unknown; error?: unknown };
      if (item.error !== undefined && item.error !== null) {
        throw new Error(`Upstash pipeline error: ${String(item.error)}`);
      }
      return item.result;
    });
  }

  return {
    async putReplay(id: string, meta: ReplayMeta, blobBase64: string, ttlSec: number | null): Promise<void> {
      const metaCmd: unknown[] = ['SET', `${META_PREFIX}${id}`, JSON.stringify(meta)];
      const blobCmd: unknown[] = ['SET', `${BLOB_PREFIX}${id}`, blobBase64];
      if (ttlSec !== null) {
        const ttl = Math.max(1, Math.floor(ttlSec));
        metaCmd.push('EX', ttl);
        blobCmd.push('EX', ttl);
      }
      await redisPipeline([metaCmd, blobCmd]);
    },
    async getMeta(id: string): Promise<ReplayMeta | null> {
      const raw = await redisCmd(['GET', `${META_PREFIX}${id}`]);
      if (!raw) return null;
      try {
        return (typeof raw === 'string' ? JSON.parse(raw) : raw) as ReplayMeta;
      } catch {
        return null;
      }
    },
    async getBlob(id: string): Promise<string | null> {
      const raw = await redisCmd(['GET', `${BLOB_PREFIX}${id}`]);
      return typeof raw === 'string' && raw.length > 0 ? raw : null;
    },
    async exists(id: string): Promise<boolean> {
      const n = await redisCmd(['EXISTS', `${META_PREFIX}${id}`]);
      return Number(n) > 0;
    },
    async checkRateLimit(
      ip: string,
      maxRequests: number,
      windowSec: number
    ): Promise<{ allowed: boolean; count: number }> {
      const key = `${RL_PREFIX}${ip}`;
      const results = await redisPipeline([
        ['INCR', key],
        ['EXPIRE', key, Math.max(1, Math.floor(windowSec)), 'NX'],
      ]);
      const count = Number(results[0]);
      if (!Number.isFinite(count) || count < 1) {
        throw new Error('Upstash rate limit counter is not a number');
      }
      return { allowed: count <= maxRequests, count };
    },
  };
}

/**
 * Streaming gzip decompression with strict output cap to defeat gzip bombs.
 */
export async function gunzipWithLimit(compressed: Buffer, maxBytes = MAX_DECOMPRESSED_BYTES): Promise<Buffer> {
  if (compressed.length < 2 || compressed[0] !== 0x1f || compressed[1] !== 0x8b) {
    throw new ReplayHttpError('Replay payload must be valid gzipped .malfreplay binary data', 400, 'INVALID_GZIP');
  }

  return new Promise<Buffer>((resolve, reject) => {
    const gunzip = createGunzip();
    const chunks: Buffer[] = [];
    let total = 0;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      gunzip.destroy();
      reject(err);
    };

    gunzip.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > maxBytes) {
        fail(
          new ReplayHttpError(
            `Decompressed replay exceeds ${Math.round(maxBytes / (1024 * 1024))} MB limit`,
            413,
            'GZIP_BOMB'
          )
        );
        return;
      }
      chunks.push(chunk);
    });

    gunzip.on('end', () => {
      if (settled) return;
      settled = true;
      resolve(Buffer.concat(chunks, total));
    });

    gunzip.on('error', () => {
      fail(new ReplayHttpError('Corrupted or invalid gzipped replay stream', 400, 'CORRUPT_GZIP'));
    });

    gunzip.end(compressed);
  });
}

export function validateReplayV2Payload(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw new ReplayHttpError('Invalid .malfreplay JSON structure', 400, 'INVALID_SCHEMA');
  }
  const obj = raw as Record<string, unknown>;
  if (obj.format !== 'malfreplay') {
    throw new ReplayHttpError('Unsupported replay format (expected malfreplay)', 400, 'INVALID_FORMAT');
  }
  if (obj.v !== 2) {
    throw new ReplayHttpError('Only Replay Format v2 is accepted for hosting', 400, 'UNSUPPORTED_VERSION');
  }
  if (!obj.header || typeof obj.header !== 'object' || Array.isArray(obj.header)) {
    throw new ReplayHttpError('Missing replay header', 400, 'INVALID_HEADER');
  }
  const hdr = obj.header as Record<string, unknown>;
  if (!hdr.mapId || typeof hdr.mapId !== 'string') {
    throw new ReplayHttpError('Missing replay header.mapId', 400, 'INVALID_HEADER');
  }
  for (const key of ['title', 'simVersion'] as const) {
    if (hdr[key] !== undefined && hdr[key] !== null && typeof hdr[key] !== 'string') {
      throw new ReplayHttpError(`Replay header.${key} must be a string`, 400, 'INVALID_HEADER');
    }
  }
  if (!Array.isArray(hdr.teams) || hdr.teams.length < MIN_REPLAY_TEAMS || hdr.teams.length > MAX_REPLAY_TEAMS) {
    throw new ReplayHttpError(
      `Replay header.teams must list ${MIN_REPLAY_TEAMS} to ${MAX_REPLAY_TEAMS} teams`,
      400,
      'INVALID_TEAMS'
    );
  }
  for (let i = 0; i < hdr.teams.length; i++) {
    const t = hdr.teams[i] as unknown;
    if (!t || typeof t !== 'object' || Array.isArray(t)) {
      throw new ReplayHttpError(`Replay team ${i} must be an object`, 400, 'INVALID_TEAMS');
    }
    const team = t as Record<string, unknown>;
    for (const key of ['name', 'faction'] as const) {
      if (team[key] !== undefined && team[key] !== null && typeof team[key] !== 'string') {
        throw new ReplayHttpError(`Replay team ${i} ${key} must be a string`, 400, 'INVALID_TEAMS');
      }
    }
  }
  if (!Array.isArray(obj.commands)) {
    throw new ReplayHttpError('Missing replay commands array', 400, 'INVALID_COMMANDS');
  }
  if (obj.commands.length > MAX_REPLAY_COMMANDS) {
    throw new ReplayHttpError(`Replay exceeds ${MAX_REPLAY_COMMANDS} commands`, 413, 'TOO_MANY_COMMANDS');
  }
  return obj;
}

export function extractReplayMeta(
  id: string,
  parsed: Record<string, unknown>,
  compressedBytes: number,
  opts: { titleOverride?: string; createdAt?: number; ttlSec: number | null }
): ReplayMeta {
  const hdr = (parsed.header || {}) as Record<string, unknown>;
  const summary = (parsed.summary && typeof parsed.summary === 'object' ? parsed.summary : {}) as Record<
    string,
    unknown
  >;
  const tickRate =
    typeof parsed.tickRate === 'number' && Number.isFinite(parsed.tickRate) && parsed.tickRate > 0
      ? parsed.tickRate
      : 20;
  const totalTicks = Math.max(0, Math.floor(Number(parsed.totalTicks) || 0));
  const durationSec =
    typeof summary.durationSec === 'number' && Number.isFinite(summary.durationSec) && summary.durationSec >= 0
      ? Math.round(summary.durationSec)
      : Math.round(totalTicks / tickRate);

  const mapId = sanitizeMetaText(hdr.mapId, 40, 'rustbasin');
  const mapName = lookupOwn(MAP_NAME_LOOKUP, mapId) || sanitizeMetaText(mapId.replace(/_/g, ' '), 40, mapId);
  // `summary.winner` is the winning alliance id and `summary.winningTeams` lists its teams.
  const winner =
    Number.isInteger(summary.winner) && (summary.winner as number) >= 0 ? (summary.winner as number) : null;
  const rawTeams = Array.isArray(hdr.teams) ? hdr.teams : [];
  // Read like the client does: only ids of teams in the header count, and an empty list (older
  // recordings carry only `winner`) falls back to the teams of the winning alliance.
  const headerIds = new Set(
    rawTeams.map((rt, idx) => {
      const id = rt && typeof rt === 'object' ? (rt as Record<string, unknown>).id : undefined;
      return Number.isInteger(id) ? (id as number) : idx;
    })
  );
  const listed = Array.isArray(summary.winningTeams)
    ? (summary.winningTeams as unknown[]).filter((v): v is number => Number.isInteger(v) && headerIds.has(v as number))
    : [];
  const winningTeams = listed.length ? new Set(listed) : null;
  const teams: ReplayMetaTeam[] = rawTeams.slice(0, 6).map((rt, idx) => {
    const t = (rt && typeof rt === 'object' ? rt : {}) as Record<string, unknown>;
    const tid = Number.isInteger(t.id) ? (t.id as number) : idx;
    const allianceTeam = Number.isInteger(t.allianceTeam) ? (t.allianceTeam as number) : tid + 1;
    const isHuman = t.isHuman !== undefined ? Boolean(t.isHuman) : tid === 0;
    return {
      id: tid,
      name: sanitizeMetaText(t.name, 28, isHuman ? `Commander ${tid + 1}` : `AI Commander ${tid + 1}`),
      faction: sanitizeMetaText(t.faction, 24, 'ironbloom'),
      allianceTeam,
      colorIndex: Number.isInteger(t.colorIndex) ? (t.colorIndex as number) : tid,
      isHuman,
      ...(winner !== null && (winningTeams ? winningTeams.has(tid) : winner === allianceTeam)
        ? { isWinner: true }
        : {}),
    };
  });

  const defaultTitle =
    teams.length === 2
      ? `${teams[0].name} vs ${teams[1].name} — ${mapName}`
      : teams.length > 2
        ? `${teams[0].name}, ${teams[1].name} +${teams.length - 2} — ${mapName}`
        : `${mapName} Replay`;

  const title = sanitizeMetaText(opts.titleOverride || hdr.title, 80, defaultTitle);
  const createdAt = opts.createdAt ?? Date.now();
  const permanent = opts.ttlSec === null;
  const expiresAt = permanent ? null : createdAt + opts.ttlSec! * 1000;

  return {
    id,
    title,
    mapId,
    mapName,
    simVersion: sanitizeMetaText(hdr.simVersion, 32, '2.1.0'),
    durationSec,
    totalTicks,
    winner,
    victoryReason: typeof summary.victoryReason === 'string' ? sanitizeMetaText(summary.victoryReason, 64) : null,
    teams,
    compressedBytes,
    createdAt,
    expiresAt,
    permanent,
  };
}
