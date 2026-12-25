import type { IncomingMessage, ServerResponse } from 'node:http';
import { formatClockMmSs } from '../src/ui/domUtils.js';

export interface ApiQueryRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

export function getQueryParam(req: ApiQueryRequest, key: string): string {
  const qVal = req.query?.[key];
  const direct = Array.isArray(qVal) ? qVal[0] : qVal;
  if (typeof direct === 'string') return direct;
  if (!req.url) return '';
  try {
    return new URL(req.url, 'http://localhost').searchParams.get(key) || '';
  } catch {
    return '';
  }
}

export function handleOptionsPreflight(req: IncomingMessage, res: ServerResponse): boolean {
  const method = String(req.method || 'GET').toUpperCase();
  if (method !== 'OPTIONS') return false;
  res.statusCode = 204;
  res.setHeader('Cache-Control', 'no-store');
  res.end();
  return true;
}

export async function readStreamBuffer(
  req: IncomingMessage,
  maxBytes: number,
  createTooLargeError: () => Error
): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += buf.length;
    if (total > maxBytes) {
      throw createTooLargeError();
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks, total);
}

export function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatReplayDuration(sec: number): string {
  return formatClockMmSs(sec);
}

export interface UpstashClient {
  redisCmd: (args: unknown[]) => Promise<unknown>;
  redisPipeline: (commands: unknown[][]) => Promise<unknown[]>;
  /** Like redisCmd, but commands asked for in the same turn travel in one request. */
  redisTogether: (args: unknown[]) => Promise<unknown>;
}

/** Longest wait for one store reply. Replay uploads send up to about 700 KB. */
export const UPSTASH_TIMEOUT_MS = 10_000;

export function createUpstashClient(
  url: string,
  token: string,
  opts: { pipelineErrorPrefix?: string; timeoutMs?: number } = {}
): UpstashClient {
  const baseUrl = String(url || '').replace(/\/+$/, '');
  const pipelineErrorPrefix = opts.pipelineErrorPrefix || 'Upstash pipeline error';
  const timeoutMs = opts.timeoutMs ?? UPSTASH_TIMEOUT_MS;
  const headers = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json',
  };

  async function redisCmd(args: unknown[]): Promise<unknown> {
    const resp = await fetch(baseUrl, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(timeoutMs),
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
      headers,
      body: JSON.stringify(commands),
      signal: AbortSignal.timeout(timeoutMs),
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
        throw new Error(`${pipelineErrorPrefix}: ${String(item.error)}`);
      }
      return item.result;
    });
  }

  let waiting: unknown[][] = [];
  let sent: Promise<unknown[]> | null = null;
  async function redisTogether(args: unknown[]): Promise<unknown> {
    const index = waiting.push(args) - 1;
    sent ??= Promise.resolve().then(async () => {
      const commands = waiting;
      waiting = [];
      sent = null;
      return commands.length > 1 ? redisPipeline(commands) : [await redisCmd(commands[0])];
    });
    return (await sent)[index];
  }

  return { redisCmd, redisPipeline, redisTogether };
}

export function resolveUpstashEnv(): { url: string; token: string } | null {
  const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || '';
  const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || '';
  if (!url || !token) return null;
  return { url, token };
}
