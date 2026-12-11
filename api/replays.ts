import crypto from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { getQueryParam, handleOptionsPreflight, readStreamBuffer } from './_http.js';
import {
  DEFAULT_REPLAY_TTL_SEC,
  MAX_COMPRESSED_BYTES,
  MAX_DECOMPRESSED_BYTES,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_SEC,
  REPLAY_ID_RE,
  ReplayHttpError,
  type ReplayStore,
  createMemoryStore,
  createReplayStoreResolver,
  createUpstashStore,
  extractReplayMeta,
  gunzipWithLimit,
  sanitizeMetaText,
  validateReplayV2Payload,
} from './_replayStore.js';

export interface ReplaysRequest extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

export type ReplaysResponse = ServerResponse;

export interface ReplaysHandlerOptions {
  store?: ReplayStore | null;
  adminToken?: string;
  now?: () => number;
  rateLimitMax?: number;
  baseUrl?: string;
}

export type ReplaysHandler = ((req: ReplaysRequest, res: ReplaysResponse) => Promise<void>) & {
  createMemoryStore?: typeof createMemoryStore;
  createUpstashStore?: typeof createUpstashStore;
};

function sendJson(res: ReplaysResponse, statusCode: number, payload: Record<string, unknown>): void {
  res.statusCode = statusCode;
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

/**
 * Rate-limit key for an address. IPv6 clients usually hold a whole /64, so key on that
 * prefix; IPv4 (including IPv4-mapped IPv6) keys on the full address.
 */
export function rateLimitKeyForIp(rawIp: string): string {
  let ip = String(rawIp || '')
    .trim()
    .toLowerCase();
  if (ip.startsWith('[')) ip = ip.slice(1, ip.indexOf(']') > 0 ? ip.indexOf(']') : undefined);
  const zone = ip.indexOf('%');
  if (zone >= 0) ip = ip.slice(0, zone);
  if (!ip.includes(':')) return ip.slice(0, 64) || 'unknown';
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(ip);
  if (mapped) return mapped[1];
  const halves = ip.split('::');
  if (halves.length > 2) return ip.slice(0, 64);
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const groups =
    halves.length === 2 ? [...head, ...new Array(Math.max(0, 8 - head.length - tail.length)).fill('0'), ...tail] : head;
  if (groups.length !== 8 || groups.some((g) => !/^[0-9a-f]{1,4}$/.test(g))) return ip.slice(0, 64);
  return `${groups
    .slice(0, 4)
    .map((g) => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}

/**
 * Client address for rate limiting. On Vercel the platform sets `x-real-ip` and
 * `x-vercel-forwarded-for` itself; the first `x-forwarded-for` hop can be supplied by the
 * client, so it is only a fallback.
 */
function getClientIp(req: ReplaysRequest): string {
  for (const name of ['x-vercel-forwarded-for', 'x-real-ip', 'x-forwarded-for']) {
    const v = req.headers?.[name];
    const raw = Array.isArray(v) ? v[0] : v;
    const first = typeof raw === 'string' ? raw.split(',')[0].trim() : '';
    if (first) return first.slice(0, 64);
  }
  return String(req.socket?.remoteAddress || 'unknown').slice(0, 64);
}

function getHeaderString(req: ReplaysRequest, name: string): string {
  const v = req.headers?.[name];
  if (Array.isArray(v)) return String(v[0] || '');
  return typeof v === 'string' ? v : '';
}

function tokensEqual(a: string, b: string): boolean {
  if (!a || !b) return false;
  // Hash both sides so the buffers always have equal length, whatever the input encoding.
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

async function readPostPayload(req: ReplaysRequest): Promise<{
  gzipBuf: Buffer;
  title?: string;
  permanent?: boolean;
  slug?: string;
}> {
  const titleHeader = getHeaderString(req, 'x-replay-title');
  const permHeader = getHeaderString(req, 'x-replay-permanent');
  const slugHeader = getHeaderString(req, 'x-replay-slug');

  // On the platform's parsed-body path, reading `req.body` parses it, and malformed JSON throws
  // there rather than in this handler.
  let body: unknown;
  try {
    body = req.body;
  } catch {
    throw new ReplayHttpError('Malformed JSON body', 400, 'INVALID_JSON');
  }
  const buildUploadResult = (gzipBuf: Buffer, overrides?: { title?: unknown; permanent?: unknown; slug?: unknown }) => {
    if (gzipBuf.length > MAX_COMPRESSED_BYTES) {
      throw new ReplayHttpError('Replay exceeds 512 KB compressed limit', 413, 'PAYLOAD_TOO_LARGE');
    }
    return {
      gzipBuf,
      title: typeof overrides?.title === 'string' ? overrides.title : titleHeader || undefined,
      permanent: overrides?.permanent === true || permHeader === '1' || permHeader === 'true',
      slug: typeof overrides?.slug === 'string' ? overrides.slug : slugHeader || undefined,
    };
  };

  const parseJsonUpload = (rawText: string, missingBlobErr: ReplayHttpError) => {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      throw new ReplayHttpError('Malformed JSON body', 400, 'INVALID_JSON');
    }
    if (!parsed || typeof parsed !== 'object' || typeof parsed.blob !== 'string' || !parsed.blob) {
      throw missingBlobErr;
    }
    return buildUploadResult(Buffer.from(parsed.blob, 'base64'), parsed);
  };

  if (body !== undefined && body !== null) {
    if (Buffer.isBuffer(body)) {
      return buildUploadResult(body);
    }
    if (body instanceof Uint8Array) {
      return buildUploadResult(Buffer.from(body.buffer, body.byteOffset, body.byteLength));
    }
    if (typeof body === 'object' && !Array.isArray(body)) {
      const obj = body as Record<string, unknown>;
      if (typeof obj.blob !== 'string' || !obj.blob) {
        throw new ReplayHttpError('Missing base64 blob field', 400, 'MISSING_BLOB');
      }
      return buildUploadResult(Buffer.from(obj.blob, 'base64'), obj);
    }
    if (typeof body === 'string') {
      return parseJsonUpload(body, new ReplayHttpError('Invalid JSON upload payload', 400, 'INVALID_BODY'));
    }
  }

  // Stream raw request bytes (limit slightly higher than 512 KB if JSON base64 wrapper)
  const ct = getHeaderString(req, 'content-type').toLowerCase();
  const isJson = ct.includes('application/json');
  const maxRawStream = isJson ? Math.ceil(MAX_COMPRESSED_BYTES * 1.45) + 4096 : MAX_COMPRESSED_BYTES;
  const rawBuf = await readStreamBuffer(
    req,
    maxRawStream,
    () => new ReplayHttpError('Replay exceeds 512 KB compressed limit', 413, 'PAYLOAD_TOO_LARGE')
  );
  if (rawBuf.length === 0) {
    throw new ReplayHttpError('Empty request body', 400, 'EMPTY_BODY');
  }

  if (isJson || rawBuf[0] === 0x7b) {
    return parseJsonUpload(
      rawBuf.toString('utf8'),
      new ReplayHttpError('Missing base64 blob field', 400, 'MISSING_BLOB')
    );
  }

  return buildUploadResult(rawBuf);
}

function generateReplayId(): string {
  return crypto
    .randomBytes(8)
    .toString('base64url')
    .replace(/[^a-zA-Z0-9_-]/g, 'x')
    .slice(0, 10);
}

export function createReplaysHandler(opts: ReplaysHandlerOptions = {}): ReplaysHandler {
  const now = opts.now || Date.now;
  const rateLimitMax = opts.rateLimitMax ?? RATE_LIMIT_MAX;
  const baseUrl = String(opts.baseUrl || 'https://malfuture.com').replace(/\/+$/, '');
  const resolveStore = createReplayStoreResolver(opts.store);

  const handler: ReplaysHandler = async function replaysHandler(req, res): Promise<void> {
    if (handleOptionsPreflight(req, res)) return;
    const method = String(req.method || 'GET').toUpperCase();

    const store = resolveStore();
    if (!store) {
      sendJson(res, 503, { ok: false, error: 'Replay hosting not configured', code: 'REPLAY_HOSTING_NOT_CONFIGURED' });
      return;
    }

    // A store that cannot be reached is an outage (503), not a fault in this service.
    const fromStore = async <T>(read: () => Promise<T>): Promise<T> => {
      try {
        return await read();
      } catch {
        throw new ReplayHttpError('Replay hosting is unavailable right now', 503, 'STORE_UNAVAILABLE');
      }
    };

    try {
      if (method === 'GET') {
        const id = getQueryParam(req, 'id').trim();
        if (!REPLAY_ID_RE.test(id)) {
          sendJson(res, 400, { ok: false, error: 'Invalid replay id', code: 'INVALID_REPLAY_ID' });
          return;
        }
        const wantMeta = getQueryParam(req, 'meta') === '1' || getQueryParam(req, 'meta') === 'true';
        if (wantMeta) {
          const meta = await fromStore(() => store.getMeta(id));
          if (!meta) {
            sendJson(res, 404, { ok: false, error: 'Replay not found or expired', code: 'REPLAY_NOT_FOUND' });
            return;
          }
          sendJson(res, 200, { ok: true, meta });
          return;
        }

        const blobB64 = await fromStore(() => store.getBlob(id));
        if (!blobB64) {
          sendJson(res, 404, { ok: false, error: 'Replay not found or expired', code: 'REPLAY_NOT_FOUND' });
          return;
        }
        const buf = Buffer.from(blobB64, 'base64');
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/gzip');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('Content-Security-Policy', "default-src 'none'");
        res.setHeader('Content-Disposition', `attachment; filename="malfuture-${id}.malfreplay"`);
        // Not immutable: a shared replay expires after 90 days, and its id may be issued again.
        res.setHeader('Cache-Control', 'public, max-age=3600, s-maxage=86400');
        res.end(buf);
        return;
      }

      if (method === 'POST') {
        const payload = await readPostPayload(req);
        if (payload.gzipBuf.length === 0) {
          throw new ReplayHttpError('Empty replay payload', 400, 'EMPTY_BODY');
        }
        if (payload.gzipBuf.length > MAX_COMPRESSED_BYTES) {
          throw new ReplayHttpError('Replay exceeds 512 KB compressed limit', 413, 'PAYLOAD_TOO_LARGE');
        }

        // Rate limit check per IP before decompression/storage. A store failure refuses the
        // upload (503) rather than letting it through unlimited.
        let rl: { allowed: boolean; count: number };
        try {
          rl = await store.checkRateLimit(rateLimitKeyForIp(getClientIp(req)), rateLimitMax, RATE_LIMIT_WINDOW_SEC);
        } catch {
          throw new ReplayHttpError('Replay hosting is unavailable right now', 503, 'STORE_UNAVAILABLE');
        }
        if (!rl.allowed) {
          throw new ReplayHttpError('Upload rate limit exceeded — please try again later', 429, 'RATE_LIMITED');
        }

        // Verify admin authorization if permanent flag or custom vanity slug requested
        const expectedAdmin = opts.adminToken ?? process.env.REPLAY_ADMIN_TOKEN ?? '';
        const authHeader = getHeaderString(req, 'authorization');
        const bearerToken = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
        const providedAdmin = bearerToken || getHeaderString(req, 'x-replay-admin-token');
        const isAdmin = Boolean(expectedAdmin && providedAdmin && tokensEqual(providedAdmin, expectedAdmin));

        const wantPermanent = Boolean(payload.permanent);
        const wantSlug = payload.slug ? sanitizeMetaText(payload.slug, 40, '') : '';
        if ((wantPermanent || wantSlug) && !isAdmin) {
          throw new ReplayHttpError('Admin token required for permanent storage or vanity slugs', 403, 'FORBIDDEN');
        }
        if (wantSlug && !REPLAY_ID_RE.test(wantSlug)) {
          throw new ReplayHttpError('Invalid vanity slug (3–40 alphanumeric, - or _ characters)', 400, 'INVALID_SLUG');
        }

        // Decompress with strict ceiling to defeat gzip bombs & validate Replay v2 schema
        const decompressed = await gunzipWithLimit(payload.gzipBuf, MAX_DECOMPRESSED_BYTES);
        let parsedJson: unknown;
        try {
          parsedJson = JSON.parse(decompressed.toString('utf8'));
        } catch {
          throw new ReplayHttpError('Decompressed replay is not valid JSON', 400, 'INVALID_JSON');
        }
        const validReplay = validateReplayV2Payload(parsedJson);

        let id = wantSlug;
        if (id) {
          if (await fromStore(() => store.exists(id))) {
            throw new ReplayHttpError('Requested vanity slug already exists', 409, 'SLUG_CONFLICT');
          }
        } else {
          for (let attempt = 0; attempt < 6; attempt++) {
            const candidate = generateReplayId();
            if (!(await fromStore(() => store.exists(candidate)))) {
              id = candidate;
              break;
            }
          }
          if (!id) {
            throw new ReplayHttpError('Could not allocate replay ID', 503, 'ID_ALLOC_FAILED');
          }
        }

        const ttlSec = wantPermanent ? null : DEFAULT_REPLAY_TTL_SEC;
        const meta = extractReplayMeta(id, validReplay, payload.gzipBuf.length, {
          titleOverride: payload.title,
          createdAt: now(),
          ttlSec,
        });

        try {
          await store.putReplay(id, meta, payload.gzipBuf.toString('base64'), ttlSec);
        } catch {
          throw new ReplayHttpError('Replay could not be stored — please try again later', 503, 'STORE_UNAVAILABLE');
        }

        sendJson(res, 201, {
          ok: true,
          id,
          url: `${baseUrl}/r/${id}`,
          expiresAt: meta.expiresAt,
          meta,
        });
        return;
      }

      sendJson(res, 405, { ok: false, error: 'Method not allowed', code: 'METHOD_NOT_ALLOWED' });
    } catch (err) {
      if (err instanceof ReplayHttpError) {
        sendJson(res, err.statusCode, { ok: false, error: err.message, code: err.code });
        return;
      }
      sendJson(res, 500, { ok: false, error: 'Replay service error', code: 'REPLAY_SERVICE_ERROR' });
    }
  };

  handler.createMemoryStore = createMemoryStore;
  handler.createUpstashStore = createUpstashStore;
  return handler;
}

const defaultHandler = createReplaysHandler();
export default defaultHandler;
