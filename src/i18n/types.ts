/**
 * Core internationalization types and constants for MALFUTURE (`src/i18n/types.ts`).
 * Zero runtime dependencies; shared across client, Vercel Edge Middleware, and Node serverless APIs.
 */

export const SUPPORTED_LOCALES = ['en', 'zh-CN', 'ru', 'de', 'es', 'ko', 'ja', 'uk'] as const;

export type SupportedLocale = (typeof SUPPORTED_LOCALES)[number];
export type LocaleId = SupportedLocale | 'qps';

export const DEFAULT_LOCALE: SupportedLocale = 'en';

export const BCP47_SPEECH_LANG: Readonly<Record<SupportedLocale, string>> = Object.freeze({
  en: 'en-US',
  'zh-CN': 'zh-CN',
  ru: 'ru-RU',
  de: 'de-DE',
  es: 'es-ES',
  ko: 'ko-KR',
  ja: 'ja-JP',
  uk: 'uk-UA',
});

export const OG_LOCALE_TAG: Readonly<Record<SupportedLocale, string>> = Object.freeze({
  en: 'en_US',
  'zh-CN': 'zh_CN',
  ru: 'ru_RU',
  de: 'de_DE',
  es: 'es_ES',
  ko: 'ko_KR',
  ja: 'ja_JP',
  uk: 'uk_UA',
});

export const LOCALE_NATIVE_NAMES: Readonly<Record<SupportedLocale, string>> = Object.freeze({
  en: 'English',
  'zh-CN': '简体中文',
  ru: 'Русский',
  de: 'Deutsch',
  es: 'Español',
  ko: '한국어',
  ja: '日本語',
  uk: 'Українська',
});

export const CJK_LOCALES: ReadonlySet<SupportedLocale> = new Set<SupportedLocale>(['zh-CN', 'ko', 'ja']);

export type TranslationParams = Readonly<Record<string, string | number>>;
export type MessageCatalog = Readonly<Record<string, string>>;

export interface LocaleBundle {
  readonly locale: SupportedLocale;
  readonly messages: MessageCatalog;
}
