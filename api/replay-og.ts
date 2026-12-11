import type { IncomingMessage, ServerResponse } from 'node:http';
import { getQueryParam } from './_http.js';
import { renderReplayCardPng, renderReplayCardSvg } from './_pngCard.js';
import { resolveRequestLocale } from '../src/i18n/negotiate.js';
import type { SupportedLocale } from '../src/i18n/types.js';
import {
  REPLAY_ID_RE,
  type ReplayMeta,
  type ReplayStore,
  coerceReplayMeta,
  createReplayStoreResolver,
} from './_replayStore.js';

export interface ReplayOgRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

export type ReplayOgResponse = ServerResponse;

export interface ReplayOgHandlerOptions {
  store?: ReplayStore | null;
}

export function createReplayOgHandler(opts: ReplayOgHandlerOptions = {}) {
  const resolveStore = createReplayStoreResolver(opts.store);

  const sendError = (res: ReplayOgResponse, statusCode: number, text: string) => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'no-store');
    res.end(text);
  };

  return async function replayOgHandler(req: ReplayOgRequest, res: ReplayOgResponse): Promise<void> {
    const id = getQueryParam(req, 'id').trim();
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

    const format = getQueryParam(req, 'format').toLowerCase();
    const rawAcceptLang = req.headers?.['accept-language'];
    const acceptLang = Array.isArray(rawAcceptLang) ? rawAcceptLang[0] : rawAcceptLang;
    const rawLang = getQueryParam(req, 'lang');
    const resolvedLocale = resolveRequestLocale({
      url: rawLang ? `?lang=${encodeURIComponent(rawLang)}` : req.url || '',
      acceptLanguage: acceptLang || '',
    });
    const locale: SupportedLocale = resolvedLocale === 'qps' ? 'en' : resolvedLocale;
    let body: string | Buffer | Uint8Array;
    let contentType: string;
    try {
      if (format === 'svg') {
        body = renderReplayCardSvg(meta, locale);
        contentType = 'image/svg+xml; charset=utf-8';
      } else {
        body = renderReplayCardPng(meta, locale);
        contentType = 'image/png';
      }
    } catch {
      sendError(res, 503, 'Replay card unavailable');
      return;
    }
    res.statusCode = 200;
    res.setHeader('Cache-Control', 'public, max-age=86400, s-maxage=86400');
    res.setHeader('Vary', 'Accept-Language');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
    res.setHeader('Content-Type', contentType);
    res.end(body);
  };
}

const defaultHandler = createReplayOgHandler();
export default defaultHandler;
