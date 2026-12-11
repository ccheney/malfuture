/**
 * Zero-dependency message lookup, interpolation, CLDR pluralization, and `Intl` formatters (`src/i18n/format.ts`).
 */

import { pseudoLocalize } from './pseudo.js';
import {
  BCP47_SPEECH_LANG,
  CJK_LOCALES,
  DEFAULT_LOCALE,
  OG_LOCALE_TAG,
  type LocaleId,
  type MessageCatalog,
  type SupportedLocale,
  type TranslationParams,
} from './types.js';

let activeLocale: LocaleId = DEFAULT_LOCALE;
let activeCatalog: MessageCatalog = Object.freeze({});
let fallbackEnglishCatalog: MessageCatalog = Object.freeze({});

const pluralRulesCache = new Map<SupportedLocale, Intl.PluralRules>();
const numberFormatCache = new Map<string, Intl.NumberFormat>();
const listFormatCache = new Map<string, Intl.ListFormat>();

export function getLocale(): LocaleId {
  return activeLocale;
}

export function getContentLocale(): SupportedLocale {
  return activeLocale === 'qps' ? DEFAULT_LOCALE : activeLocale;
}

export function isCjkLocale(locale: LocaleId = activeLocale): boolean {
  const content = locale === 'qps' ? DEFAULT_LOCALE : locale;
  return CJK_LOCALES.has(content);
}

export function getSpeechLangTag(locale: LocaleId = activeLocale): string {
  const content = locale === 'qps' ? DEFAULT_LOCALE : locale;
  return BCP47_SPEECH_LANG[content];
}

export function getOgLocaleTag(locale: LocaleId = activeLocale): string {
  const content = locale === 'qps' ? DEFAULT_LOCALE : locale;
  return OG_LOCALE_TAG[content];
}

export function setActiveCatalog(locale: LocaleId, catalog: MessageCatalog, englishFallback?: MessageCatalog): void {
  activeLocale = locale;
  activeCatalog = catalog;
  if (englishFallback) {
    fallbackEnglishCatalog = englishFallback;
  } else if (locale === 'en') {
    fallbackEnglishCatalog = catalog;
  }
}

export function setFallbackEnglishCatalog(catalog: MessageCatalog): void {
  fallbackEnglishCatalog = catalog;
}

export function interpolateMessage(template: string, params?: TranslationParams): string {
  if (!params) return template;
  return template.replace(/\{([a-zA-Z0-9_]+)\}/g, (match, token: string) => {
    if (Object.prototype.hasOwnProperty.call(params, token)) {
      return String(params[token]);
    }
    return match;
  });
}

/**
 * Translate a key using the active locale catalog, falling back to English, `fallback`, or `key`.
 */
export function t(key: string, params?: TranslationParams, fallback?: string): string {
  const raw =
    (Object.prototype.hasOwnProperty.call(activeCatalog, key) ? activeCatalog[key] : undefined) ??
    (Object.prototype.hasOwnProperty.call(fallbackEnglishCatalog, key) ? fallbackEnglishCatalog[key] : undefined) ??
    fallback ??
    key;
  const formatted = interpolateMessage(raw, params);
  return activeLocale === 'qps' ? pseudoLocalize(formatted) : formatted;
}

/**
 * True if a translation key exists in the active or fallback English catalog.
 */
export function hasKey(key: string): boolean {
  return (
    Object.prototype.hasOwnProperty.call(activeCatalog, key) ||
    Object.prototype.hasOwnProperty.call(fallbackEnglishCatalog, key)
  );
}

function getPluralRules(locale: SupportedLocale): Intl.PluralRules {
  let rules = pluralRulesCache.get(locale);
  if (!rules) {
    rules = new Intl.PluralRules(locale);
    pluralRulesCache.set(locale, rules);
  }
  return rules;
}

/**
 * CLDR plural lookup: resolves `${baseKey}_${category}` (`one` / `few` / `many` / `other`),
 * falling back to `${baseKey}_other`, `${baseKey}`, or `fallback`.
 */
export function tPlural(baseKey: string, count: number, params?: TranslationParams, fallback?: string): string {
  const safeCount = Number.isFinite(count) ? count : 0;
  const cat = getPluralRules(getContentLocale()).select(safeCount);
  const mergedParams: TranslationParams = { count: formatNumber(safeCount), ...(params || {}) };
  const candidateKey = `${baseKey}_${cat}`;
  if (hasKey(candidateKey)) return t(candidateKey, mergedParams, fallback);
  const otherKey = `${baseKey}_other`;
  if (hasKey(otherKey)) return t(otherKey, mergedParams, fallback);
  return t(baseKey, mergedParams, fallback);
}

export function formatNumber(
  value: number,
  opts?: Intl.NumberFormatOptions,
  locale: SupportedLocale = getContentLocale()
): string {
  const num = Number.isFinite(value) ? value : 0;
  const cacheKey = opts ? `${locale}:${JSON.stringify(opts)}` : locale;
  let fmt = numberFormatCache.get(cacheKey);
  if (!fmt) {
    fmt = new Intl.NumberFormat(locale, opts);
    numberFormatCache.set(cacheKey, fmt);
  }
  return fmt.format(num);
}

export function formatInteger(value: number, locale: SupportedLocale = getContentLocale()): string {
  return formatNumber(Math.round(Number.isFinite(value) ? value : 0), { maximumFractionDigits: 0 }, locale);
}

export function formatCredits(value: number, locale: SupportedLocale = getContentLocale()): string {
  return `$${formatInteger(value, locale)}`;
}

export function formatPercent(
  value: number,
  opts: { isRatio?: boolean; maximumFractionDigits?: number } = {},
  locale: SupportedLocale = getContentLocale()
): string {
  const pct = opts.isRatio ? value * 100 : value;
  const maxFrac = opts.maximumFractionDigits ?? 0;
  return `${formatNumber(pct, { maximumFractionDigits: maxFrac }, locale)}%`;
}

export function formatList(
  items: readonly string[],
  type: 'conjunction' | 'disjunction' = 'conjunction',
  locale: SupportedLocale = getContentLocale()
): string {
  const clean = items.filter((x) => typeof x === 'string' && x.length > 0);
  if (clean.length === 0) return '';
  if (clean.length === 1) return clean[0];
  if (typeof Intl !== 'undefined' && typeof Intl.ListFormat === 'function') {
    const key = `${locale}:${type}`;
    let fmt = listFormatCache.get(key);
    if (!fmt) {
      fmt = new Intl.ListFormat(locale, { style: 'long', type });
      listFormatCache.set(key, fmt);
    }
    return fmt.format(clean);
  }
  return clean.join(', ');
}

export function formatDurationClock(totalSec: number): string {
  const sec = Math.max(0, Math.floor(Number.isFinite(totalSec) ? totalSec : 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
