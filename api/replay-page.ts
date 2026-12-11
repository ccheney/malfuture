import type { IncomingMessage, ServerResponse } from 'node:http';
import { escapeHtml, formatReplayDuration, getQueryParam } from './_http.js';
import {
  REPLAY_ID_RE,
  type ReplayMeta,
  type ReplayStore,
  coerceReplayMeta,
  createReplayStoreResolver,
} from './_replayStore.js';
import { resolveRequestLocale } from '../src/i18n/negotiate.js';
import { OG_LOCALE_TAG, type SupportedLocale } from '../src/i18n/types.js';

export interface ReplayPageRequest extends IncomingMessage {
  query?: Record<string, string | string[] | undefined>;
}

export type ReplayPageResponse = ServerResponse;

export interface ReplayPageHandlerOptions {
  store?: ReplayStore | null;
  baseUrl?: string;
}

interface ReplayPageStrings {
  notFoundHeading: string;
  notFoundMsg: string;
  unavailableHeading: string;
  unavailableMsg: string;
  playCta: string;
  titleSuffix: string;
  siteName: string;
  kicker: string;
  watchCta: string;
  vs: string;
  descTemplate: string;
}

const REPLAY_PAGE_STRINGS: Readonly<Record<SupportedLocale, ReplayPageStrings>> = Object.freeze({
  en: {
    notFoundHeading: 'Replay Not Found',
    notFoundMsg: 'This match replay has expired or does not exist.',
    unavailableHeading: 'Replay Unavailable',
    unavailableMsg: 'Replay hosting is unavailable right now. Please try the link again later.',
    playCta: 'PLAY MALFUTURE',
    titleSuffix: 'MALFUTURE Observer Replay',
    siteName: 'MALFUTURE: Neon Monolith',
    kicker: 'MALFUTURE // OBSERVER REPLAY',
    watchCta: 'WATCH IN OBSERVER MODE',
    vs: ' vs ',
    descTemplate: '{players} on {map} ({duration}). Watch the full match in AoE4-style Observer Mode.',
  },
  'zh-CN': {
    notFoundHeading: '未找到回放',
    notFoundMsg: '该对局回放已过期或不存在。',
    unavailableHeading: '回放暂不可用',
    unavailableMsg: '回放托管服务当前不可用，请稍后重试。',
    playCta: '游玩 MALFUTURE',
    titleSuffix: 'MALFUTURE 观战回放',
    siteName: 'MALFUTURE：霓虹巨碑',
    kicker: 'MALFUTURE // 观战回放',
    watchCta: '进入观战模式',
    vs: ' 对阵 ',
    descTemplate: '{players} 于 {map} 激战（{duration}）。在观战模式中观看完整对局。',
  },
  ru: {
    notFoundHeading: 'Повтор не найден',
    notFoundMsg: 'Срок хранения этого повтора истёк или он не существует.',
    unavailableHeading: 'Повтор недоступен',
    unavailableMsg: 'Сервис хранения повторов временно недоступен. Попробуйте позже.',
    playCta: 'ИГРАТЬ В MALFUTURE',
    titleSuffix: 'Повтор наблюдателя MALFUTURE',
    siteName: 'MALFUTURE: Неоновый Монолит',
    kicker: 'MALFUTURE // ПОВТОР НАБЛЮДАТЕЛЯ',
    watchCta: 'СМОТРЕТЬ В РЕЖИМЕ НАБЛЮДАТЕЛЯ',
    vs: ' против ',
    descTemplate: '{players} на карте {map} ({duration}). Смотрите полный матч в режиме наблюдателя.',
  },
  de: {
    notFoundHeading: 'Replay nicht gefunden',
    notFoundMsg: 'Dieses Gefechts-Replay ist abgelaufen oder existiert nicht.',
    unavailableHeading: 'Replay nicht verfügbar',
    unavailableMsg: 'Der Replay-Dienst ist derzeit nicht erreichbar. Bitte später erneut versuchen.',
    playCta: 'MALFUTURE SPIELEN',
    titleSuffix: 'MALFUTURE Zuschauer-Replay',
    siteName: 'MALFUTURE: Neon-Monolith',
    kicker: 'MALFUTURE // ZUSCHAUER-REPLAY',
    watchCta: 'IM ZUSCHAUERMODUS ANSEHEN',
    vs: ' vs. ',
    descTemplate: '{players} auf {map} ({duration}). Sieh das komplette Gefecht im Zuschauermodus.',
  },
  es: {
    notFoundHeading: 'Repetición no encontrada',
    notFoundMsg: 'Esta repetición ha caducado o no existe.',
    unavailableHeading: 'Repetición no disponible',
    unavailableMsg: 'El alojamiento de repeticiones no está disponible ahora. Inténtalo más tarde.',
    playCta: 'JUGAR MALFUTURE',
    titleSuffix: 'Repetición de observador de MALFUTURE',
    siteName: 'MALFUTURE: Monolito de Neón',
    kicker: 'MALFUTURE // REPETICIÓN',
    watchCta: 'VER EN MODO OBSERVADOR',
    vs: ' vs ',
    descTemplate: '{players} en {map} ({duration}). Mira la partida completa en Modo Observador.',
  },
  ko: {
    notFoundHeading: '리플레이를 찾을 수 없습니다',
    notFoundMsg: '이 경기 리플레이는 만료되었거나 존재하지 않습니다.',
    unavailableHeading: '리플레이 이용 불가',
    unavailableMsg: '현재 리플레이 서버를 이용할 수 없습니다. 잠시 후 다시 시도해 주세요.',
    playCta: 'MALFUTURE 플레이',
    titleSuffix: 'MALFUTURE 관전 리플레이',
    siteName: 'MALFUTURE: 네온 모놀리스',
    kicker: 'MALFUTURE // 관전 리플레이',
    watchCta: '관전 모드로 보기',
    vs: ' 대 ',
    descTemplate: '{map} 전장에서 펼쳐진 {players} ({duration}). 관전 모드로 전체 경기를 시청하세요.',
  },
  ja: {
    notFoundHeading: 'リプレイが見つかりません',
    notFoundMsg: 'この対戦リプレイは期限切れか存在しません。',
    unavailableHeading: 'リプレイを利用できません',
    unavailableMsg: 'リプレイサーバーは現在利用できません。しばらくしてからお試しください。',
    playCta: 'MALFUTURE をプレイ',
    titleSuffix: 'MALFUTURE 観戦リプレイ',
    siteName: 'MALFUTURE：ネオン・モノリス',
    kicker: 'MALFUTURE // 観戦リプレイ',
    watchCta: '観戦モードで視聴',
    vs: ' 対 ',
    descTemplate: '{map}での{players}（{duration}）。観戦モードで試合全体をチェック。',
  },
  uk: {
    notFoundHeading: 'Повтор не знайдено',
    notFoundMsg: 'Термін зберігання цього повтору сплив або його не існує.',
    unavailableHeading: 'Повтор недоступний',
    unavailableMsg: 'Служба зберігання повторів тимчасово недоступна. Спробуйте пізніше.',
    playCta: 'ГРАТИ В MALFUTURE',
    titleSuffix: 'Повтор спостерігача MALFUTURE',
    siteName: 'MALFUTURE: Неоновий Моноліт',
    kicker: 'MALFUTURE // ПОВТОР СПОСТЕРІГАЧА',
    watchCta: 'ДИВИТИСЬ У РЕЖИМІ СПОСТЕРІГАЧА',
    vs: ' проти ',
    descTemplate: '{players} на карті {map} ({duration}). Дивіться повний матч у режимі спостерігача.',
  },
});

function resolvePageLocale(req: ReplayPageRequest): SupportedLocale {
  const rawLang = getQueryParam(req, 'lang');
  const rawAccept = req.headers?.['accept-language'];
  const acceptLanguage = Array.isArray(rawAccept) ? rawAccept[0] : rawAccept;
  const resolved = resolveRequestLocale({
    url: rawLang ? `?lang=${encodeURIComponent(rawLang)}` : req.url || '',
    acceptLanguage: acceptLanguage || '',
  });
  return resolved === 'qps' ? 'en' : resolved;
}

function renderNotFoundHtml(baseUrl: string, locale: SupportedLocale, heading?: string, message?: string): string {
  const s = REPLAY_PAGE_STRINGS[locale];
  const h = heading ?? s.notFoundHeading;
  const m = message ?? s.notFoundMsg;
  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head>
  <meta charset="utf-8">
  <title>${escapeHtml(h)} — MALFUTURE</title>
  <meta name="robots" content="noindex">
</head>
<body style="margin:0;background:#060b12;color:#dce4ee;font-family:system-ui,sans-serif;display:grid;place-items:center;min-height:100vh;">
  <main style="max-width:460px;padding:28px;border:1px solid rgba(44,246,255,0.4);border-radius:8px;background:#0b1320;text-align:center;">
    <h1 style="margin:0 0 8px;color:#fff;font-size:22px;">${escapeHtml(h)}</h1>
    <p style="margin:0 0 18px;color:#8fa6bf;font-size:14px;">${escapeHtml(m)}</p>
    <a href="${escapeHtml(baseUrl)}/" style="display:inline-block;padding:10px 18px;background:#2cf6ff;color:#051018;font-weight:800;text-decoration:none;border-radius:4px;">${escapeHtml(s.playCta)}</a>
  </main>
</body>
</html>`;
}

function renderUnavailableHtml(baseUrl: string, locale: SupportedLocale): string {
  const s = REPLAY_PAGE_STRINGS[locale];
  return renderNotFoundHtml(baseUrl, locale, s.unavailableHeading, s.unavailableMsg);
}

/**
 * One body for every client per locale (with `Vary: Accept-Language`), so a shared cache never
 * hands a crawler's copy to a browser or cross-serves languages.
 */
function renderReplayHtml(meta: ReplayMeta, baseUrl: string, locale: SupportedLocale): string {
  const s = REPLAY_PAGE_STRINGS[locale];
  const cleanUrl = `${baseUrl}/r/${encodeURIComponent(meta.id)}`;
  const langSuffix = locale !== 'en' ? `&lang=${encodeURIComponent(locale)}` : '';
  const watchPath = `/?replay=${encodeURIComponent(meta.id)}${langSuffix}`;
  const ogImageUrl = `${baseUrl}/api/replay-og?id=${encodeURIComponent(meta.id)}${langSuffix}`;
  const playersDesc = meta.teams.map((t) => `${t.name} (${t.faction})`).join(s.vs);
  const description = s.descTemplate
    .replace('{players}', playersDesc)
    .replace('{map}', meta.mapName)
    .replace('{duration}', formatReplayDuration(meta.durationSec));
  const title = `${meta.title} — ${s.titleSuffix}`;

  const redirectScript = `<script>window.location.replace(${JSON.stringify(watchPath).replace(/</g, '\\u003c')});</script>`;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(locale)}">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escapeHtml(title)}</title>
  <meta name="description" content="${escapeHtml(description)}">
  <meta property="og:site_name" content="${escapeHtml(s.siteName)}">
  <meta property="og:locale" content="${escapeHtml(OG_LOCALE_TAG[locale])}">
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
    <div style="font-family:monospace;font-size:11px;color:#2cf6ff;letter-spacing:0.12em;margin-bottom:8px;">${escapeHtml(s.kicker)}</div>
    <h1 style="margin:0 0 10px;color:#fff;font-size:22px;">${escapeHtml(meta.title)}</h1>
    <p style="margin:0 0 18px;color:#9cb4cd;font-size:14px;">${escapeHtml(description)}</p>
    <a href="${escapeHtml(watchPath)}" style="display:inline-block;padding:10px 18px;background:#2cf6ff;color:#051018;font-weight:800;text-decoration:none;border-radius:4px;">${escapeHtml(s.watchCta)}</a>
  </main>
</body>
</html>`;
}

export function createReplayPageHandler(opts: ReplayPageHandlerOptions = {}) {
  const baseUrl = String(opts.baseUrl || 'https://malfuture.com').replace(/\/+$/, '');
  const resolveStore = createReplayStoreResolver(opts.store);

  const sendHtml = (res: ReplayPageResponse, statusCode: number, html: string) => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Vary', 'Accept-Language');
    res.setHeader('Cache-Control', statusCode === 200 ? 'public, max-age=300, s-maxage=300' : 'no-store');
    res.end(html);
  };

  return async function replayPageHandler(req: ReplayPageRequest, res: ReplayPageResponse): Promise<void> {
    const locale = resolvePageLocale(req);
    const id = getQueryParam(req, 'id').trim();
    if (!REPLAY_ID_RE.test(id)) {
      sendHtml(res, 404, renderNotFoundHtml(baseUrl, locale));
      return;
    }

    const store = resolveStore();
    if (!store) {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl, locale));
      return;
    }

    let meta: ReplayMeta | null;
    try {
      meta = coerceReplayMeta(await store.getMeta(id));
    } catch {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl, locale));
      return;
    }
    if (!meta) {
      sendHtml(res, 404, renderNotFoundHtml(baseUrl, locale));
      return;
    }

    let html: string;
    try {
      html = renderReplayHtml(meta, baseUrl, locale);
    } catch {
      sendHtml(res, 503, renderUnavailableHtml(baseUrl, locale));
      return;
    }
    sendHtml(res, 200, html);
  };
}

const defaultHandler = createReplayPageHandler();
export default defaultHandler;
