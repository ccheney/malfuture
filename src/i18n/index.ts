/**
 * Public i18n facade for MALFUTURE (`src/i18n/index.ts`).
 *
 * Dynamically loads only the active locale's JSON namespaces via Vite code-splitting,
 * automatically resolves locale from `?lang=` > Tauri OS locale > `navigator.languages`,
 * and synchronizes DOM + Tauri native window title without any manual language switcher UI.
 */

import {
  CAMPAIGN_LAYOUT_CHAR_BUDGETS,
  CAMPAIGN_TIMED_ACTION_KINDS,
  auditCampaignLocaleLayoutBudgets,
  auditOfflineCampaignReadability,
  buildLocalizedBroadcastTranscript,
  buildLocalizedVoiceFeed,
  buildOfflineArchiveReaderBundle,
  classifyCampaignLayoutSlot,
  formatTimedActionIndicator,
  getLocalizedArchiveCollectionCopy,
  getLocalizedCampaignSpeaker,
  getLocalizedInvestigationCopy,
  getLocalizedLastLiftOptionCopy,
  getLocalizedMissionCopy,
  getLocalizedVoiceMediumBadge,
  hasRemoteUrl,
  projectLocalizedGatedCaptions,
  resolveCampaignMessage,
  resolveLocalizedCampaignVoicePlayback,
  scanCampaignCatalogForLeaks,
  verifyVoiceFeedTranscriptIntegrity,
  type CampaignLayoutBudgetReport,
  type CampaignLayoutOverflow,
  type CampaignLayoutSlotClass,
  type CampaignLeakScanReport,
  type CampaignLeakViolation,
  type CampaignTimedActionKind,
  type CampaignVoicePlaybackOptions,
  type CampaignVoicePlaybackRecovery,
  type CampaignVoiceRecoveryMode,
  type LocalizedBroadcastBeatTranscript,
  type LocalizedBroadcastTranscriptView,
  type LocalizedGatedCaptionEntry,
  type LocalizedGatedCaptionProjection,
  type LocalizedTimedActionIndicator,
  type LocalizedVoiceCaptionItem,
  type OfflineArchiveBundle,
  type OfflineArchiveDocument,
  type OfflineReadabilityAuditReport,
  type TimedActionIndicatorInput,
  type VoiceTranscriptIntegrityIssue,
  type VoiceTranscriptIntegrityReport,
} from './campaignTranscripts.js';
import {
  getLocalizedFactionBonus,
  getLocalizedFactionDesc,
  getLocalizedFactionName,
  getLocalizedFactionShort,
  getLocalizedFactionSubtitle,
  getLocalizedMapDesc,
  getLocalizedMapIntro,
  getLocalizedMapName,
  getLocalizedModeDesc,
  getLocalizedModeName,
  getLocalizedSceneLabel,
  getLocalizedStingerLabel,
  getLocalizedThemeDesc,
  getLocalizedThemeName,
  getLocalizedTrackMood,
  getLocalizedTrackTag,
  getLocalizedTrackTitle,
} from './catalogFormat.js';
import { applyDomTranslations } from './dom.js';
import {
  formatCredits,
  formatDurationClock,
  formatInteger,
  formatList,
  formatNumber,
  formatPercent,
  getContentLocale,
  getLocale,
  getOgLocaleTag,
  getSpeechLangTag,
  hasKey,
  interpolateMessage,
  isCjkLocale,
  setActiveCatalog,
  setFallbackEnglishCatalog,
  t,
  tPlural,
} from './format.js';
import {
  negotiateLocale,
  normalizeLocaleTag,
  parseAcceptLanguage,
  resolveClientLocale,
  resolveQueryLocale,
  resolveRequestLocale,
} from './negotiate.js';
import { pseudoLocalize } from './pseudo.js';
import {
  formatAudioAnnounceLabel,
  formatDisasterLabel,
  formatDisasterSubtitle,
  formatDoomsdayAnnouncement,
  formatEntityDisplayName,
  formatGauntletCheckpointLabel,
  formatGauntletObjectiveLabel,
  formatGauntletSectorLabel,
  formatMapDisplayName,
  formatNetKickReason,
  formatNetSystemChat,
  formatPathBlockedReason,
  formatPlaceName,
  formatSimAlert,
  formatSimPopup,
  formatSimText,
} from './simFormat.js';
import {
  BCP47_SPEECH_LANG,
  CJK_LOCALES,
  DEFAULT_LOCALE,
  LOCALE_NATIVE_NAMES,
  OG_LOCALE_TAG,
  SUPPORTED_LOCALES,
  type LocaleBundle,
  type LocaleId,
  type MessageCatalog,
  type SupportedLocale,
  type TranslationParams,
} from './types.js';
import { keepTrying } from '../engine/pageLoader.js';
import { getTauriSystemLocale, isTauriRuntime, setTauriWindowTitle } from '../net/tauriRuntime.js';

export {
  applyDomTranslations,
  auditCampaignLocaleLayoutBudgets,
  auditOfflineCampaignReadability,
  BCP47_SPEECH_LANG,
  buildLocalizedBroadcastTranscript,
  buildLocalizedVoiceFeed,
  buildOfflineArchiveReaderBundle,
  CAMPAIGN_LAYOUT_CHAR_BUDGETS,
  CAMPAIGN_TIMED_ACTION_KINDS,
  CJK_LOCALES,
  classifyCampaignLayoutSlot,
  DEFAULT_LOCALE,
  formatAudioAnnounceLabel,
  formatCredits,
  formatDisasterLabel,
  formatDisasterSubtitle,
  formatDoomsdayAnnouncement,
  formatDurationClock,
  formatEntityDisplayName,
  formatGauntletCheckpointLabel,
  formatGauntletObjectiveLabel,
  formatGauntletSectorLabel,
  formatInteger,
  formatList,
  formatMapDisplayName,
  formatNetKickReason,
  formatNetSystemChat,
  formatNumber,
  formatPathBlockedReason,
  formatPercent,
  formatPlaceName,
  formatSimAlert,
  formatSimPopup,
  formatSimText,
  formatTimedActionIndicator,
  getContentLocale,
  getLocale,
  getLocalizedArchiveCollectionCopy,
  getLocalizedCampaignSpeaker,
  getLocalizedFactionBonus,
  getLocalizedFactionDesc,
  getLocalizedFactionName,
  getLocalizedFactionShort,
  getLocalizedFactionSubtitle,
  getLocalizedInvestigationCopy,
  getLocalizedLastLiftOptionCopy,
  getLocalizedMapDesc,
  getLocalizedMapIntro,
  getLocalizedMapName,
  getLocalizedMissionCopy,
  getLocalizedModeDesc,
  getLocalizedModeName,
  getLocalizedSceneLabel,
  getLocalizedStingerLabel,
  getLocalizedThemeDesc,
  getLocalizedThemeName,
  getLocalizedTrackMood,
  getLocalizedTrackTag,
  getLocalizedTrackTitle,
  getLocalizedVoiceMediumBadge,
  getOgLocaleTag,
  getSpeechLangTag,
  hasKey,
  hasRemoteUrl,
  interpolateMessage,
  isCjkLocale,
  LOCALE_NATIVE_NAMES,
  negotiateLocale,
  normalizeLocaleTag,
  OG_LOCALE_TAG,
  parseAcceptLanguage,
  projectLocalizedGatedCaptions,
  pseudoLocalize,
  resolveCampaignMessage,
  resolveClientLocale,
  resolveLocalizedCampaignVoicePlayback,
  resolveQueryLocale,
  resolveRequestLocale,
  scanCampaignCatalogForLeaks,
  setActiveCatalog,
  setFallbackEnglishCatalog,
  SUPPORTED_LOCALES,
  t,
  tPlural,
  verifyVoiceFeedTranscriptIntegrity,
};
export type {
  CampaignLayoutBudgetReport,
  CampaignLayoutOverflow,
  CampaignLayoutSlotClass,
  CampaignLeakScanReport,
  CampaignLeakViolation,
  CampaignTimedActionKind,
  CampaignVoicePlaybackOptions,
  CampaignVoicePlaybackRecovery,
  CampaignVoiceRecoveryMode,
  LocaleBundle,
  LocaleId,
  LocalizedBroadcastBeatTranscript,
  LocalizedBroadcastTranscriptView,
  LocalizedGatedCaptionEntry,
  LocalizedGatedCaptionProjection,
  LocalizedTimedActionIndicator,
  LocalizedVoiceCaptionItem,
  MessageCatalog,
  OfflineArchiveBundle,
  OfflineArchiveDocument,
  OfflineReadabilityAuditReport,
  SupportedLocale,
  TimedActionIndicatorInput,
  TranslationParams,
  VoiceTranscriptIntegrityIssue,
  VoiceTranscriptIntegrityReport,
};

const loadedBundles = new Map<SupportedLocale, MessageCatalog>();
const loadedCampaignBundles = new Map<SupportedLocale, MessageCatalog>();
const localeJsonLoaders = import.meta.glob<{ default: MessageCatalog }>('./locales/*/*.json');

/**
 * Load only the campaign namespace (`src/i18n/locales/<locale>/campaign.json`) for
 * targeted campaign briefings, transcripts, and offline archive views.
 */
export async function loadCampaignLocaleCatalog(locale: SupportedLocale): Promise<MessageCatalog> {
  const cached = loadedCampaignBundles.get(locale);
  if (cached) return cached;

  const loader = localeJsonLoaders[`./locales/${locale}/campaign.json`];
  if (!loader) {
    return Object.freeze({});
  }
  const mod = await keepTrying(loader);
  const frozen = Object.freeze({ ...mod.default });
  loadedCampaignBundles.set(locale, frozen);
  return frozen;
}

export async function loadLocaleCatalog(locale: SupportedLocale): Promise<MessageCatalog> {
  const cached = loadedBundles.get(locale);
  if (cached) return cached;

  const prefix = `./locales/${locale}/`;
  const matchingKeys = Object.keys(localeJsonLoaders)
    .filter((k) => k.startsWith(prefix))
    .sort();

  const modules = await Promise.all(matchingKeys.map((k) => keepTrying(localeJsonLoaders[k])));
  const merged: Record<string, string> = {};
  for (const mod of modules) {
    Object.assign(merged, mod.default);
  }
  const frozen = Object.freeze(merged);
  loadedBundles.set(locale, frozen);
  return frozen;
}

export interface InitI18nOptions {
  /** Override locale directly (primarily for tests). */
  locale?: LocaleId | null;
  search?: string | null;
  systemLocale?: string | null;
  doc?: Document | null;
  applyDom?: boolean;
}

export function getBundledLocale(): SupportedLocale | null {
  const raw = typeof __MALFUTURE_BUNDLE_LOCALE__ === 'string' ? __MALFUTURE_BUNDLE_LOCALE__.trim() : '';
  if (!raw) return null;
  return (SUPPORTED_LOCALES as readonly string[]).includes(raw) ? (raw as SupportedLocale) : null;
}

/**
 * Initialize MALFUTURE's active locale from `?lang=` > single-locale bundle / Tauri OS locale > `navigator.languages`,
 * load its catalog (plus English fallback when available), hydrate DOM, and update Tauri window title.
 */
export async function initI18n(opts: InitI18nOptions = {}): Promise<LocaleId> {
  const bundledLocale = getBundledLocale();
  let systemLocale = opts.systemLocale ?? bundledLocale ?? null;
  if (!systemLocale && !opts.locale && isTauriRuntime()) {
    try {
      systemLocale = await getTauriSystemLocale();
    } catch {
      systemLocale = null;
    }
  }

  const resolved: LocaleId =
    opts.locale ??
    resolveClientLocale({
      search: opts.search ?? (typeof window !== 'undefined' ? window.location?.search : null),
      systemLocale,
      navigatorLanguages: typeof navigator !== 'undefined' ? navigator.languages : null,
      navigatorLanguage: typeof navigator !== 'undefined' ? navigator.language : null,
    });

  const contentLocale: SupportedLocale = resolved === 'qps' ? 'en' : resolved;
  const active = loadLocaleCatalog(contentLocale);
  // A missing fallback must never discard a successfully loaded translation.
  const english =
    contentLocale === 'en' || bundledLocale === contentLocale ? active : loadLocaleCatalog('en').catch(() => active);
  const [activeCatalog, enCatalog] = await Promise.all([active, english]);
  setActiveCatalog(resolved, activeCatalog, enCatalog);

  if (opts.applyDom !== false) {
    const doc = opts.doc ?? (typeof document !== 'undefined' ? document : null);
    if (doc) {
      applyDomTranslations(doc);
    }
  }

  if (isTauriRuntime()) {
    const winTitle = t('desktop.windowTitle', undefined, 'MALFUTURE');
    void setTauriWindowTitle(winTitle).catch(() => {});
  }

  return resolved;
}

/**
 * Test helper to switch locale synchronously after loading its catalog.
 */
export async function setLocaleForTest(locale: LocaleId): Promise<LocaleId> {
  return initI18n({ locale, applyDom: false });
}
