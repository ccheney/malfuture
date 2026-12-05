import type { IncomingMessage, ServerResponse } from 'node:http';
import { renderReplayCardPng, renderReplayCardSvg } from './_pngCard.js';
import { REPLAY_ID_RE, type ReplayStore, createUpstashStore, resolveUpstashEnv } from './_replayStore.js';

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

  return async function replayOgHandler(req: ReplayOgRequest, res: ReplayOgResponse): Promise<void> {
    const id = getParam(req, 'id').trim();
    if (!REPLAY_ID_RE.test(id)) {
      res.statusCode = 400;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Invalid replay id');
      return;
    }

    const store = resolveStore();
    if (!store) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Replay OG service unavailable');
      return;
    }

    const meta = await store.getMeta(id);
    if (!meta) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Replay not found');
      return;
    }

    const format = getParam(req, 'format').toLowerCase();
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');

    if (format === 'svg') {
      res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
      res.end(renderReplayCardSvg(meta));
      return;
    }

    const png = renderReplayCardPng(meta);
    res.setHeader('Content-Type', 'image/png');
    res.end(png);
  };
}

const defaultHandler = createReplayOgHandler();
export default defaultHandler;
