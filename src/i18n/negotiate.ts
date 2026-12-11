/**
 * Pure BCP-47, `?lang=` query, and RFC 9110 `Accept-Language` locale negotiation (`src/i18n/negotiate.ts`).
 * Contains zero browser/DOM globals so it runs identically in browser, Vercel Edge Middleware, and Node.
 */

import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type LocaleId, type SupportedLocale } from './types.js';

const SUPPORTED_LOWER = new Map<string, SupportedLocale>(SUPPORTED_LOCALES.map((loc) => [loc.toLowerCase(), loc]));

/**
 * Normalize a raw locale string (BCP-47 like `ko-KR`, `zh-Hans-CN`, or POSIX like `ru_RU.UTF-8`)
 * into a supported MALFUTURE `LocaleId`, or `null` when unrecognized.
 */
export function normalizeLocaleTag(
  raw: string | null | undefined,
  opts: { allowPseudo?: boolean } = {}
): LocaleId | null {
  if (typeof raw !== 'string') return null;
  let cleaned = raw.trim();
  if (!cleaned || cleaned === '*') return null;

  // Strip POSIX encoding/modifier suffixes such as `.UTF-8` or `@euro`
  const dotIdx = cleaned.indexOf('.');
  if (dotIdx >= 0) cleaned = cleaned.slice(0, dotIdx);
  const atIdx = cleaned.indexOf('@');
  if (atIdx >= 0) cleaned = cleaned.slice(0, atIdx);

  const normalized = cleaned.replaceAll('_', '-').toLowerCase();
  if (!normalized || normalized === 'c' || normalized === 'posix') return null;

  if (opts.allowPseudo && (normalized === 'qps' || normalized === 'en-xa' || normalized === 'pseudo')) {
    return 'qps';
  }

  const exact = SUPPORTED_LOWER.get(normalized);
  if (exact) return exact;

  const parts = normalized.split('-').filter(Boolean);
  if (parts.length === 0) return null;
  const primary = parts[0];

  // Script-aware Chinese mapping: map all Chinese tags to zh-CN until zh-TW ships
  if (primary === 'zh') {
    return 'zh-CN';
  }

  const byPrimary = SUPPORTED_LOWER.get(primary);
  if (byPrimary) return byPrimary;

  return null;
}

/**
 * Parse an HTTP `Accept-Language` header according to RFC 9110 quality weights (`q=0..1`),
 * returning language tags ordered from highest to lowest preference (excluding `q=0`).
 */
export function parseAcceptLanguage(header: string | null | undefined): string[] {
  if (typeof header !== 'string' || !header.trim()) return [];
  const entries: Array<{ tag: string; q: number; index: number }> = [];
  const parts = header.split(',');
  for (let i = 0; i < parts.length; i++) {
    const rawItem = parts[i].trim();
    if (!rawItem) continue;
    const segments = rawItem.split(';').map((s) => s.trim());
    const tag = segments[0];
    if (!tag || tag === '*') continue;
    let q = 1.0;
    for (let j = 1; j < segments.length; j++) {
      const m = /^q\s*=\s*([0-9.]+)$/i.exec(segments[j]);
      if (m) {
        const parsed = Number(m[1]);
        if (Number.isFinite(parsed)) {
          q = Math.max(0, Math.min(1, parsed));
        }
      }
    }
    if (q <= 0) continue;
    entries.push({ tag, q, index: i });
  }
  entries.sort((a, b) => b.q - a.q || a.index - b.index);
  return entries.map((e) => e.tag);
}

/**
 * Pick the first supported locale from an ordered candidate list.
 */
export function negotiateLocale(
  candidates: readonly (string | null | undefined)[],
  opts: { allowPseudo?: boolean; fallback?: SupportedLocale } = {}
): LocaleId {
  const fallback = opts.fallback ?? DEFAULT_LOCALE;
  for (const candidate of candidates) {
    const matched = normalizeLocaleTag(candidate, { allowPseudo: opts.allowPseudo });
    if (matched) return matched;
  }
  return fallback;
}

/**
 * Extract the optional `?lang=<code>` testing override from a URL or query string.
 */
export function resolveQueryLocale(searchOrUrl: string | null | undefined): LocaleId | null {
  if (typeof searchOrUrl !== 'string' || !searchOrUrl.trim()) return null;
  const trimmed = searchOrUrl.trim();
  let query = '';
  if (trimmed.startsWith('?')) {
    query = trimmed.slice(1);
  } else {
    const qIdx = trimmed.indexOf('?');
    if (qIdx >= 0) {
      const hashIdx = trimmed.indexOf('#', qIdx);
      query = hashIdx >= 0 ? trimmed.slice(qIdx + 1, hashIdx) : trimmed.slice(qIdx + 1);
    } else if (trimmed.includes('=')) {
      query = trimmed;
    }
  }
  if (!query) return null;
  try {
    const params = new URLSearchParams(query);
    const raw = params.get('lang');
    return normalizeLocaleTag(raw, { allowPseudo: true });
  } catch {
    return null;
  }
}

/**
 * Resolve locale for an HTTP request (Vercel Edge Middleware or serverless API route):
 * `?lang=` testing override > `Accept-Language` header > fallback (`en`).
 */
export function resolveRequestLocale(opts: {
  url?: string | null;
  acceptLanguage?: string | null;
  fallback?: SupportedLocale;
}): LocaleId {
  const queryLoc = resolveQueryLocale(opts.url);
  if (queryLoc) return queryLoc;
  const headerTags = parseAcceptLanguage(opts.acceptLanguage);
  return negotiateLocale(headerTags, { allowPseudo: false, fallback: opts.fallback ?? DEFAULT_LOCALE });
}

/**
 * Resolve locale on the client (Web or Tauri Desktop):
 * `?lang=` testing override > Tauri OS locale > `navigator.languages` > `navigator.language` > `en`.
 */
export function resolveClientLocale(
  opts: {
    search?: string | null;
    systemLocale?: string | null;
    navigatorLanguages?: readonly string[] | null;
    navigatorLanguage?: string | null;
    fallback?: SupportedLocale;
  } = {}
): LocaleId {
  const queryLoc = resolveQueryLocale(opts.search);
  if (queryLoc) return queryLoc;
  const candidates: Array<string | null | undefined> = [];
  if (opts.systemLocale) candidates.push(opts.systemLocale);
  if (Array.isArray(opts.navigatorLanguages)) {
    for (const lang of opts.navigatorLanguages) candidates.push(lang);
  }
  if (opts.navigatorLanguage) candidates.push(opts.navigatorLanguage);
  return negotiateLocale(candidates, { allowPseudo: false, fallback: opts.fallback ?? DEFAULT_LOCALE });
}
