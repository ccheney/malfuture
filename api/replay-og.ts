import type { IncomingMessage, ServerResponse } from 'node:http';
import { renderReplayCardPng, renderReplayCardSvg } from './_pngCard.js';
import {
  REPLAY_ID_RE,
  type ReplayMeta,
  type ReplayStore,
  coerceReplayMeta,
  createUpstashStore,
  resolveUpstashEnv,
} from './_replayStore.js';

export interface ReplayOgRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

export type ReplayOgResponse = ServerResponse;

export interface ReplayOgHandlerOptions {
  store?: ReplayStore | null;
}

function getParam(req: ReplayOgRequest, key: string): string {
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

export function createReplayOgHandler(opts: ReplayOgHandlerOptions = {}) {
  let defaultStore: ReplayStore | null = opts.store || null;

  function resolveStore(): ReplayStore | null {
    if (defaultStore) return defaultStore;
    const env = resolveUpstashEnv();
    if (!env) return null;
    defaultStore = createUpstashStore(env.url, env.token);
    return defaultStore;
  }

  const sendError = (res: ReplayOgResponse, statusCode: number, text: string) => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.end(text);
  };

  return async function replayOgHandler(req: ReplayOgRequest, res: ReplayOgResponse): Promise<void> {
    const id = getParam(req, 'id').trim();
    if (!REPLAY_ID_RE.test(id)) {
      sendError(res, 400, 'Invalid replay id');
      return;
    }

    const store = resolveStore();
    if (!store) {
      sendError(res, 503, 'Replay card unavailable');
      return;
    }

    let meta: ReplayMeta | null;
    try {
      meta = coerceReplayMeta(await store.getMeta(id));
    } catch {
      sendError(res, 503, 'Replay card unavailable');
      return;
    }
    if (!meta) {
      sendError(res, 404, 'Replay not found');
      return;
    }

    const format = getParam(req, 'format').toLowerCase();
    let body: string | Buffer | Uint8Array;
    let contentType: string;
    try {
      if (format === 'svg') {
        body = renderReplayCardSvg(meta);
        contentType = 'image/svg+xml; charset=utf-8';
      } else {
        body = renderReplayCardPng(meta);
        contentType = 'image/png';
      }
    } catch {
      sendError(res, 503, 'Replay card unavailable');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Content-Type', contentType);
    res.end(body);
  };
}

const defaultHandler = createReplayOgHandler();
export default defaultHandler;
