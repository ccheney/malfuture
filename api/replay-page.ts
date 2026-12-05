import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  REPLAY_ID_RE,
  type ReplayMeta,
  type ReplayStore,
  coerceReplayMeta,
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

function renderNotFoundHtml(
  baseUrl: string,
  heading = 'Replay Not Found',
  message = 'This match replay has expired or does not exist.'
): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(heading)} — MALFUTURE</title>
  <meta name="robots" content="noindex">
</head>
<body style="margin:0;background:#060b12;color:#dce4ee;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;">
  <main style="max-width:460px;padding:28px;border:1px solid rgba(44,246,255,0.4);border-radius:8px;background:#0b1320;text-align:center;">
    <h1 style="margin:0 0 8px;color:#fff;font-size:22px;">${escapeHtml(heading)}</h1>
    <p style="margin:0 0 18px;color:#8fa6bf;font-size:14px;">${escapeHtml(message)}</p>
    <a href="${escapeHtml(baseUrl)}/" style="display:inline-block;padding:10px 18px;background:#2cf6ff;color:#051018;font-weight:800;text-decoration:none;border-radius:4px;">PLAY MALFUTURE</a>
  </main>
</body>
</html>`;
}

function renderUnavailableHtml(baseUrl: string): string {
  return renderNotFoundHtml(
    baseUrl,
    'Replay Unavailable',
    'Replay hosting is unavailable right now. Please try the link again later.'
  );
}

/**
 * One body for every client, so a shared cache never hands a crawler's copy to a browser or
 * the reverse. Crawlers read the Open Graph tags and do not run script; browsers run the
 * script and go to the game. There is no meta refresh, which some crawlers would follow.
 */
function renderReplayHtml(meta: ReplayMeta, baseUrl: string): string {
  const cleanUrl = `${baseUrl}/r/${encodeURIComponent(meta.id)}`;
  const watchPath = `/?replay=${encodeURIComponent(meta.id)}`;
  const ogImageUrl = `${baseUrl}/api/replay-og?id=${encodeURIComponent(meta.id)}`;
  const playersDesc = meta.teams.map((t) => `${t.name} (${t.faction})`).join(' vs ');
  const description = `${playersDesc} on ${meta.mapName} (${formatDuration(meta.durationSec)}). Watch full 20 Hz match telemetry in AoE4-style Observer Mode.`;
  const title = `${meta.title} — MALFUTURE Observer Replay`;

  // JSON.stringify output is safe inside <script> once `<` is escaped (no `</script>` break-out).
  const redirectScript = `<script>window.location.replace(${JSON.stringify(watchPath).replace(/</g, '\\u003c')});</script>`;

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
  ${redirectScript}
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

  const sendHtml = (res: ReplayPageResponse, statusCode: number, html: string) => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    // Only a found replay may be cached; every error answer is no-store.
    res.setHeader('Cache-Control', statusCode === 200 ? 'public, max-age=300, s-maxage=300' : 'no-store');
    res.end(html);
  };

  return async function replayPageHandler(req: ReplayPageRequest, res: ReplayPageResponse): Promise<void> {
    const id = getParam(req, 'id').trim();
    if (!REPLAY_ID_RE.test(id)) {
      sendHtml(res, 404, renderNotFoundHtml(baseUrl));
      return;
    }

    const store = resolveStore();
    if (!store) {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl));
      return;
    }

    let meta: ReplayMeta | null;
    try {
      meta = coerceReplayMeta(await store.getMeta(id));
    } catch {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl));
      return;
    }
    if (!meta) {
      sendHtml(res, 404, renderNotFoundHtml(baseUrl));
      return;
    }

    let html: string;
    try {
      html = renderReplayHtml(meta, baseUrl);
    } catch {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl));
      return;
    }
    sendHtml(res, 200, html);
  };
}

const defaultHandler = createReplayPageHandler();
export default defaultHandler;
