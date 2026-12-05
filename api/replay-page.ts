import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  REPLAY_ID_RE,
  type ReplayMeta,
  type ReplayStore,
  createUpstashStore,
  resolveUpstashEnv,
} from './_replayStore.js';

export interface ReplayPageRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

export type ReplayPageResponse = ServerResponse;

export interface ReplayPageHandlerOptions {
  store?: ReplayStore | null;
  baseUrl?: string;
}

const CRAWLER_UA_RE =
  /Twitterbot|facebookexternalhit|Facebot|Discordbot|Slackbot|LinkedInBot|WhatsApp|TelegramBot|Applebot|Googlebot|bingbot|Embedly|Iframely|vkShare|Pinterest/i;

function getParam(req: ReplayPageRequest, key: string): string {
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

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec || 0));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

function renderNotFoundHtml(baseUrl: string): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Replay Not Found — MALFUTURE</title>
  <meta name="robots" content="noindex">
</head>
<body style="margin:0;background:#060b12;color:#dce4ee;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;">
  <main style="max-width:460px;padding:28px;border:1px solid rgba(44,246,255,0.4);border-radius:8px;background:#0b1320;text-align:center;">
    <h1 style="margin:0 0 8px;color:#fff;font-size:22px;">Replay Not Found</h1>
    <p style="margin:0 0 18px;color:#8fa6bf;font-size:14px;">This match replay has expired or does not exist.</p>
    <a href="${escapeHtml(baseUrl)}/" style="display:inline-block;padding:10px 18px;background:#2cf6ff;color:#051018;font-weight:800;text-decoration:none;border-radius:4px;">PLAY MALFUTURE</a>
  </main>
</body>
</html>`;
}

function renderReplayHtml(meta: ReplayMeta, baseUrl: string, isCrawler: boolean): string {
  const cleanUrl = `${baseUrl}/r/${encodeURIComponent(meta.id)}`;
  const watchPath = `/?replay=${encodeURIComponent(meta.id)}`;
  const ogImageUrl = `${baseUrl}/api/replay-og?id=${encodeURIComponent(meta.id)}`;
  const playersDesc = meta.teams.map((t) => `${t.name} (${t.faction})`).join(' vs ');
  const description = `${playersDesc} on ${meta.mapName} (${formatDuration(meta.durationSec)}). Watch full 20 Hz match telemetry in AoE4-style Observer Mode.`;
  const title = `${meta.title} — MALFUTURE Observer Replay`;

  const redirectTags = isCrawler
    ? ''
    : `<meta http-equiv="refresh" content="0;url=${escapeHtml(watchPath)}">
  <script>window.location.replace(${JSON.stringify(watchPath)});</script>`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:site_name" content="MALFUTURE: Neon Monolith">
  <meta property="og:type" content="website">
  <meta property="og:url" content="${escapeHtml(cleanUrl)}">
  <meta property="og:title" content="${escapeHtml(meta.title)}">
  <meta property="og:description" content="${escapeHtml(description)}">
  <meta property="og:image" content="${escapeHtml(ogImageUrl)}">
  <meta property="og:image:width" content="1200">
  <meta property="og:image:height" content="630">
  <meta name="twitter:card" content="summary_large_image">
  <meta name="twitter:title" content="${escapeHtml(meta.title)}">
  <meta name="twitter:description" content="${escapeHtml(description)}">
  <meta name="twitter:image" content="${escapeHtml(ogImageUrl)}">
  <link rel="canonical" href="${escapeHtml(cleanUrl)}">
  ${redirectTags}
</head>
<body style="margin:0;background:#060b12;color:#dce4ee;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;">
  <main style="max-width:520px;padding:28px;border:1px solid rgba(44,246,255,0.45);border-radius:8px;background:#0b1320;">
    <div style="font-family:monospace;font-size:11px;color:#2cf6ff;letter-spacing:0.12em;margin-bottom:8px;">MALFUTURE // OBSERVER REPLAY</div>
    <h1 style="margin:0 0 10px;color:#fff;font-size:22px;">${escapeHtml(meta.title)}</h1>
    <p style="margin:0 0 18px;color:#9cb4cd;font-size:14px;">${escapeHtml(description)}</p>
    <a href="${escapeHtml(watchPath)}" style="display:inline-block;padding:10px 18px;background:#2cf6ff;color:#051018;font-weight:800;text-decoration:none;border-radius:4px;">WATCH IN OBSERVER MODE</a>
  </main>
</body>
</html>`;
}

export function createReplayPageHandler(opts: ReplayPageHandlerOptions = {}) {
  let defaultStore: ReplayStore | null = opts.store || null;
  const baseUrl = String(opts.baseUrl || 'https://malfuture.com').replace(/\/+$/, '');

  function resolveStore(): ReplayStore | null {
    if (defaultStore) return defaultStore;
    const env = resolveUpstashEnv();
    if (!env) return null;
    defaultStore = createUpstashStore(env.url, env.token);
    return defaultStore;
  }

  return async function replayPageHandler(req: ReplayPageRequest, res: ReplayPageResponse): Promise<void> {
    const id = getParam(req, 'id').trim();
    const store = REPLAY_ID_RE.test(id) ? resolveStore() : null;

    if (!REPLAY_ID_RE.test(id)) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(renderNotFoundHtml(baseUrl));
      return;
    }

    if (!store) {
      res.statusCode = 503;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.end(renderNotFoundHtml(baseUrl));
      return;
    }

    const meta = await store.getMeta(id);
    if (!meta) {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.setHeader('Cache-Control', 'no-store');
      res.end(renderNotFoundHtml(baseUrl));
      return;
    }

    const uaHeader = req.headers?.['user-agent'];
    const ua = Array.isArray(uaHeader) ? uaHeader[0] || '' : uaHeader || '';
    const isCrawler = CRAWLER_UA_RE.test(ua);

    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300, s-maxage=300');
    res.end(renderReplayHtml(meta, baseUrl, isCrawler));
  };
}

const defaultHandler = createReplayPageHandler();
export default defaultHandler;
